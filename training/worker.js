'use strict';
// Plays fights for learn.py, whose network decides for everybody in them, on the card. Started by it, and talks to it through stdin and stdout.
//   To learn.py, for one group of fights after the other: a row for every fighter, and always as many. What they see, the names for it, and what came of what they did before.
//   From there, once it's decided: two bytes for each of them, which choice and where to aim. Then that group goes on for a tenth of a second, and is sent again.
//   In front of everything stands which group it is, and how long the rest is. A letter (JSON) goes along when there's something to say.
const fs = require('fs'), os = require('os'), play = require('./play.js'), inPairs = require('./pairs.js');
const readAll = n => { const b = Buffer.allocUnsafe(n); for (let at = 0; at < n;) { const got = fs.readSync(0, b, at, n - at); if (!got) process.exit(0); at += got; } return b; };
const read = () => { const h = readAll(12), j = h.readUInt32LE(4), n = h.readUInt32LE(8); return { group: h.readUInt32LE(0), letter: j ? JSON.parse(readAll(j)) : {}, data: n ? readAll(n) : null }; };
const writeAll = b => { for (let at = 0; at < b.length;) at += fs.writeSync(1, b, at, b.length - at); };
const floats = b => new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length));

const { letter: { file, champs, slow, eyes, side, groups, versions, seed, duos, hurry, check, ...first }, data: weights } = read();
if (!hurry) os.setPriority(os.constants.priority.PRIORITY_BELOW_NORMAL);
const w = play.open(file, eyes, { champs, slow }), S = require('./setups.js')(w), any = l => l[Math.floor(Math.random() * l.length)];
if (duos) Object.assign(w, require('./duos.js')(w));
const { glance, step, needsAim, DID, WALKS, HAND } = w, { fight, see, press, deed } = play.stage(w, eyes), L = play.layout(w, eyes), per = 2 * eyes.team, size = side / groups, many = per * size, WORN = 15, NONE = 65535, ID = 2 + WORN + L.places * (1 + WORN + HAND) + L.sites + 4 * L.list;
w.seed(seed);

// ---- a row, counted in numbers of four bytes: what they see | names, two bytes each | the reward | 4 bytes: is the fight over, which choice, where to aim, marks | who decides next: 0 the newest version,
// 1 and up an older one, -1 nobody | room for learn.py | with --check, how likely their last choice was for the network in here ----
const NAMES = L.row, GAIN = NAMES + Math.ceil(ID / 2), BYTES = GAIN + 1, WHO = GAIN + 2, LIKELY = GAIN + 4, WIDTH = GAIN + 5, HEAD = 8, NOBODY = 0xffffffff;
// In front of the rows: which group | how long the letter is | seconds of processor time (8 bytes) | how many decisions the newest version can learn from | how many it can copy | how many rows wait for an older version | -
const out = new ArrayBuffer((HEAD + many * WIDTH) * 4), F = new Float32Array(out), I = new Int32Array(out), U = new Uint16Array(out), B = new Uint8Array(out), message = Buffer.from(out), at = j => HEAD + j * WIDTH;
// marks: 1 a decision that counts, 2 the skill can also be pointed anywhere, 4 it needs an aim, 8 a scripted bot's, 16 of an older version
function did(j, k, aim, aims, bot) { const o = (at(j) + BYTES) * 4; B[o + 1] = k; B[o + 2] = aim; B[o + 3] = 1 | (aims ? 4 : 0) | (aims > 1 ? 2 : 0) | (bot < 0 ? 8 : bot ? 16 : 0); }
function came(j, reward, over) { F[at(j) + GAIN] = reward; B[(at(j) + BYTES) * 4] = over ? 1 : 0; }
function nothing(j, over) { I[at(j) + BYTES] = 0; came(j, 0, over); }
// Names: me, my side, what I wear | each other one, what they wear, their buttons | the places in the arena | what I can press: its row, which button, at whom, and is it possible: 0 no, 1 yes, +2 it needs an aim, +4 that can be anywhere
function named(j, f) {
  let o = (at(j) + NAMES) * 2;
  U.fill(NONE, o, o + ID);
  I[at(j) + WHO] = f ? f.bot : -1;
  if (!f) return F.fill(0, at(j), at(j) + L.row);
  const b = f.eye || f.brain, { ids, places, sites, list, size } = b;
  U[o++] = f.no; U[o++] = f.side;
  for (let i = 0; i < WORN && i < ids.length; i++) U[o + i] = ids[i];
  o += WORN;
  for (let n = 0; n < places.length; n++, o += 1 + WORN + HAND) {
    const a = places[n];
    if (!a) continue;
    U[o] = a.f.no;
    for (let i = 0; i < WORN && i < a.ids.length; i++) U[o + 1 + i] = a.ids[i];
    for (let i = 0; i < HAND; i++) U[o + 1 + WORN + i] = a.S.rows[i];
  }
  for (let n = 0; n < sites.length; n++) U[o + n] = sites[n];
  o += L.sites;
  for (let n = 0; n < size; n++) { const e = list[n]; U[o++] = e.row; U[o++] = e.n; U[o++] = e.place < 0 ? NONE : e.place; U[o++] = e.can ? how(e) : 0; }
}
const how = glance ? e => e.how : e => needsAim(e) ? e.s.free ? 7 : 3 : 1;

// ---- which fights ----
let { plan, names, knows } = first;                        // names: the version in each place, 0 is the newest. knows: how many champions it knows, the first ones in the list
const results = [], errors = [], broken = (g, e) => errors.push({ fight: g && g.fight, t: g && g.t, error: String(e.stack).split('\n').slice(0, 3).join(' ') });
const idOf = new Map([w.RUNES, w.SHARDS, w.ITEMS].flatMap(l => Object.entries(l).map(([id, o]) => [o, id]))), keystone = f => f.gear[0] ? idOf.get(Object.getPrototypeOf(f.gear[0])) : null;
const draw = weights => { let r = Math.random() * weights.reduce((a, b) => a + b, 0); for (let i = 0; i < weights.length; i++) if ((r -= weights[i]) <= 0) return i; return weights.length - 1; };
const known = p => { if (p.gear) p.gear = p.gear.filter(id => w.GEAR[id]); return p; };
known(plan);
function next() {
  const { mix, only, gear, old } = plan, news = gear && gear.length && Math.random() < .44 ? any(gear) : null, lv = only ? only.lv || any(w.FIGHTS) : news ? any(S.levels(news)) : any(w.FIGHTS), kind = draw(mix);
  const [who, foes] = old && !kind ? [old, old] : [plan.who, plan.foes];      // old: whom the newest version plays against itself, if that's not everybody
  const nos = [only ? eyes.who.indexOf(only.who) : draw(who)], many = eyes.team > 1 && Math.random() < 2 / 3 ? 4 : 2;      // the rest stays one against one, so that it isn't forgotten
  while (nos.length < many) nos.push(draw(foes.map((v, n) => nos.includes(n) ? 0 : v)));      // no mirrors: every champion only once in a fight
  const olds = kind === 1 ? knows.flatMap((n, v) => v && nos.every(no => no < n) ? [v] : []) : [], theirs = kind > 1 ? 'hard' : olds.length ? any(olds) : 0, ours = kind === 3 ? 'hard' : 0;      // an older version only plays those it knows. If there's none, the newest one plays itself
  const fits = k => news && Math.random() < .5 ? S.having(k, lv, news) : S.meet(k, lv);      // so something new is in a bit under a quarter of all set-ups
  const all = nos.map((no, i) => { const key = eyes.who[no], bot = i % 2 ? theirs : ours; return { key, gear: only && !i ? S.typical(key, only.key, lv) : fits(key), bot }; });
  if (Math.random() < .5) for (let i = 0; i < all.length; i += 2) [all[i], all[i + 1]] = [all[i + 1], all[i]];
  return { lv, all, names: all.map(o => typeof o.bot === 'number' ? names[o.bot] : o.bot) };
}
// won: the winner's side or -1     same: were all of them the same versions from beginning to end
const done = (f, won, g) => { results.push({ all: g.fighters.map((o, i) => [o.key, keystone(o), f.names[i], o.side]), lv: f.lv, won, t: +g.t.toFixed(1), same: f.all.every(({ bot }, i) => typeof bot !== 'number' || f.names[i] === names[bot]) }); };

// ---- playing ----
const games = Array.from({ length: groups }, () => Array(size).fill(null)), health = new Float64Array(per);
const left = f => f.fx.zombie ? 0 : Math.max(0, f.hp) / f.max, share = (g, side) => { let n = 0, all = 0; for (const f of g.fighters) if (f.side === side) { n++; all += left(f); } return all / n; };      // of someone's health, and of a side's. Whoever is dead and fights on for a while has none
// They do what they've been told, and the fight goes on until the next decision. Returns whether it goes on after that
function live(g, j, said) {
  const { fighters } = g, a = share(g, 0), b = share(g, 1);      // before anybody presses: a skill without a cast time hits and heals at that very moment
  for (let i = 0; i < fighters.length; i++) {
    const f = fighters[i];
    health[i] = left(f);
    if (f.bot < 0 || !f.wakes) continue;
    const k = f.pick = said[j + i], aim = f.point = said[many + j + i], e = k < WALKS ? null : f.brain.list[k - WALKS];
    did(j + i, k, aim, e ? how(e) >> 1 : 0, f.bot);
  }
  DID.length = 0;
  press(g);
  const from = DID.length;                                 // what the network has pressed itself comes before that
  for (const f of fighters) if (f.bot < 0) f.saw = { x: f.x, y: f.y };
  for (let i = 0; i < 6 && !g.winner; i++) step(g, 1 / 60);
  const over = !!g.winner || g.t > 60, mine = share(g, 0) - a, theirs = share(g, 1) - b;
  for (let i = 0; i < fighters.length; i++) {
    const f = fighters[i], we = f.side ? theirs : mine, they = f.side ? mine : theirs;
    // The reward: damage dealt and health left, both as a share of the whole, and nothing extra for winning. What the enemy heals back doesn't count as damage, or it would pay to let them heal. If nobody
    // wins within 60 s, that costs both a fifth of their health: keeping away from an enemy one can't beat is fine, but not for free. Of the health half is my own and half my side's, with one on each side that's the same. Whoever changes this changes REWARD in learn.py, too
    came(j + i, (left(f) - health[i] + we) / 2 - they - (over && !g.winner ? .2 : 0), over);
    if (f.bot < 0 && f.hp > 0) { const d = deed(f, from); if (d) did(j + i, ...d, -1); }
  }
  if (over) done(g.fight, g.winner ? g.winner.side : -1, g);
  return !over;
}
function look(g, j) { if (glance) glance(g); for (let i = 0; i < per; i++) { const f = g.fighters[i]; if (f) see(g, f, F, at(j + i)); named(j + i, f); } }
function turn(group, said) {                               // one decision of a whole group. said: nothing at the very beginning
  const l = games[group];
  for (let n = 0, j = 0; n < size; n++, j += per) {
    let g = l[n], tries = 0;
    for (let i = 0; i < per; i++) nothing(j + i, false);
    if (g) try { if (live(g, j, said)) look(g, j); else g = null; } catch (e) { broken(g, e); for (let i = 0; i < per; i++) nothing(j + i, true); g = null; }      // something in the game went wrong: that fight ends here and counts for nobody
    while (!g) try { g = fight(next); look(g, j); } catch (e) { broken(g, e); g = null; if (++tries > 20) throw e; }
    l[n] = g;
  }
}

let used = 0;
// Seconds of processor time since the last time it was asked. Together with the clock that says how much of a thread this worker gets
const spent = () => { const { user, system } = process.cpuUsage(), all = (user + system) / 1e6, more = all - used; used = all; return more; };
function send(group, letter) {
  const j = letter ? Buffer.from(JSON.stringify(letter)) : null;
  let own = 0, copied = 0, old = 0;
  if (group !== NOBODY) for (let i = 0; i < many; i++) { const m = B[(at(i) + BYTES) * 4 + 3]; if ((m & 25) === 1) own++; else if ((m & 9) === 9) copied++; if (I[at(i) + WHO] > 0) old++; }
  message.writeUInt32LE(group, 0); message.writeUInt32LE(j ? j.length : 0, 4); message.writeDoubleLE(spent(), 8); I[4] = own; I[5] = copied; I[6] = old;
  writeAll(group === NOBODY ? message.subarray(0, HEAD * 4) : message); if (j) writeAll(j);
}
const news = () => results.length > 15 || errors.length ? { results: results.splice(0), errors: errors.splice(0) } : null;      // not one by one, each letter wakes somebody up over there
const later = [];                                          // what came in the middle of a test, but wasn't about it
function test(what, data) {                                // a test in between, by the network in play.js and in fights of its own, played as in the page
  const t = inPairs(w, S, what), hall = play(w, eyes, { versions: 2, dt: 1 / 120 }), wrong = [], bytes = hall.size * 4;
  for (let v = 0; v * bytes < data.length; v++) hall.load(v, floats(data.subarray(v * bytes, (v + 1) * bytes)));
  const on = () => { send(NOBODY, { testing: n }); for (let l; !(l = read()).letter.on;) later.push(l); };      // now and then it asks whether to go on. That's also a sign of life, or learn.py would take it for dead
  let n = 0;
  hall.run({ next: t.next, over: (...a) => { t.over(...a); if (++n % 50 === 0) on(); }, heat: .5, broken: o => wrong.push(o) });
  send(NOBODY, { who: t.out, errors: wrong });
}
const judge = check ? play(w, eyes, { side: size }) : null;
if (judge) judge.load(0, floats(weights));
function judged(group, said) {                             // for --check: how likely would the network in play.js have been to say the same?
  const fighters = games[group].flatMap(g => Array.from({ length: per }, (_, i) => g.fighters[i] || null)), list = fighters.flatMap((f, j) => f && f.bot === 0 && f.wakes ? [j] : []);
  judge.network(0, list, fighters, F, at);
  for (const j of list) { const f = fighters[j]; f.pick = said[j]; f.point = said[many + j]; F[at(j) + LIKELY] = judge.likely(j, f, 0); }
}

send(NOBODY, { row: L.row, ids: ID, width: WIDTH, many, weights: w.partsOf(eyes).reduce((n, [, ins, outs, bias]) => n + (ins + !!bias) * outs, 0) });
for (let i = 0; i < groups; i++) { turn(i); send(i, news()); }
for (;;) {
  const { group, letter, data } = later.shift() || read();
  if (letter.plan) plan = known(letter.plan);
  if (letter.names) ({ names, knows } = letter);
  if (letter.test) test(letter.test, data);
  if (group === NOBODY) continue;
  if (judge) judged(group, data);
  turn(group, data);
  send(group, news());
}
