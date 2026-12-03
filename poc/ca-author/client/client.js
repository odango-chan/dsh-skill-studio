// Dynamic Client factory for the DSH 0.2.3-alpha.3 ModuleLoader.
window.__ModuleLoader__.load({
  id: '@odango-chan/dsh-skill-studio-client',
  factory(require) {
    const { createElement, useEffect, useState } = require('react');
    const panelId = 'dsh-skill-studio';

    const samplePath = '.agents/skills/ca-author-echo/SKILL.md';

    function SkillSource({ sessionId, readSkill }) {
      const [result, setResult] = useState({ status: 'loading' });

      useEffect(() => {
        const controller = new AbortController();
        readSkill(sessionId, controller.signal).then(
          (text) => {
            if (!controller.signal.aborted) setResult({ status: 'ready', text });
          },
          (error) => {
            if (!controller.signal.aborted) {
              setResult({ status: 'error', message: error.message ?? String(error) });
            }
          },
        );
        return () => controller.abort();
      }, [sessionId, readSkill]);

      if (result.status === 'loading') return createElement('p', { role: 'status' }, 'Loading SKILL.md…');
      if (result.status === 'error') {
        return createElement('p', { role: 'alert' }, 'Could not read SKILL.md: ' + result.message);
      }
      return createElement('pre', { 'aria-label': 'SKILL.md source', style: { whiteSpace: 'pre-wrap' } }, result.text);
    }

    function Panel({ useAuthorSession, readSkill }) {
      const sessionId = useAuthorSession((session) => session.key);
      return createElement('section', { style: { padding: '1.5rem', height: '100%', overflow: 'auto' } },
        createElement('h1', null, 'CA Author'),
        createElement('h2', null, 'SKILL.md'),
        createElement('p', null, samplePath),
        sessionId
          ? createElement(SkillSource, { key: sessionId, sessionId, readSkill })
          : createElement('p', null, 'Open a DSH workspace session to view the sample Skill.'),
      );
    }

    function PanelIcon() {
      return createElement('span', { 'aria-hidden': true }, 'CA');
    }

    function apply(ctx) {
      async function readSkill(sessionId, signal) {
        const pages = [];
        let offset = 1;
        for (;;) {
          const result = await ctx.remote.workspaceFiles.read(sessionId, samplePath, { offset }, signal);
          if (!result.ok) {
            throw new Error(`${result.error.code}: ${result.error.message}`);
          }
          const page = result.value;
          if (typeof page.text !== 'string' || !Number.isSafeInteger(page.lines) || page.lines < 0) {
            throw new Error('DSH returned an invalid text page');
          }
          if (page.lines) pages.push(page.text);
          if (page.eof) return pages.join('\n');
          if (!page.lines) throw new Error('DSH returned a text page with no progress');
          offset += page.lines;
        }
      }
      ctx.effect(function* () {
        yield ctx.slots.inject('main', () => ctx.slots.register({
          name: 'main',
          key: panelId,
          inject: () => ({ readSkill, hooks: { authorSession: ctx.uiSession.adapter.current } }),
        }, Panel));

        yield ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
          name: 'sidebar.panellist',
          id: panelId,
          label: 'CA Author',
        }, PanelIcon));
      });
    }

    return { name: 'ca-author-poc-panel', inject: ['slots', 'uiSession', 'remote', 'remote.workspaceFiles'], apply };
  },
});
