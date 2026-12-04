/**
 * highlight.js
 * Wraps the parts of a text that match the words of a search in <mark>, returning safe HTML (everything else is escaped). Pure.
 */
const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ESCAPES[c]);

export function highlight(text, query) {
  const source = String(text == null ? '' : text);
  const words = [...new Set(String(query || '').toLowerCase().split(/\s+/).filter((w) => w.length > 0))];
  if (!words.length) return esc(source);
  const lower = source.toLowerCase();
  // mark every stretch covered by any word
  const marked = new Array(source.length).fill(false);
  for (const word of words) {
    let at = lower.indexOf(word);
    while (at !== -1) {
      for (let i = at; i < at + word.length; i++) marked[i] = true;
      at = lower.indexOf(word, at + 1);
    }
  }
  let out = '';
  let i = 0;
  while (i < source.length) {
    let j = i;
    while (j < source.length && marked[j] === marked[i]) j++;
    const piece = esc(source.slice(i, j));
    out += marked[i] ? `<mark>${piece}</mark>` : piece;
    i = j;
  }
  return out;
}
