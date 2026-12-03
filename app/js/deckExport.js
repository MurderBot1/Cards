/**
 * deckExport.js
 * A list as plain deck text for other sites: Moxfield ("1 Sol Ring (CMR) 472", a foil card marked *F*) and Archidekt ("1x Sol Ring (cmr) 472", a foil
 * card marked *F*, a commander tagged [Commander{top}]). Both sites take this text pasted into their import box. Only Magic cards are written
 * (the formats are for Magic); `skipped` says how many copies of other games were left out. Pure.
 */

const copiesOf = (card) => Math.max(0, Math.floor(Number(card && card.quantity) || 0));
const plainName = (name) => String(name || '').replace(/\s+/g, ' ').trim();

function magicCards(collection) {
  const cards = (collection.cards || []).filter((c) => copiesOf(c) > 0);
  const magic = cards.filter((c) => c.game === 'mtg');
  const skipped = cards.filter((c) => c.game !== 'mtg').reduce((n, c) => n + copiesOf(c), 0);
  return { magic, skipped };
}

/** { text, skipped } in Moxfield's deck text: commanders first, then a blank line and the rest. */
export function exportMoxfield(collection) {
  const { magic, skipped } = magicCards(collection);
  const line = (c) => {
    const set = c.set ? ` (${String(c.set).toUpperCase()})${c.number ? ` ${c.number}` : ''}` : '';
    return `${copiesOf(c)} ${plainName(c.name)}${set}${c.foil === true ? ' *F*' : ''}`;
  };
  const commanders = magic.filter((c) => c.commander === true).map(line);
  const rest = magic.filter((c) => c.commander !== true).map(line);
  const text = [commanders.join('\n'), rest.join('\n')].filter(Boolean).join('\n\n');
  return { text: text ? `${text}\n` : '', skipped };
}

/** { text, skipped } in Archidekt's deck text. */
export function exportArchidekt(collection) {
  const { magic, skipped } = magicCards(collection);
  const lines = magic.map((c) => {
    const set = c.set ? ` (${String(c.set).toLowerCase()})${c.number ? ` ${c.number}` : ''}` : '';
    return `${copiesOf(c)}x ${plainName(c.name)}${set}${c.foil === true ? ' *F*' : ''}${c.commander === true ? ' [Commander{top}]' : ''}`;
  });
  return { text: lines.length ? `${lines.join('\n')}\n` : '', skipped };
}

/** A .txt file name for a list's export. */
export function deckTextFileName(name) {
  const clean = String(name || '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '').replace(/\s+/g, ' ').trim().slice(0, 80);
  return `${clean || 'Binder deck'}.txt`;
}
