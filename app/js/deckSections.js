/**
 * deckSections.js
 * How a deck's cards are laid out. A Magic deck: a Commander section first (for the formats that have one), then the rest by card type
 * (Creature, Planeswalker, Instant, Sorcery, Artifact, Enchantment, Battle, Land), each section's cards by name. A Pokémon deck goes by
 * Pokémon, Trainer and Energy, a Yu-Gi-Oh! deck by Monster, Spell, Trap and Extra Deck. A card whose
 * type isn't known yet (still being looked up, or not found) waits in "Other". Pure: what is known of each card is passed in.
 */
import { CARD_TYPES } from './cardInfo.js';
import { POKEMON_TYPES, YUGIOH_TYPES } from './cardTypeSources.js';

/** The sections of a deck of each game, in the order they are shown (anything else waits in "Other"). */
export const SECTION_ORDER = { mtg: CARD_TYPES, pokemon: POKEMON_TYPES, yugioh: YUGIOH_TYPES };

/** The formats whose decks have a commander. */
export const COMMANDER_FORMATS = ['commander', 'brawl'];

/** True for a deck made for one of those formats. */
export function hasCommanderSlot(deck) {
  return !!deck && deck.game === 'mtg' && COMMANDER_FORMATS.includes(deck.format);
}

const copies = (cards) => cards.reduce((n, c) => n + (Number(c.quantity) || 0), 0);
const byName = (a, b) => String(a.name || '').localeCompare(String(b.name || ''), undefined, { sensitivity: 'base' });

/**
 * [{ key, title, count, cards, emptySlot? }] for the cards to show (`cards`, maybe narrowed by a search) of a deck whose
 * full list is `all`. `infoOf(card)` is what is known of a card ({ type, ... }) or null. With `commanderSlot` the first section
 * is "Commander"; the cards on the sideboard or maybeboard (`board`) come last in sections of their own: the marked cards, or an empty slot when the deck has none at all.
 */
export function deckSections(cards, all, infoOf, { commanderSlot = false, game = 'mtg' } = {}) {
  const order = SECTION_ORDER[game] || CARD_TYPES;
  const sections = [];
  let rest = cards;
  if (commanderSlot) {
    const marked = cards.filter((c) => c.commander === true);
    const anyMarked = all.some((c) => c.commander === true);
    if (marked.length || !anyMarked) sections.push({ key: 'Commander', title: 'Commander', count: copies(marked), cards: marked.sort(byName), emptySlot: !anyMarked });
    rest = cards.filter((c) => c.commander !== true);
  }
  const side = rest.filter((c) => c.board === 'side');
  const maybe = rest.filter((c) => c.board === 'maybe');
  rest = rest.filter((c) => c.board !== 'side' && c.board !== 'maybe');
  const groups = new Map();
  for (const card of rest) {
    const info = infoOf(card);
    const type = info && order.includes(info.type) ? info.type : 'Other';
    if (!groups.has(type)) groups.set(type, []);
    groups.get(type).push(card);
  }
  for (const type of [...order, 'Other']) {
    const list = groups.get(type);
    if (list && list.length) sections.push({ key: type, title: type, count: copies(list), cards: list.sort(byName) });
  }
  if (side.length) sections.push({ key: 'Sideboard', title: 'Sideboard', count: copies(side), cards: side.sort(byName) });
  if (maybe.length) sections.push({ key: 'Maybeboard', title: 'Maybeboard', count: copies(maybe), cards: maybe.sort(byName) });
  return sections;
}
