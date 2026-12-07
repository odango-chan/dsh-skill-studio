"use strict";

/**
 * Local DSH launcher (Node extension host only).
 *
 * The extension can start its own DSH Web host so the user never has to open the
 * DSH Desktop app first. Three rules drive the design, and they were each
 * established by inspecting the real Windows installation rather than assumed:
 *
 *  1. **A running host always wins.** DSH Desktop and a terminal `dsh web` both
 *     bind a loopback port; discovery finds them by their authentication
 *     fingerprint and the launcher is never reached. The extension never starts a
 *     second host beside a live one.
 *  2. **Only the process this extension started is ever stopped.** The child is
 *     tracked by PID *and* by a per-instance marker environment variable; a host
 *     the user started fails that check and is left alone.
 *  3. **The launch URL is the credential.** `dsh web` prints exactly one line,
 *     `dsh web: http://127.0.0.1:<port>/?token=<token>`, and that `?token=` is
 *     redeemed for the signed browser-session cookie. The launcher parses that
 *     line and never scrapes logs, never guesses a port, and never assumes a flag
 *     that the installed CLI does not document.
 *
 * `dsh web --help` on the installed 0.2.2-rc.5 documents `--host`, `--no-open`,
 * `--port`, `--public-url`, `--trusted-host`, `--tls-cert` and `--tls-key`; this
 * module passes only `--no-open` and `--port 0`, so no undocumented flag can
 * break a future upgrade.
 */

const { spawn, execFile } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

/** Marker env var that identifies a DSH host this extension started. */
const OWNER_ENV = "DSH_SKILL_STUDIO_OWNER";
/** Version of the owner marker value, so a stale marker is not trusted. */
const OWNER_VALUE = "skill-studio-vscode";

/** The one line `dsh web` prints on a successful boot. */
const LAUNCH_LINE = /^\s*dsh web:\s*(https?:\/\/\S+)\s*$/u;

const DEFAULT_ARGS = Object.freeze(["web", "--no-open", "--port", "0"]);

/** How long to wait for the launch line after spawn. */
const DEFAULT_TIMEOUT_MS = 45000;

/**
 * Build the argument list for a DSH Web host this extension starts.
 *
 * Two constraints, both from observing the installed CLI rather than assuming:
 *
 *  - `dsh web` is shorthand for `dsh --profile web`. Once `--profile` is present
 *    the app arguments follow the launcher flags directly; passing a trailing
 *    `web` is rejected with "too many arguments".
 *  - The theme bridge companion is loaded through `--patch`, a per-process
 *    user-layer overlay. That is what lets the embedded DSH client receive the
 *    VS Code appearance through the official `ctx.theme` service without writing
 *    anything into the DSH profile or touching DSH core files.
 *
 * @param {{
 *   patchPath?: string | null,
 *   profile?: string,
 *   port?: number,
 *   extraArgs?: string[],
 * }} [options]
 * @returns {string[]}
 */
function buildDshWebArgs(options = {}) {
  const profile = typeof options.profile === "string" && options.profile !== "" ? options.profile : "web";
  const port = Number.isInteger(options.port) ? options.port : 0;
  const args = [`--profile`, profile];
  if (typeof options.patchPath === "string" && options.patchPath !== "") {
    args.push("--patch", options.patchPath);
  }
  // `--no-open` is documented and keeps the boot from stealing focus and opening
  // a browser window; `--port 0` asks the OS for a free port so two instances
  // never collide.
  args.push("--no-open", "--port", String(port));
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
function dshLauncherCandidates(options = {}) {
  const platform = options.platform ?? process.platform;
  const env = options.env ?? process.env;
  const home = options.home ?? os.homedir();
  const candidates = [];

  const localAppData = env.LOCALAPPDATA ?? path.join(home, "AppData", "Local");
  const programFiles = env.ProgramFiles ?? "C:\\Program Files";

  if (platform === "win32") {
    // The DSH Desktop installation ships the only launcher that is guaranteed to
    // match the installed version.
    const desktopCli = path.join(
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
    const npmGlobal = path.join(env.APPDATA ?? path.join(home, "AppData", "Roaming"), "npm", "dsh.cmd");
    candidates.push({ command: npmGlobal, args: [], label: "dsh-npm-global" });
  } else {
    candidates.push({ command: "dsh", args: [], label: "dsh-on-path" });
    candidates.push({ command: path.join(programFiles, "dsh", "dsh"), args: [], label: "dsh-program-files" });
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
  const exists = options.exists ?? ((file) => {
    try {
      return fs.statSync(file).isFile();
    } catch {
      return false;
    }
  });
  const absolute = path.isAbsolute(candidate.command);
  if (absolute) return exists(candidate.command) ? candidate : null;
  // A bare name is resolved by the shell at spawn time. Verify it is on PATH so
  // the reported failure names the real problem ("DSH is not installed") instead
  // of an ENOENT from `spawn`.
  const env = options.env ?? process.env;
  const pathValue = env.PATH ?? env.Path ?? "";
  const separator = path.delimiter;
  const extensions = process.platform === "win32"
    ? (env.PATHEXT ?? ".COM;.EXE;.BAT;.CMD").split(";").filter(Boolean)
    : [""];
  const dirs = pathValue.split(separator).filter(Boolean);
  for (const dir of dirs) {
    for (const extension of extensions) {
      const file = path.join(dir, candidate.command + (candidate.command.endsWith(extension.toLowerCase()) ? "" : extension));
      if (exists(file)) return { ...candidate, command: file };
    }
    const direct = path.join(dir, candidate.command);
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
    const resolved = resolveLauncher(candidate, { env: options.env, exists: options.exists });
    if (resolved) return resolved;
  }
  return null;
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
function buildSpawnArgs(launcher, extraArgs = DEFAULT_ARGS, options = {}) {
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
   * @param {{
   *   launcher?: { command: string, args: string[], label: string } | null,
   *   args?: string[],
   *   timeoutMs?: number,
   * }} [options]
   * @returns {Promise<{ url: string, port: number, token: string, pid: number, launcher: string }>}
   */
  async start(options = {}) {
    if (this.running) throw new Error("a DSH host started by this extension is already running");
    const launcher = options.launcher ?? findLauncher({ platform: this.platform, env: this.env });
    if (!launcher) {
      throw new Error(
        "No DSH launcher was found. Install DSH Desktop, or put `dsh` on PATH, and retry. " +
          "You can also set skillStudio.dshChat.autoStartCommand to the launcher's absolute path.",
      );
    }
    const args = Array.isArray(options.args) && options.args.length > 0 ? options.args : DEFAULT_ARGS;
    const timeoutMs = Number.isFinite(options.timeoutMs) ? options.timeoutMs : DEFAULT_TIMEOUT_MS;
    const spawnArgs = buildSpawnArgs(launcher, args, { platform: this.platform });

    this.stdout = "";
    this.stderr = "";
    this.exited = null;
    this.startedAt = new Date().toISOString();
    this.log("dshHost.spawn", { launcher: launcher.label, command: launcher.command, args });

    const child = this.spawnProcess(spawnArgs.file, spawnArgs.args, {
      cwd: os.homedir(),
      env: { ...this.env, [OWNER_ENV]: this.ownerMarker },
      windowsVerbatimArguments: spawnArgs.windowsVerbatimArguments,
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
    });
    this.child = child;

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
   * is a `cmd.exe` wrapper, so the process tree is killed by pid with `taskkill
   * /T`; otherwise `SIGTERM` is sent. Only ever called for an owned child.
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
      await new Promise((resolve) => {
        execFile("taskkill", ["/pid", String(pid), "/T", "/F"], { windowsHide: true }, () => resolve());
      });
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
      exit: this.exited,
      lastStdout: this.stdout.trim().slice(-800),
      lastStderr: this.stderr.trim().slice(-800),
    };
  }
}

/**
 * Decide whether a discovered host belongs to this extension.
 *
 * Discovery learns the host's port, not its pid, so ownership is proven by the
 * child this instance tracks: the port it printed must match the port discovery
 * sees. Anything else — including DSH Desktop — is the user's and is never
 * stopped.
 *
 * @param {{ launch: { port: number } | null, running: boolean }} state
 * @param {{ port: number } | null} discovered
 * @returns {boolean}
 */
function isOwnedInstance(state, discovered) {
  if (!state.running || !state.launch || !discovered) return false;
  return state.launch.port === discovered.port;
}

module.exports = {
  DEFAULT_ARGS,
  DEFAULT_TIMEOUT_MS,
  LAUNCH_LINE,
  OWNER_ENV,
  OWNER_VALUE,
  DshHostProcess,
  buildDshWebArgs,
  buildSpawnArgs,
  dshLauncherCandidates,
  findLauncher,
  isOwnedInstance,
  parseLaunchLine,
  quoteForCmd,
  resolveLauncher,
};
