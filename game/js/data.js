/*
   Game design data for Five Inning Slugger: pitch arsenal, timing/PCI
   windows, contact tiers, fielding balance, palette, and dugout heckles. */
(function (root) {
  "use strict";

  const DATA = {
    title: "Five Inning Slugger",
    subtitle: "Five innings to win it",
    innings: 5,
    players: [
      { id: "you",  name: "YOU",  isAI: false },
      { id: "cpu",  name: "CPU",  isAI: true,  skill: 0.55 }
    ],
    pitch: {
      windupFrac: 0.26,                // fraction of dur spent in windup/leg-kick before release
      speedMin: 0.88, speedMax: 1.15,  // total dur incl. windup (~0.58s-0.85s flight time)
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
        { role: "1B", x: 682, y: 368 },
        { role: "2B", x: 576, y: 294 },
        { role: "SS", x: 384, y: 294 },
        { role: "3B", x: 278, y: 368 },
        { role: "LF", x: 204, y: 266 },
        { role: "CF", x: 480, y: 250 },
        { role: "RF", x: 756, y: 266 }
      ],
      baseCoords: [[700, 392], [480, 262], [260, 392], [480, 520]], // 1B, 2B, 3B, HOME
      moveSpeed: 215,                  // stage px/sec for mouse-steered fielder
      catchRadius: 34,
      diveRadius: 68,
      diveDur: 0.42,
      diveImpulse: 120,
      throwSweetLo: 0.60,
      throwSweetHi: 0.86,
      throwOvercharge: 0.96,
      throwChargeRate: 1.05,
      throwTimeout: 2.6                // auto-release if player/bot doesn't hold/release in time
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
      ]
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
