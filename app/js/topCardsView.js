/**
 * topCardsView.js
 * The "Most valuable" sheet for one list: its ten priciest cards (topCards.js), with a note about cards that have no price yet.
 */
import { formatPrice } from './currency.js';
import { escapeHtml } from './dom.js';
import { loadPrices, pricesEnabled, unitPrice } from './prices.js';
import { openSheet } from './sheet.js';
import { topCards } from './topCards.js';

export function openTopCards(list) {
  const sheet = openSheet({ title: 'Most valuable', full: true });
  function render() {
    const { top, unpriced } = topCards(list.cards, unitPrice);
    if (!top.length) {
      sheet.body.innerHTML = `<p class="top-note">${list.cards.length ? 'No prices yet: they appear when the card sites answer.' : 'Nothing in this list yet.'}</p>`;
      return;
    }
    sheet.body.innerHTML = top.map((t) => `<div class="top-row"><span class="top-name">${escapeHtml(t.card.name)}${t.copies > 1 ? ` &times; ${t.copies}` : ''}</span><span class="top-count">${escapeHtml(formatPrice(t.total))}</span></div>`).join('')
      + (unpriced ? `<p class="top-note">${unpriced} card${unpriced === 1 ? ' has' : 's have'} no price yet.</p>` : '');
  }
  render();
  if (pricesEnabled()) loadPrices(list.cards).then((changed) => { if (changed) render(); }).catch(() => {});
}
