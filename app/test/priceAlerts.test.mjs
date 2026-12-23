import assert from 'node:assert/strict';
import { test } from 'node:test';
import { acknowledge, alertKey, updateAlerts } from '../js/priceAlerts.js';

const card = { id: 'a', name: 'Bolt' };
const run = (state, price, stocked) => updateAlerts(state, [card], { keyOf: () => 'k', priceOf: () => price, stockedOf: () => stocked });

test('a drop of 10% and 50 cents is news; smaller ones and rises are not', () => {
  let r = run({}, 10);
  assert.equal(r.alerts.size, 0);
  assert.equal(run(r.state, 9.2).alerts.size, 0);
  assert.deepEqual(run(r.state, 8).alerts.get('k'), { drop: { from: 10, to: 8, percent: 20 } });
  r = run(r.state, 20);                    // a rise moves the starting point up
  assert.equal(run(r.state, 17).alerts.get('k').drop.from, 20);
  assert.equal(run(run({}, 1).state, 0.6).alerts.size, 0);   // 40%, but only pennies
});

test('a card that gains a seller is news; one already for sale when first seen is not', () => {
  assert.equal(run({}, null, true).alerts.size, 0);
  const without = run({}, null, false);
  assert.deepEqual(run(without.state, null, true).alerts.get('k'), { listed: true });
  assert.equal(run(without.state, null, undefined).alerts.size, 0);
});

test('news stays until seen, then starts again from today', () => {
  const first = run(run({}, 10, false).state, 8, true);
  assert.equal(run(first.state, 8, true).alerts.size, 1);
  const seen = acknowledge(first.state, 'k', 8, true);
  assert.equal(run(seen, 8, true).alerts.size, 0);
});

test('unknown prices change nothing, foils are followed apart, and removed cards are forgotten', () => {
  assert.equal(run(run({}, 10).state, null).state.k.ref, 10);
  assert.notEqual(alertKey({ foil: true }, () => 'x'), alertKey({}, () => 'x'));
  assert.deepEqual(updateAlerts({ gone: { ref: 1 } }, [], { keyOf: () => '', priceOf: () => null, stockedOf: () => undefined }).state, {});
});
