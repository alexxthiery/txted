import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { defaultConfig, validateConfig, loadConfig, saveConfig, configFile } from '../server/config.js';
import { formatComment } from '../src/comments.js';
import { tempDir } from './helpers.js';

test('defaults are valid and write the documented comment syntax', () => {
  // docs/comment-format.md promises these exact forms.
  const config = validateConfig(defaultConfig());
  assert.equal(formatComment('some text', 'fix', 'tighten', config.syntax.md), '{{ some text [[fix: tighten]] }}');
  assert.equal(formatComment('some text', 'fix', 'tighten', config.syntax.tex), '\\cmt{some text}{fix: tighten}');
  assert.deepEqual(config.categories.map((c) => c.tag), ['fix', '?', 'note']);
});

test('every invalid setting is rejected with a message naming its key', () => {
  // A config error must point at the setting to fix, not just say "invalid".
  const cases = [
    [(c) => { c.version = 2; }, /config\.version must be 1 \(got 2\)/],
    [(c) => { c.theme = 'dark'; }, /config\.theme is not a known setting/],
    [(c) => { delete c.keys; }, /config\.keys is missing/],
    [(c) => { c.syntax.md.open = ''; }, /config\.syntax\.md\.open must be a non-empty string \(got ""\)/],
    [(c) => { c.syntax.tex.balanced = 'yes'; }, /config\.syntax\.tex\.balanced must be true or false/],
    [(c) => { delete c.syntax.tex; }, /config\.syntax\.tex is missing/],
    [(c) => { c.syntax.md.extra = 1; }, /config\.syntax\.md\.extra is not a known setting/],
    // ":" also separates tag from comment, so it cannot close a comment.
    [(c) => { c.syntax.md.close = ':'; }, /config\.syntax\.md is ambiguous/],
    [(c) => { c.categories = []; }, /config\.categories must be a non-empty list/],
    [(c) => { c.categories[1].color = 'red'; }, /config\.categories\[1\]\.color must be a hex color like #e5484d \(got "red"\)/],
    [(c) => { c.categories[2].tag = 'a:b'; }, /config\.categories\[2\]\.tag must not contain spaces or ":"/],
    [(c) => { c.categories[1].tag = 'fix'; }, /config\.categories\[1\]\.tag is used twice/],
    [(c) => { c.keys.comment = 'Cmd K'; }, /config\.keys\.comment must be a key name/],
    [(c) => { c.keys.toggleRaw = 7; }, /config\.keys\.toggleRaw must be a non-empty string/],
  ];
  for (const [breakIt, message] of cases) {
    const config = defaultConfig();
    breakIt(config);
    assert.throws(() => validateConfig(config), message);
  }
});

test('loadConfig: missing file gives defaults, a partial file overrides only what it sets', (t) => {
  const home = tempDir(t);
  assert.deepEqual(loadConfig(home), defaultConfig());

  const categories = [{ tag: 'todo', color: '#112233' }];
  fs.writeFileSync(configFile(home), JSON.stringify({ categories }));
  const loaded = loadConfig(home);
  assert.deepEqual(loaded.categories, categories);
  assert.deepEqual(loaded.syntax, defaultConfig().syntax);
});

test('loadConfig: a broken file is an error naming the file and the problem', (t) => {
  // Falling back to defaults here would silently discard the user's settings.
  const home = tempDir(t);
  const file = configFile(home);
  const fileName = new RegExp(path.basename(file).replace('.', '\\.'));

  fs.writeFileSync(file, '{ "categories": [ }');
  assert.throws(() => loadConfig(home), /not valid JSON/);
  assert.throws(() => loadConfig(home), fileName);

  fs.writeFileSync(file, JSON.stringify({ categories: [{ tag: 'fix', color: 'blue' }] }));
  assert.throws(() => loadConfig(home), /config\.json: config\.categories\[0\]\.color must be a hex color/);

  fs.writeFileSync(file, '[1, 2]');
  assert.throws(() => loadConfig(home), /config must be an object/);
});

test('saveConfig: what is saved is what is loaded; an invalid config writes nothing', (t) => {
  const home = path.join(tempDir(t), 'not-created-yet');
  const invalid = defaultConfig();
  invalid.categories[0].color = '#12';
  assert.throws(() => saveConfig(home, invalid), /config\.categories\[0\]\.color/);
  assert.equal(fs.existsSync(configFile(home)), false);

  const config = defaultConfig();
  config.syntax.md = { open: '<<', mid: '||', close: '>>', balanced: false };
  config.categories.push({ tag: 'style', color: '#00aa55' });
  config.keys.comment = 'Mod-Shift-m';
  saveConfig(home, config);
  assert.deepEqual(loadConfig(home), config);
});
