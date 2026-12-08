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
 * Two channels therefore exist and are deliberately separate:
 *  1. The frame origin (canvas color, `color-scheme`) — no cross-frame message
 *     needed, so the first paint already matches VS Code.
 *  2. A verified `postMessage` handshake into the DSH document, consumed by
 *     `theme/agent.js` inside the adapter-served page.
 */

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

/** Version of the theme payload contract this build speaks. */
const THEME_PAYLOAD_SCHEMA = "1.0";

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
 * Alias tokens the sync overrides, each following one VS Code color id.
 *
 * Only `--dsw-alias-*` and `--dsw-specific-*` are listed: `--dsw-static-*` is
 * the raw palette and is not a legal override target. `highContrast` wins over
 * `light` for both high-contrast kinds so an HC user gets hard borders and pure
 * canvas colors instead of a washed-out blend.
 */
const TOKEN_MAP = Object.freeze([
  { token: "--dsw-alias-bg-base", ids: ["editor.background"], hc: ["editor.background"] },
  { token: "--dsw-alias-bg-layer-1", ids: ["sideBar.background"], hc: ["sideBar.background"] },
  { token: "--dsw-alias-bg-layer-2", ids: ["editorWidget.background", "sideBar.background"], hc: ["editorWidget.background"] },
  { token: "--dsw-alias-bg-layer-3", ids: ["editorHoverWidget.background", "editorWidget.background"], hc: ["editorHoverWidget.background"] },
  { token: "--dsw-alias-bg-overlay", ids: ["notifications.background", "editorWidget.background"], hc: ["notifications.background"] },
  { token: "--dsw-alias-bg-skeleton", ids: ["editorWidget.background"], hc: ["editorWidget.background"] },
  { token: "--dsw-alias-border-l1", ids: ["panel.border", "sideBar.border"], hc: ["contrastBorder", "panel.border"] },
  { token: "--dsw-alias-border-l2", ids: ["sideBar.border", "panel.border"], hc: ["contrastBorder", "panel.border"] },
  { token: "--dsw-alias-border-l3", ids: ["editorGroup.border", "panel.border"], hc: ["contrastBorder", "editorGroup.border"] },
  { token: "--dsw-alias-border-l4", ids: ["editorWidget.border", "panel.border"], hc: ["contrastBorder", "editorWidget.border"] },
  { token: "--dsw-alias-border-selected", ids: ["focusBorder"], hc: ["focusBorder"] },
  { token: "--dsw-alias-brand-primary", ids: ["button.background", "activityBarBadge.background", "focusBorder"], hc: ["button.background", "focusBorder"] },
  { token: "--dsw-alias-button-primary-fill", ids: ["button.background", "activityBarBadge.background"], hc: ["button.background"] },
  { token: "--dsw-alias-button-primary-hover", ids: ["button.hoverBackground", "button.background"], hc: ["button.hoverBackground"] },
  { token: "--dsw-alias-button-primary-dimmed", ids: ["button.secondaryBackground", "button.background"], hc: ["button.secondaryBackground"] },
  { token: "--dsw-alias-button-tool-bar-fill", ids: ["button.secondaryBackground", "editorWidget.background"], hc: ["button.secondaryBackground"] },
  { token: "--dsw-alias-button-tool-bar-hover", ids: ["toolbar.hoverBackground", "list.hoverBackground"], hc: ["toolbar.hoverBackground"] },
  { token: "--dsw-alias-label-primary", ids: ["foreground", "editor.foreground"], hc: ["foreground"] },
  { token: "--dsw-alias-label-secondary", ids: ["descriptionForeground", "foreground"], hc: ["foreground"] },
  { token: "--dsw-alias-label-tertiary", ids: ["disabledForeground", "descriptionForeground"], hc: ["descriptionForeground"] },
  { token: "--dsw-alias-label-dimmed", ids: ["disabledForeground", "descriptionForeground"], hc: ["disabledForeground"] },
  { token: "--dsw-alias-label-on-color", ids: ["button.foreground", "editor.background"], hc: ["button.foreground"] },
  { token: "--dsw-alias-label-primary-inverted", ids: ["editor.background", "sideBar.background"], hc: ["editor.background"] },
  { token: "--dsw-alias-link", ids: ["textLink.foreground", "editorLink.activeForeground"], hc: ["textLink.foreground"] },
  { token: "--dsw-alias-state-error-primary", ids: ["errorForeground", "editorError.foreground"], hc: ["errorForeground"] },
  { token: "--dsw-alias-state-success-primary", ids: ["gitDecoration.addedResourceForeground", "terminal.ansiGreen"], hc: ["gitDecoration.addedResourceForeground"] },
  { token: "--dsw-alias-state-warn-primary", ids: ["editorWarning.foreground", "list.warningForeground"], hc: ["editorWarning.foreground"] },
  { token: "--dsw-alias-state-business-primary", ids: ["editorInfo.foreground", "focusBorder"], hc: ["editorInfo.foreground"] },
  { token: "--dsw-alias-state-idle-primary", ids: ["disabledForeground", "descriptionForeground"], hc: ["disabledForeground"] },
  { token: "--dsw-alias-interactive-bg-hover", ids: ["list.hoverBackground", "menu.selectionBackground"], hc: ["list.hoverBackground"] },
  { token: "--dsw-alias-interactive-bg-active", ids: ["list.activeSelectionBackground", "list.inactiveSelectionBackground"], hc: ["list.activeSelectionBackground"] },
  { token: "--dsw-alias-markdown-code-block", ids: ["textCodeBlock.background", "editorWidget.background"], hc: ["textCodeBlock.background"] },
  { token: "--dsw-alias-markdown-code-block-banner", ids: ["editorGroupHeader.tabsBackground", "editorWidget.background"], hc: ["editorGroupHeader.tabsBackground"] },
  { token: "--dsw-alias-markdown-inline-code", ids: ["textPreformat.foreground", "foreground"], hc: ["textPreformat.foreground"] },
  { token: "--dsw-alias-markdown-placeholder", ids: ["editor.foreground", "foreground"], hc: ["editor.foreground"] },
  { token: "--dsw-alias-tooltip-bg", ids: ["editorHoverWidget.background", "editorWidget.background"], hc: ["editorHoverWidget.background"] },
  { token: "--dsw-alias-tooltip-label", ids: ["editorHoverWidget.foreground", "foreground"], hc: ["editorHoverWidget.foreground"] },
  { token: "--dsw-alias-scrollbar-thumb-l1", ids: ["scrollbarSlider.background"], hc: ["scrollbarSlider.background"] },
  { token: "--dsw-alias-scrollbar-thumb-hover-l1", ids: ["scrollbarSlider.hoverBackground", "scrollbarSlider.background"], hc: ["scrollbarSlider.hoverBackground"] },
  { token: "--dsw-specific-sidebar-fill", ids: ["sideBar.background"], hc: ["sideBar.background"] },
  { token: "--dsw-specific-input-major", ids: ["input.background", "editorWidget.background"], hc: ["input.background"] },
  { token: "--dsw-specific-selector", ids: ["dropdown.background", "input.background"], hc: ["dropdown.background"] },
  { token: "--dsw-specific-bubble", ids: ["list.inactiveSelectionBackground", "editorWidget.background"], hc: ["list.inactiveSelectionBackground"] },
  { token: "--dsw-specific-menu", ids: ["menu.background", "editorWidget.background"], hc: ["menu.background"] },
  { token: "--dsw-menu-surface-fill", ids: ["menu.background", "editorWidget.background"], hc: ["menu.background"] },
]);

/** VS Code color ids the shell reads out of its own `--vscode-*` variables. */
const PROBED_COLOR_IDS = Object.freeze(
  [...new Set(TOKEN_MAP.flatMap((entry) => [...entry.ids, ...entry.hc]).concat([
    "editor.background",
    "editor.foreground",
    "sideBar.background",
    "sideBar.foreground",
    "panel.border",
    "focusBorder",
    "menu.background",
    "menu.selectionBackground",
    "toolbar.hoverBackground",
    "scrollbarSlider.background",
    "scrollbarSlider.hoverBackground",
    "dropdown.background",
    "list.warningForeground",
    "editorError.foreground",
    "terminal.ansiGreen",
    "editorLink.activeForeground",
    "textCodeBlock.background",
    "textPreformat.foreground",
    "editorGroupHeader.tabsBackground",
    "notifications.background",
    "editorHoverWidget.background",
    "editorHoverWidget.foreground",
    "editorWidget.border",
    "sideBar.border",
    "editorGroup.border",
    "contrastBorder",
    "button.secondaryBackground",
    "button.hoverBackground",
    "button.background",
    "button.foreground",
    "input.background",
    "descriptionForeground",
    "disabledForeground",
    "foreground",
    "errorForeground",
    "editorWarning.foreground",
    "editorInfo.foreground",
    "gitDecoration.addedResourceForeground",
    "list.hoverBackground",
    "list.activeSelectionBackground",
    "list.inactiveSelectionBackground",
    "textLink.foreground",
    "activityBarBadge.background",
  ]))].sort(),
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
const FALLBACK_COLORS = Object.freeze({
  light: Object.freeze({
    canvas: "#ffffff",
    surface: "#ffffff",
    foreground: "#1f1f1f",
    secondary: "#616161",
    border: "#d4d4d4",
    accent: "#0c8e7b",
  }),
  dark: Object.freeze({
    canvas: "#1f1f1f",
    surface: "#252526",
    foreground: "#cccccc",
    secondary: "#9d9d9d",
    border: "#3c3c3c",
    accent: "#2fb39c",
  }),
});

/** The static fallback pair for one theme kind. */
function fallbackFor(kind) {
  return isDarkKind(kind) ? FALLBACK_COLORS.dark : FALLBACK_COLORS.light;
}

/**
 * Read the first non-empty VS Code color id from a map.
 *
 * The map is assembled by the caller from the Webview's resolved `--vscode-*`
 * variables; `ColorTheme` (the public API) exposes only `kind`, so the values
 * have to be probed from the rendered document.
 *
 * @param {Record<string, string | undefined>} colors
 * @param {readonly string[]} ids
 * @param {string} fallback
 * @returns {string}
 */
function pickColor(colors, ids, fallback) {
  for (const id of ids) {
    const value = colors[id];
    if (typeof value === "string" && value.trim() !== "") return value.trim();
  }
  return fallback;
}

/** Pick the fallback tone a token should degrade to when its id is unset. */
function fallbackToneFor(token, fallback) {
  if (token.includes("label-on-color") || token.includes("inverted")) return fallback.canvas;
  if (token.includes("label")) return fallback.foreground;
  if (token.includes("border") || token.includes("scrollbar")) return fallback.border;
  if (token.includes("brand") || token.includes("button") || token.includes("link")) return fallback.accent;
  if (token.includes("state-")) return fallback.secondary;
  if (token.includes("bg") || token.includes("surface") || token.includes("sidebar") || token.includes("input")) {
    return fallback.surface;
  }
  if (token.includes("menu")) return fallback.surface;
  return fallback.secondary;
}

/**
 * Build the `{ light, dark }` token override layer.
 *
 * Both modes always carry the resolved value. DSH requires the pair, and pinning
 * both means a later scheme flip inside the frame cannot produce a half-applied
 * palette between two sync pushes.
 *
 * @param {{
 *   kind: number,
 *   colors: Record<string, string | undefined>,
 *   extraTokens?: Record<string, { light?: string, dark?: string }>,
 * }} options
 * @returns {Record<string, { light: string, dark: string }>}
 */
function buildTokenOverrides({ kind, colors, extraTokens = {} }) {
  const highContrast = isHighContrastKind(kind);
  const fallback = fallbackFor(kind);

  /** @type {Record<string, { light: string, dark: string }>} */
  const overrides = {};
  for (const entry of TOKEN_MAP) {
    const ids = highContrast ? [...entry.hc, ...entry.ids] : entry.ids;
    const value = pickColor(colors, ids, fallbackToneFor(entry.token, fallback));
    overrides[entry.token] = { light: value, dark: value };
  }

  // A user theme may legitimately leave `button.background` equal to its canvas,
  // which would erase the brand color from the DSH composer and send button.
  const canvas = pickColor(colors, ["editor.background"], fallback.canvas);
  for (const token of ["--dsw-alias-brand-primary", "--dsw-alias-button-primary-fill"]) {
    const pair = overrides[token];
    if (pair && pair.light.toLowerCase() === canvas.toLowerCase()) {
      overrides[token] = { light: fallback.accent, dark: fallback.accent };
    }
  }

  // Only alias/specific tokens are legal override targets.
  for (const [token, pair] of Object.entries(extraTokens ?? {})) {
    if (!token.startsWith("--dsw-alias-") && !token.startsWith("--dsw-specific-")) continue;
    if (typeof pair?.light !== "string" || typeof pair?.dark !== "string") continue;
    if (pair.light.trim() === "" || pair.dark.trim() === "") continue;
    overrides[token] = { light: pair.light.trim(), dark: pair.dark.trim() };
  }

  return overrides;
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
        highContrast ? ["contrastBorder", "panel.border"] : ["panel.border", "sideBar.border", "editorGroup.border"],
        fallback.border,
      ),
      accent: pickColor(colors, ["button.background", "activityBarBadge.background", "focusBorder"], fallback.accent),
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
  FALLBACK_COLORS,
  FONT_SIZE_RANGE,
  FRAME_MESSAGE,
  GENERIC_FAMILIES,
  PROBED_COLOR_IDS,
  THEME_KIND,
  THEME_PAYLOAD_SCHEMA,
  TOKEN_MAP,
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
  themeKindFor,
};
