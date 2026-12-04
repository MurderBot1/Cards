import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MAX_FAV_SELLERS, favFirst, isFavSeller, parseFavSellers, toggleFavSeller } from '../js/favSellers.js';

test('stored names are cleaned up', () => {
  assert.deepEqual(parseFavSellers('["Ann","ann"," ",3,"Bob"]'), ['Ann', 'Bob']);
  for (const bad of [null, '', 'x', '{}', '5']) assert.deepEqual(parseFavSellers(bad), []);
  assert.equal(parseFavSellers(JSON.stringify(Array.from({ length: 80 }, (_, i) => `s${i}`))).length, MAX_FAV_SELLERS);
});

test('toggling adds, then removes, ignoring case', () => {
  const a = toggleFavSeller([], 'Ann');
  assert.deepEqual(a, ['Ann']);
  assert.equal(isFavSeller(a, 'ANN'), true);
  assert.deepEqual(toggleFavSeller(a, 'ann'), []);
  assert.deepEqual(a, ['Ann'], 'the input is not changed');
});

test('starred sellers come first, others keep their order', () => {
  const offers = [{ id: 1, seller: 'Zed' }, { id: 2, seller: 'Ann' }, { id: 3, seller: 'Bob' }, { id: 4, seller: 'ann' }];
  assert.deepEqual(favFirst(offers, ['Ann']).map((o) => o.id), [2, 4, 1, 3]);
  assert.deepEqual(favFirst(offers, []).map((o) => o.id), [1, 2, 3, 4]);
});
