'use strict';
// Says in numbers what every rune, item and button does, so that the network has an idea of one it has never seen. All of it comes from the page: the same moment is played twice,
// once with the thing and once without, and what's different is written down. Nobody writes a list, nothing here knows a name.
//   node describe.js page.html eyes.json about.json [an older about.json, or -] [the page it's from, or -] [champion files ...]        or from other scripts: describe(file, eyes, old, before, champs)
//   node describe.js signs page.html [champion files ...]        only the hashes of everything's code, to see what has changed
//   -> { probes: [champions used for trying things out], gear, button: { names: [what each number is], rows: { name: [numbers] } }, signs: { gear, who: { name: its code, as a hash } }, same: [whose code has changed, but hardly the fights] }
// old: what's described already and hasn't changed since keeps its numbers, or the network would decide differently about it. With the page from then it's fights that count and not the code
const fs = require('fs'), crypto = require('crypto'), world = require('./world.js'), { bots } = require('./weights.js');
const round = v => Math.round(v * 1e4) / 1e4, mean = l => l.reduce((a, b) => a + b, 0) / (l.length || 1);
const text = o => typeof o === 'function' ? o.toString() : o && typeof o === 'object' ? '{' + Object.keys(o).filter(k => !['desc', 'color', 'idle', 'vain'].includes(k)).map(k => k + ':' + text(o[k])).join() + '}' : JSON.stringify(o) ?? '';      // idle, vain: words about when it does nothing
const sign = (...o) => crypto.createHash('md5').update(o.map(text).join('|')).digest('hex').slice(0, 12);
const DT = 1 / 60;

const signsOf = ({ GEAR, CHAMPS, BASE, SKILLS, ORDER }) => ({ gear: Object.fromEntries(Object.keys(GEAR).map(id => [id, sign(GEAR[id])])), who: Object.fromEntries(ORDER.map(k => [k, sign(CHAMPS[k], BASE[k], SKILLS[k])])) });

// Does it still play the same in two versions of the page? Fights of everything that's there in both, with scripted bots and with random presses, compared to the last digit. When a rule changes for
// everybody, or somebody else plays differently, some of them part as well. So it's only something else once a quarter of 60 do
function plays(w, v, what, S) {
  const kind = what in w.GEAR ? 'gear' : 'who', { FIGHTS } = v, any = l => l[Math.floor(Math.random() * l.length)], both = v.ORDER.filter(k => w.ORDER.includes(k)), fit = id => v.GEAR[id].row !== undefined || v.GEAR[id].rows ? { runes: [id], items: [] } : { runes: [], items: [id] };
  const fight = (w, [seed, a, b, lv, brain, p, q]) => {
    w.seed(seed); const g = w.newGame(a, b, brain, brain, lv, undefined, undefined, p, q); let trace = 0;
    for (let i = 1; !g.winner && g.t < 30; i++) {
      if (!brain && i % 6 === 0 && g.t >= 0) for (const f of g.fighters) { const r = Math.random(); if (r < .3) w.tryCast(g, f, Math.floor(Math.random() * 4), f.foe.x, f.foe.y); else if (r < .4) w.useItem(g, f, Math.floor(Math.random() * 6), f.foe.x, f.foe.y); else f.order = r < .8 ? { type: 'attack' } : { type: 'move', x: f.x + Math.random() * 600 - 300, y: f.y + Math.random() * 600 - 300 }; }
      w.step(g, 1 / 60);
      for (const f of g.fighters) trace += f.hp * i + f.x + 3 * f.y + f.mp + f.cd[0] + 5 * f.cd[3];
    }
    return trace;
  };
  for (let n = 0, off = 0; off < 15; n++) {
    v.seed(n + 1); const lv = kind === 'who' ? FIGHTS[n % FIGHTS.length] : FIGHTS.at(-1), a = kind === 'who' ? what : both[n % both.length], b = any(both.filter(k => k !== a)), job = [n, a, b, lv, n % 2 ? 'hard' : null, kind === 'who' ? S.meet(a, lv) : fit(what), S.meet(b, lv)];
    if (fight(v, job) !== fight(w, job)) off++; else if (n - off === 44) return true;
  }
  return false;
}

const WANT = 'newGame, step, tryCast, useItem, usable, form, ready, span, bite, figures, speedOf, attackSpeed, reach, canTarget, helpless, dist, ORDER, CHAMPS, BASE, SKILLS, GEAR, HOOKS, STATS, FIGHTS, SHEET, RUNES, SHARDS, ITEMS';
function describe(file, eyes, old = null, before = null, champs = []) {
  const w = world(file, { eyes, champs, quiet: true, fast: true, want: WANT });
  const { HAND } = bots([]).sizes, { ORDER, GEAR, HOOKS, STATS } = w, signs = signsOf(w), low = w.FIGHTS[2], high = w.FIGHTS.at(-1);
  const fighter = (k, lv = high, gear) => w.newGame(k, k, null, null, lv, undefined, undefined, gear).fighters[0], sheet = (k, lv) => { const X = new Float32Array(w.SHEET); w.figures(fighter(k, lv).c, X); return [...X]; };

  // Four champions that are as different as possible from each other. They're used for everything that anybody can have, and stay the same when more champions come
  const sheets = Object.fromEntries(ORDER.map(k => [k, sheet(k, high)])), apart = (p, q) => Math.hypot(...sheets[p].map((v, i) => v - sheets[q][i]));
  let probes = old && old.probes.every(k => ORDER.includes(k)) ? old.probes : null;
  if (!probes) { probes = [ORDER.reduce((p, q) => mean(ORDER.map(k => apart(p, k))) > mean(ORDER.map(k => apart(q, k))) ? p : q)]; while (probes.length < 4) probes.push(ORDER.reduce((p, q) => Math.min(...probes.map(k => apart(p, k))) >= Math.min(...probes.map(k => apart(q, k))) ? p : q)); }

  // ---- what's measured while a scene is played, from my point of view ----
  const SEEN = ['physical', 'magic', 'true', 'taken', 'health', 'mana', 'shield', 'speed', 'attack speed', 'their speed', 'held', 'I moved', 'they moved', 'closer', 'busy', 'out of reach', 'cooldowns'];
  // Plays on for some seconds. each(g, me, foe) gives the orders. keep: health is put back to these shares after every step, so that nobody dies and healing always shows
  function watch(g, me, foe, secs, each, keep) {
    const out = SEEN.map(() => 0), did = { ...me.did }, taken = Object.values(foe.did).reduce((a, b) => a + b), mp = me.mp, from = [me.x, me.y, foe.x, foe.y], d = w.dist(me, foe), n = Math.round(secs / DT);
    let health = 0;
    for (let i = 0; i < n; i++) {
      if (keep) { me.hp = me.max * keep[0]; foe.hp = foe.max * keep[1]; }
      const was = me.hp / me.max;
      each(g, me, foe, i * DT); w.step(g, DT); health += me.hp / me.max - was;
      for (const [k, v] of [[6, me.shields.reduce((a, s) => a + s.v, 0) / me.max], [7, w.speedOf(me) / 400], [8, w.attackSpeed(me)], [9, w.speedOf(foe) / 400], [10, w.helpless(foe)], [14, !!me.cast || !!me.dash], [15, !w.canTarget(me)], [16, me.cd.reduce((a, b) => a + b, 0) / 40]]) out[k] += v / n;
      g.winner = null; if (g.t > 50) g.t = 5;              // the zone at the end of a fight would spoil it
    }
    ['physical', 'magic', 'true'].forEach((k, i) => { out[i] = (me.did[k] - did[k]) / foe.max; });
    out[3] = (Object.values(foe.did).reduce((a, b) => a + b) - taken) / me.max; out[4] = health; out[5] = (me.mp - mp) / 500;
    out[11] = Math.hypot(me.x - from[0], me.y - from[1]) / 500; out[12] = Math.hypot(foe.x - from[2], foe.y - from[3]) / 500; out[13] = (d - w.dist(me, foe)) / 500;
    return out;
  }
  const hold = f => { if (f.order.type !== 'hold') f.order = { type: 'hold' }; }, attack = f => { if (f.order.type !== 'attack') f.order = { type: 'attack' }; };
  const skills = (g, f) => { for (let i = 0; i < 4; i++) if (w.ready(f, i) && !f.cast) w.tryCast(g, f, i, f.foe.x, f.foe.y); };

  // ---- runes and items: eight scenes with it and without ----
  const both = (g, f) => { attack(f); skills(g, f); }, press = (g, f) => f.items.forEach((it, n) => { if (w.usable(f, it)) w.useItem(g, f, n, f.foe.x, f.foe.y); });
  const SCENES = {                                         // [how much health we have, what happens]
    'when attacking': [[.7, .7], (g, me, foe) => { attack(me); hold(foe); }], 'when using skills': [[.7, .7], (g, me, foe) => { hold(me); hold(foe); skills(g, me); }], 'when I do both': [[.7, .7], (g, me, foe) => { both(g, me); hold(foe); }],
    'when attacked': [[.7, .7], (g, me, foe) => { hold(me); both(g, foe); }], 'when I am low': [[.25, .7], (g, me, foe) => { both(g, me); both(g, foe); }], 'when they are low': [[.7, .25], (g, me, foe) => { both(g, me); both(g, foe); }],
    'after a walk': [[1, 1], (g, me, foe, t) => { hold(foe); if (t < 2.5) me.order = { type: 'move', x: me.x + (t % 1 < .5 ? 300 : -300), y: me.y }; else both(g, me); }], 'when pressed': [[.7, .7], (g, me, foe) => { attack(me); hold(foe); press(g, me); }] };
  const plain = new Map();                                 // what happens without anything
  function scene(name, gear, k, foe, lv) {
    w.seed(11);
    const g = w.newGame(k, foe, null, null, lv, undefined, undefined, gear), [me, him] = g.fighters, [keep, each] = SCENES[name];
    him.x = me.x + 120; me.mp = me.c.mp;
    while (g.t < 0) w.step(g, DT);
    return watch(g, me, him, 6, each, keep);
  }
  const tests = Object.keys(SCENES).flatMap(s => probes.flatMap((k, i) => [low, high].map(lv => [s, k, probes[(i + 1) % probes.length], lv])));
  function measured(id) {
    const out = {};
    for (const [s, k, foe, lv] of tests) {
      if (s === 'when pressed' && !GEAR[id].use) { SEEN.forEach(m => { out[`${m} ${s}`] = [0]; }); continue; }
      const key = [s, k, lv].join(), without = plain.get(key) || plain.set(key, scene(s, undefined, k, foe, lv)).get(key), rune = GEAR[id].row !== undefined || GEAR[id].rows;
      scene(s, rune ? { runes: [id], items: [] } : { runes: [], items: [id] }, k, foe, lv).forEach((v, i) => (out[`${SEEN[i]} ${s}`] ||= []).push(v - without[i]));
    }
    return Object.fromEntries(Object.entries(out).map(([k, l]) => [k, mean(l)]));
  }
  const changed = old ? ['gear', 'who'].flatMap(kind => Object.keys(signs[kind]).filter(k => (old.signs[kind][k] || signs[kind][k]) !== signs[kind][k])) : [], v = changed.length && before ? world(before, { quiet: true, fast: true, want: WANT }) : null, S = v && require('./setups.js')(v), same = v ? changed.filter(k => plays(w, v, k, S)) : [];
  const as = (kind, k) => old.signs[kind][k] === signs[kind][k] || same.includes(k), known = k => !!old && (GEAR[k] ? as('gear', k) && !!old.gear.rows[k] : as('who', k.split(' ')[0]) && !!old.button.rows[k]);
  // list: [name, whose it is, what it says about itself]. A list of numbers counts with its largest one, a function or an object only as being there. What only one or two have isn't in it, that would be a name
  // tag and no description. was: the older table     more(name): what else there is to say about it
  const SKIP = ['name', 'desc', 'color', 'rank', 'stats', 'derived', 'tree', 'group', 'kind', 'rows', 'idle', 'vain', 'setup', 'when', 'began', 'waiting'];
  function table(list, was, more) {
    const many = {}, all = Object.fromEntries(list.map(([id, whose, o]) => {
      const out = {}, note = (k, v) => { if (v) { out[k] = v; (many[k] ||= new Set()).add(whose); } };
      for (const k in o) { const v = o[k]; if (SKIP.includes(k)) continue; if (typeof v === 'number') note(k, Number.isFinite(v) ? v : 0); else if (typeof v === 'string') note(`${k}=${v}`, 1); else note(k, Array.isArray(v) && v.every(x => typeof x === 'number') ? Math.max(0, ...v) : v ? 1 : 0); }
      return [id, out];
    }));
    for (const id in all) all[id] = { ...Object.fromEntries(Object.entries(all[id]).filter(([k]) => many[k].size > 2)), ...more(id) };
    // What's the same for all of them says nothing, unless it was looked at before
    const ids = Object.keys(all), first = was ? was.names : [], value = (id, k) => round(all[id][k] || 0), names = [...first, ...new Set(ids.flatMap(id => Object.keys(all[id])).filter(k => !first.includes(k) && ids.some(id => value(id, k) !== value(ids[0], k))))];
    return { names, rows: Object.fromEntries(ids.map(id => [id, names.map((k, i) => known(id) && i < first.length ? was.rows[id][i] : value(id, k))])) };
  }
  const ids = eyes.gear.filter(id => GEAR[id]), worn = Object.fromEntries(ids.map(id => [id, probes.map(k => fighter(k, high, { runes: [id], items: [] }))]));
  const itself = id => Object.fromEntries(Object.keys(GEAR[id]).filter(k => k !== 'from').map(k => { const l = worn[id].map(f => f.gear[0][k]); return [HOOKS.includes(k) ? 'hears ' + k : k, typeof l[0] === 'number' ? mean(l) : l[0]]; }));
  const gives = id => Object.fromEntries(Object.keys(STATS).filter(k => typeof STATS[k] === 'number').map(k => ['stat ' + k, mean(worn[id].map(f => f.c.plus[k]))]));
  const gear = table(ids.map(id => [id, id, itself(id)]), old && old.gear, id => ({ ...gives(id), ...known(id) ? {} : measured(id) }));

  // ---- buttons: from real fights, moments in which it could be pressed and they were in reach. Played again up to there, then once with pressing it and once without ----
  const name = (f, n) => `${f.key} ${n} ${n ? w.form(f, n - 1).name : f.c.ranged ? 'ranged' : 'melee'}`, moments = {}, hers = k => k.split(' ')[0], wanted = new Set(eyes.buttons.filter(k => !known(k))), MANY = 8;
  function fight(o, until, seen) {
    w.seed(o.seed);
    const g = w.newGame(o.a, o.b, 'hard', 'hard', o.lv, undefined, undefined, o.gear);
    for (let i = 0; i < until && !g.winner && g.t < 40; i++) { w.step(g, DT); if (seen && g.t > 0 && i % 6 === 0) seen(g, i + 1); }
    return g;
  }
  const could = (g, me, n, slot) => { const foe = me.foe, d = w.dist(me, foe); return !g.winner && w.canTarget(foe) && (slot !== undefined ? w.usable(me, me.items[slot]) && d < 500 : n ? w.ready(me, n - 1) && !me.cast && d <= (w.span(w.form(me, n - 1)) || 2000) : d <= w.reach(me) && !me.cast && me.atkCd <= 0); };
  let runs = 0;
  function collect(o, slot) {                              // at most one moment of every button from each fight, any of them equally likely
    const here = {};
    fight(o, Infinity, (g, i) => { const [me] = g.fighters; for (let n = 0; n < (slot === undefined ? HAND : 1); n++) if (could(g, me, n, slot)) { const k = slot === undefined ? name(me, n) : o.gear.items[slot], h = here[k] ||= { n: 0 }; if ((i * 7919 + n) % ++h.n === 0) h.at = { ...o, step: i, key: n, slot }; } });
    for (const k in here) if (wanted.has(k) && here[k].at) (moments[k] ||= []).push(here[k].at);
  }
  for (const k of ORDER) {
    const mine = [...wanted].filter(b => hers(b) === k), foes = ORDER.filter(f => f !== k), few = b => (moments[b] || []).length < MANY, meet = (b, r) => collect({ a: k, b, lv: w.FIGHTS.at(-1 - r % 2), seed: ++runs });
    for (let r = 0; mine.length && r < 24 && (r < MANY || mine.some(few)); r++) meet(foes[(r * 5 + ORDER.indexOf(k)) % foes.length], r);
    for (const b of mine) { const from = foes.filter(f => eyes.buttons.includes(f + b.slice(k.length))); for (let r = 0; from.length && r < 2 * MANY && few(b); r++) meet(from[r % from.length], r); }      // what he only has against them, because it's an R that he has taken
  }
  for (const id of wanted) if (GEAR[id]) for (let r = 0; r < MANY; r++) collect({ a: ORDER[r * 5 % ORDER.length], b: ORDER[(r * 7 + 1) % ORDER.length], lv: high, seed: ++runs, gear: { runes: [], items: [id] } }, 0);
  const AFTER = { 'then nothing': (g, me, foe) => { hold(me); hold(foe); }, 'then attacks': (g, me, foe) => { attack(me); hold(foe); }, 'being attacked': (g, me, foe) => { hold(me); both(g, foe); } };
  function pressed(k) {
    const out = {}, l = (moments[k] || []).slice(0, MANY);
    for (const o of l) for (const [after, each] of Object.entries(AFTER)) {
      const [yes, no] = [true, false].map(press => {
        const g = fight(o, o.step), [me, foe] = g.fighters; w.seed(5);
        for (const f of [me, foe]) { f.brain = null; f.queued = null; hold(f); }
        if (press && o.slot !== undefined) w.useItem(g, me, o.slot, foe.x, foe.y); else if (press && o.key) w.tryCast(g, me, o.key - 1, foe.x, foe.y);
        return watch(g, me, foe, 2.5, press && !o.key && o.slot === undefined ? (...a) => { each(...a); attack(me); } : each);
      });
      SEEN.forEach((m, i) => (out[`${m}, ${after}`] ||= []).push(yes[i] - no[i]));
    }
    return { ...Object.fromEntries(Object.entries(out).map(([k, v]) => [k, mean(v)])), 'was measured': l.length ? 1 : 0 };
  }
  // The skill as the engine reads it, from a fight in which that form was there. An attack gets what the engine knows about one
  function engine(k) {
    if (GEAR[k]) { const it = fighter(probes[0], high, { runes: [], items: [k] }).items[0]; return { cd: it.rest, cast: it.hold || 0, r: it.r || 0, range: it.range || 0, walk: !!it.walk, bite: 0 }; }
    const [key, n] = k.split(' '), at = (moments[k] || [])[0], f = at ? fight(at, at.step).fighters[0] : fighter(key), foe = at ? f.foe : fighter(probes[0]);
    if (n === '0') return { cd: 1 / w.attackSpeed(f), cast: f.c.windup / w.attackSpeed(f), range: w.reach(f), speed: f.c.ranged || 0, bite: w.bite(f, 0, foe) / foe.max, isAttack: 1 };
    const s = [w.form(f, n - 1), ...f.c.skills, ...(f.c.also || [])].find(s => s && k === `${key} ${n} ${s.name}`) || f.c.skills[n - 1];
    return { ...s, bite: (s.power ? s.power(f, foe) : s.dmg || 0) * .7 / foe.max, wide: w.span(s) };
  }
  const button = table(eyes.buttons.map(k => [k, hers(k), engine(k)]), old && old.button, k => known(k) ? {} : pressed(k));
  describe.fresh = [ids.filter(id => !known(id)).length, wanted.size]; describe.rare = [...wanted].filter(k => (moments[k] || []).length < 3);
  return { probes, gear, button, signs, same };
}
module.exports = describe;

if (require.main === module && process.argv[2] === 'signs') process.stdout.write(JSON.stringify(signsOf(world(process.argv[3], { champs: process.argv.slice(4), quiet: true, want: 'GEAR, CHAMPS, BASE, SKILLS, ORDER' }))));
else if (require.main === module) {
  const given = s => s && s !== '-' ? s : null, [file, from, out, old, before, ...champs] = process.argv.slice(2), t = Date.now(), eyes = JSON.parse(fs.readFileSync(from, 'utf8')), d = describe(file, eyes, given(old) && JSON.parse(fs.readFileSync(old, 'utf8')), given(before), champs);
  fs.writeFileSync(out, JSON.stringify(d));
  console.log(`${describe.fresh[0]} of ${Object.keys(d.gear.rows).length} runes and items described with ${d.gear.names.length} numbers, ${describe.fresh[1]} of ${eyes.buttons.length} buttons with ${d.button.names.length}, tried out by ${d.probes.join(', ')}. ${((Date.now() - t) / 1000).toFixed(0)} s`);
  if (d.same.length) console.log('other code than before, but at least three quarters of the fights are the same:', d.same.join(', '));
  if (describe.rare.length) console.log('rarely or never possible in the fights:', describe.rare.join(', '));
}
