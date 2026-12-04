/**
 * shortcuts.js — keyboard shortcuts for the desktop:
 *   /      jumps to the search box of the page you are on (the shop's, or the open list's)
 *   n      adds a card (the + button of the open list)
 *   Esc    closes the sheet on top: the fixed ones in index.html here (the sheets made in code close themselves, sheet.js)
 *   1 2 3  go to the Shop, Collection or Settings tab
 *   ?      lists the shortcuts
 */
import { openSheet } from './sheet.js';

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
  ['Esc', 'Close the open sheet, or go back'],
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

// the sheet on top, when it is one of the fixed ones (it has an id); sheet.js closes the others
function closeFixedSheet() {
  const open = [...document.querySelectorAll('.overlay:not(.hidden)')];
  const top = open[open.length - 1];
  if (!top || !top.id) return false;
  top.click();   // a tap on the dark area closes it
  if (!top.classList.contains('hidden')) {
    const close = top.querySelector('[aria-label="Close"], [data-close]');
    if (close) close.click();
  }
  return true;
}

function showHelp() {
  const sheet = openSheet({ title: 'Keyboard shortcuts' });
  sheet.body.innerHTML = `<dl class="shortcut-list">${SHORTCUTS.map(([k, d]) => `<div><dt><kbd>${k}</kbd></dt><dd>${d}</dd></div>`).join('')}</dl>`;
}

export function initShortcuts() {
  document.addEventListener('keydown', (e) => {
    if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'Escape') {
      if (closeFixedSheet()) { e.preventDefault(); return; }
      // nothing open on top: Esc is the Back button (out of an open list, or a settings page) when it is showing
      const back = document.getElementById('header-back-btn');
      if (!isTyping(e.target) && !document.querySelector('.overlay:not(.hidden), .more-menu:not(.hidden)') && visible(back)) {
        e.preventDefault();
        back.click();
      }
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
