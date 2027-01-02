/* input.js — Unified HTML5 Gamepad (P1 + P2) & Mobile Touchscreen Virtual Controls for Slug City.
   Zero dependencies, Node-safe (CommonJS + window.GF_INPUT), multi-touch & safe-area aware. */
(function (root) {
  "use strict";

  const PITCH_IDS = ["fastball", "sinker", "slider", "curve", "changeup"];
  const STICK_DEADZONE = 0.16;
  const TOUCH_DEADZONE = 0.10;
  const AIM_LIMIT = 1.35;
  const FIELD_MIN_X = 60;
  const FIELD_MAX_X = 900;
  const FIELD_MIN_Y = 120;
  const FIELD_MAX_Y = 500;
  const TOAST_DURATION = 3.5;

  const hasWindow = typeof window !== "undefined";
  const hasDocument = typeof document !== "undefined";
  const hasNavigator = typeof navigator !== "undefined";

  function clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
  }

  function applyDeadzoneCurve(x, y, dz, power) {
    const mag = Math.hypot(x, y);
    if (mag <= dz || mag === 0) return { x: 0, y: 0, active: false, mag: 0 };
    const norm = clamp((mag - dz) / (1 - dz), 0, 1);
    // Gentle precision curve: responsive center for PCI/aim, full reach at rim
    const curved = 0.35 * norm + 0.65 * Math.pow(norm, power || 1.65);
    const scale = curved / mag;
    return {
      x: clamp(x * scale, -1, 1),
      y: clamp(y * scale, -1, 1),
      active: true,
      mag: curved
    };
  }

  function cleanPadName(raw, fallbackIdx) {
    if (!raw || typeof raw !== "string") return "GAMEPAD " + (fallbackIdx + 1);
    const stripped = raw.replace(/\s*\([^)]*\)/g, "").replace(/\s+/g, " ").trim();
    const label = stripped || raw.trim();
    return label.slice(0, 24).toUpperCase();
  }

  function detectTouchDevice() {
    if (!hasWindow) return false;
    try {
      if ("ontouchstart" in window) return true;
      if (hasNavigator && typeof navigator.maxTouchPoints === "number" && navigator.maxTouchPoints > 0) return true;
      if (typeof window.matchMedia === "function" && window.matchMedia("(pointer: coarse)").matches) return true;
    } catch (_) {}
    return false;
  }

  function createPlayerState() {
    return {
      aimX: 0,
      aimY: 0,
      fieldX: 480,
      fieldY: 300,
      swingMode: "contact",
      selectedPitchIdx: 0,
      springReturnT: 0,
      prevButtons: [],
      menuRepeatX: 0,
      menuRepeatY: 0,
      lastMenuX: 0,
      lastMenuY: 0,
      padBaseHeld: 0,
      padBaseHoldT: 0,
      padBaseCharging: false
    };
  }

  function createEmptyOutput(ps) {
    return {
      aimX: ps.aimX,
      aimY: ps.aimY,
      pciX: ps.aimX,
      pciY: ps.aimY,
      stickX: 0,
      stickY: 0,
      aimActive: false,
      swing: false,
      swingHeld: false,
      hold: false,
      swingMode: null,
      toggleSwingMode: false,
      bunt: false,
      steal: false,
      bean: false,
      pitchId: null,
      pitchDelta: 0,
      fieldX: ps.fieldX,
      fieldY: ps.fieldY,
      fieldMoveX: 0,
      fieldMoveY: 0,
      fieldActive: false,
      dive: false,
      throwBase: null,
      throwQuick: null,
      throwHold: null,
      throwRelease: null,
      brawlMove: null,
      moveX: 0,
      duck: false,
      brawlPunch: null,
      punchL: false,
      punchR: false,
      dugoutAction: false,
      dugoutSkip: false,
      skip: false,
      confirmHandoff: false
    };
  }

  // ---------- Internal Controller & Touch State ----------
  let initialized = false;
  let canvasRef = null;
  let currentContext = "hidden"; // "hidden" | "menu" | "batting" | "pitching" | "fielding" | "brawl" | "dugout" | "handoff"
  let currentOpts = {
    swingMode: "contact",
    selectedPitch: "fastball",
    stage: "",
    showSteal: false,
    controlMode: "manual",
    recommendedBase: 0,
    recTag: "",
    queuedBase: 0,
    threatBases: [],
    throwMeter: 0,
    throwCharging: false
  };

  let touchEnabled = detectTouchDevice();
  let lastTouchEventTs = 0;

  const players = [createPlayerState(), createPlayerState()];
  const mappedPadIndices = [-1, -1]; // physical navigator.getGamepads() index for P1, P2
  let knownConnectedIds = Object.create(null);
  let lastPadCount = 0;
  let connectedCount = 0;
  let padNames = [];
  let toastText = null;
  let toastTimer = 0;

  // Touch Virtual Joystick & Buttons state (drives P1)
  const touchStick = {
    touchId: null,
    mouseActive: false,
    x: 0,
    y: 0,
    active: false
  };

  // Touch Diamond Base-Throw Pad state (supports thumb-slide retargeting & tap vs hold)
  const touchDiamond = {
    touchId: null,
    mouseActive: false,
    base: 0,
    downAt: 0,
    charging: false
  };

  const touchEdges = {
    swing: false,
    toggleSwingMode: false,
    bunt: false,
    steal: false,
    bean: false,
    pitchId: null,
    dive: false,
    throwBase: null,
    throwQuick: null,
    throwRelease: null,
    jab: false,
    hook: false,
    dugoutAction: false,
    dugoutSkip: false,
    confirmHandoff: false
  };

  const touchHeld = {
    primary: new Set(),
    duck: new Set()
  };

  // DOM References
  let hudEl = null;
  let stickZoneEl = null;
  let stickBaseEl = null;
  let stickKnobEl = null;
  let stickLabelEl = null;
  let btnModeEl = null;
  let btnBuntEl = null;
  let btnStealEl = null;
  let btnPitchLockMainEl = null;
  let btnPitchLockSubEl = null;
  let btnDiveEl = null;
  let diamondPadEl = null;
  let diamondBaseEls = {};
  let btnDugoutMainEl = null;
  let btnDugoutSubEl = null;
  let pitchPillEls = [];

  function showToast(msg) {
    if (!msg) return;
    toastText = msg;
    toastTimer = TOAST_DURATION;
  }

  function getSafeGamepads() {
    if (!hasNavigator || typeof navigator.getGamepads !== "function") return [];
    try {
      const list = navigator.getGamepads();
      return list ? Array.prototype.slice.call(list) : [];
    } catch (_) {
      return [];
    }
  }

  function scanGamepads(announce) {
    const raw = getSafeGamepads();
    const active = [];
    for (let i = 0; i < raw.length; i++) {
      const gp = raw[i];
      if (gp && gp.connected) {
        active.push(gp);
      }
    }

    // Preserve stable P1/P2 assignment when possible
    const p0Still = mappedPadIndices[0] >= 0 ? active.find((g) => g.index === mappedPadIndices[0]) : null;
    const p1Still = mappedPadIndices[1] >= 0 ? active.find((g) => g.index === mappedPadIndices[1]) : null;

    let gp0 = p0Still || null;
    let gp1 = p1Still || null;

    for (let i = 0; i < active.length; i++) {
      const g = active[i];
      if (gp0 && g.index === gp0.index) continue;
      if (gp1 && g.index === gp1.index) continue;
      if (!gp0) gp0 = g;
      else if (!gp1) gp1 = g;
    }

    mappedPadIndices[0] = gp0 ? gp0.index : -1;
    mappedPadIndices[1] = gp1 ? gp1.index : -1;

    connectedCount = active.length;
    padNames = [];
    if (gp0) padNames.push(cleanPadName(gp0.id, 0));
    if (gp1) padNames.push(cleanPadName(gp1.id, 1));

    // Detect connection transitions even if gamepadconnected didn't fire before init
    const nextKnown = Object.create(null);
    for (let i = 0; i < active.length; i++) {
      nextKnown[active[i].index] = true;
    }

    if (announce && connectedCount !== lastPadCount) {
      if (connectedCount >= 2) {
        showToast("🎮 P1 + P2 CONTROLLERS READY");
      } else if (connectedCount === 1 && lastPadCount === 0) {
        showToast("🎮 CONTROLLER 1 CONNECTED");
      } else if (connectedCount < lastPadCount) {
        showToast(connectedCount === 1 ? "🎮 CONTROLLER 2 DISCONNECTED" : "🎮 CONTROLLER DISCONNECTED");
      }
    }

    knownConnectedIds = nextKnown;
    lastPadCount = connectedCount;
    return [gp0, gp1];
  }

  function isBtnPressed(gp, idx) {
    if (!gp || !gp.buttons || !gp.buttons[idx]) return false;
    const b = gp.buttons[idx];
    if (typeof b === "object") {
      return Boolean(b.pressed || (typeof b.value === "number" && b.value > 0.5));
    }
    return Boolean(b);
  }

  function getButtonState(gp, prevButtons, idx) {
    const down = isBtnPressed(gp, idx);
    const was = Boolean(prevButtons[idx]);
    return { down, edge: down && !was };
  }

  function stepMenuRepeat(ps, axisVal, axisKey, dt) {
    const dir = axisVal > 0.45 ? 1 : axisVal < -0.45 ? -1 : 0;
    const lastKey = axisKey === "x" ? "lastMenuX" : "lastMenuY";
    const repKey = axisKey === "x" ? "menuRepeatX" : "menuRepeatY";

    if (dir === 0) {
      ps[lastKey] = 0;
      ps[repKey] = 0;
      return 0;
    }
    if (dir !== ps[lastKey]) {
      ps[lastKey] = dir;
      ps[repKey] = 0.32; // initial repeat delay
      return dir;
    }
    ps[repKey] -= dt;
    if (ps[repKey] <= 0) {
      ps[repKey] = 0.14; // smooth repeat rate
      return dir;
    }
    return 0;
  }

  function clearTouchState() {
    touchStick.touchId = null;
    touchStick.mouseActive = false;
    touchStick.x = 0;
    touchStick.y = 0;
    touchStick.active = false;
    touchDiamond.touchId = null;
    touchDiamond.mouseActive = false;
    touchDiamond.base = 0;
    touchDiamond.downAt = 0;
    touchDiamond.charging = false;
    touchHeld.primary.clear();
    touchHeld.duck.clear();
    if (stickZoneEl) stickZoneEl.classList.remove("sc-active");
    if (stickKnobEl) stickKnobEl.style.transform = "translate3d(0px, 0px, 0px)";
    if (hudEl) {
      const pressed = hudEl.querySelectorAll(".sc-pressed");
      for (let i = 0; i < pressed.length; i++) pressed[i].classList.remove("sc-pressed");
    }
  }

  // ---------- DOM Virtual Controls Construction ----------
  function buildTouchHud() {
    if (!hasDocument || !document.body) return;
    if (hudEl && hudEl.parentNode) return;

    const existing = document.getElementById("sc-touch-hud");
    if (existing && existing.parentNode) {
      existing.parentNode.removeChild(existing);
    }

    const hud = document.createElement("div");
    hud.id = "sc-touch-hud";
    hud.className = "sc-hud sc-hidden";
    hud.setAttribute("data-ctx", "hidden");
    hud.setAttribute("aria-hidden", "true");

    hud.innerHTML =
      '<div id="sc-stick-zone" class="sc-stick-zone">' +
        '<div class="sc-stick-base">' +
          '<div class="sc-stick-cross"></div>' +
          '<div class="sc-stick-knob"></div>' +
        '</div>' +
        '<div class="sc-stick-label">AIM</div>' +
      '</div>' +
      '<div class="sc-actions">' +
        '<div class="sc-cluster sc-cluster-batting" data-for="batting">' +
          '<div class="sc-subrow">' +
            '<button type="button" class="sc-btn sc-btn-sm sc-btn-mode" data-act="mode">CON</button>' +
            '<button type="button" class="sc-btn sc-btn-sm sc-btn-bunt" data-act="bunt">BUNT</button>' +
            '<button type="button" class="sc-btn sc-btn-sm sc-btn-steal" data-act="steal">STEAL</button>' +
          '</div>' +
          '<button type="button" class="sc-btn sc-btn-primary sc-btn-gold" data-act="swing">' +
            '<span class="sc-btn-main">SWING</span>' +
            '<span class="sc-btn-sub">TAP</span>' +
          '</button>' +
        '</div>' +
        '<div class="sc-cluster sc-cluster-pitching" data-for="pitching">' +
          '<div class="sc-pitch-pills">' +
            '<button type="button" class="sc-pill" data-pitch="fastball">FB</button>' +
            '<button type="button" class="sc-pill" data-pitch="sinker">SI</button>' +
            '<button type="button" class="sc-pill" data-pitch="slider">SL</button>' +
            '<button type="button" class="sc-pill" data-pitch="curve">CB</button>' +
            '<button type="button" class="sc-pill" data-pitch="changeup">CH</button>' +
          '</div>' +
          '<div class="sc-pitch-main">' +
            '<button type="button" class="sc-btn sc-btn-sm sc-btn-bean" data-act="bean">BEAN</button>' +
            '<button type="button" class="sc-btn sc-btn-primary sc-btn-cyan" data-act="pitchLock">' +
              '<span class="sc-btn-main">LOCK</span>' +
              '<span class="sc-btn-sub">PITCH</span>' +
            '</button>' +
          '</div>' +
        '</div>' +
        '<div class="sc-cluster sc-cluster-fielding" data-for="fielding">' +
          '<div class="sc-field-row">' +
            '<button type="button" class="sc-btn sc-btn-med sc-btn-emerald sc-btn-dive" data-act="fieldDive">' +
              '<span class="sc-btn-main">DIVE</span>' +
              '<span class="sc-btn-sub">JUMP</span>' +
            '</button>' +
            '<div class="sc-diamond-pad" id="sc-diamond-pad">' +
              '<div class="sc-diamond-lines"></div>' +
              '<button type="button" class="sc-base-btn sc-base-2" data-base="2">' +
                '<span class="sc-base-lbl">2B</span>' +
                '<span class="sc-base-tag"></span>' +
              '</button>' +
              '<button type="button" class="sc-base-btn sc-base-3" data-base="3">' +
                '<span class="sc-base-lbl">3B</span>' +
                '<span class="sc-base-tag"></span>' +
              '</button>' +
              '<button type="button" class="sc-base-btn sc-base-1" data-base="1">' +
                '<span class="sc-base-lbl">1B</span>' +
                '<span class="sc-base-tag"></span>' +
              '</button>' +
              '<button type="button" class="sc-base-btn sc-base-4" data-base="4">' +
                '<span class="sc-base-lbl">HOME</span>' +
                '<span class="sc-base-tag"></span>' +
              '</button>' +
            '</div>' +
          '</div>' +
        '</div>' +
        '<div class="sc-cluster sc-cluster-brawl" data-for="brawl">' +
          '<div class="sc-brawl-row">' +
            '<button type="button" class="sc-btn sc-btn-med sc-btn-blue" data-act="duck">' +
              '<span class="sc-btn-main">DUCK</span>' +
              '<span class="sc-btn-sub">HOLD</span>' +
            '</button>' +
            '<button type="button" class="sc-btn sc-btn-med sc-btn-orange" data-act="hook">' +
              '<span class="sc-btn-main">HOOK</span>' +
              '<span class="sc-btn-sub">HEAVY</span>' +
            '</button>' +
            '<button type="button" class="sc-btn sc-btn-primary sc-btn-red" data-act="jab">' +
              '<span class="sc-btn-main">JAB</span>' +
              '<span class="sc-btn-sub">FAST</span>' +
            '</button>' +
          '</div>' +
        '</div>' +
        '<div class="sc-cluster sc-cluster-dugout" data-for="dugout">' +
          '<div class="sc-dugout-row">' +
            '<button type="button" class="sc-btn sc-btn-sm sc-btn-slate" data-act="dugoutSkip">SKIP</button>' +
            '<button type="button" class="sc-btn sc-btn-primary sc-btn-gold" data-act="dugoutGo">' +
              '<span class="sc-btn-main">GO</span>' +
              '<span class="sc-btn-sub">TAP / HOLD</span>' +
            '</button>' +
          '</div>' +
        '</div>' +
        '<div class="sc-cluster sc-cluster-handoff" data-for="handoff">' +
          '<button type="button" class="sc-btn sc-btn-primary sc-btn-gold sc-btn-ready" data-act="handoffReady">' +
            '<span class="sc-btn-main">READY!</span>' +
            '<span class="sc-btn-sub">TAP TO PLAY</span>' +
          '</button>' +
        '</div>' +
      '</div>';

    document.body.appendChild(hud);
    hudEl = hud;
    stickZoneEl = hud.querySelector("#sc-stick-zone");
    stickBaseEl = hud.querySelector(".sc-stick-base");
    stickKnobEl = hud.querySelector(".sc-stick-knob");
    stickLabelEl = hud.querySelector(".sc-stick-label");
    btnModeEl = hud.querySelector('[data-act="mode"]');
    btnBuntEl = hud.querySelector('[data-act="bunt"]');
    btnStealEl = hud.querySelector('[data-act="steal"]');
    btnPitchLockMainEl = hud.querySelector('[data-act="pitchLock"] .sc-btn-main');
    btnPitchLockSubEl = hud.querySelector('[data-act="pitchLock"] .sc-btn-sub');
    btnDiveEl = hud.querySelector('[data-act="fieldDive"]');
    diamondPadEl = hud.querySelector("#sc-diamond-pad");
    diamondBaseEls = {
      1: hud.querySelector('.sc-base-btn[data-base="1"]'),
      2: hud.querySelector('.sc-base-btn[data-base="2"]'),
      3: hud.querySelector('.sc-base-btn[data-base="3"]'),
      4: hud.querySelector('.sc-base-btn[data-base="4"]')
    };
    btnDugoutMainEl = hud.querySelector('[data-act="dugoutGo"] .sc-btn-main');
    btnDugoutSubEl = hud.querySelector('[data-act="dugoutGo"] .sc-btn-sub');
    pitchPillEls = Array.prototype.slice.call(hud.querySelectorAll(".sc-pill"));

    bindStickEvents();
    bindActionEvents();
    bindDiamondEvents();
    syncTouchHudDom();
  }

  function updateStickFromClient(clientX, clientY) {
    if (!stickBaseEl) return;
    const rect = stickBaseEl.getBoundingClientRect();
    const cx = rect.left + rect.width * 0.5;
    const cy = rect.top + rect.height * 0.5;
    const maxR = Math.max(24, rect.width * 0.42);
    let dx = (clientX - cx) / maxR;
    let dy = (clientY - cy) / maxR;
    const mag = Math.hypot(dx, dy);
    if (mag > 1) {
      dx /= mag;
      dy /= mag;
    }
    touchStick.x = dx;
    touchStick.y = dy;
    touchStick.active = true;
    if (stickKnobEl) {
      const px = (dx * maxR * 0.85).toFixed(1);
      const py = (dy * maxR * 0.85).toFixed(1);
      stickKnobEl.style.transform = "translate3d(" + px + "px, " + py + "px, 0px)";
    }
  }

  function releaseStick() {
    touchStick.touchId = null;
    touchStick.mouseActive = false;
    touchStick.x = 0;
    touchStick.y = 0;
    touchStick.active = false;
    if (stickZoneEl) stickZoneEl.classList.remove("sc-active");
    if (stickKnobEl) stickKnobEl.style.transform = "translate3d(0px, 0px, 0px)";
  }

  function bindStickEvents() {
    if (!stickZoneEl) return;

    stickZoneEl.addEventListener("touchstart", function (e) {
      lastTouchEventTs = Date.now();
      e.preventDefault();
      e.stopPropagation();
      if (touchStick.touchId !== null) return;
      const list = e.changedTouches;
      if (!list || !list.length) return;
      const t = list[0];
      touchStick.touchId = t.identifier;
      stickZoneEl.classList.add("sc-active");
      updateStickFromClient(t.clientX, t.clientY);
    }, { passive: false });

    stickZoneEl.addEventListener("touchmove", function (e) {
      if (touchStick.touchId === null) return;
      lastTouchEventTs = Date.now();
      e.preventDefault();
      e.stopPropagation();
      const list = e.changedTouches;
      for (let i = 0; i < list.length; i++) {
        if (list[i].identifier === touchStick.touchId) {
          updateStickFromClient(list[i].clientX, list[i].clientY);
          break;
        }
      }
    }, { passive: false });

    function onStickTouchEnd(e) {
      if (touchStick.touchId === null) return;
      lastTouchEventTs = Date.now();
      e.preventDefault();
      e.stopPropagation();
      const list = e.changedTouches;
      for (let i = 0; i < list.length; i++) {
        if (list[i].identifier === touchStick.touchId) {
          releaseStick();
          break;
        }
      }
    }

    stickZoneEl.addEventListener("touchend", onStickTouchEnd, { passive: false });
    stickZoneEl.addEventListener("touchcancel", onStickTouchEnd, { passive: false });

    // Desktop mouse fallback (when user toggles virtual touch overlay on desktop)
    stickZoneEl.addEventListener("mousedown", function (e) {
      if (Date.now() - lastTouchEventTs < 500) return;
      if (e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      touchStick.mouseActive = true;
      stickZoneEl.classList.add("sc-active");
      updateStickFromClient(e.clientX, e.clientY);
    });

    if (hasWindow) {
      window.addEventListener("mousemove", function (e) {
        if (!touchStick.mouseActive) return;
        updateStickFromClient(e.clientX, e.clientY);
      });
      window.addEventListener("mouseup", function () {
        if (!touchStick.mouseActive) return;
        releaseStick();
      });
    }
  }

  function handleActionDown(act, holdKey, id) {
    if (act === "swing") {
      touchEdges.swing = true;
      touchHeld.primary.add(id);
    } else if (act === "mode") {
      touchEdges.toggleSwingMode = true;
    } else if (act === "bunt") {
      touchEdges.bunt = true;
    } else if (act === "steal") {
      touchEdges.steal = true;
    } else if (act === "pitchLock") {
      touchEdges.swing = true;
      touchHeld.primary.add(id);
    } else if (act === "bean") {
      touchEdges.bean = true;
    } else if (act === "fieldDive") {
      touchEdges.dive = true;
    } else if (act === "jab") {
      touchEdges.jab = true;
    } else if (act === "hook") {
      touchEdges.hook = true;
    } else if (act === "duck") {
      touchHeld.duck.add(id);
    } else if (act === "dugoutGo") {
      touchEdges.dugoutAction = true;
      touchEdges.swing = true;
      touchHeld.primary.add(id);
    } else if (act === "dugoutSkip") {
      touchEdges.dugoutSkip = true;
    } else if (act === "handoffReady") {
      touchEdges.confirmHandoff = true;
      touchEdges.swing = true;
    }
    if (holdKey && touchHeld[holdKey]) {
      touchHeld[holdKey].add(id);
    }
  }

  function handleActionUp(act, id) {
    touchHeld.primary.delete(id);
    touchHeld.duck.delete(id);
  }

  function bindInteractiveEl(el, onDown, onUp) {
    const activeIds = new Set();

    function syncVisual() {
      el.classList.toggle("sc-pressed", activeIds.size > 0);
    }

    el.addEventListener("touchstart", function (e) {
      lastTouchEventTs = Date.now();
      e.preventDefault();
      e.stopPropagation();
      const list = e.changedTouches;
      for (let i = 0; i < list.length; i++) {
        const key = "t" + list[i].identifier;
        activeIds.add(key);
        onDown(key);
      }
      syncVisual();
    }, { passive: false });

    function onTouchEnd(e) {
      lastTouchEventTs = Date.now();
      e.preventDefault();
      e.stopPropagation();
      const list = e.changedTouches;
      for (let i = 0; i < list.length; i++) {
        const key = "t" + list[i].identifier;
        activeIds.delete(key);
        onUp(key);
      }
      syncVisual();
    }

    el.addEventListener("touchend", onTouchEnd, { passive: false });
    el.addEventListener("touchcancel", onTouchEnd, { passive: false });

    el.addEventListener("mousedown", function (e) {
      if (Date.now() - lastTouchEventTs < 500) return;
      if (e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      activeIds.add("mouse");
      onDown("mouse");
      syncVisual();
    });

    function onMouseEnd() {
      if (!activeIds.has("mouse")) return;
      activeIds.delete("mouse");
      onUp("mouse");
      syncVisual();
    }

    el.addEventListener("mouseup", onMouseEnd);
    el.addEventListener("mouseleave", onMouseEnd);
    if (hasWindow) {
      window.addEventListener("mouseup", onMouseEnd);
    }
  }

  function bindActionEvents() {
    if (!hudEl) return;
    const btns = hudEl.querySelectorAll(".sc-btn[data-act]");
    for (let i = 0; i < btns.length; i++) {
      const btn = btns[i];
      const act = btn.getAttribute("data-act");
      bindInteractiveEl(
        btn,
        function (id) { handleActionDown(act, null, id); },
        function (id) { handleActionUp(act, id); }
      );
    }

    for (let i = 0; i < pitchPillEls.length; i++) {
      const pill = pitchPillEls[i];
      const pitchId = pill.getAttribute("data-pitch");
      bindInteractiveEl(
        pill,
        function () {
          touchEdges.pitchId = pitchId;
          const idx = PITCH_IDS.indexOf(pitchId);
          if (idx >= 0) players[0].selectedPitchIdx = idx;
          currentOpts.selectedPitch = pitchId;
          syncTouchHudDom();
        },
        function () {}
      );
    }
  }

  function findDiamondBaseAt(clientX, clientY) {
    let bestBase = 0;
    let bestDist = 42;
    for (let b = 1; b <= 4; b++) {
      const el = diamondBaseEls[b];
      if (!el) continue;
      const r = el.getBoundingClientRect();
      if (!r || r.width <= 0) continue;
      const cx = r.left + r.width * 0.5;
      const cy = r.top + r.height * 0.5;
      const d = Math.hypot(clientX - cx, clientY - cy);
      if (d <= bestDist) {
        bestDist = d;
        bestBase = b;
      }
    }
    return bestBase;
  }

  function syncDiamondPressedDom() {
    for (let b = 1; b <= 4; b++) {
      const el = diamondBaseEls[b];
      if (el) el.classList.toggle("sc-pressed", touchDiamond.base === b);
    }
  }

  function bindDiamondEvents() {
    if (!diamondPadEl) return;

    function beginBasePress(baseNum) {
      if (!baseNum) return;
      touchDiamond.base = baseNum;
      touchDiamond.downAt = Date.now();
      touchDiamond.charging = false;
      touchEdges.throwBase = baseNum;
      syncDiamondPressedDom();
    }

    function moveBasePress(clientX, clientY) {
      const nextBase = findDiamondBaseAt(clientX, clientY);
      if (nextBase && nextBase !== touchDiamond.base) {
        touchDiamond.base = nextBase;
        touchEdges.throwBase = nextBase;
        syncDiamondPressedDom();
      }
    }

    function endBasePress() {
      const baseNum = touchDiamond.base;
      const heldMs = touchDiamond.downAt ? (Date.now() - touchDiamond.downAt) : 0;
      const wasCharging = touchDiamond.charging;
      touchDiamond.touchId = null;
      touchDiamond.mouseActive = false;
      touchDiamond.base = 0;
      touchDiamond.downAt = 0;
      touchDiamond.charging = false;
      syncDiamondPressedDom();
      if (!baseNum) return;
      touchEdges.throwBase = baseNum;
      if (wasCharging || heldMs >= 160) {
        touchEdges.throwRelease = baseNum;
      } else {
        touchEdges.throwQuick = baseNum;
      }
    }

    diamondPadEl.addEventListener("touchstart", function (e) {
      lastTouchEventTs = Date.now();
      e.preventDefault();
      e.stopPropagation();
      if (touchDiamond.touchId !== null) return;
      const list = e.changedTouches;
      if (!list || !list.length) return;
      const t0 = list[0];
      const baseNum = findDiamondBaseAt(t0.clientX, t0.clientY);
      if (!baseNum) return;
      touchDiamond.touchId = t0.identifier;
      beginBasePress(baseNum);
    }, { passive: false });

    diamondPadEl.addEventListener("touchmove", function (e) {
      if (touchDiamond.touchId === null) return;
      lastTouchEventTs = Date.now();
      e.preventDefault();
      e.stopPropagation();
      const list = e.changedTouches;
      for (let i = 0; i < list.length; i++) {
        if (list[i].identifier === touchDiamond.touchId) {
          moveBasePress(list[i].clientX, list[i].clientY);
          break;
        }
      }
    }, { passive: false });

    function onDiamondTouchEnd(e) {
      if (touchDiamond.touchId === null) return;
      lastTouchEventTs = Date.now();
      e.preventDefault();
      e.stopPropagation();
      const list = e.changedTouches;
      for (let i = 0; i < list.length; i++) {
        if (list[i].identifier === touchDiamond.touchId) {
          endBasePress();
          break;
        }
      }
    }

    diamondPadEl.addEventListener("touchend", onDiamondTouchEnd, { passive: false });
    diamondPadEl.addEventListener("touchcancel", onDiamondTouchEnd, { passive: false });

    diamondPadEl.addEventListener("mousedown", function (e) {
      if (Date.now() - lastTouchEventTs < 500) return;
      if (e.button !== 0) return;
      const baseNum = findDiamondBaseAt(e.clientX, e.clientY);
      if (!baseNum) return;
      e.preventDefault();
      e.stopPropagation();
      touchDiamond.mouseActive = true;
      beginBasePress(baseNum);
    });

    if (hasWindow) {
      window.addEventListener("mousemove", function (e) {
        if (!touchDiamond.mouseActive) return;
        moveBasePress(e.clientX, e.clientY);
      });
      window.addEventListener("mouseup", function () {
        if (!touchDiamond.mouseActive) return;
        endBasePress();
      });
    }
  }

  function syncTouchHudDom() {
    if (!hudEl) return;
    const isVisibleCtx = currentContext !== "hidden" && currentContext !== "menu" && currentContext !== "intro" && currentContext !== "paused";
    const visible = Boolean(touchEnabled && isVisibleCtx);

    hudEl.classList.toggle("sc-hidden", !visible);
    hudEl.setAttribute("data-ctx", visible ? currentContext : "hidden");
    hudEl.setAttribute("aria-hidden", visible ? "false" : "true");

    if (!visible) return;

    // Show thumbstick for contexts that steer/aim
    const showStick = currentContext === "batting" || currentContext === "pitching" ||
      currentContext === "fielding" || currentContext === "brawl";
    if (stickZoneEl) {
      stickZoneEl.style.display = showStick ? "" : "none";
      stickZoneEl.classList.toggle("sc-stick-dim", currentContext === "fielding" && currentOpts.controlMode === "auto_infield");
    }
    if (stickLabelEl) {
      if (currentContext === "batting") stickLabelEl.textContent = "AIM";
      else if (currentContext === "pitching") stickLabelEl.textContent = "TARGET";
      else if (currentContext === "fielding") stickLabelEl.textContent = currentOpts.controlMode === "auto_infield" ? "AUTO" : "MOVE";
      else if (currentContext === "brawl") stickLabelEl.textContent = "WEAVE";
    }

    // Batting contextual labels & states
    if (currentContext === "batting") {
      const mode = currentOpts.swingMode || players[0].swingMode || "contact";
      if (btnModeEl) {
        const isPower = mode === "power";
        btnModeEl.textContent = isPower ? "PWR" : "CON";
        btnModeEl.classList.toggle("sc-is-power", isPower);
      }
      if (btnBuntEl) {
        btnBuntEl.classList.toggle("sc-is-active", mode === "bunt");
      }
      if (btnStealEl) {
        const canSteal = currentOpts.showSteal !== false;
        btnStealEl.classList.toggle("sc-btn-invisible", !canSteal);
      }
    }

    // Pitching contextual labels & pitch pills
    if (currentContext === "pitching") {
      const sel = currentOpts.selectedPitch || PITCH_IDS[players[0].selectedPitchIdx] || "fastball";
      for (let i = 0; i < pitchPillEls.length; i++) {
        pitchPillEls[i].classList.toggle("sc-pill-active", pitchPillEls[i].getAttribute("data-pitch") === sel);
      }
      if (btnPitchLockMainEl && btnPitchLockSubEl) {
        const isFight = currentOpts.stage === "pitchFight" || currentOpts.stage === "fight";
        btnPitchLockMainEl.textContent = isFight ? "PITCH" : "LOCK";
        btnPitchLockSubEl.textContent = isFight ? "FIGHT DRIFT" : "TARGET";
      }
    }

    // Fielding Diamond Base Pad & Chase-Only DIVE button
    if (currentContext === "fielding") {
      const showDive = currentOpts.stage === "chase" && currentOpts.controlMode !== "auto_infield";
      if (btnDiveEl) {
        btnDiveEl.classList.toggle("sc-btn-invisible", !showDive);
      }
      const threats = Array.isArray(currentOpts.threatBases) ? currentOpts.threatBases : [];
      const recBase = Number(currentOpts.recommendedBase) || 0;
      const queuedBase = Number(currentOpts.queuedBase) || 0;
      const meter = clamp(Number(currentOpts.throwMeter) || 0, 0, 1);
      for (let b = 1; b <= 4; b++) {
        const el = diamondBaseEls[b];
        if (!el) continue;
        const isRec = recBase === b;
        const isQueued = queuedBase === b;
        const isThreat = typeof threats[b - 1] === "boolean" ? Boolean(threats[b - 1]) : (threats.indexOf(b) >= 0);
        const isCharging = Boolean((touchDiamond.charging && touchDiamond.base === b) || (currentOpts.throwCharging && (queuedBase === b || touchDiamond.base === b)));
        el.classList.toggle("is-rec", isRec);
        el.classList.toggle("is-queued", isQueued);
        el.classList.toggle("is-threat", isThreat);
        el.classList.toggle("is-charging", isCharging);
        el.style.setProperty("--charge", isCharging ? meter.toFixed(3) : "0");
        const tagEl = el.querySelector(".sc-base-tag");
        if (tagEl) {
          tagEl.textContent = isRec && currentOpts.recTag ? String(currentOpts.recTag).toUpperCase() : "";
        }
      }
    }

    // Dugout contextual label
    if (currentContext === "dugout" && btnDugoutMainEl && btnDugoutSubEl) {
      const isBubble = currentOpts.stage === "bubblegum";
      btnDugoutMainEl.textContent = isBubble ? "BLOW" : "GO";
      btnDugoutSubEl.textContent = isBubble ? "HOLD!" : "TAP / HOLD";
    }
  }

  // ---------- Per-Player Polling ----------
  function pollPlayer(padIdx, gp, dt, stateInfo, includeTouch) {
    const ps = players[padIdx];
    const out = createEmptyOutput(ps);
    const ctx = (stateInfo && stateInfo.context) || currentContext;
    const stage = (stateInfo && (stateInfo.stage || stateInfo.phase)) || currentOpts.stage || "";

    // Sync tracked swingMode & pitch selection if provided externally
    if (stateInfo && stateInfo.swingMode && (stateInfo.swingMode === "contact" || stateInfo.swingMode === "power" || stateInfo.swingMode === "bunt")) {
      ps.swingMode = stateInfo.swingMode;
    } else if (padIdx === 0 && currentOpts.swingMode) {
      ps.swingMode = currentOpts.swingMode;
    }
    if (stateInfo && typeof stateInfo.selectedPitch === "string") {
      const pi = PITCH_IDS.indexOf(stateInfo.selectedPitch);
      if (pi >= 0) ps.selectedPitchIdx = pi;
    } else if (padIdx === 0 && currentOpts.selectedPitch) {
      const pi = PITCH_IDS.indexOf(currentOpts.selectedPitch);
      if (pi >= 0) ps.selectedPitchIdx = pi;
    }

    let rawX = 0;
    let rawY = 0;
    let dpadX = 0;
    let dpadY = 0;
    let stickActive = false;
    let usedAnalog = false;
    let anyActive = false;

    let menuToggle = false;
    let menuConfirm = false;
    let menuBack = false;
    let menuCycle = 0;
    let menuDirX = 0;
    let menuDirY = 0;

    if (gp) {
      const axes = gp.axes || [];
      const ax0 = typeof axes[0] === "number" ? axes[0] : 0;
      const ax1 = typeof axes[1] === "number" ? axes[1] : 0;
      const curved = applyDeadzoneCurve(ax0, ax1, STICK_DEADZONE, 1.6);

      const dUp = isBtnPressed(gp, 12);
      const dDown = isBtnPressed(gp, 13);
      const dLeft = isBtnPressed(gp, 14);
      const dRight = isBtnPressed(gp, 15);
      dpadX = (dRight ? 1 : 0) - (dLeft ? 1 : 0);
      dpadY = (dDown ? 1 : 0) - (dUp ? 1 : 0);

      if (curved.active) {
        rawX = curved.x;
        rawY = curved.y;
        stickActive = true;
        usedAnalog = true;
      } else if (dpadX !== 0 || dpadY !== 0) {
        const dMag = Math.hypot(dpadX, dpadY);
        rawX = dpadX / dMag;
        rawY = dpadY / dMag;
        stickActive = true;
      }

      // Face buttons, shoulders & triggers (Standard Gamepad layout)
      const btnA = getButtonState(gp, ps.prevButtons, 0);
      const btnB = getButtonState(gp, ps.prevButtons, 1);
      const btnX = getButtonState(gp, ps.prevButtons, 2);
      const btnY = getButtonState(gp, ps.prevButtons, 3);
      const btnLB = getButtonState(gp, ps.prevButtons, 4);
      const btnRB = getButtonState(gp, ps.prevButtons, 5);
      const btnLT = getButtonState(gp, ps.prevButtons, 6);
      const btnRT = getButtonState(gp, ps.prevButtons, 7);
      const btnStart = getButtonState(gp, ps.prevButtons, 9);

      // Record current button states for next frame's edge detection
      const len = Math.max(16, gp.buttons ? gp.buttons.length : 0);
      for (let i = 0; i < len; i++) {
        ps.prevButtons[i] = isBtnPressed(gp, i);
      }

      if (btnA.down || btnB.down || btnX.down || btnY.down || btnLB.down || btnRB.down || btnLT.down || btnRT.down || btnStart.down || stickActive) {
        anyActive = true;
      }

      // Menu navigation & Start toggle
      if (btnStart.edge) menuToggle = true;
      if (ctx === "menu" || ctx === "hidden" || ctx === "paused") {
        if (btnA.edge) menuConfirm = true;
        if (btnB.edge) menuBack = true;
        if (btnLB.edge) menuCycle -= 1;
        if (btnRB.edge) menuCycle += 1;
        menuDirX = stepMenuRepeat(ps, dpadX !== 0 ? dpadX : ax0, "x", dt);
        menuDirY = stepMenuRepeat(ps, dpadY !== 0 ? dpadY : ax1, "y", dt);
      } else {
        ps.lastMenuX = 0;
        ps.lastMenuY = 0;
        ps.menuRepeatX = 0;
        ps.menuRepeatY = 0;
      }

      if (ctx === "fielding") {
        // MLB The Show Diamond Base-Throw Gamepad Mapping:
        // Y(3)=2B, X(2)=3B, B(1)=1B, A(0)=HOME; RB(5)/RT(7)/LB(4)=DIVE (never emits out.swing!)
        const baseBtns = [
          [btnY, 2],
          [btnX, 3],
          [btnB, 1],
          [btnA, 4]
        ];
        if (stage === "chase" && (btnRB.edge || btnRT.edge || btnLB.edge)) {
          out.dive = true;
        }
        // Check newly pressed base button
        for (let bi = 0; bi < baseBtns.length; bi++) {
          const st = baseBtns[bi][0];
          const bNum = baseBtns[bi][1];
          if (st.edge) {
            ps.padBaseHeld = bNum;
            ps.padBaseHoldT = 0;
            ps.padBaseCharging = false;
            out.throwBase = bNum;
          }
        }
        if (ps.padBaseHeld) {
          let stillDown = false;
          for (let bi = 0; bi < baseBtns.length; bi++) {
            if (baseBtns[bi][1] === ps.padBaseHeld) {
              stillDown = baseBtns[bi][0].down;
              break;
            }
          }
          if (stillDown) {
            ps.padBaseHoldT += dt;
            if (stage === "throw" && ps.padBaseHoldT >= 0.16) {
              ps.padBaseCharging = true;
              out.throwHold = ps.padBaseHeld;
              out.throwBase = ps.padBaseHeld;
              out.hold = true;
            }
          } else {
            out.throwBase = ps.padBaseHeld;
            if (ps.padBaseCharging) {
              out.throwRelease = ps.padBaseHeld;
            } else {
              out.throwQuick = ps.padBaseHeld;
            }
            ps.padBaseHeld = 0;
            ps.padBaseHoldT = 0;
            ps.padBaseCharging = false;
          }
        }
      } else {
        ps.padBaseHeld = 0;
        ps.padBaseHoldT = 0;
        ps.padBaseCharging = false;

        // Primary A button: swing / pitch lock / dugout / handoff
        if (btnA.edge) {
          out.swing = true;
          if (ctx === "dugout") out.dugoutAction = true;
          if (ctx === "handoff") out.confirmHandoff = true;
        }
        if (btnA.down) {
          out.swingHeld = true;
          out.hold = true;
        }

        // Secondary B button: bunt (batting) / dugoutSkip / menuBack
        if (btnB.edge) {
          if (ctx === "batting") {
            out.bunt = true;
          } else if (ctx === "dugout") {
            out.dugoutSkip = true;
            out.skip = true;
          } else if (ctx === "menu" || ctx === "hidden" || ctx === "paused") {
            menuBack = true;
          }
        }

        // X button: toggle Contact/Power in batting, jab in brawl, bean in pitching
        if (btnX.edge) {
          if (ctx === "brawl") {
            out.brawlPunch = "jab";
            out.punchL = true;
          } else if (ctx === "pitching") {
            out.bean = true;
          } else if (ctx === "batting") {
            out.toggleSwingMode = true;
            ps.swingMode = ps.swingMode === "power" ? "contact" : "power";
            out.swingMode = ps.swingMode;
          }
        }

        // Y button: steal in batting, hook in brawl, bean in pitching
        if (btnY.edge) {
          if (ctx === "brawl") {
            out.brawlPunch = "hook";
            out.punchR = true;
          } else if (ctx === "pitching") {
            out.bean = true;
          } else if (ctx === "batting") {
            out.steal = true;
          }
        }

        // LB / RB: cycle pitchId in pitching (or cycle options in menu)
        if (ctx === "pitching") {
          if (btnLB.edge) {
            ps.selectedPitchIdx = (ps.selectedPitchIdx + PITCH_IDS.length - 1) % PITCH_IDS.length;
            out.pitchId = PITCH_IDS[ps.selectedPitchIdx];
            out.pitchDelta = -1;
          } else if (btnRB.edge) {
            ps.selectedPitchIdx = (ps.selectedPitchIdx + 1) % PITCH_IDS.length;
            out.pitchId = PITCH_IDS[ps.selectedPitchIdx];
            out.pitchDelta = 1;
          }
        }
      }
    } else if (ps.prevButtons.length) {
      ps.prevButtons.length = 0;
      ps.padBaseHeld = 0;
      ps.padBaseHoldT = 0;
      ps.padBaseCharging = false;
    }

    // Merge Touchscreen Virtual Controls into P1
    if (includeTouch) {
      if (touchStick.active) {
        const tc = applyDeadzoneCurve(touchStick.x, touchStick.y, TOUCH_DEADZONE, 1.45);
        if (tc.active) {
          rawX = tc.x;
          rawY = tc.y;
          stickActive = true;
          usedAnalog = true;
          anyActive = true;
        }
      }

      if (touchEdges.swing) {
        out.swing = true;
        anyActive = true;
      }
      if (touchHeld.primary.size > 0) {
        out.swingHeld = true;
        out.hold = true;
        anyActive = true;
      }
      if (touchEdges.toggleSwingMode) {
        out.toggleSwingMode = true;
        ps.swingMode = ps.swingMode === "power" ? "contact" : "power";
        out.swingMode = ps.swingMode;
        anyActive = true;
      }
      if (touchEdges.bunt) {
        out.bunt = true;
        anyActive = true;
      }
      if (touchEdges.steal) {
        out.steal = true;
        anyActive = true;
      }
      if (touchEdges.bean) {
        out.bean = true;
        anyActive = true;
      }
      if (touchEdges.pitchId) {
        out.pitchId = touchEdges.pitchId;
        const pi = PITCH_IDS.indexOf(touchEdges.pitchId);
        if (pi >= 0) ps.selectedPitchIdx = pi;
        anyActive = true;
      }
      if (touchEdges.dive) {
        out.dive = true;
        anyActive = true;
      }
      if (touchEdges.throwBase) {
        out.throwBase = touchEdges.throwBase;
        anyActive = true;
      }
      if (touchEdges.throwQuick) {
        out.throwQuick = touchEdges.throwQuick;
        out.throwBase = touchEdges.throwQuick;
        anyActive = true;
      }
      if (touchEdges.throwRelease) {
        out.throwRelease = touchEdges.throwRelease;
        out.throwBase = touchEdges.throwRelease;
        anyActive = true;
      }
      if (ctx === "fielding" && touchDiamond.base && touchDiamond.downAt) {
        const heldMs = Date.now() - touchDiamond.downAt;
        if (stage === "throw" && heldMs >= 160) {
          touchDiamond.charging = true;
          out.throwHold = touchDiamond.base;
          out.throwBase = touchDiamond.base;
          out.hold = true;
          anyActive = true;
        }
      }
      if (touchEdges.jab) {
        out.brawlPunch = "jab";
        out.punchL = true;
        anyActive = true;
      }
      if (touchEdges.hook) {
        out.brawlPunch = "hook";
        out.punchR = true;
        anyActive = true;
      }
      if (touchHeld.duck.size > 0) {
        out.duck = true;
        out.brawlMove = "duck";
        anyActive = true;
      }
      if (touchEdges.dugoutAction) {
        out.dugoutAction = true;
        anyActive = true;
      }
      if (touchEdges.dugoutSkip) {
        out.dugoutSkip = true;
        out.skip = true;
        anyActive = true;
      }
      if (touchEdges.confirmHandoff) {
        out.confirmHandoff = true;
        anyActive = true;
      }

      // Consume one-shot touch edges
      touchEdges.swing = false;
      touchEdges.toggleSwingMode = false;
      touchEdges.bunt = false;
      touchEdges.steal = false;
      touchEdges.bean = false;
      touchEdges.pitchId = null;
      touchEdges.dive = false;
      touchEdges.throwBase = null;
      touchEdges.throwQuick = null;
      touchEdges.throwRelease = null;
      touchEdges.jab = false;
      touchEdges.hook = false;
      touchEdges.dugoutAction = false;
      touchEdges.dugoutSkip = false;
      touchEdges.confirmHandoff = false;
    }

    out.stickX = rawX;
    out.stickY = rawY;

    // ---------- Contextual Aim / Fielder / Brawl Movement ----------
    const isPitchSelect = ctx === "pitching" && (stage === "pitchSelect" || stage === "select" || stage === "");

    if (ctx === "fielding") {
      if (stickActive) {
        const fieldSpeed = 420;
        ps.fieldX = clamp(ps.fieldX + rawX * fieldSpeed * dt, FIELD_MIN_X, FIELD_MAX_X);
        ps.fieldY = clamp(ps.fieldY + rawY * fieldSpeed * dt, FIELD_MIN_Y, FIELD_MAX_Y);
        out.fieldMoveX = clamp(rawX, -1, 1);
        out.fieldMoveY = clamp(rawY, -1, 1);
        out.fieldActive = true;
      } else if (stateInfo && typeof stateInfo.fielderX === "number" && typeof stateInfo.fielderY === "number") {
        // Keep internal fielder anchor synced when player isn't actively steering
        ps.fieldX = clamp(stateInfo.fielderX, FIELD_MIN_X, FIELD_MAX_X);
        ps.fieldY = clamp(stateInfo.fielderY, FIELD_MIN_Y, FIELD_MAX_Y);
      }
    } else if (ctx === "brawl") {
      if (stickActive) {
        out.moveX = rawX;
        if (!out.duck && rawY > 0.42) {
          out.duck = true;
          out.brawlMove = "duck";
        } else if (!out.duck && rawY < -0.42) {
          out.brawlMove = "rise";
        } else if (!out.duck && rawX < -0.30) {
          out.brawlMove = "left";
        } else if (!out.duck && rawX > 0.30) {
          out.brawlMove = "right";
        }
      }
    } else if (isPitchSelect) {
      // Smooth velocity slew during pitch target selection so releasing thumb preserves chosen corner
      if (stickActive) {
        const slewSpd = 2.55;
        ps.aimX = clamp(ps.aimX + rawX * slewSpd * dt, -AIM_LIMIT, AIM_LIMIT);
        ps.aimY = clamp(ps.aimY + rawY * slewSpd * dt, -AIM_LIMIT, AIM_LIMIT);
        out.aimActive = true;
      } else if (stateInfo && typeof stateInfo.pitchTargetX === "number" && typeof stateInfo.pitchTargetY === "number") {
        ps.aimX = clamp(stateInfo.pitchTargetX, -AIM_LIMIT, AIM_LIMIT);
        ps.aimY = clamp(stateInfo.pitchTargetY, -AIM_LIMIT, AIM_LIMIT);
      }
    } else {
      // Batting / PitchFight: direct smooth stick placement for snappy PCI & drift fighting
      const smooth = 1 - Math.exp(-22 * dt);
      if (stickActive) {
        if (usedAnalog) {
          const tx = clamp(rawX * AIM_LIMIT, -AIM_LIMIT, AIM_LIMIT);
          const ty = clamp(rawY * AIM_LIMIT, -AIM_LIMIT, AIM_LIMIT);
          ps.aimX += (tx - ps.aimX) * smooth;
          ps.aimY += (ty - ps.aimY) * smooth;
        } else {
          // D-pad slews smoothly
          const dpadSpd = 2.8;
          ps.aimX = clamp(ps.aimX + rawX * dpadSpd * dt, -AIM_LIMIT, AIM_LIMIT);
          ps.aimY = clamp(ps.aimY + rawY * dpadSpd * dt, -AIM_LIMIT, AIM_LIMIT);
        }
        ps.springReturnT = 0.22;
        out.aimActive = true;
      } else if (ps.springReturnT > 0) {
        // Gently recenter PCI right after stick release without fighting mouse when idle
        ps.springReturnT = Math.max(0, ps.springReturnT - dt);
        const recenter = 1 - Math.exp(-16 * dt);
        ps.aimX += (0 - ps.aimX) * recenter;
        ps.aimY += (0 - ps.aimY) * recenter;
        if (Math.hypot(ps.aimX, ps.aimY) < 0.015) {
          ps.aimX = 0;
          ps.aimY = 0;
          ps.springReturnT = 0;
        }
        out.aimActive = true;
      }
    }

    out.aimX = clamp(ps.aimX, -AIM_LIMIT, AIM_LIMIT);
    out.aimY = clamp(ps.aimY, -AIM_LIMIT, AIM_LIMIT);
    out.pciX = out.aimX;
    out.pciY = out.aimY;
    out.fieldX = ps.fieldX;
    out.fieldY = ps.fieldY;

    return {
      out,
      active: anyActive,
      menuToggle,
      menuConfirm,
      menuBack,
      menuCycle,
      menuDirX,
      menuDirY
    };
  }

  // ---------- Public API ----------
  function init(canvasEl) {
    canvasRef = canvasEl || canvasRef;
    if (hasDocument) {
      buildTouchHud();
    }
    if (initialized) {
      syncTouchHudDom();
      return API;
    }
    initialized = true;

    if (hasWindow) {
      window.addEventListener("gamepadconnected", function (e) {
        scanGamepads(false);
        const gp = e && e.gamepad;
        if (connectedCount >= 2) {
          showToast("🎮 P1 + P2 CONTROLLERS READY");
        } else {
          const slotNum = gp && mappedPadIndices[1] === gp.index ? 2 : 1;
          showToast("🎮 CONTROLLER " + slotNum + " CONNECTED");
        }
      });

      window.addEventListener("gamepaddisconnected", function () {
        const prev = connectedCount;
        scanGamepads(false);
        if (prev > connectedCount) {
          showToast(connectedCount === 1 ? "🎮 CONTROLLER 2 DISCONNECTED" : "🎮 CONTROLLER DISCONNECTED");
        }
      });

      window.addEventListener("blur", function () {
        clearTouchState();
      });
    }

    scanGamepads(false);
    syncTouchHudDom();
    return API;
  }

  function setContext(ctxName, opts) {
    const nextCtx = typeof ctxName === "string" && ctxName.length ? ctxName : "hidden";
    const changed = nextCtx !== currentContext;
    currentContext = nextCtx;
    if (opts && typeof opts === "object") {
      if (opts.swingMode !== undefined) {
        currentOpts.swingMode = opts.swingMode;
        players[0].swingMode = opts.swingMode;
      }
      if (opts.selectedPitch !== undefined) {
        currentOpts.selectedPitch = opts.selectedPitch;
        const pi = PITCH_IDS.indexOf(opts.selectedPitch);
        if (pi >= 0) players[0].selectedPitchIdx = pi;
      }
      if (opts.stage !== undefined) currentOpts.stage = opts.stage;
      if (opts.showSteal !== undefined) currentOpts.showSteal = Boolean(opts.showSteal);
      if (opts.controlMode !== undefined) currentOpts.controlMode = opts.controlMode;
      if (opts.recommendedBase !== undefined) currentOpts.recommendedBase = opts.recommendedBase || 0;
      if (opts.recTag !== undefined) currentOpts.recTag = opts.recTag || "";
      if (opts.queuedBase !== undefined) currentOpts.queuedBase = opts.queuedBase || 0;
      if (opts.threatBases !== undefined) currentOpts.threatBases = Array.isArray(opts.threatBases) ? opts.threatBases : [];
      if (opts.throwMeter !== undefined) currentOpts.throwMeter = Number(opts.throwMeter) || 0;
      if (opts.throwCharging !== undefined) currentOpts.throwCharging = Boolean(opts.throwCharging);
    }
    if (changed && (nextCtx === "hidden" || nextCtx === "menu" || nextCtx === "intro" || nextCtx === "paused")) {
      clearTouchState();
    }
    syncTouchHudDom();
  }

  function poll(dt, stateInfo) {
    const safeDt = (typeof dt === "number" && Number.isFinite(dt) && dt > 0) ? Math.min(0.1, dt) : (1 / 60);

    if (toastTimer > 0) {
      toastTimer = Math.max(0, toastTimer - safeDt);
      if (toastTimer === 0) toastText = null;
    }

    const pair = scanGamepads(true);
    const gp0 = pair[0];
    const gp1 = pair[1];

    const r1 = pollPlayer(0, gp0, safeDt, stateInfo, touchEnabled);
    const r2 = pollPlayer(1, gp1, safeDt, stateInfo, false);

    return {
      p1: r1.out,
      p2: r2.out,
      p1Active: r1.active,
      p2Active: r2.active,
      pads: [Boolean(gp0), Boolean(gp1)],
      padCount: connectedCount,
      padNames: padNames.slice(),
      touchEnabled: Boolean(touchEnabled),
      toast: toastTimer > 0 ? toastText : null,
      menuToggle: Boolean(r1.menuToggle || r2.menuToggle),
      menuDir: {
        x: r1.menuDirX || r2.menuDirX || 0,
        y: r1.menuDirY || r2.menuDirY || 0
      },
      menuConfirm: Boolean(r1.menuConfirm || r2.menuConfirm),
      menuBack: Boolean(r1.menuBack || r2.menuBack),
      menuCycle: clamp((r1.menuCycle || 0) + (r2.menuCycle || 0), -1, 1)
    };
  }

  function rumble(padIdx, strong, weak, durationMs) {
    const idx = padIdx === 1 ? 1 : 0;
    const physIdx = mappedPadIndices[idx];
    if (physIdx < 0) return false;
    try {
      const list = getSafeGamepads();
      const gp = list[physIdx];
      if (!gp) return false;
      const act = gp.vibrationActuator;
      const dur = clamp(Number(durationMs) || 100, 10, 2000);
      const sMag = clamp(Number(strong) || 0, 0, 1);
      const wMag = clamp(Number(weak) || 0, 0, 1);
      if (act && typeof act.playEffect === "function") {
        act.playEffect("dual-rumble", {
          startDelay: 0,
          duration: dur,
          weakMagnitude: wMag,
          strongMagnitude: sMag
        });
        return true;
      }
      if (gp.hapticActuators && gp.hapticActuators[0] && typeof gp.hapticActuators[0].pulse === "function") {
        gp.hapticActuators[0].pulse(Math.max(sMag, wMag), dur);
        return true;
      }
    } catch (_) {
      return false;
    }
    return false;
  }

  function setTouchEnabled(v) {
    touchEnabled = Boolean(v);
    if (!touchEnabled) clearTouchState();
    else if (hasDocument && !hudEl) buildTouchHud();
    syncTouchHudDom();
    return touchEnabled;
  }

  function isTouchEnabled() {
    return Boolean(touchEnabled);
  }

  function toggleTouch() {
    return setTouchEnabled(!touchEnabled);
  }

  const API = {
    init,
    setContext,
    poll,
    rumble,
    setTouchEnabled,
    isTouchEnabled,
    toggleTouch,
    PITCH_IDS
  };

  root.GF_INPUT = API;
  if (typeof module !== "undefined" && module.exports) {
    module.exports = API;
  }
})(typeof window !== "undefined" ? window : globalThis);
