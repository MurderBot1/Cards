import assert from 'node:assert/strict';
import { test } from 'node:test';
import { printHtml, printSections } from '../js/printList.js';

const deck = { name: 'Burn <3', kind: 'deck', cards: [
  { name: 'Mountain', set: 'm11', quantity: 20 },
  { name: 'Atraxa', set: 'C16', quantity: 1, commander: true },
  { name: 'Bolt', set: 'M11', quantity: 4 },
  { name: 'Smash', quantity: 2, board: 'side' },
  { name: 'Maybe', quantity: 1, board: 'maybe' },
  { name: 'Gone', quantity: 0 },
] };

test('groups a deck into commander, main deck, sideboard and maybeboard, names in order', () => {
  const s = printSections(deck);
  assert.deepEqual(s.map((g) => [g.title, g.copies]), [['Commander', 1], ['Main deck', 24], ['Sideboard', 2], ['Maybeboard', 1]]);
  assert.deepEqual(s[1].rows.map((r) => r.name), ['Bolt', 'Mountain']);
  assert.equal(s[1].rows[1].set, 'M11');
});

test('a collection is one "Cards" group, and the page escapes names', () => {
  assert.deepEqual(printSections({ kind: 'collection', cards: [{ name: 'A', quantity: 1 }] }).map((g) => g.title), ['Cards']);
  const html = printHtml(deck);
  assert.ok(html.includes('Burn &lt;3'));
  assert.ok(html.includes('28 cards'));
});
