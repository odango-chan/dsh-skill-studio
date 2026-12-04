/**
 * Studio's host model over the native right Sidebar.
 *
 * Source and the official Document Preview are separate native tabs in two
 * docked panes. The normal DSH shell remains visible by default; fullscreen is
 * an explicit user action. This controller owns only the Source and Preview
 * tab occurrences it creates, never an arbitrary text tab in the Session.
 */
import { errorMessage } from './workspace.ts';
import { sessionFileAddress } from './file-address.ts';
import type {
  ClientContext,
  SidebarRightOpenTab,
  TabRecord,
  Translate,
} from './dsh-types.ts';

/** Stable id shared by the left-navigation row and the keyed main panel. */
export const PANEL_ID = 'dsh-skill-studio';
/** This plugin's implementation identity in the right Sidebar's tab registry. */
export const SOURCE_ID = '@odango-chan/dsh-skill-studio/source';
/** The tab kind of the CodeMirror source tab. */
export const SOURCE_KIND = 'skill-studio-source';
/** The official Document Preview type's kind. */
const TEXT_KIND = 'text';

/** Event used only by the explicit "Expand Studio" action to focus Source before fullscreen. */
export const FOCUS_SOURCE_EVENT = 'dsh-skill-studio:focus-source';

/** The Studio's own source tab occurrence in one Session. */
export interface StudioLayout {
  sourceTab: string;
  sourceAddress: string;
  sourcePane?: string;
  previewTab?: string;
  previewPane?: string;
  syncing: boolean;
}

const STUDIO_LAYOUT_STORAGE_PREFIX = 'dsh.skill-studio.layout.v1.';

/** Restore only tab IDs that still exist with the expected DSH tab kinds. */
export function restoreStudioLayout(
  raw: string | null,
  sessionId: string,
  openTabs: readonly SidebarRightOpenTab[],
): StudioLayout | undefined {
  if (raw === null) return undefined;
  try {
    const value: unknown = JSON.parse(raw);
    if (typeof value !== 'object' || value === null) return undefined;
    const stored = value as Record<string, unknown>;
    if (typeof stored.sourceTab !== 'string') return undefined;
    const source = openTabs.find((tab) => tab.sessionId === sessionId
      && tab.tabId === stored.sourceTab && tab.kind === SOURCE_KIND);
    if (source === undefined) return undefined;
    const preview = typeof stored.previewTab === 'string'
      ? openTabs.find((tab) => tab.sessionId === sessionId
        && tab.tabId === stored.previewTab && tab.kind === TEXT_KIND)
      : undefined;
    return {
      sourceTab: source.tabId,
      sourceAddress: source.contentId,
      ...(typeof stored.sourcePane === 'string' ? { sourcePane: stored.sourcePane } : {}),
      ...(preview === undefined ? {} : { previewTab: preview.tabId }),
      ...(typeof stored.previewPane === 'string' ? { previewPane: stored.previewPane } : {}),
      syncing: false,
    };
  } catch {
    return undefined;
  }
}

/** Persist only Studio-owned occurrence IDs and their native pane hints, never file contents. */
export function serializeStudioLayout(layout: StudioLayout): string {
  return JSON.stringify({
    sourceTab: layout.sourceTab,
    sourceAddress: layout.sourceAddress,
    sourcePane: layout.sourcePane,
    previewTab: layout.previewTab,
    previewPane: layout.previewPane,
  });
}

/** What the source tab reports once it is mounted and on every presentation change. */
export interface SourceReport {
  readonly tabId: string;
  readonly paneId: string;
  readonly contentId: string;
  readonly fullscreen: boolean;
}

/** The Studio entry panel's lifecycle state. */
export type StudioPhase = 'idle' | 'opening' | 'opened' | 'error';

/** What the entry panel shows about the last Studio opening. */
export interface StudioStatus {
  readonly phase: StudioPhase;
  readonly message: string;
  readonly sessionId?: string;
  readonly path?: string;
}

/** The smallest observable store the Home panel subscribes to. */
class StatusStore {
  private value: StudioStatus = { phase: 'idle', message: '' };
  private readonly listeners = new Set<() => void>();
  readonly getSnapshot = (): StudioStatus => this.value;
  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };
  set(value: StudioStatus): void {
    this.value = value;
    for (const listener of [...this.listeners]) listener();
  }
}

/** Resolve one pending wait early; the waiter still handles the timeout. */
interface Pending<T> {
  readonly resolve: (value: T) => void;
  readonly timer: ReturnType<typeof setTimeout>;
}

/** The number of addresses the tab registry may route to Studio; older ones expire. */
const MAX_APPROVED_ADDRESSES = 200;
/** How long the shell may take to mint the on-screen Session's store. */
const MOUNT_TIMEOUT_MS = 4000;
/** How long the source tab may take to mount and report its pane. */
const SOURCE_REPORT_TIMEOUT_MS = 4000;

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * The Studio's bridge between its entry panel, its source tab, and the native
 * right Sidebar. One instance is created per Client plugin lifetime.
 */
export class StudioController {
  private readonly ctx: ClientContext;
  private readonly t: Translate;
  private readonly statusStore = new StatusStore();
  private readonly layouts = new Map<string, StudioLayout>();
  private readonly approved = new Set<string>();
  private readonly reports = new Map<string, SourceReport>();
  private readonly pendingReports = new Map<string, Pending<SourceReport | undefined>[]>();
  private disposed = false;

  constructor(ctx: ClientContext, t: Translate) {
    this.ctx = ctx;
    this.t = t;
  }

  /** The observable the entry panel renders. */
  readonly status = this.statusStore;

  /** Whether the right-Sidebar registry should route this address to Studio. */
  isApproved(address: string): boolean {
    return this.approved.has(address);
  }

  /** Install the preview-follows navigation subscription for the plugin lifetime. */
  install(): void {
    this.ctx.effect(() => {
      const dispose = this.ctx.sidebarRight.openTabs.subscribe(() => { this.syncFromPreview() });
      return () => { this.disposed = true; dispose(); };
    }, 'skill-studio: preview navigation');
  }

  /** Stop pending waiters and forget every Session layout. */
  dispose(): void {
    this.disposed = true;
    for (const waiters of this.pendingReports.values()) {
      for (const waiter of waiters) clearTimeout(waiter.timer);
    }
    this.pendingReports.clear();
    this.layouts.clear();
  }

  /**
   * Read-only diagnostic for acceptance automation; it exposes no writes and no
   * layout store, only the tab identities Studio last observed.
   */
  debugState(): unknown {
    return {
      mounted: this.ctx.sidebarRight.mounted.getSnapshot() ?? null,
      layouts: [...this.layouts.entries()].map(([sessionId, layout]) => ({ sessionId, ...layout })),
      tabs: this.ctx.sidebarRight.openTabs.getSnapshot().map((tab) => ({ ...tab })),
    };
  }

  /**
   * Enter the Session workspace and open one file as Source + official Preview.
   * @param sessionId - the selected Session whose workspace holds the file.
   * @param relativePath - workspace-relative file path.
   */
  async open(sessionId: string, relativePath: string): Promise<void> {
    const status = (phase: StudioPhase, message: string): void => {
      this.statusStore.set({ phase, message, sessionId, path: relativePath });
    };
    status('opening', this.t('status.opening'));
    try {
      const address = sessionFileAddress(sessionId, relativePath);
      this.approve(address);
      // The native right Sidebar only mounts while the Conversation fills the main column.
      this.ctx.layout.selectPanel(null);
      if (!await this.waitForMounted(sessionId)) throw new Error(this.t('error.sessionNotShown'));
      const restored = this.restoreLayout(sessionId);
      if (restored !== undefined) this.layouts.set(sessionId, restored);
      const existing = restored === undefined
        ? this.findSourceTab(sessionId)
        : this.openTabs(sessionId).find((tab) => tab.tabId === restored.sourceTab && tab.kind === SOURCE_KIND);
      if (existing !== undefined) {
        if (!this.layouts.has(sessionId)) {
          const layout: StudioLayout = {
            sourceTab: existing.tabId,
            sourceAddress: existing.contentId,
            syncing: false,
          };
          const currentReport = this.reports.get(sessionId);
          const report = currentReport?.tabId === existing.tabId
            ? currentReport
            : await this.waitForSourceReport(sessionId, existing.tabId);
          if (report?.tabId === existing.tabId) layout.sourcePane = report.paneId;
          this.layouts.set(sessionId, layout);
          this.persistLayout(sessionId, layout);
        }
        await this.navigate(sessionId, address);
        status('opened', '');
        return;
      }
      const before = this.tabIds(sessionId);
      await this.openWithRetry(address);
      const created = this.newTabs(sessionId, before).find((tab) => tab.kind === SOURCE_KIND)
        ?? this.findSourceTab(sessionId);
      if (created === undefined) throw new Error(this.t('error.sourceTabMissing'));
      const layout: StudioLayout = { sourceTab: created.tabId, sourceAddress: address, syncing: false };
      this.layouts.set(sessionId, layout);
      const report = await this.waitForSourceReport(sessionId, created.tabId);
      if (report !== undefined) {
        layout.sourcePane = report.paneId;
        this.reports.set(sessionId, report);
      }
      this.persistLayout(sessionId, layout);
      await this.ensurePreview(sessionId, address);
      status('opened', '');
    } catch (error) {
      this.statusStore.set({ phase: 'error', message: errorMessage(error), sessionId, path: relativePath });
      // Bring the entry panel back so the failure is visible instead of leaving a half-open workspace.
      try { this.ctx.layout.selectPanel(PANEL_ID); } catch { /* the panel may already be selected/removed */ }
    }
  }

  /**
   * Move the Studio-owned Source and Preview tabs to one file.
   * @param sessionId - the Session whose workspace the address belongs to.
   * @param address - the `dsh-resource://file/session/鈥 address.
   */
  async navigate(sessionId: string, address: string): Promise<void> {
    this.approve(address);
    let layout = this.layouts.get(sessionId);
    if (layout === undefined) {
      const existing = this.findSourceTab(sessionId);
      if (existing === undefined) {
        const before = this.tabIds(sessionId);
        await this.openWithRetry(address);
        const created = this.newTabs(sessionId, before)
          .find((tab) => tab.kind === SOURCE_KIND && tab.contentId === address)
          ?? this.findSourceTab(sessionId);
        if (created === undefined) throw new Error(this.t('error.sourceTabMissing'));
        layout = { sourceTab: created.tabId, sourceAddress: address, syncing: false };
        this.layouts.set(sessionId, layout);
        const report = await this.waitForSourceReport(sessionId, created.tabId);
        if (report !== undefined) layout.sourcePane = report.paneId;
        await this.ensurePreview(sessionId, address);
        return;
      }
      layout = { sourceTab: existing.tabId, sourceAddress: existing.contentId, syncing: false };
      const report = this.reports.get(sessionId);
      if (report?.tabId === existing.tabId) layout.sourcePane = report.paneId;
      this.layouts.set(sessionId, layout);
    }

    layout.syncing = true;
    try {
      // Only the Source occurrence recorded by this controller may be replaced.
      const source = this.openTabs(sessionId).find((tab) =>
        tab.tabId === layout.sourceTab && tab.kind === SOURCE_KIND);
      if (source === undefined) {
        const before = this.tabIds(sessionId);
        await this.openWithRetry(address);
        const created = this.newTabs(sessionId, before)
          .find((tab) => tab.kind === SOURCE_KIND && tab.contentId === address)
          ?? this.findSourceTab(sessionId);
        if (created === undefined) throw new Error(this.t('error.sourceTabMissing'));
        layout.sourceTab = created.tabId;
        const report = await this.waitForSourceReport(sessionId, created.tabId);
        if (report !== undefined) layout.sourcePane = report.paneId;
      } else {
        await this.openWithRetry(address, { replaceTab: layout.sourceTab });
      }

      // Preview ownership is independent: never replace an unrelated text tab.
      await this.ensurePreview(sessionId, address);
      layout.sourceAddress = address;
      this.persistLayout(sessionId, layout);
    } finally {
      layout.syncing = false;
    }
  }

  /**
   * Record a mounted source tab; called by the tab body and on presentation changes.
   * @param sessionId - the tab's Session.
   * @param report - its occurrence, pane, address, and presentation.
   */
  reportSource(sessionId: string, report: SourceReport): void {
    if (this.disposed) return;
    this.reports.set(sessionId, report);
    const layout = this.layouts.get(sessionId);
    if (layout?.sourceTab === report.tabId) {
      layout.sourcePane = report.paneId;
      this.persistLayout(sessionId, layout);
    }
    const waiters = this.pendingReports.get(sessionId);
    if (waiters === undefined) return;
    this.pendingReports.delete(sessionId);
    for (const waiter of waiters) {
      clearTimeout(waiter.timer);
      waiter.resolve(report);
    }
  }

  private approve(address: string): void {
    this.approved.add(address);
    if (this.approved.size <= MAX_APPROVED_ADDRESSES) return;
    const oldest = this.approved.values().next().value;
    if (oldest !== undefined) this.approved.delete(oldest);
  }

  private async waitForMounted(sessionId: string): Promise<boolean> {
    if (this.ctx.sidebarRight.mounted.getSnapshot() === sessionId) return true;
    return new Promise<boolean>((resolve) => {
      const started = Date.now();
      const unsubscribe = this.ctx.sidebarRight.mounted.subscribe(() => {
        if (this.ctx.sidebarRight.mounted.getSnapshot() !== sessionId) return;
        clearInterval(timer);
        unsubscribe();
        resolve(true);
      });
      const timer = setInterval(() => {
        if (Date.now() - started > MOUNT_TIMEOUT_MS) {
          clearInterval(timer);
          unsubscribe();
          resolve(this.ctx.sidebarRight.mounted.getSnapshot() === sessionId);
        }
      }, 50);
    });
  }

  private waitForSourceReport(sessionId: string, tabId?: string): Promise<SourceReport | undefined> {
    const current = this.reports.get(sessionId);
    if (current !== undefined && (tabId === undefined || current.tabId === tabId)) {
      return Promise.resolve(current);
    }
    return new Promise<SourceReport | undefined>((resolve) => {
      const waiter: Pending<SourceReport | undefined> = {
        resolve,
        timer: setTimeout(() => {
          const waiters = this.pendingReports.get(sessionId);
          if (waiters !== undefined) this.pendingReports.set(sessionId, waiters.filter((entry) => entry !== waiter));
          const latest = this.reports.get(sessionId);
          resolve(latest !== undefined && (tabId === undefined || latest.tabId === tabId) ? latest : undefined);
        }, SOURCE_REPORT_TIMEOUT_MS),
      };
      const waiters = this.pendingReports.get(sessionId) ?? [];
      waiters.push(waiter);
      this.pendingReports.set(sessionId, waiters);
    });
  }

  /** The store is minted by the seat in the render after the panel changes. */
  private async openWithRetry(address: string, options: Record<string, unknown> = {}): Promise<void> {
    let lastError: unknown;
    for (let attempt = 0; attempt < 40; attempt += 1) {
      try {
        this.ctx.sidebarRight.openResource(address, options);
        return;
      } catch (error) {
        lastError = error;
        const message = errorMessage(error);
        if (message.includes('no tab type') || message.includes('refuses')) throw error;
        await delay(50);
      }
    }
    throw lastError instanceof Error ? lastError : new Error(String(lastError));
  }

  /** Enter fullscreen only after the user activates the Source toolbar control. */
  enterFullscreen(sessionId: string): boolean {
    if (typeof window === 'undefined' || window.innerWidth < 768) return false;
    if (this.reports.get(sessionId)?.fullscreen === true) return false;
    window.dispatchEvent(new CustomEvent(FOCUS_SOURCE_EVENT, { detail: { sessionId } }));
    const target = this.ctx.sidebarRight.commandTarget(document.activeElement);
    if (target === undefined || target.host !== 'dock') return false;
    this.ctx.sidebarRight.toggleFullscreen(target);
    return true;
  }

  private async ensurePreview(sessionId: string, address: string): Promise<void> {
    const layout = this.layouts.get(sessionId);
    if (layout === undefined) return;

    const open = this.openTabs(sessionId);
    const owned = layout.previewTab === undefined
      ? undefined
      : open.find((tab) => tab.tabId === layout.previewTab && tab.kind === TEXT_KIND);
    if (owned !== undefined) {
      await this.openWithRetry(address, { kind: TEXT_KIND, replaceTab: owned.tabId });
      layout.previewTab = owned.tabId;
      this.persistLayout(sessionId, layout);
      return;
    }

    // A missing/closed Preview is recreated. Never adopt or replace another
    // text tab, even if it happens to be the last one in this Session.
    layout.previewTab = undefined;
    const before = new Set(this.tabIds(sessionId));
    const paneId = layout.sourcePane === undefined
      ? this.ctx.sidebarRight.split()
      : this.ctx.sidebarRight.split(layout.sourcePane);
    if (paneId !== undefined) {
      await delay(80);
      const seededGuide = this.tabRecords(sessionId).find((tab) => tab.kind === 'guide' && !before.has(tab.id));
      await this.openWithRetry(address, {
        kind: TEXT_KIND,
        paneId,
        revealIfOpened: false,
        ...(seededGuide === undefined ? {} : { replaceTab: seededGuide.id }),
      });
      layout.previewPane = paneId;
    } else {
      // If the host cannot split, keep a separate Preview tab beside Source.
      await this.openWithRetry(address, { kind: TEXT_KIND, revealIfOpened: false });
    }

    const created = this.newTabs(sessionId, before)
      .find((tab) => tab.kind === TEXT_KIND && tab.contentId === address);
    if (created === undefined) throw new Error(this.t('error.previewTabMissing'));
    layout.previewTab = created.tabId;
    this.persistLayout(sessionId, layout);
  }

  /** Follow navigation from the Studio-owned official Preview tab (native file tree or line reference). */
  private syncFromPreview(): void {
    if (this.disposed) return;
    for (const [sessionId, layout] of this.layouts) {
      if (layout.syncing) continue;
      const open = this.openTabs(sessionId);
      const present = new Set(open.map((tab) => tab.tabId));
      if (!present.has(layout.sourceTab)) {
        this.layouts.delete(sessionId);
        this.forgetLayout(sessionId);
        continue;
      }
      // Only the Preview occurrence created/tracked by this Studio may drive Source.
      const preview = layout.previewTab === undefined
        ? undefined
        : open.find((tab) => tab.tabId === layout.previewTab && tab.kind === TEXT_KIND);
      if (preview === undefined) {
        layout.previewTab = undefined;
        this.persistLayout(sessionId, layout);
        continue;
      }
      if (preview.contentId === layout.sourceAddress) continue;
      layout.syncing = true;
      try {
        this.approve(preview.contentId);
        this.ctx.sidebarRight.openResource(preview.contentId, { replaceTab: layout.sourceTab });
        const source = this.findSourceTab(sessionId);
        if (source !== undefined) layout.sourceTab = source.tabId;
        layout.sourceAddress = preview.contentId;
        this.persistLayout(sessionId, layout);
      } catch {
        // A transient failure leaves the two panes as they are; the next open retries.
      } finally {
        layout.syncing = false;
      }
    }
  }

  private storageKey(sessionId: string): string {
    return STUDIO_LAYOUT_STORAGE_PREFIX + encodeURIComponent(sessionId);
  }

  private restoreLayout(sessionId: string): StudioLayout | undefined {
    if (typeof window === 'undefined') return undefined;
    try {
      return restoreStudioLayout(
        window.localStorage.getItem(this.storageKey(sessionId)),
        sessionId,
        this.openTabs(sessionId),
      );
    } catch {
      return undefined;
    }
  }

  private persistLayout(sessionId: string, layout: StudioLayout): void {
    if (typeof window === 'undefined') return;
    try {
      window.localStorage.setItem(this.storageKey(sessionId), serializeStudioLayout(layout));
    } catch {
      // Storage can be unavailable in a restricted profile; the in-memory layout still works.
    }
  }

  private forgetLayout(sessionId: string): void {
    if (typeof window === 'undefined') return;
    try {
      window.localStorage.removeItem(this.storageKey(sessionId));
    } catch {
      // The Session's native tabs remain usable even when storage is unavailable.
    }
  }

  private tabRecords(sessionId: string): readonly TabRecord[] {
    try {
      return this.ctx.sidebarRight.tabsIn(sessionId);
    } catch {
      return [];
    }
  }

  private tabIds(sessionId: string): Set<string> {
    return new Set(this.tabRecords(sessionId).map((tab) => tab.id));
  }

  private openTabs(sessionId: string): readonly SidebarRightOpenTab[] {
    return this.ctx.sidebarRight.openTabs.getSnapshot().filter((tab) => tab.sessionId === sessionId);
  }

  private newTabs(sessionId: string, before: ReadonlySet<string>): readonly SidebarRightOpenTab[] {
    return this.openTabs(sessionId).filter((tab) => !before.has(tab.tabId));
  }

  private findSourceTab(sessionId: string): SidebarRightOpenTab | undefined {
    return this.openTabs(sessionId).filter((tab) => tab.kind === SOURCE_KIND).at(-1);
  }


}

