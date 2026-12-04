import assert from 'node:assert/strict';
import test from 'node:test';
import {
  SourceRequestSequence,
  sourceRequestKey,
  sourceStateMatchesRequest,
} from '../src/client/source-request.ts';

test('Source request identity includes Session, address, navigation and reload generation', () => {
  const base = { sessionId: 'session-a', contentId: 'dsh-resource://file/session/session-a/SKILL.md', revision: 1, reloadToken: 0 };
  const key = sourceRequestKey(base);
  assert.notEqual(sourceRequestKey({ ...base, sessionId: 'session-b' }), key);
  assert.notEqual(sourceRequestKey({ ...base, contentId: 'dsh-resource://file/session/session-a/README.md' }), key);
  assert.notEqual(sourceRequestKey({ ...base, revision: 2 }), key);
  assert.notEqual(sourceRequestKey({ ...base, reloadToken: 1 }), key);
});

test('a late response from an older Source request cannot become current', () => {
  const sequence = new SourceRequestSequence();
  const first = sequence.begin();
  assert.equal(sequence.isCurrent(first), true);

  const second = sequence.begin();
  assert.equal(sequence.isCurrent(first), false);
  assert.equal(sequence.isCurrent(second), true);

  sequence.invalidate(first);
  assert.equal(sequence.isCurrent(second), true);
  sequence.invalidate(second);
  assert.equal(sequence.isCurrent(second), false);
});

test('a ready document is visible only for the exact current request key', () => {
  assert.equal(sourceStateMatchesRequest('session-a|skill', 'session-a|skill'), true);
  assert.equal(sourceStateMatchesRequest('session-a|skill', 'session-b|skill'), false);
});
