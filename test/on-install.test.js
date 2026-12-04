// The install step for the Finder app (macos/on-install.sh, run by the prepare
// script): on macOS it builds Txted.app in a git clone, and nowhere else.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { ROOT } from '../server/server.js';
import { tempDir } from './helpers.js';

/**
 * Run the real on-install.sh from a project folder where make-app.sh is a stand-in that
 * only leaves a mark, under a stand-in `uname`: the real make-app.sh would replace the
 * app in ~/Applications, and the macOS branch must be checked on Linux too.
 * `git` is 'clone' (.git is a folder), 'worktree' (.git is a file) or 'none'.
 */
function install(t, { system, git, makeAppExit = 0 }) {
  const dir = tempDir(t);
  const folder = path.join(dir, 'thèse finale');
  fs.mkdirSync(path.join(folder, 'macos'), { recursive: true });
  fs.copyFileSync(path.join(ROOT, 'macos', 'on-install.sh'), path.join(folder, 'macos', 'on-install.sh'));
  fs.writeFileSync(path.join(folder, 'macos', 'make-app.sh'), `touch "$MARK"\nexit ${makeAppExit}\n`);
  if (git === 'clone') fs.mkdirSync(path.join(folder, '.git'));
  if (git === 'worktree') fs.writeFileSync(path.join(folder, '.git'), 'gitdir: /elsewhere/.git/worktrees/x\n');
  const bin = path.join(dir, 'bin');
  fs.mkdirSync(bin);
  fs.writeFileSync(path.join(bin, 'uname'), `#!/bin/sh\necho ${system}\n`, { mode: 0o755 });
  const mark = path.join(dir, 'make-app ran');
  const env = { ...process.env, PATH: `${bin}${path.delimiter}${process.env.PATH}`, MARK: mark };
  const result = spawnSync('sh', [path.join(folder, 'macos', 'on-install.sh')], { env, encoding: 'utf8' });
  return { code: result.status, stdout: result.stdout, stderr: result.stderr, built: fs.existsSync(mark) };
}

test('on macOS, installing a git clone builds Txted.app', (t) => {
  // The owner asked for Finder's "Open With > Txted" without a step of its own.
  const result = install(t, { system: 'Darwin', git: 'clone' });
  assert.equal(result.code, 0, result.stderr);
  assert.ok(result.built);
});

test('a worktree or a copy without git leaves Txted.app alone, and says how to build it', (t) => {
  // Changes are made in a worktree and releases checked in a plain copy (AGENTS.md):
  // building there would point the owner's app at a folder that is soon removed.
  for (const git of ['worktree', 'none']) {
    const result = install(t, { system: 'Darwin', git });
    assert.equal(result.code, 0, `${git}: ${result.stderr}`);
    assert.equal(result.built, false, git);
    assert.match(result.stdout, /macos\/make-app\.sh/, git);
  }
});

test('off macOS, installing does nothing about the app and prints nothing', (t) => {
  // npm ci runs on Linux too (CI, containers), where make-app.sh stops with an error.
  const result = install(t, { system: 'Linux', git: 'clone' });
  assert.deepEqual(result, { code: 0, stdout: '', stderr: '', built: false });
});

test('a failed app build fails the install', (t) => {
  // Fail loud: an install that reports success with no app would leave Finder without Txted, unexplained.
  const result = install(t, { system: 'Darwin', git: 'clone', makeAppExit: 3 });
  assert.equal(result.code, 3);
});
