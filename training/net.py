# The network in PyTorch: the same sums as in bots.js, a judge that's only needed for training, and grow(), which moves what's been learned into a bigger one.
import math, types, numpy as np, torch, torch.nn as nn, torch.nn.functional as F
JUDGE = 512, 384, 384                                      # the judge's layers: wide, deep, and one for everybody in the fight together. The bot's sizes are in bots.js
NONE, WORN = 65535, 15                                      # in lists of names: nothing there. The most runes and items that somebody can have

def lin(ins, outs, size=1., bias=True):
    l = nn.Linear(ins, outs, bias=bias); nn.init.normal_(l.weight, 0, size / math.sqrt(ins)); bias and nn.init.zeros_(l.bias); return l
def spread(values, first, width, size):                    # puts each row's numbers into places of their own among many zeros: first is where, counted in groups of width
    z = values.new_zeros(values.shape[0], (size + 1) * width); return z.scatter_add(1, (first.clamp(max=size)[:, :, None] * width + torch.arange(width, device=first.device)).flatten(1), values)[:, :size * width]
def several(first, size):                                  # 1 for everything that's in the list
    z = first.new_zeros((len(first), size + 1), dtype=torch.float32); return z.scatter_add(1, first.clamp(max=size), torch.ones_like(first, dtype=torch.float32))[:, :size]
def rows(table, which):                                    # these rows of a table, zeros for NONE. Learning through table[which] takes the card 30 times as long when many want the same row
    return F.embedding(which.clamp(max=len(table)), F.pad(table, (0, 0, 0, 1)))
def own(x, who, w, c=None):                                # x [row, input] through the matrix that this row's champion has in w. c: the rows come champion after champion of this list, as many of each. With 48 of them that takes a tenth of the time
    if c is None: return spread(x, who, w.shape[1], len(w)) @ w.reshape(-1, w.shape[2])
    return torch.bmm(x.reshape(len(c), -1, w.shape[1]), w.index_select(0, c)).reshape(-1, w.shape[2])

class Size:                                                # how big everything is, and what every input is called. said: from inputs.js
    def __init__(s, eyes, said):
        vars(s).update(said['sizes']); s.parts = {name: (inputs, outs, bias) for name, inputs, outs, bias in said['parts']}; s.eyes = eyes
        s.who, s.gear, s.buttons, s.lands, s.sites, s.traits, s.marks, s.team, s.list = (eyes[k] for k in ('who', 'gear', 'buttons', 'lands', 'sites', 'traits', 'marks', 'team', 'list')); s.CH, s.G, s.B, s.places = len(s.who), len(s.gear), len(s.buttons), 2 * s.team - 1
        s.common = len(s.parts['side'][0]) - s.THEIRS - s.KEY - s.HELD; s.up = s.LIVE * s.STATES; s.row = len(said['row']); s.choices = s.WALKS + s.list
        s.me = [s.common + s.MINE, s.traits, s.up, s.SHEET]; s.other = [s.common + s.THEIRS, s.traits + s.marks, s.marks, s.up, s.SHEET, s.HAND * s.PRESS]
        s.ids = 2 + WORN + s.places * (1 + WORN + s.HAND) + s.sites + 4 * s.list

def after(z):                                              # what stands where in a row from a worker, behind the numbers and names, counted in fours of bytes. See worker.js
    n = z.row + (z.ids + 1) // 2; return types.SimpleNamespace(gain=n, bytes=n + 1, who=n + 2, logp=n + 3, likely=n + 4, width=n + 5)
def names(z, rows):                                        # the names in rows from a worker, and what each button needs. `can` is just 1 or 0 from here on
    ids = rows[:, z.row:z.row + (z.ids + 1) // 2].view(torch.int16)[:, :z.ids].long() & NONE; can = ids[:, -4 * z.list + 3::4]; how = can * (can < 8); can.copy_(how & 1); return ids, how
class Rows:                                                # what a list of decisions looks like, taken apart. x: numbers from observe(), ids: names, see worker.js
    def __init__(s, z, x, ids):
        n = len(x); s.x, s.ids = x, ids; me, others, sites, mine = x.split([sum(z.me), z.places * sum(z.other), z.sites * z.SITE, z.list * z.PRESS], 1); who, others_, s.land, list_ = ids.split([2 + WORN, z.places * (1 + WORN + z.HAND), z.sites, 4 * z.list], 1)
        s.me, s.own, s.gear, s.sheet = me.split(z.me, 1); s.who, s.side, s.worn = who[:, :1], who[:, 1], who[:, 2:]
        s.they, s.theirs, s.on, s.their_gear, s.their_sheet, hands = others.reshape(n * z.places, -1).split(z.other, 1); s.hands = hands.reshape(-1, z.HAND, z.PRESS); s.whom, s.they_wear, s.hand = others_.reshape(n * z.places, -1).split([1, WORN, z.HAND], 1)
        s.sites = sites.reshape(n, z.sites, z.SITE); s.mine = mine.reshape(n, z.list, z.PRESS); s.row, s.n, s.place, s.can = list_.reshape(n, z.list, 4).unbind(2)      # place: at whom, NONE is myself

class Table(nn.Module):                                    # a row for every name: what a small network makes of its description, and a part of its own that starts at zero
    def __init__(s, about, outs, size):
        super().__init__(); s.register_buffer('about', about, persistent=False); s.first = lin(about.shape[1], 64); s.last = lin(64, outs, size); s.own = nn.Parameter(torch.zeros(len(about), outs))
    def forward(s): return s.last(F.relu(s.first(s.about))) + s.own

class Ready(nn.Module):                                    # such a table when it's finished, for a network that only decides
    def __init__(s, many, outs): super().__init__(); s.table = nn.Parameter(torch.zeros(many, outs))
    def forward(s): return s.table

class Eye(nn.Module):                                      # from what a fighter sees to one layer of numbers. The bot has one and the judge another
    def __init__(s, z, about, wide, deep):                 # about: {'gear', 'button'}: the descriptions, a row each. None: it only decides
        super().__init__(); s.z = z; outs = z.SETUP + z.STATES * z.HELD; s.gear, s.button = (Table(about['gear'], outs, .3), Table(about['button'], z.KEY, 1.)) if about else (Ready(z.G, outs), Ready(z.B, z.KEY)); s.who = nn.Parameter(torch.zeros(z.CH, z.SETUP))
        s.press, s.sheet, s.held = lin(z.PRESS, z.KEY), lin(z.SHEET, z.SETUP), nn.Parameter(torch.zeros(z.HELD)); s.land, s.site = nn.Parameter(torch.zeros(len(z.lands), z.LAND)), lin(z.SITE, z.LAND); s.mood, s.tone = lin(z.SETUP, 2 * wide, .1), lin(z.SETUP, 2 * z.SIDE, .1)
        s.side, s.wide, s.deep = lin(sum(z.other[:1]) + z.KEY + z.HELD, z.SIDE), lin(z.me[0] + z.KEY + z.HELD + z.LAND + (3 if z.team > 1 else 1) * z.SIDE, wide), lin(wide, deep)
        s.mine, s.his, s.on = (nn.Parameter(torch.zeros(z.CH, i, o)) for i, o in ((z.traits, wide), (z.traits + z.marks, z.SIDE), (z.marks, z.SIDE)))
        if z.team > 1: s.wide.weight.data[:, -2 * z.SIDE:] = 0
        s.side.weight.data[:, z.common + z.THEIRS - 3:z.common + z.THEIRS] = 0      # turned, turned aside, friend: always 0 with a single enemy
    def forward(s, r, c=None):                             # c: see own()
        z, gear, button = s.z, s.gear(), s.button(); setup, held = gear[:, :z.SETUP], gear[:, z.SETUP:].reshape(-1, z.HELD)
        setups = lambda k, worn, sheet: F.relu(s.sheet(sheet) + rows(s.who, k[:, 0]) + several(worn, z.G) @ setup); holds = lambda up, worn: spread(up, worn[:, :z.LIVE], z.STATES, z.G) @ held + s.held; keys = lambda which, x: F.relu(rows(button, which) + s.press(x))
        # the others, each by himself
        there = r.they[:, z.common:z.common + 1]; me = r.who.repeat_interleave(z.places, 0); shift, turn = s.tone(setups(r.whom, r.they_wear, r.their_sheet)).chunk(2, 1)
        h = s.side(torch.cat([r.they, keys(r.hand, r.hands).sum(1), holds(r.their_gear, r.they_wear)], 1)) + own(r.theirs, r.whom, s.his) + own(r.on, me, s.on, c)
        side = (F.relu(h * (1 + turn) + shift) * there).reshape(-1, z.places, z.SIDE); far = [side[:, 1:z.team].amax(1), side[:, z.team:].amax(1)] if z.team > 1 else []      # of several further enemies, or friends, the largest number each
        # and me
        mine = keys(r.row, r.mine) * (r.row < NONE)[:, :, None]; land = F.relu(rows(s.land, r.land) + s.site(r.sites)) * (r.land < NONE)[:, :, None]; shift, turn = s.mood(setups(r.who, r.worn, r.sheet)).chunk(2, 1)
        h = s.wide(torch.cat([r.me, mine.sum(1), holds(r.gear, r.worn), land.sum(1), side[:, 0], *far], 1)) + own(r.own, r.who, s.mine, c)
        return F.relu(s.deep(F.relu(h * (1 + turn) + shift))), mine, side

class Own(nn.Module):                                      # a layer with weights of its own for each champion. x is [champion, sample, input], c says which champions those are
    def __init__(s, ch, ins, outs, size=1.): super().__init__(); s.w = nn.Parameter(torch.randn(ch, ins, outs) * size / math.sqrt(ins)); s.b = nn.Parameter(torch.zeros(ch, 1, outs))
    def forward(s, x, c): return torch.baddbmm(s.b.index_select(0, c), x, s.w.index_select(0, c))

class Bot(nn.Module):
    def __init__(s, z, about=None):
        super().__init__(); s.z = z; s.eye = Eye(z, about, z.WIDE, z.DEEP); s.heads, s.at, s.aim = lin(z.DEEP, z.HEADS, .03), lin(z.SIDE, 2 * z.KEY, .03), lin(z.KEY, z.AIMS + 3, .03); s.small, s.says = Own(z.CH, z.DEEP, z.SMALL), Own(z.CH, z.SMALL, z.SAYS, 0.)
    def forward(s, r, c):                                  # rows champion after champion of the list c, as many of each. Scores: the ways to walk, then what can be pressed
        z, K = s.z, s.z.KEY; deep, keys, side = s.eye(r, c); fit, aim, walks, _ = s.heads(deep).split([K, K, z.WALKS, 3], 1)
        own, buttons, aims, _ = s.says(F.relu(s.small(deep.reshape(len(c), -1, z.DEEP), c)), c).reshape(-1, z.SAYS).split([z.WALKS, z.HAND + 1, 4 * z.AIMS, 1], 1)
        wish, wish_aim = F.pad(s.at(side), (0, 0, 0, 1)).split(K, 2); place = r.place.clamp(max=z.places)      # what I'm looking for in a button for each of the others, the last one is myself
        fits = torch.bmm(wish + fit[:, None], keys.transpose(1, 2)).gather(1, place[:, None])[:, 0] + buttons.gather(1, r.n.clamp(max=z.HAND)); s.last = aim, wish_aim, place, keys, aims
        return torch.cat([walks + own, fits], 1).masked_fill(torch.cat([torch.zeros_like(own, dtype=torch.bool), r.can != 1], 1), -1e9)
    def aims(s, k, n):                                     # where to aim, after forward(): k is the place in the list, n the skill, 1 to 4
        z = s.z; aim, wish, place, keys, own = s.last; one = lambda x, i: x.gather(1, i[:, None, None].expand(-1, 1, x.shape[2]))[:, 0]
        return s.aim(F.relu(aim + one(wish, place.gather(1, k[:, None])[:, 0]) + one(keys, k)))[:, :z.AIMS] + one(own.reshape(-1, 4, z.AIMS), (n - 1).clamp(0, 3))
    def parts(s):                                          # in the order of partsOf() in bots.js: name, weights by input, bias. Descriptions aren't needed any more, every row is worked out here
        z, e = s.z, s.eye; gear = e.gear(); w = lambda l: (l.weight.T, l.bias)
        yield 'gear', gear[:, :z.SETUP], None; yield 'held', gear[:, z.SETUP:].reshape(-1, z.HELD), e.held; yield 'button', e.button(), None; yield 'who', e.who, None; yield 'press', *w(e.press); yield 'land', e.land, None
        for k in 'site', 'sheet', 'mood', 'tone', 'side', 'wide', 'deep': yield k, *w(getattr(e, k))
        for k in 'heads', 'at', 'aim': yield k, *w(getattr(s, k))
        for i, k in enumerate(z.who): yield 'mine ' + k, e.mine[i], None; yield 'his ' + k, e.his[i], None; yield 'on ' + k, e.on[i], None; yield 'small ' + k, s.small.w[i], s.small.b[i, 0]; yield 'says ' + k, s.says.w[i], s.says.b[i, 0]
    def flat(s):                                           # all of them in one row
        out = []
        with torch.no_grad():
            for (name, w, b), (want, (ins, outs, bias)) in zip(s.parts(), s.z.parts.items(), strict=True): assert name == want and w.shape == (len(ins), outs) and (b is not None) == bool(bias), (name, want, w.shape, len(ins), outs); out += [w.reshape(-1)] + ([b] if bias else [])
            return torch.cat(out)
    def floats(s): return s.flat().cpu().numpy().astype('<f4')
    def load(s, flat):                                     # the other way round, into a network that only decides
        at = 0
        with torch.no_grad():
            for name, w, b in s.parts():
                for t in (w, b)[:1 + s.z.parts[name][2]]: t.copy_(flat[at:at + t.numel()].view(t.shape)); at += t.numel()
                if name == 'held': s.eye.gear.table[:, s.z.SETUP:] = w.reshape(s.z.G, -1)      # of these parts() gives a copy
        assert at == len(flat)

class Judge(nn.Module):                                    # how good is this for me? It gets what everybody sees, so it knows the truth. Any number of fighters, each through the same eye
    def __init__(s, z, about):
        super().__init__(); w, d, h = JUDGE; s.eye = Eye(z, about, w, d); s.me, s.foes = lin(d, h), lin(d, h, 1., False); s.friends = lin(d, h, 0., False) if z.team > 1 else None; s.second, s.out = lin(h, 256), lin(256, 1, .1)
    def forward(s, me, others, side, sides):               # what the eye says about me and about [sample, other fighter], which side I'm on and which side they are, NONE is nobody
        most = lambda on: (others * on[:, :, None]).amax(1); h = s.me(me) + s.foes(most((sides != side[:, None]) & (sides < NONE)))
        if s.friends is not None: h = h + s.friends(most(sides == side[:, None]))
        return s.out(F.relu(s.second(F.relu(h))))[:, 0]

# ---- something new ----
def places(z, about, bot):                                 # about: descriptions as in about.json. For every weight that has something to do with names: {name of the weight: the names along each side, None where there are none}
    n = {'who': z.who, 'gear': z.gear, 'button': z.buttons, 'land': z.lands}; ins = {k: v[0] for k, v in z.parts.items()}; eye = 'eye.'; out = {}
    for k in 'gear', 'button': out[f'{eye}{k}.own'] = [n[k], None]; out[f'{eye}{k}.first.weight'] = [None, about[k]['names']]
    for k in 'who', 'land': out[eye + k] = [n[k], None]
    for k in 'press', 'site', 'sheet', 'side', 'wide': out[f'{eye}{k}.weight'] = [None, ins[k]]
    for k, part in ('mine', 'mine '), ('his', 'his '), ('on', 'on '): out[eye + k] = [n['who'], [ins[part + w] for w in z.who], None]
    if bot:
        for k in 'small.w', 'small.b', 'says.w', 'says.b': out[k] = [n['who'], None, None]
    return out
def units(k, had, has):                                    # where the units of a hidden layer are once it has more of them: they stay the first ones. What turns a layer up and down has two numbers for each, first all of one kind and then all of the other
    return [*range(had)] if had == has or k.split('.')[-2:][0] not in ('mood', 'tone') else [*range(had // 2), *range(has // 2, (has + had) // 2)]
def named(t, o, names, before, start):                     # what stood in o under a name, where that name is now. As big as t, but in hidden layers as big as o
    fresh = t[tuple(slice(o.shape[i] if l is None else None) for i, l in enumerate(names))].clone(); fresh = fresh if start else torch.zeros_like(fresh)
    if isinstance(names[1], list) and isinstance(names[1][0], list):                           # every champion has names of their own along the second side
        for c, who in enumerate(names[0]):
            if who not in before[0]: continue
            b = before[0].index(who); at = {name: i for i, name in enumerate(before[1][b]) if name != '-'}
            for i, name in enumerate(names[1][c]):
                if name in at: fresh[c, i] = o[b, at[name]]
        return fresh
    side = 1 if names[0] is None else 0; at = {name: i for i, name in enumerate(before[side])}; pairs = [(i, at[name]) for i, name in enumerate(names[side]) if name in at]
    if pairs: to, frm = (torch.tensor(l, device=t.device) for l in zip(*pairs)); fresh.index_copy_(side, to, o.index_select(side, frm))
    return fresh
def grow(new, old, now, was, quiet=True):                  # new: weights of a network that's just been made, old: of the one that has learned something, both as {name: tensor}. now, was: places() of both, the old one's as it was saved with it. So it doesn't matter if the network looks at new kinds of things since then
    out = {}                                               # quiet: whatever was there before hears nothing yet from new units in a hidden layer, so it still says the same
    for k, t in new.items():
        o, n = old.get(k), t.clone(); out[k] = n
        if o is None: continue                             # a new kind of thing, or friends, once there are any. It may say what it likes, nothing listens to it yet
        if k in now: o = named(t, o, now[k], was[k], k.startswith('small'))      # what's new says nothing yet. Only a hidden layer needs a start
        at = [units(k, *sizes) for sizes in zip(o.shape, t.shape)]; to = 0 if k.endswith(('weight', 'bias')) else t.dim() - 1
        if quiet: n.index_fill_(to, torch.tensor(at[to], device=t.device), 0.)
        n[torch.meshgrid(*(torch.tensor(l, device=t.device) for l in at), indexing='ij')] = o
    return out
def alike(net, z, old):                                    # a new button that's called like ones that were there before, such as an R that somebody takes from its owner, starts as what those are on average
    with torch.no_grad():
        t, called = net.eye.button(), lambda k: k.split(' ', 1)[-1]
        for i, k in enumerate(z.buttons):
            same = [j for j, o in enumerate(z.buttons) if o in old and called(o) == called(k)]
            if k not in old and same: net.eye.button.own[i] = t[same].mean(0) - t[i] + net.eye.button.own[i]
def narrower(parts, wide, deep):                           # the parts of a network, as in Size, from when it had fewer units in those two layers
    outs_, ins_ = {'mood': 2 * wide, 'wide': wide, 'mine': wide, 'deep': deep}, {'deep': wide, 'heads': deep, 'small': deep}
    return {k: (ins[:ins_.get(k.split()[0])], outs_.get(k.split()[0], outs), bias) for k, (ins, outs, bias) in parts.items()}
def carry(flat, was, now):                                 # an older version, as Bot.floats() has it, in a network that has grown since. was, now: the parts of both. All that's new says nothing in there
    old, at, out = {}, 0, []
    for k, (ins, outs, bias) in was.items(): n = (len(ins) + bias) * outs; old[k] = flat[at:at + n].reshape(-1, outs), {name: i for i, name in enumerate(ins) if name != '-'}; at += n
    if at != len(flat): raise ValueError(f"{len(flat)} numbers don't fit {at}")
    for k, (ins, outs, bias) in now.items():
        t = np.zeros((len(ins) + bias, outs), flat.dtype); out.append(t)
        if k not in old: continue                          # a new champion
        w, rows = old[k]; to = units(k + '.', w.shape[1], outs); pairs = [(i, rows[name]) for i, name in enumerate(ins) if name in rows] + ([(len(ins), len(w) - 1)] if bias else [])
        if pairs: i, j = zip(*pairs); t[np.ix_(i, to)] = w[[*j]]
    return np.concatenate([t.reshape(-1) for t in out])
