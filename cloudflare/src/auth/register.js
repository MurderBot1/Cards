import {
  checkEmail, checkPassword, checkUsername, clientIp, createSession, fail, hashPassword, json, now, readJson, rememberLogin,
} from '../lib.js';
import { isReservedName } from '../roles.js';

const UNAVAILABLE = "That username or email can't be used: try another, or sign in";
import { limitedByIp } from '../rateLimit.js';

// POST { username, email, password } -> 201 { username, token, expires_at }
export async function onRequestPost({ request, env }) {
  const body = await readJson(request);
  if (!body) return fail('Send a JSON body', 400);

  const username = typeof body.username === 'string' ? body.username.trim() : body.username;
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : body.email;
  const problem = checkUsername(username) || checkEmail(email) || checkPassword(body.password);
  if (problem) return fail(problem, 400);

  const usernameLower = username.toLowerCase();
  // counted before the look-up and the slow password hash: limits scripted sign-ups and asking which names are taken
  const slow = await limitedByIp(env.DB, clientIp(request), 'register');
  if (slow) return slow;
  // One answer for a taken name, a taken email and a name kept for the owner (roles.js), so it doesn't say which it was
  const taken = await env.DB.prepare('SELECT 1 AS x FROM users WHERE username_lower = ? OR email = ?').bind(usernameLower, email).first();
  if (taken || isReservedName(env, usernameLower)) return fail(UNAVAILABLE, 409);

  let userId;
  try {
    const result = await env.DB.prepare(
      'INSERT INTO users (username, username_lower, email, password_hash, created_at) VALUES (?, ?, ?, ?, ?)'
    )
      .bind(username, usernameLower, email, await hashPassword(body.password), now())
      .run();
    userId = result.meta.last_row_id;
  } catch (err) {
    // lost a race with a concurrent sign-up for the same name or email
    if (String(err.message).includes('UNIQUE')) return fail(UNAVAILABLE, 409);
    throw err;
  }
  await rememberLogin(env.DB, usernameLower, clientIp(request));
  const session = await createSession(env.DB, userId);
  return json({ username, ...session }, 201);
}
