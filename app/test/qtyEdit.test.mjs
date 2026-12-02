import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseQuantity } from '../js/qtyEdit.js';

test('typed quantities are whole numbers within the limits', () => {
  assert.equal(parseQuantity('12'), 12);
  assert.equal(parseQuantity(' 7 '), 7);
  assert.equal(parseQuantity('0'), 0);
  assert.equal(parseQuantity('5000'), 999);
  assert.equal(parseQuantity('3', 1, 10), 3);
  assert.equal(parseQuantity('0', 1, 10), 1);
  for (const bad of ['', 'abc', '-3', '2.5', '1e3']) assert.equal(parseQuantity(bad), null, bad);
});
