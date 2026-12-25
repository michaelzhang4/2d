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
module.exports = { FAST, ALIKE };
