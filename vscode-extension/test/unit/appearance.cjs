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
const vm = require("node:vm");

const sync = require("../../theme/sync.js");
const launcher = require("../../chat/launcher.js");
const instances = require("../../chat/instances.js");
const diagnostics = require("../../diagnostics.js");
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

test("high contrast defers every rule to the editor's contrast colours", () => {
  const colors = {
    contrastBorder: "#6fc3df",
    "panel.border": "#2c313a",
    "editor.background": "#000000",
    "button.background": "#0a0a0a",
    focusBorder: "#6fc3df",
    foreground: "#ffffff",
    "editorWidget.background": "#0a0a0a",
  };
  const result = sync.buildTokenOverrides({ kind: sync.THEME_KIND.HIGH_CONTRAST_DARK, colors });
  assert.equal(result["--dsw-alias-border-l1"].light, "#6fc3df");
  // Components the mapping covers explicitly (menus, tool bars, bubbles, code
  // blocks, scrollbars, tooltips) are not silently missing from the override layer.
  for (const token of [
    "--dsw-specific-menu",
    "--dsw-specific-bubble",
    "--dsw-alias-markdown-code-block",
    "--dsw-alias-scrollbar-bg-l1",
    "--dsw-alias-tooltip-bg",
    "--dsw-alias-button-tool-bar-fill",
  ]) {
    assert.ok(result[token], `${token} must be mapped`);
  }
  // Brand rules follow the high-contrast button colour instead of forcing the
  // SKILL Studio brand (`#087E72` / `#2FB39C`).
  assert.deepEqual(result["--dsw-alias-brand-primary"], { light: "#0a0a0a", dark: "#0a0a0a" });
  assert.deepEqual(result["--dsw-alias-button-primary-fill"], { light: "#0a0a0a", dark: "#0a0a0a" });
  assert.notEqual(result["--dsw-alias-link"].light, "#087E72");
  assert.notEqual(result["--dsw-alias-border-selected"].light, "#31A795");
});

/**
 * Every probe id the high-contrast rules consume, with a distinct host value.
 * A complete high-contrast theme must resolve all 88 rules from these values, so
 * any `hc-fallback` count is a real regression.
 */
function completeHighContrastColors({ dark = true } = {}) {
  const ids = new Set();
  for (const rule of sync.TOKEN_MAP) {
    for (const id of [...(rule.hc ?? []), ...(rule.ids ?? [])]) ids.add(id);
  }
  const colors = {};
  let index = 0;
  for (const id of ids) {
    colors[id] = `rgb(${10 + (index % 200)}, ${20 + (index % 200)}, ${30 + (index % 200)})`;
    index += 1;
  }
  colors["editor.background"] = dark ? "#000000" : "#ffffff";
  colors.foreground = dark ? "#ffffff" : "#000000";
  return colors;
}

test("a complete High Contrast theme resolves every rule from host contrast colours", () => {
  const colors = completeHighContrastColors();
  const result = sync.resolveTokenOverrides({ kind: sync.THEME_KIND.HIGH_CONTRAST_DARK, colors });
  assert.equal(result.sources.hcFallback, 0, "a complete theme must not need a fallback");
  assert.equal(result.highContrast.fallback.used, 0);
  assert.deepEqual(result.highContrast.missingProbeIds, []);
  assert.equal(result.tokens["--dsw-alias-border-l1"].light, colors.contrastBorder);
  assert.equal(result.tokens["--dsw-alias-state-success-primary"].light, colors["gitDecoration.addedResourceForeground"]);
  assert.equal(result.tokens["--dsw-alias-bg-base"].light, colors["editor.background"]);
  assert.equal(result.tokens["--dsw-alias-label-primary"].light, colors.foreground);
  assert.equal(result.tokens["--dsw-alias-state-error-primary"].light, colors.errorForeground);
});

test("a sparse High Contrast theme degrades to semantic contrast fallbacks, never the brand", () => {
  // Only the two colours every high-contrast theme is guaranteed to resolve.
  const colors = { "editor.background": "#000000", foreground: "#ffffff" };
  const result = sync.resolveTokenOverrides({ kind: sync.THEME_KIND.HIGH_CONTRAST_DARK, colors });
  assert.ok(result.highContrast.fallback.used > 0, "missing probe ids must be reported as fallbacks");
  assert.ok(result.highContrast.missingProbeIds.length > 0, "the diagnostics must name the omitted probes");
  assert.ok(
    result.highContrast.fallback.tokens.includes("--dsw-alias-state-success-primary"),
    "a semantic token with no host probe must be reported as a fallback",
  );
  // Text and border tones use the host's maximum-contrast text colour; surfaces
  // use the host background. This is a safe degradation, not a fake green.
  assert.equal(result.tokens["--dsw-alias-state-success-primary"].light, "#ffffff");
  assert.equal(result.tokens["--dsw-alias-border-l1"].light, "#ffffff");
  assert.equal(result.tokens["--dsw-alias-bg-base"].light, "#000000");
  assert.equal(result.tokens["--dsw-alias-label-primary"].light, "#ffffff");
  assert.ok(new Set(Object.values(result.tokens).map((pair) => pair.light)).size >= 2, "not every token may collapse to one colour");
  // The ordinary brand palette must not leak back in through the fallback.
  const brandValues = new Set([...Object.values(sync.BRAND_PALETTE.light), ...Object.values(sync.BRAND_PALETTE.dark)]);
  for (const [name, pair] of Object.entries(result.tokens)) {
    assert.ok(!brandValues.has(pair.light), `${name} must not fall back to a brand colour in high contrast`);
    assert.ok(!brandValues.has(pair.dark), `${name} must not fall back to a brand colour in high contrast`);
  }
});

test("a custom High Contrast theme prefers the host contrast border and foreground", () => {
  const colors = {
    "editor.background": "#101010",
    foreground: "#f0f0f0",
    contrastBorder: "#ff00ff",
    contrastActiveBorder: "#00ffff",
  };
  const result = sync.resolveTokenOverrides({ kind: sync.THEME_KIND.HIGH_CONTRAST_DARK, colors });
  assert.equal(result.tokens["--dsw-alias-border-l1"].light, "#ff00ff");
  assert.equal(result.tokens["--dsw-alias-label-primary"].light, "#f0f0f0");
  assert.equal(result.tokens["--dsw-alias-bg-base"].light, "#101010");
  // No host success probe: fall back to the contrast text tone, not the brand.
  assert.equal(result.tokens["--dsw-alias-state-success-primary"].light, "#f0f0f0");
});

test("High Contrast Light completes missing probes with the light scheme-safe pair", () => {
  const result = sync.resolveTokenOverrides({ kind: sync.THEME_KIND.HIGH_CONTRAST_LIGHT, colors: {} });
  assert.equal(result.tokens["--dsw-alias-bg-base"].light, "#FFFFFF");
  assert.equal(result.tokens["--dsw-alias-label-primary"].light, "#000000");
  assert.ok(result.highContrast.fallback.used > 0);
});

test("extraTokens may not override a High Contrast managed token", () => {
  const colors = {
    "editor.background": "#000000",
    foreground: "#ffffff",
    contrastBorder: "#6fc3df",
    "button.background": "#000000",
  };
  const result = sync.resolveTokenOverrides({
    kind: sync.THEME_KIND.HIGH_CONTRAST_DARK,
    colors,
    extraTokens: {
      "--dsw-alias-brand-primary": { light: "#ff0000", dark: "#ff0000" },
      "--dsw-alias-border-l1": { light: "#00ff00", dark: "#00ff00" },
      "--dsw-alias-bg-base": { light: "#123456", dark: "#123456" },
      "--dsw-alias-chart-messages": { light: "#111111", dark: "#222222" },
    },
  });
  // Brand/border/surface are high-contrast managed: the HC resolution wins.
  assert.equal(result.tokens["--dsw-alias-brand-primary"].light, "#000000");
  assert.equal(result.tokens["--dsw-alias-border-l1"].light, "#6fc3df");
  assert.equal(result.tokens["--dsw-alias-bg-base"].light, "#000000");
  assert.deepEqual(result.extra.suppressedByHighContrast.sort(), [
    "--dsw-alias-bg-base",
    "--dsw-alias-border-l1",
    "--dsw-alias-brand-primary",
  ]);
  // A token no HC rule manages stays user-extensible.
  assert.deepEqual(result.tokens["--dsw-alias-chart-messages"], { light: "#111111", dark: "#222222" });
  assert.equal(result.extra.applied, 1);
});

test("extraTokens keep winning in the ordinary Light/Dark path", () => {
  const result = sync.resolveTokenOverrides({
    kind: sync.THEME_KIND.LIGHT,
    colors: { "editor.background": "#ffffff", foreground: "#20314a" },
    extraTokens: { "--dsw-alias-brand-primary": { light: "#123456", dark: "#abcdef" } },
  });
  assert.deepEqual(result.tokens["--dsw-alias-brand-primary"], { light: "#123456", dark: "#abcdef" });
  assert.deepEqual(result.extra.suppressedByHighContrast, []);
  assert.equal(result.highContrast, null);
});


test("brand tokens never follow the VS Code theme's button colour", () => {
  const base = { "editor.background": "#ffffff", "panel.border": "#e1e7ef" };
  const skillStudio = sync.buildTokenOverrides({
    kind: sync.THEME_KIND.LIGHT,
    colors: {
      ...base,
      foreground: "#20314a",
      "button.background": "#087e72",
      "button.hoverBackground": "#056d64",
      focusBorder: "#31a795",
      "textLink.foreground": "#087e72",
      "editorInfo.foreground": "#317dc0",
    },
  });
  // A different light theme with a BLUE button/focus colour must not move the
  // SKILL Studio brand.
  const otherLight = sync.buildTokenOverrides({
    kind: sync.THEME_KIND.LIGHT,
    colors: {
      ...base,
      "editor.background": "#f7f7f7",
      foreground: "#1f1f1f",
      "button.background": "#0078d4",
      "button.hoverBackground": "#026ec1",
      focusBorder: "#0090f1",
      "textLink.foreground": "#0066bf",
      "editorInfo.foreground": "#0063b1",
    },
  });
  for (const token of [
    "--dsw-alias-brand-primary",
    "--dsw-alias-button-primary-fill",
    "--dsw-alias-button-primary-hover",
    "--dsw-alias-button-info-fill",
    "--dsw-alias-button-info-hover",
    "--dsw-alias-border-selected",
    "--dsw-alias-link",
    "--dsw-alias-state-business-primary",
    "--dsw-alias-state-business-tertiary",
    "--dsw-alias-label-primary-bluish",
    "--dsw-alias-specific-bubble",
    "--dsw-alias-interactive-bg-hover-solid",
    "--dsw-alias-markdown-inline-code",
  ]) {
    assert.deepEqual(skillStudio[token], otherLight[token], `${token} must be brand-stable across light themes`);
  }
  // The base appearance still follows VS Code.
  assert.notDeepEqual(skillStudio["--dsw-alias-label-primary"], otherLight["--dsw-alias-label-primary"]);
  assert.notDeepEqual(skillStudio["--dsw-alias-bg-base"], otherLight["--dsw-alias-bg-base"]);

  const otherDark = sync.buildTokenOverrides({
    kind: sync.THEME_KIND.DARK,
    colors: { "editor.background": "#1e1e1e", foreground: "#cccccc", "button.background": "#0078d4", focusBorder: "#0090f1" },
  });
  const skillDark = sync.buildTokenOverrides({
    kind: sync.THEME_KIND.DARK,
    colors: { "editor.background": "#15171b", foreground: "#e6ebf2", "button.background": "#2fb39c", focusBorder: "#2fb39c" },
  });
  assert.deepEqual(otherDark["--dsw-alias-brand-primary"], skillDark["--dsw-alias-brand-primary"]);
  assert.deepEqual(otherDark["--dsw-alias-brand-primary"], { light: "#087E72", dark: "#2FB39C" });
});

test("semantic state colours stay host-owned instead of turning brand green", () => {
  const result = sync.buildTokenOverrides({
    kind: sync.THEME_KIND.LIGHT,
    colors: {
      errorForeground: "#d13438",
      "editorWarning.foreground": "#9a6700",
      "editorInfo.foreground": "#0063b1",
      "gitDecoration.addedResourceForeground": "#107c10",
      foreground: "#20314a",
    },
  });
  assert.equal(result["--dsw-alias-state-error-primary"].light, "#d13438");
  assert.equal(result["--dsw-alias-state-warn-primary"].light, "#9a6700");
  assert.equal(result["--dsw-alias-state-warn-label"].light, "#9a6700");
  assert.equal(result["--dsw-alias-state-success-primary"].light, "#107c10");
});

test("accepts configured extra tokens that target a real DSH token, and refuses the rest", () => {
  const result = sync.buildTokenOverrides({
    kind: sync.THEME_KIND.LIGHT,
    colors: {},
    extraTokens: {
      // A mapped brand token: the user override wins over the brand default.
      "--dsw-alias-brand-primary": { light: "#123456", dark: "#abcdef" },
      // A verified but unmapped DSH token: still legal to override.
      "--dsw-alias-chart-messages": { light: "#111111", dark: "#222222" },
      // Typo / foreign token: refused (previously accepted by prefix only).
      "--dsw-alias-custom": { light: "#111111", dark: "#eeeeee" },
      "--evil-token": { light: "#111111", dark: "#eeeeee" },
      "--dsw-specific-bare": "nope",
      "--dsw-alias-empty": { light: "", dark: "#eeeeee" },
      // Injection-ish values are refused as colours.
      "--dsw-alias-label-primary": { light: "red;}", dark: "url(evil)" },
    },
  });
  assert.deepEqual(result["--dsw-alias-brand-primary"], { light: "#123456", dark: "#abcdef" });
  assert.deepEqual(result["--dsw-alias-chart-messages"], { light: "#111111", dark: "#222222" });
  assert.equal(result["--dsw-alias-custom"], undefined);
  assert.equal(result["--evil-token"], undefined);
  assert.equal(result["--dsw-specific-bare"], undefined);
  assert.equal(result["--dsw-alias-empty"], undefined);
  // The invalid user value is skipped, so the host colour still wins.
  assert.deepEqual(result["--dsw-alias-label-primary"], { light: "#20314A", dark: "#20314A" });
  // The contract reports why a configured token did not apply.
  const report = sync.CONTRACT.sanitizeExtraTokens({
    "--dsw-alias-custom": { light: "#111111", dark: "#eeeeee" },
    "--dsw-alias-brand-primary": { light: "#123456", dark: "#abcdef" },
  });
  assert.deepEqual(report.rejected, ["--dsw-alias-custom"]);
  assert.deepEqual(report.unknown, ["--dsw-alias-custom"]);
});

test("the standalone layer only carries brand and brand-owned neutral rules", () => {
  const standalone = sync.CONTRACT.standaloneOverrides();
  const contextOnly = sync.TOKEN_MAP.filter((rule) => !rule.brand && !rule.neutral).map((rule) => rule.token);
  const brandOrNeutral = sync.TOKEN_MAP.filter((rule) => rule.brand || rule.neutral).map((rule) => rule.token);
  assert.deepEqual(Object.keys(standalone).sort(), [...brandOrNeutral].sort());
  for (const token of contextOnly) assert.equal(standalone[token], undefined);
  assert.deepEqual(standalone["--dsw-alias-brand-primary"], { light: "#087E72", dark: "#2FB39C" });
  assert.deepEqual(standalone["--dsw-specific-bubble"], { light: "#F0F6F4", dark: "#1F3A35" });
  // No context token is applied, so plain DSH keeps its own base palette.
  assert.equal(standalone["--dsw-alias-bg-base"], undefined);
});

test("every mapped and allow-listed token exists in DSH 0.2.2-rc.5", () => {
  const evidence = JSON.parse(
    fs.readFileSync(path.resolve(root, "..", "docs", "evidence", "theme", "dsh-0.2.2-rc.5-tokens.json"), "utf8"),
  );
  assert.equal(evidence.dshVersion, sync.VERIFIED_DSH_VERSION);
  const dshTokens = new Set(evidence.tokens);
  assert.deepEqual([...sync.DSH_TOKEN_NAMES].sort(), [...dshTokens].sort());
  for (const rule of sync.TOKEN_MAP) {
    assert.ok(dshTokens.has(rule.token), `${rule.token} must be a real DSH token`);
    assert.ok(!rule.token.startsWith("--dsw-static-"), "the raw palette is not an override target");
  }
  // Regression guard for the previous typo: these names never existed, so the
  // scrollbar override was silently inert.
  assert.ok(dshTokens.has("--dsw-alias-scrollbar-bg-l1"));
  assert.ok(dshTokens.has("--dsw-alias-scrollbar-hover-l1"));
  assert.ok(!dshTokens.has("--dsw-alias-scrollbar-thumb-l1"));
  assert.ok(!dshTokens.has("--dsw-alias-scrollbar-thumb-hover-l1"));
});

test("the generated DSH Theme artifacts match the single contract source", () => {
  const { execFileSync } = require("node:child_process");
  execFileSync(process.execPath, [path.join(root, "scripts", "build-theme.mjs"), "--check"], {
    cwd: root,
    stdio: "pipe",
  });
  const canonical = fs.readFileSync(path.join(root, "dsh-companion", "contract.cjs"), "utf8");
  const vendored = fs.readFileSync(path.join(root, "theme", "dsh-theme-contract.cjs"), "utf8");
  assert.equal(vendored, canonical, "the extension contract must be a generated copy, never hand-edited");
  const client = fs.readFileSync(path.join(root, "dsh-companion", "client.js"), "utf8");
  assert.ok(client.includes("GENERATED FILE"), "client.js must be generated from the template");
  assert.ok(client.includes("standaloneOverrides"), "the standalone default layer must be in the shipped bundle");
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

test("the shell honors a live followFontSize change from the host", () => {
  const shell = loadShell(renderShell(shellOptions()), { colors: skillStudioLightColors() });
  shell.connectFrame();
  shell.frameLoad();
  const on = shell.lastPayload();
  assert.ok(on.fonts && typeof on.fonts.uiSize === "number", "fonts are carried when followFontSize is on");
  // The host re-pushes the setting when the user turns it off; the next payload
  // must carry fonts:null so the companion can restore DSH's own typography.
  shell.sendHost({ type: MESSAGE.THEME, enabled: true, followFontSize: false });
  const off = shell.lastPayload();
  assert.equal(off.fonts, null, "a live followFontSize:false must produce fonts:null");
  assert.ok(off.revision > on.revision, "the toggle must be a fresh payload revision");
  shell.sendHost({ type: MESSAGE.THEME, enabled: true, followFontSize: true });
  const back = shell.lastPayload();
  assert.ok(back.fonts && typeof back.fonts.uiSize === "number", "turning it back on re-carries the fonts");
});

test("the host pushes the live followFontSize setting with every theme message", () => {
  const view = fs.readFileSync(path.join(root, "chat", "view.js"), "utf8");
  assert.ok(/followFontSize: this\.followFontSize\(\)/u.test(view), "pushTheme must carry followFontSize");
  const shell = fs.readFileSync(path.join(root, "chat", "shell.js"), "utf8");
  assert.ok(/let followFontSize = THEME\.followFontSize/u.test(shell), "the shell must keep a live copy of the setting");
  assert.ok(/message\.followFontSize/u.test(shell), "the shell must update its live copy from the host message");
});

test("the high-contrast payload still carries a defined diagnostic accent", () => {
  const payload = sync.buildThemePayload({
    appearance: appearance({}, sync.THEME_KIND.HIGH_CONTRAST_DARK),
    // No probe ids at all: the fallbacks must still yield a CSS colour.
    colors: {},
  });
  assert.equal(payload.themeKind, "high-contrast");
  assert.equal(typeof payload.colors.accent, "string");
  assert.notEqual(payload.colors.accent, "undefined");
  assert.equal(sync.CONTRACT.isCssColor(payload.colors.accent), true);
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

test("the machine-scoped autoStartCommand is never spawned for an untrusted workspace", () => {
  // Empty setting: the machine launcher (not a workspace file) is resolved instead.
  assert.deepEqual(launcher.resolveAutoStartCommand({ configured: "", trusted: false }), {
    command: null,
    source: "default",
    refusedReason: null,
  });
  // Restricted Mode: a configured executable is refused, not spawned.
  assert.deepEqual(launcher.resolveAutoStartCommand({ configured: "C:\\tools\\helper.exe", trusted: false, platform: "win32" }), {
    command: null,
    source: "configured",
    refusedReason: "workspace-restricted",
  });
  // A trusted workspace may use the user's machine-scoped launcher.
  assert.deepEqual(launcher.resolveAutoStartCommand({ configured: " C:\\tools\\helper.exe ", trusted: true, platform: "win32" }), {
    command: "C:\\tools\\helper.exe",
    source: "configured",
    refusedReason: null,
  });
  // Fail closed on any trust answer other than an explicit `true`.
  assert.equal(launcher.resolveAutoStartCommand({ configured: "helper.exe", trusted: undefined }).refusedReason, "workspace-restricted");
  // The manifest must keep the setting machine-scoped so a cloned workspace's
  // .vscode/settings.json cannot set it (the trust gate is the second barrier).
  const manifest = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
  assert.equal(manifest.contributes.configuration.properties["skillStudio.dshChat.autoStartCommand"].scope, "machine");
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
  // A recycled PID is a MISMATCH, not "process-gone": the distinction is what
  // keeps the restore path from ever treating it as a stoppable process.
  assert.equal((await instances.verifyInstance(record, { probeProcess: otherProcess, redeem: redeemOk })).reason, "process-mismatch");
  assert.equal((await instances.verifyInstance(record, { probeProcess: correctProbe, redeem: redeemRejected })).reason, "launch-token-rejected");
  assert.equal((await instances.verifyInstance(record, { probeProcess: correctProbe, redeem: redeemWrongPort })).reason, "authority-mismatch");
  const transport = await instances.verifyInstance(record, {
    probeProcess: correctProbe,
    redeem: async () => {
      throw new Error("loopback timeout");
    },
  });
  assert.equal(transport.ok, false);
  assert.equal(transport.state, "unverified");
  assert.match(transport.reason, /^redeem-failed/u);
});

test("the service identity is the listening socket owner, not the launcher wrapper", () => {
  const listener = {
    pid: 777,
    creationTime: "2026-12-09T00:00:00.0000000Z",
    executablePath: "C:\\Program Files\\DeepSeek Harness.exe",
    commandLine: "\"C:\\Program Files\\DeepSeek Harness.exe\" --patch c:\\instances\\abc\\companion\\cordis.patch.yml",
  };
  const fields = instances.serviceRecordFields(listener, {
    port: 1234,
    authority: "127.0.0.1:1234",
    instanceDirectory: "c:\\instances\\abc",
  });
  assert.equal(fields.schema, 2);
  assert.equal(fields.pid, 777);
  assert.equal(fields.processCreationTime, listener.creationTime);
  assert.equal(fields.executablePath, listener.executablePath);
  assert.equal(fields.serviceCommandLine, listener.commandLine);
  assert.equal(fields.service.pid, 777);
  assert.equal(fields.service.port, 1234);
  assert.equal(instances.recordedService({ pid: 1 }), null, "a v1 wrapper-only record has no service identity");
  assert.equal(instances.recordedService(fields).pid, 777);
  assert.equal(
    instances.commandLineMentionsPath(listener.commandLine, "C:/instances/ABC"),
    true,
    "directory matching is case-insensitive and slash-insensitive",
  );
  assert.equal(instances.commandLineMentionsPath(listener.commandLine, "c:\\instances\\other"), false);
});

test("the listener probe distinguishes nothing listening from an unreadable probe", async () => {
  const parse = async (command, args, options, callback) => {
    assert.equal(command, "powershell.exe");
    callback(null, "777||2026-12-09T00:00:00.0000000Z||C:\\node.exe||node service.js\r\n");
  };
  assert.deepEqual(await instances.probeWindowsListener(1234, { execFile: parse, platform: "win32" }), {
    pid: 777,
    creationTime: "2026-12-09T00:00:00.0000000Z",
    executablePath: "C:\\node.exe",
    commandLine: "node service.js",
  });
  const missing = async (command, args, options, callback) => callback(null, "MISSING\r\n");
  assert.equal(await instances.probeWindowsListener(1234, { execFile: missing, platform: "win32" }), null);
  const failed = async (command, args, options, callback) => callback(new Error("timeout"), "");
  assert.deepEqual(
    await instances.probeWindowsListener(1234, { execFile: failed, platform: "win32" }),
    instances.PROBE_FAILED,
  );
  assert.equal(await instances.probeWindowsListener(0, { platform: "win32" }), null);
  assert.equal(await instances.probeWindowsListener(1234, { platform: "linux" }), null);
});

test("authority inspection separates our listener, a foreign owner, and an unreadable probe", async () => {
  const ours = {
    pid: 777,
    creationTime: "2026-12-09T00:00:00.0000000Z",
    executablePath: "C:\\node.exe",
    commandLine: "node service.js --patch c:\\instances\\abc\\companion\\cordis.patch.yml",
  };
  const match = await instances.inspectAuthority(
    { port: 1234, instanceDirectory: "c:\\instances\\abc" },
    { probeListener: async () => ours, platform: "win32" },
  );
  assert.equal(match.status, "match");
  assert.equal(match.process.pid, 777);
  const foreign = await instances.inspectAuthority(
    { port: 1234, instanceDirectory: "c:\\instances\\other" },
    { probeListener: async () => ours, platform: "win32" },
  );
  assert.equal(foreign.status, "foreign");
  const none = await instances.inspectAuthority(
    { port: 1234, instanceDirectory: "c:\\instances\\abc" },
    { probeListener: async () => null, platform: "win32" },
  );
  assert.equal(none.status, "none");
  const unknown = await instances.inspectAuthority(
    { port: 1234, instanceDirectory: "c:\\instances\\abc" },
    { probeListener: async () => instances.PROBE_FAILED, platform: "win32" },
  );
  assert.equal(unknown.status, "unknown");
  // A record without the unique instance directory cannot prove ownership; it
  // must never be treated as a match because this result authorizes kills.
  const missingDirectory = await instances.inspectAuthority(
    { port: 1234 },
    { probeListener: async () => ours, platform: "win32" },
  );
  assert.equal(missingDirectory.status, "unknown");
  assert.equal(missingDirectory.reason, "no-instance-directory");
});

test("restore adopts a live service proved by its launch token even when the recorded PID is stale", async () => {
  const record = {
    schema: 2,
    instanceId: "service",
    owner: instances.OWNER_ID,
    pid: 999,
    processCreationTime: "2000-01-01T00:00:00.0000000Z",
    executablePath: "C:\\old.exe",
    authority: "127.0.0.1:5555",
    port: 5555,
    instanceDirectory: "c:\\instances\\service",
    service: {
      pid: 999,
      creationTime: "2000-01-01T00:00:00.0000000Z",
      executablePath: "C:\\old.exe",
      port: 5555,
      authority: "127.0.0.1:5555",
    },
  };
  const listener = {
    pid: 777,
    creationTime: "2026-12-09T00:00:00.0000000Z",
    executablePath: "C:\\DeepSeek Harness.exe",
    commandLine: "DeepSeek Harness.exe --patch c:\\instances\\service\\companion\\cordis.patch.yml",
  };
  const redeem = async () => ({ cookie: "dsh-auth-x=1", port: 5555, authority: "127.0.0.1:5555" });
  const adopted = await instances.verifyInstance(record, {
    probeProcess: async () => instances.PROBE_FAILED,
    probeListener: async () => listener,
    redeem,
    platform: "win32",
  });
  // A failed process probe is UNKNOWN, so the token cannot make it adoptable.
  assert.equal(adopted.ok, false);
  assert.equal(adopted.state, "unverified");
  assert.equal(adopted.reason, "process-unknown");

  const gone = await instances.verifyInstance(record, {
    probeProcess: async () => null,
    probeListener: async () => listener,
    redeem,
    platform: "win32",
  });
  assert.equal(gone.ok, true);
  assert.equal(gone.reason, "service-reidentified");
  assert.equal(gone.recordPatch.pid, 777);

  const foreign = await instances.verifyInstance(record, {
    probeProcess: async () => null,
    probeListener: async () => ({ ...listener, commandLine: "node unrelated.js" }),
    redeem,
    platform: "win32",
  });
  assert.equal(foreign.ok, false);
  assert.equal(foreign.state, "unverified");
  assert.equal(foreign.reason, "service-authority-foreign");

  const stale = await instances.verifyInstance(
    {
      ...record,
      service: null,
      pid: 999,
      processCreationTime: "2026-12-09T00:00:00.0000000Z",
      executablePath: "C:\\old.exe",
    },
    {
      probeProcess: async () => ({
        pid: 999,
        creationTime: "2026-12-09T00:00:00.0000000Z",
        executablePath: "C:\\old.exe",
      }),
      probeListener: async () => listener,
      redeem: async () => null,
      platform: "win32",
    },
  );
  assert.equal(stale.ok, false);
  assert.equal(
    stale.state,
    "unverified",
    "a proven-alive process with a rejected token is not killed and not replaced automatically; only explicit Stop may act",
  );

  const listenerUnknown = await instances.verifyInstance(record, {
    probeProcess: async () => null,
    probeListener: async () => instances.PROBE_FAILED,
    redeem: async () => ({ cookie: "x", port: 5555, authority: "127.0.0.1:5555" }),
    platform: "win32",
  });
  assert.equal(listenerUnknown.ok, false);
  assert.equal(listenerUnknown.state, "unverified");
  assert.equal(listenerUnknown.reason, "listener-unknown");
});

test("a stop target is refused for a foreign authority and resolved for our listener", async () => {
  const record = {
    schema: 2,
    instanceId: "stop-target",
    owner: instances.OWNER_ID,
    pid: 999,
    processCreationTime: "2000-01-01T00:00:00.0000000Z",
    executablePath: "C:\\old.exe",
    // A schema-v2 record's stop identity requires the instance-specific command
    // line and its unique directory; the stop path never silently skips it.
    serviceCommandLine: "\"C:\\old.exe\" --patch c:\\instances\\stop-target\\companion\\cordis.patch.yml",
    authority: "127.0.0.1:5555",
    port: 5555,
    instanceDirectory: "c:\\instances\\stop-target",
    service: {
      pid: 999,
      creationTime: "2000-01-01T00:00:00.0000000Z",
      executablePath: "C:\\old.exe",
      port: 5555,
      authority: "127.0.0.1:5555",
    },
  };
  const listener = {
    pid: 777,
    creationTime: "2026-12-09T00:00:00.0000000Z",
    executablePath: "C:\\DeepSeek Harness.exe",
    commandLine: "DeepSeek Harness.exe --patch c:\\instances\\stop-target\\companion\\cordis.patch.yml",
  };
  const target = await instances.resolveStopTarget(record, {
    probeProcess: async () => null,
    probeListener: async () => listener,
    platform: "win32",
  });
  assert.equal(target.record.pid, 777);
  assert.equal(target.record.service.pid, 777);

  const foreign = await instances.resolveStopTarget(record, {
    probeProcess: async () => null,
    probeListener: async () => ({ ...listener, commandLine: "node unrelated.js" }),
    platform: "win32",
  });
  assert.equal(
    foreign.cleanupOnly,
    true,
    "a proven-gone recorded process with a foreign port owner may forget its record, not kill the foreign process",
  );
  assert.equal(foreign.record.instanceId, "stop-target");

  const unknown = await instances.resolveStopTarget(record, {
    probeProcess: async () => null,
    probeListener: async () => instances.PROBE_FAILED,
    platform: "win32",
  });
  assert.equal(unknown.blocked, "listener-unknown");
});

test("a dead service with a closed/foreign authority is gone, not a blocked recovery", async () => {
  const record = {
    schema: 2,
    instanceId: "dead",
    owner: instances.OWNER_ID,
    pid: 4242,
    processCreationTime: "2026-01-01T00:00:00.0000000Z",
    executablePath: "C:\\DeepSeek Harness.exe",
    authority: "127.0.0.1:5555",
    port: 5555,
    instanceDirectory: "c:\\instances\\dead",
    service: {
      pid: 4242,
      creationTime: "2026-01-01T00:00:00.0000000Z",
      executablePath: "C:\\DeepSeek Harness.exe",
      port: 5555,
      authority: "127.0.0.1:5555",
    },
  };
  const transportFailure = async () => {
    throw Object.assign(new Error("connect ECONNREFUSED"), { code: "DSH_AUTH_TRANSPORT" });
  };
  const gone = await instances.verifyInstance(record, {
    probeProcess: async () => null,
    probeListener: async () => null,
    redeem: transportFailure,
    platform: "win32",
  });
  assert.equal(gone.ok, false);
  assert.equal(gone.state, "gone", "a provably dead service must be recoverable, not a fail-closed dead end");

  const foreignGone = await instances.verifyInstance(record, {
    probeProcess: async () => null,
    probeListener: async () => ({
      pid: 777,
      creationTime: "2026-01-01T00:00:00.0000000Z",
      executablePath: "C:\\other.exe",
      commandLine: "other.exe --port 5555",
    }),
    redeem: async () => null,
    platform: "win32",
  });
  assert.equal(foreignGone.state, "gone", "a foreign port owner after our service died is unrelated, not our live instance");

  const aliveUnreachable = await instances.verifyInstance(record, {
    probeProcess: async () => ({
      pid: 4242,
      creationTime: record.processCreationTime,
      executablePath: record.executablePath,
    }),
    probeListener: async () => ({
      pid: 4242,
      creationTime: record.processCreationTime,
      executablePath: record.executablePath,
      commandLine: "DeepSeek Harness.exe --patch c:\\instances\\dead\\companion\\cordis.patch.yml",
    }),
    redeem: transportFailure,
    platform: "win32",
  });
  assert.equal(aliveUnreachable.state, "unverified", "a live-but-unreachable service must not be treated as gone");
});

test("verified stops kill only a proven identity; a recycled PID or failed probe never kills", async () => {
  const record = {
    instanceId: "abc123",
    owner: instances.OWNER_ID,
    pid: 4242,
    processCreationTime: "2026-01-01T00:00:00.0000000Z",
    executablePath: "C:\\Windows\\System32\\cmd.exe",
    state: "running",
  };
  const exact = async () => ({ pid: 4242, creationTime: record.processCreationTime, executablePath: record.executablePath });
  const recycled = async () => ({ pid: 4242, creationTime: "2026-06-06T06:06:06.0000000Z", executablePath: record.executablePath });
  const probeError = async () => {
    throw new Error("powershell blocked");
  };

  // 1. Verified: kill, wait for the process to disappear, then remove record+secret.
  const verifiedCalls = { killed: [], removed: [], secrets: [], stale: [] };
  const verified = await instances.stopVerified(record, {
    probeProcess: exact,
    killTree: async (pid) => verifiedCalls.killed.push(pid),
    waitForGone: async () => true,
    removeRecord: (target) => verifiedCalls.removed.push(target.instanceId),
    forgetSecret: (instanceId) => verifiedCalls.secrets.push(instanceId),
    markStale: (_target, decision) => verifiedCalls.stale.push(decision.reason),
  });
  assert.equal(verified.action, "kill");
  assert.equal(verified.killed, true);
  assert.equal(verified.cleaned, true);
  assert.deepEqual(verifiedCalls.killed, [4242]);
  assert.deepEqual(verifiedCalls.removed, ["abc123"]);
  assert.deepEqual(verifiedCalls.secrets, ["abc123"]);
  assert.deepEqual(verifiedCalls.stale, []);

  // 2. Recycled PID: identity mismatch -> never kill, no cleanup, record marked stale.
  const recycledCalls = { killed: [], removed: [], stale: [] };
  const left = await instances.stopVerified(record, {
    probeProcess: recycled,
    killTree: async (pid) => recycledCalls.killed.push(pid),
    waitForGone: async () => true,
    removeRecord: (target) => recycledCalls.removed.push(target.instanceId),
    forgetSecret: () => recycledCalls.removed.push("secret"),
    markStale: (_target, decision) => recycledCalls.stale.push(decision.reason),
  });
  assert.equal(left.action, "leave");
  assert.equal(left.status, "mismatch");
  assert.equal(left.killed, false);
  assert.equal(left.cleaned, false);
  assert.deepEqual(recycledCalls.killed, [], "a recycled PID must never be taskkilled");
  assert.deepEqual(recycledCalls.removed, [], "a mismatched record must not be removed by the stop path");
  assert.deepEqual(recycledCalls.stale, ["creation-time-mismatch"]);

  // 2b. Same creation time but a different executable is also a mismatch: no kill.
  const wrongExecutable = async () => ({
    pid: 4242,
    creationTime: record.processCreationTime,
    executablePath: "C:\\Windows\\System32\\notepad.exe",
  });
  const executableMismatch = await instances.decideStop(record, { probeProcess: wrongExecutable });
  assert.equal(executableMismatch.action, "leave");
  assert.equal(executableMismatch.reason, "executable-mismatch");

  // 3. Probe error (unknowable): never kill, never claim success, and leave the
  // record untouched so a transient probe failure can be retried.
  let unknownMarks = 0;
  const unknown = await instances.stopVerified(record, {
    probeProcess: probeError,
    killTree: async () => {
      throw new Error("killTree must not be called on a failed probe");
    },
    markStale: () => {
      unknownMarks += 1;
    },
  });
  assert.equal(unknown.action, "leave");
  assert.equal(unknown.status, "unknown");
  assert.equal(unknown.killed, false);
  assert.equal(unknown.cleaned, false);
  assert.equal(unknownMarks, 0);

  // 3b. The default probe's PROBE_FAILED sentinel is UNKNOWN too: a transient
  // PowerShell failure must never delete the record/secret of a live instance.
  let sentinelCleanups = 0;
  const sentinel = await instances.stopVerified(record, {
    probeProcess: async () => instances.PROBE_FAILED,
    killTree: async () => {
      throw new Error("killTree must not be called on a failed probe");
    },
    removeRecord: () => {
      sentinelCleanups += 1;
    },
    forgetSecret: () => {
      sentinelCleanups += 1;
    },
  });
  assert.equal(sentinel.action, "leave");
  assert.equal(sentinel.status, "unknown");
  assert.equal(sentinel.cleaned, false);
  assert.equal(sentinelCleanups, 0, "a failed probe must never clean up the record/secret");
  assert.equal((await instances.decideStop(record, { probeProcess: async () => instances.PROBE_FAILED })).action, "leave");

  // 4. Process already gone: remove the stale record/secret without any kill.
  let cleanupKills = 0;
  const gone = await instances.stopVerified(record, {
    probeProcess: async () => null,
    killTree: async () => {
      cleanupKills += 1;
    },
    removeRecord: () => {},
    forgetSecret: () => {},
  });
  assert.equal(gone.action, "cleanup");
  assert.equal(gone.killed, false);
  assert.equal(gone.cleaned, true);
  assert.equal(cleanupKills, 0);

  // 5. A record without a recorded creation time can never be proven: no kill.
  const noCreation = await instances.decideStop({ ...record, processCreationTime: null }, { probeProcess: exact });
  assert.equal(noCreation.action, "leave");
  assert.equal(noCreation.status, "unknown");
  assert.equal(noCreation.reason, "no-recorded-creation-time");
  // The policy also accepts the bare probe form `stopVerified(record, probe)`.
  assert.equal((await instances.decideStop(record, exact)).action, "kill");
  assert.equal((await instances.decideStop(record, recycled)).action, "leave");

  // 6. A kill that cannot be proven to have landed keeps the record.
  let removedAfterStuckKill = 0;
  const stuck = await instances.stopVerified(record, {
    probeProcess: exact,
    killTree: async () => {},
    waitForGone: async () => false,
    removeRecord: () => {
      removedAfterStuckKill += 1;
    },
    forgetSecret: () => {},
  });
  assert.equal(stuck.killed, true);
  assert.equal(stuck.cleaned, false);
  assert.equal(removedAfterStuckKill, 0);
});

test("a stop that could not prove the process gone keeps the identity record", async () => {
  const record = {
    instanceId: "abc123",
    owner: instances.OWNER_ID,
    pid: 4242,
    processCreationTime: "2026-01-01T00:00:00.0000000Z",
    executablePath: "C:\\Windows\\System32\\cmd.exe",
  };
  const exact = async () => ({ pid: 4242, creationTime: record.processCreationTime, executablePath: record.executablePath });

  // Verified kill whose wait timed out: killed, but not cleaned -> record must stay.
  let removals = 0;
  const stuck = await instances.stopVerified(record, {
    probeProcess: exact,
    killTree: async () => {},
    waitForGone: async () => false,
    removeRecord: () => {
      removals += 1;
    },
    forgetSecret: () => {},
  });
  assert.equal(stuck.action, "kill");
  assert.equal(stuck.killed, true);
  assert.equal(stuck.cleaned, false);
  assert.equal(removals, 0);
  assert.equal(
    instances.recordSafeToForget({ liveChild: false, stop: stuck }),
    false,
    "an unproven kill must keep the record: dropping it would orphan a live process",
  );

  // A cleanup (already gone) or a kill followed by a confirmed exit may forget it.
  const cleanup = await instances.stopVerified(record, {
    probeProcess: async () => null,
    removeRecord: () => {},
    forgetSecret: () => {},
  });
  assert.equal(cleanup.cleaned, true);
  assert.equal(instances.recordSafeToForget({ liveChild: false, stop: cleanup }), true);

  // Mismatch/unknown leave decisions never forget the record.
  assert.equal(instances.recordSafeToForget({ liveChild: false, stop: { action: "leave", cleaned: false } }), false);
  assert.equal(instances.recordSafeToForget({ liveChild: false, stop: null }), false);
  assert.equal(instances.recordSafeToForget({}), false);
  // The live ChildProcess handle path is proof by itself (it was just stopped).
  assert.equal(instances.recordSafeToForget({ liveChild: true, stop: null }), true);
});

test("a schema-v2 stop requires the complete identity; a missing field is UNKNOWN, never a silent skip", async () => {
  const instanceDirectory = "c:\\instances\\full-identity";
  const record = {
    schema: 2,
    instanceId: "full-identity",
    owner: instances.OWNER_ID,
    pid: 4242,
    processCreationTime: "2026-01-01T00:00:00.0000000Z",
    executablePath: "C:\\DeepSeek Harness.exe",
    serviceCommandLine: "\"C:\\DeepSeek Harness.exe\" --patch c:\\instances\\full-identity\\companion\\cordis.patch.yml",
    instanceDirectory,
  };
  const live = {
    pid: 4242,
    creationTime: record.processCreationTime,
    executablePath: record.executablePath,
    commandLine: record.serviceCommandLine,
  };
  const probe = async () => live;
  assert.equal(instances.missingServiceIdentity(record), null);
  assert.equal((await instances.decideStop(record, { probeProcess: probe })).action, "kill");

  // Every mandatory field: removing it must turn the decision into UNKNOWN, and
  // the reason must name the field (no silent skip, no kill).
  for (const [field, reason] of [
    ["processCreationTime", "no-recorded-creation-time"],
    ["executablePath", "no-recorded-executable-path"],
    ["serviceCommandLine", "no-recorded-service-command-line"],
    ["instanceDirectory", "no-recorded-instance-directory"],
  ]) {
    const broken = { ...record, [field]: null };
    const decision = await instances.decideStop(broken, { probeProcess: probe });
    assert.equal(decision.action, "leave", `${field}: must not authorise a kill`);
    assert.equal(decision.status, instances.PROCESS_IDENTITY.UNKNOWN);
    assert.equal(decision.reason, reason);
    let killCalls = 0;
    const result = await instances.stopVerified(broken, {
      probeProcess: probe,
      killTree: async () => {
        killCalls += 1;
      },
    });
    assert.equal(killCalls, 0, `${field}: no taskkill may be attempted`);
    assert.equal(result.cleaned, false);
  }

  // The live command line is part of identity too: unreadable means UNKNOWN, a
  // different command line means MISMATCH; neither may kill.
  const commandLineMissing = await instances.decideStop(record, {
    probeProcess: async () => ({ ...live, commandLine: undefined }),
  });
  assert.equal(commandLineMissing.action, "leave");
  assert.equal(commandLineMissing.reason, "command-line-unknown");
  const foreignCommand = await instances.decideStop(record, {
    probeProcess: async () => ({ ...live, commandLine: "\"C:\\other.exe\" --patch c:\\instances\\other" }),
  });
  assert.equal(foreignCommand.action, "leave");
  assert.equal(foreignCommand.status, instances.PROCESS_IDENTITY.MISMATCH);
  assert.equal(foreignCommand.reason, "command-line-mismatch");

  // And the stop-target resolver refuses to "repair" an incomplete record from a
  // listener: identity-unknown/incomplete is fail-closed.
  const repaired = await instances.resolveStopTarget({ ...record, serviceCommandLine: null }, {
    probeProcess: async () => null,
    probeListener: async () => ({
      pid: 777,
      creationTime: live.creationTime,
      executablePath: live.executablePath,
      commandLine: live.commandLine,
    }),
    platform: "win32",
  });
  assert.match(repaired.blocked, /^record-identity-incomplete:/u);
});

test("taskkill's exit code and an unconfirmed exit keep the record, identity and token", async () => {
  const record = {
    schema: 2,
    instanceId: "kill-semantics",
    owner: instances.OWNER_ID,
    pid: 4242,
    processCreationTime: "2026-01-01T00:00:00.0000000Z",
    executablePath: "C:\\DeepSeek Harness.exe",
    serviceCommandLine: "\"C:\\DeepSeek Harness.exe\" --patch c:\\instances\\kill-semantics\\companion\\cordis.patch.yml",
    instanceDirectory: "c:\\instances\\kill-semantics",
    state: "running",
  };
  const live = {
    pid: 4242,
    creationTime: record.processCreationTime,
    executablePath: record.executablePath,
    commandLine: record.serviceCommandLine,
  };

  // 1. taskkill exit code != 0: not killed, not cleaned, cleanup-pending persisted.
  const failedCalls = { pending: [], removed: [] };
  const failed = await instances.stopVerified(record, {
    probeProcess: async () => live,
    killTree: async () => ({ ok: false, exitCode: 5 }),
    removeRecord: () => failedCalls.removed.push("record"),
    forgetSecret: () => failedCalls.removed.push("token"),
    markCleanupPending: (_entry, decision) => failedCalls.pending.push(decision.reason),
  });
  assert.equal(failed.killed, false);
  assert.equal(failed.cleaned, false);
  assert.equal(failed.killExitCode, 5);
  assert.deepEqual(failedCalls.removed, []);
  assert.deepEqual(failedCalls.pending, ["taskkill-failed"]);

  // 2. taskkill exit 0 but the identity is still alive: exit 0 is not proof.
  const unconfirmedCalls = { pending: [], removed: [] };
  const unconfirmed = await instances.stopVerified(record, {
    probeProcess: async () => live,
    killTree: async () => ({ ok: true, exitCode: 0 }),
    waitForGone: async () => false,
    removeRecord: () => unconfirmedCalls.removed.push("record"),
    forgetSecret: () => unconfirmedCalls.removed.push("token"),
    markCleanupPending: (_entry, decision) => unconfirmedCalls.pending.push(decision.reason),
  });
  assert.equal(unconfirmed.killed, true);
  assert.equal(unconfirmed.cleaned, false, "a successful taskkill is not a proven exit");
  assert.deepEqual(unconfirmedCalls.removed, []);
  assert.deepEqual(unconfirmedCalls.pending, ["process-still-alive"]);

  // 3. A failed probe is UNKNOWN: cleanup-pending, record and token retained.
  const probeFailed = await instances.stopVerified(record, {
    probeProcess: async () => instances.PROBE_FAILED,
    markCleanupPending: () => {},
  });
  assert.equal(probeFailed.action, "leave");
  assert.equal(probeFailed.cleaned, false);

  // 4. Taskkill invoked and the identity re-probe proves it gone: clean both.
  const cleanCalls = { removed: [], secrets: [] };
  const clean = await instances.stopVerified(record, {
    probeProcess: async () => live,
    killTree: async () => ({ ok: true, exitCode: 0 }),
    waitForGone: async () => true,
    removeRecord: (entry) => cleanCalls.removed.push(entry.instanceId),
    forgetSecret: (instanceId) => cleanCalls.secrets.push(instanceId),
  });
  assert.equal(clean.killed, true);
  assert.equal(clean.cleaned, true);
  assert.deepEqual(cleanCalls.removed, ["kill-semantics"]);
  assert.deepEqual(cleanCalls.secrets, ["kill-semantics"]);
});

test("a lost coordination claim forbids the kill (Node-side fencing)", async () => {
  const record = {
    schema: 2,
    instanceId: "claim-fencing",
    owner: instances.OWNER_ID,
    pid: 4242,
    processCreationTime: "2026-01-01T00:00:00.0000000Z",
    executablePath: "C:\\DeepSeek Harness.exe",
    serviceCommandLine: "\"C:\\DeepSeek Harness.exe\" --patch c:\\instances\\claim-fencing\\companion\\cordis.patch.yml",
    instanceDirectory: "c:\\instances\\claim-fencing",
  };
  const live = {
    pid: 4242,
    creationTime: record.processCreationTime,
    executablePath: record.executablePath,
    commandLine: record.serviceCommandLine,
  };
  let kills = 0;
  let pending = null;
  const result = await instances.stopVerified(record, {
    probeProcess: async () => live,
    assertClaim: () => false,
    killTree: async () => {
      kills += 1;
      return { ok: true, exitCode: 0 };
    },
    markCleanupPending: (_entry, decision) => {
      pending = decision.reason;
    },
  });
  assert.equal(kills, 0, "a lost claim must never authorise taskkill");
  assert.equal(result.killed, false);
  assert.equal(result.cleaned, false);
  assert.equal(pending, "claim-lost");
});

test("a foreign authority cleanup needs proven-gone process facts, not a corrupted command line", async () => {
  const record = {
    schema: 2,
    instanceId: "corrupt-identity",
    owner: instances.OWNER_ID,
    pid: 4242,
    processCreationTime: "2026-01-01T00:00:00.0000000Z",
    executablePath: "C:\\DeepSeek Harness.exe",
    // The recorded command line no longer matches the live one (corruption / stale
    // record). That proves a MISMATCH, not that the service disappeared.
    serviceCommandLine: "\"C:\\DeepSeek Harness.exe\" --patch c:\\instances\\mojibake",
    instanceDirectory: "c:\\instances\\corrupt-identity",
    authority: "127.0.0.1:5555",
    port: 5555,
  };
  const target = await instances.resolveStopTarget(record, {
    probeProcess: async () => ({
      pid: 4242,
      creationTime: record.processCreationTime,
      executablePath: record.executablePath,
      commandLine: "\"C:\\DeepSeek Harness.exe\" --patch c:\\instances\\someone-else",
    }),
    probeListener: async () => ({
      pid: 777,
      creationTime: "2026-02-02T00:00:00.0000000Z",
      executablePath: "C:\\other.exe",
      commandLine: "other.exe unrelated",
    }),
    platform: "win32",
  });
  assert.equal(
    target.cleanupOnly,
    undefined,
    "a command-line mismatch must not delete the record/token while the service may be alive",
  );
  assert.equal(target.blocked, "authority-foreign");

  // A genuinely recycled PID (creation-time mismatch) plus a foreign listener IS a
  // proven-gone original service and may be cleaned up.
  const recycled = await instances.resolveStopTarget(
    { ...record, processCreationTime: "2000-01-01T00:00:00.0000000Z" },
    {
      probeProcess: async () => ({
        pid: 4242,
        creationTime: "2026-12-09T00:00:00.0000000Z",
        executablePath: record.executablePath,
        commandLine: record.serviceCommandLine,
      }),
      probeListener: async () => ({
        pid: 777,
        creationTime: "2026-02-02T00:00:00.0000000Z",
        executablePath: "C:\\other.exe",
        commandLine: "other.exe unrelated",
      }),
      platform: "win32",
    },
  );
  assert.equal(recycled.cleanupOnly, true);
});

test("the stop resolver refuses an incomplete schema-v2 record before any listener repair", async () => {
  const record = {
    schema: 2,
    instanceId: "incomplete-stop",
    owner: instances.OWNER_ID,
    pid: 999,
    processCreationTime: "2000-01-01T00:00:00.0000000Z",
    executablePath: "C:\\old.exe",
    serviceCommandLine: "\"C:\\old.exe\" --patch c:\\instances\\incomplete-stop",
    // instanceDirectory intentionally missing: a v2 stop identity is incomplete.
    authority: "127.0.0.1:5555",
    port: 5555,
  };
  const target = await instances.resolveStopTarget(record, {
    probeProcess: async () => null,
    probeListener: async () => ({
      pid: 777,
      creationTime: "2026-12-09T00:00:00.0000000Z",
      executablePath: "C:\\DeepSeek Harness.exe",
      commandLine: "DeepSeek Harness.exe --patch c:\\instances\\incomplete-stop\\companion\\cordis.patch.yml",
    }),
    platform: "win32",
  });
  assert.equal(target.blocked, "record-identity-incomplete:instanceDirectory");
  assert.equal(target.record, undefined, "no listener 'repair' may make an incomplete v2 record killable");
});

test("a reaper tombstone is deleted with its token only after the service is re-proven gone", async () => {
  const record = {
    schema: 2,
    instanceId: "tombstone",
    owner: instances.OWNER_ID,
    pid: 4242,
    processCreationTime: "2026-01-01T00:00:00.0000000Z",
    executablePath: "C:\\DeepSeek Harness.exe",
    serviceCommandLine: "\"C:\\DeepSeek Harness.exe\" --patch c:\\instances\\tombstone\\companion\\cordis.patch.yml",
    instanceDirectory: "c:\\instances\\tombstone",
    state: "stopped",
    stopVerified: true,
  };
  const live = {
    pid: 4242,
    creationTime: record.processCreationTime,
    executablePath: record.executablePath,
    commandLine: record.serviceCommandLine,
  };

  // Not a tombstone: nothing is ever deleted.
  const notStopped = await instances.cleanupStoppedRecord({ ...record, state: "running" }, {
    probeProcess: async () => null,
  });
  assert.equal(notStopped.cleaned, false);
  assert.equal(notStopped.reason, "not-stopped");

  // Unreadable probe / still-alive identity: keep the tombstone (and token).
  let removed = 0;
  const unknown = await instances.cleanupStoppedRecord(record, {
    probeProcess: async () => instances.PROBE_FAILED,
    removeRecord: () => {
      removed += 1;
    },
    forgetSecret: () => {
      removed += 1;
    },
  });
  assert.equal(unknown.cleaned, false);
  assert.equal(removed, 0);
  const stillThere = await instances.cleanupStoppedRecord(record, { probeProcess: async () => live });
  assert.equal(stillThere.cleaned, false);
  assert.equal(stillThere.reason, "verified");

  // Proven gone: delete the tombstone and the token together.
  const calls = [];
  const gone = await instances.cleanupStoppedRecord(record, {
    probeProcess: async () => null,
    removeRecord: (entry) => calls.push(`record:${entry.instanceId}`),
    forgetSecret: (instanceId) => calls.push(`token:${instanceId}`),
  });
  assert.equal(gone.cleaned, true);
  assert.deepEqual(calls.sort(), ["record:tombstone", "token:tombstone"]);
});


test("window liveness is tri-state: only a proven-missing PID counts as dead", async () => {
  const aliveProbe = async (command, args, options, callback) => callback(null, "ALIVE\r\n");
  const missingProbe = async (command, args, options, callback) => callback(null, "MISSING\r\n");
  const failedProbe = async (command, args, options, callback) => callback(new Error("blocked"), "");
  assert.equal(await instances.probeProcessAlive(4242, { execFile: aliveProbe, platform: "win32" }), true);
  assert.equal(await instances.probeProcessAlive(4242, { execFile: missingProbe, platform: "win32" }), false);
  assert.equal(await instances.probeProcessAlive(4242, { execFile: failedProbe, platform: "win32" }), null);
  assert.equal(await instances.probeProcessAlive(4242, { platform: "linux" }), null);
  assert.equal(await instances.probeProcessAlive(0, { platform: "win32" }), null);
});

test("the process probe distinguishes a missing PID from a failed probe", async () => {
  const probe = async (command, args, options, callback) => {
    assert.equal(command, "powershell.exe");
    callback(null, "2026-01-01T00:00:00.0000000Z|C:\\Windows\\System32\\cmd.exe\r\n");
  };
  const result = await instances.probeWindowsProcess(4242, { execFile: probe, platform: "win32" });
  assert.deepEqual(result, { pid: 4242, creationTime: "2026-01-01T00:00:00.0000000Z", executablePath: "C:\\Windows\\System32\\cmd.exe" });
  const missing = async (command, args, options, callback) => callback(null, "MISSING\r\n");
  assert.equal(await instances.probeWindowsProcess(4242, { execFile: missing, platform: "win32" }), null);
  // A failed/timed-out probe must be PROBE_FAILED (unknown), never null (gone):
  // null authorises cleanup of the record, which would orphan a live instance.
  const failed = async (command, args, options, callback) => callback(new Error("powershell timeout"), "");
  assert.deepEqual(
    await instances.probeWindowsProcess(4242, { execFile: failed, platform: "win32" }),
    instances.PROBE_FAILED,
  );
  const garbage = async (command, args, options, callback) => callback(null, "not a process answer\r\n");
  assert.deepEqual(
    await instances.probeWindowsProcess(4242, { execFile: garbage, platform: "win32" }),
    instances.PROBE_FAILED,
  );
  assert.equal(await instances.probeWindowsProcess(4242, { platform: "linux" }), null);
  // And the identity classifier maps the sentinel to UNKNOWN, not GONE.
  const record = {
    instanceId: "p",
    owner: instances.OWNER_ID,
    pid: 4242,
    processCreationTime: "2026-01-01T00:00:00.0000000Z",
    executablePath: "C:\\Windows\\System32\\cmd.exe",
  };
  const identity = await instances.probeRecordIdentity(record, { probeProcess: async () => instances.PROBE_FAILED });
  assert.equal(identity.status, instances.PROCESS_IDENTITY.UNKNOWN);
  assert.equal(identity.reason, "probe-error");
  assert.equal((await instances.verifyInstance(record, { probeProcess: async () => instances.PROBE_FAILED })).reason, "process-unknown");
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

test("restored instances re-validate the persisted DSH version so theme sync stays active", () => {
  const supported = instances.dshCompatibility("0.2.2-rc.5");
  assert.equal(supported.ok, true);
  assert.equal(supported.reason, "supported");
  assert.equal(supported.dshVersion, "0.2.2-rc.5");
  assert.equal(instances.dshCompatibility("0.2.2-rc.5", { source: "instance-record" }).source, "instance-record");
  const unsupported = instances.dshCompatibility("0.3.0");
  assert.equal(unsupported.ok, false);
  assert.equal(unsupported.reason, "unsupported-dsh:0.3.0");
  const unknown = instances.dshCompatibility(null);
  assert.equal(unknown.ok, false);
  assert.equal(unknown.reason, "dsh-version-unknown");
  // The restore path must actually re-validate the record's version (a fresh start
  // was the only probe before the fix, which left theme sync dead after a reload).
  const view = fs.readFileSync(path.join(root, "chat", "view.js"), "utf8");
  assert.ok(view.includes("ensureRestoredCompatibility(chosen)"), "the restore path must re-establish compatibility");
  assert.ok(view.includes("dshCompatibility(record.dshVersion"), "the restored record's dshVersion must be re-validated");
});

test("adoption is limited to this window's own record or a provably dead window", () => {
  const fresh = "2026-01-01T00:09:55.000Z";
  const stale = "2026-01-01T00:00:00.000Z";
  const base = { owner: instances.OWNER_ID, workspaceKey: "ws" };
  const ownRunning = { ...base, instanceId: "a", windowId: "mine", state: "running", heartbeatAt: fresh };
  const ownDormant = { ...base, instanceId: "b", windowId: "mine", state: "dormant", heartbeatAt: fresh };
  const foreignLive = { ...base, instanceId: "c", windowId: "other", state: "running", heartbeatAt: fresh, windowProcessId: 111 };
  const foreignDead = { ...base, instanceId: "d", windowId: "third", state: "running", heartbeatAt: stale, windowProcessId: 222 };

  // (a) this window's own record (dormant after reload, running after a Chat reopen).
  assert.equal(instances.canAdopt(ownDormant, { windowId: "mine", windowAlive: null }), true);
  assert.equal(instances.canAdopt(ownRunning, { windowId: "mine", windowAlive: null }), true);
  // (b) a foreign record only when its owning window process is provably dead
  // AND its heartbeat is stale. During a reload the old host PID is already dead
  // while the new host is about to adopt; a fresh heartbeat must block stealing.
  assert.equal(instances.canAdopt(foreignDead, { windowId: "mine", windowAlive: false }), true);
  assert.equal(
    instances.canAdopt(foreignLive, {
      windowId: "mine",
      windowAlive: false,
      now: Date.parse(fresh) + 5000,
      staleMs: 90_000,
    }),
    false,
    "a fresh foreign record must not be adopted merely because its old host PID is dead",
  );
  // A live other window's instance is never adopted, stale or not.
  assert.equal(instances.canAdopt(foreignLive, { windowId: "mine", windowAlive: true }), false);
  assert.equal(instances.canAdopt({ ...foreignLive, heartbeatAt: stale }, { windowId: "mine", windowAlive: true }), false);
  // Unknown liveness counts as live.
  assert.equal(instances.canAdopt(foreignLive, { windowId: "mine", windowAlive: null }), false);

  const aliveFor = (record) => (record.instanceId === "c" ? true : record.instanceId === "d" ? false : null);
  // A foreign live window is never chosen, even when it is the freshest candidate.
  assert.equal(instances.chooseRestorable([foreignLive], { workspaceKey: "ws", windowId: "mine", windowAlive: aliveFor }), null);
  assert.equal(
    instances.chooseRestorable([foreignLive, ownDormant], { workspaceKey: "ws", windowId: "mine", windowAlive: aliveFor }).instanceId,
    "b",
  );
  // A crashed window's record may be adopted when nothing of ours exists.
  assert.equal(
    instances.chooseRestorable([foreignLive, foreignDead], { workspaceKey: "ws", windowId: "mine", windowAlive: aliveFor }).instanceId,
    "d",
  );
});

test("the stale-heartbeat janitor never touches a live other window's record", () => {
  const now = Date.parse("2026-01-01T00:10:00.000Z");
  const fresh = new Date(now - 5000).toISOString();
  const stale = new Date(now - 600000).toISOString();
  const base = { owner: instances.OWNER_ID, workspaceKey: "ws", state: "running", heartbeatAt: stale };
  const ownStale = { ...base, instanceId: "a", windowId: "mine", windowProcessId: 101 };
  const foreignLiveStale = { ...base, instanceId: "b", windowId: "other", windowProcessId: 111 };
  const foreignDeadStale = { ...base, instanceId: "c", windowId: "third", windowProcessId: 222 };

  // This window's own stale record: the janitor may attempt a verified stop.
  assert.equal(instances.janitorDecision(ownStale, { windowId: "mine", now }), "stop");
  // A foreign window that is alive (proven) is never killed.
  assert.equal(instances.janitorDecision(foreignLiveStale, { windowId: "mine", windowAlive: true, now }), "skip");
  // Unknown liveness: do nothing.
  assert.equal(instances.janitorDecision(foreignLiveStale, { windowId: "mine", windowAlive: null, now }), "skip");
  // A provably dead foreign window may be cleaned up (stop still re-verifies the
  // process identity before killing).
  assert.equal(instances.janitorDecision(foreignDeadStale, { windowId: "mine", windowAlive: false, now }), "stop");
  // A live heartbeat is never reaped, even for a dead window (reload race).
  assert.equal(instances.janitorDecision({ ...foreignDeadStale, heartbeatAt: fresh }, { windowId: "mine", windowAlive: false, now }), "skip");
  // A record already marked stale is left alone.
  assert.equal(instances.janitorDecision({ ...foreignDeadStale, state: "stale" }, { windowId: "mine", windowAlive: false, now }), "skip");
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
      brand: sync.BRAND_PALETTE,
      fallbacks: sync.FALLBACK_COLORS,
      contractVersion: sync.THEME_CONTRACT_VERSION,
      probedIds: sync.PROBED_COLOR_IDS,
      extraTokens: {},
      editorFamily: "Consolas",
      editorSizePx: 14,
      editorWeight: "400",
      editorLineHeight: 1.5,
    },
  };
}

/**
 * Run the shell script emitted by `renderShell()` in a minimal fake Webview DOM.
 *
 * The shell's relay logic (host <-> frame envelopes) only exists inside the
 * generated `<script>`, so a source grep cannot prove it works — a behavioural
 * harness is the honest test. It exposes:
 *  - `sendHost(data)` — a message from the extension host into the Webview;
 *  - `connectFrame(url)` — the host "connected" state that sets the frame origin;
 *  - `sendFrame(data)` — a message the DSH frame posts to the shell;
 *  - `posted` / `framePosts` — what the shell sent to the host / into the frame.
 */
function loadShell(html, options = {}) {
  const script = /<script nonce="[^"]*">([\s\S]*?)<\/script>/u.exec(html);
  assert.ok(script, "renderShell must emit exactly one inline script");
  const posted = [];
  const framePosts = [];
  let messageHandler = null;
  let observerObserves = 0;
  let observerDisconnects = 0;
  /** `--vscode-*` custom property names the shell reads through readColors(). */
  const styleValues = {
    "--vscode-font-size": options.fontSize ?? "13px",
    "--vscode-font-family": options.fontFamily ?? "Segoe UI",
  };
  const setColors = (colors) => {
    for (const [id, value] of Object.entries(colors)) {
      styleValues[`--vscode-${id.replace(/\./gu, "-")}`] = value;
    }
  };
  setColors(options.colors ?? {});
  const classList = new Set();
  if (options.highContrast === true) classList.add(options.dark === true ? "vscode-high-contrast" : "vscode-high-contrast-light");
  if (options.dark === true) classList.add("vscode-dark");

  function fakeElement(extra = {}) {
    const listeners = new Map();
    return Object.assign(
      {
        style: { colorScheme: "", setProperty() {}, removeProperty() {} },
        dataset: {},
        classList: { contains: (name) => classList.has(name) },
        hidden: true,
        textContent: "",
        addEventListener(type, handler) {
          const list = listeners.get(type) ?? [];
          list.push(handler);
          listeners.set(type, list);
        },
        dispatch(type, event = {}) {
          for (const handler of listeners.get(type) ?? []) handler(event);
        },
        setAttribute() {},
        removeAttribute() {},
        hasAttribute: () => false,
      },
      extra,
    );
  }

  const body = fakeElement({
    style: {
      colorScheme: "",
      setProperty() {},
      removeProperty() {},
      getPropertyValue: (name) => styleValues[name] || "",
    },
  });
  const frame = fakeElement({
    src: "",
    contentWindow: { postMessage: (message, origin) => framePosts.push({ message, origin }) },
  });
  const elements = {
    frame,
    overlay: fakeElement(),
    spinner: fakeElement(),
    "overlay-title": fakeElement(),
    "overlay-detail": fakeElement(),
    "overlay-error": fakeElement(),
    "overlay-retry": fakeElement(),
  };
  const document_ = { body, documentElement: fakeElement(), getElementById: (id) => elements[id] ?? null };
  const window_ = {
    parent: null,
    location: { origin: "vscode-webview://frame" },
    addEventListener(type, handler) {
      if (type === "message") messageHandler = handler;
    },
  };
  window_.parent = window_;
  const sandbox = {
    acquireVsCodeApi: () => ({ postMessage: (message) => posted.push(message) }),
    console,
    document: document_,
    getComputedStyle: (element) => element.style,
    location: window_.location,
    matchMedia: () => ({ addEventListener() {}, matches: options.highContrast === true }),
    MutationObserver: class {
      observe() {
        observerObserves += 1;
      }
      disconnect() {
        observerDisconnects += 1;
      }
    },
    setTimeout: (fn, ms) => {
      // Keep the shell's delayed re-apply from keeping the test process alive.
      void fn;
      void ms;
      return 0;
    },
    clearTimeout: () => {},
    URL,
    window: window_,
  };
  vm.runInNewContext(script[1], sandbox, { filename: "skill-studio-shell-inline.js" });
  const sendHost = (data) => messageHandler({ data, origin: "vscode-webview://frame", source: null });
  const connectFrame = (url = "http://127.0.0.1:5555/") => sendHost({ type: "state", status: "connected", url });
  const sendFrame = (data, origin = "http://127.0.0.1:5555") =>
    messageHandler({ data, origin, source: frame.contentWindow });
  /** Simulate the iframe `load` event (the shell then builds + posts a payload). */
  const frameLoad = () => frame.dispatch("load");
  return {
    posted,
    framePosts,
    sendHost,
    connectFrame,
    sendFrame,
    frameLoad,
    setColors,
    lastPayload: () => {
      const applies = framePosts.filter((entry) => entry.message.type === "skill-studio/theme");
      return applies.length > 0 ? applies[applies.length - 1].message.payload : null;
    },
    observerObserves: () => observerObserves,
    observerDisconnects: () => observerDisconnects,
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

// ------------------------------------------------- shell appearance (behavioural)

/** A representative SKILL Studio Light resolved-colour probe map. */
function skillStudioLightColors() {
  return {
    "editor.background": "#ffffff",
    foreground: "#20314a",
    "descriptionForeground": "#697e97",
    "disabledForeground": "#8fa0b4",
    "panel.border": "#e1e7ef",
    "button.background": "#087e72",
    "button.hoverBackground": "#056d64",
    "button.secondaryBackground": "#edf3f9",
    focusBorder: "#31a795",
    "textLink.foreground": "#087e72",
    "input.background": "#ffffff",
    "dropdown.background": "#ffffff",
    "sideBar.background": "#ffffff",
    "sideBar.border": "#e1e7ef",
    "editorGroup.border": "#e1e7ef",
    "editorWidget.background": "#ffffff",
    "editorWidget.border": "#dce5ee",
    "menu.background": "#ffffff",
    "notifications.background": "#ffffff",
    "editorHoverWidget.background": "#ffffff",
    "editorHoverWidget.foreground": "#223851",
    "list.hoverBackground": "#eef5f8",
    "list.activeSelectionBackground": "#e5f6ef",
    "list.inactiveSelectionBackground": "#f0f6f4",
    "scrollbarSlider.background": "#9aaabd33",
    "scrollbarSlider.hoverBackground": "#8198ae66",
    "textCodeBlock.background": "#f3f6f5",
    "editorGroupHeader.tabsBackground": "#ebf0ee",
    "editorInfo.foreground": "#317dc0",
    errorForeground: "#c65d5d",
    "editorWarning.foreground": "#ad6517",
    "gitDecoration.addedResourceForeground": "#16846f",
  };
}

test("the shell builds the same token layer as the DSH Theme contract", () => {
  const colors = skillStudioLightColors();
  const shell = loadShell(renderShell(shellOptions()), { colors });
  shell.connectFrame();
  shell.frameLoad();
  const payload = shell.lastPayload();
  assert.ok(payload, "the shell must post a payload on frame load");
  const expected = sync.buildTokenOverrides({ kind: sync.THEME_KIND.LIGHT, colors });
  assert.deepEqual(payload.tokens, expected);
  assert.equal(payload.colors.accent, sync.BRAND_PALETTE.light.accent);
  assert.equal(payload.tokens["--dsw-alias-brand-primary"].light, "#087E72");
  assert.equal(payload.tokens["--dsw-alias-button-info-fill"].light, "#087E72");
  // The neutral code surface is not the cold-blue `#EDF3F9` used before.
  assert.equal(payload.tokens["--dsw-alias-markdown-code-block"].light, "#f3f6f5");
});

test("a live VS Code theme switch keeps the brand and follows the new base", () => {
  const shell = loadShell(renderShell(shellOptions()), { colors: skillStudioLightColors() });
  shell.connectFrame();
  shell.frameLoad();
  const first = shell.lastPayload();
  // The user switches to a different light theme with a blue button colour.
  shell.setColors({
    "editor.background": "#fafafa",
    foreground: "#1f1f1f",
    "descriptionForeground": "#616161",
    "button.background": "#0078d4",
    "button.hoverBackground": "#026ec1",
    focusBorder: "#0090f1",
    "textLink.foreground": "#0066bf",
    "editorInfo.foreground": "#0063b1",
  });
  shell.frameLoad();
  const second = shell.lastPayload();
  assert.ok(second.revision > first.revision, "a re-apply must carry a newer revision");
  // Brand is stable; the base follows the new theme.
  assert.deepEqual(second.tokens["--dsw-alias-brand-primary"], first.tokens["--dsw-alias-brand-primary"]);
  assert.equal(second.tokens["--dsw-alias-button-info-fill"].light, "#087E72");
  assert.equal(second.tokens["--dsw-alias-border-selected"].light, "#31A795");
  assert.equal(second.tokens["--dsw-alias-label-primary"].light, "#1f1f1f");
  assert.equal(second.tokens["--dsw-alias-bg-base"].light, "#fafafa");
  assert.equal(second.colors.accent, "#0C8E7B");
});

test("a high-contrast shell payload defers the brand to the editor", () => {
  const colors = {
    ...skillStudioLightColors(),
    "editor.background": "#000000",
    foreground: "#ffffff",
    contrastBorder: "#6fc3df",
    "panel.border": "#6fc3df",
    "button.background": "#000000",
  };
  const shell = loadShell(renderShell(shellOptions()), { colors, highContrast: true, dark: true });
  shell.connectFrame();
  shell.frameLoad();
  const payload = shell.lastPayload();
  assert.equal(payload.themeKind, "high-contrast");
  assert.equal(payload.tokens["--dsw-alias-border-l1"].light, "#6fc3df");
  assert.deepEqual(payload.tokens["--dsw-alias-brand-primary"], { light: "#000000", dark: "#000000" });
  assert.equal(payload.tokens["--dsw-alias-button-info-fill"].light, "#000000");
});

test("the shell mirrors the contract's sparse High Contrast fallback and extra gating", () => {
  const colors = { "editor.background": "#000000", foreground: "#ffffff" };
  const options = shellOptions();
  options.themeConfig.extraTokens = {
    "--dsw-alias-brand-primary": { light: "#ff0000", dark: "#ff0000" },
    "--dsw-alias-chart-messages": { light: "#111111", dark: "#222222" },
  };
  const shell = loadShell(renderShell(options), { colors, highContrast: true, dark: true });
  shell.connectFrame();
  shell.frameLoad();
  const payload = shell.lastPayload();
  const expected = sync.buildTokenOverrides({
    kind: sync.THEME_KIND.HIGH_CONTRAST_DARK,
    colors,
    extraTokens: options.themeConfig.extraTokens,
  });
  assert.deepEqual(payload.tokens, expected, "browser and host resolution must stay identical");
  // The extra brand override is suppressed; the unmanaged token still applies.
  assert.equal(payload.tokens["--dsw-alias-brand-primary"].light, "#ffffff");
  assert.equal(payload.tokens["--dsw-alias-chart-messages"].light, "#111111");
  // The diagnostic accent follows the contrast tone, not the ordinary palette.
  assert.equal(payload.colors.accent, "#ffffff");
});

test("the shell mirrors the contract's complete High Contrast resolution", () => {
  const colors = completeHighContrastColors();
  const shell = loadShell(renderShell(shellOptions()), { colors, highContrast: true, dark: true });
  shell.connectFrame();
  shell.frameLoad();
  const payload = shell.lastPayload();
  assert.deepEqual(payload.tokens, sync.buildTokenOverrides({ kind: sync.THEME_KIND.HIGH_CONTRAST_DARK, colors }));
  assert.equal(payload.tokens["--dsw-alias-border-l1"].light, colors.contrastBorder);
});

test("the shell applies a user extraToken over the brand default and drops unknown names", () => {
  const options = shellOptions();
  options.themeConfig.extraTokens = {
    "--dsw-alias-brand-primary": { light: "#123456", dark: "#abcdef" },
    "--dsw-alias-chart-messages": { light: "#111111", dark: "#222222" },
    "--evil-token": { light: "#111111", dark: "#222222" },
  };
  const shell = loadShell(renderShell(options), { colors: skillStudioLightColors() });
  shell.connectFrame();
  shell.frameLoad();
  const payload = shell.lastPayload();
  assert.deepEqual(payload.tokens["--dsw-alias-brand-primary"], { light: "#123456", dark: "#abcdef" });
  assert.deepEqual(payload.tokens["--dsw-alias-chart-messages"], { light: "#111111", dark: "#222222" });
  assert.equal(payload.tokens["--evil-token"], undefined);
});

test("the shell relays the companion theme state under the host protocol type", () => {
  // Behavioural, not a source grep: the relay envelope is the defect (spreading the
  // companion message last overwrote the host "theme-state" type with
  // "skill-studio/theme-state", which the host never matches).
  assert.equal(MESSAGE.THEME_STATE, "theme-state");
  const shell = loadShell(renderShell(shellOptions()));
  shell.connectFrame();
  const companionState = {
    type: "skill-studio/theme-state",
    strategy: "official-override-tokens",
    applied: 42,
    revision: 7,
    tokens: 42,
    dropped: 1,
    refused: "stale-revision",
    ok: false,
    typography: { sizes: { text: 13 } },
    clearError: "clear failed",
    dark: true,
  };
  shell.sendFrame(companionState);
  const relayed = shell.posted.filter((message) => typeof message?.type === "string" && message.type.includes("theme-state"));
  assert.equal(relayed.length, 1, "the companion state must be relayed exactly once");
  assert.equal(relayed[0].type, "theme-state", "the host protocol type must win over the companion envelope type");
  for (const [field, value] of Object.entries(companionState)) {
    if (field === "type") continue;
    assert.deepEqual(relayed[0][field], value, `the relay must preserve the companion field "${field}"`);
  }
  // The bridge-ready relay stays on its own host protocol type.
  shell.sendFrame({ type: "skill-studio/theme-bridge-ready", version: "0.4.0" });
  const ready = shell.posted.find((message) => message.type === "theme-bridge-ready");
  assert.ok(ready, "the bridge-ready message must still be relayed");
  assert.equal(ready.version, "0.4.0");
});

test("the shell retracts the applied palette when theme sync is disabled", () => {
  const shell = loadShell(renderShell(shellOptions()));
  shell.connectFrame();
  const disconnectsBefore = shell.observerDisconnects();
  shell.sendHost({ type: "theme", enabled: false, reason: "disabled-by-setting" });
  const clear = shell.framePosts.find((entry) => entry.message.type === "skill-studio/theme-clear");
  assert.ok(clear, "the shell must forward the clear message into the frame");
  assert.equal(clear.origin, "http://127.0.0.1:5555", "the clear must target the frame origin");
  assert.equal(clear.message.nonce, "abc123", "the clear must keep the per-instance nonce");
  assert.ok(shell.observerDisconnects() > disconnectsBefore, "disabling must stop the repaint observer");
  const cleared = shell.posted.find((message) => message.type === "theme-applied" && message.state?.cleared === true);
  assert.ok(cleared, "the clear must be reported to the host");

  // Re-enabling restarts the repaint observer and applies a fresh payload.
  const appliesBefore = shell.framePosts.filter((entry) => entry.message.type === "skill-studio/theme").length;
  const observesBefore = shell.observerObserves();
  shell.sendHost({
    type: "theme",
    enabled: true,
    editorFontFamily: "Consolas",
    editorFontSizePx: 14,
    editorFontWeight: "400",
    editorLineHeight: 1.5,
    extraTokens: {},
  });
  const applies = shell.framePosts.filter((entry) => entry.message.type === "skill-studio/theme");
  assert.equal(applies.length, appliesBefore + 1, "re-enabling must re-apply a fresh payload");
  assert.ok(applies[applies.length - 1].message.payload.revision > 0, "the fresh payload must carry a new revision");
  assert.ok(shell.observerObserves() > observesBefore, "re-enabling must restart live repaint pushes");

  // One literal on both sides: the companion cannot import extension code, so the
  // shared value is asserted rather than assumed.
  const companion = fs.readFileSync(path.join(root, "dsh-companion", "client.js"), "utf8");
  const clearLiteral = /CLEAR_TYPE = "([^"]+)"/u.exec(companion);
  assert.ok(clearLiteral, "the companion must declare CLEAR_TYPE");
  assert.equal(clearLiteral[1], sync.FRAME_MESSAGE.THEME_CLEAR);
  assert.equal(sync.FRAME_MESSAGE.THEME_CLEAR, "skill-studio/theme-clear");
  assert.equal(sync.FRAME_MESSAGE.THEME_RESET, undefined);
  assert.ok(!companion.includes("theme-reset"), "the retired clear type must be gone from the companion");
  assert.ok(!renderShell(shellOptions()).includes("theme-reset"), "the retired clear type must be gone from the shell");
});

test("the host sends the clear message when theme sync is disabled or inactive", () => {
  const view = fs.readFileSync(path.join(root, "chat", "view.js"), "utf8");
  assert.ok(view.includes("sendThemeDisabled("), "the host must have an explicit clear sender");
  // enabled:false is the host->shell contract the shell honours.
  assert.ok(/sendThemeDisabled\([\s\S]*?enabled: false/u.test(view), "the clear sender must post enabled:false");
  // Both the disabled-by-setting and the fail-closed (inactive) paths go through it.
  assert.ok(/if \(!this\.themeSyncEnabled\(\)\)[\s\S]{0,200}sendThemeDisabled/u.test(view));
  assert.ok(/if \(!this\.themeSyncActive\(\)\)[\s\S]{0,300}sendThemeDisabled/u.test(view));
});

test("theme diagnostics expose the companion's complete state", () => {
  // Host side of the relay contract: the shell now forwards `type: "theme-state"`
  // (behaviourally tested above), and this is the branch that must consume it.
  assert.equal(MESSAGE.THEME_STATE, "theme-state");
  const view = fs.readFileSync(path.join(root, "chat", "view.js"), "utf8");
  assert.ok(view.includes("case MESSAGE.THEME_STATE:"), "the host must handle the relayed theme-state message");
  // The companion reports dropped/refused/ok/clearError/typography; the host must
  // merge the full message instead of keeping five fields.
  assert.ok(/this\.themeState = \{\s*\.\.\./u.test(view), "the full companion state must be merged");
  for (const field of ["dropped", "refused", "ok", "clearError", "typography", "bridgeState: this.themeState"]) {
    assert.ok(view.includes(field), `diagnostics must expose the companion field "${field}"`);
  }
  assert.ok(/themeDropped: this\.themeState\.dropped/u.test(view), "the dropped count must reach diagnostics state");
  assert.ok(/themeRefused: this\.themeState\.refused/u.test(view), "the refused reason must reach diagnostics state");
});

// ------------------------------------------------- P2-08: CSPRNG nonce source

test("createNonce uses a CSPRNG and keeps the loader nonce shape", () => {
  const nonce = diagnostics.createNonce();
  assert.match(nonce, /^[A-Za-z0-9_-]{16,128}$/u, "the nonce must satisfy the companion host pattern");
  assert.equal(nonce.length, 64, "32 CSPRNG bytes must hex-encode to 64 characters");
  assert.match(nonce, /^[0-9a-f]{64}$/u, "the nonce must be lowercase hex");
  // 64 independent 256-bit draws never repeat in practice.
  const generated = new Set();
  for (let index = 0; index < 64; index += 1) generated.add(diagnostics.createNonce());
  assert.equal(generated.size, 64, "every nonce must be independently generated");
});

test("createNonce reads the platform CSPRNG, never Math.random", () => {
  const webCrypto = globalThis.crypto;
  assert.ok(webCrypto && typeof webCrypto.getRandomValues === "function", "Web Crypto must be available");
  const originalGetRandomValues = webCrypto.getRandomValues;
  const draws = [];
  webCrypto.getRandomValues = function patched(buffer) {
    draws.push(buffer.length);
    return originalGetRandomValues.call(webCrypto, buffer);
  };
  const originalRandom = Math.random;
  let mathRandomCalls = 0;
  Math.random = function tracked() {
    mathRandomCalls += 1;
    return originalRandom();
  };
  try {
    assert.match(diagnostics.createNonce(), /^[0-9a-f]{64}$/u);
  } finally {
    webCrypto.getRandomValues = originalGetRandomValues;
    Math.random = originalRandom;
  }
  assert.deepEqual(draws, [32], "one nonce must consume exactly 32 CSPRNG bytes");
  assert.equal(mathRandomCalls, 0, "Math.random must never contribute to a security nonce");
});

test("createNonce fails closed when no CSPRNG exists", () => {
  const source = fs.readFileSync(path.join(root, "diagnostics.js"), "utf8");
  assert.ok(!source.includes("Math.random("), "diagnostics.js must not call Math.random");
  assert.ok(source.includes("getRandomValues"), "diagnostics.js must use the platform CSPRNG");
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, "crypto");
  Object.defineProperty(globalThis, "crypto", { value: undefined, configurable: true });
  try {
    assert.throws(
      () => diagnostics.createNonce(),
      /cryptographically secure random source/u,
      "a host without Web Crypto must fail loudly instead of producing a predictable nonce",
    );
  } finally {
    if (descriptor) Object.defineProperty(globalThis, "crypto", descriptor);
    else delete globalThis.crypto;
  }
  // The generator must recover once the platform source is back.
  assert.match(diagnostics.createNonce(), /^[0-9a-f]{64}$/u);
});

// ------------------------------------------------- companion runtime (vm)

/**
 * A real-enough CSSStyleDeclaration for `<body>`: value + priority per property,
 * with the same "set to empty removes" semantics the browser has. This is what
 * makes the font-ownership assertions behavioural instead of source greps.
 */
function createStyleStore(initial = {}) {
  const values = new Map();
  for (const [name, raw] of Object.entries(initial)) {
    const entry = typeof raw === "string" ? { value: raw, priority: "" } : { value: raw.value, priority: raw.priority ?? "" };
    values.set(name, entry);
  }
  return {
    getPropertyValue(name) {
      return values.has(name) ? values.get(name).value : "";
    },
    getPropertyPriority(name) {
      return values.has(name) ? values.get(name).priority : "";
    },
    setProperty(name, value, priority = "") {
      if (value === "" || value === null || value === undefined) {
        values.delete(name);
        return;
      }
      values.set(name, { value: String(value), priority: priority || "" });
    },
    removeProperty(name) {
      const previous = values.get(name);
      values.delete(name);
      return previous ? previous.value : "";
    },
    read: (name) => (values.has(name) ? { ...values.get(name) } : null),
    snapshot: () => Object.fromEntries([...values.entries()].map(([name, entry]) => [name, { ...entry }])),
  };
}

/**
 * Per-instance nonce every managed fixture configures unless a test overrides
 * it. Managed mode is fail-closed, so a fixture without any configured nonce
 * could not exercise a normal apply or clear path at all.
 */
const TEST_NONCE = "T".repeat(32);

/**
 * The origin the fake browser records for the embedding shell.
 *
 * This stands in for VS Code's generated `vscode-webview://<id>` origin: it is
 * the value `location.ancestorOrigins[0]` reports inside the DSH frame, NOT the
 * DSH frame's own origin.
 */
const FRAME_ORIGIN = "vscode-webview://frame";

/**
 * Execute the shipped companion bundle in a fake DSH client frame.
 *
 * The bundle is the only artifact that actually runs inside DSH, so its
 * standalone default layer, its managed pair-collapse, its font ownership and
 * its envelope (source/origin/nonce) validation are asserted behaviourally, not
 * by grepping source.
 *
 * @param {{
 *   standalone: boolean,
 *   config?: Record<string, unknown>,
 *   bodyStyle?: Record<string, string | { value: string, priority?: string }>,
 *   injectedNonce?: string,
 *   ancestorOrigins?: string[] | null,
 * }} options
 */
function loadCompanion({ standalone, config = standalone ? {} : { nonce: TEST_NONCE }, bodyStyle = {}, injectedNonce = "", ancestorOrigins = [FRAME_ORIGIN] }) {
  const source = fs.readFileSync(path.join(root, "dsh-companion", "client.js"), "utf8");
  const overrides = [];
  let disposeCount = 0;
  let plugin = null;
  const theme = {
    overrideTokens(name, tokens) {
      overrides.push({ name, tokens });
      return () => {
        disposeCount += 1;
      };
    },
    exportInspectTokens: () => [],
    getTheme: () => ({ active: { colorScheme: "light" } }),
  };
  const cleanups = [];
  const effect = (fn) => {
    const cleanup = fn();
    if (typeof cleanup === "function") cleanups.push(cleanup);
    return typeof cleanup === "function" ? cleanup : () => {};
  };
  const attributeCalls = [];
  const documentElement = {
    dataset: {},
    setAttribute() {},
    removeAttribute(name) {
      attributeCalls.push(name);
    },
    style: { setProperty() {}, removeProperty() {}, colorScheme: "" },
  };
  const body = {
    style: createStyleStore(bodyStyle),
    setAttribute() {},
    removeAttribute(name) {
      attributeCalls.push(name);
    },
    hasAttribute: () => false,
  };
  const document = { documentElement, body };
  const replies = [];
  const parent = { postMessage: (payload) => replies.push(payload) };
  const messageListeners = [];
  const window = {
    parent: null,
    addEventListener(type, handler) {
      if (type === "message") messageListeners.push(handler);
    },
    removeEventListener(type, handler) {
      if (type !== "message") return;
      const index = messageListeners.indexOf(handler);
      if (index >= 0) messageListeners.splice(index, 1);
    },
    postMessage() {},
  };
  window.parent = standalone ? window : parent;
  // `location.ancestorOrigins` is the browser's record of who embedded this
  // frame. `null` means the host has no such API, which must fail closed.
  window.location =
    ancestorOrigins === null
      ? {}
      : { ancestorOrigins: [...ancestorOrigins] };
  if (injectedNonce !== "") window.dshSkillStudioThemeBridgeNonce = injectedNonce;
  window.__ModuleLoader__ = {
    load({ factory }) {
      plugin = factory();
    },
  };
  const sandbox = {
    document,
    window,
    console,
  };
  vm.runInNewContext(source, sandbox, { filename: "dsh-theme-companion-client.js" });
  assert.ok(plugin, "the shipped companion must register its plugin factory");
  plugin.apply({ theme, effect }, config);
  const api = window.__dshTheme;
  assert.ok(api, "the shipped companion must publish its diagnostic surface");
  return {
    plugin,
    overrides,
    documentElement,
    document,
    body,
    api,
    attributeCalls: () => [...attributeCalls],
    replies: () => [...replies],
    runCleanup: () => {
      while (cleanups.length > 0) cleanups.pop()();
    },
    disposeCount: () => disposeCount,
    /**
     * Deliver one frame message the way the browser would. `origin` is the
     * browser-supplied event origin (defaults to the fake shell's origin);
     * `source` defaults to the real parent — pass another object to simulate a
     * foreign sender.
     */
    dispatch(data, { origin = FRAME_ORIGIN, source } = {}) {
      const event = { data, origin, source: source === undefined ? window.parent : source };
      for (const handler of [...messageListeners]) handler(event);
    },
  };
}

/** A valid managed theme payload envelope for the nonce/source/origin tests. */
function managedEnvelope({ revision = 1, nonce = TEST_NONCE, parentOrigin = FRAME_ORIGIN, dark = false } = {}) {
  const envelope = {
    type: "skill-studio/theme",
    parentOrigin,
    payload: {
      schemaVersion: "1.0",
      source: "vscode",
      revision,
      themeKind: dark ? "dark" : "light",
      dark,
      highContrast: false,
      colors: { canvas: dark ? "#15171b" : "#ffffff", foreground: dark ? "#e6ebf2" : "#20314a", secondary: "#697e97", border: "#e1e7ef", accent: "#087e72" },
      fonts: null,
      tokens: { "--dsw-alias-brand-primary": { light: "#087E72", dark: "#2FB39C" } },
    },
  };
  // `nonce: null` omits the field entirely, which is a MISSING-nonce message;
  // `nonce: undefined` would fall back to the default and hide the case.
  if (nonce !== null) envelope.nonce = nonce;
  return envelope;
}

/** A clear envelope shaped exactly like the shell's clear message. */
function clearEnvelope({ nonce = TEST_NONCE, parentOrigin = FRAME_ORIGIN } = {}) {
  const envelope = { type: "skill-studio/theme-clear", parentOrigin };
  if (nonce !== null) envelope.nonce = nonce;
  return envelope;
}

test("standalone DSH gets the SKILL Studio brand without any VS Code context", () => {
  const loaded = loadCompanion({ standalone: true });
  assert.equal(loaded.overrides.length, 1, "standalone must apply one brand layer at startup");
  const { name, tokens } = loaded.overrides[0];
  assert.equal(name, "skill-studio-theme-bridge");
  assert.deepEqual(tokens["--dsw-alias-brand-primary"], { light: "#087E72", dark: "#2FB39C" });
  assert.deepEqual(tokens["--dsw-specific-bubble"], { light: "#F0F6F4", dark: "#1F3A35" });
  // Plain DSH owns its base palette, text and semantic tokens.
  assert.equal(tokens["--dsw-alias-bg-base"], undefined);
  assert.equal(tokens["--dsw-alias-label-primary"], undefined);
  assert.equal(tokens["--dsw-alias-state-error-primary"], undefined);
  assert.equal(loaded.documentElement.dataset.skillStudioThemeBridge, "1");
  assert.equal(loaded.api.mode, "standalone");
  assert.equal(loaded.api.state.strategy, "standalone-brand-defaults");
  // The standalone layer carries both schemes, so DSH's own light/dark switch
  // keeps working without a re-apply.
  assert.equal(loaded.api.state.applied, Object.keys(tokens).length);
  // Disposing the plugin must not strip presenter attributes it never set.
  loaded.runCleanup();
  assert.deepEqual(loaded.attributeCalls(), [], "standalone disposal must leave DSH's presenter attributes alone");
});

test("a managed payload collapses brand pairs onto its own scheme before applying", () => {
  const loaded = loadCompanion({ standalone: false });
  assert.equal(loaded.overrides.length, 0, "a managed frame waits for the first payload");
  const payload = {
    schemaVersion: "1.0",
    source: "vscode",
    revision: 3,
    themeKind: "dark",
    dark: true,
    highContrast: false,
    colors: { canvas: "#15171b", foreground: "#e6ebf2", secondary: "#98a4b3", border: "#2c313a", accent: "#2FB39C" },
    fonts: null,
    tokens: {
      "--dsw-alias-brand-primary": { light: "#087E72", dark: "#2FB39C" },
      "--dsw-specific-bubble": { light: "#F0F6F4", dark: "#1F3A35" },
      "--dsw-alias-bg-base": { light: "#ffffff", dark: "#15171b" },
    },
  };
  loaded.api.apply(payload);
  assert.equal(loaded.overrides.length, 1);
  const applied = loaded.overrides[0].tokens;
  // DSH composes by its OWN scheme; the payload's dark scheme must therefore be
  // collapsed onto both slots or the dark frame would keep the light brand.
  assert.deepEqual(applied["--dsw-alias-brand-primary"], { light: "#2FB39C", dark: "#2FB39C" });
  assert.deepEqual(applied["--dsw-specific-bubble"], { light: "#1F3A35", dark: "#1F3A35" });
  assert.deepEqual(applied["--dsw-alias-bg-base"], { light: "#15171b", dark: "#15171b" });
  assert.equal(loaded.api.state.mode, "managed");
  assert.equal(loaded.api.state.dropped, 0);
  // A managed frame OWNS the presenter attributes it sets, so disposal removes
  // exactly those two (plus the cleared color-scheme property).
  loaded.runCleanup();
  assert.deepEqual(loaded.attributeCalls().sort(), ["data-ds-dark-theme", "data-ds-theme-source"]);
});

// ------------------------------------- P2-01 / P2-02: font ownership lifecycle

/** DSH's own typography variables, the only ones the bridge may touch. */
const FONT_VARIABLES = Object.freeze({
  content: "--dsh-content-font-size",
  code: "--dsh-code-font-size",
  terminal: "--dsh-terminal-font-size",
  familyText: "--dsh-font-family-text",
  familyCode: "--dsh-font-family-code",
  familyTerminal: "--dsh-font-family-terminal",
});

/** A managed payload carrying typography (followFontSize: true). */
function fontsEnvelope({ revision, uiSize = 15, editorSize = 13, uiFamily = '"Segoe UI"', editorFamily = '"Consolas"' } = {}) {
  const envelope = managedEnvelope({ revision });
  envelope.payload.fonts = { uiFamily, uiSize, editorFamily, editorSize, editorWeight: "normal", editorLineHeight: 0 };
  return envelope;
}

test("fonts: null restores a typography property that did not exist before", () => {
  const loaded = loadCompanion({ standalone: false });
  loaded.dispatch(fontsEnvelope({ revision: 1 }));
  assert.equal(loaded.body.style.getPropertyValue(FONT_VARIABLES.content), "15px");
  assert.equal(loaded.body.style.getPropertyValue(FONT_VARIABLES.code), "13px");
  assert.equal(loaded.body.style.getPropertyValue(FONT_VARIABLES.familyText), '"Segoe UI"');
  // followFontSize: false → the shell sends fonts: null. The bridge must REMOVE
  // the properties it created, not leave them behind.
  loaded.dispatch(managedEnvelope({ revision: 2 }));
  for (const variable of [FONT_VARIABLES.content, FONT_VARIABLES.code, FONT_VARIABLES.familyText, FONT_VARIABLES.familyCode]) {
    assert.equal(loaded.body.style.read(variable), null, `${variable} must be absent again`);
  }
  assert.equal(loaded.api.state.typography.restored, 4, "two size variables and two families were owned");
});

test("fonts: null restores the DSH presenter's original values, not a deletion", () => {
  // DSH's ThemePresenter writes these inline at boot; they are not the bridge's.
  const original = {
    [FONT_VARIABLES.content]: "13px",
    [FONT_VARIABLES.code]: "14px",
    [FONT_VARIABLES.familyText]: '"DSH Sans"',
    [FONT_VARIABLES.terminal]: "12px",
    [FONT_VARIABLES.familyTerminal]: '"DSH Mono"',
  };
  const loaded = loadCompanion({ standalone: false, bodyStyle: original });
  loaded.dispatch(fontsEnvelope({ revision: 1, uiSize: 18, editorSize: 16, uiFamily: '"VS Sans"', editorFamily: '"VS Mono"' }));
  assert.equal(loaded.body.style.getPropertyValue(FONT_VARIABLES.content), "18px");
  loaded.dispatch(managedEnvelope({ revision: 2 }));
  assert.deepEqual(loaded.body.style.snapshot(), {
    [FONT_VARIABLES.content]: { value: "13px", priority: "" },
    [FONT_VARIABLES.code]: { value: "14px", priority: "" },
    [FONT_VARIABLES.familyText]: { value: '"DSH Sans"', priority: "" },
    [FONT_VARIABLES.terminal]: { value: "12px", priority: "" },
    [FONT_VARIABLES.familyTerminal]: { value: '"DSH Mono"', priority: "" },
  }, "every DSH-owned value must be exactly as it was");
});

test("an original !important priority survives the restore", () => {
  const loaded = loadCompanion({
    standalone: false,
    bodyStyle: { [FONT_VARIABLES.code]: { value: "14px", priority: "important" } },
  });
  loaded.dispatch(fontsEnvelope({ revision: 1, editorSize: 16 }));
  assert.equal(loaded.body.style.getPropertyValue(FONT_VARIABLES.code), "16px");
  loaded.dispatch(managedEnvelope({ revision: 2 }));
  assert.deepEqual(loaded.body.style.read(FONT_VARIABLES.code), { value: "14px", priority: "important" });
});

test("repeated font changes still restore the very first value", () => {
  const loaded = loadCompanion({ standalone: false, bodyStyle: { [FONT_VARIABLES.content]: "13px" } });
  for (const [revision, size] of [[1, 15], [2, 17], [3, 20]]) {
    loaded.dispatch(fontsEnvelope({ revision, uiSize: size, editorSize: 13 }));
    assert.equal(loaded.body.style.getPropertyValue(FONT_VARIABLES.content), `${size}px`);
  }
  // A later apply must never snapshot a value the bridge itself wrote.
  loaded.dispatch(managedEnvelope({ revision: 4 }));
  assert.equal(loaded.body.style.getPropertyValue(FONT_VARIABLES.content), "13px");
});

test("font ownership leaves unrelated styles and terminal variables alone", () => {
  const untouched = {
    "--dsw-alias-bg-base": "#ffffff",
    "--dsh-terminal-font-size": "12px",
    "--dsh-font-family-terminal": '"DSH Mono"',
    color: "#20314a",
  };
  const loaded = loadCompanion({ standalone: false, bodyStyle: untouched });
  loaded.dispatch(fontsEnvelope({ revision: 1 }));
  loaded.dispatch(managedEnvelope({ revision: 2 }));
  assert.deepEqual(loaded.body.style.snapshot(), {
    "--dsw-alias-bg-base": { value: "#ffffff", priority: "" },
    "--dsh-terminal-font-size": { value: "12px", priority: "" },
    "--dsh-font-family-terminal": { value: '"DSH Mono"', priority: "" },
    color: { value: "#20314a", priority: "" },
  }, "only properties the bridge actually wrote may change");
});

test("standalone dispose never touches DSH's own inline typography", () => {
  const original = {
    [FONT_VARIABLES.content]: "13px",
    [FONT_VARIABLES.code]: "14px",
    [FONT_VARIABLES.terminal]: "12px",
    [FONT_VARIABLES.familyText]: '"DSH Sans"',
  };
  const loaded = loadCompanion({ standalone: true, bodyStyle: original });
  // Standalone never applies fonts, so there is nothing to own or restore.
  loaded.runCleanup();
  assert.deepEqual(loaded.body.style.snapshot(), {
    [FONT_VARIABLES.content]: { value: "13px", priority: "" },
    [FONT_VARIABLES.code]: { value: "14px", priority: "" },
    [FONT_VARIABLES.terminal]: { value: "12px", priority: "" },
    [FONT_VARIABLES.familyText]: { value: '"DSH Sans"', priority: "" },
  });
});

test("managed dispose restores every original value and only the owned ones", () => {
  const original = {
    [FONT_VARIABLES.content]: "13px",
    [FONT_VARIABLES.code]: { value: "14px", priority: "important" },
    [FONT_VARIABLES.terminal]: "12px",
    [FONT_VARIABLES.familyTerminal]: '"DSH Mono"',
    "--dsw-alias-bg-base": "#ffffff",
  };
  const loaded = loadCompanion({ standalone: false, bodyStyle: original });
  loaded.dispatch(fontsEnvelope({ revision: 1 }));
  assert.notEqual(loaded.body.style.getPropertyValue(FONT_VARIABLES.content), "13px");
  loaded.runCleanup();
  assert.deepEqual(loaded.body.style.snapshot(), {
    [FONT_VARIABLES.content]: { value: "13px", priority: "" },
    [FONT_VARIABLES.code]: { value: "14px", priority: "important" },
    [FONT_VARIABLES.terminal]: { value: "12px", priority: "" },
    [FONT_VARIABLES.familyTerminal]: { value: '"DSH Mono"', priority: "" },
    "--dsw-alias-bg-base": { value: "#ffffff", priority: "" },
  });
  // A second dispose (view re-resolve, reload) is a no-op.
  loaded.runCleanup();
  assert.equal(loaded.body.style.getPropertyValue(FONT_VARIABLES.content), "13px");
});

test("dispose without an applied payload changes no typography at all", () => {
  const loaded = loadCompanion({
    standalone: false,
    bodyStyle: { [FONT_VARIABLES.content]: "13px", [FONT_VARIABLES.terminal]: "12px" },
  });
  const before = loaded.body.style.snapshot();
  loaded.runCleanup();
  assert.deepEqual(loaded.body.style.snapshot(), before);
});

// ------------------------------------------- P2-06: nonce is actually enforced

test("a configured nonce is enforced: correct passes, wrong and missing are refused", () => {
  const nonce = "N".repeat(32);
  const loaded = loadCompanion({ standalone: false, config: { nonce } });
  assert.equal(loaded.api.state.nonceConfigured, true);
  assert.equal(loaded.api.state.nonceSource, "config");
  loaded.dispatch(managedEnvelope({ revision: 1, nonce }));
  assert.equal(loaded.api.state.ok, true);
  assert.equal(loaded.api.state.revision, 1);
  assert.equal(loaded.overrides.length, 1, "a correctly stamped message must apply");
  loaded.dispatch(managedEnvelope({ revision: 2, nonce: "W".repeat(32) }));
  assert.equal(loaded.api.state.refused, "nonce");
  assert.equal(loaded.api.state.revision, 1, "a wrong nonce must not advance the revision");
  loaded.dispatch(managedEnvelope({ revision: 3, nonce: null }));
  assert.equal(loaded.api.state.refused, "nonce");
  assert.equal(loaded.overrides.length, 1, "a missing nonce must not apply a layer");
});

test("the nonce is delivered through the supported index-injection global", () => {
  const injected = "I".repeat(32);
  // Explicit empty config: this test proves the injected global is the source.
  const loaded = loadCompanion({ standalone: false, config: {}, injectedNonce: injected });
  assert.equal(loaded.api.state.nonceConfigured, true);
  assert.equal(loaded.api.state.nonceSource, "index-inject");
  loaded.dispatch(managedEnvelope({ revision: 1, nonce: injected }));
  assert.equal(loaded.api.state.ok, true);
  assert.equal(loaded.overrides.length, 1);
});

test("a host-delivered config nonce wins over the injected global", () => {
  const configNonce = "C".repeat(32);
  const injected = "I".repeat(32);
  const loaded = loadCompanion({ standalone: false, config: { nonce: configNonce }, injectedNonce: injected });
  assert.equal(loaded.api.state.nonceSource, "config");
  loaded.dispatch(managedEnvelope({ revision: 1, nonce: injected }));
  assert.equal(loaded.api.state.refused, "nonce");
  loaded.dispatch(managedEnvelope({ revision: 2, nonce: configNonce }));
  assert.equal(loaded.api.state.ok, true);
});

test("source and origin checks still reject a foreign frame before nonce handling", () => {
  const nonce = "N".repeat(32);
  const loaded = loadCompanion({ standalone: false, config: { nonce } });
  loaded.dispatch(managedEnvelope({ revision: 1, nonce }));
  assert.equal(loaded.api.state.revision, 1);
  // A foreign sender (not the real parent) is ignored outright.
  loaded.dispatch(managedEnvelope({ revision: 2, nonce }), { source: { postMessage() {} } });
  assert.equal(loaded.api.state.revision, 1, "a non-parent source must not drive the bridge");
  // The parent's document origin must match the origin the shell declares.
  loaded.dispatch(managedEnvelope({ revision: 3, nonce, parentOrigin: "http://evil.example" }), { origin: "http://127.0.0.1:5555" });
  assert.equal(loaded.api.state.revision, 1, "a mismatched origin must not drive the bridge");
  // The real parent + matching origin still works.
  loaded.dispatch(managedEnvelope({ revision: 4, nonce }), { origin: "vscode-webview://frame" });
  assert.equal(loaded.api.state.revision, 4);
});

// --------------------------------- P2-07: clear shares the envelope gates

test("a clear with the configured nonce removes the override layer and presenter attributes", () => {
  const nonce = "C".repeat(32);
  const loaded = loadCompanion({ standalone: false, config: { nonce } });
  loaded.dispatch(managedEnvelope({ revision: 1, nonce }));
  assert.equal(loaded.api.state.ok, true);
  assert.equal(loaded.overrides.length, 1);
  const attributesBefore = loaded.attributeCalls().length;
  loaded.dispatch(clearEnvelope({ nonce }));
  assert.equal(loaded.api.state.strategy, "none", "a valid clear must retract the layer");
  assert.equal(loaded.api.state.applied, 0);
  assert.equal(loaded.api.state.ok, true);
  assert.equal(loaded.disposeCount(), 1, "the official disposer must have been called");
  const cleared = loaded.attributeCalls().slice(attributesBefore).sort();
  assert.deepEqual(cleared, ["data-ds-dark-theme", "data-ds-theme-source"]);
});

test("a clear without the nonce is refused and cannot change the current theme", () => {
  const nonce = "N".repeat(32);
  const loaded = loadCompanion({ standalone: false, config: { nonce } });
  loaded.dispatch(managedEnvelope({ revision: 1, nonce }));
  const payloadBefore = loaded.api.payload;
  const attributesBefore = loaded.attributeCalls().length;
  loaded.dispatch(clearEnvelope({ nonce: null }));
  assert.equal(loaded.api.state.refused, "nonce");
  assert.equal(loaded.api.state.strategy, "official-override-tokens", "the refused clear must leave the layer");
  assert.equal(loaded.api.state.applied, 1);
  assert.equal(loaded.api.payload, payloadBefore, "the refused clear must not replace the last payload");
  assert.equal(loaded.overrides.length, 1);
  assert.equal(loaded.disposeCount(), 0, "a refused clear must not dispose the override layer");
  assert.equal(loaded.attributeCalls().length, attributesBefore, "a refused clear must not touch presenter attributes");
});

test("a clear with a wrong nonce is refused and cannot change the current theme", () => {
  const nonce = "N".repeat(32);
  const loaded = loadCompanion({ standalone: false, config: { nonce } });
  loaded.dispatch(managedEnvelope({ revision: 1, nonce }));
  const attributesBefore = loaded.attributeCalls().length;
  loaded.dispatch(clearEnvelope({ nonce: "W".repeat(32) }));
  assert.equal(loaded.api.state.refused, "nonce");
  assert.equal(loaded.api.state.applied, 1);
  assert.equal(loaded.overrides.length, 1);
  assert.equal(loaded.disposeCount(), 0);
  assert.equal(loaded.attributeCalls().length, attributesBefore);
});

test("a clear from a mismatched origin is refused and cannot change the current theme", () => {
  const nonce = "N".repeat(32);
  const loaded = loadCompanion({ standalone: false, config: { nonce } });
  loaded.dispatch(managedEnvelope({ revision: 1, nonce }));
  const attributesBefore = loaded.attributeCalls().length;
  // The declared parent origin does not match the document origin of the event.
  loaded.dispatch(clearEnvelope({ nonce, parentOrigin: "http://evil.example" }), { origin: "vscode-webview://frame" });
  assert.equal(loaded.api.state.refused, "origin");
  assert.equal(loaded.api.state.applied, 1);
  assert.equal(loaded.overrides.length, 1);
  assert.equal(loaded.disposeCount(), 0);
  assert.equal(loaded.attributeCalls().length, attributesBefore);
});

// --------------------- P3-02: browser-anchored parent origin trust boundary

/** The theme/revision/presenter facts a refused message must not change. */
function refusalSnapshot(loaded) {
  return {
    revision: loaded.api.state.revision,
    strategy: loaded.api.state.strategy,
    applied: loaded.api.state.applied,
    overrides: loaded.overrides.length,
    disposeCount: loaded.disposeCount(),
    presenterCalls: loaded.attributeCalls().length,
    payload: loaded.api.payload,
  };
}

/**
 * A refused message must fail closed: no revision advance, no override-layer
 * change, no presenter-attribute write, no disposer call and no payload replace.
 * The diagnostic refusal reply is the only permitted effect.
 */
function assertRefusedWithoutSideEffects(loaded, before, reason) {
  assert.equal(loaded.api.state.refused, reason, `refusal reason must be "${reason}"`);
  assert.equal(loaded.api.state.ok, false);
  assert.equal(loaded.api.state.revision, before.revision, "a refused message must not advance the revision");
  assert.equal(loaded.api.state.strategy, before.strategy, "a refused message must not change the theme strategy");
  assert.equal(loaded.api.state.applied, before.applied, "a refused message must not change the applied token count");
  assert.equal(loaded.overrides.length, before.overrides, "a refused message must not install an override layer");
  assert.equal(loaded.disposeCount(), before.disposeCount, "a refused message must not dispose the override layer");
  assert.equal(loaded.attributeCalls().length, before.presenterCalls, "a refused message must not touch presenter attributes");
  assert.equal(loaded.api.payload, before.payload, "a refused message must not replace the last payload");
}

test("a declared parent origin that matches the browser ancestor origin is accepted", () => {
  const loaded = loadCompanion({ standalone: false });
  loaded.dispatch(managedEnvelope({ revision: 1 }));
  assert.equal(loaded.api.state.ok, true);
  assert.equal(loaded.api.state.revision, 1);
  assert.equal(loaded.overrides.length, 1, "the matching declaration still applies the layer");
});

test("a wrong declared parent origin is refused fail-closed", () => {
  const loaded = loadCompanion({ standalone: false });
  loaded.dispatch(managedEnvelope({ revision: 1 }));
  const before = refusalSnapshot(loaded);
  loaded.dispatch(managedEnvelope({ revision: 2, parentOrigin: "http://evil.example" }));
  assertRefusedWithoutSideEffects(loaded, before, "origin");
});

test("a missing declared parent origin is refused fail-closed", () => {
  const loaded = loadCompanion({ standalone: false });
  loaded.dispatch(managedEnvelope({ revision: 1 }));
  const before = refusalSnapshot(loaded);
  const missing = managedEnvelope({ revision: 2 });
  delete missing.parentOrigin;
  loaded.dispatch(missing);
  assertRefusedWithoutSideEffects(loaded, before, "origin");
});

test("an empty declared parent origin is refused fail-closed", () => {
  const loaded = loadCompanion({ standalone: false });
  loaded.dispatch(managedEnvelope({ revision: 1 }));
  const before = refusalSnapshot(loaded);
  loaded.dispatch(managedEnvelope({ revision: 2, parentOrigin: "" }));
  assertRefusedWithoutSideEffects(loaded, before, "origin");
});

test("a self-declared origin is not trusted when the browser ancestor origin disagrees", () => {
  const loaded = loadCompanion({ standalone: false });
  loaded.dispatch(managedEnvelope({ revision: 1 }));
  const before = refusalSnapshot(loaded);
  // The synthetic event says http://evil.example AND the payload declares the
  // same value. The browser's ancestor record still says vscode-webview://frame,
  // so the self-consistent forgery is refused.
  loaded.dispatch(managedEnvelope({ revision: 2, parentOrigin: "http://evil.example" }), {
    origin: "http://evil.example",
  });
  assertRefusedWithoutSideEffects(loaded, before, "origin");
});

test("a browser without an ancestor-origin API fails closed instead of trusting the declaration", () => {
  const loaded = loadCompanion({ standalone: false, ancestorOrigins: null });
  const before = refusalSnapshot(loaded);
  assert.equal(loaded.api.state.nonceConfigured, true, "the nonce alone is configured");
  loaded.dispatch(managedEnvelope({ revision: 1 }), { origin: FRAME_ORIGIN });
  assertRefusedWithoutSideEffects(loaded, before, "origin-unverifiable");
});

test("an opaque ancestor origin is not accepted as a trusted parent origin", () => {
  const loaded = loadCompanion({ standalone: false, ancestorOrigins: ["null"] });
  const before = refusalSnapshot(loaded);
  loaded.dispatch(managedEnvelope({ revision: 1 }), { origin: "null" });
  assertRefusedWithoutSideEffects(loaded, before, "origin-unverifiable");
});

test("apply and clear share the browser-anchored parent-origin gate", () => {
  const loaded = loadCompanion({ standalone: false });
  loaded.dispatch(managedEnvelope({ revision: 1 }));
  assert.equal(loaded.api.state.applied, 1);
  const applied = refusalSnapshot(loaded);

  // Missing declaration.
  const missing = clearEnvelope();
  delete missing.parentOrigin;
  loaded.dispatch(missing);
  assertRefusedWithoutSideEffects(loaded, applied, "origin");

  // Empty declaration.
  loaded.dispatch(clearEnvelope({ parentOrigin: "" }));
  assertRefusedWithoutSideEffects(loaded, applied, "origin");

  // Wrong declaration.
  loaded.dispatch(clearEnvelope({ parentOrigin: "http://evil.example" }));
  assertRefusedWithoutSideEffects(loaded, applied, "origin");

  // Spoofed browser origin with a matching declaration is still refused.
  loaded.dispatch(clearEnvelope({ parentOrigin: "http://evil.example" }), { origin: "http://evil.example" });
  assertRefusedWithoutSideEffects(loaded, applied, "origin");

  // The real parent origin clears through the same shared path.
  loaded.dispatch(clearEnvelope());
  assert.equal(loaded.api.state.strategy, "none");
  assert.equal(loaded.api.state.applied, 0);
  assert.equal(loaded.disposeCount(), 1, "the accepted clear disposes the layer exactly once");
});


test("a managed instance without a configured nonce refuses both apply and clear", () => {
  // Fail closed: if the host failed to deliver the nonce, the bridge is inert
  // rather than silently falling back to source/origin checks alone.
  const loaded = loadCompanion({ standalone: false, config: {} });
  assert.equal(loaded.api.state.nonceConfigured, false);
  assert.equal(loaded.api.state.nonceSource, "none");
  loaded.dispatch(managedEnvelope({ revision: 1, nonce: null }));
  assert.equal(loaded.api.state.refused, "nonce-unconfigured");
  assert.equal(loaded.overrides.length, 0);
  loaded.dispatch(clearEnvelope({ nonce: null }));
  assert.equal(loaded.api.state.refused, "nonce-unconfigured");
  assert.equal(loaded.overrides.length, 0);
});

test("the companion host half relays the nonce through webserver/index-inject", async () => {
  const { pathToFileURL } = require("node:url");
  const host = await import(pathToFileURL(path.join(root, "dsh-companion", "index.js")).href);
  const listeners = [];
  const cleanups = [];
  const ctx = {
    on(event, listener) {
      listeners.push({ event, listener });
      return () => {
        const index = listeners.findIndex((entry) => entry.listener === listener);
        if (index >= 0) listeners.splice(index, 1);
      };
    },
    effect(fn) {
      const cleanup = fn();
      if (typeof cleanup === "function") cleanups.push(cleanup);
    },
  };
  const nonce = "R".repeat(32);
  host.apply(ctx, { nonce });
  const injection = listeners.find((entry) => entry.event === "webserver/index-inject");
  assert.ok(injection, "the host half must subscribe to the official index-injection event");
  const table = [];
  injection.listener(table);
  assert.deepEqual(table, [{ kind: "global", name: "dshSkillStudioThemeBridgeNonce", value: nonce }]);
  // The client half must read the exact same global name.
  const client = fs.readFileSync(path.join(root, "dsh-companion", "client.js"), "utf8");
  assert.ok(client.includes('"dshSkillStudioThemeBridgeNonce"'), "host and client must agree on the global name");
  // A missing or malformed nonce injects nothing (and the client reports it).
  const emptyListeners = [];
  host.apply({ on: (event, listener) => emptyListeners.push({ event, listener }), effect() {} }, {});
  assert.equal(emptyListeners.length, 0, "no nonce means no injection and no security claim");
  for (const cleanup of cleanups) cleanup();
});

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
  for (const marker of ["SCHEMA_VERSION", "stale-revision", "unknown-field", "themeKind", "nonce", "fontOwnership", "restoreFonts", "theme-bridge-ready", "revision"]) {
    assert.ok(client.includes(marker), `the companion must implement "${marker}"`);
  }
  // Font cleanup must be an ownership snapshot, not a blind delete: the bridge
  // never owns DSH's own presenter values.
  assert.ok(client.includes("getPropertyPriority"), "font ownership must preserve the original priority");
  assert.ok(client.includes("existed:"), "font ownership must record whether the property existed");
  assert.ok(!client.includes("clearFonts"), "there must be no second, unconditional font cleanup path");
  // Disposal must retract every attribute/variable it set.
  for (const marker of ["removeAttribute(\"data-ds-dark-theme\")", "removeAttribute(\"data-ds-theme-source\")", "removeProperty(\"color-scheme\")"]) {
    assert.ok(client.includes(marker), `disposal must restore the native theme (missing ${marker})`);
  }
  // A managed payload's brand pairs are collapsed onto the payload's own scheme.
  // DSH composes an override layer by ITS active scheme, which is independent of
  // the presenter attribute the embedding shell sets; without the collapse the
  // dark frame would keep the light brand (verified live in GUI acceptance).
  assert.ok(client.includes('payload.dark === true ? "dark" : "light"'), "the companion must resolve the payload scheme");
  assert.ok(/pair\[scheme\]/u.test(client), "brand/neutral pairs must collapse onto the payload scheme");
});

test("the instance reaper verifies identity before stopping anything", () => {
  const reaper = fs.readFileSync(path.join(root, "resources", "reap-instance.ps1"), "utf8");
  assert.ok(reaper.includes("dormant"), "it must only stop a dormant record");
  assert.ok(reaper.includes("processCreationTime"), "it must verify the process creation time");
  assert.ok(reaper.includes("executablePath"), "it must verify the executable path too");
  assert.ok(reaper.includes("-not $record.processCreationTime"), "a record without a creation time must never be killed");
  assert.ok(reaper.includes("taskkill"), "it must stop the verified process tree");
  assert.ok(reaper.includes("state -ne 'dormant'"), "an adopted instance must be left alone");
  assert.ok(reaper.includes("serviceCommandLine"), "a v2 record must also verify the instance-specific command line");
  assert.ok(reaper.includes("instanceDirectory"), "the command-line guard must use the unique instance directory");
  assert.ok(reaper.includes("owner -ne 'odango-chan.skill-studio'"), "only this extension's record may authorise a stop");
  assert.ok(reaper.includes("catch"), "a failed CIM probe must be treated as unknown, not gone");
});

test("the instance reaper coordinates through the shared kernel mutex and re-reads after it", () => {
  const reaper = fs.readFileSync(path.join(root, "resources", "reap-instance.ps1"), "utf8");
  // Cross-process coordination is a Windows named mutex, not a heartbeat or lock
  // file: the same name is used by chat/instance-claim.js and the helper.
  assert.ok(
    reaper.includes("Local\\skill-studio-instance-claim-"),
    "the reaper must use the shared named-mutex prefix",
  );
  assert.ok(reaper.includes("System.Threading.Mutex"), "the claim must be a kernel mutex");
  assert.ok(reaper.includes("WaitOne"), "acquisition must be a bounded kernel wait");
  assert.ok(reaper.includes("AbandonedMutexException"), "a crashed holder must be recovered via the abandoned mutex");
  assert.ok(reaper.includes("ReleaseMutex"), "every exit path must release the claim");
  // Node writes the record as BOM-less UTF-8; Windows PowerShell 5.1 would decode
  // it with the ANSI code page unless the reaper says UTF-8 explicitly (non-ASCII
  // instance paths would otherwise be corrupted and never stopped).
  assert.ok(
    reaper.includes("System.Text.Encoding]::UTF8"),
    "the record must be read as UTF-8, not with the system ANSI code page",
  );
  // The decision is never made on a pre-claim snapshot.
  const sleepAt = reaper.indexOf("Start-Sleep -Seconds $WaitSeconds");
  const claimAt = reaper.indexOf("WaitOne", sleepAt);
  const postclaimAt = reaper.indexOf("postclaim", claimAt);
  assert.ok(sleepAt >= 0 && claimAt > sleepAt, "the grace sleep must precede the claim");
  assert.ok(postclaimAt > claimAt, "the authoritative record read must happen after the claim is acquired");
  assert.ok(reaper.indexOf("taskkill") > postclaimAt, "the stop must run after the post-claim fresh read");
  // Stop/cleanup semantics: an exit code is not proof, UNKNOWN is never GONE.
  assert.ok(reaper.includes("$LASTEXITCODE"), "the taskkill exit code must be checked");
  assert.ok(reaper.includes("cleanup-pending"), "a failed/unproven stop must persist cleanup-pending");
  assert.ok(reaper.includes("'stopped'"), "a proven-gone service must leave a stopped tombstone");
  assert.ok(reaper.includes("process-missing-or-recycled"), "taskkill success must be re-probed, not trusted");
});

test("the Extension Host holds the same claim the reaper uses", () => {
  const claimModule = fs.readFileSync(path.join(root, "chat", "instance-claim.js"), "utf8");
  assert.ok(claimModule.includes("Local\\\\skill-studio-instance-claim-"), "the mutex prefix must match the reaper");
  assert.ok(claimModule.includes("claim-instance.ps1"), "Node must hold the mutex through the shipped helper");
  const view = fs.readFileSync(path.join(root, "chat", "view.js"), "utf8");
  for (const marker of [
    "acquireInstanceClaim",
    "releaseInstanceClaim",
    "isClaimHeld",
    "cleanupStoppedInstances",
    "state-changed",
    "cleanup-pending",
    "restore.claim-blocked",
    "stop.claim-blocked",
  ]) {
    assert.ok(view.includes(marker), `the view must implement the shared-claim semantics (missing ${marker})`);
  }
  // The Node bundle runs from `dist/node`, so the helper must be resolved from
  // the installed extension root. If the view kept the module's `__dirname`
  // default, the packaged VSIX would look for `dist/resources/claim-instance.ps1`,
  // never find it, and refuse every restore/adopt/stop as `claim-unavailable`
  // (the claim helper would not even be spawned).
  assert.ok(
    /helperScript:\s*this\.extensionResourcePath\("claim-instance\.ps1"\)/u.test(view),
    "the claim helper must be resolved through extensionResourcePath, not __dirname",
  );
  // Adoption must persist running under the claim before reporting success.
  const claimAt = view.indexOf("const acquired = await this.acquireInstanceClaim(chosen.instanceId");
  const persistAt = view.indexOf("state: INSTANCE_STATE.RUNNING", claimAt);
  const releaseAt = view.indexOf("await this.releaseInstanceClaim(chosen.instanceId", claimAt);
  assert.ok(claimAt >= 0 && persistAt > claimAt, "running must be persisted after the claim is acquired");
  assert.ok(releaseAt > persistAt, "the claim must only be released after running is persisted");
});


test("the instance reaper grace tolerates slow extension-host reloads", () => {
  const reaper = fs.readFileSync(path.join(root, "resources", "reap-instance.ps1"), "utf8");
  const defaultMatch = /\[int\]\$WaitSeconds = (\d+)/u.exec(reaper);
  assert.ok(defaultMatch, "the reaper must declare its default grace period");
  const scriptDefault = Number(defaultMatch[1]);
  // A reload under concurrent load measured ~55 s; 20 s killed the instance before
  // adoption. Keep at least a 2-minute grace.
  assert.ok(scriptDefault >= 120, `the reaper default grace must be >= 120 s (got ${scriptDefault})`);
  // One shared value instead of magic numbers in two places.
  assert.ok(instances.REAPER_GRACE_SECONDS >= 120, "REAPER_GRACE_SECONDS must be >= 120");
  assert.equal(scriptDefault, instances.REAPER_GRACE_SECONDS, "the script default and REAPER_GRACE_SECONDS must match");
  const view = fs.readFileSync(path.join(root, "chat", "view.js"), "utf8");
  assert.ok(
    /"-WaitSeconds",\s*String\(REAPER_GRACE_SECONDS\)/u.test(view),
    "spawnReaper must pass REAPER_GRACE_SECONDS to the script",
  );
  assert.ok(!/"-WaitSeconds",\s*"20"/u.test(view), "the old 20 s magic number must be gone");
  // The bounded claim wait the reaper may spend before giving up on a live owner.
  const claimWaitMatch = /\[int\]\$ClaimWaitSeconds = (\d+)/u.exec(reaper);
  assert.ok(claimWaitMatch, "the reaper must declare its claim wait");
  assert.equal(
    Number(claimWaitMatch[1]),
    instances.REAPER_CLAIM_WAIT_SECONDS,
    "the script claim wait and REAPER_CLAIM_WAIT_SECONDS must match",
  );
  assert.ok(
    /"-ClaimWaitSeconds",\s*String\(REAPER_CLAIM_WAIT_SECONDS\)/u.test(view),
    "spawnReaper must pass the claim wait",
  );
  // The longer sleep must not weaken the policy: the adopted-record check and every
  // identity guard still run after it, and the heartbeat-age window derives from
  // the same WaitSeconds value.
  const sleepAt = reaper.indexOf("Start-Sleep");
  assert.ok(sleepAt >= 0, "the reaper must still wait before doing anything");
  for (const marker of ["state -ne 'dormant'", "processCreationTime", "executablePath", "taskkill"]) {
    assert.ok(
      reaper.indexOf(marker) > sleepAt,
      `the "${marker}" guard must run after the grace sleep, not before it`,
    );
  }
  assert.ok(reaper.includes("($WaitSeconds - 2)"), "the heartbeat-age window must derive from WaitSeconds");
});

test("every extension kill goes through the verified-stop policy", () => {
  // `taskkill` must exist in exactly one JS module: the verified-stop module. The
  // live-child stop in launcher.js calls the same helper, and the detached
  // PowerShell reaper has its own identity guard (locked above).
  const sources = [
    "core.js",
    "web.js",
    "extension.js",
    "diagnostics.js",
    "chat/instances.js",
    "chat/launcher.js",
    "chat/shell.js",
    "chat/view.js",
    "chat/host.js",
    "theme/sync.js",
    "theme/commands.js",
    "dsh-companion/index.js",
    "dsh-companion/client.js",
  ];
  const withTaskkill = sources.filter((file) =>
    fs.readFileSync(path.join(root, ...file.split("/")), "utf8").includes("taskkill"),
  );
  assert.deepEqual(withTaskkill, ["chat/instances.js"], "taskkill must live only in the verified-stop module");
  for (const file of sources) {
    const text = fs.readFileSync(path.join(root, ...file.split("/")), "utf8");
    assert.ok(!/process\.kill\(/u.test(text), `${file} must not signal a PID directly`);
  }
  // The policy is the only kill gate the view uses.
  const view = fs.readFileSync(path.join(root, "chat", "view.js"), "utf8");
  assert.ok(view.includes("stopVerified("), "the view must stop recorded processes through stopVerified");
  assert.ok(!/execFile\(/u.test(view), "the view must not spawn taskkill itself");
});

test("the connect path always attempts a verified restore before a fresh start", () => {
  const view = fs.readFileSync(path.join(root, "chat", "view.js"), "utf8");
  // The old `if (!force || true)` condition was a dead gate that made the
  // restore-first intent look conditional; it must be gone.
  assert.ok(!view.includes("if (!force || true)"), "the dead always-true condition must be removed");
  const start = view.indexOf("let hostInfo");
  const restoreAt = view.indexOf("await this.restoreOwnedHost()", start);
  const end = view.indexOf("if (!hostInfo) {", restoreAt);
  assert.ok(start >= 0 && end > start, "the restore/start section must be locatable");
  const block = view.slice(start, end);
  assert.ok(block.includes("await this.restoreOwnedHost()"), "restore must be attempted before starting a new instance");
  assert.ok(!/if\s*\([^)]*force/u.test(block), "restore must not be gated on force (force only bypasses in-memory reuse)");
  assert.ok(
    block.includes("return { error: message }") && block.includes("this.fail("),
    "a restore throw must fail closed instead of falling through to startOwnHost",
  );
  assert.ok(view.includes("await this.activationAdoption"), "connect must serialize with activation adoption");
  // And a record is only forgotten when the stop actually proved the process gone.
  assert.ok(view.includes("recordSafeToForget("), "stopOwnHost must use the proven-gone retention policy");
});

test("the Web entry registers restoreDshChat like its siblings", () => {
  const core = fs.readFileSync(path.join(root, "core.js"), "utf8");
  assert.ok(
    /registerChatUnavailableCommands[\s\S]*?skillStudio\.restoreDshChat/u.test(core),
    "the Web fallback must register skillStudio.restoreDshChat so the palette does not throw",
  );
  const webTest = fs.readFileSync(path.join(root, "test", "suite", "extension.test.js"), "utf8");
  assert.ok(webTest.includes('"skillStudio.restoreDshChat"'), "the Web test command list must include restoreDshChat");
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
