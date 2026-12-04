const vscode = require("vscode");

const VIEW_ID = "skillStudio.welcome";
const READY_STATUS = "ready";

class SkillStudioViewProvider {
  constructor() {
    this.isResolved = false;
  }

  resolveWebviewView(webviewView) {
    this.isResolved = true;
    webviewView.webview.options = {
      enableScripts: false,
    };
    webviewView.webview.html = this.render();
  }

  render() {
    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline';">
  <title>SKILL Studio</title>
  <style>
    body {
      padding: 16px;
      color: var(--vscode-foreground);
      background: var(--vscode-sideBar-background);
      font-family: var(--vscode-font-family);
      font-size: var(--vscode-font-size);
    }
    .brand {
      display: flex;
      align-items: center;
      gap: 10px;
      margin-bottom: 18px;
    }
    .mark {
      width: 28px;
      height: 28px;
      border-radius: 8px;
      display: grid;
      place-items: center;
      color: white;
      background: #0c8e7b;
      font-weight: 700;
    }
    h2 { margin: 0; font-size: 16px; }
    p { line-height: 1.5; color: var(--vscode-descriptionForeground); }
    .status {
      margin-top: 18px;
      padding: 10px;
      border: 1px solid var(--vscode-panel-border);
      border-radius: 6px;
    }
    .dot {
      display: inline-block;
      width: 7px;
      height: 7px;
      margin-right: 7px;
      border-radius: 50%;
      background: #0c8e7b;
    }
    code { color: var(--vscode-textLink-foreground); }
  </style>
</head>
<body>
  <div class="brand">
    <div class="mark">S</div>
    <div><h2>SKILL Studio</h2><small>VS Code Extension POC</small></div>
  </div>
  <p>SKILL Studio is open in this VS Code workspace.</p>
  <p>This first proof of concept validates the extension entry point and native VS Code view. DSH and CA Mode are intentionally not connected yet.</p>
  <div class="status"><span class="dot"></span>Extension host is ready</div>
  <p>Next: connect the DSH Agent and CA authoring capabilities without rebuilding the IDE.</p>
</body>
</html>`;
  }
}

function activate(context) {
  const provider = new SkillStudioViewProvider();

  context.subscriptions.push(
    vscode.window.registerWebviewViewProvider(VIEW_ID, provider, {
      webviewOptions: { retainContextWhenHidden: true },
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("skillStudio.open", async () => {
      await vscode.commands.executeCommand("workbench.view.extension.skillStudio");
      await vscode.commands.executeCommand("workbench.action.focusView", VIEW_ID);
      return READY_STATUS;
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("skillStudio.status", () => provider.isResolved ? "view-ready" : READY_STATUS),
  );
}

function deactivate() {}

module.exports = { activate, deactivate };
