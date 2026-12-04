/**
 * Structural types for the fixed DSH 0.2.2-rc.5 Client extension surface.
 *
 * These describe only what Studio calls. They are intentionally local: an
 * external bundle cannot import Harness Client packages as modules, and the
 * fixed build's public contract is the page's slot/plugin interface.
 */
import type { ComponentType, ReactNode } from 'react';

/** Localized translator bound by the Client locale service. */
export type Translate = (key: string, params?: Record<string, string | number>) => string;

/** Minimal observable snapshot shared by the Client services Studio reads. */
export interface ObservableSnapshot<T> {
  getSnapshot(): T;
  subscribe(listener: () => void): () => void;
}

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

/** Read one resource snapshot for a tab body. */
export type UseResource = <T extends string>(address: string) => {
  readonly status: string;
  readonly value?: { readonly absolutePath?: string; readonly version?: string; readonly size?: number };
};

/** Render a registered Component Factory occurrence. */
export type RenderFactorySlot = (name: string, input: unknown, options?: unknown) => ReactNode;

/** One right-Sidebar tab record as the controller publishes it. */
export interface TabRecord {
  readonly id: string;
  readonly kind: string;
  readonly contentId: string;
  readonly title: string;
}

/** One open right-Sidebar tab occurrence. */
export interface SidebarRightOpenTab {
  readonly sessionId: string;
  readonly tabId: string;
  readonly kind: string;
  readonly contentId: string;
}

/** Where a captured right-Sidebar open landed. */
export interface SidebarRightTarget {
  readonly sessionId: string;
  readonly paneId: string;
  readonly host: 'dock' | 'float';
  readonly tabId?: string;
}

/** The new content address and navigation record of one tab. */
export interface SidebarRightTabNavigation {
  readonly address: string;
  readonly params?: { readonly line?: number } | undefined;
  readonly revision: number;
}

/** Actions a right-Sidebar tab may take on itself. */
export interface SidebarRightTabActions {
  bindCommands(commands: { refresh?: () => void }): () => void;
  openResource(address: string, options?: Record<string, unknown>): void;
  openTab(kind: string, options?: Record<string, unknown>): void;
  close(): void;
}

/** Live information a right-Sidebar tab body receives. */
export interface SidebarRightTabInfo {
  readonly sidebar: { readonly expanded: boolean; readonly fullscreen: boolean };
  readonly panel: { readonly id: string; readonly isFloating: boolean };
  readonly tab: TabRecord & {
    readonly visible: boolean;
    readonly navigation: SidebarRightTabNavigation;
    readonly signal: AbortSignal;
    readonly actions: SidebarRightTabActions;
  };
}

/** The hook a right-Sidebar tab body uses for its own occurrence. */
export type UseTabInfo = () => SidebarRightTabInfo;

/** One tab type registered into the right Sidebar. */
export interface SidebarRightTabDefinition {
  readonly id: string;
  readonly kind: string;
  readonly patterns?: readonly string[];
  readonly priority?: 'extension' | 'builtin' | 'fallback';
  readonly canOpen?: (address: string) => boolean;
  readonly title: (address: string) => string;
  readonly multiple?: boolean;
  readonly keepMounted?: boolean;
}

/** The right-Sidebar tab-type registry. */
export interface SidebarRightTabsService {
  register(definition: SidebarRightTabDefinition): () => void;
}

/** The right-Sidebar navigation and layout face. */
export interface SidebarRightService {
  readonly mounted: ObservableSnapshot<string | undefined>;
  readonly openTabs: ObservableSnapshot<readonly SidebarRightOpenTab[]>;
  openResource(address: string, options?: Record<string, unknown>): void;
  openTab(kind: string, options?: Record<string, unknown>): void;
  active(): TabRecord | undefined;
  tabsIn(sessionId: string): readonly TabRecord[];
  isExpanded(): boolean;
  split(paneId?: string): string | undefined;
  focusedTarget(element?: Element | null): SidebarRightTarget | undefined;
  commandTarget(element?: Element | null): SidebarRightTarget | undefined;
  toggleFullscreen(target: SidebarRightTarget): void;
}

/** The panel-geometry face Studio reads when it must leave a global panel. */
export interface LayoutService {
  selectPanel(id: string | null): void;
  beginNavigation(): AbortSignal;
  readonly panelInfo: ObservableSnapshot<{ readonly activePanelId?: string | null }>;
}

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
  subscribe(listener: () => void): () => void;
}

/** The Workspace Files remote surface Studio reads. */
export interface WorkspaceFilesRemote {
  list(sessionId: string, path: string, signal?: AbortSignal): Promise<unknown>;
  read(
    sessionId: string,
    path: string,
    options: { readonly offset: number; readonly limit: number },
    signal?: AbortSignal,
  ): Promise<unknown>;
}

/** The Client Cordis context surface Studio uses. */
export interface ClientContext {
  effect(callback: () => void | (() => void), label?: string): () => void;
  get(name: string): unknown;
  readonly slots: SlotsService;
  readonly locale: LocaleService;
  readonly layout: LayoutService;
  readonly sidebarRight: SidebarRightService;
  readonly sidebarRightTabs: SidebarRightTabsService;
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
