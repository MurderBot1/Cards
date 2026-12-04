import assert from 'node:assert/strict';
import { test } from 'node:test';
import { alsoIn, alsoInText } from '../js/alsoIn.js';

const bolt = { name: 'Lightning Bolt', game: 'mtg' };
const lists = [
  { id: '1', name: 'Mine', kind: 'collection', cards: [{ name: 'lightning bolt', game: 'mtg', quantity: 2 }] },
  { id: '2', name: 'Burn', kind: 'deck', cards: [{ name: 'Lightning Bolt', game: 'mtg', quantity: 4 }, { name: 'Lightning Bolt', game: 'mtg', quantity: 1 }] },
  { id: '3', name: 'Other', kind: 'wishlist', cards: [{ name: 'Lightning Bolt', game: 'pokemon', quantity: 3 }, { name: 'Sol Ring', game: 'mtg', quantity: 1 }] },
  { id: '4', name: 'Empty', cards: [] },
];

test('other lists with the same card, biggest first, ignoring case and other games', () => {
  const found = alsoIn(bolt, lists, '1');
  assert.deepEqual(found.map((f) => [f.name, f.copies]), [['Burn', 5]]);
  assert.deepEqual(alsoIn(bolt, lists, '9').map((f) => f.name), ['Burn', 'Mine']);
});
test('the text', () => {
  assert.equal(alsoInText(alsoIn(bolt, lists, '3')), 'Also in: Burn × 5, Mine × 2');
  assert.equal(alsoInText([]), '');
});
