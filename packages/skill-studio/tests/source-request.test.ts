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

test('a slow response for file A cannot overwrite a later selection of file B', async () => {
  const sequence = new SourceRequestSequence();
  let resolveA: (value: string) => void = () => {};
  let resolveB: (value: string) => void = () => {};
  const responseA = new Promise<string>((resolve) => { resolveA = resolve; });
  const responseB = new Promise<string>((resolve) => { resolveB = resolve; });
  let visibleDocument = 'empty';

  const requestA = sequence.begin();
  const pendingA = responseA.then((value) => {
    if (sequence.isCurrent(requestA)) visibleDocument = value;
  });
  const requestB = sequence.begin();
  const pendingB = responseB.then((value) => {
    if (sequence.isCurrent(requestB)) visibleDocument = value;
  });

  resolveB('file B');
  await pendingB;
  resolveA('file A');
  await pendingA;

  assert.equal(visibleDocument, 'file B');
  sequence.invalidate(requestB);
  assert.equal(sequence.isCurrent(requestB), false);
});

test('a ready document is visible only for the exact current request key', () => {
  assert.equal(sourceStateMatchesRequest('session-a|skill', 'session-a|skill'), true);
  assert.equal(sourceStateMatchesRequest('session-a|skill', 'session-b|skill'), false);
});
