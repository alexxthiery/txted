import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createApp, startServer, readServerFile } from '../server/server.js';
import { createLogger } from '../server/log.js';
import { configFile, defaultConfig } from '../server/config.js';
import { tempDir } from './helpers.js';

const TOKEN = 'test-token-0123456789abcdef';

// A real server on a free port, with its own state directory and document folder.
async function startTestServer(t) {
  const home = path.join(tempDir(t), 'home');
  const docs = tempDir(t);
  const log = createLogger({ home });
  const server = http.createServer(createApp({ home, token: TOKEN, log }));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;
  const cookie = `txted_${port}=${TOKEN}`;

  async function call(method, route, { query = {}, body, headers = { cookie } } = {}) {
    const url = `${base}${route}?${new URLSearchParams(query)}`;
    const response = await fetch(url, {
      method,
      headers,
      body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
      redirect: 'manual',
    });
    const text = await response.text();
    const json = response.headers.get('content-type')?.includes('json') ? JSON.parse(text) : null;
    return { status: response.status, json, text, headers: response.headers };
  }
  return { home, docs, port, base, log, call };
}

test('API calls without the cookie, or with a wrong one, are refused', async (t) => {
  // The server can write any file of the user; a page on another site must not reach it.
  const { call, docs, port } = await startTestServer(t);
  const file = path.join(docs, 'secret.md');
  fs.writeFileSync(file, 'private notes\n');

  for (const headers of [{}, { cookie: `txted_${port}=wrong-token-0123456789abcdef` }, { cookie: `other=${TOKEN}` }]) {
    const read = await call('GET', '/api/file', { query: { path: file }, headers });
    assert.equal(read.status, 403);
    assert.match(read.json.error, /not authorised/);
    assert.ok(!read.text.includes('private notes'));
    const write = await call('PUT', '/api/file', {
      query: { path: file }, headers, body: { content: 'x', eol: '\n', bom: false, baseMtimeMs: null },
    });
    assert.equal(write.status, 403);
  }
  assert.equal(fs.readFileSync(file, 'utf8'), 'private notes\n');
});

test('requests with a foreign Host header are refused (DNS rebinding)', async (t) => {
  const { port } = await startTestServer(t);
  const status = await new Promise((resolve, reject) => {
    http.get({ host: '127.0.0.1', port, path: '/api/health', headers: { Host: `evil.example:${port}` } }, (res) => {
      res.resume();
      resolve(res.statusCode);
    }).on('error', reject);
  });
  assert.equal(status, 403);
});

test('/open trades the token for a strict, script-invisible cookie and shows the editor', async (t) => {
  const { call, port } = await startTestServer(t);
  const filePath = '/some folder/paper & notes.md';

  const denied = await call('GET', '/open', { query: { path: filePath, token: 'nope' }, headers: {} });
  assert.equal(denied.status, 403);
  assert.equal(denied.headers.get('set-cookie'), null);

  const granted = await call('GET', '/open', { query: { path: filePath, token: TOKEN }, headers: {} });
  assert.equal(granted.status, 302);
  const cookie = granted.headers.get('set-cookie');
  assert.ok(cookie.startsWith(`txted_${port}=${TOKEN};`));
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /SameSite=Strict/);
  // The path must survive the redirect intact, spaces and "&" included.
  const location = new URL(granted.headers.get('location'), 'http://x');
  assert.equal(location.pathname, '/');
  assert.equal(location.searchParams.get('path'), filePath);
  assert.equal(location.searchParams.get('token'), null);
});

test('open, save and history: bytes on disk keep their line endings', async (t) => {
  const { call, docs } = await startTestServer(t);
  const file = path.join(docs, 'paper.tex');
  fs.writeFileSync(file, 'first\r\nversion\r\n');

  const opened = await call('GET', '/api/file', { query: { path: file } });
  assert.equal(opened.status, 200);
  assert.equal(opened.json.content, 'first\nversion\n');
  assert.deepEqual([opened.json.eol, opened.json.type, opened.json.isNew], ['\r\n', 'tex', false]);
  assert.equal(opened.json.diskText, undefined);

  const saved = await call('PUT', '/api/file', {
    query: { path: file },
    body: { content: 'second\nversion\n', eol: opened.json.eol, bom: opened.json.bom, baseMtimeMs: opened.json.mtimeMs },
  });
  assert.equal(saved.status, 200);
  assert.equal(fs.readFileSync(file, 'utf8'), 'second\r\nversion\r\n');
  assert.equal(saved.json.mtimeMs, fs.statSync(file).mtimeMs);

  // History holds the state found on open and the saved state, newest first.
  const history = await call('GET', '/api/history', { query: { path: file } });
  assert.equal(history.json.snapshots.length, 2);
  const read = (id) => call('GET', '/api/history/item', { query: { path: file, id } }).then((r) => r.json.content);
  assert.equal(await read(history.json.snapshots[0].id), 'second\nversion\n');
  assert.equal(await read(history.json.snapshots[1].id), 'first\nversion\n');

  const stat = await call('GET', '/api/stat', { query: { path: file } });
  assert.equal(stat.json.mtimeMs, saved.json.mtimeMs);
});

test('a save based on a stale version is refused and leaves the file alone', async (t) => {
  // An agent edited the file after the editor loaded it: the save must not overwrite that.
  const { call, docs } = await startTestServer(t);
  const file = path.join(docs, 'notes.md');
  fs.writeFileSync(file, 'loaded by the editor\n');
  const opened = await call('GET', '/api/file', { query: { path: file } });

  fs.writeFileSync(file, 'rewritten by an agent\n');
  const later = new Date(opened.json.mtimeMs + 5000);
  fs.utimesSync(file, later, later);

  const saved = await call('PUT', '/api/file', {
    query: { path: file },
    body: { content: 'my edit\n', eol: '\n', bom: false, baseMtimeMs: opened.json.mtimeMs },
  });
  assert.equal(saved.status, 409);
  assert.match(saved.json.error, /changed on disk since it was loaded/);
  assert.equal(saved.json.mtimeMs, fs.statSync(file).mtimeMs);
  assert.equal(fs.readFileSync(file, 'utf8'), 'rewritten by an agent\n');
});

test('malformed requests get a 400 that says what is expected', async (t) => {
  const { call, docs } = await startTestServer(t);
  const file = path.join(docs, 'notes.md');

  const relative = await call('GET', '/api/file', { query: { path: 'notes.md' } });
  assert.equal(relative.status, 400);
  assert.match(relative.json.error, /"path" must be an absolute file path/);

  const badShape = await call('PUT', '/api/file', { query: { path: file }, body: { content: 5 } });
  assert.equal(badShape.status, 400);
  assert.match(badShape.json.error, /save request must be \{content: string/);

  const notJson = await call('PUT', '/api/file', { query: { path: file }, body: '{oops' });
  assert.equal(notJson.status, 400);
  assert.match(notJson.json.error, /not valid JSON/);
  assert.equal(fs.existsSync(file), false);

  const unknown = await call('GET', '/api/nothing');
  assert.equal(unknown.status, 404);
});

test('unreadable documents produce an error response, not an empty editor', async (t) => {
  const { call, docs } = await startTestServer(t);
  const binary = path.join(docs, 'figure.pdf');
  fs.writeFileSync(binary, Buffer.from([0x25, 0x50, 0x00, 0x01]));
  const response = await call('GET', '/api/file', { query: { path: binary } });
  assert.equal(response.status, 500);
  assert.match(response.json.error, /binary file/);
});

test('config: defaults served, invalid update refused with its key, valid update persisted', async (t) => {
  const { call, home } = await startTestServer(t);
  const initial = await call('GET', '/api/config');
  assert.deepEqual(initial.json.config, defaultConfig());
  assert.equal(initial.json.file, configFile(home));

  const invalid = defaultConfig();
  invalid.categories[0].color = 'crimson';
  const refused = await call('PUT', '/api/config', { body: invalid });
  assert.equal(refused.status, 400);
  assert.match(refused.json.error, /config\.categories\[0\]\.color must be a hex color/);
  assert.equal(fs.existsSync(configFile(home)), false);

  const changed = defaultConfig();
  changed.categories[0].color = '#aa00ff';
  changed.syntax.tex.open = '\\note{';
  assert.equal((await call('PUT', '/api/config', { body: changed })).status, 200);
  assert.deepEqual((await call('GET', '/api/config')).json.config, changed);
});

test('the log records events but never document text', async (t) => {
  const { call, docs, log } = await startTestServer(t);
  const file = path.join(docs, 'diary.md');
  fs.writeFileSync(file, 'ORIGINAL-PRIVATE-TEXT\n');
  const opened = await call('GET', '/api/file', { query: { path: file } });
  await call('PUT', '/api/file', {
    query: { path: file },
    body: { content: 'EDITED-PRIVATE-TEXT\n', eol: '\n', bom: false, baseMtimeMs: opened.json.mtimeMs },
  });
  await call('GET', '/api/file', { query: { path: 'relative.md' } });

  const lines = fs.readFileSync(log.file, 'utf8').trim().split('\n').map((line) => JSON.parse(line));
  assert.deepEqual(lines.map((l) => l.event), ['open', 'save', 'request-failed']);
  assert.equal(lines[1].path, file);
  assert.equal(lines[2].level, 'error');
  assert.ok(!fs.readFileSync(log.file, 'utf8').includes('PRIVATE-TEXT'));
});

test('the editor page and the health check need no cookie', async (t) => {
  const { call } = await startTestServer(t);
  const page = await call('GET', '/', { headers: {} });
  assert.equal(page.status, 200);
  assert.match(page.text, /<div id="editor">/);
  const health = await call('GET', '/api/health', { headers: {} });
  assert.deepEqual([health.json.ok, health.json.pid], [true, process.pid]);
});

test('startServer records its address and reuses port and token after a restart', async (t) => {
  // Tabs left open across a restart keep working only if both stay the same.
  const home = path.join(tempDir(t), 'home');
  const log = createLogger({ home });
  const first = await startServer({ home, log });
  const recorded = readServerFile(home);
  assert.deepEqual(recorded, first.info);
  assert.equal(recorded.pid, process.pid);
  assert.equal(recorded.port, first.server.address().port);
  assert.match(recorded.token, /^[0-9a-f]{48}$/);
  await new Promise((resolve) => first.server.close(resolve));

  const second = await startServer({ home, log });
  t.after(() => second.server.close());
  assert.equal(second.info.token, first.info.token);
  assert.equal(second.info.port, first.info.port);
});

test('startServer refuses to start on an invalid config', async (t) => {
  const home = tempDir(t);
  const keys = { ...defaultConfig().keys, comment: '' };
  fs.writeFileSync(configFile(home), JSON.stringify({ keys }));
  await assert.rejects(
    startServer({ home, log: createLogger({ home }) }),
    /config\.json: config\.keys\.comment must be a non-empty string/,
  );
});
