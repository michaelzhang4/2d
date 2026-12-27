# Learns on the card from what the fighters did and what came of it (PPO). A minibatch is recorded once, as CUDA graphs like the decisions in decide.py: from then on it costs the processor a few
# calls instead of two thousand. That's why everything it works with always lies in the same place, and why small things that need a loop are worked out here with numpy.
# It's several graphs, one after the other, because the card doesn't leave one before it's through. In between the fighters get their decisions, so they play on while this learns.
import contextlib, math, numpy as np, torch, torch.nn as nn, torch.nn.functional as F
from net import NONE, WORN, Rows, names, after
GAMMA, LAMBDA, LOOK, CLIP, PASSES, PULL, ROWS = .997, .95, .7, .2, 3, .05, 9216      # LAMBDA, LOOK: how far ahead the judge looks when it learns, and how far to say whether a decision was good, see learn(). PULL: how fast what a rune or an item has of its own shrinks if nothing needs it. Champions and buttons keep theirs. ROWS: so many go through a network at once, more would take too much of the card's memory

JUDGED = 4                                                 # the judge learns from one of so many of these moments, but from there for everybody in the fight: what's good for one is bad for the other. In 120 lessons from recorded fights that made it as wise as all of them, one side each (.9541 to .9550 explained), and it was three fifths of the work
SUMS = 'right', 'far', 'cut', 'dead', 'stray', 'loss', 'spare', 'judge', 'size'      # what a lesson says about itself
TRY, PUSH = .003, .03                                      # TRY: the smallest chance that a button should have in practice, as long as it can be pressed. What is never tried is never learned: without it more than half of them had less than 1 in 10,000. PUSH: how hard those below are pushed up

def far_off(p, q): return (p.exp() * (p.clamp(min=-30) - q.clamp(min=-30))).sum(1)
def chances(net, r, c, k, aim, marks):                     # the logarithms of how likely every choice was, and every aim
    z = net.z; lp = F.log_softmax(net(r, c), 1); e = (k - z.WALKS).clamp(min=0); la = net.aims(e, r.n.gather(1, e[:, None])[:, 0]); net.last = None
    return lp, F.log_softmax(torch.where((marks[:, None] & 2 > 0) | (torch.arange(z.AIMS, device=k.device) < z.SPOTS), la, -1e9), 1)

class Study:                                               # each: so many decisions of every champion in a minibatch. batches: so many of those in a pass. lock: whoever has it may use the card, this one has it while it's recording
    def __init__(s, z, bot, judge, opt, each, batches, D, lock=contextlib.nullcontext()):
        s.z, s.bot, s.judge, s.opt, s.each, s.batches, s.D, s.lock, s.at, s.per, s.many = z, bot, judge, opt, each, batches, D, lock, after(z), 2 * z.team, each * z.CH; s.parts = -(-s.many // ROWS); s.done = torch.cuda.Event(blocking=True) if D == 'cuda' else None
        new = lambda *shape, kind=torch.int32: torch.zeros(shape, dtype=kind, device=D)
        s.mine, s.did = new(s.many, s.at.width), new(s.many, 6)      # a minibatch: rows from the workers | which choice, where to aim, marks, how likely that was, how much better it went than the judge thought, how good it was
        s.fights, s.true = new(s.many // JUDGED, s.per, s.at.width), new(s.many // JUDGED, s.per, kind=torch.float32)      # for the judge: everybody in some of these fights at that moment | how good it was for them
        s.knobs, s.sums, s.lists = new(2 + z.CH, kind=torch.float32), new(len(SUMS), kind=torch.float32), {}      # knobs: how fast it learns, what straying costs, and for each champion what trying things is worth. lists: the champions in a minibatch, by how many there are
        s.rest = torch.tensor([[m for m in range(s.per) if m != k] for k in range(s.per)], device=D); s.weights = [p for net in (bot, judge) for p in net.parameters()]; s.own = [p for net in (bot, judge) for k, p in net.named_parameters() if k.endswith('eye.gear.own')]; s.slopes = [torch.zeros_like(p) for p in s.weights]; s.slope()
        if D == 'cuda':
            for g in opt.param_groups: g.update(lr=s.knobs[0], capturable=True)
        s.grown()
    def grown(s, elder=None, news=None, pupils=None, more=False):      # elder: the version from before growing, which this one shouldn't stray from in fights without anything new. None: that's over. news: what's new or changed, news[1] while copying. pupils: new champions. more: are there more fighters than it knew?
        s.elder, s.news, s.pupils, s.more, s.tapes = elder, news, pupils, more, {}; s.pool = torch.cuda.graph_pool_handle() if s.D == 'cuda' else None      # tapes: what's recorded. Never two at once, so all can have the same memory. That goes with the last of them, so then it needs a new one
    def memory(s): o = s.opt.state_dict(); return o | {'param_groups': [g | {'lr': float(g['lr']), 'capturable': False} for g in o['param_groups']]}      # the optimizer's, as if nothing had ever been recorded
    def slope(s):                                          # the gradients, too: every piece of a minibatch adds its own to them
        for p, g in zip(s.weights, s.slopes): p.grad = g
    def play(s, do, *how):                                 # the first time it just runs, the second time it's recorded, and from then on that is played. It waits until the card is through with it, then it's the turn of whoever has to decide
        key = do.__name__, *how; tape = s.tapes.get(key)
        if s.D == 'cuda' and key in s.tapes and not tape and sum(map(bool, s.tapes.values())) < 40:
            graph = torch.cuda.CUDAGraph()
            with s.lock, torch.cuda.graph(graph, pool=s.pool, capture_error_mode='thread_local'): tape = graph, do(*how)      # the other thread may go on afterwards, but not in the meantime
        s.tapes[key] = tape
        if tape: tape[0].replay(); out = tape[1]
        else: out = do(*how)
        if s.done: s.done.record(); s.done.synchronize()
        return out
    def size(s, who): k = who * s.parts; return s.many // k * k      # how many decisions there are in a minibatch of so many champions
    def slices(s, n): return (slice(i, i + n // s.parts) for i in range(0, n, n // s.parts))      # the parts of a minibatch
    def valued(s, rows):                                   # what the judge thinks of these moments: whole fights, one after the other
        z = s.z; ids = names(z, rows)[0]; h = s.judge.eye(Rows(z, rows[:, :z.row].view(torch.float32), ids))[0]; j = torch.arange(len(rows), device=s.D); o = (j - j % s.per)[:, None] + s.rest[j % s.per]
        return s.judge(h, h[o], ids[:, 1], ids[:, 1][o])
    def worth(s): return s.valued(s.mine)
    def known_only(s, ids, news):                          # rows without anything new or changed, for anybody in the fight, and without more fighters than it knew
        z, n = s.z, len(ids); fine = lambda t, kind: ~torch.isin(t.reshape(n, -1), news[kind]).any(1); r = ids[:, 2 + WORN:2 + WORN + z.places * (1 + WORN + z.HAND)].reshape(n, z.places, -1)
        old = fine(ids[:, 0], 'who') & fine(ids[:, 2:2 + WORN], 'gear') & fine(r[:, :, 0], 'who') & fine(r[:, :, 1:1 + WORN], 'gear')
        return old & (r[:, 1:, 0] == NONE).all(1) if s.more else old
    def step(s, who, copying, settling):                   # one minibatch: from what lies on the table to new weights, piece after piece. who: how many champions are in it, s.lists says which. They have as many rows each, also in every part. copying: the scripted bots. settling: only the judge learns. Returns what the sums are
        told = [k for i in range(0 if settling else s.parts) for k in s.play(s.act, who, copying, i)] + [k for i in range(-(s.size(who) // JUDGED // -(ROWS // s.per))) for k in s.play(s.value, who, i)]
        return told + s.play(s.move, settling)
    def tell(s, **what):
        for k, v in what.items(): s.sums[SUMS.index(k)] += v.detach()
        return [*what]
    def act(s, who, copying, i):                           # part i for the bot
        z, c, n = s.z, s.lists[who], s.size(who); l = slice(n // s.parts * i, n // s.parts * (i + 1)); every = names(z, s.mine[:n])[0]; kind, aim, marks = s.did[l, :3].long().unbind(1); old, adv = s.did[:n, 3:5].view(torch.float32).unbind(1); lr, loyal = s.knobs[:2].unbind()
        r = Rows(z, s.mine[l, :z.row].view(torch.float32), every[l]); lp, la = chances(s.bot, r, c, kind, aim, marks); aimed = marks & 4 > 0
        new = lp.gather(1, kind[:, None])[:, 0] + aimed * la.gather(1, aim[:, None])[:, 0]; spare = -(lp.exp() * lp.clamp(min=-30)).sum(1) - aimed * (la.exp() * la.clamp(min=-30)).sum(1)
        able = r.can > 0; press = lp[:, z.WALKS:]; short = ((math.log(TRY) - press).clamp(min=0) * able).sum(1) / able.sum(1).clamp(min=1)      # how far the buttons are below that, on average. Being pushed does not get weaker the less likely they are, unlike with warmth
        if copying: count = torch.isin(every[:, 0], s.pupils).float() if s.elder else torch.ones_like(adv); count = count / count.sum().clamp(min=1); loss = -(new * count[l]).sum(); part = {'right': ((lp.argmax(1) == kind) * count[l]).sum()}
        else:
            adv = ((adv - adv.mean()) / (adv.std() + 1e-6))[l]; warmth = s.knobs[2:].index_select(0, every[l, 0]); ratio = (new - old[l]).exp(); loss = -(torch.min(ratio * adv, ratio.clamp(1 - CLIP, 1 + CLIP) * adv) + warmth * spare - PUSH * short).sum() / n
            part = {'far': (ratio - 1 - (new - old[l])).sum() / n, 'cut': ((ratio - 1).abs() > CLIP).sum() / n, 'dead': ((press < math.log(1e-4)) & able).sum() / able.sum().clamp(min=1) / s.parts}
        if s.elder:                                        # don't stray from what was good before
            with torch.no_grad(): was, was_aim = chances(s.elder, r, c, kind, aim, marks)
            same = s.known_only(every, s.news[copying]).float(); same = same / same.sum().clamp(min=1); part['stray'] = ((far_off(was, lp) + aimed * far_off(was_aim, la)) * same[l]).sum(); loss = loss + loyal * part['stray']
        loss.backward(); return s.tell(**part, loss=loss, spare=spare.sum() / n)
    def value(s, who, i):                                  # part i for the judge. It has to see everybody in the fight
        z, m = s.z, s.size(who) // JUDGED; fights, true = s.fights[:m], s.true[:m]; real = names(z, fights.reshape(-1, s.at.width))[0][:, 0].reshape(m, -1) < NONE; mean = (true * real).sum() / real.sum(); spread = ((true - mean).pow(2) * real).sum() / real.sum()      # in a fight of two there may be places for four
        f, t, there = (x.split(ROWS // s.per)[i] for x in (fights, true, real)); off = ((s.valued(f.reshape(-1, s.at.width)).view_as(t) - t).pow(2) * there).sum() / real.sum(); (.5 * off).backward(); return s.tell(judge=int(i == 0) - off / (spread + 1e-6))
    def move(s, settling):                                 # all weights at once
        for p in s.bot.parameters() if settling else (): p.grad = None
        size = nn.utils.clip_grad_norm_(s.judge.parameters(), 1.)
        if not settling: size = size + nn.utils.clip_grad_norm_(s.bot.parameters(), .5)
        fine = torch.isfinite(size); moves = lambda l: [p for p in l if p.grad is not None]
        for p in moves(s.weights): p.grad = torch.where(fine, p.grad, 0.)      # or the weights would be ruined before anybody looks at the sums
        s.opt.step(); torch._foreach_mul_([p.data for p in moves(s.own)], 1 - s.knobs[0] * PULL); s.slope(); torch._foreach_zero_(s.slopes); return s.tell(size=size)
    def learn(s, kept, blocks, T, copying, lr, warmth, loyal, times, toy=False, check=None, settling=False):      # kept: [places, fighters of a group, numbers], blocks: T + 1 places one after the other each. warmth, times: for each champion, what trying things is worth and how many of the places in a minibatch it has. Returns what it was like, the decisions that counted, their champions, and how many decisions and minibatches there were. check: only tells that what the chances are now, and what they were said to be
        z, D, at, many = s.z, s.D, s.at, s.many; flat = kept.view(-1, at.width); N, B = kept.shape[1], len(blocks); rows = (np.array(blocks)[:, None, None] * (T + 1) + np.arange(T + 1)[:, None]) * N + np.arange(N); now = rows[:, :-1].reshape(-1)
        put = lambda a: torch.from_numpy(a).to(D)
        with torch.no_grad():
            rows, V = put(rows.reshape(-1)), torch.empty(rows.size, device=D)
            for i in range(0, len(rows), many): l = rows[i:i + many]; torch.index_select(flat, 0, l, out=s.mine[:len(l)]); V[i:i + many] = s.play(s.worth)[:len(l)]
            tail = flat[:, at.gain:].index_select(0, rows).cpu().numpy().reshape(B, T + 1, N, -1); V = V.cpu().numpy().reshape(B, T + 1, N)
            head = flat[:, z.row:at.gain].index_select(0, put(now)).view(torch.int16); later = tail[:, 1:]; over, kind, aim, marks = (later[..., at.bytes - at.gain] >> b & 255 for b in (0, 8, 16, 24))      # what came of a decision stands one row further down
            can = head.gather(1, put(z.ids - 4 * z.list + 3 + 4 * np.maximum(kind.reshape(-1, 1).astype(np.int64) - z.WALKS, 0)))[:, 0].cpu().numpy(); who = head[:, 0].cpu().numpy()
        floats, on = tail.view(np.float32), 1 - over.astype(np.float32); gain, logp = floats[:, 1:, :, 0], floats[:, :-1, :, at.logp - at.gain]
        if toy: gain = np.float32(.1) * (kind == z.WALKS)
        def ahead(look):                                   # how much better it went than the judge thought. What comes a decision later counts `look` times as much, after that it's the judge's word. With .7 instead of .95 a lesson says as much as one with 6 times as many decisions, and nearly the same (.94)
            good, run = np.empty((B, T, N), np.float32), np.zeros((B, N), np.float32)
            for t in reversed(range(T)): run = gain[:, t] + GAMMA * V[:, t + 1] * on[:, t] - V[:, t] + GAMMA * look * on[:, t] * run; good[:, t] = run
            return good
        table = np.empty((B * T * N, 6), np.int32); f = table.view(np.float32)
        for i, l in enumerate((kind, aim, marks)): table[:, i] = l.reshape(-1)
        for i, l in enumerate((logp, ahead(LOOK), ahead(1. if settling else LAMBDA) + V[:, :T])): f[:, 3 + i] = l.reshape(-1)      # alone the judge looks as far as it can, or what it has to unlearn would keep coming back to it
        kind, _, marks = table[:, :3].T; mine = marks & 24 == 0
        if copying: mine |= (marks & 8 > 0) & (np.isin(who, s.pupils.tolist()) if s.elder else True)      # what the new ones' scripted bots do. In what it does itself then, there's nobody new, and that should stay as it was
        use = np.flatnonzero((marks & 1 > 0) & mine & ((kind < z.WALKS) | (can > 0) & (can < 8) & (can & 1 > 0))); me = who[use]
        there = [(c, l) for c, k in enumerate(times) for l in np.array_split(np.random.permutation(use[me == c]), k) if len(l)]; lists = [l for _, l in there]; key = len(there); n, m = s.size(key), 0; each = n // key
        with torch.no_grad(): numbers = put(table); s.knobs.copy_(torch.tensor([lr, loyal, *warmth])); s.sums.zero_(); torch._foreach_zero_(s.slopes); s.lists.setdefault(key, torch.zeros(key, dtype=torch.long, device=D)).copy_(torch.tensor([c for c, _ in there]))
        for turn in range(PASSES):
            picked = np.stack([np.concatenate([np.random.permutation(l) for _ in range(math.ceil(each * s.batches / len(l)))])[:each * s.batches].reshape(s.batches, s.parts, -1) for l in lists], 2).reshape(s.batches, n)
            with torch.no_grad(): i, w = put(picked), put(now[picked]); all_ = torch.arange(s.per, device=D); o, t = ((l[:, :n // JUDGED * JUDGED:JUDGED] // s.per * s.per)[:, :, None] + all_ for l in (w, i))      # o, t: everybody in some of the fights
            for b in range(s.batches):
                with torch.no_grad(): torch.index_select(flat, 0, w[b], out=s.mine[:n]); torch.index_select(flat, 0, o[b].view(-1), out=s.fights[:n // JUDGED].view(-1, at.width)); torch.index_select(numbers[:, 5].view(torch.float32), 0, t[b].view(-1), out=s.true[:n // JUDGED].view(-1)); torch.index_select(numbers, 0, i[b], out=s.did[:n])
                if check: return check(s.compared(s.lists[key], n), floats[:, 1:, :, at.likely - at.gain].reshape(-1)[picked[b]], logp.reshape(-1)[picked[b]], len(use))
                told = s.step(key, copying, settling); m += 1
            sums = {k: v for k, v in zip(SUMS, s.sums.tolist()) if k in told}
            if not math.isfinite(sum(sums.values())): raise ArithmeticError('the learning has come to something that is not a number. Go on from state.old.pt')
            if sums.get('far', 0) / m > .05: break    # far enough from the version that played these
        del sums['size']; return {k: v / m for k, v in sums.items()} | ({'attacks': float((kind[use] == z.WALKS).mean())} if toy else {}) | {'fewest': min(map(len, lists))}, use, me, B * T * N, m
    def compared(s, c, n):                                 # for --check: the chances of these decisions by this network, one after the other
        z, out = s.z, []
        for l in s.slices(n):
            mine = s.mine[l]; kind, aim, marks = s.did[l, :3].long().unbind(1)
            with torch.no_grad(): lp, la = chances(s.bot, Rows(z, mine[:, :z.row].view(torch.float32), names(z, mine)[0]), c, kind, aim, marks); out.append(lp.gather(1, kind[:, None])[:, 0] + (marks & 4 > 0) * la.gather(1, aim[:, None])[:, 0])
        return torch.cat(out).cpu().numpy()
