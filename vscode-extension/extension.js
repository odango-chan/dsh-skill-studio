const vscode = require("vscode");
const {
  computeHostKind,
  createDiagnosticsState,
  createNonce,
  updateDiagnostics,
  getDiagnosticsSnapshot,
  renderErrorHtml,
} = require("./diagnostics");

const VIEW_ID = "skillStudio.welcome";
const VIEW_CONTAINER_COMMAND = "workbench.view.extension.skillStudio";
const RENDER_TIMEOUT_MS = 8000;

// esbuild replaces this per bundle (see build:node / build:web) so the runtime
// diagnostics can prove *which* entry VS Code actually loaded. Without it, a
// regression such as `main` pointing at the Web bundle would stay invisible to
// the Desktop tests.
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
      // A late `rendered` from the previous page must not mask an error page
      // that the watchdog already installed.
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
    this.log("view.disposed", {
      viewResolved: false,
      htmlAssigned: false,
      rendered: false,
    });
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
    const csp = [
      "default-src 'none'",
      "style-src 'unsafe-inline'",
      `script-src 'nonce-${nonce}'`,
    ].join("; ");

    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta http-equiv="Content-Security-Policy" content="${csp}">
  <title>SKILL Studio</title>
  <style>
    body {
      padding: 16px;
      color: var(--vscode-foreground);
      background: var(--vscode-sideBar-background);
      font-family: var(--vscode-font-family);
      font-size: var(--vscode-font-size);
    }
    .brand { display: flex; align-items: center; gap: 10px; margin-bottom: 18px; }
    .mark {
      width: 28px; height: 28px; border-radius: 8px; display: grid;
      place-items: center; color: white; background: #0c8e7b; font-weight: 700;
    }
    h2 { margin: 0; font-size: 16px; }
    p { line-height: 1.5; color: var(--vscode-descriptionForeground); }
    .status {
      margin-top: 18px; padding: 10px; border: 1px solid var(--vscode-panel-border);
      border-radius: 6px;
    }
    .dot {
      display: inline-block; width: 7px; height: 7px; margin-right: 7px;
      border-radius: 50%; background: #0c8e7b;
    }
  </style>
</head>
<body>
  <div class="brand">
    <div class="mark">S</div>
    <div><h2>SKILL Studio</h2><small>VS Code Extension POC</small></div>
  </div>
  <p>SKILL Studio is open in this VS Code workspace.</p>
  <p>This POC currently validates the native VS Code extension host and Webview lifecycle.</p>
  <div class="status"><span class="dot"></span><span id="status">Waiting for Webview rendering…</span></div>
  <p>DSH integration and the future authoring experience are outside this POC.</p>
  <script nonce="${nonce}">
    const vscode = acquireVsCodeApi();
    window.addEventListener("error", (event) => {
      vscode.postMessage({
        type: "render-error",
        message: event.message || "Webview script error"
      });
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
    this.log("view.retry.started", {
      htmlAssigned: false,
      rendered: false,
      lastError: null,
    });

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

function activate(context) {
  const output = vscode.window.createOutputChannel("SKILL Studio");
  const state = createDiagnosticsState();
  const extensionVersion = (context.extension && context.extension.packageJSON && context.extension.packageJSON.version) || null;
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

  const provider = new SkillStudioViewProvider({
    state,
    log,
  });
  context.subscriptions.push({ dispose: () => provider.dispose() });

  try {
    // Register the diagnostics commands first so they stay available even if
    // provider registration fails below.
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
      vscode.window.registerWebviewViewProvider(VIEW_ID, provider, {
        webviewOptions: { retainContextWhenHidden: true },
      }),
    );
    log("provider.registered", { providerRegistered: true });

    context.subscriptions.push(
      vscode.commands.registerCommand("skillStudio.open", async () => {
        await vscode.commands.executeCommand(VIEW_CONTAINER_COMMAND);
        await provider.waitForView(3000);
        return getDiagnosticsSnapshot(state);
      }),
    );

    context.subscriptions.push(
      vscode.commands.registerCommand("skillStudio.retryView", async () => {
        if (!provider.webview) {
          await vscode.commands.executeCommand(VIEW_CONTAINER_COMMAND);
          await provider.waitForView(3000);
        }
        const retryStarted = await provider.retry();
        return {
          ...getDiagnosticsSnapshot(state),
          retryStarted,
          viewAvailable: Boolean(provider.webview),
        };
      }),
    );

    log("extension.activation.completed", { extensionActivated: true });
  } catch (error) {
    const message = errorMessage(error);
    log("extension.activation.failed", { lastError: message });
    vscode.window.showErrorMessage(`SKILL Studio failed to activate: ${message}`);
    throw error;
  }

  return {
    status: () => getDiagnosticsSnapshot(state),
  };
}

function deactivate() {}

module.exports = { activate, deactivate, detectHostKind };
