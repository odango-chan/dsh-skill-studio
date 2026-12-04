const vscode = require("vscode");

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

    const status = await vscode.commands.executeCommand("skillStudio.status");
    if (status !== "ready") {
      throw new Error(`Unexpected extension status: ${String(status)}`);
    }
  });

  test("opens the SKILL Studio activity bar view", async () => {
    const result = await vscode.commands.executeCommand("skillStudio.open");
    if (result !== "ready") {
      throw new Error("SKILL Studio open command did not complete.");
    }

    const status = await vscode.commands.executeCommand("skillStudio.status");
    if (status !== "view-ready") {
      throw new Error("SKILL Studio Webview View was not resolved by VS Code.");
    }
  });
});
