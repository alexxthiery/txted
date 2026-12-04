// User settings: defaults, validation, load and save of <home>/config.json.
// Every setting is validated here and nowhere else. An invalid config is an
// error that names the offending key; it is never replaced by a default.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { commentProblem } from '../src/text/comments.js';
import { FILE_TYPES } from '../src/text/filetypes.js';
import { DEFAULT_SYNTAX, declarationProblem } from '../src/text/filesyntax.js';
import { InvalidInput } from './errors.js';

/** State directory: config, server info, log, history. Override with TXTED_HOME. */
export function txtedHome() {
  return process.env.TXTED_HOME || path.join(os.homedir(), '.txted');
}

const CONFIG_VERSION = 2;

const DEFAULT_CONFIG = {
  version: CONFIG_VERSION,
  syntax: DEFAULT_SYNTAX, // for files that have no comments yet: a file with comments keeps its own (src/text/filesyntax.js)
  color: '#d9a400', // highlight and chip color of comments
  lineWidth: { source: 105, preview: 72 }, // widest line of text, in characters, in each pane
  keys: { comment: 'Mod-k', toggleRaw: 'Mod-Shift-e', removeComment: 'Mod-Shift-k' },
};

export function defaultConfig() {
  return structuredClone(DEFAULT_CONFIG);
}

function fail(where, problem, value) {
  const got = value === undefined ? '' : ` (got ${JSON.stringify(value)})`;
  throw new InvalidInput(`${where} ${problem}${got}`);
}

function checkObject(value, keys, where) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    fail(where, 'must be an object', value);
  }
  for (const key of Object.keys(value)) {
    if (!keys.includes(key)) fail(`${where}.${key}`, 'is not a known setting');
  }
  for (const key of keys) {
    if (!(key in value)) fail(`${where}.${key}`, 'is missing');
  }
}

function checkString(value, where) {
  if (typeof value !== 'string' || value.trim() === '') fail(where, 'must be a non-empty string', value);
}

function checkSyntax(syntax, where, type) {
  checkObject(syntax, ['open', 'mid', 'close', 'balanced'], where);
  for (const name of ['open', 'mid', 'close']) checkString(syntax[name], `${where}.${name}`);
  if (typeof syntax.balanced !== 'boolean') fail(`${where}.balanced`, 'must be true or false', syntax.balanced);
  // Delimiters that cannot be told apart would write comments nobody can read back.
  if (commentProblem('sample text', 'sample comment', syntax)) {
    fail(where, 'is ambiguous: a comment written with these delimiters cannot be read back');
  }
  // A file in another syntax than the default says so in a line; a syntax no line can say would be lost with the file.
  const unsayable = declarationProblem(syntax, type);
  if (unsayable) fail(where, unsayable);
}

// A shortcut in CodeMirror's notation: modifiers joined by "-", then one key.
// A name CodeMirror does not know would throw on every key press in the page.
const MODIFIER = /^(mod|cmd|meta|m|ctrl|control|c|alt|a|shift|s)$/i;
const KEY = /^(\S|[A-Z][A-Za-z0-9]+)$/; // one character, or a named key such as Enter, F5, ArrowUp

function checkKey(key, where) {
  checkString(key, where);
  const parts = key.split('-');
  const last = key.endsWith('-') && key.length > 1 ? '' : parts.pop(); // "Mod-" has no key
  if (!KEY.test(last) || !parts.every((part) => MODIFIER.test(part))) {
    fail(where, 'must be a shortcut like Mod-k or Mod-Shift-e (modifiers Mod, Ctrl, Alt, Shift, Cmd joined by "-", then one key)', key);
  }
}

/** Throws InvalidInput naming the first invalid setting. Returns the config unchanged. */
export function validateConfig(config) {
  checkObject(config, ['version', 'syntax', 'color', 'lineWidth', 'keys'], 'config');
  if (config.version !== CONFIG_VERSION) fail('config.version', `must be ${CONFIG_VERSION}`, config.version);
  checkObject(config.syntax, FILE_TYPES, 'config.syntax');
  for (const type of FILE_TYPES) checkSyntax(config.syntax[type], `config.syntax.${type}`, type);
  if (typeof config.color !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(config.color)) {
    fail('config.color', 'must be a hex color like #d9a400', config.color);
  }
  checkObject(config.lineWidth, ['source', 'preview'], 'config.lineWidth');
  for (const [pane, width] of Object.entries(config.lineWidth)) {
    if (!Number.isInteger(width) || width < 30 || width > 300) {
      fail(`config.lineWidth.${pane}`, 'must be a whole number from 30 to 300', width);
    }
  }
  checkObject(config.keys, ['comment', 'toggleRaw', 'removeComment'], 'config.keys');
  for (const [name, key] of Object.entries(config.keys)) checkKey(key, `config.keys.${name}`);
  return config;
}

export function configFile(home) {
  return path.join(home, 'config.json');
}

/**
 * Read the config. A missing file means defaults; top-level settings absent
 * from the file take their default; anything present must be valid.
 */
export function loadConfig(home) {
  const file = configFile(home);
  if (!fs.existsSync(file)) return defaultConfig();
  let stored;
  try {
    stored = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    throw new Error(`${file}: not valid JSON: ${error.message}`);
  }
  try {
    if (stored === null || typeof stored !== 'object' || Array.isArray(stored)) {
      fail('config', 'must be an object', stored);
    }
    return validateConfig({ ...defaultConfig(), ...stored });
  } catch (error) {
    throw new Error(`${file}: ${error.message}`);
  }
}

export function saveConfig(home, config) {
  validateConfig(config);
  fs.mkdirSync(home, { recursive: true });
  fs.writeFileSync(configFile(home), JSON.stringify(config, null, 2) + '\n');
}
