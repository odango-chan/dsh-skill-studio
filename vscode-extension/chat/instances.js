"use strict";

/**
 * Instance identity, ownership verification, verified stops and the persisted
 * instance registry.
 *
 * Product rule this module exists to enforce: **this extension only ever reuses a
 * DSH process it started for this VS Code window.** A DSH the user started (the
 * Desktop app, a terminal `dsh web`, another application) is never adopted,
 * never themed and never stopped.
 *
 * A PID or a port alone is not an identity: both are reused by the OS, and a
 * port can be taken by any process. An owned instance is therefore described by
 * a record that carries several independent facts, and it counts as owned only
 * when all of them still agree:
 *
 *  - the record was written by this extension (`owner`);
 *  - the process is alive and its **creation time** matches the recorded one, so
 *    a recycled PID cannot pass;
 *  - the executable path matches;
 *  - the command fingerprint (launcher + argument list) matches;
 *  - the recorded loopback authority is the one the process still serves;
 *  - the per-start launch token, stored only in VS Code's SecretStorage, still
 *    redeems at that authority. This is the strongest proof: the token is
 *    printed once by the child this process started and is bound to that exact
 *    authority.
 *
 * ## Stopping is always identity-verified
 *
 * The registry lives on disk and survives an extension-host reload, so a PID in a
 * record may be hours old by the time a later activation reads it. Reusing the
 * PID alone would let the extension force-kill an unrelated process (including a
 * DSH the user started). Every stop therefore goes through `stopVerified`:
 *
 *  - re-probe PID, creation time and executable path first;
 *  - only a **verified** identity may be killed (`taskkill /T /F`);
 *  - a **gone** process just loses its now-meaningless record/secret;
 *  - a **mismatch** (recycled PID) or an **unknown** probe is never killed; the
 *    record is marked stale and left for inspection.
 *
 * ## Windows and cross-window ownership
 *
 * A record also carries the id of the VS Code window that wrote it (`windowId`)
 * and that window's extension-host process id (`windowProcessId`). The janitor and
 * adoption only ever touch a record this window owns, or a foreign record whose
 * owning window process is **provably dead**; a live other window's instance is
 * never killed or stolen. Any uncertainty about liveness means "do nothing".
 *
 * The registry is one small JSON file per instance under the extension's global
 * storage, so an extension-host reload can find and re-verify what the previous
 * host started. Records are also heartbeated while a window owns them, which is
 * what lets a later activation reap the instance of a window that has closed
 * (VS Code exposes no "window is closing" event, so cleanup is deferred rather
 * than guessed).
 */

const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

/** Marker env var set on every DSH child this extension starts. */
const OWNER_ENV = "DSH_SKILL_STUDIO_OWNER";
/** Marker value version, so a stale value is not trusted. */
const OWNER_VALUE = "skill-studio-vscode";
/** This extension's id, recorded as the instance owner. */
const OWNER_ID = "odango-chan.skill-studio";
/** $DSH_HOME value that binds a child to the instance that started it. */
const INSTANCE_ENV = "DSH_SKILL_STUDIO_INSTANCE";
/** A heartbeat older than this means the owning window is gone (default 90 s). */
const STALE_HEARTBEAT_MS = 90_000;
/** How often a live owner refreshes its heartbeat. */
const HEARTBEAT_INTERVAL_MS = 15_000;
/**
 * Grace period (seconds) before the detached reaper may stop a dormant instance.
 *
 * Must be comfortably longer than a real VS Code extension-host reload: the reload
 * has to start the new extension host, restore the Chat view and adopt the record
 * (which rewrites its state/heartbeat and cancels the reaper). 20 s was shorter
 * than a slow reload under load, so the reaper killed the instance before adoption
 * and the DSH session was lost. The cost of the larger window is that a real window
 * close is cleaned up after up to ~2 minutes instead of 20 s; adoption inside the
 * window still cancels the reaper immediately.
 */
const REAPER_GRACE_SECONDS = 120;
/** DSH series this build was verified against; theme sync fails closed elsewhere. */
const SUPPORTED_DSH_SERIES = "0.2.2";

/** Identity states a stop/adoption decision is based on. */
const PROCESS_IDENTITY = Object.freeze({
  VERIFIED: "verified",
  GONE: "gone",
  MISMATCH: "mismatch",
  UNKNOWN: "unknown",
});

/** Actions `stopVerified` may take. `kill` is only ever returned for VERIFIED. */
const STOP_ACTION = Object.freeze({
  KILL: "kill",
  CLEANUP: "cleanup",
  LEAVE: "leave",
});

/**
 * Sentinel returned by process probes when the probe itself failed.
 *
 * It is deliberately NOT `null`: `null` means "the process does not exist"
 * (`MISSING`), which legitimately decides cleanup/stop, while a failed probe must
 * be treated as UNKNOWN so a transient PowerShell error, timeout or unparseable
 * answer can never delete the record of a live instance or authorise a kill.
 */
const PROBE_FAILED = Object.freeze({ probeFailed: true });

/** Token used by the extension-diagnostics code to name a launch token secret. */
function launchSecretKey(instanceId) {
  return `skillStudio.dshInstance.${instanceId}.launchToken`;
}

/** Unique instance id, lowercase hex. */
function createInstanceId() {
  return crypto.randomBytes(12).toString("hex");
}

/** Stable hash of the exact command this extension asked DSH to run. */
function commandFingerprint({ launcher, args }) {
  const text = JSON.stringify({ launcher: String(launcher ?? ""), args: (args ?? []).map(String) });
  return crypto.createHash("sha256").update(text).digest("hex");
}

/** Stable workspace identity for one VS Code window. */
function workspaceKey(folders) {
  const list = (folders ?? []).map(String).slice().sort();
  if (list.length === 0) return "no-workspace";
  return crypto.createHash("sha256").update(list.join("\n")).digest("hex").slice(0, 24);
}

/**
 * Read one Windows process's creation time and executable path.
 *
 * Injected everywhere so unit tests do not need the OS. The default uses the
 * PowerShell CIM API because `wmic` is removed from current Windows 11 builds and
 * `tasklist` does not expose a creation time.
 *
 * Three outcomes are distinct: a process object (identity facts), `null` (the PID
 * does not exist — `MISSING`), and `PROBE_FAILED` (the probe itself failed:
 * exec error, timeout or unparseable output). Only `null` may lead to cleanup;
 * `PROBE_FAILED` must map to UNKNOWN.
 *
 * @param {number} pid
 * @param {{ execFile?: Function, timeoutMs?: number, platform?: NodeJS.Platform }} [options]
 * @returns {Promise<{ pid: number, creationTime: string, executablePath: string } | null | { probeFailed: true }>}
 */
async function probeWindowsProcess(pid, options = {}) {
  if (!Number.isInteger(pid) || pid <= 0) return null;
  if (options.platform && options.platform !== "win32") return null;
  const execFile = options.execFile ?? require("node:child_process").execFile;
  const script =
    `$ErrorActionPreference='Stop'; ` +
    `$p=Get-CimInstance Win32_Process -Filter 'ProcessId=${pid}'; ` +
    `if($p){ Write-Output ($p.CreationDate.ToUniversalTime().ToString('o')+'|'+$p.ExecutablePath) } else { Write-Output 'MISSING' }`;
  const output = await new Promise((resolve) => {
    execFile(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-Command", script],
      { windowsHide: true, timeout: options.timeoutMs ?? 8000, maxBuffer: 64 * 1024 },
      (error, stdout) => resolve({ error, stdout: String(stdout ?? "") }),
    );
  });
  // An exec error / timeout means the process state is unknown, not gone.
  if (output.error) return PROBE_FAILED;
  const text = output.stdout.trim();
  if (text === "MISSING") return null;
  const separator = text.lastIndexOf("|");
  if (separator < 0) return PROBE_FAILED;
  return { pid, creationTime: text.slice(0, separator), executablePath: text.slice(separator + 1) };
}

/**
 * Whether a process with this PID is alive, as a tri-state answer.
 *
 * `true` proves a process owns the PID; `false` proves none does (so the owning
 * window is gone); `null` means the answer is unavailable and a caller must treat
 * liveness as unknown. A recycled PID can only produce a false `true` here (it
 * looks alive), which can delay cleanup but can never authorize a kill.
 *
 * @param {number} pid
 * @param {{ execFile?: Function, platform?: NodeJS.Platform, timeoutMs?: number }} [options]
 * @returns {Promise<boolean | null>}
 */
async function probeProcessAlive(pid, options = {}) {
  if (!Number.isInteger(pid) || pid <= 0) return null;
  if ((options.platform ?? process.platform) !== "win32") return null;
  const execFile = options.execFile ?? require("node:child_process").execFile;
  const script =
    `$ErrorActionPreference='Stop'; ` +
    `$p=Get-CimInstance Win32_Process -Filter 'ProcessId=${pid}'; ` +
    `if($p){ Write-Output 'ALIVE' } else { Write-Output 'MISSING' }`;
  const output = await new Promise((resolve) => {
    execFile(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-Command", script],
      { windowsHide: true, timeout: options.timeoutMs ?? 8000, maxBuffer: 64 * 1024 },
      (error, stdout) => resolve({ error, stdout: String(stdout ?? "") }),
    );
  });
  if (output.error) return null;
  const text = output.stdout.trim();
  if (text === "ALIVE") return true;
  if (text === "MISSING") return false;
  return null;
}

/**
 * Kill one process tree. This is the **only** taskkill call site in the extension;
 * policy (whether a kill is allowed at all) lives in `stopVerified`/`decideStop`.
 *
 * @param {number} pid
 * @param {{ execFile?: Function, timeoutMs?: number }} [options]
 * @returns {Promise<boolean>} whether taskkill was invoked
 */
async function killProcessTree(pid, options = {}) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  const execFile = options.execFile ?? require("node:child_process").execFile;
  await new Promise((resolve) => {
    execFile(
      "taskkill",
      ["/pid", String(pid), "/T", "/F"],
      { windowsHide: true, timeout: options.timeoutMs ?? 10_000 },
      () => resolve(),
    );
  });
  return true;
}

function samePath(left, right) {
  const normalize = (value) => String(value).replaceAll("/", "\\").toLowerCase();
  return normalize(left) === normalize(right);
}

/**
 * Re-probe one record's process and classify the identity.
 *
 * The record is only `verified` when the live process's creation time matches the
 * recorded one (a recycled PID cannot pass) and the executable path agrees. A
 * record without a recorded creation time can never be proven, so it is
 * `unknown` — and therefore never authorised for a kill.
 *
 * @param {object} record
 * @param {{ probeProcess?: Function, platform?: NodeJS.Platform, timeoutMs?: number }} [options]
 * @returns {Promise<{ status: string, reason: string, process?: object }>}
 */
async function probeRecordIdentity(record, options = {}) {
  if (!record || !Number.isInteger(record.pid) || record.pid <= 0) {
    return { status: PROCESS_IDENTITY.UNKNOWN, reason: "no-recorded-pid" };
  }
  const probe = options.probeProcess ?? probeWindowsProcess;
  let current;
  try {
    current = await probe(record.pid, options);
  } catch (error) {
    return {
      status: PROCESS_IDENTITY.UNKNOWN,
      reason: "probe-error",
      error: String(error && error.message ? error.message : error),
    };
  }
  // A failed probe is unknown, never "gone": cleanup/stop decisions must not act
  // on it, or a transient PowerShell failure would drop a live instance's record.
  if (current && current.probeFailed === true) {
    return { status: PROCESS_IDENTITY.UNKNOWN, reason: "probe-error" };
  }
  if (!current) return { status: PROCESS_IDENTITY.GONE, reason: "process-gone" };
  if (!record.processCreationTime) {
    return { status: PROCESS_IDENTITY.UNKNOWN, reason: "no-recorded-creation-time", process: current };
  }
  if (current.creationTime !== record.processCreationTime) {
    return { status: PROCESS_IDENTITY.MISMATCH, reason: "creation-time-mismatch", process: current };
  }
  if (record.executablePath && !current.executablePath) {
    // The recorded executable is part of the identity; if the probe cannot read
    // the live path the process cannot be proven, so it must not be killed.
    return { status: PROCESS_IDENTITY.UNKNOWN, reason: "executable-unknown", process: current };
  }
  if (record.executablePath && current.executablePath && !samePath(record.executablePath, current.executablePath)) {
    return { status: PROCESS_IDENTITY.MISMATCH, reason: "executable-mismatch", process: current };
  }
  return { status: PROCESS_IDENTITY.VERIFIED, reason: "verified", process: current };
}

/** Allow `stopVerified(record, probe)` as well as `stopVerified(record, options)`. */
function normalizeStopOptions(options) {
  return typeof options === "function" ? { probeProcess: options } : options ?? {};
}

/**
 * Decide what may be done to a recorded process. Pure apart from the injected
 * probe, so the whole security policy is unit-testable without an OS or `vscode`.
 *
 * @param {object} record
 * @param {object | Function} [options] stop options, or just the process probe
 * @returns {Promise<{ action: string, status: string, reason: string, process?: object }>}
 */
async function decideStop(record, options = {}) {
  const resolved = normalizeStopOptions(options);
  const identity = await probeRecordIdentity(record, resolved);
  if (identity.status === PROCESS_IDENTITY.VERIFIED) {
    return { action: STOP_ACTION.KILL, ...identity };
  }
  if (identity.status === PROCESS_IDENTITY.GONE) {
    return { action: STOP_ACTION.CLEANUP, ...identity };
  }
  // A recycled PID or an unreadable probe must never authorise a kill.
  return { action: STOP_ACTION.LEAVE, ...identity };
}

/** Poll until the verified process is gone (or its PID is provably recycled). */
async function waitForProcessGone(record, options = {}) {
  const probe = options.probeProcess ?? probeWindowsProcess;
  const deadline = Date.now() + (options.goneTimeoutMs ?? 5000);
  const intervalMs = options.gonePollMs ?? 150;
  for (;;) {
    let current = null;
    let probeFailed = false;
    try {
      current = await probe(record.pid, options);
    } catch {
      probeFailed = true;
    }
    if (probeFailed) return false;
    if (current && current.probeFailed === true) return false;
    if (!current) return true;
    if (record.processCreationTime && current.creationTime !== record.processCreationTime) return true;
    if (Date.now() >= deadline) return false;
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
}

/**
 * Stop one recorded process under the verified identity policy.
 *
 * The record and its SecretStorage entry are only removed once the process is
 * proven gone (either because it already was, or after a verified kill and a
 * wait). A recycled PID is marked stale instead of killed; an unreadable probe
 * leaves the record untouched, so no unrelated process can ever be force-killed.
 *
 * Callbacks are injected so this module stays `vscode`-free and testable:
 *  - `removeRecord(record)` removes the registry record;
 *  - `forgetSecret(instanceId)` deletes the launch-token secret;
 *  - `markStale(record, decision)` marks an unverifiable record without touching
 *    the process;
 *  - `log(event, data)` records what happened.
 *
 * @param {object} record
 * @param {{
 *   probeProcess?: Function,
 *   killTree?: (pid: number) => Promise<unknown>,
 *   waitForGone?: (record: object, options: object) => Promise<boolean>,
 *   removeRecord?: (record: object) => unknown,
 *   forgetSecret?: (instanceId: string) => unknown,
 *   markStale?: (record: object, decision: object) => unknown,
 *   log?: (event: string, data?: object) => void,
 *   platform?: NodeJS.Platform,
 *   goneTimeoutMs?: number,
 *   gonePollMs?: number,
 * } | Function} [options] stop options, or just the process probe
 * @returns {Promise<{
 *   instanceId: string | null,
 *   pid: number | null,
 *   action: string,
 *   status: string,
 *   reason: string,
 *   killed: boolean,
 *   cleaned: boolean,
 * }>}
 */
async function stopVerified(record, options = {}) {
  const resolved = normalizeStopOptions(options);
  const log = typeof resolved.log === "function" ? resolved.log : () => {};
  const decision = await decideStop(record, resolved);
  const result = {
    instanceId: record && typeof record.instanceId === "string" ? record.instanceId : null,
    pid: record && Number.isInteger(record.pid) ? record.pid : null,
    action: decision.action,
    status: decision.status,
    reason: decision.reason,
    killed: false,
    cleaned: false,
  };
  const cleanup = async () => {
    if (typeof resolved.removeRecord === "function") {
      try {
        await resolved.removeRecord(record);
      } catch (error) {
        log("instance.stop.record-remove-failed", { error: String(error && error.message ? error.message : error) });
      }
    }
    if (typeof resolved.forgetSecret === "function" && result.instanceId) {
      try {
        await resolved.forgetSecret(result.instanceId);
      } catch (error) {
        log("instance.stop.secret-forget-failed", { error: String(error && error.message ? error.message : error) });
      }
    }
    result.cleaned = true;
  };

  if (decision.action === STOP_ACTION.CLEANUP) {
    log("instance.stop.cleanup", { instanceId: result.instanceId, reason: decision.reason });
    await cleanup();
    return result;
  }

  if (decision.action === STOP_ACTION.LEAVE) {
    // Never kill on mismatch/unknown. A recycled PID is marked stale so it can
    // never be mistaken for a live owned instance again; an unreadable probe is
    // left exactly as it is, so a transient PowerShell failure can be retried on
    // the next activation instead of permanently blacklisting a healthy instance.
    if (decision.status === PROCESS_IDENTITY.MISMATCH && typeof resolved.markStale === "function") {
      try {
        await resolved.markStale(record, decision);
      } catch (error) {
        log("instance.stop.mark-stale-failed", { error: String(error && error.message ? error.message : error) });
      }
    }
    log("instance.stop.refused", {
      instanceId: result.instanceId,
      reason: decision.reason,
      status: decision.status,
    });
    return result;
  }

  // VERIFIED: the record still describes this exact process, so the kill is safe.
  const killTree = typeof resolved.killTree === "function" ? resolved.killTree : killProcessTree;
  const waitForGone = typeof resolved.waitForGone === "function" ? resolved.waitForGone : waitForProcessGone;
  try {
    await killTree(result.pid);
    result.killed = true;
  } catch (error) {
    log("instance.stop.kill-failed", {
      instanceId: result.instanceId,
      error: String(error && error.message ? error.message : error),
    });
    return result;
  }
  const gone = await waitForGone(record, resolved);
  if (!gone) {
    // Keep the record: the process could not be proven gone, so the next attempt
    // must re-verify it instead of assuming success.
    log("instance.stop.still-running", { instanceId: result.instanceId });
    return result;
  }
  await cleanup();
  log("instance.stop.killed", { instanceId: result.instanceId, pid: result.pid });
  return result;
}

/**
 * Whether a registry record (and its launch-token secret) may be forgotten after a
 * stop attempt.
 *
 * A record may only be dropped once the process it describes is proven gone:
 *  - `liveChild: true` — this extension host owns the `ChildProcess` handle it just
 *    stopped/exited, so the handle itself is the proof; or
 *  - the `stopVerified` result reports `cleaned: true`, i.e. the process was
 *    already gone or a verified kill was followed by a confirmed exit.
 *
 * A verified kill whose wait timed out (`action:"kill", killed:true,
 * cleaned:false`) keeps the record: dropping it would leave a still-running
 * process with no identity left to re-verify or stop later (an orphan). The same
 * applies to a `leave`/unknown decision.
 *
 * @param {{ liveChild?: boolean, stop?: { cleaned?: boolean } | null }} [options]
 * @returns {boolean}
 */
function recordSafeToForget(options = {}) {
  if (options.liveChild === true) return true;
  return Boolean(options.stop && options.stop.cleaned === true);
}

/**
 * Verify that a registry record still describes a live DSH host this extension
 * started. Returns the authentication material to talk to it, or a reason.
 *
 * @param {object} record
 * @param {{
 *   probeProcess?: Function,
 *   redeem?: (authority: string) => Promise<{ cookie: string, port: number, authority: string } | null>,
 *   platform?: NodeJS.Platform,
 * }} [options]
 * @returns {Promise<{ ok: boolean, reason: string, host?: { port: number, authority: string, cookie: string, source: string }, process?: object }>}
 */
async function verifyInstance(record, options = {}) {
  if (!record || record.owner !== OWNER_ID) return { ok: false, reason: "not-ours" };
  const identity = await probeRecordIdentity(record, options);
  if (identity.status === PROCESS_IDENTITY.GONE) return { ok: false, reason: "process-gone" };
  if (identity.status === PROCESS_IDENTITY.MISMATCH) {
    // The recorded PID now belongs to a different process. This is a restore
    // decision only: `stopVerified` will never kill on this signal.
    return { ok: false, reason: "process-mismatch" };
  }
  if (identity.status === PROCESS_IDENTITY.UNKNOWN) return { ok: false, reason: "process-unknown" };
  if (!record.authority || !record.port) return { ok: false, reason: "no-authority" };
  const redeem = options.redeem;
  if (typeof redeem !== "function") return { ok: false, reason: "no-redeemer" };
  let host = null;
  try {
    host = await redeem(record.authority);
  } catch (error) {
    return { ok: false, reason: `redeem-failed: ${error && error.message ? error.message : String(error)}`, process: identity.process };
  }
  if (!host) return { ok: false, reason: "launch-token-rejected", process: identity.process };
  if (Number(host.port) !== Number(record.port) || host.authority !== record.authority) {
    return { ok: false, reason: "authority-mismatch", process: identity.process };
  }
  return { ok: true, reason: "verified", process: identity.process, host };
}

/**
 * Classify an instance record against the DSH series this build was verified
 * against. Pure so the restore path can re-validate a persisted version.
 *
 * @param {string | null | undefined} version
 * @param {{ supportedSeries?: string, source?: string }} [options]
 * @returns {{ ok: boolean, reason: string, dshVersion: string | null, supportedSeries: string, source: string }}
 */
function dshCompatibility(version, options = {}) {
  const dshVersion = typeof version === "string" && version.trim() !== "" ? version.trim() : null;
  const supportedSeries = options.supportedSeries ?? SUPPORTED_DSH_SERIES;
  const supported = typeof dshVersion === "string" && dshVersion.startsWith(supportedSeries);
  return {
    ok: supported,
    reason: supported ? "supported" : dshVersion === null ? "dsh-version-unknown" : `unsupported-dsh:${dshVersion}`,
    dshVersion,
    supportedSeries,
    source: options.source ?? "probe",
  };
}

/**
 * Registry of DSH instances this extension started, persisted as one JSON file
 * per instance.
 */
class InstanceRegistry {
  /**
   * @param {{
   *   directory: string,
   *   fs?: typeof fs,
   *   log?: (event: string, data?: object) => void,
   *   now?: () => number,
   * }} options
   */
  constructor(options) {
    this.directory = options.directory;
    this.fs = options.fs ?? fs;
    this.log = options.log ?? (() => {});
    this.now = options.now ?? (() => Date.now());
  }

  /** Ensure the registry directory exists. */
  ensure() {
    try {
      this.fs.mkdirSync(this.directory, { recursive: true });
    } catch {
      // Reading an empty registry is still the safe behaviour.
    }
  }

  /** @returns {string[]} every record file path. */
  files() {
    try {
      return this.fs
        .readdirSync(this.directory)
        .filter((name) => name.endsWith(".json"))
        .map((name) => path.join(this.directory, name));
    } catch {
      return [];
    }
  }

  /** @returns {object[]} every readable record, newest first. */
  list() {
    const records = [];
    for (const file of this.files()) {
      try {
        const record = JSON.parse(this.fs.readFileSync(file, "utf8"));
        if (record && typeof record.instanceId === "string") records.push(record);
      } catch {
        // A corrupt record is ignored; it carries no verified identity anyway.
      }
    }
    records.sort((left, right) => String(right.startedAt ?? "").localeCompare(String(left.startedAt ?? "")));
    return records;
  }

  /** Read one record by instance id. */
  get(instanceId) {
    try {
      const record = JSON.parse(this.fs.readFileSync(this.fileFor(instanceId), "utf8"));
      return record && record.instanceId === instanceId ? record : null;
    } catch {
      return null;
    }
  }

  /** Write one record atomically enough for a crash not to leave valid JSON garbage. */
  save(record) {
    this.ensure();
    const file = this.fileFor(record.instanceId);
    const temporary = `${file}.${process.pid}.tmp`;
    this.fs.writeFileSync(temporary, `${JSON.stringify(record, null, 2)}\n`, "utf8");
    this.fs.renameSync(temporary, file);
    return record;
  }

  /** Refresh the heartbeat (and extra fields) of a live record. */
  touch(instanceId, patch = {}) {
    const record = this.get(instanceId);
    if (!record) return null;
    const next = { ...record, ...patch, heartbeatAt: new Date(this.now()).toISOString() };
    this.save(next);
    return next;
  }

  /** Remove a record. */
  remove(instanceId) {
    try {
      this.fs.rmSync(this.fileFor(instanceId), { force: true });
      return true;
    } catch {
      return false;
    }
  }

  /** Absolute path of one record file. */
  fileFor(instanceId) {
    return path.join(this.directory, `${instanceId}.json`);
  }
}

/** A record whose owning window may still exist (or whose liveness is unknown). */
function isRetiredState(record) {
  return record.state === "stopped" || record.state === "stale";
}

/**
 * Whether this window may adopt a registry record.
 *
 * Only two cases are allowed:
 *  (a) a record this same window wrote (a Chat reopen, or the previous extension
 *      host after a reload — `windowId` survives an extension-host reload);
 *  (b) a foreign record whose owning window process is **provably dead** (a
 *      crashed window), which would otherwise leak its orphaned instance.
 *
 * A live other window's instance is never adopted, and unknown liveness counts as
 * live.
 *
 * @param {object} record
 * @param {{ windowId?: string, windowAlive?: boolean | null }} [options]
 * @returns {boolean}
 */
function canAdopt(record, options = {}) {
  if (!record || record.owner !== OWNER_ID) return false;
  if (typeof record.instanceId !== "string") return false;
  if (isRetiredState(record)) return false;
  if (options.windowId && record.windowId === options.windowId) return true;
  return options.windowAlive === false;
}

/**
 * Pick the record this window should try to restore.
 *
 * Candidates are filtered by `canAdopt` (no foreign live window is ever stolen),
 * then ranked: this window's own record first, then the most recently
 * heartbeated one (the previous extension host of this same window after a
 * reload). Ownership is still re-verified before the record is used.
 *
 * @param {object[]} records
 * @param {{
 *   workspaceKey: string,
 *   windowId?: string,
 *   windowAlive?: (record: object) => boolean | null,
 * }} options
 * @returns {object | null}
 */
function chooseRestorable(records, options = {}) {
  const windowId = options.windowId;
  const windowAliveFor = typeof options.windowAlive === "function" ? options.windowAlive : () => null;
  const candidates = (records ?? [])
    .filter((record) => record && record.owner === OWNER_ID)
    .filter((record) => record.workspaceKey === options.workspaceKey)
    .filter((record) => typeof record.instanceId === "string")
    .filter((record) => canAdopt(record, { windowId, windowAlive: windowAliveFor(record) }));
  if (candidates.length === 0) return null;
  candidates.sort((left, right) => {
    const ownLeft = windowId && left.windowId === windowId ? 1 : 0;
    const ownRight = windowId && right.windowId === windowId ? 1 : 0;
    if (ownLeft !== ownRight) return ownRight - ownLeft;
    const l = Date.parse(String(left.heartbeatAt ?? left.startedAt ?? "")) || 0;
    const r = Date.parse(String(right.heartbeatAt ?? right.startedAt ?? "")) || 0;
    return r - l;
  });
  return candidates[0] ?? null;
}

/**
 * Decide whether the stale-heartbeat janitor may act on one record.
 *
 * The janitor may only touch a record this window owns, or a foreign record whose
 * owning window process is provably dead. A live other window's record — or one
 * whose liveness cannot be established — is never touched. The returned action
 * only authorises a **verified** stop; the process identity is re-probed inside
 * `stopVerified`, so even a stale own record cannot be killed by PID alone.
 *
 * @param {object} record
 * @param {{
 *   windowId?: string,
 *   windowAlive?: boolean | null,
 *   now?: number,
 *   staleMs?: number,
 * }} [options]
 * @returns {"stop" | "skip"}
 */
function janitorDecision(record, options = {}) {
  if (!record || record.owner !== OWNER_ID) return "skip";
  if (typeof record.instanceId !== "string" || isRetiredState(record)) return "skip";
  const now = options.now ?? Date.now();
  const staleMs = options.staleMs ?? STALE_HEARTBEAT_MS;
  const heartbeat = Date.parse(String(record.heartbeatAt ?? record.startedAt ?? ""));
  const stale = !Number.isFinite(heartbeat) || now - heartbeat > staleMs;
  if (!stale) return "skip";
  const own = typeof options.windowId === "string" && record.windowId === options.windowId;
  if (!own && options.windowAlive !== false) return "skip";
  return "stop";
}

module.exports = {
  HEARTBEAT_INTERVAL_MS,
  INSTANCE_ENV,
  OWNER_ENV,
  OWNER_ID,
  OWNER_VALUE,
  PROBE_FAILED,
  PROCESS_IDENTITY,
  REAPER_GRACE_SECONDS,
  STALE_HEARTBEAT_MS,
  STOP_ACTION,
  SUPPORTED_DSH_SERIES,
  InstanceRegistry,
  canAdopt,
  chooseRestorable,
  commandFingerprint,
  createInstanceId,
  decideStop,
  dshCompatibility,
  janitorDecision,
  killProcessTree,
  launchSecretKey,
  probeProcessAlive,
  probeRecordIdentity,
  probeWindowsProcess,
  recordSafeToForget,
  stopVerified,
  verifyInstance,
  waitForProcessGone,
  workspaceKey,
};
