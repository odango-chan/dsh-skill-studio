/**
 * Host half of the SKILL Studio theme bridge companion.
 *
 * It carries no theme behaviour of its own. Two jobs:
 *
 *  1. Be a mounted Loader row whose package declares `dsh.client`, which is what
 *     makes DSH's client-modules Host service scan this package and serve
 *     `./client` into `window.__DSH_BOOT__` (verified against DSH 0.2.2-rc.5: a
 *     client-only row is never scanned, so this file is mandatory even though it
 *     owns no palette).
 *  2. Relay the per-instance nonce to the browser half. DSH 0.2.2-rc.5 does not
 *     deliver a Loader row's `config` to the client half: `ClientEntries.create()`
 *     creates the entry with `{ name: id }` only, and the boot graph rows carry
 *     `id/url/rev/inject/external` with no config field. The supported
 *     Host→page channel is the official `webserver/index-inject` event (the same
 *     extension point DSH's own `dsh-client-ui-theme` host half uses to pass its
 *     boot state); this row pushes one structured `global` row so the page can
 *     install `window[NONCE_GLOBAL]` before the client modules run.
 *
 * The nonce is therefore exposed only in the served index document, which is
 * what lets the client compare it. It is never placed in a URL, a log line or a
 * diagnostic payload, and a cross-origin parent cannot read the child document,
 * so an embedding page still cannot forge a theme message.
 */

/** Global the client half reads; must stay identical to `client.template.js`. */
const NONCE_GLOBAL = "dshSkillStudioThemeBridgeNonce";

/**
 * The extension generates a 32-byte CSPRNG nonce, hex encoded to 64 characters.
 * Refuse anything outside the agreed `^[A-Za-z0-9_-]{16,128}$` shape rather than
 * injecting an unexpected value into the page.
 */
const NONCE_PATTERN = /^[A-Za-z0-9_-]{16,128}$/u;

/**
 * Mount the companion row and relay the per-instance nonce.
 *
 * @param {{ effect: (fn: () => (() => void) | void, label: string) => void, on: (event: string, listener: (table: unknown[], peer: unknown) => void) => (() => void) }} ctx
 * @param {{ nonce?: string } | undefined} config Loader row config written by the
 *   VS Code extension (`cordis.patch.yml`), delivered to the Host half.
 */
export function apply(ctx, config) {
  const nonce = config && typeof config.nonce === "string" ? config.nonce : "";
  const usable = NONCE_PATTERN.test(nonce);

  ctx.effect(() => {
    if (!usable) {
      // No nonce configured: the client half reports `nonceConfigured: false`
      // and the documented security boundary stays the source/origin checks.
      return () => {};
    }
    // `webserver/index-inject` emits a fresh table per index render; pushing the
    // current row keeps the page's value in sync with this instance's nonce.
    const off = ctx.on("webserver/index-inject", (table) => {
      if (!Array.isArray(table)) return;
      table.push({ kind: "global", name: NONCE_GLOBAL, value: nonce });
    });
    return () => {
      if (typeof off === "function") off();
    };
  }, "skill-studio-theme-bridge: nonce index injection");

  ctx.effect(
    () => () => {
      // Nothing else Host-side to release: the overlay is a process-lifetime row
      // and the client half disposes its own override layer.
    },
    "skill-studio-theme-bridge: host lifecycle",
  );
}
