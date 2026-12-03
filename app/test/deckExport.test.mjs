import assert from 'node:assert/strict';
import { test } from 'node:test';
import { deckTextFileName, exportArchidekt, exportMoxfield } from '../js/deckExport.js';
import { importPreview } from '../js/importMatch.js';

const deck = {
  name: 'Atraxa: Superfriends',
  cards: [
    { name: 'Atraxa, Praetors\' Voice', game: 'mtg', set: 'c16', number: '28', quantity: 1, commander: true },
    { name: 'Sol Ring', game: 'mtg', set: 'CMR', number: '472', quantity: 1, foil: true },
    { name: 'Island', game: 'mtg', set: '', quantity: 20 },
    { name: 'Pikachu', game: 'pokemon', set: 'BS', quantity: 2 },
    { name: 'Gone', game: 'mtg', quantity: 0 },
  ],
};

test('Moxfield text puts commanders first and marks foils', () => {
  const { text, skipped } = exportMoxfield(deck);
  assert.equal(text, "1 Atraxa, Praetors' Voice (C16) 28\n\n1 Sol Ring (CMR) 472 *F*\n20 Island\n");
  assert.equal(skipped, 2, 'the Pokémon cards are left out');
});

test('Archidekt text tags the commander and writes set codes in lower case', () => {
  const { text } = exportArchidekt(deck);
  assert.equal(text, "1x Atraxa, Praetors' Voice (c16) 28 [Commander{top}]\n1x Sol Ring (cmr) 472 *F*\n20x Island\n");
});

test('an empty or non-Magic list gives no text, and file names are safe', () => {
  assert.equal(exportMoxfield({ cards: [{ name: 'Pikachu', game: 'pokemon', quantity: 1 }] }).text, '');
  assert.equal(exportArchidekt({ cards: [] }).text, '');
  assert.equal(deckTextFileName(deck.name), 'Atraxa Superfriends.txt');
  assert.equal(deckTextFileName(''), 'Binder deck.txt');
});

test('the import preview flags Magic rows that were not found', () => {
  const rows = [{ name: 'Sol Ring', setCode: 'cmr', quantity: 1 }, { name: 'Soll Ringg', setCode: '', setName: 'Commander Legends', quantity: 2 }, { name: 'Pikachu', quantity: 1 }];
  const matches = new Map([[0, { id: 'mtg-1' }]]);
  const p = importPreview(rows, matches, [0, 1]);
  assert.equal(p.total, 3);
  assert.equal(p.matched, 1);
  assert.deepEqual(p.unmatched, [{ index: 1, name: 'Soll Ringg', set: 'Commander Legends', quantity: 2 }]);
  assert.deepEqual(importPreview(rows, new Map([[0, {}], [1, {}]]), [0, 1]).unmatched, []);
});
