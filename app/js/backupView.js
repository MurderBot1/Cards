/**
 * backupView.js
 * Settings > Backup: save every list to a file, and restore from one (backup.js). Restoring only adds: nothing already here is changed.
 */
import { api } from './api.js';
import { describeBackup, makeBackup, readBackup, restoredName } from './backup.js';
import { saveTextFile } from './fileSave.js';
import { isSingleList } from './listKinds.js';
import { showToast } from './ui.js';

const $ = (id) => document.getElementById(id);
const rowKey = (c) => [c.name, c.set ?? '', c.game, c.condition || '', c.foil === true ? 'f' : '', c.language || '', c.number || ''].join('|');
const CHUNK = 500;

/** Adds the lists of a backup next to what is here; returns { lists, cards } added. */
export async function restoreLists(lists) {
  let existing = await api.getCollections();
  let cardsAdded = 0;
  for (const source of lists) {
    let target;
    if (isSingleList(source.kind)) {
      target = existing.find((l) => l.kind === source.kind) || await api.createCollection(source.kind === 'wishlist' ? 'Wishlist' : 'Tradelist', source.kind, { id: source.kind });
    } else {
      const extra = source.kind === 'deck' ? { game: source.game, format: source.format } : null;
      target = await api.createCollection(restoredName(source.name, existing.map((l) => l.name)), source.kind, extra);
    }
    const payload = source.cards.map(({ board, commander, owned, ...card }) => card);   // (the deck marks are set after)
    let latest = target;
    for (let i = 0; i < payload.length; i += CHUNK) latest = await api.addCardsToCollection(target.id, payload.slice(i, i + CHUNK));
    cardsAdded += source.cards.reduce((n, c) => n + c.quantity, 0);
    if (source.kind === 'deck') {
      const byKey = new Map(latest.cards.map((c) => [rowKey(c), c]));
      const owned = {};
      for (const card of source.cards) {
        const row = byKey.get(rowKey(card));
        if (!row) continue;
        if (card.board === 'side' || card.board === 'maybe') await api.setCardBoard(target.id, row.id, card.board);
        if (card.commander === true) await api.setCardCommander(target.id, row.id, true);
        if (Number(card.owned) > 0) owned[row.id] = Math.floor(card.owned);
      }
      if (Object.keys(owned).length) await api.setDeckOwned(target.id, owned);
    }
    existing = await api.getCollections();
  }
  return { lists: lists.length, cards: cardsAdded };
}

export function initBackup(onRestored) {
  const save = $('backup-save');
  const file = $('backup-file');
  if (!save || !file) return;
  save.addEventListener('click', async () => {
    const lists = await api.getCollections();
    if (!lists.length) { showToast('Nothing to back up yet'); return; }
    const stamp = new Date().toISOString().slice(0, 10);
    const result = await saveTextFile(`Binder backup ${stamp}.json`, JSON.stringify(makeBackup(lists), null, 2), 'application/json');
    showToast(result.ok ? `Saved to ${result.where}` : result.error, 3500);
  });
  $('backup-restore').addEventListener('click', () => file.click());
  file.addEventListener('change', async () => {
    const chosen = file.files && file.files[0];
    file.value = '';
    if (!chosen) return;
    const read = readBackup(await chosen.text());
    if (read.error) { showToast(read.error, 4000); return; }
    if (!read.lists.length) { showToast('That backup has no lists', 3500); return; }
    try {
      const done = await restoreLists(read.lists);
      if (onRestored) await onRestored();
      showToast(`Restored ${describeBackup(read.lists)}`, 4000);
      return done;
    } catch (err) {
      showToast(err.message || 'Could not restore that backup', 4000);
    }
  });
}
