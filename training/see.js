'use strict';
// What will the trained bots see of a champion, and is there anything in its code that training can't live with?
//   node see.js page.html camille [champs/garen.js ...]        the files are only needed for champions that aren't in the page yet
// It plays the champion against everyone, half of the fights with its scripted bot and half pressing at random. See champions.md.
const world = require('./world.js'), [file, who, ...champs] = process.argv.slice(2);
if (!who) { console.log('node see.js page.html champion [champion files]'); process.exit(1); }

// What everyone can have. These have places of their own in the network. The rest belongs to one champion
const COMMON = ['stun', 'air', 'pin', 'root', 'hush', 'unarmed', 'immune', 'slow', 'haste', 'quick', 'numb', 'ghost', 'parry', 'evade', 'shield', 'drift', 'stuck', 'shred', 'bare', 'step',
  'stealth', 'revealed', 'blind', 'fear', 'charm', 'taunt', 'ground', 'undying', 'doom', 'zombie'];
const PLACES = ['walls', 'fields', 'zones', 'things'];
const want = 'newGame, step, tryCast, ORDER, POPULAR, makeFighter, form, W, H, CHAMPS';
const more = 'const USED = []; { const done = finishCast; finishCast = (g, f, outer) => { USED.push([f, f.cast.s]); return done(g, f, outer); }; }';
const open = quiet => world(file, { champs, quiet, more, want: want + ', USED' }), w = open(true), { newGame, step, tryCast, ORDER, POPULAR, W, H, USED } = w;
if (!w.CHAMPS[who]) { console.log(`no champion called ${who}. There are ${ORDER.join(', ')}`); process.exit(1); }

const near = v => v + (Math.random() - .5) * 300;
function monkey(g, f, tryCast) {
  const r = Math.random(), x = Math.random() < .7 ? near(f.foe.x) : Math.random() * W, y = Math.random() < .7 ? near(f.foe.y) : Math.random() * H;
  if (r < .35) tryCast(g, f, Math.floor(Math.random() * 4), x, y);
  else f.order = r < .8 ? { type: 'attack' } : { type: 'move', x, y };
}
// One fight, a frame at a time
function* bout(w, a, b, lv, brain, geared, no) {
  w.seed(no);
  const gear = c => geared && POPULAR[c] ? POPULAR[c][lv] : undefined, g = w.newGame(a, b, brain, brain, lv, undefined, undefined, gear(a), gear(b));
  for (let n = 0; !g.winner && g.t < 30; n++) {
    if (!brain && n % 6 === 0 && g.t > 0) for (const f of g.fighters) monkey(g, f, w.tryCast);
    w.step(g, 1 / 60);
    yield g;
  }
  return g;
}

const everyone = new Set(Object.keys(w.makeFighter(ORDER.find(c => !w.CHAMPS[c]({ rank: () => 1, atQ: v => v, atW: v => v, atE: v => v, atR: v => v, up: v => v, even: v => v, level: 1, ad: 1, bonus: 0, ap: 0, quick: 0 }).setup), 0, null, 1)));
const ENGINE = ['side', 'x', 'y', 'vx', 'vy', 'r', 'face', 'hp', 'max', 'lag', 'mp', 'flash', 'swing', 'atkCd', 'charge', 'fought', 'struck', 'foe'];
const fx = {}, nums = {}, places = {}, hidden = {}, uses = { hard: {}, any: {} }, wrong = new Set();
let no = 0;
for (const lv of [1, 3, 6, 9]) for (const foe of ORDER) for (const brain of ['hard', null]) {
  if (foe === who) continue;
  const left = ++no % 2, was = {};
  USED.length = 0;
  let me, frame = 0;
  for (const g of bout(w, left ? who : foe, left ? foe : who, lv, brain, no % 3, no)) {
    me = g.fighters[left ? 0 : 1];
    if (frame++ % 3) continue;
    for (const f of g.fighters) for (const k in f.fx) {
      const e = f.fx[k], s = (fx[k] ||= { on: { me: new Set(), foe: new Set() }, t: 0, v: 0, more: new Set() });
      s.on[f === me ? 'me' : 'foe'].add(foe); s.t = Math.max(s.t, e.t); s.v = Math.max(s.v, Math.abs(e.v));
      if (Number.isNaN(e.t + e.v)) wrong.add(`fx.${k} isn't a number`);
      for (const p in e) if (!['t', 'v', 'fade', 'end', 'stats', 'derived', 'r', 'by'].includes(p)) s.more.add(p);
    }
    for (const k of Object.keys(me)) {
      const v = me[k];
      if (ENGINE.includes(k)) continue;
      if (typeof v === 'number' || typeof v === 'boolean') {
        const s = (nums[k] ||= { lo: +v, hi: +v, moves: 0, clock: 0 });
        s.lo = Math.min(s.lo, v); s.hi = Math.max(s.hi, v);
        if (k in was && v !== was[k]) { s.moves++; if (Math.abs(v - g.t) < .06) s.clock++; }      // does it only ever become the time it is?
        was[k] = v;
        if (Number.isNaN(v)) wrong.add(`me.${k} isn't a number`);
      }
      else if (!everyone.has(k)) hidden[k] = Array.isArray(v) ? 'list' : typeof v;
    }
    for (let i = 0; i < 4; i++) { const s = w.form(me, i); if (s !== w.form(me, i)) wrong.add(`now() of ${me.c.skills[i].name} makes a new object every time`); for (const k in s) if (Number.isNaN(s[k])) wrong.add(`${k} of ${s.name} isn't a number`); }
    for (const list of PLACES) for (const p of g[list] || []) if (p.owner === me) { const s = (places[p.look || list] ||= { most: 0, t: 0, by: false }); s.t = Math.max(s.t, p.t); s.by ||= !!p.go; s.most = Math.max(s.most, g[list].filter(o => o.owner === me && o.look === p.look).length); }
    if (me.shades.length) (places.shades ||= { most: 0, t: 0 }).most = Math.max(places.shades.most, me.shades.length), places.shades.t = Math.max(places.shades.t, ...me.shades.map(s => s.t));
  }
  for (const [f, s] of USED) if (f === me) { uses.any[s.name] = 1; if (brain) uses.hard[s.name] = (uses.hard[s.name] || 0) + 1; }
}

const num = v => Array.isArray(v) ? v.map(num).join(' to ') : +v.toFixed(2), secs = t => t === Infinity ? 'for good' : num(t) + 's', list = a => a.join(', ') || '-';
const mine = Object.keys(fx).filter(k => !COMMON.includes(k)), on = side => mine.filter(k => fx[k].on[side].size > 1).map(k => `${k} (${secs(fx[k].t)}${fx[k].v ? `, up to ${num(fx[k].v)}` : ''}${fx[k].more.size ? `, but not its ${[...fx[k].more].join(' ')}` : ''})`);
const c = w.makeFighter(who, 0, null, 9).c, bad = [];
console.log(`${c.name}, as the trained bots see them\n`);
c.skills.forEach((s, i) => {
  const shape = s.aim === 'target' ? `range ${s.range}` : s.aim === 'self' ? s.r ? `radius ${s.r}` : 'no area' : ['range', 'w', 'arc', 'speed'].filter(k => s[k]).map(k => `${k} ${num(s[k])}`).join(', ');
  console.log(`  ${'QWER'[i]}  ${s.name}: aim ${s.aim}${s.free ? ', free' : ''}${s.covers ? ', its own area' : ''}, ${shape}, cooldown ${num(s.cd)}, cast ${num(s.cast)}, damage ${s.power ? 'from power()' : s.dmg ? num(s.dmg) : 'none'}${s.now ? ', has other forms' : ''}`);
  for (const k of ['name', 'cd', 'cast', 'aim']) if (s[k] === undefined) bad.push(`${s.name || 'QWER'[i]} has no ${k}`);
  if (!['line', 'cone', 'spot', 'self', 'target'].includes(s.aim)) bad.push(`${s.name} has an aim nobody knows: ${s.aim}`);
});
console.log(`\n  effects on them       ${list(on('me'))}\n  effects on the enemy  ${list(on('foe'))}\n  everyone's effects    ${list(COMMON.filter(k => fx[k]))}`);
console.log(`  numbers               ${list(Object.keys(nums).filter(k => nums[k].lo !== nums[k].hi).map(k => `${k} (${num(nums[k].lo)} to ${num(nums[k].hi)})`))}`);
console.log(`  places                ${list(Object.keys(places).map(k => `${k}${places[k].most > 1 ? ` x${places[k].most}` : ''} (${secs(places[k].t)}${places[k].by ? ', goes off' : ''})`))}`);
if (c.scenery) console.log(`  in the arena          ${c.scenery.map(s => `${s.look ? s.look + ' ' : ''}${num(s.w)} x ${num(s.h)} at ${num(s.x)}, ${num(s.y)}`).join(', ')}`);
console.log(`  used by the scripted bot, in ${no / 2} fights: ${list(Object.entries(uses.hard).map(([k, n]) => `${k} ${n}`))}\n`);

for (const k in hidden) bad.push(`me.${k} (${hidden[k]}) isn't seen by anyone. If it matters to a player, make it an effect, a number or a thing`);
for (const k in uses.any) if (!uses.hard[k]) bad.push(`the scripted bot never uses ${k}`);
for (const s of c.skills) if (!uses.any[s.name]) bad.push(`${s.name} was never used, not even at random`);
for (const s of c.scenery || []) if (!['x', 'y', 'w', 'h'].every(k => Number.isFinite(s[k]))) bad.push('something in the scenery isn\'t { x, y, w, h }');
for (const k in nums) if (nums[k].moves > 2 && nums[k].clock === nums[k].moves) bad.push(`me.${k} is a time stamp. Count down instead, or make it an effect`);

// Does a fight end the same with others going on at the same time, and with its pictures kept?
const end = g => [g.t, ...g.fighters.flatMap(f => [f.hp, f.x, f.y])].map(v => v.toFixed(6)).join(' ');
const alone = [], loud = open(false), jobs = ORDER.flatMap((foe, i) => [[who, foe, 9, 'hard', true, 500 + i], [foe, who, 6, null, true, 600 + i]]);
for (const j of jobs) { let g; for (g of bout(w, ...j)); alone.push(end(g)); }
const going = jobs.map(j => ({ run: bout(w, ...j), dice: null }));
for (let live = true; live;) { live = false; for (const r of going) if (!r.over) { live = true; if (r.dice !== null) w.dice(r.dice); const n = r.run.next(); r.dice = w.dice(); if (n.done) r.over = true; else r.g = n.value; } }
if (going.some((r, i) => end(r.g) !== alone[i])) bad.push('fights going on at the same time change each other: something is kept outside of the fighters and the game');
jobs.forEach((j, i) => { let g; for (g of bout(loud, ...j)); if (end(g) !== alone[i]) wrong.add('a fight ends differently without its pictures: a rule depends on show() or say()'); });

bad.push(...wrong);
console.log(bad.length ? 'To look at:\n' + bad.map(b => '- ' + b).join('\n') : 'Nothing to look at.');
