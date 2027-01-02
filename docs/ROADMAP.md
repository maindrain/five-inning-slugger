# Multiphase Development Roadmap — Five Inning Slugger

**Goal:** Evolve Five Inning Slugger from a single-button 5-inning prototype into a deeply replayable, broadcast-grade browser baseball game achieving feature parity with **Slugger Society** (viral mechanics, guaranteed Barreled hits, cursor-fight pitching, dugout buffs, mound-charging brawls, social/online play) and **Baseball 9** (2D PCI batting with Contact/Power swings, full pitch repertoires, customizable 9-player rosters & stats, active pitching/fielding/baserunning, league progression, and box scores).

See [JARODACTYL_RESEARCH.md](JARODACTYL_RESEARCH.md) for the source research behind the Slugger Society mechanics.

---

## Phase 1 — Core Hitting Overhaul, Top-Notch Broadcast Graphics & Procedural Audio *(Current Sprint)*

**Focus:** Make the core batting loop, presentation, feel, and replayability shine immediately while keeping zero external dependencies and full headless simulation testability.

- **2D Strike Zone & PCI Batting (Baseball 9 + Slugger Society):**
  - Visible 9-zone strike box with live mouse/keyboard PCI reticle.
  - **Contact vs. Power swing toggle** (`SPACE` / Left-Click = Contact swing with wider PCI; `Right-Click` / `Shift+SPACE` / `P` toggle = Power swing with tighter PCI and massive exit velocity).
  - Seamless fallback when not aiming (PCI defaults to center so one-button arcade play still works).
- **Guaranteed-Uncatchable "Barreled" Contact Tier (Slugger Society):**
  - Tight timing + dead-center PCI triggers **BARRELED!** — guaranteed uncatchable extra-base hit or home run (never an out).
  - Exit velocity (MPH), launch angle (°), projected distance (ft), spray angle (pull/center/oppo), electric shockwave VFX, hit-stop, camera shake, and dramatic **bat flip** on Barreled home runs.
- **Full Balls/Strikes Count, 5-Pitch Arsenal & Out-of-Zone Contact:**
  - True 4-ball / 3-strike count with walks, 2-strike foul protection, foul tips, and hittable out-of-zone chase pitches.
  - 5 distinct readable pitch types (`4-Seam FB`, `Curveball`, `Changeup`, `Slider`, `Sinker`) with realistic break, seam spin, and MPH radar badge.
- **Main-Menu Batting Practice & Persistent Lifetime Stats:**
  - Playable **Batting Practice** mode right from the title screen with pitch-type filter (`ALL`/`FB`/`CB`/`CH`/`SL`/`SI`) and live session Barrel% / AVG / HR / Max-EV readout.
  - Persistent `localStorage` **Lifetime Stats** (Games, W-L, AB, Hits, AVG, HRs, Barrels, Walks, Ks, Max Exit Velo, Longest HR, Best Streak) + full per-game **Box Score** on Game Over.
- **Top-Notch Visuals, Animations & Procedural Web Audio:**
  - Upgraded dusk-to-night stadium (volumetric floodlight beams, animated cheering crowd waves, stadium jumbotron, warning track, foul poles, dugouts).
  - Multi-stage articulated **Pitcher** (set → leg kick → stride → arm whip → follow-through), articulated **Batter** (breathing idle → coil → stride → hip twist → bat whip + bat flip), dynamic 3D-projected batted ball flight with ground shadow, and animated **baserunners** sprinting base-to-base.
  - Broadcast ESPN/Baseball-9-style scorebug, Statcast hit pills, and dugout/crowd heckling speech bubbles.
  - Zero-dependency Web Audio synthesizer (`game/js/sfx.js`) for bat cracks, Barreled thunder, mitt pops, foul tips, umpire calls, crowd roar/ambience, organ fanfare, fireworks, and speech-bubble pops (`M` to mute).

---

## Phase 2 — Active "Cursor-Fight" Pitching, Interactive Fielding & Baserunning

**Focus:** Replace passive CPU half-innings with skill-based pitching, readable fielding, and Baseball 9 small-ball tactics.

- **Fast "Cursor-Fight" Pitching (Slugger Society + Baseball 9):**
  - Pick pitch type & target location inside/outside the strike zone; during windup the ball fights your cursor in random directions and locks accuracy on release.
  - Pitcher stamina/fatigue bar and realistic CPU batter plate discipline (chases breaking balls in the dirt).
- **Interactive Outfield/Infield Fielding:**
  - 0.3s snap-zoom camera pull-back on deep balls.
  - Mouse-steered fielder movement (no WASD/click-hold) with ground landing ring + height shadow.
  - Diving catches and **Hold `SPACE` throw meter** to nail runners advancing between bases.
- **Baserunning & Small Ball:**
  - **Bunting** (`B`), **stealing bases**, sacrifice flies, force plays, double plays, and authentic runner tagging/scoring rules.

---

## Phase 3 — Signature Chaos, Dugout Buff Minigames & Team/Player Customizer

**Focus:** Inject Slugger Society's viral personality and Baseball 9's RPG-style roster identity.

- **Hit-By-Pitch (HBP) Warnings & "Charge the Mound" Brawl Minigame:**
  - Inside pitches can bean the batter: 1st HBP triggers an umpire warning; 2nd consecutive HBP launches a 1v1 arcade boxing brawl (`A`/`D` weave, `S` duck, `W` rise, `LMB`/`RMB` punches) where a KO'd pitcher is forced to swap positions with a fielder.
- **Between-Inning Dugout Buff Minigames:**
  - Snappy optional 5-second dugout micro-games (**Water Bottle Flip**, **Bubblegum Blow** via `Hold F`, **Spin the Wheel**) awarding next-at-bat buffs (`+5% Barrel Zone`, `+Power`, `+Pitch Control`).
- **9-Player Roster & Character Customizer (Baseball 9 + Slugger Society):**
  - Editable team name, uniform colors, jersey numbers, batting stances, facial hair/sunglasses, and custom lineup names.
  - Individual player ratings (`Contact`, `Power`, `Eye`, `Speed`, `Fielding`, `Throwing`) + starting pitcher & bullpen relievers.

---

## Phase 4 — League/Season Mode, Ballparks, Progression & Challenges

**Focus:** Long-term Baseball 9 progression loop and replayable arcade modes.

- **Season / Tournament Mode:** Multi-game Rookie → Pro → Legend brackets with standings, mercy rule (10-run lead), earned coins/XP, attribute upgrades, and cosmetic gear unlocks.
- **Multiple Ballparks & Conditions:** Day, Dusk, Night, Classic Brick, Coastal Park, and Arcade Dome with distinct outfield dimensions and wind.
- **Arcade Modes & Challenges:** Home Run Derby, 3-Inning Blitz, 5-Inning Classic, 9-Inning Regulation, plus Jarodactyl-inspired challenge runs (*Zero-Overall Slugger*, *Bunt-Only*, *102 MPH Survival*).

---

## Phase 5 — Always-Online Cloud Hosting, Global Leaderboards & Multiplayer

**Focus:** Make the game always accessible online and introduce head-to-head / lobby multiplayer.

- **Public Deployment & Cloud Profiles:** Deploy to Google Cloud Run with Firebase Auth + Firestore cloud career stats, global HR/Barrel leaderboards, and shareable game recaps.
- **Local & Online Multiplayer:**
  - 2-Player local/online **Pitcher vs. Batter** head-to-head mode.
  - Scalable multi-position **Slugger Society-style** lobby rooms with live spectators, `T`-key overhead speech bubbles with animated talking mouths, and live dugout minigames while waiting your turn to bat.

---

## `v0.8.0` — Retro-Modern Unification, MLB The Show Camera & Interactive Fielding Overhaul *(Design Reviewed — Next Up)*

See [V08_DESIGN_REVIEW.md](V08_DESIGN_REVIEW.md) for the full 3-Director Design Council audit and asset/state-machine specs covering all 10 `v0.7.0` playtest notes:

1. **Retro-Modern Comic-Arcade Sprite Unification & Camera-Axis Fixes (Notes 1 & 2):** Regenerate all field sprites in a cohesive 5.5–6.0 head thick-ink throwback-meets-neon style (blank mirror-safe backs, symmetric cap emblems, stirrups), lock all 4 batter frames to rear-3/4 facing the pitcher, regenerate direct rear-facing catcher & umpire sprites, and add dedicated glove-free baserunner sprites.
2. **CPU Batter Take/Swing Synchronization (Note 3):** Pre-decide CPU swing/take/check-swing at release and persist `cpuDidSwing`/`cpuSwingT` so taken balls and called strikes never trigger a swing animation.
3. ***MLB The Show* Tight Batting/Pitching Broadcast Camera (Note 4):** Aspect-aware `1.94×–2.06×` Strike Zone 2 zoom (`focusY = 408`, ~41% screen height), catcher/umpire rendered behind the strike zone, and `1.55×` oversampled park cache.
4. **Live 3D Trajectory Fielding, Auto-Infield Grounders & Diamond Base-Throw Controls (Notes 5, 6, 7 & 8):** Real-time moving/bouncing/rolling ball physics (`ballX/Y/Z`), auto-fielded infield grounders, manual user fielding on fly balls / line drives / outfield grounders, `fp.liveRunners` force/tag engine, and single-action Diamond Base-Throw controls (`148×148px` touch pad, gamepad `Y/X/B/A` + `RB/RT` Dive, keyboard `1–4` / guarded `WASD`/Arrows, clickable world bags) with pre-queueing and Double Play relay chaining.
5. **Field & Minigame Aesthetic Polish (Notes 9 & 10):** Remove on-deck batting circles, re-anchor heckle bubbles to bleachers/sidelines, and upgrade Mound Charge Brawls (10 comic sprites) and all 3 Dugout Minigames (5 custom Nano Banana assets + chamfered retro panels).

