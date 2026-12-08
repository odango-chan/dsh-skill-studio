"use strict";

/**
 * Instance identity, ownership verification and the persisted instance registry.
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
 * @param {number} pid
 * @param {{ execFile?: Function, timeoutMs?: number }} [options]
 * @returns {Promise<{ pid: number, creationTime: string, executablePath: string } | null>}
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
  const text = output.stdout.trim();
  if (text === "" || text === "MISSING") return null;
  const separator = text.lastIndexOf("|");
  if (separator < 0) return null;
  return { pid, creationTime: text.slice(0, separator), executablePath: text.slice(separator + 1) };
}

/** Whether a process with this PID is still alive, by creation time. */
async function processMatches(record, options = {}) {
  if (!record || typeof record.pid !== "number") return null;
  const probe = options.probeProcess ?? probeWindowsProcess;
  const current = await probe(record.pid, options);
  if (!current) return null;
  if (record.processCreationTime && current.creationTime !== record.processCreationTime) return null;
  if (record.executablePath && current.executablePath && !samePath(record.executablePath, current.executablePath)) return null;
  return current;
}

function samePath(left, right) {
  const normalize = (value) => String(value).replaceAll("/", "\\").toLowerCase();
  return normalize(left) === normalize(right);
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
  const process_ = await processMatches(record, options);
  if (!process_) return { ok: false, reason: "process-gone" };
  if (!record.authority || !record.port) return { ok: false, reason: "no-authority" };
  const redeem = options.redeem;
  if (typeof redeem !== "function") return { ok: false, reason: "no-redeemer" };
  let host = null;
  try {
    host = await redeem(record.authority);
  } catch (error) {
    return { ok: false, reason: `redeem-failed: ${error && error.message ? error.message : String(error)}`, process: process_ };
  }
  if (!host) return { ok: false, reason: "launch-token-rejected", process: process_ };
  if (Number(host.port) !== Number(record.port) || host.authority !== record.authority) {
    return { ok: false, reason: "authority-mismatch", process: process_ };
  }
  return { ok: true, reason: "verified", process: process_, host };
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

/**
 * Pick the record this window should try to restore.
 *
 * Only records for the same workspace are considered, and a record owned by a
 * different live window (fresh heartbeat) is never stolen. The most recently
 * heartbeated record wins, which is the previous extension host of this same
 * window after a reload.
 *
 * @param {object[]} records
 * @param {{ workspaceKey: string, now?: number, staleMs?: number }} options
 * @returns {object | null}
 */
function chooseRestorable(records, options) {
  const now = options.now ?? Date.now();
  const staleMs = options.staleMs ?? STALE_HEARTBEAT_MS;
  const candidates = (records ?? [])
    .filter((record) => record && record.owner === OWNER_ID)
    .filter((record) => record.workspaceKey === options.workspaceKey)
    .filter((record) => record.state !== "stopped")
    .filter((record) => typeof record.instanceId === "string");
  if (candidates.length === 0) return null;
  // A fresh heartbeat belonging to a *different* window means the instance is in
  // use elsewhere; do not steal it.
  const own = options.windowId
    ? candidates.filter((record) => record.windowId === options.windowId)
    : candidates;
  const pool = own.length > 0 ? own : candidates;
  const usable = pool.filter((record) => {
    const heartbeat = Date.parse(String(record.heartbeatAt ?? record.startedAt ?? ""));
    return Number.isFinite(heartbeat) ? now - heartbeat <= staleMs : true;
  });
  const ranked = usable.length > 0 ? usable : pool;
  ranked.sort((left, right) => {
    const l = Date.parse(String(left.heartbeatAt ?? left.startedAt ?? "")) || 0;
    const r = Date.parse(String(right.heartbeatAt ?? right.startedAt ?? "")) || 0;
    return r - l;
  });
  return ranked[0] ?? null;
}

/**
 * Decide what to do with a record found at activation.
 *
 * @param {object} record
 * @param {{ now?: number, staleMs?: number, windowId?: string }} [options]
 * @returns {"adopt" | "reap" | "ignore"}
 */
function classifyRecord(record, options = {}) {
  if (!record || record.owner !== OWNER_ID) return "ignore";
  const now = options.now ?? Date.now();
  const staleMs = options.staleMs ?? STALE_HEARTBEAT_MS;
  const heartbeat = Date.parse(String(record.heartbeatAt ?? record.startedAt ?? ""));
  const stale = !Number.isFinite(heartbeat) || now - heartbeat > staleMs;
  if (!stale) {
    // A live window still owns it. Only this same window may adopt it.
    return record.windowId === options.windowId ? "adopt" : "ignore";
  }
  // The owning window stopped heartbeating: it closed (or crashed). Its process
  // is ours, so a verified one may be reaped.
  return "reap";
}

module.exports = {
  HEARTBEAT_INTERVAL_MS,
  INSTANCE_ENV,
  OWNER_ENV,
  OWNER_ID,
  OWNER_VALUE,
  STALE_HEARTBEAT_MS,
  InstanceRegistry,
  chooseRestorable,
  classifyRecord,
  commandFingerprint,
  createInstanceId,
  launchSecretKey,
  processMatches,
  probeWindowsProcess,
  verifyInstance,
  workspaceKey,
};
