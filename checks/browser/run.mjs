// Runs the browser checks and prints one line per script.
//   node run.mjs                      every check, in WebKit then in Chromium
//   node run.mjs links find           only these (names of files in suite/, without .mjs)
//   TXTED_ENGINE=webkit node run.mjs  one engine only
// Exit code 1 when a check failed or a script stopped before its end.

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const here = import.meta.dirname;
const suite = path.join(here, 'suite');
const all = fs.readdirSync(suite).filter((name) => name.endsWith('.mjs')).map((name) => name.slice(0, -4)).sort();
const wanted = process.argv.slice(2);
const unknown = wanted.filter((name) => !all.includes(name));
if (unknown.length) throw new Error(`no such check: ${unknown.join(', ')}. There are: ${all.join(', ')}`);
const engines = process.env.TXTED_ENGINE ? [process.env.TXTED_ENGINE] : ['webkit', 'chromium'];
const TIMEOUT_MS = 5 * 60 * 1000; // a script that hangs is stopped, and counts as stopped early

// Without TeX the LaTeX preview has nothing to show: those checks are skipped, and said to be.
const TEX_FOLDERS = [...(process.env.PATH ?? '').split(':'), '/Library/TeX/texbin', '/usr/local/bin', '/opt/homebrew/bin'];
const hasTex = ['latexmk', 'synctex'].every((tool) => TEX_FOLDERS.some((folder) => fs.existsSync(path.join(folder, tool))));
const needsTex = (name) => fs.readFileSync(path.join(suite, `${name}.mjs`), 'utf8').split('\n')[0].includes('Needs TeX');

let bad = 0;
for (const engine of engines) {
  for (const name of wanted.length ? wanted : all) {
    if (needsTex(name) && !hasTex) {
      console.log(`${engine.padEnd(8)} ${name.padEnd(20)} skipped: needs latexmk and synctex`);
      continue;
    }
    const run = spawnSync('node', [path.join(suite, `${name}.mjs`)], { cwd: here, env: { ...process.env, TXTED_ENGINE: engine }, encoding: 'utf8', timeout: TIMEOUT_MS });
    const lines = run.stdout.split('\n');
    const passed = lines.filter((line) => line.startsWith('PASS')).length;
    const failures = lines.filter((line) => line.startsWith('FAIL'));
    const crashed = run.status !== 0 && failures.length === 0; // stopped before its end: an exception, a timeout
    console.log(`${engine.padEnd(8)} ${name.padEnd(20)} pass ${String(passed).padStart(2)}, fail ${failures.length}${crashed ? ', stopped early' : ''}`);
    for (const line of failures) console.log(`    ${line}`);
    if (crashed) console.log(run.stderr.split('\n').filter((line) => line.trim()).slice(0, 8).map((line) => `    ${line}`).join('\n'));
    if (failures.length || crashed) bad++;
  }
}
console.log(bad ? `\n${bad} script(s) with failures` : '\nall passed');
process.exit(bad ? 1 : 0);
