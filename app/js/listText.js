/**
 * listText.js
 * A list as plain text to paste into a forum, chat or trade post: a heading line, then "4x Lightning Bolt (M11) LP foil" per card (the
 * condition is left out when it is Near Mint). Every game is written. Pure.
 */
const ABBR = { 'Near Mint': 'NM', 'Lightly Played': 'LP', 'Moderately Played': 'MP', 'Heavily Played': 'HP', Damaged: 'DMG' };
const copiesOf = (c) => Math.max(0, Math.floor(Number(c && c.quantity) || 0));
const plain = (s) => String(s || '').replace(/\s+/g, ' ').trim();

/** { text, copies } for a list; text is '' when it has no cards. The side and maybe boards of a deck are left out. */
export function listAsText(list) {
  const cards = (list.cards || []).filter((c) => copiesOf(c) > 0 && c.board !== 'side' && c.board !== 'maybe');
  const copies = cards.reduce((n, c) => n + copiesOf(c), 0);
  if (!cards.length) return { text: '', copies: 0 };
  const lines = cards.map((c) => {
    const bits = [`${copiesOf(c)}x ${plain(c.name)}`];
    if (c.set) bits.push(`(${String(c.set).toUpperCase()})`);
    const cond = ABBR[c.condition];
    if (cond && cond !== 'NM') bits.push(cond);
    if (c.foil === true) bits.push('foil');
    return bits.join(' ');
  });
  return { text: `${plain(list.name) || 'List'} - ${copies} card${copies === 1 ? '' : 's'}\n${lines.join('\n')}\n`, copies };
}
