/*
   Game design data for Five Inning Slugger: pitch arsenal, timing/PCI
   windows, contact tiers, fielding balance, palette, and dugout heckles. */
(function (root) {
  "use strict";

  const DATA = {
    title: "Slug City",
    subtitle: "Arcade Baseball · 5 Innings to Win It",
    innings: 5,
    players: [
      { id: "you",  name: "YOU",  isAI: false },
      { id: "cpu",  name: "CPU",  isAI: true,  skill: 0.55 }
    ],
    pitch: {
      windupFrac: 0.40,                // fraction of dur spent in windup/leg-kick before release
      speedMin: 1.24, speedMax: 1.52,  // total dur incl. windup (~0.52s-0.60s windup + ~0.74s-0.92s flight)
      strikeRate: 0.72,                // standard game strike probability
      bpStrikeRate: 0.92,              // batting practice strike probability
      types: [
        { id: "fastball", label: "4-SEAM", short: "FB", w: 0.34, breakX:  0.04, breakY: -0.06, speedMul: 1.12, mphMin: 94, mphMax: 99, spin: 18, color: "#ff6b6b" },
        { id: "sinker",   label: "SINKER", short: "SI", w: 0.18, breakX: -0.18, breakY:  0.28, speedMul: 1.05, mphMin: 91, mphMax: 95, spin: 15, color: "#ffa94d" },
        { id: "slider",   label: "SLIDER", short: "SL", w: 0.18, breakX:  0.36, breakY:  0.20, speedMul: 0.95, mphMin: 84, mphMax: 89, spin: 26, color: "#ffd43b" },
        { id: "curve",    label: "CURVE",  short: "CB", w: 0.16, breakX:  0.22, breakY:  0.44, speedMul: 0.84, mphMin: 77, mphMax: 82, spin: 30, color: "#69db7c" },
        { id: "changeup", label: "CHANGE", short: "CH", w: 0.14, breakX: -0.14, breakY:  0.24, speedMul: 0.80, mphMin: 81, mphMax: 85, spin: 10, color: "#4dabf7" }
      ]
    },
    swing: {
      strikeZone: 0.86,                // fraction of dur when ball crosses home plate
      windowBarrel: 0.036,
      windowPerfect: 0.065,
      windowGood: 0.115,
      windowFoul: 0.175,
      pci: {
        contact: { radius: 0.62, barrelRadius: 0.30, powerMul: 0.95, hrBoost: 0 },
        power:   { radius: 0.42, barrelRadius: 0.24, powerMul: 1.18, hrBoost: 0.20 },
        bunt:    { radius: 0.78, barrelRadius: 0,    powerMul: 0.32, hrBoost: 0 }
      }
    },
    pitching: {
      fightDur: 0.68,                  // seconds of active cursor-fight windup before release
      flightDur: 0.56,                 // seconds ball flies to CPU batter
      selectAutoSec: 5.5,              // auto-lock timer so headless bots / idle players never stall
      staminaDrain: { fastball: 0.028, sinker: 0.026, slider: 0.024, curve: 0.022, changeup: 0.016 },
      staminaRecover: 0.09,            // between innings
      staminaMin: 0.15,
      driftBase: { fastball: 1.55, sinker: 1.75, slider: 2.05, curve: 2.25, changeup: 1.45 },
      dotRadius: 0.24,
      goodRadius: 0.52,                // distance from target at release
      cpuChaseRate: 0.32,
      cpuTwoStrikeChaseRate: 0.48      // imperfect AI plate discipline
    },
    contact: {
      barreled: { power: 1.25, label: "BARRELED!", color: "#ffd43b" },
      perfect:  { power: 1.00, label: "PERFECT!",  color: "#7ee08a" },
      good:     { power: 0.72, label: "SOLID",     color: "#7ec8e8" },
      late:     { power: 0.48, label: "LATE",      color: "#ffa94d" },
      early:    { power: 0.42, label: "EARLY",     color: "#ffa94d" },
      foul:     { power: 0.20, label: "FOUL",      color: "#c8c0d4" },
      whiff:    { power: 0.00, label: "WHIFF",     color: "#ff6a55" }
    },
    fielding: {
      window: 0.16,                    // seconds for perfect pickup
      good: 0.30,
      aiHitChance: 0.42,               // chance AI puts ball in play per PA
      aiHomeRun: 0.10,                 // of hits, fraction are HRs
      fielderCoords: [
        { role: "P",  x: 480, y: 368 },
        { role: "1B", x: 636, y: 342 },
        { role: "2B", x: 568, y: 298 },
        { role: "SS", x: 392, y: 298 },
        { role: "3B", x: 324, y: 342 },
        { role: "LF", x: 228, y: 226 },
        { role: "CF", x: 480, y: 194 },
        { role: "RF", x: 732, y: 226 }
      ],
      baseCoords: [[668, 396], [480, 304], [292, 396], [480, 500]], // 1B, 2B, 3B, HOME
      fielderSpeed: 238,               // stage px/sec for responsive curved-outfield fielding
      moveSpeed: 238,                  // alias kept for compatibility
      catchRadius: 36,
      diveRadius: 72,
      diveDur: 0.42,
      diveImpulse: 120,
      throwSweetLo: 0.60,
      throwSweetHi: 0.86,
      throwOvercharge: 0.96,
      throwChargeRate: 1.05,
      throwWaitTimeout: 2.35,          // time to charge Hold-SPACE / Hold-THROW before auto-release
      throwTimeout: 2.35,              // alias kept for compatibility
      gravZ: 340,                      // real-time 3D vertical gravity (px/s^2)
      runnerBaseSpeed: 0.40,           // real-time live baserunner speed (bases/sec)
      throwSpeedPx: 640,               // base fielder throw speed (px/s)
      laserSpeedMul: 1.32,             // laser throw velocity multiplier
      autoInfieldSpeedMul: 1.12        // auto-infield grounder intercept speed multiplier
    },
    bases: { count: 3 },
    heckles: {
      idle: [
        "HEY BATTER BATTER!",
        "SWING BATTER!",
        "NO BATTER IN THERE!",
        "HUM IT IN THERE!",
        "PITCHER'S GOT A RUBBER ARM!",
        "WATCH THE DIRT!"
      ],
      strike: [
        "SWING!",
        "TAKE THE BAT OFF YOUR SHOULDER!",
        "FREEZE FRAME!",
        "PAINTED THE CORNER!",
        "YOU'RE LOOKING AT IT!"
      ],
      barrel: [
        "CRUSHED IT!",
        "ABSOLUTE LASER!",
        "SCORCHED OFF THE BAT!",
        "NO DOUBT ABOUT THAT CONTACT!",
        "BARREL CITY!"
      ],
      hr: [
        "THAT BALL HAD A FAMILY!",
        "SEE YA LATER!",
        "UPPER DECK MOONSHOT!",
        "TOUCH 'EM ALL!",
        "GOODBYE BASEBALL!"
      ],
      walk: [
        "GOOD EYE!",
        "TAKE YOUR BASE!",
        "IRON DISCIPLINE!",
        "PITCHER'S SCARED!"
      ],
      out: [
        "SIT DOWN!",
        "GRAB SOME PINE!",
        "BETTER LUCK NEXT INNING!",
        "RING 'EM UP!"
      ],
      cpuOut: [
        "WEB GEM!",
        "HIGHLIGHT REEL!",
        "LEATHER FLASH!",
        "DENIED!",
        "GOLDEN GLOVE!"
      ],
      dot: [
        "PAINTED THE CORNER!",
        "ON THE BLACK!",
        "SURGICAL PRECISION!",
        "ABSOLUTE FILTH!"
      ],
      dive: [
        "WEB GEM!",
        "FULL EXTENSION!",
        "HIGHLIGHT REEL GRAB!",
        "ROBBED 'EM!"
      ],
      dp: [
        "TWO FOR THE PRICE OF ONE!",
        "TWIN KILLING!",
        "AROUND THE HORN!",
        "TURN TWO!"
      ],
      steal: [
        "SWIPED IT!",
        "SPEED KILLS!",
        "BLINK AND YOU MISSED IT!",
        "WHEELS ON THE BASEPATHS!"
      ],
      bunt: [
        "SMALL BALL!",
        "TEXTBOOK BUNT!",
        "DEADENED IT!",
        "MANUFACTURING RUNS!"
      ],
      hbp: [
        "WATCH IT!",
        "HEY! THAT'S CHIN MUSIC!",
        "THROW IT OVER THE PLATE!",
        "UMP! WARN THE MOUND!"
      ],
      brawl: [
        "CHARGE THE MOUND!",
        "BENCHES ARE CLEARING!",
        "DROP THE GLOVES!",
        "WE GOT A DONNYBROOK!"
      ],
      dugout_win: [
        "BOTTLE FLIP GOAT!",
        "DUGOUT VIBES IMMACULATE!",
        "LOCKED IN NOW!",
        "RALLY CAPS ON!"
      ],
      dugout_pop: [
        "POPPED ALL OVER HIS FACE!",
        "GET A TOWEL!",
        "STICKY SITUATION!",
        "TOO MUCH AIR, ROOK!"
      ]
    },
    brawl: {
      hbpZoneX: 1.24,
      maxDur: 16,
      youMaxHp: 100,
      cpuMaxHp: 100,
      jabDmg: 14,
      hookDmg: 22,
      counterMul: 1.6,
      cpuDmg: 16,
      punchCooldown: 0.34,
      stunDur: 0.32
    },
    dugout: {
      games: ["bottle_flip", "bubblegum", "wheel"],
      autoTimeout: 6.5,
      buffs: {
        barrel_boost:  { id: "barrel_boost",  label: "+6% BARREL ZONE",    short: "BARREL +6%",   contactMul: 1.06, barrelMul: 1.15, powerBonus: 0, controlMul: 1.0,  hrBoost: 0.04, inningsLeft: 1 },
        power_boost:   { id: "power_boost",   label: "+8% POWER SURGE",    short: "POWER +8%",    contactMul: 1.0,  barrelMul: 1.0,  powerBonus: 5, controlMul: 1.0,  hrBoost: 0.12, inningsLeft: 1 },
        control_boost: { id: "control_boost", label: "+15% PITCH CONTROL", short: "CONTROL +15%", contactMul: 1.0,  barrelMul: 1.0,  powerBonus: 0, controlMul: 0.85, hrBoost: 0,    inningsLeft: 1 },
        hot_bat:       { id: "hot_bat",       label: "HOT BAT +10% HR",    short: "HOT BAT!",     contactMul: 1.08, barrelMul: 1.12, powerBonus: 4, controlMul: 1.0,  hrBoost: 0.10, inningsLeft: 1 },
        seeds:         { id: "seeds",         label: "SUNFLOWER SEEDS",    short: "SEEDS +1",     contactMul: 1.02, barrelMul: 1.0,  powerBonus: 1, controlMul: 1.0,  hrBoost: 0,    inningsLeft: 1 }
      }
    },
    customizer: {
      teamColors: [
        ["royal",     "ROYAL BLUE",      "#1d63dc", "#f1f5f9", "#0e3b8c", "#60a5fa"],
        ["teal",      "MARINER TEAL",    "#00838f", "#f1f5f9", "#004d57", "#4dd0e1"],
        ["crimson",   "CARDINAL RED",    "#c62828", "#f8fafc", "#7f0000", "#ff8a80"],
        ["gold",      "SLUGGER GOLD",    "#d97706", "#fef9c3", "#78350f", "#fde047"],
        ["emerald",   "OAKLAND GREEN",   "#15803d", "#f1f5f9", "#052e16", "#69f0ae"],
        ["purple",    "MOUNTAIN PURPLE", "#6d28d9", "#f8fafc", "#3b0764", "#c4b5fd"],
        ["pinstripe", "BRONX NAVY",      "#1e293b", "#f8fafc", "#0f172a", "#94a3b8"],
        ["cyber",     "NEON CYBER",      "#0284c7", "#0f172a", "#082f49", "#00e5ff"]
      ],
      batStyles: [
        { id: "ash",           name: "CLASSIC ASH",   top: "#e6c387", mid: "#c89d54", bot: "#966d2e", grip: "#231c18" },
        { id: "maple_black",   name: "BLACK MAPLE",   top: "#3b3f4a", mid: "#22252d", bot: "#111318", grip: "#c62828" },
        { id: "gold_slugger",  name: "GOLD SLUGGER",  top: "#fff099", mid: "#f5be2e", bot: "#b47b08", grip: "#1c1917" },
        { id: "electric_cyan", name: "ELECTRIC CYAN", top: "#80f6ff", mid: "#00bcd4", bot: "#006064", grip: "#0f172a" }
      ],
      skinTones: ["#f5d0b5", "#f1c9a5", "#d9a074", "#b5784d", "#8d5b3c", "#5e3a24"],
      hairStyles: ["fade", "flow", "dreads", "pompadour", "spiky", "surfer", "braids", "buzz", "curls"],
      facialHairs: ["none", "goatee", "mustache", "beard"],
      eyewears: ["none", "cyan_shades", "amber_glasses", "aviators", "eyeblack", "round_shades", "gold_visor", "rose_shades", "clear_glasses", "shades"],
      jewelries: ["none", "gold_chain", "iced_chain", "rope_chain", "studs_chain"],
      stances: ["balanced", "open", "closed", "crouched"],
      funNames: [
        "Ricky Rockets", "Mateo Vega", "Marcus Vance", "Dante Cruz",
        "Kenji Sato", "Trey Callahan", "Devon Brooks", "Carlos Mendez",
        "Jaxon Cole", "Ace Maverick", "Kobe Reyes", "Vicente Ortiz",
        "Babe Blitz", "Duke Diamond", "Clutch Carter", "Jett Jackson",
        "Nico Alvarez", "Miles Sterling"
      ]
    },
    ballparks: [
      {
        id: "slug_city",
        name: "SLUG CITY PARK",
        subtitle: "Classic Dusk Broadcast",
        wallMul: 1.0,
        windX: 0.0,
        windLabel: "CALM",
        turfMul: 1.0,
        dims: [330, 405, 330],
        unlockCost: 0,
        skyTop: "#0e1530",
        skyMid: "#1e2e5c",
        skyBot: "#d96b43",
        wallColor: "#14532d",
        accent: "#ffd54f"
      },
      {
        id: "sandlot",
        name: "SUNSET SANDLOT",
        subtitle: "Short Porch · Hitter's Haven",
        wallMul: 0.90,
        windX: 0.14,
        windLabel: "OUT 11 MPH",
        turfMul: 1.05,
        dims: [312, 390, 308],
        unlockCost: 0,
        skyTop: "#2c1230",
        skyMid: "#8c2d3d",
        skyBot: "#ff9e44",
        wallColor: "#7c2d12",
        accent: "#fb923c"
      },
      {
        id: "harbor",
        name: "HARBOR BAY PIER",
        subtitle: "Deep Alleys · Ocean Crosswind",
        wallMul: 1.08,
        windX: -0.12,
        windLabel: "CROSS 14 MPH",
        turfMul: 0.96,
        dims: [342, 418, 336],
        unlockCost: 150,
        skyTop: "#071a2f",
        skyMid: "#0d3b66",
        skyBot: "#38bdf8",
        wallColor: "#0f3d56",
        accent: "#38bdf8"
      },
      {
        id: "dome",
        name: "NEON SKYLINE DOME",
        subtitle: "Fast Turf · Indoor Cyber Arena",
        wallMul: 0.97,
        windX: 0.0,
        windLabel: "DOME (0 MPH)",
        turfMul: 1.14,
        dims: [326, 402, 326],
        unlockCost: 250,
        skyTop: "#090418",
        skyMid: "#1d0f40",
        skyBot: "#6d28d9",
        wallColor: "#1e1b4b",
        accent: "#e879f9"
      }
    ],
    league: {
      tiers: [
        { id: "rookie", name: "ROOKIE LEAGUE", games: 6,  cpuSkill: 0.45, rewardWin: 60,  rewardLoss: 25, champBonus: 200 },
        { id: "pro",    name: "PRO LEAGUE",    games: 8,  cpuSkill: 0.62, rewardWin: 95,  rewardLoss: 35, champBonus: 350 },
        { id: "legend", name: "LEGEND LEAGUE", games: 10, cpuSkill: 0.80, rewardWin: 140, rewardLoss: 50, champBonus: 600 }
      ],
      rivals: [
        { id: "meteors", name: "Metro Meteors",  short: "MET", ballpark: "slug_city", colors: ["#dc2626", "#f8fafc", "#7f1d1d", "#f87171"], skillOffset: -0.04 },
        { id: "sharks",  name: "Harbor Sharks",  short: "SHK", ballpark: "harbor",    colors: ["#0284c7", "#e0f2fe", "#0c4a6e", "#38bdf8"], skillOffset:  0.00 },
        { id: "bandits", name: "Sunset Bandits", short: "BAN", ballpark: "sandlot",   colors: ["#ea580c", "#fff7ed", "#7c2d12", "#fb923c"], skillOffset: -0.02 },
        { id: "knights", name: "Neon Knights",   short: "KNI", ballpark: "dome",      colors: ["#9333ea", "#faf5ff", "#4c1d95", "#e879f9"], skillOffset:  0.04 },
        { id: "hammers", name: "Iron Hammers",   short: "HAM", ballpark: "slug_city", colors: ["#475569", "#f1f5f9", "#1e293b", "#94a3b8"], skillOffset:  0.02 },
        { id: "kings",   name: "Crown Kings",    short: "KNG", ballpark: "dome",      colors: ["#ca8a04", "#fefce8", "#713f12", "#facc15"], skillOffset:  0.07 }
      ],
      upgrades: [
        { id: "power",    name: "TEAM POWER +3",    stat: "power",   amount: 3, cost: 120 },
        { id: "contact",  name: "TEAM CONTACT +3",  stat: "contact", amount: 3, cost: 120 },
        { id: "speed",    name: "TEAM SPEED +3",    stat: "speed",   amount: 3, cost: 100 },
        { id: "pitching", name: "PITCH CONTROL +4", stat: "control", amount: 4, cost: 130 }
      ]
    },
    derby: {
      maxOuts: 10,
      basePoints: 100,
      streakBonus: 50,
      fireballStreak: 3,
      fireballMult: 2,
      strikeRate: 0.98
    },
    modes: {
      inningOptions: [3, 5, 9],
      mercyLead: 10,
      mercyMinInning: 3
    },
    colors: {
      sky: "#7ec8e8",
      skyTop: "#2c6ea8",
      skyHorizon: "#a8dcf0",
      grass: "#3f8a3c",
      grassDark: "#2e6d2c",
      grassLight: "#4fa248",
      dirt: "#a8763c",
      dirtDark: "#855928",
      wall: "#1d4b3a",
      wallLine: "#f4d35e",
      chalk: "#f5f1e6",
      ink: "#f0e6d2",
      dim: "#9a8fb0",
      good: "#7ee08a",
      bad: "#ff6a55",
      gold: "#ffd43b",
      amber: "#ffa94d",
      accent: "#4dabf7",
      ball: "#fff2c8",
      bat: "#c8a23c",
      glove: "#8a5a2e",
      hudBg: "rgba(16, 22, 34, 0.84)",
      hudBorder: "rgba(240, 230, 210, 0.25)",
      strike: "#ff6b6b",
      ballDot: "#69db7c",
      pci: "rgba(255, 212, 59, 0.75)",
      pciBarrel: "rgba(255, 107, 107, 0.90)"
    }
  };

  root.GF_DATA = DATA;
  if (typeof module !== "undefined" && module.exports) module.exports = DATA;
})(typeof window !== "undefined" ? window : globalThis);
