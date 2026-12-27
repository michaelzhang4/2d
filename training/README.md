# Training the bots

One network plays every champion, at every level, with any runes and items. It learns by playing against itself and against older versions, no longer against the scripted bots: the programs here open
`index.html`, play the real game many times faster without pictures, and learn from every decision. What it has learned goes into `index.html` as one long line of numbers, and the game needs nothing else.
It's told what everybody wears, and a script measures in the game itself what every rune, item and skill does, so it has an idea of a new one before the first fight. Whatever is new gets learned on top of
what it can do already.

Until the first training is done, the game has whatever it was given last.

## Setting it up

Needs Node (22 is here) and Python with PyTorch and numpy (here that's Python 3.13. If `python` says that there's no torch, it's another one: write `py -3.13` instead). On another computer: `pip install numpy`,
then `pip install torch --index-url https://download.pytorch.org/whl/cu124` (2.5 GB), and an Nvidia card with 3 GB free (4 with 48 champions).
Then, in this folder, see whether everything fits together. That takes about 5 minutes:

    node eyes.js ../index.html eyes.json
    node check.js ../index.html eyes.json

## Before it runs for hours

- **Restart the computer, then pause Windows Update** (Settings > Windows Update > Pause updates). If an update is waiting for a restart, Windows may do that by itself at night, and nothing starts the training
  again. One was waiting here on 25 December 2026.
- It mustn't go to sleep: Settings > System > Power. The screen may.
- Leave the window open. Closing it is like a power cut: what it has learned since it last saved is gone, 10 minutes at most.

## Training

    python learn.py --run runs/main --page ../index.html --workers 8

- **First it looks at the page** and tries out every rune, item and skill, about 5 minutes. After that there's a line every minute.
- **What a line says:** how much it has learned, how fast it is, and what a decision costs the processor. Two numbers show whether it learns steadily: `far` should stay below .015 and `cut` below .15.
  More than that, and the steps are too big (`lr` in learn.py), or it's learning from fights that are too old: fewer fights at once then, `--side 63` for example. `dead` is how many buttons are practically never tried, it should stay below .01.
- **Pause:** Ctrl+C, or a file called `stop` in `runs/main`. It saves first. It also saves every 10 minutes, so a power cut costs 10 minutes at most.
- **Go on:** the same line again. `--workers` can be different every time: as many as there are free threads, up to 8. So it can also run only at night.
- **If it ends with an error**, because the graphics driver has crashed for example, the same line goes on as well. In PowerShell this one does that by itself:

      do { python learn.py --run runs/main --page ../index.html --workers 8; if ($LASTEXITCODE) { Start-Sleep 60 } } while ($LASTEXITCODE)

- **See how it's doing:** `runs/main/log.txt`. A line starting with TEST comes whenever everybody has learned from 1.1 million more decisions on average (`--test`), so every 48 million with 44 champions:
  how many fights out of 100 it wins against the scripted "hard" bots, both with gear, for each champion.
  Next to it stands what it's rewarded for, damage dealt plus health left: 100 is even, 200 a perfect fight.
  It ends by itself after 1.8 billion decisions. 300 million (`--until 300e6`) is a small version.
- **What to expect:** the first TEST comes after the 20 million copied decisions, with around 40%, because a copy is worse than what it copies. From there it has to rise. On 25 December 2026
  it was 35% after 3 million copied ones, 46% after 6 million, 49% after 9, 54% after 19, 57% after 29, 60% after 49 and 61% after 69. **If it isn't above 50% at 50 million and higher still at 100 million, something's wrong:** stop it and look for the mistake.
- **Other heavy programs should be off.** The training gives way to everything else, so next to a game or a video render it nearly stands still.
  It takes about 1 GB of memory with 4 workers and 2.3 GB of the card's with 23 champions, with 48 about 3.4.
  When less than 1.5 GB of memory are free, it saves, gives its own back and waits, and goes on by itself later. `--room 3000` leaves other programs 3 GB, `--room 0` never waits.

When it's done, or in between:

    node test.js hard --page ../index.html --weights runs/main/best.f32         goal: 80% on average, nobody under 65. Small version: 70 and 55
    node test.js label --page ../index.html --weights runs/main/best.f32        does it use what it knows about runes and items?
    node test.js                                                               lists all tests

## Into the game

    node fit.js ../index.html runs/main ../index.html

It replaces the block TRAINED BOTS at the end of the sim and the line of numbers, nothing else, and says so if something doesn't fit. `bots.js` is the original of that block: change it here, not in the page.

## After adding or changing something in the game

- **Numbers changed a little:** nothing to do. **A lot:** start the same run again with a higher `--until`. It notices what has changed and describes it again.
- **The reward** is one line in `worker.js`, network.md says why it is what it is. After changing it, raise `REWARD` in learn.py: what the judge has learned is about the old one, so it learns alone for 4 million
  decisions before the network goes on.
- **Something new:** a rune, an item, a champion, a place in the arena, or a skill that has got another effect or a second press. Put it into `index.html`. For a champion, look at what the bots see of him with
  `node see.js ../index.html garen` (champions.md says where to keep things so that they can see them). Then

      python learn.py --run runs/next --grow runs/main/state.pt --page ../index.html --until 1.9e9

  Everything that's known stays as it is, only what's new gets described and learned: more fights have it, and new champions start as copies of their scripted bots, any number of them at once. Every test also says
  whether it has got worse at what it could do before. The same line goes on with that run later. `node check.js grown` compares both networks: do they still play all the old fights in the same way, right after growing?
  Whoever plays differently in the new page has been described again and is left out there.
  `--until` counts what it had learned before as well, so this is 100 million more.
- People's favourite set-ups are in `picks-runes.json` and `picks-items.json`. A champion who isn't in there gets those of similar ones.
- If the engine itself has changed, or `bots.js`: `node check.js ../index.html runs/main/eyes.json`. `sight.js` sees the same as `observe()` in bots.js, only faster, and has to change along with it. Until it does,
  the workers notice that and see the slow way. The same goes for `fast.js` and `alike.js`, which make the game faster for the workers: whenever the page has changed, learn.py first compares some hundred fights with
  those of the page. If a single one differs, it says so and everybody plays the slower version until that has been put right.

## Two against two

The network and the training can do it already, the game can't. network.md lists what the game would need. When it has that, `make` in play.js, the line that starts a fight, has to start one with teams, and

    python learn.py --run runs/duo --grow runs/main/state.pt --team 2 --page ../index.html --until 2.8e9

On the first day it plays like one against one, and learns the rest from there. Until the game is ready, `--duos` makes up fights of four out of two duels, to see that all of this still works.

## How long it takes

| processor time that the training gets | 1 thread | 2 threads | 4 threads | 8 workers, nothing else running |
|---|---|---|---|---|
| small version, 300 million decisions | 17 hours | 9 hours | 4.5 hours | 3 hours |
| good version, 1.8 billion | 4 days | 2 days | 26 hours | 18 hours |
| 100 million more, after something new | 6 hours | 3 hours | 1.5 hours | 1 hour |

Measured on 26 December 2026, next to other programs that kept all 12 threads busy: a decision costs about 160 us of processor time, Python included. 4 workers with 2 threads for all of them together made 5,600 to
10,500 a second, and four of five are learned from. The other columns are worked out. In the last one the graphics card, an old GTX 1080, is the limit: it can decide 98,000 times and learn from that in 2.6 seconds.
With 23 champions and wider layers it's 100 to 160 us (27 December 2026), and 4 workers make about 20,000 a second when each gets nearly a whole thread. With 44 it's 155 to 230 us next to other programs. `log.txt` says after a few minutes how fast it really is.

- **One night** of 8 hours brings about 800 million decisions if nothing else is running, more than twice the small version, and next to other programs 140 million for every thread that it gets. The next evening it
  goes on where it was, so the good version takes three nights.
- **On a full computer** it gives way to everything else and nearly stands still. `--hurry` runs it at the same priority as other programs, but then they get slower.
- **It can stop before the end.** If the TEST lines haven't got any better for 200 million decisions, it's done. `best.f32` is always the best so far.

## What's what

| | |
|---|---|
| `learn.py`, `net.py` | the training: starts everything, looks after it and saves. The first lines of learn.py list everything it can do |
| `decide.py`, `study.py` | on the graphics card: decides for everybody in the fights of all workers at once, and learns from what came of it |
| `worker.js`, `play.js` | play the fights, some hundred at a time. learn.py starts them |
| `bots.js` | what the bots see and do, and the network as it runs in the game |
| `sight.js` | what they see once more, faster, for the workers |
| `eyes.js`, `describe.js`, `inputs.js` | find out what there is to see in the game, and what every rune, item and skill does |
| `setups.js`, `pairs.js`, `picks-*.json` | who meets whom, with which runes and items |
| `test.js`, `check.js`, `see.js` | how good is it, is everything right, what do the bots see of a champion |
| `world.js`, `fast.js`, `alike.js` | the game without its page, and faster |
| `weights.js`, `fit.js`, `names.js` | the numbers, small enough for the page, and into the page |
| `duos.js` | made-up fights of two against two |
| `network.md`, `champions.md` | how the network is built and why. What a new champion has to provide |
| `runs/` | saved states and logs. Stays out of git |
