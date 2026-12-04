import assert from 'node:assert/strict';
import { test } from 'node:test';
import { listAsText } from '../js/listText.js';

test('writes a heading and one line per card', () => {
  const { text, copies } = listAsText({ name: 'My  Trades', cards: [
    { name: 'Lightning Bolt', set: 'm11', condition: 'Lightly Played', quantity: 4 },
    { name: 'Pikachu', set: 'BS', condition: 'Near Mint', foil: true, quantity: 1 },
    { name: 'Plain', quantity: 2 },
  ] });
  assert.equal(copies, 7);
  assert.equal(text, 'My Trades - 7 cards\n4x Lightning Bolt (M11) LP\n1x Pikachu (BS) foil\n2x Plain\n');
});

test('leaves out empty rows and the sideboard, and an empty list is no text', () => {
  const out = listAsText({ name: 'D', cards: [{ name: 'Main', quantity: 1 }, { name: 'Side', quantity: 3, board: 'side' }, { name: 'Gone', quantity: 0 }] });
  assert.equal(out.text, 'D - 1 card\n1x Main\n');
  assert.deepEqual(listAsText({ name: 'Empty', cards: [] }), { text: '', copies: 0 });
});
