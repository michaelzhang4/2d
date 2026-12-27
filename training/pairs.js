'use strict';
// Which of two bots is stronger, whoever they play? In pairs: our A against their B, then their A against our B, same level and set-ups. So strong champions
// don't matter and 50% is a draw. No mirrors: nobody meets his own kind. Every pair counts for its A: that's how strong ours is in fights with that champion, on whichever side.
const any = l => l[Math.floor(Math.random() * l.length)];
// who: the champions     pairs: how many for each     bots: [ours, theirs], as in play.js     gear: 'meet' as in training, 'popular', 'odd', 'none', or a function (champion, level) -> set-up
// label(champion, level, set-up): what ours is told it has instead     levels: only these     without: runes and items that mustn't be in it
module.exports = (w, S, { who, foes = who, pairs, bots: [ours, theirs], gear = 'meet', levels = w.FIGHTS, label, without = [] }) => {
  const odd = (c, lv) => { const r = Math.random(); return r < .5 ? S.swapped(c, lv) : r < .85 ? { runes: S.anyPage(), items: S.anyBag(lv) } : undefined; };
  const some = typeof gear === 'function' ? gear : { meet: S.meet, popular: (c, lv) => S.popular(c, lv, .5), odd, none: () => undefined }[gear], bad = g => g && [...g.runes, ...g.items].some(id => without.includes(id));
  const fit = (c, lv) => { for (let n = 0; ; n++) { const g = n < 200 ? some(c, lv) : undefined; if (!bad(g)) return g; } };
  const todo = who.flatMap(c => Array(pairs).fill(c)).sort(() => Math.random() - .5), out = {}, wait = [];
  function next() {
    if (wait.length) return wait.pop();
    const a = todo.pop();
    if (!a) return null;
    if (foes.every(k => k === a)) throw Error(`nobody for ${a} to fight, mirrors aren't allowed`);
    const b = any(foes.filter(k => k !== a)), lv = any(levels), ga = fit(a, lv), gb = fit(b, lv), turned = Math.random() < .5;
    // us: which of the two we are in this fight. The champion the pair is for comes first, unless it's turned round
    const make = us => { const l = [{ key: a, gear: ga, bot: us ? theirs : ours }, { key: b, gear: gb, bot: us ? ours : theirs }]; if (label) l[us].told = label(l[us].key, lv, l[us].gear); return { lv, all: turned ? l.reverse() : l, for: a, key: ga && ga.runes[0] || 'none', us: turned ? 1 - us : us }; };
    wait.push(make(1));
    return make(0);
  }
  // Damage dealt plus health left, each as a share of a health bar, which is what the training rewards: 1 is what two equals get, 2 a perfect fight
  const score = (g, us) => { const left = on => { const l = g.fighters.filter(f => (f.side === us) === on); return l.reduce((a, f) => a + (f.fx.zombie ? 0 : Math.max(0, f.hp) / f.max), 0) / l.length; }; return 1 - left(false) + left(true); };
  function over(f, won, g) { for (const k of ['all', f.key]) { const l = (out[f.for] ||= {})[k] ||= [0, 0, 0, 0, 0]; l[0] += won === f.us; l[1]++; l[2] += won < 0; l[3] += g.t; l[4] += score(g, f.us); } }
  return { next, over, out };
};
// Wins of ours in per cent, how sure that is, how many fights nobody won, and damage plus health (100 is even). half: those count half, as they must between two equals. Otherwise they aren't wins
module.exports.sum = (out, half) => { const l = Object.values(out).map(o => o.all), [win, n, late, t, score] = l.reduce((a, b) => a.map((v, i) => v + b[i]), [0, 0, 0, 0, 0]); return { rate: (win + (half ? late / 2 : 0)) / n * 100, sure: 50 / Math.sqrt(n), n, late: late / n * 100, t: t / n, score: score / n * 100 }; };
