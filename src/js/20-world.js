/* TIDELANDS · world generation, terrain queries, vision, pathfinding */
(function () {
  const TL = (window.TL = window.TL || {});

  TL.inBounds = function (state, x, y) {
    return x >= 0 && y >= 0 && x < state.W && y < state.H;
  };

  TL.tileAt = function (state, x, y) {
    if (!TL.inBounds(state, x, y)) return null;
    return state.tiles[y * state.W + x];
  };

  TL.unitAt = function (state, x, y) {
    for (let i = 0; i < state.units.length; i++) {
      const u = state.units[i];
      if (u.x === x && u.y === y && u.hp > 0) return u;
    }
    return null;
  };

  TL.unitById = function (state, id) {
    return state.units.find((u) => u.id === id) || null;
  };

  TL.isWater = function (state, t) {
    if (!t) return true;
    if (t.t === 'deep') return true;
    if (t.t === 'flat') return state.tide === 'high';
    return false;
  };

  TL.passable = function (state, t) {
    if (!t) return false;
    if (t.t === 'deep' || t.t === 'mountain') return false;
    if (t.t === 'flat' && state.tide === 'high') return false;
    return true;
  };

  TL.willFlood = function (state, t) {
    return t && t.t === 'flat' && state.tide === 'low';
  };

  TL.floodIn = function (state) {
    return state.tide === 'low' ? state.tideLeft : -1;
  };

  /* ---------------- world generation ---------------- */
  TL.generateWorld = function (seed, factionCount) {
    const W = TL.CONFIG.W, H = TL.CONFIG.H;
    const rng = TL.mulberry32(seed);
    const n1 = TL.makeNoise(seed);
    const n2 = TL.makeNoise((seed ^ 0x9e3779b9) >>> 0);
    const tiles = [];

    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const edge = Math.min(x, y, W - 1 - x, H - 1 - y);
        const mask = Math.min(1, edge / 2.6);
        const base = n1.fbm(x * 0.19 + 11.3, y * 0.19 + 4.7, 4);
        /* keep a real ocean frame: noise decides the coast, the mask sinks the border */
        let h = base - 0.415 - (1 - mask) * 0.32;
        h += (n2.value(x * 0.55 + 3.1, y * 0.55 + 8.4) - 0.5) * 0.05;

        let t = 'deep';
        if (h > 0.258) t = 'mountain';
        else if (h > 0.002) t = n2.fbm(x * 0.31, y * 0.31, 2) > 0.56 ? 'forest' : 'plain';
        else if (h > -0.068) t = 'flat';

        tiles.push({
          x, y, t, h, pool: false, pooled: false,
          village: false, city: false, owner: -1, level: 0, name: ''
        });
      }
    }

    const at = (x, y) => (x < 0 || y < 0 || x >= W || y >= H ? null : tiles[y * W + x]);

    /* clean single-tile islands and puddles */
    for (let i = 0; i < tiles.length; i++) {
      const t = tiles[i];
      if (t.t === 'deep' || t.t === 'flat') continue;
      let landN = 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const o = at(t.x + dx, t.y + dy);
        if (o && (o.t === 'plain' || o.t === 'forest' || o.t === 'mountain' || o.t === 'flat')) landN++;
      }
      if (landN === 0) t.t = 'flat';
    }

    /* keep mountain ranges short so they read as ridges, not as walled-off plains */
    {
      const seenM = new Uint8Array(W * H);
      for (let i = 0; i < tiles.length; i++) {
        const t0 = tiles[i];
        if (t0.t !== 'mountain' || seenM[i]) continue;
        const group = [];
        const st = [i];
        seenM[i] = 1;
        while (st.length) {
          const cur = st.pop();
          group.push(cur);
          const cx = cur % W, cy = (cur / W) | 0;
          for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            const o = at(cx + dx, cy + dy);
            if (!o || o.t !== 'mountain') continue;
            const oi = o.y * W + o.x;
            if (seenM[oi]) continue;
            seenM[oi] = 1;
            st.push(oi);
          }
        }
        for (let k = 5; k < group.length; k++) {
          const o = tiles[group[k]];
          o.t = rng() < 0.5 ? 'forest' : 'plain';
        }
      }
    }

    /* smooth the coastline once: kills the checkerboard speckle the noise leaves */
    {
      const snap = tiles.map((t) => t.t);
      const landAt = (x, y) => {
        if (x < 0 || y < 0 || x >= W || y >= H) return false;
        return snap[y * W + x] !== 'deep';
      };
      for (const t of tiles) {
        let landN = 0;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            if (!dx && !dy) continue;
            if (landAt(t.x + dx, t.y + dy)) landN++;
          }
        }
        const land = snap[t.y * W + t.x] !== 'deep';
        if (!land && landN >= 5) t.t = 'flat';
        else if (land && landN <= 1) t.t = 'deep';
      }
    }

    /* sand belongs to the coast: an inland flat is just low grass */
    for (const t of tiles) {
      if (t.t !== 'flat') continue;
      let waterN = 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) {
        const o = at(t.x + dx, t.y + dy);
        if (!o || o.t === 'deep') waterN++;
      }
      if (!waterN) t.t = 'plain';
    }

    /* tide pools on some flats */
    for (const t of tiles) {
      if (t.t === 'flat' && rng() < 0.3) t.pool = true;
    }

    /* passable-land components (mountain blocks movement, but for island grouping count it as land) */
    const comp = new Int32Array(W * H).fill(-1);
    let compCount = 0;
    const compSize = [];
    for (let i = 0; i < tiles.length; i++) {
      const t = tiles[i];
      if (comp[i] !== -1 || t.t === 'deep' || t.t === 'flat') continue;
      const q = [i];
      comp[i] = compCount;
      let size = 0;
      while (q.length) {
        const cur = q.pop();
        size++;
        const cx = cur % W, cy = (cur / W) | 0;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const o = at(cx + dx, cy + dy);
          if (!o) continue;
          const oi = o.y * W + o.x;
          if (comp[oi] !== -1) continue;
          if (o.t === 'deep' || o.t === 'flat') continue;
          comp[oi] = compCount;
          q.push(oi);
        }
      }
      compSize.push(size);
      compCount++;
    }
    let mainComp = 0;
    for (let i = 1; i < compSize.length; i++) if (compSize[i] > compSize[mainComp]) mainComp = i;

    /* starting tiles: far apart, on the main island, with breathing room */
    const candidates = tiles.filter((t) => {
      const i = t.y * W + t.x;
      if (comp[i] !== mainComp) return false;
      if (t.x < 3 || t.y < 3 || t.x > W - 4 || t.y > H - 4) return false;
      if (t.t !== 'plain' && t.t !== 'forest') return false;
      let landN = 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const o = at(t.x + dx, t.y + dy);
        if (o && (o.t === 'plain' || o.t === 'forest')) landN++;
      }
      return landN >= 2;
    });
    for (const c of candidates) {
      let n = 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const o = at(c.x + dx, c.y + dy);
        if (o && (o.t === 'plain' || o.t === 'forest')) n++;
      }
      c.landN = n;
    }

    const starts = [];
    if (candidates.length) {
      const first = candidates[Math.floor(rng() * candidates.length)];
      starts.push({ x: first.x, y: first.y });
      /* farthest-point sampling: every new capital sits as far as possible from the others */
      while (starts.length < factionCount) {
        let best = null, bestScore = -1, bestD = -1;
        for (const c of candidates) {
          if (starts.some((s) => s.x === c.x && s.y === c.y)) continue;
          let minD = 999;
          for (const s of starts) minD = Math.min(minD, Math.abs(c.x - s.x) + Math.abs(c.y - s.y));
          /* distance first, open ground as the tie-breaker */
          const score = minD * 10 + (c.landN || 0);
          if (score > bestScore) { bestScore = score; bestD = minD; best = c; }
        }
        if (!best || bestD < 3) break;
        starts.push({ x: best.x, y: best.y });
      }
    }
    /* fallback only if the island is genuinely tiny */
    while (starts.length < factionCount && candidates.length) {
      let best = null, bestD = -1;
      for (const c of candidates) {
        let minD = 999;
        for (const s of starts) minD = Math.min(minD, Math.abs(c.x - s.x) + Math.abs(c.y - s.y));
        if (minD > bestD) { bestD = minD; best = c; }
      }
      if (!best || bestD < 1) break;
      starts.push({ x: best.x, y: best.y });
    }

    /* neutral villages */
    const villages = [];
    const tryVillage = (t) => {
      if (t.t !== 'plain' || t.village) return false;
      if (starts.some((s) => Math.abs(s.x - t.x) + Math.abs(s.y - t.y) < 3)) return false;
      if (villages.some((v) => Math.abs(v.x - t.x) + Math.abs(v.y - t.y) < 3)) return false;
      t.village = true;
      t.name = TL.cityName(rng);
      villages.push(t);
      return true;
    };

    /* two extra villages near each capital so every tribe can expand */
    for (const s of starts) {
      const near = tiles
        .filter((t) => t.t === 'plain' && !t.village)
        .filter((t) => {
          const d = Math.abs(t.x - s.x) + Math.abs(t.y - s.y);
          return d >= 3 && d <= 4;
        })
        .sort(() => rng() - 0.5);
      let placed = 0;
      for (const t of near) {
        if (placed >= 2) break;
        if (tryVillage(t)) placed++;
      }
    }
    /* scattered neutral villages, scaled to map area so big seas stay worth sailing */
    const scatterTarget = Math.max(5, Math.round((5 * W * H) / 289) + (factionCount - 3) * 2);
    const scattered = tiles.filter((t) => t.t === 'plain' && !t.village).sort(() => rng() - 0.5);
    let placed = 0;
    for (const t of scattered) {
      if (placed >= scatterTarget) break;
      if (tryVillage(t)) placed++;
    }

    return { tiles, W, H, starts, seed };
  };

  /* ---------------- vision ---------------- */
  TL.recomputeVision = function (state, f) {
    const W = state.W, H = state.H;
    const vis = state.vis[f];
    const seen = state.explored[f];
    if (!vis || !seen) return;
    vis.fill(0);
    const mark = (cx, cy, r) => {
      for (let y = Math.max(0, cy - r); y <= Math.min(H - 1, cy + r); y++) {
        for (let x = Math.max(0, cx - r); x <= Math.min(W - 1, cx + r); x++) {
          if (Math.abs(x - cx) + Math.abs(y - cy) > r) continue;
          const i = y * W + x;
          vis[i] = 1;
          seen[i] = 1;
        }
      }
    };
    for (const u of state.units) {
      if (u.owner !== f || u.hp <= 0) continue;
      const t = TL.tileAt(state, u.x, u.y);
      let r = TL.CONFIG.visionUnit;
      if (t && t.t === 'mountain') r++;
      mark(u.x, u.y, r);
    }
    for (const t of state.tiles) {
      if (t.owner === f) mark(t.x, t.y, TL.CONFIG.visionCity);
    }
  };

  TL.visibleTo = function (state, f, x, y) {
    if (!TL.inBounds(state, x, y)) return false;
    return !!(state.vis[f] && state.vis[f][y * state.W + x]);
  };

  TL.exploredBy = function (state, f, x, y) {
    if (!TL.inBounds(state, x, y)) return false;
    return !!(state.explored[f] && state.explored[f][y * state.W + x]);
  };

  /* ---------------- movement ---------------- */
  TL.moveRange = function (state, unit) {
    const spec = TL.UNITS[unit.type];
    const res = new Map();
    const startKey = unit.y * state.W + unit.x;
    res.set(startKey, 0);
    const q = [[unit.x, unit.y, 0]];
    const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    while (q.length) {
      const [x, y, c] = q.shift();
      if (c >= spec.move) continue;
      for (const [dx, dy] of dirs) {
        const nx = x + dx, ny = y + dy;
        const t = TL.tileAt(state, nx, ny);
        if (!t || !TL.passable(state, t)) continue;
        if (TL.unitAt(state, nx, ny)) continue;
        const key = ny * state.W + nx;
        const nc = c + 1;
        if (res.has(key) && res.get(key) <= nc) continue;
        res.set(key, nc);
        q.push([nx, ny, nc]);
      }
    }
    res.delete(startKey);
    return res;
  };

  TL.canAttack = function (state, unit, target) {
    if (!target || target.hp <= 0 || target.owner === unit.owner) return false;
    if (unit.attacked) return false;
    const spec = TL.UNITS[unit.type];
    if (unit.type === 'catapult' && unit.moved) return false;
    const d = TL.manhattan(unit.x, unit.y, target.x, target.y);
    return d >= 1 && d <= spec.range;
  };

  /* BFS toward a target; returns the walked path (excluding start tile) */
  TL.pathToward = function (state, unit, tx, ty, maxSteps) {
    const W = state.W, H = state.H;
    maxSteps = maxSteps || 8;
    const start = unit.y * W + unit.x;
    const prev = new Int32Array(W * H).fill(-2);
    prev[start] = -1;
    const q = [start];
    let best = start, bestScore = TL.manhattan(unit.x, unit.y, tx, ty);
    const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    let head = 0;
    const depth = new Int32Array(W * H);
    while (head < q.length) {
      const cur = q[head++];
      const cx = cur % W, cy = (cur / W) | 0;
      if (cx === tx && cy === ty) { best = cur; break; }
      if (depth[cur] >= maxSteps) continue;
      for (const [dx, dy] of dirs) {
        const nx = cx + dx, ny = cy + dy;
        const t = TL.tileAt(state, nx, ny);
        if (!t || !TL.passable(state, t)) continue;
        const ni = ny * W + nx;
        if (prev[ni] !== -2) continue;
        const occ = TL.unitAt(state, nx, ny);
        if (occ && occ.id !== unit.id && !(nx === tx && ny === ty)) continue;
        prev[ni] = cur;
        depth[ni] = depth[cur] + 1;
        q.push(ni);
        const score = TL.manhattan(nx, ny, tx, ty);
        if (score < bestScore) { bestScore = score; best = ni; }
      }
    }
    const path = [];
    let cur = best;
    if (cur === start) return path;
    while (cur !== -1 && cur !== start) {
      path.push({ x: cur % W, y: (cur / W) | 0 });
      cur = prev[cur];
      if (cur === -2) break;
    }
    path.reverse();
    return path;
  };

  /* nearest tile that stays dry when the tide comes in */
  TL.nearestSafe = function (state, unit) {
    const W = state.W, H = state.H;
    const seen = new Set([unit.y * W + unit.x]);
    const q = [[unit.x, unit.y, []]];
    const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    let head = 0;
    while (head < q.length) {
      const [x, y, path] = q[head++];
      if (path.length > 0) {
        const t = TL.tileAt(state, x, y);
        if (t && t.t !== 'flat' && TL.passable(state, t) && !TL.unitAt(state, x, y)) return path;
      }
      if (path.length >= 3) continue;
      for (const [dx, dy] of dirs) {
        const nx = x + dx, ny = y + dy;
        const t = TL.tileAt(state, nx, ny);
        if (!t || !TL.passable(state, t)) continue;
        const key = ny * W + nx;
        if (seen.has(key)) continue;
        seen.add(key);
        q.push([nx, ny, path.concat([{ x: nx, y: ny }])]);
      }
    }
    return [];
  };
})();
