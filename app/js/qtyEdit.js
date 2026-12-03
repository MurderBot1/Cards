/**
 * qtyEdit.js
 * Double-click (or double-tap) a quantity to type the number instead of tapping + many times. Enter or leaving the box saves, Escape cancels.
 */

/** Turns typed text into a whole number from min to max, or null when it is not a number. */
export function parseQuantity(text, min = 0, max = 999) {
  const trimmed = String(text).trim();
  if (!/^\d+$/.test(trimmed)) return null;
  return Math.min(max, Math.max(min, parseInt(trimmed, 10)));
}

/**
 * Makes `span` (the number between the - and + buttons) editable on a double-click. `getValue()` is the current number, `onCommit(n)` is called with a new,
 * different one (the caller redraws).
 */
export function makeQuantityEditable(span, { getValue, onCommit, min = 0, max = 999 }) {
  span.title = 'Double-click to type a number';
  span.classList.add('qty-value');
  span.addEventListener('dblclick', (e) => {
    e.stopPropagation();
    if (span.dataset.editing === '1') return;
    span.dataset.editing = '1';
    const input = document.createElement('input');
    input.type = 'text';
    input.inputMode = 'numeric';
    input.className = 'qty-input';
    input.value = String(getValue());
    input.setAttribute('aria-label', 'Quantity');
    span.hidden = true;
    span.after(input);
    input.focus();
    input.select();
    let finished = false;
    const finish = (save) => {
      if (finished) return;
      finished = true;
      const next = save ? parseQuantity(input.value, min, max) : null;
      input.remove();
      span.hidden = false;
      delete span.dataset.editing;
      if (next !== null && next !== getValue()) onCommit(next);
    };
    input.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter') { ev.preventDefault(); finish(true); }
      if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); finish(false); }
    });
    input.addEventListener('blur', () => finish(true));
    input.addEventListener('click', (ev) => ev.stopPropagation());
  });
}
