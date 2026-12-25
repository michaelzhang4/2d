# Training the bots

One network plays every champion, at every level, with any runes and items. It learns by playing against itself, against older versions and against the scripted bots: the programs here open
`index.html`, play the real game many times faster without pictures, and learn from every decision. What it has learned goes into `index.html` as one long line of numbers, and the game needs nothing else.
It's told what everybody wears, and a script measures in the game itself what every rune, item and skill does, so it has an idea of a new one before the first fight. Whatever is new gets learned on top of
what it can do already.

Until the first training is done, the game still has the older bots, who know five champions and no gear.

## Setting it up

Needs Node (22 is here) and Python with PyTorch and numpy (here that's Python 3.13. If `python` says that there's no torch, it's another one: write `py -3.13` instead). On another computer: `pip install numpy`,
then `pip install torch --index-url https://download.pytorch.org/whl/cu124` (2.5 GB), and an Nvidia card with 3 GB free. Then, in this folder, see whether everything fits together. That takes about 5 minutes:

    node eyes.js ../index.html eyes.json
    node check.js ../index.html eyes.json

## Training

    python learn.py --run runs/main --page ../index.html --workers 8

- **First it looks at the page** and tries out every rune, item and skill, about 5 minutes. After that there's a line every minute.
- **Pause:** Ctrl+C, or a file called `stop` in `runs/main`. It saves first. It also saves every 10 minutes, so a power cut costs 10 minutes at most.
- **Go on:** the same line again. `--workers` can be different every time: as many as there are free threads, up to 8.
- **See how it's doing:** `runs/main/log.txt`. A line starting with TEST comes every 50 million decisions: how many fights out of 100 it wins against the scripted "hard" bots, both with gear, for each champion.
  It ends by itself after 1.8 billion decisions. 300 million (`--until 300e6`) is a small version.
- **Other heavy programs should be off.** The training gives way to everything else, so next to a game or a video render it nearly stands still.

When it's done, or in between:

    node test.js hard --page ../index.html --weights runs/main/best.f32         goal: 80% on average, nobody under 65. Small version: 70 and 55
    node test.js label --page ../index.html --weights runs/main/best.f32        does it use what it knows about runes and items?
    node test.js                                                               lists all tests

## Into the game

    node fit.js ../index.html runs/main ../index.html

It replaces the block TRAINED BOTS at the end of the sim and the line of numbers, nothing else, and says so if something doesn't fit. `bots.js` is the original of that block: change it here, not in the page.

## After adding or changing something in the game

- **Numbers changed a little:** nothing to do. **A lot:** start the same run again with a higher `--until`. It notices what has changed and describes it again.
- **Something new:** a rune, an item, a champion, a place in the arena, or a skill that has got another effect or a second press. Put it into `index.html`. For a champion, look at what the bots see of him with
  `node see.js ../index.html garen` (champions.md says where to keep things so that they can see them). Then

      python learn.py --run runs/next --grow runs/main/state.pt --page ../index.html --until 1.9e9

  Everything that's known stays as it is, only what's new gets described and learned: more fights have it, and a new champion starts as a copy of his scripted bot. Every test also says whether it has got worse
  at what it could do before. `--until` counts what it had learned before as well, so this is 100 million more.
- People's favourite set-ups are in `picks-runes.json` and `picks-items.json`. A champion who isn't in there gets those of similar ones.
- If the engine itself has changed: `node check.js ../index.html runs/main/eyes.json`.

## Two against two

The network and the training can do it already, the game can't. network.md lists what the game would need. When it has that, `make` in play.js, the line that starts a fight, has to start one with teams, and

    python learn.py --run runs/duo --grow runs/main/state.pt --team 2 --page ../index.html --until 2.8e9

On the first day it plays like one against one, and learns the rest from there. Until the game is ready, `--duos` makes up fights of four out of two duels, to see that all of this still works.

## How long it takes

| | nothing else running, 8 workers | the same, 4 workers | other programs use 8 of 12 threads, 4 workers |
|---|---|---|---|
| small version, 300 million decisions | 3 to 4 hours | 4 to 5 hours | 6 hours |
| good version, 1.8 billion | 18 to 24 hours | 24 to 30 hours | 40 hours |
| 100 million more, after something new | about 1 hour | 1.5 hours | 2 hours |

This is worked out, because other programs kept the computer busy all day when it was written. Measured: with 3 of 12 threads free a worker makes 6,300 decisions a second (8,100 in the best one), with 2 free two
workers make 3,800 each. The graphics card, an old GTX 1080, learns from 31,000 a second at most, so more workers wouldn't help. `log.txt` says after a few minutes how fast it really is. Four of five
decisions are learned from: with 25k a second the good version takes 1,800,000 / (25 x 0.8 x 3,600) = 25 hours.

- **On a full computer it takes many times as long**, because it gives way to everything else.
- **It can stop before the end.** If the TEST lines haven't got any better for 200 million decisions, it's done. `best.f32` is always the best so far.

## What's what

| | |
|---|---|
| `learn.py`, `net.py` | learning, on the graphics card. The first lines of learn.py list everything it can do |
| `worker.js`, `play.js` | play the fights, 64 at a time. learn.py starts them |
| `bots.js` | what the bots see and do, and the network as it runs in the game |
| `eyes.js`, `describe.js`, `inputs.js` | find out what there is to see in the game, and what every rune, item and skill does |
| `setups.js`, `pairs.js`, `picks-*.json` | who meets whom, with which runes and items |
| `test.js`, `check.js`, `see.js` | how good is it, is everything right, what do the bots see of a champion |
| `world.js`, `fast.js` | the game without its page, and faster |
| `weights.js`, `fit.js`, `names.js` | the numbers, small enough for the page, and into the page |
| `duos.js` | made-up fights of two against two |
| `network.md`, `champions.md` | how the network is built and why. What a new champion has to provide |
| `runs/` | saved states and logs. Stays out of git |
