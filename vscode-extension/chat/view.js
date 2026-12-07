"use strict";

/**
 * DSH Chat view controller (Node extension host only).
 *
 * Owns the Webview lifecycle, the DSH host (discover → autostart → connect), the
 * loopback adapter and the theme sync. Everything inside the frame is the real
 * DSH Web UI served by the local DSH host — session list, streaming replies,
 * tool calls, approval cards and model selection — so this module never
 * re-implements chat behaviour. It contributes the frame, the connecting/error
 * states, process management, the appearance bridge and the connection commands.
 *
 * Connection order is fixed by the product requirement:
 *
 *   1. A host the user already runs (DSH Desktop, a terminal `dsh web`) is reused.
 *   2. Only when nothing answers does the extension start its own, and only that
 *      child is ever stopped.
 *   3. The launch URL's `?token=` mints the DSH session cookie, so the signing
 *      secret is not read when the extension owns the host.
 */

const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const vscode = require("vscode");

const { createNonce } = require("../diagnostics.js");
const { MESSAGE, renderShell } = require("./shell.js");
const { DshHostProcess, buildDshWebArgs, findLauncher, isOwnedInstance } = require("./launcher.js");
const { renderThemeAgentTag } = require("../theme/agent.js");
const themeSync = require("../theme/sync.js");

const VIEW_ID = "skillStudio.dshChat";
const RENDER_TIMEOUT_MS = 20000;
/** How long a connect attempt waits for an autostarted host to boot. */
const AUTOSTART_BOOT_TIMEOUT_MS = 60000;

function createAdapterToken() {
  return crypto.randomBytes(12).toString("hex");
}

/**
 * Owns one DSH Chat Webview: adapter lifecycle, DSH process lifecycle, theme
 * sync, connection state, and the commands that drive them.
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
    this.launchedHost = new DshHostProcess({ log });
    this.themeState = { strategy: "pending", applied: 0, dark: null };
    this.themeListeners = [];
    this.lastPayload = null;
    this.ownsHost = false;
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
    // shell stamps every frame message with it and the agent rejects anything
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

  /** Whether the user wants the DSH frame to follow VS Code. */
  themeSyncEnabled() {
    return vscode.workspace.getConfiguration("skillStudio.themeSync").get("enabled", true) !== false;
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
   * Recompute the appearance payload.
   *
   * Colors are probed from the Webview document because `ColorTheme` exposes only
   * `kind`; the settings are read here because only the extension host can.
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
        // The shell observes the repaint and re-applies on its own.
      }),
    );
    this.themeListeners.push(
      vscode.workspace.onDidChangeConfiguration((event) => {
        const relevant =
          event.affectsConfiguration("editor.fontFamily") ||
          event.affectsConfiguration("editor.fontSize") ||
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
   * Re-render the shell so a changed editor font reaches the frame.
   *
   * The shell reads the UI font from its own rendered document, but the editor
   * font is a VS Code setting it cannot see, so that value is baked into the shell
   * script at render time. Re-assigning `webview.html` with the current setting is
   * therefore what makes a live `editor.fontSize` change take effect; the DSH
   * session survives because the frame reloads at the same adapter origin (its
   * session id lives in that origin's local storage).
   */
  async reapplyShellForSettings(reason) {
    if (!this.webview) return { reloaded: false, reason: "no-view" };
    if (!this.themeSyncEnabled()) return { reloaded: false, reason: "disabled" };
    const html = this.renderShellHtml();
    if (html === this.lastShellHtml) return { reloaded: false, reason: "unchanged" };
    this.lastShellHtml = html;
    this.webview.html = html;
    this.log("themeSync.shell.rerendered", { reason });
    return { reloaded: true, reason };
  }

  /** Render the shell HTML for the current settings. */
  renderShellHtml() {
    const editorConfig = vscode.workspace.getConfiguration("editor");
    return renderShell({
      nonce: createNonce(),
      cspSource: this.webview ? this.webview.cspSource : "",
      version: this.version(),
      themeSyncEnabled: this.themeSyncEnabled(),
      agentNonce: this.agentNonce ?? "",
      editorFontFamily: String(editorConfig.get("fontFamily") ?? ""),
      editorFontSizePx: Number(editorConfig.get("fontSize") ?? 14),
    });
  }

  /**
   * Push the appearance for the current payload.
   *
   * The shell applies the theme on its own (it is the only place that can read the
   * resolved colors and reach the frame), so this method's job is different: it
   * records the state for diagnostics and, when the *settings* it embedded changed
   * (the editor font), re-renders the shell so the new values are in scope.
   */
  pushTheme(measured = {}) {
    if (!this.webview) return;
    if (!this.themeSyncEnabled()) {
      this.patch({ themeSyncEnabled: false });
      return;
    }
    const payload = this.buildPayload(measured);
    this.lastPayload = payload;
    this.patch({
      themeDark: payload.dark,
      themeScheme: payload.scheme,
      themeSyncEnabled: true,
      themeTokens: Object.keys(payload.tokens).length,
    });
    // Tell the shell to re-apply now (it re-reads its own document), and hand it
    // the current editor font because that value is not measurable from the page.
    this.postMessage({
      type: MESSAGE.THEME,
      enabled: true,
      bridgeLoaded: this.companionPatchPath() !== null && this.ownsHost,
      editorFontFamily: String(vscode.workspace.getConfiguration("editor").get("fontFamily") ?? ""),
      editorFontSizePx: Number(vscode.workspace.getConfiguration("editor").get("fontSize") ?? 14),
    });
  }

  /** The theme channel state the UI and diagnostics report. */
  themeSyncStatus() {
    return {
      enabled: this.themeSyncEnabled(),
      bridgeLoaded: this.companionPatchPath() !== null && this.ownsHost,
      ownsHost: this.ownsHost,
      hostMode: this.hostMode ?? "auto",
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
        this.pushTheme({
          colors: message.colors ?? {},
          fontFamily: message.fontFamily ?? "",
          fontSizePx: message.fontSizePx ?? null,
        });
        return;
      case MESSAGE.THEME_APPLIED:
        // The shell applies the appearance itself (it is the only place that can
        // read the resolved colors and reach the frame); this is its report.
        this.themeState = {
          strategy: "shell",
          applied: message.state ? message.state.tokens : 0,
          dark: message.state ? message.state.dark : null,
          reason: message.state ? message.state.reason : null,
          error: null,
        };
        this.log("themeSync.shell.applied", {
          dark: this.themeState.dark,
          tokens: this.themeState.applied,
          reason: this.themeState.reason,
        });
        this.patch({
          themeStrategy: "shell",
          themeApplied: this.themeState.applied,
          themeFrameDark: this.themeState.dark,
          themeFrameError: null,
        });
        return;
      case MESSAGE.THEME_STATE:
        // A frame channel (official bridge or shipped agent) reported what it
        // applied, which is stronger evidence than the shell's own send.
        this.themeState = {
          strategy: message.strategy ?? "unknown",
          applied: message.applied ?? 0,
          dark: message.dark ?? null,
          error: message.error ?? null,
        };
        this.log("themeSync.frame.state", this.themeState);
        this.patch({
          themeStrategy: this.themeState.strategy,
          themeApplied: this.themeState.applied,
          themeFrameDark: this.themeState.dark,
          themeFrameError: this.themeState.error,
        });
        return;
      case MESSAGE.FRAME_LOADED:
        this.log("dshChat.frame.loaded", {});
        this.patch({ dshChatFrameLoaded: true, dshChatLastError: null });
        // The frame just reloaded: its injected shell lost the previous payload.
        this.pushTheme();
        return;
      case MESSAGE.FRAME_ERROR:
        this.log("dshChat.frame.error", { message: message.message ?? null });
        this.patch({ dshChatLastError: message.message ?? "Unknown webview error" });
        return;
      case MESSAGE.RETRY:
        await vscode.commands.executeCommand("skillStudio.reconnectDshChat");
        return;
      case MESSAGE.OPEN_BROWSER:
        await vscode.commands.executeCommand("skillStudio.openDshChatInBrowser");
        return;
      case MESSAGE.DIAGNOSTICS:
        await vscode.commands.executeCommand("skillStudio.showDshChatDiagnostics");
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

  // -------------------------------------------------------------- connect

  /**
   * Discover or start a DSH host, start the adapter, and point the frame at it.
   *
   * @param {{ reason?: string, force?: boolean, allowAutoStart?: boolean }} [options]
   */
  async connect(options = {}) {
    if (this.connecting) return this.connecting;
    this.connecting = this.#connect(options).finally(() => {
      this.connecting = null;
    });
    return this.connecting;
  }

  async #connect({ reason = "manual", force = false, allowAutoStart = true } = {}) {
    const started = Date.now();
    this.lastError = null;
    this.postState({ status: "connecting", label: "正在连接本机 DSH…" });
    this.log("dshChat.connect.started", { reason, force });

    const configuration = vscode.workspace.getConfiguration("skillStudio.dshChat");
    const serverUrl = String(configuration.get("serverUrl") ?? "").trim();
    const preferredPort = Number(configuration.get("adapterPort") ?? 0);
    const autoStart = configuration.get("autoStart", true) !== false;
    const hostMode = String(configuration.get("hostMode") ?? "auto") === "managed" ? "managed" : "auto";
    this.hostMode = hostMode;

    if (this.adapter && this.hostInfo && !force && (this.hostInfo.pendingUrl ?? "") === serverUrl) {
      const healthy = await this.adapter.health();
      if (healthy.ok) {
        this.log("dshChat.connect.reused", { upstream: this.hostInfo.authority });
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
    }

    this.disposeAdapter();

    let hostInfo = null;
    let discoveryError = null;
    // In `managed` mode a host you already run is deliberately not adopted: the
    // official theme bridge can only be loaded into a host this extension starts,
    // and adopting another process would mean either no theme sync or killing a
    // process the user owns. `auto` keeps the documented "reuse first" order.
    if (hostMode === "auto") {
      try {
        hostInfo = await this.host.discoverDshHost({ serverUrl, preferredPort });
      } catch (error) {
        discoveryError = error && error.message ? error.message : String(error);
        this.log("dshChat.connect.discovery-failed", { error: discoveryError });
      }
    } else {
      this.log("dshChat.connect.managed-mode", { skippedDiscovery: true });
    }

    if (!hostInfo && !serverUrl && autoStart && allowAutoStart) {
      // Nothing is running. Start our own host and use the launch URL it prints.
      this.postState({ status: "connecting", label: "正在启动本机 DSH…", detail: "未找到正在运行的 DSH，扩展正在启动一个。" });
      this.log("dshChat.connect.autostart", {});
      try {
        hostInfo = await this.startOwnHost({ configuration });
        this.ownsHost = true;
      } catch (error) {
        const message = error && error.message ? error.message : String(error);
        this.log("dshChat.connect.autostart-failed", { error: message });
        this.patch({ dshChatConnected: false, dshChatUpstream: null, dshChatOwnsHost: false });
        this.fail("无法启动本机 DSH", "检查 DSH 是否已安装，或在设置中指定 skillStudio.dshChat.autoStartCommand。", message);
        return { error: message };
      }
    }

    if (!hostInfo) {
      if (discoveryError) {
        this.log("dshChat.connect.failed", { error: discoveryError });
        this.patch({ dshChatConnected: false, dshChatUpstream: null });
        this.fail(
          "无法认证本机 DSH",
          serverUrl ? `无法用 ${serverUrl} 登录。请确认这是 dsh web 刚打印的地址。` : "读取 DSH 会话凭据失败。",
          discoveryError,
        );
        return { error: discoveryError };
      }
      this.log("dshChat.connect.not-found", {});
      this.patch({ dshChatConnected: false, dshChatUpstream: null });
      this.fail(
        "未找到本机 DSH",
        autoStart
          ? "扩展尝试自动启动 DSH 但未成功。请查看输出面板，或手动运行 dsh web。"
          : "自动启动已关闭。启动 DSH Desktop 或运行 dsh web，然后点击重新连接。",
        "No loopback DSH Web host answered with the DSH authentication fingerprint.",
      );
      return { error: "not-found" };
    }

    hostInfo.pendingUrl = serverUrl;
    this.hostInfo = hostInfo;

    try {
      this.adapter = await this.host.startAdapter({
        host: hostInfo,
        token: createAdapterToken(),
        preferredPort: Number.isInteger(preferredPort) && preferredPort > 0 ? preferredPort : undefined,
        frameAppearance: this.frameAppearance(),
        frameAgentTag: this.themeSyncEnabled() ? this.frameAgentTag() : null,
        log: this.log,
      });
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
      this.fail("DSH 未就绪", "已找到 DSH，但其 Web UI 没有正常响应。", health.error || `HTTP ${health.status}`);
      return { error: health.error || `HTTP ${health.status}` };
    }

    const elapsedMs = Date.now() - started;
    this.log("dshChat.connect.ok", {
      upstream: hostInfo.authority,
      source: hostInfo.source,
      adapterPort: this.adapter.port,
      elapsedMs,
      ownsHost: this.ownsHost,
    });
    this.patch({
      dshChatConnected: true,
      dshChatUpstream: hostInfo.authority,
      dshChatSource: hostInfo.source ?? "discovered",
      dshChatAdapterPort: this.adapter.port,
      dshChatOwnsHost: this.ownsHost,
      dshChatAutoStarted: this.ownsHost,
      dshChatLastError: null,
      dshChatConnectMs: elapsedMs,
    });
    this.postState({
      status: "connected",
      url: this.adapter.baseUrl,
      label: this.ownsHost
        ? `已启动并连接本机 DSH（${hostInfo.authority}）`
        : `DSH 已连接（${hostInfo.authority}）`,
      ownsHost: this.ownsHost,
      themeSync: this.themeSyncStatus(),
    });
    return { baseUrl: this.adapter.baseUrl, upstream: hostInfo.authority, ownsHost: this.ownsHost };
  }

  /**
   * Start the DSH Web host this extension manages.
   *
   * @param {{ configuration: import("vscode").WorkspaceConfiguration }} options
   */
  async startOwnHost({ configuration }) {
    if (this.launchedHost.running) {
      // A host we already started is reused rather than duplicated.
      const port = this.launchedHost.launch ? this.launchedHost.launch.port : null;
      if (port !== null) {
        return this.host.authenticateWithLaunchUrl(this.launchedHost.launch.url);
      }
    }
    const overrideCommand = String(configuration.get("autoStartCommand") ?? "").trim();
    const configuredArgs = configuration.get("autoStartArgs");
    const timeoutMs = Number(configuration.get("autoStartTimeoutMs") ?? 0) || AUTOSTART_BOOT_TIMEOUT_MS;
    const launcher = overrideCommand !== ""
      ? { command: overrideCommand, args: [], label: "configured" }
      : findLauncher({ platform: process.platform, env: process.env });

    // A user-supplied argument list is passed through untouched so a custom
    // launcher keeps working; otherwise the extension builds the documented
    // `dsh --profile web --patch …` form itself, which is what loads the theme
    // bridge companion into the DSH client graph.
    const args = Array.isArray(configuredArgs) && configuredArgs.length > 0
      ? configuredArgs.map(String)
      : buildDshWebArgs({ patchPath: this.companionPatchPath() });

    const launched = await this.launchedHost.start({ launcher, args, timeoutMs });
    this.patch({
      dshChatHostPid: launched.pid,
      dshChatHostLauncher: launched.launcher,
      dshChatHostArgs: args,
      dshChatThemeBridge: this.companionPatchPath() !== null,
    });
    // Redeem the launch URL for the browser-session cookie. This is DSH's own
    // local-client handshake, so no signing secret is read on this path.
    return this.host.authenticateWithLaunchUrl(launched.url);
  }

  /**
   * Absolute path of the shipped cordis overlay that loads the theme bridge.
   *
   * The overlay is a per-process user layer: it is never installed into the DSH
   * profile, so a host the user starts themselves is untouched. When the file is
   * missing (an incomplete VSIX) the extension still starts DSH and the theme
   * sync degrades to the shipped custom-property path rather than failing.
   *
   * @returns {string | null}
   */
  companionPatchPath() {
    try {
      const extensionPath = this.context.extensionPath || (this.context.extension && this.context.extension.extensionPath);
      if (!extensionPath) return null;
      const file = path.join(extensionPath, "dsh-companion", "cordis.patch.yml");
      return fs.existsSync(file) ? file : null;
    } catch {
      return null;
    }
  }

  /** Stop the DSH host this extension started, if any. */
  async stopOwnHost() {
    const result = await this.launchedHost.stop();
    this.log("dshChat.host.stop", result);
    this.patch({ dshChatHostPid: null });
    this.ownsHost = false;
    return result;
  }

  /** Restart the DSH host this extension manages. */
  async restartOwnHost() {
    await this.stopOwnHost();
    this.disposeAdapter();
    this.hostInfo = null;
    return this.connect({ reason: "restart", force: true });
  }


  /** The frame appearance the adapter pre-paints before DSH boots. */
  frameAppearance() {
    if (!this.themeSyncEnabled()) return null;
    const payload = this.buildPayload({});
    return { canvas: payload.colors.canvas, foreground: payload.colors.foreground, dark: payload.dark };
  }

  /** The theme agent tag the adapter injects into the served document. */
  frameAgentTag() {
    // One nonce per adapter start, shared with the shell so the shell can stamp
    // every frame message with it. Without this the injected agent refuses the
    // payload (it exists to stop a stray page from driving the theme).
    if (!this.agentNonce) this.agentNonce = createNonce();
    // The parent origin is deliberately empty here: the shell supplies its real
    // origin with every message, because the CSP source list is a policy string
    // such as `'self' https://*.vscode-cdn.net`, not an origin.
    return renderThemeAgentTag({ nonce: this.agentNonce, parentOrigin: "" });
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
      upstreamSource: this.hostInfo ? this.hostInfo.source ?? "discovered" : null,
      adapterOrigin: this.adapter ? this.adapter.origin : null,
      adapterPort: this.adapter ? this.adapter.port : null,
      adapterTraffic: this.adapter ? this.adapter.stats() : null,
      host: this.launchedHost.snapshot(),
      ownsHost: this.ownsHost,
      hostMode: this.hostMode ?? "auto",
      themeSync: {
        enabled: this.themeSyncEnabled(),
        followFontSize: this.followFontSize(),
        vscodeKind: vscode.window.activeColorTheme.kind,
        // Which channel actually carries the appearance:
        //  - official: the DSH theme service, because this extension started the
        //    host with the bridge overlay;
        //  - custom-properties: the shipped agent inside the DSH document, used
        //    when the user's own host is reused and cannot be injected into.
        channel: this.ownsHost && this.companionPatchPath() !== null ? "official" : "custom-properties",
        frame: this.themeState,
        tokens: this.lastPayload ? Object.keys(this.lastPayload.tokens).length : 0,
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

  async dispose() {
    this.clearWatchdog();
    this.disposeListeners();
    this.disposeAdapter();
    // Only a host this extension started is stopped. A host the user launched is
    // never touched, which is why ownership is tracked separately from "found".
    const stopOnExit = vscode.workspace.getConfiguration("skillStudio.dshChat").get("stopOnExit", true) !== false;
    if (stopOnExit) {
      await this.stopOwnHost();
    } else if (this.launchedHost.running) {
      this.log("dshChat.host.left-running", { pid: this.launchedHost.child?.pid ?? null });
    }
    this.webview = null;
    this.webviewView = null;
  }
}

module.exports = { DshChatView, VIEW_ID, createAdapterToken, isOwnedInstance };
