/**
 * Client half of the SKILL Studio bundle.
 *
 * Entries and surfaces are native DSH extension points:
 * - one left-navigation row + keyed global `main` panel for the Studio entry,
 * - one right-Sidebar tab type (CodeMirror Source) and its chip title,
 * - the official Workspace files navigator rendered inside the Source tab,
 * - the official Document Preview tab for Preview.
 *
 * The Studio adds no layout system, no Markdown renderer, and no file browser.
 */
import * as React from 'react';
import en from '../../locale/en.json';
import zh from '../../locale/zh.json';
import { fileNameOf } from './file-address.ts';
import { StudioMark } from './icons.tsx';
import { SourceTab } from './SourceTab.tsx';
import { StudioHome } from './StudioHome.tsx';
import { STUDIO_CSS } from './styles.ts';
import { bindTranslator } from './translate.ts';
import {
  PANEL_ID,
  SOURCE_ID,
  SOURCE_KIND,
  StudioController,
} from './studio.ts';
import type {
  ClientContext,
  ClientPluginModule,
  Translate,
  UseTabInfo,
} from './dsh-types.ts';

const LOCALE_NAMESPACE = 'skillStudio';

export const name = 'skill-studio-client';
export const inject = [
  'slots',
  'layout',
  'locale',
  'uiSession',
  'remote',
  'remote.workspaceFiles',
  'sidebarRight',
  'sidebarRightTabs',
];

/** The left-navigation glyph: the shared Studio mark at the host's requested size. */
function StudioIcon(props: { readonly size?: number; readonly active?: boolean }): React.ReactElement {
  return React.createElement(StudioMark, { size: props.size ?? 20 });
}

/** The Source tab's chip: the same mark at the chip's 16px icon slot, then the file name. */
function SourceTitle(props: { readonly useTabInfo?: UseTabInfo }): React.ReactElement {
  const info = typeof props.useTabInfo === 'function' ? props.useTabInfo() : undefined;
  const title = info?.tab.title ?? 'Source';
  return React.createElement('span', {
    style: { display: 'inline-flex', alignItems: 'center', gap: 6, minWidth: 0 },
  }, React.createElement(StudioMark, { size: 16 }), React.createElement('span', {
    style: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  }, title));
}

/**
 * Register Studio's native entry, tab type, and surfaces for this Client run.
 * @param ctx - the Client context carrying the Slot, layout, locale, and right-Sidebar services.
 */
export function apply(ctx: ClientContext): void {
  let t: Translate = bindTranslator(undefined, en);
  try {
    ctx.effect(() => ctx.locale.register(LOCALE_NAMESPACE, 'en', en), 'skill-studio: English copy');
    ctx.effect(() => ctx.locale.register(LOCALE_NAMESPACE, 'zh', zh), 'skill-studio: Chinese copy');
    const bound = ctx.locale.bind(LOCALE_NAMESPACE);
    t = (key, params) => {
      try {
        const value = bound(key);
        if (value.length > 0 && value !== key) return value;
      } catch {
        // Fall through to the bundled dictionary.
      }
      return bindTranslator(undefined, en)(key, params);
    };
  } catch (error) {
    // A locale registration failure must not hide the read-only Studio.
    console.error('[skill-studio] locale setup failed; using the bundled English fallback', error);
  }

  const remote = ctx.remote.workspaceFiles;
  const controller = new StudioController(ctx, t);
  controller.install();
  // Read-only acceptance diagnostic (no write surface).
  (window as unknown as { __dshSkillStudio?: unknown }).__dshSkillStudio = { controller };

  ctx.effect(() => () => { controller.dispose(); }, 'skill-studio: controller');

  // Stage one: the right-Sidebar tab type Studio's Source tabs belong to.
  ctx.effect(() => ctx.sidebarRightTabs.register({
    id: SOURCE_ID,
    kind: SOURCE_KIND,
    // A file address is claimed by Studio only when Studio itself opened it, so the
    // official Document Preview keeps every other Markdown/JSON/YAML open.
    patterns: ['dsh-resource://file/[\\s\\S]+'],
    priority: 'extension',
    canOpen: (address) => controller.isApproved(address),
    title: (address) => fileNameOf(address),
  }), 'skill-studio: source tab type');

  // Stage two: the body and the chip title, keyed by the same implementation id.
  ctx.effect(() => ctx.slots.inject('sidebar.right.pane.tab', () => ctx.slots.register({
    name: 'sidebar.right.pane.tab',
    key: SOURCE_ID,
    inject: () => ({ controller, remote, t }),
  }, SourceTab as never)), 'skill-studio: source tab body');
  ctx.effect(() => ctx.slots.inject('sidebar.right.pane.tab.title', () => ctx.slots.register({
    name: 'sidebar.right.pane.tab.title',
    key: SOURCE_ID,
  }, SourceTitle as never)), 'skill-studio: source tab title');

  // Entry: the left-navigation row and its keyed global main panel.
  ctx.effect(() => ctx.slots.inject('main', () => ctx.slots.register({
    name: 'main',
    key: PANEL_ID,
    locale: LOCALE_NAMESPACE,
    inject: () => ({
      controller,
      remote,
      t,
      hooks: { authorSession: ctx.uiSession.adapter.current },
    }),
  }, StudioHome as never)), 'skill-studio: entry panel');
  ctx.effect(() => ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
    name: 'sidebar.panellist',
    id: PANEL_ID,
    order: 20,
    label: 'SKILL Studio',
    locale: LOCALE_NAMESPACE,
  }, StudioIcon as never)), 'skill-studio: navigation row');
}

// The style element Studio renders inside its own surfaces; exported for the
// build check and kept out of the module's registration path on purpose.
export { STUDIO_CSS };

export type { ClientPluginModule };
