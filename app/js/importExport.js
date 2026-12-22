/**
 * importExport.js
 * The "Import" and "Export" buttons of a collection: reading a CSV file from Moxfield, Deckbox, ManaBox, the TCGplayer
 * app, Archidekt, Delver Lens or Binder itself into a collection (collectionCsv.js reads it, importMatch.js finds the
 * cards at Scryfall), and saving a collection as Binder's own CSV (fileSave.js).
 */
import { api } from './api.js';
import { exportCollectionCsv, exportFileName, parseCollectionCsv } from './collectionCsv.js';
import { buildCards, importPreview, matchMagicRows } from './importMatch.js';
import { printList } from './printList.js';
import { deckTextFileName, exportArchidekt, exportMoxfield } from './deckExport.js';
import { listAsText } from './listText.js';
import { saveTextFile } from './fileSave.js';
import { showToast } from './ui.js';

const MAGIC_FORMATS = new Set(['Moxfield', 'Deckbox', 'ManaBox', 'Archidekt']);
const GAME_NAMES = { mtg: 'Magic', pokemon: 'Pokémon', yugioh: 'Yu-Gi-Oh!' };

const $ = (id) => document.getElementById(id);
const els = {
  modal: $('modal-import'),
  title: $('import-title'),
  file: $('import-file'),
  text: $('import-text'),
  newGroup: $('import-new-group'),
  newName: $('import-new-name'),
  gameGroup: $('import-game-group'),
  game: $('import-game'),
  summary: $('import-summary'),
  result: $('import-result'),
  columns: $('import-columns'),
  columnsTitle: $('import-columns-title'),
  columnsTable: $('import-columns-table'),
  hasHeader: $('import-has-header'),
  preview: $('import-preview'),
  error: $('import-error'),
  bar: $('import-bar'),
  cancel: $('import-cancel'),
  go: $('import-go'),
};

let hooks = null;
let target = null;   // the collection being imported into, or null to make a new one
let parsed = null;   // the parse result of the text, when it is a collection file
let fileName = '';
let busy = false;
let game = 'mtg';
let staged = null;   // after "Preview": { matches, magicIndexes, preview }, waiting for "Add"
let nameColumn = null;   // the column tapped as the card names, for a file that doesn't say
let sample = null;       // that file's first rows, shown to tap on
let done = false;        // the cards are in and the sheet shows the result

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

function setGame(value) {
  game = value;
  els.game.querySelectorAll('button').forEach((b) => b.setAttribute('aria-selected', b.dataset.value === value ? 'true' : 'false'));
}

function refresh() {
  els.error.classList.add('hidden');
  els.bar.classList.add('hidden');
  const text = els.text.value;
  parsed = null;
  staged = null;
  els.preview.classList.add('hidden');
  els.preview.innerHTML = '';
  els.go.textContent = 'Preview';
  els.summary.textContent = '';
  showChips(null);
  els.gameGroup.classList.add('hidden');
  if (text.trim()) {
    const result = parseCollectionCsv(text, { nameColumn, hasHeader: sample ? els.hasHeader.checked : true });
    if (result.needsName) {
      sample = result.sample;
    } else if (!result.ok) {
      els.error.textContent = result.error;
      els.error.classList.remove('hidden');
    } else {
      parsed = result;
      // the Magic apps say what game it is; for other files (and the TCGplayer app, which covers several) ask
      const needsGame = !result.hasGame && !MAGIC_FORMATS.has(result.format);
      els.gameGroup.classList.toggle('hidden', !needsGame);
      if (!needsGame && !result.hasGame) setGame('mtg');
      const copies = result.rows.reduce((n, r) => n + r.quantity, 0);
      const lines = [`${result.format ? `${result.format} file` : 'CSV file'}: ${plural(copies, 'card')} in ${plural(result.rows.length, 'row')}.`];
      if (result.skipped) lines.push(`${plural(result.skipped, 'row')} with no name or a count of 0 will be skipped.`);
      if (result.assumedCondition) lines.push(`${plural(result.assumedCondition, 'row')} with no recognisable condition will be Near Mint.`);
      els.summary.textContent = lines.join('\n');
    }
  }
  showColumns();
  const needName = !target;
  els.go.disabled = busy || !parsed || (needName && !els.newName.value.trim());
}

// the first rows of a file with no name column: every column has a button to say "the names are here"
function showColumns() {
  els.columns.classList.toggle('hidden', !sample);
  els.columnsTable.innerHTML = '';
  if (!sample) return;
  els.columnsTitle.textContent = nameColumn === null ? 'Tap the card name column' : 'Card name column';
  const width = Math.max(...sample.map((r) => r.length));
  const columns = [...Array(width).keys()];
  const headed = els.hasHeader.checked;
  const titles = columns.map((i) => (headed && sample[0][i]) || `Column ${i + 1}`);
  const cls = (i) => (i === nameColumn ? ' class="is-name"' : '');
  els.columnsTable.innerHTML = `<table class="import-columns-table"><thead><tr>${columns.map((i) =>
    `<th${cls(i)}><button type="button" data-column="${i}" aria-pressed="${i === nameColumn}" aria-label="Card names are in ${escapeHtml(titles[i])}">${escapeHtml(titles[i])}</button></th>`).join('')}</tr></thead><tbody>${
    sample.slice(headed ? 1 : 0).map((r) => `<tr>${columns.map((i) => `<td data-column="${i}"${cls(i)}>${escapeHtml(r[i] || '')}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
}

// the result as chips; "N unmatched" opens the rows it counts
function showChips(summary) {
  els.result.innerHTML = '';
  els.result.classList.toggle('hidden', !summary);
  els.preview.classList.add('hidden');
  els.preview.innerHTML = '';
  if (!summary) return;
  const { copies, unmatched, added } = summary;
  els.result.innerHTML = `<span class="chip chip--accent">${added ? '\u2713 ' : ''}${plural(copies, 'card')}${added ? ' added' : ''}</span>` + (unmatched.length
    ? `<button type="button" class="chip chip--warn" aria-expanded="false" aria-controls="import-preview">? ${unmatched.length} unmatched</button>`
    : '<span class="chip">\u2713 All matched</span>');
  if (!unmatched.length) return;
  const rows = unmatched.slice(0, 50).map((u) => `<li><span class="import-flag" aria-hidden="true">?</span> ${u.quantity} × ${escapeHtml(u.name)}${u.set ? ` <span class="cart-line-meta">${escapeHtml(u.set)}</span>` : ''}</li>`).join('');
  els.preview.innerHTML = `<p class="import-preview-title">Kept as written, no picture or price</p><ul class="import-unmatched">${rows}</ul>${unmatched.length > 50 ? `<p class="field-hint">and ${unmatched.length - 50} more</p>` : ''}`;
  const chip = els.result.querySelector('button');
  chip.addEventListener('click', () => {
    const open = els.preview.classList.toggle('hidden') === false;
    chip.setAttribute('aria-expanded', String(open));
  });
}

// a new file or new text: the column picked for the last one means nothing now
function newSource() {
  nameColumn = null;
  sample = null;
  els.hasHeader.checked = true;
}

function setDone(value) {
  done = value;
  els.modal.classList.toggle('is-done', value);
}

async function readFile(file) {
  fileName = file.name.replace(/\.[^.]+$/, '');
  els.text.value = typeof file.text === 'function' ? await file.text() : await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = reject;
    reader.readAsText(file);
  });
  if (!target && !els.newName.value.trim()) els.newName.value = fileName.slice(0, 40);
  newSource();
  refresh();
}

function open(collection) {
  target = collection;
  parsed = null;
  fileName = '';
  els.file.value = '';
  els.text.value = '';
  els.newName.value = '';
  els.title.textContent = collection ? `Import into “${collection.name}”` : 'Import a collection';
  els.newGroup.classList.toggle('hidden', !!collection);
  setGame('mtg');
  setDone(false);
  newSource();
  refresh();
  els.modal.classList.remove('hidden');
}

function close() {
  if (busy) return;
  els.modal.classList.add('hidden');
}

const escapeHtml = (t) => String(t).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);

/** Step 1, "Preview": finds the Magic cards at Scryfall and shows what will happen, flagging the rows that could not be matched. Nothing is saved yet. */
async function runPreview() {
  const rows = parsed.rows;
  // Magic rows are matched to real cards at Scryfall; everything else goes in as written
  const magicIndexes = rows.map((r, i) => ((r.game || game) === 'mtg' ? i : -1)).filter((i) => i !== -1);
  const matches = new Map();
  if (magicIndexes.length) {
    els.summary.textContent = `Finding ${plural(magicIndexes.length, 'Magic row')} at Scryfall…`;
    const found = await matchMagicRows(magicIndexes.map((i) => rows[i]), {
      onProgress: (done, total) => {
        els.bar.max = total;
        els.bar.value = done;
        els.summary.textContent = `Finding Magic cards at Scryfall… ${done} of ${total}`;
      },
    });
    for (const [position, card] of found) matches.set(magicIndexes[position], card);
  }
  const preview = importPreview(rows, matches, magicIndexes);
  staged = { matches, magicIndexes, preview };
  const copies = rows.reduce((n, r) => n + r.quantity, 0);
  els.summary.textContent = '';
  if (magicIndexes.length) showChips({ copies, unmatched: preview.unmatched });
  els.go.textContent = preview.unmatched.length ? 'Add anyway' : `Add ${plural(copies, 'card')}`;
}

/** Step 2, "Add": saves the previewed cards. */
async function runAdd() {
  const rows = parsed.rows;
  const { matches, magicIndexes, preview } = staged;
  const cards = buildCards(rows, matches, game);
  els.summary.textContent = `Adding ${plural(cards.length, 'row')}…`;
  els.bar.removeAttribute('value');
  let collection = target;
  if (!collection) collection = await hooks.createCollection(els.newName.value.trim());
  const updated = await api.addCardsToCollection(collection.id, cards);
  const copies = cards.reduce((n, c) => n + c.quantity, 0);
  busy = false;
  els.cancel.disabled = false;
  hooks.imported(updated);
  if (!preview.unmatched.length) {
    els.modal.classList.add('hidden');
    showToast(`Imported ${plural(copies, 'card')}`);
    return;
  }
  // some cards weren't found: stay open and say which
  setDone(true);
  els.bar.classList.add('hidden');
  els.summary.textContent = '';
  showChips({ copies, unmatched: preview.unmatched, added: true });
  els.go.textContent = 'Done';
  els.go.disabled = false;
}

async function run() {
  if (done) { close(); return; }
  if (!parsed || busy) return;
  busy = true;
  els.go.disabled = true;
  els.cancel.disabled = true;
  els.error.classList.add('hidden');
  els.bar.classList.remove('hidden');
  els.bar.removeAttribute('value');  // (an indeterminate bar until there is a count to show)
  try {
    if (!staged) {
      await runPreview();
      busy = false;
      els.cancel.disabled = false;
      els.bar.classList.add('hidden');
      els.go.disabled = false;
    } else {
      await runAdd();
    }
  } catch (err) {
    busy = false;
    els.cancel.disabled = false;
    els.bar.classList.add('hidden');
    els.error.textContent = err && err.message ? err.message : "Couldn't import that file";
    els.error.classList.remove('hidden');
    els.go.disabled = false;
  }
}

async function exportActive() {
  const collection = hooks.getActiveCollection();
  if (!collection) return;
  if (!collection.cards.length) {
    showToast('Nothing to export yet');
    return;
  }
  const result = await saveTextFile(exportFileName(collection.name), exportCollectionCsv(collection));
  showToast(result.ok ? `Exported ${plural(collection.cards.length, 'row')} to ${result.where}` : result.error);
}

// the list as plain text on the clipboard, to paste into a forum or a message (a file when the clipboard is not available)
async function copyAsText() {
  const collection = hooks.getActiveCollection();
  if (!collection) return;
  const { text, copies } = listAsText(collection);
  if (!text) {
    showToast('Nothing to copy');
    return;
  }
  try {
    await navigator.clipboard.writeText(text);
    showToast(`Copied ${plural(copies, 'card')} as text`);
  } catch (e) {
    const result = await saveTextFile(deckTextFileName(collection.name), text, 'text/plain');
    showToast(result.ok ? `Saved to ${result.where}` : result.error);
  }
}

async function exportText(make) {
  const collection = hooks.getActiveCollection();
  if (!collection) return;
  const { text, skipped } = make(collection);
  if (!text) {
    showToast('No Magic cards to export');
    return;
  }
  const result = await saveTextFile(deckTextFileName(collection.name), text, 'text/plain');
  showToast(result.ok ? `Saved to ${result.where}${skipped ? ` (${plural(skipped, 'card')} from other games left out)` : ''}` : result.error);
}

/**
 * `hooks`: getActiveCollection() -> the open collection (or null); createCollection(name) -> a new collection;
 * imported(collection) -> called with the updated collection once its cards are in.
 */
export function initImportExport(h) {
  hooks = h;
  $('import-collection-btn').addEventListener('click', () => {
    const collection = hooks.getActiveCollection();
    if (collection) open(collection);
  });
  $('import-new-collection-btn').addEventListener('click', () => open(null));
  $('export-collection-btn').addEventListener('click', exportActive);
  $('print-list-btn').addEventListener('click', () => { const c = hooks.getActiveCollection(); if (c) printList(c); });
  $('copy-text-btn').addEventListener('click', copyAsText);
  $('export-moxfield-btn').addEventListener('click', () => exportText(exportMoxfield));
  $('export-archidekt-btn').addEventListener('click', () => exportText(exportArchidekt));
  els.cancel.addEventListener('click', close);
  els.modal.addEventListener('click', (e) => { if (e.target === els.modal) close(); });
  els.file.addEventListener('change', () => {
    const file = els.file.files && els.file.files[0];
    if (file) readFile(file).catch(() => {
      els.error.textContent = "Couldn't read that file";
      els.error.classList.remove('hidden');
    });
  });
  els.text.addEventListener('input', () => { newSource(); refresh(); });
  els.hasHeader.addEventListener('change', refresh);
  els.columnsTable.addEventListener('click', (e) => {
    const cell = e.target.closest('[data-column]');
    if (!cell || busy) return;
    nameColumn = Number(cell.dataset.column);
    refresh();
  });
  els.newName.addEventListener('input', refresh);
  els.game.addEventListener('click', (e) => {
    const button = e.target.closest('button');
    if (button) setGame(button.dataset.value);
  });
  els.go.addEventListener('click', run);
}

export { GAME_NAMES };
