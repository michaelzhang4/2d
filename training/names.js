'use strict';
// Top-level names that two blocks of a page both declare. All of them share one scope, so that would stop the page from working.
const top = code => {
  const out = [];
  for (const m of code.matchAll(/^(?:const|let|var) (.*)$/gm)) {      // const a = 1, b = [2, 3], { c } = d;
    let depth = 0, start = true, line = m[1];
    for (let i = 0; i < line.length; i++) {
      const c = line[i];
      if (start) { const n = line.slice(i).match(/^\s*([\w$]+)/); if (n) { out.push(n[1]); i += n[0].length - 1; start = false; continue; } const d = line.slice(i).match(/^\s*[{[]([^}\]]*)[}\]]/); if (d) { out.push(...d[1].split(',').map(x => x.split(':').pop().split('=')[0].trim()).filter(Boolean)); i += d[0].length - 1; start = false; continue; } start = false; }
      if ('([{'.includes(c)) depth++; else if (')]}'.includes(c)) depth--;
      else if (c === "'" || c === '`' || c === '"') { const e = line.indexOf(c, i + 1); if (e < 0) break; i = e; }
      else if (c === '/' && line[i + 1] === '/') break;
      else if (c === ',' && !depth) start = true;
    }
  }
  for (const m of code.matchAll(/^(?:async )?function\*? ([\w$]+)/gm)) out.push(m[1]);
  return out;
};
const clashes = blocks => { const seen = {}, twice = []; for (const [id, code] of Object.entries(blocks)) for (const n of top(code)) { if (seen[n]) twice.push(`${n} (${seen[n]}, ${id})`); else seen[n] = id; } return twice; };
module.exports = { top, clashes };
