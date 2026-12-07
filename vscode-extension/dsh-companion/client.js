// Client half of the SKILL Studio theme bridge companion.
//
// This is a prebuilt DSH Web client bundle in the CJS-in-factory format the DSH
// module loader expects. Executing this file only REGISTERS a lazy factory for
// the module id that equals the package name; the factory body runs at
// materialization time. Everything with side effects lives inside apply() and is
// registered with ctx.effect so disposal releases it.
//
// Why this file exists: DSH's official third-party theme extension point
// (`ctx.theme.overrideTokens`) is only reachable from a real DSH client plugin.
// There is no page global, no DOM event, and no postMessage entry into the
// client container (verified against DSH 0.2.2-rc.5). A VS Code extension
// cannot register such a plugin into a host the user started; it can only start
// the host itself with a Loader overlay — which is exactly what the extension
// does when it auto-starts DSH. For a host the user started, the extension falls
// back to the shipped stylesheet custom properties, and this bridge simply never
// loads.
//
// Verified API facts this file depends on (DSH 0.2.2-rc.5, client-ui-theme):
//  - `ctx.theme.overrideTokens(source, tokens)` takes `{ light, dark }` pairs and
//    throws on a bare string;
//  - token NAMES are NOT validated, so a typo is silently inert — hence the
//    allow-list below;
//  - `setFontSize` / `setFontFamily` write DURABLE settings into the DSH profile,
//    which is a user-visible side effect an embedder must not cause, so this
//    bridge deliberately never calls them and carries the font sizes itself;
//  - `inject: ['theme']` holds activation until the service exists instead of
//    throwing, which keeps a host without the theme plugin from breaking.
window.__ModuleLoader__.load({
  id: "@odango-chan/dsh-skill-studio-theme-bridge",
  factory() {
    "use strict";

    /** Override-layer source key; also the debug marker value. */
    const SOURCE = "skill-studio-theme-bridge";
    /** Shell → bridge: apply an appearance payload. */
    const REQUEST_TYPE = "skill-studio/theme";
    /** Shell → bridge: remove the override layer. */
    const CLEAR_TYPE = "skill-studio/theme-clear";
    /** Bridge → shell: what was applied, and through which strategy. */
    const STATE_TYPE = "skill-studio/theme-state";
    /** Bridge → shell: the bridge is live, so the shell may use it. */
    const READY_TYPE = "skill-studio/theme-bridge-ready";

    /**
     * Alias tokens DSH's own stylesheets actually consume.
     *
     * `ThemeRuntime.overrideTokens` accepts any name, so this list is the only
     * validation that exists. It is the documented alias/specific surface from
     * `@deepseek-ai/dsh-client-ui-theme` — `--dsw-static-*` is the raw palette and
     * is deliberately absent because overriding it fights the design system.
     */
    const ALLOWED_TOKENS = [
      "--dsw-alias-bg-base",
      "--dsw-alias-bg-layer-1",
      "--dsw-alias-bg-layer-2",
      "--dsw-alias-bg-layer-3",
      "--dsw-alias-bg-overlay",
      "--dsw-alias-bg-skeleton",
      "--dsw-alias-border-l1",
      "--dsw-alias-border-l2",
      "--dsw-alias-border-l3",
      "--dsw-alias-border-l4",
      "--dsw-alias-border-selected",
      "--dsw-alias-brand-primary",
      "--dsw-alias-button-primary-fill",
      "--dsw-alias-button-primary-hover",
      "--dsw-alias-button-primary-dimmed",
      "--dsw-alias-button-tool-bar-fill",
      "--dsw-alias-button-tool-bar-hover",
      "--dsw-alias-label-primary",
      "--dsw-alias-label-primary-inverted",
      "--dsw-alias-label-secondary",
      "--dsw-alias-label-tertiary",
      "--dsw-alias-label-dimmed",
      "--dsw-alias-label-on-color",
      "--dsw-alias-link",
      "--dsw-alias-state-error-primary",
      "--dsw-alias-state-success-primary",
      "--dsw-alias-state-warn-primary",
      "--dsw-alias-state-business-primary",
      "--dsw-alias-state-idle-primary",
      "--dsw-alias-interactive-bg-hover",
      "--dsw-alias-interactive-bg-active",
      "--dsw-alias-markdown-code-block",
      "--dsw-alias-markdown-code-block-banner",
      "--dsw-alias-markdown-inline-code",
      "--dsw-alias-markdown-placeholder",
      "--dsw-alias-tooltip-bg",
      "--dsw-alias-tooltip-label",
      "--dsw-alias-scrollbar-thumb-l1",
      "--dsw-alias-scrollbar-thumb-hover-l1",
      "--dsw-specific-sidebar-fill",
      "--dsw-specific-input-major",
      "--dsw-specific-selector",
      "--dsw-specific-bubble",
      "--dsw-specific-menu",
      "--dsw-menu-surface-fill",
    ];

    /** The allow-list as a Set, for O(1) filtering. */
    const ALLOWED = new Set(ALLOWED_TOKENS);

    /** Font roles the host may set, and the DSH variables each one owns. */
    const FONT_VARIABLES = {
      text: "--dsh-content-font-size",
      code: "--dsh-code-font-size",
      terminal: "--dsh-terminal-font-size",
    };
    /** Font-family variables per role. */
    const FAMILY_VARIABLES = {
      text: "--dsh-font-family-text",
      code: "--dsh-font-family-code",
      terminal: "--dsh-font-family-terminal",
    };
    /** Inclusive px ranges DSH documents for each role. */
    const FONT_LIMITS = {
      text: { min: 10, max: 22 },
      code: { min: 10, max: 16 },
      terminal: { min: 10, max: 20 },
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
     * satisfy the check (measured: "" → "#123456" without this clause). Requiring
     * `window.parent !== window` keeps the bridge inert unless the page is
     * actually embedded, which is also what stops a stray DSH page from obeying a
     * random message.
     */
    function isFromParent(event) {
      return window.parent !== window && event.source !== null && event.source === window.parent;
    }

    /** The client plugin module. */
    const plugin = {
      name: "skill-studio-theme-bridge-client",
      // Hold activation until the official service is provided, rather than
      // throwing on a host whose composition has no theme plugin.
      inject: ["theme"],

      apply(ctx) {
        // Marker the acceptance harness and the embedding shell can detect
        // without reading any other plugin's DOM.
        document.documentElement.dataset.skillStudioThemeBridge = "1";

        let disposeOverrides;
        let revision = 0;
        let applier = "pending";
        let lastState = { strategy: applier, applied: 0, revision: 0, tokens: 0 };

        /** Post one state reply to the embedding parent. */
        function reply(payload) {
          if (window.parent === window) return;
          try {
            window.parent.postMessage(payload, "*");
          } catch (error) {
            // The parent may be gone; the state is still recorded locally.
            lastState = { ...lastState, postError: String((error && error.message) || error) };
          }
        }

        /**
         * Write the font sizes and families as DSH's own body variables.
         *
         * These are DSH's documented consumer properties, and they are applied on
         * `body` where DSH's own presenter applies them. This deliberately does
         * not call `ctx.theme.setFontSize`, because that writes DURABLE settings
         * into the DSH profile — an embedder must not silently change the user's
         * DSH preferences.
         */
        function applyTypography(fontSizes, fontFamilies) {
          const applied = { sizes: {}, families: {} };
          const body = document.body;
          if (fontSizes && typeof fontSizes === "object") {
            for (const [role, value] of Object.entries(fontSizes)) {
              const variable = FONT_VARIABLES[role];
              if (variable === undefined) continue;
              const px = clampFontSize(role, value);
              if (px === null) continue;
              body.style.setProperty(variable, `${px}px`);
              applied.sizes[role] = px;
            }
          }
          if (fontFamilies && typeof fontFamilies === "object") {
            for (const [role, value] of Object.entries(fontFamilies)) {
              const variable = FAMILY_VARIABLES[role];
              if (variable === undefined || typeof value !== "string") continue;
              if (value === "") body.style.removeProperty(variable);
              else body.style.setProperty(variable, value);
              applied.families[role] = value;
            }
          }
          return applied;
        }

        /** Filter an inbound token map down to the allow-list and validate pairs. */
        function sanitizeTokens(raw) {
          const out = {};
          let dropped = 0;
          if (raw === null || typeof raw !== "object") return { tokens: out, dropped };
          for (const [name, pair] of Object.entries(raw)) {
            // The allow-list exists because DSH itself does not validate token
            // names: a typo becomes an inert custom property with no diagnostic
            // anywhere. A name is accepted when it is one of the documented alias
            // tokens OR the live theme service itself reports it, so a future DSH
            // release that adds a token is not silently ignored.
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
            if (pair.light === "" || pair.dark === "") {
              dropped += 1;
              continue;
            }
            out[name] = { light: pair.light, dark: pair.dark };
          }
          return { tokens: out, dropped };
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

        /** Apply one appearance payload through the official theme service. */
        function applyTheme(message) {
          revision += 1;
          const { tokens, dropped } = sanitizeTokens(message.tokens);
          let applied = 0;
          let error = null;
          try {
            // Replace (not stack) our own layer so repeated pushes cannot pile
            // up partial palettes.
            if (disposeOverrides !== undefined) {
              disposeOverrides();
              disposeOverrides = undefined;
            }
            const names = Object.keys(tokens);
            if (names.length > 0) {
              disposeOverrides = ctx.theme.overrideTokens(SOURCE, tokens);
              applied = names.length;
            }
            applier = "official-override-tokens";
          } catch (caught) {
            error = String((caught && caught.message) || caught);
            applier = "none";
          }

          // The color scheme attribute and the typography variables are the
          // presenter's own contract; writing them here keeps the frame correct
          // even if the override layer was rejected.
          const body = document.body;
          if (message.dark === true) body.setAttribute("data-ds-dark-theme", "");
          else body.removeAttribute("data-ds-dark-theme");
          document.documentElement.setAttribute("data-ds-theme-source", message.dark === true ? "dark" : "light");
          document.documentElement.style.colorScheme = message.dark === true ? "dark" : "light";
          const typography = applyTypography(message.fontSizes, message.fontFamilies);

          lastState = {
            strategy: applier,
            applied,
            revision,
            tokens: applied,
            dropped,
            typography,
            ok: error === null,
            error,
          };
          reply({ type: STATE_TYPE, ...lastState });
          return lastState;
        }

        /** Remove our override layer and the typography variables, then reply. */
        function clearTheme() {
          if (disposeOverrides !== undefined) {
            try {
              disposeOverrides();
            } catch (error) {
              lastState = { ...lastState, clearError: String((error && error.message) || error) };
            }
            disposeOverrides = undefined;
          }
          const body = document.body;
          for (const variable of Object.values(FONT_VARIABLES)) body.style.removeProperty(variable);
          for (const variable of Object.values(FAMILY_VARIABLES)) body.style.removeProperty(variable);
          body.removeAttribute("data-ds-dark-theme");
          document.documentElement.removeAttribute("data-ds-theme-source");
          document.documentElement.style.removeProperty("color-scheme");
          applier = "none";
          lastState = { strategy: applier, applied: 0, revision, tokens: 0, ok: true };
          reply({ type: STATE_TYPE, ...lastState });
          return lastState;
        }

        const listener = (event) => {
          if (!isFromParent(event)) return;
          const data = event.data;
          if (data === null || typeof data !== "object") return;
          // The ancestor's origin is the Webview document. The shell supplies it
          // with each message because a CSP source list is not an origin; when it
          // is supplied it must match, so a nested frame still cannot drive the
          // bridge.
          if (typeof data.parentOrigin === "string" && data.parentOrigin !== "" && event.origin !== data.parentOrigin) {
            return;
          }
          if (data.type === REQUEST_TYPE) {
            applyTheme(data);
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
            delete document.documentElement.dataset.skillStudioThemeBridge;
          },
          "skill-studio-theme-bridge: override layer",
        );

        // A small diagnostic surface the acceptance harness reads; it exposes
        // only the official inspect call plus the bridge's own state.
        window.__skillStudioThemeBridge = {
          source: SOURCE,
          allowedTokens: ALLOWED_TOKENS.length,
          get state() {
            return lastState;
          },
          get snapshot() {
            return ctx.theme.getTheme();
          },
          inspectTokens() {
            return ctx.theme.exportInspectTokens().length;
          },
          apply: applyTheme,
          clear: clearTheme,
        };

        reply({ type: READY_TYPE, strategy: "official", source: SOURCE });
      },
    };

    return plugin;
  },
});
