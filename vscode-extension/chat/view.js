"use strict";

/**
 * DSH Chat view controller (Node extension host only).
 *
 * Owns the Webview lifecycle, the managed DSH instance, the loopback adapter and
 * the theme sync. Everything inside the frame is the real DSH Web UI served by
 * the instance this extension started — session list, streaming replies, tool
 * calls, approval cards and model selection — so this module never re-implements
 * chat behaviour.
 *
 * ## Ownership rules (the product boundary)
 *
 *  - Every VS Code window gets **its own** DSH instance. A DSH the user started
 *    (Desktop, a terminal `dsh web`, another application) is never discovered,
 *    adopted, themed or stopped. The only exception is this same window's own
 *    instance, restored after a Chat reopen or an extension-host reload.
 *  - An instance is isolated by its own `DSH_HOME`, so sessions, storages,
 *    plugins and logs cannot collide with the user's own DSH. The user's
 *    credential document and model configuration are supplied per-process
 *    through `--patch` overlays (never copied, never edited).
 *  - The theme companion is deployed into the instance directory from the VSIX,
 *    version-checked, and loaded with the documented `--patch` loader overlay.
 *    The embedded DSH document is proxied byte-for-byte: no DOM, CSS or script
 *    injection is used for appearance.
 *  - Closing the Chat never stops the instance. Closing the window (or crashing)
 *    leaves a dormant record that the next activation reaps after a grace period,
 *    so the reload path can adopt a live instance while a closed window's
 *    instance is still cleaned up. Cleanup is always identity-verified.
 */

const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const vscode = require("vscode");

const { createNonce } = require("../diagnostics.js");
const { MESSAGE, renderShell } = require("./shell.js");
const {
  DshHostProcess,
  buildDshWebArgs,
  buildSpawnArgs,
  findLauncher,
  resolveAutoStartCommand,
} = require("./launcher.js");
const {
  HEARTBEAT_INTERVAL_MS,
  INSTANCE_STATE,
  InstanceRegistry,
  OWNER_ID,
  cleanupStoppedRecord,
  chooseRestorable,
  commandFingerprint,
  createInstanceId,
  dshCompatibility,
  inspectAuthority,
  janitorDecision,
  launchSecretKey,
  missingServiceIdentity,
  probeProcessAlive,
  probeWindowsListener,
  probeWindowsProcess,
  REAPER_CLAIM_WAIT_SECONDS,
  REAPER_GRACE_SECONDS,
  recordSafeToForget,
  recordedService,
  resolveStopTarget,
  serviceRecordFields,
  stopVerified,
  verifyInstance,
  workspaceKey,
} = require("./instances.js");
const {
  CLAIM_KINDS,
  acquireInstanceClaim: acquireClaimFile,
  claimHeld: isClaimHeld,
  releaseInstanceClaim: releaseClaimFile,
} = require("./instance-claim.js");
const themeSync = require("../theme/sync.js");

const VIEW_ID = "skillStudio.dshChat";
const RENDER_TIMEOUT_MS = 20000;
/** How long a connect attempt waits for a newly started host to boot. */
const AUTOSTART_BOOT_TIMEOUT_MS = 60000;
/**
 * Version of the instance record format.
 *
 * v2 records the **service** (the process that owns the loopback listening
 * socket) as `pid`/`processCreationTime`/`executablePath`, plus a `service` object
 * and the launcher wrapper PID as cleanup metadata. v1 records carried the
 * `cmd.exe` wrapper PID as `pid`; they are migrated on first successful restore.
 */
const RECORD_SCHEMA = 2;
/** Name of the DSH profile created inside every managed instance home. */
const MANAGED_PROFILE = "skillstudio";
/** Profile used as the template when a managed home has no profile yet. */
const MANAGED_PROFILE_TEMPLATE = "web";
/** Theme payload schema this build speaks. */
const THEME_PAYLOAD_SCHEMA = "1.0";
/**
 * How long adoption waits for the per-instance claim before reporting failure.
 *
 * A detached reaper normally holds the claim for a second or two (identity probe,
 * the verified stop, exit confirmation), but the wait must also cover a slow CIM
 * probe. When the claim cannot be acquired, adoption must NOT report success and
 * must NOT start a second instance: the owner is either stopping or adopting the
 * same service right now.
 */
const ADOPT_CLAIM_WAIT_MS = 20_000;
/** How long an explicit Stop waits for the claim. */
const STOP_CLAIM_WAIT_MS = 20_000;
/** The janitor is opportunistic: a busy instance is skipped, not waited on. */
const JANITOR_CLAIM_WAIT_MS = 3_000;

function createAdapterToken() {
  return crypto.randomBytes(12).toString("hex");
}

/** Error used for "cannot prove/coordinate the instance, do not start a second one". */
function instanceUnverifiedError(message) {
  const error = new Error(message);
  error.code = "INSTANCE_UNVERIFIED";
  return error;
}

/** Resolve after at most `timeoutMs`, swallowing rejection (shutdown best effort). */
function promiseWithTimeout(promise, timeoutMs) {
  if (!promise || typeof promise.then !== "function") return Promise.resolve();
  return Promise.race([
    Promise.resolve(promise).catch(() => undefined),
    new Promise((resolve) => setTimeout(resolve, timeoutMs)),
  ]);
}

/** Safe JSON read, returning null instead of throwing. */
function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

/**
 * Owns one DSH Chat Webview: managed instance lifecycle, adapter, theme sync,
 * connection state, and the commands that drive them.
 */
class DshChatView {
  /**
   * @param {{
   *   context: import("vscode").ExtensionContext,
   *   hostApi: any,
   *   log: (event: string, data?: object) => object,
   *   state: object,
   *   patch: (data: object) => object,
   *   output: import("vscode").OutputChannel,
   * }} options
   */
  constructor({ context, hostApi, log, state, patch, output }) {
    this.context = context;
    this.host = hostApi;
    this.log = log;
    this.state = state;
    this.patch = patch;
    this.output = output;
    this.webview = null;
    this.webviewView = null;
    this.disposables = [];
    this.adapter = null;
    this.hostInfo = null;
    this.connecting = null;
    this.lastError = null;
    this.renderWatchdog = null;
    this.themeListeners = [];
    this.themeState = { strategy: "none", applied: 0, dark: null, revision: 0, error: null };
    /** High-contrast fallback / suppressed-extra diagnostics from the shell. */
    this.themeFallbackDiagnostics = null;
    this.lastPayload = null;
    this.ownsHost = false;
    this.stopping = false;
    this.instance = null;
    this.launchedHost = new DshHostProcess({ log });
    this.heartbeatTimer = null;
    this.activationAdoption = null;
    this.dshVersion = null;
    this.compat = { ok: false, reason: "not-checked", dshVersion: null };
    this.globalStorage = context.globalStorageUri
      ? context.globalStorageUri.fsPath
      : path.join(os.homedir(), ".skill-studio-vscode");
    this.registry = new InstanceRegistry({
      directory: path.join(this.globalStorage, "dsh-instances"),
      log: (event, data) => log(`registry.${event}`, data),
    });
    this.windowId = String(vscode.env.sessionId ?? createNonce());
    this.workspaceKey = workspaceKey((vscode.workspace.workspaceFolders ?? []).map((folder) => folder.uri.toString()));
  }

  // ---------------------------------------------------------------- lifecycle

  /** @param {import("vscode").WebviewView} webviewView */
  resolveWebviewView(webviewView) {
    this.webviewView = webviewView;
    this.webview = webviewView.webview;
    this.clearWatchdog();
    this.disposeListeners();

    this.webview.options = { enableScripts: true };
    // The frame agent's nonce must exist before the shell is rendered, because the
    // shell stamps every frame message with it and the companion rejects anything
    // that does not carry it.
    this.agentNonce = createNonce();
    this.disposables.push(webviewView.onDidDispose(() => this.handleDispose()));
    this.disposables.push(
      this.webview.onDidReceiveMessage((message) => {
        void this.handleMessage(message);
      }),
    );
    this.disposables.push(
      webviewView.onDidChangeVisibility(() => {
        this.log("dshChat.view.visibility", { visible: webviewView.visible });
        if (webviewView.visible && !this.adapter) void this.connect({ reason: "visible" });
        if (webviewView.visible) this.pushTheme();
      }),
    );
    this.watchVsCodeAppearance();

    this.lastShellHtml = this.renderShellHtml();
    this.webview.html = this.lastShellHtml;
    this.log("dshChat.view.assigned", { viewId: VIEW_ID });
    this.patch({ dshChatViewResolved: true });
    this.startWatchdog();
    // Restoring the view must restore the conversation: connect immediately
    // instead of waiting for a click.
    void this.connect({ reason: "resolve" });
  }

  version() {
    const plain = this.context.extension && this.context.extension.packageJSON;
    return plain && plain.version ? plain.version : "0.0.0";
  }

  /**
   * Absolute path of one shipped resource.
   *
   * The Node bundle runs from `dist/node`, so resources must be resolved through
   * the extension root (the same path VS Code uses for `extensionPath`), never
   * through `__dirname`.
   */
  extensionResourcePath(name) {
    const extensionPath = this.context.extensionPath || (this.context.extension && this.context.extension.extensionPath);
    return path.join(extensionPath, "resources", name);
  }

  startWatchdog() {
    this.clearWatchdog();
    this.renderWatchdog = setTimeout(() => {
      if (this.state.dshChatRendered) return;
      this.log("dshChat.view.render-timeout", {});
      this.patch({ dshChatLastError: "The DSH Chat webview did not report readiness in time." });
    }, RENDER_TIMEOUT_MS);
  }

  clearWatchdog() {
    if (this.renderWatchdog) {
      clearTimeout(this.renderWatchdog);
      this.renderWatchdog = null;
    }
  }

  handleDispose() {
    this.clearWatchdog();
    this.disposeListeners();
    this.webview = null;
    this.webviewView = null;
    this.patch({ dshChatViewResolved: false, dshChatRendered: false });
    // The adapter and the DSH host outlive the view on purpose: that is what
    // makes "close the right sidebar and open it again" resume the same DSH
    // session instead of starting a new one.
    this.log("dshChat.view.disposed", { adapterAlive: Boolean(this.adapter), hostAlive: this.launchedHost.running });
  }

  disposeListeners() {
    const disposables = this.disposables;
    this.disposables = [];
    for (const disposable of disposables) {
      try {
        disposable.dispose();
      } catch {
        // listener disposal must not break the view lifecycle
      }
    }
    for (const disposable of this.themeListeners) {
      try {
        disposable.dispose();
      } catch {
        // same
      }
    }
    this.themeListeners = [];
  }

  // ------------------------------------------------------------ theme sync

  /** Whether the user wants the embedded DSH frame to follow VS Code. */
  themeSyncEnabled() {
    return vscode.workspace.getConfiguration("skillStudio.themeSync").get("enabled", true) !== false;
  }

  /**
   * Whether theme sync may actually be claimed.
   *
   * Fail closed: an unsupported DSH version or a missing/version-mismatched
   * companion disables the sync and is reported as such, instead of painting a
   * payload that DSH may interpret incorrectly.
   */
  themeSyncActive() {
    if (!this.themeSyncEnabled()) return false;
    if (this.compat.ok === false) return false;
    return this.companionPatchPath() !== null;
  }

  /** Whether font sizes follow VS Code. */
  followFontSize() {
    return vscode.workspace.getConfiguration("skillStudio.themeSync").get("followFontSize", true) !== false;
  }

  /** Extra alias-token overrides configured by the user. */
  extraTokens() {
    const raw = vscode.workspace.getConfiguration("skillStudio.themeSync").get("extraTokens", {});
    return raw && typeof raw === "object" ? raw : {};
  }

  /**
   * The appearance configuration handed to the shell at render time.
   *
   * The shell measures the rendered `--vscode-*` colors and the UI font itself
   * (only a rendered document knows them); this supplies the token map (single
   * source of truth in `theme/sync.js`), the editor font (a VS Code setting) and
   * the payload schema version.
   */
  themeConfig() {
    const editorConfig = vscode.workspace.getConfiguration("editor");
    return {
      enabled: this.themeSyncEnabled(),
      followFontSize: this.followFontSize(),
      schemaVersion: THEME_PAYLOAD_SCHEMA,
      source: "vscode",
      nonce: this.agentNonce ?? "",
      // The token rules and the brand palette are the DSH Theme contract (single
      // source in dsh-companion/contract.cjs, generated copy under theme/); this
      // side only supplies the VS Code appearance context.
      tokenMap: themeSync.TOKEN_MAP,
      brand: themeSync.BRAND_PALETTE,
      fallbacks: themeSync.FALLBACK_COLORS,
      contractVersion: themeSync.THEME_CONTRACT_VERSION,
      probedIds: themeSync.PROBED_COLOR_IDS,
      extraTokens: this.extraTokens(),
      editorFamily: String(editorConfig.get("fontFamily") ?? ""),
      editorSizePx: Number(editorConfig.get("fontSize") ?? 14),
      editorWeight: String(editorConfig.get("fontWeight") ?? ""),
      editorLineHeight: Number(editorConfig.get("lineHeight") ?? 0),
    };
  }

  /**
   * Recompute the appearance payload for diagnostics.
   *
   * Colors can only be measured in the rendered Webview, so the payload the frame
   * actually receives is built there. This mirror exists so diagnostics and the
   * acceptance record can report the expected values without trusting the frame.
   */
  buildPayload(measured = {}) {
    const appearance = themeSync.readVsCodeAppearance({
      getConfiguration: (section) => vscode.workspace.getConfiguration(section),
      kind: vscode.window.activeColorTheme.kind,
      uiFontFamily: measured.fontFamily ?? "",
      uiFontSizePx: measured.fontSizePx ?? null,
    });
    return themeSync.buildThemePayload({
      appearance,
      colors: measured.colors ?? {},
      extraTokens: this.extraTokens(),
      followFontSize: this.followFontSize(),
    });
  }

  /** Subscribe to the VS Code signals that must re-push the theme. */
  watchVsCodeAppearance() {
    this.themeListeners.push(
      vscode.window.onDidChangeActiveColorTheme(() => {
        this.log("themeSync.colorTheme.changed", { kind: vscode.window.activeColorTheme.kind });
        // The shell observes its own repaint and re-applies; this is a belt-and-
        // braces push for a theme switch that does not repaint a watched attribute.
        this.pushTheme();
      }),
    );
    this.themeListeners.push(
      vscode.workspace.onDidChangeConfiguration((event) => {
        const relevant =
          event.affectsConfiguration("editor.fontFamily") ||
          event.affectsConfiguration("editor.fontSize") ||
          event.affectsConfiguration("editor.fontWeight") ||
          event.affectsConfiguration("editor.lineHeight") ||
          event.affectsConfiguration("terminal.integrated.fontFamily") ||
          event.affectsConfiguration("terminal.integrated.fontSize") ||
          event.affectsConfiguration("window.zoomLevel") ||
          event.affectsConfiguration("workbench.colorTheme") ||
          event.affectsConfiguration("skillStudio.themeSync");
        if (!relevant) return;
        this.log("themeSync.configuration.changed", {});
        void this.reapplyShellForSettings("configuration");
      }),
    );
  }

  /**
   * Push a live appearance update to the shell.
   *
   * The editor font is a VS Code setting the shell cannot read, so it travels with
   * this message. If the shell does not acknowledge it (a Webview build where
   * host-to-page messages are not delivered), the shell HTML is re-rendered as the
   * fallback that still carries the value. No DSH session is recreated either way.
   */
  async reapplyShellForSettings(reason) {
    if (!this.webview) return { reloaded: false, reason: "no-view" };
    if (!this.themeSyncEnabled()) {
      // Disabling theme sync must retract the applied palette, not keep the last
      // VS Code colours until the instance restarts.
      this.sendThemeDisabled("disabled-by-setting");
      return { reloaded: false, reason: "disabled" };
    }
    const acknowledged = await this.pushTheme({ expectAck: true });
    if (!acknowledged) {
      const html = this.renderShellHtml();
      if (html === this.lastShellHtml) return { reloaded: false, reason: "unchanged" };
      this.lastShellHtml = html;
      this.webview.html = html;
      this.log("themeSync.shell.rerendered", { reason });
      return { reloaded: true, reason };
    }
    this.log("themeSync.shell.live-updated", { reason });
    return { reloaded: false, reason: "live" };
  }

  /** Render the shell HTML for the current settings. */
  renderShellHtml() {
    const editorConfig = vscode.workspace.getConfiguration("editor");
    return renderShell({
      nonce: createNonce(),
      cspSource: this.webview ? this.webview.cspSource : "",
      version: this.version(),
      themeSyncEnabled: this.themeSyncEnabled(),
      themeConfig: this.themeConfig(),
      editorFontFamily: String(editorConfig.get("fontFamily") ?? ""),
      editorFontSizePx: Number(editorConfig.get("fontSize") ?? 14),
    });
  }

  /**
   * Tell the shell that theme sync is not allowed, so it must retract the palette
   * it applied through the companion instead of leaving VS Code's last colours
   * behind. The shell forwards the clear command into the frame under the same
   * origin/nonce discipline as an apply message.
   */
  sendThemeDisabled(reason) {
    this.patch({
      themeSyncEnabled: this.themeSyncEnabled(),
      themeSyncActive: false,
      themeSyncReason: reason,
      themeCompatibility: this.compat,
    });
    this.postMessage({ type: MESSAGE.THEME, enabled: false, reason });
    this.log("themeSync.clear", { reason, compatibility: this.compat });
  }

  /**
   * Push the appearance configuration for the current payload.
   *
   * @param {{ expectAck?: boolean }} [options]
   * @returns {Promise<boolean>} whether the shell acknowledged the message
   */
  pushTheme(options = {}) {
    if (!this.webview) return Promise.resolve(false);
    if (!this.themeSyncEnabled()) {
      this.sendThemeDisabled("disabled-by-setting");
      return Promise.resolve(false);
    }
    // Fail closed: without a supported DSH version and a deployed companion there
    // is no receiver, so the applied palette (if any) is retracted instead of
    // leaving a stale one behind, and no success is claimed.
    if (!this.themeSyncActive()) {
      const reason = this.themeSyncStatus().reason;
      this.patch({ themeCompatibility: this.compat });
      this.sendThemeDisabled(reason);
      this.log("themeSync.inactive", { reason, compatibility: this.compat });
      return Promise.resolve(false);
    }
    this.patch({
      themeSyncEnabled: true,
      themeSyncActive: true,
      themeTokens: themeSync.TOKEN_MAP.length,
      themeSchemaVersion: THEME_PAYLOAD_SCHEMA,
      themeContractVersion: themeSync.THEME_CONTRACT_VERSION,
      themeCompatibility: this.compat,
    });
    const editorConfig = vscode.workspace.getConfiguration("editor");
    const message = {
      type: MESSAGE.THEME,
      enabled: true,
      bridgeDeployed: this.companionPatchPath() !== null && this.ownsHost,
      editorFontFamily: String(editorConfig.get("fontFamily") ?? ""),
      editorFontSizePx: Number(editorConfig.get("fontSize") ?? 14),
      editorFontWeight: String(editorConfig.get("fontWeight") ?? ""),
      editorLineHeight: Number(editorConfig.get("lineHeight") ?? 0),
      // The live setting must travel with every push: the shell builds the
      // payload, and a stale value would keep fonts applied after the user turns
      // followFontSize off.
      followFontSize: this.followFontSize(),
      extraTokens: this.extraTokens(),
    };
    if (!options.expectAck) {
      this.postMessage(message);
      return Promise.resolve(true);
    }
    return new Promise((resolve) => {
      this.pendingThemeAck = resolve;
      this.postMessage(message);
      setTimeout(() => {
        if (this.pendingThemeAck === resolve) {
          this.pendingThemeAck = null;
          resolve(false);
        }
      }, 1200);
    });
  }

  /** The theme channel state the UI and diagnostics report. */
  themeSyncStatus() {
    return {
      declared: this.themeSyncEnabled(),
      active: this.themeSyncActive(),
      reason: !this.themeSyncEnabled()
        ? "disabled-by-setting"
        : this.compat.ok === false
          ? this.compat.reason
          : this.companionPatchPath() === null
            ? "companion-missing"
            : "active",
      enabled: this.themeSyncActive(),
      channel: this.themeState.strategy,
      applied: this.themeState.applied,
      revision: this.themeState.revision,
      bridgeDeployed: this.companionPatchPath() !== null,
      ownsHost: this.ownsHost,
      compatibility: this.compat,
      schemaVersion: THEME_PAYLOAD_SCHEMA,
    };
  }

  // ------------------------------------------------------------- messages

  /** @param {any} message */
  async handleMessage(message) {
    if (!message || typeof message.type !== "string") return;
    switch (message.type) {
      case MESSAGE.SHELL_READY:
        this.log("dshChat.shell.ready", { version: message.version ?? null });
        this.patch({ dshChatRendered: true });
        this.clearWatchdog();
        if (this.adapter && this.hostInfo) {
          this.postState({
            status: "connected",
            url: this.adapter.baseUrl,
            label: `DSH 已连接（${this.hostInfo.authority}）`,
          });
          this.pushTheme();
        }
        return;
      case MESSAGE.METRICS:
        this.lastPayload = this.buildPayload({
          colors: message.colors ?? {},
          fontFamily: message.fontFamily ?? "",
          fontSizePx: message.fontSizePx ?? null,
        });
        return;
      case MESSAGE.THEME_APPLIED:
        if (message.state) this.lastPayload = { ...(this.lastPayload ?? {}), shell: message.state };
        {
          const state = message.state ?? null;
          this.themeFallbackDiagnostics = state
            ? {
                highContrast: state.highContrast === true,
                hcFallbackTokens: Array.isArray(state.hcFallbackTokens) ? state.hcFallbackTokens : [],
                suppressedExtraTokens: Array.isArray(state.suppressedExtraTokens) ? state.suppressedExtraTokens : [],
              }
            : null;
          if (this.themeFallbackDiagnostics &&
              (this.themeFallbackDiagnostics.hcFallbackTokens.length > 0 ||
               this.themeFallbackDiagnostics.suppressedExtraTokens.length > 0)) {
            this.log("themeSync.highContrastFallback", this.themeFallbackDiagnostics);
          }
        }
        if (typeof this.pendingThemeAck === "function") {
          const resolve = this.pendingThemeAck;
          this.pendingThemeAck = null;
          resolve(true);
        }
        this.log("themeSync.shell.applied", {
          dark: message.state ? message.state.dark : null,
          tokens: message.state ? message.state.tokens : 0,
          revision: message.state ? message.state.revision : null,
        });
        this.patch({
          themeStrategy: "shell-measured",
          themeApplied: message.state ? message.state.tokens : 0,
          themeFrameDark: message.state ? message.state.dark : null,
          themeRevision: message.state ? message.state.revision : null,
          themeHighContrastFallback: this.themeFallbackDiagnostics ? this.themeFallbackDiagnostics.hcFallbackTokens.length : 0,
          themeSuppressedExtraTokens: this.themeFallbackDiagnostics ? this.themeFallbackDiagnostics.suppressedExtraTokens.length : 0,
        });
        return;
      case MESSAGE.THEME_STATE:
        // The companion reported what it actually applied through the official
        // theme service. This is the only state that may be called "official".
        // Keep the FULL state (dropped/refused/ok/clearError/typography included):
        // dropping those fields hid real failures from diagnostics.
        this.themeState = {
          ...(message && typeof message === "object" ? message : {}),
          strategy: message.strategy ?? "unknown",
          applied: message.applied ?? 0,
          revision: message.revision ?? 0,
          error: message.error ?? message.clearError ?? null,
        };
        delete this.themeState.type;
        this.log("themeSync.bridge.state", this.themeState);
        this.patch({
          themeStrategy: this.themeState.strategy,
          themeApplied: this.themeState.applied,
          themeFrameDark: this.themeState.dark ?? null,
          themeFrameError: this.themeState.error ?? null,
          themeRevision: this.themeState.revision,
          themeDropped: this.themeState.dropped ?? 0,
          themeRefused: this.themeState.refused ?? null,
        });
        return;
      case MESSAGE.THEME_BRIDGE_READY:
        this.log("themeSync.bridge.ready", { version: message.version ?? null });
        this.patch({ themeBridgeReady: true, themeBridgeVersion: message.version ?? null });
        this.pushTheme();
        return;
      case MESSAGE.FRAME_LOADED:
        this.log("dshChat.frame.loaded", {});
        this.patch({ dshChatFrameLoaded: true, dshChatLastError: null });
        this.pushTheme();
        return;
      case MESSAGE.FRAME_ERROR:
        this.log("dshChat.frame.error", { message: message.message ?? null });
        this.patch({ dshChatLastError: message.message ?? "Unknown webview error" });
        return;
      case MESSAGE.RETRY:
        await vscode.commands.executeCommand("skillStudio.reconnectDshChat");
        return;
      default:
        this.log("dshChat.message.unknown", { type: message.type });
    }
  }

  postMessage(payload) {
    if (!this.webview) return;
    void this.webview.postMessage(payload);
  }

  /** @param {object} payload */
  postState(payload) {
    this.postMessage({ type: MESSAGE.STATE, ...payload });
  }

  /**
   * @param {string} label short failure headline
   * @param {string} detail what the user can do about it
   * @param {string} error the underlying diagnostic text
   */
  fail(label, detail, error) {
    this.lastError = error ?? label;
    this.patch({ dshChatLastError: String(this.lastError) });
    this.postState({ status: "error", label, detail, error: String(this.lastError) });
  }

  // -------------------------------------------------------------- instance

  /** Absolute path of this window's instance directory. */
  instanceDirectory(instanceId) {
    return path.join(this.globalStorage, "dsh-instances", instanceId);
  }

  /** The working directory the managed instance runs in (the VS Code workspace). */
  workspaceCwd() {
    const folder = (vscode.workspace.workspaceFolders ?? [])[0];
    if (folder && folder.uri.scheme === "file") return folder.uri.fsPath;
    return os.homedir();
  }

  /** Absolute path of a managed instance's isolated DSH home. */
  instanceHome(instanceId) {
    return path.join(this.instanceDirectory(instanceId), "home");
  }

  /**
   * Deploy the shipped theme companion into one instance directory.
   *
   * This is the automatic deployment step: the companion is copied from the
   * installed VSIX (version-locked, no network), checked against the extension
   * version, and loaded by the instance through the documented `--patch` overlay.
   * It never touches the user's DSH profile and is scoped to this instance.
   *
   * @param {string} instanceId
   * @param {string} nonce
   * @returns {{ ok: boolean, patchPath: string | null, version: string | null, reason: string }}
   */
  deployCompanion(instanceId, nonce) {
    const extensionPath = this.context.extensionPath || (this.context.extension && this.context.extension.extensionPath);
    if (!extensionPath) return { ok: false, patchPath: null, version: null, reason: "no-extension-path" };
    const source = path.join(extensionPath, "dsh-companion");
    const target = path.join(this.instanceDirectory(instanceId), "companion");
    const manifest = readJson(path.join(source, "package.json"));
    if (!manifest || typeof manifest.version !== "string") {
      return { ok: false, patchPath: null, version: null, reason: "companion-manifest-missing" };
    }
    if (manifest.version !== this.version()) {
      return { ok: false, patchPath: null, version: manifest.version, reason: "companion-version-mismatch" };
    }
    try {
      fs.mkdirSync(target, { recursive: true });
      for (const name of ["index.js", "client.js", "package.json"]) {
        const from = path.join(source, name);
        if (!fs.existsSync(from)) return { ok: false, patchPath: null, version: manifest.version, reason: `companion-file-missing:${name}` };
        fs.copyFileSync(from, path.join(target, name));
      }
      // One loader row, carrying the per-instance nonce the client half requires.
      const patch = [
        "# SKILL Studio theme companion (per-managed-instance deployment).",
        "# Written by the SKILL Studio VS Code extension for this instance only.",
        "- insert:",
        "    - id: skill-studio-theme-bridge",
        "      name: ./index.js",
        "      config:",
        `        nonce: ${JSON.stringify(nonce)}`,
        "",
      ].join("\n");
      const patchPath = path.join(target, "cordis.patch.yml");
      fs.writeFileSync(patchPath, patch, "utf8");
      return { ok: true, patchPath, version: manifest.version, reason: "deployed" };
    } catch (error) {
      return {
        ok: false,
        patchPath: null,
        version: manifest.version,
        reason: `deploy-failed: ${error && error.message ? error.message : String(error)}`,
      };
    }
  }

  /**
   * Path of the overlay that points the managed instance at the user's own
   * credential document.
   *
   * The document is read, never copied and never edited by this extension. The
   * managed DSH resolves `apiKeyEnv` references through it, exactly as the user's
   * own DSH does, so a managed instance can answer without re-entering keys.
   */
  writeCredentialsOverlay(instanceId) {
    const userHome = process.env.DSH_HOME || path.join(os.homedir(), ".dsh");
    const document = path.join(userHome, ".credentials.yaml");
    if (!fs.existsSync(document)) return null;
    const directory = this.instanceDirectory(instanceId);
    fs.mkdirSync(directory, { recursive: true });
    const patchPath = path.join(directory, "credentials.patch.yml");
    const patch = [
      "# Point this managed instance's credential store at the user's own document.",
      "# The file is read only by DSH; the SKILL Studio extension never writes it.",
      "- id: credentials",
      "  name: '@deepseek-ai/dsh-credentials-local'",
      "  config:",
      `    path: ${JSON.stringify(document)}`,
      "",
    ].join("\n");
    fs.writeFileSync(patchPath, patch, "utf8");
    return patchPath;
  }

  /**
   * Read-only model/provider configuration the user already uses.
   *
   * The DSH Desktop profile carries the user's provider/model selection. Passing
   * that patch file as a `--patch` overlay gives the managed instance the same
   * model without copying configuration into the user's profile. When the user
   * configured `dsh web` instead, the web profile's patch is used.
   *
   * @returns {string | null}
   */
  userModelPatchPath() {
    const userHome = process.env.DSH_HOME || path.join(os.homedir(), ".dsh");
    const candidates = ["desktop", "web"].map((profile) =>
      path.join(userHome, "profiles", profile, "cordis.patch.yml"),
    );
    for (const candidate of candidates) {
      try {
        const text = fs.readFileSync(candidate, "utf8");
        if (/agent-default-model|llm-pi-ai|llm-deepseek/u.test(text)) return candidate;
      } catch {
        // try the next profile
      }
    }
    return null;
  }

  /**
   * Record the theme-compatibility verdict for one DSH version.
   *
   * Used both by the fresh-start probe and by the restore path, which re-validates
   * the version persisted in the instance record: theme sync must not silently go
   * dead just because the extension host was reloaded.
   */
  applyDshCompatibility(compat) {
    this.dshVersion = compat.dshVersion;
    this.compat = compat;
    this.patch({ dshVersion: this.dshVersion, themeCompatibility: this.compat });
    if (!compat.ok) {
      this.log("themeSync.compatibility.fail-closed", this.compat);
      if (this.webview) this.sendThemeDisabled(compat.reason);
    }
    return compat;
  }

  /** Read the installed DSH version through the CLI, once per session. */
  async detectDshVersion(launcher) {
    if (this.dshVersion !== null) return this.dshVersion;
    // `dsh` on Windows is a `.cmd` shim: `execFile` cannot start it without a
    // shell and throws EINVAL synchronously. Run it through the same documented
    // launcher shape the host itself uses.
    const result = await new Promise((resolve) => {
      const { spawn } = require("node:child_process");
      const spawnArgs = buildSpawnArgs(launcher, ["--version"], { platform: process.platform });
      let stdout = "";
      let settled = false;
      const finish = (value) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(value);
      };
      const child = spawn(spawnArgs.file, spawnArgs.args, {
        windowsHide: true,
        windowsVerbatimArguments: spawnArgs.windowsVerbatimArguments,
        stdio: ["ignore", "pipe", "ignore"],
      });
      child.stdout?.on("data", (chunk) => {
        stdout += chunk.toString("utf8");
      });
      child.on("error", () => finish(""));
      child.on("exit", () => finish(stdout));
      const timer = setTimeout(() => {
        try {
          child.kill();
        } catch {
          // already gone
        }
        finish(stdout);
      }, 15000);
    });
    const match = /(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)/u.exec(result);
    this.dshVersion = match ? match[1] : null;
    this.applyDshCompatibility(dshCompatibility(this.dshVersion, { source: "probe" }));
    return this.dshVersion;
  }

  /**
   * Re-validate theme compatibility for a restored instance.
   *
   * `this.compat` starts as "not-checked" and only a fresh start used to probe it,
   * so after an extension-host reload theme sync silently went dead. The instance
   * record persists the DSH version; re-validating it (or probing once when the
   * record predates the field) keeps the live sync active, and still fails closed
   * for an unsupported or unknown DSH.
   */
  async ensureRestoredCompatibility(record) {
    if (typeof record.dshVersion === "string" && record.dshVersion !== "") {
      return this.applyDshCompatibility(dshCompatibility(record.dshVersion, { source: "instance-record" }));
    }
    // The record predates the persisted version (or the probe failed then): probe
    // the machine launcher once. This only probes `--version`; it never spawns a
    // configured/workspace-provided command.
    const launcher = findLauncher({ platform: process.platform, env: process.env });
    if (launcher) {
      await this.detectDshVersion(launcher);
      return this.compat;
    }
    return this.applyDshCompatibility(dshCompatibility(null, { source: "instance-record" }));
  }

  /** Store one instance's launch URL in SecretStorage (never on disk, never logged). */
  async storeLaunchUrl(instanceId, launchUrl) {
    try {
      await this.context.secrets.store(launchSecretKey(instanceId), launchUrl);
    } catch (error) {
      this.log("dshChat.instance.secret-store-failed", { error: String(error && error.message ? error.message : error) });
    }
  }

  /** Read one instance's launch URL from SecretStorage. */
  async readLaunchUrl(instanceId) {
    try {
      return await this.context.secrets.get(launchSecretKey(instanceId));
    } catch {
      return undefined;
    }
  }

  /** Delete one instance's launch URL. */
  async forgetLaunchUrl(instanceId) {
    try {
      await this.context.secrets.delete(launchSecretKey(instanceId));
    } catch {
      // a missing secret is already forgotten
    }
  }

  /**
   * Start a new managed instance and record its identity.
   *
   * @param {{ configuration: import("vscode").WorkspaceConfiguration, instanceId?: string }} options
   */
  async startOwnHost({ configuration, instanceId = createInstanceId() }) {
    if (this.launchedHost.running) {
      // A host we already started is reused rather than duplicated.
      const url = await this.readLaunchUrl(this.instance?.instanceId ?? "");
      if (url) return this.host.authenticateWithLaunchUrl(url);
    }
    const overrideCommand = String(configuration.get("autoStartCommand") ?? "").trim();
    const timeoutMs = Number(configuration.get("autoStartTimeoutMs") ?? 0) || AUTOSTART_BOOT_TIMEOUT_MS;
    // Workspace-trust gate. The setting is contributed with `"scope": "machine"`,
    // so a cloned repository's `.vscode/settings.json` can never set it; this gate
    // is the second barrier for a machine/user setting that still applies while the
    // workspace is opened in Restricted Mode. Never spawn a configured executable
    // for an untrusted workspace: report an actionable error instead, and leave the
    // rest of the view (shell, retry, diagnostics) working.
    const resolved = resolveAutoStartCommand({
      configured: overrideCommand,
      trusted: vscode.workspace.isTrusted,
      platform: process.platform,
    });
    if (resolved.refusedReason !== null) {
      this.log("dshChat.autostart.refused", {
        reason: resolved.refusedReason,
        configured: overrideCommand !== "",
        isTrusted: vscode.workspace.isTrusted,
      });
      throw new Error(
        "The workspace is in Restricted Mode, so the configured `skillStudio.dshChat.autoStartCommand` launcher was not started. " +
          "Trust the workspace, or configure that machine-scoped launcher in your user settings, then retry.",
      );
    }
    const launcher = resolved.command !== null
      ? { command: resolved.command, args: [], label: "configured" }
      : findLauncher({ platform: process.platform, env: process.env });
    if (!launcher) {
      throw new Error(
        "No DSH launcher was found. Install DSH Desktop, or put `dsh` on PATH, and retry.",
      );
    }
    // A fresh start after a failed restore may be running a launcher this host has
    // not probed yet (the restored record's version was rejected). Re-probe rather
    // than caching a stale "unsupported" verdict for the whole session.
    if (this.compat.ok !== true) this.dshVersion = null;
    await this.detectDshVersion(launcher);

    const directory = this.instanceDirectory(instanceId);
    const home = this.instanceHome(instanceId);
    // DSH creates a fresh profile with `mkdtemp` under `<DSH_HOME>/profiles`; that
    // parent must exist, otherwise a first-ever instance dies with ENOENT before
    // printing its launch URL. Create it explicitly instead of relying on an older
    // instance having populated the home.
    fs.mkdirSync(path.join(home, "profiles"), { recursive: true });
    const profileExists = fs.existsSync(path.join(home, "profiles", MANAGED_PROFILE));
    // The companion is deployed with the same nonce the already-rendered shell
    // stamps on its messages; otherwise every payload would be refused.
    const nonce = this.agentNonce || createNonce();
    this.agentNonce = nonce;
    // Fail closed: an unsupported DSH series never receives the companion, so no
    // payload can be interpreted by an API this build was not verified against.
    const companion = this.compat.ok === false
      ? { ok: false, patchPath: null, version: null, reason: `unsupported-dsh:${this.compat.reason}` }
      : this.deployCompanion(instanceId, nonce);
    this.companion = companion;
    const patchPaths = [];
    if (companion.ok && companion.patchPath) patchPaths.push(companion.patchPath);
    const credentialsPatch = this.writeCredentialsOverlay(instanceId);
    if (credentialsPatch) patchPaths.push(credentialsPatch);
    const userModelPatch = this.userModelPatchPath();
    if (userModelPatch) patchPaths.push(userModelPatch);
    const args = buildDshWebArgs({
      profile: MANAGED_PROFILE,
      fromDefaultProfile: profileExists ? null : MANAGED_PROFILE_TEMPLATE,
      patchPaths,
    });

    this.instance = {
      instanceId,
      directory,
      home,
      nonce,
      companion,
      userModelPatch,
      credentialsPatch,
    };
    this.patch({
      dshInstanceId: instanceId,
      dshInstanceHome: home,
      dshChatHostArgs: args,
      dshChatThemeBridge: companion.ok,
      dshCompanionVersion: companion.version,
      dshCompanionReason: companion.reason,
    });

    const launched = await this.launchedHost.start({
      launcher,
      args,
      timeoutMs,
      dshHome: home,
      instanceId,
      // The managed instance works on the VS Code workspace, so the Agent's file
      // tools operate on the same files the editor shows. Without a folder (or in
      // a virtual workspace) it falls back to the user's home directory.
      cwd: this.workspaceCwd(),
    });
    // The `ChildProcess` handle is the launcher wrapper (`cmd.exe` → `dsh.cmd`) on
    // Windows, not the Electron/Node process that actually serves DSH. Record the
    // **listening socket owner** instead: that is the service. The wrapper PID is
    // kept only as cleanup metadata. Without this, a wrapper that disappears while
    // the server keeps serving makes a live instance look "process-gone", and the
    // next activation starts a second DSH instance while the first becomes an
    // orphan.
    let service = null;
    if (process.platform === "win32") {
      const authority = await inspectAuthority(
        { port: launched.port, instanceDirectory: directory },
        { probeListener: probeWindowsListener },
      );
      if (authority.status !== "match") {
        // Fail closed: never persist an instance we cannot identify. Stop the
        // launcher tree so a half-started host cannot be left behind.
        await this.launchedHost.stop().catch(() => {});
        throw new Error(
          `The DSH launch URL was printed, but the service process could not be identified ` +
            `(${authority.status}). Refusing to record an unverifiable instance.`,
        );
      }
      service = authority.process;
    } else {
      const info = await probeWindowsProcess(launched.pid, { includeCommandLine: true });
      service = info && info.probeFailed !== true ? info : null;
    }
    const wrapperInfo = await probeWindowsProcess(launched.pid, { includeCommandLine: true }).catch(() => null);
    const wrapperIdentity = wrapperInfo && wrapperInfo.probeFailed !== true ? wrapperInfo : null;
    // A failed probe (PROBE_FAILED sentinel) is not a process: keep the record's
    // launcher identity facts empty rather than serialising the sentinel.
    const serviceFields = service
      ? serviceRecordFields(service, {
          port: launched.port,
          authority: `127.0.0.1:${launched.port}`,
          instanceDirectory: directory,
        })
      : {
          schema: RECORD_SCHEMA,
          pid: launched.pid,
          processCreationTime: null,
          executablePath: launcher.command,
          service: null,
        };
    if (process.platform === "win32") {
      // Never persist a schema-v2 record whose identity cannot authorise a later
      // verified stop: an incomplete identity is UNKNOWN, and a record that can
      // never be stopped is worse than refusing the instance now.
      const missing = missingServiceIdentity({ ...serviceFields, schema: RECORD_SCHEMA });
      if (missing) {
        await this.launchedHost.stop().catch(() => {});
        throw new Error(
          `The DSH service identity is incomplete (missing ${missing}); refusing to record an instance whose stop could not be identity-verified.`,
        );
      }
    }
    const record = {
      ...serviceFields,
      schema: 2,
      instanceId,
      owner: OWNER_ID,
      ownerMarker: this.launchedHost.ownerMarker,
      windowId: this.windowId,
      windowProcessId: process.pid,
      workspaceKey: this.workspaceKey,
      workspaceFolders: (vscode.workspace.workspaceFolders ?? []).map((folder) => folder.uri.toString()),
      launcherPid: launched.pid,
      launcherCreationTime: wrapperIdentity ? wrapperIdentity.creationTime : null,
      launcherExecutablePath: wrapperIdentity ? wrapperIdentity.executablePath : launcher.command,
      launcherCommandLine: wrapperIdentity ? wrapperIdentity.commandLine ?? null : null,
      launcher: launched.launcher,
      commandFingerprint: commandFingerprint({ launcher: launcher.command, args }),
      args,
      dshHome: home,
      instanceDirectory: directory,
      profile: MANAGED_PROFILE,
      fromDefaultProfile: profileExists ? null : MANAGED_PROFILE_TEMPLATE,
      patchPaths,
      nonce,
      authority: null,
      port: launched.port,
      startedAt: new Date().toISOString(),
      heartbeatAt: new Date().toISOString(),
      state: "running",
      extensionVersion: this.version(),
      dshVersion: this.dshVersion,
    };
    try {
      await this.storeLaunchUrl(instanceId, launched.url);
      // Redeem the launch URL for the browser-session cookie. This is DSH's own
      // local-client handshake, so no credential document is read on this path.
      const hostInfo = await this.host.authenticateWithLaunchUrl(launched.url);
      record.authority = hostInfo.authority;
      record.port = hostInfo.port;
      if (record.service) {
        record.service.authority = hostInfo.authority;
        record.service.port = hostInfo.port;
      }
      this.registry.save(record);
      this.record = record;
      this.ownsHost = true;
      this.startHeartbeat();
      this.watchChildExit();
      return hostInfo;
    } catch (error) {
      // A service that was spawned but whose token/record could not be persisted
      // must not be left running without an identity. Stop the tree and drop the
      // partial record before reporting the failure.
      await this.launchedHost.stop().catch(() => {});
      try {
        this.registry.remove(instanceId);
        await this.forgetLaunchUrl(instanceId);
      } catch {
        // best effort; the record is still safer than an unrecorded live host
      }
      this.record = null;
      this.ownsHost = false;
      this.instance = null;
      throw error;
    }
  }

  // ------------------------------------------- cross-process instance claim

  /**
   * Acquire the per-instance cross-process claim shared with the detached reaper.
   *
   * On Windows this is a kernel named mutex held through a short-lived helper
   * process; on other platforms it is the documented bounded-lease fallback. Only
   * one process can own one instance's claim, and a crash is recovered by the
   * kernel (abandoned mutex) rather than by a heartbeat guess.
   *
   * @param {string} instanceId
   * @param {{ kind?: string, waitMs?: number }} [options]
   * @returns {Promise<{ ok: boolean, claim?: object, reason?: string }>}
   */
  async acquireInstanceClaim(instanceId, options = {}) {
    if (typeof instanceId !== "string" || instanceId === "") return { ok: false, reason: "no-instance-id" };
    return await acquireClaimFile({
      directory: this.registry.directory,
      instanceId,
      kind: options.kind ?? CLAIM_KINDS.EXTENSION_HOST,
      waitMs: Number.isFinite(options.waitMs) ? options.waitMs : ADOPT_CLAIM_WAIT_MS,
      // The Node bundle is built into `dist/node`, so the helper script must be
      // resolved through the installed extension root. Resolving it from
      // `__dirname` (the module's own default) points at `dist/resources/…` in
      // the packaged VSIX, the helper is never found, the claim fails closed as
      // `claim-unavailable`, and every restore/adopt/stop is refused.
      helperScript: this.extensionResourcePath("claim-instance.ps1"),
      log: (event, data) => this.log(`dshChat.${event}`, data),
    });
  }

  /** Release one claim acquisition (nested acquisitions release one level). */
  async releaseInstanceClaim(instanceId, claim) {
    return await releaseClaimFile(claim, { log: (event, data) => this.log(`dshChat.${event}`, data) });
  }

  /**
   * Delete `stopped` tombstones (and their launch tokens) left by the detached
   * reaper, once the tombstoned service is re-proven gone. Runs under the claim,
   * so it can never race a still-running reaper for the same instance.
   */
  async cleanupStoppedInstances() {
    for (const record of this.registry.list()) {
      if (!record || record.state !== INSTANCE_STATE.STOPPED) continue;
      const acquired = await this.acquireInstanceClaim(record.instanceId, { waitMs: JANITOR_CLAIM_WAIT_MS });
      if (!acquired.ok) {
        this.log("dshChat.instance.cleanup.claim-blocked", {
          instanceId: record.instanceId,
          reason: acquired.reason,
        });
        continue;
      }
      try {
        const fresh = this.registry.get(record.instanceId);
        if (!fresh || fresh.state !== INSTANCE_STATE.STOPPED) continue;
        const result = await cleanupStoppedRecord(fresh, {
          probeProcess: probeWindowsProcess,
          removeRecord: (entry) => this.registry.remove(entry.instanceId),
          forgetSecret: (instanceId) => this.forgetLaunchUrl(instanceId),
          log: (event, data) => this.log(event, data),
        });
        this.log("dshChat.instance.cleanup.tombstone", { instanceId: record.instanceId, ...result });
      } finally {
        await this.releaseInstanceClaim(record.instanceId, acquired.claim);
      }
    }
  }

  /**
   * Adopt a live instance as early as extension activation.
   *
   * An extension-host restart may restore the extension without the Chat view
   * being resolved yet (the Secondary Side Bar can be hidden). Waiting for the
   * view before adoption leaves the record `dormant`, so the detached reaper would
   * eventually stop a perfectly live instance and its session. Activation
   * therefore re-verifies and adopts the instance, refreshes its heartbeat and
   * cancels the reaper-pending state, without starting anything new.
   *
   * It never launches a host and never kills anything: a missing record is
   * `none`, an unverifiable one is `blocked` for the later `connect` to report.
   *
   * @returns {Promise<{ status: "adopted" | "none" | "blocked" | "error", reason?: string }>}
   */
  async adoptOnActivation() {
    if (this.record || this.adapter) return { status: "adopted", reason: "already-owned" };
    try {
      // Finish any reaper-proven stop first: its tombstone still owns the launch
      // token, and deleting it under the claim is the only safe moment to forget
      // the token (the reaper itself cannot read VS Code secrets).
      await this.cleanupStoppedInstances();
      const host = await this.restoreOwnedHost();
      if (!host) return { status: "none" };
      this.hostInfo = host;
      this.ownsHost = true;
      this.startHeartbeat();
      this.log("dshChat.instance.activation-adopted", {
        instanceId: this.record?.instanceId ?? null,
        authority: host.authority,
      });
      return { status: "adopted" };
    } catch (error) {
      const reason = String(error && error.message ? error.message : error);
      this.log("dshChat.instance.activation-adoption-failed", {
        reason,
        code: error && error.code ? error.code : null,
      });
      return { status: error && error.code === "INSTANCE_UNVERIFIED" ? "blocked" : "error", reason };
    }
  }

  /** Adopt this window's own instance after a Chat reopen or extension-host reload. */
  async restoreOwnedHost() {
    // Ownership is scoped to this window (its own record survives an extension-host
    // reload) or, for a foreign record, to a provably dead owning window process.
    // Liveness of another window is established from its recorded extension-host
    // PID; an unknown answer counts as live, so nothing is stolen or killed.
    const records = this.registry.list();
    const windowAlive = new Map();
    for (const record of records) {
      if (!record || record.owner !== OWNER_ID) continue;
      if (record.windowId === this.windowId) continue;
      const pid = record.windowProcessId;
      if (!Number.isInteger(pid) || windowAlive.has(pid)) continue;
      windowAlive.set(pid, await probeProcessAlive(pid));
    }
    const chosen = chooseRestorable(records, {
      workspaceKey: this.workspaceKey,
      windowId: this.windowId,
      windowAlive: (record) =>
        record.windowId === this.windowId ? true : windowAlive.get(record.windowProcessId) ?? null,
    });
    if (!chosen) return null;

    // Adoption and the detached reaper share one per-instance claim. Adoption is
    // only reported after the service was verified AND `running` was persisted
    // while the claim was held: the reaper re-reads the record after it acquires
    // the same claim, so it can never stop an already-adopted instance from a
    // historical `dormant` snapshot. A busy claim means the reaper (or another
    // extension host) is acting on this exact instance right now: fail closed.
    const acquired = await this.acquireInstanceClaim(chosen.instanceId, { waitMs: ADOPT_CLAIM_WAIT_MS });
    if (!acquired.ok) {
      this.log("dshChat.instance.restore.claim-blocked", { instanceId: chosen.instanceId, reason: acquired.reason });
      throw instanceUnverifiedError(
        `Another SKILL Studio coordinator (the detached reaper or another extension host) owns this DSH instance right now (${acquired.reason}); ` +
          "refusing to report adoption or start a second instance.",
      );
    }
    let verified = null;
    try {
      // Re-read the record under the claim. A reaper may have stopped/retired the
      // instance while adoption was waiting for the claim; the pre-claim snapshot
      // must never be persisted back as `running`.
      const fresh = this.registry.get(chosen.instanceId);
      if (!fresh) {
        this.log("dshChat.instance.restore.record-vanished", { instanceId: chosen.instanceId });
        return null;
      }
      if (fresh.state === INSTANCE_STATE.STOPPED || fresh.state === INSTANCE_STATE.STALE) {
        this.log("dshChat.instance.restore.record-retired", { instanceId: chosen.instanceId, state: fresh.state });
        // The reaper proved this instance gone (tombstone). Its record and launch
        // token are retired and are deleted by cleanupStoppedInstances; starting a
        // new instance is the correct next step.
        return null;
      }
      // A v1 record predates `instanceDirectory`; derive it so the listener's command
      // line can be matched to this exact instance instead of accepting any process
      // that happens to own the old port.
      const restoreRecord = fresh.instanceDirectory
        ? fresh
        : { ...fresh, instanceDirectory: this.instanceDirectory(fresh.instanceId) };
      const launchUrl = await this.readLaunchUrl(fresh.instanceId);
      if (!launchUrl) {
        this.log("dshChat.instance.restore.no-secret", { instanceId: fresh.instanceId });
        const stop = await this.stopRecord(restoreRecord, "no-launch-token");
        if (stop.cleaned) return null;
        // The secret is gone and the live process could not be proven gone. Starting
        // a fresh host here would duplicate a still-running instance.
        throw instanceUnverifiedError(
          `The managed DSH instance has no launch token and could not be stopped (${stop.reason}); ` +
            "refusing to start a second instance.",
        );
      }
      verified = await verifyInstance(restoreRecord, {
        probeProcess: probeWindowsProcess,
        probeListener: probeWindowsListener,
        // A legacy v1 record carries the `cmd.exe` wrapper PID only. Its wrapper may
        // be gone while the server it started still serves; the launch token is what
        // lets that live instance be re-identified and upgraded instead of lost.
        allowReidentify: true,
        redeem: async (authority) => {
          if (authority !== chosen.authority) return null;
          try {
            return await this.host.authenticateWithLaunchUrl(launchUrl);
          } catch (error) {
            // An explicit "no cookie" answer is a token rejection; a transport
            // failure is not evidence about the token or the instance. Propagate the
            // latter so verifyInstance maps it to UNVERIFIED (never a stop/new start).
            if (error && error.code === "DSH_AUTH_REJECTED") return null;
            throw error;
          }
        },
      });
      if (!verified.ok) {
        this.log("dshChat.instance.restore.failed", {
          instanceId: fresh.instanceId,
          state: verified.state,
          reason: verified.reason,
        });
        if (verified.state === "gone") {
          // "Gone" is only safe to clean when nothing is listening at the recorded
          // authority. A live listener with a rejected token is a service we cannot
          // authenticate; killing it would delete the session this PR protects, and
          // cleaning its record would orphan it. Fail closed instead.
          const authority = await inspectAuthority(restoreRecord, { probeListener: probeWindowsListener });
          if (authority.status === "none" || authority.status === "foreign") {
            // The recorded service is provably gone. A foreign listener on the old
            // port is unrelated (never adopt/kill it); the record and its token are
            // meaningless now, and a new instance must use a new port anyway.
            this.registry.remove(fresh.instanceId);
            await this.forgetLaunchUrl(fresh.instanceId);
            this.log("dshChat.instance.restore.gone", {
              instanceId: fresh.instanceId,
              authority: authority.status,
            });
            return null;
          }
          throw instanceUnverifiedError(
            `The DSH instance's recorded process is gone, but ${authority.status === "match" ? "a live listener still serves its authority" : `the authority is ${authority.status}`} ` +
              `(${verified.reason}); refusing to start a second instance.`,
          );
        }
        // A token rejection, an unreadable probe, a recycled PID without token
        // proof, or a foreign owner of the recorded authority. Starting a second
        // instance here is exactly the silent-duplicate failure this design forbids;
        // killing a live-but-unauthenticated service deletes its session. The user's
        // explicit Stop command remains the only way to stop it.
        throw instanceUnverifiedError(
          `An existing DSH instance for this workspace could not be verified (${verified.reason}); ` +
            "refusing to start a second instance. Use SKILL Studio: Stop DSH if it should be stopped.",
        );
      }
      this.log("dshChat.instance.restored", {
        instanceId: fresh.instanceId,
        authority: chosen.authority,
        reason: verified.reason,
        servicePid: verified.process ? verified.process.pid : null,
      });
      // Persist `running` BEFORE releasing the claim: this is the adoption commit
      // point. The reaper's post-claim read must observe `running`, so an
      // already-adopted instance is never killed from a historical `dormant`.
      // The claim is re-checked AFTER the write: a lost claim (helper crash) must
      // never be reported as a successful adoption, and a failed write is not a
      // successful commitment either.
      const persisted = this.registry.touch(fresh.instanceId, {
        ...(verified.recordPatch ?? {}),
        state: INSTANCE_STATE.RUNNING,
        windowId: this.windowId,
        windowProcessId: process.pid,
        authority: verified.host.authority,
        port: verified.host.port,
        dshVersion: this.dshVersion,
      });
      if (!persisted || !isClaimHeld(acquired.claim)) {
        throw instanceUnverifiedError(
          "The per-instance coordination claim was lost (or the adoption record could not be persisted); refusing to report adoption.",
        );
      }
      this.record = persisted;
      this.ownsHost = true;
    } finally {
      await this.releaseInstanceClaim(chosen.instanceId, acquired.claim);
    }

    // Post-claim work is not part of the adoption decision.
    // The companion was deployed with this instance's nonce. The freshly rendered
    // shell carries a new one, so adopt the stored nonce and re-render the shell
    // once: otherwise every payload would be refused. The DSH session is not
    // affected (it lives at the adapter origin, not in this shell).
    if (chosen.nonce && chosen.nonce !== this.agentNonce) {
      this.agentNonce = chosen.nonce;
      this.lastShellHtml = this.renderShellHtml();
      if (this.webview) this.webview.html = this.lastShellHtml;
    }
    // Re-validate the DSH version persisted with the record: theme sync must stay
    // active after an extension-host reload, and still fail closed when the
    // recorded version is unsupported or unknown.
    await this.ensureRestoredCompatibility(chosen);
    this.instance = {
      instanceId: chosen.instanceId,
      directory: chosen.directory ?? this.instanceDirectory(chosen.instanceId),
      home: chosen.dshHome,
      nonce: chosen.nonce ?? this.agentNonce,
      companion: { ok: true, version: chosen.extensionVersion, reason: "restored" },
      userModelPatch: null,
    };
    this.startHeartbeat();
    this.patch({
      dshInstanceId: chosen.instanceId,
      dshInstanceHome: chosen.dshHome,
      dshInstanceRestored: true,
      dshChatThemeBridge: Boolean(this.companionPatchPath(chosen.instanceId)),
      themeCompatibility: this.compat,
    });
    return verified.host;
  }

  /**
   * Stop one recorded instance under the verified-stop policy.
   *
   * Everything happens under the per-instance cross-process claim, and the record
   * is re-read after the claim is acquired. A janitor must never act on the
   * stale snapshot it listed before an adoption persisted `running` for the same
   * instance: the fresh record is re-evaluated and a state change cancels the
   * stop. The stop, its identity check, the exit confirmation and the
   * record/token cleanup all stay inside the claim.
   *
   * @param {object} record
   * @param {string} reason
   * @param {{
   *   intent?: "janitor" | "command" | "cleanup",
   *   windowAlive?: boolean | null,
   *   claimWaitMs?: number,
   * }} [options]
   * @returns {Promise<{ instanceId: string | null, pid: number | null, action: string, status: string, reason: string, killed: boolean, cleaned: boolean, killExitCode: number | null }>}
   */
  async stopRecord(record, reason, options = {}) {
    const intent =
      options.intent ?? (reason === "stale-heartbeat" ? "janitor" : reason === "stop-command" ? "command" : "cleanup");
    const waitMs = Number.isFinite(options.claimWaitMs)
      ? options.claimWaitMs
      : intent === "janitor"
        ? JANITOR_CLAIM_WAIT_MS
        : STOP_CLAIM_WAIT_MS;
    const instanceId = record && typeof record.instanceId === "string" ? record.instanceId : null;
    const leave = (detail) => {
      const result = {
        instanceId,
        pid: record && Number.isInteger(record.pid) ? record.pid : null,
        action: "leave",
        status: "unknown",
        reason: detail,
        killed: false,
        cleaned: false,
        killExitCode: null,
      };
      this.log("dshChat.instance.stop.leave", { reason, intent, ...result });
      return result;
    };
    if (!instanceId) return leave("no-record");
    const acquired = await this.acquireInstanceClaim(instanceId, { waitMs });
    if (!acquired.ok) {
      this.log("dshChat.instance.stop.claim-blocked", { instanceId, intent, reason: acquired.reason });
      return leave(`claim-${acquired.reason}`);
    }
    try {
      // Authoritative fresh read under the claim: the caller's snapshot may be
      // stale (adoption may have persisted `running` while this stop waited).
      const fresh = this.registry.get(instanceId);
      if (!fresh) {
        this.log("dshChat.instance.stop.record-gone", { instanceId, intent });
        // Only a path that proved the service gone removes a record; forget the
        // token that belonged to it now that no identity is left.
        await this.forgetLaunchUrl(instanceId);
        return leave("record-gone");
      }
      if (intent === "janitor") {
        const decision = janitorDecision(fresh, { windowId: this.windowId, windowAlive: options.windowAlive });
        if (decision !== "stop") {
          this.log("dshChat.instance.stop.state-changed", {
            instanceId,
            state: fresh.state,
            heartbeatAt: fresh.heartbeatAt,
            windowAlive: options.windowAlive ?? null,
          });
          return leave("state-changed");
        }
      }
      const target = await this.resolveStopTarget(fresh);
      if (target.blocked) {
        const result = {
          instanceId,
          pid: fresh.pid ?? null,
          action: "leave",
          status: "unknown",
          reason: target.blocked,
          killed: false,
          cleaned: false,
          killExitCode: null,
        };
        this.log("dshChat.instance.stop.blocked", { reason, intent, ...result });
        return result;
      }
      if (target.cleanupOnly) {
        this.registry.remove(target.record.instanceId);
        await this.forgetLaunchUrl(target.record.instanceId);
        const result = {
          instanceId: target.record.instanceId,
          pid: target.record.pid ?? null,
          action: "cleanup",
          status: "gone",
          reason: "process-gone",
          killed: false,
          cleaned: true,
          killExitCode: null,
        };
        this.log("dshChat.instance.stop.cleanup-only", result);
        return result;
      }
      const result = await stopVerified(target.record, {
        probeProcess: probeWindowsProcess,
        removeRecord: (entry) => this.registry.remove(entry.instanceId),
        forgetSecret: (id) => this.forgetLaunchUrl(id),
        markStale: (entry, decision) =>
          this.registry.touch(entry.instanceId, {
            state: INSTANCE_STATE.STALE,
            staleReason: decision.reason,
            staleAt: new Date().toISOString(),
          }),
        // UNKNOWN is never GONE: persist cleanup-pending and keep the identity and
        // the launch token so a later verified stop or adoption can still recover.
        markCleanupPending: (entry, decision) =>
          this.registry.touch(entry.instanceId, {
            state: INSTANCE_STATE.CLEANUP_PENDING,
            cleanupReason: decision.reason,
            cleanupAt: new Date().toISOString(),
            lastStopAttempt: {
              at: new Date().toISOString(),
              action: decision.action,
              status: decision.status,
              reason: decision.reason,
            },
          }),
        // Fencing: a stop may only proceed while this host still owns the claim
        // (a lost helper/reaper claim must never authorise a kill).
        assertClaim: () => isClaimHeld(acquired.claim),
        log: (event, data) => this.log(event, data),
      });
      this.log("dshChat.instance.reap", {
        instanceId,
        reason,
        intent,
        targetPid: target.record.pid ?? null,
        ...result,
      });
      return result;
    } finally {
      await this.releaseInstanceClaim(instanceId, acquired.claim);
    }
  }

  /**
   * Pick the process a stop may act on, or refuse.
   *
   * For a v2 record the service PID is already the listening process. For a legacy
   * wrapper-only record (or a service PID that has moved) the listening socket is
   * inspected: a listener whose command line embeds this instance's directory is
   * this extension's service and may be stopped; a foreign listener, or an
   * unreadable probe, blocks the stop so an unrelated process is never killed.
   *
   * @param {object} record
   * @returns {Promise<{ record?: object, blocked?: string }>}
   */
  async resolveStopTarget(record) {
    if (!record) return { blocked: "no-record" };
    // A schema-v1 legacy record predates `instanceDirectory`; derive it so the
    // listener command line can be matched. A schema-v2 record with a missing field
    // is UNKNOWN and must stay fail-closed: deriving it here would silently repair
    // an incomplete v2 identity.
    const withDirectory =
      record.instanceDirectory || Number(record.schema) >= 2
        ? record
        : { ...record, instanceDirectory: this.instanceDirectory(record.instanceId) };
    return resolveStopTarget(withDirectory, {
      probeProcess: probeWindowsProcess,
      probeListener: probeWindowsListener,
    });
  }

  /**
   * Reap stale records this window owns, or records whose owning window process is
   * provably dead. A live other window's record is never touched, and unknown
   * liveness (or a missing window PID) means "do nothing".
   */
  async reapStaleInstances() {
    // Reaper tombstones first: a `stopped` record's launch token must be forgotten
    // under the claim, and only after the tombstoned service is re-proven gone.
    await this.cleanupStoppedInstances();
    for (const record of this.registry.list()) {
      if (!record || (this.record && record.instanceId === this.record.instanceId)) continue;
      let windowAlive = null;
      if (record.windowId !== this.windowId && Number.isInteger(record.windowProcessId)) {
        windowAlive = await probeProcessAlive(record.windowProcessId);
      }
      const decision = janitorDecision(record, { windowId: this.windowId, windowAlive });
      if (decision !== "stop") continue;
      this.log("dshChat.instance.stale", {
        instanceId: record.instanceId,
        state: record.state,
        windowId: record.windowId,
        windowAlive,
      });
      await this.stopRecord(record, "stale-heartbeat", { intent: "janitor", windowAlive });
    }
  }

  startHeartbeat() {
    this.stopHeartbeat();
    this.heartbeatTimer = setInterval(() => {
      // A heartbeat must never resurrect a record while an explicit stop is
      // running (it could overwrite cleanup-pending back to running).
      if (!this.record || this.stopping) return;
      const updated = this.registry.touch(this.record.instanceId, { state: INSTANCE_STATE.RUNNING });
      if (updated) this.record = updated;
    }, HEARTBEAT_INTERVAL_MS);
  }

  stopHeartbeat() {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }

  watchChildExit() {
    const child = this.launchedHost.child;
    if (!child) return;
    child.once("exit", async (code, signal) => {
      if (this.stopping) {
        this.log("dshChat.instance.exit-during-stop", { code, signal });
        return;
      }
      // The ChildProcess is the launcher wrapper. On Windows the wrapper may exit
      // while the service it started keeps serving (the exact case that used to
      // look "process-gone"). Probe the socket owner before declaring the instance
      // dead: only a proven missing/foreign listener is an exit.
      const service = this.record ? recordedService(this.record) : null;
      if (service) {
        const authority = await inspectAuthority(this.record, { probeListener: probeWindowsListener });
        if (authority.status === "match") {
          this.log("dshChat.instance.wrapper-exited-service-alive", {
            wrapperPid: child.pid ?? null,
            servicePid: service.pid,
            port: this.record.port,
          });
          return;
        }
        if (authority.status === "unknown") {
          this.log("dshChat.instance.wrapper-exited-service-unknown", {
            wrapperPid: child.pid ?? null,
            servicePid: service.pid,
          });
          return;
        }
      }
      this.log("dshChat.instance.exited", { code, signal });
      // Clear the cached upstream as well: otherwise a later non-forced connect
      // would reuse a hostInfo whose service is already gone.
      this.hostInfo = null;
      this.ownsHost = false;
      if (this.record) {
        this.registry.touch(this.record.instanceId, { state: "exited", exitCode: code, exitSignal: signal ?? null });
      }
      this.patch({ dshChatConnected: false, dshChatLastError: `DSH 实例已退出（${signal || code}）` });
      this.postState({
        status: "error",
        label: "DSH 实例已退出",
        detail: "点击重新连接会启动新的受管实例。",
        error: `exit ${signal || code}`,
      });
    });
  }

  /**
   * Absolute path of the deployed companion overlay for one instance.
   *
   * Missing or version-mismatched companions fail closed: the Chat still works,
   * but theme sync is not claimed.
   *
   * @param {string} [instanceId]
   * @returns {string | null}
   */
  companionPatchPath(instanceId) {
    const id = instanceId ?? (this.instance ? this.instance.instanceId : null);
    if (!id) return null;
    const file = path.join(this.instanceDirectory(id), "companion", "cordis.patch.yml");
    if (!fs.existsSync(file)) return null;
    const deployed = readJson(path.join(this.instanceDirectory(id), "companion", "package.json"));
    if (!deployed || deployed.version !== this.version()) return null;
    return file;
  }

  // -------------------------------------------------------------- connect

  /**
   * Restore or start this window's owned DSH instance, start the adapter, and
   * point the frame at it.
   *
   * @param {{ reason?: string, force?: boolean }} [options]
   */
  async connect(options = {}) {
    if (this.connecting) return this.connecting;
    this.connecting = this.#connect(options).finally(() => {
      this.connecting = null;
    });
    return this.connecting;
  }

  async #connect({ reason = "manual", force = false } = {}) {
    // Serialize with activation adoption. Without this, the view's connect and the
    // activation adoption could verify/authenticate the same record concurrently;
    // a transient second failure could then race a successful adoption.
    if (this.activationAdoption) {
      try {
        await this.activationAdoption;
      } catch {
        // adoptOnActivation already logged the reason; its result is inspected
        // below through this.record/this.hostInfo.
      }
      this.activationAdoption = null;
    }
    const started = Date.now();
    this.lastError = null;
    this.postState({ status: "connecting", label: "正在连接本机 DSH…" });
    this.log("dshChat.connect.started", { reason, force });

    const configuration = vscode.workspace.getConfiguration("skillStudio.dshChat");

    if (!force && this.adapter && this.hostInfo) {
      const healthy = await this.adapter.health();
      if (healthy.ok) {
        this.log("dshChat.connect.reused", { upstream: this.hostInfo.authority, instanceId: this.record?.instanceId ?? null });
        this.patch({ dshChatConnected: true, dshChatUpstream: this.hostInfo.authority, dshChatLastError: null });
        this.postState({
          status: "connected",
          url: this.adapter.baseUrl,
          label: `DSH 已连接（${this.hostInfo.authority}）`,
          ownsHost: this.ownsHost,
          themeSync: this.themeSyncStatus(),
        });
        return { reused: true, baseUrl: this.adapter.baseUrl, upstream: this.hostInfo.authority };
      }
      // The cached upstream is unhealthy (or gone). Do not carry it into the
      // restore/reuse decision below: a restored instance has no ChildProcess
      // handle, so an exit may not have cleared it. Re-verify from the record.
      this.hostInfo = null;
    }

    this.disposeAdapter();

    // Reuse the verified host activation already adopted instead of verifying and
    // redeeming the same launch token a second time.
    // Only reuse the host activation adopted for a non-forced connect. A forced
    // reconnect/restart must re-verify: the service may have exited since (and a
    // restored instance has no ChildProcess handle to observe that).
    let hostInfo = !force && this.record && this.hostInfo ? this.hostInfo : null;
    // Always attempt to restore before starting anything new: restore covers the
    // Chat-reopen and extension-host-reload paths, and it re-verifies ownership
    // before adopting. `force` only bypasses the in-memory reuse shortcut above
    // (used by reconnect/restart so the adapter is rebuilt), it does NOT skip
    // restore — otherwise a manual reconnect/restart would duplicate the
    // verified instance the extension already owns.
    if (!hostInfo) {
      try {
        hostInfo = await this.restoreOwnedHost();
      } catch (error) {
        // Any throw from restore happens after a record was selected. It may mean an
        // unverifiable instance, or a post-verification failure (registry write,
        // companion compatibility, shell render). In both cases the safe decision is
        // the same: do not start a second host. Falling through to `startOwnHost`
        // here was the duplicate-instance path.
        const message = String(error && error.message ? error.message : error);
        this.log("dshChat.connect.restore-failed", { error: message, code: error && error.code ? error.code : null });
        this.patch({ dshChatConnected: false, dshChatLastError: message });
        this.fail("无法确认已有 DSH 实例", "为避免重复实例，扩展拒绝启动第二个 DSH。请检查输出面板中的实例记录。", message);
        return { error: message };
      }
    }

    if (!hostInfo) {
      // Only after restore has been attempted (and did not report an unverifiable
      // live instance) may the janitor touch stale records: reaping before restore
      // could kill the very instance the reloaded extension host is about to adopt.
      await this.reapStaleInstances();
      this.postState({ status: "connecting", label: "正在启动本机 DSH…", detail: "为这个 VS Code 窗口启动独立 DSH 实例。" });
      this.log("dshChat.connect.start-managed", {});
      try {
        hostInfo = await this.startOwnHost({ configuration });
        this.ownsHost = true;
      } catch (error) {
        const message = error && error.message ? error.message : String(error);
        this.log("dshChat.connect.autostart-failed", { error: message });
        this.patch({ dshChatConnected: false, dshChatUpstream: null, dshChatOwnsHost: false });
        this.fail(
          "无法启动本机 DSH",
          "检查 DSH 是否已安装，或查看输出面板中的 SKILL Studio 日志。",
          message,
        );
        return { error: message };
      }
    }

    this.hostInfo = hostInfo;

    try {
      // Keep the adapter origin stable across reconnects/extension-host restarts.
      // DSH stores its current session in `localStorage`, which is partitioned by
      // origin. A random adapter port per reconnect changes the origin, and the
      // DSH UI then has no "current session" and creates a new one even though the
      // session is still on disk and the service is the same. Persisting the port
      // in the instance record keeps the origin (and therefore the session pointer)
      // stable; an explicit `skillStudio.dshChat.adapterPort` still wins.
      const configuredValue = Number(configuration.get("adapterPort"));
      // The contributed default is 0 ("pick a free port"). Treat 0/absent as
      // "use the instance's remembered port": otherwise the default would always
      // override the memory and every reconnect would change the origin.
      const configuredAdapterPort = Number.isInteger(configuredValue) && configuredValue > 0
        ? configuredValue
        : undefined;
      const rememberedAdapterPort = this.record && Number.isInteger(this.record.adapterPort)
        ? this.record.adapterPort
        : undefined;
      this.adapter = await this.host.startAdapter({
        host: hostInfo,
        token: createAdapterToken(),
        preferredPort: configuredAdapterPort ?? rememberedAdapterPort,
        log: this.log,
      });
      if (this.record && this.adapter) {
        this.record = this.registry.touch(this.record.instanceId, { adapterPort: this.adapter.port }) ?? this.record;
      }
    } catch (error) {
      const message = error && error.message ? error.message : String(error);
      this.log("dshChat.adapter.failed", { error: message });
      this.patch({ dshChatConnected: false, dshChatUpstream: hostInfo.authority });
      this.fail("无法启动 DSH 连接桥", "扩展无法在本机回环地址上启动适配层。", message);
      return { error: message };
    }

    const health = await this.adapter.health();
    if (!health.ok) {
      this.log("dshChat.connect.unhealthy", { error: health.error });
      this.patch({ dshChatConnected: false, dshChatUpstream: hostInfo.authority });
      this.fail("DSH 未就绪", "已启动受管 DSH，但其 Web UI 没有正常响应。", health.error || `HTTP ${health.status}`);
      return { error: health.error || `HTTP ${health.status}` };
    }

    const elapsedMs = Date.now() - started;
    this.log("dshChat.connect.ok", {
      upstream: hostInfo.authority,
      instanceId: this.record ? this.record.instanceId : null,
      adapterPort: this.adapter.port,
      elapsedMs,
      ownsHost: this.ownsHost,
    });
    this.patch({
      dshChatConnected: true,
      dshChatUpstream: hostInfo.authority,
      dshChatSource: "managed",
      dshChatAdapterPort: this.adapter.port,
      dshChatOwnsHost: this.ownsHost,
      dshChatAutoStarted: this.ownsHost,
      dshChatLastError: null,
      dshChatConnectMs: elapsedMs,
      dshChatThemeBridge: this.companionPatchPath() !== null,
      themeCompatibility: this.compat,
    });
    this.postState({
      status: "connected",
      url: this.adapter.baseUrl,
      label: `已启动并连接本机 DSH（${hostInfo.authority}）`,
      ownsHost: this.ownsHost,
      themeSync: this.themeSyncStatus(),
    });
    return { baseUrl: this.adapter.baseUrl, upstream: hostInfo.authority, ownsHost: this.ownsHost };
  }

  /** Stop the DSH host this extension started, if any. */
  async stopOwnHost() {
    this.stopping = true;
    try {
    const liveChildStop = await this.launchedHost.stop();
    // The ChildProcess handle is the launcher wrapper, so stopping it is not proof
    // that the service is gone (and a restored instance has no handle at all).
    // Always re-verify through the record: `stopRecord` resolves the listening
    // owner and either kills a proven service or cleans up a proven-gone one.
    const wasLiveChild = liveChildStop.stopped === true;
    let result = liveChildStop;
    let stop = null;
    if (this.record) {
      stop = await this.stopRecord(this.record, "stop-command", { intent: "command" });
      result = {
        stopped: stop.killed || stop.cleaned,
        reason: stop.action === "kill" ? "stopped-verified" : stop.action === "cleanup" ? "process-gone" : "identity-unverified",
        status: stop.status,
        cleaned: stop.cleaned,
      };
    }
    this.stopHeartbeat();
    this.log("dshChat.host.stop", result);
    if (this.record) {
      // Drop the identity record + launch secret only once the process is proven
      // gone. A verified kill whose exit was not confirmed (cleaned === false) and
      // an unknown/leave decision keep the record: removing it would orphan a
      // still-running process with no identity left to re-verify or stop.
      if (recordSafeToForget({ liveChild: wasLiveChild && !stop, stop })) {
        this.registry.remove(this.record.instanceId);
        await this.forgetLaunchUrl(this.record.instanceId);
      } else {
        this.log("dshChat.instance.stop.unproven", {
          instanceId: this.record.instanceId,
          pid: this.record.pid,
          action: stop ? stop.action : null,
          status: stop ? stop.status : null,
          cleaned: stop ? stop.cleaned : null,
        });
      }
      this.record = null;
    }
    this.patch({ dshChatHostPid: null, dshInstanceId: null });
    this.hostInfo = null;
    this.ownsHost = false;
    return result;
    } finally {
      this.stopping = false;
    }
  }

  /** Restart the DSH host this extension manages. */
  async restartOwnHost() {
    await this.stopOwnHost();
    this.disposeAdapter();
    this.hostInfo = null;
    this.instance = null;
    return this.connect({ reason: "restart", force: true });
  }

  // ------------------------------------------------------------ diagnostics

  /** URL a normal browser can open for the same DSH host. */
  browserUrl() {
    if (this.launchedHost.launch) return this.launchedHost.launch.url;
    if (!this.hostInfo) return null;
    return `http://${this.hostInfo.authority}/`;
  }

  /** True when a DSH host is connected through this view. */
  isConnected() {
    return Boolean(this.adapter) && Boolean(this.hostInfo);
  }

  /** Base URL of the adapter, or null when not connected. */
  baseUrl() {
    return this.adapter ? this.adapter.baseUrl : null;
  }

  async diagnostics() {
    const health = this.adapter ? await this.adapter.health() : { ok: false, status: 0, error: "adapter not started" };
    return {
      viewId: VIEW_ID,
      viewResolved: Boolean(this.webview),
      connected: Boolean(this.adapter) && health.ok,
      upstream: this.hostInfo ? this.hostInfo.authority : null,
      adapterOrigin: this.adapter ? this.adapter.origin : null,
      adapterPort: this.adapter ? this.adapter.port : null,
      adapterTraffic: this.adapter ? this.adapter.stats() : null,
      host: this.launchedHost.snapshot(),
      instance: this.record
        ? {
            instanceId: this.record.instanceId,
            owner: this.record.owner,
            pid: this.record.pid,
            processCreationTime: this.record.processCreationTime,
            executablePath: this.record.executablePath,
            serviceCommandLine: this.record.serviceCommandLine ?? null,
            service: this.record.service ?? null,
            launcherPid: this.record.launcherPid ?? null,
            launcherCreationTime: this.record.launcherCreationTime ?? null,
            launcherExecutablePath: this.record.launcherExecutablePath ?? null,
            instanceDirectory: this.record.instanceDirectory ?? null,
            launcher: this.record.launcher,
            commandFingerprint: this.record.commandFingerprint,
            port: this.record.port,
            authority: this.record.authority,
            workspaceKey: this.record.workspaceKey,
            windowId: this.record.windowId,
            startedAt: this.record.startedAt,
            heartbeatAt: this.record.heartbeatAt,
            state: this.record.state,
            cleanupReason: this.record.cleanupReason ?? null,
            cleanupAt: this.record.cleanupAt ?? null,
            lastStopAttempt: this.record.lastStopAttempt ?? null,
            dshHome: this.record.dshHome,
            profile: this.record.profile,
            dshVersion: this.record.dshVersion,
            extensionVersion: this.record.extensionVersion,
          }
        : null,
      registry: this.registry.list().map((record) => ({
        instanceId: record.instanceId,
        schema: record.schema ?? null,
        state: record.state,
        pid: record.pid,
        workspaceKey: record.workspaceKey,
        windowId: record.windowId,
        heartbeatAt: record.heartbeatAt,
        cleanupReason: record.cleanupReason ?? null,
        lastStopAttempt: record.lastStopAttempt ?? null,
      })),
      ownsHost: this.ownsHost,
      themeSync: {
        enabled: this.themeSyncEnabled(),
        active: this.themeSyncActive(),
        reason: this.themeSyncStatus().reason,
        followFontSize: this.followFontSize(),
        channel: this.themeState.strategy,
        applied: this.themeState.applied,
        revision: this.themeState.revision,
        dark: this.themeState.dark ?? null,
        tokens: this.themeState.tokens ?? null,
        // The companion reports the full shape (dropped/refused/ok/clearError/
        // typography); diagnostics must expose it instead of hiding failures.
        dropped: this.themeState.dropped ?? 0,
        refused: this.themeState.refused ?? null,
        ok: this.themeState.ok ?? null,
        error: this.themeState.error ?? null,
        clearError: this.themeState.clearError ?? null,
        typography: this.themeState.typography ?? null,
        // The companion reports whether the nonce was actually configured and
        // which supported channel delivered it; the report must not imply a
        // nonce check that never ran.
        nonceConfigured: this.themeState.nonceConfigured ?? null,
        nonceSource: this.themeState.nonceSource ?? null,
        // High-contrast fallback / suppressed-extra diagnostics the shell measured.
        // A non-empty fallback list means the host high-contrast theme omitted
        // probe ids: the values are a safe degradation, not a contrast-verified
        // result, and the report says so instead of hiding it.
        highContrastFallback: this.themeFallbackDiagnostics,
        bridgeDeployed: this.companionPatchPath() !== null,
        bridgeState: this.themeState,
        compatibility: this.compat,
        schemaVersion: THEME_PAYLOAD_SCHEMA,
        payload: this.lastPayload
          ? {
              dark: this.lastPayload.dark,
              scheme: this.lastPayload.scheme,
              themeKind: this.lastPayload.themeKind,
              tokens: Object.keys(this.lastPayload.tokens ?? {}).length,
            }
          : null,
      },
      health,
      lastError: this.lastError,
      version: this.version(),
      vscodeVersion: vscode.version,
      platform: `${process.platform}-${process.arch}`,
      hostName: os.hostname(),
    };
  }

  disposeAdapter() {
    if (!this.adapter) return;
    try {
      this.adapter.dispose();
    } catch {
      // disposal is best effort
    }
    this.adapter = null;
  }

  async restart() {
    this.disposeAdapter();
    this.hostInfo = null;
    return this.connect({ reason: "manual", force: true });
  }

  /**
   * Extension shutdown.
   *
   * Never stops the instance directly: VS Code cannot distinguish "window closed"
   * from "extension host reloaded", and stopping here would break the reload
   * adoption the requirement asks for. The record is marked dormant instead, and
   * a detached reaper (or the next activation's janitor) stops it only when the
   * window really is gone. `stopOnExit: false` leaves the instance running and
   * forgets the record so it is never touched again.
   */
  async dispose() {
    this.clearWatchdog();
    this.disposeListeners();
    this.stopHeartbeat();
    this.disposeAdapter();
    const stopOnExit = vscode.workspace.getConfiguration("skillStudio.dshChat").get("stopOnExit", true) !== false;
    // Fast path: an instance this host already owns is marked dormant and gets its
    // reaper before awaiting anything. Extension shutdown is not awaited by VS Code
    // (core.js subscripts `void chat.dispose()`), so awaiting slow in-flight work
    // first could let the host be torn down with the record still `running` and no
    // reaper at all.
    await this.#disposeRecord(stopOnExit);
    // Bounded wait for an in-flight adoption/connect; it may still persist `running`.
    await promiseWithTimeout(this.activationAdoption, 5000);
    this.activationAdoption = null;
    await promiseWithTimeout(this.connecting, 5000);
    this.connecting = null;
    // If the in-flight operation committed a record after the fast path, retire it now.
    await this.#disposeRecord(stopOnExit);
    this.webview = null;
    this.webviewView = null;
  }

  /**
   * Mark the currently owned record dormant and spawn its detached reaper (or leave
   * it running when `stopOnExit` is false). Safe to call twice: the second call only
   * acts when an in-flight adoption committed a record after the first.
   */
  async #disposeRecord(stopOnExit) {
    if (!this.record) return false;
    const instanceId = this.record.instanceId;
    const record = this.record;
    // Marking dormant under the cross-process claim keeps a concurrently waiting
    // reaper from deciding on a half-written transition. The claim is best effort
    // here (shutdown must not block for long); even without it the reaper's
    // post-claim fresh read + heartbeat-age check still prevents a kill of a live host.
    const acquired = await this.acquireInstanceClaim(instanceId, { waitMs: JANITOR_CLAIM_WAIT_MS });
    try {
      this.registry.touch(instanceId, { state: INSTANCE_STATE.DORMANT });
      if (!acquired.ok) {
        this.log("dshChat.instance.dormant.claim-blocked", { instanceId, reason: acquired.reason });
      }
    } finally {
      if (acquired.ok) await this.releaseInstanceClaim(instanceId, acquired.claim);
    }
    if (stopOnExit) this.spawnReaper(record);
    else {
      this.registry.remove(instanceId);
      await this.forgetLaunchUrl(instanceId);
      this.log("dshChat.instance.left-running", { instanceId, pid: record.pid });
    }
    this.record = null;
    return true;
  }

  /**
   * Spawn a detached reaper that stops this instance after a grace period unless
   * a reloaded extension host adopts it first.
   *
   * This is what makes a real window close clean up its own DSH while a reload
   * keeps it: adoption rewrites the record's state and heartbeat, and the reaper
   * refuses to kill a record that changed or whose identity no longer matches.
   *
   * The grace (`REAPER_GRACE_SECONDS`, 120 s) must tolerate a slow VS Code
   * extension-host reload: the new host has to start, restore the Chat view and
   * adopt the record before the reaper may act. A 20 s grace lost the instance (and
   * the DSH session) when a concurrent-load reload took ~55 s. The trade-off is
   * that a real window close is cleaned up after up to ~2 minutes instead of 20 s;
   * adoption inside the grace window still cancels the reaper immediately.
   */
  spawnReaper(record) {
    try {
      const script = this.extensionResourcePath("reap-instance.ps1");
      if (!fs.existsSync(script)) return;
      this.registry.ensure();
      // Detached reapers log next to the record so a real window-close shutdown can
      // be audited (the process itself has no console). The file is never consulted
      // for a decision.
      const reaperLog = path.join(this.registry.directory, `${record.instanceId}.reaper.log`);
      const { spawn } = require("node:child_process");
      const child = spawn(
        "powershell.exe",
        [
          "-NoProfile",
          "-NonInteractive",
          "-ExecutionPolicy",
          "Bypass",
          "-File",
          script,
          "-RecordFile",
          this.registry.fileFor(record.instanceId),
          "-WaitSeconds",
          String(REAPER_GRACE_SECONDS),
          "-ClaimWaitSeconds",
          String(REAPER_CLAIM_WAIT_SECONDS),
          "-LogFile",
          reaperLog,
        ],
        { detached: true, stdio: "ignore", windowsHide: true },
      );
      child.unref();
      this.log("dshChat.instance.reaper-spawned", {
        instanceId: record.instanceId,
        pid: child.pid ?? null,
        graceSeconds: REAPER_GRACE_SECONDS,
        claimWaitSeconds: REAPER_CLAIM_WAIT_SECONDS,
        reaperLog,
      });
    } catch (error) {
      this.log("dshChat.instance.reaper-failed", { error: String(error && error.message ? error.message : error) });
    }
  }
}

module.exports = { DshChatView, VIEW_ID, createAdapterToken, THEME_PAYLOAD_SCHEMA };
