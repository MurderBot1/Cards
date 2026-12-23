/**
 * market.js
 * The Shop tab: a search of ALL cards, in every game at once (the catalog search the "add a card" sheet uses, asked of each game), shown as a grid of cards where
 * each one carries the lowest price any Binder seller is asking, or a quiet "No sellers" when nobody is selling it. With nothing typed it shows what was listed
 * most recently. Tapping a card lists every offer for it (condition, seller, price) with a way to put it in the cart; a seller can list the same card.
 */
import { favFirst, isFavSeller, loadFavSellers, saveFavSellers, toggleFavSeller } from './favSellers.js';
import { api } from './api.js';
import { createCrossSearch } from './catalogSearch.js';
import { artHtml, escapeHtml, gameName, usd } from './dom.js';
import { cartCount, cartQty, changeCart, initCart, openCart, refreshCart, requireSignIn } from './cartView.js';
import { openListingEditor } from './listingsView.js';
import { activeCount, applyFilters, defaultFilters, loadFilters, offerParams, saveFilters } from './marketFilter.js';
import { getSellerState } from './shop.js';
import { openSheet } from './sheet.js';
import { openReport } from './reportsView.js';
import { openSellerReviews, ratingLabel } from './reviewsView.js';
import { highlight } from './highlight.js';
import { OFFER_SORTS, sortOffers } from './offerSort.js';
import { addViewed, loadViewed, saveViewed } from './recentlyViewed.js';
import { addRecent, loadRecent, saveRecent } from './recentSearches.js';
import { shopApi } from './shopApi.js';
import { stockNote } from './stockNote.js';
import { showToast } from './ui.js';
import { bigImage, lookUpCardText, cardTextHtml } from './cardText.js';
import { backImageFor, flipLabel } from './cardFaces.js';

const PAGE = 24;
const CONDITION_ABBR = { 'Near Mint': 'NM', 'Lightly Played': 'LP', 'Moderately Played': 'MP', 'Heavily Played': 'HP', Damaged: 'DMG' };

const $ = (id) => document.getElementById(id);
let els = null;

let query = '';
let cross = null;        // the running search over all games (catalogSearch.js)
let results = [];        // catalog cards: { id, name, set, number, rarity, image, game }
let shown = [];          // the ones that pass the filters, in the order drawn
let filters = loadFilters();   // what was set last time stays set
let prices = {};         // catalog id -> { fromCents, count, quantity }; a card with no entry is unavailable
let loaded = 0;          // how much the source (search or feed) has given so far
let exhausted = false;
let loading = false;
let failed = '';         // why the last load failed (shown with a Retry button when nothing is on screen)
let token = 0;           // bumped by every new search, so a slow answer to an old one is dropped
let sentinel = null;
let observer = null;

/** shopApi.listings, with a reply that isn't a list of listings turned into a plain message (not a crash's own words). */
async function readListings(params) {
  const reply = await shopApi.listings(params);
  if (!reply || !Array.isArray(reply.listings) || !reply.listings.every((l) => l && typeof l === 'object')) {
    throw new Error('The market sent an unexpected reply.');
  }
  return reply;
}

// ---- the list ---------------------------------------------------------------------------------------------------------------

let rendered = 0;   // how many tiles are already on screen: only the ones after them fade in

function itemHtml(card, index) {
  const p = prices[card.id];
  const price = p
    ? `<span class="market-price">${usd(p.fromCents)}</span><span class="market-sub">${p.count} ${p.count === 1 ? 'seller' : 'sellers'}${Number.isFinite(p.quantity) && stockNote(p.quantity).low ? ` · <span class="low-stock">${escapeHtml(stockNote(p.quantity).text)}</span>` : ''}</span>`
    : '<span class="market-nosellers">No sellers</span>';
  const meta = [card.set, card.number].filter(Boolean).map(escapeHtml).join(' · ');
  const fresh = index >= rendered;
  return `
    <button class="market-item${p ? '' : ' is-unavailable'}${fresh ? ' is-new' : ''}" type="button" data-index="${index}"${fresh ? ` style="--i:${Math.min(index - rendered, 11)}"` : ''}>
      <span class="market-art">${artHtml(card.image, card.name)}</span>
      <span class="market-body">
        <span class="market-name">${highlight(card.name, query)}</span>
        <span class="market-meta"><span class="game-dot game-dot--${escapeHtml(card.game)}" title="${escapeHtml(gameName(card.game))}"></span>${meta}</span>
        <span class="market-priceline">${price}</span>
      </span>
    </button>`;
}

const skeletonTile = () => '<div class="market-skel" aria-hidden="true"><span class="skeleton market-skel-art"></span><span class="skeleton market-skel-line"></span><span class="skeleton market-skel-line market-skel-line--short"></span></div>';

/** How many placeholder tiles fill the whole window: the grid's columns (2 on a phone, else as many 168px cards as fit) times the rows that fit, plus one. */
function skeletonCount() {
  const width = (els.list.clientWidth || window.innerWidth - (window.innerWidth >= 900 ? 280 : 32));
  const small = document.documentElement.getAttribute('data-shop-tiles') === 'small';
  const columns = window.innerWidth < 540 ? (small ? 3 : 2) : Math.max(2, Math.floor((width + 12) / ((small ? 120 : 168) + 12)));
  return columns * (Math.ceil(window.innerHeight / 300) + 1);
}

function render() {
  const waiting = loading && results.length === 0;
  shown = applyFilters(results, prices, filters);
  els.list.innerHTML = waiting ? Array.from({ length: skeletonCount() }, skeletonTile).join('') : shown.map(itemHtml).join('');
  rendered = shown.length;
  drawFilters();
  els.list.setAttribute('aria-busy', String(waiting));
  els.heading.textContent = query ? `Results for “${query}”` : 'Just listed';
  els.heading.classList.toggle('hidden', shown.length === 0);
  const filteredOut = results.length > 0 && shown.length === 0;
  const none = shown.length === 0 && !loading && (results.length === 0 || exhausted);
  const broken = none && results.length === 0 && !!failed;
  els.empty.classList.toggle('hidden', !none);
  els.retry.classList.toggle('hidden', !broken);
  els.emptyTitle.textContent = broken ? "Couldn't load the market" : filteredOut ? 'Nothing matches' : query ? 'No cards found' : 'Nothing for sale yet';
  els.emptyText.textContent = broken ? failed : filteredOut ? 'Try fewer filters.' : query ? 'Try another name.' : 'Search for a card to see who sells it.';
  watchEnd();
}

const offerFilterKey = () => JSON.stringify(offerParams(filters)) !== '{}';

/** The lowest prices for these cards under the current offer filters, asked in pages of 60 (the most the Worker answers at once). A failure leaves those cards out. */
async function fetchPrices(cards) {
  const found = {};
  for (let i = 0; i < cards.length; i += 60) {
    try {
      Object.assign(found, (await shopApi.prices(cards.slice(i, i + 60).map((c) => c.id), offerParams(filters))).prices);
    } catch (e) { /* those cards show as having no sellers */ }
  }
  return found;
}

/** Asks the Worker again for the prices of every card on screen (the offer filters changed). */
async function repriceAll() {
  const mine = token;
  const fresh = await fetchPrices(results.slice());
  if (mine !== token) return;
  prices = fresh;
  render();
}

/** Prices for a batch of cards: asks the service, and a failure just leaves them without a price. */
async function priceBatch(cards) {
  if (!cards.length) return;
  Object.assign(prices, await fetchPrices(cards));
}

async function load(reset) {
  if (reset) {
    token += 1;
    results = [];
    prices = {};
    loaded = 0;
    exhausted = false;
    loading = false;
    failed = '';
    if (viewedBox) drawViewed();
    cross = query ? createCrossSearch((g, q, o) => api.searchCards(g, q, o), query) : null;
    rendered = 0;
  }
  if (loading || exhausted) return;
  const mine = token;
  loading = true;
  if (reset) render();
  let batch = [];
  try {
    if (query) {
      batch = await cross.more();
      exhausted = cross.done;
    } else {
      const feed = await readListings({ ...offerParams(filters), sort: 'new', limit: PAGE, offset: loaded });
      loaded += feed.listings.length;
      exhausted = !feed.hasMore;
      const seen = new Set(results.map((c) => c.id));
      for (const l of feed.listings) {
        if (seen.has(l.cardId)) continue;
        seen.add(l.cardId);
        batch.push({ id: l.cardId, name: l.name, set: l.set, number: l.number, rarity: '', image: l.image, game: l.game });
      }
    }
    await priceBatch(batch);
  } catch (err) {
    if (mine === token) {
      loading = false;
      exhausted = true;
      failed = err.offline ? "You're offline" : err.message || "Couldn't load the market";
      render();
    }
    return;
  }
  if (mine !== token) return;   // a newer search took over while this one was loading
  results = results.concat(batch);
  loading = false;
  render();
}

let moreShown = false;
/** The less used filters (for sale, condition, foil, language, price) stay folded away until asked for. */
function setMore(on) {
  moreShown = on;
  els.offerRow.classList.toggle('hidden', !on);
  els.more.setAttribute('aria-expanded', String(on));
}

/** Shows which filters are on. */
function drawFilters() {
  els.game.value = filters.game;
  els.forSale.classList.toggle('is-on', filters.forSale);
  els.forSale.setAttribute('aria-pressed', String(filters.forSale));
  els.sort.value = filters.sort;
  els.condition.value = filters.condition;
  els.foil.value = filters.foil;
  els.language.value = filters.language;
  if (document.activeElement !== els.min) els.min.value = filters.min;
  if (document.activeElement !== els.max) els.max.value = filters.max;
  els.clearFilters.classList.toggle('hidden', activeCount(filters) === 0);
  const extra = (filters.forSale ? 1 : 0) + Object.keys(offerParams(filters)).length;
  els.more.textContent = extra ? `Filters · ${extra}` : 'Filters';
  els.more.classList.toggle('is-on', extra > 0);
  if (extra && !moreShown) setMore(true);
  saveFilters(filters);
}

function watchEnd() {
  if (!sentinel) {
    sentinel = document.createElement('div');
    sentinel.className = 'search-sentinel';
    sentinel.setAttribute('aria-hidden', 'true');
    if (typeof IntersectionObserver === 'function') {
      observer = new IntersectionObserver((entries) => {
        if (entries.some((e) => e.isIntersecting)) load(false);
      }, { rootMargin: '300px' });
    }
  }
  if (observer) observer.unobserve(sentinel);
  if (exhausted || !results.length) { sentinel.remove(); return; }
  els.list.appendChild(sentinel);
  if (observer) observer.observe(sentinel);
}

// ---- one card: its offers ----------------------------------------------------------------------------------------------------

/** What the seller says this card is (it can differ from the card being looked at, which they pick by id). */
export function listedAs(l, card) {
  const same = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();
  const text = [l.name, l.set, l.number].filter(Boolean).join(' · ');
  return { text, differs: !!card && (!same(l.name, card.name) || (!!l.set && !!card.set && !same(l.set, card.set))) };
}

function offerHtml(l, favs = [], card = null) {
  const listed = listedAs(l, card);
  const starred = isFavSeller(favs, l.seller);
  const mine = cartQty(l.id);
  const control = mine > 0
    ? `<span class="stepper"><button type="button" data-act="dec" aria-label="One fewer">&minus;</button><span>${mine}</span><button type="button" data-act="inc" aria-label="One more">+</button></span>`
    : '<button class="btn btn-primary btn-small" type="button" data-act="inc">Add</button>';
  const stock = stockNote(l.quantity);
  const detail = [l.language !== 'English' ? escapeHtml(l.language) : '', stock.low ? `<span class="low-stock">${escapeHtml(stock.text)}</span>` : escapeHtml(stock.text)].filter(Boolean).join(' · ');
  return `
    <div class="offer" data-id="${escapeHtml(l.id)}" data-qty="${l.quantity}">
      <div class="offer-main">
        <p class="offer-line"><span class="condition-badge" title="${escapeHtml(l.condition)}">${CONDITION_ABBR[l.condition] || escapeHtml(l.condition)}</span>${l.foil ? '<span class="foil-badge">Foil</span>' : ''}<button class="link-btn offer-fav${starred ? ' is-on' : ''}" type="button" data-act="fav" aria-pressed="${starred}" aria-label="${starred ? 'Remove' : 'Add'} ${escapeHtml(l.seller)} ${starred ? 'from' : 'to'} favourite sellers" title="Favourite seller">${starred ? '\u2605' : '\u2606'}</button><span class="offer-seller">${escapeHtml(l.seller)}</span>${l.sellerRating ? `<button class="link-btn offer-rating" type="button" data-act="reviews" aria-label="${l.sellerRating.average.toFixed(1)} stars from ${l.sellerRating.count} reviews. See the reviews">${ratingLabel(l.sellerRating)}</button>` : ''}</p>
        <p class="offer-sub offer-listed">${listed.differs ? '<span class="low-stock">Listed as a different card:</span> ' : ''}${escapeHtml(listed.text)}</p>
        <p class="offer-sub">${detail}${l.note ? ` · “${escapeHtml(l.note)}”` : ''} <button class="link-btn offer-report" type="button" data-act="report">Report</button></p>
      </div>
      <div class="offer-buy"><span class="offer-price">${usd(l.priceCents)}</span>${control}</div>
    </div>`;
}

const offerSkeleton = () => '<div class="offer offer--skel" aria-hidden="true"><span class="skeleton market-skel-line"></span><span class="skeleton market-skel-line market-skel-line--short"></span></div>';

let viewed = [];
let viewedBox = null;

function drawViewed() {
  const show = viewed.length > 0 && !query;
  viewedBox.classList.toggle('hidden', !show);
  viewedBox.innerHTML = show ? `<span class="viewed-label">Recently viewed</span>${viewed.map((c, i) => `<button class="viewed-card" type="button" data-viewed="${i}"><span class="market-art">${artHtml(c.image, c.name)}</span><span>${escapeHtml(c.name)}</span></button>`).join('')}` : '';
}

async function openOffers(card) {
  viewed = addViewed(viewed, card);
  saveViewed(viewed);
  if (viewedBox) drawViewed();
  const sheet = openSheet({ title: '', wide: true });
  const meta = [gameName(card.game), card.set, card.number, card.rarity].filter(Boolean).map(escapeHtml).join(' · ');
  const big = bigImage(card.image);
  sheet.body.innerHTML = `
    <div class="offers-head">
      <div class="offers-art-col">
        <span class="offers-art">${big ? `<img src="${escapeHtml(big)}" alt="${escapeHtml(card.name)}">` : artHtml('', card.name)}</span>
        <button class="btn btn-secondary btn-small offers-flip hidden" type="button" data-role="flip">Flip card</button>
      </div>
      <div class="offers-title">
        <p class="offers-name">${escapeHtml(card.name)}</p>
        <p class="market-meta">${meta}</p>
        <div class="offers-text" data-role="text" aria-live="polite"><span class="skeleton market-skel-line"></span><span class="skeleton market-skel-line"></span><span class="skeleton market-skel-line market-skel-line--short"></span></div>
      </div>
    </div>
    <hr class="offers-rule">
    <p class="offers-from" data-role="from"></p>
    <label class="offers-sort hidden"><span class="sr-only">Order the offers</span><select class="field-input" data-role="offer-sort">${OFFER_SORTS.map((o) => `<option value="${o.value}">${o.label}</option>`).join('')}</select></label>
    <div class="offers-list" aria-busy="true">${offerSkeleton()}${offerSkeleton()}</div>
    <div class="sheet-actions sheet-actions--stack" data-role="actions"></div>`;
  // the larger picture falls back to the small one if the site has no large copy
  const bigImg = sheet.body.querySelector('.offers-art img');
  if (bigImg && card.image && big !== card.image) bigImg.addEventListener('error', () => { bigImg.src = card.image; }, { once: true });
  // a double-faced card also offers its back (the shop's card id is the catalog id the app looks the back up by)
  const flipBtn = sheet.body.querySelector('[data-role="flip"]');
  let backUrl = '';
  let showingBack = false;
  backImageFor({ game: card.game, uid: card.id }, (uid) => api.cardBack(uid)).then((back) => {
    if (!back) return;
    backUrl = back;
    flipBtn.classList.remove('hidden');
  });
  flipBtn.addEventListener('click', () => {
    showingBack = !showingBack;
    const img = sheet.body.querySelector('.offers-art img');
    if (img) { img.src = showingBack ? backUrl : (big || card.image); img.alt = card.name; }
    flipBtn.textContent = flipLabel(showingBack);
  });
  // what the card says, to the right of its picture (looked up from the card site; the sellers do not wait for it)
  const textBox = sheet.body.querySelector('[data-role="text"]');
  lookUpCardText(card).then((text) => {
    if (!text) { textBox.remove(); return; }
    // Magic's {T} and {2}{B} show as the game's symbols; one wrapper keeps the text and pictures flowing as a single block
    textBox.innerHTML = `<span>${cardTextHtml(text)}</span>`;
    // a symbol picture that can't load goes back to its text ({T})
    textBox.addEventListener('error', (e) => {
      if (e.target && e.target.classList && e.target.classList.contains('mana')) e.target.replaceWith(document.createTextNode(e.target.alt));
    }, true);
  }).catch(() => textBox.remove());
  const list = sheet.body.querySelector('.offers-list');
  const from = sheet.body.querySelector('[data-role="from"]');
  const actions = sheet.body.querySelector('[data-role="actions"]');
  let offers = [];
  let favs = loadFavSellers();
  let sortKey = 'price';
  const sortLabel = sheet.body.querySelector('.offers-sort');
  const sortSelect = sheet.body.querySelector('[data-role="offer-sort"]');
  sortSelect.addEventListener('change', () => { sortKey = sortSelect.value; draw(); });
  const drawActions = () => {
    const n = cartCount();
    actions.innerHTML = `${n > 0 ? `<button class="btn btn-primary" type="button" data-act="cart">View cart (${n})</button>` : ''}<button class="btn btn-secondary" type="button" data-act="sell">Sell this card</button>`;
  };
  const draw = () => {
    list.setAttribute('aria-busy', 'false');
    if (offers.length) {
      from.textContent = `From ${usd(Math.min(...offers.map((o) => o.priceCents)))}`;
      sortLabel.classList.toggle('hidden', offers.length < 2);
      list.innerHTML = favFirst(sortOffers(offers, sortKey), favs).map((o) => offerHtml(o, favs, card)).join('');
      list.classList.add('stagger');
      [...list.children].forEach((el, i) => el.style.setProperty('--i', String(Math.min(i, 8))));
    } else {
      list.classList.remove('stagger');
      list.innerHTML = '<div class="offers-none"><p class="offers-none-title">No sellers yet</p><p class="setting-hint">Be the first to list it.</p></div>';
    }
  };
  drawActions();
  const loadOffers = async () => {
    try {
      offers = (await readListings({ cardId: card.id, limit: 60 })).listings;
      draw();
    } catch (err) {
      list.setAttribute('aria-busy', 'false');
      const why = err.offline ? "You're offline" : err.message || "Couldn't load the offers";
      list.innerHTML = `<p class="field-hint field-hint--error">${escapeHtml(why)}</p><button class="btn btn-secondary" type="button" data-role="retry-offers">Try again</button>`;
      list.querySelector('[data-role="retry-offers"]').addEventListener('click', () => {
        list.setAttribute('aria-busy', 'true');
        list.innerHTML = offerSkeleton() + offerSkeleton();
        loadOffers();
      });
    }
  };
  loadOffers();
  sheet.body.addEventListener('click', async (e) => {
    const button = e.target.closest('[data-act]');
    if (!button) return;
    const act = button.dataset.act;
    if (act === 'cart') { sheet.close(); openCart(); return; }
    if (act === 'fav') {
      const offer = offers.find((o) => o.id === (button.closest('.offer') || {}).dataset.id);
      if (offer) { favs = toggleFavSeller(favs, offer.seller); saveFavSellers(favs); draw(); }
      return;
    }
    if (act === 'report') {
      const offer = offers.find((o) => o.id === (button.closest('.offer') || {}).dataset.id);
      if (offer) openReport({ listing: offer.id, seller: offer.seller, label: `${offer.name} from ${offer.seller}` });
      return;
    }
    if (act === 'reviews') {
      const offer = offers.find((o) => o.id === (button.closest('.offer') || {}).dataset.id);
      if (offer) openSellerReviews(offer.seller);
      return;
    }
    if (act === 'sell') {
      if (!requireSignIn()) return;
      const state = getSellerState();
      if (!state.ready) {
        showToast(state.seller ? 'Finish your seller set-up in Settings first' : 'Register as a seller in Settings first', 3500);
        window.dispatchEvent(new CustomEvent('binder:goto', { detail: { tab: 'settings', section: 'selling' } }));
        return;
      }
      openListingEditor({ card, onSaved: () => load(true) });
      return;
    }
    const row = button.closest('.offer');
    if (!row || !requireSignIn()) return;
    const id = row.dataset.id;
    const have = cartQty(id);
    const next = act === 'inc' ? have + 1 : have - 1;
    if (act === 'inc' && next > Number(row.dataset.qty)) { showToast("That's all they have", 2200); return; }
    try {
      await changeCart(id, next);
      const offer = offers.find((o) => o.id === id);
      row.outerHTML = offerHtml(offer);
      drawActions();
    } catch (err) {
      showToast(err.message || "Couldn't change the cart", 3200);
    }
  });
}

// ---- starting up -------------------------------------------------------------------------------------------------------------

function updateSellButton() {
  els.sell.classList.toggle('hidden', !getSellerState().ready);
}

export function initMarket() {
  els = {
    search: $('market-search'), heading: $('market-heading'), list: $('market-list'),
    filterRow: $('market-filters'), game: $('market-game'), more: $('market-more'), offerRow: $('market-offer-filters'), condition: $('market-condition'), foil: $('market-foil'), language: $('market-language'), min: $('market-min'), max: $('market-max'), forSale: $('market-forsale'), sort: $('market-sort'), clearFilters: $('market-clearfilters'),
    empty: $('market-empty'), retry: $('market-retry'), emptyTitle: $('market-empty-title'), emptyText: $('market-empty-text'), sell: $('market-sell'), clear: $('market-clear'),
  };
  initCart();
  // a button to jump back to the top of a long list of results
  const toTop = $('shop-to-top');
  const scroller = document.getElementById('view-root');
  const showTop = () => toTop.classList.toggle('hidden', !(scroller.scrollTop > 700 && $('view-shop').offsetParent !== null));
  scroller.addEventListener('scroll', showTop, { passive: true });
  window.addEventListener('binder:tab', showTop);
  toTop.addEventListener('click', () => { scroller.scrollTo({ top: 0, behavior: 'smooth' }); });
  viewedBox = $('market-viewed');
  viewed = loadViewed();
  viewedBox.addEventListener('click', (e) => {
    const b = e.target.closest('[data-viewed]');
    if (b) openOffers(viewed[Number(b.dataset.viewed)]);
  });
  drawViewed();
  let timer = null;
  // what was searched for before: saved, and offered in a list under the search bar whenever it is focused and empty
  let recent = loadRecent();
  const recentBox = $('market-recent');
  function drawRecent() {
    const show = document.activeElement === els.search && !els.search.value.trim() && recent.length > 0;
    recentBox.classList.toggle('hidden', !show);
    recentBox.innerHTML = show ? `${recent.map((q) => `<button class="recent-item" type="button" data-q="${escapeHtml(q)}"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg><span>${escapeHtml(q)}</span></button>`).join('')}<button class="recent-clear link-btn" type="button" data-clear>Clear searches</button>` : '';
  }
  // only a finished search is remembered (Enter, leaving the box, opening a card), not every half-typed word
  function rememberQuery() {
    const text = els.search.value.trim();
    if (text) { recent = addRecent(recent, text); saveRecent(recent); }
  }
  recentBox.addEventListener('mousedown', (e) => e.preventDefault()); // keep the box focused while a suggestion is tapped
  recentBox.addEventListener('click', (e) => {
    if (e.target.closest('[data-clear]')) { recent = []; saveRecent(recent); drawRecent(); return; }
    const chip = e.target.closest('[data-q]');
    if (chip) window.dispatchEvent(new CustomEvent('binder:shop-search', { detail: { query: chip.dataset.q } }));
  });
  els.search.addEventListener('focus', drawRecent);
  els.search.addEventListener('blur', () => { rememberQuery(); drawRecent(); });
  els.search.addEventListener('keydown', (e) => { if (e.key === 'Enter') { rememberQuery(); els.search.blur(); } });
  els.search.addEventListener('input', () => {
    els.clear.classList.toggle('hidden', !els.search.value);
    clearTimeout(timer);
    timer = setTimeout(() => {
      query = els.search.value.trim();
      load(true);
    }, 250);
    drawRecent();
  });
  els.clear.addEventListener('click', () => {
    els.search.value = '';
    els.clear.classList.add('hidden');
    els.search.focus();
    clearTimeout(timer);
    drawRecent();
    if (query) { query = ''; load(true); }
  });
  els.list.addEventListener('click', (e) => {
    const item = e.target.closest('.market-item');
    if (item) { rememberQuery(); openOffers(shown[Number(item.dataset.index)]); }
  });
  const retry = () => { if (failed && !results.length) load(true); };
  els.retry.addEventListener('click', retry);
  window.addEventListener('binder:retry', retry);
  // "Find in shop" from a deck: search the shop for that card
  window.addEventListener('binder:shop-search', (e) => {
    const text = String((e.detail && e.detail.query) || '').trim();
    els.search.value = text;
    els.clear.classList.toggle('hidden', !text);
    clearTimeout(timer);
    query = text;
    rememberQuery();
    drawRecent();
    load(true);
  });
  els.game.addEventListener('change', () => { filters.game = els.game.value; render(); });
  els.forSale.addEventListener('click', () => { filters.forSale = !filters.forSale; render(); });
  els.more.addEventListener('click', () => setMore(!moreShown));
  els.sort.addEventListener('change', () => { filters.sort = els.sort.value; render(); });
  // what the offers must be like is decided by the Worker, so a change asks again (the feed, or the prices of what is already shown)
  const offerChanged = () => { if (query) repriceAll(); else load(true); };
  for (const [key, el] of [['condition', els.condition], ['foil', els.foil], ['language', els.language]]) {
    el.addEventListener('change', () => { filters[key] = el.value; offerChanged(); });
  }
  let priceTimer = null;
  for (const [key, el] of [['min', els.min], ['max', els.max]]) {
    el.addEventListener('input', () => { filters[key] = el.value; clearTimeout(priceTimer); priceTimer = setTimeout(offerChanged, 400); });
  }
  els.clearFilters.addEventListener('click', () => { const hadOffers = offerFilterKey(); filters = defaultFilters(); if (hadOffers) offerChanged(); else render(); });
  els.sell.addEventListener('click', () => openListingEditor({ onSaved: () => load(true) }));
  window.addEventListener('binder:seller', updateSellButton);
  updateSellButton();
  load(true);
}

/** Called when the Shop tab is shown: a fresh cart and fresh prices for what is on screen (the search itself is left alone). */
export async function refreshMarket() {
  refreshCart();
  if (!els || !results.length) return;
  const mine = token;
  const shown = results.slice();
  const before = prices;
  prices = {};
  await priceBatch(shown);
  if (mine !== token) { prices = before; return; }
  render();
}
