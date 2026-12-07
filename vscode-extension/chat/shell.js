"use strict";

/**
 * Webview shell for DSH Chat — pure string composition, no `vscode` import.
 *
 * Keeping the shell renderer free of the extension API lets the unit tests
 * assert the frame/CSP contract in plain Node, and keeps the security-critical
 * part of the view in one tiny, reviewable file.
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
});

/** JSON-encode a value for safe interpolation inside a <script> block. */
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
 * @param {{ nonce: string, cspSource: string, version: string }} options
 */
function renderShell({ nonce, cspSource, version }) {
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
    font-size: 12px;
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
</style>
</head>
<body>
<header>
  <div class="state">
    <span class="dot" id="dot" data-state="connecting"></span>
    <span class="label" id="label">正在连接本机 DSH…</span>
  </div>
  <div class="actions">
    <button id="retry" type="button" title="重新连接 DSH">⟳</button>
    <button id="browser" type="button" title="在浏览器中打开 DSH">↗</button>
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
    overlay.dataset.visible = "true";
    spinner.hidden = false;
    overlayError.hidden = true;
    overlayRetry.hidden = true;
    overlayTitle.textContent = "正在载入 DSH Chat…";
    overlayDetail.textContent = "DSH Web UI 正在本机运行。";
    frame.src = url;
  }

  frame.addEventListener("load", () => {
    if (!frame.src || frame.src === "about:blank") return;
    overlay.dataset.visible = "false";
    setState("connected", "DSH 已连接");
    vscode.postMessage({ type: "${MESSAGE.FRAME_LOADED}" });
  });

  function retry() {
    setState("connecting", "正在重新连接…");
    showOverlay("正在重新连接…", "重新查找本机 DSH Web 服务。", null, false);
    vscode.postMessage({ type: "${MESSAGE.RETRY}" });
  }

  document.getElementById("retry").addEventListener("click", retry);
  overlayRetry.addEventListener("click", retry);
  document.getElementById("browser").addEventListener("click", () => {
    vscode.postMessage({ type: "${MESSAGE.OPEN_BROWSER}" });
  });
  document.getElementById("diagnostics").addEventListener("click", () => {
    vscode.postMessage({ type: "${MESSAGE.DIAGNOSTICS}" });
  });

  window.addEventListener("message", (event) => {
    const message = event.data;
    if (!message || typeof message.type !== "string") return;
    if (message.type !== "${MESSAGE.STATE}") return;
    if (message.status === "connecting") {
      setState("connecting", message.label || "正在连接本机 DSH…");
      showOverlay(message.label || "正在连接本机 DSH…", message.detail || "", null, false);
    } else if (message.status === "connected") {
      setState("connected", message.label || "DSH 已连接");
      if (message.url && message.url !== currentUrl) load(message.url);
    } else if (message.status === "error") {
      setState("error", message.label || "DSH 未连接");
      showOverlay(message.label || "无法连接本机 DSH", message.detail || "", message.error || "", true);
    }
  });

  window.addEventListener("error", (event) => {
    vscode.postMessage({ type: "${MESSAGE.FRAME_ERROR}", message: String(event.message || "Webview 脚本错误") });
  });

  vscode.postMessage({ type: "${MESSAGE.SHELL_READY}", version: ${scriptLiteral(String(version))} });
</script>
</body>
</html>`;
}

module.exports = { MESSAGE, renderShell, scriptLiteral };
