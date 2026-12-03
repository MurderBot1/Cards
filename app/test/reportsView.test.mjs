import assert from 'node:assert/strict';
import test from 'node:test';
import { actionsFor } from '../js/reportsView.js';

test('what an admin can do with a report', () => {
  const listing = { kind: 'listing', listing: { status: 'active' }, sellerSuspended: false };
  assert.deepEqual(actionsFor(listing), ['remove-listing', 'suspend-seller', 'dismiss']);
  assert.deepEqual(actionsFor({ ...listing, listing: { status: 'removed' } }), ['suspend-seller', 'dismiss']);
  assert.deepEqual(actionsFor({ kind: 'seller', listing: null, sellerSuspended: false }), ['suspend-seller', 'dismiss']);
  assert.deepEqual(actionsFor({ ...listing, sellerSuspended: true }), ['remove-listing', 'dismiss']);
});
