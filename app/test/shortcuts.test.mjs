import assert from 'node:assert/strict';
import test from 'node:test';
import { SHORTCUTS, TAB_KEYS, isTyping } from '../js/shortcuts.js';

const el = (tagName, extra = {}) => ({ tagName, ...extra });

test('typing in a box is not a shortcut', () => {
  assert.equal(isTyping(el('INPUT', { type: 'search' })), true);
  assert.equal(isTyping(el('INPUT')), true);
  assert.equal(isTyping(el('TEXTAREA')), true);
  assert.equal(isTyping(el('SELECT')), true);
  assert.equal(isTyping(el('DIV', { isContentEditable: true })), true);
  assert.equal(isTyping(el('INPUT', { type: 'checkbox' })), false);
  assert.equal(isTyping(el('BUTTON')), false);
  assert.equal(isTyping(null), false);
});

test('the number keys are listed in the help and match the tab bar order', () => {
  assert.deepEqual(Object.values(TAB_KEYS), ['shop', 'collection', 'settings']);
  for (const key of Object.keys(TAB_KEYS)) assert.ok(SHORTCUTS.some(([k]) => k === key), `help lists ${key}`);
});
