/* game.js — Phase 3 input, roster customizer, HBP brawl, dugout buff minigames, pitching, fielding & audio/VFX shell. */
(function () {
  "use strict";

  const canvas = document.getElementById("cv");
  const view = GF_RENDER.init(canvas);
  const ctx = view.ctx;

  const SFX = window.GF_SFX || { unlock() {}, play() {}, setAmbience() {}, isMuted: () => false, toggleMute: () => false };
  const STATS = window.GF_STATS || { load: () => ({}), recordPlay() {}, recordGameEnd() {} };
  const ROSTER = window.GF_ROSTER || null;

  const PITCH_KEYS = ["fastball", "sinker", "slider", "curve", "changeup"];

  let roster = ROSTER ? ROSTER.load() : null;
  let state = GF_SIM.createGame({ roster });
  let screen = "title"; // "title" | "customizer" | "playing"
  let custIdx = 0;

  let swingMode = "contact"; // "contact" | "power" | "bunt"
  let lastNonBuntMode = "contact";
  let bpPitchFilter = "all";

  let pciX = 0;
  let pciY = 0;
  let aimX = 0;
  let aimY = 0;
  let fieldX = 480;
  let fieldY = 300;
  let hasMouseAim = false;
  let hasMouseField = false;

  let hoverBtn = null;
  let lifetimeStats = STATS.load();
  let heckles = []; // [{ text, side, t, dur }]
  let keysDown = Object.create(null);

  let pendingSwing = false;
  let pendingSwingType = null;
  let pendingSteal = false;
  let pendingPitchId = null;
  let pendingThrowBase = null;
  let pendingBean = false;
  let pendingSkip = false;
  let pendingPunchL = false;
  let pendingPunchR = false;
  let brawlBtnDuckT = 0;

  let spaceHeld = false;
  let fHeld = false;
  let mouseHeld = false;
  let lastWheelSlice = -1;

  function clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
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
    if (state.half !== "top" || state.mode === "bp") return false;
    const b = state.bases && state.bases[0];
    return Boolean(b && ((b[0] && !b[1]) || (b[1] && !b[2])));
  }

  function clearHeldInputs() {
    spaceHeld = false;
    fHeld = false;
    mouseHeld = false;
    pendingSwing = false;
    pendingSteal = false;
    pendingPitchId = null;
    pendingThrowBase = null;
    pendingBean = false;
    pendingSkip = false;
    pendingPunchL = false;
    pendingPunchR = false;
    brawlBtnDuckT = 0;
  }

  function startMode(mode) {
    SFX.unlock();
    SFX.play({ type: "ui_click" });
    FX.clear();
    heckles = [];
    clearHeldInputs();
    screen = "playing";
    if (swingMode === "bunt") swingMode = lastNonBuntMode;
    if (ROSTER) roster = ROSTER.load();
    state = GF_SIM.createGame({
      mode,
      pitchFilter: mode === "bp" ? bpPitchFilter : "all",
      roster,
      batterIdx: mode === "bp" ? custIdx : 0
    });
    state.swingType = swingMode;
    SFX.setAmbience(true);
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
    screen = "title";
    lifetimeStats = STATS.load();
    SFX.setAmbience(false);
    updateCursor();
  }

  function triggerAction(overrideSwingType) {
    if (screen !== "playing" || state.status !== "playing") return;
    SFX.unlock();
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
      cust_name_prev: ["name", -1], cust_name_next: ["name", 1],
      cust_num_prev: ["num", -1],   cust_num_next: ["num", 1],
      cust_skin_prev: ["skin", -1], cust_skin_next: ["skin", 1],
      cust_hair_prev: ["facialHair", -1], cust_hair_next: ["facialHair", 1],
      cust_eye_prev: ["eyewear", -1],     cust_eye_next: ["eyewear", 1],
      cust_stance_prev: ["stance", -1],   cust_stance_next: ["stance", 1]
    };
    if (fieldMap[id]) {
      ROSTER.cyclePlayerField(roster, custIdx, fieldMap[id][0], fieldMap[id][1]);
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
      const parts = id.split("_"); // cust, stat, contact, minus/plus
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
    if (id.indexOf("cust_") === 0) return handleCustomizerButton(id);
    if (id === "open_customizer") { openCustomizer(); return true; }
    if (id === "play_game" || id === "rematch") { startMode("game"); return true; }
    if (id === "play_bp") { startMode("bp"); return true; }
    if (id === "exit_bp" || id === "go_title") { goToTitle(); return true; }
    if (id === "mute") { toggleMute(); return true; }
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
    const isActivePlay = screen === "playing" && state.status === "playing" && state.phase !== "dugoutGame";
    canvas.classList.toggle("playing", isActivePlay && !hoverBtn);
    canvas.classList.toggle("hover-btn", Boolean(hoverBtn));
  }

  function updatePointerCoords(clientX, clientY) {
    const pt = GF_RENDER.toStage(clientX, clientY);
    hoverBtn = GF_RENDER.hitButton(pt.x, pt.y);
    if (screen === "playing" && state.status === "playing") {
      pciX = pt.pciX;
      pciY = pt.pciY;
      aimX = clamp(pt.pciX, -1.35, 1.35);
      aimY = clamp(pt.pciY, -1.35, 1.35);
      fieldX = clamp(pt.worldX !== undefined ? pt.worldX : pt.x, -40, 1000);
      fieldY = clamp(pt.worldY !== undefined ? pt.worldY : pt.y, 160, 560);
      hasMouseAim = true;
      hasMouseField = true;
    }
    updateCursor();
    return pt;
  }

  // ---------- Pointer / Mouse Input ----------
  canvas.addEventListener("mousemove", (e) => {
    updatePointerCoords(e.clientX, e.clientY);
  });

  canvas.addEventListener("mousedown", (e) => {
    SFX.unlock();
    const pt = updatePointerCoords(e.clientX, e.clientY);
    const btn = GF_RENDER.hitButton(pt.x, pt.y);
    if (btn && e.button === 0) {
      handleButton(btn);
      return;
    }
    if (screen === "customizer") return;
    if (screen === "title" && e.button === 0) {
      startMode("game");
      return;
    }
    if (screen === "playing" && state.status === "playing") {
      if (state.phase === "brawl") {
        if (e.button === 0) pendingPunchL = true;
        else if (e.button === 2) pendingPunchR = true;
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
    if (e.button === 0) mouseHeld = false;
  });

  canvas.addEventListener("contextmenu", (e) => {
    e.preventDefault();
  });

  // Touch support for mobile/tablet browsers
  canvas.addEventListener("touchstart", (e) => {
    if (!e.touches || !e.touches.length) return;
    e.preventDefault();
    SFX.unlock();
    const t0 = e.touches[0];
    const pt = updatePointerCoords(t0.clientX, t0.clientY);
    const btn = GF_RENDER.hitButton(pt.x, pt.y);
    if (btn) { handleButton(btn); return; }
    if (screen === "customizer") return;
    if (screen === "title") { startMode("game"); return; }
    if (screen === "playing" && state.status === "playing") {
      mouseHeld = true;
      triggerAction(swingMode);
    }
  }, { passive: false });

  canvas.addEventListener("touchmove", (e) => {
    if (!e.touches || !e.touches.length) return;
    e.preventDefault();
    const t0 = e.touches[0];
    updatePointerCoords(t0.clientX, t0.clientY);
  }, { passive: false });

  canvas.addEventListener("touchend", () => {
    mouseHeld = false;
  });

  window.addEventListener("blur", () => {
    spaceHeld = false;
    fHeld = false;
    mouseHeld = false;
    keysDown = Object.create(null);
  });

  // ---------- Keyboard Input ----------
  document.addEventListener("keydown", (e) => {
    keysDown[e.code] = true;
    if (e.repeat) return;

    const k = e.key;
    if (k === "m" || k === "M") { toggleMute(); return; }

    if (screen === "customizer") {
      if (k === "Escape" || k === "Enter") { goToTitle(); }
      return;
    }

    if (screen === "title") {
      if (k === " " || k === "Enter") { e.preventDefault(); startMode("game"); }
      else if (k === "b" || k === "B") { startMode("bp"); }
      else if (k === "c" || k === "C") { openCustomizer(); }
      return;
    }

    if (state.status === "gameOver") {
      if (k === "r" || k === "R" || k === " ") { e.preventDefault(); startMode("game"); }
      else if (k === "b" || k === "B") { startMode("bp"); }
      else if (k === "c" || k === "C") { openCustomizer(); }
      else if (k === "t" || k === "T" || k === "Escape") { goToTitle(); }
      return;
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
      if (k === "Escape") { goToTitle(); return; }
      if (k === "j" || k === "J" || k === " ") { e.preventDefault(); pendingPunchL = true; return; }
      if (k === "k" || k === "K") { pendingPunchR = true; return; }
      return;
    }

    if (k === "p" || k === "P") { toggleContactPower(); return; }
    if (k === "Escape") { goToTitle(); return; }

    // X: Intentional Brushback / Bean Pitch in pitchSelect
    if ((k === "x" || k === "X") && state.phase === "pitchSelect") {
      SFX.unlock();
      SFX.play({ type: "ui_click" });
      pendingBean = true;
      return;
    }

    // Number keys 1-5: Select pitch in pitchSelect OR target throw base (1-4) in fieldPlay
    if (k >= "1" && k <= "5") {
      const idx = Number(k) - 1;
      if (state.phase === "pitchSelect") {
        selectPitch(PITCH_KEYS[idx]);
        return;
      }
      if (state.phase === "fieldPlay" && idx < 4) {
        selectThrowBase(idx + 1);
        return;
      }
    }

    // B: Toggle Bunt stance when batting
    if ((k === "b" || k === "B") && (state.half === "top" || state.mode === "bp")) {
      toggleBuntMode();
      return;
    }

    // S: Arm steal when runner can steal (otherwise WASD PCI down still works in stepKeyboardAim)
    if ((k === "s" || k === "S") && canPlayerSteal() && !state.stealArmed && !state.stealActive) {
      armSteal();
      return;
    }

    if (k === " ") {
      e.preventDefault();
      spaceHeld = true;
      triggerAction(e.shiftKey ? "power" : swingMode);
    }
  });

  document.addEventListener("keyup", (e) => {
    keysDown[e.code] = false;
    if (e.key === " ") spaceHeld = false;
    if (e.key === "f" || e.key === "F") fHeld = false;
  });

  // ---------- Event Bridge: Sim Events -> SFX, VFX, Heckles, Stats ----------
  function spawnHeckle(text, side) {
    if (!text) return;
    const mappedSide = side === "crowd" ? "crowd" : (Math.random() < 0.5 ? "left" : "right");
    heckles.push({ text, side: mappedSide, t: 0, dur: 2.3 });
    if (heckles.length > 3) heckles.shift();
  }

  function baseStagePos(baseNum) {
    if (baseNum === 1) return [700, 392];
    if (baseNum === 2) return [480, 262];
    if (baseNum === 3) return [260, 392];
    return [480, 520];
  }

  function processEvents() {
    if (!state.events || !state.events.length) return;
    const evs = state.events.splice(0, state.events.length);
    for (let i = 0; i < evs.length; i++) {
      const ev = evs[i];
      if (!ev || !ev.type) continue;

      // 1. Audio (with clean mapping for dugout_action -> dugout_flip)
      if (ev.type === "dugout_action") {
        if (ev.kind === "bottle_flip") SFX.play({ type: "dugout_flip" });
        else if (ev.kind === "wheel") SFX.play({ type: "dugout_tick" });
      } else {
        SFX.play(ev);
      }

      // 2. Lifetime stats persistence
      if (ev.type === "game_over") {
        lifetimeStats = STATS.recordGameEnd(ev.winner, ev.score, ev.stats);
        SFX.setAmbience(false);
        updateCursor();
      } else {
        lifetimeStats = STATS.recordPlay(ev, state.mode);
      }

      // 3. Visual FX & Camera Juice
      if (ev.type === "contact") {
        const ix = 480 + (state.lastPitchDot ? (state.lastPitchDot.x || 0) * 56 : 0);
        const iy = 462 + (state.lastPitchDot ? (state.lastPitchDot.y || 0) * 61 : 0);
        const isHR = (ev.adv || 0) >= 4;
        if (ev.barreled || ev.quality === "barreled") {
          FX.hitStop(isHR ? 0.095 : 0.07);
          FX.barrelImpact(ix, iy, isHR);
        } else if (ev.quality === "perfect" || ev.quality === "good") {
          if (isHR) FX.hitStop(0.055);
          FX.solidImpact(ix, iy, isHR);
        } else if (ev.quality === "foul") {
          FX.burst(10, 140, { x: ix, y: iy, color: "#fff59d", life: 0.35, kind: "spark", size: 2.2 });
        }
      } else if (ev.type === "bunt_contact") {
        FX.burst(10, 75, { x: 480, y: 505, color: "#d7a86e", life: 0.38, kind: "smoke", size: 5 });
      } else if (ev.type === "hbp") {
        if (FX.hbpImpact) FX.hbpImpact(534, 468);
      } else if (ev.type === "brawl_hit") {
        const b = state.brawl;
        const bx = b ? (480 + (ev.target === "cpu" ? b.cpuX : b.youX) * 260) : 480;
        if (FX.brawlPunch) FX.brawlPunch(bx, 355, Boolean(ev.counter));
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
      } else if (ev.type === "throw_release") {
        const fp = state.fieldPlay;
        if (ev.quality === "laser" && fp && FX.laserThrow) {
          FX.laserThrow(fp.fx, fp.fy);
          FX.shake(4, 0.12);
        }
      } else if (ev.type === "double_play") {
        FX.shake(6.5, 0.22);
        FX.flash("#00e5ff", 0.16, 0.22);
        FX.burst(24, 210, { x: 480, y: 262, color: "#00e5ff", life: 0.55, kind: "spark", size: 3 });
      } else if (ev.type === "steal_result") {
        const bp = baseStagePos(ev.toBase || 2);
        FX.burst(14, 120, { x: bp[0], y: bp[1], color: ev.safe ? "#ffd54f" : "#ff6b6b", life: 0.45, kind: ev.safe ? "spark" : "smoke", size: ev.safe ? 2.6 : 6 });
        if (ev.safe) FX.shake(3.5, 0.12);
      } else if (ev.type === "field_result") {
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
      } else if (ev.type === "heckle") {
        spawnHeckle(ev.text, ev.side);
      }
    }
  }

  function stepKeyboardAim(dt) {
    if (screen !== "playing" || state.status !== "playing") return;
    if (state.phase === "brawl" || state.phase === "dugoutGame") return;
    let dx = 0, dy = 0;
    if (keysDown.ArrowLeft || keysDown.KeyA) dx -= 1;
    if (keysDown.ArrowRight || keysDown.KeyD) dx += 1;
    if (keysDown.ArrowUp || keysDown.KeyW) dy -= 1;
    if (keysDown.ArrowDown || keysDown.KeyS) dy += 1;
    if (!dx && !dy) return;

    if (state.phase === "fieldPlay") {
      const spd = 280;
      fieldX = clamp(fieldX + dx * spd * dt, -40, 1000);
      fieldY = clamp(fieldY + dy * spd * dt, 160, 560);
      hasMouseField = true;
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

  function menuState() {
    return {
      mode: "game",
      status: "playing",
      inning: 1,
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

    if (brawlBtnDuckT > 0) brawlBtnDuckT = Math.max(0, brawlBtnDuckT - dt);
    stepKeyboardAim(dt);

    // Advance dugout/crowd heckle bubbles
    for (let i = heckles.length - 1; i >= 0; i--) {
      heckles[i].t += dt;
      if (heckles[i].t >= heckles[i].dur) heckles.splice(i, 1);
    }

    if (screen === "playing") {
      if (!FX.isFrozen || !FX.isFrozen()) {
        const moveX = (keysDown.KeyD || keysDown.ArrowRight ? 1 : 0) - (keysDown.KeyA || keysDown.ArrowLeft ? 1 : 0);
        const duck = Boolean(keysDown.KeyS || keysDown.ArrowDown || brawlBtnDuckT > 0) && !keysDown.KeyW && !keysDown.ArrowUp;

        const input = {
          swing: pendingSwing,
          hold: spaceHeld || fHeld || mouseHeld,
          swingType: pendingSwingType || swingMode,
          pciX,
          pciY,
          pitchFilter: state.mode === "bp" ? bpPitchFilter : "all",
          moveX,
          duck,
          punchL: pendingPunchL,
          punchR: pendingPunchR
        };
        if (hasMouseAim) {
          input.aimX = aimX;
          input.aimY = aimY;
        }
        if (hasMouseField) {
          input.fieldX = fieldX;
          input.fieldY = fieldY;
        }
        if (pendingSteal) input.steal = true;
        if (pendingPitchId) input.pitchId = pendingPitchId;
        if (pendingThrowBase !== null) input.throwBase = pendingThrowBase;
        if (pendingBean) input.bean = true;
        if (pendingSkip) input.skip = true;

        pendingSwing = false;
        pendingSwingType = null;
        pendingSteal = false;
        pendingPitchId = null;
        pendingThrowBase = null;
        pendingBean = false;
        pendingSkip = false;
        pendingPunchL = false;
        pendingPunchR = false;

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
      custIdx,
      roster,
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
      lifetimeStats
    };

    GF_RENDER.render(ctx, view, screen === "playing" ? state : menuState(), ui);
    requestAnimationFrame(loop);
  }

  updateCursor();
  requestAnimationFrame(loop);
})();
