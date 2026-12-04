/**
 * The Studio's Source tab body: a read-only CodeMirror view.
 *
 * The official Document Preview owns the one native Workspace files navigator.
 * Source follows only the Preview tab occurrence tracked by Studio.
 */
import * as React from 'react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { fileNameOf, parseSessionFileAddress } from './file-address.ts';
import { SourceRequestSequence, sourceRequestKey, sourceStateMatchesRequest } from './source-request.ts';
import { RefreshIcon } from './icons.tsx';
import { createSourceEditor, type SourceEditor } from './source-editor.ts';
import { STUDIO_CSS } from './styles.ts';
import {
  FOCUS_SOURCE_EVENT,
  type SourceReport,
  type StudioController,
} from './studio.ts';
import {
  MAX_FILE_LINES,
  errorMessage,
  readSessionTextFile,
  type WorkspaceFilesRemote,
} from './workspace.ts';
import { bindTranslator } from './translate.ts';
import type {
  Translate,
  UseResource,
  UseTabInfo,
} from './dsh-types.ts';
import en from '../../locale/en.json';

/** Props the slot framework and the plugin's inject merge into the tab body. */
export interface SourceTabProps {
  readonly sessionId?: string;
  readonly useTabInfo?: UseTabInfo;
  readonly useResource?: UseResource;
  readonly controller?: StudioController;
  readonly remote?: WorkspaceFilesRemote;
  readonly t?: Translate;
  readonly [key: string]: unknown;
}

type SourceState =
  | { readonly status: 'loading'; readonly key: string; readonly path: string }
  | {
    readonly status: 'ready';
    readonly key: string;
    readonly path: string;
    readonly text: string;
    readonly lineCount: number;
    readonly version: string;
    readonly truncated: boolean;
  }
  | { readonly status: 'error'; readonly key: string; readonly path: string; readonly message: string };

/** A stable hook used when the host does not provide `useResource`. */
const noResource: UseResource = () => ({ status: 'none' });

/**
 * The Source tab body.
 * @param props - tab info, the plugin's read face, the controller, and copy.
 * @returns the read-only editor for the current Session file.
 */
export function SourceTab(props: SourceTabProps): React.ReactElement {
  const t = useMemo(() => bindTranslator(props.t, en), [props.t]);
  const info = typeof props.useTabInfo === 'function' ? props.useTabInfo() : undefined;
  const tab = info?.tab;
  const panel = info?.panel;
  const sessionId = props.sessionId ?? '';
  const contentId = tab?.contentId ?? '';
  const parsed = parseSessionFileAddress(contentId);
  const path = parsed?.path ?? '';
  const name = fileNameOf(contentId);
  const revision = tab?.navigation.revision ?? 0;
  const fullscreen = info?.sidebar.fullscreen ?? false;
  const controller = props.controller;
  const remote = props.remote;

  const [state, setState] = useState<SourceState>({ status: 'loading', key: '', path });
  const [reloadToken, setReloadToken] = useState(0);
  const editorHostRef = useRef<HTMLDivElement | null>(null);
  const editorRef = useRef<SourceEditor | null>(null);
  const requestSequence = useRef(new SourceRequestSequence());
  const requestKey = sourceRequestKey({ sessionId, contentId, revision, reloadToken });
  const visibleState: SourceState = sourceStateMatchesRequest(state.key, requestKey)
    ? state
    : { status: 'loading', key: requestKey, path };

  // Mount CodeMirror and clear the previous document before a new identity paints.
  useLayoutEffect(() => {
    const host = editorHostRef.current;
    if (host === null) return undefined;
    const editor = createSourceEditor(host);
    editorRef.current = editor;
    return () => {
      editor.destroy();
      editorRef.current = null;
    };
  }, []);

  useLayoutEffect(() => {
    setState({ status: 'loading', key: requestKey, path });
    editorRef.current?.setDocument('', path);
  }, [requestKey, path]);

  // Every read has both an AbortSignal and a monotonically increasing identity.
  // A late response cannot win even if a Remote implementation ignores abort.
  useEffect(() => {
    const key = requestKey;
    const generation = requestSequence.current.begin();
    const abort = new AbortController();
    const isCurrent = (): boolean => !abort.signal.aborted && requestSequence.current.isCurrent(generation);
    const cancel = (): void => {
      abort.abort();
      requestSequence.current.invalidate(generation);
    };
    if (sessionId === '' || path === '') {
      setState({ status: 'error', key, path, message: t('ui.noAddress') });
      return cancel;
    }
    if (remote === undefined) {
      setState({ status: 'error', key, path, message: t('ui.readFailure') });
      return cancel;
    }
    void readSessionTextFile(remote, sessionId, path, abort.signal, MAX_FILE_LINES).then((file) => {
      if (!isCurrent()) return;
      setState({
        status: 'ready',
        key,
        path,
        text: file.text,
        lineCount: file.lineCount,
        version: file.version,
        truncated: file.truncated,
      });
    }).catch((error: unknown) => {
      if (!isCurrent()) return;
      setState({ status: 'error', key, path, message: errorMessage(error) });
    });
    return cancel;
  }, [sessionId, path, revision, reloadToken, remote, t, requestKey]);

  const statusRef = useRef<SourceState>(visibleState);
  statusRef.current = visibleState;

  // Give CodeMirror only the document belonging to the current request identity.
  useEffect(() => {
    if (visibleState.status !== 'ready') return;
    editorRef.current?.setDocument(visibleState.text, visibleState.path);
  }, [visibleState]);

  // Report the occurrence so Studio knows the pane and the presentation.
  useEffect(() => {
    if (controller === undefined || tab === undefined || panel === undefined) return;
    const report: SourceReport = {
      tabId: tab.id,
      paneId: panel.id,
      contentId: tab.contentId,
      fullscreen,
    };
    controller.reportSource(sessionId, report);
  }, [controller, sessionId, tab, panel, fullscreen]);

  // Let the native page-refresh command reload the source.
  useEffect(() => {
    if (tab === undefined) return undefined;
    return tab.actions.bindCommands({ refresh: () => setReloadToken((value) => value + 1) });
  }, [tab]);

  // Studio focuses this editor before capturing the native fullscreen target.
  useEffect(() => {
    const onFocus = (event: Event): void => {
      const detail = (event as CustomEvent<{ readonly sessionId?: string }>).detail;
      if (detail?.sessionId !== undefined && detail.sessionId !== sessionId) return;
      editorRef.current?.focus();
    };
    window.addEventListener(FOCUS_SOURCE_EVENT, onFocus);
    return () => window.removeEventListener(FOCUS_SOURCE_EVENT, onFocus);
  }, [sessionId]);

  // The official resource observation reports a new version after an external change.
  const useResourceHook = typeof props.useResource === 'function' ? props.useResource : noResource;
  const observed = useResourceHook(contentId);
  const observedVersion = observed.value?.version;
  useEffect(() => {
    if (observedVersion === undefined) return;
    if (statusRef.current.status !== 'ready') return;
    if (statusRef.current.version === observedVersion) return;
    setReloadToken((value) => value + 1);
  }, [observedVersion]);

  const directoryEnd = path.lastIndexOf('/');
  const directory = directoryEnd < 0 ? '' : path.slice(0, directoryEnd + 1);
  const leaf = directoryEnd < 0 ? path : path.slice(directoryEnd + 1);
  const lineLabel = visibleState.status === 'ready' ? t('ui.lines', { count: visibleState.lineCount }) : '';

  return (
    <div className="dss-source" data-skill-studio-source="" data-source-path={path} data-source-status={visibleState.status}>
      <style>{STUDIO_CSS}</style>
      <div className="dss-source-header">
        <div className="dss-source-path" title={path}>
          <span className="dss-source-path-dir">{directory}</span>
          <span className="dss-source-path-name">{leaf || name}</span>
        </div>
        <span className="dss-source-meta">{lineLabel}</span>
        <span className="dss-source-readonly">{t('ui.readOnly')}</span>
        <button
          type="button"
          className="dss-icon-button"
          aria-label={t('ui.refresh')}
          title={t('ui.refresh')}
          onClick={() => setReloadToken((value) => value + 1)}
        >
          <RefreshIcon />
        </button>
        {controller !== undefined && !fullscreen && panel?.isFloating !== true ? (
          <button
            type="button"
            className="dss-button"
            aria-label={t('ui.expandStudio')}
            title={t('ui.expandStudio')}
            onClick={() => { controller.enterFullscreen(sessionId); }}
          >
            {t('ui.expandStudio')}
          </button>
        ) : null}
      </div>
      <div className="dss-source-row">
        <div className="dss-source-body">
          <div ref={editorHostRef} className="dss-source-editor" data-skill-studio-editor="" />
          {visibleState.status === 'loading' ? <div className="dss-source-note">{t('ui.loadingFile', { path })}</div> : null}
          {visibleState.status === 'error' ? (
            <div className="dss-source-note dss-source-error" role="alert">
              <span>{t('ui.readFailure')}</span>
              <code>{visibleState.message}</code>
              <button type="button" className="dss-button" onClick={() => setReloadToken((value) => value + 1)}>
                {t('ui.retry')}
              </button>
            </div>
          ) : null}
          {visibleState.status === 'ready' && visibleState.truncated ? (
            <div className="dss-source-note">{t('ui.sourceTruncated', { limit: MAX_FILE_LINES })}</div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
