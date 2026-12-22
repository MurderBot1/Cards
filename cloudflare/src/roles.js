// Who has the owner's extra rights. Two variables per role, both comma separated and empty by default:
//   ADMIN_USER_IDS / SELF_PURCHASE_USER_IDS   user ids (users.id): the sure way to name an account
//   ADMIN_USERS / SELF_PURCHASE_USERS         whole usernames
// A username listed here can't be registered (register.js), so nobody can pick up a right by taking a name that has no
// account yet, or one whose account was deleted. To add an admin by name: they register first, then add the name.

const list = (raw) => new Set(String(raw || '').split(',').map((n) => n.trim().toLowerCase()).filter(Boolean));

export function hasRole(env, user, role) {
  if (!env || !user) return false;
  return list(env[`${role}_USER_IDS`]).has(String(user.id)) || list(env[`${role}_USERS`]).has(String(user.username || '').toLowerCase());
}

export const isReservedName = (env, usernameLower) => list(env && env.ADMIN_USERS).has(usernameLower) || list(env && env.SELF_PURCHASE_USERS).has(usernameLower);
