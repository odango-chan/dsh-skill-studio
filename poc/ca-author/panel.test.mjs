import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { test } from 'node:test';

import { apply as applyHost } from './host/index.js';

test('Host registers its shutdown callback', () => {
  let dispose;
  applyHost({ effect: (register) => { dispose = register(); } });
  assert.equal(typeof dispose, 'function');
  dispose();
});

test('the Client factory registers matching sidebar and main panel ids', async () => {
  const [manifestText, source] = await Promise.all([
    readFile(new URL('./client/package.json', import.meta.url), 'utf8'),
    readFile(new URL('./client/client.js', import.meta.url), 'utf8'),
  ]);
  let entry;
  runInNewContext(source, {
    window: { __ModuleLoader__: { load(factory) { entry = factory; } } },
  });
  assert.equal(entry.id, JSON.parse(manifestText).name);

  const client = entry.factory((specifier) => {
    assert.equal(specifier, 'react');
    return { createElement: (tag, props, ...children) => ({ tag, props, children }) };
  });
  assert.ok(client.inject.includes('remote'));
  assert.ok(client.inject.includes('remote.workspaceFiles'));

  const slots = [];
  const sessionSource = { getSnapshot: () => ({ key: undefined }) };
  const searchCalls = [];
  const readCalls = [];
  const listCalls = [];
  let failDiscovery = false;
  const searchError = Object.assign(new Error('Workspace search is unavailable'), {
    code: 'workspace-file/search-failed',
  });
  const missingError = Object.assign(new Error('file is missing'), {
    code: 'workspace-file/not-found',
  });
  const echoSkillPath = '.agents/skills/ca-author-echo/SKILL.md';
  const transferSkillPath = '.agents/skills/ca-author-transfer/SKILL.md';
  const echoProcedurePath = '.agents/skills/ca-author-echo/scripts/procedure.py';
  const echoResourcePath = '.agents/skills/ca-author-echo/resources/README.md';
  const transferResourcePath = '.agents/skills/ca-author-transfer/resources/manifest.json';
  const echoSkill = [
    '---',
    'name: ca-author-echo',
    'description: >-',
    '  A small Python Skill sample',
    '  for testing Workspace browsing.',
    '---',
    '',
    '# Echo Skill',
  ].join('\n');
  const transferSkill = [
    '---',
    'name: "ca-author-transfer"',
    "description: 'A second Skill hidden by .gitignore to test discovery.'",
    '---',
    '',
    '# Transfer Skill',
  ].join('\n');

  const searchAnswers = {
    'SKILL.md': {
      matches: [
        { path: echoSkillPath, type: 'file' },
        { path: transferSkillPath, type: 'file' },
        { path: 'SKILL.md', type: 'file' },
        { path: '.agents/skills/ca-author-echo/README.md', type: 'file' },
        { path: '.agents/skills/ca-author-echo/SKILL.md', type: 'directory' },
        { path: '.agents/skills/ca-author-echo/../../outside/SKILL.md', type: 'file' },
        { path: '/outside/SKILL.md', type: 'file' },
        { path: '.agents/skills/ca-author-transfer/skill.md', type: 'file' },
      ],
      truncated: false,
      incomplete: false,
    },
    '.agents/skills/ca-author-echo/': {
      matches: [
        { path: echoSkillPath, type: 'file' },
        { path: echoProcedurePath, type: 'file' },
        { path: echoResourcePath, type: 'file' },
        { path: '.agents/skills/ca-author-echo-other/escape.py', type: 'file' },
        { path: '.agents/skills/ca-author-echo/../escape.py', type: 'file' },
        { path: '.agents/skills/ca-author-echo/scripts', type: 'directory' },
      ],
      truncated: true,
      incomplete: true,
    },
    '.agents/skills/ca-author-transfer/': {
      matches: [
        { path: transferSkillPath, type: 'file' },
        { path: transferResourcePath, type: 'file' },
      ],
      truncated: false,
      incomplete: false,
    },
    '/': {
      matches: [
        { path: 'nested/asset.txt', type: 'file' },
        { path: 'nested/SKILL.md', type: 'file' },
      ],
      truncated: false,
      incomplete: false,
    },
  };

  const sourceByPath = new Map([
    [echoSkillPath, echoSkill],
    [transferSkillPath, transferSkill],
    [echoProcedurePath, 'line one\nline two\nline three'],
    [echoResourcePath, '# Echo resources\nA related text asset.'],
    [transferResourcePath, '{\n  "mode": "chunked"\n}'],
    ['SKILL.md', '---\nname: root-skill\n---\n# Root Skill'],
    ['nested/asset.txt', 'root asset'],
    ['nested/SKILL.md', '---\nname: nested-root-skill\n---\n# Nested'],
  ]);

  const remote = {
    workspaceFiles: {
      search: async (sessionId, request, signal) => {
        searchCalls.push({ sessionId, request, signal });
        if (failDiscovery && request.query === 'SKILL.md') return { ok: false, error: searchError };
        return { ok: true, value: searchAnswers[request.query] || { matches: [], truncated: false, incomplete: false } };
      },
      read: async (sessionId, path, range, signal) => {
        readCalls.push({ sessionId, path, range, signal });
        if (path.endsWith('/missing.py')) return { ok: false, error: missingError };
        if (path.endsWith('/procedure.py') && range.offset === 1) {
          return { ok: true, value: { offset: 1, text: 'line one\nline two', lines: 2, eof: false } };
        }
        if (path.endsWith('/procedure.py') && range.offset === 3) {
          return { ok: true, value: { offset: 3, text: 'line three', lines: 1, eof: true } };
        }
        if (path.endsWith('/no-progress.py')) {
          return { ok: true, value: { offset: range.offset, text: '', lines: 0, eof: false } };
        }
        const text = sourceByPath.get(path);
        if (text === undefined) return { ok: false, error: missingError };
        return {
          ok: true,
          value: {
            offset: range.offset,
            text,
            lines: text.split('\n').length,
            eof: true,
          },
        };
      },
      list: async (sessionId, path, signal) => {
        listCalls.push({ sessionId, path, signal });
        return {
          ok: true,
          value: {
            path: '',
            truncated: false,
            entries: [
              { name: 'SKILL.md', type: 'file' },
              { name: 'README.md', type: 'file' },
              { name: 'nested', type: 'directory' },
            ],
          },
        };
      },
    },
  };

  client.apply({
    uiSession: { adapter: { current: sessionSource } },
    remote,
    effect: (register) => { for (const attach of register()) attach(); },
    slots: {
      inject: (name, attach) => () => attach(),
      register: (config, render) => slots.push({ config, render }),
    },
  });

  assert.equal(slots.length, 2);
  const [main, sidebar] = slots;
  assert.equal(main.config.name, 'main');
  assert.equal(sidebar.config.name, 'sidebar.panellist');
  assert.equal(main.config.key, sidebar.config.id);
  assert.equal(sidebar.config.label, 'CA Author');
  const props = main.config.inject();
  assert.equal(props.hooks.authorSession, sessionSource);
  const blankPanel = main.render({
    useAuthorSession: (select) => select(props.hooks.authorSession.getSnapshot()),
  });
  assert.equal(blankPanel.children[0].children[0], 'CA Author');
  assert.match(blankPanel.children.at(-1).children[0], /Open a DSH workspace session/);

  const signal = new AbortController().signal;
  const discovered = await props.discoverSkills('selected-session', signal);
  assert.equal(JSON.stringify(discovered.skills.map((skill) => skill.path)), JSON.stringify([
    echoSkillPath,
    transferSkillPath,
    'SKILL.md',
  ]));
  assert.equal(discovered.skills[0].name, 'ca-author-echo');
  assert.equal(discovered.skills[0].description, 'A small Python Skill sample for testing Workspace browsing.');
  assert.equal(discovered.skills[1].name, 'ca-author-transfer');
  assert.equal(discovered.skills[1].description, 'A second Skill hidden by .gitignore to test discovery.');
  assert.equal(discovered.skills[2].name, 'root-skill');
  assert.equal(discovered.truncated, false);
  assert.equal(discovered.incomplete, false);
  assert.equal(searchCalls[0].sessionId, 'selected-session');
  assert.equal(JSON.stringify(searchCalls[0].request), JSON.stringify({
    query: 'SKILL.md',
    excludedPaths: [],
    includeHidden: true,
    respectGitignore: false,
  }));

  const echo = discovered.skills[0];
  const echoFiles = await props.listSkillFiles('selected-session', echo, signal);
  assert.equal(JSON.stringify(echoFiles.files.map((file) => file.path)), JSON.stringify([
    echoSkillPath,
    echoResourcePath,
    echoProcedurePath,
  ]));
  assert.equal(echoFiles.truncated, true);
  assert.equal(echoFiles.incomplete, true);
  assert.equal(searchCalls.at(-1).request.query, '.agents/skills/ca-author-echo/');

  const procedure = await props.readSkillFile('selected-session', echo, echoProcedurePath, signal);
  assert.equal(procedure, 'line one\nline two\nline three');
  const procedureReads = readCalls.filter((call) => call.path === echoProcedurePath);
  assert.equal(JSON.stringify(procedureReads.map((call) => call.range.offset)), JSON.stringify([1, 3]));
  assert.ok(procedureReads.every((call) => call.sessionId === 'selected-session' && call.signal === signal));

  const transfer = discovered.skills[1];
  const transferFiles = await props.listSkillFiles('selected-session', transfer, signal);
  assert.equal(JSON.stringify(transferFiles.files.map((file) => file.path)), JSON.stringify([
    transferSkillPath,
    transferResourcePath,
  ]));

  const rootSkill = discovered.skills[2];
  const rootFiles = await props.listSkillFiles('selected-session', rootSkill, signal);
  assert.equal(JSON.stringify(rootFiles.files.map((file) => file.path)), JSON.stringify([
    'SKILL.md',
    'README.md',
    'nested/asset.txt',
    'nested/SKILL.md',
  ]));
  assert.equal(searchCalls.at(-1).request.query, '/');
  assert.equal(JSON.stringify(listCalls.map((call) => call.path)), JSON.stringify(['.']));

  await assert.rejects(
    props.readSkillFile('selected-session', echo, '.agents/skills/ca-author-echo/../outside.py', signal),
    /workspace-relative|escapes the workspace/,
  );
  await assert.rejects(
    props.readSkillFile('selected-session', echo, '.agents/skills/other/secret.py', signal),
    /outside the selected Skill directory/,
  );
  await assert.rejects(
    props.readSkillFile('selected-session', echo, '.agents/skills/ca-author-echo/missing.py', signal),
    (error) => error === missingError,
  );
  await assert.rejects(
    props.readSkillFile('selected-session', echo, '.agents/skills/ca-author-echo/no-progress.py', signal),
    /no progress/,
  );

  failDiscovery = true;
  await assert.rejects(
    props.discoverSkills('selected-session', signal),
    (error) => error === searchError,
  );
});
