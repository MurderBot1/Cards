/**
 * cardInfo.js
 * What Scryfall knows about a Magic card that decks want: its mana value, its colors, whether it is a land, its card type
 * (Creature, Instant, ...) and where it is legal. Cards don't carry this (they carry only what a person adds them with); it is looked up by the card's
 * catalog id (or, for older cards, name and set), a batch of up to 75 at a time, and kept on this device for two
 * weeks, never in the collections or in sync. A card Scryfall can't find is remembered as not found for a day, so the
 * look-up isn't repeated every time a deck is opened. Pokémon and Yu-Gi-Oh! cards (found by their catalog id, cardTypeSources.js) have
 * just their card type, for laying a deck out by type; the rest is Magic only.
 */
import { matchMagicRows } from './importMatch.js';
import { lookUpPokemonTypes, lookUpYugiohTypes, pokemonId, yugiohPasscode } from './cardTypeSources.js';

const CACHE_KEY = 'binder_cardinfo_v3';   // v3: each entry also has its color identity and whether it can lead a deck
const FRESH_MS = 14 * 24 * 60 * 60 * 1000;
const MISSING_MS = 24 * 60 * 60 * 1000;
const MAX_ENTRIES = 3000;
const LEGAL = { legal: 'l', not_legal: 'n', banned: 'b', restricted: 'r' };

/** The sections of a deck by card type, in the order they are shown. */
export const CARD_TYPES = ['Creature', 'Planeswalker', 'Instant', 'Sorcery', 'Artifact', 'Enchantment', 'Battle', 'Land'];

/**
 * The one section a Magic type line belongs in: "Artifact Creature — Golem" is a Creature, "Artifact Land" a Land, "Legendary
 * Enchantment Creature" a Creature, a card with several types goes by the first of these that it has. Anything else is "Other".
 */
export function magicTypeOf(typeLine) {
  const front = String(typeLine || '').split(' // ')[0];   // (a card with a land on its back is still a spell)
  for (const type of ['Creature', 'Land', 'Planeswalker', 'Instant', 'Sorcery', 'Artifact', 'Enchantment', 'Battle']) {
    if (new RegExp(`\\b${type}\\b`).test(front)) return type;
  }
  return 'Other';
}

/**
 * Whether a card can be a commander, from its type line and rules text: 'both' (a Commander and a Brawl commander: a legendary creature, a Background,
 * a vehicle with a power, or a card that says it can be your commander), 'brawl' (a legendary planeswalker, which only Brawl allows) or ''.
 */
export function commanderKind(typeLine, oracleText = '', hasPower = false) {
  const front = String(typeLine || '').split(' // ')[0];
  const legendary = /\bLegendary\b/.test(front);
  if (/can be your commander/i.test(oracleText)) return 'both';
  if (legendary && (/\bCreature\b/.test(front) || /\bBackground\b/.test(front) || (hasPower && /\b(Vehicle|Spacecraft)\b/.test(front)))) return 'both';
  if (legendary && /\bPlaneswalker\b/.test(front)) return 'brawl';
  return '';
}

/** { mv, colors, identity, land, type, cmdr, legal } out of a Scryfall card: colors and identity as letters ("WU", "" for colorless), legal by format ("l", "n", "b", "r"). */
export function infoFromScryfall(card) {
  const faces = Array.isArray(card.card_faces) ? card.card_faces : [];
  const typeLine = String(card.type_line || (faces[0] && faces[0].type_line) || '');
  const front = typeLine.split(' // ')[0];  // (a card with a land on its back is still a spell)
  let colors = card.colors;
  if (!Array.isArray(colors) && faces[0]) colors = faces[0].colors;
  const legal = {};
  for (const [format, status] of Object.entries(card.legalities || {})) if (LEGAL[status]) legal[format] = LEGAL[status];
  const face = faces[0] || {};
  const oracle = String(card.oracle_text || face.oracle_text || '');
  return {
    mv: Number.isFinite(card.cmc) ? card.cmc : 0,
    colors: Array.isArray(colors) ? colors.filter((c) => 'WUBRG'.includes(c)).join('') : '',
    identity: Array.isArray(card.color_identity) ? card.color_identity.filter((c) => 'WUBRG'.includes(c)).join('') : '',
    cmdr: commanderKind(typeLine, oracle, card.power !== undefined || face.power !== undefined),
    land: /\bLand\b/.test(front),
    type: magicTypeOf(typeLine),
    legal,
  };
}

/** What a card is remembered under: its catalog id, else game, name and set. */
export function infoKey(card) {
  return card.uid || `${card.game}|${String(card.name || '').toLowerCase()}|${card.set || ''}`;
}

/**
 * The look-up for one device. Everything it touches is passed in so it can be tested:
 *   storage: { getItem, setItem }, fetchFn, nowMs, onChange(): called when something new was learnt.
 */
// the games that are looked up besides Magic, and the look-up of each (what a card must have to be asked about is its catalog id)
const TYPE_LOOKUPS = { pokemon: lookUpPokemonTypes, yugioh: lookUpYugiohTypes };

// whether a card can be looked up: any Magic card (by id, set or name), a Pokémon or Yu-Gi-Oh! card that has its catalog id
function canLookUp(card) {
  if (!card) return false;
  if (card.game === 'mtg') return true;
  if (card.game === 'pokemon') return !!pokemonId(card.uid);
  if (card.game === 'yugioh') return !!yugiohPasscode(card.uid);
  return false;
}

export function createCardInfo({ storage, fetchFn, nowMs = Date.now, onChange = () => {} }) {
  let cache = {};
  try {
    const saved = JSON.parse(storage.getItem(CACHE_KEY) || '{}');
    if (saved && typeof saved === 'object' && !Array.isArray(saved)) cache = saved;
  } catch (e) { /* start empty */ }
  const save = () => {
    const keys = Object.keys(cache);
    if (keys.length > MAX_ENTRIES) {
      keys.sort((a, b) => cache[a].at - cache[b].at).slice(0, keys.length - MAX_ENTRIES + 500).forEach((k) => delete cache[k]);
    }
    try { storage.setItem(CACHE_KEY, JSON.stringify(cache)); } catch (e) { /* kept for this visit only */ }
  };
  let pending = null;

  const service = {
    /** What is known of this card ({ mv, colors, land, type, legal } for Magic, just { type } for the other games), or null (not looked up yet, not found, no catalog id). */
    get(card) {
      if (!canLookUp(card)) return null;
      const entry = cache[infoKey(card)];
      return entry && !entry.missing ? entry : null;
    },
    /** The cards of this list that need a look-up (none known, an old answer, or not found a day ago). */
    needed(cards) {
      const now = nowMs();
      const wanted = new Map();
      for (const card of cards || []) {
        if (!canLookUp(card)) continue;
        const key = infoKey(card);
        const entry = cache[key];
        const fresh = entry && now - entry.at < (entry.missing ? MISSING_MS : FRESH_MS);
        if (!fresh && !wanted.has(key)) wanted.set(key, card);
      }
      return [...wanted.entries()];
    },
    /** Looks up what is needed for these cards; never throws (offline leaves what there is). Resolves to true when something was learnt. */
    load(cards) {
      const list = service.needed(cards);
      if (list.length === 0) return Promise.resolve(false);
      if (pending) return pending.then(() => service.load(cards));
      pending = (async () => {
        let learnt = false;
        // Magic: by id, set and number, or name and set (importMatch.js asks Scryfall)
        const magic = list.filter(([, card]) => card.game === 'mtg');
        if (magic.length) {
          const rows = magic.map(([, card]) => ({ name: card.name, setCode: card.set || '', setName: '', number: card.number || '', binderId: card.uid || '', scryfallId: '' }));
          let found = new Map();
          try {
            found = await matchMagicRows(rows, { fetchFn, convert: infoFromScryfall });
          } catch (e) { /* offline: nothing learnt */ }
          if (found.size > 0) {   // (a failed look-up must not mark cards as not found)
            const at = nowMs();
            magic.forEach(([key], i) => {
              cache[key] = found.has(i) ? { ...found.get(i), at } : { missing: true, at };
            });
            learnt = true;
          }
        }
        // the other games: one request per site, only their card type
        for (const game of Object.keys(TYPE_LOOKUPS)) {
          const group = list.filter(([, card]) => card.game === game);
          if (!group.length) continue;
          let found;
          try {
            found = await TYPE_LOOKUPS[game](fetchFn, group.map(([key, card]) => ({ key, uid: card.uid })));
          } catch (e) { continue; }   // the site could not be asked: nothing is marked as not found
          const at = nowMs();
          for (const [key] of group) cache[key] = found.has(key) ? { ...found.get(key), at } : { missing: true, at };
          learnt = true;
        }
        if (!learnt) return false;
        save();
        onChange();
        return true;
      })().finally(() => { pending = null; });
      return pending;
    },
  };
  return service;
}

// ---- the one used by the page -----------------------------------------------------------------------------------

function pageStorage() {
  try { return localStorage; } catch (e) { return { getItem: () => null, setItem: () => {} }; }
}

export const cardInfo = createCardInfo({
  storage: pageStorage(),
  fetchFn: (...args) => fetch(...args),
  onChange: () => { if (typeof window !== 'undefined') window.dispatchEvent(new Event('binder:cardinfo-changed')); },
});
