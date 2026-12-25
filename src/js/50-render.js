/* TIDELANDS · isometric low-poly renderer, all vector, no image assets */
(function () {
  const TL = (window.TL = window.TL || {});

  function parseColor(c) {
    if (c[0] === '#') {
      const n = parseInt(c.slice(1), 16);
      return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
    }
    const m = String(c).match(/(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/);
    if (m) return { r: +m[1], g: +m[2], b: +m[3] };
    return { r: 0, g: 0, b: 0 };
  }
  function shade(color, amt) {
    const { r, g, b } = parseColor(color);
    let rr = r, gg = g, bb = b;
    if (amt >= 0) {
      rr = r + (255 - r) * amt;
      gg = g + (255 - g) * amt;
      bb = b + (255 - b) * amt;
    } else {
      rr = r * (1 + amt);
      gg = g * (1 + amt);
      bb = b * (1 + amt);
    }
    return `rgb(${rr | 0},${gg | 0},${bb | 0})`;
  }
  function alpha(color, a) {
    const { r, g, b } = parseColor(color);
    return `rgba(${r},${g},${b},${a})`;
  }
  function poly(pts) {
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
    ctx.closePath();
  }
  let ctx;

  const PAL = {
    deep: '#12455f',
    deepDeep: '#0c344a',
    shallow: '#2b84a4',
    sand: '#e6d2a0',
    sandWet: '#cdb684',
    grass: '#6fbb6b',
    grassAlt: '#63ab61',
    forest: '#4d9560',
    rock: '#9a9791',
    rockLit: '#b3b0a8',
    rockDark: '#6f6d68',
    snow: '#eef4f4',
    fog: '#a7c3cf',
    fogDark: '#7d9dab',
    ink: '#0a1a22'
  };

  function hashTile(x, y) {
    let h = Math.imul(x + 1, 374761393) ^ Math.imul(y + 1, 668265263);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }

  TL.Renderer = function (canvas) {
    ctx = canvas.getContext('2d');
    const R = {
      canvas, ctx,
      w: 1, h: 1, dpr: 1,
      cam: TL.Camera(),
      time: 0,
      particles: [],
      floats: [],
      shakeT: 0,
      shakeMag: 0,
      view: { reach: null, attack: null, sel: null, hover: null },
      bg: null
    };
    ctx.lineJoin = 'round';

    R.resize = function () {
      const rect = canvas.getBoundingClientRect();
      R.dpr = Math.min(window.devicePixelRatio || 1, 2);
      R.w = Math.max(1, rect.width);
      R.h = Math.max(1, rect.height);
      canvas.width = Math.round(R.w * R.dpr);
      canvas.height = Math.round(R.h * R.dpr);
      ctx.setTransform(R.dpr, 0, 0, R.dpr, 0, 0);
      R.bg = null;
    };

    R.toScreen = function (x, y, lift) {
      const z = R.cam.z;
      return {
        x: ((x - y) * TL.TW) / 2 * z + R.cam.x,
        y: (((x + y) * TL.TH) / 2 - (lift || 0)) * z + R.cam.y
      };
    };

    R.tileLift = function (t) {
      if (!t) return 0;
      return TL.ELEV[t.t] || 0;
    };

    R.pick = function (sx, sy, state) {
      const z = R.cam.z;
      const u = (sx - R.cam.x) / z;
      const v = (sy - R.cam.y) / z;
      const fx = u / TL.TW + v / TL.TH;
      const fy = v / TL.TH - u / TL.TW;
      let best = null;
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          const x = Math.round(fx) + dx, y = Math.round(fy) + dy;
          if (!TL.inBounds(state, x, y)) continue;
          const t = TL.tileAt(state, x, y);
          const c = R.toScreen(x, y, R.tileLift(t));
          const hw = (TL.TW / 2) * z, hh = (TL.TH / 2) * z;
          const px = sx - c.x, py = sy - c.y;
          if (Math.abs(px) / hw + Math.abs(py) / hh <= 1) {
            const lift = R.tileLift(t);
            if (!best || lift >= best.lift) best = { x, y, lift };
          }
        }
      }
      return best;
    };

    /* ---------- effects ---------- */
    R.burst = function (x, y, color) {
      const t = R.state && TL.tileAt(R.state, x, y);
      const lift = t ? R.tileLift(t) : 8;
      for (let i = 0; i < 9; i++) {
        R.particles.push({
          x: x + (Math.random() - 0.5) * 0.5,
          y: y + (Math.random() - 0.5) * 0.5,
          lift: lift + 8,
          vx: (Math.random() - 0.5) * 3.4,
          vy: -Math.random() * 2.6 - 0.6,
          vlift: 12 + Math.random() * 26,
          life: 0.55 + Math.random() * 0.35,
          t: 0,
          color: color || '#ffffff',
          size: 1.6 + Math.random() * 2.4
        });
      }
    };
    R.text = function (x, y, text, color) {
      const t = R.state && TL.tileAt(R.state, x, y);
      const lift = t ? R.tileLift(t) : 8;
      R.floats.push({ x, y, lift: lift + 18, text, color: color || '#fff', t: 0, life: 0.95 });
    };
    R.shake = function (mag) {
      R.shakeMag = Math.max(R.shakeMag, mag);
      R.shakeT = 0.35;
    };

    R.update = function (dt, state) {
      R.state = state;
      R.time += dt;
      if (R.shakeT > 0) {
        R.shakeT -= dt;
        if (R.shakeT <= 0) R.shakeMag = 0;
      }
      for (let i = R.particles.length - 1; i >= 0; i--) {
        const p = R.particles[i];
        p.t += dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.lift += p.vlift * dt;
        p.vlift -= 42 * dt;
        if (p.t >= p.life) R.particles.splice(i, 1);
      }
      for (let i = R.floats.length - 1; i >= 0; i--) {
        const f = R.floats[i];
        f.t += dt;
        f.lift += 16 * dt;
        if (f.t >= f.life) R.floats.splice(i, 1);
      }
      if (state) {
        for (const u of state.units) {
          if (u.vx === undefined) { u.vx = u.x; u.vy = u.y; }
          u.vx += (u.x - u.vx) * Math.min(1, dt * 9);
          u.vy += (u.y - u.vy) * Math.min(1, dt * 9);
          if (u.flash > 0) u.flash = Math.max(0, u.flash - dt);
        }
      }
    };

    /* ---------- background ---------- */
    function drawBackground() {
      if (!R.bg) {
        const g = ctx.createLinearGradient(0, 0, 0, R.h);
        g.addColorStop(0, '#06171f');
        g.addColorStop(0.45, '#0a2a3a');
        g.addColorStop(1, '#061820');
        R.bg = g;
      }
      ctx.fillStyle = R.bg;
      ctx.fillRect(0, 0, R.w, R.h);
      /* slow horizontal swell lines for ocean depth */
      ctx.save();
      ctx.globalAlpha = 0.1;
      ctx.strokeStyle = '#6fd0d8';
      ctx.lineWidth = 1;
      for (let i = 0; i < 9; i++) {
        const y = (R.h * (i + 0.5)) / 9;
        ctx.beginPath();
        for (let x = 0; x <= R.w; x += 24) {
          const yy = y + Math.sin(x * 0.008 + R.time * 0.35 + i) * 6;
          if (x === 0) ctx.moveTo(x, yy); else ctx.lineTo(x, yy);
        }
        ctx.stroke();
      }
      ctx.restore();
    }

    /* ---------- terrain ---------- */
    function topFacePts(cx, cy, z) {
      const hw = (TL.TW / 2) * z, hh = (TL.TH / 2) * z;
      return [[cx, cy - hh], [cx + hw, cy], [cx, cy + hh], [cx - hw, cy]];
    }

    function drawWater(t, cx, cy, z, hw, hh, variant) {
      const wob = Math.sin(R.time * 0.9 + t.x * 0.7 + t.y * 0.4) * 0.5 + 0.5;
      ctx.fillStyle = variant === 1 ? shade(PAL.deep, -0.05 + wob * 0.03) : shade(PAL.shallow, -0.04 + wob * 0.05);
      poly(topFacePts(cx, cy, z));
      ctx.fill();
      ctx.strokeStyle = alpha('#8fd9e6', 0.16);
      ctx.lineWidth = Math.max(1, z);
      for (let i = 0; i < 2; i++) {
        const off = (i - 0.5) * hh * 0.7 + Math.sin(R.time * 0.7 + t.x + t.y + i * 2) * 2 * z;
        ctx.beginPath();
        ctx.moveTo(cx - hw * 0.45 + 6 * z, cy + off);
        ctx.quadraticCurveTo(cx, cy + off - 3 * z, cx + hw * 0.45 - 6 * z, cy + off);
        ctx.stroke();
      }
    }

    function drawTile(t, state) {
      const z = R.cam.z;
      const lift = R.tileLift(t);
      const c = R.toScreen(t.x, t.y, lift);
      const hw = (TL.TW / 2) * z, hh = (TL.TH / 2) * z;
      const pad = 90 * z;
      if (c.x < -pad || c.x > R.w + pad || c.y < -pad || c.y > R.h + pad) return;

      const water = TL.isWater(state, t);
      const explored = TL.exploredBy(state, state.player, t.x, t.y);

      if (!explored) {
        drawFogTile(c.x, c.y, z);
        return;
      }

      if (water) {
        drawWater(t, c.x, c.y, z, hw, hh, t.t === 'deep' ? 1 : 0);
        if (t.t === 'flat') {
          /* foam ring where the sea swallowed the sand */
          ctx.strokeStyle = alpha('#dff6f8', 0.36);
          ctx.lineWidth = 1.5 * z;
          ctx.beginPath();
          ctx.moveTo(c.x - hw * 0.7, c.y - hh * 0.15);
          ctx.quadraticCurveTo(c.x - hw * 0.35, c.y - hh * 0.55, c.x, c.y - hh * 0.45);
          ctx.stroke();
        }
      } else {
        /* side faces give the island its thickness */
        const depth = (t.t === 'mountain' ? 20 : 13) * z;
        const left = [[c.x - hw, c.y], [c.x, c.y + hh], [c.x, c.y + hh + depth], [c.x - hw, c.y + depth]];
        const right = [[c.x + hw, c.y], [c.x, c.y + hh], [c.x, c.y + hh + depth], [c.x + hw, c.y + depth]];
        ctx.fillStyle = t.t === 'mountain' ? shade(PAL.rockDark, -0.18) : shade(PAL.sandWet, -0.42);
        poly(left); ctx.fill();
        ctx.fillStyle = t.t === 'mountain' ? shade(PAL.rockDark, -0.32) : shade(PAL.sandWet, -0.55);
        poly(right); ctx.fill();

        let base = PAL.grass;
        if (t.t === 'flat') base = PAL.sand;
        else if (t.t === 'forest') base = PAL.forest;
        else if (t.t === 'mountain') base = PAL.rock;
        if (t.village) base = shade(base, -0.02);
        const variation = (hashTile(t.x, t.y) - 0.5) * 0.08;
        ctx.fillStyle = shade(base, variation);
        poly(topFacePts(c.x, c.y, z));
        ctx.fill();

        /* grass speckles */
        if (t.t === 'plain' || t.t === 'forest') {
          ctx.fillStyle = alpha('#eaf7d9', 0.18);
          for (let i = 0; i < 3; i++) {
            const rx = (hashTile(t.x * 3 + i, t.y * 7 + i) - 0.5) * hw * 1.1;
            const ry = (hashTile(t.x * 5 + i, t.y * 2 + i) - 0.5) * hh * 1.1;
            ctx.fillRect(c.x + rx, c.y + ry, 2 * z, 1.2 * z);
          }
        }

        if (t.t === 'flat') {
          /* wet sand gradient at the waterline */
          ctx.fillStyle = alpha('#9fb98f', 0.25);
          poly([[c.x - hw, c.y], [c.x, c.y + hh], [c.x, c.y + hh * 0.55], [c.x - hw * 0.45, c.y]]);
          ctx.fill();
          if (t.pool && !t.pooled) {
            const px = c.x + hw * 0.08, py = c.y + hh * 0.08;
            const pr = 7 * z;
            ctx.fillStyle = 'rgba(47,127,150,0.55)';
            ctx.beginPath();
            ctx.ellipse(px, py, pr * 1.35, pr * 0.62, 0, 0, 6.29);
            ctx.fill();
            ctx.fillStyle = 'rgba(143,228,242,0.45)';
            ctx.beginPath();
            ctx.ellipse(px, py - 0.6 * z, pr * 1.02, pr * 0.4, 0, 0, 6.29);
            ctx.fill();
            ctx.strokeStyle = 'rgba(232,255,255,0.5)';
            ctx.lineWidth = 1 * z;
            ctx.beginPath();
            ctx.arc(px, py, pr * 1.2, Math.PI * 1.12, Math.PI * 1.72);
            ctx.stroke();
          }
        }

        if (t.t === 'forest') drawForest(c, z, t);
        if (t.t === 'mountain') drawMountain(c, z, t, state);
        if (t.village) drawVillage(t, c, z);
      }

      /* visible-but-not-currently-seen tiles get a memory dim */
      if (!TL.visibleTo(state, state.player, t.x, t.y)) {
        ctx.fillStyle = 'rgba(6,22,30,0.42)';
        poly(topFacePts(c.x, c.y, z));
        ctx.fill();
      }
    }

    function drawFogTile(cx, cy, z) {
      ctx.fillStyle = 'rgba(9,28,38,0.96)';
      poly(topFacePts(cx, cy, z));
      ctx.fill();
    }

    /* one continuous cloud bank over every unexplored tile, drawn after the terrain */
    function drawFogLayer(state) {
      const z = R.cam.z, W = state.W, H = state.H;
      ctx.save();
      ctx.beginPath();
      for (const t of state.tiles) {
        if (TL.exploredBy(state, state.player, t.x, t.y)) continue;
        const c = R.toScreen(t.x, t.y, 0);
        const hw = (TL.TW / 2) * z, hh = (TL.TH / 2) * z;
        ctx.moveTo(c.x, c.y - hh);
        ctx.lineTo(c.x + hw, c.y);
        ctx.lineTo(c.x, c.y + hh);
        ctx.lineTo(c.x - hw, c.y);
        ctx.closePath();
      }
      ctx.clip();

      const rng = TL.mulberry32((state.seed ^ 0x51ed270b) >>> 0);
      for (let i = 0; i < 30; i++) {
        const gx = rng() * W, gy = rng() * H;
        const rad = (1.2 + rng() * 2.2);
        const p = R.toScreen(gx, gy, 0);
        const rr = rad * TL.TW * 0.5 * z * 1.5;
        const a = 0.025 + rng() * 0.05;
        const grad = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, rr);
        grad.addColorStop(0, `rgba(166,196,210,${a})`);
        grad.addColorStop(1, 'rgba(166,196,210,0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(p.x, p.y, rr, 0, 6.29);
        ctx.fill();
      }
      for (let i = 0; i < 14; i++) {
        const gx = rng() * W, gy = rng() * H;
        const rad = (1.2 + rng() * 2.2);
        const p = R.toScreen(gx, gy, 0);
        const rr = rad * TL.TW * 0.5 * z * 1.4;
        const grad = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, rr);
        grad.addColorStop(0, 'rgba(3,14,21,0.2)');
        grad.addColorStop(1, 'rgba(3,14,21,0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(p.x, p.y, rr, 0, 6.29);
        ctx.fill();
      }
      ctx.restore();

      /* bright crest where the known world meets the cloud */
      ctx.strokeStyle = 'rgba(212,238,244,0.30)';
      ctx.lineWidth = 2.2 * z;
      const hw = (TL.TW / 2) * z, hh = (TL.TH / 2) * z;
      for (const t of state.tiles) {
        if (TL.exploredBy(state, state.player, t.x, t.y)) continue;
        const c = R.toScreen(t.x, t.y, 0);
        const edges = [
          { n: [t.x, t.y - 1], a: [c.x, c.y - hh], b: [c.x + hw, c.y] },
          { n: [t.x + 1, t.y], a: [c.x + hw, c.y], b: [c.x, c.y + hh] },
          { n: [t.x, t.y + 1], a: [c.x, c.y + hh], b: [c.x - hw, c.y] },
          { n: [t.x - 1, t.y], a: [c.x - hw, c.y], b: [c.x, c.y - hh] }
        ];
        for (const e of edges) {
          if (!TL.exploredBy(state, state.player, e.n[0], e.n[1])) continue;
          ctx.beginPath();
          ctx.moveTo(e.a[0], e.a[1]);
          ctx.lineTo(e.b[0], e.b[1]);
          ctx.stroke();
        }
      }
    }

    function drawForest(c, z, t) {
      const spots = t.forestSpots || (t.forestSpots = (() => {
        const n = 2 + Math.floor(hashTile(t.x + 17, t.y + 3) * 3);
        const out = [];
        for (let i = 0; i < n; i++) {
          const a = hashTile(t.x * 7 + i, t.y * 13 + i);
          const b = hashTile(t.x * 3 + i * 5, t.y * 11 + i);
          out.push({
            x: (a - 0.5) * 24,
            y: (b - 0.5) * 12 + 2,
            s: 0.62 + hashTile(t.x + i * 9, t.y + i * 4) * 0.5,
            tone: hashTile(t.x + i, t.y * 5 + i)
          });
        }
        return out.sort((p, q) => p.y - q.y);
      })());
      for (const s of spots) {
        const tx = c.x + s.x * z, ty = c.y + s.y * z;
        const h = 24 * z * s.s;
        const dark = s.tone > 0.5 ? '#1d5740' : '#204f3b';
        const mid = s.tone > 0.5 ? '#2d7a53' : '#30714f';
        const lit = s.tone > 0.5 ? '#3f9463' : '#43a06a';
        ctx.fillStyle = alpha('#0a1a22', 0.24);
        ctx.beginPath();
        ctx.ellipse(tx + 2 * z, ty + 1 * z, 7 * z * s.s, 3 * z * s.s, 0, 0, 6.29);
        ctx.fill();
        ctx.fillStyle = '#5a4632';
        ctx.fillRect(tx - 1.3 * z, ty - 6 * z, 2.6 * z, 7 * z);
        ctx.fillStyle = dark;
        poly([[tx, ty - h], [tx + 9 * z * s.s, ty - 4 * z], [tx - 9 * z * s.s, ty - 4 * z]]);
        ctx.fill();
        ctx.fillStyle = mid;
        poly([[tx, ty - h * 1.05], [tx + 7 * z * s.s, ty - 10 * z], [tx - 7 * z * s.s, ty - 10 * z]]);
        ctx.fill();
        ctx.fillStyle = lit;
        poly([[tx, ty - h * 1.1], [tx + 5 * z * s.s, ty - 17 * z], [tx - 5 * z * s.s, ty - 17 * z]]);
        ctx.fill();
      }
    }

    function drawMountain(c, z, t, state) {
      const s = 0.86 + hashTile(t.x, t.y) * 0.3;
      let ridge = 0;
      if (state) {
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const o = TL.tileAt(state, t.x + dx, t.y + dy);
          if (o && o.t === 'mountain') ridge++;
        }
      }
      const peak = ridge <= 1;
      const h = (peak ? 31 : 21) * z * s;
      const half = (peak ? 21 : 23) * z;
      ctx.fillStyle = alpha('#0a1a22', 0.22);
      ctx.beginPath();
      ctx.ellipse(c.x, c.y + 3 * z, half * 1.1, 8 * z, 0, 0, 6.29);
      ctx.fill();
      /* left face lit, right face shaded */
      ctx.fillStyle = peak ? '#8f8c85' : '#857f76';
      poly([[c.x - half, c.y + 5 * z], [c.x, c.y - h], [c.x, c.y + 8 * z]]);
      ctx.fill();
      ctx.fillStyle = peak ? '#66645f' : '#5f5952';
      poly([[c.x + half, c.y + 5 * z], [c.x, c.y - h], [c.x, c.y + 8 * z]]);
      ctx.fill();
      /* ridge line and a second shoulder so it is not a plain cone */
      ctx.strokeStyle = alpha('#2b2a28', 0.28);
      ctx.lineWidth = 1.2 * z;
      ctx.beginPath();
      ctx.moveTo(c.x, c.y - h);
      ctx.lineTo(c.x + 3 * z, c.y + 6 * z);
      ctx.stroke();
      ctx.fillStyle = peak ? '#7d7a74' : '#736d65';
      poly([[c.x - half * 0.62, c.y + 5 * z], [c.x - half * 0.2, c.y - h * 0.52], [c.x + half * 0.2, c.y + 5 * z]]);
      ctx.fill();
      if (!peak) return;
      /* snow only on the tip */
      const capY = c.y - h * 0.7;
      ctx.fillStyle = PAL.snow;
      poly([
        [c.x, c.y - h],
        [c.x + 8 * z, capY + 1 * z],
        [c.x + 3 * z, capY + 3.5 * z],
        [c.x - 2 * z, capY + 2 * z],
        [c.x - 8 * z, capY + 1 * z]
      ]);
      ctx.fill();
    }

    function drawVillage(t, c, z) {
      const f = t.owner >= 0 ? TL.TRIBES[t.owner] : null;
      const ink = '#0a1a22';
      const cap = f ? f.color : '#d8c8a8';
      const roof = f ? f.dark : '#8a7554';
      /* two huts */
      const huts = [[-9, 1, 1], [8, 5, 0.82]];
      for (const [ox, oy, s] of huts) {
        const bx = c.x + ox * z, by = c.y + oy * z;
        ctx.fillStyle = alpha(ink, 0.25);
        ctx.beginPath();
        ctx.ellipse(bx, by + 2 * z, 9 * z * s, 3.4 * z * s, 0, 0, 6.29);
        ctx.fill();
        ctx.fillStyle = '#e8dcc0';
        ctx.fillRect(bx - 5 * z * s, by - 6 * z * s, 10 * z * s, 7 * z * s);
        ctx.fillStyle = roof;
        poly([[bx - 7 * z * s, by - 6 * z * s], [bx, by - 13 * z * s], [bx + 7 * z * s, by - 6 * z * s]]);
        ctx.fill();
        ctx.fillStyle = alpha(cap, 0.9);
        ctx.fillRect(bx - 0.8 * z, by - 18 * z * s, 1.6 * z, 5 * z * s);
        ctx.beginPath();
        ctx.moveTo(bx + 0.8 * z, by - 18 * z * s);
        ctx.lineTo(bx + 6 * z * s, by - 16 * z * s);
        ctx.lineTo(bx + 0.8 * z, by - 13.5 * z * s);
        ctx.closePath();
        ctx.fill();
      }
      if (t.city) {
        /* keep tower marks a city */
        ctx.fillStyle = shade(cap, -0.1);
        ctx.fillRect(c.x - 2 * z, c.y - 20 * z, 4 * z, 9 * z);
        ctx.fillStyle = '#f7f2e2';
        ctx.fillRect(c.x - 3 * z, c.y - 22 * z, 6 * z, 2.5 * z);
        ctx.strokeStyle = alpha(cap, 0.75);
        ctx.lineWidth = 2 * z;
        poly(topFacePts(c.x, c.y, z));
        ctx.stroke();
      }
      if (t.name && z > 0.55 && !R.hideLabels) {
        const fs = Math.max(11, Math.round(11 * Math.min(z, 1.2)));
        ctx.font = `700 ${fs}px "Segoe UI", system-ui, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'alphabetic';
        ctx.lineWidth = Math.max(2.5, 3 * z);
        ctx.strokeStyle = 'rgba(4,18,26,0.78)';
        ctx.strokeText(t.name, c.x, c.y - 28 * z);
        ctx.fillStyle = f ? cap : 'rgba(244,236,216,0.95)';
        ctx.fillText(t.name, c.x, c.y - 28 * z);
      }
    }

    /* ---------- units ---------- */
    function drawUnit(u, state) {
      const z = R.cam.z;
      const t = TL.tileAt(state, u.x, u.y);
      const lift = (t ? R.tileLift(t) : 8) + 4;
      const p = R.toScreen(u.vx, u.vy, lift);
      const f = TL.TRIBES[u.owner];
      const spec = TL.UNITS[u.type];
      const s = z;
      const bob = Math.sin(R.time * 2.4 + u.bob) * 1.2 * z;
      const cx = p.x, cy = p.y + bob;
      const selected = R.view.sel && R.view.sel.id === u.id;
      const done = u.acted && u.owner === state.player;

      ctx.save();
      ctx.globalAlpha = done ? 0.72 : 1;
      /* shadow */
      ctx.fillStyle = alpha('#04141b', 0.34);
      ctx.beginPath();
      ctx.ellipse(cx, p.y + 2 * z, 11 * s, 4 * s, 0, 0, 6.29);
      ctx.fill();

      const ink = '#08161d';
      ctx.strokeStyle = ink;
      ctx.lineWidth = Math.max(1, 1.6 * s);
      ctx.lineJoin = 'round';

      if (u.type === 'rider') {
        /* mount body */
        ctx.fillStyle = shade(f.dark, -0.1);
        ctx.beginPath();
        ctx.ellipse(cx, cy - 6 * s, 13 * s, 6.5 * s, 0, 0, 6.29);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = shade(f.dark, -0.25);
        ctx.fillRect(cx - 10 * s, cy - 3 * s, 2.6 * s, 6 * s);
        ctx.fillRect(cx + 7 * s, cy - 3 * s, 2.6 * s, 6 * s);
        ctx.fillStyle = shade(f.dark, -0.05);
        ctx.beginPath();
        ctx.ellipse(cx + 12 * s, cy - 11 * s, 5 * s, 4 * s, -0.5, 0, 6.29);
        ctx.fill();
        ctx.stroke();
        drawBody(cx - 1 * s, cy - 10 * s, s, f, ink, u);
      } else if (u.type === 'catapult') {
        ctx.fillStyle = '#6a4b34';
        ctx.fillRect(cx - 12 * s, cy - 10 * s, 24 * s, 7 * s);
        ctx.strokeRect(cx - 12 * s, cy - 10 * s, 24 * s, 7 * s);
        ctx.fillStyle = '#3d2c20';
        ctx.beginPath();
        ctx.arc(cx - 8 * s, cy - 2 * s, 4 * s, 0, 6.29);
        ctx.arc(cx + 8 * s, cy - 2 * s, 4 * s, 0, 6.29);
        ctx.fill();
        ctx.strokeStyle = shade(f.color, -0.1);
        ctx.lineWidth = 2.6 * s;
        ctx.beginPath();
        ctx.moveTo(cx - 6 * s, cy - 9 * s);
        ctx.lineTo(cx + 8 * s, cy - 24 * s);
        ctx.stroke();
        ctx.fillStyle = f.color;
        ctx.beginPath();
        ctx.arc(cx + 8 * s, cy - 25 * s, 3.2 * s, 0, 6.29);
        ctx.fill();
        ctx.strokeStyle = ink;
        ctx.lineWidth = Math.max(1, 1.4 * s);
        ctx.stroke();
      } else {
        drawBody(cx, cy, s, f, ink, u);
      }

      /* weapon / shield per class */
      ctx.strokeStyle = ink;
      ctx.lineWidth = Math.max(1, 1.4 * s);
      if (u.type === 'warrior') {
        ctx.strokeStyle = '#e9eef0';
        ctx.lineWidth = 2.2 * s;
        ctx.beginPath();
        ctx.moveTo(cx + 8 * s, cy - 6 * s);
        ctx.lineTo(cx + 13 * s, cy - 20 * s);
        ctx.stroke();
        ctx.strokeStyle = ink;
        ctx.lineWidth = 1.2 * s;
        ctx.beginPath();
        ctx.moveTo(cx + 8 * s, cy - 7 * s);
        ctx.lineTo(cx + 12 * s, cy - 12 * s);
        ctx.stroke();
      } else if (u.type === 'archer') {
        ctx.strokeStyle = '#d9b98a';
        ctx.lineWidth = 2 * s;
        ctx.beginPath();
        ctx.arc(cx + 9 * s, cy - 12 * s, 7 * s, -1.2, 1.2);
        ctx.stroke();
        ctx.strokeStyle = '#f2ead9';
        ctx.lineWidth = 0.9 * s;
        ctx.beginPath();
        ctx.moveTo(cx + 11 * s, cy - 18.4 * s);
        ctx.lineTo(cx + 11 * s, cy - 5.6 * s);
        ctx.stroke();
      } else if (u.type === 'defender') {
        ctx.fillStyle = shade(f.color, 0.12);
        ctx.beginPath();
        ctx.moveTo(cx - 4 * s, cy - 19 * s);
        ctx.lineTo(cx - 15 * s, cy - 16 * s);
        ctx.lineTo(cx - 15 * s, cy - 6 * s);
        ctx.lineTo(cx - 4 * s, cy - 3 * s);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = ink;
        ctx.lineWidth = 1.3 * s;
        ctx.stroke();
        ctx.strokeStyle = alpha('#ffffff', 0.55);
        ctx.beginPath();
        ctx.moveTo(cx - 9.5 * s, cy - 16.5 * s);
        ctx.lineTo(cx - 9.5 * s, cy - 6 * s);
        ctx.stroke();
      }

      /* health bar */
      if (u.hp < spec.hp) {
        const w = 16 * s, h = 2.6 * s;
        const bx = cx - w / 2, by = cy - 30 * s;
        ctx.fillStyle = alpha('#06161d', 0.72);
        ctx.fillRect(bx - 0.7 * s, by - 0.7 * s, w + 1.4 * s, h + 1.4 * s);
        const ratio = Math.max(0, u.hp / spec.hp);
        ctx.fillStyle = ratio > 0.55 ? '#6fe08a' : ratio > 0.28 ? '#f2c14e' : '#ff6b52';
        ctx.fillRect(bx, by, w * ratio, h);
      }

      if (u.flash > 0) {
        ctx.fillStyle = `rgba(255,255,255,${Math.min(0.6, u.flash * 1.6)})`;
        ctx.beginPath();
        ctx.arc(cx, cy - 12 * s, 14 * s, 0, 6.29);
        ctx.fill();
      }

      /* selection ring */
      if (selected) {
        ctx.strokeStyle = alpha('#9ff0e6', 0.9);
        ctx.lineWidth = 1.8 * s;
        ctx.beginPath();
        ctx.ellipse(cx, p.y + 1 * s, 13 * s, 5.2 * s, 0, 0, 6.29);
        ctx.stroke();
        /* little marker above the head */
        ctx.fillStyle = alpha('#9ff0e6', 0.95);
        poly([[cx, p.y - 34 * s], [cx + 4 * s, p.y - 40 * s], [cx - 4 * s, p.y - 40 * s]]);
        ctx.fill();
      }
      ctx.restore();
    }

    function drawBody(cx, cy, s, f, ink, u) {
      /* legs */
      ctx.fillStyle = f.ink;
      ctx.fillRect(cx - 5 * s, cy - 6 * s, 3 * s, 6 * s);
      ctx.fillRect(cx + 2 * s, cy - 6 * s, 3 * s, 6 * s);
      /* torso: low-poly trapezoid in tribe colour */
      ctx.fillStyle = f.color;
      ctx.beginPath();
      ctx.moveTo(cx - 7 * s, cy - 7 * s);
      ctx.lineTo(cx - 5.5 * s, cy - 18 * s);
      ctx.lineTo(cx + 5.5 * s, cy - 18 * s);
      ctx.lineTo(cx + 7 * s, cy - 7 * s);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = ink;
      ctx.lineWidth = Math.max(1, 1.4 * s);
      ctx.stroke();
      /* belt */
      ctx.fillStyle = shade(f.color, -0.35);
      ctx.fillRect(cx - 6.6 * s, cy - 10 * s, 13.2 * s, 2.4 * s);
      /* head + helmet */
      ctx.fillStyle = '#f0c9a4';
      ctx.beginPath();
      ctx.arc(cx, cy - 22 * s, 5 * s, 0, 6.29);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = shade(f.color, 0.18);
      ctx.beginPath();
      ctx.arc(cx, cy - 23.5 * s, 5.2 * s, Math.PI, 0);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      /* tiny plume so tribes read at a glance */
      ctx.fillStyle = shade(f.color, 0.35);
      ctx.fillRect(cx - 1 * s, cy - 30 * s, 2 * s, 3.4 * s);
    }

    /* ---------- overlays ---------- */
    function tileDiamond(cx, cy, z) {
      const hw = (TL.TW / 2) * z, hh = (TL.TH / 2) * z;
      return [[cx, cy - hh], [cx + hw, cy], [cx, cy + hh], [cx - hw, cy]];
    }

    function drawOverlays(state) {
      const z = R.cam.z;
      const v = R.view;
      const pulse = 0.5 + Math.sin(R.time * 3.4) * 0.5;

      const paint = (x, y, fill, stroke, liftBoost) => {
        const t = TL.tileAt(state, x, y);
        if (!t) return;
        const c = R.toScreen(x, y, R.tileLift(t) + 0.6);
        poly(tileDiamond(c.x, c.y, z));
        if (fill) { ctx.fillStyle = fill; ctx.fill(); }
        if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = 1.4 * z; ctx.stroke(); }
      };

      if (v.reach) {
        for (const key of v.reach.keys()) {
          const x = key % state.W, y = (key / state.W) | 0;
          paint(x, y, 'rgba(96,230,208,0.17)', 'rgba(122,244,224,0.34)');
        }
      }
      if (v.attack) {
        for (const key of v.attack) {
          const x = key % state.W, y = (key / state.W) | 0;
          paint(x, y, 'rgba(255,104,84,0.26)', 'rgba(255,138,114,0.7)');
        }
      }

      /* flood warning: flats that drown next turn */
      if (state.tide === 'low' && state.tideLeft <= 1) {
        for (const t of state.tiles) {
          if (t.t !== 'flat' || !TL.exploredBy(state, state.player, t.x, t.y)) continue;
          const c = R.toScreen(t.x, t.y, R.tileLift(t));
          ctx.save();
          ctx.globalAlpha = 0.35 + pulse * 0.3;
          ctx.strokeStyle = '#f2b45c';
          ctx.lineWidth = 2 * z;
          ctx.setLineDash([5 * z, 4 * z]);
          poly(tileDiamond(c.x, c.y, z));
          ctx.stroke();
          ctx.restore();
        }
      }

      if (v.hover) {
        paint(v.hover.x, v.hover.y, 'rgba(255,255,255,0.05)', 'rgba(255,255,255,0.45)');
      }

      if (v.sel) {
        const t = TL.tileAt(state, v.sel.x, v.sel.y);
        const c = R.toScreen(v.sel.x, v.sel.y, R.tileLift(t) + 1);
        ctx.strokeStyle = `rgba(255,255,255,${0.55 + pulse * 0.4})`;
        ctx.lineWidth = 2.4 * z;
        poly(tileDiamond(c.x, c.y, z));
        ctx.stroke();
      }
    }

    function drawFloatsAndParticles() {
      const z = R.cam.z;
      for (const p of R.particles) {
        const s = R.toScreen(p.x, p.y, p.lift);
        const a = Math.max(0, 1 - p.t / p.life);
        ctx.fillStyle = alpha(p.color.length === 7 ? p.color : '#ffffff', a);
        ctx.save();
        ctx.translate(s.x, s.y);
        ctx.rotate(p.t * 6 + p.size);
        ctx.fillRect(-p.size * z * 0.5, -p.size * z * 0.5, p.size * z, p.size * z);
        ctx.restore();
      }
      ctx.textAlign = 'center';
      for (const f of R.floats) {
        const s = R.toScreen(f.x, f.y, f.lift);
        const a = Math.max(0, 1 - Math.max(0, f.t - f.life * 0.55) / (f.life * 0.45));
        const size = 13 * Math.min(1.5, z);
        ctx.font = `800 ${size}px "Segoe UI", system-ui, sans-serif`;
        ctx.lineWidth = 3;
        ctx.strokeStyle = `rgba(5,20,27,${a * 0.85})`;
        ctx.strokeText(f.text, s.x, s.y);
        ctx.fillStyle = f.color;
        ctx.globalAlpha = a;
        ctx.fillText(f.text, s.x, s.y);
        ctx.globalAlpha = 1;
      }
      ctx.textAlign = 'start';
    }

    R.render = function (state) {
      if (!state) return;
      R.state = state;
      ctx.setTransform(R.dpr, 0, 0, R.dpr, 0, 0);
      drawBackground();

      ctx.save();
      if (R.shakeT > 0) {
        const k = (R.shakeT / 0.35) * R.shakeMag;
        ctx.translate((Math.random() - 0.5) * k, (Math.random() - 0.5) * k);
      }

      const W = state.W, H = state.H;
      for (let s = 0; s <= W + H - 2; s++) {
        const x0 = Math.max(0, s - (H - 1));
        const x1 = Math.min(W - 1, s);
        for (let x = x0; x <= x1; x++) {
          const y = s - x;
          const t = state.tiles[y * W + x];
          drawTile(t, state);
          const vis = TL.visibleTo(state, state.player, x, y);
          const u = TL.unitAt(state, x, y);
          if (u && (vis || u.owner === state.player)) drawUnit(u, state);
        }
      }
      drawFogLayer(state);
      drawOverlays(state);
      drawFloatsAndParticles();
      ctx.restore();
    };

    R.resize();
    return R;
  };
})();
