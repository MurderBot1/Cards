import assert from 'node:assert/strict';
import { test } from 'node:test';
import { defaultFilters } from '../js/marketFilter.js';
import { loadFilters, parseFilters, saveFilters } from '../js/marketFilter.js';

test('saved filters come back', () => {
  const data = {};
  const storage = { getItem: (k) => (k in data ? data[k] : null), setItem: (k, v) => { data[k] = v; } };
  const f = { ...defaultFilters(), game: 'mtg', forSale: true, sort: 'low', condition: 'Near Mint', max: '5' };
  saveFilters(f, storage);
  assert.deepEqual(loadFilters(storage), f);
});
test('junk falls back to the defaults field by field', () => {
  assert.deepEqual(parseFilters('nope'), defaultFilters());
  assert.deepEqual(parseFilters(null), defaultFilters());
  const odd = parseFilters(JSON.stringify({ game: 5, forSale: 'yes', sort: 'sideways', condition: 'Damaged', extra: 1 }));
  assert.deepEqual(odd, { ...defaultFilters(), condition: 'Damaged' });
});
test('a storage that throws gives the defaults', () => {
  assert.deepEqual(loadFilters({ getItem() { throw new Error('x'); } }), defaultFilters());
});
