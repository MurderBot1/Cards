/**
 * router.js
 * The website's addresses, so a reload (or a link) opens the same page:
 *   /shop                       the Shop tab
 *   /collection                 the Collection tab (its lists)
 *   /collection/<kind>/<id>     one list open: <kind> is collection, deck, tradelist or wishlist
 *   /settings                   Settings, and /settings/<page> for one of its pages (account, selling, orders, ...)
 *   /cart                       the cart
 * The app and the Worker both answer every one of these with the same page. These are pure functions (no history calls), so they
 * can be tested; app.js does the pushing and the popstate handling.
 */
const KINDS = ['collection', 'deck', 'tradelist', 'wishlist'];
const TABS = ['shop', 'collection', 'settings', 'cart'];

/** { tab, kind, id, section } for an address's path; anything it does not know is the Shop. */
export function parseRoute(pathname) {
  const parts = String(pathname || '/').split('/').filter(Boolean).map((p) => {
    try { return decodeURIComponent(p); } catch (e) { return p; }
  });
  const tab = TABS.includes(parts[0]) ? parts[0] : 'shop';
  const route = { tab, kind: '', id: '', section: '' };
  if (tab === 'collection' && KINDS.includes(parts[1]) && parts[2]) { route.kind = parts[1]; route.id = parts[2]; }
  if (tab === 'settings' && parts[1]) route.section = parts[1];
  return route;
}

/** The path for a place in the app: the inverse of parseRoute. */
export function buildPath({ tab = 'shop', kind = '', id = '', section = '' } = {}) {
  if (tab === 'collection' && kind && id) return `/collection/${encodeURIComponent(kind)}/${encodeURIComponent(id)}`;
  if (tab === 'settings' && section) return `/settings/${encodeURIComponent(section)}`;
  return TABS.includes(tab) ? `/${tab}` : '/shop';
}
