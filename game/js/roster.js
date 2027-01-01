/*
   9-player customizable roster, team palettes, bat styles, and Baseball 9
   stat modifiers for Five Inning Slugger.
   Safe localStorage wrapper with in-memory fallback — ZERO DOM dependencies. */
(function (root) {
  "use strict";

  const STORAGE_KEY = "fis_roster_v1";

  function getData() {
    if (root.GF_DATA) return root.GF_DATA;
    if (typeof require === "function") {
      try { return require("./data.js"); } catch (_) {}
    }
    return null;
  }

  function clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
  }

  const FALLBACK_COLORS = [
    ["royal", "ROYAL BLUE", "#1d63dc", "#f1f5f9", "#0e3b8c", "#60a5fa"]
  ];
  const FALLBACK_BATS = [
    { id: "ash", name: "CLASSIC ASH", top: "#e6c387", mid: "#c89d54", bot: "#966d2e", grip: "#231c18" }
  ];
  const FALLBACK_SKIN_COUNT = 6;
  const FALLBACK_FACIAL = ["none", "goatee", "mustache", "beard"];
  const FALLBACK_EYEWEAR = ["none", "shades", "eyeblack"];
  const FALLBACK_STANCES = ["balanced", "open", "closed", "crouched"];
  const FALLBACK_NAMES = [
    "Dingus Dingerson", "Babe Blitz", "Manny Masher", "Ace Maverick",
    "Slider Sam", "Bucky Barrel", "Ricky Rockets", "Tater Tot",
    "Flash Gordon", "Duke Diamond", "Hondo Hammer", "Clutch Carter",
    "Ziggy Zoom", "Boomer Brooks", "Slick Rick", "Jett Jackson",
    "Gordy Glove", "Chaz Crusher"
  ];

  function getCustomizer() {
    const D = getData();
    const c = D && D.customizer ? D.customizer : {};
    return {
      teamColors: Array.isArray(c.teamColors) && c.teamColors.length ? c.teamColors : FALLBACK_COLORS,
      batStyles: Array.isArray(c.batStyles) && c.batStyles.length ? c.batStyles : FALLBACK_BATS,
      skinTones: Array.isArray(c.skinTones) && c.skinTones.length ? c.skinTones : new Array(FALLBACK_SKIN_COUNT).fill("#f1c9a5"),
      facialHairs: Array.isArray(c.facialHairs) && c.facialHairs.length ? c.facialHairs : FALLBACK_FACIAL,
      eyewears: Array.isArray(c.eyewears) && c.eyewears.length ? c.eyewears : FALLBACK_EYEWEAR,
      stances: Array.isArray(c.stances) && c.stances.length ? c.stances : FALLBACK_STANCES,
      funNames: Array.isArray(c.funNames) && c.funNames.length ? c.funNames : FALLBACK_NAMES
    };
  }

  const DEFAULT_ROSTER = {
    teamName: "SLUGGERS",
    colorId: "royal",
    batStyle: "ash",
    lineup: [
      { id: 0, name: "Ricky Rockets",    pos: "CF", num: "1",  contact: 82, power: 68, eye: 80, speed: 94, skin: 2, facialHair: "none",     eyewear: "shades",   stance: "crouched" },
      { id: 1, name: "Slick Rick",       pos: "SS", num: "7",  contact: 86, power: 72, eye: 82, speed: 84, skin: 1, facialHair: "mustache", eyewear: "none",     stance: "balanced" },
      { id: 2, name: "Dingus Dingerson", pos: "1B", num: "99", contact: 84, power: 94, eye: 78, speed: 58, skin: 0, facialHair: "goatee",   eyewear: "shades",   stance: "open" },
      { id: 3, name: "Babe Blitz",       pos: "DH", num: "44", contact: 76, power: 95, eye: 74, speed: 52, skin: 3, facialHair: "beard",    eyewear: "eyeblack", stance: "closed" },
      { id: 4, name: "Duke Diamond",     pos: "RF", num: "27", contact: 80, power: 84, eye: 76, speed: 78, skin: 4, facialHair: "goatee",   eyewear: "eyeblack", stance: "balanced" },
      { id: 5, name: "Clutch Carter",    pos: "3B", num: "15", contact: 78, power: 82, eye: 80, speed: 68, skin: 1, facialHair: "none",     eyewear: "none",     stance: "open" },
      { id: 6, name: "Jett Jackson",     pos: "LF", num: "21", contact: 77, power: 74, eye: 75, speed: 88, skin: 5, facialHair: "mustache", eyewear: "shades",   stance: "crouched" },
      { id: 7, name: "Gordy Glove",      pos: "C",  num: "12", contact: 74, power: 76, eye: 84, speed: 54, skin: 2, facialHair: "beard",    eyewear: "none",     stance: "balanced" },
      { id: 8, name: "Ziggy Zoom",       pos: "2B", num: "4",  contact: 81, power: 62, eye: 80, speed: 92, skin: 0, facialHair: "none",     eyewear: "eyeblack", stance: "crouched" }
    ],
    pitchers: [
      { id: 0, name: "Ace Maverick",  pos: "SP", num: "34", velocity: 88, control: 84, stamina: 86, skin: 1, facialHair: "goatee",   eyewear: "none" },
      { id: 1, name: "Slider Sam",    pos: "RP", num: "52", velocity: 84, control: 88, stamina: 74, skin: 3, facialHair: "mustache", eyewear: "shades" },
      { id: 2, name: "Boomer Brooks", pos: "CL", num: "98", velocity: 95, control: 76, stamina: 68, skin: 4, facialHair: "beard",    eyewear: "eyeblack" }
    ]
  };

  let memoryStore = null;

  function cloneRoster(r) {
    return {
      teamName: r.teamName,
      colorId: r.colorId,
      batStyle: r.batStyle,
      lineup: r.lineup.map((p) => Object.assign({}, p)),
      pitchers: r.pitchers.map((p) => Object.assign({}, p))
    };
  }

  function normRating(val, fallback) {
    const n = Number(val);
    return Number.isFinite(n) ? Math.round(clamp(n, 40, 99)) : fallback;
  }

  function normalize(raw) {
    const c = getCustomizer();
    const src = raw && typeof raw === "object" ? raw : {};

    const teamName = typeof src.teamName === "string" && src.teamName.trim().length > 0
      ? src.teamName.trim().slice(0, 18)
      : DEFAULT_ROSTER.teamName;

    const hasColor = c.teamColors.some((tc) => tc[0] === src.colorId);
    const colorId = hasColor ? src.colorId : DEFAULT_ROSTER.colorId;

    const hasBat = c.batStyles.some((bs) => bs.id === src.batStyle);
    const batStyle = hasBat ? src.batStyle : DEFAULT_ROSTER.batStyle;

    const rawLineup = Array.isArray(src.lineup) ? src.lineup : [];
    const lineup = DEFAULT_ROSTER.lineup.map((def, idx) => {
      const p = rawLineup[idx] && typeof rawLineup[idx] === "object" ? rawLineup[idx] : {};
      const skinMax = Math.max(1, c.skinTones.length) - 1;
      const skinNum = Number.isInteger(p.skin) ? clamp(p.skin, 0, skinMax) : def.skin;
      return {
        id: idx,
        name: typeof p.name === "string" && p.name.trim().length > 0 ? p.name.trim().slice(0, 22) : def.name,
        pos: typeof p.pos === "string" && p.pos.trim().length > 0 ? p.pos.trim().slice(0, 3) : def.pos,
        num: typeof p.num === "string" && p.num.trim().length > 0 ? p.num.trim().slice(0, 2)
           : typeof p.num === "number" && Number.isFinite(p.num) ? String(clamp(Math.round(p.num), 0, 99))
           : def.num,
        contact: normRating(p.contact, def.contact),
        power: normRating(p.power, def.power),
        eye: normRating(p.eye, def.eye),
        speed: normRating(p.speed, def.speed),
        skin: skinNum,
        facialHair: c.facialHairs.includes(p.facialHair) ? p.facialHair : def.facialHair,
        eyewear: c.eyewears.includes(p.eyewear) ? p.eyewear : def.eyewear,
        stance: c.stances.includes(p.stance) ? p.stance : def.stance
      };
    });

    const rawPitchers = Array.isArray(src.pitchers) ? src.pitchers : [];
    const pitchers = DEFAULT_ROSTER.pitchers.map((def, idx) => {
      const p = rawPitchers[idx] && typeof rawPitchers[idx] === "object" ? rawPitchers[idx] : {};
      const skinMax = Math.max(1, c.skinTones.length) - 1;
      const skinNum = Number.isInteger(p.skin) ? clamp(p.skin, 0, skinMax) : def.skin;
      return {
        id: idx,
        name: typeof p.name === "string" && p.name.trim().length > 0 ? p.name.trim().slice(0, 22) : def.name,
        pos: typeof p.pos === "string" && p.pos.trim().length > 0 ? p.pos.trim().slice(0, 3) : def.pos,
        num: typeof p.num === "string" && p.num.trim().length > 0 ? p.num.trim().slice(0, 2)
           : typeof p.num === "number" && Number.isFinite(p.num) ? String(clamp(Math.round(p.num), 0, 99))
           : def.num,
        velocity: normRating(p.velocity, def.velocity),
        control: normRating(p.control, def.control),
        stamina: normRating(p.stamina, def.stamina),
        skin: skinNum,
        facialHair: c.facialHairs.includes(p.facialHair) ? p.facialHair : def.facialHair,
        eyewear: c.eyewears.includes(p.eyewear) ? p.eyewear : def.eyewear
      };
    });

    return { teamName, colorId, batStyle, lineup, pitchers };
  }

  function getStorage() {
    try {
      if (typeof root !== "undefined" && root.localStorage &&
          typeof root.localStorage.getItem === "function" &&
          typeof root.localStorage.setItem === "function") {
        return root.localStorage;
      }
    } catch (_) {
      // Storage unavailable (private mode / sandboxed / Node)
    }
    return null;
  }

  function load() {
    const ls = getStorage();
    if (ls) {
      try {
        const txt = ls.getItem(STORAGE_KEY);
        if (txt) {
          const parsed = JSON.parse(txt);
          memoryStore = normalize(parsed);
          return cloneRoster(memoryStore);
        }
      } catch (_) {
        // Fall through to memoryStore / defaults
      }
    }
    if (!memoryStore) memoryStore = normalize(DEFAULT_ROSTER);
    return cloneRoster(memoryStore);
  }

  function save(roster) {
    const clean = normalize(roster);
    memoryStore = cloneRoster(clean);
    const ls = getStorage();
    if (ls) {
      try {
        ls.setItem(STORAGE_KEY, JSON.stringify(clean));
      } catch (_) {
        // Ignore quota / security errors; memoryStore remains updated
      }
    }
    return cloneRoster(clean);
  }

  function reset() {
    return save(DEFAULT_ROSTER);
  }

  function getTeamPalette(roster) {
    const c = getCustomizer();
    const id = roster && roster.colorId ? roster.colorId : DEFAULT_ROSTER.colorId;
    const entry = c.teamColors.find((tc) => tc[0] === id) || c.teamColors[0];
    return [entry[2], entry[3], entry[4], entry[5]];
  }

  function getBatStyle(roster) {
    const c = getCustomizer();
    const id = roster && roster.batStyle ? roster.batStyle : DEFAULT_ROSTER.batStyle;
    const found = c.batStyles.find((bs) => bs.id === id) || c.batStyles[0];
    return Object.assign({}, found);
  }

  function cycleList(list, curIdx, dir) {
    const step = dir < 0 ? -1 : 1;
    const len = list.length;
    if (len <= 0) return 0;
    const base = curIdx < 0 ? 0 : curIdx;
    return (base + step + len) % len;
  }

  function cycleTeamColor(roster, dir) {
    if (!roster) return roster;
    const c = getCustomizer();
    const idx = c.teamColors.findIndex((tc) => tc[0] === roster.colorId);
    const next = cycleList(c.teamColors, idx, dir === undefined ? 1 : dir);
    roster.colorId = c.teamColors[next][0];
    return roster;
  }

  function cycleBatStyle(roster, dir) {
    if (!roster) return roster;
    const c = getCustomizer();
    const idx = c.batStyles.findIndex((bs) => bs.id === roster.batStyle);
    const next = cycleList(c.batStyles, idx, dir === undefined ? 1 : dir);
    roster.batStyle = c.batStyles[next].id;
    return roster;
  }

  function cyclePlayerField(roster, idx, field, dir) {
    if (!roster || !Array.isArray(roster.lineup)) return roster;
    const p = roster.lineup[idx];
    if (!p) return roster;
    const c = getCustomizer();
    const step = dir !== undefined && dir < 0 ? -1 : 1;

    if (field === "facialHair") {
      const i = c.facialHairs.indexOf(p.facialHair);
      p.facialHair = c.facialHairs[cycleList(c.facialHairs, i, step)];
    } else if (field === "eyewear") {
      const i = c.eyewears.indexOf(p.eyewear);
      p.eyewear = c.eyewears[cycleList(c.eyewears, i, step)];
    } else if (field === "stance") {
      const i = c.stances.indexOf(p.stance);
      p.stance = c.stances[cycleList(c.stances, i, step)];
    } else if (field === "skin") {
      const len = c.skinTones.length;
      p.skin = ((Number(p.skin) || 0) + step + len) % len;
    } else if (field === "num") {
      const cur = parseInt(p.num, 10);
      const base = Number.isFinite(cur) ? cur : 0;
      p.num = String((base + step + 100) % 100);
    } else if (field === "name") {
      const i = c.funNames.indexOf(p.name);
      p.name = c.funNames[cycleList(c.funNames, i, step)];
    }
    return roster;
  }

  function adjustStat(roster, idx, statKey, delta) {
    if (!roster || !Array.isArray(roster.lineup)) return roster;
    const p = roster.lineup[idx];
    if (!p) return roster;
    if (statKey !== "contact" && statKey !== "power" && statKey !== "eye" && statKey !== "speed") {
      return roster;
    }
    const cur = Number.isFinite(Number(p[statKey])) ? Number(p[statKey]) : 75;
    const d = Number.isFinite(Number(delta)) ? Number(delta) : 0;
    p[statKey] = Math.round(clamp(cur + d, 40, 99));
    return roster;
  }

  function batterMods(player) {
    const p = player && typeof player === "object" ? player : {};
    const contact = normRating(p.contact, 75);
    const power = normRating(p.power, 75);
    const eye = normRating(p.eye, 75);
    const speed = normRating(p.speed, 75);
    return {
      pciMul: 0.88 + ((contact - 40) / 59) * 0.26,
      evBonus: ((power - 75) / 24) * 6,
      hrBonus: ((power - 75) / 24) * 0.12,
      stealBonus: ((speed - 75) / 24) * 0.14,
      chaseBonus: ((eye - 75) / 24) * 0.10
    };
  }

  function pitcherMods(pitcher) {
    const p = pitcher && typeof pitcher === "object" ? pitcher : {};
    const velocity = normRating(p.velocity, 80);
    const control = normRating(p.control, 80);
    const stamina = normRating(p.stamina, 80);
    return {
      mphBonus: ((velocity - 80) / 19) * 5,
      driftMul: clamp(1.0 - ((control - 80) / 19) * 0.22, 0.72, 1.38),
      staminaMul: clamp(1.0 - ((stamina - 80) / 19) * 0.25, 0.70, 1.35)
    };
  }

  const API = {
    STORAGE_KEY,
    DEFAULT_ROSTER,
    load,
    save,
    reset,
    normalize,
    getTeamPalette,
    getBatStyle,
    cycleTeamColor,
    cycleBatStyle,
    cyclePlayerField,
    adjustStat,
    batterMods,
    pitcherMods
  };

  root.GF_ROSTER = API;
  if (typeof module !== "undefined" && module.exports) module.exports = API;
})(typeof window !== "undefined" ? window : globalThis);
