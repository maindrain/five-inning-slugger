/*
   Arcade baseball simulation engine for Five Inning Slugger.
   Pure deterministic/RNG state machine — ZERO DOM dependencies. */
(function (root) {
  "use strict";
  const D = root.GF_DATA;
  const INNINGS = D.innings;

  function clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
  }

  function randRange(lo, hi) {
    return lo + Math.random() * (hi - lo);
  }

  function createGame(opts) {
    opts = opts || {};
    const mode = opts.mode === "bp" ? "bp" : "game";
    const pitchFilter = opts.pitchFilter || "all";
    return {
      mode,
      pitchFilter,
      status: "playing",           // playing | gameOver
      inning: 1,
      half: "top",                 // top = player bats, bottom = player fields
      outs: [0, 0],                // [top half outs, bottom half outs]
      bases: [[false, false, false], [false, false, false]], // [team][1B,2B,3B]
      score: [0, 0],               // [player, cpu]
      strikes: 0,
      balls: 0,
      phase: "idle",               // idle|pitch|result|fieldWait|fieldSwing|halfEnd
      pitch: null,
      swingT: -1,
      swingType: "contact",        // contact | power
      swingPciX: 0,
      swingPciY: 0,
      pciX: 0,
      pciY: 0,
      lastResult: null,
      lastPitchDot: null,
      hitBall: null,
      runners: [],
      fieldT: 0,
      fieldMarker: 0.5,
      fieldDur: 1.4,
      aiPending: null,             // {kind:'hr'|'hit'|'out'}
      msg: "",
      msgT: 0,
      resultT: 0,
      halfEndT: 0,
      time: 0,
      pitchCount: 0,
      prevSwing: false,
      extra: false,
      events: [],
      stats: {
        ab: 0,
        hits: 0,
        singles: 0,
        doubles: 0,
        triples: 0,
        hrs: 0,
        barrels: 0,
        walks: 0,
        strikeouts: 0,
        rbis: 0,
        maxExitVelo: 0,
        longestHr: 0,
        pitchesSeen: 0,
        bpStreak: 0,
        bpBestStreak: 0,
        inningRuns: [[0, 0, 0, 0, 0], [0, 0, 0, 0, 0]]
      }
    };
  }

  function say(s, m, t) {
    s.msg = m;
    s.msgT = t || 1.5;
  }

  function emit(s, ev) {
    if (!s.events) s.events = [];
    s.events.push(ev);
    if (s.events.length > 32) s.events.shift();
  }

  function emitHeckle(s, category, side) {
    const pool = D.heckles && D.heckles[category];
    if (!pool || !pool.length) return;
    const text = pool[Math.floor(Math.random() * pool.length)];
    emit(s, { type: "heckle", text, side: side || "dugout", category });
  }

  function recordInningRuns(s, team, runs) {
    if (!runs || runs <= 0) return;
    const idx = Math.max(0, s.inning - 1);
    const arr = s.stats.inningRuns[team];
    while (arr.length <= idx) arr.push(0);
    arr[idx] += runs;
  }

  function pickPitchType(filterId) {
    const types = D.pitch.types;
    if (filterId && filterId !== "all") {
      for (const t of types) {
        if (t.id === filterId) return t;
      }
    }
    const total = types.reduce((a, t) => a + t.w, 0);
    let r = Math.random() * total;
    let pick = types[0];
    for (const t of types) {
      r -= t.w;
      if (r <= 0) { pick = t; break; }
    }
    return pick;
  }

  function newPitch(s) {
    const pick = pickPitchType(s.pitchFilter);
    const dur = randRange(D.pitch.speedMin, D.pitch.speedMax) / pick.speedMul;
    const strikeRate = s.mode === "bp" ? D.pitch.bpStrikeRate : D.pitch.strikeRate;
    const isStrike = Math.random() < strikeRate;

    let targetX, targetY;
    if (isStrike) {
      targetX = randRange(-0.88, 0.88);
      targetY = randRange(-0.88, 0.88);
    } else {
      const modeRoll = Math.random();
      const sx = Math.random() < 0.5 ? -1 : 1;
      const sy = Math.random() < 0.5 ? -1 : 1;
      if (modeRoll < 0.45) {
        // Outside horizontally (just off the corner)
        targetX = sx * randRange(1.08, 1.38);
        targetY = randRange(-0.92, 0.92);
      } else if (modeRoll < 0.90) {
        // High or low chase pitch
        targetX = randRange(-0.92, 0.92);
        targetY = sy * randRange(1.08, 1.38);
      } else {
        // Corner chase pitch
        targetX = sx * randRange(1.08, 1.32);
        targetY = sy * randRange(1.08, 1.32);
      }
    }

    const startX = targetX - pick.breakX * 0.65;
    const startY = targetY - pick.breakY * 0.65;
    const mph = Math.round(randRange(pick.mphMin, pick.mphMax));

    s.pitch = {
      type: pick,
      dur,
      windupFrac: D.pitch.windupFrac,
      t: 0,
      mph,
      targetX,
      targetY,
      startX,
      startY,
      isStrike,
      spin: pick.spin,
      released: false
    };
    s.swingT = -1;
    s.hitBall = null;
    s.phase = "pitch";
    s.pitchCount++;
    s.stats.pitchesSeen++;

    if (Math.random() < 0.15) {
      emitHeckle(s, "idle", "dugout");
    }
  }

  function batterTeam(s) {
    return s.half === "top" ? 0 : 1;
  }

  function spawnRunner(s, team, fromBase, toBase) {
    const steps = Math.max(1, toBase - fromBase);
    s.runners.push({
      fromBase,
      toBase,
      progress: 0,
      dur: 0.9 + steps * 0.2,
      team
    });
  }

  /* Standard base advancement on hits. adv: 1=single 2=double 3=triple 4=HR.
     Returns runs scored; mutates s.bases[team], s.score[team], and spawns animated runners. */
  function advanceRuns(s, team, adv) {
    const B = s.bases[team];
    const nb = [false, false, false];
    let runs = 0;

    if (adv >= 4) {
      runs++;
      spawnRunner(s, team, 0, 4);
    } else {
      nb[adv - 1] = true;
      spawnRunner(s, team, 0, adv);
    }

    if (B[2]) {
      if (adv >= 1) {
        runs++;
        spawnRunner(s, team, 3, 4);
      } else {
        nb[2] = true;
      }
    }

    if (B[1]) {
      if (adv >= 2) {
        runs++;
        spawnRunner(s, team, 2, 4);
      } else if (adv === 1) {
        nb[2] = true;
        spawnRunner(s, team, 2, 3);
      } else {
        nb[1] = true;
      }
    }

    if (B[0]) {
      if (adv >= 3) {
        runs++;
        spawnRunner(s, team, 1, 4);
      } else if (adv === 2) {
        nb[2] = true;
        spawnRunner(s, team, 1, 3);
      } else if (adv === 1) {
        nb[1] = true;
        spawnRunner(s, team, 1, 2);
      } else {
        nb[0] = true;
      }
    }

    s.bases[team] = nb;
    s.score[team] += runs;
    return runs;
  }

  /* Baseball walk advancement: forces ONLY forced runners.
     1B->2B, 2B->3B only if 1B occupied, 3B scores only if bases loaded. */
  function advanceWalk(s, team) {
    const B = s.bases[team];
    const nb = [true, B[1], B[2]];
    let runs = 0;

    spawnRunner(s, team, 0, 1);

    if (B[0]) {
      nb[1] = true;
      spawnRunner(s, team, 1, 2);
      if (B[1]) {
        if (B[2]) {
          runs++;
          spawnRunner(s, team, 3, 4);
        }
        nb[2] = true;
        spawnRunner(s, team, 2, 3);
      }
    }

    s.bases[team] = nb;
    s.score[team] += runs;
    return runs;
  }

  function makeHitBall(opts) {
    return {
      t: 0,
      dur: opts.dur,
      spray: opts.spray,
      peakZ: opts.peakZ,
      dist: opts.dist,
      isHR: Boolean(opts.isHR),
      isOut: Boolean(opts.isOut),
      isFoul: Boolean(opts.isFoul),
      barreled: Boolean(opts.barreled),
      landed: false
    };
  }

  function computeSpray(signedOff, isFoul) {
    const pullSign = signedOff < 0 ? -1 : 1;
    if (isFoul) {
      return pullSign * randRange(1.18, 1.55);
    }
    const base = clamp(signedOff * 5.2, -0.82, 0.82);
    return clamp(base + randRange(-0.22, 0.22), -0.96, 0.96);
  }

  function evaluateSwing(s, p) {
    const signedOff = (s.swingT / p.dur) - D.swing.strikeZone;
    const absOff = Math.abs(signedOff);
    const swingType = s.swingType === "power" ? "power" : "contact";
    const pciCfg = D.swing.pci[swingType] || D.swing.pci.contact;
    const pciDist = Math.hypot(s.swingPciX - p.targetX, s.swingPciY - p.targetY);
    const inBarrelZone = Math.abs(p.targetX) <= 1.05 && Math.abs(p.targetY) <= 1.05;

    // 1. BARRELED tier (strictly in/near zone, dead-center PCI & timing)
    if (absOff <= D.swing.windowBarrel && pciDist <= pciCfg.barrelRadius && inBarrelZone) {
      return { quality: "barreled", signedOff, absOff, pciDist, pciCfg, swingType, chase: false };
    }

    // 2. Out-of-zone chase pitch: never barreled/perfect/good; chase contact allowed if PCI tracks it
    if (!p.isStrike) {
      if (pciDist <= pciCfg.radius * 1.15 && absOff <= D.swing.windowFoul) {
        const isFoul = Math.random() < 0.52;
        const quality = isFoul ? "foul" : (signedOff < 0 ? "early" : "late");
        return { quality, signedOff, absOff, pciDist, pciCfg, swingType, chase: true };
      }
      return { quality: "whiff", signedOff, absOff, pciDist, pciCfg, swingType, chase: true };
    }

    // 3. PERFECT tier (in-zone)
    if (absOff <= D.swing.windowPerfect && pciDist <= pciCfg.radius * 0.72) {
      return { quality: "perfect", signedOff, absOff, pciDist, pciCfg, swingType, chase: false };
    }

    // 4. GOOD tier (in-zone)
    if (absOff <= D.swing.windowGood && pciDist <= pciCfg.radius) {
      return { quality: "good", signedOff, absOff, pciDist, pciCfg, swingType, chase: false };
    }

    // 5. EARLY / LATE / FOUL
    if (absOff <= D.swing.windowFoul && pciDist <= pciCfg.radius * 1.25) {
      const isFoul = Math.random() < 0.48;
      const quality = isFoul ? "foul" : (signedOff < 0 ? "early" : "late");
      return { quality, signedOff, absOff, pciDist, pciCfg, swingType, chase: false };
    }

    // 6. WHIFF
    return { quality: "whiff", signedOff, absOff, pciDist, pciCfg, swingType, chase: false };
  }

  function rollOutcome(evalInfo) {
    const q = evalInfo.quality;
    const isPower = evalInfo.swingType === "power";
    const hrBoost = evalInfo.pciCfg.hrBoost || 0;
    const r = Math.random();

    if (q === "barreled") {
      // GUARANTEED UNCATCHABLE! Always HR (78% Contact / 92% Power) or screaming 2B/3B
      const hrChance = isPower ? 0.92 : 0.78;
      let adv;
      if (r < hrChance) adv = 4;
      else if (r < hrChance + (1 - hrChance) * 0.35) adv = 3;
      else adv = 2;

      const exitVelo = Math.round(randRange(106, 115) + (isPower ? 4 : 0)); // 106-119 MPH
      const launchAngle = Math.round(adv === 4 ? randRange(25, 34) : randRange(22, 28));
      const distance = Math.round(adv === 4 ? randRange(395, 478) : randRange(315, 365));
      return {
        adv,
        exitVelo,
        launchAngle,
        distance,
        barreled: true,
        batFlip: adv === 4,
        peakZ: adv === 4 ? randRange(0.68, 0.96) : randRange(0.30, 0.46),
        dur: adv === 4 ? 1.85 : 1.35
      };
    }

    if (q === "perfect") {
      const hrProb = clamp(0.42 + hrBoost, 0, 0.75);
      let adv;
      if (r < hrProb) adv = 4;
      else if (r < hrProb + 0.14) adv = 3;
      else if (r < hrProb + 0.42) adv = 2;
      else adv = 1;

      const exitVelo = Math.round(randRange(96, 108));
      const launchAngle = Math.round(adv === 4 ? randRange(24, 34) : adv >= 2 ? randRange(16, 26) : randRange(8, 18));
      const distance = Math.round(
        adv === 4 ? randRange(375, 435)
        : adv === 3 ? randRange(310, 355)
        : adv === 2 ? randRange(275, 325)
        : randRange(195, 255)
      );
      return {
        adv,
        exitVelo,
        launchAngle,
        distance,
        barreled: false,
        batFlip: adv === 4,
        peakZ: adv === 4 ? randRange(0.60, 0.85) : adv >= 2 ? randRange(0.32, 0.50) : randRange(0.16, 0.28),
        dur: adv === 4 ? 1.75 : adv >= 2 ? 1.35 : 1.15
      };
    }

    if (q === "good") {
      // 18% hard lineout, otherwise mix of 1B/2B/3B/HR (with hrBoost)
      const outProb = 0.18;
      const hrProb = 0.08 + hrBoost;
      let adv;
      if (r < outProb) adv = 0;
      else if (r < outProb + hrProb) adv = 4;
      else if (r < outProb + hrProb + 0.06) adv = 3;
      else if (r < outProb + hrProb + 0.30) adv = 2;
      else adv = 1;

      const exitVelo = Math.round(randRange(84, 99));
      const launchAngle = Math.round(adv === 4 ? randRange(25, 35) : adv === 0 ? randRange(10, 22) : randRange(10, 24));
      const distance = Math.round(
        adv === 4 ? randRange(365, 415)
        : adv === 3 ? randRange(295, 340)
        : adv === 2 ? randRange(260, 305)
        : adv === 1 ? randRange(175, 245)
        : randRange(165, 260)
      );
      return {
        adv,
        exitVelo,
        launchAngle,
        distance,
        barreled: false,
        batFlip: false,
        peakZ: adv === 4 ? randRange(0.58, 0.80) : adv === 0 ? randRange(0.18, 0.34) : randRange(0.20, 0.42),
        dur: adv === 4 ? 1.70 : adv >= 2 ? 1.30 : 1.10
      };
    }

    // Weak contact (early / late / chase ball in play): groundout/popout or bloop single
    const outProb = evalInfo.chase ? 0.70 : 0.62;
    const adv = r < outProb ? 0 : 1;
    const exitVelo = Math.round(randRange(64, 83));
    const launchAngle = Math.round(adv === 0 ? (Math.random() < 0.5 ? randRange(-12, 8) : randRange(38, 62)) : randRange(12, 26));
    const distance = Math.round(adv === 0 ? randRange(45, 165) : randRange(150, 215));
    return {
      adv,
      exitVelo,
      launchAngle,
      distance,
      barreled: false,
      batFlip: false,
      peakZ: launchAngle > 30 ? randRange(0.55, 0.78) : randRange(0.06, 0.22),
      dur: adv === 0 ? 1.00 : 1.15
    };
  }

  function resolveSwing(s, evalInfo) {
    const team = batterTeam(s);
    const q = evalInfo.quality;

    if (q === "whiff") {
      s.strikes++;
      if (s.mode === "bp") {
        if (s.strikes >= 3) {
          s.strikes = 0;
          s.balls = 0;
          s.stats.bpStreak = 0;
        }
        s.lastResult = { quality: "whiff", adv: 0, runs: 0, isOut: false, isFoul: false, strikeout: false };
        emit(s, { type: "whiff", strikes: s.strikes, strikeout: false });
        say(s, "SWING AND A MISS", 0.9);
        s.phase = "result";
        s.resultT = 0.9;
        return;
      }

      if (s.strikes >= 3) {
        s.stats.ab++;
        s.stats.strikeouts++;
        s.lastResult = { quality: "whiff", adv: 0, runs: 0, isOut: true, isFoul: false, strikeout: true };
        emit(s, { type: "whiff", strikes: 3, strikeout: true });
        if (Math.random() < 0.45) emitHeckle(s, "out", "crowd");
        batterOut(s, "STRIKEOUT");
        return;
      }

      s.lastResult = { quality: "whiff", adv: 0, runs: 0, isOut: false, isFoul: false, strikeout: false };
      emit(s, { type: "whiff", strikes: s.strikes, strikeout: false });
      if (Math.random() < 0.25) emitHeckle(s, "strike", "dugout");
      say(s, "SWING AND A MISS — strike " + s.strikes, 1.0);
      s.phase = "result";
      s.resultT = 1.0;
      return;
    }

    if (q === "foul") {
      const foulTipOut = s.mode !== "bp" &&
        s.strikes === 2 &&
        evalInfo.absOff > D.swing.windowGood * 1.35 &&
        Math.random() < 0.12;
      const exitVelo = Math.round(randRange(58, 86));
      const launchAngle = Math.round(randRange(15, 52));
      const distance = Math.round(randRange(70, 195));

      s.hitBall = makeHitBall({
        dur: 0.85,
        spray: computeSpray(evalInfo.signedOff, true),
        peakZ: randRange(0.28, 0.65),
        dist: distance,
        isHR: false,
        isOut: foulTipOut,
        isFoul: true,
        barreled: false
      });

      if (foulTipOut) {
        s.stats.ab++;
        s.stats.strikeouts++;
        s.lastResult = {
          quality: "foul", adv: 0, runs: 0, exitVelo, launchAngle, distance,
          barreled: false, batFlip: false, isOut: true, isFoul: true, strikeout: true
        };
        emit(s, {
          type: "contact", quality: "foul", adv: 0, runs: 0, exitVelo, launchAngle, distance,
          barreled: false, batFlip: false, isOut: true, isFoul: true, strikeout: true, team
        });
        batterOut(s, "FOUL-TIP STRIKEOUT");
        return;
      }

      // Standard 2-strike foul rule: stays at 2 strikes if already 2 (BP shows clean FOUL BALL)
      if (s.mode !== "bp" && s.strikes < 2) s.strikes++;
      s.lastResult = {
        quality: "foul", adv: 0, runs: 0, exitVelo, launchAngle, distance,
        barreled: false, batFlip: false, isOut: false, isFoul: true, strikeout: false
      };
      emit(s, {
        type: "contact", quality: "foul", adv: 0, runs: 0, exitVelo, launchAngle, distance,
        barreled: false, batFlip: false, isOut: false, isFoul: true, strikeout: false, team
      });
      say(s, s.mode === "bp" ? "FOUL BALL" : ("FOUL BALL — strike " + s.strikes), 1.0);
      s.phase = "result";
      s.resultT = 1.0;
      return;
    }

    // Ball in play: barreled, perfect, good, early, or late
    const out = rollOutcome(evalInfo);
    s.strikes = 0;
    s.balls = 0;
    s.stats.ab++;

    const spray = computeSpray(evalInfo.signedOff, false);
    s.hitBall = makeHitBall({
      dur: out.dur,
      spray,
      peakZ: out.peakZ,
      dist: out.distance,
      isHR: out.adv === 4,
      isOut: out.adv === 0,
      isFoul: false,
      barreled: out.barreled
    });

    if (out.adv === 0) {
      s.lastResult = {
        quality: q, adv: 0, runs: 0,
        exitVelo: out.exitVelo, launchAngle: out.launchAngle, distance: out.distance,
        barreled: false, batFlip: false, isOut: true, isFoul: false, strikeout: false
      };
      emit(s, {
        type: "contact", quality: q, adv: 0, runs: 0,
        exitVelo: out.exitVelo, launchAngle: out.launchAngle, distance: out.distance,
        barreled: false, batFlip: false, isOut: true, isFoul: false, strikeout: false, team
      });
      if (s.mode === "bp") {
        s.stats.bpStreak = 0;
        s.outs[0] = 0;
        say(s, q === "good" ? "HARD LINEOUT" : "WEAK GROUNDOUT", 1.05);
        s.phase = "result";
        s.resultT = 1.05;
      } else {
        if (Math.random() < 0.35) emitHeckle(s, "out", "crowd");
        batterOut(s, q === "good" ? "HARD LINEOUT" : "WEAK GROUNDOUT");
      }
      return;
    }

    // Hit!
    const runs = advanceRuns(s, team, out.adv);
    s.stats.hits++;
    if (out.adv === 1) s.stats.singles++;
    else if (out.adv === 2) s.stats.doubles++;
    else if (out.adv === 3) s.stats.triples++;
    else s.stats.hrs++;

    if (out.barreled) s.stats.barrels++;
    if (runs > 0) {
      s.stats.rbis += runs;
      if (s.mode !== "bp") recordInningRuns(s, team, runs);
    }
    if (out.exitVelo > s.stats.maxExitVelo) s.stats.maxExitVelo = out.exitVelo;
    if (out.adv === 4 && out.distance > s.stats.longestHr) s.stats.longestHr = out.distance;

    if (s.mode === "bp") {
      s.stats.bpStreak++;
      if (s.stats.bpStreak > s.stats.bpBestStreak) s.stats.bpBestStreak = s.stats.bpStreak;
    }

    s.lastResult = {
      quality: q, adv: out.adv, runs,
      exitVelo: out.exitVelo, launchAngle: out.launchAngle, distance: out.distance,
      barreled: out.barreled, batFlip: out.batFlip, isOut: false, isFoul: false, strikeout: false
    };
    emit(s, {
      type: "contact", quality: q, adv: out.adv, runs,
      exitVelo: out.exitVelo, launchAngle: out.launchAngle, distance: out.distance,
      barreled: out.barreled, batFlip: out.batFlip, isOut: false, isFoul: false, strikeout: false, team
    });

    if (out.adv === 4) emitHeckle(s, "hr", "crowd");
    else if (out.barreled) emitHeckle(s, "barrel", "dugout");

    const names = { 1: "SINGLE", 2: "DOUBLE", 3: "TRIPLE", 4: "HOME RUN" };
    const runTxt = runs ? "  " + runs + " run" + (runs > 1 ? "s" : "") : "";
    let callout;
    if (out.barreled && out.adv === 4) callout = "BARRELED! HOME RUN! " + out.distance + " FT!" + runTxt;
    else if (out.adv === 4) callout = "HOME RUN! " + out.distance + " FT!" + runTxt;
    else if (out.barreled) callout = "BARRELED " + names[out.adv] + "! " + out.exitVelo + " MPH" + runTxt;
    else callout = names[out.adv] + "!" + runTxt;

    const dur = out.adv === 4 ? 2.0 : 1.55;
    say(s, callout, dur);
    s.phase = "result";
    s.resultT = dur;
  }

  function resolveTake(s, p) {
    const team = batterTeam(s);
    if (p.isStrike) {
      s.strikes++;
      if (s.mode === "bp") {
        if (s.strikes >= 3) {
          s.strikes = 0;
          s.balls = 0;
          s.stats.bpStreak = 0;
        }
        s.lastResult = { quality: "called_strike", isStrike: true, strikeout: false };
        emit(s, { type: "called_strike", strikes: s.strikes, strikeout: false });
        say(s, "CALLED STRIKE", 0.9);
        s.phase = "result";
        s.resultT = 0.9;
        return;
      }

      if (s.strikes >= 3) {
        s.stats.ab++;
        s.stats.strikeouts++;
        s.lastResult = { quality: "strikeout", isStrike: true, strikeout: true };
        emit(s, { type: "called_strike", strikes: 3, strikeout: true });
        if (Math.random() < 0.45) emitHeckle(s, "out", "crowd");
        batterOut(s, "STRIKEOUT");
        return;
      }

      s.lastResult = { quality: "called_strike", isStrike: true, strikeout: false };
      emit(s, { type: "called_strike", strikes: s.strikes, strikeout: false });
      if (Math.random() < 0.22) emitHeckle(s, "strike", "dugout");
      say(s, "CALLED STRIKE " + s.strikes, 1.0);
      s.phase = "result";
      s.resultT = 1.0;
      return;
    }

    // Ball taken!
    s.balls++;
    if (s.mode === "bp") {
      if (s.balls >= 4) {
        s.balls = 0;
        s.strikes = 0;
      }
      s.lastResult = { quality: "ball", isStrike: false, walk: false };
      emit(s, { type: "ball", balls: s.balls, walk: false });
      say(s, "BALL " + s.balls, 0.85);
      s.phase = "result";
      s.resultT = 0.85;
      return;
    }

    if (s.balls >= 4) {
      const runs = advanceWalk(s, team);
      s.stats.walks++;
      if (runs > 0) {
        s.stats.rbis += runs;
        recordInningRuns(s, team, runs);
      }
      s.balls = 0;
      s.strikes = 0;
      s.lastResult = { quality: "walk", runs, walk: true };
      emit(s, { type: "ball", balls: 4, walk: true });
      emit(s, { type: "walk", runs });
      if (Math.random() < 0.40) emitHeckle(s, "walk", "dugout");
      say(s, "WALK!" + (runs ? " " + runs + " RUN SCORES!" : ""), 1.3);
      s.phase = "result";
      s.resultT = 1.3;
      return;
    }

    s.lastResult = { quality: "ball", isStrike: false, walk: false };
    emit(s, { type: "ball", balls: s.balls, walk: false });
    say(s, "BALL " + s.balls, 0.9);
    s.phase = "result";
    s.resultT = 0.9;
  }

  function batterOut(s, label) {
    if (s.mode === "bp") {
      s.outs[0] = 0;
      s.strikes = 0;
      s.balls = 0;
      s.stats.bpStreak = 0;
      say(s, label, 1.0);
      s.phase = "result";
      s.resultT = 1.0;
      return;
    }
    const oi = s.half === "top" ? 0 : 1;
    s.outs[oi]++;
    s.strikes = 0;
    s.balls = 0;
    say(s, label + " — out " + s.outs[oi] + "/3", 1.2);
    s.phase = "result";
    s.resultT = 1.2;
    checkHalfEnd(s);
  }

  function checkHalfEnd(s) {
    if (s.mode === "bp") return;
    const oi = s.half === "top" ? 0 : 1;
    if (s.outs[oi] >= 3) {
      s.bases[batterTeam(s)] = [false, false, false];
      s.phase = "halfEnd";
      s.halfEndT = 1.6;
      emit(s, { type: "half_end", half: s.half, inning: s.inning });
      say(s, s.half === "top" ? "TOP HALF DONE" : "BOTTOM HALF DONE", 1.6);
    }
  }

  function finishGame(s, walkOff) {
    s.status = "gameOver";
    const winner = s.score[0] > s.score[1] ? "player"
                 : s.score[1] > s.score[0] ? "cpu"
                 : "tie";
    emit(s, {
      type: "game_over",
      winner,
      score: s.score.slice(),
      inning: s.inning,
      walkOff: Boolean(walkOff)
    });
    if (walkOff) {
      say(s, "WALK-OFF! CPU WINS " + s.score[1] + "-" + s.score[0] + "!", 2.5);
    } else if (winner === "player") {
      say(s, "YOU WIN " + s.score[0] + "-" + s.score[1] + "!", 2.5);
    } else if (winner === "cpu") {
      say(s, "CPU WINS " + s.score[1] + "-" + s.score[0] + "!", 2.5);
    } else {
      say(s, "FINAL TIE " + s.score[0] + "-" + s.score[1] + "!", 2.5);
    }
  }

  function nextHalf(s) {
    if (s.mode === "bp") {
      s.half = "top";
      s.outs = [0, 0];
      s.strikes = 0;
      s.balls = 0;
      s.phase = "idle";
      return;
    }

    if (s.half === "top") {
      // If top of final (or extra) inning ends and CPU already leads, game over!
      if (s.inning >= INNINGS && s.score[1] > s.score[0]) {
        finishGame(s, false);
        return;
      }
      s.half = "bottom";
      s.outs[1] = 0;
    } else {
      s.half = "top";
      s.inning++;
      s.outs = [0, 0];
      if (s.inning > INNINGS && s.score[0] !== s.score[1]) {
        finishGame(s, false);
        return;
      }
      if (s.inning > INNINGS + 4) {
        finishGame(s, false);
        return;
      }
      s.extra = s.inning > INNINGS;
      if (s.extra) {
        while (s.stats.inningRuns[0].length < s.inning) s.stats.inningRuns[0].push(0);
        while (s.stats.inningRuns[1].length < s.inning) s.stats.inningRuns[1].push(0);
        say(s, "EXTRA INNINGS", 1.6);
      }
    }
    s.bases = [[false, false, false], [false, false, false]];
    s.strikes = 0;
    s.balls = 0;
    s.phase = "idle";
  }

  function aiAtBat(s) {
    if (Math.random() > D.fielding.aiHitChance) {
      s.aiPending = { kind: "out" };
      s.phase = "fieldWait";
      s.fieldT = 0.9;
      emit(s, { type: "field_start", kind: "out" });
      say(s, "CPU at bat — pitch incoming...", 1.0);
      return;
    }
    const hr = Math.random() < D.fielding.aiHomeRun;
    s.aiPending = { kind: hr ? "hr" : "hit" };
    s.phase = "fieldSwing";
    s.fieldT = 0;
    s.fieldMarker = 0.1 + Math.random() * 0.8;
    s.fieldDur = 1.5;
    emit(s, { type: "field_start", kind: hr ? "hr" : "hit" });
    say(s, hr ? "DEEP DRIVE — CAN YOU CUT IT OFF?" : "BALL IN PLAY — TIME YOUR GLOVE!", 1.5);
  }

  function checkWalkOff(s) {
    if (s.half === "bottom" && s.inning >= INNINGS && s.score[1] > s.score[0]) {
      finishGame(s, true);
      return true;
    }
    return false;
  }

  function resolveField(s) {
    const p = s.aiPending;
    const oi = 1; // CPU batting = bottom half
    if (!p) { s.phase = "idle"; return; }

    if (p.kind === "out") {
      s.outs[oi]++;
      s.aiPending = null;
      emit(s, { type: "field_result", outcome: "strikeout", outs: s.outs[oi], runs: 0 });
      if (Math.random() < 0.30) emitHeckle(s, "cpuOut", "dugout");
      say(s, "CPU STRIKEOUT — out " + s.outs[oi] + "/3", 1.3);
      s.phase = "result";
      s.resultT = 1.3;
      checkCpuHalfEnd(s);
      return;
    }

    if (p.kind === "hr") {
      const runs = 1 + Math.floor(Math.random() * 3);
      s.score[1] += runs;
      recordInningRuns(s, 1, runs);
      s.aiPending = null;
      emit(s, { type: "field_result", outcome: "hr", outs: s.outs[oi], runs });
      say(s, "IT'S GONE — CPU " + runs + " RUN" + (runs > 1 ? "S" : "") + "!", 1.8);
      s.phase = "result";
      s.resultT = 1.8;
      checkWalkOff(s);
      return;
    }

    // 'hit': player timed the pickup — marker position decides
    const m = s.fieldMarker; // 0..1 sweep position at swing
    const d = Math.abs(m - 0.5);
    const perfectR = 0.09, goodR = 0.18;
    if (d <= perfectR) {
      s.outs[oi]++;
      s.aiPending = null;
      emit(s, { type: "field_result", outcome: "catch", outs: s.outs[oi], runs: 0 });
      emitHeckle(s, "cpuOut", "crowd");
      say(s, "SNAGGED IT — OUT! " + s.outs[oi] + "/3", 1.4);
      s.phase = "result";
      s.resultT = 1.4;
      checkCpuHalfEnd(s);
    } else if (d <= goodR) {
      const runs = Math.random() < 0.35 ? 1 : 0;
      s.score[1] += runs;
      recordInningRuns(s, 1, runs);
      s.aiPending = null;
      emit(s, { type: "field_result", outcome: "error", outs: s.outs[oi], runs });
      say(s, "FIELDING ERROR — CPU reaches" + (runs ? " and scores!" : "."), 1.5);
      s.phase = "result";
      s.resultT = 1.5;
      checkWalkOff(s);
    } else {
      const runs = 1 + (Math.random() < 0.5 ? 1 : 0);
      s.score[1] += runs;
      recordInningRuns(s, 1, runs);
      s.aiPending = null;
      emit(s, { type: "field_result", outcome: "miss", outs: s.outs[oi], runs });
      say(s, "DROPPED IT — CPU " + runs + " RUN" + (runs > 1 ? "S" : "") + "!", 1.5);
      s.phase = "result";
      s.resultT = 1.5;
      checkWalkOff(s);
    }
  }

  function checkCpuHalfEnd(s) {
    if (s.outs[1] >= 3) {
      s.phase = "halfEnd";
      s.halfEndT = 1.6;
      emit(s, { type: "half_end", half: "bottom", inning: s.inning });
      say(s, "BOTTOM HALF DONE", 1.6);
    }
  }

  function stepAnimations(s, dt) {
    if (s.hitBall && !s.hitBall.landed) {
      s.hitBall.t += dt;
      if (s.hitBall.t >= s.hitBall.dur) {
        s.hitBall.t = s.hitBall.dur;
        s.hitBall.landed = true;
      }
    }
    if (s.runners && s.runners.length > 0) {
      const alive = [];
      for (let i = 0; i < s.runners.length; i++) {
        const r = s.runners[i];
        r.progress += dt / (r.dur || 1);
        if (r.progress < 1) alive.push(r);
      }
      s.runners = alive;
    }
  }

  function step(s, input, dt) {
    if (s.status !== "playing") return;
    input = input || {};
    s.time += dt;
    if (s.msgT > 0) s.msgT = Math.max(0, s.msgT - dt);
    if (s.lastPitchDot && s.lastPitchDot.t > 0) {
      s.lastPitchDot.t = Math.max(0, s.lastPitchDot.t - dt);
    }

    if (typeof input.pciX === "number" && Number.isFinite(input.pciX)) {
      s.pciX = clamp(input.pciX, -1.5, 1.5);
    }
    if (typeof input.pciY === "number" && Number.isFinite(input.pciY)) {
      s.pciY = clamp(input.pciY, -1.5, 1.5);
    }
    if (input.swingType === "contact" || input.swingType === "power") {
      s.swingType = input.swingType;
    }
    if (typeof input.pitchFilter === "string" && input.pitchFilter.length > 0) {
      s.pitchFilter = input.pitchFilter;
    }

    stepAnimations(s, dt);

    const swingEdge = !!(input.swing) && !s.prevSwing;
    s.prevSwing = !!input.swing;

    if (s.phase === "result" || s.phase === "halfEnd") {
      if (s.phase === "result") {
        s.resultT -= dt;
        if (s.resultT <= 0) {
          s.phase = "idle";
          s.lastResult = null;
        }
      } else {
        s.halfEndT -= dt;
        if (s.halfEndT <= 0) nextHalf(s);
      }
      return;
    }

    if (s.phase === "idle") {
      if (s.mode === "bp" || s.half === "top") newPitch(s);
      else aiAtBat(s);
      return;
    }

    if (s.phase === "pitch") {
      const p = s.pitch;
      if (!p) { s.phase = "idle"; return; }

      if (swingEdge && s.swingT < 0 && (p.t / p.dur) >= p.windupFrac * 0.8) {
        s.swingT = p.t;
        s.swingPciX = s.pciX;
        s.swingPciY = s.pciY;
        if (input.swingType === "contact" || input.swingType === "power") {
          s.swingType = input.swingType;
        }
        emit(s, { type: "swing", swingType: s.swingType });
      }

      p.t += dt;

      if (!p.released && (p.t / p.dur) >= p.windupFrac) {
        p.released = true;
        emit(s, {
          type: "pitch_release",
          pitchType: p.type.label,
          pitchId: p.type.id,
          short: p.type.short,
          mph: p.mph,
          isStrike: p.isStrike
        });
      }

      if (p.t / p.dur >= D.swing.strikeZone) {
        s.lastPitchDot = {
          x: p.targetX,
          y: p.targetY,
          isStrike: p.isStrike,
          swung: s.swingT >= 0,
          pciX: s.swingPciX,
          pciY: s.swingPciY,
          t: 2.2
        };

        if (s.swingT >= 0) {
          const evalInfo = evaluateSwing(s, p);
          resolveSwing(s, evalInfo);
        } else {
          resolveTake(s, p);
        }
      }
      return;
    }

    if (s.phase === "fieldWait") {
      if (s.aiPending && s.aiPending.kind === "out") {
        s.fieldT -= dt;
        if (s.fieldT <= 0) resolveField(s);
      } else {
        s.phase = "idle";
      }
      return;
    }

    if (s.phase === "fieldSwing") {
      s.fieldT += dt;
      const ph = (s.fieldT / s.fieldDur) % 1;
      s.fieldMarker = ph < 0.5 ? ph * 2 : 2 - ph * 2;
      if (swingEdge || s.fieldT >= s.fieldDur) resolveField(s);
      return;
    }
  }

  const API = { createGame, step, INNINGS, emit, advanceRuns, advanceWalk };
  root.GF_SIM = API;
  if (typeof module !== "undefined" && module.exports) module.exports = API;
})(typeof window !== "undefined" ? window : globalThis);
