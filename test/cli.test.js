import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { configFile } from '../server/config.js';
import { lockFile } from '../server/start.js';
import { tempDir } from './helpers.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TXTED = path.join(ROOT, 'bin', 'txted.js');
const HAS_BUNDLE = fs.existsSync(path.join(ROOT, 'dist', 'app.js'));

// Run the CLI against its own state folder; never opens a browser or a dialog.
function run(script, home, ...args) {
  const env = { ...process.env, TXTED_HOME: home, TXTED_NO_OPEN: '1', TXTED_NO_DIALOG: '1' };
  return new Promise((resolve) => {
    execFile(process.execPath, [script, ...args], { env }, (error, stdout, stderr) => {
      resolve({ code: error ? error.code : 0, stdout, stderr });
    });
  });
}
const txted = (home, ...args) => run(TXTED, home, ...args);

/**
 * Stop a server when the test ends, before its temp folders are removed. Call this first in the test,
 * then set `.run`: hooks run in the order they were added, and a server whose state folder is already
 * gone can no longer be stopped by name. A hook added after `tempDir` left one server running per test run.
 */
function stopBeforeCleanup(t) {
  const stop = { run: async () => {} };
  t.after(() => stop.run());
  return stop;
}

test('txted comments prints the comments of a file as JSON, with lines', async (t) => {
  // This output is the contract with agents that read comments.
  const file = path.join(tempDir(t), 'paper.tex');
  fs.writeFileSync(file, 'Intro.\r\nThe estimator is \\cmt{unbiased}{needs a proof}.\r\n\r\nWe use \\cmt{$\\frac{a}{b}$}\n{check the sign} here.\n');
  const result = await txted(tempDir(t), 'comments', file);
  assert.equal(result.code, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout), {
    file,
    type: 'tex',
    comments: [
      { line: 2, text: 'unbiased', comment: 'needs a proof' },
      { line: 4, text: '$\\frac{a}{b}$', comment: 'check the sign' },
    ],
  });
});

test('txted comments reads each file with its own syntax: its line, the default, then the config', async (t) => {
  // An agent must get the comments of a file whoever wrote it, on whatever machine.
  const home = tempDir(t);
  const dir = tempDir(t);
  fs.writeFileSync(configFile(home), JSON.stringify({ syntax: {
    md: { open: '<<', mid: '||', close: '>>', balanced: false },
    tex: { open: '\\cmt{', mid: '}{', close: '}', balanced: true },
  } }));
  const listed = async (name, text) => {
    fs.writeFileSync(path.join(dir, name), text);
    const result = await txted(home, 'comments', path.join(dir, name));
    return result.code === 0 ? JSON.parse(result.stdout).comments : result;
  };
  assert.deepEqual(await listed('config.md', 'a <<custom||syntax>> here\n'), [{ line: 1, text: 'custom', comment: 'syntax' }]);
  assert.deepEqual(await listed('default.md', 'a <<custom||syntax>> and {{ default [[syntax]] }}\n'), [{ line: 1, text: 'default', comment: 'syntax' }]);
  assert.deepEqual(await listed('line.md', '<!-- txted comments: ((TEXT::COMMENT)) -->\n\na ((third::syntax)) and <<custom||syntax>>\n'),
    [{ line: 3, text: 'third', comment: 'syntax' }]);
  assert.deepEqual(await listed('line.tex', '% txted comments (matched braces): \\note{TEXT}{COMMENT}\nA \\note{claim}{cite}.\n'), [{ line: 2, text: 'claim', comment: 'cite' }]);

  // A file of a paper, typed by hand as the other files of the paper are written.
  fs.writeFileSync(path.join(dir, 'main.tex'), '\\documentclass{article}\n\\input{line}\\input{hand}\n');
  assert.deepEqual(await listed('hand.tex', 'A \\note{word}{no line above}.\n'), [{ line: 1, text: 'word', comment: 'no line above' }]);

  const broken = await listed('broken.md', '# T\n<!-- txted comments: ((TEXT)) -->\n');
  assert.equal(broken.code, 1);
  assert.match(broken.stderr, /broken\.md: Line 2 .*TEXT and COMMENT/);
});

test('mistakes on the command line exit non-zero with a message that says what to do', async (t) => {
  const home = tempDir(t);
  const missing = path.join(tempDir(t), 'missing.md');
  const cases = [
    [['comments'], 2, /usage: txted comments <file>/],
    [['comments', missing], 1, /txted: no such file: .*missing\.md/],
    [['--bogus'], 2, /unknown option --bogus/],
    [['/no/such/folder/x.md'], 1, /folder does not exist: \/no\/such\/folder/],
    [[tempDir(t)], 1, /not a regular file/],
  ];
  for (const [args, code, message] of cases) {
    const result = await txted(home, ...args);
    assert.equal(result.code, code, `${args.join(' ')}: ${result.stderr}`);
    assert.match(result.stderr, message);
    assert.equal(result.stdout, '');
  }
});

test('--status and --stop work with no server, and --status reports a broken config', async (t) => {
  const home = tempDir(t);
  const status = await txted(home, '--status');
  assert.equal(status.code, 0);
  assert.match(status.stdout, /server: {2}not running/);
  assert.ok(status.stdout.includes(`config:  ${configFile(home)} (not created yet, defaults in use)`));
  assert.match((await txted(home, '--stop')).stdout, /no server running/);
  assert.match((await txted(home, '--help')).stdout, /txted comments <file>/);

  fs.writeFileSync(configFile(home), JSON.stringify({ color: 'blue' }));
  const broken = await txted(home, '--status');
  assert.equal(broken.code, 1);
  assert.match(broken.stderr, /config\.json: config\.color must be a hex color/);
});

test('opening files starts one server, reuses it, and --stop ends it', { skip: !HAS_BUNDLE && 'needs "npm run build" first' }, async (t) => {
  const stop = stopBeforeCleanup(t);
  const home = tempDir(t);
  stop.run = () => txted(home, '--stop');
  const dir = tempDir(t);
  const [a, b] = ['a b.md', 'c.tex'].map((name) => path.join(dir, name));
  fs.writeFileSync(a, 'A\n');

  // Two calls at the same moment must end up on the same server (server.lock).
  const [first, second] = await Promise.all([txted(home, a), txted(home, b)]);
  assert.deepEqual([first.code, second.code], [0, 0], first.stderr + second.stderr);
  const urlA = new URL(first.stdout.trim());
  const urlB = new URL(second.stdout.trim());
  assert.equal(urlA.port, urlB.port);
  assert.deepEqual([urlA.pathname, urlA.searchParams.get('path'), urlB.searchParams.get('path')], ['/open', a, b]);
  assert.equal(urlA.searchParams.get('token'), urlB.searchParams.get('token'));

  // The URL works: it grants the cookie and leads to the editor page.
  const granted = await fetch(urlA, { redirect: 'manual' });
  assert.equal(granted.status, 302);
  const opened = await fetch(new URL(`/api/file?path=${encodeURIComponent(a)}`, urlA), { headers: { cookie: granted.headers.get('set-cookie').split(';')[0] } });
  assert.equal((await opened.json()).content, 'A\n');

  const again = await txted(home, a);
  assert.equal(new URL(again.stdout.trim()).port, urlA.port);
  assert.match((await txted(home, '--status')).stdout, new RegExp(`server: {2}running, pid \\d+, http://127\\.0\\.0\\.1:${urlA.port}`));

  assert.match((await txted(home, '--stop')).stdout, /stopped server \(pid \d+\)/);
  for (let i = 0; i < 40 && fs.existsSync(lockFile(home)); i++) await new Promise((resolve) => setTimeout(resolve, 50));
  assert.equal(fs.existsSync(lockFile(home)), false);
  assert.match((await txted(home, '--status')).stdout, /server: {2}not running/);
});

test('a copy holding only the shipped files runs, and gives build advice only where a build is possible', { skip: !HAS_BUNDLE && 'needs "npm run build" first' }, async (t) => {
  // What `npm install -g` leaves on disk: the "files" of package.json, no
  // node_modules. A package needed at run time, or a folder missing from
  // "files", fails here instead of on the machine of whoever installs txted.
  const stop = stopBeforeCleanup(t);
  const copy = path.join(tempDir(t), 'txted');
  const shipped = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).files;
  for (const entry of ['package.json', ...shipped]) fs.cpSync(path.join(ROOT, entry), path.join(copy, entry), { recursive: true });
  // Unpacking does not keep the order in which the files were built.
  const earlier = new Date(Date.now() - 3600 * 1000);
  fs.utimesSync(path.join(copy, 'dist', 'app.js'), earlier, earlier);
  const installed = path.join(copy, 'bin', 'txted.js');
  const home = tempDir(t);
  stop.run = () => run(installed, home, '--stop');
  const file = path.join(tempDir(t), 'a.md');
  fs.writeFileSync(file, 'x {{ y [[z]] }}\n');

  const opened = await run(installed, home, file);
  assert.equal(opened.code, 0, opened.stderr);
  assert.equal(opened.stderr, '', 'an installed copy cannot be rebuilt: no advice to do so');
  const origin = new URL(opened.stdout.trim()).origin;
  assert.equal((await fetch(`${origin}/app.js`)).status, 200);
  assert.match(await (await fetch(origin)).text(), /app\.js/);

  // In a working copy (packages installed) the same state means a forgotten build.
  fs.mkdirSync(path.join(copy, 'node_modules'));
  assert.match((await run(installed, home, file)).stderr, /src\/ is newer than dist\/app\.js; run "npm run build"/);

  // A file edited deep inside src/ counts too. The date of a folder does not move when a
  // file in it is edited, so looking at the entries of src/ alone would miss it.
  const old = new Date(Date.now() - 2 * 3600 * 1000);
  for (const name of fs.readdirSync(path.join(copy, 'src'), { recursive: true })) fs.utimesSync(path.join(copy, 'src', name), old, old);
  assert.equal((await run(installed, home, file)).stderr, '', 'everything in src/ is older than the bundle');
  const edited = path.join(copy, 'src', 'ui', 'dom.js');
  fs.utimesSync(edited, new Date(), new Date());
  assert.match((await run(installed, home, file)).stderr, /src\/ is newer than dist\/app\.js/);
});
