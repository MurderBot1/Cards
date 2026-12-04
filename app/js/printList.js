/**
 * printList.js
 * "Print": a list laid out as a plain page for paper. printSections() groups the cards (commander, main deck or cards, sideboard, maybeboard),
 * printHtml() writes them, and printList() shows that page and opens the browser's print dialog (the print stylesheet hides the rest of the app).
 */
import { escapeHtml } from './dom.js';

const copiesOf = (c) => Math.max(0, Math.floor(Number(c && c.quantity) || 0));

/** [{ title, copies, rows: [{ qty, name, set }] }]: the commander first, then the main cards, then the sideboard and maybeboard; empty groups are left out. */
export function printSections(list) {
  const cards = (list.cards || []).filter((c) => copiesOf(c) > 0);
  const groups = [
    ['Commander', (c) => c.commander === true],
    [list.kind === 'deck' ? 'Main deck' : 'Cards', (c) => c.commander !== true && c.board !== 'side' && c.board !== 'maybe'],
    ['Sideboard', (c) => c.commander !== true && c.board === 'side'],
    ['Maybeboard', (c) => c.commander !== true && c.board === 'maybe'],
  ];
  return groups.map(([title, pick]) => {
    const rows = cards.filter(pick).sort((a, b) => String(a.name).localeCompare(String(b.name))).map((c) => ({ qty: copiesOf(c), name: String(c.name || ''), set: c.set ? String(c.set).toUpperCase() : '' }));
    return { title, copies: rows.reduce((n, r) => n + r.qty, 0), rows };
  }).filter((g) => g.rows.length);
}

export function printHtml(list) {
  const sections = printSections(list);
  const total = sections.reduce((n, s) => n + s.copies, 0);
  const body = sections.map((s) => `<h2>${escapeHtml(s.title)} (${s.copies})</h2><ul>${s.rows.map((r) => `<li><span class="print-qty">${r.qty}</span> ${escapeHtml(r.name)}${r.set ? ` <span class="print-set">${escapeHtml(r.set)}</span>` : ''}</li>`).join('')}</ul>`).join('');
  return `<h1>${escapeHtml(list.name || 'List')}</h1><p class="print-sub">${total} card${total === 1 ? '' : 's'}</p>${body}`;
}

/** Shows the page and prints it; the page goes away afterwards. */
export function printList(list) {
  const page = document.createElement('div');
  page.id = 'print-page';
  page.innerHTML = printHtml(list);
  document.body.appendChild(page);
  document.body.classList.add('is-printing');
  const done = () => { document.body.classList.remove('is-printing'); page.remove(); window.removeEventListener('afterprint', done); };
  window.addEventListener('afterprint', done);
  window.print();
  if (typeof window.matchMedia !== 'function' || !window.matchMedia('print').matches) setTimeout(done, 1000);   // (a browser that never says afterprint)
}
