import assert from 'node:assert/strict';
import test from 'node:test';
import {
  StudioController,
  SOURCE_KIND,
  restoreStudioLayout,
  serializeStudioLayout,
} from '../src/client/studio.ts';
import type { ClientContext, SidebarRightOpenTab, TabRecord } from '../src/client/dsh-types.ts';

const SESSION = 'session-1';
const SKILL = 'dsh-resource://file/session/session-1/.agents/skills/echo/SKILL.md';
const README = 'dsh-resource://file/session/session-1/README.md';
const NEXT_FILE = 'dsh-resource://file/session/session-1/references/profile.md';

interface LayoutState {
  sourceTab: string;
  sourceAddress: string;
  sourcePane?: string;
  previewTab?: string;
  previewPane?: string;
  syncing: boolean;
}

interface ControllerInternals {
  readonly layouts: Map<string, LayoutState>;
  ensurePreview(sessionId: string, address: string): Promise<void>;
  syncFromPreview(): void;
}

function harness(initial: SidebarRightOpenTab[]) {
  let tabs = [...initial];
  let nextId = 0;
  const calls: Array<{ address: string; options: Record<string, unknown> }> = [];
  const context = {
    sidebarRight: {
      mounted: { getSnapshot: () => SESSION, subscribe: () => () => {} },
      openTabs: { getSnapshot: () => tabs, subscribe: () => () => {} },
      tabsIn: (): readonly TabRecord[] => tabs.map((tab) => ({
        id: tab.tabId,
        kind: tab.kind,
        contentId: tab.contentId,
        title: tab.contentId,
      })),
      split: () => 'studio-preview-pane',
      openResource: (address: string, options: Record<string, unknown> = {}) => {
        calls.push({ address, options });
        if (typeof options.replaceTab === 'string') {
          tabs = tabs.map((tab) => tab.tabId === options.replaceTab
            ? { ...tab, contentId: address, kind: typeof options.kind === 'string' ? options.kind : tab.kind }
            : tab);
          return;
        }
        tabs = [...tabs, {
          sessionId: SESSION,
          tabId: `created-${++nextId}`,
          kind: typeof options.kind === 'string' ? options.kind : 'text',
          contentId: address,
        }];
      },
      commandTarget: () => undefined,
      toggleFullscreen: () => {},
    },
  } as unknown as ClientContext;
  const controller = new StudioController(context, (key) => key);
  return {
    controller,
    internals: controller as unknown as ControllerInternals,
    calls,
    tabs: () => tabs,
  };
}

function tab(tabId: string, kind: string, contentId: string): SidebarRightOpenTab {
  return { sessionId: SESSION, tabId, kind, contentId };
}


test('restores and reuses the exact Studio Preview occurrence after a page reload', async () => {
  const source = tab('studio-source', SOURCE_KIND, SKILL);
  const studioPreview = tab('studio-preview', 'text', SKILL);
  const newerUserTab = tab('user-latest', 'text', README);
  const stored = serializeStudioLayout({
    sourceTab: source.tabId,
    sourceAddress: SKILL,
    sourcePane: 'studio-source-pane',
    previewTab: studioPreview.tabId,
    previewPane: 'studio-preview-pane',
    syncing: false,
  });
  const h = harness([source, studioPreview, newerUserTab]);
  const restored = restoreStudioLayout(stored, SESSION, h.tabs());
  assert.ok(restored);
  h.internals.layouts.set(SESSION, restored);

  await h.internals.ensurePreview(SESSION, SKILL);

  assert.equal(h.internals.layouts.get(SESSION)?.sourceTab, source.tabId);
  assert.equal(h.internals.layouts.get(SESSION)?.previewTab, studioPreview.tabId);
  assert.equal(h.calls.length, 1);
  assert.equal(h.calls[0]?.options.replaceTab, studioPreview.tabId);
  assert.equal(h.tabs().length, 3);
  assert.equal(h.tabs().find((item) => item.tabId === 'user-latest')?.contentId, README);
});

test('restoring after Preview closes never adopts another Session text tab', () => {
  const source = tab('studio-source', SOURCE_KIND, SKILL);
  const userTab = tab('user-latest', 'text', README);
  const stored = serializeStudioLayout({
    sourceTab: source.tabId,
    sourceAddress: SKILL,
    sourcePane: 'studio-source-pane',
    previewTab: 'closed-preview',
    previewPane: 'closed-preview-pane',
    syncing: false,
  });

  const restored = restoreStudioLayout(stored, SESSION, [source, userTab]);

  assert.equal(restored?.sourceTab, source.tabId);
  assert.equal(restored?.previewTab, undefined);
  assert.equal(restored?.previewPane, 'closed-preview-pane');
});

test('creating Studio Preview never replaces an unrelated user text tab', async () => {
  const source = tab('studio-source', SOURCE_KIND, SKILL);
  const userPreview = tab('user-readme', 'text', README);
  const h = harness([source, userPreview]);
  h.internals.layouts.set(SESSION, {
    sourceTab: source.tabId,
    sourceAddress: source.contentId,
    sourcePane: 'studio-source-pane',
    syncing: false,
  });

  await h.internals.ensurePreview(SESSION, SKILL);

  assert.equal(h.tabs().some((item) => item.tabId === 'user-readme' && item.contentId === README), true);
  assert.equal(h.tabs().filter((item) => item.kind === 'text').length, 2);
  assert.equal(h.calls.length, 1);
  const createPreview = h.calls[0];
  assert.ok(createPreview);
  assert.equal(createPreview.address, SKILL);
  assert.equal(createPreview.options.kind, 'text');
  assert.equal(createPreview.options.paneId, 'studio-preview-pane');
  assert.equal(createPreview.options.revealIfOpened, false);
  assert.equal(createPreview.options.replaceTab, undefined);
  assert.equal(h.internals.layouts.get(SESSION)?.previewTab, 'created-1');
});

test('only the tracked Studio Preview drives Source when another text tab is newer', () => {
  const source = tab('studio-source', SOURCE_KIND, SKILL);
  const userPreview = tab('user-readme', 'text', README);
  const studioPreview = tab('studio-preview', 'text', NEXT_FILE);
  const h = harness([source, userPreview, studioPreview]);
  h.internals.layouts.set(SESSION, {
    sourceTab: source.tabId,
    sourceAddress: SKILL,
    previewTab: studioPreview.tabId,
    sourcePane: 'studio-source-pane',
    previewPane: 'studio-preview-pane',
    syncing: false,
  });

  h.internals.syncFromPreview();

  assert.equal(h.calls.length, 1);
  const followPreview = h.calls[0];
  assert.ok(followPreview);
  assert.equal(followPreview.address, NEXT_FILE);
  assert.equal(followPreview.options.replaceTab, 'studio-source');
  assert.equal(h.tabs().find((item) => item.tabId === 'studio-source')?.contentId, NEXT_FILE);
  assert.equal(h.tabs().find((item) => item.tabId === 'user-readme')?.contentId, README);
});

test('a closed Studio Preview does not fall back to the last ordinary text tab', () => {
  const source = tab('studio-source', SOURCE_KIND, SKILL);
  const userPreview = tab('user-readme', 'text', README);
  const h = harness([source, userPreview]);
  h.internals.layouts.set(SESSION, {
    sourceTab: source.tabId,
    sourceAddress: SKILL,
    previewTab: 'closed-studio-preview',
    sourcePane: 'studio-source-pane',
    syncing: false,
  });

  h.internals.syncFromPreview();

  assert.equal(h.calls.length, 0);
  assert.equal(h.internals.layouts.get(SESSION)?.previewTab, undefined);
  assert.equal(h.tabs().find((item) => item.tabId === 'studio-source')?.contentId, SKILL);
  assert.equal(h.tabs().find((item) => item.tabId === 'user-readme')?.contentId, README);
});
