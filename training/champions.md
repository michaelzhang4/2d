# What a champion, a rune or an item has to provide for the trained bots

**Nearly nothing extra.** The bots read the same state the game itself plays with, and the scripts find out by themselves what each champion has. So it only matters *where* you keep things: what's
somewhere else, the bots can't see. Then run this, it takes about 10 s:

    node see.js ../index.html garen                  (or: node see.js ../index.html garen garen.js, while he isn't in the page yet)

It lists what the bots will see of him and what's wrong. Ask yourself: is there anything a good player would watch for that isn't in the list?

## Champions: where to keep what

| What it is | Where it goes | What the bots get |
|---|---|---|
| Anything that lasts for a time, on him or on an enemy: a buff, a mark, stacks, the time to press again, a stage, a passive's own cooldown | `give(f, name, t, v)` or `lend()`. v is how much or how many | on or not, time left, v |
| A number that goes up and down: fury, Grit, Ferocity, the cooldowns of Jayce's other form | `me.fury = 50` in setup(me). Always a plain number, never a time stamp | the number |
| What lies or stands somewhere: axe, gate, blade, body, chain | `g.things.push({ owner: me, look: 'axe', x, y, t })`, with `a` if it points somewhere. Two at once need two looks | where it is, time left, direction |
| The same, if it goes off there when t is up (Mordekaiser's E, Aatrox's chain, Irelia's blades) | also `by: c`, the cast it's from. It hits whoever its skill covers from x, y at angle a | the same, and which ways lead out of it |
| What lies there and hurts again and again: `beat`, `next`, and `due(foe)` if it only gets bad later | the same, see the engine's `lay()` | the same. When it will have caught up with them, if it moves |
| Something that can go off there at any moment, like Gragas' barrel | the same, with `due(foe)`: how soon they have to be out of it | the same. Staying is dangerous from the start |
| A trap: `near`, `arm`, and `sees` if whoever hides doesn't set it off | the same. Several of a kind need a look each, `shroom1`, `shroom2` ... Those beyond the ones that the network knows are only missing among his own places | the same: keep out of it once it's ready |
| Something that the enemy can't see | the same, with `veiled: true` | he sees it, the enemy's bot gets nothing |
| A wall that somebody makes, like Ornn's pillar | the same, with `solid`: how big it is around x, y | a place in the arena: the way to its edge for both, whose it is, how long it stays. It's a wall like those around the arena |
| A round place that means something as long as it's there, like Gwen's mist | the same, with `r`. Not if it only goes off there | a place in the arena: who's in it, the way in, whose it is, how long it stays |
| That nobody can touch him from outside of it | the effect `ghost` with `den: { x, y, r }` | an attack leads in there, targeted skills don't work from outside, and inside there's no danger from outside |
| A line on his health bar below which he dies | the effect `doom`, v is that share of the bar | health counts from that line on, for him and for the enemy |
| Sides that count one by one, like Urgot's legs | `legs: [{ a, wait }]` on the fighter, `a` in the arena | like Fiora's vitals: which one is being faced, whether it's ready or how soon, and how much room there is on each side |
| A shot that he can still do something with, like Ornn's ram | the shot as `it` on an effect of his | where it is and how long it still flies |
| A double | the engine's `double()` | nothing for the enemy: his bot sees the one he'd take for the real one, as a person would |
| Fighting on after death | the effect `zombie`, v: for how many seconds | that he does and for how long. From the first death on he counts as somebody with 0 health, and if both are dead nobody has won |
| Two health bars, like Kled's | both together are `me.hp`, and `low(me)` of his kit says how much of that is the lower one, 0 once there's only one left | one hit takes no more than what's left of the upper one, and he's dead when all of `me.hp` is gone. His share of it needs a number of its own on the fighter |
| No damage from one side, or none below a certain health | `bars(me, at)` of his kit, or `undying` on him with that health as its v | what a button would take off him is 0 from that side, or no more than what's left above that |
| Getting up again | `rises(me)` of his kit: with how much health, 0 if he'd stay dead | that has to be taken off him as well before something kills him |
| What goes off around him when an effect ends, like Counter Strike | `r` and `by` on the effect | the same |
| What flies | shoot(). `gear: true` hides it from every bot, only for what can't hurt | when and how close it passes |
| A place in the arena that means something to him, like Rengar's bushes | `scenery` of his kit: `{ x, y, w, h }`, all the time or only while it's there. Two kinds of them need a `look` each | who's in there, the way in for both, how big it is, whose it is |
| That the enemy can't see him | `me.unseen`: his `tick` counts for how many seconds they haven't been able to, and sets it back to 0 | nobody can attack him or use a targeted skill on him, and the bots only know where they last saw him and how long ago that was. With `nearsight` on somebody they don't get what's shot at them from further away than that either |
| Another version of a key: a second press, a stage, a strengthened one, a form | an object from `now`, the same one every time, not a new one | a button of its own |

On each skill, next to what the comment above the roster asks for:
- `aim` and the shape have to be true, the bots dodge and aim by them. An area that's no line, cone or circle brings `covers(from, a, p)`, and its own fire() uses that as well.
- `free: true` if it also makes sense to point it away from the enemy: dashes, blinks, what's put on the ground. Otherwise the bots only ever aim at and around them.
- `frees: true` if it can be pressed while held, like Olaf's R. The bots can press it once they've had time to notice.
- `of: 0` on a version of a key that belongs to the skill of another key, like what Hwei's W and E are while his Q book is open: rank and cooldown are that one's.
- `delay`: how many seconds after the end of its cast it hits, if it comes down later by itself. The bots aim that much further ahead.
- `power(me, foe) { ... }`: the damage it would do right now, before armor. Only if `dmg` isn't nearly all of it. That's how they know that something kills.
- `put(me, p) { ... }`: only if it has to be aimed past them to catch them, like Irelia's blades: where it has to go for somebody who's at p, { x, y }. The bots go on picking a p around the enemy, and a tap on a phone puts it there for the enemy's own place. `joins(me, p)`: the shape to show while aiming if what it hits isn't around that spot. On a skill that moves himself it's only for a tap.
- `aims(me, foe) { ... }`: only if the good places to aim at are special, as for Lunge. Up to 21 points { x, y }, always as many and in the same order. For a line that `drags` also `way`, where it points.
- `whom: ['friend', 'self']`: only for something that isn't for enemies, or not only. Without it, what's aimed is for enemies and what isn't is for himself. Nobody needs it in one against one.

**Names.** The same thing has the same name for everybody: stun, air, root, hush (silence), slow, haste, quick, numb, ghost, parry, evade, shield, drift, stuck, shred (less armor), bare (less magic resist),
stealth, revealed, blind (attacks miss), fear (runs away), charm and taunt (walks there), ground (no dashes), undying (v: health they can't fall below), doom, zombie. The last ten are everybody's from the start, even while only one has them:
`SHARED` in eyes.js. Everything else needs a name that no other champion uses. **Keys.** Everything he can do goes through walking, attacking and Q W E R.
**An R that somebody takes from its owner** (Sylas) keeps its name, so his button begins as what's known about the original. What he only has against the one it belongs to (numbers, places, vitals) gets no room of its own, its effects
are seen as that enemy's.
**`brain`** has to use every skill and every second press, not brilliantly, but sensibly. The trained bots learn their first steps from it, and are measured against it.

## Runes and items

Nothing extra. The bots see what the HUD shows: `cd` (of `rest`), `on` (of `keep`, else `time`), `stacks` (of `most`), `up`, and what `stats` add up to. What it does is measured by describe.js. If an entry keeps
something else a player would wait for, let one of these show it, as Grasp does with `stacks` and Aery with `up`. `when(k)` is for the scripted bots, the trained ones decide themselves.

## What training can't live with

Many fights run side by side, without pictures and in steps of 1/60 s instead of 1/120:
- Nothing that changes during a fight is kept outside of the fighters, their gear and `g`: no variables next to a table, nothing written on `this` in a kit or a skill. Fighters with the same sheet share those.
- No rule depends on what show() or say() put on the screen (moving what show() returned is fine). Time only from dt and g.t, no counting of steps. Chance only from Math.random().
- Names, the meaning of v and the order of the skills stay as they are once the bots have learned them. Numbers may change: a little doesn't matter, after a lot of it give the bots another run (README.md).

## Two examples: nothing is written for the bots, except where it says "add"

| | in the code | the bots see |
|---|---|---|
| Camille Q | effects `precise`, `follow`, `charging`, `twofold` (v: 1, or 2 when it's the strong one), second press from `now` | each with its time left, that she can press again, that she reaches further |
| W | aim 'cone' with range, inner, arc, exact. **Add** `power(me, foe) { return this.dmg + this.share * foe.max; }` | the cone and who's in it, 1.1 s ahead, and its damage |
| E | aim 'line', `free: true`. Pulled and hanging are `me.dash`, the dive has `hit`, `r` and `by` | every direction to fire it in, how long she still hangs, where the dive will hit |
| R, passive | `g.zones` with owner, x, y, r, t. Effect `adapted` for its rest, a shield with `only` | where it is and how long. Seconds until it's back, what kind of damage it stops |
| Jax passive, W, R | `quick` (v grows with the stacks), `empower`, `third` (v: 0 to 2), `grand` | how fast he is, what the next attack will do, how long that holds |
| E | `evade` with v: dodged so far, `r` and `by`, second press from `now`. **Add** `power()`: it grows with every attack he has dodged | that attacks won't work, when it goes off, which ways lead out of it, its damage by now |
