// Orders: from a cart to money in a seller's hands.
//
//   buyer:   POST /api/shop/checkout/quote   { address? }                       -> what it would cost, by seller (shipping quoted)
//            POST /api/shop/checkout         { address?, provider? }            -> { orderId, url }   pay on Stripe's page; nothing is reserved until it is paid
//            POST /api/shop/orders/sync      { orderId, ... }                   -> { order }          after paying (or to check on it)
//            POST /api/shop/orders/abandon   { orderId }                        -> { ok }             came back without paying
//            GET  /api/shop/orders                                              -> { orders }
//            POST /api/shop/orders/cancel    { groupId }                        -> { ok }             before it ships: full refund
//            POST /api/shop/orders/received  { groupId }                        -> { ok }             "it arrived": pays the seller
//            POST /api/shop/orders/dispute   { groupId }                        -> { ok }             "it has not arrived": holds the payout
//   seller:  GET  /api/shop/sales                                               -> { sales }          what to ship
//            POST /api/shop/sales/label     { groupId }                        -> { sale }           buy the label through Shippo
//            POST /api/shop/sales/ship      { groupId, carrier, trackingNumber } -> { sale }         tracking typed by hand
//            POST /api/shop/sales/refund    { groupId }                        -> { ok }
//
// The money: the buyer pays Binder (one Stripe payment for the whole cart; the card is typed on Stripe's page, with its own
// "save my payment info" box). Binder holds it, and when a seller's parcel is DELIVERED (the carrier says so, or the buyer taps
// "received", or 14 days pass on a hand-tracked order) it pays that seller the item price minus Binder's fee (and, when the seller
// posted it themselves, the shipping the buyer paid). A parcel that is never shipped is refunded after 10 days, as is one
// with a Binder label that the carrier has not scanned 10 days after it was bought (the label is voided).
// A hand-typed tracking number only counts when the carrier shows it going to the buyer's postal code and first scanned after
// the payment (with Shippo on); new sellers wait a few days after delivery; holds.js lists what stops a payout.
import { addressOf, buyerRow, saveAddress } from './buyer.js';
import { loadCart } from './cart.js';
import { ADMIN_RELEASED, BUYER_CONFIRMED, HOLD_NOT_RECEIVED, HOLD_SUSPENDED, HOLD_UNVERIFIED, fileOrderReport, isHeld } from './holds.js';
import { fail, json, readJson, sessionUser } from './lib.js';
import { NEW_SELLER_BUYERS, NEW_SELLER_WAIT_SECONDS, MANUAL_RELEASE_SECONDS, ORDER_HOLD_SECONDS, UNSHIPPED_REFUND_SECONDS, UNSCANNED_LABEL_SECONDS, feeCents, feePercent, labelCapCents, newId, nowSeconds } from './money.js';
import { capturePayPalOrder, createPayPalOrder, paypalConfig, paypalOrderState, payoutToSeller, refundPayPalCapture } from './paypal.js';
import { limited, takeHit } from './rateLimit.js';
import { sellerBlocked } from './reports.js';
import { canBeReviewed } from './reviews.js';
import { paymentsOut, sellerCanSell, sellerRow } from './seller.js';
import { buyLabel, neverScanned, quoteShipping, registerTracking, shippoCarrierToken, shippoConfigured, trackingLink, trackingStatus, verifyTracking, voidLabel } from './shipping.js';
import { cardImage, cleanShipTo, cleanTracking } from './shopInput.js';
import { stripeCall, stripeConfig } from './stripe.js';

const origin = (request) => new URL(request.url).origin;

// ---- pricing a cart -------------------------------------------------------------------------------------------------------

/**
 * Turns the buyer's cart into one group per seller with shipping quoted: { address, groups, itemsCents, shippingCents,
 * totalCents, problems }. `problems` are things that stop checkout (sold out, a seller who can't be paid right now).
 */
async function priceCart(env, user, body) {
  const buyer = await buyerRow(env.DB, user.id);
  let address;
  if (body && body.address) {
    const checked = cleanShipTo(body.address);
    if (checked.error) return { error: checked.error, status: 400 };
    address = checked.address;
  } else {
    address = addressOf(buyer);
  }
  if (!address) return { error: 'Add your shipping address first', status: 400 };
  const lines = await loadCart(env.DB, user.id);
  if (!lines.length) return { error: 'Your cart is empty', status: 400 };

  const problems = [];
  const bySeller = new Map();
  for (const l of lines) {
    const name = l.listing ? l.listing.name : 'A card';
    if (!l.listing || l.available <= 0) { problems.push(`${name} is no longer for sale: remove it from your cart`); continue; }
    if (l.qty > l.available) { problems.push(`Only ${l.available} of ${name} left (you have ${l.qty} in your cart)`); continue; }
    const g = bySeller.get(l.sellerId) || { sellerId: l.sellerId, seller: l.listing.seller, lines: [], itemsCents: 0, cardCount: 0 };
    g.lines.push({ listing: l.listing, qty: l.qty });
    g.itemsCents += l.qty * l.listing.priceCents;
    g.cardCount += l.qty;
    bySeller.set(l.sellerId, g);
  }
  const groups = [...bySeller.values()];
  await Promise.all(
    groups.map(async (g) => {
      g.row = await sellerRow(env.DB, g.sellerId);
      const can = await sellerCanSell(env, g.row);
      if (!can.ok) { problems.push(`${g.seller} can't take orders right now`); g.blocked = true; return; }
      g.shipping = await quoteShipping(env, { seller: g.row, to: address, cardCount: g.cardCount });
    })
  );
  const ok = groups.filter((g) => !g.blocked);
  const itemsCents = ok.reduce((n, g) => n + g.itemsCents, 0);
  const shippingCents = ok.reduce((n, g) => n + g.shipping.cents, 0);
  return { address, buyer, groups, itemsCents, shippingCents, totalCents: itemsCents + shippingCents, problems };
}

const quoteOut = (priced) => ({
  address: priced.address,
  groups: priced.groups.map((g) => ({
    seller: g.seller, itemsCents: g.itemsCents, cardCount: g.cardCount,
    shippingCents: g.shipping ? g.shipping.cents : 0, shippingService: g.shipping ? g.shipping.service : '', shippingMode: g.shipping ? g.shipping.mode : '',
    lines: g.lines.map((l) => ({ name: l.listing.name, qty: l.qty, priceCents: l.listing.priceCents })),
  })),
  itemsCents: priced.itemsCents, shippingCents: priced.shippingCents, totalCents: priced.totalCents, problems: priced.problems,
});

export async function onQuote({ request, env }) {
  const user = await sessionUser(env.DB, request);
  if (!user) return fail('Sign in to check out', 401);
  const slow = await limited(env.DB, user.id, 'checkout:quote');
  if (slow) return slow;
  const priced = await priceCart(env, user, (await readJson(request)) || {});
  if (priced.error) return fail(priced.error, priced.status);
  return json({ ...quoteOut(priced), payments: paymentsOut(env) });
}

// ---- checkout -------------------------------------------------------------------------------------------------------------

/** Gives up on an unpaid order (its cards were never taken off sale, so there is nothing to put back). True when this call cancelled it. */
export async function cancelOrder(env, orderId, flag) {
  const res = await env.DB.prepare("UPDATE orders SET status = 'cancelled', flag = ?, updated_at = ? WHERE id = ? AND status = 'pending'").bind(flag || '', nowSeconds(), orderId).run();
  if (res.meta.changes !== 1) return false;
  await env.DB.prepare("UPDATE order_groups SET status = 'cancelled', updated_at = ? WHERE order_id = ?").bind(nowSeconds(), orderId).run();
  return true;
}

async function stripeCustomer(env, user, buyer) {
  if (buyer && buyer.stripe_customer) return buyer.stripe_customer;
  const mine = await env.DB.prepare('SELECT email FROM users WHERE id = ?').bind(user.id).first();
  const created = await stripeCall(env, 'POST', '/v1/customers', { email: mine ? mine.email : undefined, name: user.username, metadata: { binder_user: String(user.id) } }, { idempotencyKey: `binder-customer-${user.id}` });
  await env.DB.prepare('UPDATE buyers SET stripe_customer = ? WHERE user_id = ?').bind(created.id, user.id).run();
  return created.id;
}

const lineName = (l) => `${l.name}${l.set || l.set_code ? ` (${l.set || l.set_code}${l.number ? ` ${l.number}` : ''})` : ''} - ${l.condition}${l.foil ? ' - Foil' : ''}`.slice(0, 240);

export async function onCheckout({ request, env }) {
  const user = await sessionUser(env.DB, request);
  if (!user) return fail('Sign in to check out', 401);
  const slow = await limited(env.DB, user.id, 'checkout:create');
  if (slow) return slow;
  const body = (await readJson(request)) || {};
  const provider = body.provider === 'paypal' ? 'paypal' : 'stripe';
  if (provider === 'stripe' && !stripeConfig(env).configured) return fail(`Payments aren't available yet: ${stripeConfig(env).problem}`, 503);
  if (provider === 'paypal' && !paypalConfig(env).configured) return fail(`Payments aren't available yet: ${paypalConfig(env).problem}`, 503);

  const priced = await priceCart(env, user, body);
  if (priced.error) return fail(priced.error, priced.status);
  if (priced.problems.length) return fail(priced.problems[0], 409);
  if (provider === 'paypal' && priced.groups.some((g) => g.row.payout_kind === 'stripe')) {
    return fail('PayPal payments can only buy from sellers who are paid through PayPal or Venmo: pay by card instead', 409);
  }
  const { address, groups } = priced;
  if (body.address) await saveAddress(env.DB, user.id, address);  // the address used is remembered for next time

  // nothing is taken off the listings here: the cards stay for sale and in the cart until the payment goes through (finalizePaid)
  const at = nowSeconds();
  const orderId = newId('ord_');
  const percent = feePercent(env);
  const statements = [
    env.DB
      .prepare("INSERT INTO orders (id, buyer_id, status, provider, items_cents, shipping_cents, total_cents, ship_name, ship_phone, ship_line1, ship_line2, ship_city, ship_region, ship_postal, ship_country, created_at, updated_at, expires_at) VALUES (?, ?, 'pending', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
      .bind(orderId, user.id, provider, priced.itemsCents, priced.shippingCents, priced.totalCents, address.name, address.phone, address.line1, address.line2, address.city, address.region, address.postal, address.country, at, at, at + ORDER_HOLD_SECONDS),
  ];
  for (const g of groups) {
    g.id = newId('grp_');
    statements.push(
      env.DB
        .prepare("INSERT INTO order_groups (id, order_id, seller_id, status, items_cents, shipping_cents, fee_cents, card_count, ship_mode, ship_service, created_at, updated_at) VALUES (?, ?, ?, 'pending', ?, ?, ?, ?, ?, ?, ?, ?)")
        .bind(g.id, orderId, g.sellerId, g.itemsCents, g.shipping.cents, feeCents(g.itemsCents, percent), g.cardCount, g.shipping.mode, g.shipping.service, at, at)
    );
    // where the parcel was quoted from: a label is bought from the same place, whatever the seller changes later
    statements.push(
      env.DB
        .prepare('INSERT INTO order_ship_from (group_id, legal_name, phone, addr_line1, addr_line2, city, region, postal, country) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .bind(g.id, g.row.legal_name, g.row.phone, g.row.addr_line1, g.row.addr_line2, g.row.city, g.row.region, g.row.postal, g.row.country)
    );
    for (const l of g.lines) {
      statements.push(
        env.DB
          .prepare('INSERT INTO order_lines (id, order_id, group_id, listing_id, name, set_code, number, image, condition, foil, language, qty, price_cents) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
          .bind(newId('lin_'), orderId, g.id, l.listing.id, l.listing.name, l.listing.set, l.listing.number, l.listing.image, l.listing.condition, l.listing.foil ? 1 : 0, l.listing.language, l.qty, l.listing.priceCents)
      );
    }
  }
  await env.DB.batch(statements);

  try {
    const base = origin(request);
    let session;
    if (provider === 'stripe') {
      const customer = await stripeCustomer(env, user, await buyerRow(env.DB, user.id));
      const items = [];
      for (const g of groups) {
        for (const l of g.lines) {
          items.push({ quantity: l.qty, price_data: { currency: 'usd', unit_amount: l.listing.priceCents, product_data: { name: lineName(l.listing), description: `Sold by ${g.seller}` } } });
        }
        if (g.shipping.cents > 0) items.push({ quantity: 1, price_data: { currency: 'usd', unit_amount: g.shipping.cents, product_data: { name: `Shipping from ${g.seller}`, description: g.shipping.service } } });
      }
      const created = await stripeCall(
        env,
        'POST',
        '/v1/checkout/sessions',
        {
          mode: 'payment',
          customer,
          line_items: items,
          // cards (with Apple Pay / Google Pay) only: no delayed methods, whose money arrives days after the checkout closes
          payment_method_types: ['card'],
          // Stripe's own "save my payment info" box, so a buyer chooses on the payment page whether to keep the card
          saved_payment_method_options: { payment_method_save: 'enabled' },
          client_reference_id: orderId,
          metadata: { order_id: orderId },
          payment_intent_data: {
            transfer_group: orderId,
            metadata: { order_id: orderId },
            shipping: { name: address.name, phone: address.phone || undefined, address: { line1: address.line1, line2: address.line2 || undefined, city: address.city, state: address.region, postal_code: address.postal, country: address.country } },
          },
          expires_at: at + 31 * 60,
          success_url: `${base}/?checkout=success&order=${orderId}&session_id={CHECKOUT_SESSION_ID}`,
          cancel_url: `${base}/?checkout=cancel&order=${orderId}`,
        },
        { idempotencyKey: `binder-order-${orderId}` }
      );
      session = { id: created.id, url: created.url };
    } else {
      session = await createPayPalOrder(env, { orderId, itemsCents: priced.itemsCents, shippingCents: priced.shippingCents, shipTo: address, returnUrl: `${base}/?checkout=success&order=${orderId}`, cancelUrl: `${base}/?checkout=cancel&order=${orderId}` });
    }
    await env.DB.prepare('UPDATE orders SET provider_ref = ?, checkout_url = ?, updated_at = ? WHERE id = ?').bind(session.id, session.url, nowSeconds(), orderId).run();
    return json({ orderId, url: session.url });
  } catch (err) {
    await cancelOrder(env, orderId, 'payment_setup_failed');
    return fail(err.message || 'The payment page could not be started', err.status || 502);
  }
}

// ---- paid, abandoned, expired ------------------------------------------------------------------------------------------------

async function orderRow(db, id) {
  return db.prepare('SELECT * FROM orders WHERE id = ?').bind(id).first();
}

/**
 * The money arrived. Moves a pending order to paid exactly once (a webhook and the buyer's return can both get here), clears the
 * bought lines from the buyer's cart, and refunds at once a payment that arrived after the order was given up on.
 */
export async function finalizePaid(env, order, { paymentRef, chargeRef }) {
  const at = nowSeconds();
  const res = await env.DB.prepare("UPDATE orders SET status = 'paid', paid_at = ?, payment_ref = ?, charge_ref = ?, updated_at = ? WHERE id = ? AND status = 'pending'").bind(at, paymentRef || '', chargeRef || '', at, order.id).run();
  if (res.meta.changes === 1) {
    // the cards come off sale now, and only now. If someone else's payment got there first the money goes straight back.
    const lines = (await env.DB.prepare('SELECT listing_id, qty FROM order_lines WHERE order_id = ?').bind(order.id).all()).results;
    const taken = [];
    for (const l of lines) {
      const took = await env.DB.prepare("UPDATE listings SET quantity = quantity - ?, status = CASE WHEN quantity - ? <= 0 THEN 'sold' ELSE status END, updated_at = ? WHERE id = ? AND status = 'active' AND quantity >= ?").bind(l.qty, l.qty, at, l.listing_id, l.qty).run();
      if (took.meta.changes !== 1) {
        for (const t of taken) await env.DB.prepare("UPDATE listings SET quantity = quantity + ?, status = CASE WHEN status = 'sold' THEN 'active' ELSE status END, updated_at = ? WHERE id = ?").bind(t.qty, at, t.listing_id).run();
        await env.DB.prepare("UPDATE orders SET status = 'cancelled', flag = 'refund_due_sold_out', payment_ref = ?, charge_ref = ?, updated_at = ? WHERE id = ?").bind(paymentRef || '', chargeRef || '', at, order.id).run();
        await env.DB.prepare("UPDATE order_groups SET status = 'cancelled', updated_at = ? WHERE order_id = ?").bind(at, order.id).run();
        await refundCancelled(env, order.id);
        return 'refunded_sold_out';
      }
      taken.push(l);
    }
    await env.DB.prepare("UPDATE order_groups SET status = 'awaiting_shipment', updated_at = ? WHERE order_id = ? AND status = 'pending'").bind(at, order.id).run();
    await env.DB.prepare('DELETE FROM cart_items WHERE user_id = ? AND listing_id IN (SELECT listing_id FROM order_lines WHERE order_id = ?)').bind(order.buyer_id, order.id).run();
    return 'paid';
  }
  const now = await orderRow(env.DB, order.id);
  if (now.status === 'cancelled') {
    // the buyer paid after the order was cancelled (the page was left open): give the money back
    await env.DB.prepare("UPDATE orders SET payment_ref = ?, charge_ref = ?, flag = 'refund_due_late', updated_at = ? WHERE id = ? AND status = 'cancelled' AND payment_ref = ''").bind(paymentRef || '', chargeRef || '', at, order.id).run();
    await refundCancelled(env, order.id);
    return 'refunded_late';
  }
  return 'already';
}

// A cancelled order that holds money is flagged 'refund_due_*' until the provider confirms the refund; the sweep repeats it.
const REFUNDS_DUE = {
  refund_due_sold_out: { done: 'sold_out_refunded', key: 'binder-soldout' },
  refund_due_late: { done: 'late_payment_refunded', key: 'binder-late' },
};

const alreadyRefunded = (err) => err.stripeCode === 'charge_already_refunded' || err.providerIssue === 'CAPTURE_FULLY_REFUNDED';

async function refundCancelled(env, orderId) {
  const order = await orderRow(env.DB, orderId);
  const due = order && order.status === 'cancelled' && REFUNDS_DUE[order.flag];
  if (!due) return false;
  try {
    await refundMoney(env, order, order.total_cents, `${due.key}-${order.id}`, order.id);
  } catch (err) {
    if (!alreadyRefunded(err)) {
      console.error(`refund of cancelled order ${order.id} is still due: ${err.message}`);
      await env.DB.prepare('UPDATE orders SET updated_at = ? WHERE id = ?').bind(nowSeconds(), order.id).run();
      return false;
    }
  }
  await env.DB.prepare('UPDATE orders SET flag = ?, updated_at = ? WHERE id = ? AND flag = ?').bind(due.done, nowSeconds(), order.id, order.flag).run();
  return true;
}

/** The provider no longer knows the payment at all, so there is nothing to wait for. */
export const providerForgot = (err) => (err.stripeStatus || err.providerStatus) === 404;

/**
 * Asks the payment provider about an order and acts on the answer. Throws when the provider could not be asked, so a caller
 * that wants to give up on the order knows it must not. Returns 'open' (the buyer can still pay), 'processing' (checkout is
 * finished but the money is not confirmed either way: never cancel) or 'done' (nothing left to wait for).
 * A cancelled order with no payment recorded is looked at too, so that money that arrived after all goes back.
 */
export async function checkOrder(env, order, { paypalApproved = false } = {}) {
  const late = order.status === 'cancelled' && !order.payment_ref;
  if (!order.provider_ref || (order.status !== 'pending' && !late)) return 'done';
  if (order.provider === 'stripe') {
    const session = await stripeCall(env, 'GET', `/v1/checkout/sessions/${encodeURIComponent(order.provider_ref)}?expand[0]=payment_intent`);
    const pi = session.payment_intent && typeof session.payment_intent === 'object' ? session.payment_intent : { id: session.payment_intent };
    if (session.payment_status === 'paid' || session.payment_status === 'no_payment_required') {
      await finalizePaid(env, order, { paymentRef: pi.id, chargeRef: typeof pi.latest_charge === 'string' ? pi.latest_charge : (pi.latest_charge && pi.latest_charge.id) || '' });
      return 'done';
    }
    if (session.status === 'expired') { await cancelOrder(env, order.id, 'expired'); return 'done'; }
    if (session.status !== 'complete') return 'open';
    if (pi.status !== 'canceled' && pi.status !== 'requires_payment_method') return 'processing';
    await cancelOrder(env, order.id, 'payment_failed');
    return 'done';
  }
  // PayPal takes money only when we capture, which only happens while the order is pending
  if (order.provider !== 'paypal' || late) return 'done';
  let result;
  if (paypalApproved) result = await capturePayPalOrder(env, order.provider_ref, order.id);
  else result = await paypalOrderState(env, order.provider_ref);   // was a capture made whose answer we lost?
  if (result.completed) { await finalizePaid(env, order, { paymentRef: result.captureId, chargeRef: result.captureId }); return 'done'; }
  return result.pending ? 'processing' : 'open';
}

/** checkOrder for a person waiting on the answer: trouble leaves the order as it was. Returns the fresh order row. */
export async function syncOrder(env, order, options) {
  try {
    await checkOrder(env, order, options);
  } catch { /* the provider could not be asked just now: the order stays as it was and is looked at again later */ }
  return orderRow(env.DB, order.id);
}

/** Gives up on a pending order, but only once the provider confirms that no money is on its way. True when this call cancelled it. */
async function giveUp(env, order, flag) {
  try {
    const state = await checkOrder(env, order);
    if (state === 'processing') return false;
    if (state === 'open' && order.provider === 'stripe') await stripeCall(env, 'POST', `/v1/checkout/sessions/${encodeURIComponent(order.provider_ref)}/expire`, {});
  } catch (err) {
    if (!providerForgot(err)) return false;
  }
  return cancelOrder(env, order.id, flag);
}

async function ownOrder(env, user, orderId) {
  const order = typeof orderId === 'string' ? await orderRow(env.DB, orderId) : null;
  return order && order.buyer_id === user.id ? order : null;
}

export async function onSync({ request, env }) {
  const user = await sessionUser(env.DB, request);
  if (!user) return fail('Not signed in', 401);
  const slow = await limited(env.DB, user.id, 'order:sync');
  if (slow) return slow;
  const body = (await readJson(request)) || {};
  const order = await ownOrder(env, user, body.orderId);
  if (!order) return fail('That order was not found', 404);
  const fresh = await syncOrder(env, order, { paypalApproved: body.paypalApproved === true });
  return json({ order: (await ordersOut(env, [fresh]))[0] });
}

export async function onAbandon({ request, env }) {
  const user = await sessionUser(env.DB, request);
  if (!user) return fail('Not signed in', 401);
  const slow = await limited(env.DB, user.id, 'order:sync');
  if (slow) return slow;
  const body = (await readJson(request)) || {};
  const order = await ownOrder(env, user, body.orderId);
  if (!order) return fail('That order was not found', 404);
  if (order.status === 'pending') await giveUp(env, order, 'abandoned');   // unless it was paid after all
  return json({ ok: true, order: (await ordersOut(env, [await orderRow(env.DB, order.id)]))[0] });
}

// ---- reading orders -------------------------------------------------------------------------------------------------------

async function ordersOut(env, orders) {
  if (!orders.length) return [];
  const ids = orders.map((o) => o.id);
  const marks = ids.map(() => '?').join(',');
  const groups = (await env.DB.prepare(`SELECT g.*, u.username FROM order_groups g JOIN users u ON u.id = g.seller_id WHERE g.order_id IN (${marks}) ORDER BY g.created_at`).bind(...ids).all()).results;
  const lines = (await env.DB.prepare(`SELECT * FROM order_lines WHERE order_id IN (${marks})`).bind(...ids).all()).results;
  const gm = groups.map(() => '?').join(',');
  const reviews = groups.length ? (await env.DB.prepare(`SELECT group_id, rating, comment FROM reviews WHERE group_id IN (${gm})`).bind(...groups.map((g) => g.id)).all()).results : [];
  for (const g of groups) g.review = reviews.find((r) => r.group_id === g.id) || null;
  return orders.map((o) => ({
    id: o.id, status: o.status, provider: o.provider, flag: o.flag,
    itemsCents: o.items_cents, shippingCents: o.shipping_cents, totalCents: o.total_cents,
    shipTo: { name: o.ship_name, line1: o.ship_line1, line2: o.ship_line2, city: o.ship_city, region: o.ship_region, postal: o.ship_postal, country: o.ship_country },
    createdAt: o.created_at, paidAt: o.paid_at,
    groups: groups.filter((g) => g.order_id === o.id).map((g) => groupOut(g, lines.filter((l) => l.group_id === g.id), { forBuyer: true })),
  }));
}

function groupOut(row, lines, { forBuyer }) {
  // 'paying' and 'refunding' are internal claims held while money moves: the apps only know the settled names
  const g = { ...row, status: row.status === 'paying' ? 'delivered' : row.status === 'refunding' ? 'refunded' : row.status };
  return {
    id: g.id, seller: g.username, status: g.status, itemsCents: g.items_cents, shippingCents: g.shipping_cents, cardCount: g.card_count,
    shipMode: g.ship_mode, shipService: g.ship_service, carrier: g.carrier, trackingNumber: g.tracking_number,
    trackingUrl: g.tracking_url, labelUrl: forBuyer ? '' : g.label_url, trackingStatus: g.tracking_status, trackingMode: g.tracking_mode,
    shippedAt: g.shipped_at, deliveredAt: g.delivered_at, hold: isHeld(g.hold), disputed: !!(g.hold & HOLD_NOT_RECEIVED), refundedCents: g.refunded_cents,
    payoutCents: g.status === 'paid_out' ? g.payout_cents : payoutFor(g), paidOutAt: g.paid_out_at,
    lines: lines.map((l) => ({ name: l.name, set: l.set_code, number: l.number, image: cardImage(l.image), condition: l.condition, foil: !!l.foil, qty: l.qty, priceCents: l.price_cents })),
    canCancel: forBuyer && g.status === 'awaiting_shipment' && (g.tracking_mode === '' || g.updated_at < nowSeconds() - STALE_CLAIM_SECONDS),
    canConfirm: forBuyer && (g.status === 'shipped' || (g.status === 'delivered' && !!(g.hold & HOLD_NOT_RECEIVED))),
    canDispute: forBuyer && (g.status === 'shipped' || g.status === 'delivered') && !(g.hold & HOLD_NOT_RECEIVED),
    ...(forBuyer ? { review: g.review ? { rating: g.review.rating, comment: g.review.comment } : null, canReview: !g.review && canBeReviewed(g) } : {}),
  };
}

// While a label is being bought ('buying') or an unshipped sale is being refunded ('refunding'), tracking_mode is a claim on the
// sale, so the two can't overlap. A claim this old was left behind by a request that died, and a refund may take it over.
const STALE_CLAIM_SECONDS = 10 * 60;

/** What the seller gets for a group: the items minus Binder's fee, plus the shipping if the seller posted it themselves. */
export function payoutFor(g) {
  return Math.max(0, g.items_cents - g.fee_cents + (g.tracking_mode === 'manual' ? g.shipping_cents : 0));
}

export async function onOrders({ request, env }) {
  const user = await sessionUser(env.DB, request);
  if (!user) return fail('Not signed in', 401);
  // Someone who paid in the system browser (the apps) and came back by hand: ask the payment provider about their recent unpaid
  // checkouts, so a payment that went through shows up now. Unpaid orders themselves are never shown.
  const at = nowSeconds();
  const open = (await env.DB.prepare("SELECT * FROM orders WHERE buyer_id = ? AND status = 'pending' AND expires_at > ? ORDER BY created_at DESC LIMIT 3").bind(user.id, at).all()).results;
  // past the limit the list is still shown; the providers just aren't asked again
  if (open.length && !(await takeHit(env.DB, user.id, 'order:sync'))) for (const o of open) await syncOrder(env, o);
  const rows = (await env.DB.prepare("SELECT * FROM orders WHERE buyer_id = ? AND status NOT IN ('cancelled', 'pending') ORDER BY created_at DESC LIMIT 50").bind(user.id).all()).results;
  const orders = await ordersOut(env, rows);
  return json({ orders });
}

export async function onSales({ request, env }) {
  const user = await sessionUser(env.DB, request);
  if (!user) return fail('Not signed in', 401);
  return json({ sales: await salesFor(env, user.id) });
}

async function salesFor(env, sellerId, groupId) {
  const groups = (await env.DB
    .prepare(`SELECT g.*, u.username, o.ship_name, o.ship_phone, o.ship_line1, o.ship_line2, o.ship_city, o.ship_region, o.ship_postal, o.ship_country, o.paid_at, o.id AS oid FROM order_groups g JOIN orders o ON o.id = g.order_id JOIN users u ON u.id = o.buyer_id WHERE g.seller_id = ? AND g.status NOT IN ('pending', 'cancelled')${groupId ? ' AND g.id = ?' : ''} ORDER BY g.created_at DESC LIMIT 100`)
    .bind(...(groupId ? [sellerId, groupId] : [sellerId]))
    .all()).results;
  if (!groups.length) return [];
  const marks = groups.map(() => '?').join(',');
  const isNew = await newSeller(env.DB, sellerId);   // a new seller is paid a few days after delivery, not at once
  const lines = (await env.DB.prepare(`SELECT * FROM order_lines WHERE group_id IN (${marks})`).bind(...groups.map((g) => g.id)).all()).results;
  return groups.map((g) => ({
    ...groupOut({ ...g, username: g.username }, lines.filter((l) => l.group_id === g.id), { forBuyer: false }),
    buyer: g.username,
    shipTo: { name: g.ship_name, phone: g.ship_phone, line1: g.ship_line1, line2: g.ship_line2, city: g.ship_city, region: g.ship_region, postal: g.ship_postal, country: g.ship_country },
    // for the payout date the app shows: the wait releasePayout applies, and when a hand-tracked parcel is paid at the latest
    payoutWait: isNew && !(g.hold & (BUYER_CONFIRMED | ADMIN_RELEASED)) ? NEW_SELLER_WAIT_SECONDS : 0, releaseAt: g.release_at,
    orderId: g.oid, paidAt: g.paid_at, canShip: g.status === 'awaiting_shipment', canRefund: ['awaiting_shipment', 'shipped', 'delivered', 'paid_out'].includes(g.status) && g.refunded_cents === 0,
  }));
}

// ---- refunds --------------------------------------------------------------------------------------------------------------

async function refundMoney(env, order, cents, key, groupId) {
  if (order.provider === 'paypal') return refundPayPalCapture(env, order.charge_ref, cents, key);
  return stripeCall(env, 'POST', '/v1/refunds', { payment_intent: order.payment_ref, amount: cents, reason: 'requested_by_customer', metadata: { order_id: order.id, group_id: groupId || '' } }, { idempotencyKey: key });
}

// Moving money for a group: the group is first claimed ('refunding' or 'paying') with a guarded UPDATE, so only one refund or
// payout can ever be in flight for it. A call that certainly moved nothing gives the claim back; when we can't know (timeout,
// 5xx, the Worker dying) the claim stays, and the hourly sweep repeats the same call with the same idempotency key.
const CLAIM_RETRY_AFTER_SECONDS = 10 * 60;
const CLAIM_RETRY_UNTIL_SECONDS = 23 * 3600;    // Stripe forgets idempotency keys after 24 hours: older claims are left for the owner

/** True when the provider certainly did nothing: payments are off, or it turned the request down. */
function definitelyRefused(err) {
  if (err.notSent) return true;
  const s = err.providerStatus || err.stripeStatus;
  return s >= 400 && s < 500 && s !== 409 && s !== 429 && err.stripeType !== 'idempotency_error';
}

/** The status a 'refunding' group was claimed from (each step leaves its own timestamp). */
function statusBeforeClaim(g) {
  if (g.paid_out_at) return 'paid_out';
  if (g.delivered_at) return 'delivered';
  if (g.shipped_at) return 'shipped';
  return 'awaiting_shipment';
}

async function claimGroup(db, id, from, to, extra = '') {
  const res = await db.prepare(`UPDATE order_groups SET status = ?, updated_at = ? WHERE id = ? AND status = ?${extra}`).bind(to, nowSeconds(), id, from).run();
  return res.meta.changes === 1;
}

/**
 * Refunds one seller's part of an order to the buyer (the items and the shipping). If the seller was already paid, that transfer is
 * reversed first. Cards that never shipped go back on sale. Returns { ok } or { error, conflict? }.
 */
export async function refundGroup(env, group, { reason }) {
  const order = await orderRow(env.DB, group.order_id);
  if (!order || order.status !== 'paid') return { error: 'That order has not been paid' };
  if (['refunded', 'cancelled', 'pending'].includes(group.status)) return { error: 'That part of the order is already settled' };
  if (group.status === 'refunding' || group.status === 'paying') return { error: 'A payment for this order is still being processed: try again shortly', conflict: true };
  if (group.items_cents + group.shipping_cents - group.refunded_cents <= 0) return { error: 'There is nothing left to refund' };
  if (group.status === 'paid_out' && !group.payout_ref.startsWith('tr_')) return { error: "This seller was already paid through PayPal and that can't be taken back: contact them" };
  // an unshipped sale: take it away from the label buyer first (a claim left by a request that died goes stale)
  if (group.status === 'awaiting_shipment') {
    const claim = await env.DB
      .prepare("UPDATE order_groups SET tracking_mode = 'refunding', updated_at = ? WHERE id = ? AND status = 'awaiting_shipment' AND (tracking_mode = '' OR (tracking_mode IN ('buying', 'refunding') AND updated_at < ?))")
      .bind(nowSeconds(), group.id, nowSeconds() - STALE_CLAIM_SECONDS)
      .run();
    if (claim.meta.changes !== 1) return { error: 'This order is being shipped or refunded right now: try again in a few minutes', busy: true };
  }
  if (!(await claimGroup(env.DB, group.id, group.status, 'refunding'))) {
    await releaseLabelClaim(env.DB, group.id);
    return { error: 'That order just changed: refresh and try again', conflict: true };
  }
  return finishRefund(env, order, group, group.status, reason);
}

const releaseLabelClaim = (db, groupId) => db.prepare("UPDATE order_groups SET tracking_mode = '' WHERE id = ? AND tracking_mode = 'refunding'").bind(groupId).run();

/** Moves the money for a group this caller has claimed as 'refunding' and settles it. `from` is the status it was claimed from. */
async function finishRefund(env, order, group, from, reason) {
  const cents = group.items_cents + group.shipping_cents - group.refunded_cents;
  let reversed = false;
  try {
    if (from === 'paid_out') {
      // the same parameters every time (no reason in them), so a repeat replays under the same idempotency key
      await stripeCall(env, 'POST', `/v1/transfers/${encodeURIComponent(group.payout_ref)}/reversals`, { amount: group.payout_cents, metadata: { group_id: group.id } }, { idempotencyKey: `binder-reverse-${group.id}` });
      reversed = true;
    }
    await refundMoney(env, order, cents, `binder-refund-${group.id}`, group.id);
  } catch (err) {
    if (definitelyRefused(err)) {
      await claimGroup(env.DB, group.id, 'refunding', from);
      await releaseLabelClaim(env.DB, group.id);
    } else console.error(`refund of ${group.id} (${reason}) left as 'refunding': ${err.message}${reversed ? ' (transfer already reversed)' : ''}`);
    return { error: err.message || "The refund didn't go through" };
  }
  const at = nowSeconds();
  const settled = await env.DB.prepare("UPDATE order_groups SET status = 'refunded', refunded_cents = ?, hold = 0, updated_at = ? WHERE id = ? AND status = 'refunding'").bind(cents, at, group.id).run();
  if (settled.meta.changes !== 1) return { ok: true };   // somebody else settled it (and restocked)
  if (from === 'awaiting_shipment' || from === 'shipped') await voidLabels(env, group.id);
  if (from === 'awaiting_shipment') {
    await releaseLabelClaim(env.DB, group.id);
    const lines = await env.DB.prepare('SELECT listing_id, qty FROM order_lines WHERE group_id = ?').bind(group.id).all();
    for (const l of lines.results) await env.DB.prepare("UPDATE listings SET quantity = quantity + ?, status = CASE WHEN status = 'sold' THEN 'active' ELSE status END, updated_at = ? WHERE id = ?").bind(l.qty, at, l.listing_id).run();
  }
  const open = await env.DB.prepare("SELECT COUNT(*) AS n FROM order_groups WHERE order_id = ? AND status NOT IN ('refunded', 'cancelled')").bind(order.id).first();
  if (open.n === 0) await env.DB.prepare("UPDATE orders SET status = 'refunded', updated_at = ? WHERE id = ?").bind(at, order.id).run();
  return { ok: true };
}

async function myGroup(env, groupId, column, userId) {
  const g = typeof groupId === 'string' ? await env.DB.prepare('SELECT * FROM order_groups WHERE id = ?').bind(groupId).first() : null;
  if (!g) return null;
  if (column === 'seller') return g.seller_id === userId ? g : null;
  const order = await orderRow(env.DB, g.order_id);
  return order && order.buyer_id === userId ? g : null;
}

export async function onBuyerCancel({ request, env }) {
  const user = await sessionUser(env.DB, request);
  if (!user) return fail('Not signed in', 401);
  const group = await myGroup(env, ((await readJson(request)) || {}).groupId, 'buyer', user.id);
  if (!group) return fail('That order was not found', 404);
  if (group.status !== 'awaiting_shipment') return fail("It has already shipped, so it can't be cancelled: ask the seller for a refund", 409);
  const done = await refundGroup(env, group, { reason: 'buyer_cancelled' });
  return done.error ? fail(done.error, done.conflict || done.busy ? 409 : 502) : json({ ok: true });
}

export async function onSellerRefund({ request, env }) {
  const user = await sessionUser(env.DB, request);
  if (!user) return fail('Not signed in', 401);
  const group = await myGroup(env, ((await readJson(request)) || {}).groupId, 'seller', user.id);
  if (!group) return fail('That sale was not found', 404);
  const done = await refundGroup(env, group, { reason: 'seller_refunded' });
  return done.error ? fail(done.error, 409) : json({ ok: true });
}

// ---- shipping and delivery ----------------------------------------------------------------------------------------------

async function askVoid(env, transactionId) {
  const status = await voidLabel(env, transactionId);
  if (status === 'void_refused') console.error(`Shippo would not refund label ${transactionId}`);
  await env.DB.prepare('UPDATE shipping_labels SET status = ?, updated_at = ? WHERE transaction_id = ?').bind(status, nowSeconds(), transactionId).run();
}

/** A sale that will not be shipped: get the label money back. Whatever can't be asked now is repeated by the sweep. */
export async function voidLabels(env, groupId) {
  await env.DB.prepare("UPDATE shipping_labels SET status = 'void_due', updated_at = ? WHERE group_id = ? AND status = 'bought'").bind(nowSeconds(), groupId).run();
  const rows = (await env.DB.prepare("SELECT transaction_id FROM shipping_labels WHERE group_id = ? AND status = 'void_due'").bind(groupId).all()).results;
  for (const r of rows) await askVoid(env, r.transaction_id);
}

async function shippedGroup(env, groupId) {
  return env.DB.prepare(`SELECT g.*, o.ship_name, o.ship_phone, o.ship_line1, o.ship_line2, o.ship_city, o.ship_region, o.ship_postal, o.ship_country FROM order_groups g JOIN orders o ON o.id = g.order_id WHERE g.id = ?`).bind(groupId).first();
}

export async function onLabel({ request, env }) {
  const user = await sessionUser(env.DB, request);
  if (!user) return fail('Not signed in', 401);
  const group = await myGroup(env, ((await readJson(request)) || {}).groupId, 'seller', user.id);
  if (!group) return fail('That sale was not found', 404);
  // claim it first, so a double tap can't buy two labels
  const claim = await env.DB.prepare("UPDATE order_groups SET tracking_mode = 'buying', updated_at = ? WHERE id = ? AND status = 'awaiting_shipment' AND tracking_mode = ''").bind(nowSeconds(), group.id).run();
  if (claim.meta.changes !== 1) return fail('That order is not waiting to be shipped', 409);
  try {
    const full = await shippedGroup(env, group.id);
    const from = await env.DB.prepare('SELECT * FROM order_ship_from WHERE group_id = ?').bind(group.id).first();
    const label = await buyLabel(env, {
      seller: from || (await sellerRow(env.DB, user.id)),   // orders from before the snapshot use the profile
      maxCents: labelCapCents(group.shipping_cents),
      to: { name: full.ship_name, phone: full.ship_phone, line1: full.ship_line1, line2: full.ship_line2, city: full.ship_city, region: full.ship_region, postal: full.ship_postal, country: full.ship_country },
      cardCount: group.card_count,
      metadata: group.id,
    });
    const at = nowSeconds();
    if (label.transactionId) await env.DB.prepare("INSERT OR IGNORE INTO shipping_labels (transaction_id, group_id, status, updated_at) VALUES (?, ?, 'bought', ?)").bind(label.transactionId, group.id, at).run();
    const saved = await env.DB
      .prepare("UPDATE order_groups SET status = 'shipped', tracking_mode = 'shippo', carrier = ?, tracking_number = ?, tracking_url = ?, label_url = ?, label_cost_cents = ?, ship_service = ?, shipped_at = ?, tracking_status = 'PRE_TRANSIT', updated_at = ? WHERE id = ? AND status = 'awaiting_shipment' AND tracking_mode = 'buying'")
      .bind(label.carrier, label.trackingNumber, label.trackingUrl || trackingLink(label.carrier, label.trackingNumber), label.labelUrl, label.labelCostCents, label.service, at, at, group.id)
      .run();
    if (saved.meta.changes !== 1) {
      // the sale was settled while Shippo was working: don't bring it back, and ask for the label money back
      console.error(`Unused shipping label for group ${group.id}: ${label.carrier} ${label.trackingNumber}`);
      await voidLabels(env, group.id);
      await env.DB.prepare("UPDATE order_groups SET tracking_mode = '' WHERE id = ? AND tracking_mode = 'buying'").bind(group.id).run();
      return fail('That order is no longer waiting to be shipped, so do not use the label', 409);
    }
  } catch (err) {
    await env.DB.prepare("UPDATE order_groups SET tracking_mode = '' WHERE id = ? AND tracking_mode = 'buying'").bind(group.id).run();
    return fail(err.message || "The label couldn't be bought", 502);
  }
  return json({ sale: (await salesFor(env, user.id, group.id))[0] });
}

export async function onShip({ request, env }) {
  const user = await sessionUser(env.DB, request);
  if (!user) return fail('Not signed in', 401);
  const body = (await readJson(request)) || {};
  const group = await myGroup(env, body.groupId, 'seller', user.id);
  if (!group) return fail('That sale was not found', 404);
  const checked = cleanTracking(body);
  if (checked.error) return fail(checked.error, 400);
  const { carrier, trackingNumber } = checked.tracking;
  const at = nowSeconds();
  const res = await env.DB
    .prepare("UPDATE order_groups SET status = 'shipped', tracking_mode = 'manual', carrier = ?, tracking_number = ?, tracking_url = ?, shipped_at = ?, release_at = ?, tracking_status = 'PRE_TRANSIT', updated_at = ? WHERE id = ? AND status = 'awaiting_shipment' AND tracking_mode = ''")
    .bind(carrier, trackingNumber, trackingLink(carrier, trackingNumber), at, at + MANUAL_RELEASE_SECONDS, at, group.id)
    .run();
  if (res.meta.changes !== 1) return fail('That order is not waiting to be shipped', 409);
  await registerTracking(env, carrier, trackingNumber, group.id);   // if Shippo follows that carrier it will tell us when it is delivered
  return json({ sale: (await salesFor(env, user.id, group.id))[0] });
}

/** A parcel arrived. Marks it delivered and pays the seller. */
export async function markDelivered(env, group, source) {
  const at = nowSeconds();
  const res = await env.DB.prepare("UPDATE order_groups SET status = 'delivered', delivered_at = ?, tracking_status = 'DELIVERED', updated_at = ? WHERE id = ? AND status = 'shipped'").bind(at, at, group.id).run();
  if (res.meta.changes !== 1) return { changed: false };
  const paid = await releasePayout(env, group.id);
  return { changed: true, source, ...paid };
}

export async function onReceived({ request, env }) {
  const user = await sessionUser(env.DB, request);
  if (!user) return fail('Not signed in', 401);
  const group = await myGroup(env, ((await readJson(request)) || {}).groupId, 'buyer', user.id);
  if (!group) return fail('That order was not found', 404);
  if (group.status !== 'shipped' && group.status !== 'delivered') return fail('That order has not shipped yet', 409);
  // the buyer's word ends their own "not received" and a tracking number that did not check out; other holds stay
  await env.DB.prepare('UPDATE order_groups SET hold = (hold & ~?) | ?, updated_at = ? WHERE id = ?').bind(HOLD_NOT_RECEIVED | HOLD_UNVERIFIED, BUYER_CONFIRMED, nowSeconds(), group.id).run();
  await env.DB.prepare("UPDATE reports SET status = 'dismissed', action = 'buyer-received', handled_at = ? WHERE status = 'open' AND kind = 'order' AND target = ? AND reason != 'seller_suspended'").bind(nowSeconds(), group.id).run();
  if (group.status === 'delivered') await releasePayout(env, group.id);
  else if (!(await markDelivered(env, group, 'buyer')).changed) return fail('That order just changed: refresh and check it', 409);   // e.g. the seller refunded it just now
  return json({ ok: true });
}

/** "It has not arrived": holds the seller's payout until the buyer says it did, or an admin decides. */
export async function onDispute({ request, env }) {
  const user = await sessionUser(env.DB, request);
  if (!user) return fail('Not signed in', 401);
  const group = await myGroup(env, ((await readJson(request)) || {}).groupId, 'buyer', user.id);
  if (!group) return fail('That order was not found', 404);
  const res = await env.DB.prepare("UPDATE order_groups SET hold = (hold | ?) & ~?, updated_at = ? WHERE id = ? AND status IN ('shipped', 'delivered')").bind(HOLD_NOT_RECEIVED, BUYER_CONFIRMED, nowSeconds(), group.id).run();
  if (res.meta.changes !== 1) return fail(group.status === 'paid_out' ? 'The seller has already been paid: report the seller so Binder can look into it' : "That order can't be reported as not received", 409);
  await fileOrderReport(env.DB, group.id, 'not_received', 'The buyer says the parcel has not arrived.');
  return json({ ok: true });
}

/** A seller is new until orders from a few different buyers have been paid out to them. */
async function newSeller(db, sellerId) {
  const row = await db.prepare("SELECT COUNT(DISTINCT o.buyer_id) AS n FROM order_groups g JOIN orders o ON o.id = g.order_id WHERE g.seller_id = ? AND g.status = 'paid_out'").bind(sellerId).first();
  return row.n < NEW_SELLER_BUYERS;
}

const groupForPayout = (db, groupId) => db.prepare('SELECT g.*, o.charge_ref, o.payment_ref, o.provider, o.flag, o.id AS oid FROM order_groups g JOIN orders o ON o.id = g.order_id WHERE g.id = ?').bind(groupId).first();

/**
 * The buyer's money went back from outside Binder (the Stripe dashboard) after the seller was paid: takes the transfer back.
 * { ok } when there is nothing left with the seller, { flag } when it can't be taken back and an admin must look, { retry } when the
 * outcome isn't known (the same idempotency key as finishRefund, so asking again never reverses twice).
 */
export async function reversePayout(env, group) {
  if (!group.payout_cents) return { ok: true };
  if (!group.payout_ref.startsWith('tr_')) return { flag: true };
  try {
    await stripeCall(env, 'POST', `/v1/transfers/${encodeURIComponent(group.payout_ref)}/reversals`, { amount: group.payout_cents, metadata: { group_id: group.id } }, { idempotencyKey: `binder-reverse-${group.id}` });
    return { ok: true };
  } catch (err) {
    console.error(`reversal of ${group.id} failed: ${err.providerMessage || err.message}`);
    return definitelyRefused(err) ? { flag: true } : { retry: true };
  }
}

/** Pays the seller for a delivered group. Safe to call again: a payment that went through is never repeated. */
export async function releasePayout(env, groupId) {
  const group = await groupForPayout(env.DB, groupId);
  if (!group || group.status !== 'delivered') return { paid: false };
  if (group.refunded_cents > 0) return { paid: false, reason: 'refunded' };
  if (isHeld(group.hold) || group.flag === 'disputed') return { paid: false, reason: 'on hold' };
  if (!(group.hold & ADMIN_RELEASED) && (await sellerBlocked(env.DB, group.seller_id))) {
    await env.DB.prepare('UPDATE order_groups SET hold = hold | ? WHERE id = ?').bind(HOLD_SUSPENDED, group.id).run();
    return { paid: false, reason: 'on hold' };
  }
  if (!(group.hold & (BUYER_CONFIRMED | ADMIN_RELEASED)) && group.delivered_at > nowSeconds() - NEW_SELLER_WAIT_SECONDS && (await newSeller(env.DB, group.seller_id))) {
    return { paid: false, reason: 'new seller wait' };
  }
  if (!(await claimGroup(env.DB, group.id, 'delivered', 'paying', ' AND (hold & 15) = 0'))) return { paid: false };
  return finishPayout(env, group);
}

/** Pays the seller for a group this caller has claimed as 'paying'. `resume`: an earlier attempt's outcome is unknown. */
async function finishPayout(env, group, { resume = false } = {}) {
  const cents = payoutFor(group);
  let ref = 'none';
  let kind = '';
  try {
    if (cents > 0) {
      const seller = await sellerRow(env.DB, group.seller_id);
      const cannot = (message) => Object.assign(new Error(message), { notSent: true });
      if (!seller) throw cannot('The seller profile is gone');
      kind = seller.payout_kind;
      if (kind === 'stripe') {
        if (!seller.stripe_account) throw cannot('The seller has no Stripe account');
        const transfer = await stripeCall(env, 'POST', '/v1/transfers', { amount: cents, currency: 'usd', destination: seller.stripe_account, transfer_group: group.oid, source_transaction: group.provider === 'stripe' && group.charge_ref ? group.charge_ref : undefined, metadata: { order_id: group.oid, group_id: group.id } }, { idempotencyKey: `binder-payout-${group.id}` });
        ref = transfer.id;
      } else {
        ref = (await payoutToSeller(env, { groupId: group.id, kind, ref: seller.payout_ref, cents, note: 'Binder sale' })) || 'paypal';
      }
    }
  } catch (err) {
    // PayPal turns a repeated batch down, so on a repeat its "no" doesn't mean the first attempt failed
    if (definitelyRefused(err) && !(resume && kind !== 'stripe')) await claimGroup(env.DB, group.id, 'paying', 'delivered');
    else console.error(`payout of ${group.id} left as 'paying': ${err.message}`);
    return { paid: false, reason: err.message || 'payout failed' };
  }
  await env.DB.prepare("UPDATE order_groups SET status = 'paid_out', payout_cents = ?, payout_ref = ?, paid_out_at = ?, updated_at = ? WHERE id = ? AND status = 'paying'").bind(cents, ref, nowSeconds(), nowSeconds(), group.id).run();
  return { paid: true, cents };
}

/** Repeats money calls whose outcome was never learned (see the claim notes above). */
async function resumeClaims(env, at) {
  const stuck = (await env.DB.prepare("SELECT id, status FROM order_groups WHERE status IN ('paying', 'refunding') AND updated_at < ? AND updated_at > ? ORDER BY updated_at LIMIT 10").bind(at - CLAIM_RETRY_AFTER_SECONDS, at - CLAIM_RETRY_UNTIL_SECONDS).all()).results;
  for (const s of stuck) {
    const group = await groupForPayout(env.DB, s.id);
    if (!group || group.status !== s.status) continue;
    if (group.status === 'paying' && (isHeld(group.hold) || group.flag === 'disputed')) continue;   // never pay into a dispute
    if (group.status === 'paying') await finishPayout(env, group, { resume: true });
    else await finishRefund(env, await orderRow(env.DB, group.order_id), group, statusBeforeClaim(group), 'retry');
  }
}

const UNVERIFIED_NOTES = {
  wrong_destination: 'The tracking number goes to a different postal code than the buyer\'s.',
  too_old: 'The carrier scanned this tracking number before the order was paid.',
  unverified: 'The carrier gives nothing that shows this tracking number is the buyer\'s parcel.',
};

/** Checks a hand-typed tracking number against this order (see shipping.js checkTrack). */
async function verifyGroup(env, group) {
  const order = await orderRow(env.DB, group.order_id);
  return verifyTracking(env, group.carrier, group.tracking_number, { postal: order.ship_postal, country: order.ship_country, paidAt: order.paid_at });
}

async function holdUnverified(env, group, verdict) {
  const res = await env.DB.prepare("UPDATE order_groups SET hold = hold | ?, updated_at = ? WHERE id = ? AND status = 'shipped'").bind(HOLD_UNVERIFIED, nowSeconds(), group.id).run();
  if (res.meta.changes === 1) await fileOrderReport(env.DB, group.id, `tracking_${verdict}`, UNVERIFIED_NOTES[verdict]);
}

/** A carrier update for a shipped group: delivered pays the seller; a parcel coming back puts the payout on hold. */
export async function applyTracking(env, group, status) {
  if (!status) return { changed: false };
  await env.DB.prepare('UPDATE order_groups SET tracking_status = ?, updated_at = ? WHERE id = ? AND status = ?').bind(status, nowSeconds(), group.id, group.status).run();
  if (status === 'DELIVERED') {
    if (group.tracking_mode === 'manual') {
      // the seller typed this number: "delivered" means nothing until it is shown to be this buyer's parcel
      const verdict = shippoConfigured(env) ? await verifyGroup(env, group) : 'unavailable';
      if (verdict === 'wrong_destination' || verdict === 'too_old') { await holdUnverified(env, group, verdict); return { changed: true, held: true }; }
      if (verdict !== 'ok') return { changed: false };
    }
    return markDelivered(env, group, 'tracking');
  }
  if ((status === 'RETURNED' || status === 'FAILURE') && group.status === 'shipped') {
    await env.DB.prepare('UPDATE order_groups SET hold = hold | 1 WHERE id = ?').bind(group.id).run();
    return { changed: true, held: true };
  }
  return { changed: false };
}

// ---- the hourly sweep -------------------------------------------------------------------------------------------------------

/** Everything that happens on a clock: expiring unpaid orders, refunding unshipped ones, auto-pay of hand-tracked orders, tracking polls, payout retries. */
export async function runMaintenance(env) {
  const at = nowSeconds();
  const report = { expired: 0, autoRefunded: 0, autoReleased: 0, polled: 0, retried: 0 };
  await resumeClaims(env, at);
  const stale = (await env.DB.prepare("SELECT * FROM orders WHERE status = 'pending' AND expires_at < ? LIMIT 50").bind(at).all()).results;
  for (const order of stale) {
    if (await giveUp(env, order, 'expired')) report.expired++;
    // still pending: the payment is on its way, or the provider could not be asked. Look again in an hour.
    else await env.DB.prepare("UPDATE orders SET expires_at = ? WHERE id = ? AND status = 'pending'").bind(at + 3600, order.id).run();
  }
  const due = (await env.DB.prepare("SELECT id FROM orders WHERE status = 'cancelled' AND flag IN ('refund_due_sold_out', 'refund_due_late') ORDER BY updated_at LIMIT 10").all()).results;
  for (const o of due) if (await refundCancelled(env, o.id)) report.retried++;
  const unshipped = (await env.DB.prepare("SELECT g.* FROM order_groups g JOIN orders o ON o.id = g.order_id WHERE g.status = 'awaiting_shipment' AND o.paid_at < ? LIMIT 25").bind(at - UNSHIPPED_REFUND_SECONDS).all()).results;
  for (const g of unshipped) if ((await refundGroup(env, g, { reason: 'seller_never_shipped' })).ok) report.autoRefunded++;
  // a label was bought (the sale reads 'shipped') but the parcel never reached the carrier: the buyer is not left waiting for ever
  const unused = (await env.DB.prepare("SELECT g.* FROM order_groups g JOIN orders o ON o.id = g.order_id WHERE g.status = 'shipped' AND g.tracking_mode = 'shippo' AND g.tracking_status IN ('', 'PRE_TRANSIT', 'UNKNOWN') AND g.shipped_at < ? AND o.flag != 'disputed' ORDER BY g.last_polled, g.shipped_at LIMIT 25").bind(at - UNSCANNED_LABEL_SECONDS).all()).results;
  for (const g of unused) {
    if (!(await neverScanned(env, g.carrier, g.tracking_number))) continue;
    if ((await refundGroup(env, g, { reason: 'label_never_used' })).ok) report.autoRefunded++;
  }
  const overdue = (await env.DB.prepare("SELECT * FROM order_groups WHERE status = 'shipped' AND release_at IS NOT NULL AND release_at < ? AND (hold & 15) = 0 LIMIT 25").bind(at).all()).results;
  for (const g of overdue) {
    if (shippoConfigured(env)) {   // the carriers can be asked: time alone does not pay for a number that shows nothing
      const verdict = await verifyGroup(env, g);
      if (verdict === 'unavailable') { await env.DB.prepare('UPDATE order_groups SET release_at = ? WHERE id = ?').bind(at + 6 * 3600, g.id).run(); continue; }
      if (verdict !== 'ok') { await holdUnverified(env, g, verdict); continue; }
    }
    if ((await markDelivered(env, g, 'timeout')).changed) report.autoReleased++;
  }
  const voids = (await env.DB.prepare("SELECT transaction_id FROM shipping_labels WHERE status = 'void_due' ORDER BY updated_at LIMIT 10").all()).results;
  for (const v of voids) await askVoid(env, v.transaction_id);
  const followed = (await env.DB.prepare("SELECT * FROM order_groups WHERE status = 'shipped' AND tracking_number != '' AND last_polled < ? ORDER BY last_polled LIMIT 20").bind(at - 3 * 3600).all()).results;
  for (const g of followed) {
    await env.DB.prepare('UPDATE order_groups SET last_polled = ? WHERE id = ?').bind(at, g.id).run();
    const token = g.tracking_mode === 'shippo' ? g.carrier : shippoCarrierToken(g.carrier);
    if (!token) continue;
    await applyTracking(env, g, await trackingStatus(env, token, g.tracking_number));
    report.polled++;
  }
  const unpaid = (await env.DB.prepare("SELECT id FROM order_groups WHERE status = 'delivered' AND (hold & 15) = 0 AND refunded_cents = 0 ORDER BY delivered_at LIMIT 25").all()).results;
  for (const g of unpaid) if ((await releasePayout(env, g.id)).paid) report.retried++;
  return report;
}
