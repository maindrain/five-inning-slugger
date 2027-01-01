/* game.js — Phase 2 input, audio/VFX bridge, cursor-fight pitching, interactive fielding & small-ball shell. */
(function () {
  "use strict";

  const canvas = document.getElementById("cv");
  const view = GF_RENDER.init(canvas);
  const ctx = view.ctx;

  const SFX = window.GF_SFX || { unlock() {}, play() {}, setAmbience() {}, isMuted: () => false, toggleMute: () => false };
  const STATS = window.GF_STATS || { load: () => ({}), recordPlay() {}, recordGameEnd() {} };

  const PITCH_KEYS = ["fastball", "sinker", "slider", "curve", "changeup"];

  let state = GF_SIM.createGame();
  let screen = "title"; // "title" | "playing"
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

  let spaceHeld = false;
  let mouseHeld = false;

  function clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
  }

  function isInThrowChargeStage() {
    return screen === "playing" && state.status === "playing" &&
      state.phase === "fieldPlay" && state.fieldPlay && state.fieldPlay.stage === "throw";
  }

  function canPlayerSteal() {
    if (screen !== "playing" || state.status !== "playing") return false;
    if (state.half !== "top" || state.mode === "bp") return false;
    const b = state.bases && state.bases[0];
    return Boolean(b && ((b[0] && !b[1]) || (b[1] && !b[2])));
  }

  function startMode(mode) {
    SFX.unlock();
    SFX.play({ type: "ui_click" });
    FX.clear();
    heckles = [];
    screen = "playing";
    spaceHeld = false;
    mouseHeld = false;
    pendingSwing = false;
    pendingSteal = false;
    pendingPitchId = null;
    pendingThrowBase = null;
    if (swingMode === "bunt") swingMode = lastNonBuntMode;
    state = GF_SIM.createGame({ mode, pitchFilter: mode === "bp" ? bpPitchFilter : "all" });
    state.swingType = swingMode;
    SFX.setAmbience(true);
    updateCursor();
  }

  function goToTitle() {
    SFX.unlock();
    SFX.play({ type: "ui_click" });
    FX.clear();
    heckles = [];
    screen = "title";
    spaceHeld = false;
    mouseHeld = false;
    lifetimeStats = STATS.load();
    SFX.setAmbience(false);
    updateCursor();
  }

  function triggerAction(overrideSwingType) {
    if (screen !== "playing" || state.status !== "playing") return;
    SFX.unlock();
    // In fieldPlay throw stage, Hold-SPACE / Hold-LMB charges the throw meter cleanly without instant quick-tap release
    if (isInThrowChargeStage()) return;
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

  function handleButton(id) {
    if (!id) return false;
    if (id === "play_game" || id === "rematch") { startMode("game"); return true; }
    if (id === "play_bp") { startMode("bp"); return true; }
    if (id === "exit_bp" || id === "go_title") { goToTitle(); return true; }
    if (id === "mute") { toggleMute(); return true; }
    if (id === "swing_mode") { toggleContactPower(); return true; }
    if (id === "bunt_mode") { toggleBuntMode(); return true; }
    if (id === "steal") { armSteal(); return true; }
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
    const isActivePlay = screen === "playing" && state.status === "playing";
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
    if (screen === "title" && e.button === 0) {
      startMode("game");
      return;
    }
    if (screen === "playing" && state.status === "playing") {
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
    mouseHeld = false;
    keysDown = Object.create(null);
  });

  // ---------- Keyboard Input ----------
  document.addEventListener("keydown", (e) => {
    keysDown[e.code] = true;
    if (e.repeat) return;

    const k = e.key;
    if (k === "m" || k === "M") { toggleMute(); return; }
    if (k === "p" || k === "P") { toggleContactPower(); return; }

    if (screen === "title") {
      if (k === " " || k === "Enter") { e.preventDefault(); startMode("game"); }
      else if (k === "b" || k === "B") { startMode("bp"); }
      return;
    }

    if (state.status === "gameOver") {
      if (k === "r" || k === "R" || k === " ") { e.preventDefault(); startMode("game"); }
      else if (k === "b" || k === "B") { startMode("bp"); }
      else if (k === "t" || k === "T" || k === "Escape") { goToTitle(); }
      return;
    }

    if (k === "Escape") {
      goToTitle();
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

      // 1. Audio
      SFX.play(ev);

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
      } else if (ev.type === "pitch_lock") {
        if (ev.accuracy === "dot" && state.cpuPitch && FX.dotLock) {
          const dx = 480 + (state.cpuPitch.finalX || 0) * 56;
          const dy = 462 + (state.cpuPitch.finalY || 0) * 61;
          FX.dotLock(dx, dy);
        }
      } else if (ev.type === "dive") {
        const fp = state.fieldPlay;
        if (fp && FX.diveSpray) {
          FX.diveSpray(fp.fx, fp.fy, fp.diveDx || 1, fp.diveDy || 0);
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

  function titleState() {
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
      _title: true
    };
  }

  // ---------- Main Animation Loop ----------
  let last = performance.now();
  function loop(now) {
    const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
    last = now;

    stepKeyboardAim(dt);

    // Advance dugout/crowd heckle bubbles
    for (let i = heckles.length - 1; i >= 0; i--) {
      heckles[i].t += dt;
      if (heckles[i].t >= heckles[i].dur) heckles.splice(i, 1);
    }

    if (screen === "playing") {
      if (!FX.isFrozen || !FX.isFrozen()) {
        const input = {
          swing: pendingSwing,
          hold: spaceHeld || mouseHeld,
          swingType: pendingSwingType || swingMode,
          pciX,
          pciY,
          pitchFilter: state.mode === "bp" ? bpPitchFilter : "all"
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

        pendingSwing = false;
        pendingSwingType = null;
        pendingSteal = false;
        pendingPitchId = null;
        pendingThrowBase = null;

        GF_SIM.step(state, input, dt);
        processEvents();
      }
    }

    const ui = {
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

    GF_RENDER.render(ctx, view, screen === "title" ? titleState() : state, ui);
    requestAnimationFrame(loop);
  }

  updateCursor();
  requestAnimationFrame(loop);
})();
