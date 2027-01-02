/* game.js — Phase 4 shell: Diamond League, 4 Ballparks, HR Derby, 1P/2P Versus,
   Mobile Touchscreen & Dual-Gamepad Controller integration, Roster Customizer,
   HBP Brawl, Dugout Minigames, Pitching, Fielding, Audio & VFX. */
(function () {
  "use strict";

  const canvas = document.getElementById("cv");
  const view = GF_RENDER.init(canvas);
  const ctx = view.ctx;

  const SFX = window.GF_SFX || { unlock() {}, play() {}, setAmbience() {}, isMuted: () => false, toggleMute: () => false };
  const STATS = window.GF_STATS || { load: () => ({}), recordPlay() {}, recordGameEnd() {}, recordDerby: (s) => s, recordLeagueResult: (s) => s };
  const ROSTER = window.GF_ROSTER || null;
  const LEAGUE = window.GF_LEAGUE || null;
  const INPUT = window.GF_INPUT || {
    init() {}, setContext() {}, poll: () => ({ p1: {}, p2: {}, pads: [false, false], padCount: 0, padNames: [], touchEnabled: false, toast: null }),
    rumble() {}, toggleTouch: () => false, isTouchEnabled: () => false, setTouchEnabled() {}
  };

  INPUT.init(canvas);

  const PITCH_KEYS = ["fastball", "sinker", "slider", "curve", "changeup"];

  let roster = ROSTER ? ROSTER.load() : null;
  let league = LEAGUE ? LEAGUE.load() : null;
  let leagueReward = null;
  let state = GF_SIM.createGame({ roster });

  // Screens: "title" | "setup" | "league" | "customizer" | "playing"
  let screen = "title";
  let paused = false;
  let custIdx = 0;

  let setup = {
    players: "1p",       // "1p" | "2p_pass" | "2p_sim"
    innings: 5,          // 3 | 5 | 9
    ballpark: "slug_city",
    mercyRule: false
  };
  let lastPlayConfig = null;

  let swingMode = "contact"; // "contact" | "power" | "bunt"
  let lastNonBuntMode = "contact";
  let p2SwingMode = "contact";
  let bpPitchFilter = "all";

  let pciX = 0;
  let pciY = 0;
  let aimX = 0;
  let aimY = 0;
  let fieldX = 480;
  let fieldY = 300;
  let hasMouseAim = false;
  let hasMouseField = false;

  // Secondary keyboard state for P2 in simultaneous 2P mode (I/J/K/L + Enter)
  let p2AimX = 0;
  let p2AimY = 0;
  let p2FieldX = 480;
  let p2FieldY = 300;
  let p2PitchIdx = 0;
  let pendingP2Swing = false;
  let pendingP2PitchId = null;
  let p2HoldKey = false;

  let hoverBtn = null;
  let lifetimeStats = STATS.load();
  let heckles = []; // [{ text, side, t, dur }]
  let keysDown = Object.create(null);

  let pendingSwing = false;
  let pendingSwingType = null;
  let pendingSteal = false;
  let pendingPitchId = null;
  let pendingThrowBase = null;
  let pendingThrowQuick = null;
  let pendingThrowRelease = null;
  let pendingDive = false;
  let pendingBean = false;
  let pendingSkip = false;
  let pendingPunchL = false;
  let pendingPunchR = false;
  let pendingConfirmHandoff = false;
  let brawlBtnDuckT = 0;

  let spaceHeld = false;
  let fHeld = false;
  let mouseHeld = false;
  let lastFieldPlayRef = null;
  let throwStageTime = 0;

  // Unified single-action base-throw press tracker (keyboard 1-4/WASD/Space & mouse bag/widget clicks)
  const kbThrow = { base: 0, code: null, downAt: 0, charging: false };
  const ptrThrow = { base: 0, downAt: 0, charging: false };

  let lastWheelSlice = -1;
  let prevPadCount = 0;
  let inputToast = null;
  let suppressBarreled = false;

  const WORLD_BASES = [
    { base: 1, x: 668, y: 396 },
    { base: 2, x: 480, y: 304 },
    { base: 3, x: 292, y: 396 },
    { base: 4, x: 480, y: 500 }
  ];

  function hitWorldBaseBag(worldX, worldY) {
    if (worldX === undefined || worldY === undefined) return 0;
    let best = 0, bestD = 44;
    for (let i = 0; i < WORLD_BASES.length; i++) {
      const b = WORLD_BASES[i];
      const d = Math.hypot(worldX - b.x, worldY - b.y);
      if (d <= bestD) { bestD = d; best = b.base; }
    }
    return best;
  }

  function startPtrBasePress(baseNum) {
    if (!baseNum || baseNum < 1 || baseNum > 4) return;
    ptrThrow.base = baseNum;
    ptrThrow.downAt = performance.now();
    ptrThrow.charging = false;
    selectThrowBase(baseNum);
  }

  function endPtrBasePress() {
    if (!ptrThrow.base) return;
    const b = ptrThrow.base;
    const heldMs = performance.now() - ptrThrow.downAt;
    const wasCharging = ptrThrow.charging;
    ptrThrow.base = 0;
    ptrThrow.downAt = 0;
    ptrThrow.charging = false;
    pendingThrowBase = b;
    if (wasCharging || heldMs >= 160) {
      pendingThrowRelease = b;
    } else {
      pendingThrowQuick = b;
    }
  }

  function startKbBasePress(baseNum, code) {
    if (!baseNum || baseNum < 1 || baseNum > 4) return;
    kbThrow.base = baseNum;
    kbThrow.code = code;
    kbThrow.downAt = performance.now();
    kbThrow.charging = false;
    selectThrowBase(baseNum);
  }

  function endKbBasePress(code) {
    if (!kbThrow.base) return;
    if (code && kbThrow.code && code !== kbThrow.code) return;
    const b = kbThrow.base;
    const heldMs = performance.now() - kbThrow.downAt;
    const wasCharging = kbThrow.charging;
    kbThrow.base = 0;
    kbThrow.code = null;
    kbThrow.downAt = 0;
    kbThrow.charging = false;
    pendingThrowBase = b;
    if (wasCharging || heldMs >= 160) {
      pendingThrowRelease = b;
    } else {
      pendingThrowQuick = b;
    }
  }

  function clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
  }

  function getParkById(id) {
    const parks = window.GF_DATA && window.GF_DATA.ballparks;
    if (!parks || !parks.length) return null;
    for (let i = 0; i < parks.length; i++) {
      if (parks[i].id === id) return parks[i];
    }
    return parks[0];
  }

  function isInThrowChargeStage() {
    return screen === "playing" && state.status === "playing" &&
      state.phase === "fieldPlay" && state.fieldPlay && state.fieldPlay.stage === "throw";
  }

  function isInBubblegumGame() {
    return screen === "playing" && state.status === "playing" &&
      state.phase === "dugoutGame" && state.dugoutGame && state.dugoutGame.kind === "bubblegum";
  }

  function canPlayerSteal() {
    if (screen !== "playing" || state.status !== "playing") return false;
    if (state.mode === "bp" || state.mode === "derby") return false;
    const batTeam = state.battingTeam !== undefined ? state.battingTeam : (state.half === "top" ? 0 : 1);
    if (!state.isMultiplayer && state.half !== "top") return false;
    const b = state.bases && state.bases[batTeam];
    return Boolean(b && ((b[0] && !b[1]) || (b[1] && !b[2])));
  }

  function clearHeldInputs() {
    spaceHeld = false;
    fHeld = false;
    mouseHeld = false;
    p2HoldKey = false;
    pendingSwing = false;
    pendingSwingType = null;
    pendingSteal = false;
    pendingPitchId = null;
    pendingThrowBase = null;
    pendingThrowQuick = null;
    pendingThrowRelease = null;
    pendingDive = false;
    pendingBean = false;
    pendingSkip = false;
    pendingPunchL = false;
    pendingPunchR = false;
    pendingConfirmHandoff = false;
    pendingP2Swing = false;
    pendingP2PitchId = null;
    brawlBtnDuckT = 0;
    kbThrow.base = 0; kbThrow.code = null; kbThrow.downAt = 0; kbThrow.charging = false;
    ptrThrow.base = 0; ptrThrow.downAt = 0; ptrThrow.charging = false;
  }

  function startMatch(opts) {
    const cfg = opts || { mode: "game" };
    SFX.unlock();
    SFX.play({ type: "ui_click" });
    FX.clear();
    heckles = [];
    leagueReward = null;
    suppressBarreled = false;
    paused = false;
    clearHeldInputs();
    screen = "playing";
    if (swingMode === "bunt") swingMode = lastNonBuntMode;
    if (ROSTER) roster = ROSTER.load();
    if (LEAGUE) league = LEAGUE.load();

    lastPlayConfig = Object.assign({}, cfg);

    const simOpts = Object.assign({}, cfg, {
      roster,
      withIntro: true,
      pitchFilter: cfg.mode === "bp" ? bpPitchFilter : "all",
      batterIdx: cfg.mode === "bp" ? custIdx : 0
    });

    state = GF_SIM.createGame(simOpts);
    state.swingType = swingMode;
    SFX.setAmbience(true);
    updateCursor();
  }

  function startMode(mode) {
    if (mode === "derby") {
      startMatch({ mode: "derby", ballpark: setup.ballpark || "slug_city" });
      return;
    }
    if (mode === "bp") {
      startMatch({ mode: "bp", ballpark: setup.ballpark || "slug_city" });
      return;
    }
    startMatch({
      mode: "game",
      ballpark: setup.ballpark || "slug_city",
      innings: setup.innings || 5,
      mercyRule: Boolean(setup.mercyRule)
    });
  }

  function startFromSetup() {
    if (setup.players === "2p_pass") {
      startMatch({
        mode: "versus",
        mpStyle: "passAndPlay",
        p1Name: "P1",
        p2Name: "P2",
        ballpark: setup.ballpark,
        innings: setup.innings,
        mercyRule: Boolean(setup.mercyRule)
      });
    } else if (setup.players === "2p_sim") {
      startMatch({
        mode: "versus",
        mpStyle: "simultaneous",
        p1Name: "P1",
        p2Name: "P2",
        ballpark: setup.ballpark,
        innings: setup.innings,
        mercyRule: Boolean(setup.mercyRule)
      });
    } else {
      startMatch({
        mode: "game",
        ballpark: setup.ballpark,
        innings: setup.innings,
        mercyRule: Boolean(setup.mercyRule)
      });
    }
  }

  function startLeagueMatch() {
    if (!LEAGUE) { startMode("game"); return; }
    league = LEAGUE.load();
    const next = LEAGUE.getNextMatch(league);
    if (!next) {
      league = LEAGUE.startNextSeason(league);
      return;
    }
    startMatch({
      mode: "league",
      ballpark: next.ballpark,
      innings: 5,
      mercyRule: true,
      cpuSkill: next.cpuSkill,
      rivalTeam: next.rival
    });
  }

  function rematchCurrent() {
    if (state.mode === "league") {
      startLeagueMatch();
      return;
    }
    if (lastPlayConfig) {
      startMatch(lastPlayConfig);
    } else {
      startMode("game");
    }
  }

  function openSetup() {
    SFX.unlock();
    SFX.play({ type: "ui_click" });
    FX.clear();
    clearHeldInputs();
    if (LEAGUE) {
      league = LEAGUE.load();
      if (!LEAGUE.isBallparkUnlocked(league, setup.ballpark)) {
        setup.ballpark = "slug_city";
      }
    }
    screen = "setup";
    SFX.setAmbience(false);
    updateCursor();
  }

  function openLeague() {
    SFX.unlock();
    SFX.play({ type: "ui_click" });
    FX.clear();
    clearHeldInputs();
    if (LEAGUE) league = LEAGUE.load();
    if (ROSTER) roster = ROSTER.load();
    screen = "league";
    SFX.setAmbience(false);
    updateCursor();
  }

  function openCustomizer() {
    SFX.unlock();
    SFX.play({ type: "ui_click" });
    FX.clear();
    clearHeldInputs();
    if (ROSTER) roster = ROSTER.load();
    screen = "customizer";
    SFX.setAmbience(false);
    updateCursor();
  }

  function goToTitle() {
    SFX.unlock();
    SFX.play({ type: "ui_click" });
    FX.clear();
    heckles = [];
    clearHeldInputs();
    if (ROSTER && roster) roster = ROSTER.save(roster);
    if (LEAGUE) league = LEAGUE.load();
    screen = "title";
    lifetimeStats = STATS.load();
    SFX.setAmbience(false);
    updateCursor();
  }

  function triggerAction(overrideSwingType) {
    if (screen !== "playing" || state.status !== "playing") return;
    SFX.unlock();
    if (state.phase === "handoff") {
      pendingConfirmHandoff = true;
      return;
    }
    if (state.phase === "brawl") {
      pendingPunchL = true;
      return;
    }
    if (isInThrowChargeStage() || isInBubblegumGame()) return;
    pendingSwing = true;
    pendingSwingType = overrideSwingType || swingMode;
  }

  function toggleContactPower() {
    if (swingMode === "bunt") {
      swingMode = lastNonBuntMode;
    } else {
      swingMode = swingMode === "contact" ? "power" : "contact";
      lastNonBuntMode = swingMode;
    }
    state.swingType = swingMode;
    SFX.unlock();
    SFX.play({ type: "ui_click" });
  }

  function toggleBuntMode() {
    if (swingMode === "bunt") {
      swingMode = lastNonBuntMode;
    } else {
      lastNonBuntMode = swingMode;
      swingMode = "bunt";
    }
    state.swingType = swingMode;
    SFX.unlock();
    SFX.play({ type: "ui_click" });
  }

  function armSteal() {
    if (!canPlayerSteal()) return;
    pendingSteal = true;
    SFX.unlock();
    SFX.play({ type: "ui_click" });
  }

  function selectPitch(pitchId) {
    if (!pitchId) return;
    pendingPitchId = pitchId;
    if (state.phase === "pitchSelect") state.selectedPitch = pitchId;
    SFX.unlock();
    SFX.play({ type: "pitch_select", pitchId });
  }

  function selectThrowBase(baseNum) {
    if (baseNum < 1 || baseNum > 4) return;
    pendingThrowBase = baseNum;
    if (state.fieldPlay) state.fieldPlay.throwTargetBase = baseNum;
    SFX.unlock();
    SFX.play({ type: "ui_click" });
  }

  function toggleMute() {
    SFX.unlock();
    const muted = SFX.toggleMute();
    if (!muted && screen === "playing") SFX.setAmbience(true);
    SFX.play({ type: "ui_click" });
  }

  function toggleTouchControls() {
    SFX.unlock();
    SFX.play({ type: "ui_click" });
    INPUT.toggleTouch();
  }

  function setBpFilter(filterKey) {
    bpPitchFilter = filterKey;
    if (state.mode === "bp") {
      state.pitchFilter = filterKey;
    }
    SFX.unlock();
    SFX.play({ type: "ui_click" });
  }

  function saveRoster() {
    if (ROSTER && roster) roster = ROSTER.save(roster);
  }

  function handleSetupButton(id) {
    SFX.unlock();
    if (id === "setup_back") { goToTitle(); return true; }
    if (id === "setup_start") { startFromSetup(); return true; }
    if (id === "setup_p_1p") { setup.players = "1p"; SFX.play({ type: "ui_click" }); return true; }
    if (id === "setup_p_2p_pass") { setup.players = "2p_pass"; SFX.play({ type: "ui_click" }); return true; }
    if (id === "setup_p_2p_sim") { setup.players = "2p_sim"; SFX.play({ type: "ui_click" }); return true; }
    if (id === "setup_inn_3") { setup.innings = 3; SFX.play({ type: "ui_click" }); return true; }
    if (id === "setup_inn_5") { setup.innings = 5; SFX.play({ type: "ui_click" }); return true; }
    if (id === "setup_inn_9") { setup.innings = 9; SFX.play({ type: "ui_click" }); return true; }
    if (id === "setup_mercy") { setup.mercyRule = !setup.mercyRule; SFX.play({ type: "ui_click" }); return true; }
    if (id.indexOf("setup_park_") === 0) {
      const parkId = id.slice("setup_park_".length);
      if (LEAGUE && league && !LEAGUE.isBallparkUnlocked(league, parkId)) {
        SFX.play({ type: "derby_out" });
        return true;
      }
      setup.ballpark = parkId;
      SFX.play({ type: "ui_click" });
      return true;
    }
    return false;
  }

  function handleLeagueButton(id) {
    SFX.unlock();
    if (id === "league_back") { goToTitle(); return true; }
    if (id === "league_play") { startLeagueMatch(); return true; }
    if (id === "league_next_season") {
      if (LEAGUE && league) {
        league = LEAGUE.startNextSeason(league);
        SFX.play({ type: "upgrade_buy" });
        if (FX.coinSparkle) FX.coinSparkle(480, 260);
      }
      return true;
    }
    if (id.indexOf("league_upg_") === 0 && LEAGUE && league) {
      const upgId = id.slice("league_upg_".length);
      const res = LEAGUE.buyUpgrade(league, upgId, roster);
      if (res.ok) {
        league = res.lg;
        if (ROSTER) roster = ROSTER.load();
        SFX.play({ type: "upgrade_buy" });
        if (FX.coinSparkle) FX.coinSparkle(700, 220);
      } else {
        SFX.play({ type: "derby_out" });
      }
      return true;
    }
    if (id.indexOf("league_park_") === 0 && LEAGUE && league) {
      const parkId = id.slice("league_park_".length);
      const res = LEAGUE.unlockBallpark(league, parkId);
      if (res.ok) {
        league = res.lg;
        SFX.play({ type: "upgrade_buy" });
        if (FX.coinSparkle) FX.coinSparkle(700, 400);
      } else {
        SFX.play({ type: "derby_out" });
      }
      return true;
    }
    return false;
  }

  function handleCustomizerButton(id) {
    if (!ROSTER || !roster) return false;
    SFX.unlock();
    SFX.play({ type: "ui_click" });

    if (id === "cust_back") { goToTitle(); return true; }
    if (id === "cust_reset") { roster = ROSTER.reset(); return true; }
    if (id === "cust_bat_prev") { ROSTER.cycleBatStyle(roster, -1); saveRoster(); return true; }
    if (id === "cust_bat_next") { ROSTER.cycleBatStyle(roster, 1); saveRoster(); return true; }

    if (id.indexOf("cust_color_") === 0) {
      const idx = Number(id.slice("cust_color_".length));
      const tc = window.GF_DATA && window.GF_DATA.customizer && window.GF_DATA.customizer.teamColors;
      if (tc && tc[idx]) {
        roster.colorId = tc[idx][0];
        saveRoster();
      }
      return true;
    }
    if (id.indexOf("cust_player_") === 0) {
      const idx = Number(id.slice("cust_player_".length));
      if (idx >= 0 && idx < 9) custIdx = idx;
      return true;
    }

    const fieldMap = {
      cust_name_prev: ["name", -1],           cust_name_next: ["name", 1],
      cust_num_prev: ["num", -1],             cust_num_next: ["num", 1],
      cust_skin_prev: ["skin", -1],           cust_skin_next: ["skin", 1],
      cust_hairstyle_prev: ["hairStyle", -1], cust_hairstyle_next: ["hairStyle", 1],
      cust_hair_prev: ["facialHair", -1],     cust_hair_next: ["facialHair", 1],
      cust_eye_prev: ["eyewear", -1],         cust_eye_next: ["eyewear", 1],
      cust_jewelry_prev: ["jewelry", -1],     cust_jewelry_next: ["jewelry", 1],
      cust_stance_prev: ["stance", -1],       cust_stance_next: ["stance", 1]
    };
    if (fieldMap[id]) {
      const fld = fieldMap[id][0];
      const dir = fieldMap[id][1];
      const curP = roster.lineup && roster.lineup[custIdx];
      const prevVal = curP ? curP[fld] : undefined;
      ROSTER.cyclePlayerField(roster, custIdx, fld, dir);
      // Graceful fallback if roster.js build doesn't yet cycle hairStyle/jewelry
      if (curP && curP[fld] === prevVal && (fld === "hairStyle" || fld === "jewelry")) {
        const custCfg = (window.GF_DATA && window.GF_DATA.customizer) || {};
        const fallbackList = fld === "hairStyle"
          ? (Array.isArray(custCfg.hairStyles) && custCfg.hairStyles.length ? custCfg.hairStyles : ["fade", "dreads", "flow", "braids", "curls", "spiky", "pompadour", "buzz", "surfer"])
          : (Array.isArray(custCfg.jewelries) && custCfg.jewelries.length ? custCfg.jewelries : ["none", "gold_chain", "iced_chain", "rope_chain", "studs_chain"]);
        const ci = fallbackList.indexOf(curP[fld]);
        const nextIdx = ((ci < 0 ? 0 : ci) + (dir < 0 ? -1 : 1) + fallbackList.length) % fallbackList.length;
        curP[fld] = fallbackList[nextIdx];
      }
      saveRoster();
      return true;
    }
    if (id === "cust_name_edit") {
      const cur = roster.lineup[custIdx];
      if (cur && typeof window.prompt === "function") {
        const entered = window.prompt("Enter batter name (max 18 chars):", cur.name);
        if (entered && entered.trim()) {
          cur.name = entered.trim().slice(0, 18);
          saveRoster();
        }
      }
      return true;
    }
    if (id.indexOf("cust_stat_") === 0) {
      const parts = id.split("_");
      const statKey = parts[2];
      const delta = parts[3] === "plus" ? 3 : -3;
      ROSTER.adjustStat(roster, custIdx, statKey, delta);
      saveRoster();
      return true;
    }
    return false;
  }

  function handleButton(id) {
    if (!id) return false;
    if (id.indexOf("setup_") === 0) return handleSetupButton(id);
    if (id.indexOf("league_") === 0) return handleLeagueButton(id);
    if (id.indexOf("cust_") === 0) return handleCustomizerButton(id);
    if (id === "open_setup") { openSetup(); return true; }
    if (id === "open_league" || id === "go_league") { openLeague(); return true; }
    if (id === "open_customizer") { openCustomizer(); return true; }
    if (id === "play_derby") { startMode("derby"); return true; }
    if (id === "play_game") { startMode("game"); return true; }
    if (id === "rematch" || id === "play_again") { rematchCurrent(); return true; }
    if (id === "play_bp") { startMode("bp"); return true; }
    if (id === "open_pause") {
      SFX.unlock();
      SFX.play({ type: "ui_click" });
      paused = true;
      clearHeldInputs();
      updateCursor();
      return true;
    }
    if (id === "pause_resume") {
      SFX.unlock();
      SFX.play({ type: "ui_click" });
      paused = false;
      clearHeldInputs();
      updateCursor();
      return true;
    }
    if (id === "pause_restart") {
      paused = false;
      rematchCurrent();
      return true;
    }
    if (id === "exit_bp" || id === "go_title") { paused = false; goToTitle(); return true; }
    if (id === "mute" || id === "toggle_mute") { toggleMute(); return true; }
    if (id === "toggle_touch") { toggleTouchControls(); return true; }
    if (id === "handoff_ready") {
      SFX.unlock();
      SFX.play({ type: "ui_click" });
      pendingConfirmHandoff = true;
      return true;
    }
    if (id === "swing_mode") { toggleContactPower(); return true; }
    if (id === "bunt_mode") { toggleBuntMode(); return true; }
    if (id === "steal") { armSteal(); return true; }
    if (id === "bean_pitch") {
      SFX.unlock();
      SFX.play({ type: "ui_click" });
      pendingBean = true;
      return true;
    }
    if (id === "dugout_skip") {
      SFX.unlock();
      SFX.play({ type: "ui_click" });
      pendingSkip = true;
      return true;
    }
    if (id === "brawl_jab") { SFX.unlock(); pendingPunchL = true; return true; }
    if (id === "brawl_hook") { SFX.unlock(); pendingPunchR = true; return true; }
    if (id === "brawl_duck") { SFX.unlock(); brawlBtnDuckT = 0.45; return true; }
    if (id.indexOf("filter_") === 0) {
      setBpFilter(id.slice("filter_".length));
      return true;
    }
    if (id.indexOf("pitch_") === 0) {
      selectPitch(id.slice("pitch_".length));
      return true;
    }
    if (id.indexOf("throw_") === 0) {
      selectThrowBase(Number(id.slice("throw_".length)));
      return true;
    }
    return false;
  }

  function updateCursor() {
    const isActivePlay = screen === "playing" && state.status === "playing" && !paused &&
      state.phase !== "dugoutGame" && state.phase !== "handoff" && state.phase !== "intro";
    canvas.classList.toggle("playing", isActivePlay && !hoverBtn);
    canvas.classList.toggle("hover-btn", Boolean(hoverBtn));
  }

  function updatePointerCoords(clientX, clientY, fromMouseMove) {
    const pt = GF_RENDER.toStage(clientX, clientY);
    hoverBtn = GF_RENDER.hitButton(pt.x, pt.y);
    if (screen === "playing" && state.status === "playing" && !paused) {
      pciX = pt.pciX;
      pciY = pt.pciY;
      aimX = clamp(pt.pciX, -1.35, 1.35);
      aimY = clamp(pt.pciY, -1.35, 1.35);
      fieldX = clamp(pt.worldX !== undefined ? pt.worldX : pt.x, -40, 1000);
      fieldY = clamp(pt.worldY !== undefined ? pt.worldY : pt.y, 145, 560);
      hasMouseAim = true;
      // Only enable mouse field steering if the user actively moves/drags pointer during fieldPlay
      if (fromMouseMove && state.phase === "fieldPlay") {
        hasMouseField = true;
      }
    }
    updateCursor();
    return pt;
  }

  // ---------- Pointer / Mouse Input ----------
  canvas.addEventListener("mousemove", (e) => {
    updatePointerCoords(e.clientX, e.clientY, true);
  });

  canvas.addEventListener("mousedown", (e) => {
    SFX.unlock();
    const pt = updatePointerCoords(e.clientX, e.clientY, false);
    const btn = GF_RENDER.hitButton(pt.x, pt.y);
    if (btn && e.button === 0) {
      if (btn.indexOf("throw_") === 0 && state.phase === "fieldPlay") {
        startPtrBasePress(Number(btn.slice("throw_".length)));
        return;
      }
      handleButton(btn);
      return;
    }
    if (paused) return;
    if (screen === "customizer" || screen === "setup" || screen === "league") return;
    if (screen === "title" && e.button === 0) {
      openSetup();
      return;
    }
    if (screen === "playing" && state.status === "playing") {
      if (state.phase === "handoff" || state.phase === "intro") {
        if (e.button === 0) pendingConfirmHandoff = true;
        return;
      }
      if (state.phase === "brawl") {
        if (e.button === 0) pendingPunchL = true;
        else if (e.button === 2) pendingPunchR = true;
        return;
      }
      if (state.phase === "fieldPlay" && e.button === 0) {
        const bagBase = hitWorldBaseBag(pt.worldX, pt.worldY);
        if (bagBase) {
          startPtrBasePress(bagBase);
          return;
        }
        if (state.fieldPlay && state.fieldPlay.stage === "chase") {
          pendingDive = true;
          pendingSwing = true;
        } else if (state.fieldPlay && state.fieldPlay.stage === "throw") {
          const defBase = state.fieldPlay.queuedBase || state.fieldPlay.throwTargetBase || state.fieldPlay.recommendedBase || 1;
          startPtrBasePress(defBase);
        }
        mouseHeld = true;
        return;
      }
      if (e.button === 0) {
        mouseHeld = true;
        triggerAction(e.shiftKey ? "power" : swingMode);
      } else if (e.button === 2) {
        triggerAction("power");
      }
    }
  });

  window.addEventListener("mouseup", (e) => {
    if (e.button === 0) {
      mouseHeld = false;
      endPtrBasePress();
    }
  });

  canvas.addEventListener("contextmenu", (e) => {
    e.preventDefault();
  });

  // Direct canvas touch support (menus, buttons, world base-bag taps, direct aim-drag, and tap-to-swing when virtual HUD is off)
  canvas.addEventListener("touchstart", (e) => {
    if (!e.touches || !e.touches.length) return;
    e.preventDefault();
    SFX.unlock();
    const t0 = e.touches[0];
    const pt = updatePointerCoords(t0.clientX, t0.clientY, false);
    const btn = GF_RENDER.hitButton(pt.x, pt.y);
    if (btn) {
      if (btn.indexOf("throw_") === 0 && state.phase === "fieldPlay") {
        startPtrBasePress(Number(btn.slice("throw_".length)));
        return;
      }
      handleButton(btn);
      return;
    }
    if (paused) return;
    if (screen === "customizer" || screen === "setup" || screen === "league") return;
    if (screen === "title") { openSetup(); return; }
    if (screen === "playing" && state.status === "playing") {
      if (state.phase === "handoff" || state.phase === "intro") {
        pendingConfirmHandoff = true;
        return;
      }
      // Direct world-space base bag tap during fieldPlay (works with OR without virtual touch HUD!)
      if (state.phase === "fieldPlay") {
        const bagBase = hitWorldBaseBag(pt.worldX, pt.worldY);
        if (bagBase) {
          startPtrBasePress(bagBase);
          return;
        }
      }
      // When virtual touch controls are enabled, tapping the canvas aims smoothly
      // without misfiring swings (the right-thumb arcade pad handles swing/lock/dive/throw).
      if (!INPUT.isTouchEnabled()) {
        mouseHeld = true;
        triggerAction(swingMode);
      }
    }
  }, { passive: false });

  canvas.addEventListener("touchmove", (e) => {
    if (!e.touches || !e.touches.length) return;
    e.preventDefault();
    const t0 = e.touches[0];
    updatePointerCoords(t0.clientX, t0.clientY, true);
  }, { passive: false });

  canvas.addEventListener("touchend", () => {
    mouseHeld = false;
    endPtrBasePress();
  });

  window.addEventListener("blur", () => {
    spaceHeld = false;
    fHeld = false;
    mouseHeld = false;
    p2HoldKey = false;
    kbThrow.base = 0; kbThrow.code = null; kbThrow.downAt = 0; kbThrow.charging = false;
    ptrThrow.base = 0; ptrThrow.downAt = 0; ptrThrow.charging = false;
    keysDown = Object.create(null);
  });

  // ---------- Keyboard Input ----------
  document.addEventListener("keydown", (e) => {
    keysDown[e.code] = true;
    if (e.repeat) return;

    const k = e.key;
    if (k === "m" || k === "M") { toggleMute(); return; }

    if (screen === "customizer" || screen === "setup" || screen === "league") {
      if (k === "Escape") { goToTitle(); return; }
      if (k === "Enter") {
        if (screen === "setup") startFromSetup();
        else if (screen === "league") startLeagueMatch();
        else goToTitle();
      }
      return;
    }

    if (screen === "title") {
      if (k === " " || k === "Enter") { e.preventDefault(); openSetup(); }
      else if (k === "l" || k === "L") { openLeague(); }
      else if (k === "h" || k === "H") { startMode("derby"); }
      else if (k === "b" || k === "B") { startMode("bp"); }
      else if (k === "c" || k === "C") { openCustomizer(); }
      return;
    }

    if (state.status === "gameOver") {
      if (k === "r" || k === "R" || k === " ") { e.preventDefault(); rematchCurrent(); }
      else if (k === "l" || k === "L") { openLeague(); }
      else if (k === "b" || k === "B") { startMode("bp"); }
      else if (k === "c" || k === "C") { openCustomizer(); }
      else if (k === "t" || k === "T" || k === "Escape") { goToTitle(); }
      return;
    }

    if (paused) {
      if (k === "Escape" || k === "Enter" || k === " ") {
        e.preventDefault();
        paused = false;
        SFX.play({ type: "ui_click" });
        updateCursor();
      }
      return;
    }

    if (state.phase === "handoff" || state.phase === "intro") {
      if (k === "Escape") {
        paused = true;
        clearHeldInputs();
        updateCursor();
        return;
      }
      if (k === " " || k === "Enter") { e.preventDefault(); pendingConfirmHandoff = true; return; }
      return;
    }

    // Simultaneous 2P secondary keyboard controls (Enter / Slash / RightShift / O)
    if (state.isMultiplayer && state.mpStyle === "simultaneous") {
      if (e.code === "Enter" || e.code === "Numpad0" || e.code === "Slash") {
        e.preventDefault();
        pendingP2Swing = true;
        p2HoldKey = true;
        return;
      }
      if (e.code === "ShiftRight") {
        p2SwingMode = p2SwingMode === "contact" ? "power" : "contact";
        SFX.play({ type: "ui_click" });
        return;
      }
      if (e.code === "KeyO") {
        p2PitchIdx = (p2PitchIdx + 1) % PITCH_KEYS.length;
        pendingP2PitchId = PITCH_KEYS[p2PitchIdx];
        SFX.play({ type: "pitch_select", pitchId: pendingP2PitchId });
        return;
      }
    }

    // Dugout minigame keyboard shortcuts
    if (state.phase === "dugoutGame") {
      if (k === "Escape" || k === "Enter") { pendingSkip = true; return; }
      if (k === "f" || k === "F") { fHeld = true; triggerAction(); return; }
      if (k === " ") { e.preventDefault(); spaceHeld = true; triggerAction(); return; }
      return;
    }

    // Brawl minigame keyboard shortcuts
    if (state.phase === "brawl") {
      if (k === "Escape") { paused = true; clearHeldInputs(); updateCursor(); return; }
      if (k === "j" || k === "J" || k === " ") { e.preventDefault(); pendingPunchL = true; return; }
      if (k === "k" || k === "K") { pendingPunchR = true; return; }
      return;
    }

    if (k === "p" || k === "P") { toggleContactPower(); return; }
    if (k === "Escape") {
      paused = true;
      clearHeldInputs();
      SFX.play({ type: "ui_click" });
      updateCursor();
      return;
    }

    // X: Intentional Brushback / Bean Pitch in pitchSelect
    if ((k === "x" || k === "X") && state.phase === "pitchSelect" && !state.isMultiplayer) {
      SFX.unlock();
      SFX.play({ type: "ui_click" });
      pendingBean = true;
      return;
    }

    // Number keys 1-5: Select pitch in pitchSelect OR target throw base (1-4) in fieldPlay (supports quick-tap & hold-release!)
    if (k >= "1" && k <= "5") {
      const idx = Number(k) - 1;
      if (state.phase === "pitchSelect") {
        selectPitch(PITCH_KEYS[idx]);
        return;
      }
      if (state.phase === "fieldPlay" && idx < 4) {
        startKbBasePress(idx + 1, e.code);
        return;
      }
    }

    // Post-pickup (0.12s guard, !e.repeat) WASD / Arrows base-throw in fieldPlay ("throw" / "throwFlight")
    if (state.phase === "fieldPlay" && state.fieldPlay) {
      const stg = state.fieldPlay.stage;
      if ((stg === "throw" && throwStageTime >= 0.12) || stg === "throwFlight") {
        let dirBase = 0;
        if (e.code === "KeyD" || e.code === "ArrowRight") dirBase = 1;
        else if (e.code === "KeyW" || e.code === "ArrowUp") dirBase = 2;
        else if (e.code === "KeyA" || e.code === "ArrowLeft") dirBase = 3;
        else if (e.code === "KeyS" || e.code === "ArrowDown") dirBase = 4;
        if (dirBase) {
          e.preventDefault();
          startKbBasePress(dirBase, e.code);
          return;
        }
      }
    }

    // B: Toggle Bunt stance when batting
    if ((k === "b" || k === "B") && state.mode !== "derby" && (state.half === "top" || state.mode === "bp" || state.isMultiplayer)) {
      toggleBuntMode();
      return;
    }

    // S: Arm steal when runner can steal (not during fieldPlay)
    if ((k === "s" || k === "S") && state.phase !== "fieldPlay" && canPlayerSteal() && !state.stealArmed && !state.stealActive) {
      armSteal();
      return;
    }

    if (k === " ") {
      e.preventDefault();
      spaceHeld = true;
      if (state.phase === "fieldPlay" && state.fieldPlay) {
        if (state.fieldPlay.stage === "chase") {
          pendingDive = true;
          pendingSwing = true;
        } else if (state.fieldPlay.stage === "throw") {
          const defBase = state.fieldPlay.queuedBase || state.fieldPlay.throwTargetBase || state.fieldPlay.recommendedBase || 1;
          startKbBasePress(defBase, e.code);
        }
        return;
      }
      triggerAction(e.shiftKey ? "power" : swingMode);
    }
  });

  document.addEventListener("keyup", (e) => {
    keysDown[e.code] = false;
    if (e.key === " ") spaceHeld = false;
    if (e.key === "f" || e.key === "F") fHeld = false;
    if (e.code === "Enter" || e.code === "Numpad0" || e.code === "Slash") p2HoldKey = false;
    if (kbThrow.base && kbThrow.code === e.code) {
      endKbBasePress(e.code);
    }
  });

  // ---------- Event Bridge: Sim Events -> SFX, VFX, Haptics, Heckles, Stats, League ----------
  function spawnHeckle(text, side) {
    if (!text) return;
    const mappedSide = side === "crowd" ? "crowd" : (Math.random() < 0.5 ? "left" : "right");
    heckles.push({ text, side: mappedSide, t: 0, dur: 2.3 });
    if (heckles.length > 3) heckles.shift();
  }

  function baseStagePos(baseNum) {
    if (baseNum === 1) return [668, 396];
    if (baseNum === 2) return [480, 304];
    if (baseNum === 3) return [292, 396];
    return [480, 500];
  }

  function processEvents() {
    if (!state.events || !state.events.length) return;
    const evs = state.events.splice(0, state.events.length);
    for (let i = 0; i < evs.length; i++) {
      const ev = evs[i];
      if (!ev || !ev.type) continue;

      // 1. Audio
      if (ev.type === "dugout_action") {
        if (ev.kind === "bottle_flip") SFX.play({ type: "dugout_flip" });
        else if (ev.kind === "wheel") SFX.play({ type: "dugout_tick" });
      } else if (ev.type === "play_ball") {
        SFX.play({ type: "handoff", player: 1 });
      } else if (ev.type === "def_throw") {
        try {
          SFX.play({ type: "throw_release", quality: ev.quality || "good" });
        } catch (_) {}
      } else {
        SFX.play(ev);
      }

      // 2. Lifetime stats & League rewards persistence
      if (ev.type === "derby_end") {
        lifetimeStats = STATS.recordDerby(lifetimeStats, ev);
        SFX.setAmbience(false);
        updateCursor();
      } else if (ev.type === "game_over") {
        const gs = Object.assign({}, ev.stats || {}, { isMultiplayer: Boolean(state.isMultiplayer) });
        lifetimeStats = STATS.recordGameEnd(ev.winner, ev.score, gs);
        if (state.mode === "league" && LEAGUE && league) {
          const won = ev.winner === 0 || ev.winner === "you";
          leagueReward = LEAGUE.recordMatch(league, {
            won,
            myScore: ev.score ? ev.score[0] : state.score[0],
            cpuScore: ev.score ? ev.score[1] : state.score[1],
            hrs: (state.stats && state.stats.hrs) || 0,
            barrels: (state.stats && state.stats.barrels) || 0,
            ks: (state.stats && state.stats.strikeoutsPitched) || 0
          });
          league = leagueReward.lg;
          lifetimeStats = STATS.recordLeagueResult(lifetimeStats, { won, champion: leagueReward.champion });
          if (leagueReward.champion) {
            SFX.play({ type: "trophy", championship: true });
            if (FX.trophyFireworks) FX.trophyFireworks(480, 190);
          } else if (won) {
            SFX.play({ type: "league_win" });
            if (FX.coinSparkle) FX.coinSparkle(480, 260);
          } else {
            SFX.play({ type: "coin_gain", amount: leagueReward.coinsEarned });
          }
        }
        SFX.setAmbience(false);
        updateCursor();
      } else {
        lifetimeStats = STATS.recordPlay(ev, state.mode);
      }

      // 3. Visual FX, Camera Juice & Controller Haptics
      if (ev.type === "contact") {
        suppressBarreled = false;
        const ix = 480 + (state.lastPitchDot ? (state.lastPitchDot.x || 0) * 56 : 0);
        const iy = 462 + (state.lastPitchDot ? (state.lastPitchDot.y || 0) * 61 : 0);
        const isHR = (ev.adv || 0) >= 4;
        if (ev.barreled || ev.quality === "barreled") {
          FX.hitStop(isHR ? 0.095 : 0.07);
          FX.barrelImpact(ix, iy, isHR);
          INPUT.rumble(0, 0.9, 0.55, 240);
          if (state.isMultiplayer) INPUT.rumble(1, 0.5, 0.3, 180);
        } else if (ev.quality === "perfect" || ev.quality === "good") {
          if (isHR) FX.hitStop(0.055);
          FX.solidImpact(ix, iy, isHR);
          INPUT.rumble(0, 0.45, 0.25, 130);
        } else if (ev.quality === "foul") {
          FX.burst(10, 140, { x: ix, y: iy, color: "#fff59d", life: 0.35, kind: "spark", size: 2.2 });
        }
      } else if (ev.type === "derby_hr") {
        if (ev.fireball && FX.fireballBurst) FX.fireballBurst(480, 280);
        else FX.solidImpact(480, 320, true);
        INPUT.rumble(0, 0.85, 0.5, 220);
      } else if (ev.type === "derby_fireball") {
        if (FX.fireballBurst) FX.fireballBurst(480, 260);
        FX.flash("#ff9100", 0.2, 0.28);
        INPUT.rumble(0, 0.95, 0.6, 280);
      } else if (ev.type === "mercy_rule") {
        FX.shake(8, 0.32);
        INPUT.rumble(0, 0.7, 0.4, 240);
      } else if (ev.type === "handoff") {
        clearHeldInputs();
      } else if (ev.type === "bunt_contact") {
        FX.burst(10, 75, { x: 480, y: 505, color: "#d7a86e", life: 0.38, kind: "smoke", size: 5 });
      } else if (ev.type === "hbp") {
        if (FX.hbpImpact) FX.hbpImpact(534, 468);
        INPUT.rumble(0, 0.85, 0.85, 260);
      } else if (ev.type === "brawl_hit") {
        const b = state.brawl;
        const bx = b ? (480 + (ev.target === "cpu" ? b.cpuX : b.youX) * 260) : 480;
        if (FX.brawlPunch) FX.brawlPunch(bx, 355, Boolean(ev.counter));
        INPUT.rumble(0, ev.counter ? 0.9 : 0.6, 0.4, 160);
      } else if (ev.type === "dugout_pop") {
        if (FX.bubblePop) FX.bubblePop(480, 290);
      } else if (ev.type === "dugout_result") {
        if (ev.won && FX.buffSparkle) FX.buffSparkle(480, 310);
      } else if (ev.type === "pitch_lock") {
        if (ev.accuracy === "dot" && state.cpuPitch && FX.dotLock) {
          const dx = 480 + (state.cpuPitch.finalX || 0) * 56;
          const dy = 462 + (state.cpuPitch.finalY || 0) * 61;
          FX.dotLock(dx, dy);
        }
      } else if (ev.type === "dive") {
        const fp = state.fieldPlay;
        if (fp && FX.diveSpray) {
          FX.diveSpray(fp.fx, fp.fy, fp.diveVx || 1, fp.diveVy || 0);
        }
        INPUT.rumble(0, 0.4, 0.6, 130);
      } else if (ev.type === "throw_release") {
        const fp = state.fieldPlay;
        if (ev.quality === "laser" && fp && FX.laserThrow) {
          FX.laserThrow(fp.fx, fp.fy);
          FX.shake(4, 0.12);
          INPUT.rumble(0, 0.5, 0.25, 110);
        }
      } else if (ev.type === "double_play") {
        FX.shake(6.5, 0.22);
        FX.flash("#00e5ff", 0.16, 0.22);
        FX.burst(24, 210, { x: 480, y: 262, color: "#00e5ff", life: 0.55, kind: "spark", size: 3 });
        INPUT.rumble(0, 0.65, 0.35, 180);
      } else if (ev.type === "steal_result") {
        const bp = baseStagePos(ev.toBase || 2);
        FX.burst(14, 120, { x: bp[0], y: bp[1], color: ev.safe ? "#ffd54f" : "#ff6b6b", life: 0.45, kind: ev.safe ? "spark" : "smoke", size: ev.safe ? 2.6 : 6 });
        if (ev.safe) FX.shake(3.5, 0.12);
      } else if (ev.type === "field_result") {
        suppressBarreled = true;
        if (ev.outcome === "out") {
          const fp = state.fieldPlay;
          const gx = fp ? fp.fx : 642;
          const gy = fp ? fp.fy : 270;
          FX.burst(ev.diving ? 26 : 16, ev.diving ? 210 : 170, { x: gx, y: gy, color: ev.diving ? "#ffd54f" : "#69f0ae", life: 0.5, kind: "spark", size: 2.8 });
          FX.shake(ev.diving ? 6 : 4, ev.diving ? 0.2 : 0.14);
        } else if (ev.outcome === "hr" || ev.outcome === "drop" || ev.outcome === "error") {
          FX.shake(7, 0.24);
          FX.flash("#ff5252", 0.18, 0.25);
        }
      } else if (ev.type === "field_start") {
        hasMouseField = false;
        throwStageTime = 0;
        kbThrow.base = 0; kbThrow.code = null; kbThrow.downAt = 0; kbThrow.charging = false;
        ptrThrow.base = 0; ptrThrow.downAt = 0; ptrThrow.charging = false;
        if (state.fieldPlay) {
          fieldX = state.fieldPlay.fx !== undefined ? state.fieldPlay.fx : 480;
          fieldY = state.fieldPlay.fy !== undefined ? state.fieldPlay.fy : 300;
        }
      } else if (ev.type === "pitch_start" || ev.type === "play_ball") {
        suppressBarreled = false;
      } else if (ev.type === "heckle") {
        spawnHeckle(ev.text, ev.side);
      }
    }
  }

  function stepKeyboardAim(dt) {
    if (screen !== "playing" || state.status !== "playing") return;
    if (state.phase === "brawl" || state.phase === "dugoutGame" || state.phase === "handoff") return;

    // Primary keyboard (WASD / Arrow keys)
    let dx = 0, dy = 0;
    if (keysDown.ArrowLeft || keysDown.KeyA) dx -= 1;
    if (keysDown.ArrowRight || keysDown.KeyD) dx += 1;
    if (keysDown.ArrowUp || keysDown.KeyW) dy -= 1;
    if (keysDown.ArrowDown || keysDown.KeyS) dy += 1;
    if (dx || dy) {
      if (state.phase === "fieldPlay") {
        // Direct velocity steering is emitted via input.fieldMoveX/fieldMoveY during chase;
        // do NOT set hasMouseField here so mouse never hijacks keyboard/joystick!
      } else if (state.phase === "pitchSelect" || state.phase === "pitchFight") {
        const spd = 2.6;
        aimX = clamp(aimX + dx * spd * dt, -1.35, 1.35);
        aimY = clamp(aimY + dy * spd * dt, -1.35, 1.35);
        hasMouseAim = true;
      } else {
        const spd = 2.6;
        pciX = clamp(pciX + dx * spd * dt, -1.5, 1.5);
        pciY = clamp(pciY + dy * spd * dt, -1.5, 1.5);
      }
    }

    // Secondary keyboard for P2 in simultaneous 2P (I/J/K/L)
    if (state.isMultiplayer && state.mpStyle === "simultaneous") {
      let p2dx = 0, p2dy = 0;
      if (keysDown.KeyJ) p2dx -= 1;
      if (keysDown.KeyL) p2dx += 1;
      if (keysDown.KeyI) p2dy -= 1;
      if (keysDown.KeyK) p2dy += 1;
      if (p2dx || p2dy) {
        if (state.phase === "fieldPlay") {
          p2FieldX = clamp(p2FieldX + p2dx * 280 * dt, -40, 1000);
          p2FieldY = clamp(p2FieldY + p2dy * 280 * dt, 160, 560);
        } else {
          p2AimX = clamp(p2AimX + p2dx * 2.6 * dt, -1.35, 1.35);
          p2AimY = clamp(p2AimY + p2dy * 2.6 * dt, -1.35, 1.35);
        }
      }
    }
  }

  function currentInputContext() {
    if (screen !== "playing" || state.status !== "playing") return "menu";
    if (paused) return "paused";
    const role = state.activeControlRole;
    if (role === "intro" || state.phase === "intro") return "intro";
    if (role === "handoff" || state.phase === "handoff") return "handoff";
    if (role === "brawl" || state.phase === "brawl") return "brawl";
    if (role === "dugout" || state.phase === "dugoutGame") return "dugout";
    if (role === "field" || state.phase === "fieldPlay") return "fielding";
    if (role === "pitch" || state.phase === "pitchSelect" || state.phase === "pitchFight") return "pitching";
    return "batting";
  }

  function menuState() {
    const previewPark = getParkById(setup.ballpark || "slug_city");
    return {
      mode: "game",
      status: "playing",
      inning: 1,
      maxInnings: setup.innings || 5,
      half: "top",
      outs: [0, 0],
      bases: [[false, false, false], [false, false, false]],
      score: [0, 0],
      strikes: 0,
      balls: 0,
      phase: "idle",
      pitch: null,
      swingT: -1,
      swingType: swingMode,
      pitcherStamina: 1.0,
      selectedPitch: "fastball",
      ballpark: previewPark,
      roster,
      currentBatter: roster && roster.lineup ? roster.lineup[custIdx] : null,
      currentPitcher: roster && roster.pitchers ? roster.pitchers[0] : null,
      msg: "",
      msgT: 0,
      fieldMarker: 0.5,
      fieldT: 0,
      fieldDur: 1,
      aiPending: null,
      hitBall: null,
      runners: [],
      time: 0,
      pitchCount: 0,
      prevSwing: false,
      _title: screen === "title",
      _customizer: screen === "customizer"
    };
  }

  // ---------- Main Animation Loop ----------
  let last = performance.now();
  function loop(now) {
    const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
    last = now;

    if (!paused) {
      if (brawlBtnDuckT > 0) brawlBtnDuckT = Math.max(0, brawlBtnDuckT - dt);
      stepKeyboardAim(dt);
    }

    // Track fieldPlay lifecycle & throw-stage 0.12s WASD pickup guard
    const activeFp = (state.phase === "fieldPlay" && state.fieldPlay) ? state.fieldPlay : null;
    if (activeFp !== lastFieldPlayRef) {
      lastFieldPlayRef = activeFp;
      hasMouseField = false;
      throwStageTime = 0;
      if (activeFp) {
        fieldX = activeFp.fx !== undefined ? activeFp.fx : 480;
        fieldY = activeFp.fy !== undefined ? activeFp.fy : 300;
      }
    }
    if (!paused && activeFp && activeFp.stage === "throw") {
      throwStageTime += dt;
    } else {
      throwStageTime = 0;
    }

    // Sync contextual touch overlay (including fieldingMeta) & poll Gamepad + Touch controls
    const ctxName = currentInputContext();
    const fieldingMeta = activeFp ? {
      stage: activeFp.stage || "chase",
      controlMode: activeFp.controlMode || (activeFp.playType === "infield_grounder" ? "auto_infield" : "manual"),
      recommendedBase: activeFp.recommendedBase || activeFp.throwTargetBase || 1,
      recTag: activeFp.recTag || (activeFp.doublePlayPossible ? "DP" : (activeFp.sacFlyPossible ? "TAG" : "")),
      queuedBase: activeFp.queuedBase || activeFp.throwTargetBase || 0,
      threatBases: Array.isArray(activeFp.threatBases) ? activeFp.threatBases : [],
      throwMeter: activeFp.throwCharge || 0,
      throwCharging: Boolean(activeFp.throwCharging || (activeFp.stage === "throw" && (activeFp.throwCharge || 0) > 0.01))
    } : {};

    INPUT.setContext(ctxName, Object.assign({
      swingMode,
      selectedPitch: state.selectedPitch,
      stage: activeFp ? activeFp.stage : (state.phase === "dugoutGame" && state.dugoutGame ? state.dugoutGame.kind : state.phase),
      showSteal: canPlayerSteal()
    }, fieldingMeta));

    const gp = INPUT.poll(dt, {
      context: ctxName,
      phase: state.phase,
      stage: activeFp ? activeFp.stage : null,
      swingMode,
      selectedPitch: state.selectedPitch,
      fielderX: activeFp ? activeFp.fx : fieldX,
      fielderY: activeFp ? activeFp.fy : fieldY,
      pitchTargetX: aimX,
      pitchTargetY: aimY
    });
    inputToast = gp.toast || null;

    if ((gp.padCount || 0) > prevPadCount) {
      SFX.unlock();
      SFX.play({ type: "controller_connect", index: (gp.padCount || 1) - 1 });
    }
    prevPadCount = gp.padCount || 0;

    // Gamepad menu navigation & pause shortcuts
    if (gp.menuToggle) {
      if (screen === "playing" && state.status === "playing") {
        paused = !paused;
        clearHeldInputs();
        SFX.play({ type: "ui_click" });
        updateCursor();
      } else if (screen === "title") {
        openSetup();
      } else {
        goToTitle();
      }
    } else if (paused) {
      if (gp.menuBack || gp.menuConfirm) {
        paused = false;
        SFX.play({ type: "ui_click" });
        updateCursor();
      }
    } else if (screen !== "playing" || state.status === "gameOver") {
      if (gp.menuBack && screen !== "title") {
        goToTitle();
      } else if (gp.menuConfirm) {
        if (screen === "title") openSetup();
        else if (screen === "setup") startFromSetup();
        else if (screen === "league") startLeagueMatch();
        else if (screen === "customizer") goToTitle();
        else if (state.status === "gameOver") rematchCurrent();
      }
    }

    // Advance dugout/crowd heckle bubbles
    if (!paused) {
      for (let i = heckles.length - 1; i >= 0; i--) {
        heckles[i].t += dt;
        if (heckles[i].t >= heckles[i].dur) heckles.splice(i, 1);
      }
    }

    if (screen === "playing" && !paused) {
      if (!FX.isFrozen || !FX.isFrozen()) {
        const p1g = gp.p1 || {};
        const p2g = gp.p2 || {};

        if (p1g.toggleSwingMode) toggleContactPower();
        if (p1g.bunt) toggleBuntMode();
        if (p1g.pitchId) selectPitch(p1g.pitchId);

        if (p1g.aimActive) {
          pciX = clamp(p1g.aimX, -1.5, 1.5);
          pciY = clamp(p1g.aimY, -1.5, 1.5);
          aimX = clamp(p1g.aimX, -1.35, 1.35);
          aimY = clamp(p1g.aimY, -1.35, 1.35);
          hasMouseAim = true;
        }

        // Compute normalized direct velocity fieldMoveX/Y (gamepad/touch stick OR keyboard WASD/Arrows during chase)
        let fieldMoveX = p1g.fieldMoveX || 0;
        let fieldMoveY = p1g.fieldMoveY || 0;
        if (activeFp && activeFp.stage === "chase" && Math.hypot(fieldMoveX, fieldMoveY) < 0.05) {
          let kfx = (keysDown.ArrowRight || keysDown.KeyD ? 1 : 0) - (keysDown.ArrowLeft || keysDown.KeyA ? 1 : 0);
          let kfy = (keysDown.ArrowDown || keysDown.KeyS ? 1 : 0) - (keysDown.ArrowUp || keysDown.KeyW ? 1 : 0);
          const kmag = Math.hypot(kfx, kfy);
          if (kmag > 0) {
            fieldMoveX = kfx / kmag;
            fieldMoveY = kfy / kmag;
          }
        }
        const hasDirectFieldMove = Math.hypot(fieldMoveX, fieldMoveY) >= 0.05;
        if (hasDirectFieldMove) {
          hasMouseField = false;
        }

        // Evaluate hold-to-charge (>= 160ms) for keyboard & pointer base-throw holds during stage === "throw"
        let activeThrowHold = p1g.throwHold || null;
        if (activeFp && activeFp.stage === "throw") {
          const nowMs = performance.now();
          if (kbThrow.base && (nowMs - kbThrow.downAt) >= 160) {
            kbThrow.charging = true;
            activeThrowHold = kbThrow.base;
          }
          if (ptrThrow.base && (nowMs - ptrThrow.downAt) >= 160) {
            ptrThrow.charging = true;
            activeThrowHold = ptrThrow.base;
          }
        }

        const resolvedThrowBase = pendingThrowBase || p1g.throwBase || activeThrowHold || pendingThrowQuick || p1g.throwQuick || pendingThrowRelease || p1g.throwRelease || null;
        const resolvedThrowQuick = pendingThrowQuick || p1g.throwQuick || null;
        const resolvedThrowRelease = pendingThrowRelease || p1g.throwRelease || null;

        const kbMoveX = (keysDown.KeyD || keysDown.ArrowRight ? 1 : 0) - (keysDown.KeyA || keysDown.ArrowLeft ? 1 : 0);
        const moveX = Math.abs(p1g.moveX || 0) > 0.15 ? p1g.moveX : kbMoveX;
        const duck = Boolean(
          (keysDown.KeyS || keysDown.ArrowDown || brawlBtnDuckT > 0 || p1g.duck) &&
          !keysDown.KeyW && !keysDown.ArrowUp
        );

        const input = {
          swing: Boolean(pendingSwing || p1g.swing || p1g.dugoutAction),
          hold: Boolean(spaceHeld || fHeld || mouseHeld || p1g.swingHeld || p1g.hold || activeThrowHold),
          swingType: pendingSwingType || swingMode,
          pciX,
          pciY,
          pitchFilter: state.mode === "bp" ? bpPitchFilter : "all",
          fieldMoveX,
          fieldMoveY,
          dive: Boolean(pendingDive || p1g.dive),
          moveX,
          duck,
          punchL: Boolean(pendingPunchL || p1g.punchL),
          punchR: Boolean(pendingPunchR || p1g.punchR),
          confirmHandoff: Boolean(pendingConfirmHandoff || p1g.confirmHandoff || p2g.confirmHandoff || p1g.swing || p2g.swing)
        };
        if (hasMouseAim) {
          input.aimX = aimX;
          input.aimY = aimY;
        }
        // Only pass pointer fieldX/fieldY if user moved mouse after fieldPlay started AND no stick/keyboard velocity input
        if (hasMouseField && !hasDirectFieldMove) {
          input.fieldX = fieldX;
          input.fieldY = fieldY;
        }
        if (pendingSteal || p1g.steal) input.steal = true;
        if (pendingPitchId) input.pitchId = pendingPitchId;
        if (resolvedThrowBase !== null) input.throwBase = resolvedThrowBase;
        if (resolvedThrowQuick !== null) input.throwQuick = resolvedThrowQuick;
        if (activeThrowHold !== null) input.throwHold = activeThrowHold;
        if (resolvedThrowRelease !== null) input.throwRelease = resolvedThrowRelease;
        if (pendingBean || p1g.bean) input.bean = true;
        if (pendingSkip || p1g.dugoutSkip) input.skip = true;

        // Build P2 input channel for Simultaneous 2P Versus (Gamepad 1 + secondary I/J/K/L/Enter keys)
        if (state.isMultiplayer && state.mpStyle === "simultaneous") {
          if (p2g.toggleSwingMode) {
            p2SwingMode = p2SwingMode === "contact" ? "power" : "contact";
          }
          if (p2g.aimActive) {
            p2AimX = clamp(p2g.aimX, -1.35, 1.35);
            p2AimY = clamp(p2g.aimY, -1.35, 1.35);
          }
          if (p2g.fieldActive) {
            p2FieldX = clamp(p2g.fieldX, -40, 1000);
            p2FieldY = clamp(p2g.fieldY, 145, 560);
          }
          input.p2 = {
            swing: Boolean(pendingP2Swing || p2g.swing || p2g.dugoutAction),
            hold: Boolean(p2HoldKey || p2g.swingHeld || p2g.hold || p2g.throwHold),
            swingType: p2g.bunt ? "bunt" : p2SwingMode,
            pciX: p2AimX,
            pciY: p2AimY,
            aimX: p2AimX,
            aimY: p2AimY,
            fieldX: p2FieldX,
            fieldY: p2FieldY,
            fieldMoveX: p2g.fieldMoveX || 0,
            fieldMoveY: p2g.fieldMoveY || 0,
            dive: Boolean(p2g.dive),
            throwBase: p2g.throwBase || null,
            throwQuick: p2g.throwQuick || null,
            throwHold: p2g.throwHold || null,
            throwRelease: p2g.throwRelease || null,
            steal: Boolean(p2g.steal),
            pitchId: pendingP2PitchId || p2g.pitchId || null,
            moveX: p2g.moveX || 0,
            duck: Boolean(p2g.duck),
            punchL: Boolean(p2g.punchL),
            punchR: Boolean(p2g.punchR),
            confirmHandoff: Boolean(p2g.confirmHandoff)
          };
        }

        pendingSwing = false;
        pendingSwingType = null;
        pendingSteal = false;
        pendingPitchId = null;
        pendingThrowBase = null;
        pendingThrowQuick = null;
        pendingThrowRelease = null;
        pendingDive = false;
        pendingBean = false;
        pendingSkip = false;
        pendingPunchL = false;
        pendingPunchR = false;
        pendingConfirmHandoff = false;
        pendingP2Swing = false;
        pendingP2PitchId = null;

        GF_SIM.step(state, input, dt);

        // Emit crisp wooden wheel ticks as Prize Wheel crosses slice boundaries
        if (state.phase === "dugoutGame" && state.dugoutGame && state.dugoutGame.kind === "wheel" && state.dugoutGame.stage === "active") {
          const slice = Math.floor((((state.dugoutGame.wheelAngle || 0) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2) / (Math.PI * 2 / 5));
          if (slice !== lastWheelSlice) {
            lastWheelSlice = slice;
            SFX.play({ type: "dugout_tick" });
          }
        } else {
          lastWheelSlice = -1;
        }

        processEvents();
      }
    }

    const ui = {
      screen,
      paused,
      custIdx,
      roster,
      league,
      leagueReward,
      setup,
      pciX,
      pciY,
      aimX,
      aimY,
      fieldX,
      fieldY,
      swingMode,
      bpPitchFilter,
      muted: SFX.isMuted(),
      hoverBtn,
      heckles,
      lifetimeStats,
      touchEnabled: Boolean(gp.touchEnabled),
      padCount: gp.padCount || 0,
      padNames: gp.padNames || [],
      inputToast,
      suppressBarreled
    };

    GF_RENDER.render(ctx, view, screen === "playing" ? state : menuState(), ui);
    requestAnimationFrame(loop);
  }

  updateCursor();
  requestAnimationFrame(loop);
})();
