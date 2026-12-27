# Trains the bots. Workers (worker.js) play the real game. This decides for everybody in it on the graphics card (decide.py), and learns from what comes of it there as well. README.md says how to use it.
#   learn.py --run runs/main --page ../index.html [--workers 4] [--until 300e6] [--minutes 30]        starts, or goes on where that run was
#   learn.py --run runs/next --grow runs/main/state.pt --page ../index.html [--team 2]                a new run that knows what the other one knew, and learns what's new in the page
# To stop it: make a file called "stop" in the run's folder, or press Ctrl+C. Either way it saves first.
# A fight in which the game itself fails is written to errors.jsonl and left out. A worker that dies or hangs is started again.
#   --test 1.1e6                 a test whenever everybody has learned from so many more decisions on average. With more champions it takes longer, so it comes less often
#   --hurry                      at normal priority, for a short try while other programs are running. Otherwise it gives way to everything
#   --room 2000                  MB of memory that other programs should always have. When less is free it saves, waits and gives nearly all of its own back, and goes on by itself later
#   --champs a.js b.js          champions that aren't in the page yet
#   --toy                        the only reward is .1 for every order to attack: does it learn to do nothing else? Shows within minutes whether the learning works
#   --check                      do the network in play.js, which is also the page's, and this one come to the same chances? One block, then it stops
#   --side 126 --groups 3        how many fights a worker plays, and in how many groups. While some of them wait for the card, it goes on with the others
#   --duos                       made-up fights of two against two, see duos.js. Only with a network that has --team 2
#   --special zed electrocute 9 --from runs/main/state.pt        a copy practises one set-up for 10 million decisions, against the version it came from.
#                                afterwards: node test.js versus --weights runs/<this one>/last.f32 --other runs/main/last.f32 --only zed:electrocute:9 --page ../index.html
# In the run's folder: state.pt (everything), last.f32 and best.f32 (weights for test.js and fit.js), eyes.json, about.json (descriptions), log.txt, tests.jsonl, errors.jsonl, versions/ (older ones to play against)
import argparse, collections, ctypes, hashlib, json, math, os, queue, random, re, shutil, struct, subprocess, sys, threading, time
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
try:                                                        # let the processor sleep while it waits for the card, instead of asking all the time. This has to come before the card is first used
    cu = ctypes.WinDLL('nvcuda.dll') if os.name == 'nt' else ctypes.CDLL('libcuda.so.1'); cu.cuInit(0); cu.cuDevicePrimaryCtxSetFlags_v2(0, 4)
except (OSError, AttributeError): pass
import numpy as np, torch
from net import Size, Bot, Judge, after, places, grow, alike, narrower, carry
from decide import Decider
from study import Study

a = argparse.ArgumentParser()
a.add_argument('--run', required=True); a.add_argument('--page'); a.add_argument('--champs', nargs='*', default=[]); a.add_argument('--eyes'); a.add_argument('--about'); a.add_argument('--grow'); a.add_argument('--team', type=int)
a.add_argument('--workers', type=int, default=4); a.add_argument('--side', type=int); a.add_argument('--groups', type=int, default=3); a.add_argument('--versions', type=int, default=4); a.add_argument('--T', type=int, default=64)
a.add_argument('--until', type=float, default=1.8e9); a.add_argument('--minutes', type=float, default=1e9); a.add_argument('--copy', type=float, default=20e6); a.add_argument('--each', type=int, default=1024); a.add_argument('--batches', type=int, default=4)
a.add_argument('--test', type=float, default=1.1e6); a.add_argument('--fights', type=int, default=300); a.add_argument('--save', type=float, default=10); a.add_argument('--tell', type=float, default=60); a.add_argument('--device', default='cuda'); a.add_argument('--room', type=int, default=1500)
a.add_argument('--special', nargs=3); a.add_argument('--from', dest='start'); a.add_argument('--check', action='store_true'); a.add_argument('--toy', action='store_true'); a.add_argument('--duos', action='store_true'); a.add_argument('--hurry', action='store_true')
a = a.parse_args()
D = a.device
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

give_back()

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
    else: say(node('describe.js', page, at('eyes.json'), at('about.json'), write('was.json', about) if state else '-', state['page'] if state and state['page'] != page and os.path.exists(state['page']) else '-', *champs).splitlines()[0])
    now_eyes, now_about = load(at('eyes.json')), load(at('about.json'))
else:                                                      # has the page changed since?
    now_eyes, now_about = eyes, about; signs = json.loads(node('describe.js', 'signs', page, *champs)); changed = other(about['signs'], signs)
    gone, more = [k for i in BOTH for k in eyes[i] if k not in signs[i]], [k for i in BOTH for k in signs[i] if k not in eyes[i]]
    if set(gone) & set(eyes['who']): raise SystemExit(f"{', '.join(gone)}: not in the page any more. Start a new run with --grow {at('state.pt')}")
    if gone or more: say(f"the page has changed. New: {', '.join(more) or '-'}. Gone: {', '.join(gone) or '-'}. This run goes on with what it knows. To learn what's new, start another one with --grow {at('state.pt')}")
    if changed:
        say(f"changed in the page, so it's described again: {', '.join(changed)}")
        node('describe.js', page, write('eyes.json', eyes), at('about.json'), write('was.json', about), '-', *champs); now_about = load(at('about.json'))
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
YOUNG, COPY, LOYAL = 10e6, .3e6, 100e6                     # a champion is young until it has learned from so many decisions of its own. Before that it copies its scripted bot, so many decisions. The version from before growing counts less and less until the new ones are grown up, or after that many of everybody's if there are only new things
REWARD, SETTLE = 2, 4e6                                     # REWARD: goes up by one whenever the reward in worker.js changes. Then for SETTLE decisions only the judge learns, because what it knows is about the old one. 1 was half the damage and health, and 1 for winning
n = {'seen': 0, 'learned': 0, 'copied': 0, 'updates': 0, 'tested': 0, 'version': 0, 'broken': 0, 'grown': 0, 'settle': 0}; pool, knew, own, best, level, fresh, elder = {}, {}, {}, {'score': -1}, {}, None, None      # pool: how often we've beaten each older version lately. knew: how many champions it knows, if that isn't all of them. own: how many decisions of its own each champion has learned from. level: how well it did in the last test, and in its best
if growing:
    for l in state['names'].values():                      # before 27 December 2026 the same effect had the same name on him and on me, and since Sylas takes the others' R there are some that can be on both
        if not any(k.endswith(' on me') for own in l['eye.his'][1] for k in own): l['eye.his'][1] = [own[:eyes['traits']] + [k if k == '-' else k + ' on me' for k in own[eyes['traits']:]] for own in l['eye.his'][1]]
    for net, key in (bot, 'bot'), (judge, 'judge'):
        ways = places(z, now_about, key == 'bot'), state['names'][key]; net.load_state_dict(grow({k: t.cpu() for k, t in net.state_dict().items()}, state[key], *ways)); alike(net, z, eyes['buttons'])
        # the optimizer remembers how each weight has been moving. That moves along. For new units in a hidden layer it's what is usual there, or they would be three times as fast as the rest
        memory, first_ = state['opt']['state'], 0 if key == 'bot' else len(state['order']['bot'])
        for what in 'exp_avg', 'exp_avg_sq':
            o = {k: memory[first_ + i][what] for i, k in enumerate(state['order'][key]) if first_ + i in memory}
            o = grow({k: torch.full_like(p, o[k].mean().item() if what == 'exp_avg_sq' else 0., device='cpu') for k, p in net.named_parameters() if k in o}, o, *ways, quiet=False)
            for k, p in net.named_parameters():
                if k in o: opt.state.setdefault(p, {'step': torch.tensor(float(state['n']['updates']), device=D)})[what] = o[k].to(D)
    # the older versions come along, too. They only play champions that they know
    was, said, there = narrower(size(eyes).parts, *(len(state['bot'][f'eye.{k}.bias']) for k in ('wide', 'deep'))), state['names']['bot'], os.path.join(os.path.dirname(os.path.abspath(source)), 'versions')
    was |= {k: (said[f'eye.{k}.weight'][1], *was[k][1:]) for k in ('press', 'site', 'sheet', 'side', 'wide')} | {f'{k} {x}': (l, *was[f'{k} {x}'][1:]) for k in ('mine', 'his', 'on') for x, l in zip(eyes['who'], said['eye.' + k][1])}      # inputs.js may name more things by now than they looked at
    for k in state['pool']:
        try: carry(np.fromfile(os.path.join(there, k), '<f2'), was, z.parts).tofile(at('versions', k)); pool[k] = state['pool'][k]; knew[k] = state.get('knew', {}).get(k, len(eyes['who']))
        except (OSError, ValueError) as e: say(f'version {k} stays behind: {e}')
    own = state.get('own') or dict.fromkeys(eyes['who'], state['n']['learned'] / len(eyes['who'])); level = {k: v | {'best': v['now']} for k, v in state['level'].items() if k in z.who}
    fresh = {k: [x for x in now_eyes[k] if x not in eyes[k]] for k in ('who', 'gear', 'buttons')} | {'more': z.team > eyes['team'], 'changed': [k for k in other(about['signs'], now_about['signs']) if k not in now_about.get('same', [])]}; n.update(state['n'], grown=state['n']['learned'], copied=0, broken=0, tested=0)
    torch.save(bot.state_dict(), at('elder.pt')); a.copy = min(a.copy, COPY * len(fresh['who']))      # only a new champion begins as a copy of the scripted bot
    say(f"grown. New: {', '.join(fresh['who'] + fresh['gear'] + ['a place in the arena: ' + x for x in z.lands if x not in eyes.get('lands', [])]) or 'nothing'}{f', {z.team} on each side' if fresh['more'] else ''}. Gone: {', '.join([x for x in eyes['who'] + eyes['gear'] if x not in z.who + z.gear]) or 'nothing'}. Changed: {', '.join(fresh['changed']) or 'nothing'}")
elif state:
    bot.load_state_dict(state['bot']); judge.load_state_dict(state['judge']); opt.load_state_dict(state['opt']); n.update(state['n'])
    if first: n['version'] = n['broken'] = 0               # a copy starts with the skill of the one it comes from, but plays against that one only
    else: pool, best, level, fresh = {k: v for k, v in state['pool'].items() if os.path.exists(at('versions', k)) and os.path.getsize(at('versions', k)) == bot.floats().nbytes // 2}, state['best'], state['level'], state['fresh']; knew = state.get('knew', {}); a.copy = state['copy']
    own = state.get('own') or dict.fromkeys(z.who, n['learned'] / z.CH)
    if fresh and not first: fresh['changed'] += changed
if state and state['n'].get('reward', 1) != REWARD: n['settle'] = SETTLE; say(f'the reward has changed, so the judge learns alone for {SETTLE / 1e6:.0f} million decisions')
n['reward'] = REWARD; eyes, about = now_eyes, now_about
if a.check or a.toy or a.special: a.copy = 0                # these don't start with copying the scripted bots
if a.special: a.until = state.get('until') or n['learned'] + (10e6 if a.until == 1.8e9 else a.until)
if fresh:                                                  # after growing: the version from before, which this one shouldn't stray from in fights without anything new or changed, or anybody who had come shortly before and was still young
    elder = Bot(z, told(z, about)).to(D); elder.load_state_dict(torch.load(at('elder.pt'), map_location='cpu', weights_only=True)); elder.requires_grad_(False)
    news = [{k: torch.tensor([i for i, x in enumerate(getattr(z, k)) if x in fresh[k] or not copying and (x in fresh['changed'] or k == 'who' and own.get(x, 0) < YOUNG)], device=D, dtype=torch.long) for k in ('who', 'gear')} for copying in (False, True)]      # as long as it only copies, nobody else has anything to learn, young or not
    pupils = torch.tensor([z.who.index(x) for x in fresh['who']], device=D, dtype=torch.long)
say(f"{'has grown' if growing else 'goes on' if state else 'starts'}: {z.CH} champions, {z.G} runes and items, {z.B} buttons, {sum(p.numel() for p in bot.parameters()) / 1e3:.0f}k weights, judge {sum(p.numel() for p in judge.parameters()) / 1e3:.0f}k, {z.row} numbers a decision, {n['learned'] / 1e6:.1f} million learned so far")

def save():
    with open(at('state.new'), 'wb') as whole:
        torch.save({'eyes': eyes, 'about': about, 'page': page, 'champs': champs, 'bot': bot.state_dict(), 'judge': judge.state_dict(), 'opt': desk.memory(), 'order': {'bot': [k for k, _ in bot.named_parameters()], 'judge': [k for k, _ in judge.named_parameters()]}, 'names': {'bot': places(z, about, True), 'judge': places(z, about, False)},
            'n': n, 'pool': pool, 'knew': knew, 'own': own, 'best': best, 'level': level, 'copy': a.copy, 'fresh': fresh, 'until': a.until if a.special else None}, whole)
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
        if len(ages) > 32 and int(ages[i]) % 2 ** min(6, (i - 4) // 4): pool.pop(ages[i]); knew.pop(ages[i], None); break

# ---- what the fights should be like ----
CH, V = z.CH, (a.versions - 1) * a.workers; slots = ['now'] + ['-'] * V      # which older versions are playing at the moment. All workers share them
if a.check: a.groups = 1
a.side = a.side or min(192, max(48, 512 // a.workers)) // z.team // a.groups * a.groups; MANY = per * a.side // a.groups; row = after(z); LIFE = 1024 * per * a.side * a.workers // max(V, 1); turned = n['seen'] // LIFE      # MANY: fighters in a group. LIFE: every so many decisions one of the older versions is replaced, so each one stays for about 1,000 decisions of a fight
if a.side % a.groups: raise SystemExit('--side has to be a multiple of --groups')
def times():                                               # a young champion among older ones has twice as many fights and twice as many places in what's learned from. While it copies, it has nearly all of them
    young = [own.get(k, 0) < YOUNG for k in z.who]; copying = fresh and n['copied'] < a.copy; return [4 if copying and k in fresh['who'] else 2 if y and not (copying or all(young)) else 1 for k, y in zip(z.who, young)]
def loyal(): return max(0, 1 - (sum(own.get(k, 0) for k in fresh['who']) / len(fresh['who']) / YOUNG if fresh['who'] else (n['learned'] - n['grown']) / LOYAL)) if elder else 0      # how much the version from before growing still counts, from 1 to 0
def plan():                                                # what the fights should be like from here on: against [the newest version, an older one, a scripted bot, both scripted]. Scripted bots are only there to be copied by new champions, and for the tests. Then how likely each champion is to be in one, and to be the other one
    if a.special: return {'mix': [0, 1, 0, 0], 'who': [1] * CH, 'foes': [1] * CH, 'only': {'who': a.special[0], 'key': a.special[1], 'lv': int(a.special[2])}}
    many, gear = times(), fresh['gear'] if fresh else []
    if n['copied'] < a.copy: return {'mix': [.2 if elder else 0, 0, 0, 1], 'who': [k in fresh['who'] or .1 for k in z.who] if fresh else many, 'foes': [1] * CH, 'only': None, 'gear': gear} | ({'old': [k not in fresh['who'] for k in z.who]} if elder else {})
    share = [.75 * m / sum(many) for m in many]            # three quarters by that, the rest for the third of them who does worst. Who's got worse gets twice as much
    if level:
        now, top = ([level.get(k, {what: 0})[what] for k in z.who] for what in ('now', 'best')); weak = sorted(range(CH), key=lambda i: now[i])[:max(1, CH // 3)]
        for i in weak: share[i] += .25 / len(weak)
        share = [s * (1 + (now[i] < top[i] - .05)) for i, s in enumerate(share)]
    return {'mix': [.6, .4, 0, 0] if pool else [1, 0, 0, 0], 'who': share, 'foes': many, 'only': None, 'gear': gear}
def playing(): return {'names': slots, 'knows': [knew.get(k, CH) for k in slots]}
def older():                                               # mostly the ones we lose to
    names = list(pool); return random.choices(names, [(1.05 - pool[k]) ** 2 for k in names])[0]

# ---- the workers play, and the network decides for all of them together. That has a thread of its own and goes on while this one is learning ----
def same():                                                # the workers play a faster version of the game, see fast.js. Are its fights still the page's, to the last digit? That takes a minute, so it's only asked when something has changed
    code = ''
    for name in [page, *champs] + [os.path.join(HERE, k) for k in ('world.js', 'fast.js', 'alike.js')]:
        with open(name, encoding='utf8') as f: code += re.sub('<script id="weights">.*?</script>', '', f.read(), flags=re.S)
    sign = hashlib.md5(code.encode()).hexdigest(); known = load(at('fast.json')) if os.path.exists(at('fast.json')) else {}
    if known.get('sign') != sign:
        say('the game has changed since it was last compared to its faster version, so that comes first'); r = subprocess.run(['node', os.path.join(HERE, 'check.js'), 'copies', page, *champs], stdout=subprocess.PIPE, stderr=subprocess.STDOUT, encoding='utf8')
        if 'exactly like the page' not in r.stdout: say(f'that broke off, so everybody plays the slower version this time: {r.stdout[-300:]!r}'); return False      # for lack of memory for example. The next start asks again
        known = {'sign': sign, 'same': not r.returncode, 'says': r.stdout[-3000:]}; write('fast.json', known)
    if not known['same']: say('the faster version in fast.js and alike.js plays other fights than the page, see fast.json. So everybody plays the slower one until that has been put right')
    return known['same']
slow = not same()
inbox, post, made, work, tests, deaths, over = queue.SimpleQueue(), queue.SimpleQueue(), collections.deque(), collections.deque(), collections.deque(), collections.deque(maxlen=20), threading.Event()      # inbox: groups that wait for a decision, and workers that are gone. post: letters. made: blocks to learn from. work: how long every message took
need = 1 if a.check else a.each * a.batches * CH * (.5 if a.special else 1)      # so many decisions that count, then there's something to learn
GROUPS = a.groups * a.workers; BLOCKS = GROUPS + 2 * math.ceil(need / (.7 * a.T * MANY)); spare = collections.deque(range(BLOCKS))      # a block: T decisions of a group, and what they saw afterwards. The card has room for so many, enough for two lessons. The spare ones are free at the moment
HEAD, NOBODY = struct.Struct('<IId4I'), 0xffffffff
def pipe(room):                                            # those from subprocess hold 4 kB on Windows, so both sides would have to take turns 50 times for every message
    if os.name != 'nt': return os.pipe()
    import _winapi, msvcrt; return [msvcrt.open_osfhandle(h, 0) for h in _winapi.CreatePipe(None, room)]
class Group:                                               # fights that go on together. sent: what the worker says about them, seen: the same for numpy. count: how many decisions in there one can learn from, how many one can copy, how many rows wait for an older version. block: where T decisions are collected, t: how many there are. use: how many of them count, with and without copying
    def __init__(s, worker, no): s.worker, s.no, s.block, s.t, s.use, s.count, s.sent = worker, no, None, -(a.T * (worker.no * a.groups + no) // GROUPS), [0, 0], (0, 0, 0), torch.empty(MANY, row.width, dtype=torch.int32, pin_memory=D == 'cuda'); s.seen = s.sent.numpy()      # not all of them begin their first block at once, so there's something new to learn from all the time
class Worker(threading.Thread):                            # the thread reads what it sends
    def __init__(s, no):
        super().__init__(daemon=True); s.no = no; s.letters, s.lock, s.groups = collections.deque(), threading.Lock(), [Group(s, i) for i in range(a.groups)]; s.dead = s.testing = False; s.owes = a.groups; s.since = s.heard = time.time()      # owes: how many messages it still has to send. since: when it last got something to do after having nothing
        (inside, into), (out, outside) = pipe(1 << 16), pipe(a.groups * (HEAD.size + 4 * MANY * row.width)); s.into, s.out = open(into, 'wb', 0), open(out, 'rb', 0)
        try: s.p = subprocess.Popen(['node', os.path.join(HERE, 'worker.js')], stdin=inside, stdout=outside, creationflags=0x4000 if os.name == 'nt' and not a.hurry else 0)
        finally: os.close(inside); os.close(outside)
        s.send(NOBODY, {'file': os.path.abspath(page), 'champs': [os.path.abspath(c) for c in champs], 'slow': slow, 'eyes': eyes, 'side': a.side, 'groups': a.groups, 'versions': V + 1, 'seed': random.randrange(1 << 30), 'duos': a.duos, 'hurry': a.hurry, 'check': a.check, 'plan': plan(), **playing()}, bot.floats().tobytes() if a.check else b''); s.start()
    def send(s, group, letter=None, data=b''):
        j = json.dumps(letter).encode() if letter else b''; m = memoryview(struct.pack('<III', group, len(j), len(data)) + j + data)
        while m: m = m[s.into.write(m):]
    def full(s, b):
        v = memoryview(b).cast('B'); got = 0
        while got < len(v):
            m = s.out.readinto(v[got:])
            if not m: raise EOFError(f'worker {s.no} is gone')
            got += m
        return b
    def run(s):
        try:
            hello = json.loads(s.full(bytearray(HEAD.unpack(s.full(bytearray(HEAD.size)))[1]))); fits = {'row': z.row, 'ids': z.ids, 'width': row.width, 'many': MANY, 'weights': sum(len(ins) * outs + outs * bias for ins, outs, bias in z.parts.values())}; assert hello == fits, f"{hello} doesn't fit {fits}"
            while True:
                group, k, spent, *count, _ = HEAD.unpack(s.full(bytearray(HEAD.size)))
                if group != NOBODY: g = s.groups[group]; g.count = count; s.full(g.seen)
                letter = json.loads(s.full(bytearray(k))) if k else None; before, s.heard = s.heard, time.time()
                if letter and 'testing' in letter: s.tell({'on': True}); continue      # in the middle of a test. May it go on? Not while there's too little memory
                if letter: post.put((s, letter))
                with s.lock: s.owes -= 1
                if group != NOBODY: work.append((spent, s.heard - max(before, s.since))); inbox.put(g)
        except Exception as e: s.dead = True; post.put((s, e))
    def owe(s):
        with s.lock: s.since = s.since if s.owes else time.time(); s.owes += 1
    def tell(s, letter, data=b''): s.letters.append((letter, data)); inbox.put(None)
def ready(): copying = n['copied'] < a.copy; return sum(use[copying] for _, use in list(made))
def short(): return ready() < need and (spare or not made)      # is it too little for a lesson, and will there be more?
def answer(groups):                                        # one batch. The last rows of a block are also the first ones of the next: what they saw after it, and that's what they decide on now
    new = [spare.popleft() if g.t in (0, a.T) else None for g in groups]; place = lambda block, t: block * (a.T + 1) + t
    said = decider.decide([g.sent for g in groups], [(place(g.block, g.t) if g.t > 0 else decider.room, decider.room if b is None else place(b, 0)) for g, b in zip(groups, new)])
    for g, b, what in zip(groups, new, said):
        if g.t > 0: g.use = [g.use[0] + g.count[0], g.use[1] + g.count[1]]
        if g.t == a.T: made.append((g.block, g.use)); post.put(None); g.use = [0, 0]
        if b is not None: g.block, g.t = b, 0
        g.t += 1; g.worker.owe()
        try: g.worker.send(g.no, None, what)
        except OSError: pass                               # it's gone. Its own thread notices that too
def act():
    waiting = []
    while True:
        came = [inbox.get()]
        while not inbox.empty(): came.append(inbox.get())
        waiting += [g for g in came if isinstance(g, Group)]
        for w in came:
            if isinstance(w, Worker): spare.extend(g.block for g in w.groups if g.block is not None)      # it's gone
        for w in list(crew):
            while w.letters and not resting:
                letter, data = w.letters.popleft()
                if 'test' in letter: w.owe()
                try: w.send(NOBODY, letter, data)
                except OSError: pass
        while True:
            waiting = [g for g in waiting if not g.worker.dead]
            # The more at once, the less each decision costs. So it waits until somebody has only one group left to play. And while there's enough for the next lesson, but the last one isn't over yet, nobody plays on: it would only get old
            if over.is_set() or resting or ready() >= need or max(collections.Counter(g.worker for g in waiting).values(), default=0) < max(1, a.groups - 1): break
            late = [g for g in waiting if g.t in (0, a.T)][len(spare):]; now = [g for g in waiting if g not in late]; now = now[:decider.fits([g.seen for g in now], [g.count[2] for g in now])]      # those who are late find no room for a new block before the next lesson is over
            if not now: break
            answer(now); waiting = [g for g in waiting if g not in now]
        if over.is_set(): return
def acting():
    try:
        with decider.on(): act()
    except Exception as e: post.put((None, e))
def rest(seconds):                                         # there may be too little memory for a while, because of other programs
    until = time.time() + seconds
    while time.time() < until and not enough(): time.sleep(1)
def hire(no):
    while True:
        try: return Worker(no)
        except OSError as e: say(f"worker {no} can't start: {e!r}"); rest(60)
        if enough(): return crew[no]
resting, low, calm, spoke, trimmed = False, math.inf, 0, 0, 0
def mind():                                                # other programs need the memory: nobody gets an answer until there's enough again, so nobody plays. Everything stays as it is, only the memory goes back
    global resting, low, calm, spoke, trimmed, saved
    t, mb = time.time(), free()
    if not resting:
        low = math.inf if mb >= a.room else min(low, t)
        if t - low > 10: resting, calm, spoke, trimmed = True, t, t, 0; save(); saved = t; say(f"waiting, only {mb} MB of memory are free. Saved after {n['learned'] / 1e6:.2f} million")
    elif mb < a.room + 1000: calm = t                      # about what it takes itself. calm: since when there's been enough. Before that nobody could answer
    elif t - calm > 30: resting, low, calm = False, math.inf, t; count_anew(); inbox.put(None); say(f'going on, {mb} MB of memory are free')
    if resting and t - spoke > 600: spoke = t; say(f'still waiting, {mb} MB of memory are free')
    if t - trimmed > (20 if resting else min(300, max(20, t - began))): trimmed = t; give_back(*(w.p for w in crew))
def take(wait):                                            # reads one more letter, if there is one within that many seconds, or stops waiting when there's a new block. Looks after the workers and the memory on the way
    mind()
    for w in crew:
        if w.owes and time.time() - max(w.heard, w.since, calm) > 1200: say(f'worker {w.no} has said nothing for 20 minutes'); w.heard = time.time(); w.p.kill()
    try: who, what = post.get(timeout=wait) or (None, None)
    except queue.Empty: return
    if isinstance(what, Exception):
        if who is None: raise what
        say(f'worker {who.no} stopped: {what!r}'); deaths.append(time.time())
        if len(deaths) == 20 and deaths[-1] - deaths[0] < 1800:
            if n['seen'] == seen_first: raise what         # it has never worked
            say('so many have stopped that this waits for ten minutes'); deaths.clear(); rest(600)
        if who.testing: tests.append(None)
        who.p.kill(); inbox.put(who)
        while resting and not enough(): time.sleep(1); mind()
        crew[who.no] = hire(who.no)
    elif what and 'who' in what: who.testing = False; tests.append(what)
    elif what and 'results' in what: count(what['results']); broken(what['errors'])
def renew():                                               # after learning: everybody plays on with the new weights, now and then against another older version, and with the plan as it is now
    global turned
    decider.load(0, bot.flat()); due = n['seen'] // LIFE
    if pool:
        for v in sorted({v for v in range(1, V + 1) if slots[v] not in pool} | {1 + i % V for i in range(turned, due)}): slots[v] = older(); decider.load(v, torch.from_numpy(np.fromfile(at('versions', slots[v]), '<f2').astype('<f4')).to(D))
    turned = due
    for w in crew: w.tell({'plan': plan(), **playing()})
def broken(errors):
    n['broken'] += len(errors)
    with open(at('errors.jsonl'), 'a', encoding='utf8') as f: f.writelines(json.dumps(e) + '\n' for e in errors)

# ---- learning ----
kinds, fights = collections.defaultdict(lambda: [0, 0, 0]), collections.deque(maxlen=4000)
def count(results):                                        # how often does the newest version win against older ones and the scripted bots?
    for f in results:
        fights.append(f)
        for side in 0, 1:
            mine, theirs = ({k[2] for k in f['all'] if (k[3] == side) == us} for us in (True, False))
            if mine != {'now'} or 'now' in theirs or not f['same']: continue
            r = kinds['hard' if 'hard' in theirs else 'older']; r[0] += f['won'] == side; r[1] += f['won'] < 0; r[2] += 1
            for k in theirs & pool.keys(): pool[k] += .05 * ((f['won'] == side) + .5 * (f['won'] < 0) - pool[k])

def study(blocks):                                         # one lesson
    copying = n['copied'] < a.copy; settling = not copying and n['settle'] > 0; p = np.maximum(1, [own.get(k, 0) / 2.8e6 for k in z.who]); lr = 9e-4 * float(np.maximum(1 / 3, p ** -.307).mean()); warmth = np.maximum(.006, .03 * p ** -.449)      # both fall with the logarithm of what each champion has learned, to a third and a fifth by 100 million. How fast it learns is one number for all, how much it tries out has one for each
    out, use, me, seen, steps = desk.learn(decider.kept, blocks, a.T, copying, lr, warmth, (2 if copying else .5) * loyal(), times(), a.toy, checked if a.check else None, settling)      # after growing, it may stray from what was good before more and more
    n['settle' if settling else 'learned'] += -len(use) if settling else len(use); n['seen'] += seen; n['updates'] += steps; many = np.bincount(me, minlength=CH).tolist()
    if copying: n['copied'] += sum(m for k, m in zip(z.who, many) if not fresh or k in fresh['who'])
    elif not settling: own.update({k: own.get(k, 0) + m for k, m in zip(z.who, many)})
    return out | {'lr': lr, 'copying': copying} | ({'settling': n['settle'] / 1e6} if settling else {})
def checked(new, page_, own_, many):
    for what, was in ('the network in play.js', page_), ('the one that decided', own_): far = np.abs(new - was); say(f'{many} decisions, {len(new)} of them compared to {what}: the logarithms of their chances differ by {far.max():.1e} at most, {far.mean():.1e} on average, from {was.min():.1f} to {was.max():.1f}')
    raise KeyboardInterrupt

def compare(job, weights):                                 # a test by all workers together. Returns {champion: {'all' or keystone: [wins, fights, undecided, seconds, damage + health]}}, or None if it had to stop
    for w in crew: w.testing = True; w.tell({'test': job}, b''.join(weights))
    out = collections.defaultdict(lambda: collections.defaultdict(lambda: [0] * 5)); got = 0
    while got < len(crew):
        if enough(): return None
        take(.2)
        while tests:
            r = tests.popleft(); got += 1
            if r is None: continue                         # that worker died
            broken(r['errors'])
            for c, l in r['who'].items():
                for key, v in l.items(): out[c][key] = [p + q for p, q in zip(out[c][key], v)]
    return out
def test():                                                # each champion against the scripted bot in pairs, with gear, by the version we have now. Half a win if nobody wins, as often with Sion, who can take them with him
    t = time.time(); weights, pairs = bot.floats().tobytes(), math.ceil(a.fights / 2 / a.workers); out = compare({'pairs': pairs, 'bots': [0, 'hard'], 'who': z.who, 'gear': 'meet'}, [weights])
    if out is None: return
    n['tested'] = n['learned']
    if len(out) < CH: return say('no result of the test, too much of it broke off')
    rate = {c: (v['all'][0] + v['all'][2] / 2) / v['all'][1] for c, v in out.items()}; mean = sum(rate.values()) / len(rate); late, score = (sum(v['all'][i] for v in out.values()) / sum(v['all'][1] for v in out.values()) for i in (2, 4))
    for c in z.who: level[c] = {'now': rate[c], 'best': max(rate[c], level.get(c, {}).get('best', 0)), 'keys': {k: v for k, v in out[c].items() if k != 'all'}}
    say(f"TEST after {n['learned'] / 1e6:.3g} million: {mean:.1%} in pairs against hard, damage + health {100 * score:.0f} where 100 is even, {a.fights} fights each, undecided {late:.1%}, {time.time() - t:.0f} s |", '  '.join(f'{c} {rate[c]:.0%}' for c in z.who))
    if elder:                                              # and is it still as good at what it could do before?
        old = [c for c in z.who if c not in fresh['who']]; out = compare({'pairs': pairs, 'bots': [0, 1], 'who': old, 'foes': old, 'gear': 'meet', 'without': fresh['gear']}, [weights, elder.floats().tobytes()])
        if out: l = [v['all'] for v in out.values()]; k = sum(v[1] for v in l); say(f"  without anything new, against the version it came from: {sum(v[0] + v[2] / 2 for v in l) / k:.1%} (+-{.5 / math.sqrt(k):.1%}), so {'no worse' if sum(v[0] + v[2] / 2 for v in l) / k > .5 - 1 / math.sqrt(k) else 'WORSE'} than before")
    with open(at('tests.jsonl'), 'a', encoding='utf8') as f: f.write(json.dumps({'learned': n['learned'], 'mean': mean, 'score': score, 'late': late, 'level': level}) + '\n')
    if score > best['score']: best.update(score=score, learned=n['learned']); bot.floats().tofile(at('best.f32'))

if a.special and first: keep()
while True:
    try: decider = Decider(z, MANY, GROUPS, V, BLOCKS * (a.T + 1), D); desk = Study(z, bot, judge, opt, a.each, a.batches, D, decider.lock); break
    except torch.OutOfMemoryError: decider = None; torch.cuda.empty_cache(); say('the card is full, this goes on in a minute'); time.sleep(60)
if fresh: desk.grown(elder, news, pupils, fresh['more'])
if growing: save()
give_back(); seen_first = n['seen']; began, saved, kept, last = time.time(), time.time(), n['learned'], {}
def count_anew(): global told_, seen0, learned0, busy, mine; told_, seen0, learned0, busy, mine = time.time(), n['seen'], n['learned'], 0, time.process_time(); work.clear(); kinds.clear()      # for the next line in the log
count_anew()
enough = lambda: time.time() - began > a.minutes * 60 or os.path.exists(at('stop')) or os.path.exists(at('stop.txt'))      # Explorer likes to call it stop.txt
crew = []; renew(); crew = [Worker(i) for i in range(a.workers)]; actor = threading.Thread(target=acting, daemon=True); actor.start()
try:
    while n['learned'] < a.until and not enough():
        take(5 if short() else 0)
        while not post.empty(): take(0)
        if short(): continue
        blocks = [made.popleft()[0] for _ in range(len(made))]; inbox.put(None)
        try: t = time.time(); last = study(blocks); busy += time.time() - t
        except torch.OutOfMemoryError: torch.cuda.empty_cache(); say('the card is full, the learning goes on in a minute'); time.sleep(60); continue
        finally: spare.extend(blocks); inbox.put(None)
        if elder and not loyal(): elder = fresh = None; desk.grown(); say('the version from before growing no longer counts')
        if n['copied'] >= a.copy and n['learned'] - kept > 5e6 and not a.special: keep(); kept = n['learned']
        renew()
        if time.time() - told_ > a.tell:
            passed = time.time() - told_; speed, share, rate = (n['seen'] - seen0) / passed, busy / passed, (n['learned'] - learned0) / max(busy, 1e-3); r = {k: f'{v[0] / max(1, v[2]):.0%} of {v[2]}' for k, v in kinds.items()}
            jobs = [work.popleft() for _ in range(len(work))]; spent, own_, did = sum(s for s, _ in jobs), time.process_time() - mine, max(1, len(jobs) * MANY)
            say(f"{n['learned'] / 1e6:.2f} million learned, {speed / 1e3:.1f}k decisions a second, {(spent + own_) / did * 1e6:.0f} us of processor time each, {own_ / did * 1e6:.0f} of them in here, a worker gets {spent / max(1e-3, sum(t for _, t in jobs)):.0%} of a thread. Learning takes {share:.0%} of the time, {rate / 1e3:.0f}k decisions a second |", ' '.join(f'{k} {v:.4g}' if isinstance(v, float) else f'{k} {v}' for k, v in last.items()), '| won', r, f"| undecided {sum(f['won'] < 0 for f in fights) / max(1, len(fights)):.1%}, {sum(f['t'] for f in fights) / max(1, len(fights)):.0f} s a fight" + (f", {n['broken']} fights broke off, see errors.jsonl" if n['broken'] else '')); count_anew()
        if n['copied'] >= a.copy and (not n['tested'] or n['learned'] - n['tested'] > a.test * CH) and not (a.special or a.duos or a.toy): test()      # the first one as soon as the copying is over
        if time.time() - saved > a.save * 60: save(); saved = time.time()
except KeyboardInterrupt: say('stopped by hand')
finally:
    over.set()
    for w in crew: w.p.kill()
    inbox.put(None); actor.join(60)
    save(); say(f"saved after {n['learned'] / 1e6:.2f} million, {(time.time() - began) / 60:.1f} minutes")
