/**
 * The Studio entry panel: bind the selected Session's Workspace, list its
 * Skills, and enter the native right-Sidebar Studio for one of them.
 *
 * The panel is a launcher, not a second editor. Source and Preview live only in
 * the Session-scoped right Sidebar (native Source tab + official Document
 * Preview tab), so nothing here duplicates that surface.
 */
import * as React from 'react';
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import en from '../../locale/en.json';
import { OpenIcon, RefreshIcon, StudioMark } from './icons.tsx';
import { STUDIO_CSS } from './styles.ts';
import { bindTranslator } from './translate.ts';
import {
  discoverSkills,
  errorMessage,
  type SkillDiscovery,
  type WorkspaceFilesRemote,
} from './workspace.ts';
import { normalizeWorkspaceRoot } from '../shared/paths.ts';
import type {
  StudioController,
  StudioStatus,
} from './studio.ts';
import type {
  Translate,
  UseAuthorSession,
  UseSessions,
} from './dsh-types.ts';

/** Props the slot framework and the plugin's inject merge into the entry panel. */
export interface StudioHomeProps {
  readonly controller?: StudioController;
  readonly remote?: WorkspaceFilesRemote;
  readonly t?: Translate;
  readonly useAuthorSession?: UseAuthorSession;
  readonly useSessions?: UseSessions;
  readonly [key: string]: unknown;
}

type SkillsState =
  | { readonly status: 'idle' }
  | { readonly status: 'loading' }
  | { readonly status: 'ready'; readonly discovery: SkillDiscovery }
  | { readonly status: 'error'; readonly message: string };

const noAuthorSession = (() => undefined) as unknown as UseAuthorSession;
const noSessions = (() => undefined) as unknown as UseSessions;
const idleStatus: StudioStatus = { phase: 'idle', message: '' };

/** Short Session id for the entry panel's meta row. */
function shortSession(sessionId: string): string {
  return sessionId.length <= 18 ? sessionId : `${sessionId.slice(0, 15)}…`;
}

/**
 * The Studio entry panel.
 * @param props - the selected Session, the Workspace reader, the controller, and copy.
 * @returns the Skill launcher page.
 */
export function StudioHome(props: StudioHomeProps): React.ReactElement {
  const t = useMemo(() => bindTranslator(props.t, en), [props.t]);
  const useAuthorSession = props.useAuthorSession ?? noAuthorSession;
  const useSessions = props.useSessions ?? noSessions;
  const sessionId = useAuthorSession((session) => session?.key);
  const cwd = useSessions((snapshot) => (sessionId === undefined ? undefined : snapshot.byId[sessionId]?.cwd));
  const controller = props.controller;
  const remote = props.remote;

  const [skills, setSkills] = useState<SkillsState>({ status: 'idle' });
  const [refreshToken, setRefreshToken] = useState(0);
  const status = useSyncExternalStore(
    controller?.status.subscribe ?? (() => () => {}),
    controller?.status.getSnapshot ?? (() => idleStatus),
    () => idleStatus,
  );

  const root = cwd === undefined ? '' : normalizeWorkspaceRoot(cwd);
  const canList = sessionId !== undefined && root !== '' && remote !== undefined;

  useEffect(() => {
    if (sessionId === undefined || root === '') {
      setSkills({ status: 'idle' });
      return undefined;
    }
    if (remote === undefined) {
      setSkills({ status: 'error', message: t('ui.servicesUnavailable') });
      return undefined;
    }
    const abort = new AbortController();
    setSkills({ status: 'loading' });
    void discoverSkills(remote, sessionId, root, abort.signal).then((discovery) => {
      if (abort.signal.aborted) return;
      setSkills({ status: 'ready', discovery });
    }).catch((error: unknown) => {
      if (abort.signal.aborted) return;
      setSkills({ status: 'error', message: errorMessage(error) });
    });
    return () => abort.abort();
  }, [sessionId, root, refreshToken, remote, t]);

  const refresh = useCallback(() => setRefreshToken((value) => value + 1), []);
  const open = useCallback((relativePath: string) => {
    if (controller === undefined || sessionId === undefined) return;
    void controller.open(sessionId, relativePath);
  }, [controller, sessionId]);

  const opening = status.phase === 'opening';
  const discovery = skills.status === 'ready' ? skills.discovery : undefined;

  return (
    <div className="dss-home" data-skill-studio-home="">
      <style>{STUDIO_CSS}</style>
      <div className="dss-home-inner">
        <div className="dss-home-header">
          <StudioMark size={24} />
          <div className="dss-home-titles">
            <h1 className="dss-home-title">{t('ui.title')}</h1>
            <p className="dss-home-subtitle">{t('ui.subtitle')}</p>
          </div>
          <div className="dss-home-actions">
            <button
              type="button"
              className="dss-button"
              onClick={refresh}
              disabled={!canList || skills.status === 'loading'}
            >
              <RefreshIcon />
              {t('ui.refresh')}
            </button>
          </div>
        </div>

        <div className="dss-home-meta">
          {sessionId === undefined ? (
            <span>{t('ui.noSession')}</span>
          ) : (
            <>
              <span>{t('ui.session')} <code>{shortSession(sessionId)}</code></span>
              <span>{t('ui.workspace')} <code>{root === '' ? t('ui.noWorkspace') : root}</code></span>
            </>
          )}
        </div>

        {status.phase !== 'idle' ? (
          <div className="dss-status" data-phase={status.phase} role={status.phase === 'error' ? 'alert' : 'status'}>
            {status.phase === 'opening' ? t('status.opening') : null}
            {status.phase === 'opened' ? t('status.opened') : null}
            {status.phase === 'error' ? t('status.error') : null}
            {status.phase === 'error' && status.message !== '' ? <code className="dss-status-detail">{status.message}</code> : null}
          </div>
        ) : null}

        <div className="dss-home-section">
          <h2 className="dss-home-section-title">{t('ui.skills')}</h2>
          {skills.status === 'loading' ? <div className="dss-empty">{t('ui.loadingSkills')}</div> : null}
          {skills.status === 'error' ? (
            <div className="dss-empty">
              <span>{t('ui.skillsFailure')}</span>
              <code className="dss-status-detail">{skills.message}</code>
            </div>
          ) : null}
          {discovery !== undefined && discovery.skills.length === 0 ? (
            <div className="dss-empty">{t('ui.skillsEmpty')}</div>
          ) : null}
          {discovery !== undefined && discovery.skills.length > 0 ? (
            <div className="dss-home-list">
              {discovery.skills.map((skill) => (
                <button
                  key={skill.relativePath}
                  type="button"
                  className="dss-skill"
                  data-skill-path={skill.relativePath}
                  disabled={opening}
                  onClick={() => open(skill.relativePath)}
                >
                  <span className="dss-skill-mark"><StudioMark size={18} /></span>
                  <span className="dss-skill-text">
                    <span className="dss-skill-name">{skill.name}</span>
                    {skill.description !== '' ? <span className="dss-skill-desc">{skill.description}</span> : null}
                    <span className="dss-skill-path">{skill.relativePath}</span>
                  </span>
                  <span className="dss-skill-mark"><OpenIcon /></span>
                </button>
              ))}
            </div>
          ) : null}
          {discovery?.truncated === true ? <div className="dss-home-note">{t('ui.skillsTruncated')}</div> : null}
          {discovery?.incomplete === true ? <div className="dss-home-note">{t('ui.skillsIncomplete')}</div> : null}
        </div>

        {skills.status === 'idle' ? <div className="dss-empty">{t('ui.selectSession')}</div> : null}
        <p className="dss-home-note">{t('ui.nativeNote')}</p>
      </div>
    </div>
  );
}
