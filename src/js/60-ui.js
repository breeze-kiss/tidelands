/* TIDELANDS · DOM ui: hud, panels, sheets, overlays */
(function () {
  const TL = (window.TL = window.TL || {});

  TL.UI = function (hooks) {
    hooks = hooks || {};
    const $ = (id) => document.getElementById(id);
    const ui = { state: null, busy: false, toastTimer: 0, selectedUnit: null, cityTile: null };

    const el = {
      crest: $('crest'),
      tribeName: $('tribeName'),
      starCount: $('starCount'),
      income: $('income'),
      turnLabel: $('turnLabel'),
      tidePill: $('tidePill'),
      tideText: $('tideText'),
      tidePips: $('tidePips'),
      log: $('log'),
      unitCard: $('unitCard'),
      uName: $('uName'),
      uStats: $('uStats'),
      uHp: $('uHp'),
      citySheet: $('citySheet'),
      cityName: $('cityName'),
      citySub: $('citySub'),
      cityUnits: $('cityUnits'),
      techSheet: $('techSheet'),
      techGrid: $('techGrid'),
      title: $('title'),
      endScreen: $('endScreen'),
      endTitle: $('endTitle'),
      endSub: $('endSub'),
      scoreTable: $('scoreTable'),
      help: $('help'),
      toast: $('toast'),
      btnEnd: $('btnEnd'),
      btnSound: $('btnSound'),
      btnContinue: $('btnContinue')
    };

    function on(id, fn) {
      const node = $(id);
      if (node) node.addEventListener('click', (e) => {
        e.stopPropagation();
        if (ui.muted()) return;
        fn(e);
      });
    }

    on('btnEnd', () => hooks.onEndTurn && hooks.onEndTurn());
    on('btnTech', () => ui.toggleTech());
    on('btnHelp', () => ui.showHelp(true));
    on('btnHow', () => ui.showHelp(true));
    on('btnHelpClose', () => ui.showHelp(false));
    on('btnEndHelp', () => ui.showHelp(true));
    on('btnNew', () => hooks.onNewGame && hooks.onNewGame());
    on('btnAgain', () => hooks.onNewGame && hooks.onNewGame());
    on('btnContinue', () => hooks.onContinue && hooks.onContinue());
    on('cityClose', () => ui.hideCity());
    on('techClose', () => ui.hideTech());
    on('btnHold', () => hooks.onHold && hooks.onHold());
    on('btnDone', () => hooks.onDeselect && hooks.onDeselect());
    on('btnSound', () => {
      TL.Audio.muted = !TL.Audio.muted;
      el.btnSound.classList.toggle('off', TL.Audio.muted);
      if (!TL.Audio.muted) TL.Audio.click();
    });

    ui.muteInput = function (ms) {
      ui.muteUntil = performance.now() + (ms || 300);
    };

    ui.muted = function () {
      return performance.now() < (ui.muteUntil || 0);
    };

    ui.setState = function (state) {
      ui.state = state;
      ui.refresh();
    };

    ui.setBusy = function (b) {
      ui.busy = b;
      el.btnEnd.disabled = b;
      el.btnEnd.textContent = b ? 'Enemy turn…' : 'End turn';
    };

    ui.refresh = function () {
      const s = ui.state;
      if (!s) return;
      const f = s.factions[s.player];
      el.crest.style.background = f.color;
      el.tribeName.textContent = f.name;
      el.starCount.textContent = f.stars;
      el.income.textContent = '+' + TL.incomeOf(s, s.player);
      el.turnLabel.textContent = `TURN ${Math.min(s.turn, s.maxTurns)} / ${s.maxTurns}`;

      el.tidePill.classList.remove('high', 'warn');
      const pips = el.tidePips ? Array.from(el.tidePips.children) : [];
      const period = (TL.CONFIG && TL.CONFIG.tidePeriod) || 3;
      let slot = 0;
      if (s.tide === 'low') {
        slot = Math.max(0, period - s.tideLeft);
        if (s.tideLeft <= 1) {
          el.tideText.textContent = 'SEA RISES NEXT TURN';
          el.tidePill.classList.add('warn');
        } else {
          el.tideText.textContent = `LOW TIDE · RISES IN ${s.tideLeft}`;
        }
      } else {
        slot = period + Math.max(0, period - s.tideLeft);
        if (s.tideLeft <= 1) {
          el.tideText.textContent = 'SEA FALLS NEXT TURN';
        } else {
          el.tideText.textContent = `HIGH TIDE · FALLS IN ${s.tideLeft}`;
        }
        el.tidePill.classList.add('high');
      }
      pips.forEach((p, i) => {
        p.className = i < period ? 'dry' : 'wet';
        if (i === slot) p.classList.add('now');
      });

      const lines = s.log.slice(-4);
      el.log.innerHTML = lines.map((l, i) => {
        const dim = i < lines.length - 2 ? ' dim' : '';
        const color = l.color ? ` style="color:${l.color}"` : '';
        return `<div class="line${dim}"${color}>${escapeHtml(l.text)}</div>`;
      }).join('');

      if (ui.selectedUnit) ui.showUnit(ui.selectedUnit);
      if (ui.cityTile && ui.cityTile.owner === s.player) ui.renderCity();
      if (el.techSheet.classList.contains('show')) ui.renderTech();
    };

    function escapeHtml(str) {
      return String(str).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    }

    ui.showUnit = function (unit) {
      ui.selectedUnit = unit;
      const s = ui.state;
      if (!unit || unit.hp <= 0) { ui.hideUnit(); return; }
      const spec = TL.UNITS[unit.type];
      el.uName.textContent = spec.name;
      el.uStats.textContent = `${spec.atk} atk · ${spec.def} def · ${spec.move} move`;
      const ratio = Math.max(0, unit.hp / spec.hp);
      el.uHp.style.width = (ratio * 100).toFixed(1) + '%';
      el.uHp.classList.toggle('low', ratio <= 0.4);
      el.unitCard.classList.remove('hidden');
    };

    ui.hideUnit = function () {
      ui.selectedUnit = null;
      el.unitCard.classList.add('hidden');
    };

    ui.showCity = function (tile) {
      ui.cityTile = tile;
      el.citySheet.classList.add('show');
      ui.muteInput(320);
      ui.renderCity();
    };

    ui.hideCity = function () {
      ui.cityTile = null;
      el.citySheet.classList.remove('show');
    };

    ui.renderCity = function () {
      const s = ui.state;
      const tile = ui.cityTile;
      if (!s || !tile) return;
      const f = s.factions[s.player];
      el.cityName.textContent = tile.name || 'Settlement';
      const income = TL.CONFIG.cityIncome + (f.techs.trade ? 1 : 0);
      const garrison = TL.unitCount(s, s.player);
      el.citySub.textContent = `City · +${income} stars a turn · ${garrison} unit${garrison === 1 ? '' : 's'} in the field`;
      el.cityUnits.innerHTML = TL.UNIT_ORDER.map((key) => {
        const spec = TL.UNITS[key];
        const locked = spec.tech && !f.techs[spec.tech];
        const broke = f.stars < spec.cost;
        const cls = locked ? 'locked' : broke ? 'broke' : '';
        const note = locked ? `Requires ${TL.TECHS[spec.tech].name}` : spec.blurb;
        return `<button class="unit-opt ${cls}" data-unit="${key}" ${locked ? 'disabled' : ''}>
          <div class="row"><b>${spec.name}</b><span class="cost">${spec.cost} ★</span></div>
          <div class="role">${note}</div>
        </button>`;
      }).join('');
      el.cityUnits.querySelectorAll('[data-unit]').forEach((btn) => {
        btn.addEventListener('click', () => {
          if (ui.muted()) return;
          if (hooks.onTrain) hooks.onTrain(btn.dataset.unit);
        });
      });
    };

    ui.toggleTech = function () {
      if (el.techSheet.classList.contains('show')) ui.hideTech();
      else ui.showTech();
    };

    ui.showTech = function () {
      el.techSheet.classList.add('show');
      ui.muteInput(320);
      ui.renderTech();
    };

    ui.hideTech = function () {
      el.techSheet.classList.remove('show');
    };

    ui.renderTech = function () {
      const s = ui.state;
      if (!s) return;
      const f = s.factions[s.player];
      el.techGrid.innerHTML = TL.TECH_ORDER.map((key) => {
        const t = TL.TECHS[key];
        const known = !!f.techs[key];
        const locked = t.requires && !f.techs[t.requires];
        const broke = f.stars < t.cost;
        const cls = known ? 'known' : locked ? 'locked' : broke ? 'locked' : '';
        const state = known ? 'Researched' : locked ? `Needs ${TL.TECHS[t.requires].name}` : `${t.cost} ★`;
        return `<div class="tech ${cls}" data-tech="${key}">
          <div class="row"><b>${t.name}</b><span class="cost" style="color:${known ? 'var(--accent)' : 'var(--gold)'}">${state}</span></div>
          <div class="blurb">${t.blurb}</div>
        </div>`;
      }).join('');
      el.techGrid.querySelectorAll('[data-tech]').forEach((node) => {
        node.addEventListener('click', () => {
          if (ui.muted()) return;
          if (hooks.onResearch) hooks.onResearch(node.dataset.tech);
        });
      });
    };

    ui.showTitle = function (hasSave) {
      el.title.classList.remove('hidden');
      el.btnContinue.style.display = hasSave ? '' : 'none';
      el.endScreen.classList.add('hidden');
      document.getElementById('stage').classList.add('title-open');
    };

    ui.hideTitle = function () {
      el.title.classList.add('hidden');
      document.getElementById('stage').classList.remove('title-open');
    };

    ui.showHelp = function (show) {
      el.help.classList.toggle('hidden', !show);
    };

    ui.showEnd = function (state) {
      const me = state.player;
      const w = state.winner;
      el.endTitle.className = 'result ' + (w === me ? 'win' : w === -1 ? 'draw' : 'lose');
      el.endTitle.textContent = w === me ? 'VICTORY' : w === -1 ? 'DRAW' : 'DEFEAT';
      let sub = '';
      if (w === me && TL.alive(state, state.player) && state.turn > state.maxTurns) sub = 'The archipelago is yours on points.';
      else if (w === me) sub = 'Every rival banner is down. The tide answers to you.';
      else if (w === -1) sub = 'Nobody held the shore when the last turn ended.';
      else sub = `${state.factions[w] ? state.factions[w].name : 'A rival'} holds the archipelago.`;
      el.endSub.textContent = sub;
      const rows = state.factions.map((f) => ({ f, score: TL.scoreOf(state, f.i) }))
        .sort((a, b) => b.score - a.score);
      el.scoreTable.innerHTML = rows.map((r) => `<tr class="${r.f.i === me ? 'me' : ''}">
        <td><span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:${r.f.color};margin-right:8px"></span>${r.f.name}${r.f.i === me ? ' (you)' : ''}</td>
        <td>${r.score}</td></tr>`).join('');
      el.endScreen.classList.remove('hidden');
      document.getElementById('stage').classList.add('title-open');
      ui.hideUnit();
      ui.hideCity();
      ui.hideTech();
    };

    ui.hideEnd = function () {
      el.endScreen.classList.add('hidden');
      document.getElementById('stage').classList.remove('title-open');
    };

    ui.toast = function (text, ms) {
      el.toast.textContent = text;
      el.toast.classList.add('show');
      clearTimeout(ui.toastTimer);
      ui.toastTimer = setTimeout(() => el.toast.classList.remove('show'), ms || 2200);
    };

    ui.isCityOpen = () => el.citySheet.classList.contains('show');
    ui.isTechOpen = () => el.techSheet.classList.contains('show');
    ui.isHelpOpen = () => !el.help.classList.contains('hidden');
    ui.isTitleOpen = () => !el.title.classList.contains('hidden');

    ui.closeAllPanels = function () {
      ui.hideCity();
      ui.hideTech();
      ui.showHelp(false);
    };

    return ui;
  };
})();
