/**
 * Client half of the SKILL Studio bundle.
 *
 * Registers the left-navigation icon (`sidebar.panellist`) and the global main
 * panel (`main`, keyed by the same id) through the public DSH Slot API. Clicking
 * the icon selects the already-registered panel; repeated clicks reuse it.
 */
import * as React from 'react';
import en from '../../locale/en.json';
import zh from '../../locale/zh.json';
import { StudioMark } from './icons.tsx';
import { StudioPanel } from './Studio.tsx';
import type { ClientContext, Translate } from './dsh-types.ts';

/** Stable panel id shared by the navigation row and the keyed main panel. */
export const PANEL_ID = 'dsh-skill-studio';
const LOCALE_NAMESPACE = 'skillStudio';

export const name = 'skill-studio-client';
export const inject = ['slots', 'uiSession', 'remote', 'remote.workspaceFiles', 'locale'];

/** The left-navigation glyph: the repository's Studio mark at the host's 20px size. */
export function StudioIcon(): React.ReactElement {
  return React.createElement(StudioMark, { size: 20 });
}

/** Register Studio's navigation entry and main panel for this Client run. */
export function apply(ctx: ClientContext): void {
  let t: Translate | undefined;
  try {
    ctx.effect(() => ctx.locale.register(LOCALE_NAMESPACE, 'en', en), 'skill-studio: English copy');
    ctx.effect(() => ctx.locale.register(LOCALE_NAMESPACE, 'zh', zh), 'skill-studio: Chinese copy');
    t = ctx.locale.bind(LOCALE_NAMESPACE);
  } catch (error) {
    // A locale registration failure must not hide the read-only workbench.
    console.error('[skill-studio] locale setup failed; using the bundled English fallback', error);
  }

  const remote = ctx.remote.workspaceFiles;
  const authorSession = ctx.uiSession.adapter.current;

  ctx.effect(() => ctx.slots.inject('main', () => ctx.slots.register({
    name: 'main',
    key: PANEL_ID,
    locale: LOCALE_NAMESPACE,
    inject: () => ({
      hooks: { authorSession },
      remote,
      ...(t === undefined ? {} : { t }),
    }),
  }, StudioPanel as never)), 'skill-studio: main panel');

  ctx.effect(() => ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
    name: 'sidebar.panellist',
    id: PANEL_ID,
    order: 20,
    label: 'SKILL Studio',
    locale: LOCALE_NAMESPACE,
  }, StudioIcon as never)), 'skill-studio: navigation entry');
}
