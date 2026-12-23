/**
 * shortcuts.js — keyboard shortcuts for the desktop:
 *   /      jumps to the search box of the page you are on (the shop's, or the open list's)
 *   n      adds a card (the + button of the open list)
 *   Esc    one step back (back.js): closes what is on top, else leaves the open list or settings page
 *   1 2 3  go to the Shop, Collection or Settings tab
 *   ?      lists the shortcuts
 */
import { openSheet } from './sheet.js';
import { goBack, topLayer } from './back.js';

/** True when the key press is going into a text box (so "/" must be typed, not act as a shortcut). */
export function isTyping(el) {
  if (!el || !el.tagName) return false;
  if (el.isContentEditable) return true;
  const tag = el.tagName.toLowerCase();
  if (tag === 'textarea' || tag === 'select') return true;
  if (tag !== 'input') return false;
  return !['button', 'checkbox', 'radio', 'submit', 'range', 'file'].includes((el.type || 'text').toLowerCase());
}

export const SHORTCUTS = [
  ['/', 'Search'],
  ['n', 'Add a card to the open list'],
  ['1', 'Shop'],
  ['2', 'Collection'],
  ['3', 'Settings'],
  ['Esc', 'Close what is open, or go back'],
  ['?', 'Show these shortcuts'],
];

/** The tab a number key opens (the same order as the tab bar). */
export const TAB_KEYS = { 1: 'shop', 2: 'collection', 3: 'settings' };

const SEARCH_IDS = ['market-search', 'collection-search-input'];

function visible(el) {
  return !!el && el.offsetParent !== null;
}

function focusSearch() {
  const target = SEARCH_IDS.map((id) => document.getElementById(id)).find(visible);
  if (!target) return false;
  target.focus();
  target.select();
  return true;
}

function showHelp() {
  const sheet = openSheet({ title: 'Keyboard shortcuts' });
  sheet.body.innerHTML = `<dl class="shortcut-list">${SHORTCUTS.map(([k, d]) => `<div><dt><kbd>${k}</kbd></dt><dd>${d}</dd></div>`).join('')}</dl>`;
}

export function initShortcuts() {
  // what was on top when Escape went down, noted before any other handler can close it: if one does, that was this press's step
  let onTop = null;
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape') onTop = topLayer(); }, true);
  document.addEventListener('keydown', (e) => {
    if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'Escape') {
      // (typing in a box with nothing on top: Esc stays with the box)
      if (e.repeat || (onTop && !onTop.isOpen()) || goBack({ pages: !isTyping(e.target) })) e.preventDefault();
      return;
    }
    if (isTyping(e.target)) return;
    if (e.key === '/') {
      if (focusSearch()) e.preventDefault();
    } else if (e.key === 'n' && !e.shiftKey) {
      const add = document.getElementById('fab-add-card');
      if (visible(add) && !document.querySelector('.overlay:not(.hidden)')) {
        e.preventDefault();
        add.click();
      }
    } else if (TAB_KEYS[e.key] && !document.querySelector('.overlay:not(.hidden)')) {
      const tab = document.querySelector(`.tab-btn[data-tab="${TAB_KEYS[e.key]}"]`);
      if (tab && tab.offsetParent !== null) { e.preventDefault(); tab.click(); }
    } else if (e.key === '?' && !document.querySelector('.overlay:not(.hidden)')) {
      e.preventDefault();
      showHelp();
    }
  });
}
