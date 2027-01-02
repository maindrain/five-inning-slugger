'use strict';
/**
 * Canvas helpers shared by the renderer: sharp full-window scaling, cached
 * layers, camera juice (shake, zoom pulse, hit-stop, screen flash), soft light,
 * rich arcade particles (sparks, lightning bolts, shockwaves, stars, confetti,
 * bat flips), text and panels. Drawing/VFX only; never touches game rules.
 */
(function (root) {
  const TAU = Math.PI * 2;
  const MAX_PIXEL_RATIO = 2;
  const MAX_PARTICLES = 720;
  const MAX_FRAME = 0.05;
  const MAX_HITSTOP = 0.12;
  const calmQuery = root.matchMedia ? root.matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };

  const view = { x: 0, y: 0, w: 0, h: 0, k: 1, t: 0, dt: 0, calm: false, shakeX: 0, shakeY: 0, zoom: 1 };
  const layers = new Map();
  const glows = new Map();
  const memory = new WeakMap();
  let parts = [];
  let flashes = [];
  let scheduled = [];
  let last = 0;

  // Camera juice state
  const camShake = { mag: 0, t: 0, dur: 0 };
  const camZoom = { peak: 1, t: 0, dur: 0, cx: 480, cy: 462 };
  const camFollow = {
    zoom: 1, focusX: 480, focusY: 300,
    targetZoom: 1, targetX: 480, targetY: 300,
    rate: 10
  };
  let freezeT = 0;

  /**
   * Smoothly eases the world camera zoom & focus point (e.g. 0.3s snap-zoom
   * pull-back to the outfield during fieldPlay). Respects prefers-reduced-motion.
   */
  function setCamera(zoom, focusX, focusY, rate) {
    camFollow.targetZoom = clamp(zoom !== undefined ? zoom : 1, 0.72, 1.25);
    camFollow.targetX = focusX !== undefined ? focusX : 480;
    camFollow.targetY = focusY !== undefined ? focusY : 300;
    camFollow.rate = rate !== undefined ? Math.max(0.5, rate) : 10;
  }

  /** Triggers a decaying camera shake (suppressed under prefers-reduced-motion). */
  function shake(mag, dur) {
    if (view.calm || !mag || !dur) return;
    if (mag >= camShake.mag * (camShake.dur ? (camShake.t / camShake.dur) : 0)) {
      camShake.mag = Math.min(24, mag);
      camShake.dur = Math.max(0.05, dur);
      camShake.t = camShake.dur;
    }
  }

  /** Triggers a punch-in / smooth-out camera zoom centered on (cx, cy). */
  function zoomPulse(scale, dur, cx, cy) {
    if (view.calm || !scale || !dur) return;
    camZoom.peak = clamp(scale, 0.92, 1.14);
    camZoom.dur = Math.max(0.06, dur);
    camZoom.t = camZoom.dur;
    camZoom.cx = cx !== undefined ? cx : 480;
    camZoom.cy = cy !== undefined ? cy : 462;
  }

  /** Triggers a crisp freeze-frame impact pause (capped at 0.12s). */
  function hitStop(dur) {
    if (view.calm || !dur) return;
    freezeT = Math.min(MAX_HITSTOP, Math.max(freezeT, dur));
  }

  /** Returns true while a hit-stop freeze frame is active. */
  function isFrozen() {
    return freezeT > 0;
  }

  /** Queues a full-screen impact flash rendered by FX.post(ctx). */
  function flash(color, alpha, dur) {
    if (!dur) return;
    const maxA = view.calm ? Math.min(0.12, alpha || 0.12) : clamp(alpha || 0.25, 0.02, 0.7);
    if (flashes.length >= 4) flashes.shift();
    flashes.push({ color: color || '#ffffff', alpha: maxA, t: dur, dur: Math.max(0.04, dur) });
  }

  /**
   * Starts a frame. Sizes the canvas to the window and maps a vw x vh stage to
   * its centre, applying active camera shake and zoom pulse.
   */
  function begin(ctx, vw, vh) {
    const c = ctx.canvas, ratio = Math.min(MAX_PIXEL_RATIO, root.devicePixelRatio || 1);
    const pw = Math.max(1, Math.round(root.innerWidth * ratio)), ph = Math.max(1, Math.round(root.innerHeight * ratio));
    if (c.width !== pw || c.height !== ph) { c.width = pw; c.height = ph; layers.clear(); }
    const now = performance.now() / 1000;
    const rawDt = Math.min(MAX_FRAME, last ? Math.max(0, now - last) : 0);
    last = now;
    view.dt = rawDt;
    view.t += rawDt;
    view.calm = calmQuery.matches;

    // Step hit-stop freeze timer cleanly using real frame dt
    if (freezeT > 0) freezeT = Math.max(0, freezeT - rawDt);

    // Step camera shake
    let sx = 0, sy = 0;
    if (camShake.t > 0 && !view.calm) {
      camShake.t = Math.max(0, camShake.t - rawDt);
      const frac = camShake.dur > 0 ? camShake.t / camShake.dur : 0;
      const amp = camShake.mag * frac * frac;
      const phase = view.t * 68;
      sx = (Math.sin(phase) * 0.65 + (Math.random() - 0.5) * 0.9) * amp;
      sy = (Math.cos(phase * 1.27) * 0.65 + (Math.random() - 0.5) * 0.9) * amp;
    } else {
      camShake.t = 0;
    }

    // Step camera zoom pulse (fast punch-in over first 22%, smooth ease-out over rest)
    let zoom = 1;
    if (camZoom.t > 0 && !view.calm) {
      camZoom.t = Math.max(0, camZoom.t - rawDt);
      const p = 1 - (camZoom.dur > 0 ? camZoom.t / camZoom.dur : 1);
      let env;
      if (p < 0.22) {
        const u = p / 0.22;
        env = 1 - (1 - u) * (1 - u);
      } else {
        const u = (p - 0.22) / 0.78;
        env = (1 - u) * (1 - u);
      }
      zoom = 1 + (camZoom.peak - 1) * env;
    } else {
      camZoom.t = 0;
    }

    // Step smooth camera follow / snap-zoom
    if (view.calm) {
      // Under prefers-reduced-motion, snap cleanly without sweeping motion
      camFollow.zoom = lerp(1, camFollow.targetZoom, 0.75);
      camFollow.focusX = camFollow.targetX;
      camFollow.focusY = camFollow.targetY;
    } else {
      const ck = 1 - Math.exp(-camFollow.rate * rawDt);
      camFollow.zoom += (camFollow.targetZoom - camFollow.zoom) * ck;
      camFollow.focusX += (camFollow.targetX - camFollow.focusX) * ck;
      camFollow.focusY += (camFollow.targetY - camFollow.focusY) * ck;
      if (Math.abs(camFollow.zoom - camFollow.targetZoom) < 0.0005) camFollow.zoom = camFollow.targetZoom;
      if (Math.abs(camFollow.focusX - camFollow.targetX) < 0.08) camFollow.focusX = camFollow.targetX;
      if (Math.abs(camFollow.focusY - camFollow.targetY) < 0.08) camFollow.focusY = camFollow.targetY;
    }

    // Step screen flashes
    for (let i = flashes.length - 1; i >= 0; i--) {
      flashes[i].t -= rawDt;
      if (flashes[i].t <= 0) flashes.splice(i, 1);
    }

    view.k = Math.min(pw / vw, ph / vh);
    view.w = pw / view.k; view.h = ph / view.k;
    view.x = (vw - view.w) / 2; view.y = (vh - view.h) / 2;
    view.shakeX = sx; view.shakeY = sy; view.zoom = zoom;
    view.camZoom = camFollow.zoom;
    view.camX = camFollow.focusX;
    view.camY = camFollow.focusY;

    // Apply base stage transform + smooth follow camera + impact zoom pulse + shake
    ctx.setTransform(view.k, 0, 0, view.k, -view.x * view.k, -view.y * view.k);
    const stageCx = vw * 0.5, stageCy = vh * 0.5;
    if (Math.abs(camFollow.zoom - 1) > 0.0004 || Math.abs(camFollow.focusX - stageCx) > 0.05 || Math.abs(camFollow.focusY - stageCy) > 0.05) {
      ctx.translate(stageCx, stageCy);
      ctx.scale(camFollow.zoom, camFollow.zoom);
      ctx.translate(-camFollow.focusX, -camFollow.focusY);
    }
    if (zoom !== 1) {
      ctx.translate(camZoom.cx, camZoom.cy);
      ctx.scale(zoom, zoom);
      ctx.translate(-camZoom.cx, -camZoom.cy);
    }
    if (sx || sy) ctx.translate(sx, sy);

    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
    ctx.lineJoin = 'round'; ctx.lineCap = 'round'; ctx.textBaseline = 'alphabetic';
    return view;
  }

  /** Draws `paint` once into an offscreen canvas and reuses it until the window size changes. */
  function layer(key, w, h, paint, scale) {
    let c = layers.get(key);
    if (!c) {
      const k = scale || view.k;
      c = document.createElement('canvas');
      c.width = Math.max(1, Math.ceil(w * k)); c.height = Math.max(1, Math.ceil(h * k));
      const g = c.getContext('2d');
      g.scale(k, k); g.lineJoin = 'round'; g.lineCap = 'round';
      paint(g, w, h);
      layers.set(key, c);
    }
    return c;
  }

  /** Drawing state tied to a game object, such as smoothed position. Freed with the object. */
  function mem(obj) {
    let m = memory.get(obj);
    if (!m) { m = {}; memory.set(obj, m); }
    return m;
  }

  /**
   * Smoothed copy of an object's x/y, for games whose logic moves in steps.
   * Jumps straight to the target when it is further away than `snap`.
   */
  function follow(obj, rate, snap) {
    const m = mem(obj);
    if (m.x === undefined || Math.hypot(m.x - obj.x, m.y - obj.y) > snap) { m.x = obj.x; m.y = obj.y; }
    const k = 1 - Math.exp(-rate * view.dt); m.x += (obj.x - m.x) * k; m.y += (obj.y - m.y) * k;
    return m;
  }

  /** Repeatable pseudo-random number in [0, 1) for a seed. */
  function rnd(n) { const v = Math.sin(n * 127.1 + 311.7) * 43758.5453; return v - Math.floor(v); }
  const lerp = (a, b, t) => a + (b - a) * t;
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  /** Frame-rate independent smoothing factor. */
  const ease = rate => 1 - Math.exp(-rate * view.dt);

  /** Additive soft light. */
  function glow(ctx, x, y, r, color, alpha) {
    let c = glows.get(color);
    if (!c) {
      c = document.createElement('canvas'); c.width = c.height = 128;
      const g = c.getContext('2d'), gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
      gr.addColorStop(0, color); gr.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
      glows.set(color, c);
    }
    const a = ctx.globalAlpha, op = ctx.globalCompositeOperation;
    ctx.globalAlpha = a * (alpha === undefined ? 1 : alpha); ctx.globalCompositeOperation = 'lighter';
    ctx.drawImage(c, x - r, y - r, r * 2, r * 2);
    ctx.globalAlpha = a; ctx.globalCompositeOperation = op;
  }

  function shadow(ctx, x, y, rx, ry, alpha) {
    ctx.fillStyle = `rgba(0,0,0,${alpha === undefined ? 0.35 : alpha})`;
    ctx.beginPath(); ctx.ellipse(x, y, rx, ry, 0, 0, TAU); ctx.fill();
  }

  /** Fills the current path and gives it a dark outline. */
  function ink(ctx, fill, width, line) {
    ctx.fillStyle = fill; ctx.fill();
    if (width !== 0) { ctx.strokeStyle = line || '#17110f'; ctx.lineWidth = width || 1.5; ctx.stroke(); }
  }

  /** Builds a path from flat coordinates; `close` defaults to true. */
  function poly(ctx, pts, close) {
    ctx.beginPath(); ctx.moveTo(pts[0], pts[1]);
    for (let i = 2; i < pts.length; i += 2) ctx.lineTo(pts[i], pts[i + 1]);
    if (close !== false) ctx.closePath();
  }

  function disc(ctx, x, y, rx, ry) { ctx.beginPath(); ctx.ellipse(x, y, rx, ry === undefined ? rx : ry, 0, 0, TAU); }

  function box(ctx, x, y, w, h, r) {
    const q = Math.min(r || 0, w / 2, h / 2);
    ctx.beginPath(); ctx.moveTo(x + q, y);
    ctx.arcTo(x + w, y, x + w, y + h, q); ctx.arcTo(x + w, y + h, x, y + h, q);
    ctx.arcTo(x, y + h, x, y, q); ctx.arcTo(x, y, x + w, y, q); ctx.closePath();
  }

  function fade(ctx, x0, y0, x1, y1, stops) {
    const g = ctx.createLinearGradient(x0, y0, x1, y1);
    stops.forEach((s, i) => Array.isArray(s) ? g.addColorStop(s[0], s[1]) : g.addColorStop(i / (stops.length - 1), s));
    return g;
  }

  /**
   * Text. Options: size, color, align, weight, font, line (outline colour),
   * width (outline width), fit (largest width in stage units).
   */
  function text(ctx, str, x, y, o) {
    let size = o.size || 16;
    const font = () => `${o.weight || 700} ${size}px ${o.font || "'Trebuchet MS','Segoe UI',sans-serif"}`;
    ctx.font = font(); ctx.textAlign = o.align || 'center'; ctx.textBaseline = o.base || 'middle';
    if (o.fit) { const w = ctx.measureText(str).width; if (w > o.fit) { size *= o.fit / w; ctx.font = font(); } }
    if (o.line) { ctx.lineJoin = 'round'; ctx.strokeStyle = o.line; ctx.lineWidth = o.width || size * 0.16; ctx.strokeText(str, x, y); }
    ctx.fillStyle = o.color || '#fff'; ctx.fillText(str, x, y);
  }

  /** Progress bar with a glossy fill. `pct` is clamped to 0..1. */
  function bar(ctx, x, y, w, h, pct, colors) {
    box(ctx, x, y, w, h, h / 2); ink(ctx, 'rgba(8,6,12,.78)', 1.5, 'rgba(255,255,255,.28)');
    const p = clamp(pct, 0, 1);
    if (p <= 0) return;
    ctx.save(); box(ctx, x + 2, y + 2, w - 4, h - 4, h / 2 - 2); ctx.clip();
    ctx.fillStyle = fade(ctx, 0, y, 0, y + h, colors); ctx.fillRect(x + 2, y + 2, (w - 4) * p, h - 4);
    ctx.fillStyle = 'rgba(255,255,255,.28)'; ctx.fillRect(x + 2, y + 2, (w - 4) * p, (h - 4) * 0.38);
    ctx.restore();
  }

  /** Darkens the window edges. */
  function vignette(ctx, alpha, color) {
    const c = layer('vignette' + (color || ''), 256, 256, g => {
      const gr = g.createRadialGradient(128, 128, 70, 128, 128, 182);
      gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(1, color || '#000');
      g.fillStyle = gr; g.fillRect(0, 0, 256, 256);
    }, 1);
    ctx.save(); ctx.globalAlpha = alpha; ctx.drawImage(c, view.x, view.y, view.w, view.h); ctx.restore();
  }

  /**
   * Post-processing pass: draws active full-screen impact flashes and subtle
   * stadium lighting vignette cleanly aligned to the full viewport.
   */
  function post(ctx) {
    ctx.save();
    ctx.setTransform(view.k, 0, 0, view.k, -view.x * view.k, -view.y * view.k);
    // Subtle stadium edge vignette (deep twilight navy)
    vignette(ctx, 0.34, '#050814');
    // Subtle warm overhead floodlight bloom at very top edge
    const bloom = layer('stadiumBloom', 256, 64, g => {
      const gr = g.createLinearGradient(0, 0, 0, 64);
      gr.addColorStop(0, 'rgba(255,244,210,0.08)');
      gr.addColorStop(1, 'rgba(255,244,210,0)');
      g.fillStyle = gr; g.fillRect(0, 0, 256, 64);
    }, 1);
    ctx.globalCompositeOperation = 'lighter';
    ctx.drawImage(bloom, view.x, view.y, view.w, 120);

    // Impact screen flashes
    for (let i = 0; i < flashes.length; i++) {
      const fl = flashes[i];
      const f = clamp(fl.t / fl.dur, 0, 1);
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = fl.alpha * f * f;
      ctx.fillStyle = fl.color;
      ctx.fillRect(view.x - 4, view.y - 4, view.w + 8, view.h + 8);
    }
    ctx.restore();
  }

  /** Builds jagged 5-segment bolt offsets for a lightning particle. */
  function buildBoltOffsets(len, jitter) {
    const pts = [[0, 0]];
    const segs = 5;
    for (let i = 1; i < segs; i++) {
      const t = i / segs;
      const spread = jitter * Math.sin(t * Math.PI);
      pts.push([t * len, (Math.random() - 0.5) * 2 * spread]);
    }
    pts.push([len, (Math.random() - 0.5) * jitter * 0.4]);
    return pts;
  }

  /**
   * Adds a particle. Fields: x, y, vx, vy, life, size, color, g (gravity),
   * drag, grow, kind ('dot' | 'spark' | 'smoke' | 'chunk' | 'ring' | 'text' |
   * 'bolt' | 'shockwave' | 'star' | 'confetti' | 'bat'), str.
   */
  function emit(p) {
    if (parts.length >= MAX_PARTICLES) parts.shift();
    p.max = p.life;
    p.rot = p.rot !== undefined ? p.rot : Math.random() * TAU;
    p.spin = p.spin === undefined ? (Math.random() - 0.5) * 12 : p.spin;
    p.seed = p.seed !== undefined ? p.seed : Math.random() * 100;
    if (p.kind === 'bolt') {
      p.angle = p.angle !== undefined ? p.angle : Math.atan2(p.vy || 0, p.vx || 1);
      p.len = p.len || (p.size || 3) * 18;
      p.jitter = p.jitter || p.len * 0.24;
      p.pts = buildBoltOffsets(p.len, p.jitter);
      p.reboltT = 0.045;
    }
    parts.push(p);
  }

  /** Emits `n` copies in random directions. `speed` is the largest launch speed. */
  function burst(n, speed, base) {
    const count = view.calm ? Math.ceil(n / 3) : n;
    for (let i = 0; i < count; i++) {
      const a = Math.random() * TAU, v = speed * (0.35 + Math.random() * 0.65);
      emit(Object.assign({}, base, {
        vx: Math.cos(a) * v + (base.vx || 0),
        vy: Math.sin(a) * v + (base.vy || 0),
        life: base.life * (0.6 + Math.random() * 0.6),
        size: base.size * (0.6 + Math.random() * 0.8)
      }));
    }
  }

  /** Returns true if at least one active particle matches `kind`. */
  function hasKind(kind) {
    for (let i = 0; i < parts.length; i++) {
      if (parts[i].kind === kind) return true;
    }
    return false;
  }

  /** Draws a 5-point star centered at (0, 0). */
  function drawStarPath(ctx, outerR, innerR) {
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const r = i % 2 === 0 ? outerR : innerR;
      const a = -Math.PI / 2 + i * (Math.PI / 5);
      if (i === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
      else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    ctx.closePath();
  }

  /** Draws a detailed miniature wooden baseball bat for bat-flip VFX. */
  function drawFlipBat(ctx, scale) {
    const s = scale || 1;
    ctx.scale(s, s);
    // Subtle golden-white motion aura around spinning bat
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.strokeStyle = 'rgba(255, 224, 130, 0.35)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(0, 0, 26, -0.7, 0.7);
    ctx.stroke();
    ctx.restore();

    // Handle & tapered ash wood barrel centered around COM
    // Knob at x = -28, barrel tip at x = +28
    poly(ctx, [-27, -2.8, -24, -2.8, -23, -1.8, -6, -2.2, 16, -5.2, 26, -5.6, 29, -3.6, 29, 3.6, 26, 5.6, 16, 5.2, -6, 2.2, -23, 1.8, -24, 2.8, -27, 2.8]);
    ink(ctx, fade(ctx, 0, -5, 0, 5, ['#f3cc82', '#d79e43', '#9e6a22']), 1.4, '#4e3010');

    // Grip tape wrap on handle
    ctx.fillStyle = '#1b263b';
    ctx.fillRect(-23.5, -2.1, 15, 4.2);
    ctx.strokeStyle = 'rgba(255,255,255,0.22)';
    ctx.lineWidth = 0.8;
    for (let gx = -21; gx <= -10; gx += 3.2) {
      ctx.beginPath(); ctx.moveTo(gx, -2); ctx.lineTo(gx + 1.8, 2); ctx.stroke();
    }
    // Specular wood highlight along top barrel
    ctx.strokeStyle = 'rgba(255, 250, 230, 0.55)';
    ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.moveTo(-2, -1.8); ctx.lineTo(24, -3.6); ctx.stroke();
    // Brand ring near sweet spot
    ctx.fillStyle = '#1565c0';
    ctx.fillRect(6, -3.6, 3, 7.2);
  }

  /** Moves and draws all particles in the current coordinate space. */
  function particles(ctx) {
    const dt = view.dt;

    // Step staggered VFX timers (e.g., stadium fireworks)
    for (let i = scheduled.length - 1; i >= 0; i--) {
      scheduled[i].delay -= dt;
      if (scheduled[i].delay <= 0) {
        const fn = scheduled[i].fn;
        scheduled.splice(i, 1);
        fn();
      }
    }

    parts = parts.filter(p => (p.life -= dt) > 0);
    for (const p of parts) {
      const drag = Math.exp(-(p.drag || 0) * dt);
      p.vx = (p.vx || 0) * drag;
      p.vy = (p.vy || 0) * drag + (p.g || 0) * dt;
      if (p.kind === 'confetti') {
        p.x += (p.vx + Math.sin(p.life * 7.5 + p.seed) * 34) * dt;
        p.y += p.vy * dt;
      } else {
        p.x += p.vx * dt;
        p.y += p.vy * dt;
      }
      p.rot += p.spin * dt;
      p.size += (p.grow || 0) * dt;

      const f = clamp(p.life / p.max, 0, 1);
      const size = Math.max(0.1, p.size);
      ctx.save();

      if (p.kind === 'spark') {
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = Math.min(1, f * 1.6);
        const len = Math.hypot(p.vx, p.vy) || 1, l = Math.min(28, len * 0.055 + size);
        ctx.strokeStyle = p.color; ctx.lineWidth = Math.max(0.8, size * f); ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x - p.vx / len * l, p.y - p.vy / len * l); ctx.stroke();

      } else if (p.kind === 'bolt') {
        // Jagged 5-segment glowing electric lightning bolt
        p.reboltT -= dt;
        if (p.reboltT <= 0 && !view.calm) {
          p.pts = buildBoltOffsets(p.len * (0.85 + f * 0.35), p.jitter);
          p.reboltT = 0.04;
        }
        ctx.globalCompositeOperation = 'lighter';
        ctx.translate(p.x, p.y);
        ctx.rotate(p.angle);
        const pts = p.pts || buildBoltOffsets(p.len || 48, 12);
        // Outer electric glow stroke
        ctx.globalAlpha = Math.min(1, f * 1.4) * 0.65;
        ctx.strokeStyle = p.color || '#00e5ff';
        ctx.lineWidth = Math.max(1.5, size * 2.2 * f);
        ctx.beginPath();
        ctx.moveTo(pts[0][0], pts[0][1]);
        for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
        ctx.stroke();
        // Hot white core
        ctx.globalAlpha = Math.min(1, f * 1.8);
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = Math.max(0.8, size * 0.75 * f);
        ctx.stroke();

      } else if (p.kind === 'shockwave') {
        // Expanding crisp ring with soft inner glow
        ctx.globalCompositeOperation = 'lighter';
        const lw = Math.max(1, (p.width || 6) * f);
        // Soft inner halo
        ctx.globalAlpha = f * 0.32;
        ctx.strokeStyle = p.color || '#ffd54f';
        ctx.lineWidth = lw * 3.1;
        disc(ctx, p.x, p.y, size);
        ctx.stroke();
        // Crisp outer rim
        ctx.globalAlpha = Math.min(1, f * 1.35);
        ctx.strokeStyle = p.coreColor || '#ffffff';
        ctx.lineWidth = lw;
        disc(ctx, p.x, p.y, size);
        ctx.stroke();

      } else if (p.kind === 'star') {
        // Rotating 5-point golden/white star burst
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = Math.min(1, f * 1.5);
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        const r = size * (0.45 + f * 0.65);
        drawStarPath(ctx, r, r * 0.44);
        ctx.fillStyle = p.color || '#ffd54f';
        ctx.fill();
        drawStarPath(ctx, r * 0.52, r * 0.22);
        ctx.fillStyle = '#ffffff';
        ctx.fill();

      } else if (p.kind === 'confetti') {
        // Fluttering spinning stadium confetti rectangle
        ctx.globalAlpha = Math.min(1, f * 2.4);
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        const flutter = 0.25 + Math.abs(Math.cos(p.rot * 2.1 + p.seed)) * 0.75;
        ctx.fillStyle = p.color || '#ffd54f';
        ctx.fillRect(-size, -size * 0.5 * flutter, size * 2, size * flutter);
        ctx.fillStyle = 'rgba(255,255,255,0.35)';
        ctx.fillRect(-size, -size * 0.5 * flutter, size * 2, size * 0.35 * flutter);

      } else if (p.kind === 'bat') {
        // Spinning wooden baseball bat in parabolic arc
        ctx.globalAlpha = Math.min(1, f * 3);
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        drawFlipBat(ctx, size);

      } else if (p.kind === 'smoke') {
        ctx.globalAlpha = f * (p.alpha || 0.35); ctx.fillStyle = p.color; disc(ctx, p.x, p.y, size); ctx.fill();

      } else if (p.kind === 'chunk') {
        ctx.globalAlpha = Math.min(1, f * 2.5); ctx.translate(p.x, p.y); ctx.rotate(p.rot);
        ctx.fillStyle = p.color; ctx.fillRect(-size, -size * 0.6, size * 2, size * 1.2);
        ctx.fillStyle = 'rgba(0,0,0,.25)'; ctx.fillRect(-size, 0, size * 2, size * 0.6);

      } else if (p.kind === 'ring') {
        ctx.globalAlpha = f; ctx.strokeStyle = p.color; ctx.lineWidth = (p.width || 5) * f; disc(ctx, p.x, p.y, size); ctx.stroke();

      } else if (p.kind === 'comicBurst') {
        // Jagged graphic-novel comic starburst with crisp dark ink outline & hot inner core
        const pop = f > 0.72 ? lerp(0.55, 1.18, (1 - f) / 0.28) : lerp(0.88, 1.18, f / 0.72);
        const spikes = p.spikes || 12;
        const outerR = size * pop;
        const innerR = outerR * 0.48;
        ctx.globalAlpha = Math.min(1, f * 2.6);
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.beginPath();
        for (let i = 0; i < spikes * 2; i++) {
          const jitter = 0.86 + rnd(p.seed + i * 7.3) * 0.28;
          const r = (i % 2 === 0 ? outerR : innerR) * jitter;
          const a = (i / (spikes * 2)) * TAU;
          if (i === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
          else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
        }
        ctx.closePath();
        ink(ctx, p.color || '#ffd54f', 2.4, '#09101f');
        // Hot comic white inner flash
        ctx.beginPath();
        for (let i = 0; i < spikes * 2; i++) {
          const r = (i % 2 === 0 ? outerR * 0.56 : innerR * 0.44);
          const a = (i / (spikes * 2)) * TAU + 0.08;
          if (i === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
          else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
        }
        ctx.closePath();
        ctx.fillStyle = '#fffde7';
        ctx.fill();

      } else if (p.kind === 'speedline') {
        // Tapered comic-book radial speed wedge shooting outward
        ctx.globalAlpha = Math.min(1, f * 2.0);
        ctx.translate(p.x, p.y);
        ctx.rotate(p.angle || 0);
        const len = (p.len || 38) * (0.45 + 0.55 * f);
        const hw = Math.max(1.0, size * 0.48 * f);
        poly(ctx, [-len * 0.35, 0, len * 0.42, -hw, len, 0, len * 0.42, hw]);
        ink(ctx, p.color || '#ffd54f', 1.3, '#09101f');

      } else if (p.kind === 'text') {
        ctx.globalAlpha = Math.min(1, f * 2);
        text(ctx, p.str, p.x, p.y, { size, color: p.color, line: 'rgba(0,0,0,.75)' });

      } else {
        ctx.globalAlpha = Math.min(1, f * 2); ctx.fillStyle = p.color; disc(ctx, p.x, p.y, size * (0.4 + f * 0.6)); ctx.fill();
      }
      ctx.restore();
    }
  }

  // ---------- High-Level Baseball VFX Presets ----------

  /** Jagged comic-book starburst + radial speed-lines for BARRELED!, Home Runs & big plays. */
  function comicBurst(x, y, color, count) {
    const col = color || '#ffd54f';
    const n = view.calm ? Math.max(4, Math.ceil((count || 12) / 3)) : (count || 12);
    // Central graphic-novel comic starburst
    emit({
      x, y, vx: 0, vy: 0,
      size: 28, grow: 52, spikes: 12,
      spin: view.calm ? 0 : 1.4,
      life: 0.34, color: col, kind: 'comicBurst'
    });
    // Radial comic action speed-lines bursting outward
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU + (Math.random() - 0.5) * 0.22;
      const spd = 210 + Math.random() * 190;
      const altCol = i % 3 === 0 ? '#ffffff' : (i % 3 === 1 ? col : '#00e5ff');
      emit({
        x: x + Math.cos(a) * 14,
        y: y + Math.sin(a) * 14,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        angle: a,
        len: 28 + Math.random() * 26,
        drag: 3.2,
        size: 3.6 + Math.random() * 2.2,
        spin: 0,
        life: 0.28 + Math.random() * 0.14,
        color: altCol,
        kind: 'speedline'
      });
    }
  }

  /**
   * Electric BARRELED! impact preset: camera shake, punch zoom, hit-stop,
   * gold/cyan flash, comic starburst + speed-lines, dual shockwaves, 6 jagged
   * lightning bolts, 36 sparks, star bursts, and an iconic spinning bat flip on HRs!
   */
  function barrelImpact(x, y, isHR) {
    shake(isHR ? 14 : 10, isHR ? 0.36 : 0.28);
    zoomPulse(isHR ? 1.055 : 1.045, isHR ? 0.34 : 0.26, x, y);
    hitStop(isHR ? 0.085 : 0.06);
    flash('#ffd54f', isHR ? 0.32 : 0.22, 0.20);
    flash('#00e5ff', isHR ? 0.20 : 0.14, 0.15);
    comicBurst(x, y, isHR ? '#ffd54f' : '#00e5ff', isHR ? 14 : 10);

    // Expanding shockwaves
    emit({ x, y, vx: 0, vy: 0, size: 12, grow: isHR ? 320 : 250, width: 7, life: 0.42, color: '#ffd54f', coreColor: '#ffffff', kind: 'shockwave' });
    emit({ x, y, vx: 0, vy: 0, size: 8, grow: isHR ? 220 : 180, width: 5, life: 0.34, color: '#00e5ff', coreColor: '#e0f7fa', kind: 'shockwave' });

    // 6 jagged electric lightning bolts radiating outward
    const boltCount = view.calm ? 3 : 6;
    const boltColors = ['#00e5ff', '#ffd54f', '#80f5ff', '#ffe082', '#00e5ff', '#ffd54f'];
    for (let i = 0; i < boltCount; i++) {
      const baseA = (i / boltCount) * TAU + (Math.random() - 0.5) * 0.4;
      emit({
        x: x + Math.cos(baseA) * 6,
        y: y + Math.sin(baseA) * 6,
        vx: Math.cos(baseA) * 45,
        vy: Math.sin(baseA) * 45,
        angle: baseA,
        len: (isHR ? 68 : 52) + Math.random() * 26,
        jitter: 14,
        size: 3.0,
        life: 0.30 + Math.random() * 0.12,
        color: boltColors[i % boltColors.length],
        kind: 'bolt'
      });
    }

    // 36 glowing sparks (20 gold + 16 electric cyan)
    burst(20, isHR ? 360 : 290, { x, y, color: '#ffd54f', life: 0.58, size: 3.6, drag: 2.2, g: 140, kind: 'spark' });
    burst(16, isHR ? 320 : 260, { x, y, color: '#00e5ff', life: 0.50, size: 3.0, drag: 2.5, g: 90, kind: 'spark' });

    // Golden/white 5-point stars
    burst(view.calm ? 3 : 8, isHR ? 240 : 190, { x, y, color: '#fff59d', life: 0.65, size: 7.5, drag: 2.0, g: 110, kind: 'star' });

    // Dramatic spinning bat flip on Barreled Home Runs
    if (isHR && !view.calm) {
      emit({
        x: x - 44,
        y: y + 26,
        vx: -62,
        vy: -325,
        g: 560,
        drag: 0.25,
        rot: -0.9,
        spin: -11.5,
        size: 1.08,
        life: 1.55,
        kind: 'bat'
      });
    }
  }

  /** Crisp solid contact preset: contact shockwave, sparks, stars & mild shake. */
  function solidImpact(x, y, isHR) {
    shake(isHR ? 8 : 4.5, isHR ? 0.24 : 0.16);
    if (isHR) {
      zoomPulse(1.03, 0.22, x, y);
      hitStop(0.04);
      flash('#ffe082', 0.18, 0.14);
      comicBurst(x, y, '#ffd54f', 10);
    }
    emit({ x, y, vx: 0, vy: 0, size: 10, grow: isHR ? 230 : 165, width: 5, life: 0.30, color: isHR ? '#ffd54f' : '#fff8e1', coreColor: '#ffffff', kind: 'shockwave' });
    burst(isHR ? 22 : 14, isHR ? 260 : 195, { x, y, color: isHR ? '#ffd54f' : '#fff59d', life: 0.45, size: 2.8, drag: 2.6, g: 120, kind: 'spark' });
    burst(isHR ? 5 : 3, 150, { x, y, color: '#ffffff', life: 0.42, size: 5.5, drag: 2.4, kind: 'star' });
  }

  /** Launches 3 staggered colorful stadium firework bursts + fluttering confetti in the night sky. */
  function fireworks(cx, cy) {
    const baseX = cx !== undefined ? cx : 480;
    const baseY = cy !== undefined ? cy : 76;
    const palettes = [
      ['#ffd54f', '#ff5252', '#fff9c4'],
      ['#00e5ff', '#ff4081', '#e0f7fa'],
      ['#69f0ae', '#ffd740', '#b388ff']
    ];
    const offsets = [
      { dx: -155, dy: -10, delay: 0 },
      { dx: 155, dy: -18, delay: 0.22 },
      { dx: 0, dy: -32, delay: 0.46 }
    ];
    const confettiColors = ['#ffd54f', '#ff4081', '#00e5ff', '#69f0ae', '#ffffff', '#ff9100', '#b388ff'];

    for (let i = 0; i < offsets.length; i++) {
      const o = offsets[i];
      const pal = palettes[i];
      const fx = clamp(baseX + o.dx, 130, 830);
      const fy = clamp(baseY + o.dy, 22, 135);
      const launch = () => {
        emit({ x: fx, y: fy, vx: 0, vy: 0, size: 6, grow: 150, width: 3.5, life: 0.36, color: pal[0], coreColor: '#ffffff', kind: 'shockwave' });
        burst(24, 175, { x: fx, y: fy, color: pal[0], life: 1.05, size: 3.0, drag: 1.8, g: 95, kind: 'spark' });
        burst(14, 145, { x: fx, y: fy, color: pal[1], life: 0.95, size: 2.6, drag: 2.0, g: 105, kind: 'spark' });
        burst(view.calm ? 2 : 6, 115, { x: fx, y: fy, color: pal[2], life: 0.85, size: 5.5, drag: 1.9, g: 75, kind: 'star' });
        const confCount = view.calm ? 6 : 16;
        for (let c = 0; c < confCount; c++) {
          const a = -Math.PI * 0.1 - Math.random() * Math.PI * 0.8;
          const spd = 45 + Math.random() * 115;
          emit({
            x: fx + (Math.random() - 0.5) * 30,
            y: fy + (Math.random() - 0.5) * 16,
            vx: Math.cos(a) * spd,
            vy: Math.sin(a) * spd - 20,
            g: 75,
            drag: 1.2,
            size: 3.6 + Math.random() * 2.2,
            spin: (Math.random() - 0.5) * 10,
            life: 2.2 + Math.random() * 1.1,
            color: confettiColors[(i * 3 + c) % confettiColors.length],
            kind: 'confetti'
          });
        }
      };
      if (o.delay <= 0) launch();
      else scheduled.push({ delay: o.delay, fn: launch });
    }
  }

  /** Bursts 18 dirt/clay & grass-blade chunks + dust smoke puff along a diving fielder's slide vector. */
  function diveSpray(x, y, dx, dy) {
    const mag = Math.hypot(dx || 0, dy || 0) || 1;
    const nx = (dx !== undefined && mag > 0.001) ? (dx / mag) : 1;
    const ny = (dy !== undefined && mag > 0.001) ? (dy / mag) : 0;
    const chunkColors = ['#b97c46', '#9e6231', '#d69b64', '#43a047', '#66bb6a', '#2e7d32'];
    const count = view.calm ? 7 : 18;

    shake(3.5, 0.14);
    for (let i = 0; i < count; i++) {
      const spread = (Math.random() - 0.5) * 1.45;
      const baseA = Math.atan2(-ny, -nx) + spread;
      const spd = 65 + Math.random() * 145;
      emit({
        x: x + (Math.random() - 0.5) * 10,
        y: y + (Math.random() - 0.5) * 6,
        vx: Math.cos(baseA) * spd + nx * 24,
        vy: Math.sin(baseA) * spd * 0.65 - 45 - Math.random() * 65,
        g: 360,
        drag: 1.6,
        size: 2.4 + Math.random() * 2.5,
        spin: (Math.random() - 0.5) * 16,
        life: 0.36 + Math.random() * 0.28,
        color: chunkColors[i % chunkColors.length],
        kind: 'chunk'
      });
    }

    const smokeCount = view.calm ? 3 : 7;
    for (let s = 0; s < smokeCount; s++) {
      const back = s * 4.5;
      emit({
        x: x - nx * back + (Math.random() - 0.5) * 8,
        y: y - ny * back * 0.5 + (Math.random() - 0.5) * 5,
        vx: -nx * (18 + Math.random() * 34) + (Math.random() - 0.5) * 20,
        vy: -14 - Math.random() * 26,
        drag: 2.2,
        grow: 18,
        size: 5 + Math.random() * 4.5,
        alpha: 0.36,
        life: 0.38 + Math.random() * 0.22,
        color: s % 2 === 0 ? '#d7b48a' : '#c69968',
        kind: 'smoke'
      });
    }
  }

  /** Crisp golden-cyan crosshair flash + star sparks when player nails a DOT painted corner pitch. */
  function dotLock(x, y) {
    flash('#ffd54f', 0.13, 0.11);
    emit({ x, y, vx: 0, vy: 0, size: 6, grow: 155, width: 4.5, life: 0.28, color: '#ffd54f', coreColor: '#ffffff', kind: 'shockwave' });
    emit({ x, y, vx: 0, vy: 0, size: 22, grow: -42, width: 2.8, life: 0.24, color: '#00e5ff', kind: 'ring' });
    // 4 crisp crosshair spark spikes
    const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    for (let i = 0; i < dirs.length; i++) {
      emit({
        x: x + dirs[i][0] * 4,
        y: y + dirs[i][1] * 4,
        vx: dirs[i][0] * 175,
        vy: dirs[i][1] * 175,
        drag: 5.5,
        size: 3.2,
        life: 0.24,
        color: i % 2 === 0 ? '#ffd54f' : '#00e5ff',
        kind: 'spark'
      });
    }
    burst(view.calm ? 3 : 8, 140, { x, y, color: '#ffd54f', life: 0.42, size: 6.2, drag: 3.2, kind: 'star' });
    burst(view.calm ? 3 : 6, 125, { x, y, color: '#00e5ff', life: 0.36, size: 5.0, drag: 3.4, kind: 'star' });
  }

  /** Bright white-gold spark burst when releasing a LASER throw. */
  function laserThrow(x, y) {
    shake(4.5, 0.15);
    flash('#fff9c4', 0.15, 0.11);
    emit({ x, y, vx: 0, vy: 0, size: 8, grow: 195, width: 5, life: 0.28, color: '#ffd54f', coreColor: '#ffffff', kind: 'shockwave' });
    burst(14, 240, { x, y, color: '#ffffff', life: 0.36, size: 3.0, drag: 3.0, kind: 'spark' });
    burst(12, 210, { x, y, color: '#ffd54f', life: 0.40, size: 2.8, drag: 2.6, kind: 'spark' });
    burst(view.calm ? 2 : 6, 150, { x, y, color: '#fff59d', life: 0.42, size: 6.0, drag: 2.8, kind: 'star' });
  }

  /** Sharp red/orange impact ring + shock sparks + camera shake on a Hit-By-Pitch! */
  function hbpImpact(x, y) {
    shake(11, 0.30);
    zoomPulse(1.045, 0.25, x, y);
    hitStop(0.055);
    flash('#ff3b30', 0.26, 0.18);
    flash('#ff9100', 0.14, 0.14);
    emit({ x, y, vx: 0, vy: 0, size: 10, grow: 265, width: 6.5, life: 0.34, color: '#ff3b30', coreColor: '#ffab40', kind: 'shockwave' });
    emit({ x, y, vx: 0, vy: 0, size: 6, grow: 185, width: 4.5, life: 0.26, color: '#ff9100', kind: 'ring' });
    burst(18, 290, { x, y, color: '#ff5252', life: 0.44, size: 3.4, drag: 2.6, g: 135, kind: 'spark' });
    burst(14, 245, { x, y, color: '#ff9100', life: 0.40, size: 2.8, drag: 2.4, g: 110, kind: 'spark' });
    burst(view.calm ? 2 : 5, 165, { x, y, color: '#ffd54f', life: 0.38, size: 6.2, drag: 2.5, kind: 'star' });
  }

  /** Comic brawl punch burst: stars + sparks + shockwave + floating POW!/BAM!/COUNTER! text + strong shake & gold flash on counter. */
  function brawlPunch(x, y, counter) {
    const isCounter = Boolean(counter);
    shake(isCounter ? 15 : 7.5, isCounter ? 0.36 : 0.20);
    if (isCounter) {
      zoomPulse(1.06, 0.28, x, y);
      hitStop(0.075);
      flash('#ffd54f', 0.36, 0.22);
      flash('#ffffff', 0.18, 0.12);
    } else {
      hitStop(0.035);
      flash('#ff8a65', 0.16, 0.12);
    }

    emit({
      x, y, vx: 0, vy: 0,
      size: 10, grow: isCounter ? 310 : 210, width: isCounter ? 7 : 5, life: isCounter ? 0.38 : 0.28,
      color: isCounter ? '#ffd54f' : '#ff7043', coreColor: '#ffffff', kind: 'shockwave'
    });
    if (isCounter) {
      emit({ x, y, vx: 0, vy: 0, size: 8, grow: 225, width: 4.5, life: 0.32, color: '#00e5ff', coreColor: '#e0f7fa', kind: 'shockwave' });
    }

    burst(isCounter ? 22 : 13, isCounter ? 320 : 225, { x, y, color: isCounter ? '#ffd54f' : '#ffab40', life: 0.48, size: 3.4, drag: 2.4, g: 120, kind: 'spark' });
    burst(isCounter ? 12 : 7, isCounter ? 260 : 180, { x, y, color: isCounter ? '#ffffff' : '#ff5252', life: 0.42, size: 2.8, drag: 2.6, g: 95, kind: 'spark' });
    burst(view.calm ? 3 : (isCounter ? 10 : 5), isCounter ? 235 : 165, { x, y, color: isCounter ? '#ffd54f' : '#fff176', life: 0.56, size: isCounter ? 8.5 : 6.4, drag: 2.2, g: 80, kind: 'star' });

    const label = isCounter ? 'COUNTER!' : (Math.random() > 0.5 ? 'POW!' : 'BAM!');
    emit({
      x: x + (Math.random() - 0.5) * 14,
      y: y - 16,
      vx: (Math.random() - 0.5) * 32,
      vy: isCounter ? -82 : -68,
      drag: 1.8,
      size: isCounter ? 26 : 21,
      life: isCounter ? 0.88 : 0.70,
      color: isCounter ? '#ffd54f' : '#ffeb3b',
      str: label,
      kind: 'text'
    });
  }

  /** Hilarious pink bubblegum splatter burst (24 glossy pink dot + chunk + shockwave particles!). */
  function bubblePop(x, y) {
    shake(5.5, 0.18);
    flash('#ff80ab', 0.20, 0.14);
    emit({ x, y, vx: 0, vy: 0, size: 14, grow: 230, width: 5.5, life: 0.30, color: '#ff4081', coreColor: '#fce4ec', kind: 'shockwave' });
    const pinks = ['#ff80ab', '#ff4081', '#f48fb1', '#fce4ec', '#ec407a'];
    const total = view.calm ? 10 : 24;
    for (let i = 0; i < total; i++) {
      const a = Math.random() * TAU;
      const spd = 75 + Math.random() * 195;
      emit({
        x: x + (Math.random() - 0.5) * 14,
        y: y + (Math.random() - 0.5) * 14,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd - 35,
        g: 310,
        drag: 1.5,
        size: 3.4 + Math.random() * 3.8,
        spin: (Math.random() - 0.5) * 14,
        life: 0.50 + Math.random() * 0.36,
        color: pinks[i % pinks.length],
        kind: i % 2 === 0 ? 'dot' : 'chunk'
      });
    }
  }

  /** Celebratory upward gold/cyan star + spark fountain when earning a dugout buff! */
  function buffSparkle(x, y) {
    flash('#ffd54f', 0.16, 0.16);
    emit({ x, y, vx: 0, vy: 0, size: 10, grow: 215, width: 4.8, life: 0.38, color: '#ffd54f', coreColor: '#80f5ff', kind: 'shockwave' });
    const starCount = view.calm ? 5 : 14;
    const sparkCount = view.calm ? 8 : 22;
    for (let i = 0; i < starCount; i++) {
      const a = -Math.PI * 0.5 + (Math.random() - 0.5) * 1.15;
      const spd = 135 + Math.random() * 175;
      emit({
        x: x + (Math.random() - 0.5) * 28,
        y: y + (Math.random() - 0.5) * 10,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        g: 185,
        drag: 1.1,
        size: 5.5 + Math.random() * 4.0,
        spin: (Math.random() - 0.5) * 10,
        life: 0.65 + Math.random() * 0.45,
        color: i % 2 === 0 ? '#ffd54f' : '#00e5ff',
        kind: 'star'
      });
    }
    for (let i = 0; i < sparkCount; i++) {
      const a = -Math.PI * 0.5 + (Math.random() - 0.5) * 1.35;
      const spd = 155 + Math.random() * 210;
      emit({
        x: x + (Math.random() - 0.5) * 32,
        y: y + (Math.random() - 0.5) * 12,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        g: 210,
        drag: 1.4,
        size: 2.6 + Math.random() * 1.8,
        life: 0.55 + Math.random() * 0.38,
        color: i % 3 === 0 ? '#fff59d' : (i % 3 === 1 ? '#00e5ff' : '#ffd54f'),
        kind: 'spark'
      });
    }
  }

  /** Blazing orange/gold/magenta flame sparks + rising ember ring for HR Derby Fireball streaks. */
  function fireballBurst(x, y) {
    const cx = x !== undefined ? x : 480;
    const cy = y !== undefined ? y : 450;
    shake(8.5, 0.24);
    flash('#ff6d00', 0.24, 0.18);
    flash('#e040fb', 0.14, 0.14);

    // Dual blazing shockwaves (molten orange + hot magenta-gold)
    emit({ x: cx, y: cy, vx: 0, vy: 0, size: 10, grow: 260, width: 6.5, life: 0.38, color: '#ff6d00', coreColor: '#fff59d', kind: 'shockwave' });
    emit({ x: cx, y: cy, vx: 0, vy: 0, size: 6, grow: 190, width: 4.5, life: 0.32, color: '#ff4081', coreColor: '#ffd54f', kind: 'shockwave' });

    // Blazing orange / gold / magenta flame sparks with upward thermal lift
    burst(18, 300, { x: cx, y: cy, vy: -75, color: '#ff6d00', life: 0.56, size: 3.6, drag: 2.0, g: -35, kind: 'spark' });
    burst(14, 260, { x: cx, y: cy, vy: -90, color: '#ffd54f', life: 0.52, size: 3.2, drag: 2.2, g: -25, kind: 'spark' });
    burst(12, 240, { x: cx, y: cy, vy: -60, color: '#ff4081', life: 0.48, size: 3.0, drag: 2.3, g: -15, kind: 'spark' });

    // Rising ember ring expanding outward and floating upward
    const ringCount = view.calm ? 6 : 16;
    const emberCols = ['#ff9100', '#ffd54f', '#ff4081', '#e040fb', '#ffab40'];
    for (let i = 0; i < ringCount; i++) {
      const a = (i / ringCount) * TAU;
      emit({
        x: cx + Math.cos(a) * 14,
        y: cy + Math.sin(a) * 8,
        vx: Math.cos(a) * 118,
        vy: Math.sin(a) * 52 - 110,
        drag: 1.5,
        g: -42,
        size: i % 2 === 0 ? 5.6 : 3.2,
        spin: (Math.random() - 0.5) * 10,
        life: 0.62 + Math.random() * 0.32,
        color: emberCols[i % emberCols.length],
        kind: i % 2 === 0 ? 'star' : 'dot'
      });
    }
  }

  /** Shimmering golden coin burst particles for League rewards & Training Shop upgrades. */
  function coinSparkle(x, y) {
    const cx = x !== undefined ? x : 480;
    const cy = y !== undefined ? y : 270;
    flash('#ffd54f', 0.16, 0.15);

    emit({ x: cx, y: cy, vx: 0, vy: 0, size: 8, grow: 195, width: 4.5, life: 0.34, color: '#ffd54f', coreColor: '#fffde7', kind: 'shockwave' });

    const coinCols = ['#ffd54f', '#ffca28', '#f59e0b', '#fff59d'];
    const coinCount = view.calm ? 8 : 20;
    for (let i = 0; i < coinCount; i++) {
      const a = -Math.PI * 0.5 + (Math.random() - 0.5) * 2.1;
      const spd = 95 + Math.random() * 175;
      emit({
        x: cx + (Math.random() - 0.5) * 20,
        y: cy + (Math.random() - 0.5) * 12,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd - 35,
        g: 270,
        drag: 1.2,
        size: 3.6 + Math.random() * 2.4,
        spin: (Math.random() - 0.5) * 16,
        life: 0.65 + Math.random() * 0.42,
        color: coinCols[i % coinCols.length],
        kind: i % 3 === 0 ? 'dot' : 'chunk'
      });
    }

    burst(view.calm ? 4 : 10, 175, { x: cx, y: cy, vy: -40, color: '#fff59d', life: 0.58, size: 6.4, drag: 2.0, g: 85, kind: 'star' });
    burst(14, 210, { x: cx, y: cy, vy: -30, color: '#ffd740', life: 0.48, size: 2.6, drag: 2.4, g: 110, kind: 'spark' });
  }

  /** Grand multi-color stadium championship fireworks burst for League Titles & big victories. */
  function trophyFireworks(cx, cy) {
    const baseX = cx !== undefined ? cx : 480;
    const baseY = cy !== undefined ? cy : 84;
    flash('#ffd54f', 0.22, 0.20);

    const palettes = [
      ['#ffd54f', '#fff59d', '#ff9100'],
      ['#00e5ff', '#e040fb', '#ffffff'],
      ['#69f0ae', '#ffd740', '#b9f6ca'],
      ['#ff5252', '#ffd54f', '#ff80ab'],
      ['#ffd740', '#00e5ff', '#ffffff']
    ];
    const offsets = [
      { dx: -235, dy: -4,  delay: 0.00 },
      { dx:  235, dy: -8,  delay: 0.16 },
      { dx: -115, dy: -28, delay: 0.34 },
      { dx:  115, dy: -26, delay: 0.50 },
      { dx:    0, dy: -40, delay: 0.72 }
    ];
    const confettiColors = ['#ffd54f', '#00e5ff', '#ff4081', '#69f0ae', '#ffffff', '#ff9100', '#b388ff', '#ff5252'];

    for (let i = 0; i < offsets.length; i++) {
      const o = offsets[i];
      const pal = palettes[i];
      const fx = clamp(baseX + o.dx, 110, 850);
      const fy = clamp(baseY + o.dy, 20, 145);
      const isFinale = i === offsets.length - 1;
      const launch = () => {
        emit({ x: fx, y: fy, vx: 0, vy: 0, size: isFinale ? 10 : 7, grow: isFinale ? 210 : 165, width: isFinale ? 5 : 3.8, life: 0.42, color: pal[0], coreColor: '#ffffff', kind: 'shockwave' });
        burst(isFinale ? 30 : 22, isFinale ? 215 : 180, { x: fx, y: fy, color: pal[0], life: 1.15, size: 3.3, drag: 1.7, g: 90, kind: 'spark' });
        burst(isFinale ? 20 : 14, isFinale ? 175 : 145, { x: fx, y: fy, color: pal[1], life: 1.02, size: 2.8, drag: 1.9, g: 100, kind: 'spark' });
        burst(view.calm ? 3 : (isFinale ? 10 : 6), isFinale ? 145 : 120, { x: fx, y: fy, color: pal[2], life: 0.95, size: isFinale ? 7.2 : 5.8, drag: 1.8, g: 70, kind: 'star' });
        const confCount = view.calm ? 6 : (isFinale ? 22 : 14);
        for (let c = 0; c < confCount; c++) {
          const a = -Math.PI * 0.08 - Math.random() * Math.PI * 0.84;
          const spd = 50 + Math.random() * 130;
          emit({
            x: fx + (Math.random() - 0.5) * 34,
            y: fy + (Math.random() - 0.5) * 18,
            vx: Math.cos(a) * spd,
            vy: Math.sin(a) * spd - 26,
            g: 72,
            drag: 1.15,
            size: 3.8 + Math.random() * 2.4,
            spin: (Math.random() - 0.5) * 11,
            life: 2.4 + Math.random() * 1.2,
            color: confettiColors[(i * 3 + c) % confettiColors.length],
            kind: 'confetti'
          });
        }
      };
      if (o.delay <= 0) launch();
      else scheduled.push({ delay: o.delay, fn: launch });
    }
  }

  function clear() {
    parts = [];
    flashes = [];
    scheduled = [];
    camShake.t = 0;
    camZoom.t = 0;
    camFollow.zoom = 1;
    camFollow.focusX = 480;
    camFollow.focusY = 300;
    camFollow.targetZoom = 1;
    camFollow.targetX = 480;
    camFollow.targetY = 300;
    freezeT = 0;
  }

  root.FX = {
    TAU, view, begin, layer, mem, follow, rnd, lerp, clamp, ease,
    glow, shadow, ink, poly, disc, box, fade, text, bar, vignette,
    emit, burst, particles, clear,
    shake, zoomPulse, hitStop, isFrozen, flash, post, hasKind,
    setCamera, diveSpray, dotLock, laserThrow,
    comicBurst, barrelImpact, solidImpact, fireworks,
    hbpImpact, brawlPunch, bubblePop, buffSparkle,
    fireballBurst, coinSparkle, trophyFireworks
  };
})(window);
