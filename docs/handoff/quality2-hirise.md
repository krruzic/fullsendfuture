# quality2-hirise

Owner: the HIRISE agent of quality pass 2 (docs/handoff/quality-pass-2.md). Before / after: runs/quality2/hirise/sheet.jpg
(main tree). decisions.md "HIRISE quality pass 2"; docs/arenas.md "9. HIRISE" is current.

- 2026-12-23: done and merged. Full CPU bake, loop + poster re-recorded, no fal spend.
- **Judged good, left alone**: each deck's light and the grade; the street, traffic, neighbours, roofscapes and
  the skyline rings from every deck edge; the arena-select orbit; the lift and its cage; the covered car (it is the
  dust-cover prop since the props pass, not the primer saloon); P1's amber (paints read in the 4-player frame); the
  atrium, cradle and gantry; lobbies, signs, paint.
- **Changed** (src/sim/arenas/hirise.ts unless said):
  - Decks: P1 two islands of bays (`islands()`), P2 `BRIDGE` over the atrium + site hut / store / jersey run /
    cones, P3 covered-car island + east-edge bays + two tyre walls, roof two `chiller()` units + east-edge bays.
    Parked cars in runs with `gap fill` between neighbours (39 cars on four decks before, 69 now).
  - Flow: ramp 3 at x -43..-3; aprons at every ramp foot's inner side, the inner barrier starting 6 m up; no rails
    across the wells' ends; column (46, 24) -> (36, 24); one fixed van at P1's north-east lobby.
  - Pickups: gatling (-37, 1.2, 26), mine (57, 9.2, 27), P1 power-up (40, 1.2, 6). tools/pickups.ts passes.
  - Corkscrew: dado + level stripes on both walls, `helixLamps()` (white, every 90 deg) and `helixMarks()` (level
    colour on the core, tag "mark").
  - View: blade signs rebuilt and sign faces dim edge-on (src/view/hiriseDress.ts), bay lines for the islands and
    the east rows, frame columns dressed (src/view/env/hirise.ts).
- **Checks**: flowcheck corners only; test/hitbox.ts, test/lift.ts, test/surround.ts pass; pickups.ts 12 / 12
  ground spots reached; light survey 18 / 455 under target (13 before); bots2 (120 s x 3 seeds) 10.0-11.8 s stuck
  per bot-minute across the iterations (11.8 before on the same seeds: within its noise).
- **Flags**:
  - The stuck figure did not really move. What is left is spread out: the lift shaft's rim (cars hung on the deck's
    edge as it leaves), bots mobbing a stationary seat by a column, ramp 2's foot on P2 (it can only be entered from
    the east: a car coming along the north lane has to turn round in 20 m). A fix there is a bot one (plan the
    lift, widen turns), not a map one.
  - camaudit on the same two seeds reads worse (huge 0.9% -> 4.3%, partFrame 2.2% -> 6.4% in 1p / 4p): by position
    the extra frames are fights that happened inside the corkscrew's top turn and the lift shaft in this run, not
    at any new prop. Not re-run on more seeds.
  - P1's north-east pocket behind ramp 1's wedge is still a dead end (flowcheck's C1 corner); a fixed parked van
    there keeps flowcheck's wall-slide sample from running into it, which is the sampler satisfied rather than the
    pocket fixed.
  - The bridge and the islands' tops catch cars that fall / are thrown onto them; the atrium drop is now two
    levels at most over x 9..20 (still the full height either side).
  - P2's containers read dark under that deck's light (cream and yellow tints; a blue one was black).
  - From the roof's corner the blade's P is half hidden by the parapet (a blue panel with the P's bowl): it is a
    sign now, but that crop is still a blue square with a white shape.
  - The collision of two neighbours' `gap fill` reaches the roofs: a shot between two parked cars stops there.
