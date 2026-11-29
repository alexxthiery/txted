import { test } from 'node:test';
import assert from 'node:assert/strict';
import { undo } from '@codemirror/commands';
import { createDiskSync } from '../src/logic/disk.js';
import { ApiError } from '../src/logic/api.js';
import { editorState, fakeView } from './helpers.js';

const PATH = '/docs/paper.md';
const text = (view) => view.state.doc.toString();
const type = (view, insert) => view.dispatch({ changes: { from: view.state.doc.length, insert }, userEvent: 'input.type' });

// The disk-sync logic with stand-ins for the server, banners, dialogs and navigation.
// `server` maps "METHOD /route" to a function (query, body) => reply, or one that throws ApiError.
function setup({ content = 'on disk\n', loaded = {}, server = {}, answers = {} } = {}) {
  const view = fakeView(editorState(content));
  const world = { calls: [], keepalive: [], banners: new Map(), errors: [], opened: [], changes: 0, server, answers };
  const io = {
    api: async (method, route, query = {}, body, options = {}) => {
      world.calls.push(`${method} ${route} ${query.path ?? body?.path ?? ''}`.trim());
      world.keepalive.push(Boolean(options.keepalive));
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
    later: (run) => { world.scheduled = run; }, // the draft timer: tests fire it themselves
  };
  const disk = createDiskSync({
    view,
    // As the server replies to GET /api/file: the text, the disk facts, and a draft if one was kept.
    loaded: { path: PATH, content, eol: '\n', bom: false, mtimeMs: 100, mixedEol: false, draft: null, ...loaded },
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
    'PUT /api/draft': () => ({ savedAt: 'now' }),
    'DELETE /api/draft': () => ({ deleted: true }),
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

// Drafts: unsaved text kept on the server, so leaving the file does not lose it.
const DRAFT = { content: 'on disk\nmy unsaved comment', baseMtimeMs: 100, savedAt: '2026-11-28T10:00:00.000Z' };
const draftCalls = (world) => world.calls.filter((c) => c.includes('/api/draft'));

test('unsaved text is kept as a draft shortly after an edit, once per version', async () => {
  const drafts = [];
  const { view, disk, world } = setup({ server: { 'PUT /api/draft': (q, body) => { drafts.push(body); return { savedAt: 'now' }; } } });
  type(view, 'edited');
  disk.documentChanged();
  assert.equal(drafts.length, 0); // not on every keystroke
  await world.scheduled();
  assert.deepEqual(drafts, [{ content: 'on disk\nedited', baseMtimeMs: 100 }]);
  await disk.flushDraft();
  assert.equal(drafts.length, 1); // same text: nothing to store again
  assert.equal(disk.safeToLeave(), true);
});

test('the draft is removed when the text is back to what is saved, and not needed after a save', async () => {
  const { view, disk, world } = setup({ server: {
    'PUT /api/draft': () => ({ savedAt: 'now' }),
    'DELETE /api/draft': () => ({ deleted: true }),
    'PUT /api/file': () => ({ mtimeMs: 200 }), // the server drops the draft itself when it saves
  } });
  type(view, 'x');
  await disk.flushDraft();
  undo(view);
  await disk.flushDraft();
  assert.deepEqual(draftCalls(world), [`PUT /api/draft ${PATH}`, `DELETE /api/draft ${PATH}`]);

  type(view, 'y');
  await disk.flushDraft();
  await disk.save();
  await disk.flushDraft();
  assert.equal(draftCalls(world).length, 3); // one more PUT, no DELETE after the save
});

test('a draft found on opening is restored as unsaved changes, and can be discarded', async () => {
  const deleted = [];
  const { view, disk, world } = setup({ loaded: { draft: DRAFT }, server: { 'DELETE /api/draft': (query) => { deleted.push(query.discard); return { deleted: true }; } } });
  assert.deepEqual([text(view), disk.isDirty()], ['on disk\nmy unsaved comment', true]);
  assert.match(world.banners.get('draft').message, /Unsaved changes from .* were restored/);
  assert.equal(disk.safeToLeave(), true); // already stored: no need to store it again

  await press(world, 'draft', 'Discard them');
  assert.deepEqual([text(view), disk.isDirty(), world.banners.has('draft')], ['on disk\n', false, false]);
  assert.deepEqual(deleted, [1]); // discarded for good by the user: the server keeps it in history
});

test('a draft older than the file on disk is not applied without asking', async () => {
  // An agent rewrote the file after the draft was made: neither version may silently win.
  const saves = [];
  const server = { 'PUT /api/file': (q, body) => { saves.push(body); return { mtimeMs: 300 }; }, 'DELETE /api/draft': () => ({ deleted: true }) };
  const mine = setup({ loaded: { mtimeMs: 200, draft: DRAFT }, server });
  assert.deepEqual([text(mine.view), mine.disk.isDirty()], ['on disk\n', false]);
  assert.match(mine.world.banners.get('draft').message, /unsaved changes from .*but the file has changed on disk since/);
  await press(mine.world, 'draft', 'Use my unsaved version');
  assert.deepEqual([text(mine.view), mine.disk.isDirty(), mine.world.banners.has('draft')], ['on disk\nmy unsaved comment', true, false]);
  await mine.disk.save();
  assert.equal(saves[0].baseMtimeMs, 200); // replaces the version now on disk, which the server keeps in history

  const theirs = setup({ loaded: { mtimeMs: 200, draft: DRAFT }, server });
  await press(theirs.world, 'draft', 'Keep the disk version');
  assert.deepEqual([text(theirs.view), theirs.disk.isDirty(), theirs.world.banners.has('draft')], ['on disk\n', false, false]);
  assert.deepEqual(draftCalls(theirs.world), [`DELETE /api/draft ${PATH}`]);
});

test('a draft equal to the file is dropped without a word', async () => {
  const { view, disk, world } = setup({ loaded: { draft: { ...DRAFT, content: 'on disk\n' } }, server: { 'DELETE /api/draft': () => ({ deleted: true }) } });
  await disk.flushDraft();
  assert.deepEqual([text(view), disk.isDirty(), world.banners.size], ['on disk\n', false, 0]);
  assert.deepEqual(draftCalls(world), [`DELETE /api/draft ${PATH}`]);
});

test('leaving is safe once the draft is stored; if it cannot be stored, that is said', async () => {
  let fail = true;
  const { view, disk, world } = setup({ server: { 'PUT /api/draft': () => { if (fail) throw new ApiError(0, 'cannot reach the txted server'); return { savedAt: 'now' }; } } });
  assert.equal(disk.safeToLeave(), true); // nothing unsaved
  type(view, 'unsaved');
  assert.equal(disk.safeToLeave(), false);
  assert.equal(await disk.leave(), false);
  assert.match(world.banners.get('draft-failed').message, /could not be kept as a draft: cannot reach the txted server/);
  fail = false;
  assert.equal(await disk.leave(), true);
  assert.equal(world.banners.has('draft-failed'), false);
});

test('choosing "Reload from disk" discards the unsaved text into history, not into nothing', async () => {
  const deleted = [];
  const { view, disk, world } = setup({ server: {
    'PUT /api/draft': () => ({ savedAt: 'now' }),
    'DELETE /api/draft': (query) => { deleted.push(query.discard); return { deleted: true }; },
    'PUT /api/file': () => { throw new ApiError(409, 'changed on disk'); },
    'GET /api/file': () => ({ content: 'agent version\n', eol: '\n', bom: false, mtimeMs: 150, isNew: false, mixedEol: false, draft: null }),
  } });
  type(view, 'mine');
  await disk.flushDraft();
  await disk.save();
  await press(world, 'conflict', 'Reload from disk');
  assert.equal(text(view), 'agent version\n');
  assert.deepEqual(deleted, [1]);
});

test('save as leaves no draft behind for the original file', async () => {
  const { view, disk, world } = setup({ server: {
    'PUT /api/draft': () => ({ savedAt: 'now' }),
    'DELETE /api/draft': () => ({ deleted: true }),
    'POST /api/choose-save-path': () => ({ available: true, path: '/elsewhere/copy.md' }),
    'PUT /api/file': () => ({ mtimeMs: 500 }),
  } });
  type(view, 'unsaved');
  await disk.flushDraft();
  await disk.saveAs();
  assert.deepEqual(draftCalls(world), [`PUT /api/draft ${PATH}`, `DELETE /api/draft ${PATH}`]);
  assert.deepEqual(world.opened, ['/elsewhere/copy.md']);
});

test('a draft stored while the page is being left is sent so as to outlive it, when small enough for that', async () => {
  // Safari drops an ordinary request when the tab closes or reloads: the last
  // second of typing was lost there. Browsers refuse the lasting kind above 64 kB.
  const server = { 'PUT /api/draft': () => ({ savedAt: 'now' }) };
  const small = setup({ server });
  type(small.view, 'typed just before closing');
  await small.disk.flushDraft({ leaving: true });
  assert.deepEqual(small.world.keepalive, [true]);

  const ordinary = setup({ server });
  type(ordinary.view, 'typed, then a pause');
  ordinary.disk.documentChanged();
  await ordinary.world.scheduled();
  assert.deepEqual(ordinary.world.keepalive, [false], 'the timer has no reason to use it');

  const large = setup({ server });
  type(large.view, '\u00e9'.repeat(31000)); // 62 kB once encoded, though 31,000 characters
  await large.disk.flushDraft({ leaving: true });
  assert.deepEqual(large.world.keepalive, [false], 'a request the browser would refuse outright stores nothing at all');
  assert.equal(large.disk.safeToLeave(), true);
});
