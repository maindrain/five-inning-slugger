/* render.js — Top-notch arcade baseball canvas renderer for "Five Inning Slugger".
   Pure rendering & hit-test layer: reads (ctx, view, s, ui) and draws a vibrant
   dusk-to-night ballpark with volumetric floodlights, live animated jumbotron,
   cheering crowd, 7-man defense, articulated pitcher/batter/catcher/umpire,
   animated baserunners, 2D strike zone & live PCI reticle, 3D batted-ball arcs,
   ESPN-caliber broadcast HUD, Statcast telemetry, heckle bubbles, title screen,
   and full box-score Game Over screen. Decoupled from DOM input & audio. */
(function (root) {
  "use strict";

  const SW = 960, SH = 600;
  const PLATE = { x: 480, y: 520 };
  const MOUND = { x: 480, y: 318 };
  const BASES = [[700, 392], [480, 262], [260, 392]]; // 1B, 2B, 3B
  const SZ = { cx: 480, cy: 462, w: 112, h: 122 };    // 2D strike zone over plate
  const GLOVE = { x: 630, y: 250 };
  const FONT = "'Trebuchet MS','Segoe UI',system-ui,sans-serif";
  const INK = "#09101f";

  const YOU = ["#1d63dc", "#f1f5f9", "#0e3b8c", "#60a5fa"]; // shirt, pants, cap, accent
  const CPU = ["#d62839", "#f1f5f9", "#8c1320", "#ff758f"];

  const FIELDERS = [
    { role: "1B", x: 682, y: 368, s: 0.90 },
    { role: "2B", x: 576, y: 294, s: 0.78 },
    { role: "SS", x: 384, y: 294, s: 0.78 },
    { role: "3B", x: 278, y: 368, s: 0.90 },
    { role: "LF", x: 204, y: 266, s: 0.68 },
    { role: "CF", x: 480, y: 250, s: 0.66 },
    { role: "RF", x: 756, y: 266, s: 0.68 }
  ];

  const PITCH_COLORS = {
    fastball: "#ff5252",
    "4-seam": "#ff5252",
    sinker: "#ffab40",
    slider: "#40c4ff",
    curve: "#b388ff",
    curveball: "#b388ff",
    changeup: "#69f0ae"
  };

  const ARSENAL = [
    { id: "pitch_fastball", key: "fastball", num: "1", label: "4-SEAM", sub: "96 MPH · RISE",  color: "#ff5252", bx: 0.04,  by: -0.14 },
    { id: "pitch_sinker",   key: "sinker",   num: "2", label: "SINKER", sub: "93 MPH · DROP",  color: "#ffab40", bx: -0.22, by: 0.34 },
    { id: "pitch_slider",   key: "slider",   num: "3", label: "SLIDER", sub: "86 MPH · SWEEP", color: "#40c4ff", bx: 0.42,  by: 0.16 },
    { id: "pitch_curve",    key: "curve",    num: "4", label: "CURVE",  sub: "78 MPH · 12-6",  color: "#b388ff", bx: 0.14,  by: 0.56 },
    { id: "pitch_changeup", key: "changeup", num: "5", label: "CHANGE", sub: "82 MPH · FADE",  color: "#69f0ae", bx: -0.24, by: 0.28 }
  ];

  const BP_FILTERS = [
    { id: "filter_all", key: "all", label: "ALL" },
    { id: "filter_fastball", key: "fastball", label: "4-SM" },
    { id: "filter_sinker", key: "sinker", label: "SINK" },
    { id: "filter_slider", key: "slider", label: "SLDR" },
    { id: "filter_curve", key: "curve", label: "CURV" },
    { id: "filter_changeup", key: "changeup", label: "CHNG" }
  ];

  let canvasEl = null;
  let buttons = [];
  const look = {
    fireworksKey: null,
    batFlipKey: null,
    winConfettiKey: null,
    dotLockKey: null,
    diveKey: null,
    laserKey: null,
    catcherGx: PLATE.x + 14,
    catcherGy: PLATE.y + 38,
    trailEmitT: 0,
    stealDustT: 0
  };

  function getData() {
    return root.GF_DATA || {
      innings: 5,
      subtitle: "Arcade Baseball",
      swing: { strikeZone: 0.78, windowGood: 0.14, windowPerfect: 0.055 }
    };
  }

  function pitchColor(pType) {
    if (!pType) return "#90caf9";
    if (pType.color) return pType.color;
    const key = String(pType.id || pType.key || pType.label || "").toLowerCase();
    for (const k in PITCH_COLORS) {
      if (key.indexOf(k) !== -1) return PITCH_COLORS[k];
    }
    return "#64b5f6";
  }

  // ---------- Phase 3: Team Palettes, Bat Finishes & Player Appearance ----------

  const DEFAULT_TEAM_PALETTES = [
    { name: "ROYAL",   colors: ["#1d63dc", "#f1f5f9", "#0e3b8c", "#60a5fa"] },
    { name: "EMERALD", colors: ["#16a34a", "#f8fafc", "#0f5132", "#4ade80"] },
    { name: "SUNSET",  colors: ["#ea580c", "#f8fafc", "#9a3412", "#fdba74"] },
    { name: "PURPLE",  colors: ["#7c3aed", "#f8fafc", "#4c1d95", "#c4b5fd"] },
    { name: "TEAL",    colors: ["#0891b2", "#f8fafc", "#164e63", "#67e8f9"] },
    { name: "GOLD",    colors: ["#d97706", "#fefce8", "#78350f", "#fde047"] },
    { name: "CRIMSON", colors: ["#dc2626", "#f8fafc", "#7f1d1d", "#fca5a5"] },
    { name: "ONYX",    colors: ["#1e293b", "#f1f5f9", "#020617", "#38bdf8"] }
  ];

  const DEFAULT_SKIN_TONES = ["#fde2c8", "#f1c9a5", "#d8a478", "#b97f52", "#8d5524", "#5c3317"];

  const BAT_FINISHES = {
    ash:           { label: "ASH WOOD",      grad: ["#f5d38c", "#d89c40", "#9c671e"], stroke: "#543412", grip: "#1e293b", sheen: "rgba(255,252,235,0.52)", shimmer: null },
    maple_black:   { label: "BLACK MAPLE",   grad: ["#4b5563", "#1f2937", "#0b0f19"], stroke: "#030712", grip: "#b91c1c", sheen: "rgba(255,255,255,0.40)", shimmer: null },
    gold_slugger:  { label: "GOLD SLUGGER",  grad: ["#fff8c4", "#ffd54f", "#b87400"], stroke: "#6d4300", grip: "#111827", sheen: "rgba(255,255,255,0.88)", shimmer: "#ffd54f" },
    electric_cyan: { label: "ELECTRIC CYAN", grad: ["#b2fef7", "#00e5ff", "#006064"], stroke: "#00363a", grip: "#0f172a", sheen: "rgba(224,255,255,0.92)", shimmer: "#00e5ff" }
  };

  function getRoster(s, ui) {
    if (s && s.roster) return s.roster;
    if (ui && ui.roster) return ui.roster;
    if (root.GF_ROSTER && typeof root.GF_ROSTER.load === "function") {
      try { return root.GF_ROSTER.load(); } catch (_) {}
    }
    return null;
  }

  function normalizePaletteEntry(entry) {
    if (!entry) return null;
    if (Array.isArray(entry) && entry.length >= 3) {
      return [entry[0], entry[1] || "#f1f5f9", entry[2], entry[3] || entry[0]];
    }
    if (typeof entry === "object") {
      if (Array.isArray(entry.colors) && entry.colors.length >= 3) {
        return [entry.colors[0], entry.colors[1] || "#f1f5f9", entry.colors[2], entry.colors[3] || entry.accent || entry.colors[0]];
      }
      if (entry.primary || entry.shirt || entry.main) {
        return [
          entry.primary || entry.shirt || entry.main,
          entry.pants || entry.secondary || "#f1f5f9",
          entry.cap || entry.dark || entry.primary || entry.shirt || YOU[2],
          entry.accent || entry.trim || entry.light || entry.primary || YOU[3]
        ];
      }
    }
    return null;
  }

  function getTeamPaletteList() {
    const D = getData();
    const src = D && D.customizer && (D.customizer.teamColors || D.customizer.palettes || D.customizer.colors);
    if (Array.isArray(src) && src.length >= 4) {
      return src.map((item, i) => ({
        name: (item && item.name) || (DEFAULT_TEAM_PALETTES[i] && DEFAULT_TEAM_PALETTES[i].name) || ("TEAM " + (i + 1)),
        colors: normalizePaletteEntry(item) || (DEFAULT_TEAM_PALETTES[i % DEFAULT_TEAM_PALETTES.length].colors)
      }));
    }
    return DEFAULT_TEAM_PALETTES;
  }

  function getTeamColors(s, ui) {
    const roster = getRoster(s, ui);
    if (roster && root.GF_ROSTER && typeof root.GF_ROSTER.getTeamPalette === "function") {
      try {
        const pal = normalizePaletteEntry(root.GF_ROSTER.getTeamPalette(roster));
        if (pal) return pal;
      } catch (_) {}
    }
    if (roster) {
      const idx = roster.teamColorIdx !== undefined ? roster.teamColorIdx
        : (roster.colorIdx !== undefined ? roster.colorIdx
        : (roster.paletteIdx !== undefined ? roster.paletteIdx : -1));
      if (idx >= 0) {
        const list = getTeamPaletteList();
        const item = list[idx % list.length];
        if (item && item.colors) return item.colors;
      }
      if (roster.teamColor && typeof roster.teamColor === "string") {
        const list = getTeamPaletteList();
        const found = list.find(p => p.colors[0].toLowerCase() === roster.teamColor.toLowerCase());
        if (found) return found.colors;
        return [roster.teamColor, "#f1f5f9", roster.teamCap || "#0f172a", roster.teamAccent || roster.teamColor];
      }
    }
    return YOU;
  }

  // ---------- Phase 4: Ballparks, Rival Colors & Team Labels ----------

  const DEFAULT_BALLPARKS = [
    {
      id: "slug_city", name: "SLUG CITY PARK", subtitle: "Classic Dusk Broadcast",
      wallMul: 1.0, windX: 0.0, windLabel: "CALM", turfMul: 1.0, dims: [330, 405, 330], unlockCost: 0,
      skyTop: "#0e1530", skyMid: "#1e2e5c", skyBot: "#d96b43", wallColor: "#14532d", accent: "#ffd54f"
    },
    {
      id: "sandlot", name: "SUNSET SANDLOT", subtitle: "Short Porch · Hitter's Haven",
      wallMul: 0.90, windX: 0.14, windLabel: "OUT 11 MPH", turfMul: 1.05, dims: [312, 390, 308], unlockCost: 0,
      skyTop: "#2c1230", skyMid: "#8c2d3d", skyBot: "#ff9e44", wallColor: "#7c2d12", accent: "#fb923c"
    },
    {
      id: "harbor", name: "HARBOR BAY PIER", subtitle: "Deep Alleys · Ocean Crosswind",
      wallMul: 1.08, windX: -0.12, windLabel: "CROSS 14 MPH", turfMul: 0.96, dims: [342, 418, 336], unlockCost: 150,
      skyTop: "#071a2f", skyMid: "#0d3b66", skyBot: "#38bdf8", wallColor: "#0f3d56", accent: "#38bdf8"
    },
    {
      id: "dome", name: "NEON SKYLINE DOME", subtitle: "Fast Turf · Indoor Cyber Arena",
      wallMul: 0.97, windX: 0.0, windLabel: "DOME (0 MPH)", turfMul: 1.14, dims: [326, 402, 326], unlockCost: 250,
      skyTop: "#090418", skyMid: "#1d0f40", skyBot: "#6d28d9", wallColor: "#1e1b4b", accent: "#e879f9"
    }
  ];

  function getBallparkList() {
    const D = getData();
    return (D && Array.isArray(D.ballparks) && D.ballparks.length) ? D.ballparks : DEFAULT_BALLPARKS;
  }

  function getBallparkById(id) {
    const list = getBallparkList();
    if (id) {
      const found = list.find(p => p.id === id);
      if (found) return found;
    }
    return list[0] || DEFAULT_BALLPARKS[0];
  }

  function getBallpark(s, ui) {
    // Live preview selected park behind Match Setup screen
    if (ui && ui.screen === "setup" && ui.setup && ui.setup.ballpark) {
      return getBallparkById(ui.setup.ballpark);
    }
    if (s && s.ballpark && typeof s.ballpark === "object" && s.ballpark.id) {
      return s.ballpark;
    }
    if (s && typeof s.ballpark === "string") {
      return getBallparkById(s.ballpark);
    }
    return getBallparkById("slug_city");
  }

  function getOpponentColors(s, ui) {
    if (s && s.rivalTeam && Array.isArray(s.rivalTeam.colors) && s.rivalTeam.colors.length >= 3) {
      const c = s.rivalTeam.colors;
      return [c[0], c[1] || "#f1f5f9", c[2] || c[0], c[3] || c[0]];
    }
    return CPU;
  }

  function getTeamLabel(s, idx) {
    if (s && s.isMultiplayer) {
      const nm = s.teamNames && s.teamNames[idx];
      return String(nm || (idx === 0 ? "P1" : "P2")).toUpperCase().slice(0, 6);
    }
    if (idx === 0) return "YOU";
    if (s && s.rivalTeam && s.rivalTeam.short) return String(s.rivalTeam.short).toUpperCase().slice(0, 5);
    return "CPU";
  }

  function isParkUnlocked(parkId, ui) {
    const park = getBallparkById(parkId);
    if (!park || (Number(park.unlockCost) || 0) <= 0) return true;
    const lg = ui && ui.league ? ui.league : (root.GF_LEAGUE && root.GF_LEAGUE.load ? root.GF_LEAGUE.load() : null);
    if (!lg || !Array.isArray(lg.unlockedParks)) return false;
    return lg.unlockedParks.includes(parkId);
  }

  function getBatColors(s, ui, batStyleOverride) {
    const roster = getRoster(s, ui);
    const raw = batStyleOverride
      || (s && s.currentBatter && s.currentBatter.batStyle)
      || (roster && roster.batStyle)
      || "ash";
    const key = String(raw).toLowerCase();
    return BAT_FINISHES[key] || BAT_FINISHES.ash;
  }

  function getSkinToneList() {
    const D = getData();
    const src = D && D.customizer && D.customizer.skinTones;
    if (Array.isArray(src) && src.length > 0) {
      return src.map((x, i) => (typeof x === "string" ? x : (x && (x.hex || x.color)) || DEFAULT_SKIN_TONES[i % DEFAULT_SKIN_TONES.length]));
    }
    return DEFAULT_SKIN_TONES;
  }

  function getSkinColor(skinIdx) {
    if (typeof skinIdx === "string" && skinIdx.charAt(0) === "#") return skinIdx;
    const tones = getSkinToneList();
    const idx = Number.isFinite(Number(skinIdx)) ? Math.max(0, Math.min(tones.length - 1, Number(skinIdx) | 0)) : 1;
    return tones[idx] || "#f1c9a5";
  }

  function getAppearance(entity) {
    if (!entity || typeof entity !== "object") return null;
    const src = (entity.appearance && typeof entity.appearance === "object") ? entity.appearance : entity;
    return {
      skin: src.skin !== undefined ? src.skin : (entity.skin !== undefined ? entity.skin : 1),
      facialHair: String(src.facialHair || entity.facialHair || "none").toLowerCase(),
      eyewear: String(src.eyewear || entity.eyewear || "none").toLowerCase(),
      stance: String(src.stance || entity.stance || "balanced").toLowerCase()
    };
  }

  function computeOVR(player) {
    if (!player) return 75;
    if (player.ovr !== undefined) return Math.round(player.ovr);
    const c = player.contact !== undefined ? player.contact : (player.stats && player.stats.contact) || 75;
    const p = player.power !== undefined ? player.power : (player.stats && player.stats.power) || 75;
    const e = player.eye !== undefined ? player.eye : (player.stats && player.stats.eye) || 75;
    const sp = player.speed !== undefined ? player.speed : (player.stats && player.stats.speed) || 75;
    return Math.round((c * 0.30 + p * 0.32 + e * 0.20 + sp * 0.18));
  }

  /**
   * Renders facial hair (goatee, mustache, beard) & eyewear (shades, eyeblack)
   * onto a character head centered at (cx, cy) with radius r.
   * facingDir: 0 = front-facing (pitcher/bubblegum), +1 = facing right (batter/brawler).
   */
  function drawFacialDetails(ctx, cx, cy, r, appearance, facingDir) {
    if (!appearance) return;
    const hair = String(appearance.facialHair || "none").toLowerCase();
    const eye = String(appearance.eyewear || "none").toLowerCase();
    const dir = facingDir || 0;
    const fx = cx + dir * r * 0.30; // shifted slightly toward facing edge for 3/4 profile
    const eyeY = cy - r * 0.14;
    const mouthY = cy + r * 0.36;

    ctx.save();
    // 1. Facial Hair (rendered cleanly over lower jaw/mouth)
    if (hair === "beard") {
      ctx.fillStyle = "#2b1d14";
      ctx.strokeStyle = "#160e09";
      ctx.lineWidth = Math.max(0.8, r * 0.08);
      ctx.beginPath();
      if (dir === 0) {
        ctx.arc(cx, cy + r * 0.12, r * 0.94, 0.12, Math.PI - 0.12);
        ctx.quadraticCurveTo(cx, cy + r * 0.42, cx + r * 0.92, cy + r * 0.22);
      } else {
        ctx.moveTo(cx - r * 0.18, cy + r * 0.10);
        ctx.quadraticCurveTo(cx + r * 0.30, cy + r * 0.30, cx + r * 0.92, cy + r * 0.15);
        ctx.quadraticCurveTo(cx + r * 1.02, cy + r * 0.96, cx + r * 0.22, cy + r * 1.05);
        ctx.quadraticCurveTo(cx - r * 0.34, cy + r * 0.88, cx - r * 0.18, cy + r * 0.10);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    } else if (hair === "goatee") {
      // Crisp sculpted chin goatee (Jarodactyl's signature!)
      ctx.fillStyle = "#261911";
      ctx.strokeStyle = "#120b07";
      ctx.lineWidth = Math.max(0.7, r * 0.07);
      if (dir === 0) {
        // Neat mustache bridge + sculpted chin patch
        FX.disc(ctx, cx, mouthY + r * 0.26, r * 0.34, r * 0.40);
        ctx.fill(); ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(cx - r * 0.32, mouthY - r * 0.04);
        ctx.quadraticCurveTo(cx, mouthY - r * 0.18, cx + r * 0.32, mouthY - r * 0.04);
        ctx.lineWidth = Math.max(1.4, r * 0.16);
        ctx.strokeStyle = "#261911";
        ctx.stroke();
      } else {
        // 3/4 profile crisp goatee wrapping mouth & chin
        ctx.beginPath();
        ctx.moveTo(fx - r * 0.10, mouthY - r * 0.04);
        ctx.quadraticCurveTo(fx + r * 0.28, mouthY - r * 0.16, fx + r * 0.56, mouthY + r * 0.02);
        ctx.quadraticCurveTo(fx + r * 0.54, cy + r * 0.98, fx + r * 0.12, cy + r * 0.98);
        ctx.quadraticCurveTo(fx - r * 0.16, cy + r * 0.72, fx - r * 0.10, mouthY - r * 0.04);
        ctx.closePath();
        ctx.fill(); ctx.stroke();
      }
    } else if (hair === "mustache") {
      // Classic bold handlebar / slugger stache
      ctx.strokeStyle = "#261911";
      ctx.lineCap = "round";
      ctx.lineWidth = Math.max(1.6, r * 0.22);
      ctx.beginPath();
      if (dir === 0) {
        ctx.moveTo(cx - r * 0.46, mouthY + r * 0.04);
        ctx.quadraticCurveTo(cx - r * 0.20, mouthY - r * 0.16, cx, mouthY - r * 0.02);
        ctx.quadraticCurveTo(cx + r * 0.20, mouthY - r * 0.16, cx + r * 0.46, mouthY + r * 0.04);
      } else {
        ctx.moveTo(fx - r * 0.22, mouthY + r * 0.05);
        ctx.quadraticCurveTo(fx + r * 0.16, mouthY - r * 0.16, fx + r * 0.58, mouthY + r * 0.04);
      }
      ctx.stroke();
    }

    // 2. Eyewear (Shades or Classic Eye-Black)
    if (eye === "shades") {
      // Cool reflective sporty wraparound sunglasses
      if (dir === 0) {
        const lw = r * 0.78, lh = r * 0.34;
        FX.box(ctx, cx - lw, eyeY - lh * 0.5, lw * 2, lh, lh * 0.42);
        FX.ink(ctx, "#0b1220", Math.max(0.9, r * 0.09), "#38bdf8");
        // Reflective cyan/gold lens sheen
        ctx.strokeStyle = "rgba(125, 249, 255, 0.78)";
        ctx.lineWidth = Math.max(1.0, r * 0.11);
        ctx.beginPath();
        ctx.moveTo(cx - lw * 0.74, eyeY + lh * 0.22); ctx.lineTo(cx - lw * 0.24, eyeY - lh * 0.28);
        ctx.moveTo(cx + lw * 0.18, eyeY + lh * 0.22); ctx.lineTo(cx + lw * 0.68, eyeY - lh * 0.28);
        ctx.stroke();
      } else {
        const sx = fx - r * 0.22, sy = eyeY - r * 0.18, sw = r * 0.92, sh = r * 0.36;
        // Temple arm back toward ear
        ctx.strokeStyle = "#0f172a";
        ctx.lineWidth = Math.max(1.2, r * 0.13);
        ctx.beginPath(); ctx.moveTo(cx - r * 0.52, eyeY - r * 0.04); ctx.lineTo(sx + 2, eyeY - r * 0.02); ctx.stroke();
        // Wraparound lens frame
        FX.box(ctx, sx, sy, sw, sh, sh * 0.42);
        FX.ink(ctx, "#09101f", Math.max(0.9, r * 0.09), "#38bdf8");
        // Specular diagonal lens reflection
        ctx.strokeStyle = "rgba(125, 249, 255, 0.85)";
        ctx.lineWidth = Math.max(1.0, r * 0.12);
        ctx.beginPath();
        ctx.moveTo(sx + sw * 0.22, sy + sh * 0.82); ctx.lineTo(sx + sw * 0.56, sy + sh * 0.18);
        ctx.moveTo(sx + sw * 0.62, sy + sh * 0.82); ctx.lineTo(sx + sw * 0.82, sy + sh * 0.25);
        ctx.stroke();
      }
    } else if (eye === "eyeblack") {
      // Classic twin dark charcoal grease stripes under eyes
      ctx.fillStyle = "#111827";
      if (dir === 0) {
        FX.box(ctx, cx - r * 0.56, eyeY + r * 0.06, r * 0.38, r * 0.15, 1.2); ctx.fill();
        FX.box(ctx, cx + r * 0.18, eyeY + r * 0.06, r * 0.38, r * 0.15, 1.2); ctx.fill();
      } else {
        FX.box(ctx, fx - r * 0.08, eyeY + r * 0.08, r * 0.42, r * 0.15, 1.2); ctx.fill();
        FX.box(ctx, fx + r * 0.40, eyeY + r * 0.08, r * 0.30, r * 0.14, 1.2); ctx.fill();
      }
    }
    ctx.restore();
  }

  /** Paints the tapered baseball bat with the player's selected Bat Finish & animated shimmer. */
  function drawCustomBat(ctx, batColors, t) {
    const bc = batColors || BAT_FINISHES.ash;
    const calm = FX.view.calm;

    if (bc.shimmer && !calm) {
      FX.glow(ctx, 34, 0, 22, bc.shimmer, 0.26 + 0.10 * Math.sin((t || 0) * 6));
    }

    FX.poly(ctx, [-4, -2.6, 14, -2.4, 46, -5.6, 53, -4.4, 54, 0, 53, 4.4, 46, 5.6, 14, 2.4, -4, 2.6]);
    FX.ink(ctx, FX.fade(ctx, 0, -5, 0, 5, bc.grad), 1.6, bc.stroke);

    // Grip tape wrap
    ctx.fillStyle = bc.grip;
    ctx.fillRect(-2, -2.3, 15, 4.6);

    // Specular sheen line
    ctx.strokeStyle = bc.sheen;
    ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.moveTo(15, -2.4); ctx.lineTo(48, -4.2); ctx.stroke();

    // Animated metallic/electric shimmer band on Gold Slugger & Electric Cyan!
    if (bc.shimmer && !calm) {
      const scan = 16 + (((t || 0) * 34) % 34);
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      ctx.strokeStyle = "rgba(255,255,255,0.85)";
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(scan, -4.4);
      ctx.lineTo(scan + 5, 4.4);
      ctx.stroke();
      ctx.restore();
    }
  }

  /** Preserves game.js's contract while capturing canvas reference for toStage(). */
  function init(canvas) {
    canvasEl = canvas;
    const ctx = canvas.getContext("2d");
    return { ctx, fit() {}, w: () => canvas.clientWidth, h: () => canvas.clientHeight };
  }

  /** Converts browser client coordinates to 960x600 stage space + strike-zone PCI coords (-1.5..1.5) + camera world coords. */
  function toStage(clientX, clientY) {
    const v = FX.view;
    let left = 0, top = 0, rw = root.innerWidth || SW, rh = root.innerHeight || SH;
    if (canvasEl && canvasEl.getBoundingClientRect) {
      const r = canvasEl.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) {
        left = r.left; top = r.top; rw = r.width; rh = r.height;
      }
    }
    const nx = (clientX - left) / rw;
    const ny = (clientY - top) / rh;
    const vw = v.w || SW, vh = v.h || SH;
    const vx = v.w ? v.x : 0, vy = v.h ? v.y : 0;
    const x = vx + nx * vw;
    const y = vy + ny * vh;
    const pciX = FX.clamp((x - SZ.cx) / (SZ.w * 0.5), -1.5, 1.5);
    const pciY = FX.clamp((y - SZ.cy) / (SZ.h * 0.5), -1.5, 1.5);
    const cz = v.camZoom || 1;
    const cx = v.camX !== undefined ? v.camX : (SW * 0.5);
    const cy = v.camY !== undefined ? v.camY : (SH * 0.5);
    const worldX = cx + (x - SW * 0.5) / cz;
    const worldY = cy + (y - SH * 0.5) / cz;
    return { x, y, pciX, pciY, worldX, worldY };
  }

  /** Hit-tests clickable buttons recorded during the most recent frame. */
  function hitButton(stageX, stageY) {
    for (let i = buttons.length - 1; i >= 0; i--) {
      const b = buttons[i];
      if (stageX >= b.x && stageX <= b.x + b.w && stageY >= b.y && stageY <= b.y + b.h) {
        return b.id;
      }
    }
    return null;
  }

  /** Resets canvas transform to unshaken base stage coordinates (for crisp HUD & buttons). */
  function resetToBaseStage(ctx) {
    const v = FX.view;
    ctx.setTransform(v.k, 0, 0, v.k, -v.x * v.k, -v.y * v.k);
  }

  /** Draws a polished interactive arcade button and registers it for hitButton(). */
  function drawButton(ctx, o) {
    const { id, x, y, w, h, label, sub, style, active, hover, radius, fontSize, disabled } = o;
    buttons.push({ id, x, y, w, h });
    const r = radius !== undefined ? radius : Math.min(12, h / 2);

    const palettes = {
      primary:   { top: "#2ecc71", bot: "#1b8a4b", border: "#b9f6ca", glow: "#69f0ae", text: "#ffffff" },
      gold:      { top: "#ffd54f", bot: "#d97706", border: "#fff9c4", glow: "#ffd54f", text: "#ffffff" },
      secondary: { top: "#00b8d4", bot: "#0277bd", border: "#84ffff", glow: "#00e5ff", text: "#ffffff" },
      power:     { top: "#ff9800", bot: "#d84315", border: "#ffe082", glow: "#ffab40", text: "#ffffff" },
      danger:    { top: "#e53935", bot: "#9a1b24", border: "#ff8a80", glow: "#ff5252", text: "#ffffff" },
      glass:     { top: "rgba(24,36,64,0.92)", bot: "rgba(11,18,36,0.95)", border: "rgba(255,255,255,0.28)", glow: "#64b5f6", text: "#e2e8f0" },
      chipOn:    { top: "#0288d1", bot: "#01579b", border: "#80d8ff", glow: "#00e5ff", text: "#ffffff" },
      chipOff:   { top: "rgba(16,24,44,0.85)", bot: "rgba(9,14,28,0.90)", border: "rgba(255,255,255,0.20)", glow: "#90caf9", text: "#94a3b8" },
      disabled:  { top: "rgba(22,28,44,0.68)", bot: "rgba(12,16,28,0.78)", border: "rgba(148,163,184,0.22)", glow: "#64748b", text: "#64748b" }
    };
    const effStyle = disabled ? "disabled" : (style || "glass");
    const pal = palettes[effStyle] || palettes.glass;
    const isHover = Boolean(hover) && !disabled;

    ctx.save();
    if (disabled) ctx.globalAlpha = 0.72;
    if (isHover || active) {
      FX.glow(ctx, x + w * 0.5, y + h * 0.5, Math.max(w, h) * 0.62, pal.glow, isHover ? 0.34 : 0.22);
    }
    // Drop shadow
    FX.box(ctx, x, y + 3, w, h, r);
    ctx.fillStyle = "rgba(0,0,0,0.42)";
    ctx.fill();

    // Main pill body
    const lift = isHover ? -1.5 : 0;
    FX.box(ctx, x, y + lift, w, h, r);
    ctx.fillStyle = FX.fade(ctx, x, y + lift, x, y + lift + h, [pal.top, pal.bot]);
    ctx.fill();

    // Top specular glass highlight
    ctx.save();
    FX.box(ctx, x + 1.5, y + lift + 1.5, w - 3, h * 0.48, Math.max(2, r - 2));
    ctx.fillStyle = isHover ? "rgba(255,255,255,0.26)" : "rgba(255,255,255,0.16)";
    ctx.fill();
    ctx.restore();

    // Crisp rim border
    FX.box(ctx, x, y + lift, w, h, r);
    ctx.strokeStyle = isHover ? "#ffffff" : pal.border;
    ctx.lineWidth = isHover ? 2.2 : (active ? 1.8 : 1.2);
    ctx.stroke();

    // Label
    const fsz = fontSize || (h >= 42 ? 17 : h >= 30 ? 12.5 : 11);
    const ty = sub ? y + lift + h * 0.39 : y + lift + h * 0.52;
    FX.text(ctx, label, x + w * 0.5, ty, {
      size: fsz, weight: 900, font: FONT, color: pal.text, line: "rgba(6,10,20,0.68)", width: fsz * 0.16, fit: w - 14
    });
    if (sub) {
      FX.text(ctx, sub, x + w * 0.5, y + lift + h * 0.76, {
        size: 10, weight: 700, font: FONT, color: disabled ? "rgba(148,163,184,0.75)" : "rgba(255,255,255,0.86)", fit: w - 14
      });
    }
    ctx.restore();
  }

  // =========================================================================
  // 1. 4 DISTINCT BALLPARKS (Cached Per-Park Base + Live Dynamic Layer)
  // =========================================================================

  function paintPark(g, park) {
    const pk = park || DEFAULT_BALLPARKS[0];
    const parkId = pk.id || "slug_city";
    const dims = Array.isArray(pk.dims) && pk.dims.length >= 3 ? pk.dims : [330, 405, 330];
    const lfDist = dims[0], cfDist = dims[1], rfDist = dims[2];
    const lcDist = Math.round((lfDist + cfDist) * 0.52);
    const rcDist = Math.round((rfDist + cfDist) * 0.52);
    const ox = 320, oy = 150; // 1600 x 900 offscreen layer, 960 x 600 stage centered
    g.translate(ox, oy);

    // ---- A. SKY / CEILING & HORIZON SILHOUETTE PER BALLPARK ----
    if (parkId === "sandlot") {
      // Warm amber/crimson golden-hour sunset sky
      g.fillStyle = FX.fade(g, 0, -oy, 0, 185, [
        [0.00, "#2c1230"],
        [0.34, "#631d3a"],
        [0.62, "#8c2d3d"],
        [0.84, "#e06d38"],
        [1.00, "#ff9e44"]
      ]);
      g.fillRect(-ox, -oy, 1600, 350);

      // Radiant setting sun disc + warm golden halo low behind left-center
      const sunGrad = g.createRadialGradient(290, 128, 14, 290, 128, 420);
      sunGrad.addColorStop(0, "rgba(255, 236, 179, 0.72)");
      sunGrad.addColorStop(0.22, "rgba(255, 168, 76, 0.42)");
      sunGrad.addColorStop(0.55, "rgba(235, 90, 62, 0.16)");
      sunGrad.addColorStop(1, "rgba(0,0,0,0)");
      g.fillStyle = sunGrad;
      g.fillRect(-ox, -60, 1600, 260);
      g.fillStyle = "rgba(255, 240, 186, 0.82)";
      FX.disc(g, 290, 118, 44); g.fill();

      // Neighborhood rooftops, oak trees & vintage water tower silhouettes
      g.fillStyle = "#2b1224";
      for (let i = 0; i < 34; i++) {
        const hx = -ox + i * 48 + FX.rnd(i * 19) * 14;
        if (hx > 336 && hx < 606) continue;
        const hw = 30 + FX.rnd(i * 31) * 26;
        const hh = 24 + FX.rnd(i * 43) * 30;
        const baseY = 122;
        if (i % 4 === 0) {
          // Leafy neighborhood tree silhouette
          FX.disc(g, hx + hw * 0.5, baseY - hh * 0.8, hw * 0.52, hh * 0.58);
          g.fill();
          g.fillRect(hx + hw * 0.42, baseY - hh * 0.4, 6, hh * 0.6);
        } else {
          // Pitched-roof house silhouette
          g.fillRect(hx, baseY - hh, hw, hh + 12);
          FX.poly(g, [hx - 4, baseY - hh, hx + hw * 0.5, baseY - hh - 16, hx + hw + 4, baseY - hh]);
          g.fill();
          // Warm glowing porch/attic windows
          g.fillStyle = "rgba(255, 214, 122, 0.45)";
          g.fillRect(hx + 7, baseY - hh + 8, 6, 7);
          if (hw > 38) g.fillRect(hx + hw - 13, baseY - hh + 8, 6, 7);
          g.fillStyle = "#2b1224";
        }
      }
      // Classic wooden water tower silhouette on right horizon
      g.strokeStyle = "#331426"; g.lineWidth = 2.6;
      g.beginPath();
      g.moveTo(776, 120); g.lineTo(784, 72);
      g.moveTo(812, 120); g.lineTo(804, 72);
      g.moveTo(794, 120); g.lineTo(794, 72);
      g.stroke();
      FX.box(g, 774, 46, 40, 28, 3); g.fillStyle = "#361628"; g.fill();
      FX.poly(g, [770, 46, 794, 30, 818, 46]); g.fill();

      // Draped string-light cables between rustic wooden sandlot poles
      g.strokeStyle = "rgba(42, 18, 28, 0.68)";
      g.lineWidth = 1.6;
      const poles = [-220, 45, 290, 670, 915, 1180];
      for (let i = 0; i < poles.length - 1; i++) {
        if (poles[i] === 290 && poles[i + 1] === 670) continue; // gap for jumbotron
        const p1 = poles[i], p2 = poles[i + 1];
        g.beginPath();
        g.moveTo(p1, 84);
        g.quadraticCurveTo((p1 + p2) * 0.5, 108, p2, 84);
        g.stroke();
        // Warm glowing string-light bulbs
        for (let b = 1; b <= 9; b++) {
          const u = b / 10;
          const bx = FX.lerp(p1, p2, u);
          const by = 84 + Math.sin(u * Math.PI) * 14;
          g.fillStyle = "#fff3c4";
          FX.disc(g, bx, by, 2.5); g.fill();
        }
      }
      for (const px of poles) {
        g.fillStyle = "#4a2518";
        g.fillRect(px - 3, 76, 6, 120);
      }

      // Cozy wooden sandlot bleacher stands
      g.fillStyle = FX.fade(g, 0, 116, 0, 198, ["#3d1e1c", "#522823"]);
      g.fillRect(-ox, 116, 1600, 82);
      g.fillStyle = "rgba(255, 196, 128, 0.14)";
      for (let by = 122; by < 194; by += 11) {
        g.fillRect(-ox, by, 1600, 2);
      }

    } else if (parkId === "harbor") {
      // Deep ocean twilight sky
      g.fillStyle = FX.fade(g, 0, -oy, 0, 180, [
        [0.00, "#071a2f"],
        [0.40, "#0a294a"],
        [0.72, "#0d3b66"],
        [0.90, "#1c6ea4"],
        [1.00, "#38bdf8"]
      ]);
      g.fillRect(-ox, -oy, 1600, 340);

      // Moonlit coastal horizon glow
      const seaGlow = g.createRadialGradient(780, 138, 12, 780, 138, 460);
      seaGlow.addColorStop(0, "rgba(125, 211, 252, 0.34)");
      seaGlow.addColorStop(0.55, "rgba(14, 116, 144, 0.16)");
      seaGlow.addColorStop(1, "rgba(0,0,0,0)");
      g.fillStyle = seaGlow;
      g.fillRect(-ox, -40, 1600, 240);

      // Distant coastal headland & harbor cranes on left
      g.fillStyle = "#082038";
      FX.poly(g, [-ox, 128, -140, 96, 80, 112, 260, 102, 370, 128]);
      g.fill();
      // Left-field harbor stands
      g.fillStyle = FX.fade(g, 0, 102, 0, 196, ["#0c2540", "#143757"]);
      g.fillRect(-ox, 102, 720, 94);

      // Shimmering open Bay Water beyond right-center & right-field wall!
      g.fillStyle = FX.fade(g, 0, 118, 0, 196, ["#0b3c60", "#082f4e", "#07253e"]);
      g.fillRect(390, 118, 900, 78);
      // Shimmering horizontal bay ripples
      for (let w = 0; w < 64; w++) {
        const wx = 410 + FX.rnd(w * 23.7) * 840;
        const wy = 126 + FX.rnd(w * 41.3) * 62;
        const wl = 14 + FX.rnd(w * 13.1) * 32;
        g.fillStyle = w % 3 === 0 ? "rgba(125, 211, 252, 0.32)" : "rgba(56, 189, 248, 0.18)";
        g.fillRect(wx, wy, wl, 1.8);
      }

      // Weathered timber Pier Pilings & Promenade deck railing along RF bay edge
      g.fillStyle = "#3f2e24";
      for (let px = 610; px <= 1220; px += 44) {
        g.fillRect(px - 4, 166, 8, 32);
        g.fillStyle = "#5c4333";
        g.fillRect(px - 5, 164, 10, 4);
        g.fillStyle = "#3f2e24";
      }
      g.strokeStyle = "rgba(148, 163, 184, 0.45)";
      g.lineWidth = 1.6;
      g.beginPath(); g.moveTo(604, 174); g.lineTo(1240, 174); g.stroke();

      // Sailboat silhouettes bobbing in the harbor bay
      for (const [bx, by, sc] of [[660, 152, 0.9], [742, 144, 0.72], [932, 150, 0.85]]) {
        g.fillStyle = "#e2e8f0";
        FX.poly(g, [bx, by, bx, by - 26 * sc, bx + 14 * sc, by - 4 * sc]); g.fill();
        g.fillStyle = "#cbd5e1";
        FX.poly(g, [bx - 2, by - 2, bx - 2, by - 20 * sc, bx - 10 * sc, by - 4 * sc]); g.fill();
        g.fillStyle = "#0f172a";
        FX.poly(g, [bx - 12 * sc, by, bx + 15 * sc, by, bx + 10 * sc, by + 5 * sc, bx - 9 * sc, by + 5 * sc]); g.fill();
      }

      // Iconic Red-and-White Striped Lighthouse beyond RF wall (x = 838)!
      const lhx = 838, lhy = 166;
      // Rocky breakwater pier base
      g.fillStyle = "#1e293b";
      FX.poly(g, [lhx - 34, lhy + 2, lhx - 24, lhy - 8, lhx + 24, lhy - 8, lhx + 34, lhy + 2]);
      g.fill();
      // Tapered striped lighthouse tower
      const bands = [
        [0, 18, "#f8fafc"], [18, 36, "#dc2626"], [36, 54, "#f8fafc"], [54, 72, "#dc2626"], [72, 88, "#f8fafc"]
      ];
      for (const [y0, y1, col] of bands) {
        const w0 = FX.lerp(13, 8, y0 / 88);
        const w1 = FX.lerp(13, 8, y1 / 88);
        FX.poly(g, [lhx - w0, lhy - 8 - y0, lhx + w0, lhy - 8 - y0, lhx + w1, lhy - 8 - y1, lhx - w1, lhy - 8 - y1]);
        g.fillStyle = col; g.fill();
      }
      // Gallery deck & glowing lantern room
      g.fillStyle = "#0f172a";
      g.fillRect(lhx - 11, lhy - 99, 22, 4);
      g.fillStyle = "#fef08a";
      g.fillRect(lhx - 7, lhy - 111, 14, 12);
      FX.poly(g, [lhx - 9, lhy - 111, lhx, lhy - 122, lhx + 9, lhy - 111]);
      g.fillStyle = "#dc2626"; g.fill();

    } else if (parkId === "dome") {
      // Indoor Cyber-Night Arena Dome (#090418 -> #1d0f40 -> #6d28d9)
      g.fillStyle = FX.fade(g, 0, -oy, 0, 194, [
        [0.00, "#090418"],
        [0.36, "#140930"],
        [0.72, "#1d0f40"],
        [1.00, "#4c1d95"]
      ]);
      g.fillRect(-ox, -oy, 1600, 350);

      // Massive glowing curved dome ceiling ribs arching across the arena!
      g.save();
      for (let i = 0; i < 9; i++) {
        const archY = -126 + i * 26;
        g.strokeStyle = i % 2 === 0 ? "rgba(109, 40, 217, 0.52)" : "rgba(56, 189, 248, 0.34)";
        g.lineWidth = i === 0 ? 5 : 2.6;
        g.beginPath();
        g.ellipse(480, 228, 760, Math.max(80, 354 - i * 26), 0, Math.PI * 1.04, Math.PI * 1.96);
        g.stroke();
      }
      // Radial structural dome trusses converging toward top apex
      for (let a = -6; a <= 6; a++) {
        const topX = 480 + a * 68;
        const botX = 480 + a * 124;
        g.strokeStyle = "rgba(168, 85, 247, 0.28)";
        g.lineWidth = 3;
        g.beginPath(); g.moveTo(topX, -148); g.lineTo(botX, 114); g.stroke();
      }
      // Suspended neon cyan/magenta catwalk ring lights
      g.strokeStyle = "rgba(0, 229, 255, 0.58)";
      g.lineWidth = 3.5;
      g.beginPath();
      g.ellipse(480, 12, 430, 56, 0, Math.PI * 1.08, Math.PI * 1.92);
      g.stroke();
      g.strokeStyle = "rgba(232, 121, 249, 0.52)";
      g.lineWidth = 2.5;
      g.beginPath();
      g.ellipse(480, 48, 560, 74, 0, Math.PI * 1.08, Math.PI * 1.92);
      g.stroke();
      g.restore();

      // Indoor cyber upper/lower bowl decks
      g.fillStyle = FX.fade(g, 0, 56, 0, 112, ["#11092a", "#1c1042"]);
      g.fillRect(-ox, 56, 1600, 54);
      g.fillStyle = FX.fade(g, 0, 114, 0, 196, ["#160c36", "#231454"]);
      g.fillRect(-ox, 114, 1600, 82);
      // Glowing magenta & cyan LED fascia ribbons!
      g.fillStyle = "#e879f9";
      g.fillRect(-ox, 104, 1600, 3.5);
      g.fillStyle = "#00e5ff";
      g.fillRect(-ox, 110, 1600, 2.5);

    } else {
      // SLUG CITY PARK (Classic Dusk Broadcast)
      g.fillStyle = FX.fade(g, 0, -oy, 0, 175, [
        [0.00, "#090d24"],
        [0.32, "#1c1c49"],
        [0.58, "#5c2e63"],
        [0.78, "#bc5a6d"],
        [0.92, "#eb9657"],
        [1.00, "#f8cb82"]
      ]);
      g.fillRect(-ox, -oy, 1600, 340);

      const sunGrad = g.createRadialGradient(480, 145, 20, 480, 145, 560);
      sunGrad.addColorStop(0, "rgba(255, 210, 130, 0.28)");
      sunGrad.addColorStop(0.5, "rgba(240, 120, 95, 0.10)");
      sunGrad.addColorStop(1, "rgba(0,0,0,0)");
      g.fillStyle = sunGrad;
      g.fillRect(-ox, -40, 1600, 220);

      // City skyline silhouettes beyond bleachers
      g.fillStyle = "#161933";
      for (let i = 0; i < 42; i++) {
        const bx = -ox + i * 39 + FX.rnd(i * 13) * 14;
        const bw = 20 + FX.rnd(i * 29) * 32;
        const bh = 28 + FX.rnd(i * 47) * 68;
        if (bx > 330 && bx < 610) continue;
        g.fillRect(bx, 98 - bh, bw, bh + 20);
        g.fillStyle = "rgba(255, 232, 175, 0.22)";
        for (let wy = 104 - bh; wy < 82; wy += 9) {
          for (let wx = bx + 4; wx < bx + bw - 5; wx += 7) {
            if (FX.rnd(wx * 3.1 + wy * 7.7) > 0.58) g.fillRect(wx, wy, 3, 4);
          }
        }
        g.fillStyle = "#161933";
      }

      // Upper & lower stadium decks
      g.fillStyle = FX.fade(g, 0, 52, 0, 118, ["#14192c", "#1e253d"]);
      g.fillRect(-ox, 56, 1600, 54);
      g.fillStyle = "#26304a"; g.fillRect(-ox, 102, 1600, 12);
      g.fillStyle = "#39486b"; g.fillRect(-ox, 102, 1600, 2);
      g.fillStyle = "rgba(255, 213, 79, 0.35)"; g.fillRect(-ox, 108, 1600, 2.5);
      g.fillStyle = FX.fade(g, 0, 114, 0, 198, ["#1a2136", "#27304b"]);
      g.fillRect(-ox, 114, 1600, 84);
    }

    // ---- B. STANDS CROWD SILHOUETTES (respecting open bay in Harbor RF) ----
    const shirts = parkId === "dome"
      ? ["#e879f9", "#00e5ff", "#ffd54f", "#f8fafc", "#a855f7", "#38bdf8", "#fb7185"]
      : ["#e53935", "#1e88e5", "#fdd835", "#f8fafc", "#43a047", "#fb8c00", "#ab47bc", "#26c6da", "#90a4ae"];

    if (parkId === "slug_city" || parkId === "dome") {
      for (let row = 0; row < 4; row++) {
        for (let i = 0; i < 220; i++) {
          const x = -ox + i * 7.4 + (row % 2) * 3.5 + FX.rnd(i * 11 + row) * 2;
          if (x > 348 && x < 612) continue;
          const y = 64 + row * 9;
          g.fillStyle = shirts[Math.floor(FX.rnd(i * 23 + row * 17) * shirts.length)];
          g.globalAlpha = 0.36 + row * 0.05;
          FX.disc(g, x, y + 2, 2.3, 2.6); g.fill();
          g.fillStyle = FX.rnd(i + row * 5) > 0.5 ? "#e6bea0" : "#8d5b3c";
          FX.disc(g, x, y - 1.2, 1.4); g.fill();
        }
      }
      g.globalAlpha = 1;
    }

    // Section aisles
    if (parkId !== "sandlot") {
      g.fillStyle = "rgba(255,255,255,0.06)";
      const maxAx = parkId === "harbor" ? 370 : 1220;
      for (let ax = -260; ax <= maxAx; ax += 118) {
        g.fillRect(ax, 114, 9, 82);
      }
    }

    // Lower bowl cached crowd rows
    const maxCrowdX = parkId === "harbor" ? 392 : 1280;
    for (let row = 0; row < 5; row++) {
      for (let i = 0; i < 235; i++) {
        const x = -ox + i * 6.9 + (row % 2) * 3.4 + FX.rnd(i * 9 + row) * 2;
        if (x > maxCrowdX) continue;
        const y = 122 + row * 10.5;
        g.fillStyle = shirts[Math.floor(FX.rnd(i * 31 + row * 7) * shirts.length)];
        g.globalAlpha = 0.54 + row * 0.06;
        FX.disc(g, x, y + 3, 2.8, 3.2); g.fill();
        g.fillStyle = FX.rnd(i + row * 3) > 0.45 ? "#f1c9a5" : "#8d5b3c";
        FX.disc(g, x, y - 1.5, 1.8); g.fill();
      }
    }
    g.globalAlpha = 1;

    // ---- C. LIGHT STANCHIONS (Outdoor Parks Only; Dome uses Roof LED Rings) ----
    if (parkId !== "dome") {
      const towers = [-180, 105, 855, 1140];
      for (const lx of towers) {
        g.strokeStyle = parkId === "sandlot" ? "#4e2a1e" : "#2b334a";
        g.lineWidth = 4;
        g.beginPath();
        g.moveTo(lx - 7, 114); g.lineTo(lx - 3, -64);
        g.moveTo(lx + 7, 114); g.lineTo(lx + 3, -64);
        g.stroke();
        g.strokeStyle = parkId === "sandlot" ? "#6d3e2b" : "#3c4764";
        g.lineWidth = 1.5;
        for (let ty = -54; ty < 106; ty += 16) {
          g.beginPath();
          g.moveTo(lx - 5, ty); g.lineTo(lx + 5, ty + 14);
          g.moveTo(lx + 5, ty); g.lineTo(lx - 5, ty + 14);
          g.stroke();
        }
        FX.box(g, lx - 38, -96, 76, 36, 4);
        FX.ink(g, parkId === "sandlot" ? "#3b1d17" : "#262e45", 2, parkId === "sandlot" ? "#8c4b32" : "#4b5778");
        for (let r = 0; r < 3; r++) {
          for (let c = 0; c < 6; c++) {
            const bx = lx - 28 + c * 11.2, by = -89 + r * 10.5;
            g.fillStyle = parkId === "sandlot" ? "#fff4d2" : "#fffef2";
            FX.disc(g, bx, by, 3.6); g.fill();
          }
        }
      }
    }

    // ---- D. CENTER-FIELD JUMBOTRON STRUCTURAL FRAME & DYNAMIC ROOF ARCH ----
    const archStroke = parkId === "dome" ? "#e879f9" : (parkId === "harbor" ? "#38bdf8" : (parkId === "sandlot" ? "#fb923c" : "#47587c"));
    const archFill = parkId === "dome" ? "#1e1045" : (parkId === "harbor" ? "#0b2a44" : (parkId === "sandlot" ? "#3b1a18" : "#1d263d"));
    g.fillStyle = archFill;
    g.fillRect(398, 112, 16, 86);
    g.fillRect(546, 112, 16, 86);
    FX.poly(g, [370, 24, 410, 9, 550, 9, 590, 24]);
    FX.ink(g, archFill, 2, archStroke);
    FX.text(g, String(pk.name || "SLUG CITY PARK").toUpperCase(), 480, 17.5, {
      size: 9, weight: 900, font: FONT, color: pk.accent || "#ffd54f", fit: 162
    });
    FX.box(g, 354, 24, 252, 94, 8);
    FX.ink(g, "#121829", 2.5, archStroke);
    g.fillStyle = "#1d63dc"; g.fillRect(357, 30, 4, 82);
    g.fillStyle = "#d62839"; g.fillRect(599, 30, 4, 82);

    // ---- E. OUTFIELD WALL THEME PER BALLPARK ----
    if (parkId === "sandlot") {
      // Vintage red-brick outfield wall (#7c2d12) with staggered mortar lines!
      g.fillStyle = FX.fade(g, 0, 194, 0, 232, ["#8f3416", "#7c2d12", "#61210d"]);
      g.fillRect(-ox, 194, 1600, 38);
      g.strokeStyle = "rgba(255, 224, 188, 0.22)";
      g.lineWidth = 1;
      for (let by = 200; by < 232; by += 6.5) {
        g.beginPath(); g.moveTo(-ox, by); g.lineTo(1280, by); g.stroke();
      }
      for (let row = 0; row < 6; row++) {
        const y0 = 194 + row * 6.5;
        const offset = (row % 2) * 8;
        for (let bx = -ox + offset; bx < 1280; bx += 16) {
          g.beginPath(); g.moveTo(bx, y0); g.lineTo(bx, Math.min(232, y0 + 6.5)); g.stroke();
        }
      }
    } else if (parkId === "harbor") {
      // Weathered nautical navy wall (#0f3d56) with riveted maritime paneling
      g.fillStyle = FX.fade(g, 0, 194, 0, 232, ["#114b68", "#0f3d56", "#092a3d"]);
      g.fillRect(-ox, 194, 1600, 38);
      g.strokeStyle = "rgba(186, 230, 253, 0.16)";
      g.lineWidth = 1;
      for (let wx = -ox; wx <= 1280; wx += 34) {
        g.beginPath(); g.moveTo(wx, 196); g.lineTo(wx, 232); g.stroke();
      }
      // Subtle maritime white/sky horizontal stripe
      g.fillStyle = "rgba(56, 189, 248, 0.22)";
      g.fillRect(-ox, 224, 1600, 3);
    } else if (parkId === "dome") {
      // Cyber-night arena wall with neon magenta/cyan LED ribbons
      g.fillStyle = FX.fade(g, 0, 194, 0, 232, ["#241861", "#1e1b4b", "#130f33"]);
      g.fillRect(-ox, 194, 1600, 38);
      g.strokeStyle = "rgba(232, 121, 249, 0.18)";
      g.lineWidth = 1;
      for (let wx = -ox; wx <= 1280; wx += 32) {
        g.beginPath(); g.moveTo(wx, 198); g.lineTo(wx, 230); g.stroke();
      }
      // Glowing bottom neon cyan LED trim
      g.fillStyle = "#00e5ff";
      g.fillRect(-ox, 229, 1600, 2.5);
    } else {
      // Classic Slug City emerald padded wall
      g.fillStyle = FX.fade(g, 0, 194, 0, 232, ["#134b2f", "#1b6540", "#114128"]);
      g.fillRect(-ox, 194, 1600, 38);
      g.strokeStyle = "rgba(0,0,0,0.18)";
      g.lineWidth = 1;
      for (let wx = -ox; wx <= 1280; wx += 28) {
        g.beginPath(); g.moveTo(wx, 197); g.lineTo(wx, 232); g.stroke();
      }
    }

    // Outfield billboards themed per park
    const adSlotsByPark = {
      sandlot: [
        [-260, "#fb923c", "SANDLOT BBQ", INK], [-120, "#f59e0b", "ROOT BEER", INK],
        [96, "#ef4444", "CORNER STORE", "#fff"], [288, "#eab308", "SHORT PORCH", INK],
        [572, "#fb923c", "GOLDEN HOUR", INK], [744, "#b91c1c", "BRICKYARD", "#fff"],
        [956, "#f59e0b", "PEANUTS", INK], [1096, "#ef4444", "SLUGGER", "#fff"]
      ],
      harbor: [
        [-260, "#38bdf8", "HARBOR BAY", INK], [-120, "#0284c7", "PIER 42", "#fff"],
        [96, "#fbbf24", "CLAM CHOWDER", INK], [288, "#0ea5e9", "BAY BREEZE", "#fff"],
        [572, "#22d3ee", "SPLASH HIT", INK], [744, "#f97316", "LIGHTHOUSE", "#fff"],
        [956, "#38bdf8", "SEA SALT", INK], [1096, "#0284c7", "ANCHOR", "#fff"]
      ],
      dome: [
        [-260, "#e879f9", "CYBER DOME", INK], [-120, "#00e5ff", "HYPER TURF", INK],
        [96, "#a855f7", "NEON NIGHTS", "#fff"], [288, "#06b6d4", "EXIT VELO+", INK],
        [572, "#f43f5e", "SYNTH SLUG", "#fff"], [744, "#e879f9", "SKYLINE 99", INK],
        [956, "#00e5ff", "TURBO BAT", INK], [1096, "#a855f7", "ARCADE PRO", "#fff"]
      ],
      slug_city: [
        [-260, "#ffca28", "SLUGGER", INK], [-120, "#ef5350", "BALLPARK FRANKS", "#fff"],
        [96, "#29b6f6", "ICE COLD", INK], [288, "#ab47bc", "5 INNINGS", "#fff"],
        [572, "#26c6da", "BIG FLY", INK], [744, "#ffca28", "SLUGGER", INK],
        [956, "#ef5350", "HOT DOGS", "#fff"], [1096, "#29b6f6", "ICE COLD", INK]
      ]
    };
    const adSlots = adSlotsByPark[parkId] || adSlotsByPark.slug_city;
    for (let i = 0; i < adSlots.length; i++) {
      const [x, bg, label, fg] = adSlots[i];
      FX.box(g, x, 201, 108, 24, 3);
      FX.ink(g, bg, 1.2, "rgba(0,0,0,0.35)");
      FX.text(g, label, x + 54, 213.5, { size: 11.5, weight: 900, font: FONT, color: fg, fit: 98 });
    }

    // Dark Batter's Eye behind pitcher for razor-sharp pitch visibility in every park!
    const eyeFill = parkId === "dome" ? "#0d0924" : (parkId === "harbor" ? "#072233" : (parkId === "sandlot" ? "#3b170e" : "#0e3722"));
    g.fillStyle = eyeFill;
    g.fillRect(404, 196, 152, 36);
    g.strokeStyle = "rgba(255,255,255,0.14)";
    g.strokeRect(404, 196, 152, 36);

    // Dynamic Outfield Wall Distance Markers (using park.dims!)
    const markers = [[52, String(lfDist)], [252, String(lcDist)], [480, String(cfDist)], [708, String(rcDist)], [908, String(rfDist)]];
    const markerAccent = pk.accent || "#ffd54f";
    for (const [mx, label] of markers) {
      FX.box(g, mx - 20, 203, 40, 18, 4);
      FX.ink(g, "rgba(6, 14, 22, 0.90)", 1.2, markerAccent);
      FX.text(g, label, mx, 212.5, { size: 11, weight: 900, font: FONT, color: markerAccent });
    }

    // Top home-run rail along the outfield wall
    g.fillStyle = parkId === "dome" ? "#e879f9" : "#ffe033";
    g.fillRect(-ox, 193, 1600, 4.5);
    g.fillStyle = "rgba(0,0,0,0.28)";
    g.fillRect(-ox, 197.5, 1600, 2);

    // Tall foul poles on left & right edges with wire mesh
    const poleCol = parkId === "dome" ? "#00e5ff" : "#ffe033";
    for (const [px, dir] of [[-18, 1], [978, -1]]) {
      g.fillStyle = parkId === "dome" ? "rgba(0, 229, 255, 0.18)" : "rgba(255, 224, 51, 0.18)";
      g.fillRect(dir > 0 ? px : px - 14, 24, 14, 172);
      g.strokeStyle = parkId === "dome" ? "rgba(0, 229, 255, 0.45)" : "rgba(255, 224, 51, 0.45)";
      g.lineWidth = 1;
      for (let fy = 32; fy < 192; fy += 10) {
        g.beginPath(); g.moveTo(px, fy); g.lineTo(px + dir * 14, fy); g.stroke();
      }
      g.fillStyle = poleCol;
      g.fillRect(px - 3, 20, 6, 176);
      g.strokeStyle = parkId === "dome" ? "#0c4a6e" : "#8a6d00";
      g.lineWidth = 1;
      g.strokeRect(px - 3, 20, 6, 176);
    }

    // ---- F. WARNING TRACK, OUTFIELD TURF & INFIELD CLAY ----
    const trackCols = parkId === "dome"
      ? ["#312e81", "#3730a3", "#2e1065"]
      : (parkId === "harbor" ? ["#9a7b56", "#b5946b", "#a3835c"] : ["#8d5a34", "#a96e40", "#9c6338"]);
    g.fillStyle = FX.fade(g, 0, 232, 0, 250, trackCols);
    g.fillRect(-ox, 232, 1600, 18);
    g.fillStyle = "rgba(0,0,0,0.14)";
    g.fillRect(-ox, 232, 1600, 3);

    // Park-tuned outfield turf
    const turfCols = parkId === "dome"
      ? ["#10b981", "#22c55e", "#16a34a"]
      : (parkId === "sandlot" ? ["#3f8230", "#559c3c", "#3e7d2e"]
      : (parkId === "harbor" ? ["#1f6e43", "#2c8c56", "#207244"]
      : ["#2d7d34", "#3d9b42", "#318337"]));
    g.fillStyle = FX.fade(g, 0, 250, 0, SH + oy, turfCols);
    g.fillRect(-ox, 250, 1600, 900);

    const stripeAlphaA = parkId === "dome" ? "rgba(255,255,255,0.095)" : "rgba(255,255,255,0.055)";
    const stripeAlphaB = parkId === "dome" ? "rgba(0,0,0,0.085)" : "rgba(0,0,0,0.05)";
    for (let i = -18; i < 32; i++) {
      g.fillStyle = i % 2 ? stripeAlphaA : stripeAlphaB;
      FX.poly(g, [
        PLATE.x + i * 54, 250,
        PLATE.x + (i + 1) * 54, 250,
        PLATE.x + (i + 1) * 245, SH + oy,
        PLATE.x + i * 245, SH + oy
      ]);
      g.fill();
    }
    g.strokeStyle = parkId === "dome" ? "rgba(0,229,255,0.045)" : "rgba(255,255,255,0.035)";
    g.lineWidth = 16;
    for (let r = 270; r <= 470; r += 48) {
      g.beginPath(); g.ellipse(PLATE.x, PLATE.y, r * 1.45, r * 0.62, 0, Math.PI * 1.05, Math.PI * 1.95); g.stroke();
    }

    // Sculpted infield dirt & rounded outfield-edge arc
    const dirtCols = parkId === "sandlot"
      ? ["#b86b3a", "#ce7c46", "#ad6132"]
      : (parkId === "dome" ? ["#b88456", "#c99666", "#b07d50"] : ["#b77b47", "#c98b54", "#b47744"]);
    g.save();
    g.beginPath();
    g.moveTo(PLATE.x, 566);
    g.lineTo(BASES[0][0] + 64, BASES[0][1] + 6);
    g.quadraticCurveTo(690, 272, BASES[1][0], BASES[1][1] - 36);
    g.quadraticCurveTo(270, 272, BASES[2][0] - 64, BASES[2][1] + 6);
    g.closePath();
    g.fillStyle = FX.fade(g, 0, 230, 0, 565, dirtCols);
    g.fill();
    g.strokeStyle = "rgba(74, 42, 16, 0.25)";
    g.lineWidth = 2;
    g.stroke();
    g.restore();

    // Crisp mowed infield grass diamond
    const infieldCols = parkId === "dome"
      ? ["#16a34a", "#22c55e", "#15803d"]
      : (parkId === "harbor" ? ["#257d4d", "#319b60", "#227547"] : ["#3c9b42", "#47ad4c", "#3a943f"]);
    FX.poly(g, [
      PLATE.x, 488,
      BASES[0][0] - 44, BASES[0][1] - 1,
      BASES[1][0], BASES[1][1] + 24,
      BASES[2][0] + 44, BASES[2][1] - 1
    ]);
    g.fillStyle = FX.fade(g, 0, 286, 0, 488, infieldCols);
    g.fill();
    g.save();
    g.clip();
    for (let sx = 240; sx < 720; sx += 26) {
      g.fillStyle = ((sx / 26) | 0) % 2 ? stripeAlphaA : stripeAlphaB;
      g.fillRect(sx, 270, 26, 230);
    }
    g.restore();

    // Basepath dirt cutouts around 1B, 2B, 3B
    for (const [bx, by] of BASES) {
      FX.disc(g, bx, by + 2, 22, 9);
      g.fillStyle = dirtCols[1];
      g.fill();
    }

    // Crisp white chalk foul lines
    g.strokeStyle = "rgba(255,255,255,0.88)";
    g.lineWidth = 2.6;
    g.beginPath();
    g.moveTo(PLATE.x, PLATE.y); g.lineTo(978, 228);
    g.moveTo(PLATE.x, PLATE.y); g.lineTo(-18, 228);
    g.stroke();

    // White canvas base bags (1B, 2B, 3B)
    for (const [bx, by] of BASES) {
      FX.shadow(g, bx, by + 3, 12, 4.5, 0.28);
      FX.poly(g, [bx, by - 5.5, bx + 12, by, bx, by + 5.5, bx - 12, by]);
      FX.ink(g, "#ffffff", 1.2, "#cbd5e1");
    }

    // Sculpted Pitching Mound
    FX.disc(g, MOUND.x, MOUND.y + 3, 48, 16);
    g.fillStyle = "rgba(82, 48, 20, 0.28)"; g.fill();
    FX.disc(g, MOUND.x, MOUND.y, 45, 14.5);
    g.fillStyle = FX.fade(g, MOUND.x, MOUND.y - 14, MOUND.x, MOUND.y + 14, ["#d79a62", "#c1834d", "#a56b3a"]);
    g.fill();
    FX.disc(g, MOUND.x, MOUND.y + 6, 10, 2.5);
    g.fillStyle = "rgba(80, 44, 18, 0.22)"; g.fill();
    FX.box(g, MOUND.x - 10, MOUND.y - 2.5, 20, 4, 1);
    FX.ink(g, "#ffffff", 0.9, "#94a3b8");

    // Home plate dirt circle & batter's / catcher's boxes
    FX.disc(g, PLATE.x, PLATE.y + 8, 94, 34);
    g.fillStyle = FX.fade(g, PLATE.x, PLATE.y - 24, PLATE.x, PLATE.y + 42, [dirtCols[1], dirtCols[0]]);
    g.fill();
    g.strokeStyle = "rgba(255,255,255,0.82)";
    g.lineWidth = 2.2;
    g.strokeRect(PLATE.x - 66, PLATE.y - 18, 38, 46);
    g.strokeRect(PLATE.x + 28, PLATE.y - 18, 38, 46);
    g.strokeStyle = "rgba(255,255,255,0.45)";
    g.lineWidth = 1.6;
    g.strokeRect(PLATE.x - 24, PLATE.y + 24, 48, 34);
    FX.poly(g, [
      PLATE.x - 13, PLATE.y - 4,
      PLATE.x + 13, PLATE.y - 4,
      PLATE.x + 13, PLATE.y + 4,
      PLATE.x, PLATE.y + 11,
      PLATE.x - 13, PLATE.y + 4
    ]);
    FX.ink(g, "#ffffff", 1.8, "#1e293b");

    // Default 3B (left) and 1B (right) Dugout geometry (labels drawn live per team/mode)
    paintDugout(g, 36, 444, 1, YOU[0], "");
    paintDugout(g, 924, 444, -1, CPU[0], "");
  }

  function paintDugout(g, x, y, dir, roofColor, label) {
    g.save();
    g.translate(x, y);
    if (dir < 0) g.scale(-1, 1);
    FX.poly(g, [-14, 10, 118, -22, 118, 32, -14, 68]);
    FX.ink(g, "#111827", 1.5, "#334155");
    FX.poly(g, [0, 38, 106, 8, 106, 17, 0, 48]);
    g.fillStyle = "#8d5b34"; g.fill();
    FX.poly(g, [-24, 6, 124, -30, 134, -18, -14, 20]);
    FX.ink(g, roofColor, 1.8, INK);
    g.strokeStyle = "rgba(255,255,255,0.28)";
    g.lineWidth = 2;
    g.beginPath(); g.moveTo(-18, 8); g.lineTo(124, -26); g.stroke();
    g.strokeStyle = "#cbd5e1";
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(4, 34); g.lineTo(116, 4);
    for (let i = 0; i <= 4; i++) {
      const px = 8 + i * 26, py = 33 - i * 7;
      g.moveTo(px, py); g.lineTo(px, py + 24);
    }
    g.stroke();
    g.restore();
    FX.text(g, label, x + dir * 52, y - 8, { size: 9.5, weight: 900, font: FONT, color: "#f8fafc", line: INK, width: 2.8 });
  }

  /** Draws a tiny live animated wind pennant near the right-field foul pole reacting to park.windX. */
  function drawWindPennant(ctx, park, t) {
    const calm = FX.view.calm;
    const windX = Number(park && park.windX) || 0;
    const parkId = (park && park.id) || "slug_city";
    const px = 934, topY = 128, baseY = 193;

    ctx.save();
    // Slender metallic flagpole mounted behind RF wall rail
    ctx.strokeStyle = "#cbd5e1";
    ctx.lineWidth = 2.4;
    ctx.beginPath(); ctx.moveTo(px, baseY); ctx.lineTo(px, topY); ctx.stroke();
    FX.disc(ctx, px, topY, 3.0);
    ctx.fillStyle = park && park.accent ? park.accent : "#ffd54f";
    ctx.fill();

    // Determine pennant stream direction & flutter from windX
    const absW = Math.abs(windX);
    const dir = windX < -0.005 ? -1 : 1;
    const len = absW > 0.01 ? (22 + absW * 55) : (parkId === "dome" ? 13 : 16);
    const droop = absW > 0.01 ? 1.5 : (parkId === "dome" ? 12 : 7);
    const waveFreq = absW > 0.01 ? (9 + absW * 28) : (parkId === "dome" ? 0 : 2.8);
    const waveAmp = calm || parkId === "dome" ? 0 : (absW > 0.01 ? (3.2 + absW * 12) : 1.3);
    const w1 = Math.sin(t * waveFreq) * waveAmp;
    const w2 = Math.sin(t * waveFreq - 1.5) * waveAmp * 1.35;

    const tipX = px + dir * len;
    const tipY = topY + 6 + droop + w2;
    const midX = px + dir * len * 0.52;
    const midYTop = topY + 3 + droop * 0.42 + w1;
    const midYBot = topY + 12 + droop * 0.52 + w1 * 0.85;

    const flagCol = absW > 0.01 ? (windX > 0 ? "#fb923c" : "#38bdf8") : (parkId === "dome" ? "#e879f9" : "#ffd54f");
    ctx.beginPath();
    ctx.moveTo(px, topY + 2);
    ctx.quadraticCurveTo(midX, midYTop, tipX, tipY);
    ctx.quadraticCurveTo(midX, midYBot, px, topY + 14);
    ctx.closePath();
    FX.ink(ctx, flagCol, 1.1, INK);
    ctx.restore();
  }

  /** Live per-frame stadium layer: stars/dome-glow, floodlights/lighthouse, wind pennant, cheering crowd, jumbotron. */
  function drawLiveStadium(ctx, s, ui, t) {
    const calm = FX.view.calm;
    const park = getBallpark(s, ui);
    const parkId = park.id || "slug_city";

    // 1. Sky / Arena Live Atmosphere
    if (parkId !== "dome") {
      // Twinkling stars in outdoor sky (subtler in golden-hour sandlot)
      const starMaxA = parkId === "sandlot" ? 0.36 : 0.75;
      ctx.save();
      for (let i = 0; i < 28; i++) {
        const sx = -180 + FX.rnd(i * 41.3) * 1320;
        const sy = -110 + FX.rnd(i * 19.7) * 135;
        const tw = calm ? 0.55 : 0.25 + 0.75 * Math.pow(0.5 + 0.5 * Math.sin(t * (1.8 + FX.rnd(i * 7) * 2.4) + i * 2.1), 2);
        ctx.globalAlpha = tw * starMaxA;
        ctx.fillStyle = i % 5 === 0 ? "#ffe082" : "#e8f0ff";
        FX.disc(ctx, sx, sy, 0.9 + FX.rnd(i * 53) * 1.1); ctx.fill();
      }
      ctx.restore();
    } else {
      // Cyber Dome live pulsing ceiling LED halos
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      const p1 = calm ? 0.45 : (0.35 + 0.20 * Math.sin(t * 2.4));
      const p2 = calm ? 0.45 : (0.35 + 0.20 * Math.cos(t * 2.1));
      FX.glow(ctx, 210, 14, 145, "#00e5ff", p1 * 0.42);
      FX.glow(ctx, 750, 14, 145, "#e879f9", p2 * 0.42);
      FX.glow(ctx, 480, -30, 190, "#a855f7", p1 * 0.34);
      ctx.restore();
    }

    // 1b. Park-specific live environmental polish
    if (parkId === "harbor") {
      // Subtle animated rotating lighthouse beam & shimmering bay glints
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      const lhx = 838, lhy = 61;
      const sweep = calm ? 0.55 : (0.45 + 0.55 * Math.sin(t * 1.15));
      const bGrad = ctx.createLinearGradient(lhx, lhy, lhx - 190, lhy + 32);
      bGrad.addColorStop(0, `rgba(254, 240, 138, ${(0.28 * sweep).toFixed(3)})`);
      bGrad.addColorStop(1, "rgba(254, 240, 138, 0)");
      ctx.fillStyle = bGrad;
      FX.poly(ctx, [lhx, lhy - 4, lhx, lhy + 4, lhx - 195, lhy + 44, lhx - 185, lhy - 18]);
      ctx.fill();
      FX.glow(ctx, lhx, lhy, 30, "#fef08a", 0.36 + 0.18 * sweep);
      // Shimmering water sparkles in RF bay
      if (!calm) {
        for (let i = 0; i < 10; i++) {
          const wx = 440 + FX.rnd(i * 67.3) * 490;
          const wy = 132 + FX.rnd(i * 31.9) * 50;
          const al = Math.max(0, Math.sin(t * 2.8 + i * 1.7)) * 0.45;
          ctx.fillStyle = `rgba(186, 230, 253, ${al.toFixed(2)})`;
          ctx.fillRect(wx, wy, 10, 1.8);
        }
      }
      ctx.restore();
    } else if (parkId === "sandlot") {
      // Warm twinkling glow halos along the draped sandlot string lights
      ctx.save();
      const poles = [-220, 45, 290, 670, 915, 1180];
      for (let i = 0; i < poles.length - 1; i++) {
        if (poles[i] === 290 && poles[i + 1] === 670) continue;
        const p1 = poles[i], p2 = poles[i + 1];
        for (let b = 2; b <= 8; b += 2) {
          const u = b / 10;
          const bx = FX.lerp(p1, p2, u);
          const by = 84 + Math.sin(u * Math.PI) * 14;
          const flick = calm ? 0.32 : (0.24 + 0.12 * Math.sin(t * 3.2 + i * 2 + b));
          FX.glow(ctx, bx, by, 14, "#ffd180", flick);
        }
      }
      ctx.restore();
    }

    // 2. Volumetric additive stadium floodlight cones + lens halos (outdoor parks)
    if (parkId !== "dome") {
      const towers = [
        { x: -180, aimX: 160, aimY: 360 },
        { x: 105,  aimX: 340, aimY: 340 },
        { x: 855,  aimX: 620, aimY: 340 },
        { x: 1140, aimX: 800, aimY: 360 }
      ];
      const beamCol = parkId === "sandlot" ? "255, 234, 190" : (parkId === "harbor" ? "224, 244, 255" : "255, 250, 224");
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      for (let i = 0; i < towers.length; i++) {
        const tw = towers[i];
        const shimmer = calm ? 1 : 0.94 + Math.sin(t * 1.3 + i * 1.7) * 0.06;
        const beam = ctx.createLinearGradient(tw.x, -76, tw.aimX, tw.aimY);
        beam.addColorStop(0, `rgba(${beamCol}, ${(0.15 * shimmer).toFixed(3)})`);
        beam.addColorStop(0.45, `rgba(${beamCol}, ${(0.05 * shimmer).toFixed(3)})`);
        beam.addColorStop(1, `rgba(${beamCol}, 0)`);
        ctx.fillStyle = beam;
        FX.poly(ctx, [tw.x - 32, -74, tw.x + 32, -74, tw.aimX + 190, tw.aimY, tw.aimX - 190, tw.aimY]);
        ctx.fill();
        FX.glow(ctx, tw.x, -78, 72, parkId === "sandlot" ? "#ffe4b5" : "#fff8d6", 0.42 * shimmer);
      }
      ctx.restore();
    }

    // 3. Live Animated Cheering Crowd Rows (skip open bay water in Harbor RF)
    const youColors = getTeamColors(s, ui);
    const oppColors = getOpponentColors(s, ui);
    const msg = s.msg || "";
    const isHype = !s._title && (
      s.phase === "brawl" ||
      (s.derby && s.derby.fireball) ||
      (s.lastResult && (s.lastResult.barreled || s.lastResult.quality === "barreled") && s.msgT > 0) ||
      (/HOME RUN|TRIPLE|DOUBLE|YOU WIN|WEB GEM|STOLEN BASE|DOUBLE PLAY|SACRIFICE FLY|PAINTED CORNER|BRAWL WON|EJECTED|CHARGE THE MOUND|BUFF|UNLOCKED|FIREBALL/i.test(msg) && (s.msgT > 0 || s.status === "gameOver"))
    );
    const cheerAmp = calm ? 0 : (isHype ? 6.5 : 1.1);
    const shirts = [oppColors[0], youColors[0], "#fdd835", "#ffffff", "#43a047", "#fb8c00", "#26c6da", "#ab47bc"];
    const crowdLimitX = parkId === "harbor" ? 390 : 1280;
    ctx.save();
    for (let row = 0; row < 2; row++) {
      const baseY = 174 + row * 11;
      for (let i = 0; i < 66; i++) {
        const x = -180 + i * 20.5 + row * 10;
        if (x > crowdLimitX) continue;
        const wave = calm ? 0 : Math.sin(t * (isHype ? 11 : 2.3) - x * 0.015 + row * 1.4);
        const hop = isHype ? Math.abs(wave) * cheerAmp : Math.max(0, wave) * cheerAmp;
        const fy = baseY - hop;
        const col = shirts[(i * 7 + row * 3) % shirts.length];
        ctx.fillStyle = col;
        FX.disc(ctx, x, fy + 3, 3.6, 4.0); ctx.fill();
        if (isHype && !calm && hop > 2.2) {
          ctx.strokeStyle = col;
          ctx.lineWidth = 1.8;
          ctx.beginPath();
          ctx.moveTo(x - 3, fy + 1); ctx.lineTo(x - 6, fy - 5);
          ctx.moveTo(x + 3, fy + 1); ctx.lineTo(x + 6, fy - 5);
          ctx.stroke();
        }
        ctx.fillStyle = (i + row) % 3 === 0 ? "#8d5b3c" : "#f1c9a5";
        FX.disc(ctx, x, fy - 2.2, 2.2); ctx.fill();
      }
    }
    ctx.restore();

    // 3b. Live Animated Wind Pennant near right-field foul pole
    drawWindPennant(ctx, park, t);

    // 3c. Live Team-Colored Accents on Dugouts & Jumbotron Side Crests
    const leftLbl = s.isMultiplayer ? (getTeamLabel(s, 0) + " DUGOUT") : "YOU DUGOUT";
    const rightLbl = s.isMultiplayer ? (getTeamLabel(s, 1) + " DUGOUT") : (s.rivalTeam && s.rivalTeam.short ? (s.rivalTeam.short.toUpperCase() + " DUGOUT") : "CPU DUGOUT");
    if (youColors[0] !== YOU[0] || s.isMultiplayer) {
      paintDugout(ctx, 36, 444, 1, youColors[0], leftLbl);
      ctx.fillStyle = youColors[0];
      ctx.fillRect(357, 30, 4, 82);
    }
    if (oppColors[0] !== CPU[0] || s.isMultiplayer || s.rivalTeam) {
      paintDugout(ctx, 924, 444, -1, oppColors[0], rightLbl);
      ctx.fillStyle = oppColors[0];
      ctx.fillRect(599, 30, 4, 82);
    }

    // 4. Center-Field Live Stadium Jumbotron (364..596, 30..112)
    drawJumbotron(ctx, s, ui, t);
  }

  function drawJumbotron(ctx, s, ui, t) {
    const jx = 364, jy = 30, jw = 232, jh = 82;
    const calm = FX.view.calm;
    const pulse = calm ? 1 : 0.72 + 0.28 * Math.sin(t * 9);
    const youColors = getTeamColors(s, ui);
    const oppColors = getOpponentColors(s, ui);
    const park = getBallpark(s, ui);
    const parkTicker = `${String(park.name || "SLUG CITY PARK").toUpperCase()} · ${String(park.windLabel || "CALM").toUpperCase()}`;
    const msg = s.msg || "";
    const lr = s.lastResult;
    const lrBarreled = Boolean(lr && (lr.barreled || lr.quality === "barreled"));
    const lrDist = lr ? (lr.distance || lr.dist || 0) : 0;
    const cp = s.cpuPitch;
    const isDotFlight = s.phase === "pitchFlightCpu" && cp && (cp.accuracy === "dot" || cp.grade === "dot" || cp.isDot);
    const isMenuScreen = Boolean(s._title || s._customizer || ui.screen === "customizer" || ui.screen === "setup" || ui.screen === "league");

    ctx.save();
    FX.box(ctx, jx, jy, jw, jh, 5);
    ctx.fillStyle = "#070d1c";
    ctx.fill();
    ctx.clip();

    // Determine jumbotron banner mode
    let mode = "score";
    if (isMenuScreen) mode = "title";
    else if (s.phase === "brawl" || (/CHARGE THE MOUND/i.test(msg) && s.msgT > 0)) mode = "brawl";
    else if (/BRAWL WON|EJECTED/i.test(msg) && s.msgT > 0) mode = "brawl_win";
    else if (/KO'D|KNOCKED OUT|NEW PITCHER/i.test(msg) && s.msgT > 0) mode = "brawl_ko";
    else if (/UMPIRE WARNING|BOTH BENCHES WARNED|WARNED!/i.test(msg) && s.msgT > 0) mode = "warning";
    else if (s.activeBuff && (s.phase === "dugoutGame" || (/DUGOUT BUFF|BUFF ACTIVE|BUFF UNLOCKED|UNLOCKED:/i.test(msg) && s.msgT > 0))) mode = "buff";
    else if (lrBarreled && s.msgT > 0) mode = "barrel";
    else if (/HOME RUN|FIREBALL HR/i.test(msg) && s.msgT > 0) mode = "hr";
    else if (/DOUBLE PLAY/i.test(msg) && s.msgT > 0) mode = "dp";
    else if (/WEB GEM|DIVING CATCH|ROBBERY/i.test(msg) && s.msgT > 0) mode = "webgem";
    else if (/STOLEN BASE|STEALS/i.test(msg) && s.msgT > 0) mode = "steal";
    else if (/CAUGHT STEALING|GUNNED DOWN/i.test(msg) && s.msgT > 0) mode = "cs";
    else if (/SACRIFICE FLY|SAC FLY/i.test(msg) && s.msgT > 0) mode = "sacfly";
    else if ((/PAINTED CORNER|DOT!/i.test(msg) && s.msgT > 0) || isDotFlight) mode = "dot";
    else if (/STRIKEOUT|STRIKE THREE/i.test(msg) && s.msgT > 0) mode = "k";
    else if (/WALK|BALL FOUR/i.test(msg) && s.msgT > 0) mode = "walk";
    else if (s.mode === "derby") mode = "derby";
    else if (s.mode === "bp") mode = "bp";

    if (mode === "brawl") {
      ctx.fillStyle = FX.fade(ctx, jx, jy, jx + jw, jy + jh, ["#450712", "#6e1308", "#3a0610"]);
      ctx.fillRect(jx, jy, jw, jh);
      FX.glow(ctx, jx + jw * 0.5, jy + jh * 0.5, 96, "#ff5252", 0.45 * pulse);
      FX.text(ctx, "🥊 CHARGE THE MOUND! 🥊", jx + jw * 0.5, jy + 32, { size: 17.5, weight: 900, font: FONT, color: "#ffd54f", line: "#2b0308", width: 3.4, fit: jw - 12 });
      FX.text(ctx, "BENCHES CLEARING · 1v1 SHOWDOWN!", jx + jw * 0.5, jy + 62, { size: 10.5, weight: 900, font: FONT, color: "#ff8a80", fit: jw - 14 });
      ctx.strokeStyle = `rgba(255, 82, 82, ${(0.55 + 0.45 * pulse).toFixed(2)})`;
      ctx.lineWidth = 3.2;
      ctx.strokeRect(jx + 2, jy + 2, jw - 4, jh - 4);

    } else if (mode === "warning") {
      ctx.fillStyle = FX.fade(ctx, jx, jy, jx + jw, jy + jh, ["#3d1d04", "#5c1111", "#3d1d04"]);
      ctx.fillRect(jx, jy, jw, jh);
      FX.glow(ctx, jx + jw * 0.5, jy + jh * 0.5, 92, "#ffab40", 0.40 * pulse);
      FX.text(ctx, "⚠️ UMPIRE WARNING! ⚠️", jx + jw * 0.5, jy + 32, { size: 18, weight: 900, font: FONT, color: "#ffd54f", line: "#2b0a04", width: 3.2, fit: jw - 12 });
      FX.text(ctx, "NEXT HBP TRIGGERS A MOUND BRAWL!", jx + jw * 0.5, jy + 62, { size: 10, weight: 900, font: FONT, color: "#ffcc80", fit: jw - 14 });
      ctx.strokeStyle = `rgba(255, 171, 64, ${(0.55 + 0.45 * pulse).toFixed(2)})`;
      ctx.lineWidth = 3;
      ctx.strokeRect(jx + 2, jy + 2, jw - 4, jh - 4);

    } else if (mode === "brawl_win") {
      ctx.fillStyle = FX.fade(ctx, jx, jy, jx + jw, jy + jh, ["#072e1c", "#2d2a06", "#072e1c"]);
      ctx.fillRect(jx, jy, jw, jh);
      FX.glow(ctx, jx + jw * 0.5, jy + jh * 0.5, 96, "#69f0ae", 0.42 * pulse);
      FX.text(ctx, "🏆 BRAWL WON! EJECTED!", jx + jw * 0.5, jy + 32, { size: 18, weight: 900, font: FONT, color: "#ffd54f", line: "#052010", width: 3.2, fit: jw - 12 });
      FX.text(ctx, "CROWD GOES WILD · BATTER TOSSED!", jx + jw * 0.5, jy + 62, { size: 10.5, weight: 900, font: FONT, color: "#b9f6ca", fit: jw - 14 });
      ctx.strokeStyle = `rgba(105, 240, 174, ${(0.55 + 0.45 * pulse).toFixed(2)})`;
      ctx.lineWidth = 3;
      ctx.strokeRect(jx + 2, jy + 2, jw - 4, jh - 4);

    } else if (mode === "brawl_ko") {
      ctx.fillStyle = FX.fade(ctx, jx, jy, jx + jw, jy + jh, ["#380812", "#4d1808", "#2d060e"]);
      ctx.fillRect(jx, jy, jw, jh);
      FX.glow(ctx, jx + jw * 0.5, jy + jh * 0.5, 92, "#ff5252", 0.40 * pulse);
      FX.text(ctx, "💥 KO'D! NEW PITCHER!", jx + jw * 0.5, jy + 32, { size: 19, weight: 900, font: FONT, color: "#ff7066", line: "#1f0408", width: 3.2, fit: jw - 12 });
      FX.text(ctx, "BULLPEN CALLED · SHAKE IT OFF!", jx + jw * 0.5, jy + 62, { size: 10.5, weight: 900, font: FONT, color: "#ffccbc", fit: jw - 14 });
      ctx.strokeStyle = "#ff5252";
      ctx.lineWidth = 3;
      ctx.strokeRect(jx + 2, jy + 2, jw - 4, jh - 4);

    } else if (mode === "buff") {
      ctx.fillStyle = FX.fade(ctx, jx, jy, jx + jw, jy + jh, ["#062236", "#292205", "#062236"]);
      ctx.fillRect(jx, jy, jw, jh);
      FX.glow(ctx, jx + jw * 0.5, jy + jh * 0.5, 95, "#ffd54f", 0.38 * pulse);
      FX.text(ctx, "⚡ DUGOUT BUFF ACTIVE! ⚡", jx + jw * 0.5, jy + 32, { size: 17.5, weight: 900, font: FONT, color: "#ffd54f", line: "#051929", width: 3.2, fit: jw - 12 });
      const bLbl = (s.activeBuff && (s.activeBuff.label || s.activeBuff.name || s.activeBuff.desc)) || "INNING BOOST ENGAGED!";
      FX.text(ctx, String(bLbl).toUpperCase(), jx + jw * 0.5, jy + 62, { size: 11.5, weight: 900, font: FONT, color: "#80f5ff", fit: jw - 14 });
      ctx.strokeStyle = `rgba(0, 229, 255, ${(0.55 + 0.45 * pulse).toFixed(2)})`;
      ctx.lineWidth = 3;
      ctx.strokeRect(jx + 2, jy + 2, jw - 4, jh - 4);

    } else if (mode === "barrel") {
      ctx.fillStyle = FX.fade(ctx, jx, jy, jx + jw, jy + jh, ["#07243b", "#1c1340", "#3b2307"]);
      ctx.fillRect(jx, jy, jw, jh);
      FX.glow(ctx, jx + jw * 0.5, jy + jh * 0.5, 95, "#00e5ff", 0.35 * pulse);
      FX.text(ctx, "⚡ BARRELED! ⚡", jx + jw * 0.5, jy + 32, { size: 22, weight: 900, font: FONT, color: "#ffd54f", line: "#006064", width: 3.5, fit: jw - 16 });
      const evStr = lr && lr.exitVelo ? `EV ${Math.round(lr.exitVelo)} MPH  ·  ${Math.round(lrDist)} FT` : "CRUSHED!";
      FX.text(ctx, evStr, jx + jw * 0.5, jy + 62, { size: 12.5, weight: 900, font: FONT, color: "#80f5ff", fit: jw - 18 });
      ctx.strokeStyle = `rgba(0, 229, 255, ${(0.55 + 0.45 * pulse).toFixed(2)})`;
      ctx.lineWidth = 3;
      ctx.strokeRect(jx + 2, jy + 2, jw - 4, jh - 4);

    } else if (mode === "hr") {
      const isFire = Boolean(s.derby && s.derby.fireball);
      ctx.fillStyle = FX.fade(ctx, jx, jy, jx + jw, jy + jh, isFire ? ["#4a0e2e", "#7c2d12", "#4a0e2e"] : ["#3b1228", "#4d2b06", "#3b1228"]);
      ctx.fillRect(jx, jy, jw, jh);
      FX.glow(ctx, jx + jw * 0.5, jy + jh * 0.5, 95, isFire ? "#ff6d00" : "#ffd54f", 0.42 * pulse);
      FX.text(ctx, isFire ? "🔥 FIREBALL HR! 🔥" : "★ HOME RUN! ★", jx + jw * 0.5, jy + 33, { size: 22, weight: 900, font: FONT, color: "#ffe066", line: "#7c2d12", width: 3.5, fit: jw - 16 });
      const distStr = lrDist ? `${Math.round(lrDist)} FEET · OUTTA HERE!` : "GOING, GOING, GONE!";
      FX.text(ctx, distStr, jx + jw * 0.5, jy + 62, { size: 12, weight: 900, font: FONT, color: "#fff59d", fit: jw - 18 });
      ctx.strokeStyle = `rgba(255, 213, 79, ${(0.5 + 0.5 * pulse).toFixed(2)})`;
      ctx.lineWidth = 3;
      ctx.strokeRect(jx + 2, jy + 2, jw - 4, jh - 4);

    } else if (mode === "dp") {
      ctx.fillStyle = FX.fade(ctx, jx, jy, jx + jw, jy + jh, ["#0a1f44", "#1b3a7a", "#0a1f44"]);
      ctx.fillRect(jx, jy, jw, jh);
      FX.glow(ctx, jx + jw * 0.5, jy + jh * 0.5, 95, "#00e5ff", 0.36 * pulse);
      FX.text(ctx, "⚡ DOUBLE PLAY! ⚡", jx + jw * 0.5, jy + 33, { size: 21, weight: 900, font: FONT, color: "#ffd54f", line: "#081c40", width: 3.4, fit: jw - 14 });
      FX.text(ctx, "TURN TWO · INNING KILLER!", jx + jw * 0.5, jy + 62, { size: 11.5, weight: 900, font: FONT, color: "#80f5ff", fit: jw - 16 });
      ctx.strokeStyle = `rgba(255, 213, 79, ${(0.55 + 0.45 * pulse).toFixed(2)})`;
      ctx.lineWidth = 3;
      ctx.strokeRect(jx + 2, jy + 2, jw - 4, jh - 4);

    } else if (mode === "webgem") {
      ctx.fillStyle = FX.fade(ctx, jx, jy, jx + jw, jy + jh, ["#062e26", "#0b4642", "#07263a"]);
      ctx.fillRect(jx, jy, jw, jh);
      FX.glow(ctx, jx + jw * 0.5, jy + jh * 0.5, 95, "#69f0ae", 0.38 * pulse);
      FX.text(ctx, "★ WEB GEM! ★", jx + jw * 0.5, jy + 33, { size: 23, weight: 900, font: FONT, color: "#69f0ae", line: "#04261c", width: 3.4, fit: jw - 14 });
      FX.text(ctx, "HIGHLIGHT REEL DIVING GRAB!", jx + jw * 0.5, jy + 62, { size: 11.5, weight: 900, font: FONT, color: "#b9f6ca", fit: jw - 16 });
      ctx.strokeStyle = `rgba(105, 240, 174, ${(0.55 + 0.45 * pulse).toFixed(2)})`;
      ctx.lineWidth = 3;
      ctx.strokeRect(jx + 2, jy + 2, jw - 4, jh - 4);

    } else if (mode === "steal") {
      ctx.fillStyle = FX.fade(ctx, jx, jy, jx + jw, jy + jh, ["#0b2b18", "#2d3b08", "#0b2b18"]);
      ctx.fillRect(jx, jy, jw, jh);
      FX.glow(ctx, jx + jw * 0.5, jy + jh * 0.5, 90, "#ffd54f", 0.35 * pulse);
      FX.text(ctx, "⚡ STOLEN BASE! ⚡", jx + jw * 0.5, jy + 33, { size: 20.5, weight: 900, font: FONT, color: "#69f0ae", line: "#052010", width: 3.2, fit: jw - 14 });
      FX.text(ctx, "BLAZING SPEED ON THE PATHS!", jx + jw * 0.5, jy + 62, { size: 11, weight: 900, font: FONT, color: "#fff59d", fit: jw - 16 });
      ctx.strokeStyle = `rgba(105, 240, 174, ${(0.55 + 0.45 * pulse).toFixed(2)})`;
      ctx.lineWidth = 3;
      ctx.strokeRect(jx + 2, jy + 2, jw - 4, jh - 4);

    } else if (mode === "cs") {
      ctx.fillStyle = FX.fade(ctx, jx, jy, jx + jw, jy + jh, ["#320912", "#4a121b", "#290810"]);
      ctx.fillRect(jx, jy, jw, jh);
      FX.glow(ctx, jx + jw * 0.5, jy + jh * 0.5, 88, "#ff5252", 0.34 * pulse);
      FX.text(ctx, "CAUGHT STEALING!", jx + jw * 0.5, jy + 33, { size: 20, weight: 900, font: FONT, color: "#ff7066", line: "#180408", width: 3.2, fit: jw - 14 });
      FX.text(ctx, "GUNNED DOWN AT THE BAG!", jx + jw * 0.5, jy + 62, { size: 11.5, weight: 900, font: FONT, color: "#ffcdd2", fit: jw - 16 });
      ctx.strokeStyle = "#ff5252";
      ctx.lineWidth = 2.8;
      ctx.strokeRect(jx + 2, jy + 2, jw - 4, jh - 4);

    } else if (mode === "sacfly") {
      ctx.fillStyle = FX.fade(ctx, jx, jy, jx + jw, jy + jh, ["#2e1c06", "#4a2c09", "#241606"]);
      ctx.fillRect(jx, jy, jw, jh);
      FX.glow(ctx, jx + jw * 0.5, jy + jh * 0.5, 90, "#ffab40", 0.35 * pulse);
      FX.text(ctx, "★ SACRIFICE FLY! ★", jx + jw * 0.5, jy + 33, { size: 20, weight: 900, font: FONT, color: "#ffd54f", line: "#331a00", width: 3.2, fit: jw - 14 });
      FX.text(ctx, "TAG UP · RUN COMES HOME!", jx + jw * 0.5, jy + 62, { size: 11.5, weight: 900, font: FONT, color: "#ffe082", fit: jw - 16 });
      ctx.strokeStyle = "#ffab40";
      ctx.lineWidth = 2.8;
      ctx.strokeRect(jx + 2, jy + 2, jw - 4, jh - 4);

    } else if (mode === "dot") {
      ctx.fillStyle = FX.fade(ctx, jx, jy, jx + jw, jy + jh, ["#082038", "#2d2207", "#082038"]);
      ctx.fillRect(jx, jy, jw, jh);
      FX.glow(ctx, jx + jw * 0.5, jy + jh * 0.5, 92, "#ffd54f", 0.38 * pulse);
      FX.text(ctx, "🎯 PAINTED CORNER!", jx + jw * 0.5, jy + 33, { size: 19.5, weight: 900, font: FONT, color: "#ffd54f", line: "#071b2e", width: 3.2, fit: jw - 14 });
      FX.text(ctx, "PINPOINT DOT ON THE BLACK!", jx + jw * 0.5, jy + 62, { size: 11, weight: 900, font: FONT, color: "#80f5ff", fit: jw - 16 });
      ctx.strokeStyle = `rgba(255, 213, 79, ${(0.55 + 0.45 * pulse).toFixed(2)})`;
      ctx.lineWidth = 3;
      ctx.strokeRect(jx + 2, jy + 2, jw - 4, jh - 4);

    } else if (mode === "k") {
      ctx.fillStyle = "#290a12";
      ctx.fillRect(jx, jy, jw, jh);
      FX.text(ctx, "STRIKE THREE!", jx + jw * 0.5, jy + 34, { size: 22, weight: 900, font: FONT, color: "#ff5252", line: "#000", width: 3, fit: jw - 18 });
      FX.text(ctx, "K · SIT DOWN!", jx + jw * 0.5, jy + 62, { size: 12, weight: 900, font: FONT, color: "#ffab91" });
      ctx.strokeStyle = "#ef5350"; ctx.lineWidth = 2.5; ctx.strokeRect(jx + 2, jy + 2, jw - 4, jh - 4);

    } else if (mode === "walk") {
      ctx.fillStyle = "#08291d";
      ctx.fillRect(jx, jy, jw, jh);
      FX.text(ctx, "BALL FOUR — WALK!", jx + jw * 0.5, jy + 36, { size: 19, weight: 900, font: FONT, color: "#69f0ae", line: "#000", width: 3, fit: jw - 16 });
      FX.text(ctx, "TAKE YOUR BASE", jx + jw * 0.5, jy + 62, { size: 11.5, weight: 900, font: FONT, color: "#b9f6ca" });
      ctx.strokeStyle = "#69f0ae"; ctx.lineWidth = 2.5; ctx.strokeRect(jx + 2, jy + 2, jw - 4, jh - 4);

    } else if (mode === "derby") {
      const db = s.derby || { outsLeft: 10, hrs: 0, score: 0, streak: 0, fireball: false };
      ctx.fillStyle = db.fireball
        ? FX.fade(ctx, jx, jy, jx + jw, jy + jh, ["#3b0a28", "#6b2109", "#3b0a28"])
        : FX.fade(ctx, jx, jy, jx + jw, jy + jh, ["#1d0d08", "#30160b", "#180b08"]);
      ctx.fillRect(jx, jy, jw, jh);
      if (db.fireball) FX.glow(ctx, jx + jw * 0.5, jy + jh * 0.5, 92, "#ff6d00", 0.36 * pulse);
      FX.text(ctx, db.fireball ? "🔥 FIREBALL 2X ACTIVE! 🔥" : "HOME RUN DERBY", jx + jw * 0.5, jy + 22, {
        size: 14, weight: 900, font: FONT, color: db.fireball ? "#ffd54f" : "#ff9800", fit: jw - 14
      });
      FX.text(ctx, `HR ${db.hrs}  ·  ${db.score} PTS  ·  ${db.outsLeft} OUTS`, jx + jw * 0.5, jy + 48, {
        size: 13, weight: 900, font: FONT, color: "#fff8e1", fit: jw - 14
      });
      ctx.fillStyle = "rgba(255,255,255,0.06)";
      ctx.fillRect(jx, jy + 66, jw, 16);
      FX.text(ctx, parkTicker, jx + jw * 0.5, jy + 74.5, { size: 8.5, weight: 700, font: FONT, color: "#fdba74", fit: jw - 12 });
      ctx.strokeStyle = db.fireball ? "#ff6d00" : "rgba(255,152,0,0.55)"; ctx.lineWidth = 2; ctx.strokeRect(jx + 2, jy + 2, jw - 4, jh - 4);

    } else if (mode === "bp") {
      ctx.fillStyle = "#071a2d";
      ctx.fillRect(jx, jy, jw, jh);
      FX.text(ctx, "BATTING PRACTICE", jx + jw * 0.5, jy + 22, { size: 15, weight: 900, font: FONT, color: "#00e5ff" });
      const bp = s.bp || ui.bpStats || {};
      const st = s.stats || {};
      const hrs = bp.hrs !== undefined ? bp.hrs : (Array.isArray(st.hrs) ? st.hrs[0] : (st.hrs || 0));
      const barls = bp.barrels !== undefined ? bp.barrels : (st.barrels || 0);
      const strk = bp.streak !== undefined ? bp.streak : (st.bpStreak !== undefined ? st.bpStreak : (s.streak || 0));
      FX.text(ctx, `HR ${hrs}   ·   BARRELS ${barls}   ·   STREAK ${strk}`, jx + jw * 0.5, jy + 48, { size: 12.5, weight: 900, font: FONT, color: "#ffd54f", fit: jw - 16 });
      ctx.fillStyle = "rgba(255,255,255,0.06)";
      ctx.fillRect(jx, jy + 66, jw, 16);
      FX.text(ctx, parkTicker, jx + jw * 0.5, jy + 74.5, { size: 8.5, weight: 700, font: FONT, color: "#94a3b8", fit: jw - 12 });
      ctx.strokeStyle = "rgba(0,229,255,0.55)"; ctx.lineWidth = 2; ctx.strokeRect(jx + 2, jy + 2, jw - 4, jh - 4);

    } else if (mode === "title") {
      ctx.fillStyle = "#09152b";
      ctx.fillRect(jx, jy, jw, jh);
      FX.text(ctx, "TONIGHT UNDER THE LIGHTS", jx + jw * 0.5, jy + 22, { size: 10.5, weight: 900, font: FONT, color: "#90caf9" });
      FX.text(ctx, "PLAY BALL!", jx + jw * 0.5, jy + 47, { size: 22, weight: 900, font: FONT, color: park.accent || "#ffd54f", line: "#000", width: 3 });
      ctx.fillStyle = "rgba(255,255,255,0.06)";
      ctx.fillRect(jx, jy + 66, jw, 16);
      FX.text(ctx, parkTicker, jx + jw * 0.5, jy + 74.5, { size: 8.5, weight: 700, font: FONT, color: "#94a3b8", fit: jw - 12 });

    } else {
      // Live game LED scoreboard
      ctx.fillStyle = "#081226";
      ctx.fillRect(jx, jy, jw, jh);
      ctx.fillStyle = "#102142";
      ctx.fillRect(jx, jy, jw, 20);
      const halfSym = s.half === "top" ? "▲" : "▼";
      const inn = s.inning || 1;
      FX.text(ctx, `INNING ${halfSym}${inn}   ·   ${s.balls || 0}-${s.strikes || 0}   ·   ${(s.outs && s.outs[s.half === "top" ? 0 : 1]) || 0} OUT`, jx + jw * 0.5, jy + 10.5, {
        size: 10, weight: 900, font: FONT, color: "#ffd54f", fit: jw - 12
      });
      const sc0 = s.score ? s.score[0] : 0;
      const sc1 = s.score ? s.score[1] : 0;
      const lbl0 = getTeamLabel(s, 0);
      const lbl1 = getTeamLabel(s, 1);
      ctx.save();
      FX.box(ctx, jx + 12, jy + 26, 94, 34, 4);
      ctx.fillStyle = youColors[0];
      ctx.globalAlpha = 0.44;
      ctx.fill();
      FX.box(ctx, jx + 126, jy + 26, 94, 34, 4);
      ctx.fillStyle = oppColors[0];
      ctx.globalAlpha = 0.42;
      ctx.fill();
      ctx.restore();
      FX.text(ctx, lbl0, jx + 38, jy + 44, { size: 12.5, weight: 900, font: FONT, color: youColors[3] || "#93c5fd", fit: 44 });
      FX.text(ctx, String(sc0), jx + 88, jy + 44, { size: 22, weight: 900, font: FONT, color: "#ffffff" });
      FX.text(ctx, lbl1, jx + 152, jy + 44, { size: 12.5, weight: 900, font: FONT, color: oppColors[3] || "#fca5a5", fit: 44 });
      FX.text(ctx, String(sc1), jx + 202, jy + 44, { size: 22, weight: 900, font: FONT, color: "#ffffff" });
      // Dynamic Park + Wind Ticker bar
      ctx.fillStyle = "rgba(255,255,255,0.06)";
      ctx.fillRect(jx, jy + 66, jw, 16);
      FX.text(ctx, parkTicker, jx + jw * 0.5, jy + 74.5, { size: 8.5, weight: 700, font: FONT, color: "#cbd5e1", fit: jw - 12 });
    }

    // Subtle LED scanline overlay
    ctx.fillStyle = "rgba(0,0,0,0.16)";
    for (let sy = jy; sy < jy + jh; sy += 3) {
      ctx.fillRect(jx, sy, jw, 1);
    }
    ctx.restore();
  }

  // =========================================================================
  // 2. FULL 7-MAN FIELD DEFENSE & ANIMATED BASERUNNERS
  // =========================================================================

  function getHitBallTarget(s) {
    const hb = s.hitBall;
    if (!hb) return null;
    const sp = Math.abs(hb.spray || 0) > 1.6 ? (hb.spray * Math.PI / 180) : (hb.spray || 0);
    const depth = FX.clamp((hb.dist || 260) / 405, 0.16, 1.28);
    const tx = PLATE.x + sp * 355 * Math.min(1.15, depth);
    const ty = FX.lerp(PLATE.y - 10, 226, Math.min(1.18, depth));
    return { x: tx, y: ty };
  }

  function normalizeBaseIdx(b) {
    if (b === "1B" || b === "1b") return 1;
    if (b === "2B" || b === "2b") return 2;
    if (b === "3B" || b === "3b") return 3;
    if (b === "HOME" || b === "home" || b === "HP" || b === 0 || b === 4) return 4;
    const n = Number(b);
    return (n >= 1 && n <= 4) ? n : 1;
  }

  function drawFielder(ctx, x, y, sc, colors, reach, shiftX, bob, stridePhase, throwPose) {
    ctx.save();
    ctx.translate(x + shiftX, y);
    ctx.scale(sc, sc);
    FX.shadow(ctx, 0, 2, 12, 4, 0.28);

    const running = stridePhase !== undefined && stridePhase !== null;
    const legSwing = running ? Math.sin(stridePhase) * 7 : 0;
    const hop = running ? Math.abs(Math.cos(stridePhase)) * 3.2 : 0;
    const yOff = bob - hop;

    // Legs (animated running stride when chasing, ready stance otherwise)
    if (running) {
      ctx.strokeStyle = colors[1]; ctx.lineWidth = 5.5;
      ctx.beginPath();
      ctx.moveTo(-4, -18 + yOff); ctx.lineTo(-4 - legSwing, 0);
      ctx.moveTo(4, -18 + yOff); ctx.lineTo(4 + legSwing, 0);
      ctx.stroke();
      ctx.fillStyle = "#111827";
      FX.disc(ctx, -4 - legSwing, 1, 4.5, 2.2); ctx.fill();
      FX.disc(ctx, 4 + legSwing, 1, 4.5, 2.2); ctx.fill();
    } else {
      ctx.fillStyle = colors[1];
      FX.box(ctx, -8, -19 + yOff, 6, 19 - yOff, 2); ctx.fill();
      FX.box(ctx, 2, -19 + yOff, 6, 19 - yOff, 2); ctx.fill();
      ctx.fillStyle = "#111827";
      FX.disc(ctx, -5, 1, 4.5, 2.2); ctx.fill();
      FX.disc(ctx, 5, 1, 4.5, 2.2); ctx.fill();
    }

    // Jersey torso
    FX.box(ctx, -10, -41 + yOff, 20, 24, 6);
    FX.ink(ctx, colors[0], 1.5, INK);
    // Head & cap
    FX.disc(ctx, 0, -48 + yOff, 6.5); FX.ink(ctx, "#f1c9a5", 1.3, INK);
    ctx.fillStyle = colors[2];
    FX.disc(ctx, 0, -52 + yOff, 7.2, 4.2); ctx.fill();
    ctx.fillRect(-5, -52 + yOff, 11, 2.6);

    // Throwing arm cocked up during active throw meter
    if (throwPose === "cocked") {
      ctx.strokeStyle = colors[0]; ctx.lineWidth = 4.6;
      ctx.beginPath(); ctx.moveTo(-9, -36 + yOff); ctx.lineTo(-18, -48 + yOff); ctx.stroke();
      FX.disc(ctx, -18, -49 + yOff, 3.8); FX.ink(ctx, "#ffffff", 1, "#334155");
    } else if (throwPose === "follow") {
      ctx.strokeStyle = colors[0]; ctx.lineWidth = 4.6;
      ctx.beginPath(); ctx.moveTo(-9, -36 + yOff); ctx.lineTo(14, -26 + yOff); ctx.stroke();
    }

    // Glove arm reaching toward incoming batted ball
    const gx = 12 + reach * 4 + (running ? -legSwing * 0.4 : 0);
    const gy = -34 + yOff - reach * 22;
    ctx.strokeStyle = colors[0];
    ctx.lineWidth = 4.5;
    ctx.beginPath(); ctx.moveTo(8, -36 + yOff); ctx.lineTo(gx, gy); ctx.stroke();
    FX.disc(ctx, gx, gy, 6.8 + reach * 1.4);
    FX.ink(ctx, "#8a5a2e", 1.6, "#4a2c10");
    ctx.restore();
  }

  /** Athletic horizontal airborne diving pose stretched along (dx, dy) with outstretched leather glove. */
  function drawDivingFielder(ctx, x, y, sc, colors, dx, dy, diveT, diveDur) {
    const dur = Math.max(0.15, diveDur || 0.42);
    const frac = FX.clamp(1 - (diveT || 0) / dur, 0, 1);
    const airZ = Math.sin(frac * Math.PI) * 14;
    const ang = Math.atan2((dy || 0) * 0.45, dx || 1);
    const flipY = Math.cos(ang) < 0 ? -1 : 1;

    ctx.save();
    ctx.translate(x, y);
    ctx.scale(sc, sc);
    // Elongated diving shadow on turf directly below airborne body
    FX.shadow(ctx, 0, 4, 24, 6.5, 0.34);

    ctx.translate(0, -10 - airZ);
    ctx.rotate(ang);
    ctx.scale(1, flipY);

    // Trailing extended legs & cleats
    ctx.strokeStyle = colors[1]; ctx.lineWidth = 5.8;
    ctx.beginPath();
    ctx.moveTo(-10, -2); ctx.lineTo(-32, -5);
    ctx.moveTo(-10, 3);  ctx.lineTo(-30, 6);
    ctx.stroke();
    ctx.fillStyle = "#111827";
    FX.disc(ctx, -33, -5, 4.2, 2.4); ctx.fill();
    FX.disc(ctx, -31, 6, 4.2, 2.4); ctx.fill();

    // Horizontal torso stretched in full layout
    FX.box(ctx, -12, -9, 25, 17, 6);
    FX.ink(ctx, colors[0], 1.6, INK);
    // White jersey stripe
    ctx.strokeStyle = "rgba(255,255,255,0.38)"; ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.moveTo(-8, 0); ctx.lineTo(10, 0); ctx.stroke();

    // Head & cap looking forward toward glove
    FX.disc(ctx, 18, -3, 6.4); FX.ink(ctx, "#f1c9a5", 1.3, INK);
    ctx.fillStyle = colors[2];
    FX.disc(ctx, 17, -6, 6.8, 4.0); ctx.fill();
    ctx.fillRect(18, -6, 7.5, 2.5);

    // Fully outstretched glove arm reaching ahead!
    ctx.strokeStyle = colors[0]; ctx.lineWidth = 4.8;
    ctx.beginPath(); ctx.moveTo(10, 3); ctx.lineTo(31, 2); ctx.stroke();
    FX.glow(ctx, 34, 2, 14, "#00e5ff", 0.35);
    FX.disc(ctx, 34, 2, 8.2, 7.0);
    FX.ink(ctx, "#8a5a2e", 1.8, "#4a2c10");
    FX.disc(ctx, 35, 2, 3.8);
    ctx.fillStyle = "rgba(40, 22, 8, 0.55)"; ctx.fill();
    ctx.restore();
  }

  function drawDefense(ctx, s, t, ui) {
    const calm = FX.view.calm;
    const youColors = getTeamColors(s, ui);
    const oppColors = getOpponentColors(s, ui);
    const defColors = (s.half !== "top" && s.mode !== "bp" && s.mode !== "derby") ? youColors : oppColors;
    const hbTarget = s.hitBall ? getHitBallTarget(s) : null;
    const isFieldPlay = s.phase === "fieldPlay" && Boolean(s.fieldPlay);
    const fp = isFieldPlay ? s.fieldPlay : null;
    const isFieldingSwing = s.phase === "fieldSwing";
    const fieldQ = isFieldingSwing ? FX.clamp((s.fieldT || 0) / (s.fieldDur || 1.5), 0, 1) : 0;

    // Pick closest fielder to incoming batted ball
    let closestIdx = -1, bestDist = 1e9;
    if (isFieldPlay && fp.fielderIdx !== undefined) {
      closestIdx = fp.fielderIdx;
    } else if (hbTarget) {
      for (let i = 0; i < FIELDERS.length; i++) {
        const d = Math.hypot(FIELDERS[i].x - hbTarget.x, FIELDERS[i].y - hbTarget.y);
        if (d < bestDist) { bestDist = d; closestIdx = i; }
      }
    } else if (isFieldingSwing) {
      closestIdx = 6; // RF / right-center glove catch
    }

    for (let i = 0; i < FIELDERS.length; i++) {
      const f = FIELDERS[i];
      const bob = calm ? 0 : Math.sin(t * 3.4 + i * 1.3) * 1.2;

      if (isFieldPlay && i === closestIdx) {
        const fx = fp.fx !== undefined ? fp.fx : f.x;
        const fy = fp.fy !== undefined ? fp.fy : f.y;
        const sc = FX.clamp(0.62 + ((fy - 235) / 285) * 0.34, 0.62, 0.98);
        const pulse = calm ? 1 : 0.78 + 0.22 * Math.sin(t * 9);
        const ringCol = fp.stage === "throw" ? "#ffd54f" : "#00e5ff";

        // Glowing cyan/gold under-foot control ring
        ctx.save();
        FX.glow(ctx, fx, fy + 2, 26 * sc, ringCol, 0.38 * pulse);
        ctx.strokeStyle = ringCol;
        ctx.lineWidth = 2.4;
        FX.disc(ctx, fx, fy + 2, 18 * sc, 7.5 * sc);
        ctx.stroke();
        ctx.strokeStyle = "rgba(255,255,255,0.8)";
        ctx.lineWidth = 1.1;
        FX.disc(ctx, fx, fy + 2, 13.5 * sc, 5.5 * sc);
        ctx.stroke();

        // Subtle directional chevron arrow pointing toward mouse cursor while steering in chase
        if (fp.stage === "chase" && !(fp.diveT > 0)) {
          const curX = fp.mouseX !== undefined ? fp.mouseX : (ui && ui.worldX !== undefined ? ui.worldX : (ui && ui.mouseX !== undefined ? ui.mouseX : fp.landX));
          const curY = fp.mouseY !== undefined ? fp.mouseY : (ui && ui.worldY !== undefined ? ui.worldY : (ui && ui.mouseY !== undefined ? ui.mouseY : fp.landY));
          if (curX !== undefined && curY !== undefined) {
            const dx = curX - fx, dy = curY - fy;
            const d = Math.hypot(dx, dy);
            if (d > 14) {
              const a = Math.atan2(dy, dx);
              const tipX = fx + Math.cos(a) * (24 * sc);
              const tipY = fy + 2 + Math.sin(a) * (12 * sc);
              ctx.save();
              ctx.translate(tipX, tipY);
              ctx.rotate(a);
              FX.poly(ctx, [8, 0, -3, -5, -1, 0, -3, 5]);
              FX.ink(ctx, "#80f5ff", 1.2, INK);
              ctx.restore();
            }
          }
        }
        ctx.restore();

        // Diving pose OR active running/throwing fielder
        if (fp.diveT > 0) {
          const dKey = `dive_${s.inning}_${s.outs ? s.outs[1] : 0}_${Math.round(fp.landX || 0)}_${Math.round(fp.landY || 0)}`;
          if (look.diveKey !== dKey) {
            look.diveKey = dKey;
            FX.diveSpray(fx, fy + 2, fp.diveDx || 1, fp.diveDy || 0);
          }
          drawDivingFielder(ctx, fx, fy, sc, defColors, fp.diveDx, fp.diveDy, fp.diveT, fp.diveDur);
        } else {
          const moving = fp.stage === "chase" && (
            Math.hypot(fp.vx || 0, fp.vy || 0) > 12 ||
            Math.hypot((fp.landX || fx) - fx, (fp.landY || fy) - fy) > 10
          );
          const throwPose = fp.stage === "throw" ? "cocked" : (fp.stage === "throwFlight" ? "follow" : null);
          const reach = fp.stage === "chase" ? FX.clamp(1 - Math.hypot((fp.ballX || fx) - fx, (fp.ballY || fy) - fy) / 70, 0, 1) : 0.2;
          drawFielder(ctx, fx, fy, sc, defColors, reach, 0, bob, moving ? t * 18 : null, throwPose);
        }
        continue;
      }

      let reach = 0, shiftX = 0;
      if (i === closestIdx) {
        if (isFieldingSwing) {
          reach = FX.clamp(fieldQ * 1.25, 0, 1);
          shiftX = FX.lerp(0, (GLOVE.x - f.x) * 0.55, fieldQ);
        } else if (hbTarget && s.hitBall) {
          const prog = FX.clamp((s.hitBall.t || 0) / Math.max(0.2, s.hitBall.dur || 1.6), 0, 1);
          reach = FX.clamp(prog * 1.1, 0, 1);
          shiftX = FX.clamp((hbTarget.x - f.x) * 0.25 * prog, -28, 28);
        }
      }
      drawFielder(ctx, f.x, f.y, f.s, defColors, reach, shiftX, bob);
    }
  }

  function basePoint(idx) {
    if (idx <= 0 || idx >= 4) return [PLATE.x, PLATE.y];
    return BASES[idx - 1];
  }

  function drawMiniRunner(ctx, x, y, colors, stridePhase, dir, running) {
    ctx.save();
    ctx.translate(x, y);
    const s = 0.72;
    ctx.scale(dir < 0 ? -s : s, s);
    FX.shadow(ctx, 0, 2, 11, 3.5, 0.28);

    const lean = running ? 0.22 : 0.04;
    const legA = running ? Math.sin(stridePhase) * 9 : 0;
    const legB = running ? Math.sin(stridePhase + Math.PI) * 9 : 0;
    const hop = running ? Math.abs(Math.cos(stridePhase)) * 3.5 : 0;

    ctx.translate(0, -hop);
    // Back leg
    ctx.strokeStyle = colors[1]; ctx.lineWidth = 5;
    ctx.beginPath(); ctx.moveTo(-2, -16); ctx.lineTo(-2 + legB, 0); ctx.stroke();
    // Front leg
    ctx.beginPath(); ctx.moveTo(2, -16); ctx.lineTo(2 + legA, 0); ctx.stroke();
    // Torso
    ctx.save();
    ctx.rotate(lean);
    FX.box(ctx, -8, -36, 16, 22, 5);
    FX.ink(ctx, colors[0], 1.5, INK);
    // Pumping arm
    ctx.strokeStyle = colors[0]; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(0, -31); ctx.lineTo(legB * 0.9, -20); ctx.stroke();
    // Helmeted head
    FX.disc(ctx, 0, -43, 6.2); FX.ink(ctx, "#f1c9a5", 1.3, INK);
    ctx.fillStyle = colors[2];
    FX.disc(ctx, 0, -46, 6.8, 4.4); ctx.fill();
    ctx.fillRect(0, -47, 9, 2.5);
    ctx.restore();
    ctx.restore();
  }

  function drawBaserunners(ctx, s, t, ui) {
    const calm = FX.view.calm;
    const youColors = getTeamColors(s, ui);
    const oppColors = getOpponentColors(s, ui);
    const team = s.half !== "top" && s.mode !== "bp" && s.mode !== "derby" ? 1 : 0;
    const offColors = team === 0 ? youColors : oppColors;
    const activeRunners = Array.isArray(s.runners) ? s.runners : [];
    const occupiedByAnim = { 1: false, 2: false, 3: false };

    // 1. Active sprinting runners along basepaths (0=PLATE -> 1=1B -> 2=2B -> 3=3B -> 4=PLATE)
    for (let i = 0; i < activeRunners.length; i++) {
      const r = activeRunners[i];
      const fromB = Math.max(0, Math.min(3, r.fromBase || 0));
      const toB = Math.max(fromB + 1, Math.min(4, r.toBase || fromB + 1));
      if (fromB >= 1 && fromB <= 3) occupiedByAnim[fromB] = true;
      if (toB >= 1 && toB <= 3) occupiedByAnim[toB] = true;

      const totalSegs = toB - fromB;
      const p = FX.clamp(r.progress || 0, 0, 1) * totalSegs;
      const segIdx = Math.min(totalSegs - 1, Math.floor(p));
      const segT = p - segIdx;
      const a = basePoint(fromB + segIdx);
      const b = basePoint(fromB + segIdx + 1);
      const rx = FX.lerp(a[0], b[0], segT);
      const ry = FX.lerp(a[1], b[1], segT);
      const dir = b[0] >= a[0] ? 1 : -1;
      const rColors = (r.team === 1) ? oppColors : (r.team === 0 ? youColors : offColors);
      drawMiniRunner(ctx, rx, ry, rColors, t * 18 + i * 2.1, dir, true);
    }

    // 1b. Live Stealing Runner Sprint during top-half pitch flight with dust puffs!
    const bases = s.bases && s.bases[team];
    if ((s.half === "top" || s.isMultiplayer) && s.mode !== "bp" && s.mode !== "derby" && s.stealActive && bases) {
      const fromB = s.stealFromBase || ((bases[1] && !bases[2]) ? 2 : 1);
      const toB = s.stealToBase || (fromB + 1);
      if (fromB >= 1 && fromB <= 3 && !occupiedByAnim[fromB]) {
        occupiedByAnim[fromB] = true;
        const p = s.pitch;
        const frac = p && p.dur ? (p.t / p.dur) : 0.5;
        const wf = (p && p.windupFrac) || 0.26;
        const sp = s.stealProgress !== undefined
          ? FX.clamp(s.stealProgress, 0, 1)
          : FX.clamp((frac - wf * 0.45) / 0.72, 0.04, 1);
        const a = basePoint(fromB);
        const b = basePoint(toB);
        const rx = FX.lerp(a[0], b[0], sp);
        const ry = FX.lerp(a[1], b[1], sp);
        const dir = b[0] >= a[0] ? 1 : -1;

        if (!calm && sp > 0.04 && sp < 0.96) {
          look.stealDustT -= FX.view.dt;
          if (look.stealDustT <= 0) {
            look.stealDustT = 0.055;
            FX.emit({
              x: rx - dir * 6 + (Math.random() - 0.5) * 4,
              y: ry + 2,
              vx: -dir * (16 + Math.random() * 20),
              vy: -10 - Math.random() * 14,
              grow: 14, size: 4.5, alpha: 0.34, life: 0.34, color: "#d7b48a", kind: "smoke"
            });
          }
        }
        FX.glow(ctx, rx, ry - 12, 22, "#ffd54f", 0.28);
        drawMiniRunner(ctx, rx, ry, offColors, t * 24, dir, true);
      }
    }

    // 1c. Live FieldPlay offensive runner(s) sprinting along basepaths if not already in s.runners
    if (s.phase === "fieldPlay" && s.fieldPlay && activeRunners.length === 0) {
      const fp = s.fieldPlay;
      const prog = Math.max(0, fp.runnerProgress || 0);
      if (prog > 0.005) {
        const maxSeg = Math.min(3, Math.floor(prog));
        const segT = prog >= 4 ? 1 : (prog - maxSeg);
        const a = basePoint(Math.min(3, maxSeg));
        const b = basePoint(Math.min(4, maxSeg + 1));
        const rx = FX.lerp(a[0], b[0], segT);
        const ry = FX.lerp(a[1], b[1], segT);
        drawMiniRunner(ctx, rx, ry, offColors, t * 21, b[0] >= a[0] ? 1 : -1, true);

        if (bases) {
          for (let bIdx = 0; bIdx < 3; bIdx++) {
            if (!bases[bIdx]) continue;
            occupiedByAnim[bIdx + 1] = true;
            const adv = Math.min(4 - (bIdx + 1), prog);
            const curBase = bIdx + 1 + adv;
            const fIdx = Math.min(3, Math.floor(curBase));
            const sT = curBase >= 4 ? 1 : (curBase - fIdx);
            const pA = basePoint(fIdx);
            const pB = basePoint(Math.min(4, fIdx + 1));
            const ux = FX.lerp(pA[0], pB[0], sT);
            const uy = FX.lerp(pA[1], pB[1], sT);
            drawMiniRunner(ctx, ux, uy, offColors, t * 20 + bIdx * 1.7, pB[0] >= pA[0] ? 1 : -1, true);
          }
        }
      }
    }

    // 2. Stationary baserunners standing off occupied bags taking a rhythmic lead
    if (bases) {
      const leads = [
        { dx: -16, dy: -12, dir: -1 }, // 1B leads toward 2B
        { dx: -22, dy: 8,   dir: -1 }, // 2B leads toward 3B
        { dx: 16,  dy: 14,  dir: 1 }   // 3B leads toward Home
      ];
      for (let b = 0; b < 3; b++) {
        if (!bases[b] || occupiedByAnim[b + 1]) continue;
        const pos = BASES[b];
        const ld = leads[b];
        const sway = calm ? 0 : Math.sin(t * 2.8 + b * 1.9) * 3.5;
        drawMiniRunner(ctx, pos[0] + ld.dx + sway * ld.dir, pos[1] + ld.dy, offColors, 0, ld.dir, false);
      }
    }
  }

  // =========================================================================
  // 3. MULTI-STAGE ARTICULATED PITCHER, BATTER, CATCHER & UMPIRE
  // =========================================================================

  function drawPitcher(ctx, frac, wf, colors, active, opts) {
    const x = MOUND.x, y = MOUND.y;
    const windup = wf || 0.26;
    const appearance = opts ? getAppearance(opts.appearance || opts) : null;
    const skinCol = appearance ? getSkinColor(appearance.skin) : "#f1c9a5";
    const num = opts && opts.num !== undefined ? opts.num : null;
    ctx.save();
    ctx.translate(x, y);

    // Compute 4-stage delivery kinematics
    let legLift = 0, stride = 0, torsoLean = 0, armAng = 0.6, gloveTuck = 0, followKick = 0, releaseFlash = 0;
    if (active && frac > 0) {
      if (frac < windup * 0.35) {
        // Stage 1: Set / hands come together
        const u = frac / (windup * 0.35);
        torsoLean = -0.05 * u;
        armAng = FX.lerp(0.8, 1.35, u);
      } else if (frac < windup * 0.72) {
        // Stage 2: High leg kick + torso coil back
        const u = (frac - windup * 0.35) / (windup * 0.37);
        const s = Math.sin(u * Math.PI * 0.5);
        legLift = s * 16;
        torsoLean = -0.22 * s;
        armAng = FX.lerp(1.35, -2.55, s);
        gloveTuck = s * 0.4;
      } else if (frac < windup) {
        // Stage 3: Explosive stride forward + over-the-top arm whip
        const u = (frac - windup * 0.72) / (windup * 0.28);
        const easeU = u * u;
        legLift = (1 - u) * 14;
        stride = easeU * 14;
        torsoLean = FX.lerp(-0.22, 0.24, easeU);
        armAng = FX.lerp(-2.55, -0.55, easeU);
        gloveTuck = 0.4 + u * 0.6;
        if (u > 0.78) releaseFlash = (u - 0.78) / 0.22;
      } else {
        // Stage 4: Athletic follow-through
        const u = FX.clamp((frac - windup) / 0.35, 0, 1);
        const d = 1 - Math.pow(1 - u, 2);
        stride = 14;
        torsoLean = FX.lerp(0.24, 0.32, d);
        armAng = FX.lerp(-0.55, 1.75, d);
        gloveTuck = 1;
        followKick = Math.sin(Math.min(1, u * 1.4) * Math.PI) * 10;
        if (frac < windup + 0.04) releaseFlash = 1 - (frac - windup) / 0.04;
      }
    }

    FX.shadow(ctx, 0, 3 + stride * 0.25, 16 + stride * 0.3, 4.8, 0.32);

    // Back pivot leg (kicks up slightly in follow-through)
    ctx.strokeStyle = colors[1]; ctx.lineWidth = 6.2;
    ctx.beginPath();
    ctx.moveTo(-4, -22 + stride * 0.2);
    ctx.lineTo(-7 - followKick * 0.6, -2 - followKick);
    ctx.stroke();
    ctx.fillStyle = "#111827";
    FX.disc(ctx, -7 - followKick * 0.6, -followKick, 4.5, 2.4); ctx.fill();

    // Front stride leg (high knee lift then drives down mound)
    ctx.strokeStyle = colors[1]; ctx.lineWidth = 6.5;
    ctx.beginPath();
    ctx.moveTo(4, -22 + stride * 0.2);
    ctx.lineTo(5 + stride * 0.45, -10 - legLift * 0.7);
    ctx.lineTo(4 + stride * 0.5, 1 - legLift + stride * 0.35);
    ctx.stroke();
    ctx.fillStyle = "#111827";
    FX.disc(ctx, 4 + stride * 0.5, 2 - legLift + stride * 0.35, 4.8, 2.5); ctx.fill();

    // Articulated upper body
    ctx.save();
    ctx.translate(stride * 0.12, -23 + stride * 0.28);
    ctx.rotate(torsoLean);

    // Jersey torso with subtle piping & optional jersey number
    FX.box(ctx, -11, -24, 22, 26, 7);
    FX.ink(ctx, colors[0], 1.6, INK);
    ctx.strokeStyle = "rgba(255,255,255,0.35)"; ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.moveTo(-2, -22); ctx.lineTo(-2, 0); ctx.stroke();
    if (num !== null && num !== "") {
      FX.text(ctx, String(num), 2, -10, { size: 10.5, weight: 900, font: FONT, color: "rgba(255,255,255,0.92)", line: "rgba(0,0,0,0.45)", width: 1.6 });
    }

    // Throwing arm (whips over top)
    const shX = 9, shY = -19;
    const handX = shX + Math.cos(armAng) * 18;
    const handY = shY + Math.sin(armAng) * 18;
    ctx.strokeStyle = colors[0]; ctx.lineWidth = 5.2;
    ctx.beginPath(); ctx.moveTo(shX, shY); ctx.lineTo(handX, handY); ctx.stroke();
    FX.disc(ctx, handX, handY, 3.2); ctx.fillStyle = skinCol; ctx.fill();

    // Release flash glow right at hand release
    if (releaseFlash > 0 && !FX.view.calm) {
      FX.glow(ctx, handX, handY, 18 * releaseFlash, "#fff9c4", 0.75 * releaseFlash);
    }

    // Glove arm (tucks tight to ribs during whip)
    const glX = FX.lerp(-13, -7, gloveTuck);
    const glY = FX.lerp(-13, -10, gloveTuck);
    ctx.strokeStyle = colors[0]; ctx.lineWidth = 4.8;
    ctx.beginPath(); ctx.moveTo(-9, -18); ctx.lineTo(glX, glY); ctx.stroke();
    FX.disc(ctx, glX, glY, 6.2); FX.ink(ctx, "#8a5a2e", 1.5, "#4a2c10");

    // Head, custom facial details & cap with brim
    FX.disc(ctx, 0, -31, 7.2); FX.ink(ctx, skinCol, 1.5, INK);
    if (appearance) {
      drawFacialDetails(ctx, 0, -31, 7.2, appearance, 0);
    }
    ctx.fillStyle = colors[2];
    FX.disc(ctx, 0, -35, 7.8, 4.8); ctx.fill();
    ctx.fillRect(-5, -35, 12, 2.8);
    ctx.restore();
    ctx.restore();
  }

  function drawBatter(ctx, x, y, opts) {
    const { colors, flip, swing, load, swingMode, batFlip, t, num, batStyle } = opts;
    const appearance = getAppearance(opts.appearance || opts.player);
    const skinCol = appearance ? getSkinColor(appearance.skin) : "#f1c9a5";
    const stance = appearance ? appearance.stance : "balanced";
    const batColors = typeof batStyle === "object" && batStyle && batStyle.grad ? batStyle : getBatColors(null, null, batStyle);
    const calm = FX.view.calm;

    // Stance modifiers (crouched, open, closed, balanced)
    const crouchY = stance === "crouched" ? 6.5 : 0;
    const stanceLegSpread = stance === "crouched" ? 3.5 : (stance === "open" ? 2.5 : (stance === "closed" ? -2.5 : 0));
    const stanceTorsoRot = stance === "crouched" ? 0.11 : (stance === "open" ? -0.09 : (stance === "closed" ? 0.12 : 0));
    const stanceBatAngOff = stance === "open" ? -0.14 : (stance === "closed" ? 0.12 : (stance === "crouched" ? -0.06 : 0));
    const stanceHandOffY = stance === "crouched" ? 3.5 : (stance === "open" ? -2.5 : 0);

    ctx.save();
    ctx.translate(x, y);
    if (flip) ctx.scale(-1, 1);

    // Subtle athletic breathing & bat waggle in idle
    const breathe = calm ? 0 : Math.sin(t * 3.1) * 1.4;
    const waggle = calm ? 0 : Math.sin(t * 4.4) * 0.11;

    // Ground shadow
    FX.shadow(ctx, 0, 5, 28 + Math.max(0, stanceLegSpread), 7, 0.34);

    // Kinematics
    const isSwinging = swing >= 0;
    const sw = isSwinging ? FX.clamp(swing, 0, 1) : 0;
    // Fast whip curve for bat swing
    const whip = isSwinging ? (1 - Math.pow(1 - sw, 2.6)) : 0;
    const hipTwist = isSwinging ? FX.lerp(-0.18, 0.28, whip) : (-0.14 * load);
    const strideX = isSwinging ? 8 : (load * 7);
    const strideLift = (!isSwinging && load > 0.15) ? Math.sin(load * Math.PI) * 7 : 0;

    // Back leg
    const legTop = -31 + crouchY + breathe * 0.4;
    const legH = 33 - crouchY * 0.85;
    ctx.fillStyle = colors[1];
    FX.box(ctx, -14 - load * 2 - stanceLegSpread, legTop, 11, legH, 4.5);
    FX.ink(ctx, colors[1], 1.5, INK);
    // Front leg (lifts during stride, braces firm during swing)
    FX.box(ctx, 2 + strideX * 0.55 + stanceLegSpread, legTop - strideLift, 11, legH, 4.5);
    FX.ink(ctx, colors[1], 1.5, INK);
    // Stirrup stripes
    ctx.fillStyle = colors[0];
    ctx.fillRect(-13 - load * 2 - stanceLegSpread, -9, 9, 4);
    ctx.fillRect(3 + strideX * 0.55 + stanceLegSpread, -9 - strideLift, 9, 4);
    // Cleats
    ctx.fillStyle = "#111827";
    FX.disc(ctx, -8 - load * 2 - stanceLegSpread, 3, 8, 3.8); ctx.fill();
    FX.disc(ctx, 8 + strideX * 0.55 + stanceLegSpread, 3 - strideLift, 8, 3.8); ctx.fill();

    // Articulated Torso & Head
    ctx.save();
    ctx.translate(strideX * 0.18, -30 + crouchY + breathe);
    ctx.rotate(batFlip ? -0.10 : (hipTwist * 0.55 + (isSwinging ? stanceTorsoRot * (1 - whip) : stanceTorsoRot)));

    // Athletic jersey with shoulder piping & number
    FX.box(ctx, -16, -40, 32, 42, 10);
    FX.ink(ctx, colors[0], 2, INK);
    // Shoulder highlight stripe
    ctx.strokeStyle = colors[3] || "rgba(255,255,255,0.4)";
    ctx.lineWidth = 2.4;
    ctx.beginPath(); ctx.moveTo(-12, -36); ctx.lineTo(12, -36); ctx.stroke();
    ctx.save();
    if (flip) ctx.scale(-1, 1);
    FX.text(ctx, String(num || "7"), flip ? 1 : -1, -17, { size: 17, weight: 900, font: FONT, color: "rgba(255,255,255,0.92)", line: "rgba(0,0,0,0.4)", width: 2 });
    ctx.restore();

    // Head, custom facial details & batting helmet with earflap + brim
    FX.disc(ctx, 1, -50, 10.5); FX.ink(ctx, skinCol, 1.8, INK);
    if (appearance) {
      drawFacialDetails(ctx, 1, -50, 10.5, appearance, 1);
    }
    // Helmet shell
    FX.disc(ctx, 0, -54, 12, 9); FX.ink(ctx, colors[2], 1.8, INK);
    // Earflap & front brim
    FX.box(ctx, -9, -54, 6.5, 9, 2.5); FX.ink(ctx, colors[2], 1.2, INK);
    FX.box(ctx, 1, -56, 15, 4.2, 2); FX.ink(ctx, colors[2], 1.2, INK);
    // Specular helmet shine
    ctx.strokeStyle = "rgba(255,255,255,0.38)"; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(-2, -55, 7, -2.5, -1.0); ctx.stroke();

    if (batFlip) {
      // Confident HR bat-flip pimp stare (hands relaxed by chest/hips watching the moonshot!)
      ctx.strokeStyle = colors[0]; ctx.lineWidth = 7;
      ctx.beginPath();
      ctx.moveTo(-11, -30); ctx.lineTo(-16, -12);
      ctx.moveTo(11, -30); ctx.lineTo(16, -14);
      ctx.stroke();
      FX.disc(ctx, -16, -11, 4.2); ctx.fillStyle = skinCol; ctx.fill();
      FX.disc(ctx, 16, -13, 4.2); ctx.fill();
    } else if (swingMode === "bunt") {
      // Bunting Stance: squared around facing the pitcher, bat held horizontally across strike zone!
      const push = isSwinging ? Math.sin(whip * Math.PI) * 11 : 0;
      const tilt = isSwinging ? -0.14 * whip : -0.05;
      const bHandX = 8 + push * 0.45;
      const bHandY = -26 + breathe * 0.3;
      const tHandX = 28 + push * 0.8;
      const tHandY = -27 + breathe * 0.3 + tilt * 20;

      // Arms squared out in front holding bat level
      ctx.strokeStyle = colors[0]; ctx.lineWidth = 6.2;
      ctx.beginPath();
      ctx.moveTo(-9, -30); ctx.lineTo(bHandX, bHandY);
      ctx.moveTo(11, -30); ctx.lineTo(tHandX, tHandY);
      ctx.stroke();

      // Horizontal custom bat across the front of the strike zone
      ctx.save();
      ctx.translate(bHandX - 4, bHandY);
      ctx.rotate(tilt);
      if (isSwinging && sw > 0.1 && sw < 0.8 && !calm) {
        FX.glow(ctx, 32, 0, 22, "#69f0ae", 0.42);
      }
      drawCustomBat(ctx, batColors, t);
      // Split bunting hands: bottom hand on grip, top hand choked up near barrel trademark
      FX.disc(ctx, 4, 0, 4.6); FX.ink(ctx, "#f8fafc", 1.2, INK);
      FX.disc(ctx, 24, 0, 4.6); FX.ink(ctx, "#f8fafc", 1.2, INK);
      ctx.restore();
    } else {
      // Bat & articulated arms
      const baseAng = -2.28 + stanceBatAngOff - load * 0.34 + waggle;
      const batAng = isSwinging ? FX.lerp(baseAng, 1.38, whip) : baseAng;
      const handX = isSwinging ? FX.lerp(4 - load * 6, 18, Math.sin(whip * Math.PI)) : (4 - load * 6 + (stance === "closed" ? -3 : 0));
      const handY = isSwinging ? FX.lerp(-30 + stanceHandOffY, -25, whip) : (-31 + stanceHandOffY - load * 2);

      // Motion-arc swing trail behind the bat (electric cyan Contact / fiery gold-orange Power)
      if (isSwinging && sw > 0.12 && sw < 0.86 && !calm) {
        const isPower = swingMode === "power";
        const arcOuter = isPower ? "rgba(255, 145, 0, 0.58)" : "rgba(0, 229, 255, 0.52)";
        const arcCore = isPower ? "rgba(255, 241, 118, 0.85)" : "rgba(224, 247, 250, 0.85)";
        const arcStart = Math.max(baseAng, batAng - 1.35);
        ctx.save();
        ctx.globalCompositeOperation = "lighter";
        ctx.translate(handX, handY);
        ctx.strokeStyle = arcOuter;
        ctx.lineWidth = isPower ? 15 : 11;
        ctx.beginPath(); ctx.arc(0, 0, 44, arcStart, batAng); ctx.stroke();
        ctx.strokeStyle = arcCore;
        ctx.lineWidth = isPower ? 5.5 : 4;
        ctx.beginPath(); ctx.arc(0, 0, 48, Math.max(baseAng, batAng - 0.9), batAng); ctx.stroke();
        ctx.restore();
      }

      // Arms connecting shoulders to hands
      ctx.strokeStyle = colors[0]; ctx.lineWidth = 6.5;
      ctx.beginPath();
      ctx.moveTo(-10, -30); ctx.lineTo(handX - 2, handY);
      ctx.moveTo(10, -30); ctx.lineTo(handX + 2, handY + 2);
      ctx.stroke();

      // Custom Bat & batting gloves
      ctx.save();
      ctx.translate(handX, handY);
      ctx.rotate(batAng);
      drawCustomBat(ctx, batColors, t);
      // Batting gloves gripping handle
      FX.disc(ctx, 2, 0, 4.8); FX.ink(ctx, "#f8fafc", 1.2, INK);
      FX.disc(ctx, 8, 0, 4.6); FX.ink(ctx, "#f8fafc", 1.2, INK);
      ctx.restore();
    }

    ctx.restore();
    ctx.restore();
  }

  function drawCatcherAndUmpire(ctx, s, targetScreenX, targetScreenY, hasPitch) {
    const cx = PLATE.x + 4, cy = PLATE.y + 62;
    const shX = cx + 14, shY = cy - 10;

    // Smoothly track incoming pitch target within a natural human reach radius around catcher's chest
    let desiredGx = PLATE.x + 22;
    let desiredGy = cy - 16;
    if (hasPitch) {
      const rawDx = (targetScreenX - shX) * 0.45;
      const rawDy = (targetScreenY - shY) * 0.35;
      const maxReach = 34;
      const dist = Math.hypot(rawDx, rawDy) || 1;
      const scale = dist > maxReach ? (maxReach / dist) : 1;
      desiredGx = shX + rawDx * scale;
      desiredGy = Math.max(cy - 40, shY + rawDy * scale);
    }
    const k = FX.ease(14);
    look.catcherGx = FX.lerp(look.catcherGx, desiredGx, k);
    look.catcherGy = FX.lerp(look.catcherGy, desiredGy, k);

    const isStrikeout = s.msgT > 0 && /STRIKEOUT|STRIKE THREE/i.test(s.msg || "");

    // Subtle masked Umpire behind catcher
    ctx.save();
    const ux = PLATE.x + 36, uy = PLATE.y + 42;
    ctx.globalAlpha = 0.78;
    FX.box(ctx, ux - 13, uy - 30, 26, 36, 8);
    FX.ink(ctx, "#1e293b", 1.5, INK);
    FX.disc(ctx, ux, uy - 39, 9.5); FX.ink(ctx, "#e2b895", 1.4, INK);
    // Umpire mask bars
    ctx.strokeStyle = "#0f172a"; ctx.lineWidth = 1.6;
    FX.disc(ctx, ux, uy - 39, 9); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(ux - 7, uy - 41); ctx.lineTo(ux + 7, uy - 41); ctx.moveTo(ux - 7, uy - 37); ctx.lineTo(ux + 7, uy - 37); ctx.stroke();
    // Punch-out arm on strikeout!
    if (isStrikeout) {
      ctx.strokeStyle = "#1e293b"; ctx.lineWidth = 6.5;
      ctx.beginPath(); ctx.moveTo(ux + 10, uy - 24); ctx.lineTo(ux + 32, uy - 44); ctx.stroke();
      FX.disc(ctx, ux + 33, uy - 45, 5); FX.ink(ctx, "#e2b895", 1.2, INK);
    }
    ctx.restore();

    // Articulated Catcher crouched behind home plate
    ctx.save();
    FX.shadow(ctx, cx, cy + 8, 30, 8, 0.35);
    // Shin guards
    FX.box(ctx, cx - 24, cy - 8, 12, 20, 4); FX.ink(ctx, "#334155", 1.4, INK);
    FX.box(ctx, cx + 12, cy - 8, 12, 20, 4); FX.ink(ctx, "#334155", 1.4, INK);
    // Chest protector torso
    FX.disc(ctx, cx, cy - 4, 24, 18); FX.ink(ctx, "#1e293b", 1.8, INK);
    FX.box(ctx, cx - 14, cy - 16, 28, 20, 6); FX.ink(ctx, "#475569", 1.2, INK);
    // Helmet & face mask
    FX.disc(ctx, cx, cy - 26, 12.5); FX.ink(ctx, "#0f172a", 1.8, INK);
    ctx.strokeStyle = "#64748b"; ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.moveTo(cx - 8, cy - 28); ctx.lineTo(cx + 8, cy - 28); ctx.moveTo(cx - 8, cy - 24); ctx.lineTo(cx + 8, cy - 24); ctx.stroke();
    // Arm reaching to tracking catcher's mitt
    ctx.strokeStyle = "#334155"; ctx.lineWidth = 6.5;
    ctx.beginPath(); ctx.moveTo(shX, shY); ctx.lineTo(look.catcherGx, look.catcherGy); ctx.stroke();
    // Oversized leather catcher's mitt
    FX.disc(ctx, look.catcherGx, look.catcherGy, 11.5, 10.5);
    FX.ink(ctx, "#8a5a2e", 2, "#4a2c10");
    FX.disc(ctx, look.catcherGx, look.catcherGy, 5.5);
    ctx.fillStyle = "rgba(40, 22, 8, 0.55)"; ctx.fill();
    ctx.restore();
  }

  // =========================================================================
  // 4. 2D STRIKE ZONE BOX, LIVE PCI RETICLE, SPINNING BASEBALL & PITCH FLIGHT
  // =========================================================================

  function drawBaseball(ctx, x, y, r, spinAngle, trailPts, trailColor, drawShadowAtY) {
    // Tapered velocity trail
    if (trailPts && trailPts.length >= 2 && !FX.view.calm) {
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      for (let i = 1; i < trailPts.length; i++) {
        const f = i / (trailPts.length - 1);
        ctx.strokeStyle = trailColor || "rgba(255,255,255,0.45)";
        ctx.globalAlpha = f * 0.42;
        ctx.lineWidth = Math.max(1, r * 1.45 * f);
        ctx.beginPath();
        ctx.moveTo(trailPts[i - 1][0], trailPts[i - 1][1]);
        ctx.lineTo(trailPts[i][0], trailPts[i][1]);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Ground shadow
    if (drawShadowAtY !== false) {
      const sy = typeof drawShadowAtY === "number" ? drawShadowAtY : (y + r * 2.8);
      const distZ = Math.max(0, sy - y);
      const shAlpha = FX.clamp(0.32 - distZ * 0.0009, 0.08, 0.34);
      const shRx = Math.max(2.2, r * (1.05 - Math.min(0.45, distZ * 0.0018)));
      FX.shadow(ctx, x, sy, shRx, shRx * 0.36, shAlpha);
    }

    // Crisp spherical baseball body with subtle 3D shading
    ctx.save();
    ctx.translate(x, y);
    FX.disc(ctx, 0, 0, r);
    const gr = ctx.createRadialGradient(-r * 0.32, -r * 0.32, r * 0.1, 0, 0, r);
    gr.addColorStop(0, "#ffffff");
    gr.addColorStop(0.72, "#f8f5e8");
    gr.addColorStop(1, "#cbd5e1");
    ctx.fillStyle = gr;
    ctx.fill();
    ctx.strokeStyle = "rgba(30, 41, 59, 0.55)";
    ctx.lineWidth = Math.max(0.8, r * 0.13);
    ctx.stroke();

    // Rotating red stitched seams
    if (r >= 3.2) {
      ctx.save();
      FX.disc(ctx, 0, 0, Math.max(0.5, r - 0.6));
      ctx.clip();
      ctx.rotate(spinAngle || 0);
      ctx.strokeStyle = "#e53935";
      ctx.lineWidth = Math.max(0.8, r * 0.13);
      ctx.beginPath(); ctx.arc(-r * 0.88, 0, r * 0.72, -0.95, 0.95); ctx.stroke();
      ctx.beginPath(); ctx.arc(r * 0.88, 0, r * 0.72, Math.PI - 0.95, Math.PI + 0.95); ctx.stroke();
      ctx.restore();
    }
    ctx.restore();
  }

  /** Reusable 3x3 translucent glass strike zone box with glowing white corner brackets. */
  function drawStrikeZoneBox(ctx, alphaScale) {
    const x0 = SZ.cx - SZ.w * 0.5;
    const y0 = SZ.cy - SZ.h * 0.5;
    ctx.save();
    if (alphaScale !== undefined && alphaScale < 1) ctx.globalAlpha *= alphaScale;
    FX.box(ctx, x0, y0, SZ.w, SZ.h, 6);
    ctx.fillStyle = "rgba(6, 13, 28, 0.28)";
    ctx.fill();
    ctx.strokeStyle = "rgba(255, 255, 255, 0.40)";
    ctx.lineWidth = 1.4;
    ctx.stroke();

    // 3x3 subtle inner grid
    ctx.strokeStyle = "rgba(255, 255, 255, 0.14)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x0 + SZ.w / 3, y0 + 2); ctx.lineTo(x0 + SZ.w / 3, y0 + SZ.h - 2);
    ctx.moveTo(x0 + (SZ.w * 2) / 3, y0 + 2); ctx.lineTo(x0 + (SZ.w * 2) / 3, y0 + SZ.h - 2);
    ctx.moveTo(x0 + 2, y0 + SZ.h / 3); ctx.lineTo(x0 + SZ.w - 2, y0 + SZ.h / 3);
    ctx.moveTo(x0 + 2, y0 + (SZ.h * 2) / 3); ctx.lineTo(x0 + SZ.w - 2, y0 + (SZ.h * 2) / 3);
    ctx.stroke();

    // Glowing crisp white corner brackets
    const arm = 14;
    ctx.strokeStyle = "rgba(255, 255, 255, 0.94)";
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(x0, y0 + arm); ctx.lineTo(x0, y0); ctx.lineTo(x0 + arm, y0);
    ctx.moveTo(x0 + SZ.w - arm, y0); ctx.lineTo(x0 + SZ.w, y0); ctx.lineTo(x0 + SZ.w, y0 + arm);
    ctx.moveTo(x0 + SZ.w, y0 + SZ.h - arm); ctx.lineTo(x0 + SZ.w, y0 + SZ.h); ctx.lineTo(x0 + SZ.w - arm, y0 + SZ.h);
    ctx.moveTo(x0 + arm, y0 + SZ.h); ctx.lineTo(x0, y0 + SZ.h); ctx.lineTo(x0, y0 + SZ.h - arm);
    ctx.stroke();
    ctx.restore();
  }

  function getSelectedPitchKey(s) {
    if (!s || s.selectedPitch === undefined || s.selectedPitch === null) return "fastball";
    if (typeof s.selectedPitch === "number") {
      return (ARSENAL[s.selectedPitch] && ARSENAL[s.selectedPitch].key) || "fastball";
    }
    if (typeof s.selectedPitch === "string") return s.selectedPitch.toLowerCase();
    return String(s.selectedPitch.key || s.selectedPitch.id || "fastball").toLowerCase();
  }

  function getArsenalInfo(key) {
    const k = String(key || "fastball").toLowerCase();
    for (let i = 0; i < ARSENAL.length; i++) {
      if (ARSENAL[i].key === k || k.indexOf(ARSENAL[i].key) !== -1) return ARSENAL[i];
    }
    return ARSENAL[0];
  }

  function drawStrikeZoneAndPCI(ctx, s, ui, t) {
    // 1. Strike Zone Box
    drawStrikeZoneBox(ctx, 1);

    // 2. Post-Pitch Location Feedback Dot (s.lastPitchDot)
    const dot = s.lastPitchDot;
    if (dot && (s.phase === "result" || s.phase === "idle")) {
      const dx = SZ.cx + (dot.x || 0) * (SZ.w * 0.5);
      const dy = SZ.cy + (dot.y || 0) * (SZ.h * 0.5);
      ctx.save();
      // Faint ghost of your PCI at swing time (only if batter actually swung)
      if (dot.swung !== false && dot.pciX !== undefined && dot.pciY !== undefined) {
        const gpx = SZ.cx + dot.pciX * (SZ.w * 0.5);
        const gpy = SZ.cy + dot.pciY * (SZ.h * 0.5);
        const prevMode = dot.swingType || dot.swingMode || s.swingType;
        ctx.strokeStyle = "rgba(255,255,255,0.28)";
        ctx.setLineDash([4, 4]);
        ctx.lineWidth = 1.4;
        if (prevMode === "bunt") {
          FX.box(ctx, gpx - SZ.w * 0.44, gpy - SZ.h * 0.12, SZ.w * 0.88, SZ.h * 0.24, 10);
        } else {
          const rScale = prevMode === "power" ? 0.42 : 0.62;
          FX.disc(ctx, gpx, gpy, rScale * SZ.w * 0.5, rScale * SZ.h * 0.5);
        }
        ctx.stroke();
        ctx.setLineDash([]);
      }
      const dotBarreled = Boolean(dot.barreled || (s.lastResult && (s.lastResult.barreled || s.lastResult.quality === "barreled")));
      const dotCol = dotBarreled ? "#ffd54f" : (dot.isStrike ? "#ff5252" : "#40c4ff");
      FX.glow(ctx, dx, dy, 16, dotCol, 0.5);
      FX.disc(ctx, dx, dy, 5.5);
      FX.ink(ctx, dotCol, 1.8, "#ffffff");
      if (dotBarreled) {
        ctx.strokeStyle = "#00e5ff"; ctx.lineWidth = 1.6;
        FX.disc(ctx, dx, dy, 10); ctx.stroke();
      }
      ctx.restore();
    }

    // 3. Live PCI Reticle (Contact oval, Power compact oval, or wide horizontal emerald BUNT ZONE bar!)
    const pciX = ui.pciX !== undefined ? ui.pciX : (s.pciX || 0);
    const pciY = ui.pciY !== undefined ? ui.pciY : (s.pciY || 0);
    const swingMode = ui.swingMode || s.swingType || s.swingMode || "contact";
    const isPower = swingMode === "power";
    const isBunt = swingMode === "bunt";
    const px = SZ.cx + FX.clamp(pciX, -1.5, 1.5) * (SZ.w * 0.5);
    const py = SZ.cy + FX.clamp(pciY, -1.5, 1.5) * (SZ.h * 0.5);
    const pulse = FX.view.calm ? 1 : 0.85 + 0.15 * Math.sin(t * 7);

    ctx.save();
    if (isBunt) {
      // Wide horizontal emerald BUNT ZONE bar reticle
      const bw = SZ.w * 0.88;
      const bh = SZ.h * 0.24;
      FX.glow(ctx, px, py, bw * 0.45, "#69f0ae", 0.22 * pulse);
      FX.box(ctx, px - bw * 0.5, py - bh * 0.5, bw, bh, bh * 0.5);
      ctx.fillStyle = "rgba(46, 204, 113, 0.20)";
      ctx.fill();
      ctx.strokeStyle = "#69f0ae";
      ctx.lineWidth = 2.2;
      ctx.stroke();

      // Inner horizontal bat-barrel alignment guide line
      ctx.strokeStyle = "rgba(185, 246, 202, 0.85)";
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(px - bw * 0.38, py); ctx.lineTo(px + bw * 0.38, py);
      ctx.stroke();

      // Center diamond pip
      FX.poly(ctx, [px, py - 5, px + 5, py, px, py + 5, px - 5, py]);
      FX.ink(ctx, "#b9f6ca", 1.2, "#064e3b");

      // Crisp BUNT tag beneath bar
      FX.box(ctx, px - 22, py + bh * 0.5 + 5, 44, 13, 4);
      FX.ink(ctx, "rgba(16, 122, 66, 0.94)", 1, "#b9f6ca");
      FX.text(ctx, "BUNT", px, py + bh * 0.5 + 12, { size: 9, weight: 900, font: FONT, color: "#ecfdf5" });
      ctx.restore();
      return;
    }

    const outerRatio = isPower ? 0.42 : 0.62;
    const barrelRatio = isPower ? 0.24 : 0.30;
    const orx = outerRatio * SZ.w * 0.5;
    const ory = outerRatio * SZ.h * 0.5;
    const brx = barrelRatio * SZ.w * 0.5;
    const bry = barrelRatio * SZ.h * 0.5;

    // Outer PCI oval
    FX.disc(ctx, px, py, orx, ory);
    ctx.fillStyle = isPower ? "rgba(255, 145, 0, 0.18)" : "rgba(0, 229, 255, 0.13)";
    ctx.fill();
    ctx.strokeStyle = isPower ? "#ff9800" : "#26e8ff";
    ctx.lineWidth = isPower ? 2.2 : 1.9;
    ctx.stroke();

    // Inner Barrel sweet-spot ring
    FX.glow(ctx, px, py, brx * 1.6, isPower ? "#ffd54f" : "#00e5ff", 0.26 * pulse);
    FX.disc(ctx, px, py, brx, bry);
    ctx.fillStyle = isPower ? "rgba(255, 241, 118, 0.20)" : "rgba(126, 249, 255, 0.16)";
    ctx.fill();
    ctx.strokeStyle = isPower ? "#fff176" : "#80f5ff";
    ctx.lineWidth = 1.6;
    ctx.stroke();

    // Precision crosshair pips & center dot
    ctx.strokeStyle = isPower ? "#ffe082" : "#b2f5ff";
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(px - orx - 4, py); ctx.lineTo(px - orx + 4, py);
    ctx.moveTo(px + orx - 4, py); ctx.lineTo(px + orx + 4, py);
    ctx.moveTo(px, py - ory - 4); ctx.lineTo(px, py - ory + 4);
    ctx.moveTo(px, py + ory - 4); ctx.lineTo(px, py + ory + 4);
    ctx.stroke();

    FX.disc(ctx, px, py, 2.2);
    ctx.fillStyle = "#ffffff";
    ctx.fill();

    // Tiny "PWR" tag beneath Power reticle
    if (isPower) {
      FX.box(ctx, px - 17, py + ory + 5, 34, 13, 4);
      FX.ink(ctx, "rgba(216, 67, 21, 0.92)", 1, "#ffe082");
      FX.text(ctx, "PWR", px, py + ory + 12, { size: 9, weight: 900, font: FONT, color: "#fff8e1" });
    }
    ctx.restore();
  }

  /** Phase 2: Strike Zone Target Aiming with pulsing bullseye & preview break arrow ("pitchSelect"). */
  function drawPitchSelectOverlay(ctx, s, ui, t) {
    drawStrikeZoneBox(ctx, 1);

    const aimX = FX.clamp(ui.aimX !== undefined ? ui.aimX : (s.pitchTargetX !== undefined ? s.pitchTargetX : (ui.pciX || 0)), -1.5, 1.5);
    const aimY = FX.clamp(ui.aimY !== undefined ? ui.aimY : (s.pitchTargetY !== undefined ? s.pitchTargetY : (ui.pciY || 0)), -1.5, 1.5);
    const tx = SZ.cx + aimX * (SZ.w * 0.5);
    const ty = SZ.cy + aimY * (SZ.h * 0.5);

    const pKey = getSelectedPitchKey(s);
    const info = getArsenalInfo(pKey);
    const pCol = info.color;
    const pulse = FX.view.calm ? 1 : 0.80 + 0.20 * Math.sin(t * 7.5);

    // Resolve pitch break vector from GF_DATA if available
    let bx = info.bx, by = info.by;
    const D = getData();
    if (D && Array.isArray(D.pitches)) {
      const found = D.pitches.find(pt => String(pt.id || pt.key || "").toLowerCase() === pKey);
      if (found) {
        if (found.breakX !== undefined) bx = found.breakX;
        if (found.breakY !== undefined) by = found.breakY;
      }
    }

    ctx.save();
    // 0. Phase 3: Translucent Crimson HBP "BEAN ZONE" warning strip (1P only; disabled in 2P Versus)
    if (!s.isMultiplayer) {
      const bzX = SZ.cx + 1.24 * (SZ.w * 0.5);
      const bzY = SZ.cy - SZ.h * 0.5;
      const bzW = 28, bzH = SZ.h;
      const inBean = aimX >= 1.20;
      const warnPulse = FX.view.calm ? 1 : (0.7 + 0.3 * Math.sin(t * (s.hbpWarned ? 12 : 6)));
      ctx.save();
      FX.box(ctx, bzX, bzY, bzW, bzH, 5);
      ctx.fillStyle = inBean
        ? `rgba(229, 57, 53, ${(0.34 * warnPulse).toFixed(2)})`
        : `rgba(229, 57, 53, ${(0.16 * warnPulse).toFixed(2)})`;
      ctx.fill();
      ctx.strokeStyle = inBean ? "#ff5252" : (s.hbpWarned ? "rgba(255, 82, 82, 0.72)" : "rgba(255, 82, 82, 0.42)");
      ctx.lineWidth = inBean ? 1.8 : 1.1;
      ctx.setLineDash([4, 3]);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.translate(bzX + bzW * 0.5, bzY + bzH * 0.5);
      ctx.rotate(-Math.PI * 0.5);
      FX.text(ctx, s.hbpWarned ? "BRAWL ZONE!" : "BEAN ZONE", 0, 0.5, {
        size: 8.5, weight: 900, font: FONT, color: inBean ? "#ffd54f" : "#ff8a80", line: INK, width: 2
      });
      ctx.restore();
    }

    // 1. Subtle curved Preview Break Arrow showing how the selected pitch breaks into target!
    const bLen = Math.hypot(bx, by);
    if (bLen > 0.04) {
      const sx = tx - bx * 48;
      const sy = ty - by * 48;
      const cpx = (sx + tx) * 0.5 - by * 10;
      const cpy = (sy + ty) * 0.5 + bx * 10;
      ctx.save();
      ctx.strokeStyle = pCol;
      ctx.globalAlpha = 0.72;
      ctx.lineWidth = 2.4;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.quadraticCurveTo(cpx, cpy, tx, ty);
      ctx.stroke();
      ctx.setLineDash([]);
      // Start dot at pre-break point
      FX.disc(ctx, sx, sy, 3.2);
      ctx.fillStyle = "rgba(255,255,255,0.65)"; ctx.fill();
      // Crisp arrowhead pointing along final break direction at target rim
      const ang = Math.atan2(ty - cpy, tx - cpx);
      const ax = tx - Math.cos(ang) * 10;
      const ay = ty - Math.sin(ang) * 10;
      ctx.translate(ax, ay);
      ctx.rotate(ang);
      FX.poly(ctx, [7, 0, -4, -4.5, -2, 0, -4, 4.5]);
      ctx.fillStyle = pCol; ctx.fill();
      ctx.restore();
    }

    // 2. Pulsing Target Bullseye (outer GOOD ring r=0.52, inner gold DOT ring r=0.24)
    const goodRx = 0.52 * SZ.w * 0.5, goodRy = 0.52 * SZ.h * 0.5;
    const dotRx = 0.24 * SZ.w * 0.5,  dotRy = 0.24 * SZ.h * 0.5;

    FX.glow(ctx, tx, ty, goodRx * 1.35, pCol, 0.25 * pulse);
    FX.disc(ctx, tx, ty, goodRx, goodRy);
    ctx.fillStyle = "rgba(0, 229, 255, 0.08)";
    ctx.fill();
    ctx.strokeStyle = "rgba(0, 229, 255, 0.58)";
    ctx.lineWidth = 1.6;
    ctx.stroke();

    FX.disc(ctx, tx, ty, dotRx, dotRy);
    ctx.fillStyle = "rgba(255, 213, 79, 0.18)";
    ctx.fill();
    ctx.strokeStyle = "#ffd54f";
    ctx.lineWidth = 2.0;
    ctx.stroke();

    // Precision crosshair lines
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(tx - dotRx - 7, ty); ctx.lineTo(tx - 4, ty);
    ctx.moveTo(tx + 4, ty); ctx.lineTo(tx + dotRx + 7, ty);
    ctx.moveTo(tx, ty - dotRy - 7); ctx.lineTo(tx, ty - 4);
    ctx.moveTo(tx, ty + 4); ctx.lineTo(tx, ty + dotRy + 7);
    ctx.stroke();

    FX.disc(ctx, tx, ty, 3.2);
    FX.ink(ctx, pCol, 1.3, "#ffffff");

    // Corner-paint indicator when aiming on the black!
    const nearEdge = (Math.abs(aimX) <= 1.06 && Math.abs(aimY) <= 1.06) && (Math.abs(aimX) >= 0.68 || Math.abs(aimY) >= 0.68);
    if (nearEdge) {
      FX.box(ctx, tx - 26, ty - dotRy - 20, 52, 14, 5);
      FX.ink(ctx, "rgba(10, 20, 38, 0.90)", 1.1, "#ffd54f");
      FX.text(ctx, "CORNER", tx, ty - dotRy - 12.5, { size: 8.5, weight: 900, font: FONT, color: "#ffd54f" });
    }
    ctx.restore();
  }

  /** Phase 2: Signature Cursor-Fight Windup Overlay ("pitchFight"). */
  function drawPitchFightOverlay(ctx, s, ui, t) {
    const pf = s.pitchFight || {};
    drawStrikeZoneBox(ctx, 1);

    const targetX = pf.targetX !== undefined ? pf.targetX : (s.pitchTargetX || 0);
    const targetY = pf.targetY !== undefined ? pf.targetY : (s.pitchTargetY || 0);
    const ballX = pf.ballX !== undefined ? pf.ballX : targetX;
    const ballY = pf.ballY !== undefined ? pf.ballY : targetY;
    const aimX = FX.clamp(ui.aimX !== undefined ? ui.aimX : (ui.pciX !== undefined ? ui.pciX : targetX), -1.6, 1.6);
    const aimY = FX.clamp(ui.aimY !== undefined ? ui.aimY : (ui.pciY !== undefined ? ui.pciY : targetY), -1.6, 1.6);

    const tx = SZ.cx + targetX * (SZ.w * 0.5);
    const ty = SZ.cy + targetY * (SZ.h * 0.5);
    const bx = SZ.cx + ballX * (SZ.w * 0.5);
    const by = SZ.cy + ballY * (SZ.h * 0.5);
    const cx = SZ.cx + aimX * (SZ.w * 0.5);
    const cy = SZ.cy + aimY * (SZ.h * 0.5);

    const prog = FX.clamp((pf.t || 0) / Math.max(0.1, pf.dur || 1.1), 0, 1);
    const err = Math.hypot(ballX - targetX, ballY - targetY);
    const inDot = err <= 0.24;
    const inGood = err <= 0.52;
    const stateCol = inDot ? "#ffd54f" : (inGood ? "#00e5ff" : "#ff5252");

    const dotRx = 0.24 * SZ.w * 0.5,  dotRy = 0.24 * SZ.h * 0.5;
    const goodRx = 0.52 * SZ.w * 0.5, goodRy = 0.52 * SZ.h * 0.5;

    ctx.save();
    // 1. Locked Target Bullseye (outer cyan GOOD ring r=0.52, inner bright gold DOT ring r=0.24)
    FX.glow(ctx, tx, ty, goodRx * 1.4, stateCol, inDot ? 0.36 : 0.20);
    FX.disc(ctx, tx, ty, goodRx, goodRy);
    ctx.fillStyle = inGood ? "rgba(0, 229, 255, 0.11)" : "rgba(255, 82, 82, 0.10)";
    ctx.fill();
    ctx.strokeStyle = inGood ? "#00e5ff" : "rgba(255, 82, 82, 0.65)";
    ctx.lineWidth = 1.9;
    ctx.stroke();

    FX.disc(ctx, tx, ty, dotRx, dotRy);
    ctx.fillStyle = inDot ? "rgba(255, 213, 79, 0.28)" : "rgba(255, 213, 79, 0.12)";
    ctx.fill();
    ctx.strokeStyle = "#ffd54f";
    ctx.lineWidth = inDot ? 2.6 : 1.8;
    ctx.stroke();

    // Target center pip + micro "DOT" label
    FX.disc(ctx, tx, ty, 2.5);
    ctx.fillStyle = "#ffffff"; ctx.fill();
    FX.text(ctx, "DOT", tx, ty - dotRy - 6, { size: 8.5, weight: 900, font: FONT, color: "#ffd54f", line: INK, width: 2 });

    // 2. Crisp Circular Release Countdown Ring tightening around bullseye as pf.t -> pf.dur
    const shrinkR = FX.lerp(56, dotRx + 1, Math.pow(prog, 0.85));
    const countCol = prog > 0.78 ? "#ffd54f" : "#80f5ff";
    ctx.save();
    ctx.strokeStyle = countCol;
    ctx.globalAlpha = 0.85;
    ctx.lineWidth = prog > 0.78 ? 3.0 : 2.2;
    ctx.beginPath();
    ctx.arc(tx, ty, shrinkR, -Math.PI * 0.5, -Math.PI * 0.5 + FX.TAU * (1 - prog * 0.05));
    ctx.stroke();
    // Sweeping remaining-time arc on outer GOOD perimeter
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.arc(tx, ty, goodRx + 5, -Math.PI * 0.5, -Math.PI * 0.5 + FX.TAU * (1 - prog));
    ctx.stroke();
    ctx.restore();

    // 3. Glowing Elastic Tension Tether Line connecting (targetX, targetY) <-> (ballX, ballY)
    const distPx = Math.hypot(bx - tx, by - ty);
    if (distPx > 2) {
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      ctx.strokeStyle = stateCol;
      ctx.lineWidth = inDot ? 3.2 : (inGood ? 2.6 : 3.4);
      ctx.beginPath();
      ctx.moveTo(tx, ty);
      if (!inGood && !FX.view.calm) {
        // High-tension vibrating tether when drifting wild!
        const mx = (tx + bx) * 0.5, my = (ty + by) * 0.5;
        const nx = -(by - ty) / distPx, ny = (bx - tx) / distPx;
        const vib = Math.sin(t * 58) * Math.min(8, distPx * 0.16);
        ctx.quadraticCurveTo(mx + nx * vib, my + ny * vib, bx, by);
      } else {
        ctx.lineTo(bx, by);
      }
      ctx.stroke();
      ctx.restore();
    }

    // 4. Subtle Counter-Steer Cursor Reticle at (ui.aimX, ui.aimY) with faint spring pull line
    ctx.save();
    ctx.strokeStyle = "rgba(255, 255, 255, 0.24)";
    ctx.setLineDash([3, 3]);
    ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(bx, by); ctx.stroke();
    ctx.setLineDash([]);

    ctx.strokeStyle = "rgba(255, 255, 255, 0.85)";
    ctx.lineWidth = 1.6;
    FX.disc(ctx, cx, cy, 8); ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(cx - 12, cy); ctx.lineTo(cx - 5, cy);
    ctx.moveTo(cx + 5, cy); ctx.lineTo(cx + 12, cy);
    ctx.moveTo(cx, cy - 12); ctx.lineTo(cx, cy - 5);
    ctx.moveTo(cx, cy + 5); ctx.lineTo(cx, cy + 12);
    ctx.stroke();
    ctx.restore();

    // 5. Fighting Ball Dot at (bx, by)
    FX.glow(ctx, bx, by, 18, stateCol, 0.65);
    drawBaseball(ctx, bx, by, 7.5, t * 22, null, null, false);
    ctx.strokeStyle = stateCol;
    ctx.lineWidth = 2.2;
    FX.disc(ctx, bx, by, 9.5);
    ctx.stroke();
    ctx.restore();
  }

  /** Phase 2: Renders YOUR pitch breaking from mound to CPU batter ("pitchFlightCpu"). */
  function drawCpuPitchFlight(ctx, s, cp, t) {
    if (!cp) return null;
    const dur = Math.max(0.15, cp.dur || 0.62);
    const flight = FX.clamp((cp.t || 0) / dur, 0, 1.18);

    const finalX = cp.finalX !== undefined ? cp.finalX : (cp.targetX || 0);
    const finalY = cp.finalY !== undefined ? cp.finalY : (cp.targetY || 0);
    const pType = cp.type || getArsenalInfo(getSelectedPitchKey(s));
    const startX = cp.startX !== undefined ? cp.startX : (finalX - ((pType && (pType.breakX || pType.bx)) || 0) * 0.65);
    const startY = cp.startY !== undefined ? cp.startY : (finalY - ((pType && (pType.breakY || pType.by)) || 0) * 0.50);

    const rx = MOUND.x + 12, ry = MOUND.y - 44;
    const fx = SZ.cx + finalX * (SZ.w * 0.5);
    const fy = SZ.cy + finalY * (SZ.h * 0.5);
    const ax = SZ.cx + startX * (SZ.w * 0.5);
    const ay = SZ.cy + startY * (SZ.h * 0.5);
    const pCol = pitchColor(pType);

    // Trigger DOT lock VFX once as a painted corner pitch crosses/locks!
    const acc = String(cp.accuracy || cp.grade || cp.rating || "").toLowerCase();
    if ((acc === "dot" || cp.isDot) && flight >= 0.08) {
      const dk = `dot_${s.inning}_${s.balls}_${s.strikes}_${Math.round(fx)}_${Math.round(fy)}`;
      if (look.dotLockKey !== dk) {
        look.dotLockKey = dk;
        FX.dotLock(fx, fy);
      }
    }

    // Subtle target marker at final landing point
    ctx.save();
    const accCol = (acc === "dot" || cp.isDot) ? "#ffd54f" : (acc === "hanger" || acc === "wild") ? "#ff5252" : pCol;
    ctx.strokeStyle = accCol;
    ctx.globalAlpha = 0.55;
    ctx.lineWidth = 1.6;
    FX.disc(ctx, fx, fy, 11); ctx.stroke();
    ctx.restore();

    function evalPos(fl) {
      const k = Math.min(1.22, Math.max(0, fl));
      const d = Math.pow(k, 1.32);
      const b = Math.min(1.22, k * k);
      const px = FX.lerp(rx, ax, d) + (fx - ax) * b;
      const py = FX.lerp(ry, ay, d) + (fy - ay) * b - Math.sin(Math.min(1, k) * Math.PI) * 14;
      return [px, py];
    }

    const pos = evalPos(flight);
    const trail = [];
    for (let i = 6; i >= 0; i--) {
      trail.push(evalPos(Math.max(0, flight - i * 0.04)));
    }
    const ballR = FX.clamp(3.2 + Math.pow(Math.min(1.15, flight), 1.15) * 8.2, 3.2, 12.8);
    const spin = (cp.spin !== undefined ? cp.spin : 22) * t;
    const groundY = FX.lerp(MOUND.y + 4, PLATE.y + 4, FX.clamp(flight, 0, 1.1));
    drawBaseball(ctx, pos[0], pos[1], ballR, spin, trail, acc === "dot" ? "#ffd54f" : pCol, groundY);

    return { tx: fx, ty: fy };
  }

  /** Phase 2: World-space interactive fielding visuals — landing ring, ball-height arc, target base beacon, mini throw arc, live throw flight! */
  function drawFieldPlayWorld(ctx, s, ui, t) {
    const fp = s.fieldPlay;
    if (!fp) return;
    const calm = FX.view.calm;
    const pulse = calm ? 1 : 0.72 + 0.28 * Math.sin(t * 9);

    // 1. Pulsing Gold Target Base Beacon on target bag (1B/2B/3B/HOME)
    const tb = normalizeBaseIdx(fp.throwTargetBase || 1);
    const tbPos = basePoint(tb);
    const tbLabel = tb === 4 ? "HOME" : (tb + "B");
    ctx.save();
    FX.glow(ctx, tbPos[0], tbPos[1], 34, "#ffd54f", 0.45 * pulse);
    ctx.strokeStyle = "#ffd54f";
    ctx.lineWidth = 2.6;
    FX.poly(ctx, [tbPos[0], tbPos[1] - 13, tbPos[0] + 22, tbPos[1], tbPos[0], tbPos[1] + 13, tbPos[0] - 22, tbPos[1]]);
    ctx.stroke();
    // Floating beacon badge (below bag for 2B so it stays clear of the 405 wall plaque, above for other bases)
    const bob = calm ? 0 : Math.sin(t * 7) * 3.0;
    const badgeY = (tb === 2 ? tbPos[1] + 16 : tbPos[1] - 42) + bob;
    FX.box(ctx, tbPos[0] - 24, badgeY, 48, 17, 8);
    FX.ink(ctx, "rgba(10, 18, 36, 0.92)", 1.5, "#ffd54f");
    FX.text(ctx, tbLabel, tbPos[0], badgeY + 9, { size: 10, weight: 900, font: FONT, color: "#ffd54f" });
    ctx.restore();

    // 2. Ball-Height & Landing-Spot Indicator + 3D Batted Baseball ("chase" stage)
    if (fp.stage === "chase") {
      const lx = fp.landX !== undefined ? fp.landX : 480;
      const ly = fp.landY !== undefined ? fp.landY : 280;
      const bx = fp.ballX !== undefined ? fp.ballX : lx;
      const by = fp.ballY !== undefined ? fp.ballY : ly;
      const bz = Math.max(0, fp.ballZ || 0);
      const peakZ = Math.max(12, fp.peakZ || 120);
      const hFrac = FX.clamp(bz / peakZ, 0, 1.25);
      const nearImpact = hFrac < 0.24;

      // Ground landing target ring + shrinking outer altitude ring proportional to ballZ / peakZ!
      ctx.save();
      const ringCol = nearImpact ? "#ffd54f" : "#00e5ff";
      FX.glow(ctx, lx, ly, 26, ringCol, nearImpact ? 0.45 : 0.28);

      // Inner landing impact ring on grass/dirt
      ctx.strokeStyle = ringCol;
      ctx.lineWidth = 2.4;
      FX.disc(ctx, lx, ly, 16, 7.5);
      ctx.stroke();

      // Inner landing crosshair
      ctx.strokeStyle = "rgba(255,255,255,0.75)";
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.moveTo(lx - 9, ly); ctx.lineTo(lx + 9, ly);
      ctx.moveTo(lx, ly - 4.5); ctx.lineTo(lx, ly + 4.5);
      ctx.stroke();

      // Shrinking outer altitude ring tightening onto ground ring at impact!
      if (bz > 2) {
        const outerRx = 16 + hFrac * 42;
        const outerRy = 7.5 + hFrac * 20;
        ctx.strokeStyle = nearImpact ? "#fff176" : "rgba(255, 255, 255, 0.85)";
        ctx.lineWidth = nearImpact ? 2.6 : 1.8;
        ctx.setLineDash(nearImpact ? [] : [6, 4]);
        FX.disc(ctx, lx, ly, outerRx, outerRy);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      // Subtle vertical altitude drop line from airborne baseball to its ground shadow
      if (bz > 6) {
        ctx.strokeStyle = "rgba(255, 255, 255, 0.24)";
        ctx.lineWidth = 1.2;
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.moveTo(bx, by - bz);
        ctx.lineTo(bx, by);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      ctx.restore();

      // 3D Batted Baseball arcing overhead with crisp ground shadow
      const ballR = FX.clamp(5.2 + hFrac * 3.8, 4.6, 10.2);
      const trail = fp.trail && fp.trail.length >= 2 ? fp.trail : [[bx - (fp.ballVx || 0) * 0.05, by - bz + 8], [bx, by - bz]];
      drawBaseball(ctx, bx, by - bz, ballR, t * 22, trail, nearImpact ? "#ffd54f" : "#ffffff", by);
    }

    // 3. Compact Floating Mini Throw Meter right next to the fielder during "throw" stage
    if (fp.stage === "throw") {
      const fx = fp.fx !== undefined ? fp.fx : 480;
      const fy = fp.fy !== undefined ? fp.fy : 320;
      const ch = FX.clamp(fp.throwCharge || 0, 0, 1);
      const mx = fx + 20, my = fy - 48, mw = 68, mh = 11;
      ctx.save();
      FX.box(ctx, mx - 3, my - 3, mw + 6, mh + 6, 6);
      FX.ink(ctx, "rgba(8, 14, 28, 0.90)", 1.2, "rgba(255,255,255,0.32)");
      // Laser sweet spot (0.60..0.86)
      ctx.fillStyle = "rgba(255, 213, 79, 0.45)";
      ctx.fillRect(mx + mw * 0.60, my, mw * 0.26, mh);
      // Red errant tip (>0.96)
      ctx.fillStyle = "rgba(255, 82, 82, 0.72)";
      ctx.fillRect(mx + mw * 0.94, my, mw * 0.06, mh);
      // Live fill
      const fCol = ch > 0.96 ? "#ff5252" : (ch >= 0.60 && ch <= 0.86 ? "#ffd54f" : "#00e5ff");
      FX.box(ctx, mx, my, mw * ch, mh, 3);
      ctx.fillStyle = fCol; ctx.fill();
      ctx.restore();
    }

    // 4. Live Laser / Good / Errant Throw Flight ("throwFlight" stage)
    if (fp.stage === "throwFlight") {
      const fromX = fp.throwFromX !== undefined ? fp.throwFromX : (fp.fx || 480);
      const fromY = fp.throwFromY !== undefined ? fp.throwFromY : (fp.fy || 320);
      const toX = fp.throwToX !== undefined ? fp.throwToX : tbPos[0];
      const toY = fp.throwToY !== undefined ? fp.throwToY : tbPos[1];
      const q = FX.clamp((fp.throwT || 0) / Math.max(0.08, fp.throwDur || 0.45), 0, 1);
      const qual = String(fp.throwQuality || "good").toLowerCase();

      if (qual === "laser") {
        const lk = `laser_${s.inning}_${Math.round(fromX)}_${Math.round(toX)}`;
        if (look.laserKey !== lk) {
          look.laserKey = lk;
          FX.laserThrow(fromX, fromY - 22);
        }
      }

      const evalThrow = (u) => {
        const gx = FX.lerp(fromX, toX, u);
        const gy = FX.lerp(fromY - 18, toY - 6, u);
        if (qual === "laser") {
          return { x: gx, y: gy - Math.sin(u * Math.PI) * 14, gy: FX.lerp(fromY, toY, u) };
        }
        if (qual === "errant") {
          return {
            x: gx + Math.sin(u * Math.PI) * 34,
            y: gy - Math.sin(u * Math.PI) * 56,
            gy: FX.lerp(fromY, toY, u)
          };
        }
        return { x: gx, y: gy - Math.sin(u * Math.PI) * 28, gy: FX.lerp(fromY, toY, u) };
      };

      const cur = evalThrow(q);
      const trail = [];
      for (let i = 7; i >= 0; i--) {
        const pt = evalThrow(Math.max(0, q - i * 0.042));
        trail.push([pt.x, pt.y]);
      }
      const trailCol = qual === "laser" ? "#ffd54f" : (qual === "errant" ? "#ff5252" : "#00e5ff");
      if (qual === "laser" && !calm) {
        FX.glow(ctx, cur.x, cur.y, 24, "#ffd54f", 0.65);
        FX.glow(ctx, cur.x, cur.y, 14, "#ffffff", 0.60);
      }
      drawBaseball(ctx, cur.x, cur.y, qual === "laser" ? 6.6 : 5.8, t * 28, trail, trailCol, cur.gy);
    }
  }

  /** Renders incoming pitch flight (curve break + Baseball-9 shrinking landing ring + spinning baseball). */
  function drawIncomingPitch(ctx, s, p, frac, wf) {
    const D = getData();
    const szFrac = (D.swing && D.swing.strikeZone) || 0.78;
    const flight = Math.max(0, (frac - wf) / Math.max(0.05, szFrac - wf));

    const targetX = p.targetX !== undefined ? p.targetX : ((p.type && p.type.breakX) ? p.type.breakX * 0.55 : 0);
    const targetY = p.targetY !== undefined ? p.targetY : 0;
    const startX = p.startX !== undefined ? p.startX : (targetX - ((p.type && p.type.breakX) || 0) * 0.65);
    const startY = p.startY !== undefined ? p.startY : (targetY - ((p.type && p.type.breakY) || 0) * 0.50);

    const rx = MOUND.x + 12, ry = MOUND.y - 44;
    const tx = SZ.cx + targetX * (SZ.w * 0.5);
    const ty = SZ.cy + targetY * (SZ.h * 0.5);
    const ax = SZ.cx + startX * (SZ.w * 0.5);
    const ay = SZ.cy + startY * (SZ.h * 0.5);
    const pCol = pitchColor(p.type);

    // 1. Baseball-9-style Pitch Landing Ring at (tx, ty) — hidden in Simultaneous 2P (p.hideTarget === true) for fairness!
    if (!p.hideTarget && flight > 0.04 && flight < 1.12) {
      const clampF = FX.clamp(flight, 0, 1);
      const outerR = FX.lerp(36, 11.5, Math.pow(clampF, 0.9));
      const inSweet = flight >= 0.84 && flight <= 1.06;
      const ringCol = inSweet ? "#ffd54f" : pCol;
      ctx.save();
      ctx.strokeStyle = "rgba(255,255,255,0.34)";
      ctx.lineWidth = 1.4;
      FX.disc(ctx, tx, ty, 11.5);
      ctx.stroke();
      ctx.globalAlpha = FX.clamp(flight * 2.2, 0.2, 0.92) * (flight > 1 ? Math.max(0, 1 - (flight - 1) * 7) : 1);
      ctx.strokeStyle = ringCol;
      ctx.lineWidth = inSweet ? 2.8 : 2.0;
      FX.disc(ctx, tx, ty, outerR);
      ctx.stroke();
      if (inSweet) FX.glow(ctx, tx, ty, 20, "#ffd54f", 0.35);
      ctx.restore();
    }

    // 2. Ball trajectory position with late quadratic break (exact match at flight === 1.0!)
    function evalPos(fl) {
      const k = Math.min(1.28, Math.max(0, fl));
      const d = Math.pow(k, 1.32);
      const b = Math.min(1.28, k * k);
      const px = FX.lerp(rx, ax, d) + (tx - ax) * b;
      const py = FX.lerp(ry, ay, d) + (ty - ay) * b - Math.sin(Math.min(1, k) * Math.PI) * 14;
      return [px, py];
    }

    const pos = evalPos(flight);
    const trail = [];
    for (let i = 5; i >= 0; i--) {
      const tf = Math.max(0, flight - i * 0.042);
      trail.push(evalPos(tf));
    }

    const ballR = FX.clamp(3.2 + Math.pow(Math.min(1.18, flight), 1.15) * 8.3, 3.2, 13.0);
    const spin = (p.spin !== undefined ? p.spin : 20) * (s.time || FX.view.t);
    const groundY = FX.lerp(MOUND.y + 4, PLATE.y + 4, FX.clamp(flight, 0, 1.1));
    drawBaseball(ctx, pos[0], pos[1], ballR, spin, trail, pCol, groundY);

    return { tx, ty };
  }

  // =========================================================================
  // 5. DYNAMIC 3D BATTED BALL FLIGHT (s.hitBall + Legacy Fallback)
  // =========================================================================

  function drawBattedBall(ctx, s, t) {
    const hb = s.hitBall;
    if (hb) {
      const dur = Math.max(0.2, hb.dur || 1.75);
      const rawQ = FX.clamp((hb.t || 0) / dur, 0, 1.15);
      const q = Math.min(1, rawQ);
      const sp = Math.abs(hb.spray || 0) > 1.6 ? (hb.spray * Math.PI / 180) : (hb.spray || 0);
      const depth = FX.clamp((hb.dist || 260) / 405, 0.16, 1.28);

      const tx = PLATE.x + sp * 355 * Math.min(1.15, depth);
      const ty = FX.lerp(PLATE.y - 10, 226, Math.min(1.18, depth));
      const rawPeak = (hb.peakZ !== undefined && hb.peakZ <= 2) ? (hb.peakZ * 240) : (hb.peakZ || 115);
      const peakPx = FX.clamp(rawPeak, 26, 240);

      function evalHit(u) {
        const gx = FX.lerp(PLATE.x, tx, u);
        const gy = FX.lerp(PLATE.y - 6, ty, u);
        const arc = hb.isHR ? Math.sin(Math.min(1, u * 0.92) * Math.PI) : Math.sin(u * Math.PI);
        const z = arc * peakPx;
        return { x: gx, y: gy - z, gx, gy, z };
      }

      const cur = evalHit(q);
      const trail = [];
      for (let i = 7; i >= 0; i--) {
        const p = evalHit(Math.max(0, q - i * 0.032));
        trail.push([p.x, p.y]);
      }

      const r = FX.clamp(9.4 - q * 5.2 + (cur.z / 240) * 1.8, 2.8, 10.6);
      const tCol = hb.barreled ? "#00e5ff" : (hb.isHR ? "#ffd54f" : "rgba(255,255,255,0.6)");

      // Electric gold/cyan glow + trailing sparks on BARRELED hits
      if (hb.barreled && !FX.view.calm) {
        FX.glow(ctx, cur.x, cur.y, r * 3.8, "#ffd54f", 0.55);
        FX.glow(ctx, cur.x, cur.y, r * 2.4, "#00e5ff", 0.55);
        look.trailEmitT -= FX.view.dt;
        if (look.trailEmitT <= 0 && q < 0.95) {
          look.trailEmitT = 0.025;
          FX.emit({
            x: cur.x + (Math.random() - 0.5) * 4,
            y: cur.y + (Math.random() - 0.5) * 4,
            vx: (Math.random() - 0.5) * 28,
            vy: (Math.random() - 0.5) * 28,
            size: 2.6, life: 0.28, color: Math.random() > 0.45 ? "#ffd54f" : "#00e5ff", kind: "spark"
          });
        }
      }

      drawBaseball(ctx, cur.x, cur.y, r, t * 22, trail, tCol, cur.gy);

      // Trigger stadium fireworks once as HR clears the outfield wall
      const fwKey = `hr_${s.inning}_${s.score ? s.score.join("-") : ""}_${Math.round(hb.dist || 0)}_${Math.round((s.time || 0) / 3)}`;
      if (hb.isHR && q > 0.52 && look.fireworksKey !== fwKey) {
        look.fireworksKey = fwKey;
        FX.fireworks(FX.clamp(tx, 210, 750), 78);
      }
      return;
    }

    // Legacy fallback if s.hitBall wasn't populated
    if (s.phase === "result" && s.lastResult && /SINGLE|DOUBLE|TRIPLE|HOME RUN/i.test(s.msg || "")) {
      const hr = /HOME RUN/i.test(s.msg);
      const q = FX.clamp(1 - (s.msgT || 0) / 1.6, 0, 1);
      const tx = hr ? 310 : /TRIPLE/i.test(s.msg) ? 220 : /DOUBLE/i.test(s.msg) ? 750 : 640;
      const ty = hr ? 150 : /TRIPLE/i.test(s.msg) ? 255 : 305;
      const gx = FX.lerp(PLATE.x, tx, q);
      const gy = FX.lerp(PLATE.y - 10, ty, q);
      const z = Math.sin(q * Math.PI) * (hr ? 200 : 140);
      const bx = gx, by = gy - z;
      drawBaseball(ctx, bx, by, FX.clamp(8.5 - q * 5, 3, 9), t * 20, [[gx - (tx - PLATE.x) * 0.06, by + 16], [bx, by]], hr ? "#ffd54f" : "#ffffff", gy);
      const fwKey = `legacy_hr_${s.msg}_${Math.floor((s.time || 0) / 3)}`;
      if (hr && q > 0.55 && look.fireworksKey !== fwKey) {
        look.fireworksKey = fwKey;
        FX.fireworks(FX.clamp(tx, 220, 740), 78);
      }
    }
  }

  // =========================================================================
  // 6. BROADCAST SCOREBUG, ACTION PILLS, COMPACT TIMING BAR, STATCAST & HECKLES
  // =========================================================================

  function drawBSODots(ctx, x, y, n, max, color) {
    for (let i = 0; i < max; i++) {
      const lit = i < n;
      const dx = x + i * 11.5;
      if (lit) FX.glow(ctx, dx, y, 7, color, 0.45);
      FX.disc(ctx, dx, y, 3.8);
      FX.ink(ctx, lit ? color : "rgba(255,255,255,0.12)", 1, lit ? "#ffffff" : "rgba(255,255,255,0.34)");
    }
  }

  function drawScorebug(ctx, s, ui) {
    const v = FX.view;
    const x = v.x + 14, y = v.y + 12;
    const isBP = s.mode === "bp";
    const isDerby = s.mode === "derby";
    const team = s.half !== "top" && !isBP && !isDerby ? 1 : 0;
    const youColors = getTeamColors(s, ui);
    const oppColors = getOpponentColors(s, ui);

    ctx.save();
    let radarY = y + 81;

    if (isDerby) {
      // Phase 4: Sleek Home Run Derby Broadcast Scorebug
      const db = s.derby || { outsLeft: 10, maxOuts: 10, hrs: 0, score: 0, streak: 0, longestHr: 0, fireball: false };
      const maxOuts = db.maxOuts || 10;
      const outsLeft = FX.clamp(db.outsLeft !== undefined ? db.outsLeft : maxOuts, 0, maxOuts);
      const isFire = Boolean(db.fireball);
      const pulse = FX.view.calm ? 1 : (0.72 + 0.28 * Math.sin(FX.view.t * 10));
      const w = 342, h = 84;

      FX.box(ctx, x, y, w, h, 12);
      FX.ink(ctx, "rgba(12, 10, 24, 0.94)", 1.8, isFire ? `rgba(255, 109, 0, ${(0.65 + 0.35 * pulse).toFixed(2)})` : "rgba(255, 152, 0, 0.55)");

      // Top bar: HR DERBY + OUTS LEFT pips
      FX.box(ctx, x + 6, y + 6, w - 12, 26, 6);
      ctx.fillStyle = FX.fade(ctx, x, y + 6, x + w, y + 6, isFire ? ["#b91c1c", "#ea580c", "#9333ea"] : ["#9a3412", "#ea580c", "#b45309"]);
      ctx.fill();
      FX.text(ctx, "🔥 HR DERBY", x + 14, y + 19.5, { size: 11.5, weight: 900, font: FONT, align: "left", color: "#fffbeb" });
      FX.text(ctx, `OUTS: ${outsLeft}/${maxOuts}`, x + 114, y + 19.5, { size: 10, weight: 900, font: FONT, align: "left", color: "#ffe082" });

      // 10 crisp visual red/gold outs-remaining pips
      for (let i = 0; i < maxOuts; i++) {
        const alive = i < outsLeft;
        const px = x + 196 + i * 12.6;
        const py = y + 19;
        FX.disc(ctx, px, py, 3.6);
        FX.ink(ctx, alive ? (outsLeft <= 3 ? "#ff5252" : "#ffd54f") : "rgba(0,0,0,0.45)", 0.9, alive ? "#ffffff" : "rgba(255,255,255,0.22)");
      }

      // Bottom Derby stat tiles: HRS | SCORE | LONGEST
      const tiles = [
        ["HRS", String(db.hrs || 0), "#ffd54f"],
        ["SCORE", String(db.score || 0), "#ffab40"],
        ["LONGEST", db.longestHr > 0 ? `${Math.round(db.longestHr)} FT` : "--", "#80f5ff"]
      ];
      const tileW = (w - 24) / 3;
      for (let i = 0; i < tiles.length; i++) {
        const tx = x + 6 + i * (tileW + 6);
        FX.box(ctx, tx, y + 36, tileW, 42, 7);
        ctx.fillStyle = "rgba(255,255,255,0.06)"; ctx.fill();
        FX.text(ctx, tiles[i][0], tx + tileW * 0.5, y + 47, { size: 8.5, weight: 900, font: FONT, color: "#94a3b8" });
        FX.text(ctx, tiles[i][1], tx + tileW * 0.5, y + 66, { size: 16.5, weight: 900, font: FONT, color: tiles[i][2], fit: tileW - 10 });
      }
      radarY = y + h + 6;

      // Glowing Animated FIREBALL 2X! Banner right below scorebug when streak >= 3
      if (isFire) {
        const fbH = 26;
        FX.glow(ctx, x + w * 0.5, radarY + fbH * 0.5, w * 0.45, "#ff6d00", 0.36 * pulse);
        FX.box(ctx, x + 2, radarY, w - 4, fbH, 13);
        FX.ink(ctx, FX.fade(ctx, x, radarY, x + w, radarY, ["#c2410c", "#ea580c", "#a21caf"]), 1.8, "#ffd54f");
        FX.text(ctx, `🔥 FIREBALL 2X!  (STREAK ${db.streak || 3})`, x + w * 0.5, radarY + fbH * 0.5 + 0.5, {
          size: 12, weight: 900, font: FONT, color: "#fffbeb", line: "#431407", width: 2.5, fit: w - 24
        });
        radarY += fbH + 5;
      }

    } else if (isBP) {
      // Batting Practice Broadcast Card
      const w = 312, h = 76;
      FX.box(ctx, x, y, w, h, 12);
      FX.ink(ctx, "rgba(8, 15, 30, 0.92)", 1.6, "rgba(0, 229, 255, 0.5)");
      FX.box(ctx, x + 6, y + 6, w - 12, 24, 6);
      ctx.fillStyle = FX.fade(ctx, x, y + 6, x + w, y + 6, ["#0277bd", "#00acc1"]);
      ctx.fill();
      FX.text(ctx, "⚡ BATTING PRACTICE", x + 16, y + 18.5, { size: 12.5, weight: 900, font: FONT, align: "left", color: "#ffffff" });
      const bp = s.bp || ui.bpStats || {};
      const st = s.stats || {};
      const hrs = bp.hrs !== undefined ? bp.hrs : (Array.isArray(st.hrs) ? st.hrs[0] : (st.hrs || 0));
      const barrels = bp.barrels !== undefined ? bp.barrels : (st.barrels || 0);
      const streak = bp.streak !== undefined ? bp.streak : (st.bpStreak !== undefined ? st.bpStreak : (s.streak || 0));
      const best = bp.bestHR || st.longestHr || st.longestHR || st.bestHR || 0;

      const tiles = [
        ["HR", String(hrs), "#ffd54f"],
        ["BARRELS", String(barrels), "#00e5ff"],
        ["STREAK", String(streak), "#69f0ae"],
        ["BEST FT", best > 0 ? `${Math.round(best)}` : "--", "#e2e8f0"]
      ];
      for (let i = 0; i < tiles.length; i++) {
        const tx = x + 6 + i * 76;
        FX.box(ctx, tx, y + 34, 72, 36, 6);
        ctx.fillStyle = "rgba(255,255,255,0.05)"; ctx.fill();
        FX.text(ctx, tiles[i][0], tx + 36, y + 44, { size: 8.5, weight: 900, font: FONT, color: "#94a3b8" });
        FX.text(ctx, tiles[i][1], tx + 36, y + 60, { size: 15, weight: 900, font: FONT, color: tiles[i][2] });
      }
    } else {
      // Full ESPN-Caliber Broadcast Scorebug (1P, League w/ Rival Tint, or 2P Versus P1/P2!)
      const D = getData();
      const maxInns = s.maxInnings || D.innings || 5;
      const w = 342, h = 76;
      FX.box(ctx, x, y, w, h, 12);
      FX.ink(ctx, "rgba(8, 14, 28, 0.92)", 1.6, "rgba(255,255,255,0.24)");
      ctx.fillStyle = "rgba(255,255,255,0.07)";
      ctx.fillRect(x + 10, y + 1, w - 20, 2);

      const topBat = s.half === "top";
      FX.box(ctx, x + 7, y + 7, 134, 28, 6);
      FX.ink(ctx, youColors[0], topBat ? 1.5 : 0, youColors[3] || "#93c5fd");
      FX.box(ctx, x + 7, y + 41, 134, 28, 6);
      FX.ink(ctx, oppColors[0], !topBat ? 1.5 : 0, oppColors[3] || "#fca5a5");

      FX.disc(ctx, x + 16, topBat ? y + 21 : y + 55, 3);
      ctx.fillStyle = "#ffd54f"; ctx.fill();

      const lbl0 = getTeamLabel(s, 0);
      const lbl1 = getTeamLabel(s, 1);
      FX.text(ctx, lbl0, x + 25, y + 21.5, { size: 13.5, weight: 900, font: FONT, align: "left", color: "#fff", fit: 74 });
      FX.text(ctx, lbl1, x + 25, y + 55.5, { size: 13.5, weight: 900, font: FONT, align: "left", color: "#fff", fit: 74 });
      FX.text(ctx, String(s.score ? s.score[0] : 0), x + 132, y + 21.5, { size: 19, weight: 900, font: FONT, align: "right", color: "#fff" });
      FX.text(ctx, String(s.score ? s.score[1] : 0), x + 132, y + 55.5, { size: 19, weight: 900, font: FONT, align: "right", color: "#fff" });

      // Inning + Half arrow
      const ix = x + 162;
      const inn = s.inning || 1;
      FX.poly(ctx, topBat
        ? [ix - 7, y + 24, ix, y + 14, ix + 7, y + 24]
        : [ix - 7, y + 50, ix, y + 60, ix + 7, y + 50]
      );
      ctx.fillStyle = "#ffd54f"; ctx.fill();
      FX.text(ctx, String(inn) + (inn > maxInns ? "★" : ""), ix, y + 38, { size: 16, weight: 900, font: FONT, color: "#fff" });

      // Illuminated 3-Base Diamond
      const bx = x + 208, by = y + 40;
      const bases = (s.bases && s.bases[team]) || [0, 0, 0];
      [[bx + 15, by], [bx, by - 15], [bx - 15, by]].forEach((bp, i) => {
        ctx.save();
        ctx.translate(bp[0], bp[1]);
        ctx.rotate(Math.PI / 4);
        if (bases[i]) FX.glow(ctx, 0, 0, 13, "#ffd54f", 0.45);
        ctx.fillStyle = bases[i] ? "#ffd54f" : "rgba(255,255,255,0.12)";
        ctx.strokeStyle = bases[i] ? "#ffffff" : "rgba(255,255,255,0.52)";
        ctx.lineWidth = 1.3;
        ctx.fillRect(-5.8, -5.8, 11.6, 11.6);
        ctx.strokeRect(-5.8, -5.8, 11.6, 11.6);
        ctx.restore();
      });

      // B · S · O Lights
      const lx = x + 250;
      FX.text(ctx, "B", lx, y + 19, { size: 10.5, weight: 900, font: FONT, color: "#81c784" });
      drawBSODots(ctx, lx + 16, y + 19, s.balls || 0, 4, "#4caf50");

      FX.text(ctx, "S", lx, y + 39, { size: 10.5, weight: 900, font: FONT, color: "#ffd54f" });
      drawBSODots(ctx, lx + 16, y + 39, s.strikes || 0, 3, "#ffb300");

      FX.text(ctx, "O", lx, y + 59, { size: 10.5, weight: 900, font: FONT, color: "#ef9a9a" });
      drawBSODots(ctx, lx + 16, y + 59, (s.outs && s.outs[team]) || 0, 3, "#ef5350");
    }

    // Pitcher Stamina Meter cleanly attached beneath scorebug when pitching!
    const showStamina = !isBP && !isDerby && (
      s.isMultiplayer
        ? (s.phase === "pitchSelect" || s.phase === "pitchFight" || s.phase === "pitchFlightCpu")
        : s.half !== "top"
    );
    if (showStamina) {
      const stam = FX.clamp(s.pitcherStamina !== undefined ? s.pitcherStamina : 1, 0, 1);
      const isTired = stam < 0.35;
      const isMid = !isTired && stam <= 0.60;
      const pulse = FX.view.calm ? 1 : (0.65 + 0.35 * Math.sin(FX.view.t * 10));
      const stamColors = isTired ? ["#ff8a80", "#d50000"] : (isMid ? ["#ffe082", "#ff9100"] : ["#69f0ae", "#00c853"]);
      const borderCol = isTired ? `rgba(255, 82, 82, ${(0.55 + 0.45 * pulse).toFixed(2)})` : (isMid ? "#ffab40" : "#69f0ae");

      FX.box(ctx, x + 2, radarY, 338, 22, 11);
      FX.ink(ctx, "rgba(8, 14, 28, 0.92)", 1.3, borderCol);
      FX.text(ctx, "STAMINA", x + 14, radarY + 11.5, { size: 9.5, weight: 900, font: FONT, align: "left", color: "#cbd5e1" });
      FX.bar(ctx, x + 74, radarY + 5, 198, 12, stam, stamColors);

      if (isTired) {
        FX.glow(ctx, x + 306, radarY + 11, 20, "#ff5252", 0.35 * pulse);
        FX.box(ctx, x + 278, radarY + 3, 56, 16, 8);
        FX.ink(ctx, "rgba(213, 0, 0, 0.88)", 1, "#ff8a80");
        FX.text(ctx, "TIRED", x + 306, radarY + 11.5, { size: 9, weight: 900, font: FONT, color: "#ffffff" });
      } else {
        FX.text(ctx, `${Math.round(stam * 100)}%`, x + 306, radarY + 11.5, { size: 10.5, weight: 900, font: FONT, color: stamColors[0] });
      }
      radarY += 26;
    }

    // Attached Pitch Radar Tag directly below scorebug (and below Stamina/Fireball)
    const activeP = s.cpuPitch || s.pitch || s.lastPitch;
    if (activeP && activeP.type) {
      const pCol = pitchColor(activeP.type);
      const mph = activeP.mph || activeP.type.mph || "";
      const pLbl = (activeP.type.label || "PITCH").toUpperCase() + (mph ? `  ·  ${Math.round(mph)} MPH` : "");
      FX.box(ctx, x + 2, radarY, 206, 24, 8);
      FX.ink(ctx, "rgba(8, 14, 28, 0.88)", 1.2, pCol);
      FX.disc(ctx, x + 15, radarY + 12, 4.2);
      ctx.fillStyle = pCol; ctx.fill();
      FX.text(ctx, pLbl, x + 26, radarY + 12.5, { size: 11.5, weight: 900, font: FONT, align: "left", color: "#f1f5f9", fit: 174 });

      const rawAcc = String(activeP.accuracy || activeP.grade || activeP.rating || "").toLowerCase();
      const showAcc = !isBP && !isDerby && (s.phase === "pitchFlightCpu" || (s.phase === "result" && (s.msgT || 0) > 0 && (s.half !== "top" || s.isMultiplayer))) && rawAcc;
      if (showAcc) {
        let badgeTxt = "SOLID", badgeBg = "rgba(0, 151, 167, 0.92)", badgeRim = "#80f5ff", badgeFg = "#ffffff";
        if (rawAcc === "dot" || activeP.isDot) {
          badgeTxt = "🎯 DOT!"; badgeBg = "rgba(180, 120, 0, 0.95)"; badgeRim = "#ffd54f"; badgeFg = "#fffde7";
          FX.glow(ctx, x + 258, radarY + 12, 26, "#ffd54f", 0.35);
        } else if (rawAcc === "hanger" || rawAcc === "wild") {
          badgeTxt = rawAcc === "wild" ? "WILD!" : "HANGER!"; badgeBg = "rgba(183, 28, 28, 0.94)"; badgeRim = "#ff8a80"; badgeFg = "#ffffff";
        }
        FX.box(ctx, x + 214, radarY, 92, 24, 8);
        FX.ink(ctx, badgeBg, 1.4, badgeRim);
        FX.text(ctx, badgeTxt, x + 260, radarY + 12.5, { size: 11, weight: 900, font: FONT, color: badgeFg, fit: 80 });
      }
      radarY += 28;
    }

    // Phase 3: Compact Broadcast At-Bat / Pitcher Info Card + Active Dugout Buff Pill
    drawPlayerInfoAndBuff(ctx, s, ui, x + 2, radarY, youColors);
    ctx.restore();
  }

  /** Phase 3: Sleek left-edge At-Bat Batter Card (with CON/PWR/SPD mini bars) or Pitcher Card (with ⚠️ WARNED badge) + Active Buff Pill. */
  function drawPlayerInfoAndBuff(ctx, s, ui, x, startY, youColors) {
    const isBP = s.mode === "bp";
    const isDerby = s.mode === "derby";
    const isPitchingPhase = s.phase === "pitchSelect" || s.phase === "pitchFight" || s.phase === "pitchFlightCpu" || s.phase === "fieldPlay" || s.phase === "fieldWait" || s.phase === "fieldSwing";
    const batting = isBP || isDerby || (s.isMultiplayer ? !isPitchingPhase : s.half === "top");
    const roster = getRoster(s, ui);
    const activeColors = (s.isMultiplayer && s.half === "bottom") ? getOpponentColors(s, ui) : youColors;
    let cy = startY;
    const cardW = 248;

    if (batting) {
      const lineup = roster && Array.isArray(roster.lineup) ? roster.lineup : null;
      const batter = s.currentBatter || (lineup && lineup[(s.lineupIdx || 0) % lineup.length]) || null;
      if (batter) {
        const bNum = batter.num !== undefined ? batter.num : 7;
        const bName = String(batter.name || "SLUGGER").toUpperCase();
        const bPos = String(batter.pos || "DH").toUpperCase();
        const con = FX.clamp((batter.contact !== undefined ? batter.contact : (batter.stats && batter.stats.contact)) || 75, 0, 99);
        const pwr = FX.clamp((batter.power !== undefined ? batter.power : (batter.stats && batter.stats.power)) || 75, 0, 99);
        const spd = FX.clamp((batter.speed !== undefined ? batter.speed : (batter.stats && batter.stats.speed)) || 75, 0, 99);

        const ch = 46;
        FX.box(ctx, x, cy, cardW, ch, 9);
        FX.ink(ctx, "rgba(8, 14, 28, 0.88)", 1.2, activeColors[3] || "rgba(96,165,250,0.45)");
        FX.box(ctx, x + 4, cy + 5, 4, ch - 10, 2);
        ctx.fillStyle = activeColors[0]; ctx.fill();

        FX.text(ctx, `#${bNum} ${bName}  ·  ${bPos}`, x + 14, cy + 14.5, {
          size: 11, weight: 900, font: FONT, align: "left", color: "#f8fafc", fit: cardW - 22
        });

        const stats = [
          ["CON", con, "#38bdf8"],
          ["PWR", pwr, "#ff9800"],
          ["SPD", spd, "#69f0ae"]
        ];
        const segW = (cardW - 22) / 3;
        for (let i = 0; i < stats.length; i++) {
          const sx = x + 14 + i * segW;
          const [lbl, val, col] = stats[i];
          FX.text(ctx, lbl, sx, cy + 29, { size: 8, weight: 900, font: FONT, align: "left", color: "#94a3b8" });
          FX.text(ctx, String(Math.round(val)), sx + segW - 8, cy + 29, { size: 8.5, weight: 900, font: FONT, align: "right", color: col });
          FX.box(ctx, sx, cy + 35, segW - 8, 5, 2.5);
          ctx.fillStyle = "rgba(255,255,255,0.12)"; ctx.fill();
          FX.box(ctx, sx, cy + 35, Math.max(4, (segW - 8) * (val / 99)), 5, 2.5);
          ctx.fillStyle = col; ctx.fill();
        }
        cy += ch + 5;
      }
    } else {
      const pitcher = s.currentPitcher || (roster && roster.pitcher) || { num: 34, name: "ACE MAVERICK", pos: "SP" };
      const pNum = pitcher.num !== undefined ? pitcher.num : 34;
      const pName = String(pitcher.name || "ACE MAVERICK").toUpperCase();
      const pPos = String(pitcher.pos || "SP").toUpperCase();
      const warned = Boolean(s.hbpWarned) && !s.isMultiplayer;
      const ch = 28;
      const pulse = FX.view.calm ? 1 : (0.68 + 0.32 * Math.sin(FX.view.t * 10));

      FX.box(ctx, x, cy, cardW, ch, 8);
      FX.ink(ctx, "rgba(8, 14, 28, 0.88)", 1.2, warned ? `rgba(255, 82, 82, ${(0.55 + 0.45 * pulse).toFixed(2)})` : (youColors[3] || "rgba(96,165,250,0.45)"));
      FX.box(ctx, x + 4, cy + 5, 4, ch - 10, 2);
      ctx.fillStyle = youColors[0]; ctx.fill();

      FX.text(ctx, `#${pNum} ${pName} · ${pPos}`, x + 14, cy + 14.5, {
        size: 10.2, weight: 900, font: FONT, align: "left", color: "#f8fafc", fit: warned ? (cardW - 94) : (cardW - 22)
      });

      if (warned) {
        FX.glow(ctx, x + cardW - 36, cy + 14, 20, "#ff5252", 0.38 * pulse);
        FX.box(ctx, x + cardW - 70, cy + 5, 65, 18, 9);
        FX.ink(ctx, "rgba(213, 0, 0, 0.92)", 1.1, "#ff8a80");
        FX.text(ctx, "⚠ WARNED", x + cardW - 37.5, cy + 14.5, { size: 8.2, weight: 900, font: FONT, color: "#fff8e1" });
      }
      cy += ch + 5;
    }

    if (s.activeBuff) {
      const b = s.activeBuff;
      const bText = b.label
        ? String(b.label)
        : (b.name ? String(b.name) : (b.desc ? String(b.desc) : "INNING BOOST"));
      const fullLbl = /^⚡|^🔥|^🎯|^⚾/.test(bText) ? bText.toUpperCase() : ("⚡ BUFF: " + bText.toUpperCase());
      const pulse = FX.view.calm ? 1 : (0.72 + 0.28 * Math.sin(FX.view.t * 7.5));
      const bh = 23;
      FX.glow(ctx, x + cardW * 0.5, cy + bh * 0.5, cardW * 0.45, "#ffd54f", 0.24 * pulse);
      FX.box(ctx, x, cy, cardW, bh, 11.5);
      FX.ink(ctx, FX.fade(ctx, x, cy, x + cardW, cy, ["rgba(14, 42, 68, 0.94)", "rgba(56, 38, 8, 0.94)", "rgba(14, 42, 68, 0.94)"]), 1.5, "#ffd54f");
      FX.text(ctx, fullLbl, x + cardW * 0.5, cy + bh * 0.5 + 0.5, {
        size: 10.5, weight: 900, font: FONT, color: "#ffe082", line: INK, width: 2, fit: cardW - 18
      });
    }
  }

  /** Draws a glowing controller connection badge (🎮 P1 or 🎮 P1+P2) when ui.padCount > 0. */
  function drawGamepadBadge(ctx, x, y, h, padCount) {
    if (!padCount || padCount <= 0) return 0;
    const lbl = padCount >= 2 ? "🎮 P1+P2" : "🎮 P1";
    const w = padCount >= 2 ? 70 : 54;
    ctx.save();
    FX.glow(ctx, x - w * 0.5, y + h * 0.5, w * 0.55, "#69f0ae", 0.22);
    FX.box(ctx, x - w, y, w, h, h * 0.5);
    FX.ink(ctx, "rgba(6, 46, 32, 0.92)", 1.3, "#69f0ae");
    FX.text(ctx, lbl, x - w * 0.5, y + h * 0.5 + 0.5, { size: 9.5, weight: 900, font: FONT, color: "#b9f6ca", fit: w - 8 });
    ctx.restore();
    return w;
  }

  function drawTopRightControls(ctx, s, ui) {
    const v = FX.view;
    const rightX = v.x + v.w - 14;
    const y = v.y + 12;
    const hover = ui.hoverBtn || null;
    const isBP = s.mode === "bp";
    const isDerby = s.mode === "derby";
    const isPitchingPhase = s.phase === "pitchSelect" || s.phase === "pitchFight" || s.phase === "pitchFlightCpu" || s.phase === "fieldPlay" || s.phase === "fieldWait" || s.phase === "fieldSwing";
    const batting = isBP || isDerby || (s.isMultiplayer ? !isPitchingPhase : s.half === "top");
    const swingMode = ui.swingMode || s.swingType || s.swingMode || "contact";
    const isPower = swingMode === "power";
    const isBunt = swingMode === "bunt";
    const muted = Boolean(ui.muted);
    const touchOn = Boolean(ui.touchEnabled);

    // Row 1: SFX Mute toggle + Swing Mode / Bunt / Exit BP
    const muteW = 86;
    drawButton(ctx, {
      id: "toggle_mute",
      x: rightX - muteW, y, w: muteW, h: 28,
      label: muted ? "MUTED [M]" : "SFX [M]",
      style: muted ? "chipOff" : "glass",
      hover: hover === "toggle_mute" || hover === "mute",
      radius: 14, fontSize: 10
    });

    let cursorX = rightX - muteW - 6;

    if (batting) {
      const swW = 100;
      cursorX -= swW;
      drawButton(ctx, {
        id: "swing_mode",
        x: cursorX, y, w: swW, h: 28,
        label: isPower ? "POWER [P]" : "CONTACT [P]",
        style: isBunt ? "glass" : (isPower ? "power" : "secondary"),
        active: !isBunt,
        hover: hover === "swing_mode",
        radius: 14, fontSize: 10
      });

      if (!isDerby) {
        const buntW = 74;
        cursorX -= (6 + buntW);
        drawButton(ctx, {
          id: "bunt_mode",
          x: cursorX, y, w: buntW, h: 28,
          label: "BUNT [B]",
          style: isBunt ? "primary" : "glass",
          active: isBunt,
          hover: hover === "bunt_mode",
          radius: 14, fontSize: 10
        });
      }
      cursorX -= 6;
    }

    if (isBP) {
      const exitW = 76;
      drawButton(ctx, {
        id: "exit_bp",
        x: cursorX - exitW, y, w: exitW, h: 28,
        label: "EXIT BP",
        style: "danger",
        hover: hover === "exit_bp",
        radius: 14, fontSize: 10
      });

      // BP Pitch Filter Strip cleanly below Row 1
      const activeFilter = ui.bpPitchFilter || s.pitchFilter || s.bpFilter || "all";
      const chipW = 46, gap = 5;
      const totalW = BP_FILTERS.length * chipW + (BP_FILTERS.length - 1) * gap;
      let cx = rightX - totalW;
      const cy = y + 35;
      for (let i = 0; i < BP_FILTERS.length; i++) {
        const f = BP_FILTERS[i];
        const isOn = activeFilter === f.key;
        drawButton(ctx, {
          id: f.id,
          x: cx, y: cy, w: chipW, h: 23,
          label: f.label,
          style: isOn ? "chipOn" : "chipOff",
          active: isOn,
          hover: hover === f.id,
          radius: 7, fontSize: 9.5
        });
        cx += chipW + gap;
      }
      // Compact TOUCH toggle + pad badge cleanly under BP filters
      const touchW = 74;
      drawButton(ctx, {
        id: "toggle_touch",
        x: rightX - touchW, y: y + 63, w: touchW, h: 22,
        label: touchOn ? "TOUCH: ON" : "TOUCH",
        style: touchOn ? "chipOn" : "glass",
        active: touchOn,
        hover: hover === "toggle_touch",
        radius: 11, fontSize: 9
      });
      if (ui.padCount > 0) {
        drawGamepadBadge(ctx, rightX - touchW - 6, y + 63, 22, ui.padCount);
      }
    } else {
      // Row 2 Utility Strip: MENU [ESC] | 📱 TOUCH | Role Pill | 🎮 Pad Badge
      const row2Y = y + 34;
      const menuW = 74;
      let r2X = rightX - menuW;
      drawButton(ctx, {
        id: "go_title",
        x: r2X, y: row2Y, w: menuW, h: 24,
        label: "MENU [ESC]",
        style: "glass",
        hover: hover === "go_title",
        radius: 12, fontSize: 9.5
      });

      const touchW = 76;
      r2X -= (6 + touchW);
      drawButton(ctx, {
        id: "toggle_touch",
        x: r2X, y: row2Y, w: touchW, h: 24,
        label: touchOn ? "📱 TOUCH" : "📱 TOUCH",
        style: touchOn ? "chipOn" : "glass",
        active: touchOn,
        hover: hover === "toggle_touch",
        radius: 12, fontSize: 9.5
      });

      const youColors = getTeamColors(s, ui);
      const oppColors = getOpponentColors(s, ui);
      let roleText = batting ? "YOU BAT" : "YOU FIELD";
      let roleFill = batting ? youColors[0] : oppColors[0];
      let roleW = 86;

      if (isDerby) {
        roleText = "HR DERBY";
        roleFill = "#ea580c";
        roleW = 82;
      } else if (s.isMultiplayer) {
        const batTeam = s.half === "bottom" ? 1 : 0;
        const batNm = getTeamLabel(s, batTeam);
        const pitNm = getTeamLabel(s, 1 - batTeam);
        roleFill = batTeam === 0 ? youColors[0] : oppColors[0];
        if (s.mpStyle === "simultaneous") {
          roleText = `${batNm} BAT · ${pitNm} PIT`;
          roleW = 122;
        } else {
          roleText = `${batNm} AT BAT`;
          roleW = 88;
        }
      }

      r2X -= (6 + roleW);
      FX.box(ctx, r2X, row2Y, roleW, 24, 12);
      FX.ink(ctx, roleFill, 1.4, "rgba(255,255,255,0.48)");
      FX.text(ctx, roleText, r2X + roleW * 0.5, row2Y + 12.5, { size: 9.8, weight: 900, font: FONT, color: "#fff", fit: roleW - 10 });

      if (ui.padCount > 0) {
        drawGamepadBadge(ctx, r2X - 6, row2Y, 24, ui.padCount);
      }
    }
  }

  /** Renders a sleek floating controller/input toast pill without covering scorebug or jumbotron. */
  function drawInputToast(ctx, s, ui) {
    if (!ui || !ui.inputToast) return;
    const msg = String(ui.inputToast).trim();
    if (!msg) return;
    const isMenu = Boolean(s._title || s._customizer || ui.screen === "setup" || ui.screen === "league" || ui.screen === "customizer" || s.status === "gameOver");
    const ty = isMenu ? 14 : 124; // Below Jumbotron during gameplay so it never obscures Scorebug/Jumbotron!
    const w = FX.clamp(msg.length * 8.4 + 44, 190, 420);
    const h = 28;
    const x = 480 - w * 0.5;

    ctx.save();
    FX.glow(ctx, 480, ty + h * 0.5, w * 0.42, "#00e5ff", 0.22);
    FX.box(ctx, x, ty, w, h, 14);
    FX.ink(ctx, "rgba(8, 18, 36, 0.94)", 1.5, "#38bdf8");
    FX.text(ctx, msg, 480, ty + h * 0.5 + 0.5, { size: 11.5, weight: 900, font: FONT, color: "#e0f2fe", fit: w - 22 });
    ctx.restore();
  }

  /** Phase 2: 5-Pitch Arsenal Selector Bar at bottom of screen during "pitchSelect". */
  function drawPitchArsenalBar(ctx, s, ui) {
    const hover = ui.hoverBtn || null;
    const selKey = getSelectedPitchKey(s);
    const cardW = 122, cardH = 44, gap = 8;
    const totalW = ARSENAL.length * cardW + (ARSENAL.length - 1) * gap;
    const startX = 480 - totalW * 0.5;
    const y = 522;

    ctx.save();
    for (let i = 0; i < ARSENAL.length; i++) {
      const p = ARSENAL[i];
      const cx = startX + i * (cardW + gap);
      const isSel = selKey === p.key;
      const isHov = hover === p.id;
      const lift = isSel ? -3 : (isHov ? -1.5 : 0);

      buttons.push({ id: p.id, x: cx, y: y + lift, w: cardW, h: cardH });

      if (isSel || isHov) {
        FX.glow(ctx, cx + cardW * 0.5, y + lift + cardH * 0.5, cardW * 0.58, p.color, isSel ? 0.36 : 0.22);
      }

      // Drop shadow
      FX.box(ctx, cx, y + 3, cardW, cardH, 11);
      ctx.fillStyle = "rgba(0,0,0,0.46)"; ctx.fill();

      // Card body
      FX.box(ctx, cx, y + lift, cardW, cardH, 11);
      ctx.fillStyle = isSel
        ? FX.fade(ctx, cx, y + lift, cx, y + lift + cardH, ["rgba(26, 40, 74, 0.96)", "rgba(10, 17, 36, 0.98)"])
        : "rgba(9, 15, 30, 0.88)";
      ctx.fill();

      // Color accent top bar
      ctx.save();
      FX.box(ctx, cx + 1.5, y + lift + 1.5, cardW - 3, 5, 3);
      ctx.fillStyle = p.color;
      ctx.globalAlpha = isSel ? 1 : 0.55;
      ctx.fill();
      ctx.restore();

      // Rim border
      FX.box(ctx, cx, y + lift, cardW, cardH, 11);
      ctx.strokeStyle = isSel ? p.color : (isHov ? "#ffffff" : "rgba(255,255,255,0.22)");
      ctx.lineWidth = isSel ? 2.4 : 1.2;
      ctx.stroke();

      // Title + movement subtext
      FX.text(ctx, `${p.num} · ${p.label}`, cx + cardW * 0.5, y + lift + 19, {
        size: 12.5, weight: 900, font: FONT, color: isSel ? "#ffffff" : "#cbd5e1", fit: cardW - 14
      });
      FX.text(ctx, p.sub, cx + cardW * 0.5, y + lift + 34, {
        size: 9.2, weight: 800, font: FONT, color: isSel ? p.color : "#94a3b8", fit: cardW - 14
      });
    }

    // Phase 3: Cheeky "💥 BEAN [X]" button above right end of Pitch Arsenal bar!
    {
      const warned = Boolean(s.hbpWarned);
      const bw = warned ? 168 : 132;
      const bh = warned ? 34 : 28;
      const bx = startX + totalW - bw;
      const by = y - bh - 7;
      if (warned && !FX.view.calm) {
        const pulse = 0.65 + 0.35 * Math.sin(FX.view.t * 11);
        FX.glow(ctx, bx + bw * 0.5, by + bh * 0.5, bw * 0.55, "#ff5252", 0.42 * pulse);
      }
      drawButton(ctx, {
        id: "bean_pitch",
        x: bx, y: by, w: bw, h: bh,
        label: "💥 BEAN [X]",
        sub: warned ? "⚠️ 1 MORE = BRAWL!" : null,
        style: "danger",
        active: warned,
        hover: hover === "bean_pitch",
        radius: 12,
        fontSize: 11.5
      });
    }

    // Crisp bottom hint pill
    FX.box(ctx, 200, 572, 560, 22, 11);
    FX.ink(ctx, "rgba(8, 14, 28, 0.86)", 1.1, "rgba(255,255,255,0.18)");
    FX.text(ctx, "Aim Target in/out of Zone  ·  CLICK / SPACE to Pitch  ·  1-5 Select Pitch  ·  X Bean", 480, 583.5, {
      size: 10.8, weight: 800, font: FONT, color: "#cbd5e1", fit: 540
    });
    ctx.restore();
  }

  /** Phase 2: Cursor-Fight bottom status pill ("pitchFight"). */
  function drawPitchFightHud(ctx, s, ui, t) {
    const pf = s.pitchFight || {};
    const err = Math.hypot((pf.ballX || 0) - (pf.targetX || 0), (pf.ballY || 0) - (pf.targetY || 0));
    const inDot = err <= 0.24;
    const inGood = err <= 0.52;
    const rimCol = inDot ? "#ffd54f" : (inGood ? "#00e5ff" : "#ff5252");
    const statusTag = inDot ? "🎯 DOT!" : (inGood ? "SOLID" : "WILD!");

    ctx.save();
    FX.box(ctx, 240, 548, 480, 38, 19);
    FX.ink(ctx, "rgba(8, 14, 28, 0.92)", 2, rimCol);
    FX.text(ctx, "FIGHT THE DRIFT — KEEP IT ON TARGET!", 438, 567.5, { size: 13.5, weight: 900, font: FONT, color: "#f8fafc", fit: 360 });
    FX.box(ctx, 636, 555, 74, 24, 12);
    FX.ink(ctx, inDot ? "rgba(255, 193, 7, 0.28)" : (inGood ? "rgba(0, 229, 255, 0.22)" : "rgba(255, 82, 82, 0.28)"), 1.2, rimCol);
    FX.text(ctx, statusTag, 673, 567.5, { size: 11, weight: 900, font: FONT, color: rimCol });
    ctx.restore();
  }

  /** Phase 2: Interactive Fielding HUD — Chase prompt + Hold-SPACE Throw Meter & Clickable Base Targets ("fieldPlay"). */
  function drawFieldPlayHud(ctx, s, ui, t) {
    const fp = s.fieldPlay;
    if (!fp) return;
    const hover = ui.hoverBtn || null;
    const pulse = FX.view.calm ? 1 : (0.72 + 0.28 * Math.sin(t * 9));

    if (fp.stage === "chase") {
      ctx.save();
      const diving = fp.diveT > 0;
      FX.box(ctx, 266, 548, 428, 36, 18);
      FX.ink(ctx, "rgba(8, 14, 28, 0.90)", 1.6, diving ? "#ffd54f" : "#00e5ff");
      FX.text(ctx, diving ? "⚡ DIVING LAYOUT! ⚡" : "MOVE MOUSE to Field  ·  SPACE / CLICK to Dive!", 480, 566.5, {
        size: 13.5, weight: 900, font: FONT, color: diving ? "#ffd54f" : "#e0f7fa", fit: 404
      });
      ctx.restore();
      return;
    }

    if (fp.stage === "throw") {
      const mw = 440, mx = 480 - mw * 0.5, my = 556;
      const tb = normalizeBaseIdx(fp.throwTargetBase || 1);
      const ch = FX.clamp(fp.throwCharge || 0, 0, 1);

      ctx.save();
      // Special situation banner above throw bar (Double Play or Sac Fly!)
      if (fp.doublePlayPossible || fp.sacFlyPossible) {
        const sitText = fp.doublePlayPossible ? "⚡ DOUBLE PLAY → 2B!" : "THROW HOME — TAG UP!";
        const sitCol = fp.doublePlayPossible ? "#00e5ff" : "#ffd54f";
        FX.glow(ctx, 480, my - 56, 110, sitCol, 0.30 * pulse);
        FX.box(ctx, 356, my - 68, 248, 24, 12);
        FX.ink(ctx, "rgba(8, 16, 36, 0.94)", 1.8, sitCol);
        FX.text(ctx, sitText, 480, my - 55.5, { size: 12.5, weight: 900, font: FONT, color: sitCol });
      }

      // Main Throw Meter Panel
      FX.box(ctx, mx - 18, my - 40, mw + 36, 76, 16);
      FX.ink(ctx, "rgba(8, 14, 28, 0.92)", 1.6, "rgba(255, 213, 79, 0.55)");

      // Clickable Base Target Selector Row ("1B [1] · 2B [2] · 3B [3] · HOME [4]")
      const baseBtns = [
        { id: "throw_1", idx: 1, label: "1B [1]" },
        { id: "throw_2", idx: 2, label: "2B [2]" },
        { id: "throw_3", idx: 3, label: "3B [3]" },
        { id: "throw_4", idx: 4, label: "HOME [4]" }
      ];
      const bw = 96, bgap = 10;
      const bStartX = 480 - (4 * bw + 3 * bgap) * 0.5;
      for (let i = 0; i < baseBtns.length; i++) {
        const bb = baseBtns[i];
        const active = tb === bb.idx;
        drawButton(ctx, {
          id: bb.id,
          x: bStartX + i * (bw + bgap),
          y: my - 33,
          w: bw, h: 24,
          label: bb.label,
          style: active ? "power" : "chipOff",
          active,
          hover: hover === bb.id,
          radius: 8, fontSize: 10.5
        });
      }

      // Charge Track Base
      const ty = my - 1, th = 14;
      FX.box(ctx, mx, ty, mw, th, 7);
      FX.ink(ctx, "#141c33", 1.2, "rgba(255,255,255,0.22)");

      // Glowing Green-Gold LASER SWEET SPOT (0.60..0.86)
      const lx = mx + mw * 0.60, lw = mw * 0.26;
      FX.glow(ctx, lx + lw * 0.5, ty + th * 0.5, lw * 0.65, "#ffd54f", 0.28 * pulse);
      FX.box(ctx, lx, ty - 2, lw, th + 4, 5);
      ctx.fillStyle = FX.fade(ctx, lx, ty, lx + lw, ty, ["rgba(105, 240, 174, 0.78)", "rgba(255, 213, 79, 0.92)", "rgba(105, 240, 174, 0.78)"]);
      ctx.fill();

      // Red ERRANT OVERCHARGE (>0.96) danger cap
      const rx = mx + mw * 0.95, rw = mw * 0.05;
      FX.box(ctx, rx, ty - 1, rw, th + 2, 4);
      ctx.fillStyle = "rgba(255, 59, 48, 0.85)";
      ctx.fill();

      // Live Filling Charge Bar
      if (ch > 0.005) {
        const inLaser = ch >= 0.60 && ch <= 0.86;
        const isErrant = ch > 0.96;
        const fillCols = isErrant ? ["#ff8a80", "#d50000"] : (inLaser ? ["#fff9c4", "#ffd54f", "#ffab00"] : ["#80f5ff", "#00b8d4"]);
        ctx.save();
        FX.box(ctx, mx + 2, ty + 2, mw - 4, th - 4, 5);
        ctx.clip();
        ctx.fillStyle = FX.fade(ctx, mx, ty, mx + mw * ch, ty, fillCols);
        ctx.fillRect(mx + 2, ty + 2, (mw - 4) * ch, th - 4);
        ctx.restore();

        // Bright indicator needle at tip
        const nx = mx + mw * ch;
        FX.disc(ctx, nx, ty + th * 0.5, 7.2);
        FX.ink(ctx, isErrant ? "#ff5252" : (inLaser ? "#ffd54f" : "#ffffff"), 2, INK);
      }

      // Micro "LASER" label over sweet spot
      FX.text(ctx, "LASER", lx + lw * 0.5, ty + th * 0.5 + 0.5, { size: 9, weight: 900, font: FONT, color: "#07101f" });

      // Bottom prompt
      FX.text(ctx, "HOLD SPACE / CLICK — RELEASE IN GOLD FOR LASER!", 480, my + 24.5, {
        size: 11, weight: 900, font: FONT, color: "#ffe082", fit: mw
      });
      ctx.restore();
      return;
    }

    if (fp.stage === "throwFlight") {
      const qual = String(fp.throwQuality || "good").toLowerCase();
      const lbl = qual === "laser" ? "⚡ LASER THROW!" : (qual === "errant" ? "WILD OVERTHROW!" : "THROW IN FLIGHT!");
      const col = qual === "laser" ? "#ffd54f" : (qual === "errant" ? "#ff7066" : "#80f5ff");
      ctx.save();
      FX.box(ctx, 356, 548, 248, 34, 17);
      FX.ink(ctx, "rgba(8, 14, 28, 0.90)", 1.8, col);
      FX.text(ctx, lbl, 480, 565.5, { size: 14, weight: 900, font: FONT, color: col });
      ctx.restore();
    }
  }

  /** Phase 2: Prominent clickable ⚡ STEAL [S] pill button near bottom-left when a top-half runner can steal. */
  function drawStealButton(ctx, s, ui, t) {
    if (s.half !== "top" || s.mode === "bp") return;
    const bases0 = s.bases && s.bases[0];
    if (!bases0) return;
    const canSteal2 = Boolean(bases0[0] && !bases0[1]);
    const canSteal3 = Boolean(bases0[1] && !bases0[2]);
    if (!canSteal2 && !canSteal3) return;
    if (s.stealActive || s.phase === "result" || s.phase === "halfEnd") return;

    const v = FX.view;
    const bx = v.x + 16, by = 538, bw = 152, bh = 42;
    const armed = Boolean(s.stealArmed);
    const pulse = FX.view.calm ? 1 : (0.72 + 0.28 * Math.sin(t * 9));

    if (armed) {
      FX.glow(ctx, bx + bw * 0.5, by + bh * 0.5, 68, "#ffd54f", 0.42 * pulse);
    }
    drawButton(ctx, {
      id: "steal",
      x: bx, y: by, w: bw, h: bh,
      label: armed ? "⚡ STEAL ARMED!" : "⚡ STEAL [S]",
      sub: armed ? "BREAKING ON PITCH!" : (canSteal3 ? "2B → 3B" : "1B → 2B"),
      style: armed ? "power" : "secondary",
      active: armed,
      hover: ui.hoverBtn === "steal",
      radius: 14, fontSize: 13
    });
  }

  /** Sleek compact timing bar at bottom of stage (`my = 562`). */
  function drawTimingBar(ctx, frac, zone, barrelZone, marks, topLabel, hintLabel) {
    const mw = 420, mx = 480 - mw * 0.5, my = 562;
    ctx.save();
    FX.box(ctx, mx - 14, my - 18, mw + 28, 48, 14);
    FX.ink(ctx, "rgba(8, 14, 28, 0.88)", 1.4, "rgba(255,255,255,0.22)");

    // Top pitch info line
    if (topLabel) {
      FX.text(ctx, topLabel, 480, my - 8.5, { size: 10.5, weight: 900, font: FONT, color: "#e2e8f0" });
    }

    // Track base
    FX.box(ctx, mx, my + 1, mw, 10, 5);
    FX.ink(ctx, "#171d33", 1, "rgba(255,255,255,0.16)");

    // Green Good zone
    if (zone) {
      const zx = mx + mw * FX.clamp(zone[0], 0, 1);
      const zw = mw * FX.clamp(zone[1] - zone[0], 0, 1);
      FX.box(ctx, zx, my - 1, zw, 14, 4);
      ctx.fillStyle = "rgba(76, 217, 100, 0.72)"; ctx.fill();
    }

    // Gold-Cyan BARREL sweet-spot center pip
    if (barrelZone) {
      const bx = mx + mw * FX.clamp(barrelZone[0], 0, 1);
      const bw = mw * FX.clamp(barrelZone[1] - barrelZone[0], 0, 1);
      FX.box(ctx, bx, my - 2.5, bw, 17, 4);
      ctx.fillStyle = FX.fade(ctx, bx, my, bx + bw, my, ["#00e5ff", "#ffd54f", "#00e5ff"]);
      ctx.fill();
    }

    // Markers (ball progress & swing timestamp)
    for (let i = 0; i < marks.length; i++) {
      const [f, col, r] = marks[i];
      const px = mx + mw * FX.clamp(f, 0, 1);
      FX.disc(ctx, px, my + 6, r);
      FX.ink(ctx, col, 1.8, INK);
    }

    // Controls hint below track
    if (hintLabel) {
      FX.text(ctx, hintLabel, 480, my + 22, { size: 10.5, weight: 700, font: FONT, color: "#94a3b8" });
    }
    ctx.restore();
  }

  /** Statcast Result Callout Banner & MLB-Style Telemetry Pill. */
  function drawResultBanner(ctx, s) {
    if (s.phase === "halfEnd") {
      drawSimpleBanner(ctx, s.half === "top" ? "TOP HALF COMPLETE" : "BOTTOM HALF COMPLETE", 290, "#ffe082", false);
      return;
    }
    if (!s.msg || !(s.msgT > 0)) return;

    const lr = s.lastResult || {};
    const barreled = Boolean(lr.barreled || lr.quality === "barreled");
    const msg = s.msg;
    const isHR = /HOME RUN|DOUBLE PLAY|WEB GEM|PAINTED CORNER|LASER/i.test(msg);
    const isGood = /HOME RUN|TRIPLE|DOUBLE|SINGLE|WALK|PERFECT|CAUGHT|BARREL|STOLEN BASE|SACRIFICE FLY|SAC FLY|BUNT|WEB GEM|DOT/i.test(msg);
    const isBad = /STRIKEOUT|STRIKE THREE|CAUGHT STEALING|OUT!|SWING|MISS|ERRANT|HANGER/i.test(msg);

    const col = barreled ? "#ffd54f" : isHR ? "#ffd54f" : (isBad && !/DOUBLE PLAY|WEB GEM|CAUGHT BY/i.test(msg)) ? "#ff7066" : isGood ? "#69f0ae" : "#e2e8f0";
    const alpha = FX.clamp((s.msgT || 0) * 3.2, 0, 1);

    const bannerY = s.phase === "fieldPlay" ? 184 : 152;

    ctx.save();
    ctx.globalAlpha = alpha;
    if (barreled) {
      // Electric BARRELED! super-tag above banner
      FX.glow(ctx, 480, bannerY - 12, 150, "#00e5ff", 0.34);
      FX.box(ctx, 396, bannerY - 44, 168, 22, 11);
      FX.ink(ctx, FX.fade(ctx, 396, bannerY - 44, 564, bannerY - 44, ["#00b8d4", "#ffab00", "#00b8d4"]), 1.6, "#ffffff");
      FX.text(ctx, "⚡ BARRELED! ⚡", 480, bannerY - 32.5, { size: 12.5, weight: 900, font: FONT, color: "#07101f" });
    }
    drawSimpleBanner(ctx, msg, bannerY, col, barreled);

    // MLB Statcast Telemetry Pill whenever exitVelo > 0
    if (lr.exitVelo && lr.exitVelo > 0) {
      const ev = Math.round(lr.exitVelo);
      const la = Math.round(lr.launchAngle || 0);
      const dist = Math.round(lr.distance || lr.dist || 0);
      const tag = barreled ? "BARRELED" : (lr.timingLabel || lr.timing || (isGood ? "SOLID" : "")).toUpperCase();
      const tagCol = barreled ? "#00e5ff" : (tag === "PERFECT" ? "#ffd54f" : tag === "EARLY" || tag === "LATE" ? "#ffab40" : "#69f0ae");

      const pw = tag ? 344 : 264;
      const px = 480 - pw * 0.5, py = bannerY + 32;
      FX.box(ctx, px, py, pw, 28, 14);
      FX.ink(ctx, "rgba(7, 13, 26, 0.92)", 1.5, barreled ? "#00e5ff" : "rgba(255,255,255,0.28)");

      const metrics = `EV ${ev} MPH   |   LA ${la}°   |   ${dist} FT`;
      FX.text(ctx, metrics, tag ? (px + 128) : 480, py + 14.5, {
        size: 12, weight: 900, font: FONT, color: "#f8fafc", fit: 232
      });
      if (tag) {
        FX.box(ctx, px + pw - 86, py + 4, 80, 20, 10);
        ctx.fillStyle = "rgba(255,255,255,0.10)"; ctx.fill();
        FX.text(ctx, tag, px + pw - 46, py + 14.5, { size: 10, weight: 900, font: FONT, color: tagCol, fit: 72 });
      }
    }
    ctx.restore();
  }

  function drawSimpleBanner(ctx, str, y, color, electric) {
    ctx.font = "900 28px " + FONT;
    const w = Math.min(820, Math.max(220, ctx.measureText(str).width + 64));
    FX.box(ctx, 480 - w * 0.5, y - 24, w, 46, 23);
    FX.ink(ctx, "rgba(8, 14, 28, 0.90)", electric ? 2.6 : 2, electric ? "#00e5ff" : color);
    FX.text(ctx, str, 480, y + 0.5, { size: 28, weight: 900, font: FONT, color, line: INK, width: 4, fit: w - 34 });
  }

  /** Dugout & Crowd Heckle Comic Speech Bubbles (`ui.heckles`: [{ text, side, t, dur }]). */
  function drawHeckles(ctx, ui) {
    const heckles = ui && Array.isArray(ui.heckles) ? ui.heckles : null;
    if (!heckles || !heckles.length) return;

    for (let i = 0; i < heckles.length; i++) {
      const h = heckles[i];
      if (!h || !h.text) continue;
      const dur = h.dur || 2.2;
      const age = h.t || 0;
      if (age < 0 || age > dur) continue;

      const pop = age < 0.16 ? (0.4 + 0.6 * Math.sin((age / 0.16) * Math.PI * 0.62) / Math.sin(Math.PI * 0.62)) : 1;
      const fadeOut = age > dur - 0.35 ? FX.clamp((dur - age) / 0.35, 0, 1) : 1;

      const side = String(h.side || "left").toLowerCase();
      let bx = 136, by = 392 - i * 44, tailDir = -1;
      if (side === "right" || side === "1b" || side === "cpu") {
        bx = 824; by = 392 - i * 44; tailDir = 1;
      } else if (side === "crowd" || side === "center") {
        bx = 480 + (i % 2 ? 155 : -155); by = 228; tailDir = 0;
      }

      ctx.save();
      ctx.globalAlpha = fadeOut;
      ctx.translate(bx, by);
      ctx.scale(FX.view.calm ? 1 : pop, FX.view.calm ? 1 : pop);

      ctx.font = "900 13px " + FONT;
      const tw = Math.min(220, Math.max(96, ctx.measureText(h.text).width + 28));
      const th = 34;

      // Shadow
      FX.box(ctx, -tw * 0.5 + 2, -th * 0.5 + 3, tw, th, 14);
      ctx.fillStyle = "rgba(0,0,0,0.35)"; ctx.fill();

      // Comic speech tail
      const tx = tailDir * 16;
      FX.poly(ctx, [tx - 8, th * 0.5 - 3, tx + 8, th * 0.5 - 3, tx + tailDir * 8, th * 0.5 + 11]);
      FX.ink(ctx, "#fffdf5", 2.2, INK);

      // Bubble body
      FX.box(ctx, -tw * 0.5, -th * 0.5, tw, th, 14);
      FX.ink(ctx, "#fffdf5", 2.2, INK);

      // Cover seam between bubble and tail
      ctx.fillStyle = "#fffdf5";
      ctx.fillRect(tx - 6.5, th * 0.5 - 5, 13, 5);

      FX.text(ctx, h.text, 0, 1, { size: 12.5, weight: 900, font: FONT, color: "#0f172a", fit: tw - 20 });
      ctx.restore();
    }
  }

  // =========================================================================
  // 7. PHASE 3: MOUND BRAWL ARENA, DUGOUT MINIGAMES & ROSTER CUSTOMIZER
  // =========================================================================

  /** Articulated close-up arcade boxer rendered on the pitcher's mound during 1v1 Brawl. */
  function drawBrawlFighter(ctx, x, y, opts) {
    const {
      colors, facing, isCPU, duck, windupT, punchT, punchType, stunT,
      appearance, num, t
    } = opts;
    const calm = FX.view.calm;
    const skinCol = appearance ? getSkinColor(appearance.skin) : "#f1c9a5";
    const bob = calm ? 0 : Math.sin(t * 7.5 + (isCPU ? 2.1 : 0)) * 3.0;
    const duckOff = duck ? 26 : 0;
    const stunLean = stunT > 0 ? -0.26 * Math.min(1, stunT * 3) : 0;
    const windupFrac = windupT > 0 ? FX.clamp(1 - windupT / 0.55, 0, 1) : 0;
    const punchFrac = punchT > 0 ? Math.sin(FX.clamp(punchT / 0.24, 0, 1) * Math.PI) : 0;
    const isHook = punchType === "hook" || punchType === "counter";
    const isCounter = punchType === "counter";

    ctx.save();
    ctx.translate(x, y);
    // Dramatic mound ground shadow
    FX.shadow(ctx, 0, 8, 46, 12, 0.44);
    ctx.scale(facing * 1.48, 1.48);

    // Subtle ducking cyan aura
    if (duck && !calm) {
      FX.glow(ctx, 0, -28, 34, "#00e5ff", 0.28);
    }

    // Athletic boxing legs (crouch low on duck!)
    const kneeY = -28 + duckOff * 0.58;
    ctx.strokeStyle = colors[1]; ctx.lineWidth = 10.5;
    ctx.beginPath();
    ctx.moveTo(-11, kneeY); ctx.lineTo(-17, 2);
    ctx.moveTo(11, kneeY);  ctx.lineTo(18, 2);
    ctx.stroke();
    ctx.fillStyle = colors[0];
    ctx.fillRect(-20, -7, 8, 4);
    ctx.fillRect(13, -7, 8, 4);
    ctx.fillStyle = "#111827";
    FX.disc(ctx, -17, 3, 9, 4.2); ctx.fill();
    FX.disc(ctx, 19, 3, 9, 4.2); ctx.fill();

    // Articulated upper body
    ctx.save();
    ctx.translate(punchFrac * 10 - (stunT > 0 ? 7 : 0), kneeY + bob * 0.55);
    ctx.rotate((duck ? 0.18 : 0.04) + stunLean + (windupT > 0 ? -0.18 : 0) + (punchFrac * (isHook ? 0.24 : 0.12)));

    // Back arm (hook / power hand)
    const backPullX = windupT > 0 ? (-18 - windupFrac * 10) : (isHook && punchFrac > 0 ? (18 + punchFrac * 40) : 10);
    const backPullY = windupT > 0 ? (-24 + windupFrac * 4) : (isHook && punchFrac > 0 ? (-30 - punchFrac * 4) : -22);
    if (windupT > 0 && !calm) {
      // Flashing red/gold CPU windup telegraph glow!
      const wp = 0.65 + 0.35 * Math.sin(t * 22);
      FX.glow(ctx, backPullX, backPullY, 26, "#ff5252", 0.55 * wp);
      FX.glow(ctx, backPullX, backPullY, 16, "#ffd54f", 0.45 * wp);
    }
    ctx.strokeStyle = colors[0]; ctx.lineWidth = 7.5;
    ctx.beginPath(); ctx.moveTo(-6, -32); ctx.lineTo(backPullX, backPullY); ctx.stroke();
    if (isHook && punchFrac > 0.15 && !calm) {
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      ctx.strokeStyle = isCounter ? "#ffd54f" : "#ff9100";
      ctx.lineWidth = isCounter ? 10 : 7;
      ctx.beginPath(); ctx.moveTo(8, -28); ctx.lineTo(backPullX, backPullY); ctx.stroke();
      ctx.restore();
    }
    FX.disc(ctx, backPullX, backPullY, isHook && punchFrac > 0 ? 8.2 : 6.4);
    FX.ink(ctx, isCounter ? "#ffd54f" : (windupT > 0 ? "#ff5252" : "#f8fafc"), 1.6, INK);

    // Jersey torso + unflipped jersey number
    FX.box(ctx, -16, -40, 32, 42, 10);
    FX.ink(ctx, colors[0], 2, INK);
    ctx.strokeStyle = colors[3] || "rgba(255,255,255,0.4)";
    ctx.lineWidth = 2.4;
    ctx.beginPath(); ctx.moveTo(-12, -36); ctx.lineTo(12, -36); ctx.stroke();
    ctx.save();
    if (facing < 0) ctx.scale(-1, 1);
    FX.text(ctx, String(num || (isCPU ? "24" : "34")), 0, -17, {
      size: 16, weight: 900, font: FONT, color: "rgba(255,255,255,0.94)", line: "rgba(0,0,0,0.45)", width: 2
    });
    ctx.restore();

    // Head + facial hair / eyewear + cap or helmet
    FX.disc(ctx, 1, -51, 11.2);
    FX.ink(ctx, skinCol, 1.8, INK);
    if (appearance) {
      drawFacialDetails(ctx, 1, -51, 11.2, appearance, 1);
    }
    if (isCPU) {
      // CPU batting helmet
      FX.disc(ctx, 0, -55, 12.6, 9.2); FX.ink(ctx, colors[2], 1.8, INK);
      FX.box(ctx, 2, -57, 15, 4.2, 2); FX.ink(ctx, colors[2], 1.2, INK);
    } else {
      // Pitcher's baseball cap
      FX.disc(ctx, 0, -56, 12.0, 7.6); FX.ink(ctx, colors[2], 1.8, INK);
      FX.box(ctx, 2, -57, 16, 3.8, 1.8); FX.ink(ctx, colors[2], 1.2, INK);
    }

    // Front lead arm (left jab / guard)
    const isJab = !isHook && punchFrac > 0;
    const leadX = isJab ? (16 + punchFrac * 42) : (duck ? 15 : 18);
    const leadY = isJab ? (-33 - punchFrac * 3) : (duck ? -40 : -32);
    if (isJab && punchFrac > 0.15 && !calm) {
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      ctx.strokeStyle = "#00e5ff";
      ctx.lineWidth = 6.5;
      ctx.beginPath(); ctx.moveTo(8, -32); ctx.lineTo(leadX, leadY); ctx.stroke();
      ctx.restore();
    }
    ctx.strokeStyle = colors[0]; ctx.lineWidth = 7.2;
    ctx.beginPath(); ctx.moveTo(8, -32); ctx.lineTo(leadX, leadY); ctx.stroke();
    FX.disc(ctx, leadX, leadY, isJab ? 7.8 : 6.4);
    FX.ink(ctx, "#f8fafc", 1.6, INK);

    // Hit-recoil flash + dizzy stars when stunned!
    if (stunT > 0) {
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      FX.glow(ctx, 2, -32, 30, "#ff5252", 0.45);
      ctx.restore();
      if (!calm) {
        for (let k = 0; k < 3; k++) {
          const ang = t * 8 + k * (FX.TAU / 3);
          const sx = Math.cos(ang) * 16;
          const sy = -68 + Math.sin(ang) * 5;
          FX.disc(ctx, sx, sy, 3.0);
          FX.ink(ctx, "#ffd54f", 0.8, INK);
        }
      }
    }

    // Telegraph "!" diamond above CPU head when winding up!
    if (windupT > 0) {
      ctx.save();
      if (facing < 0) ctx.scale(-1, 1);
      const bobEx = calm ? 0 : Math.sin(t * 24) * 2.5;
      FX.glow(ctx, 0, -82 + bobEx, 18, "#ffd54f", 0.55);
      FX.poly(ctx, [0, -94 + bobEx, 12, -82 + bobEx, 0, -70 + bobEx, -12, -82 + bobEx]);
      FX.ink(ctx, "#ff3b30", 1.8, "#ffd54f");
      FX.text(ctx, "!", 0, -81.5 + bobEx, { size: 15, weight: 900, font: FONT, color: "#fffde7" });
      ctx.restore();
    }

    ctx.restore();
    ctx.restore();
  }

  /** World-space 1v1 Mound Brawl Arena visuals (spotlight vignette, dirt ring, articulated fighters, floating hit text). */
  function drawBrawlWorld(ctx, s, ui, t) {
    const b = s.brawl;
    if (!b) return;
    const v = FX.view;
    const youColors = getTeamColors(s, ui);
    const pitcher = s.currentPitcher || (getRoster(s, ui) && getRoster(s, ui).pitcher) || { num: 34 };

    // Atmospheric radial vignette spotlighting the pitcher's mound!
    ctx.save();
    const spot = ctx.createRadialGradient(480, 390, 80, 480, 390, 470);
    spot.addColorStop(0, "rgba(255, 220, 140, 0.08)");
    spot.addColorStop(0.55, "rgba(8, 12, 26, 0.42)");
    spot.addColorStop(1, "rgba(4, 6, 16, 0.80)");
    ctx.fillStyle = spot;
    ctx.fillRect(v.x - 40, v.y - 40, v.w + 80, v.h + 80);

    // Sculpted close-up mound dirt fighting ring
    FX.disc(ctx, 480, 444, 290, 56);
    ctx.fillStyle = "rgba(182, 118, 64, 0.42)";
    ctx.fill();
    ctx.strokeStyle = "rgba(255, 213, 79, 0.35)";
    ctx.lineWidth = 2.5;
    ctx.stroke();

    // Fighter screen positions
    const youX = 480 + FX.clamp(b.youX !== undefined ? b.youX : -0.42, -0.95, 0.95) * 260;
    const cpuX = 480 + FX.clamp(b.cpuX !== undefined ? b.cpuX : 0.42, -0.95, 0.95) * 260;
    const fy = 435;

    drawBrawlFighter(ctx, youX, fy, {
      colors: youColors,
      facing: 1,
      isCPU: false,
      duck: Boolean(b.youDuck && (typeof b.youDuck === "boolean" ? b.youDuck : b.youDuck > 0)),
      windupT: 0,
      punchT: b.youPunchT || 0,
      punchType: b.youPunchType || "jab",
      stunT: b.youStunT || 0,
      appearance: getAppearance(pitcher),
      num: pitcher.num !== undefined ? pitcher.num : 34,
      t
    });

    drawBrawlFighter(ctx, cpuX, fy, {
      colors: getOpponentColors(s, ui),
      facing: -1,
      isCPU: true,
      duck: Boolean(b.cpuDuck),
      windupT: b.cpuWindupT || 0,
      punchT: b.cpuPunchT || 0,
      punchType: b.cpuPunchType || "hook",
      stunT: b.cpuStunT || 0,
      appearance: { skin: 2, facialHair: "beard", eyewear: "eyeblack" },
      num: "24",
      t
    });

    // Floating comic hit text ("COUNTER KO BLAST!", "HEAVY HOOK!", etc.)
    if (b.lastHitText && (b.lastHitT === undefined || b.lastHitT > 0)) {
      const a = b.lastHitT !== undefined ? FX.clamp(b.lastHitT * 2.5, 0, 1) : 1;
      const isCrit = /COUNTER|KO|BLAST|CRUSH/i.test(b.lastHitText);
      const tx = (youX + cpuX) * 0.5;
      const ty = 266 - (1 - a) * 18;
      ctx.save();
      ctx.globalAlpha = a;
      if (isCrit) FX.glow(ctx, tx, ty, 70, "#ffd54f", 0.40);
      FX.text(ctx, String(b.lastHitText).toUpperCase(), tx, ty, {
        size: isCrit ? 30 : 24, weight: 900, font: FONT,
        color: isCrit ? "#ffd54f" : "#fff176", line: "#260508", width: 5, fit: 420
      });
      ctx.restore();
    }
    ctx.restore();
  }

  /** Unshaken Top Fight HUD (dual HP bars, VS crest, timer, COUNTER WINDOW!) & Bottom Clickable Brawl Controls Bar. */
  function drawBrawlHud(ctx, s, ui, t) {
    const b = s.brawl;
    if (!b) return;
    const hover = ui.hoverBtn || null;
    const youColors = getTeamColors(s, ui);
    const pulse = FX.view.calm ? 1 : (0.72 + 0.28 * Math.sin(t * 12));

    const youMax = Math.max(1, b.youMaxHp || 100);
    const cpuMax = Math.max(1, b.cpuMaxHp || 100);
    const youPct = FX.clamp((b.youHp !== undefined ? b.youHp : youMax) / youMax, 0, 1);
    const cpuPct = FX.clamp((b.cpuHp !== undefined ? b.cpuHp : cpuMax) / cpuMax, 0, 1);
    const pName = String(b.pitcherName || (s.currentPitcher && s.currentPitcher.name) || "ACE MAVERICK").toUpperCase();
    const cName = String(b.batterName || "CPU BATTER #24").toUpperCase();
    const timeLeft = Math.max(0, Math.ceil(
      b.maxDur !== undefined && b.t !== undefined ? (b.maxDur - b.t)
      : (b.timer !== undefined ? b.timer : (b.timeLeft !== undefined ? b.timeLeft : 16))
    ));

    ctx.save();
    // 1. Dual Arcade Fighter Health Bar Plate positioned cleanly BELOW the Center-Field Jumbotron (y=118)
    const py = 118;
    FX.box(ctx, 36, py, 888, 68, 16);
    FX.ink(ctx, "rgba(8, 13, 28, 0.90)", 2, "rgba(255, 213, 79, 0.45)");

    // Left bar: YOU (drains toward center)
    const barW = 360, barH = 22, barY = py + 28;
    const lx = 54;
    FX.text(ctx, `YOU · ${pName}`, lx + 4, py + 15, { size: 12.5, weight: 900, font: FONT, align: "left", color: youColors[3] || "#93c5fd", fit: 280 });
    FX.text(ctx, `${Math.round(youPct * 100)}%`, lx + barW - 4, py + 15, { size: 12, weight: 900, font: FONT, align: "right", color: "#ffffff" });
    FX.box(ctx, lx, barY, barW, barH, 11);
    FX.ink(ctx, "#111827", 1.6, "rgba(255,255,255,0.28)");
    if (youPct > 0) {
      const fw = (barW - 4) * youPct;
      ctx.save();
      FX.box(ctx, lx + 2, barY + 2, barW - 4, barH - 4, 9);
      ctx.clip();
      ctx.fillStyle = FX.fade(ctx, lx, barY, lx + barW, barY, [youColors[3] || "#60a5fa", youColors[0]]);
      ctx.fillRect(lx + 2 + (barW - 4 - fw), barY + 2, fw, barH - 4);
      ctx.fillStyle = "rgba(255,255,255,0.24)";
      ctx.fillRect(lx + 2 + (barW - 4 - fw), barY + 2, fw, (barH - 4) * 0.4);
      ctx.restore();
    }

    // Right bar: CPU (drains toward center)
    const rx = 546;
    FX.text(ctx, cName, rx + barW - 4, py + 15, { size: 12.5, weight: 900, font: FONT, align: "right", color: "#fca5a5", fit: 280 });
    FX.text(ctx, `${Math.round(cpuPct * 100)}%`, rx + 4, py + 15, { size: 12, weight: 900, font: FONT, align: "left", color: "#ffffff" });
    FX.box(ctx, rx, barY, barW, barH, 11);
    FX.ink(ctx, "#111827", 1.6, "rgba(255,255,255,0.28)");
    if (cpuPct > 0) {
      const fw = (barW - 4) * cpuPct;
      ctx.save();
      FX.box(ctx, rx + 2, barY + 2, barW - 4, barH - 4, 9);
      ctx.clip();
      ctx.fillStyle = FX.fade(ctx, rx, barY, rx + barW, barY, ["#ff5252", "#b71c1c"]);
      ctx.fillRect(rx + 2, barY + 2, fw, barH - 4);
      ctx.fillStyle = "rgba(255,255,255,0.24)";
      ctx.fillRect(rx + 2, barY + 2, fw, (barH - 4) * 0.4);
      ctx.restore();
    }

    // Center Glowing "VS" Medallion & Countdown Timer
    FX.glow(ctx, 480, py + 34, 40, "#ffd54f", 0.36 * pulse);
    FX.disc(ctx, 480, py + 30, 26);
    FX.ink(ctx, FX.fade(ctx, 480, py + 4, 480, py + 56, ["#4a1212", "#141d36"]), 2.6, "#ffd54f");
    FX.text(ctx, "VS", 480, py + 25, { size: 16, weight: 900, font: FONT, color: "#ffd54f", line: INK, width: 2.5 });
    FX.text(ctx, `${timeLeft}s`, 480, py + 43, { size: 12, weight: 900, font: FONT, color: timeLeft <= 5 ? "#ff5252" : "#ffffff" });

    // Flashing "⚡ COUNTER WINDOW!" badge whenever b.counterWindowT > 0!
    if ((b.counterWindowT || 0) > 0) {
      const cwY = py + 76;
      FX.glow(ctx, 480, cwY + 14, 120, "#ffd54f", 0.45 * pulse);
      FX.box(ctx, 358, cwY, 244, 28, 14);
      FX.ink(ctx, FX.fade(ctx, 358, cwY, 602, cwY, ["#00b8d4", "#ffab00", "#00b8d4"]), 2.2, "#ffffff");
      FX.text(ctx, "⚡ COUNTER WINDOW! ⚡", 480, cwY + 14.5, { size: 14, weight: 900, font: FONT, color: "#07101f" });
    }

    // 2. Bottom Brawl Controls Bar + Clickable JAB / HOOK / DUCK micro-buttons!
    FX.box(ctx, 134, 514, 692, 74, 16);
    FX.ink(ctx, "rgba(8, 14, 28, 0.92)", 1.6, "rgba(255,255,255,0.24)");
    FX.text(ctx, "A/D: Weave  ·  S: Duck (Counter!)  ·  LMB / J: Left Jab  ·  RMB / K: Right Hook", 480, 530, {
      size: 12, weight: 900, font: FONT, color: "#e2e8f0", fit: 660
    });

    const isDucking = Boolean(b.youDuck && (typeof b.youDuck === "boolean" ? b.youDuck : b.youDuck > 0));
    const bw = 136, bh = 34, bgap = 16;
    const bStartX = 480 - (3 * bw + 2 * bgap) * 0.5;
    drawButton(ctx, {
      id: "brawl_jab",
      x: bStartX, y: 546, w: bw, h: bh,
      label: "JAB [J]",
      style: "secondary",
      hover: hover === "brawl_jab",
      radius: 12, fontSize: 13
    });
    drawButton(ctx, {
      id: "brawl_hook",
      x: bStartX + bw + bgap, y: 546, w: bw, h: bh,
      label: "HOOK [K]",
      style: "power",
      hover: hover === "brawl_hook",
      radius: 12, fontSize: 13
    });
    drawButton(ctx, {
      id: "brawl_duck",
      x: bStartX + (bw + bgap) * 2, y: 546, w: bw, h: bh,
      label: "DUCK [S]",
      style: "primary",
      active: isDucking,
      hover: hover === "brawl_duck",
      radius: 12, fontSize: 13
    });
    ctx.restore();
  }

  /** Animated Between-Inning Dugout Buff Minigame Overlay ("bottle_flip", "bubblegum", "wheel"). */
  function drawDugoutMinigame(ctx, s, ui, t) {
    const dg = s.dugoutGame;
    if (!dg) return;
    const v = FX.view;
    const hover = ui.hoverBtn || null;
    const calm = FX.view.calm;
    const pulse = calm ? 1 : (0.72 + 0.28 * Math.sin(t * 8));
    const youColors = getTeamColors(s, ui);
    const kind = String(dg.kind || dg.type || dg.game || "bottle_flip").toLowerCase();

    ctx.save();
    // Subtle translucent backdrop dim
    ctx.fillStyle = "rgba(5, 10, 22, 0.58)";
    ctx.fillRect(v.x, v.y, v.w, v.h);

    // Main Showcase Modal Card (190, 96, 580, 410)
    const cx = 190, cy = 96, cw = 580, ch = 410;
    FX.box(ctx, cx, cy, cw, ch, 20);
    FX.ink(ctx, "rgba(10, 18, 36, 0.94)", 2.4, "rgba(255, 213, 79, 0.65)");

    // Header gradient bar
    FX.box(ctx, cx + 6, cy + 6, cw - 12, 42, 14);
    ctx.fillStyle = FX.fade(ctx, cx, cy + 6, cx + cw, cy + 6, [youColors[2] || "#0e3b8c", youColors[0], "#1e293b"]);
    ctx.fill();
    FX.text(ctx, "⚾ DUGOUT BREAK — EARN AN INNING BUFF!", cx + 20, cy + 27.5, {
      size: 14.5, weight: 900, font: FONT, align: "left", color: "#fff8e1", line: INK, width: 2.5, fit: cw - 140
    });

    // Clickable SKIP [ESC] button
    drawButton(ctx, {
      id: "dugout_skip",
      x: cx + cw - 104, y: cy + 13, w: 88, h: 28,
      label: "SKIP [ESC]",
      style: "glass",
      hover: hover === "dugout_skip",
      radius: 12, fontSize: 10
    });

    // Countdown Timer Bar directly under header
    const maxT = Math.max(0.1, dg.maxTime || dg.dur || dg.maxTimer || 8);
    const remFrac = dg.timer !== undefined
      ? FX.clamp(dg.timer / maxT, 0, 1)
      : (dg.t !== undefined ? FX.clamp(1 - dg.t / maxT, 0, 1) : 1);
    FX.bar(ctx, cx + 18, cy + 56, cw - 36, 9, remFrac, remFrac < 0.28 ? ["#ff8a80", "#e53935"] : ["#80f5ff", "#ffd54f"]);

    // Inner Play Arena Viewport
    const ix = cx + 18, iy = cy + 74, iw = cw - 36, ih = 278;
    FX.box(ctx, ix, iy, iw, ih, 14);
    FX.ink(ctx, "rgba(7, 13, 26, 0.85)", 1.3, "rgba(255,255,255,0.14)");

    let promptText = "SPACE / CLICK to Play!";

    if (kind === "bottle_flip" || kind === "bottle") {
      // 1. WATER BOTTLE FLIP
      promptText = "SPACE / CLICK in Gold to Land the Flip → +6% BARREL ZONE!";

      // Dugout wall planks backdrop
      ctx.save();
      FX.box(ctx, ix + 1, iy + 1, iw - 2, ih - 2, 13);
      ctx.clip();
      ctx.fillStyle = FX.fade(ctx, 0, iy, 0, iy + ih, ["#13203b", "#1e293b", "#0f172a"]);
      ctx.fillRect(ix, iy, iw, ih);
      // Team stripe on dugout wall
      ctx.fillStyle = youColors[0];
      ctx.globalAlpha = 0.28;
      ctx.fillRect(ix, iy + 36, iw, 16);
      ctx.globalAlpha = 1;

      // Wooden dugout bench at y = iy + 196
      const benchY = iy + 196;
      FX.box(ctx, ix + 34, benchY, iw - 68, 22, 6);
      FX.ink(ctx, FX.fade(ctx, 0, benchY, 0, benchY + 22, ["#b87a44", "#8a5628"]), 1.8, "#3e220b");
      // Bench legs
      ctx.fillStyle = "#5c3617";
      ctx.fillRect(ix + 70, benchY + 22, 16, 62);
      ctx.fillRect(ix + iw - 86, benchY + 22, 16, 62);
      // Target landing pad on bench
      FX.glow(ctx, 480, benchY + 4, 38, "#ffd54f", 0.28 * pulse);
      FX.disc(ctx, 480, benchY + 4, 32, 7);
      ctx.strokeStyle = "#ffd54f"; ctx.lineWidth = 2; ctx.stroke();

      // Bottle animation position & rotation
      const rawBY = dg.bottleY || 0;
      const liftPx = rawBY > 2.5 ? rawBY : rawBY * 128;
      const rot = dg.bottleRot || 0;
      const bx = 480;
      const by = benchY - 30 - liftPx;
      // Ground shadow shrinks as bottle climbs
      const shScale = FX.clamp(1 - liftPx / 190, 0.35, 1);
      FX.shadow(ctx, bx, benchY + 4, 22 * shScale, 5.5 * shScale, 0.38 * shScale);

      // Stylized translucent blue water bottle with water inside
      ctx.save();
      ctx.translate(bx, by);
      ctx.rotate(rot);
      // Bottle silhouette (bottom at +30, cap at -32)
      FX.box(ctx, -15, -18, 30, 48, 8);
      FX.ink(ctx, "rgba(186, 230, 253, 0.34)", 1.8, "#bae6fd");
      // Sloshing water inside lower 45%
      ctx.save();
      FX.box(ctx, -13, -16, 26, 44, 6);
      ctx.clip();
      ctx.fillStyle = FX.fade(ctx, 0, 4, 0, 28, ["rgba(56, 189, 248, 0.82)", "rgba(2, 132, 199, 0.92)"]);
      ctx.fillRect(-16, 7, 32, 24);
      ctx.restore();
      // Label wrapper
      ctx.fillStyle = youColors[0];
      ctx.fillRect(-15, -5, 30, 12);
      FX.text(ctx, "H2O", 0, 1.5, { size: 7.5, weight: 900, font: FONT, color: "#ffffff" });
      // Tapered bottle neck & bright blue cap
      FX.poly(ctx, [-12, -18, -7, -26, 7, -26, 12, -18]);
      FX.ink(ctx, "rgba(224, 242, 254, 0.45)", 1.5, "#bae6fd");
      FX.box(ctx, -8, -33, 16, 8, 2.5);
      FX.ink(ctx, "#0284c7", 1.5, "#082f49");
      // Specular plastic highlight
      ctx.strokeStyle = "rgba(255,255,255,0.65)"; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(-9, -12); ctx.lineTo(-9, 22); ctx.stroke();
      ctx.restore();

      // Sweeping timing meter with glowing emerald/gold LAND ZONE (0.40..0.62)
      const mw = 400, mx = 480 - mw * 0.5, my = iy + 240, mh = 18;
      FX.box(ctx, mx, my, mw, mh, 9);
      FX.ink(ctx, "#0b1222", 1.4, "rgba(255,255,255,0.28)");
      const lzX = mx + mw * 0.40, lzW = mw * 0.22;
      FX.glow(ctx, lzX + lzW * 0.5, my + mh * 0.5, lzW * 0.7, "#ffd54f", 0.34 * pulse);
      FX.box(ctx, lzX, my - 2, lzW, mh + 4, 6);
      ctx.fillStyle = FX.fade(ctx, lzX, my, lzX + lzW, my, ["#69f0ae", "#ffd54f", "#69f0ae"]);
      ctx.fill();
      FX.text(ctx, "LAND ZONE", lzX + lzW * 0.5, my + mh * 0.5 + 0.5, { size: 9, weight: 900, font: FONT, color: "#07101f" });

      const mPos = FX.clamp(dg.meterPos !== undefined ? dg.meterPos : (dg.cursor !== undefined ? dg.cursor : (dg.meter || 0.5)), 0, 1);
      const nx = mx + mw * mPos;
      FX.box(ctx, nx - 4, my - 5, 8, mh + 10, 4);
      FX.ink(ctx, "#ffffff", 1.8, INK);
      ctx.restore();

    } else if (kind === "bubblegum" || kind === "gum") {
      // 2. BUBBLEGUM BLOW
      promptText = "HOLD SPACE / F / CLICK — Release in Gold → +8% POWER!";
      const roster = getRoster(s, ui);
      const batter = s.currentBatter || (roster && roster.lineup && roster.lineup[0]) || null;
      const app = getAppearance(batter) || { skin: 1, facialHair: "none", eyewear: "none" };
      const skinCol = getSkinColor(app.skin);
      const bSize = FX.clamp(dg.bubbleSize || 0, 0, 1.15);
      const popped = Boolean(dg.popped);

      // Left-center Close-Up Batter Portrait
      const fx = 344, fy = iy + 150, fr = 44;
      ctx.save();
      // Shoulders / Jersey collar
      FX.box(ctx, fx - 54, fy + 34, 108, 52, 22);
      FX.ink(ctx, youColors[0], 2.2, INK);
      // Neck & Head
      FX.box(ctx, fx - 14, fy + 24, 28, 22, 6);
      FX.ink(ctx, skinCol, 1.8, INK);
      FX.disc(ctx, fx, fy, fr);
      FX.ink(ctx, skinCol, 2.2, INK);
      // Eyes (if not covered by shades)
      if (app.eyewear !== "shades") {
        FX.disc(ctx, fx - 15, fy - 7, 4.5); ctx.fillStyle = "#111827"; ctx.fill();
        FX.disc(ctx, fx + 15, fy - 7, 4.5); ctx.fill();
        FX.disc(ctx, fx - 13.5, fy - 8.5, 1.5); ctx.fillStyle = "#ffffff"; ctx.fill();
        FX.disc(ctx, fx + 16.5, fy - 8.5, 1.5); ctx.fill();
      }
      // Custom Facial Hair & Eyewear!
      drawFacialDetails(ctx, fx, fy, fr, app, 0);
      // Team Baseball Cap
      FX.disc(ctx, fx, fy - 24, fr * 1.04, 26);
      FX.ink(ctx, youColors[2], 2.2, INK);
      FX.box(ctx, fx - 44, fy - 28, 88, 11, 5);
      FX.ink(ctx, youColors[0], 1.8, INK);

      if (popped) {
        // Hilarious pink bubblegum splatter all over batter's face!
        const splats = [
          [-18, 8, 16, 12], [14, 14, 18, 13], [0, 22, 22, 14],
          [-26, -6, 10, 8], [24, -4, 12, 9], [2, -2, 14, 10]
        ];
        for (let i = 0; i < splats.length; i++) {
          const [dx, dy, rx, ry] = splats[i];
          FX.disc(ctx, fx + dx, fy + dy, rx, ry);
          FX.ink(ctx, i % 2 === 0 ? "#ff80ab" : "#ff4081", 1.2, "#ad1457");
        }
        FX.text(ctx, "SPLAT!", fx, fy + 16, { size: 16, weight: 900, font: FONT, color: "#fff0f6", line: "#880e4f", width: 3 });
      } else {
        // Puckered cheeks & inflating glossy pink bubblegum bubble!
        const puff = bSize * 6;
        if (puff > 0.5) {
          FX.disc(ctx, fx - 24, fy + 14, 8 + puff * 0.4, 7 + puff * 0.3);
          ctx.fillStyle = "rgba(255, 138, 128, 0.28)"; ctx.fill();
          FX.disc(ctx, fx + 24, fy + 14, 8 + puff * 0.4, 7 + puff * 0.3);
          ctx.fill();
        }
        const wobX = (!calm && bSize >= 0.82) ? Math.sin(t * 48) * (bSize - 0.78) * 16 : 0;
        const wobY = (!calm && bSize >= 0.82) ? Math.cos(t * 53) * (bSize - 0.78) * 14 : 0;
        const br = 8 + bSize * 68;
        const bx = fx + 12 + bSize * 38 + wobX;
        const by = fy + 22 + wobY;
        const bubGrad = ctx.createRadialGradient(bx - br * 0.32, by - br * 0.32, br * 0.08, bx, by, br);
        bubGrad.addColorStop(0, "rgba(255, 235, 244, 0.92)");
        bubGrad.addColorStop(0.45, "rgba(255, 128, 171, 0.82)");
        bubGrad.addColorStop(0.88, "rgba(236, 64, 122, 0.86)");
        bubGrad.addColorStop(1, "rgba(173, 20, 87, 0.92)");
        if (bSize >= 0.70) FX.glow(ctx, bx, by, br * 1.25, bSize > 0.95 ? "#ff5252" : "#ffd54f", 0.35 * pulse);
        FX.disc(ctx, bx, by, br);
        ctx.fillStyle = bubGrad; ctx.fill();
        ctx.strokeStyle = bSize > 0.95 ? "#ff5252" : "#fce4ec";
        ctx.lineWidth = bSize > 0.85 ? 2.4 : 1.6;
        ctx.stroke();
        // Glossy curved bubble highlight
        ctx.strokeStyle = "rgba(255,255,255,0.85)";
        ctx.lineWidth = Math.max(2, br * 0.09);
        ctx.beginPath();
        ctx.arc(bx, by, br * 0.68, -2.5, -1.5);
        ctx.stroke();
      }

      // Right-Side Radial Sweet-Zone Gauge (0.70..0.96 gold MAX POWER!, >0.97 red POP!)
      const gx = 610, gy = iy + 150, gr = 68;
      const startA = Math.PI * 0.78;
      const sweepA = Math.PI * 1.44;
      // Track background
      ctx.strokeStyle = "rgba(255,255,255,0.12)"; ctx.lineWidth = 14;
      ctx.beginPath(); ctx.arc(gx, gy, gr, startA, startA + sweepA); ctx.stroke();
      // Building cyan zone (0..0.70)
      ctx.strokeStyle = "#00b8d4"; ctx.lineWidth = 12;
      ctx.beginPath(); ctx.arc(gx, gy, gr, startA, startA + sweepA * 0.70); ctx.stroke();
      // Gold MAX POWER sweet zone (0.70..0.96)
      ctx.strokeStyle = "#ffd54f"; ctx.lineWidth = 15;
      ctx.beginPath(); ctx.arc(gx, gy, gr, startA + sweepA * 0.70, startA + sweepA * 0.96); ctx.stroke();
      // Red POP danger zone (0.96..1.00)
      ctx.strokeStyle = "#ff5252"; ctx.lineWidth = 15;
      ctx.beginPath(); ctx.arc(gx, gy, gr, startA + sweepA * 0.96, startA + sweepA); ctx.stroke();

      // Live needle
      const needleA = startA + sweepA * FX.clamp(bSize, 0, 1);
      ctx.strokeStyle = "#ffffff"; ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.moveTo(gx, gy);
      ctx.lineTo(gx + Math.cos(needleA) * (gr - 6), gy + Math.sin(needleA) * (gr - 6));
      ctx.stroke();
      FX.disc(ctx, gx, gy, 7); FX.ink(ctx, "#ffd54f", 1.8, INK);

      const inSweet = !popped && bSize >= 0.70 && bSize <= 0.96;
      FX.text(ctx, popped ? "POP!" : `${Math.round(bSize * 100)}%`, gx, gy + 36, {
        size: 20, weight: 900, font: FONT, color: popped ? "#ff5252" : (inSweet ? "#ffd54f" : "#80f5ff")
      });
      FX.text(ctx, popped ? "TOO BIG!" : (inSweet ? "MAX POWER!" : "70–96% GOLD"), gx, gy + 56, {
        size: 10, weight: 900, font: FONT, color: popped ? "#ff8a80" : (inSweet ? "#69f0ae" : "#94a3b8")
      });
      ctx.restore();

    } else {
      // 3. DUGOUT PRIZE WHEEL ("wheel")
      promptText = "SPACE / CLICK to Spin for Next-Inning Buff!";
      const wx = 480, wy = iy + 144, wr = 108;
      const defaultSlices = [
        { label: "BARREL +6%", color: "#00acc1" },
        { label: "POWER +8%",  color: "#f57c00" },
        { label: "CONTROL +15%", color: "#7c4dff" },
        { label: "HOT BAT!",   color: "#fbc02d" },
        { label: "SEEDS",      color: "#475569" }
      ];
      const slices = Array.isArray(dg.slices) && dg.slices.length >= 3 ? dg.slices : defaultSlices;
      const n = slices.length;
      const sliceA = FX.TAU / n;
      const ang = dg.wheelAngle || 0;

      ctx.save();
      FX.glow(ctx, wx, wy, wr * 1.25, "#ffd54f", 0.24 * pulse);
      // Outer metallic stadium bezel
      FX.disc(ctx, wx, wy, wr + 9);
      FX.ink(ctx, "#1e293b", 3, "#ffd54f");

      // Rotating 5-slice wheel
      ctx.save();
      ctx.translate(wx, wy);
      ctx.rotate(ang);
      for (let i = 0; i < n; i++) {
        const a0 = i * sliceA - Math.PI * 0.5;
        const a1 = a0 + sliceA;
        const sl = slices[i];
        const col = sl.color || defaultSlices[i % defaultSlices.length].color;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.arc(0, 0, wr, a0, a1);
        ctx.closePath();
        FX.ink(ctx, col, 2.2, "#0b1222");

        // Crisp radial slice label
        ctx.save();
        ctx.rotate((a0 + a1) * 0.5);
        FX.text(ctx, String(sl.label || sl.name || "BUFF").toUpperCase(), wr * 0.57, 1, {
          size: 11, weight: 900, font: FONT, color: "#ffffff", line: INK, width: 2.5, fit: wr * 0.72
        });
        ctx.restore();
      }
      // 15 brass peg pins around perimeter
      for (let p = 0; p < n * 3; p++) {
        const pa = (p / (n * 3)) * FX.TAU;
        FX.disc(ctx, Math.cos(pa) * (wr - 4), Math.sin(pa) * (wr - 4), 3.4);
        FX.ink(ctx, "#fff59d", 1.1, "#78350f");
      }
      ctx.restore();

      // Inner glowing brass hub cap
      FX.disc(ctx, wx, wy, 20);
      FX.ink(ctx, FX.fade(ctx, wx, wy - 20, wx, wy + 20, ["#fff9c4", "#ffd54f", "#b45309"]), 2.2, INK);
      FX.text(ctx, "⚾", wx, wy + 1, { size: 15, weight: 900, font: FONT, color: "#0b1222" });

      // Top clapper pointer
      FX.poly(ctx, [wx - 12, wy - wr - 16, wx + 12, wy - wr - 16, wx, wy - wr + 10]);
      FX.ink(ctx, "#ff3b30", 2.2, "#ffd54f");
      ctx.restore();
    }

    // Bottom prompt pill
    FX.box(ctx, ix, cy + ch - 48, iw, 34, 12);
    FX.ink(ctx, "rgba(15, 23, 42, 0.92)", 1.3, "rgba(255, 213, 79, 0.42)");
    FX.text(ctx, promptText, cx + cw * 0.5, cy + ch - 30.5, {
      size: 12.5, weight: 900, font: FONT, color: "#ffe082", fit: iw - 24
    });

    // Celebratory or Comic Result Banner when dg.stage === "done"!
    if (dg.stage === "done") {
      const won = Boolean(dg.won || dg.buff || (dg.resultBuff && dg.resultBuff.type));
      const resText = dg.resultText
        || (won
          ? ("⚡ UNLOCKED: " + String((dg.buff && (dg.buff.label || dg.buff.name)) || (dg.resultBuff && dg.resultBuff.label) || "INNING BUFF!").toUpperCase())
          : (dg.popped ? "POPPED ALL OVER YOUR FACE!" : "SO CLOSE! BETTER LUCK NEXT INNING!"));
      const rimCol = won ? "#69f0ae" : "#ff80ab";
      FX.glow(ctx, cx + cw * 0.5, iy + ih * 0.5, 160, won ? "#ffd54f" : "#ff4081", 0.36);
      FX.box(ctx, cx + 44, iy + ih * 0.5 - 38, cw - 88, 76, 16);
      FX.ink(ctx, won ? "rgba(6, 36, 26, 0.96)" : "rgba(54, 10, 28, 0.96)", 2.6, rimCol);
      FX.text(ctx, resText, cx + cw * 0.5, iy + ih * 0.5 - 6, {
        size: 20, weight: 900, font: FONT, color: won ? "#ffd54f" : "#ffb3d1", line: INK, width: 3.5, fit: cw - 116
      });
      FX.text(ctx, won ? "ACTIVE FOR THE NEXT INNING!" : "HEADING BACK TO THE FIELD…", cx + cw * 0.5, iy + ih * 0.5 + 21, {
        size: 11.5, weight: 900, font: FONT, color: "#e2e8f0"
      });
    }
    ctx.restore();
  }

  /** Interactive Team & 9-Player Roster Customizer Studio Screen (`s._customizer || ui.screen === "customizer"`). */
  function drawCustomizer(ctx, s, ui, t) {
    const v = FX.view;
    const hover = ui.hoverBtn || null;
    const roster = getRoster(s, ui) || {};
    const palettes = getTeamPaletteList();
    const youColors = getTeamColors(s, ui);
    const batColors = getBatColors(s, ui);
    const skinTones = getSkinToneList();

    // Build safe 9-player lineup view
    const lineup = Array.isArray(roster.lineup) && roster.lineup.length > 0
      ? roster.lineup
      : Array.from({ length: 9 }, (_, i) => ({
        name: "SLUGGER " + (i + 1), pos: ["CF", "SS", "1B", "DH", "RF", "3B", "LF", "C", "2B"][i],
        num: [7, 12, 99, 44, 27, 15, 22, 8, 4][i],
        contact: 76, power: 76, eye: 75, speed: 75,
        appearance: { skin: i % 6, facialHair: "none", eyewear: "none", stance: "balanced" }
      }));
    const custIdx = FX.clamp(ui.custIdx !== undefined ? ui.custIdx : 0, 0, lineup.length - 1);
    const player = lineup[custIdx] || lineup[0];
    const app = getAppearance(player) || { skin: 1, facialHair: "none", eyewear: "none", stance: "balanced" };

    ctx.save();
    // Atmospheric dim over ballpark
    ctx.fillStyle = "rgba(6, 10, 24, 0.72)";
    ctx.fillRect(v.x, v.y, v.w, v.h);

    // Main 2-Column Broadcast Studio Panel (64, 44, 832, 512)
    const cx = 64, cy = 44, cw = 832, ch = 512;
    FX.box(ctx, cx, cy, cw, ch, 20);
    FX.ink(ctx, "rgba(9, 15, 31, 0.96)", 2.2, youColors[3] || "rgba(96, 165, 250, 0.65)");

    // Top Studio Header Bar
    FX.box(ctx, cx + 8, cy + 8, cw - 16, 40, 12);
    ctx.fillStyle = FX.fade(ctx, cx, cy + 8, cx + cw, cy + 8, [youColors[2] || "#0e3b8c", youColors[0], "#111b33"]);
    ctx.fill();
    FX.text(ctx, "⚾ TEAM & 9-PLAYER ROSTER CUSTOMIZER", cx + 24, cy + 28.5, {
      size: 16.5, weight: 900, font: FONT, align: "left", color: "#ffffff", line: INK, width: 2.5
    });
    FX.text(ctx, String(roster.teamName || "YOUR SLUGGERS").toUpperCase(), cx + cw - 22, cy + 28.5, {
      size: 13, weight: 900, font: FONT, align: "right", color: "#ffe082", fit: 220
    });

    // =====================================================================
    // LEFT COLUMN (x = 80, w = 368): Team Colors, Bat Finish & 9-Batter Lineup
    // =====================================================================
    const lx = cx + 16, lw = 368;

    // 1. Team Palette Swatch Picker (8 clickable swatches synced with GF_DATA.customizer.teamColors)
    FX.text(ctx, "TEAM COLORS", lx + 2, cy + 62, { size: 10, weight: 900, font: FONT, align: "left", color: "#94a3b8" });
    const dataCols = (D.customizer && Array.isArray(D.customizer.teamColors) && D.customizer.teamColors.length >= 8)
      ? D.customizer.teamColors.map(tc => ({ id: tc[0], name: tc[1], colors: [tc[2], tc[3], tc[4], tc[5]] }))
      : palettes;
    const activeColorIdx = roster.colorId
      ? Math.max(0, dataCols.findIndex(p => p.id === roster.colorId))
      : Math.max(0, dataCols.findIndex(p => p.colors[0].toLowerCase() === youColors[0].toLowerCase()));
    const swW = 39, swH = 26, swGap = 8;
    for (let i = 0; i < 8; i++) {
      const pal = dataCols[i % dataCols.length];
      const sx = lx + i * (swW + swGap);
      const sy = cy + 71;
      const bid = "cust_color_" + i;
      const isSel = activeColorIdx === i;
      const isHov = hover === bid;
      buttons.push({ id: bid, x: sx, y: sy, w: swW, h: swH });

      if (isSel || isHov) FX.glow(ctx, sx + swW * 0.5, sy + swH * 0.5, 22, pal.colors[0], 0.48);
      FX.box(ctx, sx, sy, swW, swH, 7);
      ctx.fillStyle = pal.colors[0]; ctx.fill();
      // Accent corner diagonal stripe
      ctx.save();
      FX.box(ctx, sx, sy, swW, swH, 7); ctx.clip();
      ctx.fillStyle = pal.colors[3] || pal.colors[2];
      FX.poly(ctx, [sx + swW * 0.58, sy, sx + swW, sy, sx + swW, sy + swH, sx + swW * 0.38, sy + swH]);
      ctx.fill();
      ctx.restore();
      FX.box(ctx, sx, sy, swW, swH, 7);
      ctx.strokeStyle = isSel ? "#ffd54f" : (isHov ? "#ffffff" : "rgba(255,255,255,0.28)");
      ctx.lineWidth = isSel ? 2.8 : 1.2;
      ctx.stroke();
      if (isSel) {
        FX.text(ctx, "✓", sx + swW * 0.5, sy + swH * 0.5 + 1, { size: 13, weight: 900, font: FONT, color: "#ffffff", line: INK, width: 2.5 });
      }
    }

    // 2. Bat Finish Selector (cust_bat_prev, cust_bat_next)
    const batY = cy + 106;
    FX.box(ctx, lx, batY, lw, 32, 9);
    FX.ink(ctx, "rgba(15, 23, 42, 0.88)", 1.2, "rgba(255,255,255,0.16)");
    FX.text(ctx, "BAT FINISH", lx + 12, batY + 16.5, { size: 10, weight: 900, font: FONT, align: "left", color: "#94a3b8" });
    drawButton(ctx, { id: "cust_bat_prev", x: lx + 92, y: batY + 3, w: 28, h: 26, label: "◀", style: "glass", hover: hover === "cust_bat_prev", radius: 7, fontSize: 11 });
    drawButton(ctx, { id: "cust_bat_next", x: lx + lw - 32, y: batY + 3, w: 28, h: 26, label: "▶", style: "glass", hover: hover === "cust_bat_next", radius: 7, fontSize: 11 });
    // Mini bat color preview pill + label
    FX.box(ctx, lx + 128, batY + 6, 42, 20, 6);
    FX.ink(ctx, FX.fade(ctx, lx + 128, batY + 6, lx + 128, batY + 26, batColors.grad), 1.2, batColors.stroke);
    FX.text(ctx, batColors.label, lx + 252, batY + 16.5, { size: 11.5, weight: 900, font: FONT, color: "#f8fafc", fit: 146 });

    // 3. Clickable 9-Batter Lineup List (cust_player_0..8) — compact rows staying cleanly above RESET DEFAULTS!
    FX.text(ctx, "9-BATTER LINEUP (CLICK TO EDIT)", lx + 2, cy + 150, { size: 9.5, weight: 900, font: FONT, align: "left", color: "#94a3b8" });
    const rowH = 26, rowGap = 3.2;
    const listY = cy + 159;
    for (let i = 0; i < Math.min(9, lineup.length); i++) {
      const pl = lineup[i];
      const ry = listY + i * (rowH + rowGap);
      const bid = "cust_player_" + i;
      const isSel = i === custIdx;
      const isHov = hover === bid;
      const ovr = computeOVR(pl);
      buttons.push({ id: bid, x: lx, y: ry, w: lw, h: rowH });

      FX.box(ctx, lx, ry, lw, rowH, 7);
      if (isSel) {
        FX.ink(ctx, FX.fade(ctx, lx, ry, lx + lw, ry, ["rgba(29, 78, 216, 0.35)", "rgba(15, 23, 42, 0.94)"]), 2, "#ffd54f");
        FX.box(ctx, lx + 3, ry + 4, 4, rowH - 8, 2);
        ctx.fillStyle = youColors[0]; ctx.fill();
      } else {
        FX.ink(ctx, isHov ? "rgba(30, 41, 59, 0.90)" : "rgba(15, 23, 42, 0.72)", 1.1, isHov ? "rgba(255,255,255,0.42)" : "rgba(255,255,255,0.12)");
      }

      // Order #, Name, Pos, Jersey #, OVR badge
      const midY = ry + rowH * 0.5 + 0.5;
      FX.text(ctx, `${i + 1}`, lx + 20, midY, { size: 11, weight: 900, font: FONT, color: isSel ? "#ffd54f" : "#64748b" });
      FX.text(ctx, String(pl.name || "PLAYER").toUpperCase(), lx + 34, midY, {
        size: 11.5, weight: 900, font: FONT, align: "left", color: isSel ? "#ffffff" : "#e2e8f0", fit: 196
      });
      FX.box(ctx, lx + 236, ry + 4, 36, 18, 5);
      ctx.fillStyle = "rgba(255,255,255,0.08)"; ctx.fill();
      FX.text(ctx, String(pl.pos || "DH").toUpperCase(), lx + 254, midY, { size: 9.5, weight: 900, font: FONT, color: "#93c5fd" });
      FX.text(ctx, `#${pl.num !== undefined ? pl.num : (i + 1)}`, lx + 294, midY, { size: 10.5, weight: 900, font: FONT, color: "#cbd5e1" });

      const ovrCol = ovr >= 88 ? "#ffd54f" : (ovr >= 78 ? "#69f0ae" : "#38bdf8");
      FX.box(ctx, lx + lw - 46, ry + 3.5, 40, 19, 6);
      FX.ink(ctx, "rgba(7, 13, 26, 0.90)", 1.2, ovrCol);
      FX.text(ctx, String(ovr), lx + lw - 26, midY, { size: 11, weight: 900, font: FONT, color: ovrCol });
    }

    // =====================================================================
    // RIGHT COLUMN (x = 464, w = 416): Live Preview + Face Portrait + Controls
    // =====================================================================
    const rx = cx + 400, rw = 416;

    // 1. Live Animated Batter Showcase Stage
    const stageY = cy + 56, stageH = 148;
    FX.box(ctx, rx, stageY, rw, stageH, 14);
    FX.ink(ctx, FX.fade(ctx, rx, stageY, rx, stageY + stageH, ["#0c1a36", "#13294b", "#0b1426"]), 1.6, youColors[3] || "rgba(96,165,250,0.5)");
    FX.glow(ctx, rx + 108, stageY + 90, 82, youColors[0], 0.34);
    // Floor platform disc
    FX.disc(ctx, rx + 108, stageY + 134, 58, 11);
    ctx.fillStyle = "rgba(255,255,255,0.08)"; ctx.fill();

    // Live 1.22x animated custom batter (clipped safely inside stage box)
    const pCycle = (t * 0.42) % 1;
    const pSwing = FX.view.calm ? -1 : (pCycle > 0.72 ? (pCycle - 0.72) / 0.22 : -1);
    const pLoad = FX.view.calm ? 0 : (pCycle > 0.50 && pCycle <= 0.72 ? (pCycle - 0.50) / 0.22 : 0);
    ctx.save();
    FX.box(ctx, rx + 2, stageY + 2, rw - 4, stageH - 4, 12);
    ctx.clip();
    ctx.translate(rx + 104, stageY + 132);
    ctx.scale(1.22, 1.22);
    drawBatter(ctx, 0, 0, {
      colors: youColors,
      flip: false,
      swing: pSwing,
      load: pLoad,
      swingMode: "power",
      batFlip: false,
      t,
      num: player.num !== undefined ? player.num : 7,
      appearance: app,
      batStyle: batColors
    });
    ctx.restore();

    // Player Nameplate, OVR Shield & Front-Facing Face Portrait Badge (shows Skin, Hair, Eyewear live!)
    const ovr = computeOVR(player);
    FX.text(ctx, `ORDER #${custIdx + 1}  ·  ${String(player.pos || "DH").toUpperCase()}`, rx + 206, stageY + 24, {
      size: 10.5, weight: 900, font: FONT, align: "left", color: "#93c5fd"
    });
    FX.text(ctx, String(player.name || "SLUGGER").toUpperCase(), rx + 206, stageY + 49, {
      size: 18, weight: 900, font: FONT, align: "left", color: "#ffffff", line: INK, width: 3, fit: 196
    });
    FX.text(ctx, `JERSEY #${player.num !== undefined ? player.num : 7}  ·  ${String(app.stance).toUpperCase()}`, rx + 206, stageY + 72, {
      size: 10.5, weight: 800, font: FONT, align: "left", color: "#cbd5e1", fit: 196
    });
    // OVR Shield badge
    FX.box(ctx, rx + 206, stageY + 90, 92, 42, 10);
    FX.ink(ctx, "rgba(7, 13, 26, 0.90)", 1.8, "#ffd54f");
    FX.text(ctx, "OVR", rx + 229, stageY + 111.5, { size: 11, weight: 900, font: FONT, color: "#94a3b8" });
    FX.text(ctx, String(ovr), rx + 270, stageY + 111.5, { size: 22, weight: 900, font: FONT, color: "#ffd54f" });

    // Front-Facing Headshot Portrait (live preview of Skin Tone, Facial Hair & Eyewear!)
    {
      const px = rx + 352, py = stageY + 111, pr = 27;
      ctx.save();
      FX.disc(ctx, px, py, pr);
      FX.ink(ctx, "rgba(7, 13, 26, 0.92)", 1.8, youColors[3] || "#60a5fa");
      FX.disc(ctx, px, py, pr - 1);
      ctx.clip();
      // Shoulders
      FX.disc(ctx, px, py + 24, 22, 14);
      ctx.fillStyle = youColors[0]; ctx.fill();
      // Head
      const skinCol = getSkinColor(app.skin);
      FX.disc(ctx, px, py + 3, 14);
      FX.ink(ctx, skinCol, 1.4, INK);
      // Front-facing eyes
      ctx.fillStyle = "#0f172a";
      FX.disc(ctx, px - 5, py + 1, 1.8); ctx.fill();
      FX.disc(ctx, px + 5, py + 1, 1.8); ctx.fill();
      // Eyewear (front view!)
      if (app.eyewear === "shades") {
        FX.box(ctx, px - 11, py - 2.5, 9.5, 6, 2); FX.ink(ctx, "#0b1220", 1, "#38bdf8");
        FX.box(ctx, px + 1.5, py - 2.5, 9.5, 6, 2); FX.ink(ctx, "#0b1220", 1, "#38bdf8");
        ctx.strokeStyle = "#38bdf8"; ctx.lineWidth = 1.4;
        ctx.beginPath(); ctx.moveTo(px - 1.5, py); ctx.lineTo(px + 1.5, py); ctx.stroke();
      } else if (app.eyewear === "eyeblack") {
        ctx.fillStyle = "#0b1220";
        ctx.fillRect(px - 8.5, py + 4, 6, 2.2);
        ctx.fillRect(px + 2.5, py + 4, 6, 2.2);
      }
      // Facial hair (front view!)
      if (app.facialHair === "mustache") {
        ctx.fillStyle = "#2b1b12";
        FX.disc(ctx, px, py + 7.5, 7, 2.4); ctx.fill();
      } else if (app.facialHair === "goatee") {
        ctx.fillStyle = "#2b1b12";
        FX.disc(ctx, px, py + 11.5, 5.5, 5); ctx.fill();
      } else if (app.facialHair === "beard") {
        ctx.fillStyle = "#2b1b12";
        FX.disc(ctx, px, py + 10.5, 11.5, 7.5); ctx.fill();
      }
      // Cap dome & brim
      FX.disc(ctx, px, py - 8, 14.5, 9);
      FX.ink(ctx, youColors[2], 1.4, INK);
      FX.box(ctx, px - 13, py - 7, 26, 3.8, 1.5);
      ctx.fillStyle = youColors[0]; ctx.fill();
      ctx.restore();
    }

    // Helper for crisp `< VALUE >` cycler controls
    function drawCycler(x, y, w, label, valText, prevId, nextId, swatchColor, centerId) {
      const h = 28;
      FX.box(ctx, x, y, w, h, 8);
      FX.ink(ctx, "rgba(15, 23, 42, 0.86)", 1.1, "rgba(255,255,255,0.16)");
      const lblW = Math.min(64, w * 0.30);
      FX.text(ctx, label, x + 8, y + h * 0.5 + 0.5, { size: 9, weight: 900, font: FONT, align: "left", color: "#94a3b8" });
      const bW = 24;
      const pX = x + lblW;
      const nX = x + w - bW - 3;
      drawButton(ctx, { id: prevId, x: pX, y: y + 3, w: bW, h: h - 6, label: "◀", style: "glass", hover: hover === prevId, radius: 6, fontSize: 10 });
      drawButton(ctx, { id: nextId, x: nX, y: y + 3, w: bW, h: h - 6, label: "▶", style: "glass", hover: hover === nextId, radius: 6, fontSize: 10 });
      const midX = pX + bW + 3;
      const midW = nX - midX - 3;
      if (centerId) {
        buttons.push({ id: centerId, x: midX, y: y + 2, w: midW, h: h - 4 });
        FX.box(ctx, midX, y + 3, midW, h - 6, 6);
        FX.ink(ctx, hover === centerId ? "rgba(56, 189, 248, 0.22)" : "rgba(255,255,255,0.06)", 1, hover === centerId ? "#38bdf8" : "rgba(255,255,255,0.15)");
      }
      if (swatchColor) {
        FX.disc(ctx, midX + 12, y + h * 0.5, 6.5);
        FX.ink(ctx, swatchColor, 1.3, "#ffffff");
        FX.text(ctx, valText, midX + midW * 0.5 + 8, y + h * 0.5 + 0.5, { size: 10.5, weight: 900, font: FONT, color: "#f8fafc", fit: midW - 22 });
      } else {
        FX.text(ctx, valText, midX + midW * 0.5, y + h * 0.5 + 0.5, { size: 10.5, weight: 900, font: FONT, color: "#f8fafc", fit: midW - 8 });
      }
    }

    // 2. Identity & Appearance Cyclers (Name, Number, Skin Tone, Facial Hair, Eyewear, Stance)
    const cy1 = stageY + stageH + 8;
    const halfW = (rw - 8) * 0.5;
    drawCycler(rx, cy1, rw, "NAME", `${String(player.name || "SLUGGER").toUpperCase()}  ✎`, "cust_name_prev", "cust_name_next", null, "cust_name_edit");

    const cy2 = cy1 + 33;
    const skinIdx = Number.isFinite(Number(app.skin)) ? (Number(app.skin) | 0) : 1;
    drawCycler(rx, cy2, halfW, "NUMBER", `#${player.num !== undefined ? player.num : 7}`, "cust_num_prev", "cust_num_next");
    drawCycler(rx + halfW + 8, cy2, halfW, "SKIN", `TONE ${skinIdx + 1}`, "cust_skin_prev", "cust_skin_next", skinTones[skinIdx % skinTones.length]);

    const cy3 = cy2 + 33;
    const hairLabels = { none: "CLEAN", goatee: "GOATEE", mustache: "STACHE", beard: "BEARD" };
    const eyeLabels = { none: "NONE", shades: "SHADES", eyeblack: "EYE-BLACK" };
    drawCycler(rx, cy3, halfW, "HAIR", hairLabels[app.facialHair] || app.facialHair.toUpperCase(), "cust_hair_prev", "cust_hair_next");
    drawCycler(rx + halfW + 8, cy3, halfW, "EYES", eyeLabels[app.eyewear] || app.eyewear.toUpperCase(), "cust_eye_prev", "cust_eye_next");

    const cy4 = cy3 + 33;
    drawCycler(rx, cy4, rw, "STANCE", String(app.stance || "balanced").toUpperCase(), "cust_stance_prev", "cust_stance_next");

    // 3. Compact Baseball 9 Attribute Bars (CON, PWR, EYE, SPD) with - / + Buttons!
    const statY = cy4 + 36;
    const statSpecs = [
      { key: "contact", label: "CON", colors: ["#7dd3fc", "#0284c7"] },
      { key: "power",   label: "PWR", colors: ["#fdba74", "#ea580c"] },
      { key: "eye",     label: "EYE", colors: ["#fde047", "#ca8a04"] },
      { key: "speed",   label: "SPD", colors: ["#86efac", "#16a34a"] }
    ];
    for (let i = 0; i < statSpecs.length; i++) {
      const sp = statSpecs[i];
      const sy = statY + i * 27;
      const val = FX.clamp(
        player[sp.key] !== undefined ? player[sp.key] : ((player.stats && player.stats[sp.key]) || 75),
        0, 99
      );
      FX.text(ctx, sp.label, rx + 4, sy + 11.5, { size: 11, weight: 900, font: FONT, align: "left", color: sp.colors[0] });
      FX.bar(ctx, rx + 44, sy + 4, rw - 154, 14, val / 99, sp.colors);
      FX.text(ctx, String(Math.round(val)), rx + rw - 86, sy + 11.5, { size: 12.5, weight: 900, font: FONT, color: "#ffffff" });
      const mId = `cust_stat_${sp.key}_minus`;
      const pId = `cust_stat_${sp.key}_plus`;
      drawButton(ctx, { id: mId, x: rx + rw - 64, y: sy, w: 28, h: 22, label: "−", style: "glass", hover: hover === mId, radius: 6, fontSize: 13 });
      drawButton(ctx, { id: pId, x: rx + rw - 32, y: sy, w: 28, h: 22, label: "+", style: "chipOn", hover: hover === pId, radius: 6, fontSize: 13 });
    }

    // Bottom Studio Action Bar: RESET DEFAULTS & SAVE & BACK [ESC]
    const botY = cy + ch - 44;
    drawButton(ctx, {
      id: "cust_reset",
      x: lx, y: botY, w: 168, h: 34,
      label: "RESET DEFAULTS",
      style: "danger",
      hover: hover === "cust_reset",
      radius: 10, fontSize: 11.5
    });
    FX.text(ctx, "Click any player row or NAME to customize · Auto-saved!", cx + cw * 0.5, botY + 17.5, {
      size: 10.5, weight: 700, font: FONT, color: "#94a3b8", fit: 360
    });
    drawButton(ctx, {
      id: "cust_back",
      x: cx + cw - 196, y: botY, w: 180, h: 34,
      label: "SAVE & BACK [ESC]",
      style: "primary",
      hover: hover === "cust_back",
      radius: 10, fontSize: 12.5
    });
    ctx.restore();
  }

  // =========================================================================
  // 8. TITLE SCREEN, MATCH SETUP, DIAMOND LEAGUE HUB, HANDOFF & GAME OVER
  // =========================================================================

  /** Draws a compact authentic ballpark visual swatch (sky + landmark + wall + turf) for Setup & League cards. */
  function drawParkMiniSwatch(ctx, park, x, y, w, h) {
    const pid = (park && park.id) || "slug_city";
    ctx.save();
    FX.box(ctx, x, y, w, h, 8);
    ctx.clip();

    // Sky gradient
    ctx.fillStyle = FX.fade(ctx, x, y, x, y + h * 0.66, [park.skyTop || "#0e1530", park.skyMid || "#1e2e5c", park.skyBot || "#d96b43"]);
    ctx.fillRect(x, y, w, h * 0.66);

    // Park-specific miniature landmark silhouette
    if (pid === "sandlot") {
      ctx.fillStyle = "rgba(255, 236, 179, 0.85)";
      FX.disc(ctx, x + w * 0.28, y + h * 0.42, 12); ctx.fill();
      ctx.fillStyle = "#2b1224";
      ctx.fillRect(x + w * 0.56, y + h * 0.36, 16, 16);
      FX.poly(ctx, [x + w * 0.54, y + h * 0.36, x + w * 0.56 + 8, y + h * 0.22, x + w * 0.56 + 18, y + h * 0.36]); ctx.fill();
    } else if (pid === "harbor") {
      ctx.fillStyle = "#083556";
      ctx.fillRect(x + w * 0.46, y + h * 0.46, w * 0.54, h * 0.22);
      // Tiny striped lighthouse
      const lx = x + w * 0.78, ly = y + h * 0.52;
      ctx.fillStyle = "#f8fafc"; ctx.fillRect(lx - 3, ly - 18, 6, 18);
      ctx.fillStyle = "#dc2626"; ctx.fillRect(lx - 3, ly - 14, 6, 4); ctx.fillRect(lx - 3, ly - 6, 6, 4);
      ctx.fillStyle = "#fef08a"; FX.disc(ctx, lx, ly - 20, 2.5); ctx.fill();
    } else if (pid === "dome") {
      ctx.strokeStyle = "rgba(232, 121, 249, 0.58)"; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.ellipse(x + w * 0.5, y + h * 0.65, w * 0.52, h * 0.52, 0, Math.PI, Math.PI * 2); ctx.stroke();
      ctx.strokeStyle = "rgba(0, 229, 255, 0.58)"; ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.ellipse(x + w * 0.5, y + h * 0.65, w * 0.36, h * 0.36, 0, Math.PI, Math.PI * 2); ctx.stroke();
    } else {
      // Slug City skyline bars
      ctx.fillStyle = "#161933";
      for (let i = 0; i < 6; i++) {
        const bh = 10 + ((i * 7) % 14);
        ctx.fillRect(x + 12 + i * (w * 0.14), y + h * 0.56 - bh, 12, bh + 6);
      }
    }

    // Outfield wall strip + top HR rail
    const wallY = Math.round(y + h * 0.56);
    const wallH = Math.max(10, Math.round(h * 0.18));
    ctx.fillStyle = park.wallColor || "#14532d";
    ctx.fillRect(x, wallY, w, wallH);
    ctx.fillStyle = pid === "dome" ? "#e879f9" : "#ffe033";
    ctx.fillRect(x, wallY, w, 2.2);

    // Outfield turf
    ctx.fillStyle = pid === "dome" ? "#16a34a" : (pid === "harbor" ? "#207244" : (pid === "sandlot" ? "#4b8e36" : "#2f8537"));
    ctx.fillRect(x, wallY + wallH, w, h - (wallY - y) - wallH);
    // Subtle turf stripes
    ctx.fillStyle = "rgba(255,255,255,0.08)";
    for (let sx = x; sx < x + w; sx += 16) ctx.fillRect(sx, wallY + wallH, 8, h);

    ctx.restore();
    FX.box(ctx, x, y, w, h, 8);
    ctx.strokeStyle = "rgba(255,255,255,0.22)";
    ctx.lineWidth = 1.1;
    ctx.stroke();
  }

  function drawTitle(ctx, s, ui, t) {
    const D = getData();
    const v = FX.view;
    const hover = ui.hoverBtn || null;
    const youColors = getTeamColors(s, ui);
    const batColors = getBatColors(s, ui);
    const roster = getRoster(s, ui);
    const leadBatter = (roster && Array.isArray(roster.lineup) && roster.lineup[0]) || null;

    ctx.fillStyle = "rgba(7, 11, 26, 0.50)";
    ctx.fillRect(v.x, v.y, v.w, v.h);

    // Live animated batter on left + spinning baseball on right
    const demoCycle = (t * 0.55) % 1;
    const demoSwing = FX.view.calm ? -1 : (demoCycle > 0.62 ? (demoCycle - 0.62) / 0.28 : -1);
    const demoLoad = FX.view.calm ? 0 : (demoCycle > 0.35 && demoCycle <= 0.62 ? (demoCycle - 0.35) / 0.27 : 0);
    drawBatter(ctx, 94, 514, {
      colors: youColors, flip: false, swing: demoSwing, load: demoLoad,
      swingMode: "power", batFlip: false, t,
      num: (leadBatter && leadBatter.num !== undefined) ? leadBatter.num : "7",
      appearance: getAppearance(leadBatter),
      batStyle: batColors
    });

    const ballX = 868 + (FX.view.calm ? 0 : Math.sin(t * 1.4) * 6);
    const ballY = 332 - (FX.view.calm ? 0 : Math.cos(t * 1.8) * 6);
    FX.glow(ctx, ballX, ballY, 34, "#ffd54f", 0.34);
    drawBaseball(ctx, ballX, ballY, 17, t * 3.5, null, null, false);

    // Radiant stadium title glow & iconic SLUG CITY marquee emblem
    FX.glow(ctx, 480, 158, 320, "#ffd54f", 0.24);
    FX.glow(ctx, 480, 208, 220, "#00e5ff", 0.12);

    FX.text(ctx, "SLUG", 480, 118, { size: 72, weight: 900, font: FONT, color: "#fff5d6", line: INK, width: 11 });
    FX.text(ctx, "CITY", 480, 198, { size: 92, weight: 900, font: FONT, color: "#7a3b00", line: INK, width: 14 });
    FX.text(ctx, "CITY", 480, 192, {
      size: 92, weight: 900, font: FONT,
      color: FX.fade(ctx, 480, 152, 480, 232, ["#fff9c4", "#ffd54f", "#ff9100"]),
      line: INK, width: 12
    });

    // Subtitle pill badge
    const subText = (D.subtitle || "ARCADE BASEBALL SHOWDOWN").toUpperCase();
    FX.box(ctx, 315, 244, 330, 26, 13);
    FX.ink(ctx, "rgba(8, 16, 34, 0.88)", 1.4, "rgba(255, 213, 79, 0.55)");
    FX.text(ctx, subText, 480, 257.5, { size: 12, weight: 900, font: FONT, color: "#ffe082", fit: 306 });

    // Row 1: 3 Primary Arcade CTA Buttons (y = 292, h = 56)
    const r1W = 216, r1H = 56, r1Gap = 14;
    const r1StartX = 480 - (r1W * 3 + r1Gap * 2) * 0.5;
    drawButton(ctx, {
      id: "open_setup",
      x: r1StartX, y: 292, w: r1W, h: r1H,
      label: "PLAY BALL",
      sub: "1P · 2P Versus · Parks",
      style: "gold",
      hover: hover === "open_setup",
      radius: 15, fontSize: 18
    });
    drawButton(ctx, {
      id: "open_league",
      x: r1StartX + r1W + r1Gap, y: 292, w: r1W, h: r1H,
      label: "DIAMOND LEAGUE",
      sub: "Rookie → Legend · Shop",
      style: "primary",
      hover: hover === "open_league",
      radius: 15, fontSize: 16
    });
    drawButton(ctx, {
      id: "play_derby",
      x: r1StartX + (r1W + r1Gap) * 2, y: 292, w: r1W, h: r1H,
      label: "HR DERBY",
      sub: "10 Outs · Fireball 2×",
      style: "power",
      hover: hover === "play_derby",
      radius: 15, fontSize: 17.5
    });

    // Row 2: 2 Secondary Arcade Buttons (y = 358, h = 46)
    const r2W = 250, r2H = 46, r2Gap = 16;
    const r2StartX = 480 - (r2W * 2 + r2Gap) * 0.5;
    drawButton(ctx, {
      id: "play_bp",
      x: r2StartX, y: 358, w: r2W, h: r2H,
      label: "BATTING PRACTICE",
      sub: "Pick Pitches · Barrels",
      style: "secondary",
      hover: hover === "play_bp",
      radius: 13, fontSize: 14.5
    });
    drawButton(ctx, {
      id: "open_customizer",
      x: r2StartX + r2W + r2Gap, y: 358, w: r2W, h: r2H,
      label: "ROSTER / CUSTOM [C]",
      sub: "Team, Bats & Looks",
      style: "glass",
      hover: hover === "open_customizer",
      radius: 13, fontSize: 14.5
    });

    // Compact Lifetime Career Stats Ribbon (y = 418, h = 54)
    const ls = ui.lifetimeStats || {};
    const games = ls.games || 0;
    const wins = ls.wins || 0;
    const losses = ls.losses || 0;
    const avg = ls.avg !== undefined
      ? (typeof ls.avg === "number" ? ls.avg.toFixed(3).replace(/^0/, "") : String(ls.avg))
      : (ls.ab > 0 ? (ls.hits / ls.ab).toFixed(3).replace(/^0/, "") : ".000");
    const hrs = ls.hrs !== undefined ? ls.hrs : (ls.homeRuns || 0);
    const barrels = ls.barrels || 0;
    const bestHR = ls.bestHR || ls.longestHr || ls.longestHR || 0;
    const derbyBest = ls.derbyBest || 0;

    const rx = 174, ry = 418, rw = 612, rh = 54;
    FX.box(ctx, rx, ry, rw, rh, 13);
    FX.ink(ctx, "rgba(8, 14, 28, 0.90)", 1.4, "rgba(255,255,255,0.22)");
    const careerCols = [
      ["GAMES", String(games), "#e2e8f0"],
      ["W - L", `${wins}-${losses}`, "#69f0ae"],
      ["AVG", avg, "#93c5fd"],
      ["HR", String(hrs), "#ffd54f"],
      ["BARRELS", String(barrels), "#00e5ff"],
      ["BEST HR", bestHR > 0 ? `${Math.round(bestHR)} FT` : "--", "#ffab40"],
      ["DERBY", derbyBest > 0 ? String(derbyBest) : "--", "#f472b6"]
    ];
    const colW = rw / careerCols.length;
    for (let i = 0; i < careerCols.length; i++) {
      const cx = rx + colW * (i + 0.5);
      if (i > 0) {
        ctx.strokeStyle = "rgba(255,255,255,0.10)";
        ctx.beginPath(); ctx.moveTo(rx + colW * i, ry + 9); ctx.lineTo(rx + colW * i, ry + rh - 9); ctx.stroke();
      }
      FX.text(ctx, careerCols[i][0], cx, ry + 16, { size: 9, weight: 900, font: FONT, color: "#94a3b8" });
      FX.text(ctx, careerCols[i][1], cx, ry + 36, { size: 15, weight: 900, font: FONT, color: careerCols[i][2], fit: colW - 10 });
    }

    // Bottom Controls Strip (y = 482, h = 48 — clear separation from stats ribbon & bottom edge)
    FX.box(ctx, 174, 482, 612, 48, 12);
    FX.ink(ctx, "rgba(8, 14, 28, 0.84)", 1.2, "rgba(255,255,255,0.16)");
    FX.text(ctx, "BAT: Mouse/Stick Aim · LMB/SPACE Contact · RMB/SHIFT Power · B Bunt · S Steal", 480, 498, { size: 11.8, weight: 900, font: FONT, color: "#f1f5f9", fit: 588 });
    FX.text(ctx, "PITCH & FIELD: 1-5 Pitch · Fight Drift · Steer & Dive · 2P Gamepad & Touch Ready!", 480, 517, { size: 11, weight: 700, font: FONT, color: "#94a3b8", fit: 588 });

    // Top-right Utility Pills: SFX Mute + 📱 TOUCH Toggle + 🎮 Gamepad Badge
    const rightX = v.x + v.w - 14;
    const topY = v.y + 12;
    const muted = Boolean(ui.muted);
    const touchOn = Boolean(ui.touchEnabled);

    const muteW = 88;
    drawButton(ctx, {
      id: "toggle_mute",
      x: rightX - muteW, y: topY, w: muteW, h: 28,
      label: muted ? "MUTED [M]" : "SFX [M]",
      style: muted ? "chipOff" : "glass",
      hover: hover === "toggle_mute" || hover === "mute",
      radius: 14, fontSize: 10.5
    });

    const touchW = 94;
    const touchX = rightX - muteW - 8 - touchW;
    drawButton(ctx, {
      id: "toggle_touch",
      x: touchX, y: topY, w: touchW, h: 28,
      label: touchOn ? "TOUCH: ON" : "TOUCH: OFF",
      style: touchOn ? "chipOn" : "glass",
      active: touchOn,
      hover: hover === "toggle_touch",
      radius: 14, fontSize: 10
    });

    if (ui.padCount > 0) {
      drawGamepadBadge(ctx, touchX - 8, topY, 28, ui.padCount);
    }
  }

  /** Phase 4: Quick Play / Match Setup Screen (`ui.screen === "setup"`). */
  function drawSetup(ctx, s, ui, t) {
    const v = FX.view;
    const hover = ui.hoverBtn || null;
    const setup = Object.assign({ players: "1p", innings: 5, ballpark: "slug_city", mercyRule: false }, ui.setup || {});
    const parks = getBallparkList();

    ctx.save();
    ctx.fillStyle = "rgba(5, 10, 24, 0.72)";
    ctx.fillRect(v.x, v.y, v.w, v.h);

    // Main Dark-Glass Broadcast Panel (x=80, y=38, w=800, h=464)
    const px = 80, py = 38, pw = 800, ph = 464;
    FX.box(ctx, px, py, pw, ph, 20);
    FX.ink(ctx, "rgba(9, 15, 31, 0.96)", 2.2, "rgba(255, 213, 79, 0.62)");

    // Header Bar
    FX.box(ctx, px + 8, py + 8, pw - 16, 42, 12);
    ctx.fillStyle = FX.fade(ctx, px, py + 8, px + pw, py + 8, ["#0f2547", "#1b3a6b", "#101c38"]);
    ctx.fill();
    FX.text(ctx, "⚾ MATCH SETUP", px + 26, py + 29.5, { size: 18, weight: 900, font: FONT, align: "left", color: "#ffd54f", line: INK, width: 2.5 });

    if (ui.padCount > 0) {
      drawGamepadBadge(ctx, px + pw - 122, py + 15, 28, ui.padCount);
    }
    drawButton(ctx, {
      id: "setup_back",
      x: px + pw - 114, y: py + 15, w: 98, h: 28,
      label: "← BACK",
      style: "glass",
      hover: hover === "setup_back",
      radius: 10, fontSize: 11.5
    });

    const ix = px + 24;
    const iw = pw - 48; // 752

    // 1. PLAYERS Row
    FX.text(ctx, "PLAYERS & MODE", ix + 2, py + 66, { size: 10, weight: 900, font: FONT, align: "left", color: "#94a3b8" });
    const pOpts = [
      { id: "setup_p_1p",      val: "1p",      label: "1P VS CPU",        sub: "Classic Solo Match" },
      { id: "setup_p_2p_pass", val: "2p_pass", label: "2P PASS & PLAY",   sub: "Take Turns Batting" },
      { id: "setup_p_2p_sim",  val: "2p_sim",  label: "2P HEAD-TO-HEAD",  sub: "2 Controllers or KB+Pad" }
    ];
    const pW = Math.floor((iw - 24) / 3);
    for (let i = 0; i < pOpts.length; i++) {
      const opt = pOpts[i];
      const on = setup.players === opt.val;
      drawButton(ctx, {
        id: opt.id,
        x: ix + i * (pW + 12), y: py + 76, w: pW, h: 48,
        label: opt.label,
        sub: opt.sub,
        style: on ? "chipOn" : "glass",
        active: on,
        hover: hover === opt.id,
        radius: 11, fontSize: 13.5
      });
    }

    // 2. INNINGS & MERCY Row
    FX.text(ctx, "INNINGS & MERCY RULE", ix + 2, py + 140, { size: 10, weight: 900, font: FONT, align: "left", color: "#94a3b8" });
    const innOpts = [
      { id: "setup_inn_3", val: 3, label: "3 INNINGS" },
      { id: "setup_inn_5", val: 5, label: "5 INNINGS" },
      { id: "setup_inn_9", val: 9, label: "9 INNINGS" }
    ];
    const innW = 136;
    for (let i = 0; i < innOpts.length; i++) {
      const opt = innOpts[i];
      const on = Number(setup.innings) === opt.val;
      drawButton(ctx, {
        id: opt.id,
        x: ix + i * (innW + 10), y: py + 150, w: innW, h: 38,
        label: opt.label,
        style: on ? "chipOn" : "glass",
        active: on,
        hover: hover === opt.id,
        radius: 10, fontSize: 12.5
      });
    }
    const mercyX = ix + 3 * (innW + 10) + 6;
    const mercyW = ix + iw - mercyX;
    const mercyOn = Boolean(setup.mercyRule);
    drawButton(ctx, {
      id: "setup_mercy",
      x: mercyX, y: py + 150, w: mercyW, h: 38,
      label: mercyOn ? "MERCY RULE: ON (10+ RUNS)" : "MERCY RULE: OFF",
      style: mercyOn ? "primary" : "glass",
      active: mercyOn,
      hover: hover === "setup_mercy",
      radius: 10, fontSize: 12
    });

    // 3. BALLPARK Grid (4 rich visual cards)
    FX.text(ctx, "SELECT BALLPARK", ix + 2, py + 205, { size: 10, weight: 900, font: FONT, align: "left", color: "#94a3b8" });
    const cardW = Math.floor((iw - 36) / 4); // 179
    const cardH = 166;
    const cardY = py + 216;
    for (let i = 0; i < Math.min(4, parks.length); i++) {
      const pk = parks[i];
      const bid = "setup_park_" + pk.id;
      const cx = ix + i * (cardW + 12);
      const unlocked = isParkUnlocked(pk.id, ui);
      const selected = setup.ballpark === pk.id;
      const isHov = hover === bid;
      buttons.push({ id: bid, x: cx, y: cardY, w: cardW, h: cardH });

      ctx.save();
      if (!unlocked) ctx.globalAlpha = 0.72;
      if (selected || (isHov && unlocked)) {
        FX.glow(ctx, cx + cardW * 0.5, cardY + cardH * 0.5, cardW * 0.62, selected ? "#ffd54f" : (pk.accent || "#38bdf8"), selected ? 0.30 : 0.20);
      }
      FX.box(ctx, cx, cardY, cardW, cardH, 12);
      FX.ink(
        ctx,
        selected ? "rgba(24, 38, 68, 0.96)" : "rgba(13, 21, 40, 0.92)",
        selected ? 2.6 : (isHov ? 2 : 1.2),
        selected ? "#ffd54f" : (isHov ? "#ffffff" : "rgba(255,255,255,0.20)")
      );

      // Mini ballpark preview swatch
      drawParkMiniSwatch(ctx, pk, cx + 8, cardY + 8, cardW - 16, 68);

      // Park name, dims, wind & subtitle
      FX.text(ctx, String(pk.name).toUpperCase(), cx + cardW * 0.5, cardY + 90, {
        size: 11.2, weight: 900, font: FONT, color: selected ? "#ffd54f" : "#f8fafc", fit: cardW - 14
      });
      const dimsStr = Array.isArray(pk.dims) ? `${pk.dims[0]} · ${pk.dims[1]} · ${pk.dims[2]}` : "330 · 405 · 330";
      FX.text(ctx, dimsStr, cx + cardW * 0.5, cardY + 108, { size: 10.5, weight: 900, font: FONT, color: pk.accent || "#93c5fd" });

      // Wind badge pill
      FX.box(ctx, cx + 14, cardY + 119, cardW - 28, 19, 9.5);
      ctx.fillStyle = "rgba(255,255,255,0.08)"; ctx.fill();
      FX.text(ctx, `💨 ${String(pk.windLabel || "CALM").toUpperCase()}`, cx + cardW * 0.5, cardY + 129, {
        size: 9.2, weight: 900, font: FONT, color: "#cbd5e1", fit: cardW - 36
      });

      if (unlocked) {
        FX.text(ctx, selected ? "✓ SELECTED" : (pk.subtitle || ""), cx + cardW * 0.5, cardY + 151, {
          size: 9.2, weight: selected ? 900 : 700, font: FONT, color: selected ? "#69f0ae" : "#94a3b8", fit: cardW - 14
        });
      } else {
        // Locked overlay pill
        FX.box(ctx, cx + 6, cardY + 141, cardW - 12, 20, 6);
        FX.ink(ctx, "rgba(127, 29, 29, 0.92)", 1, "#fca5a5");
        FX.text(ctx, `🔒 UNLOCK IN LEAGUE (${pk.unlockCost || 150}🪙)`, cx + cardW * 0.5, cardY + 151.5, {
          size: 8.6, weight: 900, font: FONT, color: "#fef08a", fit: cardW - 18
        });
      }
      ctx.restore();
    }

    // 4. Big Bottom PLAY BALL! CTA
    drawButton(ctx, {
      id: "setup_start",
      x: 480 - 185, y: py + ph - 64, w: 370, h: 48,
      label: "⚾ PLAY BALL!",
      style: "gold",
      hover: hover === "setup_start",
      radius: 14, fontSize: 19
    });
    ctx.restore();
  }

  /** Phase 4: Diamond League Hub (`ui.screen === "league"`). */
  function drawLeagueHub(ctx, s, ui, t) {
    const v = FX.view;
    const hover = ui.hoverBtn || null;
    const youColors = getTeamColors(s, ui);
    const D = getData();
    const lg = ui.league || (root.GF_LEAGUE && root.GF_LEAGUE.load ? root.GF_LEAGUE.load() : null) || {
      tierIdx: 0, seasonNum: 1, coins: 0, xp: 0, titles: 0,
      unlockedParks: ["slug_city", "sandlot"],
      standings: [], schedule: [], gameIdx: 0, seasonComplete: false, champion: false, upgradesBought: {}
    };
    const tiers = (D.league && D.league.tiers) || [{ id: "rookie", name: "ROOKIE LEAGUE", games: 6 }];
    const tier = tiers[FX.clamp(lg.tierIdx || 0, 0, tiers.length - 1)] || tiers[0];
    const rivals = (D.league && D.league.rivals) || [];
    const upgrades = (D.league && D.league.upgrades) || [
      { id: "power", name: "TEAM POWER +3", stat: "power", amount: 3, cost: 120 },
      { id: "contact", name: "TEAM CONTACT +3", stat: "contact", amount: 3, cost: 120 },
      { id: "speed", name: "TEAM SPEED +3", stat: "speed", amount: 3, cost: 100 },
      { id: "pitching", name: "PITCH CONTROL +4", stat: "control", amount: 4, cost: 130 }
    ];
    const coins = Number(lg.coins) || 0;
    const titles = Number(lg.titles) || 0;

    ctx.save();
    ctx.fillStyle = "rgba(5, 10, 24, 0.76)";
    ctx.fillRect(v.x, v.y, v.w, v.h);

    // Main 2-Column Broadcast League Panel (x=36, y=28, w=888, h=484)
    const px = 36, py = 28, pw = 888, ph = 484;
    FX.box(ctx, px, py, pw, ph, 20);
    FX.ink(ctx, "rgba(8, 15, 30, 0.96)", 2.2, "rgba(105, 240, 174, 0.58)");

    // Header Bar
    FX.box(ctx, px + 8, py + 8, pw - 16, 42, 12);
    ctx.fillStyle = FX.fade(ctx, px, py + 8, px + pw, py + 8, ["#064e3b", "#0f3d56", "#0f172a"]);
    ctx.fill();

    // Tier & Season Pill
    const tierCol = lg.tierIdx === 2 ? "#ffd54f" : (lg.tierIdx === 1 ? "#38bdf8" : "#69f0ae");
    FX.box(ctx, px + 16, py + 15, 316, 28, 14);
    FX.ink(ctx, "rgba(6, 16, 30, 0.88)", 1.3, tierCol);
    FX.text(ctx, `💎 ${String(tier.name || "ROOKIE LEAGUE").toUpperCase()} · SEASON ${lg.seasonNum || 1}`, px + 174, py + 29.5, {
      size: 12, weight: 900, font: FONT, color: tierCol, fit: 298
    });

    // Coins Pill
    FX.box(ctx, px + 344, py + 15, 134, 28, 14);
    FX.ink(ctx, "rgba(42, 28, 4, 0.90)", 1.3, "#ffd54f");
    FX.text(ctx, `🪙 ${coins}`, px + 411, py + 29.5, { size: 13.5, weight: 900, font: FONT, color: "#fef08a", fit: 118 });

    // Titles Pill
    FX.box(ctx, px + 488, py + 15, 118, 28, 14);
    FX.ink(ctx, "rgba(24, 34, 62, 0.90)", 1.3, "#38bdf8");
    FX.text(ctx, `🏆 ${titles} ${titles === 1 ? "TITLE" : "TITLES"}`, px + 547, py + 29.5, { size: 12, weight: 900, font: FONT, color: "#bae6fd", fit: 104 });

    // Back Button
    drawButton(ctx, {
      id: "league_back",
      x: px + pw - 114, y: py + 15, w: 98, h: 28,
      label: "← BACK",
      style: "glass",
      hover: hover === "league_back",
      radius: 10, fontSize: 11.5
    });

    // =====================================================================
    // LEFT COLUMN (x = 50, w = 436): STANDINGS + NEXT GAME / SEASON RESULT
    // =====================================================================
    const lx = px + 14, lw = 436;

    // 1. Standings Table (y = 88, h = 248)
    const stY = py + 60, stH = 248;
    FX.box(ctx, lx, stY, lw, stH, 12);
    FX.ink(ctx, "rgba(14, 23, 44, 0.92)", 1.3, "rgba(255,255,255,0.16)");

    FX.box(ctx, lx + 2, stY + 2, lw - 4, 28, 10);
    ctx.fillStyle = "rgba(255,255,255,0.07)"; ctx.fill();
    FX.text(ctx, "STANDINGS", lx + 14, stY + 16.5, { size: 11, weight: 900, font: FONT, align: "left", color: "#ffd54f" });
    FX.text(ctx, "W", lx + 306, stY + 16.5, { size: 10.5, weight: 900, font: FONT, color: "#94a3b8" });
    FX.text(ctx, "L", lx + 350, stY + 16.5, { size: 10.5, weight: 900, font: FONT, color: "#94a3b8" });
    FX.text(ctx, "DIFF", lx + 402, stY + 16.5, { size: 10.5, weight: 900, font: FONT, color: "#94a3b8" });

    const standings = Array.isArray(lg.standings) ? lg.standings : [];
    const rowH = 34;
    let userRank = 1;
    for (let i = 0; i < Math.min(6, standings.length); i++) {
      const row = standings[i];
      if (row.isUser) userRank = i + 1;
      const ry = stY + 34 + i * rowH;
      const isUser = Boolean(row.isUser);
      const rv = !isUser && row.rivalIdx >= 0 ? rivals[row.rivalIdx] : null;
      const dotCol = isUser ? youColors[0] : ((rv && rv.colors && rv.colors[0]) || CPU[0]);

      FX.box(ctx, lx + 8, ry + 2, lw - 16, rowH - 5, 7);
      if (isUser) {
        FX.ink(ctx, FX.fade(ctx, lx, ry, lx + lw, ry, ["rgba(29, 99, 220, 0.42)", "rgba(217, 119, 6, 0.28)"]), 1.4, "#ffd54f");
      } else {
        ctx.fillStyle = i % 2 === 0 ? "rgba(255,255,255,0.045)" : "rgba(255,255,255,0.02)";
        ctx.fill();
      }

      FX.text(ctx, `#${i + 1}`, lx + 24, ry + rowH * 0.5, { size: 12, weight: 900, font: FONT, color: i === 0 ? "#ffd54f" : "#94a3b8" });
      FX.disc(ctx, lx + 46, ry + rowH * 0.5, 5.2);
      FX.ink(ctx, dotCol, 1, "#ffffff");
      FX.text(ctx, String(row.name || row.short || "TEAM").toUpperCase(), lx + 60, ry + rowH * 0.5, {
        size: 12, weight: 900, font: FONT, align: "left", color: isUser ? "#fef08a" : "#f1f5f9", fit: 222
      });
      const diff = (row.rf || 0) - (row.ra || 0);
      const diffStr = diff > 0 ? `+${diff}` : String(diff);
      FX.text(ctx, String(row.w || 0), lx + 306, ry + rowH * 0.5, { size: 13.5, weight: 900, font: FONT, color: "#69f0ae" });
      FX.text(ctx, String(row.l || 0), lx + 350, ry + rowH * 0.5, { size: 13.5, weight: 900, font: FONT, color: "#f87171" });
      FX.text(ctx, diffStr, lx + 402, ry + rowH * 0.5, { size: 12.5, weight: 900, font: FONT, color: diff > 0 ? "#93c5fd" : (diff < 0 ? "#fca5a5" : "#94a3b8") });
    }

    // 2. NEXT GAME / SEASON COMPLETE Card (bottom-left, y = 346, h = 152)
    const ngY = stY + stH + 10;
    const ngH = (py + ph - 14) - ngY;
    FX.box(ctx, lx, ngY, lw, ngH, 12);
    FX.ink(ctx, "rgba(14, 23, 44, 0.94)", 1.5, lg.seasonComplete ? "#ffd54f" : "rgba(56, 189, 248, 0.45)");

    if (lg.seasonComplete) {
      const champ = Boolean(lg.champion);
      if (champ) FX.glow(ctx, lx + lw * 0.5, ngY + 42, 130, "#ffd54f", 0.24);
      FX.text(ctx, champ ? "🏆 LEAGUE CHAMPION!" : `SEASON COMPLETE — RANK #${userRank}`, lx + lw * 0.5, ngY + 34, {
        size: 20, weight: 900, font: FONT, color: champ ? "#ffd54f" : "#38bdf8", line: INK, width: 3, fit: lw - 24
      });
      const promoMsg = champ && (lg.tierIdx || 0) < tiers.length - 1
        ? `Promoted to ${String(tiers[(lg.tierIdx || 0) + 1].name).toUpperCase()}!`
        : (champ ? "Defend your Legend League crown!" : "Train your roster & run it back next season!");
      FX.text(ctx, promoMsg, lx + lw * 0.5, ngY + 64, { size: 12, weight: 700, font: FONT, color: "#cbd5e1", fit: lw - 28 });

      drawButton(ctx, {
        id: "league_next_season",
        x: lx + 16, y: ngY + ngH - 58, w: lw - 32, h: 46,
        label: "NEXT SEASON →",
        style: champ ? "gold" : "primary",
        hover: hover === "league_next_season",
        radius: 12, fontSize: 16.5
      });
    } else {
      const next = (root.GF_LEAGUE && root.GF_LEAGUE.getNextMatch) ? root.GF_LEAGUE.getNextMatch(lg) : null;
      const gNum = next ? next.gameNum : ((lg.gameIdx || 0) + 1);
      const gTot = next ? next.totalGames : ((lg.schedule && lg.schedule.length) || tier.games || 6);
      const rival = (next && next.rival) || rivals[0] || { name: "Metro Meteors", short: "MET", colors: CPU };
      const pk = (next && next.park) || getBallparkById("slug_city");
      const rCols = Array.isArray(rival.colors) ? rival.colors : CPU;

      FX.text(ctx, `NEXT MATCH  ·  GAME ${gNum} OF ${gTot}`, lx + 16, ngY + 20, { size: 10.5, weight: 900, font: FONT, align: "left", color: "#38bdf8" });

      // Rival Jersey Swatch + Matchup Info
      FX.box(ctx, lx + 16, ngY + 34, 46, 46, 10);
      FX.ink(ctx, rCols[0], 1.8, rCols[3] || "#ffffff");
      FX.text(ctx, String(rival.short || "CPU").toUpperCase(), lx + 39, ngY + 57.5, { size: 13.5, weight: 900, font: FONT, color: "#ffffff", line: INK, width: 2.2 });

      FX.text(ctx, `vs ${String(rival.name || "RIVAL").toUpperCase()}`, lx + 74, ngY + 47, {
        size: 16, weight: 900, font: FONT, align: "left", color: "#ffffff", fit: lw - 92
      });
      FX.text(ctx, `@ ${String(pk.name || "SLUG CITY PARK").toUpperCase()} · ${String(pk.windLabel || "CALM").toUpperCase()}`, lx + 74, ngY + 69, {
        size: 11, weight: 800, font: FONT, align: "left", color: pk.accent || "#ffe082", fit: lw - 92
      });

      drawButton(ctx, {
        id: "league_play",
        x: lx + 16, y: ngY + ngH - 56, w: lw - 32, h: 44,
        label: "⚾ PLAY MATCH",
        style: "gold",
        hover: hover === "league_play",
        radius: 12, fontSize: 16.5
      });
    }

    // =====================================================================
    // RIGHT COLUMN (x = 498, w = 412): TEAM TRAINING SHOP + BALLPARK UNLOCKS
    // =====================================================================
    const rx = lx + lw + 12;
    const rw = (px + pw - 14) - rx; // 412

    // 1. TEAM TRAINING SHOP (y = 88, h = 248)
    FX.box(ctx, rx, stY, rw, stH, 12);
    FX.ink(ctx, "rgba(14, 23, 44, 0.92)", 1.3, "rgba(255,255,255,0.16)");
    FX.box(ctx, rx + 2, stY + 2, rw - 4, 28, 10);
    ctx.fillStyle = "rgba(255,255,255,0.07)"; ctx.fill();
    FX.text(ctx, "⚡ TEAM TRAINING SHOP", rx + 14, stY + 16.5, { size: 11, weight: 900, font: FONT, align: "left", color: "#ffd54f" });
    FX.text(ctx, "PERMANENT ROSTER BOOSTS", rx + rw - 12, stY + 16.5, { size: 9, weight: 800, font: FONT, align: "right", color: "#94a3b8" });

    const upgColors = { power: "#ff9800", contact: "#38bdf8", speed: "#69f0ae", pitching: "#c084fc" };
    for (let i = 0; i < Math.min(4, upgrades.length); i++) {
      const up = upgrades[i];
      const uy = stY + 36 + i * 51;
      const uh = 45;
      const lvl = (lg.upgradesBought && lg.upgradesBought[up.id]) || 0;
      const canBuy = coins >= up.cost;
      const bid = "league_upg_" + up.id;
      const accent = upgColors[up.id] || "#ffd54f";

      FX.box(ctx, rx + 10, uy, rw - 20, uh, 9);
      FX.ink(ctx, "rgba(255,255,255,0.05)", 1.1, "rgba(255,255,255,0.12)");
      FX.box(ctx, rx + 14, uy + 7, 4, uh - 14, 2);
      ctx.fillStyle = accent; ctx.fill();

      FX.text(ctx, String(up.name).toUpperCase(), rx + 26, uy + 16, { size: 12, weight: 900, font: FONT, align: "left", color: "#f8fafc", fit: 204 });
      FX.text(ctx, `LV ${lvl}  ·  COST 🪙 ${up.cost}`, rx + 26, uy + 33, { size: 10, weight: 800, font: FONT, align: "left", color: canBuy ? "#fde047" : "#94a3b8" });

      drawButton(ctx, {
        id: bid,
        x: rx + rw - 98, y: uy + 7, w: 80, h: 31,
        label: `BUY ${up.cost}`,
        style: "primary",
        disabled: !canBuy,
        hover: hover === bid,
        radius: 8, fontSize: 11
      });
    }

    // 2. BALLPARK UNLOCKS (bottom-right, y = 346, h = 152)
    FX.box(ctx, rx, ngY, rw, ngH, 12);
    FX.ink(ctx, "rgba(14, 23, 44, 0.92)", 1.3, "rgba(255,255,255,0.16)");
    FX.box(ctx, rx + 2, ngY + 2, rw - 4, 26, 10);
    ctx.fillStyle = "rgba(255,255,255,0.07)"; ctx.fill();
    FX.text(ctx, "🏟️ BALLPARK UNLOCKS", rx + 14, ngY + 15.5, { size: 11, weight: 900, font: FONT, align: "left", color: "#38bdf8" });

    const unlockableIds = ["harbor", "dome"];
    for (let i = 0; i < unlockableIds.length; i++) {
      const pk = getBallparkById(unlockableIds[i]);
      const by = ngY + 34 + i * 56;
      const bh = 50;
      const unlocked = isParkUnlocked(pk.id, { league: lg });
      const cost = pk.unlockCost || (pk.id === "dome" ? 250 : 150);
      const canBuy = !unlocked && coins >= cost;
      const bid = "league_park_" + pk.id;

      FX.box(ctx, rx + 10, by, rw - 20, bh, 9);
      FX.ink(ctx, "rgba(255,255,255,0.05)", 1.1, unlocked ? "rgba(105, 240, 174, 0.45)" : "rgba(255,255,255,0.14)");
      drawParkMiniSwatch(ctx, pk, rx + 16, by + 6, 54, bh - 12);

      FX.text(ctx, String(pk.name).toUpperCase(), rx + 78, by + 18, { size: 11.5, weight: 900, font: FONT, align: "left", color: "#f8fafc", fit: 196 });
      FX.text(ctx, `${pk.windLabel || ""} · ${Array.isArray(pk.dims) ? pk.dims.join("/") : ""}`, rx + 78, by + 35, { size: 9.5, weight: 700, font: FONT, align: "left", color: pk.accent || "#94a3b8", fit: 196 });

      if (unlocked) {
        FX.box(ctx, rx + rw - 110, by + 11, 92, 28, 8);
        FX.ink(ctx, "rgba(6, 78, 59, 0.90)", 1.2, "#69f0ae");
        FX.text(ctx, "✓ UNLOCKED", rx + rw - 64, by + 25.5, { size: 10, weight: 900, font: FONT, color: "#b9f6ca" });
      } else {
        drawButton(ctx, {
          id: bid,
          x: rx + rw - 110, y: by + 10, w: 92, h: 30,
          label: `UNLOCK ${cost}🪙`,
          style: "gold",
          disabled: !canBuy,
          hover: hover === bid,
          radius: 8, fontSize: 10
        });
      }
    }
    ctx.restore();
  }

  /** Phase 4: 2P Pass-and-Play Handoff Modal Overlay (`s.phase === "handoff" && s.handoff`). */
  function drawHandoffOverlay(ctx, s, ui, t) {
    const v = FX.view;
    const hover = ui.hoverBtn || null;
    const h = s.handoff || { nextPlayer: 1, title: "PASS TO PLAYER 2", subtitle: "UP TO BAT!" };
    const nextIdx = h.nextPlayer === 0 ? 0 : 1;
    const teamCols = nextIdx === 0 ? getTeamColors(s, ui) : getOpponentColors(s, ui);
    const sc0 = s.score ? s.score[0] : 0;
    const sc1 = s.score ? s.score[1] : 0;
    const lbl0 = getTeamLabel(s, 0);
    const lbl1 = getTeamLabel(s, 1);
    const halfTxt = s.half === "bottom" ? `BOT ${s.inning || 1}` : `TOP ${s.inning || 1}`;
    const pulse = FX.view.calm ? 1 : (0.76 + 0.24 * Math.sin(t * 7));

    ctx.save();
    ctx.fillStyle = "rgba(4, 9, 22, 0.82)";
    ctx.fillRect(v.x, v.y, v.w, v.h);

    const mx = 200, my = 128, mw = 560, mh = 308;
    FX.glow(ctx, 480, my + mh * 0.5, 240, teamCols[0], 0.28 * pulse);
    FX.box(ctx, mx, my, mw, mh, 22);
    FX.ink(ctx, "rgba(9, 16, 34, 0.97)", 2.8, teamCols[3] || "#ffd54f");

    // Top badge
    FX.box(ctx, 480 - 108, my + 22, 216, 26, 13);
    FX.ink(ctx, teamCols[0], 1.3, "#ffffff");
    FX.text(ctx, `2P PASS & PLAY · ${halfTxt}`, 480, my + 35.5, { size: 11.5, weight: 900, font: FONT, color: "#ffffff" });

    // Main Title & Subtitle
    FX.text(ctx, String(h.title || "PASS CONTROLLER").toUpperCase(), 480, my + 98, {
      size: 36, weight: 900, font: FONT, color: "#ffd54f", line: INK, width: 6, fit: mw - 44
    });
    FX.text(ctx, String(h.subtitle || "TAP OR PRESS READY").toUpperCase(), 480, my + 138, {
      size: 13.5, weight: 900, font: FONT, color: "#cbd5e1", fit: mw - 48
    });

    // Current Scoreboard Strip
    FX.box(ctx, mx + 72, my + 162, mw - 144, 48, 12);
    FX.ink(ctx, "rgba(255,255,255,0.06)", 1.3, "rgba(255,255,255,0.20)");
    FX.text(ctx, `${lbl0}   ${sc0}   —   ${sc1}   ${lbl1}`, 480, my + 186.5, {
      size: 23, weight: 900, font: FONT, color: "#ffffff", line: INK, width: 3
    });

    // Big READY! Button
    drawButton(ctx, {
      id: "handoff_ready",
      x: 480 - 142, y: my + 230, w: 284, h: 54,
      label: "READY!",
      style: "primary",
      hover: hover === "handoff_ready",
      radius: 15, fontSize: 21
    });
    ctx.restore();
  }

  function drawGameOver(ctx, s, ui) {
    const v = FX.view;
    const hover = ui.hoverBtn || null;
    const youColors = getTeamColors(s, ui);
    const oppColors = getOpponentColors(s, ui);

    // ---- A. HOME RUN DERBY FINAL CARD ----
    if (s.mode === "derby") {
      const db = s.derby || { score: 0, hrs: 0, bestStreak: 0, longestHr: 0, totalDist: 0 };
      const ls = ui.lifetimeStats || {};
      const isNewBest = Boolean(ui.derbyNewBest || (db.score > 0 && db.score >= (ls.derbyBest || 0)));

      const derbyKey = `derby_${db.score}_${db.hrs}`;
      if (db.hrs > 0 && look.winConfettiKey !== derbyKey) {
        look.winConfettiKey = derbyKey;
        if (isNewBest && FX.trophyFireworks) FX.trophyFireworks(480, 82);
        else FX.fireworks(480, 86);
      }

      ctx.fillStyle = "rgba(5, 9, 20, 0.78)";
      ctx.fillRect(v.x, v.y, v.w, v.h);

      const cx = 145, cy = 58, cw = 670, ch = 458;
      FX.box(ctx, cx, cy, cw, ch, 22);
      FX.ink(ctx, "rgba(12, 10, 26, 0.96)", 2.6, "#ff9800");

      FX.glow(ctx, 480, cy + 58, 210, "#ff6d00", 0.24);
      FX.text(ctx, "🔥 HOME RUN DERBY FINAL", 480, cy + 48, { size: 36, weight: 900, font: FONT, color: "#ffd54f", line: INK, width: 6, fit: cw - 40 });

      if (isNewBest) {
        FX.box(ctx, 480 - 114, cy + 78, 228, 26, 13);
        FX.ink(ctx, FX.fade(ctx, 366, cy + 78, 594, cy + 78, ["#ea580c", "#d97706", "#c026d3"]), 1.4, "#fef08a");
        FX.text(ctx, "★ NEW HIGH SCORE! ★", 480, cy + 91.5, { size: 12.5, weight: 900, font: FONT, color: "#fffbeb" });
      } else {
        FX.text(ctx, `ALL-TIME BEST: ${ls.derbyBest || db.score} PTS`, 480, cy + 90, { size: 13, weight: 900, font: FONT, color: "#94a3b8" });
      }

      // Hero Score Block
      FX.box(ctx, cx + 155, cy + 116, cw - 310, 88, 16);
      FX.ink(ctx, "rgba(255, 152, 0, 0.14)", 1.6, "rgba(255, 213, 79, 0.55)");
      FX.text(ctx, "FINAL SCORE", 480, cy + 137, { size: 11, weight: 900, font: FONT, color: "#fdba74" });
      FX.text(ctx, String(db.score || 0), 480, cy + 174, { size: 46, weight: 900, font: FONT, color: "#ffffff", line: INK, width: 5 });

      // 4 Derby Stat Cards
      const statTiles = [
        ["TOTAL HRS", String(db.hrs || 0), "#ffd54f"],
        ["BEST STREAK", String(db.bestStreak || 0), "#ff6d00"],
        ["LONGEST BOMB", db.longestHr > 0 ? `${Math.round(db.longestHr)} FT` : "--", "#00e5ff"],
        ["TOTAL DIST", db.totalDist > 0 ? `${Math.round(db.totalDist)} FT` : "--", "#69f0ae"]
      ];
      const tx = cx + 32, tw = cw - 64;
      const tileW = (tw - 30) / 4;
      const tileY = cy + 226;
      for (let i = 0; i < statTiles.length; i++) {
        const hx = tx + i * (tileW + 10);
        FX.box(ctx, hx, tileY, tileW, 84, 12);
        FX.ink(ctx, "rgba(255,255,255,0.05)", 1.2, "rgba(255,255,255,0.16)");
        FX.text(ctx, statTiles[i][0], hx + tileW * 0.5, tileY + 24, { size: 10, weight: 900, font: FONT, color: "#94a3b8" });
        FX.text(ctx, statTiles[i][1], hx + tileW * 0.5, tileY + 56, { size: 22, weight: 900, font: FONT, color: statTiles[i][2], fit: tileW - 14 });
      }

      // Action Buttons: PLAY AGAIN & MAIN MENU
      const btnY = cy + ch - 76;
      drawButton(ctx, {
        id: "play_again",
        x: 480 - 252, y: btnY, w: 240, h: 50,
        label: "PLAY AGAIN",
        style: "gold",
        hover: hover === "play_again",
        radius: 14, fontSize: 17
      });
      drawButton(ctx, {
        id: "go_title",
        x: 480 + 12, y: btnY, w: 240, h: 50,
        label: "MAIN MENU",
        style: "glass",
        hover: hover === "go_title",
        radius: 14, fontSize: 16
      });
      return;
    }

    // ---- B. STANDARD, DIAMOND LEAGUE, OR 2P VERSUS BOX SCORE ----
    const sc0 = s.score ? s.score[0] : 0;
    const sc1 = s.score ? s.score[1] : 0;
    const team0Win = sc0 > sc1, tie = sc0 === sc1;
    const lbl0 = getTeamLabel(s, 0);
    const lbl1 = getTeamLabel(s, 1);
    const isLeague = s.mode === "league";
    const reward = isLeague ? (ui.leagueReward || (ui.league && ui.league.lastReward) || null) : null;
    const isChampWin = Boolean(reward && reward.champion);
    const col = s.isMultiplayer
      ? (team0Win ? (youColors[3] || "#69f0ae") : (tie ? "#ffd54f" : (oppColors[3] || "#ff758f")))
      : (team0Win ? "#69f0ae" : tie ? "#ffd54f" : "#ff6b6b");

    const winKey = `win_${sc0}_${sc1}_${s.inning}_${isChampWin ? 1 : 0}`;
    if ((team0Win || s.isMultiplayer) && !tie && look.winConfettiKey !== winKey) {
      look.winConfettiKey = winKey;
      if (isChampWin && FX.trophyFireworks) FX.trophyFireworks(480, 82);
      else FX.fireworks(480, 86);
    }

    ctx.fillStyle = "rgba(5, 9, 20, 0.74)";
    ctx.fillRect(v.x, v.y, v.w, v.h);

    const cx = 130, cy = isLeague && reward ? 48 : 62, cw = 700, ch = isLeague && reward ? 454 : 466;
    FX.box(ctx, cx, cy, cw, ch, 22);
    FX.ink(ctx, "rgba(9, 16, 32, 0.95)", 2.5, isChampWin ? "#ffd54f" : col);

    FX.glow(ctx, 480, cy + 52, 200, isChampWin ? "#ffd54f" : col, 0.22);
    let titleStr = team0Win ? "🏆 YOU WIN!" : tie ? "TIE BALLGAME" : `${lbl1} WINS`;
    if (s.isMultiplayer) {
      titleStr = team0Win ? `🏆 ${lbl0} WINS!` : tie ? "TIE BALLGAME" : `🏆 ${lbl1} WINS!`;
    } else if (isChampWin) {
      titleStr = "🏆 LEAGUE CHAMPIONS!";
    }
    FX.text(ctx, titleStr, 480, cy + 46, { size: 44, weight: 900, font: FONT, color: isChampWin ? "#ffd54f" : col, line: INK, width: 7, fit: cw - 48 });
    FX.text(ctx, `FINAL SCORE  ·  ${lbl0} ${sc0}  —  ${sc1} ${lbl1}`, 480, cy + 86, { size: 15, weight: 900, font: FONT, color: "#cbd5e1" });

    // ESPN-Style Inning-by-Inning Line Score Table
    const st = s.stats || {};
    const ir = Array.isArray(st.inningRuns) && st.inningRuns.length >= 2
      ? st.inningRuns
      : [[0, 0, 0, 0, 0], [0, 0, 0, 0, 0]];
    const D = getData();
    const numInns = Math.max(s.maxInnings || D.innings || 5, ir[0].length, ir[1].length);
    const youH = Array.isArray(st.hits) ? (st.hits[0] || 0) : (st.hits || 0);
    const cpuH = Array.isArray(st.hits) ? (st.hits[1] || 0) : (st.cpuHits !== undefined ? st.cpuHits : "—");
    const youHR = Array.isArray(st.hrs) ? (st.hrs[0] || 0) : (st.hrs || 0);
    const cpuHR = Array.isArray(st.hrs) ? (st.hrs[1] || 0) : (st.cpuHrs !== undefined ? st.cpuHrs : "—");

    const tx = cx + 32, ty = cy + 110, tw = cw - 64, th = 126;
    FX.box(ctx, tx, ty, tw, th, 12);
    FX.ink(ctx, "rgba(15, 23, 42, 0.92)", 1.4, "rgba(255,255,255,0.22)");

    ctx.fillStyle = "rgba(255,255,255,0.08)";
    ctx.fillRect(tx + 2, ty + 2, tw - 4, 34);

    const teamColW = 104;
    const totColW = 54;
    const innAreaW = tw - teamColW - totColW * 3 - 14;
    const innColW = innAreaW / numInns;

    FX.text(ctx, "TEAM", tx + 18, ty + 19, { size: 11.5, weight: 900, font: FONT, align: "left", color: "#94a3b8" });
    for (let i = 0; i < numInns; i++) {
      FX.text(ctx, String(i + 1), tx + teamColW + innColW * (i + 0.5), ty + 19, { size: 11.5, weight: 900, font: FONT, color: "#94a3b8" });
    }
    const rX = tx + teamColW + innAreaW + 10;
    ctx.strokeStyle = "rgba(255,255,255,0.22)";
    ctx.beginPath(); ctx.moveTo(rX - 4, ty + 8); ctx.lineTo(rX - 4, ty + th - 8); ctx.stroke();

    FX.text(ctx, "R", rX + totColW * 0.5, ty + 19, { size: 12.5, weight: 900, font: FONT, color: "#ffd54f" });
    FX.text(ctx, "H", rX + totColW * 1.5, ty + 19, { size: 12.5, weight: 900, font: FONT, color: "#e2e8f0" });
    FX.text(ctx, "HR", rX + totColW * 2.5, ty + 19, { size: 12.5, weight: 900, font: FONT, color: "#00e5ff" });

    const rows = [
      { label: lbl0, color: youColors[0], runs: ir[0], totalR: sc0, h: youH, hr: youHR },
      { label: lbl1, color: oppColors[0], runs: ir[1], totalR: sc1, h: cpuH, hr: cpuHR }
    ];
    for (let r = 0; r < 2; r++) {
      const row = rows[r];
      const ry = ty + 38 + r * 43;
      if (r === 1) {
        ctx.strokeStyle = "rgba(255,255,255,0.10)";
        ctx.beginPath(); ctx.moveTo(tx + 8, ry - 2); ctx.lineTo(tx + tw - 8, ry - 2); ctx.stroke();
      }
      FX.box(ctx, tx + 10, ry + 5, 76, 31, 6);
      ctx.fillStyle = row.color; ctx.fill();
      FX.text(ctx, row.label, tx + 48, ry + 21, { size: 13.5, weight: 900, font: FONT, color: "#ffffff", fit: 68 });

      for (let i = 0; i < numInns; i++) {
        const val = row.runs && row.runs[i] !== undefined ? row.runs[i] : "-";
        FX.text(ctx, String(val), tx + teamColW + innColW * (i + 0.5), ry + 21, {
          size: numInns > 7 ? 14 : 16, weight: val > 0 ? 900 : 700, font: FONT, color: val > 0 ? "#ffffff" : "#64748b"
        });
      }
      FX.text(ctx, String(row.totalR), rX + totColW * 0.5, ry + 21, { size: 19, weight: 900, font: FONT, color: "#ffd54f" });
      FX.text(ctx, String(row.h), rX + totColW * 1.5, ry + 21, { size: 16, weight: 900, font: FONT, color: "#f8fafc" });
      FX.text(ctx, String(row.hr), rX + totColW * 2.5, ry + 21, { size: 16, weight: 900, font: FONT, color: "#00e5ff" });
    }

    // Statcast Game Highlights Strip
    const barrels = st.barrels || 0;
    const maxEV = st.maxEV || st.maxExitVelo || 0;
    const longestHR = st.longestHr || st.longestHR || st.bestHR || 0;
    const walks = st.walks !== undefined ? st.walks : (st.bb || 0);
    const ks = st.strikeouts !== undefined ? st.strikeouts : (st.ks || 0);

    const hlY = ty + th + 16;
    const hlTiles = [
      ["BARRELS", String(barrels), "#00e5ff"],
      ["MAX EXIT VELO", maxEV > 0 ? `${Math.round(maxEV)} MPH` : "--", "#ffd54f"],
      ["LONGEST HR", longestHR > 0 ? `${Math.round(longestHR)} FT` : "--", "#ffab40"],
      ["WALKS / Ks", `${walks} BB  /  ${ks} K`, "#93c5fd"]
    ];
    const tileW = (tw - 30) / 4;
    for (let i = 0; i < hlTiles.length; i++) {
      const hx = tx + i * (tileW + 10);
      FX.box(ctx, hx, hlY, tileW, 60, 10);
      FX.ink(ctx, "rgba(255,255,255,0.05)", 1.2, "rgba(255,255,255,0.16)");
      FX.text(ctx, hlTiles[i][0], hx + tileW * 0.5, hlY + 18, { size: 9.8, weight: 900, font: FONT, color: "#94a3b8" });
      FX.text(ctx, hlTiles[i][1], hx + tileW * 0.5, hlY + 41, { size: 17.5, weight: 900, font: FONT, color: hlTiles[i][2], fit: tileW - 14 });
    }

    // Diamond League Match Rewards Banner (when s.mode === "league" && reward)
    let btnY = hlY + 82;
    if (isLeague && reward) {
      const rwY = hlY + 72;
      FX.box(ctx, tx, rwY, tw, 44, 11);
      FX.ink(ctx, FX.fade(ctx, tx, rwY, tx + tw, rwY, ["rgba(42, 28, 4, 0.92)", "rgba(15, 38, 62, 0.92)", "rgba(42, 28, 4, 0.92)"]), 1.5, "#ffd54f");

      const parts = [
        `+${reward.coinsEarned || 0} 🪙 COINS`,
        `+${reward.xpEarned || 0} XP`
      ];
      if (reward.shutoutBonus > 0) parts.push(`SHUTOUT +${reward.shutoutBonus}🪙`);
      if (reward.champBonus > 0) parts.push(`🏆 CHAMP +${reward.champBonus}🪙`);
      FX.text(ctx, `LEAGUE REWARD  ·  ${parts.join("   |   ")}`, 480, rwY + 22.5, {
        size: 13.5, weight: 900, font: FONT, color: "#fef08a", fit: tw - 24
      });
      btnY = rwY + 58;
    }

    // Clickable Action Buttons
    if (isLeague) {
      drawButton(ctx, {
        id: "go_league",
        x: tx, y: btnY, w: 236, h: 48,
        label: "LEAGUE HUB",
        style: "gold",
        hover: hover === "go_league",
        radius: 14, fontSize: 16
      });
      drawButton(ctx, {
        id: "rematch",
        x: tx + 250, y: btnY, w: 204, h: 48,
        label: "NEXT / REMATCH",
        style: "primary",
        hover: hover === "rematch",
        radius: 14, fontSize: 14.5
      });
      drawButton(ctx, {
        id: "go_title",
        x: tx + 468, y: btnY, w: 168, h: 48,
        label: "MAIN MENU",
        style: "glass",
        hover: hover === "go_title",
        radius: 14, fontSize: 15
      });
    } else if (s.isMultiplayer) {
      drawButton(ctx, {
        id: "rematch",
        x: tx, y: btnY, w: 222, h: 48,
        label: "PLAY AGAIN [R]",
        style: "primary",
        hover: hover === "rematch",
        radius: 14, fontSize: 16
      });
      drawButton(ctx, {
        id: "open_setup",
        x: tx + 236, y: btnY, w: 230, h: 48,
        label: "MATCH SETUP",
        style: "secondary",
        hover: hover === "open_setup",
        radius: 14, fontSize: 15
      });
      drawButton(ctx, {
        id: "go_title",
        x: tx + 480, y: btnY, w: 156, h: 48,
        label: "TITLE [T]",
        style: "glass",
        hover: hover === "go_title",
        radius: 14, fontSize: 15
      });
    } else {
      drawButton(ctx, {
        id: "rematch",
        x: tx, y: btnY, w: 222, h: 48,
        label: "PLAY AGAIN [R]",
        style: "primary",
        hover: hover === "rematch",
        radius: 14, fontSize: 16
      });
      drawButton(ctx, {
        id: "play_bp",
        x: tx + 236, y: btnY, w: 230, h: 48,
        label: "BATTING PRACTICE [B]",
        style: "secondary",
        hover: hover === "play_bp",
        radius: 14, fontSize: 15
      });
      drawButton(ctx, {
        id: "go_title",
        x: tx + 480, y: btnY, w: 156, h: 48,
        label: "TITLE [T]",
        style: "glass",
        hover: hover === "go_title",
        radius: 14, fontSize: 15
      });
    }
  }

  // =========================================================================
  // 9. MAIN FRAME RENDER PIPELINE
  // =========================================================================

  function drawBackdrop(ctx, s, ui) {
    const v = FX.view;
    const park = getBallpark(s, ui);
    const parkId = park.id || "slug_city";
    const grassBleed = parkId === "dome" ? "#16a34a" : (parkId === "harbor" ? "#207244" : (parkId === "sandlot" ? "#3e7d2e" : "#2f7f35"));
    const skyBleed = park.skyTop || "#090d24";
    // Generous bleed margins ensure 0.84x outfield snap-zoom never exposes blank edges
    ctx.fillStyle = grassBleed;
    ctx.fillRect(v.x - 360, v.y - 260, v.w + 720, v.h + 520);
    ctx.fillStyle = skyBleed;
    ctx.fillRect(v.x - 360, v.y - 320, v.w + 720, 200 - (v.y - 320));
    ctx.drawImage(FX.layer("park_" + parkId, 1600, 900, (g) => paintPark(g, park)), -320, -150, 1600, 900);
  }

  function render(ctx, view, s, ui) {
    ui = ui || {};
    buttons.length = 0;

    const isCustomizer = Boolean(s._customizer || ui.screen === "customizer");
    const isSetup = ui.screen === "setup";
    const isLeague = ui.screen === "league";
    const isTitle = Boolean(s._title || ui.screen === "title") && !isCustomizer && !isSetup && !isLeague;

    // 0.3s Snap-Zoom Outfield Camera during interactive fieldPlay; smooth return to 1.0 elsewhere!
    if (!isTitle && !isCustomizer && !isSetup && !isLeague && s.status !== "gameOver" && s.phase === "fieldPlay" && s.fieldPlay) {
      const fp = s.fieldPlay;
      const focusX = FX.lerp(480, fp.landX !== undefined ? fp.landX : 480, 0.32);
      const focusY = FX.lerp(300, fp.landY !== undefined ? fp.landY : 280, 0.25);
      FX.setCamera(0.84, focusX, focusY, 11);
    } else {
      FX.setCamera(1.0, 480, 300, 9);
    }

    const v = FX.begin(ctx, SW, SH);
    const t = v.t;

    // 1. Cached per-park ballpark + Live dynamic stadium atmosphere
    drawBackdrop(ctx, s, ui);
    drawLiveStadium(ctx, s, ui, t);

    // Phase 4: Match Setup Screen
    if (isSetup) {
      FX.particles(ctx);
      resetToBaseStage(ctx);
      drawSetup(ctx, s, ui, t);
      drawInputToast(ctx, s, ui);
      FX.post(ctx);
      return;
    }

    // Phase 4: Diamond League Hub Screen
    if (isLeague) {
      resetToBaseStage(ctx);
      drawLeagueHub(ctx, s, ui, t);
      FX.particles(ctx);
      drawInputToast(ctx, s, ui);
      FX.post(ctx);
      return;
    }

    // Phase 3: Team & 9-Player Roster Customizer Screen
    if (isCustomizer) {
      FX.particles(ctx);
      resetToBaseStage(ctx);
      drawCustomizer(ctx, s, ui, t);
      drawInputToast(ctx, s, ui);
      FX.post(ctx);
      return;
    }

    // Title Screen
    if (isTitle) {
      FX.particles(ctx);
      resetToBaseStage(ctx);
      drawTitle(ctx, s, ui, t);
      drawInputToast(ctx, s, ui);
      FX.post(ctx);
      return;
    }

    // Game Over Box Score / Derby Final Screen
    if (s.status === "gameOver") {
      drawDefense(ctx, s, t, ui);
      FX.particles(ctx);
      resetToBaseStage(ctx);
      drawGameOver(ctx, s, ui);
      drawInputToast(ctx, s, ui);
      FX.post(ctx);
      return;
    }

    // Phase 3: Cinematic 1v1 "Charge the Mound" Brawl Arena!
    if (s.phase === "brawl" && s.brawl) {
      drawBrawlWorld(ctx, s, ui, t);
      FX.particles(ctx);
      resetToBaseStage(ctx);
      drawBrawlHud(ctx, s, ui, t);
      drawInputToast(ctx, s, ui);
      FX.post(ctx);
      return;
    }

    // Active Gameplay World Pass
    const D = getData();
    const isBP = s.mode === "bp";
    const isDerby = s.mode === "derby";
    const isPitchingPhase = s.phase === "pitchSelect" || s.phase === "pitchFight" || s.phase === "pitchFlightCpu" || s.phase === "fieldPlay" || s.phase === "fieldWait" || s.phase === "fieldSwing";
    const batting = isBP || isDerby || (s.isMultiplayer ? !isPitchingPhase : s.half === "top");
    const batTeamIdx = (s.half === "bottom" && !isBP && !isDerby) ? 1 : 0;
    const p = s.pitch;
    const frac = p && p.dur ? (p.t / p.dur) : 0;
    const wf = (p && p.windupFrac) || 0.26;
    const swingMode = ui.swingMode || s.swingType || s.swingMode || "contact";
    const youColors = getTeamColors(s, ui);
    const oppColors = getOpponentColors(s, ui);
    const batterColors = batTeamIdx === 0 ? youColors : oppColors;
    const pitcherColors = batTeamIdx === 0 ? oppColors : youColors;
    const batColors = getBatColors(s, ui);
    const roster = getRoster(s, ui);
    const curBatter = s.currentBatter || (roster && Array.isArray(roster.lineup) && roster.lineup[(s.lineupIdx || 0) % roster.lineup.length]) || null;
    const curPitcher = s.currentPitcher || (roster && roster.pitcher) || null;

    // Full 7-man defense & animated baserunners
    drawDefense(ctx, s, t, ui);
    drawBaserunners(ctx, s, t, ui);

    let pitchTargetScreen = null;

    if (batting) {
      // Pitcher delivery on mound (uses rival/opponent colors or P1 colors when P2 bats!)
      drawPitcher(ctx, s.phase === "pitch" ? frac : 0, wf, pitcherColors, s.phase === "pitch");

      // Show 2D Strike Zone + Live PCI / Bunt Bar Reticle during batting
      const showZone = s.phase === "pitch" || s.phase === "idle" || (s.phase === "result" && (s.msgT || 0) > 0.35);
      if (showZone) {
        drawStrikeZoneAndPCI(ctx, s, ui, t);
      }

      // Incoming pitch flight (after windup release)
      if (s.phase === "pitch" && p && frac >= wf) {
        pitchTargetScreen = drawIncomingPitch(ctx, s, p, frac, wf);
      }

      // Batted ball 3D flight
      drawBattedBall(ctx, s, t);

      // Compute articulated batter animation state
      let swingProg = -1;
      if (s.swingT >= 0) {
        if (p && p.dur) {
          swingProg = FX.clamp((p.t - s.swingT) / 0.24, 0, 1);
        } else {
          swingProg = 1;
        }
      }
      const loadProg = (s.phase === "pitch" && s.swingT < 0 && frac > wf * 0.45)
        ? FX.clamp((frac - wf * 0.45) / (0.55 - wf * 0.2), 0, 1)
        : 0;
      const isBatFlip = Boolean(s.phase === "result" && s.lastResult && s.lastResult.batFlip);

      if (isBatFlip) {
        const bfKey = `bf_${s.inning}_${s.time ? s.time.toFixed(1) : 0}`;
        if (look.batFlipKey !== bfKey && !FX.hasKind("bat") && !FX.view.calm) {
          look.batFlipKey = bfKey;
          FX.emit({
            x: PLATE.x - 42, y: PLATE.y - 26,
            vx: -58, vy: -315, g: 560, drag: 0.25,
            rot: -0.9, spin: -11.5, size: 1.05, life: 1.5, kind: "bat"
          });
        }
      }

      drawBatter(ctx, PLATE.x - 54, PLATE.y + 10, {
        colors: batterColors, flip: false, swing: swingProg, load: loadProg,
        swingMode, batFlip: isBatFlip, t,
        num: (curBatter && curBatter.num !== undefined) ? curBatter.num : "7",
        appearance: batTeamIdx === 0 ? getAppearance(curBatter) : null,
        batStyle: batColors
      });
      drawCatcherAndUmpire(
        ctx, s,
        pitchTargetScreen ? pitchTargetScreen.tx : PLATE.x + 14,
        pitchTargetScreen ? pitchTargetScreen.ty : PLATE.y + 38,
        Boolean(pitchTargetScreen)
      );

    } else {
      // Pitching & Fielding POV (Bottom half in 1P/League, or pitchSelect/pitchFight/fieldPlay in 2P Simultaneous!)
      const pf = s.pitchFight;
      const cp = s.cpuPitch || s.pitch;
      const fp = s.fieldPlay;
      const pitcherOpts = curPitcher ? { appearance: batTeamIdx === 1 ? getAppearance(curPitcher) : null, num: curPitcher.num !== undefined ? curPitcher.num : 34 } : { num: 34 };

      // 1. Active Pitcher on the mound
      if (s.phase === "pitchFight" && pf) {
        const pfProg = FX.clamp((pf.t || 0) / Math.max(0.1, pf.dur || 1.1), 0, 1);
        drawPitcher(ctx, pfProg * 0.96, 0.98, pitcherColors, true, pitcherOpts);
      } else if (s.phase === "pitchFlightCpu" && cp) {
        const cpProg = FX.clamp((cp.t || 0) / Math.max(0.15, cp.dur || 0.62), 0, 1);
        drawPitcher(ctx, 0.28 + cpProg * 0.44, 0.26, pitcherColors, true, pitcherOpts);
      } else if (s.phase === "fieldWait") {
        drawPitcher(ctx, FX.clamp((t * 0.9) % 1, 0, 1), 0.28, pitcherColors, true, pitcherOpts);
      } else {
        drawPitcher(ctx, 0, 0.28, pitcherColors, false, pitcherOpts);
      }

      // 2. Strike Zone Aiming / Cursor-Fight / Pitch Flight to Batter
      if (s.phase === "pitchSelect") {
        drawPitchSelectOverlay(ctx, s, ui, t);
      } else if (s.phase === "pitchFight") {
        drawPitchFightOverlay(ctx, s, ui, t);
      } else if (s.phase === "pitchFlightCpu" && cp) {
        drawStrikeZoneBox(ctx, 0.72);
        pitchTargetScreen = drawCpuPitchFlight(ctx, s, cp, t);
      }

      // 3. Interactive FieldPlay World Visuals
      if (s.phase === "fieldPlay" && fp) {
        drawFieldPlayWorld(ctx, s, ui, t);
      } else if (s.phase === "result" && s.hitBall) {
        drawBattedBall(ctx, s, t);
      }

      // 4. Opposing Batter (uses Rival colors in League or active batter team colors in 2P!)
      let cpuSwing = -1, cpuLoad = 0;
      if (s.phase === "pitchFight" && pf) {
        cpuLoad = FX.clamp((pf.t || 0) / Math.max(0.1, pf.dur || 1.1), 0, 1) * 0.65;
      } else if (s.phase === "pitchFlightCpu" && cp) {
        const cpProg = FX.clamp((cp.t || 0) / Math.max(0.15, cp.dur || 0.62), 0, 1);
        if (cp.cpuSwung || (cp.cpuSwingT !== undefined && cp.cpuSwingT >= 0)) {
          const st = cp.cpuSwingT !== undefined && cp.cpuSwingT >= 0 ? cp.cpuSwingT : (cp.dur || 0.62) * 0.72;
          cpuSwing = FX.clamp(((cp.t || 0) - st) / 0.22, 0, 1);
        } else {
          cpuLoad = FX.clamp(0.45 + cpProg * 0.55, 0, 1);
        }
      } else if (s.phase === "fieldPlay" || s.phase === "fieldSwing" || s.phase === "result") {
        cpuSwing = 1;
      } else if (s.phase === "fieldWait") {
        cpuLoad = 0.5;
      }

      const batterLeftBox = s.phase === "fieldPlay" && fp && (fp.runnerProgress || 0) > 0.08;
      if (!batterLeftBox) {
        drawBatter(ctx, PLATE.x + 54, PLATE.y + 10, {
          colors: batterColors, flip: true, swing: cpuSwing, load: cpuLoad,
          swingMode: "contact", batFlip: false, t, num: "24"
        });
      }

      drawCatcherAndUmpire(
        ctx, s,
        pitchTargetScreen ? pitchTargetScreen.tx : PLATE.x - 10,
        pitchTargetScreen ? pitchTargetScreen.ty : PLATE.y + 38,
        Boolean(pitchTargetScreen)
      );

      if (s.phase === "fieldSwing") {
        const q = FX.clamp((s.fieldT || 0) / (s.fieldDur || 1.5), 0, 1);
        const gx = FX.lerp(PLATE.x, GLOVE.x + 12, q);
        const gy = FX.lerp(PLATE.y - 20, GLOVE.y + 42, q);
        const z = Math.sin(q * Math.PI) * 145;
        drawBaseball(ctx, gx, gy - z, 9 - q * 4.2, t * 20, [[gx - (GLOVE.x - PLATE.x) * 0.05, gy - z + 14], [gx, gy - z]], "#ffe082", gy);
      }
    }

    // Phase 4: 2P Pass-and-Play Handoff Modal Overlay
    if (s.phase === "handoff" && s.handoff) {
      FX.particles(ctx);
      resetToBaseStage(ctx);
      drawScorebug(ctx, s, ui);
      drawHandoffOverlay(ctx, s, ui, t);
      drawInputToast(ctx, s, ui);
      FX.post(ctx);
      return;
    }

    // Phase 3: Between-Inning Dugout Buff Minigame Overlay
    if (s.phase === "dugoutGame" && s.dugoutGame) {
      resetToBaseStage(ctx);
      drawScorebug(ctx, s, ui);
      drawDugoutMinigame(ctx, s, ui, t);
      FX.particles(ctx);
      drawInputToast(ctx, s, ui);
      FX.post(ctx);
      return;
    }

    // World-space VFX particles
    FX.particles(ctx);

    // 2. Unshaken Broadcast HUD & Interactive Controls Pass
    resetToBaseStage(ctx);

    if (batting && s.phase === "pitch" && p) {
      const szFrac = (D.swing && D.swing.strikeZone) || 0.86;
      const wGood = (D.swing && D.swing.windowGood) || 0.115;
      const wBarrel = (D.swing && (D.swing.windowBarrel || D.swing.windowPerfect)) || 0.036;
      const mph = p.mph || (p.type && p.type.mph);
      const pLbl = ((p.type && p.type.label) || "PITCH").toUpperCase() + (mph ? `  ·  ${Math.round(mph)} MPH` : "");
      const marks = [[frac, "#ffffff", 6.5]];
      if (s.swingT >= 0 && p.dur) marks.push([s.swingT / p.dur, "#ff6a55", 5.5]);
      const hint = isDerby
        ? "HR DERBY · RMB / SHIFT: Power Bombs · 3 HRs = FIREBALL 2X!"
        : (swingMode === "bunt"
          ? "BUNT STANCE — Aim Bar at Ball  ·  SPACE / CLICK to Lay Down Bunt!"
          : "LMB / SPACE: Contact  ·  RMB / SHIFT: Power  ·  B: Bunt");
      drawTimingBar(
        ctx, frac,
        [szFrac - wGood, szFrac + wGood],
        [szFrac - wBarrel, szFrac + wBarrel],
        marks,
        pLbl,
        hint
      );
    } else if (!batting && s.phase === "pitchSelect") {
      drawPitchArsenalBar(ctx, s, ui);
    } else if (!batting && s.phase === "pitchFight") {
      drawPitchFightHud(ctx, s, ui, t);
    } else if (!batting && s.phase === "fieldPlay") {
      drawFieldPlayHud(ctx, s, ui, t);
    } else if (!batting && s.phase === "fieldSwing") {
      drawTimingBar(
        ctx, s.fieldMarker || 0,
        [0.36, 0.64],
        [0.46, 0.54],
        [[s.fieldMarker || 0, "#ff5252", 7.5]],
        "FIELDING CATCH TIMING",
        "SPACE / CLICK when marker hits the center zone!"
      );
    } else if (!batting && s.phase === "fieldWait") {
      FX.box(ctx, 376, 548, 208, 34, 17);
      FX.ink(ctx, "rgba(8, 14, 28, 0.85)", 1.4, "rgba(255,255,255,0.22)");
      FX.text(ctx, `${getTeamLabel(s, 1)} AT BAT…`, 480, 565.5, { size: 15, weight: 900, font: FONT, color: "#f1f5f9" });
    }

    if (!isDerby) drawStealButton(ctx, s, ui, t);
    drawScorebug(ctx, s, ui);
    drawTopRightControls(ctx, s, ui);
    drawHeckles(ctx, ui);
    drawResultBanner(ctx, s);
    drawInputToast(ctx, s, ui);

    // 3. Full-screen Post Pass (impact flashes + subtle stadium lighting vignette)
    FX.post(ctx);
  }

  root.GF_RENDER = { init, render, toStage, hitButton };
})(typeof window !== "undefined" ? window : globalThis);
