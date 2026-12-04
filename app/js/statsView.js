/**
 * statsView.js
 * The "Statistics" sheet on the Collection tab: totals across all collections (binderStats.js).
 */
import { binderStats } from './binderStats.js';
import { formatPrice } from './currency.js';
import { escapeHtml } from './dom.js';
import { loadPrices, pricesEnabled, unitPrice } from './prices.js';
import { openSheet } from './sheet.js';

const GAME_NAMES = { mtg: 'Magic: The Gathering', pokemon: 'Pokémon', yugioh: 'Yu-Gi-Oh!' };

function bars(rows, labelOf) {
  const max = Math.max(1, ...rows.map((r) => r.copies));
  return rows.map((r) => `<div class="stat-bar"><span class="stat-bar-label">${escapeHtml(labelOf(r))}</span><span class="stat-bar-track"><span style="width:${Math.round((r.copies / max) * 100)}%"></span></span><span class="stat-bar-n">${r.copies}</span></div>`).join('');
}

export function openStats(lists) {
  const sheet = openSheet({ title: 'Statistics', full: true });
  function render() {
    const s = binderStats(lists, pricesEnabled() ? unitPrice : null);
    if (!s.copies) {
      sheet.body.innerHTML = '<p class="hand-note">Nothing to count yet: add cards to a collection.</p>';
      return;
    }
    const value = s.value && s.value.priced ? `<div class="stat-tile"><span class="stat-n">${escapeHtml(formatPrice(s.value.total))}${s.value.unpriced ? '+' : ''}</span><span class="stat-l">worth</span></div>` : '';
    sheet.body.innerHTML = `
      <div class="stat-tiles">
        <div class="stat-tile"><span class="stat-n">${s.copies.toLocaleString('en-US')}</span><span class="stat-l">cards</span></div>
        <div class="stat-tile"><span class="stat-n">${s.different.toLocaleString('en-US')}</span><span class="stat-l">different</span></div>
        <div class="stat-tile"><span class="stat-n">${s.lists}</span><span class="stat-l">collection${s.lists === 1 ? '' : 's'}</span></div>
        ${value}
      </div>
      <h3 class="stat-h">By game</h3>${bars(s.byGame, (r) => GAME_NAMES[r.game] || r.game)}
      <h3 class="stat-h">By rarity</h3>${bars(s.byRarity, (r) => r.rarity)}
      ${s.top.length ? `<h3 class="stat-h">Most valuable</h3>${s.top.map((t) => `<div class="extras-row"><span class="extras-name">${escapeHtml(t.card.name)}${t.copies > 1 ? ` &times; ${t.copies}` : ''}</span><span class="extras-count">${escapeHtml(formatPrice(t.total))}</span></div>`).join('')}` : ''}`;
  }
  render();
  if (pricesEnabled()) loadPrices(lists.filter((l) => !l.kind || l.kind === 'collection').flatMap((l) => l.cards)).then((changed) => { if (changed) render(); }).catch(() => {});
}
