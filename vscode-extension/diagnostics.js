const PHASES = Object.freeze({
  NOT_ACTIVATED: "extension-not-activated",
  ACTIVATED: "extension-activated",
  PROVIDER_REGISTERED: "provider-registered",
  VIEW_RESOLVED: "view-resolved",
  HTML_ASSIGNED: "html-assigned",
  RENDERED: "rendered",
  ERROR: "error",
});

function createDiagnosticsState() {
  return {
    extensionActivated: false,
    providerRegistered: false,
    viewResolved: false,
    htmlAssigned: false,
    rendered: false,
    lastError: null,
    updatedAt: null,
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

function renderErrorHtml(message) {
  const safeMessage = escapeHtml(message);
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>SKILL Studio — Initialization Error</title>
  <style>
    body { padding: 18px; color: var(--vscode-foreground); font-family: var(--vscode-font-family); }
    h2 { color: var(--vscode-errorForeground); font-size: 15px; }
    pre { white-space: pre-wrap; overflow-wrap: anywhere; padding: 12px; background: var(--vscode-textBlockQuote-background); }
    p { color: var(--vscode-descriptionForeground); line-height: 1.5; }
  </style>
</head>
<body>
  <h2>SKILL Studio could not initialize this view</h2>
  <p>The extension is active, but the view failed while preparing its content.</p>
  <pre>${safeMessage}</pre>
  <p>Run “SKILL Studio: Show Diagnostics” to inspect the lifecycle, or “SKILL Studio: Retry View” to try again.</p>
</body>
</html>`;
}

module.exports = {
  PHASES,
  createDiagnosticsState,
  getPhase,
  updateDiagnostics,
  getDiagnosticsSnapshot,
  escapeHtml,
  renderErrorHtml,
};
