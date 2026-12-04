import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sortOffers } from '../js/offerSort.js';

const o = (id, priceCents, condition, avg) => ({ id, priceCents, condition, sellerRating: avg ? { average: avg, count: 3 } : null });
const offers = [o('a', 500, 'Lightly Played', 4.5), o('b', 300, 'Heavily Played', null), o('c', 400, 'Near Mint', 4.9), o('d', 350, 'Near Mint', 4.1)];
const ids = (list) => list.map((x) => x.id).join('');

test('price: cheapest first', () => assert.equal(ids(sortOffers(offers, 'price')), 'bdca'));
test('condition: best first, then cheapest', () => assert.equal(ids(sortOffers(offers, 'condition')), 'dcab'));
test('rating: best first, unrated last', () => assert.equal(ids(sortOffers(offers, 'rating')), 'cadb'));
test('the input is not changed and an unknown key means price', () => {
  const copy = [...offers];
  assert.equal(ids(sortOffers(offers, '???')), 'bdca');
  assert.deepEqual(offers, copy);
});
