// Messages the outside world sends us, so the shop stays right even when nobody has the app open.
//   POST /api/stripe/webhook?   Stripe: payments completing or expiring, refunds made in the Stripe dashboard, disputes.
//                               Signed: STRIPE_WEBHOOK_SECRET (the endpoint's "signing secret", whsec_...) is required.
//   POST /api/shippo/webhook?token=...   Shippo: tracking updates ("delivered" pays the seller). SHIPPO_WEBHOOK_TOKEN is the
//                               ?token= added to the URL in Shippo's webhook settings.
// Everything is safe to receive twice: Stripe retries, and the buyer's return to the app may have got there first.
import { json } from './lib.js';
import { nowSeconds } from './money.js';
import { fileOrderReport } from './holds.js';
import { applyTracking, checkOrder, providerForgot, reversePayout, voidLabels } from './orders.js';
import { shippoCarrierToken, trackingStatus } from './shipping.js';

const encoder = new TextEncoder();

function safeEqual(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function hmacHex(secret, text) {
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return [...new Uint8Array(await crypto.subtle.sign('HMAC', key, encoder.encode(text)))].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Checks a Stripe-Signature header ("t=...,v1=...") against the raw body. Messages older than 5 minutes are refused. */
export async function verifyStripeSignature(rawBody, header, secret, toleranceSeconds = 300, nowS = nowSeconds()) {
  if (!secret || !header) return false;
  const parts = String(header).split(',').map((p) => p.trim().split('='));
  const t = (parts.find(([k]) => k === 't') || [])[1];
  const signatures = parts.filter(([k]) => k === 'v1').map(([, v]) => v);
  if (!t || !/^\d+$/.test(t) || !signatures.length) return false;
  if (Math.abs(nowS - Number(t)) > toleranceSeconds) return false;
  const expected = await hmacHex(secret, `${t}.${rawBody}`);
  return signatures.some((s) => safeEqual(s, expected));
}

async function seen(db, id) {
  return !!(await db.prepare('SELECT id FROM webhook_events WHERE id = ?').bind(id).first());
}
async function remember(db, id, source, type) {
  await db.prepare('INSERT OR IGNORE INTO webhook_events (id, source, type, at) VALUES (?, ?, ?, ?)').bind(id, source, type, nowSeconds()).run();
}

async function orderForPayment(db, paymentIntent) {
  return paymentIntent ? db.prepare('SELECT * FROM orders WHERE payment_ref = ?').bind(paymentIntent).first() : null;
}

export async function onStripeWebhook({ request, env }) {
  const raw = await request.text();
  if (!(await verifyStripeSignature(raw, request.headers.get('Stripe-Signature'), env.STRIPE_WEBHOOK_SECRET))) return json({ error: 'Bad signature' }, 400);
  let event;
  try { event = JSON.parse(raw); } catch { return json({ error: 'Bad body' }, 400); }
  if (!event || typeof event.id !== 'string' || !event.data || !event.data.object) return json({ ok: true });
  if (await seen(env.DB, event.id)) return json({ ok: true, duplicate: true });
  const obj = event.data.object;
  const at = nowSeconds();

  if (event.type.startsWith('checkout.session.')) {
    const orderId = (obj.metadata && obj.metadata.order_id) || obj.client_reference_id;
    const order = orderId ? await env.DB.prepare('SELECT * FROM orders WHERE id = ?').bind(orderId).first() : null;
    if (order) {
      try {
        await checkOrder(env, order);   // asks Stripe itself, so a forged or stale body can change nothing
      } catch (err) {
        // not remembered, and an error answer: Stripe sends the event again
        if (!providerForgot(err)) {
          console.error(`webhook ${event.type} for ${order.id}: ${err.message}`);
          return json({ error: 'Could not check the payment, send it again' }, 503);
        }
      }
    }
  } else if (event.type === 'charge.refunded') {
    const order = await orderForPayment(env.DB, obj.payment_intent);
    if (order && obj.refunded === true && order.status === 'paid') {
      // refunded in full from the Stripe dashboard: every part that was not already refunded is settled as refunded
      const open = (await env.DB.prepare("SELECT id, status, items_cents, shipping_cents, refunded_cents, payout_cents, payout_ref FROM order_groups WHERE order_id = ? AND status NOT IN ('refunded', 'cancelled')").bind(order.id).all()).results;
      let busy = false;
      for (const g of open) {
        // money is moving for this part right now: leave it, and have Stripe send the event again
        if (g.status === 'paying' || g.status === 'refunding') { busy = true; continue; }
        let reversal = null;
        if (g.status === 'paid_out') {
          reversal = await reversePayout(env, g);
          if (reversal.retry) { busy = true; continue; }
        }
        const settled = await env.DB.prepare("UPDATE order_groups SET status = 'refunded', refunded_cents = ?, updated_at = ? WHERE id = ? AND status = ?").bind(g.items_cents + g.shipping_cents, at, g.id, g.status).run();
        if (settled.meta.changes !== 1) { busy = true; continue; }
        // the seller still has money for a sale the buyer got back: put it in front of the admins
        if (reversal && reversal.flag) await fileOrderReport(env.DB, g.id, 'reversal_failed', 'Refunded in Stripe after the seller was paid, and the payment to the seller could not be taken back.');
        if (g.status === 'awaiting_shipment' || g.status === 'shipped') await voidLabels(env, g.id);
        if (g.status === 'awaiting_shipment') {
          const lines = (await env.DB.prepare('SELECT listing_id, qty FROM order_lines WHERE group_id = ?').bind(g.id).all()).results;
          for (const l of lines) await env.DB.prepare('UPDATE listings SET quantity = quantity + ? WHERE id = ?').bind(l.qty, l.listing_id).run();
        }
      }
      if (busy) return json({ error: 'Busy, send it again' }, 409);
      await env.DB.prepare("UPDATE orders SET status = 'refunded', updated_at = ? WHERE id = ?").bind(at, order.id).run();
    }
  } else if (event.type === 'charge.dispute.created') {
    const order = await orderForPayment(env.DB, obj.payment_intent);
    if (order) {
      await env.DB.prepare("UPDATE orders SET flag = 'disputed', updated_at = ? WHERE id = ?").bind(at, order.id).run();
      await env.DB.prepare("UPDATE order_groups SET hold = hold | 1 WHERE order_id = ? AND status IN ('awaiting_shipment', 'shipped', 'delivered', 'paying', 'refunding')").bind(order.id).run();
    }
  }
  await remember(env.DB, event.id, 'stripe', event.type);
  return json({ ok: true });
}

export async function onShippoWebhook({ request, env }) {
  const token = new URL(request.url).searchParams.get('token') || '';
  if (!env.SHIPPO_WEBHOOK_TOKEN || !safeEqual(token, String(env.SHIPPO_WEBHOOK_TOKEN))) return json({ error: 'Not allowed' }, 403);
  let event;
  try { event = await request.json(); } catch { return json({ error: 'Bad body' }, 400); }
  const data = event && event.data;
  if (!event || event.event !== 'track_updated' || !data || typeof data.tracking_number !== 'string') return json({ ok: true });
  // the body only says which parcel to look at: what happened to it is asked from Shippo
  const groups = (await env.DB.prepare("SELECT * FROM order_groups WHERE tracking_number = ? AND status = 'shipped' LIMIT 10").bind(data.tracking_number).all()).results;
  for (const group of groups) {
    const carrier = group.tracking_mode === 'shippo' ? group.carrier : shippoCarrierToken(group.carrier);
    if (carrier) await applyTracking(env, group, await trackingStatus(env, carrier, group.tracking_number));
  }
  return json({ ok: true });
}
