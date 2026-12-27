'use strict';
// Weights as learn.py keeps them (best.f32: plain numbers, part after part) and as the page has them: whole numbers from -127 to 127, with a scale for each input and the biases.
// A scale belongs to one input only, so a row that's added later doesn't change how the others are rounded. An empty row has the scale 0 and no numbers.
//   node weights.js best.f32 eyes.json out.json        makes the page's from the other one
const fs = require('fs'), path = require('path');
// Which parts the network has and how big they are is only written down once, in bots.js
const SIZES = 'WALKS, SPOTS, AIMS, LIVE, STATES, HAND, PRESS, SHEET, SITE, ABOUT, MINE, THEIRS, KEY, HELD, LAND, SETUP, SIDE, WIDE, DEEP, HEADS, SMALL, SAYS', code = fs.readFileSync(path.join(__dirname, 'bots.js'), 'utf8').replace('const TRAINED = [];', 'const TRAINED = who;');
const bots = who => new Function('who', 'CHAMPS', 'TAU', `${code}\nreturn { partsOf, landOf, sizes: { ${SIZES} } };`)(who, {}, 2 * Math.PI), partsOf = eyes => bots(eyes.who).partsOf(eyes);

function pack(floats, eyes) {
  const all = [];
  let o = 0;
  for (const [, ins, outs, bias] of partsOf(eyes)) {
    const w = floats.subarray(o, o += ins * outs), scale = new Float32Array(ins), q = new Int8Array(ins * outs);
    for (let i = 0; i < w.length; i++) scale[i / outs | 0] = Math.max(scale[i / outs | 0], Math.abs(w[i]) / 127);
    for (let i = 0; i < w.length; i++) q[i] = scale[i / outs | 0] ? Math.round(w[i] / scale[i / outs | 0]) : 0;
    all.push(Buffer.from(scale.buffer));
    if (bias) all.push(Buffer.from(floats.slice(o, o += outs).buffer));
    all.push(Buffer.from(q.buffer).filter((_, i) => scale[i / outs | 0]));
  }
  if (o !== floats.length) throw Error(`${floats.length} numbers don't fit ${o}`);
  const { who, ...rest } = eyes;
  return { eyes: rest, data: Buffer.concat(all).toString('base64') };
}
// The same again as plain numbers, as the page will have them
function unpack({ eyes, data }, who) {
  const raw = new Uint8Array(Buffer.from(data, 'base64')), out = [], floats = n => new Float32Array(raw.slice(at, at += n * 4).buffer);
  let at = 0;
  for (const [, ins, outs, bias] of partsOf({ who, ...eyes })) {
    const scale = floats(ins), b = bias ? floats(outs) : [], w = new Float32Array(ins * outs);
    for (let i = 0; i < w.length; i++) if (scale[i / outs | 0]) w[i] = (raw[at++] << 24 >> 24) * scale[i / outs | 0];
    out.push(w, b);
  }
  return join(out);
}
const join = lists => { const all = new Float32Array(lists.reduce((n, l) => n + l.length, 0)); let o = 0; for (const l of lists) { all.set(l, o); o += l.length; } return all; };
const load = file => { const b = fs.readFileSync(file); return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)); };
// A network that has learned nothing, to try things out with
const random = eyes => join(partsOf(eyes).flatMap(([, ins, outs, bias]) => [Float32Array.from({ length: ins * outs }, () => (Math.random() - .5) * 2 / Math.sqrt(ins)), bias ? new Float32Array(outs) : []]));
module.exports = { bots, partsOf, pack, unpack, load, random };
if (require.main === module) { const [from, eyes, out] = process.argv.slice(2), text = JSON.stringify(pack(load(from), JSON.parse(fs.readFileSync(eyes, 'utf8')))); fs.writeFileSync(out, text); console.log(`${out}: ${(text.length / 1e6).toFixed(2)} million characters`); }
