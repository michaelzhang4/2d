'use strict';
// Is everything here still right? For after a change to the game or to these files. Takes a minute or two, needs no training: the networks it uses know nothing.
//   node check.js page.html eyes.json                   do the faster copies of the game play the same fights, and does sight.js see the same as observe()? The page's network against the workers', plain JavaScript against WebAssembly,
//                                                       any number that isn't one, does the order of runes, items, places and fighters matter, does anybody break out of a stun before they can have
//                                                       noticed it. Then all of that again with made-up fights of four
//   node check.js copies page.html [champion files]     only the first of these. learn.py asks for it when the game has changed
//   node check.js grown page.html new-run old-page.html old-run old-scripts      does the network that has grown still play exactly as before, against everybody it knew? Folders of learn.py, and the scripts from then
// Also:  learn.py --check  compares the workers with the trainer
const fs = require('fs'), path = require('path'), world = require('./world.js'), play = require('./play.js'), W = require('./weights.js'), inputs = require('./inputs.js'), args = process.argv.slice(2), read = f => JSON.parse(fs.readFileSync(f, 'utf8'));
const WANT = 'scores, aims, makeNet, decide, helpless, CHAMPS, get NET() { return NET; }, set NET(v) { NET = v; }, set EYES(v) { EYES = v; }', any = l => l[Math.floor(Math.random() * l.length)], but = (l, not) => l.filter(k => k !== not);      // nobody fights his own kind
// The game has no fights of four yet, and the kits don't have to know about them: what's wrong there only gets said
const wrong = [], say = (ok, text) => { const later = text.startsWith('four fighters'); console.log(`${ok ? 'fine ' : later ? 'later' : 'WRONG'}  ${text}`); if (!ok && !later) wrong.push(text); }, bare = b => { for (const o of [b, ...b.others]) o.turns = null; };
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
function copies(page, champs = []) {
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
  const many = 12 * slow.ORDER.length; let same = 0, odd = '';
  for (let n = 0; n < many; n++) { slow.seed(n + 1); const lv = any(slow.FIGHTS), a = any(slow.ORDER), b = any(but(slow.ORDER, a)), job = [a, b, lv, n % 2 ? 'hard' : null, S.meet(a, lv), S.meet(b, lv)]; const was = fight(slow, n, job); try { same += quick.every(w => fight(w, n, job) === was); } catch (e) { odd ||= `. ${String(e.stack).split('\n').slice(0, 5).join(' ')}`; } }
  say(same === many && quick.at(-1).faster, `the faster copies of the game play ${same} of ${many} fights exactly like the page${odd}`);
}

function machinery(page, eyes) {
  const w = play.open(page, eyes, { want: WANT }), S = require('./setups.js')(w), names = inputs(eyes).row, duos = eyes.team > 1, team = duos ? 'four fighters: ' : '';
  if (duos) Object.assign(w, require('./duos.js')(w));
  const make = w.make || (({ lv, all: [p, q] }) => w.newGame(p.key, q.key, 'trained', 'trained', lv, undefined, undefined, p.gear, q.gear)), homes = eyes.lands.map(k => k.split(' ')[0]);
  const some = (lv, bots, ...keys) => { while (keys.length < bots.length) { const k = any(homes.length && Math.random() < .3 ? homes : eyes.who); if (!keys.includes(k)) keys.push(k); } return { lv, all: keys.map((key, i) => ({ key, gear: S.meet(key, lv), bot: bots[i] })) }; };      // those with places in the arena come up more often
  const looked = {}, off_ = w.glance ? play.differs(w, eyes, 12 * eyes.who.length, 60, looked) : 'it can\'t be used';
  say(!off_, `${team}sight.js sees the same as observe() in ${looked.looks} looks${off_ ? `, no: ${off_}` : ''}`);
  w.seed(5);

  // ---- the page's network, the workers' and the one without WebAssembly ----
  const hall = play(w, eyes, { side: 6, versions: 2 }), net = w.NET = w.makeNet(eyes), weights = [0, 1].map(() => W.random(eyes)), { L, at } = hall, WA = global.WebAssembly;
  delete global.WebAssembly; const plain = w.makeNet(eyes); global.WebAssembly = WA;
  say(net.weights[1] - net.weights[0] === hall.size && names.length === hall.ROW, `${team}${hall.size} weights and ${hall.ROW} numbers a decision, on every side`);
  weights.forEach((l, v) => hall.load(v, l));
  let n = 0, off = 0, slow = 0, compared = 0, sites = 0, most = 0, turn = 0, broken = ''; const bad = new Set(), big = {};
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
  hall.run({ chose, limit: 5, ticks: 20 * eyes.who.length, broken: o => { broken ||= o.error; }, next: () => some(any(w.FIGHTS), Array.from({ length: duos && Math.random() < .7 ? 4 : 2 }, (_, i) => any(i % 2 ? [0, 1] : [0, 1, 'hard'])), eyes.who[turn++ % eyes.who.length]) });
  say(off < 1e-5, `${team}the page's network and the workers' come to the same: ${compared} decisions, ${sites} of them with places in the arena, differ by ${off.toExponential(1)} at most, with scores up to ${most.toFixed(1)}`);
  say(slow < 1e-4, `${team}without WebAssembly they differ by ${slow.toExponential(1)}`);
  say(!bad.size && !broken && turn > eyes.who.length, `${team}everything it sees is a number, whoever plays${broken ? `, no: ${broken}` : ''}${bad.size ? `, but not ${[...bad].join(', ')}` : ''}${Object.keys(big).length ? `. Rather large: ${Object.entries(big).map(([k, v]) => `${k} ${v.toFixed(1)}`).join(', ')}` : ''}`);

  // ---- order ----
  net.F.set(weights[0], net.weights[0]); w.NET = net;
  let gear = 0, slots = 0, order = 0, tries = 0;
  for (let i = 0; i < 40; i++) {
    const g = make(some(any(w.FIGHTS.slice(1)), Array(2 * eyes.team).fill('hard'))), me = g.fighters[0], until = 2 + Math.random() * 6;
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
    const key = any(free), g = w.newGame(key, any(but(eyes.who, key)), 'trained', null, lv, undefined, undefined, S.meet(key, lv)), me = g.fighters[0]; let since = null;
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

// Fights between everybody the old network knew, one after the other: the grown one plays them in the new page, the old one in the page from then, with the scripts from then. Every number has to be the same.
// The second fighter is played by the newest of the older versions that have come along, so they're looked at as well. Their files have numbers of 16 bits
// Where it isn't, the old one plays in the new page, too: if that makes it the same, it's the game that has changed there, not the network
const half = f => { const b = fs.readFileSync(f); return Float32Array.from({ length: b.length / 2 }, (_, i) => { const h = b.readUInt16LE(2 * i), e = h >> 10 & 31, m = (h & 1023) / 1024; return (h >> 15 ? -1 : 1) * (e ? (1 + m) * 2 ** (e - 15) : m * 2 ** -14); }); };
function grown(page, to, before, from, code) {
  const [had, has] = [from, to].map(run => path.join(run, 'versions')).map(d => fs.existsSync(d) ? fs.readdirSync(d) : []), older = had.filter(k => has.includes(k)).sort((a, b) => b - a)[0];
  if (had.length && !older) say(false, 'none of the older versions has come along');
  const open = (scripts, file, run) => {                   // each of them has chance of its own, in its world.js
    const play = require(path.resolve(scripts, 'play.js')), eyes = read(path.join(run, 'eyes.json')), w = play.open(file, eyes), hall = play(w, eyes, { side: 1, versions: 2 }), last = W.load(path.join(run, 'last.f32')); hall.load(0, last); hall.load(1, older ? half(path.join(run, 'versions', older)) : last); return { w, eyes, hall, chance: Math.random };
  };
  // Whose code has changed so that it plays differently, that has been described again, and the network may decide differently about it. So that stays out
  const [old, young] = [from, to].map(run => read(path.join(run, 'about.json'))), again = new Set(['who', 'gear'].flatMap(k => Object.keys(old.signs[k]).filter(id => (young.signs[k][id] || old.signs[k][id]) !== old.signs[k][id] && !young.same.includes(id))));
  const was = open(code, before, from), now = open(__dirname, page, to), S = require('./setups.js')(was.w), who = was.eyes.who.filter(k => now.eyes.who.includes(k) && !again.has(k)), fine = g => !g || [...g.runes, ...g.items].every(id => !id || now.w.GEAR[id] && !again.has(id));
  Math.random = was.chance; was.w.seed(4);
  const jobs = who.flatMap((a, i) => who.slice(i + 1).map(b => { const lv = any(was.w.FIGHTS), one = (key, bot) => { for (let i = 0; i < 99; i++) { const gear = S.meet(key, lv); if (fine(gear)) return { key, gear, bot }; } return { key, gear: undefined, bot }; }; return { lv, all: [one(a, 0), one(b, 1)] }; }));
  const all = ({ w, hall, chance }, which = jobs.map((_, i) => i)) => {
    let n = 0, now = null; const out = []; Math.random = chance;
    hall.run({ heat: .5, next: () => { if (n === which.length) return null; w.seed(which[n]); now = []; return jobs[which[n++]]; }, chose: (j, f) => { const y = hall.at.y + j * hall.L.choices; now.push([f.pick, f.point, ...hall.F.subarray(y, y + w.WALKS + f.brain.size)]); }, over: (o, won, g) => out.push({ end: [g.t, ...g.fighters.flatMap(f => [f.hp, f.x, f.y])].join(), said: now }) });
    return out;
  };
  let off = 0, most = 0;
  const alike = (a, b) => {                                // 2: every number is the same. 1: the same scores up to the last digits, but the dice fell exactly between two choices, and from there on it's another fight. 0: it isn't
    for (let k = 0; k < a.said.length; k++) {
      const [pick, point, ...scores] = a.said[k], [pick_, point_, ...scores_] = b.said[k] || [], d = apart(scores, scores_); if (!(d < 1e-3)) return 0;
      off = Math.max(off, d); most = Math.max(most, ...scores.map(Math.abs)); if (pick !== pick_ || point !== point_) return 1;
    }
    return a.end === b.end ? 2 : 0;
  };
  const p = all(was), q = all(now), how = p.map((f, i) => alike(f, q[i])), odd = jobs.map((_, i) => i).filter(i => !how[i]), other = {}, [same, close] = [2, 1].map(v => how.filter(h => h === v).length), made = p.reduce((n, f) => n + f.said.length, 0);
  const silent = f => { const { error } = console; console.error = () => {}; try { return f(); } finally { console.error = error; } };      // the old scripts say that they don't quite fit the new page, but that's no news here
  const moved = odd.length ? silent(() => all(open(code, page, from), odd)).filter((f, n) => alike(f, q[odd[n]])).length : 0; for (const { key } of odd.flatMap(i => jobs[i].all)) other[key] = (other[key] || 0) + 1;
  say(same + close + moved === jobs.length && close < 4, `${same} of ${jobs.length} fights between those it knew before are the same to the last digit, with version ${older || 'now'} on one side${close ? `, ${close} more up to a choice that was as close as that` : ''}. ${made} decisions, with scores up to ${most.toFixed(1)} that differ by ${off.toExponential(1)} at most${odd.length ? `. Not the same: ${Object.entries(other).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join(', ')}. In ${moved} of these ${odd.length} the old network plays like that in the new page, too, so there it's the game that has changed` : ''}. New: ${now.eyes.who.filter(k => !was.eyes.who.includes(k)).join(', ') || '-'}${again.size ? `. Changed and described again, so not in here: ${[...again].join(', ')}` : ''}`);
}

if (args[0] === 'grown') grown(...args.slice(1));
else if (args[0] === 'copies') copies(args[1], args.slice(2));
else { const eyes = read(args[1]); copies(args[0]); machinery(args[0], eyes); if (eyes.team === 1) machinery(args[0], { ...eyes, team: 2, list: Math.ceil((5 * 3 + 6) / 4) * 4 }); }
console.log(wrong.length ? `${wrong.length} things are wrong` : 'all fine');
process.exit(wrong.length ? 1 : 0);
