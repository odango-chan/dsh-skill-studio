import assert from 'node:assert/strict';
import test from 'node:test';
import {
  fileNameOf,
  parseSessionFileAddress,
  sessionFileAddress,
} from '../src/client/file-address.ts';

test('builds a Session file address with component encoding', () => {
  assert.equal(
    sessionFileAddress('session-1', 'poc/pages/sample/README.md'),
    'dsh-resource://file/session/session-1/poc/pages/sample/README.md',
  );
  assert.equal(
    sessionFileAddress('session-1', 'dir with space/na#me?.md'),
    'dsh-resource://file/session/session-1/dir%20with%20space/na%23me%3F.md',
  );
  assert.equal(
    sessionFileAddress('session 1', 'a/b.md'),
    'dsh-resource://file/session/session%201/a/b.md',
  );
});

test('keeps a Windows drive letter literal in an absolute address', () => {
  assert.equal(
    sessionFileAddress('s', 'C:/work/notes.md'),
    'dsh-resource://file/session/s/C:/work/notes.md',
  );
});

test('reads a Session address back', () => {
  assert.deepEqual(
    parseSessionFileAddress('dsh-resource://file/session/session-1/a%20b/c.md'),
    { sessionId: 'session-1', path: 'a b/c.md' },
  );
  assert.deepEqual(
    parseSessionFileAddress('dsh-resource://file/session/session-1/C:/work/c.md'),
    { sessionId: 'session-1', path: 'C:/work/c.md' },
  );
});

test('refuses anything that is not a Session file address', () => {
  assert.equal(parseSessionFileAddress('sidebar://guide'), undefined);
  assert.equal(parseSessionFileAddress('dsh-resource://file/absolute/home/a.md'), undefined);
  assert.equal(parseSessionFileAddress('dsh-resource://file/session/'), undefined);
  assert.equal(parseSessionFileAddress('dsh-resource://file/session/session-1'), undefined);
  assert.equal(parseSessionFileAddress('dsh-resource://file/session/s%ZZ/x.md'), undefined);
});

test('derives the chip title from the address basename', () => {
  assert.equal(
    fileNameOf('dsh-resource://file/session/s1/a/b/SKILL.md'),
    'SKILL.md',
  );
  assert.equal(
    fileNameOf('dsh-resource://file/session/s1/a/with%20space.md'),
    'with space.md',
  );
  assert.equal(fileNameOf('dsh-resource://file/session/s1/a/'), 'a/');
});
