import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  decodeText, encodeText, readDocument, writeDocument, assertUnchanged, mtimeOf, MAX_BYTES,
} from '../server/files.js';
import { ConflictError, InvalidInput } from '../server/errors.js';
import { tempDir } from './helpers.js';

test('line endings and BOM survive a decode/encode round trip', () => {
  // Saving must not rewrite every line ending of a Windows file.
  const windows = '﻿line one\r\nline two\r\n';
  const decoded = decodeText(windows);
  assert.deepEqual(decoded, { content: 'line one\nline two\n', eol: '\r\n', bom: true, mixedEol: false });
  assert.equal(encodeText(decoded.content, decoded.eol, decoded.bom), windows);

  const unix = 'a\nb\n';
  assert.deepEqual(decodeText(unix), { content: unix, eol: '\n', bom: false, mixedEol: false });
  assert.equal(encodeText(unix, '\n', false), unix);
});

test('mixed line endings are reported, since they cannot be preserved', () => {
  const decoded = decodeText('a\r\nb\nc\r\n');
  assert.equal(decoded.mixedEol, true);
  assert.equal(decoded.eol, '\n');
  assert.equal(decoded.content, 'a\nb\nc\n');
});

test('lone carriage returns count as line endings that will be converted', () => {
  // The editor treats a lone CR as a line break and writes LF; without the
  // warning a save would silently rewrite every one of them.
  assert.deepEqual(decodeText('a\rb\nc\n'), { content: 'a\nb\nc\n', eol: '\n', bom: false, mixedEol: true });
  assert.deepEqual(decodeText('a\rb\r'), { content: 'a\nb\n', eol: '\n', bom: false, mixedEol: true });
  assert.equal(decodeText('a\r\nb\rc\r\n').mixedEol, true);
  assert.equal(decodeText('no line break').mixedEol, false);
});

test('readDocument returns editor text plus disk facts', (t) => {
  const file = path.join(tempDir(t), 'doc.md');
  fs.writeFileSync(file, 'café\r\nsecond\r\n');
  const doc = readDocument(file);
  assert.equal(doc.content, 'café\nsecond\n');
  assert.equal(doc.eol, '\r\n');
  assert.equal(doc.diskText, 'café\r\nsecond\r\n');
  assert.equal(doc.isNew, false);
  assert.equal(doc.mtimeMs, fs.statSync(file).mtimeMs);
});

test('a path that does not exist yet is a new empty document', (t) => {
  const dir = tempDir(t);
  const doc = readDocument(path.join(dir, 'new.tex'));
  assert.deepEqual([doc.content, doc.isNew, doc.mtimeMs], ['', true, null]);
});

test('readDocument refuses what it cannot edit safely, saying why', (t) => {
  // Opening these and saving would corrupt them.
  const dir = tempDir(t);
  const binary = path.join(dir, 'image.png');
  fs.writeFileSync(binary, Buffer.from([0x89, 0x50, 0x00, 0x47]));
  const latin1 = path.join(dir, 'latin1.txt');
  fs.writeFileSync(latin1, Buffer.from([0x63, 0x61, 0x66, 0xe9])); // "café" in Latin-1

  assert.throws(() => readDocument(binary), /binary file \(contains NUL bytes\)/);
  assert.throws(() => readDocument(latin1), /not valid UTF-8 text/);
  assert.throws(() => readDocument(dir), /not a regular file/);
  assert.throws(() => readDocument('relative/doc.md'), /path must be absolute/);
  assert.throws(() => readDocument(path.join(dir, 'missing-folder', 'doc.md')), /folder does not exist/);
  const huge = path.join(dir, 'huge.md');
  fs.writeFileSync(huge, 'x');
  fs.truncateSync(huge, MAX_BYTES + 1); // sparse: no real data is written
  assert.throws(() => readDocument(huge), /file too large \(20971521 bytes, limit 20971520\)/);
  // All of these are refusals of the input, not failures of the server.
  assert.throws(() => readDocument(binary), InvalidInput);
});

test('assertUnchanged detects edits, deletion and creation behind the editor\'s back', (t) => {
  // Without this check a save would silently overwrite an agent's changes.
  const file = path.join(tempDir(t), 'doc.md');
  assert.doesNotThrow(() => assertUnchanged(file, null)); // new file, still absent

  fs.writeFileSync(file, 'v1\n');
  const loaded = mtimeOf(file);
  assert.doesNotThrow(() => assertUnchanged(file, loaded));
  assert.throws(() => assertUnchanged(file, null), /was created on disk/);

  const later = new Date(loaded + 5000);
  fs.utimesSync(file, later, later);
  assert.throws(() => assertUnchanged(file, loaded), (error) => {
    assert.ok(error instanceof ConflictError);
    assert.match(error.message, /changed on disk since it was loaded/);
    return true;
  });

  fs.rmSync(file);
  assert.throws(() => assertUnchanged(file, loaded), /was deleted on disk/);
});

test('writeDocument writes the exact text and reports the new modification time', (t) => {
  const file = path.join(tempDir(t), 'doc.md');
  const mtimeMs = writeDocument(file, 'x\r\ny → z\r\n');
  assert.equal(fs.readFileSync(file, 'utf8'), 'x\r\ny → z\r\n');
  assert.equal(mtimeMs, mtimeOf(file));
  assert.throws(() => writeDocument('relative.md', 'x'), /path must be absolute/);
});
