"use strict";

const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const vscode = require("vscode");

const packageJson = require(path.resolve(__dirname, "..", "..", "..", "package.json"));
const host = require(path.resolve(__dirname, "..", "..", "..", "chat", "host.js"));
const { MESSAGE, renderShell } = require(path.resolve(__dirname, "..", "..", "..", "chat", "shell.js"));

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
      "skillStudio.openDshChat",
      "skillStudio.restoreDshChat",
      "skillStudio.reconnectDshChat",
      "skillStudio.openDshChatInBrowser",
      "skillStudio.dshChatDiagnostics",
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

  test("contributes the DSH Chat view in the Secondary Side Bar", () => {
    const containers = packageJson.contributes.viewsContainers;
    assert.ok(
      containers.secondarySidebar.some((container) => container.id === "skillStudioDshChat"),
      "The DSH Chat container must be contributed to the Secondary Side Bar, not to the Activity Bar.",
    );
    const views = packageJson.contributes.views.skillStudioDshChat;
    assert.ok(
      views.some((view) => view.id === "skillStudio.dshChat" && view.type === "webview"),
      "The DSH Chat webview must be registered inside that container.",
    );
  });

  test("the DSH Chat view starts or restores this window's managed instance", async () => {
    const result = await vscode.commands.executeCommand("skillStudio.openDshChat");
    assert.ok(result, JSON.stringify(result));

    if (!result.baseUrl) {
      // A machine without a DSH installation is a valid environment: the view
      // must report that explicitly instead of spinning.
      assert.ok(result.view, JSON.stringify(result));
      assert.equal(result.view.connected, false);
      assert.ok(String(result.view.lastError || "").length > 0, "A missing DSH must produce an explicit error.");
      return;
    }

    assert.ok(result.baseUrl.startsWith("http://127.0.0.1:"), JSON.stringify(result));
    const upstream = await host.request(result.baseUrl);
    assert.equal(upstream.status, 200);
    assert.ok(upstream.body.includes("__DSH_BOOT__"), "The adapter must serve the DSH Web UI itself.");

    const snapshot = await waitFor((status) => status.dshChatFrameLoaded === true || Boolean(status.dshChatLastError));
    assert.equal(snapshot.dshChatConnected, true, JSON.stringify(snapshot));
    assert.equal(snapshot.dshChatFrameLoaded, true, JSON.stringify(snapshot));
    assert.equal(snapshot.dshChatLastError, null, JSON.stringify(snapshot));
    assert.ok(snapshot.dshChatViewResolved, JSON.stringify(snapshot));
    // The instance must be recorded with a verifiable identity, not just a PID.
    const report = await vscode.commands.executeCommand("skillStudio.dshChatDiagnostics");
    assert.ok(report.instance, "the managed instance must be recorded");
    assert.equal(report.instance.owner, "odango-chan.skill-studio");
    assert.ok(report.instance.processCreationTime, "the instance identity must include the process creation time");
    assert.ok(report.instance.commandFingerprint, "the instance identity must include the command fingerprint");
    assert.ok(report.instance.workspaceKey, "the instance identity must include the workspace");
    assert.ok(String(report.instance.authority).startsWith("127.0.0.1:"));
    assert.ok(fs.existsSync(report.instance.dshHome), "the managed instance must have its own isolated DSH_HOME");
    assert.notEqual(
      path.resolve(report.instance.dshHome),
      path.resolve(process.env.DSH_HOME || path.join(os.homedir(), ".dsh")),
      "the managed instance must not share the user's DSH_HOME",
    );
  });

  test("reconnect re-adopts the same managed instance instead of duplicating it", async () => {
    const before = await vscode.commands.executeCommand("skillStudio.dshChatDiagnostics");
    const after = await vscode.commands.executeCommand("skillStudio.reconnectDshChat");
    assert.ok(after, JSON.stringify(after));
    if (!before.connected) {
      assert.equal(before.connected, after.view ? after.view.connected : false);
      return;
    }
    assert.equal(after.view.connected, true, JSON.stringify(after.view));
    assert.equal(after.view.upstream, before.upstream, "Reconnect must keep the same instance.");
    assert.equal(after.view.instance.instanceId, before.instance.instanceId, "Reconnect must not create a second instance.");
  });

  test("the Webview shell only frames the loopback adapter", () => {
    const shell = renderShell({ nonce: "desktop-nonce", cspSource: "vscode-webview://desktop", version: packageJson.version });
    assert.ok(shell.includes("frame-src http://127.0.0.1:*"));
    assert.ok(!/frame-src\s+\*/u.test(shell));
    assert.ok(shell.includes(`"${MESSAGE.SHELL_READY}"`));
  });
});
