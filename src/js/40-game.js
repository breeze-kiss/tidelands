/* TIDELANDS · rules: turns, economy, combat, cities, tech, AI, tide */
(function () {
  const TL = (window.TL = window.TL || {});

  TL.damageOf = function (atk, def) {
    return Math.max(1, Math.round((4.5 * atk * atk) / (atk + def)));
  };

  TL.tileOfUnit = function (state, u) {
    return TL.tileAt(state, u.x, u.y);
  };

  TL.incomeOf = function (state, f) {
    let n = 0;
    for (const t of state.tiles) {
      if (t.owner !== f) continue;
      n += TL.CONFIG.cityIncome + (state.factions[f].techs.trade ? 1 : 0);
    }
    return n;
  };

  TL.cityCount = function (state, f) {
    let n = 0;
    for (const t of state.tiles) if (t.owner === f) n++;
    return n;
  };

  TL.unitCount = function (state, f) {
    let n = 0;
    for (const u of state.units) if (u.owner === f) n++;
    return n;
  };

  TL.scoreOf = function (state, f) {
    return TL.cityCount(state, f) * 100 + TL.unitCount(state, f) * 20 + state.factions[f].stars + Object.keys(state.factions[f].techs).length * 30;
  };

  TL.alive = function (state, f) {
    return TL.cityCount(state, f) > 0 || TL.unitCount(state, f) > 0;
  };

  TL.log = function (state, text, color) {
    state.log.push({ text, color: color || null, turn: state.turn });
    if (state.log.length > 40) state.log.shift();
  };

  TL.spawnUnit = function (state, f, type, x, y, exhausted) {
    const spec = TL.UNITS[type];
    const u = {
      id: state.nextId++, owner: f, type, x, y, hp: spec.hp,
      moved: !!exhausted, attacked: !!exhausted, acted: !!exhausted,
      vx: x, vy: y, bob: Math.random() * 6.28, flash: 0
    };
    state.units.push(u);
    return u;
  };

  TL.freeSpotNear = function (state, x, y, avoidCenter) {
    if (!avoidCenter && !TL.unitAt(state, x, y) && TL.passable(state, TL.tileAt(state, x, y))) return { x, y };
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) {
      const t = TL.tileAt(state, x + dx, y + dy);
      if (t && TL.passable(state, t) && !TL.unitAt(state, x + dx, y + dy)) return { x: x + dx, y: y + dy };
    }
    return { x, y };
  };

  TL.newGame = function (opts) {
    opts = opts || {};
    const seed = opts.seed || Math.floor(Math.random() * 1e9);
    const world = TL.generateWorld(seed, TL.CONFIG.factions);
    const state = {
      seed,
      W: world.W,
      H: world.H,
      tiles: world.tiles,
      units: [],
      factions: [],
      turn: 1,
      maxTurns: TL.CONFIG.maxTurns,
      tide: 'low',
      tideLeft: TL.CONFIG.tidePeriod,
      phase: 'play',
      winner: null,
      player: 0,
      nextId: 1,
      log: [],
      vis: [],
      explored: [],
      floats: [],
      stats: { kills: 0, captures: 0, drowned: 0 }
    };

    for (let i = 0; i < TL.CONFIG.factions; i++) {
      const t = TL.TRIBES[i % TL.TRIBES.length];
      state.factions.push({
        i,
        name: t.name,
        color: t.color,
        dark: t.dark,
        ink: t.ink,
        isAI: i !== 0,
        stars: TL.CONFIG.startStars,
        techs: {},
        capital: t.home
      });
      state.vis.push(new Uint8Array(world.W * world.H));
      state.explored.push(new Uint8Array(world.W * world.H));
    }

    world.starts.forEach((s, i) => {
      const t = TL.tileAt(state, s.x, s.y);
      t.village = true;
      t.city = true;
      t.owner = i;
      t.level = 1;
      t.t = t.t === 'forest' ? 'plain' : t.t;
      t.name = i === 0 ? TL.TRIBES[0].home : TL.cityName(TL.mulberry32(seed + i * 31));
      const spot = TL.freeSpotNear(state, s.x, s.y, true);
      TL.spawnUnit(state, i, 'warrior', spot.x, spot.y, false);
    });

    for (let f = 0; f < state.factions.length; f++) TL.recomputeVision(state, f);
    TL.log(state, 'The tide is out. Claim the shore before it returns.', '#9fd8d2');
    return state;
  };

  /* ---------------- movement & combat ---------------- */
  TL.playerMove = function (state, unit, x, y) {
    if (unit.owner !== state.player || unit.acted || unit.moved) return false;
    const range = TL.moveRange(state, unit);
    const key = y * state.W + x;
    if (!range.has(key)) return false;
    if (TL.unitAt(state, x, y)) return false;
    unit.x = x;
    unit.y = y;
    unit.moved = true;
    TL.fx.move();
    TL.afterMove(state, unit);
    /* a unit gets one move a turn; catapults cannot shoot after moving */
    if (!unit.acted && unit.type === 'catapult') unit.acted = true;
    return true;
  };

  TL.afterMove = function (state, unit) {
    const t = TL.tileAt(state, unit.x, unit.y);
    if (!t) return;
    if (t.pool && !t.pooled) {
      t.pooled = true;
      state.factions[unit.owner].stars += 2;
      TL.log(state, `${state.factions[unit.owner].name} skimmed a tide pool (+2 stars).`, state.factions[unit.owner].color);
      TL.fx.text(unit.x, unit.y, '+2', '#f6d365');
      TL.fx.burst(unit.x, unit.y, '#7fe3ff');
    }
    if (t.village && t.owner !== unit.owner) {
      TL.capture(state, unit, t);
    }
    TL.recomputeVision(state, state.player);
    TL.checkEnd(state);
  };

  TL.capture = function (state, unit, t) {
    const f = state.factions[unit.owner];
    const wasNeutral = t.owner === -1;
    t.owner = unit.owner;
    t.city = true;
    t.level = Math.max(1, t.level);
    if (!t.name) t.name = TL.cityName(TL.mulberry32(state.seed + t.x * 97 + t.y));
    if (wasNeutral) f.stars += 2;
    unit.acted = true;
    unit.moved = true;
    state.stats.captures++;
    TL.log(state, `${f.name} took ${t.name}${wasNeutral ? ' (+2 stars)' : ''}.`, f.color);
    TL.fx.text(t.x, t.y, wasNeutral ? '+2' : 'CAPTURED', wasNeutral ? '#f6d365' : f.color);
    TL.fx.burst(t.x, t.y, f.color);
    TL.Audio.capture();
    TL.recomputeVision(state, unit.owner);
  };

  TL.playerAttack = function (state, attacker, target) {
    if (attacker.owner !== state.player || !TL.canAttack(state, attacker, target)) return false;
    TL.resolveAttack(state, attacker, target);
    TL.afterAction(state);
    return true;
  };

  TL.resolveAttack = function (state, a, b) {
    const sa = TL.UNITS[a.type], sb = TL.UNITS[b.type];
    const dmg = TL.damageOf(sa.atk, sb.def);
    b.hp -= dmg;
    a.attacked = true;
    a.acted = true;
    a.flash = 0.25;
    b.flash = 0.35;
    TL.fx.text(b.x, b.y, '-' + dmg, '#ffd9cd');
    TL.fx.burst(b.x, b.y, '#ffb199');
    TL.fx.shake(Math.min(6, 2 + dmg * 0.2));
    TL.Audio.attack();

    if (b.hp <= 0) {
      TL.killUnit(state, b, a.owner);
      return;
    }
    /* retaliation only if the defender can reach the attacker */
    const dist = TL.manhattan(a.x, a.y, b.x, b.y);
    if (dist <= sb.range) {
      const back = TL.damageOf(sb.atk, sa.def);
      a.hp -= back;
      TL.fx.text(a.x, a.y, '-' + back, '#ffd9cd');
      TL.fx.burst(a.x, a.y, '#ffb199');
      TL.Audio.hurt();
      if (a.hp <= 0) TL.killUnit(state, a, b.owner);
    }
  };

  TL.killUnit = function (state, unit, byOwner) {
    const idx = state.units.indexOf(unit);
    if (idx === -1) return;
    state.units.splice(idx, 1);
    if (byOwner === state.player) state.stats.kills++;
    TL.fx.burst(unit.x, unit.y, '#ff8a70');
    if (byOwner !== undefined) {
      TL.log(state, `${TL.UNITS[unit.type].name} fell.`, state.factions[byOwner] ? state.factions[byOwner].color : null);
    }
  };

  TL.afterAction = function (state) {
    TL.recomputeVision(state, state.player);
    TL.checkEnd(state);
    TL.fx.update ? TL.fx.update() : null;
  };

  /* ---------------- cities & tech ---------------- */
  TL.trainUnit = function (state, f, tile, type) {
    const F = state.factions[f];
    const spec = TL.UNITS[type];
    if (!spec) return { ok: false, why: 'Unknown unit.' };
    if (tile.owner !== f) return { ok: false, why: 'Not your city.' };
    if (spec.tech && !F.techs[spec.tech]) return { ok: false, why: 'Requires ' + TL.TECHS[spec.tech].name + '.' };
    if (F.stars < spec.cost) return { ok: false, why: 'Not enough stars.' };
    const spot = TL.freeSpotNear(state, tile.x, tile.y);
    if (TL.unitAt(state, spot.x, spot.y)) return { ok: false, why: 'No room to muster.' };
    F.stars -= spec.cost;
    TL.spawnUnit(state, f, type, spot.x, spot.y, true);
    TL.fx.text(tile.x, tile.y, '-' + spec.cost, '#f6d365');
    TL.Audio.train();
    TL.log(state, `${F.name} mustered a ${spec.name} at ${tile.name}.`, F.color);
    TL.recomputeVision(state, f);
    if (f === state.player) TL.checkEnd(state);
    return { ok: true };
  };

  TL.research = function (state, f, key) {
    const F = state.factions[f];
    const tech = TL.TECHS[key];
    if (!tech || F.techs[key]) return { ok: false, why: 'Already known.' };
    if (tech.requires && !F.techs[tech.requires]) return { ok: false, why: 'Requires ' + TL.TECHS[tech.requires].name + '.' };
    if (F.stars < tech.cost) return { ok: false, why: 'Not enough stars.' };
    F.stars -= tech.cost;
    F.techs[key] = true;
    TL.Audio.tech();
    TL.log(state, `${F.name} learned ${tech.name}.`, F.color);
    return { ok: true };
  };

  /* ---------------- turn flow ---------------- */
  TL.endPlayerTurn = function (state) {
    /* nothing to mark here: healing checks whether a unit actually moved or attacked */
  };

  TL.aiTurn = function (state, f) {
    const F = state.factions[f];
    if (!TL.alive(state, f)) return;
    TL.aiResearch(state, f);
    TL.aiMuster(state, f);
    const mine = state.units.filter((u) => u.owner === f);
    for (const u of mine) {
      if (!state.units.includes(u)) continue;
      TL.aiUnit(state, f, u);
    }
    TL.recomputeVision(state, f);
    TL.checkEnd(state);
  };

  TL.aiResearch = function (state, f) {
    const F = state.factions[f];
    const options = TL.TECH_ORDER.filter((k) => !F.techs[k] && (!TL.TECHS[k].requires || F.techs[TL.TECHS[k].requires]));
    options.sort((a, b) => TL.TECHS[a].cost - TL.TECHS[b].cost);
    const pick = options.find((k) => F.stars >= TL.TECHS[k].cost + 3);
    if (pick) TL.research(state, f, pick);
  };

  TL.aiMuster = function (state, f) {
    const F = state.factions[f];
    const cities = state.tiles.filter((t) => t.owner === f);
    const cap = 3 + cities.length * 2;
    for (const city of cities) {
      if (TL.unitCount(state, f) >= cap) break;
      const options = TL.UNIT_ORDER.filter((k) => {
        const s = TL.UNITS[k];
        return (!s.tech || F.techs[s.tech]) && F.stars >= s.cost + 1;
      });
      if (!options.length) continue;
      options.sort((a, b) => TL.UNITS[b].cost - TL.UNITS[a].cost);
      const pick = options[0];
      /* keep a little bank so it can still tech up */
      if (F.stars - TL.UNITS[pick].cost < 1 && city !== cities[0]) continue;
      TL.trainUnit(state, f, city, pick);
    }
  };

  TL.aiUnit = function (state, f, unit) {
    if (unit.acted) return;
    const spec = TL.UNITS[unit.type];
    const tile = TL.tileAt(state, unit.x, unit.y);

    /* flee the incoming tide */
    if (tile.t === 'flat' && state.tide === 'low' && state.tideLeft <= 1) {
      const safe = TL.nearestSafe(state, unit);
      if (safe.length) {
        const step = safe[Math.min(safe.length - 1, spec.move - 1)];
        if (!TL.unitAt(state, step.x, step.y)) {
          unit.x = step.x;
          unit.y = step.y;
          unit.moved = true;
          TL.fx.text(step.x, step.y, 'FLEE', '#9fe3ff');
        }
      }
      if (unit.x === tile.x && unit.y === tile.y) unit.acted = true;
      return;
    }

    const enemies = state.units.filter((u) => u.owner !== f && u.hp > 0);
    const myCities = state.tiles.filter((t) => t.owner === f);
    const villages = state.tiles.filter((t) => t.village && t.owner !== f);

    /* 1. anything already in reach? */
    let best = null, bestScore = 1e9;
    for (const e of enemies) {
      if (!TL.canAttack(state, unit, e)) continue;
      const sc = e.hp - (e.type === 'defender' ? -4 : 0);
      if (sc < bestScore) { best = e; bestScore = sc; }
    }
    if (best) {
      TL.resolveAttack(state, unit, best);
      return;
    }

    /* 2. pick a destination */
    let target = null, targetKind = null;
    let bestD = 1e9;
    for (const e of enemies) {
      const d = TL.manhattan(unit.x, unit.y, e.x, e.y);
      if (d > spec.move + spec.range + 2) continue;
      const sc = d + e.hp * 0.15;
      if (sc < bestD) { bestD = sc; target = e; targetKind = 'unit'; }
    }
    if (!target) {
      for (const v of villages) {
        const d = TL.manhattan(unit.x, unit.y, v.x, v.y);
        if (d < bestD) { bestD = d; target = v; targetKind = 'village'; }
      }
    }
    if (!target) {
      /* no local fight and no free village: march on the closest enemy capital,
         otherwise two tribes on a big map just stare at each other for 30 turns */
      for (const c of state.tiles) {
        if (!c.city || c.owner === f || c.owner == null) continue;
        const d = TL.manhattan(unit.x, unit.y, c.x, c.y);
        const sc = d + (c.city === 'capital' ? -2 : 0);
        if (sc < bestD) { bestD = sc; target = c; targetKind = 'enemyCity'; }
      }
    }
    if (!target && myCities.length) {
      /* garrison the least defended city */
      let worst = null, wd = 1e9;
      for (const c of myCities) {
        const guard = state.units.filter((u) => u.owner === f && TL.manhattan(u.x, u.y, c.x, c.y) <= 1).length;
        const threat = enemies.reduce((m, e) => Math.min(m, TL.manhattan(e.x, e.y, c.x, c.y)), 99);
        const score = threat - guard * 3;
        if (score < wd) { wd = score; worst = c; }
      }
      if (worst && (worst.x !== unit.x || worst.y !== unit.y)) { target = worst; targetKind = 'city'; }
    }
    if (!target) { unit.acted = true; return; }

    const path = TL.pathToward(state, unit, target.x, target.y, spec.move);
    let step = null;
    if (path.length) {
      step = path[Math.min(path.length - 1, spec.move - 1)];
    } else if (!TL.unitAt(state, target.x, target.y) && TL.manhattan(unit.x, unit.y, target.x, target.y) === 1) {
      step = { x: target.x, y: target.y };
    }
    if (step && (step.x !== unit.x || step.y !== unit.y) && !TL.unitAt(state, step.x, step.y)) {
      unit.x = step.x;
      unit.y = step.y;
      unit.moved = true;
      TL.afterMove(state, unit);
    }

    /* 3. strike after moving */
    let hit = null, hitScore = 1e9;
    for (const e of enemies) {
      if (!TL.canAttack(state, unit, e)) continue;
      const sc = e.hp;
      if (sc < hitScore) { hit = e; hitScore = sc; }
    }
    if (hit) TL.resolveAttack(state, unit, hit);
    else unit.acted = true;
  };

  TL.advanceRound = function (state) {
    state.turn++;
    state.tideLeft--;
    let tideChanged = false;
    if (state.tideLeft <= 0) {
      state.tideLeft = TL.CONFIG.tidePeriod;
      state.tide = state.tide === 'low' ? 'high' : 'low';
      tideChanged = true;
      if (state.tide === 'high') {
        const drowned = state.units.filter((u) => {
          const t = TL.tileAt(state, u.x, u.y);
          return t && t.t === 'flat';
        });
        for (const u of drowned) {
          TL.log(state, `${TL.UNITS[u.type].name} was swept away by the tide.`, '#9fd8d2');
          TL.fx.burst(u.x, u.y, '#7fe3ff');
          TL.killUnit(state, u, undefined);
        }
        state.stats.drowned += drowned.length;
        TL.log(state, `HIGH TIDE. The flats are gone${drowned.length ? `, ${drowned.length} unit${drowned.length > 1 ? 's' : ''} lost` : ''}.`, '#8fd7ea');
      } else {
        TL.log(state, 'LOW TIDE. Sand bridges are open again.', '#e8d7a6');
      }
      TL.Audio.tide();
      TL.fx.shake(5);
    } else if (state.tide === 'low' && state.tideLeft === 1) {
      TL.log(state, 'High tide next turn — clear the sand.', '#f0b37e');
    }

    /* income + healing + reset */
    const floodHeal = state.tide === 'high' ? 2 : 0;
    for (const F of state.factions) F.stars += TL.incomeOf(state, F.i);
    for (const u of state.units) {
      const t = TL.tileAt(state, u.x, u.y);
      const onCity = t && t.city && t.owner === u.owner;
      const heal = u.moved || u.attacked ? 0 : onCity ? 3 + floodHeal : 1;
      u.hp = Math.min(TL.UNITS[u.type].hp, u.hp + heal);
      u.acted = false;
      u.moved = false;
      u.attacked = false;
    }
    for (let f = 0; f < state.factions.length; f++) TL.recomputeVision(state, f);
    TL.checkEnd(state);
    if (tideChanged && state.tide === 'high') TL.fx.shake(8);
  };

  TL.checkEnd = function (state) {
    if (state.phase === 'over') return;
    const others = state.factions.filter((f) => f.i !== state.player);
    const playerAlive = TL.alive(state, state.player);
    const othersAlive = others.filter((f) => TL.alive(state, f.i));
    if (!playerAlive) {
      state.phase = 'over';
      state.winner = othersAlive.length ? othersAlive[0].i : -1;
      TL.Audio.lose();
      return;
    }
    if (!othersAlive.length) {
      state.phase = 'over';
      state.winner = state.player;
      TL.Audio.win();
      return;
    }
    if (state.turn > state.maxTurns) {
      state.phase = 'over';
      let best = state.player, bestScore = TL.scoreOf(state, state.player);
      for (const f of others) {
        const s = TL.scoreOf(state, f.i);
        if (s > bestScore) { bestScore = s; best = f.i; }
      }
      state.winner = best;
    }
  };

  TL.endTurn = function (state) {
    TL.endPlayerTurn(state);
    for (let f = 0; f < state.factions.length; f++) {
      if (f === state.player) continue;
      TL.aiTurn(state, f);
      if (state.phase === 'over') break;
    }
    if (state.phase !== 'over') TL.advanceRound(state);
    if (state.phase === 'over') TL.store.clear();
    else TL.store.save(state);
  };

  TL.saveNow = function (state) {
    if (state.phase === 'over') return;
    TL.store.save(state);
  };
})();
