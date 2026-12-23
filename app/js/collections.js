/**
 * collections.js
 * Everything for the Collection tab: the grid of collections, the
 * detail view for a single collection (search + card list), and the
 * "+" flow that lets a user add a card by searching the database or
 * scanning a physical card. A collection can hold cards from any
 * mix of games — the game is chosen per search/scan, not per collection.
 */
import { newCondition } from './newCondition.js';
import { api, accountRequest, CONDITIONS, DEFAULT_CONDITION } from './api.js';
import { backImageFor, flipLabel, faceImage } from './cardFaces.js';
import { getSession } from './session.js';
import { syncNow } from './sync.js';
import { keepAwake } from './wakeLock.js';
import { lastGame, setLastGame } from './lastGame.js';
import { createShare, findPublic, findShare, publishList, stopShare, unpublishList } from './shareLink.js';
import { AUTH_URL } from './config.js';
import { showActionToast, showToast } from './ui.js';
import { artHtml, escapeHtml, gameName } from './dom.js';
import { openSheet } from './sheet.js';
import { rarityLine } from './rarityCounts.js';
import { alsoIn, alsoInText } from './alsoIn.js';
import { neighbors } from './cardNeighbors.js';
import { cardLink } from './cardLinks.js';
import { openLink } from './links.js';
import { copiesOf, deckCount, tileCount } from './listCounts.js';
import { keepPresent, toggle as toggleId, toggleAll } from './selection.js';
import { openTopCards } from './topCardsView.js';
import { averagePrice } from './avgPrice.js';
import { groupBySet } from './setGroups.js';
import { deckSections, hasCommanderSlot } from './deckSections.js';
import { IS_WEB } from './env.js';
import { initImportExport } from './importExport.js';
import { copiesInList } from './cardSearch.js';
import { isUnmatched } from './importMatch.js';
import { hideRing, ringAround, setRingProgress, showTick } from './scanRing.js';
import { getSettings, openSignIn } from './settings.js';
import { backfillUids, collectionValue, loadPrices, priceKey, pricesEnabled, unitPrice } from './prices.js';
import { loadNotes, saveNotes, withNote, MAX_NOTE } from './listNotes.js';
import { loadPinned, pinnedFirst, savePinned, togglePinned } from './pinnedLists.js';
import { copiesSuffix, totalCopies } from './totalCopies.js';
import { inStock, stockIds, stockText } from './shopStock.js';
import { shopApi } from './shopApi.js';
import { formatPrice, priceCurrency, toLocalPrice } from './currency.js';
import { bigImage } from './cardText.js';
import { acknowledge, alertKey, loadAlertState, saveAlertState, updateAlerts } from './priceAlerts.js';
import { openTradeMatch } from './tradeMatchView.js';
import { cardInfo } from './cardInfo.js';
import { findRestored, restoreMarks, restorePayload } from './undoRemove.js';
import { LIST_SORTS, sortLists } from './listSort.js';
import { openStats } from './statsView.js';
import { cardsToCopy, copyName, deckMarks } from './listCopy.js';
import { openTradeExtras } from './extrasView.js';
import { openSampleHand } from './handView.js';
import { manaCurve } from './manaCurve.js';
import { curveHtml } from './curveView.js';
import { deckFormatOf, deckFormatText, formatLabel, formatsOf, gameOfCards } from './deckFormats.js';
import { makeQuantityEditable } from './qtyEdit.js';
import { FORMATS, cardStatus, checkFormat, formatByKey, statusWord } from './deckLegality.js';
import { legalityHtml } from './legalityView.js';
import { missingCards, wishlistCards } from './deckMissing.js';
import { deckStats } from './deckStats.js';
import { deckStatsHtml } from './deckStatsView.js';
import { deckTotals, missingOf, ownedAllMap, ownedFromCollections, ownedOf } from './deckOwnership.js';
import { DEFAULT_KIND, KINDS, atListLimit, isSingleList, kindOf, kindWords, limitsOf, listCountText, listsOfKind } from './listKinds.js';
import { loadListSorts, saveListSorts, withListSort } from './listSorts.js';
import { SORTS, activeFilterCount, emptyFilter, facetValues, filterCards, isCustomView } from './cardFilter.js';
import { initScanSheet } from './scanSheet.js';
import { torchSupported, setTorch, torchAllowedOn } from './torch.js';
import { detectPlatform } from './updates.js';

const GAME_LABELS = { mtg: 'Magic: The Gathering', pokemon: 'Pokémon', yugioh: 'Yu-Gi-Oh!' };
const GAMES = ['mtg', 'pokemon', 'yugioh'];
const CONDITION_ABBR = {
  'Near Mint': 'NM',
  'Lightly Played': 'LP',
  'Moderately Played': 'MP',
  'Heavily Played': 'HP',
  'Damaged': 'DMG',
};

let collections = [];
// how the lists on the Collection tab are ordered (listSort.js), kept between launches
const SORT_KEY = 'binder_list_sort';
let listSortMode = '';
try { listSortMode = localStorage.getItem(SORT_KEY) || ''; } catch (e) { /* as made */ }
if (!LIST_SORTS.some((s) => s.value === listSortMode)) listSortMode = '';
// which kind of list the Collection tab is showing (collections, decks, tradelist or wishlist), kept between launches
const KIND_KEY = 'binder_list_kind';
let activeKind = DEFAULT_KIND;   // the section last used: what "New", and importing from a file, make
// which sections are open (each kind of list is a section that folds away), kept between launches
const OPEN_KEY = 'binder_list_open';
let openKinds = ['collection', 'deck'];
try {
  const saved = localStorage.getItem(KIND_KEY);
  if (KINDS.includes(saved)) activeKind = saved;
  const open = JSON.parse(localStorage.getItem(OPEN_KEY) || 'null');
  if (Array.isArray(open)) openKinds = open.filter((k) => KINDS.includes(k));
} catch (e) { /* no storage: start with collections and decks open */ }
function rememberSections() {
  try {
    localStorage.setItem(KIND_KEY, activeKind);
    localStorage.setItem(OPEN_KEY, JSON.stringify(openKinds));
  } catch (e) { /* not remembered */ }
}
let activeCollection = null;
let mediaStream = null;
let onNavigate = null; // callback set by app.js to update header/tab chrome
let selectedSearchGame = lastGame('search');
let selectedScanGame = lastGame('scan');
let deleteTargetId = null;
let detailCard = null; // card currently shown in the lightbox

const els = {
  grid: document.getElementById('collection-grid'),
  detailEmptyTitle: document.getElementById('collection-detail-empty-title'),
  newTitle: document.getElementById('new-collection-title'),
  newHint: document.getElementById('new-collection-hint'),
  listSubview: document.getElementById('subview-collection-list'),
  detailSubview: document.getElementById('subview-collection-detail'),
  countLabel: document.getElementById('collection-count'),
  detailCount: document.getElementById('collection-detail-count'),
  detailSearch: document.getElementById('collection-search-input'),
  cardList: document.getElementById('collection-card-list'),
  detailEmpty: document.getElementById('collection-detail-empty'),
  noMatches: document.getElementById('collection-no-matches'),
  filterToggle: document.getElementById('filter-toggle-btn'),
  filterBadge: document.getElementById('filter-badge'),
  filterPanel: document.getElementById('filter-panel'),
  filterSort: document.getElementById('filter-sort'),
  filterGame: document.getElementById('filter-game'),
  filterSet: document.getElementById('filter-set'),
  filterRarity: document.getElementById('filter-rarity'),
  filterCondition: document.getElementById('filter-condition'),
  filterMin: document.getElementById('filter-min-price'),
  filterMax: document.getElementById('filter-max-price'),
  filterClear: document.getElementById('filter-clear-btn'),
  filterOwned: document.getElementById('filter-owned'),
  filterLanguage: document.getElementById('filter-language'),
  filterLanguageField: document.getElementById('filter-language-field'),
  filterFinish: document.getElementById('filter-finish'),
  filterFinishField: document.getElementById('filter-finish-field'),
  filterPriceLabel: document.getElementById('filter-price-label'),
  filterOwnedField: document.getElementById('filter-owned-field'),
  ownCheckBtn: document.getElementById('own-check-btn'),
  handBtn: document.getElementById('deck-hand-btn'),
  curveBox: document.getElementById('deck-curve'),
  curveToggle: document.getElementById('deck-curve-toggle'),
  curvePanel: document.getElementById('deck-curve-panel'),
  missingBox: document.getElementById('deck-missing'),
  missingToggle: document.getElementById('deck-missing-toggle'),
  missingPanel: document.getElementById('deck-missing-panel'),
  legalBox: document.getElementById('deck-legality'),
  legalToggle: document.getElementById('deck-legality-toggle'),
  legalPanel: document.getElementById('deck-legality-panel'),
  legalFormat: document.getElementById('legality-format'),
  legalResult: document.getElementById('legality-result'),
  commanderBtn: document.getElementById('card-detail-commander-btn'),
  sideBtn: document.getElementById('card-detail-side-btn'),
  maybeBtn: document.getElementById('card-detail-maybe-btn'),
  moveBtn: document.getElementById('card-detail-move-btn'),
  setBtn: document.getElementById('card-detail-set-btn'),
  moveModal: document.getElementById('modal-move-card'),
  moveTitle: document.getElementById('move-card-title'),
  moveTarget: document.getElementById('move-card-target'),
  moveCopies: document.getElementById('move-card-copies'),
  moveStepper: document.getElementById('move-card-stepper'),
  moveError: document.getElementById('move-card-error'),
  moveCancel: document.getElementById('move-card-cancel'),
  moveGo: document.getElementById('move-card-go'),
  cardDetailOwnedBlock: document.getElementById('card-detail-owned-block'),
  cardDetailOwned: document.getElementById('card-detail-owned'),
  cardDetailOwnedStepper: document.getElementById('card-detail-owned-stepper'),
  fab: document.getElementById('fab-add-card'),
  deleteCollectionBtn: document.getElementById('delete-collection-btn'),
  shareBtn: document.getElementById('share-collection-btn'),
  shareModal: document.getElementById('modal-share'),
  shareTitle: document.getElementById('share-title'),
  shareLinkBlock: document.getElementById('share-link-block'),
  shareLink: document.getElementById('share-link'),
  shareCopy: document.getElementById('share-copy'),
  shareSend: document.getElementById('share-send'),
  shareRenew: document.getElementById('share-renew'),
  shareStop: document.getElementById('share-stop'),
  shareError: document.getElementById('share-error'),
  shareClose: document.getElementById('share-close'),
  sharePublicBlock: document.getElementById('share-public-block'),
  sharePublicAddress: document.getElementById('share-public-address'),
  sharePublicLink: document.getElementById('share-public-link'),
  sharePublicCopy: document.getElementById('share-public-copy'),
  sharePublicToggle: document.getElementById('share-public-toggle'),
  shareMake: document.getElementById('share-make'),

  newModal: document.getElementById('modal-new-collection'),
  newForm: document.getElementById('new-collection-form'),
  newName: document.getElementById('new-collection-name'),
  newNameBlock: document.getElementById('new-collection-name-block'),
  newDeckFields: document.getElementById('new-deck-fields'),
  newDeckGame: document.getElementById('new-deck-game'),
  newDeckFormat: document.getElementById('new-deck-format'),
  deckFormatBtn: document.getElementById('deck-format-btn'),
  newCreateBtn: document.getElementById('new-collection-create'),
  newCancelBtn: document.getElementById('new-collection-cancel'),

  choiceModal: document.getElementById('modal-add-choice'),
  choiceSearchBtn: document.getElementById('choice-search'),
  choiceScanBtn: document.getElementById('choice-scan'),
  choiceCancelBtn: document.getElementById('add-choice-cancel'),

  searchModal: document.getElementById('modal-search'),
  searchBack: document.getElementById('search-modal-back'),
  searchGamePicker: document.getElementById('search-game-picker'),
  searchInput: document.getElementById('db-search-input'),
  searchResults: document.getElementById('db-search-results'),
  searchEmptyTitle: document.getElementById('db-search-empty-title'),
  searchEmptyHint: document.getElementById('db-search-empty-hint'),
  searchRetry: document.getElementById('db-search-retry'),
  searchEmpty: document.getElementById('db-search-empty'),

  scanModal: document.getElementById('modal-scan'),
  scanBack: document.getElementById('scan-modal-back'),
  scanGamePicker: document.getElementById('scan-game-picker'),
  scanFrame: document.getElementById('scan-frame'),
  scanVideo: document.getElementById('scan-video'),
  scanFrozenFrame: document.getElementById('scan-frozen-frame'),
  scanBboxOverlay: document.getElementById('scan-bbox-overlay'),
  scanHint: document.getElementById('scan-hint'),
  scanTorch: document.getElementById('scan-torch'),
  scanMeta: document.getElementById('scan-meta'),
  scanNextBtn: document.getElementById('scan-next-btn'),
  scanSessionTitle: document.getElementById('scan-session-title'),
  scanSessionList: document.getElementById('scan-session-list'),

  confirmDeleteModal: document.getElementById('modal-confirm-delete'),
  confirmDeleteTitle: document.getElementById('confirm-delete-title'),
  confirmDeleteThumbs: document.getElementById('confirm-delete-thumbs'),
  confirmDeleteName: document.getElementById('confirm-delete-name'),
  confirmDeleteCount: document.getElementById('confirm-delete-count'),
  confirmDeleteCancel: document.getElementById('confirm-delete-cancel'),
  confirmDeleteSubmit: document.getElementById('confirm-delete-submit'),

  cardDetailModal: document.getElementById('modal-card-detail'),
  cardDetailClose: document.getElementById('card-detail-close'),
  cardDetailImage: document.getElementById('card-detail-image'),
  cardDetailFlip: document.getElementById('card-detail-flip'),
  cardDetailName: document.getElementById('card-detail-name'),
  cardDetailMeta: document.getElementById('card-detail-meta'),
  cardDetailPrice: document.getElementById('card-detail-price'),
  cardDetailCondition: document.getElementById('card-detail-condition'),
  cardDetailQty: document.getElementById('card-detail-qty'),
};

// -----------------------------------------------------------------
// small helpers
// -----------------------------------------------------------------
function cardIcon() {
  return `<svg viewBox="0 0 24 24"><rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 8h6M9 12h6M9 16h4"/></svg>`;
}

function cardThumb(card) {
  if (card.image) {
    return `<img src="${escapeHtml(card.image)}" alt="" loading="lazy">`;
  }
  return cardIcon();
}

function setGamePicker(container, value) {
  container.querySelectorAll('button').forEach((btn) => {
    btn.classList.toggle('is-selected', btn.dataset.value === value);
    btn.setAttribute('aria-selected', btn.dataset.value === value ? 'true' : 'false');
  });
}

function wireGamePicker(container, onChange) {
  container.querySelectorAll('button').forEach((btn) => {
    btn.addEventListener('click', () => {
      setGamePicker(container, btn.dataset.value);
      onChange(btn.dataset.value);
    });
  });
}

// -----------------------------------------------------------------
// rendering: collection list
// -----------------------------------------------------------------
let gridEnter = true;   // the next draw of the list's tiles fades them in

/** Up to three different pictures from a list's cards (https only), for the cover of its tile. */
function coverImages(cards) {
  const seen = new Set();
  for (const card of cards) {
    if (seen.size === 3) break;
    if (typeof card.image === 'string' && /^https:\/\//.test(card.image)) seen.add(card.image);
  }
  return [...seen];
}

function renderCollectionGrid() {
  recomputeAlerts();
  els.grid.innerHTML = '';
  // "5 lists · binders worth $123.45": the binders only (a deck repeats cards that are in a binder, a wishlist is not owned)
  const binders = collections.filter((c) => kindOf(c) === 'collection').flatMap((c) => c.cards);
  els.countLabel.textContent = `${collections.length} list${collections.length === 1 ? '' : 's'}${valueSuffix(binders) ? ` · binders worth ${valueSuffix(binders).slice(3)}` : ''}`;
  const enter = gridEnter;   // the tiles rise in when the lists are first shown, not each time something about them changes
  gridEnter = false;
  for (const kind of KINDS) els.grid.appendChild(kindSection(kind, enter));
}

// One section of the Collection tab: a header that opens and closes it, and the lists of that kind inside.
function kindSection(kind, enter) {
  const pinned = loadPinned();
  const shown = pinnedFirst(sortLists(listsOfKind(collections, kind), listSortMode, (l) => (pricesEnabled() && l.cards.length ? collectionValue(l.cards).total : null)), pinned);
  const words = kindWords(kind);
  const open = openKinds.includes(kind);
  const section = document.createElement('section');
  section.className = `list-section${open ? ' is-open' : ''}`;
  section.dataset.kind = kind;
  const head = document.createElement('button');
  head.type = 'button';
  head.className = 'list-section-head';
  head.id = `list-section-${kind}`;
  head.setAttribute('aria-expanded', open ? 'true' : 'false');
  head.setAttribute('aria-controls', `list-section-body-${kind}`);
  head.innerHTML = `<svg class="list-section-chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>
    <span class="list-section-name">${escapeHtml(words.tab)}</span>
    <span class="list-section-count">${escapeHtml(listCountText(kind, shown.length))}</span>${kind === 'wishlist' && wishlistAlerts.size
      ? `<span class="list-section-new">${wishlistAlerts.size} new</span>` : ''}`;
  head.addEventListener('click', () => {
    const nowOpen = !openKinds.includes(kind);
    openKinds = nowOpen ? [...openKinds, kind] : openKinds.filter((k) => k !== kind);
    if (nowOpen) activeKind = kind;
    rememberSections();
    section.classList.toggle('is-open', nowOpen);
    head.setAttribute('aria-expanded', nowOpen ? 'true' : 'false');
    body.hidden = !nowOpen;
  });
  const body = document.createElement('div');
  body.className = 'list-section-body collection-grid';
  body.id = `list-section-body-${kind}`;
  body.setAttribute('role', 'region');
  body.setAttribute('aria-labelledby', head.id);
  body.hidden = !open;
  section.append(head, body);

  shown.forEach((c, index) => {
    const covers = coverImages(c.cards);
    const game = GAMES.find((g) => c.cards.some((card) => card.game === g)) || '';
    const fmt = kindOf(c) === 'deck' ? deckFormatOf(c) : null;   // a deck's tile says its format ("Modern · 60 cards")
    const count = `${fmt ? `${formatLabel(fmt.game, fmt.format)} · ` : ''}${kindOf(c) === 'deck' ? deckCount(c.cards) : tileCount(c.cards)}${valueSuffix(c.cards)}`;
    const totals = kindOf(c) === 'deck' && c.cards.length ? deckTotals(c.cards) : null;
    const progress = totals && totals.needed > 0
      ? `<span class="tile-progress" title="You have ${totals.owned} of ${totals.needed}"><span style="width:${Math.round((totals.owned / totals.needed) * 100)}%"></span></span>`
      : '';
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `collection-card${enter ? ' is-new' : ''}`;
    if (enter) btn.style.setProperty('--i', String(Math.min(index, 11)));
    btn.innerHTML = `
      <span class="cover" data-game="${game}">${covers.length
        ? covers.map((src, i) => `<img class="cover-img cover-img--${i}" src="${escapeHtml(src)}" alt="" loading="lazy">`).join('')
        : `<span class="cover-blank">${escapeHtml((c.name || '?').trim().charAt(0).toUpperCase())}</span>`}</span>
      <span class="tile-body">
        <span class="tile-name">${escapeHtml(c.name)}</span>
        <span class="tile-meta">${escapeHtml(count)}</span>
        ${progress}
      </span>`;
    btn.addEventListener('click', () => { activeKind = kind; openCollection(c.id); });
    const wrap = document.createElement('div');
    wrap.className = 'collection-tile';
    const edit = document.createElement('button');
    edit.type = 'button';
    edit.className = 'tile-edit';
    edit.setAttribute('aria-label', `Rename ${c.name}`);
    edit.title = 'Rename';
    edit.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16v4zM13.5 6.5l4 4"/></svg>';
    edit.addEventListener('click', () => { activeKind = kind; openRename(c); });
    const isPinned = pinned.includes(c.id);
    const pin = document.createElement('button');
    pin.type = 'button';
    pin.className = `tile-pin${isPinned ? ' is-on' : ''}`;
    pin.setAttribute('aria-pressed', String(isPinned));
    pin.setAttribute('aria-label', `${isPinned ? 'Unpin' : 'Pin'} ${c.name}`);
    pin.title = isPinned ? 'Unpin' : 'Pin to the top';
    pin.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z"/></svg>';
    pin.addEventListener('click', () => { savePinned(togglePinned(loadPinned(), c.id)); renderCollectionGrid(); });
    wrap.append(btn, edit, pin);
    body.appendChild(wrap);
  });

  if (!atListLimit(kind, shown.length)) {   // no "New" tile when no more can be made
    const addBtn = document.createElement('button');
    addBtn.type = 'button';
    addBtn.className = 'collection-card collection-card--new';
    addBtn.innerHTML = `<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg><span>New ${words.singular}</span>`;
    // the tradelist and the wishlist are one list each: this makes it (quietly) and opens it
    addBtn.addEventListener('click', () => { activeKind = kind; rememberSections(); if (isSingleList(kind)) openSingleList(kind); else openNewCollectionModal(); });
    body.appendChild(addBtn);
  }
  return section;
}

export async function refreshCollections() {
  collections = await api.getCollections();
  renderCollectionGrid();
  loadGridPrices();
  checkWishlist();
}

// ---- wishlist news: price drops and new listings (priceAlerts.js) ---------------------------------
let wishlistAlerts = new Map();
let detailAlert = null;          // the news of the card whose sheet is open
const stockKnown = new Set();    // catalog ids the shop has answered about
let wishlistCheckedAt = 0;
const WISHLIST_CHECK_MS = 30 * 60 * 1000;

const wishlistOwn = () => listsOfKind(collections, 'wishlist').flatMap((c) => c.cards);
const alertKeyOf = (card) => alertKey(card, priceKey);
const alertPrice = (card) => (pricesEnabled() ? unitPrice(card) : null);
const alertStocked = (card) => (stockKnown.has(card.uid) ? !!shopStock[card.uid] : undefined);

// works out the news from what is already known (no network), and marks the Collection tab
function recomputeAlerts() {
  if (!listsOfKind(collections, 'wishlist').length) wishlistAlerts = new Map();   // (keep the state: lists may not be in yet)
  else {
    const result = updateAlerts(loadAlertState(), wishlistOwn(), { keyOf: alertKeyOf, priceOf: alertPrice, stockedOf: alertStocked });
    saveAlertState(result.state);
    wishlistAlerts = result.alerts;
  }
  const tab = document.querySelector('.tab-btn[data-tab="collection"]');
  if (!tab) return;
  tab.classList.toggle('has-alert', wishlistAlerts.size > 0);
  tab.setAttribute('aria-label', wishlistAlerts.size ? `Collection, ${wishlistAlerts.size} wishlist update${wishlistAlerts.size === 1 ? '' : 's'}` : 'Collection');
}

async function askStock(ids) {
  const { prices } = await shopApi.prices(ids);
  for (const id of ids) { delete shopStock[id]; stockKnown.add(id); stockAsked.add(id); }
  Object.assign(shopStock, inStock(prices));
}

// asks the card sites and the shop about the wishlist, now and then
async function checkWishlist() {
  const cards = wishlistOwn();
  if (!cards.length || Date.now() - wishlistCheckedAt < WISHLIST_CHECK_MS) return;
  wishlistCheckedAt = Date.now();
  await loadPrices(cards);
  const ids = stockIds(cards).slice(0, 300);
  try {
    for (let i = 0; i < ids.length; i += 60) await askStock(ids.slice(i, i + 60));
  } catch (err) { wishlistCheckedAt = 0; }   // offline: ask again next time
  renderCollectionGrid();
  if (activeCollection && kindOf(activeCollection) === 'wishlist') renderCardList(els.detailSearch.value);
}

function alertBadge(card) {
  if (!activeCollection || kindOf(activeCollection) !== 'wishlist') return '';
  const news = wishlistAlerts.get(alertKeyOf(card));
  if (!news) return '';
  return `<span class="alert-badge">${news.drop ? `<span aria-hidden="true">&darr;</span><span class="sr-only">Price down </span> ${news.drop.percent}%` : 'New in shop'}</span>`;
}

// opening a card is seeing its news
function takeAlert(card) {
  detailAlert = null;
  if (!activeCollection || kindOf(activeCollection) !== 'wishlist') return;
  const key = alertKeyOf(card);
  detailAlert = wishlistAlerts.get(key) || null;
  if (!detailAlert) return;
  saveAlertState(acknowledge(loadAlertState(), key, alertPrice(card), alertStocked(card)));
  recomputeAlerts();
  renderCardList(els.detailSearch.value);
}

// ---- prices (prices.js) --------------------------------------------------------------------------
// " · $123.45" for a list of cards, with a "+" when some have no known price; "" when there is nothing to show.
function valueSuffix(cards, withAverage = false) {
  if (!pricesEnabled()) return '';
  const value = collectionValue(cards);
  if (value.priced === 0) return '';
  const avg = withAverage ? averagePrice(cards, unitPrice) : null;
  return ` · ${formatPrice(value.total)}${value.unpriced ? '+' : ''}${avg === null ? '' : ` · avg ${formatPrice(avg)}`}`;
}

// ---- wishlist: which cards the shop has for sale (shopStock.js) ----------------------------------------
let shopStock = {};            // catalog id -> { fromCents, count }
const stockAsked = new Set();  // catalog ids the shop was already asked about
function stockBadge(card) {
  const text = card.uid ? stockText(shopStock[card.uid], formatPrice) : '';
  if (!text) return '';
  // a shop tag and the price; "In shop" stays for screen readers
  return `<span class="stock-badge" title="Sold by a Binder seller"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 12V4h8l10 10-8 8z"/><circle cx="7.5" cy="8.5" r="1"/></svg><span class="sr-only">In shop </span>${escapeHtml(text.replace(/^In shop /, ''))}</span>`;
}
async function refreshStock() {
  if (!activeCollection || kindOf(activeCollection) !== 'wishlist') return;
  const listId = activeCollection.id;
  const ids = stockIds(activeCollection.cards, stockAsked).slice(0, 60);   // the Worker answers 60 at a time
  if (ids.length === 0) return;
  ids.forEach((id) => stockAsked.add(id));
  try {
    await askStock(ids);
  } catch (err) { ids.forEach((id) => stockAsked.delete(id)); return; }   // offline: ask again next time
  recomputeAlerts();
  if (activeCollection && activeCollection.id === listId && Object.keys(shopStock).length) renderCardList(els.detailSearch.value);
}
// the list whose price look-up has finished: only then can "no price" be told from "not looked up yet"
let pricesSettledFor = '';

function priceBadge(card) {
  if (!pricesEnabled()) return '';
  const price = unitPrice(card);
  if (price === null) {
    return pricesEnabled() && activeCollection && pricesSettledFor === activeCollection.id
      ? '<span class="card-price card-price--none" title="No price found for this card (or the price sites could not be reached)">no price</span>' : '';
  }
  return `<span class="card-price" title="Market price, each">${formatPrice(price)}</span>`;
}

// Looks up prices for the open collection (filling in catalog ids for older cards first) and redraws it.
let priceRunToken = 0;
async function refreshPrices(collection) {
  if (!pricesEnabled() || !collection) return;
  const token = ++priceRunToken;
  const stillOpen = () => token === priceRunToken && activeCollection && activeCollection.id === collection.id;
  try {
    const updated = await backfillUids(collection);
    if (!stillOpen()) return;
    if (updated) {
      activeCollection = updated;
      syncActiveCollectionIntoList();
    }
    const changed = await loadPrices(activeCollection.cards);
    if (!stillOpen()) return;
    const justSettled = pricesSettledFor !== activeCollection.id;
    pricesSettledFor = activeCollection.id;
    if (changed || updated || justSettled) {
      recomputeAlerts();
      renderCardList(els.detailSearch.value);
      updateCardDetailPrice();
      els.scanSessionTitle.textContent = scanTitle();   // only the title: redrawing the rows would close an open drop-down
    }
  } catch (err) { /* prices are a nicety: never get in the way */ }
}

// Prices for the collections grid: whatever isn't known yet, a batch at a time.
async function loadGridPrices() {
  if (!pricesEnabled()) return;
  const cards = collections.flatMap((c) => c.cards).filter((c) => unitPrice(c) === null).slice(0, 150);
  if (cards.length === 0) return;
  if (await loadPrices(cards)) renderCollectionGrid();
}

function updateCardDetailPrice() {
  if (!detailCard || !pricesEnabled()) {
    els.cardDetailPrice.textContent = '';
    return;
  }
  const price = unitPrice(detailCard);
  els.cardDetailPrice.textContent =
    price === null ? '' : `${formatPrice(price)} each · ${formatPrice(price * detailCard.quantity)} total${detailAlert && detailAlert.drop ? ` · was ${formatPrice(detailAlert.drop.from)}` : ''}`;
}

// the currency being shown changed (a pick in Settings, or rates just arrived): redraw whatever shows a price
window.addEventListener('binder:currency-changed', () => {
  renderCollectionGrid();
  if (activeCollection) {
    renderCardList(els.detailSearch.value);
    updateCardDetailPrice();
  }
});

// sync.js changed what's stored on this device (another device's edits arrived): show it
export async function reloadCollections() {
  collections = await api.getCollections();
  if (activeCollection) {
    const fresh = collections.find((c) => c.id === activeCollection.id);
    if (!fresh) {
      closeCardDetail();
      closeCollectionDetail();
    } else {
      activeCollection = fresh;
      renderCardList(els.detailSearch.value);
      syncActiveCollectionIntoList();
      if (detailCard) {
        detailCard = fresh.cards.find((c) => c.id === detailCard.id) || null;
        if (detailCard) {
          els.cardDetailQty.textContent = detailCard.quantity;
          updateCardDetailPrice();
        } else {
          closeCardDetail();
        }
      }
    }
  }
  renderCollectionGrid();
  loadGridPrices();
}
// showing the Collection tab: the list's tiles rise in again
window.addEventListener('binder:tab', (e) => {
  if (e.detail === 'collection' && !activeCollection) { gridEnter = true; renderCollectionGrid(); }
});
window.addEventListener('binder:collections-changed', () => { reloadCollections().catch(() => {}); });

// -----------------------------------------------------------------
// new collection modal (a name; a deck also asks for its game, then its format). The same sheet changes the game and
// format of a deck that is already made (`editingDeck`).
// -----------------------------------------------------------------
let deckPick = { game: '', format: '' };
let editingDeck = null;

// what a new list of this kind is made with besides its name: a deck's game and format, the fixed id of the one
// wishlist or tradelist
function newListExtra(kind, deck = null) {
  if (kind === 'deck') return deck;  // (a deck made by an import has none yet)
  return isSingleList(kind) ? { id: kind } : null;
}

function showDeckPick() {
  setGamePicker(els.newDeckGame, deckPick.game);
  const formats = formatsOf(deckPick.game);
  els.newDeckFormat.innerHTML = deckPick.game
    ? `<option value="">Choose a format</option>${formats.map((f) => `<option value="${f.key}">${f.label}</option>`).join('')}`
    : '<option value="">Choose a game first</option>';
  els.newDeckFormat.disabled = !deckPick.game;
  els.newDeckFormat.value = deckPick.format;
}
function openNewCollectionModal() {
  const words = kindWords(activeKind);
  editingDeck = null;
  els.newTitle.textContent = `New ${words.singular}`;
  els.newName.placeholder = words.placeholder;
  els.newHint.textContent = words.hint;
  els.newHint.classList.toggle('hidden', !words.hint);
  document.getElementById('new-collection-games').classList.toggle('hidden', activeKind !== 'collection');
  els.newNameBlock.classList.remove('hidden');
  els.newCreateBtn.textContent = `Create ${words.singular}`;
  els.newName.value = '';
  els.newDeckFields.classList.toggle('hidden', activeKind !== 'deck');
  if (activeKind === 'deck') {
    deckPick = { game: '', format: '' };
    showDeckPick();
  }
  updateCreateBtnState();
  els.newModal.classList.remove('hidden');
  if (activeKind !== 'deck') setTimeout(() => els.newName.focus(), 50);
}
// change the game and format of the open deck (a deck made before they were asked for starts from a guess at the game)
function openDeckFormatModal() {
  if (!activeCollection || kindOf(activeCollection) !== 'deck') return;
  editingDeck = activeCollection;
  const have = deckFormatOf(activeCollection);
  deckPick = have ? { ...have } : { game: gameOfCards(activeCollection.cards), format: '' };
  els.newTitle.textContent = 'Game and format';
  els.newHint.classList.add('hidden');
  els.newNameBlock.classList.add('hidden');
  els.newCreateBtn.textContent = 'Save';
  els.newDeckFields.classList.remove('hidden');
  showDeckPick();
  updateCreateBtnState();
  els.newModal.classList.remove('hidden');
}
function closeNewCollectionModal() {
  els.newModal.classList.add('hidden');
  editingDeck = null;
}
function updateCreateBtnState() {
  const deckFields = !els.newDeckFields.classList.contains('hidden');
  const needsName = !editingDeck;
  els.newCreateBtn.disabled = (needsName && !els.newName.value.trim()) || (deckFields && !(deckPick.game && deckPick.format));
}
wireGamePicker(els.newDeckGame, (value) => {
  if (value !== deckPick.game) deckPick = { game: value, format: '' };  // a format belongs to one game
  showDeckPick();
  updateCreateBtnState();
});
els.newDeckFormat.addEventListener('change', () => {
  deckPick.format = els.newDeckFormat.value;
  updateCreateBtnState();
});

els.newName.addEventListener('input', updateCreateBtnState);
els.newCancelBtn.addEventListener('click', closeNewCollectionModal);
els.newModal.addEventListener('click', (e) => { if (e.target === els.newModal) closeNewCollectionModal(); });
// a form, so Enter in the name field submits it (the disabled button blocks that until there is enough to go on)
els.newForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (editingDeck) {
    await saveDeckFormat();
    return;
  }
  const name = els.newName.value.trim();
  if (!name) return;
  els.newCreateBtn.disabled = true;
  try {
    const collection = await api.createCollection(name, activeKind, newListExtra(activeKind, { ...deckPick }));
    collections.push(collection);
    renderCollectionGrid();
    closeNewCollectionModal();
    showToast(`Created "${name}"`);
    await openCollection(collection.id).catch(() => {});  // it is made and in the grid either way
  } catch (err) {
    // e.g. the limit on how many lists there may be
    showToast(err.message || `Could not create the ${kindWords(activeKind).singular}`, 3500);
    closeNewCollectionModal();
  }
});

async function saveDeckFormat() {
  const deck = editingDeck;
  els.newCreateBtn.disabled = true;
  try {
    const updated = await api.setDeckFormat(deck.id, deckPick.game, deckPick.format);
    const at = collections.findIndex((c) => c.id === updated.id);
    if (at !== -1) collections[at] = updated;
    if (activeCollection && activeCollection.id === updated.id) {
      activeCollection = updated;
      useDeckFormat(updated);
      applyDeckGame();
      renderCardList(els.detailSearch.value);
      syncActiveCollectionIntoList();
    }
    closeNewCollectionModal();
    showToast(`${deckFormatText(updated)}`);
  } catch (err) {
    showToast(err.message || "Couldn't change the game and format", 3500);
    updateCreateBtnState();
  }
}
els.deckFormatBtn.addEventListener('click', openDeckFormatModal);

// a Magic deck's legality panel starts on the deck's own format
function useDeckFormat(deck) {
  const have = deckFormatOf(deck);
  if (have && have.game === 'mtg') {
    legalFormatKey = have.format;
    els.legalFormat.value = legalFormatKey;
  }
}
// adding cards to a deck starts on the deck's game
function applyDeckGame() {
  const have = activeCollection && kindOf(activeCollection) === 'deck' ? deckFormatOf(activeCollection) : null;
  if (!have) return;
  selectedSearchGame = have.game;
  selectedScanGame = have.game;
  setGamePicker(els.searchGamePicker, have.game);
  setGamePicker(els.scanGamePicker, have.game);
}

// -----------------------------------------------------------------
// delete collection (with confirmation)
// -----------------------------------------------------------------
function openConfirmDelete(list) {
  deleteTargetId = list.id;
  const count = totalCopies(list.cards);
  const cards = `${count} card${count === 1 ? '' : 's'}`;
  const covers = coverImages(list.cards);
  els.confirmDeleteTitle.textContent = `Delete ${kindWords(kindOf(list)).singular}?`;
  els.confirmDeleteThumbs.innerHTML = covers.map((src) => `<img src="${escapeHtml(src)}" alt="">`).join('');
  els.confirmDeleteThumbs.classList.toggle('hidden', !covers.length);
  els.confirmDeleteName.textContent = list.name;
  els.confirmDeleteCount.textContent = cards;
  els.confirmDeleteSubmit.textContent = count ? `Delete ${cards}` : 'Delete';
  els.confirmDeleteModal.classList.remove('hidden');
}
function closeConfirmDelete() {
  deleteTargetId = null;
  els.confirmDeleteModal.classList.add('hidden');
}
els.confirmDeleteCancel.addEventListener('click', closeConfirmDelete);
els.confirmDeleteModal.addEventListener('click', (e) => { if (e.target === els.confirmDeleteModal) closeConfirmDelete(); });
els.confirmDeleteSubmit.addEventListener('click', async () => {
  if (!deleteTargetId) return;
  const id = deleteTargetId;
  const wasActive = activeCollection && activeCollection.id === id;
  const deleted = collections.find((c) => c.id === id);
  els.confirmDeleteSubmit.disabled = true;
  try {
    await api.deleteCollection(id);
    collections = collections.filter((c) => c.id !== id);
    if (wasActive) closeCollectionDetail();
    renderCollectionGrid();
    const label = kindWords(kindOf(deleted)).singular;
    showToast(`${label[0].toUpperCase()}${label.slice(1)} deleted`);
  } finally {
    els.confirmDeleteSubmit.disabled = false;
    closeConfirmDelete();
  }
});
// renaming a list: from its tile in the grid, or from the More menu inside it
function openRename(list) {
  const sheet = openSheet({ title: `Rename ${kindWords(kindOf(list)).singular}` });
  sheet.body.innerHTML = `
    <label class="field-label" for="rename-input">Name</label>
    <input class="field-input" id="rename-input" type="text" maxlength="80" autocomplete="off">
    <p class="field-hint field-hint--error hidden" data-role="error"></p>
    <div class="sheet-actions"><button class="btn btn-secondary" type="button" data-role="cancel">Cancel</button><button class="btn btn-primary" type="button" data-role="save">Save</button></div>`;
  const input = sheet.body.querySelector('#rename-input');
  const error = sheet.body.querySelector('[data-role="error"]');
  const save = sheet.body.querySelector('[data-role="save"]');
  input.value = list.name;
  setTimeout(() => { input.focus(); input.select(); }, 50);
  const submit = async () => {
    const name = input.value.replace(/\s+/g, ' ').trim();
    if (!name) { error.textContent = 'Enter a name'; error.classList.remove('hidden'); return; }
    if (name === list.name) { sheet.close(); return; }
    save.disabled = true;
    try {
      const updated = await api.renameCollection(list.id, name);
      const idx = collections.findIndex((c) => c.id === list.id);
      if (idx !== -1) collections[idx] = updated;
      if (activeCollection && activeCollection.id === list.id) {
        activeCollection = updated;
        syncActiveCollectionIntoList();
      }
      renderCollectionGrid();
      sheet.close();
      showToast('Renamed');
    } catch (err) {
      save.disabled = false;
      error.textContent = err.message || "Couldn't rename it";
      error.classList.remove('hidden');
    }
  };
  save.addEventListener('click', submit);
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); submit(); } });
  sheet.body.querySelector('[data-role="cancel"]').addEventListener('click', () => sheet.close());
}
document.getElementById('rename-collection-btn').addEventListener('click', () => { if (activeCollection) openRename(activeCollection); });

// "Duplicate": a copy of the open collection or deck (the tradelist and the wishlist are one each, so they have no copy)
async function duplicateActiveList() {
  const source = activeCollection;
  const kind = kindOf(source);
  if (!source || isSingleList(kind)) return;
  try {
    const made = await api.createCollection(copyName(source.name, collections.map((c) => c.name)), kind, newListExtra(kind, kind === 'deck' ? { game: source.game, format: source.format } : null));
    let copy = made;
    const cards = cardsToCopy(source.cards);
    if (cards.length) copy = await api.addCardsToCollection(made.id, cards);
    if (kind === 'deck') {
      const marks = deckMarks(source.cards, copy.cards);
      for (const m of marks) {
        if (m.board) await api.setCardBoard(copy.id, m.id, m.board);
        if (m.commander) await api.setCardCommander(copy.id, m.id, true);
      }
      const owned = Object.fromEntries(marks.filter((m) => m.owned).map((m) => [m.id, m.owned]));
      if (Object.keys(owned).length) await api.setDeckOwned(copy.id, owned);
    }
    await refreshCollections();
    showToast(`Made ${copy.name}`, 3000);
    await openCollection(copy.id);
  } catch (err) {
    showToast(err.message || 'Could not make a copy', 3500);
  }
}
document.getElementById('duplicate-collection-btn').addEventListener('click', duplicateActiveList);
els.deleteCollectionBtn.addEventListener('click', () => {
  if (!activeCollection) return;
  openConfirmDelete(activeCollection);
});

// -----------------------------------------------------------------
// collection detail
// -----------------------------------------------------------------
export async function openCollection(id) {
  activeCollection = await api.getCollection(id);
  if (!activeCollection) return;
  pricesSettledFor = '';
  selecting = false;
  chosen = new Set();
  removeArmed = false;
  updateSelectBar();
  els.listSubview.classList.add('hidden');
  els.detailSubview.classList.remove('hidden');
  els.fab.classList.remove('hidden');
  const words = kindWords(kindOf(activeCollection));
  els.detailEmptyTitle.textContent = words.listEmpty;
  showEmptyActions(kindOf(activeCollection));
  tipDeck = '';
  els.detailSearch.value = '';
  resetFilters();
  cardFilter.sort = loadListSorts(SORTS.map((x) => x.value))[activeCollection.id] || '';   // the order this list was left in
  els.curveToggle.setAttribute('aria-expanded', 'false');
  els.legalToggle.setAttribute('aria-expanded', 'false');
  els.missingToggle.setAttribute('aria-expanded', 'false');
  infoAsked = '';
  useDeckFormat(activeCollection);
  applyDeckGame();
  renderCardList('');
  if (onNavigate) {
    onNavigate({ inDetail: true, title: activeCollection.name, subtitle: headerCount(activeCollection), kind: kindOf(activeCollection), id: activeCollection.id });
  }
  refreshPrices(activeCollection);
}

export function closeCollectionDetail() {
  activeCollection = null;
  gridEnter = true;
  els.detailSubview.classList.add('hidden');
  els.listSubview.classList.remove('hidden');
  // the lists slide back in from the left; only for this return, not each time the tab is shown again
  if (els.listSubview.closest('.view').classList.contains('is-active')) {
    els.listSubview.classList.add('is-back');
    els.listSubview.addEventListener('animationend', function done(e) {
      if (e.target !== els.listSubview) return;
      els.listSubview.classList.remove('is-back');
      els.listSubview.removeEventListener('animationend', done);
    });
  }
  els.fab.classList.add('hidden');
  if (onNavigate) onNavigate({ inDetail: false, title: 'Collection', subtitle: '' });
}

// filtering is done client-side against data already in memory, so this
// stays fast on its own — but we still debounce the render slightly so
// fast typing doesn't thrash the DOM on large binders.
let cardListRenderToken = 0;
function renderCardList(filter) {
  if (!activeCollection) return;
  const token = ++cardListRenderToken;
  const q = filter.trim().toLowerCase();
  const narrowed = q !== '' || activeFilterCount(cardFilter) > 0;
  const cards = filterCards(activeCollection.cards, q, cardFilter, localUnitPrice, DEFAULT_CONDITION);
  if (token !== cardListRenderToken) return; // a newer render already queued
  const total = activeCollection.cards.length;
  const maxCards = limitsOf(kindOf(activeCollection)).cards;
  const isDeckList = kindOf(activeCollection) === 'deck';
  const totalText = isDeckList ? deckCount(activeCollection.cards, maxCards) : `${total} card${total === 1 ? '' : 's'}`;
  const totals = isDeckList ? deckTotals(activeCollection.cards) : null;
  const haveText = totals && total > 0 ? ` · have ${totals.owned} of ${totals.needed}` : '';
  const picked = isDeckList ? deckFormatOf(activeCollection) : null;
  const chips = picked ? `<span class="chip">${escapeHtml(gameName(picked.game))}</span><span class="chip chip--accent">${escapeHtml(formatLabel(picked.game, picked.format))}</span>` : '';
  const copiesText = isDeckList ? '' : copiesSuffix(activeCollection.cards);   // (a deck's "have x of y" already counts copies)
  const counts = `${totalText}${copiesText}${haveText}${narrowed ? ` · ${cards.length} match${cards.length === 1 ? '' : 'es'}` : ''}${valueSuffix(activeCollection.cards, isDeckList)}`;
  els.detailCount.innerHTML = `${chips}<span>${escapeHtml(counts)}</span>`;
  // "Common 12 · Rare 3" under the count (not for a deck, whose panels already say plenty)
  const rarityText = isDeckList ? '' : rarityLine(activeCollection.cards);
  document.getElementById('collection-rarities').textContent = rarityText;
  document.getElementById('collection-rarities').classList.toggle('hidden', !rarityText);
  els.ownCheckBtn.classList.toggle('hidden', !isDeckList);
  updateTickTip(isDeckList, total);
  showListNote();
  document.getElementById('own-all-btn').classList.toggle('hidden', !isDeckList);
  if (isDeckList) document.getElementById('own-all-label').textContent = ownedAllMap(activeCollection.cards).allOwned ? 'Clear owned marks' : 'Mark all as owned';
  document.getElementById('duplicate-collection-btn').classList.toggle('hidden', isSingleList(kindOf(activeCollection)));
  document.getElementById('find-trades-btn').classList.toggle('hidden', !['wishlist', 'tradelist'].includes(kindOf(activeCollection)));
  els.handBtn.classList.toggle('hidden', !isDeckList);
  els.deckFormatBtn.classList.toggle('hidden', !isDeckList);
  if (isDeckList) {
    const label = deckFormatText(activeCollection) ? `${deckFormatText(activeCollection)} · change the game and format` : 'Set the game and format';
    els.deckFormatBtn.title = label;
    els.deckFormatBtn.setAttribute('aria-label', label);
  }
  updateCurve();
  updateLegality();
  updateMissing();
  els.cardList.innerHTML = '';
  els.detailEmpty.classList.toggle('hidden', total > 0);
  els.noMatches.classList.toggle('hidden', total === 0 || cards.length > 0);
  updateFilterControls();
  refreshStock();
  const groupField = document.getElementById('group-set-field');
  groupField.classList.toggle('hidden', isDeckList);
  document.getElementById('group-set-toggle').checked = groupBySetOn;

  const makeRow = (card) => {
    const condition = card.condition || DEFAULT_CONDITION;
    const row = document.createElement('div');
    row.className = `card-row card-row--owned${selecting ? ' card-row--select' : ''}`;
    row.innerHTML = `
      ${selecting ? `<input class="select-box" type="checkbox" aria-label="Select ${escapeHtml(card.name)}"${chosen.has(card.id) ? ' checked' : ''}>` : ''}
      <div class="card-thumb" data-action="open-detail">${cardThumb(card)}</div>
      <div class="card-info" data-action="open-detail">
        <p class="card-name">${selecting ? escapeHtml(card.name) : `<button type="button" class="card-open" aria-label="${escapeHtml(card.name)}, card details">${escapeHtml(card.name)}</button>`}</p>
        <p class="card-meta">
          <span class="game-dot game-dot--${escapeHtml(card.game)}" title="${escapeHtml(GAME_LABELS[card.game] || '')}"></span>
          ${escapeHtml(card.set || '')} &middot; ${escapeHtml(card.rarity || '')}
          <span class="condition-badge" title="${escapeHtml(condition)}">${escapeHtml(CONDITION_ABBR[condition] || condition)}</span>
          ${card.foil === true ? '<span class="foil-badge" title="Foil">FOIL</span>' : ''}
          ${card.language && card.language !== 'English' ? `<span class="lang-badge" title="${escapeHtml(card.language)}">${escapeHtml(card.language)}</span>` : ''}
          ${isUnmatched(card) ? '<span class="unmatched-badge" role="img" aria-label="Unmatched card" title="Unmatched card">?</span>' : ''}
          ${card.commander === true ? '<span class="commander-badge" title="Commander">Commander</span>' : ''}
          ${priceBadge(card)}
          ${stockBadge(card)}
          ${alertBadge(card)}
          ${isDeckList ? ownPill(card) : ''}
          ${isDeckList ? legalBadge(card) : ''}
        </p>
      </div>
      <div class="card-qty">
        <button class="qty-btn" data-action="dec" aria-label="Decrease quantity"><svg viewBox="0 0 24 24"><path d="M5 12h14"/></svg></button>
        <span>${escapeHtml(card.quantity)}</span>
        <button class="qty-btn" data-action="inc" aria-label="Increase quantity"><svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg></button>
      </div>
    `;
    if (selecting) {
      row.querySelector('.card-qty').remove();
      row.addEventListener('click', (e) => {
        chosen = toggleId(chosen, card.id);
        const box = row.querySelector('.select-box');
        box.checked = chosen.has(card.id);
        if (e.target === box) e.stopPropagation();
        updateSelectBar();
      });
      return row;
    }
    const pill = row.querySelector('[data-action="toggle-owned"]');
    if (pill) pill.addEventListener('click', (e) => { e.stopPropagation(); toggleOwned(card); });
    row.querySelector('[data-action="dec"]').addEventListener('click', (e) => { e.stopPropagation(); changeQty(card, -1); });
    row.querySelector('[data-action="inc"]').addEventListener('click', (e) => { e.stopPropagation(); changeQty(card, 1); });
    makeQuantityEditable(row.querySelector('.card-qty span'), { getValue: () => card.quantity, onCommit: (n) => setQty(card, n) });
    row.querySelectorAll('[data-action="open-detail"]').forEach((el) => {
      el.addEventListener('click', () => openCardDetail(card));
    });
    return row;
  };

  // a deck is laid out by card type (and a Commander deck starts with its commander)
  const sectionGame = isDeckList ? deckGame() : '';
  if (sectionGame) {
    askCardInfo();   // the types come from the card sites; the list is drawn again when they arrive
    const sections = deckSections(cards, activeCollection.cards, (card) => cardInfo.get(card), { commanderSlot: hasCommanderSlot(deckFormatOf(activeCollection)), game: sectionGame });
    for (const section of sections) {
      const head = document.createElement('div');
      head.className = 'card-group-head';
      head.innerHTML = `<span>${escapeHtml(section.title)}</span><span class="card-group-count">${section.count}</span>`;
      if (section.key === 'Commander' && !section.emptySlot) {
        const change = document.createElement('button');
        change.type = 'button';
        change.className = 'link-btn';
        change.textContent = 'Change';
        change.addEventListener('click', () => openCommanderPicker({ replace: true }));
        head.insertBefore(change, head.lastElementChild);
      }
      els.cardList.appendChild(head);
      if (section.emptySlot) {
        const slot = document.createElement('button');
        slot.type = 'button';
        slot.className = 'commander-slot';
        slot.textContent = 'Choose a commander';
        slot.addEventListener('click', () => openCommanderPicker());
        els.cardList.appendChild(slot);
      }
      section.cards.forEach((card) => els.cardList.appendChild(makeRow(card)));
    }
  } else if (groupBySetOn) {
    for (const group of groupBySet(cards)) {
      const head = document.createElement('div');
      head.className = 'card-group-head';
      head.innerHTML = `<span>${escapeHtml(group.title)}</span><span class="card-group-count">${group.count}</span>`;
      els.cardList.appendChild(head);
      group.cards.forEach((card) => els.cardList.appendChild(makeRow(card)));
    }
  } else {
    cards.forEach((card) => els.cardList.appendChild(makeRow(card)));
  }
}

// "Group cards by set" (not for a deck, which is laid out by card type): kept between launches
const GROUP_SET_KEY = 'binder_group_by_set';
let groupBySetOn = false;
try { groupBySetOn = localStorage.getItem(GROUP_SET_KEY) === '1'; } catch (e) { /* off */ }



// ---- what Scryfall says about a deck's Magic cards (cardInfo.js): drawn in the mana curve and legality panels ----
let infoLoading = false;
let infoAsked = '';  // which cards were last asked about, so a look-up that finds nothing (offline) isn't repeated in a loop

// Starts the look-up of what the open panels need, once for a given set of cards; redraws the panels when it is done.
function askCardInfo() {
  const wanted = cardInfo.needed(activeCollection.cards).map(([key]) => key).sort().join('|');
  if (wanted && wanted !== infoAsked && !infoLoading) {
    infoAsked = wanted;
    infoLoading = true;
    const deckId = activeCollection.id;
    cardInfo.load(activeCollection.cards).finally(() => {
      infoLoading = false;
      if (activeCollection && activeCollection.id === deckId) {
        updateCurve();
        updateLegality();
        renderCardList(els.detailSearch.value);
      }
    });
  }
}

const isOpen = (toggle) => toggle.getAttribute('aria-expanded') === 'true';
// the game a deck is laid out for: the one it was made for, else (an older deck with no game) the one all its cards are from, else
// Magic when it holds Magic cards; '' when there is none (a deck that mixes other games stays one list)
function deckGame() {
  if (!activeCollection || kindOf(activeCollection) !== 'deck') return '';
  const have = deckFormatOf(activeCollection);
  if (have) return have.game;
  return gameOfCards(activeCollection.cards) || (activeCollection.cards.some((c) => c.game === 'mtg') ? 'mtg' : '');
}
// a Magic deck: one made for Magic, or (an older deck with no game) one that holds Magic cards
const deckWithMagic = () => {
  if (!activeCollection || kindOf(activeCollection) !== 'deck') return false;
  const have = deckFormatOf(activeCollection);
  return have ? have.game === 'mtg' : activeCollection.cards.some((c) => c.game === 'mtg');
};

// "What am I missing?": the deck's cards still to find, each one tap from a search for it in the shop
function updateMissing() {
  const show = !!activeCollection && kindOf(activeCollection) === 'deck';
  els.missingBox.classList.toggle('hidden', !show);
  els.missingToggle.classList.toggle('hidden', !show);
  if (!show) return;
  const open = isOpen(els.missingToggle);
  els.missingPanel.classList.toggle('hidden', !open);
  if (!open) return;
  const m = missingCards(activeCollection.cards, (card) => (pricesEnabled() ? unitPrice(card) : null));
  if (m.rows.length === 0) {
    els.missingPanel.innerHTML = '<p class="field-hint">You have every card in this deck.</p>';
    return;
  }
  const cost = pricesEnabled() && m.cost > 0 ? ` &middot; about ${escapeHtml(formatPrice(m.cost))}${m.unpriced ? '+' : ''} to buy` : '';
  els.missingPanel.innerHTML = `<p class="missing-summary">${m.copies} card${m.copies === 1 ? '' : 's'} to find${cost} <button class="link-btn" type="button" id="missing-to-wishlist">Add all to wishlist</button></p>` + m.rows.map((r, i) => `
    <button class="missing-row" type="button" data-i="${i}" aria-label="Find ${escapeHtml(r.card.name)} in the shop">
      <span class="missing-name">${escapeHtml(r.card.name)}</span>
      <span class="missing-need">${r.missing} needed</span>
      <span class="missing-find">Find in shop <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg></span>
    </button>`).join('');
  const toWishlist = document.getElementById('missing-to-wishlist');
  if (toWishlist) toWishlist.addEventListener('click', async () => {
    toWishlist.disabled = true;
    try {
      let list = listsOfKind(collections, 'wishlist')[0];
      if (!list) {
        list = await api.createCollection(kindWords('wishlist').tab, 'wishlist', { id: 'wishlist' });
        collections.push(list);
      }
      await api.addCardsToCollection(list.id, wishlistCards(m));
      await refreshCollections();
      showToast(`Added ${m.copies} card${m.copies === 1 ? '' : 's'} to your wishlist`, 3000);
    } catch (err) {
      showToast(err.message || 'Could not add to your wishlist', 3500);
    } finally {
      toWishlist.disabled = false;
    }
  });
  els.missingPanel.querySelectorAll('.missing-row').forEach((b) => b.addEventListener('click', () => {
    const row = m.rows[Number(b.dataset.i)];
    window.dispatchEvent(new CustomEvent('binder:goto', { detail: { tab: 'shop' } }));
    window.dispatchEvent(new CustomEvent('binder:shop-search', { detail: { query: row.card.name } }));
  }));
}
els.missingToggle.addEventListener('click', () => {
  els.missingToggle.setAttribute('aria-expanded', String(!isOpen(els.missingToggle)));
  updateMissing();
});

// a deck's mana curve (manaCurve.js)
function updateCurve() {
  const show = deckWithMagic();
  els.curveBox.classList.toggle('hidden', !show);
  els.curveToggle.classList.toggle('hidden', !show);
  if (!show) return;
  els.curvePanel.classList.toggle('hidden', !isOpen(els.curveToggle));
  if (!isOpen(els.curveToggle)) return;
  askCardInfo();
  const info = (card) => cardInfo.get(card);
  const mainDeck = activeCollection.cards.filter((c) => c.board !== 'side' && c.board !== 'maybe');   // the sideboard and maybeboard are not part of the stats
  const stats = deckStats(mainDeck, info, pricesEnabled() ? collectionValue(mainDeck) : null);
  els.curvePanel.innerHTML = deckStatsHtml(stats, { loading: infoLoading }) + curveHtml(manaCurve(mainDeck, info), { loading: infoLoading });
}
els.curvePanel.addEventListener('click', (e) => {
  if (!e.target.closest('[data-curve-retry]')) return;
  infoAsked = '';
  updateCurve();
});
els.curveToggle.addEventListener('click', () => {
  els.curveToggle.setAttribute('aria-expanded', String(!isOpen(els.curveToggle)));
  infoAsked = '';
  updateCurve();
});

// a deck's legality in a format (deckLegality.js), with a badge on each card that isn't plainly legal there
const FORMAT_KEY = 'binder_deck_format';
let legalFormatKey = FORMATS[0].key;
try {
  const saved = localStorage.getItem(FORMAT_KEY);
  if (formatByKey(saved)) legalFormatKey = saved;
} catch (e) { /* no storage: the first format */ }
els.legalFormat.innerHTML = FORMATS.map((f) => `<option value="${f.key}">${f.label}</option>`).join('');
els.legalFormat.value = legalFormatKey;

function updateLegality() {
  const show = deckWithMagic();
  els.legalBox.classList.toggle('hidden', !show);
  els.legalToggle.classList.toggle('hidden', !show);
  if (!show) return;
  const open = isOpen(els.legalToggle);
  els.legalPanel.classList.toggle('hidden', !open);
  if (!open) return;
  askCardInfo();
  const result = checkFormat(formatByKey(legalFormatKey), activeCollection.cards, (card) => cardInfo.get(card));
  els.legalResult.innerHTML = legalityHtml(result, { loading: infoLoading });
}

// "Banned" / "Not legal" / "Restricted" for a deck card in the picked format (only while the legality panel is open)
function legalBadge(card) {
  if (!isOpen(els.legalToggle) || card.game !== 'mtg') return '';
  const status = cardStatus(cardInfo.get(card), legalFormatKey);
  const word = statusWord(status);
  return word ? `<span class="legal-badge legal-badge--${status}" title="${word} in ${formatByKey(legalFormatKey).label}">${word}</span>` : '';
}
els.legalToggle.addEventListener('click', () => {
  els.legalToggle.setAttribute('aria-expanded', String(!isOpen(els.legalToggle)));
  infoAsked = '';
  updateLegality();
  renderCardList(els.detailSearch.value);
});
els.legalFormat.addEventListener('change', () => {
  legalFormatKey = els.legalFormat.value;
  try { localStorage.setItem(FORMAT_KEY, legalFormatKey); } catch (e) { /* not remembered */ }
  updateLegality();
  renderCardList(els.detailSearch.value);
});
window.addEventListener('binder:cardinfo-changed', () => { if (activeCollection) { updateCurve(); updateLegality(); } });

// the price of one copy in the currency being shown (what the price filter and sorting compare), or null
function localUnitPrice(card) {
  const usd = unitPrice(card);
  return usd === null ? null : toLocalPrice(usd);
}

// "2/4" in a deck row: how many of the copies the deck needs the person has; tapping it marks all or none of them
function ownPill(card) {
  const have = ownedOf(card);
  const state = have >= card.quantity ? 'full' : have > 0 ? 'part' : 'none';
  const label = state === 'full' ? 'Have all' : state === 'none' ? 'Missing' : `Have ${have}/${card.quantity}`;
  return `<button class="own-pill own-pill--${state}" data-action="toggle-owned" title="Tap to mark all or none as owned">${label}</button>`;
}

async function setOwned(card, owned) {
  try {
    activeCollection = await api.setCardOwned(activeCollection.id, card.id, owned);
  } catch (err) {
    showToast(err.message || 'Could not save that', 3500);
    return false;
  }
  renderCardList(els.detailSearch.value);
  syncActiveCollectionIntoList();
  return true;
}

// a deck's commander (Commander and Brawl decks): marked on a card, shown in its own section at the top
async function setCommander(card, on) {
  try {
    activeCollection = await api.setCardCommander(activeCollection.id, card.id, on);
  } catch (err) {
    showToast(err.message || 'Could not save that', 3500);   // e.g. "A deck can have at most 2 commanders"
    return false;
  }
  renderCardList(els.detailSearch.value);
  syncActiveCollectionIntoList();
  return true;
}

// the slot's "Choose a commander" (and "Change" on a commander): the deck's own cards first, then every card of the deck's game from the catalog,
// which is added to the deck as it is chosen. `replace` takes the commander mark off the current commander(s) first.
function openCommanderPicker({ replace = false } = {}) {
  if (!activeCollection) return;
  const game = deckGame() || 'mtg';
  const sheet = openSheet({ title: replace ? 'Change commander' : 'Choose a commander' });
  sheet.body.innerHTML = `<input class="field-input" type="search" placeholder="Search for a commander&hellip;" autocomplete="off" data-role="q">
    <div class="commander-pick" data-role="list"></div>`;
  const list = sheet.body.querySelector('[data-role="list"]');
  const q = sheet.body.querySelector('[data-role="q"]');
  let asked = 0;

  const clearOld = async (keepId) => {
    for (const old of activeCollection.cards.filter((c) => c.commander === true && c.id !== keepId)) {
      activeCollection = await api.setCardCommander(activeCollection.id, old.id, false);
    }
  };
  const choose = async (card) => {
    try {
      if (replace) await clearOld(card.id);
    } catch (err) {
      showToast(err.message || 'Could not save that', 3500);
      return;
    }
    if (await setCommander(card, true)) sheet.close();
  };
  const chooseFromCatalog = async (result) => {
    const card = { ...result, game, condition: newCondition() };
    try {
      activeCollection = await api.addCardToCollection(activeCollection.id, card);
    } catch (err) {
      showToast(err.message || `Could not add ${card.name}`, 3500);
      return;
    }
    const row = findCardRow(activeCollection, card);
    if (!row) { renderCardList(els.detailSearch.value); return; }
    await choose(row);
    refreshPrices(activeCollection);
  };
  const button = (text, meta, onClick, image) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'commander-pick-item';
    b.innerHTML = `<span class="market-art commander-thumb">${artHtml(image, text)}</span><span class="commander-pick-text">${escapeHtml(text)}${meta ? ` <span class="cart-line-meta">${escapeHtml(meta)}</span>` : ''}</span>`;
    b.addEventListener('click', onClick);
    return b;
  };
  const heading = (text) => {
    const h = document.createElement('p');
    h.className = 'commander-pick-head';
    h.textContent = text;
    return h;
  };
  const draw = async () => {
    const needle = q.value.trim().toLowerCase();
    const mine = activeCollection.cards.filter((c) => c.commander !== true && c.name.toLowerCase().includes(needle)).sort((a, b) => a.name.localeCompare(b.name));
    list.innerHTML = '';
    if (mine.length) {
      list.appendChild(heading('In this deck'));
      mine.slice(0, 30).forEach((card) => list.appendChild(button(card.name, card.set || '', () => choose(card), card.image)));
    }
    if (needle.length < 2) {
      if (!mine.length) list.appendChild(Object.assign(document.createElement('p'), { className: 'setting-hint', textContent: 'Type a card name.' }));
      return;
    }
    const mineAsked = ++asked;
    const wait = Object.assign(document.createElement('div'), { className: 'skeleton cart-skel' });
    list.appendChild(wait);
    let found = [];
    try {
      found = await api.searchCards(game, q.value.trim(), { limit: 12 });
    } catch (err) { /* the deck's own cards still show */ }
    if (mineAsked !== asked) return;   // a newer search took over
    wait.remove();
    if (found.length) {
      list.appendChild(heading('All cards'));
      found.forEach((result) => list.appendChild(button(result.name, [result.set, result.rarity].filter(Boolean).join(' · '), () => chooseFromCatalog(result), result.image)));
    } else if (!mine.length) {
      list.appendChild(Object.assign(document.createElement('p'), { className: 'setting-hint', textContent: 'No card matches.' }));
    }
  };
  let timer = null;
  q.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(draw, 200); });
  draw();
  setTimeout(() => q.focus(), 50);
}

function toggleOwned(card) {
  return setOwned(card, ownedOf(card) >= card.quantity ? 0 : card.quantity);
}

// "Check my collections": marks the deck's cards that the person's collections already hold (never lowers a card
// they have marked themselves)
async function checkOwnedFromCollections() {
  if (!activeCollection || kindOf(activeCollection) !== 'deck') return;
  const found = ownedFromCollections(activeCollection.cards, collections);
  const owned = {};
  for (const card of activeCollection.cards) owned[card.id] = Math.max(ownedOf(card), found[card.id] || 0);
  const before = deckTotals(activeCollection.cards).owned;
  try {
    activeCollection = await api.setDeckOwned(activeCollection.id, owned);
  } catch (err) {
    showToast(err.message || 'Could not check your collections', 3500);
    return;
  }
  const t = deckTotals(activeCollection.cards);
  renderCardList(els.detailSearch.value);
  syncActiveCollectionIntoList();
  showToast(t.owned === before ? `Nothing new found: you have ${t.owned} of ${t.needed}` : `Marked ${t.owned - before} more as owned: you have ${t.owned} of ${t.needed}`, 3500);
}
els.ownCheckBtn.addEventListener('click', checkOwnedFromCollections);
{
  const select = document.getElementById('list-sort');
  select.innerHTML = LIST_SORTS.map((o) => `<option value="${o.value}">${o.label}</option>`).join('');
  select.value = listSortMode;
  select.addEventListener('change', () => {
    listSortMode = select.value;
    try { localStorage.setItem(SORT_KEY, listSortMode); } catch (e) { /* not remembered */ }
    renderCollectionGrid();
  });
}
document.getElementById('stats-btn').addEventListener('click', () => openStats(collections));
document.getElementById('trade-extras-btn').addEventListener('click', () => openTradeExtras(collections, refreshCollections));
els.handBtn.addEventListener('click', () => { if (activeCollection) openSampleHand(activeCollection); });

// "Mark all as owned" / "Clear owned marks" (⋯ menu of a deck)
document.getElementById('own-all-btn').addEventListener('click', async () => {
  if (!activeCollection || kindOf(activeCollection) !== 'deck') return;
  const { owned, allOwned } = ownedAllMap(activeCollection.cards);
  try {
    activeCollection = await api.setDeckOwned(activeCollection.id, owned);
  } catch (err) {
    showToast(err.message || 'Could not change the marks', 3500);
    return;
  }
  renderCardList(els.detailSearch.value);
  syncActiveCollectionIntoList();
  showToast(allOwned ? 'Cleared the owned marks' : 'Marked every card as owned');
});

const changeQty = (card, delta) => setQty(card, card.quantity + delta);

// Taking the last copy out of a list says so, with Undo: the card goes back with its copies and its deck marks.
function offerUndoRemove(card, copies) {
  const listId = activeCollection.id;
  showActionToast(`Removed ${card.name}`, 'Undo', async () => {
    try {
      let list = await api.addCardsToCollection(listId, [restorePayload(card, copies)]);
      const back = findRestored(list.cards, card);
      const marks = restoreMarks(card);
      if (back && marks.board) list = await api.setCardBoard(listId, back.id, marks.board);
      if (back && marks.commander) list = await api.setCardCommander(listId, back.id, true);
      if (back && marks.owned) list = await api.setDeckOwned(listId, { [back.id]: marks.owned });
      if (activeCollection && activeCollection.id === listId) {
        activeCollection = list;
        renderCardList(els.detailSearch.value);
        syncActiveCollectionIntoList();
      }
    } catch (err) {
      showToast(err.message || 'Could not put it back', 3500);
    }
  });
}

async function setQty(card, newQty) {
  const before = card.quantity;
  try {
    activeCollection = await api.updateCardQuantity(activeCollection.id, card.id, Math.max(0, newQty));
  } catch (err) {
    showToast(err.message || 'Could not change the quantity', 3500);  // e.g. the limit on copies of one card
    return;
  }
  renderCardList(els.detailSearch.value);
  syncActiveCollectionIntoList();
  if (before > 0 && newQty <= 0) offerUndoRemove(card, before);
}

// under a list's name in the header: a deck counts copies, the other lists count cards
function headerCount(list) {
  const count = kindOf(list) === 'deck' ? copiesOf(list.cards) : list.cards.length;
  return `${count} card${count === 1 ? '' : 's'}`;
}

function syncActiveCollectionIntoList() {
  const idx = collections.findIndex((c) => c.id === activeCollection.id);
  if (idx !== -1) collections[idx] = activeCollection;
  if (onNavigate) onNavigate({ inDetail: true, title: activeCollection.name, subtitle: headerCount(activeCollection), kind: kindOf(activeCollection), id: activeCollection.id });
}

// ---- a private note on a list (listNotes.js) -----------------------------------------------------------
function showListNote() {
  const note = activeCollection ? loadNotes()[activeCollection.id] || '' : '';
  const el = document.getElementById('list-note');
  el.textContent = note;
  el.classList.toggle('hidden', !note);
  document.getElementById('note-btn-label').textContent = note ? 'Edit the note' : 'Add a note';
}
document.getElementById('note-btn').addEventListener('click', () => {
  if (!activeCollection) return;
  const listId = activeCollection.id;
  const sheet = openSheet({ title: 'Note' });
  sheet.body.innerHTML = `
    <p class="setting-hint">Only you see this, on this device.</p>
    <textarea class="field-input list-note-input" id="list-note-input" rows="5" maxlength="${MAX_NOTE}" aria-label="Note"></textarea>
    <div class="sheet-actions sheet-actions--stack"><button class="btn btn-primary" type="button" id="list-note-save">Save</button></div>`;
  const input = sheet.body.querySelector('#list-note-input');
  input.value = loadNotes()[listId] || '';
  input.focus();
  sheet.body.querySelector('#list-note-save').addEventListener('click', () => {
    saveNotes(withNote(loadNotes(), listId, input.value));
    sheet.close();
    showListNote();
  });
});
// ---- back to the top of a long list ----------------------------------------------------------------
{
  const toTop = document.getElementById('list-to-top');
  const scroller = document.getElementById('view-root');
  const show = () => toTop.classList.toggle('hidden', !(scroller.scrollTop > 700 && els.detailSubview.offsetParent !== null));
  scroller.addEventListener('scroll', show, { passive: true });
  window.addEventListener('binder:tab', show);
  new MutationObserver(show).observe(els.detailSubview, { attributes: true, attributeFilter: ['class'] });   // a list opened or closed
  toTop.addEventListener('click', () => scroller.scrollTo({ top: 0, behavior: 'smooth' }));
}
// ---- select several cards (selection.js): remove them together ----
let selecting = false;
let chosen = new Set();
let removeArmed = false;
const bar = document.getElementById('select-bar');
const removeBtn = document.getElementById('select-remove');

function updateSelectBar() {
  bar.classList.toggle('hidden', !selecting);
  document.getElementById('select-count').textContent = `${chosen.size} selected`;
  removeBtn.disabled = chosen.size === 0;
  document.getElementById('select-move').disabled = chosen.size === 0;
  removeBtn.textContent = removeArmed ? `Tap again to remove ${chosen.size}` : 'Remove';
  if (!chosen.size) removeArmed = false;
}
function setSelecting(on) {
  selecting = on;
  chosen = new Set();
  removeArmed = false;
  updateSelectBar();
  if (activeCollection) renderCardList(els.detailSearch.value);
}
document.getElementById('select-cards-btn').addEventListener('click', () => setSelecting(true));
document.getElementById('select-done').addEventListener('click', () => setSelecting(false));
document.getElementById('select-all').addEventListener('click', () => {
  const shown = filterCards(activeCollection.cards, els.detailSearch.value.trim().toLowerCase(), cardFilter, localUnitPrice, DEFAULT_CONDITION).map((c) => c.id);
  chosen = toggleAll(chosen, shown);
  renderCardList(els.detailSearch.value);
  updateSelectBar();
});
removeBtn.addEventListener('click', async () => {
  if (!chosen.size) return;
  if (!removeArmed) { removeArmed = true; updateSelectBar(); return; }
  const ids = [...keepPresent(chosen, activeCollection.cards.map((c) => c.id))];
  try {
    for (const id of ids) activeCollection = await api.updateCardQuantity(activeCollection.id, id, 0);
  } catch (err) {
    showToast(err.message || 'Could not remove the cards', 3500);
  }
  showToast(`Removed ${ids.length} card${ids.length === 1 ? '' : 's'}`);
  setSelecting(false);
  syncActiveCollectionIntoList();
});

// move the chosen cards (all their copies) to another list
document.getElementById('select-move').addEventListener('click', () => {
  if (!chosen.size || !activeCollection) return;
  const others = collections.filter((c) => c.id !== activeCollection.id);
  if (others.length === 0) { showToast('Make another list to move them to first'); return; }
  const sheet = openSheet({ title: `Move ${chosen.size} card${chosen.size === 1 ? '' : 's'}` });
  sheet.body.innerHTML = `
    <label class="field-label" for="select-move-target">Move to</label>
    <select class="field-input" id="select-move-target">${KINDS.map((kind) => {
      const lists = listsOfKind(others, kind);
      return lists.length ? `<optgroup label="${escapeHtml(kindWords(kind).tab)}">${lists.map((l) => `<option value="${escapeHtml(l.id)}">${escapeHtml(l.name)}</option>`).join('')}</optgroup>` : '';
    }).join('')}</select>
    <p class="field-hint field-hint--error hidden" id="select-move-error"></p>
    <div class="sheet-actions sheet-actions--stack"><button class="btn btn-primary" type="button" id="select-move-go">Move</button></div>`;
  sheet.body.querySelector('#select-move-go').addEventListener('click', async () => {
    const toId = sheet.body.querySelector('#select-move-target').value;
    const fromId = activeCollection.id;
    const ids = [...keepPresent(chosen, activeCollection.cards.map((c) => c.id))];
    let moved = 0;
    let lastError = '';
    for (const id of ids) {
      const card = activeCollection.cards.find((c) => c.id === id);
      if (!card) continue;
      try {
        const result = await api.moveCard(fromId, id, toId, card.quantity);
        activeCollection = result.source;
        const at = collections.findIndex((c) => c.id === result.target.id);
        if (at !== -1) collections[at] = result.target;
        moved += 1;
      } catch (err) { lastError = err.message || 'Could not move them'; break; }   // e.g. the other list is full
    }
    sheet.close();
    const target = collections.find((c) => c.id === toId);
    showToast(lastError ? `Moved ${moved} of ${ids.length}: ${lastError}` : `Moved ${moved} card${moved === 1 ? '' : 's'} to "${target ? target.name : 'the list'}"`, 3500);
    setSelecting(false);
    syncActiveCollectionIntoList();
  });
});

// ---- filter and sort (cardFilter.js) -------------------------------------------------------------
let cardFilter = emptyFilter();
let detailSearchDebounce = null;

function resetFilters() {
  cardFilter = emptyFilter();
  els.filterMin.value = '';
  els.filterMax.value = '';
  els.filterPanel.classList.add('hidden');
  els.filterToggle.setAttribute('aria-expanded', 'false');
}

function fillSelect(select, firstLabel, options, current, label = (v) => v) {
  const values = current && !options.includes(current) ? [...options, current] : options;  // keep a pick that no card has now
  select.innerHTML = '';
  const add = (value, text) => {
    const opt = document.createElement('option');
    opt.value = value;
    opt.textContent = text;
    select.appendChild(opt);
  };
  if (firstLabel !== null) add('', firstLabel);
  values.forEach((v) => add(v, label(v)));
  select.value = current;
}

// Redraws the drop-downs from the cards now in the list, and the count on the filter button.
function updateFilterControls() {
  if (!activeCollection) return;
  const facets = facetValues(activeCollection.cards, DEFAULT_CONDITION, CONDITIONS);
  fillSelect(els.filterSort, null, SORTS.map((s) => s.value), cardFilter.sort, (v) => SORTS.find((s) => s.value === v).label);
  fillSelect(els.filterGame, 'All games', facets.games, cardFilter.game, (g) => GAME_LABELS[g] || g);
  fillSelect(els.filterSet, 'All sets', facets.sets, cardFilter.set);
  fillSelect(els.filterRarity, 'All rarities', facets.rarities, cardFilter.rarity);
  fillSelect(els.filterCondition, 'All conditions', facets.conditions, cardFilter.condition);
  fillSelect(els.filterLanguage, 'All languages', facets.languages, cardFilter.language);
  els.filterLanguageField.classList.toggle('hidden', facets.languages.length === 0 && !cardFilter.language);   // only when some card has a language
  els.filterPriceLabel.textContent = `Price each (${priceCurrency()})`;
  els.filterOwnedField.classList.toggle('hidden', kindOf(activeCollection) !== 'deck');
  els.filterOwned.value = cardFilter.ownership || '';
  // only worth showing when the list has foils (or the filter is on, so it can be turned off)
  els.filterFinishField.classList.toggle('hidden', !cardFilter.finish && !activeCollection.cards.some((c) => c.foil === true));
  els.filterFinish.value = cardFilter.finish || '';
  const count = activeFilterCount(cardFilter);
  els.filterBadge.textContent = String(count);
  els.filterBadge.classList.toggle('hidden', count === 0);
  els.filterClear.disabled = !isCustomView(cardFilter) && els.filterMin.value === '' && els.filterMax.value === '';
}

// keeps this list's card order for next time (only the order: filters start fresh each time a list opens)
function rememberSort() {
  if (!activeCollection) return;
  const allowed = SORTS.map((x) => x.value);
  saveListSorts(withListSort(loadListSorts(allowed), activeCollection.id, cardFilter.sort));
}

function readFilterControls() {
  cardFilter = {
    sort: els.filterSort.value,
    game: els.filterGame.value,
    set: els.filterSet.value,
    rarity: els.filterRarity.value,
    condition: els.filterCondition.value,
    ownership: els.filterOwned.value,
    language: els.filterLanguage.value,
    finish: els.filterFinish.value,
    minPrice: els.filterMin.value,
    maxPrice: els.filterMax.value,
  };
  rememberSort();
  renderCardList(els.detailSearch.value);
}

els.filterToggle.addEventListener('click', () => {
  const opening = els.filterPanel.classList.contains('hidden');
  els.filterPanel.classList.toggle('hidden', !opening);
  els.filterToggle.setAttribute('aria-expanded', String(opening));
});
[els.filterSort, els.filterGame, els.filterSet, els.filterRarity, els.filterCondition, els.filterLanguage, els.filterOwned, els.filterFinish].forEach((el) => el.addEventListener('change', readFilterControls));
[els.filterMin, els.filterMax].forEach((el) => el.addEventListener('input', () => {
  clearTimeout(detailSearchDebounce);
  detailSearchDebounce = setTimeout(readFilterControls, 200);
}));
document.getElementById('group-set-toggle').addEventListener('change', (e) => {
  groupBySetOn = e.target.checked;
  try { localStorage.setItem(GROUP_SET_KEY, groupBySetOn ? '1' : '0'); } catch (err) { /* not remembered */ }
  renderCardList(els.detailSearch.value);
});
els.filterClear.addEventListener('click', () => {
  els.filterMin.value = '';
  els.filterMax.value = '';
  cardFilter = emptyFilter();
  rememberSort();
  renderCardList(els.detailSearch.value);
});

// debounce collection-detail search too: it's local filtering so it's
// cheap, but on a big binder re-rendering hundreds of rows on every
// keystroke is still wasted work while the person is still typing.
els.detailSearch.addEventListener('input', () => {
  clearTimeout(detailSearchDebounce);
  const value = els.detailSearch.value;
  detailSearchDebounce = setTimeout(() => renderCardList(value), 120);
});

// Tapping the picture in a card's sheet shows it large; a tap or Escape puts it away.
els.cardDetailImage.addEventListener('click', (e) => {
  const img = e.target.closest('img');
  if (!img) return;
  const zoom = document.createElement('div');
  zoom.className = 'image-zoom';
  zoom.setAttribute('role', 'dialog');
  zoom.setAttribute('aria-label', 'Card picture');
  zoom.innerHTML = '<img alt="">';
  zoom.querySelector('img').src = img.src;
  zoom.querySelector('img').alt = img.alt;
  const close = () => { document.removeEventListener('keydown', onKey, true); zoom.remove(); };
  const onKey = (ev) => { if (ev.key === 'Escape') { ev.stopPropagation(); ev.preventDefault(); close(); } };
  document.addEventListener('keydown', onKey, true);   // (before the sheet's own Escape)
  zoom.addEventListener('click', close);
  document.body.appendChild(zoom);
});
// "Show only <set>" in a card's sheet: filters the list to that set and closes the sheet
els.setBtn.addEventListener('click', () => {
  if (!detailCard || !detailCard.set) return;
  cardFilter = { ...cardFilter, set: detailCard.set };
  closeCardDetail();
  renderCardList(els.detailSearch.value);
});

// -----------------------------------------------------------------
// card detail lightbox — bigger image + condition + quantity editing
// -----------------------------------------------------------------
// The sheet shows the front of a card; a double-faced card also gets a "Flip card" button for its back.
let detailBackImage = '';
let detailShowingBack = false;
// the saved picture shows at once; the large one replaces it when it has loaded (offline, or none: the saved one stays)
function sharpen(img, src) {
  const big = bigImage(src);
  if (!img || !big || big === src) return;
  const loader = new Image();
  loader.onload = () => { img.src = big; };   // (an img that has since been replaced is off the page: harmless)
  loader.src = big;
}

function showDetailFace() {
  const src = faceImage(detailCard, detailBackImage, detailShowingBack);
  els.cardDetailImage.innerHTML = src
    ? `<img src="${escapeHtml(src)}" alt="${escapeHtml(detailCard.name)}">`
    : `<div class="card-detail-placeholder">${cardIcon()}</div>`;
  sharpen(els.cardDetailImage.querySelector('img'), src);
  els.cardDetailFlip.textContent = flipLabel(detailShowingBack);
}
els.cardDetailFlip.addEventListener('click', () => {
  if (!detailCard || !detailBackImage) return;
  detailShowingBack = !detailShowingBack;
  showDetailFace();
});

function openCardDetail(card) {
  detailCard = card;
  detailBackImage = '';
  detailShowingBack = false;
  takeAlert(card);
  els.cardDetailFlip.classList.add('hidden');
  showDetailFace();
  backImageFor(card, (uid) => api.cardBack(uid)).then((back) => {
    if (detailCard !== card || !back) return;   // moved on to another card meanwhile, or a single-faced one
    detailBackImage = back;
    els.cardDetailFlip.classList.remove('hidden');
  });
  els.cardDetailName.textContent = card.name;
  const metaParts = [GAME_LABELS[card.game] || card.game, card.set, card.rarity].filter(Boolean);
  els.cardDetailMeta.textContent = metaParts.join(' · ');
  els.setBtn.classList.toggle('hidden', !card.set);
  els.setBtn.textContent = card.set ? `Show only ${card.set}` : 'Show only this set';
  updateCardDetailPrice();
  // "Also in: Burn × 4, Wishlist × 1": the other lists holding this card
  const also = document.getElementById('card-detail-also');
  const alsoText = alsoInText(alsoIn(card, collections, activeCollection ? activeCollection.id : ''));
  also.textContent = alsoText;
  also.classList.toggle('hidden', !alsoText);
  // "See it on Scryfall" and the like: the website only (the apps' system browser opens the shop's own pages only)
  const siteBtn = document.getElementById('card-detail-site');
  const link = IS_WEB ? cardLink(card) : null;
  siteBtn.classList.toggle('hidden', !link);
  if (link) { siteBtn.textContent = `See it on ${link.site}`; siteBtn.dataset.url = link.url; }
  setSegmentedValue(els.cardDetailCondition, card.condition || DEFAULT_CONDITION);
  els.cardDetailQty.textContent = card.quantity;
  showCardDetailOwned(card);
  showCardDetailCommander(card);
  showCardDetailBoard(card);
  els.cardDetailModal.classList.remove('hidden');
  updateDetailNav();
}
// previous / next card of the list as it is shown (after the search and filters)
function detailNeighbors() {
  if (!activeCollection || !detailCard) return { prev: null, next: null };
  const shown = filterCards(activeCollection.cards, els.detailSearch.value.trim().toLowerCase(), cardFilter, localUnitPrice, DEFAULT_CONDITION);
  return neighbors(shown, detailCard);
}
function updateDetailNav() {
  const n = detailNeighbors();
  document.getElementById('card-detail-prev').disabled = !n.prev;
  document.getElementById('card-detail-next').disabled = !n.next;
}
function stepDetail(delta) {
  const n = detailNeighbors();
  const card = delta < 0 ? n.prev : n.next;
  if (card) openCardDetail(card);
}
document.getElementById('card-detail-prev').addEventListener('click', () => stepDetail(-1));
document.getElementById('card-detail-next').addEventListener('click', () => stepDetail(1));
document.addEventListener('keydown', (e) => {
  if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || els.cardDetailModal.classList.contains('hidden')) return;
  if (e.target && e.target.tagName && ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) return;
  if (e.key === 'ArrowLeft') { e.preventDefault(); stepDetail(-1); }
  else if (e.key === 'ArrowRight') { e.preventDefault(); stepDetail(1); }
});
document.getElementById('card-detail-site').addEventListener('click', (e) => openLink(e.currentTarget.dataset.url));
document.getElementById('card-detail-copy').addEventListener('click', async () => {
  if (!detailCard) return;
  try {
    await navigator.clipboard.writeText(detailCard.name);
    showToast(`Copied "${detailCard.name}"`);
  } catch (e) {
    showToast('Could not copy: press and hold the name instead', 3500);
  }
});
function closeCardDetail() {
  detailCard = null;
  els.cardDetailModal.classList.add('hidden');
}
// the "copies you have" stepper of a deck card's detail sheet
function showCardDetailOwned(card) {
  const isDeckCard = !!activeCollection && kindOf(activeCollection) === 'deck';
  els.cardDetailOwnedBlock.classList.toggle('hidden', !isDeckCard);
  if (isDeckCard) els.cardDetailOwned.textContent = `${ownedOf(card)} of ${card.quantity}`;
}
// "Make commander" / "Remove as commander" on a deck card of a Commander or Brawl deck
function showCardDetailCommander(card) {
  const show = !!activeCollection && kindOf(activeCollection) === 'deck' && hasCommanderSlot(deckFormatOf(activeCollection));
  els.commanderBtn.classList.toggle('hidden', !show);
  if (show) els.commanderBtn.textContent = card.commander === true ? 'Remove as commander' : 'Make commander';
}
// "Move to sideboard" / "Move to maybeboard" (or back to the main deck) on a deck card
function showCardDetailBoard(card) {
  const show = !!activeCollection && kindOf(activeCollection) === 'deck';
  els.sideBtn.classList.toggle('hidden', !show);
  els.maybeBtn.classList.toggle('hidden', !show);
  if (!show) return;
  els.sideBtn.textContent = card.board === 'side' ? 'Move to main deck' : 'Move to sideboard';
  els.maybeBtn.textContent = card.board === 'maybe' ? 'Move to main deck' : 'Move to maybeboard';
}
async function moveToBoard(target) {
  if (!detailCard || !activeCollection) return;
  const board = detailCard.board === target ? 'main' : target;
  try {
    activeCollection = await api.setCardBoard(activeCollection.id, detailCard.id, board);
  } catch (err) {
    showToast(err.message || 'Could not move that', 3500);
    return;
  }
  detailCard = activeCollection.cards.find((c) => c.id === detailCard.id) || detailCard;
  renderCardList(els.detailSearch.value);
  updateLegality();
  syncActiveCollectionIntoList();
  showCardDetailBoard(detailCard);
  showCardDetailCommander(detailCard);
  showToast(board === 'main' ? 'Moved to the main deck' : `Moved to the ${board === 'side' ? 'sideboard' : 'maybeboard'}`);
}
els.sideBtn.addEventListener('click', () => moveToBoard('side'));
els.maybeBtn.addEventListener('click', () => moveToBoard('maybe'));
els.commanderBtn.addEventListener('click', async () => {
  if (!detailCard || !activeCollection) return;
  if (await setCommander(detailCard, detailCard.commander !== true)) {
    detailCard = activeCollection.cards.find((c) => c.id === detailCard.id) || detailCard;
    showCardDetailCommander(detailCard);
  }
});
els.cardDetailOwnedStepper.querySelectorAll('[data-action]').forEach((btn) => {
  btn.addEventListener('click', async () => {
    if (!detailCard || !activeCollection) return;
    const delta = btn.dataset.action === 'owned-inc' ? 1 : -1;
    const wanted = Math.min(detailCard.quantity, Math.max(0, ownedOf(detailCard) + delta));
    if (wanted === ownedOf(detailCard)) return;
    if (await setOwned(detailCard, wanted)) {
      detailCard = activeCollection.cards.find((c) => c.id === detailCard.id) || detailCard;
      showCardDetailOwned(detailCard);
    }
  });
});
// ---- move copies of a card to another list ----
let moveCard = null;      // the card being moved
let moveCount = 1;        // how many copies
let lastMoveTarget = '';  // the list picked last time, offered again

function openMoveModal(card) {
  const others = collections.filter((c) => c.id !== activeCollection.id);
  if (others.length === 0) {
    showToast('Make another list to move it to first');
    return;
  }
  moveCard = card;
  moveCount = card.quantity;  // all of them, unless changed
  els.moveTitle.textContent = `Move ${card.name}`;
  els.moveTarget.innerHTML = '';
  for (const kind of KINDS) {
    const lists = listsOfKind(others, kind);
    if (lists.length === 0) continue;
    const group = document.createElement('optgroup');
    group.label = kindWords(kind).tab;
    for (const list of lists) {
      const opt = document.createElement('option');
      opt.value = list.id;
      opt.textContent = list.name;
      group.appendChild(opt);
    }
    els.moveTarget.appendChild(group);
  }
  if (others.some((c) => c.id === lastMoveTarget)) els.moveTarget.value = lastMoveTarget;
  els.moveError.classList.add('hidden');
  els.moveGo.disabled = false;
  showMoveCount();
  els.moveModal.classList.remove('hidden');
}
function closeMoveModal() {
  els.moveModal.classList.add('hidden');
  moveCard = null;
}
function showMoveCount() {
  els.moveCopies.textContent = moveCard && moveCard.quantity > 1 ? `${moveCount} of ${moveCard.quantity}` : '1';
}
els.moveBtn.addEventListener('click', () => { if (detailCard && activeCollection) openMoveModal(detailCard); });
els.moveCancel.addEventListener('click', closeMoveModal);
els.moveModal.addEventListener('click', (e) => { if (e.target === els.moveModal) closeMoveModal(); });
els.moveStepper.querySelectorAll('[data-action]').forEach((btn) => {
  btn.addEventListener('click', () => {
    if (!moveCard) return;
    moveCount = Math.min(moveCard.quantity, Math.max(1, moveCount + (btn.dataset.action === 'move-inc' ? 1 : -1)));
    showMoveCount();
  });
});
els.moveGo.addEventListener('click', async () => {
  if (!moveCard || !activeCollection) return;
  const card = moveCard;
  const toId = els.moveTarget.value;
  const copies = Math.min(moveCount, card.quantity);
  els.moveGo.disabled = true;
  els.moveError.classList.add('hidden');
  try {
    const result = await api.moveCard(activeCollection.id, card.id, toId, copies);
    lastMoveTarget = toId;
    activeCollection = result.source;
    const at = collections.findIndex((c) => c.id === result.target.id);
    if (at !== -1) collections[at] = result.target;
    renderCardList(els.detailSearch.value);
    syncActiveCollectionIntoList();
    closeMoveModal();
    closeCardDetail();
    showToast(`Moved ${copies > 1 ? `${copies} × ` : ''}${card.name} to "${result.target.name}"`, 3000);
  } catch (err) {
    // e.g. the other list is full
    els.moveError.textContent = err.message || 'Could not move it';
    els.moveError.classList.remove('hidden');
    els.moveGo.disabled = false;
  }
});

// ---- share a list with a link ----
const shareDeps = {
  session: getSession,
  request: accountRequest,
  sync: syncNow,
  wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
};
let sharing = null;  // the list the share sheet is about

function showShareLink(share) {
  els.shareLink.value = share ? share.url : '';
  els.shareLinkBlock.classList.toggle('hidden', !share);
  els.shareMake.classList.toggle('hidden', !!share);
}
function shareFailed(err) {
  els.shareError.textContent = err.message || 'Something went wrong';
  els.shareError.classList.remove('hidden');
}
function shareBusy(busy) {
  for (const b of [els.shareMake, els.shareRenew, els.shareStop, els.shareCopy, els.shareSend, els.sharePublicToggle, els.sharePublicCopy]) b.disabled = busy;
}

// The wishlist and the tradelist can also be put on a public page, /<username>/wishlist or /<username>/tradelist.
let publicPage = null;  // the public page this list has ({ kind, url }) while the sheet is open, else null
function publicAddress(list) {
  const session = getSession();
  return `${AUTH_URL}/${session ? session.username : 'you'}/${kindOf(list)}`;
}
function showPublic(page) {
  publicPage = page;
  els.sharePublicBlock.classList.remove('hidden');
  els.sharePublicLink.classList.toggle('hidden', !page);
  els.sharePublicCopy.classList.toggle('hidden', !page);
  els.sharePublicLink.value = page ? page.url : '';
  els.sharePublicToggle.setAttribute('aria-checked', String(!!page));
  // off: the address it would have; on: the address it has, in the box to copy from
  els.sharePublicAddress.classList.toggle('hidden', !!page);
  els.sharePublicAddress.textContent = publicAddress(sharing).replace(/^https?:\/\//, '');
}
async function changePublic() {
  if (!sharing) return;
  const list = sharing;
  els.shareError.classList.add('hidden');
  shareBusy(true);
  try {
    if (publicPage) {
      await unpublishList(kindOf(list), shareDeps);
      if (sharing === list) showPublic(null);
      showToast('No longer public');
    } else {
      const page = await publishList(list.id, shareDeps);
      if (sharing === list) showPublic(page);
    }
  } catch (err) {
    if (sharing === list) shareFailed(err);
  } finally {
    shareBusy(false);
  }
}
async function copyText(text, input) {
  try {
    await navigator.clipboard.writeText(text);
    showToast('Copied');
    return;
  } catch (e) { /* not allowed here: select it so it can be copied by hand */ }
  input.focus();
  input.select();
  let done = false;
  try { done = document.execCommand('copy'); } catch (e) { /* ignore */ }
  showToast(done ? 'Copied' : 'Press and hold the address to copy it');
}
async function openShare() {
  if (!activeCollection) return;
  if (!getSession()) {
    openSignIn();
    return;
  }
  sharing = activeCollection;
  const words = kindWords(kindOf(sharing));
  els.shareTitle.textContent = `Share this ${words.singular}`;
  els.shareError.classList.add('hidden');
  showShareLink(null);
  publicPage = null;
  els.sharePublicBlock.classList.add('hidden');
  els.shareMake.disabled = true;
  els.shareModal.classList.remove('hidden');
  const list = sharing;
  const canBePublic = isSingleList(kindOf(list));
  try {
    const share = await findShare(list.id, shareDeps);
    if (sharing === list) showShareLink(share);
    if (canBePublic) {
      const page = await findPublic(kindOf(list), shareDeps);
      if (sharing === list) showPublic(page && page.id === list.id ? page : null);
    }
  } catch (err) {
    if (sharing === list) shareFailed(err);
  } finally {
    shareBusy(false);
  }
}
function closeShare() {
  els.shareModal.classList.add('hidden');
  sharing = null;
}
async function changeShare(action) {
  if (!sharing) return;
  const list = sharing;
  els.shareError.classList.add('hidden');
  shareBusy(true);
  try {
    if (action === 'stop') {
      await stopShare(list.id, shareDeps);
      if (sharing === list) showShareLink(null);
      showToast('Link turned off');
    } else {
      const share = await createShare(list.id, shareDeps, { renew: action === 'renew' });
      if (sharing === list) showShareLink(share);
      if (action === 'renew') showToast('New link made — the old one no longer works');
    }
  } catch (err) {
    if (sharing === list) shareFailed(err);
  } finally {
    shareBusy(false);
  }
}
async function copyShareLink() {
  const url = els.shareLink.value;
  try {
    await navigator.clipboard.writeText(url);
    showToast('Link copied');
    return;
  } catch (e) { /* not allowed here: select it so it can be copied by hand */ }
  els.shareLink.focus();
  els.shareLink.select();
  let done = false;
  try { done = document.execCommand('copy'); } catch (e) { /* ignore */ }
  showToast(done ? 'Link copied' : 'Press and hold the link to copy it');
}
els.shareBtn.addEventListener('click', openShare);
// "Random card": opens the sheet of a card picked by chance from the open list
document.getElementById('random-card-btn').addEventListener('click', () => {
  const cards = activeCollection ? activeCollection.cards : [];
  if (!cards.length) { showToast('Nothing in this list yet'); return; }
  openCardDetail(cards[Math.floor(Math.random() * cards.length)]);
});
document.getElementById('find-trades-btn').addEventListener('click', () => {
  const cardsOf = (kind) => listsOfKind(collections, kind).flatMap((list) => list.cards);
  openTradeMatch({ wishlist: cardsOf('wishlist'), tradelist: cardsOf('tradelist') });
});
document.getElementById('top-cards-btn').addEventListener('click', () => { if (activeCollection) openTopCards(activeCollection); });

// the "more" menu (import, export, share, delete): opens under its button, closes on a pick, a tap elsewhere, or Escape
const moreBtn = document.getElementById('more-btn');
const moreMenu = document.getElementById('more-menu');
function setMoreMenu(open) {
  moreMenu.classList.toggle('hidden', !open);
  moreBtn.setAttribute('aria-expanded', String(open));
}
moreBtn.addEventListener('click', (e) => { e.stopPropagation(); setMoreMenu(moreMenu.classList.contains('hidden')); });
moreMenu.addEventListener('click', () => setMoreMenu(false));
document.addEventListener('click', (e) => { if (!e.target.closest('.more-wrap')) setMoreMenu(false); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !moreMenu.classList.contains('hidden')) { e.preventDefault(); setMoreMenu(false); moreBtn.focus(); } });
els.shareClose.addEventListener('click', closeShare);
els.shareModal.addEventListener('click', (e) => { if (e.target === els.shareModal) closeShare(); });
els.shareMake.addEventListener('click', () => changeShare('make'));
els.shareRenew.addEventListener('click', () => changeShare('renew'));
els.shareStop.addEventListener('click', () => changeShare('stop'));
els.shareCopy.addEventListener('click', copyShareLink);
// the system's own share menu, where there is one
if (navigator.share) els.shareSend.classList.remove('hidden');
els.shareSend.addEventListener('click', async () => {
  try { await navigator.share({ url: els.shareLink.value }); } catch (e) { if (e.name !== 'AbortError') copyShareLink(); }
});
// Enter on a search box puts the keyboard away so the results can be seen
for (const input of [els.searchInput, els.detailSearch]) {
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') input.blur(); });
}
els.shareLink.addEventListener('focus', () => els.shareLink.select());
els.sharePublicToggle.addEventListener('click', changePublic);
els.sharePublicCopy.addEventListener('click', () => copyText(els.sharePublicLink.value, els.sharePublicLink));
els.sharePublicLink.addEventListener('focus', () => els.sharePublicLink.select());

els.cardDetailClose.addEventListener('click', closeCardDetail);
els.cardDetailModal.addEventListener('click', (e) => { if (e.target === els.cardDetailModal) closeCardDetail(); });

function setSegmentedValue(group, value) {
  group.querySelectorAll('button').forEach((btn) => {
    btn.classList.toggle('is-selected', btn.dataset.value === value);
    btn.setAttribute('aria-selected', btn.dataset.value === value ? 'true' : 'false');
  });
}

// The wishlist and the tradelist are one list each, so "New" in their section opens that list rather than asking for a name.
// It is made quietly the first time (with the kind's own name as its id, so two devices that each make theirs before
// syncing end up with one list). When there are several from before the limit existed, the oldest opens.
let openingSingle = false;
async function openSingleList(kind) {
  if (openingSingle) return;
  openingSingle = true;
  try {
    let list = listsOfKind(collections, kind)[0];
    if (!list) {
      list = await api.createCollection(kindWords(kind).tab, kind, { id: kind });
      if (!collections.some((c) => c.id === list.id)) collections.push(list);
      renderCollectionGrid();
    }
    await openCollection(list.id);
  } catch (err) {
    showToast(err.message || `Could not open the ${kindWords(kind).singular}`, 3500);
  } finally {
    openingSingle = false;
  }
}

els.cardDetailCondition.querySelectorAll('button').forEach((btn) => {
  btn.addEventListener('click', async () => {
    if (!detailCard || !activeCollection) return;
    const condition = btn.dataset.value;
    setSegmentedValue(els.cardDetailCondition, condition);
    activeCollection = await api.updateCardCondition(activeCollection.id, detailCard.id, condition);
    detailCard = activeCollection.cards.find((c) => c.id === detailCard.id) || null;
    renderCardList(els.detailSearch.value);
    syncActiveCollectionIntoList();
  });
});

// the detail sheet's quantity: the - and + buttons, and a double-click on the number to type one
let setDetailQty = null;
els.cardDetailModal.querySelectorAll('.card-qty [data-action="inc"], .card-qty [data-action="dec"]').forEach((btn) => {
  btn.addEventListener('click', () => setDetailQty(Math.max(0, (detailCard ? detailCard.quantity : 0) + (btn.dataset.action === 'inc' ? 1 : -1))));
});
setDetailQty = async (newQty) => {
    if (!detailCard || !activeCollection) return;
    const was = detailCard;
    const copies = detailCard.quantity;
    try {
      activeCollection = await api.updateCardQuantity(activeCollection.id, detailCard.id, newQty);
    } catch (err) {
      showToast(err.message || 'Could not change the quantity', 3500);
      return;
    }
    renderCardList(els.detailSearch.value);
    syncActiveCollectionIntoList();
    if (newQty <= 0) {
      closeCardDetail();
      if (copies > 0) offerUndoRemove(was, copies);
      return;
    }
    detailCard = activeCollection.cards.find((c) => c.id === detailCard.id) || null;
    if (detailCard) {
      els.cardDetailQty.textContent = detailCard.quantity;
      showCardDetailOwned(detailCard);
      updateCardDetailPrice();
    }
};
makeQuantityEditable(els.cardDetailQty, { getValue: () => (detailCard ? detailCard.quantity : 0), onCommit: (n) => setDetailQty(n) });

// -----------------------------------------------------------------
// "+" action sheet: search or scan
// -----------------------------------------------------------------
els.fab.addEventListener('click', () => {
  // the website can only search (no camera features), so there is nothing to choose between
  if (IS_WEB) openSearchModal();
  else els.choiceModal.classList.remove('hidden');
});
// an empty list offers its way in: Scan and Search for a binder (the website only searches), Add cards for the others
function showEmptyActions(kind) {
  const binder = kind === 'collection';
  els.detailEmpty.classList.toggle('is-binder', binder);
  document.getElementById('empty-scan-btn').classList.toggle('hidden', !binder);
  document.getElementById('empty-search-btn').classList.toggle('hidden', !binder);
  document.getElementById('empty-add-btn').classList.toggle('hidden', binder);
  document.getElementById('empty-extras-btn').classList.toggle('hidden', kind !== 'tradelist');
}
document.getElementById('empty-scan-btn').addEventListener('click', () => openScanModal());
document.getElementById('empty-search-btn').addEventListener('click', () => openSearchModal());
document.getElementById('empty-add-btn').addEventListener('click', () => els.fab.click());
document.getElementById('empty-extras-btn').addEventListener('click', () => openTradeExtras(collections, reloadCollections));

// a one-time callout on the tick button, when a deck seen empty gets its first card
const TICK_TIP_KEY = 'binder_tick_tip_seen';
let emptyDeck = '';   // the deck last drawn with no cards
let tipDeck = '';     // the deck the callout is showing on
const tickTip = document.getElementById('own-check-tip');
function updateTickTip(isDeck, total) {
  const id = activeCollection.id;
  if (isDeck && total === 0) emptyDeck = id;
  else if (isDeck && emptyDeck === id) {
    let seen = false;
    try { seen = localStorage.getItem(TICK_TIP_KEY) === '1'; localStorage.setItem(TICK_TIP_KEY, '1'); } catch (e) { /* shown again another time */ }
    if (!seen) tipDeck = id;
    emptyDeck = '';
  }
  tickTip.classList.toggle('hidden', !(isDeck && total > 0 && tipDeck === id));
}
const dismissTickTip = () => { tipDeck = ''; tickTip.classList.add('hidden'); };
tickTip.addEventListener('click', dismissTickTip);
els.ownCheckBtn.addEventListener('click', dismissTickTip);

els.choiceCancelBtn.addEventListener('click', () => els.choiceModal.classList.add('hidden'));
els.choiceModal.addEventListener('click', (e) => { if (e.target === els.choiceModal) els.choiceModal.classList.add('hidden'); });

els.choiceSearchBtn.addEventListener('click', () => {
  els.choiceModal.classList.add('hidden');
  openSearchModal();
});
els.choiceScanBtn.addEventListener('click', () => {
  els.choiceModal.classList.add('hidden');
  openScanModal();
});

// -----------------------------------------------------------------
// search modal — pick a game, then search that game's database
// -----------------------------------------------------------------
let searchDebounce = null;
let searchRequestToken = 0; // guards against a slow, stale request overwriting a newer one

setGamePicker(els.searchGamePicker, selectedSearchGame);
wireGamePicker(els.searchGamePicker, (value) => {
  selectedSearchGame = value;
  setLastGame('search', value);
  runSearch(els.searchInput.value.trim());
});

function openSearchModal() {
  els.searchInput.value = '';
  clearTimeout(searchDebounce);
  clearSearchResults('');
  els.searchModal.classList.remove('hidden');
  setTimeout(() => els.searchInput.focus(), 50);
}
function closeSearchModal() {
  els.searchModal.classList.add('hidden');
}
els.searchBack.addEventListener('click', closeSearchModal);

els.searchInput.addEventListener('input', () => {
  clearTimeout(searchDebounce);
  const query = els.searchInput.value.trim();
  clearSearchResults(query);  // the old results don't belong to what is typed now
  // 200ms debounce keeps us from firing a request per keystroke while
  // someone is still typing a card name.
  searchDebounce = setTimeout(() => runSearch(query), 200);
});

// Results come a page at a time: the first page when the search changes, and the next one whenever the end of the list
// scrolls into view (an invisible marker at the bottom of the list is watched for that).
const SEARCH_PAGE = 40;
let searchQuery = '';
let searchLoaded = 0;       // results fetched so far for the current search
let searchExhausted = false; // the last page came back short: nothing more to fetch
let searchLoadingMore = false;
let searchSentinel = null;
let searchObserver = null;

// What stands in for results: "Search for a card", placeholder rows, "No cards found", or a failure with Retry.
function showSearchState(state) {
  if (state === 'loading') {
    els.searchResults.innerHTML = `<span class="sr-only" role="status">Searching</span>${'<div class="search-placeholder skeleton" aria-hidden="true"></div>'.repeat(4)}`;
  }
  const offline = state === 'failed' && navigator.onLine === false;
  const [title, hint] = state === 'none' ? ['No cards found', 'Check the spelling or the game.']
    : state === 'failed' ? [offline ? "You're offline" : 'Search failed', '']
      : ['Search for a card', 'Pick a game above, then search by name.'];
  els.searchEmptyTitle.textContent = title;
  els.searchEmptyHint.textContent = hint;
  els.searchEmptyHint.classList.toggle('hidden', !hint);
  els.searchRetry.classList.toggle('hidden', state !== 'failed');
  els.searchEmpty.classList.toggle('hidden', state === 'loading' || state === 'results');
}

// Drops the current results (and any request still on its way for them) ahead of a search for `query`.
function clearSearchResults(query) {
  searchRequestToken += 1;
  searchQuery = query;
  searchLoaded = 0;
  searchExhausted = true;  // nothing to page through until the first page arrives
  searchLoadingMore = false;
  els.searchResults.innerHTML = '';
  showSearchState(query ? 'loading' : 'idle');
}

els.searchRetry.addEventListener('click', () => {
  els.searchInput.focus();
  runSearch(searchQuery);
});

async function runSearch(query) {
  if (!activeCollection) return;
  clearSearchResults(query);
  const token = searchRequestToken;
  let results;
  try {
    results = await api.searchCards(selectedSearchGame, query, { limit: SEARCH_PAGE });
  } catch (err) {
    if (token !== searchRequestToken) return;
    els.searchResults.innerHTML = '';
    showSearchState('failed');
    return;
  }
  // if the user kept typing (or changed game) while this request was in
  // flight, a newer call already started — drop this stale response
  // instead of letting it flash outdated results onto the screen.
  if (token !== searchRequestToken) return;
  els.searchResults.innerHTML = '';
  searchLoaded = results.length;
  searchExhausted = results.length < SEARCH_PAGE;
  showSearchState(results.length ? 'results' : query ? 'none' : 'idle');
  appendSearchResults(results);
  watchSearchEnd();
}

// The next page of the current search, appended below what is already there.
async function loadMoreSearchResults() {
  if (searchExhausted || searchLoadingMore || !activeCollection) return;
  const token = searchRequestToken;
  searchLoadingMore = true;
  let results = null;
  try {
    results = await api.searchCards(selectedSearchGame, searchQuery, { limit: SEARCH_PAGE, offset: searchLoaded });
  } catch (err) {
    showToast("Couldn't load more results");
  }
  searchLoadingMore = false;
  if (token !== searchRequestToken || !results) return;  // a newer search replaced this one (or it failed: scroll again to retry)
  searchLoaded += results.length;
  searchExhausted = results.length < SEARCH_PAGE;
  appendSearchResults(results);
  watchSearchEnd();
}

// Keeps the marker at the very end of the list, and (re)starts watching it: observing it again reports whether it is
// already in view, which is how a page too short to scroll still gets followed by the next one.
function watchSearchEnd() {
  if (!searchSentinel) {
    searchSentinel = document.createElement('div');
    searchSentinel.className = 'search-sentinel';
    searchSentinel.setAttribute('aria-hidden', 'true');
    if (typeof IntersectionObserver === 'function') {
      searchObserver = new IntersectionObserver((entries) => {
        if (entries.some((e) => e.isIntersecting)) loadMoreSearchResults();
      }, { root: els.searchResults, rootMargin: '300px' });
    }
  }
  if (searchObserver) searchObserver.unobserve(searchSentinel);
  if (searchExhausted) {
    searchSentinel.remove();
    return;
  }
  els.searchResults.appendChild(searchSentinel);
  if (searchObserver) searchObserver.observe(searchSentinel);
}

// the "×2" chip on a result that is already in the list
function showCopiesInList(row) {
  const copies = copiesInList(activeCollection.cards, row.card);
  const chip = row.querySelector('.in-list-chip');
  chip.classList.toggle('hidden', !copies);
  chip.innerHTML = copies ? `&times;${Number(copies)}<span class="sr-only"> in this list</span>` : '';
}

function appendSearchResults(results) {
  results.forEach((result) => {
    const card = { ...result, game: selectedSearchGame, condition: newCondition() };
    const row = document.createElement('button');
    row.className = 'card-row card-row--result';
    row.innerHTML = `
      <div class="card-thumb">${cardThumb(card)}</div>
      <div class="card-info">
        <p class="card-name">${escapeHtml(card.name)}</p>
        <p class="card-meta">
          <span class="game-dot game-dot--${escapeHtml(card.game)}"></span>
          ${escapeHtml(card.set || '')} &middot; ${escapeHtml(card.rarity || '')}
        </p>
      </div>
      <span class="chip chip--accent in-list-chip hidden"></span>
      <div class="add-icon"><svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg></div>
    `;
    row.addEventListener('click', async () => {
      try {
        activeCollection = await api.addCardToCollection(activeCollection.id, card);
      } catch (err) {
        showToast(err.message || `Could not add ${card.name}`, 3500);  // e.g. the list is full
        return;
      }
      renderCardList(els.detailSearch.value);
      syncActiveCollectionIntoList();
      els.searchResults.querySelectorAll('.card-row--result').forEach(showCopiesInList);
      showToast(`Added ${card.name}`);
      refreshPrices(activeCollection);
    });
    row.card = card;
    showCopiesInList(row);
    // before the marker, which stays at the end of the list
    els.searchResults.insertBefore(row, searchSentinel && searchSentinel.parentNode === els.searchResults ? searchSentinel : null);
  });
}

// -----------------------------------------------------------------
// scan modal — bulk scanning, always: pick a game, then show cards one
// after another. The whole camera frame (not a cropped guide box) is
// continuously analyzed for sharpness/brightness; once a good-enough shot
// is held steady it's captured, identified and added to the collection
// automatically (as Near Mint), and the camera stays on for the next one.
// Each card lands in a "scanned this session" list where its condition can
// be corrected or the scan undone. A card that has just been added isn't
// scanned again until it leaves the frame (or a different card replaces it).
// -----------------------------------------------------------------
// the cards scanned this session: the newest under the camera, the rest behind a pull-up handle
initScanSheet({
  root: document.getElementById('scan-sheet-root'),
  sheet: document.getElementById('scan-session'),
  handle: document.getElementById('scan-session-handle'),
  list: els.scanSessionList,
  backdrop: document.getElementById('scan-session-backdrop'),
  more: document.getElementById('scan-session-more'),
});

setGamePicker(els.scanGamePicker, selectedScanGame);
wireGamePicker(els.scanGamePicker, (value) => {
  selectedScanGame = value;
  setLastGame('scan', value);
});

// requestRate controls how often we sample a frame to evaluate.
const AUTO_CHECK_INTERVAL_MS = { low: 900, medium: 500, high: 280 };
// minImageQuality controls how sharp (focused) a frame must be before
// it's considered good enough to auto-capture. This is a Laplacian
// variance threshold on a downscaled grayscale crop of the guide box.
const AUTO_SHARPNESS_THRESHOLD = { low: 20, medium: 45, high: 80 };
const AUTO_CONSECUTIVE_GOOD_FRAMES = 3;
const AUTO_BRIGHTNESS_MIN = 35;
const AUTO_BRIGHTNESS_MAX = 235;

let autoDetectTimer = null;
let autoGoodStreak = 0;
let capturingFrame = false;
let analysisCanvas = null;

// ---- bulk scanning state
const CARD_FRAMES_TO_CAPTURE = 3;    // consecutive live-detect results with a card before auto-capture may fire
const NO_CARD_FRAMES_TO_REARM = 3;   // consecutive live-detect results with no card in view
const SWAP_DIFF_THRESHOLD = 14;      // mean grayscale difference (0-255) that means "a different card is in view"
let scanSession = [];                // newest first: { n, cardId, card, condition, busy }
let scanSeq = 0;
let awaitingNewCard = false;         // a card was just added; wait for it to be replaced or removed
let noCardStreak = 0;                // updated by the live detect loop
let cardStreak = 0;                  // consecutive live-detect results WITH a card (auto-capture needs a few)
let capturedGray = null;             // the downscaled frame the last card was captured from
let latestGray = null;               // the most recent analyzed frame

// The backend loads its scanner models in the background after launch (about 20 s on a phone); a scan started
// before that is done would just sit there. /api/setup says when it is (`warming`), and until then the scan
// screen says so and holds off capturing.
let scannerWarming = false;
let warmingTimer = null;
async function watchScannerWarmup() {
  clearTimeout(warmingTimer);
  try {
    const res = await fetch('/api/setup', { cache: 'no-store' });
    const status = res.ok ? await res.json() : {};
    scannerWarming = !!status.warming;
  } catch (e) {
    scannerWarming = false;
  }
  if (scannerWarming && !els.scanModal.classList.contains('hidden')) warmingTimer = setTimeout(watchScannerWarmup, 1000);
}

async function openScanModal() {
  els.scanModal.classList.remove('hidden');
  keepAwake(true);
  watchScannerWarmup();
  els.scanHint.textContent = 'Hold steady';
  els.scanMeta.textContent = '';
  clearBboxOverlay();
  unfreezeFrame();
  resetBulkScan();
  capturingFrame = false;
  autoGoodStreak = 0;
  try {
    mediaStream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } },
      audio: false,
    });
    // closed while the camera was still starting: let it go again
    if (els.scanModal.classList.contains('hidden')) { mediaStream.getTracks().forEach((t) => t.stop()); mediaStream = null; return; }
    els.scanVideo.srcObject = mediaStream;
    initTorchButton();
    startAutoDetect();
    startLiveDetectLoop();
  } catch (err) {
    els.scanHint.textContent = 'Camera blocked: check permissions';
  }
}

// The flashlight button: shown only when this camera has a torch, and the choice is kept for the next scan this session
// (a light you turned on in a dark room should still be on after you close and reopen the scanner).
let torchWanted = false;
function videoTrack() {
  return mediaStream && mediaStream.getVideoTracks()[0];
}
function showTorchState(on) {
  els.scanTorch.setAttribute('aria-pressed', on ? 'true' : 'false');
  els.scanTorch.title = on ? 'Turn the flashlight off' : 'Turn the flashlight on';
}
async function initTorchButton() {
  const track = videoTrack();
  const platform = detectPlatform(navigator.userAgent, navigator.platform, navigator.maxTouchPoints);
  const has = torchAllowedOn(platform) && torchSupported(track);
  els.scanTorch.classList.toggle('hidden', !has);
  showTorchState(false);
  if (has && torchWanted) showTorchState(await setTorch(track, true));
}
els.scanTorch.addEventListener('click', async () => {
  const track = videoTrack();
  if (!track) return;
  const on = await setTorch(track, els.scanTorch.getAttribute('aria-pressed') !== 'true');
  torchWanted = on;
  showTorchState(on);
});

function stopCamera() {
  stopLiveDetectLoop();
  els.scanTorch.classList.add('hidden');
  showTorchState(false);
  if (mediaStream) {
    mediaStream.getTracks().forEach((t) => t.stop());
    mediaStream = null;
  }
}

function closeScanModal() {
  stopAutoDetect();
  stopCamera();
  clearBboxOverlay();
  unfreezeFrame();
  capturingFrame = false;
  awaitingNewCard = false;
  els.scanNextBtn.classList.add('hidden');
  els.scanModal.classList.add('hidden');
  keepAwake(false);
}
els.scanBack.addEventListener('click', closeScanModal);

function startAutoDetect() {
  stopAutoDetect();
  const settings = getSettings() || {};
  const interval = AUTO_CHECK_INTERVAL_MS[settings.requestRate] || AUTO_CHECK_INTERVAL_MS.medium;
  autoDetectTimer = setInterval(checkFrameForAutoCapture, interval);
}
function stopAutoDetect() {
  if (autoDetectTimer) clearInterval(autoDetectTimer);
  autoDetectTimer = null;
  autoGoodStreak = 0;
}

// downscale the entire video frame to a small grayscale buffer and
// score it for sharpness (Laplacian variance) and brightness. Small on
// purpose — this runs several times a second, so it needs to stay cheap.
function analyzeFrame() {
  const video = els.scanVideo;
  const vw = video.videoWidth;
  const vh = video.videoHeight;
  if (!vw || !vh) return null;

  const w = 96;
  const h = Math.round(w * (vh / vw));
  if (!analysisCanvas) analysisCanvas = document.createElement('canvas');
  analysisCanvas.width = w;
  analysisCanvas.height = h;
  const ctx = analysisCanvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(video, 0, 0, vw, vh, 0, 0, w, h);

  const { data } = ctx.getImageData(0, 0, w, h);
  const gray = new Float32Array(w * h);
  let brightnessSum = 0;
  for (let i = 0, p = 0; i < data.length; i += 4, p++) {
    const g = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
    gray[p] = g;
    brightnessSum += g;
  }
  const brightness = brightnessSum / (w * h);

  let lapSum = 0;
  let lapSumSq = 0;
  let count = 0;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const idx = y * w + x;
      const lap = 4 * gray[idx] - gray[idx - 1] - gray[idx + 1] - gray[idx - w] - gray[idx + w];
      lapSum += lap;
      lapSumSq += lap * lap;
      count++;
    }
  }
  const mean = lapSum / count;
  const sharpness = lapSumSq / count - mean * mean;

  latestGray = gray;
  return { sharpness, brightness, gray };
}

// mean absolute difference between two analyzed frames (0 = identical); Infinity if they aren't comparable
function frameDifference(a, b) {
  if (!a || !b || a.length !== b.length) return Infinity;
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += Math.abs(a[i] - b[i]);
  return sum / a.length;
}

function checkFrameForAutoCapture() {
  if (capturingFrame || !els.scanVideo.srcObject || els.scanVideo.readyState < 2) return;
  const score = analyzeFrame();
  if (!score) return;

  // Just added a card: don't capture it again. Scanning resumes once it has left the frame, or a different
  // card is in view (the picture changed a lot while the detector still sees a card).
  if (awaitingNewCard) {
    const gone = noCardStreak >= NO_CARD_FRAMES_TO_REARM;
    const swapped = noCardStreak === 0 && frameDifference(score.gray, capturedGray) > SWAP_DIFF_THRESHOLD;
    if (!gone && !swapped) {
      autoGoodStreak = 0;
      setRingProgress(0);
      els.scanHint.textContent = 'Added. Next card';
      els.scanNextBtn.classList.remove('hidden');
      return;
    }
    awaitingNewCard = false;
    els.scanNextBtn.classList.add('hidden');
  }

  const settings = getSettings() || {};
  const threshold = AUTO_SHARPNESS_THRESHOLD[settings.minImageQuality] ?? AUTO_SHARPNESS_THRESHOLD.medium;
  const brightnessOk = score.brightness > AUTO_BRIGHTNESS_MIN && score.brightness < AUTO_BRIGHTNESS_MAX;
  const sharpOk = score.sharpness >= threshold;

  if (scannerWarming) {
    autoGoodStreak = 0;
    els.scanHint.textContent = 'Warming up…';
    return;
  }
  // A sharp, bright frame is not enough: a blank wall is both. The live detector must have seen a card.
  if (cardStreak < CARD_FRAMES_TO_CAPTURE) {
    autoGoodStreak = 0;
    setRingProgress(0);
    els.scanHint.textContent = 'Find a card';
    return;
  }
  if (sharpOk && brightnessOk) {
    autoGoodStreak++;
    setRingProgress(autoGoodStreak / AUTO_CONSECUTIVE_GOOD_FRAMES);
    els.scanHint.textContent = autoGoodStreak >= AUTO_CONSECUTIVE_GOOD_FRAMES ? 'Got it' : 'Hold still…';
    if (autoGoodStreak >= AUTO_CONSECUTIVE_GOOD_FRAMES) {
      performCapture();
    }
  } else {
    autoGoodStreak = 0;
    setRingProgress(0);
    els.scanHint.textContent = brightnessOk ? 'Hold steady' : 'More light';
  }
}

function clearBboxOverlay() {
  hideRing();
  const canvas = els.scanBboxOverlay;
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, canvas.width, canvas.height);
}

// Swaps the live video feed out for a still image of the exact frame that
// was captured and sent to the scanner. Without this, the bbox would be
// drawn on top of whatever the live camera has moved on to by the time the
// response comes back — which can already be a slightly different shot
// than what was actually scanned.
function freezeFrame(dataUrl) {
  els.scanFrozenFrame.src = dataUrl;
  els.scanFrozenFrame.classList.remove('hidden');
  els.scanVideo.classList.add('hidden');
}
function unfreezeFrame() {
  els.scanFrozenFrame.classList.add('hidden');
  els.scanFrozenFrame.src = '';
  els.scanVideo.classList.remove('hidden');
}

// Prepares the overlay canvas for a source image's pixel space (either the
// frozen capture, or the live video) and returns the scale/offset needed
// to map points from it. Both source images are displayed with
// object-fit: cover, so a straight percentage mapping would be wrong
// whenever the frame's aspect ratio doesn't match the on-screen box —
// this replicates cover's scale+center-crop math. Sizing the canvas here
// also clears any previous drawing.
function _prepareOverlayCanvas(imageWidth, imageHeight) {
  const canvas = els.scanBboxOverlay;
  const displayW = els.scanFrame.clientWidth;
  const displayH = els.scanFrame.clientHeight;
  canvas.width = displayW;
  canvas.height = displayH;

  const scale = Math.max(displayW / imageWidth, displayH / imageHeight);
  const offsetX = (imageWidth * scale - displayW) / 2;
  const offsetY = (imageHeight * scale - displayH) / 2;
  return { scale, offsetX, offsetY };
}
function _mapPoint(x, y, t) {
  return { x: x * t.scale - t.offsetX, y: y * t.scale - t.offsetY };
}

// solid box: a confirmed detection, drawn once over the frozen capture.
// /api/scan only ever returns an axis-aligned bbox (from YOLO), so this
// stays a plain rectangle.
function drawBoundingBox(bbox, imageWidth, imageHeight) {
  if (!els.scanBboxOverlay || !bbox || !imageWidth || !imageHeight) return;
  const t = _prepareOverlayCanvas(imageWidth, imageHeight);
  const p0 = _mapPoint(bbox.x0, bbox.y0, t);
  const p1 = _mapPoint(bbox.x1, bbox.y1, t);

  const ctx = els.scanBboxOverlay.getContext('2d');
  ctx.setLineDash([]);
  ctx.strokeStyle = '#4ADE80';
  ctx.lineWidth = 3;
  ctx.shadowColor = 'rgba(0,0,0,0.6)';
  ctx.shadowBlur = 4;
  ctx.strokeRect(p0.x, p0.y, p1.x - p0.x, p1.y - p0.y);
}

// dashed shape: a live, continuously-updating guess, drawn every frame.
// Prefers `quad` — the card's actual 4 corners from scanner.py's contour
// finder — over `bbox`, so a card held at an angle traces its real
// trapezoid outline instead of a box drawn around it. `quad` is only
// present when the contour fallback found one; a YOLO hit is
// axis-aligned by construction and only has `bbox`.
function drawLiveShape(detection, imageWidth, imageHeight) {
  if (!els.scanBboxOverlay || !imageWidth || !imageHeight) return;
  if (!detection || (!detection.quad && !detection.bbox)) {
    clearBboxOverlay();
    return;
  }

  const t = _prepareOverlayCanvas(imageWidth, imageHeight);
  const ctx = els.scanBboxOverlay.getContext('2d');
  ctx.setLineDash([7, 5]);
  ctx.strokeStyle = 'rgba(74, 222, 128, 0.75)';
  ctx.lineWidth = 2;
  ctx.shadowBlur = 0;

  ctx.beginPath();
  if (detection.quad && detection.quad.length === 4) {
    const pts = detection.quad.map((p) => _mapPoint(p.x, p.y, t));
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
    ctx.closePath();
  } else {
    const p0 = _mapPoint(detection.bbox.x0, detection.bbox.y0, t);
    const p1 = _mapPoint(detection.bbox.x1, detection.bbox.y1, t);
    ctx.rect(p0.x, p0.y, p1.x - p0.x, p1.y - p0.y);
  }
  ctx.stroke();
  ctx.setLineDash([]);
  const corners = detection.quad && detection.quad.length === 4
    ? detection.quad
    : [{ x: detection.bbox.x0, y: detection.bbox.y0 }, { x: detection.bbox.x1, y: detection.bbox.y1 }];
  ringAround(corners.map((p) => _mapPoint(p.x, p.y, t)));
}

// -----------------------------------------------------------------
// live detection loop. ALL detection happens on the Python side
// (scanner.py's detect_bbox_only — YOLO if trained, contour-quad
// fallback otherwise). The frontend just keeps a frame in flight: grab
// the current video frame, POST it to /api/detect, wait for that
// response, draw whatever bbox comes back, and immediately send the
// next frame. Strictly sequential and unthrottled — no fixed interval —
// so the loop's pace is set entirely by how fast the backend responds.
//
// This keeps running even while performCapture's own /api/scan request
// is in flight, so the video feed and its bounding box keep updating
// live instead of the screen appearing to freeze during identification.
// -----------------------------------------------------------------
let liveDetectRunning = false;
let liveDetectAbort = null;
let scanInFlight = false; // /api/scan is running: the outline loop waits (keeping the last outline up) so the two don't fight over the CPU

function captureFrameBlob(video) {
  if (!video.srcObject || video.readyState < 2 || !video.videoWidth) return Promise.resolve(null);
  const canvas = document.createElement('canvas');
  canvas.width = video.videoWidth;
  canvas.height = video.videoHeight;
  canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85));
}

async function liveDetectLoop() {
  while (liveDetectRunning) {
    if (scanInFlight) {
      await new Promise((resolve) => setTimeout(resolve, 100));
      continue;
    }
    const blob = await captureFrameBlob(els.scanVideo);
    if (!blob) {
      await new Promise((resolve) => setTimeout(resolve, 80));
      continue;
    }

    try {
      liveDetectAbort = new AbortController();
      const result = await api.detectCard(blob, liveDetectAbort.signal);
      liveDetectAbort = null;
      if (!liveDetectRunning) continue; // stopLiveDetectLoop() cancelled us while this was in flight

      if (result.bbox || result.quad) {
        noCardStreak = 0;
        cardStreak += 1;
        drawLiveShape(result, result.image_width, result.image_height);
      } else {
        noCardStreak += 1;
        cardStreak = 0;
        clearBboxOverlay();
      }
    } catch (err) {
      liveDetectAbort = null;
      if (err.name === 'AbortError') break; // stopLiveDetectLoop() cancelled us — exit cleanly
      // a transient network/server hiccup — brief pause so a persistent
      // failure doesn't spin the loop as fast as the browser will allow
      await new Promise((resolve) => setTimeout(resolve, 300));
    }
  }
}

function startLiveDetectLoop() {
  if (liveDetectRunning) return;
  liveDetectRunning = true;
  liveDetectLoop();
}
function stopLiveDetectLoop() {
  liveDetectRunning = false;
  if (liveDetectAbort) {
    liveDetectAbort.abort();
    liveDetectAbort = null;
  }
}

async function performCapture() {
  if (!activeCollection || capturingFrame) return;
  capturingFrame = true; // blocks a second auto-capture from firing while this one's in flight
  if (autoDetectTimer) clearInterval(autoDetectTimer); // pause auto-capture checks only — the live feed and its bbox loop keep running
  els.scanHint.textContent = 'Reading…';
  els.scanMeta.textContent = '';

  // Grab the frame to send for full identification, but don't freeze the
  // display on it — the video element (and the live detect loop drawing
  // over it) keep running the whole time /api/scan is in flight, so the
  // screen never appears to freeze during processing.
  const blob = await captureFrameBlob(els.scanVideo);
  const capturedFrameGray = latestGray;
  if (!blob) {
    capturingFrame = false;
    if (els.scanVideo.srcObject) startAutoDetect();
    return;
  }

  try {
    scanInFlight = true;
    let scanned;
    try {
      scanned = await api.scanCard(blob, selectedScanGame);
    } finally {
      scanInFlight = false;
    }
    const { bbox, image_width, image_height, ...result } = scanned;
    // say so right away: saving the card (and its prices) takes a moment of its own
    els.scanHint.textContent = 'Adding…';
    els.scanMeta.textContent = result.name || '';

    // added as Near Mint straight away; the session list below the camera is where it can be corrected
    const card = { ...result, game: selectedScanGame, condition: newCondition() };
    await addScannedCard(card, capturedFrameGray);
    capturingFrame = false;
    autoGoodStreak = 0;
    if (els.scanVideo.srcObject) startAutoDetect();
  } catch (err) {
    setRingProgress(0);
    els.scanMeta.textContent = err.message || 'Try again';
    els.scanHint.textContent = err.bbox ? 'No match' : 'Hold steady';
    capturingFrame = false;
    autoGoodStreak = 0;
    if (els.scanVideo.srcObject) startAutoDetect(); // resume auto-detect after a failed attempt
  }
}

// -----------------------------------------------------------------
// bulk scanning: the "scanned this session" list under the camera
// -----------------------------------------------------------------
function resetBulkScan() {
  scanSession = [];
  awaitingNewCard = false;
  noCardStreak = 0;
  cardStreak = 0;
  capturedGray = null;
  els.scanNextBtn.classList.add('hidden');
  renderScanSession();
}

// the stored row for a card (stacks by game, name, set and condition, like the backend does)
function findCardRow(collection, card) {
  return collection.cards.find(
    (c) => c.name === card.name && (c.set || '') === (card.set || '') && c.game === card.game &&
      (c.condition || DEFAULT_CONDITION) === card.condition && (!card.id || !c.uid || c.uid === card.id)
  ) || null;
}

async function addScannedCard(card, grayAtCapture) {
  const collectionId = activeCollection && activeCollection.id;
  if (!collectionId) return;
  const updated = await api.addCardToCollection(collectionId, card);
  if (!activeCollection || activeCollection.id !== collectionId) return; // the collection was closed meanwhile
  activeCollection = updated;
  const row = findCardRow(updated, card);
  scanSession.unshift({ n: ++scanSeq, cardId: row ? row.id : null, card, condition: card.condition, busy: false });
  awaitingNewCard = true;
  noCardStreak = 0;
  cardStreak = 0;
  capturedGray = grayAtCapture ? Float32Array.from(grayAtCapture) : null;
  els.scanMeta.textContent = `Added ${card.name}`;
  els.scanHint.textContent = 'Added. Next card';
  els.scanNextBtn.classList.remove('hidden');
  clearBboxOverlay();
  showTick();
  els.scanFrame.classList.add('is-added');
  setTimeout(() => els.scanFrame.classList.remove('is-added'), 350);
  if (navigator.vibrate) navigator.vibrate(25);
  afterCollectionChange();
}

function afterCollectionChange() {
  renderScanSession();
  renderCardList(els.detailSearch.value);
  syncActiveCollectionIntoList();
  refreshPrices(activeCollection);
}

function sessionRow(entry) {
  return activeCollection && entry.cardId ? activeCollection.cards.find((c) => c.id === entry.cardId) || null : null;
}

// how many were scanned, and what they are worth at market price ("+" when some have no price)
function scanTitle() {
  const n = scanSession.length;
  if (!n) return 'No scans yet';
  if (!pricesEnabled()) return `${n} scanned`;
  const value = collectionValue(scanSession.map((e) => ({ ...(sessionRow(e) || e.card), quantity: 1 })));
  return value.priced ? `${n} scanned \u00b7 ${formatPrice(value.total)}${value.unpriced ? '+' : ''}` : `${n} scanned`;
}

function renderScanSession() {
  const n = scanSession.length;
  els.scanSessionTitle.textContent = scanTitle();
  els.scanSessionList.innerHTML = '';
  scanSession.forEach((entry) => {
    const row = document.createElement('div');
    row.className = 'scan-session-row';
    row.innerHTML = `
      <div class="card-thumb">${cardThumb(entry.card)}</div>
      <div class="card-info">
        <p class="card-name">${escapeHtml(entry.card.name || 'Unknown card')}</p>
        <p class="card-meta">${escapeHtml(entry.card.set || '')}</p>
      </div>
      <select class="scan-session-condition" aria-label="Condition of ${escapeHtml(entry.card.name || 'this card')}">
        ${CONDITIONS.map((c) => `<option value="${escapeHtml(c)}"${c === entry.condition ? ' selected' : ''}>${escapeHtml(CONDITION_ABBR[c] || c)}</option>`).join('')}
      </select>
      <button class="icon-btn" data-action="undo" aria-label="Remove this scan">
        <svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>
      </button>
    `;
    row.querySelector('select').addEventListener('change', (e) => changeScanCondition(entry, e.target.value));
    row.querySelector('[data-action="undo"]').addEventListener('click', () => undoScan(entry));
    els.scanSessionList.appendChild(row);
  });
}

// take this scan back out of the collection (one copy)
async function undoScan(entry) {
  if (entry.busy) return;
  entry.busy = true;
  try {
    const row = sessionRow(entry);
    if (row) {
      activeCollection = await api.updateCardQuantity(activeCollection.id, row.id, Math.max(0, row.quantity - 1));
    }
    scanSession = scanSession.filter((e) => e !== entry);
    afterCollectionChange();
  } catch (err) {
    entry.busy = false;
    showToast(err.message || 'Could not remove that card — try again');
  }
}

// move this one copy from its current stack to the stack for the new condition
async function changeScanCondition(entry, condition) {
  if (entry.busy || condition === entry.condition) return;
  entry.busy = true;
  try {
    const row = sessionRow(entry);
    if (row) {
      activeCollection = await api.updateCardQuantity(activeCollection.id, row.id, Math.max(0, row.quantity - 1));
    }
    const card = { ...entry.card, condition };
    activeCollection = await api.addCardToCollection(activeCollection.id, card);
    const moved = findCardRow(activeCollection, card);
    entry.cardId = moved ? moved.id : null;
    entry.condition = condition;
    entry.card = card;
  } catch (err) {
    showToast(err.message || 'Could not change the condition — try again');
  } finally {
    entry.busy = false;
    afterCollectionChange();
  }
}

els.scanNextBtn.addEventListener('click', () => {
  awaitingNewCard = false;
  autoGoodStreak = 0;
  els.scanNextBtn.classList.add('hidden');
  els.scanHint.textContent = 'Hold steady';
});

// -----------------------------------------------------------------
// public init
// -----------------------------------------------------------------
export async function initCollections(navigateCallback) {
  onNavigate = navigateCallback;
  initImportExport({
    getActiveCollection: () => activeCollection,
    createCollection: async (name) => api.createCollection(name, activeKind, newListExtra(activeKind)),
    imported: (collection) => {
      const at = collections.findIndex((c) => c.id === collection.id);
      if (at === -1) collections.push(collection);
      else collections[at] = collection;
      if (activeCollection && activeCollection.id === collection.id) {
        activeCollection = collection;
        renderCardList(els.detailSearch.value);
        syncActiveCollectionIntoList();
        refreshPrices(activeCollection);
      }
      renderCollectionGrid();
      loadGridPrices();
    },
  });
  await refreshCollections();
}

/** The open list as { kind, id }, or null at the list of lists (for the address). */
export function openListRef() {
  return activeCollection ? { kind: kindOf(activeCollection), id: activeCollection.id } : null;
}

export function isInCollectionDetail() {
  return !!activeCollection;
}