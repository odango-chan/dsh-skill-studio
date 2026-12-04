import assert from 'node:assert/strict';
import test from 'node:test';
import { splitFrontmatter, summarize } from '../src/shared/frontmatter.ts';

test('reads the leading name and description scalars', () => {
  const text = '---\nname: ca-author-echo\ndescription: A small Skill sample.\n---\n\n# Heading\n';
  const result = splitFrontmatter(text);
  assert.deepEqual(result.metadata, {
    name: 'ca-author-echo',
    description: 'A small Skill sample.',
  });
  assert.equal(result.body, '# Heading\n');
});

test('unquotes scalar values and ignores nested or unrelated keys', () => {
  const text = '---\nname: "quoted name"\ndescription: \'single\'\nversion: 1\n---\nbody';
  assert.deepEqual(splitFrontmatter(text).metadata, {
    name: 'quoted name',
    description: 'single',
  });
});

test('leaves a document without frontmatter untouched', () => {
  const text = '# Title\n\n---\nname: late\n---\n';
  const result = splitFrontmatter(text);
  assert.deepEqual(result.metadata, {});
  assert.equal(result.body, text);
});

test('treats an unterminated block as ordinary Markdown', () => {
  const text = '---\nname: x\n\n# No closing rule';
  const result = splitFrontmatter(text);
  assert.deepEqual(result.metadata, {});
  assert.equal(result.body, text);
});

test('collapses summaries to one bounded line', () => {
  assert.equal(summarize('one\n  two\tthree', 40), 'one two three');
  assert.equal(summarize('abcdefghij', 5), 'abcd…');
});
