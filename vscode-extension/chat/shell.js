"use strict";

/**
 * Webview shell for DSH Chat — pure string composition, no `vscode` import.
 *
 * Keeping the shell renderer free of the extension API lets the unit tests
 * assert the frame/CSP contract in plain Node, and keeps the security-critical
 * part of the view in one small, reviewable file.
 *
 * The shell has four jobs:
 *  1. Own the thin header and the loading/error overlay around the frame.
 *  2. Frame the adapter with a CSP that allows only the loopback origin.
 *  3. **Apply the appearance.** It measures the values only a rendered Webview
 *     knows (the resolved `--vscode-*` colors, the computed UI font) and pushes
 *     them into the DSH frame with a target-checked `postMessage`.
 *  4. Report what happened, so the extension's diagnostics do not have to guess.
 *
 * ## Why the shell applies the theme (measured, not assumed)
 *
 * A Webview's host-to-page message does not reach this document's `window`: the
 * real GUI run recorded zero `message` events from `webview.postMessage`, so a
 * payload pushed by the extension host is never delivered here. The direction
 * that does work is shell → host (`vscode.postMessage`). The shell therefore
 * reads its own settings-bearing inputs at *render* time (the editor font, which
 * is a VS Code setting) and measures the rest live on every repaint.
 *
 * ## The two appearance channels
 *
 *  - **Official**: a host this extension started carries the theme-bridge
 *    companion, which applies the values through `ctx.theme.overrideTokens` — the
 *    documented third-party DSH theme extension point.
 *  - **Shipped agent**: a host the user started themselves cannot be injected
 *    into, so the adapter injects a small agent into the served document instead.
 *    It writes the same values as DSH's own token custom properties, which is a
 *    documented consumer contract, and says so rather than claiming the official
 *    path.
 *
 * Both are posted, and each ignores a message it does not understand.
 */

/** Message protocol between the Webview shell and the extension host. */
const MESSAGE = Object.freeze({
  SHELL_READY: "shell-ready",
  FRAME_LOADED: "frame-loaded",
  FRAME_ERROR: "frame-error",
  STATE: "state",
  RETRY: "retry",
  OPEN_BROWSER: "open-browser",
  DIAGNOSTICS: "diagnostics",
  /** Host -> shell: the editor font changed; re-apply with the new values. */
  THEME: "theme",
  /** Shell -> host: the live appearance it applied, for diagnostics. */
  THEME_APPLIED: "theme-applied",
  /** Frame -> shell -> host: what the bridge or agent actually applied. */
  THEME_STATE: "theme-state",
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
 * Render the shell: a thin header with connection state plus the iframe that
 * carries the real, unmodified DSH Web UI.
 *
 * The header stays thin on purpose. The DSH client owns its own layout and its
 * own container-query breakpoints, so squeezing it from outside would only fight
 * it; the iframe is simply given the full width of the view.
 *
 * @param {{
 *   nonce: string,
 *   cspSource: string,
 *   version: string,
 *   themeSyncEnabled?: boolean,
 *   agentNonce?: string,
 *   editorFontFamily?: string,
 *   editorFontSizePx?: number,
 * }} options
 */
function renderShell({
  nonce,
  cspSource,
  version,
  themeSyncEnabled = true,
  agentNonce = "",
  editorFontFamily = "",
  editorFontSizePx = 14,
}) {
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
  html, body { height: 100%; margin: 0; }
  body {
    display: flex; flex-direction: column; min-width: 0; overflow: hidden;
    color: var(--vscode-foreground);
    background: var(--vscode-editor-background);
    font-family: var(--vscode-font-family);
    font-size: var(--vscode-font-size);
  }
  header {
    display: flex; align-items: center; gap: 6px; flex: 0 0 auto;
    min-height: 26px; padding: 0 2px 0 8px; min-width: 0;
    border-bottom: 1px solid var(--vscode-panel-border);
    background: var(--vscode-sideBar-background);
  }
  .state { display: flex; align-items: center; gap: 6px; flex: 1 1 auto; min-width: 0; }
  .dot { width: 7px; height: 7px; border-radius: 50%; flex: 0 0 auto; background: var(--vscode-descriptionForeground); }
  .dot[data-state="connected"] { background: #2ea043; }
  .dot[data-state="connecting"] { background: #d29922; }
  .dot[data-state="error"] { background: #f85149; }
  .label {
    min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
    color: var(--vscode-descriptionForeground);
  }
  .actions { display: flex; align-items: center; gap: 2px; flex: 0 0 auto; }
  button {
    display: grid; place-items: center; width: 20px; height: 20px; padding: 0;
    color: var(--vscode-icon-foreground); background: transparent;
    border: none; border-radius: 4px; cursor: pointer; font-size: 12px; line-height: 1;
    font-family: inherit;
  }
  button:hover { background: var(--vscode-toolbar-hoverBackground); }
  button:focus-visible { outline: 1px solid var(--vscode-focusBorder); outline-offset: -1px; }
  main { position: relative; flex: 1 1 auto; min-height: 0; min-width: 0; }
  iframe { display: block; width: 100%; height: 100%; border: 0; }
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
  .overlay button.primary {
    width: auto; height: auto; padding: 4px 12px; font-size: 12px;
    color: var(--vscode-button-foreground); background: var(--vscode-button-background);
  }
  .overlay button.primary:hover { background: var(--vscode-button-hoverBackground); }
  .spinner {
    width: 18px; height: 18px; border-radius: 50%;
    border: 2px solid var(--vscode-descriptionForeground); border-top-color: transparent;
    animation: spin 0.9s linear infinite;
  }
  @keyframes spin { to { transform: rotate(360deg); } }
  @media (prefers-reduced-motion: reduce) { .spinner { animation-duration: 3s; } }
  /* The header must not push the frame at narrow widths: the DSH client owns the
     layout down to 300px, so the header compresses instead of wrapping. */
  @media (max-width: 340px) {
    header { padding-left: 4px; gap: 4px; }
    .label { display: none; }
  }
</style>
</head>
<body>
<header>
  <div class="state">
    <span class="dot" id="dot" data-state="connecting"></span>
    <span class="label" id="label">正在连接本机 DSH…</span>
  </div>
  <div class="actions">
    <button id="retry" type="button" title="重新连接 DSH">&#8635;</button>
    <button id="browser" type="button" title="在浏览器中打开 DSH">&#8599;</button>
    <button id="diagnostics" type="button" title="DSH Chat 诊断">?</button>
  </div>
</header>
<main>
  <iframe id="frame" title="DeepSeek Harness" sandbox="allow-scripts allow-same-origin allow-forms allow-downloads allow-popups allow-popups-to-escape-sandbox allow-modals"></iframe>
  <div class="overlay" id="overlay" data-visible="true">
    <div class="spinner" id="spinner"></div>
    <strong id="overlay-title">正在连接本机 DSH…</strong>
    <p id="overlay-detail">查找本机 DSH Web 服务并注入会话凭据。</p>
    <pre id="overlay-error" hidden></pre>
    <button class="primary" id="overlay-retry" type="button" hidden>重新连接</button>
  </div>
</main>
<script nonce="${nonce}">
  const vscode = acquireVsCodeApi();
  const themeSyncEnabled = ${scriptLiteral(themeSyncEnabled === true)};
  // Injected at render time. The nonce authenticates this shell to the theme
  // bridge/agent; the editor font is a VS Code setting only the extension host can
  // read. The UI font and size are measured from this document instead.
  const agentNonce = ${scriptLiteral(String(agentNonce ?? ""))};
  const editorFont = {
    family: ${scriptLiteral(String(editorFontFamily ?? ""))},
    sizePx: ${scriptLiteral(Number(editorFontSizePx) || 14)},
  };
  const frame = document.getElementById("frame");
  const dot = document.getElementById("dot");
  const label = document.getElementById("label");
  const overlay = document.getElementById("overlay");
  const spinner = document.getElementById("spinner");
  const overlayTitle = document.getElementById("overlay-title");
  const overlayDetail = document.getElementById("overlay-detail");
  const overlayError = document.getElementById("overlay-error");
  const overlayRetry = document.getElementById("overlay-retry");
  let currentUrl = null;
  let frameOrigin = null;
  let lastApplied = null;

  function setState(state, text) {
    dot.dataset.state = state;
    label.textContent = text;
    label.title = text;
  }

  function showOverlay(title, detail, error, retryable) {
    overlay.dataset.visible = "true";
    overlayTitle.textContent = title;
    overlayDetail.textContent = detail || "";
    overlayError.hidden = !error;
    overlayError.textContent = error || "";
    overlayRetry.hidden = retryable !== true;
    spinner.hidden = retryable === true;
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

  /** Whether the active VS Code theme paints a dark canvas. */
  function isDarkScheme() {
    const rgb = parseColor(colorOf("editor.background", ""));
    if (rgb) return (0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]) < 128;
    return document.body.classList.contains("vscode-dark") || document.body.classList.contains("vscode-high-contrast");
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

  /**
   * Build the appearance payload.
   *
   * Every token is a light/dark pair because DSH's official theme service rejects a
   * bare string: one value would go illegible when the user flips the scheme.
   */
  function buildPayload() {
    const dark = isDarkScheme();
    const canvas = colorOf("editor.background", dark ? "#1f1f1f" : "#ffffff");
    const foreground = colorOf("foreground", dark ? "#cccccc" : "#1f1f1f");
    const description = colorOf("descriptionForeground", dark ? "#9d9d9d" : "#616161");
    const border = colorOf("panel.border", dark ? "#3c3c3c" : "#d4d4d4");
    const accent = colorOf("button.background", dark ? "#2fb39c" : "#0c8e7b");
    function pair(value) { return { light: value, dark: value }; }
    const uiStyle = getComputedStyle(document.body);
    const uiSize = Number.parseFloat(uiStyle.getPropertyValue("--vscode-font-size"));
    const uiFamily = uiStyle.getPropertyValue("--vscode-font-family").trim();
    return {
      version: 1,
      dark: dark,
      scheme: dark ? "dark" : "light",
      fontSizes: {
        // UI size drives DSH body text; the editor size drives code. VS Code has no
        // workbench font-size setting, so the first is measured and the second is a
        // setting the host embedded.
        text: clampPx(uiSize, 10, 22, 14),
        code: clampPx(editorFont.sizePx, 10, 16, 11),
      },
      fontFamilies: {
        text: normalizeFont(uiFamily),
        code: normalizeFont(editorFont.family),
      },
      tokens: {
        "--dsw-alias-bg-base": pair(canvas),
        "--dsw-alias-bg-layer-1": pair(colorOf("sideBar.background", canvas)),
        "--dsw-alias-bg-layer-2": pair(colorOf("editorWidget.background", canvas)),
        "--dsw-alias-bg-layer-3": pair(colorOf("editorHoverWidget.background", canvas)),
        "--dsw-alias-bg-overlay": pair(colorOf("notifications.background", canvas)),
        "--dsw-alias-bg-skeleton": pair(colorOf("editorWidget.background", canvas)),
        "--dsw-alias-border-l1": pair(border),
        "--dsw-alias-border-l2": pair(colorOf("sideBar.border", border)),
        "--dsw-alias-border-l3": pair(colorOf("editorGroup.border", border)),
        "--dsw-alias-border-l4": pair(colorOf("editorWidget.border", border)),
        "--dsw-alias-border-selected": pair(colorOf("focusBorder", accent)),
        "--dsw-alias-brand-primary": pair(accent),
        "--dsw-alias-button-primary-fill": pair(accent),
        "--dsw-alias-button-primary-hover": pair(colorOf("button.hoverBackground", accent)),
        "--dsw-alias-button-primary-dimmed": pair(colorOf("button.secondaryBackground", canvas)),
        "--dsw-alias-label-primary": pair(foreground),
        "--dsw-alias-label-secondary": pair(description),
        "--dsw-alias-label-tertiary": pair(colorOf("disabledForeground", description)),
        "--dsw-alias-label-dimmed": pair(colorOf("disabledForeground", description)),
        "--dsw-alias-label-on-color": pair(colorOf("button.foreground", dark ? "#1f1f1f" : "#ffffff")),
        "--dsw-alias-label-primary-inverted": pair(canvas),
        "--dsw-alias-link": pair(colorOf("textLink.foreground", accent)),
        "--dsw-alias-state-error-primary": pair(colorOf("errorForeground", "#c65d5d")),
        "--dsw-alias-state-success-primary": pair(colorOf("gitDecoration.addedResourceForeground", "#16846f")),
        "--dsw-alias-state-warn-primary": pair(colorOf("editorWarning.foreground", "#ad6517")),
        "--dsw-alias-state-business-primary": pair(colorOf("editorInfo.foreground", "#317dc0")),
        "--dsw-alias-state-idle-primary": pair(colorOf("disabledForeground", description)),
        "--dsw-alias-interactive-bg-hover": pair(colorOf("list.hoverBackground", canvas)),
        "--dsw-alias-interactive-bg-active": pair(colorOf("list.activeSelectionBackground", canvas)),
        "--dsw-alias-markdown-code-block": pair(colorOf("textCodeBlock.background", canvas)),
        "--dsw-alias-markdown-inline-code": pair(colorOf("textPreformat.foreground", foreground)),
        "--dsw-alias-tooltip-bg": pair(colorOf("editorHoverWidget.background", canvas)),
        "--dsw-alias-tooltip-label": pair(colorOf("editorHoverWidget.foreground", foreground)),
        "--dsw-alias-scrollbar-thumb-l1": pair(colorOf("scrollbarSlider.background", border)),
        "--dsw-specific-sidebar-fill": pair(colorOf("sideBar.background", canvas)),
        "--dsw-specific-input-major": pair(colorOf("input.background", canvas)),
        "--dsw-specific-bubble": pair(colorOf("list.inactiveSelectionBackground", canvas)),
        "--dsw-specific-menu": pair(colorOf("menu.background", canvas)),
        "--dsw-menu-surface-fill": pair(colorOf("menu.background", canvas)),
      },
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

  /**
   * Apply the current appearance on both channels and record the result.
   *
   * Idempotent: each channel replaces its own override layer, so repeated calls on
   * a repaint cannot pile up partial palettes.
   */
  function applyTheme(reason) {
    if (!themeSyncEnabled) return null;
    if (!frameOrigin) return null;
    const payload = buildPayload();
    // ONE message, in a shape both receivers can read. Two separate messages would
    // both reach the same frame, and whichever arrived last would win: the agent
    // shape has no top-level tokens, so the bridge processed it afterwards and
    // applied an empty map. Sending a single message that carries the fields at the
    // top level *and* nested under the payload key fixes that without either
    // receiver having to know about the other.
    const sent = postToFrame({
      type: "skill-studio/theme",
      nonce: agentNonce,
      parentOrigin: location.origin,
      dark: payload.dark,
      scheme: payload.scheme,
      fontSizes: payload.fontSizes,
      fontFamilies: payload.fontFamilies,
      tokens: payload.tokens,
      payload: payload,
    });
    lastApplied = {
      reason: reason || "auto",
      dark: payload.dark,
      scheme: payload.scheme,
      tokens: Object.keys(payload.tokens).length,
      textPx: payload.fontSizes.text,
      codePx: payload.fontSizes.code,
      sent: sent,
    };
    vscode.postMessage({ type: "${MESSAGE.THEME_APPLIED}", state: lastApplied });
    return lastApplied;
  }

  // ------------------------------------------------------------- wiring

  frame.addEventListener("load", () => {
    if (!frame.src || frame.src === "about:blank") return;
    overlay.dataset.visible = "false";
    setState("connected", "DSH 已连接");
    vscode.postMessage({ type: "${MESSAGE.FRAME_LOADED}" });
    // Apply now, then again after the DSH client has mounted: both channels accept
    // a repeated push, and the later passes are what catch a late mount.
    applyTheme("frame-load");
    setTimeout(function () { applyTheme("frame-load-1200"); }, 1200);
    setTimeout(function () { applyTheme("frame-load-3500"); }, 3500);
    setTimeout(function () { applyTheme("frame-load-7000"); }, 7000);
  });

  // A theme or font change repaints this document, which re-resolves every
  // --vscode-* value; observing the mutation is what turns that into a live push.
  if (typeof MutationObserver === "function") {
    let queued = null;
    const observer = new MutationObserver(function () {
      if (queued !== null) return;
      queued = setTimeout(function () {
        queued = null;
        applyTheme("repaint");
      }, 120);
    });
    observer.observe(document.documentElement, {
      attributes: true, attributeFilter: ["class", "style", "data-vscode-theme-kind"],
    });
    observer.observe(document.body, { attributes: true, attributeFilter: ["class", "style"] });
  }
  // Also catch scheme and high-contrast flips, neither of which repaints a class.
  if (typeof matchMedia === "function") {
    const dark = matchMedia("(prefers-color-scheme: dark)");
    if (dark.addEventListener) dark.addEventListener("change", function () { applyTheme("color-scheme"); });
    const forced = matchMedia("(forced-colors: active)");
    if (forced.addEventListener) forced.addEventListener("change", function () { applyTheme("forced-colors"); });
  }

  function retry() {
    setState("connecting", "正在重新连接…");
    showOverlay("正在重新连接…", "重新查找或启动本机 DSH Web 服务。", null, false);
    vscode.postMessage({ type: "${MESSAGE.RETRY}" });
  }

  document.getElementById("retry").addEventListener("click", retry);
  overlayRetry.addEventListener("click", retry);
  document.getElementById("browser").addEventListener("click", function () {
    vscode.postMessage({ type: "${MESSAGE.OPEN_BROWSER}" });
  });
  document.getElementById("diagnostics").addEventListener("click", function () {
    vscode.postMessage({ type: "${MESSAGE.DIAGNOSTICS}" });
  });

  window.addEventListener("message", function (event) {
    const message = event.data;
    if (!message || typeof message.type !== "string") return;

    // ---- Host -> shell. Only the THEME request is meaningful: it carries a new
    // editor font after the setting changed. (A payload pushed from the host does
    // not reach this window, which is why the shell measures instead.)
    if (message.type === "${MESSAGE.THEME}") {
      if (message.enabled === false) return;
      if (typeof message.editorFontFamily === "string") editorFont.family = message.editorFontFamily;
      if (Number.isFinite(message.editorFontSizePx)) editorFont.sizePx = message.editorFontSizePx;
      applyTheme("host-request");
      return;
    }
    if (message.type === "${MESSAGE.STATE}") {
      if (message.status === "connecting") {
        setState("connecting", message.label || "正在连接本机 DSH…");
        showOverlay(message.label || "正在连接本机 DSH…", message.detail || "", null, false);
      } else if (message.status === "connected") {
        setState("connected", message.label || "DSH 已连接");
        if (message.url && message.url !== currentUrl) load(message.url);
        // Say which appearance channel is in use instead of implying the official
        // one; a reused host cannot be injected with the bridge.
        if (message.themeSync && message.themeSync.enabled === false) {
          label.title = "DSH 主题跟随已关闭";
        } else if (message.themeSync) {
          const channel = message.themeSync.bridgeLoaded ? "官方主题服务" : "内置主题桥接";
          label.title = (message.label || "DSH 已连接") + " · 主题通道：" + channel;
        }
      } else if (message.status === "error") {
        setState("error", message.label || "DSH 未连接");
        showOverlay(message.label || "无法连接本机 DSH", message.detail || "", message.error || "", true);
      }
      return;
    }

    // ---- DSH frame -> shell. Accept only the frame itself: both the origin and
    // the source window must match, so a nested frame, a DSH plugin or a stray
    // page-level postMessage cannot drive this header or the theme relay.
    if (frameOrigin === null || event.origin !== frameOrigin) return;
    if (frame.contentWindow === null || event.source !== frame.contentWindow) return;
    if (message.type === "${MESSAGE.THEME_STATE}") {
      vscode.postMessage({ type: "${MESSAGE.THEME_STATE}", ...message });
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
