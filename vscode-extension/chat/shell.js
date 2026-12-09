"use strict";

const { FRAME_MESSAGE } = require("../theme/sync.js");

/**
 * Webview shell for DSH Chat — pure string composition, no `vscode` import.
 *
 * Keeping the shell renderer free of the extension API lets the unit tests
 * assert the frame/CSP/payload contract in plain Node, and keeps the
 * security-critical part of the view in one small, reviewable file.
 *
 * The shell has four jobs:
 *  1. Frame the adapter with a CSP that allows only the loopback origin, and own
 *     the single **content-area** overlay that carries connecting/error/retry.
 *     There is no persistent header or status box: when the Chat is connected the
 *     iframe *is* the whole view, so the real DSH UI gets every available pixel.
 *  2. **Build and deliver the appearance payload.** Only a rendered Webview knows
 *     the resolved `--vscode-*` colors and the computed UI font, so the shell
 *     measures them and builds the payload from the token map the extension host
 *     supplies (`theme/sync.js` is the single source of truth; nothing is
 *     duplicated here). The payload is posted into the DSH frame, where the
 *     official-theme-service companion applies it.
 *  4. Report what happened, so diagnostics do not have to guess.
 *
 * ## Appearance channels
 *
 * Colour goes through exactly one channel: the **official** DSH theme service,
 * reached by the companion plugin the extension deploys into the instance it
 * started. The extension never injects styles or scripts into the DSH document
 * and never writes colour custom properties over the DOM; the only DOM writes
 * are the companion's agreed font custom properties and its managed-mode
 * presenter attributes. A frame that reports no companion is reported as
 * "no bridge" rather than silently styled another way.
 *
 * A host-to-page `postMessage` delivers live editor-font updates without
 * reloading the frame. If a Webview build does not deliver it, the extension host
 * falls back to re-rendering this shell (the DSH session survives either way).
 */

/** Message protocol between the Webview shell and the extension host. */
const MESSAGE = Object.freeze({
  SHELL_READY: "shell-ready",
  FRAME_LOADED: "frame-loaded",
  FRAME_ERROR: "frame-error",
  STATE: "state",
  RETRY: "retry",
  /** Host -> shell: the theme inputs changed; re-apply live. */
  THEME: "theme",
  /** Shell -> host: the live appearance it applied, for diagnostics. */
  THEME_APPLIED: "theme-applied",
  /** Shell -> host: measured colors + UI font, for diagnostics. */
  METRICS: "metrics",
  /** Companion -> shell -> host: the companion is live in the DSH client. */
  THEME_BRIDGE_READY: "theme-bridge-ready",
  /** Companion -> shell -> host: what the official theme service applied. */
  THEME_STATE: "theme-state",
  /** Frame -> shell -> host: the DSH document finished loading. */
  FRAME_LOADED_ACK: "frame-loaded",
});

/** JSON-encode a value for safe interpolation inside a `<script>` block. */
function scriptLiteral(value) {
  return JSON.stringify(value)
    .replaceAll("<", "\\u003c")
    .replaceAll(">", "\\u003e")
    .replaceAll("\u2028", "\\u2028")
    .replaceAll("\u2029", "\\u2029");
}

/**
 * Render the shell: the iframe that carries the real, unmodified DSH Web UI plus
 * the one content-area overlay used for connecting/error/retry.
 *
 * There is deliberately no header, status dot, label or toolbar here. The DSH
 * client owns its own UI; a second status container would only take space from
 * it and duplicate the Command Palette.
 *
 * @param {{
 *   nonce: string,
 *   cspSource: string,
 *   version: string,
 *   themeSyncEnabled?: boolean,
 *   themeConfig?: {
 *     schemaVersion: string,
 *     source: string,
 *     nonce: string,
 *     followFontSize: boolean,
 *     tokenMap: Array<{ token: string, ids: string[], hc: string[] }>,
 *     probedIds: string[],
 *     extraTokens: Record<string, { light?: string, dark?: string }>,
 *     editorFamily: string,
 *     editorSizePx: number,
 *     editorWeight: string,
 *     editorLineHeight: number,
 *   },
 *   editorFontFamily?: string,
 *   editorFontSizePx?: number,
 * }} options
 */
function renderShell(options) {
  const {
    nonce,
    cspSource,
    version,
    themeSyncEnabled = true,
  } = options;
  const themeConfig = options.themeConfig ?? {
    schemaVersion: "1.0",
    source: "vscode",
    nonce: "",
    followFontSize: true,
    tokenMap: [],
    probedIds: [],
    brand: null,
    fallbacks: null,
    extraTokens: {},
    editorFamily: options.editorFontFamily ?? "",
    editorSizePx: options.editorFontSizePx ?? 14,
    editorWeight: "",
    editorLineHeight: 0,
  };
  const csp = [
    "default-src 'none'",
    `style-src 'unsafe-inline' ${cspSource}`,
    `script-src 'nonce-${nonce}'`,
    "img-src data: https:",
    "font-src data:",
    // Only the loopback adapter may be framed, never an arbitrary origin.
    "frame-src http://127.0.0.1:*",
    "connect-src http://127.0.0.1:*",
    "form-action 'none'",
    "base-uri 'none'",
  ].join("; ");

  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<title>DSH Chat</title>
<style>
  /* VS Code 1.149.0 injects its default webview styles in @layer vscode-default
     (body { margin: 0; padding: 0 20px; ... }). Unlayered rules win over a layer
     regardless of specificity, so resetting margin/padding here is what reclaims
     the 40px the document otherwise loses on both sides: measured before the fix
     a 600px Secondary Side Bar produced a 558px frame (600 - 40 = 560, -2 host
     chrome); after it produces 598. The 2px is host/iframe chrome, not ours. */
  html, body { height: 100%; margin: 0; padding: 0; }
  body {
    display: flex; flex-direction: column; min-width: 0; overflow: hidden;
    color: var(--vscode-foreground);
    background: var(--vscode-editor-background);
    font-family: var(--vscode-font-family);
    font-size: var(--vscode-font-size);
  }
  /* No header, no status bar: the DSH document is the entire view content. */
  main { position: relative; display: flex; flex: 1 1 auto; min-height: 0; min-width: 0; }
  /* The iframe paints the VS Code canvas while the DSH document loads, which is
     the only "first paint" work done outside DSH's own theme service. */
  iframe { display: block; flex: 1 1 auto; width: 100%; height: 100%; border: 0; background: var(--vscode-editor-background); }
  /* The one and only state surface: it overlays the content area, inside <main>,
     and disappears as soon as the frame has loaded. It is never a separate box. */
  .overlay {
    position: absolute; inset: 0; display: none; flex-direction: column;
    align-items: center; justify-content: center; gap: 10px; padding: 16px;
    text-align: center; background: var(--vscode-editor-background); overflow: auto;
  }
  .overlay[data-visible="true"] { display: flex; }
  .overlay p { margin: 0; max-width: 34ch; line-height: 1.5; color: var(--vscode-descriptionForeground); }
  .overlay strong { color: var(--vscode-foreground); font-size: 13px; }
  .overlay pre {
    margin: 0; max-width: 100%; max-height: 45%; overflow: auto; text-align: left;
    padding: 8px; border-radius: 4px; white-space: pre-wrap; overflow-wrap: anywhere;
    background: var(--vscode-textBlockQuote-background); color: var(--vscode-descriptionForeground);
    font-family: var(--vscode-editor-font-family); font-size: 11px;
  }
  .overlay button {
    width: auto; height: auto; padding: 4px 12px; font-size: 12px;
    border: none; border-radius: 4px; cursor: pointer; font-family: inherit; line-height: 1.4;
    color: var(--vscode-button-foreground); background: var(--vscode-button-background);
  }
  .overlay button:hover { background: var(--vscode-button-hoverBackground); }
  .overlay button:focus-visible { outline: 1px solid var(--vscode-focusBorder); outline-offset: -1px; }
  .spinner {
    width: 18px; height: 18px; border-radius: 50%;
    border: 2px solid var(--vscode-descriptionForeground); border-top-color: transparent;
    animation: spin 0.9s linear infinite;
  }
  @keyframes spin { to { transform: rotate(360deg); } }
  @media (prefers-reduced-motion: reduce) { .spinner { animation-duration: 3s; } }
</style>
</head>
<body>
<main>
  <iframe id="frame" title="DeepSeek Harness" sandbox="allow-scripts allow-same-origin allow-forms allow-downloads allow-popups allow-popups-to-escape-sandbox allow-modals"></iframe>
  <div class="overlay" id="overlay" data-visible="true">
    <div class="spinner" id="spinner"></div>
    <strong id="overlay-title">正在连接本机 DSH…</strong>
    <p id="overlay-detail">为这个窗口启动独立 DSH 实例。</p>
    <pre id="overlay-error" hidden></pre>
    <button class="primary" id="overlay-retry" type="button" hidden>重新连接</button>
  </div>
</main>
<script nonce="${nonce}">
  const vscode = acquireVsCodeApi();
  // Everything the payload needs that a page cannot know comes from the host.
  const THEME = ${scriptLiteral(themeConfig)};
  let themeSyncEnabled = ${scriptLiteral(themeSyncEnabled === true)};
  // Must equal the companion's CLEAR_TYPE literal; the companion cannot import
  // extension code, so the two sides are kept in sync by the unit tests.
  const THEME_CLEAR = "${FRAME_MESSAGE.THEME_CLEAR}";
  // Degradation tones only. The brand palette and the token rules themselves come
  // from the host (single DSH Theme contract); the shell never defines a second
  // palette. Tones are used only for a context rule whose probed id is unset.
  const FALLBACKS = THEME.fallbacks || ${scriptLiteral({
    light: { canvas: "#ffffff", surface: "#ffffff", raised: "#f5f5f5", foreground: "#1f1f1f", secondary: "#616161", tertiary: "#8a8a8a", border: "#d4d4d4", onColor: "#ffffff" },
    dark: { canvas: "#1f1f1f", surface: "#252526", raised: "#2d2d2d", foreground: "#cccccc", secondary: "#9d9d9d", tertiary: "#7a7a7a", border: "#3c3c3c", onColor: "#101815" },
  })};
  const frame = document.getElementById("frame");
  const overlay = document.getElementById("overlay");
  const spinner = document.getElementById("spinner");
  const overlayTitle = document.getElementById("overlay-title");
  const overlayDetail = document.getElementById("overlay-detail");
  const overlayError = document.getElementById("overlay-error");
  const overlayRetry = document.getElementById("overlay-retry");
  let currentUrl = null;
  let frameOrigin = null;
  let lastApplied = null;
  /** High-contrast fallback / suppressed-extra diagnostics from the last payload. */
  let lastTokenDiagnostics = null;
  let revision = 0;
  let editorFont = {
    family: THEME.editorFamily || "",
    sizePx: Number(THEME.editorSizePx) || 14,
    weight: THEME.editorWeight || "",
    lineHeight: Number(THEME.editorLineHeight) || 0,
  };
  let extraTokens = THEME.extraTokens && typeof THEME.extraTokens === "object" ? THEME.extraTokens : {};
  // Live copy of the followFontSize setting: the host re-sends it with every
  // theme push, so turning the setting off makes the NEXT payload carry
  // fonts:null and the companion restores DSH's own typography.
  let followFontSize = THEME.followFontSize !== false;

  function showOverlay(title, detail, error, retryable) {
    overlay.dataset.visible = "true";
    overlayTitle.textContent = title;
    overlayDetail.textContent = detail || "";
    overlayError.hidden = !error;
    overlayError.textContent = error || "";
    overlayRetry.hidden = retryable !== true;
    spinner.hidden = retryable === true;
  }

  function hideOverlay() {
    overlay.dataset.visible = "false";
  }

  function load(url) {
    currentUrl = url;
    try { frameOrigin = new URL(url).origin; } catch { frameOrigin = null; }
    overlay.dataset.visible = "true";
    spinner.hidden = false;
    overlayError.hidden = true;
    overlayRetry.hidden = true;
    overlayTitle.textContent = "正在载入 DSH Chat…";
    overlayDetail.textContent = "DSH Web UI 正在本机运行。";
    frame.src = url;
  }

  // ---------------------------------------------------------- appearance

  /** Read the resolved VS Code color for one id from this document. */
  function colorOf(id, fallback) {
    const value = getComputedStyle(document.body).getPropertyValue("--vscode-" + id.replace(/\\./g, "-")).trim();
    return value !== "" ? value : fallback;
  }

  function readColors() {
    const out = {};
    for (const id of THEME.probedIds || []) {
      const value = getComputedStyle(document.body).getPropertyValue("--vscode-" + id.replace(/\\./g, "-")).trim();
      if (value !== "") out[id] = value;
    }
    return out;
  }

  /** Parse #rgb, #rrggbb, rgb() or rgba() into [r, g, b]. */
  function parseColor(value) {
    if (typeof value !== "string" || value === "") return null;
    const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(value.trim());
    if (hex) {
      const body = hex[1].length === 3 ? hex[1].split("").map(function (c) { return c + c; }).join("") : hex[1];
      return [parseInt(body.slice(0, 2), 16), parseInt(body.slice(2, 4), 16), parseInt(body.slice(4, 6), 16)];
    }
    const fn = /rgba?\\(([^)]+)\\)/i.exec(value);
    if (!fn) return null;
    const parts = fn[1].split(",").map(function (part) { return Number.parseFloat(part); });
    return parts.length >= 3 && parts.slice(0, 3).every(function (n) { return Number.isFinite(n); })
      ? parts.slice(0, 3) : null;
  }

  function isDarkColor(value) {
    const rgb = parseColor(value);
    if (rgb) return (0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]) < 128;
    return false;
  }

  /** VS Code exposes high contrast as a body class; there is no public API for it. */
  function isHighContrast() {
    return document.body.classList.contains("vscode-high-contrast") ||
      document.body.classList.contains("vscode-high-contrast-light") ||
      (typeof matchMedia === "function" && matchMedia("(forced-colors: active)").matches);
  }

  function pick(value, ids, fallback) {
    for (const id of ids || []) {
      if (typeof value[id] === "string" && value[id].trim() !== "") return value[id].trim();
    }
    return fallback;
  }

  /** Conservative CSS colour check: the same rule the DSH Theme contract uses. */
  function isColor(value) {
    if (typeof value !== "string") return false;
    const trimmed = value.trim();
    if (trimmed === "" || trimmed.length > 96) return false;
    if (/[;{}<>"'\\\\\\u0000-\\u001f]/u.test(trimmed)) return false;
    return /^(?:#[0-9a-f]{3,8}|(?:rgb|rgba|hsl|hsla)\\(\\s*[-+0-9.%,\\s/]+\\)|transparent)$/iu.test(trimmed);
  }

  /** Resolve a named degradation tone for a context rule. */
  function fallbackTone(tone, fallback) {
    const key = typeof tone === "string" ? tone : "foreground";
    const value = fallback[key];
    return typeof value === "string" ? value : fallback.foreground;
  }

  /** The fixed "{ light, dark }" pair for one brand/neutral palette key. */
  function brandPair(key) {
    const palette = THEME.brand;
    if (!palette || typeof palette !== "object") return null;
    const light = palette.light && palette.light[key];
    const dark = palette.dark && palette.dark[key];
    if (!isColor(light) || !isColor(dark)) return null;
    return { light: light.trim(), dark: dark.trim() };
  }

  /**
   * High-contrast semantic fallback tones (mirrors contract.cjs
   * highContrastFallbackTones). A sparse/custom high-contrast theme that omits
   * a probe id must degrade to the host's contrast colours, never to the
   * ordinary Light/Dark palette or the brand accent.
   */
  function hcFallbackTones(colors, dark) {
    const schemeText = dark ? "#FFFFFF" : "#000000";
    const schemeCanvas = dark ? "#000000" : "#FFFFFF";
    const foreground = pick(colors, ["contrastForeground", "foreground", "editor.foreground"], schemeText);
    const border = pick(colors, ["contrastBorder", "contrastActiveBorder", "focusBorder", "panel.border"], foreground);
    const canvas = pick(colors, ["editor.background"], schemeCanvas);
    const accent = pick(colors, ["focusBorder", "contrastActiveBorder", "contrastBorder"], foreground);
    return {
      canvas: canvas, surface: canvas, raised: canvas,
      foreground: foreground, secondary: foreground, tertiary: foreground,
      border: border, accent: accent, onColor: foreground,
    };
  }

  /** Token names a high-contrast rule owns; extraTokens may not override them. */
  const hcManaged = (function () {
    const set = {};
    for (const entry of THEME.tokenMap || []) {
      if (entry && typeof entry.token === "string") set[entry.token] = true;
    }
    return set;
  })();

  /**
   * Resolve the token layer from the host-supplied rules.
   *
   * Brand/neutral rules are fixed SKILL Studio values (both schemes) and never
   * follow VS Code's button colour; context rules follow the resolved editor
   * colours; a high-contrast theme defers every rule to the editor (falling back
   * to high-contrast semantic tones when the theme omits a probe id); user
   * extraTokens win last, except that in high contrast they may only extend
   * tokens no high-contrast rule manages. This mirrors the contract's resolver
   * and the unit tests compare the two outputs, including the high-contrast
   * fallback diagnostics.
   *
   * @returns {{ overrides: Record<string, { light: string, dark: string }>, fallbackTokens: string[], suppressedExtraTokens: string[] }}
   */
  function buildTokenOverrides(colors, highContrast, fallback) {
    const overrides = {};
    const fallbackTokens = [];
    const canvas = pick(colors, ["editor.background"], "#ffffff");
    const dark = isDarkColor(canvas);
    const hcTones = highContrast === true ? hcFallbackTones(colors, dark) : null;
    for (const entry of THEME.tokenMap || []) {
      const brandKey = entry && (entry.brand || entry.neutral);
      if (highContrast !== true && typeof brandKey === "string") {
        const pair = brandPair(brandKey);
        if (pair !== null) {
          overrides[entry.token] = pair;
          continue;
        }
      }
      const ids = highContrast === true ? (entry.hc || []).concat(entry.ids || []) : (entry.ids || []);
      if (highContrast === true) {
        let hit = null;
        for (const id of ids) {
          if (typeof colors[id] === "string" && colors[id].trim() !== "" && isColor(colors[id])) {
            hit = colors[id].trim();
            break;
          }
        }
        if (hit !== null) {
          overrides[entry.token] = { light: hit, dark: hit };
          continue;
        }
        const tone = typeof entry.hcFallback === "string" ? entry.hcFallback
          : typeof entry.fallback === "string" ? entry.fallback : "foreground";
        const value = typeof hcTones[tone] === "string" ? hcTones[tone] : hcTones.foreground;
        overrides[entry.token] = { light: value, dark: value };
        fallbackTokens.push(entry.token);
        continue;
      }
      const value = pick(colors, ids, fallbackTone(entry.fallback, fallback));
      overrides[entry.token] = { light: value, dark: value };
    }
    const suppressedExtraTokens = [];
    for (const token of Object.keys(extraTokens || {})) {
      if (!/^--dsw-(?:alias|specific)-[a-z0-9-]+$/u.test(token)) continue;
      if (highContrast === true && hcManaged[token] === true) {
        suppressedExtraTokens.push(token);
        continue;
      }
      const pair = extraTokens[token];
      if (!pair || !isColor(pair.light) || !isColor(pair.dark)) continue;
      overrides[token] = { light: pair.light.trim(), dark: pair.dark.trim() };
    }
    return { overrides: overrides, fallbackTokens: fallbackTokens, suppressedExtraTokens: suppressedExtraTokens };
  }

  /** Clamp a px size into the inclusive range DSH accepts for that role. */
  function clampPx(value, min, max, fallback) {
    const px = Math.round(Number(value));
    if (!Number.isFinite(px)) return fallback;
    return Math.max(min, Math.min(max, px));
  }

  /** Normalize a font list the way the DSH client stores one. */
  function normalizeFont(value) {
    if (typeof value !== "string") return "";
    const generic = {
      "serif": 1, "sans-serif": 1, "monospace": 1, "cursive": 1, "fantasy": 1, "system-ui": 1,
      "ui-serif": 1, "ui-sans-serif": 1, "ui-monospace": 1, "ui-rounded": 1, "emoji": 1, "math": 1,
      "fangsong": 1, "-apple-system": 1, "blinkmacsystemfont": 1,
    };
    return value.split(",")
      .map(function (name) {
        return name.replace(/["'\\\\<>\\u0000-\\u001f\\u007f]/gu, "").replace(/\\s+/gu, " ").trim();
      })
      .filter(function (name) { return name !== ""; })
      .map(function (name) { return generic[name.toLowerCase()] ? name : '"' + name + '"'; })
      .join(", ");
  }

  function normalizeWeight(value) {
    if (typeof value !== "string" || value === "") return "";
    const first = value.trim().toLowerCase().split(/\\s+/)[0];
    return /^(normal|bold|bolder|lighter|[1-9]00)$/.test(first) ? first : "";
  }

  /**
   * Build the appearance payload (the contract implemented by
   * theme/sync.js buildThemePayload; the token rules and brand palette come from
   * the host so the mapping exists in exactly one place).
   */
  function buildPayload() {
    const colors = readColors();
    const highContrast = isHighContrast();
    const canvas = pick(colors, ["editor.background"], "#ffffff");
    const dark = isDarkColor(canvas);
    const fallback = dark ? FALLBACKS.dark : FALLBACKS.light;
    const uiStyle = getComputedStyle(document.body);
    const uiSize = Number.parseFloat(uiStyle.getPropertyValue("--vscode-font-size"));
    const uiFamily = uiStyle.getPropertyValue("--vscode-font-family").trim();
    const themeKind = highContrast ? (dark ? "high-contrast" : "high-contrast-light") : (dark ? "dark" : "light");
    // Brand accent for diagnostics: the SKILL Studio palette outside high
    // contrast, never VS Code's button colour.
    const palette = THEME.brand && THEME.brand[dark ? "dark" : "light"];
    const brandAccent = palette && isColor(palette.accent) ? palette.accent.trim() : null;
    const tokenLayer = buildTokenOverrides(colors, highContrast, fallback);
    const hcTones = highContrast ? hcFallbackTones(colors, dark) : null;
    // Report, but never silently claim a contrast-verified result: a sparse or
    // custom high-contrast theme that omitted probe ids used semantic fallbacks.
    lastTokenDiagnostics = {
      highContrast: highContrast,
      hcFallbackTokens: highContrast ? tokenLayer.fallbackTokens : [],
      suppressedExtraTokens: highContrast ? tokenLayer.suppressedExtraTokens : [],
    };
    revision += 1;
    return {
      schemaVersion: THEME.schemaVersion || "1.0",
      source: THEME.source || "vscode",
      revision: revision,
      themeKind: themeKind,
      version: 1,
      dark: dark,
      highContrast: highContrast,
      scheme: themeKind,
      colors: {
        canvas: canvas,
        foreground: pick(colors, ["foreground", "editor.foreground"], fallback.foreground),
        secondary: pick(colors, ["descriptionForeground", "foreground"], fallback.secondary),
        border: pick(colors, highContrast ? ["contrastBorder", "contrastActiveBorder", "panel.border"] : ["panel.border", "sideBar.border", "editorGroup.border"], highContrast ? hcTones.border : fallback.border),
        accent: highContrast
          ? pick(colors, ["button.background", "activityBarBadge.background", "focusBorder"], hcTones.accent)
          : (brandAccent ?? pick(colors, ["button.background", "activityBarBadge.background", "focusBorder"], fallback.foreground)),
      },
      fonts: followFontSize === false ? null : {
        // UI font: measured from the rendered workbench (message text, sessions,
        // composer, menus). Editor font: the editor.* settings (code blocks and
        // tool output). They are deliberately different sources.
        uiFamily: normalizeFont(uiFamily),
        uiSize: clampPx(uiSize, 10, 22, 14),
        editorFamily: normalizeFont(editorFont.family),
        editorSize: clampPx(editorFont.sizePx, 10, 16, 11),
        editorWeight: normalizeWeight(editorFont.weight),
        editorLineHeight: Number(editorFont.lineHeight) || 0,
      },
      tokens: tokenLayer.overrides,
    };
  }

  /** Post into the DSH frame with an explicit target origin. */
  function postToFrame(message) {
    if (!frameOrigin) return false;
    try {
      frame.contentWindow.postMessage(message, frameOrigin);
      return true;
    } catch (error) {
      vscode.postMessage({ type: "${MESSAGE.FRAME_ERROR}", message: "theme relay failed: " + String(error) });
      return false;
    }
  }

  function reportMetrics() {
    const colors = readColors();
    const style = getComputedStyle(document.body);
    vscode.postMessage({
      type: "${MESSAGE.METRICS}",
      colors: colors,
      fontFamily: style.getPropertyValue("--vscode-font-family").trim(),
      fontSizePx: Number.parseFloat(style.getPropertyValue("--vscode-font-size")) || null,
    });
  }

  /**
   * Build and deliver one payload. Idempotent: the companion replaces its own
   * override layer, so repeated pushes cannot pile up partial palettes.
   */
  function applyTheme(reason) {
    if (!themeSyncEnabled) return null;
    if (!frameOrigin) return null;
    const payload = buildPayload();
    const sent = postToFrame({
      type: "skill-studio/theme",
      nonce: THEME.nonce || "",
      // A declaration, not a trust source: the companion accepts it only when it
      // equals the browser-maintained ancestor origin of the DSH frame.
      parentOrigin: location.origin,
      // The fields are also present at the top level for readability; the
      // companion reads the payload object.
      payload: payload,
      schemaVersion: payload.schemaVersion,
      revision: payload.revision,
    });
    lastApplied = {
      reason: reason || "auto",
      dark: payload.dark,
      themeKind: payload.themeKind,
      tokens: Object.keys(payload.tokens).length,
      textPx: payload.fonts ? payload.fonts.uiSize : null,
      codePx: payload.fonts ? payload.fonts.editorSize : null,
      revision: payload.revision,
      sent: sent,
      highContrast: lastTokenDiagnostics ? lastTokenDiagnostics.highContrast : false,
      hcFallbackTokens: lastTokenDiagnostics ? lastTokenDiagnostics.hcFallbackTokens : [],
      suppressedExtraTokens: lastTokenDiagnostics ? lastTokenDiagnostics.suppressedExtraTokens : [],
    };
    vscode.postMessage({ type: "${MESSAGE.THEME_APPLIED}", state: lastApplied });
    return lastApplied;
  }

  /**
   * Retract the palette this shell applied.
   *
   * Disabling theme sync (or a compatibility failure) must remove the override
   * layer the companion installed, otherwise VS Code's last colours stay behind
   * until the instance restarts. The clear message travels through the same
   * frame-origin/nonce relay as an apply message, and the repaint observer is
   * stopped so no later mutation can re-apply a palette.
   */
  function clearTheme(reason) {
    themeSyncEnabled = false;
    stopRepaintObserver();
    const sent = postToFrame({
      type: THEME_CLEAR,
      nonce: THEME.nonce || "",
      // Same browser-anchored declaration as the apply message.
      parentOrigin: location.origin,
    });
    lastApplied = { reason: reason || "disabled", cleared: true, revision: revision, tokens: 0, sent: sent };
    vscode.postMessage({ type: "${MESSAGE.THEME_APPLIED}", state: lastApplied });
    return lastApplied;
  }

  // ------------------------------------------------------------- wiring

  frame.addEventListener("load", () => {
    if (!frame.src || frame.src === "about:blank") return;
    hideOverlay();
    vscode.postMessage({ type: "${MESSAGE.FRAME_LOADED}" });
    reportMetrics();
    // Apply now, then again after the DSH client has mounted: the companion
    // accepts a repeated push and replaces its own layer.
    applyTheme("frame-load");
    setTimeout(function () { applyTheme("frame-load-1200"); }, 1200);
    setTimeout(function () { applyTheme("frame-load-3500"); }, 3500);
    setTimeout(function () { applyTheme("frame-load-7000"); }, 7000);
  });

  // A theme or font change repaints this document, which re-resolves every
  // --vscode-* value; observing the mutation is what turns that into a live push.
  // The observer is stopped while theme sync is disabled so a later repaint cannot
  // re-apply a palette the host asked to retract.
  let repaintObserver = null;
  let queuedRepaint = null;
  function startRepaintObserver() {
    if (repaintObserver !== null || typeof MutationObserver !== "function") return;
    repaintObserver = new MutationObserver(function () {
      if (queuedRepaint !== null) return;
      queuedRepaint = setTimeout(function () {
        queuedRepaint = null;
        applyTheme("repaint");
      }, 120);
    });
    repaintObserver.observe(document.documentElement, {
      attributes: true, attributeFilter: ["class", "style", "data-vscode-theme-kind"],
    });
    repaintObserver.observe(document.body, { attributes: true, attributeFilter: ["class", "style"] });
  }
  function stopRepaintObserver() {
    if (queuedRepaint !== null) {
      clearTimeout(queuedRepaint);
      queuedRepaint = null;
    }
    if (repaintObserver !== null) {
      repaintObserver.disconnect();
      repaintObserver = null;
    }
  }
  if (themeSyncEnabled) startRepaintObserver();
  // Also catch scheme and high-contrast flips, neither of which repaints a class.
  if (typeof matchMedia === "function") {
    const dark = matchMedia("(prefers-color-scheme: dark)");
    if (dark.addEventListener) dark.addEventListener("change", function () { applyTheme("color-scheme"); });
    const forced = matchMedia("(forced-colors: active)");
    if (forced.addEventListener) forced.addEventListener("change", function () { applyTheme("forced-colors"); });
  }

  function retry() {
    showOverlay("正在重新连接…", "重新连接这个窗口的 DSH 实例。", null, false);
    vscode.postMessage({ type: "${MESSAGE.RETRY}" });
  }

  overlayRetry.addEventListener("click", retry);

  window.addEventListener("message", function (event) {
    const message = event.data;
    if (!message || typeof message.type !== "string") return;

    // ---- Host -> shell: live theme inputs (mostly the editor font settings).
    if (message.type === "${MESSAGE.THEME}") {
      if (message.enabled === false) {
        // The host withdrew theme sync (setting disabled, compatibility failure or
        // a missing companion). Retract the palette it applied, and stop observing
        // repaints so nothing re-applies it. A later enabled:true re-applies a
        // fresh payload.
        clearTheme(message.reason || "host-disabled");
        return;
      }
      themeSyncEnabled = true;
      if (typeof message.editorFontFamily === "string") editorFont.family = message.editorFontFamily;
      if (Number.isFinite(message.editorFontSizePx)) editorFont.sizePx = message.editorFontSizePx;
      if (typeof message.editorFontWeight === "string") editorFont.weight = message.editorFontWeight;
      if (Number.isFinite(message.editorLineHeight)) editorFont.lineHeight = message.editorLineHeight;
      if (message.extraTokens && typeof message.extraTokens === "object") extraTokens = message.extraTokens;
      if (typeof message.followFontSize === "boolean") followFontSize = message.followFontSize;
      startRepaintObserver();
      applyTheme("host-request");
      return;
    }
    if (message.type === "${MESSAGE.STATE}") {
      if (message.status === "connecting") {
        // Connection states live only here, inside the content area.
        showOverlay(message.label || "正在连接本机 DSH…", message.detail || "", null, false);
      } else if (message.status === "connected") {
        if (message.url && message.url !== currentUrl) load(message.url);
        else if (frame.src && frame.src !== "about:blank") hideOverlay();
      } else if (message.status === "error") {
        showOverlay(message.label || "无法连接本机 DSH", message.detail || "", message.error || "", true);
      }
      return;
    }

    // ---- DSH frame -> shell. Accept only the frame itself: both the origin and
    // the source window must match, so a nested frame, a DSH plugin or a stray
    // page-level postMessage cannot drive the relay.
    if (frameOrigin === null || event.origin !== frameOrigin) return;
    if (frame.contentWindow === null || event.source !== frame.contentWindow) return;
    if (message.type === "skill-studio/theme-state") {
      // The companion and the host use different envelope types for the same
      // state. Build the host message by spreading the companion payload FIRST and
      // stamping the host protocol type last: "{ type, ...message }" would let the
      // companion's "skill-studio/theme-state" overwrite the host "theme-state",
      // so the host fell through to its unknown-message branch and every
      // themeState/themeDropped/themeRefused/themeFrameError diagnostic was dead.
      vscode.postMessage({ ...message, type: "${MESSAGE.THEME_STATE}" });
      return;
    }
    if (message.type === "skill-studio/theme-bridge-ready") {
      vscode.postMessage({ type: "${MESSAGE.THEME_BRIDGE_READY}", version: message.version || null });
      return;
    }
  });

  window.addEventListener("error", function (event) {
    vscode.postMessage({ type: "${MESSAGE.FRAME_ERROR}", message: String(event.message || "Webview 脚本错误") });
  });

  vscode.postMessage({ type: "${MESSAGE.SHELL_READY}", version: ${scriptLiteral(String(version))} });
</script>
</body>
</html>`;
}

module.exports = { MESSAGE, renderShell, scriptLiteral };
