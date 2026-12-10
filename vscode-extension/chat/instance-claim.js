"use strict";

/**
 * Cross-process, per-instance claim shared by the Extension Host and the detached
 * PowerShell reaper (`resources/reap-instance.ps1`).
 *
 * ## Why a kernel mutex and not a heartbeat/lock-file
 *
 * The reaper and the Extension Host are different processes with no shared memory
 * and no resident supervisor, yet they must never both act on one instance (adopt
 * vs. stop). A heartbeat in the record only says "some owner was alive recently";
 * it cannot stop the reaper from deciding on a stale snapshot. A plain lock file
 * also cannot be made safe without a compare-and-swap: every stale-takeover
 * scheme has an unlink-vs-create window in which a fresh holder's lock can be
 * removed by a slow contender.
 *
 * The claim is therefore a **Windows named mutex**, `Local\skill-studio-instance-
 * claim-<instanceId>`:
 *
 *  - acquiring is `Mutex.WaitOne(timeout)` — the kernel serialises it; only one
 *    process can own it;
 *  - the owner is identified by the kernel, not by a heartbeat, so a recycled PID
 *    or a stale file can never masquerade as the holder;
 *  - **crash recovery is automatic**: when the owner process dies, Windows marks
 *    the mutex *abandoned* and the next waiter acquires it (surfacing
 *    `AbandonedMutexException`, which this module treats as a successful
 *    acquisition). There is no lock file to clean up and no permanently blocked
 *    lock — and no UNKNOWN lock file state that could authorise a kill;
 *  - it cannot be "stolen" while held: an alive owner keeps the kernel object.
 *
 * Node cannot create a Windows named mutex directly, so the Extension Host holds
 * it through a short-lived PowerShell helper (`resources/claim-instance.ps1`)
 * whose lifetime is exactly the critical section:
 *
 *  - Node spawns the helper; the helper answers `ACQUIRED` / `ACQUIRED-ABANDONED`
 *    or `TIMEOUT` on stdout;
 *  - release writes a release marker; the helper calls `ReleaseMutex` and exits;
 *  - if the Extension Host crashes, the helper notices the parent PID is gone and
 *    exits, so the kernel abandons the mutex and the next contender recovers;
 *  - the helper is not a supervisor: it exists only while one operation holds the
 *    claim and exits immediately afterwards.
 *
 * The detached reaper acquires the same named mutex directly in PowerShell, with
 * no helper. If it cannot acquire within its bounded wait it exits without
 * killing anything (a live owner exists). A failed/unknown claim state is
 * fail-closed: no stop, no cleanup, and adoption is not reported.
 *
 * ## Re-entrancy
 *
 * One Extension Host operation may nest another for the same instance (adoption
 * verifies the launch token and may stop a proven-gone service). Inside one
 * process the claim is reference-counted so the helper is spawned once and the
 * kernel mutex is only released on the outermost release. The reaper is a
 * different process, so it waits on the mutex while the Extension Host works.
 *
 * ## Non-Windows fallback
 *
 * The detached reaper only exists on Windows. On other platforms this module uses
 * a bounded lease file so a reload cannot run two adoptions concurrently, and
 * documents that it is a fallback: the authoritative, proof-carrying primitive of
 * this feature is the Windows mutex above.
 */

const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawn } = require("node:child_process");

/** Holder kinds. The reaper must use `reaper`; extension-host operations use `host`. */
const CLAIM_KINDS = Object.freeze({
  EXTENSION_HOST: "host",
  REAPER: "reaper",
});

/** Default acquisition wait for an Extension Host operation. */
const DEFAULT_WAIT_MS = 15_000;
/** Lease used only by the non-Windows fallback. */
const DEFAULT_LEASE_MS = 120_000;
/** Prefix of the kernel mutex name; both Node and the reaper must use it verbatim. */
const MUTEX_PREFIX = "Local\\skill-studio-instance-claim-";

const heldByThisProcess = new Map();

function claimKey(directory, instanceId) {
  return `${path.resolve(directory)}|${instanceId}`;
}

/** Kernel mutex name for one instance. */
function mutexName(instanceId) {
  return `${MUTEX_PREFIX}${instanceId}`;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function helperScriptPath() {
  // `resources/` ships next to `chat/` in the VSIX; tests resolve the same file.
  return path.resolve(__dirname, "..", "resources", "claim-instance.ps1");
}

/**
 * Read one line from a child's stdout, or null on timeout/exit/error.
 * @returns {Promise<{ line: string | null, exited: boolean }>}
 */
function readFirstLine(child, timeoutMs) {
  return new Promise((resolve) => {
    let buffer = "";
    let settled = false;
    const finish = (line, exited) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ line, exited });
    };
    const timer = setTimeout(() => finish(null, false), timeoutMs);
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk) => {
      buffer += chunk;
      const newline = buffer.indexOf("\n");
      if (newline >= 0) finish(buffer.slice(0, newline).trim(), false);
    });
    child.on("error", () => finish(null, true));
    child.on("exit", () => finish(null, true));
  });
}

function spawnMutexHelper({ instanceId, releaseFile, waitMs, scriptPath }) {
  const script = scriptPath ?? helperScriptPath();
  if (!script || !fs.existsSync(script)) return null;
  const args = [
    "-NoProfile",
    "-NonInteractive",
    "-ExecutionPolicy",
    "Bypass",
    "-File",
    script,
    "-Name",
    mutexName(instanceId),
    "-ReleaseFile",
    releaseFile,
    "-ParentPid",
    String(process.pid),
    "-WaitSeconds",
    String(Math.max(1, Math.ceil(waitMs / 1000))),
  ];
  return spawn("powershell.exe", args, { windowsHide: true, stdio: ["ignore", "pipe", "ignore"] });
}

/**
 * Acquire the claim through the PowerShell named-mutex helper (Windows).
 *
 * @returns {Promise<{ ok: true, claim: object, reentrant: boolean } | { ok: false, reason: string }>}
 */
async function acquireWindowsClaim(options) {
  const directory = options.directory;
  const instanceId = options.instanceId;
  const kind = options.kind === CLAIM_KINDS.REAPER ? CLAIM_KINDS.REAPER : CLAIM_KINDS.EXTENSION_HOST;
  const waitMs = Number.isFinite(options.waitMs) ? Math.max(0, options.waitMs) : DEFAULT_WAIT_MS;
  try {
    fs.mkdirSync(directory, { recursive: true });
  } catch {
    return { ok: false, reason: "claim-io-error" };
  }
  const startedAt = Date.now();
  const nonce = crypto.randomBytes(6).toString("hex");
  const releaseFile = path.join(directory, `.claim-release.${instanceId}.${process.pid}.${nonce}`);
  const child = spawnMutexHelper({ instanceId, releaseFile, waitMs, scriptPath: options.helperScript });
  if (!child) return { ok: false, reason: "claim-unavailable" };
  const answer = await readFirstLine(child, waitMs + 30_000);
  const acquiredLine = answer.line === "ACQUIRED" || answer.line === "ACQUIRED-ABANDONED";
  if (!acquiredLine) {
    if (child.exitCode === null) {
      try {
        child.kill();
      } catch {
        // already gone
      }
    }
    return {
      ok: false,
      reason: answer.line === "TIMEOUT" ? "claim-busy" : "claim-unavailable",
    };
  }
  const claim = {
    backend: "win32-mutex",
    instanceId,
    directory,
    kind,
    name: mutexName(instanceId),
    claimId: `${mutexName(instanceId)}:${nonce}`,
    releaseFile,
    child,
    held: true,
    acquiredAfterMs: Date.now() - startedAt,
  };
  return { ok: true, claim, reentrant: false, abandoned: answer.line === "ACQUIRED-ABANDONED" };
}

/** Whether the helper owning a Windows claim is still alive. */
function windowsClaimHeld(claim) {
  if (!claim || claim.held !== true) return false;
  if (claim.child.killed === true) return false;
  if (claim.child.exitCode !== null || claim.child.signalCode !== null) return false;
  return true;
}

/** Wait for a helper process to exit, bounded by `timeoutMs`. */
function waitForChildExit(child, timeoutMs) {
  return new Promise((resolve) => {
    if (!child || child.exitCode !== null) {
      resolve(true);
      return;
    }
    const timer = setTimeout(() => resolve(false), timeoutMs);
    child.once("exit", () => {
      clearTimeout(timer);
      resolve(true);
    });
  });
}

async function releaseWindowsClaim(claim, options = {}) {
  const log = typeof options.log === "function" ? options.log : () => {};
  if (!claim || claim.held !== true) return { released: false };
  claim.held = false;
  try {
    fs.writeFileSync(claim.releaseFile, "release\n", "utf8");
  } catch {
    // The helper also exits when the parent disappears; below is the fast path.
  }
  // Prefer a clean ReleaseMutex (not an abandonment): the next contender then
  // acquires normally. Killing is only a timeout fallback; the kernel still
  // releases the mutex, but marks it abandoned.
  const graceful = await waitForChildExit(claim.child, options.releaseTimeoutMs ?? 5000);
  if (!graceful) {
    try {
      claim.child.kill();
    } catch {
      // already gone
    }
  }
  try {
    if (claim.child.stdout) claim.child.stdout.destroy();
  } catch {
    // already closed
  }
  try {
    fs.rmSync(claim.releaseFile, { force: true });
  } catch {
    // best effort
  }
  log("instance.claim.released", { instanceId: claim.instanceId, graceful });
  return { released: true, graceful };
}

// ------------------------------------------------------- non-Windows fallback

function leaseFileName(instanceId) {
  return `${instanceId}.claim`;
}

function readLeaseClaim(directory, instanceId) {
  try {
    const parsed = JSON.parse(fs.readFileSync(path.join(directory, leaseFileName(instanceId)), "utf8"));
    if (!parsed || typeof parsed.claimId !== "string") return null;
    return parsed;
  } catch {
    return null;
  }
}

async function acquireLeaseClaim(options) {
  const directory = options.directory;
  const instanceId = options.instanceId;
  const waitMs = Number.isFinite(options.waitMs) ? Math.max(0, options.waitMs) : DEFAULT_WAIT_MS;
  const leaseMs = Number.isFinite(options.leaseMs) ? options.leaseMs : DEFAULT_LEASE_MS;
  const pollMs = Number.isFinite(options.pollMs) ? Math.max(10, options.pollMs) : 100;
  const log = typeof options.log === "function" ? options.log : () => {};
  try {
    fs.mkdirSync(directory, { recursive: true });
  } catch {
    return { ok: false, reason: "claim-io-error" };
  }
  const claimFile = path.join(directory, leaseFileName(instanceId));
  const deadline = Date.now() + waitMs;
  for (;;) {
    const claim = {
      instanceId,
      kind: options.kind === CLAIM_KINDS.REAPER ? CLAIM_KINDS.REAPER : CLAIM_KINDS.EXTENSION_HOST,
      claimId: `${instanceId}:${process.pid}:${crypto.randomBytes(4).toString("hex")}`,
      pid: process.pid,
      leaseUntil: Date.now() + leaseMs,
      createdAt: new Date().toISOString(),
    };
    try {
      fs.writeFileSync(claimFile, `${JSON.stringify(claim)}\n`, { encoding: "utf8", flag: "wx" });
      return {
        ok: true,
        claim: {
          backend: "lease",
          ...claim,
          directory,
          file: claimFile,
          held: true,
          name: claimFile,
        },
        reentrant: false,
      };
    } catch (error) {
      if (!error || error.code !== "EEXIST") return { ok: false, reason: "claim-io-error" };
    }
    const current = readLeaseClaim(directory, instanceId);
    const now = Date.now();
    if (!current || now < Number(current.leaseUntil)) {
      if (now >= deadline) return { ok: false, reason: current ? "claim-busy" : "claim-unknown" };
      await sleep(pollMs);
      continue;
    }
    // Lease expired. This fallback has no process-identity proof, which is exactly
    // why it is only used on non-Windows hosts where no detached reaper exists.
    log("instance.claim.lease-stale-recovered", { instanceId, previousClaim: current.claimId });
    try {
      fs.rmSync(claimFile, { force: true });
    } catch {
      // best effort; the retry will observe the state again
    }
    continue;
  }
}

function releaseLeaseClaim(claim, options = {}) {
  const log = typeof options.log === "function" ? options.log : () => {};
  if (!claim || claim.held !== true) return { released: false };
  claim.held = false;
  try {
    const current = readLeaseClaim(claim.directory, claim.instanceId);
    if (current && current.claimId === claim.claimId) fs.rmSync(claim.file, { force: true });
  } catch {
    // best effort
  }
  log("instance.claim.released", { instanceId: claim.instanceId });
  return { released: true };
}

// ------------------------------------------------------------------- public API

/**
 * Acquire the per-instance cross-process claim.
 *
 * Re-entrant inside this process: a nested acquisition (e.g. adoption -> stop of
 * the same instance) shares the outer claim. The kernel mutex (Windows) or the
 * lease file (fallback) is only released on the outermost release.
 *
 * @param {{
 *   directory: string,
 *   instanceId: string,
 *   kind?: string,
 *   waitMs?: number,
 *   pollMs?: number,
 *   leaseMs?: number,
 *   log?: (event: string, data?: object) => void,
 * }} options
 * @returns {Promise<{ ok: true, claim: object, reentrant: boolean, abandoned?: boolean }
 *   | { ok: false, reason: "claim-busy" | "claim-unknown" | "claim-unavailable" | "claim-io-error" | "no-instance-id" }>}
 */
async function acquireInstanceClaim(options) {
  const instanceId = options && typeof options.instanceId === "string" ? options.instanceId : "";
  if (instanceId === "") return { ok: false, reason: "no-instance-id" };
  const directory = options.directory;
  const log = typeof options.log === "function" ? options.log : () => {};
  const key = claimKey(directory, instanceId);
  const nested = heldByThisProcess.get(key);
  if (nested) {
    nested.count += 1;
    return { ok: true, claim: nested.claim, reentrant: true };
  }
  const result =
    process.platform === "win32" ? await acquireWindowsClaim(options) : await acquireLeaseClaim(options);
  if (!result.ok) {
    log("instance.claim.refused", { instanceId, kind: options.kind ?? CLAIM_KINDS.EXTENSION_HOST, reason: result.reason });
    return result;
  }
  heldByThisProcess.set(key, { claim: result.claim, count: 1 });
  log("instance.claim.acquired", {
    instanceId,
    kind: result.claim.kind,
    backend: result.claim.backend,
    abandoned: result.abandoned === true,
  });
  return result;
}

/** Whether this handle still owns the claim (fencing before a destructive step). */
function claimHeld(handle) {
  if (!handle || handle.held !== true) return false;
  if (handle.backend === "win32-mutex") return windowsClaimHeld(handle);
  try {
    const current = readLeaseClaim(handle.directory, handle.instanceId);
    return Boolean(current && current.claimId === handle.claimId);
  } catch {
    return false;
  }
}

/** Release one acquisition; nested acquisitions release one level. */
async function releaseInstanceClaim(handle, options = {}) {
  if (!handle) return { released: false };
  const key = claimKey(handle.directory, handle.instanceId);
  const nested = heldByThisProcess.get(key);
  if (nested && nested.claim === handle) {
    nested.count -= 1;
    if (nested.count > 0) return { released: false, nested: true };
    heldByThisProcess.delete(key);
  }
  return handle.backend === "win32-mutex" ? await releaseWindowsClaim(handle, options) : releaseLeaseClaim(handle, options);
}

module.exports = {
  CLAIM_KINDS,
  DEFAULT_LEASE_MS,
  DEFAULT_WAIT_MS,
  MUTEX_PREFIX,
  acquireInstanceClaim,
  claimHeld,
  mutexName,
  releaseInstanceClaim,
};
