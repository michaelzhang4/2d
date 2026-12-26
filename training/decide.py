# Decides for the fighters of all workers at once, on the card. Everything from the rows that the workers send to the answers is recorded once, as a CUDA graph: after that a batch costs the
# processor one call instead of several hundred. It has the card first, or it would have to wait for whatever the learning has just started.
import contextlib, threading, numpy as np, torch, torch.nn as nn, torch.nn.functional as F
from net import Rows, Bot, names, after

class Choice(nn.Module):                                   # what somebody does, and the logarithm of how likely that was. luck: a number from an exponential distribution for everything there is to choose from
    def __init__(s, z): super().__init__(); s.z = z; s.net = Bot(z)
    def forward(s, x, ids, how, luck, luck_aim):           # adding those to the scores and taking the largest is the same as drawing by chance (Gumbel). how: see `can` in worker.js. A row may be nobody's, then it doesn't matter what comes out
        z = s.z; r = Rows(z, x, ids); lp = F.log_softmax(s.net(r, r.who[:, 0].clamp(max=z.CH - 1)), 1); k = (lp - luck.log()).argmax(1, keepdim=True); e = (k - z.WALKS).clamp(min=0); how = how.gather(1, e) * (k >= z.WALKS)
        la = F.log_softmax(torch.where((how & 4 > 0) | (torch.arange(z.AIMS, device=x.device) < z.SPOTS), s.net.aims(e[:, 0], r.n.gather(1, e)[:, 0]), -1e9), 1); aim = (la - luck_aim.log()).argmax(1, keepdim=True); aimed = how & 2 > 0
        s.net.last = None; return k, aim * aimed, lp.gather(1, k) + la.gather(1, aim) * aimed

class Decider:                                             # many: fighters in a group. most: groups in a batch. older: how many older versions there are at once. room: so many times the rows of a whole group find a place in `kept`
    def __init__(s, z, many, most, older, room, D):
        s.z, s.many, s.older, s.room, s.D, s.lock, s.at = z, many, older, room, D, threading.Lock(), after(z); card = D == 'cuda'
        new, pinned = lambda kind, *shape: torch.zeros(shape, dtype=kind, device=D), lambda t: torch.zeros_like(t, device='cpu', pin_memory=card)
        s.now, s.old = (Choice(z).to(D).requires_grad_(False) for _ in range(2)); s.stack = {k: p.new_zeros(older, *p.shape) for k, p in s.old.named_parameters()}; s.slots = [s.now]
        for v in range(older):                             # the older versions lie on top of each other, so that one call does all of them. Each slot looks at its own part
            slot = Choice(z).to(D).requires_grad_(False); s.slots.append(slot)
            for k, p in slot.named_parameters(): p.data = s.stack[k][v]
        s.rows = new(torch.int32, most, many, s.at.width); s.each = [*s.rows]; s.kept = new(torch.int32, room + 1, many, s.at.width)      # what the workers sent, and where that stays with how likely each choice was. The last place is for what nobody needs
        s.places = new(torch.int64, 2, most); s.places_ = pinned(s.places); s.said = new(torch.uint8, 2, most, many); s.said_ = pinned(s.said)
        s.share = many // 2                                # the most rows for one older version. In every fight at least one side is the newest one or a scripted bot, so a single group always fits
        s.stream = torch.cuda.Stream(priority=-1) if card else None; s.done = torch.cuda.Event(blocking=True) if card else None; sizes = [k for k in (1, 2, 3, 4, 6, 8, 12, 16, 24, 32, 48) if k < most] + [most]
        if not card: s.graphs = [(k, lambda k=k: s.work(k)) for k in sizes]; return
        s.graphs, pool = [], torch.cuda.graph_pool_handle()      # nothing outlives a batch in there, so all sizes can have the same memory
        for k in reversed(sizes):
            with torch.no_grad(), torch.cuda.stream(s.stream): s.work(k)
            graph = torch.cuda.CUDAGraph()
            with torch.no_grad(), torch.cuda.graph(graph, pool=pool, stream=s.stream): s.work(k)
            s.graphs.insert(0, (k, graph.replay))
    @contextlib.contextmanager
    def on(s):                                             # decide() belongs in here
        with torch.no_grad(), torch.cuda.stream(s.stream) if s.stream else contextlib.nullcontext(): yield
    def work(s, most):                                     # a batch with places for so many groups
        z, D, n = s.z, s.D, most * s.many; rows = s.rows[:most].view(n, -1); x = rows[:, :z.row].view(torch.float32); ids, how = names(z, rows); luck = lambda *shape: torch.empty(shape, device=D).exponential_().clamp_(min=1e-30)
        k, aim, logp = s.now(x, ids, how, luck(n, z.choices), luck(n, z.AIMS))
        if s.older:                                        # cells: which rows are for which older version, n is for places that nobody has
            theirs = rows[:, s.at.who] == torch.arange(1, s.older + 1, device=D)[:, None]; nth = torch.where(theirs, theirs.cumsum(1) - 1, s.share).clamp(max=s.share)
            cells = torch.full((s.older, s.share + 1), n, device=D).scatter_(1, nth, torch.arange(n, device=D).expand(s.older, n))[:, :s.share]
            at = cells.clamp(max=n - 1); one = lambda p, *what: torch.func.functional_call(s.old, p, what); theirs = torch.func.vmap(one)(s.stack, x[at], ids[at], how[at], luck(*at.shape, z.choices), luck(*at.shape, z.AIMS)); at = cells.reshape(-1)
            k, aim, logp = (F.pad(t, (0, 0, 0, 1)).index_copy(0, at, o.reshape(-1, 1))[:n] for t, o in zip((k, aim, logp), theirs))
        s.said[0, :most] = k.view(most, -1); s.said[1, :most] = aim.view(most, -1); s.rows[:most, :, s.at.logp] = logp.view(torch.int32).view(most, -1)
        for l in s.places[:, :most]: s.kept.index_copy_(0, l, s.rows[:most])
    def load(s, v, floats):                                # version v, 0 is the newest
        with s.lock, s.on():
            if s.stream: torch.cuda.synchronize()          # they may come from another stream
            s.slots[v].net.load(floats)
            if s.stream: s.stream.synchronize()
    def fits(s, sent, olders):                             # how many of these groups can be decided at once. olders: how many rows each of them has for older versions
        m = min(len(sent), len(s.rows))
        if sum(olders[:m]) <= s.share: return m
        have = np.zeros(s.older + 1, int)
        for i in range(m):
            have += np.bincount(np.maximum(sent[i][:, s.at.who], 0), minlength=len(have))
            if (have[1:] > s.share).any(): return i
        return m
    def decide(s, sent, places):                           # sent: [many, width] in pinned memory for each group. places: two for each, where in `kept` that goes, s.room is nowhere. Returns two bytes for every fighter: all choices of a group, then where they aim
        m = len(sent); where = s.places_.numpy(); where[:] = s.room; where[:, :m] = np.array(places).T
        with s.lock:
            for to, rows in zip(s.each, sent): to.copy_(rows, non_blocking=True)
            s.places.copy_(s.places_, non_blocking=True); next(go for k, go in s.graphs if k >= m)(); s.said_.copy_(s.said, non_blocking=True)
            if s.done: s.done.record(); s.done.synchronize()
        said = s.said_.numpy(); return [said[:, i].tobytes() for i in range(m)]
