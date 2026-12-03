import assert from 'node:assert/strict';
import { test } from 'node:test';
import { deckStats } from '../js/deckStats.js';

const card = (id, quantity, game = 'mtg') => ({ id, quantity, game });
const INFO = {
  forest: { land: true, mv: 0, colors: '' },
  bolt: { mv: 1, colors: 'R' },
  charm: { mv: 3, colors: 'WU' },
  ring: { mv: 1, colors: '' },
};
const infoOf = (c) => INFO[c.id] || null;

test('counts lands, spells and the average mana value', () => {
  const s = deckStats([card('forest', 10), card('bolt', 4), card('charm', 2), card('ring', 1)], infoOf);
  assert.equal(s.total, 17);
  assert.equal(s.lands, 10);
  assert.equal(s.spells, 7);
  assert.equal(s.avgMv, (4 * 1 + 2 * 3 + 1 * 1) / 7);
});

test('color balance counts a two-color card for both colors, and colorless apart', () => {
  const s = deckStats([card('bolt', 4), card('charm', 2), card('ring', 2)], infoOf);
  const by = Object.fromEntries(s.balance.map((b) => [b.key, b.copies]));
  assert.deepEqual(by, { W: 2, U: 2, R: 4, C: 2 });
  assert.equal(Math.round(s.balance.reduce((n, b) => n + b.share, 0) * 100), 100);
  assert.deepEqual(s.balance.map((b) => b.key), ['W', 'U', 'R', 'C'], 'in color order, colorless last');
});

test('cards not looked up and other games are counted apart; the value is passed through', () => {
  const value = { total: 12.5, priced: 3, unpriced: 1 };
  const s = deckStats([card('mystery', 3), card('p', 2, 'pokemon'), card('bolt', 1), card('gone', 0)], infoOf, value);
  assert.equal(s.unknown, 3);
  assert.equal(s.other, 2);
  assert.equal(s.spells, 1);
  assert.equal(s.total, 6);
  assert.equal(s.value, value);
  assert.deepEqual(deckStats([], infoOf).balance, []);
  assert.equal(deckStats([], infoOf).avgMv, null);
});
