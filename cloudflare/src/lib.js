// Shared by the /api/auth functions: input validation, password hashing, sessions and rate limiting.

export const PBKDF2_ITERATIONS = 100000; // the most Workers' WebCrypto allows
// A session ends after two weeks without use, and after 30 days however much it is used.
const SESSION_IDLE_SECONDS = 14 * 24 * 60 * 60;
const SESSION_MAX_SECONDS = 30 * 24 * 60 * 60;
const FAILURE_WINDOW_SECONDS = 15 * 60;
const MAX_FAILURES_PER_PAIR = 8;        // one username from one address
const MAX_FAILURES_PER_IP = 30;
const MAX_FAILURES_PER_USERNAME = 100;  // one username from all addresses it has not signed in from
const KNOWN_ADDRESS_SECONDS = 90 * 24 * 60 * 60;

const encoder = new TextEncoder();

export function json(body, status = 200, extra = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...extra },
  });
}
export const fail = (message, status, extra = {}) => json({ error: message }, status, extra);

const MAX_BODY_BYTES = 256 * 1024;   // every form and action; only cloud sync asks for more

/** The body as text, or null once it passes `maxBytes` (the rest is not read). */
async function readText(request, maxBytes) {
  if (Number(request.headers.get('Content-Length')) > maxBytes) return null;
  if (!request.body) return '';
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let text = '';
  let bytes = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return text + decoder.decode();
    bytes += value.byteLength;
    if (bytes > maxBytes) {
      await reader.cancel();
      return null;
    }
    text += decoder.decode(value, { stream: true });
  }
}

/** The JSON object sent, null when it isn't one, or undefined when the body is larger than `maxBytes`. */
export async function readJsonWithin(request, maxBytes) {
  try {
    const text = await readText(request, maxBytes);
    if (text === null) return undefined;
    const body = JSON.parse(text);
    return body && typeof body === 'object' && !Array.isArray(body) ? body : null;
  } catch {
    return null;
  }
}

export const readJson = async (request) => (await readJsonWithin(request, MAX_BODY_BYTES)) || null;

// ---- validation ------------------------------------------------------------------------------

// Returns an error message, or null when acceptable.
export function checkUsername(username) {
  if (typeof username !== 'string') return 'Enter a username';
  if (username.length < 3 || username.length > 32) return 'Username must be 3 to 32 characters';
  if (!/^[A-Za-z0-9_.-]+$/.test(username)) return 'Username can only use letters, numbers, dots, dashes and underscores';
  return null;
}
export function checkEmail(email) {
  if (typeof email !== 'string' || email.length === 0) return 'Enter an email address';
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return 'Enter a valid email address';
  return null;
}
export function checkPassword(password) {
  if (typeof password !== 'string' || password.length === 0) return 'Enter a password';
  if (password.length < 8) return 'Password must be at least 8 characters';
  if (password.length > 256) return 'Password is too long';
  return null;
}

// ---- passwords -------------------------------------------------------------------------------

const toB64 = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes)));
const fromB64 = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

async function pbkdf2(password, salt, iterations) {
  const key = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, key, 256));
}

export async function hashPassword(password) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const hash = await pbkdf2(password, salt, PBKDF2_ITERATIONS);
  return `pbkdf2$${PBKDF2_ITERATIONS}$${toB64(salt)}$${toB64(hash)}`;
}

function equalBytes(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

export async function verifyPassword(password, stored) {
  const [scheme, iterations, salt, hash] = String(stored).split('$');
  if (scheme !== 'pbkdf2') return false;
  const derived = await pbkdf2(password, fromB64(salt), Number(iterations));
  return equalBytes(derived, fromB64(hash));
}

// Burns the same time as a real check, so "no such user" isn't distinguishable by how long the reply takes.
const DUMMY_HASH = `pbkdf2$${PBKDF2_ITERATIONS}$AAAAAAAAAAAAAAAAAAAAAA==$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=`;
export async function spendPasswordTime(password) {
  await verifyPassword(password, DUMMY_HASH);
}

// ---- sessions --------------------------------------------------------------------------------

const toHex = (bytes) => [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('');
async function sha256Hex(text) {
  return toHex(await crypto.subtle.digest('SHA-256', encoder.encode(text)));
}

export const now = () => Math.floor(Date.now() / 1000);

export async function createSession(db, userId) {
  const token = toB64(crypto.getRandomValues(new Uint8Array(32))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const created = now();
  const expires = created + SESSION_IDLE_SECONDS;
  await db
    .prepare('INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)')
    .bind(await sha256Hex(token), userId, created, expires)
    .run();
  // tidy up this user's expired sessions while we're here
  await db.prepare('DELETE FROM sessions WHERE user_id = ? AND expires_at < ?').bind(userId, created).run();
  return { token, expires_at: expires };
}

export function bearerToken(request) {
  const header = request.headers.get('Authorization') || '';
  const match = /^Bearer\s+([A-Za-z0-9_-]{20,100})$/.exec(header);
  return match ? match[1] : null;
}

// The signed-in user for this request's bearer token, or null.
export async function sessionUser(db, request) {
  const token = bearerToken(request);
  if (!token) return null;
  const tokenHash = await sha256Hex(token);
  const at = now();
  const row = await db
    .prepare(
      'SELECT users.id AS id, users.username AS username, sessions.created_at AS created_at, sessions.expires_at AS expires_at ' +
        'FROM sessions JOIN users ON users.id = sessions.user_id WHERE sessions.token_hash = ? AND sessions.expires_at > ?'
    )
    .bind(tokenHash, at)
    .first();
  if (!row) return null;
  // being used: push the end back, but never past the limit, and at most about once a day (to spare writes)
  const extended = Math.min(row.created_at + SESSION_MAX_SECONDS, at + SESSION_IDLE_SECONDS);
  if (extended - row.expires_at > 24 * 60 * 60) {
    await db.prepare('UPDATE sessions SET expires_at = ? WHERE token_hash = ?').bind(extended, tokenHash).run();
    row.expires_at = extended;
  }
  return row;
}

export async function deleteUserSessions(db, userId) {
  await db.prepare('DELETE FROM sessions WHERE user_id = ?').bind(userId).run();
}

export async function deleteSession(db, token) {
  await db.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(await sha256Hex(token)).run();
}

// Asks for the password again before something a stolen session token must not be able to do (moving payouts, deleting the
// account). Returns null when it is right, or the response to send. Guesses count against the same limits as signing in.
export async function confirmPassword(db, request, user, password) {
  if (typeof password !== 'string' || !password) return json({ error: 'Enter your password to confirm this', needsPassword: true }, 403);
  const usernameLower = String(user.username).toLowerCase();
  const ip = clientIp(request);
  if (!(await takeLoginAttempt(db, usernameLower, ip))) return fail('Too many failed attempts. Try again in a few minutes.', 429, { 'Retry-After': '900' });
  const row = await db.prepare('SELECT password_hash FROM users WHERE id = ?').bind(user.id).first();
  if (password.length > 256 || !row || !(await verifyPassword(password, row.password_hash))) return json({ error: 'That password is not right', needsPassword: true }, 403);
  await clearFailures(db, usernameLower, ip);
  return null;
}

// ---- rate limiting ---------------------------------------------------------------------------
// A sign-in attempt is written down BEFORE the password is checked, in one statement that only writes while the counts are under
// the limits, so guesses sent at the same time cannot all get through. A right password removes them again. The tight limit is per
// username AND address, so a stranger's guesses don't lock the owner out; the looser one per username (guesses spread over many
// addresses) does not apply to an address that account has signed in from before.

/** The caller's address; an IPv6 address counts as its /64, which one machine can pick from at will. */
export function clientIp(request) {
  const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
  if (!ip.includes(':') || ip.includes('.')) return ip;
  const [head, tail] = ip.toLowerCase().split('::');
  const left = head ? head.split(':') : [];
  const right = tail ? tail.split(':') : [];
  const groups = tail === undefined ? left : [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill('0'), ...right];
  return `${groups.slice(0, 4).map((g) => g.replace(/^0+(?=.)/, '')).join(':')}::/64`;
}

/** Records an attempt and returns true, or returns false (recording nothing) when a limit is reached. */
export async function takeLoginAttempt(db, usernameLower, ip) {
  const at = now();
  const since = at - FAILURE_WINDOW_SECONDS;
  await db.prepare('DELETE FROM login_failures WHERE at <= ?').bind(since).run();
  const res = await db
    .prepare(
      'INSERT INTO login_failures (username_lower, ip, at) SELECT ?1, ?2, ?3 ' +
        'WHERE (SELECT COUNT(*) FROM login_failures WHERE username_lower = ?1 AND ip = ?2 AND at > ?4) < ?5 ' +
        'AND (SELECT COUNT(*) FROM login_failures WHERE ip = ?2 AND at > ?4) < ?6 ' +
        'AND ((SELECT COUNT(*) FROM login_failures WHERE username_lower = ?1 AND at > ?4) < ?7 ' +
        'OR EXISTS (SELECT 1 FROM login_known WHERE username_lower = ?1 AND ip = ?2))'
    )
    .bind(usernameLower, ip, at, since, MAX_FAILURES_PER_PAIR, MAX_FAILURES_PER_IP, MAX_FAILURES_PER_USERNAME)
    .run();
  return res.meta.changes === 1;
}

/** Remembers that this account signed in from this address (for 90 days). */
export async function rememberLogin(db, usernameLower, ip) {
  const at = now();
  await db.prepare('INSERT INTO login_known (username_lower, ip, at) VALUES (?, ?, ?) ON CONFLICT(username_lower, ip) DO UPDATE SET at = excluded.at').bind(usernameLower, ip, at).run();
  await db.prepare('DELETE FROM login_known WHERE username_lower = ? AND at < ?').bind(usernameLower, at - KNOWN_ADDRESS_SECONDS).run();
}

export async function clearFailures(db, usernameLower, ip) {
  await db.prepare('DELETE FROM login_failures WHERE username_lower = ? AND ip = ?').bind(usernameLower, ip).run();
}
