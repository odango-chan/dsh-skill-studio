/**
 * Structural types for the fixed DSH 0.2.2-rc.5 Client extension surface.
 *
 * These describe only what Studio calls. They are intentionally local: an
 * external bundle cannot import Harness Client packages as modules, and the
 * fixed build's public contract is the page's slot/plugin interface.
 */
import type { ComponentType, ReactNode } from 'react';
import type { WorkspaceFilesRemote } from './workspace.ts';

/** Localized translator bound by the Client locale service. */
export type Translate = (key: string, params?: Record<string, string | number>) => string;

/** The Session identity exposed to a panel's author-session hook. */
export interface AuthorSession {
  readonly key: string;
}

/** The minimal Session summary Studio reads from the Session list. */
export interface SessionSummary {
  readonly cwd?: string;
}

/** The Session-list snapshot supplied by the standard `useSessions` hook. */
export interface SessionsSnapshot {
  readonly byId: Readonly<Record<string, SessionSummary | undefined>>;
}

/** Selector hook over the current Session. */
export type UseAuthorSession = <T>(selector: (session: AuthorSession) => T) => T;

/** Selector hook over the Session list. */
export type UseSessions = <T>(selector: (snapshot: SessionsSnapshot) => T) => T;

/** Render a registered Component Factory occurrence. */
export type RenderFactorySlot = (name: string, input: unknown, options?: unknown) => ReactNode;

/** The subset of `ctx.slots` Studio registers through. */
export interface SlotsService {
  register(options: Record<string, unknown>, component: ComponentType<never> | ComponentType<any>): unknown;
  inject(owner: string, callback: () => unknown): () => void;
}

/** The author-Session adapter that supplies the standard panel hook. */
export interface UiSessionService {
  readonly adapter: {
    readonly current: UseAuthorSession;
  };
}

/** Locale service surface used to register and bind Studio copy. */
export interface LocaleService {
  register(namespace: string, locale: string, dictionary: unknown): () => void;
  bind(namespace: string): Translate;
}

/** The Client Cordis context surface Studio uses. */
export interface ClientContext {
  effect(callback: () => void | (() => void), label?: string): () => void;
  get(name: string): unknown;
  readonly slots: SlotsService;
  readonly locale: LocaleService;
  readonly remote: {
    readonly workspaceFiles: WorkspaceFilesRemote;
  };
  readonly uiSession: UiSessionService;
}

/** Exported shape of a dynamic Client module. */
export interface ClientPluginModule {
  readonly name: string;
  readonly inject: readonly string[];
  apply(ctx: ClientContext): void;
}
