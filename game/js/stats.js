/*
   Lifetime stats persistence for Five Inning Slugger.
   Safe localStorage wrapper with in-memory fallback for headless Node. */
(function (root) {
  "use strict";

  const STORAGE_KEY = "fis_lifetime_stats_v1";

  const DEFAULTS = {
    games: 0,
    wins: 0,
    losses: 0,
    ties: 0,
    streak: 0,
    bestStreak: 0,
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
    bpPitches: 0,
    bpHits: 0,
    bpHrs: 0,
    bpBarrels: 0,
    pitchKs: 0,
    dots: 0,
    divingCatches: 0,
    doublePlays: 0,
    stolenBases: 0,
    buntHits: 0,
    sacFlies: 0,
    brawlsWon: 0,
    brawlsLost: 0,
    hbps: 0,
    dugoutWins: 0,
    derbyBest: 0,
    derbyBestHrs: 0,
    derbyLongest: 0,
    leagueWins: 0,
    leagueTitles: 0,
    mpGames: 0
  };

  let memoryStore = null;

  function normalize(raw) {
    const out = {};
    const src = raw && typeof raw === "object" ? raw : {};
    for (const k of Object.keys(DEFAULTS)) {
      const v = Number(src[k]);
      out[k] = Number.isFinite(v) && v >= 0 ? v : DEFAULTS[k];
    }
    return out;
  }

  function getStorage() {
    try {
      if (typeof root !== "undefined" && root.localStorage &&
          typeof root.localStorage.getItem === "function" &&
          typeof root.localStorage.setItem === "function") {
        return root.localStorage;
      }
    } catch (_) {
      // Storage unavailable (private browsing / sandboxed / Node)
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
          return Object.assign({}, memoryStore);
        }
      } catch (_) {
        // Fall through to memoryStore / defaults
      }
    }
    if (!memoryStore) memoryStore = normalize(null);
    return Object.assign({}, memoryStore);
  }

  function save(stats) {
    const clean = normalize(stats);
    memoryStore = Object.assign({}, clean);
    const ls = getStorage();
    if (ls) {
      try {
        ls.setItem(STORAGE_KEY, JSON.stringify(clean));
      } catch (_) {
        // Ignore quota / security errors; memoryStore remains updated
      }
    }
    return Object.assign({}, clean);
  }

  function recordPlay(ev, mode) {
    const st = load();
    if (!ev || typeof ev !== "object" || !ev.type) return st;

    const isBP = mode === "bp";

    if (ev.type === "pitch_release") {
      if (isBP) {
        st.bpPitches++;
        return save(st);
      }
      return st;
    }

    if (ev.type === "contact") {
      // Ignore CPU batting contacts if tagged with team === 1
      if (ev.team !== undefined && ev.team !== 0) return st;

      const exitVelo = Number(ev.exitVelo) || 0;
      const distance = Number(ev.distance) || 0;
      const adv = Number(ev.adv) || 0;
      const runs = Number(ev.runs) || 0;
      const isBarrel = Boolean(ev.barreled || ev.quality === "barreled");

      if (exitVelo > st.maxExitVelo) st.maxExitVelo = Math.round(exitVelo);
      if (adv >= 4 && distance > st.longestHr) st.longestHr = Math.round(distance);

      if (isBP) {
        if (isBarrel) st.bpBarrels++;
        if (adv >= 1) st.bpHits++;
        if (adv >= 4) st.bpHrs++;
        return save(st);
      }

      if (ev.isFoul) {
        if (ev.strikeout) {
          st.ab++;
          st.strikeouts++;
          return save(st);
        }
        return save(st);
      }

      if (ev.sacFly) {
        return save(st);
      }

      st.ab++;
      if (isBarrel) st.barrels++;
      if (adv >= 1) {
        st.hits++;
        if (adv === 1) st.singles++;
        else if (adv === 2) st.doubles++;
        else if (adv === 3) st.triples++;
        else st.hrs++;
      }
      if (runs > 0) st.rbis += runs;
      return save(st);
    }

    if (ev.type === "whiff" || ev.type === "called_strike") {
      if (ev.team !== undefined && ev.team !== 0) return st;
      if (!isBP && ev.strikeout) {
        st.ab++;
        st.strikeouts++;
        return save(st);
      }
      return st;
    }

    if (ev.type === "walk") {
      if (ev.team !== undefined && ev.team !== 0) return st;
      if (!isBP) {
        st.walks++;
        const runs = Number(ev.runs) || 0;
        if (runs > 0) st.rbis += runs;
        return save(st);
      }
      return st;
    }

    if (ev.type === "pitch_lock") {
      if (!isBP && ev.accuracy === "dot") {
        st.dots++;
        return save(st);
      }
      return st;
    }

    if (ev.type === "field_result") {
      if (!isBP) {
        let changed = false;
        if (ev.outcome === "cpu_k") {
          st.pitchKs++;
          changed = true;
        }
        if (ev.diving) {
          st.divingCatches++;
          changed = true;
        }
        if (changed) return save(st);
      }
      return st;
    }

    if (ev.type === "double_play") {
      if (!isBP && (ev.team === undefined || ev.team === 0)) {
        st.doublePlays++;
        return save(st);
      }
      return st;
    }

    if (ev.type === "steal_result") {
      if (!isBP && ev.safe) {
        st.stolenBases++;
        return save(st);
      }
      return st;
    }

    if (ev.type === "bunt_contact") {
      if (ev.team !== undefined && ev.team !== 0) return st;
      const adv = Number(ev.adv) || 0;
      const runs = Number(ev.runs) || 0;
      if (isBP) {
        if (adv >= 1) {
          st.bpHits++;
          return save(st);
        }
        return st;
      }
      if (adv >= 1) {
        st.buntHits++;
        st.ab++;
        st.hits++;
        st.singles++;
      } else if (!ev.sac) {
        st.ab++;
      }
      if (runs > 0) st.rbis += runs;
      return save(st);
    }

    if (ev.type === "sac_fly") {
      if (!isBP) {
        st.sacFlies++;
        const runs = Number(ev.runs) || 0;
        if (runs > 0) st.rbis += runs;
        return save(st);
      }
      return st;
    }

    if (ev.type === "hbp") {
      if (!isBP) {
        st.hbps++;
        return save(st);
      }
      return st;
    }

    if (ev.type === "brawl_end") {
      if (!isBP) {
        if (ev.winner === "you" || ev.winner === "player") {
          st.brawlsWon++;
          return save(st);
        } else if (ev.winner === "cpu") {
          st.brawlsLost++;
          return save(st);
        }
      }
      return st;
    }

    if (ev.type === "dugout_result") {
      if (!isBP && ev.won) {
        st.dugoutWins++;
        return save(st);
      }
      return st;
    }

    return st;
  }

  function recordGameEnd(winner, score, gameStats) {
    const st = load();
    st.games++;

    let outcome = null;
    if (winner === "player" || winner === "you" || winner === 0) outcome = "win";
    else if (winner === "cpu" || winner === 1) outcome = "loss";
    else if (winner === "tie" || winner === "draw") outcome = "tie";
    else if (Array.isArray(score) && score.length >= 2) {
      if (score[0] > score[1]) outcome = "win";
      else if (score[1] > score[0]) outcome = "loss";
      else outcome = "tie";
    } else {
      outcome = "tie";
    }

    if (outcome === "win") {
      st.wins++;
      st.streak++;
      if (st.streak > st.bestStreak) st.bestStreak = st.streak;
    } else if (outcome === "loss") {
      st.losses++;
      st.streak = 0;
    } else {
      st.ties++;
      st.streak = 0;
    }

    if (gameStats && typeof gameStats === "object") {
      const ev = Number(gameStats.maxExitVelo) || 0;
      const lhr = Number(gameStats.longestHr) || 0;
      if (ev > st.maxExitVelo) st.maxExitVelo = Math.round(ev);
      if (lhr > st.longestHr) st.longestHr = Math.round(lhr);
      if (gameStats.isMultiplayer) st.mpGames++;
    }

    return save(st);
  }

  function recordDerby(st, derbySummary) {
    let base;
    let summary;
    if (derbySummary === undefined && st && typeof st === "object" &&
        ("score" in st || "hrs" in st || "longestHr" in st || "outsLeft" in st)) {
      base = load();
      summary = st;
    } else {
      base = normalize(st && typeof st === "object" ? st : load());
      summary = derbySummary && typeof derbySummary === "object" ? derbySummary : {};
    }

    const score = Math.max(0, Math.round(Number(summary.score) || 0));
    const hrs = Math.max(0, Math.round(Number(summary.hrs) || 0));
    const longest = Math.max(0, Math.round(Number(summary.longestHr || summary.longest) || 0));

    if (score > base.derbyBest) base.derbyBest = score;
    if (hrs > base.derbyBestHrs) base.derbyBestHrs = hrs;
    if (longest > base.derbyLongest) base.derbyLongest = longest;
    if (longest > base.longestHr) base.longestHr = longest;

    const saved = save(base);
    if (derbySummary !== undefined && st && typeof st === "object") {
      Object.assign(st, saved);
    }
    return saved;
  }

  function recordLeagueResult(st, res) {
    let base;
    let info;
    if (res === undefined && st && typeof st === "object" &&
        ("won" in st || "champion" in st)) {
      base = load();
      info = st;
    } else {
      base = normalize(st && typeof st === "object" ? st : load());
      info = res && typeof res === "object" ? res : {};
    }

    if (info.won) base.leagueWins++;
    if (info.champion) base.leagueTitles++;

    const saved = save(base);
    if (res !== undefined && st && typeof st === "object") {
      Object.assign(st, saved);
    }
    return saved;
  }

  function battingAvg(stats) {
    const st = stats && typeof stats === "object" ? stats : load();
    const ab = Number(st.ab) || 0;
    const hits = Number(st.hits) || 0;
    if (ab <= 0 || hits <= 0) return ".000";
    const avg = hits / ab;
    if (avg >= 1) return "1.000";
    return avg.toFixed(3).replace(/^0/, "");
  }

  function reset() {
    return save(DEFAULTS);
  }

  const API = {
    STORAGE_KEY,
    DEFAULTS,
    load,
    save,
    recordPlay,
    recordGameEnd,
    recordDerby,
    recordLeagueResult,
    battingAvg,
    reset
  };

  root.GF_STATS = API;
  if (typeof module !== "undefined" && module.exports) module.exports = API;
})(typeof window !== "undefined" ? window : globalThis);
