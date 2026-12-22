import { bearerToken, deleteSession, deleteUserSessions, fail, json, sessionUser } from '../lib.js';

// POST (Authorization: Bearer <token>) -> { ok: true }; ends that session. Always succeeds, so signing out twice is harmless.
export async function onRequestPost({ request, env }) {
  const token = bearerToken(request);
  if (token) await deleteSession(env.DB, token);
  return json({ ok: true });
}

// POST (Authorization: Bearer <token>) -> { ok: true }; ends every session of this account, on all its devices. Unlike signing out,
// it says when it couldn't: a 401 means nothing was ended.
export async function onRequestPostAll({ request, env }) {
  const user = await sessionUser(env.DB, request);
  if (!user) return fail('Not signed in', 401);
  await deleteUserSessions(env.DB, user.id);
  return json({ ok: true });
}
