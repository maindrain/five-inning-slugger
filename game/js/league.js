/*
   Diamond League season progression, standings, Slug Coins economy,
   team upgrades, and ballpark unlocks for Slug City.
   Safe localStorage wrapper with in-memory fallback — ZERO DOM dependencies. */
(function (root) {
  "use strict";

  const STORAGE_KEY = "sc_league_v1";

  function getData() {
    if (root.GF_DATA) return root.GF_DATA;
    if (typeof require === "function") {
      try { return require("./data.js"); } catch (_) {}
    }
    return null;
  }

  function getRosterApi() {
    if (root.GF_ROSTER) return root.GF_ROSTER;
    if (typeof require === "function") {
      try { return require("./roster.js"); } catch (_) {}
    }
    return null;
  }

  function clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
  }

  const FALLBACK_TIERS = [
    { id: "rookie", name: "ROOKIE LEAGUE", games: 6,  cpuSkill: 0.45, rewardWin: 60,  rewardLoss: 25, champBonus: 200 },
    { id: "pro",    name: "PRO LEAGUE",    games: 8,  cpuSkill: 0.62, rewardWin: 95,  rewardLoss: 35, champBonus: 350 },
    { id: "legend", name: "LEGEND LEAGUE", games: 10, cpuSkill: 0.80, rewardWin: 140, rewardLoss: 50, champBonus: 600 }
  ];

  const FALLBACK_RIVALS = [
    { id: "meteors", name: "Metro Meteors",  short: "MET", ballpark: "slug_city", colors: ["#dc2626", "#f8fafc", "#7f1d1d", "#f87171"], skillOffset: -0.04 },
    { id: "sharks",  name: "Harbor Sharks",  short: "SHK", ballpark: "harbor",    colors: ["#0284c7", "#e0f2fe", "#0c4a6e", "#38bdf8"], skillOffset:  0.00 },
    { id: "bandits", name: "Sunset Bandits", short: "BAN", ballpark: "sandlot",   colors: ["#ea580c", "#fff7ed", "#7c2d12", "#fb923c"], skillOffset: -0.02 },
    { id: "knights", name: "Neon Knights",   short: "KNI", ballpark: "dome",      colors: ["#9333ea", "#faf5ff", "#4c1d95", "#e879f9"], skillOffset:  0.04 },
    { id: "hammers", name: "Iron Hammers",   short: "HAM", ballpark: "slug_city", colors: ["#475569", "#f1f5f9", "#1e293b", "#94a3b8"], skillOffset:  0.02 },
    { id: "kings",   name: "Crown Kings",    short: "KNG", ballpark: "dome",      colors: ["#ca8a04", "#fefce8", "#713f12", "#facc15"], skillOffset:  0.07 }
  ];

  const FALLBACK_UPGRADES = [
    { id: "power",    name: "TEAM POWER +3",    stat: "power",   amount: 3, cost: 120 },
    { id: "contact",  name: "TEAM CONTACT +3",  stat: "contact", amount: 3, cost: 120 },
    { id: "speed",    name: "TEAM SPEED +3",    stat: "speed",   amount: 3, cost: 100 },
    { id: "pitching", name: "PITCH CONTROL +4", stat: "control", amount: 4, cost: 130 }
  ];

  const FALLBACK_PARKS = [
    { id: "slug_city", unlockCost: 0 },
    { id: "sandlot",   unlockCost: 0 },
    { id: "harbor",    unlockCost: 150 },
    { id: "dome",      unlockCost: 250 }
  ];

  function getTiers() {
    const D = getData();
    return D && D.league && Array.isArray(D.league.tiers) && D.league.tiers.length
      ? D.league.tiers
      : FALLBACK_TIERS;
  }

  function getRivals() {
    const D = getData();
    return D && D.league && Array.isArray(D.league.rivals) && D.league.rivals.length
      ? D.league.rivals
      : FALLBACK_RIVALS;
  }

  function getUpgrades() {
    const D = getData();
    return D && D.league && Array.isArray(D.league.upgrades) && D.league.upgrades.length
      ? D.league.upgrades
      : FALLBACK_UPGRADES;
  }

  function getBallparks() {
    const D = getData();
    return D && Array.isArray(D.ballparks) && D.ballparks.length
      ? D.ballparks
      : FALLBACK_PARKS;
  }

  function getUserClubInfo() {
    const R = getRosterApi();
    let name = "SLUGGERS";
    if (R && typeof R.load === "function") {
      try {
        const r = R.load();
        if (r && typeof r.teamName === "string" && r.teamName.trim()) {
          name = r.teamName.trim().slice(0, 18);
        }
      } catch (_) {}
    }
    const clean = name.replace(/[^A-Za-z0-9]/g, "").toUpperCase();
    const short = (clean.slice(0, 3) || "SLG");
    return { id: "user", name, short };
  }

  function pickSeasonRivalIndices(seasonNum, totalRivals) {
    const count = Math.min(5, totalRivals);
    const offset = Math.max(0, (Math.floor(Number(seasonNum) || 1) - 1)) % Math.max(1, totalRivals);
    const indices = [];
    for (let i = 0; i < count; i++) {
      indices.push((offset + i) % totalRivals);
    }
    return indices;
  }

  function buildStandings(seasonNum) {
    const rivals = getRivals();
    const userClub = getUserClubInfo();
    const rivalIndices = pickSeasonRivalIndices(seasonNum, rivals.length);
    const standings = [
      { id: userClub.id, name: userClub.name, short: userClub.short, w: 0, l: 0, rf: 0, ra: 0, isUser: true, rivalIdx: -1 }
    ];
    for (let i = 0; i < rivalIndices.length; i++) {
      const rIdx = rivalIndices[i];
      const r = rivals[rIdx];
      standings.push({
        id: r.id,
        name: r.name,
        short: r.short,
        w: 0,
        l: 0,
        rf: 0,
        ra: 0,
        isUser: false,
        rivalIdx: rIdx
      });
    }
    return standings;
  }

  function buildSchedule(tierIdx, seasonNum, standings) {
    const tiers = getTiers();
    const tier = tiers[clamp(tierIdx, 0, tiers.length - 1)] || tiers[0];
    const rivals = getRivals();
    const rivalRows = standings.filter((row) => !row.isUser);
    const schedule = [];
    for (let i = 0; i < tier.games; i++) {
      const row = rivalRows[i % rivalRows.length];
      const oppIdx = row && typeof row.rivalIdx === "number" && row.rivalIdx >= 0
        ? row.rivalIdx
        : (i % rivals.length);
      const rival = rivals[oppIdx] || rivals[0];
      // Alternate home ("slug_city") and rival ballpark cleanly
      const ballpark = (i % 2 === 0) ? (rival.ballpark || "slug_city") : "slug_city";
      schedule.push({
        oppIdx,
        ballpark,
        played: false,
        myScore: 0,
        cpuScore: 0,
        won: false
      });
    }
    return schedule;
  }

  function sortStandings(standings) {
    standings.sort((a, b) => {
      if (b.w !== a.w) return b.w - a.w;
      const diffA = (a.rf || 0) - (a.ra || 0);
      const diffB = (b.rf || 0) - (b.ra || 0);
      if (diffB !== diffA) return diffB - diffA;
      if ((b.rf || 0) !== (a.rf || 0)) return (b.rf || 0) - (a.rf || 0);
      if (a.isUser !== b.isUser) return a.isUser ? -1 : 1;
      return String(a.id).localeCompare(String(b.id));
    });
    return standings;
  }

  function defaultUpgradesBought() {
    const out = {};
    const ups = getUpgrades();
    for (let i = 0; i < ups.length; i++) out[ups[i].id] = 0;
    return out;
  }

  function defaultUnlockedParks() {
    const parks = getBallparks();
    const ids = [];
    for (let i = 0; i < parks.length; i++) {
      if ((Number(parks[i].unlockCost) || 0) <= 0) ids.push(parks[i].id);
    }
    if (!ids.includes("slug_city")) ids.unshift("slug_city");
    if (!ids.includes("sandlot")) ids.push("sandlot");
    return ids;
  }

  function createFreshLeague() {
    const tierIdx = 0;
    const seasonNum = 1;
    const standings = buildStandings(seasonNum);
    const schedule = buildSchedule(tierIdx, seasonNum, standings);
    return {
      tierIdx,
      seasonNum,
      coins: 0,
      xp: 0,
      titles: 0,
      unlockedParks: defaultUnlockedParks(),
      standings,
      schedule,
      gameIdx: 0,
      seasonComplete: false,
      champion: false,
      upgradesBought: defaultUpgradesBought(),
      lastReward: null
    };
  }

  function cloneLeague(lg) {
    return {
      tierIdx: lg.tierIdx,
      seasonNum: lg.seasonNum,
      coins: lg.coins,
      xp: lg.xp,
      titles: lg.titles,
      unlockedParks: lg.unlockedParks.slice(),
      standings: lg.standings.map((row) => Object.assign({}, row)),
      schedule: lg.schedule.map((g) => Object.assign({}, g)),
      gameIdx: lg.gameIdx,
      seasonComplete: Boolean(lg.seasonComplete),
      champion: Boolean(lg.champion),
      upgradesBought: Object.assign({}, lg.upgradesBought),
      lastReward: lg.lastReward ? Object.assign({}, lg.lastReward) : null
    };
  }

  function normalize(raw) {
    const src = raw && typeof raw === "object" ? raw : {};
    const tiers = getTiers();
    const rivals = getRivals();
    const parks = getBallparks();
    const validParkIds = new Set(parks.map((p) => p.id));

    const tierIdx = Number.isFinite(Number(src.tierIdx))
      ? clamp(Math.floor(Number(src.tierIdx)), 0, tiers.length - 1)
      : 0;
    const seasonNum = Number.isFinite(Number(src.seasonNum)) && Number(src.seasonNum) >= 1
      ? Math.floor(Number(src.seasonNum))
      : 1;
    const coins = Number.isFinite(Number(src.coins)) && Number(src.coins) >= 0
      ? Math.floor(Number(src.coins))
      : 0;
    const xp = Number.isFinite(Number(src.xp)) && Number(src.xp) >= 0
      ? Math.floor(Number(src.xp))
      : 0;
    const titles = Number.isFinite(Number(src.titles)) && Number(src.titles) >= 0
      ? Math.floor(Number(src.titles))
      : 0;

    const unlockedSet = new Set(defaultUnlockedParks());
    if (Array.isArray(src.unlockedParks)) {
      for (let i = 0; i < src.unlockedParks.length; i++) {
        const pid = src.unlockedParks[i];
        if (typeof pid === "string" && validParkIds.has(pid)) unlockedSet.add(pid);
      }
    }
    const unlockedParks = Array.from(unlockedSet);

    let standings;
    if (Array.isArray(src.standings) && src.standings.length >= 2 && src.standings.some((r) => r && r.isUser)) {
      standings = src.standings.map((row) => {
        const r = row && typeof row === "object" ? row : {};
        const isUser = Boolean(r.isUser);
        let rivalIdx = -1;
        if (!isUser) {
          if (Number.isInteger(r.rivalIdx) && r.rivalIdx >= 0 && r.rivalIdx < rivals.length) {
            rivalIdx = r.rivalIdx;
          } else {
            const found = rivals.findIndex((rv) => rv.id === r.id);
            rivalIdx = found >= 0 ? found : 0;
          }
        }
        return {
          id: typeof r.id === "string" && r.id ? r.id : (isUser ? "user" : rivals[rivalIdx].id),
          name: typeof r.name === "string" && r.name ? r.name : (isUser ? "SLUGGERS" : rivals[rivalIdx].name),
          short: typeof r.short === "string" && r.short ? r.short : (isUser ? "SLG" : rivals[rivalIdx].short),
          w: Number.isFinite(Number(r.w)) && Number(r.w) >= 0 ? Math.floor(Number(r.w)) : 0,
          l: Number.isFinite(Number(r.l)) && Number(r.l) >= 0 ? Math.floor(Number(r.l)) : 0,
          rf: Number.isFinite(Number(r.rf)) && Number(r.rf) >= 0 ? Math.floor(Number(r.rf)) : 0,
          ra: Number.isFinite(Number(r.ra)) && Number(r.ra) >= 0 ? Math.floor(Number(r.ra)) : 0,
          isUser,
          rivalIdx
        };
      });
    } else {
      standings = buildStandings(seasonNum);
    }

    const tier = tiers[tierIdx] || tiers[0];
    let schedule;
    if (Array.isArray(src.schedule) && src.schedule.length === tier.games) {
      schedule = src.schedule.map((g, idx) => {
        const m = g && typeof g === "object" ? g : {};
        const oppIdx = Number.isInteger(m.oppIdx) && m.oppIdx >= 0 && m.oppIdx < rivals.length
          ? m.oppIdx
          : (idx % rivals.length);
        const ballpark = typeof m.ballpark === "string" && validParkIds.has(m.ballpark)
          ? m.ballpark
          : (rivals[oppIdx].ballpark || "slug_city");
        return {
          oppIdx,
          ballpark,
          played: Boolean(m.played),
          myScore: Number.isFinite(Number(m.myScore)) && Number(m.myScore) >= 0 ? Math.floor(Number(m.myScore)) : 0,
          cpuScore: Number.isFinite(Number(m.cpuScore)) && Number(m.cpuScore) >= 0 ? Math.floor(Number(m.cpuScore)) : 0,
          won: Boolean(m.won)
        };
      });
    } else {
      schedule = buildSchedule(tierIdx, seasonNum, standings);
    }

    const gameIdx = Number.isFinite(Number(src.gameIdx))
      ? clamp(Math.floor(Number(src.gameIdx)), 0, schedule.length)
      : 0;
    const seasonComplete = Boolean(src.seasonComplete) || gameIdx >= schedule.length;
    const champion = seasonComplete ? Boolean(src.champion) : false;

    const upgradesBought = defaultUpgradesBought();
    if (src.upgradesBought && typeof src.upgradesBought === "object") {
      for (const k of Object.keys(upgradesBought)) {
        const v = Number(src.upgradesBought[k]);
        if (Number.isFinite(v) && v >= 0) upgradesBought[k] = Math.floor(v);
      }
    }

    const lastReward = src.lastReward && typeof src.lastReward === "object"
      ? Object.assign({}, src.lastReward)
      : null;

    return {
      tierIdx,
      seasonNum,
      coins,
      xp,
      titles,
      unlockedParks,
      standings,
      schedule,
      gameIdx,
      seasonComplete,
      champion,
      upgradesBought,
      lastReward
    };
  }

  let memoryStore = null;

  function getStorage() {
    try {
      if (typeof root !== "undefined" && root.localStorage &&
          typeof root.localStorage.getItem === "function" &&
          typeof root.localStorage.setItem === "function") {
        return root.localStorage;
      }
    } catch (_) {}
    return null;
  }

  function load() {
    const ls = getStorage();
    if (ls) {
      try {
        const txt = ls.getItem(STORAGE_KEY);
        if (txt) {
          memoryStore = normalize(JSON.parse(txt));
          return cloneLeague(memoryStore);
        }
      } catch (_) {}
    }
    if (!memoryStore) memoryStore = createFreshLeague();
    return cloneLeague(memoryStore);
  }

  function save(lg) {
    const clean = normalize(lg);
    memoryStore = cloneLeague(clean);
    const ls = getStorage();
    if (ls) {
      try {
        ls.setItem(STORAGE_KEY, JSON.stringify(clean));
      } catch (_) {}
    }
    return cloneLeague(clean);
  }

  function reset() {
    return save(createFreshLeague());
  }

  function getCurrentTier(lg) {
    const tiers = getTiers();
    const idx = lg && Number.isFinite(Number(lg.tierIdx))
      ? clamp(Math.floor(Number(lg.tierIdx)), 0, tiers.length - 1)
      : 0;
    return Object.assign({}, tiers[idx] || tiers[0]);
  }

  function getNextMatch(lg) {
    if (!lg || lg.seasonComplete || !Array.isArray(lg.schedule) || lg.gameIdx >= lg.schedule.length) {
      return null;
    }
    const sched = lg.schedule[lg.gameIdx];
    const tier = getCurrentTier(lg);
    const rivals = getRivals();
    const rival = Object.assign({}, rivals[sched.oppIdx] || rivals[0]);
    const parks = getBallparks();
    const park = Object.assign({}, parks.find((p) => p.id === sched.ballpark) || parks[0]);
    const cpuSkill = clamp((Number(tier.cpuSkill) || 0.55) + (Number(rival.skillOffset) || 0), 0.25, 0.95);
    return {
      gameIdx: lg.gameIdx,
      gameNum: lg.gameIdx + 1,
      totalGames: lg.schedule.length,
      oppIdx: sched.oppIdx,
      ballpark: sched.ballpark,
      park,
      tier,
      rival,
      cpuSkill
    };
  }

  function simulateRivalMatch(a, b, rivals) {
    const rvA = a.rivalIdx >= 0 ? rivals[a.rivalIdx] : null;
    const rvB = b.rivalIdx >= 0 ? rivals[b.rivalIdx] : null;
    const offA = rvA ? (Number(rvA.skillOffset) || 0) : 0;
    const offB = rvB ? (Number(rvB.skillOffset) || 0) : 0;
    const aWinProb = clamp(0.5 + (offA - offB) * 2.2, 0.25, 0.75);
    const aWon = Math.random() < aWinProb;
    const winScore = 2 + Math.floor(Math.random() * 7); // 2..8
    const loseScore = Math.floor(Math.random() * winScore); // 0..winScore-1
    if (aWon) {
      a.w++; a.rf += winScore; a.ra += loseScore;
      b.l++; b.rf += loseScore; b.ra += winScore;
    } else {
      b.w++; b.rf += winScore; b.ra += loseScore;
      a.l++; a.rf += loseScore; a.ra += winScore;
    }
  }

  function recordMatch(lg, result) {
    const state = lg && typeof lg === "object" ? lg : load();
    const res = result && typeof result === "object" ? result : {};

    if (state.seasonComplete || !Array.isArray(state.schedule) || state.gameIdx >= state.schedule.length) {
      const rank = Math.max(1, state.standings.findIndex((r) => r.isUser) + 1);
      return {
        lg: state,
        coinsEarned: 0,
        xpEarned: 0,
        baseCoins: 0,
        hrBonus: 0,
        barrelBonus: 0,
        kBonus: 0,
        shutoutBonus: 0,
        champBonus: 0,
        rank,
        seasonComplete: true,
        champion: Boolean(state.champion)
      };
    }

    const tier = getCurrentTier(state);
    const rivals = getRivals();
    const match = state.schedule[state.gameIdx];
    const myScore = Math.max(0, Math.floor(Number(res.myScore) || 0));
    const cpuScore = Math.max(0, Math.floor(Number(res.cpuScore) || 0));
    const won = typeof res.won === "boolean" ? res.won : myScore > cpuScore;
    const hrs = Math.max(0, Math.floor(Number(res.hrs) || 0));
    const barrels = Math.max(0, Math.floor(Number(res.barrels) || 0));
    const ks = Math.max(0, Math.floor(Number(res.ks) || 0));

    // Update schedule record
    match.played = true;
    match.myScore = myScore;
    match.cpuScore = cpuScore;
    match.won = won;

    // Update user and opponent standings
    const userRow = state.standings.find((r) => r.isUser);
    const oppRival = rivals[match.oppIdx] || rivals[0];
    let oppRow = state.standings.find((r) => !r.isUser && (r.rivalIdx === match.oppIdx || r.id === oppRival.id));
    if (!oppRow) oppRow = state.standings.find((r) => !r.isUser);

    if (userRow) {
      if (won) userRow.w++;
      else userRow.l++;
      userRow.rf += myScore;
      userRow.ra += cpuScore;
    }
    if (oppRow) {
      if (won) oppRow.l++;
      else oppRow.w++;
      oppRow.rf += cpuScore;
      oppRow.ra += myScore;
    }

    // Simulate remaining rivals playing each other in pairs so standings stay balanced
    const others = state.standings.filter((r) => !r.isUser && r !== oppRow);
    // Rotate pairing order by gameIdx so rivals play varied matchups
    const shift = others.length > 0 ? (state.gameIdx % others.length) : 0;
    const rotated = others.slice(shift).concat(others.slice(0, shift));
    for (let i = 0; i + 1 < rotated.length; i += 2) {
      simulateRivalMatch(rotated[i], rotated[i + 1], rivals);
    }

    sortStandings(state.standings);

    // Compute coin & XP rewards
    const baseCoins = won ? tier.rewardWin : tier.rewardLoss;
    const hrBonus = hrs * 10;
    const barrelBonus = barrels * 5;
    const kBonus = ks * 5;
    const shutoutBonus = (won && cpuScore === 0) ? 25 : 0;
    let coinsEarned = baseCoins + hrBonus + barrelBonus + kBonus + shutoutBonus;
    let xpEarned = (won ? 50 : 20) + hrs * 15 + barrels * 8 + ks * 8;
    let champBonus = 0;

    state.gameIdx++;
    const rank = Math.max(1, state.standings.findIndex((r) => r.isUser) + 1);

    if (state.gameIdx >= state.schedule.length) {
      state.seasonComplete = true;
      if (rank === 1) {
        state.champion = true;
        state.titles = (Number(state.titles) || 0) + 1;
        champBonus = Number(tier.champBonus) || 0;
        coinsEarned += champBonus;
        xpEarned += 150;
      } else {
        state.champion = false;
      }
    }

    state.coins = (Number(state.coins) || 0) + coinsEarned;
    state.xp = (Number(state.xp) || 0) + xpEarned;

    const reward = {
      coinsEarned,
      xpEarned,
      baseCoins,
      hrBonus,
      barrelBonus,
      kBonus,
      shutoutBonus,
      champBonus,
      won,
      myScore,
      cpuScore,
      rank,
      seasonComplete: state.seasonComplete,
      champion: state.champion
    };
    state.lastReward = Object.assign({}, reward);

    save(state);
    return Object.assign({ lg: state }, reward);
  }

  function buyUpgrade(lg, upgradeId, rosterObj) {
    const state = lg && typeof lg === "object" ? lg : load();
    const upgrades = getUpgrades();
    const up = upgrades.find((u) => u.id === upgradeId);
    if (!up) {
      return { ok: false, reason: "invalid_upgrade", cost: 0, lg: state };
    }
    if ((Number(state.coins) || 0) < up.cost) {
      return { ok: false, reason: "insufficient_coins", cost: up.cost, lg: state };
    }

    state.coins -= up.cost;
    if (!state.upgradesBought || typeof state.upgradesBought !== "object") {
      state.upgradesBought = defaultUpgradesBought();
    }
    state.upgradesBought[up.id] = (Number(state.upgradesBought[up.id]) || 0) + 1;

    if (rosterObj && typeof rosterObj === "object") {
      if (up.stat === "control" && Array.isArray(rosterObj.pitchers)) {
        for (let i = 0; i < rosterObj.pitchers.length; i++) {
          const p = rosterObj.pitchers[i];
          if (p && typeof p === "object") {
            p.control = clamp(Math.round((Number(p.control) || 80) + up.amount), 40, 99);
          }
        }
      } else if (Array.isArray(rosterObj.lineup)) {
        for (let i = 0; i < rosterObj.lineup.length; i++) {
          const b = rosterObj.lineup[i];
          if (b && typeof b === "object") {
            b[up.stat] = clamp(Math.round((Number(b[up.stat]) || 75) + up.amount), 40, 99);
          }
        }
      }
      const R = getRosterApi();
      if (R && typeof R.save === "function") {
        R.save(rosterObj);
      }
    }

    save(state);
    return { ok: true, upgrade: Object.assign({}, up), cost: up.cost, lg: state };
  }

  function isBallparkUnlocked(lg, ballparkId) {
    const parks = getBallparks();
    const park = parks.find((p) => p.id === ballparkId);
    if (!park) return false;
    if ((Number(park.unlockCost) || 0) <= 0) return true;
    const state = lg && typeof lg === "object" ? lg : load();
    return Array.isArray(state.unlockedParks) && state.unlockedParks.includes(ballparkId);
  }

  function unlockBallpark(lg, ballparkId) {
    const state = lg && typeof lg === "object" ? lg : load();
    const parks = getBallparks();
    const park = parks.find((p) => p.id === ballparkId);
    if (!park) {
      return { ok: false, reason: "invalid_ballpark", cost: 0, lg: state };
    }
    if (isBallparkUnlocked(state, ballparkId)) {
      return { ok: false, reason: "already_unlocked", cost: 0, lg: state };
    }
    const cost = Math.max(0, Math.floor(Number(park.unlockCost) || 0));
    if ((Number(state.coins) || 0) < cost) {
      return { ok: false, reason: "insufficient_coins", cost, lg: state };
    }

    state.coins -= cost;
    if (!Array.isArray(state.unlockedParks)) state.unlockedParks = defaultUnlockedParks();
    if (!state.unlockedParks.includes(park.id)) state.unlockedParks.push(park.id);

    save(state);
    return { ok: true, park: Object.assign({}, park), cost, lg: state };
  }

  function startNextSeason(lg, tierId) {
    const state = lg && typeof lg === "object" ? lg : load();
    const tiers = getTiers();

    let nextTierIdx = clamp(Math.floor(Number(state.tierIdx) || 0), 0, tiers.length - 1);
    if (typeof tierId === "string" && tierId.length > 0) {
      const idx = tiers.findIndex((t) => t.id === tierId);
      if (idx >= 0) nextTierIdx = idx;
    } else if (typeof tierId === "number" && Number.isFinite(tierId)) {
      nextTierIdx = clamp(Math.floor(tierId), 0, tiers.length - 1);
    } else if (state.champion && nextTierIdx < tiers.length - 1) {
      nextTierIdx++;
    }

    state.tierIdx = nextTierIdx;
    state.seasonNum = (Number(state.seasonNum) || 1) + 1;
    state.standings = buildStandings(state.seasonNum);
    state.schedule = buildSchedule(state.tierIdx, state.seasonNum, state.standings);
    state.gameIdx = 0;
    state.seasonComplete = false;
    state.champion = false;
    state.lastReward = null;

    save(state);
    return state;
  }

  const API = {
    STORAGE_KEY,
    load,
    save,
    reset,
    getCurrentTier,
    getNextMatch,
    recordMatch,
    buyUpgrade,
    unlockBallpark,
    isBallparkUnlocked,
    startNextSeason
  };

  root.GF_LEAGUE = API;
  if (typeof module !== "undefined" && module.exports) module.exports = API;
})(typeof window !== "undefined" ? window : globalThis);
