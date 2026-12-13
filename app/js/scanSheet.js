// The "scanned this session" sheet on the scan screen. The newest scan shows under the camera; the rest of the cards
// are behind a handle that is pulled up (dragged, tapped, or opened with the keyboard) to reveal the whole list.
//
// The sheet is always in the page, just moved down so that only its handle and the newest card show (--scan-peek,
// measured here from the real rows so it follows the font size). Opening moves it back up over the scan screen.
// With one card or none there is nothing more to reveal, so the handle does nothing and the sheet stays closed.

const DRAG_START_PX = 6;       // movement under this is a tap, not a drag
const FLICK_PX_PER_MS = 0.4;   // a release this fast decides the direction by itself

// Whether a released drag leaves the sheet open. `offset` is how far down the sheet was dragged from fully open
// (0 = open, `max` = closed); `velocity` is px/ms, negative = moving up.
export function settleSheet({ offset, max, velocity = 0 }) {
  if (!(max > 0)) return false;
  if (velocity <= -FLICK_PX_PER_MS) return true;
  if (velocity >= FLICK_PX_PER_MS) return false;
  return offset < max / 2;
}

export function initScanSheet({ root, sheet, handle, list, backdrop, more }) {
  let open = false;
  let drag = null;

  const rows = () => Array.from(list.children);
  const canOpen = () => rows().length > 1;

  // how much of the sheet shows when it is closed: the handle plus the newest card
  function measurePeek() {
    const first = list.firstElementChild;
    const pad = parseFloat(getComputedStyle(sheet).paddingBottom) || 0;
    const peek = handle.offsetHeight + (first ? first.offsetHeight + 6 : 0) + pad;
    if (peek > 0) root.style.setProperty('--scan-peek', `${Math.ceil(peek)}px`);
  }
  const maxOffset = () => Math.max(0, sheet.offsetHeight - (parseFloat(getComputedStyle(root).getPropertyValue('--scan-peek')) || 0));

  function apply() {
    sheet.classList.toggle('is-open', open);
    handle.setAttribute('aria-expanded', String(open));
    more.textContent = open ? 'Pull down to close' : 'Pull up for all';
    backdrop.classList.toggle('hidden', !open);
    // the cards behind the handle can't be tabbed to or read out while they are out of sight
    rows().forEach((row, i) => {
      const hidden = !open && i > 0;
      row.inert = hidden;
      if (hidden) row.setAttribute('aria-hidden', 'true');
      else row.removeAttribute('aria-hidden');
    });
  }

  function setOpen(next) {
    open = next && canOpen();
    apply();
  }

  function refresh() {
    measurePeek();
    if (!canOpen()) open = false;
    more.classList.toggle('hidden', !canOpen());
    handle.style.cursor = canOpen() ? '' : 'default';
    apply();
  }

  handle.addEventListener('pointerdown', (e) => {
    if (e.button > 0 || !canOpen()) return;
    drag = { id: e.pointerId, startY: e.clientY, startOffset: open ? 0 : maxOffset(), max: maxOffset(), y: e.clientY, t: performance.now(), velocity: 0, moved: false, offset: open ? 0 : maxOffset() };
    try { handle.setPointerCapture(e.pointerId); } catch { /* not capturable: the move events still arrive while the pointer is over the handle */ }
  });
  handle.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const dy = e.clientY - drag.startY;
    if (!drag.moved && Math.abs(dy) < DRAG_START_PX) return;
    if (!drag.moved) {
      drag.moved = true;
      sheet.classList.add('is-dragging');
    }
    const now = performance.now();
    if (now > drag.t) drag.velocity = (e.clientY - drag.y) / (now - drag.t);
    drag.y = e.clientY;
    drag.t = now;
    drag.offset = Math.min(drag.max, Math.max(0, drag.startOffset + dy));
    sheet.style.transform = `translateY(${drag.offset}px)`;
  });
  const finish = (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const d = drag;
    drag = null;
    sheet.classList.remove('is-dragging');
    sheet.style.transform = '';
    if (!d.moved) setOpen(!open);                       // a tap
    else setOpen(settleSheet({ offset: d.offset, max: d.max, velocity: d.velocity }));
  };
  handle.addEventListener('pointerup', finish);
  handle.addEventListener('pointercancel', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    drag = null;
    sheet.classList.remove('is-dragging');
    sheet.style.transform = '';
  });
  // Enter / Space on the focused handle: the browser sends a click with no pointer (detail 0). Real taps and drags are
  // already handled by the pointer events above, so their clicks are ignored.
  handle.addEventListener('click', (e) => {
    if (e.detail === 0) setOpen(!open);
  });
  backdrop.addEventListener('click', () => setOpen(false));
  // Escape closes the open list first; only a second one goes on to close the scan screen
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && open) {
      e.stopImmediatePropagation();
      e.preventDefault();
      setOpen(false);
    }
  }, true);

  // the list is filled in by collections.js; follow it (and the window size) without it having to call in
  new MutationObserver(refresh).observe(list, { childList: true });
  window.addEventListener('resize', refresh);
  refresh();

  return { refresh, open: () => setOpen(true), close: () => setOpen(false), isOpen: () => open };
}
