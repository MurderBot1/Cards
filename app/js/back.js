/**
 * back.js
 * One Back press (or Escape) does one step: close what is on top (the large card picture, a sheet, the scan list, a menu, select
 * mode), otherwise leave the open list, settings page or cart. With nothing left, Back leaves the app.
 *
 * Android calls window.binderBack() (MainActivity.kt); Escape calls goBack() (shortcuts.js). The website's Back button is the
 * browser's: while something is open an extra "guard" history entry (same address) is kept on top, so Back pops that entry and
 * closes the thing on top. A guard is never taken away when something closes by other means (history.back() there could cancel a
 * navigation, such as the one to a payment page): the next address replaces it, or the next Back steps over it.
 */

const SHOWN_OVERLAY = '.overlay:not(.hidden):not(.is-closing)';
// pressed when a tap on the dark area does not close a sheet (search, scan)
const CLOSERS = '[data-close], [aria-label="Close"], [id$="-cancel"], [id$="-close"]';

const onScreen = (el) => !!el && el.offsetParent !== null;

/** What is on top now, as { el, isOpen, close }, or null. Everything is closed through its own controls, so its clean-up runs. */
export function topLayer(doc = document) {
  const layer = (el, isOpen, close) => ({ el, isOpen, close });

  const zoom = doc.querySelector('.image-zoom');
  if (zoom) return layer(zoom, () => zoom.isConnected, () => zoom.click());

  const overlay = [...doc.querySelectorAll(SHOWN_OVERLAY)].pop();
  if (overlay) {
    // the scan screen's pulled-up list closes before the screen does
    const scans = overlay.id === 'modal-scan' ? doc.querySelector('.scan-session-backdrop:not(.hidden)') : null;
    if (scans) return layer(scans, () => !scans.classList.contains('hidden'), () => scans.click());
    const isOpen = () => overlay.isConnected && overlay.matches(SHOWN_OVERLAY);
    return layer(overlay, isOpen, () => {
      overlay.click();
      if (isOpen()) { const closer = overlay.querySelector(CLOSERS); if (closer) closer.click(); }
    });
  }

  const menu = doc.querySelector('.more-menu:not(.hidden)');
  if (onScreen(menu)) {
    return layer(menu, () => !menu.classList.contains('hidden'), () => {
      const button = menu.parentElement.querySelector('[aria-haspopup="menu"]');
      button.click();
      button.focus();
    });
  }

  const select = doc.querySelector('#select-bar:not(.hidden)');
  if (onScreen(select)) return layer(select, () => !select.classList.contains('hidden'), () => doc.getElementById('select-done').click());

  return null;
}

/** One step back. False when there is nothing to step back from (the app can be left). */
export function goBack({ pages = true } = {}) {
  const top = topLayer();
  if (top) { top.close(); return true; }
  const back = pages ? document.getElementById('header-back-btn') : null;
  if (back && !back.classList.contains('hidden') && onScreen(back)) { back.click(); return true; }
  return false;
}

// ---- the website's history ------------------------------------------------------------------------------------------------

let watching = false;
let guard = null;   // the address of the guard entry we are on, or null

function ensureGuard() {
  if (!watching || guard !== null || !topLayer()) return;
  try {
    window.history.pushState({ binderGuard: true }, '', window.location.href);
    guard = window.location.pathname;
  } catch (e) { /* no guard: Back moves the page underneath */ }
}

export function initBackHistory() {
  watching = true;
  if (window.history.state && window.history.state.binderGuard) guard = window.location.pathname;   // reloaded on a guard
  new MutationObserver(ensureGuard).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
  ensureGuard();
}

/** The app's address changes (app.js): it takes the guard's place, so no extra entry is left behind. */
export function writeAddress(url, replace) {
  try {
    window.history[replace || guard !== null ? 'replaceState' : 'pushState'](null, '', url);
    guard = null;
  } catch (e) { /* the address stays as it was */ }
  ensureGuard();
}

function closeAll() {
  for (let top = topLayer(); top; top = topLayer()) {
    top.close();
    if (top.isOpen()) return;   // it will not close (busy)
  }
}

/** For popstate. True when this Back was used up here; false when app.js should open the address it landed on. */
export function handleBack(event) {
  const was = guard;
  guard = null;
  if (event.state && event.state.binderGuard) {   // forward, onto a guard: the page under it is already showing
    guard = window.location.pathname;
    return true;
  }
  if (was === null || was !== window.location.pathname) { closeAll(); return false; }   // a real move: nothing stays open over it
  const top = topLayer();
  if (!top) { window.history.back(); return true; }   // a left-over guard: go on to the real step
  top.close();
  ensureGuard();
  return true;
}
