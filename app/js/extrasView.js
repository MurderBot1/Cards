/**
 * extrasView.js
 * "Trade extras" sheet: the cards you hold more of than a playset or any deck needs (tradeExtras.js), with one button that puts them
 * on the tradelist.
 */
import { api } from './api.js';
import { escapeHtml } from './dom.js';
import { kindWords } from './listKinds.js';
import { openSheet } from './sheet.js';
import { tradeExtras, tradelistCards } from './tradeExtras.js';
import { showToast } from './ui.js';

// a dot for each copy that stays; a deck that needs many of one card gets one dot and the number
const keptPips = (keep) => `<span class="pips" title="${keep} kept" aria-hidden="true">${keep <= 8 ? '<span class="pip"></span>'.repeat(keep) : `<span class="pip"></span>&times;${keep}`}</span>`;

/** `lists` are all the lists; `onChanged` runs after cards were added to the tradelist. */
export function openTradeExtras(lists, onChanged) {
  const sheet = openSheet({ title: 'Trade extras', full: true });
  const extras = tradeExtras(lists);
  if (!extras.length) {
    sheet.body.innerHTML = '<div class="empty-state"><div class="empty-icon"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12l5 5L19 7"/></svg></div><p>Nothing spare</p></div>';
    return;
  }
  const copies = extras.reduce((n, e) => n + e.extra, 0);
  const tile = (n, label) => `<div class="stat-tile"><span class="stat-n">${n}</span><span class="stat-l">${label}</span></div>`;
  sheet.body.innerHTML = `
    <div class="stat-tiles">${tile(copies, `spare cop${copies === 1 ? 'y' : 'ies'}`)}${tile(extras.length, `card${extras.length === 1 ? '' : 's'}`)}</div>
    <p class="extras-key"><span class="pip" aria-hidden="true"></span> kept <span class="chip chip--accent">+N</span> spare</p>
    <div class="extras-list">${extras.map((e) => `
      <div class="extras-row"><span class="extras-name">${escapeHtml(e.card.name)}</span><span class="extras-count">${keptPips(e.keep)}<span class="chip chip--accent" aria-hidden="true">+${e.extra}</span><span class="sr-only">${e.extra} spare (have ${e.owned}, keep ${e.keep})</span></span></div>`).join('')}</div>
    <div class="hand-actions"><button class="btn btn-primary" type="button" id="extras-to-tradelist">Add all to tradelist</button></div>`;
  const button = sheet.body.querySelector('#extras-to-tradelist');
  button.addEventListener('click', async () => {
    button.disabled = true;
    try {
      let list = lists.find((l) => l.kind === 'tradelist');
      if (!list) list = await api.createCollection(kindWords('tradelist').tab, 'tradelist', { id: 'tradelist' });
      await api.addCardsToCollection(list.id, tradelistCards(extras));
      showToast(`Added ${copies} card${copies === 1 ? '' : 's'} to your tradelist`, 3000);
      if (onChanged) await onChanged();
      sheet.close();
    } catch (err) {
      button.disabled = false;
      showToast(err.message || 'Could not add to your tradelist', 3500);
    }
  });
}
