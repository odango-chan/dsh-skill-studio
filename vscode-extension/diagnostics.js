const PHASES = Object.freeze({
  NOT_ACTIVATED: "extension-not-activated",
  ACTIVATED: "extension-activated",
  PROVIDER_REGISTERED: "provider-registered",
  VIEW_RESOLVED: "view-resolved",
  HTML_ASSIGNED: "html-assigned",
  RENDERED: "rendered",
  ERROR: "error",
});

/**
 * A browser-only extension whose manifest declares `extensionKind: ["ui"]` is
 * assigned to the local *Node* extension host by VS Code Desktop. That host has
 * no `main` entry to load, so `activate()` "succeeds" without executing any of
 * our code: no output channel, no commands, no view provider, and the view spins
 * forever. The manifest therefore ships both a Node `main` and a Web `browser`
 * entry, and this helper records which host is actually running.
 */
function computeHostKind({ uiKind, hasNodeRuntime }) {
  if (uiKind === "web") return "web-worker";
  return hasNodeRuntime ? "desktop-node" : "desktop-web-worker";
}

function createDiagnosticsState() {
  return {
    extensionActivated: false,
    providerRegistered: false,
    viewResolved: false,
    htmlAssigned: false,
    rendered: false,
    lastError: null,
    extensionVersion: null,
    entryKind: null,
    hostKind: null,
    vscodeVersion: null,
    updatedAt: null,
    // DSH Chat lifecycle, kept separate from the welcome view lifecycle so one
    // failing does not mask the other.
    dshChatViewResolved: false,
    dshChatRendered: false,
    dshChatFrameLoaded: false,
    dshChatConnected: false,
    dshChatUpstream: null,
    dshChatSource: null,
    dshChatAdapterPort: null,
    dshChatConnectMs: null,
    dshChatLastError: null,
  };
}

function getPhase(state) {
  if (state.lastError) return PHASES.ERROR;
  if (state.rendered) return PHASES.RENDERED;
  if (state.htmlAssigned) return PHASES.HTML_ASSIGNED;
  if (state.viewResolved) return PHASES.VIEW_RESOLVED;
  if (state.providerRegistered) return PHASES.PROVIDER_REGISTERED;
  if (state.extensionActivated) return PHASES.ACTIVATED;
  return PHASES.NOT_ACTIVATED;
}

function updateDiagnostics(state, patch) {
  Object.assign(state, patch, { updatedAt: new Date().toISOString() });
  return getDiagnosticsSnapshot(state);
}

function getDiagnosticsSnapshot(state) {
  return {
    ...state,
    phase: getPhase(state),
  };
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[character]);
}

/**
 * Bytes of CSPRNG output behind one nonce.
 *
 * 32 bytes (256 bits) hex-encoded gives a 64-character nonce, inside the
 * `^[A-Za-z0-9_-]{16,128}$` shape the companion host validates. The nonce
 * authenticates the embedding shell's frame messages, so it MUST be
 * unpredictable: the legacy `Math.random` generator is not a CSPRNG and any
 * value derived from it would be forgeable by another page.
 */
const NONCE_BYTES = 32;

/**
 * Generate one per-instance message nonce.
 *
 * Uses the platform CSPRNG through Web Crypto (`globalThis.crypto.
 * getRandomValues`), which exists both in the Node extension host and in the
 * Web Worker host — importing `node:crypto` would break the Web build, and this
 * extension ships both. If no secure source exists the function throws instead
 * of degrading to a predictable generator (fail closed).
 *
 * @returns {string} lowercase hex, `NONCE_BYTES * 2` characters
 */
function createNonce() {
  const webCrypto = globalThis.crypto;
  if (!webCrypto || typeof webCrypto.getRandomValues !== "function") {
    throw new Error("createNonce() requires a cryptographically secure random source (globalThis.crypto.getRandomValues).");
  }
  const bytes = new Uint8Array(NONCE_BYTES);
  webCrypto.getRandomValues(bytes);
  let nonce = "";
  for (const byte of bytes) nonce += byte.toString(16).padStart(2, "0");
  return nonce;
}

function renderErrorHtml(message, nonce = createNonce()) {
  const safeMessage = escapeHtml(message);
  const csp = ["default-src 'none'", "style-src 'unsafe-inline'", `script-src 'nonce-${nonce}'`].join("; ");
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta http-equiv="Content-Security-Policy" content="${csp}">
  <title>SKILL Studio — Initialization Error</title>
  <style>
    body { padding: 18px; color: var(--vscode-foreground); font-family: var(--vscode-font-family); }
    h2 { color: var(--vscode-errorForeground); font-size: 15px; }
    pre { white-space: pre-wrap; overflow-wrap: anywhere; padding: 12px; background: var(--vscode-textBlockQuote-background); }
    p { color: var(--vscode-descriptionForeground); line-height: 1.5; }
    button {
      margin-top: 8px; padding: 4px 12px; color: var(--vscode-button-foreground);
      background: var(--vscode-button-background); border: none; border-radius: 3px; cursor: pointer;
    }
    button:hover { background: var(--vscode-button-hoverBackground); }
  </style>
</head>
<body>
  <h2>SKILL Studio could not initialize this view</h2>
  <p>The extension is active, but the view failed while preparing its content.</p>
  <pre>${safeMessage}</pre>
  <button id="retry" type="button">Retry View</button>
  <p>Or run “SKILL Studio: Show Diagnostics” to inspect the lifecycle and “SKILL Studio: Retry View” from the Command Palette.</p>
  <script nonce="${nonce}">
    const vscode = acquireVsCodeApi();
    document.getElementById("retry").addEventListener("click", () => {
      vscode.postMessage({ type: "retry" });
    });
  </script>
</body>
</html>`;
}

module.exports = {
  PHASES,
  computeHostKind,
  createDiagnosticsState,
  createNonce,
  getPhase,
  updateDiagnostics,
  getDiagnosticsSnapshot,
  escapeHtml,
  renderErrorHtml,
};
