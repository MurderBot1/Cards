/**
 * catalogSearch.js
 * One search across every game's card catalog at once, for the shop (the market, and the card picker when listing a card): a person
 * searches for a name and sees Magic, Pokémon and Yu-Gi-Oh! cards together, instead of choosing a game first. The catalog search
 * itself (api.searchCards) works one game at a time, so this asks all of them, a page each, and weaves the answers together so no
 * game crowds out the others. Pages continue per game until every game has run out.
 */
export const GAMES = ['mtg', 'pokemon', 'yugioh'];

/**
 * A search for `query` over all games. `searchOne(game, query, { limit, offset })` is the one-game search. Each call of more()
 * resolves to the next batch of cards (each with its `game`), and `done` says whether anything is left to fetch. A game that
 * fails is left out (the others still answer); only when every game fails does more() throw.
 * A slow game never holds the others up: after `waitMs` more() hands over whatever has arrived (waiting only for the first answer if none
 * has), and the slow game's cards come with the next call.
 */
export function createCrossSearch(searchOne, query, { perGame = 12, games = GAMES, waitMs = 2500 } = {}) {
  let anyOk = false;   // has any game answered (even with nothing)? only a search where none did is an error
  const state = games.map((game) => ({ game, offset: 0, done: false, pending: null, answer: null }));
  const start = (s) => {
    s.pending = (async () => {
      try {
        const found = await searchOne(s.game, query, { limit: perGame, offset: s.offset });
        s.offset += found.length;
        if (found.length < perGame) s.done = true;
        anyOk = true;
        s.answer = { ok: true, cards: found.map((c) => ({ ...c, game: s.game })) };
      } catch (err) {
        s.done = true;
        s.answer = { ok: false, err };
      }
    })();
  };
  return {
    get done() { return state.every((s) => s.done && !s.answer); },
    async more() {
      for (;;) {
        for (const s of state) if (!s.done && !s.pending && !s.answer) start(s);
        const waiting = state.filter((s) => s.pending).map((s) => s.pending);
        if (!waiting.length && !state.some((s) => s.answer)) return [];
        if (waiting.length) {
          let timer;
          await Promise.race([Promise.all(waiting), new Promise((resolve) => { timer = setTimeout(resolve, waitMs); })]);
          clearTimeout(timer);
          if (!state.some((s) => s.answer)) await Promise.race(waiting);   // nothing yet: the first answer will do
        }
        const answers = [];
        for (const s of state) {
          if (s.answer) { answers.push(s.answer); s.answer = null; s.pending = null; }
        }
        const stillWaiting = state.some((s) => s.pending);
        if (!anyOk && answers.length && !stillWaiting && state.every((s) => s.done)) throw answers[0].err;
        // weave: first of each game, then second of each, …
        const lists = answers.filter((a) => a.ok).map((a) => a.cards);
        const out = [];
        for (let i = 0; lists.some((l) => i < l.length); i++) for (const l of lists) if (i < l.length) out.push(l[i]);
        // The quick games found nothing but a slow one has not answered yet: keep waiting for it. Handing back an empty batch
        // would make the page say "no cards found" for a card (a Pikachu, say) that only the slow game has.
        if (out.length === 0 && stillWaiting) continue;
        return out;
      }
    },
  };
}
