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
/**
 * How long the detached reaper waits for the Extension Host's per-instance claim
 * before giving up. Adoption (verify the launch token + persist `running`) is the
 * only long holder; the reaper must not kill while that claim is held, and after
 * the wait it simply exits (a live owner exists).
 */
const REAPER_CLAIM_WAIT_SECONDS = 30;
/** DSH series this build was verified against; theme sync fails closed elsewhere. */
const SUPPORTED_DSH_SERIES = "0.2.2";

/**
 * Persisted states beyond `running`/`dormant`.
 *
 * - `cleanup-pending`: a stop was attempted but the process/identity could not be
 *   proven gone. The record, its identity and the launch token are retained so a
 *   later verified stop or adoption can still act. This is explicitly **not**
 *   `gone`.
 * - `stopped`: the detached reaper proved the service gone. The record is a
 *   tombstone so the next activation can delete the record *and* the
 *   SecretStorage launch token (the reaper cannot read VS Code secrets).
 */
const INSTANCE_STATE = Object.freeze({
  RUNNING: "running",
  DORMANT: "dormant",
  CLEANUP_PENDING: "cleanup-pending",
  STOPPED: "stopped",
  STALE: "stale",
});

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

/**
 * Prefix for every PowerShell probe script.
 *
 * Windows PowerShell 5.1 encodes redirected stdout with the system ANSI/OEM code
 * page, while Node decodes it as UTF-8. A non-ASCII path or command line (e.g. a
 * CJK user profile under `%LOCALAPPDATA%`) would therefore be mojibake, and every
 * identity comparison (listener ownership, command-line containment, executable
 * path) would fail on such machines. Forcing the probe's stdout to UTF-8 makes the
 * bytes and the decoder agree; it does not change any parsed field.
 */
const PS_UTF8_STDOUT = `[Console]::OutputEncoding=[System.Text.UTF8Encoding]::new($false); `;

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
 * `includeCommandLine` adds the command line to the answer. It is opt-in because
 * the command line is diagnostic/ownership evidence, not part of the minimal
 * PID identity, and because older unit fakes answer with the three-field form.
 *
 * @param {number} pid
 * @param {{ execFile?: Function, timeoutMs?: number, platform?: NodeJS.Platform, includeCommandLine?: boolean }} [options]
 * @returns {Promise<{ pid: number, creationTime: string, executablePath: string, commandLine?: string } | null | { probeFailed: true }>}
 */
async function probeWindowsProcess(pid, options = {}) {
  if (!Number.isInteger(pid) || pid <= 0) return null;
  if (options.platform && options.platform !== "win32") return null;
  const execFile = options.execFile ?? require("node:child_process").execFile;
  const includeCommandLine = options.includeCommandLine === true;
  const fields = includeCommandLine
    ? `$p.CreationDate.ToUniversalTime().ToString('o')+'||'+$p.ExecutablePath+'||'+$p.CommandLine`
    : `$p.CreationDate.ToUniversalTime().ToString('o')+'|'+$p.ExecutablePath`;
  const script =
    PS_UTF8_STDOUT +
    `$ErrorActionPreference='Stop'; ` +
    `$p=Get-CimInstance Win32_Process -Filter 'ProcessId=${pid}'; ` +
    `if($p){ Write-Output (${fields}) } else { Write-Output 'MISSING' }`;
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
  if (includeCommandLine) {
    const parts = text.split("||");
    if (parts.length < 2) return PROBE_FAILED;
    return {
      pid,
      creationTime: parts[0],
      executablePath: parts[1],
      commandLine: parts.slice(2).join("||"),
    };
  }
  const separator = text.lastIndexOf("|");
  if (separator < 0) return PROBE_FAILED;
  return { pid, creationTime: text.slice(0, separator), executablePath: text.slice(separator + 1) };
}

/** Normalise a filesystem path for command-line containment checks. */
function normalizePathText(value) {
  return String(value ?? "").replaceAll("/", "\\").replaceAll("\\\\", "\\").toLowerCase();
}

/** Whether a command line embeds one exact filesystem directory (our instance home). */
function commandLineMentionsPath(commandLine, directory) {
  const text = normalizePathText(commandLine);
  const wanted = normalizePathText(directory);
  return wanted !== "" && text.includes(wanted);
}

/**
 * Find the process that owns a loopback listening port.
 *
 * This is what makes the **service** identity recoverable. The extension starts
 * `dsh.cmd` through `cmd.exe` on Windows, so the `ChildProcess` handle is the
 * `cmd.exe` wrapper, not the Electron/Node process that actually runs DSH. The
 * wrapper can disappear (extension-host teardown, `cmd.exe` deciding the batch is
 * done) while the server keeps serving, and a record carrying the wrapper PID then
 * looks "gone" even though the session and port are alive. The listening socket
 * owner is the server itself, and its command line embeds the unique instance
 * directory (the `--patch` paths), so it is both the real service PID and a
 * per-instance ownership fact.
 *
 * Outcomes: a process object; `null` (nothing listens on that port — definitely
 * no service); `PROBE_FAILED` (the probe itself failed → unknown).
 *
 * @param {number} port
 * @param {{ execFile?: Function, timeoutMs?: number, platform?: NodeJS.Platform }} [options]
 * @returns {Promise<{ pid: number, creationTime: string, executablePath: string, commandLine: string } | null | { probeFailed: true }>}
 */
async function probeWindowsListener(port, options = {}) {
  if (!Number.isInteger(port) || port <= 0) return null;
  if ((options.platform ?? process.platform) !== "win32") return null;
  const execFile = options.execFile ?? require("node:child_process").execFile;
  const script =
    PS_UTF8_STDOUT +
    `$ErrorActionPreference='Stop'; ` +
    // Port-only: DSH is launched with `--host 127.0.0.1`, but a forced/legacy
    // wildcard bind must still be found instead of silently looking "gone".
    `$c=Get-NetTCPConnection -State Listen -LocalPort ${port} -ErrorAction SilentlyContinue | Select-Object -First 1; ` +
    `if($c){ ` +
    `  $p=Get-CimInstance Win32_Process -Filter ('ProcessId='+$c.OwningProcess); ` +
    `  if($p){ Write-Output ([string]$p.ProcessId+'||'+$p.CreationDate.ToUniversalTime().ToString('o')+'||'+$p.ExecutablePath+'||'+$p.CommandLine) } ` +
    `  else { Write-Output 'MISSING' } ` +
    `} else { Write-Output 'MISSING' }`;
  const output = await new Promise((resolve) => {
    execFile(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-Command", script],
      { windowsHide: true, timeout: options.timeoutMs ?? 8000, maxBuffer: 256 * 1024 },
      (error, stdout) => resolve({ error, stdout: String(stdout ?? "") }),
    );
  });
  if (output.error) return PROBE_FAILED;
  const text = output.stdout.trim();
  if (text === "MISSING") return null;
  const parts = text.split("||");
  const pid = Number.parseInt(parts[0], 10);
  if (!Number.isInteger(pid) || pid <= 0 || parts.length < 3) return PROBE_FAILED;
  return {
    pid,
    creationTime: parts[1],
    executablePath: parts[2],
    commandLine: parts.slice(3).join("||"),
  };
}

/**
 * Classify what currently serves a recorded loopback authority.
 *
 * - `match`: a listener exists and its command line embeds our instance directory;
 * - `foreign`: something else owns the port (never kill or adopt it);
 * - `none`: nothing is listening (the service is definitely gone);
 * - `unknown`: the probe failed, so no decision may be made.
 *
 * @param {{ port: number, instanceDirectory?: string | null }} record
 * @param {{ probeListener?: Function, platform?: NodeJS.Platform }} [options]
 * @returns {Promise<{ status: "match" | "foreign" | "none" | "unknown", process?: object }>}
 */
async function inspectAuthority(record, options = {}) {
  const probeListener = options.probeListener ?? probeWindowsListener;
  if (!record || !Number.isInteger(record.port) || record.port <= 0) return { status: "none" };
  let listener;
  try {
    listener = await probeListener(record.port, options);
  } catch {
    return { status: "unknown" };
  }
  if (listener && listener.probeFailed === true) return { status: "unknown" };
  if (!listener) return { status: "none" };
  // A record without the per-instance directory cannot prove that this listener is
  // ours. Treat it as unknown, never as a match: this result authorizes kills.
  if (!record.instanceDirectory) return { status: "unknown", process: listener, reason: "no-instance-directory" };
  if (!commandLineMentionsPath(listener.commandLine, record.instanceDirectory)) {
    return { status: "foreign", process: listener };
  }
  return { status: "match", process: listener };
}

/** The service identity stored in a record, or null for a legacy wrapper-only record. */
function recordedService(record) {
  const service = record && record.service;
  if (!service || !Number.isInteger(service.pid) || service.pid <= 0) return null;
  return service;
}

function nonEmptyText(value) {
  return typeof value === "string" && value.trim() !== "";
}

/**
 * Whether a schema-v2 record carries *every* identity fact a stop needs.
 *
 * A v2 record's identity is: service PID + creation time + executable path + the
 * instance-specific command line (the `--patch` paths embed the unique instance
 * directory) + that directory. A stop/cleanup must never silently skip one of
 * them: a record with a missing field is UNKNOWN, not "verified with fewer
 * checks". Legacy schema-1 records keep their narrower wrapper identity.
 *
 * @param {object} record
 * @returns {string | null} the missing fact, or null when complete
 */
function missingServiceIdentity(record) {
  if (!record || typeof record !== "object") return "no-record";
  if (!Number.isInteger(record.pid) || record.pid <= 0) return "pid";
  if (!nonEmptyText(record.processCreationTime)) return "processCreationTime";
  if (!nonEmptyText(record.executablePath)) return "executablePath";
  if (!nonEmptyText(record.serviceCommandLine)) return "serviceCommandLine";
  if (!nonEmptyText(record.instanceDirectory)) return "instanceDirectory";
  return null;
}

/**
 * Whether a complete stop safeguard is required for this record.
 *
 * Schema v2 (everything this build writes) requires the full identity. A record
 * without a schema number is a legacy/test record and keeps the historical
 * creation-time + executable policy; it must not be silently upgraded.
 */
function requiresFullIdentity(record, options = {}) {
  if (typeof options.requireFullIdentity === "boolean") return options.requireFullIdentity;
  return Number(record && record.schema) >= 2;
}

/**
 * Build the v2 record identity for the real service process.
 *
 * @param {object} listener answer from `probeWindowsListener`
 * @param {{ port: number, authority: string, instanceDirectory: string }} extra
 * @returns {object}
 */
function serviceRecordFields(listener, extra) {
  const service = {
    pid: listener.pid,
    creationTime: listener.creationTime ?? null,
    executablePath: listener.executablePath ?? null,
    commandLine: listener.commandLine ?? null,
    port: extra.port,
    authority: extra.authority,
  };
  return {
    schema: 2,
    pid: service.pid,
    processCreationTime: service.creationTime,
    executablePath: service.executablePath,
    serviceCommandLine: service.commandLine,
    instanceDirectory: extra.instanceDirectory,
    port: extra.port,
    authority: extra.authority,
    service,
  };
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
    PS_UTF8_STDOUT +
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
 * The exit code is reported to the caller instead of being collapsed into a
 * boolean: `taskkill` returning success is not proof that the service exited (the
 * caller must re-probe the identity), and a non-zero exit code must keep the
 * record/token instead of being treated as "stopped".
 *
 * @param {number} pid
 * @param {{ execFile?: Function, timeoutMs?: number }} [options]
 * @returns {Promise<{ ok: boolean, exitCode: number | null, error?: string }>}
 */
async function killProcessTree(pid, options = {}) {
  if (!Number.isInteger(pid) || pid <= 0) return { ok: false, exitCode: null, error: "invalid-pid" };
  const execFile = options.execFile ?? require("node:child_process").execFile;
  return await new Promise((resolve) => {
    execFile(
      "taskkill",
      ["/pid", String(pid), "/T", "/F"],
      { windowsHide: true, timeout: options.timeoutMs ?? 10_000 },
      (error, stdout, stderr) => {
        if (!error) {
          resolve({ ok: true, exitCode: 0 });
          return;
        }
        resolve({
          ok: false,
          exitCode: typeof error.code === "number" ? error.code : null,
          error: String((stderr || stdout || error.message || "")).trim().slice(0, 500) || String(error.message),
        });
      },
    );
  });
}

function samePath(left, right) {
  const normalize = (value) => String(value).replaceAll("/", "\\").toLowerCase();
  return normalize(left) === normalize(right);
}

/**
 * Wrap a process probe so it also returns the live command line. Used for the
 * schema-v2 stop path: the instance-specific command line is part of identity.
 */
function commandLineProbe(probe) {
  const base = typeof probe === "function" ? probe : probeWindowsProcess;
  return (pid, options) => base(pid, { ...options, includeCommandLine: true });
}

/**
 * Re-probe one record's process and classify the identity.
 *
 * The record is only `verified` when the live process's creation time matches the
 * recorded one (a recycled PID cannot pass) and the executable path agrees. A
 * record without a recorded creation time can never be proven, so it is
 * `unknown` — and therefore never authorised for a kill.
 *
 * With `requireFullIdentity` (schema v2, always used by the stop/cleanup paths in
 * this build) the executable path, the recorded instance-specific command line
 * and the unique instance directory are mandatory too: a missing field, an
 * unreadable command line or a command line that does not embed the instance
 * directory is UNKNOWN/MISMATCH. The check is never skipped because a field is
 * absent.
 *
 * @param {object} record
 * @param {{ probeProcess?: Function, platform?: NodeJS.Platform, timeoutMs?: number, requireFullIdentity?: boolean }} [options]
 * @returns {Promise<{ status: string, reason: string, process?: object }>}
 */
async function probeRecordIdentity(record, options = {}) {
  if (!record || !Number.isInteger(record.pid) || record.pid <= 0) {
    return { status: PROCESS_IDENTITY.UNKNOWN, reason: "no-recorded-pid" };
  }
  const full = requiresFullIdentity(record, options);
  if (full) {
    const missing = missingServiceIdentity(record);
    if (missing === "processCreationTime") {
      return { status: PROCESS_IDENTITY.UNKNOWN, reason: "no-recorded-creation-time" };
    }
    if (missing === "executablePath") {
      return { status: PROCESS_IDENTITY.UNKNOWN, reason: "no-recorded-executable-path" };
    }
    if (missing === "serviceCommandLine") {
      return { status: PROCESS_IDENTITY.UNKNOWN, reason: "no-recorded-service-command-line" };
    }
    if (missing === "instanceDirectory") {
      return { status: PROCESS_IDENTITY.UNKNOWN, reason: "no-recorded-instance-directory" };
    }
  }
  const probe = full
    ? commandLineProbe(options.probeProcess ?? probeWindowsProcess)
    : options.probeProcess ?? probeWindowsProcess;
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
  if (full) {
    // The probe is wrapped to include the command line; absence of it means the
    // live identity cannot be proven, which is UNKNOWN (fail-closed).
    if (typeof current.commandLine !== "string" || current.commandLine === "") {
      return { status: PROCESS_IDENTITY.UNKNOWN, reason: "command-line-unknown", process: current };
    }
    if (!commandLineMentionsPath(current.commandLine, record.instanceDirectory)) {
      return { status: PROCESS_IDENTITY.MISMATCH, reason: "command-line-mismatch", process: current };
    }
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
  const identity = await probeRecordIdentity(record, {
    ...resolved,
    requireFullIdentity: requiresFullIdentity(record, resolved),
  });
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

/** Normalise a taskkill result into `{ ok, exitCode }`. */
function normalizeKillResult(value) {
  if (value === false) return { ok: false, exitCode: null };
  if (value === undefined || value === null || value === true) return { ok: true, exitCode: 0 };
  if (typeof value === "object") {
    if (value.ok === false) return { ok: false, exitCode: Number.isInteger(value.exitCode) ? value.exitCode : null };
    if (value.ok === true) return { ok: true, exitCode: Number.isInteger(value.exitCode) ? value.exitCode : 0 };
    if (typeof value.exitCode === "number") {
      return { ok: value.exitCode === 0, exitCode: value.exitCode };
    }
    return { ok: false, exitCode: null };
  }
  // Legacy test doubles (and older callers) returned a truthy non-object.
  return { ok: Boolean(value), exitCode: null };
}

/**
 * Stop one recorded process under the verified identity policy.
 *
 * The record and its SecretStorage entry are only removed once the process is
 * proven gone (either because it already was, or after a verified kill and a
 * wait). A recycled PID is marked stale instead of killed; an unreadable probe
 * leaves the record untouched, so no unrelated process can ever be force-killed.
 *
 * A `taskkill` exit code is not proof that the service exited: after the kill the
 * recorded identity is re-probed, and only a proven-gone process authorises the
 * record/token cleanup. A failed kill, or a successful kill whose exit cannot be
 * confirmed, persists `cleanup-pending` and keeps both the record and the token.
 *
 * Callbacks are injected so this module stays `vscode`-free and testable:
 *  - `removeRecord(record)` removes the registry record;
 *  - `forgetSecret(instanceId)` deletes the launch-token secret;
 *  - `markStale(record, decision)` marks an unverifiable record without touching
 *    the process;
 *  - `markCleanupPending(record, decision)` persists the UNKNOWN/stop-unconfirmed
 *    state without deleting the record or the token;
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
 *   markCleanupPending?: (record: object, decision: object) => unknown,
 *   log?: (event: string, data?: object) => void,
 *   platform?: NodeJS.Platform,
 *   goneTimeoutMs?: number,
 *   gonePollMs?: number,
 *   requireFullIdentity?: boolean,
 * } | Function} [options] stop options, or just the process probe
 * @returns {Promise<{
 *   instanceId: string | null,
 *   pid: number | null,
 *   action: string,
 *   status: string,
 *   reason: string,
 *   killed: boolean,
 *   cleaned: boolean,
 *   killExitCode: number | null,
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
    killExitCode: null,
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
  const markCleanupPending = async (reason) => {
    if (typeof resolved.markCleanupPending !== "function") return;
    try {
      await resolved.markCleanupPending(record, { ...decision, reason });
    } catch (error) {
      log("instance.stop.mark-pending-failed", { error: String(error && error.message ? error.message : error) });
    }
  };

  if (decision.action === STOP_ACTION.CLEANUP) {
    log("instance.stop.cleanup", { instanceId: result.instanceId, reason: decision.reason });
    await cleanup();
    return result;
  }

  if (decision.action === STOP_ACTION.LEAVE) {
    // Never kill on mismatch/unknown. A recycled PID is marked stale so it can
    // never be mistaken for a live owned instance again; an UNKNOWN probe, a
    // missing identity field or an unreadable command line is persisted as
    // cleanup-pending: the record, its identity and the launch token are kept so a
    // later retry (or an authenticated adoption) can still recover the instance.
    if (decision.status === PROCESS_IDENTITY.MISMATCH && typeof resolved.markStale === "function") {
      try {
        await resolved.markStale(record, decision);
      } catch (error) {
        log("instance.stop.mark-stale-failed", { error: String(error && error.message ? error.message : error) });
      }
    }
    if (decision.status === PROCESS_IDENTITY.UNKNOWN) await markCleanupPending(decision.reason);
    log("instance.stop.refused", {
      instanceId: result.instanceId,
      reason: decision.reason,
      status: decision.status,
    });
    return result;
  }

  // VERIFIED: the record still describes this exact process, so the kill is safe.
  // Fencing: the caller may still own the cross-process claim; if it was lost
  // (helper/reaper crash), no destructive step is allowed.
  if (typeof resolved.assertClaim === "function") {
    let held = false;
    try {
      held = (await resolved.assertClaim()) === true;
    } catch {
      held = false;
    }
    if (!held) {
      log("instance.stop.claim-lost", { instanceId: result.instanceId });
      await markCleanupPending("claim-lost");
      return result;
    }
  }
  const killTree = typeof resolved.killTree === "function" ? resolved.killTree : killProcessTree;
  const waitForGone = typeof resolved.waitForGone === "function" ? resolved.waitForGone : waitForProcessGone;
  let kill;
  try {
    kill = normalizeKillResult(await killTree(result.pid));
  } catch (error) {
    log("instance.stop.kill-failed", {
      instanceId: result.instanceId,
      error: String(error && error.message ? error.message : error),
    });
    await markCleanupPending("taskkill-error");
    return result;
  }
  result.killExitCode = kill.exitCode;
  if (!kill.ok) {
    // taskkill returned a failure exit code. The service may still be alive; keep
    // the record, the identity and the launch token.
    log("instance.stop.kill-failed", {
      instanceId: result.instanceId,
      exitCode: kill.exitCode,
      error: "taskkill failed",
    });
    await markCleanupPending("taskkill-failed");
    return result;
  }
  result.killed = true;
  const gone = await waitForGone(record, resolved);
  if (!gone) {
    // taskkill exit 0 is NOT proof that the service is gone. Keep the record so
    // the next attempt re-verifies the same identity instead of assuming success.
    log("instance.stop.still-running", { instanceId: result.instanceId, exitCode: kill.exitCode });
    await markCleanupPending("process-still-alive");
    return result;
  }
  await cleanup();
  log("instance.stop.killed", { instanceId: result.instanceId, pid: result.pid, exitCode: kill.exitCode });
  return result;
}

/**
 * Resolve the process a verified stop may act on, or refuse.
 *
 * - A verified recorded service PID is the target.
 * - Otherwise the listening socket is inspected. A listener whose command line
 *   embeds this instance's directory is the same service under a repaired PID and
 *   becomes the target; a foreign listener or an unreadable probe blocks the stop.
 * - When nothing listens, the original record is returned so `stopVerified` can
 *   either kill a still-proven wrapper or clean up a provably gone process.
 *
 * This is intentionally separate from `stopVerified` (which never probes the
 * socket) so the "may I touch this authority?" decision is testable and so a
 * foreign process can never be killed just because a stale record names its port.
 *
 * @param {object} record
 * @param {{ probeProcess?: Function, probeListener?: Function, platform?: NodeJS.Platform }} [options]
 * @returns {Promise<{ record?: object, blocked?: string, cleanupOnly?: boolean }>}
 */
async function resolveStopTarget(record, options = {}) {
  if (!record) return { blocked: "no-record" };
  const strict = requiresFullIdentity(record, options);
  if (strict) {
    // Schema v2: never fall back to a listener "repair" when the record itself
    // lacks an identity fact. A stop must fail closed and keep the record/token.
    const missing = missingServiceIdentity(record);
    if (missing) {
      return { blocked: `record-identity-incomplete:${missing}` };
    }
  }
  const service = recordedService(record);
  let identity = null;
  if (service) {
    identity = await probeRecordIdentity(
      {
        ...record,
        pid: service.pid,
        processCreationTime: service.creationTime,
        executablePath: service.executablePath,
      },
      { ...options, requireFullIdentity: strict },
    );
    if (identity.status === PROCESS_IDENTITY.VERIFIED) return { record };
  } else {
    identity = await probeRecordIdentity(record, { ...options, requireFullIdentity: strict });
  }
  // An UNKNOWN recorded identity is never "repaired" into a killable target: the
  // recorded process cannot be identified, so a stop must fail closed and keep the
  // record and the launch token for a later verified attempt.
  if (strict && identity.status === PROCESS_IDENTITY.UNKNOWN) {
    return { blocked: `identity-unknown:${identity.reason}` };
  }
  const authority = await inspectAuthority(record, options);
  if (authority.status === "match") {
    return {
      record: {
        ...record,
        ...serviceRecordFields(authority.process, {
          port: record.port,
          authority: record.authority,
          instanceDirectory: record.instanceDirectory ?? null,
        }),
      },
    };
  }
  if (authority.status === "foreign") {
    // The recorded process is provably gone; the old port now belongs to an
    // unrelated process. The record/token are meaningless and may be forgotten,
    // but the foreign process itself must never be touched.
    //
    // Only the *process* facts may prove "gone". A MISMATCH caused by a corrupt or
    // unreadable command-line/executable field does not prove the recorded service
    // disappeared, so it must never authorise cleanup while the service could be
    // alive: that would delete a live instance's identity and launch token.
    const provenGone =
      identity.status === PROCESS_IDENTITY.GONE ||
      (identity.status === PROCESS_IDENTITY.MISMATCH && identity.reason === "creation-time-mismatch");
    if (provenGone) {
      return { record, cleanupOnly: true };
    }
    return { blocked: "authority-foreign" };
  }
  if (authority.status === "unknown") return { blocked: "listener-unknown" };
  return { record };
}

/**
 * Delete a `stopped` tombstone (and its launch token) once its service is proven
 * gone.
 *
 * The detached reaper cannot read VS Code's SecretStorage, so after it proved a
 * service gone it leaves a tombstone instead of deleting the record. The next
 * activation calls this: the identity is re-probed, and only a proven-gone
 * (GONE) or provably recycled (MISMATCH) service authorises deleting the record
 * and the token. Anything UNKNOWN keeps the tombstone so no recovery material is
 * lost on an unreadable probe.
 *
 * @param {object} record
 * @param {{
 *   probeProcess?: Function,
 *   platform?: NodeJS.Platform,
 *   removeRecord?: (record: object) => unknown,
 *   forgetSecret?: (instanceId: string) => unknown,
 *   log?: (event: string, data?: object) => void,
 * }} [options]
 * @returns {Promise<{ cleaned: boolean, status: string, reason: string, instanceId: string | null }>}
 */
async function cleanupStoppedRecord(record, options = {}) {
  const log = typeof options.log === "function" ? options.log : () => {};
  const instanceId = record && typeof record.instanceId === "string" ? record.instanceId : null;
  if (!record || record.state !== INSTANCE_STATE.STOPPED) {
    return { cleaned: false, status: "not-stopped", reason: "not-stopped", instanceId };
  }
  const identity = await probeRecordIdentity(record, {
    ...options,
    requireFullIdentity: requiresFullIdentity(record, options),
  });
  if (identity.status === PROCESS_IDENTITY.GONE || identity.status === PROCESS_IDENTITY.MISMATCH) {
    try {
      // Forget the token first: if it fails, the tombstone (and identity) must stay
      // so a later activation can retry. Removing the record first would leave an
      // unreachable secret on a failed cleanup.
      if (typeof options.forgetSecret === "function" && instanceId) await options.forgetSecret(instanceId);
      if (typeof options.removeRecord === "function") await options.removeRecord(record);
    } catch (error) {
      log("instance.cleanup.failed", { instanceId, error: String(error && error.message ? error.message : error) });
      return { cleaned: false, status: identity.status, reason: "cleanup-callback-failed", instanceId };
    }
    log("instance.cleanup.removed", { instanceId, status: identity.status, reason: identity.reason });
    return { cleaned: true, status: identity.status, reason: identity.reason, instanceId };
  }
  log("instance.cleanup.kept", { instanceId, status: identity.status, reason: identity.reason });
  return { cleaned: false, status: identity.status, reason: identity.reason, instanceId };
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
 * ## Why the token is the primary service proof
 *
 * The launch token is printed once by the child this extension spawned, is stored
 * only in VS Code's SecretStorage, and is bound to one authority. If it still
 * redeems at the recorded authority, a service is alive there and it is ours. That
 * remains true when the recorded **PID** does not: the OS may have recycled the
 * PID, or the recorded process may have been the `cmd.exe` wrapper while the
 * server is a different descendant. The process table is therefore used to pick a
 * safe **kill target** and to repair the record, not to decide whether the instance
 * itself still exists.
 *
 * ## Result states (what the caller may do)
 *
 * - `ok: true`, `state: "alive"` — adopt. `recordPatch` carries the service
 *   identity to migrate a v1/wrapper-only record or to repair a recycled PID.
 * - `state: "gone"` — the service is definitely not running; cleanup the record
 *   and it is safe to start a new instance.
 * - `state: "unverified"` — an unreadable probe, a recycled PID with no token
 *   proof, a rejected/transport-failed launch token, or an authority owned by
 *   something we cannot identify. The caller must **not** start a second instance
 *   and must not kill the live-but-unauthenticated process: that is how a
 *   duplicate or a lost session would be born. Only an explicit user Stop may
 *   stop it.
 *
 * @param {object} record
 * @param {{
 *   probeProcess?: Function,
 *   probeListener?: Function,
 *   redeem?: (authority: string) => Promise<{ cookie: string, port: number, authority: string } | null>,
 *   platform?: NodeJS.Platform,
 *   allowReidentify?: boolean,
 * }} [options]
 * @returns {Promise<{
 *   ok: boolean,
 *   state: "alive" | "gone" | "unverified",
 *   reason: string,
 *   host?: object,
 *   process?: object,
 *   recordPatch?: object,
 * }>}
 */
async function verifyInstance(record, options = {}) {
  if (!record || record.owner !== OWNER_ID) {
    return { ok: false, state: "unverified", reason: "not-ours" };
  }
  const service = recordedService(record);
  const target = service
    ? {
        ...record,
        pid: service.pid,
        processCreationTime: service.creationTime,
        executablePath: service.executablePath,
      }
    : record;

  // Adoption's proof is the launch token bound to this authority, not the process
  // table: the recorded PID may legitimately be the vanished `cmd.exe` wrapper, or
  // have been recycled. The full schema-v2 process identity is therefore required
  // by the STOP path only (a kill needs the strongest possible target proof), never
  // silently imposed here.
  const identity = await probeRecordIdentity(target, { ...options, requireFullIdentity: false });
  if (identity.status === PROCESS_IDENTITY.UNKNOWN) {
    return { ok: false, state: "unverified", reason: "process-unknown", process: identity.process };
  }
  if (!record.authority || !record.port) {
    return { ok: false, state: "unverified", reason: "no-authority" };
  }
  const redeem = options.redeem;
  if (typeof redeem !== "function") {
    return { ok: false, state: "unverified", reason: "no-redeemer" };
  }

  // A legacy record without a service identity has no listener contract. Keep the
  // original fail-closed behaviour (a recycled wrapper PID is never adopted) unless
  // the caller explicitly allows token-based re-identification for migration.
  if (!service && identity.status === PROCESS_IDENTITY.MISMATCH && options.allowReidentify !== true) {
    return { ok: false, state: "unverified", reason: "process-mismatch", process: identity.process };
  }

  const canInspectAuthority = typeof options.probeListener === "function" && (options.platform ?? process.platform) === "win32";
  const authority = canInspectAuthority ? await inspectAuthority(record, options) : null;
  const authorityDead = authority !== null && (authority.status === "none" || authority.status === "foreign");

  let host = null;
  let redeemError = null;
  try {
    host = await redeem(record.authority);
  } catch (error) {
    redeemError = error;
  }
  if (redeemError) {
    // A transport failure on a provably gone process/listener is the ordinary
    // "the service died" case: the caller may clean the record and start a new
    // instance. If the listener is still ours (or its state is unknown), the
    // failure says nothing and must stay fail-closed.
    if ((identity.status === PROCESS_IDENTITY.GONE || identity.status === PROCESS_IDENTITY.MISMATCH) && authorityDead) {
      return { ok: false, state: "gone", reason: "process-gone", process: identity.process };
    }
    return {
      ok: false,
      state: "unverified",
      reason: `redeem-failed: ${redeemError && redeemError.message ? redeemError.message : String(redeemError)}`,
      process: identity.process,
    };
  }
  if (!host) {
    // An explicit token rejection. It is not, by itself, evidence that the
    // instance is dead: a transient HTTP/protocol problem is the caller's to
    // distinguish, and even a real rejection means "cannot authenticate", not
    // "kill the live session". Only a proven-gone process with no live listener
    // may be cleaned up; everything else is fail-closed and left for the user's
    // explicit Stop.
    if ((identity.status === PROCESS_IDENTITY.GONE || identity.status === PROCESS_IDENTITY.MISMATCH) && authorityDead) {
      return { ok: false, state: "gone", reason: "process-gone", process: identity.process };
    }
    return { ok: false, state: "unverified", reason: "launch-token-rejected", process: identity.process };
  }
  if (Number(host.port) !== Number(record.port) || host.authority !== record.authority) {
    return { ok: false, state: "unverified", reason: "authority-mismatch", process: identity.process };
  }

  // The token proves the service at this authority. Resolve the process that
  // actually owns the socket so the record can be repaired/upgraded and so a later
  // stop has a verified target. Tests that do not inject a listener probe keep the
  // historical behaviour; a non-Windows host has no `cmd.exe` wrapper to resolve.
  if (!canInspectAuthority || !authority) {
    return { ok: true, state: "alive", reason: "verified", process: identity.process, host };
  }
  if (authority.status === "unknown") {
    return { ok: false, state: "unverified", reason: "listener-unknown", process: identity.process };
  }
  if (authority.status === "none") {
    return { ok: false, state: "unverified", reason: "service-listener-missing", process: identity.process };
  }
  if (authority.status === "foreign") {
    return { ok: false, state: "unverified", reason: "service-authority-foreign", process: identity.process };
  }
  const listener = authority.process;
  const recordPatch = serviceRecordFields(listener, {
    port: record.port,
    authority: record.authority,
    instanceDirectory: record.instanceDirectory ?? null,
  });
  const sameProcess = identity.status === PROCESS_IDENTITY.VERIFIED && listener.pid === target.pid;
  return {
    ok: true,
    state: "alive",
    reason: sameProcess ? "verified" : "service-reidentified",
    process: listener,
    host,
    recordPatch,
  };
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
  if (options.windowAlive !== false) return false;
  // A foreign record's dead extension-host PID is not enough during a reload: the
  // old host is dead but the new one is about to adopt this record. Require the
  // heartbeat to be stale too, so another window cannot steal a reloading window's
  // live instance and rewrite its owner mid-reload.
  const heartbeat = Date.parse(String(record.heartbeatAt ?? record.startedAt ?? ""));
  const now = options.now ?? Date.now();
  const staleMs = options.staleMs ?? STALE_HEARTBEAT_MS;
  return !Number.isFinite(heartbeat) || now - heartbeat > staleMs;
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
 *   now?: number,
 *   staleMs?: number,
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
    .filter((record) =>
      canAdopt(record, {
        windowId,
        windowAlive: windowAliveFor(record),
        now: options.now,
        staleMs: options.staleMs,
      }),
    );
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
  INSTANCE_STATE,
  OWNER_ENV,
  OWNER_ID,
  OWNER_VALUE,
  PROBE_FAILED,
  PROCESS_IDENTITY,
  REAPER_CLAIM_WAIT_SECONDS,
  REAPER_GRACE_SECONDS,
  STALE_HEARTBEAT_MS,
  STOP_ACTION,
  SUPPORTED_DSH_SERIES,
  InstanceRegistry,
  canAdopt,
  chooseRestorable,
  cleanupStoppedRecord,
  commandFingerprint,
  commandLineMentionsPath,
  createInstanceId,
  decideStop,
  dshCompatibility,
  inspectAuthority,
  janitorDecision,
  killProcessTree,
  launchSecretKey,
  missingServiceIdentity,
  probeProcessAlive,
  probeRecordIdentity,
  probeWindowsListener,
  probeWindowsProcess,
  recordSafeToForget,
  recordedService,
  requiresFullIdentity,
  resolveStopTarget,
  serviceRecordFields,
  stopVerified,
  verifyInstance,
  waitForProcessGone,
  workspaceKey,
};
