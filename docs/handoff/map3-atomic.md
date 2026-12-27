# map3-atomic

Owner: the ATOMIC agent of map changes 3. Sheet: runs/map3/atomic/sheet.jpg (main tree). Layout: docs/arenas.md "Atomic".

- 2026-12-26 MAP3-ATOMIC.
  - **Railings**: all gone (shaft rim, bridges, bridge ramps, ram ramp, the gallery down the shaft). The edge: a lit red
    kerb line, a 1.7 m hazard band, red studs (src/view/atomicDress.ts, edgeMarks.ts). `killY` is -24 (was the default -40).
  - **Bowl**: `ATOMIC_BOWL`, `bowlAt(y)` (battle.ts); profile and rules in docs/arenas.md. `tools/bowlride.ts`, light /
    stock / heavy, bowl and floor only: lines 3, 6 and 9 m up held at 15-55 m/s with all wheels down and no scrape, except
    the light Apex at 55 m/s, which loses the 6 and 9 m lines. 75 climbs at 15-90 degrees and 15-55 m/s: no wreck, 5 needed
    a righting hop, at most 27 m high and 3.4 s in the air.
  - **Dressing**: lamps on masts and beacons on the cap, three boards, ride lines, stencils and wear laid on the curve.
    New: ramp `open` (a slab from u on), lathe `wrap` (one texture sheet round a curve; it also straightened the slanted
    planks on the two cooling towers).
  - **Boost ramps**: two over the core (docs/arenas.md table). `tools/bowlshots.ts`: chase views of ride, carve, jump.
  - **Flow**: 8 bridge legs, 8 gantry posts and the pump houses' pipes to the wall removed; ramps open underneath; towers
    4 m in.
  - **Items**: all eight weapons, where they were. The two rim power-ups moved onto the bank behind the tank farms.
  - Checks: flowcheck no issue (was 1 pinch, 1 wall-stop); hitbox 0 over; pickups.ts every ground spot 3 / 3; closest pair
    39.9 m; bots2 (120 s x 3 seeds) 6.4 -> 4.6 s stuck / bot-minute, self-wrecks 1 -> 3.
- **Flags**:
  - Bots use only the bank's lower part (up to ~37 degrees), about 5% of their time, and did not launch off the boost ramps.
  - Not measured: frame rate, and the brightness survey (tools/light2.ts) with the lamps in their new places.
  - Shared sim code changed (car.ts, nav.ts, bot.ts): old and new builds desync online. The pit rule moves bots on every
    arena with a pit.
