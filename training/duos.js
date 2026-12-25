'use strict';
// Two against two, made up out of two duels of today's game: to try out everything here that's ready for it, before the game itself is. Everybody sees all others and can go
// for any enemy. What isn't real: whatever hits a place only hits the one its owner is dealing with, and bodies only push their first opponent.
//   Object.assign(w, require('./duos.js')(w)), then play() makes and plays fights of four with this
const LISTS = ['shots', 'walls', 'fields', 'zones', 'things'];
module.exports = ({ newGame, step }) => {
  const called = ({ bot }) => typeof bot === 'number' ? 'trained' : bot, duel = ([p, q], lv) => newGame(p.key, q.key, called(p), called(q), lv, undefined, undefined, p.gear, q.gear);
  return {
    make({ lv, all }) {                                    // in the order: mine, theirs, mine, theirs
      if (all.length === 2) return duel(all, lv);
      const halves = [duel(all.slice(0, 2), lv), duel(all.slice(2), lv)], g = { halves, t: halves[0].t, winner: null, fighters: halves.flatMap(h => h.fighters) };
      for (const l of LISTS) Object.defineProperty(g, l, { get: () => halves.flatMap(h => h[l]) });
      for (const f of halves[1].fighters) f.y += 200;
      return g;
    },
    step(g, dt) {
      if (!g.halves) return step(g, dt);
      for (const h of g.halves) { h.winner = null; step(h, dt); }
      g.t = g.halves[0].t;
      for (const f of g.fighters) if (f.foe.hp <= 0) f.foe = g.fighters.find(o => o.side !== f.side && o.hp > 0) || f.foe;
      for (const f of g.fighters) if (f.hp > 0 && !g.fighters.some(o => o.side !== f.side && o.hp > 0)) g.winner = f;
      if (!g.fighters.some(f => f.hp > 0)) g.winner = g.fighters[0];
    },
    home: (g, f) => g.halves ? g.halves.find(h => h.fighters.includes(f)) : g      // the duel that somebody's orders go to
  };
};
