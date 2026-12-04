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

/** `lists` are all the lists; `onChanged` runs after cards were added to the tradelist. */
export function openTradeExtras(lists, onChanged) {
  const sheet = openSheet({ title: 'Trade extras', full: true });
  const extras = tradeExtras(lists);
  if (!extras.length) {
    sheet.body.innerHTML = '<p class="hand-note">No extras: you hold no more than a playset (or what a deck needs) of any card.</p>';
    return;
  }
  const copies = extras.reduce((n, e) => n + e.extra, 0);
  sheet.body.innerHTML = `
    <p class="hand-note">${copies} spare cop${copies === 1 ? 'y' : 'ies'} across ${extras.length} card${extras.length === 1 ? '' : 's'}. Playsets and the copies your decks need are kept.</p>
    <div class="extras-list">${extras.map((e) => `
      <div class="extras-row"><span class="extras-name">${escapeHtml(e.card.name)}</span><span class="extras-count">${e.extra} spare <small>(have ${e.owned}, keep ${e.keep})</small></span></div>`).join('')}</div>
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
