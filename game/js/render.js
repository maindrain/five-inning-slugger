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
    catcherGx: PLATE.x + 14,
    catcherGy: PLATE.y + 38,
    trailEmitT: 0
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

  /** Preserves game.js's contract while capturing canvas reference for toStage(). */
  function init(canvas) {
    canvasEl = canvas;
    const ctx = canvas.getContext("2d");
    return { ctx, fit() {}, w: () => canvas.clientWidth, h: () => canvas.clientHeight };
  }

  /** Converts browser client coordinates to 960x600 stage space + strike-zone PCI coords (-1.5..1.5). */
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
    return { x, y, pciX, pciY };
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
    const { id, x, y, w, h, label, sub, style, active, hover, radius, fontSize } = o;
    buttons.push({ id, x, y, w, h });
    const r = radius !== undefined ? radius : Math.min(12, h / 2);

    const palettes = {
      primary:   { top: "#2ecc71", bot: "#1b8a4b", border: "#b9f6ca", glow: "#69f0ae", text: "#ffffff" },
      secondary: { top: "#00b8d4", bot: "#0277bd", border: "#84ffff", glow: "#00e5ff", text: "#ffffff" },
      power:     { top: "#ff9800", bot: "#d84315", border: "#ffe082", glow: "#ffab40", text: "#ffffff" },
      danger:    { top: "#e53935", bot: "#9a1b24", border: "#ff8a80", glow: "#ff5252", text: "#ffffff" },
      glass:     { top: "rgba(24,36,64,0.92)", bot: "rgba(11,18,36,0.95)", border: "rgba(255,255,255,0.28)", glow: "#64b5f6", text: "#e2e8f0" },
      chipOn:    { top: "#0288d1", bot: "#01579b", border: "#80d8ff", glow: "#00e5ff", text: "#ffffff" },
      chipOff:   { top: "rgba(16,24,44,0.85)", bot: "rgba(9,14,28,0.90)", border: "rgba(255,255,255,0.20)", glow: "#90caf9", text: "#94a3b8" }
    };
    const pal = palettes[style || "glass"] || palettes.glass;

    ctx.save();
    if (hover || active) {
      FX.glow(ctx, x + w * 0.5, y + h * 0.5, Math.max(w, h) * 0.62, pal.glow, hover ? 0.34 : 0.22);
    }
    // Drop shadow
    FX.box(ctx, x, y + 3, w, h, r);
    ctx.fillStyle = "rgba(0,0,0,0.42)";
    ctx.fill();

    // Main pill body
    const lift = hover ? -1.5 : 0;
    FX.box(ctx, x, y + lift, w, h, r);
    ctx.fillStyle = FX.fade(ctx, x, y + lift, x, y + lift + h, [pal.top, pal.bot]);
    ctx.fill();

    // Top specular glass highlight
    ctx.save();
    FX.box(ctx, x + 1.5, y + lift + 1.5, w - 3, h * 0.48, Math.max(2, r - 2));
    ctx.fillStyle = hover ? "rgba(255,255,255,0.26)" : "rgba(255,255,255,0.16)";
    ctx.fill();
    ctx.restore();

    // Crisp rim border
    FX.box(ctx, x, y + lift, w, h, r);
    ctx.strokeStyle = hover ? "#ffffff" : pal.border;
    ctx.lineWidth = hover ? 2.2 : (active ? 1.8 : 1.2);
    ctx.stroke();

    // Label
    const fsz = fontSize || (h >= 42 ? 17 : h >= 30 ? 12.5 : 11);
    const ty = sub ? y + lift + h * 0.39 : y + lift + h * 0.52;
    FX.text(ctx, label, x + w * 0.5, ty, {
      size: fsz, weight: 900, font: FONT, color: pal.text, line: "rgba(6,10,20,0.65)", width: fsz * 0.16, fit: w - 14
    });
    if (sub) {
      FX.text(ctx, sub, x + w * 0.5, y + lift + h * 0.76, {
        size: 10.5, weight: 700, font: FONT, color: "rgba(255,255,255,0.82)", fit: w - 16
      });
    }
    ctx.restore();
  }

  // =========================================================================
  // 1. UPGRADED DUSK-TO-NIGHT BALLPARK (Cached Base + Live Dynamic Layer)
  // =========================================================================

  function paintPark(g) {
    const ox = 320, oy = 150; // 1600 x 900 offscreen layer, 960 x 600 stage centered
    g.translate(ox, oy);

    // Rich multi-stop sunset-into-twilight sky
    g.fillStyle = FX.fade(g, 0, -oy, 0, 175, [
      [0.00, "#090d24"],
      [0.32, "#1c1c49"],
      [0.58, "#5c2e63"],
      [0.78, "#bc5a6d"],
      [0.92, "#eb9657"],
      [1.00, "#f8cb82"]
    ]);
    g.fillRect(-ox, -oy, 1600, 340);

    // Soft sunset horizon glow band
    const sunGrad = g.createRadialGradient(480, 145, 20, 480, 145, 560);
    sunGrad.addColorStop(0, "rgba(255, 210, 130, 0.28)");
    sunGrad.addColorStop(0.5, "rgba(240, 120, 95, 0.10)");
    sunGrad.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = sunGrad;
    g.fillRect(-ox, -40, 1600, 220);

    // Faint city skyline silhouettes beyond the bleachers
    g.fillStyle = "#161933";
    for (let i = 0; i < 42; i++) {
      const bx = -ox + i * 39 + FX.rnd(i * 13) * 14;
      const bw = 20 + FX.rnd(i * 29) * 32;
      const bh = 28 + FX.rnd(i * 47) * 68;
      // Keep center clear behind jumbotron
      if (bx > 330 && bx < 610) continue;
      g.fillRect(bx, 98 - bh, bw, bh + 20);
      // Subtle lit skyscraper windows
      g.fillStyle = "rgba(255, 232, 175, 0.22)";
      for (let wy = 104 - bh; wy < 82; wy += 9) {
        for (let wx = bx + 4; wx < bx + bw - 5; wx += 7) {
          if (FX.rnd(wx * 3.1 + wy * 7.7) > 0.58) g.fillRect(wx, wy, 3, 4);
        }
      }
      g.fillStyle = "#161933";
    }

    // Upper-deck stadium bowl roof & steel fascia
    g.fillStyle = FX.fade(g, 0, 52, 0, 118, ["#14192c", "#1e253d"]);
    g.fillRect(-ox, 56, 1600, 54);
    // Upper deck crowd silhouettes
    const shirts = ["#e53935", "#1e88e5", "#fdd835", "#f8fafc", "#43a047", "#fb8c00", "#ab47bc", "#26c6da", "#90a4ae"];
    for (let row = 0; row < 4; row++) {
      for (let i = 0; i < 220; i++) {
        const x = -ox + i * 7.4 + (row % 2) * 3.5 + FX.rnd(i * 11 + row) * 2;
        if (x > 348 && x < 612) continue; // behind jumbotron
        const y = 64 + row * 9;
        g.fillStyle = shirts[Math.floor(FX.rnd(i * 23 + row * 17) * shirts.length)];
        g.globalAlpha = 0.36 + row * 0.05;
        FX.disc(g, x, y + 2, 2.3, 2.6); g.fill();
        g.fillStyle = FX.rnd(i + row * 5) > 0.5 ? "#e6bea0" : "#8d5b3c";
        FX.disc(g, x, y - 1.2, 1.4); g.fill();
      }
    }
    g.globalAlpha = 1;

    // Upper fascia concrete beam + illuminated ribbon strip
    g.fillStyle = "#26304a";
    g.fillRect(-ox, 102, 1600, 12);
    g.fillStyle = "#39486b";
    g.fillRect(-ox, 102, 1600, 2);
    g.fillStyle = "rgba(255, 213, 79, 0.35)";
    g.fillRect(-ox, 108, 1600, 2.5);

    // Lower bowl stands backdrop
    g.fillStyle = FX.fade(g, 0, 114, 0, 198, ["#1a2136", "#27304b"]);
    g.fillRect(-ox, 114, 1600, 84);
    // Concrete section aisles
    g.fillStyle = "rgba(255,255,255,0.06)";
    for (let ax = -260; ax <= 1220; ax += 118) {
      g.fillRect(ax, 114, 9, 82);
    }

    // Lower bowl cached crowd rows (rows 0..4; front cheering rows are animated live!)
    for (let row = 0; row < 5; row++) {
      for (let i = 0; i < 235; i++) {
        const x = -ox + i * 6.9 + (row % 2) * 3.4 + FX.rnd(i * 9 + row) * 2;
        const y = 122 + row * 10.5;
        g.fillStyle = shirts[Math.floor(FX.rnd(i * 31 + row * 7) * shirts.length)];
        g.globalAlpha = 0.56 + row * 0.06;
        FX.disc(g, x, y + 3, 2.8, 3.2); g.fill();
        g.fillStyle = FX.rnd(i + row * 3) > 0.45 ? "#f1c9a5" : "#8d5b3c";
        FX.disc(g, x, y - 1.5, 1.8); g.fill();
      }
    }
    g.globalAlpha = 1;

    // 4 Towering Stadium Light Stanchions (structural towers + floodlight banks)
    const towers = [-180, 105, 855, 1140];
    for (const lx of towers) {
      // Lattice steel mast
      g.strokeStyle = "#2b334a";
      g.lineWidth = 4;
      g.beginPath();
      g.moveTo(lx - 7, 114); g.lineTo(lx - 3, -64);
      g.moveTo(lx + 7, 114); g.lineTo(lx + 3, -64);
      g.stroke();
      g.strokeStyle = "#3c4764";
      g.lineWidth = 1.5;
      for (let ty = -54; ty < 106; ty += 16) {
        g.beginPath();
        g.moveTo(lx - 5, ty); g.lineTo(lx + 5, ty + 14);
        g.moveTo(lx + 5, ty); g.lineTo(lx - 5, ty + 14);
        g.stroke();
      }
      // Floodlight housing frame
      FX.box(g, lx - 38, -96, 76, 36, 4);
      FX.ink(g, "#262e45", 2, "#4b5778");
      // 3x6 bright stadium halide lamps
      for (let r = 0; r < 3; r++) {
        for (let c = 0; c < 6; c++) {
          const bx = lx - 28 + c * 11.2, by = -89 + r * 10.5;
          g.fillStyle = "#fffef2";
          FX.disc(g, bx, by, 3.6); g.fill();
        }
      }
    }

    // Center-Field Jumbotron structural frame (live LED content painted each frame)
    g.fillStyle = "#1c2336";
    g.fillRect(398, 112, 16, 86);
    g.fillRect(546, 112, 16, 86);
    // Decorative top arch truss
    FX.poly(g, [374, 24, 412, 10, 548, 10, 586, 24]);
    FX.ink(g, "#1d263d", 2, "#47587c");
    FX.text(g, "SLUGGER PARK", 480, 18.5, { size: 9, weight: 900, font: FONT, color: "#ffd54f" });
    // Outer bezel
    FX.box(g, 354, 24, 252, 94, 8);
    FX.ink(g, "#121829", 2.5, "#4b5d85");
    // Side team crest accents
    g.fillStyle = "#1d63dc"; g.fillRect(357, 30, 4, 82);
    g.fillStyle = "#d62839"; g.fillRect(599, 30, 4, 82);

    // Outfield padded emerald wall (with dark green center-field batter's eye!)
    g.fillStyle = FX.fade(g, 0, 194, 0, 232, ["#134b2f", "#1b6540", "#114128"]);
    g.fillRect(-ox, 194, 1600, 38);
    // Subtle vertical padding seams
    g.strokeStyle = "rgba(0,0,0,0.18)";
    g.lineWidth = 1;
    for (let wx = -ox; wx <= 1280; wx += 28) {
      g.beginPath(); g.moveTo(wx, 197); g.lineTo(wx, 232); g.stroke();
    }

    // Outfield billboards in clean non-overlapping slots between distance markers (52, 252, 480, 708, 908) & batter's eye (404..556)
    const adSlots = [
      [-260, "#ffca28", "SLUGGER", INK],
      [-120, "#ef5350", "BALLPARK FRANKS", "#fff"],
      [96,   "#29b6f6", "ICE COLD", INK],
      [288,  "#ab47bc", "5 INNINGS", "#fff"],
      [572,  "#26c6da", "BIG FLY", INK],
      [744,  "#ffca28", "SLUGGER", INK],
      [956,  "#ef5350", "HOT DOGS", "#fff"],
      [1096, "#29b6f6", "ICE COLD", INK]
    ];
    for (let i = 0; i < adSlots.length; i++) {
      const [x, bg, label, fg] = adSlots[i];
      FX.box(g, x, 201, 108, 24, 3);
      FX.ink(g, bg, 1.2, "rgba(0,0,0,0.35)");
      FX.text(g, label, x + 54, 213.5, { size: 11.5, weight: 900, font: FONT, color: fg, fit: 98 });
    }
    // Dark green batter's eye rectangle behind pitcher for razor-sharp pitch visibility
    g.fillStyle = "#0e3722";
    g.fillRect(404, 196, 152, 36);
    g.strokeStyle = "rgba(255,255,255,0.12)";
    g.strokeRect(404, 196, 152, 36);

    // Outfield wall distance markers (330, 385, 405, 385, 330) cleanly framed with zero billboard overlap
    const markers = [[52, "330"], [252, "385"], [480, "405"], [708, "385"], [908, "330"]];
    for (const [mx, label] of markers) {
      FX.box(g, mx - 20, 203, 40, 18, 4);
      FX.ink(g, "rgba(6, 20, 14, 0.88)", 1.2, "rgba(255, 213, 79, 0.55)");
      FX.text(g, label, mx, 212.5, { size: 11, weight: 900, font: FONT, color: "#ffd54f" });
    }

    // Bright yellow home-run top rail along the outfield wall
    g.fillStyle = "#ffe033";
    g.fillRect(-ox, 193, 1600, 4.5);
    g.fillStyle = "rgba(0,0,0,0.28)";
    g.fillRect(-ox, 197.5, 1600, 2);

    // Tall yellow foul poles on left & right edges with wire mesh
    for (const [px, dir] of [[-18, 1], [978, -1]]) {
      g.fillStyle = "rgba(255, 224, 51, 0.18)";
      g.fillRect(dir > 0 ? px : px - 14, 24, 14, 172);
      g.strokeStyle = "rgba(255, 224, 51, 0.45)";
      g.lineWidth = 1;
      for (let fy = 32; fy < 192; fy += 10) {
        g.beginPath(); g.moveTo(px, fy); g.lineTo(px + dir * 14, fy); g.stroke();
      }
      g.fillStyle = "#ffe033";
      g.fillRect(px - 3, 20, 6, 176);
      g.strokeStyle = "#8a6d00";
      g.lineWidth = 1;
      g.strokeRect(px - 3, 20, 6, 176);
    }

    // Warm clay warning track hugging the outfield wall
    g.fillStyle = FX.fade(g, 0, 232, 0, 250, ["#8d5a34", "#a96e40", "#9c6338"]);
    g.fillRect(-ox, 232, 1600, 18);
    g.fillStyle = "rgba(0,0,0,0.14)";
    g.fillRect(-ox, 232, 1600, 3);

    // Outfield lush dual-tone turf with radial mowed stripes
    g.fillStyle = FX.fade(g, 0, 250, 0, SH + oy, ["#2d7d34", "#3d9b42", "#318337"]);
    g.fillRect(-ox, 250, 1600, 900);
    for (let i = -18; i < 32; i++) {
      g.fillStyle = i % 2 ? "rgba(255,255,255,0.055)" : "rgba(0,0,0,0.05)";
      FX.poly(g, [
        PLATE.x + i * 54, 250,
        PLATE.x + (i + 1) * 54, 250,
        PLATE.x + (i + 1) * 245, SH + oy,
        PLATE.x + i * 245, SH + oy
      ]);
      g.fill();
    }
    // Subtle concentric mowed arcs in outfield
    g.strokeStyle = "rgba(255,255,255,0.035)";
    g.lineWidth = 16;
    for (let r = 270; r <= 470; r += 48) {
      g.beginPath(); g.ellipse(PLATE.x, PLATE.y, r * 1.45, r * 0.62, 0, Math.PI * 1.05, Math.PI * 1.95); g.stroke();
    }

    // Sculpted warm-clay infield dirt & rounded outfield-edge arc
    g.save();
    g.beginPath();
    g.moveTo(PLATE.x, 566);
    g.lineTo(BASES[0][0] + 64, BASES[0][1] + 6);
    g.quadraticCurveTo(690, 272, BASES[1][0], BASES[1][1] - 36);
    g.quadraticCurveTo(270, 272, BASES[2][0] - 64, BASES[2][1] + 6);
    g.closePath();
    g.fillStyle = FX.fade(g, 0, 230, 0, 565, ["#b77b47", "#c98b54", "#b47744"]);
    g.fill();
    g.strokeStyle = "rgba(74, 42, 16, 0.25)";
    g.lineWidth = 2;
    g.stroke();
    g.restore();

    // Crisp mowed infield grass diamond
    FX.poly(g, [
      PLATE.x, 488,
      BASES[0][0] - 44, BASES[0][1] - 1,
      BASES[1][0], BASES[1][1] + 24,
      BASES[2][0] + 44, BASES[2][1] - 1
    ]);
    g.fillStyle = FX.fade(g, 0, 286, 0, 488, ["#3c9b42", "#47ad4c", "#3a943f"]);
    g.fill();
    // Subtle infield grass mowing stripes
    g.save();
    g.clip();
    for (let sx = 240; sx < 720; sx += 26) {
      g.fillStyle = ((sx / 26) | 0) % 2 ? "rgba(255,255,255,0.05)" : "rgba(0,0,0,0.04)";
      g.fillRect(sx, 270, 26, 230);
    }
    g.restore();

    // Basepath dirt cutouts around 1B, 2B, 3B
    for (const [bx, by] of BASES) {
      FX.disc(g, bx, by + 2, 22, 9);
      g.fillStyle = "#c78952";
      g.fill();
    }

    // Crisp white chalk foul lines extending toward foul poles
    g.strokeStyle = "rgba(255,255,255,0.88)";
    g.lineWidth = 2.6;
    g.beginPath();
    g.moveTo(PLATE.x, PLATE.y); g.lineTo(978, 228);
    g.moveTo(PLATE.x, PLATE.y); g.lineTo(-18, 228);
    g.stroke();

    // White canvas base bags (1B, 2B, 3B) in perspective
    for (const [bx, by] of BASES) {
      FX.shadow(g, bx, by + 3, 12, 4.5, 0.28);
      FX.poly(g, [bx, by - 5.5, bx + 12, by, bx, by + 5.5, bx - 12, by]);
      FX.ink(g, "#ffffff", 1.2, "#cbd5e1");
    }

    // Sculpted Pitching Mound with shaded clay slope & white rubber
    FX.disc(g, MOUND.x, MOUND.y + 3, 48, 16);
    g.fillStyle = "rgba(82, 48, 20, 0.28)"; g.fill();
    FX.disc(g, MOUND.x, MOUND.y, 45, 14.5);
    g.fillStyle = FX.fade(g, MOUND.x, MOUND.y - 14, MOUND.x, MOUND.y + 14, ["#d79a62", "#c1834d", "#a56b3a"]);
    g.fill();
    // Pitcher's landing trench shadow
    FX.disc(g, MOUND.x, MOUND.y + 6, 10, 2.5);
    g.fillStyle = "rgba(80, 44, 18, 0.22)"; g.fill();
    // Crisp white pitching rubber
    FX.box(g, MOUND.x - 10, MOUND.y - 2.5, 20, 4, 1);
    FX.ink(g, "#ffffff", 0.9, "#94a3b8");

    // Home plate dirt circle & sculpted batter's / catcher's boxes
    FX.disc(g, PLATE.x, PLATE.y + 8, 94, 34);
    g.fillStyle = FX.fade(g, PLATE.x, PLATE.y - 24, PLATE.x, PLATE.y + 42, ["#c98b55", "#b77a45"]);
    g.fill();
    g.strokeStyle = "rgba(255,255,255,0.82)";
    g.lineWidth = 2.2;
    // Left & right batter's boxes
    g.strokeRect(PLATE.x - 66, PLATE.y - 18, 38, 46);
    g.strokeRect(PLATE.x + 28, PLATE.y - 18, 38, 46);
    // Catcher's box behind plate
    g.strokeStyle = "rgba(255,255,255,0.45)";
    g.lineWidth = 1.6;
    g.strokeRect(PLATE.x - 24, PLATE.y + 24, 48, 34);
    // Beveled white home plate pentagon
    FX.poly(g, [
      PLATE.x - 13, PLATE.y - 4,
      PLATE.x + 13, PLATE.y - 4,
      PLATE.x + 13, PLATE.y + 4,
      PLATE.x, PLATE.y + 11,
      PLATE.x - 13, PLATE.y + 4
    ]);
    FX.ink(g, "#ffffff", 1.8, "#1e293b");

    // 3B (YOU, left) and 1B (CPU, right) Dugouts in foul territory
    paintDugout(g, 36, 444, 1, YOU[0], "YOU DUGOUT");
    paintDugout(g, 924, 444, -1, CPU[0], "CPU DUGOUT");
  }

  function paintDugout(g, x, y, dir, roofColor, label) {
    g.save();
    g.translate(x, y);
    if (dir < 0) g.scale(-1, 1);
    // Recessed dark bench interior
    FX.poly(g, [-14, 10, 118, -22, 118, 32, -14, 68]);
    FX.ink(g, "#111827", 1.5, "#334155");
    // Wooden bench plank
    FX.poly(g, [0, 38, 106, 8, 106, 17, 0, 48]);
    g.fillStyle = "#8d5b34"; g.fill();
    // Angled team-colored dugout roof
    FX.poly(g, [-24, 6, 124, -30, 134, -18, -14, 20]);
    FX.ink(g, roofColor, 1.8, INK);
    // Specular roof highlight
    g.strokeStyle = "rgba(255,255,255,0.28)";
    g.lineWidth = 2;
    g.beginPath(); g.moveTo(-18, 8); g.lineTo(124, -26); g.stroke();
    // Protective dugout top rail & posts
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
    // Crisp high-contrast label on dugout roof
    FX.text(g, label, x + dir * 52, y - 8, { size: 9.5, weight: 900, font: FONT, color: "#f8fafc", line: INK, width: 2.8 });
  }

  /** Live per-frame stadium layer: twinkling stars, volumetric light cones, live jumbotron, cheering crowd. */
  function drawLiveStadium(ctx, s, ui, t) {
    const calm = FX.view.calm;

    // 1. Twinkling stars in upper twilight sky
    ctx.save();
    for (let i = 0; i < 28; i++) {
      const sx = -180 + FX.rnd(i * 41.3) * 1320;
      const sy = -110 + FX.rnd(i * 19.7) * 145;
      const tw = calm ? 0.55 : 0.25 + 0.75 * Math.pow(0.5 + 0.5 * Math.sin(t * (1.8 + FX.rnd(i * 7) * 2.4) + i * 2.1), 2);
      ctx.globalAlpha = tw * 0.75;
      ctx.fillStyle = i % 5 === 0 ? "#ffe082" : "#e8f0ff";
      const sr = 0.9 + FX.rnd(i * 53) * 1.1;
      FX.disc(ctx, sx, sy, sr); ctx.fill();
    }
    ctx.restore();

    // 2. Volumetric additive stadium floodlight cones + lens halos
    const towers = [
      { x: -180, aimX: 160, aimY: 360 },
      { x: 105,  aimX: 340, aimY: 340 },
      { x: 855,  aimX: 620, aimY: 340 },
      { x: 1140, aimX: 800, aimY: 360 }
    ];
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    for (let i = 0; i < towers.length; i++) {
      const tw = towers[i];
      const shimmer = calm ? 1 : 0.94 + Math.sin(t * 1.3 + i * 1.7) * 0.06;
      const beam = ctx.createLinearGradient(tw.x, -76, tw.aimX, tw.aimY);
      beam.addColorStop(0, `rgba(255, 250, 224, ${(0.16 * shimmer).toFixed(3)})`);
      beam.addColorStop(0.45, `rgba(255, 245, 210, ${(0.055 * shimmer).toFixed(3)})`);
      beam.addColorStop(1, "rgba(255, 245, 210, 0)");
      ctx.fillStyle = beam;
      FX.poly(ctx, [tw.x - 32, -74, tw.x + 32, -74, tw.aimX + 190, tw.aimY, tw.aimX - 190, tw.aimY]);
      ctx.fill();
      FX.glow(ctx, tw.x, -78, 72, "#fff8d6", 0.45 * shimmer);
    }
    ctx.restore();

    // 3. Live Animated Cheering Crowd Rows (lower front stands)
    const msg = s.msg || "";
    const isHype = !s._title && (
      (s.lastResult && (s.lastResult.barreled || s.lastResult.quality === "barreled") && s.msgT > 0) ||
      (/HOME RUN|TRIPLE|DOUBLE|YOU WIN/i.test(msg) && (s.msgT > 0 || s.status === "gameOver"))
    );
    const cheerAmp = calm ? 0 : (isHype ? 6.5 : 1.1);
    const shirts = ["#e53935", "#1e88e5", "#fdd835", "#ffffff", "#43a047", "#fb8c00", "#26c6da", "#ab47bc"];
    ctx.save();
    for (let row = 0; row < 2; row++) {
      const baseY = 174 + row * 11;
      for (let i = 0; i < 66; i++) {
        const x = -180 + i * 20.5 + row * 10;
        const wave = calm ? 0 : Math.sin(t * (isHype ? 11 : 2.3) - x * 0.015 + row * 1.4);
        const hop = isHype ? Math.abs(wave) * cheerAmp : Math.max(0, wave) * cheerAmp;
        const fy = baseY - hop;
        const col = shirts[(i * 7 + row * 3) % shirts.length];
        ctx.fillStyle = col;
        FX.disc(ctx, x, fy + 3, 3.6, 4.0); ctx.fill();
        if (isHype && !calm && hop > 2.2) {
          // Raised cheering arms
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

    // 4. Center-Field Live Stadium Jumbotron (364..596, 30..112)
    drawJumbotron(ctx, s, ui, t);
  }

  function drawJumbotron(ctx, s, ui, t) {
    const jx = 364, jy = 30, jw = 232, jh = 82;
    const calm = FX.view.calm;
    const pulse = calm ? 1 : 0.72 + 0.28 * Math.sin(t * 9);
    const msg = s.msg || "";
    const lr = s.lastResult;
    const lrBarreled = Boolean(lr && (lr.barreled || lr.quality === "barreled"));
    const lrDist = lr ? (lr.distance || lr.dist || 0) : 0;

    ctx.save();
    FX.box(ctx, jx, jy, jw, jh, 5);
    ctx.fillStyle = "#070d1c";
    ctx.fill();
    ctx.clip();

    // Determine jumbotron banner mode
    let mode = "score";
    if (s._title) mode = "title";
    else if (lrBarreled && s.msgT > 0) mode = "barrel";
    else if (/HOME RUN/i.test(msg) && s.msgT > 0) mode = "hr";
    else if (/STRIKEOUT|STRIKE THREE/i.test(msg) && s.msgT > 0) mode = "k";
    else if (/WALK|BALL FOUR/i.test(msg) && s.msgT > 0) mode = "walk";
    else if (s.mode === "bp") mode = "bp";

    if (mode === "barrel") {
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
      ctx.fillStyle = FX.fade(ctx, jx, jy, jx + jw, jy + jh, ["#3b1228", "#4d2b06", "#3b1228"]);
      ctx.fillRect(jx, jy, jw, jh);
      FX.glow(ctx, jx + jw * 0.5, jy + jh * 0.5, 95, "#ffd54f", 0.4 * pulse);
      FX.text(ctx, "★ HOME RUN! ★", jx + jw * 0.5, jy + 33, { size: 23, weight: 900, font: FONT, color: "#ffe066", line: "#7c2d12", width: 3.5, fit: jw - 16 });
      const distStr = lrDist ? `${Math.round(lrDist)} FEET · OUTTA HERE!` : "GOING, GOING, GONE!";
      FX.text(ctx, distStr, jx + jw * 0.5, jy + 62, { size: 12, weight: 900, font: FONT, color: "#fff59d", fit: jw - 18 });
      ctx.strokeStyle = `rgba(255, 213, 79, ${(0.5 + 0.5 * pulse).toFixed(2)})`;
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

    } else if (mode === "bp") {
      ctx.fillStyle = "#071a2d";
      ctx.fillRect(jx, jy, jw, jh);
      FX.text(ctx, "BATTING PRACTICE", jx + jw * 0.5, jy + 24, { size: 15, weight: 900, font: FONT, color: "#00e5ff" });
      const bp = s.bp || ui.bpStats || {};
      const st = s.stats || {};
      const hrs = bp.hrs !== undefined ? bp.hrs : (Array.isArray(st.hrs) ? st.hrs[0] : (st.hrs || 0));
      const barls = bp.barrels !== undefined ? bp.barrels : (st.barrels || 0);
      const strk = bp.streak !== undefined ? bp.streak : (st.bpStreak !== undefined ? st.bpStreak : (s.streak || 0));
      FX.text(ctx, `HR ${hrs}   ·   BARRELS ${barls}   ·   STREAK ${strk}`, jx + jw * 0.5, jy + 54, { size: 12.5, weight: 900, font: FONT, color: "#ffd54f", fit: jw - 16 });
      ctx.strokeStyle = "rgba(0,229,255,0.55)"; ctx.lineWidth = 2; ctx.strokeRect(jx + 2, jy + 2, jw - 4, jh - 4);

    } else if (mode === "title") {
      ctx.fillStyle = "#09152b";
      ctx.fillRect(jx, jy, jw, jh);
      FX.text(ctx, "TONIGHT UNDER THE LIGHTS", jx + jw * 0.5, jy + 24, { size: 11, weight: 900, font: FONT, color: "#90caf9" });
      FX.text(ctx, "PLAY BALL!", jx + jw * 0.5, jy + 54, { size: 24, weight: 900, font: FONT, color: "#ffd54f", line: "#000", width: 3 });

    } else {
      // Live game LED scoreboard
      ctx.fillStyle = "#081226";
      ctx.fillRect(jx, jy, jw, jh);
      // Top header bar
      ctx.fillStyle = "#102142";
      ctx.fillRect(jx, jy, jw, 20);
      const halfSym = s.half === "top" ? "▲" : "▼";
      const inn = s.inning || 1;
      FX.text(ctx, `INNING ${halfSym}${inn}   ·   ${s.balls || 0}-${s.strikes || 0}   ·   ${(s.outs && s.outs[s.half === "top" ? 0 : 1]) || 0} OUT`, jx + jw * 0.5, jy + 10.5, {
        size: 10, weight: 900, font: FONT, color: "#ffd54f", fit: jw - 12
      });
      // Score columns
      const sc0 = s.score ? s.score[0] : 0;
      const sc1 = s.score ? s.score[1] : 0;
      FX.box(ctx, jx + 12, jy + 26, 94, 34, 4); ctx.fillStyle = "rgba(29,99,220,0.38)"; ctx.fill();
      FX.box(ctx, jx + 126, jy + 26, 94, 34, 4); ctx.fillStyle = "rgba(214,40,57,0.38)"; ctx.fill();
      FX.text(ctx, "YOU", jx + 36, jy + 44, { size: 13, weight: 900, font: FONT, color: "#93c5fd" });
      FX.text(ctx, String(sc0), jx + 88, jy + 44, { size: 22, weight: 900, font: FONT, color: "#ffffff" });
      FX.text(ctx, "CPU", jx + 150, jy + 44, { size: 13, weight: 900, font: FONT, color: "#fca5a5" });
      FX.text(ctx, String(sc1), jx + 202, jy + 44, { size: 22, weight: 900, font: FONT, color: "#ffffff" });
      // Subtle bottom ticker bar
      ctx.fillStyle = "rgba(255,255,255,0.06)";
      ctx.fillRect(jx, jy + 66, jw, 16);
      FX.text(ctx, "FIVE INNING SLUGGER  ·  SLUGGER PARK", jx + jw * 0.5, jy + 74.5, { size: 8.5, weight: 700, font: FONT, color: "#94a3b8" });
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

  function drawFielder(ctx, x, y, sc, colors, reach, shiftX, bob) {
    ctx.save();
    ctx.translate(x + shiftX, y);
    ctx.scale(sc, sc);
    FX.shadow(ctx, 0, 2, 12, 4, 0.28);
    // Athletic ready stance legs
    ctx.fillStyle = colors[1];
    FX.box(ctx, -8, -19 + bob, 6, 19 - bob, 2); ctx.fill();
    FX.box(ctx, 2, -19 + bob, 6, 19 - bob, 2); ctx.fill();
    // Cleats
    ctx.fillStyle = "#111827";
    FX.disc(ctx, -5, 1, 4.5, 2.2); ctx.fill();
    FX.disc(ctx, 5, 1, 4.5, 2.2); ctx.fill();
    // Jersey torso
    FX.box(ctx, -10, -41 + bob, 20, 24, 6);
    FX.ink(ctx, colors[0], 1.5, INK);
    // Head & cap
    FX.disc(ctx, 0, -48 + bob, 6.5); FX.ink(ctx, "#f1c9a5", 1.3, INK);
    ctx.fillStyle = colors[2];
    FX.disc(ctx, 0, -52 + bob, 7.2, 4.2); ctx.fill();
    ctx.fillRect(-5, -52 + bob, 11, 2.6);
    // Glove arm reaching toward incoming batted ball
    const gx = 12 + reach * 4;
    const gy = -34 + bob - reach * 22;
    ctx.strokeStyle = colors[0];
    ctx.lineWidth = 4.5;
    ctx.beginPath(); ctx.moveTo(8, -36 + bob); ctx.lineTo(gx, gy); ctx.stroke();
    FX.disc(ctx, gx, gy, 6.8 + reach * 1.4);
    FX.ink(ctx, "#8a5a2e", 1.6, "#4a2c10");
    ctx.restore();
  }

  function drawDefense(ctx, s, t) {
    const calm = FX.view.calm;
    const defColors = (s.half !== "top" && s.mode !== "bp") ? YOU : CPU;
    const hbTarget = s.hitBall ? getHitBallTarget(s) : null;
    const isFieldingSwing = s.phase === "fieldSwing";
    const fieldQ = isFieldingSwing ? FX.clamp((s.fieldT || 0) / (s.fieldDur || 1.5), 0, 1) : 0;

    // Pick closest fielder to incoming batted ball
    let closestIdx = -1, bestDist = 1e9;
    if (hbTarget) {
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

  function drawBaserunners(ctx, s, t) {
    const calm = FX.view.calm;
    const team = s.half !== "top" && s.mode !== "bp" ? 1 : 0;
    const offColors = team === 0 ? YOU : CPU;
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
      const rColors = (r.team === 1) ? CPU : (r.team === 0 ? YOU : offColors);
      drawMiniRunner(ctx, rx, ry, rColors, t * 18 + i * 2.1, dir, true);
    }

    // 2. Stationary baserunners standing off occupied bags taking a rhythmic lead
    const bases = s.bases && s.bases[team];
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

  function drawPitcher(ctx, frac, wf, colors, active) {
    const x = MOUND.x, y = MOUND.y;
    const windup = wf || 0.26;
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

    // Jersey torso with subtle piping
    FX.box(ctx, -11, -24, 22, 26, 7);
    FX.ink(ctx, colors[0], 1.6, INK);
    ctx.strokeStyle = "rgba(255,255,255,0.35)"; ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.moveTo(-2, -22); ctx.lineTo(-2, 0); ctx.stroke();

    // Throwing arm (whips over top)
    const shX = 9, shY = -19;
    const handX = shX + Math.cos(armAng) * 18;
    const handY = shY + Math.sin(armAng) * 18;
    ctx.strokeStyle = colors[0]; ctx.lineWidth = 5.2;
    ctx.beginPath(); ctx.moveTo(shX, shY); ctx.lineTo(handX, handY); ctx.stroke();
    FX.disc(ctx, handX, handY, 3.2); ctx.fillStyle = "#f1c9a5"; ctx.fill();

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

    // Head & cap with brim
    FX.disc(ctx, 0, -31, 7.2); FX.ink(ctx, "#f1c9a5", 1.5, INK);
    ctx.fillStyle = colors[2];
    FX.disc(ctx, 0, -35, 7.8, 4.8); ctx.fill();
    ctx.fillRect(-5, -35, 12, 2.8);
    ctx.restore();
    ctx.restore();
  }

  function drawBatter(ctx, x, y, opts) {
    const { colors, flip, swing, load, swingMode, batFlip, t, num } = opts;
    const calm = FX.view.calm;
    ctx.save();
    ctx.translate(x, y);
    if (flip) ctx.scale(-1, 1);

    // Subtle athletic breathing & bat waggle in idle
    const breathe = calm ? 0 : Math.sin(t * 3.1) * 1.4;
    const waggle = calm ? 0 : Math.sin(t * 4.4) * 0.11;

    // Ground shadow
    FX.shadow(ctx, 0, 5, 28, 7, 0.34);

    // Kinematics
    const isSwinging = swing >= 0;
    const sw = isSwinging ? FX.clamp(swing, 0, 1) : 0;
    // Fast whip curve for bat swing
    const whip = isSwinging ? (1 - Math.pow(1 - sw, 2.6)) : 0;
    const hipTwist = isSwinging ? FX.lerp(-0.18, 0.28, whip) : (-0.14 * load);
    const strideX = isSwinging ? 8 : (load * 7);
    const strideLift = (!isSwinging && load > 0.15) ? Math.sin(load * Math.PI) * 7 : 0;

    // Back leg
    ctx.fillStyle = colors[1];
    FX.box(ctx, -14 - load * 2, -31 + breathe * 0.4, 11, 33, 4.5);
    FX.ink(ctx, colors[1], 1.5, INK);
    // Front leg (lifts during stride, braces firm during swing)
    FX.box(ctx, 2 + strideX * 0.55, -31 - strideLift + breathe * 0.4, 11, 33, 4.5);
    FX.ink(ctx, colors[1], 1.5, INK);
    // Stirrup stripes
    ctx.fillStyle = colors[0];
    ctx.fillRect(-13 - load * 2, -9, 9, 4);
    ctx.fillRect(3 + strideX * 0.55, -9 - strideLift, 9, 4);
    // Cleats
    ctx.fillStyle = "#111827";
    FX.disc(ctx, -8 - load * 2, 3, 8, 3.8); ctx.fill();
    FX.disc(ctx, 8 + strideX * 0.55, 3 - strideLift, 8, 3.8); ctx.fill();

    // Articulated Torso & Head
    ctx.save();
    ctx.translate(strideX * 0.18, -30 + breathe);
    ctx.rotate(batFlip ? -0.10 : hipTwist * 0.55);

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

    // Head & batting helmet with earflap + brim
    FX.disc(ctx, 1, -50, 10.5); FX.ink(ctx, "#f1c9a5", 1.8, INK);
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
      FX.disc(ctx, -16, -11, 4.2); ctx.fillStyle = "#f1c9a5"; ctx.fill();
      FX.disc(ctx, 16, -13, 4.2); ctx.fill();
    } else {
      // Bat & articulated arms
      const baseAng = -2.28 - load * 0.34 + waggle;
      const batAng = isSwinging ? FX.lerp(baseAng, 1.38, whip) : baseAng;
      const handX = isSwinging ? FX.lerp(4 - load * 6, 18, Math.sin(whip * Math.PI)) : (4 - load * 6);
      const handY = isSwinging ? FX.lerp(-30, -25, whip) : (-31 - load * 2);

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

      // Bat & batting gloves
      ctx.save();
      ctx.translate(handX, handY);
      ctx.rotate(batAng);
      // Tapered ash wooden bat with dark grip tape
      FX.poly(ctx, [-4, -2.6, 14, -2.4, 46, -5.6, 53, -4.4, 54, 0, 53, 4.4, 46, 5.6, 14, 2.4, -4, 2.6]);
      FX.ink(ctx, FX.fade(ctx, 0, -5, 0, 5, ["#f5d38c", "#d89c40", "#9c671e"]), 1.6, "#543412");
      // Grip tape wrap
      ctx.fillStyle = "#1e293b";
      ctx.fillRect(-2, -2.3, 15, 4.6);
      // Specular wood sheen
      ctx.strokeStyle = "rgba(255,252,235,0.5)"; ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.moveTo(15, -2.4); ctx.lineTo(48, -4.2); ctx.stroke();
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

  function drawStrikeZoneAndPCI(ctx, s, ui, t) {
    const x0 = SZ.cx - SZ.w * 0.5;
    const y0 = SZ.cy - SZ.h * 0.5;

    // 1. Strike Zone Box (translucent dark glass + 3x3 inner grid + glowing white corner brackets)
    ctx.save();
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
    // TL
    ctx.moveTo(x0, y0 + arm); ctx.lineTo(x0, y0); ctx.lineTo(x0 + arm, y0);
    // TR
    ctx.moveTo(x0 + SZ.w - arm, y0); ctx.lineTo(x0 + SZ.w, y0); ctx.lineTo(x0 + SZ.w, y0 + arm);
    // BR
    ctx.moveTo(x0 + SZ.w, y0 + SZ.h - arm); ctx.lineTo(x0 + SZ.w, y0 + SZ.h); ctx.lineTo(x0 + SZ.w - arm, y0 + SZ.h);
    // BL
    ctx.moveTo(x0 + arm, y0 + SZ.h); ctx.lineTo(x0, y0 + SZ.h); ctx.lineTo(x0, y0 + SZ.h - arm);
    ctx.stroke();
    ctx.restore();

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
        const rScale = (dot.swingType || dot.swingMode || s.swingType) === "power" ? 0.42 : 0.62;
        ctx.strokeStyle = "rgba(255,255,255,0.28)";
        ctx.setLineDash([4, 4]);
        ctx.lineWidth = 1.4;
        FX.disc(ctx, gpx, gpy, rScale * SZ.w * 0.5, rScale * SZ.h * 0.5);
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

    // 3. Live PCI Reticle (Contact vs Power)
    const pciX = ui.pciX !== undefined ? ui.pciX : (s.pciX || 0);
    const pciY = ui.pciY !== undefined ? ui.pciY : (s.pciY || 0);
    const swingMode = ui.swingMode || s.swingType || s.swingMode || "contact";
    const isPower = swingMode === "power";
    const px = SZ.cx + FX.clamp(pciX, -1.5, 1.5) * (SZ.w * 0.5);
    const py = SZ.cy + FX.clamp(pciY, -1.5, 1.5) * (SZ.h * 0.5);

    const outerRatio = isPower ? 0.42 : 0.62;
    const barrelRatio = isPower ? 0.24 : 0.30;
    const orx = outerRatio * SZ.w * 0.5;
    const ory = outerRatio * SZ.h * 0.5;
    const brx = barrelRatio * SZ.w * 0.5;
    const bry = barrelRatio * SZ.h * 0.5;
    const pulse = FX.view.calm ? 1 : 0.85 + 0.15 * Math.sin(t * 7);

    ctx.save();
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

    // 1. Baseball-9-style Pitch Landing Ring at (tx, ty) shrinking cleanly into ball at flight -> 1.0
    if (flight > 0.04 && flight < 1.12) {
      const clampF = FX.clamp(flight, 0, 1);
      const outerR = FX.lerp(36, 11.5, Math.pow(clampF, 0.9));
      const inSweet = flight >= 0.84 && flight <= 1.06;
      const ringCol = inSweet ? "#ffd54f" : pCol;
      ctx.save();
      // Faint inner target bullseye
      ctx.strokeStyle = "rgba(255,255,255,0.34)";
      ctx.lineWidth = 1.4;
      FX.disc(ctx, tx, ty, 11.5);
      ctx.stroke();
      // Shrinking timing ring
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
    const team = s.half !== "top" && !isBP ? 1 : 0;

    ctx.save();
    if (isBP) {
      // Batting Practice Broadcast Card
      const w = 312, h = 76;
      FX.box(ctx, x, y, w, h, 12);
      FX.ink(ctx, "rgba(8, 15, 30, 0.92)", 1.6, "rgba(0, 229, 255, 0.5)");
      // Header bar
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
      // Full ESPN-Caliber 5-Inning Broadcast Scorebug
      const D = getData();
      const w = 342, h = 76;
      FX.box(ctx, x, y, w, h, 12);
      FX.ink(ctx, "rgba(8, 14, 28, 0.92)", 1.6, "rgba(255,255,255,0.24)");
      // Metallic top sheen
      ctx.fillStyle = "rgba(255,255,255,0.07)";
      ctx.fillRect(x + 10, y + 1, w - 20, 2);

      // Team rows (YOU royal blue, CPU crimson)
      const youBat = s.half === "top";
      FX.box(ctx, x + 7, y + 7, 134, 28, 6);
      FX.ink(ctx, YOU[0], youBat ? 1.5 : 0, "#93c5fd");
      FX.box(ctx, x + 7, y + 41, 134, 28, 6);
      FX.ink(ctx, CPU[0], !youBat ? 1.5 : 0, "#fca5a5");

      // Active batting dot
      FX.disc(ctx, x + 16, youBat ? y + 21 : y + 55, 3);
      ctx.fillStyle = "#ffd54f"; ctx.fill();

      FX.text(ctx, "YOU", x + 25, y + 21.5, { size: 14, weight: 900, font: FONT, align: "left", color: "#fff" });
      FX.text(ctx, "CPU", x + 25, y + 55.5, { size: 14, weight: 900, font: FONT, align: "left", color: "#fff" });
      FX.text(ctx, String(s.score ? s.score[0] : 0), x + 132, y + 21.5, { size: 19, weight: 900, font: FONT, align: "right", color: "#fff" });
      FX.text(ctx, String(s.score ? s.score[1] : 0), x + 132, y + 55.5, { size: 19, weight: 900, font: FONT, align: "right", color: "#fff" });

      // Inning + Half arrow
      const ix = x + 162;
      const inn = s.inning || 1;
      FX.poly(ctx, youBat
        ? [ix - 7, y + 24, ix, y + 14, ix + 7, y + 24]
        : [ix - 7, y + 50, ix, y + 60, ix + 7, y + 50]
      );
      ctx.fillStyle = "#ffd54f"; ctx.fill();
      FX.text(ctx, String(inn) + (inn > (D.innings || 5) ? "★" : ""), ix, y + 38, { size: 16, weight: 900, font: FONT, color: "#fff" });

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

      // B · S · O Lights (4 Balls green, 3 Strikes amber, 3 Outs red)
      const lx = x + 250;
      FX.text(ctx, "B", lx, y + 19, { size: 10.5, weight: 900, font: FONT, color: "#81c784" });
      drawBSODots(ctx, lx + 16, y + 19, s.balls || 0, 4, "#4caf50");

      FX.text(ctx, "S", lx, y + 39, { size: 10.5, weight: 900, font: FONT, color: "#ffd54f" });
      drawBSODots(ctx, lx + 16, y + 39, s.strikes || 0, 3, "#ffb300");

      FX.text(ctx, "O", lx, y + 59, { size: 10.5, weight: 900, font: FONT, color: "#ef9a9a" });
      drawBSODots(ctx, lx + 16, y + 59, (s.outs && s.outs[team]) || 0, 3, "#ef5350");
    }

    // Attached Pitch Radar Tag directly below scorebug
    const activeP = s.pitch || s.lastPitch;
    if (activeP && activeP.type) {
      const pCol = pitchColor(activeP.type);
      const mph = activeP.mph || activeP.type.mph || "";
      const pLbl = (activeP.type.label || "PITCH").toUpperCase() + (mph ? `  ·  ${Math.round(mph)} MPH` : "");
      FX.box(ctx, x + 2, y + 81, 206, 24, 8);
      FX.ink(ctx, "rgba(8, 14, 28, 0.88)", 1.2, pCol);
      FX.disc(ctx, x + 15, y + 93, 4.2);
      ctx.fillStyle = pCol; ctx.fill();
      FX.text(ctx, pLbl, x + 26, y + 93.5, { size: 11.5, weight: 900, font: FONT, align: "left", color: "#f1f5f9", fit: 174 });
    }
    ctx.restore();
  }

  function drawTopRightControls(ctx, s, ui) {
    const v = FX.view;
    const rightX = v.x + v.w - 14;
    const y = v.y + 12;
    const hover = ui.hoverBtn || null;
    const isBP = s.mode === "bp";
    const swingMode = ui.swingMode || s.swingType || s.swingMode || "contact";
    const isPower = swingMode === "power";
    const muted = Boolean(ui.muted);

    // 1. Sound Mute toggle button
    const muteW = 92;
    drawButton(ctx, {
      id: "mute",
      x: rightX - muteW, y, w: muteW, h: 28,
      label: muted ? "MUTED [M]" : "SFX ON [M]",
      style: muted ? "chipOff" : "glass",
      hover: hover === "mute",
      radius: 14, fontSize: 10.5
    });

    // 2. Swing Mode quick toggle button
    const swW = 108;
    drawButton(ctx, {
      id: "swing_mode",
      x: rightX - muteW - 8 - swW, y, w: swW, h: 28,
      label: isPower ? "POWER [P]" : "CONTACT [P]",
      style: isPower ? "power" : "secondary",
      active: true,
      hover: hover === "swing_mode",
      radius: 14, fontSize: 10.5
    });

    // 3. Role pill OR Exit BP clickable button
    if (isBP) {
      const exitW = 86;
      drawButton(ctx, {
        id: "exit_bp",
        x: rightX - muteW - swW - 16 - exitW, y, w: exitW, h: 28,
        label: "EXIT BP",
        style: "danger",
        hover: hover === "exit_bp",
        radius: 14, fontSize: 10.5
      });

      // BP Pitch Filter Strip neatly below top-right controls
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
    } else {
      const roleW = 90;
      const rx = rightX - muteW - swW - 16 - roleW;
      const batting = s.half === "top";
      FX.box(ctx, rx, y, roleW, 28, 14);
      FX.ink(ctx, batting ? YOU[0] : CPU[0], 1.4, "rgba(255,255,255,0.45)");
      FX.text(ctx, batting ? "YOU BAT" : "YOU FIELD", rx + roleW * 0.5, y + 14.5, { size: 10.5, weight: 900, font: FONT, color: "#fff" });

      const menuW = 76;
      drawButton(ctx, {
        id: "go_title",
        x: rightX - menuW, y: y + 34, w: menuW, h: 24,
        label: "MENU [ESC]",
        style: "glass",
        hover: hover === "go_title",
        radius: 12, fontSize: 9.5
      });
    }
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
    const isHR = /HOME RUN/i.test(msg);
    const isGood = /HOME RUN|TRIPLE|DOUBLE|SINGLE|WALK|PERFECT|CAUGHT|BARREL/i.test(msg);
    const isBad = /STRIKEOUT|STRIKE THREE|OUT!|SWING|MISS/i.test(msg);

    const col = barreled ? "#ffd54f" : isHR ? "#ffd54f" : isGood ? "#69f0ae" : isBad ? "#ff7066" : "#e2e8f0";
    const alpha = FX.clamp((s.msgT || 0) * 3.2, 0, 1);

    ctx.save();
    ctx.globalAlpha = alpha;
    if (barreled) {
      // Electric BARRELED! super-tag above banner
      FX.glow(ctx, 480, 134, 150, "#00e5ff", 0.34);
      FX.box(ctx, 396, 102, 168, 22, 11);
      FX.ink(ctx, FX.fade(ctx, 396, 102, 564, 102, ["#00b8d4", "#ffab00", "#00b8d4"]), 1.6, "#ffffff");
      FX.text(ctx, "⚡ BARRELED! ⚡", 480, 113.5, { size: 12.5, weight: 900, font: FONT, color: "#07101f" });
    }
    drawSimpleBanner(ctx, msg, 146, col, barreled);

    // MLB Statcast Telemetry Pill whenever exitVelo > 0
    if (lr.exitVelo && lr.exitVelo > 0) {
      const ev = Math.round(lr.exitVelo);
      const la = Math.round(lr.launchAngle || 0);
      const dist = Math.round(lr.distance || lr.dist || 0);
      const tag = barreled ? "BARRELED" : (lr.timingLabel || lr.timing || (isGood ? "SOLID" : "")).toUpperCase();
      const tagCol = barreled ? "#00e5ff" : (tag === "PERFECT" ? "#ffd54f" : tag === "EARLY" || tag === "LATE" ? "#ffab40" : "#69f0ae");

      const pw = tag ? 344 : 264;
      const px = 480 - pw * 0.5, py = 178;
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
  // 7. POLISHED TITLE SCREEN & ESPN-STYLE GAME OVER BOX SCORE SCREEN
  // =========================================================================

  function drawTitle(ctx, s, ui, t) {
    const D = getData();
    const v = FX.view;
    const hover = ui.hoverBtn || null;

    // Atmospheric radial darkening so typography pops while ballpark stays vivid
    ctx.fillStyle = "rgba(7, 11, 26, 0.48)";
    ctx.fillRect(v.x, v.y, v.w, v.h);

    // Live animated batter on left + floating spinning baseball on right (clear of dugout roof)
    const demoCycle = (t * 0.55) % 1;
    const demoSwing = FX.view.calm ? -1 : (demoCycle > 0.62 ? (demoCycle - 0.62) / 0.28 : -1);
    const demoLoad = FX.view.calm ? 0 : (demoCycle > 0.35 && demoCycle <= 0.62 ? (demoCycle - 0.35) / 0.27 : 0);
    drawBatter(ctx, 144, 520, { colors: YOU, flip: false, swing: demoSwing, load: demoLoad, swingMode: "power", batFlip: false, t, num: "7" });

    const ballX = 836 + (FX.view.calm ? 0 : Math.sin(t * 1.4) * 6);
    const ballY = 336 - (FX.view.calm ? 0 : Math.cos(t * 1.8) * 6);
    FX.glow(ctx, ballX, ballY, 34, "#ffd54f", 0.34);
    drawBaseball(ctx, ballX, ballY, 17, t * 3.5, null, null, false);

    // Radiant stadium title glow
    FX.glow(ctx, 480, 165, 320, "#ffd54f", 0.24);
    FX.glow(ctx, 480, 215, 220, "#00e5ff", 0.12);

    // Layered arcade title emblem
    FX.text(ctx, "FIVE INNING", 480, 128, { size: 62, weight: 900, font: FONT, color: "#fff5d6", line: INK, width: 10 });
    // Shadow depth layer for SLUGGER
    FX.text(ctx, "SLUGGER", 480, 208, { size: 88, weight: 900, font: FONT, color: "#7a3b00", line: INK, width: 14 });
    FX.text(ctx, "SLUGGER", 480, 202, {
      size: 88, weight: 900, font: FONT,
      color: FX.fade(ctx, 480, 160, 480, 240, ["#fff9c4", "#ffd54f", "#ff9100"]),
      line: INK, width: 12
    });

    // Subtitle pill badge
    const subText = (D.subtitle || "ARCADE BASEBALL SHOWDOWN").toUpperCase();
    FX.box(ctx, 320, 252, 320, 26, 13);
    FX.ink(ctx, "rgba(8, 16, 34, 0.86)", 1.4, "rgba(255, 213, 79, 0.55)");
    FX.text(ctx, subText, 480, 265.5, { size: 12.5, weight: 900, font: FONT, color: "#ffe082", fit: 296 });

    // Primary & Secondary Clickable CTA Buttons
    drawButton(ctx, {
      id: "play_game",
      x: 244, y: 300, w: 224, h: 58,
      label: "PLAY 5 INNINGS",
      sub: "YOU vs CPU · Full Showdown",
      style: "primary",
      hover: hover === "play_game",
      radius: 16, fontSize: 18
    });
    drawButton(ctx, {
      id: "play_bp",
      x: 492, y: 300, w: 224, h: 58,
      label: "BATTING PRACTICE",
      sub: "Pick Pitches · Chase Barrels",
      style: "secondary",
      hover: hover === "play_bp",
      radius: 16, fontSize: 17
    });

    // Compact Lifetime Career Stats Ribbon (from ui.lifetimeStats)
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

    const rx = 200, ry = 382, rw = 560, rh = 58;
    FX.box(ctx, rx, ry, rw, rh, 14);
    FX.ink(ctx, "rgba(8, 14, 28, 0.88)", 1.4, "rgba(255,255,255,0.22)");
    const careerCols = [
      ["GAMES", String(games), "#e2e8f0"],
      ["W - L", `${wins}-${losses}`, "#69f0ae"],
      ["AVG", avg, "#93c5fd"],
      ["HR", String(hrs), "#ffd54f"],
      ["BARRELS", String(barrels), "#00e5ff"],
      ["BEST HR", bestHR > 0 ? `${Math.round(bestHR)} FT` : "--", "#ffab40"]
    ];
    const colW = rw / careerCols.length;
    for (let i = 0; i < careerCols.length; i++) {
      const cx = rx + colW * (i + 0.5);
      if (i > 0) {
        ctx.strokeStyle = "rgba(255,255,255,0.10)";
        ctx.beginPath(); ctx.moveTo(rx + colW * i, ry + 10); ctx.lineTo(rx + colW * i, ry + rh - 10); ctx.stroke();
      }
      FX.text(ctx, careerCols[i][0], cx, ry + 18, { size: 9.5, weight: 900, font: FONT, color: "#94a3b8" });
      FX.text(ctx, careerCols[i][1], cx, ry + 39, { size: 16, weight: 900, font: FONT, color: careerCols[i][2], fit: colW - 12 });
    }

    // Clean 2-Line Controls Bar
    FX.box(ctx, 210, 464, 540, 56, 12);
    FX.ink(ctx, "rgba(8, 14, 28, 0.82)", 1.2, "rgba(255,255,255,0.16)");
    FX.text(ctx, "Aim PCI with Mouse  ·  LMB / SPACE: Contact  ·  RMB / SHIFT: Power", 480, 482, { size: 13, weight: 900, font: FONT, color: "#f1f5f9", fit: 516 });
    FX.text(ctx, "Time the Pitch Ring in the Zone  ·  P: Toggle Swing Mode  ·  M: Mute", 480, 504, { size: 12, weight: 700, font: FONT, color: "#94a3b8", fit: 516 });

    // Top-right mute pill also accessible on Title Screen
    const muted = Boolean(ui.muted);
    drawButton(ctx, {
      id: "mute",
      x: v.x + v.w - 106, y: v.y + 12, w: 92, h: 28,
      label: muted ? "MUTED [M]" : "SFX ON [M]",
      style: muted ? "chipOff" : "glass",
      hover: hover === "mute",
      radius: 14, fontSize: 10.5
    });
  }

  function drawGameOver(ctx, s, ui) {
    const v = FX.view;
    const hover = ui.hoverBtn || null;
    const sc0 = s.score ? s.score[0] : 0;
    const sc1 = s.score ? s.score[1] : 0;
    const youWin = sc0 > sc1, tie = sc0 === sc1;
    const col = youWin ? "#69f0ae" : tie ? "#ffd54f" : "#ff6b6b";

    // Trigger celebratory fireworks once when YOU win!
    const winKey = `win_${sc0}_${sc1}_${s.inning}`;
    if (youWin && look.winConfettiKey !== winKey) {
      look.winConfettiKey = winKey;
      FX.fireworks(480, 86);
    }

    ctx.fillStyle = "rgba(5, 9, 20, 0.74)";
    ctx.fillRect(v.x, v.y, v.w, v.h);

    // Main ESPN Broadcast Box Score Card
    const cx = 130, cy = 62, cw = 700, ch = 466;
    FX.box(ctx, cx, cy, cw, ch, 22);
    FX.ink(ctx, "rgba(9, 16, 32, 0.94)", 2.5, col);

    // Winner Banner Header
    FX.glow(ctx, 480, cy + 56, 200, col, 0.22);
    const titleStr = youWin ? "🏆 YOU WIN!" : tie ? "TIE BALLGAME" : "CPU WINS";
    FX.text(ctx, titleStr, 480, cy + 50, { size: 48, weight: 900, font: FONT, color: col, line: INK, width: 7 });
    FX.text(ctx, `FINAL SCORE  ·  YOU ${sc0}  —  ${sc1} CPU`, 480, cy + 92, { size: 15, weight: 900, font: FONT, color: "#cbd5e1" });

    // ESPN-Style Inning-by-Inning Line Score Table
    const st = s.stats || {};
    const ir = Array.isArray(st.inningRuns) && st.inningRuns.length >= 2
      ? st.inningRuns
      : [[0, 0, 0, 0, 0], [0, 0, 0, 0, 0]];
    const D = getData();
    const numInns = Math.max(D.innings || 5, ir[0].length, ir[1].length);
    const youH = Array.isArray(st.hits) ? (st.hits[0] || 0) : (st.hits || 0);
    const cpuH = Array.isArray(st.hits) ? (st.hits[1] || 0) : (st.cpuHits !== undefined ? st.cpuHits : "—");
    const youHR = Array.isArray(st.hrs) ? (st.hrs[0] || 0) : (st.hrs || 0);
    const cpuHR = Array.isArray(st.hrs) ? (st.hrs[1] || 0) : (st.cpuHrs !== undefined ? st.cpuHrs : "—");

    const tx = cx + 32, ty = cy + 120, tw = cw - 64, th = 128;
    FX.box(ctx, tx, ty, tw, th, 12);
    FX.ink(ctx, "rgba(15, 23, 42, 0.92)", 1.4, "rgba(255,255,255,0.22)");

    // Table header bar
    ctx.fillStyle = "rgba(255,255,255,0.08)";
    ctx.fillRect(tx + 2, ty + 2, tw - 4, 34);

    const teamColW = 104;
    const totColW = 54;
    const innAreaW = tw - teamColW - totColW * 3 - 14;
    const innColW = innAreaW / numInns;

    FX.text(ctx, "TEAM", tx + 18, ty + 19, { size: 11.5, weight: 900, font: FONT, align: "left", color: "#94a3b8" });
    for (let i = 0; i < numInns; i++) {
      FX.text(ctx, String(i + 1), tx + teamColW + innColW * (i + 0.5), ty + 19, { size: 12, weight: 900, font: FONT, color: "#94a3b8" });
    }
    const rX = tx + teamColW + innAreaW + 10;
    // Vertical divider before R H HR
    ctx.strokeStyle = "rgba(255,255,255,0.22)";
    ctx.beginPath(); ctx.moveTo(rX - 4, ty + 8); ctx.lineTo(rX - 4, ty + th - 8); ctx.stroke();

    FX.text(ctx, "R", rX + totColW * 0.5, ty + 19, { size: 12.5, weight: 900, font: FONT, color: "#ffd54f" });
    FX.text(ctx, "H", rX + totColW * 1.5, ty + 19, { size: 12.5, weight: 900, font: FONT, color: "#e2e8f0" });
    FX.text(ctx, "HR", rX + totColW * 2.5, ty + 19, { size: 12.5, weight: 900, font: FONT, color: "#00e5ff" });

    // Team rows
    const rows = [
      { label: "YOU", color: YOU[0], textCol: "#93c5fd", runs: ir[0], totalR: sc0, h: youH, hr: youHR },
      { label: "CPU", color: CPU[0], textCol: "#fca5a5", runs: ir[1], totalR: sc1, h: cpuH, hr: cpuHR }
    ];
    for (let r = 0; r < 2; r++) {
      const row = rows[r];
      const ry = ty + 38 + r * 44;
      if (r === 1) {
        ctx.strokeStyle = "rgba(255,255,255,0.10)";
        ctx.beginPath(); ctx.moveTo(tx + 8, ry - 2); ctx.lineTo(tx + tw - 8, ry - 2); ctx.stroke();
      }
      FX.box(ctx, tx + 10, ry + 5, 76, 32, 6);
      ctx.fillStyle = row.color; ctx.fill();
      FX.text(ctx, row.label, tx + 48, ry + 21.5, { size: 14, weight: 900, font: FONT, color: "#ffffff" });

      for (let i = 0; i < numInns; i++) {
        const val = row.runs && row.runs[i] !== undefined ? row.runs[i] : "-";
        FX.text(ctx, String(val), tx + teamColW + innColW * (i + 0.5), ry + 21.5, {
          size: 16, weight: val > 0 ? 900 : 700, font: FONT, color: val > 0 ? "#ffffff" : "#64748b"
        });
      }
      FX.text(ctx, String(row.totalR), rX + totColW * 0.5, ry + 21.5, { size: 19, weight: 900, font: FONT, color: "#ffd54f" });
      FX.text(ctx, String(row.h), rX + totColW * 1.5, ry + 21.5, { size: 16, weight: 900, font: FONT, color: "#f8fafc" });
      FX.text(ctx, String(row.hr), rX + totColW * 2.5, ry + 21.5, { size: 16, weight: 900, font: FONT, color: "#00e5ff" });
    }

    // Statcast Game Highlights Strip
    const barrels = st.barrels || 0;
    const maxEV = st.maxEV || st.maxExitVelo || 0;
    const longestHR = st.longestHr || st.longestHR || st.bestHR || 0;
    const walks = st.walks !== undefined ? st.walks : (st.bb || 0);
    const ks = st.strikeouts !== undefined ? st.strikeouts : (st.ks || 0);

    const hlY = ty + th + 20;
    const hlTiles = [
      ["BARRELS", String(barrels), "#00e5ff"],
      ["MAX EXIT VELO", maxEV > 0 ? `${Math.round(maxEV)} MPH` : "--", "#ffd54f"],
      ["LONGEST HR", longestHR > 0 ? `${Math.round(longestHR)} FT` : "--", "#ffab40"],
      ["WALKS / Ks", `${walks} BB  /  ${ks} K`, "#93c5fd"]
    ];
    const tileW = (tw - 30) / 4;
    for (let i = 0; i < hlTiles.length; i++) {
      const hx = tx + i * (tileW + 10);
      FX.box(ctx, hx, hlY, tileW, 64, 10);
      FX.ink(ctx, "rgba(255,255,255,0.05)", 1.2, "rgba(255,255,255,0.16)");
      FX.text(ctx, hlTiles[i][0], hx + tileW * 0.5, hlY + 20, { size: 10, weight: 900, font: FONT, color: "#94a3b8" });
      FX.text(ctx, hlTiles[i][1], hx + tileW * 0.5, hlY + 44, { size: 18, weight: 900, font: FONT, color: hlTiles[i][2], fit: tileW - 14 });
    }

    // 3 Clickable Action Buttons: PLAY AGAIN [R], BATTING PRACTICE [B], TITLE [T]
    const btnY = hlY + 86;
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

  // =========================================================================
  // 8. MAIN FRAME RENDER PIPELINE
  // =========================================================================

  function drawBackdrop(ctx) {
    const v = FX.view;
    ctx.fillStyle = "#2f7f35";
    ctx.fillRect(v.x - 40, v.y - 40, v.w + 80, v.h + 80);
    if (v.y < -140) {
      ctx.fillStyle = "#090d24";
      ctx.fillRect(v.x - 40, v.y - 40, v.w + 80, -140 - v.y + 42);
    }
    ctx.drawImage(FX.layer("park", 1600, 900, paintPark), -320, -150, 1600, 900);
  }

  function render(ctx, view, s, ui) {
    ui = ui || {};
    buttons.length = 0;

    const v = FX.begin(ctx, SW, SH);
    const t = v.t;

    // 1. Cached ballpark + Live dynamic stadium atmosphere
    drawBackdrop(ctx);
    drawLiveStadium(ctx, s, ui, t);

    // Title Screen
    if (s._title) {
      FX.particles(ctx);
      resetToBaseStage(ctx);
      drawTitle(ctx, s, ui, t);
      FX.post(ctx);
      return;
    }

    // Game Over Box Score Screen
    if (s.status === "gameOver") {
      drawDefense(ctx, s, t);
      FX.particles(ctx);
      resetToBaseStage(ctx);
      drawGameOver(ctx, s, ui);
      FX.post(ctx);
      return;
    }

    // Active Gameplay World Pass
    const D = getData();
    const isBP = s.mode === "bp";
    const batting = isBP || s.half === "top";
    const p = s.pitch;
    const frac = p && p.dur ? (p.t / p.dur) : 0;
    const wf = (p && p.windupFrac) || 0.26;
    const swingMode = ui.swingMode || s.swingType || s.swingMode || "contact";

    // Full 7-man defense & animated baserunners
    drawDefense(ctx, s, t);
    drawBaserunners(ctx, s, t);

    let pitchTargetScreen = null;

    if (batting) {
      // Pitcher delivery on mound
      drawPitcher(ctx, s.phase === "pitch" ? frac : 0, wf, CPU, s.phase === "pitch");

      // Show 2D Strike Zone + Live PCI Reticle during batting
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

      // Fallback bat-flip launch via FX if not already emitted by game.js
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

      // Batter & Catcher/Umpire in foreground
      drawBatter(ctx, PLATE.x - 54, PLATE.y + 10, {
        colors: YOU, flip: false, swing: swingProg, load: loadProg,
        swingMode, batFlip: isBatFlip, t, num: "7"
      });
      drawCatcherAndUmpire(
        ctx, s,
        pitchTargetScreen ? pitchTargetScreen.tx : PLATE.x + 14,
        pitchTargetScreen ? pitchTargetScreen.ty : PLATE.y + 38,
        Boolean(pitchTargetScreen)
      );

    } else {
      // Bottom half: CPU bats, YOU pitch & field
      const cpuWind = s.phase === "fieldWait" ? FX.clamp((t * 0.9) % 1, 0, 1) : 0;
      drawPitcher(ctx, cpuWind, 0.28, YOU, s.phase === "fieldWait");

      // CPU batter on opposite side of plate
      const cpuSwung = s.phase === "fieldSwing" || s.phase === "result";
      drawBatter(ctx, PLATE.x + 54, PLATE.y + 10, {
        colors: CPU, flip: true, swing: cpuSwung ? 1 : -1, load: s.phase === "fieldWait" ? 0.5 : 0,
        swingMode: "contact", batFlip: false, t, num: "24"
      });
      drawCatcherAndUmpire(ctx, s, PLATE.x - 10, PLATE.y + 38, false);

      // Fielding batted ball arc toward outfielder
      if (s.phase === "fieldSwing") {
        const q = FX.clamp((s.fieldT || 0) / (s.fieldDur || 1.5), 0, 1);
        const gx = FX.lerp(PLATE.x, GLOVE.x + 12, q);
        const gy = FX.lerp(PLATE.y - 20, GLOVE.y + 42, q);
        const z = Math.sin(q * Math.PI) * 145;
        drawBaseball(ctx, gx, gy - z, 9 - q * 4.2, t * 20, [[gx - (GLOVE.x - PLATE.x) * 0.05, gy - z + 14], [gx, gy - z]], "#ffe082", gy);
      }
    }

    // World-space VFX particles (bolts, shockwaves, sparks, stars, confetti, bat flips)
    FX.particles(ctx);

    // 2. Unshaken Broadcast HUD & Interactive Controls Pass
    resetToBaseStage(ctx);

    // Compact timing bar at bottom during pitch or fielding catch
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
        pLbl,
        "LMB / SPACE: Contact   ·   RMB / SHIFT: Power"
      );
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
      FX.text(ctx, "CPU AT BAT…", 480, 565.5, { size: 15, weight: 900, font: FONT, color: "#f1f5f9" });
    }

    drawScorebug(ctx, s, ui);
    drawTopRightControls(ctx, s, ui);
    drawHeckles(ctx, ui);
    drawResultBanner(ctx, s);

    // 3. Full-screen Post Pass (impact flashes + subtle stadium lighting vignette)
    FX.post(ctx);
  }

  root.GF_RENDER = { init, render, toStage, hitButton };
})(typeof window !== "undefined" ? window : globalThis);
