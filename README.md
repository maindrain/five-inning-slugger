# Slug City

![Concept art: Bottom of the ninth: a batter crushes a fastball under stadium lights as the catcher stares.](docs/concept-art.svg)

Fast-paced arcade baseball in the browser: 2D PCI batting, guaranteed-uncatchable **BARRELED** home runs, active cursor-fight pitching, snap-zoom interactive fielding, 1v1 mound brawls, between-inning dugout minigames, and customizable 9-player rosters — all built in zero-dependency vanilla JS & HTML5 Canvas.

> Forked and evolved from `five-inning-slugger`. Inspired by arcade baseball classics (*Slugger Society*, *Baseball 9*). Not affiliated with or endorsed by any third-party creators or rights holders.

![Screenshot of Slug City](docs/screenshot.jpg)

## Features

- **2D Strike Zone & PCI Batting** — track pitches across a live 2D strike zone with Contact vs. Power swing modes, full 4-ball / 3-strike counts, walks, 5-pitch arsenal (`4-Seam`, `Sinker`, `Slider`, `Curve`, `Changeup`), out-of-zone chase contact, bunting (`B`), base stealing (`S`), and sacrifice flies.
- **Guaranteed-Uncatchable `BARRELED` Tier** — square up a pitch with perfect timing and PCI alignment for explosive exit velocity, a live Statcast readout, and a signature home-run bat flip.
- **Active Cursor-Fight Pitching** — pick your pitch (`1–5`), paint corners against drifting accuracy rings, manage pitcher stamina, and challenge imperfect CPU plate discipline.
- **Snap-Zoom Interactive Fielding & Laser Throws** — 0.3s broadcast camera snap-zoom into the outfield, mouse-steered fielders with ball-height/landing rings, diving catches, and a Hold-`SPACE` laser throw meter for double plays.
- **Hit-By-Pitch Warnings & 1v1 "Charge the Mound" Brawls** — throw inside into the Bean Zone (or press `X`): 1st HBP triggers an umpire warning + 1st base; 2nd HBP launches a 1v1 arcade brawl (weave/duck, jab, hook, counter) where a win ejects the CPU batter and a KO loss swaps in a fresh reliever.
- **Between-Inning Dugout Buff Minigames** — play **Water Bottle Flip**, **Bubblegum Blow**, or the **Dugout Prize Wheel** between half-innings to unlock live next-inning buffs.
- **9-Player Customizable Roster & Character Creator** — customize 9 unique batters and 3 pitchers with 8 team color palettes, 4 bat finishes, skin tones, facial hair, eyewear, batting stances, and player attributes (persisted in `localStorage`).
- **Batting Practice & Lifetime Stats** — dedicated Batting Practice mode with pitch-type filters plus persistent career stats.
- **Broadcast Visuals & Procedural Web Audio** — dusk-to-night stadium lighting, articulated player animations, particle VFX, dugout heckling, and a 100% procedural Web Audio API sound engine.
- **Diamond League Season Mode** — climb from **Rookie** → **Pro** → **Legend** tiers against 6 themed rival clubs, earn **Slug Coins** & XP, buy team stat upgrades in the Training Shop, unlock new ballparks, and chase Championship trophies.
- **4 Distinct Ballparks** — play at **Slug City Park**, **Sunset Sandlot**, **Harbor Bay Pier**, and **Neon Skyline Dome**, each with custom broadcast art, outfield wall dimensions, live wind physics, and turf speed.
- **Home Run Derby & Match Setup** — 10-out **Home Run Derby** with **Fireball 2×** streak multipliers and distance records, plus 3/5/9-inning games and optional 10-run Mercy Rule.
- **Single Player & Local 2-Player Multiplayer** — play **1P vs CPU**, **2P Pass & Play** (with turn handoff overlays for shared phones/tablets), or **2P Head-to-Head** (simultaneous Pitcher vs. Batter with 2 controllers or Keyboard + Gamepad).
- **Mobile Touchscreen & Remote Controllers (Gamepad API)** — ergonomic on-screen virtual left thumbstick + contextual arcade buttons (`TOUCH: ON/OFF` toggle) and plug-and-play Bluetooth/USB **Gamepad support** (Xbox, PlayStation, Switch Pro, Backbone, Kishi) for P1 & P2 with haptic rumble.
- **Android APK Support** — build a signed, offline-playable landscape Android APK (`dist/slug-city.apk`) via `scripts/build-apk.sh` with fullscreen WebView, multi-touch, Web Audio, `localStorage`, and Bluetooth/USB gamepad passthrough.
- **Headless-Testable Simulation** — pure zero-DOM simulation core verified by `game/tests/smoke.js` (30 tests) in Node.

## Controls

Open `game/index.html` directly in any modern browser — no build step required.

| Situation | Keyboard / Mouse | Touch / Gamepad Controller |
|---|---|---|
| Batting (aim PCI & swing) | Move mouse, `LMB`/`SPACE` | Left thumbstick / stick + `SWING` (`A`) |
| Contact / Power / Bunt / Steal | `RMB`/`SHIFT`/`P`, `B`, `S` | `PWR/CON` (`X`), `BUNT` (`B`), `STEAL` (`Y`) |
| Pitching (pick pitch & lock) | `1–5`, mouse + click/`SPACE` | `LB`/`RB` or pitch pills + `LOCK` (`A`) |
| Intentional Bean / HBP | Aim inside or press `X` | `BEAN` (`X`/`Y`) |
| 1v1 Mound Brawl | `A`/`D`/`S`/`W`, `J`/`LMB`, `K`/`RMB` | Stick weave/duck + `JAB` (`X`), `HOOK` (`Y`) |
| Fielding & Laser Throw | Mouse steer, `LMB`/`SPACE` dive, Hold `SPACE` throw | Stick steer + `DIVE` / Hold `THROW` (`A`) |
| Dugout Minigames | `SPACE`/`F`/`LMB` (`ESC` skip) | `GO / HOLD` (`A`), `SKIP` (`B`) |
| 2P Simultaneous (Player 2) | `I`/`J`/`K`/`L`, `Enter`/`/`, `O` pitch, `R-Shift` | **Controller 2** (Gamepad 1) |
| Menus / Roster Customizer | `C` customizer, `L` League, `H` Derby, `ESC` menu | Tap canvas buttons / `Start` pause |

## Getting Started

1. Clone this repository:
   ```bash
   git clone https://github.com/maindrain/slug-city.git
   ```
2. Open `game/index.html` in a browser, or start a local static server:
   ```bash
   python3 -m http.server 8000 --directory game
   ```
   Then visit `http://localhost:8000`.

### Build the Android APK

Requires OpenJDK 17+ and Android SDK (`build-tools/35.0.0`, `platforms/android-35`):

```bash
./scripts/build-apk.sh
```

This compiles, zipaligns, and signs a standalone offline Android APK at `dist/slug-city.apk` ready to sideload onto Android phones (`adb install -r dist/slug-city.apk` or tap the APK on your phone).

### Verification & Tests

Run the syntax lint and full Node headless smoke test suite (30 tests):

```bash
for f in game/js/*.js game/tests/*.js; do node --check "$f" || exit 1; done
node game/tests/smoke.js
```

## Project Structure

```text
game/
  index.html        Entry point (mobile-ready viewport)
  css/style.css     Full-viewport canvas & mobile virtual touch controls styling
  js/data.js        Pitch arsenal, ballparks, Diamond League, Derby & customizer data
  js/roster.js      Zero-DOM 9-batter + 3-pitcher customizable roster & persistence
  js/league.js      Zero-DOM Diamond League seasons, standings, coins & shop
  js/stats.js       Persistent career, League & HR Derby stats
  js/sim.js         Pure headless baseball, Derby, 2P Versus, brawl & dugout simulation
  js/sfx.js         Procedural Web Audio API sound engine
  js/fx.js          Particles, hitstop, screen shake, fireworks & canvas helpers
  js/input.js       Unified Mobile Touchscreen & Dual-Gamepad API controller manager
  js/render.js      4 ballparks, animations, HUD, League Hub, Setup, Derby & customizer UI
  js/game.js        Input shell, game loop & screen state transitions
  tests/smoke.js    Headless Node smoke & soak test suite (30 tests)
android/            Native fullscreen landscape Android WebView APK wrapper
scripts/
  build-apk.sh      Reproducible Android SDK build & signing script (-> dist/slug-city.apk)
docs/               Roadmap, research notes, build plan & known issues
wiki/               Documentation wiki
TODO.md             Phase progress & upcoming roadmap
BUILD_COMMANDS.txt  Lint & smoke test gate commands
```

## Roadmap

See [docs/ROADMAP.md](docs/ROADMAP.md) and [TODO.md](TODO.md) for the full 5-phase development plan (Phases 1–4 complete; Phase 5 adds always-online Cloud Run hosting, global leaderboards & online rooms).

## License

MIT — see [LICENSE](LICENSE).
