import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findRestored, restoreMarks, restorePayload } from '../js/undoRemove.js';

const card = { id: 'x', name: 'Bolt', game: 'mtg', set: 'M11', rarity: 'Common', image: '', condition: 'Near Mint', quantity: 0, number: '5', foil: true, board: 'side', owned: 2 };

test('the payload has the card without its id or deck marks, and the copies it had', () => {
  assert.deepEqual(restorePayload(card, 3), { name: 'Bolt', game: 'mtg', set: 'M11', rarity: 'Common', image: '', condition: 'Near Mint', number: '5', foil: true, quantity: 3 });
  assert.equal(restorePayload({ name: 'A', game: 'mtg' }, 0).quantity, 1);
});

test('only the marks that were set come back', () => {
  assert.deepEqual(restoreMarks(card), { board: 'side', owned: 2 });
  assert.deepEqual(restoreMarks({ commander: true }), { commander: true });
  assert.deepEqual(restoreMarks({ name: 'plain' }), {});
});

test('the restored row is found by name, set, finish and number', () => {
  const list = [{ id: 'a', name: 'Bolt', game: 'mtg', set: 'M11', condition: 'Near Mint', number: '5', foil: true }, { id: 'b', name: 'Bolt', game: 'mtg', set: 'M11', condition: 'Near Mint', number: '5' }];
  assert.equal(findRestored(list, card).id, 'a');
  assert.equal(findRestored([], card), null);
});
