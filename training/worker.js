'use strict';
// Plays fights for learn.py and hands over every decision. Started by it, and talks to it through stdin and stdout: { letter } as JSON, then numbers, each with its length in front.
const fs = require('fs'), os = require('os'), play = require('./play.js'), inPairs = require('./pairs.js');
const readAll = n => { const b = Buffer.allocUnsafe(n); for (let at = 0; at < n;) { const got = fs.readSync(0, b, at, n - at); if (!got) process.exit(0); at += got; } return b; };
const read = () => { const h = readAll(8), letter = JSON.parse(readAll(h.readUInt32LE(0))), n = h.readUInt32LE(4); return { letter, data: n ? readAll(n) : null }; };
const writeAll = b => { for (let at = 0; at < b.length;) at += fs.writeSync(1, b, at, b.length - at); };
const send = (letter, ...data) => { const j = Buffer.from(JSON.stringify(letter)), h = Buffer.allocUnsafe(8); h.writeUInt32LE(j.length, 0); h.writeUInt32LE(data.reduce((n, d) => n + d.byteLength, 0), 4); writeAll(h); writeAll(j); for (const d of data) writeAll(Buffer.from(d.buffer, d.byteOffset, d.byteLength)); };
const floats = b => new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length));

const { letter: { file, champs, eyes, side, versions, T, seed, duos, hurry } } = read();
if (!hurry) os.setPriority(os.constants.priority.PRIORITY_BELOW_NORMAL);
const w = play.open(file, eyes, { champs }), S = require('./setups.js')(w), any = l => l[Math.floor(Math.random() * l.length)];
if (duos) Object.assign(w, require('./duos.js')(w));
const hall = play(w, eyes, { side, versions }), { many, per, ROW, L } = hall, WORN = 15, NONE = 65535, ID = 2 + WORN + L.places * (1 + WORN + w.HAND) + L.sites + 4 * L.list;
w.seed(seed);

// ---- what's written down: T decisions of every fighter, and what they see after the last one ----
const X = new Float32Array((T + 1) * many * ROW), ids = new Uint16Array((T + 1) * many * ID), kind = new Uint8Array(T * many), aim = new Uint8Array(T * many), marks = new Uint8Array(T * many), logp = new Float32Array(T * many), gain = new Float32Array(T * many), over = new Uint8Array(T * many);
let now = 0, carried = false;
const at = j => (now * many + j) * ROW;
const row = {
  X, at,
  tick(t) { now = t; if (t < T) for (const a of [marks, over]) a.fill(0, t * many, (t + 1) * many); },
  carry(j) { if (carried) X.copyWithin(at(j), (T * many + j) * ROW, (T * many + j + 1) * ROW); return carried; },
  last(t) {                                                // names: me, my side, what I wear | each other one, what they wear, their buttons | the places in the arena | what I can press: its row, which button, at whom, is it possible
    for (let j = 0; j < many; j++) {
      const f = hall.fighters[j]; let o = (t * many + j) * ID;
      ids.fill(NONE, o, o + ID);
      if (!f || hall.games[j / per | 0].broken) { X.fill(0, at(j), at(j) + ROW); continue; }
      const b = f.eye || f.brain, wear = l => { for (let i = 0; i < WORN && i < l.length; i++) ids[o + i] = l[i]; o += WORN; };
      ids[o++] = f.no; ids[o++] = f.side; wear(b.ids);
      for (const a of b.places) { if (!a) { o += 1 + WORN + w.HAND; continue; } ids[o++] = a.f.no; wear(a.ids); for (let i = 0; i < w.HAND; i++) ids[o++] = a.S.rows[i]; }
      b.sites.forEach((site, n) => { ids[o + n] = site; }); o += L.sites;
      for (let n = 0; n < b.size; n++) { const e = b.list[n]; ids[o++] = e.row; ids[o++] = e.n; ids[o++] = e.place < 0 ? NONE : e.place; ids[o++] = e.can ? 1 : 0; }
    }
    return t === T;
  },
  // marks: 1 a decision that counts, 2 the skill can also be pointed anywhere, 4 it needs an aim, 8 a scripted bot's, 16 of an older version
  chose(j, f, k, n, aims, lp) { const i = now * many + j; kind[i] = k; aim[i] = n; logp[i] = lp; marks[i] = 1 | (aims ? 4 : 0) | (aims === 2 ? 2 : 0) | (f.bot < 0 ? 8 : f.bot ? 16 : 0); },
  got(j, reward, done) { const i = now * many + j; gain[i] = reward; over[i] = done ? 1 : 0; },
  lost(j) { X.fill(0, at(j), at(j) + ROW); marks[now * many + j] = 0; row.got(j, 0, true); },      // the fight broke off
};

// ---- which fights ----
let plan = { mix: [1, 0, 0], who: null, only: null, fresh: null }, names = [];
const results = [], errors = [], broken = o => errors.push(o), idOf = new Map([w.RUNES, w.SHARDS, w.ITEMS].flatMap(l => Object.entries(l).map(([id, o]) => [o, id]))), keystone = f => f.gear[0] ? idOf.get(Object.getPrototypeOf(f.gear[0])) : null;
const draw = weights => { let r = Math.random() * weights.reduce((a, b) => a + b, 0); for (let i = 0; i < weights.length; i++) if ((r -= weights[i]) <= 0) return i; return weights.length - 1; };
function next() {
  const { mix, who, only, fresh } = plan, news = fresh && fresh.gear.length && Math.random() < .44 ? any(fresh.gear) : null, lv = only ? only.lv || any(w.FIGHTS) : news ? any(S.levels(news)) : any(w.FIGHTS), kind = draw(mix);
  const a = only ? only.who : fresh && fresh.who.length && Math.random() < .25 ? any(fresh.who) : eyes.who[draw(who)], theirs = kind === 1 ? 1 + Math.floor(Math.random() * (versions - 1)) : kind > 1 ? 'hard' : 0, ours = kind === 3 ? 'hard' : 0;
  const fits = k => news && Math.random() < .5 ? S.having(k, lv, news) : S.meet(k, lv), one = (key, bot) => ({ key, gear: only && key === a && !bot ? S.typical(a, only.key, lv) : fits(key), bot });      // so something new is in a bit under a quarter of all set-ups
  const all = [one(a, ours), one(any(eyes.who), theirs)];
  if (eyes.team > 1 && Math.random() < 2 / 3) all.push(one(any(eyes.who), ours), one(any(eyes.who), theirs));      // the rest stays one against one, so that it isn't forgotten
  if (Math.random() < .5) for (let i = 0; i < all.length; i += 2) [all[i], all[i + 1]] = [all[i + 1], all[i]];
  return { lv, all, names: all.map(o => typeof o.bot === 'number' ? names[o.bot] : o.bot) };
}
// won: the winner's side or -1     same: were all of them the same versions from beginning to end
const done = (f, won, g) => { results.push({ all: g.fighters.map((o, i) => [o.key, keystone(o), f.names[i], o.side]), lv: f.lv, won, t: +g.t.toFixed(1), same: f.all.every(({ bot }, i) => typeof bot !== 'number' || f.names[i] === names[bot]) }); };

let lab = null, used = 0;
// Seconds of processor time since the last time it was asked. Together with the clock that says how much of a thread this worker gets
const spent = () => { const { user, system } = process.cpuUsage(), all = (user + system) / 1e6, more = all - used; used = all; return more; };
send({ ready: true, size: hall.size, ROW, ID, many });
for (;;) {
  const { letter, data } = read();
  if (letter.stop) process.exit(0);
  spent();
  if (letter.plan) { plan = letter.plan; if (plan.fresh) plan.fresh.gear = plan.fresh.gear.filter(id => w.GEAR[id]); }
  if (letter.load && !letter.test) letter.load.forEach(([v, name], n) => { names[v] = name; hall.load(v, floats(data.subarray(n * hall.size * 4, (n + 1) * hall.size * 4))); });
  if (letter.test) {                                       // a test in between, in fights of its own and played as in the page
    const t = inPairs(w, S, letter.test);
    lab ||= play(w, eyes, { side, versions: 2, dt: 1 / 120 });
    for (let v = 0; v * hall.size * 4 < data.length; v++) lab.load(v, floats(data.subarray(v * hall.size * 4, (v + 1) * hall.size * 4)));
    errors.length = 0;
    let n = 0;
    lab.run({ next: t.next, over: (...a) => { t.over(...a); if (++n % 50 === 0) send({ testing: n }); }, heat: .5, broken });      // a sign of life now and then, or learn.py takes it for dead
    send({ who: t.out, errors, spent: spent() });
    continue;
  }
  results.length = errors.length = 0;
  hall.run({ next, over: done, row, heat: 1, ticks: T + 1, broken });
  carried = true;
  send({ results, names, errors, spent: spent() }, X, ids, kind, aim, marks, logp, gain, over);
}
