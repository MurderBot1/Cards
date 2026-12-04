import assert from 'node:assert/strict';
import { test } from 'node:test';
import { inStock, stockIds, stockText } from '../js/shopStock.js';

test('only cards with a catalog id that was not asked yet are asked', () => {
  const cards = [{ uid: 'a' }, { uid: 'b' }, { uid: 'a' }, { name: 'none' }, null, { uid: 'c' }];
  assert.deepEqual(stockIds(cards), ['a', 'b', 'c']);
  assert.deepEqual(stockIds(cards, new Set(['b'])), ['a', 'c']);
  assert.deepEqual(stockIds(null), []);
});

test('only ids with a seller and a price are kept', () => {
  assert.deepEqual(inStock({ a: { fromCents: 150, count: 2 }, b: { fromCents: 100, count: 0 }, c: null, d: { fromCents: 'x', count: 1 } }), { a: { fromCents: 150, count: 2 } });
  assert.deepEqual(inStock(null), {});
});

test('the text names the lowest price', () => {
  assert.equal(stockText({ fromCents: 150, count: 2 }, (n) => `$${n.toFixed(2)}`), 'In shop from $1.50');
  assert.equal(stockText(undefined, String), '');
});
