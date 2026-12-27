'use strict';
// The game without a page, as one function in this very world, which is several times faster than a sandbox.
//   const w = world('snapshot.html', { want: 'newGame, step, CHAMPS', champs: ['garen.js'], quiet: true });
// want: the game's top-level names to hand out     champs: files with champion() calls     more: code to add at the end
// quiet: pictures and floating numbers aren't kept, nothing else changes. dice(v): where the random numbers are, to play fights side by side
// eyes: the new bots from bots.js instead of the ones in the page, with what they look at (eyes.js)     old: the page's own bots and weights as well, for brain 'old'
const fs = require('fs'), path = require('path');
const { FAST, FASTER, EFFECTS, GHOSTS, everywhere, ALIKE } = require('./fast.js');
const read = f => fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n');
const once = (code, from, to) => { if (code.split(from).length !== 2) throw Error(`not there exactly once: ${from}`); return code.replace(from, typeof to === 'function' ? to : () => to); };

// The page's block of trained bots starts at its headline and goes on to the end of the sim. fit.js puts the new one into a page the same way.
const HEADLINE = '/* =========================== TRAINED BOTS';
const botsFor = who => once(read(path.join(__dirname, 'bots.js')), 'const TRAINED = [];', `const TRAINED = ${JSON.stringify(who).replace(/"/g, "'").replace(/,/g, ', ')};`);
function swapBots(sim, eyes, oldWeights) {
  const at = sim.indexOf(HEADLINE), mine = sim.slice(at), who = eyes.who || [];
  if (at < 0 || sim.indexOf(HEADLINE, at + 1) > 0 || /^champion\(/m.test(mine)) throw Error('there has to be one block of trained bots at the end of the sim, and the new champions in a block of their own');
  let bots = once(botsFor(who), 'let EYES = null;', () => `let EYES = ${JSON.stringify(eyes)};`);
  if (oldWeights) {                                        // both kinds in one game: the old ones live in a function of their own, and brain 'old' gets them
    const own = [[/function champion\([\s\S]*?\n}\n/, ''], [/const ORDER = .*\n/, ''], [/const OBS = .*\n/, `const OBS = ${oldWeights.match(/"layers":\[\[(\d+)/)[1]};\n`]].reduce((code, [from, to]) => code.replace(from, to), mine);
    bots = once(bots, 'function decide(g, me) {', 'function decide(g, me) {\n  if (me.brain.old) return OLD.decide(g, me);') + `\nconst OLD = (() => {\n${own}\n${oldWeights}\nreturn { decide, trainedBrain, trainedFor };\n})();\n`;
    sim = once(sim, "brain === 'trained' ? trainedBrain()", "brain === 'old' ? { ...OLD.trainedBrain(), old: true } : brain === 'trained' ? trainedBrain()");
  }
  return sim.slice(0, sim.indexOf(HEADLINE)) + bots;
}

let state = 1;
const seed = v => { state = v | 0; };
const roll = () => { state = (state + 0x6D2B79F5) | 0; let t = Math.imul(state ^ (state >>> 15), 1 | state); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

module.exports = (file, { want = 'newGame, step', champs = [], quiet = false, fast = false, faster = false, more = '', weights = false, eyes = null, old = false } = {}) => {
  const html = read(file), block = id => (html.match(new RegExp(`<script id="${id}">([\\s\\S]*?)</script>`)) || [])[1];
  let sim = block('sim');
  if (quiet) {
    sim = once(sim, 'const v = { kind, t: 0, T, ...o }; g.vis.push(v); return v; };', 'return { kind, t: 0, T, ...o }; };');
    sim = once(sim, "const say = (g, f, text, color = '#fff', size = 16) =>\n  show(g, 'text', .9, { x: f.x + rnd(-35, 35), y: Math.max(100, f.y - f.r - 92), text, color, size, side: f.side });", 'const say = () => { Math.random(); };');
  }
  // All of a list or nothing, since some of it belongs together. What the page already has is skipped
  const quicken = list => {
    const slow = sim;
    try { for (const [from, to] of list) if (!to || !sim.includes(to)) sim = once(sim, from, to); return true; }
    catch (e) { console.error(`The game has changed where fast.js makes it faster, so it runs slower now. Everything else works. ${e.message}`); sim = slow; return false; }
  };
  fast = (fast || faster) && quicken(FAST); faster = faster && fast && quicken(FASTER);
  if (eyes) sim = swapBots(sim, eyes, old ? block('weights') : '');
  let code = [sim, block('champions'), ...champs.map(read), block('runes'), block('items'), weights ? block('weights') : ''];
  code.push(fast ? ALIKE(code.join('\n')) : '', faster ? GHOSTS : '', more, `return { ${want} };`);
  if (faster) { code = code.map(everywhere); code[0] = EFFECTS(code.join('\n')) + read(path.join(__dirname, 'alike.js')) + code[0]; }
  Math.random = roll;
  return Object.assign(new Function(code.join('\n'))(), { text: code, faster, seed, dice: v => { const old = state; if (v !== undefined) state = v; return old; } });
};
module.exports.HEADLINE = HEADLINE; module.exports.botsFor = botsFor;
