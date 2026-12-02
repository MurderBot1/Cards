/**
 * cardTypeSources.js
 * What kind of card a Pokémon or Yu-Gi-Oh! card is, straight from the card sites (the same ones priceSources.js asks for prices),
 * so a deck can be laid out by type like a Magic deck (Magic's types come from Scryfall, see cardInfo.js):
 *   Pokémon   pokemontcg.io GET /v2/cards?q=id:"a" OR id:"b"&select=id,supertype     Pokémon, Trainer or Energy
 *   Yu-Gi-Oh! YGOPRODeck    GET cardinfo.php?id=1,2,3                                 Monster, Spell, Trap or Extra Deck
 * Cards are found by the catalog id the app stores for them (pkm-<id>, ygo-<passcode>[-<set>]); a card saved without one is left
 * alone. A site that can't be reached makes the look-up throw, and nothing is remembered about those cards.
 */
import { getJson, yugiohPasscode } from './priceSources.js';

/** The sections of a Pokémon deck and of a Yu-Gi-Oh! deck, in the order they are shown. */
export const POKEMON_TYPES = ['Pokémon', 'Trainer', 'Energy'];
export const YUGIOH_TYPES = ['Monster', 'Spell', 'Trap', 'Extra Deck'];

const GAP_MS = 120;
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** The site's id of a Pokémon card out of its catalog id ("pkm-base1-4" -> "base1-4"), or null. */
export function pokemonId(uid) {
  const id = typeof uid === 'string' && uid.startsWith('pkm-') ? uid.slice(4) : '';
  return /^[\w.\-]{1,40}$/.test(id) ? id : null;
}

export { yugiohPasscode };

/** "Pokémon", "Trainer" or "Energy" out of a pokemontcg.io card, or null when it says none of those. */
export function pokemonTypeOf(card) {
  const fold = (text) => String(text || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();   // (Pokémon, Pokemon)
  const supertype = fold(card && card.supertype);
  return POKEMON_TYPES.find((t) => fold(t) === supertype) || null;
}

/**
 * "Monster", "Spell", "Trap" or "Extra Deck" out of a YGOPRODeck card's `type` ("Effect Monster", "Spell Card", "Synchro Monster",
 * "Pendulum Effect Monster" ...). Fusion, Synchro, XYZ and Link monsters (Pendulum ones too) live in the Extra Deck. Skills and
 * tokens are none of the four: null.
 */
export function yugiohTypeOf(card) {
  const type = String((card && card.type) || '');
  if (/\bSpell\b/i.test(type)) return 'Spell';
  if (/\bTrap\b/i.test(type)) return 'Trap';
  if (/\bMonster\b/i.test(type)) return /\b(Fusion|Synchro|XYZ|Link)\b/i.test(type) ? 'Extra Deck' : 'Monster';
  return null;
}

// Each look-up takes [{ key, uid }] and resolves to Map(key -> { type }) for the cards the site knows (and has a type for).

export async function lookUpPokemonTypes(fetchFn, cards) {
  const result = new Map();
  const known = cards.filter((c) => pokemonId(c.uid));
  for (let i = 0; i < known.length; i += 25) {
    if (i) await pause(GAP_MS);
    const chunk = known.slice(i, i + 25);
    const q = chunk.map((c) => `id:"${pokemonId(c.uid)}"`).join(' OR ');
    const data = await getJson(fetchFn, `https://api.pokemontcg.io/v2/cards?pageSize=${chunk.length}&select=id,supertype&q=${encodeURIComponent(q)}`);
    const byId = new Map((data.data || []).map((card) => [card.id, card]));
    for (const c of chunk) {
      const type = pokemonTypeOf(byId.get(pokemonId(c.uid)));
      if (type) result.set(c.key, { type });
    }
  }
  return result;
}

export async function lookUpYugiohTypes(fetchFn, cards) {
  const result = new Map();
  const known = cards.filter((c) => yugiohPasscode(c.uid));
  for (let i = 0; i < known.length; i += 25) {
    if (i) await pause(GAP_MS);
    const chunk = known.slice(i, i + 25);
    const codes = [...new Set(chunk.map((c) => yugiohPasscode(c.uid)))];
    let data;
    try {
      data = await getJson(fetchFn, `https://db.ygoprodeck.com/api/v7/cardinfo.php?id=${codes.join(',')}`);
    } catch (err) {
      if (err.status === 400) data = { data: [] };   // YGOPRODeck answers 400 when none of the ids exist: no type, not an outage
      else throw err;
    }
    const byCode = new Map((data.data || []).map((card) => [String(card.id), card]));
    for (const c of chunk) {
      const type = yugiohTypeOf(byCode.get(yugiohPasscode(c.uid)));
      if (type) result.set(c.key, { type });
    }
  }
  return result;
}
