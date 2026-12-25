/* node smoke test: map distribution + world queries (no browser needed) */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.join(__dirname, '..', 'src', 'js');
const ctx = { window: {}, console, Math, Date };
ctx.window.TL = {};
vm.createContext(ctx);
for (const f of ['00-core.js', '10-data.js', '20-world.js']) {
  vm.runInContext(fs.readFileSync(path.join(root, f), 'utf8'), ctx, { filename: f });
}
const TL = ctx.window.TL;

const counts = { deep: 0, flat: 0, plain: 0, forest: 0, mountain: 0, total: 0 };
let minStarts = 99, maxStarts = 0, villages = 0, pool = 0, maps = 40;
let minCapDist = 99, closeCaps = 0, nearVillages = 0;
for (let s = 0; s < maps; s++) {
  const w = TL.generateWorld(1000 + s * 7919, 3);
  for (const t of w.tiles) { counts[t.t]++; counts.total++; if (t.pool) pool++; }
  minStarts = Math.min(minStarts, w.starts.length);
  maxStarts = Math.max(maxStarts, w.starts.length);
  villages += w.tiles.filter(t => t.village).length;
  for (let i = 0; i < w.starts.length; i++) {
    for (let j = i + 1; j < w.starts.length; j++) {
      const d = Math.abs(w.starts[i].x - w.starts[j].x) + Math.abs(w.starts[i].y - w.starts[j].y);
      minCapDist = Math.min(minCapDist, d);
      if (d < 4) closeCaps++;
    }
  }
  for (const v of w.tiles.filter(t => t.village)) {
    if (w.starts.some(s2 => Math.abs(s2.x - v.x) + Math.abs(s2.y - v.y) < 3)) nearVillages++;
  }
  if (s === 0) {
    let rows = [];
    for (let y = 0; y < w.H; y++) {
      let row = '';
      for (let x = 0; x < w.W; x++) {
        const t = w.tiles[y * w.W + x];
        row += t.village ? 'V' : t.t === 'deep' ? '~' : t.t === 'flat' ? '-' : t.t === 'plain' ? '.' : t.t === 'forest' ? 'f' : '^';
      }
      rows.push(row);
    }
    console.log('sample map:\n' + rows.join('\n'));
    console.log('starts', JSON.stringify(w.starts));
  }
}
const pct = k => ((counts[k] / counts.total) * 100).toFixed(1) + '%';
console.log(`terrain: deep ${pct('deep')} flat ${pct('flat')} plain ${pct('plain')} forest ${pct('forest')} mountain ${pct('mountain')}`);
console.log(`starts min/max: ${minStarts}/${maxStarts}, villages avg ${(villages / maps).toFixed(1)}, flats avg ${(pool / maps).toFixed(1)}`);
console.log(`closest capitals ${minCapDist}, pairs under 4: ${closeCaps}, villages hugging a capital: ${nearVillages}`);
