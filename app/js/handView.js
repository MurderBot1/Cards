/**
 * handView.js
 * The "Sample hand" sheet of a deck: the opening seven (card art, or the name when there is none), with buttons to draw a
 * new hand, mulligan, or draw the next card. The logic is in sampleHand.js.
 */
import { cardInfo } from './cardInfo.js';
import { escapeHtml } from './dom.js';
import { deal, drawOne, landCount, libraryOf } from './sampleHand.js';
import { openSheet } from './sheet.js';

const cardHtml = (c) => (typeof c.image === 'string' && /^https:\/\//.test(c.image)
  ? `<img class="hand-card" src="${escapeHtml(c.image)}" alt="${escapeHtml(c.name)}" loading="lazy">`
  : `<span class="hand-card hand-card--name">${escapeHtml(c.name)}</span>`);

export function openSampleHand(deck) {
  const sheet = openSheet({ title: 'Sample hand', full: true });
  const total = libraryOf(deck.cards).length;
  let game = null;
  let mulligans = 0;

  function draw() {
    game = deal(deck.cards, mulligans);
    render();
  }
  function render() {
    if (!total) {
      sheet.body.innerHTML = '<p class="hand-note">Add cards to the main deck to draw a hand.</p>';
      return;
    }
    const lands = landCount(game.hand, (c) => (cardInfo.get(c) || {}).type);
    const known = game.hand.every((c) => cardInfo.get(c));
    sheet.body.innerHTML = `
      <p class="hand-note" aria-live="polite">${game.hand.length} card${game.hand.length === 1 ? '' : 's'} in hand${known ? ` · ${lands} land${lands === 1 ? '' : 's'}` : ''} · ${game.library.length} left in the library${mulligans ? ` · mulligan ${mulligans}` : ''}</p>
      <div class="hand-grid">${game.hand.map(cardHtml).join('')}</div>
      <div class="hand-actions">
        <button class="btn btn-secondary" type="button" data-act="again">New hand</button>
        <button class="btn btn-secondary" type="button" data-act="mulligan"${game.hand.length <= 1 ? ' disabled' : ''}>Mulligan to ${Math.max(1, game.hand.length - 1)}</button>
        <button class="btn btn-primary" type="button" data-act="draw"${game.library.length ? '' : ' disabled'}>Draw a card</button>
      </div>`;
  }
  sheet.body.addEventListener('click', (e) => {
    const act = (e.target.closest('[data-act]') || {}).dataset;
    if (!act || !total) return;
    if (act.act === 'again') { mulligans = 0; draw(); }
    else if (act.act === 'mulligan') { mulligans += 1; draw(); }
    else if (act.act === 'draw') { game = drawOne(game); render(); }
  });
  if (total) draw(); else render();
  cardInfo.load(deck.cards).then(() => { if (game) render(); }).catch(() => { /* lands are simply not counted */ });
}
