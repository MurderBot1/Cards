import assert from 'node:assert/strict';
import { test } from 'node:test';
import { binderStats } from '../js/binderStats.js';

const card = (name, quantity, over = {}) => ({ id: name, name, game: 'mtg', rarity: 'Common', quantity, ...over });
const lists = [
  { kind: 'collection', cards: [card('Bolt', 4), card('Sol Ring', 1, { rarity: 'Uncommon' }), card('Pikachu', 2, { game: 'pokemon', rarity: 'Rare' })] },
  { cards: [card('Bolt', 2)] },   // a list with no kind is a collection
  { kind: 'deck', cards: [card('Bolt', 4), card('Deck Only', 9)] },
  { kind: 'wishlist', cards: [card('Wish', 5)] },
];

test('counts cards, different cards and the split by game and rarity across collections only', () => {
  const s = binderStats(lists);
  assert.equal(s.lists, 2);
  assert.equal(s.copies, 9);
  assert.equal(s.different, 3);
  assert.deepEqual(s.byGame, [{ game: 'mtg', copies: 7 }, { game: 'pokemon', copies: 2 }]);
  assert.deepEqual(s.byRarity, [{ rarity: 'Common', copies: 6 }, { rarity: 'Rare', copies: 2 }, { rarity: 'Uncommon', copies: 1 }]);
  assert.equal(s.value, null);
  assert.deepEqual(s.top, []);
});

test('values the cards and picks the most valuable', () => {
  const prices = { Bolt: 2, 'Sol Ring': 30 };
  const s = binderStats(lists, (c) => (prices[c.name] === undefined ? null : prices[c.name]), 2);
  assert.equal(s.value.total, 4 * 2 + 30 + 2 * 2);
  assert.equal(s.value.unpriced, 1);
  assert.deepEqual(s.top.map((t) => [t.card.name, t.total]), [['Sol Ring', 30], ['Bolt', 8]]);
});

test('no collections is all zeros', () => {
  const s = binderStats([]);
  assert.deepEqual([s.lists, s.copies, s.different], [0, 0, 0]);
});
