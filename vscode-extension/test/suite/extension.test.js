const vscode = require("vscode");

function delay(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

suite("SKILL Studio Web Extension", () => {
  test("activates and registers the SKILL Studio commands", async () => {
    const extension = vscode.extensions.getExtension("odango-chan.skill-studio");
    if (!extension) {
      throw new Error("SKILL Studio extension was not found in the web extension host.");
    }

    await extension.activate();

    const commands = await vscode.commands.getCommands(true);
    if (!commands.includes("skillStudio.open")) {
      throw new Error("The skillStudio.open command was not registered.");
    }
    if (!commands.includes("skillStudio.status")) {
      throw new Error("The skillStudio.status command was not registered.");
    }
  });

  test("opens and resolves the actual SKILL Studio Webview View", async () => {
    await vscode.commands.executeCommand("skillStudio.open");

    const deadline = Date.now() + 5000;
    let status = await vscode.commands.executeCommand("skillStudio.status");
    while (status !== "view-ready" && Date.now() < deadline) {
      await delay(50);
      status = await vscode.commands.executeCommand("skillStudio.status");
    }

    if (status !== "view-ready") {
      throw new Error(`SKILL Studio view did not resolve within 5 seconds. status=${String(status)}`);
    }
  });
});
