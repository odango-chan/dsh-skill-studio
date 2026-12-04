/**
 * The SKILL Studio panel: native Bundle entry, Session/Workspace binding, the
 * two-column Source/Preview workbench, and the read-only interaction states.
 */
import * as React from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import en from '../../locale/en.json';
import {
  normalizeRelativePath,
  normalizeWorkspaceRoot,
  refusalKey,
  relativeFromWorkspaceAbsolute,
  toWorkspaceAbsolutePath,
  type PathRefusal,
} from '../shared/paths.ts';
import type {
  RenderFactorySlot,
  Translate,
  UseAuthorSession,
  UseSessions,
} from './dsh-types.ts';
import { BackIcon, CloseIcon, FolderIcon, RetryIcon, StudioMark } from './icons.tsx';
import { MarkdownPreview } from './MarkdownPreview.tsx';
import { STUDIO_CSS } from './styles.ts';
import {
  discoverSkills,
  errorMessage,
  listWorkspaceDirectory,
  readWorkspaceDocument,
  type DocumentIdentity,
  type SkillDiscovery,
  type SkillSummary,
  type WorkspaceDocument,
  type WorkspaceFilesRemote,
} from './workspace.ts';

/** Props the Client slot passes to the main-panel component. */
export interface StudioPanelProps {
  readonly useAuthorSession?: UseAuthorSession;
  readonly useSessions?: UseSessions;
  readonly renderFactorySlot?: RenderFactorySlot;
  readonly remote?: WorkspaceFilesRemote;
  readonly t?: Translate;
  readonly [key: string]: unknown;
}

/** The stable standard-prop fallbacks keep hook order unconditional. */
const noAuthorSession = (() => undefined) as unknown as UseAuthorSession;
const noSessions = (() => undefined) as unknown as UseSessions;

const MAX_HISTORY = 50;
const MIN_SPLIT = 22;
const MAX_SPLIT = 78;

type DocumentState =
  | { readonly status: 'idle' }
  | { readonly status: 'loading'; readonly relativePath: string }
  | { readonly status: 'ready'; readonly document: WorkspaceDocument }
  | { readonly status: 'error'; readonly relativePath: string; readonly message: string; readonly code?: string };

interface Notice {
  readonly kind: 'error' | 'info';
  readonly text: string;
}

interface TreeDirectoryState {
  readonly loading?: boolean;
  readonly failure?: string;
  readonly truncated?: boolean;
}

interface TreeEntryView {
  readonly name: string;
  readonly type: 'file' | 'directory' | 'other';
  readonly relativePath: string;
  readonly absolutePath: string;
}

type SkillsState =
  | { readonly status: 'loading' }
  | { readonly status: 'ready'; readonly value: SkillDiscovery }
  | { readonly status: 'error'; readonly message: string };

/** Translate with a bundled English fallback so an older locale host still renders labels. */
function useTranslate(t: Translate | undefined): Translate {
  return useMemo(() => {
    const fallback: Translate = (key, params) => interpolate(lookup(en, key) ?? key, params);
    if (t === undefined) return fallback;
    return (key, params) => {
      let value = '';
      try {
        value = t(key);
      } catch {
        value = '';
      }
      if (value.length === 0 || value === key) value = lookup(en, key) ?? key;
      return interpolate(value, params);
    };
  }, [t]);
}

function lookup(dictionary: unknown, key: string): string | undefined {
  let current: unknown = dictionary;
  for (const part of key.split('.')) {
    if (current === null || typeof current !== 'object') return undefined;
    current = (current as Record<string, unknown>)[part];
  }
  return typeof current === 'string' ? current : undefined;
}

function interpolate(template: string, params?: Record<string, string | number>): string {
  if (params === undefined) return template;
  return template.replace(/\{(\w+)\}/g, (match, name: string) => {
    const value = params[name];
    return value === undefined ? match : String(value);
  });
}

/** The root frame shared by every Studio state. */
function StudioShell(props: {
  readonly t: Translate;
  readonly children?: React.ReactNode;
  readonly actions?: React.ReactNode;
  readonly state?: string;
}): React.ReactElement {
  return React.createElement('section', {
    className: 'dss-root',
    'data-dsh-skill-studio': true,
    'data-dsh-skill-studio-state': props.state ?? 'ready',
    'aria-label': props.t('ui.title'),
  },
  React.createElement('style', null, STUDIO_CSS),
  React.createElement('header', { className: 'dss-header' },
    React.createElement('div', { className: 'dss-brand' },
      React.createElement(StudioMark, { size: 20 }),
      React.createElement('div', { className: 'dss-brand-text' },
        React.createElement('h1', { className: 'dss-title' }, props.t('ui.title')),
        React.createElement('p', { className: 'dss-subtitle' }, props.t('ui.subtitle')))),
    props.actions === undefined ? null : React.createElement('div', { className: 'dss-header-actions' }, props.actions)),
  props.children);
}

/** Main-panel entry point: bind the Session, then hand the Workspace to the workbench. */
export function StudioPanel(props: StudioPanelProps): React.ReactElement {
  const t = useTranslate(props.t);
  const useAuthorSession = props.useAuthorSession ?? noAuthorSession;
  const useSessions = props.useSessions ?? noSessions;
  const sessionId = useAuthorSession((session) => session?.key);
  const cwd = useSessions((snapshot) => (sessionId ? snapshot.byId[sessionId]?.cwd : undefined));
  const renderFactorySlot = props.renderFactorySlot;
  const remote = props.remote;

  if (remote === undefined || renderFactorySlot === undefined) {
    return React.createElement(StudioShell, { t, state: 'unbound' },
      React.createElement('div', { className: 'dss-empty' },
        React.createElement('h2', { className: 'dss-empty-title' }, t('ui.title')),
        React.createElement('p', { className: 'dss-hint' }, t('ui.servicesUnavailable'))));
  }

  if (sessionId === undefined || sessionId === null || typeof sessionId !== 'string' || sessionId.length === 0) {
    return React.createElement(StudioShell, { t, state: 'no-session' },
      React.createElement('div', { className: 'dss-empty' },
        React.createElement('h2', { className: 'dss-empty-title' }, t('ui.selectFile')),
        React.createElement('p', { className: 'dss-hint' }, t('ui.noSession'))));
  }

  if (typeof cwd !== 'string' || cwd.length === 0) {
    return React.createElement(StudioShell, { t, state: 'no-workspace' },
      React.createElement('div', { className: 'dss-empty' },
        React.createElement('h2', { className: 'dss-empty-title' }, t('ui.selectFile')),
        React.createElement('p', { className: 'dss-hint' }, t('ui.noWorkspace'))));
  }

  return React.createElement(StudioWorkspace, {
    key: sessionId + '\u0000' + cwd,
    sessionId,
    cwd,
    remote,
    renderFactorySlot,
    t,
  });
}

interface StudioWorkspaceProps {
  readonly sessionId: string;
  readonly cwd: string;
  readonly remote: WorkspaceFilesRemote;
  readonly renderFactorySlot: RenderFactorySlot;
  readonly t: Translate;
}

/** The Workspace-bound read-only workbench. */
export function StudioWorkspace(props: StudioWorkspaceProps): React.ReactElement {
  const { sessionId, cwd, remote, renderFactorySlot, t } = props;
  const root = useMemo(() => normalizeWorkspaceRoot(cwd), [cwd]);

  const [selection, setSelection] = useState<string | null>(null);
  const [navigation, setNavigation] = useState<{ entries: readonly string[]; index: number }>({
    entries: [],
    index: -1,
  });
  const [document, setDocument] = useState<DocumentState>({ status: 'idle' });
  const [retryNonce, setRetryNonce] = useState(0);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [split, setSplit] = useState(50);
  const [dragging, setDragging] = useState(false);
  const [skills, setSkills] = useState<SkillsState>({ status: 'loading' });

  const [filesOpen, setFilesOpen] = useState(false);
  const [treeLevels, setTreeLevels] = useState<Record<string, readonly TreeEntryView[]>>({});
  const [treeExpanded, setTreeExpanded] = useState<readonly string[]>([]);
  const [treeStates, setTreeStates] = useState<Record<string, TreeDirectoryState>>({});

  const bodyRef = useRef<HTMLDivElement>(null);
  const sourceRef = useRef<HTMLElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const requestToken = useRef(0);
  const prefetchedRef = useRef<WorkspaceDocument | null>(null);
  const linkControllerRef = useRef<AbortController | null>(null);
  const treeLoadedRef = useRef(false);
  const treeControllers = useRef(new Map<string, AbortController>());

  const normalizedRoot = root;

  // Read the selected document; the selection token and the AbortController
  // together make a late answer for A unable to overwrite B or another Session.
  useEffect(() => {
    if (selection === null) {
      setDocument({ status: 'idle' });
      return undefined;
    }
    const prefetched = prefetchedRef.current;
    if (prefetched !== null
      && prefetched.identity.sessionId === sessionId
      && prefetched.identity.root === normalizedRoot
      && prefetched.identity.relativePath === selection) {
      prefetchedRef.current = null;
      setDocument({ status: 'ready', document: prefetched });
      return undefined;
    }
    const token = requestToken.current + 1;
    requestToken.current = token;
    const controller = new AbortController();
    setDocument({ status: 'loading', relativePath: selection });
    readWorkspaceDocument(remote, sessionId, normalizedRoot, selection, controller.signal).then(
      (value) => {
        if (controller.signal.aborted || requestToken.current !== token) return;
        if (!sameDocument(value.identity, sessionId, normalizedRoot, selection)) return;
        setDocument({ status: 'ready', document: value });
      },
      (error: unknown) => {
        if (controller.signal.aborted || requestToken.current !== token) return;
        const failure = error as { code?: unknown };
        setDocument({
          status: 'error',
          relativePath: selection,
          message: errorMessage(error),
          ...(typeof failure.code === 'string' ? { code: failure.code } : {}),
        });
      },
    );
    return () => controller.abort();
  }, [remote, sessionId, normalizedRoot, selection, retryNonce]);

  // Discover Skills once per Session/Workspace for the empty state.
  useEffect(() => {
    const controller = new AbortController();
    setSkills({ status: 'loading' });
    discoverSkills(remote, sessionId, normalizedRoot, controller.signal).then(
      (value) => {
        if (!controller.signal.aborted) setSkills({ status: 'ready', value });
      },
      (error: unknown) => {
        if (!controller.signal.aborted) setSkills({ status: 'error', message: errorMessage(error) });
      },
    );
    return () => controller.abort();
  }, [remote, sessionId, normalizedRoot]);

  // Release every pending read and directory listing when the Workspace unmounts.
  useEffect(() => () => {
    linkControllerRef.current?.abort();
    for (const controller of treeControllers.current.values()) controller.abort();
    treeControllers.current.clear();
  }, []);

  const openFile = useCallback((path: string, options?: { readonly push?: boolean }) => {
    let relative: string;
    try {
      relative = normalizeRelativePath(path);
    } catch (error) {
      setNotice({ kind: 'error', text: errorMessage(error) });
      return;
    }
    setNotice(null);
    setSelection(relative);
    setNavigation((previous) => {
      if (options?.push === false || previous.entries[previous.index] === relative) return previous;
      const entries = [...previous.entries.slice(0, previous.index + 1), relative].slice(-MAX_HISTORY);
      return { entries, index: entries.length - 1 };
    });
  }, []);

  const focusSource = useCallback(() => {
    requestAnimationFrame(() => sourceRef.current?.focus());
  }, []);

  const goBack = useCallback(() => {
    if (navigation.index <= 0) return;
    const index = navigation.index - 1;
    const target = navigation.entries[index];
    if (target === undefined) return;
    setNotice(null);
    setSelection(target);
    setNavigation({ entries: navigation.entries, index });
  }, [navigation]);

  const openReference = useCallback((relativePath: string) => {
    let target: string;
    try {
      target = normalizeRelativePath(relativePath);
    } catch (error) {
      setNotice({ kind: 'error', text: errorMessage(error) });
      return;
    }
    linkControllerRef.current?.abort();
    const controller = new AbortController();
    linkControllerRef.current = controller;
    readWorkspaceDocument(remote, sessionId, normalizedRoot, target, controller.signal).then(
      (value) => {
        if (controller.signal.aborted) return;
        if (!sameDocument(value.identity, sessionId, normalizedRoot, target)) return;
        prefetchedRef.current = value;
        openFile(value.identity.relativePath);
        focusSource();
      },
      (error: unknown) => {
        if (controller.signal.aborted) return;
        setNotice({
          kind: 'error',
          text: `${t('ui.linkMissing')} ${target} — ${errorMessage(error)}`,
        });
      },
    );
  }, [remote, sessionId, normalizedRoot, openFile, focusSource, t]);

  const refuseLink = useCallback((refusal: PathRefusal, href: string) => {
    setNotice({ kind: 'error', text: `${t(refusalKey(refusal))} ${href}` });
  }, [t]);

  const openFromTree = useCallback((entry: { readonly path?: unknown }) => {
    if (typeof entry.path !== 'string') return;
    const relative = relativeFromWorkspaceAbsolute(normalizedRoot, entry.path);
    if (relative === null || relative.length === 0) {
      setNotice({ kind: 'error', text: t('ui.linkOutside') });
      return;
    }
    openFile(relative);
    setFilesOpen(false);
    focusSource();
  }, [normalizedRoot, openFile, focusSource, t]);

  const loadTreeDirectory = useCallback((relativeDirectory: string) => {
    const absolute = relativeDirectory.length === 0 ? normalizedRoot : toWorkspaceAbsolutePath(normalizedRoot, relativeDirectory);
    const previous = treeControllers.current.get(absolute);
    previous?.abort();
    const controller = new AbortController();
    treeControllers.current.set(absolute, controller);
    setTreeStates((current) => ({ ...current, [absolute]: { loading: true } }));
    listWorkspaceDirectory(remote, sessionId, normalizedRoot, relativeDirectory, controller.signal).then(
      (listing) => {
        if (controller.signal.aborted) return;
        setTreeLevels((current) => ({ ...current, [relativeDirectory]: listing.entries }));
        setTreeStates((current) => ({ ...current, [absolute]: { truncated: listing.truncated } }));
      },
      (error: unknown) => {
        if (controller.signal.aborted) return;
        setTreeStates((current) => ({ ...current, [absolute]: { failure: errorMessage(error) } }));
      },
    ).finally(() => {
      if (treeControllers.current.get(absolute) === controller) treeControllers.current.delete(absolute);
    });
  }, [remote, sessionId, normalizedRoot]);

  const toggleDirectory = useCallback((entry: { readonly path: string }, expanded: boolean) => {
    const absolute = entry.path;
    setTreeExpanded((current) => (expanded
      ? [...new Set([...current, absolute])]
      : current.filter((path) => path !== absolute && !path.startsWith(absolute + '/'))));
    if (!expanded) return;
    const relative = relativeFromWorkspaceAbsolute(normalizedRoot, absolute);
    if (relative === null) return;
    loadTreeDirectory(relative);
  }, [normalizedRoot, loadTreeDirectory]);

  useEffect(() => {
    if (!filesOpen || treeLoadedRef.current) return;
    treeLoadedRef.current = true;
    loadTreeDirectory('');
  }, [filesOpen, loadTreeDirectory]);

  // Popover: Escape and outside press close it; focus moves to its close control.
  useEffect(() => {
    if (!filesOpen) return undefined;
    requestAnimationFrame(() => closeRef.current?.focus());
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        setFilesOpen(false);
        triggerRef.current?.focus();
      }
    };
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (target === null) return;
      if (popoverRef.current?.contains(target) || triggerRef.current?.contains(target)) return;
      setFilesOpen(false);
    };
    window.document.addEventListener('keydown', onKeyDown, true);
    window.document.addEventListener('pointerdown', onPointerDown, true);
    return () => {
      window.document.removeEventListener('keydown', onKeyDown, true);
      window.document.removeEventListener('pointerdown', onPointerDown, true);
    };
  }, [filesOpen]);

  // Splitter drag: pointer position is measured on the body, then clamped.
  useEffect(() => {
    if (!dragging) return undefined;
    const onMove = (event: PointerEvent) => {
      const rect = bodyRef.current?.getBoundingClientRect();
      if (rect === undefined || rect.width === 0) return;
      const percent = ((event.clientX - rect.left) / rect.width) * 100;
      setSplit(Math.min(MAX_SPLIT, Math.max(MIN_SPLIT, percent)));
    };
    const onUp = () => setDragging(false);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  }, [dragging]);

  const startDrag = useCallback((event: React.PointerEvent) => {
    event.preventDefault();
    setDragging(true);
  }, []);

  const resizeBy = useCallback((delta: number) => {
    setSplit((value) => Math.min(MAX_SPLIT, Math.max(MIN_SPLIT, value + delta)));
  }, []);

  const treeEntries = useMemo(() => {
    const byPath = new Map<string, TreeEntryView>();
    for (const entries of Object.values(treeLevels)) {
      for (const entry of entries) byPath.set(entry.absolutePath, entry);
    }
    return [...byPath.values()];
  }, [treeLevels]);

  const treeDirectories = useMemo(() => {
    const state: Record<string, TreeDirectoryState> = { ...treeStates };
    if (state[normalizedRoot] === undefined) state[normalizedRoot] = { loading: true };
    return state;
  }, [treeStates, normalizedRoot]);

  const treeInput = useMemo(() => ({
    root: normalizedRoot,
    entries: treeEntries.map((entry) => ({
      path: entry.absolutePath,
      name: entry.name,
      meta: {
        kind: entry.type,
        hidden: entry.name.startsWith('.'),
      },
    })),
    expanded: treeExpanded,
    directories: treeDirectories,
    current: selection === null ? undefined : toWorkspaceAbsolutePath(normalizedRoot, selection),
    onToggle: (entry: { readonly path: string }, expanded: boolean) => toggleDirectory(entry, expanded),
    onOpen: (entry: { readonly path: string }) => openFromTree(entry),
  }), [normalizedRoot, treeEntries, treeExpanded, treeDirectories, selection, toggleDirectory, openFromTree]);

  const treeOptions = useMemo(() => ({
    fallback: React.createElement('p', { className: 'dss-tree-state' }, t('ui.filesFailure')),
  }), [t]);

  const actions = React.createElement(React.Fragment, null,
    React.createElement('button', {
      type: 'button',
      className: 'dss-button',
      onClick: goBack,
      disabled: navigation.index <= 0,
      title: t('ui.backHint'),
      'aria-label': t('ui.back'),
    }, React.createElement(BackIcon), t('ui.back')),
    React.createElement('button', {
      ref: triggerRef,
      type: 'button',
      className: 'dss-button',
      onClick: () => setFilesOpen((open) => !open),
      'aria-expanded': filesOpen,
      'aria-haspopup': 'dialog',
      title: t('ui.browseHint'),
    }, React.createElement(FolderIcon), t('ui.browse')));

  const activePath = selection ?? (document.status === 'loading' || document.status === 'error'
    ? document.relativePath
    : '');

  return React.createElement(StudioShell, { t, actions, state: document.status },
    React.createElement('div', { className: 'dss-meta' },
      React.createElement('span', { className: 'dss-meta-item', title: normalizedRoot },
        `${t('ui.workspace')}: ${normalizedRoot}`),
      activePath.length > 0
        ? [
          React.createElement('span', { key: 'sep', className: 'dss-meta-sep', 'aria-hidden': true }, '/'),
          React.createElement('span', { key: 'active', className: 'dss-meta-item dss-meta-active', title: activePath },
            activePath),
        ]
        : null,
      document.status === 'ready'
        ? React.createElement('span', { className: 'dss-meta-item' },
          t('ui.lines', { count: document.document.lineCount }))
        : null),
    notice === null ? null : React.createElement('div', {
      className: notice.kind === 'error' ? 'dss-notice dss-notice-error' : 'dss-notice',
      role: notice.kind === 'error' ? 'alert' : 'status',
    },
    React.createElement('span', { className: 'dss-notice-text' }, notice.text),
    React.createElement('button', {
      type: 'button',
      className: 'dss-button',
      onClick: () => setNotice(null),
      title: t('ui.dismiss'),
      'aria-label': t('ui.dismiss'),
    }, React.createElement(CloseIcon))),
    React.createElement('div', {
      ref: bodyRef,
      className: 'dss-body',
      style: { gridTemplateColumns: `${split}fr 6px ${100 - split}fr` },
    }, renderBody({
      t,
      document,
      selection,
      skills,
      navigation,
      split,
      startDrag,
      resizeBy,
      retry: () => setRetryNonce((value) => value + 1),
      openFile,
      openFiles: () => setFilesOpen(true),
      openReference,
      refuseLink,
      focusSource,
      sourceRef,
    })),
    filesOpen
      ? React.createElement('div', {
        ref: popoverRef,
        className: 'dss-popover',
        role: 'dialog',
        'aria-label': t('ui.filesTitle'),
        'aria-modal': false,
      },
      React.createElement('div', { className: 'dss-popover-header' },
        React.createElement('span', { className: 'dss-popover-title' }, t('ui.filesTitle')),
        React.createElement('button', {
          type: 'button',
          className: 'dss-button',
          onClick: () => loadTreeDirectory(''),
          title: t('ui.retry'),
          'aria-label': t('ui.retry'),
        }, React.createElement(RetryIcon)),
        React.createElement('button', {
          ref: closeRef,
          type: 'button',
          className: 'dss-button',
          onClick: () => {
            setFilesOpen(false);
            triggerRef.current?.focus();
          },
          title: t('ui.close'),
          'aria-label': t('ui.close'),
        }, React.createElement(CloseIcon))),
      React.createElement('div', { className: 'dss-popover-root', title: normalizedRoot }, normalizedRoot),
      React.createElement('div', { className: 'dss-tree' }, renderFactorySlot('sidebar.files.tree', treeInput, treeOptions)))
      : null);
}

interface BodyRenderProps {
  readonly t: Translate;
  readonly document: DocumentState;
  readonly selection: string | null;
  readonly skills: SkillsState;
  readonly navigation: { readonly entries: readonly string[]; readonly index: number };
  readonly split: number;
  readonly startDrag: (event: React.PointerEvent) => void;
  readonly resizeBy: (delta: number) => void;
  readonly retry: () => void;
  readonly openFile: (path: string) => void;
  readonly openFiles: () => void;
  readonly openReference: (relativePath: string) => void;
  readonly refuseLink: (refusal: PathRefusal, href: string) => void;
  readonly focusSource: () => void;
  readonly sourceRef: React.RefObject<HTMLElement | null>;
}

function renderBody(props: BodyRenderProps): React.ReactNode {
  if (props.document.status === 'idle') {
    return React.createElement('div', { className: 'dss-empty', style: { gridColumn: '1 / -1' } },
      React.createElement('h2', { className: 'dss-empty-title' }, props.t('ui.selectFile')),
      React.createElement('p', { className: 'dss-hint' }, props.t('ui.selectFileHint')),
      React.createElement('div', { className: 'dss-empty-actions' },
        React.createElement('button', {
          type: 'button',
          className: 'dss-button dss-button-emphasis',
          onClick: props.openFiles,
        }, React.createElement(FolderIcon), props.t('ui.browse'))),
      renderSkills(props));
  }

  const active = props.document.status === 'loading' || props.document.status === 'error'
    ? props.document.relativePath
    : props.document.document.identity.relativePath;
  const loading = props.document.status === 'loading';
  const failure = props.document.status === 'error' ? props.document : null;
  const ready = props.document.status === 'ready' ? props.document.document : null;

  const sourceColumn = React.createElement('section', {
    key: 'source',
    ref: props.sourceRef,
    className: 'dss-column dss-source',
    'aria-label': props.t('ui.source'),
    tabIndex: -1,
  },
  React.createElement('header', { className: 'dss-column-header' },
    React.createElement('span', { className: 'dss-column-title' }, props.t('ui.source')),
    React.createElement('span', { className: 'dss-column-path', title: active }, active),
    ready === null
      ? null
      : React.createElement('span', { className: 'dss-column-badge' },
        props.t('ui.lines', { count: ready.lineCount }))),
  React.createElement('div', { className: 'dss-scroll' },
    loading
      ? React.createElement('p', { className: 'dss-loading' },
        React.createElement('span', { className: 'dss-spinner', 'aria-hidden': true }),
        props.t('ui.loadingFile', { path: active }))
      : failure !== null
        ? renderFailure(props.t, failure, props.retry)
        : ready !== null
          ? React.createElement('pre', {
            className: 'dss-source-pre',
            'aria-label': props.t('ui.source'),
            'data-active-file-path': ready.identity.relativePath,
            'data-file-version': ready.identity.version,
          }, ready.text)
          : null));

  const divider = React.createElement('div', {
    key: 'divider',
    className: 'dss-divider',
    role: 'separator',
    'aria-orientation': 'vertical',
    'aria-label': props.t('ui.resizeHint'),
    'aria-valuemin': MIN_SPLIT,
    'aria-valuemax': MAX_SPLIT,
    'aria-valuenow': Math.round(props.split),
    tabIndex: 0,
    onPointerDown: props.startDrag,
    onKeyDown: (event: React.KeyboardEvent) => {
      if (event.key === 'ArrowLeft') {
        event.preventDefault();
        props.resizeBy(-2);
      } else if (event.key === 'ArrowRight') {
        event.preventDefault();
        props.resizeBy(2);
      } else if (event.key === 'Home') {
        event.preventDefault();
        props.resizeBy(-100);
      } else if (event.key === 'End') {
        event.preventDefault();
        props.resizeBy(100);
      }
    },
  });

  const previewColumn = React.createElement('section', {
    key: 'preview',
    className: 'dss-column dss-preview',
    'aria-label': props.t('ui.preview'),
  },
  React.createElement('header', { className: 'dss-column-header' },
    React.createElement('span', { className: 'dss-column-title' }, props.t('ui.preview')),
    React.createElement('span', { className: 'dss-column-path' }, props.t('ui.previewReadOnly'))),
  React.createElement('div', { className: 'dss-scroll' },
    loading
      ? React.createElement('p', { className: 'dss-loading' },
        React.createElement('span', { className: 'dss-spinner', 'aria-hidden': true }),
        props.t('ui.loadingFile', { path: active }))
      : failure !== null
        ? renderFailure(props.t, failure, props.retry)
        : ready !== null
          ? React.createElement(PreviewBody, {
            document: ready,
            t: props.t,
            onNavigate: props.openReference,
            onRefused: props.refuseLink,
          })
          : null));

  return [sourceColumn, divider, previewColumn];
}

function renderSkills(props: BodyRenderProps): React.ReactElement {
  if (props.skills.status === 'loading') {
    return React.createElement('div', { className: 'dss-empty-section' },
      React.createElement('p', { className: 'dss-loading' },
        React.createElement('span', { className: 'dss-spinner', 'aria-hidden': true }),
        props.t('ui.skills')));
  }
  if (props.skills.status === 'error') {
    return React.createElement('div', { className: 'dss-empty-section' },
      React.createElement('p', { className: 'dss-empty-heading' }, props.t('ui.skills')),
      React.createElement('p', { className: 'dss-error-text', role: 'alert' }, props.skills.message));
  }
  const discovery = props.skills.value;
  return React.createElement('div', { className: 'dss-empty-section' },
    React.createElement('p', { className: 'dss-empty-heading' }, props.t('ui.skills')),
    discovery.skills.length === 0
      ? React.createElement('p', { className: 'dss-hint' }, props.t('ui.skillsEmpty'))
      : React.createElement('ul', { className: 'dss-skill-list', 'aria-label': props.t('ui.skills') },
        ...discovery.skills.map((skill: SkillSummary) => React.createElement('li', { key: skill.relativePath },
          React.createElement('button', {
            type: 'button',
            className: 'dss-skill-button',
            'data-skill-path': skill.relativePath,
            'aria-pressed': props.selection === skill.relativePath,
            onClick: () => {
              props.openFile(skill.relativePath);
              props.focusSource();
            },
          },
          React.createElement('span', { className: 'dss-skill-name' }, skill.name),
          React.createElement('span', { className: 'dss-skill-path' }, skill.relativePath),
          skill.description.length > 0
            ? React.createElement('span', { className: 'dss-skill-meta' }, skill.description)
            : null,
          skill.metadataError === undefined
            ? null
            : React.createElement('span', { className: 'dss-skill-meta dss-error-text' }, skill.metadataError))))),
    discovery.truncated
      ? React.createElement('p', { className: 'dss-muted' }, props.t('ui.skillsTruncated'))
      : null,
    discovery.incomplete
      ? React.createElement('p', { className: 'dss-muted' }, props.t('ui.skillsIncomplete'))
      : null,
    React.createElement('p', { className: 'dss-muted', style: { marginTop: '12px' } }, props.t('ui.filesHint')));
}

function renderFailure(t: Translate, failure: Extract<DocumentState, { status: 'error' }>, retry: () => void): React.ReactElement {
  const notText = failure.code === 'workspace-file/not-text';
  return React.createElement('div', { className: 'dss-alert', role: 'alert' },
    React.createElement('p', { className: 'dss-error-text' }, notText ? t('ui.notText') : t('ui.readFailure')),
    React.createElement('p', { className: 'dss-error-code' }, failure.message),
    React.createElement('button', {
      type: 'button',
      className: 'dss-button',
      onClick: retry,
      title: t('ui.retryRead', { path: failure.relativePath }),
    }, React.createElement(RetryIcon), t('ui.retry')));
}

function PreviewBody(props: {
  readonly document: WorkspaceDocument;
  readonly t: Translate;
  readonly onNavigate: (relativePath: string) => void;
  readonly onRefused: (refusal: PathRefusal, href: string) => void;
}): React.ReactElement {
  const stats = useMemo(() => statsOf(props.document.text), [props.document.text]);
  const rows: Array<[string, string]> = [
    [props.t('ui.activeFile'), props.document.identity.relativePath],
    [props.t('ui.lines', { count: props.document.lineCount }), String(props.document.lineCount)],
    [props.t('ui.bytes', { count: stats.bytes }), String(stats.bytes)],
  ];
  const truncated = props.document.truncated
    ? React.createElement('p', { className: 'dss-muted' }, props.t('ui.sourceTruncated', { limit: props.document.lineCount }))
    : null;

  switch (props.document.previewKind) {
    case 'markdown':
      return React.createElement(React.Fragment, null,
        truncated,
        React.createElement(MarkdownPreview, {
          text: props.document.text,
          currentRelativePath: props.document.identity.relativePath,
          t: props.t,
          onNavigate: props.onNavigate,
          onRefused: props.onRefused,
        }));
    case 'json':
      return React.createElement(React.Fragment, null, truncated, React.createElement(JsonPreview, {
        text: props.document.text,
        rows,
        t: props.t,
      }));
    case 'python':
      return React.createElement(React.Fragment, null, truncated, React.createElement(PythonPreview, {
        text: props.document.text,
        rows,
        t: props.t,
      }));
    case 'text':
      return React.createElement(React.Fragment, null,
        truncated,
        React.createElement(InfoCard, { title: props.t('ui.outline'), rows }),
        React.createElement('p', { className: 'dss-muted' }, props.t('ui.infoOnly')));
    case 'unsupported':
      return React.createElement(React.Fragment, null,
        React.createElement(InfoCard, { title: props.t('ui.outline'), rows }),
        React.createElement('p', { className: 'dss-muted' }, props.t('ui.mediaNotSupported')));
  }
}

function InfoCard(props: {
  readonly title: string;
  readonly rows: ReadonlyArray<readonly [string, string]>;
  readonly children?: React.ReactNode;
}): React.ReactElement {
  return React.createElement('div', { className: 'dss-info-card' },
    React.createElement('div', { className: 'dss-info-card-title' }, props.title),
    ...props.rows.map(([key, value]) => React.createElement('div', { key, className: 'dss-frontmatter-row' },
      React.createElement('span', { className: 'dss-frontmatter-key' }, key),
      React.createElement('span', { style: { overflowWrap: 'anywhere' } }, value))),
    props.children);
}

function JsonPreview(props: {
  readonly text: string;
  readonly rows: ReadonlyArray<readonly [string, string]>;
  readonly t: Translate;
}): React.ReactElement {
  const parsed = useMemo(() => {
    if (props.text.length > 512 * 1024) return { state: 'large' as const };
    try {
      return { state: 'ok' as const, value: JSON.stringify(JSON.parse(props.text), null, 2) };
    } catch {
      return { state: 'invalid' as const };
    }
  }, [props.text]);
  return React.createElement(React.Fragment, null,
    React.createElement(InfoCard, { title: 'JSON', rows: props.rows }),
    parsed.state === 'ok'
      ? React.createElement('pre', { className: 'dss-json-pre' }, parsed.value)
      : React.createElement('p', { className: 'dss-error-text' }, props.t('ui.jsonInvalid')));
}

function PythonPreview(props: {
  readonly text: string;
  readonly rows: ReadonlyArray<readonly [string, string]>;
  readonly t: Translate;
}): React.ReactElement {
  const outline = useMemo(() => pythonOutline(props.text), [props.text]);
  return React.createElement(React.Fragment, null,
    React.createElement(InfoCard, { title: props.t('ui.outline'), rows: props.rows }),
    outline.functions.length === 0 && outline.classes.length === 0
      ? React.createElement('p', { className: 'dss-muted' }, props.t('ui.outlineEmpty'))
      : React.createElement('ul', { className: 'dss-outline', 'aria-label': props.t('ui.outline') },
        ...outline.classes.map((name) => React.createElement('li', { key: 'c-' + name },
          React.createElement('span', { className: 'dss-outline-label' }, 'class '),
          React.createElement('code', null, name))),
        ...outline.functions.map((name) => React.createElement('li', { key: 'f-' + name },
          React.createElement('span', { className: 'dss-outline-label' }, 'def '),
          React.createElement('code', null, name)))),
    outline.imports.length > 0
      ? React.createElement('div', { className: 'dss-empty-section' },
        React.createElement('p', { className: 'dss-empty-heading' }, props.t('ui.imports')),
        React.createElement('ul', { className: 'dss-outline' },
          ...outline.imports.map((line) => React.createElement('li', { key: line },
            React.createElement('code', null, line)))))
      : null);
}

function statsOf(text: string): { readonly bytes: number; readonly lines: number } {
  let bytes = text.length;
  if (typeof TextEncoder !== 'undefined') bytes = new TextEncoder().encode(text).length;
  return { bytes, lines: text.length === 0 ? 0 : text.split('\n').length };
}

function pythonOutline(text: string): { functions: string[]; classes: string[]; imports: string[] } {
  const functions: string[] = [];
  const classes: string[] = [];
  const imports: string[] = [];
  for (const line of text.split('\n')) {
    if (line.length === 0 || /^\s/.test(line)) continue;
    const fn = /^(?:async\s+)?def\s+([A-Za-z_]\w*)/.exec(line);
    if (fn?.[1] !== undefined && functions.length < 60) functions.push(fn[1]);
    const cls = /^class\s+([A-Za-z_]\w*)/.exec(line);
    if (cls?.[1] !== undefined && classes.length < 40) classes.push(cls[1]);
    if ((line.startsWith('import ') || line.startsWith('from ')) && imports.length < 40) imports.push(line.trim());
  }
  return { functions, classes, imports };
}

function sameDocument(identity: DocumentIdentity, sessionId: string, root: string, relativePath: string): boolean {
  return identity.sessionId === sessionId
    && identity.root === root
    && identity.relativePath === relativePath;
}
