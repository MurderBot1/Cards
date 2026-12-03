import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseNewCondition } from '../js/newCondition.js';

const C = ['Near Mint', 'Lightly Played', 'Damaged'];

test('a stored condition is used when it is one we know', () => {
  assert.equal(parseNewCondition('Damaged', C, 'Near Mint'), 'Damaged');
  for (const bad of [null, undefined, '', 'Mint', 5]) assert.equal(parseNewCondition(bad, C, 'Near Mint'), 'Near Mint');
});
