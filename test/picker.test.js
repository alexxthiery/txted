import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { chooseSavePath, SAVE_PANEL_SCRIPT } from '../server/picker.js';
import { tempDir } from './helpers.js';

// A stand-in for execFile that records the call and answers as osascript would.
function fakeRun({ error = null, stdout = '', stderr = '' }) {
  const calls = [];
  const run = (command, args, callback) => { calls.push([command, args]); callback(error, stdout, stderr); };
  return { run, calls };
}
const mac = { platform: 'darwin', env: {} };

test('the dialog starts in the document\'s folder with its name, passed as arguments', async () => {
  // Paths go in as argv, not into the script text, so quotes cannot break or alter the script.
  const { run, calls } = fakeRun({ stdout: '/Users/me/Papers/final "v2".md\n' });
  const result = await chooseSavePath('/Users/me/My Papers/it\'s a "draft".md', { ...mac, run });
  assert.deepEqual(calls, [['osascript', ['-e', SAVE_PANEL_SCRIPT, 'it\'s a "draft".md', '/Users/me/My Papers']]]);
  assert.deepEqual(result, { available: true, path: '/Users/me/Papers/final "v2".md' });
});

test('only the final line break of the answer is dropped', async () => {
  // A chosen name may end with spaces; trimming them would save to a different file.
  const { run } = fakeRun({ stdout: '/tmp/name with trailing space \n' });
  assert.equal((await chooseSavePath('/tmp/a.md', { ...mac, run })).path, '/tmp/name with trailing space ');
});

test('cancelling the dialog is not an error', async () => {
  const { run } = fakeRun({ error: new Error('exit 1'), stderr: 'execution error: User canceled. (-128)\n' });
  assert.deepEqual(await chooseSavePath('/tmp/a.md', { ...mac, run }), { available: true, path: null });
});

test('any other dialog failure is reported with the system\'s message', async () => {
  // Treating every failure as "cancelled" would make Save as silently do nothing.
  const { run } = fakeRun({ error: new Error('exit 1'), stderr: 'execution error: Folder not found. (-43)\n' });
  await assert.rejects(chooseSavePath('/gone/a.md', { ...mac, run }), /the save dialog failed: execution error: Folder not found\. \(-43\)/);
  const noStderr = fakeRun({ error: new Error('spawn osascript ENOENT') });
  await assert.rejects(chooseSavePath('/tmp/a.md', { ...mac, run: noStderr.run }), /the save dialog failed: spawn osascript ENOENT/);
});

test('no dialog is opened on other systems or when TXTED_NO_DIALOG is set', async () => {
  for (const options of [{ platform: 'linux', env: {} }, { platform: 'darwin', env: { TXTED_NO_DIALOG: '1' } }]) {
    const { run, calls } = fakeRun({ stdout: '/should/not/be/used\n' });
    assert.deepEqual(await chooseSavePath('/tmp/a.md', { ...options, run }), { available: false, path: null });
    assert.equal(calls.length, 0);
  }
});

test('the AppleScript compiles', { skip: process.platform !== 'darwin' && 'needs macOS osacompile' }, (t) => {
  // Compiling checks the syntax without showing any dialog.
  const out = path.join(tempDir(t), 'panel.scpt');
  execFileSync('osacompile', ['-o', out, '-e', SAVE_PANEL_SCRIPT], { stdio: 'pipe' });
});
