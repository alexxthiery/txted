// The dependency contract: the installed program needs Node and nothing else,
// the build needs exactly the declared and locked packages, and package.json,
// package-lock.json and the README say the same thing.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from '../server/server.js';

const read = (relative) => fs.readFileSync(path.join(ROOT, relative), 'utf8');
const pkg = JSON.parse(read('package.json'));
const declared = Object.keys(pkg.devDependencies).sort();
const BUILD_TOOLS = ['esbuild']; // run by the build, never imported

/** What a source file imports, as written. */
const imports = (file) => [...read(file).matchAll(/^import\s[^'"]*?['"]([^'"]+)['"]/gm)].map((match) => match[1]);
const isPackage = (specifier) => !specifier.startsWith('.') && !specifier.startsWith('node:');
const packageName = (specifier) => specifier.split('/').slice(0, specifier.startsWith('@') ? 2 : 1).join('/');

/** Every project file loaded when `entry` runs. */
function loadedBy(entry) {
  const seen = new Set();
  const visit = (file) => {
    if (seen.has(file)) return;
    seen.add(file);
    for (const specifier of imports(file)) {
      if (specifier.startsWith('.')) visit(path.posix.join(path.posix.dirname(file), specifier));
    }
  };
  visit(entry);
  return [...seen].sort();
}

test('the command line and the server load Node built-ins and project files only', () => {
  // A package imported here works in a clone, where node_modules exists, and
  // breaks for everyone who installed the program, where it does not.
  const loaded = loadedBy('bin/txted.js');
  assert.ok(loaded.includes('server/routes.js') && loaded.includes('src/text/comments.js'), 'the walk must reach the server and the shared parser');
  const offenders = loaded.flatMap((file) => imports(file).filter(isPackage).map((specifier) => `${file} imports ${specifier}`));
  assert.deepEqual(offenders, []);
  assert.deepEqual(pkg.dependencies ?? {}, {}, 'packages are bundled into dist/ at build time: declare them under devDependencies');
});

test('the packages the page imports are exactly the declared ones', () => {
  // Undeclared: it builds here because another package happens to install it,
  // and fails elsewhere. Declared but unused: a download nobody needs.
  const pageFiles = fs.readdirSync(path.join(ROOT, 'src'), { recursive: true }).filter((name) => name.endsWith('.js')).map((name) => `src/${name}`);
  const used = [...new Set(pageFiles.flatMap(imports).filter(isPackage).map(packageName))].sort();
  assert.deepEqual([...used, ...BUILD_TOOLS].sort(), declared);
});

test('package-lock.json pins what package.json declares', () => {
  // `npm ci` refuses a lock file that disagrees; this says so before a push.
  const lock = JSON.parse(read('package-lock.json'));
  assert.deepEqual(lock.packages[''].devDependencies, pkg.devDependencies);
  assert.deepEqual(lock.packages[''].dependencies ?? {}, {});
  for (const name of declared) {
    const locked = lock.packages[`node_modules/${name}`];
    assert.ok(locked?.version && locked.integrity, `${name} has no pinned version and checksum in package-lock.json`);
  }
});

test('an installed copy contains every file the program loads', () => {
  // Only the folders under "files" are installed by `npm install -g`.
  const shipped = pkg.files.map((entry) => entry.replace(/\/$/, ''));
  const missing = loadedBy('bin/txted.js').filter((file) => !shipped.includes(file.split('/')[0]));
  assert.deepEqual(missing, []);
  for (const folder of ['public', 'dist', 'macos']) assert.ok(shipped.includes(folder), `"files" must list ${folder}`);
  assert.equal(pkg.scripts.prepare, 'npm run build && sh macos/on-install.sh', 'dist/ is not in git: installing must build it, and on macOS Txted.app');
});

test('the README names the same packages and the same Node version', () => {
  const readme = read('README.md');
  const section = readme.split(/^## /m).find((part) => part.startsWith('Dependencies'));
  assert.ok(section, 'README.md has no "Dependencies" section');
  const listed = [...section.matchAll(/^\| `([^`]+)` \|/gm)].map((match) => match[1]).sort();
  assert.deepEqual(listed, declared);
  const node = pkg.engines.node.match(/^>=([\d.]+)$/)[1];
  assert.match(readme, new RegExp(`Node ${node.replace('.', '\\.')} or later`));
  assert.match(read('.npmrc'), /^engine-strict=true$/m, 'without it npm only warns about an unsupported Node');
});
