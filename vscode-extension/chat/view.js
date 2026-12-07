"use strict";

/**
 * DSH Chat view controller (Node extension host only).
 *
 * Owns the Webview lifecycle and the loopback adapter. Everything inside the
 * frame is the real DSH Web UI served by the local DSH host — session list,
 * streaming replies, tool calls, approval cards and model selection — so this
 * module never re-implements chat behaviour. It contributes the frame, the
 * connecting/error states, and the connection commands.
 */

const crypto = require("node:crypto");
const vscode = require("vscode");

const { createNonce } = require("../diagnostics.js");
const { MESSAGE, renderShell } = require("./shell.js");

const VIEW_ID = "skillStudio.dshChat";
const RENDER_TIMEOUT_MS = 20000;

function createAdapterToken() {
  return crypto.randomBytes(12).toString("hex");
}

/**
 * Owns one DSH Chat Webview: adapter lifecycle, connection state, commands.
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
  }

  /** @param {import("vscode").WebviewView} webviewView */
  resolveWebviewView(webviewView) {
    this.webviewView = webviewView;
    this.webview = webviewView.webview;
    this.clearWatchdog();

    this.webview.options = { enableScripts: true };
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
      }),
    );

    this.webview.html = renderShell({
      nonce: createNonce(),
      cspSource: this.webview.cspSource,
      version: this.version(),
    });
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
    this.log("dshChat.view.disposed", { adapterAlive: Boolean(this.adapter) });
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
  }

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
        }
        return;
      case MESSAGE.FRAME_LOADED:
        this.log("dshChat.frame.loaded", {});
        this.patch({ dshChatFrameLoaded: true, dshChatLastError: null });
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

  /** @param {object} payload */
  postState(payload) {
    if (!this.webview) return;
    void this.webview.postMessage({ type: MESSAGE.STATE, ...payload });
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

  /**
   * Discover the DSH host, start the adapter, and point the iframe at it.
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
    const started = Date.now();
    this.lastError = null;
    this.postState({ status: "connecting", label: "正在连接本机 DSH…" });
    this.log("dshChat.connect.started", { reason, force });

    const configuration = vscode.workspace.getConfiguration("skillStudio.dshChat");
    const serverUrl = String(configuration.get("serverUrl") ?? "").trim();
    const preferredPort = Number(configuration.get("adapterPort") ?? 0);

    if (this.adapter && this.hostInfo && !force && (this.hostInfo.pendingUrl ?? "") === serverUrl) {
      const healthy = await this.adapter.health();
      if (healthy.ok) {
        this.log("dshChat.connect.reused", { upstream: this.hostInfo.authority });
        this.patch({ dshChatConnected: true, dshChatUpstream: this.hostInfo.authority, dshChatLastError: null });
        this.postState({
          status: "connected",
          url: this.adapter.baseUrl,
          label: `DSH 已连接（${this.hostInfo.authority}）`,
        });
        return { reused: true, baseUrl: this.adapter.baseUrl, upstream: this.hostInfo.authority };
      }
    }

    this.disposeAdapter();

    let hostInfo;
    try {
      hostInfo = await this.host.discoverDshHost({ serverUrl, preferredPort });
    } catch (error) {
      const message = error && error.message ? error.message : String(error);
      this.log("dshChat.connect.failed", { error: message });
      this.patch({ dshChatConnected: false, dshChatUpstream: null });
      this.fail(
        "无法认证本机 DSH",
        serverUrl ? `无法用 ${serverUrl} 登录。请确认这是 dsh web 刚打印的地址。` : "读取 DSH 会话凭据失败。",
        message,
      );
      return { error: message };
    }

    if (!hostInfo) {
      this.log("dshChat.connect.not-found", {});
      this.patch({ dshChatConnected: false, dshChatUpstream: null });
      this.fail(
        "未找到本机 DSH",
        "启动 DSH Desktop，或在终端运行 dsh web，然后点击重新连接。",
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
    });
    this.patch({
      dshChatConnected: true,
      dshChatUpstream: hostInfo.authority,
      dshChatSource: hostInfo.source ?? "discovered",
      dshChatAdapterPort: this.adapter.port,
      dshChatLastError: null,
      dshChatConnectMs: elapsedMs,
    });
    this.postState({
      status: "connected",
      url: this.adapter.baseUrl,
      label: `DSH 已连接（${hostInfo.authority}）`,
    });
    return { baseUrl: this.adapter.baseUrl, upstream: hostInfo.authority };
  }

  /** URL a normal browser can open for the same DSH host. */
  browserUrl() {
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
      health,
      lastError: this.lastError,
      version: this.version(),
      vscodeVersion: vscode.version,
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

  dispose() {
    this.clearWatchdog();
    this.disposeListeners();
    this.disposeAdapter();
    this.webview = null;
    this.webviewView = null;
  }
}

module.exports = { DshChatView, VIEW_ID, createAdapterToken };
