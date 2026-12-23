// The hero scene: a live frame-time graph written at a head and scrolling left, like an in-game overlay, over a
// perspective floor. It opens with SCSKiller on: a calm line. 3 s after the first picture, or as soon as the page has
// loaded if that takes longer, it loops 13 s: "off" for 6.7 s (stutter spikes, sparks, rings), then a wave from the head flattens every spike
// it passes, then calm again. The same frames drive the overlay card ([data-overlay]).
//
// What keeps it cheap: the sky and the first picture are stills (site.css), so the page is complete without this file.
// The three traces with their glow are drawn once ("tapes", bake() below) and then only copied. All drawing runs in a
// worker, the page's own thread only gets the card's numbers, ten times a second. If a device can't keep up, the scene goes to fewer pixels and 30 frames a second, then
// to the still picture. With prefers-reduced-motion it stays the still picture.
(() => {
  const IN_WORKER = typeof document === 'undefined';
  const LOOP = 13, OFF = 6.7, RAMP = 0.6, WAVE = 1.5, FIRST = 3, SLOW = 16, HITCH = 0.2;   // s, s, s, s, s, ms, 20 ms as a share of 100 ms
  // frame width css px, frames/s, seed, height, alpha, glow css px, reach in frames, parallax. 13 s are whole frames.
  const TRACES = [[14, 8, 13, 0.5, 0.16, 22, 1, 30], [9, 13, 7, 0.72, 0.32, 14, 2, 14], [6, 20, 1, 1, 1, 7, 3, 0]];
  const MAIN = 2, FW = 6, FPS = 20, SPEED = FW * FPS;
  const CYAN = [0.30, 0.76, 1.0], WARM = [1.0, 0.42, 0.25];

  // ---- the frame model ----
  const ss = (a, b, x) => { const k = Math.min(1, Math.max(0, (x - a) / (b - a))); return k * k * (3 - 2 * k); };
  const mod = (a, n) => ((a % n) + n) % n;
  const hash = (x) => {
    x >>>= 0;
    x ^= x >>> 16; x = Math.imul(x, 0x7feb352d) >>> 0;
    x ^= x >>> 15; x = Math.imul(x, 0x846ca68b) >>> 0;
    x ^= x >>> 16;
    return (x >>> 0) / 4294967295;
  };
  const base = (i, [, fps, seed]) => 0.075 + 0.03 * hash(mod(i, LOOP * fps) * 3 + seed);
  // k: frames since "off" began
  const spike = (k, [, fps, seed]) => {
    if (k < 0 || k >= OFF * fps) return 0;
    const n = (4342 + k) * 3 + seed, r = hash(n + 1), h = hash(n + 2);
    return (r > 0.93 ? 0.18 + 0.8 * h * h : r > 0.84 ? 0.06 + 0.1 * h : 0) * ss(0, RAMP, k / fps);
  };
  const heat = (v) => {
    const a = ss(0.14, 0.3, v), b = ss(0.4, 0.75, v), mix = (x, y, k) => x + (y - x) * k;
    return [mix(mix(0.30, 1, a), 1, b), mix(mix(0.76, 0.71, a), 0.33, b), mix(mix(1, 0.33, a), 0.28, b)];
  };
  const tone = (x) => Math.min(1, Math.max(0, (x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14)));
  const css = (c, a = 1) => `rgba(${c.map((x) => Math.round(Math.min(1, x) * 255)).join()},${a})`;

  // ---- a tape: one trace over n frames from frame i0, with glow, bloom and its reflection in the floor ----
  // px scale s, floor height y0, graph height A, tape height top (css px, up from the bottom), off0: the frame "off" began
  function bake({ tr, s, y0, A, top, i0, n, off0 }) {
    const [fw, , , amp, alpha, glow, reach] = TRACES[tr], T = TRACES[tr], R = reach * fw, pad = Math.ceil(130 / fw);
    const W = Math.round((n + 2 * pad) * fw * s), H = Math.round(top * s), col = new Float32Array(W * H * 3);
    const val = (i) => base(i, T) + spike(i - off0, T), yOf = (v) => y0 + v * A * amp;
    const best = new Float32Array(W * H).fill(1e9), hot = new Float32Array(W * H);
    for (let k = -pad - 1; k <= n + pad; k++) {   // each segment only touches the pixels its glow reaches
      const va = val(i0 + k), vb = val(i0 + k + 1), xa = (k + pad) * fw, ya = yOf(va), yb = yOf(vb), v = Math.max(va, vb);
      const dy = yb - ya, len = fw * fw + dy * dy;
      const x0 = Math.max(0, Math.floor((xa - R) * s)), x1 = Math.min(W, Math.ceil((xa + fw + R) * s));
      const r0 = Math.max(0, Math.floor((top - Math.max(ya, yb) - R) * s)), r1 = Math.min(H, Math.ceil((top - Math.min(ya, yb) + R) * s));
      for (let r = r0; r < r1; r++) {
        const py = top - (r + 0.5) / s - ya;
        for (let x = x0; x < x1; x++) {
          const px = (x + 0.5) / s - xa, h = Math.min(1, Math.max(0, (px * fw + py * dy) / len));
          const ex = px - fw * h, ey = py - dy * h, d = ex * ex + ey * ey, o = r * W + x;
          if (d < best[o]) { best[o] = d; hot[o] = v; }
        }
      }
    }
    const cut = Math.exp(-R / glow);
    for (let x = 0; x < W; x++) {
      const u = (x + 0.5) / s / fw - pad, k = Math.floor(u), m = u - k;
      const vl = val(i0 + k) * (1 - m) + val(i0 + k + 1) * m, yl = yOf(vl), hl = heat(vl), fk = 0.6 + 0.8 * ss(0.15, 0.6, vl);
      for (let r = 0; r < H; r++) {
        const o = r * W + x, y = top - (r + 0.5) / s, d = Math.sqrt(best[o]);
        const c = d < R ? (1.5 * (1 - ss(0.6, 1.7, d)) + 0.6 * Math.max(0, Math.exp(-d / glow) - cut)) * (1 + 0.9 * ss(0.2, 0.8, hot[o])) * alpha : 0;
        if (c) { const q = heat(hot[o]); col[o * 3] = q[0] * c; col[o * 3 + 1] = q[1] * c; col[o * 3 + 2] = q[2] * c; }
        if (tr === MAIN && y > y0 && y < yl) {
          const q = (y - y0) / (yl - y0), f = (0.04 + 0.2 * q * q * q) * fk;
          for (let j = 0; j < 3; j++) col[o * 3 + j] += hl[j] * f;
        }
      }
    }
    // bloom: bright parts, halved again and again, then added back up
    const lv = [{ w: W, h: H, d: col }];
    for (let k = 1; k <= 6 && lv[k - 1].w > 3 && lv[k - 1].h > 3; k++) {
      const p = lv[k - 1], w = p.w >> 1, h = p.h >> 1, d = new Float32Array(w * h * 3);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let j = 0; j < 3; j++) {
        const a = (2 * y * p.w + 2 * x) * 3 + j, v = (p.d[a] + p.d[a + 3] + p.d[a + p.w * 3] + p.d[a + p.w * 3 + 3]) / 4;
        d[(y * w + x) * 3 + j] = k === 1 ? Math.max(0, v - 0.75) : v;
      }
      lv.push({ w, h, d });
    }
    const at = (l, x, y, j) => {   // bilinear, edges held
      x = Math.min(l.w - 1, Math.max(0, x)); y = Math.min(l.h - 1, Math.max(0, y));
      const x0 = x | 0, y0 = y | 0, x1 = Math.min(l.w - 1, x0 + 1), y1 = Math.min(l.h - 1, y0 + 1), fx = x - x0, fy = y - y0;
      return (l.d[(y0 * l.w + x0) * 3 + j] * (1 - fx) + l.d[(y0 * l.w + x1) * 3 + j] * fx) * (1 - fy)
        + (l.d[(y1 * l.w + x0) * 3 + j] * (1 - fx) + l.d[(y1 * l.w + x1) * 3 + j] * fx) * fy;
    };
    for (let k = lv.length - 2; k >= 1; k--) {
      const d = lv[k], u = lv[k + 1];
      for (let y = 0; y < d.h; y++) for (let x = 0; x < d.w; x++) {
        const X = x / 2 - 0.25, Y = y / 2 - 0.25, o = (y * d.w + x) * 3;
        for (let j = 0; j < 3; j++) d.d[o + j] += (2 * at(u, X, Y, j) + at(u, X - 1, Y, j) + at(u, X + 1, Y, j) + at(u, X, Y - 1, j) + at(u, X, Y + 1, j)) / 6;
      }
    }
    // tone, over the dark sky, without the padding. A calm tape fades out at its top edge.
    const cw = Math.round(n * fw * s), cx = Math.round(pad * fw * s), out = new Uint8ClampedArray(cw * H * 4), SKY = [0.022, 0.034, 0.052], s0 = SKY.map(tone);
    for (let r = 0; r < H; r++) {
      const y = top - (r + 0.5) / s, floor = y < y0, f = floor ? y / y0 : 0, rm = Math.round((top - (2 * y0 - y)) * s - 0.5);
      const edge = ss(0, 40, top - y);
      for (let x = 0; x < cw; x++) {
        const o = (r * cw + x) * 4, a = (r * W + x + cx) * 3, b = (Math.max(0, rm) * W + x + cx) * 3, X = (x + cx) / 2 - 0.25;
        let m = 0;
        for (let j = 0; j < 3; j++) {
          let c = col[a + j] + 0.5 * at(lv[1], X, r / 2 - 0.25, j);
          if (floor) c += col[b + j] * 0.16 * f * f * f + 0.3 * at(lv[1], X, rm / 2 - 0.25, j) * f * f;
          const v = Math.max(0, tone((c + SKY[j]) * 1.05) - s0[j]) * edge;
          out[o + j] = v * 255; if (v > m) m = v;
        }
        if (m > 0) { for (let j = 0; j < 3; j++) out[o + j] /= m; out[o + 3] = m * 255; }
      }
    }
    return new ImageData(out, cw, H);
  }

  // ---- the glows at the head, its flashes and the wave, as pictures ----
  function glows(s) {
    const cy = (k) => CYAN.map((c) => c * k), e = Math.exp, r = Math.hypot, k = Math.min(1, s);
    const make = (w, h, f) => {   // f(x, y) in css px from the middle: linear light, tone mapped here
      const W = Math.ceil(w * k), H = Math.ceil(h * k), d = new Uint8ClampedArray(W * H * 4);
      for (let y = 0, o = 0; y < H; y++) for (let x = 0; x < W; x++, o += 4) {
        const v = f((x + 0.5) / k - w / 2, (y + 0.5) / k - h / 2).map((q) => Math.max(0, tone(q + 0.03) - tone(0.03))), m = Math.max(...v);
        if (m > 0) { for (let j = 0; j < 3; j++) d[o + j] = (v[j] / m) * 255; d[o + 3] = m * 255; }
      }
      return { image: new ImageData(d, W, H), w, h };
    };
    return {
      head: make(200, 200, (x, y) => { const d = r(x, y), q = 2.4 * e(-d / 2.5) + 0.4 * e(-d / 18) + 0.13 * e(-d / 34) * ss(100, 60, d); return [0.61 * q, 0.87 * q, q]; }),
      streak: make(1000, 8, (x, y) => { const q = e(-Math.abs(y) / 1.1) * e(-Math.abs(x) / 180) * ss(500, 380, Math.abs(x)); return [0.61 * q, 0.87 * q, q]; }),
      warm: make(500, 500, (x, y) => WARM.map((c) => c * 0.5 * e(-r(x, y) / 110) * ss(250, 120, r(x, y)))),
      cool: make(700, 700, (x, y) => cy(0.5 * e(-r(x, y) / 200) * ss(350, 150, r(x, y)))),
      wave: make(640, 100, (x, y) => { const d = Math.abs(x + 120), q = 3 * e(-d / 1.6) + 0.7 * e(-d / 26) + (0.22 * e(-d / 170) + (x > -120 ? 0.07 : 0)) * ss(320, 150, Math.abs(x)); return cy(q * (0.2 + 0.8 * ss(-50, 5, y))); }),
    };
  }

  // ---- the scene: draws into its canvas and the card's small graph. One canvas for floor and spikes: two would show a seam ----
  function Scene(canvas, graph, say, makeCanvas) {
    const cg = canvas.getContext('2d'), gg = graph && graph.getContext('2d');
    const raf = self.requestAnimationFrame ? (f) => self.requestAnimationFrame(f) : (f) => setTimeout(() => f(performance.now()), 16);
    const T0 = 7;
    let W = 1, H = 1, s = 1, y0 = 1, A = 1, lowH = 1, headX = 1, gen = 0, G = null;   // set by size()
    let t = T0, S0 = Infinity, next = 0, lighter = false, begun = false, due = 0, shift = 0, freeze = false, level = 0, lastOn = null, lastI = -1, count = 0, win = [], hudT = 0;
    let flash = 0, pulse = 0, glitch = 0, warmth = 0, headV = 0.09, running = false, last = 0, saidReady = false, loaded = false, sprites = null;
    let tapes = [], spikes = [];   // per trace: calm loop, spiky span
    const mouse = { x: 0, y: 0, tx: 0, ty: 0, seen: false }, rings = [], parts = [], perf = { n: 0, iv: 0, cost: 0 };

    const span = () => !begun || t < S0 ? -1 : t - S0 - LOOP * Math.floor((t - S0) / LOOP);   // seconds since "off" began, -1 before the first
    const front = (tt) => headX - (headX + 80) * ss(0, WAVE, tt);
    const live = (i, tr, ph) => {   // a frame's value now: spikes the wave has passed are gone
      const [fw, fps] = TRACES[tr], T = TRACES[tr], b = base(i, T);
      if (ph < 0) return b;
      const k = i - Math.round((t - ph) * fps), sp = spike(k, T);
      if (!sp || ph < OFF) return b + sp;
      const x = headX - (t * fps - i) * fw;
      return ph > OFF + WAVE ? b : b + sp * (1 - ss(0, 40, x - front(ph - OFF)));
    };

    const put = (g, sp, x, y, a, w = sp.w, h = sp.h) => { if (a <= 0.004) return; g.globalAlpha = Math.min(1, a); g.drawImage(sp.image, x - w / 2, -y - h / 2, w, h); };

    function size(m) {
      W = m.w; H = m.h; G = m; s = m.s * (level ? 0.66 : 1); gen++;
      y0 = H * m.Y0; A = H * m.AMP; headX = Math.round(W * (W < 700 ? 0.86 : 0.8));
      lowH = Math.min(H, Math.ceil(y0 + 0.105 * A + 110));   // as far up as the calm line and its glow reach
      canvas.width = Math.round(W * s); canvas.height = Math.round(H * s);
      if (graph) { graph.width = m.gw; graph.height = m.gh; }
      tapes = []; spikes = []; if (S0 < Infinity) next = S0 + LOOP * (1 + Math.floor((t - S0) / LOOP)); S0 = Infinity;
      say({ bake: TRACES.map((_, tr) => ({ tr, s, y0, A, top: lowH, i0: 0, n: LOOP * TRACES[tr][1], off0: 1e9 })), glows: s, gen, kind: 'calm' });
      plan();
    }
    // The first "off" comes FIRST seconds after the first picture. Its spikes are drawn ahead. S0 is a whole second, so that
    // every loop meets the same frames of the calm tapes. After a new size, "off" comes when it would have come anyway.
    function plan() {
      if (S0 < Infinity || !G) return;
      S0 = begun ? Math.max(Math.ceil(t + 2.5), next) : Math.max(Math.ceil(t), T0 + FIRST);
      say({ bake: TRACES.map(([, fps, , amp], tr) => ({ tr, s, y0, A, top: Math.min(Math.ceil(H), Math.ceil(y0 + 1.08 * A * amp + 60)), i0: S0 * fps, n: Math.ceil(OFF * fps), off0: S0 * fps })), gen, kind: 'spikes' });
    }
    function tape(m) {
      if (m.gen !== gen) return;
      if (m.glows) { sprites = m.glows; return; }
      (m.kind === 'calm' ? tapes : spikes)[m.tr] = { c: m.image, h: m.h };
      if (freeze && ready(spikes)) { t = S0 + freeze.ph; warmth = freeze.ph < OFF ? 0.6 : 0; }
    }
    const ready = (a) => a.filter(Boolean).length === 3;

    const rnd = (a, b) => a + Math.random() * (b - a);
    function burst(x, y, n, cols, speed, up, life) {
      if (level) n >>= 1;
      for (let k = 0; k < n && parts.length < 480; k++) {
        const a = up ? rnd(0.15, Math.PI - 0.15) : rnd(0, Math.PI * 2), v = speed * rnd(0.25, 1);
        parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v + (up ? speed * 0.2 : 0), life: 0, max: life * rnd(0.5, 1.2),
          size: rnd(0.9, 2.2), c: cols[k % cols.length], g: rnd(500, 900), drag: rnd(1.2, 2.4) });
      }
    }
    const ring = (x, y, v) => { rings.push({ x, y, age: 0, v }); if (rings.length > 4) rings.shift(); };
    const KC = css(CYAN), KW = css([0.8, 0.95, 1]), KH = css([1, 0.85, 0.6]);

    function step(dt) {
      t += dt;
      if (!begun) {   // page not loaded or spikes not drawn at that moment: stay calm just until they are, then start at once
        if (t >= S0 && loaded && ready(spikes)) { begun = true; shift += t - S0; t = S0; }
      } else if (t >= S0 && t - dt < S0 && !ready(spikes)) S0 += LOOP;   // new size, not drawn yet: stay calm for another loop
      const ph = span(), on = ph < 0 || ph >= OFF, u = t * FPS, i0 = Math.floor(u), f = u - i0;
      headV = live(i0, MAIN, ph) * (1 - f) + live(i0 + 1, MAIN, ph) * f;
      if (on !== lastOn) {   // the card starts over with each phase
        const first = lastOn === null;
        lastOn = on; count = 0; win = []; hudT = 0;
        if (on && !first && dt) {
          pulse = 1; ring(headX, y0 + headV * A, -1.6);
          burst(headX, y0 + headV * A, 160, [KC, KW], 900, false, 1.3);
          say({ ev: 'fix' });
        }
      }
      if (i0 !== lastI) {
        for (let i = Math.max(lastI + 1, i0 - 130); i <= i0; i++) {
          const T = TRACES[MAIN], k = i - Math.round((t - ph) * FPS), v = base(i, T) + (ph < 0 ? 0 : spike(k, T));
          if (ph >= 0 && (on ? k < OFF * FPS : k < 0)) continue;
          win.push(v); if (win.length > 200) win.shift();
          if (v < HITCH) continue;
          count++;
          if (!dt || lastI < 0) continue;
          flash = Math.min(1, Math.max(flash, 0.35 + v));
          const y = y0 + v * A;
          ring(headX, y, 0.5 + v);
          burst(headX, y, Math.round(10 + v * 55), [css(heat(v)), KH], 380 + v * 520, true, 1.1);
          if (v > 0.35) glitch = Math.max(glitch, v);
          say({ ev: 'hitch', v });
        }
        lastI = i0;
      }
      const tt = ph - OFF;
      if (dt && tt > 0 && tt - dt < WAVE) {   // the wave breaks each spike it passes into sparks
        const x1 = front(Math.max(0, tt - dt)), x0 = front(Math.min(WAVE, tt)), k0 = Math.round((t - ph) * FPS);
        for (let i = Math.ceil(u - (headX - x0) / FW); i <= u - (headX - x1) / FW; i++) {
          const v = spike(i - k0, TRACES[MAIN]);
          if (v >= 0.1) burst(headX - (u - i) * FW, y0 + v * A * 0.6, Math.round(6 + v * 40), [KC, css(heat(v))], 260 + v * 700, false, 0.9);
        }
        burst(x0, y0 + rnd(0, A * 0.9), 3, [KC, KW], 160, true, 0.8);
      }
      flash *= Math.exp(-dt * 3.5); pulse *= Math.exp(-dt * 1.1); glitch *= Math.exp(-dt * 7);
      warmth += ((on ? 0 : 0.55 + 0.45 * Math.min(1, flash)) - warmth) * (1 - Math.exp(-dt * 2.5));
      const drift = mouse.seen ? 0 : 1, ease = 1 - Math.exp(-dt * 2.5);
      mouse.x += (mouse.tx + drift * 0.45 * Math.sin(t * 0.21) - mouse.x) * ease;
      mouse.y += (mouse.ty + drift * 0.3 * Math.sin(t * 0.13 + 1) - mouse.y) * ease;
      for (const r of rings) r.age += dt;
      while (rings.length && rings[0].age > 2.6) rings.shift();
      for (let k = parts.length - 1; k >= 0; k--) {
        const p = parts[k], d = Math.exp(-dt * p.drag);
        p.life += dt;
        if (p.life >= p.max) { parts[k] = parts[parts.length - 1]; parts.pop(); continue; }
        p.vx *= d; p.vy = p.vy * d - p.g * dt; p.x += p.vx * dt; p.y += p.vy * dt;
        if (p.y < 0 && p.vy < 0) { p.y = 0; p.vy *= -0.35; p.vx *= 0.7; }
      }
      hudT -= dt;
      if (hudT <= 0) { hudT = 0.1; card(on, ph); }
    }

    // FPS and frame time: the mean of the last half second. 1% low: the 3 slowest frames of the phase, 0.1% low: the slowest.
    function card(on, ph) {
      if (!win.length) return;
      const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length, worst = win.slice().sort((a, b) => b - a), ms = mean(win.slice(-10)) * 100;
      say({ card: { on, fps: 1000 / ms, ms, low: 10 / mean(worst.slice(0, 3)), low01: 10 / worst[0], hitch: count }, warmth });
      if (!gg) return;
      const w = graph.width, h = graph.height, N = 90, bw = w / N, d = Math.max(1, Math.round(w / 304));
      gg.clearRect(0, 0, w, h); gg.fillStyle = 'rgba(160,190,220,0.22)';
      for (let x = 0; x < w; x += 6 * d) gg.fillRect(x, h - (HITCH / 0.6) * h, 3 * d, d);
      for (let k = 0; k < N; k++) {
        const v = live(lastI - (N - 1 - k), MAIN, ph), bh = Math.max(2 * d, Math.min(1, v / 0.6) * h);
        gg.fillStyle = v < 0.14 ? KC : css(heat(v)); gg.fillRect(k * bw, h - bh, Math.max(1, bw - d), bh);
      }
    }

    // copy a stretch of tape: x0 is where the tape's first pixel sits, only [xa, xb) is drawn. The graph fades to the left.
    const fade = (x) => (0.25 + 0.75 * ss(0, 0.45 * W, x)) * (0.93 - 0.55 * (x / W - 0.5) ** 2);
    function copy(g, tp, x0, xa, xb, yo, dim, hx) {
      const P = Math.round(x0 * s), up = canvas.height - tp.c.height - Math.round(yo * s), dy = Math.max(0, up), r0 = Math.max(0, -up), rh = Math.min(tp.c.height - r0, canvas.height - dy);
      if (rh <= 0) return;
      for (let x = Math.max(xa, 0); x < xb;) {
        const q = x >= hx - 40 ? 4 : x < 0.45 * W ? 24 : 120, nx = Math.min(xb, x < hx - 40 ? Math.min(hx - 40, x + q - mod(x, q)) : x + q), a = Math.round(x * s), b = Math.round(nx * s);
        const sx = Math.max(0, a - P), w = Math.min(b - a, tp.c.width - sx);
        g.globalAlpha = dim * fade((x + nx) / 2) * ss(hx + 2, hx - 30, x);   // soft at the head
        if (w > 0) g.drawImage(tp.c, sx, r0, w, rh, a, dy, w, rh);
        x = nx;
      }
    }

    function paint(g) {
      const ph = span(), tt = ph - OFF, tint = CYAN.map((c, k) => c + (WARM[k] - c) * warmth);
      g.setTransform(1, 0, 0, 1, 0, 0); g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1;
      g.clearRect(0, 0, g.canvas.width, g.canvas.height);
      g.globalCompositeOperation = 'lighter'; g.imageSmoothingEnabled = false;
      const sh = flash > 0.05 && !level ? flash : 0, qx = sh * 3 * Math.sin(t * 83), qy = sh * 4 * Math.sin(t * 97);
      g.globalCompositeOperation = 'screen';
      TRACES.forEach(([fw, fps, , , , , , par], tr) => {
        const dim = tr === MAIN ? 1 : 0.75;
        const hx = headX - mouse.x * par + qx, yo = mouse.y * par * 0.4 + qy, X = (i) => hx - (t * fps - i) * fw, lp = LOOP * fps, tw = lp * fw;
        let a = 1e9, b = 1e9;   // the stretch the spiky tape covers
        if (ph >= 0 && tt < WAVE && spikes[tr]) { a = X((t - ph) * fps); b = Math.min(hx, a + spikes[tr].c.width / s); if (tt > 0) b = Math.min(b, Math.max(a, front(tt))); }
        for (let k = Math.floor(t * fps / lp); X(k * lp) > -tw; k--) {
          const x = X(k * lp), e = Math.min(hx, x + tw);
          if (tapes[tr]) { copy(g, tapes[tr], x, x, Math.min(e, a), yo, dim, hx); if (b < e) copy(g, tapes[tr], x, Math.max(x, b), e, yo, dim, hx); }
          if (x <= 0) break;
        }
        if (a < hx) copy(g, spikes[tr], a, a, b, yo, dim, hx);
      });
      g.globalCompositeOperation = 'lighter';
      g.setTransform(s, 0, 0, s, qx * s, canvas.height - qy * s); g.imageSmoothingEnabled = true;
      const hy = y0 + headV * A;
      floor(g, tint, tt);
      if (tt > 0 && tt < WAVE + 0.6) put(g, sprites.wave, (tt < WAVE ? front(tt) : -80) + 120, H / 2, (1 - ss(WAVE * 0.6, WAVE + 0.5, tt)) * ss(0, 0.06, tt), 640, H);
      put(g, sprites.head, headX, hy, 1);
      const k = 0.35 + 1.4 * flash + 1.6 * pulse;
      put(g, sprites.streak, headX, hy, k, 1000 * (1 + pulse)); put(g, sprites.streak, headX, hy, k - 1, 1000 * (1 + pulse));
      put(g, sprites.warm, headX, hy, flash); put(g, sprites.cool, headX, hy, pulse);
      for (const [v, c] of [[flash, WARM], [pulse, CYAN]]) if (v > 0.02) { g.globalAlpha = Math.min(1, v * 0.5); g.fillStyle = css(c); g.fillRect(headX - 1.5, -y0 - A, 3, A); }
      for (const r of rings) {
        const rad = 20 + 1500 * (1 - Math.exp(-r.age * 2.2)), a = Math.min(1, Math.abs(r.v) * Math.exp(-r.age * 1.9));
        if (a < 0.02) continue;
        g.strokeStyle = css(r.v > 0 ? WARM : CYAN); g.beginPath(); g.ellipse(r.x, -r.y, rad, rad / 1.25, 0, 0, 6.2832);
        g.globalAlpha = a * 0.75; g.lineWidth = 2.6; g.stroke();
        if (!level) for (const [w, k] of [[9, 0.17], [26, 0.09], [64, 0.05]]) { g.globalAlpha = a * k; g.lineWidth = w; g.stroke(); }   // its glow
      }
      g.lineCap = 'round';
      for (const p of parts) {
        const q = 1 - p.life / p.max, vx = p.vx * 0.022, vy = p.vy * 0.022;
        g.globalAlpha = Math.min(1, q * q * 1.6); g.strokeStyle = p.c; g.lineWidth = p.size * 1.5;
        g.beginPath(); g.moveTo(p.x - vx, -p.y + vy); g.lineTo(p.x + vx + 0.1, -p.y - vy); g.stroke();
      }
    }
    // the floor's moving lines, and the horizon. The still lines across are in the sky pictures.
    function floor(g, tint, tt) {
      const vx = headX * 0.55 + mouse.x * 80, off = mod((t + shift) * SPEED / 150, 1), n = Math.ceil(W / 24);
      g.beginPath();
      for (let k = -n; k <= n; k++) {
        const a = (k - off) * 150, v = Math.max(0.1, Math.min(1, (a > 0 ? W - vx : vx) / Math.abs(a || 1)));
        g.moveTo(vx + a * 0.1, -y0 * 0.9); g.lineTo(vx + a * v, -y0 * (1 - v));
      }
      const gr = g.createLinearGradient(0, -y0, 0, 0);
      gr.addColorStop(0.1, css(tint, 0));
      for (const v of [0.18, 0.3, 1]) gr.addColorStop(v, css(tint, 0.38 * ss(0, 0.3, v)));
      g.lineWidth = 1; g.globalAlpha = 1; g.strokeStyle = gr; g.stroke();
      const near = g.createRadialGradient(headX, -y0, 0, headX, -y0, 170);
      near.addColorStop(0, css(tint, 0.2)); near.addColorStop(0.4, css(tint, 0.12)); near.addColorStop(1, css(tint, 0));
      g.strokeStyle = near; g.stroke();
      if (tt > 0 && tt < WAVE + 0.6) {
        const x = tt < WAVE ? front(tt) : -80, e = 1 - ss(WAVE * 0.6, WAVE + 0.5, tt), w = g.createLinearGradient(x - 200, 0, x + 200, 0);
        w.addColorStop(0, css(CYAN, 0)); w.addColorStop(0.5, css(CYAN, 0.9 * e)); w.addColorStop(1, css(CYAN, 0)); g.strokeStyle = w; g.stroke();
      }
      const far = g.createLinearGradient(0, -y0, 0, -y0 * 0.45);   // the far floor, where the lines are too dense to draw
      far.addColorStop(0, css(tint, 0.05)); far.addColorStop(0.22, css(tint, 0.16)); far.addColorStop(0.5, css(tint, 0.09)); far.addColorStop(1, css(tint, 0));
      g.globalAlpha = 1; g.fillStyle = far; g.fillRect(0, -y0, W, y0 * 0.55);
      g.fillStyle = css(tint); g.globalAlpha = 0.6; g.fillRect(0, -y0 - 0.75, W, 1.5);
    }
    let tmp = null;
    function tear() {   // a big hitch tears the picture above the calm line for a few frames
      if (glitch < 0.05 || level) return;
      const w = canvas.width, h = canvas.height - Math.round(lowH * s), tick = Math.floor(t * 30), bh = Math.ceil((H * s) / 40);
      if (h < 1) return;
      if (!tmp || tmp.width !== w || tmp.height !== h) tmp = makeCanvas(w, h);
      const g = tmp.getContext('2d'); g.globalCompositeOperation = 'copy'; g.drawImage(canvas, 0, 0);
      cg.setTransform(1, 0, 0, 1, 0, 0); cg.globalCompositeOperation = 'source-over'; cg.globalAlpha = 1;
      // counted from the calm line up, so that no strip there is cut to a thin line
      for (let b = 0; b * bh < h; b++) if (hash(b * 7 + tick * 131) > 0.8) {
        const y = Math.max(0, h - (b + 1) * bh), n = h - b * bh - y;
        cg.clearRect(0, y, w, n); cg.drawImage(tmp, 0, y, w, n, (hash(b + tick * 17) - 0.5) * 0.03 * glitch * w, y, w, n);
      }
    }

    function draw() { paint(cg); tear(); }
    // A browser builds its graphics shaders the first time something is drawn, and that can take longer than a frame. So the
    // wave is drawn once out of sight while the still picture is up, and not for the first time when it is due.
    function rehearse() {
      const c = makeCanvas(canvas.width, canvas.height), g = c.getContext('2d'), keep = [t, S0, pulse, flash, headV, begun];
      begun = true; pulse = 1; ring(headX, y0, -1.6); burst(headX, y0, 40, [KC, KW], 900, false, 1.3);
      let c0 = 0;
      for (const tt of [0.05, 0.6, 0.7]) {
        if (tt === 0.7) c0 = performance.now();
        S0 = t - OFF - tt; rings[0].age = tt;
        paint(g); cg.globalAlpha = 0.01; cg.drawImage(c, 0, 0);
      }
      [t, S0, pulse, flash, headV, begun] = keep; rings.length = parts.length = 0;
      return performance.now() - c0;   // one whole frame, with everything built
    }
    // Until the first "off" the line follows the real clock: it starts where the still picture stands, a moment after that
    // picture, and runs a little faster to be there on time.
    function lead(iv) {
      if (!due) return iv;
      const left = due - (performance.timeOrigin + performance.now()) / 1000 + iv, need = S0 - t;
      if (left <= 0 || need <= 0) return Math.max(iv, need);
      if (need > left * 2) { shift -= need - left; t = S0 - left; return iv; }
      return iv * need / left;
    }
    function frame(now) {
      if (!running) return;
      raf(frame);
      if (!ready(tapes) || !sprites) return;
      if (last && now - last < (level || lighter ? 30 : 14)) return;   // 60 a second at most, 30 in the lighter form
      if (!saidReady && IN_WORKER && !level) {   // a frame that takes this long can never make 60 a second: the lighter form from the start, still behind the still picture
        const took = rehearse(); say({ took });
        if (took > SLOW) { level = 1; size(G); say({ level }); return; }
      }
      const c0 = performance.now(), iv = last ? now - last : 0;
      last = now;
      if (!(freeze && t > 1e3)) step(freeze ? (ready(spikes) ? 0 : 1e-4) : begun ? Math.min(0.05, iv / 1000) : lead(iv / 1000));
      draw();
      if (!saidReady) { saidReady = true; say({ ready: true }); }
      if (loaded && !freeze && ready(spikes) && iv && iv < 1000) watch(iv, performance.now() - c0);
      if (lighter) down();
    }
    // two slow seconds in a row, and the scene gets lighter
    function watch(iv, cost) {
      perf.n++; perf.iv += iv; perf.cost += cost; perf.max = Math.max(perf.max || 0, cost);
      if (perf.iv < 1000) return;
      const pace = perf.iv / perf.n, slow = pace > (level || lighter ? 45 : 22) || perf.cost / perf.n > (level ? 20 : 12);
      perf.bad = slow ? (perf.bad || 0) + 1 : 0;
      say({ perf: { fps: 1000 * perf.n / perf.iv, cost: perf.cost / perf.n, max: perf.max, level } });
      perf.n = perf.iv = perf.cost = perf.max = 0;
      if (perf.bad < 2) return;
      perf.bad = 0;
      if (lighter && pace > 45) { running = false; say({ still: true }); return; }   // even at half the frames
      lighter = true;
    }
    // Down one step, but never in the middle of an "off": the card would jump
    function down() {
      const ph = span();
      if (!begun || (ph >= 0 && ph < OFF + WAVE + 0.6)) return;   // until then only half the frames
      lighter = false; perf.bad = 0;
      if (level) { running = false; say({ still: true }); return; }
      level = 1; size(G); say({ level });
    }
    return (m) => {
      if (m.size) size(m.size);
      if (m.tape) tape(m.tape);
      if (m.loaded) loaded = true;
      if (m.first) due = m.first + FIRST;
      if (m.slow && ready(spikes)) lighter = true;
      if (m.freeze) { freeze = m.freeze; begun = true; }
      if (m.mouse) { mouse.seen = true; [mouse.tx, mouse.ty] = m.mouse; }
      if ('run' in m && m.run !== running) { running = m.run; last = 0; if (running) raf(frame); }
    };
  }

  // ---- worker side: one worker draws the scene, a second one bakes the tapes so that the line never waits ----
  if (IN_WORKER) {
    let scene = null;
    self.onmessage = async ({ data: m }) => {
      if (m.bake) {
        if (m.glows) {
          const g = glows(m.glows);
          for (const k in g) g[k].image = await createImageBitmap(g[k].image);
          self.postMessage({ tape: { glows: g, gen: m.gen } }, Object.values(g).map((x) => x.image));
        }
        for (const b of m.bake) {
          const d = bake(b), image = await createImageBitmap(d);
          self.postMessage({ tape: { tr: b.tr, kind: m.kind, gen: m.gen, image, h: b.top } }, [image]);
        }
      } else if (m.init) scene = Scene(...m.init, (x) => self.postMessage(x), (w, h) => new OffscreenCanvas(w, h));
      else scene(m);
    };
    return;
  }

  // ---- page side ----
  const canvas = document.querySelector('canvas.scene');
  if (!canvas || !window.Worker || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const stage = canvas.parentElement, band = canvas.dataset.variant === 'band', hud = document.querySelector('[data-overlay]');
  const src = document.currentScript.src, warm = document.createElement('div'), graph = hud && hud.querySelector('canvas');
  const dust = document.createElement('div');
  warm.className = 'sky-warm'; dust.className = 'dust';
  canvas.before(warm, dust);
  const O = {}; if (hud) for (const e of hud.querySelectorAll('[data-o]')) O[e.dataset.o] = e;
  const text = (e, v) => { v = String(v); if (e && e.firstChild.data !== v) e.firstChild.data = v; };
  const stats = window.__bg = { mode: '' };

  function card(c) {
    if (!hud) return;
    text(O.fps, Math.round(c.fps)); text(O.ms, c.ms.toFixed(1)); text(O.low, Math.round(c.low)); text(O.low01, Math.round(c.low01)); text(O.hitch, c.hitch);
    text(O.state, c.on ? 'SCSKiller on' : 'SCSKiller off'); text(O.cache, c.on ? 'warm' : 'cold');
    hud.classList.toggle('on', c.on);
    const g = c.fps < 60 ? 'bad' : c.fps < 90 ? 'warn' : 'good', l = c.low < 30 ? 'bad' : c.low < 60 ? 'warn' : 'good';
    if (hud.dataset.grade !== g) hud.dataset.grade = g;
    if (hud.dataset.low !== l) hud.dataset.low = l;
  }
  const baker = new Worker(src);
  let tell, warmth = 0;
  baker.onmessage = ({ data }) => tell(data, data.tape.glows ? Object.values(data.tape.glows).map((g) => g.image) : [data.tape.image]);
  function heard(m) {
    if (m.bake) baker.postMessage(m);
    if (m.card) card(m.card);
    if ('warmth' in m && Math.abs(m.warmth - warmth) > 0.01) warm.style.opacity = warmth = +m.warmth.toFixed(2);
    if (m.ev) document.dispatchEvent(new CustomEvent('scene:' + m.ev, { detail: { v: m.v } }));
    if (m.ready) { stage.classList.add('live'); if (hud) hud.classList.add('live-card'); }
    if (m.took) stats.took = m.took;
    if (m.perf) stats.perf = m.perf;
    if (m.level) { dust.remove(); pace.n = pace.sum = pace.bad = 0; }
    if (m.still) { document.documentElement.classList.add('still'); stage.classList.remove('live'); dust.remove(); warm.style.opacity = 0.004; stats.mode = 'still'; baker.terminate(); card({ on: true, fps: 111, ms: 9, low: 96, low01: 95, hitch: 0 }); }
  }
  if (canvas.transferControlToOffscreen && window.OffscreenCanvas) {
    stats.mode = 'worker';
    const w = new Worker(src), cs = [canvas, graph].map((c) => c && c.transferControlToOffscreen());
    w.onmessage = ({ data }) => heard(data);
    w.onerror = () => heard({ still: true });
    tell = (m, tr = []) => w.postMessage(m, tr);
    tell({ init: cs }, cs.filter(Boolean));
  } else {
    stats.mode = 'page';
    tell = Scene(canvas, graph, heard, (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h }));
  }

  // The page's own pace while the scene is on screen: two slow seconds in a row, and the scene gets lighter. A steady
  // 30 a second is a power saver's limit, not a slow device.
  const pace = { n: 0, sum: 0, cap: 0, bad: 0, last: 0, on: false };
  function beat(now) {
    if (!pace.on || stats.mode === 'still') { pace.last = 0; return; }
    requestAnimationFrame(beat);
    const iv = pace.last ? now - pace.last : 0; pace.last = now;
    if (!iv || iv > 1000) return;
    pace.n++; pace.sum += iv; if (Math.abs(iv - 33.3) < 3) pace.cap++;
    if (pace.sum < 1000) return;
    pace.bad = pace.sum / pace.n > 24 && pace.cap < pace.n * 0.9 ? pace.bad + 1 : 0;
    pace.n = pace.sum = pace.cap = 0;
    if (pace.bad >= 2) { pace.bad = 0; tell({ slow: true }); }
  }
  const at = new URLSearchParams(location.search).get('t');
  let seen = true, W = 0, H = 0, begun = false;
  const run = () => {
    const go = seen && !document.hidden && stats.mode !== 'still';
    tell({ run: go });
    if (go && begun && !at && !pace.on) { pace.on = true; pace.n = pace.sum = pace.cap = pace.bad = 0; requestAnimationFrame(beat); } else if (!go) pace.on = false;
  };
  function size() {
    const w = stage.clientWidth, h = stage.clientHeight;
    if (!w || !h || (w === W && Math.abs(h - H) < 2)) return;
    W = w; H = h;
    const Y0 = band ? 0.2 : 0.17, AMP = band ? 0.55 : 0.5, d = window.devicePixelRatio || 1;
    tell({ size: { w, h, s: Math.min(d, 1.5, Math.sqrt(2.1e6 / (w * h))), Y0, AMP, gw: graph ? Math.round(graph.clientWidth * Math.min(2, d)) : 1, gh: graph ? Math.round(graph.clientHeight * Math.min(2, d)) : 1 } });
  }
  let timer = 0;
  new ResizeObserver(() => { clearTimeout(timer); if (W) timer = setTimeout(size, 150); else size(); }).observe(stage);
  new IntersectionObserver(([e]) => { seen = e.isIntersecting; run(); }).observe(stage);
  document.addEventListener('visibilitychange', run);
  if (matchMedia('(hover: hover)').matches) {
    let box = null, ev = null;
    addEventListener('scroll', () => { box = null; }, { passive: true });
    addEventListener('pointermove', (e) => {   // at most once per frame, and only while the scene is on screen
      if (e.pointerType !== 'mouse' || !seen) return;
      if (!ev) requestAnimationFrame(() => {
        box = box || stage.getBoundingClientRect();
        const c = (v) => Math.max(-1, Math.min(1, v * 2 - 1));
        tell({ mouse: [c((ev.clientX - box.left) / box.width), c((ev.clientY - box.top) / box.height)] }); ev = null;
      });
      ev = e;
    }, { passive: true });
  }
  // ?t= holds the scene at that second of the loop, for screenshots
  if (at) tell({ freeze: { ph: ((+at - 12.3) % LOOP + LOOP) % LOOP } });
  // the moment of the first picture, on a clock the worker shares
  const first = (x) => tell({ first: (performance.timeOrigin + x) / 1000 });
  first(performance.now());
  try { new PerformanceObserver((l) => { for (const e of l.getEntries()) if (e.name === 'first-contentful-paint') first(e.startTime); }).observe({ type: 'paint', buffered: true }); } catch (e) { /* the script's own start is close */ }
  const loaded = () => { tell({ loaded: true }); setTimeout(() => { begun = true; run(); }, 1000); };
  if (document.readyState === 'complete') loaded(); else addEventListener('load', () => setTimeout(loaded, 0));
})();
