'use strict';
// Finds out what the trained bots have to look at, by watching fights: which effects there are, which of them belong to one champion, what numbers and places
// champions keep, and how big all that gets. Nobody writes lists. The result is EYES in bots.js, and is saved with the weights.
//   node eyes.js page.html [out.json] [fights per pair and level] [fighters on a side] [old.json] [champion files ...]          or from other scripts: eyes(file, champs, rounds, team, old)
// old: what a network looks at already. All of that keeps its name, place and scale, and what's new goes behind it. So the network still understands everything it knows. Then only pairs with somebody new are watched
const fs = require('fs'), path = require('path'), world = require('./world.js'), { landOf } = require('./weights.js').bots([]);

const SKIP = ['fighters', 'shots', 'timers', 'vis'];       // lists of the game that observe() sees in its own way, or that nobody can see
const round = v => +v.toPrecision(2);
// Effects that belong to nobody, even while only one champion has them, or none yet: [name, its usual time, its usual strength]
const SHARED = [['stealth', 3, 0], ['revealed', 4, 0], ['blind', 3, 0], ['fear', 1.5, 0], ['charm', 1.5, 0], ['taunt', 1.5, 0], ['ground', 2, 0], ['undying', 5, 0]];

function eyes(file, champs = [], rounds = 1, team = 1, old = null) {
  const w = world(file, { champs, quiet: true, fast: true, want: 'newGame, step, tryCast, useItem, form, ORDER, FIGHTS, RUNES, SHARDS, ITEMS, GEAR, W, H' }), S = require('./setups.js')(w), { ORDER } = w;
  const fx = {}, nums = {}, spots = {}, sides = {}, forms = {}, scenery = new Set(), any = l => l[Math.floor(Math.random() * l.length)];
  const places = {}, known = new Set(old && ORDER.some(k => !old.who.includes(k)) ? old.who : []);                // places: how many each champion has in the arena
  w.seed(1);
  // half of the fights by the scripted bots, half pressing at random, so that what bots never do turns up as well
  for (let n = 0; n < rounds; n++) for (const lv of w.FIGHTS) for (const a of ORDER) for (const b of ORDER) if (a !== b && !(known.has(a) && known.has(b))) {
    const wild = Math.random() < .5, brain = wild ? null : 'hard', g = w.newGame(a, b, brain, brain, lv, undefined, undefined, S.meet(a, lv), S.meet(b, lv)), was = g.fighters.map(f => ({ ...f }));
    for (let i = 0; !g.winner && g.t < 25; i++) {
      if (wild && i % 6 === 0 && g.t >= 0) for (const f of g.fighters) {
        const near = v => v + (Math.random() - .5) * 400, r = Math.random();
        if (r < .35) w.tryCast(g, f, Math.floor(Math.random() * 4), near(f.foe.x), near(f.foe.y)); else if (r < .38) w.useItem(g, f, Math.floor(Math.random() * 6), f.foe.x, f.foe.y);
        else f.order = r < .8 ? { type: 'attack' } : { type: 'move', x: Math.random() * w.W, y: Math.random() * w.H };
      }
      w.step(g, 1 / 60);
      if (i % 3) continue;
      g.fighters.forEach((f, side) => {
        const { key } = f, foe = f.foe.key, all = forms[key] ||= Array.from({ length: 5 }, () => new Set());
        all[0].add(f.c.ranged ? 'ranged' : 'melee'); for (let n = 0; n < 4; n++) all[n + 1].add(f.c.skills[n].name).add(w.form(f, n).name);
        for (const k in f.fx) {
          const e = f.fx[k], s = fx[k] ||= { on: new Set(), from: new Set(), pairs: 0, t: 0, lo: Infinity, hi: -Infinity };
          s.on.add(key); s.from.add(foe); s.t = Math.max(s.t, Number.isFinite(e.t) ? e.t : 0); s.lo = Math.min(s.lo, e.v); s.hi = Math.max(s.hi, e.v);
          (s.pair ||= new Set()).add(key + ' ' + foe);
        }
        for (const k in f) {
          const v = f[k];
          if ((typeof v === 'number' || typeof v === 'boolean') && v !== was[side][k]) { const s = (nums[k] ||= {})[key] ||= { most: 0, foes: new Set() }; s.foes.add(foe); if (Number.isFinite(+v)) s.most = Math.max(s.most, Math.abs(v)); was[side][k] = v; }
          if (Array.isArray(v)) for (const p of v) if (p && p.x !== undefined && p.t !== undefined && !p.owner) spot(f, k, p, p.slot);
        }
        if (f.vitals.length) (sides[key] ||= { foes: new Set() }).foes.add(foe);
        if (f.c.scenery) { places[key] = Math.max(places[key] || 0, f.c.scenery.length); for (const s of f.c.scenery) scenery.add(landOf(key, s)); }
      });
      for (const list in g) if (Array.isArray(g[list]) && !SKIP.includes(list)) for (const p of g[list]) spot(p.owner, list, p, p.look);
    }
  }
  function spot({ key, foe }, list, p, kind = null) {
    const s = (spots[key] ||= {})[list + ' ' + kind] ||= { list, kind, t: 0, turned: false, foes: new Set() };
    s.foes.add(foe.key);
    if (Number.isFinite(p.t)) s.t = Math.max(s.t, p.t);
    if (p.a) s.turned = true;
  }

  const taken = (all, c) => [...all[c].foes].every(foe => all[foe]);      // he only has it against those who have it, too: it's from an R that he has taken. There's no room for all of those, and he sees the effects as his enemy's
  const own = Object.fromEntries(ORDER.map(k => [k, { body: [], marks: [], spots: [], sides: !!sides[k] && !taken(sides, k) }])), common = [], shared = new Set([...SHARED, ...old ? old.common : []].map(([k]) => k));
  const has = (c, k) => !!old && !!old.own[c] && [...old.own[c].body, ...old.own[c].marks].some(([name]) => name === k), theirs = new Set(ORDER.flatMap(c => Object.keys(fx).filter(k => has(c, k))));      // effects that the network knows as somebody's own
  const entry = (k, s, always) => [k, round(Math.min(s.t || 1, 10)), s.hi > s.lo || (always && s.hi) ? round(Math.max(Math.abs(s.lo), Math.abs(s.hi))) : 0];
  for (const k of Object.keys(fx).sort()) {
    if (shared.has(k)) continue;
    const s = fx[k], pairs = [...s.pair].map(p => p.split(' ')), all = ORDER.filter(c => pairs.every(p => p.includes(c))), whose = all.some(c => has(c, k)) ? all.filter(c => has(c, k)) : all;
    if (whose.length !== 1 && theirs.has(k)) { for (const c of s.on) own[c].body.push(entry(k, s)); continue; }        // it used to be somebody's own, so it's everybody's own now
    if (whose.length !== 1) { common.push(entry(k, s, true)); continue; }         // several champions have it, or gear, or it was only seen in a single pairing
    const [c] = whose;
    if (s.on.has(c)) own[c].body.push(entry(k, s));
    if (s.from.has(c)) own[c].marks.push(entry(k, s));
  }
  // numbers of a fighter that change for everybody are the engine's, and look() has its own way with some. hid says the same as unseen
  const bots = fs.readFileSync(path.join(__dirname, 'bots.js'), 'utf8'), looked = new Set([...bots.slice(bots.indexOf('function look('), bots.indexOf('function watch(')).matchAll(/\bf\.(\w+)/g)].map(m => m[1])).add('hid');
  for (const k of Object.keys(nums).sort()) { const who = Object.keys(nums[k]); if (who.length < ORDER.length && !looked.has(k)) for (const c of who) if (nums[k][c].most && !taken(nums[k], c)) own[c].body.push([k, 0, round(nums[k][c].most)]); }
  for (const c in spots) for (const [k, s] of Object.entries(spots[c])) if (!taken(Object.fromEntries(Object.entries(spots).filter(([, l]) => l[k]).map(([c, l]) => [c, l[k]])), c)) own[c].spots.push([s.list, s.kind, round(Math.min(s.t || 1, 10)), s.turned]);

  if (old) {
    const first = (was, now, name) => [...was, ...now.filter(e => !was.some(o => name(o) === name(e)))], place = ([list, look]) => `${list} ${look}`;
    common.splice(0, common.length, ...first(old.common, common, ([k]) => k));
    for (const k of ORDER) { const was = old.own[k] || { body: [], marks: [], spots: [] }, now = own[k]; for (const l of ['body', 'marks']) now[l] = first(was[l], now[l], ([n]) => n); now.spots = first(was.spots, now.spots, place); now.sides = now.sides || !!was.sides; }
  }
  common.push(...SHARED.filter(([k]) => !common.some(([name]) => name === k)));
  const wide = l => l.reduce((n, [, t, v]) => n + !!t + !!v, 0), all = Object.values(own), up4 = n => Math.ceil(n / 4) * 4, gear = [...Object.keys(w.RUNES), ...Object.keys(w.SHARDS), ...Object.keys(w.ITEMS)];
  for (const o of all) o.size = wide(o.body);
  const buttons = [...ORDER.flatMap(k => forms[k].flatMap((names, n) => [...names].sort().map(name => `${k} ${n} ${name}`))), ...Object.keys(w.ITEMS).filter(k => w.ITEMS[k].use)];
  const traits = up4(Math.max(...all.map(o => o.size + o.spots.reduce((n, s) => n + (s[3] ? 6 : 4), 0) + (o.sides ? 11 : 0)))), marks = up4(Math.max(...all.map(o => wide(o.marks))));
  const most = Object.values(places).sort((p, q) => q - p).slice(0, 2 * team).reduce((a, b) => a + b, 0);      // places in the arena that the fighters can have together. Nobody meets his own kind
  const behind = (was, now, there) => [...was.filter(there), ...now.filter(k => !was.includes(k))], before = { who: [], gear: [], buttons: [], lands: [], sites: 0, ...old };
  const made = { gear: behind(before.gear, gear, k => w.GEAR[k]), buttons: behind(before.buttons, buttons, k => w.GEAR[k] || ORDER.includes(k.split(' ')[0])), lands: behind(before.lands, [...scenery].sort(), k => ORDER.includes(k.split(' ')[0])), sites: Math.max(before.sites, most), common, own, traits, marks, team, list: up4(5 * (2 * team - 1) + 6) };
  // effects that the code gives somebody, but that never came up
  const named = new Set(w.text.slice(0, -1).flatMap(code => [...code.matchAll(/\b(?:give|extend|lend|control)\((?:g, )?[\w.]+, '(\w+)'/g)].map(m => m[1])));
  eyes.missing = [...named].filter(k => k !== 'name' && !fx[k]);
  return { who: behind(before.who, ORDER, k => ORDER.includes(k)), ...made };
}
module.exports = eyes;

if (require.main === module) {
  const [file, out, rounds, team, old, ...champs] = process.argv.slice(2), t = Date.now(), e = eyes(file, champs, +rounds || 1, +team || 1, old && old !== '-' ? JSON.parse(fs.readFileSync(old, 'utf8')) : null);
  if (out) fs.writeFileSync(out, JSON.stringify(e));
  console.log(`${e.who.length} champions, ${e.gear.length} runes and items, ${e.buttons.length} buttons, up to ${e.traits} numbers and ${e.marks} marks for one champion, places in the arena: ${e.lands.join(', ') || 'none'}, ${((Date.now() - t) / 1000).toFixed(0)} s`);
  console.log('common  ', e.common.map(([k, t, v]) => `${k} ${t}s${v ? ' x' + v : ''}`).join(', '));
  for (const k of e.who) { const o = e.own[k], l = a => a.map(([n, t, v]) => `${n}${t ? ` ${t}s` : ''}${v ? ` x${v}` : ''}`).join(', ') || '-'; console.log(k.padEnd(12), `| on itself ${l(o.body)} | on the enemy ${l(o.marks)} | places ${o.spots.map(([a, b, t, d]) => `${a}${b === null ? '' : ':' + b} ${t}s${d ? ' turned' : ''}`).join(', ') || '-'}${o.sides ? ' | vitals' : ''}`); }
  if (eyes.missing.length) console.log('In the code, but never seen:', eyes.missing.join(', '));
}
