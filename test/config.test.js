import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { defaultConfig, validateConfig, loadConfig, saveConfig, configFile } from '../server/config.js';
import { formatComment } from '../src/text/comments.js';
import { tempDir } from './helpers.js';

test('defaults are valid and write the documented comment syntax', () => {
  // docs/comment-format.md promises these exact forms.
  const config = validateConfig(defaultConfig());
  assert.equal(formatComment('some text', 'tighten', config.syntax.md), '{{ some text [[tighten]] }}');
  assert.equal(formatComment('some text', 'tighten', config.syntax.tex), '\\cmt{some text}{tighten}');
  assert.match(config.color, /^#[0-9a-f]{6}$/);
  assert.deepEqual(config.lineWidth, { source: 105, preview: 72 });
});

test('every invalid setting is rejected with a message naming its key', () => {
  // A config error must point at the setting to fix, not just say "invalid".
  const cases = [
    [(c) => { c.version = 1; }, /config\.version must be 2 \(got 1\)/],
    [(c) => { c.theme = 'dark'; }, /config\.theme is not a known setting/],
    [(c) => { delete c.keys; }, /config\.keys is missing/],
    [(c) => { c.syntax.md.open = ''; }, /config\.syntax\.md\.open must be a non-empty string \(got ""\)/],
    [(c) => { c.syntax.tex.balanced = 'yes'; }, /config\.syntax\.tex\.balanced must be true or false/],
    [(c) => { delete c.syntax.tex; }, /config\.syntax\.tex is missing/],
    [(c) => { c.syntax.md.extra = 1; }, /config\.syntax\.md\.extra is not a known setting/],
    // A delimiter that occurs in ordinary words would cut every comment short.
    [(c) => { c.syntax.md.mid = 'e'; }, /config\.syntax\.md is ambiguous/],
    // A file says its syntax in a line that shows a comment on TEXT and COMMENT: these could not be said.
    [(c) => { c.syntax.md.open = '<<TEXT '; }, /config\.syntax\.md must be on one line, without the words TEXT and COMMENT/],
    [(c) => { c.syntax.tex.close = '}\n'; }, /config\.syntax\.tex must be on one line/],
    [(c) => { c.color = 'red'; }, /config\.color must be a hex color like #d9a400 \(got "red"\)/],
    [(c) => { c.color = '#12'; }, /config\.color must be a hex color/],
    [(c) => { delete c.color; }, /config\.color is missing/],
    // Line widths are numbers of characters; a typo must not give a one-word-wide or endless line.
    [(c) => { c.lineWidth.preview = 5; }, /config\.lineWidth\.preview must be a whole number from 30 to 300 \(got 5\)/],
    [(c) => { c.lineWidth.source = 1000; }, /config\.lineWidth\.source must be a whole number from 30 to 300/],
    [(c) => { c.lineWidth.source = 80.5; }, /config\.lineWidth\.source must be a whole number/],
    [(c) => { c.lineWidth.preview = '72'; }, /config\.lineWidth\.preview must be a whole number/],
    [(c) => { delete c.lineWidth.preview; }, /config\.lineWidth\.preview is missing/],
    [(c) => { c.lineWidth.columns = 2; }, /config\.lineWidth\.columns is not a known setting/],
    // Each of these would make CodeMirror throw, or never fire, in the page.
    [(c) => { c.keys.comment = 'Cmd K'; }, /config\.keys\.comment must be a shortcut like Mod-k/],
    [(c) => { c.keys.comment = 'Cmd+K'; }, /config\.keys\.comment must be a shortcut like Mod-k .*\(got "Cmd\+K"\)/],
    [(c) => { c.keys.removeComment = 'Command-k'; }, /config\.keys\.removeComment must be a shortcut/],
    [(c) => { c.keys.toggleRaw = 'Mod-Shift-'; }, /config\.keys\.toggleRaw must be a shortcut/],
    [(c) => { c.keys.toggleRaw = 7; }, /config\.keys\.toggleRaw must be a non-empty string/],
  ];
  for (const [breakIt, message] of cases) {
    const config = defaultConfig();
    breakIt(config);
    assert.throws(() => validateConfig(config), message);
  }
});

test('usual shortcut notations are accepted', () => {
  for (const key of ['Mod-k', 'Mod-Shift-e', 'Ctrl-Alt-Enter', 'F5', 'Shift-ArrowUp', 'Cmd-/']) {
    const config = defaultConfig();
    config.keys.comment = key;
    assert.doesNotThrow(() => validateConfig(config), key);
  }
});

test('loadConfig: missing file gives defaults, a partial file overrides only what it sets', (t) => {
  const home = tempDir(t);
  assert.deepEqual(loadConfig(home), defaultConfig());

  fs.writeFileSync(configFile(home), JSON.stringify({ color: '#112233' }));
  const loaded = loadConfig(home);
  assert.equal(loaded.color, '#112233');
  assert.deepEqual(loaded.syntax, defaultConfig().syntax);
});

test('loadConfig: a broken file is an error naming the file and the problem', (t) => {
  // Falling back to defaults here would silently discard the user's settings.
  const home = tempDir(t);
  const file = configFile(home);
  const fileName = new RegExp(path.basename(file).replace('.', '\\.'));

  fs.writeFileSync(file, '{ "color": [ }');
  assert.throws(() => loadConfig(home), /not valid JSON/);
  assert.throws(() => loadConfig(home), fileName);

  fs.writeFileSync(file, JSON.stringify({ color: 'blue' }));
  assert.throws(() => loadConfig(home), /config\.json: config\.color must be a hex color/);

  fs.writeFileSync(file, '[1, 2]');
  assert.throws(() => loadConfig(home), /config must be an object/);
});

test('saveConfig: what is saved is what is loaded; an invalid config writes nothing', (t) => {
  const home = path.join(tempDir(t), 'not-created-yet');
  const invalid = defaultConfig();
  invalid.color = '#12';
  assert.throws(() => saveConfig(home, invalid), /config\.color/);
  assert.equal(fs.existsSync(configFile(home)), false);

  const config = defaultConfig();
  config.syntax.md = { open: '<<', mid: '||', close: '>>', balanced: false };
  config.color = '#00aa55';
  config.lineWidth = { source: 90, preview: 60 };
  config.keys.comment = 'Mod-Shift-m';
  saveConfig(home, config);
  assert.deepEqual(loadConfig(home), config);
});
