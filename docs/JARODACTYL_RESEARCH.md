# @Jarodactyl Research Notes — Baseball Game Design & Slugger Society

> Research compiled from `@Jarodactyl`'s YouTube channel (`https://www.youtube.com/@Jarodactyl`), Twitch streams, and [sluggersociety.com](https://sluggersociety.com/) to guide the evolution of **Five Inning Slugger**.

## Key Source Videos

| Title | Type | Date | URL | Core Takeaways |
|---|---|---|---|---|
| **I Got Sick of MLB The Show, So I Made My Own Baseball Game** | Video (11:32) | Dec 25, 2026 | https://www.youtube.com/watch?v=bIq6xswisfk | 9v9 browser baseball origin, PCI + strike zone, out-of-zone contact, readable pitch speeds, Barreled hits, snap-zoom outfield camera, mouse movement, overhead speech bubbles, 2nd-HBP mound-charging fight, dugout games |
| **I Started This Baseball Game as a Joke... Now It's Genuinely Fun** | Short (3:00) | Dec 29, 2026 | https://www.youtube.com/shorts/6gcYfeliZxM | Anti-downtime "cursor-fight" pitching, hold-Space throwing, central pitch alley, character creator, dugout minigames awarding next-at-bat stat buffs (+5% contact radius), lifetime stats, main-menu Batting Practice, guaranteed-uncatchable Barreled tier |
| **I made a free BROWSER baseball game with 6.3 Astra** | Short (2:59) | Dec 26, 2026 | https://www.youtube.com/shorts/Oij1nS-sI6Q | Pitch speed readability lesson (102 mph too fast), HBP brawl highlights (`LMB`/`RMB` punches, position swap on KO) |
| **Slugger Society Trailer** | Unlisted Trailer (0:29) | Dec 29, 2026 | https://www.youtube.com/watch?v=B0Xw_qkC3JE | Stadium soundtrack & broadcast presentation ("SSTV"), stands/queue atmosphere |
| **MLB The Show LIES About Pitch Speeds — How Fast They ACTUALLY Are** | Video (7:01) | 2024 | https://www.youtube.com/watch?v=NnavctOlU2w | Reaction-time math: video games must tune pitch flight for human screen reaction, not raw real-world millisecond physics |
| **How Fast is G.O.A.T. Difficulty ACTUALLY?** | Video (4:10) | 2025 | https://www.youtube.com/watch?v=U4NnH_nMQ1U | Difficulty scaling and pitch-readability windows |
| **I Bunted Every At-Bat and Broke Baseball** | Video (2022) | Oct 16, 2022 | https://www.youtube.com/watch?v=iC-WR2RNzPI | Bunting balance pitfalls and challenge-run entertainment value |

---

## Core Design Lessons & Mechanics to Adopt

### 1. Hitting & Plate Discipline
- **Guaranteed-Uncatchable "Barreled" Tier:** Unlike *MLB The Show*'s Perfect-Perfect (which can still result in frustrating lineouts), squaring up a **Barrel** guarantees an uncatchable extra-base hit or home run with a signature bat-crack sound, electric visual effect, and celebratory animation.
- **Out-of-Zone Contact:** Never artificially block bat-to-ball contact outside the strike zone. Players should be able to chase pitches in the dirt or off the plate for foul balls, weak grounders, or lucky bloops.
- **Readable Pitch Velocity:** Real 102 mph flight times feel unfair on a monitor (*"I don't want 102 looking like 102"*). Keep velocities visually distinct (fastball vs. slider vs. curveball vs. changeup) while preserving fair human reaction windows.
- **Real Balls & Strikes:** A full 4-ball / 3-strike count creates tension, plate discipline, and walks.
- **Main-Menu Batting Practice:** Let players jump straight into BP from the title screen to practice timing, experiment with pitch types, and chase Barreled hits.

### 2. Pitching & Fielding Without Downtime
- **Fast "Cursor-Fight" Pitching:** Traditional 2-step or 3-click pitching meters slow the game down. Instead: pick pitch type → pick target spot → during windup the ball actively pulls against your cursor in random directions and you counter-steer until release.
- **Imperfect AI Plate Discipline:** Make AI hitters realistically chase pitches off the plate instead of having robotically perfect eyes.
- **Fielding Readability:**
  - Mouse-steered fielder movement (avoid clunky WASD + click-hold).
  - Clear ball-height and landing-spot indicators for fly balls.
  - Fast snap-zoom outfield camera (~0.3s after bat crack) on deep drives so fielders react immediately.
  - `Hold SPACE` throw meter to release throws to bases.

### 3. Personality, Chaos & Anti-Downtime Polish
- **Audio & Stadium Atmosphere:** Distinct bat cracks (Barreled vs. solid vs. foul tip), glove pops, crowd cheers/gasps, broadcast feel, and stadium organ/instrumental soundscape.
- **Hit-By-Pitch (HBP) Warnings & Charge the Mound:** Hitting one batter triggers an umpire warning; hitting a second consecutive batter launches a 1v1 mound-charging brawl (`A`/`D` weave, `S` duck, `W` stand, `LMB`/`RMB` punches). Losing pitcher gets knocked out and swapped off the mound.
- **Dugout Minigames with Gameplay Buffs:** Water bottle flip, bubblegum blowing (`Hold F`), and wheel spin between innings (or while waiting in multiplayer) grant small next-at-bat buffs (e.g., `+5% contact/barrel radius`).
- **Character Creator & Heckling Speech Bubbles:** Custom look/uniform/nameplates plus oversized overhead speech bubbles with pop SFX (`"Brrup!"`) and animated talking mouths.
- **Lifetime Stats Tracking:** Track career home runs, barrels, hits, batting average, wins, and streaks persistently.
- **Always-Online Public Access:** Viewer comments repeatedly asked *"When are you releasing it?"* / *"I can't find the game"* because Slugger Society is only locally hosted during Twitch streams. Keeping Five Inning Slugger always playable in the browser (and deployable to Cloud Run) is a major advantage.
