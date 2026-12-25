/* TIDELANDS · core utilities: math, noise, camera, audio, storage */
(function () {
  const TL = (window.TL = window.TL || {});

  TL.clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  TL.lerp = (a, b, t) => a + (b - a) * t;
  TL.easeOut = (t) => 1 - Math.pow(1 - t, 3);
  TL.easeInOut = (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);
  TL.manhattan = (ax, ay, bx, by) => Math.abs(ax - bx) + Math.abs(ay - by);
  TL.uid = (() => {
    let i = 1;
    return () => i++;
  })();

  TL.mulberry32 = function (seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  };

  function hash2(x, y, s) {
    let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(s | 0, 362437);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }
  const smooth = (t) => t * t * (3 - 2 * t);

  TL.makeNoise = function (seed) {
    function value(x, y) {
      const xi = Math.floor(x), yi = Math.floor(y);
      const xf = smooth(x - xi), yf = smooth(y - yi);
      const a = hash2(xi, yi, seed), b = hash2(xi + 1, yi, seed);
      const c = hash2(xi, yi + 1, seed), d = hash2(xi + 1, yi + 1, seed);
      return TL.lerp(TL.lerp(a, b, xf), TL.lerp(c, d, xf), yf);
    }
    function fbm(x, y, oct) {
      let amp = 0.5, freq = 1, sum = 0, norm = 0;
      for (let i = 0; i < oct; i++) {
        sum += value(x * freq + i * 17.3, y * freq - i * 9.1) * amp;
        norm += amp;
        amp *= 0.5;
        freq *= 2.03;
      }
      return sum / norm;
    }
    return { value, fbm };
  };

  /* ---------- camera ---------- */
  TL.Camera = function () {
    return {
      x: 0, y: 0, z: 1,
      minZ: 0.34, maxZ: 2.0,
      center(viewW, viewH, W, H) {
        this.x = viewW / 2;
        this.y = viewH / 2 - (((W + H - 2) * TL.TH) / 4) * this.z + 30;
      },
      pan(dx, dy) {
        this.x += dx;
        this.y += dy;
      },
      zoomAt(sx, sy, factor) {
        const z0 = this.z;
        const z1 = TL.clamp(z0 * factor, this.minZ, this.maxZ);
        if (Math.abs(z1 - z0) < 1e-4) return;
        this.x = sx - (sx - this.x) * (z1 / z0);
        this.y = sy - (sy - this.y) * (z1 / z0);
        this.z = z1;
      }
    };
  };

  /* ---------- audio: everything synthesised, no files ---------- */
  TL.Audio = {
    ctx: null,
    master: null,
    muted: false,
    init() {
      if (this.ctx) return;
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.2;
      this.master.connect(this.ctx.destination);
      const len = Math.floor(this.ctx.sampleRate * 1.4);
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      this.noiseBuf = buf;
    },
    resume() {
      if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume();
    },
    tone(freq, dur, opts) {
      opts = opts || {};
      if (!this.ctx || this.muted) return;
      const t0 = this.ctx.currentTime;
      const o = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      o.type = opts.type || 'sine';
      o.frequency.setValueAtTime(freq, t0);
      if (opts.to) o.frequency.exponentialRampToValueAtTime(Math.max(30, opts.to), t0 + dur);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(opts.vol || 0.28, t0 + 0.014);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      o.connect(g).connect(this.master);
      o.start(t0);
      o.stop(t0 + dur + 0.03);
    },
    noise(dur, opts) {
      opts = opts || {};
      if (!this.ctx || this.muted || !this.noiseBuf) return;
      const t0 = this.ctx.currentTime;
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuf;
      const f = this.ctx.createBiquadFilter();
      f.type = 'bandpass';
      f.frequency.value = opts.freq || 900;
      f.Q.value = opts.q || 0.8;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(opts.vol || 0.24, t0 + 0.03);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      src.connect(f).connect(g).connect(this.master);
      src.start(t0);
      src.stop(t0 + dur);
    },
    click() { this.tone(520, 0.05, { type: 'triangle', vol: 0.1 }); },
    select() { this.tone(660, 0.06, { type: 'triangle', vol: 0.14 }); this.tone(990, 0.08, { type: 'sine', vol: 0.06 }); },
    move() { this.tone(290, 0.08, { type: 'sine', to: 420, vol: 0.1 }); },
    attack() { this.noise(0.16, { freq: 1700, vol: 0.2 }); this.tone(190, 0.16, { type: 'square', to: 90, vol: 0.14 }); },
    hurt() { this.tone(150, 0.2, { type: 'sawtooth', to: 62, vol: 0.14 }); },
    capture() {
      [523, 659, 784].forEach((f, i) => setTimeout(() => this.tone(f, 0.16, { type: 'triangle', vol: 0.13 }), i * 70));
    },
    train() {
      [392, 523].forEach((f, i) => setTimeout(() => this.tone(f, 0.11, { type: 'square', vol: 0.08 }), i * 80));
    },
    tech() {
      [587, 784, 880].forEach((f, i) => setTimeout(() => this.tone(f, 0.14, { type: 'sine', vol: 0.12 }), i * 70));
    },
    tide() {
      this.noise(1.1, { freq: 380, q: 0.5, vol: 0.3 });
      this.tone(84, 2.4, { type: 'sine', to: 44, vol: 0.16 });
    },
    win() {
      [523, 659, 784, 1047].forEach((f, i) => setTimeout(() => this.tone(f, 0.24, { type: 'triangle', vol: 0.14 }), i * 110));
    },
    lose() {
      [392, 330, 262].forEach((f, i) => setTimeout(() => this.tone(f, 0.32, { type: 'sine', vol: 0.15 }), i * 150));
    }
  };

  /* ---------- save slots ---------- */
  TL.store = {
    key: 'tidelands.save.v1',
    has() {
      try { return !!localStorage.getItem(this.key); } catch (e) { return false; }
    },
    save(state) {
      try {
        const copy = Object.assign({}, state);
        copy.vis = null;
        copy.exploredSave = state.explored.map((a) => Array.from(a));
        copy.selected = null;
        localStorage.setItem(this.key, JSON.stringify(copy));
        return true;
      } catch (e) {
        return false;
      }
    },
    load() {
      try {
        const raw = localStorage.getItem(this.key);
        if (!raw) return null;
        const state = JSON.parse(raw);
        state.explored = (state.exploredSave || []).map((a) => new Uint8Array(a));
        state.exploredSave = null;
        state.vis = state.factions.map(() => new Uint8Array(state.W * state.H));
        state.selected = null;
        state.floats = [];
        state.anim = [];
        return state;
      } catch (e) {
        return null;
      }
    },
    clear() {
      try { localStorage.removeItem(this.key); } catch (e) {}
    }
  };

  TL.fx = { burst() {}, text() {}, shake() {}, ring() {}, move() {}, update() {} };
})();
