// Dynamic Client factory for the public DSH 0.2.2-rc.5 ModuleLoader.
window.__ModuleLoader__.load({
  id: '@odango-chan/dsh-skill-studio-client',
  factory(require) {
    const { createElement, useCallback, useEffect, useMemo, useRef, useState } = require('react');
    const panelId = 'dsh-skill-studio';
    const MAX_SKILLS = 100;
    const PAGE_LINES = 1000;
    const MAX_FILE_LINES = 20000;
    const METADATA_LINES = 200;
    const MAX_DIRECTORIES = 2000;
    const MAX_DIRECTORY_ENTRIES = 20000;
    const MAX_DIRECTORY_DEPTH = 16;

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
        || path === '~' || path.startsWith('~/') || path.includes('\\')
        || path.includes('\0') || /^[a-z]:/i.test(path)) {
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
        || typeof page.version !== 'string' || page.offset !== offset) {
        throw new Error('DSH returned an invalid text page for ' + safePath);
      }
      return page;
    }

    async function readTextAtPath(remote, sessionId, safePath, signal, maxLines) {
      const pages = [];
      let offset = 1;
      let totalLines = 0;
      let version;
      for (;;) {
        const remaining = maxLines - totalLines;
        if (remaining <= 0) throw new Error('File exceeds the preview limit of ' + maxLines + ' lines');
        const page = await readPage(remote, sessionId, safePath, signal, offset, Math.min(PAGE_LINES, remaining));
        if (version === undefined) version = page.version;
        else if (page.version !== version) {
          throw new Error('File changed while reading ' + safePath + '; reopen it for a consistent preview');
        }
        if (page.lines > 0) pages.push(page.text);
        totalLines += page.lines;
        if (page.eof) return pages.join('\n');
        if (page.lines === 0) throw new Error('DSH returned a text page with no progress for ' + safePath);
        offset += page.lines;
      }
    }

    async function readText(remote, sessionId, path, signal, maxLines) {
      return readTextAtPath(remote, sessionId, safeWorkspacePath(path), signal, maxLines);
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

    function childWorkspacePath(directory, name) {
      if (typeof name !== 'string' || name.length === 0 || name === '.' || name === '..'
        || name.includes('/') || name.includes('\\') || name.includes('\0')) {
        throw new Error('DSH returned an invalid workspace directory entry');
      }
      return safeWorkspacePath(directory ? directory + '/' + name : name);
    }

    function treeRootOf(root) {
      return root.replace(/[/\\]+$/, '');
    }

    function workspaceTreePath(root, relativePath) {
      const parent = treeRootOf(root);
      const relative = relativePath.replaceAll('\\\\', '/').replace(/^\\/+/, '');
      if (!relative) return parent;
      return parent ? parent + '/' + relative : '/' + relative;
    }

    function childTreePath(parent, name) {
      if (typeof name !== 'string' || name.length === 0 || name === '.' || name === '..'
        || name.includes('/') || name.includes('\\\\') || name.includes('\\0')) {
        throw new Error('DSH returned an invalid Workspace directory entry');
      }
      const normalized = parent.replace(/[/\\\\]+$/, '');
      return normalized ? normalized + '/' + name : '/' + name;
    }

    function parentTreePath(path) {
      return path.slice(0, path.lastIndexOf('/'));
    }

    function isDescendantTreePath(parent, child) {
      const normalized = parent.replace(/[/\\\\]+$/, '');
      const prefix = normalized ? normalized + '/' : '/';
      return child !== parent && child.startsWith(prefix);
    }

    function safeAbsoluteWorkspacePath(root, path) {
      if (typeof path !== 'string' || path.length === 0
        || !(path.startsWith('/') || /^[a-z]:[/\\\\]/i.test(path) || path.startsWith('\\\\\\\\'))) {
        throw new Error('Refusing a Workspace path that is not absolute');
      }
      const normalize = (value) => value.replaceAll('\\\\', '/').replace(/\\/+$/, '') || (value.startsWith('/') ? '/' : '');
      const normalizedRoot = normalize(root);
      const normalizedPath = normalize(path);
      const windows = /^[a-z]:\\//i.test(normalizedRoot) || normalizedRoot.startsWith('//');
      const compareRoot = windows ? normalizedRoot.toLowerCase() : normalizedRoot;
      const comparePath = windows ? normalizedPath.toLowerCase() : normalizedPath;
      const prefix = compareRoot.endsWith('/') ? compareRoot : compareRoot + '/';
      if (comparePath !== compareRoot && !comparePath.startsWith(prefix)) {
        throw new Error('Refusing a Workspace path outside the current Session root');
      }
      return path;
    }

    async function listDirectory(remote, sessionId, path, signal) {
      const listing = unwrapRemote(await remote.workspaceFiles.list(sessionId, path, signal));
      if (typeof listing.path !== 'string' || !Array.isArray(listing.entries)
        || typeof listing.truncated !== 'boolean') {
        throw new Error('DSH returned an invalid Workspace directory listing for ' + path);
      }
      if (listing.path !== '') safeWorkspacePath(listing.path);
      return listing;
    }

    async function listWorkspaceDirectory(remote, sessionId, root, path, signal) {
      const absolutePath = safeAbsoluteWorkspacePath(root, path);
      const listing = unwrapRemote(await remote.workspaceFiles.list(sessionId, absolutePath, signal));
      if (typeof listing.path !== 'string' || !Array.isArray(listing.entries)
        || typeof listing.truncated !== 'boolean') {
        throw new Error('DSH returned an invalid Workspace directory listing for ' + absolutePath);
      }
      if (listing.path !== '') safeWorkspacePath(listing.path);
      const parent = workspaceTreePath(root, listing.path);
      const entries = listing.entries.map((entry) => {
        if (!entry || typeof entry.name !== 'string'
          || !['file', 'directory', 'other'].includes(entry.type)) {
          throw new Error('DSH returned an invalid Workspace directory entry in ' + absolutePath);
        }
        return {
          path: childTreePath(parent, entry.name),
          name: entry.name,
          meta: { kind: entry.type, hidden: entry.name.startsWith('.') },
        };
      });
      return { path: parent, entries, truncated: listing.truncated };
    }

    async function listWorkspaceDirectory(remote, sessionId, root, path, signal) {
      const requestedPath = path ? safeWorkspacePath(path) : '.';
      const listing = await listDirectory(remote, sessionId, requestedPath, signal);
      const entries = listing.entries.map((entry) => {
        if (!entry || typeof entry.name !== 'string'
          || !['file', 'directory', 'other'].includes(entry.type)) {
          throw new Error('DSH returned an invalid Workspace directory entry in ' + requestedPath);
        }
        return {
          path: childWorkspacePath(listing.path, entry.name),
          name: entry.name,
          meta: { kind: entry.type, hidden: entry.name.startsWith('.') },
        };
      });
      return { path: listing.path, entries, truncated: listing.truncated };
    }

    async function walkFiles(remote, sessionId, rootDirectory, signal) {
      const initialPath = rootDirectory || '.';
      const queue = [{ path: initialPath, depth: 0 }];
      const visited = new Set([initialPath]);
      const files = new Set();
      let directoryCount = 0;
      let entryCount = 0;
      let truncated = false;
      let incomplete = false;

      while (queue.length > 0) {
        if (signal.aborted) throw signal.reason || new Error('Operation aborted');
        const remainingDirectories = MAX_DIRECTORIES - directoryCount;
        if (remainingDirectories <= 0) {
          truncated = true;
          break;
        }
        const batch = queue.splice(0, Math.min(4, remainingDirectories));
        directoryCount += batch.length;
        const results = await mapLimit(batch, 4, async (directory) => {
          try {
            return {
              directory,
              listing: await listDirectory(remote, sessionId, directory.path, signal),
            };
          } catch (error) {
            if (signal.aborted) throw error;
            return { directory, error };
          }
        }, signal);

        const nextDirectories = [];
        for (const result of results) {
          if (result.error) {
            if (result.directory.depth === 0) throw result.error;
            incomplete = true;
            continue;
          }

          const listing = result.listing;
          const canonicalDirectory = listing.path;
          if (rootDirectory && canonicalDirectory !== rootDirectory
            && !canonicalDirectory.startsWith(rootDirectory + '/')) {
            incomplete = true;
            continue;
          }
          if (listing.truncated) truncated = true;

          for (const entry of listing.entries) {
            entryCount += 1;
            if (entryCount > MAX_DIRECTORY_ENTRIES) {
              truncated = true;
              break;
            }
            if (!entry || typeof entry.name !== 'string') {
              incomplete = true;
              continue;
            }
            if (entry.type === 'other') continue;
            if (entry.type !== 'file' && entry.type !== 'directory') {
              incomplete = true;
              continue;
            }
            let path;
            try {
              path = childWorkspacePath(canonicalDirectory, entry.name);
            } catch {
              incomplete = true;
              continue;
            }
            if (rootDirectory && path !== rootDirectory && !path.startsWith(rootDirectory + '/')) {
              incomplete = true;
              continue;
            }
            if (entry.type === 'file') {
              files.add(path);
              continue;
            }
            if (result.directory.depth >= MAX_DIRECTORY_DEPTH) {
              truncated = true;
              continue;
            }
            if (!visited.has(path)) {
              visited.add(path);
              nextDirectories.push({ path, depth: result.directory.depth + 1 });
            }
          }
          if (entryCount > MAX_DIRECTORY_ENTRIES) break;
        }
        queue.push(...nextDirectories);
        if (entryCount > MAX_DIRECTORY_ENTRIES) break;
      }

      if (queue.length > 0) truncated = true;
      return { files: [...files], truncated, incomplete };
    }

    async function discoverSkills(remote, sessionId, signal) {
      const walked = await walkFiles(remote, sessionId, '', signal);
      const paths = walked.files
        .filter((path) => basename(path).toLowerCase() === 'skill.md')
        .sort((left, right) => {
          const a = left.toLowerCase();
          const b = right.toLowerCase();
          return a < b ? -1 : a > b ? 1 : left < right ? -1 : left > right ? 1 : 0;
        });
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
        truncated: walked.truncated || paths.length > MAX_SKILLS,
        incomplete: walked.incomplete,
      };
    }

    async function listSkillFiles(remote, sessionId, skill, signal) {
      const skillPath = safeWorkspacePath(skill.path);
      if (basename(skillPath).toLowerCase() !== 'skill.md' || directoryOf(skillPath) !== skill.directory) {
        throw new Error('Invalid Skill identity');
      }
      const walked = await walkFiles(remote, sessionId, skill.directory, signal);
      const paths = new Set([skillPath, ...walked.files]);
      const files = [...paths].map((path) => ({
        path,
        relativePath: skill.directory ? path.slice(skill.directory.length + 1) : path,
      })).sort((left, right) => {
        if (left.path === skillPath) return -1;
        if (right.path === skillPath) return 1;
        const leftDepth = left.relativePath.split('/').length;
        const rightDepth = right.relativePath.split('/').length;
        if (leftDepth !== rightDepth) return leftDepth - rightDepth;
        const a = left.relativePath.toLowerCase();
        const b = right.relativePath.toLowerCase();
        return a < b ? -1 : a > b ? 1
          : left.relativePath < right.relativePath ? -1
            : left.relativePath > right.relativePath ? 1 : 0;
      });
      return { files, truncated: walked.truncated, incomplete: walked.incomplete };
    }

    async function readSkillFile(remote, sessionId, skill, path, signal) {
      const skillPath = safeWorkspacePath(skill.path);
      const safePath = safeWorkspacePath(path);
      if (basename(skillPath).toLowerCase() !== 'skill.md' || directoryOf(skillPath) !== skill.directory
        || (skill.directory && !safePath.startsWith(skill.directory + '/'))) {
        throw new Error('Refusing to read a file outside the selected Skill directory');
      }
      return readText(remote, sessionId, safePath, signal, MAX_FILE_LINES);
    }

    async function readWorkspaceFile(remote, sessionId, root, path, signal) {
      const absolutePath = safeAbsoluteWorkspacePath(root, path);
      return readTextAtPath(remote, sessionId, absolutePath, signal, MAX_FILE_LINES);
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
            if (!controller.signal.aborted) setSourceState({ status: 'ready', text, path: activeFile });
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
          ? createElement('p', { role: 'status' }, 'The file listing may be incomplete because one or more directories could not be read.')
          : null,
        createElement('h3', { 'data-selected-file-path': activeFile }, activeRelativePath),
        sourceState.status === 'loading' ? createElement('p', { role: 'status' }, 'Loading file…') : null,
        sourceState.status === 'error'
          ? createElement('p', { role: 'alert' }, sourceState.code === 'workspace-file/not-text'
            ? 'This file is not UTF-8 text and cannot be previewed. ' + sourceState.message
            : 'Could not read file: ' + sourceState.message)
          : null,
        sourceState.status === 'ready'
          ? createElement('pre', {
            'aria-label': 'Skill file source',
            'data-active-file-path': sourceState.path,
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
          ? createElement('p', { role: 'status' }, 'Skill discovery reached a safety limit; some Skills may not be shown.')
          : null,
        state.status === 'ready' && state.value.incomplete
          ? createElement('p', { role: 'status' }, 'Some Workspace directories could not be read; the Skill list may be incomplete.')
          : null,
        selectedSkill
          ? createElement(SkillDetail, { key: selectedSkill.path, sessionId, skill: selectedSkill, listFiles, readFile })
          : null,
      );
    }

    const FILE_TREE_OPTIONS = Object.freeze({
      fallback: createElement('p', { role: 'status' }, 'The DSH native Workspace tree is unavailable in this profile.'),
    });

    function WorkspaceExplorer({
      sessionId, cwd, discoverSkills, listWorkspaceDirectory, readWorkspaceFile, renderFactorySlot,
    }) {
      const currentCwd = cwd;
      const [skillsState, setSkillsState] = useState({ status: 'loading' });
      const [entries, setEntries] = useState([]);
      const [expanded, setExpanded] = useState([]);
      const [directories, setDirectories] = useState({ '': { loading: true } });
      const [selectedPath, setSelectedPath] = useState(null);
      const [sourceState, setSourceState] = useState({ status: 'empty' });
      const requests = useRef(new Map());

      const loadDirectory = useCallback(async (path) => {
        const previous = requests.current.get(path);
        if (previous) previous.abort();
        const controller = new AbortController();
        requests.current.set(path, controller);
        setDirectories((current) => ({ ...current, [path]: { loading: true } }));
        try {
          const listing = await listWorkspaceDirectory(sessionId, cwd, path, controller.signal);
          if (controller.signal.aborted) return [];
          setEntries((current) => {
            const retained = path === cwd
              ? []
              : current.filter((entry) => entry.path !== path && !isDescendantTreePath(path, entry.path));
            const byPath = new Map(retained.map((entry) => [entry.path, entry]));
            for (const entry of listing.entries) byPath.set(entry.path, entry);
            return [...byPath.values()];
          });
          setDirectories((current) => ({ ...current, [path]: { truncated: listing.truncated } }));
          return listing.entries;
        } catch (error) {
          if (!controller.signal.aborted) {
            setDirectories((current) => ({ ...current, [path]: { failure: errorMessage(error) } }));
          }
          return [];
        } finally {
          if (requests.current.get(path) === controller) requests.current.delete(path);
        }
      }, [sessionId, cwd, listWorkspaceDirectory]);

      useEffect(() => {
        setEntries([]);
        setExpanded([]);
        setDirectories(cwd ? { [cwd]: { loading: true } } : {});
        setSelectedPath(null);
        setSourceState({ status: 'empty' });
        if (cwd) void loadDirectory(cwd);
        return () => {
          for (const controller of requests.current.values()) controller.abort();
          requests.current.clear();
        };
      }, [sessionId, currentCwd, cwd, loadDirectory]);

      useEffect(() => {
        const controller = new AbortController();
        setSkillsState({ status: 'loading' });
        discoverSkills(sessionId, controller.signal).then(
          (value) => {
            if (controller.signal.aborted) return;
            setSkillsState({ status: 'ready', value });
            if (value.skills[0]) setSelectedPath((current) => current || workspaceTreePath(cwd, value.skills[0].path));
          },
          (error) => {
            if (!controller.signal.aborted) setSkillsState({ status: 'error', message: errorMessage(error) });
          },
        );
        return () => controller.abort();
      }, [sessionId, cwd, discoverSkills]);

      useEffect(() => {
        if (!selectedPath) {
          setSourceState({ status: 'empty' });
          return undefined;
        }
        const controller = new AbortController();
        setSourceState({ status: 'loading', path: selectedPath });
        readWorkspaceFile(sessionId, cwd, selectedPath, controller.signal).then(
          (text) => {
            if (!controller.signal.aborted) setSourceState({ status: 'ready', text, path: selectedPath });
          },
          (error) => {
            if (!controller.signal.aborted) {
              setSourceState({ status: 'error', message: errorMessage(error), code: error?.code, path: selectedPath });
            }
          },
        );
        return () => controller.abort();
      }, [sessionId, selectedPath, readWorkspaceFile]);

      const toggleDirectory = useCallback((entry, nextExpanded) => {
        setExpanded((current) => nextExpanded
          ? [...new Set([...current, entry.path])]
          : current.filter((path) => path !== entry.path));
        if (nextExpanded) void loadDirectory(entry.path);
      }, [loadDirectory]);

      const openFile = useCallback((entry) => setSelectedPath(entry.path), []);
      const revealSkill = useCallback(async (skill) => {
        setSelectedPath(workspaceTreePath(cwd, skill.path));
        const ancestors = skill.directory ? skill.directory.split('/').filter(Boolean) : [];
        await loadDirectory(cwd);
        let current = cwd;
        for (const segment of ancestors) {
          current = childTreePath(current, segment);
          await loadDirectory(current);
        }
        setExpanded(ancestors.map((_, index) => {
          let path = cwd;
          for (const segment of ancestors.slice(0, index + 1)) path = childTreePath(path, segment);
          return path;
        }));
      }, [cwd, loadDirectory]);

      const rootPath = treeRootOf(cwd);
      const rootDirectories = entries.filter((entry) => parentTreePath(entry.path) === rootPath
        && entry.meta?.kind === 'directory');
      const packageButtons = rootDirectories
        .filter((entry) => entry.name === 'lib' || entry.name === 'output')
        .map((entry) => createElement('button', {
          key: entry.path,
          type: 'button',
          'data-package-path': entry.path,
          onClick: async () => {
            setExpanded((current) => [...new Set([...current, entry.path])]);
            const children = await loadDirectory(entry.path);
            const firstFile = children.find((child) => child.meta?.kind === 'file');
            if (firstFile) setSelectedPath(firstFile.path);
          },
          style: { cursor: 'pointer', marginRight: '0.4rem', marginBottom: '0.4rem' },
        }, entry.name));

      const skillButtons = skillsState.status === 'ready'
        ? skillsState.value.skills.map((skill) => createElement('li', { key: skill.path },
          createElement('button', {
            type: 'button',
            'data-skill-path': skill.path,
            'aria-pressed': selectedPath === workspaceTreePath(cwd, skill.path),
            onClick: () => { void revealSkill(skill); },
            style: { display: 'block', textAlign: 'left', width: '100%', cursor: 'pointer', marginBottom: '0.35rem' },
          },
          createElement('strong', null, skill.name),
          createElement('span', { style: { display: 'block', opacity: 0.7, fontSize: '0.85em' } },
            skill.description || skill.path))))
        : [];

      const treeDirectories = useMemo(() => {
        const value = { ...directories };
        if (cwd) value[treeRootOf(cwd)] = directories[cwd] || { loading: true };
        return value;
      }, [directories, cwd]);
      const treeInput = useMemo(() => ({
        root: treeRootOf(cwd),
        entries,
        expanded,
        directories: treeDirectories,
        current: selectedPath || undefined,
        onToggle: toggleDirectory,
        onOpen: openFile,
      }), [cwd, entries, expanded, treeDirectories, selectedPath, toggleDirectory, openFile]);
      const tree = renderFactorySlot('sidebar.files.tree', treeInput, FILE_TREE_OPTIONS);

      return createElement('div', {
        'data-workspace-explorer': true,
        style: {
          display: 'grid',
          gridTemplateColumns: 'minmax(230px, 0.36fr) minmax(0, 1fr)',
          flex: '1 1 auto',
          minHeight: 0,
          height: '100%',
          borderTop: '1px solid var(--dsh-border, rgba(128,128,128,.25))',
        },
      },
      createElement('aside', {
        'aria-label': 'Package Explorer',
        style: { minWidth: 0, minHeight: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden', borderRight: '1px solid var(--dsh-border, rgba(128,128,128,.25))' },
      },
        createElement('div', { style: { padding: '0.85rem 1rem', borderBottom: '1px solid var(--dsh-border, rgba(128,128,128,.2))' } },
          createElement('h2', { style: { margin: '0 0 0.6rem', fontSize: '1rem' } }, 'Packages'),
          createElement('h3', { style: { margin: '0 0 0.45rem', fontSize: '0.9rem' } }, 'Skills'),
          skillsState.status === 'loading' ? createElement('p', { role: 'status' }, 'Discovering Skills…') : null,
          skillsState.status === 'error' ? createElement('p', { role: 'alert' }, 'Could not discover Skills: ' + skillsState.message) : null,
          skillsState.status === 'ready' && skillsState.value.skills.length === 0
            ? createElement('p', null, 'No Skills found in this Workspace.')
            : null,
          skillsState.status === 'ready' && skillsState.value.skills.length > 0
            ? createElement('ul', { 'aria-label': 'Skill list', style: { listStyle: 'none', margin: 0, padding: 0, maxHeight: '11rem', overflow: 'auto' } }, ...skillButtons)
            : null,
          skillsState.status === 'ready' && skillsState.value.truncated
            ? createElement('p', { role: 'status' }, 'Skill discovery reached a safety limit; some Skills may not be shown.')
            : null,
          skillsState.status === 'ready' && skillsState.value.incomplete
            ? createElement('p', { role: 'status' }, 'Some Workspace directories could not be read; the Skill list may be incomplete.')
            : null,
          packageButtons.length > 0 ? createElement('div', { 'aria-label': 'Package directories', style: { marginTop: '0.55rem' } }, ...packageButtons) : null),
        createElement('div', { style: { minHeight: 0, flex: '1 1 auto', display: 'flex', flexDirection: 'column', padding: '0.85rem 1rem', overflow: 'hidden' } },
          createElement('h2', { style: { margin: '0 0 0.25rem', fontSize: '1rem' } }, 'Workspace'),
          createElement('p', { style: { margin: '0 0 0.6rem', opacity: 0.65, fontSize: '0.75rem', overflowWrap: 'anywhere' } }, currentCwd || 'Working directory unavailable'),
          createElement('div', { style: { minHeight: 0, flex: '1 1 auto', overflow: 'auto' } }, tree))),
      createElement('section', {
        'aria-label': 'Source',
        style: { minWidth: 0, minHeight: 0, overflow: 'auto', padding: '1rem' },
      },
        createElement('h2', { style: { margin: '0 0 0.35rem', fontSize: '1rem' } }, 'Source'),
        createElement('p', { style: { margin: '0 0 0.85rem', opacity: 0.7, fontSize: '0.85em', overflowWrap: 'anywhere' } },
          selectedPath || 'Select a file in the Workspace tree.'),
        sourceState.status === 'loading' ? createElement('p', { role: 'status' }, 'Loading file…') : null,
        sourceState.status === 'error'
          ? createElement('p', { role: 'alert' }, sourceState.code === 'workspace-file/not-text'
            ? 'This file is not UTF-8 text and cannot be previewed. ' + sourceState.message
            : 'Could not read file: ' + sourceState.message)
          : null,
        sourceState.status === 'ready'
          ? createElement('pre', {
            'aria-label': 'Workspace file source',
            'data-active-file-path': sourceState.path,
            style: { whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', maxWidth: '100%', fontFamily: 'var(--dsh-font-mono, monospace)', fontSize: '0.85rem', lineHeight: 1.55 },
          }, sourceState.text)
          : null,
        sourceState.status === 'empty' ? createElement('p', { role: 'status' }, 'Select a file to inspect its source.') : null));
    }

    function Panel({ useAuthorSession, discoverSkills, listSkillFiles, readSkillFile, listWorkspaceDirectory, readWorkspaceFile, useSessions, renderFactorySlot }) {
      const sessionId = useAuthorSession((session) => session.key);
      const cwd = useSessions((sessions) => sessionId ? sessions.byId[sessionId]?.cwd : undefined);
      return createElement('section', {
        style: { height: '100%', minHeight: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden' },
      },
        createElement('h1', { style: { padding: '1.25rem 1.25rem 0', margin: 0 } }, 'SKILL Studio'),
        sessionId
          ? createElement(WorkspaceExplorer, {
            key: sessionId,
            sessionId,
            cwd,
            discoverSkills,
            listWorkspaceDirectory,
            readWorkspaceFile,
            renderFactorySlot,
          })
          : createElement('p', { style: { padding: '1.25rem' } }, 'Open a DSH workspace session to browse its packages and files.'),
      );
    }

    function PanelIcon() {
      return createElement('span', { 'aria-hidden': true }, 'S');
    }

    function apply(ctx) {
      const remote = ctx.remote;
      const discoverBound = (sessionId, signal) => discoverSkills(remote, sessionId, signal);
      const listBound = (sessionId, skill, signal) => listSkillFiles(remote, sessionId, skill, signal);
      const readBound = (sessionId, skill, path, signal) => readSkillFile(remote, sessionId, skill, path, signal);
      const listWorkspaceBound = (sessionId, path, signal) => listWorkspaceDirectory(remote, sessionId, path, signal);
      const readWorkspaceBound = (sessionId, path, signal) => readWorkspaceFile(remote, sessionId, root, path, signal);

      ctx.effect(function* () {
        yield ctx.slots.inject('main', () => ctx.slots.register({
          name: 'main',
          key: panelId,
          inject: () => ({
            hooks: { authorSession: ctx.uiSession.adapter.current },
            discoverSkills: discoverBound,
            listSkillFiles: listBound,
            readSkillFile: readBound,
            listWorkspaceDirectory: listWorkspaceBound,
            readWorkspaceFile: readWorkspaceBound,
          }),
        }, Panel));

        yield ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
          name: 'sidebar.panellist',
          id: panelId,
          label: 'SKILL Studio',
        }, PanelIcon));
      });
    }

    return { name: 'skill-studio-poc-panel', inject: ['slots', 'uiSession', 'remote', 'remote.workspaceFiles'], apply };
  },
});
