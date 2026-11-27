// User settings: defaults, validation, load and save of <home>/config.json.
// Every setting is validated here and nowhere else. An invalid config is an
// error that names the offending key; it is never replaced by a default.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { commentProblem } from '../src/comments.js';
import { FILE_TYPES } from '../src/filetypes.js';

/** State directory: config, server info, log, history. Override with TXTED_HOME. */
export function txtedHome() {
  return process.env.TXTED_HOME || path.join(os.homedir(), '.txted');
}

export const CONFIG_VERSION = 1;

const DEFAULT_CONFIG = {
  version: CONFIG_VERSION,
  syntax: {
    md: { open: '{{ ', mid: ' [[', close: ']] }}', balanced: false },
    tex: { open: '\\cmt{', mid: '}{', close: '}', balanced: true },
  },
  categories: [
    { tag: 'fix', color: '#e5484d' },
    { tag: '?', color: '#3b82f6' },
    { tag: 'note', color: '#d9a400' },
  ],
  keys: { comment: 'Mod-k', toggleRaw: 'Mod-Shift-e', removeComment: 'Mod-Shift-k' },
};

export function defaultConfig() {
  return structuredClone(DEFAULT_CONFIG);
}

function fail(where, problem, value) {
  const got = value === undefined ? '' : ` (got ${JSON.stringify(value)})`;
  throw new Error(`${where} ${problem}${got}`);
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

function checkSyntax(syntax, where) {
  checkObject(syntax, ['open', 'mid', 'close', 'balanced'], where);
  for (const name of ['open', 'mid', 'close']) checkString(syntax[name], `${where}.${name}`);
  if (typeof syntax.balanced !== 'boolean') fail(`${where}.balanced`, 'must be true or false', syntax.balanced);
  // Delimiters that cannot be told apart would write comments nobody can read back.
  if (commentProblem('sample text', 'tag', 'sample comment', syntax)) {
    fail(where, 'is ambiguous: a comment written with these delimiters cannot be read back');
  }
}

function checkCategories(categories, where) {
  if (!Array.isArray(categories) || categories.length === 0) fail(where, 'must be a non-empty list', categories);
  const seen = new Set();
  categories.forEach((category, i) => {
    const at = `${where}[${i}]`;
    checkObject(category, ['tag', 'color'], at);
    checkString(category.tag, `${at}.tag`);
    if (/[\s:]/.test(category.tag)) fail(`${at}.tag`, 'must not contain spaces or ":"', category.tag);
    if (seen.has(category.tag)) fail(`${at}.tag`, 'is used twice', category.tag);
    seen.add(category.tag);
    if (typeof category.color !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(category.color)) {
      fail(`${at}.color`, 'must be a hex color like #e5484d', category.color);
    }
  });
}

/** Throws an Error naming the first invalid setting. Returns the config unchanged. */
export function validateConfig(config) {
  checkObject(config, ['version', 'syntax', 'categories', 'keys'], 'config');
  if (config.version !== CONFIG_VERSION) fail('config.version', `must be ${CONFIG_VERSION}`, config.version);
  checkObject(config.syntax, FILE_TYPES, 'config.syntax');
  for (const type of FILE_TYPES) checkSyntax(config.syntax[type], `config.syntax.${type}`);
  checkCategories(config.categories, 'config.categories');
  checkObject(config.keys, ['comment', 'toggleRaw', 'removeComment'], 'config.keys');
  for (const [name, key] of Object.entries(config.keys)) {
    checkString(key, `config.keys.${name}`);
    if (/\s/.test(key)) fail(`config.keys.${name}`, 'must be a key name like Mod-k, without spaces', key);
  }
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
