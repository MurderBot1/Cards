import assert from 'node:assert/strict';
import { test } from 'node:test';
import { missingCards } from '../js/deckMissing.js';

const card = (id, name, quantity, owned) => ({ id, name, quantity, owned });

test('lists the cards that still need copies, in name order, with the cost', () => {
  const prices = { a: 2, b: 5 };
  const m = missingCards([card('b', 'Brainstorm', 4, 1), card('a', 'Ancestral', 2, 2), card('c', 'Counterspell', 1, 0), card('a2', 'Atraxa', 3)], (c) => (prices[c.id] === undefined ? null : prices[c.id]));
  assert.deepEqual(m.rows.map((r) => [r.card.name, r.missing]), [['Atraxa', 3], ['Brainstorm', 3], ['Counterspell', 1]]);
  assert.equal(m.copies, 7);
  assert.equal(m.cost, 15, '3 Brainstorms at 5');
  assert.equal(m.unpriced, 2);
});

test('a complete deck has nothing missing', () => {
  assert.deepEqual(missingCards([card('a', 'A', 2, 2), card('b', 'B', 1, 5)]).rows, []);
  assert.equal(missingCards([]).copies, 0);
});

import { wishlistCards } from '../js/deckMissing.js';

test('the missing copies become wishlist cards without the deck marks', () => {
  const m = missingCards([{ id: 'x', name: 'Sol Ring', game: 'mtg', set: 'CMR', rarity: 'Uncommon', image: '', condition: 'Near Mint', quantity: 3, owned: 1, board: 'side', commander: true, number: '472' }]);
  assert.deepEqual(wishlistCards(m), [{ name: 'Sol Ring', game: 'mtg', set: 'CMR', rarity: 'Uncommon', image: '', condition: 'Near Mint', quantity: 2, number: '472' }]);
  assert.deepEqual(wishlistCards(missingCards([])), []);
});
