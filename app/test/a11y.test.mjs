import assert from 'node:assert/strict';
import test from 'node:test';
import { trapTarget } from '../js/a11y.js';

test('Tab stays inside a dialog', () => {
  const [a, b, c] = ['a', 'b', 'c'];
  const items = [a, b, c];
  assert.equal(trapTarget(items, c, false), a, 'past the last wraps to the first');
  assert.equal(trapTarget(items, a, true), c, 'before the first wraps to the last');
  assert.equal(trapTarget(items, b, false), null, 'in the middle the browser moves on');
  assert.equal(trapTarget(items, 'outside', false), a, 'from outside it comes in');
  assert.equal(trapTarget(items, 'outside', true), c);
  assert.equal(trapTarget([], a, false), null);
});
