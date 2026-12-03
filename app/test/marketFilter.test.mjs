import assert from 'node:assert/strict';
import { test } from 'node:test';
import { activeCount, applyFilters, defaultFilters } from '../js/marketFilter.js';

const cards = [
  { id: 'a', name: 'Forest', game: 'mtg' },
  { id: 'b', name: 'Bulbasaur', game: 'pokemon' },
  { id: 'c', name: 'Blue-Eyes', game: 'yugioh' },
  { id: 'd', name: 'Elf', game: 'mtg' },
];
const prices = { a: { fromCents: 500 }, b: { fromCents: 100 }, d: { fromCents: 900 } };
const ids = (list) => list.map((c) => c.id).join('');

test('no filters keeps everything in order', () => {
  assert.equal(ids(applyFilters(cards, prices, defaultFilters())), 'abcd');
  assert.equal(activeCount(defaultFilters()), 0);
});

test('filters by game and by "for sale"', () => {
  assert.equal(ids(applyFilters(cards, prices, { ...defaultFilters(), game: 'mtg' })), 'ad');
  assert.equal(ids(applyFilters(cards, prices, { ...defaultFilters(), forSale: true })), 'abd');
  assert.equal(ids(applyFilters(cards, prices, { ...defaultFilters(), game: 'yugioh', forSale: true })), '');
  assert.equal(activeCount({ game: 'mtg', forSale: true, sort: 'low' }), 3);
});

test('sorts by price with unsold cards last, and by name', () => {
  assert.equal(ids(applyFilters(cards, prices, { ...defaultFilters(), sort: 'low' })), 'badc');
  assert.equal(ids(applyFilters(cards, prices, { ...defaultFilters(), sort: 'high' })), 'dabc');
  assert.equal(ids(applyFilters(cards, prices, { ...defaultFilters(), sort: 'name' })), 'cbda');
});

import { hasOfferFilters, offerParams, priceToCents } from '../js/marketFilter.js';

test('prices typed by a person become cents', () => {
  assert.equal(priceToCents('12.5'), 1250);
  assert.equal(priceToCents('$1,234.56'), 123456);
  assert.equal(priceToCents(' 3 '), 300);
  for (const bad of ['', 'abc', '-1', '1.234', null, undefined]) assert.equal(priceToCents(bad), null, String(bad));
});

test('offer filters become the Worker query, and count as filters', () => {
  assert.deepEqual(offerParams(defaultFilters()), {});
  assert.equal(hasOfferFilters(defaultFilters()), false);
  const f = { ...defaultFilters(), condition: 'Near Mint', foil: 'plain', language: 'Japanese', min: '5', max: '20.50' };
  assert.deepEqual(offerParams(f), { condition: 'Near Mint', foil: 0, language: 'Japanese', minCents: 500, maxCents: 2050 });
  assert.deepEqual(offerParams({ ...defaultFilters(), foil: 'foil', max: 'lots' }), { foil: 1 });
  assert.equal(activeCount(f), 5);
});

test('with an offer filter, a card shows only when a matching offer gave it a price', () => {
  const f = { ...defaultFilters(), condition: 'Near Mint' };
  assert.equal(ids(applyFilters(cards, prices, f)), 'abd');
});
