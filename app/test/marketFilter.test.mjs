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
