import assert from 'node:assert/strict';
import { test } from 'node:test';
import { copiesOf, deckCount, tileCount } from '../js/listCounts.js';

test('one copy each says just the cards', () => {
  assert.equal(tileCount([{ quantity: 1 }]), '1 card');
  assert.equal(tileCount([{ quantity: 1 }, { quantity: 1 }]), '2 cards');
  assert.equal(tileCount([]), '0 cards');
});
test('extra copies are counted too', () => {
  assert.equal(tileCount([{ quantity: 3 }, { quantity: 1 }]), '2 cards · 4 copies');
  assert.equal(tileCount([{ quantity: 4 }]), '1 card · 4 copies');
});
test('copiesOf ignores junk quantities', () => assert.equal(copiesOf([{ quantity: 2 }, {}, { quantity: 'x' }]), 2));

test('a deck counts copies, then how many are different, and the limit only when close to it', () => {
  const singles = (n) => Array.from({ length: n }, () => ({ quantity: 1 }));
  assert.equal(deckCount(Array.from({ length: 6 }, () => ({ quantity: 2 })), 150), '12 cards · 6 different');
  assert.equal(deckCount(singles(2), 150), '2 cards');
  assert.equal(deckCount([], 150), '0 cards');
  assert.equal(deckCount(singles(134), 150), '134 cards');
  assert.equal(deckCount(singles(135), 150), '135 cards · 135 of 150 different');
});
