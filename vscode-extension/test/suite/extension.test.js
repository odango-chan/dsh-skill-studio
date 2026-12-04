const vscode = require("vscode");
const {
  createDiagnosticsState,
  updateDiagnostics,
  getDiagnosticsSnapshot,
  renderErrorHtml,
} = require("../../diagnostics");

function delay(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

suite("SKILL Studio diagnostics", () => {
  test("reports each lifecycle phase in order", () => {
    const state = createDiagnosticsState();
    if (getDiagnosticsSnapshot(state).phase !== "extension-not-activated") {
      throw new Error("Initial lifecycle phase is incorrect.");
    }

    updateDiagnostics(state, { extensionActivated: true });
    if (getDiagnosticsSnapshot(state).phase !== "extension-activated") {
      throw new Error("Extension activation phase is incorrect.");
    }

    updateDiagnostics(state, { providerRegistered: true });
    if (getDiagnosticsSnapshot(state).phase !== "provider-registered") {
      throw new Error("Provider registration phase is incorrect.");
    }

    updateDiagnostics(state, { viewResolved: true });
    if (getDiagnosticsSnapshot(state).phase !== "view-resolved") {
      throw new Error("View resolution phase is incorrect.");
    }

    updateDiagnostics(state, { htmlAssigned: true });
    if (getDiagnosticsSnapshot(state).phase !== "html-assigned") {
      throw new Error("HTML assignment phase is incorrect.");
    }

    updateDiagnostics(state, { rendered: true });
    if (getDiagnosticsSnapshot(state).phase !== "rendered") {
      throw new Error("Rendered phase is incorrect.");
    }
  });

  test("reports errors and escapes error content in the fallback page", () => {
    const state = createDiagnosticsState();
    updateDiagnostics(state, { extensionActivated: true, lastError: "<script>alert(1)</script>" });
    const snapshot = getDiagnosticsSnapshot(state);
    if (snapshot.phase !== "error") {
      throw new Error("An initialization error must be reported as the error phase.");
    }

    const html = renderErrorHtml("<script>alert(1)</script>");
    if (html.includes("<script>alert(1)</script>") || !html.includes("&lt;script&gt;")) {
      throw new Error("The error fallback must HTML-escape error content.");
    }
  });
});

suite("SKILL Studio Web Extension", () => {
  test("activates and registers open, status, diagnostics, and retry commands", async () => {
    const extension = vscode.extensions.getExtension("odango-chan.skill-studio");
    if (!extension) {
      throw new Error("SKILL Studio extension was not found in the web extension host.");
    }

    await extension.activate();

    const commands = await vscode.commands.getCommands(true);
    for (const command of [
      "skillStudio.open",
      "skillStudio.status",
      "skillStudio.showDiagnostics",
      "skillStudio.retryView",
    ]) {
      if (!commands.includes(command)) {
        throw new Error(`The ${command} command was not registered.`);
      }
    }

    const status = await vscode.commands.executeCommand("skillStudio.status");
    if (status.phase !== "provider-registered" || !status.extensionActivated) {
      throw new Error(`Unexpected initial lifecycle status: ${JSON.stringify(status)}`);
    }
  });

  test("opens the view and waits for the Webview page to report rendered", async () => {
    await vscode.commands.executeCommand("skillStudio.open");

    const deadline = Date.now() + 10000;
    let status = await vscode.commands.executeCommand("skillStudio.status");
    while (status.phase !== "rendered" && status.phase !== "error" && Date.now() < deadline) {
      await delay(50);
      status = await vscode.commands.executeCommand("skillStudio.status");
    }

    if (status.phase !== "rendered") {
      throw new Error(`SKILL Studio Webview did not render. Final status: ${JSON.stringify(status)}`);
    }

    if (!status.providerRegistered || !status.viewResolved || !status.htmlAssigned || !status.rendered) {
      throw new Error(`The lifecycle is incomplete: ${JSON.stringify(status)}`);
    }
  });
});
