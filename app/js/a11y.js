/**
 * a11y.js — what a screen reader and a keyboard need from the sheets (dialogs):
 *   - every sheet is announced as a dialog with its title as the name,
 *   - opening one moves the focus into it, Tab stays inside it, and closing it puts the focus back where it was,
 *   - toasts are read out.
 * Sheets are found as they appear (the fixed ones in index.html show and hide with the `hidden` class, the ones made in code are added and removed).
 */

/** Where Tab or Shift+Tab goes from `active` among `items` while trapped in a dialog: the item to focus, or null to let the browser move on. */
export function trapTarget(items, active, shift) {
  if (!items.length) return null;
  const i = items.indexOf(active);
  if (i === -1) return items[shift ? items.length - 1 : 0];   // focus is outside: bring it in
  if (shift && i === 0) return items[items.length - 1];
  if (!shift && i === items.length - 1) return items[0];
  return null;
}

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
const shown = (el) => el.offsetParent !== null || el.getClientRects().length > 0;
const focusablesIn = (root) => [...root.querySelectorAll(FOCUSABLE)].filter(shown);

let counter = 0;
function labelDialog(overlay) {
  const sheet = overlay.querySelector('.sheet');
  if (!sheet || sheet.hasAttribute('data-a11y')) return;
  sheet.setAttribute('data-a11y', '');
  if (!sheet.hasAttribute('role')) sheet.setAttribute('role', 'dialog');
  sheet.setAttribute('aria-modal', 'true');
  const title = sheet.querySelector('.sheet-title');
  if (title && !sheet.hasAttribute('aria-labelledby')) {
    if (!title.id) title.id = `sheet-title-${++counter}`;
    sheet.setAttribute('aria-labelledby', title.id);
  }
}

export function initA11y() {
  const opened = new Map();   // overlay -> the element that had focus before it opened

  const isOpen = (overlay) => overlay.isConnected && !overlay.classList.contains('hidden');
  const openOverlays = () => [...document.querySelectorAll('.overlay')].filter(isOpen);

  function sync() {
    for (const overlay of document.querySelectorAll('.overlay')) {
      labelDialog(overlay);
      if (isOpen(overlay) && !opened.has(overlay)) {
        opened.set(overlay, document.activeElement);
        const sheet = overlay.querySelector('.sheet') || overlay;
        if (!sheet.contains(document.activeElement)) {
          if (!sheet.hasAttribute('tabindex')) sheet.setAttribute('tabindex', '-1');
          const first = focusablesIn(sheet).find((el) => !el.matches('[data-close], [aria-label="Close"]')) || focusablesIn(sheet)[0] || sheet;
          first.focus({ preventScroll: true });
        }
      }
    }
    for (const [overlay, before] of [...opened]) {
      if (isOpen(overlay)) continue;
      opened.delete(overlay);
      if (before && before.isConnected && typeof before.focus === 'function') before.focus({ preventScroll: true });
    }
  }

  new MutationObserver(sync).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
  sync();

  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Tab' || e.ctrlKey || e.metaKey || e.altKey) return;
    const top = openOverlays().pop();
    if (!top) return;
    const target = trapTarget(focusablesIn(top.querySelector('.sheet') || top), document.activeElement, e.shiftKey);
    if (target) { e.preventDefault(); target.focus(); }
  });

  const toast = document.getElementById('toast');
  if (toast) { toast.setAttribute('role', 'status'); toast.setAttribute('aria-live', 'polite'); }
}
