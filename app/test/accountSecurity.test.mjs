import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { actionsFor } from '../js/reportsView.js';

test('a review report offers removing the review, never suspending the seller it is about', () => {
  assert.deepEqual(actionsFor({ kind: 'review', listing: null, review: { removed: false }, sellerSuspended: false }), ['remove-review', 'dismiss']);
});

test('the account and payout actions that need the password send it', () => {
  const shop = readFileSync(new URL('../js/shop.js', import.meta.url), 'utf8');
  for (const path of ['/seller/delete', '/seller/stripe']) assert.match(shop, new RegExp(`'${path}', \\{ token: getSession\\(\\)\\.token, body: \\{ password \\} \\}`));
});
