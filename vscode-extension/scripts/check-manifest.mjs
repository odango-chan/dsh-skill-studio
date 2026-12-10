import { readFile, access, stat } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const manifest = JSON.parse(await readFile(resolve(root, "package.json"), "utf8"));

/** Synchronous read helper for the small bundle-marker checks below. */
function readFileSyncSafe(file) {
  try {
    return readFileSync(file, "utf8");
  } catch {
    return "";
  }
}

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

// The welcome view renders locally and the Web entry explains its limitation, so
// the extension stays usable in Restricted Mode and in virtual workspaces.
if (manifest.capabilities?.untrustedWorkspaces?.supported !== true) {
  fail('capabilities.untrustedWorkspaces.supported must be true; otherwise VS Code disables the extension in Restricted Mode.');
}
if (manifest.capabilities?.virtualWorkspaces?.supported !== true) {
  fail("capabilities.virtualWorkspaces.supported must be true so the Web target keeps loading.");
}

// `autoStartCommand` is a path to an executable the extension spawns. A workspace
// must never be able to point the extension at a binary through
// `.vscode/settings.json`, so the setting is machine-scoped; the extension also
// refuses to start it while the workspace is in Restricted Mode.
const AUTO_START_COMMAND = "skillStudio.dshChat.autoStartCommand";
const autoStartCommand = manifest.contributes?.configuration?.properties?.[AUTO_START_COMMAND];
if (!autoStartCommand) fail(`The configuration property ${AUTO_START_COMMAND} is missing.`);
if (autoStartCommand.scope !== "machine") {
  fail(
    `The configuration property ${AUTO_START_COMMAND} must declare "scope": "machine"; ` +
      "otherwise a cloned workspace's .vscode/settings.json could choose the executable the extension spawns.",
  );
}

// The DSH Chat must live where the product promises it: the Secondary Side Bar
// (the right side bar), not a third editor column and not the Activity Bar.
if (!manifest.contributes?.viewsContainers?.activitybar?.some((view) => view.id === "skillStudio")) {
  fail("SKILL Studio Activity Bar container is missing.");
}
const secondary = manifest.contributes?.viewsContainers?.secondarySidebar;
if (!Array.isArray(secondary) || !secondary.some((view) => view.id === "skillStudioDshChat")) {
  fail("The DSH Chat Secondary Side Bar container is missing.");
}
if (!manifest.contributes?.views?.skillStudio?.some((view) => view.id === "skillStudio.welcome" && view.type === "webview")) {
  fail("SKILL Studio welcome webview view is missing.");
}
if (
  !manifest.contributes?.views?.skillStudioDshChat?.some(
    (view) => view.id === "skillStudio.dshChat" && view.type === "webview",
  )
) {
  fail("The DSH Chat webview view is missing from the Secondary Side Bar container.");
}

const COMMANDS = [
  "skillStudio.open",
  "skillStudio.status",
  "skillStudio.showDiagnostics",
  "skillStudio.retryView",
  "skillStudio.openDshChat",
  "skillStudio.restoreDshChat",
  "skillStudio.reconnectDshChat",
  "skillStudio.restartDsh",
  "skillStudio.startDsh",
  "skillStudio.stopDsh",
  "skillStudio.openDshChatInBrowser",
  "skillStudio.dshChatDiagnostics",
  "skillStudio.applySkillStudioThemeLight",
  "skillStudio.applySkillStudioThemeDark",
  "skillStudio.applySkillStudioFileIcons",
  "skillStudio.showThemeSyncDiagnostics",
];
for (const command of COMMANDS) {
  if (!manifest.contributes?.commands?.some((entry) => entry.command === command)) {
    fail(`Command ${command} is not contributed.`);
  }
  if (!manifest.activationEvents?.includes(`onCommand:${command}`)) {
    fail(`Activation event onCommand:${command} is missing.`);
  }
}
for (const view of ["skillStudio.welcome", "skillStudio.dshChat"]) {
  if (!manifest.activationEvents?.includes(`onView:${view}`)) {
    fail(`Activation event onView:${view} is missing.`);
  }
}

// ---------------------------------------------------------------- theme surface
//
// One extension ships the whole SKILL Studio surface: both color themes, the file
// icon theme, the Markdown preview style and the DSH Chat. VS Code reads each
// `contributes` key through its own extension point, so the combination is legal
// (proven against the built-in `copilot`, `references-view`, `theme-defaults` and
// `js-debug` manifests). Splitting the theme into a second VSIX would mean two
// install entries and two theme asset sources for no user-visible benefit.
const THEME_UI_VALUES = ["vs", "vs-dark", "hc-black", "hc-light"];
const themes = manifest.contributes?.themes;
if (!Array.isArray(themes) || themes.length !== 2) {
  fail("The extension must contribute exactly two colour themes (SKILL Studio Light and SKILL Studio Dark).");
}
const themeIds = themes.map((theme) => theme.id);
for (const expected of ["SKILL Studio Light", "SKILL Studio Dark"]) {
  if (!themeIds.includes(expected)) fail(`Colour theme "${expected}" is not contributed.`);
}
for (const theme of themes) {
  if (!theme.path) fail(`Colour theme "${theme.id}" has no path.`);
  if (!THEME_UI_VALUES.includes(theme.uiTheme)) {
    fail(`Colour theme "${theme.id}" has an invalid uiTheme "${theme.uiTheme}".`);
  }
  const file = resolve(root, theme.path);
  await access(file).catch(() => fail(`Colour theme file ${theme.path} is missing.`));
  const document = JSON.parse(await readFile(file, "utf8"));
  if (!Array.isArray(document.tokenColors) && typeof document.tokenColors !== "object") {
    fail(`Colour theme ${theme.path} has no tokenColors.`);
  }
  if (!document.colors || typeof document.colors !== "object") {
    fail(`Colour theme ${theme.path} has no colors.`);
  }
  // A historical CA-SL authoring vocabulary must not survive as theme tokens: no
  // language in VS Code emits those selectors, so keeping them would freeze a
  // retired spec.
  for (const name of Object.keys(document.semanticTokenColors ?? {})) {
    if (/^skill[A-Z]/u.test(name)) fail(`Colour theme ${theme.path} still declares the obsolete semantic token "${name}".`);
  }
  for (const key of Object.keys(document.colors)) {
    if (key.startsWith("statusBar.offline")) {
      fail(`Colour theme ${theme.path} uses the Theia-only colour id "${key}"; VS Code spells it statusBarItem.offline*.`);
    }
  }
}

// The light and dark themes must be a matched pair, so switching is coherent.
const [lightColors, darkColors] = await Promise.all(
  themes.map(async (theme) => Object.keys(JSON.parse(await readFile(resolve(root, theme.path), "utf8")).colors).sort()),
);
if (JSON.stringify(lightColors) !== JSON.stringify(darkColors)) {
  fail("The SKILL Studio Light and Dark themes must cover the same colour ids.");
}

const iconThemes = manifest.contributes?.iconThemes;
if (!Array.isArray(iconThemes) || iconThemes.length !== 1) {
  fail("The extension must contribute exactly one file icon theme.");
}
if (!iconThemes[0].id) fail("The file icon theme needs an id.");
await access(resolve(root, iconThemes[0].path)).catch(() => fail(`Icon theme ${iconThemes[0].path} is missing.`));
const iconDocument = JSON.parse(await readFile(resolve(root, iconThemes[0].path), "utf8"));
const iconRoot = dirname(resolve(root, iconThemes[0].path));
for (const [id, definition] of Object.entries(iconDocument.iconDefinitions ?? {})) {
  const file = resolve(iconRoot, definition.iconPath);
  await access(file).catch(() => fail(`Icon "${id}" points at a missing file: ${definition.iconPath}`));
}

const previewStyles = manifest.contributes?.["markdown.previewStyles"];
if (!Array.isArray(previewStyles) || previewStyles.length === 0) {
  fail('The Markdown preview style must be contributed through "markdown.previewStyles", not only shipped.');
}
for (const style of previewStyles) {
  await access(resolve(root, style)).catch(() => fail(`Markdown preview style ${style} is missing.`));
  const css = await readFile(resolve(root, style), "utf8");
  if (/color-scheme\s*:\s*light/u.test(css.replace(/\/\*[\s\S]*?\*\//gu, ""))) {
    fail(`Markdown preview style ${style} pins the document to the light colour scheme.`);
  }
}

// Applying the theme must be opt-in: no configurationDefault may force it.
if (manifest.contributes?.configurationDefaults?.["workbench.colorTheme"] !== undefined) {
  fail("The extension must not force its colour theme through configurationDefaults.");
}
if (manifest.contributes?.configurationDefaults?.["workbench.iconTheme"] !== undefined) {
  fail("The extension must not force its file icon theme through configurationDefaults.");
}

// A default keybinding is part of the unified Chat entry.
const keybindings = manifest.contributes?.keybindings ?? [];
if (!keybindings.some((binding) => binding.command === "skillStudio.openDshChat")) {
  fail("skillStudio.openDshChat needs a default keybinding for the unified Chat entry.");
}
// The view title bar must stay empty: the Chat shell has no header of its own and
// reconnect/browser/diagnostics are Command Palette commands now. Re-adding a
// view/title entry would put the duplicate status/actions back on the DSH panel.
const viewTitle = manifest.contributes?.menus?.["view/title"] ?? [];
if (viewTitle.some((item) => String(item.when ?? "").includes("skillStudio.dshChat"))) {
  fail('The DSH Chat view must not contribute "view/title" actions; they duplicate the shell buttons this remediation removed.');
}
// A contributed command is in the Command Palette by default; a `when: true`
// entry is redundant at best and can only drift from the command list.
const commandPalette = manifest.contributes?.menus?.commandPalette ?? [];
for (const item of commandPalette) {
  if (item.when === true || item.when === "true") {
    fail(`The redundant Command Palette entry for ${item.command} (when: true) must be removed; contributed commands show there by default.`);
  }
}
// Markdown preview is supplied by the built-in Markdown extension. This manifest
// must not duplicate its editor/title action or add a second preview surface.
const editorTitle = manifest.contributes?.menus?.["editor/title"] ?? [];
for (const item of editorTitle) {
  if (/markdown|preview/iu.test(String(item.command ?? ""))) {
    fail(`Do not duplicate the built-in Markdown preview action (found editor/title entry ${item.command}).`);
  }
}

// The launcher, the instance manager and the theme modules must be in the bundle
// too: a Node bundle that lost them would still render a frame that never starts
// its own host and never follows VS Code.
const NODE_MODULE_MARKERS = [
  "dsh-auth-",
  "__DSH_BOOT__",
  "dsh web:",
  "themeKind",
  "--dsw-alias-bg-base",
  // Ownership and isolation: the extension must run its own isolated instance per
  // window and prove ownership before adopting one.
  "DSH_SKILL_STUDIO_OWNER",
  "DSH_SKILL_STUDIO_INSTANCE",
  "processCreationTime",
  "commandFingerprint",
  "from-default-profile",
  "credentials-local",
  "reap-instance.ps1",
  // The cross-process per-instance claim shared by the Extension Host and the
  // detached reaper (Issue #25), and its fail-closed/unproven state.
  "claim-instance.ps1",
  "skill-studio-instance-claim-",
  "cleanup-pending",
  // PowerShell probes must force UTF-8 stdout so non-ASCII paths survive the
  // Node execFile boundary (CJK user profiles).
  "OutputEncoding",
  // The adapter's access boundary: browser-set fetch metadata plus the per-start
  // header secret. A bundle that lost either would proxy unauthenticated clients.
  "sec-fetch-site",
  "x-skill-studio-adapter",
  "skill-studio/theme",
  // The theme payload contract and the companion deployment.
  "schemaVersion",
  "cordis.patch.yml",
  // Fail-closed theme gating and the verified stop path for a restored instance.
  "themeSyncActive",
  "unsupported-dsh",
  "stopped-verified",
  // The verified-stop policy (probe -> kill|cleanup|leave) and the workspace-trust
  // gate around the machine-scoped autoStartCommand.
  "stopVerified",
  "janitorDecision",
  "workspace-restricted",
  // Retracting an applied palette must travel on the unified clear message type.
  "theme-clear",
];

// esbuild replaces the define in the non-minified bundle as `true ? "node" :
// "source"`, so the bundled entry kind is visible without executing the code.
const ENTRY_MARKERS = {
  node: 'true ? "node" : "source"',
  web: 'true ? "web" : "source"',
};

/** Node modules the Web bundle must never reference. */
const WEB_FORBIDDEN = ["node:http", "node:net", "node:crypto", "node:child_process", "node:fs"];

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
  if (kind === "web") {
    for (const forbidden of WEB_FORBIDDEN) {
      if (bundle.includes(`require("${forbidden}")`) || bundle.includes(`from "${forbidden}"`)) {
        fail(`The Web bundle ${entry} references ${forbidden}; the Web Worker host has no Node runtime.`);
      }
    }
  }
}

// The Node bundle must really contain the DSH adapter, the launcher and the
// appearance bridge: a Node build that lost them would render a right sidebar
// that never starts a host and never follows VS Code.
const nodeBundle = await readFile(resolve(root, NODE_ENTRY), "utf8");
for (const marker of NODE_MODULE_MARKERS) {
  if (!nodeBundle.includes(marker)) fail(`The Node bundle ${NODE_ENTRY} is missing the marker "${marker}".`);
}
// The Web bundle must not carry the Node-only subsystems: it cannot run them, and
// shipping them would mean two behaviours in one package.
for (const marker of ["SameSite=Strict", "dsh web:", "overrideTokens", "node:child_process"]) {
  if (readFileSyncSafe(resolve(root, WEB_ENTRY)).includes(marker)) {
    fail(`The Web bundle ${WEB_ENTRY} must not contain the Desktop-only marker "${marker}".`);
  }
}

// The theme bridge companion is what lets an extension-started DSH host use the
// official `ctx.theme` service. It ships as five files that must stay together
// and must not be excluded from the VSIX: without them the auto-started host
// falls back to the custom-property path.
const ignoreRulesText = await readFile(resolve(root, ".vscodeignore"), "utf8");
const COMPANION = [
  "dsh-companion/package.json",
  "dsh-companion/index.js",
  "dsh-companion/client.js",
  "dsh-companion/contract.cjs",
  "dsh-companion/cordis.patch.yml",
];
for (const file of COMPANION) {
  await access(resolve(root, file)).catch(() => fail(`The theme bridge companion file ${file} is missing.`));
  const pattern = file.replaceAll("/", "\\/");
  if (ignoreRulesText.split(/\r?\n/u).some((line) => new RegExp(`^${pattern}$`, "u").test(line.trim()))) {
    fail(`.vscodeignore must not exclude the companion file ${file}.`);
  }
}
// The generated client template is source-only; shipping it would imply a second
// editable copy of the bundle.
if (ignoreRulesText.split(/\r?\n/u).some((line) => line.trim() === "dsh-companion/client.template.js")) {
  // expected: it is listed as excluded
} else {
  fail(".vscodeignore must exclude dsh-companion/client.template.js (source-only template).");
}
// The overlay must parse the way the DSH loader expects: a YAML sequence whose
// first document is the insert list. A comment-only preamble separated from the
// sequence by content the loader's reader rejects makes DSH fail to boot.
const overlay = await readFile(resolve(root, "dsh-companion/cordis.patch.yml"), "utf8");
if (!/^- insert:/mu.test(overlay)) fail("The companion overlay must begin its document with an `- insert:` sequence.");
if (!/name: \.\/index\.js/u.test(overlay)) {
  fail("The companion overlay must insert the directory-relative host half `./index.js`.");
}
// The client half must speak the module-loader contract and use the official API,
// not DOM styling, for colors.
const companionClient = await readFile(resolve(root, "dsh-companion/client.js"), "utf8");
for (const marker of ["__ModuleLoader__.load", "overrideTokens", "skill-studio/theme", "skill-studio/theme-clear"]) {
  if (!companionClient.includes(marker)) fail(`The companion client is missing the marker "${marker}".`);
}
// The companion listens for one clear command literal; the shell sends the same
// one (unit-tested). The retired "theme-reset" spelling had no receiver, so a
// disabled theme sync kept the last palette applied.
if (companionClient.includes("theme-reset")) {
  fail('The companion client still uses the retired "theme-reset" message; use "skill-studio/theme-clear".');
}
if (!nodeBundle.includes("skill-studio/theme-clear")) {
  fail('The Node bundle must carry the "skill-studio/theme-clear" message type so disabling theme sync retracts the palette.');
}
if (nodeBundle.includes("theme-reset")) {
  fail('The Node bundle still references the retired "theme-reset" message type.');
}
// It must never write DSH preferences: `setFontSize`/`setFontFamily` persist into
// the user's real DSH profile, which an embedding extension must not cause.
for (const forbidden of ["setFontSize(", "setFontFamily("]) {
  if (companionClient.includes(forbidden)) {
    fail(`The companion client must not call ${forbidden} — that writes a durable DSH user setting.`);
  }
}
// And it must refuse a top-level self-post: `window.parent === window` is the
// check that keeps a non-embedded page inert.
if (!companionClient.includes("window.parent !== window")) {
  fail("The companion client must require a real ancestor frame, not just event.source === window.parent.");
}
// The companion must validate the payload contract (schema, source, revision,
// known fields) and restore DSH's native theme on dispose. Font cleanup must be
// the ownership snapshot/restore path, never an unconditional delete of DSH's
// own presenter variables.
for (const marker of ["SCHEMA_VERSION", "stale-revision", "schemaVersion", "fontOwnership", "restoreFonts", "theme-bridge-ready"]) {
  if (!companionClient.includes(marker)) fail(`The companion client must validate the payload contract (missing "${marker}").`);
}
if (companionClient.includes("clearFonts")) {
  fail("The companion client must not keep the retired unconditional clearFonts() cleanup path.");
}
if (!companionClient.includes("getPropertyPriority")) {
  fail("The companion client must snapshot the original font priority before overriding it.");
}
// The nonce must come from the supported Host→page channel when DSH does not
// deliver the Loader row config to the client half.
if (!companionClient.includes("dshSkillStudioThemeBridgeNonce")) {
  fail("The companion client must read the index-injected per-instance nonce global.");
}
// P2-07 / P3-02: every inbound frame message — the apply request AND the clear
// request — must pass the same envelope validation before it can touch the
// theme, and the expected parent origin must come from the browser's ancestor
// record (`location.ancestorOrigins`), never from the message's own declaration.
// Managed mode is fail-closed when no nonce was configured.
for (const marker of ["validateEnvelope", "nonce-unconfigured", "refused", "trustedParentOrigin", "origin-unverifiable", "ancestorOrigins"]) {
  if (!companionClient.includes(marker)) {
    fail(`The companion client must gate apply and clear through the shared envelope validation (missing "${marker}").`);
  }
}
// A bypass would look like the old dispatch: a clear branch reached without the
// envelope check. The listener must resolve the browser-anchored origin and call
// the validator before either dispatch branch.
{
  const envelopeCall = companionClient.indexOf("const envelope = validateEnvelope(data, expectedNonce, expectedParentOrigin)");
  const trustedCall = companionClient.indexOf("trustedParentOrigin();");
  const clearDispatch = companionClient.indexOf("data.type === CLEAR_TYPE");
  const applyDispatch = companionClient.indexOf("applyTheme(data)");
  if (!(envelopeCall >= 0 && trustedCall >= 0 && trustedCall < envelopeCall && clearDispatch > envelopeCall && applyDispatch > envelopeCall)) {
    fail("The companion client listener must resolve the browser ancestor origin and validate the envelope before dispatching a message type.");
  }
}
// P2-08: the per-instance nonce authenticates frame messages, so its generator
// must use a CSPRNG and never Math.random. Web Crypto is required because the
// extension ships a Web Worker target where `node:crypto` does not exist.
const diagnosticsSource = await readFile(resolve(root, "diagnostics.js"), "utf8");
if (/Math\.random\s*\(/u.test(diagnosticsSource)) {
  fail("diagnostics.js must not use Math.random for the message nonce; use the platform CSPRNG.");
}
for (const marker of ["getRandomValues", "NONCE_BYTES"]) {
  if (!diagnosticsSource.includes(marker)) {
    fail(`diagnostics.js must generate the nonce from a cryptographically secure source (missing "${marker}").`);
  }
}
// Its package version is the deployment version the extension checks before using
// it; the two are shipped together, so they must not drift.
const companionManifest = JSON.parse(await readFile(resolve(root, "dsh-companion/package.json"), "utf8"));
if (companionManifest.version !== manifest.version) {
  fail(
    `The companion version ${companionManifest.version} must equal the extension version ${manifest.version}; ` +
      "the extension fails closed when they differ.",
  );
}

// The theme definition has exactly ONE source: `dsh-companion/contract.cjs`.
// The VS Code side consumes the generated `theme/dsh-theme-contract.cjs` copy
// (never hand-edited — `build-theme.mjs --check` enforces byte equality) and the
// shipped client bundle inlines the same contract. This keeps the VS Code
// extension an integrator instead of a second palette owner (Issue #19).
const contractSource = await readFile(resolve(root, "dsh-companion/contract.cjs"), "utf8");
const contractCopy = await readFile(resolve(root, "theme/dsh-theme-contract.cjs"), "utf8").catch(() =>
  fail("The generated theme contract theme/dsh-theme-contract.cjs is missing. Run `npm run build:theme`."),
);
if (contractCopy !== contractSource) {
  fail(
    "theme/dsh-theme-contract.cjs is not the generated copy of dsh-companion/contract.cjs; " +
      "run `npm run build:theme` and never hand-edit the copy.",
  );
}
{
  const require = createRequire(import.meta.url);
  const themeContract = require(resolve(root, "theme/dsh-theme-contract.cjs"));
  if (!Array.isArray(themeContract.TOKEN_RULES) || themeContract.TOKEN_RULES.length < 60) {
    fail("The DSH Theme contract must define the full token-rule set (>= 60 rules).");
  }
  if (!Array.isArray(themeContract.DSH_TOKEN_NAMES) || themeContract.DSH_TOKEN_NAMES.length < 150) {
    fail("The DSH Theme contract must carry the verified DSH 0.2.2-rc.5 allow-list (>= 150 names).");
  }
  for (const forbidden of ["--dsw-alias-scrollbar-thumb-l1", "--dsw-alias-scrollbar-thumb-hover-l1"]) {
    if (themeContract.DSH_TOKEN_NAMES.includes(forbidden)) {
      fail(`The allow-list contains the nonexistent token ${forbidden}; scrollbar overrides would be inert.`);
    }
  }
  if (!companionClient.includes("standaloneOverrides")) {
    fail("The shipped companion must apply its brand defaults standalone (no VS Code dependency).");
  }
  if (!companionClient.includes("contractVersion")) {
    fail("The shipped companion must expose the DSH Theme contract version for diagnostics.");
  }
}

// Appearance must come from the official DSH theme service only. No DOM/CSS
// injection into the DSH document is allowed, so the bundle must not carry the
// retired injection helpers.
for (const forbidden of ["injectFrameHtml", "data-skill-studio-boot", "discoverDshHost", "__dshSkillStudioThemeAgent"]) {
  if (nodeBundle.includes(forbidden)) {
    fail(`The Node bundle still references the retired appearance path "${forbidden}".`);
  }
}

// The reaper that cleans up a closed window's own instance ships as a resource
// (scripts/ is excluded from the VSIX) and must not be ignored.
await access(resolve(root, "resources/reap-instance.ps1")).catch(() => fail("The instance reaper resources/reap-instance.ps1 is missing."));
if (ignoreRulesText.split(/\r?\n/u).some((line) => /^resources\/(?:\*\*|\*|reap-instance\.ps1)$/u.test(line.trim()))) {
  fail(".vscodeignore must not exclude resources/reap-instance.ps1.");
}
const reaperSource = await readFile(resolve(root, "resources/reap-instance.ps1"), "utf8");
for (const marker of ["dormant", "processCreationTime", "executablePath", "taskkill"]) {
  if (!reaperSource.includes(marker)) fail(`The instance reaper is missing its "${marker}" guard.`);
}
// A record without a creation time must never be killed (the old script skipped the
// comparison when the field was empty and killed on PID alone).
if (!reaperSource.includes("-not $record.processCreationTime")) {
  fail("The instance reaper must refuse to kill when the record has no processCreationTime.");
}
// The reaper must coordinate through the same kernel named mutex as the Extension
// Host and re-read the record after acquiring it (Issue #25 MAJOR-01), and must not
// treat a kill exit code as proof of exit (MAJOR-02).
for (const marker of [
  "skill-studio-instance-claim-",
  "System.Threading.Mutex",
  "WaitOne",
  "AbandonedMutexException",
  "postclaim",
  "cleanup-pending",
  "process-missing-or-recycled",
  // Records are Node-written BOM-less UTF-8; the reaper must not decode them with
  // the ANSI code page (non-ASCII instance paths would corrupt the identity).
  "System.Text.Encoding]::UTF8",
]) {
  if (!reaperSource.includes(marker)) fail(`The instance reaper is missing its "${marker}" claim/stop contract.`);
}
// The Node side holds the same mutex through the shipped helper.
await access(resolve(root, "resources/claim-instance.ps1")).catch(() =>
  fail("The claim helper resources/claim-instance.ps1 is missing."),
);
if (ignoreRulesText.split(/\r?\n/u).some((line) => /^resources\/(?:\*\*|\*|claim-instance\.ps1)$/u.test(line.trim()))) {
  fail(".vscodeignore must not exclude resources/claim-instance.ps1.");
}

const ignoreRules = await readFile(resolve(root, ".vscodeignore"), "utf8");
const rules = ignoreRules.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
for (const rule of rules) {
  const pattern = rule.startsWith("!") ? rule.slice(1) : rule;
  const targetsDist = pattern === "dist" || pattern.startsWith("dist/") || pattern.startsWith("dist*");
  if (!targetsDist) continue;
  // Only the bundled test output may be excluded from the VSIX; any other
  // dist rule risks shipping a VSIX without an entry point (e.g. "dist/node").
  const testOutputOnly = /^dist\/[^/*]+\/test(\/|$)/.test(pattern);
  if (!testOutputOnly) {
    fail(`.vscodeignore must not exclude bundled entries (found rule "${rule}").`);
  }
}

await access(resolve(root, "resources/skill-studio.svg")).catch(() => fail("The Activity Bar icon resources/skill-studio.svg is missing."));
await access(resolve(root, "resources/dsh-chat.svg")).catch(() => fail("The DSH Chat icon resources/dsh-chat.svg is missing."));

process.stdout.write(
  `Manifest checks passed: version ${manifest.version}, main ${NODE_ENTRY}, browser ${WEB_ENTRY}, ` +
    `Secondary Side Bar container skillStudioDshChat, no pinned extensionKind.\n`,
);
