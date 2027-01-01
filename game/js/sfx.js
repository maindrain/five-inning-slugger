/* sfx.js — Studio-grade procedural Web Audio API sound engine for Five Inning Slugger.
   Zero external audio assets, zero dependencies. Exposed on window.GF_SFX. */
(function (root) {
  "use strict";

  const STORAGE_KEY = "fis_muted";
  const MASTER_GAIN = 0.85;
  const AMBIENCE_GAIN = 0.035;
  const NOISE_SECONDS = 2.0;

  let ctx = null;
  let compressor = null;
  let masterGain = null;
  let sfxBus = null;
  let whiteNoiseBuf = null;
  let pinkNoiseBuf = null;

  let muted = false;
  let ambienceWanted = false;
  let ambienceState = null; // { src, lfo, bp, lp, lfoFreqGain, lfoAmpGain, gain }
  let silentBufferPrimed = false;

  // Restore persisted mute preference safely
  try {
    if (typeof root.localStorage !== "undefined" && root.localStorage) {
      muted = root.localStorage.getItem(STORAGE_KEY) === "1";
    }
  } catch (_) {
    muted = false;
  }

  function clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
  }

  function randRange(lo, hi) {
    return lo + Math.random() * (hi - lo);
  }

  function safeDisconnect(nodes) {
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i];
      if (!n) continue;
      try { n.disconnect(); } catch (_) {}
    }
  }

  function bindAutoCleanup(sourceNode, nodesToDisconnect) {
    try {
      sourceNode.onended = function () {
        safeDisconnect(nodesToDisconnect);
      };
    } catch (_) {}
  }

  // Pre-generate reusable 2-second white and seamlessly loopable pink noise buffers
  function buildNoiseBuffers(audioCtx) {
    const sampleRate = audioCtx.sampleRate || 44100;
    const len = Math.max(1, Math.floor(sampleRate * NOISE_SECONDS));

    // White noise buffer
    const wBuf = audioCtx.createBuffer(1, len, sampleRate);
    const wData = wBuf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      wData[i] = Math.random() * 2 - 1;
    }

    // Pink noise buffer (Paul Kellet's refined filter) with seamless loop crossfade
    const pBuf = audioCtx.createBuffer(1, len, sampleRate);
    const pData = pBuf.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + w * 0.0555179;
      b1 = 0.99332 * b1 + w * 0.0750759;
      b2 = 0.96900 * b2 + w * 0.1538520;
      b3 = 0.86650 * b3 + w * 0.3104856;
      b4 = 0.55000 * b4 + w * 0.5329522;
      b5 = -0.7616 * b5 - w * 0.0168980;
      const pink = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11;
      b6 = w * 0.115926;
      pData[i] = clamp(pink, -1, 1);
    }

    // Crossfade the final 0.12s into the start so looping ambience never clicks
    const fadeSamples = Math.min(Math.floor(sampleRate * 0.12), Math.floor(len * 0.15));
    for (let i = 0; i < fadeSamples; i++) {
      const t = i / fadeSamples;
      const tailIdx = len - fadeSamples + i;
      pData[i] = pData[i] * t + pData[tailIdx] * (1 - t);
    }

    whiteNoiseBuf = wBuf;
    pinkNoiseBuf = pBuf;
  }

  function resetAudioGraph() {
    ctx = null;
    compressor = null;
    masterGain = null;
    sfxBus = null;
    whiteNoiseBuf = null;
    pinkNoiseBuf = null;
    ambienceState = null;
    silentBufferPrimed = false;
  }

  function ensureContext() {
    if (ctx) {
      if (ctx.state === "closed") {
        resetAudioGraph();
      } else {
        return ctx;
      }
    }
    const AudioCtx = root && (root.AudioContext || root.webkitAudioContext);
    if (!AudioCtx) return null;
    try {
      ctx = new AudioCtx();

      compressor = ctx.createDynamicsCompressor();
      compressor.threshold.setValueAtTime(-14, ctx.currentTime);
      compressor.knee.setValueAtTime(12, ctx.currentTime);
      compressor.ratio.setValueAtTime(6, ctx.currentTime);
      compressor.attack.setValueAtTime(0.003, ctx.currentTime);
      compressor.release.setValueAtTime(0.14, ctx.currentTime);

      masterGain = ctx.createGain();
      masterGain.gain.setValueAtTime(muted ? 0 : MASTER_GAIN, ctx.currentTime);

      sfxBus = ctx.createGain();
      sfxBus.gain.setValueAtTime(1.0, ctx.currentTime);

      sfxBus.connect(compressor);
      compressor.connect(masterGain);
      masterGain.connect(ctx.destination);

      buildNoiseBuffers(ctx);
      return ctx;
    } catch (_) {
      resetAudioGraph();
      return null;
    }
  }

  // Play a 1-sample silent buffer on first user gesture to reliably unlock iOS/Android WebViews
  function primeSilentBuffer(audioCtx, force) {
    if (!audioCtx || (silentBufferPrimed && !force)) return;
    try {
      if (
        typeof audioCtx.createBuffer !== "function" ||
        typeof audioCtx.createBufferSource !== "function" ||
        !audioCtx.destination
      ) {
        return;
      }
      const sr = audioCtx.sampleRate || 22050;
      const silentBuf = audioCtx.createBuffer(1, 1, sr);
      const src = audioCtx.createBufferSource();
      src.buffer = silentBuf;
      src.connect(audioCtx.destination);
      bindAutoCleanup(src, [src]);
      if (typeof src.start === "function") {
        src.start(0);
      } else if (typeof src.noteOn === "function") {
        src.noteOn(0);
      }
      silentBufferPrimed = true;
    } catch (_) {}
  }

  // --- Low-level Synthesis Building Blocks ---

  function playNoiseBurst(opts) {
    if (!ctx || !sfxBus || !whiteNoiseBuf || !pinkNoiseBuf) return;
    const start = opts.start != null ? opts.start : ctx.currentTime;
    const dur = Math.max(0.008, opts.dur || 0.1);
    const attack = Math.max(0.001, Math.min(opts.attack != null ? opts.attack : 0.004, dur * 0.45));
    const peak = Math.max(0.0001, opts.gain != null ? opts.gain : 0.25);

    const src = ctx.createBufferSource();
    src.buffer = opts.pink ? pinkNoiseBuf : whiteNoiseBuf;
    src.loop = dur > NOISE_SECONDS * 0.85;

    const filter = ctx.createBiquadFilter();
    filter.type = opts.filterType || "bandpass";
    const fStart = Math.max(25, opts.freq || 1000);
    filter.frequency.setValueAtTime(fStart, start);
    if (opts.freqMid != null) {
      const midT = start + dur * (opts.midRatio != null ? opts.midRatio : 0.35);
      filter.frequency.exponentialRampToValueAtTime(Math.max(25, opts.freqMid), midT);
    }
    if (opts.freqEnd != null) {
      filter.frequency.exponentialRampToValueAtTime(Math.max(25, opts.freqEnd), start + dur);
    }
    if (opts.q != null) {
      filter.Q.setValueAtTime(opts.q, start);
    }

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.linearRampToValueAtTime(peak, start + attack);
    if (opts.hold != null && opts.hold > 0) {
      const holdEnd = Math.min(start + dur - 0.005, start + attack + opts.hold);
      if (holdEnd > start + attack) {
        gain.gain.setValueAtTime(peak, holdEnd);
      }
    }
    if (opts.linearDecay) {
      gain.gain.linearRampToValueAtTime(0.0001, start + dur);
    } else {
      gain.gain.exponentialRampToValueAtTime(0.0001, start + dur);
    }

    const nodes = [src, filter, gain];
    src.connect(filter);

    if (opts.filter2Type) {
      const filter2 = ctx.createBiquadFilter();
      filter2.type = opts.filter2Type;
      filter2.frequency.setValueAtTime(Math.max(25, opts.filter2Freq || 2000), start);
      if (opts.filter2Q != null) filter2.Q.setValueAtTime(opts.filter2Q, start);
      filter.connect(filter2);
      filter2.connect(gain);
      nodes.push(filter2);
    } else {
      filter.connect(gain);
    }

    gain.connect(sfxBus);
    bindAutoCleanup(src, nodes);

    const maxOffset = Math.max(0, NOISE_SECONDS - Math.min(dur, NOISE_SECONDS * 0.75) - 0.05);
    const offset = maxOffset > 0 ? Math.random() * maxOffset : 0;
    src.start(start, offset);
    src.stop(start + dur + 0.02);
  }

  function playTone(opts) {
    if (!ctx || !sfxBus) return;
    const start = opts.start != null ? opts.start : ctx.currentTime;
    const dur = Math.max(0.01, opts.dur || 0.12);
    const attack = Math.max(0.001, Math.min(opts.attack != null ? opts.attack : 0.005, dur * 0.45));
    const peak = Math.max(0.0001, opts.gain != null ? opts.gain : 0.2);

    const osc = ctx.createOscillator();
    osc.type = opts.type || "sine";
    const fStart = Math.max(20, opts.freq || 440);
    osc.frequency.setValueAtTime(fStart, start);
    if (opts.freqMid != null) {
      const midT = start + dur * (opts.midRatio != null ? opts.midRatio : 0.5);
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, opts.freqMid), midT);
    }
    if (opts.freqEnd != null) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, opts.freqEnd), start + dur);
    }
    if (opts.detune) {
      osc.detune.setValueAtTime(opts.detune, start);
    }

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.linearRampToValueAtTime(peak, start + attack);
    if (opts.sustain != null) {
      const sustainEnd = Math.min(start + dur - 0.006, start + attack + opts.sustain);
      if (sustainEnd > start + attack) {
        gain.gain.setValueAtTime(peak, sustainEnd);
      }
    }
    if (opts.linearDecay) {
      gain.gain.linearRampToValueAtTime(0.0001, start + dur);
    } else {
      gain.gain.exponentialRampToValueAtTime(0.0001, start + dur);
    }

    const nodes = [osc, gain];
    if (opts.filterFreq) {
      const lp = ctx.createBiquadFilter();
      lp.type = opts.filterType || "lowpass";
      lp.frequency.setValueAtTime(Math.max(40, opts.filterFreq), start);
      if (opts.filterQ != null) lp.Q.setValueAtTime(opts.filterQ, start);
      osc.connect(lp);
      lp.connect(gain);
      nodes.push(lp);
    } else {
      osc.connect(gain);
    }

    gain.connect(sfxBus);
    bindAutoCleanup(osc, nodes);

    osc.start(start);
    osc.stop(start + dur + 0.02);
  }

  // Authentic Hammond-style ballpark drawbar organ voice
  function playOrganNote(freq, start, dur, vol, opts) {
    if (!ctx || !sfxBus) return;
    const o = opts || {};
    const brass = !!o.brass;
    const lpFreq = o.lpFreq || (brass ? 2800 : 3400);
    const attack = o.attack != null ? o.attack : 0.012;
    const release = o.release != null ? o.release : Math.min(0.07, dur * 0.35);

    const bus = ctx.createGain();
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.setValueAtTime(lpFreq, start);
    lp.Q.setValueAtTime(brass ? 1.4 : 0.7, start);

    bus.gain.setValueAtTime(0.0001, start);
    bus.gain.linearRampToValueAtTime(vol, start + attack);
    const holdEnd = Math.max(start + attack + 0.005, start + dur - release);
    bus.gain.setValueAtTime(vol * 0.94, holdEnd);
    bus.gain.exponentialRampToValueAtTime(0.0001, start + dur + 0.015);

    // Drawbar harmonic partials: 8' fundamental, 4' octave, 2-2/3' fifth, 2' super-octave
    const partials = brass
      ? [
          { mul: 1, type: "sawtooth", amp: 0.48, det: -4 },
          { mul: 1, type: "triangle", amp: 0.42, det: 4 },
          { mul: 2, type: "sine", amp: 0.32, det: 2 },
          { mul: 3, type: "sine", amp: 0.16, det: -2 }
        ]
      : [
          { mul: 1, type: "sine", amp: 0.56, det: -3 },
          { mul: 2, type: "sine", amp: 0.32, det: 3 },
          { mul: 3, type: "sine", amp: 0.16, det: -2 },
          { mul: 4, type: "triangle", amp: 0.11, det: 4 }
        ];

    // Subtle Leslie rotary vibrato
    const lfo = ctx.createOscillator();
    const lfoGain = ctx.createGain();
    lfo.type = "sine";
    lfo.frequency.setValueAtTime(brass ? 5.2 : 6.1, start);
    lfoGain.gain.setValueAtTime(brass ? 4.5 : 6.5, start); // cents
    lfo.connect(lfoGain);

    const nodes = [bus, lp, lfo, lfoGain];
    const oscs = [];
    for (let i = 0; i < partials.length; i++) {
      const p = partials[i];
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = p.type;
      osc.frequency.setValueAtTime(freq * p.mul, start);
      osc.detune.setValueAtTime(p.det, start);
      lfoGain.connect(osc.detune);
      g.gain.setValueAtTime(p.amp, start);
      osc.connect(g);
      g.connect(lp);
      oscs.push(osc);
      nodes.push(osc, g);
    }

    lp.connect(bus);
    bus.connect(sfxBus);

    // Subtle Hammond key-click transient
    if (!o.noClick) {
      playNoiseBurst({
        start: start,
        dur: 0.014,
        filterType: "bandpass",
        freq: 2600,
        q: 1.8,
        gain: vol * 0.22,
        attack: 0.001
      });
    }

    bindAutoCleanup(oscs[0], nodes);
    const stopAt = start + dur + 0.03;
    lfo.start(start);
    lfo.stop(stopAt);
    for (let i = 0; i < oscs.length; i++) {
      oscs[i].start(start);
      oscs[i].stop(stopAt);
    }
  }

  // --- Signature Baseball Composite Instruments ---

  // Resonant ash-wood bat crack with stadium slap-back reflection
  function playWoodCrack(start, intensity, pitchMul) {
    const inten = intensity != null ? intensity : 1.0;
    const pMul = (pitchMul != null ? pitchMul : 1.0) * randRange(0.96, 1.04);

    // 1. Razor-sharp initial ball-on-wood transient snap
    playNoiseBurst({
      start: start,
      dur: 0.028,
      filterType: "highpass",
      freq: 2200 * pMul,
      gain: 0.48 * inten,
      attack: 0.001
    });

    // 2. Primary ash-wood barrel resonant bandpass impulse
    playNoiseBurst({
      start: start,
      dur: 0.075,
      filterType: "bandpass",
      freq: 1450 * pMul,
      freqEnd: 920 * pMul,
      q: 4.2,
      gain: 0.56 * inten,
      attack: 0.001
    });

    // 3. Upper wood crack overtone ring
    playNoiseBurst({
      start: start,
      dur: 0.055,
      filterType: "bandpass",
      freq: 2850 * pMul,
      freqEnd: 1950 * pMul,
      q: 5.5,
      gain: 0.34 * inten,
      attack: 0.001
    });

    // 4. Short hollow wood ping body
    playTone({
      start: start,
      dur: 0.048,
      type: "triangle",
      freq: 1180 * pMul,
      freqEnd: 680 * pMul,
      gain: 0.24 * inten,
      attack: 0.001
    });

    // 5. Solid bat-barrel low-mid thump
    playTone({
      start: start,
      dur: 0.055,
      type: "sine",
      freq: 255 * pMul,
      freqEnd: 92,
      gain: 0.34 * inten,
      attack: 0.001
    });

    // 6. Open-air ballpark slap-back echo
    playNoiseBurst({
      start: start + 0.082,
      dur: 0.095,
      filterType: "bandpass",
      freq: 1150 * pMul,
      freqEnd: 680,
      q: 1.8,
      gain: 0.13 * inten,
      attack: 0.005,
      pink: true
    });
  }

  // Jammed / end-cap dull wood thud for early/late contact
  function playWeakWoodThud(start) {
    const pMul = randRange(0.94, 1.05);
    // Low damped wood clunk
    playNoiseBurst({
      start: start,
      dur: 0.075,
      filterType: "bandpass",
      freq: 620 * pMul,
      freqEnd: 310 * pMul,
      q: 2.4,
      gain: 0.42,
      attack: 0.002,
      pink: true
    });
    // Muted handle vibration
    playTone({
      start: start,
      dur: 0.075,
      type: "triangle",
      freq: 185 * pMul,
      freqEnd: 68,
      gain: 0.34,
      attack: 0.002,
      filterFreq: 520
    });
    // Slight clunky secondary wood buzz
    playTone({
      start: start + 0.012,
      dur: 0.055,
      type: "sine",
      freq: 410 * pMul,
      freqEnd: 260,
      gain: 0.14,
      attack: 0.002
    });
  }

  // Leather catcher's mitt / fielding glove pop
  function playMittPop(start, hardness) {
    const h = clamp(hardness != null ? hardness : 0.9, 0.35, 1.2);
    const pMul = randRange(0.95, 1.05);

    // Tight leather pocket thump (~180Hz bandpass)
    playNoiseBurst({
      start: start,
      dur: 0.075,
      filterType: "bandpass",
      freq: 185 * pMul,
      freqEnd: 115,
      q: 2.2,
      gain: 0.50 * h,
      attack: 0.001,
      pink: true
    });

    // Sub-leather punch
    playTone({
      start: start,
      dur: 0.062,
      type: "sine",
      freq: 195 * pMul,
      freqEnd: 78,
      gain: 0.38 * h,
      attack: 0.001
    });

    // Crisp leather slap transient
    playNoiseBurst({
      start: start,
      dur: 0.026,
      filterType: "bandpass",
      freq: 1380 * pMul,
      freqEnd: 750,
      q: 1.7,
      gain: 0.32 * h,
      attack: 0.001
    });
  }

  // Rising stadium crowd roar / cheer swell
  function playCrowdRoar(start, dur, peakGain) {
    const d = dur || 1.4;
    const g = peakGain || 0.24;

    // Warm main body of crowd roar
    playNoiseBurst({
      start: start,
      dur: d,
      filterType: "bandpass",
      freq: 440,
      freqMid: 820,
      freqEnd: 520,
      midRatio: 0.28,
      q: 0.75,
      gain: g,
      attack: Math.min(0.24, d * 0.22),
      hold: d * 0.24,
      linearDecay: true,
      pink: true
    });

    // Bright cheering/clapping upper wash
    playNoiseBurst({
      start: start + 0.04,
      dur: d * 0.92,
      filterType: "bandpass",
      freq: 1350,
      freqMid: 2300,
      freqEnd: 1450,
      midRatio: 0.25,
      q: 0.95,
      gain: g * 0.52,
      attack: Math.min(0.20, d * 0.20),
      hold: d * 0.20,
      linearDecay: true,
      pink: true
    });
  }

  // Classic ballpark crowd "awww..." downward filtered sigh / groan
  function playCrowdSigh(start, dur, peakGain) {
    const d = dur || 0.75;
    const g = peakGain || 0.19;

    // Primary descending vocal formant
    playNoiseBurst({
      start: start,
      dur: d,
      filterType: "bandpass",
      freq: 860,
      freqEnd: 310,
      q: 2.0,
      gain: g,
      attack: 0.09,
      linearDecay: true,
      pink: true
    });

    // Secondary nasal "aww" upper formant
    playNoiseBurst({
      start: start + 0.02,
      dur: d * 0.88,
      filterType: "bandpass",
      freq: 1580,
      freqEnd: 580,
      q: 2.6,
      gain: g * 0.45,
      attack: 0.08,
      linearDecay: true,
      pink: true
    });
  }

  // Staggered distant ballpark fireworks (mortar pop + sparkling crackles)
  function playFireworks(start, count) {
    const n = count || 3;
    let t = start;
    for (let i = 0; i < n; i++) {
      const burstT = t + randRange(-0.04, 0.05);
      // Distant booming shell pop
      playTone({
        start: burstT,
        dur: 0.18,
        type: "sine",
        freq: randRange(105, 138),
        freqEnd: 36,
        gain: 0.26,
        attack: 0.002
      });
      playNoiseBurst({
        start: burstT,
        dur: 0.22,
        filterType: "lowpass",
        freq: 1200,
        freqEnd: 280,
        gain: 0.24,
        attack: 0.002,
        pink: true
      });

      // Sparkling high-frequency crackle scatter
      const sparks = 5;
      for (let s = 0; s < sparks; s++) {
        const st = burstT + 0.05 + s * 0.055 + randRange(0, 0.04);
        playNoiseBurst({
          start: st,
          dur: randRange(0.022, 0.048),
          filterType: "bandpass",
          freq: randRange(3200, 5800),
          q: 2.4,
          gain: randRange(0.05, 0.11) * (1 - s * 0.12),
          attack: 0.001
        });
      }
      t += randRange(0.46, 0.58);
    }
  }

  // Classic upbeat 6-note ballpark organ "Charge!" fanfare: C-E-G-C-G-C!
  function playChargeFanfare(start, vol) {
    const v = vol != null ? vol : 0.18;
    const notes = [
      { f: 523.25, t: 0.00, d: 0.11 }, // C5
      { f: 659.25, t: 0.11, d: 0.11 }, // E5
      { f: 783.99, t: 0.22, d: 0.11 }, // G5
      { f: 1046.50, t: 0.34, d: 0.19 }, // C6
      { f: 783.99, t: 0.54, d: 0.11 }, // G5
      { f: 1046.50, t: 0.66, d: 0.50 }  // C6!
    ];
    for (let i = 0; i < notes.length; i++) {
      const n = notes[i];
      playOrganNote(n.f, start + n.t, n.d, v, { brass: i === notes.length - 1 });
    }
    // Warm stadium chord bolster on the final celebratory C6
    playOrganNote(523.25, start + 0.66, 0.50, v * 0.55, { noClick: true });
    playOrganNote(659.25, start + 0.66, 0.50, v * 0.45, { noClick: true });
    playOrganNote(783.99, start + 0.66, 0.50, v * 0.45, { noClick: true });
  }

  // Dramatic low-brass/organ "strike-three" downward cadence
  function playStrikeoutCadence(start) {
    const notes = [
      { f: 196.00, t: 0.00, d: 0.16 }, // G3
      { f: 185.00, t: 0.16, d: 0.16 }, // F#3
      { f: 146.83, t: 0.32, d: 0.42 }  // D3
    ];
    for (let i = 0; i < notes.length; i++) {
      const n = notes[i];
      playOrganNote(n.f, start + n.t, n.d, 0.21, { brass: true, lpFreq: 1150 });
    }
    playOrganNote(110.00, start + 0.32, 0.42, 0.14, { brass: true, lpFreq: 850, noClick: true });
  }

  // Upbeat 3-note major walk chime (C5-E5-G5)
  function playWalkChime(start) {
    const notes = [523.25, 659.25, 783.99];
    for (let i = 0; i < notes.length; i++) {
      const t = start + i * 0.095;
      playOrganNote(notes[i], t, i === 2 ? 0.34 : 0.12, 0.14, { lpFreq: 3600 });
      playTone({
        start: t,
        dur: i === 2 ? 0.32 : 0.14,
        type: "triangle",
        freq: notes[i] * 2,
        gain: 0.055,
        attack: 0.004
      });
    }
  }

  // Bright electric harmonic shimmer chord for BARRELED signature hits
  function playBarreledShimmer(start) {
    const chord = [523.25, 783.99, 987.77, 1174.66, 1318.51]; // C5, G5, B5, D6, E6 (Cmaj9 sparkle)
    for (let i = 0; i < chord.length; i++) {
      const t = start + i * 0.014;
      playTone({
        start: t,
        dur: 0.52 - i * 0.03,
        type: i < 2 ? "triangle" : "sine",
        freq: chord[i],
        freqEnd: chord[i] * 1.008,
        detune: (i % 2 === 0 ? -5 : 5),
        gain: 0.11 - i * 0.012,
        attack: 0.006
      });
    }
    // Electric airy sheen burst
    playNoiseBurst({
      start: start + 0.01,
      dur: 0.28,
      filterType: "bandpass",
      freq: 4200,
      freqEnd: 6200,
      q: 2.2,
      gain: 0.09,
      attack: 0.01
    });
  }

  // Comic downward trombone / organ sigh for fielding errors & drops
  function playComicSadSigh(start) {
    const steps = [
      { f0: 311.13, f1: 302.0, t: 0.00, d: 0.17 }, // Eb4
      { f0: 293.66, f1: 285.0, t: 0.18, d: 0.17 }, // D4
      { f0: 277.18, f1: 268.0, t: 0.36, d: 0.17 }, // Db4
      { f0: 261.63, f1: 232.0, t: 0.54, d: 0.44 }  // C4 drooping down
    ];
    for (let i = 0; i < steps.length; i++) {
      const s = steps[i];
      playTone({
        start: start + s.t,
        dur: s.d,
        type: "sawtooth",
        freq: s.f0,
        freqEnd: s.f1,
        gain: 0.15,
        attack: 0.018,
        sustain: s.d * 0.55,
        filterType: "lowpass",
        filterFreq: 1050,
        filterQ: 2.6
      });
      playTone({
        start: start + s.t,
        dur: s.d,
        type: "triangle",
        freq: s.f0 * 0.5,
        freqEnd: s.f1 * 0.5,
        gain: 0.10,
        attack: 0.018,
        sustain: s.d * 0.55
      });
    }
  }

  // Bright 3-note stadium chime for diving WEB GEM snags
  function playWebGemChime(start) {
    const notes = [659.25, 783.99, 1046.50]; // E5 -> G5 -> C6
    for (let i = 0; i < notes.length; i++) {
      const t = start + i * 0.075;
      const isLast = i === notes.length - 1;
      playTone({
        start: t,
        dur: isLast ? 0.36 : 0.13,
        type: "triangle",
        freq: notes[i],
        freqEnd: notes[i] * 1.004,
        gain: isLast ? 0.18 : 0.15,
        attack: 0.003
      });
      playTone({
        start: t,
        dur: isLast ? 0.32 : 0.11,
        type: "sine",
        freq: notes[i] * 2,
        gain: isLast ? 0.08 : 0.06,
        attack: 0.003
      });
      playOrganNote(notes[i], t, isLast ? 0.34 : 0.10, isLast ? 0.13 : 0.10, {
        lpFreq: 3800,
        noClick: i > 0
      });
    }
  }

  // Quick 4-note triumphant ballpark organ sting for twin-killing double plays
  function playDoublePlaySting(start) {
    const notes = [
      { f: 523.25, t: 0.00, d: 0.085 }, // C5
      { f: 659.25, t: 0.085, d: 0.085 }, // E5
      { f: 783.99, t: 0.17, d: 0.085 }, // G5
      { f: 1046.50, t: 0.26, d: 0.34 }  // C6!
    ];
    for (let i = 0; i < notes.length; i++) {
      const n = notes[i];
      playOrganNote(n.f, start + n.t, n.d, i === 3 ? 0.18 : 0.15, {
        brass: i === 3
      });
    }
    playOrganNote(783.99, start + 0.26, 0.34, 0.10, { noClick: true });
    playOrganNote(659.25, start + 0.26, 0.34, 0.08, { noClick: true });
  }

  // --- Phase 3 Composite Instruments (HBP, Brawls, Dugout Minigames) ---

  // Angry shocked crowd gasp followed by a low-mid stadium "BOOOOO!" rumble
  function playCrowdGaspBoo(start) {
    // 1. Shocked collective crowd gasp
    playNoiseBurst({
      start: start,
      dur: 0.22,
      filterType: "bandpass",
      freq: 1150,
      freqMid: 1850,
      freqEnd: 740,
      midRatio: 0.38,
      q: 1.6,
      gain: 0.22,
      attack: 0.022,
      linearDecay: true,
      pink: true
    });

    // 2. Angry "BOOOOO!" vocal-formant low rumble
    playNoiseBurst({
      start: start + 0.09,
      dur: 0.96,
      filterType: "bandpass",
      freq: 330,
      freqMid: 295,
      freqEnd: 245,
      midRatio: 0.45,
      q: 2.8,
      gain: 0.27,
      attack: 0.11,
      hold: 0.26,
      linearDecay: true,
      pink: true
    });

    // 3. Angry nasal mid-formant boo overtone
    playNoiseBurst({
      start: start + 0.10,
      dur: 0.88,
      filterType: "bandpass",
      freq: 640,
      freqMid: 560,
      freqEnd: 460,
      midRatio: 0.45,
      q: 2.3,
      gain: 0.16,
      attack: 0.10,
      hold: 0.22,
      linearDecay: true,
      pink: true
    });

    // 4. Restless angry stadium murmur wash
    playNoiseBurst({
      start: start + 0.08,
      dur: 0.92,
      filterType: "bandpass",
      freq: 1020,
      freqEnd: 620,
      q: 1.0,
      gain: 0.11,
      attack: 0.12,
      linearDecay: true,
      pink: true
    });
  }

  // Metallic inharmonic FM/additive boxing ring bell ping ("DING!")
  function playBoxingBell(start, dur, vol) {
    if (!ctx || !sfxBus) return;
    const d = Math.max(0.18, dur || 0.55);
    const v = vol != null ? vol : 0.30;
    const baseFreq = 920 * randRange(0.992, 1.008);

    // 1. Metallic FM clang core (carrier modulated by inharmonic 2.76x ratio)
    const carrier = ctx.createOscillator();
    const mod = ctx.createOscillator();
    const modGain = ctx.createGain();
    const env = ctx.createGain();

    carrier.type = "sine";
    carrier.frequency.setValueAtTime(baseFreq, start);
    mod.type = "sine";
    mod.frequency.setValueAtTime(baseFreq * 2.76, start);

    modGain.gain.setValueAtTime(baseFreq * 1.45, start);
    modGain.gain.exponentialRampToValueAtTime(Math.max(12, baseFreq * 0.08), start + Math.min(0.18, d * 0.45));
    modGain.gain.exponentialRampToValueAtTime(1.0, start + d);

    env.gain.setValueAtTime(0.0001, start);
    env.gain.linearRampToValueAtTime(v, start + 0.002);
    env.gain.exponentialRampToValueAtTime(0.0001, start + d);

    mod.connect(modGain);
    modGain.connect(carrier.frequency);
    carrier.connect(env);
    env.connect(sfxBus);

    const nodes = [carrier, mod, modGain, env];
    bindAutoCleanup(carrier, nodes);

    const stopAt = start + d + 0.02;
    mod.start(start);
    carrier.start(start);
    mod.stop(stopAt);
    carrier.stop(stopAt);

    // 2. Additive inharmonic brass-bell partials
    const partials = [
      { ratio: 1.515, amp: 0.42, durMul: 0.72 },
      { ratio: 2.025, amp: 0.34, durMul: 0.62 },
      { ratio: 3.410, amp: 0.22, durMul: 0.42 },
      { ratio: 4.185, amp: 0.14, durMul: 0.28 }
    ];
    for (let i = 0; i < partials.length; i++) {
      const p = partials[i];
      playTone({
        start: start,
        dur: Math.max(0.06, d * p.durMul),
        type: "sine",
        freq: baseFreq * p.ratio,
        freqEnd: baseFreq * p.ratio * 0.998,
        gain: v * p.amp,
        attack: 0.001
      });
    }

    // 3. Sharp brass striker clink transient
    playNoiseBurst({
      start: start,
      dur: 0.016,
      filterType: "bandpass",
      freq: 4200,
      q: 4.8,
      gain: v * 0.55,
      attack: 0.001
    });
  }

  // Comic electric KO star chime for thunderous counter-punches
  function playCounterStarChime(start) {
    const stars = [1318.51, 1760.00, 2093.00, 2637.02]; // E6, A6, C7, E7
    for (let i = 0; i < stars.length; i++) {
      const t = start + i * 0.024;
      playTone({
        start: t,
        dur: 0.26 - i * 0.02,
        type: i % 2 === 0 ? "triangle" : "sine",
        freq: stars[i],
        freqEnd: stars[i] * 1.015,
        detune: i % 2 === 0 ? -6 : 6,
        gain: 0.13 - i * 0.015,
        attack: 0.002
      });
    }
    playNoiseBurst({
      start: start + 0.01,
      dur: 0.20,
      filterType: "bandpass",
      freq: 4600,
      freqEnd: 6600,
      q: 2.5,
      gain: 0.085,
      attack: 0.008
    });
  }

  // Punchy short victory organ riff for winning a mound brawl
  function playBrawlVictoryOrgan(start) {
    const notes = [
      { f: 523.25, t: 0.00, d: 0.095 }, // C5
      { f: 659.25, t: 0.095, d: 0.095 }, // E5
      { f: 783.99, t: 0.19, d: 0.11 }, // G5
      { f: 1046.50, t: 0.31, d: 0.42 }  // C6!
    ];
    for (let i = 0; i < notes.length; i++) {
      const n = notes[i];
      playOrganNote(n.f, start + n.t, n.d, i === 3 ? 0.19 : 0.16, {
        brass: i === 3
      });
    }
    playOrganNote(523.25, start + 0.31, 0.42, 0.10, { noClick: true });
    playOrganNote(659.25, start + 0.31, 0.42, 0.09, { noClick: true });
    playOrganNote(783.99, start + 0.31, 0.42, 0.09, { noClick: true });
  }

  // Bright sparkling BUFF UNLOCKED major arpeggio shimmer (C5-E5-G5-B5-C6) + cheering clap
  function playBuffArpeggio(start, withClap) {
    const notes = [523.25, 659.25, 783.99, 987.77, 1046.50]; // C5, E5, G5, B5, C6
    for (let i = 0; i < notes.length; i++) {
      const t = start + i * 0.068;
      const isLast = i === notes.length - 1;
      playTone({
        start: t,
        dur: isLast ? 0.48 : 0.20,
        type: "triangle",
        freq: notes[i],
        freqEnd: notes[i] * 1.005,
        gain: isLast ? 0.20 : 0.15,
        attack: 0.003
      });
      playTone({
        start: t,
        dur: isLast ? 0.42 : 0.16,
        type: "sine",
        freq: notes[i] * 2,
        detune: i % 2 === 0 ? -4 : 4,
        gain: isLast ? 0.09 : 0.065,
        attack: 0.003
      });
      if (isLast) {
        playOrganNote(notes[i], t, 0.40, 0.12, { lpFreq: 4200, noClick: true });
      }
    }

    // Sparkling high shimmer veil on the final C6 peak
    playNoiseBurst({
      start: start + 0.26,
      dur: 0.32,
      filterType: "bandpass",
      freq: 3800,
      freqEnd: 6200,
      q: 2.2,
      gain: 0.08,
      attack: 0.015
    });

    if (withClap) {
      // Crisp celebratory hand-clap bursts + upbeat crowd pop
      const clapOffsets = [0.16, 0.22, 0.27, 0.33, 0.39, 0.46, 0.53];
      for (let c = 0; c < clapOffsets.length; c++) {
        playNoiseBurst({
          start: start + clapOffsets[c] + randRange(-0.008, 0.008),
          dur: randRange(0.032, 0.052),
          filterType: "bandpass",
          freq: randRange(1350, 2150),
          q: 1.5,
          gain: randRange(0.11, 0.17) * (1 - c * 0.06),
          attack: 0.002
        });
      }
      playCrowdRoar(start + 0.20, 0.95, 0.20);
    }
  }

  // Soft playful sad-trombone 2-note sigh (D4 -> C#4) for missed dugout minigames
  function playSoftSadTrombone(start) {
    const steps = [
      { f0: 293.66, f1: 288.0, t: 0.00, d: 0.22 }, // D4
      { f0: 277.18, f1: 256.0, t: 0.23, d: 0.46 }  // C#4 gently drooping
    ];
    for (let i = 0; i < steps.length; i++) {
      const s = steps[i];
      playTone({
        start: start + s.t,
        dur: s.d,
        type: "sawtooth",
        freq: s.f0,
        freqEnd: s.f1,
        gain: 0.13,
        attack: 0.02,
        sustain: s.d * 0.52,
        filterType: "lowpass",
        filterFreq: 960,
        filterQ: 2.2
      });
      playTone({
        start: start + s.t,
        dur: s.d,
        type: "triangle",
        freq: s.f0 * 0.5,
        freqEnd: s.f1 * 0.5,
        gain: 0.08,
        attack: 0.02,
        sustain: s.d * 0.52
      });
    }
  }

  // --- Phase 4 Composite Instruments (Home Run Derby, League, Shop, 2P Handoff, Mercy, Gamepad) ---

  // Explosive Home Run Derby stadium cannon boom (scales smoothly with fireball / hot streaks)
  function playDerbyCannonBoom(start, hotScale) {
    const scale = clamp(hotScale != null ? hotScale : 1.0, 0.85, 1.35);

    // 1. Sub-bass cannon chest-thump drop
    playTone({
      start: start,
      dur: 0.42 + (scale - 1) * 0.18,
      type: "sine",
      freq: 118 + (scale - 1) * 28,
      freqEnd: 29,
      gain: Math.min(0.64, 0.55 * scale),
      attack: 0.002
    });

    // 2. Mid-bass iron cannon punch
    playTone({
      start: start,
      dur: 0.16,
      type: "triangle",
      freq: 215,
      freqEnd: 56,
      gain: Math.min(0.40, 0.31 * scale),
      attack: 0.001
    });

    // 3. Sharp gunpowder muzzle crack
    playNoiseBurst({
      start: start,
      dur: 0.045,
      filterType: "highpass",
      freq: 1850,
      gain: Math.min(0.50, 0.42 * scale),
      attack: 0.001
    });

    // 4. Explosive barrel blast body
    playNoiseBurst({
      start: start,
      dur: 0.34,
      filterType: "bandpass",
      freq: 1350,
      freqEnd: 220,
      q: 1.1,
      gain: Math.min(0.54, 0.46 * scale),
      attack: 0.002,
      pink: true
    });

    // 5. Deep open-stadium cannon tail rumble
    playNoiseBurst({
      start: start + 0.015,
      dur: 0.52 + (scale - 1) * 0.25,
      filterType: "lowpass",
      freq: 360,
      freqEnd: 82,
      gain: Math.min(0.38, 0.29 * scale),
      attack: 0.008,
      linearDecay: true,
      pink: true
    });
  }

  // Shimmering Major-9th celebration arpeggio for Home Run Derby blasts
  function playMaj9CelebrationArp(start, hotScale) {
    const scale = clamp(hotScale != null ? hotScale : 1.0, 0.9, 1.35);
    const isHot = scale > 1.08;
    // Cmaj9 sparkle ladder: C5, E5, G5, B5, D6, E6 (+ G6 when blazing hot)
    const notes = isHot
      ? [523.25, 659.25, 783.99, 987.77, 1174.66, 1318.51, 1567.98]
      : [523.25, 659.25, 783.99, 987.77, 1174.66, 1318.51];
    const step = isHot ? 0.046 : 0.054;

    for (let i = 0; i < notes.length; i++) {
      const t = start + i * step;
      const isLast = i === notes.length - 1;
      const f = notes[i];
      playTone({
        start: t,
        dur: isLast ? 0.58 : 0.25,
        type: "triangle",
        freq: f,
        freqEnd: f * 1.006,
        detune: i % 2 === 0 ? -4 : 4,
        gain: (isLast ? 0.18 : 0.13) * Math.min(1.18, scale),
        attack: 0.003
      });
      playTone({
        start: t,
        dur: isLast ? 0.50 : 0.20,
        type: "sine",
        freq: f * 2,
        detune: i % 2 === 0 ? 5 : -5,
        gain: (isLast ? 0.085 : 0.06) * Math.min(1.2, scale),
        attack: 0.003
      });
    }

    // Lush warm Hammond Cmaj9 chord bloom at the arpeggio apex
    const apexT = start + (notes.length - 1) * step;
    const bloom = [523.25, 783.99, 987.77, 1174.66];
    for (let j = 0; j < bloom.length; j++) {
      playOrganNote(bloom[j], apexT, 0.52, 0.085 * Math.min(1.2, scale), {
        lpFreq: 4200,
        noClick: j > 0
      });
    }

    // Airy high-frequency stadium shimmer veil
    playNoiseBurst({
      start: start + 0.06,
      dur: 0.42,
      filterType: "bandpass",
      freq: 3600,
      freqEnd: 6800,
      q: 2.2,
      gain: 0.085 * Math.min(1.25, scale),
      attack: 0.018
    });
  }

  // Blazing flame ignition noise sweep + rising electric synth power chord for Fireball streak!
  function playDerbyFireballIgnition(start, streak) {
    const boost = clamp(1 + Math.max(0, (streak || 3) - 3) * 0.06, 1.0, 1.24);

    // 1. Pressurized flame-burst sub punch
    playTone({
      start: start,
      dur: 0.24,
      type: "sine",
      freq: 148,
      freqEnd: 42,
      gain: 0.44 * boost,
      attack: 0.004
    });

    // 2. Blazing flame ignition bandpass sweep ("FWOOSH!")
    playNoiseBurst({
      start: start,
      dur: 0.56,
      filterType: "bandpass",
      freq: 220,
      freqMid: 2450,
      freqEnd: 560,
      midRatio: 0.35,
      q: 1.25,
      gain: 0.44 * boost,
      attack: 0.024,
      hold: 0.11,
      pink: true
    });

    // 3. White-hot roaring torch upper flame sweep
    playNoiseBurst({
      start: start + 0.02,
      dur: 0.46,
      filterType: "bandpass",
      freq: 1750,
      freqMid: 4900,
      freqEnd: 1350,
      midRatio: 0.42,
      q: 1.55,
      gain: 0.22 * boost,
      attack: 0.028
    });

    // 4. Sizzling ember crackle sparks
    for (let i = 0; i < 6; i++) {
      playNoiseBurst({
        start: start + 0.07 + i * 0.065 + randRange(0, 0.025),
        dur: randRange(0.018, 0.036),
        filterType: "bandpass",
        freq: randRange(3400, 6200),
        q: 3.2,
        gain: randRange(0.06, 0.11),
        attack: 0.001
      });
    }

    // 5. Rising electric synth power chord (Bb3-F4-Bb4-D5 swooping up into locked C4-G4-C5-E5!)
    const voices = [
      { f0: 233.08, f1: 261.63, g: 0.13 }, // Bb3 -> C4
      { f0: 349.23, f1: 392.00, g: 0.13 }, // F4  -> G4
      { f0: 466.16, f1: 523.25, g: 0.14 }, // Bb4 -> C5
      { f0: 587.33, f1: 659.25, g: 0.11 }  // D5  -> E5
    ];
    for (let v = 0; v < voices.length; v++) {
      const vc = voices[v];
      // Detuned dual-sawtooth electric synth pair
      playTone({
        start: start + 0.06,
        dur: 0.68,
        type: "sawtooth",
        freq: vc.f0,
        freqMid: vc.f1,
        freqEnd: vc.f1 * 1.004,
        midRatio: 0.26,
        detune: -9,
        gain: vc.g * Math.min(1.15, boost),
        attack: 0.022,
        sustain: 0.34,
        filterType: "lowpass",
        filterFreq: 2700,
        filterQ: 2.6
      });
      playTone({
        start: start + 0.06,
        dur: 0.68,
        type: "sawtooth",
        freq: vc.f0,
        freqMid: vc.f1,
        freqEnd: vc.f1 * 0.997,
        midRatio: 0.26,
        detune: 9,
        gain: vc.g * 0.88 * Math.min(1.15, boost),
        attack: 0.022,
        sustain: 0.34,
        filterType: "lowpass",
        filterFreq: 2900,
        filterQ: 2.4
      });
    }

    // Electric upper-octave power harmonic zing
    playTone({
      start: start + 0.22,
      dur: 0.44,
      type: "triangle",
      freq: 1046.50, // C6
      freqEnd: 1054.0,
      gain: 0.11,
      attack: 0.008
    });
    playTone({
      start: start + 0.25,
      dur: 0.42,
      type: "sine",
      freq: 1567.98, // G6
      freqEnd: 1575.0,
      gain: 0.075,
      attack: 0.008
    });

    // Hype crowd surge
    playCrowdRoar(start + 0.14, 1.55, 0.27);
  }

  // Grand bronze stadium gong for Home Run Derby finale
  function playStadiumGong(start, vol) {
    if (!ctx || !sfxBus) return;
    const v = vol != null ? vol : 0.34;
    const dur = 1.85;
    const baseFreq = 164.81 * randRange(0.99, 1.01); // Deep E3 bronze fundamental

    // 1. Heavy felt mallet strike sub-thump
    playTone({
      start: start,
      dur: 0.32,
      type: "sine",
      freq: 98,
      freqEnd: 40,
      gain: v * 1.25,
      attack: 0.003
    });
    playNoiseBurst({
      start: start,
      dur: 0.14,
      filterType: "lowpass",
      freq: 620,
      freqEnd: 160,
      gain: v * 0.80,
      attack: 0.003,
      pink: true
    });

    // 2. FM bronze gong core (inharmonic 1.414x metallic swell)
    const carrier = ctx.createOscillator();
    const mod = ctx.createOscillator();
    const modGain = ctx.createGain();
    const env = ctx.createGain();

    carrier.type = "sine";
    carrier.frequency.setValueAtTime(baseFreq, start);
    mod.type = "sine";
    mod.frequency.setValueAtTime(baseFreq * 1.414, start);

    modGain.gain.setValueAtTime(baseFreq * 0.9, start);
    modGain.gain.linearRampToValueAtTime(baseFreq * 2.1, start + 0.09);
    modGain.gain.exponentialRampToValueAtTime(Math.max(8, baseFreq * 0.14), start + dur);

    env.gain.setValueAtTime(0.0001, start);
    env.gain.linearRampToValueAtTime(v, start + 0.012);
    env.gain.exponentialRampToValueAtTime(0.0001, start + dur);

    mod.connect(modGain);
    modGain.connect(carrier.frequency);
    carrier.connect(env);
    env.connect(sfxBus);

    const nodes = [carrier, mod, modGain, env];
    bindAutoCleanup(carrier, nodes);

    const stopAt = start + dur + 0.04;
    mod.start(start);
    carrier.start(start);
    mod.stop(stopAt);
    carrier.stop(stopAt);

    // 3. Stacked inharmonic bronze partials
    const partials = [
      { ratio: 1.00, amp: 0.48, d: 1.80, atk: 0.008 },
      { ratio: 1.41, amp: 0.36, d: 1.60, atk: 0.016 },
      { ratio: 1.86, amp: 0.28, d: 1.38, atk: 0.022 },
      { ratio: 2.39, amp: 0.22, d: 1.15, atk: 0.028 },
      { ratio: 3.14, amp: 0.15, d: 0.92, atk: 0.032 },
      { ratio: 4.08, amp: 0.10, d: 0.72, atk: 0.036 }
    ];
    for (let i = 0; i < partials.length; i++) {
      const p = partials[i];
      playTone({
        start: start,
        dur: p.d,
        type: "sine",
        freq: baseFreq * p.ratio,
        freqEnd: baseFreq * p.ratio * 0.996,
        gain: v * p.amp,
        attack: p.atk
      });
    }

    // 4. Shimmering metallic bronze wash
    playNoiseBurst({
      start: start + 0.02,
      dur: 1.40,
      filterType: "bandpass",
      freq: 1150,
      freqMid: 2700,
      freqEnd: 880,
      midRatio: 0.28,
      q: 1.7,
      gain: v * 0.36,
      attack: 0.07,
      pink: true
    });
  }

  // Crisp crescendo marching/stadium snare roll into a crash downbeat
  function playSnareRoll(start, dur, vol) {
    const d = Math.max(0.24, dur || 0.46);
    const v = vol != null ? vol : 0.30;
    const strokes = 14;
    const step = d / strokes;

    for (let i = 0; i < strokes; i++) {
      const progress = i / (strokes - 1);
      const t = start + i * step + randRange(-0.0025, 0.0025);
      const vel = (0.20 + progress * progress * 0.80) * v;

      // Crisp snare wire buzz
      playNoiseBurst({
        start: Math.max(start, t),
        dur: 0.032,
        filterType: "bandpass",
        freq: 2250 + progress * 650,
        q: 1.5,
        gain: vel * 0.88,
        attack: 0.001
      });
      // Tight snare shell body tap
      playTone({
        start: Math.max(start, t),
        dur: 0.026,
        type: "triangle",
        freq: 205,
        freqEnd: 138,
        gain: vel * 0.38,
        attack: 0.001
      });
    }

    // Accented downbeat snare + bass kick + crash cymbal splash!
    const downbeat = start + d;
    playNoiseBurst({
      start: downbeat,
      dur: 0.068,
      filterType: "bandpass",
      freq: 2600,
      freqEnd: 1500,
      q: 1.2,
      gain: v * 1.15,
      attack: 0.001
    });
    playTone({
      start: downbeat,
      dur: 0.14,
      type: "sine",
      freq: 112,
      freqEnd: 44,
      gain: v * 1.20,
      attack: 0.002
    });
    // Shimmering crash cymbal splash
    playNoiseBurst({
      start: downbeat,
      dur: 0.92,
      filterType: "highpass",
      freq: 3600,
      freqEnd: 5200,
      gain: v * 0.56,
      attack: 0.004
    });
    playNoiseBurst({
      start: downbeat,
      dur: 0.72,
      filterType: "bandpass",
      freq: 5600,
      freqEnd: 3800,
      q: 1.1,
      gain: v * 0.42,
      attack: 0.003
    });
  }

  // Triumphant brass/organ championship fanfare with snare roll (for league_win & trophy)
  function playChampionshipFanfare(start, isTrophy) {
    const rollDur = 0.46;
    playSnareRoll(start, rollDur, 0.30);

    const t0 = start + rollDur;
    // Heroic stadium brass/organ progression
    const calls = [
      { notes: [392.00, 523.25], t: 0.00, d: 0.13, vol: 0.13 },                      // G4+C5
      { notes: [523.25, 659.25], t: 0.14, d: 0.13, vol: 0.13 },                      // C5+E5
      { notes: [659.25, 783.99], t: 0.28, d: 0.13, vol: 0.14 },                      // E5+G5
      { notes: [523.25, 783.99, 1046.50], t: 0.42, d: 0.24, vol: 0.14 },             // C5+G5+C6
      { notes: [349.23, 523.25, 698.46, 880.00], t: 0.68, d: 0.20, vol: 0.12 },      // F major
      { notes: [392.00, 587.33, 783.99, 987.77], t: 0.89, d: 0.20, vol: 0.13 },      // G major
      { notes: [261.63, 392.00, 523.25, 659.25, 783.99, 1046.50], t: 1.10, d: 1.05, vol: 0.12 } // Grand C major!
    ];

    for (let i = 0; i < calls.length; i++) {
      const ch = calls[i];
      for (let j = 0; j < ch.notes.length; j++) {
        playOrganNote(ch.notes[j], t0 + ch.t, ch.d, ch.vol, {
          brass: true,
          lpFreq: i === calls.length - 1 ? 3400 : 2900,
          noClick: j > 0
        });
      }
    }

    // Warm horn brass punch on the grand championship resolve chord
    const hornResolve = [523.25, 783.99, 1046.50];
    for (let h = 0; h < hornResolve.length; h++) {
      playTone({
        start: t0 + 1.10,
        dur: 0.98,
        type: "sawtooth",
        freq: hornResolve[h],
        freqEnd: hornResolve[h] * 1.003,
        detune: h % 2 === 0 ? -5 : 5,
        gain: 0.085,
        attack: 0.025,
        sustain: 0.58,
        filterType: "lowpass",
        filterFreq: 2300,
        filterQ: 1.6
      });
    }

    // Extra golden trophy sparkle cascade
    if (isTrophy) {
      const sparkle = [1046.50, 1318.51, 1567.98, 1975.53, 2093.00]; // C6-E6-G6-B6-C7
      for (let s = 0; s < sparkle.length; s++) {
        const st = t0 + 1.12 + s * 0.055;
        playTone({
          start: st,
          dur: s === sparkle.length - 1 ? 0.62 : 0.28,
          type: "triangle",
          freq: sparkle[s],
          freqEnd: sparkle[s] * 1.005,
          gain: s === sparkle.length - 1 ? 0.14 : 0.10,
          attack: 0.002
        });
        playTone({
          start: st,
          dur: s === sparkle.length - 1 ? 0.52 : 0.22,
          type: "sine",
          freq: sparkle[s] * 2,
          gain: 0.05,
          attack: 0.002
        });
      }
    }

    // Big stadium roar + championship fireworks
    playCrowdRoar(t0 + 0.04, 3.25, 0.35);
    playFireworks(t0 + 0.50, isTrophy ? 5 : 4);
  }

  // Deep commanding ballpark multi-reed stadium horn blast
  function playStadiumHorn(start, dur, vol) {
    const d = Math.max(0.35, dur || 0.92);
    const v = vol != null ? vol : 0.26;
    // Commanding Bb major stadium air-horn chord stack
    const reeds = [
      { f: 116.54, g: 0.44, det: -6 }, // Bb2
      { f: 174.61, g: 0.38, det: 5 },  // F3
      { f: 233.08, g: 0.42, det: -4 }, // Bb3
      { f: 293.66, g: 0.28, det: 7 }   // D4
    ];
    for (let i = 0; i < reeds.length; i++) {
      const r = reeds[i];
      playTone({
        start: start,
        dur: d,
        type: "sawtooth",
        freq: r.f * 0.985,
        freqMid: r.f,
        freqEnd: r.f * 0.992,
        midRatio: 0.10,
        detune: r.det,
        gain: v * r.g,
        attack: 0.028,
        sustain: d * 0.68,
        filterType: "lowpass",
        filterFreq: 1450,
        filterQ: 1.9
      });
    }
    // Deep sub-octave horn body (Bb1)
    playTone({
      start: start,
      dur: d,
      type: "triangle",
      freq: 58.27,
      freqEnd: 57.6,
      gain: v * 0.46,
      attack: 0.025,
      sustain: d * 0.66
    });
    // Pressurized air-horn chiff & brass breath
    playNoiseBurst({
      start: start,
      dur: d * 0.85,
      filterType: "bandpass",
      freq: 980,
      freqEnd: 620,
      q: 1.4,
      gain: v * 0.24,
      attack: 0.022,
      pink: true
    });
  }

  // --- Event Dispatcher ---

  function dispatchEvent(ev) {
    const now = ctx.currentTime;
    const type = ev.type;

    switch (type) {
      case "pitch_release": {
        const mph = clamp(typeof ev.mph === "number" ? ev.mph : 88, 77, 99);
        const norm = (mph - 77) / 22; // 0..1
        const dur = 0.15 - norm * 0.045;
        playNoiseBurst({
          start: now,
          dur: dur,
          filterType: "highpass",
          freq: 780 + norm * 620,
          freqMid: 2100 + norm * 1450,
          freqEnd: 1100 + norm * 500,
          midRatio: 0.42,
          gain: 0.16 + norm * 0.13,
          attack: 0.015
        });
        playTone({
          start: now,
          dur: dur * 0.9,
          type: "sine",
          freq: 430 + norm * 240,
          freqEnd: 240 + norm * 120,
          gain: 0.035 + norm * 0.025,
          attack: 0.01
        });
        break;
      }

      case "swing": {
        const isPower = ev.swingType === "power";
        const dur = isPower ? 0.19 : 0.145;
        playNoiseBurst({
          start: now,
          dur: dur,
          filterType: "bandpass",
          freq: isPower ? 210 : 330,
          freqMid: isPower ? 920 : 1380,
          freqEnd: isPower ? 280 : 460,
          midRatio: 0.44,
          q: isPower ? 1.15 : 1.45,
          gain: isPower ? 0.36 : 0.25,
          attack: 0.022,
          pink: isPower
        });
        if (isPower) {
          // Extra low-mid meaty bat-whip air punch
          playTone({
            start: now + 0.015,
            dur: 0.12,
            type: "sine",
            freq: 165,
            freqEnd: 68,
            gain: 0.16,
            attack: 0.015
          });
        }
        break;
      }

      case "contact": {
        const quality = ev.quality || "good";
        const adv = typeof ev.adv === "number" ? ev.adv : undefined;
        const isHR = adv === 4 || !!ev.isHR;

        if (quality === "barreled") {
          // SIGNATURE BARRELED SOUND: punchy ash crack + deep sub-bass drop + electric harmonic shimmer!
          playWoodCrack(now, 1.18, 1.07);
          playTone({
            start: now,
            dur: 0.27,
            type: "sine",
            freq: 90,
            freqEnd: 38,
            gain: 0.54,
            attack: 0.003
          });
          playBarreledShimmer(now + 0.012);

          if (isHR) {
            playCrowdRoar(now + 0.12, 2.55, 0.33);
            playChargeFanfare(now + 0.36, 0.19);
            playFireworks(now + 0.68, 3);
          } else if (adv != null && adv >= 2) {
            playCrowdRoar(now + 0.10, 1.55, 0.26);
          } else if (adv === 0) {
            playCrowdSigh(now + 0.26, 0.72, 0.18);
          } else {
            playCrowdRoar(now + 0.10, 1.05, 0.18);
          }
        } else if (quality === "perfect" || quality === "good") {
          const isPerfect = quality === "perfect";
          playWoodCrack(now, isPerfect ? 1.02 : 0.86, isPerfect ? 1.03 : 0.97);

          if (isHR) {
            playCrowdRoar(now + 0.12, 2.45, 0.31);
            playChargeFanfare(now + 0.38, 0.18);
            playFireworks(now + 0.70, 3);
          } else if (adv === 0) {
            playCrowdSigh(now + 0.24, 0.70, 0.17);
          } else if (adv != null && adv >= 2) {
            playCrowdRoar(now + 0.10, 1.40, 0.23);
          } else {
            playCrowdRoar(now + 0.10, 0.95, 0.16);
          }
        } else {
          // "early" or "late" jammed/end-cap weak wood thud
          playWeakWoodThud(now);
          if (adv === 0) {
            playCrowdSigh(now + 0.18, 0.68, 0.17);
          } else if (isHR) {
            playCrowdRoar(now + 0.12, 2.2, 0.28);
            playChargeFanfare(now + 0.38, 0.17);
            playFireworks(now + 0.70, 3);
          } else if (adv != null && adv >= 1) {
            playCrowdRoar(now + 0.12, 0.80, 0.13);
          }
        }
        break;
      }

      case "foul": {
        const isTip = !!(ev.isTip || ev.tip);
        const baseFreq = isTip ? 2400 : 1700;
        const dur = isTip ? 0.048 : 0.072;
        playNoiseBurst({
          start: now,
          dur: dur,
          filterType: "bandpass",
          freq: baseFreq,
          freqEnd: baseFreq * 0.78,
          q: isTip ? 7.0 : 5.0,
          gain: isTip ? 0.36 : 0.42,
          attack: 0.001
        });
        playTone({
          start: now,
          dur: dur * 0.95,
          type: "triangle",
          freq: baseFreq,
          freqEnd: baseFreq * 0.82,
          gain: isTip ? 0.22 : 0.26,
          attack: 0.001
        });
        break;
      }

      case "whiff": {
        playMittPop(now, 1.0);
        if (ev.strikeout) {
          playStrikeoutCadence(now + 0.15);
          playCrowdSigh(now + 0.22, 0.95, 0.21);
        }
        break;
      }

      case "called_strike": {
        playMittPop(now, 0.90);
        // Subtle sharp umpire chime
        playTone({
          start: now + 0.06,
          dur: 0.065,
          type: "triangle",
          freq: 880,
          freqEnd: 880,
          gain: 0.11,
          attack: 0.003
        });
        playTone({
          start: now + 0.105,
          dur: 0.085,
          type: "sine",
          freq: 1318.5,
          freqEnd: 1290,
          gain: 0.10,
          attack: 0.003
        });
        if (ev.strikeout) {
          playStrikeoutCadence(now + 0.20);
          playCrowdSigh(now + 0.26, 0.95, 0.20);
        }
        break;
      }

      case "ball": {
        playMittPop(now, 0.58);
        if (ev.walk) {
          playWalkChime(now + 0.11);
          playCrowdRoar(now + 0.14, 0.85, 0.14);
        }
        break;
      }

      case "walk": {
        playWalkChime(now);
        playCrowdRoar(now + 0.08, 0.90, 0.15);
        break;
      }

      case "field_start": {
        const isHR = !!(ev.isHR || ev.hr || ev.kind === "hr");
        playWoodCrack(now, isHR ? 1.08 : 0.82, isHR ? 0.92 : 1.0);
        if (isHR) {
          playTone({
            start: now,
            dur: 0.30,
            type: "sine",
            freq: 105,
            freqEnd: 38,
            gain: 0.44,
            attack: 0.003
          });
        }
        break;
      }

      case "field_result": {
        const outcome = ev.result || ev.outcome || ev.kind || ev.quality || "";
        if (outcome === "out" || outcome === "snag" || outcome === "catch") {
          if (ev.diving) {
            // Extra-crisp leather snag + bright 3-note stadium chime + huge WEB GEM crowd roar
            playMittPop(now, 1.15);
            playNoiseBurst({
              start: now,
              dur: 0.032,
              filterType: "bandpass",
              freq: 2200,
              freqEnd: 1100,
              q: 2.2,
              gain: 0.28,
              attack: 0.001
            });
            playWebGemChime(now + 0.06);
            playCrowdRoar(now + 0.07, 2.05, 0.32);
          } else {
            playMittPop(now, 0.96);
            playTone({
              start: now + 0.05,
              dur: 0.11,
              type: "triangle",
              freq: 659.25,
              freqEnd: 987.77,
              gain: 0.11,
              attack: 0.005
            });
            playCrowdRoar(now + 0.07, 1.15, 0.23);
          }
        } else if (outcome === "hit") {
          // Clean base-hit turf bounce + light secondary skip + crowd murmur
          playTone({
            start: now,
            dur: 0.055,
            type: "sine",
            freq: 190,
            freqEnd: 82,
            gain: 0.26,
            attack: 0.002
          });
          playNoiseBurst({
            start: now,
            dur: 0.065,
            filterType: "bandpass",
            freq: 980,
            freqEnd: 460,
            q: 1.5,
            gain: 0.22,
            attack: 0.002,
            pink: true
          });
          playTone({
            start: now + 0.14,
            dur: 0.04,
            type: "sine",
            freq: 170,
            freqEnd: 90,
            gain: 0.11,
            attack: 0.002
          });
          playNoiseBurst({
            start: now + 0.14,
            dur: 0.042,
            filterType: "bandpass",
            freq: 820,
            freqEnd: 420,
            q: 1.4,
            gain: 0.10,
            attack: 0.002,
            pink: true
          });
          playNoiseBurst({
            start: now + 0.06,
            dur: 0.72,
            filterType: "bandpass",
            freq: 460,
            freqMid: 680,
            freqEnd: 420,
            midRatio: 0.35,
            q: 0.85,
            gain: 0.14,
            attack: 0.12,
            linearDecay: true,
            pink: true
          });
        } else if (outcome === "cpu_k" || outcome === "strikeout") {
          playMittPop(now, 1.0);
          // Punchy strikeout cheer chime (rising major triad stab)
          playOrganNote(587.33, now + 0.08, 0.10, 0.15); // D5
          playOrganNote(739.99, now + 0.18, 0.10, 0.16); // F#5
          playOrganNote(880.00, now + 0.28, 0.28, 0.18, { brass: true }); // A5
          playCrowdRoar(now + 0.12, 1.10, 0.22);
        } else if (outcome === "error" || outcome === "drop") {
          // Muted dull thud
          playNoiseBurst({
            start: now,
            dur: 0.085,
            filterType: "lowpass",
            freq: 380,
            gain: 0.36,
            attack: 0.002,
            pink: true
          });
          playTone({
            start: now,
            dur: 0.08,
            type: "sine",
            freq: 118,
            freqEnd: 52,
            gain: 0.30,
            attack: 0.002
          });
          playComicSadSigh(now + 0.09);
          playCrowdSigh(now + 0.16, 0.95, 0.21);
        } else if (outcome === "hr") {
          // Deep boom + stadium groan
          playTone({
            start: now,
            dur: 0.36,
            type: "sine",
            freq: 98,
            freqEnd: 34,
            gain: 0.48,
            attack: 0.004
          });
          playNoiseBurst({
            start: now,
            dur: 0.34,
            filterType: "lowpass",
            freq: 460,
            freqEnd: 140,
            gain: 0.32,
            attack: 0.005,
            pink: true
          });
          playCrowdSigh(now + 0.14, 1.25, 0.26);
        }
        break;
      }

      case "half_end": {
        // Classic nostalgic 5-note ballpark Hammond organ transition riff
        const riff = [
          { f: 392.00, t: 0.00, d: 0.12 }, // G4
          { f: 440.00, t: 0.12, d: 0.12 }, // A4
          { f: 523.25, t: 0.24, d: 0.12 }, // C5
          { f: 587.33, t: 0.36, d: 0.14 }, // D5
          { f: 523.25, t: 0.51, d: 0.44 }  // C5
        ];
        for (let i = 0; i < riff.length; i++) {
          const n = riff[i];
          playOrganNote(n.f, now + n.t, n.d, 0.16);
        }
        // Warm resolving harmony on final note
        playOrganNote(349.23, now + 0.51, 0.44, 0.10, { noClick: true }); // F4
        playOrganNote(440.00, now + 0.51, 0.44, 0.10, { noClick: true }); // A4
        break;
      }

      case "game_over": {
        if (ev.winner === "you") {
          // Triumphant brassy organ fanfare + big crowd roar + fireworks!
          const prog = [
            { notes: [523.25, 659.25, 783.99], t: 0.00, d: 0.18 },
            { notes: [587.33, 739.99, 880.00], t: 0.19, d: 0.16 },
            { notes: [659.25, 783.99, 987.77], t: 0.36, d: 0.16 },
            { notes: [523.25, 659.25, 783.99, 1046.50], t: 0.54, d: 0.85 }
          ];
          for (let i = 0; i < prog.length; i++) {
            const ch = prog[i];
            const perNoteVol = i === prog.length - 1 ? 0.13 : 0.11;
            for (let j = 0; j < ch.notes.length; j++) {
              playOrganNote(ch.notes[j], now + ch.t, ch.d, perNoteVol, {
                brass: true,
                noClick: j > 0
              });
            }
          }
          playCrowdRoar(now + 0.08, 3.1, 0.35);
          playFireworks(now + 0.45, 5);
        } else {
          // Mellow minor organ sign-off for CPU win or tie
          const minor = [
            { f: 440.00, t: 0.00, d: 0.24 }, // A4
            { f: 392.00, t: 0.25, d: 0.24 }, // G4
            { f: 349.23, t: 0.50, d: 0.26 }, // F4
            { f: 329.63, t: 0.78, d: 0.75 }  // E4
          ];
          for (let i = 0; i < minor.length; i++) {
            const n = minor[i];
            playOrganNote(n.f, now + n.t, n.d, 0.14, { lpFreq: 2100 });
          }
          // Soft A-minor chord pad on resolve
          playOrganNote(220.00, now + 0.78, 0.75, 0.11, { lpFreq: 1600, noClick: true });
          playOrganNote(261.63, now + 0.78, 0.75, 0.10, { lpFreq: 1600, noClick: true });
          playCrowdSigh(now + 0.15, 1.15, 0.16);
        }
        break;
      }

      case "heckle": {
        // Playful comical rising "Brrup!" speech-bubble pop (280Hz -> 640Hz -> 520Hz, 90ms)
        playTone({
          start: now,
          dur: 0.09,
          type: "sine",
          freq: 280,
          freqMid: 640,
          freqEnd: 520,
          midRatio: 0.62,
          gain: 0.23,
          attack: 0.006
        });
        // Subtle playful bubble overtone
        playTone({
          start: now + 0.008,
          dur: 0.072,
          type: "triangle",
          freq: 560,
          freqMid: 1280,
          freqEnd: 1040,
          midRatio: 0.60,
          gain: 0.065,
          attack: 0.005
        });
        break;
      }

      case "ui_click": {
        // Clean modern tactile click (short 900Hz sine/triangle blip, 25ms)
        playTone({
          start: now,
          dur: 0.025,
          type: "sine",
          freq: 920,
          freqEnd: 880,
          gain: 0.18,
          attack: 0.002
        });
        playTone({
          start: now,
          dur: 0.022,
          type: "triangle",
          freq: 900,
          freqEnd: 860,
          gain: 0.09,
          attack: 0.002
        });
        break;
      }

      // --- Phase 2 Tactical & Interactive Mechanics ---

      case "pitch_select": {
        // Crisp mechanical pitch-call click (two-tone soft tick, 520Hz -> 760Hz, 30ms)
        playTone({
          start: now,
          dur: 0.015,
          type: "triangle",
          freq: 520,
          freqEnd: 550,
          gain: 0.14,
          attack: 0.001
        });
        playTone({
          start: now + 0.014,
          dur: 0.017,
          type: "sine",
          freq: 760,
          freqEnd: 740,
          gain: 0.16,
          attack: 0.001
        });
        playNoiseBurst({
          start: now,
          dur: 0.010,
          filterType: "bandpass",
          freq: 2400,
          q: 2.0,
          gain: 0.07,
          attack: 0.001
        });
        break;
      }

      case "pitch_lock": {
        const acc = ev.accuracy || "good";
        if (acc === "dot") {
          // Razor-sharp crystalline "PAINTED CORNER!" lock-in chime (1046Hz + 1568Hz + crisp snap)
          playNoiseBurst({
            start: now,
            dur: 0.018,
            filterType: "bandpass",
            freq: 3200,
            freqEnd: 2100,
            q: 2.6,
            gain: 0.24,
            attack: 0.001
          });
          playTone({
            start: now,
            dur: 0.28,
            type: "sine",
            freq: 1046.5,
            freqEnd: 1046.5,
            gain: 0.23,
            attack: 0.002
          });
          playTone({
            start: now + 0.010,
            dur: 0.30,
            type: "sine",
            freq: 1568.0,
            freqEnd: 1568.0,
            gain: 0.19,
            attack: 0.002
          });
          playTone({
            start: now + 0.016,
            dur: 0.21,
            type: "triangle",
            freq: 2093.0,
            freqEnd: 2105.0,
            gain: 0.07,
            attack: 0.003
          });
        } else if (acc === "wild") {
          // Brief low wobbly slip tone (260Hz -> 195Hz) signaling a hanger/miss
          playTone({
            start: now,
            dur: 0.16,
            type: "sawtooth",
            freq: 260,
            freqMid: 236,
            freqEnd: 195,
            midRatio: 0.45,
            gain: 0.17,
            attack: 0.006,
            filterType: "lowpass",
            filterFreq: 720,
            filterQ: 1.8
          });
          playTone({
            start: now,
            dur: 0.16,
            type: "sine",
            freq: 266,
            freqMid: 224,
            freqEnd: 189,
            midRatio: 0.50,
            gain: 0.12,
            attack: 0.006
          });
        } else {
          // "good": clean solid lock tick (680Hz, 45ms)
          playTone({
            start: now,
            dur: 0.045,
            type: "triangle",
            freq: 680,
            freqEnd: 655,
            gain: 0.20,
            attack: 0.002
          });
          playTone({
            start: now,
            dur: 0.036,
            type: "sine",
            freq: 340,
            freqEnd: 320,
            gain: 0.08,
            attack: 0.002
          });
          playNoiseBurst({
            start: now,
            dur: 0.012,
            filterType: "bandpass",
            freq: 1850,
            q: 2.0,
            gain: 0.08,
            attack: 0.001
          });
        }
        break;
      }

      case "bunt_contact": {
        // Deadened soft bunt tap: muted short low-mid woody knock (bandpass 420Hz, 35ms, zero metallic ring)
        const pMul = randRange(0.95, 1.05);
        playNoiseBurst({
          start: now,
          dur: 0.035,
          filterType: "bandpass",
          freq: 420 * pMul,
          freqEnd: 290 * pMul,
          q: 2.2,
          gain: 0.46,
          attack: 0.001,
          pink: true
        });
        playTone({
          start: now,
          dur: 0.035,
          type: "sine",
          freq: 210 * pMul,
          freqEnd: 115,
          gain: 0.28,
          attack: 0.001,
          filterType: "lowpass",
          filterFreq: 560
        });
        playNoiseBurst({
          start: now,
          dur: 0.024,
          filterType: "lowpass",
          freq: 640,
          gain: 0.17,
          attack: 0.001,
          pink: true
        });
        break;
      }

      case "steal_start": {
        // Quick dirt cleat-scrape burst + brief rising crowd anticipation murmur
        playNoiseBurst({
          start: now,
          dur: 0.095,
          filterType: "bandpass",
          freq: 1450,
          freqMid: 2400,
          freqEnd: 920,
          midRatio: 0.40,
          q: 1.4,
          gain: 0.28,
          attack: 0.004
        });
        playNoiseBurst({
          start: now + 0.085,
          dur: 0.082,
          filterType: "bandpass",
          freq: 1220,
          freqEnd: 740,
          q: 1.5,
          gain: 0.22,
          attack: 0.004
        });
        playTone({
          start: now + 0.08,
          dur: 0.045,
          type: "sine",
          freq: 135,
          freqEnd: 70,
          gain: 0.14,
          attack: 0.002
        });
        // Brief rising crowd anticipation murmur
        playNoiseBurst({
          start: now + 0.04,
          dur: 0.42,
          filterType: "bandpass",
          freq: 380,
          freqEnd: 780,
          q: 1.0,
          gain: 0.16,
          attack: 0.12,
          linearDecay: true,
          pink: true
        });
        playNoiseBurst({
          start: now + 0.06,
          dur: 0.36,
          filterType: "bandpass",
          freq: 1050,
          freqEnd: 1750,
          q: 1.1,
          gain: 0.075,
          attack: 0.11,
          linearDecay: true,
          pink: true
        });
        break;
      }

      case "steal_result": {
        if (ev.safe === true) {
          // Energetic 2-note upbeat safe chime (587Hz -> 880Hz) + short crowd pop cheer
          playTone({
            start: now,
            dur: 0.095,
            type: "triangle",
            freq: 587.33,
            freqEnd: 590,
            gain: 0.19,
            attack: 0.003
          });
          playOrganNote(587.33, now, 0.085, 0.11, { lpFreq: 3500 });
          playTone({
            start: now + 0.085,
            dur: 0.22,
            type: "triangle",
            freq: 880.0,
            freqEnd: 884,
            gain: 0.21,
            attack: 0.003
          });
          playTone({
            start: now + 0.085,
            dur: 0.18,
            type: "sine",
            freq: 1760.0,
            gain: 0.065,
            attack: 0.003
          });
          playOrganNote(880.0, now + 0.085, 0.20, 0.12, { lpFreq: 3600, noClick: true });
          playCrowdRoar(now + 0.05, 0.85, 0.20);
        } else {
          // Leather tag thump + low brass out buzz + brief crowd groan
          playMittPop(now, 0.96);
          playOrganNote(164.81, now + 0.06, 0.11, 0.19, { brass: true, lpFreq: 1050 });
          playOrganNote(130.81, now + 0.16, 0.26, 0.21, { brass: true, lpFreq: 950 });
          playCrowdSigh(now + 0.10, 0.65, 0.18);
        }
        break;
      }

      case "dive": {
        // Athletic dirt/grass turf slide whoosh (900Hz -> 280Hz over 240ms + soft body thump)
        playTone({
          start: now,
          dur: 0.095,
          type: "sine",
          freq: 130,
          freqEnd: 48,
          gain: 0.34,
          attack: 0.003
        });
        playNoiseBurst({
          start: now,
          dur: 0.09,
          filterType: "lowpass",
          freq: 320,
          freqEnd: 120,
          gain: 0.24,
          attack: 0.003,
          pink: true
        });
        playNoiseBurst({
          start: now + 0.015,
          dur: 0.24,
          filterType: "bandpass",
          freq: 900,
          freqEnd: 280,
          q: 1.1,
          gain: 0.34,
          attack: 0.018,
          pink: true
        });
        playNoiseBurst({
          start: now + 0.02,
          dur: 0.20,
          filterType: "bandpass",
          freq: 2400,
          freqEnd: 950,
          q: 1.6,
          gain: 0.13,
          attack: 0.015
        });
        break;
      }

      case "throw_release": {
        const quality = ev.quality || "good";
        if (quality === "laser") {
          // Blistering laser throw whip: fast downward-then-upward zip (1400Hz -> 480Hz -> 1750Hz) + crisp 880Hz snap
          playNoiseBurst({
            start: now,
            dur: 0.17,
            filterType: "bandpass",
            freq: 1400,
            freqMid: 480,
            freqEnd: 1750,
            midRatio: 0.45,
            q: 1.5,
            gain: 0.38,
            attack: 0.006
          });
          playNoiseBurst({
            start: now,
            dur: 0.13,
            filterType: "bandpass",
            freq: 1400,
            freqEnd: 480,
            q: 2.6,
            gain: 0.24,
            attack: 0.004
          });
          playTone({
            start: now,
            dur: 0.055,
            type: "triangle",
            freq: 880,
            freqEnd: 1320,
            gain: 0.22,
            attack: 0.001
          });
          playTone({
            start: now,
            dur: 0.04,
            type: "sine",
            freq: 880,
            freqEnd: 440,
            gain: 0.16,
            attack: 0.001
          });
        } else if (quality === "errant") {
          // Sloppy wild-throw whoosh + brief comic off-key clank
          playNoiseBurst({
            start: now,
            dur: 0.19,
            filterType: "bandpass",
            freq: 440,
            freqMid: 780,
            freqEnd: 220,
            midRatio: 0.38,
            q: 0.9,
            gain: 0.24,
            attack: 0.015,
            pink: true
          });
          playTone({
            start: now + 0.06,
            dur: 0.11,
            type: "triangle",
            freq: 311,
            freqEnd: 275,
            gain: 0.14,
            attack: 0.003
          });
          playTone({
            start: now + 0.065,
            dur: 0.11,
            type: "sawtooth",
            freq: 438,
            freqEnd: 395,
            gain: 0.11,
            attack: 0.003,
            filterType: "lowpass",
            filterFreq: 1400
          });
          playNoiseBurst({
            start: now + 0.06,
            dur: 0.055,
            filterType: "bandpass",
            freq: 980,
            q: 5.0,
            gain: 0.18,
            attack: 0.001
          });
        } else {
          // "good": clean baseball throw whoosh
          playNoiseBurst({
            start: now,
            dur: 0.14,
            filterType: "bandpass",
            freq: 520,
            freqMid: 1150,
            freqEnd: 460,
            midRatio: 0.42,
            q: 1.3,
            gain: 0.24,
            attack: 0.014
          });
          playTone({
            start: now,
            dur: 0.10,
            type: "sine",
            freq: 340,
            freqEnd: 210,
            gain: 0.05,
            attack: 0.008
          });
        }
        break;
      }

      case "double_play": {
        // Signature twin glove pops (pop... POP! spaced 160ms apart) + triumphant crowd roar + 4-note organ sting
        playMittPop(now, 0.88);
        playMittPop(now + 0.16, 1.15);
        playCrowdRoar(now + 0.22, 1.75, 0.29);
        playDoublePlaySting(now + 0.26);
        break;
      }

      case "sac_fly": {
        // Glove catch pop + warm rising crowd cheer
        playMittPop(now, 0.92);
        playTone({
          start: now + 0.07,
          dur: 0.12,
          type: "triangle",
          freq: 698.46, // F5
          freqEnd: 880.0, // A5
          gain: 0.095,
          attack: 0.006
        });
        playCrowdRoar(now + 0.08, 1.35, 0.23);
        break;
      }

      // --- Phase 3 Drama, Mound Brawls & Dugout Buff Minigames ---

      case "hbp": {
        // Heavy dull padded body thud (lowpass thump 130Hz -> 55Hz + soft cloth impact) + angry shocked crowd gasp/boo!
        playTone({
          start: now,
          dur: 0.12,
          type: "sine",
          freq: 130,
          freqEnd: 55,
          gain: 0.50,
          attack: 0.002,
          filterType: "lowpass",
          filterFreq: 260
        });
        playNoiseBurst({
          start: now,
          dur: 0.11,
          filterType: "lowpass",
          freq: 320,
          freqEnd: 95,
          gain: 0.38,
          attack: 0.002,
          pink: true
        });
        // Soft padded cloth impact slap
        playNoiseBurst({
          start: now,
          dur: 0.062,
          filterType: "bandpass",
          freq: 680,
          freqEnd: 280,
          q: 1.2,
          gain: 0.26,
          attack: 0.002,
          pink: true
        });
        playCrowdGaspBoo(now + 0.07);
        break;
      }

      case "umpire_warning": {
        // Stern authoritative two-tone umpire whistle/warning horn (sharp 880Hz + 660Hz brassy buzz, 260ms)
        const dur = 0.26;
        // 880Hz sharp brassy upper tone
        playTone({
          start: now,
          dur: dur,
          type: "sawtooth",
          freq: 880,
          freqEnd: 874,
          gain: 0.20,
          attack: 0.006,
          sustain: 0.18,
          filterType: "lowpass",
          filterFreq: 2300,
          filterQ: 1.9
        });
        playTone({
          start: now,
          dur: dur,
          type: "triangle",
          freq: 880,
          freqEnd: 878,
          detune: 5,
          gain: 0.14,
          attack: 0.005,
          sustain: 0.18
        });
        // 660Hz stern brassy lower tone
        playTone({
          start: now,
          dur: dur,
          type: "sawtooth",
          freq: 660,
          freqEnd: 656,
          detune: -5,
          gain: 0.20,
          attack: 0.006,
          sustain: 0.18,
          filterType: "lowpass",
          filterFreq: 1900,
          filterQ: 1.8
        });
        // Grounding lower octave brass body (330Hz)
        playTone({
          start: now,
          dur: dur,
          type: "triangle",
          freq: 330,
          freqEnd: 328,
          gain: 0.10,
          attack: 0.008,
          sustain: 0.17
        });
        // Sharp whistle air chiff on attack
        playNoiseBurst({
          start: now,
          dur: 0.042,
          filterType: "bandpass",
          freq: 2600,
          q: 2.8,
          gain: 0.12,
          attack: 0.002
        });
        break;
      }

      case "brawl_start": {
        // Classic boxing ring bell "DING! DING! DING!" (0ms, 140ms, 280ms) + rowdy stadium crowd roar!
        playBoxingBell(now, 0.34, 0.31);
        playBoxingBell(now + 0.14, 0.34, 0.32);
        playBoxingBell(now + 0.28, 0.72, 0.36);
        playCrowdRoar(now + 0.06, 2.15, 0.32);
        break;
      }

      case "brawl_swing": {
        // Snappy boxing glove air-jab whoosh: higher pitch for "L" jab, heavier lower swoosh for "R" hook
        const rawHand = String(ev.hand || ev.side || ev.punch || ev.dir || ev.kind || "L").toUpperCase();
        const isRightHook = rawHand === "R" || rawHand === "RIGHT" || rawHand === "HOOK" || rawHand === "HEAVY";
        if (isRightHook) {
          playNoiseBurst({
            start: now,
            dur: 0.165,
            filterType: "bandpass",
            freq: 250,
            freqMid: 960,
            freqEnd: 300,
            midRatio: 0.44,
            q: 1.5,
            gain: 0.38,
            attack: 0.014,
            pink: true
          });
          playTone({
            start: now + 0.01,
            dur: 0.11,
            type: "sine",
            freq: 175,
            freqEnd: 74,
            gain: 0.16,
            attack: 0.012
          });
        } else {
          playNoiseBurst({
            start: now,
            dur: 0.105,
            filterType: "bandpass",
            freq: 760,
            freqMid: 2150,
            freqEnd: 940,
            midRatio: 0.42,
            q: 2.3,
            gain: 0.32,
            attack: 0.008
          });
          playNoiseBurst({
            start: now,
            dur: 0.045,
            filterType: "highpass",
            freq: 2400,
            gain: 0.12,
            attack: 0.005
          });
        }
        break;
      }

      case "brawl_hit": {
        if (ev.counter === true) {
          // THUNDEROUS COUNTER-PUNCH KO IMPACT!
          // Heavy bass punch (110Hz -> 36Hz)
          playTone({
            start: now,
            dur: 0.28,
            type: "sine",
            freq: 110,
            freqEnd: 36,
            gain: 0.58,
            attack: 0.002
          });
          playTone({
            start: now,
            dur: 0.12,
            type: "triangle",
            freq: 220,
            freqEnd: 62,
            gain: 0.26,
            attack: 0.001
          });
          // Crisp leather slap + meaty impact body
          playNoiseBurst({
            start: now,
            dur: 0.048,
            filterType: "bandpass",
            freq: 1950,
            freqEnd: 920,
            q: 1.8,
            gain: 0.50,
            attack: 0.001
          });
          playNoiseBurst({
            start: now,
            dur: 0.024,
            filterType: "highpass",
            freq: 2800,
            gain: 0.32,
            attack: 0.001
          });
          playNoiseBurst({
            start: now,
            dur: 0.095,
            filterType: "bandpass",
            freq: 250,
            freqEnd: 110,
            q: 1.5,
            gain: 0.44,
            attack: 0.001,
            pink: true
          });
          // Comic electric star chime
          playCounterStarChime(now + 0.02);
          // Huge crowd "OOOOH!" roar
          playNoiseBurst({
            start: now + 0.05,
            dur: 1.30,
            filterType: "bandpass",
            freq: 520,
            freqMid: 1080,
            freqEnd: 620,
            midRatio: 0.26,
            q: 1.8,
            gain: 0.29,
            attack: 0.10,
            hold: 0.24,
            linearDecay: true,
            pink: true
          });
          playCrowdRoar(now + 0.07, 1.85, 0.33);
        } else {
          // Normal punch (target === "cpu" or "you"): punchy arcade boxing leather thwack
          const isPlayerHit = ev.target === "you";
          const pMul = (isPlayerHit ? 0.90 : 1.05) * randRange(0.96, 1.04);
          // Low punch thump
          playTone({
            start: now,
            dur: 0.105,
            type: "sine",
            freq: 145 * pMul,
            freqEnd: 52,
            gain: 0.42,
            attack: 0.001
          });
          // Tight mid leather crack
          playNoiseBurst({
            start: now,
            dur: 0.042,
            filterType: "bandpass",
            freq: 1450 * pMul,
            freqEnd: 760 * pMul,
            q: 2.2,
            gain: 0.40,
            attack: 0.001
          });
          // Meaty boxing glove pocket thwack
          playNoiseBurst({
            start: now,
            dur: 0.075,
            filterType: "bandpass",
            freq: 340 * pMul,
            freqEnd: 160,
            q: 1.7,
            gain: 0.38,
            attack: 0.001,
            pink: true
          });
        }
        break;
      }

      case "brawl_end": {
        if (ev.winner === "you") {
          // Knockout bell + triumphant crowd cheer & short organ riff!
          playBoxingBell(now, 0.52, 0.33);
          playBoxingBell(now + 0.15, 0.85, 0.38);
          playCrowdRoar(now + 0.10, 2.20, 0.33);
          playBrawlVictoryOrgan(now + 0.24);
        } else {
          // Heavy canvas KO thud + comic downward whistle/groan!
          playTone({
            start: now,
            dur: 0.24,
            type: "sine",
            freq: 95,
            freqEnd: 32,
            gain: 0.52,
            attack: 0.002
          });
          playNoiseBurst({
            start: now,
            dur: 0.22,
            filterType: "lowpass",
            freq: 290,
            freqEnd: 85,
            gain: 0.42,
            attack: 0.003,
            pink: true
          });
          // Secondary ring-canvas bounce thump
          playTone({
            start: now + 0.13,
            dur: 0.11,
            type: "sine",
            freq: 76,
            freqEnd: 42,
            gain: 0.18,
            attack: 0.004
          });
          // Comic downward KO slide-whistle
          playTone({
            start: now + 0.06,
            dur: 0.48,
            type: "sine",
            freq: 1380,
            freqMid: 680,
            freqEnd: 310,
            midRatio: 0.55,
            gain: 0.19,
            attack: 0.012
          });
          playTone({
            start: now + 0.06,
            dur: 0.44,
            type: "triangle",
            freq: 690,
            freqEnd: 155,
            gain: 0.065,
            attack: 0.014
          });
          // Crowd groan
          playCrowdSigh(now + 0.16, 1.05, 0.23);
        }
        break;
      }

      case "dugout_flip": {
        // Playful hollow plastic water-bottle toss swoosh (320Hz -> 620Hz rising whoosh)
        playNoiseBurst({
          start: now,
          dur: 0.18,
          filterType: "bandpass",
          freq: 320,
          freqEnd: 620,
          q: 2.8,
          gain: 0.29,
          attack: 0.016,
          pink: true
        });
        playTone({
          start: now,
          dur: 0.16,
          type: "triangle",
          freq: 320,
          freqEnd: 620,
          gain: 0.15,
          attack: 0.012,
          filterType: "lowpass",
          filterFreq: 1200
        });
        // Subtle playful spinning bottle flutter
        playTone({
          start: now + 0.055,
          dur: 0.095,
          type: "sine",
          freq: 480,
          freqEnd: 740,
          gain: 0.07,
          attack: 0.008
        });
        break;
      }

      case "dugout_pop": {
        // Hilarious rubbery bubblegum "BLOOP-POP!" (tension stretch + elastic pop + comic crowd chuckle/chime!)
        // 1. Rapid bubble-tension pitch stretch ("BLOOP-")
        playTone({
          start: now,
          dur: 0.095,
          type: "sine",
          freq: 220,
          freqMid: 540,
          freqEnd: 920,
          midRatio: 0.62,
          gain: 0.22,
          attack: 0.008
        });
        playTone({
          start: now + 0.008,
          dur: 0.085,
          type: "triangle",
          freq: 440,
          freqEnd: 1380,
          gain: 0.08,
          attack: 0.008
        });
        // 2. Sharp elastic rubbery "POP!" transient
        playTone({
          start: now + 0.092,
          dur: 0.028,
          type: "sine",
          freq: 1180,
          freqEnd: 240,
          gain: 0.42,
          attack: 0.001
        });
        playNoiseBurst({
          start: now + 0.092,
          dur: 0.026,
          filterType: "bandpass",
          freq: 2100,
          freqEnd: 950,
          q: 3.6,
          gain: 0.36,
          attack: 0.001
        });
        // Tiny rubbery elastic bounce tail
        playTone({
          start: now + 0.116,
          dur: 0.045,
          type: "sine",
          freq: 360,
          freqEnd: 560,
          gain: 0.12,
          attack: 0.003
        });
        // 3. Comic crowd chuckle + playful pop chime
        playTone({
          start: now + 0.14,
          dur: 0.085,
          type: "triangle",
          freq: 783.99, // G5
          gain: 0.12,
          attack: 0.003
        });
        playTone({
          start: now + 0.205,
          dur: 0.16,
          type: "triangle",
          freq: 1046.50, // C6
          gain: 0.13,
          attack: 0.003
        });
        const chuckles = [0.15, 0.23, 0.31];
        for (let i = 0; i < chuckles.length; i++) {
          playNoiseBurst({
            start: now + chuckles[i],
            dur: 0.068,
            filterType: "bandpass",
            freq: 820 + i * 95,
            freqEnd: 580 + i * 40,
            q: 2.2,
            gain: 0.13 - i * 0.022,
            attack: 0.008,
            pink: true
          });
        }
        break;
      }

      case "dugout_tick": {
        // Crisp wooden peg Prize Wheel click (short high-Q woody click 1400Hz, 18ms)
        const pMul = randRange(0.97, 1.04);
        playNoiseBurst({
          start: now,
          dur: 0.018,
          filterType: "bandpass",
          freq: 1400 * pMul,
          freqEnd: 1180 * pMul,
          q: 8.5,
          gain: 0.36,
          attack: 0.001
        });
        playTone({
          start: now,
          dur: 0.018,
          type: "triangle",
          freq: 1400 * pMul,
          freqEnd: 980 * pMul,
          gain: 0.24,
          attack: 0.001
        });
        playNoiseBurst({
          start: now,
          dur: 0.009,
          filterType: "highpass",
          freq: 2800,
          gain: 0.12,
          attack: 0.001
        });
        break;
      }

      case "dugout_result": {
        if (ev.won === true) {
          // Bright sparkling BUFF UNLOCKED major arpeggio shimmer (C5-E5-G5-B5-C6) + cheering clap!
          playBuffArpeggio(now, true);
        } else {
          // Soft playful sad-trombone 2-note sigh (D4 -> C#4)
          playSoftSadTrombone(now);
        }
        break;
      }

      case "buff_activate": {
        // Crisp sparkling buff power-up chime
        playBuffArpeggio(now, false);
        break;
      }

      // --- Phase 4 Home Run Derby, League Championship, Shop, 2P Handoff & Gamepad ---

      case "derby_hr": {
        const rawStreak = Number(ev.streak);
        const streak = Number.isFinite(rawStreak) ? Math.max(0, rawStreak) : 0;
        const isFireball = !!ev.fireball;
        const isHot = isFireball || streak >= 3;
        const streakBoost = streak >= 3 ? Math.min(0.22, (streak - 2) * 0.06) : 0;
        const hotScale = 1.0 + (isFireball ? 0.16 : 0) + streakBoost;

        // 1. Explosive Derby cannon boom
        playDerbyCannonBoom(now, hotScale);

        // Extra fiery crackle burst when launching a fireball or hot streak blast
        if (isHot) {
          playNoiseBurst({
            start: now + 0.02,
            dur: 0.36,
            filterType: "bandpass",
            freq: 520,
            freqMid: 2600,
            freqEnd: 920,
            midRatio: 0.38,
            q: 1.4,
            gain: 0.24 * Math.min(1.25, hotScale),
            attack: 0.015,
            pink: true
          });
        }

        // 2. Shimmering major-9th celebration arpeggio
        playMaj9CelebrationArp(now + 0.09, hotScale);

        // 3. Crowd roar surge + Derby fireworks
        const crowdDur = isHot ? 2.65 : 1.95;
        const crowdGain = clamp(0.29 + (hotScale - 1) * 0.22, 0.28, 0.37);
        playCrowdRoar(now + 0.10, crowdDur, crowdGain);
        playFireworks(now + 0.46, isHot ? 3 : 2);
        break;
      }

      case "derby_fireball": {
        const rawStreak = Number(ev.streak);
        const streak = Number.isFinite(rawStreak) ? rawStreak : 3;
        playDerbyFireballIgnition(now, streak);
        break;
      }

      case "derby_out": {
        // Crisp arcade low buzzer/horn thud (distinct from normal strikeout cadence)
        const rawRem = Number(ev.remaining);
        const isFinal = !!ev.final || (Number.isFinite(rawRem) && rawRem <= 0);
        const dur = isFinal ? 0.38 : 0.28;

        // 1. Heavy tactile arcade thud
        playTone({
          start: now,
          dur: 0.12,
          type: "sine",
          freq: 118,
          freqEnd: 42,
          gain: 0.46,
          attack: 0.002
        });
        playNoiseBurst({
          start: now,
          dur: 0.075,
          filterType: "lowpass",
          freq: 420,
          freqEnd: 120,
          gain: 0.30,
          attack: 0.001,
          pink: true
        });

        // 2. Crisp dissonant arcade low buzzer dyad (D3 + Eb3 + D2 sub)
        playTone({
          start: now + 0.006,
          dur: dur,
          type: "sawtooth",
          freq: 146.83, // D3
          freqEnd: 142.0,
          gain: 0.22,
          attack: 0.003,
          sustain: dur * 0.68,
          filterType: "lowpass",
          filterFreq: 1180,
          filterQ: 2.0
        });
        playTone({
          start: now + 0.006,
          dur: dur,
          type: "square",
          freq: 155.56, // Eb3 crunch
          freqEnd: 149.5,
          gain: 0.15,
          attack: 0.003,
          sustain: dur * 0.65,
          filterType: "lowpass",
          filterFreq: 960,
          filterQ: 1.8
        });
        playTone({
          start: now + 0.006,
          dur: dur,
          type: "triangle",
          freq: 73.42, // D2 grounding sub
          freqEnd: 70.0,
          gain: 0.24,
          attack: 0.003,
          sustain: dur * 0.68
        });

        // 3. Buzzer horn reed rattle + brief subdued crowd sigh
        playNoiseBurst({
          start: now + 0.008,
          dur: dur * 0.85,
          filterType: "bandpass",
          freq: 520,
          freqEnd: 340,
          q: 2.4,
          gain: 0.15,
          attack: 0.004,
          pink: true
        });
        playCrowdSigh(now + 0.08, 0.52, 0.14);
        break;
      }

      case "derby_end": {
        // Grand stadium gong + celebratory organ cadence & crowd swell
        const isRecord = !!(ev.newRecord || ev.highScore || ev.won);
        playStadiumGong(now, 0.35);

        // Celebratory Hammond organ cadence following the gong bloom
        const cadence = [
          { notes: [349.23, 440.00, 523.25], t: 0.36, d: 0.18, vol: 0.12 },              // F major
          { notes: [392.00, 493.88, 587.33], t: 0.55, d: 0.18, vol: 0.13 },              // G major
          { notes: [523.25, 659.25, 783.99, 1046.50], t: 0.75, d: 0.86, vol: 0.14 }      // C major resolve!
        ];
        for (let i = 0; i < cadence.length; i++) {
          const ch = cadence[i];
          for (let j = 0; j < ch.notes.length; j++) {
            playOrganNote(ch.notes[j], now + ch.t, ch.d, ch.vol, {
              brass: i === cadence.length - 1,
              lpFreq: 3500,
              noClick: j > 0
            });
          }
        }

        if (isRecord) {
          playMaj9CelebrationArp(now + 0.82, 1.15);
        }

        playCrowdRoar(now + 0.16, 2.85, 0.34);
        playFireworks(now + 0.68, isRecord ? 4 : 2);
        break;
      }

      case "league_win": {
        const isChamp = !!(ev.championship || ev.tier === "championship" || ev.trophy);
        playChampionshipFanfare(now, isChamp);
        break;
      }

      case "trophy": {
        playChampionshipFanfare(now, true);
        break;
      }

      case "coin_gain": {
        // Sparkling retro-modern dual-tone coin chime (B5 -> E6)
        const rawAmt = Number(ev.amount != null ? ev.amount : ev.count);
        const isBig = !!ev.big || (Number.isFinite(rawAmt) && rawAmt >= 50);

        // Crisp metallic coin-clink transient
        playNoiseBurst({
          start: now,
          dur: 0.014,
          filterType: "bandpass",
          freq: 4800,
          q: 3.6,
          gain: 0.13,
          attack: 0.001
        });

        // Note 1: bright B5 (987.77Hz)
        playTone({
          start: now,
          dur: 0.085,
          type: "sine",
          freq: 987.77,
          freqEnd: 991.0,
          gain: 0.22,
          attack: 0.002
        });
        playTone({
          start: now,
          dur: 0.070,
          type: "triangle",
          freq: 1975.53,
          gain: 0.085,
          attack: 0.002
        });

        // Note 2: sparkling E6 (1318.51Hz)
        playTone({
          start: now + 0.072,
          dur: isBig ? 0.14 : 0.28,
          type: "sine",
          freq: 1318.51,
          freqEnd: 1322.0,
          gain: 0.24,
          attack: 0.002
        });
        playTone({
          start: now + 0.072,
          dur: isBig ? 0.12 : 0.23,
          type: "triangle",
          freq: 2637.02,
          gain: 0.09,
          attack: 0.002
        });

        // Bonus sparkling 3rd high ping (B6) for big payouts
        if (isBig) {
          playTone({
            start: now + 0.145,
            dur: 0.30,
            type: "sine",
            freq: 1975.53,
            freqEnd: 1984.0,
            gain: 0.18,
            attack: 0.002
          });
          playTone({
            start: now + 0.145,
            dur: 0.24,
            type: "triangle",
            freq: 3951.07,
            gain: 0.06,
            attack: 0.002
          });
        }
        break;
      }

      case "upgrade_buy": {
        // Power-up chord cascade with tactile purchase click & sparkling top bloom
        const rawLevel = Number(ev.level != null ? ev.level : ev.tier);
        const levelLift = Number.isFinite(rawLevel) ? clamp((rawLevel - 1) * 0.025, 0, 0.12) : 0;
        const mul = 1 + levelLift;

        // Tactile register confirm click
        playNoiseBurst({
          start: now,
          dur: 0.016,
          filterType: "bandpass",
          freq: 3400,
          q: 2.8,
          gain: 0.16,
          attack: 0.001
        });
        playTone({
          start: now,
          dur: 0.09,
          type: "sine",
          freq: 130.81, // C3 punch
          freqEnd: 82.0,
          gain: 0.20,
          attack: 0.002
        });

        // Ascending power-up cascade (C5 -> E5 -> G5 -> A5 -> C6 -> E6)
        const cascade = [523.25, 659.25, 783.99, 880.00, 1046.50, 1318.51];
        for (let i = 0; i < cascade.length; i++) {
          const t = now + i * 0.048;
          const isLast = i === cascade.length - 1;
          const f = cascade[i] * mul;
          playTone({
            start: t,
            dur: isLast ? 0.48 : 0.18,
            type: "triangle",
            freq: f,
            freqEnd: f * 1.005,
            detune: i % 2 === 0 ? -4 : 4,
            gain: isLast ? 0.20 : 0.145,
            attack: 0.002
          });
          playTone({
            start: t,
            dur: isLast ? 0.42 : 0.15,
            type: "sine",
            freq: f * 2,
            gain: isLast ? 0.085 : 0.06,
            attack: 0.002
          });
        }

        // Rich celebratory chord sustain at cascade top
        const topT = now + (cascade.length - 1) * 0.048;
        playOrganNote(523.25 * mul, topT, 0.44, 0.10, { lpFreq: 3800, noClick: true });
        playOrganNote(783.99 * mul, topT, 0.44, 0.10, { lpFreq: 3800, noClick: true });
        playOrganNote(1046.50 * mul, topT, 0.46, 0.12, { lpFreq: 4200, noClick: true });

        // High power-up sparkle sweep
        playNoiseBurst({
          start: now + 0.12,
          dur: 0.34,
          filterType: "bandpass",
          freq: 3200,
          freqEnd: 6800,
          q: 2.2,
          gain: 0.085,
          attack: 0.015
        });
        break;
      }

      case "handoff": {
        // Snappy 2-tone turn-switch chime for 2P Pass-and-Play handoffs
        const pTag = String(ev.player != null ? ev.player : "").toLowerCase();
        const isP2 = ev.player === 2 || pTag === "2" || pTag === "p2" || pTag === "home";
        const f1 = isP2 ? 587.33 : 523.25; // D5 or C5
        const f2 = isP2 ? 880.00 : 783.99; // A5 or G5 (clean fifth jump)

        // Subtle airy turn-switch tick
        playNoiseBurst({
          start: now,
          dur: 0.036,
          filterType: "bandpass",
          freq: 1800,
          freqEnd: 3200,
          q: 1.8,
          gain: 0.09,
          attack: 0.003
        });

        // Tone 1 (snappy wood/marimba-like triangle + sine)
        playTone({
          start: now,
          dur: 0.085,
          type: "triangle",
          freq: f1,
          freqEnd: f1 * 1.003,
          gain: 0.21,
          attack: 0.002
        });
        playTone({
          start: now,
          dur: 0.075,
          type: "sine",
          freq: f1 * 2,
          gain: 0.065,
          attack: 0.002
        });

        // Tone 2 (bright resolved fifth)
        playTone({
          start: now + 0.082,
          dur: 0.22,
          type: "triangle",
          freq: f2,
          freqEnd: f2 * 1.004,
          gain: 0.23,
          attack: 0.002
        });
        playTone({
          start: now + 0.082,
          dur: 0.18,
          type: "sine",
          freq: f2 * 2,
          gain: 0.08,
          attack: 0.002
        });
        break;
      }

      case "mercy_rule": {
        // Dramatic umpire bell + commanding stadium horn blast
        playBoxingBell(now, 0.42, 0.34);
        playBoxingBell(now + 0.16, 0.80, 0.38);
        playStadiumHorn(now + 0.26, 0.96, 0.27);
        playCrowdRoar(now + 0.18, 2.35, 0.30);
        break;
      }

      case "controller_connect": {
        // Clean pleasant 2-note glassy synth chime for Bluetooth/USB gamepad connect
        const rawIdx = Number(ev.index != null ? ev.index : ev.slot);
        const slot = Number.isFinite(rawIdx) ? clamp(Math.floor(rawIdx), 0, 3) : 0;
        const slotMul = Math.pow(1.059463, slot); // gentle semitone lift per controller slot
        const n1 = 659.25 * slotMul; // E5
        const n2 = 987.77 * slotMul; // B5

        // Note 1: smooth glassy ping
        playTone({
          start: now,
          dur: 0.105,
          type: "sine",
          freq: n1,
          freqEnd: n1 * 1.002,
          gain: 0.20,
          attack: 0.004
        });
        playTone({
          start: now,
          dur: 0.085,
          type: "triangle",
          freq: n1 * 2,
          gain: 0.045,
          attack: 0.004
        });

        // Note 2: warm resolving fifth
        playTone({
          start: now + 0.09,
          dur: 0.28,
          type: "sine",
          freq: n2,
          freqEnd: n2 * 1.002,
          gain: 0.22,
          attack: 0.004
        });
        playTone({
          start: now + 0.09,
          dur: 0.22,
          type: "triangle",
          freq: n2 * 2,
          gain: 0.055,
          attack: 0.004
        });
        break;
      }

      default:
        break;
    }
  }

  // --- Stadium Crowd Ambience Bed ---

  function startAmbienceInternal() {
    if (!ctx || !compressor || !pinkNoiseBuf || muted || !ambienceWanted) return;
    if (ctx.state !== "running") return;
    if (ambienceState) return;

    try {
      const now = ctx.currentTime;
      const src = ctx.createBufferSource();
      src.buffer = pinkNoiseBuf;
      src.loop = true;

      const bp = ctx.createBiquadFilter();
      bp.type = "bandpass";
      bp.frequency.setValueAtTime(520, now);
      bp.Q.setValueAtTime(0.85, now);

      const lp = ctx.createBiquadFilter();
      lp.type = "lowpass";
      lp.frequency.setValueAtTime(1450, now);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(AMBIENCE_GAIN, now + 0.65);

      // Gentle slow LFO breathing swell on both filter warmth and volume
      const lfo = ctx.createOscillator();
      lfo.type = "sine";
      lfo.frequency.setValueAtTime(0.14, now);

      const lfoFreqGain = ctx.createGain();
      lfoFreqGain.gain.setValueAtTime(95, now);

      const lfoAmpGain = ctx.createGain();
      lfoAmpGain.gain.setValueAtTime(0.007, now);

      lfo.connect(lfoFreqGain);
      lfoFreqGain.connect(bp.frequency);

      lfo.connect(lfoAmpGain);
      lfoAmpGain.connect(gain.gain);

      src.connect(bp);
      bp.connect(lp);
      lp.connect(gain);
      gain.connect(compressor);

      src.start(now, Math.random() * (NOISE_SECONDS * 0.5));
      lfo.start(now);

      ambienceState = { src, lfo, bp, lp, lfoFreqGain, lfoAmpGain, gain };
    } catch (_) {
      ambienceState = null;
    }
  }

  function stopAmbienceInternal() {
    const st = ambienceState;
    if (!st) return;
    ambienceState = null;

    try {
      const now = ctx ? ctx.currentTime : 0;
      const stopAt = now + 0.22;
      if (ctx) {
        st.gain.gain.cancelScheduledValues(now);
        st.gain.gain.setValueAtTime(Math.max(0.0001, st.gain.gain.value || AMBIENCE_GAIN), now);
        st.gain.gain.linearRampToValueAtTime(0.0001, stopAt);
      }
      const nodes = [st.src, st.lfo, st.bp, st.lp, st.lfoFreqGain, st.lfoAmpGain, st.gain];
      bindAutoCleanup(st.src, nodes);
      try { st.src.stop(stopAt + 0.02); } catch (_) { safeDisconnect(nodes); }
      try { st.lfo.stop(stopAt + 0.02); } catch (_) {}
    } catch (_) {
      safeDisconnect([st.src, st.lfo, st.bp, st.lp, st.lfoFreqGain, st.lfoAmpGain, st.gain]);
    }
  }

  // --- Public API ---

  function unlock() {
    try {
      const c = ensureContext();
      if (!c) return;
      const state = c.state;
      // Prime a 1-sample silent buffer on first gesture (and when waking from iOS "interrupted")
      primeSilentBuffer(c, state === "interrupted");

      if (state === "running") {
        if (ambienceWanted && !muted) startAmbienceInternal();
        return;
      }
      if ((state === "suspended" || state === "interrupted") && typeof c.resume === "function") {
        let p;
        try {
          p = c.resume();
        } catch (_) {
          p = null;
        }
        if (p && typeof p.then === "function") {
          p.then(function () {
            primeSilentBuffer(c, false);
            if (ambienceWanted && !muted && c.state === "running") {
              startAmbienceInternal();
            }
          }).catch(function () {});
        }
      }
    } catch (_) {}
  }

  function isMuted() {
    return !!muted;
  }

  function setMuted(nextMuted) {
    muted = !!nextMuted;
    try {
      if (typeof root.localStorage !== "undefined" && root.localStorage) {
        root.localStorage.setItem(STORAGE_KEY, muted ? "1" : "0");
      }
    } catch (_) {}

    try {
      if (ctx && masterGain) {
        const now = ctx.currentTime;
        const current = masterGain.gain.value;
        masterGain.gain.cancelScheduledValues(now);
        masterGain.gain.setValueAtTime(current, now);
        masterGain.gain.linearRampToValueAtTime(muted ? 0 : MASTER_GAIN, now + 0.04);
      }
      if (muted) {
        stopAmbienceInternal();
      } else if (ambienceWanted && ctx && ctx.state === "running") {
        startAmbienceInternal();
      }
    } catch (_) {}
  }

  function toggleMute() {
    setMuted(!muted);
    return muted;
  }

  function setAmbience(active) {
    ambienceWanted = !!active;
    try {
      if (ambienceWanted) {
        if (!muted && ctx && ctx.state === "running") {
          startAmbienceInternal();
        }
      } else {
        stopAmbienceInternal();
      }
    } catch (_) {}
  }

  function play(ev) {
    if (!ev || typeof ev !== "object" || !ev.type) return;
    if (muted) return;

    try {
      const c = ensureContext();
      if (!c) return;

      if (c.state === "running") {
        dispatchEvent(ev);
        return;
      }

      if ((c.state === "suspended" || c.state === "interrupted") && typeof c.resume === "function") {
        const reqTime = Date.now();
        let p;
        try {
          p = c.resume();
        } catch (_) {
          p = null;
        }
        if (p && typeof p.then === "function") {
          p.then(function () {
            if (!muted && c.state === "running" && Date.now() - reqTime < 150) {
              try { dispatchEvent(ev); } catch (_) {}
              if (ambienceWanted) startAmbienceInternal();
            }
          }).catch(function () {});
        }
      }
    } catch (_) {}
  }

  const API = {
    unlock,
    isMuted,
    setMuted,
    toggleMute,
    setAmbience,
    play
  };

  root.GF_SFX = API;
  if (typeof module !== "undefined" && module.exports) {
    module.exports = API;
  }
})(typeof window !== "undefined" ? window : globalThis);
