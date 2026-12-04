import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import {
  normalizeRelativePath,
  normalizeWorkspaceRoot,
  relativeDirectoryOf,
  relativeFromWorkspaceAbsolute,
  resolveDocumentLink,
  toWorkspaceAbsolutePath,
  WorkspacePathError,
} from '../src/shared/paths.ts';

test('normalizes roots and refuses escaping relative paths', () => {
  assert.equal(normalizeWorkspaceRoot('C:\\Work\\Skill\\'), 'C:/Work/Skill');
  assert.equal(normalizeWorkspaceRoot('/work/skill/'), '/work/skill');
  assert.equal(normalizeWorkspaceRoot('/'), '/');
  assert.equal(normalizeRelativePath('skills/a/SKILL.md'), 'skills/a/SKILL.md');
  for (const bad of ['', '/abs/path', 'C:/x', '../up.md', 'a/../../x.md', 'a\\b.md', 'a//b.md', './x.md', 'bad\u0000name']) {
    assert.throws(() => normalizeRelativePath(bad), WorkspacePathError, bad);
  }
});

test('keeps absolute conversion inside the Session root', () => {
  const root = 'C:\\Work\\Skill';
  assert.equal(toWorkspaceAbsolutePath(root, 'a/b.md'), 'C:/Work/Skill/a/b.md');
  assert.equal(relativeFromWorkspaceAbsolute(root, 'C:/Work/Skill/a/b.md'), 'a/b.md');
  assert.equal(relativeFromWorkspaceAbsolute(root, 'c:/work/skill/a/b.md'), 'a/b.md');
  assert.equal(relativeFromWorkspaceAbsolute(root, 'C:/Other/a/b.md'), null);
  assert.equal(relativeFromWorkspaceAbsolute(root, 'C:/Work/Skill2/a'), null);
  assert.equal(relativeDirectoryOf('a/b/c.md'), 'a/b');
  assert.equal(relativeDirectoryOf('SKILL.md'), '');
});

test('resolves relative references from the document directory', () => {
  const resolved = resolveDocumentLink(
    '.agents/skills/echo/SKILL.md',
    '../transfer/references/manifest.json',
  );
  assert.deepEqual(resolved, {
    kind: 'internal',
    relativePath: '.agents/skills/transfer/references/manifest.json',
    suffix: '',
  });
});

test('keeps a fragment and query on an internal reference', () => {
  const resolved = resolveDocumentLink('skills/echo/SKILL.md', 'references/profile.md#overview');
  assert.equal(resolved.kind, 'internal');
  if (resolved.kind === 'internal') {
    assert.equal(resolved.relativePath, 'skills/echo/references/profile.md');
    assert.equal(resolved.suffix, '#overview');
  }
});

test('refuses references that climb above the Workspace root', () => {
  assert.deepEqual(resolveDocumentLink('skills/echo/SKILL.md', '../../../../outside.md'), {
    kind: 'refused',
    refusal: 'outside',
    href: '../../../../outside.md',
  });
  assert.equal(resolveDocumentLink('SKILL.md', '../outside.md').kind, 'refused');
  assert.equal(resolveDocumentLink('a/SKILL.md', '%2e%2e/%2e%2e/outside.md').kind, 'refused');
});

test('classifies external, unsafe, same-document and malformed links', () => {
  assert.deepEqual(resolveDocumentLink('a/SKILL.md', 'https://example.com/x'), {
    kind: 'external',
    url: 'https://example.com/x',
  });
  assert.equal(resolveDocumentLink('a/SKILL.md', 'mailto:user@example.com').kind, 'external');
  assert.equal(resolveDocumentLink('a/SKILL.md', 'javascript:alert(1)').kind, 'refused');
  assert.equal(resolveDocumentLink('a/SKILL.md', 'data:text/html,<script>').kind, 'refused');
  assert.equal(resolveDocumentLink('a/SKILL.md', '#section').kind, 'same-document');
  assert.equal(resolveDocumentLink('a/SKILL.md', '').kind, 'same-document');
  assert.equal(resolveDocumentLink('a/SKILL.md', '//example.com/x').kind, 'refused');
  assert.equal(resolveDocumentLink('a/SKILL.md', 'bad\\path.md').kind, 'refused');
});
