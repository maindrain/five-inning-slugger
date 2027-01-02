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
  const PLATE = { x: 480, y: 500 };
  const MOUND = { x: 480, y: 368 };
  const BASES = [[668, 396], [480, 304], [292, 396]]; // 1B, 2B, 3B
  const SZ = { cx: 480, cy: 458, w: 112, h: 120 };    // 2D strike zone over plate
  const GLOVE = { x: 630, y: 242 };
  const FONT = "'Trebuchet MS','Segoe UI',system-ui,sans-serif";
  const INK = "#080d1a";
  const PAL = {
    navyDark: "#091124",
    navyMid: "#101c38",
    navyLit: "#1b2d56",
    duskPlum: "#5e2744",
    duskCoral: "#c85a38",
    duskGold: "#f5a142",
    goldCream: "#fffbeb",
    goldBright: "#fde047",
    goldMid: "#f59e0b",
    goldDeep: "#9a5a08",
    cyanNeon: "#00e5ff",
    cyanRim: "#38bdf8",
    flameHot: "#fb923c",
    flameMid: "#f97316",
    flameRed: "#dc2626"
  };

  // Safe browser-only preloader for Retro-Modern brand artwork, 12 portraits, 40 transparent Nano Banana sprites & 3 dugout minigame assets (zero DOM crash in Node!)
  const PORTRAIT_IDS = ["b0", "b1", "b2", "b3", "b4", "b5", "b6", "b7", "b8", "p0", "p1", "p2"];
  const SPRITE_KEYS = [
    "batter_you_0", "batter_you_1", "batter_you_2", "batter_you_3",
    "batter_cpu_0", "batter_cpu_1", "batter_cpu_2", "batter_cpu_3",
    "pitcher_you_0", "pitcher_you_1", "pitcher_you_2", "pitcher_you_3",
    "pitcher_cpu_0", "pitcher_cpu_1", "pitcher_cpu_2", "pitcher_cpu_3",
    "fielder_you_0", "fielder_you_1", "fielder_you_2", "fielder_you_3",
    "fielder_cpu_0", "fielder_cpu_1", "fielder_cpu_2", "fielder_cpu_3",
    "runner_you_0", "runner_you_1",
    "runner_cpu_0", "runner_cpu_1",
    "brawl_you_0", "brawl_you_1", "brawl_you_2", "brawl_you_3", "brawl_you_4",
    "brawl_cpu_0", "brawl_cpu_1", "brawl_cpu_2", "brawl_cpu_3", "brawl_cpu_4",
    "catcher", "umpire"
  ];
  const MINIGAME_FILES = {
    dugout_bg: "assets/minigames/dugout_bg.jpg",
    gum_batter_blow: "assets/minigames/gum_batter_blow.png",
    gum_batter_splat: "assets/minigames/gum_batter_splat.png"
  };
  const ASSETS = {
    cover: null, coverReady: false,
    icon: null, iconReady: false,
    portraits: Object.create(null),
    portraitsReady: Object.create(null),
    sprites: Object.create(null),
    spritesReady: Object.create(null),
    minigames: Object.create(null),
    minigamesReady: Object.create(null)
  };
  if (typeof Image !== "undefined") {
    try {
      const cov = new Image();
      cov.onload = () => { ASSETS.coverReady = true; };
      cov.src = "assets/cover.jpg";
      ASSETS.cover = cov;
      const ic = new Image();
      ic.onload = () => { ASSETS.iconReady = true; };
      ic.src = "assets/icon.png";
      ASSETS.icon = ic;
      for (let i = 0; i < PORTRAIT_IDS.length; i++) {
        const pid = PORTRAIT_IDS[i];
        const im = new Image();
        im.onload = () => { ASSETS.portraitsReady[pid] = true; };
        im.src = "assets/players/" + pid + ".jpg";
        ASSETS.portraits[pid] = im;
      }
      for (let i = 0; i < SPRITE_KEYS.length; i++) {
        const sk = SPRITE_KEYS[i];
        const simg = new Image();
        simg.onload = () => { ASSETS.spritesReady[sk] = true; };
        simg.src = "assets/sprites/" + sk + ".png";
        ASSETS.sprites[sk] = simg;
      }
      const mgKeys = Object.keys(MINIGAME_FILES);
      for (let i = 0; i < mgKeys.length; i++) {
        const mk = mgKeys[i];
        const mimg = new Image();
        mimg.onload = () => { ASSETS.minigamesReady[mk] = true; };
        mimg.src = MINIGAME_FILES[mk];
        ASSETS.minigames[mk] = mimg;
      }
    } catch (_) {}
  }

  /** Returns the loaded transparent Nano Banana sprite Image if ready, else null (clean fallback in Node/preload). */
  function getSprite(key) {
    if (!key || !ASSETS.sprites) return null;
    const img = ASSETS.sprites[key];
    if (img && (ASSETS.spritesReady[key] || img.complete) && img.naturalWidth > 0) {
      return img;
    }
    return null;
  }

  /** Returns the loaded Retro-Modern dugout minigame asset Image if ready, else null (Node-safe). */
  function getMinigameAsset(key) {
    if (!key || !ASSETS.minigames) return null;
    const img = ASSETS.minigames[key];
    if (img && (ASSETS.minigamesReady[key] || img.complete) && img.naturalWidth > 0) {
      return img;
    }
    return null;
  }

  /** Draws a sprite scaled cleanly to `targetH` anchored at fractional (anchorX, anchorY) around local (0, 0). */
  function drawSpriteAnchored(ctx, img, targetH, anchorX, anchorY) {
    const ax = anchorX === undefined ? 0.5 : anchorX;
    const ay = anchorY === undefined ? 1.0 : anchorY;
    const h = targetH;
    const w = h * (img.naturalWidth / Math.max(1, img.naturalHeight));
    ctx.drawImage(img, -w * ax, -h * ay, w, h);
    return { w, h };
  }

  const YOU = ["#1d63dc", "#f1f5f9", "#0e3b8c", "#60a5fa"]; // shirt, pants, cap, accent
  const CPU = ["#d62839", "#f1f5f9", "#8c1320", "#ff758f"];

  /** Identifies whether a jersey palette (or explicit side tag) belongs to the Crimson CPU/opponent squad. */
  function isCpuTeam(colors, side) {
    if (side === "cpu") return true;
    if (side === "you") return false;
    if (!colors || !colors[0]) return false;
    const c0 = String(colors[0]).toLowerCase();
    return c0 === CPU[0].toLowerCase() || c0 === "#d62839" || c0 === "#dc2626" || c0 === "#b91c1c" || c0 === "#e11d48";
  }

  const FIELDERS = [
    { role: "1B", x: 636, y: 342, s: 0.86 },
    { role: "2B", x: 568, y: 298, s: 0.77 },
    { role: "SS", x: 392, y: 298, s: 0.77 },
    { role: "3B", x: 324, y: 342, s: 0.86 },
    { role: "LF", x: 228, y: 226, s: 0.66 },
    { role: "CF", x: 480, y: 194, s: 0.62 },
    { role: "RF", x: 732, y: 226, s: 0.66 }
  ];

  /** Authentic faceted 5-segment MLB ballpark outfield wall matching sim.js: flat CF under Batter's Eye + angular power alleys & foul corners. */
  function wallYAt(x) {
    const d = Math.abs(x - 480);
    if (d <= 95) return 174;                                // Flat dead-CF wall under Batter's Eye
    if (d <= 255) return 174 + ((d - 95) / 160) * 12;       // Power-alley angular facet (174 -> 186)
    return 186 + Math.min(1.5, (d - 255) / 225) * 24;       // Foul-corner facet (186 -> 210 at x=0/960)
  }

  /** Facet angle (radians) of the 5-segment MLB outfield wall at x for aligning billboards & distance plaques. */
  function wallAngleAt(x) {
    const d = Math.abs(x - 480);
    const sgn = x < 480 ? -1 : 1;
    if (d <= 95) return 0;
    if (d <= 255) return Math.atan(sgn * (12 / 160));
    return Math.atan(sgn * (24 / 225));
  }

  const WALL_KNOTS = [-320, -112.5, 0, 34, 225, 385, 575, 735, 926, 960, 1072.5, 1280];

  /** Returns sorted architectural facet x-vertices spanning [x0, x1] so straight MLB wall segments stay razor sharp. */
  function wallVertices(x0, x1) {
    const pts = [x0];
    for (let i = 0; i < WALL_KNOTS.length; i++) {
      const kx = WALL_KNOTS[i];
      if (kx > x0 + 0.5 && kx < x1 - 0.5) pts.push(kx);
    }
    pts.push(x1);
    return pts;
  }

  /** Traces a razor-crisp straight-faceted polygon band following wallYAt(x) between topOff and botOff across [x0, x1]. */
  function traceWallBand(ctx, x0, x1, step, topOff, botOff) {
    const xs = wallVertices(x0, x1);
    ctx.beginPath();
    for (let i = 0; i < xs.length; i++) {
      const x = xs[i];
      const y = wallYAt(x) + topOff;
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    for (let i = xs.length - 1; i >= 0; i--) {
      const x = xs[i];
      ctx.lineTo(x, wallYAt(x) + botOff);
    }
    ctx.closePath();
  }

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
    defDiveKey: null,
    laserKey: null,
    catcherGx: PLATE.x + 6,
    catcherGy: 0,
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

  const DEFAULT_HAIR_BY_IDX = ["fade", "spiky", "dreads", "flow", "braids", "curls", "pompadour", "buzz", "surfer"];
  const DEFAULT_JEWELRY_BY_IDX = ["gold_chain", "studs_chain", "gold_chain", "iced_chain", "rope_chain", "none", "gold_chain", "none", "iced_chain"];
  const DEFAULT_EYEWEAR_BY_IDX = ["cyan_shades", "none", "aviators", "eyeblack", "gold_visor", "clear_glasses", "rose_shades", "none", "eyeblack"];

  function getPortraitId(entity, fallbackPrefix) {
    const pref = fallbackPrefix === "p" ? "p" : "b";
    if (entity && typeof entity.portrait === "string" && entity.portrait.trim()) {
      return entity.portrait.trim();
    }
    const maxCount = pref === "p" ? 3 : 9;
    const rawId = entity && Number.isFinite(Number(entity.id)) ? Math.abs(Math.round(Number(entity.id))) : 0;
    return pref + (rawId % maxCount);
  }

  function getAppearance(entity) {
    if (!entity || typeof entity !== "object") return null;
    const src = (entity.appearance && typeof entity.appearance === "object") ? entity.appearance : entity;
    const idx = Number.isFinite(Number(entity.id)) ? Math.abs(Math.round(Number(entity.id))) % 9 : 0;
    const rawEye = String(src.eyewear || entity.eyewear || "").toLowerCase();
    const rawHair = String(src.hairStyle || entity.hairStyle || "").toLowerCase();
    const rawJewel = String(src.jewelry || entity.jewelry || "").toLowerCase();
    return {
      skin: src.skin !== undefined ? src.skin : (entity.skin !== undefined ? entity.skin : 1),
      hairStyle: rawHair || DEFAULT_HAIR_BY_IDX[idx] || "fade",
      facialHair: String(src.facialHair || entity.facialHair || "none").toLowerCase(),
      eyewear: rawEye || DEFAULT_EYEWEAR_BY_IDX[idx] || "none",
      jewelry: rawJewel || DEFAULT_JEWELRY_BY_IDX[idx] || "none",
      stance: String(src.stance || entity.stance || "balanced").toLowerCase(),
      portrait: entity.portrait || null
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

  /** Grounding 3D directional stadium-light elliptical shadow (offset slightly lower-right from overhead floodlights). */
  function drawPlayerShadow(ctx, x, y, rx, ry, alpha) {
    const a = alpha === undefined ? 0.36 : alpha;
    ctx.save();
    ctx.fillStyle = `rgba(4, 8, 18, ${(a * 0.45).toFixed(3)})`;
    ctx.beginPath();
    ctx.ellipse(x + rx * 0.22, y + ry * 0.28, rx * 1.18, ry * 1.12, 0.12, 0, FX.TAU);
    ctx.fill();
    ctx.fillStyle = `rgba(3, 6, 15, ${a.toFixed(3)})`;
    ctx.beginPath();
    ctx.ellipse(x + rx * 0.10, y + ry * 0.10, rx * 0.88, ry * 0.82, 0.08, 0, FX.TAU);
    ctx.fill();
    ctx.restore();
  }

  /**
   * Renders stylized retro-modern hairstyles peeking cleanly out from under the helmet or cap rim.
   * Drawn BEFORE the cap/helmet dome so locs, curls, flow, braids & spiky tufts tuck naturally beneath.
   */
  function drawHairUnderCap(ctx, cx, cy, r, appearance, facingDir) {
    if (!appearance) return;
    const hs = String(appearance.hairStyle || "fade").toLowerCase();
    const dir = facingDir || 0;
    const hairDark = (hs === "surfer" || hs === "flow") ? "#5c3b1e" : "#1c130e";
    const hairHi = (hs === "surfer" || hs === "flow") ? "#a1723a" : "#3a291f";

    ctx.save();
    if (hs === "dreads") {
      // Flowing chunky locs peeking out back & nape of helmet (matching b2.jpg!)
      const locs = dir === 0
        ? [[-0.95, 0.15, -1.25, 0.95], [-0.72, 0.30, -0.98, 1.15], [0.95, 0.15, 1.25, 0.95], [0.72, 0.30, 0.98, 1.15]]
        : [[-0.65, -0.05, -1.45, 0.62], [-0.55, 0.16, -1.38, 0.95], [-0.38, 0.34, -1.08, 1.18], [-0.15, 0.42, -0.68, 1.24]];
      for (let i = 0; i < locs.length; i++) {
        const [x0, y0, x1, y1] = locs[i];
        ctx.strokeStyle = INK;
        ctx.lineWidth = Math.max(2.6, r * 0.36);
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(cx + x0 * r, cy + y0 * r);
        ctx.quadraticCurveTo(cx + ((x0 + x1) * 0.5 - 0.12) * r, cy + ((y0 + y1) * 0.5 + 0.12) * r, cx + x1 * r, cy + y1 * r);
        ctx.stroke();
        ctx.strokeStyle = i % 2 === 0 ? hairDark : hairHi;
        ctx.lineWidth = Math.max(1.4, r * 0.21);
        ctx.stroke();
      }
    } else if (hs === "flow" || hs === "surfer") {
      // Layered wavy athletic back flow billowing past the collar
      ctx.beginPath();
      if (dir === 0) {
        ctx.moveTo(cx - r * 0.95, cy - r * 0.08);
        ctx.quadraticCurveTo(cx - r * 1.38, cy + r * 0.48, cx - r * 0.86, cy + r * 1.02);
        ctx.quadraticCurveTo(cx - r * 0.55, cy + r * 0.65, cx - r * 0.62, cy + r * 0.12);
        ctx.moveTo(cx + r * 0.95, cy - r * 0.08);
        ctx.quadraticCurveTo(cx + r * 1.38, cy + r * 0.48, cx + r * 0.86, cy + r * 1.02);
        ctx.quadraticCurveTo(cx + r * 0.55, cy + r * 0.65, cx + r * 0.62, cy + r * 0.12);
      } else {
        ctx.moveTo(cx - r * 0.55, cy - r * 0.22);
        ctx.quadraticCurveTo(cx - r * 1.48, cy + r * 0.22, cx - r * 1.34, cy + r * 0.92);
        ctx.quadraticCurveTo(cx - r * 0.92, cy + r * 1.18, cx - r * 0.42, cy + r * 0.86);
        ctx.quadraticCurveTo(cx - r * 0.22, cy + r * 0.42, cx - r * 0.55, cy - r * 0.22);
      }
      ctx.closePath();
      FX.ink(ctx, hairDark, Math.max(1.2, r * 0.13), INK);
      ctx.strokeStyle = hairHi;
      ctx.lineWidth = Math.max(1.0, r * 0.11);
      ctx.beginPath();
      ctx.moveTo(cx - r * 0.72, cy + r * 0.20);
      ctx.quadraticCurveTo(cx - r * 1.12, cy + r * 0.52, cx - r * 1.02, cy + r * 0.84);
      ctx.stroke();
    } else if (hs === "braids") {
      // Crisp hanging cornrow tails with golden cuff beads
      const cols = dir === 0 ? [-0.95, -0.76, 0.76, 0.95] : [-1.18, -0.92, -0.66];
      for (let i = 0; i < cols.length; i++) {
        const bx = cx + cols[i] * r;
        const topY = cy + r * 0.08;
        const botY = cy + r * (1.02 + (i % 2) * 0.16);
        ctx.strokeStyle = INK; ctx.lineWidth = Math.max(2.2, r * 0.28);
        ctx.beginPath(); ctx.moveTo(bx + (dir ? r * 0.28 : 0), topY); ctx.lineTo(bx, botY); ctx.stroke();
        ctx.strokeStyle = hairDark; ctx.lineWidth = Math.max(1.2, r * 0.16);
        ctx.stroke();
        FX.disc(ctx, bx, botY, Math.max(1.2, r * 0.13));
        ctx.fillStyle = PAL.goldBright; ctx.fill();
      }
    } else if (hs === "curls") {
      // Fluffy comic curls puffing out around nape/temples + crisp athletic headband
      const puffs = dir === 0
        ? [[-0.95, -0.10], [-1.02, 0.24], [-0.82, 0.52], [0.95, -0.10], [1.02, 0.24], [0.82, 0.52]]
        : [[-0.86, -0.12], [-1.05, 0.18], [-0.96, 0.52], [-0.66, 0.74], [0.46, -0.34]];
      for (let i = 0; i < puffs.length; i++) {
        FX.disc(ctx, cx + puffs[i][0] * r, cy + puffs[i][1] * r, r * 0.34);
        FX.ink(ctx, i % 2 === 0 ? hairDark : hairHi, Math.max(1.1, r * 0.11), INK);
      }
      // White/cyan headband peeking under helmet rim
      ctx.strokeStyle = "#f8fafc";
      ctx.lineWidth = Math.max(1.4, r * 0.16);
      ctx.beginPath();
      ctx.moveTo(cx - r * 0.85, cy - r * 0.30);
      ctx.quadraticCurveTo(cx, cy - r * 0.42, cx + r * 0.85, cy - r * 0.28);
      ctx.stroke();
    } else if (hs === "spiky" || hs === "pompadour") {
      // Stylized front tuft & tapered sideburn peeking under brim
      if (dir !== 0) {
        FX.poly(ctx, [
          cx + r * 0.48, cy - r * 0.36,
          cx + r * 1.12, cy - r * 0.52,
          cx + r * 0.86, cy - r * 0.20,
          cx + r * 1.06, cy - r * 0.22,
          cx + r * 0.56, cy - r * 0.08
        ]);
        FX.ink(ctx, hairDark, Math.max(1.0, r * 0.10), INK);
      }
      ctx.fillStyle = hairDark;
      ctx.fillRect(cx - r * 0.78, cy - r * 0.24, r * 0.34, r * 0.56);
    } else {
      // Clean fade / buzz: subtle crisp tapered temple fade shadow
      ctx.fillStyle = "rgba(24, 16, 12, 0.36)";
      if (dir === 0) {
        ctx.fillRect(cx - r * 0.94, cy - r * 0.26, r * 0.22, r * 0.48);
        ctx.fillRect(cx + r * 0.72, cy - r * 0.26, r * 0.22, r * 0.48);
      } else {
        ctx.fillRect(cx - r * 0.84, cy - r * 0.26, r * 0.42, r * 0.52);
      }
    }
    ctx.restore();
  }

  /**
   * Renders stylized chains & diamond studs across the player's jersey collar (matching b0.jpg & b2.jpg!).
   */
  function drawPlayerJewelry(ctx, cx, cy, halfW, appearance, t, earX, earY) {
    if (!appearance) return;
    const jw = String(appearance.jewelry || "none").toLowerCase();
    if (!jw || jw === "none") return;

    ctx.save();
    const isIced = jw === "iced_chain";
    const isRope = jw === "rope_chain";
    const chainCol = isIced ? "#e2e8f0" : PAL.goldBright;
    const chainHi = isIced ? "#ffffff" : PAL.goldCream;
    const drop = Math.max(6.5, halfW * 0.72);

    // Chunky Cuban-link / rope chain U-curve draped across upper chest
    ctx.lineCap = "round";
    ctx.strokeStyle = INK;
    ctx.lineWidth = Math.max(3.2, halfW * 0.34);
    ctx.beginPath();
    ctx.moveTo(cx - halfW * 0.62, cy);
    ctx.quadraticCurveTo(cx, cy + drop * 1.45, cx + halfW * 0.62, cy);
    ctx.stroke();

    ctx.strokeStyle = chainCol;
    ctx.lineWidth = Math.max(1.8, halfW * 0.20);
    ctx.stroke();

    // Individual gleaming Cuban links along the curve
    const linkCount = isRope ? 7 : 6;
    for (let i = 1; i < linkCount; i++) {
      const u = i / linkCount;
      const lx = FX.lerp(cx - halfW * 0.58, cx + halfW * 0.58, u);
      const ly = cy + Math.sin(u * Math.PI) * drop * 0.78;
      FX.disc(ctx, lx, ly, Math.max(1.0, halfW * 0.08));
      ctx.fillStyle = i % 2 === 0 ? chainHi : (isIced ? "#38bdf8" : PAL.goldMid);
      ctx.fill();
    }

    // Pendant on rope_chain or diamond sparkle on iced_chain
    if (isRope) {
      FX.poly(ctx, [cx, cy + drop * 0.78, cx + 2.6, cy + drop * 1.06, cx, cy + drop * 1.32, cx - 2.6, cy + drop * 1.06]);
      FX.ink(ctx, PAL.goldBright, 1.0, INK);
    } else if (isIced && FX.comicStar && !FX.view.calm) {
      const gl = 0.65 + 0.35 * Math.sin((t || 0) * 6.5);
      FX.comicStar(ctx, cx + halfW * 0.16, cy + drop * 0.72, 3.6 * gl, "#e0f7fa");
    }

    // Glittering diamond ear stud star on studs_chain!
    if (jw === "studs_chain" && earX !== undefined && earY !== undefined && FX.comicStar) {
      const gl = FX.view.calm ? 0.85 : (0.7 + 0.3 * Math.sin((t || 0) * 7.2));
      FX.comicStar(ctx, earX, earY, 4.0 * gl, "#ffffff");
    }
    ctx.restore();
  }

  /**
   * Renders expressive human cartoon face features, facial hair & all eyewear styles
   * (matching Nano Banana portraits b0.jpg & b2.jpg!) onto a head at (cx, cy) radius r.
   * facingDir: 0 = front-facing (pitcher), +1 = 3/4 profile facing right (batter/brawler).
   */
  function drawFacialDetails(ctx, cx, cy, r, appearance, facingDir) {
    if (!appearance) return;
    const hair = String(appearance.facialHair || "none").toLowerCase();
    const eye = String(appearance.eyewear || "none").toLowerCase();
    const dir = facingDir || 0;
    const fx = cx + dir * r * 0.28;
    const eyeY = cy - r * 0.12;
    const mouthY = cy + r * 0.38;

    ctx.save();
    // 0. Subtle human ear & confident expression (eyes/eyebrows/smile when no opaque shades cover eyes)
    if (dir !== 0) {
      FX.disc(ctx, cx - r * 0.76, cy + r * 0.06, r * 0.22, r * 0.28);
      FX.ink(ctx, getSkinColor(appearance.skin), Math.max(1.0, r * 0.11), INK);
    }
    const opaqueShades = eye === "shades" || eye === "cyan_shades" || eye === "aviators" || eye === "gold_visor" || eye === "round_shades" || eye === "rose_shades";
    if (!opaqueShades) {
      ctx.fillStyle = "#0b1120";
      if (dir === 0) {
        FX.disc(ctx, cx - r * 0.32, eyeY, Math.max(1.1, r * 0.12)); ctx.fill();
        FX.disc(ctx, cx + r * 0.32, eyeY, Math.max(1.1, r * 0.12)); ctx.fill();
        // Confident brow line
        ctx.strokeStyle = "#1c130e"; ctx.lineWidth = Math.max(1.1, r * 0.12);
        ctx.beginPath();
        ctx.moveTo(cx - r * 0.50, eyeY - r * 0.20); ctx.lineTo(cx - r * 0.14, eyeY - r * 0.14);
        ctx.moveTo(cx + r * 0.50, eyeY - r * 0.20); ctx.lineTo(cx + r * 0.14, eyeY - r * 0.14);
        ctx.stroke();
      } else {
        FX.disc(ctx, fx + r * 0.08, eyeY, Math.max(1.1, r * 0.12)); ctx.fill();
        FX.disc(ctx, fx + r * 0.52, eyeY, Math.max(1.0, r * 0.11)); ctx.fill();
        ctx.strokeStyle = "#1c130e"; ctx.lineWidth = Math.max(1.1, r * 0.12);
        ctx.beginPath();
        ctx.moveTo(fx - r * 0.06, eyeY - r * 0.22); ctx.lineTo(fx + r * 0.22, eyeY - r * 0.16);
        ctx.moveTo(fx + r * 0.38, eyeY - r * 0.18); ctx.lineTo(fx + r * 0.64, eyeY - r * 0.20);
        ctx.stroke();
      }
    }
    // Crisp confident comic grin/mouth when not fully covered by beard
    if (hair !== "beard") {
      ctx.strokeStyle = "#261610";
      ctx.lineWidth = Math.max(1.0, r * 0.11);
      ctx.beginPath();
      if (dir === 0) {
        ctx.moveTo(cx - r * 0.26, mouthY);
        ctx.quadraticCurveTo(cx, mouthY + r * 0.12, cx + r * 0.26, mouthY - r * 0.03);
      } else {
        ctx.moveTo(fx + r * 0.02, mouthY + r * 0.02);
        ctx.quadraticCurveTo(fx + r * 0.26, mouthY + r * 0.12, fx + r * 0.50, mouthY - r * 0.04);
      }
      ctx.stroke();
    }

    // 1. Facial Hair (rendered cleanly over lower jaw/mouth)
    if (hair === "beard") {
      ctx.fillStyle = "#1f1510";
      ctx.strokeStyle = INK;
      ctx.lineWidth = Math.max(0.9, r * 0.09);
      ctx.beginPath();
      if (dir === 0) {
        ctx.arc(cx, cy + r * 0.12, r * 0.96, 0.10, Math.PI - 0.10);
        ctx.quadraticCurveTo(cx, cy + r * 0.44, cx + r * 0.94, cy + r * 0.22);
      } else {
        ctx.moveTo(cx - r * 0.24, cy + r * 0.08);
        ctx.quadraticCurveTo(cx + r * 0.28, cy + r * 0.30, cx + r * 0.94, cy + r * 0.14);
        ctx.quadraticCurveTo(cx + r * 1.04, cy + r * 0.98, cx + r * 0.22, cy + r * 1.08);
        ctx.quadraticCurveTo(cx - r * 0.36, cy + r * 0.88, cx - r * 0.24, cy + r * 0.08);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // Subtle mouth highlight inside beard (b2.jpg style)
      ctx.strokeStyle = "#4b3428";
      ctx.lineWidth = Math.max(0.9, r * 0.09);
      ctx.beginPath();
      ctx.moveTo(dir === 0 ? cx - r * 0.22 : fx + r * 0.06, mouthY + r * 0.04);
      ctx.lineTo(dir === 0 ? cx + r * 0.22 : fx + r * 0.44, mouthY + r * 0.04);
      ctx.stroke();
    } else if (hair === "goatee") {
      ctx.fillStyle = "#221610";
      ctx.strokeStyle = INK;
      ctx.lineWidth = Math.max(0.8, r * 0.08);
      if (dir === 0) {
        FX.disc(ctx, cx, mouthY + r * 0.26, r * 0.35, r * 0.40);
        ctx.fill(); ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(cx - r * 0.34, mouthY - r * 0.04);
        ctx.quadraticCurveTo(cx, mouthY - r * 0.18, cx + r * 0.34, mouthY - r * 0.04);
        ctx.lineWidth = Math.max(1.4, r * 0.16);
        ctx.strokeStyle = "#221610";
        ctx.stroke();
      } else {
        ctx.beginPath();
        ctx.moveTo(fx - r * 0.08, mouthY - r * 0.04);
        ctx.quadraticCurveTo(fx + r * 0.28, mouthY - r * 0.16, fx + r * 0.56, mouthY + r * 0.02);
        ctx.quadraticCurveTo(fx + r * 0.54, cy + r * 0.98, fx + r * 0.12, cy + r * 0.98);
        ctx.quadraticCurveTo(fx - r * 0.16, cy + r * 0.72, fx - r * 0.08, mouthY - r * 0.04);
        ctx.closePath();
        ctx.fill(); ctx.stroke();
      }
    } else if (hair === "mustache") {
      ctx.strokeStyle = "#221610";
      ctx.lineCap = "round";
      ctx.lineWidth = Math.max(1.6, r * 0.22);
      ctx.beginPath();
      if (dir === 0) {
        ctx.moveTo(cx - r * 0.48, mouthY + r * 0.04);
        ctx.quadraticCurveTo(cx - r * 0.20, mouthY - r * 0.16, cx, mouthY - r * 0.02);
        ctx.quadraticCurveTo(cx + r * 0.20, mouthY - r * 0.16, cx + r * 0.48, mouthY + r * 0.04);
      } else {
        ctx.moveTo(fx - r * 0.20, mouthY + r * 0.05);
        ctx.quadraticCurveTo(fx + r * 0.18, mouthY - r * 0.16, fx + r * 0.58, mouthY + r * 0.04);
      }
      ctx.stroke();
    }

    // 2. Eyewear (all retro-modern styles matching Nano Banana portraits!)
    if (eye === "shades" || eye === "cyan_shades" || eye === "gold_visor" || eye === "rose_shades") {
      const isGoldV = eye === "gold_visor";
      const isRose = eye === "rose_shades";
      const frameCol = isGoldV ? PAL.goldBright : (isRose ? "#f472b6" : "#00e5ff");
      const lensFill = isGoldV
        ? FX.fade(ctx, fx, eyeY - r * 0.2, fx + r, eyeY + r * 0.2, ["#fffbeb", "#f59e0b", "#b45309"])
        : (isRose
          ? FX.fade(ctx, fx, eyeY - r * 0.2, fx + r, eyeY + r * 0.2, ["#fda4af", "#e11d48", "#4c0519"])
          : FX.fade(ctx, fx, eyeY - r * 0.2, fx + r, eyeY + r * 0.2, ["#fde047", "#00e5ff", "#1d4ed8"]));
      if (dir === 0) {
        const lw = r * 0.82, lh = r * 0.36;
        FX.box(ctx, cx - lw, eyeY - lh * 0.5, lw * 2, lh, lh * 0.40);
        FX.ink(ctx, lensFill, Math.max(1.0, r * 0.10), frameCol);
        ctx.strokeStyle = "rgba(255, 255, 255, 0.85)";
        ctx.lineWidth = Math.max(1.0, r * 0.11);
        ctx.beginPath();
        ctx.moveTo(cx - lw * 0.72, eyeY + lh * 0.24); ctx.lineTo(cx - lw * 0.22, eyeY - lh * 0.28);
        ctx.moveTo(cx + lw * 0.16, eyeY + lh * 0.24); ctx.lineTo(cx + lw * 0.68, eyeY - lh * 0.28);
        ctx.stroke();
      } else {
        const sx = fx - r * 0.24, sy = eyeY - r * 0.19, sw = r * 0.98, sh = r * 0.38;
        ctx.strokeStyle = frameCol;
        ctx.lineWidth = Math.max(1.3, r * 0.13);
        ctx.beginPath(); ctx.moveTo(cx - r * 0.64, eyeY - r * 0.04); ctx.lineTo(sx + 2, eyeY - r * 0.02); ctx.stroke();
        FX.box(ctx, sx, sy, sw, sh, sh * 0.38);
        FX.ink(ctx, lensFill, Math.max(1.0, r * 0.10), frameCol);
        ctx.strokeStyle = "rgba(255, 255, 255, 0.88)";
        ctx.lineWidth = Math.max(1.0, r * 0.11);
        ctx.beginPath();
        ctx.moveTo(sx + sw * 0.20, sy + sh * 0.82); ctx.lineTo(sx + sw * 0.56, sy + sh * 0.16);
        ctx.moveTo(sx + sw * 0.60, sy + sh * 0.82); ctx.lineTo(sx + sw * 0.82, sy + sh * 0.24);
        ctx.stroke();
      }
      // Signature sport eye-black stripe under cyan_shades (b0.jpg!)
      if (eye === "cyan_shades") {
        ctx.fillStyle = "#0b1120";
        if (dir === 0) {
          ctx.fillRect(cx - r * 0.58, eyeY + r * 0.24, r * 0.36, r * 0.12);
          ctx.fillRect(cx + r * 0.22, eyeY + r * 0.24, r * 0.36, r * 0.12);
        } else {
          ctx.fillRect(fx - r * 0.06, eyeY + r * 0.24, r * 0.38, r * 0.12);
        }
      }
    } else if (eye === "aviators") {
      // Mirrored sunset-gold aviators (matching b2.jpg!)
      const avGrad = FX.fade(ctx, fx, eyeY - r * 0.2, fx, eyeY + r * 0.25, ["#fffbeb", "#f59e0b", "#c2410c", "#3b0764"]);
      if (dir === 0) {
        FX.disc(ctx, cx - r * 0.38, eyeY + r * 0.03, r * 0.34, r * 0.26);
        FX.ink(ctx, avGrad, Math.max(1.0, r * 0.10), PAL.goldBright);
        FX.disc(ctx, cx + r * 0.38, eyeY + r * 0.03, r * 0.34, r * 0.26);
        FX.ink(ctx, avGrad, Math.max(1.0, r * 0.10), PAL.goldBright);
        ctx.strokeStyle = PAL.goldBright; ctx.lineWidth = Math.max(1.0, r * 0.10);
        ctx.beginPath(); ctx.moveTo(cx - r * 0.12, eyeY - r * 0.12); ctx.lineTo(cx + r * 0.12, eyeY - r * 0.12); ctx.stroke();
      } else {
        ctx.strokeStyle = PAL.goldBright; ctx.lineWidth = Math.max(1.1, r * 0.11);
        ctx.beginPath(); ctx.moveTo(cx - r * 0.62, eyeY - r * 0.05); ctx.lineTo(fx - r * 0.12, eyeY - r * 0.04); ctx.stroke();
        FX.disc(ctx, fx + r * 0.10, eyeY + r * 0.03, r * 0.32, r * 0.26);
        FX.ink(ctx, avGrad, Math.max(1.0, r * 0.10), PAL.goldBright);
        FX.disc(ctx, fx + r * 0.56, eyeY + r * 0.03, r * 0.26, r * 0.25);
        FX.ink(ctx, avGrad, Math.max(1.0, r * 0.10), PAL.goldBright);
        ctx.strokeStyle = PAL.goldBright; ctx.lineWidth = Math.max(1.0, r * 0.09);
        ctx.beginPath(); ctx.moveTo(fx + r * 0.26, eyeY - r * 0.14); ctx.lineTo(fx + r * 0.44, eyeY - r * 0.14); ctx.stroke();
      }
    } else if (eye === "round_shades" || eye === "amber_glasses" || eye === "clear_glasses") {
      const fillC = eye === "round_shades" ? "#111827" : (eye === "amber_glasses" ? "rgba(245, 158, 11, 0.55)" : "rgba(224, 247, 250, 0.28)");
      const rimC = eye === "round_shades" ? PAL.goldBright : (eye === "amber_glasses" ? "#fb923c" : "#1e293b");
      if (dir === 0) {
        FX.disc(ctx, cx - r * 0.36, eyeY, r * 0.27); FX.ink(ctx, fillC, Math.max(1.0, r * 0.10), rimC);
        FX.disc(ctx, cx + r * 0.36, eyeY, r * 0.27); FX.ink(ctx, fillC, Math.max(1.0, r * 0.10), rimC);
        ctx.strokeStyle = rimC; ctx.lineWidth = Math.max(1.0, r * 0.09);
        ctx.beginPath(); ctx.moveTo(cx - r * 0.09, eyeY); ctx.lineTo(cx + r * 0.09, eyeY); ctx.stroke();
      } else {
        ctx.strokeStyle = rimC; ctx.lineWidth = Math.max(1.0, r * 0.10);
        ctx.beginPath(); ctx.moveTo(cx - r * 0.62, eyeY - r * 0.04); ctx.lineTo(fx - r * 0.12, eyeY - r * 0.02); ctx.stroke();
        FX.disc(ctx, fx + r * 0.10, eyeY, r * 0.25); FX.ink(ctx, fillC, Math.max(1.0, r * 0.10), rimC);
        FX.disc(ctx, fx + r * 0.54, eyeY, r * 0.22); FX.ink(ctx, fillC, Math.max(1.0, r * 0.10), rimC);
      }
    } else if (eye === "eyeblack") {
      ctx.fillStyle = "#0b1120";
      if (dir === 0) {
        FX.box(ctx, cx - r * 0.56, eyeY + r * 0.10, r * 0.38, r * 0.15, 1.2); ctx.fill();
        FX.box(ctx, cx + r * 0.18, eyeY + r * 0.10, r * 0.38, r * 0.15, 1.2); ctx.fill();
      } else {
        FX.box(ctx, fx - r * 0.08, eyeY + r * 0.11, r * 0.42, r * 0.15, 1.2); ctx.fill();
        FX.box(ctx, fx + r * 0.40, eyeY + r * 0.11, r * 0.30, r * 0.14, 1.2); ctx.fill();
      }
    }
    ctx.restore();
  }

  /**
   * Renders a Nano Banana player portrait inside a sleek retro-modern chamfered gold/cyan frame,
   * with a crisp vector headshot fallback if the image is still loading or running in Node.
   */
  function drawPlayerPortrait(ctx, portraitId, cx, cy, size, accentCol, fallbackEntity, fallbackColors) {
    const s = Math.max(18, size || 44);
    const half = s * 0.5;
    const x = cx - half, y = cy - half;
    const cut = Math.max(4, Math.min(10, s * 0.15));
    const accent = accentCol || PAL.goldBright;
    const pid = String(portraitId || "b0");
    const img = ASSETS.portraits && ASSETS.portraits[pid];
    const hasImg = Boolean(ASSETS.portraitsReady && ASSETS.portraitsReady[pid] && img && img.naturalWidth > 0);

    ctx.save();
    // Outer drop shadow
    chamferBox(ctx, x + 2, y + 3, s, s, cut);
    ctx.fillStyle = "rgba(3, 6, 15, 0.55)";
    ctx.fill();

    // Base metallic frame
    chamferBox(ctx, x, y, s, s, cut);
    FX.ink(ctx, PAL.navyDark, 2.0, INK);

    // Clipped portrait interior
    ctx.save();
    chamferBox(ctx, x + 2, y + 2, s - 4, s - 4, Math.max(2, cut - 1.5));
    ctx.clip();
    if (hasImg) {
      const iw = img.naturalWidth, ih = img.naturalHeight;
      const side = Math.min(iw, ih);
      const sx = (iw - side) * 0.5, sy = (ih - side) * 0.35;
      ctx.drawImage(img, sx, sy, side, side, x + 2, y + 2, s - 4, s - 4);
    } else {
      // Crisp retro-modern vector headshot fallback (Node-safe!)
      const cols = fallbackColors || YOU;
      const app = getAppearance(fallbackEntity || { id: 0 });
      ctx.fillStyle = FX.fade(ctx, x, y, x, y + s, [PAL.navyLit, PAL.duskPlum, PAL.duskCoral]);
      ctx.fillRect(x, y, s, s);
      FX.disc(ctx, cx, cy + half * 0.85, half * 0.78, half * 0.52);
      FX.ink(ctx, cols[0], 1.5, INK);
      drawPlayerJewelry(ctx, cx, cy + half * 0.42, half * 0.42, app, 0);
      const hr = half * 0.46;
      drawHairUnderCap(ctx, cx, cy + hr * 0.08, hr, app, 0);
      FX.disc(ctx, cx, cy + hr * 0.08, hr);
      FX.ink(ctx, getSkinColor(app.skin), 1.5, INK);
      drawFacialDetails(ctx, cx, cy + hr * 0.08, hr, app, 0);
      FX.disc(ctx, cx, cy - hr * 0.56, hr * 1.06, hr * 0.68);
      FX.ink(ctx, cols[2], 1.5, INK);
      FX.box(ctx, cx - hr * 0.92, cy - hr * 0.48, hr * 1.84, hr * 0.28, 1.5);
      FX.ink(ctx, cols[2], 1.2, INK);
    }
    // Subtle top-left broadcast glass sheen
    ctx.fillStyle = "rgba(255, 255, 255, 0.10)";
    FX.poly(ctx, [x + 2, y + 2, x + s * 0.75, y + 2, x + s * 0.28, y + s * 0.48, x + 2, y + s * 0.48]);
    ctx.fill();
    ctx.restore();

    // Inner bright gold/cyan chamfered border trim
    chamferBox(ctx, x + 1.2, y + 1.2, s - 2.4, s - 2.4, Math.max(2, cut - 1));
    ctx.strokeStyle = accent;
    ctx.lineWidth = s >= 64 ? 2.2 : 1.6;
    ctx.stroke();

    // Subtle corner metallic glint on large portraits
    if (s >= 50 && FX.comicStar) {
      FX.comicStar(ctx, x + s - cut * 0.8, y + cut * 0.8, 3.8, PAL.goldCream);
    }
    ctx.restore();
  }

  /**
   * Strict guard ensuring "BARRELED!" NEVER displays after a fielding attempt (`field_result`)
   * — ONLY at immediate bat contact / during an active barreled `hitBall` flight.
   */
  const FIELDING_MSG_RE = /CAUGHT|DIVING|WEB GEM|DOUBLE PLAY|SAC FLY|SACRIFICE FLY|THROWN OUT|GUNNED|BEATS THE THROW|OVERTHROW|ERROR|DROPPED|OUT \d\/3|FIELDED|STRUCK 'EM OUT|CAUGHT LOOKING|GROUND OUT|FLY OUT|LINE OUT|CPU SINGLE|CPU DOUBLE|CPU TRIPLE/i;
  function isBarreledBannerAllowed(s, ui) {
    if (!s) return false;
    if (ui && ui.suppressBarreled) return false;
    if (s.phase === "fieldPlay" || s.phase === "fieldSwing" || s.phase === "fieldWait") return false;
    const msg = String(s.msg || "");
    if (FIELDING_MSG_RE.test(msg)) return false;
    const lr = s.lastResult || null;
    if (lr && lr.fromFielding) return false;
    if (s.hitBall && s.hitBall.barreled && !s.hitBall.landed) return true;
    const lrBarreled = Boolean(lr && (lr.barreled || lr.quality === "barreled"));
    if (!lrBarreled) return false;
    // Only allow post-contact banner on offensive result phase (not CPU fielding result)
    if (s.phase === "result" && (s.half === "top" || s.mode === "bp" || s.mode === "derby" || s.isMultiplayer)) {
      return true;
    }
    return false;
  }

  /**
   * Shared 3D batted-ball trajectory evaluator used by BOTH drawBattedBall and the dynamic
   * MLB The Show ball-tracking camera so camera & visuals lock onto the exact same 3D ball!
   */
  function evalHitBall3D(hb, uOverride) {
    if (!hb) return null;
    const dur = Math.max(0.2, hb.dur || 1.75);
    const u = uOverride !== undefined ? FX.clamp(uOverride, 0, 1) : FX.clamp((hb.t || 0) / dur, 0, 1);
    const sp = Math.abs(hb.spray || 0) > 1.6 ? (hb.spray * Math.PI / 180) : (hb.spray || 0);
    const dist = hb.dist || 260;
    const depth = FX.clamp(dist / 405, 0.16, 1.32);

    const tx = PLATE.x + sp * 355 * Math.min(1.18, depth);
    const wallY = wallYAt(FX.clamp(tx, 0, SW));
    const ty = FX.lerp(PLATE.y - 10, wallY + 6, Math.min(1.26, depth));

    let traj = hb.trajectory || null;
    if (!traj) {
      if (hb.isHR || dist >= 385) traj = "moonshot";
      else if (dist <= 235 && ((hb.peakZ !== undefined && hb.peakZ <= 2 ? hb.peakZ * 240 : (hb.peakZ || 115)) < 88)) traj = "laser_infield";
      else traj = "gap_liner";
    }

    const rawPeak = (hb.peakZ !== undefined && hb.peakZ <= 2) ? (hb.peakZ * 240) : (hb.peakZ || 115);
    let peakPx = FX.clamp(rawPeak, 26, 250);
    if (hb.barreled) {
      if (traj === "laser_infield") peakPx = FX.clamp(rawPeak, 20, 48);
      else if (traj === "gap_liner") peakPx = FX.clamp(rawPeak, 60, 118);
      else if (traj === "moonshot") peakPx = Math.max(170, FX.clamp(rawPeak, 170, 258));
    }

    // Smooth ground advance (lasers punch faster out of the box!)
    const gU = (traj === "laser_infield") ? Math.pow(u, 0.84) : u;
    const gx = FX.lerp(PLATE.x, tx, gU);
    const gy = FX.lerp(PLATE.y - 6, ty, gU);

    let arc;
    if (traj === "moonshot" || hb.isHR) {
      arc = Math.sin(Math.min(1, u * 0.90) * Math.PI);
    } else if (traj === "laser_infield") {
      // Screaming low-altitude infield rocket with crisp late skip hop
      arc = u < 0.72 ? Math.sin((u / 0.72) * Math.PI) : Math.sin(((u - 0.72) / 0.28) * Math.PI) * 0.34;
    } else {
      // Blazing outfield gap liner
      arc = Math.sin(u * Math.PI);
    }
    const z = arc * peakPx;
    return { x: gx, y: gy - z, gx, gy, z, u, tx, ty, traj, peakPx };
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
    const cz = v.camZoom || 1;
    const cx = v.camX !== undefined ? v.camX : (SW * 0.5);
    const cy = v.camY !== undefined ? v.camY : (SH * 0.5);
    const worldX = cx + (x - SW * 0.5) / cz;
    const worldY = cy + (y - SH * 0.5) / cz;
    const pciX = FX.clamp((worldX - SZ.cx) / (SZ.w * 0.5), -1.5, 1.5);
    const pciY = FX.clamp((worldY - SZ.cy) / (SZ.h * 0.5), -1.5, 1.5);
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

  /** Traces an 8-point chamfered retro-modern arcade chrome frame. */
  function chamferBox(ctx, x, y, w, h, cut) {
    const c = Math.max(0, Math.min(cut || 8, w * 0.38, h * 0.38));
    ctx.beginPath();
    ctx.moveTo(x + c, y);
    ctx.lineTo(x + w - c, y);
    ctx.lineTo(x + w, y + c);
    ctx.lineTo(x + w, y + h - c);
    ctx.lineTo(x + w - c, y + h);
    ctx.lineTo(x + c, y + h);
    ctx.lineTo(x, y + h - c);
    ctx.lineTo(x, y + c);
    ctx.closePath();
  }

  /**
   * Draws a unified Retro-Modern dark-navy glass chrome panel with chamfered corners,
   * bold graphic-novel drop shadow, double gold & electric-cyan rim, and subtle halftone corner glow.
   */
  function drawRetroPanel(ctx, x, y, w, h, opts) {
    const o = opts || {};
    const cut = o.cut !== undefined ? o.cut : 14;
    const accent = o.accent || PAL.goldBright;
    const subAccent = o.subAccent || PAL.cyanRim;
    const alpha = o.alpha !== undefined ? o.alpha : 0.95;

    ctx.save();
    // Graphic-novel comic offset drop shadow
    chamferBox(ctx, x + 3, y + 5, w, h, cut);
    ctx.fillStyle = "rgba(4, 7, 16, 0.62)";
    ctx.fill();

    // Main twilight-navy metallic glass fill
    chamferBox(ctx, x, y, w, h, cut);
    ctx.fillStyle = FX.fade(ctx, x, y, x, y + h, [
      `rgba(16, 28, 56, ${alpha})`,
      `rgba(9, 17, 36, ${Math.min(0.98, alpha + 0.02)})`
    ]);
    ctx.fill();

    // Clipped subtle Ben-Day halftone corner glow + top metallic sheen
    ctx.save();
    chamferBox(ctx, x + 1, y + 1, w - 2, h - 2, Math.max(2, cut - 1));
    ctx.clip();
    if (o.halftone !== false && FX.halftone) {
      FX.halftone(ctx, x + w * 0.14, y + 8, Math.min(110, w * 0.24), subAccent, 0.10, 8);
      FX.halftone(ctx, x + w * 0.86, y + h - 8, Math.min(110, w * 0.24), accent, 0.09, 8);
    }
    ctx.fillStyle = "rgba(255, 251, 235, 0.07)";
    ctx.fillRect(x, y, w, Math.min(28, h * 0.14));
    ctx.restore();

    // Outer graphic-novel ink contour + metallic primary rim + inner cyan hairline
    chamferBox(ctx, x, y, w, h, cut);
    ctx.strokeStyle = INK;
    ctx.lineWidth = (o.borderW || 2.4) + 2.2;
    ctx.stroke();
    ctx.strokeStyle = accent;
    ctx.lineWidth = o.borderW || 2.4;
    ctx.stroke();

    if (w >= 90 && h >= 44) {
      chamferBox(ctx, x + 3.5, y + 3.5, w - 7, h - 7, Math.max(2, cut - 2.5));
      ctx.strokeStyle = subAccent;
      ctx.globalAlpha = 0.34;
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.globalAlpha = 1;
    }

    // Diamond corner accent pips on modal/showcase panels
    if (o.corners && w >= 180) {
      const pip = 4.2;
      for (const [cx, cy] of [[x + cut + 4, y + 6], [x + w - cut - 4, y + 6], [x + cut + 4, y + h - 6], [x + w - cut - 4, y + h - 6]]) {
        FX.poly(ctx, [cx, cy - pip, cx + pip, cy, cx, cy + pip, cx - pip, cy]);
        FX.ink(ctx, accent, 1, INK);
      }
    }
    ctx.restore();
  }

  /**
   * Draws the official Slug City brand crest badge: clips loaded `assets/icon.png` inside a
   * metallic-gold & electric-cyan chamfered crest frame (with vector `FX.diamondCrest` fallback).
   */
  function drawBrandCrest(ctx, cx, cy, r, t) {
    const rad = Math.max(12, r || 26);
    const time = t !== undefined ? t : FX.view.t;
    const hasImg = Boolean(ASSETS.iconReady && ASSETS.icon && ASSETS.icon.naturalWidth > 0);
    if (!hasImg) {
      if (FX.diamondCrest) FX.diamondCrest(ctx, cx, cy, rad, time);
      return;
    }

    const pulse = FX.view.calm ? 0.85 : (0.74 + 0.26 * Math.sin(time * 4.5));
    const cut = Math.max(5, rad * 0.36);
    ctx.save();
    ctx.translate(cx, cy);
    FX.glow(ctx, 0, 0, rad * 1.45, PAL.cyanNeon, 0.24 * pulse);

    // Outer electric-cyan rim
    chamferBox(ctx, -rad - 2.2, -rad - 2.2, (rad + 2.2) * 2, (rad + 2.2) * 2, cut + 1.5);
    ctx.strokeStyle = PAL.cyanNeon;
    ctx.lineWidth = Math.max(1.4, rad * 0.065);
    ctx.stroke();

    // Metallic gold bezel with dark ink border
    chamferBox(ctx, -rad, -rad, rad * 2, rad * 2, cut);
    FX.ink(ctx, FX.fade(ctx, -rad, -rad, rad, rad, [PAL.goldCream, PAL.goldBright, PAL.goldMid, PAL.goldDeep]), Math.max(1.8, rad * 0.075), INK);

    // Clipped icon.png artwork inside chamfered crest
    const ir = rad - Math.max(2.2, rad * 0.10);
    ctx.save();
    chamferBox(ctx, -ir, -ir, ir * 2, ir * 2, Math.max(3, cut - 1.5));
    ctx.clip();
    ctx.drawImage(ASSETS.icon, -ir, -ir, ir * 2, ir * 2);
    ctx.restore();

    // Crisp inner outline + sparkling 4-point metallic glint star
    chamferBox(ctx, -ir, -ir, ir * 2, ir * 2, Math.max(3, cut - 1.5));
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.2;
    ctx.stroke();
    if (FX.comicStar) {
      const gs = FX.view.calm ? 0.85 : (0.72 + 0.28 * Math.sin(time * 5.8 + 0.8));
      FX.comicStar(ctx, rad * 0.62, -rad * 0.62, Math.max(3.5, rad * 0.26) * gs, PAL.goldCream);
    }
    ctx.restore();
  }

  /** Draws a polished Retro-Modern comic arcade button and registers it for hitButton(). */
  function drawButton(ctx, o) {
    const { id, x, y, w, h, label, sub, style, active, hover, radius, fontSize, disabled } = o;
    buttons.push({ id, x, y, w, h });
    const cut = Math.min(radius !== undefined ? Math.max(5, radius * 0.68) : 9, h * 0.36, w * 0.22);

    const palettes = {
      primary:   { top: "#22c55e", mid: "#16a34a", bot: "#0f5132", border: "#86efac", innerRim: "#00e5ff", glow: "#69f0ae", text: "#ffffff" },
      gold:      { top: "#fffbeb", mid: "#fde047", bot: "#c26a06", border: "#fffbeb", innerRim: "#00e5ff", glow: "#fde047", text: "#080d1a", lightText: false },
      secondary: { top: "#38bdf8", mid: "#0284c7", bot: "#0c3a6e", border: "#80f5ff", innerRim: "#fde047", glow: "#00e5ff", text: "#ffffff" },
      power:     { top: "#fb923c", mid: "#ea580c", bot: "#991b1b", border: "#fde047", innerRim: "#fffbeb", glow: "#f97316", text: "#ffffff" },
      danger:    { top: "#ef4444", mid: "#dc2626", bot: "#7f1d1d", border: "#fca5a5", innerRim: "#fde047", glow: "#ff5252", text: "#ffffff" },
      glass:     { top: "#1b2d56", mid: "#101c38", bot: "#091124", border: "#38bdf8", innerRim: "#fde047", glow: "#38bdf8", text: "#f1f5f9" },
      chipOn:    { top: "#0ea5e9", mid: "#0369a1", bot: "#082f49", border: "#fde047", innerRim: "#00e5ff", glow: "#00e5ff", text: "#ffffff" },
      chipOff:   { top: "#14213d", mid: "#0c152a", bot: "#080e1e", border: "rgba(56,189,248,0.34)", innerRim: "rgba(255,255,255,0.12)", glow: "#38bdf8", text: "#94a3b8" },
      disabled:  { top: "rgba(22,28,44,0.72)", mid: "rgba(15,21,36,0.78)", bot: "rgba(9,13,24,0.82)", border: "rgba(148,163,184,0.24)", innerRim: "rgba(148,163,184,0.1)", glow: "#64748b", text: "#64748b" }
    };
    const effStyle = disabled ? "disabled" : (style || "glass");
    const pal = palettes[effStyle] || palettes.glass;
    const isHover = Boolean(hover) && !disabled;
    const isGold = effStyle === "gold";

    ctx.save();
    if (disabled) ctx.globalAlpha = 0.72;
    if (isHover || active) {
      FX.glow(ctx, x + w * 0.5, y + h * 0.5, Math.max(w, h) * 0.62, pal.glow, isHover ? 0.38 : 0.24);
    }

    // Bold graphic-novel comic offset drop shadow
    chamferBox(ctx, x + 2, y + 4, w, h, cut);
    ctx.fillStyle = "rgba(4, 7, 16, 0.72)";
    ctx.fill();

    const lift = isHover ? -1.8 : 0;
    // Chamfered retro-modern metallic body
    chamferBox(ctx, x, y + lift, w, h, cut);
    ctx.fillStyle = FX.fade(ctx, x, y + lift, x, y + lift + h, [pal.top, pal.mid, pal.bot]);
    ctx.fill();

    // Clipped halftone inner sheen + glossy comic top highlight bevel
    ctx.save();
    chamferBox(ctx, x + 1.5, y + lift + 1.5, w - 3, h - 3, Math.max(2, cut - 1));
    ctx.clip();
    if ((isHover || active || isGold || effStyle === "power" || effStyle === "primary") && h >= 32 && FX.halftone) {
      FX.halftone(ctx, x + w * 0.86, y + lift + h * 0.5, h * 0.82, isGold ? "#fffbeb" : pal.border, isHover ? 0.20 : 0.12, 6);
    }
    ctx.fillStyle = isHover ? "rgba(255,255,255,0.26)" : (isGold ? "rgba(255,255,255,0.30)" : "rgba(255,255,255,0.14)");
    ctx.fillRect(x + 1.5, y + lift + 1.5, w - 3, h * 0.44);
    ctx.restore();

    // Bold graphic-novel dark ink outer stroke + double metallic/electric border!
    chamferBox(ctx, x, y + lift, w, h, cut);
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3.2;
    ctx.stroke();
    ctx.strokeStyle = isHover ? "#ffffff" : pal.border;
    ctx.lineWidth = isHover ? 2.2 : (active ? 1.9 : 1.4);
    ctx.stroke();

    if (h >= 34 && w >= 90 && !disabled) {
      chamferBox(ctx, x + 2.6, y + lift + 2.6, w - 5.2, h - 5.2, Math.max(2, cut - 2));
      ctx.strokeStyle = isHover ? PAL.cyanNeon : pal.innerRim;
      ctx.globalAlpha = isHover ? 0.72 : 0.36;
      ctx.lineWidth = 0.9;
      ctx.stroke();
      ctx.globalAlpha = 1;
    }

    // Label & Subtitle
    const fsz = fontSize || (h >= 42 ? 17 : h >= 30 ? 12.5 : 11);
    const ty = sub ? y + lift + h * 0.39 : y + lift + h * 0.52;
    FX.text(ctx, label, x + w * 0.5, ty, {
      size: fsz, weight: 900, font: FONT,
      color: pal.text,
      line: isGold ? "rgba(255,251,235,0.65)" : INK,
      width: isGold ? fsz * 0.10 : fsz * 0.20,
      fit: w - 16
    });
    if (sub) {
      FX.text(ctx, sub, x + w * 0.5, y + lift + h * 0.76, {
        size: 10, weight: 800, font: FONT,
        color: disabled ? "rgba(148,163,184,0.75)" : (isGold ? "rgba(12,18,36,0.88)" : "rgba(255,251,235,0.88)"),
        fit: w - 16
      });
    }

    // Tiny sparkling 4-point star glint on hovered or gold hero CTA buttons!
    if ((isHover || (isGold && h >= 44)) && !disabled && FX.comicStar) {
      FX.comicStar(ctx, x + w - cut - 5, y + lift + 7, isHover ? 5.8 : 4.4, PAL.goldCream);
    }
    ctx.restore();
  }

  // =========================================================================
  // 1. 4 DISTINCT BALLPARKS (Cached Per-Park Base + Live Dynamic Layer)
  // =========================================================================

  /** Draws a sculpted graphic-novel comic stadium spectator with floodlight rim-light, varsity jersey, optional foam finger & waving team pennant. */
  function drawComicFan(ctx, x, y, sc, shirtCol, skinCol, capCol, hype, wavePhase, hasFoamFinger, extra) {
    const upperTint = extra && extra.upperTint;
    const hasPennant = extra && extra.hasPennant;
    const pennantCol = (extra && extra.pennantCol) || capCol || PAL.goldBright;
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(sc, sc);

    // Broad-shouldered graphic-novel jersey silhouette
    FX.poly(ctx, [-5.0, 4.8, -4.2, -1.4, 4.2, -1.4, 5.0, 4.8]);
    FX.ink(ctx, shirtCol, 1.15, INK);
    // Warm floodlight rim highlight on upper-left shoulder (lower deck) + cool shadow on right
    ctx.fillStyle = upperTint ? "rgba(186, 230, 253, 0.16)" : "rgba(255, 240, 185, 0.34)";
    ctx.fillRect(-3.8, -1.1, 2.7, 4.8);
    ctx.fillStyle = "rgba(8, 13, 26, 0.24)";
    ctx.fillRect(1.5, -1.0, 2.5, 4.8);

    // Animated raised arms, #1 foam finger, or waving team pennant on hype plays!
    if (hype) {
      const sway = Math.sin(wavePhase || 0) * 2.4;
      ctx.strokeStyle = INK;
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.moveTo(-4.0, 0); ctx.lineTo(-7.0 + sway * 0.5, -6.8);
      ctx.moveTo(4.0, 0);  ctx.lineTo(7.0 - sway * 0.5, -7.2);
      ctx.stroke();
      ctx.strokeStyle = shirtCol;
      ctx.lineWidth = 1.9;
      ctx.beginPath();
      ctx.moveTo(-4.0, 0); ctx.lineTo(-7.0 + sway * 0.5, -6.8);
      ctx.moveTo(4.0, 0);  ctx.lineTo(7.0 - sway * 0.5, -7.2);
      ctx.stroke();
      if (hasFoamFinger) {
        FX.poly(ctx, [5.4 - sway * 0.5, -7.0, 6.2 - sway * 0.5, -14.2, 8.8 - sway * 0.5, -14.2, 9.4 - sway * 0.5, -7.0]);
        FX.ink(ctx, capCol || PAL.goldBright, 1.0, INK);
      } else if (hasPennant) {
        const px = -7.0 + sway * 0.5, py = -6.8;
        ctx.strokeStyle = "#fffbeb"; ctx.lineWidth = 1.1;
        ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(px - 1.5, py - 11); ctx.stroke();
        FX.poly(ctx, [px - 1.5, py - 11, px + 9.5 + sway * 0.4, py - 8.2, px - 1.2, py - 5.4]);
        FX.ink(ctx, pennantCol, 0.9, INK);
      }
    }

    // Head with bold comic outline
    FX.disc(ctx, 0, -4.1, 2.85);
    FX.ink(ctx, skinCol, 1.0, INK);
    // Varsity baseball cap + brim + floodlight top highlight
    if (capCol) {
      FX.disc(ctx, 0, -5.9, 3.1, 1.95);
      FX.ink(ctx, capCol, 0.9, INK);
      ctx.fillStyle = capCol;
      ctx.fillRect(0.2, -6.3, 3.5, 1.35);
      if (!upperTint) {
        ctx.fillStyle = "rgba(255, 245, 200, 0.45)";
        ctx.fillRect(-1.8, -7.1, 2.6, 0.9);
      }
    }
    // Moody twilight-indigo glaze on upper-deck fans for cinematic depth
    if (upperTint) {
      ctx.fillStyle = "rgba(12, 22, 54, 0.34)";
      ctx.fillRect(-6, -9, 12, 14);
    }
    ctx.restore();
  }

  /** Traces a straight-faceted polyline along wallYAt(x) + yOff using exact architectural facet vertices. */
  function traceWallLine(ctx, x0, x1, yOff) {
    const xs = wallVertices(x0, x1);
    ctx.beginPath();
    for (let i = 0; i < xs.length; i++) {
      const x = xs[i];
      const y = wallYAt(x) + yOff;
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
  }

  /** Paints faceted illuminated mid-deck ribbon fascia marquee text aligned cleanly to MLB wall facets. */
  function paintCurvedFasciaText(g, textList, yOff, color) {
    const slots = [-220, -40, 125, 296, 664, 835, 1000, 1180];
    for (let i = 0; i < slots.length; i++) {
      const cx = slots[i];
      const cy = wallYAt(cx) + yOff;
      g.save();
      g.translate(cx, cy);
      g.rotate(wallAngleAt(cx));
      FX.text(g, textList[i % textList.length], 0, 0.5, {
        size: 6.4, weight: 900, font: FONT, color: color || PAL.goldBright, fit: 126
      });
      g.restore();
    }
  }

  /** Paints straight-faceted MLB structural steel roof canopy overhang, vertical steel support columns & cast shadow. */
  function paintStadiumCanopy(g, x0, x1, accentCol) {
    // 3D cast overhang shadow falling beneath the roof canopy onto the upper deck (-110..-96)
    traceWallBand(g, x0, x1, 28, -110, -96);
    g.fillStyle = "rgba(4, 8, 18, 0.48)";
    g.fill();

    // Vertical structural steel MLB roof columns anchoring canopy to upper deck
    g.save();
    for (let px = x0 + 36; px <= x1 - 36; px += 92) {
      if (px > 362 && px < 598) continue;
      const wy = wallYAt(px);
      g.strokeStyle = INK;
      g.lineWidth = 5.4;
      g.beginPath(); g.moveTo(px, wy - 114); g.lineTo(px, wy - 76); g.stroke();
      g.strokeStyle = "#223357";
      g.lineWidth = 2.6;
      g.beginPath(); g.moveTo(px, wy - 114); g.lineTo(px, wy - 76); g.stroke();
      g.strokeStyle = "rgba(255, 251, 235, 0.24)";
      g.lineWidth = 0.9;
      g.beginPath(); g.moveTo(px - 1, wy - 113); g.lineTo(px - 1, wy - 77); g.stroke();
    }
    g.restore();

    // Dark steel cantilevered MLB canopy deck (-130..-110)
    traceWallBand(g, x0, x1, 28, -130, -110);
    FX.ink(g, FX.fade(g, 0, 36, 0, 130, ["#070d1d", "#15254a"]), 2.2, INK);
    traceWallBand(g, x0, x1, 28, -132.5, -129.5);
    g.fillStyle = "rgba(255, 248, 220, 0.20)";
    g.fill();
    // Crisp structural steel rafters along canopy fascia
    g.strokeStyle = "rgba(56, 189, 248, 0.20)";
    g.lineWidth = 1.4;
    for (let rx = x0; rx <= x1; rx += 46) {
      if (rx > 364 && rx < 596) continue;
      const wy = wallYAt(rx);
      g.beginPath(); g.moveTo(rx, wy - 129); g.lineTo(rx, wy - 110); g.stroke();
    }
    traceWallBand(g, x0, x1, 28, -113, -110);
    g.fillStyle = accentCol || PAL.cyanRim;
    g.globalAlpha = 0.65;
    g.fill();
    g.globalAlpha = 1;
  }

  /** Paints straight-faceted MLB concrete seating risers, mezzanine fascia lip & overhang shadows. */
  function paint3DDeckDepth(g, x0, x1, parkId) {
    g.save();
    const riserOffsets = [-102, -93, -84, -62, -53, -44];
    for (let r = 0; r < riserOffsets.length; r++) {
      const off = riserOffsets[r];
      g.strokeStyle = r < 3 ? "rgba(255, 251, 235, 0.085)" : "rgba(255, 251, 235, 0.12)";
      g.lineWidth = 1.3;
      traceWallLine(g, x0, x1, off);
      g.stroke();
      g.strokeStyle = "rgba(4, 8, 18, 0.36)";
      g.lineWidth = 1.0;
      traceWallLine(g, x0, x1, off + 1.4);
      g.stroke();
    }

    // Deep concrete under-deck overhang shadow falling beneath mid-deck mezzanine fascia onto lower deck
    traceWallBand(g, x0, x1, 28, -68, -56);
    g.fillStyle = "rgba(4, 8, 18, 0.56)";
    g.fill();
    traceWallBand(g, x0, x1, 28, -56, -49);
    g.fillStyle = "rgba(4, 8, 18, 0.24)";
    g.fill();

    // Subtle glowing LED fascia spill light rim above mezzanine fascia ribbon
    traceWallBand(g, x0, x1, 28, -81.5, -78.5);
    g.fillStyle = parkId === "dome" ? "rgba(232, 121, 249, 0.30)"
      : (parkId === "harbor" ? "rgba(56, 189, 248, 0.28)"
      : (parkId === "sandlot" ? "rgba(251, 146, 60, 0.26)" : "rgba(0, 229, 255, 0.26)"));
    g.fill();
    g.restore();
  }

  /** Paints the iconic dark matte MLB Batter's Eye structure in dead Center Field (x = 385..575, above wall top y=140). */
  function paintBattersEye(g, parkId) {
    const bx0 = 385, bx1 = 575, bw = bx1 - bx0; // 190px wide directly behind dead CF
    const wallTopY = 174 - 34; // 140
    const eyeH = 56;           // rises cleanly to y = 84 directly beneath Jumbotron frame
    const eyeTopY = wallTopY - eyeH;

    g.save();
    // Main tiered architectural dark matte Batter's Eye enclosure (zero bright seats behind pitcher release!)
    const bgCols = parkId === "dome"
      ? ["#0b0720", "#130d32", "#080518"]
      : (parkId === "harbor"
        ? ["#061926", "#0b2738", "#05141e"]
        : (parkId === "sandlot"
          ? ["#0c2919", "#133b24", "#081e12"]
          : ["#082315", "#0e3621", "#061b10"]));
    FX.box(g, bx0, eyeTopY, bw, eyeH + 4, 3);
    FX.ink(g, FX.fade(g, 0, eyeTopY, 0, wallTopY, bgCols), 2.2, INK);

    // Side concrete retaining wing walls cleanly separating Batter's Eye from LF & RF grandstands
    g.fillStyle = parkId === "dome" ? "#1e1b4b" : "#1e293b";
    g.fillRect(bx0 - 6, eyeTopY - 2, 7, eyeH + 6);
    g.fillRect(bx1 - 1, eyeTopY - 2, 7, eyeH + 6);
    g.strokeStyle = INK; g.lineWidth = 1.6;
    g.strokeRect(bx0 - 6, eyeTopY - 2, 7, eyeH + 6);
    g.strokeRect(bx1 - 1, eyeTopY - 2, 7, eyeH + 6);

    // Upper dark tinted architectural glass / louvered acoustic slat tier
    g.fillStyle = "rgba(4, 9, 18, 0.42)";
    g.fillRect(bx0 + 6, eyeTopY + 6, bw - 12, 22);
    g.strokeStyle = "rgba(255, 255, 255, 0.08)";
    g.lineWidth = 1.1;
    for (let sx = bx0 + 18; sx < bx1 - 10; sx += 16) {
      g.beginPath(); g.moveTo(sx, eyeTopY + 6); g.lineTo(sx, eyeTopY + 28); g.stroke();
    }
    // Concrete mid-tier coping rail across Batter's Eye
    g.fillStyle = parkId === "dome" ? "#312e81" : "#334155";
    g.fillRect(bx0 + 1, eyeTopY + 28, bw - 2, 4);
    g.fillStyle = "rgba(255, 251, 235, 0.14)";
    g.fillRect(bx0 + 1, eyeTopY + 28, bw - 2, 1.2);

    // Lower sculpted dark evergreen hedge / matte foliage terrace (classic Camden/Coors/MLB Batter's Eye!)
    if (parkId !== "dome") {
      const hedgeColA = parkId === "harbor" ? "#0a2e2a" : "#0b3820";
      const hedgeColB = parkId === "harbor" ? "#0f3f38" : "#124c2b";
      for (let i = 0; i < 15; i++) {
        const hx = bx0 + 10 + i * 12.2;
        const hr = 9.5 + (i % 3) * 1.4;
        FX.disc(g, hx, wallTopY - 9, hr, hr * 0.78);
        g.fillStyle = i % 2 === 0 ? hedgeColA : hedgeColB;
        g.fill();
        g.strokeStyle = "rgba(4, 14, 8, 0.55)";
        g.lineWidth = 1;
        g.stroke();
      }
      g.fillStyle = "rgba(4, 12, 8, 0.45)";
      g.fillRect(bx0 + 2, wallTopY - 6, bw - 4, 6);
    } else {
      // Modern dark acoustic matte panels + subtle cyber pinstripe trim for Dome Batter's Eye
      g.strokeStyle = "rgba(0, 229, 255, 0.16)";
      g.lineWidth = 1;
      for (let py = eyeTopY + 36; py < wallTopY - 2; py += 6) {
        g.beginPath(); g.moveTo(bx0 + 6, py); g.lineTo(bx1 - 6, py); g.stroke();
      }
    }

    // Crisp architectural top coping cap beneath the Jumbotron deck
    g.fillStyle = parkId === "dome" ? "#2e1065" : "#475569";
    g.fillRect(bx0 - 4, eyeTopY - 3, bw + 8, 5);
    g.strokeStyle = INK; g.lineWidth = 1.5;
    g.strokeRect(bx0 - 4, eyeTopY - 3, bw + 8, 5);
    g.restore();
  }

  /** Paints Camden Yards–inspired deep-red brick Right-Field Warehouse rising behind RF stands in Slug City Park. */
  function paintCamdenWarehouse(g) {
    const wx0 = 642, wx1 = 1090, ww = wx1 - wx0;
    const baseY = 160;
    const topY = 18;
    const wh = baseY - topY;

    g.save();
    // Main historic red-brick warehouse silhouette
    g.fillStyle = FX.fade(g, 0, topY, 0, baseY, ["#862a20", "#6c2019", "#4e1612"]);
    g.fillRect(wx0, topY, ww, wh);
    g.strokeStyle = INK; g.lineWidth = 2.2;
    g.strokeRect(wx0, topY, ww, wh);

    // Warm sunset brick mortar courses & subtle sunlit west edge
    g.strokeStyle = "rgba(255, 215, 175, 0.10)";
    g.lineWidth = 1;
    for (let by = topY + 8; by < baseY; by += 8) {
      g.beginPath(); g.moveTo(wx0 + 2, by); g.lineTo(wx1 - 2, by); g.stroke();
    }
    g.fillStyle = "rgba(251, 146, 60, 0.22)";
    g.fillRect(wx0 + 2, topY + 2, 5, wh - 4);

    // Raised stepped brick roof parapet & stone cornice band
    g.fillStyle = "#3f1410";
    g.fillRect(wx0 - 4, topY - 8, ww + 8, 9);
    g.strokeStyle = INK; g.lineWidth = 1.8;
    g.strokeRect(wx0 - 4, topY - 8, ww + 8, 9);
    g.fillStyle = "#d6b48c";
    g.fillRect(wx0 - 2, topY + 1, ww + 4, 3.5);

    // Vertical brick pilaster columns dividing warehouse bays
    for (let bx = wx0; bx <= wx1; bx += 44) {
      g.fillStyle = "#5c1a14";
      g.fillRect(bx - 3, topY + 4, 6, wh - 4);
      g.strokeStyle = "rgba(8, 13, 26, 0.45)"; g.lineWidth = 1;
      g.strokeRect(bx - 3, topY + 4, 6, wh - 4);
    }

    // 4 crisp stories of warm-lit arched MLB warehouse windows!
    for (let row = 0; row < 4; row++) {
      const wy = topY + 14 + row * 28;
      for (let col = 0; col < 10; col++) {
        const cx = wx0 + 22 + col * 44;
        const lit = FX.rnd(row * 19.3 + col * 31.7) > 0.28;
        // Arched brick window frame
        g.beginPath();
        g.arc(cx, wy + 5, 7, Math.PI, 0);
        g.lineTo(cx + 7, wy + 18);
        g.lineTo(cx - 7, wy + 18);
        g.closePath();
        g.fillStyle = lit
          ? (row % 2 === 0 ? "rgba(254, 240, 138, 0.78)" : "rgba(253, 186, 116, 0.72)")
          : "#1d1016";
        g.fill();
        g.strokeStyle = INK; g.lineWidth = 1.3; g.stroke();
        // Window mullion crossbars
        g.strokeStyle = "rgba(42, 18, 14, 0.65)"; g.lineWidth = 1;
        g.beginPath();
        g.moveTo(cx, wy); g.lineTo(cx, wy + 18);
        g.moveTo(cx - 7, wy + 10); g.lineTo(cx + 7, wy + 10);
        g.stroke();
        // Stone window sill
        g.fillStyle = "#c7a987";
        g.fillRect(cx - 8.5, wy + 18, 17, 2.2);
      }
    }

    // Vintage illuminated rooftop warehouse sign ("SLUG CITY WAREHOUSE")
    chamferBox(g, wx0 + 36, topY - 26, 188, 18, 4);
    FX.ink(g, "#101c38", 1.8, INK);
    g.strokeStyle = PAL.goldBright; g.lineWidth = 1.1; g.stroke();
    FX.text(g, "SLUG CITY WAREHOUSE", wx0 + 130, topY - 16.5, {
      size: 9.5, weight: 900, font: FONT, color: PAL.goldCream, fit: 172
    });
    g.restore();
  }

  /** Paints Fenway-inspired Tall Left-Field Monster Wall (x = 20..265, +26px taller!) with manual scoreboard slats! */
  function paintLeftFieldMonster(g, lfDist) {
    const x0 = 20, x1 = 265;
    const extraH = 26; // Extra +26px wall height over standard 34px wall -> 60px towering Green Monster!
    g.save();
    traceWallBand(g, x0, x1, 20, -(34 + extraH), 0);
    FX.ink(g, FX.fade(g, 0, 120, 0, 215, ["#1e6b40", "#14532d", "#0c381e"]), 2.4, INK);
    g.save();
    traceWallBand(g, x0, x1, 20, -(34 + extraH), 0);
    g.clip();

    // Vertical corrugated Fenway steel panels
    g.strokeStyle = "rgba(6, 20, 12, 0.34)";
    g.lineWidth = 1.3;
    for (let sx = x0; sx <= x1; sx += 22) {
      const wy = wallYAt(sx);
      g.beginPath(); g.moveTo(sx, wy - 60); g.lineTo(sx, wy); g.stroke();
    }
    // Lower shaded 2-tone cel strip
    traceWallBand(g, x0, x1, 20, -14, 0);
    g.fillStyle = "rgba(4, 12, 8, 0.24)"; g.fill();

    // Authentic Fenway Manual Scoreboard Slats recessed into the Monster (x = 84..234)!
    const sbCx = 160;
    const sbCy = wallYAt(sbCx) - 25;
    const sbAng = wallAngleAt(sbCx);
    g.save();
    g.translate(sbCx, sbCy);
    g.rotate(sbAng);
    FX.box(g, -68, -17, 136, 34, 2);
    FX.ink(g, "#0b2416", 1.8, INK);
    // Scoreboard header row & manual white/amber number slats
    g.fillStyle = "#163d26";
    g.fillRect(-65, -14, 130, 7);
    FX.text(g, "1  2  3  4  5   R  H  E", 0, -10.2, { size: 6.8, weight: 900, font: FONT, color: "#fde047" });
    // Visiting & Home manual metal number tiles
    const rowCols = [-56, -42, -28, -14, 0, 20, 36, 52];
    for (let r = 0; r < 2; r++) {
      const ry = -3 + r * 11;
      for (let c = 0; c < rowCols.length; c++) {
        g.fillStyle = "#08140d";
        g.fillRect(rowCols[c] - 5, ry, 10, 8.5);
        g.strokeStyle = "rgba(255,255,255,0.22)"; g.lineWidth = 0.8;
        g.strokeRect(rowCols[c] - 5, ry, 10, 8.5);
        const val = c < 5 ? String((r + c) % 3 === 0 ? 1 : 0) : (c === 5 ? String(2 + r) : String(4 + r * 2));
        FX.text(g, val, rowCols[c], ry + 4.5, { size: 6.6, weight: 900, font: FONT, color: "#f8fafc" });
      }
    }
    // B / S / O light dots on bottom-left corner of manual board
    for (let d = 0; d < 3; d++) {
      FX.disc(g, -54 + d * 8, 15, 1.8);
      g.fillStyle = d === 0 ? "#4ade80" : (d === 1 ? "#fde047" : "#f87171"); g.fill();
    }
    g.restore();

    // Classic Monster steel access ladder on left side (x = 58)
    const ladX = 58, ladBase = wallYAt(ladX);
    g.strokeStyle = "#cbd5e1"; g.lineWidth = 1.4;
    g.beginPath();
    g.moveTo(ladX - 4, ladBase - 54); g.lineTo(ladX - 4, ladBase - 4);
    g.moveTo(ladX + 4, ladBase - 54); g.lineTo(ladX + 4, ladBase - 4);
    for (let ly = ladBase - 50; ly <= ladBase - 8; ly += 7) {
      g.moveTo(ladX - 4, ly); g.lineTo(ladX + 4, ly);
    }
    g.stroke();

    // Crisp Fenway white-on-green distance plaque (`312`)
    const dmx = 42, dmy = wallYAt(dmx) - 42;
    g.save();
    g.translate(dmx, dmy);
    g.rotate(wallAngleAt(dmx));
    FX.text(g, String(lfDist || 312), 0, 0, { size: 12, weight: 900, font: FONT, color: "#fffbeb", line: INK, width: 2.2 });
    g.restore();

    // Warm brick corner buttress at right edge of Monster (x = 250..265)
    g.fillStyle = "#7c2d12";
    g.fillRect(252, wallYAt(252) - 60, 14, 60);
    g.restore();

    // Bold yellow Home-Run line capping the top of the Monster!
    traceWallBand(g, x0, x1, 20, -(36 + extraH), -(31 + extraH));
    FX.ink(g, FX.fade(g, 0, 115, 0, 165, [PAL.goldBright, PAL.goldMid]), 1.6, INK);
    // Monster top mesh protective screen above the seats
    g.strokeStyle = "rgba(255, 251, 235, 0.25)"; g.lineWidth = 1.1;
    for (let mx = x0 + 6; mx < x1; mx += 18) {
      const wy = wallYAt(mx);
      g.beginPath(); g.moveTo(mx, wy - 72); g.lineTo(mx, wy - 60); g.stroke();
    }
    traceWallLine(g, x0, x1, -72);
    g.strokeStyle = "rgba(255, 251, 235, 0.45)"; g.lineWidth = 1.5; g.stroke();
    g.restore();
  }

  /** Paints Oracle Park–inspired Right-Field Brick Bay Arcade (x = 640..950) with open arches overlooking the bay! */
  function paintOracleBrickArcade(g) {
    const x0 = 640, x1 = 950;
    const archTopOff = -72, archBotOff = -34;
    g.save();
    // Solid warm Oracle terracotta brick arcade wall face
    traceWallBand(g, x0, x1, 20, archTopOff, archBotOff);
    FX.ink(g, FX.fade(g, 0, 115, 0, 180, ["#9b3b26", "#7e2d1d", "#5c1f14"]), 2.0, INK);

    // Brick horizontal masonry lines
    g.save();
    traceWallBand(g, x0, x1, 20, archTopOff, archBotOff);
    g.clip();
    g.strokeStyle = "rgba(255, 224, 188, 0.16)"; g.lineWidth = 1;
    for (let off = archTopOff + 6; off < archBotOff; off += 6) {
      traceWallLine(g, x0, x1, off); g.stroke();
    }
    g.restore();

    // 7 iconic open semicircular bay-view arches punched along the RF brick arcade!
    const archCount = 7;
    const span = (x1 - x0 - 20) / archCount;
    for (let i = 0; i < archCount; i++) {
      const cx = x0 + 10 + (i + 0.5) * span;
      const wy = wallYAt(cx);
      const ang = wallAngleAt(cx);
      g.save();
      g.translate(cx, wy - 48);
      g.rotate(ang);
      // Open bay water & sky glimpse through the brick archway
      g.beginPath();
      g.arc(0, -3, 12.5, Math.PI, 0);
      g.lineTo(12.5, 13);
      g.lineTo(-12.5, 13);
      g.closePath();
      g.fillStyle = FX.fade(g, 0, -16, 0, 14, ["#0f4c75", "#093456", "#07253e"]);
      g.fill();
      g.strokeStyle = INK; g.lineWidth = 1.6; g.stroke();
      // Shimmering water highlight inside arch + steel safety railing bars
      g.fillStyle = "rgba(125, 211, 252, 0.34)";
      g.fillRect(-9, 3, 18, 1.8);
      g.fillRect(-6, 7, 12, 1.5);
      g.strokeStyle = "rgba(226, 232, 240, 0.52)"; g.lineWidth = 1.0;
      g.beginPath();
      g.moveTo(-12, 6); g.lineTo(12, 6);
      for (let rx = -8; rx <= 8; rx += 4) { g.moveTo(rx, 6); g.lineTo(rx, 13); }
      g.stroke();
      // Stone keystone accent at top of brick arch
      g.fillStyle = "#e2ccb0";
      g.fillRect(-2.5, -17, 5, 4);
      g.restore();
    }

    // Crisp stone coping cornice along top of RF Brick Arcade
    traceWallBand(g, x0, x1, 20, archTopOff - 4, archTopOff + 1);
    FX.ink(g, "#d8c3a5", 1.6, INK);
    g.restore();
  }

  function paintPark(g, park) {
    const pk = park || DEFAULT_BALLPARKS[0];
    const parkId = pk.id || "slug_city";
    const dims = Array.isArray(pk.dims) && pk.dims.length >= 3 ? pk.dims : [330, 405, 330];
    const lfDist = dims[0], cfDist = dims[1], rfDist = dims[2];
    const lcDist = Math.round((lfDist + cfDist) * 0.52);
    const rcDist = Math.round((rfDist + cfDist) * 0.52);
    const ox = 320, oy = 150; // 1600 x 900 offscreen layer, 960 x 600 stage centered
    g.translate(ox, oy);

    // ---- A. RETRO-MODERN MLB SKY, ASYMMETRIC LANDMARKS & STRAIGHT-FACETED MULTI-TIER GRANDSTANDS ----
    if (parkId === "sandlot") {
      // Warm amber/crimson golden-hour dusk sky
      g.fillStyle = FX.fade(g, 0, -oy, 0, 240, [
        [0.00, "#1c0d28"],
        [0.32, "#5e2744"],
        [0.62, "#9a342c"],
        [0.84, "#d96b38"],
        [1.00, "#f5a142"]
      ]);
      g.fillRect(-ox, -oy, 1600, 460);

      g.fillStyle = "rgba(255, 224, 150, 0.08)";
      g.fillRect(-ox, 16, 1600, 14);
      g.fillRect(-ox, 44, 1600, 10);

      // Radiant setting sun disc + Ben-Day halftone golden halo behind left-center
      const sunGrad = g.createRadialGradient(268, 94, 14, 268, 94, 420);
      sunGrad.addColorStop(0, "rgba(255, 242, 190, 0.78)");
      sunGrad.addColorStop(0.24, "rgba(245, 161, 66, 0.44)");
      sunGrad.addColorStop(0.58, "rgba(200, 90, 56, 0.16)");
      sunGrad.addColorStop(1, "rgba(0,0,0,0)");
      g.fillStyle = sunGrad;
      g.fillRect(-ox, -80, 1600, 320);
      if (FX.halftone) FX.halftone(g, 268, 90, 175, "#fde047", 0.24, 10);
      g.fillStyle = "rgba(255, 245, 200, 0.90)";
      FX.disc(g, 268, 86, 40); g.fill();

      // Classic neighborhood brick townhouses, oaks & wooden water tower behind park perimeter
      g.fillStyle = "#240f22";
      for (let i = 0; i < 34; i++) {
        const hx = -ox + i * 48 + FX.rnd(i * 19) * 14;
        if (hx > 348 && hx < 612) continue;
        const hw = 30 + FX.rnd(i * 31) * 26;
        const hh = 24 + FX.rnd(i * 43) * 28;
        const baseY = wallYAt(hx + hw * 0.5) - 76;
        if (i % 4 === 0) {
          FX.disc(g, hx + hw * 0.5, baseY - hh * 0.72, hw * 0.52, hh * 0.56);
          g.fill();
          g.fillRect(hx + hw * 0.42, baseY - hh * 0.35, 6, hh * 0.6);
        } else {
          g.fillRect(hx, baseY - hh, hw, hh + 24);
          FX.poly(g, [hx - 4, baseY - hh, hx + hw * 0.5, baseY - hh - 16, hx + hw + 4, baseY - hh]);
          g.fill();
          g.fillStyle = "rgba(253, 224, 71, 0.55)";
          g.fillRect(hx + 7, baseY - hh + 8, 6, 7);
          if (hw > 38) g.fillRect(hx + hw - 13, baseY - hh + 8, 6, 7);
          g.fillStyle = "#240f22";
        }
      }
      // Wooden water tower silhouette above right-center ridge
      const wtX = 786, wtBase = wallYAt(wtX) - 82;
      g.strokeStyle = "#2c1124"; g.lineWidth = 2.6;
      g.beginPath();
      g.moveTo(wtX - 18, wtBase); g.lineTo(wtX - 10, wtBase - 46);
      g.moveTo(wtX + 18, wtBase); g.lineTo(wtX + 10, wtBase - 46);
      g.moveTo(wtX, wtBase); g.lineTo(wtX, wtBase - 46);
      g.stroke();
      FX.box(g, wtX - 20, wtBase - 72, 40, 28, 3); FX.ink(g, "#341428", 1.5, INK);
      FX.poly(g, [wtX - 24, wtBase - 72, wtX, wtBase - 88, wtX + 24, wtBase - 72]); FX.ink(g, "#260f1e", 1.5, INK);

      // Warm golden-hour timber/brick straight-faceted MLB grandstands (LF & RF flanks)
      for (const [gx0, gx1] of [[-ox, 384], [576, 1280]]) {
        traceWallBand(g, gx0, gx1, 28, -106, -72);
        FX.ink(g, FX.fade(g, 0, 50, 0, 150, ["#2e1518", "#482220"]), 2, INK);
        traceWallBand(g, gx0, gx1, 28, -72, -32);
        FX.ink(g, FX.fade(g, 0, 86, 0, 220, ["#40201c", "#633024"]), 2, INK);
        traceWallBand(g, gx0, gx1, 28, -77, -67);
        FX.ink(g, "#2a1216", 1.6, INK);
        traceWallBand(g, gx0, gx1, 28, -76, -74.5);
        g.fillStyle = PAL.flameHot; g.fill();
      }
      // Draped golden string-light cables along right-field timber poles
      g.strokeStyle = "rgba(38, 15, 26, 0.78)";
      g.lineWidth = 1.6;
      const poles = [-200, 45, 290, 670, 915, 1160];
      for (let i = 0; i < poles.length - 1; i++) {
        if (poles[i] === 290 && poles[i + 1] === 670) continue;
        const p1 = poles[i], p2 = poles[i + 1];
        const y1 = wallYAt(p1) - 104, y2 = wallYAt(p2) - 104;
        const my = (y1 + y2) * 0.5 + 18;
        g.beginPath(); g.moveTo(p1, y1); g.quadraticCurveTo((p1 + p2) * 0.5, my, p2, y2); g.stroke();
        for (let b = 1; b <= 9; b++) {
          const u = b / 10;
          const bx = FX.lerp(p1, p2, u);
          const by = FX.lerp(y1, y2, u) + Math.sin(u * Math.PI) * 9;
          g.fillStyle = "#fffbeb";
          FX.disc(g, bx, by, 2.5); g.fill();
        }
      }
      for (const px of poles) {
        const py = wallYAt(px);
        g.fillStyle = "#4a2518";
        g.fillRect(px - 3, py - 112, 6, 82);
      }
      paintCurvedFasciaText(g, ["SUNSET SANDLOT", "MONSTER WALL", "PLAY BALL", "SLUG CITY"], -71.5, "#fde047");

    } else if (parkId === "harbor") {
      // Deep maritime twilight navy-to-cyan dusk sky
      g.fillStyle = FX.fade(g, 0, -oy, 0, 230, [
        [0.00, "#071428"],
        [0.36, "#0b2442"],
        [0.68, "#103b66"],
        [0.88, "#1e6fa4"],
        [1.00, "#38bdf8"]
      ]);
      g.fillRect(-ox, -oy, 1600, 450);

      const seaGlow = g.createRadialGradient(780, 118, 12, 780, 118, 460);
      seaGlow.addColorStop(0, "rgba(125, 211, 252, 0.36)");
      seaGlow.addColorStop(0.55, "rgba(14, 116, 144, 0.16)");
      seaGlow.addColorStop(1, "rgba(0,0,0,0)");
      g.fillStyle = seaGlow;
      g.fillRect(-ox, -60, 1600, 280);
      if (FX.halftone) FX.halftone(g, 760, 108, 170, "#38bdf8", 0.20, 10);

      // Distant coastal headland + harbor shipping cranes behind LF
      g.fillStyle = "#081c34";
      FX.poly(g, [-ox, 190, -140, 108, 70, 98, 250, 74, 390, 96, 390, 220, -ox, 220]);
      g.fill();
      g.strokeStyle = "#102e52"; g.lineWidth = 2.4;
      for (const cx of [-80, 46, 210]) {
        const cy = wallYAt(cx) - 118;
        g.beginPath();
        g.moveTo(cx - 10, cy + 28); g.lineTo(cx, cy - 22); g.lineTo(cx + 10, cy + 28);
        g.moveTo(cx - 24, cy - 12); g.lineTo(cx + 34, cy - 26);
        g.moveTo(cx + 28, cy - 24); g.lineTo(cx + 28, cy + 4);
        g.stroke();
        g.fillStyle = "#fde047"; FX.disc(g, cx + 34, cy - 26, 2.0); g.fill();
      }

      // Shimmering open Bay Water beyond right-center & right-field!
      g.save();
      g.beginPath();
      g.moveTo(570, 82);
      g.lineTo(1280, 82);
      const bayXs = wallVertices(570, 1280);
      for (let i = bayXs.length - 1; i >= 0; i--) g.lineTo(bayXs[i], wallYAt(bayXs[i]) - 28);
      g.closePath();
      g.fillStyle = FX.fade(g, 0, 82, 0, 250, ["#0b3c60", "#082f4e", "#07253e"]);
      g.fill();
      g.clip();
      for (let w = 0; w < 64; w++) {
        const wx = 580 + FX.rnd(w * 23.7) * 680;
        const wy = 90 + FX.rnd(w * 41.3) * 150;
        const wl = 14 + FX.rnd(w * 13.1) * 32;
        g.fillStyle = w % 3 === 0 ? "rgba(125, 211, 252, 0.34)" : "rgba(56, 189, 248, 0.18)";
        g.fillRect(wx, wy, wl, 1.8);
      }
      g.restore();

      // Left-field straight-faceted 2-deck harbor stands + steel roof canopy (x = -ox .. 384)
      traceWallBand(g, -ox, 384, 28, -112, -74);
      FX.ink(g, FX.fade(g, 0, 42, 0, 140, ["#091c34", "#123254"]), 2, INK);
      traceWallBand(g, -ox, 384, 28, -74, -32);
      FX.ink(g, FX.fade(g, 0, 80, 0, 220, ["#0d2846", "#184269"]), 2, INK);
      traceWallBand(g, -ox, 384, 28, -78, -68);
      FX.ink(g, "#07182c", 1.5, INK);
      traceWallBand(g, -ox, 384, 28, -76, -74);
      g.fillStyle = PAL.cyanNeon; g.fill();
      paintStadiumCanopy(g, -ox, 384, PAL.cyanRim);
      paintCurvedFasciaText(g, ["HARBOR BAY", "SPLASH HIT", "SLUG CITY"], -72, "#7dd3fc");

      // Sailboat silhouettes bobbing in McCovey-style RF Bay + Iconic Red-and-White Striped Lighthouse!
      for (const [bx, sc] of [[662, 0.88], [752, 0.72], [938, 0.86]]) {
        const by = wallYAt(bx) - 82;
        FX.poly(g, [bx, by, bx, by - 26 * sc, bx + 14 * sc, by - 4 * sc]); FX.ink(g, "#f1f5f9", 1.1, INK);
        FX.poly(g, [bx - 2, by - 2, bx - 2, by - 20 * sc, bx - 10 * sc, by - 4 * sc]); FX.ink(g, "#cbd5e1", 1.0, INK);
        FX.poly(g, [bx - 12 * sc, by, bx + 15 * sc, by, bx + 10 * sc, by + 5 * sc, bx - 9 * sc, by + 5 * sc]); FX.ink(g, "#0f172a", 1.1, INK);
      }

      const lhx = 840, lhy = wallYAt(lhx) - 66;
      g.fillStyle = "#1e293b";
      FX.poly(g, [lhx - 34, lhy + 2, lhx - 24, lhy - 8, lhx + 24, lhy - 8, lhx + 34, lhy + 2]);
      g.fill();
      const bands = [
        [0, 18, "#f8fafc"], [18, 36, "#dc2626"], [36, 54, "#f8fafc"], [54, 72, "#dc2626"], [72, 88, "#f8fafc"]
      ];
      for (const [y0, y1, col] of bands) {
        const w0 = FX.lerp(13, 8, y0 / 88);
        const w1 = FX.lerp(13, 8, y1 / 88);
        FX.poly(g, [lhx - w0, lhy - 8 - y0, lhx + w0, lhy - 8 - y0, lhx + w1, lhy - 8 - y1, lhx - w1, lhy - 8 - y1]);
        FX.ink(g, col, 1.4, INK);
      }
      g.fillStyle = "#080d1a"; g.fillRect(lhx - 11, lhy - 99, 22, 4);
      g.fillStyle = "#fef08a"; g.fillRect(lhx - 7, lhy - 111, 14, 12);
      FX.poly(g, [lhx - 9, lhy - 111, lhx, lhy - 122, lhx + 9, lhy - 111]);
      FX.ink(g, "#dc2626", 1.4, INK);

      // Oracle Park–inspired Right-Field Brick Bay Arcade with open arches overlooking the water!
      paintOracleBrickArcade(g);

    } else if (parkId === "dome") {
      // Indoor MLB Retractable-Roof Cyber Dome (Globe Life / Trop inspired angular steel trusses!)
      g.fillStyle = FX.fade(g, 0, -oy, 0, 240, [
        [0.00, "#08051a"],
        [0.36, "#140a34"],
        [0.72, "#21114d"],
        [1.00, "#4c1d95"]
      ]);
      g.fillRect(-ox, -oy, 1600, 460);

      if (FX.halftone) FX.halftone(g, 480, 96, 220, "#e879f9", 0.14, 10);

      // Angular geometric retractable-roof steel MLB box trusses spanning cleanly across the upper sky (NO curved ovals!)
      g.save();
      const trussLevels = [-118, -68, -22, 20];
      for (let ti = 0; ti < trussLevels.length; ti++) {
        const ty = trussLevels[ti];
        const peakY = ty - 28;
        const beamH = ti === 0 ? 14 : 10;
        // Main polygonal A-frame steel roof chord (left slope -> flat center span -> right slope)
        const topPts = [[-ox, ty + 62], [110, ty + 14], [320, peakY], [640, peakY], [850, ty + 14], [1280, ty + 62]];
        g.strokeStyle = ti % 2 === 0 ? "rgba(0, 229, 255, 0.56)" : "rgba(192, 132, 252, 0.52)";
        g.lineWidth = ti === 0 ? 4.2 : 2.6;
        g.beginPath();
        for (let k = 0; k < topPts.length; k++) {
          if (k === 0) g.moveTo(topPts[k][0], topPts[k][1]); else g.lineTo(topPts[k][0], topPts[k][1]);
        }
        g.stroke();
        // Lower parallel steel chord + crisp diagonal Pratt truss web struts!
        g.strokeStyle = "rgba(148, 163, 184, 0.34)";
        g.lineWidth = 1.6;
        g.beginPath();
        for (let k = 0; k < topPts.length; k++) {
          if (k === 0) g.moveTo(topPts[k][0], topPts[k][1] + beamH); else g.lineTo(topPts[k][0], topPts[k][1] + beamH);
        }
        g.stroke();
        g.strokeStyle = "rgba(56, 189, 248, 0.28)";
        g.lineWidth = 1.2;
        for (let k = 0; k < topPts.length - 1; k++) {
          const [xA, yA] = topPts[k], [xB, yB] = topPts[k + 1];
          const segs = 5;
          for (let s = 0; s < segs; s++) {
            const u0 = s / segs, u1 = (s + 1) / segs;
            const px0 = FX.lerp(xA, xB, u0), py0 = FX.lerp(yA, yB, u0);
            const px1 = FX.lerp(xA, xB, u1), py1 = FX.lerp(yA, yB, u1);
            g.beginPath();
            g.moveTo(px0, py0); g.lineTo(px1, py1 + beamH);
            g.moveTo(px1, py1); g.lineTo(px0, py0 + beamH);
            g.stroke();
          }
        }
      }
      // Crisp straight structural steel vertical/angled dome columns supporting the retractable roof
      for (let colX = -220; colX <= 1180; colX += 140) {
        if (colX > 340 && colX < 620) continue;
        g.strokeStyle = "rgba(148, 163, 184, 0.26)";
        g.lineWidth = 3.2;
        g.beginPath(); g.moveTo(colX, -148); g.lineTo(colX, wallYAt(colX) - 108); g.stroke();
      }
      // Linear suspended LED catwalk light bars inside dome ceiling
      g.strokeStyle = "rgba(0, 229, 255, 0.80)";
      g.lineWidth = 3.4;
      g.beginPath(); g.moveTo(140, -18); g.lineTo(820, -18); g.stroke();
      g.strokeStyle = "rgba(232, 121, 249, 0.72)";
      g.lineWidth = 2.6;
      g.beginPath(); g.moveTo(40, 14); g.lineTo(920, 14); g.stroke();
      g.restore();

      // Straight-faceted 2-deck cyber MLB stadium grandstands + electric-cyan & magenta LED ribbon fascia!
      for (const [gx0, gx1] of [[-ox, 384], [576, 1280]]) {
        traceWallBand(g, gx0, gx1, 28, -112, -74);
        FX.ink(g, FX.fade(g, 0, 42, 0, 145, ["#0f0726", "#1d1046"]), 2.2, INK);
        traceWallBand(g, gx0, gx1, 28, -74, -32);
        FX.ink(g, FX.fade(g, 0, 84, 0, 220, ["#160c36", "#27175e"]), 2.2, INK);
        traceWallBand(g, gx0, gx1, 28, -79, -68);
        FX.ink(g, "#0b0520", 1.5, INK);
        traceWallBand(g, gx0, gx1, 28, -79, -76);
        g.fillStyle = "#e879f9"; g.fill();
        traceWallBand(g, gx0, gx1, 28, -70, -68);
        g.fillStyle = PAL.cyanNeon; g.fill();
        paintStadiumCanopy(g, gx0, gx1, "#e879f9");
      }
      paintCurvedFasciaText(g, ["NEON SKYLINE", "HYPER TURF", "BARREL ZONE", "SLUG CITY"], -73, "#00e5ff");

    } else {
      // SLUG CITY PARK (Camden Yards–inspired Dusk Retro-Modern MLB Ballpark!)
      g.fillStyle = FX.fade(g, 0, -oy, 0, 225, [
        [0.00, PAL.navyDark],
        [0.28, PAL.navyMid],
        [0.48, PAL.navyLit],
        [0.66, PAL.duskPlum],
        [0.84, PAL.duskCoral],
        [1.00, PAL.duskGold]
      ]);
      g.fillRect(-ox, -oy, 1600, 440);

      g.fillStyle = "rgba(245, 161, 66, 0.08)";
      g.fillRect(-ox, 18, 1600, 14);
      g.fillRect(-ox, 46, 1600, 10);
      const sunGrad = g.createRadialGradient(480, 124, 24, 480, 124, 580);
      sunGrad.addColorStop(0, "rgba(245, 161, 66, 0.36)");
      sunGrad.addColorStop(0.45, "rgba(200, 90, 56, 0.16)");
      sunGrad.addColorStop(1, "rgba(0,0,0,0)");
      g.fillStyle = sunGrad;
      g.fillRect(-ox, -60, 1600, 290);
      if (FX.halftone) FX.halftone(g, 480, 118, 250, PAL.duskGold, 0.20, 10);

      // Iconic Dusk Art-Deco Slug City skyline rising behind LF / LCF!
      for (let i = 0; i < 24; i++) {
        const bx = -ox + i * 34 + FX.rnd(i * 13) * 12;
        if (bx > 365) continue;
        const bw = 20 + FX.rnd(i * 29) * 30;
        const bh = 36 + FX.rnd(i * 47) * 76;
        const rimY = wallYAt(bx + bw * 0.5) - 114;
        g.fillStyle = i % 3 === 0 ? "#121a36" : "#172142";
        g.fillRect(bx, rimY - bh, bw, bh + 34);
        g.strokeStyle = INK; g.lineWidth = 1.4;
        g.strokeRect(bx, rimY - bh, bw, bh + 20);
        if (bh > 68) {
          g.fillStyle = "#121a36";
          g.fillRect(bx + bw * 0.2, rimY - bh - 12, bw * 0.6, 12);
          g.fillRect(bx + bw * 0.46, rimY - bh - 26, 2.6, 14);
        }
        g.fillStyle = "rgba(245, 161, 66, 0.24)";
        g.fillRect(bx + 1, rimY - bh + 1, 2.5, bh - 2);
        for (let wy = rimY - bh + 6; wy < rimY - 6; wy += 8) {
          for (let wx = bx + 5; wx < bx + bw - 6; wx += 6.5) {
            const rv = FX.rnd(wx * 3.1 + wy * 7.7);
            if (rv > 0.56) {
              g.fillStyle = rv > 0.86 ? "rgba(56, 189, 248, 0.42)" : "rgba(253, 224, 71, 0.44)";
              g.fillRect(wx, wy, 3, 4);
            }
          }
        }
      }

      // Iconic Camden Yards–inspired Deep-Red Brick Right-Field Warehouse rising behind RF!
      paintCamdenWarehouse(g);

      // Straight-faceted 2-deck MLB grandstands + concrete mezzanine fascia + steel roof canopy (LF & RF flanks)
      for (const [gx0, gx1] of [[-ox, 384], [576, 1280]]) {
        traceWallBand(g, gx0, gx1, 28, -112, -74);
        FX.ink(g, FX.fade(g, 0, 44, 0, 160, ["#0e1730", "#1a284c"]), 2.2, INK);
        traceWallBand(g, gx0, gx1, 28, -74, -32);
        FX.ink(g, FX.fade(g, 0, 86, 0, 220, ["#14203d", "#24365e"]), 2.2, INK);
        // Concrete mezzanine fascia band with neon-cyan & metallic-gold LED strips
        traceWallBand(g, gx0, gx1, 28, -79, -68);
        FX.ink(g, "#0b1429", 1.8, INK);
        traceWallBand(g, gx0, gx1, 28, -79, -77);
        g.fillStyle = PAL.cyanNeon; g.fill();
        traceWallBand(g, gx0, gx1, 28, -70, -68);
        g.fillStyle = PAL.goldBright; g.fill();
        if (gx1 <= 400) {
          paintStadiumCanopy(g, gx0, gx1, PAL.goldBright);
        } else {
          // Lower cantilevered concrete mezzanine deck overhang on RF so the Camden Warehouse towers clearly behind!
          traceWallBand(g, gx0, gx1, 28, -116, -110);
          FX.ink(g, "#1e293b", 1.6, INK);
        }
      }
      paintCurvedFasciaText(g, ["SLUG CITY", "BARREL ZONE", "PLAY BALL", "CAMDEN DECK"], -73, "#fffbeb");
    }

    // Subtle atmospheric dusk haze + straight-faceted concrete deck risers & overhang shadows
    {
      const hazeCol = parkId === "dome" ? "rgba(168, 85, 247, 0.14)"
        : (parkId === "harbor" ? "rgba(56, 189, 248, 0.14)"
        : (parkId === "sandlot" ? "rgba(251, 146, 60, 0.16)" : "rgba(245, 161, 66, 0.14)"));
      const hz = g.createLinearGradient(0, -10, 0, 125);
      hz.addColorStop(0, "rgba(0,0,0,0)");
      hz.addColorStop(0.55, hazeCol);
      hz.addColorStop(1, "rgba(0,0,0,0)");
      g.fillStyle = hz;
      g.fillRect(-ox, -10, 1600, 135);
      paint3DDeckDepth(g, -ox, 384, parkId);
      if (parkId !== "harbor") {
        paint3DDeckDepth(g, 576, 1280, parkId);
      }
    }

    // ---- B. STRAIGHT VERTICAL MLB SECTION AISLES, YELLOW FOUL-LINE SEATS & MULTI-TIER CROWD ----
    const shirts = parkId === "dome"
      ? ["#e879f9", "#00e5ff", "#fde047", "#fffbeb", "#a855f7", "#38bdf8", "#fb7185"]
      : ["#dc2626", "#1d63dc", "#fde047", "#fffbeb", "#16a34a", "#f97316", "#0284c7", "#f59e0b", "#cbd5e1"];
    const caps = parkId === "dome"
      ? ["#00e5ff", "#e879f9", "#091124", "#fde047"]
      : ["#0e3b8c", "#8c1320", "#091124", "#d97706", "#166534"];

    // Crisp vertical MLB concrete section stairways & yellow foul-line seats near LF/RF corners!
    const standRanges = parkId === "harbor" ? [[-ox, 382]] : [[-ox, 382], [578, 1280]];
    for (const [sx0, sx1] of standRanges) {
      g.save();
      traceWallBand(g, sx0, sx1, 28, -110, -34);
      g.clip();
      // Classic MLB yellow foul-line corner seats near LF (x < 140) and RF (x > 820)
      if (parkId !== "dome") {
        g.fillStyle = "rgba(250, 204, 21, 0.16)";
        if (sx0 < 140) g.fillRect(sx0, 50, 140 - sx0, 220);
        if (sx1 > 820) g.fillRect(820, 50, sx1 - 820, 220);
      }
      // Straight vertical concrete section aisles with thin safety handrails
      for (let ax = Math.ceil(sx0 / 96) * 96; ax <= sx1; ax += 96) {
        if (ax > 362 && ax < 598) continue;
        const wy = wallYAt(ax);
        g.fillStyle = "rgba(226, 232, 240, 0.16)";
        g.fillRect(ax - 4.5, wy - 110, 9, 76);
        g.strokeStyle = "rgba(8, 13, 26, 0.48)"; g.lineWidth = 1;
        g.strokeRect(ax - 4.5, wy - 110, 9, 76);
        g.strokeStyle = "rgba(250, 204, 21, 0.45)"; g.lineWidth = 1.1;
        g.beginPath(); g.moveTo(ax, wy - 108); g.lineTo(ax, wy - 36); g.stroke();
      }
      g.restore();
    }

    // Upper deck comic crowd rows (strictly cleared outside dead-CF Batter's Eye x = 374..586!)
    const upperMaxX = parkId === "harbor" ? 374 : 1280;
    for (let row = 0; row < 3; row++) {
      for (let i = 0; i < 120; i++) {
        const x = -ox + i * 13.4 + (row % 2) * 6.5 + FX.rnd(i * 11 + row) * 3;
        if (x > upperMaxX) continue;
        if (x > 372 && x < 588) continue;
        const y = wallYAt(x) - 103 + row * 8.6;
        const shirt = shirts[Math.floor(FX.rnd(i * 23 + row * 17) * shirts.length)];
        const skin = FX.rnd(i + row * 5) > 0.45 ? "#e6bea0" : "#8d5b3c";
        const cap = FX.rnd(i * 7 + row) > 0.42 ? caps[Math.floor(FX.rnd(i * 13 + row) * caps.length)] : null;
        g.globalAlpha = 0.72 + row * 0.06;
        drawComicFan(g, x, y, 0.64, shirt, skin, cap, false, 0, false, { upperTint: true });
      }
    }
    g.globalAlpha = 1;

    // Lower bowl comic crowd rows (strictly cleared outside dead-CF Batter's Eye x = 374..586!)
    const maxCrowdX = parkId === "harbor" ? 374 : 1280;
    for (let row = 0; row < 3; row++) {
      for (let i = 0; i < 128; i++) {
        const x = -ox + i * 12.6 + (row % 2) * 6.2 + FX.rnd(i * 9 + row) * 2.5;
        if (x > maxCrowdX) continue;
        if (x > 372 && x < 588) continue;
        const y = wallYAt(x) - 64 + row * 8.8;
        const shirt = shirts[Math.floor(FX.rnd(i * 31 + row * 7) * shirts.length)];
        const skin = FX.rnd(i + row * 3) > 0.42 ? "#f1c9a5" : "#8d5b3c";
        const cap = FX.rnd(i * 5 + row * 11) > 0.35 ? caps[Math.floor(FX.rnd(i * 19 + row) * caps.length)] : null;
        g.globalAlpha = 0.85 + row * 0.05;
        drawComicFan(g, x, y, 0.82, shirt, skin, cap, false, 0, false);
      }
    }
    g.globalAlpha = 1;

    // Iconic Dark Matte MLB Batter's Eye directly behind dead Center Field (x = 385..575)!
    paintBattersEye(g, parkId);

    // Metallic safety railing above LF & RF outfield wall tops
    g.strokeStyle = "rgba(255, 251, 235, 0.44)";
    g.lineWidth = 1.6;
    for (const [rx0, rx1] of standRanges) {
      traceWallLine(g, rx0, rx1, -38);
      g.stroke();
    }

    // ---- C. DRAMATIC ANGLED STEEL LATTICE LIGHT TOWERS ----
    if (parkId !== "dome") {
      const towers = [
        { x: -160, tilt: 0.10 },
        { x: 118,  tilt: 0.08 },
        { x: 842,  tilt: -0.08 },
        { x: 1120, tilt: -0.10 }
      ];
      for (const tw of towers) {
        const lx = tw.x;
        const baseY = wallYAt(lx) - 108;
        const h = 158;
        g.save();
        g.translate(lx, baseY);
        g.rotate(tw.tilt);
        g.strokeStyle = INK; g.lineWidth = 6.5;
        g.beginPath();
        g.moveTo(-9, 0); g.lineTo(-4, -h + 26);
        g.moveTo(9, 0);  g.lineTo(4, -h + 26);
        g.stroke();
        g.strokeStyle = parkId === "sandlot" ? "#5c3020" : "#273558"; g.lineWidth = 3.6;
        g.beginPath();
        g.moveTo(-9, 0); g.lineTo(-4, -h + 26);
        g.moveTo(9, 0);  g.lineTo(4, -h + 26);
        g.stroke();
        g.strokeStyle = parkId === "sandlot" ? "#7c422c" : "#3e5280"; g.lineWidth = 1.5;
        for (let ty = -h + 32; ty < -6; ty += 15) {
          const wAt = FX.lerp(4.5, 8.5, (ty + h) / h);
          g.beginPath();
          g.moveTo(-wAt, ty); g.lineTo(wAt, ty + 13);
          g.moveTo(wAt, ty);  g.lineTo(-wAt, ty + 13);
          g.stroke();
        }
        chamferBox(g, -42, -h - 6, 84, 36, 5);
        FX.ink(g, parkId === "sandlot" ? "#3b1d17" : "#121c36", 2.2, INK);
        chamferBox(g, -40, -h - 4, 80, 32, 4);
        g.strokeStyle = parkId === "sandlot" ? "#fb923c" : "#38bdf8";
        g.lineWidth = 1.2; g.stroke();
        for (let r = 0; r < 3; r++) {
          for (let c = 0; c < 7; c++) {
            const bx = -30 + c * 10.0, by = -h + 2 + r * 10.0;
            g.fillStyle = "#fffbeb";
            FX.disc(g, bx, by, 3.2); g.fill();
            g.fillStyle = "rgba(253, 224, 71, 0.35)";
            FX.disc(g, bx, by, 4.6); g.fill();
          }
        }
        g.restore();
      }
    }

    // ---- D. CLASSIC FRAMED MLB CENTER-FIELD JUMBOTRON MOUNTED ATOP THE BATTER'S EYE ----
    const archStroke = parkId === "dome" ? "#e879f9" : (parkId === "harbor" ? PAL.cyanRim : (parkId === "sandlot" ? PAL.flameHot : PAL.goldBright));
    const archFill = parkId === "dome" ? "#1a0e3d" : (parkId === "harbor" ? "#09233c" : (parkId === "sandlot" ? "#341616" : PAL.navyMid));
    g.fillStyle = archFill;
    g.fillRect(398, 84, 16, 26); g.strokeStyle = INK; g.lineWidth = 2; g.strokeRect(398, 84, 16, 26);
    g.fillRect(546, 84, 16, 26); g.strokeRect(546, 84, 16, 26);
    FX.poly(g, [366, 14, 404, 0, 556, 0, 594, 14]);
    FX.ink(g, archFill, 2.2, INK);
    FX.poly(g, [370, 14, 406, 2, 554, 2, 590, 14]);
    g.strokeStyle = archStroke; g.lineWidth = 1.4; g.stroke();
    for (let bx = 382; bx <= 578; bx += 28) {
      const by = (bx < 408 || bx > 552) ? 9 : 4.5;
      FX.disc(g, bx, by, 2.0);
      g.fillStyle = "#fffbeb"; g.fill();
    }
    FX.text(g, String(pk.name || "SLUG CITY PARK").toUpperCase(), 480, 9, {
      size: 8.5, weight: 900, font: FONT, color: PAL.goldCream, line: INK, width: 2, fit: 158
    });
    chamferBox(g, 352, 13, 256, 88, 10);
    FX.ink(g, PAL.navyDark, 2.8, INK);
    chamferBox(g, 354, 15, 252, 84, 9);
    g.strokeStyle = archStroke; g.lineWidth = 1.8; g.stroke();
    for (const [cx, cy] of [[358, 19], [602, 19], [358, 95], [602, 95]]) {
      FX.poly(g, [cx, cy - 4.5, cx + 4.5, cy, cx, cy + 4.5, cx - 4.5, cy]);
      FX.ink(g, PAL.cyanNeon, 1.2, INK);
    }
    g.fillStyle = "#1d63dc"; g.fillRect(357, 23, 4, 68);
    g.fillStyle = "#d62839"; g.fillRect(599, 23, 4, 68);

    // ---- E. STRAIGHT-FACETED 5-SEGMENT MLB OUTFIELD WALL (wallYAt(x) - 34 to wallYAt(x)) ----
    g.save();
    traceWallBand(g, -ox, 1280, 20, -34, 0);
    if (parkId === "sandlot") {
      g.fillStyle = FX.fade(g, 0, 140, 0, 224, ["#a43c1a", "#7c2d12", "#551c0a"]);
    } else if (parkId === "harbor") {
      g.fillStyle = FX.fade(g, 0, 140, 0, 224, ["#135678", "#0f3d56", "#072538"]);
    } else if (parkId === "dome") {
      g.fillStyle = FX.fade(g, 0, 140, 0, 224, ["#2e2178", "#1e1b4b", "#100c2d"]);
    } else {
      g.fillStyle = FX.fade(g, 0, 140, 0, 224, ["#155d3a", "#10452b", "#0b301d"]);
    }
    g.fill();
    g.clip();

    // 2-tone cel shadow along lower padded outfield wall
    traceWallBand(g, -ox, 1280, 24, -12, 0);
    g.fillStyle = "rgba(8, 13, 26, 0.22)";
    g.fill();

    // Park-specific outfield wall texture & panel joints
    if (parkId === "sandlot") {
      g.strokeStyle = "rgba(255, 224, 188, 0.24)";
      g.lineWidth = 1;
      for (let off = -28; off < 0; off += 6.5) {
        traceWallLine(g, -ox, 1280, off);
        g.stroke();
      }
      for (let row = 0; row < 5; row++) {
        const o0 = -34 + row * 6.5;
        const shift = (row % 2) * 8;
        for (let bx = -ox + shift; bx < 1280; bx += 16) {
          const wy = wallYAt(bx);
          g.beginPath(); g.moveTo(bx, wy + o0); g.lineTo(bx, wy + o0 + 6.5); g.stroke();
        }
      }
    } else if (parkId === "harbor") {
      g.strokeStyle = "rgba(186, 230, 253, 0.20)";
      g.lineWidth = 1.1;
      for (let wx = -ox; wx <= 1280; wx += 34) {
        const wy = wallYAt(wx);
        g.beginPath(); g.moveTo(wx, wy - 34); g.lineTo(wx, wy); g.stroke();
      }
      traceWallBand(g, -ox, 1280, 24, -8, -5);
      g.fillStyle = "rgba(56, 189, 248, 0.38)"; g.fill();
    } else if (parkId === "dome") {
      g.strokeStyle = "rgba(232, 121, 249, 0.22)";
      g.lineWidth = 1.1;
      for (let wx = -ox; wx <= 1280; wx += 32) {
        const wy = wallYAt(wx);
        g.beginPath(); g.moveTo(wx, wy - 34); g.lineTo(wx, wy); g.stroke();
      }
      traceWallBand(g, -ox, 1280, 24, -10, -7);
      g.fillStyle = "#e879f9"; g.fill();
      traceWallBand(g, -ox, 1280, 24, -4, -1.2);
      g.fillStyle = PAL.cyanNeon; g.fill();
    } else {
      g.strokeStyle = "rgba(8, 13, 26, 0.32)";
      g.lineWidth = 1.4;
      for (let wx = -ox; wx <= 1280; wx += 28) {
        const wy = wallYAt(wx);
        g.beginPath(); g.moveTo(wx, wy - 34); g.lineTo(wx, wy); g.stroke();
      }
    }

    // Crisp vertical crease lines emphasizing MLB power-alley architectural corners (x = 225, 385, 575, 735)
    g.strokeStyle = "rgba(255, 251, 235, 0.26)";
    g.lineWidth = 1.8;
    for (const cx of [225, 385, 575, 735]) {
      const wy = wallYAt(cx);
      g.beginPath(); g.moveTo(cx, wy - 34); g.lineTo(cx, wy); g.stroke();
    }

    // Dark matte Batter's Eye lower wall band behind dead CF (x = 385..575)
    const eyeFill = parkId === "dome" ? "#0b0720" : (parkId === "harbor" ? "#061d2d" : (parkId === "sandlot" ? "#0a2a19" : "#072214"));
    traceWallBand(g, 385, 575, 12, -34, 0);
    g.fillStyle = eyeFill; g.fill();
    g.strokeStyle = "rgba(255, 251, 235, 0.16)"; g.lineWidth = 1.3; g.stroke();

    // Facet-aligned Retro-Modern Halftone Outfield Sponsor Billboards (skipping LF Monster on Sandlot!)
    const adSlotsByPark = {
      sandlot: [
        [-210, "#f97316", "SANDLOT BBQ", INK], [-86, "#fde047", "ROOT BEER", INK],
        [324, "#f59e0b", "BARREL CO.", INK],
        [638, "#fb923c", "GOLDEN HOUR", INK], [812, "#b91c1c", "BRICKYARD", "#fffbeb"],
        [1046, "#fde047", "DIAMOND CLUB", INK], [1170, "#dc2626", "SLUG CITY", "#fffbeb"]
      ],
      harbor: [
        [-210, "#38bdf8", "HARBOR BAY", INK], [-86, "#0284c7", "PIER 42", "#fffbeb"],
        [142, "#fde047", "LIGHTNING BREW", INK], [320, "#0ea5e9", "BAY BREEZE", "#fffbeb"],
        [642, "#00e5ff", "SPLASH HIT", INK], [816, "#f97316", "BAY ARCADE", "#fffbeb"],
        [1046, "#38bdf8", "BARREL CO.", INK], [1170, "#0284c7", "SLUG CITY", "#fffbeb"]
      ],
      dome: [
        [-210, "#e879f9", "CYBER DOME", INK], [-86, "#00e5ff", "HYPER TURF", INK],
        [142, "#a855f7", "NEON NIGHTS", "#fffbeb"], [320, "#06b6d4", "BARREL CO.", "#fffbeb"],
        [642, "#f43f5e", "SYNTH SLUG", "#fffbeb"], [816, "#fde047", "LIGHTNING BREW", INK],
        [1046, "#00e5ff", "DIAMOND CLUB", INK], [1170, "#a855f7", "SLUG CITY", "#fffbeb"]
      ],
      slug_city: [
        [-210, "#fde047", "SLUG CITY", INK], [-86, "#dc2626", "BARREL CO.", "#fffbeb"],
        [142, "#38bdf8", "LIGHTNING BREW", INK], [320, "#1b2d56", "DIAMOND CLUB", "#fde047"],
        [642, "#00e5ff", "BIG FLY", INK], [816, "#f59e0b", "CAMDEN YARD", INK],
        [1046, "#dc2626", "BARREL CO.", "#fffbeb"], [1170, "#38bdf8", "LIGHTNING BREW", INK]
      ]
    };
    const adSlots = adSlotsByPark[parkId] || adSlotsByPark.slug_city;
    for (let i = 0; i < adSlots.length; i++) {
      const [cx, bg, label, fg] = adSlots[i];
      const cy = wallYAt(cx) - 16.5;
      const ang = wallAngleAt(cx);
      g.save();
      g.translate(cx, cy);
      g.rotate(ang);
      chamferBox(g, -46, -10.5, 92, 21, 3.5);
      FX.ink(g, bg, 1.7, INK);
      g.save();
      chamferBox(g, -45, -9.5, 90, 19, 3);
      g.clip();
      if (FX.halftone) FX.halftone(g, 34, 0, 26, fg === INK ? "#fffbeb" : PAL.goldBright, 0.22, 5);
      g.fillStyle = "rgba(255,255,255,0.16)";
      g.fillRect(-46, -10.5, 92, 7);
      g.restore();
      FX.text(g, label, 0, 0.8, { size: 9.8, weight: 900, font: FONT, color: fg, fit: 80 });
      g.restore();
    }

    // Gold-trimmed chamfered MLB Distance Plaques aligned cleanly to each wall facet!
    const markers = [[62, String(lfDist)], [244, String(lcDist)], [480, String(cfDist)], [716, String(rcDist)], [898, String(rfDist)]];
    const markerAccent = pk.accent || PAL.goldBright;
    for (const [mx, label] of markers) {
      if (parkId === "sandlot" && mx < 260) continue; // Fenway Monster has its own crisp white plaque!
      const my = wallYAt(mx) - 17;
      g.save();
      g.translate(mx, my);
      g.rotate(wallAngleAt(mx));
      chamferBox(g, -20, -9, 40, 18, 4.5);
      FX.ink(g, PAL.navyDark, 1.8, INK);
      chamferBox(g, -18.5, -7.5, 37, 15, 3.5);
      g.strokeStyle = markerAccent; g.lineWidth = 1.4; g.stroke();
      FX.text(g, label, 0, 0.8, { size: 10.5, weight: 900, font: FONT, color: markerAccent });
      g.restore();
    }
    g.restore();

    // Bold comic-ink outline around straight-faceted outfield wall
    traceWallBand(g, -ox, 1280, 20, -34, 0);
    g.strokeStyle = INK;
    g.lineWidth = 2.4;
    g.stroke();

    // 3D Extruded Faceted Outfield Wall Top Cap Ledge
    traceWallBand(g, -ox, 1280, 20, -40.8, -34.2);
    const capGrad = parkId === "dome"
      ? FX.fade(g, 0, 132, 0, 190, ["#4c1d95", "#2e1065"])
      : (parkId === "sandlot" ? FX.fade(g, 0, 132, 0, 190, ["#fed7aa", "#d97706"])
      : (parkId === "harbor" ? FX.fade(g, 0, 132, 0, 190, ["#bae6fd", "#0284c7"])
      : FX.fade(g, 0, 132, 0, 190, ["#fef3c7", "#d97706"])));
    FX.ink(g, capGrad, 1.8, INK);
    g.strokeStyle = "rgba(8, 13, 26, 0.28)";
    g.lineWidth = 1.1;
    for (let sx = -ox; sx <= 1280; sx += 56) {
      const wy = wallYAt(sx);
      g.beginPath(); g.moveTo(sx, wy - 40.5); g.lineTo(sx, wy - 34.4); g.stroke();
    }

    // Bold Yellow / Neon Home-Run Top Rail
    traceWallBand(g, -ox, 1280, 20, -35.8, -31.2);
    FX.ink(g, parkId === "dome" ? "#e879f9" : FX.fade(g, 0, 136, 0, 195, [PAL.goldBright, PAL.goldMid]), 1.7, INK);
    g.strokeStyle = "rgba(255, 254, 240, 0.80)";
    g.lineWidth = 1.3;
    traceWallLine(g, -ox, 1280, -34.8);
    g.stroke();

    // Fenway-inspired Tall Left-Field Green/Brick Monster Wall (extra +26px height on Sunset Sandlot!)
    if (parkId === "sandlot") {
      paintLeftFieldMonster(g, lfDist);
    }

    // Tall Yellow MLB Foul Poles with wire-mesh fair-side screens anchored cleanly at x = 34 & x = 926!
    const poleCol = parkId === "dome" ? PAL.cyanNeon : PAL.goldBright;
    for (const [px, dir] of [[34, 1], [926, -1]]) {
      const baseY = wallYAt(px) - (parkId === "sandlot" && px === 34 ? 60 : 34);
      const topY = baseY - 178;
      // Fair-side wire mesh screen panel
      g.fillStyle = parkId === "dome" ? "rgba(0, 229, 255, 0.22)" : "rgba(253, 224, 71, 0.24)";
      g.fillRect(dir > 0 ? px : px - 14, topY + 6, 14, baseY - topY - 10);
      g.strokeStyle = parkId === "dome" ? "rgba(0, 229, 255, 0.56)" : "rgba(253, 224, 71, 0.58)";
      g.lineWidth = 1;
      for (let fy = topY + 12; fy < baseY - 4; fy += 9) {
        g.beginPath(); g.moveTo(px, fy); g.lineTo(px + dir * 14, fy); g.stroke();
      }
      for (let fx = 4; fx <= 12; fx += 4) {
        g.beginPath(); g.moveTo(px + dir * fx, topY + 6); g.lineTo(px + dir * fx, baseY - 4); g.stroke();
      }
      // Solid cylindrical MLB foul pole shaft
      g.fillStyle = poleCol;
      g.fillRect(px - 3.2, topY, 6.4, baseY - topY + 4);
      g.strokeStyle = INK;
      g.lineWidth = 1.6;
      g.strokeRect(px - 3.2, topY, 6.4, baseY - topY + 4);
    }

    // ---- F. LUSH MLB CHECKERBOARD + RADIAL OUTFIELD TURF & STIPPLED FACETED WARNING TRACK ----
    g.save();
    const fieldXs = wallVertices(-ox, 1280);
    g.beginPath();
    for (let i = 0; i < fieldXs.length; i++) {
      const x = fieldXs[i];
      const y = wallYAt(x);
      if (i === 0) g.moveTo(x, y); else g.lineTo(x, y);
    }
    g.lineTo(1280, SH + oy);
    g.lineTo(-ox, SH + oy);
    g.closePath();

    const turfCols = parkId === "dome"
      ? ["#0fa968", "#1fc25a", "#149043"]
      : (parkId === "sandlot" ? ["#3b7b2b", "#579b3b", "#3a7828"]
      : (parkId === "harbor" ? ["#18643c", "#298a54", "#1b693e"]
      : ["#216c30", "#38943f", "#277331"]));
    g.fillStyle = FX.fade(g, 0, 174, 0, SH + oy, turfCols);
    g.fill();
    g.clip();

    // Radial Outfield Mowing Wedges fanning from home plate + crisp horizontal checkerboard mow bands!
    const stripeAlphaA = parkId === "dome" ? "rgba(255,255,255,0.10)" : "rgba(255,248,210,0.075)";
    const stripeAlphaB = parkId === "dome" ? "rgba(0,0,0,0.09)" : "rgba(8,22,16,0.065)";
    const wedgeCount = 26;
    const radR = 920;
    for (let i = 0; i < wedgeCount; i++) {
      const a0 = Math.PI + (i / wedgeCount) * Math.PI;
      const a1 = Math.PI + ((i + 1) / wedgeCount) * Math.PI;
      g.fillStyle = i % 2 === 0 ? stripeAlphaA : stripeAlphaB;
      g.beginPath();
      g.moveTo(PLATE.x, PLATE.y + 36);
      g.lineTo(PLATE.x + Math.cos(a0) * radR, PLATE.y + 36 + Math.sin(a0) * radR);
      g.lineTo(PLATE.x + Math.cos(a1) * radR, PLATE.y + 36 + Math.sin(a1) * radR);
      g.closePath();
      g.fill();
    }
    // Crisp MLB horizontal cross-cut checkerboard mow stripes
    for (let bandY = 176, bi = 0; bandY < SH + oy; bandY += 28, bi++) {
      g.fillStyle = bi % 2 === 0
        ? (parkId === "dome" ? "rgba(0,229,255,0.045)" : "rgba(255,251,235,0.048)")
        : "rgba(6, 20, 12, 0.042)";
      g.fillRect(-ox, bandY, 1600, 28);
    }

    // Faceted Terracotta Warning Track with stippled dirt grain & wall drop shadow
    const trackCols = parkId === "dome"
      ? ["#312e81", "#3730a3", "#2e1065"]
      : (parkId === "harbor" ? ["#9a7b56", "#b8966c", "#9c7c57"] : ["#955a33", "#b57242", "#9e5f36"]);
    traceWallBand(g, -ox, 1280, 20, 0, 18);
    g.fillStyle = FX.fade(g, 0, 174, 0, 232, trackCols);
    g.fill();
    g.fillStyle = "rgba(56, 26, 10, 0.24)";
    for (let d = 0; d < 140; d++) {
      const dx = -ox + FX.rnd(d * 31.7) * 1600;
      const dy = wallYAt(dx) + 3 + FX.rnd(d * 53.3) * 13;
      g.fillRect(dx, dy, 2.2, 1.5);
    }
    traceWallBand(g, -ox, 1280, 20, 0, 6.5);
    g.fillStyle = "rgba(6, 10, 22, 0.36)"; g.fill();
    traceWallBand(g, -ox, 1280, 20, 6.5, 13.5);
    g.fillStyle = "rgba(6, 10, 22, 0.16)"; g.fill();
    g.strokeStyle = "rgba(56, 28, 12, 0.44)";
    g.lineWidth = 1.8;
    traceWallLine(g, -ox, 1280, 18);
    g.stroke();
    g.restore();

    // ---- G. SCULPTED INFIELD CLAY APRON, BASEPATHS, MOWED DIAMOND, BASES, MOUND, PLATE & CHALK FOUL LINES ----
    const dirtCols = parkId === "sandlot"
      ? ["#ba6c39", "#d2824b", "#ac6031"]
      : (parkId === "dome" ? ["#b88456", "#cc9b6c", "#ad7a4e"] : ["#b87a46", "#ce9058", "#b07240"]);
    g.save();
    g.beginPath();
    g.moveTo(PLATE.x, PLATE.y + 48);
    g.lineTo(BASES[0][0] + 58, BASES[0][1] + 6);
    g.quadraticCurveTo(646, 300, BASES[1][0], BASES[1][1] - 32);
    g.quadraticCurveTo(314, 300, BASES[2][0] - 58, BASES[2][1] + 6);
    g.closePath();
    g.fillStyle = FX.fade(g, 0, 272, 0, 548, dirtCols);
    g.fill();
    g.save();
    g.clip();
    g.strokeStyle = "rgba(255, 232, 195, 0.10)";
    g.lineWidth = 1.6;
    for (let r = 80; r <= 230; r += 22) {
      g.beginPath();
      g.ellipse(MOUND.x, MOUND.y + 18, r * 1.38, r * 0.56, 0, Math.PI * 1.05, Math.PI * 1.95);
      g.stroke();
    }
    g.restore();
    g.strokeStyle = "rgba(48, 24, 10, 0.44)";
    g.lineWidth = 2.2;
    g.stroke();
    g.restore();

    // Crisp perspective-foreshortened mowed infield grass diamond
    const infieldCols = parkId === "dome"
      ? ["#16a34a", "#22c55e", "#15803d"]
      : (parkId === "harbor" ? ["#247b4c", "#329c62", "#207246"] : ["#34943c", "#46ae4b", "#318a37"]);
    FX.poly(g, [
      PLATE.x, PLATE.y - 26,
      BASES[0][0] - 36, BASES[0][1] - 1,
      BASES[1][0], BASES[1][1] + 22,
      BASES[2][0] + 36, BASES[2][1] - 1
    ]);
    g.fillStyle = FX.fade(g, 0, 326, 0, 474, infieldCols);
    g.fill();
    g.save();
    g.clip();
    const vpX = PLATE.x, vpY = PLATE.y + 390;
    for (let i = -8; i <= 8; i++) {
      g.fillStyle = (i & 1) ? stripeAlphaA : stripeAlphaB;
      const topX0 = PLATE.x + i * 24;
      const topX1 = topX0 + 24;
      const botX0 = FX.lerp(vpX, topX0, 0.72);
      const botX1 = FX.lerp(vpX, topX1, 0.72);
      FX.poly(g, [topX0, 315, topX1, 315, botX1, 485, botX0, 485]);
      g.fill();
    }
    g.restore();
    FX.poly(g, [
      PLATE.x, PLATE.y - 26,
      BASES[0][0] - 36, BASES[0][1] - 1,
      BASES[1][0], BASES[1][1] + 22,
      BASES[2][0] + 36, BASES[2][1] - 1
    ]);
    g.strokeStyle = "rgba(18, 52, 22, 0.44)";
    g.lineWidth = 1.6;
    g.stroke();

    // Basepath dirt cutouts around 1B, 2B, 3B
    for (const [bx, by] of BASES) {
      FX.disc(g, bx, by + 2, 20, 8.5);
      g.fillStyle = dirtCols[1];
      g.fill();
    }

    // Crisp white chalk foul lines running straight from Home Plate to the MLB Foul Poles at x = 34 & x = 926!
    g.strokeStyle = "rgba(255, 254, 248, 0.94)";
    g.lineWidth = 2.6;
    g.beginPath();
    g.moveTo(PLATE.x, PLATE.y); g.lineTo(926, wallYAt(926));
    g.moveTo(PLATE.x, PLATE.y); g.lineTo(34, wallYAt(34));
    g.stroke();

    // 3D Extruded White/Slate Base Bags (1B, 2B, 3B)
    for (const [bx, by] of BASES) {
      FX.shadow(g, bx + 2.2, by + 5.0, 14.5, 5.2, 0.36);
      FX.poly(g, [bx - 12.5, by, bx, by + 5.8, bx + 12.5, by, bx + 12.5, by + 3.0, bx, by + 8.6, bx - 12.5, by + 3.0]);
      FX.ink(g, "#cbd5e1", 1.5, INK);
      FX.poly(g, [bx, by + 5.8, bx + 12.5, by, bx + 12.5, by + 3.0, bx, by + 8.6]);
      g.fillStyle = "rgba(15, 23, 42, 0.24)"; g.fill();
      FX.poly(g, [bx, by - 5.8, bx + 12.5, by, bx, by + 5.8, bx - 12.5, by]);
      FX.ink(g, "#fffef8", 1.7, INK);
      FX.poly(g, [bx, by - 4.4, bx + 9.2, by - 0.5, bx, by + 0.8, bx - 9.2, by - 0.5]);
      g.fillStyle = "rgba(255,255,255,0.75)"; g.fill();
    }

    // Sculpted 3D Conical Raised Pitcher's Mound (MOUND = 480, 368) with White Pitching Rubber!
    g.fillStyle = "rgba(28, 14, 6, 0.36)";
    g.beginPath(); g.ellipse(MOUND.x + 5, MOUND.y + 5.5, 48, 16.5, 0.04, 0, FX.TAU); g.fill();
    FX.disc(g, MOUND.x, MOUND.y, 43.5, 14.8);
    const moundRad = g.createRadialGradient(MOUND.x - 11, MOUND.y - 6.5, 3, MOUND.x + 3, MOUND.y + 2, 46);
    moundRad.addColorStop(0.00, "#efbe88");
    moundRad.addColorStop(0.42, "#ce8d54");
    moundRad.addColorStop(0.78, "#a66836");
    moundRad.addColorStop(1.00, "#7c4720");
    g.fillStyle = moundRad;
    g.fill();
    g.strokeStyle = "rgba(48, 22, 10, 0.42)"; g.lineWidth = 1.5; g.stroke();
    g.save();
    FX.disc(g, MOUND.x, MOUND.y, 42.5, 14.2);
    g.clip();
    g.strokeStyle = "rgba(38, 16, 6, 0.34)";
    g.lineWidth = 5.5;
    g.beginPath(); g.ellipse(MOUND.x + 4, MOUND.y + 3, 41, 13.5, 0, 0.12, Math.PI * 0.85); g.stroke();
    g.fillStyle = "rgba(255, 244, 210, 0.22)";
    FX.disc(g, MOUND.x - 9, MOUND.y - 5.2, 22, 5.5); g.fill();
    g.restore();
    FX.disc(g, MOUND.x, MOUND.y + 7.2, 12.5, 3.4);
    g.fillStyle = "rgba(52, 24, 9, 0.42)"; g.fill();
    FX.disc(g, MOUND.x + 1.5, MOUND.y + 9.2, 6.5, 1.8);
    g.fillStyle = "rgba(42, 18, 6, 0.32)"; g.fill();
    FX.shadow(g, MOUND.x + 1, MOUND.y + 2.4, 12.5, 2.6, 0.35);
    g.fillStyle = "#94a3b8";
    g.fillRect(MOUND.x - 10.5, MOUND.y + 0.5, 21, 3.0);
    g.strokeStyle = INK; g.lineWidth = 1.2; g.strokeRect(MOUND.x - 10.5, MOUND.y + 0.5, 21, 3.0);
    FX.box(g, MOUND.x - 10.5, MOUND.y - 2.6, 21, 3.8, 0.8);
    FX.ink(g, "#ffffff", 1.3, INK);

    // Home plate dirt circle, batter's boxes & catcher's box (PLATE = 480, 500)
    FX.disc(g, PLATE.x, PLATE.y + 8, 94, 34);
    g.fillStyle = FX.fade(g, PLATE.x, PLATE.y - 24, PLATE.x, PLATE.y + 42, [dirtCols[1], dirtCols[0]]);
    g.fill();
    g.strokeStyle = "rgba(56, 28, 12, 0.38)"; g.lineWidth = 1.8; g.stroke();

    g.fillStyle = "rgba(52, 24, 10, 0.24)";
    FX.disc(g, PLATE.x - 46, PLATE.y + 10, 11, 4.2); g.fill();
    FX.disc(g, PLATE.x + 46, PLATE.y + 10, 11, 4.2); g.fill();

    // Subtle translucent pro-ballpark SC Diamond Crest stencil watermark behind Home Plate
    g.save();
    g.translate(PLATE.x, PLATE.y + 52);
    g.scale(1.65, 0.62);
    g.globalAlpha = 0.22;
    FX.poly(g, [0, -28, 28, 0, 0, 28, -28, 0]);
    g.strokeStyle = PAL.goldCream;
    g.lineWidth = 3.2;
    g.stroke();
    FX.poly(g, [0, -21, 21, 0, 0, 21, -21, 0]);
    g.strokeStyle = PAL.cyanRim;
    g.lineWidth = 1.8;
    g.stroke();
    FX.text(g, "SC", 0, 2, { size: 22, weight: 900, font: FONT, color: PAL.goldCream });
    g.restore();

    g.strokeStyle = "rgba(255, 254, 248, 0.88)";
    g.lineWidth = 2.2;
    g.strokeRect(PLATE.x - 66, PLATE.y - 18, 38, 46);
    g.strokeRect(PLATE.x + 28, PLATE.y - 18, 38, 46);
    g.strokeStyle = "rgba(255, 254, 248, 0.48)";
    g.lineWidth = 1.6;
    g.strokeRect(PLATE.x - 24, PLATE.y + 24, 48, 32);

    // 3D Extruded Home Plate
    FX.shadow(g, PLATE.x + 1.5, PLATE.y + 7.5, 16, 6.2, 0.34);
    FX.poly(g, [
      PLATE.x - 13, PLATE.y + 4,
      PLATE.x, PLATE.y + 11,
      PLATE.x + 13, PLATE.y + 4,
      PLATE.x + 13, PLATE.y + 7.2,
      PLATE.x, PLATE.y + 14.2,
      PLATE.x - 13, PLATE.y + 7.2
    ]);
    FX.ink(g, "#94a3b8", 1.5, INK);
    FX.poly(g, [
      PLATE.x - 13, PLATE.y - 4,
      PLATE.x + 13, PLATE.y - 4,
      PLATE.x + 13, PLATE.y + 4,
      PLATE.x, PLATE.y + 11,
      PLATE.x - 13, PLATE.y + 4
    ]);
    FX.ink(g, "#ffffff", 2.0, INK);

    // ---- H. CLEAN OPEN FOUL TERRITORY: LOW PADDED BASELINE RAILS (on-deck circles removed in v0.8.0!) ----

    for (const side of [-1, 1]) {
      const xOuter = side < 0 ? -310 : 1270;
      const xInner = side < 0 ? 46 : 914;
      const yOuter = 456;
      const yInner = 648;
      FX.poly(g, [xOuter, yOuter + 14, xInner + side * -12, yInner + 6, xInner, yInner + 16, xOuter, yOuter + 24]);
      g.fillStyle = "rgba(4, 8, 18, 0.34)"; g.fill();
      FX.poly(g, [xOuter, yOuter, xInner, yInner - 18, xInner, yInner + 4, xOuter, yOuter + 22]);
      FX.ink(g, FX.fade(g, 0, yOuter, 0, yInner, ["#122142", "#091124"]), 2.0, INK);
      FX.poly(g, [xOuter, yOuter - 5, xInner, yInner - 23, xInner, yInner - 17, xOuter, yOuter + 1]);
      FX.ink(g, "#1e325c", 1.5, INK);
      g.strokeStyle = parkId === "dome" ? PAL.cyanNeon : PAL.goldBright;
      g.lineWidth = 1.8;
      g.beginPath();
      g.moveTo(xOuter, yOuter + 4);
      g.lineTo(xInner, yInner - 14);
      g.stroke();
    }
  }

  /** Draws a live animated wind pennant anchored on the curved right-field wall near the foul pole. */
  function drawWindPennant(ctx, park, t) {
    const calm = FX.view.calm;
    const windX = Number(park && park.windX) || 0;
    const parkId = (park && park.id) || "slug_city";
    const px = 922, baseY = wallYAt(px) - 34, topY = baseY - 64;

    ctx.save();
    ctx.strokeStyle = "#cbd5e1";
    ctx.lineWidth = 2.4;
    ctx.beginPath(); ctx.moveTo(px, baseY); ctx.lineTo(px, topY); ctx.stroke();
    FX.disc(ctx, px, topY, 3.0);
    ctx.fillStyle = park && park.accent ? park.accent : "#ffd54f";
    ctx.fill();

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
    FX.ink(ctx, flagCol, 1.3, INK);
    ctx.restore();
  }

  /** Live per-frame stadium layer: stars/dome-glow, floodlights/lighthouse, wind pennant, curved cheering comic crowd, jumbotron. */
  function drawLiveStadium(ctx, s, ui, t) {
    const calm = FX.view.calm;
    const park = getBallpark(s, ui);
    const parkId = park.id || "slug_city";

    // 1. Sky / Arena Live Atmosphere
    if (parkId !== "dome") {
      const starMaxA = parkId === "sandlot" ? 0.36 : 0.75;
      ctx.save();
      for (let i = 0; i < 28; i++) {
        const sx = -180 + FX.rnd(i * 41.3) * 1320;
        const sy = -110 + FX.rnd(i * 19.7) * 120;
        if (sy > wallYAt(sx) - 115) continue;
        const tw = calm ? 0.55 : 0.25 + 0.75 * Math.pow(0.5 + 0.5 * Math.sin(t * (1.8 + FX.rnd(i * 7) * 2.4) + i * 2.1), 2);
        ctx.globalAlpha = tw * starMaxA;
        ctx.fillStyle = i % 5 === 0 ? "#ffe082" : "#e8f0ff";
        FX.disc(ctx, sx, sy, 0.9 + FX.rnd(i * 53) * 1.1); ctx.fill();
      }
      ctx.restore();
    } else {
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      const p1 = calm ? 0.45 : (0.35 + 0.20 * Math.sin(t * 2.4));
      const p2 = calm ? 0.45 : (0.35 + 0.20 * Math.cos(t * 2.1));
      FX.glow(ctx, 210, 10, 145, "#00e5ff", p1 * 0.42);
      FX.glow(ctx, 750, 10, 145, "#e879f9", p2 * 0.42);
      FX.glow(ctx, 480, -34, 190, "#a855f7", p1 * 0.34);
      ctx.restore();
    }

    // 1b. Park-specific live environmental polish
    if (parkId === "harbor") {
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      const lhx = 840, lhy = wallYAt(lhx) - 163;
      const sweep = calm ? 0.55 : (0.45 + 0.55 * Math.sin(t * 1.15));
      const bGrad = ctx.createLinearGradient(lhx, lhy, lhx - 190, lhy + 32);
      bGrad.addColorStop(0, `rgba(254, 240, 138, ${(0.28 * sweep).toFixed(3)})`);
      bGrad.addColorStop(1, "rgba(254, 240, 138, 0)");
      ctx.fillStyle = bGrad;
      FX.poly(ctx, [lhx, lhy - 4, lhx, lhy + 4, lhx - 195, lhy + 44, lhx - 185, lhy - 18]);
      ctx.fill();
      FX.glow(ctx, lhx, lhy, 30, "#fef08a", 0.36 + 0.18 * sweep);
      if (!calm) {
        for (let i = 0; i < 10; i++) {
          const wx = 440 + FX.rnd(i * 67.3) * 490;
          const wy = wallYAt(wx) - 42 - FX.rnd(i * 31.9) * 52;
          const al = Math.max(0, Math.sin(t * 2.8 + i * 1.7)) * 0.45;
          ctx.fillStyle = `rgba(186, 230, 253, ${al.toFixed(2)})`;
          ctx.fillRect(wx, wy, 10, 1.8);
        }
      }
      ctx.restore();
    } else if (parkId === "sandlot") {
      ctx.save();
      const poles = [-200, 45, 290, 670, 915, 1160];
      for (let i = 0; i < poles.length - 1; i++) {
        if (poles[i] === 290 && poles[i + 1] === 670) continue;
        const p1 = poles[i], p2 = poles[i + 1];
        const y1 = wallYAt(p1) - 104, y2 = wallYAt(p2) - 104;
        for (let b = 2; b <= 8; b += 2) {
          const u = b / 10;
          const bx = FX.lerp(p1, p2, u);
          const by = FX.lerp(y1, y2, u) + Math.sin(u * Math.PI) * 11;
          const flick = calm ? 0.32 : (0.24 + 0.12 * Math.sin(t * 3.2 + i * 2 + b));
          FX.glow(ctx, bx, by, 14, "#ffd180", flick);
        }
      }
      ctx.restore();
    }

    // 2. Sweeping Diagonal Volumetric Stadium Floodlight Beams + Lens Halos (matching cover.jpg!)
    if (parkId !== "dome") {
      const towers = [
        { x: -160, aimX: 210, aimY: 365 },
        { x: 118,  aimX: 390, aimY: 340 },
        { x: 842,  aimX: 570, aimY: 340 },
        { x: 1120, aimX: 750, aimY: 365 }
      ];
      const beamCol = parkId === "sandlot" ? "255, 232, 182" : (parkId === "harbor" ? "216, 242, 255" : "255, 248, 214");
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      for (let i = 0; i < towers.length; i++) {
        const tw = towers[i];
        const topY = wallYAt(tw.x) - 252;
        const shimmer = calm ? 1 : 0.93 + Math.sin(t * 1.4 + i * 1.7) * 0.07;
        const swayX = calm ? 0 : Math.sin(t * 0.45 + i * 1.9) * 18;
        const beam = ctx.createLinearGradient(tw.x, topY, tw.aimX + swayX, tw.aimY);
        beam.addColorStop(0, `rgba(${beamCol}, ${(0.20 * shimmer).toFixed(3)})`);
        beam.addColorStop(0.42, `rgba(${beamCol}, ${(0.07 * shimmer).toFixed(3)})`);
        beam.addColorStop(1, `rgba(${beamCol}, 0)`);
        ctx.fillStyle = beam;
        FX.poly(ctx, [tw.x - 36, topY + 2, tw.x + 36, topY + 2, tw.aimX + swayX + 205, tw.aimY, tw.aimX + swayX - 205, tw.aimY]);
        ctx.fill();
        FX.glow(ctx, tw.x, topY, 82, parkId === "sandlot" ? "#ffe4b5" : "#fffbeb", 0.48 * shimmer);
      }
      ctx.restore();
    }

    // 3. Live Animated Curved Graphic-Novel Crowd Rows (standing waves, cheering arms, #1 foam fingers, waving pennants & camera flashes!)
    const youColors = getTeamColors(s, ui);
    const oppColors = getOpponentColors(s, ui);
    const msg = s.msg || "";
    const isHype = !s._title && (
      s.phase === "brawl" ||
      s.phase === "intro" ||
      (s.derby && s.derby.fireball) ||
      (s.hitBall && s.hitBall.barreled && !s.hitBall.landed) ||
      (isBarreledBannerAllowed(s, ui) && s.msgT > 0) ||
      (/HOME RUN|TRIPLE|DOUBLE|YOU WIN|WEB GEM|STOLEN BASE|DOUBLE PLAY|SACRIFICE FLY|PAINTED CORNER|STRIKEOUT|STRIKE THREE|BRAWL WON|EJECTED|CHARGE THE MOUND|BUFF|UNLOCKED|FIREBALL/i.test(msg) && (s.msgT > 0 || s.status === "gameOver"))
    );
    const cheerAmp = calm ? 0 : (isHype ? 6.8 : 1.2);
    const shirts = [oppColors[0], youColors[0], "#fde047", "#fffbeb", "#16a34a", "#f97316", "#0284c7", "#a855f7"];
    const caps = [youColors[2], oppColors[2], "#091124", "#fde047"];
    const crowdLimitX = parkId === "harbor" ? 374 : 1260;
    ctx.save();
    for (let row = 0; row < 2; row++) {
      const yOff = -49 + row * 10;
      for (let i = 0; i < 64; i++) {
        const x = -180 + i * 21.5 + row * 10.5;
        if (x > crowdLimitX) continue;
        // Never seat bright cheering fans inside dead-CF Batter's Eye (x = 374..586) or behind Fenway Monster!
        if (x > 372 && x < 588) continue;
        if (parkId === "sandlot" && x >= 16 && x <= 268) continue;
        const wave = calm ? 0 : Math.sin(t * (isHype ? 11.5 : 2.3) - x * 0.015 + row * 1.4);
        const hop = isHype ? Math.abs(wave) * cheerAmp : Math.max(0, wave) * cheerAmp;
        const fy = wallYAt(x) + yOff - hop;
        const col = shirts[(i * 7 + row * 3) % shirts.length];
        const skin = (i + row) % 3 === 0 ? "#8d5b3c" : "#f1c9a5";
        const cap = (i + row) % 2 === 0 ? caps[(i + row) % caps.length] : null;
        const waveArms = isHype && !calm && hop > 1.7;
        const foam = waveArms && (i % 5 === 0);
        const pennant = waveArms && !foam && (i % 7 === 2);
        const pennantCol = i % 2 === 0 ? youColors[0] : (i % 3 === 0 ? PAL.goldBright : oppColors[0]);
        drawComicFan(ctx, x, fy, 0.92 + row * 0.06, col, skin, cap, waveArms, t * 14 + i, foam, {
          hasPennant: pennant,
          pennantCol
        });
      }
    }

    // Twinkling Stadium Camera Flash Sparkles across the MLB grandstands (strictly clear of Batter's Eye!)
    if (!calm && FX.comicStar) {
      const flashSlots = isHype ? 16 : 6;
      const flashTick = Math.floor(t * (isHype ? 9 : 4));
      for (let f = 0; f < flashSlots; f++) {
        const seed = flashTick * 17.3 + f * 41.9;
        const fx = -120 + FX.rnd(seed) * (parkId === "harbor" ? 480 : 1200);
        if (fx > 368 && fx < 592) continue;
        const fy = wallYAt(fx) - 44 - FX.rnd(seed + 7.1) * 62;
        const phase = (t * (isHype ? 9 : 4) + FX.rnd(seed + 3.3)) % 1;
        if (phase < 0.28) {
          const r = (isHype ? 7.5 : 5.2) * Math.sin((phase / 0.28) * Math.PI);
          FX.comicStar(ctx, fx, fy, r, f % 3 === 0 ? PAL.cyanNeon : PAL.goldCream);
        }
      }
    }
    ctx.restore();

    // 3b. Live Animated Wind Pennant on curved RF wall
    drawWindPennant(ctx, park, t);

    // 3c. Live Team-Colored Accents on Jumbotron Side Crests (dugouts removed for clean 3D open foul territory!)
    ctx.fillStyle = youColors[0];
    ctx.fillRect(357, 20, 4, 74);
    ctx.fillStyle = oppColors[0];
    ctx.fillRect(599, 20, 4, 74);

    // 4. Center-Field Live Stadium Jumbotron (364..596, 18..96)
    drawJumbotron(ctx, s, ui, t);
  }

  function drawJumbotron(ctx, s, ui, t) {
    const jx = 364, jy = 16, jw = 232, jh = 80;
    const calm = FX.view.calm;
    const pulse = calm ? 1 : 0.72 + 0.28 * Math.sin(t * 9);
    const youColors = getTeamColors(s, ui);
    const oppColors = getOpponentColors(s, ui);
    const park = getBallpark(s, ui);
    const parkTicker = `${String(park.name || "SLUG CITY PARK").toUpperCase()} · ${String(park.windLabel || "CALM").toUpperCase()}`;
    const msg = s.msg || "";
    const lr = s.lastResult;
    const lrBarreled = isBarreledBannerAllowed(s, ui);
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
    else if (lrBarreled && (s.msgT > 0 || (s.hitBall && s.hitBall.barreled && !s.hitBall.landed))) mode = "barrel";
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
      ctx.fillRect(jx, jy + 64, jw, 16);
      FX.text(ctx, parkTicker, jx + jw * 0.5, jy + 72.5, { size: 8.5, weight: 700, font: FONT, color: "#fdba74", fit: jw - 12 });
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
      FX.text(ctx, `HR ${hrs}   ·   BARRELS ${barls}   ·   STREAK ${strk}`, jx + jw * 0.5, jy + 46, { size: 12.5, weight: 900, font: FONT, color: "#ffd54f", fit: jw - 16 });
      ctx.fillStyle = "rgba(255,255,255,0.06)";
      ctx.fillRect(jx, jy + 64, jw, 16);
      FX.text(ctx, parkTicker, jx + jw * 0.5, jy + 72.5, { size: 8.5, weight: 700, font: FONT, color: "#94a3b8", fit: jw - 12 });
      ctx.strokeStyle = "rgba(0,229,255,0.55)"; ctx.lineWidth = 2; ctx.strokeRect(jx + 2, jy + 2, jw - 4, jh - 4);

    } else if (mode === "title") {
      ctx.fillStyle = "#09152b";
      ctx.fillRect(jx, jy, jw, jh);
      FX.text(ctx, "TONIGHT UNDER THE LIGHTS", jx + jw * 0.5, jy + 21, { size: 10.5, weight: 900, font: FONT, color: "#90caf9" });
      FX.text(ctx, "PLAY BALL!", jx + jw * 0.5, jy + 45, { size: 22, weight: 900, font: FONT, color: park.accent || "#ffd54f", line: "#000", width: 3 });
      ctx.fillStyle = "rgba(255,255,255,0.06)";
      ctx.fillRect(jx, jy + 64, jw, 16);
      FX.text(ctx, parkTicker, jx + jw * 0.5, jy + 72.5, { size: 8.5, weight: 700, font: FONT, color: "#94a3b8", fit: jw - 12 });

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
      FX.box(ctx, jx + 12, jy + 25, 94, 34, 4);
      ctx.fillStyle = youColors[0];
      ctx.globalAlpha = 0.44;
      ctx.fill();
      FX.box(ctx, jx + 126, jy + 25, 94, 34, 4);
      ctx.fillStyle = oppColors[0];
      ctx.globalAlpha = 0.42;
      ctx.fill();
      ctx.restore();
      FX.text(ctx, lbl0, jx + 38, jy + 43, { size: 12.5, weight: 900, font: FONT, color: youColors[3] || "#93c5fd", fit: 44 });
      FX.text(ctx, String(sc0), jx + 88, jy + 43, { size: 22, weight: 900, font: FONT, color: "#ffffff" });
      FX.text(ctx, lbl1, jx + 152, jy + 43, { size: 12.5, weight: 900, font: FONT, color: oppColors[3] || "#fca5a5", fit: 44 });
      FX.text(ctx, String(sc1), jx + 202, jy + 43, { size: 22, weight: 900, font: FONT, color: "#ffffff" });
      // Dynamic Park + Wind Ticker bar
      ctx.fillStyle = "rgba(255,255,255,0.06)";
      ctx.fillRect(jx, jy + 64, jw, 16);
      FX.text(ctx, parkTicker, jx + jw * 0.5, jy + 72.5, { size: 8.5, weight: 700, font: FONT, color: "#cbd5e1", fit: jw - 12 });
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
    const wallY = wallYAt(FX.clamp(tx, 0, SW));
    const ty = FX.lerp(PLATE.y - 10, wallY + 6, Math.min(1.22, depth));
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

  /** Realistic comic-inked leather baseball glove with thumb, sculpted fingers & stitched pocket webbing. */
  function drawLeatherGlove(ctx, x, y, r, flipX) {
    ctx.save();
    ctx.translate(x, y);
    if (flipX) ctx.scale(-1, 1);
    // Main cupped glove palm + thumb silhouette
    ctx.beginPath();
    ctx.ellipse(0, 0, r * 1.05, r * 0.94, -0.15, 0, FX.TAU);
    FX.ink(ctx, "#9c6230", 1.8, INK);
    // Sculpted thumb lobe
    FX.disc(ctx, -r * 0.66, r * 0.18, r * 0.42, r * 0.56);
    FX.ink(ctx, "#b0723b", 1.5, INK);
    // Sunlit upper-left cel highlight on leather edge
    ctx.strokeStyle = "rgba(255, 228, 185, 0.48)";
    ctx.lineWidth = Math.max(1.2, r * 0.16);
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.78, -2.55, -0.95);
    ctx.stroke();
    // Deep cupped dark leather pocket
    FX.disc(ctx, r * 0.12, r * 0.06, r * 0.52, r * 0.46);
    ctx.fillStyle = "rgba(48, 24, 8, 0.65)";
    ctx.fill();
    // Cross-stitched leather webbing laces
    ctx.strokeStyle = "#d9a066";
    ctx.lineWidth = Math.max(0.9, r * 0.13);
    ctx.beginPath();
    ctx.moveTo(-r * 0.30, -r * 0.35); ctx.lineTo(r * 0.28, r * 0.24);
    ctx.moveTo(r * 0.26, -r * 0.34);  ctx.lineTo(-r * 0.24, r * 0.26);
    ctx.stroke();
    // Subtle finger ridges along top edge
    ctx.strokeStyle = "#4a280d";
    ctx.lineWidth = 1.0;
    for (let f = -1; f <= 1; f++) {
      ctx.beginPath();
      ctx.moveTo(f * r * 0.28, -r * 0.90);
      ctx.lineTo(f * r * 0.24, -r * 0.48);
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawFielder(ctx, x, y, sc, colors, reach, shiftX, bob, stridePhase, throwPose, extra) {
    const opt = extra || {};
    const app = opt.appearance || null;
    const skinCol = app ? getSkinColor(app.skin) : "#e2b591";
    const sprintDir = opt.dir || 0;
    const scoop = opt.scoop || 0; // 0..1 glove-down grounder scoop crouch
    const creep = opt.creep || 0; // 0..1 pre-pitch MLB ready creep-step bounce
    const crowHop = throwPose === "cocked" ? 1 : 0;
    const running = stridePhase !== undefined && stridePhase !== null;

    // Nano Banana transparent human fielder sprite (0=ready, 1=sprint, 2=dive 300x183, 3=throw)
    const side = isCpuTeam(colors, opt.side) ? "cpu" : "you";
    const isDive = opt.pose === "dive" || Boolean(opt.diving);
    const isThrow = opt.pose === "throw" || Boolean(throwPose);
    const isSprint = opt.pose === "sprint" || running;
    const isScoop = opt.pose === "scoop" || scoop > 0.25;
    const frame = isDive ? 2 : (isThrow ? 3 : (isSprint ? 1 : 0));
    const facing = opt.facing !== undefined ? opt.facing : (sprintDir || 1);
    const sp = getSprite("fielder_" + side + "_" + frame);
    if (sp) {
      ctx.save();
      ctx.translate(x + (shiftX || 0), y);
      ctx.scale(sc, sc);
      if (frame === 2) {
        // Full-extension horizontal diving catch (300x183 wide horizontal aspect!)
        drawPlayerShadow(ctx, 0, 5, 34, 7.2, 0.40);
        if (facing < 0) ctx.scale(-1, 1);
        const dw = 96;
        const dh = dw * (sp.naturalHeight / Math.max(1, sp.naturalWidth));
        FX.glow(ctx, dw * 0.36, -12, 18, "#00e5ff", 0.30);
        ctx.drawImage(sp, -dw * 0.5, -10 - dh * 0.55, dw, dh);
      } else {
        const hop = isSprint
          ? Math.abs(Math.cos(stridePhase !== null && stridePhase !== undefined ? stridePhase : FX.view.t * 16)) * 3.8
          : (creep * 3.2 + crowHop * 3.6);
        const crouchDy = isScoop ? 4.2 : 0;
        drawPlayerShadow(ctx, 0, 2, frame === 3 ? 17 : 15, 4.6, 0.40);
        ctx.translate(0, (bob || 0) - hop + crouchDy);
        if (facing < 0 && (frame === 1 || frame === 3)) ctx.scale(-1, 1);
        if (frame === 1) ctx.rotate(0.06);
        else if (isScoop) ctx.rotate(0.05);
        const targetH = frame === 3 ? 74 : (frame === 1 ? 71 : (isScoop ? 61 : 67));
        drawSpriteAnchored(ctx, sp, targetH, 0.5, 0.985);
      }
      ctx.restore();
      return;
    }

    ctx.save();
    ctx.translate(x + shiftX, y);
    ctx.scale(sc, sc);
    drawPlayerShadow(ctx, 0, 2, 14, 4.4, 0.36);

    const legSwing = running ? Math.sin(stridePhase) * 8.2 : 0;
    const hop = running ? Math.abs(Math.cos(stridePhase)) * 3.6 : (creep * 3.2 + crowHop * 3.5);
    const crouchY = scoop * 6.5 + (creep > 0 ? (1 - creep) * 2.2 : 0);
    const yOff = bob - hop + crouchY;
    const lean = running ? (sprintDir * 0.16) : (scoop * 0.10);

    // Sculpted athletic legs with tapered pants, bent knees, high team stirrups & cleats
    if (running) {
      for (const [hx, sw] of [[-4.2, -legSwing], [4.2, legSwing]]) {
        const kx = hx + sw * 0.54, ky = -9.5 + yOff * 0.4;
        const fx = hx + sw, fy = 0;
        ctx.strokeStyle = INK; ctx.lineWidth = 8.4;
        ctx.beginPath(); ctx.moveTo(hx, -19 + yOff); ctx.lineTo(kx, ky); ctx.lineTo(fx, fy); ctx.stroke();
        ctx.strokeStyle = colors[1]; ctx.lineWidth = 5.6;
        ctx.beginPath(); ctx.moveTo(hx, -19 + yOff); ctx.lineTo(kx, ky); ctx.stroke();
        ctx.strokeStyle = colors[0]; ctx.lineWidth = 4.6;
        ctx.beginPath(); ctx.moveTo(kx, ky); ctx.lineTo(fx, fy); ctx.stroke();
        FX.disc(ctx, fx + 1.2, 1.5, 4.8, 2.3);
        FX.ink(ctx, "#0f172a", 1.3, "#020617");
      }
    } else {
      // Ready-stance / creep-step / crow-hop gather athletic legs
      for (const side of [-1, 1]) {
        const hx = side * (5.2 + scoop * 2.2);
        const liftF = (crowHop && side === 1) ? 5.5 : 0;
        FX.poly(ctx, [hx - 3.6, -20 + yOff, hx + 3.6, -20 + yOff, hx + side * 1.6 + 3.0, -9.5 + yOff * 0.5 - liftF * 0.5, hx + side * 1.6 - 3.0, -9.5 + yOff * 0.5 - liftF * 0.5]);
        FX.ink(ctx, colors[1], 1.7, INK);
        // Knee-high stirrup sock
        FX.poly(ctx, [hx + side * 1.6 - 2.6, -9.5 + yOff * 0.5 - liftF * 0.5, hx + side * 1.6 + 2.6, -9.5 + yOff * 0.5 - liftF * 0.5, hx + side * 1.8 + 2.1, -liftF, hx + side * 1.8 - 2.1, -liftF]);
        FX.ink(ctx, colors[0], 1.5, INK);
        FX.disc(ctx, hx + side * 2, 1.5 - liftF, 5.0, 2.4);
        FX.ink(ctx, "#111827", 1.4, INK);
      }
    }

    // Upper body with athletic sprint lean
    ctx.save();
    ctx.translate(0, -20 + yOff);
    ctx.rotate(lean);

    // Tapered athletic torso with sloped shoulders, jersey sleeves & 2-tone cel shading
    FX.poly(ctx, [-11.5, -21, 11.5, -21, 8.6, 1, -8.6, 1]);
    FX.ink(ctx, colors[0], 2, INK);
    ctx.save();
    FX.poly(ctx, [-10.6, -20, 10.6, -20, 7.8, 0, -7.8, 0]);
    ctx.clip();
    ctx.fillStyle = "rgba(255,255,255,0.22)";
    FX.poly(ctx, [-12, -21, -1, -21, -3, 1, -10, 1]); ctx.fill();
    ctx.fillStyle = "rgba(9,16,31,0.26)";
    FX.poly(ctx, [3, -21, 12, -21, 10, 1, 1, 1]); ctx.fill();
    // Contrast raglan sleeves
    ctx.fillStyle = colors[2];
    ctx.fillRect(-12, -21, 4.6, 9);
    ctx.fillRect(7.4, -21, 4.6, 9);
    ctx.restore();
    // Center piping & belt with buckle
    ctx.strokeStyle = "rgba(255,255,255,0.42)"; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(0, -20); ctx.lineTo(0, -1); ctx.stroke();
    FX.box(ctx, -8.8, -1.6, 17.6, 3.2, 1);
    FX.ink(ctx, "#0f172a", 1, INK);
    ctx.fillStyle = "#e2e8f0"; ctx.fillRect(-2, -1.3, 4, 2.5);

    // Visible neck & collar + optional jewelry chain
    FX.box(ctx, -2.8, -24.5, 5.6, 4.5, 1.5);
    FX.ink(ctx, skinCol, 1.2, INK);
    if (app) drawPlayerJewelry(ctx, 0, -20.5, 6.2, app, FX.view.t);

    // Head, individualized hair/shades & cel-shaded baseball cap
    if (app) drawHairUnderCap(ctx, 0, -29, 6.5, app, 0);
    FX.disc(ctx, 0, -29, 6.5); FX.ink(ctx, skinCol, 1.8, INK);
    if (app) drawFacialDetails(ctx, 0, -29, 6.5, app, 0);
    FX.disc(ctx, 0, -32.8, 7.3, 4.4); FX.ink(ctx, colors[2], 1.7, INK);
    FX.box(ctx, -5, -33.2, 12, 2.7, 1.2); FX.ink(ctx, colors[2], 1.2, INK);
    ctx.strokeStyle = "rgba(255,255,255,0.38)"; ctx.lineWidth = 1.3;
    ctx.beginPath(); ctx.arc(-2, -33.2, 4.0, -2.5, -1.1); ctx.stroke();

    // Throwing arm: 2-segment articulated shoulder -> elbow -> hand (pumping when sprinting, cocked on crow-hop throw!)
    if (throwPose === "cocked") {
      const elX = -15, elY = -19;
      const hdX = -18, hdY = -31;
      ctx.strokeStyle = INK; ctx.lineWidth = 7.0;
      ctx.beginPath(); ctx.moveTo(-9, -16); ctx.lineTo(elX, elY); ctx.lineTo(hdX, hdY); ctx.stroke();
      ctx.strokeStyle = colors[0]; ctx.lineWidth = 4.4;
      ctx.beginPath(); ctx.moveTo(-9, -16); ctx.lineTo(elX, elY); ctx.stroke();
      ctx.strokeStyle = skinCol; ctx.lineWidth = 3.8;
      ctx.beginPath(); ctx.moveTo(elX, elY); ctx.lineTo(hdX, hdY); ctx.stroke();
      FX.disc(ctx, hdX, hdY - 1, 3.8); FX.ink(ctx, "#ffffff", 1.2, INK);
    } else if (throwPose === "follow") {
      ctx.strokeStyle = INK; ctx.lineWidth = 6.8;
      ctx.beginPath(); ctx.moveTo(-9, -16); ctx.lineTo(13, -7); ctx.stroke();
      ctx.strokeStyle = colors[0]; ctx.lineWidth = 4.2;
      ctx.beginPath(); ctx.moveTo(-9, -16); ctx.lineTo(6, -10); ctx.stroke();
      ctx.strokeStyle = skinCol; ctx.lineWidth = 3.6;
      ctx.beginPath(); ctx.moveTo(6, -10); ctx.lineTo(13, -7); ctx.stroke();
    } else if (running) {
      const pump = legSwing * 0.65;
      const elX = -11 - pump * 0.35, elY = -10;
      const hdX = -8 + pump * 0.55, hdY = -14 + Math.abs(pump) * 0.25;
      ctx.strokeStyle = INK; ctx.lineWidth = 6.4;
      ctx.beginPath(); ctx.moveTo(-9, -16); ctx.lineTo(elX, elY); ctx.lineTo(hdX, hdY); ctx.stroke();
      ctx.strokeStyle = colors[0]; ctx.lineWidth = 4.0;
      ctx.beginPath(); ctx.moveTo(-9, -16); ctx.lineTo(elX, elY); ctx.stroke();
      ctx.strokeStyle = skinCol; ctx.lineWidth = 3.4;
      ctx.beginPath(); ctx.moveTo(elX, elY); ctx.lineTo(hdX, hdY); ctx.stroke();
    } else {
      // Athletic ready hand near glove
      ctx.strokeStyle = INK; ctx.lineWidth = 6.2;
      ctx.beginPath(); ctx.moveTo(-9, -16); ctx.lineTo(-9, -6 + scoop * 8); ctx.stroke();
      ctx.strokeStyle = colors[0]; ctx.lineWidth = 3.8;
      ctx.beginPath(); ctx.moveTo(-9, -16); ctx.lineTo(-9, -11 + scoop * 4); ctx.stroke();
      ctx.strokeStyle = skinCol; ctx.lineWidth = 3.4;
      ctx.beginPath(); ctx.moveTo(-9, -11 + scoop * 4); ctx.lineTo(-9, -6 + scoop * 8); ctx.stroke();
    }

    // Glove arm (2-segment shoulder -> elbow -> stitched leather glove; drops low for grounder scoop or reaches high on line drives!)
    const gx = 12 + reach * 4.5 + (running ? -legSwing * 0.35 : 0) - scoop * 5;
    const gy = -12 - reach * 21 + scoop * 16;
    const gelX = (9 + gx) * 0.5 + 2.5;
    const gelY = (-16 + gy) * 0.5 + 3.5;
    ctx.strokeStyle = INK; ctx.lineWidth = 6.8;
    ctx.beginPath(); ctx.moveTo(9, -16); ctx.lineTo(gelX, gelY); ctx.lineTo(gx, gy); ctx.stroke();
    ctx.strokeStyle = colors[0]; ctx.lineWidth = 4.2;
    ctx.beginPath(); ctx.moveTo(9, -16); ctx.lineTo(gelX, gelY); ctx.stroke();
    ctx.strokeStyle = skinCol; ctx.lineWidth = 3.6;
    ctx.beginPath(); ctx.moveTo(gelX, gelY); ctx.lineTo(gx, gy); ctx.stroke();
    drawLeatherGlove(ctx, gx, gy, 7.2 + reach * 1.4, false);

    ctx.restore();
    ctx.restore();
  }

  /** Athletic horizontal airborne diving pose stretched along (dx, dy) with outstretched stitched leather glove. */
  function drawDivingFielder(ctx, x, y, sc, colors, dx, dy, diveT, diveDur, extra) {
    const dur = Math.max(0.15, diveDur || 0.42);
    const frac = FX.clamp(1 - (diveT || 0) / dur, 0, 1);
    const airZ = Math.sin(frac * Math.PI) * 15;
    const ang = Math.atan2((dy || 0) * 0.45, dx || 1);
    const flipY = Math.cos(ang) < 0 ? -1 : 1;
    const app = extra && extra.appearance ? extra.appearance : null;
    const skinCol = app ? getSkinColor(app.skin) : "#e2b591";

    // Nano Banana full-extension horizontal diving catch sprite (300x183)
    const side = isCpuTeam(colors, extra && extra.side) ? "cpu" : "you";
    const diveSp = getSprite("fielder_" + side + "_2");
    if (diveSp) {
      const facingLeft = (dx || 1) < 0;
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(sc, sc);
      drawPlayerShadow(ctx, 0, 5, 34, 7.2, 0.40);
      ctx.translate(0, -10 - airZ * 0.55);
      if (facingLeft) ctx.scale(-1, 1);
      const dw = 96;
      const dh = dw * (diveSp.naturalHeight / Math.max(1, diveSp.naturalWidth));
      FX.glow(ctx, dw * 0.36, -2, 18, "#00e5ff", 0.36);
      ctx.drawImage(diveSp, -dw * 0.5, -dh * 0.55, dw, dh);
      ctx.restore();
      return;
    }

    ctx.save();
    ctx.translate(x, y);
    ctx.scale(sc, sc);
    drawPlayerShadow(ctx, 0, 4, 25, 6.8, 0.38);

    ctx.translate(0, -10 - airZ);
    ctx.rotate(ang);
    ctx.scale(1, flipY);

    // Trailing extended legs with knee-high stirrup socks & cleats
    for (const [sy, ey] of [[-2.5, -5.8], [2.5, 5.8]]) {
      ctx.strokeStyle = INK; ctx.lineWidth = 8.4;
      ctx.beginPath(); ctx.moveTo(-10, sy); ctx.lineTo(-33, ey); ctx.stroke();
      ctx.strokeStyle = colors[1]; ctx.lineWidth = 5.4;
      ctx.beginPath(); ctx.moveTo(-10, sy); ctx.lineTo(-22, (sy + ey) * 0.5); ctx.stroke();
      ctx.strokeStyle = colors[0]; ctx.lineWidth = 4.8;
      ctx.beginPath(); ctx.moveTo(-22, (sy + ey) * 0.5); ctx.lineTo(-33, ey); ctx.stroke();
      FX.disc(ctx, -34, ey, 4.5, 2.5); FX.ink(ctx, "#111827", 1.3, INK);
    }

    // Tapered horizontal athletic torso with 2-tone cel shading & belt
    FX.poly(ctx, [-12, -7.5, 13, -10, 13, 9.5, -12, 7.5]);
    FX.ink(ctx, colors[0], 2, INK);
    ctx.fillStyle = "rgba(255,255,255,0.22)";
    ctx.fillRect(-10, -8, 21, 5);
    ctx.fillStyle = "rgba(9,16,31,0.24)";
    ctx.fillRect(-10, 3, 21, 4.5);
    ctx.fillStyle = "#0f172a"; ctx.fillRect(-12, -7.5, 3, 15);

    // Neck, head, hair & cap looking forward toward outstretched glove
    FX.box(ctx, 11.5, -5.5, 4.5, 5.5, 1.5); FX.ink(ctx, skinCol, 1.2, INK);
    if (app) drawHairUnderCap(ctx, 19, -3, 6.4, app, 1);
    FX.disc(ctx, 19, -3, 6.4); FX.ink(ctx, skinCol, 1.8, INK);
    if (app) drawFacialDetails(ctx, 19, -3, 6.4, app, 1);
    FX.disc(ctx, 18, -6, 7.0, 4.2); FX.ink(ctx, colors[2], 1.6, INK);
    FX.box(ctx, 19, -6.2, 8.2, 2.6, 1.2); FX.ink(ctx, colors[2], 1.2, INK);

    // Fully outstretched athletic glove arm + forearm + stitched leather glove!
    ctx.strokeStyle = INK; ctx.lineWidth = 7.4;
    ctx.beginPath(); ctx.moveTo(10, 3); ctx.lineTo(32, 2); ctx.stroke();
    ctx.strokeStyle = colors[0]; ctx.lineWidth = 4.6;
    ctx.beginPath(); ctx.moveTo(10, 3); ctx.lineTo(22, 2.5); ctx.stroke();
    ctx.strokeStyle = skinCol; ctx.lineWidth = 4.0;
    ctx.beginPath(); ctx.moveTo(22, 2.5); ctx.lineTo(32, 2); ctx.stroke();
    FX.glow(ctx, 36, 2, 16, "#00e5ff", 0.38);
    drawLeatherGlove(ctx, 36, 2, 8.4, false);
    ctx.restore();
  }

  function drawDefense(ctx, s, t, ui) {
    const calm = FX.view.calm;
    const youColors = getTeamColors(s, ui);
    const oppColors = getOpponentColors(s, ui);
    const defIsYou = s.half !== "top" && s.mode !== "bp" && s.mode !== "derby";
    const defSide = defIsYou ? "you" : "cpu";
    const defColors = defIsYou ? youColors : oppColors;
    const roster = getRoster(s, ui);
    const lineup = roster && Array.isArray(roster.lineup) ? roster.lineup : null;
    const hbTarget = s.hitBall ? getHitBallTarget(s) : null;
    const hbLive = (s.hitBall && !s.hitBall.landed) ? evalHitBall3D(s.hitBall) : null;
    const isFieldPlay = s.phase === "fieldPlay" && Boolean(s.fieldPlay);
    const fp = isFieldPlay ? s.fieldPlay : null;
    const dp = (!isFieldPlay && s.defPlay) ? s.defPlay : null;
    const isFieldingSwing = s.phase === "fieldSwing";
    const fieldQ = isFieldingSwing ? FX.clamp((s.fieldT || 0) / (s.fieldDur || 1.5), 0, 1) : 0;

    // Pre-pitch MLB "creep step" ready bounce synchronized right as the pitch crosses home plate!
    let pitchCreep = 0;
    if (!calm) {
      if (s.phase === "pitch" && s.pitch && s.pitch.dur) {
        const pf = s.pitch.t / s.pitch.dur;
        if (pf > 0.50 && pf < 0.96) pitchCreep = Math.sin(((pf - 0.50) / 0.46) * Math.PI);
      } else if (s.phase === "pitchFlightCpu" && s.cpuPitch && s.cpuPitch.dur) {
        const cf = s.cpuPitch.t / s.cpuPitch.dur;
        if (cf > 0.35 && cf < 0.95) pitchCreep = Math.sin(((cf - 0.35) / 0.60) * Math.PI);
      }
    }

    function fielderAppearance(idx, role) {
      if (defIsYou && lineup) {
        const match = lineup.find(p => String(p.pos || "").toUpperCase() === role) || lineup[idx % lineup.length];
        return getAppearance(match);
      }
      return getAppearance({ id: (idx + 3) % 9, skin: (idx * 2 + 1) % 6, eyewear: idx % 3 === 0 ? "eyeblack" : "none", facialHair: idx % 4 === 0 ? "mustache" : "none", jewelry: "none" });
    }

    // Helper to draw the active controlled fielder (works for 1B..RF AND Pitcher comebackers!)
    function drawActiveFielder(fx, fy, bob, role) {
      const sc = FX.clamp(0.60 + ((fy - 190) / 310) * 0.36, 0.60, 0.98);
      const pulse = calm ? 1 : 0.78 + 0.22 * Math.sin(t * 9);
      const ringCol = fp.stage === "throw" ? "#ffd54f" : "#00e5ff";
      const fApp = fielderAppearance(0, role || "CF");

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

      const isAutoInfield = fp.controlMode === "auto_infield" || fp.playType === "infield_grounder";
      if (fp.stage === "chase" && !(fp.diveT > 0) && !isAutoInfield) {
        const curX = fp.mouseX !== undefined ? fp.mouseX : (ui && ui.fieldX !== undefined ? ui.fieldX : (ui && ui.worldX !== undefined ? ui.worldX : fp.landX));
        const curY = fp.mouseY !== undefined ? fp.mouseY : (ui && ui.fieldY !== undefined ? ui.fieldY : (ui && ui.worldY !== undefined ? ui.worldY : fp.landY));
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

      const dvx = fp.diveVx !== undefined ? fp.diveVx : (fp.diveDx !== undefined ? fp.diveDx : 1);
      const dvy = fp.diveVy !== undefined ? fp.diveVy : (fp.diveDy !== undefined ? fp.diveDy : 0);
      if (fp.diveT > 0) {
        const dKey = `dive_${s.inning}_${s.outs ? s.outs[1] : 0}_${Math.round(fp.landX || 0)}_${Math.round(fp.landY || 0)}`;
        if (look.diveKey !== dKey) {
          look.diveKey = dKey;
          FX.diveSpray(fx, fy + 2, dvx, dvy);
        }
        drawDivingFielder(ctx, fx, fy, sc, defColors, dvx, dvy, fp.diveT, fp.diveDur, { appearance: fApp, side: defSide });
      } else {
        const ballX = fp.ballX !== undefined ? fp.ballX : (fp.bx !== undefined ? fp.bx : fx);
        const ballY = fp.ballY !== undefined ? fp.ballY : (fp.by !== undefined ? fp.by : fy);
        const ballZ = fp.ballZ !== undefined ? fp.ballZ : (fp.bz !== undefined ? fp.bz : 0);
        const fvx = fp.fvx !== undefined ? fp.fvx : (fp.vx !== undefined ? fp.vx : (ballX - fx));
        const fvy = fp.fvy !== undefined ? fp.fvy : (fp.vy !== undefined ? fp.vy : (ballY - fy));
        const moving = fp.stage === "chase" && (
          Math.hypot(fvx || 0, fvy || 0) > 12 ||
          Math.hypot(ballX - fx, ballY - fy) > 10
        );
        const throwPose = fp.stage === "throw" ? "cocked" : (fp.stage === "throwFlight" ? "follow" : null);
        const ballDist = Math.hypot(ballX - fx, ballY - fy);
        const reach = fp.stage === "chase" ? FX.clamp(1 - ballDist / 70, 0, 1) : 0.2;
        const isGrounder = fp.playType === "infield_grounder" || fp.playType === "outfield_grounder" || fp.contactKind === "grounder" || fp.isGrounder || ballZ < 12;
        const scoop = (fp.stage === "chase" && isGrounder && ballDist < 54) ? FX.clamp(1 - ballDist / 54, 0, 1) : 0;
        if (moving && !calm && Math.random() < 0.24) {
          FX.emit({
            x: fx + (Math.random() - 0.5) * 6, y: fy + 2,
            vx: -Math.sign(fvx || 1) * (12 + Math.random() * 18), vy: -8 - Math.random() * 12,
            grow: 8, size: 3.2, alpha: 0.26, life: 0.25, color: "#c9a67a", kind: "smoke"
          });
        }
        drawFielder(ctx, fx, fy, sc, defColors, reach, 0, bob, moving ? t * 18 : null, throwPose, {
          appearance: fApp,
          side: defSide,
          dir: fvx >= 0 ? 1 : -1,
          facing: fvx >= 0 ? 1 : -1,
          scoop
        });
      }
    }

    // v0.8.0: When fp.fielders array is present during fieldPlay, draw ALL 7+ live defenders (base coverage + auto-infield scoopers!)
    if (isFieldPlay && Array.isArray(fp.fielders) && fp.fielders.length > 0) {
      const sorted = fp.fielders.map((ff, idx) => ({ ff, idx })).sort((a, b) => (a.ff.y || 0) - (b.ff.y || 0));
      for (let si = 0; si < sorted.length; si++) {
        const { ff, idx } = sorted[si];
        if (!ff) continue;
        const role = ff.role || (FIELDERS[idx] ? FIELDERS[idx].role : "CF");
        const bob = calm ? 0 : Math.sin(t * 3.4 + idx * 1.3) * 1.2;
        const isActive = Boolean(ff.active || idx === fp.fielderIdx || idx === fp.activeIdx || (fp.role && role === fp.role && fp.fielderIdx === undefined && fp.activeIdx === undefined));
        if (isActive) {
          const ax = fp.fx !== undefined ? fp.fx : (ff.x !== undefined ? ff.x : 480);
          const ay = fp.fy !== undefined ? fp.fy : (ff.y !== undefined ? ff.y : 300);
          drawActiveFielder(ax, ay, bob, role);
          continue;
        }
        // Non-active pitcher is already drawn by drawPitcher() on the mound!
        if (role === "P") continue;
        const fx = ff.x !== undefined ? ff.x : (FIELDERS[idx] ? FIELDERS[idx].x : 480);
        const fy = ff.y !== undefined ? ff.y : (FIELDERS[idx] ? FIELDERS[idx].y : 300);
        const sc = FX.clamp(0.58 + ((fy - 180) / 315) * 0.36, 0.58, 0.96);
        const fApp = fielderAppearance(idx, role);
        const fvx = ff.vx || 0;
        const fvy = ff.vy || 0;
        const spd = Math.hypot(fvx, fvy);
        const facing = ff.facing !== undefined ? ff.facing : (Math.abs(fvx) > 6 ? (fvx >= 0 ? 1 : -1) : (fx < 480 ? 1 : -1));
        const pose = ff.pose || (spd > 18 ? "sprint" : "ready");
        const isSprinting = pose === "sprint" || spd > 18;
        if (pose === "dive") {
          drawDivingFielder(ctx, fx, fy, sc, defColors, facing * 80, 0, 0.25, 0.4, { appearance: fApp, side: defSide });
        } else {
          if (isSprinting && !calm && Math.random() < 0.16) {
            FX.emit({
              x: fx + (Math.random() - 0.5) * 5, y: fy + 2,
              vx: -facing * (10 + Math.random() * 14), vy: -6 - Math.random() * 8,
              grow: 7, size: 2.8, alpha: 0.22, life: 0.22, color: "#c9a67a", kind: "smoke"
            });
          }
          drawFielder(ctx, fx, fy, sc, defColors, pose === "scoop" ? 0.85 : (ff.covering ? 0.35 : 0.1), 0, bob,
            isSprinting ? t * 17 + idx : null,
            pose === "throw" ? "cocked" : null,
            { appearance: fApp, side: defSide, dir: facing, facing, scoop: pose === "scoop" ? 0.85 : 0 }
          );
        }
      }
      return;
    }

    // Build lookup map of animated s.defPlay actors (primary, secondary, tertiary) by fielder index
    const defActorByIdx = Object.create(null);
    if (dp) {
      for (const act of [dp.primary, dp.secondary, dp.tertiary]) {
        if (!act) continue;
        let idx = typeof act.idx === "number" ? act.idx : -1;
        if (idx < 0 && act.role) idx = FIELDERS.findIndex(ff => ff.role === act.role);
        if (idx >= 0 && idx < FIELDERS.length) defActorByIdx[idx] = act;
      }
    }

    // Pick closest fielder (used when neither fieldPlay nor defPlay overrides movement)
    let closestIdx = -1, bestDist = 1e9;
    const pitcherIsActive = isFieldPlay && fp.role === "P";
    if (isFieldPlay && fp.role && !pitcherIsActive) {
      closestIdx = FIELDERS.findIndex(f => f.role === fp.role);
    } else if (isFieldPlay && !pitcherIsActive && fp.fielderIdx !== undefined) {
      closestIdx = FX.clamp(fp.fielderIdx, 0, FIELDERS.length - 1);
    } else if (hbTarget) {
      for (let i = 0; i < FIELDERS.length; i++) {
        const d = Math.hypot(FIELDERS[i].x - hbTarget.x, FIELDERS[i].y - hbTarget.y);
        if (d < bestDist) { bestDist = d; closestIdx = i; }
      }
    } else if (isFieldingSwing) {
      closestIdx = 6;
    }

    for (let i = 0; i < FIELDERS.length; i++) {
      const f = FIELDERS[i];
      const bob = calm ? 0 : Math.sin(t * 3.4 + i * 1.3) * 1.2;
      const fApp = fielderAppearance(i, f.role);

      if (isFieldPlay && i === closestIdx) {
        drawActiveFielder(fp.fx !== undefined ? fp.fx : f.x, fp.fy !== undefined ? fp.fy : f.y, bob, f.role);
        continue;
      }

      // Live Animated s.defPlay Actor (primary / secondary / tertiary chasing, diving, scooping & throwing!)
      const dpAct = defActorByIdx[i];
      if (dpAct) {
        const ax = dpAct.x !== undefined ? dpAct.x : f.x;
        const ay = dpAct.y !== undefined ? dpAct.y : f.y;
        const sc = FX.clamp(0.58 + ((ay - 175) / 315) * 0.36, 0.58, 0.96);
        const pose = dpAct.pose || "ready";
        const facing = dpAct.facing !== undefined ? dpAct.facing : 1;

        if (pose === "dive") {
          const dk = `defdive_${s.inning}_${s.pitchCount || 0}_${i}_${Math.round(dp.landX || 0)}`;
          if (look.defDiveKey !== dk && !calm) {
            look.defDiveKey = dk;
            if (FX.diveSpray) FX.diveSpray(ax, ay + 2, facing * 90, 0);
            FX.burst(12, 130, { x: ax, y: ay + 2, color: "#d7b48a", life: 0.38, kind: "smoke", size: 4.8 });
          } else if (!calm && Math.random() < 0.30) {
            FX.emit({
              x: ax - facing * 8 + (Math.random() - 0.5) * 8, y: ay + 3,
              vx: -facing * (18 + Math.random() * 24), vy: -10 - Math.random() * 14,
              grow: 12, size: 3.8, alpha: 0.30, life: 0.28, color: "#d2b48c", kind: "smoke"
            });
          }
          drawFielder(ctx, ax, ay, sc, defColors, 1, 0, 0, null, null, {
            appearance: fApp, side: defSide, pose: "dive", diving: true, facing, dir: facing
          });
        } else {
          if (pose === "sprint" && !calm && Math.random() < 0.22) {
            FX.emit({
              x: ax + (Math.random() - 0.5) * 6, y: ay + 2,
              vx: -facing * (12 + Math.random() * 16), vy: -7 - Math.random() * 10,
              grow: 8, size: 3.0, alpha: 0.24, life: 0.24, color: "#c9a67a", kind: "smoke"
            });
          }
          drawFielder(ctx, ax, ay, sc, defColors, pose === "scoop" ? 0.85 : 0.2, 0, bob,
            pose === "sprint" ? t * 18 + i : null,
            pose === "throw" ? "cocked" : null,
            {
              appearance: fApp,
              side: defSide,
              pose,
              facing,
              dir: facing,
              scoop: pose === "scoop" ? 0.9 : 0
            }
          );
        }
        continue;
      }

      // Dramatic MLB reaction: infielders/outfielders dive or lunge in vain as a BARRELED! laser rockets past!
      if (hbLive && s.hitBall && s.hitBall.barreled && !calm) {
        const dxB = hbLive.gx - f.x;
        const dyB = hbLive.gy - f.y;
        const distB = Math.hypot(dxB, dyB);
        const isInfielder = i < 4;
        if (isInfielder && distB < 92 && hbLive.u > 0.10 && hbLive.u < 0.65 && hbLive.z < 64) {
          const diveFrac = FX.clamp((hbLive.u - 0.10) / 0.38, 0, 1);
          drawDivingFielder(ctx, f.x + Math.sign(dxB || 1) * diveFrac * 18, f.y + dyB * 0.10, f.s, defColors, dxB || 1, dyB * 0.3, (1 - diveFrac) * 0.42, 0.42, { appearance: fApp, side: defSide });
          continue;
        } else if (!isInfielder && distB < 165 && hbLive.u > 0.25) {
          const sprintDir = dxB >= 0 ? 1 : -1;
          const shift = FX.clamp(dxB * 0.26 * hbLive.u, -36, 36);
          drawFielder(ctx, f.x, f.y, f.s, defColors, FX.clamp(hbLive.u * 1.1, 0, 1), shift, bob, t * 17 + i, null, {
            appearance: fApp, side: defSide, dir: sprintDir, facing: sprintDir
          });
          continue;
        }
      }

      let reach = 0, shiftX = 0, runPhase = null, dir = 0;
      if (i === closestIdx && !dp) {
        if (isFieldingSwing) {
          reach = FX.clamp(fieldQ * 1.25, 0, 1);
          shiftX = FX.lerp(0, (GLOVE.x - f.x) * 0.55, fieldQ);
          runPhase = fieldQ < 0.85 ? t * 17 : null;
          dir = GLOVE.x >= f.x ? 1 : -1;
        } else if (hbTarget && s.hitBall) {
          const prog = FX.clamp((s.hitBall.t || 0) / Math.max(0.2, s.hitBall.dur || 1.6), 0, 1);
          reach = FX.clamp(prog * 1.1, 0, 1);
          shiftX = FX.clamp((hbTarget.x - f.x) * 0.25 * prog, -28, 28);
          if (Math.abs(shiftX) > 4 && prog < 0.92) { runPhase = t * 16; dir = shiftX >= 0 ? 1 : -1; }
        }
      }
      drawFielder(ctx, f.x, f.y, f.s, defColors, reach, shiftX, bob, runPhase, null, {
        appearance: fApp, side: defSide, dir, facing: dir || 1, creep: runPhase === null ? pitchCreep : 0
      });
    }

    if (pitcherIsActive) {
      drawActiveFielder(fp.fx !== undefined ? fp.fx : MOUND.x, fp.fy !== undefined ? fp.fy : MOUND.y, 0, "P");
    }

    // Render ALL active throws in s.defPlay.throws (crisp baseball, glowing comic trail, ground shadow & animated base target ring!)
    if (dp && Array.isArray(dp.throws) && dp.throws.length > 0) {
      const baseLabels = { first: "1B", second: "2B", third: "3B", home: "HOME" };
      for (let ti = 0; ti < dp.throws.length; ti++) {
        const th = dp.throws[ti];
        if (!th || th.done) continue;
        const startT = th.startT !== undefined ? th.startT : 0;
        const dur = Math.max(0.05, th.dur || 0.48);
        const u = (dp.t - startT) / dur;
        if (!th.active && (u < 0 || u > 1)) continue;
        const cu = FX.clamp(u, 0, 1);
        const bx = th.x !== undefined ? th.x : FX.lerp(th.fromX, th.toX, cu);
        const by = th.y !== undefined ? th.y : FX.lerp(th.fromY, th.toY, cu);
        const bz = th.z !== undefined ? th.z : Math.sin(cu * Math.PI) * 34;

        // 1. Animated target ring pulsing at receiving base (1B / 2B / 3B / HOME)
        const pulse = calm ? 0.85 : (0.72 + 0.28 * Math.sin(t * 16));
        ctx.save();
        FX.glow(ctx, th.toX, th.toY, 24, "#00e5ff", 0.34 * pulse);
        ctx.strokeStyle = "#fde047";
        ctx.lineWidth = 2.4;
        FX.disc(ctx, th.toX, th.toY, (16 + (1 - cu) * 8) * pulse, (6.5 + (1 - cu) * 3.2) * pulse);
        ctx.stroke();
        ctx.strokeStyle = "#00e5ff";
        ctx.lineWidth = 1.4;
        FX.disc(ctx, th.toX, th.toY, 12, 4.8);
        ctx.stroke();
        const bLbl = baseLabels[th.toBase] || String(th.toRole || "1B").toUpperCase();
        FX.text(ctx, bLbl, th.toX, th.toY - 16, { size: 9.5, weight: 900, font: FONT, color: "#fde047", line: INK, width: 2.2 });
        ctx.restore();

        // 2. Ground shadow beneath thrown baseball (y + z * 0.6 relative to visual ball height)
        const shadowAlpha = FX.clamp(0.38 - bz * 0.004, 0.16, 0.38);
        const shadowR = FX.clamp(5.2 - bz * 0.04, 3.0, 5.2);
        FX.shadow(ctx, bx, by + bz * 0.15, shadowR * 1.25, shadowR * 0.52, shadowAlpha);

        // 3. Glowing comic motion-streak trail + spinning red-seam white baseball!
        const trailPts = [];
        const trailSteps = 5;
        for (let k = trailSteps; k >= 0; k--) {
          const tu = FX.clamp(cu - k * 0.065, 0, 1);
          const tx = FX.lerp(th.fromX, th.toX, tu);
          const ty = FX.lerp(th.fromY, th.toY, tu);
          const tz = Math.sin(tu * Math.PI) * 34;
          trailPts.push([tx, ty - tz]);
        }
        drawBaseball(ctx, bx, by - bz, 5.4, t * 28, trailPts, "#38bdf8", null);
      }
    }
  }

  function basePoint(idx) {
    if (idx <= 0 || idx >= 4) return [PLATE.x, PLATE.y];
    return BASES[idx - 1];
  }

  /** Realistic MLB banana-turn base-rounding path curving slightly wide outside 1B/2B/3B! */
  function evalRunnerPathPoint(fromB, segIdx, segT, totalSegs) {
    const curBase = fromB + segIdx;
    const nextBase = Math.min(4, curBase + 1);
    const a = basePoint(curBase);
    const b = basePoint(nextBase);
    let rx = FX.lerp(a[0], b[0], segT);
    let ry = FX.lerp(a[1], b[1], segT);
    // Curve naturally outward from infield center (480, 400) when rounding bases on multi-base runs!
    const rounding = totalSegs > 1 || (curBase >= 1 && curBase <= 3);
    if (rounding) {
      const midX = (a[0] + b[0]) * 0.5;
      const midY = (a[1] + b[1]) * 0.5;
      const outX = midX - 480;
      const outY = midY - 402;
      const outLen = Math.hypot(outX, outY) || 1;
      const bow = Math.sin(segT * Math.PI) * (totalSegs > 1 ? 15.5 : 6.5);
      rx += (outX / outLen) * bow;
      ry += (outY / outLen) * bow * 0.65;
    }
    return { x: rx, y: ry, dir: b[0] >= a[0] ? 1 : -1 };
  }

  function drawMiniRunner(ctx, x, y, colors, stridePhase, dir, running, extra) {
    const opt = extra || {};
    const app = opt.appearance || null;
    const skinCol = app ? getSkinColor(app.skin) : "#e2b591";
    const num = opt.num !== undefined && opt.num !== null ? String(opt.num) : "";

    // v0.8.0 Retro-Modern glove-free baserunner sprite (batting helmet + batting gloves, ZERO fielding glove!)
    const side = isCpuTeam(colors, opt.side) ? "cpu" : "you";
    const rSp = getSprite("runner_" + side + "_" + (running ? 1 : 0));
    if (rSp) {
      const sc = FX.clamp(0.62 + ((y - 290) / 220) * 0.34, 0.62, 0.96);
      const hop = running && !FX.view.calm ? Math.abs(Math.cos(stridePhase)) * 3.6 : 0;
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(sc, sc);
      drawPlayerShadow(ctx, 0, 2, 16, 4.6, 0.40);
      ctx.translate(0, -hop);
      if (dir < 0) ctx.scale(-1, 1);
      if (running) ctx.rotate(0.06);
      drawSpriteAnchored(ctx, rSp, running ? 70 : 64, 0.5, 0.985);
      ctx.restore();
      return;
    }

    ctx.save();
    ctx.translate(x, y);
    const s = 0.78;
    ctx.scale(dir < 0 ? -s : s, s);
    drawPlayerShadow(ctx, 0, 2, 13, 4.0, 0.36);

    const lean = running ? 0.28 : 0.05;
    const legA = running ? Math.sin(stridePhase) * 10.0 : 0;
    const legB = running ? Math.sin(stridePhase + Math.PI) * 10.0 : 0;
    const hop = running ? Math.abs(Math.cos(stridePhase)) * 3.8 : 0;

    ctx.translate(0, -hop);
    // Athletic sprinting legs with pants, bent knees, stirrup socks & cleats
    for (const [hx, sw] of [[-2.5, legB], [2.5, legA]]) {
      const kx = hx + sw * 0.55, ky = -8.5;
      const fx = hx + sw, fy = 0;
      ctx.strokeStyle = INK; ctx.lineWidth = 7.6;
      ctx.beginPath(); ctx.moveTo(hx, -17); ctx.lineTo(kx, ky); ctx.lineTo(fx, fy); ctx.stroke();
      ctx.strokeStyle = colors[1]; ctx.lineWidth = 4.8;
      ctx.beginPath(); ctx.moveTo(hx, -17); ctx.lineTo(kx, ky); ctx.stroke();
      ctx.strokeStyle = colors[0]; ctx.lineWidth = 4.2;
      ctx.beginPath(); ctx.moveTo(kx, ky); ctx.lineTo(fx, fy); ctx.stroke();
      FX.disc(ctx, fx + 1.5, 1.5, 4.4, 2.2); FX.ink(ctx, "#0f172a", 1.2, INK);
    }

    // Tapered athletic torso + 2-tone cel shading + jersey number
    ctx.save();
    ctx.rotate(lean);
    FX.poly(ctx, [-9.5, -36, 9.5, -36, 7.2, -16, -7.2, -16]);
    FX.ink(ctx, colors[0], 1.8, INK);
    ctx.fillStyle = "rgba(255,255,255,0.22)";
    ctx.fillRect(-8, -35, 5, 17);
    ctx.fillStyle = "#0f172a"; ctx.fillRect(-7.5, -18, 15, 2.8);
    if (num) {
      ctx.save();
      if (dir < 0) ctx.scale(-1, 1);
      FX.text(ctx, num, 0, -25.5, { size: 9, weight: 900, font: FONT, color: "#ffffff", line: INK, width: 1.8 });
      ctx.restore();
    }
    // Pumping 2-segment sprint arm (shoulder -> elbow -> forearm)
    const armSw = legB * 0.92;
    const elX = armSw * 0.55 - 2, elY = -23;
    const hdX = armSw + 4.5, hdY = -26.5;
    ctx.strokeStyle = INK; ctx.lineWidth = 6.2;
    ctx.beginPath(); ctx.moveTo(0, -31); ctx.lineTo(elX, elY); ctx.lineTo(hdX, hdY); ctx.stroke();
    ctx.strokeStyle = colors[0]; ctx.lineWidth = 3.8;
    ctx.beginPath(); ctx.moveTo(0, -31); ctx.lineTo(elX, elY); ctx.stroke();
    ctx.strokeStyle = skinCol; ctx.lineWidth = 3.2;
    ctx.beginPath(); ctx.moveTo(elX, elY); ctx.lineTo(hdX, hdY); ctx.stroke();

    // Neck, hair peeking under helmet, face & glossy batting helmet with earflap
    FX.box(ctx, -2.4, -39, 4.8, 4, 1.2); FX.ink(ctx, skinCol, 1.1, INK);
    if (app) drawHairUnderCap(ctx, 0, -44, 6.4, app, 1);
    FX.disc(ctx, 0, -44, 6.4); FX.ink(ctx, skinCol, 1.6, INK);
    if (app) drawFacialDetails(ctx, 0, -44, 6.4, app, 1);
    FX.disc(ctx, 0, -47, 7.1, 4.9); FX.ink(ctx, colors[2], 1.6, INK);
    FX.box(ctx, -5.2, -47.2, 4.2, 5.5, 1.5); FX.ink(ctx, colors[2], 1.2, INK);
    FX.box(ctx, 0.5, -48.2, 9.6, 2.8, 1.2); FX.ink(ctx, colors[2], 1.2, INK);
    ctx.strokeStyle = "rgba(255,255,255,0.48)"; ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.arc(-1.5, -47.5, 4.2, -2.5, -1.0); ctx.stroke();
    ctx.restore();
    ctx.restore();
  }

  function drawBaserunners(ctx, s, t, ui) {
    const calm = FX.view.calm;
    const youColors = getTeamColors(s, ui);
    const oppColors = getOpponentColors(s, ui);
    const team = s.half !== "top" && s.mode !== "bp" && s.mode !== "derby" ? 1 : 0;
    const offColors = team === 0 ? youColors : oppColors;
    const roster = getRoster(s, ui);
    const lineup = roster && Array.isArray(roster.lineup) ? roster.lineup : null;
    const activeRunners = Array.isArray(s.runners) ? s.runners : [];
    const occupiedByAnim = { 1: false, 2: false, 3: false };

    function runnerExtra(slotIdx, rTeam) {
      if ((rTeam === 0 || (rTeam === undefined && team === 0)) && lineup && lineup.length) {
        const pl = lineup[((s.lineupIdx || 0) - slotIdx + lineup.length * 4) % lineup.length];
        return { appearance: getAppearance(pl), num: pl.num };
      }
      return { appearance: getAppearance({ id: (slotIdx + 2) % 9, skin: (slotIdx * 2) % 6 }), num: String(10 + slotIdx * 7) };
    }

    // 1. Active sprinting runners along realistic MLB base-rounding arcs (with slide dust puff on base arrival!)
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
      const pt = evalRunnerPathPoint(fromB, segIdx, segT, totalSegs);
      const rColors = (r.team === 1) ? oppColors : (r.team === 0 ? youColors : offColors);

      // Crisp dirt slide dust puff as runner arrives cleanly at destination base!
      if (!calm && segIdx === totalSegs - 1 && segT > 0.86 && segT < 0.99 && Math.random() < 0.35) {
        FX.emit({
          x: pt.x - pt.dir * 5 + (Math.random() - 0.5) * 6, y: pt.y + 3,
          vx: -pt.dir * (14 + Math.random() * 20), vy: -10 - Math.random() * 14,
          grow: 14, size: 4.4, alpha: 0.34, life: 0.32, color: "#d7b48a", kind: "smoke"
        });
      }
      drawMiniRunner(ctx, pt.x, pt.y, rColors, t * 14.5 + i * 2.1, pt.dir, true, runnerExtra(i, r.team));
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
        const pt = evalRunnerPathPoint(fromB, 0, sp, 1);

        if (!calm && sp > 0.04 && sp < 0.96) {
          look.stealDustT -= FX.view.dt;
          if (look.stealDustT <= 0) {
            look.stealDustT = 0.055;
            FX.emit({
              x: pt.x - pt.dir * 6 + (Math.random() - 0.5) * 4,
              y: pt.y + 2,
              vx: -pt.dir * (16 + Math.random() * 20),
              vy: -10 - Math.random() * 14,
              grow: 14, size: 4.5, alpha: 0.34, life: 0.34, color: "#d7b48a", kind: "smoke"
            });
          }
        }
        FX.glow(ctx, pt.x, pt.y - 12, 22, "#ffd54f", 0.28);
        drawMiniRunner(ctx, pt.x, pt.y, offColors, t * 20, pt.dir, true, runnerExtra(fromB, team));
      }
    }

    // 1c. Live FieldPlay offensive runner(s): prefer v0.8.0 fp.liveRunners (exact per-runner curBase!) with legacy runnerProgress fallback
    if (s.phase === "fieldPlay" && s.fieldPlay && activeRunners.length === 0) {
      const fp = s.fieldPlay;
      if (Array.isArray(fp.liveRunners) && fp.liveRunners.length > 0) {
        // Suppress stationary fallback runners while liveRunners owns all offensive runners on the field
        occupiedByAnim[1] = true;
        occupiedByAnim[2] = true;
        occupiedByAnim[3] = true;
        for (let ri = 0; ri < fp.liveRunners.length; ri++) {
          const lr = fp.liveRunners[ri];
          if (!lr || lr.out || lr.scored) continue;
          const cb = FX.clamp(lr.curBase !== undefined ? lr.curBase : (lr.startBase || 0), 0, 4);
          if (cb <= 0.01 && lr.startBase === 0) continue;
          const segBase = Math.min(3, Math.floor(cb));
          const segT = cb >= 4 ? 1 : (cb - segBase);
          const isMoving = lr.moving !== undefined ? Boolean(lr.moving) : (segT > 0.01 && segT < 0.99);
          const pt = evalRunnerPathPoint(segBase, 0, segT, 1);
          if (!calm && isMoving && segT > 0.85 && segT < 0.99 && Math.random() < 0.30) {
            FX.emit({
              x: pt.x - pt.dir * 5 + (Math.random() - 0.5) * 5, y: pt.y + 3,
              vx: -pt.dir * (14 + Math.random() * 18), vy: -9 - Math.random() * 12,
              grow: 12, size: 4.0, alpha: 0.32, life: 0.28, color: "#d7b48a", kind: "smoke"
            });
          }
          drawMiniRunner(ctx, pt.x, pt.y, offColors, t * 17 + ri * 1.9, pt.dir, isMoving, runnerExtra(lr.startBase || ri, team));
        }
      } else {
        const prog = Math.max(0, fp.runnerProgress || 0);
        if (prog > 0.005) {
          const maxSeg = Math.min(3, Math.floor(prog));
          const segT = prog >= 4 ? 1 : (prog - maxSeg);
          const pt = evalRunnerPathPoint(0, maxSeg, segT, Math.max(1, maxSeg + 1));
          drawMiniRunner(ctx, pt.x, pt.y, offColors, t * 17, pt.dir, true, runnerExtra(0, team));

          if (bases) {
            for (let bIdx = 0; bIdx < 3; bIdx++) {
              if (!bases[bIdx]) continue;
              occupiedByAnim[bIdx + 1] = true;
              const adv = Math.min(4 - (bIdx + 1), prog);
              const curBase = bIdx + 1 + adv;
              const fIdx = Math.min(3, Math.floor(curBase));
              const sT = curBase >= 4 ? 1 : (curBase - fIdx);
              const upt = evalRunnerPathPoint(bIdx + 1, Math.max(0, fIdx - (bIdx + 1)), sT, 2);
              drawMiniRunner(ctx, upt.x, upt.y, offColors, t * 16 + bIdx * 1.7, upt.dir, true, runnerExtra(bIdx + 1, team));
            }
          }
        }
      }
    }

    // 2. Stationary baserunners standing off occupied bags taking a rhythmic lead
    if (bases) {
      const leads = [
        { dx: -16, dy: -12, dir: -1 },
        { dx: -22, dy: 8,   dir: -1 },
        { dx: 16,  dy: 14,  dir: 1 }
      ];
      for (let b = 0; b < 3; b++) {
        if (!bases[b] || occupiedByAnim[b + 1]) continue;
        const pos = BASES[b];
        const ld = leads[b];
        const sway = calm ? 0 : Math.sin(t * 2.8 + b * 1.9) * 3.5;
        drawMiniRunner(ctx, pos[0] + ld.dx + sway * ld.dir, pos[1] + ld.dy, offColors, 0, ld.dir, false, runnerExtra(b + 1, team));
      }
    }
  }

  // =========================================================================
  // 3. MULTI-STAGE MLB THE SHOW PITCHER, BATTER, CATCHER & UMPIRE
  // =========================================================================

  function drawPitcher(ctx, frac, wf, colors, active, opts) {
    const x = MOUND.x, y = MOUND.y;
    const windup = wf || 0.40;
    const appearance = opts ? getAppearance(opts.appearance || opts) : getAppearance({ id: 0, skin: 1, hairStyle: "fade", eyewear: "none", facialHair: "goatee", jewelry: "gold_chain" });
    const skinCol = appearance ? getSkinColor(appearance.skin) : "#e2b591";
    const num = opts && opts.num !== undefined ? opts.num : null;
    const calm = FX.view.calm;

    // Nano Banana transparent human pitcher sprite (0=set, 1=leg kick, 2=release whip, 3=follow-through)
    const side = isCpuTeam(colors, opts && opts.side) ? "cpu" : "you";
    let pFrame = 0;
    if (active && frac >= 0.04) {
      if (frac < windup * 0.85) pFrame = 1;
      else if (frac < windup + 0.18) pFrame = 2;
      else pFrame = 3;
    }
    const pSp = getSprite("pitcher_" + side + "_" + pFrame);
    if (pSp) {
      const t = FX.view.t || 0;
      const breathe = calm ? 0 : Math.sin(t * 2.8) * 0.8;
      const strideDy = pFrame === 0 ? 0 : (pFrame === 1 ? 1.5 : (pFrame === 2 ? 6.5 : 9.0));
      const pHeight = pFrame === 3 ? 80 : (pFrame === 2 ? 92 : (pFrame === 1 ? 90 : 88));
      const ax = pFrame === 1 ? 0.54 : (pFrame === 2 ? 0.55 : 0.50);

      // Subtle mound dirt kick-up & whip flash during arm whip release!
      if (pFrame === 2 && !calm && frac >= windup * 0.85 && frac < windup + 0.05 && Math.random() < 0.32) {
        FX.emit({
          x: x - 8 + (Math.random() - 0.5) * 6, y: y + 7,
          vx: -18 - Math.random() * 20, vy: -14 - Math.random() * 16,
          grow: 10, size: 3.4, alpha: 0.28, life: 0.28, color: "#c98b54", kind: "smoke"
        });
      }

      ctx.save();
      ctx.translate(x, y + 8 + strideDy);
      drawPlayerShadow(ctx, 0, 1, pFrame === 3 ? 22 : 17, 5.2, 0.42);
      if (pFrame === 2 && !calm) {
        // Comic release whip speed lines + subtle golden release burst
        ctx.save();
        ctx.strokeStyle = "rgba(255, 251, 235, 0.72)";
        ctx.lineWidth = 2.0;
        ctx.beginPath();
        ctx.arc(-14, -74, 18, -2.5, -0.7);
        ctx.stroke();
        ctx.strokeStyle = "rgba(0, 229, 255, 0.52)";
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.arc(-14, -74, 22, -2.3, -0.9);
        ctx.stroke();
        ctx.restore();
      }
      ctx.translate(0, pFrame === 0 ? breathe * 0.5 : (pFrame === 1 ? -1.5 : 0));
      drawSpriteAnchored(ctx, pSp, pHeight, ax, 0.985);
      ctx.restore();
      return;
    }

    ctx.save();
    ctx.translate(x, y);

    // True 5-stage MLB The Show Windup & Delivery Kinematics (vector fallback):
    let legLift = 0, stride = 0, torsoLean = 0, gloveTap = 0;
    let upperArmAng = 1.05, forearmAng = 2.05; // 2-segment throwing arm!
    let gloveTuck = 0, followKick = 0, releaseFlash = 0, releaseWhip = 0;

    if (active && frac > 0) {
      if (frac < windup * 0.22) {
        // Stage 1: Poised set with rhythmic glove tap
        const u = frac / (windup * 0.22);
        gloveTap = Math.sin(u * Math.PI * 2) * 2.5;
        torsoLean = -0.04 * u;
        upperArmAng = FX.lerp(1.05, 1.35, u);
        forearmAng = FX.lerp(2.05, 2.35, u);
      } else if (frac < windup * 0.58) {
        // Stage 2: High athletic knee-lift leg kick & shoulder coil
        const u = (frac - windup * 0.22) / (windup * 0.36);
        const s = Math.sin(u * Math.PI * 0.5);
        legLift = s * 19.5;
        torsoLean = -0.25 * s;
        upperArmAng = FX.lerp(1.35, -2.65, s);
        forearmAng = FX.lerp(2.35, -1.55, s);
        gloveTuck = s * 0.45;
      } else if (frac < windup * 0.88) {
        // Stage 3: Explosive downhill stride toward home plate with laid-back high-3/4 scapular load!
        const u = (frac - windup * 0.58) / (windup * 0.30);
        const easeU = u * u;
        legLift = (1 - u) * 16;
        stride = easeU * 15.5;
        torsoLean = FX.lerp(-0.25, 0.22, easeU);
        upperArmAng = FX.lerp(-2.65, -1.65, easeU);
        forearmAng = FX.lerp(-1.55, -2.35, easeU); // classic laid-back MLB whip load!
        gloveTuck = 0.45 + u * 0.55;
      } else if (frac < windup + 0.06) {
        // Stage 4: Explosive high-3/4 arm whip release!
        const u = FX.clamp((frac - windup * 0.88) / (windup * 0.12 + 0.06), 0, 1);
        stride = 15.5;
        torsoLean = FX.lerp(0.22, 0.34, u);
        upperArmAng = FX.lerp(-1.65, -0.15, u);
        forearmAng = FX.lerp(-2.35, 0.45, u);
        gloveTuck = 1;
        releaseFlash = Math.sin(u * Math.PI);
        releaseWhip = 1;
        // Subtle mound dirt kick-up from trailing drag cleat at release!
        if (!calm && u > 0.35 && u < 0.72 && Math.random() < 0.35) {
          FX.emit({
            x: x - 8 + (Math.random() - 0.5) * 6, y: y + 4,
            vx: -18 - Math.random() * 20, vy: -14 - Math.random() * 18,
            grow: 10, size: 3.4, alpha: 0.30, life: 0.28, color: "#c98b54", kind: "smoke"
          });
        }
      } else {
        // Stage 5: Balanced square athletic fielding follow-through
        const u = FX.clamp((frac - (windup + 0.06)) / 0.36, 0, 1);
        const d = 1 - Math.pow(1 - u, 2);
        stride = FX.lerp(15.5, 11, d);
        torsoLean = FX.lerp(0.34, 0.10, d);
        upperArmAng = FX.lerp(-0.15, 1.55, d);
        forearmAng = FX.lerp(0.45, 2.25, d);
        gloveTuck = FX.lerp(1, 0.55, d);
        followKick = Math.sin(Math.min(1, u * 1.45) * Math.PI) * 11;
      }
    }

    drawPlayerShadow(ctx, 0, 3 + stride * 0.24, 18 + stride * 0.32, 5.4, 0.38);

    // Back pivot leg (tapered pants + knee-high stirrup + cleat)
    const bHipX = -4.6, bHipY = -22 + stride * 0.2;
    const bKneeX = -6.2 - followKick * 0.32, bKneeY = -11 - followKick * 0.5;
    const bFootX = -7.4 - followKick * 0.65, bFootY = -1 - followKick;
    ctx.strokeStyle = INK; ctx.lineWidth = 9.0;
    ctx.beginPath(); ctx.moveTo(bHipX, bHipY); ctx.lineTo(bKneeX, bKneeY); ctx.lineTo(bFootX, bFootY); ctx.stroke();
    ctx.strokeStyle = colors[1]; ctx.lineWidth = 6.0;
    ctx.beginPath(); ctx.moveTo(bHipX, bHipY); ctx.lineTo(bKneeX, bKneeY); ctx.stroke();
    ctx.strokeStyle = colors[0]; ctx.lineWidth = 5.2;
    ctx.beginPath(); ctx.moveTo(bKneeX, bKneeY); ctx.lineTo(bFootX, bFootY); ctx.stroke();
    FX.disc(ctx, bFootX, bFootY + 2, 5.2, 2.5); FX.ink(ctx, "#111827", 1.4, INK);

    // Front stride leg (high knee lift then drives downhill toward plate!)
    const fHipX = 4.6, fHipY = -22 + stride * 0.2;
    const fKneeX = 5.8 + stride * 0.48, fKneeY = -10.5 - legLift * 0.78;
    const fFootX = 4.6 + stride * 0.55, fFootY = 1 - legLift * 0.92 + stride * 0.38;
    ctx.strokeStyle = INK; ctx.lineWidth = 9.2;
    ctx.beginPath(); ctx.moveTo(fHipX, fHipY); ctx.lineTo(fKneeX, fKneeY); ctx.lineTo(fFootX, fFootY); ctx.stroke();
    ctx.strokeStyle = colors[1]; ctx.lineWidth = 6.2;
    ctx.beginPath(); ctx.moveTo(fHipX, fHipY); ctx.lineTo(fKneeX, fKneeY); ctx.stroke();
    ctx.strokeStyle = colors[0]; ctx.lineWidth = 5.2;
    ctx.beginPath(); ctx.moveTo(fKneeX, fKneeY); ctx.lineTo(fFootX, fFootY); ctx.stroke();
    FX.disc(ctx, fFootX, fFootY + 1.5, 5.4, 2.6); FX.ink(ctx, "#111827", 1.4, INK);

    // Articulated upper body
    ctx.save();
    ctx.translate(stride * 0.14, -23 + stride * 0.28);
    ctx.rotate(torsoLean);

    // Tapered athletic torso with sloped shoulders, pinstripes, 2-tone cel shading & waist belt
    FX.poly(ctx, [-13.2, -24.5, 13.2, -24.5, 9.6, 1, -9.6, 1]);
    FX.ink(ctx, colors[0], 2, INK);
    ctx.save();
    FX.poly(ctx, [-12.2, -23.5, 12.2, -23.5, 8.7, 0, -8.7, 0]);
    ctx.clip();
    // Crisp retro pinstripes
    ctx.strokeStyle = "rgba(255,255,255,0.14)";
    ctx.lineWidth = 0.9;
    for (let px = -10; px <= 10; px += 4) {
      ctx.beginPath(); ctx.moveTo(px, -24); ctx.lineTo(px * 0.78, 1); ctx.stroke();
    }
    ctx.fillStyle = "rgba(255,255,255,0.22)";
    FX.poly(ctx, [-13, -24, -1, -24, -3, 1, -10, 1]); ctx.fill();
    ctx.fillStyle = "rgba(9,16,31,0.26)";
    FX.poly(ctx, [3, -24, 13, -24, 10, 1, 1, 1]); ctx.fill();
    ctx.fillStyle = colors[2];
    ctx.fillRect(-13.5, -24.5, 5.5, 10);
    ctx.fillRect(8.0, -24.5, 5.5, 10);
    ctx.restore();

    // Jersey V-neck collar, center piping & belt
    ctx.strokeStyle = PAL.goldBright; ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.moveTo(-4.8, -24); ctx.lineTo(0, -18.5); ctx.lineTo(4.8, -24); ctx.stroke();
    FX.box(ctx, -9.6, -2.2, 19.2, 3.4, 1); FX.ink(ctx, "#0f172a", 1, INK);
    ctx.fillStyle = "#e2e8f0"; ctx.fillRect(-2.2, -1.8, 4.4, 2.6);

    if (appearance) drawPlayerJewelry(ctx, 0, -23.5, 6.8, appearance, FX.view.t);

    if (num !== null && num !== "") {
      FX.text(ctx, String(num), 2, -10.5, { size: 10.5, weight: 900, font: FONT, color: "rgba(255,255,255,0.95)", line: INK, width: 2 });
    }

    // 2-Segment Articulated Throwing Arm (shoulder -> elbow -> forearm -> hand)
    const shX = 9.5, shY = -19.5;
    const elX = shX + Math.cos(upperArmAng) * 10.5;
    const elY = shY + Math.sin(upperArmAng) * 10.5;
    const handX = elX + Math.cos(forearmAng) * 10.5;
    const handY = elY + Math.sin(forearmAng) * 10.5;

    // Dynamic comic whip speed-lines at high-3/4 release!
    if (releaseWhip > 0 && !calm) {
      ctx.save();
      ctx.strokeStyle = "rgba(255, 251, 235, 0.78)";
      ctx.lineWidth = 2.0;
      ctx.beginPath();
      ctx.arc(shX, shY, 20, -2.2, -0.35);
      ctx.stroke();
      ctx.strokeStyle = "rgba(0, 229, 255, 0.55)";
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(shX, shY, 23.5, -2.0, -0.5);
      ctx.stroke();
      ctx.restore();
    }

    ctx.strokeStyle = INK; ctx.lineWidth = 7.8;
    ctx.beginPath(); ctx.moveTo(shX, shY); ctx.lineTo(elX, elY); ctx.lineTo(handX, handY); ctx.stroke();
    ctx.strokeStyle = colors[0]; ctx.lineWidth = 5.0;
    ctx.beginPath(); ctx.moveTo(shX, shY); ctx.lineTo(elX, elY); ctx.stroke();
    ctx.strokeStyle = skinCol; ctx.lineWidth = 4.2;
    ctx.beginPath(); ctx.moveTo(elX, elY); ctx.lineTo(handX, handY); ctx.stroke();
    FX.disc(ctx, handX, handY, 3.5); FX.ink(ctx, skinCol, 1.3, INK);

    if (releaseFlash > 0 && !calm) {
      FX.glow(ctx, handX, handY, 20 * releaseFlash, "#fff9c4", 0.78 * releaseFlash);
    }

    // Glove arm + stitched leather pitcher's glove (with subtle set-stage glove tap!)
    const glX = FX.lerp(-13.8, -7.2, gloveTuck);
    const glY = FX.lerp(-13.5 + gloveTap, -10.5, gloveTuck);
    ctx.strokeStyle = INK; ctx.lineWidth = 7.2;
    ctx.beginPath(); ctx.moveTo(-9.5, -18.5); ctx.lineTo(glX, glY); ctx.stroke();
    ctx.strokeStyle = colors[0]; ctx.lineWidth = 4.6;
    ctx.beginPath(); ctx.moveTo(-9.5, -18.5); ctx.lineTo((glX - 9.5) * 0.5, (glY - 18.5) * 0.5); ctx.stroke();
    ctx.strokeStyle = skinCol; ctx.lineWidth = 4.0;
    ctx.beginPath(); ctx.moveTo((glX - 9.5) * 0.5, (glY - 18.5) * 0.5); ctx.lineTo(glX, glY); ctx.stroke();
    drawLeatherGlove(ctx, glX, glY, 6.6, true);

    // Visible human neck, individualized hair under cap, face & cel-shaded cap with specular sheen
    FX.box(ctx, -3.2, -28, 6.4, 5.2, 1.6); FX.ink(ctx, skinCol, 1.3, INK);
    if (appearance) drawHairUnderCap(ctx, 0, -32.2, 7.4, appearance, 0);
    FX.disc(ctx, 0, -32.2, 7.4); FX.ink(ctx, skinCol, 1.8, INK);
    if (appearance) drawFacialDetails(ctx, 0, -32.2, 7.4, appearance, 0);
    FX.disc(ctx, 0, -36.2, 8.2, 5.0); FX.ink(ctx, colors[2], 1.8, INK);
    FX.box(ctx, -5.5, -36.2, 13, 3.0, 1.4); FX.ink(ctx, colors[2], 1.3, INK);
    ctx.strokeStyle = "rgba(255,255,255,0.45)"; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(-2, -36.6, 4.6, -2.5, -1.0); ctx.stroke();
    ctx.restore();
    ctx.restore();
  }

  function drawBatter(ctx, x, y, opts) {
    const { colors, flip, swing, load, swingMode, batFlip, t, num, batStyle } = opts;
    const appearance = getAppearance(opts.appearance || opts.player || { id: 0 });
    const skinCol = appearance ? getSkinColor(appearance.skin) : "#e2b591";
    const stance = appearance ? appearance.stance : "balanced";
    const batColors = typeof batStyle === "object" && batStyle && batStyle.grad ? batStyle : getBatColors(null, null, batStyle);
    const calm = FX.view.calm;
    const settleFrac = opts.settleFrac !== undefined ? FX.clamp(opts.settleFrac, 0, 1) : 1;

    // Smooth box step-in & cleat dirt tap when entering the box (settleFrac 0 -> 1)
    const stepX = (1 - settleFrac) * -18;
    const stepBob = settleFrac < 1 && !calm ? Math.abs(Math.sin(settleFrac * Math.PI * 2.5)) * 4.0 : 0;
    const stepTap = settleFrac < 1 && !calm ? Math.max(0, Math.sin(settleFrac * Math.PI * 2)) * 5.2 * (1 - settleFrac) : 0;
    const pimpStep = (batFlip && !calm) ? (Math.sin(t * 2.4) * 2.5 + 6) : 0;

    // Nano Banana transparent human batter sprite (0=stance, 1=load coil, 2=forward mid-swing, 3=high follow-through)
    const side = isCpuTeam(colors, opts.side) ? "cpu" : "you";
    const isSwingingSp = swing >= 0;
    const swSp = isSwingingSp ? FX.clamp(swing, 0, 1) : 0;
    const loadFrac = FX.clamp(load || 0, 0, 1);
    let bFrame = 0;
    if (batFlip || (isSwingingSp && swSp >= 0.48)) bFrame = 3;
    else if (isSwingingSp && swSp < 0.48) bFrame = 2;
    else if (loadFrac > 0.35) bFrame = 1;
    const bSp = getSprite("batter_" + side + "_" + bFrame);
    if (bSp && !opts.useVector) {
      const baseH = opts.spriteH || (bFrame === 2 ? 134 : (bFrame === 1 || bFrame === 3 ? 132 : 129));
      const ax = bFrame === 2 ? 0.34 : (bFrame === 3 ? 0.57 : (bFrame === 1 ? 0.48 : 0.50));
      const breatheSp = calm ? 0 : Math.sin(t * 3.1) * 1.1;
      const microWaggle = (!isSwingingSp && bFrame === 0 && !calm) ? Math.sin(t * 4.4) * 0.024 : 0;
      const swingLungeX = bFrame === 2 ? (6.5 * Math.min(1, swSp / 0.28)) : 0;

      ctx.save();
      ctx.translate(x, y + 6);
      if (flip) ctx.scale(-1, 1);
      ctx.translate(stepX + pimpStep + swingLungeX, -stepBob * 0.35);

      // Crisp grounded 3D contact shadow ellipse under cleats
      drawPlayerShadow(ctx, bFrame === 2 ? 8 : 2, 1, bFrame === 2 ? 36 : 29, 7.6, 0.44);

      // Dynamic glowing gold/cyan comic bat-swing speed swoosh arc & barrel spark sweeping FORWARD across plate!
      if (bFrame === 2 && !calm) {
        const isPower = swingMode === "power";
        const swooshAlpha = Math.sin(FX.clamp(swSp / 0.48, 0, 1) * Math.PI);
        const arcOuter = isPower ? "rgba(249, 115, 22, 0.78)" : "rgba(0, 229, 255, 0.62)";
        const arcCore = isPower ? "rgba(254, 240, 138, 0.96)" : "rgba(224, 247, 250, 0.95)";
        ctx.save();
        ctx.globalCompositeOperation = "lighter";
        ctx.globalAlpha = 0.35 + 0.65 * swooshAlpha;
        ctx.translate(22, -74);
        ctx.strokeStyle = arcOuter;
        ctx.lineWidth = isPower ? 18 : 13;
        ctx.beginPath();
        ctx.arc(0, 0, 56, -0.58, 0.72);
        ctx.stroke();
        ctx.strokeStyle = arcCore;
        ctx.lineWidth = isPower ? 6.5 : 4.5;
        ctx.beginPath();
        ctx.arc(0, 0, 58, -0.44, 0.48);
        ctx.stroke();
        if (isPower && FX.lightningArc && swSp > 0.08 && swSp < 0.38) {
          FX.lightningArc(ctx, 42, -26, 58, 12, "#00e5ff", 2.0, 4);
        }
        if (FX.comicStar && swSp > 0.08 && swSp < 0.40) {
          FX.comicStar(ctx, 64, 4, (isPower ? 13 : 9.5) * (0.65 + 0.35 * swooshAlpha), isPower ? "#fde047" : "#e0f7fa");
        }
        ctx.restore();
      }

      // Subtle breathing, bunt lean, or bat micro-waggle around cleats
      ctx.save();
      if (swingMode === "bunt" && bFrame <= 1) {
        ctx.rotate(0.09);
        ctx.scale(1.0, 0.94);
      } else if (bFrame === 0) {
        ctx.rotate(microWaggle);
        ctx.scale(1.0, 1 + breatheSp * 0.004);
      } else if (bFrame === 1) {
        ctx.rotate(-0.025 * loadFrac);
      } else if (bFrame === 3) {
        ctx.translate(0, -1.5);
      }
      drawSpriteAnchored(ctx, bSp, baseH, ax, 0.985);
      ctx.restore();
      ctx.restore();
      return;
    }

    // Stance modifiers (vector fallback)
    const crouchY = stance === "crouched" ? 6.5 : 0;
    const stanceLegSpread = stance === "crouched" ? 3.5 : (stance === "open" ? 2.5 : (stance === "closed" ? -2.5 : 0));
    const stanceTorsoRot = stance === "crouched" ? 0.11 : (stance === "open" ? -0.09 : (stance === "closed" ? 0.12 : 0));
    const stanceBatAngOff = stance === "open" ? -0.14 : (stance === "closed" ? 0.12 : (stance === "crouched" ? -0.06 : 0));
    const stanceHandOffY = stance === "crouched" ? 3.5 : (stance === "open" ? -2.5 : 0);

    ctx.save();
    ctx.translate(x, y);
    if (flip) ctx.scale(-1, 1);
    ctx.translate(stepX + pimpStep, -stepBob * 0.35);

    // Subtle athletic breathing & loose pre-pitch MLB bat waggle
    const breathe = calm ? 0 : Math.sin(t * 3.1) * 1.4;
    const waggleAmp = settleFrac < 1 ? 0.18 : 0.11;
    const waggleFreq = settleFrac < 1 ? 6.8 : 4.4;
    const waggle = calm ? 0 : Math.sin(t * waggleFreq) * waggleAmp;

    // 3D directional stadium-light shadow grounding the batter
    drawPlayerShadow(ctx, 0, 5 + stepBob * 0.35, 29 + Math.max(0, stanceLegSpread), 7.4, 0.40);

    // MLB The Show Kinematics: toe-tap / leg-kick load -> hip-first rotation -> explosive forward whip!
    const isSwinging = swing >= 0;
    const sw = isSwinging ? FX.clamp(swing, 0, 1) : 0;
    const whip = isSwinging ? (1 - Math.pow(1 - sw, 2.6)) : 0;
    // Hip fires ahead of upper torso for authentic MLB kinetic chain!
    const hipFire = isSwinging ? (1 - Math.pow(1 - Math.min(1, sw * 1.35), 2.2)) : 0;
    const hipTwist = isSwinging ? FX.lerp(-0.22, 0.34, hipFire) : (-0.18 * load);
    const strideX = isSwinging ? FX.lerp(5, 10, hipFire) : (load * 7.5);
    // Front-foot toe-tap / leg-kick load peaking smoothly before foot plant!
    const loadKick = (!isSwinging && load > 0.10) ? Math.sin(FX.clamp((load - 0.10) / 0.90, 0, 1) * Math.PI) * 9.5 : stepTap;
    const backPivot = isSwinging ? hipFire * 4.5 : 0;

    // Sculpted Athletic Legs: tapered baseball pants with knee crease cel shading, high team stirrups & cleats
    const legTop = -31.5 + crouchY + breathe * 0.4;
    const bLx = -10.5 - load * 2.2 - stanceLegSpread;
    const fLx = 7.5 + strideX * 0.58 + stanceLegSpread;
    const kneeY = -14 + crouchY * 0.4;

    // Back leg (firm planted pivot leg rotating onto rear toe during hip-first swing!)
    FX.poly(ctx, [bLx - 5.5, legTop, bLx + 5.5, legTop, bLx + 4.4 + backPivot * 0.4, kneeY, bLx - 5.0 + backPivot * 0.3, kneeY]);
    FX.ink(ctx, colors[1], 2, INK);
    ctx.fillStyle = "rgba(15,23,42,0.16)";
    ctx.fillRect(bLx + 0.5, legTop + 1, 3.8, kneeY - legTop - 2);
    // Pant knee crease cel line
    ctx.strokeStyle = "rgba(15,23,42,0.28)"; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(bLx - 3.2, kneeY - 3); ctx.lineTo(bLx + 3.0, kneeY - 1.5); ctx.stroke();
    // High team stirrup sock
    FX.poly(ctx, [bLx - 4.4 + backPivot * 0.3, kneeY, bLx + 4.0 + backPivot * 0.4, kneeY, bLx + 3.2, 1, bLx - 3.6, 1]);
    FX.ink(ctx, colors[0], 1.8, INK);
    ctx.fillStyle = colors[1]; ctx.fillRect(bLx - 3.2 + backPivot * 0.2, kneeY + 2, 6.2, 2.4);
    // Detailed 2-tone cleat with spikes
    FX.poly(ctx, [bLx - 6.5, 4, bLx - 5.0, -1, bLx + 5.5, -0.5, bLx + 9.0, 3.5, bLx + 7.5, 5.2, bLx - 6.0, 5.2]);
    FX.ink(ctx, "#111827", 1.8, INK);
    ctx.fillStyle = "#e2e8f0"; ctx.fillRect(bLx - 4.5, 2.8, 11, 1.5);

    // Front leg (athletic toe-tap / leg-kick during load, plants hard into front brace on swing!)
    const fTop = legTop - loadKick * 0.45;
    const fKnee = kneeY - loadKick * 0.85;
    const fFoot = 1 - loadKick;
    FX.poly(ctx, [fLx - 5.2, fTop, fLx + 5.4, fTop, fLx + 5.0, fKnee, fLx - 4.4, fKnee]);
    FX.ink(ctx, colors[1], 2, INK);
    ctx.fillStyle = "rgba(255,255,255,0.45)";
    ctx.fillRect(fLx - 4.2, fTop + 1, 3.0, fKnee - fTop - 2);
    ctx.strokeStyle = "rgba(15,23,42,0.24)"; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(fLx - 3.0, fKnee - 3); ctx.lineTo(fLx + 3.2, fKnee - 1.5); ctx.stroke();
    // High front stirrup sock
    FX.poly(ctx, [fLx - 4.0, fKnee, fLx + 4.4, fKnee, fLx + 3.6, fFoot, fLx - 3.2, fFoot]);
    FX.ink(ctx, colors[0], 1.8, INK);
    ctx.fillStyle = colors[1]; ctx.fillRect(fLx - 3.2, fKnee + 2, 6.6, 2.4);
    // Detailed front cleat
    FX.poly(ctx, [fLx - 5.5, fFoot + 3, fLx - 4.5, fFoot - 2, fLx + 6.0, fFoot - 1.5, fLx + 9.5, fFoot + 2.5, fLx + 8.0, fFoot + 4.2, fLx - 5.2, fFoot + 4.2]);
    FX.ink(ctx, "#111827", 1.8, INK);
    ctx.fillStyle = "#e2e8f0"; ctx.fillRect(fLx - 4.0, fFoot + 1.8, 11, 1.5);

    // Articulated Torso & Head
    ctx.save();
    ctx.translate(strideX * 0.22, -30.5 + crouchY + breathe);
    ctx.rotate(batFlip ? -0.14 : (hipTwist * 0.56 + (isSwinging ? stanceTorsoRot * (1 - whip) : stanceTorsoRot)));

    // Sculpted Athletic Human Torso (sloped shoulders narrowing to tapered belted waist) with pinstripes & 2-tone cel shading!
    FX.poly(ctx, [-15.5, -40.5, -6, -42.5, 6, -42.5, 15.5, -40.5, 17.5, -34, 13.0, 2, -13.0, 2, -17.5, -34]);
    FX.ink(ctx, colors[0], 2.2, INK);
    ctx.save();
    FX.poly(ctx, [-14.8, -39.6, -5.8, -41.5, 5.8, -41.5, 14.8, -39.6, 16.5, -33.5, 12.2, 1, -12.2, 1, -16.5, -33.5]);
    ctx.clip();
    // Retro-modern pinstripes matching Nano Banana portraits!
    ctx.strokeStyle = "rgba(255,255,255,0.16)";
    ctx.lineWidth = 1.0;
    for (let px = -12; px <= 12; px += 4.5) {
      ctx.beginPath(); ctx.moveTo(px, -42); ctx.lineTo(px * 0.78, 2); ctx.stroke();
    }
    // 2-tone comic cel lighting: sunlit upper-left rim + cool lower-right shadow
    ctx.fillStyle = "rgba(255,255,255,0.22)";
    FX.poly(ctx, [-18, -42, -3, -42, -6, 2, -15, 2]); ctx.fill();
    ctx.fillStyle = "rgba(9,16,31,0.28)";
    FX.poly(ctx, [5, -42, 18, -42, 15, 2, 2, 2]); ctx.fill();
    // Raglan sleeve contrast + gold cuff piping
    ctx.fillStyle = colors[2];
    FX.poly(ctx, [-18, -42, -7.5, -42, -13, -24, -18, -24]); ctx.fill();
    FX.poly(ctx, [7.5, -42, 18, -42, 18, -24, 13, -24]); ctx.fill();
    ctx.restore();
    // Classic metallic gold V-neck collar piping (b0.jpg & b2.jpg style!)
    ctx.strokeStyle = PAL.goldBright;
    ctx.lineWidth = 2.0;
    ctx.beginPath(); ctx.moveTo(-6.2, -41.2); ctx.lineTo(0.5, -33.5); ctx.lineTo(6.8, -41.2); ctx.stroke();
    // Belted waist with metallic buckle
    FX.box(ctx, -13.6, -2.5, 27.2, 4.6, 1.4);
    FX.ink(ctx, "#0f172a", 1.5, INK);
    FX.box(ctx, -3.5, -2.0, 7, 3.6, 1);
    ctx.fillStyle = "#e2e8f0"; ctx.fill();

    // Chunky Cuban-link / iced / rope chain draped across jersey collar!
    drawPlayerJewelry(ctx, 0.5, -40.5, 8.8, appearance, t, -6.5, -50.2);

    // Unflipped jersey number
    ctx.save();
    if (flip) ctx.scale(-1, 1);
    FX.text(ctx, String(num || "7"), flip ? 1 : -1, -17.5, { size: 16.5, weight: 900, font: FONT, color: "rgba(255,255,255,0.96)", line: INK, width: 2.5 });
    ctx.restore();

    // Visible athletic human neck + jawline head + hair peeking out under glossy helmet + eyewear/facial hair!
    FX.box(ctx, -3.8, -46.5, 8.0, 7.2, 2.2); FX.ink(ctx, skinCol, 1.6, INK);
    // Hairstyles (dreads, flow, braids, curls, spiky, fade) tucked naturally beneath helmet shell!
    drawHairUnderCap(ctx, 1, -52.5, 10.6, appearance, 1);

    // Proportional sculpted human head with subtle jawline
    ctx.beginPath();
    ctx.ellipse(1.2, -52.5, 10.2, 10.8, 0.04, 0, FX.TAU);
    FX.ink(ctx, skinCol, 2.0, INK);
    ctx.save();
    ctx.beginPath(); ctx.ellipse(1.2, -52.5, 9.4, 10.0, 0.04, 0, FX.TAU); ctx.clip();
    ctx.fillStyle = "rgba(15,23,42,0.14)";
    ctx.fillRect(-10, -47, 22, 8);
    ctx.restore();
    if (appearance) {
      drawFacialDetails(ctx, 1.2, -52.5, 10.4, appearance, 1);
    }

    // Glossy comic-inked batting helmet shell with earflap & vent slots (matching b0.jpg & b2.jpg!)
    FX.disc(ctx, 0.2, -56.8, 12.2, 9.5); FX.ink(ctx, colors[2], 2.0, INK);
    FX.box(ctx, -9.5, -56.8, 6.8, 9.6, 2.8); FX.ink(ctx, colors[2], 1.6, INK);
    FX.box(ctx, 1.8, -58.6, 15.6, 4.4, 2); FX.ink(ctx, colors[2], 1.6, INK);
    // Crisp helmet specular gloss crescent
    ctx.strokeStyle = "rgba(255,255,255,0.72)"; ctx.lineWidth = 2.4;
    ctx.beginPath(); ctx.arc(-2, -57.8, 7.2, -2.55, -1.05); ctx.stroke();

    if (batFlip) {
      // Confident MLB walk-and-watch HR bat-flip pimp stare (hands relaxed / pointing skyward watching the moonshot!)
      ctx.strokeStyle = INK; ctx.lineWidth = 9.4;
      ctx.beginPath();
      ctx.moveTo(-12.5, -33); ctx.lineTo(-17, -14);
      ctx.moveTo(12.5, -33); ctx.lineTo(19, -18);
      ctx.stroke();
      ctx.strokeStyle = colors[0]; ctx.lineWidth = 6.2;
      ctx.beginPath();
      ctx.moveTo(-12.5, -33); ctx.lineTo(-15, -23);
      ctx.moveTo(12.5, -33); ctx.lineTo(16, -25);
      ctx.stroke();
      ctx.strokeStyle = skinCol; ctx.lineWidth = 5.4;
      ctx.beginPath();
      ctx.moveTo(-15, -23); ctx.lineTo(-17, -14);
      ctx.moveTo(16, -25); ctx.lineTo(19, -18);
      ctx.stroke();
      FX.disc(ctx, -17, -13, 4.3); FX.ink(ctx, "#f8fafc", 1.4, INK);
      FX.disc(ctx, 19, -17, 4.3); FX.ink(ctx, "#f8fafc", 1.4, INK);
    } else if (swingMode === "bunt") {
      // Bunting Stance: squared around facing the pitcher, bat held horizontally across strike zone!
      const push = isSwinging ? Math.sin(whip * Math.PI) * 11 : 0;
      const tilt = isSwinging ? -0.14 * whip : -0.05;
      const bHandX = 8 + push * 0.45;
      const bHandY = -27 + breathe * 0.3;
      const tHandX = 28 + push * 0.8;
      const tHandY = -28 + breathe * 0.3 + tilt * 20;

      ctx.strokeStyle = INK; ctx.lineWidth = 8.8;
      ctx.beginPath();
      ctx.moveTo(-10, -32); ctx.lineTo(bHandX, bHandY);
      ctx.moveTo(11, -32); ctx.lineTo(tHandX, tHandY);
      ctx.stroke();
      ctx.strokeStyle = colors[0]; ctx.lineWidth = 5.6;
      ctx.beginPath();
      ctx.moveTo(-10, -32); ctx.lineTo((bHandX - 10) * 0.5, (bHandY - 32) * 0.5);
      ctx.moveTo(11, -32); ctx.lineTo((tHandX + 11) * 0.5, (tHandY - 32) * 0.5);
      ctx.stroke();
      ctx.strokeStyle = skinCol; ctx.lineWidth = 5.0;
      ctx.beginPath();
      ctx.moveTo((bHandX - 10) * 0.5, (bHandY - 32) * 0.5); ctx.lineTo(bHandX, bHandY);
      ctx.moveTo((tHandX + 11) * 0.5, (tHandY - 32) * 0.5); ctx.lineTo(tHandX, tHandY);
      ctx.stroke();

      ctx.save();
      ctx.translate(bHandX - 4, bHandY);
      ctx.rotate(tilt);
      if (isSwinging && sw > 0.1 && sw < 0.8 && !calm) {
        FX.glow(ctx, 32, 0, 22, "#69f0ae", 0.42);
      }
      drawCustomBat(ctx, batColors, t);
      FX.disc(ctx, 4, 0, 4.6); FX.ink(ctx, "#f8fafc", 1.4, INK);
      FX.disc(ctx, 24, 0, 4.6); FX.ink(ctx, "#f8fafc", 1.4, INK);
      ctx.restore();
    } else {
      // FIXED FORWARD SWING KINEMATICS (counter-clockwise UPWARD / FORWARD into incoming pitch!):
      // Ready/Load: bat stays high over rear shoulder (-2.22 -> -2.50 rad), never dropping behind back.
      // Swing: whips counter-clockwise strictly across the FRONT/PLATE side UPWARD into the incoming pitch:
      // +1.05 rad -> 0.00 rad (level across plate) -> -0.84 rad -> -2.10 rad (crisp 1-hand high follow-through!)
      const readyAng = -2.22 + stanceBatAngOff + waggle;
      const loadAng = readyAng - FX.clamp(load || 0, 0, 1) * 0.28;
      const startAng = 1.05 + stanceBatAngOff * 0.25;
      const endAng = -2.10;
      const batAng = isSwinging ? FX.lerp(startAng, endAng, whip) : loadAng;

      const handX = isSwinging
        ? FX.lerp(2, 18, Math.sin(whip * Math.PI))
        : (-2 - load * 5.2 + (stance === "closed" ? -3 : 0));
      const handY = isSwinging
        ? (FX.lerp(-29 + stanceHandOffY, -36, whip) + Math.sin(whip * Math.PI) * 4.5)
        : (-32 + stanceHandOffY - load * 2.4);

      // 1-hand high follow-through release on late power finish (sw > 0.78)
      const oneHandFinish = isSwinging && swingMode === "power" && sw > 0.78;
      const topHandX = oneHandFinish ? FX.lerp(handX + 2, 19, (sw - 0.78) / 0.22) : (handX + 2);
      const topHandY = oneHandFinish ? FX.lerp(handY + 2, -20, (sw - 0.78) / 0.22) : (handY + 2);

      // Retro-modern comic swing swoosh trailing BEHIND the upward-sweeping barrel on the plate side!
      if (isSwinging && sw > 0.06 && sw < 0.88 && !calm) {
        const isPower = swingMode === "power";
        const arcOuter = isPower ? "rgba(249, 115, 22, 0.74)" : "rgba(0, 229, 255, 0.60)";
        const arcCore = isPower ? "rgba(254, 240, 138, 0.96)" : "rgba(224, 247, 250, 0.94)";
        const arcEnd = Math.min(startAng, batAng + 1.25);
        const coreEnd = Math.min(startAng, batAng + 0.78);
        ctx.save();
        ctx.globalCompositeOperation = "lighter";
        ctx.translate(handX, handY);
        ctx.strokeStyle = arcOuter;
        ctx.lineWidth = isPower ? 17 : 12;
        ctx.beginPath(); ctx.arc(0, 0, 46, batAng, arcEnd); ctx.stroke();
        ctx.strokeStyle = arcCore;
        ctx.lineWidth = isPower ? 6.5 : 4.5;
        ctx.beginPath(); ctx.arc(0, 0, 49, batAng, coreEnd); ctx.stroke();
        if (isPower && FX.lightningArc && sw > 0.18 && sw < 0.65) {
          const midA = (batAng + coreEnd) * 0.5;
          FX.lightningArc(ctx, Math.cos(coreEnd) * 44, Math.sin(coreEnd) * 44, Math.cos(midA) * 50, Math.sin(midA) * 50, "#38bdf8", 2.0, 4);
        }
        ctx.restore();
      }

      // Cel-outlined athletic jersey sleeves + forearms connecting shoulders to hands
      const bMidX = (-12 + (handX - 2)) * 0.5, bMidY = (-32 + handY) * 0.5;
      const fMidX = (12 + topHandX) * 0.5, fMidY = (-32 + topHandY) * 0.5;
      ctx.strokeStyle = INK; ctx.lineWidth = 9.2;
      ctx.beginPath();
      ctx.moveTo(-12, -32); ctx.lineTo(handX - 2, handY);
      ctx.moveTo(12, -32); ctx.lineTo(topHandX, topHandY);
      ctx.stroke();
      ctx.strokeStyle = colors[0]; ctx.lineWidth = 6.0;
      ctx.beginPath();
      ctx.moveTo(-12, -32); ctx.lineTo(bMidX, bMidY);
      ctx.moveTo(12, -32); ctx.lineTo(fMidX, fMidY);
      ctx.stroke();
      ctx.strokeStyle = skinCol; ctx.lineWidth = 5.2;
      ctx.beginPath();
      ctx.moveTo(bMidX, bMidY); ctx.lineTo(handX - 2, handY);
      ctx.moveTo(fMidX, fMidY); ctx.lineTo(topHandX, topHandY);
      ctx.stroke();

      // Custom Bat & cel-shaded batting gloves
      ctx.save();
      ctx.translate(handX, handY);
      ctx.rotate(batAng);
      drawCustomBat(ctx, batColors, t);
      FX.disc(ctx, 2, 0, 4.9); FX.ink(ctx, "#f8fafc", 1.5, INK);
      if (!oneHandFinish) {
        FX.disc(ctx, 8, 0, 4.6); FX.ink(ctx, "#f8fafc", 1.5, INK);
      }
      ctx.restore();
      if (oneHandFinish) {
        FX.disc(ctx, topHandX, topHandY, 4.6); FX.ink(ctx, "#f8fafc", 1.5, INK);
      }
    }

    ctx.restore();
    ctx.restore();
  }

  function drawCatcherAndUmpire(ctx, s, targetScreenX, targetScreenY, hasPitch, batterOnRight) {
    const isStrikeout = s.msgT > 0 && /STRIKEOUT|STRIKE THREE/i.test(s.msg || "");
    const umpSp = getSprite("umpire");
    const catSp = getSprite("catcher");

    if (umpSp || catSp) {
      // Center direct-rear catcher squarely at PLATE.x (shifting ±16px to frame incoming pitches!)
      const desiredCx = PLATE.x + (hasPitch ? FX.clamp((targetScreenX - PLATE.x) * 0.22, -16, 16) : 0);
      const desiredCyOff = hasPitch ? FX.clamp((targetScreenY - SZ.cy) * 0.06, -4, 4) : 0;
      const k = FX.ease(14);
      look.catcherGx = FX.lerp(look.catcherGx, desiredCx, k);
      look.catcherGy = FX.lerp(look.catcherGy, desiredCyOff, k);

      const catchPop = (!FX.view.calm && s.phase === "result" && (s.msgT || 0) > 0.75)
        ? Math.sin(FX.clamp((1.2 - (s.msgT || 0)) / 0.45, 0, 1) * Math.PI) * -4.0
        : 0;

      // 1. Direct-rear Catcher low behind home plate (translucent during pitch so Strike Zone is 100% unobstructed!)
      if (catSp) {
        const cx = look.catcherGx;
        const cy = PLATE.y + 80 + look.catcherGy + catchPop;
        ctx.save();
        ctx.globalAlpha = hasPitch ? 0.45 : 0.85;
        drawPlayerShadow(ctx, cx, PLATE.y + 82, 28, 7.0, 0.34);
        ctx.translate(cx, cy);
        drawSpriteAnchored(ctx, catSp, 92, 0.5, 0.985);
        ctx.restore();
      }

      // 2. Direct-rear Umpire in authentic MLB inside slot behind catcher (pops on Strikeout call!)
      if (umpSp) {
        const ux = PLATE.x + (batterOnRight ? -20 : 20);
        const uy = PLATE.y + 102;
        ctx.save();
        ctx.globalAlpha = isStrikeout ? 0.94 : (hasPitch ? 0.36 : 0.86);
        drawPlayerShadow(ctx, ux, uy + 2, 24, 6.0, 0.26);
        ctx.translate(ux, uy + (isStrikeout && !FX.view.calm ? -4 : 0));
        if (isStrikeout && !FX.view.calm) {
          ctx.rotate(batterOnRight ? -0.06 : 0.06);
          FX.glow(ctx, batterOnRight ? -16 : 16, -68, 24, "#ff5252", 0.38);
        }
        drawSpriteAnchored(ctx, umpSp, 98, 0.5, 0.985);
        ctx.restore();
      }
      return;
    }

    const cx = PLATE.x + 4, cy = PLATE.y + 62;
    const shX = cx + 14, shY = cy - 10;

    // Smoothly track incoming pitch target within a natural human reach radius around catcher's chest (vector fallback)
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

    // Masked Umpire behind catcher (comic cel-shaded dark navy uniform + directional shadow)
    ctx.save();
    const ux = PLATE.x + 36, uy = PLATE.y + 42;
    drawPlayerShadow(ctx, ux, uy + 8, 17, 5, 0.28);
    ctx.globalAlpha = 0.84;
    FX.poly(ctx, [ux - 14, uy - 30, ux + 14, uy - 30, ux + 11, uy + 6, ux - 11, uy + 6]);
    FX.ink(ctx, "#1e293b", 2, INK);
    ctx.fillStyle = "rgba(255,255,255,0.14)";
    ctx.fillRect(ux - 12, uy - 28, 7, 32);
    FX.box(ctx, ux - 3.2, uy - 33, 6.4, 4.5, 1.4); FX.ink(ctx, "#e2b895", 1.2, INK);
    FX.disc(ctx, ux, uy - 39.5, 9.5); FX.ink(ctx, "#e2b895", 1.8, INK);
    ctx.strokeStyle = INK; ctx.lineWidth = 1.8;
    FX.disc(ctx, ux, uy - 39.5, 9); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(ux - 7, uy - 41.5); ctx.lineTo(ux + 7, uy - 41.5); ctx.moveTo(ux - 7, uy - 37.5); ctx.lineTo(ux + 7, uy - 37.5); ctx.stroke();
    if (isStrikeout) {
      // Dramatic MLB umpire strike-three punch-out call!
      ctx.strokeStyle = INK; ctx.lineWidth = 9.2;
      ctx.beginPath(); ctx.moveTo(ux + 10, uy - 24); ctx.lineTo(ux + 34, uy - 46); ctx.stroke();
      ctx.strokeStyle = "#1e293b"; ctx.lineWidth = 6.2;
      ctx.beginPath(); ctx.moveTo(ux + 10, uy - 24); ctx.lineTo(ux + 34, uy - 46); ctx.stroke();
      FX.disc(ctx, ux + 35, uy - 47, 5.2); FX.ink(ctx, "#e2b895", 1.5, INK);
    }
    ctx.restore();

    // Articulated Cel-Shaded Catcher crouched behind home plate
    ctx.save();
    drawPlayerShadow(ctx, cx, cy + 8, 31, 8.2, 0.40);
    // Articulated shin guards with sculpted knee savers
    FX.box(ctx, cx - 24, cy - 8, 12, 20, 4); FX.ink(ctx, "#334155", 1.8, INK);
    FX.box(ctx, cx + 12, cy - 8, 12, 20, 4); FX.ink(ctx, "#334155", 1.8, INK);
    FX.disc(ctx, cx - 18, cy - 6, 5.2, 4.2); FX.ink(ctx, "#475569", 1.4, INK);
    FX.disc(ctx, cx + 18, cy - 6, 5.2, 4.2); FX.ink(ctx, "#475569", 1.4, INK);
    // Ribbed chest protector torso with 2-tone cel lighting & subtle gold trim
    FX.disc(ctx, cx, cy - 4, 24, 18); FX.ink(ctx, "#1e293b", 2.0, INK);
    FX.box(ctx, cx - 14, cy - 16, 28, 20, 6); FX.ink(ctx, "#475569", 1.6, INK);
    ctx.fillStyle = "rgba(255,255,255,0.16)"; ctx.fillRect(cx - 12, cy - 15, 9, 18);
    ctx.strokeStyle = "#1e293b"; ctx.lineWidth = 1.4;
    for (let ry = cy - 11; ry <= cy - 1; ry += 5) {
      ctx.beginPath(); ctx.moveTo(cx - 11, ry); ctx.lineTo(cx + 11, ry); ctx.stroke();
    }
    // Glossy catcher's hockey-style helmet & face mask
    FX.disc(ctx, cx, cy - 26, 12.6); FX.ink(ctx, "#0f172a", 2.0, INK);
    ctx.strokeStyle = "rgba(255,255,255,0.52)"; ctx.lineWidth = 2.0;
    ctx.beginPath(); ctx.arc(cx - 3, cy - 28, 7.2, -2.5, -1.1); ctx.stroke();
    ctx.strokeStyle = "#94a3b8"; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(cx - 8, cy - 28); ctx.lineTo(cx + 8, cy - 28); ctx.moveTo(cx - 8, cy - 24); ctx.lineTo(cx + 8, cy - 24); ctx.stroke();
    // Arm reaching to tracking catcher's mitt
    ctx.strokeStyle = INK; ctx.lineWidth = 9.4;
    ctx.beginPath(); ctx.moveTo(shX, shY); ctx.lineTo(look.catcherGx, look.catcherGy); ctx.stroke();
    ctx.strokeStyle = "#334155"; ctx.lineWidth = 6.2;
    ctx.beginPath(); ctx.moveTo(shX, shY); ctx.lineTo(look.catcherGx, look.catcherGy); ctx.stroke();
    // Oversized stitched leather catcher's mitt
    drawLeatherGlove(ctx, look.catcherGx, look.catcherGy, 11.4, false);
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

  /** v0.8.0: World-space interactive fielding visuals — live moving 3D ball physics, airborne-only bullseye, base target rings & threat pips, floating throw-meter arc, and live throw flight! */
  function drawFieldPlayWorld(ctx, s, ui, t) {
    const fp = s.fieldPlay;
    if (!fp) return;
    const calm = FX.view.calm;
    const pulse = calm ? 1 : 0.72 + 0.28 * Math.sin(t * 9);

    const recBase = normalizeBaseIdx(fp.recommendedBase || fp.throwTargetBase || 1);
    const queuedBase = fp.queuedBase ? normalizeBaseIdx(fp.queuedBase) : (fp.throwTargetBase ? normalizeBaseIdx(fp.throwTargetBase) : 0);
    const threats = Array.isArray(fp.threatBases) ? fp.threatBases : [];
    const recTag = String(fp.recTag || (fp.doublePlayPossible ? "DP" : (fp.sacFlyPossible ? "TAG" : "OUT"))).toUpperCase();
    const bob = calm ? 0 : Math.sin(t * 7) * 2.8;

    // 1. World Base Target Rings on all 4 bags (1B/2B/3B/HOME) with gold recommended rim + micro-tag, cyan queued lock & amber threat pips!
    ctx.save();
    for (let b = 1; b <= 4; b++) {
      const bp = basePoint(b);
      const isRec = b === recBase;
      const isQueued = b === queuedBase;
      const isThreat = typeof threats[b - 1] === "boolean" ? Boolean(threats[b - 1]) : (threats.indexOf(b) >= 0);
      const bLbl = b === 4 ? "HOME" : (b + "B");

      if (!isRec && !isQueued && !isThreat) {
        // Subtle tappable ring indicator so player knows every bag is interactive
        ctx.strokeStyle = "rgba(148, 197, 255, 0.34)";
        ctx.lineWidth = 1.6;
        FX.poly(ctx, [bp[0], bp[1] - 11, bp[0] + 19, bp[1], bp[0], bp[1] + 11, bp[0] - 19, bp[1]]);
        ctx.stroke();
        continue;
      }

      if (isRec) {
        FX.glow(ctx, bp[0], bp[1], 36, "#fde047", 0.44 * pulse);
        ctx.strokeStyle = "#fde047";
        ctx.lineWidth = 2.8;
        FX.poly(ctx, [bp[0], bp[1] - 14, bp[0] + 24, bp[1], bp[0], bp[1] + 14, bp[0] - 24, bp[1]]);
        ctx.stroke();
      }
      if (isQueued) {
        FX.glow(ctx, bp[0], bp[1], 30, "#00e5ff", 0.46 * pulse);
        ctx.strokeStyle = "#00e5ff";
        ctx.lineWidth = 2.4;
        FX.poly(ctx, [bp[0], bp[1] - 11, bp[0] + 19, bp[1], bp[0], bp[1] + 11, bp[0] - 19, bp[1]]);
        ctx.stroke();
      } else if (isThreat && !isRec) {
        FX.glow(ctx, bp[0], bp[1], 24, "#fb923c", 0.34 * pulse);
        ctx.strokeStyle = "#fb923c";
        ctx.lineWidth = 2.2;
        FX.poly(ctx, [bp[0], bp[1] - 12, bp[0] + 20, bp[1], bp[0], bp[1] + 12, bp[0] - 20, bp[1]]);
        ctx.stroke();
      }

      // Amber threat pip on top-right of active threat bags
      if (isThreat) {
        FX.disc(ctx, bp[0] + 18, bp[1] - 10, 5.2);
        FX.ink(ctx, "#fb923c", 1.5, INK);
      }

      // Floating base + micro-tag badge (below bag for 2B to clear CF wall plaque, above for 1B/3B/HOME)
      if (isRec || isQueued) {
        const badgeY = (b === 2 ? bp[1] + 16 : bp[1] - 42) + bob;
        const tagStr = isRec && recTag ? `${bLbl} · ${recTag}` : (isQueued ? `LOCK ${bLbl}` : bLbl);
        const bw = Math.max(52, tagStr.length * 6.8 + 14);
        const borderCol = isQueued ? "#00e5ff" : "#fde047";
        FX.box(ctx, bp[0] - bw * 0.5, badgeY, bw, 18, 9);
        FX.ink(ctx, "rgba(8, 14, 30, 0.94)", 1.6, borderCol);
        FX.text(ctx, tagStr, bp[0], badgeY + 9.5, { size: 9.8, weight: 900, font: FONT, color: borderCol });
      }
    }
    ctx.restore();

    // 2. Live 3D Moving Baseball + Ground Shadow + Airborne-Only Landing Bullseye ("chase" stage)
    if (fp.stage === "chase") {
      const lx = fp.landX !== undefined ? fp.landX : 480;
      const ly = fp.landY !== undefined ? fp.landY : 280;
      const bx = fp.ballX !== undefined ? fp.ballX : (fp.bx !== undefined ? fp.bx : lx);
      const by = fp.ballY !== undefined ? fp.ballY : (fp.by !== undefined ? fp.by : ly);
      const bz = Math.max(0, fp.ballZ !== undefined ? fp.ballZ : (fp.bz || 0));
      const peakZ = Math.max(12, fp.peakZ || 120);
      const hFrac = FX.clamp(bz / peakZ, 0, 1.25);
      const nearImpact = hFrac < 0.24;

      const pt = String(fp.playType || "").toLowerCase();
      const isGrounderType = pt === "infield_grounder" || pt === "outfield_grounder" || fp.contactKind === "grounder" || fp.isGrounder;
      const showAirBullseye = !fp.hasBounced && !isGrounderType && (pt === "flyball" || pt === "linedrive" || peakZ > 36) && bz > 1;

      if (showAirBullseye) {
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
      } else if (isGrounderType && !calm) {
        // Crisp dirt/grass skip shadow & velocity indicator on live hopping/rolling grounders!
        FX.shadow(ctx, bx, by + 1, 7.5, 3.0, 0.34);
      }

      // Normalize fp.trail (supports both [x, y] and {x, y, z} entries)
      let trail = null;
      if (Array.isArray(fp.trail) && fp.trail.length >= 2) {
        trail = fp.trail.map(ptItem => Array.isArray(ptItem)
          ? ptItem
          : [ptItem.x, (ptItem.y || 0) - (ptItem.z || 0)]);
      } else {
        const vx = fp.ballVx !== undefined ? fp.ballVx : (fp.vx || 0);
        const vy = fp.ballVy !== undefined ? fp.ballVy : (fp.vy || 0);
        trail = [[bx - vx * 0.045, by - bz - vy * 0.045], [bx, by - bz]];
      }

      // Live 3D Batted Baseball moving continuously across the ballpark with live ground shadow
      const ballR = FX.clamp(5.0 + hFrac * 3.8, 4.6, 10.2);
      drawBaseball(ctx, bx, by - bz, ballR, t * 24, trail, nearImpact ? "#ffd54f" : "#ffffff", by);
    }

    // 3. Sleek Floating Throw-Meter Arc right above the ball holder during "throw" stage!
    if (fp.stage === "throw") {
      const fx = fp.fx !== undefined ? fp.fx : 480;
      const fy = fp.fy !== undefined ? fp.fy : 320;
      const ch = FX.clamp(fp.throwCharge || 0, 0, 1);
      const ax = fx, ay = fy - 54, ar = 26;
      const aStart = Math.PI * 1.12;
      const aSweep = Math.PI * 0.76;

      ctx.save();
      // Dark ink backing arc
      ctx.strokeStyle = "rgba(8, 13, 26, 0.88)";
      ctx.lineWidth = 10;
      ctx.lineCap = "round";
      ctx.beginPath(); ctx.arc(ax, ay, ar, aStart, aStart + aSweep); ctx.stroke();

      // Track background
      ctx.strokeStyle = "rgba(255, 255, 255, 0.16)";
      ctx.lineWidth = 6.5;
      ctx.beginPath(); ctx.arc(ax, ay, ar, aStart, aStart + aSweep); ctx.stroke();

      // Gold LASER sweet zone (0.60..0.86)
      ctx.strokeStyle = "rgba(253, 224, 71, 0.90)";
      ctx.lineWidth = 7.5;
      ctx.beginPath(); ctx.arc(ax, ay, ar, aStart + aSweep * 0.60, aStart + aSweep * 0.86); ctx.stroke();

      // Red ERRANT tip (>0.95)
      ctx.strokeStyle = "rgba(255, 82, 82, 0.92)";
      ctx.lineWidth = 7.5;
      ctx.beginPath(); ctx.arc(ax, ay, ar, aStart + aSweep * 0.94, aStart + aSweep); ctx.stroke();

      // Live charge sweep + glowing marker pip
      if (ch > 0.005) {
        const fCol = ch > 0.96 ? "#ff5252" : (ch >= 0.60 && ch <= 0.86 ? "#fde047" : "#00e5ff");
        ctx.strokeStyle = fCol;
        ctx.lineWidth = 6;
        ctx.beginPath(); ctx.arc(ax, ay, ar, aStart, aStart + aSweep * ch); ctx.stroke();
        const ma = aStart + aSweep * ch;
        FX.disc(ctx, ax + Math.cos(ma) * ar, ay + Math.sin(ma) * ar, 4.8);
        FX.ink(ctx, "#ffffff", 1.6, INK);
      }
      ctx.restore();
    }

    // 4. Live Laser / Good / Errant Throw Flight ("throwFlight" stage)
    if (fp.stage === "throwFlight") {
      const tb = normalizeBaseIdx(fp.throwTargetBase || queuedBase || recBase || 1);
      const tbPos = basePoint(tb);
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
    if (s.defPlay && s.defPlay.kind !== "hr_watch" && s.defPlay.t >= s.defPlay.catchT) return;
    const hb = s.hitBall;
    if (hb) {
      const cur = evalHitBall3D(hb);
      if (!cur) return;
      const q = cur.u;
      const calm = FX.view.calm;

      const trail = [];
      const trailSteps = hb.barreled ? 11 : 7;
      for (let i = trailSteps; i >= 0; i--) {
        const p = evalHitBall3D(hb, Math.max(0, q - i * (hb.barreled ? 0.026 : 0.032)));
        trail.push([p.x, p.y]);
      }

      const r = FX.clamp(9.6 - q * 5.0 + (cur.z / 240) * 2.0, 3.0, 11.2);
      const tCol = hb.barreled ? "#00e5ff" : (hb.isHR ? "#ffd54f" : "rgba(255,255,255,0.6)");

      // Crisp 3D ground shadow visibly separating beneath the soaring ball (scales down & softens with altitude!)
      if (cur.z > 2) {
        const altScale = FX.clamp(1 - cur.z / 340, 0.36, 1.0);
        const shadAlpha = FX.clamp(0.42 - cur.z / 480, 0.14, 0.42);
        FX.shadow(ctx, cur.gx, cur.gy, Math.max(3.2, r * 1.35 * altScale), Math.max(1.4, r * 0.48 * altScale), shadAlpha);
      }

      // Dramatic Comet-Flame + Electric-Cyan Lightning Ribbon Trail on BARRELED! hits!
      if (hb.barreled && !calm) {
        ctx.save();
        ctx.globalCompositeOperation = "lighter";
        // Outer blazing orange-gold comet flame ribbon
        for (let i = 1; i < trail.length; i++) {
          const f = i / (trail.length - 1);
          ctx.strokeStyle = f > 0.65 ? "#fde047" : "#f97316";
          ctx.globalAlpha = f * 0.62;
          ctx.lineWidth = Math.max(1.5, r * 2.4 * f);
          ctx.beginPath();
          ctx.moveTo(trail[i - 1][0], trail[i - 1][1]);
          ctx.lineTo(trail[i][0], trail[i][1]);
          ctx.stroke();
        }
        // Inner electric-cyan plasma ribbon
        for (let i = 2; i < trail.length; i++) {
          const f = i / (trail.length - 1);
          ctx.strokeStyle = "#00e5ff";
          ctx.globalAlpha = f * 0.78;
          ctx.lineWidth = Math.max(1.0, r * 1.15 * f);
          ctx.beginPath();
          ctx.moveTo(trail[i - 1][0], trail[i - 1][1]);
          ctx.lineTo(trail[i][0], trail[i][1]);
          ctx.stroke();
        }
        // Crackling comic lightning bolts arcing along the barreled trajectory!
        if (FX.lightningArc && trail.length >= 6 && q > 0.04 && q < 0.94) {
          const pA = trail[Math.max(0, trail.length - 6)];
          const pB = trail[trail.length - 1];
          FX.lightningArc(ctx, pA[0], pA[1], pB[0], pB[1], "#00e5ff", 2.2, 5);
        }
        ctx.restore();

        FX.glow(ctx, cur.x, cur.y, r * 4.4, "#f97316", 0.50);
        FX.glow(ctx, cur.x, cur.y, r * 3.0, "#fde047", 0.58);
        FX.glow(ctx, cur.x, cur.y, r * 2.2, "#00e5ff", 0.62);

        look.trailEmitT -= FX.view.dt;
        if (look.trailEmitT <= 0 && q < 0.95) {
          look.trailEmitT = 0.020;
          FX.emit({
            x: cur.x + (Math.random() - 0.5) * 5,
            y: cur.y + (Math.random() - 0.5) * 5,
            vx: (Math.random() - 0.5) * 36,
            vy: (Math.random() - 0.5) * 36,
            size: 3.0, life: 0.30, color: Math.random() > 0.45 ? "#fde047" : (Math.random() > 0.4 ? "#00e5ff" : "#f97316"), kind: "spark"
          });
        }
      }

      // Draw spinning baseball (pass null for drawShadowAtY since we drew the altitude-scaled 3D ground shadow above)
      drawBaseball(ctx, cur.x, cur.y, r, t * 24, trail, tCol, cur.z > 2 ? null : cur.gy);

      // Beat 1 Immediate Contact Comic Stamp ("BARRELED!") + fiery halftone blast right at home plate!
      if (hb.barreled && q < 0.24 && !hb.landed) {
        const bf = 1 - (q / 0.24);
        const pop = q < 0.06 ? FX.lerp(0.55, 1.18, q / 0.06) : FX.lerp(1.18, 0.96, (q - 0.06) / 0.18);
        ctx.save();
        ctx.translate(PLATE.x, PLATE.y - 68);
        ctx.scale(calm ? 1 : pop, calm ? 1 : pop);
        ctx.globalAlpha = FX.clamp(bf * 2.2, 0, 1);
        if (FX.halftone) FX.halftone(ctx, 0, 0, 62, "#f97316", 0.36, 7);
        FX.glow(ctx, 0, 0, 68, "#00e5ff", 0.40);
        // Jagged retro-modern comic badge behind BARRELED! stamp
        FX.poly(ctx, [-86, -16, -66, -24, -44, -18, 0, -26, 44, -18, 66, -24, 86, -16, 74, 0, 86, 16, 60, 22, 0, 26, -60, 22, -86, 16, -74, 0]);
        FX.ink(ctx, FX.fade(ctx, -84, -22, 84, 22, ["#00e5ff", "#fde047", "#f97316"]), 2.6, INK);
        FX.text(ctx, "⚡ BARRELED! ⚡", 0, 1.5, {
          size: 20, weight: 900, font: FONT, color: "#080d1a", line: "#fffbeb", width: 2.2
        });
        ctx.restore();
      }

      // Trigger stadium fireworks once as HR clears the outfield wall
      const fwKey = `hr_${s.inning}_${s.score ? s.score.join("-") : ""}_${Math.round(hb.dist || 0)}_${Math.round((s.time || 0) / 3)}`;
      if ((hb.isHR || cur.traj === "moonshot") && q > 0.48 && look.fireworksKey !== fwKey) {
        look.fireworksKey = fwKey;
        FX.fireworks(FX.clamp(cur.tx, 210, 750), 76);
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

  /** Sleek MLB The Show-style Broadcast At-Bat Batter / Pitcher Card with Nano Banana Portrait + Active Dugout Buff Pill. */
  function drawPlayerInfoAndBuff(ctx, s, ui, x, startY, youColors) {
    const isBP = s.mode === "bp";
    const isDerby = s.mode === "derby";
    const isPitchingPhase = s.phase === "pitchSelect" || s.phase === "pitchFight" || s.phase === "pitchFlightCpu" || s.phase === "fieldPlay" || s.phase === "fieldWait" || s.phase === "fieldSwing";
    const batting = isBP || isDerby || (s.isMultiplayer ? !isPitchingPhase : s.half === "top");
    const roster = getRoster(s, ui);
    const activeColors = (s.isMultiplayer && s.half === "bottom") ? getOpponentColors(s, ui) : youColors;
    let cy = startY;
    const cardW = 264;
    const cardH = 48;

    if (batting) {
      const lineup = roster && Array.isArray(roster.lineup) ? roster.lineup : null;
      const batter = s.currentBatter || (lineup && lineup[(s.lineupIdx || 0) % lineup.length]) || null;
      if (batter) {
        const bNum = batter.num !== undefined ? batter.num : 7;
        const bName = String(batter.name || "SLUGGER").toUpperCase();
        const bPos = String(batter.pos || "DH").toUpperCase();
        const bCon = Math.round(batter.contact || 78);
        const bPwr = Math.round(batter.power || 80);
        const bSpd = Math.round(batter.speed || 74);
        const pid = getPortraitId(batter, "b");

        chamferBox(ctx, x, cy, cardW, cardH, 7);
        FX.ink(ctx, "rgba(8, 14, 28, 0.92)", 1.5, activeColors[3] || PAL.cyanRim);
        // Team accent bar
        ctx.fillStyle = activeColors[0];
        ctx.fillRect(x + 2, cy + 7, 3.5, cardH - 14);
        // Nano Banana Portrait Tile on left (40x40)
        drawPlayerPortrait(ctx, pid, x + 28, cy + cardH * 0.5, 40, PAL.goldBright, batter, activeColors);
        // Batter Nameplate + Stat line
        FX.text(ctx, `#${bNum} ${bName} · ${bPos}`, x + 55, cy + 16, {
          size: 11.2, weight: 900, font: FONT, align: "left", color: "#ffffff", fit: cardW - 64
        });
        FX.text(ctx, `CON ${bCon}  ·  PWR ${bPwr}  ·  SPD ${bSpd}`, x + 55, cy + 34, {
          size: 9.4, weight: 800, font: FONT, align: "left", color: "#93c5fd", fit: cardW - 64
        });
        cy += cardH + 5;
      }
    } else {
      const pitcher = s.currentPitcher || (roster && Array.isArray(roster.pitchers) && roster.pitchers[s.pitcherIdx || 0]) || { id: 0, num: 34, name: "ACE MAVERICK", pos: "SP", velocity: 88, control: 84 };
      const pNum = pitcher.num !== undefined ? pitcher.num : 34;
      const pName = String(pitcher.name || "ACE MAVERICK").toUpperCase();
      const pPos = String(pitcher.pos || "SP").toUpperCase();
      const pVel = Math.round(pitcher.velocity || 88);
      const pCtl = Math.round(pitcher.control || 84);
      const pid = getPortraitId(pitcher, "p");
      const warned = Boolean(s.hbpWarned) && !s.isMultiplayer;
      const pulse = FX.view.calm ? 1 : (0.68 + 0.32 * Math.sin(FX.view.t * 10));

      chamferBox(ctx, x, cy, cardW, cardH, 7);
      FX.ink(ctx, "rgba(8, 14, 28, 0.92)", 1.5, warned ? `rgba(255, 82, 82, ${(0.55 + 0.45 * pulse).toFixed(2)})` : (youColors[3] || PAL.cyanRim));
      ctx.fillStyle = youColors[0];
      ctx.fillRect(x + 2, cy + 7, 3.5, cardH - 14);
      // Nano Banana Pitcher Portrait Tile on left (40x40)
      drawPlayerPortrait(ctx, pid, x + 28, cy + cardH * 0.5, 40, warned ? "#ff5252" : PAL.cyanNeon, pitcher, youColors);
      // Pitcher Nameplate + Stat line + cleanly spaced WARNED badge
      FX.text(ctx, `#${pNum} ${pName} · ${pPos}`, x + 55, cy + 16, {
        size: 11.2, weight: 900, font: FONT, align: "left", color: "#ffffff", fit: cardW - 64
      });
      FX.text(ctx, `VEL ${pVel}  ·  CTL ${pCtl}`, x + 55, cy + 34, {
        size: 9.4, weight: 800, font: FONT, align: "left", color: "#93c5fd", fit: warned ? 124 : (cardW - 64)
      });

      if (warned) {
        FX.glow(ctx, x + cardW - 38, cy + 34, 18, "#ff5252", 0.38 * pulse);
        FX.box(ctx, x + cardW - 72, cy + 25.5, 66, 17, 8.5);
        FX.ink(ctx, "rgba(213, 0, 0, 0.94)", 1.1, "#ff8a80");
        FX.text(ctx, "⚠ WARNED", x + cardW - 39, cy + 34.5, { size: 8.2, weight: 900, font: FONT, color: "#fff8e1" });
      }
      cy += cardH + 5;
    }

    if (s.activeBuff) {
      const b = s.activeBuff;
      const bText = b.label
        ? String(b.label)
        : (b.name ? String(b.name) : (b.desc ? String(b.desc) : "INNING BOOST"));
      const fullLbl = /^⚡|^🔥|^🎯|^⚾/.test(bText) ? bText.toUpperCase() : ("⚡ " + bText.toUpperCase());
      const pulse = FX.view.calm ? 1 : (0.72 + 0.28 * Math.sin(FX.view.t * 7.5));
      const bh = 22;
      FX.glow(ctx, x + cardW * 0.5, cy + bh * 0.5, cardW * 0.45, "#ffd54f", 0.24 * pulse);
      FX.box(ctx, x, cy, cardW, bh, 11);
      FX.ink(ctx, FX.fade(ctx, x, cy, x + cardW, cy, ["rgba(14, 42, 68, 0.94)", "rgba(56, 38, 8, 0.94)", "rgba(14, 42, 68, 0.94)"]), 1.5, "#ffd54f");
      FX.text(ctx, fullLbl, x + cardW * 0.5, cy + bh * 0.5 + 0.5, {
        size: 10, weight: 900, font: FONT, color: "#ffe082", line: INK, width: 2, fit: cardW - 18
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

  /** Decluttered live gameplay top-right HUD: ONE sleek Pause pill (plus tiny 🎮 dot when gamepad connected). */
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
    const touchOn = Boolean(ui.touchEnabled);

    // Single sleek top-right Pause Button ("open_pause") with crisp drawn ⏸ bars icon!
    const pW = 42, pH = 34;
    const pX = rightX - pW;
    buttons.push({ id: "open_pause", x: pX, y, w: pW, h: pH });
    const pHover = hover === "open_pause";
    ctx.save();
    if (pHover) FX.glow(ctx, pX + pW * 0.5, y + pH * 0.5, 28, "#38bdf8", 0.34);
    FX.box(ctx, pX, y + 2.5, pW, pH, 12);
    ctx.fillStyle = "rgba(0,0,0,0.44)"; ctx.fill();
    const lift = pHover ? -1 : 0;
    FX.box(ctx, pX, y + lift, pW, pH, 12);
    FX.ink(ctx, pHover ? "rgba(30, 48, 86, 0.96)" : "rgba(10, 18, 36, 0.90)", 2, pHover ? "#ffffff" : "rgba(148, 197, 255, 0.52)");
    // Crisp drawn pause bars (⏸) so icon renders identically on all Android/Desktop fonts
    ctx.fillStyle = "#f8fafc";
    FX.box(ctx, pX + 13, y + lift + 9, 5.2, 16, 2); ctx.fill();
    FX.box(ctx, pX + 23.8, y + lift + 9, 5.2, 16, 2); ctx.fill();
    ctx.restore();

    let cursorX = pX - 8;

    // Tiny 🎮 gamepad indicator dot beside Pause ONLY when padCount > 0
    if (ui.padCount > 0) {
      const gw = 34, gh = 26;
      const gx = cursorX - gw, gy = y + 4;
      ctx.save();
      FX.glow(ctx, gx + gw * 0.5, gy + gh * 0.5, 18, "#69f0ae", 0.28);
      FX.box(ctx, gx, gy, gw, gh, 13);
      FX.ink(ctx, "rgba(6, 46, 32, 0.90)", 1.4, "#69f0ae");
      FX.text(ctx, "🎮", gx + gw * 0.5, gy + gh * 0.5 + 1, { size: 13, weight: 900, font: FONT, color: "#b9f6ca" });
      ctx.restore();
      cursorX = gx - 8;
    }

    // Desktop-only compact CONTACT/POWER & BUNT chips when batting (NEVER shown on mobile touch HUD!)
    if (!touchOn && batting) {
      const swW = 86;
      cursorX -= swW;
      drawButton(ctx, {
        id: "swing_mode",
        x: cursorX, y: y + 3, w: swW, h: 28,
        label: isPower ? "POWER" : "CONTACT",
        style: isBunt ? "glass" : (isPower ? "power" : "secondary"),
        active: !isBunt,
        hover: hover === "swing_mode",
        radius: 14, fontSize: 10
      });
      if (!isDerby) {
        const buntW = 58;
        cursorX -= (6 + buntW);
        drawButton(ctx, {
          id: "bunt_mode",
          x: cursorX, y: y + 3, w: buntW, h: 28,
          label: "BUNT",
          style: isBunt ? "primary" : "glass",
          active: isBunt,
          hover: hover === "bunt_mode",
          radius: 14, fontSize: 10
        });
      }
    }

    // Batting Practice pitch filter strip cleanly tucked below Pause
    if (isBP) {
      const activeFilter = ui.bpPitchFilter || s.pitchFilter || s.bpFilter || "all";
      const chipW = 44, gap = 4;
      const totalW = BP_FILTERS.length * chipW + (BP_FILTERS.length - 1) * gap;
      let cx = rightX - totalW;
      const cy = y + 40;
      for (let i = 0; i < BP_FILTERS.length; i++) {
        const f = BP_FILTERS[i];
        const isOn = activeFilter === f.key;
        drawButton(ctx, {
          id: f.id,
          x: cx, y: cy, w: chipW, h: 22,
          label: f.label,
          style: isOn ? "chipOn" : "chipOff",
          active: isOn,
          hover: hover === f.id,
          radius: 7, fontSize: 9.2
        });
        cx += chipW + gap;
      }
    }
  }

  /** Bold, clean translucent PAUSED modal centered on screen with generous touch/click buttons. */
  function drawPauseOverlay(ctx, s, ui, t) {
    const v = FX.view;
    const hover = ui.hoverBtn || null;
    const muted = Boolean(ui.muted);
    const touchOn = Boolean(ui.touchEnabled);

    ctx.save();
    ctx.fillStyle = "rgba(5, 10, 24, 0.76)";
    ctx.fillRect(v.x, v.y, v.w, v.h);

    const mw = 368, mh = 368;
    const mx = 480 - mw * 0.5, my = 300 - mh * 0.5;
    FX.glow(ctx, 480, my + 48, 180, "#38bdf8", 0.22);
    FX.box(ctx, mx, my + 4, mw, mh, 22);
    ctx.fillStyle = "rgba(0,0,0,0.52)"; ctx.fill();
    FX.box(ctx, mx, my, mw, mh, 22);
    FX.ink(ctx, "rgba(10, 18, 38, 0.96)", 2.8, "#ffd54f");

    // Comic header band
    FX.box(ctx, mx + 8, my + 8, mw - 16, 48, 14);
    ctx.fillStyle = FX.fade(ctx, mx, my + 8, mx + mw, my + 8, ["#102448", "#1d4ed8", "#102448"]);
    ctx.fill();
    FX.text(ctx, "PAUSED", 480, my + 33, { size: 26, weight: 900, font: FONT, color: "#ffd54f", line: INK, width: 4.5 });

    const bx = mx + 26, bw = mw - 52, bh = 46, gap = 11;
    let by = my + 72;

    drawButton(ctx, {
      id: "pause_resume",
      x: bx, y: by, w: bw, h: bh,
      label: "RESUME",
      style: "primary",
      hover: hover === "pause_resume",
      radius: 13, fontSize: 16
    });
    by += bh + gap;

    drawButton(ctx, {
      id: "toggle_mute",
      x: bx, y: by, w: bw, h: bh,
      label: muted ? "SOUND: OFF" : "SOUND: ON",
      style: muted ? "chipOff" : "secondary",
      active: !muted,
      hover: hover === "toggle_mute",
      radius: 13, fontSize: 14.5
    });
    by += bh + gap;

    drawButton(ctx, {
      id: "toggle_touch",
      x: bx, y: by, w: bw, h: bh,
      label: touchOn ? "TOUCH CONTROLS: ON" : "TOUCH CONTROLS: OFF",
      style: touchOn ? "chipOn" : "glass",
      active: touchOn,
      hover: hover === "toggle_touch",
      radius: 13, fontSize: 14
    });
    by += bh + gap;

    drawButton(ctx, {
      id: "pause_restart",
      x: bx, y: by, w: bw, h: bh,
      label: "RESTART",
      style: "power",
      hover: hover === "pause_restart",
      radius: 13, fontSize: 15
    });
    by += bh + gap;

    drawButton(ctx, {
      id: "go_title",
      x: bx, y: by, w: bw, h: bh,
      label: "MAIN MENU",
      style: "danger",
      hover: hover === "go_title",
      radius: 13, fontSize: 15
    });
    ctx.restore();
  }

  /** Opening Broadcast Intro Matchup Card + Explosive Comic "PLAY BALL!" Stamp (`s.phase === "intro"`). */
  function drawIntroOverlay(ctx, s, ui, t) {
    const calm = FX.view.calm;
    const introDur = Math.max(0.2, s.introDur || 2.4);
    const introT = FX.clamp(s.introT || 0, 0, introDur);
    const frac = FX.clamp(introT / introDur, 0, 1);
    const rem = introDur - introT;
    const park = getBallpark(s, ui);
    const youColors = getTeamColors(s, ui);
    const oppColors = getOpponentColors(s, ui);

    let matchupTitle = "YOU  VS  CPU SLUGGERS";
    if (s.mode === "derby") {
      matchupTitle = "HOME RUN DERBY";
    } else if (s.mode === "bp") {
      matchupTitle = "BATTING PRACTICE";
    } else if (s.isMultiplayer) {
      matchupTitle = `${getTeamLabel(s, 0)}  VS  ${getTeamLabel(s, 1)}`;
    } else if (s.rivalTeam && s.rivalTeam.name) {
      matchupTitle = `YOU  VS  ${String(s.rivalTeam.name).toUpperCase()}`;
    }

    const parkLine = `@ ${String(park.name || "SLUG CITY PARK").toUpperCase()}  ·  ${String(park.windLabel || "CALM").toUpperCase()}`;

    // Smooth pop-in entrance
    const enter = calm ? 1 : FX.clamp(introT / 0.28, 0, 1);
    const scale = calm ? 1 : (0.86 + 0.14 * (1 - Math.pow(1 - enter, 3)));
    const showPlayBall = rem <= 0.55 || frac >= 0.77;

    ctx.save();
    // Subtle cinematic letterbox bars top & bottom
    ctx.fillStyle = "rgba(5, 10, 24, 0.45)";
    ctx.fillRect(FX.view.x, FX.view.y, FX.view.w, 26);
    ctx.fillRect(FX.view.x, FX.view.y + FX.view.h - 26, FX.view.w, 26);

    ctx.save();
    ctx.translate(480, 244);
    ctx.scale(scale, scale);

    // Retro-modern graphic-novel broadcast matchup plate
    const cw = 592, ch = 160;
    FX.glow(ctx, 0, 0, 220, park.accent || "#fde047", 0.24);
    drawRetroPanel(ctx, -cw * 0.5, -ch * 0.5, cw, ch, { cut: 16, accent: park.accent || "#fde047", subAccent: "#38bdf8" });

    // Team color diagonal corner accents inside card
    ctx.save();
    FX.box(ctx, -cw * 0.5 + 3, -ch * 0.5 + 3, cw - 6, ch - 6, 12);
    ctx.clip();
    ctx.fillStyle = youColors[0];
    FX.poly(ctx, [-cw * 0.5, -ch * 0.5, -cw * 0.5 + 44, -ch * 0.5, -cw * 0.5 + 14, ch * 0.5, -cw * 0.5, ch * 0.5]);
    ctx.fill();
    ctx.fillStyle = oppColors[0];
    FX.poly(ctx, [cw * 0.5 - 44, -ch * 0.5, cw * 0.5, -ch * 0.5, cw * 0.5, ch * 0.5, cw * 0.5 - 14, ch * 0.5]);
    ctx.fill();
    ctx.restore();

    // Official SC Hybrid Brand Crest on left + top "SLUG CITY LIVE" badge
    drawBrandCrest(ctx, -cw * 0.5 + 62, 0, 29, t);
    FX.box(ctx, -92, -ch * 0.5 - 14, 184, 26, 13);
    FX.ink(ctx, FX.fade(ctx, -92, -ch * 0.5, 92, -ch * 0.5, ["#0f1b38", "#1d4ed8", "#0f1b38"]), 2.0, "#38bdf8");
    FX.text(ctx, "SLUG CITY LIVE", 0, -ch * 0.5 - 0.5, { size: 12, weight: 900, font: FONT, color: "#fde047", line: INK, width: 2.2 });

    // Matchup headline (offset cleanly right of SC crest with generous margin)
    FX.text(ctx, matchupTitle, 38, -12, {
      size: 31, weight: 900, font: FONT, color: "#fffbeb", line: INK, width: 5.5, fit: cw - 184
    });

    // Park & Wind ribbon
    FX.box(ctx, -170, 24, 412, 26, 13);
    FX.ink(ctx, "rgba(255,255,255,0.08)", 1.3, "rgba(56,189,248,0.34)");
    FX.text(ctx, parkLine, 36, 37.5, { size: 12, weight: 900, font: FONT, color: park.accent || "#fde047", fit: 388 });

    // Explosive comic-book "PLAY BALL!" starburst stamp cleanly BELOW card (no overlap!)
    if (showPlayBall) {
      const pbFrac = FX.clamp((0.55 - Math.max(0, rem)) / 0.22, 0, 1);
      const pbScale = calm ? 1 : (1.38 - 0.38 * (1 - Math.pow(1 - pbFrac, 3)));
      ctx.save();
      ctx.translate(0, 114);
      ctx.rotate(-0.04);
      ctx.scale(pbScale, pbScale);
      const spikes = 14;
      ctx.beginPath();
      for (let i = 0; i < spikes * 2; i++) {
        const a = (i / (spikes * 2)) * FX.TAU;
        const rx = i % 2 === 0 ? 152 : 120;
        const ry = i % 2 === 0 ? 40 : 25;
        if (i === 0) ctx.moveTo(Math.cos(a) * rx, Math.sin(a) * ry);
        else ctx.lineTo(Math.cos(a) * rx, Math.sin(a) * ry);
      }
      ctx.closePath();
      FX.ink(ctx, FX.fade(ctx, 0, -36, 0, 36, ["#fffbeb", "#fde047", "#f97316"]), 3.0, INK);
      FX.text(ctx, "PLAY BALL!", 0, 2, { size: 30, weight: 900, font: FONT, color: "#080d1a", line: "#fffbeb", width: 4 });
      ctx.restore();
    }
    ctx.restore();

    // Subtle "TAP OR PRESS TO SKIP" pill cleanly positioned at y = 420 (above catcher/umpire!)
    if (introT >= 0.5 && !showPlayBall) {
      const skAlpha = calm ? 0.85 : (0.55 + 0.35 * Math.sin(t * 6));
      ctx.save();
      ctx.globalAlpha = skAlpha;
      FX.box(ctx, 480 - 102, 412, 204, 24, 12);
      FX.ink(ctx, "rgba(8, 15, 32, 0.88)", 1.3, "rgba(56,189,248,0.42)");
      FX.text(ctx, "TAP OR PRESS TO SKIP", 480, 424.5, { size: 10.5, weight: 900, font: FONT, color: "#e0f2fe" });
      ctx.restore();
    }
    ctx.restore();
  }

  /** Renders a sleek floating controller/input toast pill without covering scorebug or jumbotron. */
  function drawInputToast(ctx, s, ui) {
    if (!ui || !ui.inputToast) return;
    const msg = String(ui.inputToast).trim();
    if (!msg) return;
    const isMenu = Boolean(s._title || s._customizer || ui.screen === "setup" || ui.screen === "league" || ui.screen === "customizer" || s.status === "gameOver");
    const ty = isMenu ? 14 : 104;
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

  /** Desktop-only 5-Pitch Arsenal Selector Bar at bottom of screen during "pitchSelect" (hidden when touch HUD is active). */
  function drawPitchArsenalBar(ctx, s, ui) {
    if (ui && ui.touchEnabled) return;
    const hover = ui.hoverBtn || null;
    const selKey = getSelectedPitchKey(s);
    const cardW = 122, cardH = 44, gap = 8;
    const totalW = ARSENAL.length * cardW + (ARSENAL.length - 1) * gap;
    const startX = 480 - totalW * 0.5;
    const y = 542;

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

      FX.box(ctx, cx, y + 3, cardW, cardH, 11);
      ctx.fillStyle = "rgba(0,0,0,0.46)"; ctx.fill();

      FX.box(ctx, cx, y + lift, cardW, cardH, 11);
      ctx.fillStyle = isSel
        ? FX.fade(ctx, cx, y + lift, cx, y + lift + cardH, ["rgba(26, 40, 74, 0.96)", "rgba(10, 17, 36, 0.98)"])
        : "rgba(9, 15, 30, 0.88)";
      ctx.fill();

      ctx.save();
      FX.box(ctx, cx + 1.5, y + lift + 1.5, cardW - 3, 5, 3);
      ctx.fillStyle = p.color;
      ctx.globalAlpha = isSel ? 1 : 0.55;
      ctx.fill();
      ctx.restore();

      FX.box(ctx, cx, y + lift, cardW, cardH, 11);
      ctx.strokeStyle = isSel ? p.color : (isHov ? "#ffffff" : "rgba(255,255,255,0.22)");
      ctx.lineWidth = isSel ? 2.4 : 1.2;
      ctx.stroke();

      FX.text(ctx, `${p.num} · ${p.label}`, cx + cardW * 0.5, y + lift + 19, {
        size: 12.5, weight: 900, font: FONT, color: isSel ? "#ffffff" : "#cbd5e1", fit: cardW - 14
      });
      FX.text(ctx, p.sub, cx + cardW * 0.5, y + lift + 34, {
        size: 9.2, weight: 800, font: FONT, color: isSel ? p.color : "#94a3b8", fit: cardW - 14
      });
    }

    // Desktop-only BEAN [X] button (in 1P mode)
    if (!s.isMultiplayer) {
      const warned = Boolean(s.hbpWarned);
      const bw = warned ? 156 : 112;
      const bh = warned ? 32 : 26;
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
        sub: warned ? "⚠ NEXT = BRAWL!" : null,
        style: "danger",
        active: warned,
        hover: hover === "bean_pitch",
        radius: 12,
        fontSize: 11
      });
    }
    ctx.restore();
  }

  /** Clean minimal Cursor-Fight status badge ("pitchFight"). */
  function drawPitchFightHud(ctx, s, ui, t) {
    const pf = s.pitchFight || {};
    const err = Math.hypot((pf.ballX || 0) - (pf.targetX || 0), (pf.ballY || 0) - (pf.targetY || 0));
    const inDot = err <= 0.24;
    const inGood = err <= 0.52;
    const rimCol = inDot ? "#ffd54f" : (inGood ? "#00e5ff" : "#ff5252");
    const statusTag = inDot ? "🎯 DOT!" : (inGood ? "SOLID" : "WILD!");
    const touchOn = Boolean(ui && ui.touchEnabled);

    ctx.save();
    if (touchOn) {
      FX.box(ctx, 480 - 52, 554, 104, 28, 14);
      FX.ink(ctx, "rgba(8, 14, 28, 0.90)", 1.8, rimCol);
      FX.text(ctx, statusTag, 480, 568.5, { size: 12, weight: 900, font: FONT, color: rimCol });
    } else {
      FX.box(ctx, 326, 552, 308, 32, 16);
      FX.ink(ctx, "rgba(8, 14, 28, 0.90)", 1.8, rimCol);
      FX.text(ctx, "FIGHT THE DRIFT", 432, 568.5, { size: 12.5, weight: 900, font: FONT, color: "#f8fafc" });
      FX.box(ctx, 548, 557, 76, 22, 11);
      FX.ink(ctx, inDot ? "rgba(255, 193, 7, 0.28)" : (inGood ? "rgba(0, 229, 255, 0.22)" : "rgba(255, 82, 82, 0.28)"), 1.2, rimCol);
      FX.text(ctx, statusTag, 586, 568.5, { size: 10.5, weight: 900, font: FONT, color: rimCol });
    }
    ctx.restore();
  }

  /** v0.8.0 Interactive Fielding HUD — Desktop Bottom-Right Diamond Throw Widget across all stages, touch-clean pills, and Throw Meter! */
  function drawFieldPlayHud(ctx, s, ui, t) {
    const fp = s.fieldPlay;
    if (!fp) return;
    const hover = ui.hoverBtn || null;
    const calm = FX.view.calm;
    const pulse = calm ? 1 : (0.72 + 0.28 * Math.sin(t * 9));
    const touchOn = Boolean(ui && ui.touchEnabled);
    const hasPad = (ui && ui.padCount) > 0;
    const isAutoInfield = fp.controlMode === "auto_infield" || fp.playType === "infield_grounder";

    const recBase = normalizeBaseIdx(fp.recommendedBase || fp.throwTargetBase || 1);
    const queuedBase = fp.queuedBase ? normalizeBaseIdx(fp.queuedBase) : (fp.throwTargetBase ? normalizeBaseIdx(fp.throwTargetBase) : 0);
    const threats = Array.isArray(fp.threatBases) ? fp.threatBases : [];
    const recTag = String(fp.recTag || (fp.doublePlayPossible ? "DP" : (fp.sacFlyPossible ? "TAG" : "OUT"))).toUpperCase();
    const ch = FX.clamp(fp.throwCharge || 0, 0, 1);

    // 1. Desktop-only Bottom-Right Diamond Throw Widget (visible across ALL fieldPlay stages: chase, throw, throwFlight!)
    // Hidden on touch where the ergonomic 148x148px DOM right-thumb Diamond Pad owns base throws.
    if (!touchOn) {
      const v = FX.view;
      const cx = (v.w ? (v.x + v.w) : SW) - 96;
      const cy = 496;
      const off = 42;
      const nodes = [
        { b: 2, x: cx, y: cy - off, lbl: "2B", hint: hasPad ? "Y" : "2" },
        { b: 3, x: cx - off, y: cy, lbl: "3B", hint: hasPad ? "X" : "3" },
        { b: 1, x: cx + off, y: cy, lbl: "1B", hint: hasPad ? "B" : "1" },
        { b: 4, x: cx, y: cy + off, lbl: "HOME", hint: hasPad ? "A" : "4" }
      ];

      ctx.save();
      // Sleek chamfered widget backing
      drawRetroPanel(ctx, cx - 78, cy - 78, 156, 156, { cut: 14, accent: fp.stage === "throw" ? PAL.goldBright : PAL.cyanRim, subAccent: PAL.cyanNeon, alpha: 0.88, halftone: false });

      // Inner connecting diamond lines
      FX.poly(ctx, [cx, cy - off + 10, cx + off - 10, cy, cx, cy + off - 10, cx - off + 10, cy]);
      ctx.strokeStyle = "rgba(148, 197, 255, 0.36)";
      ctx.lineWidth = 2;
      ctx.stroke();

      // Center stage label
      const centerStr = fp.stage === "throw" ? "THROW" : (fp.stage === "throwFlight" ? "RELAY" : "QUEUE");
      FX.text(ctx, centerStr, cx, cy + 0.5, { size: 8.5, weight: 900, font: FONT, color: "#94a3b8" });

      for (let i = 0; i < nodes.length; i++) {
        const nd = nodes[i];
        const bid = "throw_" + nd.b;
        const r = 21;
        const isRec = nd.b === recBase;
        const isQueued = nd.b === queuedBase;
        const isThreat = typeof threats[nd.b - 1] === "boolean" ? Boolean(threats[nd.b - 1]) : (threats.indexOf(nd.b) >= 0);
        const isHov = hover === bid;
        const isCharging = fp.stage === "throw" && ch > 0.01 && (isQueued || (!queuedBase && isRec));

        buttons.push({ id: bid, x: nd.x - r - 2, y: nd.y - r - 2, w: (r + 2) * 2, h: (r + 2) * 2 });

        if (isRec) FX.glow(ctx, nd.x, nd.y, 28, "#fde047", 0.40 * pulse);
        if (isQueued) FX.glow(ctx, nd.x, nd.y, 26, "#00e5ff", 0.44 * pulse);

        // Hold-charge ring around active charging base
        if (isCharging) {
          ctx.strokeStyle = ch > 0.96 ? "#ff5252" : (ch >= 0.60 && ch <= 0.86 ? "#fde047" : "#00e5ff");
          ctx.lineWidth = 4;
          ctx.beginPath();
          ctx.arc(nd.x, nd.y, r + 4, -Math.PI * 0.5, -Math.PI * 0.5 + FX.TAU * ch);
          ctx.stroke();
        }

        const fillGrad = isRec
          ? FX.fade(ctx, nd.x, nd.y - r, nd.x, nd.y + r, ["#f59e0b", "#9a5a08"])
          : (isQueued ? FX.fade(ctx, nd.x, nd.y - r, nd.x, nd.y + r, ["#0284c7", "#0f294a"])
            : FX.fade(ctx, nd.x, nd.y - r, nd.x, nd.y + r, ["#1e3460", "#0b1224"]));
        const rimCol = isQueued ? "#00e5ff" : (isRec ? "#fde047" : (isHov ? "#ffffff" : "rgba(148, 197, 255, 0.58)"));

        FX.disc(ctx, nd.x, nd.y, r);
        FX.ink(ctx, fillGrad, isQueued || isRec ? 2.4 : 1.6, rimCol);

        FX.text(ctx, nd.lbl, nd.x, nd.y - 3, {
          size: nd.b === 4 ? 8.5 : 10.5, weight: 900, font: FONT, color: "#ffffff", line: INK, width: 2
        });
        FX.text(ctx, "[" + nd.hint + "]", nd.x, nd.y + 9, {
          size: 7.5, weight: 900, font: FONT, color: isRec ? "#fffbeb" : "#93c5fd"
        });

        // Amber threat pip on live runner threat bases
        if (isThreat) {
          FX.disc(ctx, nd.x + 15, nd.y - 14, 4.4);
          FX.ink(ctx, "#fb923c", 1.3, INK);
        }
        // Micro-tag pill on recommended base
        if (isRec && recTag) {
          FX.box(ctx, nd.x - 18, nd.y - r - 11, 36, 12, 6);
          FX.ink(ctx, "#fde047", 1.2, INK);
          FX.text(ctx, recTag, nd.x, nd.y - r - 4.5, { size: 7.2, weight: 900, font: FONT, color: INK });
        }
      }
      ctx.restore();
    }

    // 2. Stage Status Callouts (device-neutral & clean — legacy tiny bottom-center base row is GONE on touch!)
    if (fp.stage === "chase") {
      const diving = fp.diveT > 0;
      if (touchOn && !diving && !isAutoInfield) return;
      ctx.save();
      const lbl = diving
        ? "⚡ DIVING CATCH!"
        : (isAutoInfield
          ? "AUTO-INFIELD — PRE-LOAD BASE!"
          : (hasPad ? "CHASE · RB/RT DIVE · Y/X/B/A QUEUE" : "CHASE · SPACE DIVE · 1-4 QUEUE"));
      const w = Math.min(340, Math.max(210, lbl.length * 7.4 + 28));
      FX.box(ctx, 480 - w * 0.5, 556, w, 28, 14);
      FX.ink(ctx, "rgba(8, 14, 28, 0.90)", 1.6, diving || isAutoInfield ? "#fde047" : "#00e5ff");
      FX.text(ctx, lbl, 480, 570.5, {
        size: 11.5, weight: 900, font: FONT, color: diving || isAutoInfield ? "#fde047" : "#e0f7fa", fit: w - 20
      });
      ctx.restore();
      return;
    }

    if (fp.stage === "throw") {
      const mw = touchOn ? 270 : 340, mx = 480 - mw * 0.5, my = 566;
      ctx.save();
      if (fp.doublePlayPossible || fp.sacFlyPossible) {
        const sitText = fp.doublePlayPossible ? "⚡ DOUBLE PLAY → 2B!" : "THROW HOME — TAG UP!";
        const sitCol = fp.doublePlayPossible ? "#00e5ff" : "#fde047";
        FX.glow(ctx, 480, my - 46, 110, sitCol, 0.30 * pulse);
        FX.box(ctx, 366, my - 58, 228, 24, 12);
        FX.ink(ctx, "rgba(8, 16, 36, 0.94)", 1.8, sitCol);
        FX.text(ctx, sitText, 480, my - 45.5, { size: 12, weight: 900, font: FONT, color: sitCol });
      }

      // Clean compact Throw Meter Pill (zero legacy base buttons on touch!)
      FX.box(ctx, mx - 14, my - 26, mw + 28, 44, 14);
      FX.ink(ctx, "rgba(8, 14, 28, 0.92)", 1.6, "rgba(253, 224, 71, 0.58)");

      const callout = ch > 0.01 ? "RELEASE IN GOLD FOR LASER!" : "FIELDED — PICK YOUR BASE!";
      FX.text(ctx, callout, 480, my - 14, { size: 10, weight: 900, font: FONT, color: "#fffbeb" });

      const ty = my - 2, th = 14;
      FX.box(ctx, mx, ty, mw, th, 7);
      FX.ink(ctx, "#141c33", 1.2, "rgba(255,255,255,0.22)");

      const lx = mx + mw * 0.60, lw = mw * 0.26;
      FX.glow(ctx, lx + lw * 0.5, ty + th * 0.5, lw * 0.65, "#ffd54f", 0.28 * pulse);
      FX.box(ctx, lx, ty - 2, lw, th + 4, 5);
      ctx.fillStyle = FX.fade(ctx, lx, ty, lx + lw, ty, ["rgba(105, 240, 174, 0.78)", "rgba(255, 213, 79, 0.92)", "rgba(105, 240, 174, 0.78)"]);
      ctx.fill();

      const rx = mx + mw * 0.95, rw = mw * 0.05;
      FX.box(ctx, rx, ty - 1, rw, th + 2, 4);
      ctx.fillStyle = "rgba(255, 59, 48, 0.85)";
      ctx.fill();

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

        const nx = mx + mw * ch;
        FX.disc(ctx, nx, ty + th * 0.5, 7.2);
        FX.ink(ctx, isErrant ? "#ff5252" : (inLaser ? "#ffd54f" : "#ffffff"), 2, INK);
      }

      FX.text(ctx, "LASER", lx + lw * 0.5, ty + th * 0.5 + 0.5, { size: 9, weight: 900, font: FONT, color: "#07101f" });
      ctx.restore();
      return;
    }

    if (fp.stage === "throwFlight") {
      const qual = String(fp.throwQuality || "good").toLowerCase();
      const lbl = qual === "laser" ? "⚡ LASER THROW!" : (qual === "errant" ? "WILD OVERTHROW!" : "THROW IN FLIGHT — TAP 2ND BASE TO RELAY!");
      const col = qual === "laser" ? "#ffd54f" : (qual === "errant" ? "#ff7066" : "#80f5ff");
      ctx.save();
      const w = Math.min(340, Math.max(228, lbl.length * 7.2 + 30));
      FX.box(ctx, 480 - w * 0.5, 554, w, 30, 15);
      FX.ink(ctx, "rgba(8, 14, 28, 0.90)", 1.8, col);
      FX.text(ctx, lbl, 480, 569.5, { size: 12, weight: 900, font: FONT, color: col, fit: w - 20 });
      ctx.restore();
    }
  }

  /** Desktop-only clickable ⚡ STEAL [S] pill button near bottom-left (hidden on mobile touch HUD). */
  function drawStealButton(ctx, s, ui, t) {
    if (ui && ui.touchEnabled) return;
    if (s.half !== "top" || s.mode === "bp") return;
    const bases0 = s.bases && s.bases[0];
    if (!bases0) return;
    const canSteal2 = Boolean(bases0[0] && !bases0[1]);
    const canSteal3 = Boolean(bases0[1] && !bases0[2]);
    if (!canSteal2 && !canSteal3) return;
    if (s.stealActive || s.phase === "result" || s.phase === "halfEnd") return;

    const v = FX.view;
    const bx = v.x + 16, by = 540, bw = 148, bh = 40;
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
      radius: 14, fontSize: 12.5
    });
  }

  /** Sleek minimal timing bar at bottom of stage (nudged down to my=572 for generous clearance under enlarged 2.06x strike zone!). */
  function drawTimingBar(ctx, frac, zone, barrelZone, marks, topLabel) {
    const mw = 360, mx = 480 - mw * 0.5, my = 572;
    ctx.save();
    FX.box(ctx, mx - 14, my - 19, mw + 28, 36, 13);
    FX.ink(ctx, "rgba(8, 14, 28, 0.88)", 1.5, "rgba(255,255,255,0.24)");

    if (topLabel) {
      FX.text(ctx, topLabel, 480, my - 9, { size: 10.5, weight: 900, font: FONT, color: "#e2e8f0" });
    }

    FX.box(ctx, mx, my + 1, mw, 10, 5);
    FX.ink(ctx, "#171d33", 1, "rgba(255,255,255,0.16)");

    if (zone) {
      const zx = mx + mw * FX.clamp(zone[0], 0, 1);
      const zw = mw * FX.clamp(zone[1] - zone[0], 0, 1);
      FX.box(ctx, zx, my - 1, zw, 14, 4);
      ctx.fillStyle = "rgba(76, 217, 100, 0.72)"; ctx.fill();
    }

    if (barrelZone) {
      const bx = mx + mw * FX.clamp(barrelZone[0], 0, 1);
      const bw = mw * FX.clamp(barrelZone[1] - barrelZone[0], 0, 1);
      FX.box(ctx, bx, my - 2.5, bw, 17, 4);
      ctx.fillStyle = FX.fade(ctx, bx, my, bx + bw, my, ["#00e5ff", "#ffd54f", "#00e5ff"]);
      ctx.fill();
    }

    for (let i = 0; i < marks.length; i++) {
      const [f, col, r] = marks[i];
      const px = mx + mw * FX.clamp(f, 0, 1);
      FX.disc(ctx, px, my + 6, r);
      FX.ink(ctx, col, 1.8, INK);
    }
    ctx.restore();
  }

  /** Statcast Result Callout Banner & Live MLB Telemetry Pill (NEVER shows BARRELED after a fielding attempt!). */
  /** Compact retro-modern broadcast pill announcing defensive out plays (e.g. 6-3 GROUNDOUT, 6-4-3 DOUBLE PLAY!, DIVING CATCH!). */
  function drawDefPlayPill(ctx, s, t) {
    const dp = s.defPlay;
    if (!dp) return;
    const outKinds = { groundout: true, double_play: true, diving_out: true, flyout: true, sac_fly: true };
    if (!outKinds[dp.kind]) return;
    // Show cleanly as soon as the fielder makes the play / catch
    const showAt = Math.max(0.25, (dp.catchT || 0.65) - 0.05);
    if ((dp.t || 0) < showAt) return;

    const code = dp.playCode ? String(dp.playCode).toUpperCase() : "";
    let label = "";
    let accent = "#38bdf8";
    if (dp.kind === "double_play") {
      label = `${code || "6-4-3"} DOUBLE PLAY!`;
      accent = "#00e5ff";
    } else if (dp.kind === "diving_out") {
      const role = dp.primary && dp.primary.role ? dp.primary.role : "";
      label = role ? `DIVING CATCH! (${role})` : "DIVING CATCH!";
      accent = "#fde047";
    } else if (dp.kind === "groundout") {
      label = `${code || "6-3"} GROUNDOUT`;
      accent = "#38bdf8";
    } else if (dp.kind === "sac_fly") {
      label = `${code || "SF"} SAC FLY`;
      accent = "#fb923c";
    } else {
      const role = dp.primary && dp.primary.role ? dp.primary.role : "";
      label = role ? `FLYOUT TO ${role}` : `${code || "F8"} FLYOUT`;
      accent = "#93c5fd";
    }

    const introU = FX.clamp(((dp.t || 0) - showAt) / 0.18, 0, 1);
    const slideX = FX.view.calm ? 0 : (1 - (1 - introU) * (1 - introU)) * 0 - (1 - introU) * 34;
    const px = 18 + slideX;
    const py = 524;
    const pw = 216;
    const ph = 34;

    ctx.save();
    ctx.globalAlpha = FX.clamp(introU * 1.4, 0, 1);
    chamferBox(ctx, px, py, pw, ph, 7);
    FX.ink(ctx, "rgba(8, 14, 30, 0.92)", 2.0, accent);
    // Glowing left accent bar
    ctx.fillStyle = accent;
    ctx.fillRect(px + 4, py + 5, 4, ph - 10);
    // Small baseball diamond indicator
    FX.poly(ctx, [px + 20, py + 11, px + 26, py + 17, px + 20, py + 23, px + 14, py + 17]);
    FX.ink(ctx, accent, 1.1, INK);
    FX.text(ctx, label, px + 34, py + ph * 0.5 + 1, {
      size: 12.5, weight: 900, font: FONT, align: "left", color: "#fffbeb", line: INK, width: 2.2, fit: pw - 44
    });
    ctx.restore();
  }

  function drawResultBanner(ctx, s, ui) {
    if (s.phase === "halfEnd") {
      drawSimpleBanner(ctx, s.half === "top" ? "TOP HALF COMPLETE" : "BOTTOM HALF COMPLETE", 290, "#ffe082", false);
      return;
    }

    const lr = s.lastResult || {};
    const liveBarreledFlight = Boolean(s.hitBall && s.hitBall.barreled && !s.hitBall.landed && !(ui && ui.suppressBarreled));
    const hasMsg = Boolean(s.msg && (s.msgT || 0) > 0);
    if (!hasMsg && !liveBarreledFlight) return;

    const barreled = isBarreledBannerAllowed(s, ui);
    const msg = String(s.msg || "");
    const isFieldOutcome = Boolean((ui && ui.suppressBarreled) || FIELDING_MSG_RE.test(msg) || lr.fromFielding);
    const isHR = /HOME RUN|DOUBLE PLAY|WEB GEM|PAINTED CORNER|LASER/i.test(msg);
    const isGood = /HOME RUN|TRIPLE|DOUBLE|SINGLE|WALK|PERFECT|CAUGHT|BARREL|STOLEN BASE|SACRIFICE FLY|SAC FLY|BUNT|WEB GEM|DOT/i.test(msg);
    const isBad = /STRIKEOUT|STRIKE THREE|CAUGHT STEALING|OUT!|SWING|MISS|ERRANT|HANGER/i.test(msg);

    const col = barreled ? "#ffd54f" : isHR ? "#ffd54f" : (isBad && !/DOUBLE PLAY|WEB GEM|CAUGHT BY/i.test(msg)) ? "#ff7066" : isGood ? "#69f0ae" : "#e2e8f0";
    const alpha = hasMsg ? FX.clamp((s.msgT || 0) * 3.2, 0, 1) : 1;

    const isFieldBanner = s.phase === "fieldPlay";
    const bannerY = isFieldBanner ? 122 : 148;

    ctx.save();
    ctx.globalAlpha = alpha;
    if (barreled && hasMsg) {
      // Electric BARRELED! super-tag above banner (strictly contact/barreled flight ONLY!)
      FX.glow(ctx, 480, bannerY - 12, 150, "#00e5ff", 0.34);
      FX.box(ctx, 396, bannerY - 44, 168, 22, 11);
      FX.ink(ctx, FX.fade(ctx, 396, bannerY - 44, 564, bannerY - 44, ["#00b8d4", "#ffab00", "#00b8d4"]), 1.6, "#ffffff");
      FX.text(ctx, "⚡ BARRELED! ⚡", 480, bannerY - 32.5, { size: 12.5, weight: 900, font: FONT, color: "#07101f" });
    }
    if (hasMsg) {
      drawSimpleBanner(ctx, msg, bannerY, col, barreled, isFieldBanner);
    }

    // Live MLB Statcast Telemetry Pill (suppressed on stale fielding results; active during barreled flight & offensive contact!)
    const showStatcast = !isFieldOutcome && ((lr.exitVelo && lr.exitVelo > 0) || liveBarreledFlight);
    if (showStatcast) {
      const ev = Math.round(lr.exitVelo || (s.hitBall && s.hitBall.exitVelo) || 109);
      const la = Math.round(lr.launchAngle !== undefined ? lr.launchAngle : ((s.hitBall && s.hitBall.launchAngle) || 26));
      const dist = Math.round(lr.distance || lr.dist || (s.hitBall && s.hitBall.dist) || 0);
      const rawTag = barreled ? "BARRELED" : (lr.timingLabel || lr.timing || (isGood ? "SOLID" : "")).toUpperCase();
      const tag = rawTag === "BARRELED" && !barreled ? "" : rawTag;
      const tagCol = barreled ? "#00e5ff" : (tag === "PERFECT" ? "#ffd54f" : tag === "EARLY" || tag === "LATE" ? "#ffab40" : "#69f0ae");

      const pw = tag ? 348 : 268;
      const px = 480 - pw * 0.5;
      const py = hasMsg ? (bannerY + 32) : 548;
      FX.box(ctx, px, py, pw, 28, 14);
      FX.ink(ctx, "rgba(7, 13, 26, 0.94)", 1.6, barreled ? "#00e5ff" : "rgba(255,255,255,0.28)");

      const metrics = `${ev} MPH  ·  ${la}°  ·  ${dist} FT`;
      FX.text(ctx, metrics, tag ? (px + 128) : 480, py + 14.5, {
        size: 12.2, weight: 900, font: FONT, color: "#f8fafc", fit: 232
      });
      if (tag) {
        FX.box(ctx, px + pw - 86, py + 4, 80, 20, 10);
        ctx.fillStyle = "rgba(255,255,255,0.10)"; ctx.fill();
        FX.text(ctx, tag, px + pw - 46, py + 14.5, { size: 10, weight: 900, font: FONT, color: tagCol, fit: 72 });
      }
    }
    ctx.restore();
  }

  function drawSimpleBanner(ctx, str, y, color, electric, compact) {
    const fz = compact ? 18 : 28;
    const h = compact ? 34 : 46;
    const maxW = compact ? 356 : 820;
    ctx.font = "900 " + fz + "px " + FONT;
    const w = Math.min(maxW, Math.max(compact ? 190 : 220, ctx.measureText(str).width + (compact ? 40 : 64)));
    FX.box(ctx, 480 - w * 0.5, y - h * 0.5 - 1, w, h, h * 0.5);
    FX.ink(ctx, "rgba(8, 14, 28, 0.92)", electric ? 2.6 : 2, electric ? "#00e5ff" : color);
    FX.text(ctx, str, 480, y + 0.5, { size: fz, weight: 900, font: FONT, color, line: INK, width: compact ? 3 : 4, fit: w - 26 });
  }

  /** v0.8.0 Crowd & Upper-Sideline Heckle Comic Speech Bubbles (anchored cleanly to bleachers & upper foul sidelines, well clear of mobile controls!). */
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
      let bx = 148, by = 326 - i * 44, tailMode = "left", speaker = "3B DUGOUT", chipCol = "#38bdf8";
      if (side === "right" || side === "1b" || side === "cpu") {
        bx = 812; by = 326 - i * 44; tailMode = "right"; speaker = "1B DUGOUT"; chipCol = "#fb7185";
      } else if (side === "crowd" || side === "center") {
        bx = 480 + (i % 2 ? 155 : -155); by = 232; tailMode = "up"; speaker = "BLEACHERS"; chipCol = "#fde047";
      }

      ctx.save();
      ctx.globalAlpha = fadeOut;
      ctx.translate(bx, by);
      ctx.scale(FX.view.calm ? 1 : pop, FX.view.calm ? 1 : pop);

      ctx.font = "900 12.5px " + FONT;
      const tw = Math.min(226, Math.max(108, ctx.measureText(h.text).width + 28));
      const th = 34;

      // Graphic-novel drop shadow
      FX.box(ctx, -tw * 0.5 + 2.5, -th * 0.5 + 3.5, tw, th, 13);
      ctx.fillStyle = "rgba(4, 8, 18, 0.42)"; ctx.fill();

      // Directional comic speech tail (UP toward bleachers, or outward toward 3B/1B sideline!)
      if (tailMode === "up") {
        FX.poly(ctx, [-8, -th * 0.5 + 3, 8, -th * 0.5 + 3, 0, -th * 0.5 - 12]);
        FX.ink(ctx, "#fffdf5", 2.2, INK);
      } else if (tailMode === "left") {
        FX.poly(ctx, [-tw * 0.5 + 3, -6, -tw * 0.5 + 3, 8, -tw * 0.5 - 13, 3]);
        FX.ink(ctx, "#fffdf5", 2.2, INK);
      } else {
        FX.poly(ctx, [tw * 0.5 - 3, -6, tw * 0.5 - 3, 8, tw * 0.5 + 13, 3]);
        FX.ink(ctx, "#fffdf5", 2.2, INK);
      }

      // Bubble body
      FX.box(ctx, -tw * 0.5, -th * 0.5, tw, th, 13);
      FX.ink(ctx, "#fffdf5", 2.2, INK);

      // Cleanly cover tail seam
      ctx.fillStyle = "#fffdf5";
      if (tailMode === "up") ctx.fillRect(-6.5, -th * 0.5, 13, 5);
      else if (tailMode === "left") ctx.fillRect(-tw * 0.5, -4.5, 5, 11);
      else ctx.fillRect(tw * 0.5 - 5, -4.5, 5, 11);

      // Bold speaker chip ("BLEACHERS" / "3B DUGOUT" / "1B DUGOUT")
      const cw = speaker.length * 5.8 + 14;
      const chipY = tailMode === "up" ? (th * 0.5 - 5) : (-th * 0.5 - 9);
      FX.box(ctx, -cw * 0.5, chipY, cw, 15, 7);
      FX.ink(ctx, "#0b1326", 1.5, chipCol);
      FX.text(ctx, speaker, 0, chipY + 8, { size: 8, weight: 900, font: FONT, color: chipCol });

      FX.text(ctx, h.text, 0, 1, { size: 12.2, weight: 900, font: FONT, color: "#0f172a", fit: tw - 20 });
      ctx.restore();
    }
  }

  // =========================================================================
  // 7. PHASE 3: MOUND BRAWL ARENA, DUGOUT MINIGAMES & ROSTER CUSTOMIZER
  // =========================================================================

  /** v0.8.0 Retro-Modern Mound Charge Brawl Fighter (renders brawl_{you,cpu}_{0..4} sprites with comic impact arcs & vector fallback). */
  function drawBrawlFighter(ctx, x, y, opts) {
    const {
      colors, facing, isCPU, duck, windupT, punchT, punchType, stunT,
      appearance, num, t
    } = opts;
    const calm = FX.view.calm;
    const bob = calm ? 0 : Math.sin(t * 7.5 + (isCPU ? 2.1 : 0)) * 3.0;
    const punchFrac = punchT > 0 ? Math.sin(FX.clamp(punchT / 0.24, 0, 1) * Math.PI) : 0;
    const isHook = punchType === "hook" || punchType === "counter";
    const isCounter = punchType === "counter";
    const side = isCPU ? "cpu" : "you";

    // Select Retro-Modern Brawl Sprite Pose: 0=Guard, 1=Jab, 2=Heavy Hook, 3=Duck, 4=Stunned Recoil
    let poseIdx = 0;
    if (stunT > 0) poseIdx = 4;
    else if (punchT > 0) poseIdx = isHook ? 2 : 1;
    else if (duck) poseIdx = 3;
    const bSp = getSprite("brawl_" + side + "_" + poseIdx);

    if (bSp) {
      const lungeX = punchFrac * (isHook ? 24 : 18) - (stunT > 0 ? 12 : 0) - (windupT > 0 ? 8 : 0);
      const targetH = poseIdx === 3 ? 174 : (poseIdx === 2 ? 206 : 198);
      ctx.save();
      ctx.translate(x, y + 6);
      // Grounded 3D dirt contact shadow
      FX.shadow(ctx, facing * lungeX * 0.45, 5, poseIdx === 2 ? 54 : 46, 12.5, 0.46);
      ctx.scale(facing, 1);

      // Ducking cyan slip aura
      if (duck && !calm) {
        FX.glow(ctx, 0, -68, 56, "#00e5ff", 0.30);
      }
      // Red/gold telegraph glow during CPU windup
      if (windupT > 0 && !calm) {
        const wp = 0.65 + 0.35 * Math.sin(t * 22);
        FX.glow(ctx, -18, -112, 46, "#ff5252", 0.55 * wp);
        FX.glow(ctx, -18, -112, 26, "#fde047", 0.46 * wp);
      }

      ctx.save();
      ctx.translate(lungeX, bob * 0.65);
      if (windupT > 0) ctx.rotate(-0.08);
      else if (stunT > 0) ctx.rotate(-0.10);
      drawSpriteAnchored(ctx, bSp, targetH, poseIdx === 1 || poseIdx === 2 ? 0.38 : 0.50, 0.985);

      // Comic punch impact speed-arcs on jab / heavy hook / counter!
      if (punchFrac > 0.14 && !calm) {
        ctx.save();
        ctx.globalCompositeOperation = "lighter";
        const arcCol = isCounter ? "#fde047" : (isHook ? "#fb923c" : "#00e5ff");
        ctx.strokeStyle = arcCol;
        ctx.lineWidth = isCounter ? 10 : (isHook ? 8 : 5.5);
        ctx.globalAlpha = punchFrac * 0.85;
        ctx.beginPath();
        ctx.arc(28, -116, isHook ? 76 : 62, -0.58, 0.48);
        ctx.stroke();
        ctx.strokeStyle = "#ffffff";
        ctx.lineWidth = isCounter ? 4 : 2.6;
        ctx.beginPath();
        ctx.arc(32, -116, isHook ? 72 : 58, -0.45, 0.34);
        ctx.stroke();
        if (isCounter && FX.comicStar) {
          FX.comicStar(ctx, 96, -118, 16 * punchFrac, "#fffbeb");
        }
        ctx.restore();
      }

      // Stunned dizzy stars & red hit-flash
      if (stunT > 0) {
        FX.glow(ctx, 0, -112, 46, "#ff5252", 0.40);
        if (!calm) {
          for (let k = 0; k < 3; k++) {
            const ang = t * 8.5 + k * (FX.TAU / 3);
            const sx = Math.cos(ang) * 28;
            const sy = -194 + Math.sin(ang) * 8;
            if (FX.comicStar) FX.comicStar(ctx, sx, sy, 6.5, "#fde047");
            else { FX.disc(ctx, sx, sy, 4); FX.ink(ctx, "#fde047", 1.2, INK); }
          }
        }
      }

      // Telegraph "!" diamond above CPU head when winding up!
      if (windupT > 0) {
        ctx.save();
        if (facing < 0) ctx.scale(-1, 1);
        const bobEx = calm ? 0 : Math.sin(t * 24) * 3.5;
        FX.glow(ctx, 0, -214 + bobEx, 24, "#fde047", 0.58);
        FX.poly(ctx, [0, -230 + bobEx, 16, -214 + bobEx, 0, -198 + bobEx, -16, -214 + bobEx]);
        FX.ink(ctx, "#dc2626", 2.2, "#fde047");
        FX.text(ctx, "!", 0, -213 + bobEx, { size: 19, weight: 900, font: FONT, color: "#fffbeb" });
        ctx.restore();
      }
      ctx.restore();
      ctx.restore();
      return;
    }

    // Vector fallback (Node / preload)
    const skinCol = appearance ? getSkinColor(appearance.skin) : "#f1c9a5";
    const duckOff = duck ? 26 : 0;
    const stunLean = stunT > 0 ? -0.26 * Math.min(1, stunT * 3) : 0;
    ctx.save();
    ctx.translate(x, y);
    FX.shadow(ctx, 0, 8, 46, 12, 0.44);
    ctx.scale(facing * 1.48, 1.48);
    const kneeY = -28 + duckOff * 0.58;
    ctx.strokeStyle = colors[1]; ctx.lineWidth = 10.5;
    ctx.beginPath(); ctx.moveTo(-11, kneeY); ctx.lineTo(-17, 2); ctx.moveTo(11, kneeY); ctx.lineTo(18, 2); ctx.stroke();
    ctx.save();
    ctx.translate(punchFrac * 10 - (stunT > 0 ? 7 : 0), kneeY + bob * 0.55);
    ctx.rotate((duck ? 0.18 : 0.04) + stunLean);
    FX.box(ctx, -16, -40, 32, 42, 10); FX.ink(ctx, colors[0], 2, INK);
    FX.disc(ctx, 1, -51, 11.2); FX.ink(ctx, skinCol, 1.8, INK);
    FX.disc(ctx, 0, -56, 12.0, 7.6); FX.ink(ctx, colors[2], 1.8, INK);
    ctx.restore();
    ctx.restore();
  }

  /** v0.8.0 World-space 1v1 Mound Brawl Arena — Spider-Verse radial speedlines, dugout teammates, sprite fighters & comic starburst hit badges! */
  function drawBrawlWorld(ctx, s, ui, t) {
    const b = s.brawl;
    if (!b) return;
    const v = FX.view;
    const calm = FX.view.calm;
    const youColors = getTeamColors(s, ui);
    const pitcher = s.currentPitcher || (getRoster(s, ui) && getRoster(s, ui).pitcher) || { num: 34 };

    ctx.save();
    // Atmospheric radial spotlight vignette focusing on the pitcher's mound
    const spot = ctx.createRadialGradient(480, 390, 80, 480, 390, 470);
    spot.addColorStop(0, "rgba(255, 220, 140, 0.10)");
    spot.addColorStop(0.55, "rgba(8, 12, 26, 0.45)");
    spot.addColorStop(1, "rgba(4, 6, 16, 0.84)");
    ctx.fillStyle = spot;
    ctx.fillRect(v.x - 40, v.y - 40, v.w + 80, v.h + 80);

    // Spider-Verse radial comic speedlines during COUNTER WINDOW or big punch impact!
    const hasSpeedlines = !calm && ((b.counterWindowT || 0) > 0 || (b.lastHitT !== undefined && b.lastHitT > 0.18));
    if (hasSpeedlines) {
      const isCounterWin = (b.counterWindowT || 0) > 0;
      ctx.save();
      ctx.translate(480, 340);
      ctx.globalCompositeOperation = "lighter";
      const rays = 26;
      for (let i = 0; i < rays; i++) {
        const a = (i / rays) * FX.TAU + Math.floor(t * 16) * 0.09;
        const r0 = 185 + ((i * 37) % 60);
        const r1 = 540;
        ctx.strokeStyle = isCounterWin ? (i % 2 === 0 ? "rgba(253, 224, 71, 0.34)" : "rgba(0, 229, 255, 0.28)") : "rgba(251, 146, 60, 0.30)";
        ctx.lineWidth = (i % 3 === 0) ? 3.2 : 1.6;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * r0, Math.sin(a) * r0);
        ctx.lineTo(Math.cos(a) * r1, Math.sin(a) * r1);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Subtle benches-clearing teammate silhouettes ringing the back edge of the mound
    ctx.save();
    ctx.globalAlpha = 0.42;
    const crowdX = [170, 226, 282, 678, 734, 790];
    for (let ci = 0; ci < crowdX.length; ci++) {
      const cx = crowdX[ci];
      const hop = calm ? 0 : Math.abs(Math.sin(t * 6 + ci * 1.4)) * 4;
      const isLeft = ci < 3;
      const sp = getSprite("fielder_" + (isLeft ? "you" : "cpu") + "_0");
      if (sp) {
        ctx.save();
        ctx.translate(cx, 386 - hop);
        if (!isLeft) ctx.scale(-1, 1);
        drawSpriteAnchored(ctx, sp, 78, 0.5, 0.985);
        ctx.restore();
      }
    }
    ctx.restore();

    // Sculpted close-up mound dirt fighting ring with comic gold & ink rim
    FX.disc(ctx, 480, 444, 294, 58);
    ctx.fillStyle = "rgba(182, 118, 64, 0.46)";
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 4.2;
    ctx.stroke();
    ctx.strokeStyle = "rgba(253, 224, 71, 0.55)";
    ctx.lineWidth = 2.0;
    ctx.stroke();

    // Fighter screen positions
    const youX = 480 + FX.clamp(b.youX !== undefined ? b.youX : -0.42, -0.95, 0.95) * 260;
    const cpuX = 480 + FX.clamp(b.cpuX !== undefined ? b.cpuX : 0.42, -0.95, 0.95) * 260;
    const fy = 442;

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

    // Comic Starburst Hit Badge ("COUNTER KO!", "POW!", "WHAM!", etc.)
    if (b.lastHitText && (b.lastHitT === undefined || b.lastHitT > 0)) {
      const a = b.lastHitT !== undefined ? FX.clamp(b.lastHitT * 2.5, 0, 1) : 1;
      const isCrit = /COUNTER|KO|BLAST|CRUSH|WHAM/i.test(b.lastHitText);
      const tx = (youX + cpuX) * 0.5;
      const ty = 256 - (1 - a) * 18;
      const pop = calm ? 1 : (0.86 + 0.18 * Math.sin(a * Math.PI));
      ctx.save();
      ctx.globalAlpha = a;
      ctx.translate(tx, ty);
      ctx.scale(pop, pop);
      if (FX.halftone) FX.halftone(ctx, 0, 0, 74, isCrit ? "#fde047" : "#fb923c", 0.34, 7);
      // 14-point jagged comic starburst polygon
      const pts = [];
      const spikes = 14;
      for (let si = 0; si < spikes * 2; si++) {
        const sa = (si / (spikes * 2)) * FX.TAU - Math.PI * 0.5;
        const isOuter = si % 2 === 0;
        const rx = isOuter ? (isCrit ? 128 : 104) : (isCrit ? 92 : 76);
        const ry = isOuter ? (isCrit ? 40 : 32) : (isCrit ? 24 : 20);
        pts.push(Math.cos(sa) * rx, Math.sin(sa) * ry);
      }
      FX.poly(ctx, pts);
      FX.ink(ctx, FX.fade(ctx, -110, -28, 110, 28, isCrit ? ["#00e5ff", "#fde047", "#f97316"] : ["#fde047", "#fb923c", "#ef4444"]), 3.0, INK);
      FX.text(ctx, String(b.lastHitText).toUpperCase(), 0, 2, {
        size: isCrit ? 24 : 20, weight: 900, font: FONT,
        color: "#080d1a", line: "#fffbeb", width: 2.6, fit: 196
      });
      ctx.restore();
    }
    ctx.restore();
  }

  /** Unshaken Top Fight HUD with chamfered drawRetroPanel chrome, dual HP bars, VS crest, timer & COUNTER WINDOW! */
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
    // 1. Chamfered Retro-Modern Fighter Health Bar Plate (y=118)
    const py = 118;
    drawRetroPanel(ctx, 28, py, 904, 68, { cut: 14, accent: PAL.goldBright, subAccent: PAL.cyanRim, corners: true, alpha: 0.94 });

    // Left Fighter Portrait (YOU pitcher) + HP Bar
    const youPid = getPortraitId(s.currentPitcher || { id: 0 }, "p");
    drawPlayerPortrait(ctx, youPid, 64, py + 34, 52, youColors[3] || PAL.cyanNeon, s.currentPitcher, youColors);
    const barW = 326, barH = 22, barY = py + 28;
    const lx = 98;
    FX.text(ctx, `YOU · ${pName}`, lx + 4, py + 15, { size: 12.5, weight: 900, font: FONT, align: "left", color: youColors[3] || "#93c5fd", fit: 256 });
    FX.text(ctx, `${Math.round(youPct * 100)}%`, lx + barW - 4, py + 15, { size: 12, weight: 900, font: FONT, align: "right", color: "#ffffff" });
    chamferBox(ctx, lx, barY, barW, barH, 6);
    FX.ink(ctx, "#0b1224", 2.0, "rgba(255,255,255,0.28)");
    if (youPct > 0) {
      const fw = (barW - 4) * youPct;
      ctx.save();
      chamferBox(ctx, lx + 2, barY + 2, barW - 4, barH - 4, 4);
      ctx.clip();
      ctx.fillStyle = FX.fade(ctx, lx, barY, lx + barW, barY, [youColors[3] || "#60a5fa", youColors[0]]);
      ctx.fillRect(lx + 2 + (barW - 4 - fw), barY + 2, fw, barH - 4);
      ctx.fillStyle = "rgba(255,255,255,0.26)";
      ctx.fillRect(lx + 2 + (barW - 4 - fw), barY + 2, fw, (barH - 4) * 0.38);
      ctx.restore();
    }

    // Right Fighter Portrait (CPU batter) + HP Bar
    const cpuBatterEntity = b.batter || { id: ((s.inning || 1) + (s.outs ? s.outs[1] : 0) + 2) % 9 };
    const cpuPid = getPortraitId(cpuBatterEntity, "b");
    drawPlayerPortrait(ctx, cpuPid, 896, py + 34, 52, "#ff5252", cpuBatterEntity, getOpponentColors(s, ui));
    const rx = 536;
    FX.text(ctx, cName, rx + barW - 4, py + 15, { size: 12.5, weight: 900, font: FONT, align: "right", color: "#fca5a5", fit: 256 });
    FX.text(ctx, `${Math.round(cpuPct * 100)}%`, rx + 4, py + 15, { size: 12, weight: 900, font: FONT, align: "left", color: "#ffffff" });
    chamferBox(ctx, rx, barY, barW, barH, 6);
    FX.ink(ctx, "#0b1224", 2.0, "rgba(255,255,255,0.28)");
    if (cpuPct > 0) {
      const fw = (barW - 4) * cpuPct;
      ctx.save();
      chamferBox(ctx, rx + 2, barY + 2, barW - 4, barH - 4, 4);
      ctx.clip();
      ctx.fillStyle = FX.fade(ctx, rx, barY, rx + barW, barY, ["#ff5252", "#b71c1c"]);
      ctx.fillRect(rx + 2, barY + 2, fw, barH - 4);
      ctx.fillStyle = "rgba(255,255,255,0.26)";
      ctx.fillRect(rx + 2, barY + 2, fw, (barH - 4) * 0.38);
      ctx.restore();
    }

    // Center Glowing "VS" Diamond Medallion & Countdown Timer
    FX.glow(ctx, 480, py + 34, 44, "#fde047", 0.38 * pulse);
    FX.poly(ctx, [480, py + 1, 513, py + 34, 480, py + 67, 447, py + 34]);
    FX.ink(ctx, FX.fade(ctx, 480, py + 2, 480, py + 66, ["#7f1d1d", "#101c38"]), 2.8, "#fde047");
    FX.text(ctx, "VS", 480, py + 27, { size: 15.5, weight: 900, font: FONT, color: "#fde047", line: INK, width: 2.5 });
    FX.text(ctx, `${timeLeft}s`, 480, py + 44, { size: 11.5, weight: 900, font: FONT, color: timeLeft <= 5 ? "#ff5252" : "#ffffff" });

    // Flashing "⚡ COUNTER WINDOW!" badge whenever b.counterWindowT > 0!
    if ((b.counterWindowT || 0) > 0) {
      const cwY = py + 76;
      FX.glow(ctx, 480, cwY + 14, 120, "#fde047", 0.45 * pulse);
      chamferBox(ctx, 354, cwY, 252, 28, 8);
      FX.ink(ctx, FX.fade(ctx, 354, cwY, 606, cwY, ["#00e5ff", "#fde047", "#00e5ff"]), 2.2, INK);
      FX.text(ctx, "⚡ COUNTER WINDOW! ⚡", 480, cwY + 14.5, { size: 13.5, weight: 900, font: FONT, color: INK });
    }

    // 2. Desktop-only Bottom Brawl Action Buttons (hidden on mobile touch HUD where WEAVE/DUCK/HOOK/JAB live!)
    if (!(ui && ui.touchEnabled)) {
      const isDucking = Boolean(b.youDuck && (typeof b.youDuck === "boolean" ? b.youDuck : b.youDuck > 0));
      const bw = 132, bh = 36, bgap = 14;
      const bStartX = 480 - (3 * bw + 2 * bgap) * 0.5;
      drawButton(ctx, {
        id: "brawl_jab",
        x: bStartX, y: 546, w: bw, h: bh,
        label: "JAB [J]",
        style: "secondary",
        hover: hover === "brawl_jab",
        radius: 10, fontSize: 13
      });
      drawButton(ctx, {
        id: "brawl_hook",
        x: bStartX + bw + bgap, y: 546, w: bw, h: bh,
        label: "HOOK [K]",
        style: "power",
        hover: hover === "brawl_hook",
        radius: 10, fontSize: 13
      });
      drawButton(ctx, {
        id: "brawl_duck",
        x: bStartX + (bw + bgap) * 2, y: 546, w: bw, h: bh,
        label: "DUCK [S]",
        style: "primary",
        active: isDucking,
        hover: hover === "brawl_duck",
        radius: 10, fontSize: 13
      });
    }
    ctx.restore();
  }

  /** v0.8.0 Retro-Modern Between-Inning Dugout Buff Minigame Overlay ("bottle_flip", "bubblegum", "wheel"). */
  function drawDugoutMinigame(ctx, s, ui, t) {
    const dg = s.dugoutGame;
    if (!dg) return;
    const v = FX.view;
    const hover = ui.hoverBtn || null;
    const calm = FX.view.calm;
    const pulse = calm ? 1 : (0.72 + 0.28 * Math.sin(t * 8));
    const youColors = getTeamColors(s, ui);
    const kind = String(dg.kind || dg.type || dg.game || "bottle_flip").toLowerCase();
    const dugoutBgImg = getMinigameAsset("dugout_bg");

    ctx.save();
    // Subtle translucent backdrop dim
    ctx.fillStyle = "rgba(5, 10, 22, 0.62)";
    ctx.fillRect(v.x, v.y, v.w, v.h);

    // Main Showcase Modal Card (190, 96, 580, 410) — Chamfered Retro-Modern Chrome!
    const cx = 190, cy = 96, cw = 580, ch = 410;
    drawRetroPanel(ctx, cx, cy, cw, ch, { cut: 16, accent: PAL.goldBright, subAccent: PAL.cyanRim, corners: true, alpha: 0.96 });

    // Header gradient bar
    chamferBox(ctx, cx + 8, cy + 8, cw - 16, 40, 10);
    ctx.fillStyle = FX.fade(ctx, cx, cy + 8, cx + cw, cy + 8, [youColors[2] || "#0e3b8c", youColors[0], "#162447"]);
    ctx.fill();
    ctx.strokeStyle = INK; ctx.lineWidth = 1.6; ctx.stroke();
    FX.text(ctx, "⚾ DUGOUT BREAK — EARN AN INNING BUFF!", cx + 22, cy + 28.5, {
      size: 14.5, weight: 900, font: FONT, align: "left", color: "#fff8e1", line: INK, width: 2.5, fit: cw - 140
    });

    // Clickable SKIP [ESC] button
    drawButton(ctx, {
      id: "dugout_skip",
      x: cx + cw - 104, y: cy + 14, w: 88, h: 28,
      label: "SKIP [ESC]",
      style: "glass",
      hover: hover === "dugout_skip",
      radius: 10, fontSize: 10
    });

    // Countdown Timer Bar directly under header
    const maxT = Math.max(0.1, dg.maxTime || dg.dur || dg.maxTimer || 8);
    const remFrac = dg.timer !== undefined
      ? FX.clamp(dg.timer / maxT, 0, 1)
      : (dg.t !== undefined ? FX.clamp(1 - dg.t / maxT, 0, 1) : 1);
    FX.bar(ctx, cx + 18, cy + 56, cw - 36, 9, remFrac, remFrac < 0.28 ? ["#ff8a80", "#e53935"] : ["#80f5ff", "#ffd54f"]);

    // Inner Play Arena Viewport (544 x 278) backed by painted Retro-Modern comic dugout_bg.jpg for ALL 3 minigames!
    const ix = cx + 18, iy = cy + 74, iw = cw - 36, ih = 278;
    ctx.save();
    chamferBox(ctx, ix, iy, iw, ih, 10);
    ctx.clip();
    if (dugoutBgImg) {
      ctx.drawImage(dugoutBgImg, ix, iy, iw, ih);
      // Subtle twilight vignette so foreground bottle / batter / wheel pop crisply!
      const vig = ctx.createRadialGradient(ix + iw * 0.5, iy + ih * 0.48, 60, ix + iw * 0.5, iy + ih * 0.5, iw * 0.68);
      vig.addColorStop(0, "rgba(8, 13, 26, 0.14)");
      vig.addColorStop(1, "rgba(5, 9, 20, 0.58)");
      ctx.fillStyle = vig;
      ctx.fillRect(ix, iy, iw, ih);
    } else {
      ctx.fillStyle = FX.fade(ctx, 0, iy, 0, iy + ih, ["#13203b", "#1e293b", "#0f172a"]);
      ctx.fillRect(ix, iy, iw, ih);
    }

    let promptText = "TAP / SPACE to Play!";

    if (kind === "bottle_flip" || kind === "bottle") {
      // 1. WATER BOTTLE FLIP — Thick-inked Retro-Modern Comic Sports Bottle over painted dugout bench!
      promptText = (ui && ui.touchEnabled ? "TAP GO" : "SPACE / CLICK") + " in Gold to Land the Flip → +6% BARREL ZONE!";

      const benchY = iy + 196;
      // Bold comic foreground wooden bench ledge anchoring the bottle landing spot
      FX.box(ctx, ix + 56, benchY, iw - 112, 20, 6);
      FX.ink(ctx, FX.fade(ctx, 0, benchY, 0, benchY + 20, ["#c98548", "#8f5524"]), 2.6, INK);
      ctx.strokeStyle = "rgba(255, 240, 200, 0.35)"; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.moveTo(ix + 64, benchY + 4); ctx.lineTo(ix + iw - 64, benchY + 4); ctx.stroke();

      // Target landing pad on bench
      FX.glow(ctx, 480, benchY + 4, 42, "#fde047", 0.36 * pulse);
      FX.disc(ctx, 480, benchY + 4, 34, 7.5);
      ctx.strokeStyle = "#fde047"; ctx.lineWidth = 2.4; ctx.stroke();

      const rawBY = dg.bottleY || 0;
      const liftPx = rawBY > 2.5 ? rawBY : rawBY * 128;
      const rot = dg.bottleRot || 0;
      const bx = 480;
      const by = benchY - 34 - liftPx;
      const shScale = FX.clamp(1 - liftPx / 190, 0.35, 1);
      FX.shadow(ctx, bx, benchY + 4, 24 * shScale, 6 * shScale, 0.44 * shScale);

      // Chunky cel-shaded Retro-Modern comic sports bottle (#080d1a thick ink, icy-cyan body, live sloshing meniscus, gold bolt wrap!)
      ctx.save();
      ctx.translate(bx, by);
      ctx.rotate(rot);

      // Bottle outer silhouette with heavy comic ink contour
      FX.box(ctx, -18, -20, 36, 54, 10);
      FX.ink(ctx, FX.fade(ctx, -18, 0, 18, 0, ["rgba(224, 247, 255, 0.65)", "rgba(125, 211, 252, 0.42)", "rgba(14, 116, 144, 0.55)"]), 3.0, INK);

      // Live sloshing icy-cyan water meniscus inside lower half
      ctx.save();
      FX.box(ctx, -15, -17, 30, 48, 7);
      ctx.clip();
      const slosh = Math.sin(rot * 1.4 + t * 5) * 6;
      FX.poly(ctx, [-22, 6 + slosh, 22, 6 - slosh, 22, 38, -22, 38]);
      ctx.fillStyle = FX.fade(ctx, 0, 4, 0, 34, ["#38bdf8", "#0284c7", "#0369a1"]);
      ctx.fill();
      ctx.strokeStyle = "#e0f2fe"; ctx.lineWidth = 2.0;
      ctx.beginPath(); ctx.moveTo(-20, 6 + slosh); ctx.lineTo(20, 6 - slosh); ctx.stroke();
      ctx.restore();

      // Championship-gold lightning-bolt sport label wrap
      ctx.fillStyle = "#0f1c38";
      ctx.fillRect(-17.5, -8, 35, 17);
      ctx.strokeStyle = INK; ctx.lineWidth = 2.2;
      ctx.strokeRect(-17.5, -8, 35, 17);
      ctx.fillStyle = "#fde047";
      ctx.fillRect(-17.5, -8, 35, 3);
      ctx.fillRect(-17.5, 6, 35, 3);
      // Lightning bolt emblem
      FX.poly(ctx, [2, -6, -5, 1, 0, 1, -3, 7, 6, -1, 1, -1]);
      FX.ink(ctx, "#fde047", 1.2, INK);

      // Ribbed grip neck & chunky navy/cyan pop-top sports cap
      FX.poly(ctx, [-14, -20, -8, -30, 8, -30, 14, -20]);
      FX.ink(ctx, "rgba(224, 242, 254, 0.72)", 2.6, INK);
      FX.box(ctx, -10, -39, 20, 10, 3);
      FX.ink(ctx, "#00e5ff", 2.6, INK);
      FX.box(ctx, -5, -45, 10, 7, 2.5);
      FX.ink(ctx, "#fde047", 2.2, INK);

      // Crisp comic white specular highlight streak
      ctx.strokeStyle = "rgba(255, 255, 255, 0.88)"; ctx.lineWidth = 3.0;
      ctx.beginPath(); ctx.moveTo(-11, -14); ctx.lineTo(-11, 24); ctx.stroke();
      ctx.restore();

      // Sweeping timing meter with glowing emerald/gold LAND ZONE (0.40..0.62)
      const mw = 400, mx = 480 - mw * 0.5, my = iy + 240, mh = 18;
      FX.box(ctx, mx, my, mw, mh, 9);
      FX.ink(ctx, "rgba(8, 13, 26, 0.92)", 2.0, "rgba(255,255,255,0.30)");
      const lzX = mx + mw * 0.40, lzW = mw * 0.22;
      FX.glow(ctx, lzX + lzW * 0.5, my + mh * 0.5, lzW * 0.7, "#fde047", 0.36 * pulse);
      FX.box(ctx, lzX, my - 2, lzW, mh + 4, 6);
      ctx.fillStyle = FX.fade(ctx, lzX, my, lzX + lzW, my, ["#69f0ae", "#fde047", "#69f0ae"]);
      ctx.fill();
      FX.text(ctx, "LAND ZONE", lzX + lzW * 0.5, my + mh * 0.5 + 0.5, { size: 9, weight: 900, font: FONT, color: INK });

      const mPos = FX.clamp(dg.meterPos !== undefined ? dg.meterPos : (dg.cursor !== undefined ? dg.cursor : (dg.meter || 0.5)), 0, 1);
      const nx = mx + mw * mPos;
      FX.box(ctx, nx - 4.5, my - 5, 9, mh + 10, 4);
      FX.ink(ctx, "#ffffff", 2.0, INK);

    } else if (kind === "bubblegum" || kind === "gum") {
      // 2. BUBBLEGUM BLOW — Retro-Modern Comic Batter Busts (gum_batter_blow & gum_batter_splat)!
      promptText = (ui && ui.touchEnabled ? "HOLD BLOW" : "HOLD SPACE / F / CLICK") + " — Release in Gold → +8% POWER!";
      const bSize = FX.clamp(dg.bubbleSize || 0, 0, 1.15);
      const popped = Boolean(dg.popped);
      const gumImg = getMinigameAsset(popped ? "gum_batter_splat" : "gum_batter_blow");

      if (gumImg) {
        const gH = 266;
        const gW = gH * (gumImg.naturalWidth / Math.max(1, gumImg.naturalHeight));
        const gx = ix + 48;
        const gy = iy + ih - gH + 8;
        const inflateLean = (!popped && !calm) ? (bSize * -4) : 0;
        ctx.drawImage(gumImg, gx + inflateLean, gy, gW, gH);

        if (popped) {
          // Comic "SPLAT!" starburst badge right beside the splattered face!
          const sx = gx + gW * 0.88, sy = gy + gH * 0.34;
          ctx.save();
          ctx.translate(sx, sy);
          const pts = [];
          for (let k = 0; k < 20; k++) {
            const a = (k / 20) * FX.TAU;
            const r = k % 2 === 0 ? 44 : 28;
            pts.push(Math.cos(a) * r, Math.sin(a) * r * 0.68);
          }
          FX.poly(ctx, pts);
          FX.ink(ctx, "#ff4081", 2.6, INK);
          FX.text(ctx, "SPLAT!", 0, 1, { size: 15, weight: 900, font: FONT, color: "#fff0f6", line: INK, width: 2.6 });
          ctx.restore();
        } else {
          // Anchor live glossy comic pink bubble directly to batter's puckered lips (x=0.69*w, y=0.32*h)!
          const lipX = gx + inflateLean + gW * 0.69;
          const lipY = gy + gH * 0.32;
          const wobX = (!calm && bSize >= 0.82) ? Math.sin(t * 48) * (bSize - 0.78) * 16 : 0;
          const wobY = (!calm && bSize >= 0.82) ? Math.cos(t * 53) * (bSize - 0.78) * 14 : 0;
          const br = 8 + bSize * 72;
          const bx = lipX + br * 0.84 + wobX;
          const by = lipY + 2 + wobY;

          if (bSize >= 0.70) FX.glow(ctx, bx, by, br * 1.28, bSize > 0.95 ? "#ff5252" : "#fde047", 0.38 * pulse);
          const bubGrad = ctx.createRadialGradient(bx - br * 0.32, by - br * 0.32, br * 0.08, bx, by, br);
          bubGrad.addColorStop(0, "rgba(255, 240, 248, 0.96)");
          bubGrad.addColorStop(0.42, "rgba(255, 128, 171, 0.88)");
          bubGrad.addColorStop(0.86, "rgba(236, 64, 122, 0.92)");
          bubGrad.addColorStop(1, "rgba(173, 20, 87, 0.96)");
          FX.disc(ctx, bx, by, br);
          ctx.fillStyle = bubGrad; ctx.fill();
          ctx.strokeStyle = bSize > 0.95 ? "#ff5252" : INK;
          ctx.lineWidth = bSize > 0.85 ? 3.2 : 2.6;
          ctx.stroke();
          // Comic specular highlight & glint star
          ctx.strokeStyle = "rgba(255,255,255,0.90)";
          ctx.lineWidth = Math.max(2.2, br * 0.09);
          ctx.beginPath(); ctx.arc(bx, by, br * 0.68, -2.5, -1.5); ctx.stroke();
          if (br > 24 && FX.comicStar) FX.comicStar(ctx, bx - br * 0.44, by - br * 0.44, Math.min(11, br * 0.16), "#ffffff");
        }
      } else {
        // Node / preload clean fallback
        const fx = 344, fy = iy + 150;
        FX.disc(ctx, fx, fy, 42); FX.ink(ctx, "#e2b591", 2.4, INK);
        if (!popped) {
          FX.disc(ctx, fx + 34 + bSize * 30, fy + 16, 10 + bSize * 56);
          FX.ink(ctx, "#ff80ab", 2.4, INK);
        }
      }

      // Right-Side Radial Sweet-Zone Gauge framed in a crisp navy dial backing
      const gx = 612, gy = iy + 148, gr = 68;
      FX.disc(ctx, gx, gy, gr + 16);
      FX.ink(ctx, "rgba(8, 13, 26, 0.86)", 2.4, "rgba(148, 197, 255, 0.42)");
      const startA = Math.PI * 0.78;
      const sweepA = Math.PI * 1.44;
      ctx.strokeStyle = "rgba(255,255,255,0.14)"; ctx.lineWidth = 14;
      ctx.beginPath(); ctx.arc(gx, gy, gr, startA, startA + sweepA); ctx.stroke();
      ctx.strokeStyle = "#00b8d4"; ctx.lineWidth = 12;
      ctx.beginPath(); ctx.arc(gx, gy, gr, startA, startA + sweepA * 0.70); ctx.stroke();
      ctx.strokeStyle = "#fde047"; ctx.lineWidth = 15;
      ctx.beginPath(); ctx.arc(gx, gy, gr, startA + sweepA * 0.70, startA + sweepA * 0.96); ctx.stroke();
      ctx.strokeStyle = "#ff5252"; ctx.lineWidth = 15;
      ctx.beginPath(); ctx.arc(gx, gy, gr, startA + sweepA * 0.96, startA + sweepA); ctx.stroke();

      const needleA = startA + sweepA * FX.clamp(bSize, 0, 1);
      ctx.strokeStyle = "#ffffff"; ctx.lineWidth = 3.8;
      ctx.beginPath();
      ctx.moveTo(gx, gy);
      ctx.lineTo(gx + Math.cos(needleA) * (gr - 6), gy + Math.sin(needleA) * (gr - 6));
      ctx.stroke();
      FX.disc(ctx, gx, gy, 7.5); FX.ink(ctx, "#fde047", 2.0, INK);

      const inSweet = !popped && bSize >= 0.70 && bSize <= 0.96;
      FX.text(ctx, popped ? "POP!" : `${Math.round(bSize * 100)}%`, gx, gy + 34, {
        size: 20, weight: 900, font: FONT, color: popped ? "#ff5252" : (inSweet ? "#fde047" : "#80f5ff"), line: INK, width: 2.5
      });
      FX.text(ctx, popped ? "TOO BIG!" : (inSweet ? "MAX POWER!" : "70–96% GOLD"), gx, gy + 54, {
        size: 9.8, weight: 900, font: FONT, color: popped ? "#ff8a80" : (inSweet ? "#69f0ae" : "#cbd5e1")
      });

    } else {
      // 3. DUGOUT PRIZE WHEEL — Riveted Navy & Brushed-Gold Arcade Marquee Bezel + Incandescent Bulbs + Halftone Depth!
      promptText = (ui && ui.touchEnabled ? "TAP GO" : "SPACE / CLICK") + " to Spin for Next-Inning Buff!";
      const wx = 480, wy = iy + 144, wr = 104;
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

      FX.glow(ctx, wx, wy, wr * 1.38, "#fde047", 0.28 * pulse);
      // Outer deep-navy & brushed-gold riveted arcade marquee bezel
      FX.disc(ctx, wx, wy, wr + 18);
      FX.ink(ctx, FX.fade(ctx, wx - wr, wy - wr, wx + wr, wy + wr, ["#1b2d56", "#0b1326", "#1b2d56"]), 3.4, INK);
      FX.disc(ctx, wx, wy, wr + 16);
      ctx.strokeStyle = "#fde047"; ctx.lineWidth = 2.4; ctx.stroke();
      FX.disc(ctx, wx, wy, wr + 4);
      ctx.strokeStyle = "#00e5ff"; ctx.lineWidth = 1.6; ctx.stroke();

      // 20 glowing incandescent marquee perimeter bulbs
      const bulbs = 20;
      const bulbPhase = calm ? 0 : Math.floor(t * 7);
      for (let bi = 0; bi < bulbs; bi++) {
        const ba = (bi / bulbs) * FX.TAU;
        const bx = wx + Math.cos(ba) * (wr + 10.5);
        const by = wy + Math.sin(ba) * (wr + 10.5);
        const lit = (bi + bulbPhase) % 2 === 0;
        if (lit) FX.glow(ctx, bx, by, 9, "#fde047", 0.55);
        FX.disc(ctx, bx, by, 3.6);
        FX.ink(ctx, lit ? "#fffbeb" : "#9a5a08", 1.2, INK);
      }

      // Rotating data-driven slices with 2.6px comic ink dividers & subtle Ben-Day halftone depth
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
        FX.ink(ctx, col, 2.6, INK);

        // Clipped subtle Ben-Day halftone dot sheen inside each wedge
        if (FX.halftone) {
          ctx.save();
          ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, wr - 2, a0, a1); ctx.closePath();
          ctx.clip();
          const midA = (a0 + a1) * 0.5;
          FX.halftone(ctx, Math.cos(midA) * wr * 0.78, Math.sin(midA) * wr * 0.78, wr * 0.48, "#080d1a", 0.16, 7);
          ctx.restore();
        }

        // Crisp radial slice label
        ctx.save();
        ctx.rotate((a0 + a1) * 0.5);
        FX.text(ctx, String(sl.label || sl.name || "BUFF").toUpperCase(), wr * 0.57, 1, {
          size: 11, weight: 900, font: FONT, color: "#ffffff", line: INK, width: 2.8, fit: wr * 0.70
        });
        ctx.restore();
      }
      // Brass peg pins around perimeter
      for (let p = 0; p < n * 3; p++) {
        const pa = (p / (n * 3)) * FX.TAU;
        FX.disc(ctx, Math.cos(pa) * (wr - 4), Math.sin(pa) * (wr - 4), 3.6);
        FX.ink(ctx, "#fffbeb", 1.4, INK);
      }
      ctx.restore();

      // Brushed-gold baseball hub crest
      FX.disc(ctx, wx, wy, 23);
      FX.ink(ctx, FX.fade(ctx, wx, wy - 23, wx, wy + 23, ["#fffbeb", "#fde047", "#b45309"]), 2.8, INK);
      FX.disc(ctx, wx, wy, 15);
      FX.ink(ctx, "#f8fafc", 1.6, INK);
      ctx.strokeStyle = "#dc2626"; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.arc(wx - 11, wy, 10, -0.75, 0.75); ctx.stroke();
      ctx.beginPath(); ctx.arc(wx + 11, wy, 10, Math.PI - 0.75, Math.PI + 0.75); ctx.stroke();

      // Chunky 12-o'clock red & championship-gold comic clapper
      FX.poly(ctx, [wx - 15, wy - wr - 22, wx + 15, wy - wr - 22, wx + 11, wy - wr - 10, wx, wy - wr + 12, wx - 11, wy - wr - 10]);
      FX.ink(ctx, FX.fade(ctx, wx, wy - wr - 22, wx, wy - wr + 12, ["#ef4444", "#b91c1c"]), 2.6, INK);
      FX.disc(ctx, wx, wy - wr - 14, 4.5);
      FX.ink(ctx, "#fde047", 1.4, INK);
    }
    ctx.restore();

    // Crisp viewport border frame
    chamferBox(ctx, ix, iy, iw, ih, 10);
    ctx.strokeStyle = INK; ctx.lineWidth = 2.6; ctx.stroke();
    ctx.strokeStyle = "rgba(253, 224, 71, 0.36)"; ctx.lineWidth = 1.2; ctx.stroke();

    // Bottom prompt pill
    chamferBox(ctx, ix, cy + ch - 48, iw, 34, 9);
    FX.ink(ctx, "rgba(11, 18, 36, 0.94)", 1.6, "rgba(253, 224, 71, 0.48)");
    FX.text(ctx, promptText, cx + cw * 0.5, cy + ch - 30.5, {
      size: 12.2, weight: 900, font: FONT, color: "#ffe082", fit: iw - 24
    });

    // Celebratory or Comic Result Banner (chamfered drawRetroPanel!) when dg.stage === "done"!
    if (dg.stage === "done") {
      const won = Boolean(dg.won || dg.buff || (dg.resultBuff && dg.resultBuff.type));
      const resText = dg.resultText
        || (won
          ? ("⚡ UNLOCKED: " + String((dg.buff && (dg.buff.label || dg.buff.name)) || (dg.resultBuff && dg.resultBuff.label) || "INNING BUFF!").toUpperCase())
          : (dg.popped ? "POPPED ALL OVER YOUR FACE!" : "SO CLOSE! BETTER LUCK NEXT INNING!"));
      const rimCol = won ? "#69f0ae" : "#ff80ab";
      FX.glow(ctx, cx + cw * 0.5, iy + ih * 0.5, 160, won ? "#fde047" : "#ff4081", 0.38);
      drawRetroPanel(ctx, cx + 40, iy + ih * 0.5 - 40, cw - 80, 80, { cut: 14, accent: rimCol, subAccent: won ? PAL.goldBright : "#ff4081", corners: true, alpha: 0.97 });
      FX.text(ctx, resText, cx + cw * 0.5, iy + ih * 0.5 - 7, {
        size: 19.5, weight: 900, font: FONT, color: won ? "#fde047" : "#ffb3d1", line: INK, width: 3.5, fit: cw - 116
      });
      FX.text(ctx, won ? "ACTIVE FOR THE NEXT INNING!" : "HEADING BACK TO THE FIELD…", cx + cw * 0.5, iy + ih * 0.5 + 21, {
        size: 11.5, weight: 900, font: FONT, color: "#e2e8f0"
      });
    }
    ctx.restore();
  }

  /** Interactive Team & 9-Player Roster Customizer Studio Screen (`s._customizer || ui.screen === "customizer"`). */
  function drawCustomizer(ctx, s, ui, t) {
    const D = getData();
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

    // 1. Live Animated Batter Showcase Stage + Large 86x86 Nano Banana Portrait Card!
    const stageY = cy + 54, stageH = 136;
    FX.box(ctx, rx, stageY, rw, stageH, 14);
    FX.ink(ctx, FX.fade(ctx, rx, stageY, rx, stageY + stageH, ["#0c1a36", "#13294b", "#0b1426"]), 1.6, youColors[3] || "rgba(96,165,250,0.5)");
    FX.glow(ctx, rx + 82, stageY + 86, 74, youColors[0], 0.34);
    // Floor platform disc
    FX.disc(ctx, rx + 82, stageY + 122, 50, 9.5);
    ctx.fillStyle = "rgba(255,255,255,0.08)"; ctx.fill();

    // Live 1.16x animated custom batter (clipped safely inside stage box)
    const pCycle = (t * 0.42) % 1;
    const pSwing = FX.view.calm ? -1 : (pCycle > 0.72 ? (pCycle - 0.72) / 0.22 : -1);
    const pLoad = FX.view.calm ? 0 : (pCycle > 0.50 && pCycle <= 0.72 ? (pCycle - 0.50) / 0.22 : 0);
    ctx.save();
    FX.box(ctx, rx + 2, stageY + 2, rw - 4, stageH - 4, 12);
    ctx.clip();
    ctx.translate(rx + 80, stageY + 120);
    ctx.scale(1.16, 1.16);
    drawBatter(ctx, 0, 0, {
      colors: youColors,
      side: "you",
      spriteH: 98,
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

    // Player Nameplate & OVR Shield (center column inside stage)
    const ovr = computeOVR(player);
    FX.text(ctx, `ORDER #${custIdx + 1} · ${String(player.pos || "DH").toUpperCase()}`, rx + 162, stageY + 22, {
      size: 10, weight: 900, font: FONT, align: "left", color: "#93c5fd"
    });
    FX.text(ctx, String(player.name || "SLUGGER").toUpperCase(), rx + 162, stageY + 46, {
      size: 16.5, weight: 900, font: FONT, align: "left", color: "#ffffff", line: INK, width: 2.8, fit: 144
    });
    FX.text(ctx, `#${player.num !== undefined ? player.num : 7} · ${String(app.stance).toUpperCase()}`, rx + 162, stageY + 67, {
      size: 10, weight: 800, font: FONT, align: "left", color: "#cbd5e1", fit: 144
    });
    // OVR Shield badge
    FX.box(ctx, rx + 162, stageY + 82, 86, 38, 9);
    FX.ink(ctx, "rgba(7, 13, 26, 0.90)", 1.8, "#ffd54f");
    FX.text(ctx, "OVR", rx + 183, stageY + 101.5, { size: 10.5, weight: 900, font: FONT, color: "#94a3b8" });
    FX.text(ctx, String(ovr), rx + 222, stageY + 101.5, { size: 20, weight: 900, font: FONT, color: "#ffd54f" });

    // Large 86x86 Nano Banana Portrait Card cleanly framed on right side of Showcase Stage!
    const custPid = getPortraitId(player, "b");
    drawPlayerPortrait(ctx, custPid, rx + rw - 54, stageY + 68, 86, PAL.goldBright, player, youColors);

    // Helper for crisp `< VALUE >` cycler controls
    function drawCycler(x, y, w, label, valText, prevId, nextId, swatchColor, centerId) {
      const h = 25;
      FX.box(ctx, x, y, w, h, 7);
      FX.ink(ctx, "rgba(15, 23, 42, 0.86)", 1.1, "rgba(255,255,255,0.16)");
      const lblW = Math.min(58, w * 0.29);
      FX.text(ctx, label, x + 7, y + h * 0.5 + 0.5, { size: 8.6, weight: 900, font: FONT, align: "left", color: "#94a3b8" });
      const bW = 22;
      const pX = x + lblW;
      const nX = x + w - bW - 3;
      drawButton(ctx, { id: prevId, x: pX, y: y + 2.5, w: bW, h: h - 5, label: "◀", style: "glass", hover: hover === prevId, radius: 5, fontSize: 9.5 });
      drawButton(ctx, { id: nextId, x: nX, y: y + 2.5, w: bW, h: h - 5, label: "▶", style: "glass", hover: hover === nextId, radius: 5, fontSize: 9.5 });
      const midX = pX + bW + 3;
      const midW = nX - midX - 3;
      if (centerId) {
        buttons.push({ id: centerId, x: midX, y: y + 2, w: midW, h: h - 4 });
        FX.box(ctx, midX, y + 2.5, midW, h - 5, 5);
        FX.ink(ctx, hover === centerId ? "rgba(56, 189, 248, 0.22)" : "rgba(255,255,255,0.06)", 1, hover === centerId ? "#38bdf8" : "rgba(255,255,255,0.15)");
      }
      if (swatchColor) {
        FX.disc(ctx, midX + 10, y + h * 0.5, 5.8);
        FX.ink(ctx, swatchColor, 1.2, "#ffffff");
        FX.text(ctx, valText, midX + midW * 0.5 + 7, y + h * 0.5 + 0.5, { size: 9.8, weight: 900, font: FONT, color: "#f8fafc", fit: midW - 20 });
      } else {
        FX.text(ctx, valText, midX + midW * 0.5, y + h * 0.5 + 0.5, { size: 9.8, weight: 900, font: FONT, color: "#f8fafc", fit: midW - 6 });
      }
    }

    // 2. Identity & Appearance Cyclers (Name, Number, Skin, Hair Style, Facial Hair, Eyewear, Bling/Jewelry, Stance)
    const cy1 = stageY + stageH + 6;
    const halfW = (rw - 8) * 0.5;
    drawCycler(rx, cy1, rw, "NAME", `${String(player.name || "SLUGGER").toUpperCase()}  ✎`, "cust_name_prev", "cust_name_next", null, "cust_name_edit");

    const cy2 = cy1 + 28;
    const skinIdx = Number.isFinite(Number(app.skin)) ? (Number(app.skin) | 0) : 1;
    drawCycler(rx, cy2, halfW, "NUMBER", `#${player.num !== undefined ? player.num : 7}`, "cust_num_prev", "cust_num_next");
    drawCycler(rx + halfW + 8, cy2, halfW, "SKIN", `TONE ${skinIdx + 1}`, "cust_skin_prev", "cust_skin_next", skinTones[skinIdx % skinTones.length]);

    const cy3 = cy2 + 28;
    const hairStyleLabels = { fade: "FADE", dreads: "DREADS", flow: "FLOW", braids: "BRAIDS", curls: "CURLS", spiky: "SPIKY", pompadour: "POMP", buzz: "BUZZ", surfer: "SURFER" };
    const facialLabels = { none: "CLEAN", goatee: "GOATEE", mustache: "STACHE", beard: "BEARD" };
    drawCycler(rx, cy3, halfW, "HAIR", hairStyleLabels[app.hairStyle] || String(app.hairStyle || "FADE").toUpperCase(), "cust_hairstyle_prev", "cust_hairstyle_next");
    drawCycler(rx + halfW + 8, cy3, halfW, "FACIAL", facialLabels[app.facialHair] || String(app.facialHair || "NONE").toUpperCase(), "cust_hair_prev", "cust_hair_next");

    const cy4 = cy3 + 28;
    const eyeLabels = { none: "NONE", shades: "SHADES", cyan_shades: "CYAN SHDS", aviators: "AVIATORS", gold_visor: "GOLD VISOR", round_shades: "ROUND", rose_shades: "ROSE SHDS", amber_glasses: "AMBER GLS", clear_glasses: "GLASSES", eyeblack: "EYE-BLACK" };
    const blingLabels = { none: "NONE", gold_chain: "GOLD CHAIN", iced_chain: "ICED CHAIN", rope_chain: "ROPE CHAIN", studs_chain: "STUDS+CHN" };
    drawCycler(rx, cy4, halfW, "EYES", eyeLabels[app.eyewear] || String(app.eyewear || "NONE").toUpperCase(), "cust_eye_prev", "cust_eye_next");
    drawCycler(rx + halfW + 8, cy4, halfW, "BLING", blingLabels[app.jewelry] || String(app.jewelry || "NONE").toUpperCase(), "cust_jewelry_prev", "cust_jewelry_next");

    const cy5 = cy4 + 28;
    drawCycler(rx, cy5, rw, "STANCE", String(app.stance || "balanced").toUpperCase(), "cust_stance_prev", "cust_stance_next");

    // 3. Compact Baseball 9 Attribute Bars (CON, PWR, EYE, SPD) with - / + Buttons!
    const statY = cy5 + 31;
    const statSpecs = [
      { key: "contact", label: "CON", colors: ["#7dd3fc", "#0284c7"] },
      { key: "power",   label: "PWR", colors: ["#fdba74", "#ea580c"] },
      { key: "eye",     label: "EYE", colors: ["#fde047", "#ca8a04"] },
      { key: "speed",   label: "SPD", colors: ["#86efac", "#16a34a"] }
    ];
    for (let i = 0; i < statSpecs.length; i++) {
      const sp = statSpecs[i];
      const sy = statY + i * 24;
      const val = FX.clamp(
        player[sp.key] !== undefined ? player[sp.key] : ((player.stats && player.stats[sp.key]) || 75),
        0, 99
      );
      FX.text(ctx, sp.label, rx + 4, sy + 10.5, { size: 10.5, weight: 900, font: FONT, align: "left", color: sp.colors[0] });
      FX.bar(ctx, rx + 42, sy + 3.5, rw - 150, 13, val / 99, sp.colors);
      FX.text(ctx, String(Math.round(val)), rx + rw - 84, sy + 10.5, { size: 12, weight: 900, font: FONT, color: "#ffffff" });
      const mId = `cust_stat_${sp.key}_minus`;
      const pId = `cust_stat_${sp.key}_plus`;
      drawButton(ctx, { id: mId, x: rx + rw - 62, y: sy, w: 27, h: 20, label: "−", style: "glass", hover: hover === mId, radius: 6, fontSize: 12.5 });
      drawButton(ctx, { id: pId, x: rx + rw - 31, y: sy, w: 27, h: 20, label: "+", style: "chipOn", hover: hover === pId, radius: 6, fontSize: 12.5 });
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

    // Curved outfield wall + top HR rail matching curved ballpark bowl
    const wallTopCF = y + h * 0.48;
    const wallH = Math.max(9, Math.round(h * 0.16));
    const curveDrop = Math.max(5, h * 0.14);
    ctx.beginPath();
    ctx.moveTo(x, wallTopCF + curveDrop);
    ctx.quadraticCurveTo(x + w * 0.5, wallTopCF - curveDrop * 0.45, x + w, wallTopCF + curveDrop);
    ctx.lineTo(x + w, y + h);
    ctx.lineTo(x, y + h);
    ctx.closePath();
    ctx.fillStyle = pid === "dome" ? "#16a34a" : (pid === "harbor" ? "#207244" : (pid === "sandlot" ? "#4b8e36" : "#2f8537"));
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(x, wallTopCF + curveDrop);
    ctx.quadraticCurveTo(x + w * 0.5, wallTopCF - curveDrop * 0.45, x + w, wallTopCF + curveDrop);
    ctx.lineTo(x + w, wallTopCF + curveDrop + wallH);
    ctx.quadraticCurveTo(x + w * 0.5, wallTopCF - curveDrop * 0.45 + wallH, x, wallTopCF + curveDrop + wallH);
    ctx.closePath();
    ctx.fillStyle = park.wallColor || "#14532d";
    ctx.fill();
    ctx.strokeStyle = pid === "dome" ? "#e879f9" : "#ffe033";
    ctx.lineWidth = 2.0;
    ctx.beginPath();
    ctx.moveTo(x, wallTopCF + curveDrop);
    ctx.quadraticCurveTo(x + w * 0.5, wallTopCF - curveDrop * 0.45, x + w, wallTopCF + curveDrop);
    ctx.stroke();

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
    const hasCover = Boolean(ASSETS && ASSETS.coverReady && ASSETS.cover);

    if (hasCover) {
      // Frame the Hybrid 16:9 Cover Artwork cleanly in the upper hero stage (y = 0..388)
      // so the ENTIRE "SLUG CITY" varsity logo + blazing bat-and-ball shine 100% unobstructed!
      const img = ASSETS.cover;
      const iw = img.naturalWidth || 960;
      const ih = img.naturalHeight || 540;
      const heroH = 396;
      const dw = heroH * (iw / ih);
      const dx = 480 - dw * 0.5;
      const dy = v.y;

      ctx.save();
      // Matching dusk twilight-navy full-screen canvas base
      const bg = ctx.createLinearGradient(0, v.y, 0, v.y + v.h);
      bg.addColorStop(0, "#091124");
      bg.addColorStop(0.45, "#15213e");
      bg.addColorStop(0.70, "#0a1226");
      bg.addColorStop(1, "#060a16");
      ctx.fillStyle = bg;
      ctx.fillRect(v.x, v.y, v.w, v.h);

      // Subtle blurred/dimmed wide bleed behind hero so side margins feel seamless on ultrawide screens
      ctx.save();
      ctx.globalAlpha = 0.28;
      const wideScale = v.w / iw;
      ctx.drawImage(img, v.x, v.y - 30, v.w, ih * wideScale);
      ctx.restore();

      // Primary crisp 16:9 Hybrid artwork centered in top hero band
      ctx.drawImage(img, dx, dy, dw, heroH);

      // Seamless soft edge feather on left & right of hero banner
      const leftFade = ctx.createLinearGradient(dx - 6, 0, dx + 56, 0);
      leftFade.addColorStop(0, "#0b142a");
      leftFade.addColorStop(1, "rgba(11, 20, 42, 0)");
      ctx.fillStyle = leftFade;
      ctx.fillRect(dx - 6, dy, 62, heroH);

      const rightFade = ctx.createLinearGradient(dx + dw - 56, 0, dx + dw + 6, 0);
      rightFade.addColorStop(0, "rgba(11, 20, 42, 0)");
      rightFade.addColorStop(1, "#0b142a");
      ctx.fillStyle = rightFade;
      ctx.fillRect(dx + dw - 56, dy, 62, heroH);

      // Subtle animated floodlight glow & comic star glints over cover art
      if (!FX.view.calm) {
        const pulse = 0.65 + 0.35 * Math.sin(t * 2.8);
        FX.glow(ctx, dx + dw * 0.11, dy + 62, 110, "#fde047", 0.14 * pulse);
        FX.glow(ctx, dx + dw * 0.89, dy + 62, 110, "#fde047", 0.14 * pulse);
        FX.glow(ctx, dx + dw * 0.63, dy + 270, 90, "#38bdf8", 0.15 * (0.6 + 0.4 * Math.sin(t * 5.2)));
        if (FX.comicStar) {
          FX.comicStar(ctx, dx + dw * 0.35, dy + 86, 5.5 * (0.8 + 0.25 * Math.sin(t * 4.2)), "#fffbeb");
          FX.comicStar(ctx, dx + dw * 0.66, dy + 78, 5.0 * (0.8 + 0.25 * Math.cos(t * 3.7)), "#38bdf8");
          FX.comicStar(ctx, dx + dw * 0.72, dy + 245, 5.5 * (0.75 + 0.3 * Math.sin(t * 6.0)), "#fde047");
        }
      }

      // Smooth bottom transition into CTA dock starting cleanly BELOW the blazing bat/ball
      const scrim = ctx.createLinearGradient(0, 344, 0, v.y + v.h);
      scrim.addColorStop(0, "rgba(8, 13, 26, 0.0)");
      scrim.addColorStop(0.22, "rgba(8, 13, 26, 0.86)");
      scrim.addColorStop(0.50, "rgba(8, 13, 26, 0.96)");
      scrim.addColorStop(1, "rgba(6, 10, 22, 0.99)");
      ctx.fillStyle = scrim;
      ctx.fillRect(v.x, 344, v.w, v.y + v.h - 344);
      ctx.restore();
    } else {
      ctx.fillStyle = "rgba(7, 11, 26, 0.62)";
      ctx.fillRect(v.x, v.y, v.w, v.h);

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

      FX.glow(ctx, 480, 178, 320, "#ffd54f", 0.24);
      FX.glow(ctx, 480, 228, 220, "#00e5ff", 0.12);
      FX.text(ctx, "SLUG", 480, 140, { size: 72, weight: 900, font: FONT, color: "#fff5d6", line: INK, width: 11 });
      FX.text(ctx, "CITY", 480, 220, { size: 92, weight: 900, font: FONT, color: "#7a3b00", line: INK, width: 14 });
      FX.text(ctx, "CITY", 480, 214, {
        size: 92, weight: 900, font: FONT,
        color: FX.fade(ctx, 480, 174, 480, 254, ["#fff9c4", "#ffd54f", "#ff9100"]),
        line: INK, width: 12
      });
    }

    // Row 1: 3 Primary Arcade CTA Buttons (y = 392, h = 54 — cleanly below cover logo & bat!)
    const r1W = 218, r1H = 54, r1Gap = 14;
    const r1StartX = 480 - (r1W * 3 + r1Gap * 2) * 0.5;
    drawButton(ctx, {
      id: "open_setup",
      x: r1StartX, y: 392, w: r1W, h: r1H,
      label: "PLAY BALL",
      sub: "1P · 2P Versus · Parks",
      style: "gold",
      hover: hover === "open_setup",
      radius: 15, fontSize: 18
    });
    drawButton(ctx, {
      id: "open_league",
      x: r1StartX + r1W + r1Gap, y: 392, w: r1W, h: r1H,
      label: "DIAMOND LEAGUE",
      sub: "Rookie → Legend · Shop",
      style: "primary",
      hover: hover === "open_league",
      radius: 15, fontSize: 16
    });
    drawButton(ctx, {
      id: "play_derby",
      x: r1StartX + (r1W + r1Gap) * 2, y: 392, w: r1W, h: r1H,
      label: "HR DERBY",
      sub: "10 Outs · Fireball 2×",
      style: "power",
      hover: hover === "play_derby",
      radius: 15, fontSize: 17.5
    });

    // Row 2: 2 Secondary Arcade Buttons (y = 456, h = 44)
    const r2W = 250, r2H = 44, r2Gap = 16;
    const r2StartX = 480 - (r2W * 2 + r2Gap) * 0.5;
    drawButton(ctx, {
      id: "play_bp",
      x: r2StartX, y: 456, w: r2W, h: r2H,
      label: "BATTING PRACTICE",
      sub: "Pick Pitches · Barrels",
      style: "secondary",
      hover: hover === "play_bp",
      radius: 13, fontSize: 14.5
    });
    drawButton(ctx, {
      id: "open_customizer",
      x: r2StartX + r2W + r2Gap, y: 456, w: r2W, h: r2H,
      label: "ROSTER / CUSTOM",
      sub: "Team, Bats & Looks",
      style: "glass",
      hover: hover === "open_customizer",
      radius: 13, fontSize: 14.5
    });

    // Compact Lifetime Career Stats Ribbon (y = 510, h = 50)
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

    const rx = 174, ry = 510, rw = 612, rh = 50;
    FX.box(ctx, rx, ry, rw, rh, 12);
    FX.ink(ctx, "rgba(8, 14, 28, 0.90)", 1.4, "rgba(56, 189, 248, 0.28)");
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
        ctx.beginPath(); ctx.moveTo(rx + colW * i, ry + 8); ctx.lineTo(rx + colW * i, ry + rh - 8); ctx.stroke();
      }
      FX.text(ctx, careerCols[i][0], cx, ry + 15, { size: 9, weight: 900, font: FONT, color: "#94a3b8" });
      FX.text(ctx, careerCols[i][1], cx, ry + 34, { size: 14.5, weight: 900, font: FONT, color: careerCols[i][2], fit: colW - 10 });
    }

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
    drawRetroPanel(ctx, px, py, pw, ph, { cut: 18, accent: "#fde047", subAccent: "#38bdf8" });

    // Header Bar
    FX.box(ctx, px + 8, py + 8, pw - 16, 42, 12);
    ctx.fillStyle = FX.fade(ctx, px, py + 8, px + pw, py + 8, ["#0f1b38", "#0f3d56", "#0b142a"]);
    ctx.fill();

    // Official SC Hybrid Brand Crest on left of header
    drawBrandCrest(ctx, px + 34, py + 29, 17, t);

    // Tier & Season Pill
    const tierCol = lg.tierIdx === 2 ? "#ffd54f" : (lg.tierIdx === 1 ? "#38bdf8" : "#69f0ae");
    FX.box(ctx, px + 58, py + 15, 276, 28, 14);
    FX.ink(ctx, "rgba(6, 16, 30, 0.88)", 1.3, tierCol);
    FX.text(ctx, `💎 ${String(tier.name || "ROOKIE LEAGUE").toUpperCase()} · S${lg.seasonNum || 1}`, px + 196, py + 29.5, {
      size: 12, weight: 900, font: FONT, color: tierCol, fit: 256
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

  /** Renders razor-sharp live vector home plate, batter's box chalk & pitching rubber above cached park so 2.06x zoom never blurs! */
  function drawCrispPlateAndChalk(ctx) {
    ctx.save();
    // Crisp batter's boxes & catcher's box chalk lines
    ctx.strokeStyle = "rgba(255, 254, 248, 0.92)";
    ctx.lineWidth = 2.0;
    ctx.strokeRect(PLATE.x - 66, PLATE.y - 18, 38, 46);
    ctx.strokeRect(PLATE.x + 28, PLATE.y - 18, 38, 46);
    ctx.strokeStyle = "rgba(255, 254, 248, 0.46)";
    ctx.lineWidth = 1.4;
    ctx.strokeRect(PLATE.x - 24, PLATE.y + 24, 48, 32);

    // Crisp 3D extruded Home Plate pentagon
    FX.poly(ctx, [
      PLATE.x - 13, PLATE.y + 4,
      PLATE.x, PLATE.y + 11,
      PLATE.x + 13, PLATE.y + 4,
      PLATE.x + 13, PLATE.y + 7.2,
      PLATE.x, PLATE.y + 14.2,
      PLATE.x - 13, PLATE.y + 7.2
    ]);
    FX.ink(ctx, "#94a3b8", 1.3, INK);
    FX.poly(ctx, [
      PLATE.x - 13, PLATE.y - 4,
      PLATE.x + 13, PLATE.y - 4,
      PLATE.x + 13, PLATE.y + 4,
      PLATE.x, PLATE.y + 11,
      PLATE.x - 13, PLATE.y + 4
    ]);
    FX.ink(ctx, "#ffffff", 1.8, INK);

    // Crisp pitching rubber on mound
    FX.box(ctx, MOUND.x - 13, MOUND.y - 2.5, 26, 5.0, 1.5);
    FX.ink(ctx, "#f8fafc", 1.2, INK);
    ctx.restore();
  }

  function drawBackdrop(ctx, s, ui) {
    const v = FX.view;
    const park = getBallpark(s, ui);
    const parkId = park.id || "slug_city";
    const grassBleed = parkId === "dome" ? "#16a34a" : (parkId === "harbor" ? "#207244" : (parkId === "sandlot" ? "#3e7d2e" : "#2f7f35"));
    const skyBleed = park.skyTop || "#090d24";
    // Generous bleed margins ensure 0.84x outfield snap-zoom & 2.06x plate zoom never expose blank edges
    ctx.fillStyle = grassBleed;
    ctx.fillRect(v.x - 360, v.y - 260, v.w + 720, v.h + 520);
    ctx.fillStyle = skyBleed;
    ctx.fillRect(v.x - 360, v.y - 320, v.w + 720, 240 - (v.y - 320));
    const cacheScale = Math.min(2.2, (v.k || 1) * 1.55);
    const parkLayer = FX.layer("park_mlb_v8_" + parkId, 1600, 900, (g) => paintPark(g, park), cacheScale);
    if (parkLayer) {
      ctx.drawImage(parkLayer, -320, -150, 1600, 900);
    }
    drawCrispPlateAndChalk(ctx);
  }

  function render(ctx, view, s, ui) {
    ui = ui || {};
    buttons.length = 0;

    const isCustomizer = Boolean(s._customizer || ui.screen === "customizer");
    const isSetup = ui.screen === "setup";
    const isLeague = ui.screen === "league";
    const isTitle = Boolean(s._title || ui.screen === "title") && !isCustomizer && !isSetup && !isLeague;
    const isIntro = !isTitle && !isCustomizer && !isSetup && !isLeague && s.status !== "gameOver" && s.phase === "intro";
    const isPaused = Boolean(ui.paused) && !isTitle && !isCustomizer && !isSetup && !isLeague && s.status !== "gameOver";

    // v0.8.0 MLB The Show Tight Broadcast Camera Pipeline (aspect-aware for 16:9 desktop & 20:9 Android phones!):
    const aspectBoost = FX.clamp(((FX.view.w || SW) / SW - 1.0) * 0.30, 0, 0.14);
    const plateZoom = 1.94 + aspectBoost; // 2.06x on 20:9 Android, 1.97x on 16:9 desktop
    const activeGameplay = !isTitle && !isCustomizer && !isSetup && !isLeague && s.status !== "gameOver";
    const isOverlayPhase = s.phase === "brawl" || s.phase === "dugoutGame" || s.phase === "handoff";
    if (!activeGameplay || isOverlayPhase) {
      FX.setCamera(1.0, 480, 300, 10);
    } else if (isIntro) {
      if (FX.view.calm) {
        FX.setCamera(plateZoom, 480, 408, 18);
      } else {
        const iDur = Math.max(0.2, s.introDur || 2.4);
        const iFrac = FX.clamp((s.introT || 0) / iDur, 0, 1);
        const easeOut = 1 - Math.pow(1 - iFrac, 2.2);
        FX.setCamera(FX.lerp(1.00, plateZoom, easeOut), 480, FX.lerp(265, 408, easeOut), 22);
      }
    } else if (s.phase === "fieldPlay" && s.fieldPlay) {
      const fp = s.fieldPlay;
      if (fp.stage === "throw" || fp.stage === "throwFlight") {
        const tb = normalizeBaseIdx(fp.queuedBase || fp.throwTargetBase || fp.recommendedBase || 1);
        const tbPos = basePoint(tb);
        const midX = FX.lerp(fp.fx !== undefined ? fp.fx : 480, tbPos[0], 0.5);
        FX.setCamera(0.96, FX.lerp(480, midX, 0.26), 345, 6.5);
      } else {
        const bx = fp.ballX !== undefined ? fp.ballX : (fp.bx !== undefined ? fp.bx : (fp.landX !== undefined ? fp.landX : 480));
        const by = fp.ballY !== undefined ? fp.ballY : (fp.by !== undefined ? fp.by : (fp.landY !== undefined ? fp.landY : 285));
        FX.setCamera(0.90, FX.lerp(480, bx, 0.28), Math.max(275, FX.lerp(310, by, 0.24)), 9.5);
      }
    } else if (s.hitBall && s.hitBall.barreled && !s.hitBall.landed && !FX.view.calm) {
      const b3d = evalHitBall3D(s.hitBall);
      const u = b3d ? b3d.u : 0;
      const bx = b3d ? b3d.gx : 480;
      const by = b3d ? b3d.gy : 460;
      const bz = b3d ? b3d.z : 0;
      const trackX = FX.clamp(FX.lerp(480, bx, 0.72), 180, 780);
      const trackY = FX.clamp(FX.lerp(345, by - bz * 0.42, 0.75), 145, 440);
      if (u < 0.16) {
        // Beat 1: Snappy pull-out from plateZoom to wide stadium view as the rocket explodes off the bat!
        const u1 = u / 0.16;
        const e1 = 1 - (1 - u1) * (1 - u1);
        FX.setCamera(FX.lerp(plateZoom, 0.94, e1), FX.lerp(480, trackX, 0.32 * e1), FX.lerp(408, 325, e1), 16);
      } else if (u <= 0.90) {
        // Beat 2: Smoothly pan & zoom (0.98 -> 1.18) tracking the BARRELED! rocket across the ballpark!
        const u2 = (u - 0.16) / 0.74;
        const e2 = u2 < 0.5 ? 2 * u2 * u2 : 1 - Math.pow(-2 * u2 + 2, 2) / 2;
        FX.setCamera(FX.lerp(0.98, 1.18, e2), trackX, trackY, 11);
      } else {
        // Beat 3: Ease smoothly back toward wide field (1.02) as runners round the bases!
        const u3 = FX.clamp((u - 0.90) / 0.10, 0, 1);
        FX.setCamera(FX.lerp(1.18, 1.02, u3), FX.lerp(trackX, 480, u3), FX.lerp(trackY, 310, u3), 9);
      }
    } else if ((s.defPlay || (s.hitBall && !s.hitBall.isFoul)) && s.phase === "result") {
      const dp = s.defPlay;
      const playT = dp && dp.t !== undefined ? dp.t : (s.hitBall && s.hitBall.t !== undefined ? s.hitBall.t : 0);
      if (playT < 0.44) {
        // Phase A: Smoothly pull out right after contact (0.92x, rate 8.5) to reveal full diamond & outfield trajectory!
        FX.setCamera(0.92, 480, 315, 8.5);
      } else {
        // Phase B: Smoothly pan & zoom (1.04..1.18x) tracking live fielder scoop/dive/throw!
        let actX = 480, actY = 300;
        let isInfieldAction = false;
        if (dp) {
          let activeTh = null;
          if (Array.isArray(dp.throws)) {
            for (let i = 0; i < dp.throws.length; i++) {
              if (dp.throws[i] && dp.throws[i].active && !dp.throws[i].done) { activeTh = dp.throws[i]; break; }
            }
          }
          if (activeTh) {
            actX = FX.lerp(activeTh.x !== undefined ? activeTh.x : activeTh.fromX, activeTh.toX, 0.35);
            actY = FX.lerp(activeTh.y !== undefined ? activeTh.y : activeTh.fromY, activeTh.toY, 0.35);
            isInfieldAction = true;
          } else if (dp.primary) {
            actX = dp.ballX !== undefined && dp.t >= (dp.catchT || 0.65) ? FX.lerp(dp.primary.x, dp.ballX, 0.5) : dp.primary.x;
            actY = dp.ballY !== undefined && dp.t >= (dp.catchT || 0.65) ? FX.lerp(dp.primary.y, dp.ballY, 0.5) : dp.primary.y;
            isInfieldAction = dp.kind === "groundout" || dp.kind === "double_play" || dp.kind === "diving_out" || actY > 275;
          }
        } else if (s.hitBall) {
          const b3d = evalHitBall3D(s.hitBall);
          if (b3d) { actX = b3d.gx; actY = b3d.gy; isInfieldAction = actY > 280; }
        }
        const focusX = FX.clamp(FX.lerp(480, actX, 0.66), 210, 750);
        const focusY = FX.clamp(FX.lerp(300, actY, 0.66), 215, 430);
        const zTarget = isInfieldAction ? 1.16 : 1.06;
        FX.setCamera(zTarget, focusX, focusY, 6.5);
      }
    } else if (s.phase === "pitchSelect") {
      if (ui.touchEnabled) FX.setCamera(1.92 + aspectBoost, 480, 406, 7.5);
      else FX.setCamera(1.84, 480, 404, 7.5);
    } else if (s.phase === "pitchFight" || s.phase === "pitchFlightCpu") {
      FX.setCamera(plateZoom + 0.02, 480, 408, 8.0);
    } else {
      // Active Batting & Pitching MLB The Show Tight Broadcast Focus
      FX.setCamera(plateZoom, 480, 408, 7.5);
    }

    const v = FX.begin(ctx, SW, SH);
    const t = v.t;

    // 1. Cached per-park curved ballpark + Live dynamic stadium atmosphere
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
      if (isPaused) {
        buttons.length = 0;
        drawPauseOverlay(ctx, s, ui, t);
      } else {
        drawTopRightControls(ctx, s, ui);
      }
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
    const wf = (p && p.windupFrac) || 0.40;
    const swingMode = ui.swingMode || s.swingType || s.swingMode || "contact";
    const youColors = getTeamColors(s, ui);
    const oppColors = getOpponentColors(s, ui);
    const batterColors = batTeamIdx === 0 ? youColors : oppColors;
    const pitcherColors = batTeamIdx === 0 ? oppColors : youColors;
    const batterSide = batTeamIdx === 0 ? "you" : "cpu";
    const pitcherSide = batTeamIdx === 0 ? "cpu" : "you";
    const batColors = getBatColors(s, ui);
    const roster = getRoster(s, ui);
    const curBatter = s.currentBatter || (roster && Array.isArray(roster.lineup) && roster.lineup[(s.lineupIdx || 0) % roster.lineup.length]) || null;
    const curPitcher = s.currentPitcher || (roster && roster.pitcher) || null;
    const settleFrac = (s.phase === "idle" && s.batterSetProgress !== undefined)
      ? FX.clamp(s.batterSetProgress, 0, 1)
      : (isIntro ? FX.clamp(((s.introT || 0) / Math.max(0.2, s.introDur || 2.4)) * 1.15, 0, 1) : 1);

    // Full 7-man defense & animated baserunners
    drawDefense(ctx, s, t, ui);
    drawBaserunners(ctx, s, t, ui);

    let pitchTargetScreen = null;

    if (batting || isIntro) {
      drawPitcher(ctx, s.phase === "pitch" ? frac : 0, wf, pitcherColors, s.phase === "pitch", { side: pitcherSide });

      // CRITICAL DRAW-ORDER FIX (Note 2 & 4): Draw Catcher & Umpire BEFORE Strike Zone, PCI, and incoming ball!
      const hasIncomingPitch = Boolean(s.phase === "pitch" && p && frac >= wf);
      const pTgtX = hasIncomingPitch ? (SZ.cx + (p.targetX !== undefined ? p.targetX : ((p.type && p.type.breakX) ? p.type.breakX * 0.55 : 0)) * (SZ.w * 0.5)) : PLATE.x;
      const pTgtY = hasIncomingPitch ? (SZ.cy + (p.targetY !== undefined ? p.targetY : 0) * (SZ.h * 0.5)) : (PLATE.y + 38);
      drawCatcherAndUmpire(ctx, s, pTgtX, pTgtY, hasIncomingPitch, false);

      const showZone = !isIntro && (s.phase === "pitch" || s.phase === "idle" || (s.phase === "result" && !s.defPlay && !s.hitBall && (s.msgT || 0) > 0.35));
      if (showZone) {
        drawStrikeZoneAndPCI(ctx, s, ui, t);
      }

      if (hasIncomingPitch) {
        pitchTargetScreen = drawIncomingPitch(ctx, s, p, frac, wf);
      }

      drawBattedBall(ctx, s, t);

      let swingProg = -1;
      if (s.swingT >= 0 && !isIntro) {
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
        colors: batterColors, side: batterSide, flip: false, swing: swingProg, load: loadProg,
        swingMode, batFlip: isBatFlip, t, settleFrac,
        num: (curBatter && curBatter.num !== undefined) ? curBatter.num : "7",
        appearance: batTeamIdx === 0 ? getAppearance(curBatter) : null,
        batStyle: batColors
      });

    } else {
      const pf = s.pitchFight;
      const cp = s.cpuPitch || s.pitch;
      const fp = s.fieldPlay;
      const pitcherOpts = curPitcher
        ? { side: pitcherSide, appearance: batTeamIdx === 1 ? getAppearance(curPitcher) : null, num: curPitcher.num !== undefined ? curPitcher.num : 34 }
        : { side: pitcherSide, num: 34 };

      const pitcherFielding = s.phase === "fieldPlay" && fp && fp.role === "P";
      if (!pitcherFielding) {
        if (s.phase === "pitchFight" && pf) {
          const pfProg = FX.clamp((pf.t || 0) / Math.max(0.1, pf.dur || 1.1), 0, 1);
          drawPitcher(ctx, pfProg * 0.96, 0.98, pitcherColors, true, pitcherOpts);
        } else if (s.phase === "pitchFlightCpu" && cp) {
          const cpProg = FX.clamp((cp.t || 0) / Math.max(0.15, cp.dur || 0.62), 0, 1);
          drawPitcher(ctx, 0.36 + cpProg * 0.44, 0.40, pitcherColors, true, pitcherOpts);
        } else if (s.phase === "fieldWait") {
          drawPitcher(ctx, FX.clamp((t * 0.9) % 1, 0, 1), 0.40, pitcherColors, true, pitcherOpts);
        } else {
          drawPitcher(ctx, 0, 0.40, pitcherColors, false, pitcherOpts);
        }
      }

      // CRITICAL DRAW-ORDER FIX (Note 2 & 4): Draw Catcher & Umpire BEFORE pitch overlays, Strike Zone & CPU pitch flight!
      const hasCpuPitch = Boolean(s.phase === "pitchFlightCpu" && cp);
      const cpTgtX = hasCpuPitch
        ? (SZ.cx + (cp.finalX !== undefined ? cp.finalX : (cp.targetX || 0)) * (SZ.w * 0.5))
        : (s.phase === "pitchSelect" || s.phase === "pitchFight" ? (SZ.cx + (ui.aimX || 0) * (SZ.w * 0.5)) : PLATE.x);
      const cpTgtY = hasCpuPitch
        ? (SZ.cy + (cp.finalY !== undefined ? cp.finalY : (cp.targetY || 0)) * (SZ.h * 0.5))
        : (PLATE.y + 38);
      drawCatcherAndUmpire(ctx, s, cpTgtX, cpTgtY, hasCpuPitch || s.phase === "pitchSelect" || s.phase === "pitchFight", true);

      if (s.phase === "pitchSelect") {
        drawPitchSelectOverlay(ctx, s, ui, t);
      } else if (s.phase === "pitchFight") {
        drawPitchFightOverlay(ctx, s, ui, t);
      } else if (hasCpuPitch) {
        drawStrikeZoneBox(ctx, 0.72);
        pitchTargetScreen = drawCpuPitchFlight(ctx, s, cp, t);
      }

      if (s.phase === "fieldPlay" && fp) {
        drawFieldPlayWorld(ctx, s, ui, t);
      } else if (s.phase === "result" && s.hitBall) {
        drawBattedBall(ctx, s, t);
      }

      // Note (3) — Strict CPU Batter Swing / Take Synchronization Gate!
      let cpuSwing = -1, cpuLoad = 0;
      if (s.phase === "pitchFight" && pf) {
        // Subtle stance shift only (<= 0.30, stays strictly in neutral stance pose 0!)
        cpuLoad = FX.clamp((pf.t || 0) / Math.max(0.1, pf.dur || 1.1), 0, 1) * 0.28;
      } else if (s.phase === "pitchFlightCpu" && cp) {
        const cpProg = FX.clamp((cp.t || 0) / Math.max(0.15, cp.dur || 0.62), 0, 1);
        if (s.cpuDidSwing && s.cpuSwingT !== undefined && s.cpuSwingT >= 0) {
          cpuSwing = FX.clamp(s.cpuSwingT / 0.24, 0, 1);
        } else if (cp.cpuSwung || (cp.cpuSwingT !== undefined && cp.cpuSwingT >= 0)) {
          const st = cp.cpuSwingT !== undefined && cp.cpuSwingT >= 0 ? cp.cpuSwingT : (cp.dur || 0.62) * 0.72;
          cpuSwing = FX.clamp(((cp.t || 0) - st) / 0.24, 0, 1);
        } else if (cp.willSwing || cp.checkSwing) {
          cpuLoad = FX.clamp(0.40 + cpProg * 0.55, 0, 1);
        } else {
          // Clear take: strictly neutral stance pose 0!
          cpuLoad = 0.18;
        }
      } else if (s.phase === "fieldPlay" || s.phase === "fieldSwing") {
        cpuSwing = (s.cpuSwingT !== undefined && s.cpuSwingT >= 0) ? FX.clamp(s.cpuSwingT / 0.24, 0, 1) : 1;
      } else if (s.phase === "result") {
        // ONLY animate swing on real swings; taken balls, walks, called strikes & HBPs stay strictly in neutral pose 0!
        if (s.cpuDidSwing && s.cpuSwingT !== undefined && s.cpuSwingT >= 0) {
          cpuSwing = FX.clamp(s.cpuSwingT / 0.24, 0, 1);
        } else if (s.cpuCheckSwing && (s.resultT !== undefined ? s.resultT : (s.msgT || 0)) > 0.75) {
          cpuLoad = 0.45;
        } else {
          cpuSwing = -1;
          cpuLoad = 0;
        }
      } else if (s.phase === "fieldWait") {
        cpuLoad = 0.20;
      }

      const batterLeftBox = s.phase === "fieldPlay" && fp && (
        (fp.runnerProgress || 0) > 0.08 ||
        (Array.isArray(fp.liveRunners) && fp.liveRunners.some(r => r && r.startBase === 0 && (r.curBase || 0) > 0.08))
      );
      if (!batterLeftBox) {
        drawBatter(ctx, PLATE.x + 54, PLATE.y + 10, {
          colors: batterColors, side: batterSide, flip: true, swing: cpuSwing, load: cpuLoad,
          swingMode: "contact", batFlip: false, t, settleFrac, num: "24"
        });
      }

      if (s.phase === "fieldSwing") {
        const q = FX.clamp((s.fieldT || 0) / (s.fieldDur || 1.5), 0, 1);
        const gx = FX.lerp(PLATE.x, GLOVE.x + 12, q);
        const gy = FX.lerp(PLATE.y - 20, GLOVE.y + 42, q);
        const z = Math.sin(q * Math.PI) * 145;
        drawBaseball(ctx, gx, gy - z, 9 - q * 4.2, t * 20, [[gx - (GLOVE.x - PLATE.x) * 0.05, gy - z + 14], [gx, gy - z]], "#ffe082", gy);
      }
    }

    // Opening Broadcast Intro Overlay (`s.phase === "intro"`)
    if (isIntro) {
      FX.particles(ctx);
      resetToBaseStage(ctx);
      drawIntroOverlay(ctx, s, ui, t);
      if (isPaused) {
        buttons.length = 0;
        drawPauseOverlay(ctx, s, ui, t);
      }
      drawInputToast(ctx, s, ui);
      FX.post(ctx);
      return;
    }

    // Phase 4: 2P Pass-and-Play Handoff Modal Overlay
    if (s.phase === "handoff" && s.handoff) {
      FX.particles(ctx);
      resetToBaseStage(ctx);
      drawScorebug(ctx, s, ui);
      drawHandoffOverlay(ctx, s, ui, t);
      if (isPaused) {
        buttons.length = 0;
        drawPauseOverlay(ctx, s, ui, t);
      }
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
      if (isPaused) {
        buttons.length = 0;
        drawPauseOverlay(ctx, s, ui, t);
      }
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
      drawTimingBar(
        ctx, frac,
        [szFrac - wGood, szFrac + wGood],
        [szFrac - wBarrel, szFrac + wBarrel],
        marks,
        pLbl
      );
    } else if (!batting && s.phase === "pitchSelect" && !ui.touchEnabled) {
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
        "CATCH TIMING"
      );
    } else if (!batting && s.phase === "fieldWait") {
      FX.box(ctx, 376, 552, 208, 32, 16);
      FX.ink(ctx, "rgba(8, 14, 28, 0.85)", 1.4, "rgba(255,255,255,0.22)");
      FX.text(ctx, `${getTeamLabel(s, 1)} AT BAT…`, 480, 568.5, { size: 14, weight: 900, font: FONT, color: "#f1f5f9" });
    }

    if (!isDerby && !ui.touchEnabled) drawStealButton(ctx, s, ui, t);
    drawScorebug(ctx, s, ui);
    drawTopRightControls(ctx, s, ui);
    drawHeckles(ctx, ui);
    drawDefPlayPill(ctx, s, t);
    drawResultBanner(ctx, s, ui);
    drawInputToast(ctx, s, ui);

    // Pause Modal Overlay (clears underlying gameplay button hitboxes so only Pause controls receive clicks!)
    if (isPaused) {
      buttons.length = 0;
      drawPauseOverlay(ctx, s, ui, t);
    }

    // 3. Full-screen Post Pass (impact flashes + subtle stadium lighting vignette)
    FX.post(ctx);
  }

  root.GF_RENDER = { init, render, toStage, hitButton };
})(typeof window !== "undefined" ? window : globalThis);
