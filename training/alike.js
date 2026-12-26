/* ---- one look for everything, for whoever plays many fights ----
   A line of code is fast as long as all objects it meets have the same fields in the same order, and several times slower for good once it has met more than four kinds. But every champion, skill, item and
   rune is a kind of its own. So whatever they all share asks objects from here instead, that stand next to them and look the same for everybody, or it has code written for each kind.
   A block like sight.js: fast.js puts it in front of the game and changes the places that ask. A fight stays the same to the last digit, see check.js. */

// ---- effects: an object whose fields come and go is slow, so every effect has a place that stays, see Effects in fast.js. fx.$on lists those that are there, in the order in which they came ----
class Effect { constructor(t, v, fade, name) { this.t = t; this.v = v; this.fade = fade; this.$ = name; this.stats = undefined; this.derived = undefined; this.end = undefined; this.r = undefined; this.by = undefined; this.n = undefined; } }
const put = (fx, name, e) => { const was = fx[name]; e.$ = name; if (was === undefined) fx.$on.push(e); else fx.$on[fx.$on.indexOf(was)] = e; return fx[name] = e; };
const drop = (fx, name) => { const was = fx[name]; if (was === undefined) return; fx[name] = undefined; const l = fx.$on; for (let i = l.indexOf(was) + 1; i < l.length; i++) l[i - 1] = l[i]; l.length--; };
const PLACE = { fx: null, name: '', set is(e) { put(PLACE.fx, PLACE.name, e); } }, into = (fx, name) => { PLACE.fx = fx; PLACE.name = name; return PLACE; };
const namesOf = fx => fx.$on.map(e => e.$), strength = e => e === undefined ? 0 : e.v;
let Remembered, Placed;                                    // see GHOSTS in fast.js
// Math.hypot as V8 works it out for two numbers, to the last digit, but without a call
const hypot = (x, y) => { x = Math.abs(x); y = Math.abs(y); const m = x > y ? x : y; if (m === 0) return x + y; if (m === Infinity) return m; x /= m; y /= m; return Math.sqrt(x * x + y * y) * m; };

// ---- gear: what a piece of it is up to is in its Wear, it.$. Its own code goes on saying this.cd and the like, on a copy those are doors to there ----
class Wear {
  constructor(me, it, { lends, stats, derived, fixed, rest, keep, time, most }) {
    this.me = me; this.it = it; this.cd = 0; this.on = 0; this.stacks = 0; this.up = false; this.seen = null;
    this.lends = lends; this.stats = stats; this.derived = derived; this.fixed = fixed; this.rest = rest; this.keep = keep; this.time = time; this.most = most; this.id = 0;      // fixed: are the last four plain numbers? id: its number among all gear, see sight.js
  }
}
const DOORS = Object.fromEntries(['cd', 'on', 'stacks', 'up'].map(k => [k, new Function(`return { get() { return this.$.${k}; }, set(v) { this.$.${k} = v; }, enumerable: true };`)()]));
DOORS.seen = { get() { return this.$.seen || (this.$.seen = new WeakMap()); }, enumerable: true };
// Adds what one kind of gear gives to plus, like add() in refit()
const adder = (o, name) => o && new Function('o', `return (plus, me, it) => { ${Object.keys(o).map(k => { const n = typeof o[k] === 'function' ? `(0, o.${k})(me, it)` : `o.${k}`; return `plus.${k} += ${/^(grip|tenacity|pen)$/.test(k) ? `${n} * (1 - plus.${k})` : n};`; }).join(' ')} }; // ${name}`)(o);
const kinds = new Map();
function kindOf(entry) {
  const doors = { ...DOORS }, { stats, derived, rest, keep, time, most, name } = entry;
  // its own numbers, dmg: me => ... and so on: one function for all copies, or each of them would be a kind of its own
  for (const k in entry) if (typeof entry[k] === 'function' && ![...HOOKS, 'setup', 'use', 'when'].includes(k)) doors[k] = { get() { return entry[k](this.$.me, this); } };
  const kind = { doors, lends: !!(stats || derived), stats: adder(stats, name), derived: adder(derived, name), fixed: ![rest, keep, time, most].some(v => typeof v === 'function'), rest, keep, time, most };
  kinds.set(entry, kind);
  return kind;
}
function copyOf(me, entry) {
  const kind = kinds.get(entry) || kindOf(entry), it = Object.create(entry);
  it.$ = new Wear(me, it, kind);
  return Object.defineProperties(it, kind.doors);
}

// ---- code that's written for one kind of object each. It's looked up by a name, and by the object's fields in case that isn't enough ----
const alike = (o, keys) => { let n = 0; for (const k in o) if (keys[n++] !== k) return false; return n === keys.length; };
const written = new Map();
function writtenFor(id, o, write) {
  let l = written.get(id);
  if (!l) written.set(id, l = []);
  for (let i = 0; i < l.length; i++) if (alike(o, l[i].keys)) return l[i].run;
  const keys = Object.keys(o), run = write(keys);
  l.push({ keys, run });
  return run;
}
// The same layout for every sheet: all fields that any of them has had so far
const layout = new Set();
const sheet = (c, id) => writtenFor(`sheet ${id}`, c, keys => {
  if (keys.some(k => !layout.has(k))) { keys.forEach(k => layout.add(k)); for (const [k, l] of written) if (k.startsWith('sheet')) l.length = 0; }
  return new Function('c', `return { ${[...layout].map(k => `${k}: ${keys.includes(k) ? `c.${k}` : 'undefined'}`).join(', ')} }; // ${id}`);
})(c);
const pour = (id, o, s) => { writtenFor(id, s, keys => new Function('o', 's', `${keys.map(k => `o.${k} = s.${k};`).join(' ')} // ${id}`))(o, s); return o; };      // Object.assign(o, s)

// ---- skills: what shared code asks of one is in its Traits, s.$, and those of the four on a sheet are in c.$ ----
const ASKED = 'now rank again amid mid silent frees cost heavy moves cast waits walk needs lasts steady name aim range free power dmg type crit cd'.split(' ');
const Traits = new Function(`return class { constructor(s, ${ASKED}) { this.s = s; ${ASKED.map(k => `this.${k} = ${k};`).join(' ')} this.whom = null; this.far = 0; this.how = 0; } }`)();      // the last three are for sight.js
const readers = new Map(), learners = new Map();
function traits(id, s) {
  let read = readers.get(id);
  if (!read) readers.set(id, read = new Function('Traits', `return s => new Traits(s, ${ASKED.map(k => `s.${k}`)}); // ${id}`)(Traits));
  return s.$ = read(s);
}
function learn(id, s, rank, haste) {                       // see build()
  let run = learners.get(id);
  if (!run) learners.set(id, run = new Function('s', 'rank', 'haste', `s.rank = s.rank || rank; if (!s.fixed) s.cd *= 100 / (100 + Math.min(500, haste)); // ${id}`));
  run(s, rank, haste);
  return traits(id, s);
}
// form(), but its traits
const formed = (f, i) => { const t = f.c.$[i]; if (!t.now) return t; const s = t.now.call(t.s, f); return !s ? t : s.$ && s.$.s === s ? s.$ : traits(s.name, s); };
