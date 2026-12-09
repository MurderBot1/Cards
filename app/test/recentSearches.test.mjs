import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addRecent, loadRecent, parseRecent, saveRecent } from '../js/recentSearches.js';

test('the newest search goes first and a repeat moves up instead of doubling', () => {
  assert.deepEqual(addRecent(['bolt', 'sol ring'], 'Sol  Ring'), ['Sol Ring', 'bolt']);
  assert.deepEqual(addRecent([], 'a'), []);
  assert.deepEqual(addRecent(['x1', 'x2'], '  '), ['x1', 'x2']);
});

test('only the most recent few are kept', () => {
  let list = [];
  for (let i = 0; i < 12; i += 1) list = addRecent(list, `card ${i}`);
  assert.equal(list.length, 8);
  assert.equal(list[0], 'card 11');
});

test('a saved list that is not what was written reads as empty', () => {
  assert.deepEqual(parseRecent('nonsense'), []);
  assert.deepEqual(parseRecent('{"a":1}'), []);
  assert.deepEqual(parseRecent('["ok", 5, "", "fine"]'), ['ok', 'fine']);
});

test('saving and loading go through the storage given', () => {
  const store = new Map();
  const storage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, v) };
  saveRecent(['a card'], storage);
  assert.deepEqual(loadRecent(storage), ['a card']);
  assert.deepEqual(loadRecent({ getItem() { throw new Error('blocked'); } }), []);
});

test('a half-typed word is replaced by the full search, not kept beside it', () => {
  let list = addRecent([], 'pika');
  list = addRecent(list, 'pikac');
  list = addRecent(list, 'Pikachu');
  assert.deepEqual(list, ['Pikachu']);
  assert.deepEqual(addRecent(['energy'], 'pikachu'), ['pikachu', 'energy']);
});
