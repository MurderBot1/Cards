/**
 * settingsPages.js
 * Settings is a short list of rows, each with a line saying where it stands ("Signed in as Julie", "Dark · Medium"), and each row
 * opens its own page. On a phone the list and a page take turns (the header's back arrow returns to the list); on a wide window
 * the list sits on the left and the chosen page on the right.
 * openSettingsSection('orders') opens a page from elsewhere (coming back from paying, or from Stripe). Whenever a page is shown it
 * is announced with a 'binder:settings-open' event (detail: its name), so the pages that load their own data (selling, orders,
 * saved cards) fetch it only when they are looked at.
 */
import { newCondition } from './newCondition.js';
import { priceCurrency } from './currency.js';
import { escapeHtml } from './dom.js';
import { isAdminUser } from './reportsView.js';
import { getSession } from './session.js';
import { getSettings } from './settings.js';
import { getSellerState } from './shop.js';

const icon = (path) => `<svg viewBox="0 0 24 24" aria-hidden="true">${path}</svg>`;
const CHEVRON = '<svg class="settings-row-chev" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>';

const THEMES = { light: 'Light', dark: 'Dark', system: 'System', contrast: 'High contrast' };
const SIZES = { small: 'Small', medium: 'Medium', large: 'Large' };

// the rows, in order: `sub` is the line under the title, read each time the list is shown
const PAGES = [
  { name: 'account', title: 'Account', icon: icon('<path d="M20 21a8 8 0 10-16 0"/><circle cx="12" cy="8" r="5"/>'),
    sub: () => { const s = getSession(); return s ? `Signed in as ${s.username}` : 'Not signed in'; } },
  { name: 'selling', title: 'Selling', icon: icon('<path d="M3 9l1.5-5h15L21 9M3 9v10a1 1 0 001 1h16a1 1 0 001-1V9M3 9h18M9 20v-6h6v6"/>'),
    sub: () => { const { seller, ready } = getSellerState(); return ready ? 'Ready to sell' : seller ? 'Finish setting up' : 'Not selling yet'; } },
  { name: 'orders', title: 'Orders', icon: icon('<path d="M6 2l1.5 4.5M18 2l-1.5 4.5M3 6.5h18l-1.7 12.2a2 2 0 01-2 1.8H6.7a2 2 0 01-2-1.8L3 6.5z"/>'), sub: () => 'Purchases and sales' },
  { name: 'reports', title: 'Reports', adminOnly: true, icon: icon('<path d="M5 21V4m0 0h11l-2 4 2 4H5"/>'), sub: () => 'Listings and sellers people reported' },
  { name: 'payment', title: 'Shipping & cards', icon: icon('<rect x="3" y="6" width="18" height="13" rx="2"/><path d="M3 10.5h18M7 15h3"/>'), sub: () => 'Address and saved cards' },
  { name: 'appearance', title: 'Appearance', icon: icon('<circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6L7 7M17 17l1.4 1.4M18.4 5.6L17 7M7 17l-1.4 1.4"/>'),
    sub: () => { const s = getSettings() || {}; return `${THEMES[s.theme] || 'Dark'} · ${SIZES[s.fontSize] || 'Medium'}`; } },
  { name: 'prices', title: 'Prices', icon: icon('<circle cx="12" cy="12" r="9"/><path d="M14.5 9.2c-.4-.8-1.4-1.2-2.5-1.2-1.4 0-2.5.7-2.5 1.8 0 2.5 5 1.4 5 3.9 0 1.1-1.1 1.8-2.5 1.8-1.2 0-2.2-.5-2.6-1.4M12 6.5V8m0 8v1.5"/>'), sub: () => priceCurrency() },
  { name: 'cards', title: 'Adding cards', icon: icon('<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M12 9v6M9 12h6"/>'), sub: () => `New cards are ${newCondition()}` },
  { name: 'backup', title: 'Backup', icon: icon('<path d="M12 16V4M8 8l4-4 4 4M4 16v3a1 1 0 001 1h14a1 1 0 001-1v-3"/>'), sub: () => 'Save and restore your lists' },
  { name: 'scanner', title: 'Scanner', appOnly: true, icon: icon('<path d="M4 8V6a2 2 0 012-2h2M16 4h2a2 2 0 012 2v2M20 16v2a2 2 0 01-2 2h-2M8 20H6a2 2 0 01-2-2v-2M4 12h16"/>'), sub: () => { const s = getSettings() || {}; return s.detectionMode === 'corner' ? 'Camera, scan quality and corner detection' : 'Camera and scan quality'; } },
  { name: 'updates', title: 'Updates', appOnly: true, icon: icon('<path d="M12 4v11M8 11l4 4 4-4M4 19h16"/>'), sub: () => 'Keep Binder up to date' },
];

const narrow = () => !!(window.matchMedia && window.matchMedia('(max-width: 720px)').matches);
const scroller = () => document.querySelector('#view-settings .settings-scroll');
const groups = () => [...document.querySelectorAll('#view-settings .settings-group[data-section]')];
const announce = (name) => window.dispatchEvent(new CustomEvent('binder:settings-open', { detail: name }));

let onNavigate = null;
let home = null;
let current = '';   // the page that is open ('' is the list, on a phone)

const titleOf = (name) => (PAGES.find((p) => p.name === name) || {}).title || 'Settings';

function drawRows() {
  home.innerHTML = PAGES.filter((p) => !p.adminOnly || isAdminUser()).map((p) => `
    <button class="settings-row" type="button" data-section="${p.name}"${p.appOnly ? ' data-app-only' : ''}>
      <span class="settings-row-icon">${p.icon}</span>
      <span class="settings-row-text"><span class="settings-row-title">${p.title}</span><span class="settings-row-sub">${escapeHtml(p.sub())}</span></span>
      ${CHEVRON}
    </button>`).join('');
  markCurrent();
}

function markCurrent() {
  for (const row of home.querySelectorAll('.settings-row')) {
    const on = row.dataset.section === current && !narrow();
    row.classList.toggle('is-active', on);
    if (on) row.setAttribute('aria-current', 'page'); else row.removeAttribute('aria-current');
  }
}

function show(name) {
  current = name;
  for (const g of groups()) g.classList.toggle('is-open', g.dataset.section === name);
  const root = scroller();
  if (root) root.dataset.mode = name ? 'page' : 'home';
  markCurrent();
  if (onNavigate) onNavigate({ inPage: !!name && narrow(), title: name && narrow() ? titleOf(name) : 'Settings', name });
  if (name) announce(name);
}

/** Opens one page (on a phone it replaces the list; on a wide window it fills the right-hand side). */
export function openSettingsSection(name) {
  if (!groups().some((g) => g.dataset.section === name)) return;
  drawRows();
  show(name);
  const root = scroller();
  if (root) root.scrollTop = 0;
}

/** Back to the list on a phone; on a wide window the first page stays open beside it. */
export function showSettingsHome() {
  if (!home) return;
  drawRows();
  show(narrow() ? '' : (current || 'account'));
}

/** The page that is open ('' is the list, on a phone). */
export function currentSettingsPage() {
  return current;
}

/** True while a page is open over the list on a phone (the header's back arrow is then showing). */
export function isInSettingsPage() {
  return narrow() && !!current;
}

export function closeSettingsPage() {
  show('');
}

/** `onNavigate({ inPage, title })` tells the header what to show. */
export function initSettingsPages(options = {}) {
  onNavigate = options.onNavigate || null;
  const root = scroller();
  if (!root) return;
  home = document.createElement('nav');
  home.className = 'settings-home';
  home.setAttribute('aria-label', 'Settings');
  root.prepend(home);
  home.addEventListener('click', (e) => {
    const row = e.target.closest('.settings-row');
    if (row) openSettingsSection(row.dataset.section);
  });
  // the line under a row changes with who is signed in and with the seller's progress
  const refresh = () => { if (home) drawRows(); };
  window.addEventListener('binder:session', refresh);
  window.addEventListener('binder:seller', refresh);
  window.addEventListener('binder:admin', refresh);
  window.addEventListener('resize', () => { if (home && current) show(narrow() ? current : current); });
  showSettingsHome();
}
