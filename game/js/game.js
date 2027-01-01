/* game.js — Phase 1 input, audio/VFX bridge, BP & lifetime stats shell for "Five Inning Slugger". */
(function () {
  "use strict";

  const canvas = document.getElementById("cv");
  const view = GF_RENDER.init(canvas);
  const ctx = view.ctx;

  const SFX = window.GF_SFX || { unlock() {}, play() {}, setAmbience() {}, isMuted: () => false, toggleMute: () => false };
  const STATS = window.GF_STATS || { load: () => ({}), recordPlay() {}, recordGameEnd() {} };

  let state = GF_SIM.createGame();
  let screen = "title"; // "title" | "playing"
  let swingMode = "contact"; // "contact" | "power"
  let bpPitchFilter = "all";
  let pciX = 0;
  let pciY = 0;
  let hoverBtn = null;
  let lifetimeStats = STATS.load();
  let heckles = []; // [{ text, side, t, dur }]
  let keysDown = Object.create(null);

  let pendingSwing = false;
  let pendingSwingType = null;

  function clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
  }

  function startMode(mode) {
    SFX.unlock();
    SFX.play({ type: "ui_click" });
    FX.clear();
    heckles = [];
    screen = "playing";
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
    lifetimeStats = STATS.load();
    SFX.setAmbience(false);
    updateCursor();
  }

  function triggerSwing(overrideType) {
    if (screen !== "playing" || state.status !== "playing") return;
    SFX.unlock();
    pendingSwing = true;
    pendingSwingType = overrideType || swingMode;
  }

  function toggleSwingMode() {
    swingMode = swingMode === "contact" ? "power" : "contact";
    state.swingType = swingMode;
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
    if (id === "swing_mode") { toggleSwingMode(); return true; }
    if (id.indexOf("filter_") === 0) {
      setBpFilter(id.slice("filter_".length));
      return true;
    }
    return false;
  }

  function updateCursor() {
    const isActivePlay = screen === "playing" && state.status === "playing";
    canvas.classList.toggle("playing", isActivePlay && !hoverBtn);
    canvas.classList.toggle("hover-btn", Boolean(hoverBtn));
  }

  // ---------- Pointer / Mouse Input ----------
  canvas.addEventListener("mousemove", (e) => {
    const pt = GF_RENDER.toStage(e.clientX, e.clientY);
    hoverBtn = GF_RENDER.hitButton(pt.x, pt.y);
    if (screen === "playing" && state.status === "playing") {
      pciX = pt.pciX;
      pciY = pt.pciY;
    }
    updateCursor();
  });

  canvas.addEventListener("mousedown", (e) => {
    SFX.unlock();
    const pt = GF_RENDER.toStage(e.clientX, e.clientY);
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
      pciX = pt.pciX;
      pciY = pt.pciY;
      if (e.button === 2) {
        triggerSwing("power");
      } else if (e.button === 0) {
        triggerSwing(e.shiftKey ? "power" : swingMode);
      }
    }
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
    const pt = GF_RENDER.toStage(t0.clientX, t0.clientY);
    const btn = GF_RENDER.hitButton(pt.x, pt.y);
    if (btn) { handleButton(btn); return; }
    if (screen === "title") { startMode("game"); return; }
    if (screen === "playing" && state.status === "playing") {
      pciX = pt.pciX;
      pciY = pt.pciY;
      triggerSwing(swingMode);
    }
  }, { passive: false });

  canvas.addEventListener("touchmove", (e) => {
    if (!e.touches || !e.touches.length) return;
    e.preventDefault();
    const t0 = e.touches[0];
    const pt = GF_RENDER.toStage(t0.clientX, t0.clientY);
    if (screen === "playing" && state.status === "playing") {
      pciX = pt.pciX;
      pciY = pt.pciY;
    }
  }, { passive: false });

  // ---------- Keyboard Input ----------
  document.addEventListener("keydown", (e) => {
    keysDown[e.code] = true;
    if (e.repeat) return;

    const k = e.key;
    if (k === "m" || k === "M") { toggleMute(); return; }
    if (k === "p" || k === "P") { toggleSwingMode(); return; }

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

    if (k === " ") {
      e.preventDefault();
      triggerSwing(e.shiftKey ? "power" : swingMode);
    }
  });

  document.addEventListener("keyup", (e) => {
    keysDown[e.code] = false;
  });

  // ---------- Event Bridge: Sim Events -> SFX, VFX, Heckles, Stats ----------
  function spawnHeckle(text, side) {
    if (!text) return;
    const mappedSide = side === "crowd" ? "crowd" : (Math.random() < 0.5 ? "left" : "right");
    heckles.push({ text, side: mappedSide, t: 0, dur: 2.3 });
    if (heckles.length > 3) heckles.shift();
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
      } else if (ev.type === "field_result") {
        if (ev.outcome === "out") {
          FX.burst(16, 170, { x: 642, y: 270, color: "#69f0ae", life: 0.45, kind: "spark", size: 2.6 });
          FX.shake(4, 0.14);
        } else if (ev.outcome === "hr" || ev.outcome === "drop") {
          FX.shake(7, 0.24);
          FX.flash("#ff5252", 0.18, 0.25);
        }
      } else if (ev.type === "heckle") {
        spawnHeckle(ev.text, ev.side);
      }
    }
  }

  function stepKeyboardPci(dt) {
    if (screen !== "playing" || state.status !== "playing") return;
    const speed = 2.6;
    let dx = 0, dy = 0;
    if (keysDown.ArrowLeft || keysDown.KeyA) dx -= 1;
    if (keysDown.ArrowRight || keysDown.KeyD) dx += 1;
    if (keysDown.ArrowUp || keysDown.KeyW) dy -= 1;
    if (keysDown.ArrowDown || keysDown.KeyS) dy += 1;
    if (dx || dy) {
      pciX = clamp(pciX + dx * speed * dt, -1.5, 1.5);
      pciY = clamp(pciY + dy * speed * dt, -1.5, 1.5);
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

    stepKeyboardPci(dt);

    // Advance dugout/crowd heckle bubbles
    for (let i = heckles.length - 1; i >= 0; i--) {
      heckles[i].t += dt;
      if (heckles[i].t >= heckles[i].dur) heckles.splice(i, 1);
    }

    if (screen === "playing") {
      if (!FX.isFrozen || !FX.isFrozen()) {
        const input = {
          swing: pendingSwing,
          swingType: pendingSwingType || swingMode,
          pciX,
          pciY,
          pitchFilter: state.mode === "bp" ? bpPitchFilter : "all"
        };
        pendingSwing = false;
        pendingSwingType = null;
        GF_SIM.step(state, input, dt);
        processEvents();
      }
    }

    const ui = {
      pciX,
      pciY,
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
