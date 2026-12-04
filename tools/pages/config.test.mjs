import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';

const read = path => readFileSync(new URL('../../' + path, import.meta.url), 'utf8');
test('official Bundle includes Host, Client, authoring Skill and preset', () => {
  const pkg = JSON.parse(read('packages/skill-studio/package.json'));
  assert.equal(pkg.exports['.'], './lib/host.js');
  assert.equal(pkg.exports['./client'], './lib/client.js');
  assert.ok(pkg.files.includes('skills'));
  const patch = read('packages/skill-studio/cordis.patch.yml');
  assert.equal((patch.match(/id: skill-studio\n/g) ?? []).length, 1);
  assert.equal((patch.match(/id: preset-ca\n/g) ?? []).length, 1);
  assert.ok(patch.includes('@odango-chan/dsh-skill-studio/package.json'));
  assert.ok(existsSync(new URL('../../packages/skill-studio/skills/ca-skill-author/SKILL.md', import.meta.url)));
  assert.equal(existsSync(new URL('../../poc', import.meta.url)), false);
});
test('Pages uses one built Bundle and migrated sample Workspace', () => {
  assert.ok(existsSync(new URL('../../examples/workspace/.agents/skills/ca-author-echo/SKILL.md', import.meta.url)));
  assert.ok(existsSync(new URL('../../packages/skill-studio/lib/host.js', import.meta.url)));
  assert.ok(existsSync(new URL('../../packages/skill-studio/lib/client.js', import.meta.url)));
  assert.equal(read('tools/pages/pack.mjs').includes('poc/'), false);
});
