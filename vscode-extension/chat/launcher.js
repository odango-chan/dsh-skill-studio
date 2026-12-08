"use strict";

/**
 * Local DSH launcher (Node extension host only).
 *
 * The extension starts its own DSH Web host so the user never has to open the DSH
 * Desktop app first, and it starts a **separate** host for every VS Code window.
 * Three rules drive the design, each established against the real installation:
 *
 *  1. **Only an instance this extension started is ever used.** A DSH the user
 *     runs (Desktop, `dsh web`, another app, another window) is never discovered,
 *     adopted, themed or stopped. See `instances.js` for the ownership proof.
 *  2. **The instance is isolated by `DSH_HOME`.** Each instance gets its own
 *     home, so sessions, storages, plugins and logs cannot collide with the
 *     user's own DSH. The user's credential document and model configuration are
 *     supplied per-process through `--patch` overlays, read-only.
 *  3. **The launch URL is the credential.** `dsh web` prints exactly one line,
 *     `dsh web: http://127.0.0.1:<port>/?token=<token>`, and that `?token=` is
 *     redeemed for the signed browser-session cookie. The launcher parses that
 *     line and never scrapes logs, never guesses a port, and never assumes a flag
 *     that the installed CLI does not document.
 *
 * `dsh web --help` on the installed 0.2.2-rc.5 documents `--host`, `--no-open`,
 * `--port`, `--public-url`, `--trusted-host`, `--tls-cert` and `--tls-key`; the
 * launcher additionally passes `--host 127.0.0.1` so the listener can never be a
 * LAN interface, and `--patch` overlays for the theme companion and the user's
 * model configuration.
 */

const { spawn } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const { killProcessTree } = require("./instances.js");

/** Marker env var that identifies a DSH host this extension started. */
const OWNER_ENV = "DSH_SKILL_STUDIO_OWNER";
/** Version of the owner marker value, so a stale marker is not trusted. */
const OWNER_VALUE = "skill-studio-vscode";

/** The one line `dsh web` prints on a successful boot. */
const LAUNCH_LINE = /^\s*dsh web:\s*(https?:\/\/\S+)\s*$/u;

/** How long to wait for the launch line after spawn. */
const DEFAULT_TIMEOUT_MS = 45000;

/**
 * Build the argument list for a DSH Web host this extension starts.
 *
 * Every flag used here is documented by `dsh --help` / `dsh web --help` on the
 * installed 0.2.2-rc.5:
 *
 *  - `--profile <name>`: a profile under `$DSH_HOME/profiles`.
 *  - `--from-default-profile <template>`: create that profile from a shipped
 *    template. Used only when the instance home has no profile yet.
 *  - `--patch <path>` (repeatable): a per-process user-layer overlay. This is how
 *    the theme companion and the user's own model configuration are applied
 *    without writing anything into the DSH profile.
 *  - `--no-open`, `--port 0`: no browser, an OS-assigned port so instances never
 *    collide.
 *
 * @param {{
 *   patchPaths?: string[],
 *   profile?: string,
 *   port?: number,
 *   fromDefaultProfile?: string | null,
 *   extraArgs?: string[],
 * }} [options]
 * @returns {string[]}
 */
function buildDshWebArgs(options = {}) {
  const profile = typeof options.profile === "string" && options.profile !== "" ? options.profile : "web";
  const port = Number.isInteger(options.port) ? options.port : 0;
  const args = [`--profile`, profile];
  if (typeof options.fromDefaultProfile === "string" && options.fromDefaultProfile !== "") {
    args.push("--from-default-profile", options.fromDefaultProfile);
  }
  for (const patchPath of options.patchPaths ?? []) {
    if (typeof patchPath === "string" && patchPath !== "") args.push("--patch", patchPath);
  }
  // `--no-open` is documented and keeps the boot from stealing focus and opening
  // a browser window; `--host 127.0.0.1` pins the listener to loopback so the
  // managed instance is never reachable from the LAN; `--port 0` asks the OS for a
  // free port so two instances never collide.
  args.push("--host", "127.0.0.1", "--no-open", "--port", String(port));
  for (const extra of options.extraArgs ?? []) args.push(String(extra));
  return args;
}

/**
 * Candidate DSH launchers, in preference order.
 *
 * The Desktop installation ships its own CLI launcher; a user-installed `dsh` on
 * PATH and an npm global install are checked after it. Every candidate is a real
 * file on disk, so a stale PATH entry cannot be spawned by mistake.
 *
 * @param {{ platform?: NodeJS.Platform, env?: NodeJS.ProcessEnv, home?: string }} [options]
 * @returns {Array<{ command: string, args: string[], label: string }>}
 */
/** Platform-correct path API: a win32 path must be parsed as win32 even on a POSIX test host. */
function pathApiFor(platform) {
  return platform === "win32" ? path.win32 : path.posix;
}

function dshLauncherCandidates(options = {}) {
  const platform = options.platform ?? process.platform;
  const pathApi = pathApiFor(platform);
  const env = options.env ?? process.env;
  const home = options.home ?? os.homedir();
  const candidates = [];

  const localAppData = env.LOCALAPPDATA ?? pathApi.join(home, "AppData", "Local");
  const programFiles = env.ProgramFiles ?? "C:\\Program Files";

  if (platform === "win32") {
    // The DSH Desktop installation ships the only launcher that is guaranteed to
    // match the installed version.
    const desktopCli = pathApi.join(
      localAppData,
      "Programs",
      "DeepSeek Harness",
      "resources",
      "runtime",
      "cli",
      "bin",
      "dsh.cmd",
    );
    candidates.push({ command: desktopCli, args: [], label: "dsh-desktop-cli" });
    candidates.push({ command: "dsh.cmd", args: [], label: "dsh-on-path" });
    candidates.push({ command: "dsh", args: [], label: "dsh-on-path" });
    const npmGlobal = pathApi.join(env.APPDATA ?? pathApi.join(home, "AppData", "Roaming"), "npm", "dsh.cmd");
    candidates.push({ command: npmGlobal, args: [], label: "dsh-npm-global" });
  } else {
    candidates.push({ command: "dsh", args: [], label: "dsh-on-path" });
    candidates.push({ command: pathApi.join(programFiles, "dsh", "dsh"), args: [], label: "dsh-program-files" });
  }

  return candidates;
}

/**
 * Resolve one candidate to an executable file.
 *
 * A bare command name is resolved through `PATH` (the only way `.cmd` shims are
 * found on Windows); an absolute path is checked directly so a missing Desktop
 * install is skipped instead of attempted.
 *
 * @param {{ command: string, args: string[], label: string }} candidate
 * @param {{ env?: NodeJS.ProcessEnv, exists?: (file: string) => boolean }} [options]
 * @returns {{ command: string, args: string[], label: string } | null}
 */
function resolveLauncher(candidate, options = {}) {
  const platform = options.platform ?? process.platform;
  const pathApi = pathApiFor(platform);
  const exists = options.exists ?? ((file) => {
    try {
      return fs.statSync(file).isFile();
    } catch {
      return false;
    }
  });
  const absolute = pathApi.isAbsolute(candidate.command);
  if (absolute) return exists(candidate.command) ? candidate : null;
  // A bare name is resolved by the shell at spawn time. Verify it is on PATH so
  // the reported failure names the real problem ("DSH is not installed") instead
  // of an ENOENT from `spawn`.
  const env = options.env ?? process.env;
  const pathValue = env.PATH ?? env.Path ?? "";
  const separator = pathApi.delimiter;
  const extensions = platform === "win32"
    ? (env.PATHEXT ?? ".COM;.EXE;.BAT;.CMD").split(";").filter(Boolean)
    : [""];
  const dirs = pathValue.split(separator).filter(Boolean);
  for (const dir of dirs) {
    for (const extension of extensions) {
      const file = pathApi.join(dir, candidate.command + (extension !== "" && candidate.command.endsWith(extension.toLowerCase()) ? "" : extension));
      if (exists(file)) return { ...candidate, command: file };
    }
    const direct = pathApi.join(dir, candidate.command);
    if (exists(direct)) return { ...candidate, command: direct };
  }
  return null;
}

/**
 * Find the first usable launcher.
 *
 * @param {{ platform?: NodeJS.Platform, env?: NodeJS.ProcessEnv, home?: string, exists?: (file: string) => boolean }} [options]
 * @returns {{ command: string, args: string[], label: string } | null}
 */
function findLauncher(options = {}) {
  for (const candidate of dshLauncherCandidates(options)) {
    const resolved = resolveLauncher(candidate, { platform: options.platform, env: options.env, exists: options.exists });
    if (resolved) return resolved;
  }
  return null;
}

/**
 * Resolve the optional `skillStudio.dshChat.autoStartCommand` override.
 *
 * The setting is contributed with `"scope": "machine"`, so a workspace cannot set
 * it through `.vscode/settings.json`. The workspace-trust gate is a second,
 * independent barrier: a machine/user setting still applies in a workspace that
 * is opened in Restricted Mode, and spawning an executable at the workspace's
 * request while the workspace is untrusted is exactly what the trust model
 * forbids. Restricted Mode therefore refuses the override with an actionable
 * reason instead of running it; the default launcher (a machine installation, not
 * a workspace file) is still resolved when no override is configured.
 *
 * Pure so it is unit-testable without `vscode`: `trusted` is
 * `vscode.workspace.isTrusted`, and any answer other than an explicit `true`
 * fails closed.
 *
 * @param {{
 *   configured?: unknown,
 *   trusted?: boolean,
 *   platform?: NodeJS.Platform,
 * }} [options]
 * @returns {{ command: string | null, source: "configured" | "default", refusedReason: string | null }}
 */
function resolveAutoStartCommand(options = {}) {
  const configured = typeof options.configured === "string" ? options.configured.trim() : "";
  if (configured === "") {
    return { command: null, source: "default", refusedReason: null };
  }
  if (options.trusted !== true) {
    return { command: null, source: "configured", refusedReason: "workspace-restricted" };
  }
  return { command: configured, source: "configured", refusedReason: null };
}

/**
 * Parse the launch URL out of `dsh web` output.
 *
 * @param {string} text
 * @returns {{ url: string, port: number, token: string } | null}
 */
function parseLaunchLine(text) {
  for (const line of String(text).split(/\r?\n/u)) {
    const match = LAUNCH_LINE.exec(line);
    if (!match) continue;
    let parsed;
    try {
      parsed = new URL(match[1]);
    } catch {
      continue;
    }
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") continue;
    const token = parsed.searchParams.get("token") ?? "";
    return { url: parsed.href, port: Number(parsed.port || (parsed.protocol === "https:" ? 443 : 80)), token };
  }
  return null;
}

/**
 * Quote one argument for a Windows `cmd.exe` command line.
 *
 * `spawn` with `shell: false` cannot execute a `.cmd` shim, and `shell: true`
 * re-parses the whole command line — so the only safe route is to spawn
 * `cmd.exe /d /s /c` with a properly quoted line. Arguments here are a fixed
 * short list plus one user-controlled array, so the quoting is centralised and
 * unit tested.
 *
 * A clean token is returned unchanged (`cmd.exe /s /c` already strips the outer
 * quotes of the whole command line, so adding more would break the path); a token
 * containing whitespace or a cmd metacharacter is double quoted, with `"` doubled
 * inside the quotes.
 *
 * @param {string} value
 * @returns {string}
 */
function quoteForCmd(value) {
  const text = String(value);
  if (text === "") return '""';
  if (!/[\s"&|<>^()%!]/u.test(text)) return text;
  return `"${text.replaceAll('"', '""')}"`;
}

/**
 * Build the spawn parameters for one launcher invocation.
 *
 * @param {{ command: string, args: string[], label: string }} launcher
 * @param {string[]} [extraArgs]
 * @param {{ platform?: NodeJS.Platform }} [options]
 * @returns {{ file: string, args: string[], windowsVerbatimArguments: boolean }}
 */
function buildSpawnArgs(launcher, extraArgs = [], options = {}) {
  const platform = options.platform ?? process.platform;
  const args = [...launcher.args, ...extraArgs];
  if (platform !== "win32") {
    return { file: launcher.command, args, windowsVerbatimArguments: false };
  }
  const isCmdShim = /\.(?:cmd|bat)$/iu.test(launcher.command);
  if (!isCmdShim) {
    return { file: launcher.command, args, windowsVerbatimArguments: false };
  }
  const comspec = process.env.ComSpec || process.env.COMSPEC || "cmd.exe";
  const commandLine = [quoteForCmd(launcher.command), ...args.map(quoteForCmd)].join(" ");
  return {
    file: comspec,
    // `/d` skips AutoRun, `/s` makes cmd strip exactly one leading and trailing
    // quote from the remainder — which is why the whole command line is wrapped
    // once more. Without that outer pair a quoted executable path with spaces
    // is split at the first space and the launch fails with "not recognized".
    args: ["/d", "/s", "/c", `"${commandLine}"`],
    windowsVerbatimArguments: true,
  };
}

/** One hosted DSH child process and the state the extension tracks for it. */
class DshHostProcess {
  /**
   * @param {{
   *   spawnProcess?: typeof spawn,
   *   log?: (event: string, data?: object) => void,
   *   platform?: NodeJS.Platform,
   *   env?: NodeJS.ProcessEnv,
   * }} [options]
   */
  constructor(options = {}) {
    this.spawnProcess = options.spawnProcess ?? spawn;
    this.log = options.log ?? (() => {});
    this.platform = options.platform ?? process.platform;
    this.env = options.env ?? process.env;
    this.child = null;
    this.launch = null;
    this.startedAt = null;
    this.stdout = "";
    this.stderr = "";
    this.exited = null;
    this.ownerMarker = `${OWNER_VALUE}:${process.pid}:${Date.now().toString(36)}`;
  }

  /** True when this instance owns a live child. */
  get running() {
    return Boolean(this.child) && this.exited === null;
  }

  /**
   * Start a DSH Web host and resolve once it printed its launch URL.
   *
   * The child is bound to one instance home: `DSH_HOME` is overridden so its
   * sessions, storages, plugin tree and logs can never collide with the user's
   * own DSH, while the user's credential document and model configuration are
   * supplied read-only through loader overlays.
   *
   * @param {{
   *   launcher?: { command: string, args: string[], label: string } | null,
   *   args?: string[],
   *   timeoutMs?: number,
   *   dshHome?: string | null,
   *   instanceId?: string | null,
   *   cwd?: string,
   * }} [options]
   * @returns {Promise<{ url: string, port: number, token: string, pid: number, launcher: string }>}
   */
  async start(options = {}) {
    if (this.running) throw new Error("a DSH host started by this extension is already running");
    const launcher = options.launcher ?? findLauncher({ platform: this.platform, env: this.env });
    if (!launcher) {
      throw new Error(
        "No DSH launcher was found. Install DSH Desktop, or put `dsh` on PATH, and retry.",
      );
    }
    const args = Array.isArray(options.args) && options.args.length > 0 ? options.args : [];
    const timeoutMs = Number.isFinite(options.timeoutMs) ? options.timeoutMs : DEFAULT_TIMEOUT_MS;
    const spawnArgs = buildSpawnArgs(launcher, args, { platform: this.platform });

    this.stdout = "";
    this.stderr = "";
    this.exited = null;
    this.startedAt = new Date().toISOString();
    this.log("dshHost.spawn", { launcher: launcher.label, command: launcher.command, args });

    const childEnv = { ...this.env, [OWNER_ENV]: this.ownerMarker };
    if (typeof options.dshHome === "string" && options.dshHome !== "") childEnv.DSH_HOME = options.dshHome;
    if (typeof options.instanceId === "string" && options.instanceId !== "") childEnv.DSH_SKILL_STUDIO_INSTANCE = options.instanceId;
    let child;
    try {
      child = this.spawnProcess(spawnArgs.file, spawnArgs.args, {
        cwd: typeof options.cwd === "string" && options.cwd !== "" ? options.cwd : os.homedir(),
        env: childEnv,
        windowsVerbatimArguments: spawnArgs.windowsVerbatimArguments,
        windowsHide: true,
        stdio: ["ignore", "pipe", "pipe"],
      });
    } catch (error) {
      // A spawn failure is otherwise a bare "spawn EINVAL"; name the exact launch
      // shape so the user's diagnostic is actionable.
      const detail = {
        file: spawnArgs.file,
        args: spawnArgs.args.map((value) => String(value).slice(0, 300)),
        windowsVerbatimArguments: spawnArgs.windowsVerbatimArguments,
        cwd: options.cwd ?? os.homedir(),
        envKeys: Object.keys(childEnv).filter((key) => key.startsWith("DSH_") || key === "PATH" || key === "ComSpec"),
        message: error && error.message ? error.message : String(error),
        code: error && error.code ? error.code : null,
      };
      this.log("dshHost.spawn-failed", detail);
      throw new Error(`could not start the DSH launcher: ${detail.message} ${JSON.stringify(detail)}`);
    }
    this.child = child;
    this.dshHome = childEnv.DSH_HOME ?? null;
    this.instanceId = childEnv.DSH_SKILL_STUDIO_INSTANCE ?? null;

    return await new Promise((resolve, reject) => {
      let settled = false;
      const finish = (error, value) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (error) {
          this.stop().catch(() => {});
          reject(error);
        } else {
          resolve(value);
        }
      };

      const timer = setTimeout(() => {
        finish(
          new Error(
            `DSH did not print a launch URL within ${timeoutMs} ms. ` +
              `Its output was: ${(this.stdout + this.stderr).trim().slice(-600) || "(empty)"}`,
          ),
        );
      }, timeoutMs);

      const onData = (chunk) => {
        this.stdout += chunk.toString("utf8");
        const parsed = parseLaunchLine(this.stdout);
        if (!parsed) return;
        this.launch = parsed;
        this.log("dshHost.launched", { port: parsed.port, pid: child.pid ?? null });
        finish(null, {
          url: parsed.url,
          port: parsed.port,
          token: parsed.token,
          pid: child.pid ?? null,
          launcher: launcher.label,
        });
      };

      child.stdout?.on("data", onData);
      child.stderr?.on("data", (chunk) => {
        this.stderr += chunk.toString("utf8");
        this.log("dshHost.stderr", { text: chunk.toString("utf8").trim().slice(0, 400) });
      });
      child.on("error", (error) => finish(error));
      child.on("exit", (code, signal) => {
        this.exited = { code, signal, at: new Date().toISOString() };
        this.log("dshHost.exit", { code, signal });
        if (!this.launch) {
          finish(
            new Error(
              `The DSH launcher exited with ${signal ? `signal ${signal}` : `code ${code}`} before printing a launch URL. ` +
                `Its output was: ${(this.stdout + this.stderr).trim().slice(-600) || "(empty)"}`,
            ),
          );
        }
      });
    });
  }

  /**
   * Stop the child this instance started.
   *
   * A child that already exited is not signalled again. On Windows the launcher
   * is a `cmd.exe` wrapper, so the process tree is stopped through the shared
   * process-tree kill helper; otherwise `SIGTERM` is sent. Only ever called for an
   * owned child, whose live `ChildProcess` handle is the identity.
   *
   * @param {{ gracefulMs?: number, killTree?: (pid: number) => Promise<void> }} [options]
   * @returns {Promise<{ stopped: boolean, reason: string }>}
   */
  async stop(options = {}) {
    const child = this.child;
    if (!child) return { stopped: false, reason: "never-started" };
    if (this.exited !== null) {
      this.child = null;
      return { stopped: false, reason: "already-exited" };
    }
    const gracefulMs = Number.isFinite(options.gracefulMs) ? options.gracefulMs : 4000;
    const pid = child.pid;
    this.log("dshHost.stop", { pid: pid ?? null });

    if (this.platform === "win32" && typeof pid === "number") {
      // The live ChildProcess handle identifies the process exactly, so no PID
      // reuse is possible here; the shared process-tree helper keeps the one kill
      // primitive in `instances.js` (`stopVerified` applies the identity policy to
      // recorded PIDs).
      await killProcessTree(pid);
    } else {
      try {
        child.kill("SIGTERM");
      } catch {
        // the child may already be gone
      }
    }

    await new Promise((resolve) => {
      const timer = setTimeout(resolve, gracefulMs);
      child.once("exit", () => {
        clearTimeout(timer);
        resolve();
      });
    });
    if (this.exited === null) {
      try {
        child.kill("SIGKILL");
      } catch {
        // best effort
      }
    }
    this.child = null;
    this.launch = null;
    return { stopped: true, reason: "stopped" };
  }

  /** Diagnostics record for the extension's status output. */
  snapshot() {
    return {
      running: this.running,
      pid: this.child?.pid ?? null,
      startedAt: this.startedAt,
      launchPort: this.launch?.port ?? null,
      dshHome: this.dshHome ?? null,
      instanceId: this.instanceId ?? null,
      ownerMarker: this.ownerMarker,
      exit: this.exited,
      lastStdout: this.stdout.trim().slice(-800),
      lastStderr: this.stderr.trim().slice(-800),
    };
  }
}

module.exports = {
  DEFAULT_TIMEOUT_MS,
  LAUNCH_LINE,
  OWNER_ENV,
  OWNER_VALUE,
  DshHostProcess,
  buildDshWebArgs,
  buildSpawnArgs,
  dshLauncherCandidates,
  findLauncher,
  parseLaunchLine,
  quoteForCmd,
  resolveAutoStartCommand,
  resolveLauncher,
};
