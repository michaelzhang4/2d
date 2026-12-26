# Trains the bots. Workers (worker.js) play the real game, this learns from their decisions on the graphics card and sends them the new weights. README.md says how to use it.
#   learn.py --run runs/main --page ../index.html [--workers 4] [--until 300e6] [--minutes 30]        starts, or goes on where that run was
#   learn.py --run runs/next --grow runs/main/state.pt --page ../index.html [--team 2]                a new run that knows what the other one knew, and learns what's new in the page
# To stop it: make a file called "stop" in the run's folder, or press Ctrl+C. Either way it saves first.
# A fight in which the game itself fails is written to errors.jsonl and left out. A worker that dies or hangs is started again.
#   --hurry                      at normal priority, for a short try while other programs are running. Otherwise it gives way to everything
#   --room 2000                  MB of memory that other programs should always have. When less is free it saves, waits and gives nearly all of its own back, and goes on by itself later
#   --champs a.js b.js          champions that aren't in the page yet
#   --toy                        the only reward is .1 for every order to attack: does it learn to do nothing else? Shows within minutes whether the learning works
#   --check                      do the workers' network and this one come to the same chances? One block, then it stops
#   --duos                       made-up fights of two against two, see duos.js. Only with a network that has --team 2
#   --special zed electrocute 9 --from runs/main/state.pt        a copy practises one set-up for 10 million decisions, against the version it came from.
#                                afterwards: node test.js versus --weights runs/<this one>/last.f32 --other runs/main/last.f32 --only zed:electrocute:9 --page ../index.html
# In the run's folder: state.pt (everything), last.f32 and best.f32 (weights for test.js and fit.js), eyes.json, about.json (descriptions), log.txt, tests.jsonl, errors.jsonl, versions/ (older ones to play against)
import argparse, collections, ctypes, json, math, os, queue, random, shutil, struct, subprocess, sys, threading, time
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
try:                                                        # let the processor sleep while it waits for the card, instead of asking all the time. This has to come before the card is first used
    cu = ctypes.WinDLL('nvcuda.dll') if os.name == 'nt' else ctypes.CDLL('libcuda.so.1'); cu.cuInit(0); cu.cuDevicePrimaryCtxSetFlags_v2(0, 4)
except (OSError, AttributeError): pass
import numpy as np, torch, torch.nn as nn, torch.nn.functional as F
from net import NONE, WORN, Size, Rows, Bot, Judge, places, grow

a = argparse.ArgumentParser()
a.add_argument('--run', required=True); a.add_argument('--page'); a.add_argument('--champs', nargs='*', default=[]); a.add_argument('--eyes'); a.add_argument('--about'); a.add_argument('--grow'); a.add_argument('--team', type=int)
a.add_argument('--workers', type=int, default=4); a.add_argument('--side', type=int, default=64); a.add_argument('--versions', type=int, default=4); a.add_argument('--T', type=int, default=64)
a.add_argument('--until', type=float, default=1.8e9); a.add_argument('--minutes', type=float, default=1e9); a.add_argument('--copy', type=float, default=20e6); a.add_argument('--each', type=int, default=1024); a.add_argument('--batches', type=int, default=4)
a.add_argument('--test', type=float, default=50e6); a.add_argument('--fights', type=int, default=300); a.add_argument('--save', type=float, default=10); a.add_argument('--tell', type=float, default=60); a.add_argument('--device', default='cuda'); a.add_argument('--room', type=int, default=1500)
a.add_argument('--special', nargs=3); a.add_argument('--from', dest='start'); a.add_argument('--check', action='store_true'); a.add_argument('--toy', action='store_true'); a.add_argument('--duos', action='store_true'); a.add_argument('--hurry', action='store_true')
a = a.parse_args()
D, GAMMA, LAMBDA, CLIP, PASSES, PULL, LOYAL = a.device, .997, .95, .2, 3, 1., .5      # PULL: how fast what a thing has of its own shrinks if nothing needs it. LOYAL: see below, after growing
random.seed(1); np.random.seed(1); torch.manual_seed(1); torch.set_num_threads(1)
if os.name == 'nt' and not a.hurry: ctypes.windll.kernel32.SetPriorityClass(ctypes.c_void_p(-1), 0x4000)      # below normal
os.makedirs(os.path.join(a.run, 'versions'), exist_ok=True)
at = lambda *p: os.path.join(a.run, *p)
def say(*words):
    line = time.strftime('%H:%M:%S ') + ' '.join(str(w) for w in words); print(line, flush=True)
    try:
        with open(at('log.txt'), 'a', encoding='utf8') as f: f.write(line + '\n')
    except OSError: pass                                   # somebody has it open. No reason to stop
def patient(do, *files):                                   # a virus scanner may hold a file that has just been written
    for left in reversed(range(60)):
        try: return do(*files)
        except PermissionError:
            if not left: raise
            time.sleep(.5)
def node(script, *args): return subprocess.run(['node', os.path.join(HERE, script), *args], check=True, stdout=subprocess.PIPE, encoding='utf8').stdout
def write(name, what):
    with open(at(name), 'w', encoding='utf8') as f: json.dump(what, f)
    return at(name)
def load(name):
    with open(name, encoding='utf8') as f: return json.load(f)
def free():                                                # MB of memory that nobody is using right now
    if os.name == 'nt': m = (ctypes.c_uint64 * 8)(64); ctypes.windll.kernel32.GlobalMemoryStatusEx(m); return m[2] >> 20
    try:
        with open('/proc/meminfo') as f: return next(int(l.split()[1]) >> 10 for l in f if l.startswith('MemAvailable'))
    except (OSError, StopIteration): return math.inf
def give_back(*programs):                                  # what this one and those aren't using at the moment. Nine tenths of learn.py are only needed for the start: the card's libraries. What's missed comes back by itself
    if os.name == 'nt':
        for handle in [-1] + [int(p._handle) for p in programs]: ctypes.windll.psapi.EmptyWorkingSet(ctypes.c_void_p(handle))

# ---- where we are: a run that goes on, a copy of another one, one that grows, or a new one ----
for name in 'stop', 'stop.txt':
    if os.path.exists(at(name)): os.remove(at(name))
BOTH = 'who', 'gear'; other = lambda was, now: [k for i in BOTH for k in now[i] if was[i].get(k, now[i][k]) != now[i][k]]      # known already, but with other code than before
saves = [at(name) for name in ('state.pt', 'state.old.pt') if os.path.exists(at(name))]; first, state = not saves, None      # the computer may have gone off while it was saving. Then the one before that is whole
for source in saves or [f for f in (a.grow or a.start,) if f]:
    try: state = torch.load(source, map_location='cpu', weights_only=True); break
    except Exception as e: say(f'{source} is broken: {str(e).splitlines()[0]}')
else:
    if saves or a.grow or a.start: raise SystemExit('nothing to go on from')
growing = first and bool(a.grow)
if state: page, champs = a.page or state['page'], a.champs or state['champs']; eyes, about = state['eyes'], state['about']
else: page, champs = a.page, a.champs
if growing or not state:                                   # what do they look at, and what is everything? The scripts find that out from the page. What's known already keeps its names and numbers
    say('looking at the page. That takes some minutes')
    team = str(a.team or (state['eyes']['team'] if state else 1))
    if a.eyes: shutil.copy(a.eyes, at('eyes.json'))
    else: say(node('eyes.js', page, at('eyes.json'), '2', team, write('was.json', eyes) if state else '-', *champs).splitlines()[0])
    if a.about: shutil.copy(a.about, at('about.json'))
    else: say(node('describe.js', page, at('eyes.json'), at('about.json'), write('was.json', about) if state else '-', *champs).splitlines()[0])
    now_eyes, now_about = load(at('eyes.json')), load(at('about.json'))
else:                                                      # has the page changed since?
    now_eyes, now_about = eyes, about; signs = json.loads(node('describe.js', 'signs', page, *champs)); changed = other(about['signs'], signs)
    gone, more = [k for i in BOTH for k in eyes[i] if k not in signs[i]], [k for i in BOTH for k in signs[i] if k not in eyes[i]]
    if set(gone) & set(eyes['who']): raise SystemExit(f"{', '.join(gone)}: not in the page any more. Start a new run with --grow {at('state.pt')}")
    if gone or more: say(f"the page has changed. New: {', '.join(more) or '-'}. Gone: {', '.join(gone) or '-'}. This run goes on with what it knows. To learn what's new, start another one with --grow {at('state.pt')}")
    if changed:
        say(f"changed in the page, so it's described again: {', '.join(changed)}")
        node('describe.js', page, write('eyes.json', eyes), at('about.json'), write('was.json', about), *champs); now_about = load(at('about.json'))
        for k in 'gear', 'button': was, new = about[k], now_about[k]; new.update(rows=was['rows'] | {name: row[:len(was['names'])] for name, row in new['rows'].items()}, names=was['names'])      # with the same numbers as before, or it wouldn't fit the network
if os.path.exists(at('was.json')): os.remove(at('was.json'))

def told(z, about):                                        # descriptions as numbers from about -1 to 1. scale: the largest one when the network first heard of it, and never changed after that
    out = {}
    for kind, names in ('gear', z.gear), ('button', z.buttons):
        o = about[kind]; t = torch.tensor([o['rows'][k] for k in names], dtype=torch.float32); scale = o.setdefault('scale', {})
        for i, k in enumerate(o['names']): scale.setdefault(k, max(t[:, i].abs().max().item(), 1e-3))
        out[kind] = (t / torch.tensor([scale[k] for k in o['names']])).clamp(-2, 2)
    return out
size = lambda eyes: Size(eyes, json.loads(node('inputs.js', write('eyes.json', eyes))))
if state:
    for k in 'gear', 'button': now_about[k]['scale'] = dict(about[k]['scale'])
z = size(now_eyes); bot, judge = Bot(z, told(z, now_about)).to(D), Judge(z, told(z, now_about)).to(D); per, IDS = 2 * z.team, z.ids
opt = torch.optim.Adam([{'params': bot.parameters()}, {'params': judge.parameters()}], lr=3e-4, eps=1e-5, fused=D == 'cuda')
n = {'seen': 0, 'learned': 0, 'copied': 0, 'updates': 0, 'tested': 0, 'version': 0, 'broken': 0, 'grown': 0}; pool, best, level, fresh, elder = {}, {'score': -1}, {}, None, None      # pool: how often we've beaten each older version lately. level: how well each champion did in the last test, and in his best
if growing:
    for net, key in (bot, 'bot'), (judge, 'judge'):
        ways = places(z, now_about, key == 'bot'), state['names'][key]; moved = grow({k: t.cpu() for k, t in net.state_dict().items()}, state[key], *ways); net.load_state_dict(moved)
        # the optimizer remembers how each weight has been moving. That moves along
        names = [k for k, _ in net.named_parameters()]; offset = 0 if key == 'bot' else len(list(bot.parameters())); old_names = state['order'][key]; old_offset = 0 if key == 'bot' else len(state['order']['bot']); memory = state['opt']['state']
        for what in 'exp_avg', 'exp_avg_sq':
            o = {k: memory[old_offset + i][what] for i, k in enumerate(old_names) if old_offset + i in memory}
            if o: o = grow({k: torch.zeros_like(p, device='cpu') for k, p in net.named_parameters()}, o, *ways)
            for i, k in enumerate(names):
                if k in o: opt.state.setdefault(list(net.parameters())[i], {'step': torch.tensor(float(n['updates'] or 1000), device=D)})[what] = o[k].to(D)
    fresh = {k: [x for x in now_eyes[k] if x not in eyes[k]] for k in ('who', 'gear', 'buttons')} | {'more': z.team > eyes['team'], 'changed': other(about['signs'], now_about['signs'])}; n.update(state['n'], grown=state['n']['learned'], copied=0, version=0, broken=0, tested=0)
    torch.save(bot.state_dict(), at('elder.pt')); a.copy = min(a.copy, 1.1e6 * len(fresh['who']))      # only a new champion begins as a copy of the scripted bot
    say(f"grown. New: {', '.join(fresh['who'] + fresh['gear'] + ['a place in the arena: ' + x for x in z.lands if x not in eyes.get('lands', [])]) or 'nothing'}{f', {z.team} on each side' if fresh['more'] else ''}. Gone: {', '.join([x for x in eyes['who'] + eyes['gear'] if x not in z.who + z.gear]) or 'nothing'}. Changed: {', '.join(fresh['changed']) or 'nothing'}")
elif state:
    bot.load_state_dict(state['bot']); judge.load_state_dict(state['judge']); opt.load_state_dict(state['opt']); n.update(state['n'])
    if first: n['version'] = n['broken'] = 0               # a copy starts with the skill of the one it comes from, but plays against that one only
    else: pool, best, level, fresh = {k: v for k, v in state['pool'].items() if os.path.exists(at('versions', k)) and os.path.getsize(at('versions', k)) == bot.floats().nbytes // 2}, state['best'], state['level'], state['fresh']; a.copy = state['copy']
    if fresh and not first: fresh['changed'] += changed
eyes, about = now_eyes, now_about
if a.check or a.toy or a.special: a.copy = 0                # these don't start with copying the scripted bots
if a.special: a.until = state.get('until') or n['learned'] + (10e6 if a.until == 1.8e9 else a.until)
if fresh:                                                  # after growing: the version from before, which this one shouldn't stray from in fights without anything new or changed
    elder = Bot(z, told(z, about)).to(D); elder.load_state_dict(torch.load(at('elder.pt'), map_location='cpu', weights_only=True)); elder.requires_grad_(False)
    news = {k: torch.tensor([i for i, x in enumerate(getattr(z, k)) if x in fresh[k] + fresh['changed']], device=D, dtype=torch.long) for k in ('who', 'gear')}; pupils = torch.tensor([z.who.index(x) for x in fresh['who']], device=D, dtype=torch.long)
own = [p for net in (bot, judge) for k, p in net.named_parameters() if k.endswith(('.own', 'eye.who', 'eye.land'))]
say(f"{'has grown' if growing else 'goes on' if state else 'starts'}: {z.CH} champions, {z.G} runes and items, {z.B} buttons, {sum(p.numel() for p in bot.parameters()) / 1e3:.0f}k weights, judge {sum(p.numel() for p in judge.parameters()) / 1e3:.0f}k, {z.row} numbers a decision, {n['learned'] / 1e6:.1f} million learned so far")

def save():
    with open(at('state.new'), 'wb') as whole:
        torch.save({'eyes': eyes, 'about': about, 'page': page, 'champs': champs, 'bot': bot.state_dict(), 'judge': judge.state_dict(), 'opt': opt.state_dict(), 'order': {'bot': [k for k, _ in bot.named_parameters()], 'judge': [k for k, _ in judge.named_parameters()]}, 'names': {'bot': places(z, about, True), 'judge': places(z, about, False)},
            'n': n, 'pool': pool, 'best': best, 'level': level, 'copy': a.copy, 'fresh': fresh, 'until': a.until if a.special else None}, whole)
        whole.flush(); os.fsync(whole.fileno())            # on the disk before it counts, or a power cut may leave a file full of zeros
    if os.path.exists(at('state.pt')): patient(os.replace, at('state.pt'), at('state.old.pt'))      # should the computer go off in the middle of this, one of them is whole
    patient(os.replace, at('state.new'), at('state.pt')); bot.floats().tofile(at('last.f32')); write('eyes.json', eyes)
    for name in set(os.listdir(at('versions'))) - pool.keys():      # not any earlier, or a run that goes on from here would miss their files
        try: os.remove(at('versions', name))
        except OSError: pass
def keep():                                                # an older version to play against. The newest ones stay, further back only every second, fourth ... one
    n['version'] += 1; name = str(n['version']); bot.floats().astype('<f2').tofile(at('versions', name)); pool[name] = .5
    ages = sorted(pool, key=int, reverse=True)
    for i in range(8, len(ages) - 1):
        if len(ages) > 32 and int(ages[i]) % 2 ** min(6, (i - 4) // 4): pool.pop(ages[i]); break
version = lambda name: np.fromfile(at('versions', name), '<f2').astype('<f4').tobytes()

# ---- the workers ----
now, CH = bot.floats().tobytes(), z.CH
def plan():                                                # what the fights should be like from here on: [the newest version, an older one, a scripted bot, both scripted]
    if a.special: return {'mix': [0, 1, 0, 0], 'who': [1] * CH, 'only': {'who': a.special[0], 'key': a.special[1], 'lv': int(a.special[2])}}
    news = {k: fresh[k] for k in ('who', 'gear')} if fresh else None
    if n['copied'] < a.copy: return {'mix': [0, 0, 0, 1], 'who': [k in news['who'] or .1 for k in z.who] if news else [1] * CH, 'only': None, 'fresh': news}
    share = [.75 / CH] * CH                                # three quarters evenly, the rest for the third of them who does worst. Who's got worse gets twice as much
    if level:
        weak = sorted(range(CH), key=lambda i: level[z.who[i]]['now'])[:max(1, CH // 3)]
        for i in weak: share[i] += .25 / len(weak)
        for i in range(CH): share[i] *= 2 if level[z.who[i]]['now'] < level[z.who[i]]['best'] - .05 else 1
    else: share = [1] * CH
    return {'mix': [.6, .25, .15, 0] if pool else [.85, 0, .15, 0], 'who': share, 'only': None, 'fresh': news}
def older():                                               # mostly the ones we lose to
    names = list(pool); return random.choices(names, [(1.05 - pool[k]) ** 2 for k in names])[0]

class Worker(threading.Thread):
    def __init__(s, no):
        super().__init__(daemon=True); s.no, s.jobs, s.slots, s.heard, s.testing = no, queue.Queue(), {}, time.time(), False
        s.p = subprocess.Popen(['node', os.path.join(HERE, 'worker.js')], stdin=subprocess.PIPE, stdout=subprocess.PIPE, creationflags=0x4000 if os.name == 'nt' and not a.hurry else 0)
        s.send({'file': os.path.abspath(page), 'champs': [os.path.abspath(c) for c in champs], 'eyes': eyes, 'side': a.side, 'versions': a.versions, 'T': a.T, 'seed': random.randrange(1 << 30), 'duos': a.duos, 'hurry': a.hurry}); s.start()
    def send(s, letter, *data): j = json.dumps(letter).encode(); s.p.stdin.write(struct.pack('<II', len(j), sum(map(len, data)))); s.p.stdin.write(j); [s.p.stdin.write(d) for d in data]; s.p.stdin.flush()
    def read(s):
        def full(k):
            b = bytearray(k); v = memoryview(b); got = 0
            while got < k:
                m = s.p.stdout.readinto(v[got:])
                if not m: raise EOFError(f'worker {s.no} is gone')
                got += m
            return b
        j, k = struct.unpack('<II', full(8)); letter, data = json.loads(full(j)), full(k); s.heard = time.time(); return letter, data
    def run(s):
        try:
            hello, _ = s.read(); assert (hello['ROW'], hello['ID'], hello['size'] * 4) == (z.row, IDS, len(now)), f"{hello} doesn't fit {z.row}, {IDS} and {len(now) // 4}"
            block = 0
            while True:
                while resting: s.heard = time.time(); time.sleep(.5)      # see mind()
                if not s.jobs.empty():                     # a test in between
                    job = s.jobs.get(); s.send({'test': job['test']}, *job['weights']); out = s.read()[0]
                    while 'testing' in out: out = s.read()[0]
                    s.testing = False; tests.put(out); continue
                load, data = [[0, 'now']], [now]
                if pool and (not s.slots or block % 16 == 0 or any(v not in pool for v in s.slots.values())):
                    for v in range(1, a.versions): s.slots[v] = older(); load.append([v, s.slots[v]]); data.append(version(s.slots[v]))
                began = time.time(); s.send({'play': True, 'plan': plan(), 'load': load}, *data); letter, out = s.read(); letter['took'] = time.time() - began; blocks.put((letter, out)); block += 1
        except Exception as e: blocks.put((s, e))
blocks, tests, waiting, deaths = queue.Queue(maxsize=2 * a.workers), queue.Queue(), collections.deque(), collections.deque(maxlen=20)
def rest(seconds):                                         # there may be too little memory for a while, because of other programs
    until = time.time() + seconds
    while time.time() < until and not enough(): time.sleep(1)
def hire(no):
    while True:
        try: return Worker(no)
        except OSError as e: say(f"worker {no} can't start: {e!r}"); rest(60)
        if enough(): return crew[no]
resting, low, calm, spoke, trimmed = False, math.inf, 0, 0, 0
def mind():                                                # other programs need the memory: nobody plays until there's enough again. Everything stays as it is, only the memory goes back
    global resting, low, calm, spoke, trimmed, saved, seen0, learned0, told_, busy
    t, mb = time.time(), free()
    if not resting:
        low = math.inf if mb >= a.room else min(low, t)
        if t - low > 10: resting, calm, spoke, trimmed = True, t, t, 0; save(); saved = t; say(f"waiting, only {mb} MB of memory are free. Saved after {n['learned'] / 1e6:.2f} million")
    elif mb < a.room + 1000: calm = t                      # about what it takes itself
    elif t - calm > 30: resting, low = False, math.inf; seen0, learned0, told_, busy = n['seen'], n['learned'], t, 0; say(f'going on, {mb} MB of memory are free')
    if resting and t - spoke > 600: spoke = t; say(f'still waiting, {mb} MB of memory are free')
    if t - trimmed > (20 if resting else min(300, max(20, t - began))): trimmed = t; give_back(*(w.p for w in crew))
def take(wait):                                            # one more block, if there is one within that many seconds. Looks after the workers and the memory on the way
    mind()
    for w in crew:
        if time.time() - w.heard > 1200: say(f'worker {w.no} has said nothing for 20 minutes'); w.heard = time.time(); w.p.kill()
    try: x, data = blocks.get(timeout=wait)
    except queue.Empty: return
    if isinstance(x, Worker):
        say(f'worker {x.no} stopped: {data!r}'); deaths.append(time.time())
        if len(deaths) == 20 and deaths[-1] - deaths[0] < 1800:
            if n['seen'] == seen_first: raise data         # it has never worked
            say('so many have stopped that this waits for ten minutes'); deaths.clear(); rest(600)
        if x.testing: tests.put(None)
        x.p.kill(); crew[x.no] = hire(x.no)
    else: broken(x['errors']); waiting.append((x, data))
def broken(errors):
    n['broken'] += len(errors)
    with open(at('errors.jsonl'), 'a', encoding='utf8') as f: f.writelines(json.dumps(e) + '\n' for e in errors)

def unpack(data):
    N, o, out = per * a.side, 0, {}; T1 = a.T + 1
    for k, kind, m, *more in [('x', '<f4', T1 * N * z.row, z.row), ('ids', '<u2', T1 * N * IDS, IDS), ('kind', 'u1', a.T * N), ('aim', 'u1', a.T * N), ('marks', 'u1', a.T * N), ('logp', '<f4', a.T * N), ('gain', '<f4', a.T * N), ('over', 'u1', a.T * N)]:
        v = np.frombuffer(data, kind, m, o); o += v.nbytes; v = v.astype('<i4') if kind == '<u2' else v; out[k] = torch.from_numpy(v.copy() if not v.flags.writeable else v).to(D, non_blocking=True).reshape(-1, N, *more)
    assert o == len(data); return out

# ---- learning ----
kinds, fights, work = collections.defaultdict(lambda: [0, 0, 0]), collections.deque(maxlen=4000), collections.deque(maxlen=20 * a.workers)
def count(results):                                        # how often does the newest version win against older ones and the scripted bots?
    for f in results:
        fights.append(f)
        for side in 0, 1:
            mine, theirs = ({k[2] for k in f['all'] if (k[3] == side) == us} for us in (True, False))
            if mine != {'now'} or 'now' in theirs or not f['same']: continue
            r = kinds['hard' if 'hard' in theirs else 'older']; r[0] += f['won'] == side; r[1] += f['won'] < 0; r[2] += 1
            for k in theirs & pool.keys(): pool[k] += .05 * ((f['won'] == side) + .5 * (f['won'] < 0) - pool[k])

REST = torch.tensor([[m for m in range(per) if m != k] for k in range(per)], device=D)
def chances(net, r, c, k, aim, marks):                     # the logarithms of how likely every choice was, and every aim
    lp = F.log_softmax(net(r, c), 1); e = (k - z.WALKS).clamp(min=0); la = net.aims(e, r.n.gather(1, e[:, None])[:, 0])
    return lp, F.log_softmax(torch.where((marks[:, None] & 2 > 0) | (torch.arange(z.AIMS, device=D) < z.SPOTS), la, -1e9), 1)
far_off = lambda p, q: (p.exp() * (p.clamp(min=-30) - q.clamp(min=-30))).sum(1)
def known_only(ids):                                       # rows without anything new or changed, for anybody in the fight, and without more fighters than it knew
    n_, names = len(ids), lambda t, kind: ~torch.isin(t.reshape(len(t), -1), news[kind]).any(1); r = ids[:, 2 + WORN:2 + WORN + z.places * (1 + WORN + z.HAND)].reshape(n_, z.places, -1)
    old = names(ids[:, 0], 'who') & names(ids[:, 2:2 + WORN], 'gear') & names(r[:, :, 0], 'who') & names(r[:, :, 1:1 + WORN], 'gear')
    return old & (r[:, 1:, 0] == NONE).all(1) if fresh['more'] else old
def study(rows):                                           # one iteration: rows are blocks of [T, fighters]
    copying = n['copied'] < a.copy
    X, ids = torch.stack([r['x'] for r in rows]), torch.stack([r['ids'] for r in rows]).long(); B, T1, N, _ = X.shape; T = T1 - 1
    X, ids = X.reshape(-1, z.row), ids.reshape(-1, IDS); every = torch.arange(len(X), device=D); others = (every - every % per)[:, None] + REST[every % per]; side = ids[:, 1]
    with torch.no_grad():
        h = torch.cat([judge.eye(Rows(z, X[i:i + 8192], ids[i:i + 8192]))[0] for i in range(0, len(X), 8192)]); V = torch.cat([judge(h[i], h[others[i]], side[i], side[others[i]]) for i in every.split(8192)]).reshape(B, T1, N)
        get = lambda k: torch.stack([r[k] for r in rows]); kind, over = get('kind').long(), get('over').float(); good = torch.zeros_like(over); run = torch.zeros(B, N, device=D)
        gain = .1 * (kind == z.WALKS) if a.toy else get('gain')
        for t in reversed(range(T)):
            on = 1 - over[:, t]; run = gain[:, t] + GAMMA * V[:, t + 1] * on - V[:, t] + GAMMA * LAMBDA * on * run; good[:, t] = run
        back = (good + V[:, :T]).reshape(-1); good = good.reshape(-1)
    where = (torch.arange(B, device=D)[:, None, None] * T1 + torch.arange(T, device=D)[None, :, None]) * N + torch.arange(N, device=D)      # the place in X of every decision
    where = where.reshape(-1); aim, marks, old = (get(k).reshape(-1) for k in ('aim', 'marks', 'logp')); kind, aim, marks = kind.reshape(-1), aim.long(), marks.long()
    can = torch.cat([torch.ones(len(X), z.WALKS, dtype=torch.long, device=D), ids[:, -4 * z.list:].reshape(-1, z.list, 4)[:, :, 3] == 1], 1)
    counts = (marks & 1 > 0) & ((marks & 8 > 0) if copying else (marks & 24 == 0)) & (can[where].gather(1, kind[:, None])[:, 0] > 0)
    use = counts.nonzero()[:, 0]; me = ids[where[use], 0]
    mine = [use[me == c] for c in range(CH)]; c = torch.tensor([i for i in range(CH) if len(mine[i])], device=D); each = a.each * CH // len(c)
    p = max(1, (n['learned'] - n['grown']) / 50e6); lr = 3e-4 * max(1 / 3, p ** -.307); warmth = max(.002, .01 * p ** -.449)      # both fall with the logarithm, to a third and a fifth by 1.8 billion
    for g in opt.param_groups: g['lr'] = lr
    sums = collections.defaultdict(float); m = 0
    for turn in range(PASSES):
        order = [torch.cat([l[torch.randperm(len(l), device=D)] for _ in range(math.ceil(each * a.batches / len(l)))]) if len(l) else l for l in mine]
        for k in range(a.batches):
            i = torch.cat([order[j][k * each:(k + 1) * each] for j in c.tolist()]); w = where[i]; r = Rows(z, X[w], ids[w])
            lp, la = chances(bot, r, c, kind[i], aim[i], marks[i]); aimed = marks[i] & 4 > 0
            new = lp.gather(1, kind[i, None])[:, 0] + aimed * la.gather(1, aim[i, None])[:, 0]; spare = -(lp.exp() * lp.clamp(min=-30)).sum(1) - aimed * (la.exp() * la.clamp(min=-30)).sum(1)
            if a.check: far = (new - old[i]).abs(); say(f'{len(i)} decisions, {len(use)} different ones: the logarithms of their chances differ by {far.max():.1e} at most, {far.mean():.1e} on average, from {old[i].min():.1f} to {old[i].max():.1f}'); raise KeyboardInterrupt
            o = others[w].reshape(-1); u = torch.cat([w, o]); h = judge.eye(Rows(z, X[u], ids[u]))[0]; v = judge(h[:len(w)], h[len(w):].reshape(len(w), per - 1, -1), side[w], side[others[w]]); wrong = (v - back[i]).pow(2).mean()
            if copying: weight = torch.isin(ids[w, 0], pupils).float() if fresh else torch.ones_like(new); gainful = -(new * weight).sum() / weight.sum().clamp(min=1)
            else:
                adv = good[i]; adv = (adv - adv.mean()) / (adv.std() + 1e-6); ratio = (new - old[i]).exp(); gainful = -torch.min(ratio * adv, ratio.clamp(1 - CLIP, 1 + CLIP) * adv).mean() - warmth * spare.mean()
                sums['far'] += (ratio - 1 - (new - old[i])).mean().item(); sums['cut'] += ((ratio - 1).abs() > CLIP).float().mean().item()
            if elder:                                      # don't stray from what was good before, less and less strictly
                with torch.no_grad(): was, was_aim = chances(elder, r, c, kind[i], aim[i], marks[i]); same = known_only(ids[w]).float()
                stray = ((far_off(was, lp) + aimed * far_off(was_aim, la)) * same).sum() / same.sum().clamp(min=1); gainful = gainful + LOYAL * max(.1, 1 - (n['learned'] - n['grown']) / 100e6) * stray; sums['stray'] += stray.item()
            opt.zero_grad(set_to_none=True); (gainful + .5 * wrong).backward()
            far = nn.utils.clip_grad_norm_(bot.parameters(), .5) + nn.utils.clip_grad_norm_(judge.parameters(), 1.)
            if not torch.isfinite(far): raise ArithmeticError('the learning has come to something that is not a number. Go on from state.old.pt')
            opt.step(); m += 1; n['updates'] += 1
            with torch.no_grad(): torch._foreach_mul_(own, 1 - lr * PULL)
            for key, val in ('loss', gainful), ('spare', spare.mean()), ('judge', 1 - wrong / (back[i].var() + 1e-6)): sums[key] += val.item()
            if copying: sums['right'] += (lp.argmax(1) == kind[i]).float().mean().item()
        if not copying and sums['far'] / m > .05: break    # far enough from the version that played these
    k = len(use); n['learned'] += k; n['seen'] += B * T * N; n['copied'] += (int(torch.isin(me, pupils).sum()) if fresh else k) if copying else 0
    return {key: v / m for key, v in sums.items()} | ({'attacks': (kind[use] == z.WALKS).float().mean().item()} if a.toy else {}) | {'lr': lr, 'copying': copying, 'fewest': min(len(l) for l in mine if len(l))}

def compare(job, weights):                                 # a test by all workers together. Returns {champion: {'all' or keystone: [wins, fights, undecided]}}, or None if it had to stop
    for w in crew: w.testing = True; w.jobs.put({'test': job, 'weights': weights})
    out = collections.defaultdict(lambda: collections.defaultdict(lambda: [0, 0, 0])); got = 0
    while got < len(crew):
        if enough(): return None
        take(.2)
        try: r = tests.get_nowait()
        except queue.Empty: continue
        got += 1
        if r is None: continue                             # that worker died
        broken(r['errors'])
        for c, l in r['who'].items():
            for key, v in l.items(): out[c][key] = [p + q for p, q in zip(out[c][key], v)]
    return out
def test():                                                # each champion against the scripted bot in pairs, with gear, by the version we have now
    t = time.time(); weights, pairs = bot.floats().tobytes(), math.ceil(a.fights / 2 / a.workers); out = compare({'pairs': pairs, 'bots': [0, 'hard'], 'who': z.who, 'gear': 'meet'}, [weights])
    if out is None: return
    n['tested'] = n['learned']
    if len(out) < CH: return say('no result of the test, too much of it broke off')
    rate = {c: v['all'][0] / v['all'][1] for c, v in out.items()}; mean = sum(rate.values()) / len(rate); late = sum(v['all'][2] for v in out.values()) / sum(v['all'][1] for v in out.values())
    for c in z.who: level[c] = {'now': rate[c], 'best': max(rate[c], level.get(c, {}).get('best', 0)), 'keys': {k: v for k, v in out[c].items() if k != 'all'}}
    say(f"TEST after {n['learned'] / 1e6:.3g} million: {mean:.1%} in pairs against hard, {a.fights} fights each, undecided {late:.1%}, {time.time() - t:.0f} s |", '  '.join(f'{c} {rate[c]:.0%}' for c in z.who))
    if elder:                                              # and is it still as good at what it could do before?
        old = [c for c in z.who if c not in fresh['who']]; out = compare({'pairs': pairs, 'bots': [0, 1], 'who': old, 'foes': old, 'gear': 'meet', 'without': fresh['gear']}, [weights, elder.floats().tobytes()])
        if out: l = [v['all'] for v in out.values()]; k = sum(v[1] for v in l); say(f"  without anything new, against the version it came from: {sum(v[0] + v[2] / 2 for v in l) / k:.1%} (+-{.5 / math.sqrt(k):.1%}), so {'no worse' if sum(v[0] + v[2] / 2 for v in l) / k > .5 - 1 / math.sqrt(k) else 'WORSE'} than before")
    with open(at('tests.jsonl'), 'a', encoding='utf8') as f: f.write(json.dumps({'learned': n['learned'], 'mean': mean, 'late': late, 'level': level}) + '\n')
    if mean > best['score']: best.update(score=mean, learned=n['learned']); bot.floats().tofile(at('best.f32'))

rows = []
if a.special and first: keep()
if growing: save()
seen_first = n['seen']; began, saved, told_, kept, seen0, busy, learned0 = time.time(), time.time(), time.time(), n['learned'], n['seen'], 0, n['learned']; last = {}
enough = lambda: time.time() - began > a.minutes * 60 or os.path.exists(at('stop')) or os.path.exists(at('stop.txt'))      # Explorer likes to call it stop.txt
crew = [Worker(i) for i in range(a.workers)]
try:
    while n['learned'] < a.until and not enough():
        if not waiting: take(5)
        if not waiting: continue
        x, data = waiting.popleft(); count(x['results']); work.append((x['spent'], x['took']))
        try:
            rows.append(unpack(data)); ready = sum(int(((r['marks'] & 1 > 0) & ((r['marks'] & 8 > 0) if n['copied'] < a.copy else (r['marks'] & 24 == 0))).sum()) for r in rows)
            if ready < a.each * a.batches * CH * (.5 if a.special else 1) and not a.check: continue
            t = time.time(); last = study(rows); busy += time.time() - t
        except torch.OutOfMemoryError: rows = []; torch.cuda.empty_cache(); say('the card is full, going on in a minute'); time.sleep(60); continue
        rows = []; now = bot.floats().tobytes()
        if n['copied'] >= a.copy and n['learned'] - kept > 5e6 and not a.special: keep(); kept = n['learned']
        if time.time() - told_ > a.tell:
            passed = time.time() - told_; speed, share, rate = (n['seen'] - seen0) / passed, busy / passed, (n['learned'] - learned0) / max(busy, 1e-3); seen0, learned0, told_, busy = n['seen'], n['learned'], time.time(), 0; r = {k: f'{v[0] / max(1, v[2]):.0%} of {v[2]}' for k, v in kinds.items()}; kinds.clear(); did = len(work) * a.T * per * a.side
            say(f"{n['learned'] / 1e6:.2f} million learned, {speed / 1e3:.1f}k decisions a second, {sum(s for s, _ in work) / did * 1e6:.0f} us of processor time each, a worker gets {sum(s for s, _ in work) / sum(t for _, t in work):.0%} of a thread. Learning takes {share:.0%} of the time, {rate / 1e3:.0f}k decisions a second |", ' '.join(f'{k} {v:.4g}' if isinstance(v, float) else f'{k} {v}' for k, v in last.items()), '| won', r, f"| undecided {sum(f['won'] < 0 for f in fights) / max(1, len(fights)):.1%}, {sum(f['t'] for f in fights) / max(1, len(fights)):.0f} s a fight" + (f", {n['broken']} fights broke off, see errors.jsonl" if n['broken'] else ''))
        if n['copied'] >= a.copy and (not n['tested'] or n['learned'] - n['tested'] > a.test) and not (a.special or a.duos or a.toy): test()      # the first one as soon as the copying is over
        if time.time() - saved > a.save * 60: save(); saved = time.time()
except KeyboardInterrupt: say('stopped by hand')
finally:
    for w in crew: w.p.kill()
    save(); say(f"saved after {n['learned'] / 1e6:.2f} million, {(time.time() - began) / 60:.1f} minutes")
