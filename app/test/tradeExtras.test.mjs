import assert from 'node:assert/strict';
import { test } from 'node:test';
import { tradeExtras, tradelistCards } from '../js/tradeExtras.js';

const card = (name, quantity, over = {}) => ({ id: name + quantity, name, game: 'mtg', set: 'M11', rarity: 'Common', image: '', condition: 'Near Mint', quantity, ...over });
const list = (kind, cards) => ({ id: kind, kind, name: kind, cards });

test('copies beyond a playset are extras, counted across collections', () => {
  const extras = tradeExtras([list('collection', [card('Lightning Bolt', 3)]), list('collection', [card('Lightning Bolt', 3), card('Opt', 2)])]);
  assert.deepEqual(extras.map((e) => [e.card.name, e.owned, e.keep, e.extra]), [['Lightning Bolt', 6, 4, 2]]);
});

test('a deck that wants more than a playset raises what is kept; basic lands are never extras', () => {
  const extras = tradeExtras([
    list('collection', [card('Relentless Rats', 30), card('Forest', 99), card('Sol Ring', 5)]),
    list('deck', [card('Relentless Rats', 25), card('Sol Ring', 1, { board: 'side' })]),
  ]);
  assert.deepEqual(extras.map((e) => [e.card.name, e.extra]), [['Relentless Rats', 5], ['Sol Ring', 1]]);
});

test('lists that are not collections do not count as owned, and the extras become tradelist cards', () => {
  assert.deepEqual(tradeExtras([list('wishlist', [card('X', 9)]), list('tradelist', [card('Y', 9)])]), []);
  const out = tradelistCards(tradeExtras([list('collection', [card('Bolt', 6, { number: '1' })])]));
  assert.deepEqual(out, [{ name: 'Bolt', game: 'mtg', set: 'M11', rarity: 'Common', image: '', condition: 'Near Mint', quantity: 2, number: '1' }]);
});
