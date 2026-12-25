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

  /* ---------- AI ground textures → textured tile sprites ---------- */
  const TEX_OF = {
    plain: { tex: 'grass', tint: PAL.grass },
    forest: { tex: 'grass', tint: PAL.forest },
    mountain: { tex: 'rock', tint: PAL.rock },
    flat: { tex: 'sand', tint: PAL.sand },
    deep: { tex: 'water', tint: PAL.deep },
    shallow: { tex: 'water', tint: PAL.shallow }
  };
  const texImgs = {};
  let spriteBank = null;
  let spriteTried = false;

  function loadTextures() {
    if (spriteTried || !TL.TEX) return;
    spriteTried = true;
    for (const k in TL.TEX) {
      const im = new Image();
      im.decoding = 'sync';
      im.src = TL.TEX[k];
      texImgs[k] = im;
    }
  }

  function makeSprite(im, tint, variant) {
    const SS = 2;
    const W = TL.TW * SS, H = TL.TH * SS;
    const cv = document.createElement('canvas');
    cv.width = W; cv.height = H;
    const c = cv.getContext('2d');
    c.beginPath();
    c.moveTo(W / 2, 0); c.lineTo(W, H / 2); c.lineTo(W / 2, H); c.lineTo(0, H / 2); c.closePath();
    c.save();
    c.clip();
    let pat = c.createPattern(im, 'repeat');
    if (pat && pat.setTransform && typeof DOMMatrix === 'function') {
      const ox = (variant * 37) % 256, oy = (variant * 91) % 256;
      pat.setTransform(new DOMMatrix([0.42, 0, 0, 0.42, -ox, -oy]));
    }
    c.fillStyle = pat || tint;
    c.fillRect(0, 0, W, H);
    /* push the photo texture onto the palette, then light the face */
    c.globalCompositeOperation = 'color';
    c.fillStyle = tint;
    c.fillRect(0, 0, W, H);
    c.globalCompositeOperation = 'multiply';
    c.fillStyle = shade(tint, 0.14);
    c.fillRect(0, 0, W, H);
    c.globalCompositeOperation = 'source-over';
    const g = c.createLinearGradient(0, 0, W * 0.4, H);
    g.addColorStop(0, 'rgba(255,255,255,0.06)');
    g.addColorStop(0.5, 'rgba(255,255,255,0)');
    g.addColorStop(1, 'rgba(0,0,0,0.10)');
    c.fillStyle = g;
    c.fillRect(0, 0, W, H);
    c.restore();
    return cv;
  }

  function ensureSprites() {
    loadTextures();
    if (spriteBank) return spriteBank;
    const keys = Object.keys(TEX_OF);
    for (const k of keys) {
      const tk = TEX_OF[k].tex;
      const im = texImgs[tk];
      if (!im || !im.complete || !im.naturalWidth) return null;
    }
    spriteBank = {};
    for (const k of keys) {
      const { tex, tint } = TEX_OF[k];
      spriteBank[k] = [0, 1, 2, 3].map((v) => makeSprite(texImgs[tex], tint, v));
    }
    return spriteBank;
  }

  TL.TEX_OF = TEX_OF;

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
      tideFx: { t: 0, dir: 1 },
      prof: null,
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
      if (R.tideFx && R.tideFx.t > 0) R.tideFx.t -= dt;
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

    /* ---------- background: the ocean continues past the edge of the world ---------- */
    let waterPat = null;
    let waterTileCv = null;
    /* Scale the water texture down ONCE into a 512px tile. Sampling a 256px image at
       0.13 through a pattern transform makes Chrome minify it every single frame,
       which alone cost ~17 ms a frame. */
    function makeWaterTile(im) {
      const S = 512;
      const cv = document.createElement('canvas');
      cv.width = S; cv.height = S;
      const c2 = cv.getContext('2d');
      c2.fillStyle = '#0d2b39';
      c2.fillRect(0, 0, S, S);
      const small = 128;
      const cell = S / small;               // draw the texture at 128px, tiled
      c2.globalAlpha = 0.75;
      for (let y = 0; y < small; y++) {
        for (let x = 0; x < small; x++) {
          c2.drawImage(im, x * cell, y * cell, cell + 0.5, cell + 0.5);
        }
      }
      c2.globalAlpha = 1;
      return cv;
    }
    function drawBackground() {
      ctx.fillStyle = '#0a2331';
      ctx.fillRect(0, 0, R.w, R.h);

      loadTextures();
      const im = texImgs.water;
      if (im && im.complete && im.naturalWidth) {
        if (!waterTileCv) waterTileCv = makeWaterTile(im);
        if (!waterPat) waterPat = ctx.createPattern(waterTileCv, 'repeat');
        if (waterPat) {
          ctx.save();
          ctx.globalAlpha = 0.5;
          ctx.translate(-((R.time * 2.5) % 512), -((R.time * 1.2) % 512));
          ctx.fillStyle = waterPat;
          ctx.fillRect(0, 0, R.w + 512, R.h + 512);
          ctx.restore();
        }
      }

      /* depth: darker at the rim, so the eye stays on the board */
      if (!R.bg || R.bgW !== R.w || R.bgH !== R.h) {
        const g = ctx.createRadialGradient(R.w * 0.5, R.h * 0.45, Math.min(R.w, R.h) * 0.2,
          R.w * 0.5, R.h * 0.5, Math.max(R.w, R.h) * 0.78);
        g.addColorStop(0, 'rgba(4,16,24,0)');
        g.addColorStop(1, 'rgba(3,14,21,0.72)');
        R.bg = g;
        R.bgW = R.w;
        R.bgH = R.h;
      }
      ctx.fillStyle = R.bg;
      ctx.fillRect(0, 0, R.w, R.h);

      /* slow swell lines for ocean depth */
      ctx.save();
      ctx.globalAlpha = 0.07;
      ctx.strokeStyle = '#8fe0e8';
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

    function drawWater(t, cx, cy, z, hw, hh, variant, submerged) {
      const wob = Math.sin(R.time * 0.9 + t.x * 0.7 + t.y * 0.4) * 0.5 + 0.5;
      const bank = ensureSprites();
      if (bank) {
        const arr = bank[variant === 1 ? 'deep' : 'shallow'];
        ctx.drawImage(arr[(hashTile(t.x, t.y) * 4) | 0], cx - hw, cy - hh, hw * 2, hh * 2);
        ctx.fillStyle = submerged
          ? `rgba(56,178,182,${0.22 + wob * 0.10})`
          : `rgba(18,69,95,${0.06 + wob * 0.06})`;
        poly(topFacePts(cx, cy, z));
        ctx.fill();
        if (submerged) {
          /* the sand is still right under the surface: pale turquoise + foam */
          ctx.fillStyle = `rgba(168,240,236,${0.10 + wob * 0.08})`;
          ctx.beginPath();
          ctx.ellipse(cx + (wob - 0.5) * hw * 0.35, cy + (wob - 0.5) * hh * 0.3, hw * 0.5, hh * 0.5, 0, 0, 6.29);
          ctx.fill();
        }
      } else {
        ctx.fillStyle = variant === 1 ? shade(PAL.deep, -0.05 + wob * 0.03) : shade(PAL.shallow, -0.04 + wob * 0.05);
        poly(topFacePts(cx, cy, z));
        ctx.fill();
      }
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
        drawWater(t, c.x, c.y, z, hw, hh, t.t === 'deep' ? 1 : 0, t.t === 'flat');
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
        /* side faces only on the coast: interior tiles need no skirt, and skipping
           them removes the pale grid lines that leaked between neighbours */
        let coastal = false;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const o = TL.tileAt(state, t.x + dx, t.y + dy);
          if (!o || TL.isWater(state, o)) { coastal = true; break; }
        }
        /* mountains carry their own volume in the sprite; a dark skirt under them
           read as a slate slab floating on the water */
        const depth = coastal && t.t !== 'mountain' ? 13 * z : 0;
        if (depth > 0) {
          const left = [[c.x - hw, c.y], [c.x, c.y + hh], [c.x, c.y + hh + depth], [c.x - hw, c.y + depth]];
          const right = [[c.x + hw, c.y], [c.x, c.y + hh], [c.x, c.y + hh + depth], [c.x + hw, c.y + depth]];
          ctx.fillStyle = t.t === 'mountain' ? shade(PAL.rockDark, -0.18) : shade(PAL.sandWet, -0.42);
          poly(left); ctx.fill();
          ctx.fillStyle = t.t === 'mountain' ? shade(PAL.rockDark, -0.32) : shade(PAL.sandWet, -0.55);
          poly(right); ctx.fill();
        }

        let base = PAL.grass;
        if (t.t === 'flat') base = PAL.sand;
        else if (t.t === 'forest') base = PAL.forest;
        else if (t.t === 'mountain') base = PAL.rock;
        if (t.village) base = shade(base, -0.02);
        const variation = (hashTile(t.x, t.y) - 0.5) * 0.035;
        const bank = ensureSprites();
        if (bank && bank[t.t]) {
          const arr = bank[t.t];
          /* solid base diamond first: the texture tile is anti-aliased at its edges,
             so without this the gap between neighbours shows as a pale grid line */
          ctx.fillStyle = shade(base, variation - 0.14);
          ctx.save();
          ctx.translate(c.x, c.y);
          ctx.scale(1.012, 1.008);
          ctx.translate(-c.x, -c.y);
          poly(topFacePts(c.x, c.y, z));
          ctx.fill();
          ctx.restore();
          ctx.drawImage(arr[(hashTile(t.x + 7, t.y + 3) * 4) | 0], c.x - hw - 1.2, c.y - hh - 0.6, hw * 2 + 2.4, hh * 2 + 1.2);
          ctx.fillStyle = variation > 0 ? `rgba(255,255,255,${variation})` : `rgba(0,0,0,${-variation})`;
          poly(topFacePts(c.x, c.y, z));
          ctx.fill();
        } else {
          ctx.fillStyle = shade(base, variation);
          poly(topFacePts(c.x, c.y, z));
          ctx.fill();
        }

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
      ctx.fillStyle = '#2a4c5e';
      poly(topFacePts(cx, cy, z));
      ctx.fill();
      ctx.fillStyle = 'rgba(12,32,44,0.55)';
      poly(topFacePts(cx, cy + 1.5 * z, z * 0.92));
      ctx.fill();
    }

    /* AI cloud sprite, repainted twice with volume: storm body + lit crown */
    function makeCloudTint(im, mode) {
      const S = 256;
      const cv = document.createElement('canvas');
      cv.width = S; cv.height = S;
      const c2 = cv.getContext('2d');
      c2.drawImage(im, 0, 0, S, S);
      c2.globalCompositeOperation = 'source-in';
      const g = c2.createLinearGradient(0, 0, S * 0.25, S);
      if (mode === 'body') {
        g.addColorStop(0, '#5d7f90');
        g.addColorStop(0.45, '#2b4757');
        g.addColorStop(1, '#0b1922');
      } else {
        g.addColorStop(0, '#cfe4ec');
        g.addColorStop(0.55, '#8fadb8');
        g.addColorStop(1, '#4c6a79');
      }
      c2.fillStyle = g;
      c2.fillRect(0, 0, S, S);
      c2.globalCompositeOperation = 'source-over';
      return cv;
    }

    function makeCloudVariant(base, rot, flip) {
      const S = 340;
      const cv = document.createElement('canvas');
      cv.width = S; cv.height = S;
      const c2 = cv.getContext('2d');
      c2.translate(S / 2, S / 2);
      c2.rotate(rot);
      c2.scale(flip ? -1 : 1, 1);
      c2.drawImage(base, -128, -128, 256, 256);
      return cv;
    }

    let fogSprites = null;
    function ensureFogSprites() {
      loadTextures();
      if (fogSprites) return fogSprites;
      const im = texImgs.cloud;
      if (!im || !im.complete || !im.naturalWidth) return null;
      const body = makeCloudTint(im, 'body');
      const top = makeCloudTint(im, 'top');
      const variants = [[0, false], [0.16, true], [-0.1, false], [0.07, true], [-0.2, true]];
      fogSprites = {
        body: variants.map((v) => makeCloudVariant(body, v[0], v[1])),
        top: variants.map((v) => makeCloudVariant(top, v[0], v[1]))
      };
      return fogSprites;
    }

    /* unexplored land lies under a bank of real clouds */
    function drawFogLayer(state) {
      const z = R.cam.z, W = state.W, H = state.H;
      const hw = (TL.TW / 2) * z, hh = (TL.TH / 2) * z;
      const sp = ensureFogSprites();

      /* 1. soft dim over the unknown, clipped so known land stays bright */
      ctx.save();
      ctx.beginPath();
      for (const t of state.tiles) {
        if (TL.exploredBy(state, state.player, t.x, t.y)) continue;
        const c = R.toScreen(t.x, t.y, 0);
        ctx.moveTo(c.x, c.y - hh);
        ctx.lineTo(c.x + hw, c.y);
        ctx.lineTo(c.x, c.y + hh);
        ctx.lineTo(c.x - hw, c.y);
        ctx.closePath();
      }
      ctx.clip();
      ctx.fillStyle = 'rgba(10,30,42,0.80)';
      ctx.fillRect(0, 0, R.w, R.h);
      ctx.restore();

      if (!sp) return;

      /* 2. clouds, iso-squashed, drifting; no clip so edges stay fluffy */
      const step = 1.4;
      const seenAt = (x, y) => TL.inBounds(state, x, y) && TL.exploredBy(state, state.player, x, y);
      for (let y = -6; y < H + 6; y += step) {
        for (let x = -6; x < W + 6; x += step) {
          if (seenAt(x, y)) continue;
          const h = hashTile(x * 3 + 11, y * 5 - 7);
          const drift = Math.sin(R.time * 0.16 + h * 6.28) * 0.30;
          /* keep the drift/jitter small, and drop any cloud that would land on
             known ground — a veil may reach one tile past the frontier, no further */
          const px = x + (h - 0.5) * 1.0 + drift;
          const py = y + (0.5 - h) * 1.0;
          if (seenAt(Math.round(px), Math.round(py))) continue;
          const p = R.toScreen(px, py, 6);
          const big = h > 0.86 ? 1.35 : 1;
          const size = (1.05 + h * 0.6) * big * TL.TW * z * 0.5;
          if (p.x < -size || p.x > R.w + size || p.y < -size || p.y > R.h + size) continue;
          const vi = ((h * 997) | 0) % sp.body.length;
          const spr = sp.body[vi], sprTop = sp.top[vi];
          ctx.globalAlpha = 0.86;
          ctx.drawImage(spr, p.x - size * 1.32, p.y - size * 0.86, size * 2.64, size * 1.68);
          ctx.globalAlpha = 0.22 + h * 0.14;
          const s2 = size * 0.9;
          ctx.drawImage(sprTop, p.x - s2 * 1.2, p.y - s2 * 0.86, s2 * 2.4, s2 * 1.62);
        }
      }
      ctx.globalAlpha = 1;
    }

    function drawForest(c, z, t) {
      const spots = t.forestSpots || (t.forestSpots = (() => {
        const n = 1 + Math.floor(hashTile(t.x + 17, t.y + 3) * 2.2);   // 1–3 trees, not a plantation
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
      const treeArt = artSprite('tree', null);
      for (const s of spots) {
        const tx = c.x + s.x * z, ty = c.y + s.y * z;
        const h = 24 * z * s.s;
        if (treeArt) {
          const th = 30 * z * s.s;
          const tw = th * (treeArt.width / treeArt.height);
          ctx.fillStyle = alpha('#0a1a22', 0.26);
          ctx.beginPath();
          ctx.ellipse(tx + 1.5 * z, ty + 1 * z, 7 * z * s.s, 3 * z * s.s, 0, 0, 6.29);
          ctx.fill();
          ctx.save();
          ctx.translate(tx, ty + 1 * z);
          if (s.tone > 0.5) ctx.scale(-1, 1);
          ctx.drawImage(treeArt, -tw / 2, -th, tw, th);
          ctx.restore();
          continue;
        }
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
      const peakArt = artSprite('peak', null);
      if (peakArt) {
        const hh = (peak ? 46 : 38) * z * s;
        const ww = hh * (peakArt.width / peakArt.height);
        ctx.fillStyle = alpha('#0a1a22', 0.24);
        ctx.beginPath();
        ctx.ellipse(c.x, c.y + 3 * z, ww * 0.46, 8 * z, 0, 0, 6.29);
        ctx.fill();
        ctx.save();
        ctx.filter = 'brightness(0.9) saturate(0.92)';
        ctx.translate(c.x, c.y + 4 * z);
        if (hashTile(t.x + 3, t.y + 5) > 0.5) ctx.scale(-1, 1);
        ctx.drawImage(peakArt, -ww / 2, -hh, ww, hh);
        ctx.restore();
        return;
      }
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

      /* painted building sprite: keeps the hand-drawn look at any zoom */
      const art = buildingSprite(t.city ? 'city' : 'village', f);
      if (art) {
        const hgt = (t.city ? 1.9 : 1.4) * TL.TH * z;
        const wid = hgt * (art.width / art.height);
        ctx.save();
        ctx.globalAlpha = 0.3;
        ctx.fillStyle = '#04141b';
        ctx.beginPath();
        ctx.ellipse(c.x, c.y + 3 * z, wid * 0.42, wid * 0.16, 0, 0, 6.29);
        ctx.fill();
        ctx.restore();
        ctx.drawImage(art, c.x - wid / 2, c.y - hgt + 5 * z, wid, hgt);
        if (t.city) {
          ctx.strokeStyle = alpha(cap, 0.8);
          ctx.lineWidth = 2 * z;
          poly(topFacePts(c.x, c.y, z));
          ctx.stroke();
        }
        drawVillageLabel(t, c, z, f, cap);
        return;
      }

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

    function drawVillageLabel(t, c, z, f, cap) {
      if (!t.name || z <= 0.55 || R.hideLabels) return;
      const fs = Math.max(11, Math.round(11 * Math.min(z, 1.2)));
      ctx.font = `700 ${fs}px "Segoe UI", system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'alphabetic';
      ctx.lineWidth = Math.max(2.5, 3 * z);
      ctx.strokeStyle = 'rgba(4,18,26,0.78)';
      const y = c.y - (t.city ? 46 : 34) * z;
      ctx.strokeText(t.name, c.x, y);
      ctx.fillStyle = f ? cap : 'rgba(244,236,216,0.95)';
      ctx.fillText(t.name, c.x, y);
    }

    /* painted sprites, recoloured once per (art, faction) pair */
    const artCache = {};
    function artSprite(key, tint) {
      const cacheKey = tint ? key + '|' + tint : key;
      if (artCache[cacheKey]) return artCache[cacheKey];
      const im = texImgs[key];
      if (!im || !im.complete || !im.naturalWidth) return null;
      const w = im.naturalWidth, h = im.naturalHeight;
      const cv = document.createElement('canvas');
      cv.width = w; cv.height = h;
      const c2 = cv.getContext('2d');
      c2.drawImage(im, 0, 0);
      if (tint) {
        /* a colour layer masked by the sprite's own alpha: no coloured boxes,
           no washed-out plastic, just a tribe hue over the painted shading */
        const tintCv = document.createElement('canvas');
        tintCv.width = w; tintCv.height = h;
        const tc = tintCv.getContext('2d');
        tc.fillStyle = tint;
        tc.fillRect(0, 0, w, h);
        tc.globalCompositeOperation = 'destination-in';
        tc.drawImage(im, 0, 0);
        c2.globalCompositeOperation = 'color';
        c2.globalAlpha = 0.16;
        c2.drawImage(tintCv, 0, 0);
        c2.globalCompositeOperation = 'overlay';
        c2.globalAlpha = 0.06;
        c2.drawImage(tintCv, 0, 0);
        c2.globalAlpha = 1;
        c2.globalCompositeOperation = 'source-over';
      }
      artCache[cacheKey] = cv;
      return cv;
    }

    function buildingSprite(key, f) {
      loadTextures();
      return artSprite(key, f ? f.color : null);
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
      /* units live in the cached board layer, so their idle bob is frozen at a
         single phase instead of costing a full re-render every frame */
      const bob = 0;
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
      const art = artSprite(u.type, f ? f.color : null);
      R.dbgArt = art ? 'art' : 'vector';
      if (art) {
        /* painted unit: shaded by the AI art, tribe colour carried by the plinth ring */
        const big = u.type === 'rider' || u.type === 'catapult';
        const hgt = (big ? 52 : 46) * z * (u.attackLunge ? 1.06 : 1);
        const wid = hgt * (art.width / art.height);
        const lunge = u.attackLunge ? 3 * z : 0;
        /* tribe ring at the feet */
        if (f) {
          ctx.strokeStyle = alpha(f.color, 0.85);
          ctx.lineWidth = 2.2 * z;
          ctx.beginPath();
          ctx.ellipse(cx, p.y + 3 * z, 13 * z, 5.4 * z, 0, 0, 6.29);
          ctx.stroke();
          ctx.strokeStyle = alpha('#04141b', 0.45);
          ctx.lineWidth = 1 * z;
          ctx.beginPath();
          ctx.ellipse(cx, p.y + 3 * z, 14.4 * z, 6.4 * z, 0, 0, 6.29);
          ctx.stroke();
        }
        if (u.owner === 0) {
          ctx.save();
          ctx.filter = 'brightness(1.22) saturate(1.12)';
          ctx.translate(cx + lunge, cy - hgt + 4 * z);
          ctx.drawImage(art, -wid / 2, 0, wid, hgt);
          ctx.restore();
        } else {
          ctx.save();
          ctx.filter = 'brightness(1.22) saturate(1.12)';
          ctx.translate(cx - lunge, cy - hgt + 4 * z);
          ctx.scale(-1, 1);
          ctx.drawImage(art, -wid / 2, 0, wid, hgt);
          ctx.restore();
        }
      } else {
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

      /* flood warning: sand under your feet next turn */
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
        /* extra alarm on tiles that will actually take a unit down with them */
        for (const u of state.units) {
          const t = TL.tileAt(state, u.x, u.y);
          if (!t || t.t !== 'flat') continue;
          if (!TL.visibleTo(state, state.player, u.x, u.y)) continue;
          const c = R.toScreen(u.x, u.y, R.tileLift(t));
          ctx.save();
          ctx.globalAlpha = 0.22 + pulse * 0.4;
          ctx.fillStyle = '#ff6a4d';
          poly(tileDiamond(c.x, c.y, z));
          ctx.fill();
          ctx.globalAlpha = 0.7 + pulse * 0.3;
          ctx.strokeStyle = '#ff8a68';
          ctx.lineWidth = 2.6 * z;
          poly(tileDiamond(c.x, c.y + 1 * z, z * 0.94));
          ctx.stroke();
          /* drowning marker */
          const mx = c.x, my = c.y - 30 * z - Math.sin(R.time * 6) * 2 * z;
          ctx.globalAlpha = 0.9;
          ctx.fillStyle = '#ffd9c9';
          ctx.beginPath();
          ctx.moveTo(mx, my - 7 * z);
          ctx.lineTo(mx + 6 * z, my + 5 * z);
          ctx.lineTo(mx - 6 * z, my + 5 * z);
          ctx.closePath();
          ctx.fill();
          ctx.fillStyle = '#7a2314';
          ctx.fillRect(mx - 0.8 * z, my - 3 * z, 1.6 * z, 4.4 * z);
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

    /* the sea physically sliding up / down the screen when the tide turns */
    function drawTideFx() {
      const fx = R.tideFx;
      if (!fx || fx.t <= 0) return;
      const dur = 1.7;
      const p = TL.clamp(1 - fx.t / dur, 0, 1);          // 0 → 1 over the beat
      const k = Math.min(1, p * 1.9);
      const e = 1 - Math.pow(1 - k, 3);                   // ease-out sweep
      const a = p > 0.72 ? TL.clamp((1 - p) / 0.28, 0, 1) : 1;
      const lvl = fx.dir > 0 ? e : 1 - e;                 // 0 = dry, 1 = full surge
      const water = R.h * 0.55 * lvl;
      const y = R.h - water;
      ctx.save();
      /* whole-screen grade so the beat is felt even when looking at the HUD */
      ctx.fillStyle = fx.dir > 0
        ? `rgba(28,110,150,${0.20 * a})`
        : `rgba(120,190,180,${0.13 * a})`;
      ctx.fillRect(0, 0, R.w, R.h);
      /* the sheet of water standing over the map */
      if (water > 1) {
        const g = ctx.createLinearGradient(0, y - 40, 0, R.h);
        g.addColorStop(0, `rgba(120,215,235,${0.05 * a})`);
        g.addColorStop(0.35, `rgba(52,150,190,${0.34 * a})`);
        g.addColorStop(1, `rgba(18,72,102,${0.55 * a})`);
        ctx.fillStyle = g;
        ctx.fillRect(0, y - 40, R.w, water + 40);
        /* foam line riding the surge */
        ctx.strokeStyle = `rgba(236,254,255,${0.55 * a})`;
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        for (let x = 0; x <= R.w; x += 14) {
          const yy = y + Math.sin(x * 0.021 + R.time * 5) * 5 + Math.sin(x * 0.006 - R.time * 2) * 4;
          if (x === 0) ctx.moveTo(x, yy); else ctx.lineTo(x, yy);
        }
        ctx.stroke();
        ctx.strokeStyle = `rgba(255,255,255,${0.22 * a})`;
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        for (let x = 0; x <= R.w; x += 14) {
          const yy = y + 9 + Math.sin(x * 0.017 - R.time * 3) * 6;
          if (x === 0) ctx.moveTo(x, yy); else ctx.lineTo(x, yy);
        }
        ctx.stroke();
      }
      ctx.restore();
    }

    R.flashTide = function (dir) {
      R.tideFx = { t: 1.5, dir: dir || 1 };
    };

    /* ---------- minimap ---------- */
    const MINI_COL = {
      deep: '#123f57', shallow: '#287a99', flat: '#d9c493',
      plain: '#5e9a56', forest: '#3e7a4c', mountain: '#8d8a82'
    };
    R.miniRect = null;

    function drawMinimap(state) {
      const W = state.W, H = state.H;
      const box = Math.round(TL.clamp(Math.min(R.w, R.h) * 0.21, 92, 132));
      const pad = 10;
      const x0 = R.w - box - pad, y0 = R.h - box - pad;
      const cell = box / Math.max(W, H);
      const mw = cell * W, mh = cell * H;
      R.miniRect = { x: x0, y: y0, w: box, h: box, cell, ox: x0 + (box - mw) / 2, oy: y0 + (box - mh) / 2 };

      ctx.save();
      ctx.beginPath();
      const rr = 10;
      ctx.moveTo(x0 + rr, y0);
      ctx.arcTo(x0 + box, y0, x0 + box, y0 + box, rr);
      ctx.arcTo(x0 + box, y0 + box, x0, y0 + box, rr);
      ctx.arcTo(x0, y0 + box, x0, y0, rr);
      ctx.arcTo(x0, y0, x0 + box, y0, rr);
      ctx.closePath();
      ctx.fillStyle = 'rgba(4,20,28,0.82)';
      ctx.fill();
      ctx.save();
      ctx.clip();
      for (const t of state.tiles) {
        const seen = TL.exploredBy(state, state.player, t.x, t.y);
        ctx.fillStyle = seen ? (MINI_COL[t.t] || '#4a6a5c') : '#16303d';
        ctx.fillRect(R.miniRect.ox + t.x * cell, R.miniRect.oy + t.y * cell, cell + 0.6, cell + 0.6);
      }
      /* cities and units */
      for (const t of state.tiles) {
        if (!t.city) continue;
        if (!TL.exploredBy(state, state.player, t.x, t.y)) continue;
        const F = state.factions[t.owner];
        ctx.fillStyle = F ? F.color : '#fff';
        const s = Math.max(2.5, cell * 0.92);
        ctx.fillRect(R.miniRect.ox + t.x * cell - s / 2 + cell / 2, R.miniRect.oy + t.y * cell - s / 2 + cell / 2, s, s);
      }
      for (const u of state.units) {
        if (!TL.exploredBy(state, state.player, u.x, u.y)) continue;
        const F = state.factions[u.owner];
        ctx.fillStyle = F ? F.color : '#fff';
        const s = Math.max(1.6, cell * 0.55);
        ctx.beginPath();
        ctx.arc(R.miniRect.ox + u.x * cell + cell / 2, R.miniRect.oy + u.y * cell + cell / 2, s / 2, 0, 6.29);
        ctx.fill();
      }
      /* what the camera is looking at */
      const z = R.cam.z;
      const inv = (sx, sy) => {
        const u = (sx - R.cam.x) / z, v = (sy - R.cam.y) / z;
        const fx = u / TL.TW + v / TL.TH;
        const fy = v / TL.TH - u / TL.TW;
        return [R.miniRect.ox + fx * cell, R.miniRect.oy + fy * cell];
      };
      const quad = [inv(0, 0), inv(R.w, 0), inv(R.w, R.h), inv(0, R.h)];
      ctx.strokeStyle = 'rgba(150,240,255,0.75)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      quad.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])));
      ctx.closePath();
      ctx.stroke();
      ctx.restore();
      ctx.strokeStyle = 'rgba(120,220,235,0.30)';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.restore();
    }

    /* ---------- scene cache: terrain + units only get redrawn when something moved ---------- */
    let sceneCv = null, sceneC2 = null, sceneKey = '', sceneAt = -1e9;
    function boardKey(state) {
      let uh = 0;
      for (let i = 0; i < state.units.length; i++) {
        const u = state.units[i];
        uh = (uh * 31 + u.x * 7 + u.y * 13 + u.owner * 3 + (u.hp | 0) + (u.moved ? 5 : 0)) | 0;
      }
      return [
        R.cam.z.toFixed(3), Math.round(R.cam.x), Math.round(R.cam.y),
        state.turn, state.tide, state.tideLeft, state.units.length, uh
      ].join('|');
    }
    function drawBoard(state) {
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
    }
    R.render = function (state) {
      if (!state) return;
      R.state = state;
      const P = R.prof;
      let t0 = P ? performance.now() : 0;
      ctx.setTransform(R.dpr, 0, 0, R.dpr, 0, 0);
      drawBackground();
      if (P) { const t = performance.now(); P.bg += t - t0; t0 = t; }

      /* keep the board in an offscreen buffer; refresh it when the camera, the
         units or the tide change, plus a slow tick so the water still breathes */
      const key = boardKey(state);
      const now = R.time;
      const stale = now - sceneAt > 0.15;
      if (!sceneCv) {
        sceneCv = document.createElement('canvas');
        sceneC2 = sceneCv.getContext('2d');
      }
      const pw = Math.round(R.w * R.dpr), ph = Math.round(R.h * R.dpr);
      if (sceneCv.width !== pw || sceneCv.height !== ph) {
        sceneCv.width = pw; sceneCv.height = ph;
        sceneAt = -1e9;
      }
      if (key !== sceneKey || stale) {
        const outer = ctx;
        ctx = sceneC2;
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, pw, ph);
        ctx.setTransform(R.dpr, 0, 0, R.dpr, 0, 0);
        drawBoard(state);
        ctx = outer;
        sceneKey = key;
        sceneAt = now;
      }
      if (P) { const t = performance.now(); P.tiles += t - t0; t0 = t; }

      ctx.save();
      if (R.shakeT > 0) {
        const k = (R.shakeT / 0.35) * R.shakeMag;
        ctx.translate((Math.random() - 0.5) * k, (Math.random() - 0.5) * k);
      }
      ctx.drawImage(sceneCv, 0, 0, R.w, R.h);
      drawFogLayer(state);
      if (P) { const t = performance.now(); P.fog += t - t0; t0 = t; }
      drawOverlays(state);
      if (P) { const t = performance.now(); P.ov += t - t0; t0 = t; }
      drawTideFx();
      drawFloatsAndParticles();
      if (P) { const t = performance.now(); P.fx += t - t0; t0 = t; }
      drawMinimap(state);
      if (P) { const t = performance.now(); P.mini += t - t0; P.n++; }
      ctx.restore();
    };

    R.resize();
    return R;
  };
})();
