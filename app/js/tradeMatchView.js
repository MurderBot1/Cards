/**
 * tradeMatchView.js
 * The "Find trades" sheet: type a friend's username and see what you could trade, from your wishlist and tradelist and
 * the ones they have made public (tradeMatch.js).
 */
import { accountRequest } from './api.js';
import { escapeHtml, gameName } from './dom.js';
import { openSheet } from './sheet.js';
import { matchTrades } from './tradeMatch.js';

const LAST_KEY = 'binder_trade_friend';

const rows = (cards, empty) => (cards.length
  ? `<ul class="trade-list">${cards.map((c) => `<li><span class="trade-name">${escapeHtml(c.name)}</span><span class="trade-meta">${escapeHtml([gameName(c.game), c.set].filter(Boolean).join(' · '))}</span><span class="trade-qty">×${c.copies}</span></li>`).join('')}</ul>`
  : `<p class="trade-none">${escapeHtml(empty)}</p>`);

/** `mine` is { tradelist, wishlist }: the cards of the person's own two lists. */
export function openTradeMatch(mine) {
  const sheet = openSheet({ title: 'Find trades' });
  sheet.body.innerHTML = `
    <form class="trade-form">
      <input class="field-input" type="search" name="friend" placeholder="Friend's username" aria-label="Friend's username" maxlength="32" autocapitalize="none" autocorrect="off" enterkeyhint="search" required>
      <button class="btn btn-primary" type="submit">Compare</button>
    </form>
    <div class="trade-result" aria-live="polite"><p class="trade-none">Your friend needs a public wishlist or tradelist.</p></div>`;
  const form = sheet.body.querySelector('form');
  const input = form.elements.friend;
  const out = sheet.body.querySelector('.trade-result');
  try { input.value = localStorage.getItem(LAST_KEY) || ''; } catch (e) { /* starts empty */ }

  let asked = 0;
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = input.value.trim();
    if (!name) return;
    input.blur();
    const turn = ++asked;
    out.innerHTML = '<p class="trade-none">Comparing…</p>';
    try {
      const theirs = await accountRequest(`/trade?user=${encodeURIComponent(name)}`, { method: 'GET' });
      if (turn !== asked) return;
      try { localStorage.setItem(LAST_KEY, theirs.username); } catch (err) { /* not remembered */ }
      const found = matchTrades(mine, { tradelist: theirs.tradelist || [], wishlist: theirs.wishlist || [] });
      // why a half is empty: a list that isn't there, or nothing in common
      const none = (mineList, theirList, mineWord, theirWord) => (!theirList ? `${theirs.username}'s ${theirWord} isn't public.`
        : !mineList.length ? `Your ${mineWord} is empty.` : 'No matches.');
      out.innerHTML = `
        <h3 class="trade-head">${escapeHtml(theirs.username)} has, you want (${found.theyHave.length})</h3>
        ${rows(found.theyHave, none(mine.wishlist, theirs.tradelist, 'wishlist', 'tradelist'))}
        <h3 class="trade-head">You have, ${escapeHtml(theirs.username)} wants (${found.youHave.length})</h3>
        ${rows(found.youHave, none(mine.tradelist, theirs.wishlist, 'tradelist', 'wishlist'))}`;
    } catch (err) {
      if (turn === asked) out.innerHTML = `<p class="trade-none">${escapeHtml(err.message || 'Could not compare')}</p>`;
    }
  });
  input.focus();
}
