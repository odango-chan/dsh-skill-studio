import { runTests, downloadAndUnzipVSCode } from "@vscode/test-electron";
import { access, mkdir, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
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

// @vscode/test-electron 2.5.x resolves the macOS launcher as
// ".../Visual Studio Code.app/Contents/MacOS/Electron", but current stable
// builds ship ".../Contents/MacOS/Code". Launching the missing path fails with
// spawn ENOENT, which looks like a test failure instead of a launcher mismatch.
// Resolve the sibling executable that actually exists so the Desktop host test
// runs on macOS as well; other platforms keep the library-provided path.
async function resolveDesktopExecutable(executablePath) {
  if (process.platform !== "darwin") return executablePath;
  try {
    await access(executablePath);
    return executablePath;
  } catch {
    const directory = dirname(executablePath);
    for (const candidate of ["Code", "Electron"]) {
      const candidatePath = resolve(directory, candidate);
      try {
        await access(candidatePath);
        return candidatePath;
      } catch {
        // Try the next known launcher name.
      }
    }
    return executablePath;
  }
}

const vscodeExecutablePath = await resolveDesktopExecutable(await downloadAndUnzipVSCode(version));

const launchArgs = [
  workspace,
  "--disable-workspace-trust",
  "--skip-welcome",
  "--skip-release-notes",
  "--disable-crash-reporter",
];

// VS Code's instance IPC socket must fit the 103-character macOS Unix socket
// limit. @vscode/test-electron defaults the profile to <cwd>/.vscode-test, so a
// deep checkout makes VS Code fail with "listen EINVAL ...-main.sock" before any
// test starts. Give macOS a short temp profile instead; Linux/Windows keep the
// library defaults that CI already uses.
if (process.platform === "darwin") {
  const profileRoot = await mkdtemp(resolve(tmpdir(), "skill-studio-vscode-"));
  launchArgs.push(
    `--user-data-dir=${resolve(profileRoot, "user-data")}`,
    `--extensions-dir=${resolve(profileRoot, "extensions")}`,
  );
}

try {
  await runTests({
    vscodeExecutablePath,
    extensionDevelopmentPath: root,
    extensionTestsPath: resolve(root, "test/desktop/suite/index.js"),
    launchArgs,
  });
} catch (error) {
  console.error("Desktop extension host tests failed.");
  console.error(error);
  process.exit(1);
}

process.stdout.write("Desktop extension host tests passed.\n");
