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
  const slots = [];
  client.apply({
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
  assert.equal(main.render().children[0].children[0], 'CA Author');
});
