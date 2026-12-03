// Dynamic Client factory for the DSH 0.2.3-alpha.3 ModuleLoader.
window.__ModuleLoader__.load({
  id: '@odango-chan/dsh-skill-studio-client',
  factory(require) {
    const { createElement, useEffect, useState } = require('react');
    const panelId = 'dsh-skill-studio';
    const MAX_SKILLS = 100;
    const PAGE_LINES = 1000;
    const MAX_FILE_LINES = 20000;
    const METADATA_LINES = 200;

    function errorMessage(error) {
      const code = typeof error?.code === 'string' ? error.code + ': ' : '';
      const message = typeof error?.message === 'string' ? error.message : String(error);
      return code + message;
    }

    function unwrapRemote(result) {
      if (!result || typeof result.ok !== 'boolean') {
        throw new Error('DSH returned an invalid Workspace Files Remote result');
      }
      if (!result.ok) throw result.error;
      if (result.value === undefined || result.value === null) {
        throw new Error('DSH returned an empty Workspace Files result');
      }
      return result.value;
    }

    function safeWorkspacePath(path) {
      if (typeof path !== 'string' || path.length === 0 || path.startsWith('/')
        || path.includes('\\') || path.includes('\0') || /^[a-z]:/i.test(path)) {
        throw new Error('Refusing a path that is not workspace-relative');
      }
      const segments = path.split('/');
      if (segments.some((segment) => segment.length === 0 || segment === '.' || segment === '..')) {
        throw new Error('Refusing a path that escapes the workspace');
      }
      return path;
    }

    function basename(path) {
      return path.slice(path.lastIndexOf('/') + 1);
    }

    function directoryOf(path) {
      const index = path.lastIndexOf('/');
      return index < 0 ? '' : path.slice(0, index);
    }

    function parseYamlScalar(raw) {
      const value = raw.trim();
      if (value.length === 0) return '';
      if (value.startsWith('"') && value.endsWith('"')) {
        try { return JSON.parse(value); } catch { return value.slice(1, -1); }
      }
      if (value.startsWith("'") && value.endsWith("'")) {
        return value.slice(1, -1).replace(/''/g, "'");
      }
      return value.replace(/\s+#.*$/, '').trim();
    }

    function frontmatterField(lines, key) {
      const prefix = key + ':';
      const index = lines.findIndex((line) => line.startsWith(prefix));
      if (index < 0) return '';
      const raw = lines[index].slice(prefix.length).trim();
      if (/^[|>][+-]?$/.test(raw)) {
        const body = [];
        for (let cursor = index + 1; cursor < lines.length; cursor += 1) {
          const line = lines[cursor];
          if (line.length > 0 && !/^\s/.test(line)) break;
          body.push(line);
        }
        const nonEmpty = body.filter((line) => line.trim().length > 0);
        const indent = nonEmpty.length
          ? Math.min(...nonEmpty.map((line) => line.match(/^\s*/)[0].length))
          : 0;
        const value = body.map((line) => line.slice(Math.min(indent, line.length)));
        return raw.startsWith('>')
          ? value.join(' ').replace(/\s+/g, ' ').trim()
          : value.join('\n').trim();
      }
      return parseYamlScalar(raw);
    }

    function parseSkillMetadata(text, fallbackName) {
      const lines = text.replace(/\r\n/g, '\n').split('\n');
      if (lines[0] !== '---') return { name: fallbackName, description: '' };
      const end = lines.indexOf('---', 1);
      if (end < 0) return { name: fallbackName, description: '' };
      const frontmatter = lines.slice(1, end);
      return {
        name: frontmatterField(frontmatter, 'name') || fallbackName,
        description: frontmatterField(frontmatter, 'description'),
      };
    }

    async function readPage(remote, sessionId, path, signal, offset, limit) {
      const safePath = safeWorkspacePath(path);
      const page = unwrapRemote(await remote.workspaceFiles.read(
        sessionId, safePath, { offset, limit }, signal,
      ));
      if (typeof page.text !== 'string' || !Number.isSafeInteger(page.lines)
        || page.lines < 0 || page.lines > limit || typeof page.eof !== 'boolean'
        || page.offset !== offset) {
        throw new Error('DSH returned an invalid text page for ' + safePath);
      }
      return page;
    }

    async function readText(remote, sessionId, path, signal, maxLines) {
      const safePath = safeWorkspacePath(path);
      const pages = [];
      let offset = 1;
      let totalLines = 0;
      for (;;) {
        const remaining = maxLines - totalLines;
        if (remaining <= 0) throw new Error('File exceeds the preview limit of ' + maxLines + ' lines');
        const page = await readPage(remote, sessionId, safePath, signal, offset, Math.min(PAGE_LINES, remaining));
        if (page.lines > 0) pages.push(page.text);
        totalLines += page.lines;
        if (page.eof) return pages.join('\n');
        if (page.lines === 0) throw new Error('DSH returned a text page with no progress for ' + safePath);
        offset += page.lines;
      }
    }

    async function mapLimit(items, limit, mapper, signal) {
      const output = new Array(items.length);
      let next = 0;
      async function worker() {
        for (;;) {
          if (signal.aborted) throw signal.reason || new Error('Operation aborted');
          const index = next;
          next += 1;
          if (index >= items.length) return;
          output[index] = await mapper(items[index], index);
        }
      }
      await Promise.all(Array.from({ length: Math.min(limit, items.length) }, () => worker()));
      return output;
    }

    function searchRequest(query) {
      return {
        query,
        excludedPaths: [],
        includeHidden: true,
        respectGitignore: false,
      };
    }

    async function discoverSkills(remote, sessionId, signal) {
      const answer = unwrapRemote(await remote.workspaceFiles.search(
        sessionId, searchRequest('SKILL.md'), signal,
      ));
      if (!Array.isArray(answer.matches)) throw new Error('DSH returned an invalid Skill search result');
      const paths = [...new Set(answer.matches
        .filter((match) => match && match.type === 'file' && typeof match.path === 'string'
          && basename(match.path) === 'SKILL.md')
        .flatMap((match) => {
          try { return [safeWorkspacePath(match.path)]; } catch { return []; }
        }))];
      const limited = paths.slice(0, MAX_SKILLS);
      const skills = await mapLimit(limited, 4, async (path) => {
        const directory = directoryOf(path);
        const fallbackName = directory ? basename(directory) : 'Workspace Skill';
        try {
          const page = await readPage(remote, sessionId, path, signal, 1, METADATA_LINES);
          const metadata = parseSkillMetadata(page.text, fallbackName);
          return { path, directory, name: metadata.name, description: metadata.description };
        } catch (error) {
          if (signal.aborted) throw error;
          return {
            path,
            directory,
            name: fallbackName,
            description: '',
            metadataError: errorMessage(error),
          };
        }
      }, signal);
      skills.sort((left, right) => {
        const a = left.name.toLowerCase();
        const b = right.name.toLowerCase();
        return a < b ? -1 : a > b ? 1 : left.path < right.path ? -1 : left.path > right.path ? 1 : 0;
      });
      return {
        skills,
        truncated: answer.truncated === true || paths.length > MAX_SKILLS,
        incomplete: answer.incomplete === true,
      };
    }

    async function listSkillFiles(remote, sessionId, skill, signal) {
      const skillPath = safeWorkspacePath(skill.path);
      if (basename(skillPath) !== 'SKILL.md' || directoryOf(skillPath) !== skill.directory) {
        throw new Error('Invalid Skill identity');
      }
      const directory = skill.directory;
      const query = directory ? directory + '/' : '/';
      const answer = unwrapRemote(await remote.workspaceFiles.search(
        sessionId, searchRequest(query), signal,
      ));
      if (!Array.isArray(answer.matches)) throw new Error('DSH returned an invalid Skill file search result');
      const paths = new Set([skillPath]);
      for (const match of answer.matches) {
        if (!match || match.type !== 'file' || typeof match.path !== 'string') continue;
        try {
          const path = safeWorkspacePath(match.path);
          if (directory ? path.startsWith(directory + '/') : path.includes('/')) paths.add(path);
        } catch {
          // Ignore malformed or escaping paths returned by discovery.
        }
      }
      let rootTruncated = false;
      if (!directory) {
        const root = unwrapRemote(await remote.workspaceFiles.list(sessionId, '.', signal));
        rootTruncated = root.truncated === true;
        for (const entry of root.entries || []) {
          if (entry && entry.type === 'file' && typeof entry.name === 'string') {
            try { paths.add(safeWorkspacePath(entry.name)); } catch { /* Skip unsafe names. */ }
          }
        }
      }
      const files = [...paths].map((path) => ({
        path,
        relativePath: directory ? path.slice(directory.length + 1) : path,
      })).sort((left, right) => {
        if (left.path === skillPath) return -1;
        if (right.path === skillPath) return 1;
        const leftDepth = left.relativePath.split('/').length;
        const rightDepth = right.relativePath.split('/').length;
        if (leftDepth !== rightDepth) return leftDepth - rightDepth;
        const a = left.relativePath.toLowerCase();
        const b = right.relativePath.toLowerCase();
        return a < b ? -1 : a > b ? 1 : left.relativePath < right.relativePath ? -1 : left.relativePath > right.relativePath ? 1 : 0;
      });
      return {
        files,
        truncated: answer.truncated === true || rootTruncated,
        incomplete: answer.incomplete === true,
      };
    }

    async function readSkillFile(remote, sessionId, skill, path, signal) {
      const skillPath = safeWorkspacePath(skill.path);
      const safePath = safeWorkspacePath(path);
      if (basename(skillPath) !== 'SKILL.md' || directoryOf(skillPath) !== skill.directory
        || (skill.directory && !safePath.startsWith(skill.directory + '/'))) {
        throw new Error('Refusing to read a file outside the selected Skill directory');
      }
      return readText(remote, sessionId, safePath, signal, MAX_FILE_LINES);
    }

    function SkillDetail({ sessionId, skill, listFiles, readFile }) {
      const [filesState, setFilesState] = useState({ status: 'loading' });
      const [activeFile, setActiveFile] = useState(skill.path);
      const [sourceState, setSourceState] = useState({ status: 'loading' });

      useEffect(() => {
        const controller = new AbortController();
        setFilesState({ status: 'loading' });
        listFiles(sessionId, skill, controller.signal).then(
          (value) => {
            if (!controller.signal.aborted) setFilesState({ status: 'ready', value });
          },
          (error) => {
            if (!controller.signal.aborted) setFilesState({ status: 'error', message: errorMessage(error) });
          },
        );
        return () => controller.abort();
      }, [sessionId, skill.path, listFiles]);

      useEffect(() => {
        const controller = new AbortController();
        setSourceState({ status: 'loading' });
        readFile(sessionId, skill, activeFile, controller.signal).then(
          (text) => {
            if (!controller.signal.aborted) setSourceState({ status: 'ready', text });
          },
          (error) => {
            if (!controller.signal.aborted) setSourceState({ status: 'error', message: errorMessage(error), code: error?.code });
          },
        );
        return () => controller.abort();
      }, [sessionId, skill.path, activeFile, readFile]);

      const activeRelativePath = skill.directory ? activeFile.slice(skill.directory.length + 1) : activeFile;
      const fileButtons = filesState.status === 'ready'
        ? filesState.value.files.map((file) => createElement('li', { key: file.path },
          createElement('button', {
            type: 'button',
            'data-file-path': file.path,
            'aria-pressed': activeFile === file.path,
            onClick: () => setActiveFile(file.path),
            style: { textAlign: 'left', cursor: 'pointer', width: '100%' },
          }, file.relativePath)))
        : [];

      return createElement('article', { 'data-selected-skill': skill.path, style: { marginTop: '1.25rem' } },
        createElement('h2', null, skill.name),
        skill.description ? createElement('p', null, skill.description) : null,
        createElement('p', { style: { opacity: 0.7, fontSize: '0.85em' } }, skill.path),
        skill.metadataError
          ? createElement('p', { role: 'status' }, 'Skill metadata unavailable: ' + skill.metadataError)
          : null,
        createElement('h3', null, 'Files'),
        filesState.status === 'loading' ? createElement('p', { role: 'status' }, 'Loading Skill files…') : null,
        filesState.status === 'error' ? createElement('p', { role: 'alert' }, 'Could not list Skill files: ' + filesState.message) : null,
        filesState.status === 'ready'
          ? createElement('ul', { 'aria-label': 'Skill file list', style: { listStyle: 'none', padding: 0 } }, ...fileButtons)
          : null,
        filesState.status === 'ready' && filesState.value.truncated
          ? createElement('p', { role: 'status' }, 'The file list is truncated; some files are not shown.')
          : null,
        filesState.status === 'ready' && filesState.value.incomplete
          ? createElement('p', { role: 'status' }, 'The file search may be incomplete.')
          : null,
        createElement('h3', { 'data-active-file-path': activeFile }, activeRelativePath),
        sourceState.status === 'loading' ? createElement('p', { role: 'status' }, 'Loading file…') : null,
        sourceState.status === 'error'
          ? createElement('p', { role: 'alert' }, sourceState.code === 'workspace-file/not-text'
            ? 'This file is not UTF-8 text and cannot be previewed. ' + sourceState.message
            : 'Could not read file: ' + sourceState.message)
          : null,
        sourceState.status === 'ready'
          ? createElement('pre', {
            'aria-label': 'Skill file source',
            'data-active-file-path': activeFile,
            style: { whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', maxWidth: '100%' },
          }, sourceState.text)
          : null,
      );
    }

    function SkillBrowser({ sessionId, discover, listFiles, readFile }) {
      const [state, setState] = useState({ status: 'loading' });
      const [selectedPath, setSelectedPath] = useState(null);

      useEffect(() => {
        const controller = new AbortController();
        setState({ status: 'loading' });
        setSelectedPath(null);
        discover(sessionId, controller.signal).then(
          (value) => {
            if (controller.signal.aborted) return;
            setState({ status: 'ready', value });
            setSelectedPath(value.skills[0]?.path || null);
          },
          (error) => {
            if (!controller.signal.aborted) setState({ status: 'error', message: errorMessage(error) });
          },
        );
        return () => controller.abort();
      }, [sessionId, discover]);

      const skills = state.status === 'ready' ? state.value.skills : [];
      const selectedSkill = skills.find((skill) => skill.path === selectedPath);
      const skillButtons = skills.map((skill) => createElement('li', { key: skill.path },
        createElement('button', {
          type: 'button',
          'data-skill-path': skill.path,
          'aria-pressed': selectedPath === skill.path,
          onClick: () => setSelectedPath(skill.path),
          style: { display: 'block', textAlign: 'left', cursor: 'pointer', width: '100%', marginBottom: '0.4rem' },
        },
        createElement('strong', null, skill.name),
        createElement('span', { style: { display: 'block', opacity: 0.75, fontSize: '0.9em' } },
          skill.description || (skill.metadataError ? 'Metadata unavailable' : skill.path)))));

      return createElement('section', { style: { padding: '1.25rem', height: '100%', overflow: 'auto' } },
        createElement('h2', null, 'Skills'),
        state.status === 'loading' ? createElement('p', { role: 'status' }, 'Discovering Skills in this Workspace…') : null,
        state.status === 'error' ? createElement('p', { role: 'alert' }, 'Could not discover Skills: ' + state.message) : null,
        state.status === 'ready' && skills.length === 0
          ? createElement('p', null, 'No SKILL.md files were found in this Workspace.')
          : null,
        state.status === 'ready' && skills.length > 0
          ? createElement('ul', { 'aria-label': 'Skill list', style: { listStyle: 'none', padding: 0 } }, ...skillButtons)
          : null,
        state.status === 'ready' && state.value.truncated
          ? createElement('p', { role: 'status' }, 'The Skill list reached its result limit; narrow the Workspace to see more.')
          : null,
        state.status === 'ready' && state.value.incomplete
          ? createElement('p', { role: 'status' }, 'Skill discovery may be incomplete because the Workspace search was bounded.')
          : null,
        selectedSkill
          ? createElement(SkillDetail, { key: selectedSkill.path, sessionId, skill: selectedSkill, listFiles, readFile })
          : null,
      );
    }

    function Panel({ useAuthorSession, discoverSkills, listSkillFiles, readSkillFile }) {
      const sessionId = useAuthorSession((session) => session.key);
      return createElement('section', { style: { height: '100%', overflow: 'auto' } },
        createElement('h1', { style: { padding: '1.25rem 1.25rem 0' } }, 'CA Author'),
        sessionId
          ? createElement(SkillBrowser, {
            key: sessionId,
            sessionId,
            discover: discoverSkills,
            listFiles: listSkillFiles,
            readFile: readSkillFile,
          })
          : createElement('p', { style: { padding: '1.25rem' } }, 'Open a DSH workspace session to browse its Skills.'),
      );
    }

    function PanelIcon() {
      return createElement('span', { 'aria-hidden': true }, 'CA');
    }

    function apply(ctx) {
      const remote = ctx.remote;
      const discoverBound = (sessionId, signal) => discoverSkills(remote, sessionId, signal);
      const listBound = (sessionId, skill, signal) => listSkillFiles(remote, sessionId, skill, signal);
      const readBound = (sessionId, skill, path, signal) => readSkillFile(remote, sessionId, skill, path, signal);

      ctx.effect(function* () {
        yield ctx.slots.inject('main', () => ctx.slots.register({
          name: 'main',
          key: panelId,
          inject: () => ({
            hooks: { authorSession: ctx.uiSession.adapter.current },
            discoverSkills: discoverBound,
            listSkillFiles: listBound,
            readSkillFile: readBound,
          }),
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
