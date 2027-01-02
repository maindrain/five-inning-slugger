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

  function wallYAt(x) {
    const d = Math.abs(x - 480);
    if (d <= 95) return 174;                                // Flat dead-CF wall under Batter's Eye
    if (d <= 255) return 174 + ((d - 95) / 160) * 12;       // Power-alley angular facet (174 -> 186)
    return 186 + Math.min(1.5, (d - 255) / 225) * 24;       // Foul-corner facet (186 -> 210 at x=0/960)
  }

  const DEF_FIELDERS = [
    { idx: 0, role: "1B", x: 636, y: 342 },
    { idx: 1, role: "2B", x: 568, y: 298 },
    { idx: 2, role: "SS", x: 392, y: 298 },
    { idx: 3, role: "3B", x: 324, y: 342 },
    { idx: 4, role: "LF", x: 228, y: 226 },
    { idx: 5, role: "CF", x: 480, y: 194 },
    { idx: 6, role: "RF", x: 732, y: 226 }
  ];
  const DEF_BASES = {
    home: { x: 480, y: 500 },
    first: { x: 668, y: 396 },
    second: { x: 480, y: 304 },
    third: { x: 292, y: 396 }
  };

  const FALLBACK_ROSTER = {
    teamName: "SLUGGERS",
    colorId: "royal",
    batStyle: "ash",
    lineup: [
      { id: 0, name: "Ricky Rockets", pos: "CF", num: "1",  contact: 82, power: 68, eye: 80, speed: 94, skin: 4, hairStyle: "fade",      facialHair: "none",     eyewear: "cyan_shades",   jewelry: "gold_chain",  stance: "crouched", portrait: "b0" },
      { id: 1, name: "Mateo Vega",    pos: "SS", num: "7",  contact: 86, power: 72, eye: 82, speed: 84, skin: 2, hairStyle: "flow",      facialHair: "goatee",   eyewear: "amber_glasses", jewelry: "studs_chain", stance: "balanced", portrait: "b1" },
      { id: 2, name: "Marcus Vance",  pos: "1B", num: "99", contact: 84, power: 94, eye: 78, speed: 58, skin: 5, hairStyle: "dreads",    facialHair: "beard",    eyewear: "aviators",      jewelry: "gold_chain",  stance: "open",     portrait: "b2" },
      { id: 3, name: "Dante Cruz",    pos: "DH", num: "44", contact: 76, power: 95, eye: 74, speed: 52, skin: 1, hairStyle: "pompadour", facialHair: "mustache", eyewear: "eyeblack",      jewelry: "rope_chain",  stance: "closed",   portrait: "b3" },
      { id: 4, name: "Kenji Sato",    pos: "RF", num: "27", contact: 84, power: 82, eye: 82, speed: 78, skin: 1, hairStyle: "spiky",     facialHair: "none",     eyewear: "round_shades",  jewelry: "iced_chain",  stance: "balanced", portrait: "b4" },
      { id: 5, name: "Trey Callahan", pos: "3B", num: "15", contact: 78, power: 84, eye: 78, speed: 70, skin: 0, hairStyle: "surfer",    facialHair: "beard",    eyewear: "gold_visor",    jewelry: "rope_chain",  stance: "open",     portrait: "b5" },
      { id: 6, name: "Devon Brooks",  pos: "LF", num: "21", contact: 79, power: 76, eye: 76, speed: 88, skin: 5, hairStyle: "braids",    facialHair: "goatee",   eyewear: "rose_shades",   jewelry: "studs_chain", stance: "crouched", portrait: "b6" },
      { id: 7, name: "Carlos Mendez", pos: "C",  num: "12", contact: 76, power: 78, eye: 84, speed: 54, skin: 2, hairStyle: "buzz",      facialHair: "mustache", eyewear: "none",          jewelry: "gold_chain",  stance: "balanced", portrait: "b7" },
      { id: 8, name: "Jaxon Cole",    pos: "2B", num: "4",  contact: 83, power: 64, eye: 82, speed: 92, skin: 2, hairStyle: "curls",     facialHair: "mustache", eyewear: "clear_glasses", jewelry: "gold_chain",  stance: "crouched", portrait: "b8" }
    ],
    pitchers: [
      { id: 0, name: "Ace Maverick",  pos: "SP", num: "34", velocity: 88, control: 84, stamina: 86, skin: 1, hairStyle: "flow",   facialHair: "goatee",   eyewear: "cyan_shades", jewelry: "gold_chain",  portrait: "p0" },
      { id: 1, name: "Kobe Reyes",    pos: "RP", num: "52", velocity: 85, control: 88, stamina: 74, skin: 4, hairStyle: "dreads", facialHair: "beard",    eyewear: "shades",      jewelry: "studs_chain", portrait: "p1" },
      { id: 2, name: "Vicente Ortiz", pos: "CL", num: "98", velocity: 95, control: 76, stamina: 68, skin: 2, hairStyle: "flow",   facialHair: "beard",    eyewear: "eyeblack",    jewelry: "gold_chain",  portrait: "p2" }
    ]
  };

  let runnerSeq = 0;

  function getRosterApi() {
    if (root.GF_ROSTER) return root.GF_ROSTER;
    if (typeof require === "function") {
      try { return require("./roster.js"); } catch (_) {}
    }
    return null;
  }

  function cloneRosterSnap(r) {
    const src = r && typeof r === "object" ? r : FALLBACK_ROSTER;
    return {
      teamName: src.teamName || FALLBACK_ROSTER.teamName,
      colorId: src.colorId || FALLBACK_ROSTER.colorId,
      batStyle: src.batStyle || FALLBACK_ROSTER.batStyle,
      lineup: (Array.isArray(src.lineup) && src.lineup.length ? src.lineup : FALLBACK_ROSTER.lineup).map((p) => Object.assign({}, p)),
      pitchers: (Array.isArray(src.pitchers) && src.pitchers.length ? src.pitchers : FALLBACK_ROSTER.pitchers).map((p) => Object.assign({}, p))
    };
  }

  function getCurrentBatter(s) {
    const lineup = (s && s.roster && Array.isArray(s.roster.lineup) && s.roster.lineup.length)
      ? s.roster.lineup
      : FALLBACK_ROSTER.lineup;
    const idx = ((Number(s && s.lineupIdx) || 0) % lineup.length + lineup.length) % lineup.length;
    const b = lineup[idx];
    if (s) s.currentBatter = b;
    return b;
  }

  function getCurrentPitcher(s) {
    const pitchers = (s && s.roster && Array.isArray(s.roster.pitchers) && s.roster.pitchers.length)
      ? s.roster.pitchers
      : FALLBACK_ROSTER.pitchers;
    const idx = ((Number(s && s.pitcherIdx) || 0) % pitchers.length + pitchers.length) % pitchers.length;
    const p = pitchers[idx];
    if (s) s.currentPitcher = p;
    return p;
  }

  function getBatterMods(s) {
    const b = getCurrentBatter(s);
    const R = getRosterApi();
    if (R && typeof R.batterMods === "function") return R.batterMods(b);
    const contact = clamp(Number(b.contact) || 75, 40, 99);
    const power = clamp(Number(b.power) || 75, 40, 99);
    const eye = clamp(Number(b.eye) || 75, 40, 99);
    const speed = clamp(Number(b.speed) || 75, 40, 99);
    return {
      pciMul: 0.88 + ((contact - 40) / 59) * 0.26,
      evBonus: ((power - 75) / 24) * 6,
      hrBonus: ((power - 75) / 24) * 0.12,
      stealBonus: ((speed - 75) / 24) * 0.14,
      chaseBonus: ((eye - 75) / 24) * 0.10
    };
  }

  function getPitcherMods(s) {
    const p = getCurrentPitcher(s);
    const R = getRosterApi();
    if (R && typeof R.pitcherMods === "function") return R.pitcherMods(p);
    const velocity = clamp(Number(p.velocity) || 80, 40, 99);
    const control = clamp(Number(p.control) || 80, 40, 99);
    const stamina = clamp(Number(p.stamina) || 80, 40, 99);
    return {
      mphBonus: ((velocity - 80) / 19) * 5,
      driftMul: clamp(1.0 - ((control - 80) / 19) * 0.22, 0.72, 1.38),
      staminaMul: clamp(1.0 - ((stamina - 80) / 19) * 0.25, 0.70, 1.35)
    };
  }

  function getBallparkById(id) {
    const parks = D && Array.isArray(D.ballparks) && D.ballparks.length ? D.ballparks : null;
    if (parks) {
      const found = parks.find((p) => p.id === id) || parks[0];
      return Object.assign({}, found);
    }
    return {
      id: "slug_city",
      name: "SLUG CITY PARK",
      subtitle: "Classic Dusk Broadcast",
      wallMul: 1.0,
      windX: 0.0,
      windLabel: "CALM",
      turfMul: 1.0,
      dims: [330, 405, 330],
      unlockCost: 0
    };
  }

  function syncControlMeta(s) {
    if (!s) return;
    s.battingTeam = s.half === "top" ? 0 : 1;
    s.fieldingTeam = 1 - s.battingTeam;
    if (s.mode === "versus") {
      if (s.mpStyle === "passAndPlay") {
        s.activeHuman = s.phase === "handoff" && s.handoff ? s.handoff.nextPlayer : s.battingTeam;
      } else {
        s.activeHuman = s.battingTeam;
      }
    } else {
      s.activeHuman = 0;
    }

    if (s.phase === "intro") {
      s.activeControlRole = "intro";
    } else if (s.phase === "handoff") {
      s.activeControlRole = "handoff";
    } else if (s.phase === "brawl") {
      s.activeControlRole = "brawl";
    } else if (s.phase === "dugoutGame") {
      s.activeControlRole = "dugout";
    } else if (s.phase === "fieldPlay") {
      s.activeControlRole = "field";
    } else if (s.phase === "pitchSelect" || s.phase === "pitchFight" || s.phase === "pitchFlightCpu") {
      s.activeControlRole = "pitch";
    } else if (s.phase === "pitch") {
      s.activeControlRole = "bat";
    } else {
      if (s.mode === "bp" || s.mode === "derby") {
        s.activeControlRole = "bat";
      } else if (s.mode === "versus" && s.mpStyle === "passAndPlay") {
        s.activeControlRole = "bat";
      } else if (s.mode === "versus" && s.mpStyle === "simultaneous") {
        s.activeControlRole = "pitch";
      } else {
        s.activeControlRole = s.half === "top" ? "bat" : "pitch";
      }
    }
  }

  function advanceLineup(s) {
    if (!s) return;
    s.isNewBatter = true;
    if (s.mode === "bp" || s.mode === "derby") return;
    const len = (s.roster && Array.isArray(s.roster.lineup) && s.roster.lineup.length) || 9;
    if (s.mode === "versus") {
      const t = batterTeam(s);
      if (!Array.isArray(s.lineupIdxByTeam)) s.lineupIdxByTeam = [s.lineupIdx || 0, 0];
      s.lineupIdxByTeam[t] = (s.lineupIdxByTeam[t] + 1) % len;
      s.lineupIdx = s.lineupIdxByTeam[t];
      s.currentBatter = getCurrentBatter(s);
      return;
    }
    if (s.half !== "top") return;
    s.lineupIdx = (s.lineupIdx + 1) % len;
    s.currentBatter = getCurrentBatter(s);
  }

  function createGame(opts) {
    opts = opts || {};
    const validModes = ["game", "bp", "derby", "league", "versus"];
    const mode = validModes.includes(opts.mode) ? opts.mode : "game";
    const pitchFilter = opts.pitchFilter || "all";
    const R = getRosterApi();
    const roster = cloneRosterSnap(opts.roster || (R && typeof R.load === "function" ? R.load() : FALLBACK_ROSTER));
    const lineupLen = roster.lineup.length || 9;
    const pitcherLen = roster.pitchers.length || 3;
    const lineupIdx = typeof opts.batterIdx === "number" && Number.isFinite(opts.batterIdx)
      ? ((Math.floor(opts.batterIdx) % lineupLen) + lineupLen) % lineupLen
      : 0;
    const pitcherIdx = typeof opts.pitcherIdx === "number" && Number.isFinite(opts.pitcherIdx)
      ? ((Math.floor(opts.pitcherIdx) % pitcherLen) + pitcherLen) % pitcherLen
      : 0;

    const ballpark = getBallparkById(opts.ballpark || "slug_city");
    const maxInnings = typeof opts.innings === "number" && Number.isFinite(opts.innings) && opts.innings >= 1
      ? Math.floor(opts.innings)
      : INNINGS;
    const mercyRule = opts.mercyRule !== undefined
      ? Boolean(opts.mercyRule)
      : (mode === "league");
    const cpuSkill = typeof opts.cpuSkill === "number" && Number.isFinite(opts.cpuSkill)
      ? clamp(opts.cpuSkill, 0.2, 0.98)
      : ((D.players && D.players[1] && typeof D.players[1].skill === "number") ? D.players[1].skill : 0.55);
    const rivalTeam = opts.rivalTeam && typeof opts.rivalTeam === "object"
      ? Object.assign({}, opts.rivalTeam)
      : null;

    const isMultiplayer = mode === "versus";
    const mpStyle = isMultiplayer
      ? (opts.mpStyle === "simultaneous" ? "simultaneous" : "passAndPlay")
      : null;
    const teamNames = isMultiplayer
      ? [opts.p1Name || "P1", opts.p2Name || "P2"]
      : [opts.p1Name || roster.teamName || "YOU", opts.p2Name || (rivalTeam && rivalTeam.name) || "CPU"];

    const derbyCfg = (D && D.derby) || { maxOuts: 10, basePoints: 100, streakBonus: 50, fireballStreak: 3, fireballMult: 2, strikeRate: 0.98 };
    const derby = mode === "derby"
      ? {
          outsLeft: derbyCfg.maxOuts,
          maxOuts: derbyCfg.maxOuts,
          hrs: 0,
          streak: 0,
          bestStreak: 0,
          totalDist: 0,
          longestHr: 0,
          score: 0,
          fireball: false,
          swings: 0
        }
      : null;

    const withIntro = Boolean(opts.withIntro);
    const batterSetScale = opts.fastSettle
      ? 0
      : (typeof opts.batterSetScale === "number" && Number.isFinite(opts.batterSetScale)
          ? Math.max(0, opts.batterSetScale)
          : 1.0);

    const s = {
      mode,
      pitchFilter,
      ballpark,
      maxInnings,
      mercyRule,
      mercyEnded: false,
      cpuSkill,
      rivalTeam,
      isMultiplayer,
      mpStyle,
      teamNames,
      activeHuman: 0,
      battingTeam: 0,
      fieldingTeam: 1,
      activeControlRole: withIntro ? "intro" : "bat",
      handoff: null,
      derby,
      winner: null,
      status: "playing",           // playing | gameOver
      inning: 1,
      half: "top",                 // top = team 0 bats, bottom = team 1 bats
      outs: [0, 0],                // [top half outs, bottom half outs]
      bases: [[false, false, false], [false, false, false]], // [team][1B,2B,3B]
      score: [0, 0],               // [team0, team1]
      strikes: 0,
      balls: 0,
      phase: withIntro ? "intro" : "idle", // intro|idle|pitch|result|pitchSelect|pitchFight|pitchFlightCpu|fieldPlay|halfEnd|brawl|dugoutGame|handoff
      introT: 0,
      introDur: withIntro ? (mode === "bp" ? 1.1 : 2.3) : 0,
      batterSetScale,
      batterSetActive: false,
      batterSetDur: 0,
      batterSetT: 0,
      batterSetProgress: 0,
      isNewBatter: true,
      roster,
      lineupIdx,
      lineupIdxByTeam: [lineupIdx, 0],
      pitcherIdx,
      currentBatter: roster.lineup[lineupIdx],
      currentPitcher: roster.pitchers[pitcherIdx],
      hbpCount: 0,
      hbpConsecutive: 0,
      hbpWarned: false,
      beanIntent: false,
      brawl: null,
      dugoutGame: null,
      activeBuff: null,
      skipDugout: Boolean(opts.skipDugout),
      pitch: null,
      swingT: -1,
      swingType: "contact",        // contact | power | bunt
      swingPciX: 0,
      swingPciY: 0,
      pciX: 0,
      pciY: 0,
      lastResult: null,
      lastPitchDot: null,
      hitBall: null,
      defPlay: null,
      runners: [],
      fieldT: 0,
      fieldMarker: 0.5,
      fieldDur: 1.4,
      aiPending: null,             // legacy Phase 1 field kept for compatibility
      pitcherStamina: 1.0,
      pitcherStaminaByTeam: [1.0, 1.0],
      pitcherPitchCount: 0,
      selectedPitch: "fastball",   // fastball|sinker|slider|curve|changeup
      pitchTargetX: 0,
      pitchTargetY: 0,
      pitchSelectT: 0,
      pitchTargetMoved: false,
      pitchFight: null,
      cpuPitch: null,
      fieldPlay: null,
      stealArmed: false,
      stealActive: null,
      msg: "",
      msgT: 0,
      resultT: 0,
      halfEndT: 0,
      time: 0,
      pitchCount: 0,
      prevSwing: false,
      prevHold: false,
      prevSwingP2: false,
      prevHoldP2: false,
      prevPunchL: false,
      prevPunchR: false,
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
        pitchKs: 0,
        dots: 0,
        divingCatches: 0,
        doublePlays: 0,
        stolenBases: 0,
        buntHits: 0,
        sacFlies: 0,
        hbps: 0,
        brawlsWon: 0,
        brawlsLost: 0,
        dugoutWins: 0,
        lob: [0, 0],
        cpuHits: 0,
        cpuHrs: 0,
        inningRuns: [new Array(maxInnings).fill(0), new Array(maxInnings).fill(0)]
      }
    };
    s.currentBatter = getCurrentBatter(s);
    s.currentPitcher = getCurrentPitcher(s);
    if (withIntro) {
      emit(s, { type: "game_intro", mode: s.mode, ballpark: s.ballpark ? s.ballpark.id : "slug_city" });
    }
    syncControlMeta(s);
    return s;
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
    let pick;
    if (s.mode === "derby" && (!s.pitchFilter || s.pitchFilter === "all")) {
      const derbyPool = D.pitch.types.filter((t) =>
        t.id === "fastball" || t.id === "changeup" || t.id === "slider" || t.id === "curve"
      );
      const pool = derbyPool.length ? derbyPool : D.pitch.types;
      const total = pool.reduce((a, t) => a + t.w, 0);
      let r = Math.random() * total;
      pick = pool[0];
      for (const t of pool) {
        r -= t.w;
        if (r <= 0) { pick = t; break; }
      }
    } else {
      pick = pickPitchType(s.pitchFilter);
    }

    const dur = s.mode === "derby"
      ? randRange(D.pitch.speedMin, Math.max(D.pitch.speedMin, D.pitch.speedMax - 0.06)) / pick.speedMul
      : randRange(D.pitch.speedMin, D.pitch.speedMax) / pick.speedMul;
    const strikeRate = s.mode === "derby"
      ? ((D.derby && D.derby.strikeRate) || 0.98)
      : s.mode === "bp" ? D.pitch.bpStrikeRate : D.pitch.strikeRate;
    const isStrike = Math.random() < strikeRate;

    let targetX, targetY;
    if (isStrike) {
      const spread = s.mode === "derby" ? 0.70 : 0.88;
      targetX = randRange(-spread, spread);
      targetY = randRange(-spread, spread);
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
    s.defPlay = null;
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

  function getRunnerMeta(s, team, fromBase, opts) {
    const src = opts && opts.player && typeof opts.player === "object" ? opts.player : null;
    if (src) {
      return {
        num: src.num || "1",
        skin: Number.isInteger(src.skin) ? src.skin : 2,
        hairStyle: src.hairStyle || "fade",
        eyewear: src.eyewear || "none",
        jewelry: src.jewelry || "none"
      };
    }
    if (team === 0 || (s && s.isMultiplayer)) {
      const lineup = (s && s.roster && Array.isArray(s.roster.lineup) && s.roster.lineup.length)
        ? s.roster.lineup
        : FALLBACK_ROSTER.lineup;
      const curIdx = s && Array.isArray(s.lineupIdxByTeam) && s.isMultiplayer
        ? (s.lineupIdxByTeam[team] || 0)
        : (Number(s && s.lineupIdx) || 0);
      const offset = (opts && opts.isBatter) ? 0 : Math.max(0, fromBase || 0);
      const idx = ((curIdx - offset) % lineup.length + lineup.length) % lineup.length;
      const p = lineup[idx] || lineup[0];
      return {
        num: p.num || "1",
        skin: Number.isInteger(p.skin) ? p.skin : 2,
        hairStyle: p.hairStyle || "fade",
        eyewear: p.eyewear || "none",
        jewelry: p.jewelry || "none"
      };
    }
    const cpuIdx = Math.abs(((s && s.pitchCount) || 0) + (fromBase || 0)) % FALLBACK_ROSTER.lineup.length;
    const cp = FALLBACK_ROSTER.lineup[cpuIdx];
    return {
      num: String(((cpuIdx * 11 + 7) % 90) + 5),
      skin: cp.skin,
      hairStyle: cp.hairStyle,
      eyewear: cp.eyewear,
      jewelry: "none"
    };
  }

  function spawnRunner(s, team, fromBase, toBase, opts) {
    if (!s || toBase <= fromBase) return null;
    if (!Array.isArray(s.runners)) s.runners = [];
    // Deduplicate: remove any just-started active runner for the same team & fromBase so none double up or restart
    for (let i = s.runners.length - 1; i >= 0; i--) {
      const ex = s.runners[i];
      if (ex.team === team && ex.fromBase === fromBase && ex.progress < 0.35) {
        s.runners.splice(i, 1);
      }
    }
    const steps = Math.max(1, toBase - fromBase);
    const dur = (opts && Number.isFinite(opts.dur) && opts.dur > 0)
      ? opts.dur
      : (steps * 1.15 + 0.35);
    const runner = {
      id: ++runnerSeq,
      fromBase,
      toBase,
      progress: 0,
      dur,
      team,
      player: getRunnerMeta(s, team, fromBase, opts)
    };
    s.runners.push(runner);
    return runner;
  }

  /* Standard base advancement on hits. adv: 1=single 2=double 3=triple 4=HR.
     Returns runs scored; mutates s.bases[team], s.score[team], and spawns animated runners. */
  function advanceRuns(s, team, adv, opts) {
    const B = s.bases[team];
    const nb = [false, false, false];
    const batterAtFirst = Boolean(opts && opts.batterAlreadyAtFirst);
    let runs = 0;

    if (adv >= 4) {
      runs++;
      spawnRunner(s, team, batterAtFirst ? 1 : 0, 4, { isBatter: true });
    } else if (adv >= 1) {
      nb[adv - 1] = true;
      if (batterAtFirst) {
        if (adv >= 2) {
          spawnRunner(s, team, 1, adv, { isBatter: true });
        }
      } else {
        spawnRunner(s, team, 0, adv, { isBatter: true });
      }
    }

    if (B[2]) {
      if (adv >= 1) {
        runs++;
        if (!batterAtFirst) {
          spawnRunner(s, team, 3, 4);
        }
      } else {
        nb[2] = true;
      }
    }

    if (B[1]) {
      if (adv >= 2) {
        runs++;
        spawnRunner(s, team, batterAtFirst ? 3 : 2, 4);
      } else if (adv === 1) {
        nb[2] = true;
        if (!batterAtFirst) {
          spawnRunner(s, team, 2, 3);
        }
      } else {
        nb[1] = true;
      }
    }

    if (B[0]) {
      if (adv >= 3) {
        runs++;
        spawnRunner(s, team, batterAtFirst ? 2 : 1, 4);
      } else if (adv === 2) {
        nb[2] = true;
        spawnRunner(s, team, batterAtFirst ? 2 : 1, 3);
      } else if (adv === 1) {
        nb[1] = true;
        if (!batterAtFirst) {
          spawnRunner(s, team, 1, 2);
        }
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

  /* Sacrifice bunt advancement: all existing runners +1 base; batter is out at 1B. */
  function advanceSacBunt(s, team) {
    const B = s.bases[team];
    const nb = [false, false, false];
    let runs = 0;
    if (B[2]) {
      runs++;
      spawnRunner(s, team, 3, 4);
    }
    if (B[1]) {
      nb[2] = true;
      spawnRunner(s, team, 2, 3);
    }
    if (B[0]) {
      nb[1] = true;
      spawnRunner(s, team, 1, 2);
    }
    s.bases[team] = nb;
    s.score[team] += runs;
    return runs;
  }

  function canSteal(s) {
    if (s.mode === "bp" || s.mode === "derby") return false;
    if (s.mode !== "versus" && s.half !== "top") return false;
    const t = batterTeam(s);
    return (s.bases[t][0] && !s.bases[t][1]) || (s.bases[t][1] && !s.bases[t][2]);
  }

  function applyHitAndRunPreMove(s) {
    if (!s.stealActive) return;
    const st = s.stealActive;
    s.stealActive = null;
    const t = batterTeam(s);
    if (s.bases[t][st.fromBase - 1] && !s.bases[t][st.toBase - 1]) {
      s.bases[t][st.fromBase - 1] = false;
      s.bases[t][st.toBase - 1] = true;
    }
  }

  function resolveSteal(s, paEnded) {
    if (!s.stealActive) return null;
    const st = s.stealActive;
    s.stealActive = null;
    if (s.phase === "halfEnd") return null;

    const t = batterTeam(s);
    const isFast = st.pitchId === "fastball" || st.pitchId === "sinker";
    const bMods = getBatterMods(s);
    const safeChance = clamp((isFast ? 0.54 : 0.80) + (bMods.stealBonus || 0), 0.25, 0.88);
    const safe = Math.random() < safeChance;

    if (safe) {
      if (s.bases[t][st.fromBase - 1] && !s.bases[t][st.toBase - 1]) {
        s.bases[t][st.fromBase - 1] = false;
        s.bases[t][st.toBase - 1] = true;
      }
      if (t === 0) s.stats.stolenBases++;
      emit(s, { type: "steal_result", safe: true, fromBase: st.fromBase, toBase: st.toBase, team: t });
      emitHeckle(s, "steal", "dugout");
      if (!paEnded && s.phase !== "halfEnd") {
        say(s, "STOLEN BASE!", 1.2);
      }
      return { safe: true, toBase: st.toBase };
    }

    // Caught stealing!
    s.bases[t][st.fromBase - 1] = false;
    s.outs[t] = Math.min(3, s.outs[t] + 1);
    emit(s, { type: "steal_result", safe: false, fromBase: st.fromBase, toBase: st.toBase, team: t });
    if (s.phase !== "halfEnd") {
      say(s, "CAUGHT STEALING! — out " + s.outs[t] + "/3", 1.3);
      checkHalfEnd(s);
    }
    return { safe: false, toBase: st.toBase };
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
      fromCpu: Boolean(opts.fromCpu),
      trajectory: opts.trajectory || (opts.isHR ? "moonshot" : opts.isOut ? "out" : "liner"),
      trackCam: Boolean(opts.trackCam),
      adv: typeof opts.adv === "number" ? opts.adv : (opts.isHR ? 4 : 0),
      exitVelo: typeof opts.exitVelo === "number" ? opts.exitVelo : 0,
      launchAngle: typeof opts.launchAngle === "number" ? opts.launchAngle : 0,
      landed: false
    };
  }

  function computeSpray(signedOff, isFoul, park) {
    const pullSign = signedOff < 0 ? -1 : 1;
    if (isFoul) {
      return pullSign * randRange(1.18, 1.55);
    }
    const base = clamp(signedOff * 5.2, -0.82, 0.82);
    const windDrift = park && Number.isFinite(park.windX) ? park.windX * 0.55 : 0;
    return clamp(base + windDrift + randRange(-0.22, 0.22), -0.96, 0.96);
  }

  function nextPitchDelay(s) {
    const isPractice = s.mode === "bp" || s.mode === "derby";
    const baseDur = s.isNewBatter
      ? (isPractice ? 1.10 : 1.85)
      : (isPractice ? 0.95 : 1.45);
    return baseDur * s.batterSetScale;
  }

  function nearestDefFielder(x, y, indices) {
    let best = DEF_FIELDERS[indices[0]];
    let bestDist = Infinity;
    for (let i = 0; i < indices.length; i++) {
      const f = DEF_FIELDERS[indices[i]];
      const d = Math.hypot(f.x - x, f.y - y);
      if (d < bestDist) {
        bestDist = d;
        best = f;
      }
    }
    return best;
  }

  function makeDefActor(f, targetX, targetY, moveStartT, moveEndT) {
    const tx = clamp(targetX, 36, 924);
    const ty = clamp(targetY, wallYAt(tx) + 8, 490);
    return {
      idx: f.idx,
      role: f.role,
      startX: f.x,
      startY: f.y,
      x: f.x,
      y: f.y,
      targetX: tx,
      targetY: ty,
      moveStartT: moveStartT || 0,
      moveEndT: Math.max(0.12, moveEndT || 0.7),
      facing: tx < f.x ? -1 : 1,
      pose: "sprint"
    };
  }

  function makeDefThrow(fromRole, toRole, toBase, fromX, fromY, toX, toY, startT, dur) {
    return {
      fromRole,
      toRole,
      toBase,
      fromX,
      fromY,
      toX,
      toY,
      startT,
      dur: Math.max(0.25, dur),
      x: fromX,
      y: fromY,
      z: 0,
      active: false,
      done: false,
      emitted: false
    };
  }

  function buildDefPlay(s, opts) {
    opts = opts || {};
    const hb = opts.hitBall || s.hitBall;
    const spray = hb && Number.isFinite(hb.spray) ? hb.spray : 0;
    const dist = hb && Number.isFinite(hb.dist) ? hb.dist : 180;
    const hbDur = hb && Number.isFinite(hb.dur) ? hb.dur : 1.15;
    const adv = typeof opts.adv === "number" ? opts.adv : (hb && typeof hb.adv === "number" ? hb.adv : 0);
    const exitVelo = typeof opts.exitVelo === "number" ? opts.exitVelo : (hb && Number.isFinite(hb.exitVelo) ? hb.exitVelo : 80);
    const launchAngle = typeof opts.launchAngle === "number" ? opts.launchAngle : (hb && Number.isFinite(hb.launchAngle) ? hb.launchAngle : 16);
    const quality = opts.quality || "good";

    const landX = clamp(480 + spray * 395, 48, 912);
    let landY;
    if (adv === 0 && launchAngle < 14) {
      landY = clamp(365 - (dist / 180) * 85, 282, 392);
    } else {
      landY = clamp(500 - (dist / 400) * (500 - wallYAt(landX)), wallYAt(landX) + 8, 390);
    }

    let kind, playCode, dur, catchT;
    let primary = null;
    let secondary = null;
    let tertiary = null;
    let throws = [];

    if (opts.isDoublePlay) {
      kind = "double_play";
      const priF = landX < 340 ? DEF_FIELDERS[3] : (landX <= 480 ? DEF_FIELDERS[2] : DEF_FIELDERS[1]);
      const secF = (priF.role === "SS" || priF.role === "3B") ? DEF_FIELDERS[1] : DEF_FIELDERS[2];
      const terF = DEF_FIELDERS[0];
      playCode = priF.role === "3B" ? "5-4-3" : (priF.role === "SS" ? "6-4-3" : "4-6-3");
      catchT = 0.68;
      dur = 2.65;
      primary = makeDefActor(priF, landX, landY, 0, catchT);
      secondary = makeDefActor(secF, DEF_BASES.second.x, DEF_BASES.second.y, 0.08, 0.94);
      tertiary = makeDefActor(terF, DEF_BASES.first.x, DEF_BASES.first.y, 0.14, 1.15);
      throws = [
        makeDefThrow(priF.role, secF.role, "second", primary.targetX, primary.targetY, DEF_BASES.second.x, DEF_BASES.second.y, 0.92, 0.44),
        makeDefThrow(secF.role, terF.role, "first", DEF_BASES.second.x, DEF_BASES.second.y, DEF_BASES.first.x, DEF_BASES.first.y, 1.52, 0.48)
      ];
    } else if (adv === 0 && !opts.isSacFly && (exitVelo >= 86 || quality === "good") && launchAngle >= 12 && launchAngle <= 26) {
      kind = "diving_out";
      const priF = nearestDefFielder(landX, landY, landY > 275 ? [0, 1, 2, 3] : [4, 5, 6]);
      catchT = clamp(hbDur * 0.82, 0.58, 1.05);
      dur = 2.35;
      playCode = "L" + priF.role;
      primary = makeDefActor(priF, landX, landY, 0, catchT);
      if (opts.hadRunners) {
        const secF = priF.idx === 1 ? DEF_FIELDERS[2] : DEF_FIELDERS[1];
        secondary = makeDefActor(secF, DEF_BASES.second.x, DEF_BASES.second.y, 0.15, catchT + 0.35);
        throws = [
          makeDefThrow(priF.role, secF.role, "second", primary.targetX, primary.targetY, DEF_BASES.second.x, DEF_BASES.second.y, catchT + 0.45, 0.52)
        ];
      }
    } else if (adv === 0 && !opts.isSacFly && launchAngle < 14) {
      kind = "groundout";
      const priF = nearestDefFielder(landX, landY, [0, 1, 2, 3]);
      catchT = 0.65;
      dur = 2.25;
      primary = makeDefActor(priF, landX, landY, 0, catchT);
      if (priF.role === "1B") {
        playCode = "3U";
        primary.postCatchTargetX = DEF_BASES.first.x;
        primary.postCatchTargetY = DEF_BASES.first.y;
        primary.postCatchStartT = 0.85;
        primary.postCatchEndT = 1.45;
      } else {
        playCode = priF.role === "SS" ? "6-3" : (priF.role === "2B" ? "4-3" : "5-3");
        const secF = DEF_FIELDERS[0];
        secondary = makeDefActor(secF, DEF_BASES.first.x, DEF_BASES.first.y, 0.10, 0.90);
        throws = [
          makeDefThrow(priF.role, "1B", "first", primary.targetX, primary.targetY, DEF_BASES.first.x, DEF_BASES.first.y, 0.88, 0.48)
        ];
      }
    } else if (adv === 0) {
      kind = opts.isSacFly ? "sac_fly" : "flyout";
      const priF = nearestDefFielder(landX, landY, (!opts.isSacFly && landY > 275) ? [1, 2] : [4, 5, 6]);
      catchT = clamp(hbDur * 0.92, 0.72, 1.35);
      dur = 2.40;
      playCode = (opts.isSacFly ? "SF-" : "F-") + priF.role;
      primary = makeDefActor(priF, landX, landY, 0, catchT);
      if (opts.isSacFly) {
        throws = [
          makeDefThrow(priF.role, "C", "home", primary.targetX, primary.targetY, DEF_BASES.home.x, DEF_BASES.home.y, catchT + 0.22, 0.62)
        ];
      } else {
        const secF = priF.idx === 1 ? DEF_FIELDERS[2] : DEF_FIELDERS[1];
        secondary = makeDefActor(secF, DEF_BASES.second.x, DEF_BASES.second.y, 0.20, catchT + 0.25);
        throws = [
          makeDefThrow(priF.role, secF.role, "second", primary.targetX, primary.targetY, DEF_BASES.second.x, DEF_BASES.second.y, catchT + 0.26, 0.56)
        ];
      }
    } else if (adv >= 1 && adv <= 3) {
      kind = "hit_retrieve";
      const priF = nearestDefFielder(landX, landY, [4, 5, 6]);
      catchT = Math.max(0.75, hbDur * 0.88);
      dur = Math.max(2.35, hbDur + 0.95);
      playCode = adv === 1 ? "1B" : (adv === 2 ? "2B" : "3B");
      const toBase = adv === 1 ? "second" : "third";
      const basePt = DEF_BASES[toBase];
      const secF = adv === 1
        ? (landX <= 480 ? DEF_FIELDERS[2] : DEF_FIELDERS[1])
        : DEF_FIELDERS[3];
      primary = makeDefActor(priF, landX, landY, 0, catchT);
      secondary = makeDefActor(secF, basePt.x, basePt.y, 0.15, Math.min(catchT + 0.15, 1.25));
      const throwStartT = catchT + 0.22;
      const throwDur = clamp(Math.min(dur, 2.80) - throwStartT - 0.12, 0.42, 0.62);
      throws = [
        makeDefThrow(priF.role, secF.role, toBase, primary.targetX, primary.targetY, basePt.x, basePt.y, throwStartT, throwDur)
      ];
    } else {
      kind = "hr_watch";
      const priF = nearestDefFielder(landX, landY, [4, 5, 6]);
      const watchX = clamp(landX, 72, 888);
      const watchY = wallYAt(watchX) + 14;
      catchT = Math.max(0.85, hbDur * 0.55);
      dur = Math.max(2.9, hbDur + 0.55);
      playCode = "HR";
      primary = makeDefActor(priF, watchX, watchY, 0, catchT);
    }

    return {
      kind,
      playCode,
      t: 0,
      dur,
      catchT,
      phase: "chase",
      landX,
      landY,
      ballX: DEF_BASES.home.x,
      ballY: DEF_BASES.home.y,
      ballZ: 0,
      primary,
      secondary,
      tertiary,
      throws
    };
  }

  function easeOutQuad(u) {
    const c = clamp(u, 0, 1);
    return 1 - (1 - c) * (1 - c);
  }

  function updateDefActor(actor, t) {
    if (!actor) return;
    if (actor.postCatchEndT && t >= actor.postCatchStartT) {
      const u2 = clamp((t - actor.postCatchStartT) / Math.max(0.05, actor.postCatchEndT - actor.postCatchStartT), 0, 1);
      const e2 = easeOutQuad(u2);
      actor.x = actor.targetX + (actor.postCatchTargetX - actor.targetX) * e2;
      actor.y = actor.targetY + (actor.postCatchTargetY - actor.targetY) * e2;
      actor.facing = actor.postCatchTargetX < actor.targetX ? -1 : 1;
      return;
    }
    if (t <= actor.moveStartT) {
      actor.x = actor.startX;
      actor.y = actor.startY;
      return;
    }
    const u = clamp((t - actor.moveStartT) / Math.max(0.05, actor.moveEndT - actor.moveStartT), 0, 1);
    const e = easeOutQuad(u);
    actor.x = actor.startX + (actor.targetX - actor.startX) * e;
    actor.y = actor.startY + (actor.targetY - actor.startY) * e;
    actor.facing = actor.targetX < actor.startX ? -1 : 1;
  }

  function stepDefPlay(s, dt) {
    const dp = s.defPlay;
    if (!dp) return;
    dp.t += dt;
    const t = dp.t;

    updateDefActor(dp.primary, t);
    updateDefActor(dp.secondary, t);
    updateDefActor(dp.tertiary, t);

    let activeThrow = null;
    let activeThrowIdx = -1;
    let lastDoneThrow = null;
    let allThrowsDone = dp.throws.length > 0;

    for (let i = 0; i < dp.throws.length; i++) {
      const th = dp.throws[i];
      if (t >= th.startT) {
        if (!th.emitted) {
          th.emitted = true;
          th.active = true;
          emit(s, { type: "def_throw", fromRole: th.fromRole, toBase: th.toBase });
        }
        const u = clamp((t - th.startT) / Math.max(0.05, th.dur), 0, 1);
        th.x = th.fromX + (th.toX - th.fromX) * u;
        th.y = th.fromY + (th.toY - th.fromY) * u;
        th.z = Math.sin(u * Math.PI) * 34;
        if (u >= 1) {
          th.done = true;
          th.active = false;
          th.x = th.toX;
          th.y = th.toY;
          th.z = 0;
          lastDoneThrow = th;
        } else {
          th.active = true;
          activeThrow = th;
          activeThrowIdx = i;
          allThrowsDone = false;
        }
      } else {
        allThrowsDone = false;
      }
    }

    if (t >= dp.dur) {
      dp.phase = "done";
    } else if (dp.kind === "hr_watch") {
      dp.phase = t < dp.catchT ? "chase" : "done";
    } else if (t < dp.catchT) {
      dp.phase = "chase";
    } else if (dp.throws.length === 0) {
      if (dp.primary.postCatchEndT) {
        dp.phase = t >= dp.primary.postCatchEndT ? "done" : "fielded";
      } else {
        dp.phase = t >= dp.catchT + 0.55 ? "done" : "fielded";
      }
    } else if (allThrowsDone) {
      dp.phase = "done";
    } else if (activeThrowIdx === 0 || (dp.throws[0] && t >= dp.throws[0].startT && (!dp.throws[1] || t < dp.throws[1].startT))) {
      dp.phase = "throw1";
    } else if (activeThrowIdx >= 1 || (dp.throws[1] && t >= dp.throws[1].startT)) {
      dp.phase = "throw2";
    } else {
      dp.phase = "fielded";
    }

    const p = dp.primary;
    if (dp.kind === "hr_watch") {
      p.pose = t < dp.catchT ? "sprint" : "ready";
    } else if (dp.kind === "diving_out") {
      if (t >= dp.catchT - 0.24 && t <= dp.catchT + 0.35) {
        p.pose = "dive";
      } else if (t < dp.catchT - 0.24) {
        p.pose = "sprint";
      } else if (dp.throws[0] && t >= dp.throws[0].startT && t <= dp.throws[0].startT + 0.25) {
        p.pose = "throw";
      } else {
        p.pose = "ready";
      }
    } else {
      if (t < dp.catchT) {
        p.pose = "sprint";
      } else if (dp.throws[0] && t >= dp.throws[0].startT && t <= dp.throws[0].startT + 0.26) {
        p.pose = "throw";
      } else if (dp.throws[0] && t < dp.throws[0].startT) {
        p.pose = "scoop";
      } else if (p.postCatchEndT && t >= p.postCatchStartT && t < p.postCatchEndT) {
        p.pose = "sprint";
      } else if (!dp.throws[0] && t < dp.catchT + 0.26) {
        p.pose = "scoop";
      } else {
        p.pose = "ready";
      }
    }

    if (dp.secondary) {
      const sec = dp.secondary;
      const th0 = dp.throws[0];
      const th1 = dp.throws[1];
      if (t < sec.moveEndT) {
        sec.pose = "sprint";
      } else if (th1 && t >= th1.startT && t <= th1.startT + 0.26) {
        sec.pose = "throw";
      } else if (th0 && th0.done && (!th1 || t < th1.startT)) {
        sec.pose = (th1 || t <= th0.startT + th0.dur + 0.24) ? "scoop" : "ready";
      } else {
        sec.pose = "ready";
      }
    }

    if (dp.tertiary) {
      const ter = dp.tertiary;
      const th1 = dp.throws[1];
      if (t < ter.moveEndT) {
        ter.pose = "sprint";
      } else if (th1 && th1.done && t <= th1.startT + th1.dur + 0.28) {
        ter.pose = "scoop";
      } else {
        ter.pose = "ready";
      }
    }

    if (activeThrow) {
      dp.ballX = activeThrow.x;
      dp.ballY = activeThrow.y;
      dp.ballZ = activeThrow.z;
    } else if (lastDoneThrow) {
      dp.ballX = lastDoneThrow.toX;
      dp.ballY = lastDoneThrow.toY;
      dp.ballZ = 0;
    } else if (t >= dp.catchT) {
      dp.ballX = p.x;
      dp.ballY = p.y;
      dp.ballZ = 0;
    } else {
      const u = clamp(t / Math.max(0.05, dp.catchT), 0, 1);
      dp.ballX = DEF_BASES.home.x + (dp.landX - DEF_BASES.home.x) * u;
      dp.ballY = DEF_BASES.home.y + (dp.landY - DEF_BASES.home.y) * u;
      dp.ballZ = (dp.kind === "groundout" || dp.kind === "double_play")
        ? Math.abs(Math.sin(u * Math.PI * 3)) * 10 * (1 - u * 0.5)
        : Math.sin(u * Math.PI) * (dp.kind === "diving_out" ? 28 : 90);
    }
  }

  function evaluateSwing(s, p) {
    const signedOff = (s.swingT / p.dur) - D.swing.strikeZone;
    const absOff = Math.abs(signedOff);
    const swingType = s.swingType === "power" ? "power" : s.swingType === "bunt" ? "bunt" : "contact";
    const pciCfg = D.swing.pci[swingType] || D.swing.pci.contact;
    const pciDist = Math.hypot(s.swingPciX - p.targetX, s.swingPciY - p.targetY);
    const inBarrelZone = Math.abs(p.targetX) <= 1.05 && Math.abs(p.targetY) <= 1.05;

    const bMods = getBatterMods(s);
    const buff = s.activeBuff;
    const contactMul = (bMods.pciMul || 1.0) * (buff && buff.contactMul ? buff.contactMul : 1.0);
    const barrelMul = (bMods.pciMul || 1.0) * (buff && buff.barrelMul ? buff.barrelMul : 1.0);
    const effRadius = pciCfg.radius * contactMul;
    const effBarrelRadius = pciCfg.barrelRadius * barrelMul;
    const chaseMul = 1.15 + clamp(bMods.chaseBonus || 0, -0.08, 0.12);

    // 0. BUNT mode: wider contact forgiveness, never barreled or HR
    if (swingType === "bunt") {
      if (absOff <= D.swing.windowFoul && pciDist <= effRadius) {
        const goodBunt = absOff <= D.swing.windowGood && pciDist <= 0.45 * contactMul;
        return { quality: "bunt", signedOff, absOff, pciDist, pciCfg, swingType, chase: !p.isStrike, goodBunt };
      }
      return { quality: "whiff", signedOff, absOff, pciDist, pciCfg, swingType, chase: !p.isStrike };
    }

    // 1. BARRELED tier (strictly in/near zone, dead-center PCI & timing)
    if (absOff <= D.swing.windowBarrel && pciDist <= effBarrelRadius && inBarrelZone) {
      return { quality: "barreled", signedOff, absOff, pciDist, pciCfg, swingType, chase: false };
    }

    // 2. Out-of-zone chase pitch: never barreled/perfect/good; chase contact allowed if PCI tracks it
    if (!p.isStrike) {
      if (pciDist <= effRadius * chaseMul && absOff <= D.swing.windowFoul) {
        const isFoul = Math.random() < 0.52;
        const quality = isFoul ? "foul" : (signedOff < 0 ? "early" : "late");
        return { quality, signedOff, absOff, pciDist, pciCfg, swingType, chase: true };
      }
      return { quality: "whiff", signedOff, absOff, pciDist, pciCfg, swingType, chase: true };
    }

    // 3. PERFECT tier (in-zone)
    if (absOff <= D.swing.windowPerfect && pciDist <= effRadius * 0.72) {
      return { quality: "perfect", signedOff, absOff, pciDist, pciCfg, swingType, chase: false };
    }

    // 4. GOOD tier (in-zone)
    if (absOff <= D.swing.windowGood && pciDist <= effRadius) {
      return { quality: "good", signedOff, absOff, pciDist, pciCfg, swingType, chase: false };
    }

    // 5. EARLY / LATE / FOUL
    if (absOff <= D.swing.windowFoul && pciDist <= effRadius * 1.25) {
      const isFoul = Math.random() < 0.48;
      const quality = isFoul ? "foul" : (signedOff < 0 ? "early" : "late");
      return { quality, signedOff, absOff, pciDist, pciCfg, swingType, chase: false };
    }

    // 6. WHIFF
    return { quality: "whiff", signedOff, absOff, pciDist, pciCfg, swingType, chase: false };
  }

  function rollOutcome(evalInfo, s) {
    const q = evalInfo.quality;
    const isPower = evalInfo.swingType === "power";
    const bMods = s ? getBatterMods(s) : { evBonus: 0, hrBonus: 0 };
    const buff = s && s.activeBuff ? s.activeBuff : null;
    const park = s && s.ballpark ? s.ballpark : { wallMul: 1.0, windX: 0.0, turfMul: 1.0 };
    const wallMul = Number.isFinite(park.wallMul) && park.wallMul > 0 ? park.wallMul : 1.0;
    const windOut = Number.isFinite(park.windX) && park.windX > 0 ? park.windX : 0;
    const parkHrDelta = (1.0 - wallMul) * 0.55 + windOut * 0.20;
    const distScale = (wallMul === 1.0 && windOut === 0) ? 1.0 : clamp(1.0 + (1.0 - wallMul) * 0.35 + windOut * 0.12, 0.88, 1.14);
    const derbyBonus = (s && s.mode === "derby") ? 0.14 : 0;

    const evAdd = (bMods.evBonus || 0) + (buff && buff.powerBonus ? buff.powerBonus : 0);
    const hrAdd = (bMods.hrBonus || 0) + (buff && buff.hrBoost ? buff.hrBoost : 0);
    const hrBoost = (evalInfo.pciCfg.hrBoost || 0) + hrAdd + parkHrDelta + derbyBonus;
    const r = Math.random();

    if (q === "barreled") {
      // GUARANTEED UNCATCHABLE! Always HR or screaming 2B/3B
      const hrChance = clamp((isPower ? 0.92 : 0.78) + hrAdd * 0.5 + parkHrDelta + derbyBonus, 0.65, 0.98);
      let adv;
      if (r < hrChance) adv = 4;
      else if (r < hrChance + (1 - hrChance) * 0.35) adv = 3;
      else adv = 2;

      const exitVelo = Math.max(105, Math.round(randRange(106, 115) + (isPower ? 4 : 0) + evAdd));
      const launchAngle = Math.round(adv === 4 ? randRange(25, 34) : randRange(12, 26));
      const rawDist = adv === 4
        ? (randRange(395, 478) + evAdd * 1.5) * distScale
        : randRange(315, 365) * distScale;
      const distance = adv === 4
        ? (distScale === 1.0 ? clamp(Math.round(rawDist), 395, 478) : clamp(Math.round(rawDist), 380, 495))
        : Math.round(rawDist);
      const trajectory = adv >= 4 ? "moonshot" : (launchAngle < 17 ? "laser_infield" : "gap_liner");
      return {
        adv,
        exitVelo,
        launchAngle,
        distance,
        barreled: true,
        batFlip: adv === 4,
        trajectory,
        peakZ: adv === 4 ? randRange(0.68, 0.96) : (launchAngle < 17 ? randRange(0.18, 0.30) : randRange(0.30, 0.46)),
        dur: adv >= 4 ? 2.65 : 2.05
      };
    }

    if (q === "perfect") {
      const hrProb = clamp(0.42 + hrBoost, 0.25, 0.88);
      let adv;
      if (r < hrProb) adv = 4;
      else if (r < hrProb + 0.14) adv = 3;
      else if (r < hrProb + 0.42) adv = 2;
      else adv = 1;

      const exitVelo = Math.max(88, Math.round(randRange(96, 108) + evAdd));
      const launchAngle = Math.round(adv === 4 ? randRange(24, 34) : adv >= 2 ? randRange(16, 26) : randRange(8, 18));
      const distance = Math.round((
        adv === 4 ? randRange(375, 435)
        : adv === 3 ? randRange(310, 355)
        : adv === 2 ? randRange(275, 325)
        : randRange(195, 255)
      ) * distScale);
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
      const hrProb = clamp(0.08 + hrBoost, 0.04, 0.48);
      let adv;
      if (r < outProb) adv = 0;
      else if (r < outProb + hrProb) adv = 4;
      else if (r < outProb + hrProb + 0.06) adv = 3;
      else if (r < outProb + hrProb + 0.30) adv = 2;
      else adv = 1;

      const exitVelo = Math.max(74, Math.round(randRange(84, 99) + evAdd));
      const launchAngle = Math.round(adv === 4 ? randRange(25, 35) : adv === 0 ? randRange(14, 34) : randRange(10, 24));
      const distance = Math.round((
        adv === 4 ? randRange(365, 415)
        : adv === 3 ? randRange(295, 340)
        : adv === 2 ? randRange(260, 305)
        : adv === 1 ? randRange(175, 245)
        : randRange(195, 305)
      ) * distScale);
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
    const exitVelo = Math.max(56, Math.round(randRange(64, 83) + evAdd * 0.5));
    const launchAngle = Math.round(adv === 0 ? (Math.random() < 0.5 ? randRange(-12, 8) : randRange(38, 62)) : randRange(12, 26));
    const distance = Math.round((adv === 0 ? randRange(45, 165) : randRange(150, 215)) * distScale);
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

  function derbyRecordOut(s, label) {
    s.strikes = 0;
    s.balls = 0;
    s.stealActive = null;
    s.isNewBatter = true;
    if (!s.derby) {
      s.phase = "result";
      s.resultT = 1.0;
      return;
    }
    s.derby.outsLeft = Math.max(0, s.derby.outsLeft - 1);
    s.derby.streak = 0;
    s.derby.fireball = false;
    emit(s, { type: "derby_out", outsLeft: s.derby.outsLeft, label: label || "OUT" });

    if (s.derby.outsLeft <= 0) {
      s.status = "gameOver";
      s.winner = 0;
      const snap = Object.assign({}, s.derby);
      emit(s, Object.assign({ type: "derby_end" }, snap));
      emit(s, {
        type: "game_over",
        winner: "player",
        mode: "derby",
        score: [s.derby.hrs, 0],
        inning: 1,
        derby: snap
      });
      say(s, "DERBY COMPLETE! " + s.derby.hrs + " HR · " + s.derby.score + " PTS", 2.5);
      return;
    }

    say(s, (label || "OUT!") + " (" + s.derby.outsLeft + " OUTS LEFT)", 1.05);
    s.phase = "result";
    s.resultT = 1.05;
  }

  function resolveBunt(s, evalInfo) {
    const team = batterTeam(s);
    const exitVelo = Math.round(randRange(38, 56));
    const launchAngle = Math.round(randRange(-8, 10));
    const distance = Math.round(randRange(38, 86));
    const peakZ = randRange(0.08, 0.16);
    const spray = (Math.random() < 0.5 ? -1 : 1) * randRange(0.55, 0.85);
    const hasRunners = s.bases[team][0] || s.bases[team][1] || s.bases[team][2];
    const r = Math.random();

    if (s.mode === "derby") {
      s.derby.swings++;
      s.hitBall = makeHitBall({
        dur: 0.9,
        spray,
        peakZ,
        dist: distance,
        isHR: false,
        isOut: true,
        isFoul: false,
        barreled: false,
        adv: 0,
        exitVelo,
        launchAngle
      });
      s.defPlay = buildDefPlay(s, {
        adv: 0, quality: "bunt", exitVelo, launchAngle, hadRunners: false, hitBall: s.hitBall
      });
      s.lastResult = {
        quality: "bunt", adv: 0, runs: 0, sac: false,
        exitVelo, launchAngle, distance,
        barreled: false, batFlip: false, isOut: true, isFoul: false, strikeout: false
      };
      emit(s, { type: "bunt_contact", adv: 0, runs: 0, sac: false, exitVelo, launchAngle, distance, team });
      derbyRecordOut(s, "BUNT — OUT!");
      if (s.status === "playing") {
        s.resultT = Math.max(s.resultT, Math.min(s.defPlay.dur, 2.85));
      }
      return;
    }

    if (s.mode === "versus" && s.mpStyle === "simultaneous") {
      s.strikes = 0;
      s.balls = 0;
      s.defPlay = null;
      applyHitAndRunPreMove(s);
      s.lastResult = {
        quality: "bunt", adv: 0, runs: 0, sac: false,
        exitVelo, launchAngle, distance,
        barreled: false, batFlip: false, isOut: false, isFoul: false, strikeout: false
      };
      emit(s, { type: "bunt_contact", adv: 0, runs: 0, sac: false, exitVelo, launchAngle, distance, team });
      advanceLineup(s);
      startFieldPlay(s, "grounder");
      return;
    }

    let adv = 0;
    let sac = false;
    if (hasRunners && s.outs[team] < 2 && s.mode !== "bp") {
      if (evalInfo.goodBunt) {
        if (r < 0.38) adv = 1;
        else sac = true;
      } else {
        if (r < 0.15) adv = 1;
        else if (r < 0.55) sac = true;
        else adv = 0;
      }
    } else {
      if (r < 0.32) adv = 1;
      else adv = 0;
    }

    s.strikes = 0;
    s.balls = 0;
    s.hitBall = makeHitBall({
      dur: 0.95,
      spray,
      peakZ,
      dist: distance,
      isHR: false,
      isOut: adv === 0,
      isFoul: false,
      barreled: false,
      adv,
      exitVelo,
      launchAngle
    });

    if (adv === 1) {
      applyHitAndRunPreMove(s);
      const runs = advanceRuns(s, team, 1);
      if (team === 0) {
        s.stats.ab++;
        s.stats.hits++;
        s.stats.singles++;
        s.stats.buntHits++;
        if (runs > 0) s.stats.rbis += runs;
        if (exitVelo > s.stats.maxExitVelo) s.stats.maxExitVelo = exitVelo;
      }
      if (runs > 0 && s.mode !== "bp") recordInningRuns(s, team, runs);
      if (s.mode === "bp") {
        s.stats.bpStreak++;
        if (s.stats.bpStreak > s.stats.bpBestStreak) s.stats.bpBestStreak = s.stats.bpStreak;
      }
      s.defPlay = buildDefPlay(s, {
        adv: 1, quality: "bunt", exitVelo, launchAngle, hadRunners: hasRunners, hitBall: s.hitBall
      });
      const holdDur = Math.max(1.35, Math.min(s.defPlay.dur, 2.85));
      s.lastResult = {
        quality: "bunt", adv: 1, runs, sac: false,
        exitVelo, launchAngle, distance,
        barreled: false, batFlip: false, isOut: false, isFoul: false, strikeout: false
      };
      emit(s, { type: "bunt_contact", adv: 1, runs, sac: false, exitVelo, launchAngle, distance, team });
      emitHeckle(s, "bunt", "dugout");
      say(s, "BUNT SINGLE!" + (runs ? " " + runs + " RUN!" : ""), holdDur);
      advanceLineup(s);
      s.phase = "result";
      s.resultT = holdDur;
      if (team === 1 && runs > 0) checkWalkOff(s);
      return;
    }

    if (sac) {
      s.stealActive = null;
      const runs = advanceSacBunt(s, team);
      if (runs > 0) {
        if (team === 0) s.stats.rbis += runs;
        recordInningRuns(s, team, runs);
      }
      s.defPlay = buildDefPlay(s, {
        adv: 0, quality: "bunt", exitVelo, launchAngle, hadRunners: hasRunners, hitBall: s.hitBall
      });
      const holdDur = Math.min(s.defPlay.dur, 2.85);
      s.lastResult = {
        quality: "bunt", adv: 0, runs, sac: true,
        exitVelo, launchAngle, distance,
        barreled: false, batFlip: false, isOut: true, isFoul: false, strikeout: false
      };
      emit(s, { type: "bunt_contact", adv: 0, runs, sac: true, exitVelo, launchAngle, distance, team });
      emitHeckle(s, "bunt", "dugout");
      advanceLineup(s);
      batterOut(s, runs ? "SACRIFICE BUNT! +" + runs + " RUN" : "SACRIFICE BUNT!", holdDur);
      if (team === 1 && runs > 0) checkWalkOff(s);
      return;
    }

    // Bunt out
    s.stealActive = null;
    if (team === 0) s.stats.ab++;
    s.defPlay = buildDefPlay(s, {
      adv: 0, quality: "bunt", exitVelo, launchAngle, hadRunners: hasRunners, hitBall: s.hitBall
    });
    const buntOutDur = Math.min(s.defPlay.dur, 2.85);
    s.lastResult = {
      quality: "bunt", adv: 0, runs: 0, sac: false,
      exitVelo, launchAngle, distance,
      barreled: false, batFlip: false, isOut: true, isFoul: false, strikeout: false
    };
    emit(s, { type: "bunt_contact", adv: 0, runs: 0, sac: false, exitVelo, launchAngle, distance, team });
    if (s.mode === "bp") {
      s.stats.bpStreak = 0;
      s.outs[0] = 0;
      s.isNewBatter = true;
      say(s, "BUNT OUT", buntOutDur);
      s.phase = "result";
      s.resultT = buntOutDur;
    } else {
      advanceLineup(s);
      batterOut(s, "BUNT OUT", buntOutDur);
    }
  }

  function resolveSwing(s, evalInfo) {
    const team = batterTeam(s);
    const q = evalInfo.quality;

    if (q === "bunt") {
      resolveBunt(s, evalInfo);
      return;
    }

    if (s.mode === "derby") {
      s.derby.swings++;
    }

    if (q === "whiff") {
      if (s.mode === "derby") {
        s.lastResult = { quality: "whiff", adv: 0, runs: 0, isOut: true, isFoul: false, strikeout: false };
        emit(s, { type: "whiff", strikes: 3, strikeout: false, team });
        derbyRecordOut(s, "WHIFF — OUT!");
        return;
      }

      s.strikes++;
      if (s.mode === "bp") {
        s.stealActive = null;
        if (s.strikes >= 3) {
          s.strikes = 0;
          s.balls = 0;
          s.stats.bpStreak = 0;
          s.isNewBatter = true;
        }
        s.lastResult = { quality: "whiff", adv: 0, runs: 0, isOut: false, isFoul: false, strikeout: false };
        emit(s, { type: "whiff", strikes: s.strikes, strikeout: false, team });
        say(s, "SWING AND A MISS", 1.20);
        s.phase = "result";
        s.resultT = 1.20;
        return;
      }

      if (s.strikes >= 3) {
        if (team === 0) {
          s.stats.ab++;
          s.stats.strikeouts++;
        }
        s.lastResult = { quality: "whiff", adv: 0, runs: 0, isOut: true, isFoul: false, strikeout: true };
        emit(s, { type: "whiff", strikes: 3, strikeout: true, team });
        if (Math.random() < 0.45) emitHeckle(s, "out", "crowd");
        advanceLineup(s);
        batterOut(s, "STRIKEOUT", 1.55);
        if (s.stealActive) {
          if (s.phase !== "halfEnd") resolveSteal(s, true);
          else s.stealActive = null;
        }
        return;
      }

      s.lastResult = { quality: "whiff", adv: 0, runs: 0, isOut: false, isFoul: false, strikeout: false };
      emit(s, { type: "whiff", strikes: s.strikes, strikeout: false, team });
      if (Math.random() < 0.25) emitHeckle(s, "strike", "dugout");
      say(s, "SWING AND A MISS — strike " + s.strikes, 1.20);
      s.phase = "result";
      s.resultT = 1.20;
      if (s.stealActive) resolveSteal(s, false);
      return;
    }

    if (q === "foul") {
      // Runners return on foul balls
      s.stealActive = null;
      const exitVelo = Math.round(randRange(58, 86));
      const launchAngle = Math.round(randRange(15, 52));
      const distance = Math.round(randRange(70, 195));

      if (s.mode === "derby") {
        s.strikes++;
        const isOut = s.strikes >= 3;
        s.hitBall = makeHitBall({
          dur: 0.85,
          spray: computeSpray(evalInfo.signedOff, true, s.ballpark),
          peakZ: randRange(0.28, 0.65),
          dist: distance,
          isHR: false,
          isOut,
          isFoul: true,
          barreled: false
        });
        s.lastResult = {
          quality: "foul", adv: 0, runs: 0, exitVelo, launchAngle, distance,
          barreled: false, batFlip: false, isOut, isFoul: true, strikeout: isOut
        };
        emit(s, {
          type: "contact", quality: "foul", adv: 0, runs: 0, exitVelo, launchAngle, distance,
          barreled: false, batFlip: false, isOut, isFoul: true, strikeout: isOut, team
        });
        if (isOut) {
          derbyRecordOut(s, "FOUL OUT!");
        } else {
          say(s, "FOUL — STRIKE " + s.strikes, 1.20);
          s.phase = "result";
          s.resultT = 1.20;
        }
        return;
      }

      const foulTipOut = s.mode !== "bp" &&
        s.strikes === 2 &&
        evalInfo.absOff > D.swing.windowGood * 1.35 &&
        Math.random() < 0.12;

      s.hitBall = makeHitBall({
        dur: 0.85,
        spray: computeSpray(evalInfo.signedOff, true, s.ballpark),
        peakZ: randRange(0.28, 0.65),
        dist: distance,
        isHR: false,
        isOut: foulTipOut,
        isFoul: true,
        barreled: false
      });

      if (foulTipOut) {
        if (team === 0) {
          s.stats.ab++;
          s.stats.strikeouts++;
        }
        s.lastResult = {
          quality: "foul", adv: 0, runs: 0, exitVelo, launchAngle, distance,
          barreled: false, batFlip: false, isOut: true, isFoul: true, strikeout: true
        };
        emit(s, {
          type: "contact", quality: "foul", adv: 0, runs: 0, exitVelo, launchAngle, distance,
          barreled: false, batFlip: false, isOut: true, isFoul: true, strikeout: true, team
        });
        advanceLineup(s);
        batterOut(s, "FOUL-TIP STRIKEOUT", 1.55);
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
      say(s, s.mode === "bp" ? "FOUL BALL" : ("FOUL BALL — strike " + s.strikes), 1.20);
      s.phase = "result";
      s.resultT = 1.20;
      return;
    }

    // Ball in play: barreled, perfect, good, early, or late
    const out = rollOutcome(evalInfo, s);
    s.strikes = 0;
    s.balls = 0;

    const spray = computeSpray(evalInfo.signedOff, false, s.ballpark);
    const hitTrajectory = out.barreled
      ? (out.adv >= 4 ? "moonshot" : (out.launchAngle < 17 ? "laser_infield" : "gap_liner"))
      : (out.adv >= 4 ? "moonshot" : out.adv === 0 ? "out" : "liner");
    s.hitBall = makeHitBall({
      dur: out.barreled ? (out.adv >= 4 ? 2.65 : 2.05) : out.dur,
      spray,
      peakZ: out.peakZ,
      dist: out.distance,
      isHR: out.adv >= 4,
      isOut: out.adv === 0,
      isFoul: false,
      barreled: out.barreled,
      fromCpu: false,
      trajectory: hitTrajectory,
      trackCam: Boolean(out.barreled),
      adv: out.adv,
      exitVelo: out.exitVelo,
      launchAngle: out.launchAngle
    });

    // Home Run Derby resolution: HR scores points & builds fireball streak; any non-HR is an out!
    if (s.mode === "derby") {
      const dist = Math.round(out.distance);
      if (out.exitVelo > s.stats.maxExitVelo) s.stats.maxExitVelo = out.exitVelo;
      if (out.adv === 4) {
        const cfg = (D && D.derby) || { basePoints: 100, streakBonus: 50, fireballStreak: 3, fireballMult: 2 };
        s.derby.hrs++;
        s.derby.streak++;
        if (s.derby.streak > s.derby.bestStreak) s.derby.bestStreak = s.derby.streak;
        const wasFireball = s.derby.fireball;
        s.derby.fireball = s.derby.streak >= cfg.fireballStreak;
        const pts = (cfg.basePoints + dist + s.derby.streak * cfg.streakBonus) * (s.derby.fireball ? cfg.fireballMult : 1);
        s.derby.score += pts;
        s.derby.totalDist += dist;
        if (dist > s.derby.longestHr) s.derby.longestHr = dist;
        s.score[0] = s.derby.hrs;
        s.stats.hrs++;
        if (out.barreled) s.stats.barrels++;
        if (dist > s.stats.longestHr) s.stats.longestHr = dist;

        s.defPlay = buildDefPlay(s, {
          adv: 4, quality: q, exitVelo: out.exitVelo, launchAngle: out.launchAngle, hadRunners: false, hitBall: s.hitBall
        });
        const hrDur = Math.max(2.9, s.hitBall.dur + 0.5);
        s.lastResult = {
          quality: q, adv: 4, runs: 1,
          exitVelo: out.exitVelo, launchAngle: out.launchAngle, distance: dist,
          barreled: out.barreled, batFlip: true, isOut: false, isFoul: false, strikeout: false
        };
        emit(s, {
          type: "contact", quality: q, adv: 4, runs: 1,
          exitVelo: out.exitVelo, launchAngle: out.launchAngle, distance: dist,
          barreled: out.barreled, batFlip: true, isOut: false, isFoul: false, strikeout: false, team
        });
        emit(s, {
          type: "derby_hr",
          pts,
          streak: s.derby.streak,
          fireball: s.derby.fireball,
          dist,
          hrs: s.derby.hrs,
          score: s.derby.score
        });
        if (!wasFireball && s.derby.fireball) {
          emit(s, { type: "derby_fireball", streak: s.derby.streak });
        }
        emitHeckle(s, "hr", "crowd");
        say(s, (s.derby.fireball ? "FIREBALL HR! " : "HOME RUN! ") + dist + " FT · +" + pts + " PTS!", hrDur);
        s.isNewBatter = true;
        s.phase = "result";
        s.resultT = hrDur;
        return;
      }

      s.defPlay = buildDefPlay(s, {
        adv: 0, quality: q, exitVelo: out.exitVelo, launchAngle: out.launchAngle, hadRunners: false, hitBall: s.hitBall
      });
      s.lastResult = {
        quality: q, adv: 0, runs: 0,
        exitVelo: out.exitVelo, launchAngle: out.launchAngle, distance: dist,
        barreled: out.barreled, batFlip: false, isOut: true, isFoul: false, strikeout: false
      };
      emit(s, {
        type: "contact", quality: q, adv: 0, runs: 0,
        exitVelo: out.exitVelo, launchAngle: out.launchAngle, distance: dist,
        barreled: out.barreled, batFlip: false, isOut: true, isFoul: false, strikeout: false, team
      });
      derbyRecordOut(s, out.adv > 0 ? "SHORT OF WALL — OUT!" : "OUT!");
      if (s.status === "playing") {
        s.resultT = Math.max(s.resultT, Math.min(s.defPlay.dur, 2.85));
      }
      return;
    }

    // Simultaneous 2P Versus: non-HR, non-barreled fair balls transition to live interactive fieldPlay controlled by defending player!
    if (s.mode === "versus" && s.mpStyle === "simultaneous" && out.adv < 4 && !out.barreled) {
      s.defPlay = null;
      applyHitAndRunPreMove(s);
      s.lastResult = {
        quality: q, adv: out.adv, runs: 0,
        exitVelo: out.exitVelo, launchAngle: out.launchAngle, distance: out.distance,
        barreled: false, batFlip: false, isOut: false, isFoul: false, strikeout: false
      };
      emit(s, {
        type: "contact", quality: q, adv: out.adv, runs: 0,
        exitVelo: out.exitVelo, launchAngle: out.launchAngle, distance: out.distance,
        barreled: false, batFlip: false, isOut: false, isFoul: false, strikeout: false, team
      });
      advanceLineup(s);
      const contactKind = out.launchAngle < 12 ? "grounder"
                        : out.launchAngle < 24 ? "lineDrive"
                        : "flyBall";
      startFieldPlay(s, contactKind);
      return;
    }

    const hadRunners = Boolean(s.bases[team][0] || s.bases[team][1] || s.bases[team][2]);

    if (out.adv === 0) {
      s.stealActive = null;

      // Sacrifice fly on deep flyout with runner on 3B and < 2 outs in game mode
      if (s.mode !== "bp" && out.launchAngle >= 22 && out.distance >= 230 && s.bases[team][2] && s.outs[team] < 2) {
        s.bases[team][2] = false;
        s.score[team]++;
        if (team === 0) {
          s.stats.rbis++;
          s.stats.sacFlies++;
        }
        recordInningRuns(s, team, 1);
        spawnRunner(s, team, 3, 4);
        s.defPlay = buildDefPlay(s, {
          adv: 0, quality: q, exitVelo: out.exitVelo, launchAngle: out.launchAngle,
          isSacFly: true, hadRunners, hitBall: s.hitBall
        });
        const sacDur = Math.min(s.defPlay.dur, 2.85);
        s.lastResult = {
          quality: q, adv: 0, runs: 1,
          exitVelo: out.exitVelo, launchAngle: out.launchAngle, distance: out.distance,
          barreled: false, batFlip: false, isOut: true, isFoul: false, strikeout: false, sacFly: true
        };
        emit(s, {
          type: "contact", quality: q, adv: 0, runs: 0,
          exitVelo: out.exitVelo, launchAngle: out.launchAngle, distance: out.distance,
          barreled: false, batFlip: false, isOut: true, isFoul: false, strikeout: false, sacFly: true, team
        });
        emit(s, { type: "sac_fly", runs: 1, team });
        advanceLineup(s);
        batterOut(s, "SACRIFICE FLY! +1 RUN", sacDur);
        if (team === 1) checkWalkOff(s);
        return;
      }

      // Grounder into double play with runner on 1B and < 2 outs in game mode
      if (s.mode !== "bp" && s.mode !== "derby" && out.launchAngle < 14 && s.bases[team][0] && s.outs[team] < 2 && Math.random() < 0.45) {
        s.defPlay = buildDefPlay(s, {
          adv: 0, quality: q, exitVelo: out.exitVelo, launchAngle: out.launchAngle,
          isDoublePlay: true, hadRunners: true, hitBall: s.hitBall
        });
        if (team === 0) s.stats.ab++;
        s.bases[team][0] = false;
        s.outs[team] = Math.min(3, s.outs[team] + 2);
        const dpDur = Math.min(s.defPlay.dur, 2.85);
        s.lastResult = {
          quality: q, adv: 0, runs: 0,
          exitVelo: out.exitVelo, launchAngle: out.launchAngle, distance: out.distance,
          barreled: false, batFlip: false, isOut: true, isFoul: false, strikeout: false, doublePlay: true
        };
        emit(s, {
          type: "contact", quality: q, adv: 0, runs: 0,
          exitVelo: out.exitVelo, launchAngle: out.launchAngle, distance: out.distance,
          barreled: false, batFlip: false, isOut: true, isFoul: false, strikeout: false, doublePlay: true, team
        });
        emit(s, { type: "double_play", team: 1 - team });
        advanceLineup(s);
        say(s, "DOUBLE PLAY! " + s.defPlay.playCode + " — out " + s.outs[team] + "/3", dpDur);
        s.phase = "result";
        s.resultT = dpDur;
        checkHalfEnd(s);
        return;
      }

      if (team === 0) s.stats.ab++;
      s.defPlay = buildDefPlay(s, {
        adv: 0, quality: q, exitVelo: out.exitVelo, launchAngle: out.launchAngle,
        hadRunners, hitBall: s.hitBall
      });
      const outDur = Math.min(s.defPlay.dur, 2.85);
      const outLabel = s.defPlay.kind === "diving_out"
        ? ("DIVING CATCH! " + s.defPlay.playCode)
        : s.defPlay.kind === "groundout"
        ? ("GROUNDOUT " + s.defPlay.playCode)
        : ("FLYOUT " + s.defPlay.playCode);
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
        s.isNewBatter = true;
        say(s, outLabel, outDur);
        s.phase = "result";
        s.resultT = outDur;
      } else {
        if (Math.random() < 0.35) emitHeckle(s, "out", "crowd");
        advanceLineup(s);
        batterOut(s, outLabel, outDur);
      }
      return;
    }

    // Hit! Apply hit-and-run bonus if steal was active!
    applyHitAndRunPreMove(s);
    const runs = advanceRuns(s, team, out.adv);
    if (team === 0) {
      s.stats.ab++;
      s.stats.hits++;
      if (out.adv === 1) s.stats.singles++;
      else if (out.adv === 2) s.stats.doubles++;
      else if (out.adv === 3) s.stats.triples++;
      else s.stats.hrs++;

      if (out.barreled) s.stats.barrels++;
      if (runs > 0) s.stats.rbis += runs;
      if (out.exitVelo > s.stats.maxExitVelo) s.stats.maxExitVelo = out.exitVelo;
      if (out.adv === 4 && out.distance > s.stats.longestHr) s.stats.longestHr = out.distance;
    }
    if (runs > 0 && s.mode !== "bp") recordInningRuns(s, team, runs);

    if (s.mode === "bp") {
      s.stats.bpStreak++;
      if (s.stats.bpStreak > s.stats.bpBestStreak) s.stats.bpBestStreak = s.stats.bpStreak;
    }

    s.defPlay = buildDefPlay(s, {
      adv: out.adv, quality: q, exitVelo: out.exitVelo, launchAngle: out.launchAngle,
      hadRunners, hitBall: s.hitBall
    });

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

    let dur = out.adv === 4 ? 2.0 : 1.55;
    if (out.barreled) {
      dur = Math.max(dur, out.adv >= 4 ? 2.80 : 2.15);
    }
    const playDur = out.adv >= 4
      ? Math.max(2.9, s.hitBall.dur + 0.5)
      : Math.min(s.defPlay.dur, 2.85);
    dur = Math.max(dur, playDur);
    advanceLineup(s);
    say(s, callout, dur);
    s.phase = "result";
    s.resultT = dur;
    if (team === 1 && runs > 0) checkWalkOff(s);
  }

  function resolveTake(s, p) {
    const team = batterTeam(s);
    if (s.mode === "derby") {
      if (p.isStrike) {
        s.strikes++;
        if (s.strikes >= 3) {
          s.lastResult = { quality: "strikeout", isStrike: true, strikeout: true };
          emit(s, { type: "called_strike", strikes: 3, strikeout: true, team });
          derbyRecordOut(s, "CALLED STRIKEOUT!");
          return;
        }
        s.lastResult = { quality: "called_strike", isStrike: true, strikeout: false };
        emit(s, { type: "called_strike", strikes: s.strikes, strikeout: false, team });
        say(s, "CALLED STRIKE " + s.strikes, 1.20);
        s.phase = "result";
        s.resultT = 1.20;
        return;
      }
      s.balls = (s.balls + 1) % 4;
      s.lastResult = { quality: "ball", isStrike: false, walk: false };
      emit(s, { type: "ball", balls: s.balls, walk: false, team });
      say(s, "BALL", 1.20);
      s.phase = "result";
      s.resultT = 1.20;
      return;
    }

    if (p.isStrike) {
      s.strikes++;
      if (s.mode === "bp") {
        s.stealActive = null;
        if (s.strikes >= 3) {
          s.strikes = 0;
          s.balls = 0;
          s.stats.bpStreak = 0;
          s.isNewBatter = true;
        }
        s.lastResult = { quality: "called_strike", isStrike: true, strikeout: false };
        emit(s, { type: "called_strike", strikes: s.strikes, strikeout: false, team });
        say(s, "CALLED STRIKE", 1.20);
        s.phase = "result";
        s.resultT = 1.20;
        return;
      }

      if (s.strikes >= 3) {
        if (team === 0) {
          s.stats.ab++;
          s.stats.strikeouts++;
        }
        s.lastResult = { quality: "strikeout", isStrike: true, strikeout: true };
        emit(s, { type: "called_strike", strikes: 3, strikeout: true, team });
        if (Math.random() < 0.45) emitHeckle(s, "out", "crowd");
        advanceLineup(s);
        batterOut(s, "STRIKEOUT", 1.55);
        if (s.stealActive) {
          if (s.phase !== "halfEnd") resolveSteal(s, true);
          else s.stealActive = null;
        }
        return;
      }

      s.lastResult = { quality: "called_strike", isStrike: true, strikeout: false };
      emit(s, { type: "called_strike", strikes: s.strikes, strikeout: false, team });
      if (Math.random() < 0.22) emitHeckle(s, "strike", "dugout");
      say(s, "CALLED STRIKE " + s.strikes, 1.20);
      s.phase = "result";
      s.resultT = 1.20;
      if (s.stealActive) resolveSteal(s, false);
      return;
    }

    // Ball taken!
    s.balls++;
    if (s.mode === "bp") {
      s.stealActive = null;
      if (s.balls >= 4) {
        s.balls = 0;
        s.strikes = 0;
        s.isNewBatter = true;
      }
      s.lastResult = { quality: "ball", isStrike: false, walk: false };
      emit(s, { type: "ball", balls: s.balls, walk: false, team });
      say(s, "BALL " + s.balls, 1.20);
      s.phase = "result";
      s.resultT = 1.20;
      return;
    }

    if (s.balls >= 4) {
      // On ball 4: if stealing 2B from 1B, runner is forced anyway; if stealing 3B from 2B unforced, resolve steal cleanly
      if (s.stealActive) {
        if (s.stealActive.fromBase === 1) {
          s.stealActive = null;
        } else {
          resolveSteal(s, true);
          if (s.phase === "halfEnd") {
            s.balls = 0;
            s.strikes = 0;
            return;
          }
        }
      }
      const runs = advanceWalk(s, team);
      if (team === 0) {
        s.stats.walks++;
        if (runs > 0) s.stats.rbis += runs;
      }
      if (runs > 0) recordInningRuns(s, team, runs);
      s.balls = 0;
      s.strikes = 0;
      s.lastResult = { quality: "walk", runs, walk: true };
      emit(s, { type: "ball", balls: 4, walk: true, team });
      emit(s, { type: "walk", runs, team });
      if (Math.random() < 0.40) emitHeckle(s, "walk", "dugout");
      advanceLineup(s);
      say(s, "WALK!" + (runs ? " " + runs + " RUN SCORES!" : ""), 1.55);
      s.phase = "result";
      s.resultT = 1.55;
      if (team === 1 && runs > 0) checkWalkOff(s);
      return;
    }

    s.lastResult = { quality: "ball", isStrike: false, walk: false };
    emit(s, { type: "ball", balls: s.balls, walk: false, team });
    say(s, "BALL " + s.balls, 1.20);
    s.phase = "result";
    s.resultT = 1.20;
    if (s.stealActive) resolveSteal(s, false);
  }

  function batterOut(s, label, holdDur) {
    s.isNewBatter = true;
    const resDur = (typeof holdDur === "number" && holdDur > 0) ? holdDur : 1.25;
    if (s.mode === "bp") {
      s.outs[0] = 0;
      s.strikes = 0;
      s.balls = 0;
      s.stats.bpStreak = 0;
      say(s, label, resDur);
      s.phase = "result";
      s.resultT = resDur;
      return;
    }
    if (s.mode === "derby") {
      derbyRecordOut(s, label);
      return;
    }
    const oi = s.half === "top" ? 0 : 1;
    s.outs[oi]++;
    s.strikes = 0;
    s.balls = 0;
    say(s, label + " — out " + s.outs[oi] + "/3", resDur);
    s.phase = "result";
    s.resultT = resDur;
    checkHalfEnd(s);
  }

  function checkHalfEnd(s) {
    if (s.mode === "bp" || s.mode === "derby") return;
    const oi = s.half === "top" ? 0 : 1;
    if (s.outs[oi] >= 3) {
      const team = batterTeam(s);
      let stranded = 0;
      for (let i = 0; i < 3; i++) if (s.bases[team][i]) stranded++;
      s.stats.lob[team] += stranded;
      s.bases[team] = [false, false, false];
      s.runners = [];
      s.stealArmed = false;
      s.stealActive = null;
      s.fieldPlay = null;
      s.cpuPitch = null;
      s.pitchFight = null;
      s.phase = "halfEnd";
      const endDur = s.defPlay ? Math.max(1.6, Math.min(s.defPlay.dur, 2.35)) : 1.6;
      s.halfEndT = endDur;
      emit(s, { type: "half_end", half: s.half, inning: s.inning });
      say(s, s.half === "top" ? "TOP HALF DONE" : "BOTTOM HALF DONE", endDur);
    }
  }

  function finishGame(s, walkOff) {
    s.status = "gameOver";
    const winnerIdx = s.score[0] > s.score[1] ? 0 : s.score[1] > s.score[0] ? 1 : -1;
    s.winner = winnerIdx;
    const winner = s.isMultiplayer
      ? (winnerIdx === 0 ? "p1" : winnerIdx === 1 ? "p2" : "tie")
      : (winnerIdx === 0 ? "player" : winnerIdx === 1 ? "cpu" : "tie");
    const t0 = (s.teamNames && s.teamNames[0]) || "YOU";
    const t1 = (s.teamNames && s.teamNames[1]) || "CPU";

    emit(s, {
      type: "game_over",
      winner,
      winnerIdx,
      winnerName: winnerIdx === 0 ? t0 : winnerIdx === 1 ? t1 : "TIE",
      score: s.score.slice(),
      inning: s.inning,
      walkOff: Boolean(walkOff),
      mercyEnded: Boolean(s.mercyEnded),
      isMultiplayer: Boolean(s.isMultiplayer)
    });

    const prefix = s.mercyEnded ? "MERCY RULE! " : walkOff ? "WALK-OFF! " : "";
    if (s.isMultiplayer) {
      if (winnerIdx === 0) say(s, prefix + t0.toUpperCase() + " WINS " + s.score[0] + "-" + s.score[1] + "!", 2.5);
      else if (winnerIdx === 1) say(s, prefix + t1.toUpperCase() + " WINS " + s.score[1] + "-" + s.score[0] + "!", 2.5);
      else say(s, "FINAL TIE " + s.score[0] + "-" + s.score[1] + "!", 2.5);
    } else if (walkOff) {
      say(s, "WALK-OFF! CPU WINS " + s.score[1] + "-" + s.score[0] + "!", 2.5);
    } else if (winner === "player") {
      say(s, prefix + "YOU WIN " + s.score[0] + "-" + s.score[1] + "!", 2.5);
    } else if (winner === "cpu") {
      say(s, prefix + "CPU WINS " + s.score[1] + "-" + s.score[0] + "!", 2.5);
    } else {
      say(s, "FINAL TIE " + s.score[0] + "-" + s.score[1] + "!", 2.5);
    }
  }

  function startDugoutGame(s, kind) {
    const games = (D.dugout && D.dugout.games) || ["bottle_flip", "bubblegum", "wheel"];
    const chosen = games.includes(kind) ? kind : games[0];
    s.dugoutGame = {
      kind: chosen,
      stage: "ready",           // ready | active | done
      t: 0,
      maxDur: (D.dugout && D.dugout.autoTimeout) || 6.5,
      meter: 0,
      meterDir: 1,
      sweetLo: 0.40,
      sweetHi: 0.62,
      bottleY: 0,
      bottleRot: 0,
      bottleT: 0,
      bubbleSize: 0.12,
      popped: false,
      wheelAngle: 0,
      wheelSpeed: 0,
      wheelT: 0,
      wheelSlices: ["barrel_boost", "power_boost", "control_boost", "hot_bat", "seeds"],
      won: false,
      reward: null,
      doneT: 0
    };
    s.phase = "dugoutGame";
    emit(s, { type: "dugout_start", kind: chosen, inning: s.inning });
  }

  function enterHandoff(s, nextPlayer) {
    const nm = (s.teamNames && s.teamNames[nextPlayer]) || (nextPlayer === 0 ? "P1" : "P2");
    const defaultLabel = nextPlayer === 0 ? "PLAYER 1" : "PLAYER 2";
    const titleName = (nm === "P1" || nm === "P2") ? defaultLabel : nm.toUpperCase();
    s.handoff = {
      nextPlayer,
      title: "PASS TO " + titleName,
      subtitle: nm.toUpperCase() + " UP TO BAT · TAP OR PRESS SWING"
    };
    s.phase = "handoff";
    emit(s, { type: "handoff", nextPlayer, title: s.handoff.title, subtitle: s.handoff.subtitle });
    say(s, s.handoff.title, 1.8);
  }

  function nextHalf(s) {
    if (s.mode === "bp" || s.mode === "derby") {
      s.half = "top";
      s.outs = [0, 0];
      s.strikes = 0;
      s.balls = 0;
      s.runners = [];
      s.stealArmed = false;
      s.stealActive = null;
      s.defPlay = null;
      s.phase = "idle";
      return;
    }

    const totalInnings = s.maxInnings || INNINGS;
    let launchDugout = false;
    let launchHandoffPlayer = -1;

    if (s.half === "top") {
      // Save team 1 pitcher stamina before switching in versus mode
      if (s.isMultiplayer && Array.isArray(s.pitcherStaminaByTeam)) {
        s.pitcherStaminaByTeam[1] = s.pitcherStamina;
      }
      // Decrement batting buffs when top half ends (keep pitching control buffs for bottom half!)
      if (s.activeBuff && !(s.activeBuff.controlMul < 1.0)) {
        s.activeBuff.inningsLeft = (s.activeBuff.inningsLeft || 1) - 1;
        if (s.activeBuff.inningsLeft <= 0) s.activeBuff = null;
      }
      // If top of final (or extra) inning ends and team 1 already leads, game over!
      if (s.inning >= totalInnings && s.score[1] > s.score[0]) {
        finishGame(s, false);
        return;
      }
      s.half = "bottom";
      s.outs[1] = 0;
      if (s.isMultiplayer) {
        if (Array.isArray(s.lineupIdxByTeam)) {
          s.lineupIdx = s.lineupIdxByTeam[1] || 0;
          s.currentBatter = getCurrentBatter(s);
        }
        if (Array.isArray(s.pitcherStaminaByTeam)) {
          s.pitcherStamina = s.pitcherStaminaByTeam[0];
        }
        if (s.mpStyle === "passAndPlay") launchHandoffPlayer = 1;
      }
    } else {
      if (s.isMultiplayer && Array.isArray(s.pitcherStaminaByTeam)) {
        s.pitcherStaminaByTeam[0] = s.pitcherStamina;
      }
      // Clear any remaining buff (including pitching control_boost) at end of full inning
      if (s.activeBuff) {
        s.activeBuff.inningsLeft = (s.activeBuff.inningsLeft || 1) - 1;
        if (s.activeBuff.inningsLeft <= 0) s.activeBuff = null;
      }

      // Mercy rule check after completing at least mercyMinInning full innings
      const mercyMin = (D.modes && D.modes.mercyMinInning) || 3;
      const mercyLead = (D.modes && D.modes.mercyLead) || 10;
      if (s.mercyRule && s.inning >= mercyMin && Math.abs(s.score[0] - s.score[1]) >= mercyLead) {
        s.mercyEnded = true;
        const wIdx = s.score[0] > s.score[1] ? 0 : 1;
        const wLabel = s.isMultiplayer ? (wIdx === 0 ? "p1" : "p2") : (wIdx === 0 ? "player" : "cpu");
        emit(s, { type: "mercy_rule", winner: wLabel, winnerIdx: wIdx, score: s.score.slice(), inning: s.inning });
        finishGame(s, false);
        return;
      }

      s.half = "top";
      s.inning++;
      s.outs = [0, 0];
      // Recover pitcher stamina between innings
      s.pitcherStamina = Math.min(1.0, s.pitcherStamina + D.pitching.staminaRecover);
      if (s.isMultiplayer && Array.isArray(s.pitcherStaminaByTeam)) {
        s.pitcherStaminaByTeam[0] = Math.min(1.0, s.pitcherStaminaByTeam[0] + D.pitching.staminaRecover);
        s.pitcherStaminaByTeam[1] = Math.min(1.0, s.pitcherStaminaByTeam[1] + D.pitching.staminaRecover);
        s.pitcherStamina = s.pitcherStaminaByTeam[1];
        if (Array.isArray(s.lineupIdxByTeam)) {
          s.lineupIdx = s.lineupIdxByTeam[0] || 0;
          s.currentBatter = getCurrentBatter(s);
        }
      }
      if (s.inning > totalInnings && s.score[0] !== s.score[1]) {
        finishGame(s, false);
        return;
      }
      if (s.inning > totalInnings + 4) {
        finishGame(s, false);
        return;
      }
      s.extra = s.inning > totalInnings;
      if (s.extra) {
        while (s.stats.inningRuns[0].length < s.inning) s.stats.inningRuns[0].push(0);
        while (s.stats.inningRuns[1].length < s.inning) s.stats.inningRuns[1].push(0);
        say(s, "EXTRA INNINGS", 1.6);
      } else if (s.inning >= 2 && s.inning <= totalInnings && !s.skipDugout && !s.isMultiplayer) {
        launchDugout = true;
      }
      if (s.isMultiplayer && s.mpStyle === "passAndPlay") {
        launchHandoffPlayer = 0;
      }
    }

    s.bases = [[false, false, false], [false, false, false]];
    s.runners = [];
    s.strikes = 0;
    s.balls = 0;
    s.stealArmed = false;
    s.stealActive = null;
    s.fieldPlay = null;
    s.defPlay = null;
    s.cpuPitch = null;
    s.pitchFight = null;
    s.brawl = null;
    s.beanIntent = false;
    s.isNewBatter = true;
    s.batterSetActive = false;
    s.batterSetT = 0;
    s.batterSetProgress = 0;

    if (launchHandoffPlayer >= 0) {
      enterHandoff(s, launchHandoffPlayer);
    } else if (launchDugout && D.dugout && Array.isArray(D.dugout.games) && D.dugout.games.length) {
      const kind = D.dugout.games[(s.inning - 2) % D.dugout.games.length];
      startDugoutGame(s, kind);
    } else {
      s.phase = "idle";
    }
  }

  function checkWalkOff(s) {
    const totalInnings = s.maxInnings || INNINGS;
    if (s.half === "bottom" && s.inning >= totalInnings && s.score[1] > s.score[0]) {
      finishGame(s, true);
      return true;
    }
    return false;
  }

  function checkCpuHalfEnd(s) {
    if (s.outs[1] >= 3) {
      let stranded = 0;
      for (let i = 0; i < 3; i++) if (s.bases[1][i]) stranded++;
      s.stats.lob[1] += stranded;
      s.bases[1] = [false, false, false];
      s.runners = [];
      s.fieldPlay = null;
      s.defPlay = null;
      s.cpuPitch = null;
      s.pitchFight = null;
      s.phase = "halfEnd";
      s.halfEndT = 1.6;
      emit(s, { type: "half_end", half: "bottom", inning: s.inning });
      say(s, "BOTTOM HALF DONE", 1.6);
    }
  }

  /* --- Phase 2 Bottom Half: Cursor-Fight Pitching & Interactive Fielding --- */

  function getPitchById(id) {
    for (let i = 0; i < D.pitch.types.length; i++) {
      if (D.pitch.types[i].id === id) return D.pitch.types[i];
    }
    return D.pitch.types[0];
  }

  function enterPitchSelect(s) {
    s.phase = "pitchSelect";
    s.pitchSelectT = 0;
    s.pitchTargetMoved = false;
    s.beanIntent = false;
    s.hitBall = null;
    s.defPlay = null;
    s.fieldPlay = null;
    s.cpuPitch = null;
    s.pitchFight = null;
  }

  function startPitchFight(s, autoAim) {
    const pick = getPitchById(s.selectedPitch);
    if (autoAim) {
      s.pitchTargetX = randRange(-0.7, 0.7);
      s.pitchTargetY = randRange(-0.7, 0.7);
    }
    const pMods = getPitcherMods(s);
    const buff = s.activeBuff;
    const controlMul = (pMods.driftMul || 1.0) * (buff && buff.controlMul ? buff.controlMul : 1.0);
    const drain = (D.pitching.staminaDrain[pick.id] || 0.024) * (pMods.staminaMul || 1.0);
    s.pitcherStamina = Math.max(D.pitching.staminaMin, s.pitcherStamina - drain);
    s.pitcherPitchCount++;

    const baseMph = Math.round(randRange(pick.mphMin, pick.mphMax) + (pMods.mphBonus || 0));
    const fatigueDrop = s.pitcherStamina < 0.45 ? Math.round((0.45 - s.pitcherStamina) * 14) : 0;
    const mph = Math.max(68, baseMph - fatigueDrop);

    const beanScale = s.beanIntent ? 0.25 : 1.0;
    const driftMag = (D.pitching.driftBase[pick.id] || 1.6) * (1 + (1 - s.pitcherStamina) * 0.9) * controlMul * beanScale;
    const ang = Math.random() * Math.PI * 2;

    s.pitchFight = {
      type: pick,
      targetX: s.pitchTargetX,
      targetY: s.pitchTargetY,
      ballX: s.pitchTargetX,
      ballY: s.pitchTargetY,
      driftVx: Math.cos(ang) * driftMag,
      driftVy: Math.sin(ang) * driftMag,
      driftTimer: 0.13,
      t: 0,
      dur: D.pitching.fightDur,
      mph,
      controlMul,
      beanIntent: Boolean(s.beanIntent)
    };
    s.phase = "pitchFight";
  }

  function cpuStrike(s, swinging) {
    s.strikes++;
    s.cpuPitch = null;
    if (s.strikes >= 3) {
      s.strikes = 0;
      s.balls = 0;
      s.hbpConsecutive = 0;
      s.outs[1]++;
      s.stats.pitchKs++;
      emit(s, { type: "field_result", outcome: "cpu_k", outs: s.outs[1], runs: 0, swinging });
      if (Math.random() < 0.35) emitHeckle(s, "cpuOut", "dugout");
      say(s, (swinging ? "STRUCK 'EM OUT!" : "CAUGHT LOOKING — K!") + " " + s.outs[1] + "/3", 1.55);
      s.phase = "result";
      s.resultT = 1.55;
      checkCpuHalfEnd(s);
      return;
    }
    emit(s, { type: swinging ? "whiff" : "called_strike", strikes: s.strikes, strikeout: false, team: 1 });
    say(s, (swinging ? "SWINGING STRIKE " : "CALLED STRIKE ") + s.strikes, 1.20);
    s.phase = "result";
    s.resultT = 1.20;
  }

  function cpuFoul(s) {
    if (s.strikes < 2) s.strikes++;
    s.cpuPitch = null;
    s.hitBall = makeHitBall({
      dur: 0.75,
      spray: (Math.random() < 0.5 ? -1 : 1) * randRange(1.2, 1.5),
      peakZ: randRange(0.25, 0.55),
      dist: Math.round(randRange(70, 175)),
      isHR: false,
      isOut: false,
      isFoul: true,
      barreled: false
    });
    emit(s, { type: "contact", quality: "foul", adv: 0, runs: 0, isOut: false, isFoul: true, strikeout: false, team: 1 });
    say(s, "CPU FOUL — strike " + s.strikes, 1.20);
    s.phase = "result";
    s.resultT = 1.20;
  }

  function resolveCpuHR(s, opts) {
    const barreled = Boolean(opts && opts.barreled);
    s.strikes = 0;
    s.balls = 0;
    s.hbpConsecutive = 0;
    s.cpuPitch = null;
    s.stats.cpuHits++;
    s.stats.cpuHrs++;
    const runs = advanceRuns(s, 1, 4);
    recordInningRuns(s, 1, runs);
    const exitVelo = Math.round(barreled ? randRange(108, 117) : randRange(99, 107));
    const launchAngle = Math.round(barreled ? randRange(26, 35) : randRange(24, 34));
    const dist = Math.round(barreled ? randRange(415, 476) : randRange(380, 445));
    s.hitBall = makeHitBall({
      dur: barreled ? 2.55 : 1.85,
      spray: randRange(-0.8, 0.8),
      peakZ: barreled ? randRange(0.70, 0.96) : randRange(0.62, 0.88),
      dist,
      isHR: true,
      isOut: false,
      isFoul: false,
      barreled,
      fromCpu: true,
      trajectory: "moonshot",
      trackCam: barreled,
      adv: 4,
      exitVelo,
      launchAngle
    });
    s.lastResult = {
      quality: barreled ? "barreled" : "perfect",
      adv: 4,
      runs,
      exitVelo,
      launchAngle,
      distance: dist,
      barreled,
      batFlip: false,
      isOut: false,
      isFoul: false,
      strikeout: false,
      fromCpu: true
    };
    if (barreled) {
      emit(s, {
        type: "contact",
        quality: "barreled",
        barreled: true,
        adv: 4,
        runs,
        exitVelo,
        launchAngle,
        distance: dist,
        isOut: false,
        isFoul: false,
        strikeout: false,
        fromCpu: true,
        team: 1
      });
    }
    emit(s, { type: "field_start", isHR: true });
    emit(s, { type: "field_result", outcome: "hr", outs: s.outs[1], runs });
    const resDur = barreled ? 2.65 : 1.85;
    say(
      s,
      barreled
        ? ("BARRELED! CPU HOME RUN!" + (runs > 1 ? " " + runs + " RUNS!" : ""))
        : ("CPU HOME RUN! " + runs + " RUN" + (runs > 1 ? "S" : "") + "!"),
      resDur
    );
    s.phase = "result";
    s.resultT = resDur;
    checkWalkOff(s);
  }

  function resolveCpuBarreledGapper(s, forcedAdv) {
    const adv = (forcedAdv === 2 || forcedAdv === 3) ? forcedAdv : (Math.random() < 0.30 ? 3 : 2);
    s.strikes = 0;
    s.balls = 0;
    s.hbpConsecutive = 0;
    s.cpuPitch = null;
    s.stats.cpuHits++;
    const runs = advanceRuns(s, 1, adv);
    if (runs > 0) recordInningRuns(s, 1, runs);
    const exitVelo = Math.round(randRange(106, 114));
    const launchAngle = Math.round(randRange(14, 24));
    const dist = Math.round(adv === 3 ? randRange(340, 385) : randRange(305, 355));
    const spray = (Math.random() < 0.5 ? -1 : 1) * randRange(0.32, 0.84);
    s.hitBall = makeHitBall({
      dur: 2.00,
      spray,
      peakZ: randRange(0.28, 0.44),
      dist,
      isHR: false,
      isOut: false,
      isFoul: false,
      barreled: true,
      fromCpu: true,
      trajectory: "gap_liner",
      trackCam: true,
      adv,
      exitVelo,
      launchAngle
    });
    s.lastResult = {
      quality: "barreled",
      adv,
      runs,
      exitVelo,
      launchAngle,
      distance: dist,
      barreled: true,
      batFlip: false,
      isOut: false,
      isFoul: false,
      strikeout: false,
      fromCpu: true
    };
    emit(s, {
      type: "contact",
      quality: "barreled",
      barreled: true,
      adv,
      runs,
      exitVelo,
      launchAngle,
      distance: dist,
      isOut: false,
      isFoul: false,
      strikeout: false,
      fromCpu: true,
      team: 1
    });
    say(
      s,
      "BARRELED! RIPPED INTO THE GAP!" + (runs ? " " + runs + " RUN" + (runs > 1 ? "S" : "") + "!" : ""),
      2.15
    );
    s.phase = "result";
    s.resultT = 2.15;
    checkWalkOff(s);
  }

  function startFieldPlay(s, contactKind, opts) {
    opts = opts || {};
    const uncatchable = Boolean(opts.uncatchable);
    const kind = uncatchable ? "lineDrive"
               : contactKind === "flyBall" ? "flyBall"
               : contactKind === "lineDrive" ? "lineDrive"
               : "grounder";
    const isGrounder = kind === "grounder";
    const isFly = kind === "flyBall" || kind === "lineDrive";
    const batTeam = batterTeam(s);
    const park = s.ballpark || { windX: 0, turfMul: 1.0 };
    const windX = Number.isFinite(park.windX) ? park.windX : 0;
    const turfMul = Number.isFinite(park.turfMul) && park.turfMul > 0 ? park.turfMul : 1.0;

    // Clear stale contact result so fieldPlay never displays a leftover BARRELED badge
    s.lastResult = null;
    s.defPlay = null;

    let landX, landY, peakZ, flightDur, runnerSpeed;
    if (uncatchable) {
      // Deep screaming gapper to the warning track
      landX = clamp(randRange(165, 795) + windX * 140, 150, 810);
      landY = wallYAt(landX) + 10;
      peakZ = 48;
      flightDur = 0.62;
      runnerSpeed = 0.34;
    } else if (isGrounder) {
      landX = randRange(265, 695);
      landY = randRange(296, 408);
      peakZ = 16;
      flightDur = 1.32 / turfMul;
      runnerSpeed = 0.27;
    } else if (kind === "lineDrive") {
      landX = clamp(randRange(180, 780) + windX * 140, 155, 805);
      const minY = wallYAt(landX) + 18;
      landY = randRange(Math.max(minY, 225), 320);
      peakZ = 62;
      flightDur = 1.55;
      runnerSpeed = 0.30;
    } else {
      landX = clamp(randRange(150, 810) + windX * 160, 140, 820);
      const minY = wallYAt(landX) + 12;
      landY = randRange(minY, Math.max(minY + 40, 268));
      peakZ = 195;
      flightDur = 2.45;
      runnerSpeed = 0.31;
    }

    const coords = D.fielding.fielderCoords;
    let bestIdx = 0;
    let bestDist = Infinity;
    for (let i = 0; i < coords.length; i++) {
      const d = Math.hypot(coords[i].x - landX, coords[i].y - landY);
      if (d < bestDist) {
        bestDist = d;
        bestIdx = i;
      }
    }
    const fc = coords[bestIdx];
    const homeCoord = D.fielding.baseCoords[3] || [480, 500];

    const doublePlayPossible = !uncatchable && isGrounder && s.bases[batTeam][0] && s.outs[batTeam] < 2;
    const sacFlyPossible = !uncatchable && isFly && landY < 285 && s.bases[batTeam][2] && s.outs[batTeam] < 2;
    const throwTargetBase = uncatchable
      ? (s.bases[batTeam][1] || s.bases[batTeam][2] ? 3 : 2)
      : (doublePlayPossible ? 2 : (s.bases[batTeam][2] ? 4 : 1));
    const targetCoord = D.fielding.baseCoords[throwTargetBase - 1] || D.fielding.baseCoords[0];

    s.fieldPlay = {
      contactKind: kind,
      isGrounder,
      isFly,
      uncatchable,
      turfMul,
      batTeam,
      stage: "chase",               // "chase" | "throw" | "throwFlight"
      t: 0,
      flightDur,
      startX: homeCoord[0],
      startY: homeCoord[1],
      landX,
      landY,
      bx: homeCoord[0],
      by: homeCoord[1],
      bz: 0,
      peakZ,
      bounced: false,
      caughtOnFly: false,
      fielded: false,
      fielderIdx: bestIdx,
      role: fc.role,
      fx: fc.x,
      fy: fc.y,
      diveT: 0,
      diveVx: 0,
      diveVy: 0,
      doublePlayPossible,
      sacFlyPossible,
      throwTargetBase,
      throwCharging: false,
      throwCharge: 0,
      throwWaitT: 0,
      throwQuality: null,
      throwFromX: fc.x,
      throwFromY: fc.y,
      throwToX: targetCoord[0],
      throwToY: targetCoord[1],
      throwT: 0,
      throwDur: 0.50,
      runnerProgress: 0,
      runnerSpeed
    };
    s.phase = "fieldPlay";
    emit(s, {
      type: "field_start",
      isHR: false,
      contactKind: kind,
      landX,
      landY,
      role: fc.role,
      batTeam,
      uncatchable
    });
    say(
      s,
      uncatchable ? "DEEP INTO THE GAP! CHASE IT DOWN!"
        : isGrounder ? "GROUNDER — FIELD IT!"
        : isFly ? "TRACK IT DOWN!"
        : "LINE DRIVE!",
      1.2
    );
  }

  function resolveCpuPitchFlight(s) {
    const cp = s.cpuPitch;
    if (!cp) { s.phase = "idle"; return; }

    s.lastPitchDot = {
      x: cp.finalX,
      y: cp.finalY,
      isStrike: cp.isStrike,
      swung: false,
      pciX: 0,
      pciY: 0,
      t: 2.0
    };

    // Hit-By-Pitch detection (CPU batter stands on right side of plate)
    const hbpZoneX = (D.brawl && D.brawl.hbpZoneX) || 1.24;
    const isHbp = (cp.finalX >= hbpZoneX && Math.abs(cp.finalY) <= 1.15);
    if (isHbp) {
      s.cpuPitch = null;
      s.hbpCount++;
      s.hbpConsecutive++;
      s.stats.hbps++;
      emit(s, { type: "hbp", warned: s.hbpWarned, count: s.hbpCount });

      if (!s.hbpWarned) {
        s.hbpWarned = true;
        const runs = advanceWalk(s, 1);
        if (runs > 0) recordInningRuns(s, 1, runs);
        s.balls = 0;
        s.strikes = 0;
        emit(s, { type: "umpire_warning" });
        emitHeckle(s, "hbp", "crowd");
        say(s, "HIT BY PITCH — UMPIRE WARNING!", 1.8);
        s.phase = "result";
        s.resultT = 1.8;
        checkWalkOff(s);
        return;
      }

      // 2nd HBP while warned -> CHARGE THE MOUND!
      s.hbpConsecutive = 0;
      s.balls = 0;
      s.strikes = 0;
      const pitcher = getCurrentPitcher(s);
      s.phase = "brawl";
      s.brawl = {
        youHp: D.brawl.youMaxHp,
        cpuHp: D.brawl.cpuMaxHp,
        youX: -0.32,
        cpuX: 0.32,
        youDuck: false,
        cpuDuck: false,
        youPunchT: 0,
        youPunchHand: "L",
        youCd: 0,
        cpuWindupT: 0,
        cpuPunchT: 0,
        cpuAttackCd: 1.1,
        counterWindowT: 0,
        youStunT: 0,
        cpuStunT: 0,
        t: 0,
        maxDur: D.brawl.maxDur,
        lastHitText: "",
        lastHitT: 0,
        pitcherName: pitcher.name
      };
      emit(s, { type: "brawl_start", pitcherName: pitcher.name });
      emitHeckle(s, "brawl", "crowd");
      say(s, "CHARGING THE MOUND!!", 1.4);
      return;
    }

    const skillDelta = (Number.isFinite(s.cpuSkill) ? s.cpuSkill : 0.55) - 0.55;

    if (!cp.isStrike) {
      let chaseProb = (s.strikes === 2 ? D.pitching.cpuTwoStrikeChaseRate : D.pitching.cpuChaseRate) - skillDelta * 0.28;
      const maxCoord = Math.max(Math.abs(cp.finalX), Math.abs(cp.finalY));
      if (maxCoord < 1.28) chaseProb = clamp(chaseProb + 0.14, 0.04, 0.85);
      else if (maxCoord > 1.45) chaseProb = clamp(chaseProb - 0.18, 0.04, 0.85);
      else chaseProb = clamp(chaseProb, 0.04, 0.85);

      if (Math.random() >= chaseProb) {
        // CPU takes the ball
        s.balls++;
        s.cpuPitch = null;
        if (s.balls >= 4) {
          const runs = advanceWalk(s, 1);
          if (runs > 0) recordInningRuns(s, 1, runs);
          s.balls = 0;
          s.strikes = 0;
          s.hbpConsecutive = 0;
          emit(s, { type: "ball", balls: 4, walk: true, team: 1 });
          emit(s, { type: "walk", runs, team: 1 });
          say(s, "CPU WALK" + (runs ? " — " + runs + " RUN!" : ""), 1.55);
          s.phase = "result";
          s.resultT = 1.55;
          checkWalkOff(s);
        } else {
          emit(s, { type: "ball", balls: s.balls, walk: false, team: 1 });
          say(s, "BALL " + s.balls, 1.20);
          s.phase = "result";
          s.resultT = 1.20;
        }
        return;
      }

      // CPU chases out of the zone!
      cp.cpuSwung = true;
      cp.cpuSwingT = cp.dur;
      s.lastPitchDot.swung = true;
      const r = Math.random();
      if (r < 0.65) {
        cpuStrike(s, true);
      } else if (r < 0.90) {
        cpuFoul(s);
      } else {
        s.strikes = 0;
        s.balls = 0;
        s.hbpConsecutive = 0;
        s.cpuPitch = null;
        startFieldPlay(s, "grounder");
      }
      return;
    }

    // Pitch is a strike
    const swingProb = s.strikes === 2 ? 0.94 : 0.78;
    if (Math.random() >= swingProb) {
      cpuStrike(s, false);
      return;
    }

    cp.cpuSwung = true;
    cp.cpuSwingT = cp.dur;
    s.lastPitchDot.swung = true;
    const r = Math.random();

    let whiffCut, foulCut, bipCut;
    if (cp.accuracy === "dot") {
      whiffCut = clamp(0.46 - skillDelta * 0.16, 0.28, 0.58);
      foulCut = clamp(0.70 - skillDelta * 0.10, 0.54, 0.80);
      bipCut = clamp(0.98 - skillDelta * 0.04, 0.92, 0.99);
    } else if (cp.accuracy === "good") {
      whiffCut = clamp(0.26 - skillDelta * 0.16, 0.12, 0.40);
      foulCut = clamp(0.50 - skillDelta * 0.10, 0.36, 0.64);
      bipCut = clamp(0.95 - skillDelta * 0.08, 0.86, 0.98);
    } else {
      whiffCut = clamp(0.12 - skillDelta * 0.12, 0.05, 0.24);
      foulCut = clamp(0.30 - skillDelta * 0.10, 0.18, 0.44);
      bipCut = clamp(0.84 - skillDelta * 0.10, 0.72, 0.92);
    }

    const isMeatball = Math.abs(cp.finalX) <= 0.45 && Math.abs(cp.finalY) <= 0.45;
    const isMistakePitch = cp.accuracy === "wild" || (cp.accuracy === "good" && isMeatball);

    if (r < whiffCut) {
      cpuStrike(s, true);
    } else if (r < foulCut) {
      cpuFoul(s);
    } else if (r < bipCut) {
      s.strikes = 0;
      s.balls = 0;
      s.hbpConsecutive = 0;
      const acc = cp.accuracy;
      s.cpuPitch = null;
      const barreledGapper = (acc === "wild" && Math.random() < (isMeatball ? 0.45 : 0.28)) ||
                             (acc === "good" && isMeatball && Math.random() < 0.12);
      if (barreledGapper) {
        resolveCpuBarreledGapper(s);
      } else {
        const cr = Math.random();
        let kind;
        if (acc === "dot") kind = cr < 0.55 ? "grounder" : cr < 0.90 ? "flyBall" : "lineDrive";
        else if (acc === "good") kind = cr < 0.40 ? "grounder" : cr < 0.75 ? "flyBall" : "lineDrive";
        else kind = cr < 0.30 ? "grounder" : cr < 0.60 ? "flyBall" : "lineDrive";
        startFieldPlay(s, kind);
      }
    } else {
      resolveCpuHR(s, { barreled: isMistakePitch });
    }
  }

  function stepFieldPlay(s, input, dt, swingEdge, holdNow) {
    const fp = s.fieldPlay;
    if (!fp) { s.phase = "idle"; return; }
    const batTeam = typeof fp.batTeam === "number" ? fp.batTeam : batterTeam(s);
    const fieldTeam = 1 - batTeam;
    const batLabel = s.isMultiplayer ? ((s.teamNames && s.teamNames[batTeam]) || (batTeam === 0 ? "P1" : "P2")).toUpperCase() : "CPU";
    const turfMul = Number.isFinite(fp.turfMul) && fp.turfMul > 0 ? fp.turfMul : 1.0;

    if (fp.stage === "chase") {
      fp.t += dt;
      fp.runnerProgress += dt * fp.runnerSpeed;

      // Update ball 3D trajectory
      const flyWindowEnd = (fp.isFly && !fp.uncatchable) ? fp.flightDur * 1.08 : fp.flightDur;
      if (fp.t < fp.flightDur) {
        const u = clamp(fp.t / fp.flightDur, 0, 1);
        fp.bx = fp.startX + (fp.landX - fp.startX) * u;
        fp.by = fp.startY + (fp.landY - fp.startY) * u;
        fp.bz = fp.peakZ * 4 * u * (1 - u);
      } else if (fp.isFly && !fp.uncatchable && !fp.bounced && fp.t <= flyWindowEnd) {
        fp.bx = fp.landX;
        fp.by = fp.landY;
        fp.bz = 0;
      } else {
        fp.bounced = true;
        const after = Math.max(0, fp.t - flyWindowEnd);
        const dx = fp.landX - fp.startX;
        const dy = fp.landY - fp.startY;
        const len = Math.hypot(dx, dy) || 1;
        const roll = (22 * turfMul) * (1 - Math.exp(-after * 2.6));
        fp.bx = clamp(fp.landX + (dx / len) * roll, 70, 890);
        fp.by = clamp(fp.landY + (dy / len) * roll, wallYAt(fp.bx) + 6, 465);
        fp.bz = Math.max(0, 12 * Math.abs(Math.sin(after * 9)) * Math.exp(-after * 3.5));
      }

      const moveSpeed = D.fielding.fielderSpeed || D.fielding.moveSpeed || 238;

      // Steer fielder or advance active dive (clamped inside curved ballpark wall)
      if (fp.diveT > 0) {
        fp.diveT = Math.max(0, fp.diveT - dt);
        fp.fx = clamp(fp.fx + fp.diveVx * dt, 70, 890);
        fp.fy = clamp(fp.fy + fp.diveVy * dt, wallYAt(fp.fx) + 8, 465);
      } else {
        const hasMouse = typeof input.fieldX === "number" && Number.isFinite(input.fieldX) &&
                         typeof input.fieldY === "number" && Number.isFinite(input.fieldY);
        const tx = hasMouse ? clamp(input.fieldX, 70, 890) : (fp.bounced ? fp.bx : fp.landX);
        const rawTy = hasMouse ? input.fieldY : (fp.bounced ? fp.by : fp.landY);
        const ty = clamp(rawTy, wallYAt(tx) + 8, 465);
        const speed = hasMouse ? moveSpeed : moveSpeed * 0.72;
        const dx = tx - fp.fx;
        const dy = ty - fp.fy;
        const dist = Math.hypot(dx, dy);
        if (dist > 0.5) {
          const stepDist = Math.min(dist, speed * dt);
          fp.fx = clamp(fp.fx + (dx / dist) * stepDist, 70, 890);
          fp.fy = clamp(fp.fy + (dy / dist) * stepDist, wallYAt(fp.fx) + 8, 465);
        }

        // Launch diving lunge on swingEdge
        if (swingEdge && fp.diveT <= 0) {
          const bx = fp.bounced ? fp.bx : fp.landX;
          const by = fp.bounced ? fp.by : fp.landY;
          const ldx = bx - fp.fx;
          const ldy = by - fp.fy;
          const ld = Math.hypot(ldx, ldy) || 1;
          const diveSpeed = moveSpeed + D.fielding.diveImpulse;
          fp.diveVx = (ldx / ld) * diveSpeed;
          fp.diveVy = (ldy / ld) * diveSpeed;
          fp.diveT = D.fielding.diveDur;
          emit(s, { type: "dive", role: fp.role, x: fp.fx, y: fp.fy });
        }
      }

      const reach = fp.diveT > 0 ? D.fielding.diveRadius : D.fielding.catchRadius;

      // Fly ball / line drive catch check in landing window (FORBIDDEN when uncatchable/barreled!)
      if (fp.isFly && !fp.bounced && !fp.uncatchable && fp.t >= fp.flightDur * 0.88 && fp.t <= flyWindowEnd) {
        const distToLand = Math.hypot(fp.fx - fp.landX, fp.fy - fp.landY);
        if (distToLand <= reach) {
          fp.caughtOnFly = true;
          fp.bx = fp.fx;
          fp.by = fp.fy;
          fp.bz = 0;
          const wasDive = fp.diveT > 0;
          if (wasDive) {
            if (fieldTeam === 0) s.stats.divingCatches++;
            emitHeckle(s, "dive", "crowd");
          }

          if (fp.sacFlyPossible) {
            fp.fielded = true;
            fp.stage = "throw";
            fp.throwTargetBase = 4;
            fp.throwToX = D.fielding.baseCoords[3][0];
            fp.throwToY = D.fielding.baseCoords[3][1];
            fp.throwCharging = false;
            fp.throwCharge = 0;
            fp.throwWaitT = 0;
            fp.runnerProgress = 0.25;
            emit(s, { type: "field_catch", diving: wasDive, sacFlyTag: true });
            say(s, (wasDive ? "DIVING CATCH! " : "CAUGHT! ") + "RUNNER TAGGING — THROW HOME!", 1.3);
            return;
          }

          s.outs[batTeam]++;
          s.fieldPlay = null;
          emit(s, { type: "field_result", outcome: "out", diving: wasDive, outs: s.outs[batTeam], runs: 0, batTeam });
          if (!wasDive && Math.random() < 0.35) emitHeckle(s, "cpuOut", "crowd");
          say(s, wasDive ? "DIVING CATCH — WEB GEM! " + s.outs[batTeam] + "/3" : "CAUGHT IT — OUT! " + s.outs[batTeam] + "/3", 1.35);
          s.phase = "result";
          s.resultT = 1.35;
          checkHalfEnd(s);
          return;
        }
      }

      // Grounder or bounced ball pickup check (auto-pickup failsafe at flightDur + 2.2s)
      if (fp.bounced) {
        const distToBall = Math.hypot(fp.fx - fp.bx, fp.fy - fp.by);
        if (distToBall <= reach || fp.t >= fp.flightDur + 2.2) {
          fp.fielded = true;
          fp.fx = fp.bx;
          fp.fy = fp.by;
          fp.bz = 0;
          fp.stage = "throw";
          fp.throwCharging = false;
          fp.throwCharge = 0;
          fp.throwWaitT = 0;
          const bc = D.fielding.baseCoords[fp.throwTargetBase - 1] || D.fielding.baseCoords[0];
          fp.throwToX = bc[0];
          fp.throwToY = bc[1];
          say(s, fp.uncatchable ? "OFF THE WALL! HOLD SPACE TO THROW IN!" : "FIELDED! HOLD SPACE TO THROW!", 1.2);
        }
      }
      return;
    }

    if (fp.stage === "throw") {
      if (input.throwBase === 1 || input.throwBase === 2 || input.throwBase === 3 || input.throwBase === 4) {
        fp.throwTargetBase = input.throwBase;
        const bc = D.fielding.baseCoords[fp.throwTargetBase - 1];
        fp.throwToX = bc[0];
        fp.throwToY = bc[1];
      }

      fp.runnerProgress += dt * fp.runnerSpeed;
      fp.throwWaitT += dt;

      if (holdNow) {
        fp.throwCharging = true;
        fp.throwCharge = Math.min(1.0, fp.throwCharge + dt * D.fielding.throwChargeRate);
      }

      const releaseByHold = fp.throwCharging && !holdNow;
      const releaseByOvercharge = fp.throwCharge >= 1.0;
      const releaseByQuickTap = swingEdge && !holdNow && !fp.throwCharging;
      const throwWaitLimit = D.fielding.throwWaitTimeout || D.fielding.throwTimeout || 2.35;
      const releaseByTimeout = fp.throwWaitT >= throwWaitLimit;

      if (releaseByHold || releaseByOvercharge || releaseByQuickTap || releaseByTimeout) {
        let quality;
        if (releaseByQuickTap || (releaseByTimeout && !fp.throwCharging)) {
          quality = "good";
        } else if (fp.throwCharge >= D.fielding.throwOvercharge) {
          quality = "errant";
        } else if (fp.throwCharge >= D.fielding.throwSweetLo && fp.throwCharge <= D.fielding.throwSweetHi) {
          quality = "laser";
        } else {
          quality = "good";
        }

        fp.throwQuality = quality;
        fp.throwDur = quality === "laser" ? 0.36 : quality === "errant" ? 0.72 : 0.50;
        fp.throwFromX = fp.fx;
        fp.throwFromY = fp.fy;
        const bc = D.fielding.baseCoords[fp.throwTargetBase - 1] || D.fielding.baseCoords[0];
        fp.throwToX = bc[0];
        fp.throwToY = bc[1];
        fp.throwT = 0;
        fp.stage = "throwFlight";
        emit(s, { type: "throw_release", quality, targetBase: fp.throwTargetBase, charge: fp.throwCharge });
      }
      return;
    }

    if (fp.stage === "throwFlight") {
      fp.throwT += dt;
      fp.runnerProgress += dt * fp.runnerSpeed;
      const u = clamp(fp.throwT / fp.throwDur, 0, 1);
      fp.bx = fp.throwFromX + (fp.throwToX - fp.throwFromX) * u;
      fp.by = fp.throwFromY + (fp.throwToY - fp.throwFromY) * u;
      const arcZ = fp.throwQuality === "laser" ? 18 : fp.throwQuality === "errant" ? 75 : 36;
      fp.bz = arcZ * 4 * u * (1 - u);

      if (fp.throwT >= fp.throwDur) {
        // Photo-finish resolution!
        if (fp.caughtOnFly && fp.sacFlyPossible) {
          s.bases[batTeam][2] = false;
          if (fp.throwQuality === "laser") {
            s.outs[batTeam] = Math.min(3, s.outs[batTeam] + 2);
            if (fieldTeam === 0) s.stats.doublePlays++;
            s.fieldPlay = null;
            emit(s, { type: "double_play", team: fieldTeam, atHome: true });
            emit(s, { type: "field_result", outcome: "out", outs: s.outs[batTeam], runs: 0, doublePlay: true, batTeam });
            emitHeckle(s, "dp", "crowd");
            say(s, "LASER HOME — DOUBLE PLAY! " + s.outs[batTeam] + "/3", 1.5);
            s.phase = "result";
            s.resultT = 1.5;
            checkHalfEnd(s);
          } else {
            s.outs[batTeam]++;
            s.score[batTeam]++;
            recordInningRuns(s, batTeam, 1);
            spawnRunner(s, batTeam, 3, 4);
            s.fieldPlay = null;
            emit(s, { type: "field_result", outcome: "sac_fly", outs: s.outs[batTeam], runs: 1, batTeam });
            say(s, "SAC FLY! " + batLabel + " SCORES 1 — out " + s.outs[batTeam] + "/3", 1.4);
            s.phase = "result";
            s.resultT = 1.4;
            if (!(batTeam === 1 && checkWalkOff(s))) checkHalfEnd(s);
          }
          return;
        }

        // Deep uncatchable wall ball: NEVER an out — throw holds batter to 2B vs 3B (never labeled BARRELED after fielding!)
        if (fp.uncatchable) {
          const adv = (fp.throwQuality === "errant" || fp.runnerProgress >= 1.15) ? 3 : 2;
          const runs = advanceRuns(s, batTeam, adv, { batterAlreadyAtFirst: true });
          if (!s.isMultiplayer && batTeam === 1) s.stats.cpuHits++;
          if (runs > 0) recordInningRuns(s, batTeam, runs);
          s.fieldPlay = null;
          emit(s, {
            type: "field_result",
            outcome: "hit",
            adv,
            outs: s.outs[batTeam],
            runs,
            batTeam,
            uncatchable: true
          });
          say(
            s,
            "OFF THE WALL! " + batLabel + (adv === 3 ? " TRIPLE" : " DOUBLE") + (runs ? " — " + runs + " RUN!" : ""),
            1.45
          );
          s.phase = "result";
          s.resultT = 1.45;
          if (batTeam === 1) checkWalkOff(s);
          return;
        }

        if (fp.throwQuality === "errant") {
          const runs = advanceRuns(s, batTeam, 2, { batterAlreadyAtFirst: true });
          if (!s.isMultiplayer && batTeam === 1) s.stats.cpuHits++;
          if (runs > 0) recordInningRuns(s, batTeam, runs);
          s.fieldPlay = null;
          emit(s, { type: "field_result", outcome: "error", outs: s.outs[batTeam], runs, batTeam });
          say(s, "THROWING ERROR! " + batLabel + " +2 BASES" + (runs ? " — " + runs + " RUN!" : ""), 1.45);
          s.phase = "result";
          s.resultT = 1.45;
          if (batTeam === 1) checkWalkOff(s);
          return;
        }

        const outCutoff = fp.throwQuality === "laser" ? 1.18 : 0.96;
        if (fp.runnerProgress < outCutoff) {
          if (fp.doublePlayPossible && fp.throwQuality === "laser") {
            s.bases[batTeam][0] = false;
            s.outs[batTeam] = Math.min(3, s.outs[batTeam] + 2);
            if (fieldTeam === 0) s.stats.doublePlays++;
            s.fieldPlay = null;
            emit(s, { type: "double_play", team: fieldTeam });
            emit(s, { type: "field_result", outcome: "out", outs: s.outs[batTeam], runs: 0, doublePlay: true, batTeam });
            emitHeckle(s, "dp", "crowd");
            say(s, "DOUBLE PLAY! " + s.outs[batTeam] + "/3", 1.45);
            s.phase = "result";
            s.resultT = 1.45;
            checkHalfEnd(s);
          } else {
            s.outs[batTeam]++;
            s.fieldPlay = null;
            emit(s, { type: "field_result", outcome: "out", outs: s.outs[batTeam], runs: 0, batTeam });
            if (Math.random() < 0.30) emitHeckle(s, "cpuOut", "crowd");
            say(s, (fp.throwQuality === "laser" ? "LASER THROW — OUT! " : "THROWN OUT! ") + s.outs[batTeam] + "/3", 1.3);
            s.phase = "result";
            s.resultT = 1.3;
            checkHalfEnd(s);
          }
          return;
        }

        // Batter beats the throw!
        const adv = fp.bounced && fp.landY < 275 ? 2 : 1;
        const runs = advanceRuns(s, batTeam, adv, { batterAlreadyAtFirst: true });
        if (!s.isMultiplayer && batTeam === 1) s.stats.cpuHits++;
        if (runs > 0) recordInningRuns(s, batTeam, runs);
        s.fieldPlay = null;
        emit(s, { type: "field_result", outcome: "hit", adv, outs: s.outs[batTeam], runs, batTeam });
        say(s, batLabel + (adv === 2 ? " DOUBLE" : " SINGLE") + (runs ? " — " + runs + " RUN!" : ""), 1.35);
        s.phase = "result";
        s.resultT = 1.35;
        if (batTeam === 1) checkWalkOff(s);
      }
    }
  }

  /* --- Phase 3: "Charge the Mound" 1v1 Brawl & Between-Inning Dugout Games --- */

  function stepBrawl(s, input, dt, swingEdge, punchLEdge, punchREdge) {
    const b = s.brawl;
    if (!b) { s.phase = "idle"; return; }

    b.t += dt;
    if (b.youPunchT > 0) b.youPunchT = Math.max(0, b.youPunchT - dt);
    if (b.youCd > 0) b.youCd = Math.max(0, b.youCd - dt);
    if (b.cpuPunchT > 0) b.cpuPunchT = Math.max(0, b.cpuPunchT - dt);
    if (b.counterWindowT > 0) b.counterWindowT = Math.max(0, b.counterWindowT - dt);
    if (b.youStunT > 0) b.youStunT = Math.max(0, b.youStunT - dt);
    if (b.cpuStunT > 0) b.cpuStunT = Math.max(0, b.cpuStunT - dt);
    if (b.lastHitT > 0) b.lastHitT = Math.max(0, b.lastHitT - dt);

    const moveX = typeof input.moveX === "number" && Number.isFinite(input.moveX)
      ? clamp(input.moveX, -1, 1)
      : 0;
    if (b.youStunT <= 0) {
      b.youX = clamp(b.youX + moveX * 1.4 * dt, -0.78, 0.15);
    }
    b.youDuck = Boolean(input.duck) && b.youPunchT <= 0 && b.youStunT <= 0;

    // Player punch input (LMB/J/Space = jab, RMB/K = heavy hook)
    const wantR = Boolean(punchREdge);
    const wantL = Boolean(punchLEdge) || (Boolean(swingEdge) && !wantR);
    if ((wantL || wantR) && b.youCd <= 0 && b.youStunT <= 0) {
      const hand = wantR ? "R" : "L";
      b.youPunchHand = hand;
      b.youPunchT = hand === "R" ? 0.24 : 0.18;
      b.youCd = hand === "R" ? D.brawl.punchCooldown * 1.25 : D.brawl.punchCooldown;
      b.youDuck = false;
      emit(s, { type: "brawl_swing", hand });

      if (b.cpuX - b.youX < 0.78) {
        const baseDmg = hand === "R" ? D.brawl.hookDmg : D.brawl.jabDmg;
        const isCounter = b.counterWindowT > 0;
        const dmg = Math.round(baseDmg * (isCounter ? D.brawl.counterMul : 1));
        b.cpuHp = Math.max(0, b.cpuHp - dmg);
        b.cpuStunT = isCounter ? 0.45 : 0.25;
        b.cpuWindupT = 0;
        b.counterWindowT = 0;
        b.lastHitText = isCounter ? "COUNTER KO BLAST!" : (hand === "R" ? "HEAVY HOOK!" : "JAB!");
        b.lastHitT = 0.6;
        emit(s, { type: "brawl_hit", target: "cpu", counter: isCounter, dmg, hand });
      }
    }

    // CPU boxer AI
    if (b.cpuHp > 0) {
      const desiredCpuX = clamp(b.youX + 0.42, -0.15, 0.78);
      if (b.cpuStunT <= 0) {
        const dx = desiredCpuX - b.cpuX;
        const stepX = Math.min(Math.abs(dx), 0.95 * dt);
        b.cpuX = clamp(b.cpuX + Math.sign(dx) * stepX, -0.15, 0.78);
      }

      if (b.cpuStunT <= 0) {
        if (b.cpuWindupT > 0) {
          b.cpuWindupT -= dt;
          if (b.cpuWindupT <= 0) {
            b.cpuWindupT = 0;
            b.cpuPunchT = 0.22;
            b.cpuAttackCd = randRange(0.95, 1.45);
            if (b.youDuck) {
              b.counterWindowT = 0.65;
              b.lastHitText = "DODGED! COUNTER!";
              b.lastHitT = 0.65;
              emit(s, { type: "brawl_dodge" });
            } else if (b.cpuX - b.youX < 0.65) {
              b.youHp = Math.max(0, b.youHp - D.brawl.cpuDmg);
              b.youStunT = D.brawl.stunDur;
              b.lastHitText = "ROCKED! -" + D.brawl.cpuDmg;
              b.lastHitT = 0.55;
              emit(s, { type: "brawl_hit", target: "you", counter: false, dmg: D.brawl.cpuDmg });
            }
          }
        } else {
          b.cpuAttackCd -= dt;
          if (b.cpuAttackCd <= 0 && b.cpuX - b.youX < 0.72) {
            b.cpuWindupT = 0.48;
          }
        }
      }
    }

    // Check brawl resolution
    if (b.cpuHp <= 0 || b.youHp <= 0 || b.t >= b.maxDur || input.skip) {
      const youWon = b.cpuHp <= 0 || ((b.t >= b.maxDur || input.skip) && b.youHp >= b.cpuHp);
      emit(s, { type: "brawl_end", winner: youWon ? "you" : "cpu", youHp: b.youHp, cpuHp: b.cpuHp });

      if (youWon) {
        s.stats.brawlsWon++;
        s.outs[1]++;
        s.strikes = 0;
        s.balls = 0;
        s.pitcherStamina = Math.min(1.0, s.pitcherStamina + 0.15);
        say(s, "BRAWL WON! CPU BATTER EJECTED — OUT " + s.outs[1] + "/3", 1.9);
        s.brawl = null;
        s.phase = "result";
        s.resultT = 1.9;
        checkCpuHalfEnd(s);
      } else {
        s.stats.brawlsLost++;
        const plen = (s.roster && Array.isArray(s.roster.pitchers) && s.roster.pitchers.length) || 3;
        s.pitcherIdx = (s.pitcherIdx + 1) % plen;
        s.currentPitcher = getCurrentPitcher(s);
        s.pitcherStamina = 1.0;
        const runs = advanceWalk(s, 1);
        if (runs > 0) recordInningRuns(s, 1, runs);
        s.strikes = 0;
        s.balls = 0;
        say(s, "KO'D! NEW PITCHER: " + s.currentPitcher.name.toUpperCase(), 2.0);
        s.brawl = null;
        s.phase = "result";
        s.resultT = 2.0;
        checkWalkOff(s);
      }
    }
  }

  function finishDugoutGame(s, dg) {
    if (dg.reward) {
      s.activeBuff = Object.assign({}, dg.reward);
    }
    if (dg.won) {
      s.stats.dugoutWins++;
    }
    emit(s, { type: "dugout_result", kind: dg.kind, won: Boolean(dg.won), buff: dg.reward || null });
    s.dugoutGame = null;
    s.isNewBatter = true;
    s.batterSetActive = false;
    s.batterSetT = 0;
    s.batterSetProgress = 0;
    s.phase = "idle";
  }

  function stepDugoutGame(s, input, dt, swingEdge, holdNow) {
    const dg = s.dugoutGame;
    if (!dg) { s.phase = "idle"; return; }

    dg.t += dt;

    if (input.skip) {
      finishDugoutGame(s, dg);
      return;
    }

    if (dg.stage === "done") {
      dg.doneT += dt;
      if (dg.doneT >= 1.15) {
        finishDugoutGame(s, dg);
      }
      return;
    }

    // Auto-timeout when idle in ready stage (or hard failsafe at maxDur + 2.5s)
    if ((dg.stage === "ready" && dg.t >= dg.maxDur) || dg.t >= dg.maxDur + 2.5) {
      finishDugoutGame(s, dg);
      return;
    }

    if (dg.kind === "bottle_flip") {
      if (dg.stage === "ready") {
        dg.meter += dg.meterDir * 1.65 * dt;
        if (dg.meter >= 1) { dg.meter = 1; dg.meterDir = -1; }
        else if (dg.meter <= 0) { dg.meter = 0; dg.meterDir = 1; }

        if (swingEdge) {
          dg.stage = "active";
          dg.bottleT = 0;
          dg.won = dg.meter >= dg.sweetLo && dg.meter <= dg.sweetHi;
          dg.reward = dg.won ? Object.assign({}, D.dugout.buffs.barrel_boost) : null;
          emit(s, { type: "dugout_action", kind: "bottle_flip", meter: dg.meter, won: dg.won });
        }
      } else if (dg.stage === "active") {
        dg.bottleT += dt;
        const u = clamp(dg.bottleT / 0.85, 0, 1);
        dg.bottleY = 4 * u * (1 - u);
        dg.bottleRot = dg.won ? u * Math.PI * 2 : u * Math.PI * 2.45;
        if (dg.bottleT >= 0.85) {
          dg.stage = "done";
          dg.doneT = 0;
          if (dg.won) {
            emitHeckle(s, "dugout_win", "dugout");
            say(s, "BOTTLE FLIP LANDED! " + dg.reward.label, 1.3);
          } else {
            say(s, "BOTTLE TIPPED! NO BUFF", 1.1);
          }
        }
      }
      return;
    }

    if (dg.kind === "bubblegum") {
      if (dg.stage === "ready") {
        if (holdNow || swingEdge) {
          dg.stage = "active";
          emit(s, { type: "dugout_action", kind: "bubblegum" });
        }
      }
      if (dg.stage === "active") {
        if (holdNow) {
          dg.bubbleSize += 0.55 * dt;
          if (dg.bubbleSize > 0.97) {
            dg.popped = true;
            dg.won = false;
            dg.reward = null;
            dg.stage = "done";
            dg.doneT = 0;
            emit(s, { type: "dugout_pop", size: dg.bubbleSize });
            emitHeckle(s, "dugout_pop", "dugout");
            say(s, "POPPED! GUM ALL OVER YOUR FACE!", 1.25);
          }
        } else {
          dg.stage = "done";
          dg.doneT = 0;
          if (dg.bubbleSize >= 0.70 && dg.bubbleSize <= 0.97) {
            dg.won = true;
            dg.reward = Object.assign({}, D.dugout.buffs.power_boost);
            emitHeckle(s, "dugout_win", "dugout");
            say(s, "HUGE BUBBLE! " + dg.reward.label, 1.3);
          } else {
            dg.won = false;
            dg.reward = null;
            say(s, "TINY BUBBLE — NO BUFF", 1.1);
          }
        }
      }
      return;
    }

    if (dg.kind === "wheel") {
      if (dg.stage === "ready") {
        dg.wheelAngle = (dg.wheelAngle + 0.35 * dt) % (Math.PI * 2);
        if (swingEdge) {
          dg.stage = "active";
          dg.wheelT = 0;
          dg.wheelSpeed = randRange(12.5, 17.5);
          emit(s, { type: "dugout_action", kind: "wheel" });
        }
      } else if (dg.stage === "active") {
        dg.wheelT += dt;
        const frac = clamp(1 - dg.wheelT / 1.6, 0, 1);
        dg.wheelAngle = (dg.wheelAngle + dg.wheelSpeed * frac * frac * dt) % (Math.PI * 2);
        if (dg.wheelT >= 1.6) {
          const norm = ((dg.wheelAngle % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
          const sliceIdx = Math.floor((norm / (Math.PI * 2)) * dg.wheelSlices.length) % dg.wheelSlices.length;
          const buffId = dg.wheelSlices[sliceIdx];
          const buff = D.dugout.buffs[buffId] || D.dugout.buffs.seeds;
          dg.reward = Object.assign({}, buff);
          dg.won = buff.id !== "seeds";
          dg.stage = "done";
          dg.doneT = 0;
          if (dg.won) emitHeckle(s, "dugout_win", "dugout");
          say(s, "WHEEL PRIZE: " + buff.label + "!", 1.3);
        }
      }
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
    if (s.defPlay) {
      stepDefPlay(s, dt);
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

  function stepCore(s, input, dt) {
    if (s.status !== "playing") return;
    input = input || {};
    s.time += dt;
    if (s.msgT > 0) s.msgT = Math.max(0, s.msgT - dt);
    if (s.lastPitchDot && s.lastPitchDot.t > 0) {
      s.lastPitchDot.t = Math.max(0, s.lastPitchDot.t - dt);
    }

    syncControlMeta(s);

    const isSimul = s.mode === "versus" && s.mpStyle === "simultaneous";
    const p1 = input;
    const p2 = (input.p2 && typeof input.p2 === "object") ? input.p2 : {};

    const swingEdgeP1 = !!(p1.swing) && !s.prevSwing;
    s.prevSwing = !!p1.swing;
    const holdNowP1 = !!(p1.hold);
    s.prevHold = holdNowP1;

    const swingEdgeP2 = !!(p2.swing) && !s.prevSwingP2;
    s.prevSwingP2 = !!p2.swing;
    const holdNowP2 = !!(p2.hold);
    s.prevHoldP2 = holdNowP2;

    const punchLEdge = !!(p1.punchL) && !s.prevPunchL;
    s.prevPunchL = !!p1.punchL;
    const punchREdge = !!(p1.punchR) && !s.prevPunchR;
    s.prevPunchR = !!p1.punchR;

    const batIn = isSimul ? (s.battingTeam === 0 ? p1 : p2) : p1;
    const pitchIn = isSimul ? (s.fieldingTeam === 0 ? p1 : p2) : p1;
    const batSwingEdge = isSimul ? (s.battingTeam === 0 ? swingEdgeP1 : swingEdgeP2) : swingEdgeP1;
    const pitchSwingEdge = isSimul ? (s.fieldingTeam === 0 ? swingEdgeP1 : swingEdgeP2) : swingEdgeP1;
    const pitchHoldNow = isSimul ? (s.fieldingTeam === 0 ? holdNowP1 : holdNowP2) : holdNowP1;

    if (typeof batIn.pciX === "number" && Number.isFinite(batIn.pciX)) {
      s.pciX = clamp(batIn.pciX, -1.5, 1.5);
    }
    if (typeof batIn.pciY === "number" && Number.isFinite(batIn.pciY)) {
      s.pciY = clamp(batIn.pciY, -1.5, 1.5);
    }
    if (batIn.swingType === "contact" || batIn.swingType === "power" || batIn.swingType === "bunt") {
      s.swingType = batIn.swingType;
    }
    if (typeof p1.pitchFilter === "string" && p1.pitchFilter.length > 0) {
      s.pitchFilter = p1.pitchFilter;
    }

    stepAnimations(s, dt);

    // Steal arming during idle or pre-release pitch (or pitchSelect in simultaneous mode)
    if (batIn.steal && canSteal(s) && !s.stealArmed && !s.stealActive) {
      if (s.phase === "idle" || s.phase === "pitchSelect" || (s.phase === "pitch" && s.pitch && !s.pitch.released)) {
        s.stealArmed = true;
      }
    }
    if (s.stealArmed && !canSteal(s)) {
      s.stealArmed = false;
    }

    if (s.phase === "intro") {
      s.introT += dt;
      const wantSkip = s.introT >= 0.5 && (swingEdgeP1 || swingEdgeP2 || Boolean(p1.confirmHandoff) || Boolean(p2.confirmHandoff));
      if (s.introT >= s.introDur || wantSkip) {
        emit(s, { type: "play_ball" });
        say(s, "PLAY BALL!", 1.1);
        s.phase = "idle";
        const setDur = 1.2 * s.batterSetScale;
        s.batterSetDur = setDur;
        s.batterSetT = setDur;
        s.batterSetProgress = setDur > 0 ? 0 : 1;
        s.batterSetActive = setDur > 0;
      }
      return;
    }

    if (s.phase === "handoff") {
      if (swingEdgeP1 || swingEdgeP2 || Boolean(p1.confirmHandoff) || Boolean(p2.confirmHandoff)) {
        s.handoff = null;
        s.isNewBatter = true;
        s.batterSetActive = false;
        s.batterSetT = 0;
        s.batterSetProgress = 0;
        s.phase = "idle";
      }
      return;
    }

    if (s.phase === "brawl") {
      stepBrawl(s, p1, dt, swingEdgeP1, punchLEdge, punchREdge);
      return;
    }

    if (s.phase === "dugoutGame") {
      stepDugoutGame(s, p1, dt, swingEdgeP1, holdNowP1);
      return;
    }

    if (s.phase === "result" || s.phase === "halfEnd") {
      if (s.phase === "result") {
        s.resultT -= dt;
        if (s.resultT <= 0) {
          s.phase = "idle";
          s.lastResult = null;
          s.defPlay = null;
          s.batterSetActive = false;
          s.batterSetT = 0;
          s.batterSetProgress = 0;
        }
      } else {
        s.halfEndT -= dt;
        if (s.halfEndT <= 0) nextHalf(s);
      }
      return;
    }

    if (s.phase === "idle") {
      const isBattingIdle = (s.mode === "bp" || s.mode === "derby") ||
                            (s.mode === "versus" && s.mpStyle === "passAndPlay") ||
                            (!isSimul && s.half === "top");
      if (isBattingIdle) {
        if (s.batterSetT <= 0 && !s.batterSetActive) {
          const dur = nextPitchDelay(s);
          if (dur > 0) {
            s.batterSetActive = true;
            s.batterSetDur = dur;
            s.batterSetT = dur;
            s.batterSetProgress = 0;
          }
        }
        if (s.batterSetT > 0) {
          s.batterSetT = Math.max(0, s.batterSetT - dt);
          s.batterSetProgress = clamp(1 - s.batterSetT / Math.max(0.01, s.batterSetDur), 0, 1);
          if (s.batterSetT > 0) return;
        }
        s.batterSetActive = false;
        s.batterSetProgress = 1;
        s.isNewBatter = false;
        newPitch(s);
      } else {
        enterPitchSelect(s);
      }
      return;
    }

    if (s.phase === "pitch") {
      const p = s.pitch;
      if (!p) { s.phase = "idle"; return; }

      if (batSwingEdge && s.swingT < 0 && (p.t / p.dur) >= p.windupFrac * 0.8) {
        s.swingT = p.t;
        s.swingPciX = s.pciX;
        s.swingPciY = s.pciY;
        if (batIn.swingType === "contact" || batIn.swingType === "power" || batIn.swingType === "bunt") {
          s.swingType = batIn.swingType;
        }
        emit(s, { type: "swing", swingType: s.swingType, team: s.battingTeam });
      }

      p.t += dt;

      if (!p.released && (p.t / p.dur) >= p.windupFrac) {
        p.released = true;
        if (!p.fromHumanPitcher) {
          emit(s, {
            type: "pitch_release",
            pitchType: p.type.label,
            pitchId: p.type.id,
            short: p.type.short,
            mph: p.mph,
            isStrike: p.isStrike
          });
        }
        if (s.stealArmed && canSteal(s)) {
          const t = batterTeam(s);
          const fromBase = (s.bases[t][1] && !s.bases[t][2]) ? 2 : 1;
          const toBase = fromBase + 1;
          const dur = p.dur * (1 - p.windupFrac) + 0.25;
          s.stealActive = { fromBase, toBase, progress: 0, dur, pitchMph: p.mph, pitchId: p.type.id };
          s.stealArmed = false;
          emit(s, { type: "steal_start", fromBase, toBase, team: t });
          spawnRunner(s, t, fromBase, toBase);
        }
      }

      if (s.stealActive) {
        s.stealActive.progress = clamp(s.stealActive.progress + dt / s.stealActive.dur, 0, 1);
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

    if (s.phase === "pitchSelect") {
      if (typeof pitchIn.pitchId === "string" && pitchIn.pitchId.length > 0) {
        for (let i = 0; i < D.pitch.types.length; i++) {
          if (D.pitch.types[i].id === pitchIn.pitchId) {
            s.selectedPitch = pitchIn.pitchId;
            break;
          }
        }
      }
      if (pitchIn.bean && !s.isMultiplayer) {
        s.pitchTargetX = 1.32;
        s.pitchTargetY = -0.1;
        s.pitchTargetMoved = true;
        s.beanIntent = true;
        startPitchFight(s, false);
        return;
      }
      if (typeof pitchIn.aimX === "number" && Number.isFinite(pitchIn.aimX)) {
        s.pitchTargetX = clamp(pitchIn.aimX, -1.35, 1.35);
        s.pitchTargetMoved = true;
      }
      if (typeof pitchIn.aimY === "number" && Number.isFinite(pitchIn.aimY)) {
        s.pitchTargetY = clamp(pitchIn.aimY, -1.35, 1.35);
        s.pitchTargetMoved = true;
      }
      s.pitchSelectT += dt;
      if (pitchSwingEdge || s.pitchSelectT >= D.pitching.selectAutoSec) {
        startPitchFight(s, !pitchSwingEdge && !s.pitchTargetMoved);
      }
      return;
    }

    if (s.phase === "pitchFight") {
      const pf = s.pitchFight;
      if (!pf) { enterPitchSelect(s); return; }

      pf.t += dt;
      pf.driftTimer -= dt;
      if (pf.driftTimer <= 0) {
        pf.driftTimer = 0.13;
        const cMul = pf.controlMul || 1.0;
        const bScale = pf.beanIntent ? 0.25 : 1.0;
        const driftMag = (D.pitching.driftBase[pf.type.id] || 1.6) * (1 + (1 - s.pitcherStamina) * 0.9) * cMul * bScale;
        const ang = Math.random() * Math.PI * 2;
        pf.driftVx = Math.cos(ang) * driftMag;
        pf.driftVy = Math.sin(ang) * driftMag;
      }

      pf.ballX += pf.driftVx * dt;
      pf.ballY += pf.driftVy * dt;

      if (typeof pitchIn.aimX === "number" && Number.isFinite(pitchIn.aimX) &&
          typeof pitchIn.aimY === "number" && Number.isFinite(pitchIn.aimY)) {
        const ax = clamp(pitchIn.aimX, -1.4, 1.4);
        const ay = clamp(pitchIn.aimY, -1.4, 1.4);
        const pull = Math.min(1, 6.2 * dt);
        pf.ballX += (ax - pf.ballX) * pull;
        pf.ballY += (ay - pf.ballY) * pull;
      } else {
        const damp = Math.min(1, 3.2 * dt);
        pf.ballX += (pf.targetX - pf.ballX) * damp;
        pf.ballY += (pf.targetY - pf.ballY) * damp;
      }

      pf.ballX = clamp(pf.ballX, -1.65, 1.65);
      pf.ballY = clamp(pf.ballY, -1.65, 1.65);

      if (pf.t >= pf.dur) {
        const errDist = Math.hypot(pf.ballX - pf.targetX, pf.ballY - pf.targetY);
        const accuracy = errDist <= D.pitching.dotRadius ? "dot"
                       : errDist <= D.pitching.goodRadius ? "good"
                       : "wild";
        let finalX, finalY;
        if (pf.beanIntent) {
          finalX = clamp(pf.targetX + (pf.ballX - pf.targetX) * 0.35, D.brawl.hbpZoneX + 0.02, 1.55);
          finalY = clamp(pf.targetY + (pf.ballY - pf.targetY) * 0.35, -0.85, 0.85);
        } else {
          finalX = clamp(pf.targetX + (pf.ballX - pf.targetX) * 1.15, -1.6, 1.6);
          finalY = clamp(pf.targetY + (pf.ballY - pf.targetY) * 1.15, -1.6, 1.6);
        }
        const isStrike = Math.abs(finalX) <= 1.0 && Math.abs(finalY) <= 1.0;

        if (accuracy === "dot") {
          if (s.fieldingTeam === 0) s.stats.dots++;
          if (Math.random() < 0.35) emitHeckle(s, "dot", "dugout");
        }

        emit(s, {
          type: "pitch_lock",
          accuracy,
          errDist,
          pitchType: pf.type.label,
          pitchId: pf.type.id,
          mph: pf.mph,
          isStrike,
          team: s.fieldingTeam
        });
        emit(s, {
          type: "pitch_release",
          pitchType: pf.type.label,
          pitchId: pf.type.id,
          short: pf.type.short,
          mph: pf.mph,
          isStrike,
          team: s.fieldingTeam
        });

        if (isSimul) {
          // Simultaneous 2P Versus: transition directly to live human-batted pitch phase!
          const liveDur = randRange(0.74, 0.90) / pf.type.speedMul;
          s.pitch = {
            type: pf.type,
            dur: liveDur,
            windupFrac: 0.08,
            t: 0,
            mph: pf.mph,
            targetX: finalX,
            targetY: finalY,
            startX: finalX - pf.type.breakX * 0.65,
            startY: finalY - pf.type.breakY * 0.65,
            isStrike,
            spin: pf.type.spin,
            released: false,
            accuracy,
            fromHumanPitcher: true,
            hideTarget: true
          };
          s.swingT = -1;
          s.hitBall = null;
          s.defPlay = null;
          s.beanIntent = false;
          s.pitchFight = null;
          s.phase = "pitch";
          s.pitchCount++;
          return;
        }

        s.cpuPitch = {
          type: pf.type,
          startX: finalX - pf.type.breakX * 0.65,
          startY: finalY - pf.type.breakY * 0.65,
          targetX: pf.targetX,
          targetY: pf.targetY,
          finalX,
          finalY,
          isStrike,
          accuracy,
          errDist,
          mph: pf.mph,
          spin: pf.type.spin,
          t: 0,
          dur: D.pitching.flightDur,
          cpuSwung: false,
          cpuSwingT: -1,
          beanIntent: Boolean(pf.beanIntent)
        };
        s.beanIntent = false;
        s.pitchFight = null;
        s.phase = "pitchFlightCpu";
      }
      return;
    }

    if (s.phase === "pitchFlightCpu") {
      const cp = s.cpuPitch;
      if (!cp) { s.phase = "idle"; return; }
      cp.t += dt;
      if (cp.t >= cp.dur) {
        resolveCpuPitchFlight(s);
      }
      return;
    }

    if (s.phase === "fieldPlay") {
      stepFieldPlay(s, pitchIn, dt, pitchSwingEdge, pitchHoldNow);
      return;
    }
  }

  function step(s, input, dt) {
    stepCore(s, input, dt);
    syncControlMeta(s);
  }

  const API = {
    createGame,
    step,
    INNINGS,
    emit,
    spawnRunner,
    advanceRuns,
    advanceWalk,
    getCurrentBatter,
    getCurrentPitcher,
    startDugoutGame,
    startFieldPlay,
    resolveCpuPitchFlight,
    resolveCpuHR,
    resolveCpuBarreledGapper,
    wallYAt,
    nextPitchDelay
  };
  root.GF_SIM = API;
  if (typeof module !== "undefined" && module.exports) module.exports = API;
})(typeof window !== "undefined" ? window : globalThis);
