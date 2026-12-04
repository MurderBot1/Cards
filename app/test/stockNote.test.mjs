import assert from 'node:assert/strict';
import { test } from 'node:test';
import { stockNote } from '../js/stockNote.js';

test('a few left is flagged low, more is plain', () => {
  assert.deepEqual(stockNote(1), { text: 'Last one', low: true });
  assert.deepEqual(stockNote(3), { text: 'Only 3 left', low: true });
  assert.deepEqual(stockNote(4), { text: '4 left', low: false });
  assert.deepEqual(stockNote(120), { text: '120 left', low: false });
});

test('odd counts read as none', () => {
  for (const bad of [0, -2, NaN, undefined, 'x']) assert.deepEqual(stockNote(bad), { text: 'None left', low: true });
  assert.deepEqual(stockNote(2.9), { text: 'Only 2 left', low: true });
});
