import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pickTheme, otherTheme } from '../src/ui/theme.js';

test('pickTheme: the system setting decides until the user has chosen', () => {
  assert.equal(pickTheme(null, true), 'dark');
  assert.equal(pickTheme(null, false), 'light');
  assert.equal(pickTheme('', true), 'dark');
});

test('pickTheme: a choice made with the switch wins over the system setting', () => {
  assert.equal(pickTheme('light', true), 'light');
  assert.equal(pickTheme('dark', false), 'dark');
});

test('pickTheme: a stored value that is not a theme is ignored', () => {
  // localStorage can hold anything; the page must still come up readable.
  assert.equal(pickTheme('purple', false), 'light');
  assert.equal(pickTheme('purple', true), 'dark');
});

test('otherTheme is what the switch changes to', () => {
  assert.equal(otherTheme('light'), 'dark');
  assert.equal(otherTheme('dark'), 'light');
});
