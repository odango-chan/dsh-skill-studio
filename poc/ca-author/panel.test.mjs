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

test('the Client discovers and browses Skills using native Workspace directory listings', async () => {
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
  const listCalls = [];
  const readCalls = [];
  let failRootList = false;
  let failDirectory;
  let truncatedDirectory;
  const listError = Object.assign(new Error('Workspace directory listing is unavailable'), {
    code: 'workspace-file/list-failed',
  });
  const missingError = Object.assign(new Error('file is missing'), {
    code: 'workspace-file/not-found',
  });
  const echoSkillPath = '.agents/skills/ca-author-echo/SKILL.md';
  const transferSkillPath = '.agents/skills/ca-author-transfer/SKILL.md';
  const lowerSkillPath = '.agents/skills/ca-author-lower/skill.md';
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
    "description: 'A second Skill ignored by .gitignore to test discovery.'",
    '---',
    '',
    '# Transfer Skill',
  ].join('\n');
  const lowerSkill = [
    '---',
    'name: zz-lower-case',
    'description: A lowercase skill.md fixture.',
    '---',
    '',
    '# Lowercase Skill',
  ].join('\n');

  const directoryAnswers = {
    '.': {
      path: '',
      truncated: false,
      entries: [
        { name: '.agents', type: 'directory' },
        { name: '.gitignore', type: 'file' },
        { name: 'dangling-link', type: 'other' },
        { name: 'README.md', type: 'file' },
        { name: 'SKILL.md', type: 'file' },
        { name: 'nested', type: 'directory' },
      ],
    },
    '.agents': {
      path: '.agents',
      truncated: false,
      entries: [{ name: 'skills', type: 'directory' }],
    },
    '.agents/skills': {
      path: '.agents/skills',
      truncated: false,
      entries: [
        { name: 'ca-author-echo', type: 'directory' },
        { name: 'ca-author-lower', type: 'directory' },
        { name: 'ca-author-transfer', type: 'directory' },
      ],
    },
    '.agents/skills/ca-author-echo': {
      path: '.agents/skills/ca-author-echo',
      truncated: false,
      entries: [
        { name: 'SKILL.md', type: 'file' },
        { name: 'resources', type: 'directory' },
        { name: 'scripts', type: 'directory' },
      ],
    },
    '.agents/skills/ca-author-echo/resources': {
      path: '.agents/skills/ca-author-echo/resources',
      truncated: false,
      entries: [{ name: 'README.md', type: 'file' }],
    },
    '.agents/skills/ca-author-echo/scripts': {
      path: '.agents/skills/ca-author-echo/scripts',
      truncated: false,
      entries: [{ name: 'procedure.py', type: 'file' }],
    },
    '.agents/skills/ca-author-lower': {
      path: '.agents/skills/ca-author-lower',
      truncated: false,
      entries: [{ name: 'skill.md', type: 'file' }],
    },
    '.agents/skills/ca-author-transfer': {
      path: '.agents/skills/ca-author-transfer',
      truncated: false,
      entries: [
        { name: 'SKILL.md', type: 'file' },
        { name: 'resources', type: 'directory' },
      ],
    },
    '.agents/skills/ca-author-transfer/resources': {
      path: '.agents/skills/ca-author-transfer/resources',
      truncated: false,
      entries: [{ name: 'manifest.json', type: 'file' }],
    },
    nested: {
      path: 'nested',
      truncated: false,
      entries: [{ name: 'asset.txt', type: 'file' }],
    },
  };

  const sourceByPath = new Map([
    [echoSkillPath, echoSkill],
    [transferSkillPath, transferSkill],
    [lowerSkillPath, lowerSkill],
    [echoProcedurePath, 'line one\nline two\nline three'],
    [echoResourcePath, '# Echo resources\nA related text asset.'],
    [transferResourcePath, '{\n  "mode": "chunked"\n}'],
    ['SKILL.md', '---\nname: root-skill\n---\n# Root Skill'],
    ['README.md', '# Workspace readme'],
    ['.gitignore', '.agents/skills/ca-author-transfer/'],
    ['nested/asset.txt', 'root asset'],
  ]);

  const remote = {
    workspaceFiles: {
      list: async (sessionId, path, signal) => {
        listCalls.push({ sessionId, path, signal });
        const relativePath = path === '/workspace' ? '.' : path.startsWith('/workspace/') ? path.slice('/workspace/'.length) : path;
        if (failRootList && (relativePath === '.' || relativePath === '/workspace')) return { ok: false, error: listError };
        if (failDirectory === relativePath) return { ok: false, error: listError };
        const listing = directoryAnswers[relativePath];
        if (listing === undefined) return { ok: false, error: missingError };
        return { ok: true, value: { ...listing, truncated: listing.truncated || truncatedDirectory === path } };
      },
      read: async (sessionId, path, range, signal) => {
        readCalls.push({ sessionId, path, range, signal });
        if (path.endsWith('/missing.py')) return { ok: false, error: missingError };
        if (path.endsWith('/procedure.py') && range.offset === 1) {
          return { ok: true, value: { offset: 1, version: 'fixture-v1', text: 'line one\nline two', lines: 2, eof: false } };
        }
        if (path.endsWith('/procedure.py') && range.offset === 3) {
          return { ok: true, value: { offset: 3, version: 'fixture-v1', text: 'line three', lines: 1, eof: true } };
        }
        if (path.endsWith('/changing.py') && range.offset === 1) {
          return { ok: true, value: { offset: 1, version: 'version-1', text: 'before change', lines: 1, eof: false } };
        }
        if (path.endsWith('/changing.py') && range.offset === 2) {
          return { ok: true, value: { offset: 2, version: 'version-2', text: 'after change', lines: 1, eof: true } };
        }
        if (path.endsWith('/no-progress.py')) {
          return { ok: true, value: { offset: range.offset, version: 'fixture-v1', text: '', lines: 0, eof: false } };
        }
        const relativePath = path.startsWith('/workspace/') ? path.slice('/workspace/'.length) : path;
        const text = sourceByPath.get(relativePath);
        if (text === undefined) return { ok: false, error: missingError };
        return {
          ok: true,
          value: {
            offset: range.offset,
            version: 'fixture-v1',
            text,
            lines: text.split('\n').length,
            eof: true,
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
  assert.equal(sidebar.config.label, 'SKILL Studio');
  const props = main.config.inject();
  assert.equal(props.hooks.authorSession, sessionSource);
  const blankPanel = main.render({
    useAuthorSession: (select) => select(props.hooks.authorSession.getSnapshot()),
    useSessions: (select) => select({ byId: {} }),
  });
  assert.equal(blankPanel.children[0].children[0], 'SKILL Studio');
  assert.match(blankPanel.children.at(-1).children[0], /Open a DSH workspace session/);

  const signal = new AbortController().signal;
  const discovered = await props.discoverSkills('selected-session', signal);
  assert.equal(JSON.stringify(discovered.skills.map((skill) => skill.path)), JSON.stringify([
    echoSkillPath,
    transferSkillPath,
    'SKILL.md',
    lowerSkillPath,
  ]));
  assert.equal(discovered.skills[0].name, 'ca-author-echo');
  assert.equal(discovered.skills[0].description, 'A small Python Skill sample for testing Workspace browsing.');
  assert.equal(discovered.skills[1].name, 'ca-author-transfer');
  assert.equal(discovered.skills[1].description, 'A second Skill ignored by .gitignore to test discovery.');
  assert.equal(discovered.skills[2].name, 'root-skill');
  assert.equal(discovered.skills[3].name, 'zz-lower-case');
  assert.equal(discovered.skills[3].description, 'A lowercase skill.md fixture.');
  assert.equal(discovered.truncated, false);
  assert.equal(discovered.incomplete, false);
  assert.ok(listCalls.some((call) => call.path === '.agents'));
  assert.ok(listCalls.every((call) => call.sessionId === 'selected-session'));
  assert.ok(listCalls.every((call) => call.signal === signal));

  const rootListing = await props.listWorkspaceDirectory('selected-session', '/workspace', '/workspace', signal);
  assert.equal(rootListing.path, '/workspace');
  assert.deepEqual(rootListing.entries.map((entry) => [entry.path, entry.meta.kind, entry.meta.hidden]), [
    ['/workspace/.agents', 'directory', true],
    ['/workspace/.gitignore', 'file', true],
    ['/workspace/dangling-link', 'other', false],
    ['/workspace/README.md', 'file', false],
    ['/workspace/SKILL.md', 'file', false],
    ['/workspace/nested', 'directory', false],
  ]);
  const workspaceRead = await props.readWorkspaceFile('selected-session', '/workspace', '/workspace/README.md', signal);
  assert.equal(workspaceRead, '# Workspace readme');
  assert.ok(listCalls.some((call) => call.path === '/workspace' && call.sessionId === 'selected-session'));
  assert.ok(readCalls.some((call) => call.path === '/workspace/README.md' && call.sessionId === 'selected-session'));
  await assert.rejects(props.readWorkspaceFile('selected-session', '/workspace', '/outside/secret.txt', signal), /outside the current Session root/);

  const echo = discovered.skills[0];
  const echoFiles = await props.listSkillFiles('selected-session', echo, signal);
  assert.equal(JSON.stringify(echoFiles.files.map((file) => file.path)), JSON.stringify([
    echoSkillPath,
    echoResourcePath,
    echoProcedurePath,
  ]));
  assert.equal(echoFiles.truncated, false);
  assert.equal(echoFiles.incomplete, false);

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

  const lower = discovered.skills[3];
  const lowerFiles = await props.listSkillFiles('selected-session', lower, signal);
  assert.equal(lowerFiles.files[0].path, lowerSkillPath);
  assert.equal(await props.readSkillFile('selected-session', lower, lowerSkillPath, signal), lowerSkill);

  const rootSkill = discovered.skills[2];
  const rootFiles = await props.listSkillFiles('selected-session', rootSkill, signal);
  assert.ok(rootFiles.files.some((file) => file.path === 'README.md'));
  assert.ok(rootFiles.files.some((file) => file.path === echoSkillPath));
  assert.ok(rootFiles.files.some((file) => file.path === transferResourcePath));
  assert.ok(rootFiles.files.some((file) => file.path === 'nested/asset.txt'));
  assert.equal(rootFiles.files[0].path, 'SKILL.md');

  await assert.rejects(
    props.readSkillFile('selected-session', echo, '.agents/skills/ca-author-echo/../outside.py', signal),
    /workspace-relative|escapes the workspace/,
  );
  await assert.rejects(
    props.readSkillFile('selected-session', echo, '~/.ssh/id_rsa', signal),
    /workspace-relative/,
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
  await assert.rejects(
    props.readSkillFile('selected-session', echo, '.agents/skills/ca-author-echo/changing.py', signal),
    /File changed while reading/,
  );

  truncatedDirectory = 'nested';
  const bounded = await props.discoverSkills('selected-session', signal);
  assert.equal(bounded.truncated, true);
  assert.equal(bounded.incomplete, false);
  truncatedDirectory = undefined;

  failDirectory = '.agents/skills/ca-author-echo/resources';
  const partial = await props.discoverSkills('selected-session', signal);
  assert.equal(partial.incomplete, true);
  assert.ok(partial.skills.some((skill) => skill.path === echoSkillPath));
  failDirectory = undefined;

  failRootList = true;
  await assert.rejects(
    props.discoverSkills('selected-session', signal),
    (error) => error === listError,
  );
});

test('the CA Agent preset exposes the bundled authoring Skill through DSH native tools', async () => {
  const [patch, skill, hostManifest, packer] = await Promise.all([
    readFile(new URL('./bundle/cordis.patch.yml', import.meta.url), 'utf8'),
    readFile(new URL('./host/skills/ca-skill-author/SKILL.md', import.meta.url), 'utf8'),
    readFile(new URL('./host/package.json', import.meta.url), 'utf8'),
    readFile(new URL('../pages/pack.mjs', import.meta.url), 'utf8'),
  ]);
  assert.match(patch, /id: preset-ca/);
  assert.match(patch, /name: '@deepseek-ai\/dsh-agent-preset'/);
  assert.match(patch, /id: ca\n\s+name: CA 模式/);
  assert.match(patch, /@deepseek-ai\/dsh-tool-fs/);
  assert.match(patch, /@deepseek-ai\/dsh-tool-skill/);
  assert.match(patch, /@odango-chan\/dsh-skill-studio-host\/package\.json/);
  assert.match(skill, /Two execution modes/);
  assert.match(skill, /Deterministic mode/);
  assert.match(skill, /Dynamic mode/);
  assert.match(skill, /DSH-native file operations/);
  assert.deepEqual(JSON.parse(hostManifest).files, ['index.js', 'skills/**']);
  assert.match(packer, /manifest\.files = \['lib\/index\.js', 'skills\/\*\*'\]/);
  assert.match(packer, /join\(sourcePackage, 'skills'\)/);
  const clientSource = await readFile(new URL('./client/client.js', import.meta.url), 'utf8');
  assert.match(clientSource, /renderFactorySlot\('sidebar\.files\.tree'/);
  assert.match(clientSource, /data-workspace-explorer/);
  assert.match(patch, /applyPatch: false/);
});
