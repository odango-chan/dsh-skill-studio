import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import {
  extractLinkTargets,
  inlineText,
  linkDefinitions,
  parseInline,
  parseMarkdown,
  stripFrontmatter,
} from '../src/shared/markdown.ts';

test('splits Skill frontmatter and keeps the Markdown body', () => {
  const document = stripFrontmatter('---\nname: echo\ndescription: A demo\n---\n\n# Title\n\nBody\n');
  assert.equal(document.hasFrontmatter, true);
  assert.equal(document.frontmatter.name, 'echo');
  assert.equal(document.frontmatter.description, 'A demo');
  assert.equal(document.body.trim(), '# Title\n\nBody');
});

test('parses headings, paragraphs, lists and fenced code without raw HTML', () => {
  const blocks = parseMarkdown([
    '# Title',
    '',
    'Paragraph with **bold** and `code`.',
    '',
    '- one',
    '- two',
    '',
    '1. first',
    '2. second',
    '',
    '```python',
    'print("<script>")',
    '```',
    '',
    '<script>alert(1)</script>',
  ].join('\n'));
  assert.deepEqual(blocks.map((block) => block.type), [
    'heading', 'paragraph', 'list', 'list', 'code', 'paragraph',
  ]);
  const code = blocks[4];
  assert.equal(code?.type, 'code');
  if (code?.type === 'code') {
    assert.equal(code.lang, 'python');
    assert.match(code.code, /<script>/);
  }
  const html = blocks[5];
  assert.equal(html?.type, 'paragraph');
  assert.equal(html?.type === 'paragraph' ? html.text : '', '<script>alert(1)</script>');
});

test('renders inline emphasis and resolves reference-style links', () => {
  const definitions = linkDefinitions('[docs]: references/profile.md\n\nSee [docs] and [label][docs].');
  assert.equal(definitions.get('docs'), 'references/profile.md');
  const nodes = parseInline('A [link][docs] and `x` and **strong**', definitions);
  assert.equal(inlineText(nodes), 'A link and x and strong');
});

test('extracts document link targets outside fenced code', () => {
  const targets = extractLinkTargets([
    '# T',
    '[profile](references/profile.md)',
    '`[inline](nope.md)`',
    '```',
    '[ignored](ignored.md)',
    '```',
  ].join('\n'));
  assert.deepEqual(targets, ['references/profile.md']);
});
