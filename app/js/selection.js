/**
 * selection.js
 * Which cards of a list are ticked while picking several at once. Pure: every function returns a new Set.
 */
/** `picked` with `id` ticked or unticked. */
export function toggle(picked, id) {
  const next = new Set(picked);
  if (next.has(id)) next.delete(id); else next.add(id);
  return next;
}

/** Everything in `ids` ticked, or (when all of them already are) nothing. */
export function toggleAll(picked, ids) {
  return ids.length > 0 && ids.every((id) => picked.has(id)) ? new Set() : new Set(ids);
}

/** Only the ticked ids that are still in `ids` (a card removed meanwhile drops out). */
export function keepPresent(picked, ids) {
  const here = new Set(ids);
  return new Set([...picked].filter((id) => here.has(id)));
}
