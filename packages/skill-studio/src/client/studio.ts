/**
 * Studio's host model over the native right Sidebar.
 *
 * The Studio is not a second layout: the Source tab and the official Document
 * Preview tab live in the right Sidebar's native dock/tab surface. This module
 * only orchestrates the native operations 鈥?open a resource tab, split the
 * pane, replace the seeded guide with the official `text` preview, present the
 * panel fullscreen, and keep the two panes on the same file when the official
 * preview navigates on its own. Every operation goes through `ctx.sidebarRight`
 * and `ctx.layout`; no layout snapshot is read or rebuilt here.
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

/** Event the source tab listens for when Studio needs its editor focused (for the fullscreen target contract). */
export const FOCUS_SOURCE_EVENT = 'dsh-skill-studio:focus-source';

/** The Studio's own source tab occurrence in one Session. */
interface StudioLayout {
  sourceTab: string;
  sourceAddress: string;
  sourcePane?: string;
  previewTab?: string;
  previewPane?: string;
  syncing: boolean;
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
  private readonly statusStore = new StatusStore();
  private readonly layouts = new Map<string, StudioLayout>();
  private readonly approved = new Set<string>();
  private readonly reports = new Map<string, SourceReport>();
  private readonly pendingReports = new Map<string, Pending<SourceReport>[]>();
  private disposed = false;

  constructor(
    private readonly ctx: ClientContext,
    private readonly t: Translate,
  ) {}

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
      const existing = this.findSourceTab(sessionId);
      if (existing !== undefined) {
        await this.navigate(sessionId, address);
        await this.presentFullscreen(sessionId);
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
      const report = await this.waitForSourceReport(sessionId).catch(() => undefined);
      if (report !== undefined) {
        layout.sourcePane = report.paneId;
        this.reports.set(sessionId, report);
      }
      await this.presentFullscreen(sessionId);
      await this.ensurePreview(sessionId, address);
      status('opened', '');
    } catch (error) {
      this.statusStore.set({ phase: 'error', message: errorMessage(error), sessionId, path: relativePath });
      // Bring the entry panel back so the failure is visible instead of leaving a half-open workspace.
      try { this.ctx.layout.selectPanel(PANEL_ID); } catch { /* the panel may already be selected/removed */ }
    }
  }

  /**
   * Follow one navigation of the Studio's source pane: update both panes.
   * @param sessionId - the Session whose workspace the address belongs to.
   * @param address - the `dsh-resource://file/session/鈥 address.
   */
  async navigate(sessionId: string, address: string): Promise<void> {
    const layout = this.layouts.get(sessionId);
    this.approve(address);
    if (layout === undefined) {
      await this.openWithRetry(address);
      this.layouts.set(sessionId, {
        sourceTab: this.findSourceTab(sessionId)?.tabId ?? '',
        sourceAddress: address,
        syncing: false,
      });
      return;
    }
    layout.syncing = true;
    try {
      // Source first: replacing the current source tab keeps the pane and its position.
      const currentSource = this.findSourceTab(sessionId);
      if (currentSource === undefined) await this.openWithRetry(address);
      else await this.openWithRetry(address, { replaceTab: currentSource.tabId });
      const source = this.findSourceTab(sessionId);
      if (source !== undefined) layout.sourceTab = source.tabId;
      // Then the official preview, always claimed as the `text` type, never as Studio's Source type.
      const preview = this.findTextTab(sessionId);
      if (preview === undefined) {
        await this.ensurePreview(sessionId, address);
      } else {
        await this.openWithRetry(address, { kind: TEXT_KIND, replaceTab: preview.tabId });
        const nextPreview = this.findTextTab(sessionId);
        layout.previewTab = nextPreview?.tabId;
      }
      layout.sourceAddress = address;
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

  private waitForSourceReport(sessionId: string): Promise<SourceReport> {
    return new Promise<SourceReport>((resolve) => {
      const waiter: Pending<SourceReport> = {
        resolve,
        timer: setTimeout(() => {
          const waiters = this.pendingReports.get(sessionId);
          if (waiters !== undefined) this.pendingReports.set(sessionId, waiters.filter((entry) => entry !== waiter));
          resolve(this.reports.get(sessionId) as SourceReport);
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

  private async presentFullscreen(sessionId: string): Promise<void> {
    if (typeof window === 'undefined' || window.innerWidth < 768) return;
    if (this.reports.get(sessionId)?.fullscreen === true) return;
    window.dispatchEvent(new CustomEvent(FOCUS_SOURCE_EVENT, { detail: { sessionId } }));
    await delay(120);
    const target = this.ctx.sidebarRight.commandTarget(document.activeElement);
    if (target === undefined || target.host !== 'dock') return;
    this.ctx.sidebarRight.toggleFullscreen(target);
    // The presentation change commits a store action; the docking kit re-measures the panes after that render.
    await delay(450);
  }

  private async ensurePreview(sessionId: string, address: string): Promise<void> {
    const layout = this.layouts.get(sessionId);
    if (layout === undefined) return;
    const existing = this.findTextTab(sessionId);
    if (existing !== undefined) {
      await this.openWithRetry(address, { kind: TEXT_KIND, replaceTab: existing.tabId });
      const preview = this.findTextTab(sessionId);
      if (preview !== undefined) layout.previewTab = preview.tabId;
      return;
    }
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
        ...(seededGuide === undefined ? {} : { replaceTab: seededGuide.id }),
      });
      layout.previewPane = paneId;
    } else {
      // No room for a second pane: keep the official preview as a tab beside Source.
      await this.openWithRetry(address, { kind: TEXT_KIND });
    }
    const preview = this.findTextTab(sessionId);
    if (preview !== undefined) layout.previewTab = preview.tabId;
  }

  /** Follow the official preview when it navigates on its own (its navigator, a file link, or a line reference). */
  private syncFromPreview(): void {
    if (this.disposed) return;
    for (const [sessionId, layout] of this.layouts) {
      if (layout.syncing) continue;
      const open = this.openTabs(sessionId);
      const present = new Set(open.map((tab) => tab.tabId));
      if (!present.has(layout.sourceTab)) {
        this.layouts.delete(sessionId);
        continue;
      }
      const texts = open.filter((tab) => tab.kind === TEXT_KIND);
      const tracked = layout.previewTab === undefined
        ? undefined
        : texts.find((tab) => tab.tabId === layout.previewTab);
      const preview = tracked ?? texts.at(-1);
      if (preview === undefined) {
        layout.previewTab = undefined;
        continue;
      }
      layout.previewTab = preview.tabId;
      if (preview.contentId === layout.sourceAddress) continue;
      layout.syncing = true;
      try {
        this.approve(preview.contentId);
        this.ctx.sidebarRight.openResource(preview.contentId, { replaceTab: layout.sourceTab });
        const source = this.findSourceTab(sessionId);
        if (source !== undefined) layout.sourceTab = source.tabId;
        layout.sourceAddress = preview.contentId;
      } catch {
        // A transient failure leaves the two panes as they are; the next open retries.
      } finally {
        layout.syncing = false;
      }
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

  private findTextTab(sessionId: string): SidebarRightOpenTab | undefined {
    return this.openTabs(sessionId).filter((tab) => tab.kind === TEXT_KIND).at(-1);
  }
}

