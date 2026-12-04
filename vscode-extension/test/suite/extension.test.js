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
  });

  test("opens and resolves the actual SKILL Studio Webview View", async () => {
    const result = await vscode.commands.executeCommand("skillStudio.open");
    if (result !== "view-ready") {
      const status = await vscode.commands.executeCommand("skillStudio.status");
      throw new Error(`SKILL Studio view did not resolve. open=${String(result)}, status=${String(status)}`);
    }

    const status = await vscode.commands.executeCommand("skillStudio.status");
    if (status !== "view-ready") {
      throw new Error(`Unexpected SKILL Studio view status: ${String(status)}`);
    }
  });
});
