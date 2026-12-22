/** lastGame.js — the game last picked for scanning and for searching, remembered on this device. */
const GAMES = ['mtg', 'pokemon', 'yugioh'];

export function lastGame(use) {
  try {
    const value = localStorage.getItem(`binder_${use}_game`);
    return GAMES.includes(value) ? value : GAMES[0];
  } catch { return GAMES[0]; }
}

export function setLastGame(use, value) {
  if (!GAMES.includes(value)) return;
  try { localStorage.setItem(`binder_${use}_game`, value); } catch { /* not remembered */ }
}
