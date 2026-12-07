"use strict";

const assert = require("node:assert");
const http = require("node:http");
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

  test("the DSH host will be discovered and authenticated", async () => {
    const found = await host.discoverDshHost();
    if (!found) {
      // A machine without a running DSH is a valid environment: the view then
      // shows its documented "DSH not found" state instead of a blank frame.
      const report = await vscode.commands.executeCommand("skillStudio.dshChatDiagnostics");
      assert.equal(report.connected, false, JSON.stringify(report));
      return;
    }
    assert.equal(typeof found.port, "number");
    assert.equal(found.authority, `127.0.0.1:${found.port}`);
    assert.ok(found.cookie.startsWith("dsh-auth-"));
    const index = await host.request(`http://${found.authority}/`, { headers: { cookie: found.cookie } });
    assert.equal(index.status, 200);
    assert.ok(index.body.includes("__DSH_BOOT__"), "The discovered host must serve the DSH Web UI.");
  });

  test("opens the DSH Chat view and reaches a real, frame-loading state", async () => {
    const result = await vscode.commands.executeCommand("skillStudio.openDshChat");
    assert.ok(result, JSON.stringify(result));

    if (!result.baseUrl) {
      // No DSH on this machine: the view must report that instead of spinning.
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
  });

  test("reconnect keeps the same DSH upstream and mints a fresh adapter", async () => {
    const before = await vscode.commands.executeCommand("skillStudio.dshChatDiagnostics");
    const after = await vscode.commands.executeCommand("skillStudio.reconnectDshChat");
    assert.ok(after, JSON.stringify(after));
    if (!before.connected) {
      assert.equal(before.connected, after.view ? after.view.connected : false);
      return;
    }
    assert.equal(after.view.connected, true, JSON.stringify(after.view));
    assert.equal(after.view.upstream, before.upstream, "Reconnect must attach to the same DSH host.");
  });

  test("the Webview shell only frames the loopback adapter", () => {
    const shell = renderShell({ nonce: "desktop-nonce", cspSource: "vscode-webview://desktop", version: packageJson.version });
    assert.ok(shell.includes("frame-src http://127.0.0.1:*"));
    assert.ok(!/frame-src\s+\*/u.test(shell));
    assert.ok(shell.includes(`"${MESSAGE.SHELL_READY}"`));
  });
});

/**
 * A plain local HTTP server is not a DSH host. Its presence must not confuse the
 * fingerprint check that decides which loopback port the adapter attaches to.
 */
suite("DSH Chat host fingerprint", () => {
  test("a non-DSH loopback listener is not adopted", async () => {
    const server = http.createServer((request, response) => {
      response.writeHead(200, { "content-type": "text/plain" });
      response.end("not dsh");
    });
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    try {
      const probe = await host.probeDshPort(server.address().port, { secret: "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA" });
      assert.equal(probe, null);
    } finally {
      server.close();
    }
  });
});
