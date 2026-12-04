import assert from 'node:assert/strict';
import { test } from 'node:test';
import { keepPresent, toggle, toggleAll } from '../js/selection.js';

test('toggle ticks and unticks without changing the old set', () => {
  const a = new Set();
  const b = toggle(a, 1);
  assert.deepEqual([...b], [1]);
  assert.equal(a.size, 0);
  assert.equal(toggle(b, 1).size, 0);
});
test('toggleAll ticks everything, then clears', () => {
  const all = toggleAll(new Set([1]), [1, 2, 3]);
  assert.deepEqual([...all].sort(), [1, 2, 3]);
  assert.equal(toggleAll(all, [1, 2, 3]).size, 0);
  assert.equal(toggleAll(new Set(), []).size, 0);
});
test('keepPresent drops cards that are gone', () => {
  assert.deepEqual([...keepPresent(new Set([1, 2, 9]), [1, 2, 3])].sort(), [1, 2]);
});
