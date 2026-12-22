/**
 * scanRing.js
 * The bulk scanner's feedback, in place of an explanation: a ring around the card's outline that fills while the card is
 * held steady, then a tick when it has been added. The ring is an SVG <rect> over the camera (#scan-ring in index.html).
 */
const PAD = 8;          // how far outside the card the ring sits
const TICK_MS = 900;    // how long the tick stays

/** The { x, y, width, height } of the ring around these corner points (screen pixels of the camera box). */
export function ringBox(points, pad = PAD) {
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const x = Math.min(...xs) - pad;
  const y = Math.min(...ys) - pad;
  return { x, y, width: Math.max(...xs) + pad - x, height: Math.max(...ys) + pad - y };
}

let tickTimer = null;
const ring = () => document.getElementById('scan-ring');

/** Puts the ring round the card that was just detected. */
export function ringAround(points) {
  const rect = ring().querySelector('rect');
  for (const [key, value] of Object.entries(ringBox(points))) rect.setAttribute(key, String(value));
  ring().classList.remove('hidden');
}

/** How full the ring is, 0 to 1. */
export function setRingProgress(part) {
  ring().querySelector('rect').style.strokeDashoffset = String(100 - 100 * Math.min(1, Math.max(0, part)));
}

/** No card in view: no ring. */
export function hideRing() {
  ring().classList.add('hidden');
  setRingProgress(0);
}

export function showTick() {
  const tick = document.getElementById('scan-tick');
  tick.classList.remove('hidden');
  clearTimeout(tickTimer);
  tickTimer = setTimeout(() => tick.classList.add('hidden'), TICK_MS);
}
