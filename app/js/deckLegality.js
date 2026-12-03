/**
 * deckLegality.js
 * Is a deck legal in a Magic format? Each card's legality comes from Scryfall (cardInfo.js: `legal` by format, as
 * "l" legal, "n" not legal, "b" banned, "r" restricted); the deck's size and copy limits are the format's rules. Pure:
 * what is known of each card is passed in.
 *
 * A card's `board` puts it in the sideboard ('side') or the maybeboard ('maybe'; never checked). The deck size counts the main deck only, the
 * copy limit counts main deck and sideboard together, and a sideboard holds at most 15. A Commander or Brawl deck is checked for having a
 * commander (cards marked `commander`), that each one is allowed to lead, and that no card is outside the commanders' color identity.
 */

export const FORMATS = [
  { key: 'standard', label: 'Standard', min: 60, copies: 4 },
  { key: 'pioneer', label: 'Pioneer', min: 60, copies: 4 },
  { key: 'modern', label: 'Modern', min: 60, copies: 4 },
  { key: 'legacy', label: 'Legacy', min: 60, copies: 4 },
  { key: 'vintage', label: 'Vintage', min: 60, copies: 4 },
  { key: 'pauper', label: 'Pauper', min: 60, copies: 4 },
  { key: 'commander', label: 'Commander', exact: 100, copies: 1 },
  { key: 'brawl', label: 'Brawl', exact: 60, copies: 1 },
];

const BASIC_LAND = /^(snow-covered )?(plains|island|swamp|mountain|forest)$|^wastes$/i;
// cards whose text lets a deck hold any number of them (7 for Seven Dwarves)
const ANY_NUMBER = new Set([
  'persistent petitioners', 'rat colony', 'relentless rats', 'shadowborn apostle', 'dragon\'s approach', 'slime against humanity',
  'hare apparent', 'templar knight',
]);
const SEVEN = new Set(['seven dwarves']);

const LEGALITY_WORDS = { n: 'Not legal', b: 'Banned', r: 'Restricted' };

/** The most cards a sideboard may hold in the formats that have one. */
export const SIDEBOARD_MAX = 15;

export const formatByKey = (key) => FORMATS.find((f) => f.key === key) || null;

const copiesOf = (card) => Math.max(0, Math.floor(Number(card && card.quantity) || 0));
const nameKey = (card) => String(card.name || '').trim().toLowerCase();
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** How a card stands in a format: "l", "n", "b" or "r", or null when not known (not looked up, or that format isn't in its data). */
export function cardStatus(info, formatKey) {
  return info && info.legal && typeof info.legal[formatKey] === 'string' ? info.legal[formatKey] : null;
}

/** The word to show for a card that isn't plainly legal ("Banned", "Not legal", "Restricted"), else ''. */
export function statusWord(status) {
  return LEGALITY_WORDS[status] || '';
}

// the most copies of a card a deck may hold in the format, or Infinity
function copyLimit(format, card, info) {
  const name = nameKey(card);
  if (BASIC_LAND.test(name) || ANY_NUMBER.has(name) || (info && info.basic)) return Infinity;
  if (SEVEN.has(name)) return Math.max(7, format.copies);
  if (cardStatus(info, format.key) === 'r') return 1;
  return format.copies;
}

const listNames = (names, max = 6) => (names.length <= max ? names.join(', ') : `${names.slice(0, max).join(', ')} and ${names.length - max} more`);

const IDENTITY_NAMES = { W: 'white', U: 'blue', B: 'black', R: 'red', G: 'green' };
const identityWords = (letters) => (letters ? [...letters].map((l) => IDENTITY_NAMES[l]).join(', ') : 'colorless');

/**
 * The Commander / Brawl checks, adding to `problems`: a commander is chosen (at most two), each may lead a deck, and every other card fits the commanders'
 * color identity. Returns how many cards could not be checked because they have not been looked up.
 */
function commanderChecks(format, magic, infoOf, problems) {
  const commanders = magic.filter((c) => c.commander === true);
  if (commanders.length === 0) {
    problems.push({ kind: 'commander', text: 'Choose a commander' });
    return 0;
  }
  if (commanders.length > 2) problems.push({ kind: 'commander', text: `At most 2 commanders (has ${commanders.length})` });
  // a card with no answer yet is counted by the caller; one whose old answer lacks the color identity is counted here
  const lacks = (info) => !!info && typeof info.identity !== 'string';
  let unknown = 0;
  const cannot = [];
  let allowed = '';
  let identityKnown = true;
  for (const c of commanders) {
    const info = infoOf(c);
    if (!info || lacks(info)) { identityKnown = false; if (lacks(info)) unknown += copiesOf(c); continue; }
    allowed += info.identity;
    const kind = info.cmdr;
    if (kind !== undefined && kind !== 'both' && !(kind === 'brawl' && format.key === 'brawl')) cannot.push(c.name);
  }
  if (cannot.length) problems.push({ kind: 'commander', text: `Can't be a commander: ${listNames(cannot)}` });
  if (!identityKnown) return unknown;   // can't tell the colors yet: the rest of the deck waits for it

  const outside = new Set();
  for (const c of magic) {
    if (c.commander === true) continue;
    const info = infoOf(c);
    if (!info) continue;
    if (lacks(info)) { unknown += copiesOf(c); continue; }
    if ([...info.identity].some((l) => !allowed.includes(l))) outside.add(c.name);
  }
  if (outside.size) problems.push({ kind: 'identity', text: `Outside the commander's colors (${identityWords([...new Set(allowed)].join(''))}): ${listNames([...outside])}` });
  return unknown;
}

/**
 * Checks a deck against one format: { format, verdict, problems: [{ kind, text }], notes, unchecked }.
 *   verdict: "legal", "illegal" (problems say why) or "unchecked" (nothing wrong so far, but some cards aren't known yet).
 *   kinds: "banned", "not-legal", "size", "copies", "sideboard".
 */
export function checkFormat(format, cards, infoOf) {
  const magic = (cards || []).filter((c) => c.game === 'mtg' && copiesOf(c) > 0 && c.board !== 'maybe');   // the maybeboard is not part of the deck
  const other = (cards || []).filter((c) => c.game !== 'mtg' && c.board !== 'maybe').reduce((n, c) => n + copiesOf(c), 0);
  const problems = [];
  let unchecked = 0;

  const banned = new Set();
  const notLegal = new Set();
  const byName = new Map();  // name -> { card, copies, info }
  let total = 0;
  let side = 0;
  for (const card of magic) {
    const info = infoOf(card);
    const status = cardStatus(info, format.key);
    if (status === null) unchecked += copiesOf(card);
    else if (status === 'b') banned.add(card.name);
    else if (status === 'n') notLegal.add(card.name);
    const key = nameKey(card);
    const entry = byName.get(key) || { card, copies: 0, info };
    entry.copies += copiesOf(card);
    if (info && !entry.info) entry.info = info;
    byName.set(key, entry);
    if (card.board === 'side') side += copiesOf(card);
    else total += copiesOf(card);
  }
  if (banned.size) problems.push({ kind: 'banned', text: `Banned: ${listNames([...banned])}` });
  if (notLegal.size) problems.push({ kind: 'not-legal', text: `Not legal in ${format.label}: ${listNames([...notLegal])}` });

  if (format.exact !== undefined && total !== format.exact) {
    problems.push({ kind: 'size', text: `Needs exactly ${format.exact} cards (has ${total})` });
  } else if (format.min !== undefined && total < format.min) {
    problems.push({ kind: 'size', text: `Needs at least ${format.min} cards (has ${total})` });
  }

  if (side > SIDEBOARD_MAX) problems.push({ kind: 'sideboard', text: `A sideboard holds at most ${SIDEBOARD_MAX} cards (has ${side})` });

  const over = [];
  for (const { card, copies, info } of byName.values()) {
    const limit = copyLimit(format, card, info);
    if (copies > limit) over.push(`${card.name} ×${copies} (max ${limit})`);
  }
  if (over.length) problems.push({ kind: 'copies', text: `Too many copies: ${listNames(over, 5)}` });

  const notes = [];
  if (format.key === 'commander' || format.key === 'brawl') unchecked += commanderChecks(format, magic.filter((c) => c.board !== 'side'), infoOf, problems);
  if (side > 0 && format.key !== 'commander' && format.key !== 'brawl') notes.push(`${plural(side, 'sideboard card')} counted toward the copy limit, not the deck size.`);
  if (other > 0) notes.push(`${plural(other, 'card')} from other games ${other === 1 ? "isn't" : "aren't"} checked.`);
  if (unchecked > 0) notes.push(`${plural(unchecked, 'card')} not looked up yet, so ${unchecked === 1 ? 'it is' : 'they are'} not checked.`);

  const verdict = problems.length ? 'illegal' : unchecked > 0 ? 'unchecked' : magic.length === 0 ? 'unchecked' : 'legal';
  return { format, verdict, problems, notes, unchecked };
}
