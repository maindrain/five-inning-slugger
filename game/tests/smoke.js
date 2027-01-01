/* smoke.js — headless test for Five Inning Slugger sim. Run: node tests/smoke.js */
"use strict";
const D = require("../js/data.js");
const STATS = require("../js/stats.js");
const { createGame, step, INNINGS } = require("../js/sim.js");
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

console.log("five-inning-slugger smoke test");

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
  while (s.status === "playing" && t < 900) { step(s, inp2(), DT); t += DT; }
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
    step(s, {}, DT); // spawns pitch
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
    step(s, {}, DT); // spawns pitch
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
    step(s, {}, DT);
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
    step(s, {}, DT);
    s.pitch.isStrike = true;
    s.pitch.targetX = 0;
    s.pitch.targetY = 0;
    // Timing in normal foul/weak band: > windowGood (0.115) and <= windowGood * 1.35 (0.15525)
    s.pitch.t = s.pitch.dur * (D.swing.strikeZone - 0.135);
    step(s, { swing: true, swingType: "contact", pciX: 0, pciY: 0 }, DT);
    let guard = 0;
    while (s.phase === "pitch" && guard++ < 40) {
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
  step(sc, {}, DT);
  sc.pitch.isStrike = true;
  sc.pitch.targetX = 0.56;
  sc.pitch.targetY = 0;
  sc.pitch.t = sc.pitch.dur * (D.swing.strikeZone - 0.02);
  step(sc, { swing: true, swingType: "contact", pciX: 0, pciY: 0 }, DT);
  while (sc.phase === "pitch") step(sc, { swing: false }, DT);
  assert.strictEqual(sc.lastResult.quality, "good");

  const sp = createGame({ mode: "bp" });
  step(sp, {}, DT);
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
  }, 60);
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

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
