'use strict';
// What have the trained bots learned?   node test.js <what> --page game.html --weights runs/main/best.f32 [--eyes runs/main/eyes.json] [--champs a.js b.js] [--fights 300] [--seed 1] [--dt 120] [--who ezreal,zed] [--hurry]
//   hard     in pairs against the scripted bots with gear, by champion and keystone. Goals: 70% on average and nobody under 55 for the smallest version, 80 and 65 for the good one
//   old      in pairs against the trained bots that are in the page, who only know five champions, without gear. Goals: 50%, 60%
//   odd      the same as hard with popular set-ups, and with odd ones or none. Goals: at most 8 points worse, at most 4
//   label    a. in pairs against itself, but one side is told that it has another popular set-up than it really has. If it doesn't get worse, it isn't using what it knows
//   ways     b. does it play two keystones of a champion differently, everything else the same? Trades, pauses, and how much of the time the keystone lies ready
//   use      does everybody use every skill, second press and item button?
//   round    in pairs against itself with the weights rounded to one byte. Goal: within 1 point
//   versus   in pairs against other weights with the same eyes.json: --other file. For c. with --only zed:electrocute:9 both play that one set-up
// --who: only these champions, against everybody     --hurry: at normal priority, for a short look while other programs are running
// --weights random is a network that has learned nothing, to try the tests or a new champion with. It needs --eyes.
// Every number has its chance error with it. Fights are played as in the page, at 1/120 s, unless --dt says otherwise.
const fs = require('fs'), os = require('os'), path = require('path'), play = require('./play.js'), inPairs = require('./pairs.js'), W = require('./weights.js');
const [, , what, ...rest] = process.argv, opt = { fights: '300', seed: '1', dt: '120', side: '48' };
for (let i = 0, k; i < rest.length; i++) { if (rest[i].startsWith('--')) { k = rest[i].slice(2); opt[k] = k === 'champs' ? [] : k === 'hurry' || rest[++i]; } else opt[k].push(rest[i]); }
if (!opt.hurry) os.setPriority(os.constants.priority.PRIORITY_BELOW_NORMAL);
if (!what || !opt.page || !opt.weights) { console.log(fs.readFileSync(__filename, 'utf8').split('\n').filter(l => l.startsWith('//')).map(l => l.slice(3)).join('\n')); process.exit(1); }
const eyes = JSON.parse(fs.readFileSync(opt.eyes || path.join(path.dirname(opt.weights), 'eyes.json'), 'utf8')), foes = eyes.who, who = opt.who ? opt.who.split(',') : foes;
// Also hears of every hit that got through. Only one test needs them, and they'd keep every fight in memory
const HEAR = `const HITS = []; { const was = hurt; hurt = (g, f, me, dmg, hit) => { const ok = was(g, f, me, dmg, hit); if (ok && ${what === 'ways'}) HITS.push({ g, t: g.t, me, how: hit.how, gear: !!hit.gear, dmg: hit.dmg }); return ok; }; }`;
const w = play.open(opt.page, eyes, { champs: opt.champs || [], old: what === 'old', want: 'HITS, CHAMPS, trainedFor' + (what === 'old' ? ', OLD' : ''), more: HEAR }), S = require('./setups.js')(w);
w.seed(+opt.seed);
const mine = opt.weights === 'random' ? W.random(eyes) : W.load(opt.weights), hall = play(w, eyes, { side: +opt.side, versions: 2, dt: 1 / +opt.dt });
hall.load(0, mine);
const pc = v => v.toFixed(1) + '%', any = l => l[Math.floor(Math.random() * l.length)], TOP = w.FIGHTS.at(-1);
const name = id => id === 'none' ? 'no runes' : w.RUNES[id] ? w.RUNES[id].name : id;

function against(o) {                                      // plays pairs and says how they went
  const t = inPairs(w, S, { who, foes, pairs: Math.ceil(+opt.fights / 2), ...o });
  hall.run({ next: t.next, over: t.over, heat: .5 });
  return t.out;
}
function table(out, half) {                                // half: against itself, where a fight nobody wins is half a win
  const { rate, sure, n, late, t, score } = inPairs.sum(out, half), won = l => (l[0] + (half ? l[2] / 2 : 0)) / l[1];
  console.log(`${pc(rate)} of ${n} fights (+-${sure.toFixed(1)}), damage + health ${score.toFixed(0)} where 100 is even, nobody won in ${pc(late)}, ${t.toFixed(0)} s a fight`);
  for (const c of Object.keys(out).sort((a, b) => won(out[a].all) - won(out[b].all))) {
    const { all, ...keys } = out[c];
    console.log(`  ${c.padEnd(12)}${pc(won(all) * 100).padStart(6)} (+-${(50 / Math.sqrt(all[1])).toFixed(0)})   ` + Object.entries(keys).filter(([, v]) => v[1] >= 20).sort((a, b) => b[1][1] - a[1][1]).slice(0, 6).map(([k, v]) => `${name(k)} ${(won(v) * 100).toFixed(0)} (${v[1]})`).join(', '));
  }
  return rate;
}

const tests = {
  hard() { table(against({ bots: [0, 'hard'], gear: 'meet' })); },
  old() { const five = foes.filter(k => w.OLD.trainedFor(k, k)); table(against({ who: who.filter(k => five.includes(k)), foes: five, bots: [0, 'old'], gear: 'none' })); },
  odd() {
    console.log('popular set-ups:'); const a = table(against({ bots: [0, 'hard'], gear: 'popular' }));
    console.log('odd ones or none, for both sides:'); const b = table(against({ bots: [0, 'hard'], gear: 'odd' }));
    console.log(`odd ones are ${(a - b).toFixed(1)} points worse (+-${(100 / Math.sqrt(+opt.fights * who.length)).toFixed(1)})`);
  },
  label() {
    // another keystone that's popular on the same champion, or on another one if there's none
    const other = (c, lv, g) => { for (let n = 0; ; n++) { const o = S.popular(n < 40 ? c : any(foes), lv, .5); if (!g || !g.runes || o.runes[0] !== g.runes[0]) return { runes: o.runes, items: g ? g.items : o.items }; } };
    const rate = table(against({ bots: [0, 0], gear: 'popular', label: other }), true);
    console.log(`Knowing the right keystone is worth ${(50 - rate).toFixed(1)} points against itself. 0 would mean that it doesn't use it.`);
  },
  ways() {
    const LOOK = ['trades a minute', 'seconds a trade', 'attacks a trade', 'skills a trade', 'seconds between trades', 'keystone goes off, a minute', 'share of the time it lies ready', 'distance'];
    for (const c of who) {
      const keys = S.keystones(c);
      if (keys.length < 2) { console.log(`${c}: only one popular keystone`); continue; }
      const got = keys.slice(0, 3).map(key => {
        const sums = [], todo = Array.from({ length: +opt.fights }, (_, n) => n), gear = S.typical(c, keys[0], TOP), { runes } = S.typical(c, key, TOP);
        const next = () => { if (!todo.length) return null; todo.pop(); const b = any(foes.filter(k => k !== c)), all = [{ key: c, gear: { runes, items: gear.items }, bot: 0 }, { key: b, gear: S.popular(b, TOP, .5), bot: 0 }], us = todo.length % 2; return { lv: TOP, all: us ? all.reverse() : all, us }; };
        w.HITS.length = 0;
        const step = g => {                                // after every decision: what has happened since the last one
          const me = g.fighters[g.fight.us], s = g.said ||= { hits: [], ready: 0, off: 0, n: 0, far: 0, cd: 0, up: false }, it = me.gear[0], ready = !it.cd && !it.on && (it.up || it.rest);
          if (it.cd > s.cd + .5 || (s.up && !it.up && !it.rest)) s.off++;
          s.cd = it.cd; s.up = it.up; s.ready += !!ready; s.n++; s.far += w.dist(me, me.foe);
        };
        const over = (f, won, g) => {
          const s = g.said, hits = w.HITS.filter(h => h.g === g && h.how !== 'burn'), me = g.fighters[f.us]; w.HITS.splice(0, w.HITS.length, ...w.HITS.filter(h => h.g !== g));
          const trades = [];
          for (const h of hits) { const last = trades.at(-1); if (last && h.t - last.end < 1.5) { last.end = h.t; last.hits.push(h); } else trades.push({ from: h.t, end: h.t, hits: [h] }); }
          if (!trades.length || !s) return;
          const mean = l => l.reduce((a, b) => a + b, 0) / l.length, count = how => mean(trades.map(t => t.hits.filter(h => h.me === me && h.how === how && !h.gear).length));
          sums.push([trades.length / g.t * 60, mean(trades.map(t => t.end - t.from)), count('attack'), count('skill'), trades.length > 1 ? mean(trades.slice(1).map((t, i) => t.from - trades[i].end)) : 0, s.off / g.t * 60, s.ready / s.n, s.far / s.n]);
        };
        hall.run({ next, over, heat: .5, step });
        return LOOK.map((_, i) => { const l = sums.map(s => s[i]), m = l.reduce((a, b) => a + b, 0) / l.length; return [m, Math.sqrt(l.reduce((a, b) => a + (b - m) ** 2, 0) / (l.length - 1) / l.length)]; });
      });
      console.log(`${c}, ${opt.fights} fights against itself for each keystone, the rest the same`.padEnd(60) + keys.slice(0, 3).map(k => name(k).padStart(22)).join(''));
      LOOK.forEach((k, i) => { const [m, e] = got[0][i], sure = got.slice(1).some(([...o]) => Math.abs(o[i][0] - m) > 3 * Math.hypot(o[i][1], e)); console.log(`  ${k.padEnd(58)}${got.map(o => `${o[i][0].toFixed(2)} +-${o[i][1].toFixed(2)}`.padStart(22)).join('')}${sure ? '   differs' : ''}`); });
    }
  },
  use() {
    const used = {}, could = {}, add = (o, c, k) => { (o[c] ||= {})[k] = (o[c][k] || 0) + 1; };
    for (const bots of [[0, 0], ['hard', 'hard']]) {
      const todo = who.flatMap(c => Array(Math.ceil(+opt.fights / 10)).fill(c)), into = bots[0] === 0 ? used : could;
      hall.run({ heat: .5, next() { const lv = any(w.FIGHTS.slice(2)), one = (key, bot) => ({ key, gear: S.meet(key, lv), bot }), c = todo.pop(); return c ? { lv, all: [one(c, bots[0]), one(any(foes.filter(k => k !== c)), bots[1])] } : null; }, heard: ({ f, s, it }) => add(into, f.key, it ? it.name : s.name) });
    }
    for (const c of who) {
      const s = w.newGame(c, c, null, null, TOP).fighters[0].c.skills.map(s => s.name), all = [...new Set([...s, ...Object.keys(could[c] || {})])], never = all.filter(k => !(used[c] || {})[k]);
      console.log(`  ${c.padEnd(12)}${all.map(k => `${k} ${(used[c] || {})[k] || 0}`).join(', ')}${never.length ? `   NEVER: ${never.join(', ')}` : ''}`);
    }
  },
  round() { hall.load(1, W.unpack(W.pack(mine, eyes), foes)); const rate = table(against({ bots: [1, 0], gear: 'popular' }), true); console.log(`Rounding costs ${(50 - rate).toFixed(1)} points`); },
  versus() {
    if (!opt.other) throw Error('--other weights');
    hall.load(1, W.load(opt.other));
    const [c, key, lv] = (opt.only || '').split(':');
    table(against(c ? { who: [c], bots: [0, 1], levels: [+lv], gear: (k, l) => k === c ? S.typical(c, key, l) : S.popular(k, l, .5) } : { bots: [0, 1], gear: 'meet' }), true);
  },
};
if (!tests[what]) throw Error(`no test ${what}. There are ${Object.keys(tests).join(', ')}`);
const t = Date.now();
tests[what]();
console.log(`${((Date.now() - t) / 1000).toFixed(0)} s, ${(process.cpuUsage().user / 1e6).toFixed(0)} s of processor time`);
