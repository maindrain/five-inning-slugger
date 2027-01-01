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
- **Headless-Testable Simulation** — pure zero-DOM simulation core verified by `game/tests/smoke.js` in Node.

## Controls

Open `game/index.html` directly in any modern browser — no build step required.

| Situation | Control |
|---|---|
| Batting (aim PCI & swing) | Move mouse in strike zone, `LMB` or `SPACE` to swing |
| Toggle Contact / Power swing | `RMB` or `SHIFT` (or HUD toggle) |
| Bunt / Steal 2B | `B` (bunt), `S` (arm steal with runner on 1B) |
| Pitching (select pitch & throw) | `1–5` (or click pill) to choose pitch, move mouse & click/`SPACE` to lock accuracy |
| Intentional Bean / HBP | Aim inside Bean Zone or press `X` |
| 1v1 Mound Brawl | `A`/`D`/`S`/`W` (weave/duck), `J`/`LMB` (jab), `K`/`RMB` (hook) |
| Fielding & Laser Throw | Move mouse to run to landing ring, `LMB`/`SPACE` to dive, Hold `SPACE` to charge throw |
| Dugout Minigames | `SPACE`, `F`, or `LMB` (`ESC` to skip) |
| Roster & Character Customizer | `C` from title screen (or click **ROSTER / CUSTOM**) |
| Menu / Restart | `ESC` (menu), `R` (restart after game over), `T` (title) |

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
3. Click **PLAY 5 INNINGS**, **BATTING PRACTICE**, or **ROSTER / CUSTOM**.

### Verification & Tests

Run the syntax lint and full Node headless smoke test suite (25 tests):

```bash
for f in game/js/*.js game/tests/*.js; do node --check "$f" || exit 1; done
node game/tests/smoke.js
```

## Project Structure

```text
game/
  index.html        Entry point
  css/style.css     Full-viewport stadium canvas styling
  js/data.js        Pitch arsenal, PCI/timing windows, customizer & dugout data
  js/roster.js      Zero-DOM 9-batter + 3-pitcher customizable roster & persistence
  js/stats.js       Persistent career stats (localStorage + Node fallback)
  js/sim.js         Pure headless baseball, brawl & dugout minigame simulation
  js/sfx.js         Procedural Web Audio API sound engine
  js/fx.js          Particles, hitstop, screen shake & canvas helpers
  js/render.js      Broadcast stadium, animations, HUD, brawl & customizer UI
  js/game.js        Input shell, game loop & screen state transitions
  tests/smoke.js    Headless Node smoke & soak test suite (25 tests)
docs/               Roadmap, research notes, build plan & known issues
wiki/               Documentation wiki
TODO.md             Phase progress & upcoming roadmap
BUILD_COMMANDS.txt  Lint & smoke test gate commands
```

## Roadmap

See [docs/ROADMAP.md](docs/ROADMAP.md) and [TODO.md](TODO.md) for the full 5-phase development plan (Phases 1–3 complete; Phase 4 adds League/Season mode, multiple ballparks & Home Run Derby; Phase 5 adds online play & leaderboards).

## License

MIT — see [LICENSE](LICENSE).
