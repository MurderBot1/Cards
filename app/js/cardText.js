/**
 * cardText.js
 * What a card says, in plain text, and a bigger picture of it, for the big card view in the shop (market.js):
 *   Magic     Scryfall      GET /cards/<id>                                 type line, rules text, power / toughness (each face of a two-sided card)
 *   Pokémon   pokemontcg.io GET /v2/cards/<id>?select=...                    kind, HP, abilities, attacks, rules, flavour text
 *   Yu-Gi-Oh! YGOPRODeck    GET cardinfo.php?id=<passcode>                   type, attribute / level / ATK / DEF, card text
 * Cards are found by the catalog id the app stores (mtg-<scryfall id>, pkm-<id>, ygo-<passcode>). The text of a card is kept for the
 * visit, so opening it again asks nothing. A site that can't be reached makes lookUpCardText throw and nothing is remembered.
 * The formatting is pure (and tested); the look-up takes the fetch function.
 */
import { getJson, yugiohPasscode } from './priceSources.js';
import { pokemonId } from './cardTypeSources.js';
import { escapeHtml } from './dom.js';
import { energyCostsHtml } from './energySymbols.js';

const clean = (s) => String(s == null ? '' : s).replace(/\r/g, '').trim();
const join = (parts, sep = '\n') => parts.map(clean).filter(Boolean).join(sep);

// ---- a bigger picture ---------------------------------------------------------------------------------------

/**
 * The large version of a card picture out of the small one the search gives, or the picture itself when the site has no pattern for it:
 * Scryfall .../small/... -> .../large/..., pokemontcg.io .../4.png -> .../4_hires.png, YGOPRODeck .../cards_small/1.jpg -> .../cards/1.jpg.
 */
export function bigImage(url) {
  const u = String(url || '');
  if (!/^https:\/\//.test(u)) return '';
  if (/\/\/cards\.scryfall\.io\//.test(u)) return u.replace(/\/(small|normal)\//, '/large/');
  if (/\/\/images\.pokemontcg\.io\//.test(u)) return u.replace(/(?<!_hires)\.png(\?.*)?$/, '_hires.png$1');
  if (/\/\/images\.ygoprodeck\.com\//.test(u)) return u.replace('/cards_small/', '/cards/');
  return u;
}

// ---- turning each site's card into plain text (pure) --------------------------------------------------------

function mtgFace(face) {
  const stats = face.power !== undefined && face.power !== null ? `${face.power}/${face.toughness}` : face.loyalty ? `Loyalty ${face.loyalty}` : face.defense ? `Defense ${face.defense}` : '';
  return join([face.mana_cost ? `${face.name || ''}  ${face.mana_cost}` : face.name, face.type_line, face.oracle_text, stats]);
}

export function scryfallText(card) {
  if (!card) return '';
  const faces = Array.isArray(card.card_faces) ? card.card_faces : [];
  // a card with two faces shows both; most cards have just the one
  if (faces.length > 1 && faces.every((f) => f.oracle_text !== undefined)) return join(faces.map(mtgFace), '\n\n');
  const face = faces[0] || {};
  return mtgFace({
    name: card.name,
    mana_cost: card.mana_cost ?? face.mana_cost,
    type_line: card.type_line ?? face.type_line,
    oracle_text: card.oracle_text ?? face.oracle_text,
    power: card.power ?? face.power,
    toughness: card.toughness ?? face.toughness,
    loyalty: card.loyalty ?? face.loyalty,
    defense: card.defense ?? face.defense,
  });
}

export function pokemonText(card) {
  if (!card) return '';
  const kind = join([card.supertype, ...(Array.isArray(card.subtypes) ? [card.subtypes.join(' ')] : [])], ' — ');
  const body = [card.hp ? `HP ${card.hp}` : '', Array.isArray(card.types) && card.types.length ? card.types.join(' / ') : ''].filter(Boolean).join(' · ');
  const abilities = (card.abilities || []).map((a) => join([`${a.type || 'Ability'}: ${a.name || ''}`, a.text]));
  const attacks = (card.attacks || []).map((a) => {
    const cost = Array.isArray(a.cost) && a.cost.length ? ` [${a.cost.join(' ')}]` : '';
    const damage = a.damage ? `  ${a.damage}` : '';
    return join([`${a.name || ''}${cost}${damage}`, a.text]);
  });
  const rules = Array.isArray(card.rules) ? card.rules : [];
  const head = join([kind, body]);   // "Pokémon — Basic" and "HP 60 · Lightning" are one block
  return join([head, ...abilities, ...attacks, ...rules, card.evolvesFrom ? `Evolves from ${card.evolvesFrom}` : '', card.flavorText], '\n\n');
}

export function yugiohText(card) {
  if (!card) return '';
  const stats = [
    card.attribute,
    card.level ? `Level ${card.level}` : card.rank ? `Rank ${card.rank}` : card.linkval ? `Link ${card.linkval}` : '',
    card.atk !== undefined && card.atk !== null ? `ATK ${card.atk}` : '',
    card.def !== undefined && card.def !== null ? `DEF ${card.def}` : '',
  ].filter(Boolean).join(' · ');
  return join([join([join([card.type, card.race], ' — '), stats]), card.desc], '\n\n');
}

// ---- Magic's symbols ({T}, {2}{B}, {W/U}, ...) as pictures --------------------------------------------------

const SYMBOL = /\{([A-Z0-9]{1,3}(?:\/[A-Z0-9]{1,3}){0,2})\}/g;

/** Scryfall's picture of one symbol: "{T}" -> .../card-symbols/T.svg, "{W/U}" -> WU.svg, "{B/P}" -> BP.svg. */
export const manaSymbolUrl = (code) => `https://svgs.scryfall.io/card-symbols/${String(code).replace(/\//g, '')}.svg`;

/** Card text as safe HTML with each {symbol} turned into its picture (the text stays as the alt, so it copies and reads aloud as before). */
export function manaSymbolsHtml(text) {
  return escapeHtml(text).replace(SYMBOL, (all, code) => `<img class="mana" src="${manaSymbolUrl(code)}" alt="${all}" loading="lazy">`);
}

/** A card's text as safe HTML for the card view: Magic's {symbols} and Pokémon's [energy costs] as pictures. */
export const cardTextHtml = (text) => energyCostsHtml(manaSymbolsHtml(text));

// ---- looking one card up ------------------------------------------------------------------------------------

const seen = new Map();   // catalog id -> text, for this visit

/** The plain text of a card (by `card.id`, the catalog id), '' when the site has none; throws when the site can't be reached. */
export async function lookUpCardText(card, fetchFn = (...args) => fetch(...args)) {
  const id = card && card.id;
  if (!id) return '';
  if (seen.has(id)) return seen.get(id);
  let text = '';
  if (card.game === 'mtg' || String(id).startsWith('mtg-')) {
    const uuid = String(id).replace(/^mtg-/, '');
    if (/^[0-9a-f-]{36}$/i.test(uuid)) text = scryfallText(await getJson(fetchFn, `https://api.scryfall.com/cards/${uuid}`));
  } else if (card.game === 'pokemon' || String(id).startsWith('pkm-')) {
    const pid = pokemonId(id);
    if (pid) {
      const select = 'name,supertype,subtypes,hp,types,abilities,attacks,rules,flavorText,evolvesFrom';
      const data = await getJson(fetchFn, `https://api.pokemontcg.io/v2/cards/${encodeURIComponent(pid)}?select=${select}`);
      text = pokemonText(data && data.data);
    }
  } else if (card.game === 'yugioh' || String(id).startsWith('ygo-')) {
    const code = yugiohPasscode(id);
    if (code) {
      const data = await getJson(fetchFn, `https://db.ygoprodeck.com/api/v7/cardinfo.php?id=${code}&misc=no`);
      text = yugiohText(data && Array.isArray(data.data) ? data.data[0] : null);
    }
  }
  if (seen.size >= 100) seen.delete(seen.keys().next().value);
  seen.set(id, text);
  return text;
}
