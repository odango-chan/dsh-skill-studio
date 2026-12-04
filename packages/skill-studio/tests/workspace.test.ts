import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import {
  discoverSkills,
  listWorkspaceDirectory,
  readWorkspaceDocument,
  type WorkspaceFilesRemote,
} from '../src/client/workspace.ts';

const ROOT = 'C:/Work';
const SESSION = 'session-1';

function page(offset: number, text: string, eof: boolean, version = 'v1') {
  const lines = text.length === 0 ? 0 : text.split('\n').length;
  return { ok: true, value: { offset, lines, text, eof, version } };
}

test('joins pages from one version and exposes one identity', async () => {
  const remote: WorkspaceFilesRemote = {
    async list() { throw new Error('not used'); },
    async read(_session, _path, options) {
      assert.equal(options.offset, 1);
      return page(1, 'line one\nline two', true);
    },
  };
  const document = await readWorkspaceDocument(
    remote, SESSION, ROOT, 'skills/echo/SKILL.md', new AbortController().signal, 10,
  );
  assert.equal(document.text, 'line one\nline two');
  assert.equal(document.identity.version, 'v1');
  assert.equal(document.identity.root, ROOT);
  assert.equal(document.previewKind, 'markdown');
});

test('refuses a page set whose version changed mid-read', async () => {
  let call = 0;
  const remote: WorkspaceFilesRemote = {
    async list() { throw new Error('not used'); },
    async read(_session, _path, options) {
      call += 1;
      return call === 1 ? page(1, 'a', false, 'v1') : page(options.offset, 'b', true, 'v2');
    },
  };
  await assert.rejects(
    readWorkspaceDocument(remote, SESSION, ROOT, 'big.md', new AbortController().signal, 5000),
    /changed while it was being read/,
  );
});

test('validates listing containment before the UI sees entries', async () => {  const remote: WorkspaceFilesRemote = {
    async list() {
      return { ok: true, value: { path: 'C:/Elsewhere', entries: [], truncated: false } };
    },
    async read() { throw new Error('not used'); },
  };
  await assert.rejects(
    listWorkspaceDirectory(remote, SESSION, ROOT, '', new AbortController().signal),
    /outside the Session Workspace/,
  );
});

test('lists one directory with workspace-relative child identities', async () => {
  const remote: WorkspaceFilesRemote = {
    async list(_session, path) {
      assert.equal(path, 'C:/Work/skills/echo');
      return {
        ok: true,
        value: {
          path: 'skills/echo',
          entries: [
            { name: 'SKILL.md', type: 'file' },
            { name: 'references', type: 'directory' },
          ],
          truncated: false,
        },
      };
    },
    async read() { throw new Error('not used'); },
  };
  const listing = await listWorkspaceDirectory(remote, SESSION, ROOT, 'skills/echo', new AbortController().signal);
  assert.equal(listing.relativePath, 'skills/echo');
  assert.deepEqual(listing.entries.map((entry) => entry.relativePath), [
    'skills/echo/SKILL.md', 'skills/echo/references',
  ]);
});

test('discovers nested SKILL.md files and keeps their frontmatter name', async () => {
  const levels: Record<string, Array<{ name: string; type: 'file' | 'directory' }>> = {
    '': [{ name: '.agents', type: 'directory' }],
    '.agents': [{ name: 'skills', type: 'directory' }],
    '.agents/skills': [{ name: 's1', type: 'directory' }, { name: 's2', type: 'directory' }],
    '.agents/skills/s1': [{ name: 'SKILL.md', type: 'file' }],
    '.agents/skills/s2': [{ name: 'SKILL.md', type: 'file' }, { name: 'manifest.json', type: 'file' }],
  };
  const remote: WorkspaceFilesRemote = {
    async list(_session, absolutePath) {
      const relative = absolutePath.replace('C:/Work', '').replace(/^\//, '');
      return {
        ok: true,
        value: { path: relative, entries: levels[relative] ?? [], truncated: false },
      };
    },
    async read(_session, absolutePath) {
      const name = absolutePath.includes('s2') ? 'second' : 'first';
      return page(1, `---\nname: ${name}\ndescription: Demo ${name}\n---\n`, true);
    },
  };
  const discovery = await discoverSkills(remote, SESSION, ROOT, new AbortController().signal);
  assert.deepEqual(discovery.skills.map((skill) => [skill.name, skill.relativePath]), [
    ['first', '.agents/skills/s1/SKILL.md'],
    ['second', '.agents/skills/s2/SKILL.md'],
  ]);
  assert.equal(discovery.incomplete, false);
  assert.equal(discovery.truncated, false);
});

test('an aborted read rejects instead of applying a late page', async () => {
  const controller = new AbortController();
  let release: (() => void) | undefined;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  const remote: WorkspaceFilesRemote = {
    async list() { throw new Error('not used'); },
    async read() {
      await gate;
      return page(1, 'late page', true);
    },
  };
  const pending = readWorkspaceDocument(remote, SESSION, ROOT, 'slow.md', controller.signal);
  controller.abort(new Error('cancelled by a newer selection'));
  release?.();
  await assert.rejects(pending, /cancelled by a newer selection/);
});
