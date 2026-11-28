import { test } from 'node:test';
import assert from 'node:assert/strict';
import { undo } from '@codemirror/commands';
import { createDiskSync } from '../src/disk.js';
import { ApiError } from '../src/api.js';
import { editorState, fakeView } from './helpers.js';

const PATH = '/docs/paper.md';
const text = (view) => view.state.doc.toString();
const type = (view, insert) => view.dispatch({ changes: { from: view.state.doc.length, insert }, userEvent: 'input.type' });

// The disk-sync logic with stand-ins for the server, banners, dialogs and navigation.
// `server` maps "METHOD /route" to a function (query, body) => reply, or one that throws ApiError.
function setup({ content = 'on disk\n', loaded = {}, server = {}, answers = {} } = {}) {
  const view = fakeView(editorState(content));
  const world = { calls: [], banners: new Map(), errors: [], opened: [], changes: 0, server, answers };
  const io = {
    api: async (method, route, query = {}, body) => {
      world.calls.push(`${method} ${route} ${query.path ?? body?.path ?? ''}`.trim());
      const handler = world.server[`${method} ${route}`];
      if (!handler) throw new Error(`test server has no handler for ${method} ${route}`);
      return handler(query, body);
    },
    showBanner: (id, kind, message, actions = []) => world.banners.set(id, { kind, message, actions }),
    clearBanner: (id) => world.banners.delete(id),
    showError: (message) => world.errors.push(message),
    prompt: () => world.answers.prompt,
    confirm: () => { world.confirmAsked = true; return world.answers.confirm; },
    openFile: (path) => world.opened.push(path),
  };
  const disk = createDiskSync({
    view,
    loaded: { path: PATH, eol: '\n', bom: false, mtimeMs: 100, mixedEol: false, ...loaded },
    onChange: () => { world.changes++; },
    io,
  });
  return { view, disk, world };
}
const press = (world, banner, label) => world.banners.get(banner).actions.find((a) => a.label === label).run();

test('save sends the text with the version it is based on, then the document is clean', async () => {
  const saves = [];
  const { view, disk, world } = setup({ loaded: { eol: '\r\n', bom: true }, server: { 'PUT /api/file': (q, body) => { saves.push(body); return { mtimeMs: 200 + saves.length }; } } });
  type(view, 'edited');
  assert.equal(disk.isDirty(), true);
  await disk.save();
  assert.deepEqual(saves[0], { content: 'on disk\nedited', eol: '\r\n', bom: true, baseMtimeMs: 100 });
  assert.deepEqual([disk.isDirty(), disk.file.baseMtimeMs, world.changes], [false, 201, 1]);
  type(view, ' more');
  await disk.save();
  assert.equal(saves[1].baseMtimeMs, 201); // a second save builds on the first
});

test('a failed save leaves the document modified and says so', async () => {
  const { view, disk, world } = setup({ server: { 'PUT /api/file': () => { throw new ApiError(500, 'EACCES: permission denied'); } } });
  type(view, 'edited');
  await disk.save();
  assert.equal(disk.isDirty(), true);
  assert.match(world.errors[0], /Save failed, your text is still only in this tab: EACCES/);
});

test('a save refused as stale offers a choice; "Keep mine" makes the next save overwrite', async () => {
  let diskMtime = 150;
  const saves = [];
  const { view, disk, world } = setup({ server: {
    'PUT /api/file': (q, body) => { if (body.baseMtimeMs !== diskMtime) throw new ApiError(409, 'changed on disk'); saves.push(body); return { mtimeMs: 300 }; },
    'GET /api/stat': () => ({ mtimeMs: diskMtime }),
  } });
  type(view, 'mine');
  await disk.save();
  assert.deepEqual(world.banners.get('conflict').actions.map((a) => a.label), ['Reload from disk', 'Keep mine']);
  assert.deepEqual([saves.length, disk.isDirty(), text(view)], [0, true, 'on disk\nmine']);

  await press(world, 'conflict', 'Keep mine');
  assert.equal(world.banners.has('conflict'), false);
  await disk.save();
  assert.deepEqual([saves[0].content, saves[0].baseMtimeMs, disk.isDirty()], ['on disk\nmine', 150, false]);
});

test('"Reload from disk" replaces the text, and undo brings the edits back', async () => {
  const { view, disk, world } = setup({ server: {
    'PUT /api/file': () => { throw new ApiError(409, 'changed on disk'); },
    'GET /api/file': () => ({ content: 'agent version\n', eol: '\n', bom: false, mtimeMs: 150, isNew: false, mixedEol: false }),
  } });
  type(view, 'mine');
  await disk.save();
  await press(world, 'conflict', 'Reload from disk');
  assert.deepEqual([text(view), disk.isDirty(), disk.file.baseMtimeMs, world.banners.size], ['agent version\n', false, 150, 0]);
  undo(view);
  assert.deepEqual([text(view), disk.isDirty()], ['on disk\nmine', true]);
});

test('checkDisk: unchanged file does nothing; changed file reloads only when nothing would be lost', async () => {
  let mtimeMs = 100;
  const { view, disk, world } = setup({ server: {
    'GET /api/stat': () => ({ mtimeMs }),
    // As the real server replies: text with LF, and the file's line ending beside it.
    'GET /api/file': () => ({ content: 'agent version\n', eol: '\r\n', bom: false, mtimeMs, isNew: false, mixedEol: false }),
  } });
  await disk.checkDisk();
  assert.deepEqual(world.calls, [`GET /api/stat ${PATH}`]);

  mtimeMs = 150;
  await disk.checkDisk();
  assert.deepEqual([text(view), disk.isDirty(), disk.file.eol, disk.file.baseMtimeMs], ['agent version\n', false, '\r\n', 150]);

  type(view, 'my edit');
  mtimeMs = 175;
  world.calls.length = 0;
  await disk.checkDisk();
  assert.deepEqual(world.calls, [`GET /api/stat ${PATH}`]); // the file is not even read
  assert.equal(world.banners.has('conflict'), true);
  assert.equal(text(view), 'agent version\nmy edit');
});

test('checkDisk: a keystroke made while the file is being read is not overwritten', async () => {
  // The dirty check happens before the read; typing in between must turn the reload into a question.
  const ctx = setup({ server: { 'GET /api/stat': () => ({ mtimeMs: 150 }) } });
  ctx.world.server['GET /api/file'] = () => {
    type(ctx.view, 'typed during the read');
    return { content: 'agent version\n', eol: '\n', bom: false, mtimeMs: 150, isNew: false, mixedEol: false };
  };
  await ctx.disk.checkDisk();
  assert.equal(text(ctx.view), 'on disk\ntyped during the read');
  assert.equal(ctx.world.banners.has('conflict'), true);
});

test('checkDisk: an unreachable server and a refusing server get different messages, cleared on recovery', async () => {
  let reply = () => { throw new ApiError(0, 'cannot reach the txted server'); };
  const { disk, world } = setup({ server: { 'GET /api/stat': () => reply() } });
  await disk.checkDisk();
  assert.match(world.banners.get('offline').message, /cannot reach the txted server\. Unsaved text stays in this tab; run "txted <file>"/);
  reply = () => { throw new ApiError(403, 'not authorised: open files with the txted command'); };
  await disk.checkDisk();
  assert.equal(world.banners.get('offline').message, 'not authorised: open files with the txted command');
  reply = () => ({ mtimeMs: 100 });
  await disk.checkDisk();
  assert.equal(world.banners.size, 0);
});

test('checkDisk: a version that cannot be loaded is reported once, not retried every second', async () => {
  let mtimeMs = 150;
  let readable = false;
  const { view, disk, world } = setup({ server: {
    'GET /api/stat': () => ({ mtimeMs }),
    'GET /api/file': () => { if (!readable) throw new ApiError(400, 'binary file (contains NUL bytes)'); return { content: 'text again\n', eol: '\n', bom: false, mtimeMs, isNew: false, mixedEol: false }; },
  } });
  await disk.checkDisk();
  await disk.checkDisk();
  await disk.checkDisk();
  assert.equal(world.calls.filter((c) => c.startsWith('GET /api/file')).length, 1);
  assert.match(world.banners.get('unreadable').message, /could not be loaded: binary file.*still shows the last version/);
  assert.equal(world.banners.has('offline'), false);
  assert.equal(text(view), 'on disk\n');

  readable = true;
  mtimeMs = 175; // the file changed again
  await disk.checkDisk();
  assert.deepEqual([text(view), world.banners.size], ['text again\n', 0]);
});

test('a file deleted on disk leaves its text unsaved; saving creates it again', async () => {
  // "Saved" would be a lie here, and the tab could be closed without warning.
  const saves = [];
  const { disk, world } = setup({ server: {
    'GET /api/stat': () => ({ mtimeMs: null }),
    'GET /api/file': () => ({ content: '', eol: '\n', bom: false, mtimeMs: null, isNew: true, mixedEol: false }),
    'PUT /api/file': (q, body) => { saves.push(body); return { mtimeMs: 400 }; },
  } });
  await disk.checkDisk();
  assert.match(world.banners.get('deleted').message, /deleted on disk/);
  assert.deepEqual([disk.isDirty(), disk.file.baseMtimeMs], [true, null]);
  await disk.save();
  assert.deepEqual([saves[0].content, saves[0].baseMtimeMs, disk.isDirty(), world.banners.size], ['on disk\n', null, false, 0]);
});

test('unusual line endings are announced on load and the notice goes once saved', async () => {
  const { view, disk, world } = setup({ loaded: { mixedEol: true }, server: { 'PUT /api/file': () => ({ mtimeMs: 200 }) } });
  assert.match(world.banners.get('eol').message, /Saving will convert all of them to Unix/);
  type(view, 'x');
  await disk.save();
  assert.equal(world.banners.has('eol'), false);
});

test('replaceText is one undo step of its own', () => {
  const { view, disk } = setup({ content: 'one two three' });
  type(view, ' four');
  disk.replaceText('one 2 three four');
  assert.equal(text(view), 'one 2 three four');
  undo(view);
  assert.equal(text(view), 'one two three four');
});

test('save as, with the system dialog: writes the chosen file and continues there', async () => {
  const puts = [];
  const { view, disk, world } = setup({ server: {
    'POST /api/choose-save-path': () => ({ available: true, path: '/elsewhere/new name.md' }),
    'PUT /api/file': (query, body) => { puts.push([query.path, body.baseMtimeMs, body.content]); return { mtimeMs: 500 }; },
  } });
  type(view, 'unsaved');
  await disk.saveAs();
  assert.deepEqual(puts, [['/elsewhere/new name.md', null, 'on disk\nunsaved']]); // nothing written to the original
  assert.deepEqual(world.opened, ['/elsewhere/new name.md']);
  assert.equal(disk.isDirty(), false); // so that leaving the page raises no warning
});

test('save as: cancelling, or a failing dialog, writes nothing', async () => {
  let dialog = () => ({ available: true, path: null });
  const { disk, world } = setup({ server: { 'POST /api/choose-save-path': () => dialog() } });
  await disk.saveAs();
  assert.deepEqual([world.calls.length, world.opened.length, world.errors.length], [1, 0, 0]);
  dialog = () => { throw new ApiError(500, 'the save dialog failed: boom'); };
  await disk.saveAs();
  assert.match(world.errors[0], /Save as failed, nothing was written: the save dialog failed: boom/);
  assert.equal(world.opened.length, 0);
});

test('save as onto an existing file: the dialog\'s own confirmation is enough', async () => {
  const puts = [];
  const { disk, world } = setup({ server: {
    'POST /api/choose-save-path': () => ({ available: true, path: '/docs/existing.md' }),
    'GET /api/stat': () => ({ mtimeMs: 777 }),
    'PUT /api/file': (query, body) => { if (body.baseMtimeMs !== 777) throw new ApiError(409, 'was created on disk'); puts.push(query.path); return { mtimeMs: 800 }; },
  } });
  await disk.saveAs();
  assert.deepEqual([puts, world.opened, world.confirmAsked], [['/docs/existing.md'], ['/docs/existing.md'], undefined]);
});

test('save as without a system dialog: a typed name lands beside the file, and replacing needs a yes', async () => {
  const puts = [];
  const { disk, world } = setup({ answers: { prompt: '  copy.md ' }, server: {
    'POST /api/choose-save-path': () => ({ available: false, path: null }),
    'GET /api/stat': () => ({ mtimeMs: 777 }),
    'PUT /api/file': (query, body) => { if (body.baseMtimeMs !== 777) throw new ApiError(409, 'was created on disk'); puts.push(query.path); return { mtimeMs: 800 }; },
  } });
  world.answers.confirm = false;
  await disk.saveAs();
  assert.deepEqual([puts, world.opened, world.confirmAsked], [[], [], true]);
  world.answers.confirm = true;
  await disk.saveAs();
  assert.deepEqual([puts, world.opened], [['/docs/copy.md'], ['/docs/copy.md']]);

  world.answers.prompt = '/abs/other.md';
  world.server['PUT /api/file'] = (query) => { puts.push(query.path); return { mtimeMs: 900 }; };
  await disk.saveAs();
  assert.equal(puts.at(-1), '/abs/other.md');
  world.answers.prompt = null; // prompt cancelled
  await disk.saveAs();
  assert.equal(puts.length, 2);
});

test('save as to the same path is a plain save', async () => {
  const puts = [];
  const { view, disk, world } = setup({ server: {
    'POST /api/choose-save-path': () => ({ available: true, path: PATH }),
    'PUT /api/file': (query, body) => { puts.push([query.path, body.baseMtimeMs]); return { mtimeMs: 200 }; },
  } });
  type(view, 'x');
  await disk.saveAs();
  assert.deepEqual([puts, world.opened, disk.isDirty()], [[[PATH, 100]], [], false]);
});
