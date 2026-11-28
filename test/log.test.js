import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createLogger } from '../server/log.js';
import { tempDir } from './helpers.js';

const lines = (file) => fs.readFileSync(file, 'utf8').trim().split('\n').map((line) => JSON.parse(line));

test('each event is one JSON line with time, level, event and its fields', (t) => {
  const log = createLogger({ home: path.join(tempDir(t), 'made-on-demand') });
  log.info('save', { path: '/a b.md', bytes: 12 });
  log.error('request-failed', { status: 500 });
  const [first, second] = lines(log.file);
  assert.deepEqual([first.level, first.event, first.path, first.bytes], ['info', 'save', '/a b.md', 12]);
  assert.deepEqual([second.level, second.event, second.status], ['error', 'request-failed', 500]);
  assert.ok(Math.abs(Date.parse(first.t) - Date.now()) < 5000, first.t);
});

test('debug lines are written only when asked for', (t) => {
  const home = tempDir(t);
  const quiet = createLogger({ home });
  quiet.debug('request', { url: '/api/stat' });
  quiet.info('start');
  assert.deepEqual(lines(quiet.file).map((l) => l.event), ['start']);
  const verbose = createLogger({ home, debug: true });
  verbose.debug('request', { url: '/api/stat' });
  assert.deepEqual(lines(verbose.file).map((l) => [l.level, l.event]), [['info', 'start'], ['debug', 'request']]);
});

test('an oversized log is set aside when a logger is created, keeping one previous file', (t) => {
  // Without this the log of a long-lived setup would grow for ever.
  const home = tempDir(t);
  const file = path.join(home, 'server.log');
  fs.writeFileSync(file, '{"event":"old"}\n');
  fs.truncateSync(file, 5 * 1024 * 1024 + 1); // sparse
  const log = createLogger({ home });
  log.info('fresh');
  assert.deepEqual(lines(log.file).map((l) => l.event), ['fresh']);
  assert.ok(fs.readFileSync(file + '.1', 'utf8').startsWith('{"event":"old"}'));

  fs.writeFileSync(file, '{"event":"small"}\n');
  createLogger({ home }).info('appended');
  assert.deepEqual(lines(file).map((l) => l.event), ['small', 'appended']);
});
