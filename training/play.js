'use strict';
// Plays many fights side by side, ten decisions a second, with the bots of bots.js and one run of the network for everybody. The training workers and the tests both use it.
//   const hall = play(w, eyes, { side: 64, versions: 4 })
//   hall.load(v, floats): the weights of version v, all of bots.js's parts one after the other
//   hall.run({ next, over, heat, row, until })
//     next() -> { lv, all: [{ key, gear, bot: a version's number, or a name such as 'hard' or 'old', told: gear it's told it has instead }] }, or null if there are no more
//     over(fight, winner's side or -1, g): it's finished     heat: 1 as in training, .5 as in the page     step(g): after each decision     heard({ f, n, s, it }): of every button used
//     broken({ fight, t, error }): something in the game went wrong. That fight ends there and counts for nobody, all others go on
//   With eyes.team 2, a fight can have two or four fighters. The game only knows two so far: what makes a fight of four and plays it on is make and step below, see duos.js
//     row: writes down what learning needs, see worker.js. Without it nothing is kept
const fs = require('fs'), path = require('path'), world = require('./world.js');
const WANT = `newGame, step, tryCast, useItem, form, dist, angle, turn, clamp, inArena, ORDER, FIGHTS, TRAINED, RUNES, SHARDS, ITEMS, GEAR, EYES, observe, busy, act, needsAim, aimAllowed, aimPoint, trainedBrain, known, extras, partsOf, machine, DID,
  WALKS, SPOTS, AIMS, HAND, PRESS, SHEET, SITE, LIVE, STATES, ABOUT, MINE, THEIRS, KEY, HELD, LAND, SETUP, SIDE, WIDE, DEEP, HEADS, SMALL, SAYS`;
// Hears of every skill and item that worked, whoever pressed it: that's how the network learns from the scripted bots, and how the tests count what gets used
const MORE = `const DID = []; {
  const cast = tryCast, use = useItem;
  tryCast = (g, f, i, x, y) => { const s = form(f, i), ok = cast(g, f, i, x, y); if (ok) DID.push({ g, f, n: i + 1, s, x, y }); return ok; };
  useItem = (g, f, slot, x, y) => { const ok = useItem.plain(g, f, slot, x, y); if (ok) DID.push({ g, f, n: HAND + slot, it: f.items[slot], x, y }); return ok; };
  useItem.plain = use;
}`;
const SIGHT = () => `\nconst { glance, witness } = (() => {\n${fs.readFileSync(path.join(__dirname, 'sight.js'), 'utf8')}\nreturn { glance, witness };\n})();\n`;
// slow: everything as in the page, only for comparisons
function open(file, eyes, { slow = false, ...more } = {}) {
  const get = faster => world(file, { eyes, quiet: true, fast: true, faster, ...more, want: WANT + (faster ? ', glance, witness' : '') + (more.want ? ', ' + more.want : ''), more: MORE + (faster ? SIGHT() : '') + (more.more || '') });
  let w = get(!slow);
  if (!slow && !w.faster) w = get(false);                  // the game has changed, and world.js has said so
  Object.assign(w.extras, { no: 0, bot: 0, eye: null, told: null, wakes: false, saw: null, will: null, sight: null });      // what's written on a fighter below, see fast.js
  if (w.faster) { const off = differs(w, eyes); if (off) { console.error(`sight.js doesn't see the same as bots.js any more, so everything is seen the slow way: ${off}`); w.glance = null; } }
  return w;
}
const called = ({ bot }) => typeof bot === 'number' ? 'trained' : bot, duel = w => ({ lv, all: [p, q] }) => w.newGame(p.key, q.key, called(p), called(q), lv, undefined, undefined, p.gear, q.gear);
// Do sight.js and observe() come to the same numbers? A few seconds of fights between everybody, played by chance. check.js looks at far more
function differs(w, eyes, fights = 18, looks = 20, count = {}) {
  const { FIGHTS, make = duel(w), step } = w, { who } = eyes, any = l => l[Math.floor(Math.random() * l.length)], gear = () => ({ runes: Object.keys(w.RUNES).filter(() => Math.random() < .1), items: Array.from({ length: 4 }, () => any(Object.keys(w.ITEMS))) });
  const A = new Float32Array(4096 * eyes.team), B = new Float32Array(A.length), a = new Uint32Array(A.buffer), b = new Uint32Array(B.buffer), before = w.dice(5);
  try {
    for (let n = 0; n < fights; n++) {
      const g = make({ lv: any(FIGHTS), all: Array.from({ length: eyes.team > 1 && Math.random() < .7 ? 4 : 2 }, (_, i) => ({ key: i ? any(who) : who[n % who.length], gear: gear(), bot: 0 })) });
      for (const f of g.fighters) { f.brain.next = Infinity; f.eye = w.trainedBrain(); }
      while (g.t < 0) step(g, 1 / 60);
      for (let t = 0; t < looks && !g.winner; t++) {
        w.glance(g);
        for (const f of g.fighters) {
          const { brain } = f, d = w.dice(), end = w.observe(g, f, A, 0), after = w.dice(); count.looks = (count.looks || 0) + 1;
          f.eye.did = brain.did; f.brain = f.eye; w.dice(d); w.witness(g, f, B, 0); f.brain = brain;
          for (let i = 0; i < end; i++) if (a[i] !== b[i]) return `number ${i} of ${f.key} against ${f.foe.key} is ${B[i]} instead of ${A[i]}, after ${count.looks} looks`;
          if (w.dice() !== after) return 'it draws other random numbers';
          for (let i = 0; i < brain.size; i++) { const p = brain.list[i], q = f.eye.list[i]; if (p.n !== q.n || p.s !== q.s || p.row !== q.row || p.place !== q.place || p.can !== q.can) return `button ${i} of ${f.key}`; }
        }
        for (const f of g.fighters) if (f.hp > 0 && !w.busy(f)) { const ways = w.WALKS + f.brain.size, k = Math.floor(Math.random() * ways), e = f.brain.list[k - w.WALKS]; if (!e || e.can) w.act(w.home ? w.home(g, f) : g, f, k, Math.floor(Math.random() * w.SPOTS)); }
        for (let i = 0; i < 6 && !g.winner; i++) step(g, 1 / 60);
      }
    }
  } catch (e) { return String(e.stack).split('\n').slice(0, 3).join(' '); } finally { w.dice(before); }
  return null;
}

// How long the parts of a row of numbers are, see observe() in bots.js. net.py takes them apart in the same way
function layout(w, eyes) {
  const common = w.ABOUT + eyes.common.reduce((n, [, t, v]) => n + !!t + !!v, 0), gear = w.LIVE * w.STATES, { traits, marks, team, list, sites } = eyes, places = 2 * team - 1;
  const me = common + w.MINE + traits + gear + w.SHEET, other = common + w.THEIRS + traits + 2 * marks + gear + w.SHEET + w.HAND * w.PRESS;
  return { common, gear, me, other, places, sites, list, row: me + places * other + sites * w.SITE + list * w.PRESS, choices: w.WALKS + list };
}

function play(w, eyes, { side = 64, versions = 1, dt = 1 / 60 } = {}) {
  const { observe, glance = null, witness, busy, act, needsAim, aimAllowed, step, home = g => g, DID, WALKS, AIMS, HAND, PRESS, SHEET, SITE, STATES, MINE, THEIRS, KEY, HELD, LAND, SETUP, SIDE, WIDE, DEEP, HEADS, SMALL, SAYS } = w, L = layout(w, eyes), { places } = L;
  const per = 2 * eyes.team, many = per * side, who = eyes.who, CH = who.length, { traits, marks } = eyes, ROW = L.row, steps = Math.round(.1 / dt);

  // ---- the network, for a list of fighters at once: layer by layer, and 64 inputs of a layer at a time, so that weights only have to come from slow memory once ----
  let size = 0;
  const parts = {};
  for (const [name, ins, outs, bias] of w.partsOf(eyes)) { parts[name] = { ins, outs, w: size, b: size + ins * outs }; size += (ins + !!bias) * outs; }
  const all = many * places, need = { zero: 2 * WIDE, rows: 512, vals: 512, key: KEY, sums: all * KEY, helds: all * HELD, sides: all * SIDE, wish: all * 2 * KEY, sum: many * KEY, held: many * HELD, land: many * LAND, side: many * 3 * SIDE, wide: many * WIDE, deep: many * DEEP,
    heads: many * HEADS, small: many * SMALL, says: many * SAYS, keys: many * L.list * KEY, y: many * L.choices, aim: AIMS + 3, set: SETUP, turn: 2 * WIDE, weights: versions * size }, at = {};
  let end = 0;
  for (const k in need) { at[k] = end; end += Math.ceil(need[k] / 4) * 4; }
  const { F, I, add, relu } = w.machine(end), X = new Float32Array(many * ROW), mine = who.map(k => Object.fromEntries(['mine', 'his', 'on', 'small', 'says'].map(n => [n, parts[n + ' ' + k]])));
  let k = 0, base = 0;                                     // how many inputs the next sum has, and where this version's weights are
  const take = (M, row, v) => { if (v !== 0) { I[at.rows + k] = (base + M.w + row * M.outs) * 4; F[at.vals + k++] = v; } };
  const from = (M, A, x, n, first) => { for (let i = 0; i < n; i++) take(M, first + i, A[x + i]); };
  const flush = (y, outs) => { if (!k) return; while (k % 4) { I[at.rows + k] = at.zero * 4; F[at.vals + k++] = 0; } add(at.rows * 4, at.vals * 4, k, y * 4, outs * 4); k = 0; };
  const begin = (M, y) => F.copyWithin(y, base + M.b, base + M.b + M.outs);
  const plus = (y, x, n) => { for (let i = 0; i < n; i++) F[y + i] += F[x + i]; };
  // n numbers from x(j) on, through the rows of M starting with `first`, are added to y + j * M.outs, for every j in the list
  const pass = (M, first, n, A, x, y, list) => { for (let lo = 0; lo < n; lo += 64) { const m = Math.min(64, n - lo); for (const j of list) { from(M, A, x(j) + lo, m, first + lo); flush(y + j * M.outs, M.outs); } } };
  // one of a kind, a button or a place in the arena: what its row and its numbers from x on come to is written to y, and added to what all of them come to
  function each(table, M, A, x, row, y, sum) { begin(M, y); take(table, row, 1); from(M, A, x, M.ins, 0); flush(y, M.outs); relu(y * 4, M.outs * 4); plus(sum, y, M.outs); }
  function holds(live, A, x, y) { begin(parts.held, y); for (let n = 0; n < live.length; n++) from(parts.held, A, x + n * STATES, STATES, live[n].id * STATES); flush(y, HELD); }
  function turned(y, n, o, A, sheet, M) {                  // by their set-up, which only has to be worked out when their stats have changed
    if (!o.turns) {
      begin(parts.sheet, at.set); take(parts.who, o.f.no, 1); for (const id of o.ids) take(parts.gear, id, 1); from(parts.sheet, A, sheet, SHEET, 0); flush(at.set, SETUP); relu(at.set * 4, SETUP * 4);
      begin(M, at.turn); from(M, F, at.set, SETUP, 0); flush(at.turn, 2 * n); o.turns = F.slice(at.turn, at.turn + 2 * n);
    }
    const { turns } = o;
    for (let i = 0; i < n; i++) F[y + i] = F[y + i] * (1 + turns[n + i]) + turns[i];
    relu(y * 4, n * 4);
  }
  const same = who.map(() => []), others = [];
  const first = L.me, own = L.common + THEIRS, worn = own + traits + 2 * marks, about = L.common + MINE;
  function network(v, list, fighters, X, start) {          // fighters: all of them, list: which ones to do, start(j): where the numbers of fighter j are in X
    base = at.weights + v * size; others.length = 0;
    for (const l of same) l.length = 0;
    const brain = j => fighters[j].eye || fighters[j].brain, place = o => start(o / places | 0) + first + o % places * L.other;                               // o: place o % places of fighter o / places
    for (const j of list) {
      const b = brain(j), x = start(j);
      same[fighters[j].no].push(j);
      for (let n = 0, o = j * places; n < places; n++, o++) {
        const a = b.places[n]; if (!a) continue;
        others.push(o); F.fill(0, at.sums + o * KEY, at.sums + (o + 1) * KEY);
        for (let i = 0; i < HAND; i++) each(parts.button, parts.press, X, place(o) + worn + L.gear + SHEET + i * PRESS, a.S.rows[i], at.key, at.sums + o * KEY);
        holds(a.live, X, place(o) + worn, at.helds + o * HELD); begin(parts.side, at.sides + o * SIDE); begin(parts.at, at.wish + o * 2 * KEY);
      }
      F.fill(0, at.sum + j * KEY, at.sum + (j + 1) * KEY); F.fill(0, at.land + j * LAND, at.land + (j + 1) * LAND);
      const hand = x + ROW - L.list * PRESS, sites = hand - L.sites * SITE;
      for (let n = 0; n < b.size; n++) each(parts.button, parts.press, X, hand + n * PRESS, b.list[n].row, at.keys + (j * L.list + n) * KEY, at.sum + j * KEY);
      for (let n = 0; n < b.sites.length; n++) each(parts.land, parts.site, X, sites + n * SITE, b.sites[n], at.key, at.land + j * LAND);
      holds(b.live, X, x + about + traits, at.held + j * HELD); begin(parts.wide, at.wide + j * WIDE); begin(parts.deep, at.deep + j * DEEP); begin(parts.heads, at.heads + j * HEADS);
      F.fill(0, at.side + j * 3 * SIDE, at.side + (j + 1) * 3 * SIDE);
    }
    pass(parts.side, 0, own, X, place, at.sides, others); pass(parts.side, own, KEY, F, o => at.sums + o * KEY, at.sides, others); pass(parts.side, own + KEY, HELD, F, o => at.helds + o * HELD, at.sides, others);
    for (const o of others) {
      const j = o / places | 0, n = o % places, a = brain(j).places[n], y = at.sides + o * SIDE, x = place(o), to = at.side + (j * 3 + (n === 0 ? 0 : n < eyes.team ? 1 : 2)) * SIDE;
      from(mine[a.f.no].his, X, x + own, traits + marks, 0); from(mine[fighters[j].no].on, X, x + own + traits + marks, marks, 0); flush(y, SIDE);
      turned(y, SIDE, a, X, x + worn + L.gear, parts.tone);
      for (let i = 0; i < SIDE; i++) if (F[y + i] > F[to + i]) F[to + i] = F[y + i];                    // several further enemies, or friends: the largest number each
    }
    pass(parts.at, 0, SIDE, F, o => at.sides + o * SIDE, at.wish, others);
    pass(parts.wide, 0, about, X, start, at.wide, list); pass(parts.wide, about, KEY, F, j => at.sum + j * KEY, at.wide, list); pass(parts.wide, about + KEY, HELD, F, j => at.held + j * HELD, at.wide, list);
    pass(parts.wide, about + KEY + HELD, LAND, F, j => at.land + j * LAND, at.wide, list); pass(parts.wide, about + KEY + HELD + LAND, (eyes.team > 1 ? 3 : 1) * SIDE, F, j => at.side + j * 3 * SIDE, at.wide, list);
    for (const j of list) { const y = at.wide + j * WIDE, x = start(j); from(mine[fighters[j].no].mine, X, x + about, traits, 0); flush(y, WIDE); turned(y, WIDE, brain(j), X, x + about + traits + L.gear, parts.mood); }
    pass(parts.deep, 0, WIDE, F, j => at.wide + j * WIDE, at.deep, list);
    for (const j of list) relu((at.deep + j * DEEP) * 4, DEEP * 4);
    pass(parts.heads, 0, DEEP, F, j => at.deep + j * DEEP, at.heads, list);
    for (let c = 0; c < CH; c++) {
      const { small, says } = mine[c];
      for (const j of same[c]) { const y = at.small + j * SMALL; begin(small, y); from(small, F, at.deep + j * DEEP, DEEP, 0); flush(y, SMALL); relu(y * 4, SMALL * 4); }
      for (const j of same[c]) { const y = at.says + j * SAYS; begin(says, y); from(says, F, at.small + j * SMALL, SMALL, 0); flush(y, SAYS); }
    }
    for (const j of list) {
      const b = brain(j), y = at.y + j * L.choices, heads = at.heads + j * HEADS, says = at.says + j * SAYS;
      for (let i = 0; i < WALKS; i++) F[y + i] = F[heads + 2 * KEY + i] + F[says + i];
      for (let n = 0; n < b.size; n++) {
        const e = b.list[n], key = at.keys + (j * L.list + n) * KEY, wish = e.place < 0 ? at.zero : at.wish + (j * places + e.place) * 2 * KEY;
        let fits = F[says + WALKS + Math.min(e.n, HAND)];
        for (let i = 0; i < KEY; i++) fits += (F[heads + i] + F[wish + i]) * F[key + i];
        F[y + WALKS + n] = fits;
      }
    }
  }
  function aims(j, n, e, v) {                              // where to aim button n of fighter j's list, after network()
    base = at.weights + v * size;
    const M = parts.aim, y = at.aim, key = at.keys + (j * L.list + n) * KEY, heads = at.heads + j * HEADS + KEY, wish = e.place < 0 ? at.zero : at.wish + ((j * places + e.place) * 2 + 1) * KEY, own = at.says + j * SAYS + WALKS + HAND + 1 + (e.n - 1) * AIMS;
    for (let i = 0; i < KEY; i++) { I[at.rows + i] = (base + M.w + i * M.outs) * 4; F[at.vals + i] = F[heads + i] + F[wish + i] + F[key + i]; }
    relu(at.vals * 4, KEY * 4); begin(M, y); add(at.rows * 4, at.vals * 4, KEY, y * 4, M.outs * 4);
    plus(y, own, AIMS);
    return y;
  }

  // Picks one of the first n scores that are allowed, by chance. LP: the logarithm of how likely that was.
  const chance = new Float64Array(128);
  let LP = 0;
  function pick(from, n, ok, heat) {
    let max = -Infinity, all = 0, last = 0;
    for (let i = 0; i < n; i++) if (ok(i)) { last = i; if (F[from + i] > max) max = F[from + i]; }
    for (let i = 0; i < n; i++) all += chance[i] = ok(i) ? Math.exp((F[from + i] - max) / heat) : 0;
    let r = Math.random() * all, i = 0;
    while (i < last && (r -= chance[i]) > 0) i++;
    while (!chance[i]) i--;
    LP += Math.log(chance[i] / all);
    return i;
  }

  // ---- the fights ----
  // The aim of the network's that comes closest to where a scripted bot has pointed a skill
  function nearestAim(f, s, x, y) {
    const spot = s.aim === 'spot', land = p => { const a = w.angle(f, p), d = w.clamp(w.dist(f, p), s.least || 0, s.range || 0); return { x: f.x + Math.cos(a) * d, y: f.y + Math.sin(a) * d }; }, to = land({ x, y }), a = w.angle(f, { x, y });
    let best = 0, top = Infinity;
    for (let n = 0; n < AIMS; n++) if (aimAllowed(s, n)) { const p = w.aimPoint(f, s, n, f.brain.near), off = spot ? w.dist(land(p), to) : w.turn(w.angle(f, p), a) * 1000 + w.dist(p, { x, y }) / 100; if (off < top) { top = off; best = n; } }
    return best;
  }
  const make = w.make || duel(w);
  function fight(next) {
    const o = next();
    if (!o) return null;
    const g = make(o);
    g.fight = o;
    g.fighters.forEach((f, i) => {
      const { bot, told } = o.all[i];
      f.no = who.indexOf(f.key); f.bot = typeof bot === 'number' ? bot : -1; f.told = told || null;
      if (f.bot >= 0) f.brain.next = Infinity; else f.eye = w.trainedBrain();        // the network's turn comes between the steps, the others think by themselves
    });
    while (g.t < 0) step(g, dt);
    return g;
  }
  const games = Array(side).fill(null), fighters = Array(many).fill(null), groups = Array.from({ length: versions }, () => []);
  // Scripted bots have a second brain that sees what the network would see in their place
  function inside(f, run) { const { brain } = f; if (f.eye) f.brain = f.eye; run(); f.brain = brain; }
  function see(g, f, X, o) {
    const { brain } = f, b = f.eye || brain;
    f.brain = b;
    if (f.told) {                                          // it's told that it has other gear than it really has. That gear does nothing, so it all looks ready
      const { live, ids } = w.known(w.newGame(f.key, f.key, null, null, f.c.level, undefined, undefined, f.told).fighters[0]);
      if (glance) Object.assign(b, { told: true, live, ids }); else { observe(g, f, X, o); Object.assign(b, { live, ids, turns: null }); }
      f.told = null;
    }
    if (glance) witness(g, f, X, o); else observe(g, f, X, o);
    f.brain = brain;
    let all = 0;
    for (let i = 0; i < ROW; i++) all += X[o + i];
    if (!Number.isFinite(all)) throw Error(`${f.key} sees something that isn't a number, at ${[...X.subarray(o, o + ROW)].findIndex(v => !Number.isFinite(v))}`);
  }
  const left = f => Math.max(0, f.hp) / f.max, share = (g, i) => { let n = 0, all = 0; for (const f of g.fighters) if (f.side === i) { n++; all += left(f); } return all / n; };      // of someone's health, and of a side's

  function run({ next, over = () => {}, heat = 1, row = null, limit = 60, ticks = Infinity, step: after, heard, broken = o => console.error('A fight broke off:', JSON.stringify(o)) }) {
    const to = row ? row.X : X, start = row ? row.at : j => j * ROW;
    const before = Array(side).fill(null);                 // everybody's health at the last decision, for the reward
    // does something for every fight that's going on
    const each = go => { for (let n = 0; n < side; n++) if (games[n] && !games[n].over) try { go(games[n], n); } catch (e) { broken({ fight: games[n].fight, t: games[n].t, error: String(e.stack).split('\n').slice(0, 3).join(' ') }); games[n].over = games[n].broken = true; } };
    for (let t = 0; t < ticks; t++) {
      let live = 0;
      for (let n = 0; n < side; n++) {
        if (!games[n]) { games[n] = fight(next); for (let i = 0; i < per; i++) fighters[per * n + i] = games[n] && games[n].fighters[i] || null; }
        if (games[n]) live++;
      }
      if (!live) return;
      for (const l of groups) l.length = 0;
      if (row) row.tick(t);
      each((g, n) => {
        let looked = !glance;
        for (let i = 0, j = per * n; i < g.fighters.length; i++, j++) {
          const f = g.fighters[i];
          if (!row && f.bot < 0) continue;
          if (t || !row || !row.carry(j)) { if (!looked) { glance(g); looked = true; } see(g, f, to, start(j)); }
          const { brain } = f; if (f.eye) f.brain = f.eye; f.wakes = f.hp > 0 && !busy(f); f.brain = brain;
          if (f.bot >= 0 && f.wakes) groups[f.bot].push(j);
        }
      });
      if (row && row.last(t)) return;                      // only wanted to know what they see now
      DID.length = 0;
      groups.forEach((list, v) => {
        if (!list.length) return;
        network(v, list, fighters, to, start);
        for (const j of list) {
          const f = fighters[j], { list, size } = f.brain, can = k => k < WALKS || list[k - WALKS].can;
          LP = 0;
          const k = pick(at.y + j * L.choices, WALKS + size, can, heat), e = list[k - WALKS], aimed = !!e && needsAim(e), aim = aimed ? pick(aims(j, k - WALKS, e, v), AIMS, i => aimAllowed(e.s, i), heat) : 0;
          f.brain.next = Infinity; f.will = [k, aim, aimed ? e.s.free ? 2 : 1 : 0, LP];
        }
      });
      each((g, n) => {
        before[n] = [[share(g, 0), share(g, 1)], row ? g.fighters.map(left) : null];      // before anybody presses: a skill without a cast time hits and heals at that very moment
        for (let i = 0, turn = Math.floor(Math.random() * g.fighters.length); i < g.fighters.length; i++) {        // who presses first is up to chance, as in the game
          const m = (i + turn) % g.fighters.length, f = g.fighters[m];
          if (f.bot < 0 || !f.wakes) continue;
          const [k, aim, aimed, lp] = f.will;
          if (row) row.chose(per * n + m, f, k, aim, aimed, lp);
          act(home(g, f), f, k, aim);
        }
      });
      const from = DID.length;                             // what the network has pressed itself comes before that
      each((g, n) => {
        const [was, mine] = before[n];
        if (row) for (const f of g.fighters) if (f.bot < 0) f.saw = { x: f.x, y: f.y };
        for (let i = 0; i < steps && !g.winner; i++) step(g, dt);
        if (after) after(g);
        const done = !!g.winner || g.t > limit, more = [share(g, 0) - was[0], share(g, 1) - was[1]];
        // A win counts 1, health half its share: half of that my own and half my side's, against the other side's. With one on each side that's the same
        if (row) g.fighters.forEach((f, i) => row.got(per * n + i, ((left(f) - mine[i] + more[f.side]) / 2 - more[1 - f.side]) / 2 + (g.winner ? g.winner.side === f.side ? 1 : -1 : done ? -.5 : 0), done));
        if (done) { over(g.fight, g.winner ? g.winner.side : -1, g); g.over = true; }
      });
      if (row) for (let n = 0; n < side; n++) if (games[n] && games[n].broken) for (let j = per * n; j < per * (n + 1); j++) row.lost(j);
      if (heard) DID.forEach(heard);
      if (row) for (let j = 0; j < many; j++) {            // what the scripted ones have done meanwhile, in the network's words
        const f = fighters[j];
        if (!f || f.bot >= 0 || f.hp <= 0 || games[j / per | 0].broken) continue;
        const d = DID.find((o, n) => n >= from && o.f === f), { list, size, near, u } = f.eye, o = f.order;
        if (!d && !f.wakes) continue;
        const n = list.findIndex((e, i) => i < size && e.n === (d ? d.n : 0));
        if (d) { if (n >= 0) inside(f, () => row.chose(j, f, WALKS + n, needsAim(list[n]) ? nearestAim(f, d.s, d.x, d.y) : 0, needsAim(list[n]) ? d.s.free ? 2 : 1 : 0, 0)); }
        else if (o.type === 'attack') row.chose(j, f, WALKS + n, 0, 0, 0);
        else {
          const walks = o.type === 'move' || o.type === 'cast', a = w.angle(f.saw, o.type === 'move' ? o : near.spot) - u;
          row.chose(j, f, walks ? ((Math.round(a / (Math.PI / 8)) % 16) + 16) % 16 : WALKS - 1, 0, 0, 0);
        }
      }
      for (let n = 0; n < side; n++) if (games[n] && games[n].over) games[n] = null;
    }
  }
  const load = (v, floats) => { if (floats.length !== size) throw Error(`these weights are for another list of champions, runes and items: ${floats.length} numbers instead of ${size}`); F.set(floats, at.weights + v * size); for (const f of fighters) if (f && f.bot === v && f.brain.others) for (const o of [f.brain, ...f.brain.others]) o.turns = null; };
  return { L, ROW, size, side, per, many, games, fighters, network, aims, run, at, F, load, see };
}
module.exports = Object.assign(play, { open, layout, differs });
