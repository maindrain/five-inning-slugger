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
    const pw = Math.max(1, Math.round((root.innerWidth || (c && c.width) || vw) * ratio));
    const ph = Math.max(1, Math.round((root.innerHeight || (c && c.height) || vh) * ratio));
    if (c && (c.width !== pw || c.height !== ph)) { c.width = pw; c.height = ph; layers.clear(); }
    const now = (typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now()) / 1000;
    const rawDt = Math.min(MAX_FRAME, last ? Math.max(0, now - last) : 0);
    last = now;
    view.dt = rawDt;
    view.t += rawDt;
    view.calm = Boolean(calmQuery && calmQuery.matches);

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
      if (typeof document === 'undefined' || !document.createElement) return null;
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
    if (!r || r <= 0) return;
    const a = ctx.globalAlpha, op = ctx.globalCompositeOperation;
    ctx.globalAlpha = a * (alpha === undefined ? 1 : alpha);
    ctx.globalCompositeOperation = 'lighter';
    let c = glows.get(color);
    if (!c && typeof document !== 'undefined' && document.createElement) {
      c = document.createElement('canvas'); c.width = c.height = 128;
      const g = c.getContext('2d'), gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
      gr.addColorStop(0, color); gr.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
      glows.set(color, c);
    }
    if (c) {
      ctx.drawImage(c, x - r, y - r, r * 2, r * 2);
    } else if (ctx.createRadialGradient) {
      const gr = ctx.createRadialGradient(x, y, 0, x, y, r);
      gr.addColorStop(0, color); gr.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = gr;
      ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
    }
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
    if (!c) return;
    ctx.save(); ctx.globalAlpha = alpha; ctx.drawImage(c, view.x, view.y, view.w, view.h); ctx.restore();
  }

  // ---------- Retro-Modern Graphic-Novel Comic VFX Primitives ----------

  /**
   * Draws a crisp circular Ben-Day comic halftone dot cluster centered at (x, y).
   * Dot radii taper smoothly from center to outer radius `r` in a single batched path.
   */
  function halftone(ctx, x, y, r, color, alpha, step) {
    const radius = Math.max(4, r || 36);
    const sp = Math.max(4, step || 8);
    const maxDotR = sp * 0.36;
    const cols = Math.ceil(radius / sp);
    ctx.save();
    ctx.globalAlpha *= (alpha === undefined ? 0.32 : alpha);
    ctx.fillStyle = color || '#f5a142';
    ctx.beginPath();
    for (let gy = -cols; gy <= cols; gy++) {
      const py = y + gy * sp;
      const stagger = (gy & 1) ? sp * 0.5 : 0;
      for (let gx = -cols; gx <= cols; gx++) {
        const px = x + gx * sp + stagger;
        const d = Math.hypot(px - x, py - y);
        if (d >= radius) continue;
        const t = 1 - d / radius;
        const dr = maxDotR * (0.22 + 0.78 * t);
        if (dr < 0.45) continue;
        ctx.moveTo(px + dr, py);
        ctx.arc(px, py, dr, 0, TAU);
      }
    }
    ctx.fill();
    ctx.restore();
  }

  /**
   * Draws a jagged crackling electric-cyan comic lightning bolt from (x1, y1) to (x2, y2)
   * with neon outer glow, mid electric stroke, and hot white core. Calm-safe under reduced motion.
   */
  function lightningArc(ctx, x1, y1, x2, y2, color, width, segs) {
    const dx = x2 - x1, dy = y2 - y1;
    const dist = Math.hypot(dx, dy);
    if (dist < 2) return;
    const count = Math.max(3, Math.min(12, segs || 6));
    const lw = Math.max(1, width || 2.4);
    const col = color || '#00e5ff';
    const nx = -dy / dist, ny = dx / dist;
    const amp = Math.min(20, dist * 0.16);
    const tick = view.calm ? 1 : Math.floor(view.t * 24);
    const pts = [[x1, y1]];
    for (let i = 1; i < count; i++) {
      const u = i / count;
      const env = Math.sin(u * Math.PI);
      const zig = (i % 2 === 0 ? 1 : -1) * (0.45 + 0.55 * rnd(tick * 13.7 + i * 29.3 + x1 * 0.07 + y2 * 0.05));
      pts.push([
        x1 + dx * u + nx * zig * amp * env,
        y1 + dy * u + ny * zig * amp * env
      ]);
    }
    pts.push([x2, y2]);

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineJoin = 'miter';
    ctx.lineCap = 'round';
    const trace = () => {
      ctx.beginPath();
      ctx.moveTo(pts[0][0], pts[0][1]);
      for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
    };
    // Outer neon aura
    ctx.strokeStyle = col;
    ctx.globalAlpha = 0.42;
    ctx.lineWidth = lw * 2.8;
    trace(); ctx.stroke();
    // Crisp electric body
    ctx.strokeStyle = col;
    ctx.globalAlpha = 0.88;
    ctx.lineWidth = lw * 1.35;
    trace(); ctx.stroke();
    // Hot white comic core
    ctx.strokeStyle = '#ffffff';
    ctx.globalAlpha = 0.96;
    ctx.lineWidth = Math.max(0.8, lw * 0.6);
    trace(); ctx.stroke();
    ctx.restore();
  }

  /**
   * Draws a sharp 4-point metallic glint star matching the sparkling stars on the Slug City SC crest.
   */
  function comicStar(ctx, x, y, r, color) {
    const rad = Math.max(2, r || 8);
    const inner = rad * 0.22;
    const col = color || '#fffbeb';
    ctx.save();
    ctx.translate(x, y);
    if (rad >= 5) glow(ctx, 0, 0, rad * 1.5, col, 0.36);
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const rr = (i % 2 === 0) ? rad : inner;
      const a = -Math.PI * 0.5 + i * (Math.PI * 0.25);
      if (i === 0) ctx.moveTo(Math.cos(a) * rr, Math.sin(a) * rr);
      else ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
    }
    ctx.closePath();
    ctx.fillStyle = col;
    ctx.fill();
    // Hot white needle core
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const rr = (i % 2 === 0) ? rad * 0.58 : inner * 0.6;
      const a = -Math.PI * 0.5 + i * (Math.PI * 0.25);
      if (i === 0) ctx.moveTo(Math.cos(a) * rr, Math.sin(a) * rr);
      else ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
    }
    ctx.closePath();
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.restore();
  }

  /**
   * Emits stylized comic flame licks & fiery orange-gold embers at (x, y).
   * Respects prefers-reduced-motion.
   */
  function flameSparks(ctx, x, y, count) {
    // Supports both FX.flameSparks(ctx, x, y, count) and FX.flameSparks(x, y, count)
    let px = x, py = y, n = count;
    if (typeof ctx === 'number') { n = y; py = x; px = ctx; }
    const total = view.calm ? Math.max(3, Math.ceil((n || 10) / 3)) : (n || 10);
    const flameCols = ['#f97316', '#fb923c', '#dc2626', '#fde047', '#f59e0b'];
    for (let i = 0; i < total; i++) {
      const a = (i / total) * TAU + (Math.random() - 0.5) * 0.45;
      const spd = 110 + Math.random() * 195;
      emit({
        x: px + Math.cos(a) * 6,
        y: py + Math.sin(a) * 6,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd - 35,
        g: -30,
        drag: 2.6,
        size: 6.5 + Math.random() * 6.0,
        rot: a,
        spin: 0,
        life: 0.30 + Math.random() * 0.22,
        color: flameCols[i % flameCols.length],
        kind: 'flame'
      });
    }
    // Fiery comic embers
    burst(Math.ceil(total * 0.7), 240, {
      x: px, y: py, vy: -45, color: '#fb923c', life: 0.48, size: 2.8, drag: 2.2, g: 80, kind: 'spark'
    });
  }

  /**
   * Draws the signature Retro-Modern Slug City concentric gold & electric-cyan diamond crest
   * with chamfered metallic bevel, inner twilight navy badge, subtle halftone sheen, and corner rivets.
   */
  function diamondCrest(ctx, cx, cy, r, t) {
    const rad = Math.max(10, r || 36);
    const time = t !== undefined ? t : view.t;
    const pulse = view.calm ? 0.85 : (0.72 + 0.28 * Math.sin(time * 4.2));
    ctx.save();
    ctx.translate(cx, cy);

    // Subtle electric-cyan outer halo
    glow(ctx, 0, 0, rad * 1.45, '#00e5ff', 0.24 * pulse);

    // Outer electric-cyan neon diamond rim
    poly(ctx, [0, -rad * 1.08, rad * 1.08, 0, 0, rad * 1.08, -rad * 1.08, 0]);
    ctx.strokeStyle = '#00e5ff';
    ctx.lineWidth = Math.max(1.5, rad * 0.065);
    ctx.stroke();

    // Metallic cream-to-gold primary diamond bezel with crisp graphic-novel ink contour
    poly(ctx, [0, -rad, rad, 0, 0, rad, -rad, 0]);
    ink(ctx, fade(ctx, -rad * 0.5, -rad, rad * 0.5, rad, ['#fffbeb', '#fde047', '#f59e0b', '#9a5a08']), Math.max(1.8, rad * 0.07), '#080d1a');

    // Inner twilight navy diamond core
    const ir = rad * 0.76;
    poly(ctx, [0, -ir, ir, 0, 0, ir, -ir, 0]);
    ink(ctx, fade(ctx, 0, -ir, 0, ir, ['#1b2d56', '#101c38', '#091124']), Math.max(1.4, rad * 0.05), '#080d1a');

    // Clipped inner warm sunset halftone + cyan hairline diamond
    ctx.save();
    poly(ctx, [0, -ir, ir, 0, 0, ir, -ir, 0]);
    ctx.clip();
    halftone(ctx, 0, ir * 0.22, ir * 0.92, '#f5a142', 0.22, Math.max(4, rad * 0.16));
    const hr = ir * 0.84;
    poly(ctx, [0, -hr, hr, 0, 0, hr, -hr, 0]);
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.55)';
    ctx.lineWidth = Math.max(1, rad * 0.032);
    ctx.stroke();
    ctx.restore();

    // 4 crisp metallic corner rivets on diamond points
    const rv = rad * 0.88;
    const rivetR = Math.max(1.3, rad * 0.055);
    for (const [rx, ry] of [[0, -rv], [rv, 0], [0, rv], [-rv, 0]]) {
      disc(ctx, rx, ry, rivetR);
      ink(ctx, '#fffbeb', Math.max(0.8, rad * 0.025), '#080d1a');
    }

    // Crisp SC varsity monogram inside crest when large enough
    if (rad >= 22) {
      text(ctx, 'SC', 0, rad * 0.04, {
        size: rad * 0.72,
        weight: 900,
        color: fade(ctx, 0, -rad * 0.36, 0, rad * 0.36, ['#fffbeb', '#fde047', '#f59e0b']),
        line: '#080d1a',
        width: Math.max(2.2, rad * 0.12)
      });
    }

    // Sparkling 4-point metallic corner glint star
    const gScale = view.calm ? 0.85 : (0.72 + 0.28 * Math.sin(time * 5.6 + 1.2));
    comicStar(ctx, rad * 0.42, -rad * 0.46, Math.max(3.5, rad * 0.24) * gScale, '#fffbeb');
    ctx.restore();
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
    if (bloom) {
      ctx.globalCompositeOperation = 'lighter';
      ctx.drawImage(bloom, view.x, view.y, view.w, 120);
    }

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

  /** Draws a detailed metallic-gold retro-modern comic baseball bat for HR bat-flip VFX. */
  function drawFlipBat(ctx, scale) {
    const s = scale || 1;
    ctx.scale(s, s);
    // Dual golden & electric-cyan motion spin arcs around flipping bat
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.strokeStyle = 'rgba(253, 224, 71, 0.42)';
    ctx.lineWidth = 4.2;
    ctx.beginPath();
    ctx.arc(0, 0, 27, -0.75, 0.75);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(0, 229, 255, 0.34)';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.arc(0, 0, 31, 2.35, 3.65);
    ctx.stroke();
    ctx.restore();

    // Handle & tapered metallic cream-to-gold barrel centered around COM
    poly(ctx, [-27, -2.8, -24, -2.8, -23, -1.8, -6, -2.2, 16, -5.2, 26, -5.6, 29, -3.6, 29, 3.6, 26, 5.6, 16, 5.2, -6, 2.2, -23, 1.8, -24, 2.8, -27, 2.8]);
    ink(ctx, fade(ctx, 0, -5.5, 0, 5.5, ['#fffbeb', '#fde047', '#f59e0b', '#9a5a08']), 1.8, '#080d1a');

    // Grip tape wrap on handle
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(-23.5, -2.1, 15, 4.2);
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.42)';
    ctx.lineWidth = 0.9;
    for (let gx = -21; gx <= -10; gx += 3.2) {
      ctx.beginPath(); ctx.moveTo(gx, -2); ctx.lineTo(gx + 1.8, 2); ctx.stroke();
    }
    // Bright comic specular highlight along top barrel
    ctx.strokeStyle = 'rgba(255, 254, 245, 0.85)';
    ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(-2, -2.0); ctx.lineTo(25, -3.8); ctx.stroke();
    // Electric-cyan brand ring & 4-point glint star near sweet spot
    ctx.fillStyle = '#00e5ff';
    ctx.fillRect(6, -3.8, 3, 7.6);
    comicStar(ctx, 21, -3.4, 5.5, '#fffbeb');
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

      } else if (p.kind === 'flame') {
        // Stylized comic flame lick silhouette with crisp #080d1a ink outline & hot golden core
        ctx.globalAlpha = Math.min(1, f * 2.2);
        ctx.translate(p.x, p.y);
        const dirAng = Math.atan2(p.vy || -1, p.vx || 0);
        ctx.rotate(dirAng);
        const len = size * (1.25 + f * 0.9);
        const hw = Math.max(2, size * 0.48 * (0.45 + 0.55 * f));
        ctx.beginPath();
        ctx.moveTo(-len * 0.35, 0);
        ctx.quadraticCurveTo(0, -hw * 1.25, len, 0);
        ctx.quadraticCurveTo(0, hw * 1.25, -len * 0.35, 0);
        ctx.closePath();
        ink(ctx, p.color || '#f97316', 1.4, '#080d1a');
        ctx.beginPath();
        ctx.moveTo(-len * 0.16, 0);
        ctx.quadraticCurveTo(len * 0.12, -hw * 0.58, len * 0.58, 0);
        ctx.quadraticCurveTo(len * 0.12, hw * 0.58, -len * 0.16, 0);
        ctx.closePath();
        ctx.fillStyle = '#fffbeb';
        ctx.fill();

      } else if (p.kind === 'glint') {
        // Crisp 4-point metallic comic glint star particle
        ctx.globalAlpha = Math.min(1, f * 1.8);
        comicStar(ctx, p.x, p.y, size * (0.45 + f * 0.7), p.color || '#fffbeb');

      } else if (p.kind === 'halftoneRing') {
        // Expanding Ben-Day comic halftone sunburst disc
        halftone(ctx, p.x, p.y, size, p.color || '#f5a142', f * (p.alpha || 0.44), p.step || 8);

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
   * Retro-Modern Graphic-Novel BARRELED! impact preset (matching cover.jpg & icon.png):
   * camera shake, punch zoom, hit-stop, halftone sunburst ring, fiery comic flame spikes,
   * crackling electric-cyan lightning bolts, 4-point metallic star glints, dual shockwaves,
   * comic starburst + speed-lines, and an iconic spinning metallic gold bat flip on HRs!
   */
  function barrelImpact(x, y, isHR) {
    shake(isHR ? 14 : 10, isHR ? 0.36 : 0.28);
    zoomPulse(isHR ? 1.055 : 1.045, isHR ? 0.34 : 0.26, x, y);
    hitStop(isHR ? 0.085 : 0.06);
    flash('#fde047', isHR ? 0.32 : 0.22, 0.20);
    flash('#00e5ff', isHR ? 0.22 : 0.15, 0.16);

    // Expanding Ben-Day comic halftone sunburst backdrop
    emit({
      x, y, vx: 0, vy: 0,
      size: isHR ? 24 : 18, grow: isHR ? 225 : 175,
      step: 8, alpha: 0.48, life: 0.36,
      color: isHR ? '#f97316' : '#38bdf8',
      kind: 'halftoneRing'
    });

    comicBurst(x, y, isHR ? '#f97316' : '#fde047', isHR ? 14 : 10);

    // Fiery comic flame licks & embers bursting from the sweet spot!
    flameSparks(x, y, isHR ? 14 : 9);

    // Expanding golden & electric-cyan shockwaves
    emit({ x, y, vx: 0, vy: 0, size: 12, grow: isHR ? 330 : 255, width: 7, life: 0.42, color: '#fde047', coreColor: '#fffbeb', kind: 'shockwave' });
    emit({ x, y, vx: 0, vy: 0, size: 8, grow: isHR ? 235 : 185, width: 5, life: 0.34, color: '#00e5ff', coreColor: '#e0f7fa', kind: 'shockwave' });

    // Crackling electric-cyan & gold comic lightning bolts radiating outward
    const boltCount = view.calm ? 3 : (isHR ? 8 : 6);
    const boltColors = ['#00e5ff', '#38bdf8', '#fde047', '#00e5ff', '#80f5ff', '#fb923c', '#00e5ff', '#fde047'];
    for (let i = 0; i < boltCount; i++) {
      const baseA = (i / boltCount) * TAU + (Math.random() - 0.5) * 0.38;
      emit({
        x: x + Math.cos(baseA) * 6,
        y: y + Math.sin(baseA) * 6,
        vx: Math.cos(baseA) * 48,
        vy: Math.sin(baseA) * 48,
        angle: baseA,
        len: (isHR ? 74 : 56) + Math.random() * 28,
        jitter: 15,
        size: 3.1,
        life: 0.32 + Math.random() * 0.12,
        color: boltColors[i % boltColors.length],
        kind: 'bolt'
      });
    }

    // Glowing fiery gold + electric-cyan sparks
    burst(18, isHR ? 360 : 290, { x, y, color: '#fde047', life: 0.56, size: 3.6, drag: 2.2, g: 135, kind: 'spark' });
    burst(16, isHR ? 330 : 260, { x, y, color: '#00e5ff', life: 0.50, size: 3.0, drag: 2.5, g: 90, kind: 'spark' });

    // 4-point metallic glint stars + 5-point burst stars
    burst(view.calm ? 3 : (isHR ? 10 : 7), isHR ? 255 : 195, { x, y, color: '#fffbeb', life: 0.62, size: 9.5, drag: 2.2, g: 80, kind: 'glint' });
    burst(view.calm ? 2 : 5, isHR ? 220 : 175, { x, y, color: '#fde047', life: 0.58, size: 6.8, drag: 2.1, g: 100, kind: 'star' });

    // Dramatic spinning metallic gold bat flip on Barreled Home Runs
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

  /** Retro-modern blazing comic flame licks, halftone sunburst, electric lightning & rising embers for HR Derby Fireball streaks. */
  function fireballBurst(x, y) {
    const cx = x !== undefined ? x : 480;
    const cy = y !== undefined ? y : 450;
    shake(9.5, 0.26);
    flash('#f97316', 0.26, 0.18);
    flash('#00e5ff', 0.16, 0.14);

    // Expanding comic halftone fire ring
    emit({
      x: cx, y: cy, vx: 0, vy: 0,
      size: 20, grow: 210, step: 8, alpha: 0.46, life: 0.36,
      color: '#f97316', kind: 'halftoneRing'
    });

    // Stylized comic flame licks + fiery sparks
    flameSparks(cx, cy, 14);

    // Dual blazing shockwaves (molten orange-gold + electric cyan accent)
    emit({ x: cx, y: cy, vx: 0, vy: 0, size: 10, grow: 270, width: 6.5, life: 0.38, color: '#f97316', coreColor: '#fffbeb', kind: 'shockwave' });
    emit({ x: cx, y: cy, vx: 0, vy: 0, size: 6, grow: 195, width: 4.5, life: 0.32, color: '#00e5ff', coreColor: '#fde047', kind: 'shockwave' });

    // Crackling cyan & fiery gold lightning bolts
    const boltCount = view.calm ? 2 : 5;
    for (let i = 0; i < boltCount; i++) {
      const a = (i / boltCount) * TAU + (Math.random() - 0.5) * 0.45;
      emit({
        x: cx + Math.cos(a) * 6, y: cy + Math.sin(a) * 6,
        vx: Math.cos(a) * 42, vy: Math.sin(a) * 42 - 18,
        angle: a, len: 54 + Math.random() * 24, jitter: 13,
        size: 2.8, life: 0.28 + Math.random() * 0.10,
        color: i % 2 === 0 ? '#00e5ff' : '#fde047',
        kind: 'bolt'
      });
    }

    // Blazing orange / gold / crimson flame sparks with upward thermal lift
    burst(16, 300, { x: cx, y: cy, vy: -75, color: '#f97316', life: 0.56, size: 3.6, drag: 2.0, g: -35, kind: 'spark' });
    burst(12, 260, { x: cx, y: cy, vy: -90, color: '#fde047', life: 0.52, size: 3.2, drag: 2.2, g: -25, kind: 'spark' });
    burst(view.calm ? 3 : 8, 220, { x: cx, y: cy, vy: -65, color: '#fffbeb', life: 0.56, size: 8.5, drag: 2.3, g: -20, kind: 'glint' });

    // Rising ember ring expanding outward and floating upward
    const ringCount = view.calm ? 6 : 14;
    const emberCols = ['#fb923c', '#fde047', '#dc2626', '#00e5ff', '#f59e0b'];
    for (let i = 0; i < ringCount; i++) {
      const a = (i / ringCount) * TAU;
      emit({
        x: cx + Math.cos(a) * 14,
        y: cy + Math.sin(a) * 8,
        vx: Math.cos(a) * 118,
        vy: Math.sin(a) * 52 - 110,
        drag: 1.5,
        g: -42,
        size: i % 2 === 0 ? 6.2 : 3.2,
        spin: (Math.random() - 0.5) * 10,
        life: 0.62 + Math.random() * 0.32,
        color: emberCols[i % emberCols.length],
        kind: i % 2 === 0 ? 'glint' : 'dot'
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
    halftone, lightningArc, comicStar, flameSparks, diamondCrest,
    emit, burst, particles, clear,
    shake, zoomPulse, hitStop, isFrozen, flash, post, hasKind,
    setCamera, diveSpray, dotLock, laserThrow,
    comicBurst, barrelImpact, solidImpact, fireworks,
    hbpImpact, brawlPunch, bubblePop, buffSparkle,
    fireballBurst, coinSparkle, trophyFireworks
  };
})(typeof window !== 'undefined' ? window : globalThis);
