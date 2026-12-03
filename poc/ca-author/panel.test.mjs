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
  const reads = [];
  let readResult = { ok: true, value: { text: 'sample', lines: 1, eof: true } };
  client.apply({
    uiSession: { adapter: { current: sessionSource } },
    remote: { workspaceFiles: { read: (...args) => { reads.push(args); return readResult; } } },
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
  assert.equal(await props.readSkill('selected-session', signal), 'sample');
  assert.equal(reads.length, 1);
  assert.equal(reads[0][0], 'selected-session');
  assert.equal(reads[0][1], '.agents/skills/ca-author-echo/SKILL.md');
  assert.equal(reads[0][2].offset, 1);
  assert.equal(reads[0][3], signal);

  const remoteFailure = Object.assign(new Error('SKILL.md is missing'), {
    code: 'workspace-file/not-found',
  });
  readResult = { ok: false, error: remoteFailure };
  await assert.rejects(
    props.readSkill('selected-session', signal),
    error => error === remoteFailure,
  );
});
