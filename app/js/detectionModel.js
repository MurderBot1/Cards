/**
 * detectionModel.js
 * Settings > Scanner > Detection: card detection (the box detector, then tracing the card's outline) or corner detection (a
 * network that finds all four corners and straightens the card before it is read). Corner detection needs a small model, which
 * the app downloads when the person turns it on. This file decides what the page says about the model and what button, if any,
 * goes with it; settings.js draws it and talks to the backend.
 *
 * `model` is the backend's `corner_model` from GET /api/detection:
 *   { available, installed, state: 'idle' | 'downloading' | 'error', bytes, total, error }
 */

/** "12.7 MB" / "850 KB". */
export function formatBytes(n) {
  const bytes = Number(n);
  if (!Number.isFinite(bytes) || bytes < 0) return '0 KB';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  const mb = bytes / (1024 * 1024);
  return `${mb < 100 ? mb.toFixed(1) : Math.round(mb)} MB`;
}

/** What the setting is: only "corner" turns corner detection on; anything else (including nothing saved yet) is card detection. */
export function normalizeMode(value) {
  return value === 'corner' ? 'corner' : 'card';
}

/**
 * What to show under the toggle.
 * Returns { text, action, busy, fraction }: `text` is the status line ('' = show nothing), `action` is the button to offer
 * ('download' | 'retry' | null), `busy` is true while the model downloads and `fraction` (0..1, or null when unknown) how far.
 */
export function detectionView(mode, model) {
  const none = { text: '', action: null, busy: false, fraction: null };
  if (normalizeMode(mode) !== 'corner' || !model) return none;
  if (model.installed) return { ...none, text: 'Corner model ready.' };
  if (!model.available) {
    return { ...none, text: "This version of Binder can't download the corner model, so it uses card detection." };
  }
  if (model.state === 'downloading') {
    const total = Number(model.total) > 0 ? Number(model.total) : 0;
    const done = Math.max(0, Number(model.bytes) || 0);
    const of = total ? ` of ${formatBytes(total)}` : '';
    return { text: `Downloading the corner model… ${formatBytes(done)}${of}`, action: null, busy: true, fraction: total ? Math.min(1, done / total) : null };
  }
  if (model.state === 'error') {
    const why = model.error ? ` (${model.error})` : '';
    return { ...none, text: `Couldn't download the corner model${why}. Card detection is used until it is downloaded.`, action: 'retry' };
  }
  return { ...none, text: "The corner model isn't downloaded yet, so card detection is used until it is.", action: 'download' };
}

/** The label of the button for an action. */
export function actionLabel(action) {
  return action === 'retry' ? 'Try again' : action === 'download' ? 'Download model' : '';
}
