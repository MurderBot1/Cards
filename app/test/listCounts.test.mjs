import assert from 'node:assert/strict';
import { test } from 'node:test';
import { copiesOf, tileCount } from '../js/listCounts.js';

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
