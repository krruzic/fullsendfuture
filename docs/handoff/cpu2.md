# cpu2: CPU drivers fight instead of circling (2026-12-27)

**Sim change: an old build and this one desync online.**

- **Why they circled**: close up, each car steered for a point 6 m beside the other and braked to ~7 m/s to make that arc.
  A car's tightest turn at that speed is about as wide as the gap, so neither nose ever came round; "nearest enemy" kept
  each picking the other.
- **Fix** (`fight` in src/sim/bot.ts): attack run, past, then one car brake-turns to face the other and the other breaks
  off (`commits`: both work out opposite answers from the World). Seeded character per driver; an enemy just left, or in a
  crowd, is less of a target.
- **Shooting** (src/sim/botAim.ts): fires when the round's own geometry says it would hit, so cones open at point-blank.
  Mines also go on pickup spots. Plasma (one bolt wrecks) waits for a steadier aim below HARD.
- **Skill**: EASY reacts in 0.27 s, shakes the wheel, lapses, shoots at misses; NORMAL 0.13 s; HARD 0.02 s, no shake.
  Only NORMAL was measured. Online CPU cars that replace a dropped player are always NORMAL.
- **Edges**: `guard` brakes for an edge the car's speed would carry it over; pit jumps need the run-up; steep / icy climbs
  cost more on the drive graph. **Stadium's hoop**: src/sim/botHints.ts; hurt drivers fly it for the repair.
- Old bug fixed: a recovery could skip the open way out because it had been tried somewhere else.

`tools/cpufight.ts all 120 4`, NORMAL, per bot-minute, same seeds (2, 3, 4 CPU cars; 3 + a scripted driver), before / after:

| arena    | circling s | orbiting s | stuck s   | shots       | hits       | clear shot not fired s | kills       | falls       | pickups     |
| -------- | ---------- | ---------- | --------- | ----------- | ---------- | ---------------------- | ----------- | ----------- | ----------- |
| Stadium  | 2.6 / 0.4  | 1.8 / 0.0  | 4.2 / 5.0 | 12.1 / 11.2 | 9.4 / 8.8  | 0.93 / 0.69            | 2.87 / 2.46 | 0 / 0       | 4.23 / 3.83 |
| Melee    | 2.7 / 0.6  | 2.7 / 0.0  | 5.1 / 4.7 | 12.0 / 14.0 | 9.1 / 10.3 | 1.00 / 0.55            | 1.94 / 2.07 | 0 / 0       | 3.48 / 3.58 |
| Tundra   | 4.9 / 0.6  | 3.1 / 0.0  | 4.9 / 4.6 | 8.6 / 9.6   | 5.7 / 7.1  | 1.04 / 0.65            | 1.63 / 1.81 | 0 / 0       | 2.63 / 2.90 |
| Atomic   | 3.6 / 0.7  | 4.5 / 0.0  | 4.3 / 5.2 | 9.0 / 11.2  | 5.7 / 8.4  | 0.77 / 0.59            | 1.50 / 1.91 | 0.16 / 0.11 | 2.51 / 3.00 |
| Downtown | 3.2 / 0.5  | 3.1 / 0.0  | 4.1 / 4.5 | 10.3 / 12.3 | 7.8 / 9.9  | 0.91 / 0.66            | 1.97 / 2.37 | 0 / 0       | 3.51 / 3.83 |
| Plaza    | 3.4 / 0.7  | 3.3 / 0.0  | 6.3 / 4.4 | 8.5 / 8.7   | 5.8 / 6.9  | 0.91 / 0.47            | 1.86 / 1.82 | 0 / 0       | 3.25 / 3.65 |
| Roadkill | 2.2 / 0.5  | 1.3 / 0.0  | 4.8 / 3.6 | 9.0 / 12.4  | 7.2 / 9.6  | 0.59 / 0.39            | 2.03 / 2.40 | 0 / 0       | 2.94 / 3.36 |
| Dungeon  | 3.9 / 0.6  | 3.1 / 0.0  | 6.2 / 6.2 | 10.6 / 12.6 | 7.2 / 9.5  | 1.13 / 0.76            | 1.64 / 2.15 | 0.60 / 0.23 | 3.32 / 3.42 |
| HIRISE   | 2.7 / 0.7  | 1.2 / 0.0  | 8.5 / 8.5 | 6.1 / 8.1   | 4.6 / 5.9  | 0.76 / 0.36            | 1.26 / 1.48 | 0 / 0       | 2.56 / 2.75 |
| **All**  | 3.3 / 0.6  | 2.7 / 0.0  | 5.4 / 5.2 | 9.5 / 11.1  | 6.9 / 8.5  | 0.89 / 0.57            | 1.85 / 2.05 | 0.08 / 0.04 | 3.15 / 3.37 |

"Orbiting": two CPU cars going right round each other. What is left of "circling" is one car making a long turn.

**Still weak**: stuck time hardly moved (HIRISE 8.5 s; mostly ~2 s bump-and-reverse, a few 6 s spells); Stadium has fewer
kills than before; plasma gets three times the kills it did (0.10 -> 0.33 a minute); Atomic's bowl barely used; Tundra's
missile is still missed from some spawns (2 of 3 drivers got it, 15 s; the last look, before the final batch). Per-tick
cost, EASY and HARD were not measured.

Clips (before | after, top-down): runs/cpu2/stadium-two-cpus.mp4, plaza-three-cpus.mp4 in the main tree.
Tools: `tools/cpufight.ts` (`--old=`, `--trace=`, `--dump=`), `tools/cpufight.py` draws a dump.
