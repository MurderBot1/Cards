import assert from 'node:assert/strict';
import { test } from 'node:test';
import { copiesSuffix, totalCopies } from '../js/totalCopies.js';

test('copies add up the quantities', () => {
  assert.equal(totalCopies([{ quantity: 3 }, { quantity: 1 }, { quantity: 2.9 }, { quantity: -4 }, {}, null]), 6);
  assert.equal(totalCopies(null), 0);
});

test('the suffix only shows when it adds something', () => {
  assert.equal(copiesSuffix([{ quantity: 1 }, { quantity: 1 }]), '');
  assert.equal(copiesSuffix([{ quantity: 3 }, { quantity: 1 }]), ' · 4 copies');
  assert.equal(copiesSuffix([]), '');
});
