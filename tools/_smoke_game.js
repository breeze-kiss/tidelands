/* node smoke test: play 20 full AI-vs-AI campaigns, look for crashes and stalls */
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

let wins = [0, 0, 0, 0], errors = 0, turnsUsed = [];
for (let g = 0; g < 20; g++) {
  const st = TL.newGame({ seed: 4242 + g * 101 });
  try {
    for (let round = 0; round < 40; round++) {
      for (let f = 0; f < st.factions.length; f++) TL.aiTurn(st, f);
      if (st.phase === 'over') break;
      TL.advanceRound(st);
      if (st.phase === 'over') break;
    }
  } catch (e) {
    errors++;
    console.log('ERROR seed', st.seed, e.stack.split('\n').slice(0, 3).join('\n'));
    continue;
  }
  turnsUsed.push(st.turn);
  const w = st.winner === null ? 9 : st.winner;
  wins[w] = (wins[w] || 0) + 1;
  if (g === 0) {
    console.log('cities', st.factions.map((f, i) => TL.cityCount(st, i)), 'units', st.factions.map((f, i) => TL.unitCount(st, i)),
      'stars', st.factions.map((f) => f.stars), 'tide', st.tide, 'turn', st.turn, 'winner', st.winner);
    console.log('last log:', st.log.slice(-6).map((l) => l.text).join(' | '));
  }
}
console.log('winners', wins, 'errors', errors, 'turns', turnsUsed.join(','));
