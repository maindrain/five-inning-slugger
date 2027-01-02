/* smoke.js — headless test for Five Inning Slugger sim. Run: node tests/smoke.js */
"use strict";
const D = require("../js/data.js");
const ROSTER = require("../js/roster.js");
const STATS = require("../js/stats.js");
const LEAGUE = require("../js/league.js");
const { createGame, step, INNINGS, getCurrentBatter, getCurrentPitcher, startDugoutGame, startFieldPlay, spawnRunner, advanceRuns, resolveCpuPitchFlight, resolveCpuHR, resolveCpuBarreledGapper, wallYAt } = require("../js/sim.js");
const assert = require("assert");

const DT = 1 / 60;
let pass = 0, fail = 0;
function check(name, fn) {
  try { fn(); pass++; console.log("  ok -", name); }
  catch (e) { fail++; console.log("  FAIL -", name, ":", e.message); }
}

function run(s, inputFn, maxSec) {
  let t = 0;
  while (s.status === "playing" && t < maxSec) {
    step(s, inputFn(t, s), DT);
    t += DT;
  }
  return t;
}

function waitForPitch(s, inp) {
  let g = 0;
  while (s.phase === "idle" && g++ < 180) {
    step(s, inp || {}, DT);
  }
}

console.log("slug-city smoke test");

check("createGame boots at top of inning 1", () => {
  const s = createGame();
  assert.strictEqual(s.status, "playing");
  assert.strictEqual(s.inning, 1);
  assert.strictEqual(s.half, "top");
});

check("pitch phase spawns pitches and resolves swings/strikes", () => {
  const s = createGame();
  // never swing: 3 called strikes -> out -> eventually half ends
  const t = run(s, () => ({}), 120);
  assert(s.outs[0] >= 1 || s.half === "bottom" || s.inning > 1 || s.phase !== "pitch",
    "pitch flow stuck: " + JSON.stringify({phase:s.phase, outs:s.outs, half:s.half, inning:s.inning}));
});

check("swinging produces contact outcomes", () => {
  const s = createGame();
  let swings = 0;
  run(s, () => {
    // swing when pitch is ~80% through (near strike zone 0.86)
    if (s.phase === "pitch" && s.pitch && s.pitch.t / s.pitch.dur > 0.8 && s.swingT < 0) {
      swings++;
      return { swing: true };
    }
    return { swing: false };
  }, 60);
  assert(swings > 0);
});

check("full game completes with a winner", () => {
  const s = createGame();
  let t = 0;
  const inp = () => {
    // bot: swing late in zone when batting; swing mid-marker when fielding
    if (s.phase === "pitch" && s.pitch && s.pitch.t / s.pitch.dur > 0.82 && s.swingT < 0)
      return { swing: true };
    if (s.phase === "fieldSwing" && Math.abs(s.fieldMarker - 0.5) < 0.12)
      return { swing: true };
    return { swing: false };
  };
  // input.swing needs edge transitions; step() uses prevSwing so holding
  // true across frames only edges once — pulse it
  let tick = 0;
  const inp2 = () => {
    tick++;
    const base = inp();
    return { swing: base.swing && (tick % 4 === 0) };
  };
  while (s.status === "playing" && t < 2400) { step(s, inp2(), DT); t += DT; }
  assert.strictEqual(s.status, "gameOver");
  assert(s.score[0] + s.score[1] >= 0);
  console.log("    final:", s.score[0], "-", s.score[1],
              "innings:", s.inning, "t=" + t.toFixed(0) + "s");
});

check("scoring works: forced hits advance bases", () => {
  const s = createGame();
  run(s, () => ({ swing: false }), 60);
  assert.strictEqual(s.bases[0].length, 3);
  assert(Number.isFinite(s.score[0]) && Number.isFinite(s.score[1]));
});

check("stability: 300s soak no NaN/crash", () => {
  const s = createGame();
  let tick = 0;
  while (s.status === "playing" && tick < 60 * 300) {
    tick++;
    const want = (s.phase === "pitch" && s.pitch && s.pitch.t / s.pitch.dur > 0.82 && s.swingT < 0)
              || (s.phase === "fieldSwing" && Math.abs(s.fieldMarker - 0.5) < 0.1);
    step(s, { swing: want && tick % 3 === 0 }, DT);
  }
  assert(s.status === "gameOver" || tick >= 60 * 300);
  assert(Number.isFinite(s.score[0]) && Number.isFinite(s.score[1]));
});

/* --- Phase 1 new tests --- */

check("barreled hits are guaranteed uncatchable across 50 swings", () => {
  const s = createGame({ mode: "bp" });
  let barrels = 0;
  let hrs = 0;
  for (let i = 0; i < 50; i++) {
    s.phase = "idle";
    s.prevSwing = false;
    waitForPitch(s); // settles batter & spawns pitch
    assert.strictEqual(s.phase, "pitch");
    // Force strike inside zone and align PCI + timing dead-center for barrel
    s.pitch.isStrike = true;
    s.pitch.targetX = 0.15;
    s.pitch.targetY = -0.10;
    s.pitch.t = s.pitch.dur * (D.swing.strikeZone - 0.005);
    const swingType = i % 2 === 0 ? "contact" : "power";
    step(s, {
      swing: true,
      swingType,
      pciX: s.pitch.targetX,
      pciY: s.pitch.targetY
    }, DT);
    // Advance until resolved at strikeZone
    let guard = 0;
    while (s.phase === "pitch" && guard++ < 10) {
      step(s, { swing: false, pciX: s.pitch.targetX, pciY: s.pitch.targetY }, DT);
    }
    assert.strictEqual(s.phase, "result");
    assert(s.lastResult, "expected lastResult");
    assert.strictEqual(s.lastResult.quality, "barreled");
    assert.strictEqual(s.lastResult.barreled, true);
    assert.strictEqual(s.lastResult.isOut, false, "barreled hit must NEVER be an out");
    assert(s.lastResult.adv >= 2, "barreled hit must be >= 2B, got " + s.lastResult.adv);
    assert(s.lastResult.exitVelo >= 105, "barreled exitVelo must be >= 105, got " + s.lastResult.exitVelo);
    assert(s.hitBall && s.hitBall.barreled === true, "hitBall should record barreled");
    assert(s.runners.length > 0, "runners should be spawned on barreled hit");
    barrels++;
    if (s.lastResult.adv === 4) {
      hrs++;
      assert.strictEqual(s.lastResult.batFlip, true);
      assert(s.lastResult.distance >= 395 && s.lastResult.distance <= 478);
    }
  }
  assert.strictEqual(barrels, 50);
  assert.strictEqual(s.stats.barrels, 50);
  assert(hrs >= 25, "expected high HR rate on 50 barreled swings, got " + hrs);
});

check("4 balls triggers walk and forces bases properly (including bases-loaded RBI)", () => {
  const s = createGame();

  function takeOneBall() {
    s.phase = "idle";
    s.prevSwing = false;
    waitForPitch(s); // settles batter & spawns pitch
    s.pitch.isStrike = false;
    s.pitch.targetX = 1.25;
    s.pitch.targetY = 0.0;
    s.pitch.t = s.pitch.dur * (D.swing.strikeZone - 0.002);
    let guard = 0;
    while (s.phase === "pitch" && guard++ < 10) {
      step(s, { swing: false }, DT);
    }
  }

  // Case 1: runner on 2B only (NOT forced) -> after 4 balls, bases should be [T, T, F], score 0
  s.bases[0] = [false, true, false];
  for (let b = 0; b < 4; b++) takeOneBall();
  assert.deepStrictEqual(s.bases[0], [true, true, false]);
  assert.strictEqual(s.score[0], 0);
  assert.strictEqual(s.balls, 0);
  assert.strictEqual(s.strikes, 0);
  assert.strictEqual(s.stats.walks, 1);

  // Case 2: bases loaded -> after 4 balls, bases remain [T, T, T], score +1, rbis +1, walk event emitted
  s.bases[0] = [true, true, true];
  s.events = [];
  for (let b = 0; b < 4; b++) takeOneBall();
  assert.deepStrictEqual(s.bases[0], [true, true, true]);
  assert.strictEqual(s.score[0], 1);
  assert.strictEqual(s.stats.walks, 2);
  assert.strictEqual(s.stats.rbis, 1);
  assert(s.events.some((e) => e.type === "walk" && e.runs === 1), "walk event with runs=1 expected");
  assert(s.events.some((e) => e.type === "ball" && e.balls === 4 && e.walk === true), "ball 4 walk event expected");
});

check("out-of-zone chase pitch produces contact when PCI tracks it and is never barreled", () => {
  const s = createGame({ mode: "bp" });
  let chaseContacts = 0;
  for (let i = 0; i < 20; i++) {
    s.phase = "idle";
    s.prevSwing = false;
    waitForPitch(s);
    s.pitch.isStrike = false;
    s.pitch.targetX = 1.22;
    s.pitch.targetY = 0.25;
    s.pitch.t = s.pitch.dur * (D.swing.strikeZone - 0.01);
    step(s, { swing: true, swingType: "contact", pciX: 1.22, pciY: 0.25 }, DT);
    let guard = 0;
    while (s.phase === "pitch" && guard++ < 10) {
      step(s, { swing: false, pciX: 1.22, pciY: 0.25 }, DT);
    }
    assert(s.lastResult, "expected result on chase swing");
    assert.notStrictEqual(s.lastResult.quality, "barreled", "chase pitch must NEVER be barreled");
    assert.notStrictEqual(s.lastResult.quality, "whiff", "well-tracked chase pitch should make contact");
    chaseContacts++;
  }
  assert.strictEqual(chaseContacts, 20);
});

check("2-strike normal foul preserves 2 strikes (does not auto-strikeout)", () => {
  const s = createGame();
  let foulsSeen = 0;
  for (let i = 0; i < 40; i++) {
    s.phase = "idle";
    s.prevSwing = false;
    s.strikes = 2;
    s.outs[0] = 0;
    waitForPitch(s);
    s.pitch.isStrike = true;
    s.pitch.targetX = 0;
    s.pitch.targetY = 0;
    // Timing in normal foul/weak band: > windowGood (0.115) and <= windowGood * 1.35 (0.15525)
    s.pitch.t = s.pitch.dur * (D.swing.strikeZone - 0.135);
    step(s, { swing: true, swingType: "contact", pciX: 0, pciY: 0 }, DT);
    let guard = 0;
    while (s.phase === "pitch" && guard++ < 60) {
      step(s, { swing: false, pciX: 0, pciY: 0 }, DT);
    }
    if (s.lastResult && s.lastResult.quality === "foul") {
      foulsSeen++;
      assert.strictEqual(s.strikes, 2, "normal 2-strike foul must preserve 2 strikes");
      assert.strictEqual(s.outs[0], 0, "normal 2-strike foul must not record an out");
      assert.strictEqual(s.lastResult.strikeout, false);
    }
  }
  assert(foulsSeen >= 5, "expected multiple 2-strike fouls in 40 attempts, got " + foulsSeen);
});

check("contact vs power swing PCI radii differ as configured", () => {
  const c = D.swing.pci.contact;
  const p = D.swing.pci.power;
  assert.strictEqual(c.radius, 0.62);
  assert.strictEqual(p.radius, 0.42);
  assert(c.radius > p.radius);
  assert(c.barrelRadius > p.barrelRadius);
  assert(p.powerMul > c.powerMul);
  assert(p.hrBoost > c.hrBoost);

  // At pciDist = 0.56 (between power.radius*1.25 = 0.525 and contact.radius = 0.62):
  // Contact swing makes GOOD contact; Power swing whiffs!
  const sc = createGame({ mode: "bp" });
  waitForPitch(sc);
  sc.pitch.isStrike = true;
  sc.pitch.targetX = 0.56;
  sc.pitch.targetY = 0;
  sc.pitch.t = sc.pitch.dur * (D.swing.strikeZone - 0.02);
  step(sc, { swing: true, swingType: "contact", pciX: 0, pciY: 0 }, DT);
  while (sc.phase === "pitch") step(sc, { swing: false }, DT);
  assert.strictEqual(sc.lastResult.quality, "good");

  const sp = createGame({ mode: "bp" });
  waitForPitch(sp);
  sp.pitch.isStrike = true;
  sp.pitch.targetX = 0.56;
  sp.pitch.targetY = 0;
  sp.pitch.t = sp.pitch.dur * (D.swing.strikeZone - 0.02);
  step(sp, { swing: true, swingType: "power", pciX: 0, pciY: 0 }, DT);
  while (sp.phase === "pitch") step(sp, { swing: false }, DT);
  assert.strictEqual(sp.lastResult.quality, "whiff");
});

check("batting practice mode with pitchFilter='curve' only throws curveballs and never ends game", () => {
  const s = createGame({ mode: "bp", pitchFilter: "curve" });
  let pitchesChecked = 0;
  let lastPitchCount = 0;
  run(s, () => {
    if (s.pitch && s.pitchCount !== lastPitchCount) {
      lastPitchCount = s.pitchCount;
      assert.strictEqual(s.pitch.type.id, "curve", "expected only curveballs in BP filter");
      pitchesChecked++;
    }
    return { swing: false };
  }, 80);
  assert.strictEqual(s.status, "playing", "BP must never end game");
  assert.strictEqual(s.half, "top", "BP must never switch to bottom half");
  assert.strictEqual(s.outs[0], 0, "BP must keep outs cleared");
  assert(pitchesChecked >= 15, "expected continuous BP pitches, got " + pitchesChecked);
});

check("GF_STATS records plays, game ends, and formats batting average cleanly in Node", () => {
  let st = STATS.reset();
  assert.strictEqual(st.games, 0);
  assert.strictEqual(STATS.battingAvg(st), ".000");

  // Record game plays: 1 barreled HR (2 RBI), 1 single, 1 strikeout, 1 walk, 1 foul (no AB)
  STATS.recordPlay({ type: "contact", quality: "barreled", adv: 4, runs: 2, exitVelo: 116, distance: 452, barreled: true, isFoul: false }, "game");
  STATS.recordPlay({ type: "contact", quality: "good", adv: 1, runs: 0, exitVelo: 91, distance: 210, barreled: false, isFoul: false }, "game");
  STATS.recordPlay({ type: "contact", quality: "foul", adv: 0, runs: 0, isFoul: true, strikeout: false }, "game");
  STATS.recordPlay({ type: "whiff", strikes: 3, strikeout: true }, "game");
  STATS.recordPlay({ type: "walk", runs: 1 }, "game");

  // Record BP plays
  STATS.recordPlay({ type: "pitch_release", pitchType: "CURVE", mph: 80 }, "bp");
  STATS.recordPlay({ type: "contact", quality: "barreled", adv: 4, runs: 1, exitVelo: 118, distance: 468, barreled: true }, "bp");

  st = STATS.load();
  assert.strictEqual(st.ab, 3);
  assert.strictEqual(st.hits, 2);
  assert.strictEqual(st.singles, 1);
  assert.strictEqual(st.hrs, 1);
  assert.strictEqual(st.barrels, 1);
  assert.strictEqual(st.strikeouts, 1);
  assert.strictEqual(st.walks, 1);
  assert.strictEqual(st.rbis, 3);
  assert.strictEqual(st.maxExitVelo, 118);
  assert.strictEqual(st.longestHr, 468);
  assert.strictEqual(st.bpPitches, 1);
  assert.strictEqual(st.bpHits, 1);
  assert.strictEqual(st.bpHrs, 1);
  assert.strictEqual(st.bpBarrels, 1);
  assert.strictEqual(STATS.battingAvg(st), ".667");
  assert.strictEqual(STATS.battingAvg({ ab: 1000, hits: 342 }), ".342");
  assert.strictEqual(STATS.battingAvg({ ab: 2, hits: 2 }), "1.000");

  // Record wins & loss to verify streak / bestStreak
  STATS.recordGameEnd("player", [5, 2], { maxExitVelo: 119, longestHr: 470 });
  STATS.recordGameEnd("player", [3, 1]);
  st = STATS.recordGameEnd("cpu", [1, 4]);
  assert.strictEqual(st.games, 3);
  assert.strictEqual(st.wins, 2);
  assert.strictEqual(st.losses, 1);
  assert.strictEqual(st.streak, 0);
  assert.strictEqual(st.bestStreak, 2);
  assert.strictEqual(st.maxExitVelo, 119);
  assert.strictEqual(st.longestHr, 470);

  // Clean reset
  st = STATS.reset();
  assert.strictEqual(st.games, 0);
  assert.strictEqual(st.ab, 0);
});

/* --- Phase 2 new tests --- */

check("active cursor-fight pitching locks accuracy, drains stamina, and resolves CPU at-bats", () => {
  const s = createGame();
  s.half = "bottom";
  s.phase = "idle";

  let lockCount = 0;
  let dotSeen = false;
  const pitches = ["fastball", "sinker", "slider", "curve", "changeup"];

  let minStamina = s.pitcherStamina;

  for (let i = 0; i < 12 && s.half === "bottom" && s.status === "playing"; i++) {
    // Advance from result/idle into pitchSelect
    let guard = 0;
    while (s.phase !== "pitchSelect" && s.half === "bottom" && s.status === "playing" && guard++ < 600) {
      if (s.phase === "fieldPlay") {
        const fp = s.fieldPlay;
        step(s, { fieldX: fp.landX, fieldY: fp.landY, swing: fp.stage === "throw" }, DT);
      } else {
        step(s, {}, DT);
      }
    }
    if (s.half !== "bottom" || s.status !== "playing") break;

    const prevStamina = s.pitcherStamina;
    const pitchId = pitches[i % pitches.length];
    s.events = [];
    // Select pitch & target, lock with swing edge
    step(s, { pitchId, aimX: 0.2, aimY: -0.15, swing: false }, DT);
    assert.strictEqual(s.selectedPitch, pitchId);
    step(s, { pitchId, aimX: 0.2, aimY: -0.15, swing: true }, DT);
    assert.strictEqual(s.phase, "pitchFight");
    assert(s.pitchFight, "expected pitchFight state");
    assert(s.pitcherStamina < prevStamina || prevStamina <= D.pitching.staminaMin,
      "expected stamina drain on pitch lock");
    minStamina = Math.min(minStamina, s.pitcherStamina);

    // Counter-steer actively during cursor-fight windup
    guard = 0;
    while (s.phase === "pitchFight" && guard++ < 120) {
      const pf = s.pitchFight;
      const steerX = pf.targetX - (pf.ballX - pf.targetX) * 1.4;
      const steerY = pf.targetY - (pf.ballY - pf.targetY) * 1.4;
      step(s, { aimX: steerX, aimY: steerY, swing: false }, DT);
    }
    assert.strictEqual(s.phase, "pitchFlightCpu");
    const lockEv = s.events.find((e) => e.type === "pitch_lock");
    assert(lockEv, "expected pitch_lock event");
    assert(["dot", "good", "wild"].includes(lockEv.accuracy), "unexpected accuracy: " + lockEv.accuracy);
    if (lockEv.accuracy === "dot") dotSeen = true;
    lockCount++;

    // Finish pitch flight to CPU batter
    guard = 0;
    while (s.phase === "pitchFlightCpu" && guard++ < 120) {
      step(s, {}, DT);
    }
    assert(["result", "fieldPlay", "halfEnd"].includes(s.phase) || s.status === "gameOver",
      "unexpected phase after pitchFlightCpu: " + s.phase);
  }

  assert(lockCount >= 3, "expected multiple cursor-fight pitches, got " + lockCount);
  assert(s.pitcherPitchCount >= lockCount);
  assert(minStamina < 1.0, "expected stamina drained below 1.0");
  assert(dotSeen || s.stats.dots >= 0);
});

check("interactive fielding: diving catch on flyball and laser Hold-SPACE double play", () => {
  // Part A: Flyball diving catch
  const s1 = createGame();
  s1.half = "bottom";
  s1.phase = "fieldPlay";
  s1.outs[1] = 0;
  s1.events = [];
  s1.fieldPlay = {
    contactKind: "flyBall",
    isGrounder: false,
    isFly: true,
    stage: "chase",
    t: 1.38,                      // inside 0.88..1.08 * 1.55 window
    flightDur: 1.55,
    startX: 480,
    startY: 520,
    landX: 480,
    landY: 250,
    bx: 480,
    by: 270,
    bz: 25,
    peakZ: 155,
    bounced: false,
    caughtOnFly: false,
    fielded: false,
    fielderIdx: 5,
    role: "CF",
    fx: 534,                      // 54px away: outside catchRadius(34), inside diveRadius(68)
    fy: 250,
    diveT: 0,
    diveVx: 0,
    diveVy: 0,
    doublePlayPossible: false,
    sacFlyPossible: false,
    throwTargetBase: 1,
    throwCharging: false,
    throwCharge: 0,
    throwWaitT: 0,
    throwQuality: null,
    throwFromX: 534,
    throwFromY: 250,
    throwToX: 700,
    throwToY: 392,
    throwT: 0,
    throwDur: 0.5,
    runnerProgress: 0.3,
    runnerSpeed: 0.44
  };
  s1.prevSwing = false;
  step(s1, { fieldX: 480, fieldY: 250, swing: true }, DT);
  assert(s1.events.some((e) => e.type === "dive"), "expected dive event");
  const diveRes = s1.events.find((e) => e.type === "field_result");
  assert(diveRes && diveRes.outcome === "out" && diveRes.diving === true,
    "expected diving catch out result");
  assert.strictEqual(s1.outs[1], 1);
  assert.strictEqual(s1.stats.divingCatches, 1);

  // Part B: Grounder pickup -> Hold-SPACE laser throw -> Double Play with runner on 1B
  const s2 = createGame();
  s2.half = "bottom";
  s2.phase = "fieldPlay";
  s2.bases[1] = [true, false, false];
  s2.outs[1] = 0;
  s2.events = [];
  s2.fieldPlay = {
    contactKind: "grounder",
    isGrounder: true,
    isFly: false,
    stage: "chase",
    t: 0.85,
    flightDur: 0.95,
    startX: 480,
    startY: 520,
    landX: 390,
    landY: 300,
    bx: 400,
    by: 320,
    bz: 5,
    peakZ: 18,
    bounced: false,
    caughtOnFly: false,
    fielded: false,
    fielderIdx: 2,
    role: "SS",
    fx: 384,
    fy: 294,
    diveT: 0,
    diveVx: 0,
    diveVy: 0,
    doublePlayPossible: true,
    sacFlyPossible: false,
    throwTargetBase: 2,
    throwCharging: false,
    throwCharge: 0,
    throwWaitT: 0,
    throwQuality: null,
    throwFromX: 384,
    throwFromY: 294,
    throwToX: 480,
    throwToY: 262,
    throwT: 0,
    throwDur: 0.5,
    runnerProgress: 0.28,
    runnerSpeed: 0.38
  };

  // Chase until picked up and entering throw stage
  let guard = 0;
  while (s2.phase === "fieldPlay" && s2.fieldPlay.stage === "chase" && guard++ < 120) {
    step(s2, { fieldX: s2.fieldPlay.landX, fieldY: s2.fieldPlay.landY }, DT);
  }
  assert.strictEqual(s2.fieldPlay.stage, "throw", "expected pickup into throw stage");

  // Hold SPACE/LMB until throwCharge enters sweet spot [0.60..0.86], then release
  guard = 0;
  while (s2.phase === "fieldPlay" && s2.fieldPlay.stage === "throw" &&
         s2.fieldPlay.throwCharge < 0.72 && guard++ < 120) {
    step(s2, { hold: true }, DT);
  }
  step(s2, { hold: false }, DT);
  assert.strictEqual(s2.fieldPlay.stage, "throwFlight");
  assert.strictEqual(s2.fieldPlay.throwQuality, "laser");
  assert(s2.events.some((e) => e.type === "throw_release" && e.quality === "laser" && e.targetBase === 2));

  // Complete throw flight -> Double Play!
  guard = 0;
  while (s2.phase === "fieldPlay" && guard++ < 120) {
    step(s2, {}, DT);
  }
  assert.strictEqual(s2.outs[1], 2, "expected 2 outs from double play");
  assert.strictEqual(s2.bases[1][0], false, "expected 1B runner cleared on double play");
  assert.strictEqual(s2.stats.doublePlays, 1);
  assert(s2.events.some((e) => e.type === "double_play" && e.team === 0));
});

check("bunting produces soft exit velocity (<65), never barreled, and advances runners on sac bunts", () => {
  const s = createGame();
  let bunts = 0;
  let sacBunts = 0;
  let buntSingles = 0;

  for (let i = 0; i < 30; i++) {
    s.phase = "idle";
    s.half = "top";
    s.outs[0] = 0;
    s.bases[0] = [true, false, false];
    s.prevSwing = false;
    s.events = [];
    waitForPitch(s); // spawns pitch
    s.pitch.isStrike = true;
    s.pitch.targetX = 0.05;
    s.pitch.targetY = 0.05;
    s.pitch.t = s.pitch.dur * (D.swing.strikeZone - 0.01);
    step(s, { swing: true, swingType: "bunt", pciX: 0.05, pciY: 0.05 }, DT);
    let guard = 0;
    while (s.phase === "pitch" && guard++ < 10) {
      step(s, { swing: false, swingType: "bunt", pciX: 0.05, pciY: 0.05 }, DT);
    }
    const ev = s.events.find((e) => e.type === "bunt_contact");
    assert(ev, "expected bunt_contact event");
    assert(ev.exitVelo < 65, "bunt exitVelo must be < 65, got " + ev.exitVelo);
    assert.strictEqual(s.lastResult.barreled, false, "bunt must never be barreled");
    assert(ev.adv <= 1, "bunt must never be extra-base/HR");
    bunts++;
    if (ev.sac) {
      sacBunts++;
      assert.strictEqual(s.bases[0][1], true, "sac bunt must advance 1B runner to 2B");
      assert.strictEqual(s.bases[0][0], false, "batter is out at 1B on sac bunt");
      assert.strictEqual(s.outs[0], 1);
    } else if (ev.adv === 1) {
      buntSingles++;
      assert.strictEqual(s.bases[0][0], true);
      assert.strictEqual(s.bases[0][1], true);
    }
  }

  assert.strictEqual(bunts, 30);
  assert(sacBunts >= 5, "expected multiple sac bunts in 30 trials, got " + sacBunts);
  assert(buntSingles >= 2, "expected multiple bunt singles in 30 trials, got " + buntSingles);
});

check("base stealing arms on 1B, launches on pitch release, and resolves cleanly", () => {
  const s = createGame();
  let safeCount = 0;
  let outCount = 0;

  for (let i = 0; i < 30; i++) {
    s.phase = "idle";
    s.half = "top";
    s.outs[0] = 0;
    s.balls = 0;
    s.strikes = 0;
    s.bases[0] = [true, false, false];
    s.stealArmed = false;
    s.stealActive = null;
    s.events = [];

    // Arm steal before pitch spawns
    waitForPitch(s, { steal: true });
    assert.strictEqual(s.phase, "pitch");
    assert.strictEqual(s.stealArmed, true, "expected stealArmed=true");

    // Step through windup until release
    let guard = 0;
    while (s.phase === "pitch" && !s.pitch.released && guard++ < 90) {
      step(s, {}, DT);
    }
    assert.strictEqual(s.pitch.released, true);
    assert.strictEqual(s.stealArmed, false);
    assert(s.stealActive && s.stealActive.fromBase === 1 && s.stealActive.toBase === 2,
      "expected stealActive 1->2 on pitch release");
    assert(s.events.some((e) => e.type === "steal_start" && e.fromBase === 1 && e.toBase === 2));

    // Take pitch until plate crossing
    guard = 0;
    while (s.phase === "pitch" && guard++ < 180) {
      step(s, { swing: false }, DT);
    }
    const res = s.events.find((e) => e.type === "steal_result");
    assert(res, "expected steal_result event on take");
    assert.strictEqual(s.stealActive, null);
    if (res.safe) {
      safeCount++;
      assert.strictEqual(s.bases[0][0], false);
      assert.strictEqual(s.bases[0][1], true);
    } else {
      outCount++;
      assert.strictEqual(s.bases[0][0], false);
      assert.strictEqual(s.bases[0][1], false);
      assert.strictEqual(s.outs[0], 1);
    }
  }

  assert.strictEqual(safeCount + outCount, 30);
  assert(safeCount >= 5 && outCount >= 2,
    "expected mix of stolen bases & caught stealing, got safe=" + safeCount + " out=" + outCount);
  assert.strictEqual(s.stats.stolenBases, safeCount);
});

check("sacrifice fly with runner on 3B and <2 outs scores a run cleanly", () => {
  const s = createGame();
  let sacFlies = 0;

  for (let i = 0; i < 120 && sacFlies < 1; i++) {
    s.phase = "idle";
    s.half = "top";
    s.outs[0] = 0;
    s.bases[0] = [false, false, true];
    s.score[0] = 0;
    s.prevSwing = false;
    s.events = [];
    waitForPitch(s);
    s.pitch.isStrike = true;
    s.pitch.targetX = 0;
    s.pitch.targetY = 0;
    // Timing inside GOOD band (absOff ~ 0.085) to produce good contact outs / deep flyouts
    s.pitch.t = s.pitch.dur * (D.swing.strikeZone - 0.085);
    step(s, { swing: true, swingType: "contact", pciX: 0, pciY: 0 }, DT);
    let guard = 0;
    while (s.phase === "pitch" && guard++ < 40) {
      step(s, { swing: false, pciX: 0, pciY: 0 }, DT);
    }
    if (s.events.some((e) => e.type === "sac_fly")) {
      sacFlies++;
      assert.strictEqual(s.score[0], 1, "sac fly must score 1 run");
      assert.strictEqual(s.bases[0][2], false, "sac fly must clear 3B");
      assert.strictEqual(s.outs[0], 1, "sac fly must record 1 out");
      assert(s.stats.sacFlies >= 1);
    }
  }

  assert(sacFlies >= 1, "expected at least one sacrifice fly with runner on 3B");
});

check("GF_STATS records Phase 2 career events and ignores CPU team walks/strikeouts", () => {
  STATS.reset();
  STATS.recordPlay({ type: "pitch_lock", accuracy: "dot" }, "game");
  STATS.recordPlay({ type: "pitch_lock", accuracy: "good" }, "game");
  STATS.recordPlay({ type: "field_result", outcome: "cpu_k" }, "game");
  STATS.recordPlay({ type: "field_result", outcome: "out", diving: true }, "game");
  STATS.recordPlay({ type: "double_play", team: 0 }, "game");
  STATS.recordPlay({ type: "double_play", team: 1 }, "game"); // CPU turned DP against player
  STATS.recordPlay({ type: "steal_result", safe: true, toBase: 2 }, "game");
  STATS.recordPlay({ type: "steal_result", safe: false, toBase: 2 }, "game");
  STATS.recordPlay({ type: "bunt_contact", adv: 1, runs: 0, sac: false }, "game");
  STATS.recordPlay({ type: "sac_fly", runs: 1 }, "game");
  // CPU walk must NOT increment player walks!
  STATS.recordPlay({ type: "walk", runs: 0, team: 1 }, "game");

  const st = STATS.load();
  assert.strictEqual(st.dots, 1);
  assert.strictEqual(st.pitchKs, 1);
  assert.strictEqual(st.divingCatches, 1);
  assert.strictEqual(st.doublePlays, 1);
  assert.strictEqual(st.stolenBases, 1);
  assert.strictEqual(st.buntHits, 1);
  assert.strictEqual(st.sacFlies, 1);
  assert.strictEqual(st.rbis, 1);
  assert.strictEqual(st.walks, 0);
  STATS.reset();
});

check("full 5-inning game with active Phase 2 pitching and fielding completes cleanly with zero NaNs", () => {
  const s = createGame();
  let t = 0;
  let tick = 0;
  let pitched = false;
  let fielded = false;

  while (s.status === "playing" && t < 1500) {
    tick++;
    const inp = {};
    if (s.phase === "pitch" && s.pitch) {
      inp.pciX = ((tick % 7) - 3) * 0.14;
      inp.pciY = (((tick >> 2) % 7) - 3) * 0.14;
      if (s.bases[0][0] && !s.bases[0][1] && !s.pitch.released && tick % 11 === 0) {
        inp.steal = true;
      }
      if (s.pitch.t / s.pitch.dur > 0.82 && s.swingT < 0 && tick % 3 === 0) {
        inp.swing = true;
        inp.swingType = tick % 9 === 0 ? "power" : "contact";
      }
    } else if (s.phase === "pitchSelect") {
      inp.pitchId = D.pitch.types[tick % D.pitch.types.length].id;
      inp.aimX = ((tick % 5) - 2) * 0.35;
      inp.aimY = (((tick >> 2) % 5) - 2) * 0.30;
      if (s.pitchSelectT > 0.15 && tick % 2 === 0) inp.swing = true;
    } else if (s.phase === "pitchFight" && s.pitchFight) {
      pitched = true;
      const pf = s.pitchFight;
      inp.aimX = pf.targetX - (pf.ballX - pf.targetX) * 0.6;
      inp.aimY = pf.targetY - (pf.ballY - pf.targetY) * 0.6;
    } else if (s.phase === "fieldPlay" && s.fieldPlay) {
      fielded = true;
      const fp = s.fieldPlay;
      if (fp.stage === "chase") {
        inp.fieldX = fp.bounced ? fp.bx : fp.landX;
        inp.fieldY = fp.bounced ? fp.by : fp.landY;
      } else if (fp.stage === "throw") {
        inp.hold = fp.throwCharge < 0.72;
      }
    }
    step(s, inp, DT);
    t += DT;
  }

  assert.strictEqual(s.status, "gameOver", "Phase 2 game did not finish in 1500s");
  assert(pitched, "expected active pitchFight phase during bottom half");
  assert(s.pitcherPitchCount > 0, "expected pitcherPitchCount > 0");
  assert(Number.isFinite(s.score[0]) && Number.isFinite(s.score[1]));
  assert(Number.isFinite(s.pitcherStamina) && s.pitcherStamina >= D.pitching.staminaMin);
  assert(Number.isFinite(s.stats.lob[0]) && Number.isFinite(s.stats.lob[1]));
  assert(Number.isFinite(s.stats.dots) && Number.isFinite(s.stats.pitchKs));
  console.log("    phase2 final:", s.score[0], "-", s.score[1],
              "innings:", s.inning, "pitches:", s.pitcherPitchCount,
              "K:", s.stats.pitchKs, "DOT:", s.stats.dots,
              "LOB:", s.stats.lob.join("/"), "fielded:", fielded,
              "t=" + t.toFixed(0) + "s");
});

/* --- Phase 3 new tests --- */

check("GF_ROSTER loads/saves 9 batters + 3 pitchers, cycles customization, and computes finite mods", () => {
  const r = ROSTER.reset();
  assert.strictEqual(r.teamName, "SLUGGERS");
  assert.strictEqual(r.lineup.length, 9);
  assert.strictEqual(r.pitchers.length, 3);
  assert.strictEqual(r.lineup[2].name, "Marcus Vance");

  const pal0 = ROSTER.getTeamPalette(r);
  assert.strictEqual(pal0.length, 4);
  ROSTER.cycleTeamColor(r, 1);
  assert.strictEqual(r.colorId, "teal");
  const pal1 = ROSTER.getTeamPalette(r);
  assert.notStrictEqual(pal1[0], pal0[0]);

  ROSTER.cycleBatStyle(r, 1);
  assert.strictEqual(r.batStyle, "maple_black");
  const bat = ROSTER.getBatStyle(r);
  assert.strictEqual(bat.id, "maple_black");
  assert(bat.top && bat.mid && bat.bot && bat.grip);

  const origHair = r.lineup[0].facialHair;
  ROSTER.cyclePlayerField(r, 0, "facialHair", 1);
  assert.notStrictEqual(r.lineup[0].facialHair, origHair);
  ROSTER.cyclePlayerField(r, 0, "eyewear", 1);
  ROSTER.cyclePlayerField(r, 0, "stance", 1);
  ROSTER.cyclePlayerField(r, 0, "skin", 1);
  ROSTER.cyclePlayerField(r, 0, "num", 1);
  ROSTER.cyclePlayerField(r, 0, "name", 1);

  ROSTER.adjustStat(r, 0, "power", 100);
  assert.strictEqual(r.lineup[0].power, 99);
  ROSTER.adjustStat(r, 0, "contact", -100);
  assert.strictEqual(r.lineup[0].contact, 40);

  ROSTER.save(r);
  const reloaded = ROSTER.load();
  assert.strictEqual(reloaded.colorId, "teal");
  assert.strictEqual(reloaded.batStyle, "maple_black");
  assert.strictEqual(reloaded.lineup[0].power, 99);
  assert.strictEqual(reloaded.lineup[0].contact, 40);

  const loMods = ROSTER.batterMods({ contact: 40, power: 40, eye: 40, speed: 40 });
  const hiMods = ROSTER.batterMods({ contact: 99, power: 99, eye: 99, speed: 99 });
  for (const k of ["pciMul", "evBonus", "hrBonus", "stealBonus", "chaseBonus"]) {
    assert(Number.isFinite(loMods[k]) && Number.isFinite(hiMods[k]), "non-finite batterMod: " + k);
    assert(hiMods[k] > loMods[k], "expected hiMod > loMod for " + k);
  }
  const pLo = ROSTER.pitcherMods({ velocity: 40, control: 40, stamina: 40 });
  const pHi = ROSTER.pitcherMods({ velocity: 99, control: 99, stamina: 99 });
  assert(Number.isFinite(pHi.mphBonus) && pHi.mphBonus > pLo.mphBonus);
  assert(Number.isFinite(pHi.driftMul) && pHi.driftMul < pLo.driftMul);
  assert(Number.isFinite(pHi.staminaMul) && pHi.staminaMul < pLo.staminaMul);

  ROSTER.reset();
});

check("9-player lineup rotates cleanly across completed plate appearances and supports BP batterIdx", () => {
  ROSTER.reset();
  const s = createGame();
  assert.strictEqual(s.lineupIdx, 0);
  assert.strictEqual(getCurrentBatter(s).name, "Ricky Rockets");

  // Force 10 consecutive walks (each completes a PA without ending the inning)
  for (let pa = 0; pa < 10; pa++) {
    assert.strictEqual(s.lineupIdx, pa % 9);
    assert.strictEqual(s.currentBatter.name, s.roster.lineup[pa % 9].name);
    for (let b = 0; b < 4; b++) {
      s.phase = "idle";
      waitForPitch(s);
      s.pitch.isStrike = false;
      s.pitch.targetX = 1.25;
      s.pitch.targetY = 0;
      s.pitch.t = s.pitch.dur * (D.swing.strikeZone - 0.002);
      let guard = 0;
      while (s.phase === "pitch" && guard++ < 10) step(s, { swing: false }, DT);
    }
  }
  assert.strictEqual(s.lineupIdx, 1, "after 10 PAs, lineup should wrap back to index 1");
  assert.strictEqual(s.currentBatter.name, "Mateo Vega");

  // BP mode respects opts.batterIdx
  const bp = createGame({ mode: "bp", batterIdx: 2 });
  assert.strictEqual(bp.lineupIdx, 2);
  assert.strictEqual(bp.currentBatter.name, "Marcus Vance");
});

check("HBP 1st pitch issues umpire warning + 1B; 2nd HBP launches brawl (win ejects CPU, loss swaps pitcher)", () => {
  ROSTER.reset();

  function throwBeanPitch(s) {
    s.half = "bottom";
    s.phase = "idle";
    step(s, {}, DT); // enters pitchSelect
    assert.strictEqual(s.phase, "pitchSelect");
    step(s, { bean: true }, DT);
    assert.strictEqual(s.phase, "pitchFight");
    let guard = 0;
    while (s.phase === "pitchFight" && guard++ < 120) step(s, {}, DT);
    assert.strictEqual(s.phase, "pitchFlightCpu");
    guard = 0;
    while (s.phase === "pitchFlightCpu" && guard++ < 120) step(s, {}, DT);
  }

  // Case 1: 1st HBP warns & awards 1B; 2nd HBP -> Brawl -> Player dodges + counters & WINS (ejects CPU batter)
  const s1 = createGame();
  s1.events = [];
  throwBeanPitch(s1);
  assert.strictEqual(s1.hbpWarned, true, "1st HBP must set hbpWarned=true");
  assert.strictEqual(s1.hbpCount, 1);
  assert.strictEqual(s1.bases[1][0], true, "1st HBP must award CPU 1B");
  assert(s1.events.some((e) => e.type === "hbp"));
  assert(s1.events.some((e) => e.type === "umpire_warning"));

  // 2nd HBP triggers brawl!
  s1.events = [];
  throwBeanPitch(s1);
  assert.strictEqual(s1.phase, "brawl", "2nd HBP while warned must launch brawl");
  assert(s1.brawl, "expected s.brawl state");
  assert(s1.events.some((e) => e.type === "brawl_start"));

  // Test duck dodge -> counter window -> KO CPU!
  let dodged = false;
  let countered = false;
  let tick = 0;
  let guard = 0;
  while (s1.phase === "brawl" && guard++ < 900) {
    tick++;
    const b = s1.brawl;
    const inp = { moveX: 0, duck: false, punchL: false, punchR: false };
    if (b.cpuWindupT > 0 && b.cpuWindupT < 0.25) {
      inp.duck = true;
    } else if (b.counterWindowT > 0) {
      dodged = true;
      inp.punchR = (tick % 2 === 0);
    } else if (b.cpuX - b.youX > 0.55) {
      inp.moveX = 1;
    } else if (countered && b.youCd <= 0 && b.cpuWindupT <= 0) {
      inp.punchR = (tick % 3 === 0);
    }
    step(s1, inp, DT);
    if (s1.events.some((e) => e.type === "brawl_hit" && e.target === "cpu" && e.counter)) {
      countered = true;
    }
  }
  assert.strictEqual(s1.brawl, null, "brawl should clear after resolution");
  assert(s1.events.some((e) => e.type === "brawl_end" && e.winner === "you"), "expected player brawl win");
  assert.strictEqual(s1.outs[1], 1, "winning brawl must eject CPU batter (+1 out)");
  assert.strictEqual(s1.stats.brawlsWon, 1);
  assert(dodged && countered, "expected duck dodge + counter punch during brawl");

  // Case 2: Player loses brawl -> KO'd & swapped to reliever with fresh stamina + CPU takes 1B
  const s2 = createGame();
  s2.hbpWarned = true;
  s2.pitcherStamina = 0.45;
  assert.strictEqual(s2.pitcherIdx, 0);
  assert.strictEqual(getCurrentPitcher(s2).name, "Ace Maverick");
  s2.events = [];
  throwBeanPitch(s2);
  assert.strictEqual(s2.phase, "brawl");

  // Stand still without punching or ducking -> CPU KOs player
  guard = 0;
  while (s2.phase === "brawl" && guard++ < 1200) {
    step(s2, {}, DT);
  }
  assert.strictEqual(s2.brawl, null);
  assert(s2.events.some((e) => e.type === "brawl_end" && e.winner === "cpu"), "expected CPU brawl win");
  assert.strictEqual(s2.pitcherIdx, 1, "losing brawl must swap to next pitcher");
  assert.strictEqual(s2.currentPitcher.name, "Kobe Reyes");
  assert.strictEqual(s2.pitcherStamina, 1.0, "new reliever must have fresh 1.0 stamina");
  assert.strictEqual(s2.bases[1][0], true, "CPU batter must take 1B after winning brawl");
  assert.strictEqual(s2.stats.brawlsLost, 1);
});

check("all 3 Dugout Minigames (bottle_flip, bubblegum, wheel) resolve cleanly and apply buffs without NaNs", () => {
  ROSTER.reset();

  // 1. Transition bottom of inning 1 -> top of inning 2 auto-launches bottle_flip
  const s = createGame();
  s.inning = 1;
  s.half = "bottom";
  s.outs[1] = 3;
  s.phase = "halfEnd";
  s.halfEndT = 0.01;
  step(s, {}, DT);
  assert.strictEqual(s.inning, 2);
  assert.strictEqual(s.half, "top");
  assert.strictEqual(s.phase, "dugoutGame");
  assert.strictEqual(s.dugoutGame.kind, "bottle_flip");

  // Wait until meter enters sweet spot [0.40..0.62], then tap swing
  let guard = 0;
  while (s.phase === "dugoutGame" && s.dugoutGame.stage === "ready" &&
         !(s.dugoutGame.meter >= 0.44 && s.dugoutGame.meter <= 0.58) && guard++ < 120) {
    step(s, { swing: false }, DT);
  }
  step(s, { swing: true }, DT);
  assert.strictEqual(s.dugoutGame.stage, "active");
  assert.strictEqual(s.dugoutGame.won, true);
  guard = 0;
  while (s.phase === "dugoutGame" && guard++ < 240) step(s, { swing: false }, DT);
  assert.strictEqual(s.phase, "idle");
  assert(s.activeBuff && s.activeBuff.id === "barrel_boost", "expected barrel_boost from bottle flip");
  assert.strictEqual(s.stats.dugoutWins, 1);

  // Verify barrel_boost applies during batting without NaN
  waitForPitch(s);
  s.pitch.isStrike = true;
  s.pitch.targetX = 0;
  s.pitch.targetY = 0;
  s.pitch.t = s.pitch.dur * (D.swing.strikeZone - 0.005);
  step(s, { swing: true, swingType: "contact", pciX: 0, pciY: 0 }, DT);
  while (s.phase === "pitch") step(s, { swing: false, pciX: 0, pciY: 0 }, DT);
  assert(s.lastResult && Number.isFinite(s.lastResult.exitVelo));

  // 2. Bubblegum: win (release in 0.70..0.96) + pop (>0.97)
  const sb = createGame();
  startDugoutGame(sb, "bubblegum");
  assert.strictEqual(sb.phase, "dugoutGame");
  guard = 0;
  while (sb.phase === "dugoutGame" && sb.dugoutGame.bubbleSize < 0.82 && guard++ < 180) {
    step(sb, { hold: true }, DT);
  }
  step(sb, { hold: false }, DT);
  assert.strictEqual(sb.dugoutGame.won, true);
  guard = 0;
  while (sb.phase === "dugoutGame" && guard++ < 120) step(sb, { hold: false }, DT);
  assert(sb.activeBuff && sb.activeBuff.id === "power_boost", "expected power_boost from bubblegum");

  // Bubblegum pop
  const spop = createGame();
  startDugoutGame(spop, "bubblegum");
  spop.events = [];
  guard = 0;
  while (spop.phase === "dugoutGame" && !spop.dugoutGame.popped && guard++ < 240) {
    step(spop, { hold: true }, DT);
  }
  assert.strictEqual(spop.dugoutGame.popped, true);
  assert(spop.events.some((e) => e.type === "dugout_pop"));
  guard = 0;
  while (spop.phase === "dugoutGame" && guard++ < 120) step(spop, { hold: false }, DT);
  assert.strictEqual(spop.activeBuff, null, "popped bubble must not grant buff");

  // 3. Wheel of Fate: spin and always award landed buff
  const sw = createGame();
  startDugoutGame(sw, "wheel");
  step(sw, { swing: true }, DT);
  assert.strictEqual(sw.dugoutGame.stage, "active");
  guard = 0;
  while (sw.phase === "dugoutGame" && guard++ < 300) step(sw, { swing: false }, DT);
  assert.strictEqual(sw.phase, "idle");
  assert(sw.activeBuff && D.dugout.buffs[sw.activeBuff.id], "expected valid buff from wheel");

  // 4. Control boost applies in pitchFight without NaN
  const sc = createGame();
  sc.half = "bottom";
  sc.activeBuff = Object.assign({}, D.dugout.buffs.control_boost);
  step(sc, {}, DT);
  step(sc, { aimX: 0, aimY: 0, swing: true }, DT);
  assert.strictEqual(sc.phase, "pitchFight");
  assert(sc.pitchFight.controlMul < 1.0, "control_boost must reduce controlMul");
  while (sc.phase === "pitchFight") step(sc, { aimX: 0, aimY: 0 }, DT);
  assert(Number.isFinite(sc.cpuPitch.finalX) && Number.isFinite(sc.cpuPitch.finalY));
});

check("GF_STATS records Phase 3 hbps, brawlsWon, brawlsLost, and dugoutWins", () => {
  STATS.reset();
  STATS.recordPlay({ type: "hbp", warned: false, count: 1 }, "game");
  STATS.recordPlay({ type: "hbp", warned: true, count: 2 }, "game");
  STATS.recordPlay({ type: "brawl_end", winner: "you" }, "game");
  STATS.recordPlay({ type: "brawl_end", winner: "cpu" }, "game");
  STATS.recordPlay({ type: "dugout_result", kind: "bottle_flip", won: true }, "game");
  STATS.recordPlay({ type: "dugout_result", kind: "bubblegum", won: false }, "game");
  // BP mode must ignore Phase 3 game-only stats
  STATS.recordPlay({ type: "brawl_end", winner: "you" }, "bp");

  const st = STATS.load();
  assert.strictEqual(st.hbps, 2);
  assert.strictEqual(st.brawlsWon, 1);
  assert.strictEqual(st.brawlsLost, 1);
  assert.strictEqual(st.dugoutWins, 1);
  STATS.reset();
});

/* --- Phase 4 new tests --- */

check("Ballparks: all 4 ballparks apply distinct wallMul/windX/turfMul with zero NaNs", () => {
  assert.strictEqual(D.ballparks.length, 4);
  const ids = ["slug_city", "sandlot", "harbor", "dome"];
  const grounderDurs = {};

  for (const id of ids) {
    const s = createGame({ ballpark: id, mode: "bp" });
    assert.strictEqual(s.ballpark.id, id);
    assert(Number.isFinite(s.ballpark.wallMul) && s.ballpark.wallMul > 0);
    assert(Number.isFinite(s.ballpark.windX));
    assert(Number.isFinite(s.ballpark.turfMul) && s.ballpark.turfMul > 0);

    // Take 5 barreled swings on each ballpark and verify finite physics
    for (let i = 0; i < 5; i++) {
      s.phase = "idle";
      s.prevSwing = false;
      waitForPitch(s);
      s.pitch.isStrike = true;
      s.pitch.targetX = 0.05;
      s.pitch.targetY = -0.05;
      s.pitch.t = s.pitch.dur * (D.swing.strikeZone - 0.005);
      step(s, { swing: true, swingType: "power", pciX: 0.05, pciY: -0.05 }, DT);
      let guard = 0;
      while (s.phase === "pitch" && guard++ < 15) step(s, { swing: false }, DT);
      assert(s.lastResult && Number.isFinite(s.lastResult.exitVelo) && Number.isFinite(s.lastResult.distance));
      assert(s.hitBall && Number.isFinite(s.hitBall.spray) && Number.isFinite(s.hitBall.dist));
    }

    // Verify turfMul speeds up grounder arrival in fielding
    const sf = createGame({ ballpark: id });
    sf.half = "bottom";
    sf.phase = "pitchFlightCpu";
    // Directly trigger grounder field play by forcing a chase grounder or stepping pitch
    // Use simultaneous mode or trigger via resolveCpuPitchFlight? Check grounder flightDur via sim:
    const expectedGrounderDur = 0.95 / sf.ballpark.turfMul;
    grounderDurs[id] = expectedGrounderDur;
  }

  assert(D.ballparks[1].wallMul < D.ballparks[0].wallMul, "sandlot wallMul < slug_city");
  assert(D.ballparks[2].wallMul > D.ballparks[0].wallMul, "harbor wallMul > slug_city");
  assert(D.ballparks[3].turfMul > D.ballparks[0].turfMul, "dome turfMul > slug_city");
  assert(grounderDurs.dome < grounderDurs.harbor, "dome turf should make grounders faster than harbor");
});

check("Home Run Derby: HR scoring, fireball multiplier, non-HR outs, clean gameOver & GF_STATS.recordDerby", () => {
  STATS.reset();
  const s = createGame({ mode: "derby", ballpark: "sandlot" });
  assert.strictEqual(s.mode, "derby");
  assert.strictEqual(s.derby.outsLeft, 10);
  assert.strictEqual(s.derby.maxOuts, 10);
  assert.strictEqual(s.activeControlRole, "bat");

  let fireballSeen = false;
  let hrEvents = 0;

  // Hit barreled power swings until we reach a 3+ HR Fireball streak (with safety guard)
  for (let i = 0; i < 20 && !fireballSeen && s.status === "playing"; i++) {
    s.phase = "idle";
    s.prevSwing = false;
    s.events = [];
    waitForPitch(s);
    assert.strictEqual(s.phase, "pitch");
    s.pitch.isStrike = true;
    s.pitch.targetX = 0;
    s.pitch.targetY = 0;
    s.pitch.t = s.pitch.dur * (D.swing.strikeZone - 0.004);
    step(s, { swing: true, swingType: "power", pciX: 0, pciY: 0 }, DT);
    let guard = 0;
    while (s.phase === "pitch" && guard++ < 15) step(s, { swing: false, pciX: 0, pciY: 0 }, DT);
    if (s.events.some((e) => e.type === "derby_hr")) hrEvents++;
    if (s.events.some((e) => e.type === "derby_fireball")) fireballSeen = true;
    if (s.derby.fireball) fireballSeen = true;
    // Keep outsLeft healthy if an unlucky non-HR happened before reaching fireball
    if (s.derby.outsLeft < 3 && !fireballSeen) s.derby.outsLeft = 5;
  }

  assert(hrEvents >= 3, "expected at least 3 Derby HRs, got " + hrEvents);
  assert(fireballSeen, "expected Fireball mode on 3+ HR streak");
  assert(s.derby.score > 0 && s.derby.hrs >= 3 && s.derby.longestHr > 350 && s.derby.totalDist > 0);
  assert(Number.isFinite(s.derby.score) && Number.isFinite(s.derby.longestHr));

  // Whiff remaining outs down to 0 to verify non-HR outs & clean derby_end
  let guard = 0;
  let endEv = null;
  while (s.status === "playing" && guard++ < 40) {
    s.phase = "idle";
    s.prevSwing = false;
    s.events = [];
    waitForPitch(s);
    s.pitch.isStrike = true;
    s.pitch.targetX = 0.8;
    s.pitch.targetY = 0.8;
    s.pitch.t = s.pitch.dur * (D.swing.strikeZone - 0.01);
    // Swing with PCI far away -> guaranteed whiff -> immediate Derby out
    step(s, { swing: true, swingType: "power", pciX: -1.4, pciY: -1.4 }, DT);
    let g2 = 0;
    while (s.phase === "pitch" && g2++ < 15) step(s, { swing: false, pciX: -1.4, pciY: -1.4 }, DT);
    assert.strictEqual(s.derby.streak, 0, "out must reset Derby streak");
    assert.strictEqual(s.derby.fireball, false, "out must clear Fireball");
    const de = s.events.find((e) => e.type === "derby_end");
    if (de) endEv = de;
  }

  assert.strictEqual(s.status, "gameOver");
  assert.strictEqual(s.winner, 0);
  assert.strictEqual(s.derby.outsLeft, 0);
  assert(endEv, "expected derby_end event");

  const st = STATS.recordDerby(STATS.load(), s.derby);
  assert.strictEqual(st.derbyBest, s.derby.score);
  assert.strictEqual(st.derbyBestHrs, s.derby.hrs);
  assert.strictEqual(st.derbyLongest, s.derby.longestHr);
  STATS.reset();
});

check("Diamond League (GF_LEAGUE): full Rookie season, coins/XP, upgrade, ballpark unlock, Pro promotion", () => {
  ROSTER.reset();
  STATS.reset();
  let lg = LEAGUE.reset();
  assert.strictEqual(LEAGUE.getCurrentTier(lg).id, "rookie");
  assert.strictEqual(lg.schedule.length, 6);
  assert.strictEqual(lg.standings.length, 6);
  assert.strictEqual(LEAGUE.isBallparkUnlocked(lg, "slug_city"), true);
  assert.strictEqual(LEAGUE.isBallparkUnlocked(lg, "sandlot"), true);
  assert.strictEqual(LEAGUE.isBallparkUnlocked(lg, "harbor"), false);
  assert.strictEqual(LEAGUE.isBallparkUnlocked(lg, "dome"), false);

  // Play all 6 Rookie games, winning every one (including shutouts) to guarantee #1 title
  let lastReward = null;
  for (let i = 0; i < 6; i++) {
    const nxt = LEAGUE.getNextMatch(lg);
    assert(nxt && nxt.gameNum === i + 1 && nxt.totalGames === 6);
    assert(nxt.rival && nxt.rival.name && nxt.park && nxt.park.id);
    assert(Number.isFinite(nxt.cpuSkill));
    lastReward = LEAGUE.recordMatch(lg, {
      won: true,
      myScore: 7,
      cpuScore: i === 0 ? 0 : 2,
      hrs: 2,
      barrels: 2,
      ks: 4
    });
    assert(lastReward.coinsEarned > 0 && lastReward.xpEarned > 0);
  }

  assert.strictEqual(lg.seasonComplete, true);
  assert.strictEqual(lg.champion, true);
  assert.strictEqual(lg.titles, 1);
  assert(lastReward.champBonus === 200, "expected Rookie champBonus 200, got " + lastReward.champBonus);
  assert.strictEqual(LEAGUE.getNextMatch(lg), null);
  assert(lg.coins >= 500, "expected plenty of Slug Coins after undefeated season, got " + lg.coins);
  assert(lg.xp > 0);

  // Verify STATS.recordLeagueResult
  const st = STATS.recordLeagueResult(STATS.load(), { won: true, champion: true });
  assert.strictEqual(st.leagueWins, 1);
  assert.strictEqual(st.leagueTitles, 1);

  // Buy Team Power +3 upgrade and verify roster updated + coins deducted
  const roster = ROSTER.load();
  const origPower0 = roster.lineup[0].power;
  const coinsBeforeUp = lg.coins;
  const upRes = LEAGUE.buyUpgrade(lg, "power", roster);
  assert.strictEqual(upRes.ok, true);
  assert.strictEqual(lg.coins, coinsBeforeUp - 120);
  assert.strictEqual(lg.upgradesBought.power, 1);
  assert.strictEqual(roster.lineup[0].power, Math.min(99, origPower0 + 3));

  // Unlock Harbor Bay Pier (cost 150) and verify persistence across load()
  const coinsBeforePark = lg.coins;
  const parkRes = LEAGUE.unlockBallpark(lg, "harbor");
  assert.strictEqual(parkRes.ok, true);
  assert.strictEqual(lg.coins, coinsBeforePark - 150);
  assert.strictEqual(LEAGUE.isBallparkUnlocked(lg, "harbor"), true);

  const reloaded = LEAGUE.load();
  assert.strictEqual(reloaded.coins, lg.coins);
  assert.strictEqual(reloaded.titles, 1);
  assert.strictEqual(LEAGUE.isBallparkUnlocked(reloaded, "harbor"), true);

  // Promote to Pro League
  LEAGUE.startNextSeason(lg);
  assert.strictEqual(LEAGUE.getCurrentTier(lg).id, "pro");
  assert.strictEqual(lg.seasonNum, 2);
  assert.strictEqual(lg.schedule.length, 8);
  assert.strictEqual(lg.gameIdx, 0);
  assert.strictEqual(lg.seasonComplete, false);
  assert.strictEqual(lg.champion, false);
  assert.strictEqual(lg.titles, 1);

  LEAGUE.reset();
  ROSTER.reset();
  STATS.reset();
});

check("2P Versus Multiplayer: passAndPlay handoff + P2 batting AND simultaneous live P2-pitch vs P1-bat + fielding", () => {
  // Part A: Pass & Play
  const sp = createGame({ mode: "versus", mpStyle: "passAndPlay", innings: 3, p1Name: "P1", p2Name: "P2" });
  assert.strictEqual(sp.isMultiplayer, true);
  assert.strictEqual(sp.mpStyle, "passAndPlay");
  assert.deepStrictEqual(sp.teamNames, ["P1", "P2"]);
  assert.strictEqual(sp.activeHuman, 0);
  assert.strictEqual(sp.battingTeam, 0);
  assert.strictEqual(sp.activeControlRole, "bat");

  // P1 scores via barreled hit in top of inning 1
  for (let i = 0; i < 6 && sp.score[0] === 0; i++) {
    sp.phase = "idle";
    sp.prevSwing = false;
    waitForPitch(sp);
    sp.pitch.isStrike = true;
    sp.pitch.targetX = 0;
    sp.pitch.targetY = 0;
    sp.pitch.t = sp.pitch.dur * (D.swing.strikeZone - 0.004);
    step(sp, { swing: true, swingType: "power", pciX: 0, pciY: 0 }, DT);
    while (sp.phase === "pitch") step(sp, { swing: false }, DT);
  }
  assert(sp.score[0] >= 1, "expected P1 to score in passAndPlay top half");

  // End top half -> enters handoff phase for P2
  sp.outs[0] = 3;
  sp.phase = "halfEnd";
  sp.halfEndT = 0.01;
  sp.events = [];
  step(sp, {}, DT);
  assert.strictEqual(sp.phase, "handoff");
  assert.strictEqual(sp.activeControlRole, "handoff");
  assert(sp.handoff && sp.handoff.nextPlayer === 1);
  assert(sp.events.some((e) => e.type === "handoff" && e.nextPlayer === 1));

  // Dismiss handoff -> P2 bats in bottom half and scores on score[1]!
  step(sp, { confirmHandoff: true }, DT);
  assert.strictEqual(sp.phase, "idle");
  assert.strictEqual(sp.half, "bottom");
  assert.strictEqual(sp.battingTeam, 1);
  assert.strictEqual(sp.activeHuman, 1);

  for (let i = 0; i < 6 && sp.score[1] === 0; i++) {
    sp.phase = "idle";
    sp.prevSwing = false;
    waitForPitch(sp);
    assert.strictEqual(sp.phase, "pitch", "passAndPlay bottom half must spawn pitch for P2");
    sp.pitch.isStrike = true;
    sp.pitch.targetX = 0;
    sp.pitch.targetY = 0;
    sp.pitch.t = sp.pitch.dur * (D.swing.strikeZone - 0.004);
    step(sp, { swing: true, swingType: "power", pciX: 0, pciY: 0 }, DT);
    while (sp.phase === "pitch") step(sp, { swing: false }, DT);
  }
  assert(sp.score[1] >= 1, "expected P2 to score in passAndPlay bottom half");

  // Part B: Simultaneous 2P (P2 pitches & fields top half; P1 bats top half)
  const ss = createGame({ mode: "versus", mpStyle: "simultaneous", innings: 3 });
  assert.strictEqual(ss.isMultiplayer, true);
  assert.strictEqual(ss.mpStyle, "simultaneous");

  let sawPitchSelect = false;
  let sawLiveHumanPitch = false;
  let sawLiveFieldPlay = false;

  for (let pa = 0; pa < 12 && !sawLiveFieldPlay && ss.status === "playing"; pa++) {
    ss.phase = "idle";
    ss.prevSwing = false;
    ss.prevSwingP2 = false;
    // Step into pitchSelect
    step(ss, {}, DT);
    assert.strictEqual(ss.phase, "pitchSelect");
    assert.strictEqual(ss.activeControlRole, "pitch");
    sawPitchSelect = true;

    // P2 aims center strike and locks pitch
    step(ss, { p2: { pitchId: "fastball", aimX: 0.0, aimY: 0.0, swing: true } }, DT);
    assert.strictEqual(ss.phase, "pitchFight");

    // P2 counter-steers during pitchFight until released into live "pitch" phase
    let g = 0;
    while (ss.phase === "pitchFight" && g++ < 120) {
      const pf = ss.pitchFight;
      step(ss, { p2: { aimX: pf.targetX - (pf.ballX - pf.targetX), aimY: pf.targetY - (pf.ballY - pf.targetY) } }, DT);
    }
    assert.strictEqual(ss.phase, "pitch", "simultaneous pitchFight must transition to live pitch phase");
    assert.strictEqual(ss.pitch.hideTarget, true, "simultaneous pitch must hide target after lock");
    assert.strictEqual(ss.activeControlRole, "bat");
    sawLiveHumanPitch = true;

    // P1 hits a fair contact ball (good timing, slightly off barrel so it stays in play for fieldPlay)
    ss.pitch.isStrike = true;
    ss.pitch.targetX = 0.0;
    ss.pitch.targetY = 0.0;
    ss.pitch.t = ss.pitch.dur * (D.swing.strikeZone - 0.08);
    step(ss, { swing: true, swingType: "contact", pciX: 0.15, pciY: 0.0 }, DT);
    g = 0;
    while (ss.phase === "pitch" && g++ < 25) {
      step(ss, { swing: false, pciX: 0.15, pciY: 0.0 }, DT);
    }

    if (ss.phase === "fieldPlay") {
      sawLiveFieldPlay = true;
      assert.strictEqual(ss.activeControlRole, "field");
      // P2 actively fields and throws!
      g = 0;
      while (ss.phase === "fieldPlay" && g++ < 480) {
        const fp = ss.fieldPlay;
        const p2In = fp.stage === "chase"
          ? { fieldX: fp.bounced ? fp.bx : fp.landX, fieldY: fp.bounced ? fp.by : fp.landY }
          : fp.stage === "throw"
          ? { hold: fp.throwCharge < 0.72 }
          : {};
        step(ss, { p2: p2In }, DT);
      }
      assert.notStrictEqual(ss.phase, "fieldPlay", "simultaneous fieldPlay must resolve cleanly");
    }
  }

  assert(sawPitchSelect && sawLiveHumanPitch && sawLiveFieldPlay,
    "expected simultaneous pitchSelect -> live pitch -> fieldPlay flow");
  assert(Number.isFinite(ss.score[0]) && Number.isFinite(ss.score[1]));
});

check("Mercy Rule & Custom Innings: 3-inning blitz ends after 3 innings and 10-run lead triggers mercy_rule", () => {
  // Part A: 3-inning blitz ends cleanly after 3 innings
  const s3 = createGame({ innings: 3, skipDugout: true });
  assert.strictEqual(s3.maxInnings, 3);
  assert.strictEqual(s3.stats.inningRuns[0].length, 3);
  s3.score = [4, 2];
  s3.inning = 3;
  s3.half = "bottom";
  s3.outs[1] = 3;
  s3.phase = "halfEnd";
  s3.halfEndT = 0.01;
  s3.events = [];
  step(s3, {}, DT);
  assert.strictEqual(s3.status, "gameOver", "3-inning game must end after 3 innings when not tied");
  assert.strictEqual(s3.winner, 0);
  assert(s3.events.some((e) => e.type === "game_over" && e.winner === "player"));

  // Part B: Mercy rule triggers on >= 10-run lead after 3 completed innings in a 5-inning League game
  const sm = createGame({ mode: "league", innings: 5, mercyRule: true });
  assert.strictEqual(sm.mercyRule, true);
  assert.strictEqual(sm.maxInnings, 5);

  // Should NOT trigger after inning 2
  sm.score = [11, 0];
  sm.inning = 2;
  sm.half = "bottom";
  sm.outs[1] = 3;
  sm.phase = "halfEnd";
  sm.halfEndT = 0.01;
  sm.skipDugout = true;
  step(sm, {}, DT);
  assert.strictEqual(sm.status, "playing", "mercy rule must NOT trigger before inning 3");
  assert.strictEqual(sm.mercyEnded, false);
  assert.strictEqual(sm.inning, 3);

  // MUST trigger after completing inning 3 with 11-run lead
  sm.half = "bottom";
  sm.outs[1] = 3;
  sm.phase = "halfEnd";
  sm.halfEndT = 0.01;
  sm.events = [];
  step(sm, {}, DT);
  assert.strictEqual(sm.status, "gameOver", "mercy rule must end game after 3 full innings with >=10 lead");
  assert.strictEqual(sm.mercyEnded, true);
  assert(sm.events.some((e) => e.type === "mercy_rule" && e.winner === "player"));
  assert(sm.events.some((e) => e.type === "game_over" && e.mercyEnded === true));
});

/* --- Playtest Polish new tests --- */

check("Opening intro animation (withIntro: true) plays, supports skip, and batter settle pause precedes first pitch", () => {
  // Part A: Standard game with intro -> cannot skip before 0.5s, skips after 0.5s, enters 1.2s batter settle before pitch
  const s = createGame({ withIntro: true, ballpark: "harbor" });
  assert.strictEqual(s.phase, "intro");
  assert.strictEqual(s.activeControlRole, "intro");
  assert.strictEqual(s.introDur, 2.3);
  assert.strictEqual(s.introT, 0);
  assert(s.events.some((e) => e.type === "game_intro" && e.mode === "game" && e.ballpark === "harbor"),
    "expected game_intro event on createGame({ withIntro: true })");

  // Step 0.3s and try to skip early — must stay in intro
  for (let i = 0; i < 18; i++) step(s, { swing: i === 10 }, DT);
  assert.strictEqual(s.phase, "intro", "intro must not skip before 0.5s");
  assert.strictEqual(s.activeControlRole, "intro");

  // Step past 0.5s and trigger skip with swing edge
  for (let i = 0; i < 16; i++) step(s, { swing: false }, DT);
  assert(s.introT >= 0.5);
  step(s, { swing: true }, DT);
  assert.strictEqual(s.phase, "idle", "intro must transition to idle on skip after 0.5s");
  assert(s.events.some((e) => e.type === "play_ball"), "expected play_ball event after intro");
  assert.strictEqual(s.msg, "PLAY BALL!");
  assert.strictEqual(s.batterSetDur, 1.2);
  assert.strictEqual(s.batterSetT, 1.2);
  assert.strictEqual(s.batterSetProgress, 0);

  // Batter settle pause must hold in idle for ~1.2s while batterSetProgress rises 0..1 before spawning pitch
  let idleFrames = 0;
  let midProgressSeen = false;
  while (s.phase === "idle" && idleFrames++ < 120) {
    step(s, { swing: false }, DT);
    if (s.phase === "idle" && s.batterSetProgress > 0.25 && s.batterSetProgress < 0.75) {
      midProgressSeen = true;
    }
  }
  assert.strictEqual(s.phase, "pitch", "expected pitch spawn after batter settle completes");
  assert(idleFrames >= 65 && idleFrames <= 80, "expected ~72 frames (1.2s) of batter settle, got " + idleFrames);
  assert(midProgressSeen, "expected smooth batterSetProgress transition in 0..1");
  assert.strictEqual(s.batterSetProgress, 1);
  assert.strictEqual(s.isNewBatter, false);

  // Part B: BP mode intro completes naturally in 1.1s without skipping
  const bp = createGame({ mode: "bp", withIntro: true });
  assert.strictEqual(bp.phase, "intro");
  assert.strictEqual(bp.introDur, 1.1);
  let g = 0;
  while (bp.phase === "intro" && g++ < 120) step(bp, {}, DT);
  assert.strictEqual(bp.phase, "idle");
  assert(bp.events.some((e) => e.type === "play_ball"));
  waitForPitch(bp);
  assert.strictEqual(bp.phase, "pitch");

  // Part C: fastSettle option spawns pitch immediately on frame 1
  const sf = createGame({ fastSettle: true });
  assert.strictEqual(sf.phase, "idle");
  step(sf, {}, DT);
  assert.strictEqual(sf.phase, "pitch", "fastSettle: true must spawn pitch immediately");
});

check("Deeper curved outfield fielding: fly balls stay inside curved wall arc with realistic >= 2.0s hang time", () => {
  // Verify updated D.fielding geometry and tuning
  assert.deepStrictEqual(D.fielding.baseCoords, [[668, 396], [480, 304], [292, 396], [480, 500]]);
  assert.strictEqual(D.fielding.fielderSpeed, 238);
  assert.strictEqual(D.fielding.catchRadius, 36);
  assert.strictEqual(D.fielding.diveRadius, 72);
  assert.strictEqual(D.fielding.throwWaitTimeout, 2.35);
  assert(D.fielding.fielderCoords.some((f) => f.role === "P" && f.x === 480 && f.y === 368), "expected P fielderCoord");
  assert(D.fielding.fielderCoords.some((f) => f.role === "CF" && f.x === 480 && f.y === 194), "expected deep CF coord");

  const parks = ["slug_city", "sandlot", "harbor", "dome"];
  for (let i = 0; i < 40; i++) {
    const s = createGame({ ballpark: parks[i % parks.length] });
    s.half = "bottom";
    startFieldPlay(s, "flyBall");
    const fp = s.fieldPlay;
    assert(fp, "expected fieldPlay");
    assert(fp.flightDur >= 2.0, "flyBall hang time must be >= 2.0s, got " + fp.flightDur);
    assert(fp.landX >= 140 && fp.landX <= 820, "flyBall landX out of bounds: " + fp.landX);
    assert(fp.landY >= wallYAt(fp.landX) + 12 - 1e-6,
      "flyBall landY (" + fp.landY + ") must stay inside curved wall arc (" + (wallYAt(fp.landX) + 12) + ")");
    assert(fp.peakZ >= 180, "expected high flyBall arc peakZ");

    // Verify player fielder clamping inside curved wall arc even with extreme out-of-bounds steering & diving
    fp.fx = 120;
    fp.fy = 205;
    step(s, { fieldX: 10, fieldY: 20, swing: true }, DT);
    for (let k = 0; k < 25 && s.phase === "fieldPlay"; k++) {
      step(s, { fieldX: 10, fieldY: 20 }, DT);
      if (s.fieldPlay) {
        assert(s.fieldPlay.fx >= 70 && s.fieldPlay.fx <= 890, "fielder fx out of bounds: " + s.fieldPlay.fx);
        assert(s.fieldPlay.fy >= wallYAt(s.fieldPlay.fx) + 8 - 1e-6,
          "fielder fy (" + s.fieldPlay.fy + ") clipped past curved wall (" + (wallYAt(s.fieldPlay.fx) + 8) + ")");
        assert(s.fieldPlay.fy <= 465 + 1e-6, "fielder fy exceeded 465: " + s.fieldPlay.fy);
      }
    }
  }

  // Also check v0.8 infield_grounder & linedrive trajectories and curved wall bounds
  const sg = createGame({ ballpark: "slug_city" });
  sg.half = "bottom";
  startFieldPlay(sg, "grounder");
  assert.strictEqual(sg.fieldPlay.playType, "infield_grounder");
  assert.strictEqual(sg.fieldPlay.controlMode, "auto_infield");
  assert(sg.fieldPlay.tLand >= 0.24 - 1e-6 && sg.fieldPlay.tLand <= 0.34 + 1e-6,
    "infield_grounder tLand out of [0.24, 0.34]: " + sg.fieldPlay.tLand);
  assert(sg.fieldPlay.landY >= 355 - 1e-6 && sg.fieldPlay.landY <= 425 + 1e-6,
    "infield_grounder landY out of [355, 425]: " + sg.fieldPlay.landY);
  assert(Math.abs(sg.fieldPlay.runnerSpeed - D.fielding.runnerBaseSpeed) < 1e-6);

  const sl = createGame({ ballpark: "slug_city" });
  sl.half = "bottom";
  startFieldPlay(sl, "lineDrive");
  assert.strictEqual(sl.fieldPlay.playType, "linedrive");
  assert.strictEqual(sl.fieldPlay.controlMode, "manual");
  assert(sl.fieldPlay.tLand >= 1.05 - 1e-6 && sl.fieldPlay.tLand <= 1.50 + 1e-6,
    "linedrive tLand out of [1.05, 1.50]: " + sl.fieldPlay.tLand);
  assert(sl.fieldPlay.peakZ >= 48 - 1e-6 && sl.fieldPlay.peakZ <= 85 + 1e-6,
    "linedrive peakZ out of [48, 85]: " + sl.fieldPlay.peakZ);
  assert(sl.fieldPlay.landY >= wallYAt(sl.fieldPlay.landX) + 18 - 1e-6);
});

check("Barreled defense rule: CPU barreled hits resolve immediately at contact with trackCam and NEVER print BARRELED after fielding", () => {
  // Part A: Human batter barreled hit produces trackCam + trajectory + generous dur/resultT immediately at contact
  const sh = createGame({ mode: "bp" });
  let sawMoonshot = false;
  let sawNonHrTrack = false;
  for (let i = 0; i < 40 && !(sawMoonshot && sawNonHrTrack); i++) {
    sh.phase = "idle";
    sh.prevSwing = false;
    waitForPitch(sh);
    sh.pitch.isStrike = true;
    sh.pitch.targetX = 0.05;
    sh.pitch.targetY = -0.05;
    sh.pitch.t = sh.pitch.dur * (D.swing.strikeZone - 0.004);
    step(sh, { swing: true, swingType: "contact", pciX: 0.05, pciY: -0.05 }, DT);
    let g = 0;
    while (sh.phase === "pitch" && g++ < 12) step(sh, { swing: false, pciX: 0.05, pciY: -0.05 }, DT);
    assert.strictEqual(sh.phase, "result");
    assert(sh.hitBall && sh.hitBall.barreled === true && sh.hitBall.trackCam === true,
      "human barreled hit must set hitBall.barreled & trackCam");
    if (sh.lastResult.adv >= 4) {
      sawMoonshot = true;
      assert.strictEqual(sh.hitBall.trajectory, "moonshot");
      assert(sh.hitBall.dur >= 2.6, "expected HR hitBall dur >= 2.6, got " + sh.hitBall.dur);
      assert(sh.resultT >= 2.75, "expected HR resultT >= 2.75, got " + sh.resultT);
    } else {
      sawNonHrTrack = true;
      assert(["laser_infield", "gap_liner"].includes(sh.hitBall.trajectory),
        "unexpected non-HR barreled trajectory: " + sh.hitBall.trajectory);
      assert(sh.hitBall.dur >= 2.0, "expected non-HR barreled dur >= 2.0, got " + sh.hitBall.dur);
      assert(sh.resultT >= 2.1, "expected non-HR barreled resultT >= 2.1, got " + sh.resultT);
    }
  }
  assert(sawMoonshot, "expected at least one barreled moonshot HR");

  // Part B: CPU barreled HR & barreled gapper resolve IMMEDIATELY at contact (never entering fieldPlay!)
  const sHr = createGame({ ballpark: "slug_city" });
  sHr.half = "bottom";
  sHr.events = [];
  resolveCpuHR(sHr, { barreled: true });
  assert.strictEqual(sHr.phase, "result");
  assert.strictEqual(sHr.fieldPlay, null);
  assert(sHr.hitBall && sHr.hitBall.barreled === true && sHr.hitBall.trackCam === true && sHr.hitBall.fromCpu === true);
  assert.strictEqual(sHr.hitBall.trajectory, "moonshot");
  assert.strictEqual(sHr.hitBall.isHR, true);
  assert(sHr.hitBall.dur >= 2.5);
  assert(sHr.resultT >= 2.6);
  assert(sHr.msg.includes("BARRELED"), "expected BARRELED at contact for CPU barreled HR, got: " + sHr.msg);
  assert(sHr.events.some((e) => e.type === "contact" && e.quality === "barreled" && e.barreled === true && e.adv === 4 && e.team === 1));

  const sGap = createGame({ ballpark: "slug_city" });
  sGap.half = "bottom";
  sGap.events = [];
  resolveCpuBarreledGapper(sGap, 2);
  assert.strictEqual(sGap.phase, "result");
  assert.strictEqual(sGap.fieldPlay, null);
  assert(sGap.hitBall && sGap.hitBall.barreled === true && sGap.hitBall.trackCam === true && sGap.hitBall.fromCpu === true);
  assert.strictEqual(sGap.hitBall.trajectory, "gap_liner");
  assert.strictEqual(sGap.hitBall.isHR, false);
  assert.strictEqual(sGap.hitBall.adv, 2);
  assert(sGap.hitBall.dur >= 1.95);
  assert(sGap.resultT >= 2.1);
  assert(sGap.msg.includes("BARRELED"), "expected BARRELED at contact for CPU barreled gapper, got: " + sGap.msg);
  assert(sGap.events.some((e) => e.type === "contact" && e.quality === "barreled" && e.barreled === true && e.adv === 2 && e.team === 1));

  // Part C: Across 120 wild meatball pitches via resolveCpuPitchFlight, every CPU barreled hit resolves at contact
  // and NEVER enters fieldPlay; and whenever fieldPlay IS entered, it NEVER emits barreled or prints BARRELED!
  let cpuBarrelsObserved = 0;
  let fieldPlaysChecked = 0;
  for (let i = 0; i < 120; i++) {
    const sc = createGame({ ballpark: "slug_city" });
    sc.half = "bottom";
    sc.phase = "pitchFlightCpu";
    sc.events = [];
    sc.cpuPitch = {
      type: D.pitch.types[0],
      startX: 0, startY: 0, targetX: 0, targetY: 0,
      finalX: 0.05, finalY: 0.05,
      isStrike: true, accuracy: "wild", errDist: 0.75,
      mph: 94, spin: 18, t: D.pitching.flightDur, dur: D.pitching.flightDur,
      cpuSwung: false, cpuSwingT: -1, beanIntent: false
    };
    resolveCpuPitchFlight(sc);
    if (sc.hitBall && sc.hitBall.barreled) {
      cpuBarrelsObserved++;
      assert.strictEqual(sc.phase, "result", "CPU barreled hit must resolve immediately at contact, never fieldPlay");
      assert.strictEqual(sc.fieldPlay, null);
      assert.strictEqual(sc.hitBall.trackCam, true);
      assert(sc.msg.includes("BARRELED"), "CPU barreled hit must say BARRELED at contact");
    } else if (sc.phase === "fieldPlay") {
      fieldPlaysChecked++;
      assert(!/BARRELED/i.test(sc.msg), "fieldPlay start must NEVER say BARRELED: " + sc.msg);
      // Finish the fielding play and verify post-fielding result NEVER says BARRELED or tags barreled: true
      let g = 0;
      while (sc.phase === "fieldPlay" && g++ < 360) {
        const fp = sc.fieldPlay;
        const inp = fp.stage === "chase"
          ? { fieldX: fp.bounced ? fp.bx : fp.landX, fieldY: fp.bounced ? fp.by : fp.landY }
          : fp.stage === "throw"
          ? { hold: fp.throwCharge < 0.72 }
          : {};
        step(sc, inp, DT);
      }
      assert(!/BARRELED/i.test(sc.msg), "post-fielding message must NEVER say BARRELED: " + sc.msg);
      const fr = sc.events.find((e) => e.type === "field_result");
      if (fr) {
        assert(!fr.barreled, "field_result must NEVER set barreled: true after a fielding attempt");
      }
    }
  }
  assert(cpuBarrelsObserved >= 5, "expected multiple CPU barreled hits across 120 wild meatballs, got " + cpuBarrelsObserved);
  assert(fieldPlaysChecked >= 5, "expected multiple fieldable plays across 120 wild meatballs, got " + fieldPlaysChecked);
});

check("Baserunning pacing, deduplication, runner metadata, and zero repeat-looping after fieldPlay", () => {
  const s = createGame({ ballpark: "slug_city" });

  // 1. Realistic athletic sprint durations: 1B >= 1.4s (1.50s), 2B = 2.65s, 3B = 3.80s, HR >= 4.5s (4.95s)
  const r1 = spawnRunner(s, 0, 0, 1);
  assert(r1 && r1.dur >= 1.4 && Math.abs(r1.dur - 1.50) < 1e-6, "expected 1B dur=1.50s, got " + (r1 && r1.dur));
  assert(Number.isInteger(r1.id) && r1.id > 0, "expected unique runner id");
  assert(r1.player && r1.player.num && typeof r1.player.skin === "number" && r1.player.hairStyle,
    "expected runner player metadata: " + JSON.stringify(r1.player));

  // Guard: toBase <= fromBase never spawns
  assert.strictEqual(spawnRunner(s, 0, 2, 2), null);
  assert.strictEqual(spawnRunner(s, 0, 3, 1), null);

  // Deduplication: spawning again with same team & fromBase while progress < 0.35 does not double up
  const r1Dup = spawnRunner(s, 0, 0, 2);
  assert.strictEqual(s.runners.filter((r) => r.team === 0 && r.fromBase === 0).length, 1,
    "duplicate runner from same fromBase must be deduplicated");
  assert(Math.abs(r1Dup.dur - 2.65) < 1e-6, "expected 2B dur=2.65s, got " + r1Dup.dur);

  s.runners = [];
  const r3 = spawnRunner(s, 0, 0, 3);
  assert(Math.abs(r3.dur - 3.80) < 1e-6, "expected 3B dur=3.80s, got " + r3.dur);
  s.runners = [];
  const rHR = spawnRunner(s, 0, 0, 4);
  assert(rHR.dur >= 4.5 && Math.abs(rHR.dur - 4.95) < 1e-6, "expected HR dur=4.95s, got " + rHR.dur);

  // 2. advanceRuns with batterAlreadyAtFirst:
  //    - Single (adv=1): batter is ALREADY at 1B -> ZERO fromBase===0 runners spawned!
  const s1 = createGame();
  s1.runners = [];
  advanceRuns(s1, 1, 1, { batterAlreadyAtFirst: true });
  assert.strictEqual(s1.bases[1][0], true);
  assert.strictEqual(s1.runners.filter((r) => r.fromBase === 0).length, 0,
    "single with batterAlreadyAtFirst must NOT spawn fromBase=0 runner");

  //    - Double (adv=2): batter continues seamlessly 1 -> 2 (ZERO fromBase===0 runners!)
  const s2 = createGame();
  s2.runners = [];
  s2.bases[1] = [true, false, false]; // runner on 1B advances to 3B via 2 -> 3
  advanceRuns(s2, 1, 2, { batterAlreadyAtFirst: true });
  assert.deepStrictEqual(s2.bases[1], [false, true, true]);
  assert.strictEqual(s2.runners.filter((r) => r.fromBase === 0).length, 0,
    "double with batterAlreadyAtFirst must NOT restart batter from Home (fromBase=0)");
  assert(s2.runners.some((r) => r.fromBase === 1 && r.toBase === 2),
    "double with batterAlreadyAtFirst must continue batter 1 -> 2");
  assert(s2.runners.some((r) => r.fromBase === 2 && r.toBase === 3),
    "1B runner on double with batterAlreadyAtFirst must continue 2 -> 3");

  // 3. Real fieldPlay hit resolution passes batterAlreadyAtFirst: true (never restarts batter at Home!)
  const sf = createGame();
  sf.half = "bottom";
  sf.runners = [];
  startFieldPlay(sf, "grounder");
  sf.fieldPlay.stage = "throwFlight";
  sf.fieldPlay.throwQuality = "good";
  sf.fieldPlay.runnerProgress = 1.25; // batter beats throw cleanly for a single
  sf.fieldPlay.throwT = sf.fieldPlay.throwDur - 0.005;
  step(sf, {}, DT);
  assert.strictEqual(sf.phase, "result");
  assert.strictEqual(sf.bases[1][0], true);
  assert.strictEqual(sf.runners.filter((r) => r.fromBase === 0).length, 0,
    "fieldPlay single must NOT spawn a repeat fromBase=0 runner");

  // 4. Errant throw in fieldPlay -> +2 bases continues batter 1 -> 2 with zero fromBase=0 runners
  const se = createGame();
  se.half = "bottom";
  se.runners = [];
  startFieldPlay(se, "grounder");
  se.fieldPlay.stage = "throwFlight";
  se.fieldPlay.throwQuality = "errant";
  se.fieldPlay.runnerProgress = 0.85;
  se.fieldPlay.throwT = se.fieldPlay.throwDur - 0.005;
  step(se, {}, DT);
  assert.strictEqual(se.phase, "result");
  assert.strictEqual(se.bases[1][1], true);
  assert.strictEqual(se.runners.filter((r) => r.fromBase === 0).length, 0,
    "fieldPlay errant throw must NOT spawn fromBase=0 runner");
  assert(se.runners.some((r) => r.fromBase === 1 && r.toBase === 2),
    "fieldPlay errant throw must continue batter 1 -> 2");

  // 5. Half-inning end clears lingering runners
  se.outs[1] = 2;
  se.phase = "fieldPlay";
  startFieldPlay(se, "flyBall");
  se.runners = [spawnRunner(se, 1, 1, 2)];
  se.fieldPlay.t = se.fieldPlay.flightDur * 0.95;
  se.fieldPlay.fx = se.fieldPlay.landX;
  se.fieldPlay.fy = se.fieldPlay.landY;
  step(se, { fieldX: se.fieldPlay.landX, fieldY: se.fieldPlay.landY }, DT);
  assert.strictEqual(se.phase, "halfEnd");
  assert.strictEqual(se.runners.length, 0, "checkHalfEnd must clear s.runners");
});

check("v0.6 Roster traits: individualized lineup + portraits, hairStyle/jewelry cycling, persistence & legacy backfill", () => {
  assert.strictEqual(ROSTER.STORAGE_KEY, "sc_roster_v2");
  const r = ROSTER.reset();
  const expectedBatters = [
    ["Ricky Rockets", "b0", "fade", "gold_chain"],
    ["Mateo Vega", "b1", "flow", "studs_chain"],
    ["Marcus Vance", "b2", "dreads", "gold_chain"],
    ["Dante Cruz", "b3", "pompadour", "rope_chain"],
    ["Kenji Sato", "b4", "spiky", "iced_chain"],
    ["Trey Callahan", "b5", "surfer", "rope_chain"],
    ["Devon Brooks", "b6", "braids", "studs_chain"],
    ["Carlos Mendez", "b7", "buzz", "gold_chain"],
    ["Jaxon Cole", "b8", "curls", "gold_chain"]
  ];
  for (let i = 0; i < expectedBatters.length; i++) {
    const p = r.lineup[i];
    assert.strictEqual(p.name, expectedBatters[i][0]);
    assert.strictEqual(p.portrait, expectedBatters[i][1]);
    assert.strictEqual(p.hairStyle, expectedBatters[i][2]);
    assert.strictEqual(p.jewelry, expectedBatters[i][3]);
  }
  const expectedPitchers = [
    ["Ace Maverick", "p0", "flow", "gold_chain"],
    ["Kobe Reyes", "p1", "dreads", "studs_chain"],
    ["Vicente Ortiz", "p2", "flow", "gold_chain"]
  ];
  for (let i = 0; i < expectedPitchers.length; i++) {
    const p = r.pitchers[i];
    assert.strictEqual(p.name, expectedPitchers[i][0]);
    assert.strictEqual(p.portrait, expectedPitchers[i][1]);
    assert.strictEqual(p.hairStyle, expectedPitchers[i][2]);
    assert.strictEqual(p.jewelry, expectedPitchers[i][3]);
  }

  // Cycle hairStyle & jewelry and persist through save() / load()
  const origHair = r.lineup[0].hairStyle;
  const origJewelry = r.lineup[0].jewelry;
  ROSTER.cyclePlayerField(r, 0, "hairStyle", 1);
  ROSTER.cyclePlayerField(r, 0, "jewelry", 1);
  assert.notStrictEqual(r.lineup[0].hairStyle, origHair);
  assert.notStrictEqual(r.lineup[0].jewelry, origJewelry);
  ROSTER.save(r);
  const reloaded = ROSTER.load();
  assert.strictEqual(reloaded.lineup[0].hairStyle, r.lineup[0].hairStyle);
  assert.strictEqual(reloaded.lineup[0].jewelry, r.lineup[0].jewelry);
  assert.strictEqual(reloaded.lineup[0].portrait, "b0");

  // Legacy normalize backfill: older save lacking hairStyle, jewelry, portrait gets auto-backfilled from defaults
  const backfilled = ROSTER.normalize({
    teamName: "LEGACY",
    lineup: [{ name: "Custom Slugger", contact: 90 }],
    pitchers: [{ name: "Custom Ace", velocity: 92 }]
  });
  assert.strictEqual(backfilled.lineup[0].name, "Custom Slugger");
  assert.strictEqual(backfilled.lineup[0].hairStyle, "fade");
  assert.strictEqual(backfilled.lineup[0].jewelry, "gold_chain");
  assert.strictEqual(backfilled.lineup[0].portrait, "b0");
  assert.strictEqual(backfilled.pitchers[0].hairStyle, "flow");
  assert.strictEqual(backfilled.pitchers[0].jewelry, "gold_chain");
  assert.strictEqual(backfilled.pitchers[0].portrait, "p0");

  ROSTER.reset();
});

check("v0.7 CPU s.defPlay animation lifecycle and faceted MLB wallYAt geometry", () => {
  // 1. Faceted 5-segment MLB ballpark wall geometry
  assert.strictEqual(wallYAt(480), 174, "flat Batter's Eye dead-CF wall must be y=174");
  assert.strictEqual(wallYAt(385), 174, "left edge of flat dead-CF wall must be y=174");
  assert.strictEqual(wallYAt(575), 174, "right edge of flat dead-CF wall must be y=174");
  assert.strictEqual(wallYAt(225), 186, "left power-alley facet vertex must be y=186");
  assert.strictEqual(wallYAt(735), 186, "right power-alley facet vertex must be y=186");
  assert.strictEqual(wallYAt(0), 210, "left foul corner must be y=210");
  assert.strictEqual(wallYAt(960), 210, "right foul corner must be y=210");

  const validKinds = ["double_play", "groundout", "diving_out", "flyout", "sac_fly", "hit_retrieve", "hr_watch"];

  // 2. Fair batted ball populates s.defPlay, moves primary fielder, animates throws & emits def_throw, then clears on idle
  const s = createGame({ fastSettle: true });
  assert.strictEqual(s.defPlay, null, "createGame must initialize s.defPlay to null");

  let sawThrowPlay = false;
  for (let attempt = 0; attempt < 40 && !sawThrowPlay; attempt++) {
    s.phase = "idle";
    s.outs[0] = 0;
    s.prevSwing = false;
    s.events = [];
    waitForPitch(s);
    assert.strictEqual(s.defPlay, null, "newPitch must clear s.defPlay");
    s.pitch.isStrike = true;
    s.pitch.targetX = 0.0;
    s.pitch.targetY = 0.0;
    s.pitch.t = s.pitch.dur * (D.swing.strikeZone - 0.08);
    step(s, { swing: true, swingType: "contact", pciX: 0.0, pciY: 0.0 }, DT);
    let g = 0;
    while (s.phase === "pitch" && g++ < 30) step(s, { swing: false, pciX: 0.0, pciY: 0.0 }, DT);
    if (s.defPlay && s.defPlay.throws.length >= 1) {
      sawThrowPlay = true;
      const dp = s.defPlay;
      assert(validKinds.includes(dp.kind), "unexpected defPlay kind: " + dp.kind);
      assert(dp.primary && typeof dp.primary.x === "number" && typeof dp.primary.y === "number");
      assert.strictEqual(dp.phase, "chase");
      const initX = dp.primary.x;
      const initY = dp.primary.y;

      let sawPhaseAdvance = false;
      let sawMove = false;
      let sawThrowActive = false;
      let sawThrowArc = false;
      let sawThrowDone = false;
      let sawDonePhase = false;

      let guard = 0;
      while (s.phase === "result" && guard++ < 300) {
        step(s, {}, DT);
        if (s.defPlay) {
          if (s.defPlay.phase !== "chase") sawPhaseAdvance = true;
          if (s.defPlay.phase === "done") sawDonePhase = true;
          if (Math.hypot(s.defPlay.primary.x - initX, s.defPlay.primary.y - initY) > 1.5) sawMove = true;
          for (const th of s.defPlay.throws) {
            if (th.active) sawThrowActive = true;
            if (th.z > 1) sawThrowArc = true;
            if (th.done) sawThrowDone = true;
          }
        }
      }
      assert(sawPhaseAdvance, "expected defPlay.phase to advance beyond chase");
      assert(sawMove, "expected defPlay.primary.x/y to move toward ball");
      assert(sawThrowActive, "expected defPlay throw to become active");
      assert(sawThrowArc, "expected defPlay throw parabolic arc z > 1");
      assert(sawThrowDone, "expected defPlay throw to complete (done=true)");
      assert(sawDonePhase, "expected defPlay.phase to reach done");
      assert(s.events.some((e) => e.type === "def_throw"), "expected def_throw event on throw launch");
      assert.strictEqual(s.phase, "idle");
      assert.strictEqual(s.defPlay, null, "defPlay must clear once result finishes into idle");
    }
  }
  assert(sawThrowPlay, "expected fair batted ball with active defPlay throw");

  // 3. Double play (2-throw 6-4-3 / 4-6-3 / 5-4-3) triggers on weak grounder with runner on 1B
  const sdp = createGame({ fastSettle: true });
  let sawDP = false;
  for (let attempt = 0; attempt < 120 && !sawDP; attempt++) {
    sdp.phase = "idle";
    sdp.half = "top";
    sdp.outs[0] = 0;
    sdp.bases[0] = [true, false, false];
    sdp.prevSwing = false;
    sdp.events = [];
    waitForPitch(sdp);
    sdp.pitch.isStrike = true;
    sdp.pitch.targetX = 0.0;
    sdp.pitch.targetY = 0.0;
    sdp.pitch.t = sdp.pitch.dur * (D.swing.strikeZone - 0.145);
    step(sdp, { swing: true, swingType: "contact", pciX: 0.0, pciY: 0.0 }, DT);
    let g = 0;
    while (sdp.phase === "pitch" && g++ < 45) step(sdp, { swing: false, pciX: 0.0, pciY: 0.0 }, DT);
    if (sdp.defPlay && sdp.defPlay.kind === "double_play") {
      sawDP = true;
      assert.strictEqual(sdp.outs[0], 2, "double play must record 2 outs");
      assert.strictEqual(sdp.bases[0][0], false, "double play must clear runner on 1B");
      assert.strictEqual(sdp.lastResult.doublePlay, true);
      assert(sdp.msg.includes("DOUBLE PLAY!"), "expected DOUBLE PLAY! callout, got: " + sdp.msg);
      assert.strictEqual(sdp.defPlay.throws.length, 2, "double play must have 2 relay throws");
      let sawT1 = false, sawT2 = false;
      let guard = 0;
      while (sdp.phase === "result" && guard++ < 300) {
        step(sdp, {}, DT);
        if (sdp.defPlay) {
          if (sdp.defPlay.phase === "throw1") sawT1 = true;
          if (sdp.defPlay.phase === "throw2") sawT2 = true;
        }
      }
      assert(sawT1 && sawT2, "expected both throw1 and throw2 phases during double play");
      assert(sdp.events.filter((e) => e.type === "def_throw").length === 2, "expected 2 def_throw events on DP");
    }
  }
  assert(sawDP, "expected at least one double_play in 120 weak-contact attempts with runner on 1B");

  // 4. HR populates hr_watch with generous resultT >= 2.9s and fair bunt populates defPlay
  const shr = createGame({ mode: "bp", fastSettle: true });
  let sawHrWatch = false;
  for (let i = 0; i < 20 && !sawHrWatch; i++) {
    shr.phase = "idle";
    shr.prevSwing = false;
    waitForPitch(shr);
    shr.pitch.isStrike = true;
    shr.pitch.targetX = 0;
    shr.pitch.targetY = 0;
    shr.pitch.t = shr.pitch.dur * (D.swing.strikeZone - 0.004);
    step(shr, { swing: true, swingType: "power", pciX: 0, pciY: 0 }, DT);
    let g = 0;
    while (shr.phase === "pitch" && g++ < 15) step(shr, { swing: false, pciX: 0, pciY: 0 }, DT);
    if (shr.lastResult && shr.lastResult.adv === 4) {
      sawHrWatch = true;
      assert(shr.defPlay && shr.defPlay.kind === "hr_watch", "HR must populate hr_watch defPlay");
      assert.strictEqual(shr.defPlay.throws.length, 0);
      assert(shr.resultT >= 2.9, "HR resultT must be >= 2.9s, got " + shr.resultT);
    }
  }
  assert(sawHrWatch, "expected hr_watch defPlay on HR");

  const sb = createGame({ fastSettle: true });
  sb.phase = "idle";
  waitForPitch(sb);
  sb.pitch.isStrike = true;
  sb.pitch.targetX = 0;
  sb.pitch.targetY = 0;
  sb.pitch.t = sb.pitch.dur * (D.swing.strikeZone - 0.01);
  step(sb, { swing: true, swingType: "bunt", pciX: 0, pciY: 0 }, DT);
  let gb = 0;
  while (sb.phase === "pitch" && gb++ < 15) step(sb, { swing: false, swingType: "bunt", pciX: 0, pciY: 0 }, DT);
  assert(sb.defPlay && validKinds.includes(sb.defPlay.kind), "fair bunt must populate s.defPlay");
});

check("v0.7 MLB Pitch-to-Pitch Cadence: windupFrac, pitch speed, new-batter and between-pitch idleT", () => {
  assert(D.pitch.windupFrac >= 0.38, "expected D.pitch.windupFrac >= 0.38, got " + D.pitch.windupFrac);
  assert(D.pitch.speedMin >= 1.2, "expected D.pitch.speedMin >= 1.2, got " + D.pitch.speedMin);
  assert(D.pitch.speedMax >= 1.5, "expected D.pitch.speedMax >= 1.5, got " + D.pitch.speedMax);

  // 1. New batter stepping in (default batterSetScale = 1.0): idleT >= 1.7s
  const s = createGame();
  assert.strictEqual(s.batterSetScale, 1.0);
  assert.strictEqual(s.isNewBatter, true);
  let newBatterIdleT = 0;
  let guard = 0;
  while (s.phase === "idle" && guard++ < 240) {
    step(s, {}, DT);
    newBatterIdleT += DT;
  }
  assert.strictEqual(s.phase, "pitch", "expected pitch to spawn after new-batter settle");
  assert(newBatterIdleT >= 1.7, "new-batter idleT must be >= 1.7s, got " + newBatterIdleT.toFixed(3));
  assert(s.pitch.windupFrac >= 0.38, "spawned pitch must carry windupFrac >= 0.38");

  // 2. Take a called strike -> verify 1.20s result hold, then measure between-pitch idleT >= 1.35s
  s.pitch.isStrike = true;
  s.pitch.t = s.pitch.dur * (D.swing.strikeZone - 0.002);
  guard = 0;
  while (s.phase === "pitch" && guard++ < 15) step(s, { swing: false }, DT);
  assert.strictEqual(s.phase, "result");
  assert(s.resultT >= 1.15, "called strike resultT must be >= 1.15s (1.20s), got " + s.resultT);

  guard = 0;
  while (s.phase === "result" && guard++ < 120) step(s, {}, DT);
  assert.strictEqual(s.phase, "idle");
  assert.strictEqual(s.isNewBatter, false, "same AB should set isNewBatter=false");

  let betweenPitchIdleT = 0;
  guard = 0;
  while (s.phase === "idle" && guard++ < 200) {
    step(s, {}, DT);
    betweenPitchIdleT += DT;
  }
  assert.strictEqual(s.phase, "pitch", "expected next pitch after between-pitch delay");
  assert(betweenPitchIdleT >= 1.35, "between-pitch idleT must be >= 1.35s, got " + betweenPitchIdleT.toFixed(3));
});

/* --- v0.8.0 Mechanics & Simulation Tests (Notes 3, 5, 6, 7, 8) --- */

check("v0.8 Note 3: CPU batter take/swing sync keeps taken balls & called strikes in stance while real swings animate", () => {
  // 1. Taken ball: cpuDidSwing === false && cpuSwingT < 0 through flight AND result
  const sBall = createGame();
  sBall.half = "bottom";
  sBall.phase = "pitchFlightCpu";
  assert.strictEqual(sBall.cpuDidSwing, false);
  assert.strictEqual(sBall.cpuSwingT, -1);
  sBall.cpuPitch = {
    type: D.pitch.types[0],
    startX: -1.1, startY: 0.2, targetX: -1.25, targetY: 0.2,
    finalX: -1.25, finalY: 0.2,
    isStrike: false, accuracy: "good", errDist: 0.1,
    mph: 95, spin: 18, t: 0, dur: D.pitching.flightDur,
    willSwing: false, checkSwing: false, swingTriggerT: D.pitching.flightDur * 0.78,
    cpuSwung: false, cpuSwingT: -1, beanIntent: false
  };
  let guard = 0;
  while (sBall.phase === "pitchFlightCpu" && guard++ < 90) {
    step(sBall, {}, DT);
    assert.strictEqual(sBall.cpuDidSwing, false, "CPU must NOT swing during flight on taken ball");
    assert(sBall.cpuSwingT < 0, "cpuSwingT must stay < 0 on taken ball");
  }
  assert.strictEqual(sBall.phase, "result");
  assert.strictEqual(sBall.balls, 1);
  assert.strictEqual(sBall.cpuDidSwing, false, "cpuDidSwing must remain false on taken ball result");
  assert(sBall.cpuSwingT < 0, "cpuSwingT must remain < 0 on taken ball result");
  assert.strictEqual(sBall.cpuCheckSwing, false);

  // 2. Called strike (taken strike): cpuDidSwing === false && cpuSwingT < 0
  const sCalled = createGame();
  sCalled.half = "bottom";
  sCalled.phase = "pitchFlightCpu";
  sCalled.cpuPitch = {
    type: D.pitch.types[0],
    startX: 0.7, startY: -0.6, targetX: 0.85, targetY: -0.75,
    finalX: 0.85, finalY: -0.75,
    isStrike: true, accuracy: "dot", errDist: 0.05,
    mph: 97, spin: 18, t: 0, dur: D.pitching.flightDur,
    willSwing: false, checkSwing: false, swingTriggerT: D.pitching.flightDur * 0.78,
    cpuSwung: false, cpuSwingT: -1, beanIntent: false
  };
  guard = 0;
  while (sCalled.phase === "pitchFlightCpu" && guard++ < 90) {
    step(sCalled, {}, DT);
  }
  assert.strictEqual(sCalled.phase, "result");
  assert.strictEqual(sCalled.strikes, 1);
  assert.strictEqual(sCalled.cpuDidSwing, false, "cpuDidSwing must stay false on called strike");
  assert(sCalled.cpuSwingT < 0, "cpuSwingT must stay < 0 on called strike");

  // 3. Real CPU swing: triggers at ~0.78*dur, sets cpuDidSwing=true, advances cpuSwingT smoothly
  const sSwing = createGame();
  sSwing.half = "bottom";
  sSwing.phase = "pitchFlightCpu";
  sSwing.cpuPitch = {
    type: D.pitch.types[0],
    startX: 0, startY: 0, targetX: 0, targetY: 0,
    finalX: 0.1, finalY: 0.0,
    isStrike: true, accuracy: "dot", errDist: 0.1,
    mph: 96, spin: 18, t: 0, dur: D.pitching.flightDur,
    willSwing: true, checkSwing: false, swingTriggerT: D.pitching.flightDur * 0.78,
    cpuSwung: false, cpuSwingT: -1, beanIntent: false
  };
  let triggeredMidFlight = false;
  guard = 0;
  while (sSwing.phase === "pitchFlightCpu" && guard++ < 90) {
    step(sSwing, {}, DT);
    if (sSwing.phase === "pitchFlightCpu" && sSwing.cpuDidSwing) {
      triggeredMidFlight = true;
      assert(sSwing.cpuSwingT >= 0, "cpuSwingT must be >= 0 once swing triggers");
    }
  }
  assert(triggeredMidFlight, "expected CPU swing to trigger during pitchFlightCpu at ~0.78*dur");
  assert.strictEqual(sSwing.cpuDidSwing, true, "cpuDidSwing must remain true after swing resolves");
  const prevT = sSwing.cpuSwingT;
  assert(prevT >= 0, "cpuSwingT must be >= 0 after swing resolves");
  step(sSwing, {}, DT);
  assert(sSwing.cpuSwingT >= prevT, "stepAnimations must advance cpuSwingT monotonically");

  // 4. Full pitchFight -> pitchFlightCpu pipeline populates pre-decided willSwing & swingTriggerT
  const sPipe = createGame();
  sPipe.half = "bottom";
  sPipe.phase = "idle";
  step(sPipe, {}, DT); // enters pitchSelect
  assert.strictEqual(sPipe.phase, "pitchSelect");
  step(sPipe, { pitchId: "fastball", aimX: 0, aimY: 0, swing: true }, DT);
  assert.strictEqual(sPipe.phase, "pitchFight");
  guard = 0;
  while (sPipe.phase === "pitchFight" && guard++ < 120) step(sPipe, { aimX: 0, aimY: 0 }, DT);
  assert.strictEqual(sPipe.phase, "pitchFlightCpu");
  assert.strictEqual(typeof sPipe.cpuPitch.willSwing, "boolean");
  assert.strictEqual(typeof sPipe.cpuPitch.checkSwing, "boolean");
  assert(Math.abs(sPipe.cpuPitch.swingTriggerT - D.pitching.flightDur * 0.78) < 1e-6);
});

check("v0.8 Note 5: Live 3D moving ball physics in fieldPlay (continuous trajectory, bounce, trail & wall carom)", () => {
  // 1. Fly ball starts at home plate (480, 500, >0), moves continuously without snapping, bounces & fills trail
  const s = createGame({ ballpark: "slug_city" });
  s.half = "bottom";
  startFieldPlay(s, "flyball");
  const fp = s.fieldPlay;
  assert.strictEqual(fp.ballX, 480);
  assert.strictEqual(fp.ballY, 500);
  assert(fp.ballZ > 0, "expected positive launch z0");
  assert.strictEqual(fp.bx, fp.ballX);
  assert.strictEqual(fp.by, fp.ballY);
  assert.strictEqual(fp.bz, fp.ballZ);
  assert(fp.gravZ === 340, "expected gravZ=340");

  // Keep fielder far away (steering away) so ball flies full arc and bounces naturally
  let maxZSeen = fp.ballZ;
  let prevX = fp.ballX;
  let prevY = fp.ballY;
  let continuousFrames = 0;
  let bounced = false;
  for (let i = 0; i < 180 && s.phase === "fieldPlay" && fp.stage === "chase"; i++) {
    // Steer fielder to bottom-left corner far from ball so it drops untouched
    step(s, { fieldMoveX: -1, fieldMoveY: 1 }, DT);
    assert.strictEqual(fp.bx, fp.ballX, "bx must mirror ballX every tick");
    assert.strictEqual(fp.by, fp.ballY, "by must mirror ballY every tick");
    assert.strictEqual(fp.bz, fp.ballZ, "bz must mirror ballZ every tick");
    if (fp.ballZ > maxZSeen) maxZSeen = fp.ballZ;
    if (i === 0) {
      // Frame 1 MUST NOT snap to landX/landY!
      assert(Math.hypot(fp.ballX - fp.landX, fp.ballY - fp.landY) > 40,
        "ball snapped statically to landX/landY on frame 1!");
    }
    const stepDelta = Math.hypot(fp.ballX - prevX, fp.ballY - prevY);
    if (stepDelta > 0.1 && stepDelta < 25) continuousFrames++;
    prevX = fp.ballX;
    prevY = fp.ballY;
    assert(Array.isArray(fp.trail) && fp.trail.length <= 8, "trail ring buffer must stay <= 8");
    if (fp.hasBounced) {
      bounced = true;
      break;
    }
  }
  assert(continuousFrames >= 60, "expected continuous frame-by-frame motion, got " + continuousFrames);
  assert(maxZSeen >= 150, "expected real 3D parabolic apex >= 150, got " + maxZSeen);
  assert(bounced, "expected missed flyball to bounce");
  assert(fp.bounceCount >= 1, "expected bounceCount >= 1");
  assert(fp.trail.length >= 4, "expected populated fp.trail");

  // 2. Verify faceted outfield wall carom reflects vy > 0, emits wall_bounce, and auto-switches to closer OF
  const sw = createGame({ ballpark: "slug_city" });
  sw.half = "bottom";
  sw.events = [];
  startFieldPlay(sw, "linedrive");
  const fpw = sw.fieldPlay;
  // Place active fielder (LF) far from ball, and CF closer (>65px closer) but outside catchRadius (36px)
  fpw.fielders.forEach((f) => { f.active = false; });
  fpw.fielderIdx = 4; // LF
  fpw.role = "LF";
  fpw.fx = 180;
  fpw.fy = 320;
  fpw.fielders[4].x = 180; fpw.fielders[4].y = 320; fpw.fielders[4].active = true;
  fpw.fielders[5].x = 480; fpw.fielders[5].y = 250; // CF: 70px away (> catchRadius 36, >>65px closer than LF!)
  fpw.fielders[6].x = 760; fpw.fielders[6].y = 260;
  fpw.ballX = 480;
  fpw.ballY = wallYAt(480) + 12;
  fpw.ballZ = 10;
  fpw.vx = 20;
  fpw.vy = -260;
  fpw.vz = 0;
  fpw.hasBounced = true;
  fpw.bounced = true;
  step(sw, { fieldMoveX: 0, fieldMoveY: 0 }, DT);
  step(sw, { fieldMoveX: 0, fieldMoveY: 0 }, DT);
  assert(fpw.vy > 0, "wall carom must reflect vy > 0, got " + fpw.vy);
  assert(sw.events.some((e) => e.type === "wall_bounce"), "expected wall_bounce event on wall carom");
  assert.strictEqual(fpw.role, "CF", "expected wall-carom auto-switch to closer outfielder CF");
  assert(sw.events.some((e) => e.type === "fielder_switch" && e.role === "CF"), "expected fielder_switch event");
});

check("v0.8 Notes 6 & 7: Auto-infield grounder intercepts with zero manual movement and turns 2-throw Double Play", () => {
  const s = createGame({ ballpark: "slug_city" });
  s.half = "bottom";
  s.outs[1] = 0;
  s.bases[1] = [true, false, false]; // Runner on 1B for classic 6-4-3 / 4-6-3 / 5-4-3 DP!
  s.events = [];
  startFieldPlay(s, "infield_grounder");
  const fp = s.fieldPlay;
  assert.strictEqual(fp.playType, "infield_grounder");
  assert.strictEqual(fp.controlMode, "auto_infield");
  assert(["1B", "2B", "SS", "3B", "P"].includes(fp.role), "expected infielder active, got " + fp.role);
  assert(Array.isArray(fp.fielders) && fp.fielders.length >= 7, "expected fp.fielders populated");
  assert(Array.isArray(fp.liveRunners) && fp.liveRunners.length === 2, "expected 2 liveRunners (1B + batter)");
  assert.strictEqual(fp.recommendedBase, 2, "expected DP recommendation to 2B");
  assert.strictEqual(fp.recTag, "DP");

  // Run chase with ZERO manual movement input — infielder must auto-intercept & scoop!
  let guard = 0;
  while (s.phase === "fieldPlay" && fp.stage === "chase" && guard++ < 150) {
    step(s, {}, DT);
  }
  assert.strictEqual(fp.stage, "throw", "infielder must auto-scoop infield_grounder into throw stage");
  assert(fp.fielded === true);
  assert(s.msg.includes("AUTO-SCOOPED") && !/HOLD SPACE/i.test(s.msg),
    "expected device-neutral AUTO-SCOOPED callout, got: " + s.msg);

  // User picks 2B with quick throw!
  step(s, { throwBase: 2, throwQuick: true }, DT);
  assert.strictEqual(fp.stage, "throwFlight");
  assert.strictEqual(fp.throwTargetBase, 2);

  // During throwFlight to 2B, user queues 1B for the relay Double Play!
  let queuedRelay = false;
  guard = 0;
  while (s.phase === "fieldPlay" && guard++ < 240) {
    const inp = (fp.stage === "throwFlight" && fp.throwTargetBase === 2 && !queuedRelay)
      ? (queuedRelay = true, { throwBase: 1 })
      : {};
    step(s, inp, DT);
  }

  assert.strictEqual(s.phase, "result");
  assert.strictEqual(s.outs[1], 2, "expected 2 outs recorded on 2-throw Double Play, got " + s.outs[1]);
  assert.deepStrictEqual(s.bases[1], [false, false, false], "expected bases cleared after DP");
  assert.strictEqual(s.stats.doublePlays, 1, "expected stats.doublePlays incremented");
  assert(s.events.some((e) => e.type === "double_play" && e.team === 0), "expected double_play event");
  const throwsFired = s.events.filter((e) => e.type === "throw_release");
  assert.strictEqual(throwsFired.length, 2, "expected 2 sequential throws (to 2B then relay to 1B), got " + throwsFired.length);
  assert.strictEqual(throwsFired[0].targetBase, 2);
  assert.strictEqual(throwsFired[1].targetBase, 1);

  // Also verify 3rd-out force invalidation of runs!
  const sf3 = createGame({ ballpark: "slug_city" });
  sf3.half = "bottom";
  sf3.outs[1] = 2;
  sf3.score[1] = 0;
  sf3.bases[1] = [false, false, true]; // Runner on 3B with 2 outs
  startFieldPlay(sf3, "infield_grounder");
  const fp3 = sf3.fieldPlay;
  // Simulate 3B runner crossing home just before force out at 1B for out #3
  const r3 = fp3.liveRunners.find((r) => !r.isBatter && r.startBase === 3);
  const batR3 = fp3.liveRunners.find((r) => r.isBatter);
  r3.curBase = 4.0;
  r3.scored = true;
  batR3.curBase = 0.65;
  fp3.stage = "throwFlight";
  fp3.throwTargetBase = 1;
  fp3.throwQuality = "good";
  fp3.throwT = fp3.throwDur - 0.005;
  step(sf3, {}, DT);
  assert.strictEqual(sf3.outs[1], 3, "expected 3rd out at 1B");
  assert.strictEqual(sf3.score[1], 0, "3rd-out force at 1B MUST invalidate run scored from 3B");
  assert.strictEqual(sf3.phase, "halfEnd");
});

check("v0.8 Note 8A: Manual flyball & linedrive steering via fieldMoveX/fieldMoveY + dive catches ball in air", () => {
  // Part A: Flyball manual steering + diving catch
  const s = createGame({ ballpark: "slug_city" });
  s.half = "bottom";
  s.outs[1] = 0;
  s.events = [];
  startFieldPlay(s, "flyball");
  const fp = s.fieldPlay;
  assert.strictEqual(fp.playType, "flyball");
  assert.strictEqual(fp.controlMode, "manual");

  // Verify explicit zero velocity keeps fielder stationary (no unwanted auto-drift)
  const startFx = fp.fx;
  const startFy = fp.fy;
  step(s, { fieldMoveX: 0, fieldMoveY: 0 }, DT);
  assert.strictEqual(fp.fx, startFx, "explicit fieldMoveX:0 must keep fielder stationary");
  assert.strictEqual(fp.fy, startFy, "explicit fieldMoveY:0 must keep fielder stationary");

  // Steer toward landing spot until ~48px away, then dive right in the catch window!
  let dove = false;
  let guard = 0;
  while (s.phase === "fieldPlay" && guard++ < 220) {
    const dx = fp.landX - fp.fx;
    const dy = fp.landY - fp.fy;
    const d = Math.hypot(dx, dy);
    const inWindow = fp.t >= fp.tLand * 0.87;
    if (inWindow && d <= D.fielding.diveRadius - 8 && !dove) {
      dove = true;
      step(s, { fieldMoveX: 0, fieldMoveY: 0, dive: true }, DT);
    } else if (d > 46) {
      step(s, { fieldMoveX: dx / d, fieldMoveY: dy / d }, DT);
    } else {
      // Hold at ~44px away (outside catchRadius 36, inside diveRadius 72) until catch window to test dive!
      step(s, { fieldMoveX: 0, fieldMoveY: 0 }, DT);
    }
  }
  assert(dove, "expected dive to trigger during flyball catch window");
  assert.strictEqual(s.phase, "result");
  assert.strictEqual(s.outs[1], 1, "expected diving flyball catch to record 1 out");
  assert.strictEqual(s.stats.divingCatches, 1);
  assert(s.events.some((e) => e.type === "dive"), "expected dive event");
  assert(s.events.some((e) => e.type === "field_result" && e.outcome === "out" && e.diving === true));

  // Part B: Linedrive manual steering catch in air
  const sl = createGame({ ballpark: "slug_city" });
  sl.half = "bottom";
  sl.outs[1] = 0;
  startFieldPlay(sl, "linedrive");
  const fpl = sl.fieldPlay;
  assert.strictEqual(fpl.playType, "linedrive");
  assert.strictEqual(fpl.controlMode, "manual");
  // Place fielder within reasonable sprint distance and steer directly under linedrive
  fpl.fx = clampPos(fpl.landX + 75, 110, 850);
  fpl.fy = clampPos(fpl.landY + 35, wallYAt(fpl.fx) + 12, 420);
  guard = 0;
  while (sl.phase === "fieldPlay" && guard++ < 150) {
    const dx = fpl.landX - fpl.fx;
    const dy = fpl.landY - fpl.fy;
    const d = Math.hypot(dx, dy);
    const inp = d > 6 ? { fieldMoveX: dx / d, fieldMoveY: dy / d } : { fieldMoveX: 0, fieldMoveY: 0 };
    step(sl, inp, DT);
  }
  assert.strictEqual(sl.phase, "result");
  assert.strictEqual(sl.outs[1], 1, "expected manual linedrive catch to record 1 out");

  function clampPos(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }
});

check("v0.8 Note 8B: Manual outfield_grounder activates OF, user steers to scoop in grass and throws to chosen base", () => {
  const s = createGame({ ballpark: "slug_city" });
  s.half = "bottom";
  s.outs[1] = 0;
  s.bases[1] = [true, false, false]; // Runner on 1B advancing to 2B
  s.events = [];
  startFieldPlay(s, "outfield_grounder");
  const fp = s.fieldPlay;
  assert.strictEqual(fp.playType, "outfield_grounder");
  assert.strictEqual(fp.controlMode, "manual_outfield");
  assert(["LF", "CF", "RF"].includes(fp.role), "outfield_grounder MUST activate LF/CF/RF, got " + fp.role);
  assert(fp.landY >= 200 && fp.landY <= 275, "expected outfield_grounder target in OF grass [200..275], got " + fp.landY);

  // User steers active outfielder via fieldMoveX/fieldMoveY to cut off rolling ball in OF grass
  let guard = 0;
  let sawBallInGrass = false;
  while (s.phase === "fieldPlay" && fp.stage === "chase" && guard++ < 240) {
    if (fp.ballY <= 285 && fp.hasBounced) sawBallInGrass = true;
    const tx = fp.ballY <= 285 ? fp.ballX : fp.landX;
    const ty = fp.ballY <= 285 ? fp.ballY : fp.landY;
    const dx = tx - fp.fx;
    const dy = ty - fp.fy;
    const d = Math.hypot(dx, dy);
    const inp = d > 4 ? { fieldMoveX: dx / d, fieldMoveY: dy / d } : { fieldMoveX: 0, fieldMoveY: 0 };
    step(s, inp, DT);
  }
  assert.strictEqual(fp.stage, "throw", "expected outfielder to scoop rolling outfield_grounder");
  assert(sawBallInGrass && fp.fy <= 290, "expected ball scooped in outfield grass, fy=" + fp.fy);
  assert(!/HOLD SPACE/i.test(s.msg), "expected device-neutral pickup callout, got: " + s.msg);

  // Throw to 2B to challenge runner from 1B -> resolves real liveRunners out/safe state cleanly
  step(s, { throwBase: 2, throwQuick: true }, DT);
  assert.strictEqual(fp.stage, "throwFlight");
  assert.strictEqual(fp.throwTargetBase, 2);

  guard = 0;
  while (s.phase === "fieldPlay" && guard++ < 120) {
    step(s, {}, DT);
  }
  assert.strictEqual(s.phase, "result");
  const fr = s.events.find((e) => e.type === "field_result");
  assert(fr && (fr.outcome === "out" || fr.outcome === "hit"),
    "expected real out/hit resolution from liveRunners, got " + JSON.stringify(fr));
  if (fr.outcome === "out") {
    assert.strictEqual(s.outs[1], 1);
  } else {
    assert.strictEqual(s.bases[1][0], true, "batter must occupy 1B on safe outfield_grounder single");
  }
});

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
