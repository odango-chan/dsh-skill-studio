/**
 * Host half of the SKILL Studio bundle.
 *
 * The first client is read-only and performs no Host-side work: file access
 * goes through DSH's existing Workspace Files Remote, which owns permissions,
 * path containment, and approval. The Host row only reports its own lifecycle
 * so uninstall/reinstall stays observable.
 */
export const name = 'skill-studio-host';

/** Cordis Host context subset used by this plugin. */
interface HostContext {
  effect(callback: () => void | (() => void), label?: string): unknown;
}

/** Load and dispose with the Bundle row. */
export function apply(ctx: HostContext): void {
  ctx.effect(() => {
    console.info('[skill-studio] Host loaded');
    return () => console.info('[skill-studio] Host disposed');
  }, 'skill-studio: lifecycle');
}
