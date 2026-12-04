const assert = require("node:assert");
const path = require("node:path");
const vscode = require("vscode");

const packageJson = require(path.resolve(__dirname, "..", "..", "..", "package.json"));

function delay(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

async function getStatus() {
  return vscode.commands.executeCommand("skillStudio.status");
}

async function waitFor(predicate, timeoutMs = 20000) {
  const deadline = Date.now() + timeoutMs;
  let snapshot = await getStatus();
  while (!predicate(snapshot) && Date.now() < deadline) {
    await delay(100);
    snapshot = await getStatus();
  }
  return snapshot;
}

suite("SKILL Studio on VS Code Desktop", () => {
  test("loads the Node main entry in the local extension host", async () => {
    const extension = vscode.extensions.getExtension("odango-chan.skill-studio");
    assert.ok(extension, "SKILL Studio must be installed in the Desktop extension host.");

    const api = await extension.activate();
    assert.equal(typeof api.status, "function", "activate() must expose the diagnostics status API.");

    const commands = await vscode.commands.getCommands(true);
    for (const command of [
      "skillStudio.open",
      "skillStudio.status",
      "skillStudio.showDiagnostics",
      "skillStudio.retryView",
    ]) {
      assert.ok(commands.includes(command), `${command} must be registered.`);
    }

    const snapshot = await getStatus();
    // The welcome view may already be resolved if the workbench restores it, so
    // accept any healthy pre-render phase here; phase ordering is unit-tested.
    assert.ok(
      ["provider-registered", "view-resolved", "html-assigned"].includes(snapshot.phase),
      JSON.stringify(snapshot),
    );
    assert.equal(snapshot.extensionActivated, true);
    assert.equal(snapshot.providerRegistered, true);
    assert.equal(snapshot.hostKind, "desktop-node", "Desktop must run the bundled Node entry, not a web-only fallback.");
    assert.equal(snapshot.entryKind, "node", "The loaded bundle must be the Node entry, not the Web bundle.");
    assert.equal(snapshot.extensionVersion, packageJson.version);
    assert.equal(snapshot.vscodeVersion, vscode.version);
  });

  test("opens the sidebar view and reaches the rendered phase", async () => {
    await vscode.commands.executeCommand("skillStudio.open");

    const snapshot = await waitFor((status) => status.phase === "rendered" || status.phase === "error");
    assert.equal(snapshot.phase, "rendered", `SKILL Studio view did not render: ${JSON.stringify(snapshot)}`);
    assert.equal(snapshot.viewResolved, true);
    assert.equal(snapshot.htmlAssigned, true);
    assert.equal(snapshot.rendered, true);
    assert.equal(snapshot.lastError, null);
  });

  test("retry view re-initializes the rendered Webview", async () => {
    const before = await getStatus();
    assert.equal(before.phase, "rendered", JSON.stringify(before));

    const retried = await vscode.commands.executeCommand("skillStudio.retryView");
    assert.equal(retried.retryStarted, true, JSON.stringify(retried));
    assert.equal(retried.viewAvailable, true, JSON.stringify(retried));

    const snapshot = await waitFor((status) => status.phase === "rendered" || status.phase === "error");
    assert.equal(snapshot.phase, "rendered", `Retry did not render the view again: ${JSON.stringify(snapshot)}`);
  });

  test("show diagnostics keeps the Output Channel lifecycle available", async () => {
    const snapshot = await vscode.commands.executeCommand("skillStudio.showDiagnostics");
    assert.equal(snapshot.phase, "rendered", JSON.stringify(snapshot));
  });
});
