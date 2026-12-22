// Collection sync. The app sends the collections that changed on that device; this merges them with the copy stored
// for the account and answers with the merged result (and anything other devices changed since the app's cursor),
// which the app writes back locally. See native/cardstore (sync_state / sync_apply) for the device side.
//
// A collection travels as a "doc":
//   { id, name, kind?: 'deck' | 'tradelist' | 'wishlist', game?, format? (decks), updated, cards: [{id, uid?, name, game, set, rarity, image, condition, quantity, foil?, language?, number?, owned?, commander?, board?, updated}], tomb: {cardId: ms} }
// or, once deleted, { id, deleted: ms }. Times are the device's clock in milliseconds. Merging is last-writer-wins
// per card; removals are kept as tombstones so they win over older copies instead of being resurrected.
import { fail, json, readJsonWithin, sessionUser } from './lib.js';
import { limited } from './rateLimit.js';

export const MAX_DOCS_PER_REQUEST = 90; // D1 allows 100 bound parameters per statement; one is the user id
export const PULL_LIMIT = 40;
const MAX_CARDS = 20000;
const MAX_DOC_BYTES = 1500000;
export const MAX_REQUEST_BYTES = 12 * 1024 * 1024;
export const MAX_ACCOUNT_BYTES = 30 * 1024 * 1024;
export const MAX_ACCOUNT_DOCS = 2000;   // lists, and the small markers left by deleted ones

const encoder = new TextEncoder();
const byteLength = (text) => encoder.encode(text).length;
const CONDITIONS = new Set(['Near Mint', 'Lightly Played', 'Moderately Played', 'Heavily Played', 'Damaged']);
const GAMES = new Set(['mtg', 'pokemon', 'yugioh']);
// What a list is. Only the three that aren't plain collections are written down.
const KINDS = new Set(['deck', 'tradelist', 'wishlist']);

// The game a deck is for and its format (a format belongs to one game); the app and the native store hold the same lists.
export const DECK_FORMATS = {
  mtg: ['standard', 'pioneer', 'modern', 'legacy', 'vintage', 'pauper', 'commander', 'brawl'],
  pokemon: ['standard', 'expanded', 'unlimited'],
  yugioh: ['advanced', 'traditional', 'speed'],
};
const isDeckFormat = (game, format) => Object.hasOwn(DECK_FORMATS, game) && DECK_FORMATS[game].includes(format);

// What a list may hold, by kind (null: no limit). The app enforces the same numbers while a person edits; this is the
// backstop for anything that talks to the Worker directly. A "different card" is a row of the list. The copies of one
// card are checked here as well. (How many lists a person has is only held by the app.)
export const LIMITS = {
  collection: { cards: 10000, perCard: 1000 },
  deck: { cards: 150, perCard: 100 },
  tradelist: { cards: 10000, perCard: null },
  wishlist: { cards: 10000, perCard: null },
};

// A message when a doc holds more than its kind allows, else null.
export function limitMessage(doc) {
  if (doc.deleted !== undefined) return null;
  const kind = doc.kind || 'collection';
  const limits = LIMITS[kind];
  const label = `"${doc.name}": a ${kind}`;
  if (doc.cards.length > limits.cards) return `${label} can hold at most ${limits.cards.toLocaleString('en-US')} different cards`;
  if (limits.perCard !== null && doc.cards.some((c) => c.quantity > limits.perCard)) {
    return `${label} can hold at most ${limits.perCard.toLocaleString('en-US')} copies of one card`;
  }
  return null;
}

// Card pictures are https addresses on the card sites (app/js/cardFields.js has the same list).
const IMAGE_HOSTS = ['cards.scryfall.io', 'errors.scryfall.com', 'images.pokemontcg.io', 'images.scrydex.com', 'images.ygoprodeck.com'];
const safeImage = (v) => {
  const match = typeof v === 'string' && v.length <= 600 ? /^https:\/\/([a-z0-9.-]+)(?:[/?#][^\s"'<>`\\]*)?$/.exec(v) : null;
  return match && IMAGE_HOSTS.includes(match[1]) ? v : '';
};
const isTime = (v) => typeof v === 'number' && Number.isFinite(v) && v >= 0;
const text = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');

// ---- validation -------------------------------------------------------------------------------

function cleanCard(raw) {
  if (!raw || typeof raw !== 'object' || typeof raw.id !== 'string' || !raw.id || raw.id.length > 64) return null;
  if (typeof raw.name !== 'string' || !raw.name || !GAMES.has(raw.game)) return null;
  if (typeof raw.quantity !== 'number' || !Number.isFinite(raw.quantity)) return null;
  const card = {
    id: raw.id,
    name: text(raw.name, 300),
    game: raw.game,
    set: text(raw.set, 100),
    rarity: text(raw.rarity, 100),
    image: safeImage(raw.image),
    condition: CONDITIONS.has(raw.condition) ? raw.condition : 'Near Mint',
    quantity: raw.quantity,
    updated: isTime(raw.updated) ? raw.updated : 1,
  };
  if (typeof raw.uid === 'string' && raw.uid && raw.uid.length <= 200) card.uid = raw.uid;
  // finish, language and collector number: only present when there is something to say
  if (raw.foil === true) card.foil = true;
  if (typeof raw.language === 'string' && raw.language) card.language = raw.language.slice(0, 40);
  if (typeof raw.number === 'string' && raw.number) card.number = raw.number.slice(0, 40);
  // how many copies of a deck card the person has: a whole number of at least 1, never more than the deck needs
  if (Number.isInteger(raw.owned) && raw.owned > 0) card.owned = Math.min(raw.owned, Math.max(0, Math.floor(raw.quantity)));
  if (card.owned === 0) delete card.owned;
  if (raw.commander === true) card.commander = true;   // a deck's commander (or partner)
  if (raw.board === 'side' || raw.board === 'maybe') card.board = raw.board;   // a deck's sideboard or maybeboard (absent: the main deck)
  return card;
}

// A doc from the app (or the database) in canonical form, or null when it isn't one.
export function cleanDoc(raw) {
  if (!raw || typeof raw !== 'object' || typeof raw.id !== 'string' || !raw.id || raw.id.length > 64) return null;
  if (raw.deleted !== undefined) return isTime(raw.deleted) ? { id: raw.id, deleted: raw.deleted } : null;
  if (typeof raw.name !== 'string' || !Array.isArray(raw.cards) || raw.cards.length > MAX_CARDS) return null;
  const cards = [];
  for (const c of raw.cards) {
    const card = cleanCard(c);
    if (!card) return null;
    cards.push(card);
  }
  const tomb = {};
  if (raw.tomb && typeof raw.tomb === 'object') {
    for (const [id, at] of Object.entries(raw.tomb).slice(0, MAX_CARDS)) if (isTime(at)) tomb[id] = at;
  }
  const doc = { id: raw.id, name: text(raw.name, 200) };
  if (KINDS.has(raw.kind)) doc.kind = raw.kind;
  if (raw.kind === 'deck' && isDeckFormat(raw.game, raw.format)) {  // a deck's game and format, only as a matching pair
    doc.game = raw.game;
    doc.format = raw.format;
  }
  doc.updated = isTime(raw.updated) ? raw.updated : 1;
  doc.cards = cards;
  doc.tomb = tomb;
  return doc;
}

// ---- merging ----------------------------------------------------------------------------------

// Merges two versions of the same collection. Pure; the result doesn't depend on which one is `a`.
export function mergeDocs(a, b) {
  const live = [a, b].filter((d) => d.deleted === undefined);
  const deletedAt = Math.max(0, ...[a, b].filter((d) => d.deleted !== undefined).map((d) => d.deleted));
  if (live.length === 0) return { id: a.id, deleted: deletedAt };
  if (live.length === 1 && deletedAt > 0) {
    const [only] = live;
    // deleted after the last edit: stays deleted; edited since: the collection lives on
    return deletedAt >= only.updated ? { id: a.id, deleted: deletedAt } : only;
  }
  if (live.length === 1) return live[0];

  const tomb = { ...a.tomb };
  for (const [id, at] of Object.entries(b.tomb)) tomb[id] = Math.max(tomb[id] ?? 0, at);

  const byId = new Map();
  for (const card of [...a.cards, ...b.cards]) {
    const have = byId.get(card.id);
    // newest wins; on an exact tie the larger quantity does, so the choice doesn't depend on argument order
    if (!have || card.updated > have.updated || (card.updated === have.updated && card.quantity > have.quantity)) {
      byId.set(card.id, card);
    }
  }
  const cards = [...byId.values()].filter((c) => !(tomb[c.id] >= c.updated));
  cards.sort((x, y) => (x.id < y.id ? -1 : 1));
  const newest = a.updated === b.updated ? (a.name <= b.name ? a : b) : a.updated > b.updated ? a : b;
  const updated = Math.max(a.updated, b.updated, ...cards.map((c) => c.updated), ...Object.values(tomb));
  const merged = { id: a.id, name: newest.name };
  const kind = a.kind || b.kind;  // a list never changes kind, so whichever copy knows it
  if (kind) merged.kind = kind;
  // the newer copy's game and format; a copy that has none doesn't wipe out one that does
  const picked = [newest, newest === a ? b : a].find((d) => d.game && d.format);
  if (picked) {
    merged.game = picked.game;
    merged.format = picked.format;
  }
  merged.updated = updated;
  merged.cards = cards;
  merged.tomb = tomb;
  return merged;
}

const same = (x, y) => JSON.stringify(x) === JSON.stringify(y);

// ---- the endpoint -----------------------------------------------------------------------------

const placeholders = (n) => Array.from({ length: n }, () => '?').join(',');

// POST { cursor, collections: [doc], deleted: [{id, at}] }  (Authorization: Bearer <token>)
//   -> { cursor, more, collections: [doc] }
export async function onSync({ request, env }) {
  const user = await sessionUser(env.DB, request);
  if (!user) return fail('Not signed in', 401);
  const slow = await limited(env.DB, user.id, 'cloud:sync');
  if (slow) return slow;
  const body = await readJsonWithin(request, MAX_REQUEST_BYTES);
  if (body === undefined) return fail('That is too much to sync at once', 413);
  if (!body) return fail('Send a JSON body', 400);

  const cursor = isTime(body.cursor) ? body.cursor : 0;
  const incoming = new Map();
  for (const raw of Array.isArray(body.collections) ? body.collections : []) {
    const doc = cleanDoc(raw);
    if (!doc) return fail('One of the collections is not valid', 400);
    const over = limitMessage(doc);
    if (over) return fail(over, 400);
    if (byteLength(JSON.stringify(doc)) > MAX_DOC_BYTES) return fail(`"${doc.name}" is too large to sync`, 413);
    incoming.set(doc.id, incoming.has(doc.id) ? mergeDocs(incoming.get(doc.id), doc) : doc);
  }
  for (const raw of Array.isArray(body.deleted) ? body.deleted : []) {
    const doc = cleanDoc({ id: raw && raw.id, deleted: raw && raw.at });
    if (!doc) continue;
    incoming.set(doc.id, incoming.has(doc.id) ? mergeDocs(incoming.get(doc.id), doc) : doc);
  }
  if (incoming.size > MAX_DOCS_PER_REQUEST) return fail(`Send at most ${MAX_DOCS_PER_REQUEST} collections per request`, 400);

  const db = env.DB;
  const stored = new Map();
  const storedBytes = new Map();
  if (incoming.size > 0) {
    const ids = [...incoming.keys()];
    const rows = await db
      .prepare(`SELECT id, doc FROM sync_docs WHERE user_id = ? AND id IN (${placeholders(ids.length)})`)
      .bind(user.id, ...ids)
      .all();
    for (const row of rows.results) {
      storedBytes.set(row.id, byteLength(row.doc));
      const doc = cleanDoc(JSON.parse(row.doc));
      if (doc) stored.set(row.id, doc);
    }
  }

  // what other devices changed since this one last looked (read before our own writes land)
  const pulled = await db
    .prepare('SELECT id, doc, server_updated FROM sync_docs WHERE user_id = ? AND server_updated > ? ORDER BY server_updated LIMIT ?')
    .bind(user.id, cursor, PULL_LIMIT + 1)
    .all();
  const more = pulled.results.length > PULL_LIMIT;
  const pulledRows = pulled.results.slice(0, PULL_LIMIT);

  const merged = new Map();
  const changed = [];
  for (const [id, doc] of incoming) {
    const have = stored.get(id);
    const result = have ? mergeDocs(have, doc) : doc;
    merged.set(id, result);
    if (!have || !same(have, result)) changed.push(result);
  }

  // two copies that fit can merge into one that doesn't, and many lists add up: check what would be written
  if (changed.length > 0) {
    const used = await db.prepare('SELECT COUNT(*) AS n, COALESCE(SUM(length(CAST(doc AS BLOB))), 0) AS bytes FROM sync_docs WHERE user_id = ?').bind(user.id).first();
    let bytes = used.bytes;
    let added = 0;
    for (const doc of changed) {
      const size = byteLength(JSON.stringify(doc));
      const before = storedBytes.get(doc.id) || 0;
      if (doc.deleted === undefined && size > before && (size > MAX_DOC_BYTES || doc.cards.length > MAX_CARDS)) return fail(`"${doc.name}" is too large to sync`, 413);
      bytes += size - before;
      if (!storedBytes.has(doc.id)) added++;
    }
    // an account over the limit can still shrink or delete
    if ((bytes > used.bytes && bytes > MAX_ACCOUNT_BYTES) || (added > 0 && used.n + added > MAX_ACCOUNT_DOCS)) {
      return fail('Your account has no room left to sync: delete some lists', 413);
    }
  }

  let nextCursor = cursor;
  if (changed.length > 0) {
    const last = await db.prepare('SELECT MAX(server_updated) AS m FROM sync_docs WHERE user_id = ?').bind(user.id).first();
    // every doc gets its own, increasing stamp, so a cursor (and paging by it) never splits docs that share one
    const first = Math.max(Date.now(), (last && last.m ? last.m : 0) + 1);
    const payload = JSON.stringify(changed.map((doc, i) => ({ id: doc.id, doc: JSON.stringify(doc), su: first + i })));
    await db
      .prepare(
        "INSERT INTO sync_docs (user_id, id, doc, server_updated) SELECT ?1, json_extract(value, '$.id'), json_extract(value, '$.doc'), json_extract(value, '$.su') " +
          'FROM json_each(?2) WHERE true ON CONFLICT(user_id, id) DO UPDATE SET doc = excluded.doc, server_updated = excluded.server_updated'
      )
      .bind(user.id, payload)
      .run();
    if (!more) nextCursor = first + changed.length - 1;
  }

  const out = new Map(merged);
  for (const row of pulledRows) {
    nextCursor = Math.max(nextCursor, row.server_updated);
    if (out.has(row.id)) continue;
    const doc = cleanDoc(JSON.parse(row.doc));
    if (doc) out.set(row.id, doc);
  }
  return json({ cursor: nextCursor, more, collections: [...out.values()] });
}
