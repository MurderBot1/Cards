// Why a seller's payout is being held. `order_groups.hold` is a set of bits, so no column has to be added to a deployed database
// (rows written before this hold 0 or 1, which read the same way). Any HOLD_* bit stops the payout; the last two record that
// someone who may do so has said "pay".
import { newId, nowSeconds } from './money.js';

export const HOLD_CARRIER = 1;        // the parcel is coming back, or the buyer's bank disputed the charge
export const HOLD_NOT_RECEIVED = 2;   // the buyer says it has not arrived
export const HOLD_SUSPENDED = 4;      // the seller is suspended
export const HOLD_UNVERIFIED = 8;     // a hand-typed tracking number that does not check out with the carrier
export const BUYER_CONFIRMED = 16;    // the buyer said it arrived: no new-seller wait
export const ADMIN_RELEASED = 32;     // an admin said to pay: no new-seller wait, and a suspension no longer holds it
export const HOLD_MASK = HOLD_CARRIER | HOLD_NOT_RECEIVED | HOLD_SUSPENDED | HOLD_UNVERIFIED;

export const isHeld = (hold) => (hold & HOLD_MASK) !== 0;

/** Puts one order group in front of the admins (the reports list), once while it is open. The buyer stands as the reporter. */
export async function fileOrderReport(db, groupId, reason, note) {
  await db
    .prepare("INSERT OR IGNORE INTO reports (id, reporter_id, kind, target, seller_id, listing_id, reason, note, status, created_at) SELECT ?, o.buyer_id, 'order', g.id, g.seller_id, '', ?, ?, 'open', ? FROM order_groups g JOIN orders o ON o.id = g.order_id WHERE g.id = ?")
    .bind(newId('rpt_'), reason, note, nowSeconds(), groupId)
    .run();
}
