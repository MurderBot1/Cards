// Seller registration (the first step of the shop). A signed-in person gives their full legal name, address and phone and
// says how they want to be paid; that profile is theirs alone (nothing here is ever shown to anyone else, on a public page or in a
// listing, and none of it is logged). Payments go through Stripe and PayPal/Venmo: card and bank details are typed into
// their pages, never into Binder, so the only payment data kept here is Stripe's account id and the Venmo/PayPal reference
// the seller gave for being paid.
//   GET  /api/seller              -> { seller: null | {...}, payments: { stripe, stripeProblem, paypal } }
//   POST /api/seller              { legalName, phone, address: {line1, line2?, city, region, postal, country},
//                                   payout?: { kind: 'stripe' | 'venmo' | 'paypal', ref? } }   (register or update) -> same as GET
//   POST /api/seller/stripe       -> { url }   Stripe's own pages where the seller gives their ID and bank/debit card
//   POST /api/seller/delete       -> { ok, stripe: 'deleted' | 'kept' | 'none' }   remove the profile
import { confirmPassword, fail, json, readJson, sessionUser } from './lib.js';
import { cleanSeller } from './sellerInput.js';
import { paypalConfig } from './paypal.js';
import { limited } from './rateLimit.js';
import { sellerBlocked } from './reports.js';
import { stripeCall, stripeConfig } from './stripe.js';

const origin = (request) => new URL(request.url).origin;

// The seller's Stripe account is an Accounts v2 connected account (Stripe no longer recommends v1 for new platforms). This platform
// has Stripe-managed risk, so Stripe must be the losses collector, and Stripe only allows that with a "merchant" configuration (a
// "recipient" configuration only allows the platform as losses collector). The seller gets no Stripe dashboard, Stripe's hosted pages
// collect the ID check and the payout account, and the platform pays Stripe's fees.
export const ACCOUNT_REQUEST_VERSION = 'v6';

export function accountBody(row, email, userId) {
  return {
    contact_email: email,
    display_name: row.legal_name,
    identity: { country: row.country },
    dashboard: 'none',
    defaults: { responsibilities: { fees_collector: 'application', losses_collector: 'stripe' } },
    configuration: { merchant: { capabilities: { card_payments: { requested: true } } } },
    metadata: { binder_user: String(userId) },
  };
}

export async function sellerRow(db, userId) {
  return db.prepare('SELECT * FROM sellers WHERE user_id = ?').bind(userId).first();
}

// What Stripe says about the seller's account, or { account: false } before they have one, or { account: true, unknown: true }
// when Stripe can't be asked right now.
async function stripeState(env, row) {
  if (!row.stripe_account) return { account: false };
  try {
    // Stripe wants array-style `include[0]=...` here (and exposes `requirements` and the merchant configuration only when asked)
    const acct = await stripeCall(env, 'GET', `/v2/core/accounts/${encodeURIComponent(row.stripe_account)}?include[0]=configuration.merchant&include[1]=requirements`);
    const caps = (acct.configuration && acct.configuration.merchant && acct.configuration.merchant.capabilities) || {};
    const payouts = caps.stripe_balance && caps.stripe_balance.payouts;
    const payoutsEnabled = !!payouts && payouts.status === 'active';
    const due = acct.requirements && Array.isArray(acct.requirements.entries) ? acct.requirements.entries.length : 0;
    const detailsSubmitted = payoutsEnabled || (!!caps.card_payments && caps.card_payments.status === 'active') || (!!payouts && due === 0);
    return { account: true, detailsSubmitted, payoutsEnabled, due };
  } catch {
    return { account: true, unknown: true };
  }
}

export function paymentsOut(env) {
  const stripe = stripeConfig(env);
  return { stripe: stripe.configured, stripeTest: stripe.test, stripeProblem: stripe.configured ? '' : stripe.problem, paypal: paypalConfig(env).configured };
}

/**
 * Whether this seller can have listings and take orders right now: { ok } or { ok: false, reason } with a message the seller
 * can act on. A Stripe seller is asked about live (payouts enabled); a Venmo/PayPal seller needs PayPal switched on.
 */
export async function sellerCanSell(env, row) {
  if (!row) return { ok: false, reason: 'Register as a seller first (Settings)' };
  if (await sellerBlocked(env.DB, row.user_id)) return { ok: false, reason: 'This seller account has been suspended' };
  if (row.payout_kind === 'stripe') {
    const state = await stripeState(env, row);
    if (!state.account) return { ok: false, reason: 'Finish payout setup with Stripe first (Settings)' };
    if (state.unknown) return { ok: false, reason: "Couldn't check your Stripe account just now, try again in a moment" };
    if (!state.payoutsEnabled) return { ok: false, reason: 'Stripe still needs details from you before you can be paid (Settings)' };
    return { ok: true };
  }
  if (!paypalConfig(env).configured) return { ok: false, reason: 'PayPal and Venmo payouts are not switched on yet: choose Stripe payouts in Settings' };
  return { ok: true };
}

async function sellerOut(env, row) {
  const stripe = row.payout_kind === 'stripe' ? await stripeState(env, row) : null;
  return {
    legalName: row.legal_name,
    phone: row.phone,
    address: { line1: row.addr_line1, line2: row.addr_line2, city: row.city, region: row.region, postal: row.postal, country: row.country },
    payout: { kind: row.payout_kind, ref: row.payout_ref },
    stripe,
    // ready to sell: paid through Stripe once Stripe says payouts are enabled, or through Venmo/PayPal with the reference given
    ready: row.payout_kind === 'stripe' ? !!(stripe && stripe.payoutsEnabled) : paypalConfig(env).configured,
  };
}

async function respond(env, db, userId) {
  const row = await sellerRow(db, userId);
  return json({ seller: row ? await sellerOut(env, row) : null, payments: paymentsOut(env) });
}

export async function onSellerGet({ request, env }) {
  const user = await sessionUser(env.DB, request);
  if (!user) return fail('Not signed in', 401);
  return respond(env, env.DB, user.id);
}

export async function onSellerSave({ request, env }) {
  const user = await sessionUser(env.DB, request);
  if (!user) return fail('Not signed in', 401);
  const slow = await limited(env.DB, user.id, 'seller:save');
  if (slow) return slow;
  const body = await readJson(request);
  const { seller, error } = cleanSeller(body);
  if (error) return fail(error, 400);
  // moving where the money goes takes the password: a stolen session token alone must not redirect payouts
  const before = await sellerRow(env.DB, user.id);
  const redirects = before ? before.payout_kind !== seller.payout.kind || before.payout_ref !== seller.payout.ref : seller.payout.kind !== 'stripe';
  if (redirects) {
    const refused = await confirmPassword(env.DB, request, user, body && body.password);
    if (refused) return refused;
  }
  const now = Date.now();
  const a = seller.address;
  await env.DB
    .prepare(
      'INSERT INTO sellers (user_id, legal_name, phone, addr_line1, addr_line2, city, region, postal, country, payout_kind, payout_ref, created_at, updated_at) ' +
        'VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?12) ' +
        'ON CONFLICT(user_id) DO UPDATE SET legal_name = excluded.legal_name, phone = excluded.phone, addr_line1 = excluded.addr_line1, ' +
        'addr_line2 = excluded.addr_line2, city = excluded.city, region = excluded.region, postal = excluded.postal, country = excluded.country, ' +
        'payout_kind = excluded.payout_kind, payout_ref = excluded.payout_ref, updated_at = excluded.updated_at'
    )
    .bind(user.id, seller.legalName, seller.phone, a.line1, a.line2, a.city, a.region, a.postal, a.country, seller.payout.kind, seller.payout.ref, now)
    .run();
  return respond(env, env.DB, user.id);
}

export async function onSellerStripe({ request, env }) {
  const user = await sessionUser(env.DB, request);
  if (!user) return fail('Not signed in', 401);
  const slow = await limited(env.DB, user.id, 'seller:stripe');
  if (slow) return slow;
  const row = await sellerRow(env.DB, user.id);
  if (!row) return fail('Register as a seller first', 404);
  // Stripe's pages are where the bank or debit card is entered and changed, so the link to them takes the password too
  const refused = await confirmPassword(env.DB, request, user, ((await readJson(request)) || {}).password);
  if (refused) return refused;
  const config = stripeConfig(env);
  if (!config.configured) return fail(`Payments aren't available yet: ${config.problem}`, 503);
  try {
    let account = row.stripe_account;
    if (!account) {
      const mine = await env.DB.prepare('SELECT email FROM users WHERE id = ?').bind(user.id).first();
      const created = await stripeCall(env, 'POST', '/v2/core/accounts', accountBody(row, mine ? mine.email : '', user.id), {
        // the key covers the profile version and the request shape (bump ACCOUNT_REQUEST_VERSION if the request changes):
        // Stripe refuses a reused key whose parameters differ
        idempotencyKey: `binder-seller-${user.id}-${ACCOUNT_REQUEST_VERSION}-${row.updated_at}`,
      });
      account = created.id;
      await env.DB.prepare('UPDATE sellers SET stripe_account = ?, updated_at = ? WHERE user_id = ?').bind(account, Date.now(), user.id).run();
    }
    // no `configurations`: Stripe answers that field is unknown for this API version, and the account's own configuration decides what is collected
    const link = await stripeCall(env, 'POST', '/v2/core/account_links', {
      account,
      use_case: {
        type: 'account_onboarding',
        account_onboarding: {
          refresh_url: `${origin(request)}/?seller=refresh`,
          return_url: `${origin(request)}/?seller=return`,
        },
      },
    });
    return json({ url: link.url });
  } catch (err) {
    return fail(err.message || 'Stripe could not be reached', err.status || 502);
  }
}

export async function onSellerDelete({ request, env }) {
  const user = await sessionUser(env.DB, request);
  if (!user) return fail('Not signed in', 401);
  const slow = await limited(env.DB, user.id, 'seller:delete');
  if (slow) return slow;
  const refused = await confirmPassword(env.DB, request, user, ((await readJson(request)) || {}).password);
  if (refused) return refused;
  const row = await sellerRow(env.DB, user.id);
  const open = await env.DB.prepare("SELECT COUNT(*) AS n FROM order_groups WHERE seller_id = ? AND status IN ('pending', 'awaiting_shipment', 'shipped', 'delivered', 'paying', 'refunding')").bind(user.id).first();
  if (open && open.n > 0) return fail('You still have orders to ship or be paid for: finish those first', 409);
  await env.DB.prepare("UPDATE listings SET status = 'removed', updated_at = ? WHERE seller_id = ?").bind(Math.floor(Date.now() / 1000), user.id).run();
  let stripe = 'none';
  if (row && row.stripe_account) {
    stripe = 'kept';
    try {
      await stripeCall(env, 'POST', `/v2/core/accounts/${encodeURIComponent(row.stripe_account)}/close`, { applied_configurations: ['merchant'] });
      stripe = 'deleted';
    } catch { /* it stays in Stripe; the profile here goes either way */ }
  }
  await env.DB.prepare('DELETE FROM sellers WHERE user_id = ?').bind(user.id).run();
  return json({ ok: true, stripe });
}
