const vscode = require("vscode");
const {
  createDiagnosticsState,
  updateDiagnostics,
  getDiagnosticsSnapshot,
  renderErrorHtml,
} = require("./diagnostics");

const VIEW_ID = "skillStudio.welcome";

function createNonce() {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
  let nonce = "";
  for (let index = 0; index < 32; index += 1) {
    nonce += alphabet.charAt(Math.floor(Math.random() * alphabet.length));
  }
  return nonce;
}

class SkillStudioViewProvider {
  constructor({ state, log, subscriptions }) {
    this.state = state;
    this.log = log;
    this.subscriptions = subscriptions;
    this.webview = null;
  }

  resolveWebviewView(webviewView) {
    this.webview = webviewView.webview;
    this.log("view.resolve.started", {
      viewResolved: true,
      htmlAssigned: false,
      rendered: false,
      lastError: null,
    });

    try {
      this.webview.options = { enableScripts: true };

      this.subscriptions.push(
        this.webview.onDidReceiveMessage((message) => {
          if (message?.type === "rendered") {
            this.log("view.rendered", { rendered: true, lastError: null });
          } else if (message?.type === "render-error") {
            this.fail(new Error(message.message || "Unknown Webview script error"));
          } else if (message?.type === "retry") {
            this.retry();
          }
        }),
      );

      this.subscriptions.push(
        webviewView.onDidDispose(() => {
          this.webview = null;
          this.log("view.disposed", {
            viewResolved: false,
            htmlAssigned: false,
            rendered: false,
          });
        }),
      );

      this.webview.html = this.render(this.webview);
      this.log("view.html.assigned", { htmlAssigned: true });
    } catch (error) {
      this.fail(error);
    }
  }

  render(webview) {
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

  fail(error) {
    const message = error instanceof Error ? error.stack || error.message : String(error);
    this.log("view.error", { lastError: message, rendered: false });

    if (!this.webview) return;

    try {
      this.webview.html = renderErrorHtml(message);
      this.log("view.error-page.assigned", { htmlAssigned: true });
    } catch (fallbackError) {
      this.log("view.error-page.failed", {
        lastError: `${message}\nFallback render failed: ${String(fallbackError)}`,
      });
    }
  }

  retry() {
    if (!this.webview) {
      this.log("view.retry.unavailable", {
        lastError: "The Webview has not been resolved yet. Open the SKILL Studio view first.",
      });
      return false;
    }

    this.log("view.retry.started", {
      htmlAssigned: false,
      rendered: false,
      lastError: null,
    });

    try {
      this.webview.html = this.render(this.webview);
      this.log("view.retry.html-assigned", { htmlAssigned: true });
      return true;
    } catch (error) {
      this.fail(error);
      return false;
    }
  }
}

function activate(context) {
  const output = vscode.window.createOutputChannel("SKILL Studio");
  const state = createDiagnosticsState();
  context.subscriptions.push(output);

  const log = (event, patch = {}) => {
    const snapshot = updateDiagnostics(state, patch);
    output.appendLine(`[${new Date().toISOString()}] ${event} ${JSON.stringify(snapshot)}`);
    return snapshot;
  };

  log("extension.activation.started", { extensionActivated: true });
  const provider = new SkillStudioViewProvider({
    state,
    log,
    subscriptions: context.subscriptions,
  });

  context.subscriptions.push(
    vscode.window.registerWebviewViewProvider(VIEW_ID, provider, {
      webviewOptions: { retainContextWhenHidden: true },
    }),
  );
  log("provider.registered", { providerRegistered: true });

  context.subscriptions.push(
    vscode.commands.registerCommand("skillStudio.open", async () => {
      await vscode.commands.executeCommand("workbench.view.extension.skillStudio");
      return getDiagnosticsSnapshot(state);
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("skillStudio.status", () => {
      const snapshot = getDiagnosticsSnapshot(state);
      output.appendLine(`[status] ${JSON.stringify(snapshot, null, 2)}`);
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
    vscode.commands.registerCommand("skillStudio.retryView", async () => {
      if (!provider.webview) {
        await vscode.commands.executeCommand("workbench.view.extension.skillStudio");
      }
      const retried = provider.retry();
      return { ...getDiagnosticsSnapshot(state), retryStarted: retried };
    }),
  );

  log("extension.activation.completed", { extensionActivated: true });
}

function deactivate() {}

module.exports = { activate, deactivate };
