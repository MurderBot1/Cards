import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MAX_NOTE, parseNotes, withNote } from '../js/listNotes.js';

test('stored notes are cleaned up', () => {
  assert.deepEqual(parseNotes('{"a":" hi ","b":"","c":3,"d":"  "}'), { a: 'hi' });
  assert.equal(parseNotes(JSON.stringify({ a: 'x'.repeat(900) })).a.length, MAX_NOTE);
  for (const bad of [null, '', 'x', '[]', '5']) assert.deepEqual(parseNotes(bad), {});
});

test('setting a note, and clearing it with an empty one', () => {
  const m = { a: 'one' };
  assert.deepEqual(withNote(m, 'b', ' two '), { a: 'one', b: 'two' });
  assert.deepEqual(withNote(m, 'a', '   '), {});
  assert.deepEqual(withNote(m, 'a', null), {});
  assert.deepEqual(m, { a: 'one' }, 'the input is not changed');
});
