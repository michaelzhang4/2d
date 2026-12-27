/* =========================== TRAINED BOTS ===========================
   One small neural network, trained by fighting itself, plays everyone
   in TRAINED, at every level and with any runes and items. Ten times a
   second observe() turns the fight into numbers, the network picks a way
   to walk or a button, and act() carries it out. It only ever sees the
   others as they were 0.2 to 0.3s ago, like a person, so it has to read
   you, not out-react you. Of someone who hides it only knows where they
   were last seen. */

const TICK = .1, LAG = [2, 3];                             // seconds per decision, and how many decisions late it sees things (varies)
const WALKS = 17, SPOTS = 21, AIMS = 37;                   // 16 headings and standing still. Aims: 21 places round the target, then 16 directions
const ORDER = Object.keys(CHAMPS);                         // everyone, in the order of the menu
const TRAINED = [];                                        // the champions the network knows, in its own order
const trainedFor = (key, foe) => TRAINED.includes(key) && TRAINED.includes(foe);         // is there a trained bot for this champion against that one?

// Adds a champion. Every one after the first seven is a single call of this: a row of BASE, one of SKILLS, a kit as in CHAMPS, an entry of BRAINS, and looks for what's drawn on the ground or in the air.
const LOOKS = {};
function champion(key, { base, order, kit, brain, looks }) {
  BASE[key] = base; SKILLS[key] = order; CHAMPS[key] = kit; BRAINS[key] = brain; Object.assign(LOOKS, looks);
  if (!ORDER.includes(key)) ORDER.push(key);
}

/* ---- what it looks at ----
   A network only understands what it learned with, in the same places. So EYES comes with the weights. A script finds it by watching fights:
     gear: ids of runes and items     buttons: the rows of everything that can be pressed, items by id and the rest as 'champion n name', n: 0 an attack, 1 to 4 Q W E R
     common: effects that several champions have, [name, its usual time, its usual strength or 0]     own: { champion: what only this one has }
       body: the same for effects on itself, and numbers on the fighter, [name, 0, the most]     marks: effects on its enemies
       spots: places, [list, look, its usual time, does it point somewhere, its name in `lands` if how big it is matters]     sides: 4 if it has vitals, 6 if it has legs, else 0
     lands: kinds of places in the arena that one can be in, or that are in the way, named after whose they are     sites: the most of them at a time
     traits, marks: how many numbers all that takes for the champion with the most     team: fighters on a side     list: most buttons at a time */
let EYES = null;
const LIVE = 12, STATES = 4, SPOT = 6;                     // runes and items that do something, and how many numbers say what they're up to. As many are kept of a place
const HAND = 5, PRESS = 16, SHEET = 36, SITE = 17;         // what every champion can press: an attack, Q W E R. Numbers about a button, about someone's stats, and about a place in the arena
const ABOUT = 17, MINE = 74, THEIRS = 20;                  // numbers about any fighter besides EYES.common, more about myself, more about somebody else
const clip = (v, m) => v > m ? m : v < -m ? -m : v;
const lasting = (e, usual) => !e ? 0 : .2 + .8 * Math.min(1, e.t / usual);     // an effect as one number: is it on, and for how long

const moment = () => ({ F: [], body: [], marks: [], gear: Array(LIVE * STATES).fill(0), spots: [], sides: [], hand: [], rows: [], open: [], takes: [], risks: [], shots: [], blasts: [], zone: undefined });
const trainedBrain = () => ({ trained: true, name: 'trained', next: 0, first: 0, last: -1, u: 0, did: [], self: moment(), others: null, near: null, places: [], list: [], size: 0, sites: [], zone: undefined, since: Infinity });

// What stays the same about a fighter during a fight: their runes and items by number, first the ones that do something. The rest only adds stats.
function known(f) {
  const id = new Map(EYES.gear.map((k, n) => [GEAR[k], n])), all = f.gear.map(it => ({ it, id: id.get(Object.getPrototypeOf(it)) })).filter(o => o.id !== undefined).sort((p, q) => p.id - q.id);
  const live = all.filter(({ it }) => it.use || HOOKS.some(h => it[h])).slice(0, LIVE), row = k => EYES.buttons.indexOf(k);
  return { f, live, ids: [...live, ...all.filter(o => !live.includes(o))].map(o => o.id), items: f.items.map(it => it && it.use ? row(EYES.gear[id.get(Object.getPrototypeOf(it))]) : -1),
    rows: Array.from({ length: HAND }, (_, n) => new Map(EYES.buttons.flatMap((k, i) => k.startsWith(`${f.key} ${n} `) ? [[k.slice(f.key.length + 3), i]] : []))), sheet: new Float32Array(SHEET), from: null, turns: null };
}

// Places in the arena that mean something to somebody, like Rengar's bushes, are in the scenery of their sheet: { x, y, w, h }. Two kinds of them on one champion need a look each.
// What somebody makes there during the fight is one as well if it has a size, { x, y, size }, like Gwen's mist. A wall has one below 0: how close to its middle a body gets
const landOf = (key, { look }) => look ? `${key} ${look}` : key;
// What place s is to me and to the one I'm dealing with, whose radius is r and who seems to be at P: who's in there, how do I get in, how do they, or up to a wall, where's its middle, how big is it. SITE numbers with whose it is and how long it stays
function site(X, o, s, me, P, r, cu, su, mine, theirs, lasts) {
  const { size } = s, w = size ? 2 * Math.abs(size) : s.w, h = size ? w : s.h, x = size ? s.x : s.x + w / 2, y = size ? s.y : s.y + h / 2, edge = Math.min(20, w / 3, h / 3);
  const inside = p => size ? Math.hypot(p.x - x, p.y - y) < size : p.x >= s.x && p.x <= s.x + w && p.y >= s.y && p.y <= s.y + h, vec = (dx, dy, k) => { X[o++] = clip((dx * cu + dy * su) / k, 1.5); X[o++] = clip((dy * cu - dx * su) / k, 1.5); };
  const way = (p, r) => {
    const off = size ? Math.hypot(p.x - x, p.y - y) || 1 : 0, k = size < 0 ? (r - size) / off : Math.min(1, (size - edge) / off), to = size ? inArena(x + (p.x - x) * k, y + (p.y - y) * k, r) : inArena(clamp(p.x, s.x + edge, s.x + w - edge), clamp(p.y, s.y + edge, s.y + h - edge), r), d = dist(p, to);
    vec(to.x - p.x, to.y - p.y, Math.max(d, 1)); X[o++] = Math.min(d, 1333) / 1333; X[o++] = Math.min(d, 445) / 445;
  };
  X[o++] = inside(me) ? 1 : 0; X[o++] = inside(P) ? 1 : 0; way(me, me.r); way(P, r); vec(x - me.x, y - me.y, 445);
  X[o++] = size ? w / 1000 : Math.abs(w * cu) / 1000 + Math.abs(h * su) / 1000; X[o++] = size ? w / 1000 : Math.abs(w * su) / 1000 + Math.abs(h * cu) / 1000; X[o++] = mine ? 1 : 0; X[o++] = theirs ? 1 : 0; X[o++] = Math.min(1, lasts / 10);
  return o;
}

// Whom is a skill or an item for? If it isn't what one would think, it says so itself: whom: ['friend', 'self']
const FOES = ['enemy'], SELF = ['self'];
const whom = s => s.whom || (s.aim && s.aim !== 'self' ? FOES : SELF);

// How far a skill reaches from where I stand. A size can be a list: [at its start, at its end]
const widest = v => Array.isArray(v) ? Math.max(...v) : v || 0;
const span = s => s.aim === 'spot' ? (s.range || 0) + (s.runs || widest(s.r)) : Math.max(s.range || 0, (s.ahead || 0) + widest(s.r));

// The lower one of two health bars, like Kled's, 0 for everybody else. floor: no hit takes them below that, because of the upper one or while they're `undying`
const lower = f => f.c.low ? f.c.low(f) : 0, floor = f => Math.max(lower(f), amount(f, 'undying'));
// What button n of f's would take off someone's health right now, shields aside. Nothing if they hold one like Pantheon's towards f
const PLAIN = { type: 'physical' };
function bite(f, n, foe) {
  const { c } = f, least = floor(foe), s = n ? form(f, n - 1) : PLAIN;
  if (screened(foe, f)) return 0;
  const all = !n ? f.fx.blind ? 0 : c.ad * (1 + c.crit * (c.crits - 1)) : !c.skills[s.of ?? n - 1].rank ? 0 : s.power ? s.power(f, foe) : s.dmg || 0;
  return Math.min(all && all * through(foe, f, s), least ? Math.max(0, foe.hp - least) : Infinity);
}

// The effects in a list, as numbers. In the list of a champion's own there may be plain numbers of the fighter, too.
function feel(f, list, out, o = 0) {
  for (let n = 0; n < list.length; n++) {
    const l = list[n], name = l[0], usual = l[1], most = l[2], e = f.fx[name];
    if (usual) out[o++] = lasting(e, usual);
    if (most) out[o++] = clip((usual ? e ? e.v : 0 : f[name] || 0) / most, 2);
  }
}

// Button n of a list, 9 numbers each: ready, seconds left, how far it reaches, rank, whole cooldown, cost, cast time, is it another skill than usual, is it being cast.
function button(hand, n, ready, cd, far, rank, rest, cost, cast, other, now) {
  const o = n * 9;
  hand[o] = ready ? 1 : 0; hand[o + 1] = cd; hand[o + 2] = far; hand[o + 3] = rank; hand[o + 4] = rest; hand[o + 5] = cost; hand[o + 6] = cast; hand[o + 7] = other ? 1 : 0; hand[o + 8] = now ? 1 : 0;
}

// Everything about fighter f that anyone watching could see right now, written into S. An enemy's quick cast stays hidden until it's fired.
// And if they're out of sight themselves, so does where they are and what they're doing there. Health and cooldowns are at the bottom of the screen for everybody.
function look(g, f, S, { live, rows }, hide) {
  const out = !!hide && !canSee(f), at = out ? f.at : f, { c, fx } = f, d = out ? null : f.dash, w = out ? null : f.windup, { F, hand } = S, hidden = hide && f.cast && (out || !telegraphed(f.cast.s)), cast = hidden ? null : f.cast, own = EYES.own[f.key], quick = attackSpeed(f);
  let o = 0;
  S.t = g.t; S.f = f; S.c = c; S.x = at.x; S.y = at.y; S.vx = at.vx; S.vy = at.vy; S.pace = speedOf(f); S.gone = out || !canTarget(f); S.barred = !out && barred(f, f.foe.real || f.foe); S.lost = out ? f.unseen : 0; S.reach = reach(f);
  S.hp = lower(f) ? f.hp : Math.max(0, f.hp - amount(f, 'doom') * f.max) + (c.rises ? c.rises(f) : 0);      // until they're dead, and for good
  S.cast = cast && { a: cast.a, x: cast.x, y: cast.y }; S.dash = d && { vx: d.vx, vy: d.vy, t: d.t };
  F[o++] = f.hp / f.max; F[o++] = f.hp / 1500; F[o++] = c.mp ? f.mp / c.mp : 1; F[o++] = f.mp / 500; F[o++] = S.pace / 430; F[o++] = quick / 2;
  F[o] = F[o + 1] = F[o + 2] = 0;                          // shields, by what they stop
  for (const s of f.shields) F[o + (s.only === 'physical' ? 1 : s.only === 'magic' ? 2 : 0)] += s.v / f.max;
  o += 3;
  F[o++] = Math.min(f.atkCd, 2) * .7; F[o++] = w ? 1 : 0; F[o++] = w ? w.t * 2.8 : 0;
  F[o++] = cast ? 1 : 0; F[o++] = cast ? cast.t : 0; F[o++] = d ? 1 : 0; F[o++] = d ? Math.min(d.t, 2) : 0; F[o++] = d && d.hangs ? 1 : 0;
  feel(f, EYES.common, F, o);
  button(hand, 0, f.atkCd <= 0 && !cast && !fx.unarmed && !helpless(f), f.atkCd, S.reach, 1, 1 / quick, 0, c.windup / quick, false, w);
  S.rows[0] = rows[0].get(c.ranged ? 'ranged' : 'melee') ?? 0;
  for (let i = 0; i < 4; i++) {
    const usual = c.skills[i], s = form(f, i), of = s.of ?? i, { rank, cd: rest } = c.skills[of], cd = hidden && f.cast.i === of ? 0 : f.cd[of], names = rows[i + 1];      // of: it belongs to another key's skill
    button(hand, i + 1, free(f, i, cd, cast), cd, span(s), rank / 5, rest, (s.cost || 0) / (f.mp + 1), s.cast, s !== usual, cast && cast.i === of);
    S.rows[i + 1] = names.get(s.name) ?? names.get(usual.name) ?? 0;
  }
  feel(f, own.body, S.body);
  for (let n = 0, o = 0; n < own.spots.length; n++, o += SPOT) {
    const [list, kind] = own.spots[n], at = (g[list] || f[list]).find(p => (p.owner === f || !p.owner) && !(hide && p.veiled) && (kind === null || (p.look ?? p.slot) === kind));
    S.spots[o] = at ? 1 : 0;
    if (at) { S.spots[o + 1] = at.x; S.spots[o + 2] = at.y; S.spots[o + 3] = at.t ?? at.life; S.spots[o + 4] = at.a || 0; S.spots[o + 5] = at.solid ? -at.solid : at.r || 0; }      // how big it is, less than nothing if it's a wall
  }
  if (own.sides) {                                         // which sides, and whether each of them counts yet. Vitals: how long until they do, and how long they stay. Legs: the longer until they can fire, the less
    const { legs } = f, all = legs || f.vitals, [v] = f.vitals;
    for (let n = 0; n < own.sides; n++) { const o = all[n]; S.sides[n * 2] = o ? o.a : 0; S.sides[n * 2 + 1] = !o ? 0 : !(o.wait > 0) ? 1 : legs ? .5 * Math.max(0, 1 - o.wait / 10) : .5; }
    if (!legs) { S.sides[8] = v ? Math.max(0, v.wait) : 0; S.sides[9] = v ? f.trial || c.passive.stay + v.wait : 0; }
  }
  for (let n = 0, o = 0; n < live.length; n++, o += STATES) {
    const { it } = live[n];
    S.gear[o] = it.cd ? Math.min(1, .1 + it.cd / (it.rest || it.cd)) : 0; S.gear[o + 1] = it.on ? Math.min(1, .1 + it.on / (it.keep || it.time || it.on)) : 0;
    S.gear[o + 2] = it.stacks && it.most ? Math.min(1, it.stacks / it.most) : 0; S.gear[o + 3] = it.up ? 1 : 0;
  }
}

// The rest of what I see of an enemy f: what we could do to each other at that moment, and everything of theirs that's about to hit.
// shots: { x, y at the time `from`, vx, vy, a, r: how close is a hit, to: when it ends, homing, far: whoever is further along isn't hit }
// blasts: { t: when, hits: is p in it }, with `stays` from then on, or with a path that hurts to cross until then { t, path }
function watch(g, me, f, S) {
  const { shots, blasts } = S, seen = canSee(f), c = seen ? f.cast : null, d = seen ? f.dash : null, P = f.at, who = seen ? f : Object.assign(Object.create(f), P), dark = me.fx.nearsight;      // who: as far as I know     dark: I see no further than that
  const theirs = (o, at = null) => (o.owner === f || o.owner === f.twin) && (!at || at === me);          // also what the other one of two has made, but not what's after the other one of us
  // Where they'll be in t seconds. A cast in the middle of a dash of their own hits where that ends
  const then = t => { const v = d || f, k = !d ? t : c && !c.s.walk && !f.fx.air ? Math.min(d.t, t) : 0; return { x: f.x + v.vx * k, y: f.y + v.vy * k, r: f.r }; };
  for (let i = 0; i < 4; i++) { const { needs } = form(me, i); S.open[i] = !needs || !!needs(who); }
  for (let n = 0; n < HAND; n++) { S.takes[n] = bite(me, n, who); S.risks[n] = bite(who, n, me); }
  S.zone = g.zones.find(z => shuts(z, me));
  shots.length = blasts.length = 0;
  const flies = (x, y, a, speed, r, wait, life, homing, far = life * speed * speed) => shots.push({ x, y, vx: Math.cos(a) * speed, vy: Math.sin(a) * speed, a, r: r + me.r, from: g.t + wait, to: g.t + wait + life, homing, far });
  for (const s of g.shots) if (theirs(s, s.homing && s.to) && !s.gear && !(dark && dist(me, s) > dark.v)) {
    flies(s.x, s.y, s.a, s.speed, s.r, 0, s.life, s.homing);
    const { r } = s.src.s, end = { x: s.x + Math.cos(s.a) * s.speed * s.life, y: s.y + Math.sin(s.a) * s.speed * s.life };
    if (s.over && r) blasts.push({ t: g.t + s.life, hits: p => dist(p, end) < r });          // bursts at the end of its way
  }
  if (d && d.hit) flies(nose(f, d).x, nose(f, d).y, Math.atan2(d.vy, d.vx), Math.hypot(d.vx, d.vy), d.r, 0, d.t, false, Infinity);      // whoever a dash touches at its end is hit, too
  for (const o of bodies(f)) for (const k in o.fx) { const { t, r } = o.fx[k]; if (r && canSee(o)) { const from = o === f ? then(t) : { x: o.x, y: o.y }; blasts.push({ t: g.t + t, hits: p => dist(p, from) < r }); } }
  for (const o of g.things) if (theirs(o) && o.beat) { const T = dueIn(o, me); if (T <= o.t) blasts.push({ t: g.t + T, hits: chases(o, T, me) }); }
    else if (theirs(o, o.on) && o.go && !o.veiled && !(o.sees && !canSee(me))) blasts.push(o.path ? { t: g.t + o.t, path: o } : o.near ? { t: g.t + (o.arm || 0), hits: p => dist(o, p) < o.near, stays: true }
      : o.due ? { t: g.t + Math.min(dueIn(o, me), .75), hits: reaches(o.s, o, o.a), stays: true } : { t: g.t + o.t, hits: reaches(o.s, o, o.a) });      // due: at any moment, so the way out has to begin right now, however long it is
  if (!c || !telegraphed(c.s) || (c.s.aim === 'target' && c.foe !== me)) return;
  const spot = c.s.aim === 'spot', { runs } = c.s;
  if (runs) return flies(c.x, c.y, c.a, c.s.speed, c.s.w, c.t, runs / c.s.speed);
  if (c.s.speed && c.s.aim !== 'target') return flies(f.x, f.y, c.a, c.s.speed, widest(c.s.w), c.t, (spot ? dist(f, c) : c.s.range) / c.s.speed);
  blasts.push({ t: g.t + c.t + (c.s.delay || 0), hits: c.s.aim === 'target' ? () => true : reaches(c.s, spot ? { x: c.x, y: c.y, r: f.r } : then(c.t), c.a) });
}

// Which of the 16 headings are dangerous, and standing still? 0 is safe for .8s, up to 1 for about to be hit. den: in there nothing of theirs gets at me
function dangers(g, me, shots, blasts, den, u, X, o) {
  const fly = shots.filter(s => !s.homing && s.to > g.t), stays = helpless(me) || me.fx.stuck || me.fx.root || (me.cast && !me.cast.s.walk), speed = speedOf(me);
  X.fill(0, o, o + 17);
  if (!fly.length && !blasts.length) return;
  const hurts = (T, from, p) => {
    if (den && dist(den, p) < den.r) return false;
    for (const { x, y, vx, vy, r, from: start, to, far } of fly) { const k = T - start; if (k >= 0 && T <= to && Math.hypot(x + vx * k - p.x, y + vy * k - p.y) < r + 7 && (p.x - x) * vx + (p.y - y) * vy <= far) return true; }
    for (const b of blasts) if (b.path ? T < b.t && crosses(b.path, from, p) : (b.stays ? T > b.t : Math.abs(b.t - T) < .0251) && b.hits(p)) return true;
    return false;
  };
  for (let i = 0; i < 17; i++) {
    const v = i < 16 && !stays ? speed : 0, vx = Math.cos(u + i * TAU / 16) * v, vy = Math.sin(u + i * TAU / 16) * v;
    for (let t = .05, from = me; t < .81; t += .05) {
      const p = room(me, me.x + vx * t, me.y + vy * t);
      if (hurts(g.t + t, from, p)) { X[o + i] = 1.05 - t; break; }
      from = p;
    }
  }
}

// Something like Gwen's mist, if I'm the one it's for and they all seem to be outside of it
const cover = ({ fx: { ghost } }, { others }) => ghost && ghost.den && others.every(a => a.friend || a.f.hp <= 0 || dist(ghost.den, a.spot) >= ghost.den.r) ? ghost.den : null;

// The numbers about a champion that only change with their stats.
const figures = (c, X) => X.set([c.level / 9, c.ad / 200, c.bonus / 150, c.ap / 200, c.crit, c.crits / 2 - 1, c.as + c.ratio * c.quick, c.armor / 100, c.mr / 100, c.hp / 2000, c.regen / 10, c.mp / 800, c.refill / 10, c.speed / 400, c.ms / 50, c.swift * 4,
  c.range / 600, c.windup * 2, c.ah / 50, c.uh / 50, c.ih / 50, c.lethality / 30, c.pen * 2, c.mpen / 20, c.pierce, c.tenacity, c.grip, c.steal * 5, c.vamp * 5, c.power * 5, c.ranged ? 1 : 0, c.suits === 'magic' ? 1 : 0, ...c.skills.map(s => s.rank / 5)]);

// Puts everyone else into b.places: first the enemy I'm dealing with, all directions count from him. Then further enemies, then friends, null where there's nobody.
// He's the nearest one, but doesn't change for a few steps more or less, or everything would turn around all the time.
const CLOSER = 150;
function arrange(b) {
  const { others, places } = b, extra = EYES.team - 1;
  if (others.length > 1) others.sort((p, q) => p.d - q.d);
  const foes = others.filter(o => !o.friend && o.f.hp > 0), pals = others.filter(o => o.friend && o.f.hp > 0);
  if (foes.length && (!foes.includes(b.near) || b.near.d > foes[0].d + CLOSER)) b.near = foes[0];
  const rest = foes.filter(o => o !== b.near);
  places.length = 0;
  places.push(b.near);
  for (let n = 0; n < extra; n++) places.push(rest[n] || null);
  for (let n = 0; n < extra; n++) places.push(pals[n] || null);
  return b.near;
}

/* Writes what `me` knows into X from place o on: first about me, then the same about everyone in b.places, then the places in the arena, then everything I could press and at whom, b.list.
     about someone:   ABOUT + EYES.common + MINE or THEIRS, what only their champion has (`traits`), for others the marks on me and mine on them, what their gear is up to, their sheet,
                      for others what they could press
   Directions are relative to where the one I'm dealing with seems to be. About somebody else they're relative to where that one is. */
const STILL = { vx: 0, vy: 0 };
function observe(g, me, X, o) {
  const b = me.brain, { own, traits, marks } = EYES;
  if (!b.others) Object.assign(b, known(me), { others: g.fighters.filter(f => f !== me).map(f => ({ ...known(f), friend: f.side === me.side, seen: [moment(), moment(), moment(), moment()], scars: [], S: null, spot: null, d: 0, u: 0 })) });
  b.last++;                                                // what I see now, I'll know in 2 or 3 decisions
  b.first = Math.max(b.first, b.last - LAG[Math.random() < .5 ? 0 : 1]);
  b.since = helpless(me) ? Math.min(b.since, b.last) : Infinity;
  const M = b.self, dazed = b.since < Infinity && b.first < b.since;       // held, but it hasn't noticed yet: so it can't break out either
  look(g, me, M, b, false);
  for (const a of b.others) {
    const f = a.friend ? a.f : guise(a.f), now = a.seen[b.last % 4];       // the one of two that I take for them
    look(g, f, now, f === a.f ? a : known(f), !a.friend);
    feel(f, own[me.key].marks, now.marks); feel(me, own[f.key].marks, a.scars);
    if (!a.friend) watch(g, me, f, now);
    const S = a.S = a.seen[b.first % 4], ago = g.t - S.t, k = S.dash ? Math.min(ago, S.dash.t) : ago, v = S.dash || (walked(S) ? S : STILL);
    a.spot = { ...inArena(S.x + v.vx * k, S.y + v.vy * k, f.r), rocks: f.rocks };              // guess where they've got to since
    a.d = dist(me, a.spot); a.u = angle(me, a.spot);
  }
  const near = arrange(b), P = near.spot, u = b.u = near.u, late = g.t - near.S.t, shots = [], blasts = [], passing = [];
  let cu = Math.cos(u), su = Math.sin(u), homing = 0;
  const vec = (x, y, k) => { X[o++] = clip((x * cu + y * su) / k, 1.5); X[o++] = clip((y * cu - x * su) / k, 1.5); }, none = n => { while (n--) X[o++] = 0; };
  const casting = (cast, from, to) => { if (!cast) return none(4); const off = cast.a - angle(from, to); X[o++] = Math.cos(off); X[o++] = Math.sin(off); vec(cast.x - me.x, cast.y - me.y, 667); };
  // what only that champion has, what their gear is up to and their sheet. x: me or one of the others, at: the direction from which the other one of us looks at them
  const special = (x, { body, spots, sides }, at) => {
    const mine = own[x.f.key], end = o + traits;
    for (let i = 0; i < mine.size; i++) X[o++] = body[i];
    for (let n = 0, i = 0; n < mine.spots.length; n++, i += SPOT) {
      const [, , usual, points] = mine.spots[n], px = spots[i + 1], py = spots[i + 2], a = spots[i + 4];
      if (!spots[i]) { none(points ? 6 : 4); continue; }
      X[o++] = .2 + .8 * Math.min(1, spots[i + 3] / usual); vec(px - me.x, py - me.y, 667); X[o++] = Math.min(890, Math.hypot(px - P.x, py - P.y)) / 890;
      if (points) { X[o++] = Math.cos(a - u); X[o++] = Math.sin(a - u); }
    }
    if (mine.sides) {                                      // vitals or legs: the side being faced, then round from there. And how much room whoever has them leaves on each side: nobody gets behind them at the edge
      const all = mine.sides, part = TAU / all, lean = at - Math.round(at / part) * part, on = x === b ? P : me;
      for (let n = 0; n < all; n++) { const way = toWall(on, at - lean + n * part) - on.r; X[o + n] = 0; X[o + all + n] = way / (way + 300); }
      for (let n = 0; n < all; n++) if (sides[n * 2 + 1]) X[o + (((Math.round((sides[n * 2] - at + lean) / part) % all) + all) % all)] = sides[n * 2 + 1];
      o += 2 * all; X[o++] = lean / (part / 2);
      if (all === 4) { X[o++] = sides[8] / 2; X[o++] = sides[9] / 15; }
    }
    none(end - o);
  };
  const worn = (x, { gear, c }) => {
    for (let i = 0; i < LIVE * STATES; i++) X[o++] = gear[i];
    if (x.from !== c) { figures(c, x.sheet); x.from = c; x.turns = null; }
    X.set(x.sheet, o); o += SHEET;
  };
  // one button at someone d away: `ready` for that, taking `share` of their health
  const press = (hand, n, ready, d, share, self, friend) => {
    const i = n * 9, cd = hand[i + 1], far = hand[i + 2];
    X[o++] = ready ? 1 : 0; X[o++] = Math.min(cd, 14) / 14; X[o++] = Math.min(cd, 1.5) / 1.5; X[o++] = d <= far ? 1 : 0; X[o++] = clip((d - far) / 445, 1); X[o++] = Math.min(share, 1.5); X[o++] = share >= 1 ? 1 : 0; X[o++] = Math.min(far, 3000) / 1000;
    X[o++] = hand[i + 3]; X[o++] = Math.min(hand[i + 4], 40) / 20; X[o++] = Math.min(hand[i + 5], 1.5); X[o++] = hand[i + 6]; X[o++] = hand[i + 7]; X[o++] = hand[i + 8]; X[o++] = self ? 1 : 0; X[o++] = friend ? 1 : 0;
  };

  // ---- me ----
  for (const v of M.F) X[o++] = v;
  vec(me.vx, me.vy, 430); casting(M.cast, me, P);
  for (let i = 0; i < 8; i++) X[o++] = Math.min(890, toWall(me, u + i * TAU / 8) - me.r) / 890;
  for (let n = 0; n < 3; n++) {                            // my last three actions. The enemy I see hasn't answered to them yet
    const [kind, a] = b.did[n] || [-1, null];
    if (a === null) none(2); else { X[o++] = Math.cos(a - u); X[o++] = Math.sin(a - u); }
    for (let i = -1; i <= HAND; i++) X[o++] = kind === i + 1 ? 1 : 0;
  }
  // what's flying at me: the two shots passing closest, the next homing one, and which ways are safe
  b.zone = undefined;
  for (const { friend, f, S } of b.others) if (!friend && f.hp > 0) { shots.push(...S.shots); blasts.push(...S.blasts); b.zone = b.zone || S.zone; }
  for (const { x, y, vx, vy, a, r, from, to, homing: follows } of shots) {
    const speed = Math.hypot(vx, vy), k = g.t - from, dx = me.x - x - vx * k, dy = me.y - y - vy * k, along = (dx * vx + dy * vy) / speed;
    if (follows) homing = Math.max(homing, 1 - clip(Math.hypot(dx, dy) / speed, .9));
    else if (along > -90 && g.t + along / speed < to) passing.push([Math.abs(dy * vx - dx * vy), clip((dy * vx - dx * vy) / speed / 222, 1.5), along / speed, r / 150, Math.cos(a - u), Math.sin(a - u)]);
  }
  passing.sort((p, q) => p[0] - q[0]);
  for (let n = 0; n < 2; n++) if (passing[n]) { X[o++] = 1; for (let i = 1; i < 6; i++) X[o++] = passing[n][i]; } else none(6);
  X[o++] = homing; X[o++] = g.shots.some(s => s.owner === me && !s.homing && !s.gear) ? 1 : 0;
  dangers(g, me, shots, blasts, cover(me, b), u, X, o); o += WALKS;
  X[o++] = Math.min(g.t, 60) / 60; X[o++] = late * 3;
  special(b, M, angle(P, me)); worn(b, M);

  // ---- the others ----
  for (const a of b.places) {
    if (!a) { none(M.F.length + THEIRS + traits + 2 * marks + LIVE * STATES + SHEET + HAND * PRESS); continue; }
    const { S, d, scars, friend } = a;
    cu = Math.cos(a.u); su = Math.sin(a.u);
    for (const v of S.F) X[o++] = v;
    X[o++] = 1; X[o++] = S.gone ? 1 : 0; X[o++] = d / 1333; X[o++] = Math.min(d, 445) / 445; X[o++] = clip((d - M.reach) / 445, 1); X[o++] = clip((d - S.reach) / 445, 1); X[o++] = d <= M.reach ? 1 : 0; X[o++] = d <= S.reach ? 1 : 0;
    vec(S.vx, S.vy, 430); casting(S.cast, S, me); if (S.dash) vec(S.dash.vx, S.dash.vy, 1290); else none(2);
    X[o++] = 1 - Math.cos(a.u - u); X[o++] = Math.sin(a.u - u); X[o++] = friend ? 1 : 0; X[o++] = Math.min(S.lost, 5) / 5;          // where they are, seen from the one I'm dealing with, and for how long they've been hiding
    special(a, S, a.u);
    for (let i = 0; i < marks; i++) X[o++] = scars[i] || 0;
    for (let i = 0; i < marks; i++) X[o++] = S.marks[i] || 0;
    worn(a, S);
    for (let n = 0; n < HAND; n++) press(S.hand, n, S.hand[n * 9], d, friend ? 0 : S.risks[n] / (M.hp + 1), false, friend);
  }

  // ---- places in the arena ----
  cu = Math.cos(u); su = Math.sin(u); b.sites.length = 0;
  const land = (x, name, s, lasts) => { const row = EYES.lands.indexOf(name); if (row >= 0 && b.sites.length < EYES.sites) { o = site(X, o, s, me, P, near.f.r, cu, su, x === b, x !== b && !x.friend, lasts); b.sites.push(row); } };
  const lands = (x, { c, spots }) => {
    for (const s of c.scenery || []) land(x, landOf(x.f.key, s), s, Infinity);
    own[x.f.key].spots.forEach(([, , , , name], n) => { const i = n * SPOT; if (name && spots[i]) land(x, name, { x: spots[i + 1], y: spots[i + 2], size: spots[i + 5] }, spots[i + 3]); });
  };
  lands(b, M); for (const a of b.places) if (a) lands(a, a.S);
  none((EYES.sites - b.sites.length) * SITE);

  // ---- what I can press, and at whom ----
  b.size = 0;
  const { hand } = M, offer = (n, s, row, can) => {        // can: could it be pressed at all? The rest depends on whom it's for
    const add = (place, ok, d, share) => {
      if (b.size === EYES.list) return;
      const e = b.list[b.size] ||= {}, a = b.places[place];
      e.n = n; e.s = s; e.row = row; e.place = place; e.can = ok && !dazed; b.size++;
      press(hand, n < HAND ? n : HAND, n ? e.can : hand[0], d, share, !a, !!a && a.friend);
    };
    const kinds = n ? whom(s) : FOES;
    for (let p = 0; p < b.places.length; p++) {
      const a = b.places[p];
      if (!a || !kinds.includes(a.friend ? 'friend' : 'enemy')) continue;
      const { S, d } = a, open = n === 0 || n > 4 || a.friend || S.open[n - 1];
      add(p, can && open && !(S.gone && (n ? s.aim === 'target' : !S.barred)) && !(n && s.aim === 'target' && d > s.range), d, n < HAND && !a.friend ? S.takes[n] / (S.hp + 1) : 0);      // an attack leads in to somebody who can only be touched from there
    }
    if (kinds.includes('self')) add(-1, can && (n > 4 || near.S.open[n - 1]), near.d, n < HAND ? near.S.takes[n] / (near.S.hp + 1) : 0);
  };
  offer(0, null, M.rows[0], true);
  for (let i = 0; i < 4; i++) offer(i + 1, form(me, i), M.rows[i + 1], free(me, i));
  for (let n = 0; n < me.items.length; n++) {
    const it = me.items[n], row = b.items[n];
    if (row < 0) continue;
    button(hand, HAND, usable(me, it), it.cd, span(it), 1, it.rest || 0, 0, it.hold || 0, false, false);
    offer(HAND + n, it, row, usable(me, it));
  }
  none((EYES.list - b.size) * PRESS);
  return o;
}

// ---- what it can do ----
// Is there nothing it could change for the next moment, because it's stunned or in the middle of something?
const busy = me => {
  const { cast: c, dash: d, fx, brain: b } = me, held = t => t > TICK;
  if (!(['stun', 'air', 'pin', 'fear', 'charm', 'taunt'].some(k => fx[k] && held(fx[k].t)) || (c && !c.s.walk && !c.s.open && held(c.t)) || (d && !d.open && held(d.t)))) return false;
  for (let n = 0; n < b.size; n++) if (b.list[n].n && b.list[n].can) return false;
  return true;
};

// Aims 0-20 cover everywhere the target could get to before the skill lands, or are the places that the skill itself says are good. The rest are plain directions, for blinks and dashes.
const needsAim = ({ n, s }) => n > 0 && n < HAND && s.aim !== 'self' && s.aim !== 'target';
const aimAllowed = (s, n) => n < SPOTS || !!s.free;
function aimPoint(me, s, n, { S: { f }, spot: P, u }) {
  if (n >= SPOTS) { const a = me.brain.u + (n - SPOTS) * TAU / 16, far = s.range || 500; return { x: me.x + Math.cos(a) * far, y: me.y + Math.sin(a) * far }; }
  if (s.aims) { const all = s.aims(me, Object.assign(Object.create(f), P)); return all[n % all.length]; }
  if (s.stab) { const a = u + Math.PI + (n % 7 - 3) * TAU / 8, out = s.stab * (.4 + .25 * Math.floor(n / 7)); return { x: P.x + Math.cos(a) * out, y: P.y + Math.sin(a) * out }; }
  const reach = Math.max(100, 340 * (s.cast + (s.delay || 0) + flightTime(s, dist(me, P))));
  const side = (n % 7 - 3) / 3 * reach, out = (Math.floor(n / 7) - 1) * .6 * reach, p = { x: P.x + Math.cos(u) * out - Math.sin(u) * side, y: P.y + Math.sin(u) * out + Math.cos(u) * side };
  return s.put && !s.moves ? s.put(me, p) : p;             // where I go myself, that's only for a tap: it's where I'm walking then
}

// k: a way to walk, or WALKS + a place in b.list
function act(g, me, k, aim) {
  const b = me.brain, e = b.list[k - WALKS], a = e && b.places[e.place] || b.near;
  let to = null, p = a.spot;
  if (e && !a.friend) dealWith(me, a.S.f, a.S.t);          // from now on
  if (k < WALKS - 1) {
    to = b.u + k * TAU / 16;
    me.order = { type: 'move', ...inArena(me.x + Math.cos(to) * 400, me.y + Math.sin(to) * 400, me.r) };
  } else if (!e || !e.n) { const type = e ? 'attack' : 'hold'; if (me.order.type !== type) me.order = { type }; }      // going on isn't a new order: that would make Ambessa dash
  else if (e.n >= HAND) useItem(g, me, e.n - HAND, p.x, p.y);
  else {
    if (needsAim(e)) { p = aimPoint(me, e.s, aim, a); to = angle(me, p); }
    tryCast(g, me, e.n - 1, p.x, p.y, null, p.way);
  }
  b.did = [[!e ? k === WALKS - 1 ? 0 : -1 : 1 + Math.min(e.n, HAND), to], b.did[0], b.did[1]];
}

/* ---- the network ----
   Everything in a fight is one of a kind: a fighter, a button, a rune, an item, a place. One part looks at all of a kind, so it can handle new ones and any number of them.
     button   its row in the table + the numbers that change -> KEY numbers. Someone's buttons are added up
     gear     for every rune and item that's doing something, rows by what it's up to, added up -> HELD
     land     every place in the arena that means something to somebody: its row + the numbers about it, added up -> LAND
     set-up   the sheet + the champion's row + the rows of all runes and items -> SETUP. That turns every number of the next two up or down, so it can play each set-up in its own way
     side     somebody else: what I see of them, their champion's own numbers, their buttons and gear
     wide     me, the same way, the places and the others. Of several further enemies, or friends, the largest number each
     deep     one more layer. From there: how good is each way to walk, what am I looking for in a button, where to aim
   A button's score is how well its numbers fit what I'm looking for. Each champion also has a small part of its own, which adds to all scores. */
const KEY = 48, HELD = 32, LAND = 32, SETUP = 128, SIDE = 96, WIDE = 512, DEEP = 384, HEADS = 2 * KEY + WALKS + 3, SMALL = 32, SAYS = WALKS + HAND + 1 + 4 * AIMS + 1;       // + 3 and + 1: up to a multiple of 4
// [name, numbers in, numbers out, does it add a bias]
function partsOf({ gear, buttons, lands, common, traits, marks, team }) {
  const about = ABOUT + common.reduce((n, [, t, v]) => n + !!t + !!v, 0);
  return [['gear', gear.length, SETUP], ['held', gear.length * STATES, HELD, 1], ['button', buttons.length, KEY], ['who', TRAINED.length, SETUP], ['press', PRESS, KEY, 1], ['land', lands.length, LAND], ['site', SITE, LAND, 1], ['sheet', SHEET, SETUP, 1], ['mood', SETUP, 2 * WIDE, 1], ['tone', SETUP, 2 * SIDE, 1],
    ['side', about + THEIRS + KEY + HELD, SIDE, 1], ['wide', about + MINE + KEY + HELD + LAND + (team > 1 ? 3 : 1) * SIDE, WIDE, 1], ['deep', WIDE, DEEP, 1], ['heads', DEEP, HEADS, 1], ['at', SIDE, 2 * KEY, 1], ['aim', KEY, AIMS + 3, 1],
    ...TRAINED.flatMap(k => [['mine ' + k, traits, WIDE], ['his ' + k, traits + marks, SIDE], ['on ' + k, marks, SIDE], ['small ' + k, DEEP, SMALL, 1], ['says ' + k, SMALL, SAYS, 1]])];
}

// The two sums that take all the time, four numbers at once if the browser has WebAssembly for that (Safari since 16.4), in 319 bytes made by hand. Otherwise the same in plain JavaScript.
//   add(rows, vals, m, y, bytes): y += vals[j] * (the weights at address rows[j]), for m inputs, a multiple of 4     relu(y, bytes): nothing stays below 0
const SUMS = 'AGFzbQEAAAABDgJgBX9/f39/AGACf38AAggBAWUBbQIAAQMDAgABBw4CA2FkZAAABHJlbHUAAQqFAgLIAQIFfwR7A0AgACgCACEGIAH9CQIAIQogACgCBCEHIAH9CQIEIQsgACgCCCEIIAH9CQIIIQwgACgCDCEJIAH9CQIMIQ1BACEFA0AgAyAFaiADIAVq/QAEACAGIAVq/QAEACAK/eYB/eQBIAcgBWr9AAQAIAv95gH95AEgCCAFav0ABAAgDP3mAf3kASAJIAVq/QAEACAN/eYB/eQB/QsEACAFQRBqIgUgBEkNAAsgAEEQaiEAIAFBEGohASACQQRrIgJBAEoNAAsLOQADQCAAIAD9AAQA/QwAAAAAAAAAAAAAAAAAAAAA/ekB/QsEACAAQRBqIQAgAUEQayIBQQBKDQALCw==';
function machine(floats) {
  try {
    const mem = new WebAssembly.Memory({ initial: Math.ceil(floats / 16384) }), { add, relu } = new WebAssembly.Instance(new WebAssembly.Module(Uint8Array.from(atob(SUMS), c => c.charCodeAt(0))), { e: { m: mem } }).exports;
    return { F: new Float32Array(mem.buffer), I: new Int32Array(mem.buffer), add, relu };
  } catch {
    const F = new Float32Array(floats), I = new Int32Array(F.buffer);
    return { F, I,
      add(rows, vals, m, y, bytes) {
        for (let j = 0, n = bytes / 4, to = y / 4; j < m; j += 4) {
          const a = I[rows / 4 + j] / 4, b = I[rows / 4 + j + 1] / 4, c = I[rows / 4 + j + 2] / 4, d = I[rows / 4 + j + 3] / 4, p = F[vals / 4 + j], q = F[vals / 4 + j + 1], r = F[vals / 4 + j + 2], s = F[vals / 4 + j + 3];
          for (let i = 0; i < n; i++) F[to + i] += p * F[a + i] + q * F[b + i] + r * F[c + i] + s * F[d + i];
        }
      },
      relu(y, bytes) { for (let i = y / 4; i < (y + bytes) / 4; i++) if (F[i] < 0) F[i] = 0; } };
  }
}

// Room for a network: where everything is, counted in numbers of 4 bytes. Weights are kept by input, so that inputs that are 0, about half of them, can be left out.
let NET = null;
function makeNet(eyes) {
  const at = {}, parts = {}, places = 2 * eyes.team - 1;
  let end = 0;
  const room = (k, n) => { at[k] = end; end += Math.ceil(n / 4) * 4; };
  // zero: a row of them     rows, vals: the inputs of the next sum     x: what observe() writes     the rest goes from layer to layer, keys: one for each button of mine
  for (const [k, n] of Object.entries({ zero: 2 * WIDE, rows: 1024, vals: 1024, x: 2048 * eyes.team, key: KEY, sum: KEY, held: HELD, land: LAND, set: SETUP, turn: 2 * WIDE, side: 3 * SIDE, sides: places * SIDE, wide: WIDE, deep: DEEP, heads: HEADS, small: SMALL, says: SAYS, wish: places * 2 * KEY, keys: eyes.list * KEY, y: WALKS + eyes.list + AIMS + 3 })) room(k, n);
  const first = end;
  for (const [name, ins, outs, bias] of partsOf(eyes)) { parts[name] = { ins, outs, bias, w: end, b: end + ins * outs }; end += (ins + !!bias) * outs; }
  return { ...machine(end), at, parts, weights: [first, end] };
}
// Weights are stored as whole numbers from -127 to 127, after a scale for each row and the biases. A row with the scale 0 is empty and has none: a champion with fewer numbers of his own than the others doesn't use all of his.
function loadNet({ eyes, data }) {
  EYES = eyes;
  NET = makeNet(eyes);
  const raw = Uint8Array.from(atob(data), c => c.charCodeAt(0)), { F } = NET;
  let at = 0;
  const floats = n => new Float32Array(raw.slice(at, at += n * 4).buffer);
  for (const { ins, outs, bias, w, b } of Object.values(NET.parts)) {
    const scale = floats(ins);
    if (bias) F.set(floats(outs), b);
    for (let n = 0; n < ins; n++) if (scale[n]) for (let i = 0; i < outs; i++) F[w + n * outs + i] = (raw[at++] << 24 >> 24) * scale[n];
  }
}

// Runs what observe() has written at NET.at.x through the network. Returns where the scores are: WALKS ways to walk, then b.list
function scores(me) {
  const { F, I, add, relu, at, parts } = NET, b = me.brain, { traits, marks, team } = EYES, common = b.self.F.length, about = common + MINE, gear = LIVE * STATES;
  let k = 0;
  const take = (row, v) => { if (v) { I[at.rows + k] = row * 4; F[at.vals + k++] = v; } };
  const from = (M, x, n, first = 0) => { for (let i = 0; i < n; i++) take(M.w + (first + i) * M.outs, F[x + i]); };                    // n numbers from x on, through the rows of M starting with `first`
  const sum = (y, { b, outs }) => { F.copyWithin(y, b, b + outs); while (k % 4) { I[at.rows + k] = at.zero * 4; F[at.vals + k++] = 0; } if (k) add(at.rows * 4, at.vals * 4, k, y * 4, outs * 4); k = 0; };
  const key = (x, row, y) => { take(parts.button.w + row * KEY, 1); from(parts.press, x, PRESS); sum(y, parts.press); relu(y * 4, KEY * 4); for (let i = 0; i < KEY; i++) F[at.sum + i] += F[y + i]; };
  const held = (live, x) => { live.forEach(({ id }, n) => from(parts.held, x + n * STATES, STATES, id * STATES)); sum(at.held, parts.held); };
  const turned = (y, n, o, sheet, M) => {                  // by their set-up, which only has to be worked out when their stats have changed
    if (!o.turns) {
      take(parts.who.w + TRAINED.indexOf(o.f.key) * SETUP, 1); for (const id of o.ids) take(parts.gear.w + id * SETUP, 1); from(parts.sheet, sheet, SHEET); sum(at.set, parts.sheet); relu(at.set * 4, SETUP * 4);
      from(M, at.set, SETUP); sum(at.turn, M); o.turns = F.slice(at.turn, at.turn + 2 * n);
    }
    const { turns } = o;
    for (let i = 0; i < n; i++) F[y + i] = F[y + i] * (1 + turns[n + i]) + turns[i];
    relu(y * 4, n * 4);
  };

  // the others, one after the other
  const mine = at.x, first = mine + about + traits + gear + SHEET, each = common + THEIRS + traits + 2 * marks + gear + SHEET + HAND * PRESS, sites = first + each * b.places.length, list = sites + EYES.sites * SITE;
  b.places.forEach((a, n) => {
    const y = at.sides + n * SIDE, wish = at.wish + n * 2 * KEY, x = first + n * each, own = x + common + THEIRS, worn = own + traits + 2 * marks;
    if (!a) { F.fill(0, y, y + SIDE); return; }
    F.fill(0, at.sum, at.sum + KEY);
    for (let i = 0; i < HAND; i++) key(worn + gear + SHEET + i * PRESS, a.S.rows[i], at.key);
    held(a.live, worn);
    from(parts.side, x, common + THEIRS); from(parts.side, at.sum, KEY, common + THEIRS); from(parts.side, at.held, HELD, common + THEIRS + KEY);
    from(parts['his ' + a.f.key], own, traits + marks); from(parts['on ' + me.key], own + traits + marks, marks);
    sum(y, parts.side); turned(y, SIDE, a, worn + gear, parts.tone);
    from(parts.at, y, SIDE); sum(wish, parts.at);
  });
  F.copyWithin(at.side, at.sides, at.sides + SIDE);        // the one I'm dealing with, then the largest numbers of further enemies, and of friends
  F.fill(0, at.side + SIDE, at.side + 3 * SIDE);
  for (let n = 1; n < b.places.length; n++) for (let i = 0, y = at.side + (n < team ? 1 : 2) * SIDE, x = at.sides + n * SIDE; i < SIDE; i++) if (F[x + i] > F[y + i]) F[y + i] = F[x + i];

  // me
  F.fill(0, at.sum, at.sum + KEY);
  for (let n = 0; n < b.size; n++) key(list + n * PRESS, b.list[n].row, at.keys + n * KEY);
  held(b.live, mine + about + traits);
  F.fill(0, at.land, at.land + LAND);
  b.sites.forEach((row, n) => { take(parts.land.w + row * LAND, 1); from(parts.site, sites + n * SITE, SITE); sum(at.key, parts.site); relu(at.key * 4, LAND * 4); for (let i = 0; i < LAND; i++) F[at.land + i] += F[at.key + i]; });
  from(parts.wide, mine, about); from(parts.wide, at.sum, KEY, about); from(parts.wide, at.held, HELD, about + KEY); from(parts.wide, at.land, LAND, about + KEY + HELD); from(parts.wide, at.side, (team > 1 ? 3 : 1) * SIDE, about + KEY + HELD + LAND);
  from(parts['mine ' + me.key], mine + about, traits);
  sum(at.wide, parts.wide); turned(at.wide, WIDE, b, mine + about + traits + gear, parts.mood);
  from(parts.deep, at.wide, WIDE); sum(at.deep, parts.deep); relu(at.deep * 4, DEEP * 4);
  from(parts.heads, at.deep, DEEP); sum(at.heads, parts.heads);
  from(parts['small ' + me.key], at.deep, DEEP); sum(at.small, parts['small ' + me.key]); relu(at.small * 4, SMALL * 4);
  from(parts['says ' + me.key], at.small, SMALL); sum(at.says, parts['says ' + me.key]);
  for (let i = 0; i < WALKS; i++) F[at.y + i] = F[at.heads + 2 * KEY + i] + F[at.says + i];
  for (let n = 0; n < b.size; n++) {
    const e = b.list[n], key = at.keys + n * KEY, wish = e.place < 0 ? at.zero : at.wish + e.place * 2 * KEY;
    let fits = F[at.says + WALKS + Math.min(e.n, HAND)];
    for (let i = 0; i < KEY; i++) fits += (F[at.heads + i] + F[wish + i]) * F[key + i];
    F[at.y + WALKS + n] = fits;
  }
  return at.y;
}
// Then where to aim the button it has chosen, number n of b.list
function aims(me, n) {
  const { F, I, add, relu, at, parts: { aim } } = NET, e = me.brain.list[n], key = at.keys + n * KEY, wish = e.place < 0 ? at.zero : at.wish + (e.place * 2 + 1) * KEY, y = at.y + WALKS + EYES.list, own = at.says + WALKS + HAND + 1 + (e.n - 1) * AIMS;
  for (let i = 0; i < KEY; i++) { I[at.rows + i] = (aim.w + i * aim.outs) * 4; F[at.vals + i] = F[at.heads + KEY + i] + F[wish + i] + F[key + i]; }
  relu(at.vals * 4, KEY * 4);
  F.copyWithin(y, aim.b, aim.b + aim.outs); add(at.rows * 4, at.vals * 4, KEY, y * 4, aim.outs * 4);
  for (let i = 0; i < AIMS; i++) F[y + i] += F[own + i];
  return y;
}

// Pick from scores by chance, each as often as the network likes it. Its favourites come most, but nobody can be sure of them. With less HEAT they come even more often: a bit stronger, but easy to read.
const HEAT = 1;
function choose(from, n, allowed) {
  let best = 0, top = -Infinity;
  for (let i = 0; i < n; i++) if (allowed(i)) {
    const v = NET.F[from + i] - HEAT * Math.log(-Math.log(Math.random() || 1e-9));
    if (v > top) { top = v; best = i; }
  }
  return best;
}

function decide(g, me) {
  const b = me.brain;
  if (g.t < b.next) return;
  b.next = Math.max(b.next + TICK, g.t);
  observe(g, me, NET.F, NET.at.x);
  if (busy(me)) return;
  const k = choose(scores(me), WALKS + b.size, i => i < WALKS || b.list[i - WALKS].can), n = k - WALKS;
  act(g, me, k, n >= 0 && needsAim(b.list[n]) ? choose(aims(me, n), AIMS, i => aimAllowed(b.list[n].s, i)) : 0);
}
