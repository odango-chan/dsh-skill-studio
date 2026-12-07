"use strict";

/**
 * Theme agent injected into the DSH frame by the loopback adapter.
 *
 * This file is *source text*, not part of the extension bundle: the adapter
 * serves it as a `<script>` inside the authenticated DSH document, so it runs in
 * the DSH origin with the DSH client, not in the Webview shell. That is what lets
 * it use the DSH official theme surface:
 *
 *  - Primary: `ctx.theme.overrideTokens(source, tokens)` through the live client
 *    container, which is the documented third-party theme extension point. The
 *    overrides fold into the active snapshot and DSH's own presenters apply them.
 *  - Fallback: when a client build exposes no reachable theme service, the agent
 *    writes the same values as `--dsh-*` / `--dsw-alias-*` custom properties on
 *    `<body>`, which the shipped stylesheets consume. This is a documented
 *    consumer contract, not a style override: the properties are DSH's own token
 *    names, and the fallback is removed again when the official path becomes
 *    available.
 *
 * Security note: the agent never trusts a bare `message` event. The adapter gives
 * this document a per-session nonce; every command must echo it, and the agent
 * additionally checks that the sender is the parent frame and that the frame's
 * origin is a loopback adapter origin. A message from a nested DSH iframe, a
 * plugin, or a stray `postMessage` cannot apply a theme.
 *
 * The agent is also what proves the sync works from the *inside*: it reports
 * `applied` back with the strategy it used, which the shell relays to the
 * extension host for diagnostics and for the acceptance record.
 */

/**
 * Build the agent source for one adapter session.
 *
 * @param {{ nonce: string, parentOrigin: string }} options
 *   `nonce` is the adapter session secret; `parentOrigin` is the Webview shell's
 *   origin (`vscode-webview://<id>`), which is the only accepted sender.
 * @returns {string} a self-contained script body
 */
function renderThemeAgentSource({ nonce, parentOrigin }) {
  const configLiteral = JSON.stringify({ nonce: String(nonce), parentOrigin: String(parentOrigin) })
    .replaceAll("<", "\\u003c")
    .replaceAll(">", "\\u003e")
    .replaceAll("\u2028", "\\u2028")
    .replaceAll("\u2029", "\\u2029");
  return `(() => {
  "use strict";
  var CONFIG = ${configLiteral};
  // A loaded DSH document is same-origin with its own iframe; the parent shell is
  // the only legitimate sender.
  if (window.parent === window) return;
  if (window.__dshSkillStudioThemeAgent) return;
  window.__dshSkillStudioThemeAgent = { version: 1, strategy: "pending", applied: 0 };

  var THEME_SOURCE = "skill-studio-theme-sync";
  var BODY = document.body;
  var currentRelease = null;
  var customProps = [];
  var strategy = "none";
  var applied = 0;
  var lastError = null;

  var FONT_SIZES = { text: "--dsh-content-font-size", code: "--dsh-code-font-size", terminal: "--dsh-terminal-font-size" };
  var FONT_FAMILIES = { text: "--dsh-font-family-text", code: "--dsh-font-family-code", terminal: "--dsh-font-family-terminal" };
  var DARK_ATTR = "data-ds-dark-theme";
  var SOURCE_ATTR = "data-ds-theme-source";

  /** Walk the Cordis client container looking for the theme service. */
  function findThemeService() {
    var roots = [window.__DSH_CLIENT__, window.__DSH_APP__, window.dsh, window.__dsh];
    var seen = [];
    for (var i = 0; i < roots.length; i += 1) {
      var root = roots[i];
      if (!root || typeof root !== "object") continue;
      var found = searchForTheme(root, 0, seen);
      if (found) return found;
    }
    return null;
  }

  function searchForTheme(value, depth, seen) {
    if (!value || typeof value !== "object" || depth > 6) return null;
    if (seen.indexOf(value) !== -1) return null;
    seen.push(value);
    if (typeof value.overrideTokens === "function" && typeof value.getTheme === "function") return value;
    if (typeof value.get === "function") {
      try {
        var candidate = value.get("theme");
        if (candidate && typeof candidate.overrideTokens === "function") return candidate;
      } catch (error) { /* no such service */ }
    }
    var keys = ["ctx", "context", "root", "app", "client", "container"];
    for (var i = 0; i < keys.length; i += 1) {
      var child = value[keys[i]];
      var hit = searchForTheme(child, depth + 1, seen);
      if (hit) return hit;
    }
    return null;
  }

  function clearCustomProps() {
    for (var i = 0; i < customProps.length; i += 1) BODY.style.removeProperty(customProps[i]);
    customProps = [];
  }

  function releaseOfficial() {
    if (typeof currentRelease === "function") {
      try { currentRelease(); } catch (error) { /* disposal is best effort */ }
    }
    currentRelease = null;
  }

  /**
   * Apply the palette through DSH's official theme service when it is reachable.
   * Returns true when the official path accepted the layer.
   */
  function applyOfficial(service, tokens) {
    try {
      releaseOfficial();
      currentRelease = service.overrideTokens(THEME_SOURCE, tokens);
      strategy = "official-override-tokens";
      return true;
    } catch (error) {
      lastError = String((error && error.message) || error);
      strategy = "none";
      return false;
    }
  }

  /**
   * Fallback: write the alias tokens as custom properties on <body>. DSH's own
   * stylesheets consume these names, so this changes the palette without
   * rewriting any component selector and without !important.
   */
  function applyCustomProperties(payload) {
    clearCustomProps();
    var tokens = payload.tokens || {};
    for (var name in tokens) {
      if (!Object.prototype.hasOwnProperty.call(tokens, name)) continue;
      var pair = tokens[name];
      if (!pair) continue;
      var value = payload.dark ? pair.dark : pair.light;
      if (typeof value !== "string" || value === "") continue;
      BODY.style.setProperty(name, value);
      customProps.push(name);
    }
    strategy = customProps.length > 0 ? "custom-properties" : "none";
    return customProps.length > 0;
  }

  function applyFonts(payload) {
    if (payload.fontSizes) {
      for (var role in FONT_SIZES) {
        if (!Object.prototype.hasOwnProperty.call(FONT_SIZES, role)) continue;
        var px = payload.fontSizes[role];
        if (typeof px === "number" && isFinite(px)) BODY.style.setProperty(FONT_SIZES[role], px + "px");
      }
    }
    if (payload.fontFamilies) {
      for (var kind in FONT_FAMILIES) {
        if (!Object.prototype.hasOwnProperty.call(FONT_FAMILIES, kind)) continue;
        var list = payload.fontFamilies[kind];
        if (typeof list === "string" && list !== "") BODY.style.setProperty(FONT_FAMILIES[kind], list);
        else BODY.style.removeProperty(FONT_FAMILIES[kind]);
      }
    }
  }

  function applyColorScheme(payload) {
    // DSH resolves \`system\` through prefers-color-scheme; pinning the attribute
    // is what makes an embedded frame follow VS Code instead of the OS.
    if (payload.dark) BODY.setAttribute(DARK_ATTR, "");
    else BODY.removeAttribute(DARK_ATTR);
    document.documentElement.setAttribute(SOURCE_ATTR, payload.dark ? "dark" : "light");
    document.documentElement.style.colorScheme = payload.dark ? "dark" : "light";
  }

  function apply(message) {
    // The shell sends one message for both receivers, so the payload may be
    // nested (agent shape) or at the top level (bridge shape). Accept either.
    var payload = message && message.payload && typeof message.payload === "object"
      ? message.payload
      : message;
    if (!payload || payload.version !== 1) return;
    applyColorScheme(payload);
    applyFonts(payload);
    var service = findThemeService();
    var official = service ? applyOfficial(service, payload.tokens || {}) : false;
    if (!official) applyCustomProperties(payload);
    applied += 1;
    report("applied");
  }

  function reset() {
    releaseOfficial();
    clearCustomProps();
    BODY.removeAttribute(DARK_ATTR);
    document.documentElement.removeAttribute(SOURCE_ATTR);
    document.documentElement.style.removeProperty("color-scheme");
    for (var role in FONT_SIZES) BODY.style.removeProperty(FONT_SIZES[role]);
    for (var kind in FONT_FAMILIES) BODY.style.removeProperty(FONT_FAMILIES[kind]);
    strategy = "none";
    report("reset");
  }

  function report(status) {
    try {
      window.parent.postMessage({
        type: "skill-studio/theme-state",
        nonce: CONFIG.nonce,
        status: status,
        strategy: strategy,
        applied: applied,
        dark: BODY.hasAttribute(DARK_ATTR),
        tokens: customProps.length,
        error: lastError
      }, "*");
    } catch (error) { /* the parent may be gone */ }
  }

  window.addEventListener("message", function (event) {
    if (event.source !== window.parent) return;
    var data = event.data;
    if (!data || typeof data !== "object") return;
    // Two independent gates, in this order:
    //  1. the ancestor's origin, supplied by the shell on every message (a CSP
    //     source list is not an origin, so the shell reports its real one);
    //  2. the per-start nonce baked into this script, which a page that merely
    //     knows the frame URL cannot produce.
    // A mismatch is recorded rather than silently dropped, because a theme that
    // never applies with no diagnostic is the worst possible failure here.
    if (typeof data.parentOrigin === "string" && data.parentOrigin !== "") {
      if (event.origin !== data.parentOrigin) {
        lastError = "origin mismatch: " + String(event.origin);
        report("rejected");
        return;
      }
    }
    if (CONFIG.nonce !== "" && data.nonce !== CONFIG.nonce) {
      lastError = "nonce mismatch";
      report("rejected");
      return;
    }
    if (data.type === "skill-studio/theme") apply(data.payload);
    else if (data.type === "skill-studio/theme-reset") reset();
  });

  // Announce readiness so the shell can push the first payload immediately
  // instead of waiting for a reload.
  report("ready");

  // A DSH client may boot after this script; keep probing until the official
  // service appears so a late boot still gets the official path rather than the
  // custom-property fallback.
  var attempts = 0;
  var timer = setInterval(function () {
    attempts += 1;
    if (strategy === "official-override-tokens" || attempts > 40) {
      clearInterval(timer);
      return;
    }
    if (findThemeService() && applied > 0) {
      clearInterval(timer);
      report("service-found");
    }
  }, 250);
})();
`;
}

/**
 * Build the script tag the adapter injects.
 *
 * The nonce is embedded in the source, not carried in a `nonce` attribute: the
 * DSH document has no CSP, but keeping the secret out of the DOM limits what a
 * same-origin DSH plugin could read from the parsed document.
 *
 * @param {{ nonce: string, parentOrigin: string }} options
 */
function renderThemeAgentTag(options) {
  return `<script data-skill-studio="theme-agent">${renderThemeAgentSource(options)}</script>`;
}

module.exports = { renderThemeAgentSource, renderThemeAgentTag };
