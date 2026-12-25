const fs = require('fs');
const path = require('path');
const vm = require('vm');
const root = path.join(__dirname, '..', 'src', 'js');
const ctx = { window: {}, console, Math, Date, Uint8Array, Int32Array, Map, Set, setTimeout: (fn) => fn() };
ctx.window.TL = {};
vm.createContext(ctx);
for (const f of ['00-core.js', '10-data.js', '20-world.js', '40-game.js']) {
  vm.runInContext(fs.readFileSync(path.join(root, f), 'utf8'), ctx, { filename: f });
}
const TL = ctx.window.TL;
const t0 = Date.now();
for (let g = 0; g < 3; g++) {
  const g0 = Date.now();
  const st = TL.newGame({ seed: 4242 + g * 101 });
  for (let r = 0; r < 40; r++) {
    for (let f = 0; f < st.factions.length; f++) TL.aiTurn(st, f);
    if (st.phase === 'over') break;
    TL.advanceRound(st);
    if (st.phase === 'over') break;
  }
  console.log('game', g, 'turn', st.turn, 'phase', st.phase, 'ms', Date.now() - g0,
    'cities', st.tiles.filter(t => t.owner != null).length, 'units', st.units.length);
}
console.log('total ms', Date.now() - t0);
