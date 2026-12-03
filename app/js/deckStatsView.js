/**
 * deckStatsView.js
 * Draws a deck's stats (deckStats.js): tiles for cards, lands, spells and value, and a bar showing the balance of its colors. The bar's segments
 * carry names and numbers in the legend, so no meaning rests on color alone.
 */
import { formatPrice } from './currency.js';

const escapeHtml = (text) => String(text).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const cap = (text) => text.charAt(0).toUpperCase() + text.slice(1);

/** The HTML of the stats block; `loading` says card data is still being fetched. */
export function deckStatsHtml(stats, { loading = false } = {}) {
  const tile = (label, value, note = '') => `<div class="stat-tile"><span class="stat-value">${escapeHtml(value)}</span><span class="stat-label">${escapeHtml(label)}</span>${note ? `<span class="stat-note">${escapeHtml(note)}</span>` : ''}</div>`;
  const value = stats.value && stats.value.priced > 0
    ? tile('Value', `${formatPrice(stats.value.total)}${stats.value.unpriced ? '+' : ''}`, stats.value.unpriced ? `${plural(stats.value.unpriced, 'card')} without a price` : '')
    : '';
  const magic = stats.lands + stats.spells > 0;
  const landShare = magic ? ` (${Math.round((stats.lands / (stats.lands + stats.spells)) * 100)}%)` : '';
  const tiles = [
    tile('Cards', String(stats.total)),
    magic ? tile('Lands', `${stats.lands}`, landShare.trim().replace(/[()]/g, '')) : '',
    magic ? tile('Spells', String(stats.spells), stats.avgMv === null ? '' : `avg mana value ${stats.avgMv.toFixed(1)}`) : '',
    value,
  ].join('');
  let balance = '';
  if (stats.balance.length) {
    const segments = stats.balance.map((b) => `<span class="curve-seg curve-seg--${b.key === 'C' ? 'C' : b.key}" style="flex-grow:${b.copies}" title="${cap(b.name)}: ${b.copies}"></span>`).join('');
    const legend = stats.balance.map((b) => `<li><span class="curve-swatch curve-seg--${b.key}" aria-hidden="true"></span>${cap(b.name)} ${Math.round(b.share * 100)}%</li>`).join('');
    balance = `<div class="stat-balance"><p class="stat-balance-title">Color balance</p>
      <div class="stat-bar" role="img" aria-label="Color balance: ${stats.balance.map((b) => `${b.name} ${Math.round(b.share * 100)}%`).join(', ')}">${segments}</div>
      <ul class="curve-legend">${legend}</ul></div>`;
  }
  const missing = stats.unknown > 0
    ? `<p class="field-hint">${plural(stats.unknown, 'card')} ${loading ? 'still being looked up' : 'not looked up yet'}, so not in the lands, spells or colors.</p>`
    : '';
  const other = stats.other > 0 ? `<p class="field-hint">${plural(stats.other, 'card')} from other games ${stats.other === 1 ? 'is' : 'are'} not in the lands, spells or colors.</p>` : '';
  return `<div class="deck-stats"><div class="stat-tiles">${tiles}</div>${balance}${missing}${other}</div>`;
}
