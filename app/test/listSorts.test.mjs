import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseListSorts, withListSort } from '../js/listSorts.js';

const allowed = ['', 'name-asc', 'price-desc'];

test('stored sorts keep only the ones this version knows', () => {
  assert.deepEqual(parseListSorts('{"a":"name-asc","b":"bogus","c":"","d":3}', allowed), { a: 'name-asc' });
  for (const bad of [null, '', 'nope', '[]', '5']) assert.deepEqual(parseListSorts(bad, allowed), {});
});

test('setting a sort for a list, and forgetting it', () => {
  const m = { a: 'name-asc' };
  assert.deepEqual(withListSort(m, 'b', 'price-desc'), { a: 'name-asc', b: 'price-desc' });
  assert.deepEqual(withListSort(m, 'a', ''), {});
  assert.deepEqual(m, { a: 'name-asc' }, 'the input is not changed');
});
