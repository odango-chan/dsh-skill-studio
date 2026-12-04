import { runTests, downloadAndUnzipVSCode } from "@vscode/test-electron";
import { mkdir } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

// Some agent/CI shells export ELECTRON_RUN_AS_NODE=1. The Electron binary that
// @vscode/test-electron launches would then run as plain Node and reject all
// VS Code flags ("bad option: --no-sandbox"), or treat the workspace argument as
// a script to require. Strip it so the Desktop window really starts.
delete process.env.ELECTRON_RUN_AS_NODE;

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const workspace = resolve(root, "test/desktop/workspace");
await mkdir(workspace, { recursive: true });

const version = process.env.VSCODE_TEST_VERSION || "stable";
const vscodeExecutablePath = await downloadAndUnzipVSCode(version);

try {
  await runTests({
    vscodeExecutablePath,
    extensionDevelopmentPath: root,
    extensionTestsPath: resolve(root, "test/desktop/suite/index.js"),
    launchArgs: [
      workspace,
      "--disable-workspace-trust",
      "--skip-welcome",
      "--skip-release-notes",
      "--disable-crash-reporter",
    ],
  });
} catch (error) {
  console.error("Desktop extension host tests failed.");
  console.error(error);
  process.exit(1);
}

process.stdout.write("Desktop extension host tests passed.\n");
