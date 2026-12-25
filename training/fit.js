'use strict';
// Puts the trained bots into a page:   node fit.js page.html runs/main out.html        out.html can be the same page. Takes best.f32 from there, or last.f32 as long as there's no best one
// Two places change, everything else stays as it is, letter for letter:
//   1. in the sim block everything from the headline TRAINED BOTS to the end is replaced by bots.js, with the champions the network knows in TRAINED.
//      ORDER and champion() are in there as before
//   2. the line in the weights block: loadNet({ eyes: what the bots look at, data: the weights })
// The menu needs no change. It asks TRAINED and trainedFor(key, foe), and they mean the same as before, only that nearly everybody is in there now. A champion
// who comes later isn't, and the menu says so by itself.
const fs = require('fs'), path = require('path'), { HEADLINE, botsFor } = require('./world.js'), { clashes, top } = require('./names.js'), { pack, load } = require('./weights.js');
const [, , page, run, out] = process.argv, read = f => fs.readFileSync(f, 'utf8');
if (!out) { console.log('node fit.js page.html runs/main out.html'); process.exit(1); }
const weights = ['best.f32', 'last.f32'].map(f => path.join(run, f)).find(f => fs.existsSync(f));
const html = read(page), crlf = html.includes('\r\n'), text = html.replace(/\r\n/g, '\n'), eyes = JSON.parse(read(path.join(run, 'eyes.json')));
const block = id => { const open = `<script id="${id}">`, from = text.indexOf(open) + open.length, to = text.indexOf('</script>', from); if (from < open.length || to < 0) throw Error(`no ${id} block`); return [from, to]; };
const [simFrom, simTo] = block('sim'), at = text.indexOf(HEADLINE), [wFrom, wTo] = block('weights');
if (at < simFrom || at > simTo || /^champion\(/m.test(text.slice(at, simTo))) throw Error('the trained bots have to be the last thing in the sim block, and the new champions in a block of their own');
const bots = botsFor(eyes.who), line = `\nloadNet(${JSON.stringify(pack(load(weights), eyes))});\n`, lines = p => text.slice(0, p).split('\n').length;
const made = wFrom > simTo ? text.slice(0, at) + bots + text.slice(simTo, wFrom) + line + text.slice(wTo) : text.slice(0, wFrom) + line + text.slice(wTo, at) + bots + text.slice(simTo);

// does everything still fit together?
const wrong = [], blocks = Object.fromEntries([...made.matchAll(/<script id="(\w+)">([\s\S]*?)<\/script>/g)].map(m => [m[1], m[2]]));
const twice = clashes(blocks); if (twice.length) wrong.push(`names used twice: ${twice.join(', ')}`);
const gone = top(text.slice(at, simTo)).filter(n => !top(bots).includes(n)), rest = Object.entries(blocks).filter(([id]) => id !== 'weights').map(([, code]) => code.replace(bots, '').replace(/\/\/.*$|\/\*[\s\S]*?\*\//gm, '')).join('\n');
for (const n of gone) if (new RegExp(`(?<![\\w.$'"])${n}(?![\\w$'"])`).test(rest)) wrong.push(`${n} was in the old bots and is used elsewhere`);
const odd = made.match(/[^\x00-\x7F]/); if (odd) wrong.push(`not plain ASCII: ${JSON.stringify(made.slice(Math.max(0, odd.index - 30), odd.index + 10))}`);
if (wrong.length) { console.log(`WRONG, so ${out} isn't written:\n` + wrong.map(x => '- ' + x).join('\n')); process.exit(1); }
fs.writeFileSync(out, crlf ? made.replace(/\n/g, '\r\n') : made);
console.log(`${out}: lines ${lines(at)} to ${lines(simTo) - 1} are now the ${bots.split('\n').length - 1} of bots.js, line ${lines(wFrom) + 1} the weights, ${(line.length / 1e6).toFixed(2)} million characters instead of ${((wTo - wFrom) / 1e6).toFixed(2)}. ${(made.length / 1e6).toFixed(2)} million in all. ${eyes.who.length} champions`);
