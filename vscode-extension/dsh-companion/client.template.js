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
/** Shell → bridge: remove the override layer (same envelope gate as REQUEST_TYPE). */
const CLEAR_TYPE = "skill-studio/theme-clear";
/** Bridge → shell: what was applied, and through which strategy. */
const STATE_TYPE = "skill-studio/theme-state";
/** Bridge → shell: the bridge is live, so the shell may use it. */
const READY_TYPE = "skill-studio/theme-bridge-ready";
/**
 * Global the HOST half injects the per-instance nonce into.
 *
 * DSH 0.2.2-rc.5 does not deliver a Loader row's `config` to the client half
 * (`ClientEntries.create()` passes `{ name: id }` only, and the boot graph has
 * no config field). The supported host→page channel is the official
 * `webserver/index-inject` event, which DSH's own theme plugin uses to pass boot
 * state: the companion's host half subscribes and pushes
 * `{ kind: "global", name: NONCE_GLOBAL, value: nonce }`. That is the only place
 * the nonce is exposed — never in a URL, a log line or a diagnostic payload.
 */
const NONCE_GLOBAL = "dshSkillStudioThemeBridgeNonce";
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

/**
 * The browser-maintained origin of the document that embedded this frame.
 *
 * The trust boundary has three different values and only two of them may be
 * trusted:
 *
 *  - `event.source` / `event.origin` are supplied by the browser. They identify
 *    the window that actually sent the message and its current origin.
 *  - `location.ancestorOrigins[0]` is the browser's own record of the immediate
 *    ancestor document's origin. This is the only PRE-DETERMINED expected
 *    origin available inside a cross-origin frame: the embedder's document
 *    cannot be read, and no extension host knows the Webview's generated origin
 *    in advance. It therefore anchors the check.
 *  - `data.parentOrigin` is sent by the message author. It is a declaration,
 *    NOT a trust source: a forger can declare any value, including whatever
 *    `event.origin` happens to be. It is accepted only when it agrees with the
 *    browser-maintained ancestor origin above.
 *
 * The per-instance nonce (see `validateEnvelope`) remains the capability that
 * proves the sender is this extension's shell; the origin anchor is the
 * defense-in-depth contract around it, not a replacement.
 *
 * VS Code Desktop renders every managed Webview in Chromium/Electron, so
 * `ancestorOrigins` is available there. A host without it, or an opaque "null"
 * ancestor origin, cannot provide a trustworthy expected origin: return "" and
 * let the caller fail closed instead of believing the sender's declaration.
 *
 * @returns {string} the trusted ancestor origin, or "" when unverifiable
 */
function trustedParentOrigin() {
  try {
    const origins = window.location && window.location.ancestorOrigins;
    if (origins === null || origins === undefined || typeof origins.length !== "number" || origins.length === 0) {
      return "";
    }
    const first = String(origins[0] || "");
    return first === "" || first === "null" ? "" : first;
  } catch {
    return "";
  }
}

/**
 * Validate the envelope EVERY inbound frame message must satisfy, whatever its
 * type.
 *
 * Source identity is checked by the listener (it needs the live DOM event); the
 * listener also compares the browser-supplied `event.origin` against
 * `trustedParentOrigin()` before this function runs. This function owns the
 * checks that must be identical for an apply and a clear, in a fixed order:
 *
 *  1. a browser-verifiable expected parent origin exists;
 *  2. the sender's declared `parentOrigin` is present, non-empty and EQUAL to
 *     that browser-maintained ancestor origin. The declaration alone is never
 *     the trust source, so a missing, empty or mismatched value is refused;
 *  3. the type is one of the two documented message types;
 *  4. the per-instance nonce matches. Managed mode is fail-closed: with no
 *     nonce this instance accepts NOTHING, not even a clear.
 *
 * There is deliberately no per-type shortcut: a message that fails here is
 * refused before any branch can touch the theme.
 *
 * @param {unknown} data the `event.data` of the inbound message
 * @param {string} expectedNonce the per-instance nonce, or "" when unconfigured
 * @param {string} expectedParentOrigin the browser-maintained ancestor origin
 * @returns {{ ok: boolean, reason: string }}
 */
function validateEnvelope(data, expectedNonce, expectedParentOrigin) {
  if (data === null || typeof data !== "object") return { ok: false, reason: "not-an-object" };
  if (expectedParentOrigin === "") return { ok: false, reason: "origin-unverifiable" };
  if (typeof data.parentOrigin !== "string" || data.parentOrigin === "") return { ok: false, reason: "origin" };
  if (data.parentOrigin !== expectedParentOrigin) return { ok: false, reason: "origin" };
  if (data.type !== REQUEST_TYPE && data.type !== CLEAR_TYPE) return { ok: false, reason: "unknown-type" };
  if (expectedNonce === "") return { ok: false, reason: "nonce-unconfigured" };
  if (typeof data.nonce !== "string" || data.nonce !== expectedNonce) return { ok: false, reason: "nonce" };
  return { ok: true, reason: "ok" };
}

/** Validate one payload against the contract; returns null when refused. */
function validatePayload(raw, lastRevision) {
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
  // The nonce is NOT part of this contract: it authenticates the message
  // envelope for both apply and clear (see validateEnvelope), so a payload can
  // never opt out of it by being parsed here.
  return { payload: raw, reason: "ok" };
}

/**
 * Apply fonts through DSH's own typography variables on `<body>`.
 *
 * These are DSH's documented consumer properties; `setFontSize` is not used
 * because it writes durable settings into the profile.
 *
 * The bridge does not own these variables: DSH's own ThemePresenter writes
 * `--dsh-content-font-size`, `--dsh-code-font-size`, `--dsh-terminal-font-size`
 * and the family lists onto `<body>` at boot. The lifecycle below therefore
 * snapshots each property the FIRST time the bridge writes it (value, priority
 * and whether it existed) and restores that snapshot when the payload stops
 * asking for the role or the plugin is disposed. That is the single mechanism
 * behind both the `followFontSize` off switch and cleanup, so the bridge can
 * never delete a DSH-managed value it did not set.
 *
 * @type {Map<string, { existed: boolean, value: string, priority: string }>}
 */
const fontOwnership = new Map();

/** Snapshot one inline custom property's current state from `<body>`. */
function readFontProperty(body, variable) {
  const value = body.style.getPropertyValue(variable);
  return { existed: value !== "", value, priority: body.style.getPropertyPriority(variable) };
}

/** Write one property, snapshotting its pre-bridge state the first time. */
function writeOwnedFontProperty(variable, value) {
  const body = document.body;
  if (!fontOwnership.has(variable)) fontOwnership.set(variable, readFontProperty(body, variable));
  body.style.setProperty(variable, value);
}

/** Restore one owned property to its pre-bridge state; false when not owned. */
function restoreOwnedFontProperty(variable) {
  const original = fontOwnership.get(variable);
  if (original === undefined) return false;
  const body = document.body;
  if (original.existed) body.style.setProperty(variable, original.value, original.priority);
  else body.style.removeProperty(variable);
  fontOwnership.delete(variable);
  return true;
}

/**
 * Restore every typography property this bridge changed. Idempotent: a second
 * call is a no-op because ownership is empty. Properties the bridge never
 * touched stay exactly as DSH set them (terminal variables are never written by
 * the bridge, so they are never in the map).
 *
 * @returns {number} how many properties were restored
 */
function restoreFonts() {
  let restored = 0;
  for (const variable of [...fontOwnership.keys()]) {
    if (restoreOwnedFontProperty(variable)) restored += 1;
  }
  return restored;
}

/**
 * Apply the payload's typography.
 *
 * `fonts: null` (or a missing/empty role) means "do not override this role", so
 * an owned property is restored instead of left behind — that is what makes
 * `followFontSize: true → false` reversible. Repeated applies keep the ORIGINAL
 * snapshot, so a value the bridge itself wrote can never become the restore
 * target.
 */
function applyFonts(fonts) {
  const applied = { sizes: {}, families: {}, restored: 0, weight: "", lineHeight: 0 };
  const desired = new Map();
  if (fonts !== null && fonts !== undefined && typeof fonts === "object") {
    const textPx = clampFontSize("text", fonts.uiSize);
    if (textPx !== null) {
      desired.set(FONT_LIMITS.text.variable, `${textPx}px`);
      applied.sizes.text = textPx;
    }
    const codePx = clampFontSize("code", fonts.editorSize);
    if (codePx !== null) {
      desired.set(FONT_LIMITS.code.variable, `${codePx}px`);
      applied.sizes.code = codePx;
    }
    if (typeof fonts.uiFamily === "string" && fonts.uiFamily.trim() !== "") {
      desired.set(FAMILY_VARIABLES.text, fonts.uiFamily);
      applied.families.text = fonts.uiFamily;
    }
    if (typeof fonts.editorFamily === "string" && fonts.editorFamily.trim() !== "") {
      desired.set(FAMILY_VARIABLES.code, fonts.editorFamily);
      applied.families.code = fonts.editorFamily;
    }
    // Weight and line height are part of the payload contract but DSH exposes no
    // verified token for them, so they are carried and reported, not applied.
    applied.weight = typeof fonts.editorWeight === "string" ? fonts.editorWeight : "";
    applied.lineHeight = Number.isFinite(Number(fonts.editorLineHeight)) ? Number(fonts.editorLineHeight) : 0;
  }
  // Roles the new desired state no longer covers go back to DSH's own value.
  for (const variable of [...fontOwnership.keys()]) {
    if (!desired.has(variable) && restoreOwnedFontProperty(variable)) applied.restored += 1;
  }
  for (const [variable, value] of desired) writeOwnedFontProperty(variable, value);
  return applied;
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

    const configNonce = config && typeof config.nonce === "string" ? config.nonce : "";
    // The row config is not delivered to the client half on DSH 0.2.2-rc.5, so
    // the host half relays the same per-instance nonce through the supported
    // index-injection channel (see NONCE_GLOBAL). Config still wins when a host
    // does deliver it, which keeps the client correct without a second source.
    const injectedNonce = (() => {
      try {
        const value = window[NONCE_GLOBAL];
        return typeof value === "string" ? value : "";
      } catch {
        return "";
      }
    })();
    const expectedNonce = configNonce !== "" ? configNonce : injectedNonce;
    const nonceSource = configNonce !== "" ? "config" : injectedNonce !== "" ? "index-inject" : "none";
    // The client half gets no row config on this DSH version, so the shipped
    // package version is the last-resort label for diagnostics.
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
      nonceSource,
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

    /**
     * Refuse one inbound message without touching the theme.
     *
     * Shared by the origin, envelope and payload checks so every rejection has
     * the same effect: the revision does not advance, the override layer and the
     * presenter attributes stay exactly as they were, and no rejected value is
     * echoed back (it could be credential-shaped).
     */
    function refuse(reason) {
      lastState = { ...lastState, refused: reason, ok: false };
      reply({ type: STATE_TYPE, ...lastState, refused: reason });
      return lastState;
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
        nonceSource,
        ok: error === null,
        error,
      };
      return lastState;
    }

    /** Apply one appearance payload through the official theme service. */
    function applyTheme(message) {
      const validation = validatePayload(message.payload, revision);
      if (!validation.payload) return refuse(validation.reason);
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
        nonceSource,
        ok: error === null,
        error,
      };
      reply({ type: STATE_TYPE, ...lastState });
      return lastState;
    }

    /**
     * Remove our override layer and every attribute/variable we set.
     *
     * Typography is restored through the same ownership snapshot used by
     * `fonts: null`; in standalone mode the map is empty because this plugin
     * never applied fonts, so DSH's own presenter values stay untouched.
     */
    function clearTheme() {
      if (disposeOverrides !== undefined) {
        try {
          disposeOverrides();
        } catch (error) {
          lastState = { ...lastState, clearError: String((error && error.message) || error) };
        }
        disposeOverrides = undefined;
      }
      const restoredFonts = restoreFonts();
      // Only a managed frame owns these attributes; plain DSH's presenter does.
      if (!STANDALONE) {
        const body = document.body;
        body.removeAttribute("data-ds-dark-theme");
        document.documentElement.removeAttribute("data-ds-theme-source");
        document.documentElement.style.removeProperty("color-scheme");
      }
      lastState = { strategy: "none", applied: 0, revision, tokens: 0, restoredFonts, ok: true, mode: STANDALONE ? "standalone" : "managed" };
      reply({ type: STATE_TYPE, ...lastState });
      return lastState;
    }

    /**
     * Handle the two legitimate messages, in the order the security gates ran.
     *
     * The listener verifies the sender window and the browser-anchored parent
     * origin, and the shared envelope verifies the declared origin, type and
     * nonce. Only then does this route: a clear removes the layer through
     * exactly the same validated path as an apply. Unknown types never reach
     * here.
     */
    const listener = (event) => {
      if (!isFromParent(event)) return;
      const data = event.data;
      if (data === null || typeof data !== "object") return;
      // `event.origin` is browser-supplied, and the ancestor record is the
      // browser's own memory of who embedded this frame: together they form the
      // pre-determined origin anchor. A synthetic event, a changed ancestor or a
      // nested frame therefore cannot present a matching origin. This runs
      // before the type dispatch, so apply and clear share it.
      const expectedParentOrigin = trustedParentOrigin();
      if (expectedParentOrigin !== "" && event.origin !== expectedParentOrigin) {
        refuse("origin");
        return;
      }
      // One envelope check for every message type: no branch bypasses the
      // parent-origin declaration check or the nonce, and a managed instance
      // without a configured nonce is fail-closed.
      const envelope = validateEnvelope(data, expectedNonce, expectedParentOrigin);
      if (!envelope.ok) {
        refuse(envelope.reason);
        return;
      }
      if (data.type === CLEAR_TYPE) {
        clearTheme();
        return;
      }
      applyTheme(data);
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
        restoreFonts();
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
    //
    // `apply`/`clear` here are SAME-DOCUMENT diagnostics, not a message channel:
    // a cross-origin embedding parent cannot reach this object, so they cannot
    // be used to bypass the envelope gate the listener enforces. Every
    // parent→frame message goes through listener → origin → validateEnvelope →
    // branch, and never through these helpers.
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
