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
  els.gameGroup.classList.add('hidden');
  if (text.trim()) {
    const result = parseCollectionCsv(text);
    if (!result.ok) {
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
  const needName = !target;
  els.go.disabled = busy || !parsed || (needName && !els.newName.value.trim());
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
  els.summary.textContent = `${plural(preview.matched, 'Magic row')} matched` + (preview.unmatched.length ? `, ${preview.unmatched.length} not found.` : '.') + ` ${plural(copies, 'card')} will be added.`;
  const flagged = preview.unmatched.slice(0, 50).map((u) => `<li><span class="import-flag" aria-hidden="true">!</span> ${u.quantity} × ${escapeHtml(u.name)}${u.set ? ` <span class="cart-line-meta">${escapeHtml(u.set)}</span>` : ''}</li>`).join('');
  els.preview.innerHTML = preview.unmatched.length
    ? `<p class="import-preview-title">Not found at Scryfall (added as written, without a picture or price):</p><ul class="import-unmatched">${flagged}</ul>${preview.unmatched.length > 50 ? `<p class="field-hint">and ${preview.unmatched.length - 50} more</p>` : ''}`
    : '<p class="import-preview-title import-preview-title--ok">Every card was found.</p>';
  els.preview.classList.remove('hidden');
  els.go.textContent = preview.unmatched.length ? 'Add anyway' : `Add ${plural(copies, 'card')}`;
}

/** Step 2, "Add": saves the previewed cards. */
async function runAdd() {
  const rows = parsed.rows;
  const { matches, magicIndexes } = staged;
  const cards = buildCards(rows, matches, game);
  els.summary.textContent = `Adding ${plural(cards.length, 'row')}…`;
  els.bar.removeAttribute('value');
  let collection = target;
  if (!collection) collection = await hooks.createCollection(els.newName.value.trim());
  const updated = await api.addCardsToCollection(collection.id, cards);
  const copies = cards.reduce((n, c) => n + c.quantity, 0);
  const unmatched = magicIndexes.length - magicIndexes.filter((i) => matches.has(i)).length;
  busy = false;
  els.cancel.disabled = false;
  els.modal.classList.add('hidden');
  hooks.imported(updated);
  showToast(
    `Imported ${plural(copies, 'card')}` +
      (unmatched ? ` — ${unmatched} Magic row${unmatched === 1 ? '' : 's'} couldn't be matched at Scryfall (kept as written)` : '')
  );
}

async function run() {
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
  els.text.addEventListener('input', refresh);
  els.newName.addEventListener('input', refresh);
  els.game.addEventListener('click', (e) => {
    const button = e.target.closest('button');
    if (button) setGame(button.dataset.value);
  });
  els.go.addEventListener('click', run);
}

export { GAME_NAMES };
