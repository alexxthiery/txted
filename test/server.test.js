import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createApp } from '../server/server.js';
import { createLogger } from '../server/log.js';
import { configFile, defaultConfig } from '../server/config.js';
import { tempDir } from './helpers.js';

const TOKEN = 'test-token-0123456789abcdef';

// A real server on a free port, with its own state directory and document folder.
async function startTestServer(t) {
  const home = path.join(tempDir(t), 'home');
  const docs = tempDir(t);
  const log = createLogger({ home });
  // The save dialog is replaced: a real one would open on the screen and wait for a click.
  const dialog = { calls: [], answer: { available: true, path: '/chosen/by user.md' } };
  const choosePath = async (currentPath) => { dialog.calls.push(currentPath); return dialog.answer; };
  // TeX is replaced too: the build service has its own tests, with and without the real tools.
  const latex = {
    calls: [],
    pdf: path.join(docs, 'built.pdf'),
    build: async (file, options) => { latex.calls.push(['build', file, ...(options?.fresh ? ['from scratch'] : [])]); return { root: file, ok: true, errors: [], pdf: 12, ms: 3 }; },
    pdfFile: (file) => { latex.calls.push(['pdfFile', file]); return latex.pdf; },
    toPdf: async (file, line) => { latex.calls.push(['toPdf', file, line]); return { page: 2, x: 1, y: 2, width: 3, height: 4 }; },
    toSource: async (file, page, x, y) => { latex.calls.push(['toSource', file, page, x, y]); return { file, line: 9 }; },
    places: async (file, lines) => { latex.calls.push(['places', file, lines]); return lines.map(({ line }) => (line === 2 ? null : { page: line, x: 0, y: 0, width: 1, height: 1 })); },
  };
  const server = http.createServer(createApp({ home, token: TOKEN, log, choosePath, latex }));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;
  const cookie = `txted_${port}=${TOKEN}`;

  async function call(method, route, { query = {}, body, headers = { cookie } } = {}) {
    const url = `${base}${route}?${new URLSearchParams(query)}`;
    const response = await fetch(url, {
      method,
      // Bodies are JSON unless a test says otherwise, as the editor page sends them.
      headers: { ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...headers },
      body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
      redirect: 'manual',
    });
    const text = await response.text();
    const json = response.headers.get('content-type')?.includes('json') ? JSON.parse(text) : null;
    return { status: response.status, json, text, headers: response.headers };
  }
  return { home, docs, port, base, log, call, dialog, latex };
}

test('API calls without the cookie, or with a wrong one, are refused', async (t) => {
  // The server can write any file of the user; a page on another site must not reach it.
  const { call, docs, port } = await startTestServer(t);
  const file = path.join(docs, 'secret.md');
  fs.writeFileSync(file, 'private notes\n');

  // The wrong tokens include one of the right length, and one of the right
  // length in characters but not in bytes, which must be a refusal and not a crash.
  const sameLength = TOKEN.replace(/.$/, 'X');
  const nonAscii = TOKEN.replace(/.$/, '\u00e9');
  assert.equal(sameLength.length, TOKEN.length);
  const wrong = [{}, { cookie: `txted_${port}=${sameLength}` }, { cookie: `txted_${port}=${nonAscii}` }, { cookie: `txted_${port}=short` }, { cookie: `other=${TOKEN}` }];
  for (const headers of wrong) {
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

test('choose-save-path relays the dialog\'s answer for the open document', async (t) => {
  const { call, dialog } = await startTestServer(t);
  const chosen = await call('POST', '/api/choose-save-path', { body: { path: '/docs/paper.md' } });
  assert.deepEqual([chosen.status, chosen.json], [200, { available: true, path: '/chosen/by user.md' }]);
  assert.deepEqual(dialog.calls, ['/docs/paper.md']);

  dialog.answer = { available: true, path: null }; // cancelled
  assert.deepEqual((await call('POST', '/api/choose-save-path', { body: { path: '/docs/paper.md' } })).json, { available: true, path: null });

  // No dialog may open for a malformed or unauthorised request.
  const relative = await call('POST', '/api/choose-save-path', { body: { path: 'paper.md' } });
  assert.equal(relative.status, 400);
  assert.match(relative.json.error, /absolute path of the open document/);
  assert.equal((await call('POST', '/api/choose-save-path', { body: { path: '/docs/paper.md' }, headers: {} })).status, 403);
  assert.equal(dialog.calls.length, 2);
});

test('unreadable documents produce an error response, not an empty editor', async (t) => {
  const { call, docs } = await startTestServer(t);
  const binary = path.join(docs, 'figure.pdf');
  fs.writeFileSync(binary, Buffer.from([0x25, 0x50, 0x00, 0x01]));
  const response = await call('GET', '/api/file', { query: { path: binary } });
  assert.equal(response.status, 400);
  assert.match(response.json.error, /binary file/);
});

test('config: defaults served, invalid update refused with its key, valid update persisted', async (t) => {
  const { call, home } = await startTestServer(t);
  const initial = await call('GET', '/api/config');
  assert.deepEqual(initial.json.config, defaultConfig());
  assert.deepEqual(initial.json.defaults, defaultConfig());
  assert.equal(initial.json.file, configFile(home));

  const invalid = defaultConfig();
  invalid.color = 'crimson';
  const refused = await call('PUT', '/api/config', { body: invalid });
  assert.equal(refused.status, 400);
  assert.match(refused.json.error, /config\.color must be a hex color/);
  assert.equal(fs.existsSync(configFile(home)), false);

  const changed = defaultConfig();
  changed.color = '#aa00ff';
  changed.syntax.tex.open = '\\note{';
  assert.equal((await call('PUT', '/api/config', { body: changed })).status, 200);
  const after = (await call('GET', '/api/config')).json;
  assert.deepEqual(after.config, changed);
  assert.deepEqual(after.defaults, defaultConfig()); // what "Reset to defaults" in the settings goes back to
});

test('the log records events but never document text', async (t) => {
  const { call, docs, log } = await startTestServer(t);
  const file = path.join(docs, 'diary.md');
  fs.writeFileSync(file, 'ORIGINAL-PRIVATE-TEXT\n');
  const opened = await call('GET', '/api/file', { query: { path: file } });
  await call('PUT', '/api/file', {
    query: { path: file },
    body: { content: 'EDITED-PRIVATE-TEXT\n', eol: '\n', bom: false, baseMtimeMs: opened.json.mtimeMs }, // 20 bytes
  });
  await call('GET', '/api/file', { query: { path: 'relative.md' } });

  const lines = fs.readFileSync(log.file, 'utf8').trim().split('\n').map((line) => JSON.parse(line));
  assert.deepEqual(lines.map((l) => [l.level, l.event]), [['info', 'open'], ['info', 'save'], ['info', 'request-refused']]);
  assert.equal(lines[1].path, file);
  assert.equal(lines[1].bytes, 20); // UTF-8 bytes of the saved text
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

test('requests started by another page are refused, even with the right cookie', async (t) => {
  // A page served from another port of this machine is the same site, so the
  // browser attaches our cookie to its requests. It must still get nothing.
  const { call, docs, port, base, dialog } = await startTestServer(t);
  const file = path.join(docs, 'private.md');
  fs.writeFileSync(file, 'private\n');
  const cookie = `txted_${port}=${TOKEN}`;
  const foreign = [
    { cookie, origin: `http://127.0.0.1:${port + 1}` },
    { cookie, 'sec-fetch-site': 'same-site' },
    { cookie, 'sec-fetch-site': 'cross-site' },
    { cookie, origin: 'https://evil.example', 'sec-fetch-site': 'cross-site' },
  ];
  for (const headers of foreign) {
    const read = await call('GET', '/api/file', { query: { path: file }, headers });
    assert.equal(read.status, 403, JSON.stringify(headers));
    assert.match(read.json.error, /requests from other pages are not accepted/);
    const ask = await call('POST', '/api/choose-save-path', { body: { path: file }, headers });
    assert.equal(ask.status, 403, JSON.stringify(headers));
  }
  assert.equal(dialog.calls.length, 0);
  assert.equal((await call('GET', '/api/history', { query: { path: file } })).json.snapshots.length, 0);

  // Control: the editor page's own requests carry these headers and pass.
  const own = await call('GET', '/api/file', { query: { path: file }, headers: { cookie, origin: base, 'sec-fetch-site': 'same-origin' } });
  assert.equal(own.status, 200);
});

test('a body that is not sent as JSON is refused before anything happens', async (t) => {
  // text/plain and form posts are what another site can send without the browser asking first.
  const { call, docs, port, dialog } = await startTestServer(t);
  const headers = { cookie: `txted_${port}=${TOKEN}`, 'content-type': 'text/plain' };
  const ask = await call('POST', '/api/choose-save-path', { body: JSON.stringify({ path: '/docs/a.md' }), headers });
  assert.equal(ask.status, 415);
  assert.match(ask.json.error, /application\/json/);
  assert.equal(dialog.calls.length, 0);
  const file = path.join(docs, 'a.md');
  const save = await call('PUT', '/api/file', { query: { path: file }, body: JSON.stringify({ content: 'x', eol: '\n', bom: false, baseMtimeMs: null }), headers });
  assert.equal(save.status, 415);
  assert.equal(fs.existsSync(file), false);
});

test('the server answers under the name localhost as well', async (t) => {
  const { port } = await startTestServer(t);
  const status = await new Promise((resolve, reject) => {
    http.get({ host: '127.0.0.1', port, path: '/api/health', headers: { Host: `localhost:${port}` } }, (res) => {
      res.resume();
      resolve(res.statusCode);
    }).on('error', reject);
  });
  assert.equal(status, 200);
});

test('a save keeps the replaced file in history, even one the editor never opened', async (t) => {
  // Save as onto an existing file, or "Keep mine" after an agent's edit: the
  // text being overwritten must be recoverable without relying on the page.
  const { call, docs } = await startTestServer(t);
  const file = path.join(docs, 'existing.md');
  fs.writeFileSync(file, 'written by someone else\n');
  const saved = await call('PUT', '/api/file', {
    query: { path: file }, body: { content: 'my text\n', eol: '\n', bom: false, baseMtimeMs: fs.statSync(file).mtimeMs },
  });
  assert.equal(saved.status, 200);
  const { snapshots } = (await call('GET', '/api/history', { query: { path: file } })).json;
  const read = (id) => call('GET', '/api/history/item', { query: { path: file, id } }).then((r) => r.json.content);
  assert.deepEqual([await read(snapshots[0].id), await read(snapshots[1].id)], ['my text\n', 'written by someone else\n']);
});

// The administrator account writes to a read-only file all the same: the failure cannot be staged there.
const IS_ROOT = process.getuid?.() === 0;
test('when the write fails, the text that could not be written is in history', { skip: IS_ROOT && 'a read-only file does not stop root' }, async (t) => {
  // History is written before the file, so a failed save loses nothing.
  const { call, docs } = await startTestServer(t);
  const file = path.join(docs, 'readonly.md');
  fs.writeFileSync(file, 'on disk\n');
  fs.chmodSync(file, 0o444);
  const saved = await call('PUT', '/api/file', {
    query: { path: file }, body: { content: 'unsaved work\n', eol: '\n', bom: false, baseMtimeMs: fs.statSync(file).mtimeMs },
  });
  assert.equal(saved.status, 500);
  assert.match(saved.json.error, /EACCES|EPERM/);
  assert.equal(fs.readFileSync(file, 'utf8'), 'on disk\n');
  const { snapshots } = (await call('GET', '/api/history', { query: { path: file } })).json;
  const newest = await call('GET', '/api/history/item', { query: { path: file, id: snapshots[0].id } });
  assert.equal(newest.json.content, 'unsaved work\n');
});

test('a file that does not exist yet opens empty, has no modification time and no history', async (t) => {
  const { call, docs } = await startTestServer(t);
  const file = path.join(docs, 'not yet.md');
  const opened = await call('GET', '/api/file', { query: { path: file } });
  assert.deepEqual([opened.status, opened.json.content, opened.json.isNew, opened.json.mtimeMs], [200, '', true, null]);
  assert.deepEqual((await call('GET', '/api/stat', { query: { path: file } })).json, { mtimeMs: null });
  assert.deepEqual((await call('GET', '/api/history', { query: { path: file } })).json, { snapshots: [] });
  assert.equal(fs.existsSync(file), false);
  // A LaTeX file is looked for in the papers around it: one that is not written yet is in none.
  const tex = await call('GET', '/api/file', { query: { path: path.join(docs, 'not yet.tex') } });
  assert.deepEqual([tex.status, tex.json.isNew, tex.json.paperSyntax, tex.json.paperCommands], [200, true, null, []]);
});

test('a folder that cannot be listed does not keep a LaTeX file below it from opening', { skip: IS_ROOT && 'root lists any folder' }, async (t) => {
  // Opening a LaTeX file looks for its paper in the folders above it. That is a help, not a condition.
  const { call, docs, log } = await startTestServer(t);
  const locked = path.join(docs, 'locked');
  const file = path.join(locked, 'inner', 'part.tex');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, 'A part.\n');
  fs.chmodSync(locked, 0o300); // may be passed through, not listed
  try {
    const opened = await call('GET', '/api/file', { query: { path: file } });
    assert.deepEqual([opened.status, opened.json?.content, opened.json?.paperSyntax], [200, 'A part.\n', null]);
    assert.match(fs.readFileSync(log.file, 'utf8'), /"event":"paper-syntax".*"code":"EACCES"/, 'and the log says what was skipped');
  } finally {
    fs.chmodSync(locked, 0o700);
  }
});

test('a draft is returned when its document is opened, and is gone once the document is saved', async (t) => {
  // Unsaved comments must survive leaving the file, and must not come back after a save.
  const { call, docs } = await startTestServer(t);
  const file = path.join(docs, 'paper.md');
  fs.writeFileSync(file, 'on disk\n');
  const opened = await call('GET', '/api/file', { query: { path: file } });
  assert.equal(opened.json.draft, null);

  const kept = await call('PUT', '/api/draft', { query: { path: file }, body: { content: 'on disk\n{{ unsaved [[comment]] }}\n', baseMtimeMs: opened.json.mtimeMs } });
  assert.equal(kept.status, 200);
  assert.equal(fs.readFileSync(file, 'utf8'), 'on disk\n'); // the document itself is untouched
  const reopened = (await call('GET', '/api/file', { query: { path: file } })).json;
  assert.deepEqual([reopened.content, reopened.draft.content, reopened.draft.baseMtimeMs], ['on disk\n', 'on disk\n{{ unsaved [[comment]] }}\n', opened.json.mtimeMs]);
  assert.equal(reopened.draft.savedAt, kept.json.savedAt);

  await call('PUT', '/api/file', { query: { path: file }, body: { content: 'saved\n', eol: '\n', bom: false, baseMtimeMs: opened.json.mtimeMs } });
  assert.equal((await call('GET', '/api/file', { query: { path: file } })).json.draft, null);
});

test('a discarded draft goes to history; a draft merely removed does not', async (t) => {
  // "Discard" must stay recoverable: the text is one click away in the History panel.
  const { call, docs } = await startTestServer(t);
  const file = path.join(docs, 'paper.md');
  fs.writeFileSync(file, 'on disk\n');
  const history = async () => {
    const { snapshots } = (await call('GET', '/api/history', { query: { path: file } })).json;
    return Promise.all(snapshots.map((s) => call('GET', '/api/history/item', { query: { path: file, id: s.id } }).then((r) => r.json.content)));
  };
  await call('PUT', '/api/draft', { query: { path: file }, body: { content: 'thrown away\n', baseMtimeMs: 1 } });
  assert.deepEqual((await call('DELETE', '/api/draft', { query: { path: file, discard: '1' } })).json, { deleted: true });
  assert.deepEqual(await history(), ['thrown away\n']);

  await call('PUT', '/api/draft', { query: { path: file }, body: { content: 'back to the saved text\n', baseMtimeMs: 1 } });
  assert.deepEqual((await call('DELETE', '/api/draft', { query: { path: file } })).json, { deleted: true });
  assert.deepEqual(await history(), ['thrown away\n']);
  assert.deepEqual((await call('DELETE', '/api/draft', { query: { path: file } })).json, { deleted: false });
});

test('draft and folder routes refuse malformed requests and strangers', async (t) => {
  const { call, docs } = await startTestServer(t);
  const file = path.join(docs, 'paper.md');
  const bad = await call('PUT', '/api/draft', { query: { path: file }, body: { content: 5 } });
  assert.equal(bad.status, 400);
  assert.match(bad.json.error, /draft request must be \{content: string, baseMtimeMs: number\|null\}/);
  assert.equal((await call('PUT', '/api/draft', { query: { path: file }, body: { content: 'x', baseMtimeMs: null }, headers: {} })).status, 403);
  assert.equal((await call('GET', '/api/dir', { query: { path: docs }, headers: {} })).status, 403);
  const notFolder = await call('GET', '/api/dir', { query: { path: path.join(docs, 'missing') } });
  assert.equal(notFolder.status, 400);
  assert.match(notFolder.json.error, /folder does not exist/);
});

test('a folder listing shows documents and marks the ones with unsaved work', async (t) => {
  const { call, docs } = await startTestServer(t);
  fs.mkdirSync(path.join(docs, 'sections'));
  for (const name of ['a.md', 'b.tex', 'picture.png']) fs.writeFileSync(path.join(docs, name), 'x');
  await call('PUT', '/api/draft', { query: { path: path.join(docs, 'b.tex') }, body: { content: 'unsaved', baseMtimeMs: 1 } });
  const listing = (await call('GET', '/api/dir', { query: { path: docs } })).json;
  assert.deepEqual(listing.entries.map((e) => [e.kind, e.name, e.draft]), [['dir', 'sections', false], ['file', 'a.md', false], ['file', 'b.tex', true]]);
  assert.equal(listing.parent, path.dirname(docs));
});

test('the LaTeX routes hand the document to the build service and return its answers', async (t) => {
  const { call, docs, latex, base, port } = await startTestServer(t);
  const file = path.join(docs, 'paper.tex');
  fs.writeFileSync(file, '\\documentclass{article}');

  const built = await call('POST', '/api/latex/build', { query: { path: file } });
  assert.deepEqual([built.status, built.json], [200, { root: file, ok: true, errors: [], pdf: 12, ms: 3 }]);
  const place = await call('GET', '/api/latex/to-pdf', { query: { path: file, line: '7' } });
  assert.deepEqual(place.json, { place: { page: 2, x: 1, y: 2, width: 3, height: 4 } });
  const source = await call('GET', '/api/latex/to-source', { query: { path: file, page: '3', x: '120.5', y: '300' } });
  assert.deepEqual(source.json, { source: { file, line: 9 } });
  assert.deepEqual(latex.calls, [['build', file], ['toPdf', file, 7], ['toSource', file, 3, 120.5, 300]]);
  // The Rebuild button: the same route, told to clear the build files first.
  await call('POST', '/api/latex/build', { query: { path: file, fresh: '1' } });
  assert.deepEqual(latex.calls.at(-1), ['build', file, 'from scratch']);

  // The PDF goes out as the bytes on disk, not as JSON.
  const bytes = Buffer.from([0x25, 0x50, 0x44, 0x46, 0x00, 0xff, 0x0a]);
  fs.writeFileSync(latex.pdf, bytes);
  const response = await fetch(`${base}/api/latex/pdf?${new URLSearchParams({ path: file })}`, { headers: { cookie: `txted_${port}=${TOKEN}` } });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('content-type'), 'application/pdf');
  assert.deepEqual(Buffer.from(await response.arrayBuffer()), bytes);
});

test('the LaTeX routes refuse other file types, malformed numbers, a PDF that is not built, and strangers', async (t) => {
  const { call, docs, latex } = await startTestServer(t);
  const tex = path.join(docs, 'paper.tex');
  const notes = path.join(docs, 'notes.md');

  const wrongType = await call('POST', '/api/latex/build', { query: { path: notes } });
  assert.equal(wrongType.status, 400);
  assert.match(wrongType.json.error, /LaTeX/);
  for (const query of [{ path: tex }, { path: tex, line: 'abc' }, { path: tex, line: '0' }, { path: tex, line: '2.5' }]) {
    assert.equal((await call('GET', '/api/latex/to-pdf', { query })).status, 400, JSON.stringify(query));
  }
  assert.equal((await call('GET', '/api/latex/to-source', { query: { path: tex, page: '1', x: 'NaN', y: '3' } })).status, 400);
  // A misspelt request must not pass for an ordinary build, nor for one that clears files.
  const builds = latex.calls.length;
  const unclear = await call('POST', '/api/latex/build', { query: { path: tex, fresh: 'no' } });
  assert.equal(unclear.status, 400);
  assert.match(unclear.json.error, /"fresh"/);
  assert.equal(latex.calls.length, builds);
  const noPdf = await call('GET', '/api/latex/pdf', { query: { path: tex } });
  assert.equal(noPdf.status, 400);
  assert.match(noPdf.json.error, /no PDF/);
  // Running TeX on a file is not something a page on another site may ask for.
  const before = latex.calls.filter(([name]) => name === 'build').length;
  assert.equal((await call('POST', '/api/latex/build', { query: { path: tex }, headers: {} })).status, 403);
  assert.equal(latex.calls.filter(([name]) => name === 'build').length, before);
});

test('the comments of a whole LaTeX paper are served, and only for LaTeX files', async (t) => {
  const { call, docs } = await startTestServer(t);
  const main = path.join(docs, 'main.tex');
  const part = path.join(docs, 'part.tex');
  fs.writeFileSync(main, '\\documentclass{article}\n\\input{part}\n');
  fs.writeFileSync(part, 'A \\cmt{claim}{cite} here.\n');

  const listed = await call('GET', '/api/latex/comments', { query: { path: main } });
  assert.equal(listed.status, 200);
  assert.deepEqual(listed.json.files.map((file) => [file.name, file.comments]), [['main.tex', []], ['part.tex', [{ line: 1, text: 'claim', comment: 'cite', lastLine: 1 }]]]);
  assert.equal((await call('GET', '/api/latex/comments', { query: { path: path.join(docs, 'notes.md') } })).status, 400);
  assert.equal((await call('GET', '/api/latex/comments', { query: { path: main }, headers: {} })).status, 403);

  // A file is opened with the syntax of its paper, in which its first comment will be written.
  const empty = path.join(docs, 'empty.tex');
  fs.writeFileSync(empty, 'Nothing yet.\n');
  fs.writeFileSync(main, '\\documentclass{article}\n\\input{part}\\input{empty}\n');
  assert.deepEqual((await call('GET', '/api/file', { query: { path: empty } })).json.paperSyntax, defaultConfig().syntax.tex);
  // And with what the rest of the paper defines: a comment macro among it needs no definition in this file.
  fs.writeFileSync(main, '\\documentclass{article}\\newcommand{\\cmt}[2]{#1}\n\\input{part}\\input{empty}\n');
  assert.deepEqual((await call('GET', '/api/file', { query: { path: empty } })).json.paperCommands, ['cmt']);
  fs.writeFileSync(path.join(docs, 'alone.tex'), 'In no paper.\n');
  fs.writeFileSync(path.join(docs, 'notes.md'), 'A {{ word [[note]] }}.\n');
  for (const name of ['alone.tex', 'notes.md']) {
    const { paperSyntax, paperCommands } = (await call('GET', '/api/file', { query: { path: path.join(docs, name) } })).json;
    assert.deepEqual([paperSyntax, paperCommands], [null, []], name);
  }

  const structure = await call('GET', '/api/latex/outline', { query: { path: part } });
  assert.deepEqual(structure.json.files.map((file) => [file.name, file.includes]), [['main.tex', [{ path: part, line: 1 }, { path: empty, line: 1 }]], ['part.tex', []], ['empty.tex', []]]);
  assert.equal((await call('GET', '/api/latex/outline', { query: { path: main }, headers: {} })).status, 403);
});

test('many lines are located in one request, and a malformed list is refused before TeX is asked', async (t) => {
  const { call, docs, latex } = await startTestServer(t);
  const tex = path.join(docs, 'paper.tex');
  const lines = [{ file: tex, line: 7, to: 9 }, { file: path.join(docs, 'part.tex'), line: 2 }];
  const located = await call('POST', '/api/latex/places', { query: { path: tex }, body: { lines } });
  assert.deepEqual([located.status, located.json], [200, { places: [{ page: 7, x: 0, y: 0, width: 1, height: 1 }, null] }]);
  assert.deepEqual(latex.calls, [['places', tex, lines]]);

  const bad = [{}, { lines: 'all' }, { lines: [{ file: 'relative.tex', line: 1 }] }, { lines: [{ file: tex, line: 0 }] }, { lines: [{ file: tex, line: 1.5 }] }, { lines: [{ file: tex }] }, { lines: [{ file: tex, line: 4, to: 3 }] }, { lines: [{ file: tex, line: 4, to: 'end' }] },
    { lines: Array.from({ length: 5001 }, () => ({ file: tex, line: 1 })) }];
  for (const body of bad) {
    const refused = await call('POST', '/api/latex/places', { query: { path: tex }, body });
    assert.equal(refused.status, 400, JSON.stringify(body).slice(0, 60));
    assert.match(refused.json.error, /lines/);
  }
  assert.equal(latex.calls.length, 1);
});

test('a local file a document links to is shown in the browser: its bytes, a safe type, and a readable refusal', async (t) => {
  // A link to "plot.py" in a document used to end at {"error":"no such route: GET /plot.py"}.
  const { call, docs, base, port } = await startTestServer(t);
  const script = path.join(docs, 'plot me.py');
  fs.writeFileSync(script, 'print("é")\n');
  fs.writeFileSync(path.join(docs, 'page.html'), '<script>alert(1)</script>');

  const shown = await call('GET', '/api/view', { query: { path: script } });
  assert.equal(shown.status, 200);
  assert.equal(shown.text, 'print("é")\n');
  assert.equal(shown.headers.get('content-type'), 'text/plain; charset=utf-8');
  // Without this a browser may decide for itself that text is a web page.
  assert.equal(shown.headers.get('x-content-type-options'), 'nosniff');

  const page = await call('GET', '/api/view', { query: { path: path.join(docs, 'page.html') } });
  assert.equal(page.headers.get('content-type'), 'text/plain; charset=utf-8');
  assert.equal(page.headers.get('content-security-policy'), 'sandbox');

  // The answer is read by a person in a browser tab: words, not JSON.
  const missing = await call('GET', '/api/view', { query: { path: path.join(docs, 'gone.py') } });
  assert.equal(missing.status, 404);
  assert.equal(missing.headers.get('content-type'), 'text/plain; charset=utf-8');
  assert.match(missing.text, /no such file/);
  assert.ok(missing.text.includes(path.join(docs, 'gone.py')));
  assert.equal(missing.json, null);

  assert.equal((await call('GET', '/api/view', { query: { path: 'plot.py' } })).status, 400, 'a relative path is a malformed request');
  // Reading files of this machine is not for other pages.
  assert.equal((await call('GET', '/api/view', { query: { path: script }, headers: {} })).status, 403);
  assert.equal((await call('GET', '/api/view', { query: { path: script }, headers: { cookie: `txted_${port}=wrong` } })).status, 403);
  assert.equal((await fetch(`${base}/api/view?path=${encodeURIComponent(script)}`)).status, 403);
});
