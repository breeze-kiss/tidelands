/* TIDELANDS · bootstrap, input, camera, turn pacing */
(function () {
  const TL = window.TL;
  const canvas = document.getElementById('game');
  const renderer = TL.Renderer(canvas);
  const camera = renderer.cam;
  const rect = () => canvas.getBoundingClientRect();

  let state = null;
  let preview = null;
  let selUnit = null;
  let selCity = null;
  let busy = false;
  let started = false;
  let endShown = false;
  let titleBase = { x: 0, y: 0 };
  let ui = null;

  TL.fx = {
    burst: (x, y, c) => renderer.burst(x, y, c),
    text: (x, y, t, c) => renderer.text(x, y, t, c),
    shake: (m) => renderer.shake(m),
    move: () => TL.Audio.move(),
    ring: () => {},
    update: () => {}
  };

  ui = TL.UI({
    onEndTurn: endTurn,
    onTrain: train,
    onResearch: research,
    onNewGame: newCampaign,
    onContinue: continueGame,
    onHold: holdUnit,
    onDeselect: () => clearSelection()
  });

  /* ---------- boot ---------- */
  function boot() {
    renderer.resize();
    TL.R = renderer;
    TL.UI_ = ui;
    TL.tap = (x, y) => onTap(x, y);
    preview = TL.newGame({ seed: 770131 });
    preview.explored[0].fill(1);
    preview.vis[0].fill(1);
    camera.z = fitZoom();
    camera.center(renderer.w, renderer.h, preview.W, preview.H);
    camera.y += renderer.h * 0.04;
    titleBase = { x: camera.x, y: camera.y };
    renderer.hideLabels = true;
    ui.showTitle(TL.store.has());
    requestAnimationFrame(frame);
  }

  function fitZoom() {
    /* open looking at your own corner of the sea, not at the whole atlas:
       the whole 25x25 board at once made the land read as a postage stamp */
    const zW = renderer.w / (8.6 * TL.TW);
    const zH = renderer.h / (11.5 * TL.TH);
    return TL.clamp(Math.min(zW, zH), 0.55, 1.35);
  }

  function startGame(nextState) {
    state = nextState;
    TL.game = state;
    started = true;
    endShown = false;
    clearSelection();
    ui.hideTitle();
    ui.hideEnd();
    renderer.hideLabels = false;
    camera.z = fitZoom();
    camera.center(renderer.w, renderer.h, state.W, state.H);
    const cap = state.tiles.find((t) => t.owner === state.player);
    if (cap) {
      camera.x = renderer.w / 2 - (((cap.x - cap.y) * TL.TW) / 2) * camera.z;
      camera.y = renderer.h * 0.5 - (((cap.x + cap.y) * TL.TH) / 2) * camera.z;
    }
    for (let f = 0; f < state.factions.length; f++) TL.recomputeVision(state, f);
    ui.setState(state);
    TL.store.save(state);
    clampCamera();
    if (state.turn <= 1) {
      ui.toast('Tap your warrior, then tap a lit tile.', 2600);
      /* one-time framing of the tide clock, so the 3-turn rhythm has a purpose */
      setTimeout(() => {
        if (!started) return;
        ui.toast('The tide is your clock: 3 turns dry, 3 turns flooded. Cross to new islands while the sand is out — anything left on sand when it floods is lost.', 6200);
      }, 2800);
    }
    const stage = document.getElementById('stage');
    stage.scrollTop = 0;
    stage.scrollLeft = 0;
    setTimeout(() => { stage.scrollTop = 0; }, 60);
  }

  function newCampaign() {
    TL.store.clear();
    TL.Audio.init();
    TL.Audio.resume();
    TL.Audio.click();
    startGame(TL.newGame({}));
  }

  function continueGame() {
    const loaded = TL.store.load();
    if (!loaded) { ui.toast('No saved campaign found.'); return; }
    TL.Audio.init();
    TL.Audio.resume();
    startGame(loaded);
  }

  /* ---------- selection ---------- */
  function clearSelection() {
    selUnit = null;
    selCity = null;
    renderer.view = { reach: null, attack: null, sel: null, hover: renderer.view.hover };
    ui.hideUnit();
    ui.hideCity();
  }

  function selectUnit(u) {
    if (u.owner !== state.player) return;
    selUnit = u;
    selCity = null;
    ui.hideCity();
    ui.showUnit(u);
    refreshUnitOverlays();
    TL.Audio.select();
  }

  function refreshUnitOverlays() {
    const view = { reach: null, attack: null, sel: selUnit, hover: renderer.view.hover };
    if (selUnit && selUnit.owner === state.player && !selUnit.acted) {
      view.reach = selUnit.moved ? null : TL.moveRange(state, selUnit);
      const atk = new Set();
      for (const e of state.units) {
        if (e.owner === state.player || e.hp <= 0) continue;
        if (!TL.visibleTo(state, state.player, e.x, e.y)) continue;
        if (TL.canAttack(state, selUnit, e)) atk.add(e.y * state.W + e.x);
      }
      view.attack = atk.size ? atk : null;
      if (view.reach && view.reach.size === 0) view.reach = null;
    }
    renderer.view = view;
  }

  function selectCity(t) {
    selCity = t;
    selUnit = null;
    ui.hideUnit();
    renderer.view = { reach: null, attack: null, sel: null, hover: renderer.view.hover };
    ui.showCity(t);
    TL.Audio.select();
  }

  function holdUnit() {
    if (!selUnit) return;
    selUnit.acted = true;
    TL.saveNow(state);
    clearSelection();
    ui.refresh();
  }

  /* ---------- actions ---------- */
  function doMove(x, y) {
    const u = selUnit;
    if (!u) return;
    const ok = TL.playerMove(state, u, x, y);
    if (!ok) return;
    TL.saveNow(state);
    if (u.acted || u.hp <= 0) {
      clearSelection();
    } else {
      refreshUnitOverlays();
    }
    ui.refresh();
    afterPlayerAction();
  }

  function doAttack(target) {
    const u = selUnit;
    if (!u) return;
    const ok = TL.playerAttack(state, u, target);
    if (!ok) return;
    TL.saveNow(state);
    if (u.hp <= 0) clearSelection();
    else refreshUnitOverlays();
    ui.refresh();
    afterPlayerAction();
  }

  function afterPlayerAction() {
    if (state.phase === 'over') showEndOnce();
    else if (selUnit && selUnit.hp > 0) ui.showUnit(selUnit);
  }

  function train(type) {
    if (!selCity || busy) return;
    const res = TL.trainUnit(state, state.player, selCity, type);
    if (!res.ok) { ui.toast(res.why); return; }
    TL.saveNow(state);
    ui.refresh();
    renderer.render(state);
  }

  function research(key) {
    if (busy) return;
    const res = TL.research(state, state.player, key);
    if (!res.ok) { ui.toast(res.why); return; }
    TL.saveNow(state);
    ui.refresh();
  }

  async function endTurn() {
    if (!state || busy || state.phase === 'over') return;
    busy = true;
    ui.setBusy(true);
    clearSelection();
    TL.endPlayerTurn(state);

    for (let f = 0; f < state.factions.length; f++) {
      if (f === state.player) continue;
      const F = state.factions[f];
      if (!TL.alive(state, f)) continue;
      ui.toast(`${F.name} is moving…`, 900);
      await sleep(380);
      TL.aiTurn(state, f);
      ui.refresh();
      if (state.phase === 'over') break;
    }

    const before = state.tide;
    if (state.phase !== 'over') {
      if (state.tide === 'low' && state.tideLeft === 1) {
        ui.toast('The sea is pulling back… high tide hits next turn.', 2200);
        await sleep(420);
      }
      TL.advanceRound(state);
      if (state.tide !== before) {
        /* the turn where the map itself changes gets its own beat */
        const rising = state.tide === 'high';
        renderer.flashTide(rising ? 1 : -1);
        TL.Audio.tide();
        await sleep(rising ? 900 : 620);
      }
      TL.saveNow(state);
    }

    busy = false;
    ui.setBusy(false);
    ui.refresh();
    if (state.phase !== 'over') {
      if (state.tide === 'high' && before === 'low') {
        const d = state.stats.drowned || 0;
        ui.toast(d ? `HIGH TIDE — ${d} unit${d > 1 ? 's' : ''} lost to the sea. Every flat tile is water for 3 turns.`
          : 'HIGH TIDE — every sand flat is open water for 3 turns. No crossing until it ebbs.', 3200);
      } else if (state.tide === 'low' && before === 'high') {
        ui.toast('LOW TIDE — the sand bridges are back. Tide pools are worth 2★ each, this window only.', 3000);
      } else {
        ui.toast(`Turn ${Math.min(state.turn, state.maxTurns)} — your move.`, 1500);
      }
    }
    if (state.phase === 'over') showEndOnce();
  }

  function showEndOnce() {
    if (endShown) return;
    endShown = true;
    TL.store.clear();
    setTimeout(() => ui.showEnd(state), 420);
  }

  function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

  /* ---------- input ---------- */
  const pointers = new Map();
  let dragStart = null;
  let dragged = false;
  let pinchPrev = null;

  function localPoint(e) {
    const r = rect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  canvas.addEventListener('pointerdown', (e) => {
    TL.Audio.init();
    TL.Audio.resume();
    if (ui.isTitleOpen()) return;
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, localPoint(e));
    if (pointers.size === 1) {
      const p = localPoint(e);
      dragStart = { x: p.x, y: p.y, cx: camera.x, cy: camera.y };
      dragged = false;
    } else if (pointers.size === 2) {
      const pts = [...pointers.values()];
      pinchPrev = { d: Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y), mx: (pts[0].x + pts[1].x) / 2, my: (pts[0].y + pts[1].y) / 2 };
    }
  });

  canvas.addEventListener('pointermove', (e) => {
    if (!pointers.has(e.pointerId)) return;
    const p = localPoint(e);
    pointers.set(e.pointerId, p);

    if (pointers.size >= 2 && pinchPrev) {
      const pts = [...pointers.values()];
      const d = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      const mx = (pts[0].x + pts[1].x) / 2;
      const my = (pts[0].y + pts[1].y) / 2;
      if (pinchPrev.d > 0) camera.zoomAt(mx, my, d / pinchPrev.d);
      camera.pan(mx - pinchPrev.mx, my - pinchPrev.my);
      pinchPrev = { d, mx, my };
      clampCamera();
      return;
    }

    if (dragStart) {
      const dx = p.x - dragStart.x;
      const dy = p.y - dragStart.y;
      if (!dragged && Math.abs(dx) + Math.abs(dy) > 8) dragged = true;
      if (dragged) {
        camera.x = dragStart.cx + dx;
        camera.y = dragStart.cy + dy;
        clampCamera();
      }
    }
    if (state && !dragged) {
      const hit = renderer.pick(p.x, p.y, state);
      renderer.view.hover = hit ? { x: hit.x, y: hit.y } : null;
    }
  });

  function endPointer(e) {
    const had = pointers.has(e.pointerId);
    pointers.delete(e.pointerId);
    if (pointers.size < 2) pinchPrev = null;
    if (!had) return;
    if (!dragged && pointers.size === 0 && dragStart && state && !busy) {
      const p = localPoint(e);
      onTap(p.x, p.y);
    }
    if (pointers.size === 0) {
      dragStart = null;
      dragged = false;
    }
  }
  canvas.addEventListener('pointerup', endPointer);
  canvas.addEventListener('pointercancel', endPointer);

  canvas.addEventListener('wheel', (e) => {
    if (ui.isTitleOpen()) return;
    e.preventDefault();
    const p = localPoint(e);
    camera.zoomAt(p.x, p.y, e.deltaY < 0 ? 1.12 : 0.89);
    clampCamera();
  }, { passive: false });

  function onTap(sx, sy) {
    if (!state || state.phase === 'over' || ui.isHelpOpen()) return;
    /* minimap: jump the camera, do not treat it as a map click */
    const mm = renderer.miniRect;
    if (mm && sx >= mm.x && sx <= mm.x + mm.w && sy >= mm.y && sy <= mm.y + mm.h) {
      const tx = (sx - mm.ox) / mm.cell;
      const ty = (sy - mm.oy) / mm.cell;
      camera.x = renderer.w / 2 - (((tx - ty) * TL.TW) / 2) * camera.z;
      camera.y = renderer.h * 0.5 - (((tx + ty) * TL.TH) / 2) * camera.z;
      clampCamera();
      return;
    }
    const hit = renderer.pick(sx, sy, state);
    if (!hit) { clearSelection(); return; }
    const { x, y } = hit;
    const t = TL.tileAt(state, x, y);
    const u = TL.unitAt(state, x, y);
    const visible = TL.visibleTo(state, state.player, x, y);

    if (selUnit && selUnit.owner === state.player && !selUnit.acted) {
      if (u && u.owner !== state.player && TL.canAttack(state, selUnit, u)) { doAttack(u); return; }
      if (!u && !selUnit.moved) {
        const range = TL.moveRange(state, selUnit);
        if (range.has(y * state.W + x)) { doMove(x, y); return; }
      }
    }

    if (u && u.owner === state.player) { selectUnit(u); return; }

    if (u && u.owner !== state.player) {
      if (visible) {
        const spec = TL.UNITS[u.type];
        ui.toast(`${state.factions[u.owner].name} ${spec.name} · ${u.hp}/${spec.hp} HP`);
      }
      clearSelection();
      return;
    }

    if (t.village && t.owner === state.player) { selectCity(t); return; }
    if (t.village && t.owner >= 0 && visible) {
      ui.toast(`${t.name} — enemy city. Clear its garrison, then walk in.`);
      clearSelection();
      return;
    }
    clearSelection();
  }

  /* a tap that opens a panel must not also press a button inside it */  document.addEventListener('click', (e) => {
    if (ui.muted()) {
      e.stopPropagation();
      e.preventDefault();
    }
  }, true);

  document.addEventListener('keydown', (e) => {
    if (e.code === 'Space' && !ui.isTitleOpen()) { e.preventDefault(); endTurn(); }
    if (e.key === 'Escape') {
      if (ui.isHelpOpen()) ui.showHelp(false);
      else { ui.closeAllPanels(); clearSelection(); }
    }
    if (e.key.toLowerCase() === 't' && state && !busy) ui.toggleTech();
    if (e.key === '+' || e.key === '=') { camera.zoomAt(renderer.w / 2, renderer.h / 2, 1.12); clampCamera(); }
    if (e.key === '-') { camera.zoomAt(renderer.w / 2, renderer.h / 2, 0.89); clampCamera(); }
  });

  function clampCamera() {
    const st = state || preview;
    if (!st) return;
    const z = camera.z;
    const mapW = ((st.W + st.H) * TL.TW) / 2 * z;
    const mapH = ((st.W + st.H) * TL.TH) / 2 * z + 160 * z;
    camera.x = TL.clamp(camera.x, 90 - mapW / 2, renderer.w - 90 + mapW / 2);
    camera.y = TL.clamp(camera.y, 110 - mapH, renderer.h - 90);
  }

  /* ---------- loop ---------- */
  let last = performance.now();
  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    const st = state || preview;
    if (!state) {
      const tt = now * 0.001;
      camera.x = titleBase.x + Math.sin(tt * 0.16) * 26;
      camera.y = titleBase.y + Math.cos(tt * 0.12) * 12;
    }
    renderer.update(dt, st);
    renderer.render(st);
    requestAnimationFrame(frame);
  }

  window.addEventListener('resize', () => {
    renderer.resize();
    clampCamera();
  });

  boot();
})();
