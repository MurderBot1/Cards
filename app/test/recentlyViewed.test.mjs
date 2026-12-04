import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addViewed, loadViewed, MAX_VIEWED, parseViewed, saveViewed } from '../js/recentlyViewed.js';

const card = (id, extra = {}) => ({ id, game: 'mtg', name: `Card ${id}`, set: 'Set', number: '1', image: 'x.png', price: 5, ...extra });

test('a viewed card goes first and only the needed fields are kept', () => {
  const list = addViewed([card('a')], card('b'));
  assert.deepEqual(list.map((c) => c.id), ['b', 'a']);
  assert.equal('price' in list[0], false);
});

test('seeing a card again moves it to the front instead of repeating it', () => {
  const list = addViewed([card('a'), card('b')], card('b'));
  assert.deepEqual(list.map((c) => c.id), ['b', 'a']);
});

test('the list is capped and junk cards are ignored', () => {
  let list = [];
  for (let i = 0; i < MAX_VIEWED + 5; i++) list = addViewed(list, card(String(i)));
  assert.equal(list.length, MAX_VIEWED);
  assert.equal(list[0].id, String(MAX_VIEWED + 4));
  assert.deepEqual(addViewed(list, null), list);
  assert.deepEqual(addViewed(list, { name: 'No id' }), list);
});

test('saved text is read defensively', () => {
  assert.deepEqual(parseViewed('nope'), []);
  assert.deepEqual(parseViewed('{"a":1}'), []);
  assert.deepEqual(parseViewed(JSON.stringify([card('a'), null, { id: 'x' }, 5])).map((c) => c.id), ['a']);
});

test('save and load go through the given storage', () => {
  const data = {};
  const storage = { getItem: (k) => (k in data ? data[k] : null), setItem: (k, v) => { data[k] = v; } };
  saveViewed([card('a')], storage);
  assert.deepEqual(loadViewed(storage).map((c) => c.id), ['a']);
  assert.deepEqual(loadViewed({ getItem() { throw new Error('no'); } }), []);
});
