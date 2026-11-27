import { test } from 'node:test';
import assert from 'node:assert/strict';
import { snapshot, listSnapshots, readSnapshot } from '../server/history.js';
import { tempDir } from './helpers.js';

const FILE = '/projects/paper/intro.md';

test('each distinct version is kept and can be read back exactly, newest first', (t) => {
  const dir = tempDir(t);
  const versions = ['first draft\r\nwith CRLF\r\n', 'second: café → naïve\n', 'third\n'];
  const ids = versions.map((text) => snapshot(dir, FILE, text));

  const listed = listSnapshots(dir, FILE);
  assert.deepEqual(listed.map((s) => s.id), [...ids].reverse());
  versions.forEach((text, i) => assert.equal(readSnapshot(dir, FILE, ids[i]), text));
  // bytes is the UTF-8 size: 'third\n' is 6 bytes, the accented version is longer than its length.
  assert.equal(listed[0].bytes, 6);
  assert.equal(listed[1].bytes, Buffer.byteLength(versions[1]));
  assert.ok(!Number.isNaN(Date.parse(listed[0].time)), `time must be a date: ${listed[0].time}`);
});

test('saving unchanged text adds no snapshot; returning to older text does', (t) => {
  // Dedupe is against the newest snapshot only: A, B, A are three versions.
  const dir = tempDir(t);
  assert.notEqual(snapshot(dir, FILE, 'A\n'), null);
  assert.equal(snapshot(dir, FILE, 'A\n'), null);
  assert.notEqual(snapshot(dir, FILE, 'B\n'), null);
  assert.notEqual(snapshot(dir, FILE, 'A\n'), null);
  assert.equal(listSnapshots(dir, FILE).length, 3);
});

test('snapshots taken in the same millisecond keep their order', (t) => {
  // A burst of saves must not collide on a timestamp or be listed out of order.
  const dir = tempDir(t);
  const texts = Array.from({ length: 20 }, (_, i) => `version ${i}\n`);
  const ids = texts.map((text) => snapshot(dir, FILE, text));
  assert.equal(new Set(ids).size, 20);
  assert.deepEqual(listSnapshots(dir, FILE).map((s) => s.id), [...ids].reverse());
  assert.equal(readSnapshot(dir, FILE, ids[7]), 'version 7\n');
});

test('documents with the same file name in different folders have separate histories', (t) => {
  const dir = tempDir(t);
  snapshot(dir, '/a/notes.md', 'from a\n');
  snapshot(dir, '/b/notes.md', 'from b\n');
  assert.equal(listSnapshots(dir, '/a/notes.md').length, 1);
  assert.equal(readSnapshot(dir, '/b/notes.md', listSnapshots(dir, '/b/notes.md')[0].id), 'from b\n');
  assert.deepEqual(listSnapshots(dir, '/c/notes.md'), []);
});

test('readSnapshot refuses ids that are not snapshot ids', (t) => {
  // The id arrives from the browser; a path must never be read through it.
  const dir = tempDir(t);
  snapshot(dir, FILE, 'x\n');
  assert.throws(() => readSnapshot(dir, FILE, '../../etc/passwd'), /invalid snapshot id/);
  assert.throws(() => readSnapshot(dir, FILE, 'source-path.txt'), /invalid snapshot id/);
  assert.throws(() => readSnapshot(dir, FILE, null), /invalid snapshot id/);
  assert.throws(() => readSnapshot(dir, FILE, '2001-01-01T00-00-00-000Z'), /no snapshot 2001-01-01T00-00-00-000Z/);
});
