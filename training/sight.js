/* ---- seeing, for whoever plays many fights side by side ----
   The same numbers as observe() in bots.js, to the last bit, several times faster. A block like that one: world.js puts it behind the game if it's asked for `faster`. Whoever changes
   observe() has to change this as well, and check.js says whether the two still agree.
     glance(g)               once for every decision: what anybody can see of everybody right now, for all who look
     witness(g, me, X, o)    then this instead of observe(), for each fighter
   Everyone has a row of numbers of their own, and only what may have changed is written into it. Nothing is made anew for a decision, so there's nothing to clean up. */

// The effects in a list as numbers, like feel(). The code is written for that list, so that every effect is read from its own place
const feeler = list => {
  let n = 0;
  const lines = list.map(([name, usual, most]) => `e = fx.${name}; ${usual ? `X[o + ${n++}] = e === undefined ? 0 : .2 + .8 * Math.min(1, e.t / ${usual}); ` : ''}${most ? `v = ${usual ? '(e === undefined ? 0 : e.v)' : `(f.${name} || 0)`} / ${most}; X[o + ${n++}] = v > 2 ? 2 : v < -2 ? -2 : v; ` : ''}`);
  return new Function('f', 'X', 'o', `const { fx } = f; let e, v;\n${lines.join('\n')}`);
};
const feelAll = feeler(EYES.common), feelers = Object.fromEntries(Object.entries(EYES.own).map(([k, o]) => [k, { body: feeler(o.body), marks: feeler(o.marks) }]));
const wideOf = list => list.reduce((n, [, t, v]) => n + !!t + !!v, 0), COMMON = ABOUT + wideOf(EYES.common), STATE = LIVE * STATES;
// Where things are in a row
const MY = { own: COMMON + MINE, gear: COMMON + MINE + EYES.traits, sheet: COMMON + MINE + EYES.traits + STATE, all: COMMON + MINE + EYES.traits + STATE + SHEET };
const HIS = { own: COMMON + THEIRS, scars: COMMON + THEIRS + EYES.traits, marks: COMMON + THEIRS + EYES.traits + EYES.marks, gear: COMMON + THEIRS + EYES.traits + 2 * EYES.marks, sheet: COMMON + THEIRS + EYES.traits + 2 * EYES.marks + STATE, hand: COMMON + THEIRS + EYES.traits + 2 * EYES.marks + STATE + SHEET, all: COMMON + THEIRS + EYES.traits + 2 * EYES.marks + STATE + SHEET + HAND * PRESS };
const SITES = MY.all + (2 * EYES.team - 1) * HIS.all, HANDS = SITES + EYES.sites * SITE, ROW = HANDS + EYES.list * PRESS;

// known() for everybody, with its tables made only once
const gearNo = new Map(EYES.gear.map((k, n) => [GEAR[k], n])), buttonNo = new Map(EYES.buttons.map((k, n) => [k, n]));
const rowsOf = Object.fromEntries(ORDER.map(key => [key, Array.from({ length: HAND }, (_, n) => new Map(EYES.buttons.flatMap((k, i) => k.startsWith(`${key} ${n} `) ? [[k.slice(key.length + 3), i]] : [])))]));
const lotsOf = Object.fromEntries(Object.entries(EYES.own).map(([key, { spots }]) => [key, spots.map(([, , , , name], n) => ({ i: n * SPOT, row: name ? EYES.lands.indexOf(name) : -1 })).filter(o => o.row >= 0)]));      // which of their places have a size
function knownFast(f) {
  const all = [], rest = [];
  for (const it of f.gear) { const id = gearNo.get(Object.getPrototypeOf(it)); if (id !== undefined) all.push({ it, id }); }
  all.sort((p, q) => p.id - q.id);
  const live = all.filter(({ it }) => it.use || HOOKS.some(h => it[h])).slice(0, LIVE);
  for (const o of all) if (!live.includes(o)) rest.push(o);
  return { live, ids: [...live, ...rest].map(o => o.id), items: f.items.map(it => it && it.use ? buttonNo.get(EYES.gear[gearNo.get(Object.getPrototypeOf(it))]) ?? -1 : -1) };
}

// Everything about somebody that anyone watching could see at one moment. press: their buttons as in a row, without what depends on who's asking
class Moment {
  constructor() {
    this.t = 0; this.f = null; this.c = null; this.x = 0; this.y = 0; this.vx = 0; this.vy = 0; this.pace = 0; this.gone = false; this.barred = false; this.lost = 0; this.hp = 0; this.reach = 0;
    this.cast = false; this.ca = 0; this.cx = 0; this.cy = 0; this.dash = false; this.dx = 0; this.dy = 0; this.dt = 0;
    this.F = new Float32Array(COMMON); this.body = new Float32Array(EYES.traits); this.gear = new Float32Array(STATE); this.press = new Float32Array(HAND * PRESS); this.far = new Float64Array(HAND); this.rows = [0, 0, 0, 0, 0];
    this.spots = new Float64Array(SPOT * Math.max(1, ...Object.values(EYES.own).map(o => o.spots.length))); this.sides = new Float64Array(14); this.veiled = null; this.hidden = false;
  }
}
// What a sheet says about its owner and doesn't change
function digest(c) { const X = new Float32Array(SHEET); figures(c, X); return c.seen = { X, rank: c.$.map(s => s.rank / 5), cd: c.$.map(s => Math.min(s.cd, 40) / 20) }; }
// What a skill is like: whom it's for, and whether it can be aimed: 1, or 3 if it has to be, 7 if that can be anywhere
function judge(t) { const { s } = t; t.whom = whom(s); t.how = s.aim === 'self' || s.aim === 'target' ? 1 : s.free ? 7 : 3; }
class Sight {
  constructor(f) {
    const { live, ids, items } = knownFast(f);
    this.live = live.map(o => { o.it.$.id = o.id; return o.it.$; }); this.ids = ids; this.items = items; this.key = f.key; this.names = rowsOf[f.key]; this.own = EYES.own[f.key]; this.lots = lotsOf[f.key]; this.body = feelers[f.key].body; this.seen = [new Moment(), new Moment(), new Moment(), new Moment()]; this.now = null;
    this.c = null; this.s = [null, null, null, null]; this.row = [0, 0, 0, 0, 0];      // the traits of their skills as they are now, and which rows of the table their buttons are
    this.bites = new Float64Array(HAND); this.at = -1; this.on = null;                 // what their buttons would take off whom, and when that was worked out
  }
}

const states = (live, G) => {                              // what gear is up to
  for (let n = 0, o = 0; n < live.length; n++, o += STATES) {
    const s = live[n], { cd, on, stacks, fixed, it } = s;
    G[o] = cd ? Math.min(1, .1 + cd / ((fixed ? s.rest : it.rest) || cd)) : 0; G[o + 1] = on ? Math.min(1, .1 + on / ((fixed ? s.keep || s.time : it.keep || it.time) || on)) : 0;
    const most = stacks ? fixed ? s.most : it.most : 0;
    G[o + 2] = most ? Math.min(1, stacks / most) : 0; G[o + 3] = s.up ? 1 : 0;
  }
};
// look(), but for everybody at once. cast: the one that can be seen     hides: there's something that only they themselves know: another cast, or where they are     foe: for the enemy, who isn't told what's veiled either
function show(g, f, A, S, cast, hides, foe) {
  const out = hides && !canSee(f), at = out ? f.at : f, { c, fx } = f, d = out ? null : f.dash, w = out ? null : f.windup, { F, press: P, far } = S, K = c.seen || digest(c), quick = attackSpeed(f), pace = speedOf(f);
  S.t = g.t; S.f = f; S.c = c; S.x = at.x; S.y = at.y; S.vx = at.vx; S.vy = at.vy; S.pace = pace; S.gone = out || !canTarget(f); S.barred = !out && fx.ghost !== undefined && barred(f, f.foe.real || f.foe); S.lost = out ? f.unseen : 0; S.hp = lower(f) ? f.hp : (fx.doom === undefined ? f.hp : Math.max(0, f.hp - fx.doom.v * f.max)) + (c.rises ? c.rises(f) : 0); S.reach = far[0] = reach(f);
  S.cast = !!cast; if (cast) { S.ca = cast.a; S.cx = cast.x; S.cy = cast.y; }
  S.dash = !!d; if (d) { S.dx = d.vx; S.dy = d.vy; S.dt = d.t; }
  F[0] = f.hp / f.max; F[1] = f.hp / 1500; F[2] = c.mp ? f.mp / c.mp : 1; F[3] = f.mp / 500; F[4] = pace / 430; F[5] = quick / 2;
  let all = 0, physical = 0, magic = 0;
  for (let n = 0; n < f.shields.length; n++) { const s = f.shields[n], v = s.v / f.max; if (s.only === 'physical') physical += v; else if (s.only === 'magic') magic += v; else all += v; }
  F[6] = all; F[7] = physical; F[8] = magic; F[9] = Math.min(f.atkCd, 2) * .7; F[10] = w ? 1 : 0; F[11] = w ? w.t * 2.8 : 0;
  F[12] = cast ? 1 : 0; F[13] = cast ? cast.t : 0; F[14] = d ? 1 : 0; F[15] = d ? Math.min(d.t, 2) : 0; F[16] = d && d.hangs ? 1 : 0;
  feelAll(f, F, ABOUT);
  // the attack, then Q W E R
  P[0] = f.atkCd <= 0 && !cast && !fx.unarmed && !helpless(f) ? 1 : 0; P[1] = Math.min(f.atkCd, 14) / 14; P[2] = Math.min(f.atkCd, 1.5) / 1.5; P[7] = S.reach / 1000; P[8] = 1; P[9] = Math.min(1 / quick, 40) / 20; P[11] = c.windup / quick; P[13] = w ? 1 : 0;
  if (c !== A.c) A.row[0] = A.names[0].get(c.ranged ? 'ranged' : 'melee') ?? 0;
  S.rows[0] = A.row[0];
  for (let i = 0, o = PRESS; i < 4; i++, o += PRESS) {
    const usual = c.$[i], s = formed(f, i), of = s.of ?? i, cd = hides && f.cast && f.cast.i === of ? 0 : f.cd[of];
    if (s !== A.s[i]) { A.s[i] = s; if (s.whom === null) judge(s); A.row[i + 1] = A.names[i + 1].get(s.name) ?? A.names[i + 1].get(usual.name) ?? 0; }
    const long = far[i + 1] = span(s.s); S.rows[i + 1] = A.row[i + 1];
    P[o] = freed(f, i, s, cd, cast) ? 1 : 0; P[o + 1] = Math.min(cd, 14) / 14; P[o + 2] = Math.min(cd, 1.5) / 1.5; P[o + 7] = Math.min(long, 3000) / 1000; P[o + 8] = K.rank[of]; P[o + 9] = K.cd[of]; P[o + 10] = Math.min((s.cost || 0) / (f.mp + 1), 1.5); P[o + 11] = s.cast; P[o + 12] = s !== usual ? 1 : 0; P[o + 13] = cast && cast.i === of ? 1 : 0;
  }
  A.c = c;
  const { spots, sides } = A.own;
  A.body(f, S.body, 0);
  for (let n = 0, o = 0; n < spots.length; n++, o += SPOT) {
    const list = g[spots[n][0]] || f[spots[n][0]], kind = spots[n][1]; let at = null;
    for (let i = 0; i < list.length && !at; i++) { const p = list[i]; if ((p.owner === f || !p.owner) && !(foe && p.veiled) && (kind === null || (p.look ?? p.slot) === kind)) at = p; }
    S.spots[o] = at ? 1 : 0;
    if (at) { S.spots[o + 1] = at.x; S.spots[o + 2] = at.y; S.spots[o + 3] = at.t ?? at.life; S.spots[o + 4] = at.a || 0; S.spots[o + 5] = at.solid ? -at.solid : at.r || 0; }
  }
  if (sides) {
    const { legs } = f, all = legs || f.vitals, [v] = f.vitals;
    for (let n = 0; n < sides; n++) { const o = all[n]; S.sides[n * 2] = o ? o.a : 0; S.sides[n * 2 + 1] = !o ? 0 : !(o.wait > 0) ? 1 : legs ? .5 * Math.max(0, 1 - o.wait / 10) : .5; }
    if (!legs) { S.sides[8] = v ? Math.max(0, v.wait) : 0; S.sides[9] = v ? f.trial || c.passive.stay + v.wait : 0; }
  }
  states(A.live, S.gear);
}
function glance(g) {
  g.beat = g.beat === undefined ? 0 : g.beat + 1;
  for (const f of g.fighters) {
    const A = f.sight || (f.sight = new Sight(f)), S = A.now = A.seen[g.beat & 3], c = f.cast;
    show(g, f, A, S, c, false, false);
    const hides = !canSee(f) || (!!c && !telegraphed(c.s)); S.hidden = hides;
    for (let n = 0; n < g.things.length && !S.hidden; n++) S.hidden = g.things[n].owner === f && !!g.things[n].veiled;
    if (!S.hidden) continue;
    const V = S.veiled || (S.veiled = new Moment()), d = guise(f);
    if (d === f) { show(g, f, A, V, hides ? null : c, hides, true); continue; }      // an enemy's quick cast can't be seen before it's fired, and one who hides not at all. A veiled trap neither
    if (d.sight === A) d.sight = new Sight(d);             // whoever has left a double behind: that's all they get to see
    show(g, d, d.sight, V, d.cast && telegraphed(d.cast.s) ? d.cast : null, !!d.cast && !telegraphed(d.cast.s), true);
  }
}

// bite() for all buttons of f's at once. The other one needs the same numbers, so they're kept for that moment
const MAGIC = { type: 'magic' };
function bites(g, f, foe) {
  const A = f.sight, { bites: B } = A, { c } = f;
  if (A.at === g.beat && A.on === foe) return B;
  const plain = through(foe, f, PLAIN), spell = through(foe, f, MAGIC);
  B[0] = f.fx.blind ? 0 : c.ad * (1 + c.crit * (c.crits - 1)) * plain;
  for (let i = 0; i < 4; i++) {
    const s = A.s[i];
    B[i + 1] = c.$[s.of ?? i].rank ? (s.power ? s.power.call(s.s, f, foe) : s.dmg || 0) * (s.type === 'magic' ? spell : s.type === 'true' ? 1 : s.crit > 1 ? through(foe, f, s) : plain) : 0;
  }
  const least = floor(foe), most = screened(foe, f) ? 0 : least ? Math.max(0, foe.hp - least) : Infinity; if (most < Infinity) for (let n = 0; n < HAND; n++) B[n] = Math.min(B[n], most);
  A.at = g.beat; A.on = foe;
  return B;
}

// What else I see of somebody at one moment: what we could do to each other, and what of theirs is about to hit me
class Meeting { constructor() { this.marks = new Float32Array(EYES.marks); this.open = [true, true, true, true]; this.takes = new Float64Array(HAND); this.risks = new Float64Array(HAND); this.shots = []; this.blasts = []; this.zone = undefined; } }
const DANGER = { open: [], takes: [], risks: [], shots: null, blasts: null, zone: undefined };
function meets(g, me, f, W) {
  const A = me.sight, seen = canSee(f), c = seen ? f.cast : null, d = seen ? f.dash : null, P = f.at, who = seen ? f : Object.assign(Object.create(f), P), { shots, things, zones } = g;      // see watch()
  for (let i = 0; i < 4; i++) { const { needs } = A.s[i]; W.open[i] = !needs || !!needs(who); }
  if (seen) { const mine = bites(g, me, f), his = bites(g, f, me); for (let n = 0; n < HAND; n++) { W.takes[n] = mine[n]; W.risks[n] = his[n]; } }
  else for (let n = 0; n < HAND; n++) { W.takes[n] = bite(me, n, who); W.risks[n] = bite(who, n, me); }
  W.zone = undefined; for (let n = 0; n < zones.length; n++) if (shuts(zones[n], me)) { W.zone = zones[n]; break; }
  if (W.shots.length) W.shots.length = 0; if (W.blasts.length) W.blasts.length = 0;
  let any = !!f.twin || !!(d && d.hit) || !!(c && telegraphed(c.s));
  for (let n = 0; n < shots.length && !any; n++) any = shots[n].owner === f && !shots[n].gear;
  for (let n = 0; n < things.length && !any; n++) any = things[n].owner === f && !!things[n].go;
  for (let n = 0; n < f.fx.$on.length && !any; n++) any = !!f.fx.$on[n].r;
  if (any) { DANGER.shots = W.shots; DANGER.blasts = W.blasts; watch(g, me, f, DANGER); }      // that happens rarely enough for the long way
}

function join(g, me, b) {                                  // the first look of a fight
  const { live, ids, items } = me.sight;
  Object.assign(b, { f: me, live: b.told ? b.live : live, ids: b.told ? b.ids : ids, items, turns: null, from: null, sheet: new Float32Array(SHEET), row: new Float32Array(ROW), sited: 0, filled: 0,
    others: g.fighters.filter(f => f !== me).map(f => ({ f, live: f.sight.live, ids: f.sight.ids, turns: null, from: null, friend: f.side === me.side, seen: [new Meeting(), new Meeting(), new Meeting(), new Meeting()], scars: new Float32Array(EYES.marks), S: null, W: null, spot: { x: 0, y: 0, r: f.r, rocks: f.rocks }, d: 0, u: 0 })) });
  b.self = me.sight.now; b.gone = Array(2 * EYES.team - 1).fill(true); b.states = b.told ? new Float32Array(STATE) : null;
}

const passing = [0, 1].map(() => ({ off: Infinity, side: 0, when: 0, size: 0, ahead: 0, aside: 0 }));
// What only that champion has, from o on. at: the direction from which the other one of us looks at them, or null: from P to me
function special(X, o, mine, S, me, P, on, at, u, cu, su) {
  const end = o + EYES.traits;
  for (let i = 0; i < mine.size; i++) X[o++] = S.body[i];
  for (let n = 0, i = 0; n < mine.spots.length; n++, i += SPOT) {
    const [, , usual, points] = mine.spots[n], spots = S.spots, px = spots[i + 1], py = spots[i + 2], a = spots[i + 4];
    if (!spots[i]) { for (let k = points ? 6 : 4; k--;) X[o++] = 0; continue; }
    X[o++] = .2 + .8 * Math.min(1, spots[i + 3] / usual); X[o++] = clip(((px - me.x) * cu + (py - me.y) * su) / 667, 1.5); X[o++] = clip(((py - me.y) * cu - (px - me.x) * su) / 667, 1.5); X[o++] = Math.min(890, Math.hypot(px - P.x, py - P.y)) / 890;
    if (points) { X[o++] = Math.cos(a - u); X[o++] = Math.sin(a - u); }
  }
  if (mine.sides) {                                        // see observe()
    const { sides } = S, all = mine.sides, part = TAU / all; at = at === null ? angle(P, me) : at;
    const lean = at - Math.round(at / part) * part;
    for (let n = 0; n < all; n++) { const way = toWall(on, at - lean + n * part) - on.r; X[o + n] = 0; X[o + all + n] = way / (way + 300); }
    for (let n = 0; n < all; n++) if (sides[n * 2 + 1]) X[o + (((Math.round((sides[n * 2] - at + lean) / part) % all) + all) % all)] = sides[n * 2 + 1];
    o += 2 * all; X[o++] = lean / (part / 2);
    if (all === 4) { X[o++] = sides[8] / 2; X[o++] = sides[9] / 15; }
  }
  while (o < end) X[o++] = 0;
}
// The rest of what a button's numbers say, those that depend on who it's for
function press(X, o, P, i, far, ready, d, share, self, friend) {
  X[o] = ready ? 1 : 0; X[o + 1] = P[i + 1]; X[o + 2] = P[i + 2]; X[o + 3] = d <= far ? 1 : 0; X[o + 4] = clip((d - far) / 445, 1); X[o + 5] = Math.min(share, 1.5); X[o + 6] = share >= 1 ? 1 : 0;
  for (let k = 7; k < 14; k++) X[o + k] = P[i + k];
  X[o + 14] = self ? 1 : 0; X[o + 15] = friend ? 1 : 0;
}
const ITEM = new Float32Array(PRESS), SHOTS = [], BLASTS = [];

function witness(g, me, X, at) {
  const b = me.brain, A = me.sight, M = A.now, { beat } = g, { team, sites: many, list: most } = EYES;
  if (!b.others) join(g, me, b);
  const R = b.row, { others, places } = b;
  b.last = beat;                                           // what I see now, I'll know in 2 or 3 decisions
  b.first = Math.max(b.first, beat - LAG[Math.random() < .5 ? 0 : 1]);
  b.since = helpless(me) ? Math.min(b.since, beat) : Infinity;
  const dazed = b.since < Infinity && b.first < b.since;
  for (let n = 0; n < others.length; n++) {
    const a = others[n], { f, spot } = a, now = a.seen[beat & 3], then = f.sight.seen[b.first & 3], it = a.friend ? f : guise(f);
    feelers[me.key].marks(it, now.marks, 0); feelers[f.key].marks(me, a.scars, 0);
    if (!a.friend) meets(g, me, it, now);
    const S = a.S = then.hidden && !a.friend ? then.veiled : then, ago = g.t - S.t, k = S.dash ? Math.min(ago, S.dt) : ago, walks = !S.dash && walked(S);
    a.W = a.seen[b.first & 3];
    spot.x = clamp(S.x + (S.dash ? S.dx : walks ? S.vx : 0) * k, f.r, W - f.r); spot.y = clamp(S.y + (S.dash ? S.dy : walks ? S.vy : 0) * k, f.r, H - f.r);
    a.d = dist(me, spot); a.u = angle(me, spot);
  }
  if (others.length === 1) { if (others[0].f.hp > 0 && !others[0].friend) b.near = others[0]; places.length = 0; places.push(b.near); for (let n = 2 * team - 2; n--;) places.push(null); } else arrange(b);
  const { near } = b, P = near.spot, u = b.u = near.u, late = g.t - near.S.t, cu = Math.cos(u), su = Math.sin(u);

  // ---- me ----
  let o = COMMON, homing = 0;
  for (let i = 0; i < COMMON; i++) R[i] = M.F[i];
  R[o++] = clip((me.vx * cu + me.vy * su) / 430, 1.5); R[o++] = clip((me.vy * cu - me.vx * su) / 430, 1.5);
  if (M.cast) { const off = M.ca - u, x = M.cx - me.x, y = M.cy - me.y; R[o] = Math.cos(off); R[o + 1] = Math.sin(off); R[o + 2] = clip((x * cu + y * su) / 667, 1.5); R[o + 3] = clip((y * cu - x * su) / 667, 1.5); }
  else R[o] = R[o + 1] = R[o + 2] = R[o + 3] = 0;
  o += 4;
  for (let i = 0; i < 8; i++) R[o++] = Math.min(890, toWall(me, u + i * TAU / 8) - me.r) / 890;
  for (let n = 0; n < 3; n++) {
    const did = b.did[n], kind = did ? did[0] : -1, a = did ? did[1] : null;
    if (a === null) R[o] = R[o + 1] = 0; else { R[o] = Math.cos(a - u); R[o + 1] = Math.sin(a - u); }
    for (let i = 0; i < HAND + 2; i++) R[o + 2 + i] = kind === i ? 1 : 0;
    o += HAND + 4;
  }
  // what's flying at me
  b.zone = undefined; SHOTS.length = 0; BLASTS.length = 0;
  for (let n = 0; n < others.length; n++) { const { friend, f, W: w } = others[n]; if (friend || !(f.hp > 0)) continue; for (const s of w.shots) SHOTS.push(s); for (const s of w.blasts) BLASTS.push(s); b.zone = b.zone || w.zone; }
  const [one, two] = passing; one.off = two.off = Infinity;
  for (let n = 0; n < SHOTS.length; n++) {
    const { x, y, vx, vy, a, r, from, to, homing: follows } = SHOTS[n], speed = Math.hypot(vx, vy), k = g.t - from, dx = me.x - x - vx * k, dy = me.y - y - vy * k, along = (dx * vx + dy * vy) / speed;
    if (follows) homing = Math.max(homing, 1 - clip(Math.hypot(dx, dy) / speed, .9));
    else if (along > -90 && g.t + along / speed < to) {
      const off = Math.abs(dy * vx - dx * vy);
      if (!(off < two.off)) continue;
      if (off < one.off) { two.off = one.off; two.side = one.side; two.when = one.when; two.size = one.size; two.ahead = one.ahead; two.aside = one.aside; }
      const into = off < one.off ? one : two;
      into.off = off; into.side = clip((dy * vx - dx * vy) / speed / 222, 1.5); into.when = along / speed; into.size = r / 150; into.ahead = Math.cos(a - u); into.aside = Math.sin(a - u);
    }
  }
  for (let n = 0; n < 2; n++, o += 6) { const s = passing[n]; if (s.off < Infinity) { R[o] = 1; R[o + 1] = s.side; R[o + 2] = s.when; R[o + 3] = s.size; R[o + 4] = s.ahead; R[o + 5] = s.aside; } else R[o] = R[o + 1] = R[o + 2] = R[o + 3] = R[o + 4] = R[o + 5] = 0; }
  let mine = 0; const { shots } = g; for (let n = 0; n < shots.length && !mine; n++) { const s = shots[n]; if (s.owner === me && !s.homing && !s.gear) mine = 1; }
  R[o++] = homing; R[o++] = mine;
  if (SHOTS.length || BLASTS.length) dangers(g, me, SHOTS, BLASTS, cover(me, b), u, R, o); else for (let i = 0; i < WALKS; i++) R[o + i] = 0;
  o += WALKS;
  R[o++] = Math.min(g.t, 60) / 60; R[o++] = late * 3;
  special(R, o, A.own, M, me, P, P, null, u, cu, su);
  if (b.states) states(b.live, b.states);
  const mineUp = b.states || M.gear;
  for (let i = 0, y = MY.gear; i < STATE; i++) R[y + i] = mineUp[i];
  if (b.from !== M.c) { R.set(M.c.seen.X, MY.sheet); b.sheet = M.c.seen.X; b.from = M.c; b.turns = null; }

  // ---- the others ----
  for (let n = 0, x = MY.all; n < places.length; n++, x += HIS.all) {
    const a = places[n];
    if (!a) { if (b.gone[n] !== true) { R.fill(0, x, x + HIS.all); b.gone[n] = true; } continue; }
    const { S, W: w, d, friend } = a, cu = Math.cos(a.u), su = Math.sin(a.u), fresh = b.gone[n] !== a;
    for (let i = 0; i < COMMON; i++) R[x + i] = S.F[i];
    o = x + COMMON;
    R[o] = 1; R[o + 1] = S.gone ? 1 : 0; R[o + 2] = d / 1333; R[o + 3] = Math.min(d, 445) / 445; R[o + 4] = clip((d - M.reach) / 445, 1); R[o + 5] = clip((d - S.reach) / 445, 1); R[o + 6] = d <= M.reach ? 1 : 0; R[o + 7] = d <= S.reach ? 1 : 0;
    R[o + 8] = clip((S.vx * cu + S.vy * su) / 430, 1.5); R[o + 9] = clip((S.vy * cu - S.vx * su) / 430, 1.5);
    if (S.cast) { const off = S.ca - angle(S, me), x = S.cx - me.x, y = S.cy - me.y; R[o + 10] = Math.cos(off); R[o + 11] = Math.sin(off); R[o + 12] = clip((x * cu + y * su) / 667, 1.5); R[o + 13] = clip((y * cu - x * su) / 667, 1.5); } else R[o + 10] = R[o + 11] = R[o + 12] = R[o + 13] = 0;
    if (S.dash) { R[o + 14] = clip((S.dx * cu + S.dy * su) / 1290, 1.5); R[o + 15] = clip((S.dy * cu - S.dx * su) / 1290, 1.5); } else R[o + 14] = R[o + 15] = 0;
    R[o + 16] = 1 - Math.cos(a.u - u); R[o + 17] = Math.sin(a.u - u); R[o + 18] = friend ? 1 : 0; R[o + 19] = Math.min(S.lost, 5) / 5;
    special(R, x + HIS.own, a.f.sight.own, S, me, P, me, a.u, u, cu, su);
    for (let i = 0; i < EYES.marks; i++) { R[x + HIS.scars + i] = a.scars[i]; R[x + HIS.marks + i] = w.marks[i]; }
    for (let i = 0, y = x + HIS.gear; i < STATE; i++) R[y + i] = S.gear[i];
    if (a.from !== S.c || fresh) { R.set(S.c.seen.X, x + HIS.sheet); if (a.from !== S.c) { a.sheet = S.c.seen.X; a.from = S.c; a.turns = null; } }
    for (let i = 0; i < HAND; i++) press(R, x + HIS.hand + i * PRESS, S.press, i * PRESS, S.far[i], S.press[i * PRESS], d, friend ? 0 : w.risks[i] / (M.hp + 1), false, friend);
    b.gone[n] = a;
  }

  // ---- places in the arena ----
  b.sites.length = 0;
  if (many) {
    lands(R, b, me, true, false, A, M, near, P, cu, su);
    for (const a of places) if (a) lands(R, b, me, false, a.friend, a.f.sight, a.S, near, P, cu, su);
    if (b.sites.length < b.sited) R.fill(0, SITES + b.sites.length * SITE, SITES + b.sited * SITE);
    b.sited = b.sites.length;
  }

  // ---- what I can press, and at whom ----
  b.size = 0;
  offer(R, b, 0, null, FOES, null, 1, M.rows[0], true, dazed, M.press, 0, M.far[0]);
  for (let i = 1; i < HAND; i++) { const t = A.s[i - 1]; offer(R, b, i, t.s, t.whom, t.aim === 'target' ? t.s.range : null, t.how, M.rows[i], M.press[i * PRESS] === 1, dazed, M.press, i * PRESS, M.far[i]); }
  for (let n = 0; n < me.items.length; n++) {
    const it = me.items[n], row = b.items[n];
    if (row < 0) continue;
    const can = usable(me, it), far = span(it), { cd } = it;
    ITEM[1] = Math.min(cd, 14) / 14; ITEM[2] = Math.min(cd, 1.5) / 1.5; ITEM[7] = Math.min(far, 3000) / 1000; ITEM[8] = 1; ITEM[9] = Math.min(it.rest || 0, 40) / 20; ITEM[11] = it.hold || 0;
    offer(R, b, HAND + n, it, whom(it), it.aim === 'target' ? it.range : null, 1, row, can, dazed, ITEM, 0, far);
  }
  if (b.size < b.filled) R.fill(0, HANDS + b.size * PRESS, HANDS + b.filled * PRESS);
  b.filled = b.size;
  X.set(R, at);
  return at + ROW;
}

// A: the sight of whose they are, S: how those were at that moment
function lands(R, b, me, own, friend, A, S, near, P, cu, su) {
  const { scenery } = S.c, { key } = A, land = (row, s, lasts) => { if (row >= 0 && b.sites.length < EYES.sites) { site(R, SITES + b.sites.length * SITE, s, me, P, near.f.r, cu, su, own, !own && !friend, lasts); b.sites.push(row); } };
  if (scenery) for (const s of scenery) land(EYES.lands.indexOf(landOf(key, s)), s, Infinity);
  for (const { i, row } of A.lots) if (S.spots[i]) land(row, { x: S.spots[i + 1], y: S.spots[i + 2], size: S.spots[i + 5] }, S.spots[i + 3]);
}
function add(R, b, n, s, how, row, place, a, can, P, i, far, d, share) {
  if (b.size === EYES.list) return;
  const e = b.list[b.size] || (b.list[b.size] = { n: 0, s: null, how: 0, row: 0, place: 0, can: false });
  e.n = n; e.s = s; e.how = how; e.row = row; e.place = place; e.can = can;
  press(R, HANDS + b.size++ * PRESS, P, i, far, n ? can : P[0], d, share, !a, !!a && a.friend);
}
function offer(R, b, n, s, kinds, range, how, row, can, dazed, P, i, far) {      // can: could it be pressed at all? The rest depends on whom it's for. range: how far it can go, if it has to be pressed at somebody
  const { places, near } = b;
  for (let p = 0; p < places.length; p++) {
    const a = places[p];
    if (!a || !kinds.includes(a.friend ? 'friend' : 'enemy')) continue;
    const { S, W: w, d } = a, open = n === 0 || n > 4 || a.friend || w.open[n - 1];
    add(R, b, n, s, how, row, p, a, can && open && !(S.gone && (n ? range !== null : !S.barred)) && !(range !== null && d > range) && !dazed, P, i, far, d, n < HAND && !a.friend ? w.takes[n] / (S.hp + 1) : 0);
  }
  if (kinds.includes('self')) add(R, b, n, s, how, row, -1, null, can && (n > 4 || near.W.open[n - 1]) && !dazed, P, i, far, near.d, n < HAND ? near.W.takes[n] / (near.S.hp + 1) : 0);
}
