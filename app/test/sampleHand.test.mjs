import assert from 'node:assert/strict';
import { test } from 'node:test';
import { deal, drawOne, landCount, libraryOf, shuffle } from '../js/sampleHand.js';

const deck = [
  { id: 'a', name: 'Forest', quantity: 20 },
  { id: 'b', name: 'Bolt', quantity: 4 },
  { id: 'c', name: 'Side Card', quantity: 3, board: 'side' },
  { id: 'd', name: 'Maybe Card', quantity: 2, board: 'maybe' },
  { id: 'e', name: 'The Commander', quantity: 1, commander: true },
];

test('the library has a card per copy of the main deck, without the commander, sideboard or maybeboard', () => {
  const lib = libraryOf(deck);
  assert.equal(lib.length, 24);
  assert.ok(lib.every((c) => ['Forest', 'Bolt'].includes(c.name)));
});

test('shuffling keeps every card and does not change the original', () => {
  const lib = libraryOf(deck);
  const mixed = shuffle(lib, () => 0.3);
  assert.equal(mixed.length, lib.length);
  assert.equal(lib[0].name, 'Forest');
  assert.deepEqual(mixed.map((c) => c.name).sort(), lib.map((c) => c.name).sort());
});

test('a hand is seven cards, and each mulligan keeps one fewer', () => {
  assert.equal(deal(deck).hand.length, 7);
  assert.equal(deal(deck).library.length, 17);
  assert.equal(deal(deck, 2).hand.length, 5);
  assert.equal(deal(deck, 99).hand.length, 1);
});

test('a small deck deals what it has, and drawing past the end does nothing', () => {
  let game = deal([{ id: 'a', name: 'X', quantity: 2 }]);
  assert.equal(game.hand.length, 2);
  game = drawOne(game);
  assert.equal(game.hand.length, 2);
  const bigger = drawOne(deal(deck));
  assert.equal(bigger.hand.length, 8);
  assert.equal(bigger.library.length, 16);
});

test('lands in a hand are counted from the type line', () => {
  const hand = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
  const types = { a: 'Basic Land — Forest', b: 'Instant', c: 'Legendary Land' };
  assert.equal(landCount(hand, (c) => types[c.id]), 2);
});
