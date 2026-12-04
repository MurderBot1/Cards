/**
 * recentlyViewed.js
 * The last few shop cards whose offers were opened, newest first, kept between visits (the shop shows them as a strip above the list). Pure list
 * handling plus a small saved-in-the-browser store.
 */
export const MAX_VIEWED = 10;
const KEY = 'binder_recently_viewed';

/** Just what is needed to show a card and open its offers again. */
export function slimCard(card) {
  return { id: card.id, game: card.game, name: card.name, set: card.set || '', number: card.number || '', rarity: card.rarity || '', image: card.image || '' };
}

/** `list` with `card` put first (a card seen before moves to the front instead of repeating), at most `max` kept. */
export function addViewed(list, card, max = MAX_VIEWED) {
  if (!card || !card.id || !card.name) return list.slice(0, max);
  return [slimCard(card), ...list.filter((c) => c.id !== card.id)].slice(0, max);
}

/** Reads a saved list defensively: only entries with an id and a name, at most `max`. */
export function parseViewed(raw, max = MAX_VIEWED) {
  try {
    const data = JSON.parse(raw);
    return Array.isArray(data) ? data.filter((c) => c && typeof c === 'object' && c.id && typeof c.name === 'string').map(slimCard).slice(0, max) : [];
  } catch (e) {
    return [];
  }
}

export function loadViewed(storage = typeof localStorage === 'undefined' ? null : localStorage) {
  try { return storage ? parseViewed(storage.getItem(KEY)) : []; } catch (e) { return []; }
}

export function saveViewed(list, storage = typeof localStorage === 'undefined' ? null : localStorage) {
  try { if (storage) storage.setItem(KEY, JSON.stringify(list)); } catch (e) { /* not remembered */ }
}
