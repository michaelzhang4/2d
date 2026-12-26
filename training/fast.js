'use strict';
// Makes the sim faster without changing a single result: every fighter and every sheet gets the same layout, whoever it is, so that the
// JavaScript engine can specialize its code, and nothing is allocated for lists that are empty. A list of replacements in the sim block's text:
// what the page already has is skipped. If one of them doesn't fit any more, world.js says so and does without all of them. check.js looks whether fights stay the same to the last digit.
const FAST = [
  // hooks: no array for the arguments
  ["const tell = (me, hook, g, ...rest) => { for (const it of me.hooks[hook]) it[hook](g, me, ...rest); };",
   "const tell = (me, hook, g, p, q, r, s) => { const l = me.hooks[hook]; for (let i = 0; i < l.length; i++) l[i][hook](g, me, p, q, r, s); };"],
  ["const total = (me, hook, g, ...rest) => { let n = 0; for (const it of me.hooks[hook]) n += it[hook](g, me, ...rest) || 0; return n; };",
   "const total = (me, hook, g, p, q, r) => { const l = me.hooks[hook]; let n = 0; for (let i = 0; i < l.length; i++) n += l[i][hook](g, me, p, q, r) || 0; return n; };"],
  // the same layout for every sheet: all keys that any sheet has had so far, in one order. alike() below shows it everybody once
  ["  return plus ? c : built[id] = c;\n}", `  c.lasting = c.skills.map(s => s.lasts ? s : null);
  const same = sheet(c);
  return plus ? same : built[id] = same;
}
const layout = new Set();
let ordered = null;
function sheet(c) {
  let news = !ordered;
  for (const k in c) if (!layout.has(k)) { layout.add(k); news = true; }
  if (news) ordered = new Function('c', 'return { ' + [...layout].map(k => k + ': c.' + k).join(', ') + ' };');
  return ordered(c);
}`],
  // and for every fighter
  ["  const f = { key, c, side, x, y: H / 2,", "  const f = { ...extras, key, c, side, x, y: H / 2,"],
  ["function makeFighter(key, side, brain, level, order, gear) {", "const extras = { foe: undefined };                         // every field that any fighter has had so far\nfunction makeFighter(key, side, brain, level, order, gear) {"],
  ["  if (gear) equip(f, gear);\n  return f;", "  if (gear) equip(f, gear);\n  for (const k in f) if (!(k in extras)) extras[k] = undefined;\n  return f;"],
  // a cooldown only needs a look at the skill if something can hold it
  ["  for (let i = 0; i < 4; i++) {\n    const s = f.c.skills[i];\n    f.cd[i] = i === busy || (s.lasts && holds(f, s.lasts)) ? s.cd : Math.max(0, f.cd[i] - dt);",
   "  const { lasting } = f.c;\n  for (let i = 0; i < 4; i++) {\n    const s = lasting[i];\n    if (i === busy || (s !== null && holds(f, s.lasts))) f.cd[i] = f.c.skills[i].cd; else if (f.cd[i] > 0) f.cd[i] = Math.max(0, f.cd[i] - dt);"],
  // gear that only gives stats has nothing to do as time passes
  ["  for (const it of me.gear) {\n    if (it.cd > 0)", "  for (const it of me.live) {\n    if (it.cd > 0)"],
  ["  me.hooks = hooksOf(me.gear);\n", "  me.hooks = hooksOf(me.gear);\n  me.live = me.gear.filter(it => it.use || HOOKS.some(h => it[h]));\n"],
  ["shields: [], gear: [], items: [],", "shields: [], gear: [], live: [], items: [],"],
  // a step. The health bar's slow part is only for the picture
  ["  for (const f of g.fighters) f.lag += (f.hp - f.lag) * Math.min(1, dt * 5);\n", ""],
  ["  for (const f of Math.random() < .5 ? g.fighters : [b, a]) if (f.hp > 0) {", "  for (let n = 0, first = Math.random() < .5; n < 2; n++) { const f = first === !n ? a : b; if (f.hp <= 0) continue;"],
];
// Goes after everything else: one fighter of each champion, so that all layouts are known before the first fight.
const ALIKE = 'for (let n = 0; n < 2; n++) for (const k of ORDER) for (const lv of FIGHTS) makeFighter(k, 0, null, lv, undefined, { runes: [], items: [] });';

// The second round, only for playing (play.js): describe.js signs the champions' code as it is after the first one. Four fifths of a step went to the JavaScript engine's own helpers,
// most of all for effects: an object whose keys come and go is slow to read, to list and to delete from. So every effect gets a place that stays, and fx.$on lists those that are there,
// in the order in which they came. Reading fx.stun and changing what's in it works as ever, everything else goes through put, into and drop.
const EFFECTS = code => {
  const names = new Set([...code.matchAll(/\bfx\.(\w+)/g), ...code.matchAll(/\b(?:give|extend|lend|control)\((?:g, )?[\w.]+, '(\w+)'/g)].map(m => m[1]));
  for (const m of code.matchAll(/const \{([^{}]*)\} = [\w.]*\bfx;/g)) for (const n of m[1].split(',')) names.add(n.split(':')[0].trim());
  return `class Effects { constructor() { this.$on = []; ${[...names].filter(n => /^\w+$/.test(n)).map(n => `this.${n} = undefined;`).join(' ')} } }
const put = (fx, name, e) => { const was = fx[name]; e.$ = name; if (was === undefined) fx.$on.push(e); else fx.$on[fx.$on.indexOf(was)] = e; return fx[name] = e; };
const drop = (fx, name) => { const was = fx[name]; if (was === undefined) return; fx[name] = undefined; const l = fx.$on; for (let i = l.indexOf(was) + 1; i < l.length; i++) l[i - 1] = l[i]; l.length--; };
let Remembered, Placed;
const PLACE = { fx: null, name: '', set is(e) { put(PLACE.fx, PLACE.name, e); } }, into = (fx, name) => { PLACE.fx = fx; PLACE.name = name; return PLACE; };
const namesOf = fx => fx.$on.map(e => e.$);
// Math.hypot as V8 works it out for two numbers, to the last digit, but without a call
const hypot = (x, y) => { x = Math.abs(x); y = Math.abs(y); const m = x > y ? x : y; if (m === 0) return x + y; if (m === Infinity) return m; x /= m; y /= m; return Math.sqrt(x * x + y * y) * m; };
`;
};
const FASTER = [
  ["const give = (f, name, t, v = 0, fades) => f.fx[name] = { t, v, fade: fades && v / t };", "const give = (f, name, t, v = 0, fades) => put(f.fx, name, { t, v, fade: fades && v / t, $: name });"],
  ["  for (const k in f.fx) if (k !== 'slow' && k !== 'shield') {\n    const e = f.fx[k];\n    if ((e.t -= dt) <= 0) { delete f.fx[k]; if (e.stats || e.derived) refit(f); if (e.end) e.end(); }\n    else if (e.fade) e.v = e.fade * e.t;\n  }\n",
   `  const { $on } = f.fx;
  let over = false;
  for (let n = 0; n < $on.length; n++) { const e = $on[n]; if (e.t - dt <= 0 && e.$ !== 'slow' && e.$ !== 'shield') { over = true; break; } }
  if (over) for (const k of namesOf(f.fx)) {               // something ends, and that may change the list
    const e = f.fx[k]; if (k === 'slow' || k === 'shield' || e === undefined) continue;
    if ((e.t -= dt) <= 0) { drop(f.fx, k); if (e.stats || e.derived) refit(f); if (e.end) e.end(); }
    else if (e.fade) e.v = e.fade * e.t;
  }
  else for (let n = 0; n < $on.length; n++) { const e = $on[n]; if (e.$ !== 'slow' && e.$ !== 'shield') { e.t -= dt; if (e.fade) e.v = e.fade * e.t; } }
`],
  ["fx: {}, slows: []", "fx: new Effects(), slows: []"],
  // free() for a form that's known already
  ["const free = (f, i, cd = f.cd[i], cast = f.cast) => {\n  const s = form(f, i);\n", "const free = (f, i, cd = f.cd[i], cast = f.cast) => freed(f, i, form(f, i), cd, cast);\nconst freed = (f, i, s, cd, cast) => {\n"],
  // room on a sheet for what sight.js works out only once
  ["  c.lasting = c.skills.map(s => s.lasts ? s : null);\n", "  c.lasting = c.skills.map(s => s.lasts ? s : null); c.seen = null;\n"],
  ["lent = Object.values(me.fx);", "lent = me.fx.$on.slice();"],
  ["Object.values(fx).some(e => e.shut)", "fx.$on.some(e => e.shut)"],
  ["    const fx = {};\n    for (const k in foe.fx) fx[k] = { ...foe.fx[k] };", "    const fx = new Effects();\n    for (const e of foe.fx.$on) put(fx, e.$, { ...e });"],
  // An object that somebody else is made from gets a layout of its own, and from then on all code that reads fighters is slow. So these two aren't made from the fighter, they only ask him
  ["Object.assign(Object.create(me.foe), old, { x: b.spot.x, y: b.spot.y })", "new Remembered(me.foe, old, b.spot.x, b.spot.y)"],
];
// For all blocks of the page: whoever deletes an effect, sets one without give() or goes through all of them
const everywhere = code => code
  .replace(/delete ((?:\w+\.)*fx)\.(\w+)/g, "drop($1, '$2')").replace(/delete ((?:\w+\.)*fx)\[(\w+)\]/g, 'drop($1, $2)')
  .replace(/((?:\w+\.)+fx)\.(\w+) = (?=[^=])/g, "into($1, '$2').is = ").replace(/((?:\w+\.)+fx)\[(\w+)\] = (?=[^=])/g, 'into($1, $2).is = ')
  .replace(/for \(const (\w+) in ((?:\w+\.)*fx)\)/g, 'for (const $1 of namesOf($2))').replace(/Object\.values\(((?:\w+\.)*fx)\)/g, '$1.$on.slice()')
  .replace(/Object\.assign\(Object\.create\(f\), P\)/g, 'new Placed(f, P, P.x, P.y)')
  .replace(/Math\.hypot\(/g, (m, at, all) => { let depth = 0, commas = 0; for (let i = at + m.length; i < all.length; i++) { const c = all[i]; if ('([{'.includes(c)) depth++; else if (')]}'.includes(c)) { if (!depth) break; depth--; } else if (c === ',' && !depth) commas++; } return commas === 1 ? 'hypot(' : m; });
// After ALIKE, when all fields of a fighter are known: him with some things as they were, or somewhere else, and everything else as it is
const GHOSTS = `{
  const like = own => new Function(\`return class { constructor(f, o, x, y) { this.$f = f; \${own.map(k => \`this.\${k} = \${k === 'x' || k === 'y' ? k : 'o.' + k};\`).join(' ')} } \${Object.keys(extras).filter(k => !own.includes(k)).map(k => \`get \${k}() { return this.$f.\${k}; }\`).join(' ')} }\`)();
  Remembered = like(['t', 'x', 'y', 'vx', 'vy', 'pace', 'hp', 'gone', 'fx', 'hangs', 'sides', 'zone']); Placed = like(['x', 'y', 'r']);
}`;
module.exports = { FAST, FASTER, EFFECTS, GHOSTS, everywhere, ALIKE };
