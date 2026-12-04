import assert from 'node:assert/strict';
import { test } from 'node:test';
import { highlight } from '../js/highlight.js';

test('matches are wrapped, ignoring case', () => {
  assert.equal(highlight('Lightning Bolt', 'bolt'), 'Lightning <mark>Bolt</mark>');
  assert.equal(highlight('Lightning Bolt', 'LIGHT'), '<mark>Light</mark>ning Bolt');
});
test('every word counts and overlapping words merge', () => {
  assert.equal(highlight('Lightning Bolt', 'bolt light'), '<mark>Light</mark>ning <mark>Bolt</mark>');
  assert.equal(highlight('abcd', 'abc bcd'), '<mark>abcd</mark>');
});
test('no query or no match leaves the text, escaped', () => {
  assert.equal(highlight('A <b> & "c"', ''), 'A &lt;b&gt; &amp; &quot;c&quot;');
  assert.equal(highlight('Forest', 'zzz'), 'Forest');
});
test('the text inside a mark is escaped too', () => {
  assert.equal(highlight('a<b', '<'), 'a<mark>&lt;</mark>b');
});
