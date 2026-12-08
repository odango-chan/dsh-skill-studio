const vscode = require("vscode");
const packageJson = require("../../package.json");
const {
  computeHostKind,
  createDiagnosticsState,
  createNonce,
  updateDiagnostics,
  getDiagnosticsSnapshot,
  renderErrorHtml,
} = require("../../diagnostics");

function delay(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

async function waitForPhase(predicate, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  let snapshot = await vscode.commands.executeCommand("skillStudio.status");
  while (!predicate(snapshot) && Date.now() < deadline) {
    await delay(50);
    snapshot = await vscode.commands.executeCommand("skillStudio.status");
  }
  return snapshot;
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

  test("keeps the DSH Chat lifecycle separate from the welcome view lifecycle", () => {
    const state = createDiagnosticsState();
    updateDiagnostics(state, { dshChatViewResolved: true, dshChatLastError: "boom" });
    const snapshot = getDiagnosticsSnapshot(state);
    if (snapshot.phase !== "extension-not-activated") {
      throw new Error("A DSH Chat failure must not move the welcome view lifecycle phase.");
    }
    if (snapshot.dshChatViewResolved !== true || snapshot.dshChatLastError !== "boom") {
      throw new Error(`The DSH Chat diagnostics were not recorded: ${JSON.stringify(snapshot)}`);
    }
  });

  test("detects the extension host that is actually running", () => {
    if (computeHostKind({ uiKind: "desktop", hasNodeRuntime: true }) !== "desktop-node") {
      throw new Error("A Desktop extension host with a Node runtime must be reported as desktop-node.");
    }
    if (computeHostKind({ uiKind: "desktop", hasNodeRuntime: false }) !== "desktop-web-worker") {
      throw new Error("A Desktop web worker host must be reported as desktop-web-worker.");
    }
    if (computeHostKind({ uiKind: "web", hasNodeRuntime: false }) !== "web-worker") {
      throw new Error("vscode.dev must be reported as web-worker.");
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

  test("error page offers an in-view retry that reports back to the host", () => {
    const html = renderErrorHtml("boom", "fixednonce123");
    if (!html.includes('nonce="fixednonce123"')) {
      throw new Error("The error page script must use the supplied CSP nonce.");
    }
    if (!html.includes('type: "retry"')) {
      throw new Error("The error page Retry button must post a retry message.");
    }
    // The nonce must satisfy the companion host pattern and come from a CSPRNG
    // (32 bytes hex encoded); it must never repeat between generations.
    const nonce = createNonce();
    if (!/^[A-Za-z0-9_-]{16,128}$/.test(nonce) || nonce.length !== 64) {
      throw new Error(`createNonce() must produce a 64-character CSPRNG nonce (got ${nonce.length}).`);
    }
    if (createNonce() === nonce) {
      throw new Error("createNonce() must produce an independent value on every call.");
    }
  });
});

suite("SKILL Studio Web Extension", () => {
  test("activates and registers open, status, diagnostics, and retry commands", async () => {
    const extension = vscode.extensions.getExtension("odango-chan.skill-studio");
    if (!extension) {
      throw new Error("SKILL Studio extension was not found in the web extension host.");
    }

    const api = await extension.activate();
    if (!api || typeof api.status !== "function") {
      throw new Error("activate() must expose the diagnostics status API.");
    }

    const commands = await vscode.commands.getCommands(true);
    for (const command of [
      "skillStudio.open",
      "skillStudio.status",
      "skillStudio.showDiagnostics",
      "skillStudio.retryView",
      "skillStudio.openDshChat",
      "skillStudio.restoreDshChat",
      "skillStudio.reconnectDshChat",
      "skillStudio.openDshChatInBrowser",
      "skillStudio.dshChatDiagnostics",
    ]) {
      if (!commands.includes(command)) {
        throw new Error(`The ${command} command was not registered.`);
      }
    }

    const status = await vscode.commands.executeCommand("skillStudio.status");
    // The welcome view may be restored as visible before this test runs, so do
    // not require the exact "provider-registered" phase here; phase ordering is
    // covered by the unit test above.
    if (!["provider-registered", "view-resolved", "html-assigned"].includes(status.phase) || !status.extensionActivated) {
      throw new Error(`Unexpected initial lifecycle status: ${JSON.stringify(status)}`);
    }
    if (status.hostKind !== "web-worker" || status.entryKind !== "web" || status.extensionVersion !== packageJson.version) {
      throw new Error(`Unexpected host/entry/version diagnostics: ${JSON.stringify(status)}`);
    }
  });

  test("opens the view and waits for the Webview page to report rendered", async () => {
    await vscode.commands.executeCommand("skillStudio.open");

    const status = await waitForPhase((snapshot) => snapshot.phase === "rendered" || snapshot.phase === "error");
    if (status.phase !== "rendered") {
      throw new Error(`SKILL Studio Webview did not render. Final status: ${JSON.stringify(status)}`);
    }

    if (!status.providerRegistered || !status.viewResolved || !status.htmlAssigned || !status.rendered) {
      throw new Error(`The lifecycle is incomplete: ${JSON.stringify(status)}`);
    }
  });

  test("retry view re-initializes the Webview", async () => {
    const retried = await vscode.commands.executeCommand("skillStudio.retryView");
    if (retried.retryStarted !== true) {
      throw new Error(`Retry did not start: ${JSON.stringify(retried)}`);
    }

    const status = await waitForPhase((snapshot) => snapshot.phase === "rendered" || snapshot.phase === "error");
    if (status.phase !== "rendered") {
      throw new Error(`The Webview did not render again after retry: ${JSON.stringify(status)}`);
    }
  });

  // The Web Worker host has no Node runtime: no `net`/`http`, no `$DSH_HOME`.
  // The extension must say so instead of rendering an empty right sidebar or
  // pretending to connect.
  test("refuses DSH Chat with an explicit reason instead of a blank view", async () => {
    const report = await vscode.commands.executeCommand("skillStudio.dshChatDiagnostics");
    if (report.available !== false || report.reason !== "web-host") {
      throw new Error(`The Web host must refuse DSH Chat explicitly: ${JSON.stringify(report)}`);
    }
    const opened = await vscode.commands.executeCommand("skillStudio.openDshChat");
    if (opened.available !== false) {
      throw new Error(`openDshChat must refuse in the Web host: ${JSON.stringify(opened)}`);
    }
  });

  test("contributes the DSH Chat container to the Secondary Side Bar", () => {
    const containers = packageJson.contributes.viewsContainers;
    if (!Array.isArray(containers.secondarySidebar)) {
      throw new Error("The extension must contribute a Secondary Side Bar container.");
    }
    if (!containers.secondarySidebar.some((container) => container.id === "skillStudioDshChat")) {
      throw new Error("The DSH Chat container must live in the Secondary Side Bar.");
    }
  });
});
