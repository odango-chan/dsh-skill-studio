/**
 * Host half of the SKILL Studio theme bridge companion.
 *
 * It carries no Host behaviour. Its only job is to be a mounted Loader row whose
 * package declares `dsh.client`: that is what makes DSH's client-modules Host
 * service scan this package and serve `./client` into `window.__DSH_BOOT__`
 * (verified against DSH 0.2.2-rc.5: a client-only row is never scanned, so this
 * file is mandatory even though it does nothing).
 *
 * The browser half owns all behaviour and is the only part that touches
 * `ctx.theme`.
 */

/**
 * Mount the companion row.
 *
 * @param {{ effect: (fn: () => (() => void) | void, label: string) => void }} ctx
 */
export function apply(ctx) {
  ctx.effect(
    () => () => {
      // Nothing Host-side to release: the overlay is a process-lifetime row and
      // the client half disposes its own override layer.
    },
    "skill-studio-theme-bridge: host lifecycle",
  );
}
