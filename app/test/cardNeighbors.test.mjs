import assert from 'node:assert/strict';
import { test } from 'node:test';
import { neighbors } from '../js/cardNeighbors.js';

const list = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
test('a card in the middle has both neighbours', () => {
  const n = neighbors(list, { id: 'b' });
  assert.equal(n.prev.id, 'a');
  assert.equal(n.next.id, 'c');
});
test('the ends have only one', () => {
  assert.equal(neighbors(list, { id: 'a' }).prev, null);
  assert.equal(neighbors(list, { id: 'c' }).next, null);
});
test('a card that is not shown (or none) has none', () => {
  assert.deepEqual(neighbors(list, { id: 'z' }), { prev: null, next: null });
  assert.deepEqual(neighbors(list, null), { prev: null, next: null });
  assert.deepEqual(neighbors([], { id: 'a' }), { prev: null, next: null });
});
