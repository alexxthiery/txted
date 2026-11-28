import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { saveDraft, readDraft, deleteDraft, hasDraft, draftFile } from '../server/drafts.js';
import { tempDir } from './helpers.js';

const FILE = '/projects/paper/intro.md';

test('a draft comes back exactly, with the disk version it was based on', (t) => {
  // Drafts hold the user's unsaved comments and edits across a file switch or a crash.
  const home = tempDir(t);
  assert.equal(readDraft(home, FILE), null);
  assert.equal(hasDraft(home, FILE), false);

  saveDraft(home, FILE, { content: 'café {{ text [[note]] }}\nline two\n', baseMtimeMs: 1764268800123.456 });
  const draft = readDraft(home, FILE);
  assert.equal(draft.content, 'café {{ text [[note]] }}\nline two\n');
  assert.equal(draft.baseMtimeMs, 1764268800123.456);
  assert.ok(Math.abs(Date.parse(draft.savedAt) - Date.now()) < 5000, draft.savedAt);
  assert.equal(hasDraft(home, FILE), true);
});

test('a newer draft replaces the older one; a new file has no base version', (t) => {
  const home = tempDir(t);
  saveDraft(home, FILE, { content: 'first', baseMtimeMs: 10 });
  saveDraft(home, FILE, { content: 'second', baseMtimeMs: null });
  assert.deepEqual([readDraft(home, FILE).content, readDraft(home, FILE).baseMtimeMs], ['second', null]);
});

test('deleting a draft removes it and says whether there was one', (t) => {
  const home = tempDir(t);
  saveDraft(home, FILE, { content: 'x', baseMtimeMs: 1 });
  assert.equal(deleteDraft(home, FILE), true);
  assert.equal(readDraft(home, FILE), null);
  assert.equal(deleteDraft(home, FILE), false);
});

test('files with the same name in different folders have separate drafts', (t) => {
  const home = tempDir(t);
  saveDraft(home, '/a/notes.md', { content: 'from a', baseMtimeMs: 1 });
  saveDraft(home, '/b/notes.md', { content: 'from b', baseMtimeMs: 2 });
  assert.equal(readDraft(home, '/a/notes.md').content, 'from a');
  assert.equal(readDraft(home, '/b/notes.md').content, 'from b');
  assert.equal(hasDraft(home, '/c/notes.md'), false);
});

test('a damaged draft is an error naming its file, never silently dropped', (t) => {
  // Dropping it would lose the unsaved work without a word.
  const home = tempDir(t);
  saveDraft(home, FILE, { content: 'x', baseMtimeMs: 1 });
  fs.writeFileSync(draftFile(home, FILE), '{ "content": ');
  assert.throws(() => readDraft(home, FILE), /drafts.*intro\.md.*is not valid JSON/);
});
