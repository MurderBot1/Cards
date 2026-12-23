// The account service's entry point: routes /api/* to the handlers, serves the public share pages (/s/<token>) and public wishlists and tradelists (/<username>/wishlist), adds CORS, and turns an unexpected
// error into a JSON 500. Anything else is served from ./public (see wrangler.jsonc).
import { CORS, withCors } from './cors.js';
import { fail } from './lib.js';
import { onRequestPost as login } from './auth/login.js';
import { onRequestPost as logout } from './auth/logout.js';
import { onRequestGet as me } from './auth/me.js';
import { onRequestPost as register } from './auth/register.js';
import { onChangePassword, onDeleteAccount, onSignOutEverywhere } from './auth/account.js';
import { ensureSchema } from './schema.js';
import { onAddressSuggest } from './addressLookup.js';
import { onBuyerGet, onBuyerSave, onAddressRemove, onMethodRemove } from './buyer.js';
import { onCartClear, onCartGet, onCartSet } from './cart.js';
import { onBrowse, onListingRemove, onListingSave, onMine, onPrices } from './listings.js';
import { onAbandon, onBuyerCancel, onCheckout, onDispute, onLabel, onOrders, onQuote, onReceived, onSales, onSellerRefund, onShip, onSync as onOrderSync, runMaintenance } from './orders.js';
import { onSellerDelete, onSellerGet, onSellerSave, onSellerStripe } from './seller.js';
import { onShippoWebhook, onStripeWebhook } from './webhooks.js';
import { onPublicList, onPublicPage, onPublish, onSharePage, onShareCreate, onShareList, onShareRevoke, onUnpublish, onTradeLists, publicPathOf } from './share.js';
import { onAdminAction, onAdminReports, onReport } from './reports.js';
import { onReview, onSellerReviews } from './reviews.js';
import { onSync } from './sync.js';

const ROUTES = {
  'POST /api/auth/register': register,
  'POST /api/auth/login': login,
  'GET /api/auth/me': me,
  'POST /api/auth/logout': logout,
  'POST /api/auth/logout-all': onSignOutEverywhere,
  'POST /api/auth/password': onChangePassword,
  'POST /api/auth/delete': onDeleteAccount,
  'POST /api/sync': onSync,
  'GET /api/share': onShareList,
  'POST /api/share': onShareCreate,
  'POST /api/share/revoke': onShareRevoke,
  'GET /api/public': onPublicList,
  'GET /api/trade': onTradeLists,
  'POST /api/public': onPublish,
  'POST /api/public/revoke': onUnpublish,
  'GET /api/seller': onSellerGet,
  'POST /api/seller': onSellerSave,
  'POST /api/seller/stripe': onSellerStripe,
  'POST /api/seller/delete': onSellerDelete,
  'GET /api/shop/prices': onPrices,
  'GET /api/shop/listings': onBrowse,
  'GET /api/shop/listings/mine': onMine,
  'POST /api/shop/listing': onListingSave,
  'POST /api/shop/listing/remove': onListingRemove,
  'GET /api/shop/cart': onCartGet,
  'POST /api/shop/cart/set': onCartSet,
  'POST /api/shop/cart/clear': onCartClear,
  'GET /api/shop/buyer': onBuyerGet,
  'POST /api/shop/buyer': onBuyerSave,
  'GET /api/shop/address/suggest': onAddressSuggest,
  'POST /api/shop/buyer/address/remove': onAddressRemove,
  'POST /api/shop/buyer/method/remove': onMethodRemove,
  'POST /api/shop/checkout/quote': onQuote,
  'POST /api/shop/checkout': onCheckout,
  'POST /api/shop/orders/sync': onOrderSync,
  'POST /api/shop/orders/abandon': onAbandon,
  'GET /api/shop/orders': onOrders,
  'POST /api/shop/orders/cancel': onBuyerCancel,
  'POST /api/shop/orders/received': onReceived,
  'POST /api/shop/orders/dispute': onDispute,
  'GET /api/shop/sales': onSales,
  'POST /api/shop/sales/label': onLabel,
  'POST /api/shop/sales/ship': onShip,
  'POST /api/shop/sales/refund': onSellerRefund,
  'POST /api/shop/report': onReport,
  'GET /api/admin/reports': onAdminReports,
  'POST /api/admin/reports/action': onAdminAction,
  'POST /api/shop/review': onReview,
  'GET /api/shop/seller/reviews': onSellerReviews,
  'POST /api/stripe/webhook': onStripeWebhook,
  'POST /api/shippo/webhook': onShippoWebhook,
};
const PATHS = new Set(Object.keys(ROUTES).map((key) => key.split(' ')[1]));

// Branch previews are built without a database (see wrangler.jsonc).
const noDatabase = () => fail('This preview has no account service', 503);

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);
    if (request.method === 'GET' && pathname.startsWith('/s/')) {
      if (!env.DB) return noDatabase();
      try {
        await ensureSchema(env.DB);
        return await onSharePage({ env, token: pathname.slice(3) });
      } catch (err) {
        console.error(err);
        return fail('Something went wrong on the server', 500);
      }
    }
    const publicPage = request.method === 'GET' ? publicPathOf(pathname) : null;
    if (publicPage) {  // /<username>/wishlist and /<username>/tradelist
      if (!env.DB) return noDatabase();
      try {
        await ensureSchema(env.DB);
        return await onPublicPage({ env, ...publicPage });
      } catch (err) {
        console.error(err);
        return fail('Something went wrong on the server', 500);
      }
    }
    // the app's own addresses (/shop, /collection/deck/<id>, /settings/orders, /cart): the same page, which opens where the address says
    if (request.method === 'GET' && env.ASSETS && /^\/(shop|collection|settings|cart)(\/|$)/.test(pathname)) {
      return env.ASSETS.fetch(new Request(new URL('/', request.url), request));
    }
    if (!pathname.startsWith('/api/')) return fail('Not found', 404);
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
    if (!env.DB) return withCors(noDatabase());

    const handler = ROUTES[`${request.method} ${pathname}`];
    if (!handler) return withCors(PATHS.has(pathname) ? fail('Method not allowed', 405) : fail('Not found', 404));
    try {
      await ensureSchema(env.DB);  // creates any missing tables the first time this instance runs
      return withCors(await handler({ request, env }));
    } catch (err) {
      console.error(err);
      return withCors(fail('Something went wrong on the server', 500));
    }
  },

  // The hourly sweep (see "triggers" in wrangler.jsonc): expires unpaid orders, refunds parcels never shipped, pays sellers on
  // hand-tracked orders after 14 days, follows tracking, and retries payouts that failed.
  async scheduled(event, env, ctx) {
    if (!env.DB) return;
    ctx.waitUntil(
      ensureSchema(env.DB)
        .then(() => runMaintenance(env))
        .catch((err) => console.error(err))
    );
  },
};
