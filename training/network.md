# The network

One network plays every champion, at every level, with any runes and items, against any number of enemies and next to any number of friends. **One shared part looks at all things of a kind**: all fighters,
all buttons, all runes and items, all places in the arena. So something new is handled by what's been learned about the others. On top of that each thing has a small part of its own, zero at first.

## What it looks at, and what comes out

    button    a skill, an attack or an item's button: its row + 16 numbers that change                                              -> 48
              ready, cooldown, in reach, how far out of reach, damage now as a share of the target's health, rank, cost, at myself, at a friend ...
    gear      for every rune and item that does something: its 4 rows x (cooling down, active, stacks, up), all added up             -> 32
    place     a part of the arena that means something to someone, like Rengar's bushes or a wall that somebody has made: its kind's
              row + 17 numbers: who's in it, the way in for me and for them, its middle, how big it is, whose it is, how long it
              stays. All places added up                                                                                             -> 32
    set-up    the sheet (32 stats and the skills' ranks) + the champion's row + the rows of all runes and items, added up             -> 128
    side      one of the others: 68 facts + what only his champion has + his buttons, added up + his gear. His set-up turns every
              one of the 96 up or down                                                                                               -> 96
    wide      me: 122 facts + what only my champion has + my buttons, added up + my gear + the places + the others. My set-up turns
              every one up or down                                                                                                   -> 512
    deep      one more shared layer                                                                                                  -> 384

    scores    16 ways to walk and standing still: straight from "deep"
              each button at each target: how well its 48 numbers fit what "deep" is looking for (48 numbers, multiplied and added up)
              where to aim: 21 places round that target and 16 directions, from "deep", the button and that target. Only for the button it has chosen
              my champion's own part: deep -> 32 -> all of these. It's added to the shared scores

- **Any number, any order.** Runes, items, buttons and places are added up, so their order can't matter and an empty slot is a zero. Level and skill ranks are plain numbers, so level 4 or 11 is something in between.
- **Directions** count from the enemy. 16 are enough to walk: getting into a bush of 260 takes .015 s longer than the straight way. Six minutes of rewarding nothing but standing in one: 87% of the time in it.
- **An action is a button together with a target.** With one enemy that's a short list, with two it's longer. Nothing in the network counts how many there are [2]. A button says whom it's for: an enemy,
  a friend, myself. None of today's needs to, a later one that heals a friend writes `whom: ['friend', 'self']` into its skill.
- **The set-up comes in twice**: it turns the layers up and down (that's how one network plays Electrocute and Conqueror differently), and what's ready or running comes in as facts.
- **The judge**, which says during training how good a moment is, has the same parts with weights of its own. It looks at every fighter through the same eye and takes the largest numbers over
  all enemies, and over all friends. So it knows the truth, takes any number of fighters, and grows along. It learns from every fourth moment, but there from everybody in the fight: what's good for one is bad
  for the other. That made it as wise as all moments did, one side each (.954 to .955 explained after 120 lessons), in three fifths of the time.

## How it learns

- Ten decisions a second. It sees its enemy .2 to .3 s late and can't see a quick cast before it's fired, like a person. Of someone who hides (Rengar in a bush or with his R) it only knows where they were
  last seen and how long ago. Of Wukong and his double it sees the one a person would take for him, and nothing tells it which one that is.
- **The reward is damage dealt plus health left**, both as a share of a health bar, and nothing extra for winning. What the enemy heals back doesn't count as damage, or it would pay to let them heal.
  If nobody wins within 60 s, both pay a fifth of a health bar: keeping away from an enemy one can't beat is fine, but not for free. While it cost nothing, 6% of its fights against itself went like that after
  4 million decisions, both running round each other just out of reach. Going in first is a small disadvantage indeed: whoever had to won 47.5% (+-1.6) of 4,274 fights between those who did it most.
- The method is PPO. What happens a second later counts 3% less. **Whether a decision was good is judged by the next third of a second**, after that it's the judge's word (`LOOK` in study.py). Then it takes
  95,000 decisions until a lesson is as much signal as chance. With the next two seconds it was 730,000, and both point in nearly the same direction (.93). The judge itself learns from the next two seconds.
- No mirrors: nobody fights his own kind, neither in practice nor in tests.
- **What is never tried is never learned.** On 26 December 2026 more than half of the buttons that could be pressed had a chance below 1 in 10,000. Yasuo never walled Irelia's ult (0 of 1,046 times, the
  chance was practically zero), though he does better if he is made to (89 instead of 83 points). So in practice every button that can be pressed is pushed up to a chance of .3% at least (`TRY` and `PUSH` in study.py), with a force
  that doesn't vanish when the chance is tiny, as the usual reward for trying things does. After 15 million decisions he walled it in half of all cases.
- **What each thing has of its own must not fade.** Every champion, button, rune and item has a row of its own next to its description. Until 252 million a pull towards zero (`PULL` 1 in study.py) kept these rows
  as empty as chance leaves them: wiping them all changed nothing (100.4 +-.8 points, 100 is even). Since then champions and buttons aren't pulled at all, runes and items 20 times less (.05), as some are hardly ever worn.
- Steps: with `LOOK` .7 a lesson shows the direction far more clearly, so since 214 million they are three times as big.
  It isn't any faster for it: 101.4 (+-.8) points against itself from 23 million decisions before, about as much as with small ones.
- The first 20 million decisions are a copy of the scripted bots. After that 60% of the fights are against itself and 40% against older versions, mostly those it loses to. Until 970 million decisions 15% were against the scripted bots. Now it only meets those in the tests.
- Set-ups: 35% popular ones (rare picks more often than people play them), 20% popular items with any runes, 15% popular runes with other items, 25% anything that's legal, 5% none.
  So 45% have a random keystone and 40% other items: the bots are there to try set-ups out, not only the usual ones.
- A test whenever everybody has learned from 1.1 million more decisions on average, in pairs with swapped sides. Goals against the scripted "hard" bots: 80% on average and nobody under 65
  (small version: 70 and 55), odd set-ups at most 4 points worse (8).

## Tried, and what came of it

In pairs with swapped sides. Points are damage plus health, 100 is even. First 26 December 2026:

| | |
|---|---|
| four times as many steps, each smaller | worse: 47.6% (+-1.4) of the fights won against the version it came from |
| hidden layers twice as wide | no gain after 22 million decisions, 51% (+-3), with 18 champions. It's 512 and 384 now because 48 are to come, and later nobody has to change it again |
| only five champions, without gear | got from 64% to 73% (+-2) against "hard" within 28 million. So 18 of them take a lot longer, there are 153 match-ups |
| the average of the last 5 or 9 versions | no difference: 100.4 and 99.8 (+-.8) |
| never pressing what is unlikely | no difference: 100.7 (+-.8) |
| every button at .3% or more in practice | blind spots like Yasuo's are gone, but it isn't stronger by that alone |
| steps three times as big | not faster |
| champions and buttons keep what's their own | nothing to see at 302 million yet: without these rows it plays just as well, 100.9 (+-.7) |

From 132 to 252 million, about five hours, it got from 108.7 (+-1.1) to 113.4 (+-.9) points against "hard" and from 61% to 65% (+-1.7) of the fights. Most of that came in the first 40 million, right after the reward had changed.

27 December 2026, all 44 champions:

- **It still gets better, slowly.** The version at 1,233 million decisions wins 54.5% (+-2.5) against the one at 832 million and gets 103.7 (+-1.4) points, 704 fights. In the same 396 match-ups against "hard" it wins 64.5%, the older one 60.2%
  (4.3 more, +-3.1), with 113.2 points instead of 110.1 (3.1 more, +-1.6). Two versions have to play exactly the same match-ups, or chance is bigger than what's between them.
- **It has habits, and playing against itself hasn't cured them.** Fights were rewound to half a second before somebody's first ult and played on with other random numbers. The ult came again within a second in 69% (+-4) of the cases at 832 million
  and in 67% (+-5) at 1,158 million, 240 ults each. The scripted bots do it in 98%. In between were 190 million decisions without the scripted bots and with 40% older versions.
- **Some moves can't be dodged by reacting.** Irelia's R from 590 away lands after .58 s, and Yone has to start walking within .08 s. But he sees everything .2 to .3 s late, so he has to guess or be on the move already.
  It hits him in 57% of the cases, the version at 302 million in 78%, and a scripted bot always.

## Rare but good moves: what others do

- **Make the rare moment happen.** OpenAI's Dota bots had learned never to go near Roshan, a strong monster. So he got random health in practice, and sometimes he was easy to kill [1]. Sony's racing bots
  for Gran Turismo also start in hand-picked situations, like right behind somebody on a long straight. Their teams scored 19.7 points with that and 18.6 without [5].
- **But not in every fight.** Honor of Kings, one against one: starting always at a random moment was 15% quicker, but the result won only 40% against one that always started at the beginning [6].
- **Never let a move die.** In Liar's Poker the chances of six good bids fell to between 1 in 10,000 and 1 in 10 million, so they were hardly ever tried. With a reward for trying things none was lost [7].
  For OpenAI .01 was the best size of that reward, with .1 what the bots did was too random [1].
- **Make habits cost something.** AlphaStar, for StarCraft, also practised against versions whose only job was to beat the current one. Whatever it always did, they learned to punish [8].
- **Next here:** such a rival, a copy that only learns to beat the current version, and is one of the opponents after that. The other idea, not built either: some of the practice fights start in the middle of rare moments,
  like a shadow of Zed's that's just out or an ult that's on its way.

## Runes, items and buttons have a description

`describe.js` plays **the same moment twice, once with the thing and once without**, and writes down what's different. For a rune or an item that's 8 scenes (attacking, using skills, both, being attacked,
me at 25% health, them at 25%, walking and then fighting, pressing its button), each with 4 champions at 2 levels: damage by type, health, shield, speed, cooldowns ... For a skill or an attack it's 8 moments
from real fights, played on for 2.5 s with pressing it and without: damage, stun, shield, who's where. Plus what the game says about it: stats, range, width, speed, cast time. About 140 and 125 numbers,
from the page alone. What only one or two things have isn't in it, that would be a name tag. Two small layers turn them into the thing's row when the weights are written for the page. A fight pays nothing for it.

**New runes and items: the description helps, but not much [3].** 24 were left out, 12 at a time. From fights with all the others the network learned to guess how much damage falls in the next 3 seconds, then
it met them. Error of its guess in 220,000 moments of 5,000 other fights, two tries (1 is always guessing the average): .308 when it only has a name for them, .301 with the description (better by .006 +-.002),
.277 when it has learned them like everything else. So a description says a fifth of what there is to learn (21 +-6%), as much as 10 to 50 fights with the thing. Starting over
with 50 fights for each: .468. An unknown item isn't a big problem even without a description: most of what it does is in the sheet anyway, as damage, health or armor.

**A new champion: what helps is that everybody shares the buttons.** Six were left out, three at a time (Camille, Mordekaiser, Rengar, then Darius, Ezreal, Yasuo). The network learned to copy the scripted
bots of the others for 3 minutes, then of these with few decisions. Fights won against the scripted "hard" bots, in percent (50 would be a perfect copy):

| | never seen | after 1,000 decisions (100 s of play) | after 5,000 (8 min) | known all along |
|---|---|---|---|---|
| **this network** | 35.0 | 37.0 | 37.2 | 38.5 |
| runes, items and buttons only as names | 33.6 | 34.4 | 35.0 | 37.2 |
| the kind before: a list with a place for every champion's every button | 16.2 | 30.6 | 30.7 | |
| starting over: this kind / the kind before | | 29.9 / 9.5 | 28.8 / 9.0 | |

Each is 1,200 or 2,400 fights, +-1.0 to 1.4. So it plays somebody unknown nearly as well as if it had always known him. The buttons' descriptions aren't a clear win: 3 to 5 points in one of two tries, none in
the other, and it copies a little worse with them. A description of the champion himself added nothing, so he only has a row of his own. Starting him from the average or the most similar one didn't either.

## Something new: `grow`

`learn.py --grow` takes a saved state and a newer page. Everything has a name (champion, rune, item, effect, skill form, fact), so it's matched by name, never by place. The names are saved
with the network, so this also works when the network itself has got a new part since. The places in the arena were the test of that.

- **What's known** keeps its weights, its description and its scale. If it has changed, it's described again: its code, and at least a quarter of 60 fights end differently than in the page from before. Fewer than that also do when a rule
  has changed for everybody. **What's gone** is dropped.
- **What's new** has nothing of its own yet, new facts are new inputs with weight zero. So every fight without something new is decided as before, to the 6th digit. OpenAI Five went on like that through
  twenty changes of game and network in 10 months. They reckon 40 without it [1].
- **Wider layers**, too: the old units stay the first ones, and nobody who was there before listens to the new ones yet. The optimizer's memory and all older versions come along. Those only play champions they know.
- Several new champions at once share what there is, however many they are. First each of them copies his scripted bot for 300,000 decisions, in most of what's played. That's enough: after half of that they
  were as good as others after a million, about even with the scripted bots. Until he has learned from 10 million of his own he gets twice as many fights and twice as many places in what's learned from as the
  others, and he tries out more than they do: how much is counted for each champion by himself. A quarter of the fights is for the third of all champions who does worst. New gear has a place in nearly a
  quarter of the set-ups.
- The old network looks over its shoulder: in fights without anything new, straying from it costs something, less and less until the new champions have learned from their 10 million, or over 100 million if
  there are only new things. While the new ones copy, it costs four times as much, and a sixth of the fights are there for that alone: the network against itself, with everybody who was there before. The
  scripted bots get into other situations than the network does, and among many new champions there would hardly be a fight without one. Every test has a line old against new.
- **A button that's called like one that's known** starts as that one, whoever has it: an R that Sylas has taken from its owner.
- **What to expect:** tried on 27 December 2026 with 21 new champions at once, from 23 to 44, after 678 million decisions. After 3 million copied ones the new ones are about even with the scripted bots, 40 to 57%, after 5
  million more they win 50 to 66%. Against the network it came from the old ones stay about even: 50.1%, 50.0% and 48.5% in three tests (+-1.0%).

## 2v2

- The frame: directions count from "the one I'm dealing with". That's the nearest enemy, but it only changes when somebody is 150 closer, or everything would turn round from one moment to the next.
  Further enemies and friends go through the same shared part, the largest number of each of the 96 is taken over them, and that comes in through two layers of its own.
- `grow --team 2` adds those two layers with zeros. **So on the first day a bot plays 2v2 like a 1v1 against the one it's dealing with**, dodges everybody's shots already, and learns the rest from there.
  An empty place changes nothing. In StarCraft fights a network built from such parts went on to other numbers of units up to 100 times faster than starting over [4].
- Training: health counts half as my own and half as my side's, a win counts for both. One of three fights stays 1v1, so that it isn't forgotten.
- **What the game needs for it** (nothing of this is built). `.foe` is in 46 places of the engine and the bots, 37 of the champions and gear, 11 of the page:
  1. `newGame` with teams. A fight is over when a whole side is down, and who's down stays in g.fighters with hp 0. In play.js, make() is the one place that calls it.
  2. `me.foe` stays, but means "the one I'm dealing with" and may change, though not from one moment to the next. The bots set it before every order, a player with the mouse. What's on its way keeps the old one.
  3. Everything that hits whoever is there has to ask for all enemies: shots, areas, dashes with hit(), things on the ground, zones, auras. Skills for friends need `whom` and a way to say who's meant.
  4. Effects on an enemy (Zed's mark, Darius's bleed) need to know whose they are.
  5. The step decides the order of four fighters by chance. Scripted bots pick a target. Menu, set-ups, keys and drawing for four.

## Size and speed

- **Deciding and learning share the card**, and the card doesn't leave a piece of work before it's through. So a lesson goes there in pieces of some 40 ms, seven for each minibatch, and in between the fighters get their decisions. Before, they
  stood still for most of every lesson. The sums are the same, to the last bit on the processor. 20,700 decisions a second instead of 17,200, each next to another training on the same card (27 December 2026, 28 champions).
- **The shared layers** are 512 and 384 wide since 27 December 2026, twice what they were, and the judge's 512, 384 and 384. That's meant to be enough for 48 champions, so another one only brings weights of his own,
  about 38,000 with his buttons and gear. Whether it plays better nobody has seen yet. It doesn't learn slower, because study.py got faster at the same time: 54,000 a second with 48 champions, before 34,000 with 18.
- **In the page:** a byte for each weight, but none for a row that's empty. Every champion has room for 48 numbers of his own, which only Hwei needs, on average it's 14. So of the 2.8 million weights that 44 champions have, 1.8 million are in the page: 2.6 million characters,
  and index.html gets about 3.5 million long, some 1.5 MB zipped. The game itself is less than a million of that.
- **One decision**, looking included (best tenth of many pieces, on a computer full of other programs): .24 ms, before the widening .13. It takes 200,000 multiplications, however many champions there are, since only the rows of the two who fight are used. A fight needs 20 a second, half a percent of one thread, and three on a phone
  that's six times slower. How long the training takes is in README.md.

## Sources

[1] OpenAI Five: arxiv.org/abs/1912.06680 (surgery: 3.3, 4.2, appendix B. The same layers for allied and enemy heroes: appendix H). [2] Honor of Kings, 40 heroes, the state asks and the units answer to
find the target: arxiv.org/abs/2011.12692. [3] A card game, arxiv.org/abs/2407.05879: for known cards descriptions and names are equally good (68%), for unknown ones it's 43% against 24%. [4] arxiv.org/abs/2101.08001. [5] Gran Turismo Sophy, Nature 602, 2022:
cs.utexas.edu/~pstone/Papers/bib2html-links/nature22.pdf. [6] arxiv.org/abs/1912.09729. [7] arxiv.org/abs/2612.09196. [8] AlphaStar, Nature 575, 2019: doi.org/10.1038/s41586-019-1724-z
