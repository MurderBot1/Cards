import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cardStatus, checkFormat, FORMATS, formatByKey, statusWord } from '../js/deckLegality.js';

const card = (id, name, quantity, game = 'mtg') => ({ id, name, game, quantity });
const ALL_LEGAL = { standard: 'l', pioneer: 'l', modern: 'l', legacy: 'l', vintage: 'l', pauper: 'l', commander: 'l', brawl: 'l' };
const INFO = {
  bolt: { legal: { ...ALL_LEGAL, standard: 'n', pauper: 'l' } },
  lotus: { legal: { ...ALL_LEGAL, standard: 'n', pioneer: 'n', modern: 'b', legacy: 'b', vintage: 'r', pauper: 'n', commander: 'b', brawl: 'n' } },
  ring: { legal: { ...ALL_LEGAL, modern: 'b' } },
  island: { legal: ALL_LEGAL, identity: 'U' },
  forest: { legal: ALL_LEGAL, identity: 'G' },
  ring2: { legal: ALL_LEGAL, identity: '' },
  atraxa: { legal: ALL_LEGAL, identity: 'WUBG', cmdr: 'both' },
  bear: { legal: ALL_LEGAL, identity: 'G', cmdr: '' },
  jace: { legal: ALL_LEGAL, identity: 'U', cmdr: 'brawl' },
  oldid: { legal: ALL_LEGAL },
  hare: { legal: ALL_LEGAL },
  old: { legal: { modern: 'l' } },  // an old answer that lacks the other formats
};
const infoOf = (c) => INFO[c.id] || null;
const MODERN = formatByKey('modern');

test('the formats offered, by key', () => {
  assert.deepEqual(FORMATS.map((f) => f.key), ['standard', 'pioneer', 'modern', 'legacy', 'vintage', 'pauper', 'commander', 'brawl']);
  assert.equal(formatByKey('commander').exact, 100);
  assert.equal(formatByKey('nope'), null);
});

test('how one card stands in a format', () => {
  assert.equal(cardStatus(INFO.lotus, 'modern'), 'b');
  assert.equal(cardStatus(INFO.lotus, 'vintage'), 'r');
  assert.equal(cardStatus(INFO.old, 'standard'), null, 'that format is not in its data');
  assert.equal(cardStatus(null, 'modern'), null, 'not looked up');
  assert.deepEqual(['n', 'b', 'r', 'l', null].map(statusWord), ['Not legal', 'Banned', 'Restricted', '', '']);
});

test('a legal 60-card deck, with basics and a full playset', () => {
  const deck = [card('ring', 'Sol Ring', 0), card('bolt', 'Lightning Bolt', 4), card('island', 'Island', 56)];
  const r = checkFormat(MODERN, deck, infoOf);
  assert.equal(r.verdict, 'legal');
  assert.deepEqual(r.problems, []);
  assert.deepEqual(r.notes, []);
});

test('banned and not-legal cards, too few cards, too many copies', () => {
  const deck = [card('lotus', 'Black Lotus', 1), card('ring', 'Sol Ring', 1), card('bolt', 'Lightning Bolt', 5), card('island', 'Island', 30)];
  const r = checkFormat(MODERN, deck, infoOf);
  assert.equal(r.verdict, 'illegal');
  const kinds = r.problems.map((p) => p.kind);
  assert.deepEqual(kinds, ['banned', 'size', 'copies']);
  assert.equal(r.problems[0].text, 'Banned: Black Lotus, Sol Ring');
  assert.equal(r.problems[1].text, 'Needs at least 60 cards (has 37)');
  assert.equal(r.problems[2].text, 'Too many copies: Lightning Bolt ×5 (max 4)');
  const standard = checkFormat(formatByKey('standard'), [card('bolt', 'Lightning Bolt', 4), card('island', 'Island', 56)], infoOf);
  assert.equal(standard.problems[0].kind, 'not-legal');
  assert.equal(standard.problems[0].text, 'Not legal in Standard: Lightning Bolt');
});

test('copies of one card add up across printings; basics and "any number" cards are exempt', () => {
  const deck = [card('bolt', 'Lightning Bolt', 3), { ...card('bolt', 'Lightning Bolt', 2), id: 'bolt' }, card('island', 'Island', 20), card('island', 'Snow-Covered Island', 20),
    card('hare', 'Relentless Rats', 20), card('hare', 'Seven Dwarves', 7)];
  const r = checkFormat(MODERN, deck, (c) => (c.id === 'bolt' ? INFO.bolt : INFO.island));
  assert.deepEqual(r.problems.map((p) => p.text), ['Too many copies: Lightning Bolt ×5 (max 4)']);
});

test('restricted: one copy in Vintage, and it is not a banned card', () => {
  const two = checkFormat(formatByKey('vintage'), [card('lotus', 'Black Lotus', 2), card('island', 'Island', 58)], infoOf);
  assert.deepEqual(two.problems.map((p) => p.text), ['Too many copies: Black Lotus ×2 (max 1)']);
  const one = checkFormat(formatByKey('vintage'), [card('lotus', 'Black Lotus', 1), card('island', 'Island', 59)], infoOf);
  assert.equal(one.verdict, 'legal');
});

const lead = (id, name) => ({ ...card(id, name, 1), commander: true });

test('Commander is exactly 100 cards and singleton; Brawl is exactly 60', () => {
  const ok = checkFormat(formatByKey('commander'), [lead('atraxa', 'Atraxa'), card('ring2', 'Sol Ring', 1), card('island', 'Island', 98)], infoOf);
  assert.equal(ok.verdict, 'legal');
  assert.deepEqual(ok.problems, []);
  const bad = checkFormat(formatByKey('commander'), [lead('atraxa', 'Atraxa'), card('ring2', 'Sol Ring', 2), card('island', 'Island', 98)], infoOf);
  assert.deepEqual(bad.problems.map((p) => p.kind), ['size', 'copies']);
  assert.equal(bad.problems[0].text, 'Needs exactly 100 cards (has 101)');
  const brawl = checkFormat(formatByKey('brawl'), [lead('atraxa', 'Atraxa'), card('island', 'Island', 50)], infoOf);
  assert.equal(brawl.problems[0].text, 'Needs exactly 60 cards (has 51)');
});

test('a Commander deck needs a commander, one that may lead, and cards in its colors', () => {
  const none = checkFormat(formatByKey('commander'), [card('island', 'Island', 100)], infoOf);
  assert.deepEqual(none.problems.map((p) => p.text), ['Choose a commander']);
  const three = checkFormat(formatByKey('commander'), [lead('atraxa', 'A'), lead('jace', 'B'), lead('bear', 'C'), card('island', 'Island', 97)], infoOf);
  assert.ok(three.problems.some((p) => /At most 2 commanders/.test(p.text)));
  const cant = checkFormat(formatByKey('commander'), [lead('bear', 'Grizzly Bears'), card('forest', 'Forest', 99)], infoOf);
  assert.deepEqual(cant.problems.map((p) => p.text), ["Can't be a commander: Grizzly Bears"]);
  const walker = [lead('jace', 'Jace'), card('island', 'Island', 59)];
  assert.ok(checkFormat(formatByKey('commander'), walker, infoOf).problems.some((p) => p.kind === 'commander'), 'a planeswalker cannot lead Commander');
  assert.deepEqual(checkFormat(formatByKey('brawl'), walker, infoOf).problems, [], 'but can lead Brawl');
  const wrong = checkFormat(formatByKey('commander'), [lead('jace2', 'Jace'), card('forest', 'Forest', 99)], (c) => (c.id === 'jace2' ? { legal: ALL_LEGAL, identity: 'U', cmdr: 'both' } : infoOf(c)));
  assert.deepEqual(wrong.problems.map((p) => p.text), ['Outside the commander\'s colors (blue): Forest']);
  const colorless = checkFormat(formatByKey('commander'), [lead('ring2', 'Kozilek'), card('island', 'Island', 99)], infoOf);
  assert.match(colorless.problems[0].text, /colorless/);
});

test('a card whose answer lacks the color identity is not checked yet', () => {
  const deck = [lead('atraxa', 'Atraxa'), card('oldid', 'Old', 1), card('island', 'Island', 98)];
  const r = checkFormat(formatByKey('commander'), deck, infoOf);
  assert.equal(r.verdict, 'unchecked');
  assert.equal(r.unchecked, 1);
});

test('cards not looked up, other games and empty decks', () => {
  const deck = [card('ring', 'Sol Ring', 1), card('mystery', 'Not looked up', 3), card('island', 'Island', 56), card('p', 'Pikachu', 2, 'pokemon')];
  const r = checkFormat(MODERN, deck, infoOf);
  assert.equal(r.verdict, 'illegal', 'Sol Ring is banned in Modern whether or not the rest is known');
  const clean = checkFormat(formatByKey('legacy'), deck, infoOf);
  assert.equal(clean.verdict, 'unchecked', 'nothing wrong so far, but a card is not known');
  assert.equal(clean.unchecked, 3, 'counted in copies');
  assert.match(clean.notes.join(' '), /3 cards not looked up yet/);
  assert.match(clean.notes.join(' '), /2 cards from other games aren't checked/);
  assert.equal(checkFormat(MODERN, [], infoOf).verdict === 'illegal', true, 'no cards: too small');
  assert.equal(checkFormat(MODERN, [card('p', 'Pikachu', 4, 'pokemon')], infoOf).verdict, 'illegal');
  // a card whose old answer lacks the format counts as not checked
  assert.equal(checkFormat(formatByKey('pioneer'), [card('old', 'Old Card', 1), card('island', 'Island', 59)], infoOf).unchecked, 1);
  // long lists are cut
  const many = Array.from({ length: 9 }, (_, i) => card('lotus', `Banned Card ${i}`, 1));
  assert.match(checkFormat(MODERN, many, infoOf).problems[0].text, /Banned: Banned Card 0, .*Banned Card 5 and 3 more$/);
});

test('a sideboard counts toward copies but not size; a maybeboard is ignored', () => {
  const side = (id, name, q) => ({ ...card(id, name, q), board: 'side' });
  const maybe = (id, name, q) => ({ ...card(id, name, q), board: 'maybe' });
  const main = [card('island', 'Island', 56), card('bolt', 'Lightning Bolt', 3), card('ring2', 'Mind Stone', 1)];
  const ok = checkFormat(MODERN, [...main, side('bolt', 'Lightning Bolt', 1), maybe('lotus', 'Black Lotus', 1)], infoOf);
  assert.equal(ok.verdict, 'legal', 'the maybeboard banned card is not checked');
  assert.match(ok.notes[0], /sideboard card counted/);
  const over = checkFormat(MODERN, [...main, side('bolt', 'Lightning Bolt', 2)], infoOf);
  assert.ok(over.problems.some((p) => p.kind === 'copies'), '3 + 2 copies across main and side');
  const big = checkFormat(MODERN, [...main, side('island', 'Island', 16)], infoOf);
  assert.ok(big.problems.some((p) => p.kind === 'sideboard'));
  const banned = checkFormat(MODERN, [...main, side('lotus', 'Black Lotus', 1)], infoOf);
  assert.ok(banned.problems.some((p) => p.kind === 'banned'), 'a sideboard card must be legal too');
});
