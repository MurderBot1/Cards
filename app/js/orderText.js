/**
 * orderText.js
 * The words for where an order stands, from what the account service sends (see cloudflare/src/orders.js): one function per thing
 * shown, pure so they can be tested.
 */

const GROUP_STATUS = {
  awaiting_shipment: 'Waiting for the seller to ship',
  shipped: 'On its way',
  delivered: 'Delivered',
  paid_out: 'Delivered',
  refunded: 'Refunded',
  cancelled: 'Cancelled',
};

const TRACKING = {
  PRE_TRANSIT: 'Label created, not picked up yet',
  TRANSIT: 'In transit',
  DELIVERED: 'Delivered',
  RETURNED: 'Coming back to the seller',
  FAILURE: 'The carrier reported a delivery problem',
  UNKNOWN: 'Waiting for the carrier to scan it',
};

/** "Waiting for the seller to ship", "On its way", … for one seller's part of an order. */
export function groupStatusText(group) {
  if (group.disputed && (group.status === 'shipped' || group.status === 'delivered')) return 'Reported not received';
  if (group.hold && (group.status === 'shipped' || group.status === 'delivered')) return 'On hold: contact the seller';
  return GROUP_STATUS[group.status] || group.status;
}

/** The same, from the seller's side: "Ready to ship", "Shipped", "Paid out"… */
export function saleStatusText(group) {
  if (group.hold && (group.status === 'shipped' || group.status === 'delivered')) return 'On hold';
  return { awaiting_shipment: 'Ready to ship', shipped: 'Shipped', delivered: 'Delivered', paid_out: 'Paid out', refunded: 'Refunded' }[group.status] || group.status;
}

/** The carrier's latest word on the parcel, or '' when it has not shipped. */
export function trackingText(group) {
  if (!group.trackingNumber) return '';
  if (group.status === 'delivered' || group.status === 'paid_out') return 'Delivered';
  return TRACKING[group.trackingStatus] || TRACKING.UNKNOWN;
}

/** The colour family of a status pill: 'wait' (nothing has happened yet), 'go' (on its way), 'done', 'bad' (refunded or cancelled) or 'hold'. */
export function statusTone(group) {
  if (group.hold && (group.status === 'shipped' || group.status === 'delivered')) return 'hold';
  return { awaiting_shipment: 'wait', shipped: 'go', delivered: 'done', paid_out: 'done', refunded: 'bad', cancelled: 'bad' }[group.status] || 'wait';
}

/**
 * The steps of an order for a progress tracker: [{ label, done, linked, hold }], `linked` when the line to the next step is filled
 * too. A seller's tracker ends with "Paid out". A held or reported parcel shows one amber step ("On hold" / "Under review") where
 * it is stuck.
 */
export function progressSteps(group, { seller = false } = {}) {
  const rank = { awaiting_shipment: 1, shipped: 2, delivered: 3, paid_out: 4 }[group.status];
  if (rank === undefined) return [];   // refunded or cancelled: no progress to show
  const labels = seller ? ['Paid', 'Shipped', 'Delivered', 'Paid out'] : ['Paid', 'Shipped', 'Delivered'];
  const steps = labels.map((label, i) => ({ label, done: rank > i, hold: false }));
  // for the buyer, a hold on a parcel that was delivered is about the seller's money only, unless they reported it
  const stuck = group.status !== 'paid_out' && (group.disputed || (group.hold && (seller || group.status !== 'delivered')));
  if (stuck) {
    const at = Math.min(rank, steps.length - 1);
    steps[at] = { label: group.disputed ? 'Under review' : 'On hold', done: false, hold: true };
  }
  return steps.map((step, i) => ({ ...step, linked: step.done && !!steps[i + 1] && steps[i + 1].done }));
}

/** The overall words for an order. */
export function orderStatusText(order) {
  if (order.status === 'refunded') return 'Refunded';
  if (order.status === 'cancelled') return 'Cancelled';
  if (order.flag === 'disputed') return 'Payment disputed';
  const groups = order.groups || [];
  if (groups.length && groups.every((g) => g.status === 'delivered' || g.status === 'paid_out' || g.status === 'refunded')) return 'Complete';
  return 'In progress';
}

/** "Nov 23, 2026" from a Unix time in seconds. */
export function dateText(seconds) {
  if (!seconds) return '';
  return new Date(seconds * 1000).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });
}

/**
 * When the seller's money moves, as the account service will really do it (cloudflare/src/orders.js). A date is given only when
 * the service sends what it takes: `payoutWait` (the new-seller wait after delivery, in seconds; 0 for none) with `deliveredAt`,
 * or with `releaseAt` (when a hand-tracked parcel counts as delivered at the latest).
 */
export function payoutLine(group, now = Date.now() / 1000) {
  if (group.status === 'refunded') return 'Refunded to the buyer';
  if (group.status === 'cancelled') return 'Cancelled';
  if (group.status === 'paid_out') return group.paidOutAt ? `Paid out ${dateText(group.paidOutAt)}` : 'Paid out';
  if (group.hold || group.disputed) return 'Payout on hold';
  const wait = group.payoutWait;
  if (group.status === 'delivered') {
    return wait && group.deliveredAt + wait > now ? `Expected payout ${dateText(group.deliveredAt + wait)}` : 'Payout pending';
  }
  if (group.status === 'shipped' && group.trackingMode === 'manual' && wait !== undefined && group.releaseAt > now) {
    return `Expected payout by ${dateText(group.releaseAt + wait)}`;
  }
  return wait ? `Payout ${Math.round(wait / 86400)} days after delivery` : 'Payout on delivery';
}
