import assert from 'node:assert/strict';
import test from 'node:test';
import { deckSections, hasCommanderSlot } from '../js/deckSections.js';

const card = (name, extra = {}) => ({ id: name, name, game: 'mtg', quantity: 1, ...extra });
const TYPES = { Atraxa: 'Creature', Bolt: 'Instant', Ring: 'Artifact', Island: 'Land', Wrath: 'Sorcery', Jace: 'Planeswalker', Aura: 'Enchantment', Siege: 'Battle', Mystery: 'Conspiracy' };
const infoOf = (c) => (TYPES[c.name] ? { type: TYPES[c.name] === 'Conspiracy' ? 'Other' : TYPES[c.name] } : null);

test('a deck is laid out by card type, in a fixed order, each section by name', () => {
  const cards = ['Island', 'Ring', 'Bolt', 'Atraxa', 'Wrath', 'Jace', 'Aura', 'Siege'].map((n) => card(n, { quantity: n === 'Island' ? 24 : 1 }));
  cards.push(card('Zombie', { quantity: 2 }), card('Ape'));   // not looked up yet
  const sections = deckSections(cards, cards, infoOf);
  assert.deepEqual(sections.map((s) => s.title), ['Creature', 'Planeswalker', 'Instant', 'Sorcery', 'Artifact', 'Enchantment', 'Battle', 'Land', 'Other']);
  assert.equal(sections.find((s) => s.title === 'Land').count, 24, 'a section counts copies');
  assert.deepEqual(sections.find((s) => s.title === 'Other').cards.map((c) => c.name), ['Ape', 'Zombie'], 'by name, unknown types wait in Other');
});

test('empty sections are left out', () => {
  const cards = [card('Bolt')];
  assert.deepEqual(deckSections(cards, cards, infoOf).map((s) => s.title), ['Instant']);
  assert.deepEqual(deckSections([], [], infoOf), []);
});

test('a commander deck starts with a Commander section: the marked cards, or an empty slot', () => {
  const none = [card('Atraxa'), card('Bolt')];
  let sections = deckSections(none, none, infoOf, { commanderSlot: true });
  assert.equal(sections[0].title, 'Commander');
  assert.equal(sections[0].emptySlot, true, 'nobody chosen yet');
  assert.deepEqual(sections[0].cards, []);
  assert.deepEqual(sections.slice(1).map((s) => s.title), ['Creature', 'Instant']);

  const marked = [card('Atraxa', { commander: true }), card('Bolt'), card('Jace', { commander: true })];
  sections = deckSections(marked, marked, infoOf, { commanderSlot: true });
  assert.deepEqual(sections.map((s) => s.title), ['Commander', 'Instant']);
  assert.deepEqual(sections[0].cards.map((c) => c.name), ['Atraxa', 'Jace'], 'a commander is not repeated in its type section');
  assert.equal(sections[0].emptySlot, false);
});

test('a search that hides the commander does not show an empty slot', () => {
  const all = [card('Atraxa', { commander: true }), card('Bolt')];
  const shown = [all[1]];
  assert.deepEqual(deckSections(shown, all, infoOf, { commanderSlot: true }).map((s) => s.title), ['Instant']);
});

test('a deck with no commander slot ignores the mark', () => {
  const cards = [card('Atraxa', { commander: true })];
  assert.deepEqual(deckSections(cards, cards, infoOf).map((s) => s.title), ['Creature']);
});

test('only Magic Commander and Brawl decks have a commander slot', () => {
  assert.equal(hasCommanderSlot({ game: 'mtg', format: 'commander' }), true);
  assert.equal(hasCommanderSlot({ game: 'mtg', format: 'brawl' }), true);
  assert.equal(hasCommanderSlot({ game: 'mtg', format: 'modern' }), false);
  assert.equal(hasCommanderSlot({ game: 'pokemon', format: 'standard' }), false);
  assert.equal(hasCommanderSlot({}), false);
  assert.equal(hasCommanderSlot(null), false);
});
