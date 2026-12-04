import { readFile, access, stat } from "node:fs/promises";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const manifest = JSON.parse(await readFile(resolve(root, "package.json"), "utf8"));

const NODE_ENTRY = "./dist/node/extension.js";
const WEB_ENTRY = "./dist/web/extension.js";

function fail(message) {
  throw new Error(message);
}

// A Desktop install runs the Node `main` entry in the local extension host.
// A VSIX without `main` is a web-only extension; if such an extension also
// pins `extensionKind: ["ui"]`, VS Code Desktop assigns it to the Node host
// anyway, where nothing is loaded. That was the endless-spinner bug, so both
// entries are mandatory and extensionKind must stay unspecified.
if (manifest.main !== NODE_ENTRY) fail(`package.json must point "main" at ${NODE_ENTRY}.`);
if (manifest.browser !== WEB_ENTRY) fail(`package.json must point "browser" at ${WEB_ENTRY}.`);
if (manifest.extensionKind) {
  fail(
    'Do not declare "extensionKind". VS Code deduces it from "main" + "browser"; ' +
      'pinning ["ui"] moves the extension into the Node host with no entry point and the view never renders.',
  );
}
if (!/^\d+\.\d+\.\d+$/.test(manifest.version)) fail("package.json version must be a plain semver version.");

// The POC only renders a local view. It must stay usable in Restricted Mode and
// in virtual workspaces (vscode.dev), otherwise VS Code hides the whole
// extension in those windows.
if (manifest.capabilities?.untrustedWorkspaces?.supported !== true) {
  fail('capabilities.untrustedWorkspaces.supported must be true; otherwise VS Code disables the extension in Restricted Mode.');
}
if (manifest.capabilities?.virtualWorkspaces?.supported !== true) {
  fail("capabilities.virtualWorkspaces.supported must be true so the Web target keeps loading.");
}

if (!manifest.contributes?.viewsContainers?.activitybar?.some((view) => view.id === "skillStudio")) {
  fail("SKILL Studio Activity Bar container is missing.");
}
if (!manifest.contributes?.views?.skillStudio?.some((view) => view.id === "skillStudio.welcome" && view.type === "webview")) {
  fail("SKILL Studio webview view is missing.");
}

for (const command of ["skillStudio.open", "skillStudio.status", "skillStudio.showDiagnostics", "skillStudio.retryView"]) {
  if (!manifest.contributes?.commands?.some((entry) => entry.command === command)) {
    fail(`Command ${command} is not contributed.`);
  }
  if (!manifest.activationEvents?.includes(`onCommand:${command}`)) {
    fail(`Activation event onCommand:${command} is missing.`);
  }
}
if (!manifest.activationEvents?.includes("onView:skillStudio.welcome")) {
  fail("Activation event onView:skillStudio.welcome is missing.");
}

// esbuild replaces the define in the non-minified bundle as `true ? "node" :
// "source"`, so the bundled entry kind is visible without executing the code.
const ENTRY_MARKERS = {
  node: 'true ? "node" : "source"',
  web: 'true ? "web" : "source"',
};

for (const [label, entry, kind] of [
  ["Node", NODE_ENTRY, "node"],
  ["Web", WEB_ENTRY, "web"],
]) {
  const entryPath = resolve(root, entry);
  await access(entryPath).catch(() => fail(`The bundled ${label} entry ${entry} does not exist. Run "npm run build".`));
  const { size } = await stat(entryPath);
  if (size < 1024) fail(`The bundled ${label} entry ${entry} looks empty (${size} bytes).`);
  const bundle = await readFile(entryPath, "utf8");
  for (const marker of ["skillStudio.welcome", "provider.registered", "extension.activation.started"]) {
    if (!bundle.includes(marker)) fail(`The ${label} bundle ${entry} is missing the "${marker}" marker.`);
  }
  if (!bundle.includes(ENTRY_MARKERS[kind])) {
    fail(
      `The ${label} bundle ${entry} is missing its "${ENTRY_MARKERS[kind]}" build marker; check the esbuild --define flag.`,
    );
  }
  for (const [otherKind, marker] of Object.entries(ENTRY_MARKERS)) {
    if (otherKind !== kind && bundle.includes(marker)) {
      fail(`The ${label} bundle ${entry} was built with the ${otherKind} entry marker; the entries are swapped.`);
    }
  }
}

const ignoreRules = await readFile(resolve(root, ".vscodeignore"), "utf8");
const rules = ignoreRules.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
for (const rule of rules) {
  const pattern = rule.startsWith("!") ? rule.slice(1) : rule;
  const targetsDist =
    pattern === "dist" ||
    pattern.startsWith("dist/") ||
    pattern.startsWith("dist*");
  if (!targetsDist) continue;
  // Only the bundled test output may be excluded from the VSIX; any other
  // dist rule risks shipping a VSIX without an entry point (e.g. "dist/node").
  const testOutputOnly = /^dist\/[^/*]+\/test(\/|$)/.test(pattern);
  if (!testOutputOnly) {
    fail(`.vscodeignore must not exclude bundled entries (found rule "${rule}").`);
  }
}

await access(resolve(root, "resources/skill-studio.svg")).catch(() => fail("The Activity Bar icon resources/skill-studio.svg is missing."));

process.stdout.write(
  `Manifest checks passed: version ${manifest.version}, main ${NODE_ENTRY}, browser ${WEB_ENTRY}, no pinned extensionKind.\n`,
);
