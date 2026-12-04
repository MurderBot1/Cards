import assert from 'node:assert/strict';
import { test } from 'node:test';
import { topCards } from '../js/topCards.js';

const prices = { a: 1, b: 10, c: null, d: 4 };
const priceOf = (c) => prices[c.name];
const card = (name, quantity = 1) => ({ name, quantity });

test('ranks by price times copies and counts the unpriced', () => {
  const r = topCards([card('a', 5), card('b'), card('c'), card('d', 3)], priceOf);
  assert.deepEqual(r.top.map((t) => [t.card.name, t.total]), [['d', 12], ['b', 10], ['a', 5]]);
  assert.equal(r.unpriced, 1);
});
test('keeps only the limit', () => {
  assert.equal(topCards([card('a'), card('b'), card('d')], priceOf, 2).top.length, 2);
});
test('an empty list gives nothing', () => {
  assert.deepEqual(topCards([], priceOf), { top: [], unpriced: 0 });
});
