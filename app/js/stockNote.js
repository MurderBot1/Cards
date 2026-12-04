/**
 * stockNote.js
 * How many are left, in words: "Only 2 left" (flagged `low`) when it is a few, plain "12 left" otherwise. Pure.
 */
export const LOW_STOCK = 3;

/** { text, low } for a count of copies for sale (a count that is not a whole number from 1 reads as no stock). */
export function stockNote(quantity) {
  const n = Math.floor(Number(quantity));
  if (!Number.isFinite(n) || n < 1) return { text: 'None left', low: true };
  if (n <= LOW_STOCK) return { text: n === 1 ? 'Last one' : `Only ${n} left`, low: true };
  return { text: `${n} left`, low: false };
}
