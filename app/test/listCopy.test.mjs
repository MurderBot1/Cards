import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cardsToCopy, copyName, deckMarks } from '../js/listCopy.js';

test('a copy gets a free name', () => {
  assert.equal(copyName('Burn', []), 'Burn (copy)');
  assert.equal(copyName('Burn', ['burn (copy)']), 'Burn (copy 2)');
  assert.equal(copyName('Burn', ['Burn (copy)', 'Burn (copy 2)']), 'Burn (copy 3)');
  assert.ok(copyName('x'.repeat(200), []).length <= 80);
});

test('cards are copied without ids or deck marks', () => {
  const out = cardsToCopy([{ id: 'a', name: 'Bolt', game: 'mtg', set: 'M11', rarity: 'Common', image: '', condition: 'Near Mint', quantity: 3, board: 'side', owned: 2, number: '5', foil: true }, { id: 'b', name: 'Gone', game: 'mtg', quantity: 0 }]);
  assert.deepEqual(out, [{ name: 'Bolt', game: 'mtg', set: 'M11', rarity: 'Common', image: '', condition: 'Near Mint', quantity: 3, number: '5', foil: true }]);
});

test('a deck copy carries over the sideboard, commander and owned marks', () => {
  const old = [
    { id: 'a', name: 'Bolt', game: 'mtg', set: 'M11', condition: 'Near Mint', quantity: 3, board: 'side', owned: 2 },
    { id: 'b', name: 'Atraxa', game: 'mtg', set: 'C16', condition: 'Near Mint', quantity: 1, commander: true },
    { id: 'c', name: 'Plain', game: 'mtg', set: 'M11', condition: 'Near Mint', quantity: 1 },
  ];
  const fresh = old.map((c, i) => ({ ...c, id: `n${i}`, board: undefined, commander: undefined, owned: undefined }));
  assert.deepEqual(deckMarks(old, fresh), [{ id: 'n0', board: 'side', owned: 2 }, { id: 'n1', commander: true }]);
});
