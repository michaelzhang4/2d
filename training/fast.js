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
  ["  const f = { key, c, side, x, y: H / 2,", "  const f = Object.assign(new Body(), { key, c, side, x, y: H / 2,"],
  ["vx: 0, vy: 0, pace: 0, fx: {} }, ago: 0 } : null };", "vx: 0, vy: 0, pace: 0, fx: {} }, ago: 0 } : null });"],
  // extras: every field that a fighter can have, .5 if it's a number on all of them     Body: a class with all of that, see ALIKE     late: there are more
  // In there V8 writes a number over the last one, while a field that has been undefined before gets a new object for each. And a fighter's place, health and cooldowns change in every step
  ["function makeFighter(key, side, brain, level, order, gear) {",
   "const extras = {};\nlet Body = Object;\nconst late = names => {\n  const news = names.filter(k => !(k in extras));\n  if (!news.length) return;\n  for (const k of news) extras[k] = undefined;\n  Body = new Function(`return class { constructor() { ${Object.keys(extras).map(k => `this.${k} = ${extras[k]};`).join(' ')} } }`)();\n};\nfunction makeFighter(key, side, brain, level, order, gear) {"],
  ["  if (gear) equip(f, gear);\n  return f;", "  if (gear) equip(f, gear);\n  if (Body !== Object) late(Object.keys(f));\n  return f;"],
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
  // a double, see double() in the page: a fighter like the others, with gear and sheet of its own
  ["  const d = { ...me, real: me,", "  const d = Object.assign(new Body(), me, { real: me,"],
  ["[k, { ...e, end: null, r: 0 }])) };", "[k, { ...e, end: null, r: 0 }])) });"],
  ["  d.hooks = hooksOf(d.items.filter(Boolean));\n", "  d.hooks = hooksOf(d.items.filter(Boolean));\n  d.live = d.gear.filter(it => it.use || HOOKS.some(h => it[h]));\n"],
];
// Goes after everything else: one fighter of each champion, so that all of them have one layout from the first fight on, whoever fights. Everything a step does gets slower for everybody as soon as there are several.
// So what somebody only gets during a fight has to be in there as well: a double's fields, and whatever any code writes on `me`. play.js has some more.
const ALIKE = code => `{
  const some = () => ORDER.flatMap(k => FIGHTS.map(lv => makeFighter(k, 0, null, lv, undefined, { runes: [], items: [] }))), all = some();
  for (const f of all) for (const k in f) if (!(k in extras)) extras[k] = all.every(f => typeof f[k] === 'number') ? .5 : undefined;
  late(${JSON.stringify([...new Set(['foe', 'share', 'time', 't', 'since', ...[...code.matchAll(/\bme\.(\w+) [-+*|&?]*=(?!=)/g)].map(m => m[1])])])}); some(); some();
}`;

// The second round, only for playing (play.js): describe.js signs the champions' code as it is after the first one. Four fifths of a step went to the JavaScript engine's own helpers,
// most of all for effects: an object whose keys come and go is slow to read, to list and to delete from. So every effect gets a place that stays, and fx.$on lists those that are there,
// in the order in which they came. Reading fx.stun and changing what's in it works as ever, everything else goes through put, into and drop.
const EFFECTS = code => {
  const names = new Set([...code.matchAll(/\bfx\.(\w+)/g), ...code.matchAll(/\b(?:give|extend|lend|control)\((?:g, )?[\w.]+, '(\w+)'/g)].map(m => m[1]));
  for (const m of code.matchAll(/const \{([^{}]*)\} = [\w.]*\bfx;/g)) for (const n of m[1].split(',')) names.add(n.split(':')[0].trim());
  return `class Effects { constructor() { this.$on = []; ${[...names].filter(n => /^\w+$/.test(n)).map(n => `this.${n} = undefined;`).join(' ')} } }
`;
};
const FASTER = [
  ["const give = (f, name, t, v = 0, fades) => f.fx[name] = { t, v, fade: fades && v / t };", "const give = (f, name, t, v = 0, fades) => put(f.fx, name, new Effect(t, v, fades && v / t, name));"],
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
  // hooks: whoever calls one hands over the list itself, see everywhere below, and the functions stand next to the gear
  ["const tell = (me, hook, g, p, q, r, s) => { const l = me.hooks[hook]; for (let i = 0; i < l.length; i++) l[i][hook](g, me, p, q, r, s); };",
   "const tell = (me, l, g, p, q, r, s) => { const { runs } = l; for (let i = 0; i < runs.length; i++) runs[i].call(l[i], g, me, p, q, r, s); };"],
  ["const total = (me, hook, g, p, q, r) => { const l = me.hooks[hook]; let n = 0; for (let i = 0; i < l.length; i++) n += l[i][hook](g, me, p, q, r) || 0; return n; };",
   "const total = (me, l, g, p, q, r) => { const { runs } = l; let n = 0; for (let i = 0; i < runs.length; i++) n += runs[i].call(l[i], g, me, p, q, r) || 0; return n; };"],
  ["  for (const it of f.hooks.less) hit.dmg *= 1 - (it.less(g, f, me, hit) || 0);",
   "  const { less } = f.hooks;\n  for (let i = 0; i < less.length; i++) hit.dmg *= 1 - (less.runs[i].call(less[i], g, f, me, hit) || 0);"],
  ["const hooksOf = gear => Object.fromEntries(HOOKS.map(h => [h, gear.filter(it => it[h])]))",
   "const hooksOf = gear => Object.fromEntries(HOOKS.map(h => { const l = gear.filter(it => it[h]); l.runs = l.map(it => it[h]); return [h, l]; }))"],
  // a double. The first one has to come before copyOf() goes
  ["[it, Object.assign(copyOf(d, Object.getPrototypeOf(it)), it)]", "[it, (({ $, seen, ...own }) => Object.assign(copyOf(d, Object.getPrototypeOf(it)), own))(it)]"],
  ["  d.live = d.gear.filter(it => it.use || HOOKS.some(h => it[h]));\n",
   "  d.live = d.gear.filter(it => it.use || HOOKS.some(h => it[h])).map(it => it.$); d.worn = d.gear.map(it => it.$); d.derives = d.worn.some(s => s.derived);\n  d.c.$ = d.c.skills.map((s, i) => traits(d.key + i, s)); d.c.firm = d.c.$.filter(s => s.steady); d.c.seen = null;\n"],
  ["fx: Object.fromEntries(Object.entries(me.fx).map(([k, e]) => [k, { ...e, end: null, r: 0 }])) });",
   "fx: new Effects() });\n  for (const e of me.fx.$on) put(d.fx, e.$, Object.assign(new Effect(e.t, e.v, e.fade, e.$), e, { end: null, r: 0 }));"],
  // gear
  ["function copyOf(me, entry) {\n  const it = Object.assign(Object.create(entry), { cd: 0, on: 0, stacks: 0, up: false, seen: new WeakMap() });\n  for (const k in entry) if (typeof entry[k] === 'function' && ![...HOOKS, 'setup', 'use', 'when'].includes(k)) Object.defineProperty(it, k, { get: () => entry[k](me, it) });\n  return it;\n}\n",
   ""],
  ["  me.live = me.gear.filter(it => it.use || HOOKS.some(h => it[h]));\n",
   "  me.live = me.gear.filter(it => it.use || HOOKS.some(h => it[h])).map(it => it.$); me.worn = me.gear.map(it => it.$); me.derives = me.worn.some(s => s.derived);\n"],
  ["shields: [], gear: [], live: [], items: [],",
   "shields: [], gear: [], live: [], worn: [], derives: false, items: [],"],
  ["  for (const it of me.live) {\n    if (it.cd > 0) it.cd = Math.max(0, it.cd - dt);\n    if (it.on > 0 && (it.on -= dt) <= 0) { it.on = it.stacks = 0; over = over || it.stats || it.derived; }\n  }",
   "  for (const s of me.live) {\n    if (s.cd > 0) s.cd = Math.max(0, s.cd - dt);\n    if (s.on > 0 && (s.on -= dt) <= 0) { s.on = s.stacks = 0; over = over || s.lends; }\n  }"],
  ["const flip = (me, it, up) => { if (it.up !== up) { it.up = up; refit(me); } };",
   "const flip = (me, { $: s }, up) => { if (s.up !== up) { s.up = up; refit(me); } };"],
  // sheets
  ["lent = Object.values(me.fx);",
   "lent = me.fx.$on.filter(e => e.stats || e.derived);"],
  ["  const count = () => { add(me.gear, 'stats');",
   "  const count = () => { for (const s of me.worn) if (s.stats) s.stats(plus, me, s.it);"],
  ["  if ([...me.gear, ...lent].some(it => it.derived)) { add(me.gear, 'derived');",
   "  if (me.derives || lent.some(e => e.derived)) { for (const s of me.worn) if (s.derived) s.derived(plus, me, s.it);"],
  ["  if (old.plus && old.form === me.c.form) me.c.skills = me.c.skills.map((s, i) => old.skills[i].name === s.name ? Object.assign(old.skills[i], s) : s);",
   "  if (old.plus && old.form === me.c.form) for (let i = 0, { skills, $ } = me.c; i < 4; i++) if (old.skills[i].name === skills[i].name) { skills[i] = pour(me.key + i, old.skills[i], skills[i]); $[i] = traits(me.key + i, skills[i]); }"],
  ["at = k => (...n) => n[Math.max(1, have[k]) - 1];",
   "at = k => { const r = Math.max(1, have[k]); return (a, b, c, d, e, f) => r === 1 ? a : r === 2 ? b : r === 3 ? c : r === 4 ? d : r === 5 ? e : f; };"],
  ["  [...c.skills, ...(c.also || [])].forEach((s, n) => { const i = n % 4; s.rank = s.rank || rank('QWER'[i]); if (!s.fixed) s.cd *= 100 / (100 + Math.min(500, x.ah + (i < 3 || s.ult === false ? x.bh : x.uh))); });",
   "  const study = from => (s, i) => learn(key + (from + i), s, rank('QWER'[i]), x.ah + (i < 3 || s.ult === false ? x.bh : x.uh));\n  c.$ = c.skills.map(study(0)); if (c.also) c.also.forEach(study(4));"],
  ["  c.lasting = c.skills.map(s => s.lasts ? s : null);\n  const same = sheet(c);",
   "  c.lasting = c.$.map(s => s.lasts || null); c.firm = c.$.filter(s => s.steady); c.seen = null;\n  const same = sheet(c, key + x.form);"],
  ["const layout = new Set();\nlet ordered = null;\nfunction sheet(c) {\n  let news = !ordered;\n  for (const k in c) if (!layout.has(k)) { layout.add(k); news = true; }\n  if (news) ordered = new Function('c', 'return { ' + [...layout].map(k => k + ': c.' + k).join(', ') + ' };');\n  return ordered(c);\n}\n",
   ""],
  // skills. freed: free() for a form that is known already
  ["  const { lasting } = f.c;\n  for (let i = 0; i < 4; i++) {\n    const s = lasting[i];\n    if (i === busy || (s !== null && holds(f, s.lasts))) f.cd[i] = f.c.skills[i].cd;",
   "  const { lasting, $: all } = f.c;\n  for (let i = 0; i < 4; i++) {\n    const what = lasting[i];\n    if (i === busy || (what !== null && holds(f, what))) f.cd[i] = all[i].cd;"],
  ["const form = (f, i) => { const s = f.c.skills[i]; return s.now && s.now(f) || s; };",
   "const form = (f, i) => formed(f, i).s;"],
  ["const free = (f, i, cd, cast = f.cast) => {\n  const s = form(f, i), of = s.of ?? i;\n  if (!f.c.skills[of].rank ",
   "const free = (f, i, cd, cast = f.cast) => freed(f, i, formed(f, i), cd, cast);\nconst freed = (f, i, s, cd, cast) => {\n  const of = s.of ?? i;\n  if (!f.c.$[of].rank "],
  ["const ready = (f, i) => { const { needs } = form(f, i); return free(f, i) && (!needs || !!needs(f.foe)); };",
   "const ready = (f, i) => { const s = formed(f, i), { needs } = s; return freed(f, i, s, undefined, f.cast) && (!needs || !!needs(f.foe)); };"],
  ["const steady = f => f.windup && f.c.skills.find(s => holds(f, s.steady));",
   "const steady = f => { if (f.windup) for (const s of f.c.firm) if (holds(f, s.steady)) return s.s; return null; };"],
  ["Object.values(fx).some(e => e.shut)", "fx.$on.some(e => e.shut)"],
  ["    const fx = {};\n    for (const k in foe.fx) fx[k] = { ...foe.fx[k] };", "    const fx = new Effects();\n    for (const e of foe.fx.$on) put(fx, e.$, { ...e });"],
  // An object that somebody else is made from gets a layout of its own, and from then on all code that reads fighters is slow. So these two aren't made from the fighter, they only ask him
  ["Object.assign(Object.create(me.foe), old, { x: b.spot.x, y: b.spot.y })", "new Remembered(me.foe, old, b.spot.x, b.spot.y)"],
];
// For all blocks of the page: whoever deletes an effect, sets one without give() or goes through all of them
const everywhere = code => all(code
  .replace(/delete ((?:\w+\.)*fx)\.(\w+)/g, "drop($1, '$2')").replace(/delete ((?:\w+\.)*fx)\[((?:[^[\]]|\[[^[\]]*\])+)\]/g, 'drop($1, $2)')
  .replace(/((?:\w+\.)+fx)\.(\w+) = (?=[^=])/g, "into($1, '$2').is = ").replace(/((?:\w+\.)+fx)\[((?:[^[\]]|\[[^[\]]*\])+)\] = (?=[^=])/g, 'into($1, $2).is = ')
  .replace(/for \(const (\w+) in ((?:\w+\.)*fx)\)/g, 'for (const $1 of namesOf($2))').replace(/Object\.values\(((?:\w+\.)*fx)\)/g, '$1.$on.slice()')
  .replace(/Object\.assign\(Object\.create\(f\), P\)/g, 'new Placed(f, P, P.x, P.y)').replace(/Object\.create\(me, \{ c: \{ value: c \} \}\)/g, 'new Dressed(me, { c })')
  // Helpers that meet all kinds of objects: put where they're called, so that each place only sees its own
  .replace(/\b(tell|total)\((\w+(?:\.\w+)*), '(\w+)'/g, '$1($2, $2.hooks.$3').replace(/\bamount\((\w+(?:\.\w+)*), '(\w+)'\)/g, 'strength($1.fx.$2)')
  .replace(/(?<![\w.])dist\((\w+(?:\.\w+)*), (\w+(?:\.\w+)*)\)/g, 'hypot($1.x - $2.x, $1.y - $2.y)').replace(/(?<![\w.])angle\((\w+(?:\.\w+)*), (\w+(?:\.\w+)*)\)/g, 'Math.atan2($2.y - $1.y, $2.x - $1.x)')
  .replace("['stun', 'air', 'pin', 'fear', 'charm', 'taunt'].some(k => fx[k] && held(fx[k].t))", ['stun', 'air', 'pin', 'fear', 'charm', 'taunt'].map(k => `(fx.${k} && held(fx.${k}.t))`).join(' || '))
  .replace(/Math\.hypot\(/g, (m, at, all) => { let depth = 0, commas = 0; for (let i = at + m.length; i < all.length; i++) { const c = all[i]; if ('([{'.includes(c)) depth++; else if (')]}'.includes(c)) { if (!depth) break; depth--; } else if (c === ',' && !depth) commas++; } return commas === 1 ? 'hypot(' : m; }));
const all = code => { const odd = code.match(/(?:delete [^;]*\bfx[.[]|\w\.fx\[[^;=]*\] = [^=]).*/); if (odd) throw Error(`fast.js doesn't know this way to end or set an effect: ${odd[0].trim().slice(0, 200)}`); return code; };
// After ALIKE, when all fields of a fighter are known: him with some things as they were, somewhere else, or with another sheet, and everything else as it is. Object.create(f) would give him a layout of his own
const GHOSTS = `{
  const like = own => new Function(\`return class { constructor(f, o, x, y) { this.$f = f; \${own.map(k => \`this.\${k} = \${k === 'x' || k === 'y' ? k : 'o.' + k};\`).join(' ')} } \${Object.keys(extras).filter(k => !own.includes(k)).map(k => \`get \${k}() { return this.$f.\${k}; }\`).join(' ')} }\`)();
  Remembered = function (f, o, x, y) { Remembered = like([...new Set([...Object.keys(o), 'legs'])]); return new Remembered(f, o, x, y); };      // whatever recall() writes down. Only Urgot has legs
  Placed = like(['x', 'y', 'r']); Dressed = like(['c']);
}`;
module.exports = { FAST, FASTER, EFFECTS, GHOSTS, everywhere, ALIKE };
