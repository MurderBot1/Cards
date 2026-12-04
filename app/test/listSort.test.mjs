import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LIST_SORTS, sortLists } from '../js/listSort.js';

const lists = [
  { name: 'beta', updated: 5, cards: [{ quantity: 2 }] },
  { name: 'Alpha', updated: 9, cards: [{ quantity: 10 }] },
  { name: 'gamma', updated: 1, cards: [] },
];
const names = (l) => l.map((x) => x.name);

test('sorts by each mode and never changes the original', () => {
  assert.deepEqual(names(sortLists(lists, '')), ['beta', 'Alpha', 'gamma']);
  assert.deepEqual(names(sortLists(lists, 'recent')), ['Alpha', 'beta', 'gamma']);
  assert.deepEqual(names(sortLists(lists, 'name')), ['Alpha', 'beta', 'gamma']);
  assert.deepEqual(names(sortLists(lists, 'cards')), ['Alpha', 'beta', 'gamma']);
  assert.deepEqual(names(lists), ['beta', 'Alpha', 'gamma']);
  assert.deepEqual(names(sortLists(lists, 'bogus')), ['beta', 'Alpha', 'gamma']);
});

test('value order puts lists with no known worth last', () => {
  const worth = { beta: 50, Alpha: null, gamma: 10 };
  assert.deepEqual(names(sortLists(lists, 'value', (l) => worth[l.name])), ['beta', 'gamma', 'Alpha']);
});

test('the modes offered are unique', () => {
  assert.equal(new Set(LIST_SORTS.map((s) => s.value)).size, LIST_SORTS.length);
});
