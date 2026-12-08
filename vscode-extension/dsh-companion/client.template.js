// Client half of the SKILL Studio theme companion.
//
// TEMPLATE: `scripts/build-theme.mjs` inlines `contract.cjs` at the marked
// position and wraps this body in the DSH module-loader factory, producing the
// shipped `client.js`. Edit this file (or `contract.cjs`), never `client.js`.
//
// This is a prebuilt DSH Web client bundle in the CJS-in-factory format the DSH
// module loader expects. Executing the shipped file only REGISTERS a lazy
// factory for the module id that equals the package name; the factory body runs
// at materialization time. Everything with side effects lives inside apply() and
// is registered with ctx.effect so disposal releases it.
//
// Why this file exists: DSH's official third-party theme extension point
// (`ctx.theme.overrideTokens`) is only reachable from a real DSH client plugin.
// In managed mode the VS Code extension deploys this package into the instance
// it started and loads it through the documented `--patch` loader overlay, so
// nothing is installed into the user's DSH profile. In standalone mode (plain
// DSH, no embedding frame) the same bundle applies the SKILL Studio brand
// defaults from the contract without any VS Code dependency.
//
// Verified API facts this file depends on (DSH 0.2.2-rc.5, client-ui-theme):
//  - `ctx.theme.overrideTokens(source, tokens)` takes `{ light, dark }` pairs and
//    throws on a bare string; re-calling with the same source replaces that layer.
//  - Token NAMES are NOT validated, so a typo is silently inert — hence the
//    contract's verified allow-list below plus the live `exportInspectTokens()`.
//  - `setFontSize` / `setFontFamily` write DURABLE settings into the active DSH
//    profile, which is a user-visible side effect an embedder must not cause, so
//    this bridge deliberately never calls them and carries the sizes itself.
//  - `inject: ['theme']` holds activation until the service exists instead of
//    throwing, which keeps a host without the theme plugin from breaking.

const CONTRACT = (() => {
  const module = { exports: {} };
  const exports = module.exports;
  /*__DSH_THEME_CONTRACT__*/
  return module.exports;
})();

/** Override-layer source key; also the debug marker value. */
const SOURCE = CONTRACT.LAYER_SOURCE;
/** Payload contract this bridge speaks. */
const SCHEMA_VERSION = CONTRACT.PAYLOAD_SCHEMA;
/** Shell → bridge: apply an appearance payload. */
const REQUEST_TYPE = "skill-studio/theme";
/** Shell → bridge: remove the override layer. */
const CLEAR_TYPE = "skill-studio/theme-clear";
/** Bridge → shell: what was applied, and through which strategy. */
const STATE_TYPE = "skill-studio/theme-state";
/** Bridge → shell: the bridge is live, so the shell may use it. */
const READY_TYPE = "skill-studio/theme-bridge-ready";
/** Kinds the payload contract allows. */
const THEME_KINDS = new Set(["light", "dark", "high-contrast", "high-contrast-light"]);

/**
 * Alias tokens DSH's own stylesheets actually consume.
 *
 * `ThemeRuntime.overrideTokens` accepts any name, so this list is the only
 * validation that exists. It is the verified DSH 0.2.2-rc.5 alias/specific
 * token set from the shared contract — `--dsw-static-*` is the raw palette and
 * is deliberately absent because overriding it fights the design system.
 */
const ALLOWED_TOKENS = CONTRACT.DSH_TOKEN_NAMES;

/** The allow-list as a Set, for O(1) filtering. */
const ALLOWED = new Set(ALLOWED_TOKENS);

/**
 * Standalone mode: no embedding ancestor frame, so this is plain DSH. The
 * plugin then owns the SKILL Studio brand defaults; the payload path stays for
 * a managed VS Code integration.
 */
const STANDALONE = window.parent === window;

/** Keys the payload contract allows; anything else is refused. */
const PAYLOAD_KEYS = new Set([
  "schemaVersion",
  "source",
  "revision",
  "themeKind",
  "dark",
  "highContrast",
  "colors",
  "tokens",
  "fonts",
  // Tolerated legacy mirrors of `fonts` (pre-0.4 payloads).
  "version",
  "kind",
  "scheme",
  "fontSizes",
  "fontFamilies",
]);

/** Font roles the payload carries and the DSH variables each one owns. */
const FONT_LIMITS = {
  text: { min: 10, max: 22, variable: "--dsh-content-font-size" },
  code: { min: 10, max: 16, variable: "--dsh-code-font-size" },
  terminal: { min: 10, max: 20, variable: "--dsh-terminal-font-size" },
};
/** Font-family variables per role. */
const FAMILY_VARIABLES = {
  text: "--dsh-font-family-text",
  code: "--dsh-font-family-code",
  terminal: "--dsh-font-family-terminal",
};

/** Clamp a requested size into the role's inclusive range, or null. */
function clampFontSize(role, value) {
  const limit = FONT_LIMITS[role];
  if (limit === undefined) return null;
  const px = Math.round(Number(value));
  if (!Number.isFinite(px)) return null;
  return Math.max(limit.min, Math.min(limit.max, px));
}

/**
 * Only a message from a REAL ancestor frame may drive the bridge.
 *
 * `event.source === window.parent` alone is not enough: at top level
 * `window.parent === window`, so a same-page script could post to itself and
 * satisfy the check. Requiring `window.parent !== window` keeps the bridge
 * inert unless the page is actually embedded.
 */
function isFromParent(event) {
  return window.parent !== window && event.source !== null && event.source === window.parent;
}

/** Validate one payload against the contract; returns null when refused. */
function validatePayload(raw, lastRevision, expectedNonce, envelopeNonce) {
  if (raw === null || typeof raw !== "object") return { payload: null, reason: "not-an-object" };
  for (const key of Object.keys(raw)) {
    if (!PAYLOAD_KEYS.has(key)) return { payload: null, reason: `unknown-field:${key}` };
  }
  if (raw.schemaVersion !== SCHEMA_VERSION) return { payload: null, reason: "schema-version" };
  if (raw.source !== "vscode") return { payload: null, reason: "source" };
  if (!Number.isInteger(raw.revision) || raw.revision <= lastRevision) {
    return { payload: null, reason: "stale-revision" };
  }
  if (typeof raw.themeKind !== "string" || !THEME_KINDS.has(raw.themeKind)) {
    return { payload: null, reason: "theme-kind" };
  }
  if (typeof raw.dark !== "boolean") return { payload: null, reason: "dark-flag" };
  if (raw.tokens === null || typeof raw.tokens !== "object") return { payload: null, reason: "tokens" };
  if (raw.fonts !== null && raw.fonts !== undefined && typeof raw.fonts !== "object") {
    return { payload: null, reason: "fonts" };
  }
  // The nonce travels in the message envelope, not inside the payload contract.
  if (expectedNonce && envelopeNonce !== expectedNonce) {
    return { payload: null, reason: "nonce" };
  }
  return { payload: raw, reason: "ok" };
}

/**
 * Apply fonts through DSH's own typography variables on `<body>`.
 *
 * These are DSH's documented consumer properties; `setFontSize` is not used
 * because it writes durable settings into the profile.
 */
function applyFonts(fonts) {
  const applied = { sizes: {}, families: {} };
  if (!fonts || typeof fonts !== "object") return applied;
  const body = document.body;
  const textPx = clampFontSize("text", fonts.uiSize);
  if (textPx !== null) {
    body.style.setProperty(FONT_LIMITS.text.variable, `${textPx}px`);
    applied.sizes.text = textPx;
  }
  const codePx = clampFontSize("code", fonts.editorSize);
  if (codePx !== null) {
    body.style.setProperty(FONT_LIMITS.code.variable, `${codePx}px`);
    applied.sizes.code = codePx;
  }
  if (typeof fonts.uiFamily === "string") {
    body.style.setProperty(FAMILY_VARIABLES.text, fonts.uiFamily);
    applied.families.text = fonts.uiFamily;
  }
  if (typeof fonts.editorFamily === "string") {
    body.style.setProperty(FAMILY_VARIABLES.code, fonts.editorFamily);
    applied.families.code = fonts.editorFamily;
  }
  // Weight and line height are part of the payload contract but DSH exposes no
  // verified token for them, so they are carried and reported, not applied.
  applied.weight = typeof fonts.editorWeight === "string" ? fonts.editorWeight : "";
  applied.lineHeight = Number.isFinite(Number(fonts.editorLineHeight)) ? Number(fonts.editorLineHeight) : 0;
  return applied;
}

/** Remove every typography variable this bridge set. */
function clearFonts() {
  const body = document.body;
  for (const role of Object.keys(FONT_LIMITS)) {
    body.style.removeProperty(FONT_LIMITS[role].variable);
    body.style.removeProperty(FAMILY_VARIABLES[role]);
  }
}

/** The client plugin module. */
const plugin = {
  name: "skill-studio-theme-bridge-client",
  // Hold activation until the official service is provided, rather than
  // throwing on a host whose composition has no theme plugin.
  inject: ["theme"],

  apply(ctx, config) {
    // Marker the acceptance harness and the embedding shell can detect
    // without reading any other plugin's DOM.
    document.documentElement.dataset.skillStudioThemeBridge = "1";

    const expectedNonce = config && typeof config.nonce === "string" ? config.nonce : "";
    // The row config is not delivered to the client half on DSH 0.2.2-rc.5, so
    // this fallback must still name the version this build was shipped with.
    const packageVersion =
      (config && typeof config.version === "string" ? config.version : "") || "0.4.0";
    let disposeOverrides;
    let revision = 0;
    let lastPayload = null;
    let lastState = {
      strategy: "pending",
      applied: 0,
      revision: 0,
      tokens: 0,
      schemaVersion: SCHEMA_VERSION,
      contractVersion: CONTRACT.CONTRACT_VERSION,
      mode: STANDALONE ? "standalone" : "managed",
      nonceConfigured: expectedNonce !== "",
    };

    /** Post one state reply to the embedding parent. */
    function reply(payload) {
      if (window.parent === window) return;
      try {
        window.parent.postMessage(payload, "*");
      } catch (error) {
        lastState = { ...lastState, postError: String((error && error.message) || error) };
      }
    }

    /** Token names the live theme service reports, refreshed lazily. */
    let tokenCache = null;
    function liveTokens() {
      if (tokenCache !== null) return tokenCache;
      tokenCache = new Set();
      try {
        for (const token of ctx.theme.exportInspectTokens()) {
          if (token && typeof token.name === "string") tokenCache.add(token.name);
        }
      } catch {
        // An older client may not expose the inspector; the allow-list stands.
      }
      return tokenCache;
    }

    /** Filter an inbound token map down to the allow-list and validate pairs. */
    function sanitizeTokens(raw) {
      const out = {};
      let dropped = 0;
      for (const [name, pair] of Object.entries(raw)) {
        if (!ALLOWED.has(name) && !liveTokens().has(name)) {
          dropped += 1;
          continue;
        }
        if (pair === null || typeof pair !== "object") {
          dropped += 1;
          continue;
        }
        if (typeof pair.light !== "string" || typeof pair.dark !== "string") {
          dropped += 1;
          continue;
        }
        if (!CONTRACT.isCssColor(pair.light) || !CONTRACT.isCssColor(pair.dark)) {
          dropped += 1;
          continue;
        }
        out[name] = { light: pair.light.trim(), dark: pair.dark.trim() };
      }
      return { tokens: out, dropped };
    }

    /**
     * Apply the contract's SKILL Studio brand defaults for plain DSH.
     *
     * Only brand and brand-owned neutral tokens are covered; DSH keeps its own
     * base palette, text and semantic colours. The pairs carry both schemes so
     * DSH's own light/dark switch keeps working without re-application.
     */
    function applyStandaloneDefaults(reason) {
      let applied = 0;
      let error = null;
      try {
        if (disposeOverrides !== undefined) {
          disposeOverrides();
          disposeOverrides = undefined;
        }
        const tokens = CONTRACT.standaloneOverrides();
        const names = Object.keys(tokens);
        if (names.length > 0) {
          disposeOverrides = ctx.theme.overrideTokens(SOURCE, tokens);
          applied = names.length;
        }
      } catch (caught) {
        error = String((caught && caught.message) || caught);
      }
      lastState = {
        strategy: error === null ? "standalone-brand-defaults" : "none",
        applied,
        revision,
        tokens: applied,
        dropped: 0,
        schemaVersion: SCHEMA_VERSION,
        contractVersion: CONTRACT.CONTRACT_VERSION,
        mode: "standalone",
        themeVersion: packageVersion,
        reason: reason || "standalone",
        nonceConfigured: expectedNonce !== "",
        ok: error === null,
        error,
      };
      return lastState;
    }

    /** Apply one appearance payload through the official theme service. */
    function applyTheme(message) {
      const validation = validatePayload(message.payload, revision, expectedNonce, message.nonce);
      if (!validation.payload) {
        lastState = { ...lastState, refused: validation.reason, ok: false };
        reply({ type: STATE_TYPE, ...lastState, refused: validation.reason });
        return lastState;
      }
      const payload = validation.payload;
      revision = payload.revision;
      const { tokens, dropped } = sanitizeTokens(payload.tokens);
      // Collapse each pair onto the scheme this payload carries before the layer
      // is applied. DSH's `overrideTokens` composes a layer by picking the slot
      // for its OWN active color scheme; the embedding shell only sets the
      // presenter attribute (`data-ds-dark-theme`), so a mixed light/dark pair
      // would keep the light brand while the frame paints dark. Context tokens
      // already carry the same value in both slots; brand/neutral pairs do not.
      const scheme = payload.dark === true ? "dark" : "light";
      const resolved = {};
      for (const [name, pair] of Object.entries(tokens)) {
        resolved[name] = { light: pair[scheme], dark: pair[scheme] };
      }
      let applied = 0;
      let error = null;
      try {
        // Replace (not stack) our own layer so repeated pushes cannot pile
        // up partial palettes.
        if (disposeOverrides !== undefined) {
          disposeOverrides();
          disposeOverrides = undefined;
        }
        const names = Object.keys(resolved);
        if (names.length > 0) {
          disposeOverrides = ctx.theme.overrideTokens(SOURCE, resolved);
          applied = names.length;
        }
      } catch (caught) {
        error = String((caught && caught.message) || caught);
      }

      // The color scheme attributes are DSH's presenter contract; setting them
      // here keeps the frame correct even if the override layer was rejected.
      const body = document.body;
      if (payload.dark === true) body.setAttribute("data-ds-dark-theme", "");
      else body.removeAttribute("data-ds-dark-theme");
      document.documentElement.setAttribute("data-ds-theme-source", payload.dark === true ? "dark" : "light");
      document.documentElement.style.colorScheme = payload.dark === true ? "dark" : "light";
      const typography = applyFonts(payload.fonts ?? payload.fontFamilies ?? null);
      lastPayload = payload;

      lastState = {
        strategy: error === null ? "official-override-tokens" : "none",
        applied,
        revision,
        tokens: applied,
        dropped,
        typography,
        schemaVersion: payload.schemaVersion,
        contractVersion: CONTRACT.CONTRACT_VERSION,
        mode: "managed",
        themeKind: payload.themeKind,
        nonceConfigured: expectedNonce !== "",
        ok: error === null,
        error,
      };
      reply({ type: STATE_TYPE, ...lastState });
      return lastState;
    }

    /** Remove our override layer and every attribute/variable we set. */
    function clearTheme() {
      if (disposeOverrides !== undefined) {
        try {
          disposeOverrides();
        } catch (error) {
          lastState = { ...lastState, clearError: String((error && error.message) || error) };
        }
        disposeOverrides = undefined;
      }
      clearFonts();
      // Only a managed frame owns these attributes; plain DSH's presenter does.
      if (!STANDALONE) {
        const body = document.body;
        body.removeAttribute("data-ds-dark-theme");
        document.documentElement.removeAttribute("data-ds-theme-source");
        document.documentElement.style.removeProperty("color-scheme");
      }
      lastState = { strategy: "none", applied: 0, revision, tokens: 0, ok: true, mode: STANDALONE ? "standalone" : "managed" };
      reply({ type: STATE_TYPE, ...lastState });
      return lastState;
    }

    /** Validate and apply one inbound message envelope. */
    function handle(message) {
      if (message.schemaVersion !== undefined || message.payload) {
        return applyTheme(message);
      }
      return applyTheme({ payload: message });
    }

    const listener = (event) => {
      if (!isFromParent(event)) return;
      const data = event.data;
      if (data === null || typeof data !== "object") return;
      // The ancestor's origin is the Webview document. The shell supplies it
      // with each message; when supplied it must match, so a nested frame still
      // cannot drive the bridge.
      if (typeof data.parentOrigin === "string" && data.parentOrigin !== "" && event.origin !== data.parentOrigin) {
        return;
      }
      if (data.type === REQUEST_TYPE) {
        handle(data);
        return;
      }
      if (data.type === CLEAR_TYPE) clearTheme();
    };

    ctx.effect(() => {
      window.addEventListener("message", listener);
      return () => {
        window.removeEventListener("message", listener);
      };
    }, "skill-studio-theme-bridge: parent message listener");

    ctx.effect(
      () => () => {
        if (disposeOverrides !== undefined) {
          try {
            disposeOverrides();
          } catch {
            // disposal is best effort
          }
          disposeOverrides = undefined;
        }
        clearFonts();
        // In standalone mode the presenter attributes belong to DSH; this plugin
        // never set them, so disposal must not strip them.
        if (!STANDALONE) {
          document.body.removeAttribute("data-ds-dark-theme");
          document.documentElement.removeAttribute("data-ds-theme-source");
          document.documentElement.style.removeProperty("color-scheme");
        }
        delete document.documentElement.dataset.skillStudioThemeBridge;
      },
      "skill-studio-theme-bridge: override layer",
    );

    // A small diagnostic surface the acceptance harness reads; it exposes only
    // the official inspect call plus the bridge's own state. `__dshTheme` is the
    // future DSH Theme name; the old name stays as a compatibility alias.
    const api = {
      source: SOURCE,
      version: packageVersion,
      contractVersion: CONTRACT.CONTRACT_VERSION,
      mode: STANDALONE ? "standalone" : "managed",
      allowedTokens: ALLOWED_TOKENS.length,
      get state() {
        return lastState;
      },
      get payload() {
        return lastPayload;
      },
      get snapshot() {
        return ctx.theme.getTheme();
      },
      inspectTokens() {
        return ctx.theme.exportInspectTokens().length;
      },
      apply: (payload) => applyTheme({ payload }),
      applyStandaloneDefaults: (reason) => applyStandaloneDefaults(reason),
      clear: clearTheme,
    };
    window.__dshTheme = api;
    window.__skillStudioThemeBridge = api;

    // Plain DSH gets the brand defaults immediately; a managed frame waits for
    // the first payload from the VS Code shell.
    if (STANDALONE) {
      applyStandaloneDefaults("startup");
    } else {
      reply({ type: READY_TYPE, strategy: "official", source: SOURCE, version: packageVersion, contractVersion: CONTRACT.CONTRACT_VERSION });
    }
  },
};

return plugin;
