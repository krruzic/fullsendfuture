# map3-hirise

Owner: the HIRISE agent of "map changes 3" (docs/handoff/map-changes-3.md). Before / after: runs/map3/hirise/sheet.jpg
(main tree). docs/arenas.md "9. HIRISE" is current; decisions.md 2026-12-27.

## What changed (src/sim/arenas/hirise.ts)

- **All decks**: columns 12 -> 5 (four round ones inside the atrium's corners, one in the west hall). No rails round the
  atrium or the ramp wells; the atrium's edges slope off into the hole. Bollards and the corkscrew-side ticket booth gone.
  Parked cars in fewer, longer runs against the parapets.
- **Corkscrew**: lane 10 -> 12 m; mouths a quarter of the turn (the block's east side is open, its north corner cut off).
- **Ramps**: 2 and 3 are 36 m (40), so 26 m of deck before ramp 2's foot. Inner side: a skirt at the foot, a guard only where
  the deck above is too close to fall past, nothing over the last ten metres. Outer side: louvres up to the deck above
  (cars that fell down a well came to rest on top of the low barrier).
- **P1**: ramp 1's upper half is hollow, so the dead end behind it is a way through; the south island is gone.
- **P2**: the store stands against the parapet, the jersey run is gone. **P3**: the tyre walls are gone.
- **Roof**: lamps against the parapets + floodlights on the lift mast; chillers out of the lanes; two boost ramps.
- **Boost pads**: one flat one on a long lane of each covered deck.

## Weapons and power-ups

P1 grenade (-2, -30), gatling (-37, 26). P2 ram (-38, 4), mine (57, 27). P3 plasma (44, 2). Roof missile (-34, 14), rocket
(34, -28). Sonic in the corkscrew between P2 and P3. Power-ups: the cradle, P1 under ramp 1 (60, 12) (was 40, 6), P2 (40, -10),
P3 (17, 21), roof (2, 20). All eight were here already; closest pair 34.5 m by road.

## Numbers

| check                                         | before     | after       |
| --------------------------------------------- | ---------- | ----------- |
| bots2 120 s x 5 seeds, s stuck per bot-minute | 11.8       | 8.6         |
| hirace, runs not finished                     | 126 of 182 | 11 of 182   |
| hirace, hits a run / mean m/s                 | 1.00 / 9.2 | 0.32 / 19.1 |

("Before" is master with the kit's new ramp; hirace's driver cannot reverse, so one bad hit ends a run.)

## Tools

- `tools/hirace.ts [--defs=file] [--v]`: 13 cars flat out over 14 lines (loops, ramps, corkscrew, lift, under ramp 1).
- `tools/hiplan.ts [tag] [--stuck=runs/bots2/<tag>.json]` + `python3 tools/hiplan.py <tag>`: the four decks from the
  collision world with items and stuck spots.

## Flags

- What is left of the stuck time is mostly cars in a scrum: "pinned" is the biggest class, and the hot spots move with the
  seed (three bots mobbing one stationary seat gave a whole cluster). More needs bot work, not map work.
- hirace's 11 unfinished runs: the roof's inner line clips the boost ramps (5), and coming down ramp 2 flat out runs
  into the north-east stair core (6). "Ramps up" costs 0.8 hits a run (0.4 before): cars fly off ramp 2's crest and land
  on ramp 3.
- Only one roof ramp crosses the atrium. The second did too at first, but stood in the lane by the lift and bots
  wedged behind it; it now flies along the south parapet. Neither can reach the corkscrew's drum roof (a spire, not landable).
- The cradle's repair is still wing-only or a precise drop.
- flowcheck lists corners only (stair cores, block corner).
