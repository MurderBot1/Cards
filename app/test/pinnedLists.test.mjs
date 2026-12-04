import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parsePinned, pinnedFirst, togglePinned } from '../js/pinnedLists.js';

test('stored ids are cleaned up', () => {
  assert.deepEqual(parsePinned('["a","a","",3,"b"]'), ['a', 'b']);
  for (const bad of [null, '', 'x', '{}', '7']) assert.deepEqual(parsePinned(bad), []);
});

test('toggling pins then unpins, without touching the input', () => {
  const a = togglePinned([], 'x');
  assert.deepEqual(a, ['x']);
  assert.deepEqual(togglePinned(a, 'x'), []);
  assert.deepEqual(a, ['x']);
});

test('pinned lists come first and keep their order', () => {
  const lists = [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }];
  assert.deepEqual(pinnedFirst(lists, ['c', 'b']).map((l) => l.id), ['b', 'c', 'a', 'd']);
  assert.deepEqual(pinnedFirst(lists, []).map((l) => l.id), ['a', 'b', 'c', 'd']);
  assert.deepEqual(pinnedFirst(null, ['a']), []);
});
