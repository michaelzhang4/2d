'use strict';
// Is everything here still right? For after a change to the game or to these files. Takes a minute or two, needs no training: the networks it uses know nothing.
//   node check.js page.html eyes.json                   do the faster copies of the game play the same fights, and does sight.js see the same as observe()? The page's network against the workers', plain JavaScript against WebAssembly,
//                                                       any number that isn't one, does the order of runes, items, places and fighters matter, does anybody break out of a stun before they can have
//                                                       noticed it. Then all of that again with made-up fights of four
//   node check.js copies page.html [champion files]     only the first of these. learn.py asks for it when the game has changed
//   node check.js grown page.html old-run new-run       does the network that has grown decide exactly as before in fights without anything new? Folders of learn.py
// Also:  learn.py --check  compares the workers with the trainer
const fs = require('fs'), path = require('path'), world = require('./world.js'), play = require('./play.js'), W = require('./weights.js'), inputs = require('./inputs.js'), args = process.argv.slice(2), read = f => JSON.parse(fs.readFileSync(f, 'utf8'));
const WANT = 'scores, aims, makeNet, decide, helpless, CHAMPS, get NET() { return NET; }, set NET(v) { NET = v; }, set EYES(v) { EYES = v; }', any = l => l[Math.floor(Math.random() * l.length)];
const wrong = [], say = (ok, text) => { console.log(`${ok ? 'fine ' : 'WRONG'}  ${text}`); if (!ok) wrong.push(text); }, bare = b => { for (const o of [b, ...b.others]) o.turns = null; };
// All scores of the page's network for this fighter, after observe(): ways to walk, buttons, aims
function answers(w, me) {
  const b = me.brain; bare(b);
  const y = w.scores(me), out = [...w.NET.F.subarray(y, y + w.WALKS + b.size)];
  for (let i = 0; i < b.size; i++) if (w.needsAim(b.list[i])) { const p = w.aims(me, i); out.push(...w.NET.F.subarray(p, p + w.AIMS)); }
  return out;
}
const apart = (p, q) => p.length === q.length ? p.reduce((m, v, i) => Math.max(m, Math.abs(v - q[i])), 0) : Infinity;
const looks = (w, g, me) => { const { NET } = w; me.brain = w.trainedBrain(); w.seed(9); for (let i = 0; i < 4; i++) w.observe(g, me, NET.F, NET.at.x); };       // four times, since it sees things late

// Scripted bots and random presses, all champions, levels and set-ups, in the game as it is and in the copies that fast.js has changed
function copies(page, champs = [], many = 200) {
  const want = 'newGame, step, tryCast, useItem, ORDER, FIGHTS, RUNES, SHARDS, ITEMS, W, H', [slow, ...quick] = [{}, { fast: true }, { faster: true }].map(o => world(page, { quiet: true, want, champs, ...o })), S = require('./setups.js')(slow);
  const fight = (w, n, [a, b, lv, brain, p, q]) => {
    w.seed(n); const g = w.newGame(a, b, brain, brain, lv, undefined, undefined, p, q); let trace = 0;
    for (let i = 1; !g.winner && g.t < 40; i++) {
      if (!brain && i % 6 === 0 && g.t >= 0) for (const f of g.fighters) { const r = Math.random(); if (r < .3) w.tryCast(g, f, Math.floor(Math.random() * 4), f.foe.x, f.foe.y); else if (r < .4) w.useItem(g, f, Math.floor(Math.random() * 6)); else f.order = r < .8 ? { type: 'attack' } : { type: 'move', x: Math.random() * w.W, y: Math.random() * w.H }; }
      w.step(g, 1 / 60);
      for (const f of g.fighters) trace += f.hp * i + f.x + 3 * f.y + f.mp + f.cd[0] + 5 * f.cd[3];
    }
    return [g.t, trace, ...g.fighters.map(f => f.hp)].join();
  };
  let same = 0, odd = '';
  for (let n = 0; n < many; n++) { slow.seed(n + 1); const lv = any(slow.FIGHTS), a = any(slow.ORDER), b = any(slow.ORDER), job = [a, b, lv, n % 2 ? 'hard' : null, S.meet(a, lv), S.meet(b, lv)]; const was = fight(slow, n, job); try { same += quick.every(w => fight(w, n, job) === was); } catch (e) { odd ||= `. ${String(e.stack).split('\n').slice(0, 5).join(' ')}`; } }
  say(same === many && quick.at(-1).faster, `the faster copies of the game play ${same} of ${many} fights exactly like the page${odd}`);
}

function machinery(page, eyes) {
  const w = play.open(page, eyes, { want: WANT }), S = require('./setups.js')(w), names = inputs(eyes).row, duos = eyes.team > 1, team = duos ? 'four fighters: ' : '';
  if (duos) Object.assign(w, require('./duos.js')(w));
  const make = w.make || (({ lv, all: [p, q] }) => w.newGame(p.key, q.key, 'trained', 'trained', lv, undefined, undefined, p.gear, q.gear)), homes = eyes.lands.map(k => k.split(' ')[0]), one = (lv, bot) => { const key = any(homes.length && Math.random() < .3 ? homes : eyes.who); return { key, gear: S.meet(key, lv), bot }; };      // those with places in the arena come up more often
  const looked = {}, off_ = w.glance ? play.differs(w, eyes, 250, 60, looked) : 'it can\'t be used';
  say(!off_, `${team}sight.js sees the same as observe() in ${looked.looks} looks${off_ ? `, no: ${off_}` : ''}`);
  w.seed(5);

  // ---- the page's network, the workers' and the one without WebAssembly ----
  const hall = play(w, eyes, { side: 6, versions: 2 }), net = w.NET = w.makeNet(eyes), weights = [0, 1].map(() => W.random(eyes)), { L, at } = hall, WA = global.WebAssembly;
  delete global.WebAssembly; const plain = w.makeNet(eyes); global.WebAssembly = WA;
  say(net.weights[1] - net.weights[0] === hall.size && names.length === hall.ROW, `${team}${hall.size} weights and ${hall.ROW} numbers a decision, on every side`);
  weights.forEach((l, v) => hall.load(v, l));
  let n = 0, off = 0, slow = 0, compared = 0, sites = 0, most = 0; const bad = new Set(), big = {};
  const chose = (j, f) => {
    const x = hall.X.subarray(j * hall.ROW, (j + 1) * hall.ROW);
    x.forEach((v, i) => { if (!Number.isFinite(v)) bad.add(names[i]); else if (Math.abs(v) > 3) big[names[i]] = Math.max(big[names[i]] || 0, Math.abs(v)); });
    if (++n % 9) return;
    const b = f.brain, kept = [b, ...b.others].map(o => o.turns), own = [];
    for (const m of [net, plain]) { m.F.set(weights[f.bot], m.weights[0]); m.F.set(x, m.at.x); w.NET = m; own.push(answers(w, f)); }
    const theirs = [...hall.F.subarray(at.y + j * L.choices, at.y + j * L.choices + w.WALKS + b.size)]; b.list.slice(0, b.size).forEach((e, i) => { if (w.needsAim(e)) { const p = hall.aims(j, i, e, f.bot); theirs.push(...hall.F.subarray(p, p + w.AIMS)); } });
    off = Math.max(off, apart(own[0], theirs)); slow = Math.max(slow, apart(own[0], own[1])); most = Math.max(most, ...own[0].map(Math.abs)); compared++; sites += !!b.sites.length; w.NET = net;
    [b, ...b.others].forEach((o, i) => { o.turns = kept[i]; });
  };
  hall.run({ chose, ticks: 150, next: () => { const lv = any(w.FIGHTS), all = [one(lv, any([0, 1, 'hard'])), one(lv, any([0, 1]))]; if (duos && Math.random() < .7) all.push(one(lv, any([0, 1, 'hard'])), one(lv, any([0, 1]))); return { lv, all }; } });
  say(off < 1e-5, `${team}the page's network and the workers' come to the same: ${compared} decisions, ${sites} of them with places in the arena, differ by ${off.toExponential(1)} at most, with scores up to ${most.toFixed(1)}`);
  say(slow < 1e-4, `${team}without WebAssembly they differ by ${slow.toExponential(1)}`);
  say(!bad.size, `${team}everything it sees is a number${bad.size ? `, but not ${[...bad].join(', ')}` : ''}${Object.keys(big).length ? `. Rather large: ${Object.entries(big).map(([k, v]) => `${k} ${v.toFixed(1)}`).join(', ')}` : ''}`);

  // ---- order ----
  net.F.set(weights[0], net.weights[0]); w.NET = net;
  let gear = 0, slots = 0, order = 0, tries = 0;
  for (let i = 0; i < 40; i++) {
    const lv = any(w.FIGHTS.slice(1)), g = make({ lv, all: Array.from({ length: 2 * eyes.team }, () => one(lv, 'hard')) }), me = g.fighters[0], until = 2 + Math.random() * 6;
    for (const f of g.fighters) f.brain = null;
    for (let s = 0; g.t < until && !g.winner && s < 2000; s++) { if (s % 20 === 0) for (const f of g.fighters) f.order = Math.random() < .5 ? { type: 'attack' } : { type: 'move', x: Math.random() * 2000 + 100, y: Math.random() * 1000 + 100 }; (w.step)(g, 1 / 60); }
    if (g.winner || me.hp <= 0) continue;
    tries++; looks(w, g, me); const was = answers(w, me);
    for (const f of g.fighters) { f.gear.reverse(); if (f.c.scenery) f.c = { ...f.c, scenery: f.c.scenery.toReversed() }; } looks(w, g, me); gear = Math.max(gear, apart(was, answers(w, me)));
    const mine = me.items; me.items = mine.toReversed(); looks(w, g, me); slots = Math.max(slots, apart([...was].sort(), answers(w, me).sort())); me.items = mine;
    if (duos) { const l = g.fighters; g.fighters = [l[0], l[3], l[2], l[1]]; looks(w, g, me); order = Math.max(order, apart(was, answers(w, me))); g.fighters = l; }
  }
  say(gear < 1e-6 && slots < 1e-5, `${team}turning round everybody's runes, items and places changes nothing (${gear.toExponential(1)}), nor does using other slots (${slots.toExponential(1)}), ${tries} tries`);
  if (duos) return say(order < 1e-6, `${team}swapping the two enemies in the list changes nothing (${order.toExponential(1)})`);

  // ---- nobody can break out of a hold before they've noticed it ----
  let soonest = Infinity, times = 0;
  const free = eyes.who.filter(k => /frees: true/.test(w.CHAMPS[k])), lv = w.FIGHTS.at(-1);
  for (let i = 0; i < 400 && times < 60 && free.length; i++) {
    const key = any(free), g = w.newGame(key, any(eyes.who), 'trained', null, lv, undefined, undefined, S.meet(key, lv)), me = g.fighters[0]; let since = null;
    while (g.t < 6 && !g.winner) {
      if (g.t > 1 && !w.helpless(me) && Math.random() < .02) me.fx.stun = { t: 1.5, v: 0 };
      if (w.helpless(me)) since ??= g.t; else since = null;
      const from = w.DID.length; w.step(g, 1 / 60);
      for (const d of w.DID.slice(from)) if (d.f === me && since !== null) { soonest = Math.min(soonest, g.t - since); times++; }
      w.DID.length = 0;
    }
  }
  say(soonest >= .2, `whoever is held breaks out after ${soonest.toFixed(2)} s at the earliest, seen ${times} times, by ${free.join(', ') || 'nobody'}`);
}

function grown(page, from, to) {
  const [old, now] = [from, to].map(d => ({ eyes: read(path.join(d, 'eyes.json')), floats: W.load(path.join(d, 'last.f32')) })), w = play.open(page, now.eyes, { want: WANT }), S = require('./setups.js')(w);
  const nets = [old, now].map(({ eyes, floats }) => { const know = () => { w.EYES = eyes; w.TRAINED.splice(0, w.TRAINED.length, ...eyes.who); }; know(); const net = w.makeNet(eyes); net.F.set(floats, net.weights[0]); return { net, know }; });
  const who = old.eyes.who.filter(k => now.eyes.who.includes(k)), news = now.eyes.gear.filter(k => !old.eyes.gear.includes(k)); let off = 0, n = 0, most = 0, same = 0;
  w.seed(4);
  for (let i = 0; i < 120; i++) {
    const lv = any(w.FIGHTS), a = any(who), b = any(who), ga = S.meet(a, lv), gb = S.meet(b, lv); if ([ga, gb].some(g => g && [...g.runes, ...g.items].some(id => news.includes(id)))) continue;
    const g = w.newGame(a, b, 'hard', 'hard', lv, undefined, undefined, ga, gb), minds = g.fighters.map(() => nets.map(() => w.trainedBrain()));
    for (let s = 0; !g.winner && g.t < 20; s++) {
      w.step(g, 1 / 60); if (g.t < 0 || s % 6 || g.winner) continue;
      g.fighters.forEach((f, j) => {
        const { brain } = f, dice = w.dice(), out = nets.map(({ net, know }, m) => { know(); w.NET = net; w.dice(dice); f.brain = minds[j][m]; w.observe(g, f, net.F, net.at.x); return s % 30 ? null : answers(w, f); }); f.brain = brain;
        if (out[0]) { n++; off = Math.max(off, apart(...out)); most = Math.max(most, ...out[0].map(Math.abs)); same += out[0].indexOf(Math.max(...out[0])) === out[1].indexOf(Math.max(...out[1])); }
      });
    }
  }
  say(off < 1e-4 && n > 500, `without anything new the network decides as before it has grown: ${n} moments, scores up to ${most.toFixed(1)} differ by ${off.toExponential(1)} at most. New: ${[...now.eyes.who.filter(k => !who.includes(k)), ...news].join(', ') || '-'}, ${now.eyes.team} on a side`);
}

if (args[0] === 'grown') grown(...args.slice(1));
else if (args[0] === 'copies') copies(args[1], args.slice(2));
else { const eyes = read(args[1]); copies(args[0]); machinery(args[0], eyes); if (eyes.team === 1) machinery(args[0], { ...eyes, team: 2, list: Math.ceil((5 * 3 + 6) / 4) * 4 }); }
console.log(wrong.length ? `${wrong.length} things are wrong` : 'all fine');
process.exit(wrong.length ? 1 : 0);
