/**
 * cardFields.js
 * What a stored card may hold. Cards arrive from files (CSV, backup) and from sync, so every field is brought to its type,
 * length and allowed values before it is kept or shown. native/cardstore/src/store.cpp and cloudflare/src/sync.js follow the
 * same rules.
 */
export const CARD_IMAGE_HOSTS = ['cards.scryfall.io', 'errors.scryfall.com', 'images.pokemontcg.io', 'images.scrydex.com', 'images.ygoprodeck.com'];

const GAMES = ['mtg', 'pokemon', 'yugioh'];
const CONDITIONS = ['Near Mint', 'Lightly Played', 'Moderately Played', 'Heavily Played', 'Damaged'];
const TEXT_LIMITS = { name: 300, set: 100, rarity: 100, language: 40, number: 40, id: 200, uid: 200 };   // (`id` in an add request is the catalog id)

/** The picture address if it is an https one on a card picture site, else ''. */
export function safeImage(value) {
  if (typeof value !== 'string' || value.length > 600) return '';
  const match = /^https:\/\/([a-z0-9.-]+)(?:[/?#][^\s"'<>`\\]*)?$/.exec(value);
  return match && CARD_IMAGE_HOSTS.includes(match[1]) ? value : '';
}

/** A card (or a request to add one) with every field it has made safe. Fields it lacks stay absent. */
export function cleanFields(card) {
  const out = { ...card };
  for (const [key, max] of Object.entries(TEXT_LIMITS)) {
    if (out[key] === undefined) continue;
    if (typeof out[key] === 'string') out[key] = out[key].slice(0, max);
    else if (typeof out[key] === 'number' && key !== 'id' && key !== 'uid') out[key] = String(out[key]).slice(0, max);
    else delete out[key];
  }
  if (out.image !== undefined) out.image = safeImage(out.image);
  if (out.foil !== undefined && out.foil !== true) delete out.foil;
  return out;
}

/** A card as stored, made safe; null when it isn't one (no name, or not one of the games). */
export function cleanStoredCard(card) {
  if (!card || typeof card !== 'object') return null;
  const out = cleanFields(card);
  if (!out.name || !GAMES.includes(out.game)) return null;
  if (out.condition !== undefined && !CONDITIONS.includes(out.condition)) out.condition = 'Near Mint';
  if (!Number.isFinite(out.quantity)) out.quantity = Number.isFinite(Number(out.quantity)) ? Number(out.quantity) : 1;
  if (out.owned !== undefined && !(Number.isInteger(out.owned) && out.owned > 0)) delete out.owned;
  if (out.commander !== undefined && out.commander !== true) delete out.commander;
  if (out.board !== undefined && out.board !== 'side' && out.board !== 'maybe') delete out.board;
  if (out.updated !== undefined && !Number.isFinite(out.updated)) delete out.updated;
  return out;
}
