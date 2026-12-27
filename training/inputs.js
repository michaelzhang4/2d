'use strict';
// A name for every number that goes into the network. learn.py --grow finds by it what the network knows already, wherever that has moved to.
//   node inputs.js eyes.json        prints { sizes: from bots.js, row: what observe() writes, parts: [[name, names of its inputs, numbers out, does it add a bias]] }
const fs = require('fs'), { bots } = require('./weights.js');
const many = (n, name) => Array.from({ length: n }, (_, i) => `${name} ${i}`), fill = (l, n) => [...l, ...Array(n - l.length).fill('-')];     // '-': nothing there

module.exports = eyes => {
  const { partsOf, sizes } = bots(eyes.who), { LIVE, STATES, HAND, KEY, HELD, LAND, SETUP, SIDE, WIDE, DEEP, SMALL, WALKS } = sizes, { who, common, own, traits, marks, team } = eyes;
  const effects = list => list.flatMap(([k, t, v]) => [...t ? [`${k} time`] : [], ...v ? [`${k} strength`] : []]);
  const cast = ['cast ahead', 'cast aside', 'cast to x', 'cast to y'], did = ['ahead', 'aside', 'stood', 'attacked', 'Q', 'W', 'E', 'R', 'item'], shot = ['there', 'side', 'when', 'size', 'ahead', 'aside'];
  const about = ['health', 'health points', 'mana', 'mana points', 'speed', 'attacks a second', 'shield', 'shield against physical', 'shield against magic', 'next attack', 'winding up', 'until it lands', 'casting', 'until it casts', 'dashing', 'dash left', 'hanging', ...effects(common)];
  const me = ['speed ahead', 'speed aside', ...cast, ...many(8, 'wall'), ...[0, 1, 2].flatMap(n => did.map(k => `${n} ago ${k}`)), ...[0, 1].flatMap(n => shot.map(k => `shot ${n} ${k}`)), 'homing', 'mine is flying', ...many(WALKS, 'danger'), 'clock', 'how late'];
  const other = ['there', 'gone', 'distance', 'distance if near', 'out of my reach', 'out of theirs', 'in my reach', 'in theirs', 'speed ahead', 'speed aside', ...cast, 'dash ahead', 'dash aside', 'turned', 'turned aside', 'friend', 'hiding for'];
  const sheet = ['level', 'ad', 'bonus ad', 'ap', 'crit', 'crit damage', 'attack speed', 'armor', 'mr', 'hp', 'regen', 'mana', 'mana regen', 'base speed', 'ms', 'swift', 'range', 'windup', 'ah', 'uh', 'ih', 'lethality', 'pen', 'mpen', 'pierce', 'tenacity', 'grip', 'steal', 'vamp', 'power', 'ranged', 'magic', 'rank Q', 'rank W', 'rank E', 'rank R'];
  const press = ['ready', 'cooldown', 'cooldown if short', 'in reach', 'out of reach', 'share of health', 'kills', 'reach', 'rank', 'whole cooldown', 'cost', 'cast time', 'other form', 'now', 'myself', 'friend'], states = ['cooling', 'on', 'stacks', 'up'];
  const way = ['ahead', 'aside', 'distance', 'distance if near'], site = ['I am in it', 'they are in it', ...way.map(k => 'way in ' + k), ...way.map(k => 'their way in ' + k), 'middle ahead', 'middle aside', 'long', 'wide', 'mine', 'theirs', 'how long it stays'];
  const special = k => fill([...effects(own[k].body), ...own[k].spots.flatMap(([list, look, , turned]) => ['there', 'x', 'y', 'to them', ...turned ? ['ahead', 'aside'] : []].map(s => `${list}${look === null ? '' : ':' + look} ${s}`)), ...own[k].sides > 4 ? [...many(own[k].sides, 'leg'), ...many(own[k].sides, 'edge'), 'leg lean'] : own[k].sides ? [...many(4, 'vital'), ...many(4, 'edge'), 'vital lean', 'vital waits', 'vital left'] : []], traits);
  const scars = k => fill(effects(own[k].marks), marks), rows = (what, list, more) => list.flatMap(k => more.map(s => `${what} ${k} ${s}`));
  const inputs = { gear: eyes.gear, held: rows('', eyes.gear, states), button: eyes.buttons, who, press, land: eyes.lands, site, sheet, mood: many(SETUP, 'set-up'), tone: many(SETUP, 'set-up'), side: [...about, ...other, ...many(KEY, 'button'), ...many(HELD, 'gear')],
    wide: [...about, ...me, ...many(KEY, 'button'), ...many(HELD, 'gear'), ...many(LAND, 'land'), ...['near', ...team > 1 ? ['foes', 'friends'] : []].flatMap(k => many(SIDE, k))], deep: many(WIDE, 'wide'), heads: many(DEEP, 'deep'), at: many(SIDE, 'side'), aim: many(KEY, 'key') };
  for (const k of who) Object.assign(inputs, { ['mine ' + k]: special(k), ['his ' + k]: [...special(k), ...scars(k).map(s => s === '-' ? s : s + ' on me')], ['on ' + k]: scars(k), ['small ' + k]: many(DEEP, 'deep'), ['says ' + k]: many(SMALL, 'small') });
  const parts = partsOf(eyes).map(([name, ins, outs, bias]) => { const l = inputs[name]; if (l.length !== ins) throw Error(`${name} has ${ins} inputs, but ${l.length} names`); return [name, l, outs, bias ? 1 : 0]; });
  const gear = Array.from({ length: LIVE }, (_, n) => states.map(s => `gear ${n} ${s}`)).flat(), hers = many(marks, 'mark on me'), his = many(marks, 'mark of mine');
  const row = [...about.concat(me, many(traits, 'own'), gear, sheet).map(k => 'me: ' + k), ...Array.from({ length: 2 * team - 1 }, (_, n) => [...about, ...other, ...many(traits, 'own'), ...hers, ...his, ...gear, ...sheet, ...Array.from({ length: HAND }, (_, i) => press.map(k => `button ${i} ${k}`)).flat()].map(k => `${n}: ${k}`)).flat(),
    ...Array.from({ length: eyes.sites }, (_, n) => site.map(k => `place ${n} ${k}`)).flat(), ...Array.from({ length: eyes.list }, (_, n) => press.map(k => `my button ${n} ${k}`)).flat()];
  return { sizes, row, parts };
};
if (require.main === module) process.stdout.write(JSON.stringify(module.exports(JSON.parse(fs.readFileSync(process.argv[2], 'utf8')))));
