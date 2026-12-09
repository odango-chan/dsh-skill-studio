"use strict";

/**
 * VS Code → DSH appearance sync (pure, `vscode`-free).
 *
 * VS Code owns the appearance; the embedded DSH client follows it. Nothing here
 * re-implements DSH's theme system. Investigation of the installed DSH
 * `0.2.2-rc.5` client (`@deepseek-ai/dsh-client-ui-theme`) established the real
 * extension surface, and this module only *derives values* for it:
 *
 *  - `ThemeRuntime.overrideTokens(source, tokens)` is the documented third-party
 *    theme extension point. Every value must be a `{ light, dark }` pair — the
 *    client throws on a bare string because one value goes illegible when the
 *    user flips the color scheme.
 *  - The shipped presenter (`ThemePresenter`) applies a snapshot by writing the
 *    alias tokens, `--dsh-content-font-size` / `--dsh-code-font-size` /
 *    `--dsh-terminal-font-size`, and `--dsh-font-family-{text,code,terminal}` as
 *    inline custom properties on `<body>`, sets `body[data-ds-dark-theme]`, and
 *    `documentElement[data-ds-theme-source]`. Those are DSH's own token names on
 *    DSH's own channel, which is what makes a sync possible without a DSH-side
 *    install.
 *  - DSH accepts integer px sizes in three disjoint ranges and rejects anything
 *    outside them, so raw VS Code sizes must be clamped, never forwarded.
 *  - VS Code exposes no workbench UI font-size setting (`window.fontSize` does
 *    not exist); the UI size has to come from the rendered Webview. The editor
 *    font/size are real settings and are read separately. Assuming the two are
 *    the same is the mistake this split prevents.
 *
 * The brand palette, the token rules and the semantic split are NOT defined
 * here: they are the DSH Theme contract in `dsh-companion/contract.cjs`, copied
 * by `scripts/build-theme.mjs` into `theme/dsh-theme-contract.cjs` (a generated
 * file, parity-checked by `npm run check`). This module only adds the VS Code
 * context: which colours/fonts the editor currently resolves.
 *
 * Two channels therefore exist and are deliberately separate:
 *  1. The frame origin (canvas color, `color-scheme`) — no cross-frame message
 *     needed, so the first paint already matches VS Code.
 *  2. A verified `postMessage` handshake into the DSH document, consumed by the
 *     companion's client half inside the adapter-served page.
 */

const contract = require("./dsh-theme-contract.cjs");

/** Mirrors `vscode.ColorThemeKind` so this module stays importable without `vscode`. */
const THEME_KIND = Object.freeze({
  LIGHT: 1,
  DARK: 2,
  HIGH_CONTRAST_DARK: 3,
  HIGH_CONTRAST_LIGHT: 4,
});

/** Message types between the Webview shell and the frame theme companion. */
const FRAME_MESSAGE = Object.freeze({
  THEME: "skill-studio/theme",
  /**
   * Remove the override layer the companion installed. This must stay identical
   * to the companion's `CLEAR_TYPE` (the companion cannot import extension code);
   * a manifest/unit assertion keeps the two literals from drifting apart.
   */
  THEME_CLEAR: "skill-studio/theme-clear",
  THEME_STATE: "skill-studio/theme-state",
  BRIDGE_READY: "skill-studio/theme-bridge-ready",
});

/** Version of the theme payload contract this build speaks (frozen). */
const THEME_PAYLOAD_SCHEMA = contract.PAYLOAD_SCHEMA;

/** Version of the DSH Theme contract (palette + rule model). */
const THEME_CONTRACT_VERSION = contract.CONTRACT_VERSION;

/** DSH version whose alias token names the contract was verified against. */
const VERIFIED_DSH_VERSION = contract.VERIFIED_DSH_VERSION;

/** Font-family generic keywords, which must stay unquoted in a CSS list. */
const GENERIC_FAMILIES = new Set([
  "serif",
  "sans-serif",
  "monospace",
  "cursive",
  "fantasy",
  "system-ui",
  "ui-serif",
  "ui-sans-serif",
  "ui-monospace",
  "ui-rounded",
  "emoji",
  "math",
  "fangsong",
  "-apple-system",
  "blinkmacsystemfont",
]);

/**
 * The token rules the sync resolves, each either a SKILL Studio brand value, a
 * brand-owned neutral, or a value followed from VS Code.
 *
 * The list itself lives in the DSH Theme contract (single source); only
 * `--dsw-alias-*`, `--dsw-specific-*` and `--dsw-menu-surface-fill` are legal
 * override targets. In a high-contrast theme every rule defers to the editor's
 * contrast colours instead of forcing the brand.
 */
const TOKEN_MAP = contract.TOKEN_RULES;

/**
 * VS Code color ids the shell reads out of its own `--vscode-*` variables.
 *
 * Derived from the rule set so a new rule automatically widens the probe;
 * `button.background`/`activityBarBadge.background`/`focusBorder` are kept for
 * the payload's diagnostic `accent` and the brand-zero-canvas guard.
 */
const PROBED_COLOR_IDS = Object.freeze(
  [
    ...new Set(
      TOKEN_MAP.flatMap((rule) => [...(rule.ids ?? []), ...(rule.hc ?? [])]).concat([
        "editor.background",
        "editor.foreground",
        "button.background",
        "button.foreground",
        "button.hoverBackground",
        "button.secondaryBackground",
        "activityBarBadge.background",
        "focusBorder",
        "contrastBorder",
        "contrastActiveBorder",
        // Kept as an optional forward-compatible candidate: VS Code 1.149.0 does
        // not define `contrastForeground`, but a host that does would win in the
        // high-contrast semantic fallback (see contract.cjs).
        "contrastForeground",
        "toolbar.hoverBackground",
        "textCodeBlock.background",
        "notifications.background",
        "editorHoverWidget.background",
        "menu.background",
        "menu.foreground",
        "input.background",
        "dropdown.background",
        "list.hoverBackground",
        "list.activeSelectionBackground",
        "list.inactiveSelectionBackground",
        "scrollbarSlider.background",
        "scrollbarSlider.hoverBackground",
        "editorGroupHeader.tabsBackground",
        "sideBar.background",
        "sideBar.border",
        "panel.border",
        "editorGroup.border",
        "editorWidget.background",
        "editorWidget.border",
        "editorWarning.foreground",
        "editorError.foreground",
        "editorInfo.foreground",
        "errorForeground",
        "foreground",
        "descriptionForeground",
        "disabledForeground",
        "textLink.foreground",
        "editorLink.activeForeground",
        "terminal.ansiGreen",
        "gitDecoration.addedResourceForeground",
        "list.warningForeground",
      ]),
    ),
  ].sort(),
);

/** Theme kinds that render a dark canvas. */
function isDarkKind(kind) {
  return kind === THEME_KIND.DARK || kind === THEME_KIND.HIGH_CONTRAST_DARK;
}

/** Theme kinds that are a high-contrast variant. */
function isHighContrastKind(kind) {
  return kind === THEME_KIND.HIGH_CONTRAST_DARK || kind === THEME_KIND.HIGH_CONTRAST_LIGHT;
}

/** Human-readable kind, for diagnostics and the acceptance record. */
function describeKind(kind) {
  switch (kind) {
    case THEME_KIND.DARK:
      return "dark";
    case THEME_KIND.HIGH_CONTRAST_DARK:
      return "hc-dark";
    case THEME_KIND.HIGH_CONTRAST_LIGHT:
      return "hc-light";
    default:
      return "light";
  }
}

/** The payload's declared theme kind, per the payload contract. */
function themeKindFor(kind) {
  switch (kind) {
    case THEME_KIND.DARK:
      return "dark";
    case THEME_KIND.HIGH_CONTRAST_DARK:
      return "high-contrast";
    case THEME_KIND.HIGH_CONTRAST_LIGHT:
      return "high-contrast-light";
    default:
      return "light";
  }
}

/**
 * Normalize a font list into the form DSH stores, mirroring
 * `normalizeFontFamily` in `@deepseek-ai/dsh-client-ui-theme`: names are comma
 * separated, quotes/backslashes/angle brackets/control characters are dropped,
 * and every non-generic name is double quoted, so the result is always a valid
 * CSS list that is safe to embed in inline CSS.
 *
 * @param {string | null | undefined} value
 * @returns {string} normalized list, or `''` when no family name remains
 */
function normalizeFontFamily(value) {
  if (typeof value !== "string") return "";
  return value
    .split(",")
    .map((name) => name.replace(/["'\\<>\u0000-\u001f\u007f]/gu, "").replace(/\s+/gu, " ").trim())
    .filter((name) => name !== "")
    .map((name) => (GENERIC_FAMILIES.has(name.toLowerCase()) ? name : `"${name}"`))
    .join(", ");
}

/** Integer px ranges DSH accepts per font role; out-of-range values are rejected. */
const FONT_SIZE_RANGE = Object.freeze({
  text: Object.freeze({ min: 10, max: 22, fallback: 14 }),
  code: Object.freeze({ min: 10, max: 16, fallback: 11 }),
  terminal: Object.freeze({ min: 10, max: 20, fallback: 13 }),
});

/**
 * Clamp a px size into the range DSH accepts for a font role.
 *
 * The editor font can legitimately be 6 px and the rendered workbench size can be
 * 9 px; forwarding either would make `setFontSize` throw and the whole sync fail.
 *
 * @param {"text" | "code" | "terminal"} role
 * @param {number | null | undefined} px
 * @returns {number}
 */
function clampFontSize(role, px) {
  const range = FONT_SIZE_RANGE[role] ?? FONT_SIZE_RANGE.text;
  if (typeof px !== "number" || !Number.isFinite(px)) return range.fallback;
  return Math.max(range.min, Math.min(range.max, Math.round(px)));
}

/** VS Code's default workbench body font size, which `window.zoomLevel` scales. */
const WORKBENCH_BODY_PX = 13;
/** VS Code's zoom step is 1.2x per level. */
const ZOOM_STEP = 1.2;

function numberOr(value, fallback) {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function stringOr(value, fallback) {
  return typeof value === "string" && value.trim() !== "" ? value : fallback;
}

/**
 * Resolve the VS Code settings and rendered metrics the sync reads.
 *
 * `uiFontFamily` and `uiFontSizePx` are measured from the rendered Webview
 * (they are not settings); `code`/`terminal` families and the editor size are
 * real settings. A caller that cannot measure the UI passes `undefined`, and the
 * UI role then keeps the DSH built-in stack instead of guessing.
 *
 * @param {{
 *   getConfiguration: (section: string) => { get: (key: string, fallback?: unknown) => unknown },
 *   kind: number,
 *   uiFontFamily?: string | null,
 *   uiFontSizePx?: number | null,
 * }} options
 */
function readVsCodeAppearance({ getConfiguration, kind, uiFontFamily = "", uiFontSizePx = null }) {
  const editorConfig = getConfiguration("editor");
  const windowConfig = getConfiguration("window");
  const terminalConfig = getConfiguration("terminal.integrated");
  const markdownConfig = getConfiguration("markdown.preview");

  const zoomLevel = numberOr(windowConfig.get("zoomLevel"), 0);
  const scaledBodyPx = WORKBENCH_BODY_PX * Math.pow(ZOOM_STEP, zoomLevel);
  const editorPx = numberOr(editorConfig.get("fontSize"), 14);
  // `markdown.preview.fontSize` is the closest VS Code analogue of "rendered body
  // text size", so it is the fallback when the rendered size is not measurable.
  const measuredUiPx = numberOr(uiFontSizePx, Number.NaN);
  const uiPx = Number.isFinite(measuredUiPx) && measuredUiPx > 0
    ? measuredUiPx
    : Number.isFinite(scaledBodyPx) && scaledBodyPx > 0
      ? scaledBodyPx
      : numberOr(markdownConfig.get("fontSize"), 14);

  return {
    kind,
    scheme: describeKind(kind),
    themeKind: themeKindFor(kind),
    dark: isDarkKind(kind),
    highContrast: isHighContrastKind(kind),
    uiFontSizePx: uiPx,
    // Editor weight and line height are part of the payload contract. DSH has no
    // verified token for them yet, so the companion carries them without applying
    // them; they are still read here so the contract does not silently drop the
    // setting.
    fontWeight: normalizeFontWeight(editorConfig.get("fontWeight")),
    lineHeight: clampLineHeight(editorConfig.get("lineHeight")),
    fontSizes: {
      text: clampFontSize("text", uiPx),
      code: clampFontSize("code", editorPx),
      terminal: clampFontSize("terminal", numberOr(terminalConfig.get("fontSize"), 13)),
    },
    fontFamilies: {
      text: normalizeFontFamily(stringOr(uiFontFamily, "")),
      code: normalizeFontFamily(stringOr(editorConfig.get("fontFamily"), "")),
      terminal: normalizeFontFamily(stringOr(terminalConfig.get("fontFamily"), "")),
    },
  };
}

/** Normalize `editor.fontWeight` into a CSS-safe font-weight keyword or number. */
function normalizeFontWeight(value) {
  if (typeof value === "number" && Number.isFinite(value)) {
    return String(Math.max(100, Math.min(900, Math.round(value))));
  }
  if (typeof value !== "string") return "";
  const trimmed = value.trim().toLowerCase();
  if (/^(normal|bold|bolder|lighter)$/u.test(trimmed)) return trimmed;
  if (/^[1-9]00$/u.test(trimmed)) return trimmed;
  // VS Code also allows "bold" style multi-values such as "normal" / "bold"; keep
  // only the first token rather than forwarding an unparsed string.
  const first = trimmed.split(/\s+/u)[0];
  return /^(normal|bold|bolder|lighter|[1-9]00)$/u.test(first) ? first : "";
}

/** Clamp `editor.lineHeight` (0 = auto) into a sane CSS line height. */
function clampLineHeight(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return 0;
  if (number === 0) return 0;
  if (number < 0) return 0;
  // VS Code allows a multiplier (<= 8) or absolute pixels; normalise both to px.
  return number <= 8 ? Math.round(number * 100) / 100 : Math.round(Math.min(number, 400));
}

/** Static palette used only when a VS Code theme leaves a key unset. */
const FALLBACK_COLORS = contract.FALLBACK_COLORS;

/** The static fallback pair for one theme kind. */
function fallbackFor(kind) {
  return contract.fallbackFor(isDarkKind(kind));
}

/**
 * Read the first non-empty, valid CSS colour from a probe map.
 *
 * The map is assembled by the caller from the Webview's resolved `--vscode-*`
 * variables; `ColorTheme` (the public API) exposes only `kind`, so the values
 * have to be probed from the rendered document.
 */
const pickColor = contract.pickColor;

/**
 * Build the `{ light, dark }` token override layer.
 *
 * Resolution is owned by the DSH Theme contract: brand/brand-neutral rules use
 * the SKILL Studio palette (both schemes), context rules follow the supplied
 * VS Code colours, a high-contrast theme defers every rule to the editor (with a
 * high-contrast semantic fallback when the theme omits a probe id), and a user's
 * `extraTokens` win last — except in high contrast, where they may not override a
 * token a high-contrast rule manages. The VS Code ids are this module's only
 * input.
 *
 * @param {{
 *   kind: number,
 *   colors: Record<string, string | undefined>,
 *   extraTokens?: Record<string, { light?: string, dark?: string }>,
 * }} options
 * @returns {Record<string, { light: string, dark: string }>}
 */
function buildTokenOverrides({ kind, colors, extraTokens = {} }) {
  return resolveTokenOverrides({ kind, colors, extraTokens }).tokens;
}

/**
 * Full contract resolution, including the high-contrast fallback and
 * `extraTokens` diagnostics the shell/diagnostics surface reports.
 *
 * @param {{
 *   kind: number,
 *   colors: Record<string, string | undefined>,
 *   extraTokens?: Record<string, { light?: string, dark?: string }>,
 * }} options
 * @returns {ReturnType<typeof contract.resolveOverrides>}
 */
function resolveTokenOverrides({ kind, colors, extraTokens = {} }) {
  return contract.resolveOverrides({
    highContrast: isHighContrastKind(kind),
    dark: isDarkKind(kind),
    colors,
    extraTokens,
  });
}

/**
 * Build the complete payload the frame theme companion consumes.
 *
 * Contract (the single schema the shell and the companion both speak):
 *
 * ```ts
 * interface SkillStudioThemePayload {
 *   schemaVersion: "1.0";
 *   source: "vscode";
 *   revision: number;          // monotonic; a companion ignores stale revisions
 *   themeKind: "light" | "dark" | "high-contrast" | "high-contrast-light";
 *   dark: boolean;
 *   highContrast: boolean;
 *   colors: { canvas, foreground, secondary, border, accent };
 *   tokens: Record<string, { light: string, dark: string }>;  // DSH override layer
 *   fonts: null | {
 *     uiFamily: string; uiSize: number;
 *     editorFamily: string; editorSize: number;
 *     editorWeight?: string; editorLineHeight?: number;
 *   };
 * }
 * ```
 *
 * @param {{
 *   appearance: ReturnType<typeof readVsCodeAppearance>,
 *   colors: Record<string, string | undefined>,
 *   extraTokens?: Record<string, { light?: string, dark?: string }>,
 *   followFontSize?: boolean,
 *   revision?: number,
 * }} options
 */
function buildThemePayload({ appearance, colors, extraTokens = {}, followFontSize = true, revision = 1 }) {
  const fallback = fallbackFor(appearance.kind);
  const highContrast = appearance.highContrast;
  // In high contrast the diagnostic colours must degrade to the host's contrast
  // tones as well, never to the ordinary Light/Dark palette.
  const hcTones = highContrast ? contract.highContrastFallbackTones(colors, appearance.dark) : null;
  return {
    schemaVersion: THEME_PAYLOAD_SCHEMA,
    source: "vscode",
    revision: Number.isFinite(revision) ? Number(revision) : 1,
    themeKind: themeKindFor(appearance.kind),
    version: 1,
    dark: appearance.dark,
    highContrast,
    kind: appearance.kind,
    scheme: appearance.scheme,
    colors: {
      canvas: pickColor(colors, ["editor.background"], fallback.canvas),
      foreground: pickColor(colors, ["foreground", "editor.foreground"], fallback.foreground),
      secondary: pickColor(colors, ["descriptionForeground", "foreground"], fallback.secondary),
      border: pickColor(
        colors,
        highContrast ? ["contrastBorder", "contrastActiveBorder", "panel.border"] : ["panel.border", "sideBar.border", "editorGroup.border"],
        highContrast ? hcTones.border : fallback.border,
      ),
      // Diagnostic brand accent. Outside high contrast it is the SKILL Studio
      // brand, never VS Code's button colour (which is what used to repaint the
      // DSH brand when the user switched editor themes).
      accent: highContrast
        ? pickColor(colors, ["button.background", "activityBarBadge.background", "focusBorder"], hcTones.accent)
        : (appearance.dark ? contract.BRAND_PALETTE.dark.accent : contract.BRAND_PALETTE.light.accent),
    },
    fonts: followFontSize
      ? {
          uiFamily: appearance.fontFamilies.text,
          uiSize: appearance.fontSizes.text,
          editorFamily: appearance.fontFamilies.code,
          editorSize: appearance.fontSizes.code,
          editorWeight: appearance.fontWeight,
          editorLineHeight: appearance.lineHeight,
        }
      : null,
    tokens: buildTokenOverrides({ kind: appearance.kind, colors, extraTokens }),
  };
}

/**
 * Build the JS expression the Webview shell evaluates to read its resolved
 * VS Code colors.
 *
 * Evaluating this in the shell (rather than caching values in the extension
 * host) is what makes a live theme switch correct: `--vscode-*` variables are
 * re-resolved by the Webview on every theme change, so the same expression
 * always returns the current theme.
 *
 * @param {readonly string[]} [ids]
 * @returns {string} a self-contained expression evaluating to `Record<string, string>`
 */
function colorProbeExpression(ids = PROBED_COLOR_IDS) {
  return `(() => {
  const style = getComputedStyle(document.body);
  const out = {};
  for (const id of ${JSON.stringify([...ids])}) {
    const value = style.getPropertyValue("--vscode-" + id.replace(/\\./g, "-")).trim();
    if (value !== "") out[id] = value;
  }
  return out;
})()`;
}

module.exports = {
  BRAND_PALETTE: contract.BRAND_PALETTE,
  CONTRACT: contract,
  DSH_TOKEN_NAMES: contract.DSH_TOKEN_NAMES,
  FALLBACK_COLORS,
  FONT_SIZE_RANGE,
  FRAME_MESSAGE,
  GENERIC_FAMILIES,
  PROBED_COLOR_IDS,
  THEME_CONTRACT_VERSION,
  THEME_KIND,
  THEME_PAYLOAD_SCHEMA,
  TOKEN_MAP,
  VERIFIED_DSH_VERSION,
  buildThemePayload,
  buildTokenOverrides,
  clampFontSize,
  clampLineHeight,
  colorProbeExpression,
  describeKind,
  fallbackFor,
  isDarkKind,
  isHighContrastKind,
  normalizeFontFamily,
  normalizeFontWeight,
  pickColor,
  readVsCodeAppearance,
  resolveOverrides: contract.resolveOverrides,
  resolveTokenOverrides,
  themeKindFor,
};
