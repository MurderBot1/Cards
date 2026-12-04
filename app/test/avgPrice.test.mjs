import assert from 'node:assert/strict';
import { test } from 'node:test';
import { averagePrice } from '../js/avgPrice.js';

const prices = { a: 1, b: 4, c: null };
const priceOf = (c) => prices[c.name];

test('the average counts every copy', () => {
  assert.equal(averagePrice([{ name: 'a', quantity: 3 }, { name: 'b', quantity: 1 }], priceOf), 7 / 4);
});
test('cards with no price are left out', () => {
  assert.equal(averagePrice([{ name: 'a', quantity: 2 }, { name: 'c', quantity: 9 }], priceOf), 1);
});
test('nothing priced gives null', () => {
  assert.equal(averagePrice([], priceOf), null);
  assert.equal(averagePrice([{ name: 'c', quantity: 1 }, { name: 'a', quantity: 0 }], priceOf), null);
});
