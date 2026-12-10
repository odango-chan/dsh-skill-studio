"use strict";

/**
 * Shared activation logic for both extension entries.
 *
 * VS Code Desktop loads the Node entry, which can run the loopback adapter, start
 * a local DSH host, and read the DSH credential document. VS Code for the Web
 * loads the browser entry, which has no Node runtime and therefore cannot do any
 * of that; that entry keeps the SKILL Studio welcome view and reports the
 * limitation instead of pretending to connect.
 *
 * The extension is deliberately **one** extension: the theme assets, the file
 * icons, the chat webview and the commands live in the same manifest. VS Code
 * reads every `contributes` key independently (verified against the built-in
 * `copilot`, `references-view`, `theme-defaults` and `js-debug` manifests), so a
 * single VSIX is the honest packaging — one install entry, one theme asset source.
 */

const vscode = require("vscode");
const {
  computeHostKind,
  createDiagnosticsState,
  createNonce,
  updateDiagnostics,
  getDiagnosticsSnapshot,
  renderErrorHtml,
} = require("./diagnostics.js");
const themeCommands = require("./theme/commands.js");

const WELCOME_VIEW_ID = "skillStudio.welcome";
const ACTIVITY_CONTAINER_COMMAND = "workbench.view.extension.skillStudio";
const DSH_CHAT_VIEW_ID = "skillStudio.dshChat";
const DSH_CHAT_CONTAINER_COMMAND = "workbench.view.extension.skillStudioDshChat";
const RENDER_TIMEOUT_MS = 8000;

// esbuild replaces this per bundle (see entry files) so runtime diagnostics can
// prove *which* entry VS Code actually loaded.
const ENTRY_KIND =
  typeof __SKILL_STUDIO_ENTRY_KIND__ !== "undefined" ? __SKILL_STUDIO_ENTRY_KIND__ : "source";

function detectHostKind() {
  const uiKind = vscode.env.uiKind === vscode.UIKind.Web ? "web" : "desktop";
  const hasNodeRuntime = typeof process !== "undefined" && Boolean(process.versions && process.versions.node);
  return computeHostKind({ uiKind, hasNodeRuntime });
}

function errorMessage(error) {
  return error instanceof Error ? error.stack || error.message : String(error);
}

class SkillStudioViewProvider {
  constructor({ state, log }) {
    this.state = state;
    this.log = log;
    this.webview = null;
    this.viewDisposables = [];
    this.renderWatchdog = null;
    this.expectingRender = false;
  }

  resolveWebviewView(webviewView) {
    this.webview = webviewView.webview;
    this.clearRenderWatchdog();
    this.log("view.resolve.started", {
      viewResolved: true,
      htmlAssigned: false,
      rendered: false,
      lastError: null,
    });

    try {
      this.webview.options = { enableScripts: true };
      this.viewDisposables.push(
        this.webview.onDidReceiveMessage((message) => this.handleMessage(message)),
      );
      this.viewDisposables.push(webviewView.onDidDispose(() => this.handleDispose()));
      this.assignHtml("view.html.assigned");
    } catch (error) {
      this.fail(error);
      return;
    }

    this.startRenderWatchdog();
  }

  handleMessage(message) {
    if (!message || typeof message.type !== "string") return;

    if (message.type === "rendered") {
      if (!this.expectingRender) {
        this.log("view.rendered.ignored", { lastError: this.state.lastError });
        return;
      }
      this.expectingRender = false;
      this.clearRenderWatchdog();
      this.log("view.rendered", { rendered: true, lastError: null });
    } else if (message.type === "render-error") {
      this.expectingRender = false;
      this.fail(new Error(message.message || "Unknown Webview script error"));
    } else if (message.type === "retry") {
      void this.retry();
    }
  }

  handleDispose() {
    this.clearRenderWatchdog();
    this.disposeViewListeners();
    this.webview = null;
    this.expectingRender = false;
    this.log("view.disposed", { viewResolved: false, htmlAssigned: false, rendered: false });
  }

  disposeViewListeners() {
    const disposables = this.viewDisposables;
    this.viewDisposables = [];
    for (const disposable of disposables) {
      try {
        disposable.dispose();
      } catch {
        // Listener disposal must never break the view lifecycle.
      }
    }
  }

  assignHtml(event) {
    this.webview.html = this.render();
    this.expectingRender = true;
    this.log(event, { htmlAssigned: true, rendered: false });
  }

  render() {
    const nonce = createNonce();
    const csp = ["default-src 'none'", "style-src 'unsafe-inline'", `script-src 'nonce-${nonce}'`].join("; ");

    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta http-equiv="Content-Security-Policy" content="${csp}">
  <title>SKILL Studio</title>
  <style>
    body {
      padding: 16px; color: var(--vscode-foreground);
      background: var(--vscode-sideBar-background);
      font-family: var(--vscode-font-family); font-size: var(--vscode-font-size);
    }
    .brand { display: flex; align-items: center; gap: 10px; margin-bottom: 18px; }
    .mark {
      width: 28px; height: 28px; border-radius: 8px; display: grid;
      place-items: center; color: white; background: #0c8e7b; font-weight: 700;
    }
    h2 { margin: 0; font-size: 16px; }
    p { line-height: 1.5; color: var(--vscode-descriptionForeground); }
    .status { margin-top: 18px; padding: 10px; border: 1px solid var(--vscode-panel-border); border-radius: 6px; }
    .dot { display: inline-block; width: 7px; height: 7px; margin-right: 7px; border-radius: 50%; background: #0c8e7b; }
    a { color: var(--vscode-textLink-foreground); }
  </style>
</head>
<body>
  <div class="brand">
    <div class="mark">S</div>
    <div><h2>SKILL Studio</h2><small>VS Code Extension</small></div>
  </div>
  <p>SKILL Studio is open in this VS Code workspace.</p>
  <p><strong>Chat:</strong> the DSH Chat lives in the right Secondary Side Bar. Run <strong>SKILL Studio: Open DSH Chat</strong>
  (default <code>Ctrl+Alt+D</code>) and the extension starts one isolated DSH instance for this window.</p>
  <p><strong>Theme:</strong> this extension contributes the <em>SKILL Studio Light</em> and <em>SKILL Studio Dark</em>
  color themes, the <em>SKILL Studio File Icons</em> icon theme, and matching Markdown preview styles.
  It never changes your current theme on its own — pick them in <em>Preferences: Color Theme</em>.</p>
  <div class="status"><span class="dot"></span><span id="status">Waiting for Webview rendering…</span></div>
  <script nonce="${nonce}">
    const vscode = acquireVsCodeApi();
    window.addEventListener("error", (event) => {
      vscode.postMessage({ type: "render-error", message: event.message || "Webview script error" });
    });
    window.addEventListener("DOMContentLoaded", () => {
      document.getElementById("status").textContent = "Webview rendered successfully.";
      vscode.postMessage({ type: "rendered" });
    });
  </script>
</body>
</html>`;
  }

  startRenderWatchdog() {
    this.clearRenderWatchdog();
    this.renderWatchdog = setTimeout(() => {
      if (!this.webview || this.state.rendered) return;
      this.fail(
        new Error(
          `The Webview page did not report "rendered" within ${RENDER_TIMEOUT_MS} ms. ` +
            "Check the Webview developer tools for a Content-Security-Policy or script error.",
        ),
      );
    }, RENDER_TIMEOUT_MS);
  }

  clearRenderWatchdog() {
    if (this.renderWatchdog) {
      clearTimeout(this.renderWatchdog);
      this.renderWatchdog = null;
    }
  }

  fail(error) {
    this.clearRenderWatchdog();
    this.expectingRender = false;
    const message = errorMessage(error);
    this.log("view.error", { lastError: message, rendered: false });
    if (!this.webview) return;
    try {
      this.webview.html = renderErrorHtml(message, createNonce());
      this.log("view.error-page.assigned", { htmlAssigned: true });
    } catch (fallbackError) {
      this.log("view.error-page.failed", {
        lastError: `${message}\nFallback render failed: ${errorMessage(fallbackError)}`,
      });
    }
  }

  async retry() {
    if (!this.webview) {
      this.log("view.retry.unavailable", {
        lastError: "The Webview has not been resolved yet. Open the SKILL Studio view first.",
      });
      return false;
    }
    this.clearRenderWatchdog();
    this.log("view.retry.started", { htmlAssigned: false, rendered: false, lastError: null });
    try {
      this.assignHtml("view.retry.html-assigned");
      this.startRenderWatchdog();
      return true;
    } catch (error) {
      this.fail(error);
      return false;
    }
  }

  async waitForView(timeoutMs) {
    const deadline = Date.now() + timeoutMs;
    while (!this.webview && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    return Boolean(this.webview);
  }

  dispose() {
    this.clearRenderWatchdog();
    this.disposeViewListeners();
    this.webview = null;
    this.expectingRender = false;
  }
}

/**
 * Register the web-only DSH Chat fallback: the Web entry has no Node runtime, so
 * it cannot hold the adapter, read the DSH credential document, or start a host.
 *
 * @param {import("vscode").ExtensionContext} context
 * @param {(event: string, data?: object) => object} log
 */
function registerWebChatFallback(context, log) {
  const provider = {
    /** @param {import("vscode").WebviewView} webviewView */
    resolveWebviewView(webviewView) {
      webviewView.webview.options = { enableScripts: true };
      const nonce = createNonce();
      const csp = ["default-src 'none'", "style-src 'unsafe-inline'", `script-src 'nonce-${nonce}'`].join("; ");
      webviewView.webview.html = `<!DOCTYPE html>
<html lang="zh-CN"><head><meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<style>
  body { padding: 16px; color: var(--vscode-foreground); background: var(--vscode-sideBar-background);
         font-family: var(--vscode-font-family); font-size: 12px; }
  h3 { font-size: 13px; margin: 0 0 8px; }
  p { line-height: 1.5; color: var(--vscode-descriptionForeground); }
  code { font-family: var(--vscode-editor-font-family); }
</style></head>
<body>
  <h3>DSH Chat 需要 VS Code Desktop</h3>
  <p>这个窗口运行的是 VS Code for the Web，扩展没有 Node 运行时，无法读取 DSH 会话凭据、启动本机连接桥或自动启动 DSH。</p>
  <p>请在本机安装的 VS Code Desktop 中打开同一个 Workspace，然后运行 <code>SKILL Studio: Open DSH Chat</code>。</p>
</body></html>`;
      log("dshChat.web.fallback-rendered", {});
    },
  };
  context.subscriptions.push(vscode.window.registerWebviewViewProvider(DSH_CHAT_VIEW_ID, provider));
}

/**
 * Activate the extension.
 *
 * @param {import("vscode").ExtensionContext} context
 * @param {{ createChatView?: Function, hostApi?: any }} [options]
 */
function activateCore(context, options = {}) {
  const output = vscode.window.createOutputChannel("SKILL Studio");
  const state = createDiagnosticsState();
  const extensionVersion =
    (context.extension && context.extension.packageJSON && context.extension.packageJSON.version) || null;
  const hostKind = detectHostKind();

  context.subscriptions.push(output);

  const log = (event, patch = {}) => {
    const snapshot = updateDiagnostics(state, patch);
    output.appendLine(`[${new Date().toISOString()}] ${event} ${JSON.stringify(snapshot)}`);
    return snapshot;
  };

  log("extension.activation.started", {
    extensionActivated: true,
    extensionVersion,
    entryKind: ENTRY_KIND,
    hostKind,
    vscodeVersion: vscode.version,
  });

  const welcome = new SkillStudioViewProvider({ state, log });
  context.subscriptions.push({ dispose: () => welcome.dispose() });

  const chat =
    typeof options.createChatView === "function"
      ? options.createChatView({ context, log, state, patch: (data) => updateDiagnostics(state, data), output })
      : null;

  // Adopt a live instance as early as activation, before (or without) the Chat
  // view being resolved. An extension-host restart may not restore a hidden
  // Secondary Side Bar view, and waiting for it would let the detached reaper
  // stop a live instance. This never starts a host; it only re-verifies and
  // heartbeats the record. Errors are logged by the view and never block
  // activation.
  if (chat && typeof chat.adoptOnActivation === "function") {
    chat.activationAdoption = Promise.resolve(chat.adoptOnActivation()).catch(() => ({ status: "error" }));
  }

  try {
    context.subscriptions.push(
      vscode.commands.registerCommand("skillStudio.status", () => {
        const snapshot = getDiagnosticsSnapshot(state);
        output.appendLine(`[status] ${JSON.stringify(snapshot)}`);
        return snapshot;
      }),
    );

    context.subscriptions.push(
      vscode.commands.registerCommand("skillStudio.showDiagnostics", () => {
        const snapshot = getDiagnosticsSnapshot(state);
        output.appendLine(`[diagnostics] ${JSON.stringify(snapshot, null, 2)}`);
        output.show();
        return snapshot;
      }),
    );

    context.subscriptions.push(
      vscode.window.registerWebviewViewProvider(WELCOME_VIEW_ID, welcome, {
        webviewOptions: { retainContextWhenHidden: true },
      }),
    );
    log("provider.registered", { providerRegistered: true });

    context.subscriptions.push(
      vscode.commands.registerCommand("skillStudio.open", async () => {
        await vscode.commands.executeCommand(ACTIVITY_CONTAINER_COMMAND);
        await welcome.waitForView(3000);
        return getDiagnosticsSnapshot(state);
      }),
    );

    context.subscriptions.push(
      vscode.commands.registerCommand("skillStudio.retryView", async () => {
        if (!welcome.webview) {
          await vscode.commands.executeCommand(ACTIVITY_CONTAINER_COMMAND);
          await welcome.waitForView(3000);
        }
        const retryStarted = await welcome.retry();
        return {
          ...getDiagnosticsSnapshot(state),
          retryStarted,
          viewAvailable: Boolean(welcome.webview),
        };
      }),
    );

    // Theme contributions are manifest-only; these commands are the explicit,
    // user-initiated way to apply them. Nothing here changes the theme at
    // activation time, so installing the extension never overrides the user's
    // current appearance.
    themeCommands.registerThemeCommands(context, log);

    if (chat) {
      registerChatCommands(context, chat, log, output);
    } else {
      registerWebChatFallback(context, log);
      registerChatUnavailableCommands(context, output);
    }

    log("extension.activation.completed", { extensionActivated: true });
  } catch (error) {
    const message = errorMessage(error);
    log("extension.activation.failed", { lastError: message });
    vscode.window.showErrorMessage(`SKILL Studio failed to activate: ${message}`);
    throw error;
  }

  return {
    status: () => getDiagnosticsSnapshot(state),
    chat: chat
      ? {
          open: () => vscode.commands.executeCommand("skillStudio.openDshChat"),
          diagnostics: () => vscode.commands.executeCommand("skillStudio.dshChatDiagnostics"),
          reconnect: () => vscode.commands.executeCommand("skillStudio.reconnectDshChat"),
        }
      : undefined,
  };
}

/**
 * Register the DSH Chat commands that need a real chat view.
 *
 * The unified Chat entry is built from official pieces only:
 *  - the Secondary Side Bar container (the same place as the native Chat),
 *  - `workbench.action.focusAuxiliaryBar` before revealing the view, because
 *    revealing a container alone leaves the bar collapsed when it is hidden,
 *  - a default keybinding, a Command Palette entry. The Chat view itself has no
 *    header or view-title actions: the real DSH UI fills the sidebar and the
 *    operational commands (reconnect, browser, diagnostics) live in the palette.
 *
 * VS Code 1.149 exposes **no public API** to rebind the built-in Chat title-bar
 * or Activity Bar entry (verified: zero matches for any titlebar/activitybar
 * member in `vscode.d.ts`, and `titleBar`/`agents/titleBar` menu ids are gated
 * behind the `contribTitleBar` proposal). Replacing the native entry would need a
 * workbench patch, which this extension does not do. The honest result is: the
 * DSH Chat is the entry the workspace *uses*, opened with a first-class shortcut,
 * and the native Chat is left untouched rather than hijacked.
 *
 * @param {import("vscode").ExtensionContext} context
 * @param {any} chat
 * @param {(event: string, data?: object) => object} log
 * @param {import("vscode").OutputChannel} output
 */
function registerChatCommands(context, chat, log, output) {
  context.subscriptions.push(
    vscode.window.registerWebviewViewProvider(DSH_CHAT_VIEW_ID, chat, {
      webviewOptions: { retainContextWhenHidden: true },
    }),
  );
  log("dshChat.provider.registered", { viewId: DSH_CHAT_VIEW_ID });

  const revealChat = async () => {
    // Focus the Secondary Side Bar first: executing the container command alone
    // leaves the view collapsed when the auxiliary bar is hidden.
    await vscode.commands.executeCommand("workbench.action.focusAuxiliaryBar");
    await vscode.commands.executeCommand(DSH_CHAT_CONTAINER_COMMAND);
  };

  context.subscriptions.push(
    vscode.commands.registerCommand("skillStudio.openDshChat", async () => {
      await revealChat();
      const result = await chat.connect({ reason: "command" });
      return { ...(result ?? {}), view: await chat.diagnostics() };
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("skillStudio.restoreDshChat", async () => {
      await revealChat();
      // Restore first: an instance this window still owns is adopted, and only a
      // missing or unverifiable one is replaced.
      const result = await chat.connect({ reason: "restore", force: true });
      return { ...(result ?? {}), view: await chat.diagnostics() };
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("skillStudio.reconnectDshChat", async () => {
      await revealChat();
      const result = await chat.restart();
      return { ...(result ?? {}), view: await chat.diagnostics() };
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("skillStudio.restartDsh", async () => {
      const result = await chat.restartOwnHost();
      return { ...(result ?? {}), view: await chat.diagnostics() };
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("skillStudio.startDsh", async () => {
      await revealChat();
      const result = await chat.connect({ reason: "start-command", force: true, allowAutoStart: true });
      return { ...(result ?? {}), view: await chat.diagnostics() };
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("skillStudio.stopDsh", async () => {
      const result = await chat.stopOwnHost();
      return { ...result, view: await chat.diagnostics() };
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("skillStudio.dshChatDiagnostics", async () => {
      const report = await chat.diagnostics();
      output.appendLine(`[dsh-chat] ${JSON.stringify(report, null, 2)}`);
      output.show();
      return report;
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("skillStudio.showDshChatDiagnostics", async () => {
      const report = await chat.diagnostics();
      output.appendLine(`[dsh-chat] ${JSON.stringify(report, null, 2)}`);
      output.show();
      return report;
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("skillStudio.showThemeSyncDiagnostics", async () => {
      const report = await chat.diagnostics();
      const theme = report && report.themeSync ? report.themeSync : { enabled: false };
      output.appendLine(`[theme-sync] ${JSON.stringify(theme, null, 2)}`);
      output.show();
      return theme;
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("skillStudio.openDshChatInBrowser", async () => {
      const url = chat.browserUrl();
      if (!url) {
        const report = await chat.diagnostics();
        output.appendLine(`[dsh-chat] browser open refused: ${JSON.stringify(report)}`);
        vscode.window.showWarningMessage("DSH Chat 尚未连接，无法在浏览器中打开。");
        return { opened: false, url: null };
      }
      await vscode.env.openExternal(vscode.Uri.parse(url));
      return { opened: true, url };
    }),
  );

  context.subscriptions.push({ dispose: () => void chat.dispose() });
}

/**
 * The Web entry still contributes the commands so the palette does not advertise
 * commands that do not exist; they explain why there is nothing to open.
 *
 * @param {import("vscode").ExtensionContext} context
 * @param {import("vscode").OutputChannel} output
 */
function registerChatUnavailableCommands(context, output) {
  const explain = () => {
    const message = "DSH Chat 需要 VS Code Desktop：Web 版扩展没有 Node 运行时，无法连接或启动本机 DSH。";
    output.appendLine(`[dsh-chat] ${message}`);
    vscode.window.showWarningMessage(message);
    return { available: false, reason: "web-host" };
  };
  for (const command of [
    "skillStudio.openDshChat",
    "skillStudio.restoreDshChat",
    "skillStudio.reconnectDshChat",
    "skillStudio.restartDsh",
    "skillStudio.startDsh",
    "skillStudio.stopDsh",
    "skillStudio.openDshChatInBrowser",
    "skillStudio.showThemeSyncDiagnostics",
  ]) {
    context.subscriptions.push(vscode.commands.registerCommand(command, explain));
  }
  context.subscriptions.push(
    vscode.commands.registerCommand("skillStudio.dshChatDiagnostics", () => {
      output.appendLine("[dsh-chat] diagnostics unavailable in the Web extension host");
      output.show();
      return { available: false, reason: "web-host" };
    }),
  );
  context.subscriptions.push(
    vscode.commands.registerCommand("skillStudio.showDshChatDiagnostics", () =>
      vscode.commands.executeCommand("skillStudio.dshChatDiagnostics"),
    ),
  );
}

function deactivate() {}

module.exports = { activateCore, deactivate, detectHostKind, ENTRY_KIND, DSH_CHAT_VIEW_ID };
