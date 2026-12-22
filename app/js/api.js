/**
 * api.js
 * -----------------------------------------------------------------
 * Every function here is the ONE place that talks to the outside
 * world. Each function points at a real endpoint (the local backend, or
 * for accounts the Cloudflare service in /cloudflare). Until then,
 * USE_MOCK keeps the app fully working against data saved in
 * localStorage, so the UI can be built and demoed standalone.
 *
 * Swap USE_MOCK to false once the backend is running — no other
 * file needs to change.
 * -----------------------------------------------------------------
 */

import { AUTH_URL } from './config.js';
import { IS_WEB } from './env.js';
import { scryfallBackImage, searchCardsWeb } from './cardSearch.js';
import { webStore } from './webstore.js';

const USE_MOCK = false;
const API_BASE = '/api';
const MOCK_DB_KEY = 'binder_mock_db_v1';

// ---------------------------------------------------------------
// mock persistence helpers
// ---------------------------------------------------------------
function loadMockDb() {
  const raw = localStorage.getItem(MOCK_DB_KEY);
  if (raw) {
    try { return JSON.parse(raw); } catch (e) { /* fall through */ }
  }
  return {
    collections: [],
    settings: {
      theme: 'dark',
      fontSize: 'medium',
      requestRate: 'medium',
      minImageQuality: 'medium',
      detectionMode: 'card',
    },
    // mock-mode-only account store: username -> { email, password }. The real account service never stores
    // plaintext like this (it keeps a salted PBKDF2 hash) — this is purely a standalone-demo stand-in.
    users: {},
  };
}
function saveMockDb(db) {
  localStorage.setItem(MOCK_DB_KEY, JSON.stringify(db));
}
function uid() {
  return Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
}
function delay(ms = 120) {
  return new Promise((res) => setTimeout(res, ms));
}

export const CONDITIONS = ['Near Mint', 'Lightly Played', 'Moderately Played', 'Heavily Played', 'Damaged'];
export const DEFAULT_CONDITION = 'Near Mint';

// lowercased-name index per game, built once per game and reused, so the
// mock search doesn't re-lowercase every card's name on every keystroke.
const mockSearchIndex = {};
function indexFor(game) {
  if (!mockSearchIndex[game]) {
    const pool = SAMPLE_CARDS[game] || [];
    mockSearchIndex[game] = pool.map((c) => ({ card: c, lname: c.name.toLowerCase() }));
  }
  return mockSearchIndex[game];
}

// small built-in sample databases so "Search" has something to find
// in mock mode. A real backend would query Scryfall / the Pokémon
// TCG API / YGOPRODeck (or a cached mirror of them) instead.
const SAMPLE_CARDS = {
  mtg: [
    { id: 'mtg-1', name: 'Lightning Bolt', set: 'M11', rarity: 'Common' },
    { id: 'mtg-2', name: 'Sol Ring', set: 'CMR', rarity: 'Uncommon' },
    { id: 'mtg-3', name: 'Black Lotus', set: 'LEA', rarity: 'Rare' },
    { id: 'mtg-4', name: 'Counterspell', set: 'MH2', rarity: 'Uncommon' },
    { id: 'mtg-5', name: 'Wrath of God', set: 'DOM', rarity: 'Rare' },
  ],
  pokemon: [
    { id: 'pkm-1', name: 'Pikachu', set: 'Base Set', rarity: 'Common' },
    { id: 'pkm-2', name: 'Charizard', set: 'Base Set', rarity: 'Rare Holo' },
    { id: 'pkm-3', name: 'Mewtwo', set: 'Base Set', rarity: 'Rare Holo' },
    { id: 'pkm-4', name: 'Eevee', set: 'Jungle', rarity: 'Common' },
    { id: 'pkm-5', name: 'Gengar', set: 'Fossil', rarity: 'Rare Holo' },
  ],
  yugioh: [
    { id: 'ygo-1', name: 'Dark Magician', set: 'LOB', rarity: 'Ultra Rare' },
    { id: 'ygo-2', name: 'Blue-Eyes White Dragon', set: 'LOB', rarity: 'Ultra Rare' },
    { id: 'ygo-3', name: 'Pot of Greed', set: 'SDY', rarity: 'Common' },
    { id: 'ygo-4', name: 'Exodia the Forbidden One', set: 'LOB', rarity: 'Secret Rare' },
    { id: 'ygo-5', name: 'Summoned Skull', set: 'LOB', rarity: 'Ultra Rare' },
  ],
};

// ---------------------------------------------------------------
// generic request wrapper for the real backend
// ---------------------------------------------------------------
async function request(path, options = {}) {
  if (IS_WEB) return webRequest(path, options);
  const res = await fetch(`${API_BASE}${path}`, {
    headers: { 'Content-Type': 'application/json' },
    ...options,
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    // prefer the backend's own error message (e.g. "Invalid credentials",
    // "Username taken") over a bare status code, when it sent one
    throw new Error((data && data.error) || `API ${path} failed: ${res.status}`);
  }
  // sync.js listens for this to schedule a sync after the user changes their collections
  if (options.method && options.method !== 'GET' && path.startsWith('/collections')) {
    window.dispatchEvent(new Event('binder:local-change'));
  }
  return data;
}

// The website has no local backend: the same routes are answered from the browser's own storage (webstore.js).
function webRequest(path, options) {
  const method = (options.method || 'GET').toUpperCase();
  let body;
  try { body = options.body ? JSON.parse(options.body) : undefined; } catch (e) { body = undefined; }
  const { status, body: data } = webStore().handle(method, path, body);
  if (status >= 400) throw new Error((data && data.error) || `API ${path} failed: ${status}`);
  // sync.js listens for this to schedule a sync after the user changes their collections
  if (method !== 'GET' && path.startsWith('/collections')) window.dispatchEvent(new Event('binder:local-change'));
  return data;
}

// ---------------------------------------------------------------
// account service (Cloudflare Pages, see /cloudflare). The app talks to it directly rather than through the local
// backend, and authenticates with a session token in an Authorization header.
// ---------------------------------------------------------------
// tells offline.js whether a request to the service got through
function announceNetwork(ok) {
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('binder:network', { detail: { ok } }));
}

export async function accountRequest(path, { method = 'POST', body, token } = {}) {
  if (!AUTH_URL) throw new Error("Accounts aren't set up yet");
  const headers = {};
  if (body) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;
  let res;
  try {
    res = await fetch(`${AUTH_URL}/api${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined });
  } catch (e) {
    const err = new Error("Can't reach the account service \u2014 check your connection");
    err.offline = true;
    announceNetwork(false);
    throw err;
  }
  announceNetwork(true);
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const err = new Error((data && data.error) || `Account service error (${res.status})`);
    err.status = res.status;
    err.needsPassword = !!(data && data.needsPassword);   // the service wants the password again (accountSecurity.js asks)
    throw err;
  }
  return data;
}

// ---------------------------------------------------------------
// Public API surface used by the rest of the app
// ---------------------------------------------------------------
export const api = {

  // ---- collections -----------------------------------------------------
  async getCollections() {
    if (USE_MOCK) {
      await delay();
      return loadMockDb().collections;
    }
    // BACKEND: GET /api/collections -> [{id, name, game, cards: [...]}]
    return request('/collections');
  },

  // `kind`: 'collection' (default), 'deck', 'tradelist' or 'wishlist'
  // `extra`: for a deck, { game, format } chosen when it is made (see deckFormats.js); for the wishlist and the tradelist,
  // { id: kind } (their fixed id, so two devices making theirs end up with one)
  async createCollection(name, kind = 'collection', extra = null) {
    if (USE_MOCK) {
      await delay();
      const db = loadMockDb();
      const collection = { id: uid(), name, cards: [] };
      if (kind !== 'collection') collection.kind = kind;
      if (extra) Object.assign(collection, extra);
      db.collections.push(collection);
      saveMockDb(db);
      return collection;
    }
    // BACKEND: POST /api/collections {name} -> collection. Collections hold
    // cards from any game — each card carries its own `game` field instead.
    return request('/collections', { method: 'POST', body: JSON.stringify({ name, kind, ...(extra || {}) }) });
  },

  // Renames a list -> the updated list
  async renameCollection(collectionId, name) {
    return request(`/collections/${collectionId}`, { method: 'PATCH', body: JSON.stringify({ name }) });
  },

  // Changes the game and format of a deck -> the updated deck
  async setDeckFormat(collectionId, game, format) {
    return request(`/collections/${collectionId}`, { method: 'PATCH', body: JSON.stringify({ game, format }) });
  },

  async deleteCollection(collectionId) {
    if (USE_MOCK) {
      await delay();
      const db = loadMockDb();
      db.collections = db.collections.filter((c) => c.id !== collectionId);
      saveMockDb(db);
      return true;
    }
    // BACKEND: DELETE /api/collections/:id
    return request(`/collections/${collectionId}`, { method: 'DELETE' });
  },

  async getCollection(collectionId) {
    if (USE_MOCK) {
      await delay();
      return loadMockDb().collections.find((c) => c.id === collectionId) || null;
    }
    // BACKEND: GET /api/collections/:id
    return request(`/collections/${collectionId}`);
  },

  // ---- cards within a collection ----------------------------------------
  async addCardToCollection(collectionId, card) {
    if (USE_MOCK) {
      await delay();
      const db = loadMockDb();
      const collection = db.collections.find((c) => c.id === collectionId);
      if (!collection) throw new Error('Collection not found');
      const condition = card.condition || DEFAULT_CONDITION;
      const existing = collection.cards.find(
        (c) => c.name === card.name && c.set === card.set && c.game === card.game && c.condition === condition
      );
      if (existing) {
        existing.quantity += 1;
      } else {
        collection.cards.push({ ...card, condition, id: uid(), quantity: 1 });
      }
      saveMockDb(db);
      return collection;
    }
    // BACKEND: POST /api/collections/:id/cards {card} -> updated collection
    return request(`/collections/${collectionId}/cards`, { method: 'POST', body: JSON.stringify(card) });
  },

  // Many cards at once (an import): [{ name, game, set, ..., quantity }] -> the updated collection. All or nothing.
  async addCardsToCollection(collectionId, cards) {
    return request(`/collections/${collectionId}/cards/bulk`, { method: 'POST', body: JSON.stringify({ cards }) });
  },

  // Moves copies of a card to another list (all of them when `quantity` is left out) -> { source, target } (both lists)
  async moveCard(collectionId, cardId, toCollectionId, quantity) {
    const body = { to: toCollectionId };
    if (quantity !== undefined) body.quantity = quantity;
    return request(`/collections/${collectionId}/cards/${cardId}/move`, { method: 'POST', body: JSON.stringify(body) });
  },

  // How many copies of one card of a deck the person has (decks only) -> the updated deck
  async setCardOwned(collectionId, cardId, owned) {
    return request(`/collections/${collectionId}/cards/${cardId}`, { method: 'PATCH', body: JSON.stringify({ owned }) });
  },

  // Marks a card of a deck as its commander (or takes the mark off) -> the updated deck
  async setCardCommander(collectionId, cardId, commander) {
    return request(`/collections/${collectionId}/cards/${cardId}`, { method: 'PATCH', body: JSON.stringify({ commander }) });
  },

  // a deck card to its 'main' deck, 'side'board or 'maybe'board
  async setCardBoard(collectionId, cardId, board) {
    return request(`/collections/${collectionId}/cards/${cardId}`, { method: 'PATCH', body: JSON.stringify({ board }) });
  },

  // Many at once: { card id: copies } -> the updated deck
  async setDeckOwned(collectionId, owned) {
    return request(`/collections/${collectionId}/owned`, { method: 'POST', body: JSON.stringify({ owned }) });
  },

  async updateCardQuantity(collectionId, cardId, quantity) {
    if (USE_MOCK) {
      await delay(60);
      const db = loadMockDb();
      const collection = db.collections.find((c) => c.id === collectionId);
      if (!collection) throw new Error('Collection not found');
      collection.cards = collection.cards
        .map((c) => (c.id === cardId ? { ...c, quantity } : c))
        .filter((c) => c.quantity > 0);
      saveMockDb(db);
      return collection;
    }
    // BACKEND: PATCH /api/collections/:id/cards/:cardId {quantity}
    return request(`/collections/${collectionId}/cards/${cardId}`, {
      method: 'PATCH',
      body: JSON.stringify({ quantity }),
    });
  },

  async updateCardCondition(collectionId, cardId, condition) {
    if (USE_MOCK) {
      await delay(60);
      const db = loadMockDb();
      const collection = db.collections.find((c) => c.id === collectionId);
      if (!collection) throw new Error('Collection not found');
      collection.cards = collection.cards.map((c) => (c.id === cardId ? { ...c, condition } : c));
      saveMockDb(db);
      return collection;
    }
    // BACKEND: PATCH /api/collections/:id/cards/:cardId {condition}
    return request(`/collections/${collectionId}/cards/${cardId}`, {
      method: 'PATCH',
      body: JSON.stringify({ condition }),
    });
  },

  // Stores the catalog id a card came from (used to look up its price). Older cards were saved without one.
  async updateCardUid(collectionId, cardId, uid) {
    if (USE_MOCK) return null;
    return request(`/collections/${collectionId}/cards/${cardId}`, {
      method: 'PATCH',
      body: JSON.stringify({ uid }),
    });
  },

  // ---- sync with the account (see sync.js) -------------------------------------
  // BACKEND: GET /api/sync/state -> {collections: [doc], deleted: [{id, at}]}
  async syncState() {
    return request('/sync/state');
  },
  // BACKEND: POST /api/sync/apply {collections, expect} -> {applied: [ids], skipped: [ids]}
  async syncApply(body) {
    return request('/sync/apply', { method: 'POST', body: JSON.stringify(body) });
  },

  // ---- card database search ----------------------------------------------
  // `limit` cards starting `offset` cards into the results (the backend orders them the same way every time, so pages
  // follow one another); the default is the backend's first 30.
  async searchCards(game, query, { limit, offset = 0 } = {}) {
    if (USE_MOCK) {
      await delay(150);
      const idx = indexFor(game);
      const all = (() => {
        if (!query) return idx.map((e) => e.card);
        const q = query.toLowerCase();
        // prefix matches first (what people are usually typing toward),
        // then contains-matches, mirroring the backend's search ordering.
        const starts = [];
        const contains = [];
        for (const e of idx) {
          if (e.lname.startsWith(q)) starts.push(e.card);
          else if (e.lname.includes(q)) contains.push(e.card);
        }
        return starts.concat(contains);
      })();
      return all.slice(offset, limit ? offset + limit : undefined);
    }
    // The website has no card catalog of its own: it asks the card sites directly.
    if (IS_WEB) return searchCardsWeb(game, query, { limit: limit || 30, offset });
    // BACKEND: GET /api/search?game=mtg&q=bolt&limit=40&offset=0 -> [{id, name, set, rarity, image}]
    const paging = (limit ? `&limit=${limit}` : '') + (offset ? `&offset=${offset}` : '');
    return request(`/search?game=${encodeURIComponent(game)}&q=${encodeURIComponent(query)}${paging}`);
  },

  // The back picture of a double-faced card: { image } ('' for a single-faced one).
  async cardBack(uid) {
    if (USE_MOCK) return { image: '' };
    // The website asks Scryfall, which gives each face of a double-faced card its own picture.
    if (IS_WEB) return { image: await scryfallBackImage(uid) };
    // BACKEND: GET /api/card-back?uid=<catalog id> -> { image }
    return request(`/card-back?uid=${encodeURIComponent(uid)}`);
  },

  // ---- live detection (scan-modal preview loop) ---------------------------
  async detectCard(imageBlob, signal) {
    if (USE_MOCK) {
      await delay(60);
      return { bbox: null, image_width: 0, image_height: 0, game: null };
    }
    // BACKEND: POST /api/detect (multipart form: image) -> {bbox|null, quad|null, image_width, image_height, game}
    // Detection-only — no OCR/catalog lookup — so it's cheap enough to call
    // once per frame in a tight, sequential loop from the scan modal. `quad`
    // (4 ordered corner points) is present when the contour fallback found
    // one, so a tilted card can be traced as its actual trapezoid instead
    // of just its axis-aligned bbox.
    const form = new FormData();
    form.append('image', imageBlob, 'frame.jpg');
    const res = await fetch(`${API_BASE}/detect`, { method: 'POST', body: form, signal });
    if (!res.ok) throw new Error(`Detect failed: ${res.status}`);
    return res.json();
  },

  // ---- scanning ------------------------------------------------------------
  async scanCard(imageBlob, game) {
    if (USE_MOCK) {
      await delay(900);
      const pool = SAMPLE_CARDS[game] || SAMPLE_CARDS.mtg;
      return pool[Math.floor(Math.random() * pool.length)];
    }
    // BACKEND: POST /api/scan (multipart form: image, game) -> matched card
    const form = new FormData();
    form.append('image', imageBlob, 'scan.jpg');
    form.append('game', game);
    const res = await fetch(`${API_BASE}/scan`, { method: 'POST', body: form });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      // even on a miss, the backend may have found a card-shaped region
      // and just failed to match it — carry that through so the UI can
      // still show the detection box instead of only an error message.
      const err = new Error(data.error || 'Scan failed');
      err.bbox = data.bbox;
      err.image_width = data.image_width;
      err.image_height = data.image_height;
      throw err;
    }
    return data;
  },

  // ---- auth ------------------------------------------------------------
  // Backed by the Cloudflare account service (/cloudflare). login and register resolve to
  // { username, token, expires_at }; keep the token and send it to me() / logout().
  async login(username, password) {
    if (USE_MOCK) {
      await delay(200);
      const db = loadMockDb();
      if (!db.users[username] || db.users[username].password !== password) {
        throw new Error('Invalid username or password');
      }
      return { username, token: 'mock-token' };
    }
    return accountRequest('/auth/login', { body: { username, password } });
  },

  async register(username, email, password) {
    if (USE_MOCK) {
      await delay(200);
      const db = loadMockDb();
      if (db.users[username]) {
        throw new Error('Username taken');
      }
      db.users[username] = { email, password };
      saveMockDb(db);
      return { username, token: 'mock-token' };
    }
    return accountRequest('/auth/register', { body: { username, email, password } });
  },

  // Resolves to { username } while the session is valid; rejects with err.status === 401 once it has expired
  // or been signed out elsewhere, and with err.offline when the service can't be reached.
  async me(token) {
    if (USE_MOCK) return { username: 'mock' };
    return accountRequest('/auth/me', { method: 'GET', token });
  },

  async logout(token) {
    if (USE_MOCK) return { ok: true };
    return accountRequest('/auth/logout', { token });
  },

  async logoutEverywhere(token) {
    if (USE_MOCK) return { ok: true };
    return accountRequest('/auth/logout-all', { token, body: {} });
  },

  // -> a fresh { username, token } (every other session is ended)
  async changePassword(token, password, newPassword) {
    if (USE_MOCK) return { username: 'mock', token: 'mock-token' };
    return accountRequest('/auth/password', { token, body: { password, newPassword } });
  },

  async deleteAccount(token, password) {
    if (USE_MOCK) return { ok: true };
    return accountRequest('/auth/delete', { token, body: { password } });
  },

  // ---- settings --------------------------------------------------------------
  // ---- detection mode (Settings > Scanner) ----------------------------------
  // The detectionMode setting itself ('card' | 'corner') goes through getSettings/saveSettings. These two are about the
  // corner model, which only the app can download.
  async getDetection() {
    if (USE_MOCK || IS_WEB) return { mode: 'card', corner_model: { available: false, installed: false, state: 'idle', bytes: 0, total: 0, error: null } };
    // BACKEND: GET /api/detection -> { mode, corner_model: { available, installed, state, bytes, total, error } }
    return request('/detection');
  },

  async downloadCornerModel() {
    if (USE_MOCK || IS_WEB) throw new Error("This version of Binder can't download the corner model");
    // BACKEND: POST /api/detection/corner-model -> the same shape as GET /api/detection (202 while it downloads, 200 when it is there)
    return request('/detection/corner-model', { method: 'POST' });
  },

  async getSettings() {
    if (USE_MOCK) {
      await delay(60);
      return loadMockDb().settings;
    }
    // BACKEND: GET /api/settings
    return request('/settings');
  },

  async saveSettings(settings) {
    if (USE_MOCK) {
      await delay(60);
      const db = loadMockDb();
      db.settings = { ...db.settings, ...settings };
      saveMockDb(db);
      return db.settings;
    }
    // BACKEND: PUT /api/settings {settings}
    return request('/settings', { method: 'PUT', body: JSON.stringify(settings) });
  },
};