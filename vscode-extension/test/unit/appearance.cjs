#!/usr/bin/env node
/**
 * Unit tests for the appearance pipeline, the launcher, instance identity and the
 * contributed assets.
 *
 * Everything here runs in plain Node on CI without VS Code or a DSH installation.
 * OS interaction is injected (`exists`, `probeProcess`, `execFile`, `fs`), so the
 * Windows-only launcher and process-identity logic is tested on a POSIX runner
 * too — that cross-platform coverage is what keeps CI honest.
 */
"use strict";

const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const sync = require("../../theme/sync.js");
const launcher = require("../../chat/launcher.js");
const instances = require("../../chat/instances.js");
const { MESSAGE, renderShell } = require("../../chat/shell.js");

const root = path.resolve(__dirname, "..", "..");
const tests = [];
function test(name, fn) {
  tests.push({ name, fn });
}

/** A VS Code-like configuration reader backed by a plain object. */
function fakeConfiguration(values) {
  return (section) => ({
    get: (key, fallback) => {
      const full = section === "" ? key : `${section}.${key}`;
      return Object.hasOwn(values, full) ? values[full] : fallback;
    },
  });
}

/** A VS Code-like appearance for one theme kind. */
function appearance(values = {}, kind = sync.THEME_KIND.LIGHT, ui = {}) {
  return sync.readVsCodeAppearance({
    getConfiguration: fakeConfiguration(values),
    kind,
    uiFontFamily: ui.fontFamily ?? "Segoe UI",
    uiFontSizePx: ui.fontSizePx ?? 13,
  });
}

// ---------------------------------------------------------------- appearance

test("normalizes font lists the way the DSH client stores them", () => {
  assert.equal(sync.normalizeFontFamily("Consolas, 'Courier New', monospace"), '"Consolas", "Courier New", monospace');
  assert.equal(sync.normalizeFontFamily("Segoe UI"), '"Segoe UI"');
  assert.equal(sync.normalizeFontFamily(""), "");
  // Quotes/backslashes/control characters must never reach an inline style.
  assert.equal(sync.normalizeFontFamily('Evil";background:red'), '"Evil;background:red"');
  assert.ok(!sync.normalizeFontFamily("a\u0000b").includes("\u0000"));
});

test("clamps font sizes into the ranges DSH accepts", () => {
  assert.equal(sync.clampFontSize("text", 3), 10);
  assert.equal(sync.clampFontSize("text", 99), 22);
  assert.equal(sync.clampFontSize("code", 20), 16);
  assert.equal(sync.clampFontSize("terminal", 99), 20);
  assert.equal(sync.clampFontSize("text", Number.NaN), 14);
});

test("reads UI and editor fonts from different, correct sources", () => {
  const result = appearance(
    { "editor.fontFamily": "Consolas", "editor.fontSize": 18, "editor.fontWeight": "600", "editor.lineHeight": 1.5, "terminal.integrated.fontFamily": "Cascadia Mono" },
    sync.THEME_KIND.LIGHT,
    { fontFamily: "Segoe UI", fontSizePx: 13 },
  );
  // UI text is measured from the rendered workbench; code is the editor setting.
  assert.equal(result.fontFamilies.text, '"Segoe UI"');
  assert.equal(result.fontSizes.text, 13);
  assert.equal(result.fontFamilies.code, '"Consolas"');
  // 18 px exceeds the code range DSH accepts (10-16); it is clamped, never
  // forwarded raw.
  assert.equal(result.fontSizes.code, 16);
  assert.equal(result.fontWeight, "600");
  assert.equal(result.lineHeight, 1.5);
  assert.equal(result.fontFamilies.terminal, '"Cascadia Mono"');
  // A bogus weight/line-height must not be forwarded.
  assert.equal(sync.normalizeFontWeight("evil"), "");
  assert.equal(sync.normalizeFontWeight("700"), "700");
  assert.equal(sync.clampLineHeight(-4), 0);
});

test("derives the workbench UI size from window.zoomLevel when unmeasured", () => {
  const result = sync.readVsCodeAppearance({
    getConfiguration: fakeConfiguration({ "window.zoomLevel": 2 }),
    kind: sync.THEME_KIND.LIGHT,
    uiFontFamily: "",
    uiFontSizePx: null,
  });
  assert.equal(Math.round(result.uiFontSizePx), Math.round(13 * 1.2 ** 2));
  assert.equal(result.fontSizes.text, sync.clampFontSize("text", 13 * 1.2 ** 2));
});

test("classifies all four VS Code theme kinds for the payload contract", () => {
  assert.equal(sync.themeKindFor(sync.THEME_KIND.LIGHT), "light");
  assert.equal(sync.themeKindFor(sync.THEME_KIND.DARK), "dark");
  assert.equal(sync.themeKindFor(sync.THEME_KIND.HIGH_CONTRAST_DARK), "high-contrast");
  assert.equal(sync.themeKindFor(sync.THEME_KIND.HIGH_CONTRAST_LIGHT), "high-contrast-light");
  assert.equal(sync.isDarkKind(sync.THEME_KIND.HIGH_CONTRAST_DARK), true);
  assert.equal(sync.isDarkKind(sync.THEME_KIND.HIGH_CONTRAST_LIGHT), false);
});

test("builds light/dark token pairs for every alias token", () => {
  const result = sync.buildTokenOverrides({
    kind: sync.THEME_KIND.DARK,
    colors: { "editor.background": "#15171b", foreground: "#e6ebf2", "panel.border": "#2c313a" },
  });
  assert.equal(Object.keys(result).length, sync.TOKEN_MAP.length);
  for (const pair of Object.values(result)) {
    assert.equal(typeof pair.light, "string");
    assert.equal(typeof pair.dark, "string");
  }
  assert.deepEqual(result["--dsw-alias-bg-base"], { light: "#15171b", dark: "#15171b" });
  assert.deepEqual(result["--dsw-alias-label-primary"], { light: "#e6ebf2", dark: "#e6ebf2" });
});

test("high contrast prefers the contrast border over the ordinary one", () => {
  const result = sync.buildTokenOverrides({
    kind: sync.THEME_KIND.HIGH_CONTRAST_DARK,
    colors: { contrastBorder: "#6fc3df", "panel.border": "#2c313a", "editor.background": "#000000" },
  });
  assert.equal(result["--dsw-alias-border-l1"].light, "#6fc3df");
  // Components the mapping covers explicitly (menus, tool bars, bubbles, code
  // blocks, scrollbars, tooltips) are not silently missing from the override layer.
  for (const token of ["--dsw-specific-menu", "--dsw-specific-bubble", "--dsw-alias-markdown-code-block", "--dsw-alias-scrollbar-thumb-l1", "--dsw-alias-tooltip-bg", "--dsw-alias-button-tool-bar-fill"]) {
    assert.ok(result[token], `${token} must be mapped`);
  }
});

test("a theme whose button color equals its canvas keeps the brand accent", () => {
  const result = sync.buildTokenOverrides({
    kind: sync.THEME_KIND.LIGHT,
    colors: { "editor.background": "#ffffff", "button.background": "#ffffff" },
  });
  assert.equal(result["--dsw-alias-brand-primary"].light, sync.FALLBACK_COLORS.light.accent);
});

test("accepts configured extra tokens but refuses unsafe names and bare strings", () => {
  const result = sync.buildTokenOverrides({
    kind: sync.THEME_KIND.LIGHT,
    colors: {},
    extraTokens: {
      "--dsw-alias-custom": { light: "#111111", dark: "#eeeeee" },
      "--evil-token": { light: "#111111", dark: "#eeeeee" },
      "--dsw-specific-bare": "nope",
      "--dsw-alias-empty": { light: "", dark: "#eeeeee" },
    },
  });
  assert.deepEqual(result["--dsw-alias-custom"], { light: "#111111", dark: "#eeeeee" });
  assert.equal(result["--evil-token"], undefined);
  assert.equal(result["--dsw-specific-bare"], undefined);
  assert.equal(result["--dsw-alias-empty"], undefined);
});

test("the payload implements the schema contract", () => {
  const payload = sync.buildThemePayload({
    appearance: appearance({ "editor.background": "#15171b", foreground: "#e6ebf2", "editor.fontFamily": "Consolas" }, sync.THEME_KIND.DARK),
    colors: { "editor.background": "#15171b", foreground: "#e6ebf2", "panel.border": "#2c313a" },
  });
  assert.equal(payload.schemaVersion, "1.0");
  assert.equal(payload.source, "vscode");
  assert.equal(payload.themeKind, "dark");
  assert.equal(payload.revision, 1);
  assert.equal(payload.dark, true);
  assert.deepEqual(payload.colors.canvas, "#15171b");
  assert.deepEqual(payload.fonts.uiFamily, '"Segoe UI"');
  assert.deepEqual(payload.fonts.editorFamily, '"Consolas"');
  assert.equal(typeof payload.fonts.uiSize, "number");
  assert.equal(typeof payload.fonts.editorSize, "number");
  assert.ok(payload.fonts.editorWeight !== undefined);
  assert.ok(payload.fonts.editorLineHeight !== undefined);
  assert.equal(Object.keys(payload.tokens).length, sync.TOKEN_MAP.length);
});

test("never forwards fonts or sizes when followFontSize is off", () => {
  const payload = sync.buildThemePayload({
    appearance: appearance(),
    colors: {},
    followFontSize: false,
  });
  assert.equal(payload.fonts, null);
  assert.equal(payload.colors.canvas, sync.FALLBACK_COLORS.light.canvas);
});

test("the color probe reads every id the token map needs", () => {
  const expression = sync.colorProbeExpression();
  assert.ok(expression.includes("getComputedStyle"));
  assert.ok(sync.PROBED_COLOR_IDS.includes("editor.background"));
  assert.ok(sync.PROBED_COLOR_IDS.includes("contrastBorder"));
  assert.ok(sync.PROBED_COLOR_IDS.length > 30);
});

// ---------------------------------------------------------------- launcher

test("the launcher builds the documented managed-instance arguments", () => {
  const args = launcher.buildDshWebArgs({
    profile: "skillstudio",
    fromDefaultProfile: "web",
    patchPaths: ["C:\\ext\\companion\\cordis.patch.yml", "C:\\inst\\credentials.patch.yml"],
  });
  assert.deepEqual(args, [
    "--profile",
    "skillstudio",
    "--from-default-profile",
    "web",
    "--patch",
    "C:\\ext\\companion\\cordis.patch.yml",
    "--patch",
    "C:\\inst\\credentials.patch.yml",
    "--host",
    "127.0.0.1",
    "--no-open",
    "--port",
    "0",
  ]);
  // The loopback pin is part of the isolation guarantee, not a nicety.
  assert.ok(args.includes("127.0.0.1"));
  // No app argument may follow --port (a trailing `web` is rejected by DSH).
  assert.equal(args.indexOf("--port"), args.length - 2);
});

test("the launcher omits --from-default-profile once the profile exists", () => {
  const args = launcher.buildDshWebArgs({ profile: "skillstudio", fromDefaultProfile: null, patchPaths: [] });
  assert.ok(!args.includes("--from-default-profile"));
});

test("parses the one launch line dsh web prints", () => {
  const parsed = launcher.parseLaunchLine("noise\ndsh web: http://127.0.0.1:54511/?token=abcDEF123\nmore\n");
  assert.deepEqual(parsed, { url: "http://127.0.0.1:54511/?token=abcDEF123", port: 54511, token: "abcDEF123" });
  assert.equal(launcher.parseLaunchLine("nope"), null);
  assert.equal(launcher.parseLaunchLine("dsh web: ftp://127.0.0.1:1/?token=x"), null);
});

test("finds the installed DSH launcher and reports when none exists (path parsing follows the injected platform)", () => {
  const expectedCli = "C:\\Users\\u\\AppData\\Local\\Programs\\DeepSeek Harness\\resources\\runtime\\cli\\bin\\dsh.cmd";
  const found = launcher.findLauncher({
    platform: "win32",
    env: { LOCALAPPDATA: "C:\\Users\\u\\AppData\\Local", PATH: "" },
    home: "C:\\Users\\u",
    exists: (file) => file === expectedCli,
  });
  assert.ok(found, "a win32 launcher must be found even when the test host is POSIX");
  assert.equal(found.label, "dsh-desktop-cli");
  assert.equal(launcher.findLauncher({ platform: "win32", env: { LOCALAPPDATA: "C:\\nope", PATH: "" }, home: "C:\\nope", exists: () => false }), null);
  // A PATH entry is resolved with the platform's own extension rules.
  const onPath = launcher.findLauncher({
    platform: "win32",
    env: { PATH: "C:\\bin", PATHEXT: ".CMD" },
    home: "C:\\Users\\u",
    exists: (file) => file === "C:\\bin\\dsh.cmd",
  });
  assert.equal(onPath.command, "C:\\bin\\dsh.cmd");
});

test("quotes a Windows launcher verbatim so a path with spaces survives", () => {
  const spawnArgs = launcher.buildSpawnArgs({ command: "C:\\Program Files\\DSH\\dsh.cmd", args: [], label: "x" }, ["--profile", "skillstudio"], { platform: "win32" });
  assert.equal(spawnArgs.file.toLowerCase().endsWith("cmd.exe"), true);
  assert.deepEqual(spawnArgs.args.slice(0, 3), ["/d", "/s", "/c"]);
  assert.equal(spawnArgs.args[3], '""C:\\Program Files\\DSH\\dsh.cmd" --profile skillstudio"');
  assert.equal(spawnArgs.windowsVerbatimArguments, true);
  assert.equal(launcher.quoteForCmd("a b"), '"a b"');
  assert.equal(launcher.quoteForCmd("a&b"), '"a&b"');
});

test("never spawns a shell for a non-.cmd executable", () => {
  const spawnArgs = launcher.buildSpawnArgs({ command: "/usr/local/bin/dsh", args: [], label: "x" }, ["--profile", "skillstudio"], { platform: "linux" });
  assert.equal(spawnArgs.file, "/usr/local/bin/dsh");
  assert.deepEqual(spawnArgs.args, ["--profile", "skillstudio"]);
  assert.equal(spawnArgs.windowsVerbatimArguments, false);
});

// ---------------------------------------------------------------- instances

test("instance identity is a stable command fingerprint and workspace hash", () => {
  const left = instances.commandFingerprint({ launcher: "dsh.cmd", args: ["--profile", "skillstudio"] });
  const right = instances.commandFingerprint({ launcher: "dsh.cmd", args: ["--profile", "skillstudio"] });
  const other = instances.commandFingerprint({ launcher: "dsh.cmd", args: ["--profile", "other"] });
  assert.equal(left, right);
  assert.notEqual(left, other);
  assert.equal(instances.workspaceKey(["file:///a", "file:///b"]), instances.workspaceKey(["file:///b", "file:///a"]));
  assert.notEqual(instances.workspaceKey(["file:///a"]), instances.workspaceKey(["file:///b"]));
});

test("a PID alone is not an identity: creation time, executable and ownership all count", async () => {
  const record = {
    instanceId: "abc123",
    owner: instances.OWNER_ID,
    pid: 4242,
    processCreationTime: "2026-01-01T00:00:00.0000000Z",
    executablePath: "C:\\Windows\\System32\\cmd.exe",
    authority: "127.0.0.1:5555",
    port: 5555,
  };
  const correctProbe = async () => ({ pid: 4242, creationTime: record.processCreationTime, executablePath: record.executablePath });
  const otherProcess = async () => ({ pid: 4242, creationTime: "2026-06-06T06:06:06.0000000Z", executablePath: record.executablePath });
  const redeemOk = async () => ({ cookie: "dsh-auth-x=1", port: 5555, authority: "127.0.0.1:5555" });
  const redeemWrongPort = async () => ({ cookie: "dsh-auth-x=1", port: 6666, authority: "127.0.0.1:6666" });
  const redeemRejected = async () => null;

  assert.equal((await instances.verifyInstance(record, { probeProcess: correctProbe, redeem: redeemOk })).ok, true);
  assert.equal((await instances.verifyInstance({ ...record, owner: "someone-else" }, { probeProcess: correctProbe, redeem: redeemOk })).reason, "not-ours");
  assert.equal((await instances.verifyInstance(record, { probeProcess: otherProcess, redeem: redeemOk })).reason, "process-gone");
  assert.equal((await instances.verifyInstance(record, { probeProcess: correctProbe, redeem: redeemRejected })).reason, "launch-token-rejected");
  assert.equal((await instances.verifyInstance(record, { probeProcess: correctProbe, redeem: redeemWrongPort })).reason, "authority-mismatch");
});

test("the process probe parses the Windows CIM answer", async () => {
  const probe = async (command, args, options, callback) => {
    assert.equal(command, "powershell.exe");
    callback(null, "2026-01-01T00:00:00.0000000Z|C:\\Windows\\System32\\cmd.exe\r\n");
  };
  const result = await instances.probeWindowsProcess(4242, { execFile: probe, platform: "win32" });
  assert.deepEqual(result, { pid: 4242, creationTime: "2026-01-01T00:00:00.0000000Z", executablePath: "C:\\Windows\\System32\\cmd.exe" });
  const missing = async (command, args, options, callback) => callback(null, "MISSING\r\n");
  assert.equal(await instances.probeWindowsProcess(4242, { execFile: missing, platform: "win32" }), null);
  assert.equal(await instances.probeWindowsProcess(4242, { platform: "linux" }), null);
});

test("the registry persists, heartbeats and removes instance records", () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "skill-studio-registry-"));
  try {
    const registry = new instances.InstanceRegistry({ directory });
    const record = { instanceId: "one", owner: instances.OWNER_ID, state: "running", startedAt: "2026-01-01T00:00:00.000Z" };
    registry.save(record);
    assert.equal(registry.get("one").state, "running");
    const touched = registry.touch("one", { state: "running" });
    assert.ok(touched.heartbeatAt, "the heartbeat must be written");
    assert.equal(registry.list().length, 1);
    assert.equal(registry.remove("one"), true);
    assert.equal(registry.get("one"), null);
    // A corrupt record is ignored instead of crashing the extension.
    fs.writeFileSync(path.join(directory, "broken.json"), "{not json", "utf8");
    assert.equal(registry.list().length, 0);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test("only this window's instance, or a dormant one, is restorable", () => {
  const now = Date.parse("2026-01-01T00:10:00.000Z");
  const fresh = new Date(now - 5000).toISOString();
  const stale = new Date(now - 600000).toISOString();
  const base = { owner: instances.OWNER_ID, workspaceKey: "ws" };
  const liveOtherWindow = { ...base, instanceId: "a", windowId: "other", state: "running", heartbeatAt: fresh };
  const dormantMine = { ...base, instanceId: "b", windowId: "mine", state: "dormant", heartbeatAt: fresh };
  const dead = { ...base, instanceId: "c", windowId: "third", state: "running", heartbeatAt: stale };
  assert.equal(instances.classifyRecord(liveOtherWindow, { now, windowId: "mine" }), "ignore");
  assert.equal(instances.classifyRecord(dormantMine, { now, windowId: "mine" }), "adopt");
  assert.equal(instances.classifyRecord(dead, { now, windowId: "mine" }), "reap");
  assert.equal(instances.chooseRestorable([liveOtherWindow, dormantMine], { workspaceKey: "ws", windowId: "mine", now }).instanceId, "b");
});

// ------------------------------------------------------------------- shell

/** The shell options every shell test renders, so only the assertions differ. */
function shellOptions() {
  return {
    nonce: "abc123",
    cspSource: "vscode-webview://frame",
    version: "0.3.0",
    themeConfig: {
      schemaVersion: "1.0",
      source: "vscode",
      nonce: "abc123",
      followFontSize: true,
      tokenMap: sync.TOKEN_MAP,
      probedIds: sync.PROBED_COLOR_IDS,
      extraTokens: {},
      editorFamily: "Consolas",
      editorSizePx: 14,
      editorWeight: "400",
      editorLineHeight: 1.5,
    },
  };
}

test("the shell is only the DSH content area: no header, no persistent status", () => {
  const html = renderShell(shellOptions());
  // The remediation removed the 26px header and its status dot/label/buttons.
  assert.ok(!/<header[\s>]/u.test(html), "the shell must not render a <header>");
  for (const id of ['id="dot"', 'id="label"', 'id="retry"', 'id="browser"', 'id="diagnostics"']) {
    assert.equal(html.includes(id), false, `the shell must not render the removed status surface ${id}`);
  }
  // Connection state exists only in the overlay, which lives inside <main> over the
  // iframe region (the same place the DSH document renders) and is the only one.
  assert.ok(/<main>[\s\S]*?<iframe[^>]*id="frame"[\s\S]*?id="overlay"[\s\S]*?<\/main>/u.test(html), "the iframe and overlay must be children of <main>");
  assert.equal((html.match(/class="overlay"/gu) ?? []).length, 1, "there must be exactly one state surface");
  assert.equal((html.match(/class="spinner"/gu) ?? []).length, 1, "the connecting state keeps its spinner");
  assert.ok(html.includes('id="overlay-retry"'), "the error state keeps its in-content Retry button");
  // The frame is the whole content area: <main> flexes and the iframe fills it.
  assert.ok(/main \{[^}]*display: flex[^}]*\}/u.test(html), "main must fill the remaining content area");
  assert.ok(/iframe \{[^}]*width: 100%; height: 100%/u.test(html), "the iframe must fill main");
  // The security boundary is unchanged by the simplification.
  assert.ok(html.includes("default-src 'none'"), "the CSP must stay locked down");
  assert.ok(html.includes("frame-src http://127.0.0.1:*"), "only the loopback adapter may be framed");
  assert.ok(html.includes("script-src 'nonce-abc123'"), "the inline script must stay nonce-gated");
  assert.ok(!/script-src[^;]*https:/u.test(html), "no remote script may be allowed");
});

test("the shell resets the VS Code default webview body padding that cost 40px", () => {
  const html = renderShell(shellOptions());
  // VS Code injects `body { margin: 0; padding: 0 20px }` in @layer vscode-default;
  // the unlayered reset is what reclaims the width of the whole sidebar.
  assert.ok(/html, body \{ height: 100%; margin: 0; padding: 0; \}/u.test(html), "html/body must reset margin and padding");
  const rules = html.replace(/\/\*[\s\S]*?\*\//gu, "");
  assert.ok(!/body \{[^}]*padding: 0 20px/u.test(rules), "the shell must not keep the default side padding");
  assert.ok(!/(^|\n)\s*header\s*\{/u.test(rules), "the removed header styles must not come back");
});

test("the shell no longer sends the removed open-browser/diagnostics actions", () => {
  // Only the overlay Retry still talks to the host; browser/diagnostics are
  // Command Palette commands now.
  assert.equal(MESSAGE.RETRY, "retry");
  assert.equal(MESSAGE.OPEN_BROWSER, undefined);
  assert.equal(MESSAGE.DIAGNOSTICS, undefined);
  const html = renderShell(shellOptions());
  assert.ok(html.includes(`type: "${MESSAGE.RETRY}"`), "the overlay retry must still post the retry message");
  assert.ok(!html.includes("open-browser"), "no shell sender may remain for open-browser");
});

test("the shell payload carries the single-source token map and the schema fields", () => {
  const html = renderShell({
    nonce: "abc123",
    cspSource: "vscode-webview://frame",
    version: "0.3.0",
    themeConfig: {
      schemaVersion: "1.0",
      source: "vscode",
      nonce: "abc123",
      followFontSize: true,
      tokenMap: sync.TOKEN_MAP,
      probedIds: sync.PROBED_COLOR_IDS,
      extraTokens: {},
      editorFamily: "Consolas",
      editorSizePx: 14,
      editorWeight: "400",
      editorLineHeight: 1.5,
    },
  });
  for (const marker of ["schemaVersion", "revision", "themeKind", "high-contrast-light", "uiFamily", "editorFamily", "editorWeight", "editorLineHeight"]) {
    assert.ok(html.includes(marker), `the shell payload builder must speak "${marker}"`);
  }
  // The token map must come from the host instead of a second hardcoded list.
  assert.ok(html.includes("--dsw-alias-markdown-code-block-banner"), "the shell must receive the full token map");
  assert.ok(html.includes("--dsw-specific-menu"));
  // No appearance work may be done by injecting into the DSH document.
  assert.ok(!html.includes("data-skill-studio-boot"));
  assert.ok(!html.includes("skill-studio-theme-agent"));
});

test("the shell separates the measured UI font from the editor font", () => {
  const html = renderShell({
    nonce: "n",
    cspSource: "s",
    version: "0.3.0",
    themeConfig: {
      schemaVersion: "1.0",
      source: "vscode",
      nonce: "",
      followFontSize: true,
      tokenMap: sync.TOKEN_MAP,
      probedIds: sync.PROBED_COLOR_IDS,
      extraTokens: {},
      editorFamily: "Consolas",
      editorSizePx: 18,
      editorWeight: "700",
      editorLineHeight: 1.4,
    },
  });
  assert.ok(html.includes("--vscode-font-family"), "the UI family must be measured from the rendered workbench");
  assert.ok(html.includes("Consolas"), "the editor family must come from the editor setting");
  assert.ok(html.includes("18"), "the editor size must come from the editor setting");
});

// --------------------------------------------------------------- companion

test("the shipped companion is a real DSH client bundle with the official API", () => {
  const client = fs.readFileSync(path.join(root, "dsh-companion", "client.js"), "utf8");
  const manifest = JSON.parse(fs.readFileSync(path.join(root, "dsh-companion", "package.json"), "utf8"));
  const overlay = fs.readFileSync(path.join(root, "dsh-companion", "cordis.patch.yml"), "utf8");
  assert.ok(client.includes("window.__ModuleLoader__.load"));
  assert.ok(client.includes("overrideTokens"));
  assert.ok(client.includes("inject: [\"theme\"]"));
  assert.equal(manifest.dsh.client.platform, "web");
  assert.equal(manifest.version, JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8")).version);
  assert.ok(/^- insert:/mu.test(overlay));
  assert.ok(/name: \.\/index\.js/u.test(overlay));
  // Durable DSH settings must never be written by an embedding extension.
  assert.ok(!client.includes("setFontSize("));
  assert.ok(!client.includes("setFontFamily("));
});

test("the companion validates the payload contract and restores the native theme", () => {
  const client = fs.readFileSync(path.join(root, "dsh-companion", "client.js"), "utf8");
  for (const marker of ["SCHEMA_VERSION", "stale-revision", "unknown-field", "themeKind", "nonce", "clearFonts", "theme-bridge-ready", "revision"]) {
    assert.ok(client.includes(marker), `the companion must implement "${marker}"`);
  }
  // Disposal must retract every attribute/variable it set.
  for (const marker of ["removeAttribute(\"data-ds-dark-theme\")", "removeAttribute(\"data-ds-theme-source\")", "removeProperty(\"color-scheme\")"]) {
    assert.ok(client.includes(marker), `disposal must restore the native theme (missing ${marker})`);
  }
});

test("the instance reaper verifies identity before stopping anything", () => {
  const reaper = fs.readFileSync(path.join(root, "resources", "reap-instance.ps1"), "utf8");
  assert.ok(reaper.includes("dormant"), "it must only stop a dormant record");
  assert.ok(reaper.includes("processCreationTime"), "it must verify the process creation time");
  assert.ok(reaper.includes("taskkill"), "it must stop the verified process tree");
  assert.ok(reaper.includes("state -ne 'dormant'"), "an adopted instance must be left alone");
});

// ------------------------------------------------------------------ assets

test("the packaged themes are valid and a matched light/dark pair", () => {
  const themes = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8")).contributes.themes;
  assert.equal(themes.length, 2);
  const documents = themes.map((theme) => JSON.parse(fs.readFileSync(path.join(root, theme.path), "utf8")));
  const lightKeys = Object.keys(documents[0].colors).sort();
  const darkKeys = Object.keys(documents[1].colors).sort();
  assert.deepEqual(lightKeys, darkKeys, "light and dark must cover the same colour ids");
  assert.ok(lightKeys.length > 150);
  assert.equal(documents[0].type ?? "light", "light");
  assert.equal(documents[1].type, "dark");
  // 206 keys include nonzero inactive selection so the icon theme is legible.
  assert.ok(lightKeys.includes("icon.foreground"));
  assert.ok(lightKeys.includes("list.inactiveSelectionForeground"));
});

test("the file icon theme only references icons that ship", () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
  const iconTheme = manifest.contributes.iconThemes[0];
  const document = JSON.parse(fs.readFileSync(path.join(root, iconTheme.path), "utf8"));
  const directory = path.dirname(path.join(root, iconTheme.path));
  for (const definition of Object.values(document.iconDefinitions)) {
    assert.ok(fs.existsSync(path.join(directory, definition.iconPath)), `${definition.iconPath} must exist`);
  }
});

test("the manifest contributes one surface and never forces the theme", () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
  assert.equal(manifest.contributes.themes.length, 2);
  assert.equal(manifest.contributes.iconThemes.length, 1);
  assert.equal(manifest.contributes["markdown.previewStyles"].length, 1);
  assert.equal(manifest.contributes.configurationDefaults?.["workbench.colorTheme"], undefined);
  assert.equal(manifest.contributes.configurationDefaults?.["workbench.iconTheme"], undefined);
  // The retired adoption settings must not come back.
  const properties = manifest.contributes.configuration.properties;
  assert.equal(properties["skillStudio.dshChat.serverUrl"], undefined);
  assert.equal(properties["skillStudio.dshChat.hostMode"], undefined);
  assert.equal(properties["skillStudio.dshChat.autoStart"], undefined);
  assert.ok(manifest.activationEvents.includes("onCommand:skillStudio.restoreDshChat"));
});

test("the manifest adds no duplicate DSH view/editor title actions and keeps the commands", () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
  const menus = manifest.contributes.menus ?? {};
  // The three duplicate view/title actions (reconnect, open in browser, diagnostics)
  // are gone; the shell has no header to carry them and they live in the palette.
  assert.deepEqual(menus["view/title"] ?? [], [], "no view/title actions may be contributed");
  assert.equal(menus["editor/title"] ?? undefined, undefined, "the native Markdown editor/title action must not be duplicated");
  // Redundant `when: true` commandPalette entries are removed; contributed commands
  // show in the palette by default.
  for (const item of menus.commandPalette ?? []) {
    assert.notEqual(item.when, "true", `${item.command} must not be a redundant palette entry`);
  }
  // But the operations the removed buttons invoked stay available as commands, and
  // the shortcut/activation surface is untouched.
  const commands = (manifest.contributes.commands ?? []).map((entry) => entry.command);
  for (const command of ["skillStudio.reconnectDshChat", "skillStudio.openDshChatInBrowser", "skillStudio.dshChatDiagnostics"]) {
    assert.ok(commands.includes(command), `${command} must stay contributed for the Command Palette`);
    assert.ok(manifest.activationEvents.includes(`onCommand:${command}`), `${command} must stay activatable`);
  }
  assert.ok(
    manifest.contributes.keybindings.some((binding) => binding.command === "skillStudio.openDshChat"),
    "the Chat shortcut must survive the panel simplification",
  );
});

test("the manifest relies on the native Markdown preview instead of a second one", () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
  const commands = (manifest.contributes.commands ?? []).map((entry) => entry.command);
  // No custom renderer, no second preview webview, no competing command.
  for (const command of commands) {
    assert.ok(!/markdown|preview/iu.test(command), `the extension must not contribute its own preview command (${command})`);
  }
  assert.equal(manifest.contributes.views?.markdownPreview ?? undefined, undefined);
  // The product styling still reaches the native preview through the documented
  // contribution point.
  assert.deepEqual(manifest.contributes["markdown.previewStyles"], ["./themes/skill-studio-markdown-preview.css"]);
});

test("the markdown preview style follows the theme instead of pinning light", () => {
  const css = fs.readFileSync(path.join(root, "themes", "skill-studio-markdown-preview.css"), "utf8");
  const rules = css.replace(/\/\*[\s\S]*?\*\//gu, "");
  assert.ok(!/color-scheme\s*:\s*light/u.test(rules));
  assert.ok(!rules.includes("--vscode-skillstudio-markdownheading"));
  for (const hardcoded of ["#eff7f5", "#24534e", "#d8e9e5", "#fbfdfc", "#f0f8f6"]) {
    assert.ok(!rules.includes(hardcoded), `the preview must not hardcode ${hardcoded}`);
  }
});

(async () => {
  let failures = 0;
  for (const { name, fn } of tests) {
    try {
      await Promise.race([
        fn(),
        new Promise((_, reject) => setTimeout(() => reject(new Error("test timed out after 20 s")), 20000)),
      ]);
      process.stdout.write(`  ok  ${name}\n`);
    } catch (error) {
      failures += 1;
      process.stdout.write(`  FAIL ${name}\n`);
      process.stdout.write(`       ${(error && error.stack) || error}\n`);
    }
  }
  process.stdout.write(`\n${tests.length - failures}/${tests.length} unit tests passed\n`);
  process.exit(failures === 0 ? 0 : 1);
})();
