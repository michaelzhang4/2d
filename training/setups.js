'use strict';
// Which set-ups the bots meet: popular ones by how often people pick them (picks-runes.json and picks-items.json), popular ones with other runes or items, any legal one, or none.
// What isn't in the game any more is left out.
const fs = require('fs'), path = require('path'), R = f => JSON.parse(fs.readFileSync(path.join(__dirname, f), 'utf8')).champions;
const runes = R('picks-runes.json'), items = R('picks-items.json');
const any = list => list[Math.floor(Math.random() * list.length)], top = (list, by) => list.reduce((a, b) => by(b) > by(a) ? b : a);
// flat: 1 is as often as people pick it, 0 is all alike. In between, rare picks come up often enough to be learned
const pick = (list, by, flat = 1) => { const w = list.map(o => by(o) ** flat); let r = Math.random() * w.reduce((a, b) => a + b, 0); for (let i = 0; i < list.length; i++) if ((r -= w[i]) <= 0) return list[i]; return list.at(-1); };

module.exports = ({ RUNES, SHARDS, ITEMS, FIGHTS, ORDER, newGame }) => {
  const known = id => ITEMS[id] || RUNES[id] || SHARDS[id] ? id : null, cost = ids => ids.reduce((n, id) => n + (id && ITEMS[id] ? ITEMS[id].gold : 0), 0);
  // A champion nobody has looked up yet gets the set-ups of those who are most like them: ranged or not, and the same kind of damage
  const has = k => runes[k] && items[k], kinds = {}, kind = k => kinds[k] ||= (({ c }) => `${!!c.ranged} ${c.suits}`)(newGame(k, k, null, null, FIGHTS.at(-1)).fighters[0]);
  const as = who => { if (has(who)) return who; const all = ORDER.filter(has), like = all.filter(k => kind(k) === kind(who)); return any(like.length ? like : all); };
  const setsAt = (who, lv) => { const { sets } = items[who]; return sets[lv] || sets[Object.keys(sets).reduce((a, b) => Math.abs(b - lv) < Math.abs(a - lv) ? b : a)]; };      // the nearest level there is

  function page(who, flat = 1) {
    const k = pick(runes[who].keystones, o => o.rate, flat), one = row => pick(row, o => o.rate, flat).id;
    const tree = pick(k.second, o => o.rate, flat), pair = pick(tree.pairs, o => o.rate, flat).ids;
    return [k.id, ...k.rows.map(one), ...pair, ...k.shards.map(one)];
  }
  const popular = (who, lv, flat) => { const k = as(who); return { runes: page(k, flat).map(known), items: pick(setsAt(k, lv), o => o.weight, flat).items.map(known) }; };
  const keystones = who => runes[as(who)].keystones.map(k => k.id).filter(id => RUNES[id]);
  // The one set-up of a champion with that keystone that most people play
  function typical(who, key, lv) {
    const from = as(who), k = runes[from].keystones.find(o => o.id === key), one = row => top(row, o => o.rate).id;
    if (!k) throw Error(`${who} without ${key}. There's ${keystones(who).join(', ')}`);
    return { runes: [k.id, ...k.rows.map(one), ...top(top(k.second, o => o.rate).pairs, o => o.rate).ids, ...k.shards.map(one)].map(known), items: top(setsAt(from, lv), o => o.weight).items.map(known) };
  }

  const live = Object.keys(RUNES).filter(id => !RUNES[id].idle), keys = live.filter(id => RUNES[id].row === 0);
  const minor = (tree, row) => { const l = live.filter(id => RUNES[id].tree === tree && RUNES[id].row === row); return l.length ? any(l) : null; };
  // Any page. must: with this rune in it
  function anyPage(must) {
    const { tree: want, row } = RUNES[must] || {}, key = row === 0 ? must : any(keys.filter(id => !row || Math.random() < .5 ? !row || RUNES[id].tree === want : RUNES[id].tree !== want)), { tree } = RUNES[key];
    const other = row && want !== tree ? want : any([...new Set(live.map(id => RUNES[id].tree))].filter(t => t !== tree)), rows = [1, 2, 3].sort((a, b) => (b === row) - (a === row) || Math.random() - .5).slice(0, 2);
    return [key, ...[1, 2, 3].map(r => minor(tree, r)), ...rows.map(r => minor(other, r)), ...[0, 1, 2].map(r => any(Object.keys(SHARDS).filter(id => SHARDS[id].rows.includes(r))))].map(id => id && must && RUNES[id] && RUNES[id].tree === want && RUNES[id].row === row ? must : id);
  }
  const usual = {}, gold = lv => usual[lv] ||= Object.keys(items).reduce((n, k) => { const l = setsAt(k, lv), w = l.reduce((a, o) => a + o.weight, 0); return n + l.reduce((a, o) => a + cost(o.items) * o.weight, 0) / w; }, 0) / Object.keys(items).length;      // what people have spent by then
  const clash = (a, b) => a === b && ITEMS[a].kind !== 'part' || !!ITEMS[a].group && ITEMS[a].group === ITEMS[b].group || ITEMS[a].kind === 'boots' && ITEMS[b].kind === 'boots';
  function anyBag(lv) {
    const out = []; let left = gold(lv);
    for (let n = 0; n < 12 && out.length < 6; n++) { const id = any(Object.keys(ITEMS)); if (ITEMS[id].gold <= left && !out.some(o => clash(o, id))) { out.push(id); left -= ITEMS[id].gold; } }
    return out;
  }
  // Another item of the same kind in place of the dearest one
  function otherItem(s) {
    const at = s.items.reduce((m, id, i) => id && (m < 0 || ITEMS[id].gold > ITEMS[s.items[m]].gold) ? i : m, -1); if (at < 0) return s;
    const fits = Object.keys(ITEMS).filter(id => ITEMS[id].kind === ITEMS[s.items[at]].kind && id !== s.items[at] && !s.items.some((o, i) => i !== at && o && clash(o, id)));
    if (fits.length) s.items[at] = any(fits);
    return s;
  }
  const otherRunes = s => ({ ...s, runes: anyPage() });
  // A popular set-up with one thing changed: other runes with any keystone, or another main item
  const swapped = (who, lv) => { const s = popular(who, lv, .5); return s.items.some(Boolean) && Math.random() < .5 ? otherItem(s) : otherRunes(s); };
  // A popular set-up with this rune or item in it, for something new that has to be learned. levels: at which ones people could have it
  const levels = id => { const l = FIGHTS.filter(lv => !ITEMS[id] || gold(lv) >= ITEMS[id].gold * .8); return l.length ? l : [FIGHTS.at(-1)]; };
  function having(who, lv, id) {
    const s = popular(who, lv, .5);
    if (RUNES[id]) return { ...s, runes: anyPage(id) };
    if (SHARDS[id]) return { ...s, runes: s.runes.map((r, i) => i === 6 + SHARDS[id].rows[0] ? id : r) };
    const kept = s.items.filter(o => o && !clash(o, id)), same = kept.findIndex(o => ITEMS[o].kind === ITEMS[id].kind && ITEMS[id].kind !== 'part');
    if (same >= 0) kept.splice(same, 1);
    return { ...s, items: [...kept.slice(0, 5), id] };
  }
  // What the training fights with. It's meant to play anything well, not only what people pick: 45% have any keystone and any runes, 40% have other items
  function meet(who, lv) {
    const r = Math.random(), s = popular(who, lv, .5);
    if (r < .35) return s;
    if (r < .55) return otherRunes(s);
    if (r < .62) return otherItem(s);
    if (r < .70) return { ...s, items: anyBag(lv) };
    return r < .95 ? { runes: anyPage(), items: anyBag(lv) } : undefined;
  }
  return { popular, typical, swapped, meet, anyPage, anyBag, having, levels, keystones };
};
