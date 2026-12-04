import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rarityCounts, rarityLine } from '../js/rarityCounts.js';

const c = (rarity, quantity = 1) => ({ rarity, quantity });
test('counts copies per rarity in the usual order', () => {
  assert.equal(rarityLine([c('Rare', 2), c('Common', 5), c('common'), c('Mythic', 1)]), 'Common 6 · Rare 2 · Mythic 1');
});
test('unknown rarities follow, alphabetical; blanks are left out', () => {
  assert.equal(rarityLine([c('Zeta'), c('Alpha'), c(''), c(undefined), c('Rare')]), 'Rare 1 · Alpha 1 · Zeta 1');
});
test('nothing gives an empty line', () => {
  assert.equal(rarityLine([]), '');
  assert.deepEqual(rarityCounts([c('Rare', 0)]), []);
});
