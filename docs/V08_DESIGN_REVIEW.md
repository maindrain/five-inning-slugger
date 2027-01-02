# Slug City `v0.8.0` — Playtest Notes & Design Council Review

**Date:** 2027-01-02  
**Baseline:** `v0.7.0` (`main` @ `dc7c967`, Android playtest screenshots `qnbuca`, `0pwj5l`, `n1k8p2`, `vveax6`)  
**Overseen by:** Slug City Design Council — **Art Director**, **Camera & UX Director**, and **Gameplay Systems Director**

---

## Executive Summary of User Playtest Notes (1–10)

| # | Playtest Note | Council Diagnosis | Approved `v0.8.0` Decision |
|---|---|---|---|
| **1** | Players look too modern; don't quite fit the retro-modern aesthetic | Current sprites use 7.5-head realistic proportions, 2020s wraparound shades, C-flap helmets, full-length pitcher pants, hardcoded `"11"` on every batter's back, asymmetric `"C"` cap mirrored backwards, and baserunners wearing fielding gloves (`drawMiniRunner` reuses fielder sprite). | Regenerate field sprites under a locked **Retro-Modern 5.5–6.0 head Comic-Arcade Style Guide** matching `cover.jpg` (heavy `#080d1a` ink, hard cel shading, Ben-Day halftones, gold/cyan floodlight rim, knicker pants + vintage striped stirrups, blank mirror-safe backs, symmetric diamond cap crest) + add 4 dedicated glove-free **`runner_{you,cpu}_{0,1}.png`** sprites. |
| **2** | Batters, catcher & umpire are not oriented correctly to the pitcher | `batter_1` flips 180° toward camera instead of pitcher; `catcher.png` is turned ~75° sideways left; `umpire.png` is turned ~65° sideways left and offset to `PLATE.x + 58` colliding with LHB heels. | Lock ALL 4 batter frames (`0..3`) to **rear-3/4 behind-plate facing pitcher**; regenerate `catcher.png` & `umpire.png` from **direct rear-center** facing straight up the mound line; anchor catcher at `PLATE.x` and umpire dynamically in the **MLB inside slot** (`PLATE.x ± 18`). |
| **3** | Non-user (CPU) batters swing at every pitch even on balls / called strikes | `render.js:9334` unconditionally forces `cpuSwing = 1` on `s.phase === "result"`, and `resolveCpuPitchFlight` wipes `s.cpuPitch` before render. | Pre-decide CPU `willSwing` & `checkSwing` at pitch release in `sim.js`; persist `s.cpuDidSwing`, `s.cpuCheckSwing`, `s.cpuSwingT` on `s`; gate `render.js` so taken balls & called strikes stay strictly in neutral stance pose `0` while real swings animate smoothly through pose `2 → 3`. |
| **4** | Batting / pitching view is still too zoomed out (compare *MLB The Show*) | On 20:9 Android screens (`view.w = 1333.3`), `1.42×` leaves `SZ` at only `3.38%` of screen area; `fx.js:40` clamps zoom at `1.65`; `drawCatcherAndUmpire` renders *on top of* the bottom 47% of `SZ`. | Raise `FX.setCamera` max clamp to `2.60`; adopt aspect-aware *MLB The Show* Strike Zone 2 zoom (**`2.06×` on 20:9 mobile / `1.94×` on 16:9 desktop**, `focusY = 408`, `SZ ≈ 41%` screen height); draw catcher/umpire **before** `SZ` (lower & translucent during pitch); oversample park cache `1.55×` for razor-sharp chalk. |
| **5** | Ball in play snaps to a static position for the fielder to run to | `sim.js` writes `fp.bx/by/bz` while `render.js:5487` reads `fp.ballX/ballY/ballZ` (`undefined` → snaps to static `landX, landY, 0` on frame 0). | Implement unified real-time **3D moving-ball physics** (`ballX/Y/Z`, `vx/vy/vz`, gravity `340`, dirt/grass bounce restitution, rolling drag, wall caroms, live shadow & trail) moving continuously from home plate while fielders move simultaneously to intercept. |
| **6** | Give the user control over which base to throw the ball to | Mobile only has a single `DIVE/THROW` circle and tiny `15.8px` bottom-center base tabs; gamepads have zero base bindings; `sim.js:3261` ignores `fp.throwTargetBase` when resolving outs/DPs. | Unified *MLB The Show* **Single-Action Diamond Base-Throw System**: right-thumb **`148×148px` Diamond Pad** (`2B/3B/1B/HOME` + chase-only `DIVE` + thumb-slide retarget) on touch; **`Y=2B / X=3B / B=1B / A=HOME` + `RB/RT=DIVE`** on gamepads; `1–4` / guarded `WASD`/Arrows + clickable world base bags on desktop. Quick tap = `GOOD` throw; hold-release = `LASER` meter; pre-queue during `chase` & chain 2nd throw during `throwFlight` for Double Plays! |
| **7** | Grounders should be auto-fielded by defense, then user directs throw | Chasing fast infield grounders manually with a thumbstick feels clunky; user wants immediate throw-decision agency. | Add `playType: "infield_grounder"` (`controlMode: "auto_infield"`): nearest infielder automatically breaks along the true intercept vector and scoops the hopping/rolling grounder while teammates cover `1B/2B/3B`; user pre-loads or picks any base (`1B/2B/3B/HOME`) and chains 2nd throws for `6-4-3 / 4-6-3 / 5-4-3` double plays. |
| **8** | User moves fielder under fly balls / line drives AND to outfield ground balls, then throws | Needed distinct manual control on air balls & balls past the infield, plus stale `hasMouseField` currently hijacks joystick steering. | Add manual `flyball`, `linedrive`, and `outfield_grounder` modes with clean direct velocity steering (`fieldMoveX/fieldMoveY`, resetting `hasMouseField` on `field_start`), Dive/Jump highlight catches, wall-carom outfielder auto-switch, and real-time per-runner `fp.liveRunners` force/tag out resolution. |
| **9** | On-deck batting circles look bad — remove them | Two dark bullseye circles at `[186, 492]` & `[774, 492]` (`render.js:2786–2802`) clutter foul territory beside mobile touch controls. | Delete the on-deck circle loop in `paintPark`, bump park cache to `park_mlb_v8_`, and re-anchor heckle speech bubbles cleanly to the lower-bowl bleachers & upper foul-line sidelines (`"3B DUGOUT"` / `"1B DUGOUT"` / `"BLEACHERS"`). |
| **10** | Minigames & mound charges use old sprites and don't match aesthetic | `drawBrawlFighter` (`render.js:6941`) and `drawDugoutMinigame` (`render.js:7281`) still draw primitive stick-line/circle vector characters & flat boxes. | Generate 10 Retro-Modern **Brawl sprites** (`brawl_{you,cpu}_{0..4}.png`: Guard, Jab, Hook, Duck, Stunned) + 5 **Dugout Minigame assets** (`game/assets/minigames/`: `dugout_bg.jpg`, `water_bottle.png`, `gum_batter_blow.png`, `gum_batter_splat.png`, `wheel_bezel.png`) and upgrade all modals to chamfered `drawRetroPanel` + Spider-Verse comic starbursts/speedlines. |

---

## Detailed Design Council Specifications

### Track A — Art Direction & Asset Manifest (Notes 1, 2, 9, 10)

#### 1. Global Retro-Modern Comic-Arcade Style Lock
All regenerated/new assets must strictly share the DNA of `game/assets/cover.jpg` and `game/assets/players/*.jpg`:
- **Proportions:** Stylized heroic **5.5–6.0 head** athletic arcade silhouettes (broad shoulders, readable bats/gloves/helmets at phone scale).
- **Linework & Lighting:** Thick `#080d1a` ink outer contours, hard 2–3 tone cel-shading (zero soft painterly airbrush), subtle Ben-Day halftone shadow texture, warm stadium floodlight gold rim (`#fde047`) + electric-cyan bounce rim (`#00e5ff`).
- **Throwback 80s/90s-Meets-Neon Gear:** Varsity double-striped pullover/button jerseys, classic pinstripes on pitchers, knicker pants with **vintage high-cut team-striped stirrup socks**, glossy **single-earflap batting helmets** (no C-flap), vintage laced leather gloves, classic retro cleats (no modern swooshes).
- **Mirror-Safe / Identity-Safe Rule:** **ZERO baked jersey numbers** (fixes `#7 MATEO VEGA` wearing `"11"` and backwards `"11"` on LHB flip!) and **ZERO text/letters on caps** (use symmetric gold diamond/star crest).

#### 2. Exact Camera-Axis Lock for Player Sprites
- **Batters (`batter_{you,cpu}_{0..3}.png`, 8 PNGs):** ALL 4 frames locked to **elevated rear-3/4 behind-the-plate camera** (always showing the batter's back/rear-left shoulder facing up-right toward the pitcher — `batter_1` load/coil NEVER turns toward the camera!). Authored for RHB in left box; `flip: true` mirrors cleanly to LHB.
- **Catcher (`catcher.png`, 1 PNG):** **Direct rear-center elevated squat** (back squarely to camera, knees splayed symmetrically, vintage catcher's mitt held UP/center facing away toward the pitcher). Centered at `PLATE.x` (`±16px` pitch framing).
- **Umpire (`umpire.png`, 1 PNG):** **Direct rear-center knees-bent set crouch** (back squarely to camera, hands on knees, bar mask looking straight up the mound line). Placed in dynamic MLB inside slot: `ux = PLATE.x + (batterOnRight ? -18 : 18)`.
- **Baserunners (`runner_{you,cpu}_{0,1}.png`, 4 NEW PNGs):** Leadoff crouch (`0`) and full-tilt sprint (`1`) facing right (mirror-safe), wearing **retro batting helmet + batting gloves — ZERO fielding glove!** Wired into `drawMiniRunner` (`render.js:3969`).
- **Pitchers (`pitcher_{you,cpu}_{0..3}.png`, 8 PNGs):** Front-facing toward plate, classic pinstripes + knickers + stirrups (set, high leg kick, arm-whip release, square fielding finish).
- **Fielders (`fielder_{you,cpu}_{0..3}.png`, 8 PNGs):** Retro-Modern style lock, symmetric diamond cap crest, frame `0` square front-facing ready crouch, `1` sprint right, `2` horizontal diving layout (`300×183`), `3` crow-hop throw right.
- **Mound Charge Brawlers (`brawl_{you,cpu}_{0..4}.png`, 10 NEW PNGs):** Guard, Quick Jab, Heavy Hook, Low Duck/Slip, Stunned Hit-Recoil facing right (`cpu` flipped), paired with Spider-Verse speedlines, dugout-clearing teammate silhouettes, and comic starburst impact badges (`"POW!"`, `"COUNTER KO!"`).
- **Dugout Minigames (`game/assets/minigames/`, 5 NEW assets):** `dugout_bg.jpg`, `water_bottle.png`, `gum_batter_blow.png`, `gum_batter_splat.png`, `wheel_bezel.png`, framed inside chamfered `drawRetroPanel` chrome.
- **On-Deck Removal & Heckles:** Delete `render.js:2786–2802`, bump park cache to `park_mlb_v8_<parkId>`, and move `drawHeckles` to bleachers (`by = 232`, tail pointing UP) and upper foul sidelines (`by = 326`, side tail + `"3B DUGOUT"` / `"1B DUGOUT"` tag).

---

### Track B — MLB The Show Camera & Diamond Base-Throw UX (Notes 4, 6)

#### 1. Tight *MLB The Show* Broadcast Camera Spec (`fx.js` + `render.js`)
- Raise `FX.setCamera` upper clamp (`fx.js:40`) from `1.65` → **`2.60`**; snap `view.calm` cleanly (`fx.js:138`).
- Aspect-aware zoom compensation for 20:9 phones: `aspectBoost = clamp((FX.view.w / 960 - 1.0) * 0.30, 0, 0.14)`.
  - **Batting (`idle`, `pitch`):** `zoom = 1.94 + aspectBoost` (**`2.06×`** on 20:9 Android), `focusX = 480`, `focusY = 408` → Strike Zone fills **41.2% of screen height** (`sy 279..527`, 26px clear above timing bar), Pitcher fills upper third (`31.5% H`), Batter close-up fills left foreground (`44.6% H`)!
  - **Pitch Select (`pitchSelect`):** `1.84` on desktop (`focusY = 404`, clears bottom arsenal bar) / **`2.04`** on mobile touch (`focusY = 406`, seamless continuity into `pitchFight` at **`2.08`**).
  - **Intro Sweep:** Smooth aerial fly-in `1.00 (480, 265) → plateZoom (480, 408)`.
  - **Contact → Fielding (`fieldPlay`):** Snappy `0.90×` pull-out during `chase` (`rate = 9.5`) tightening to `0.96× (focusY = 345)` during `throw`/`throwFlight` so all 4 bases are large and tappable.
  - **Contact → Human Hit (`hitBall` / `defPlay`):** Pulls out cleanly (`0.92×`, `rate = 8.5`) then dynamically tracks active play/throw (`1.04–1.18×`).
- **Zero Strike-Zone Occlusion:** Render `drawCatcherAndUmpire` **BEFORE** `SZ`, PCI, and incoming ball (`render.js:9235–9354`), with catcher shifted low (`PLATE.y + 80`, `alpha = 0.45` during pitch, `0.85` on catch) and umpire behind (`PLATE.y + 102`, `alpha = 0.36` during pitch, `0.88` on K punch-out).
- **Sharp Chalk & Dirt at `2.06×`:** Oversample `FX.layer("park_mlb_v8_" + parkId, ...)` at `Math.min(2.2, FX.view.k * 1.55)` (or draw crisp live vector home plate, batter's boxes, and mound rubber above the cache).

#### 2. Unified Single-Action Diamond Base-Throw Controls (`input.js` + `style.css` + `game.js` + `render.js`)
- **Single-Action Button Accuracy:**
  - During `chase`: pressing any Base (`1B/2B/3B/HOME`) **pre-queues** that target (`fp.queuedBase = 1..4`) with a pulsing gold/cyan lock beacon.
  - During `holdBall`: **Quick Tap (`< 0.16s`)** fires a reliable `GOOD` throw immediately; **Hold (`>= 0.16s`) & Release** charges the Throw Meter (`0.60–0.86` = **`LASER`**, `> 0.96` = `ERRANT`).
  - During `throwFlight`: tapping a **2nd base** queues an instant `0.12s` relay pivot for a Double Play!
- **Touchscreen (`input.js` + `style.css`):** Right-thumb **`148×148px` Diamond Base Pad** (`48×48px` buttons: `2B` top, `3B` left, `1B` right, `HOME` bottom, thumb-slide retargeting, circular hold-charge ring) + chase-only `DIVE` (`64×64px`), PLUS direct world-space tap (`pt.worldX, pt.worldY`, `44px` radius) on any field base bag. Hide the legacy tiny bottom-center canvas base row when `ui.touchEnabled === true`.
- **Gamepad (`input.js`):** Standard *MLB The Show* layout during `ctx === "fielding"`: **`Y/△ = 2B`, `X/□ = 3B`, `B/○ = 1B`, `A/✕ = HOME`**, **`RB/RT/LB = DIVE`** (removes `A`-button dive conflict!).
- **Keyboard & Mouse (`game.js`):** `1/2/3/4` (pre-queue & hold-release throw), `WASD`/Arrows (`chase` = steer; `holdBall` after `0.12s` pickup guard with `!e.repeat` = base throw `D/Right=1B, W/Up=2B, A/Left=3B, S/Down=HOME`), `Space` (`chase` = dive; `holdBall` = throw to highlighted base), plus clickable world bags & bottom-right Desktop Diamond Widget.
- **Visual Threat Signifiers:** Pulsing gold rim + micro-tag (`DP`, `FORCE`, `TAG`, `OUT`) on the smart recommended base; amber/crimson runner pip on other live threat bases. Replace hardcoded `"HOLD SPACE TO THROW!"` with device-neutral callouts (`"FIELDED — PICK YOUR BASE!"`).

---

### Track C — CPU Swing Fix & Unified Real-Time Fielding Engine (Notes 3, 5, 7, 8)

#### 1. CPU Batter Swing / Take Synchronization (`sim.js` + `render.js`)
- Pre-compute `cp.willSwing` and `cp.checkSwing` at pitch release (`sim.js:3934–3955`) and trigger `s.cpuDidSwing = true; s.cpuSwingT = 0` at `cp.t >= cp.dur * 0.78`.
- Persist `s.cpuDidSwing`, `s.cpuCheckSwing`, `s.cpuSwingT` on `s` across `result` phase so `render.js:9323–9338` keeps taken balls, walks, called strikes, and HBPs strictly in **neutral stance pose `0`**, shows a brief coil on borderline check-swings, and plays full `pose 2 → pose 3` on real swings!

#### 2. Real-Time 3D Moving-Ball Physics (`sim.js` `stepBallPhysics` + `render.js`)
- Canonical `ballX, ballY, ballZ` (mirrored to `bx, by, bz` for backwards compatibility), `vx, vy, vz`, `gravZ = 340`, `windAx`, `hasBounced`, `bounceCount`, `trail` (max 8).
- Analytically solves `(vx, vy, vz)` from `(480, 500, z0)` to `(landX, landY, 0)` in `tLand` seconds, then runs live dirt/grass bounce restitution (`0.48` / `0.38 * turfMul`), rolling drag, and faceted outfield wall caroms (`wallYAt(x) + 6`).
- `render.js:5484–5542` reads live `(ballX, ballY, ballZ)` with dynamic ground shadow, flight trail, and altitude drop-ring (shown ONLY on airborne fly balls & line drives before first bounce).

#### 3. Unified 4-Type Fielding & `fp.liveRunners` Force/Tag Engine
- **`infield_grounder` (`auto_infield` — Note 7):** Fast hopping grounder (`320–430 px/s`); nearest infielder auto-breaks along future intercept vector and scoops smoothly; non-active infielders (`fp.fielders[0..7]`) automatically cover `1B/2B/3B`; user directs throw & double-play relay!
- **`outfield_grounder` (`manual_outfield` — Note 8):** Hard grounder (`420–510 px/s`) shooting past a lunging infielder into outfield grass; nearest OF activates immediately for user steering to cut off & throw!
- **`flyball` & `linedrive` (`manual` — Note 8):** High arc (`1.85–2.50s`) or crisp laser (`1.05–1.50s`); user steers active fielder directly via clean `fieldMoveX/fieldMoveY` velocity (fixing stale `hasMouseField` hijack) under the live moving shadow, with `DIVE` (`+135 px/s`, `64px` catch reach) and wall-carom OF auto-switch if missed!
- **`fp.liveRunners` Engine:** Per-runner real-time base advancement (`0.38–0.44 bases/sec`) evaluated at exact `onThrowArrive(toBase)` for genuine **Force Outs**, **Tag Outs**, **Double Plays**, **Sac Flies / Tag-Ups**, **Throwing Errors**, and official baseball **3rd-out force invalidation** of runs!

---

## Recommended `v0.8.0` Implementation Plan (3 Clean Parallelizable Waves)

1. **Wave 1 — Retro-Modern Asset Regeneration & Extraction (Notes 1, 2, 10):**
   - Generate & chroma-key extract all **45 cohesive Retro-Modern assets** (26 regenerated field sprites with fixed camera axes & blank mirror-safe backs, 4 glove-free baserunner sprites, 10 mound-charge brawl sprites, 5 dugout minigame assets) and visually inspect every contact sheet over grass/dirt/navy.
2. **Wave 2 — Simulation, Camera & Controls Engineering (Notes 3–9, parallel across `mechanics-engineer` & `graphics-animator`):**
   - `mechanics-engineer`: CPU swing/take state persistence, real-time 3D `stepBallPhysics`, 4-type fielding (`auto_infield` grounders + manual fly/line/OF-grounders), `fp.liveRunners` force/tag + multi-throw DP chaining, and expanded Node smoke suite (`42+` tests).
   - `graphics-animator`: *MLB The Show* `2.06×` aspect-aware zoom camera + catcher/SZ draw-order fix + `1.55×` park cache, on-deck circle removal + sideline/bleacher heckles, `148×148px` touch Diamond Pad + gamepad `Y/X/B/A` + desktop Diamond Widget, and full sprite integration across field, runners, brawls, and all 3 dugout minigames.
3. **Wave 3 — Live Visual QA, Playtest Verification & `v0.8.0` Release:**
   - Verify 0 console errors & inspect live rendered screenshots across desktop (16:9) & phone (20:9) viewports (batting zoom, CPU taken pitch, live moving ball fielding, auto-infield grounder + Diamond throw pad, brawl, dugout minigame), build signed `v0.8.0` Android APK (`versionCode 8`), open PR #10, and publish on approval.
