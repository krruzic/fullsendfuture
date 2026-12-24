# quality2-melee

Owner: the Melee quality-pass-2 agent (docs/handoff/quality-pass-2.md; docs/decisions.md "Melee quality pass 2").
Before / after: runs/quality2/melee/sheet.jpg (main tree). fal: $0 (nothing needed generating).

- 2026-12-23 QUALITY2-MELEE: done and merged.
- **Judged good, left alone**: the ground floor's sealed sea-green pours and paint, the wall bays / plates and their
  signs, the bays under the mezzanines, the roof steel and fixtures, the jet (reads as the white showpiece under its
  spots, not pale), the pool, crates, tanks, the sodium / white / cyan mood, the airfield's far field (runway, tower,
  terminal, town), pickups other than the two moved.
- **Layout** (src/sim/arenas/battle.ts): a service ramp (1.3 m tabletop, 9 m ramps east / west, 8 m wide) on the empty
  north-east and south-west floor at +-46, +-36; the north-east power-up and the grenade sit on their decks; the crate
  piles at +-70, +-36 removed (in the landing lanes: with them a wall slide along the ramp stopped); mezzanine rails
  closed up to the wall ramps' tops (6 m gaps where a car turning off the ramp went over the inside edge).
  flowcheck same issues as before; hitbox no new piece over tolerance; pickups.ts every spot reached (crane cab by
  wing as before), pickupmap closest pair 28.7 m, spawn to item 27 m; bots2 6.0 s stuck / bot-min (6.1).
- **Light** (tools/meleelights.py, mirrored in themes.ts / melee.ts / meleeAir.ts): moon dir -0.5, 0.55, 0.88 and the
  apron flood from 400 m: the door's wedge down the middle, the skylight's band at z -39..-32, the clerestory's
  patches at z 30..41, apart. A blocker behind the east wall (the strip of floor there was floodlit white). Four site
  floods on the container stack (meleeDress.ts WORK_LIGHTS). The crane beacon 1500 -> 420 W (it burnt the pad white).
- **Containers**: `mark` on Prim mesh (container(tint, len, tilt, mark), containerStack(..., marks)) -> aTuv z = 3 +
  mark / 16 -> the arena shader lays cell mark - 1 of the paint map (meleePaint.ts `boxes`: six made-up lines by
  paint colour, ID codes, data panels, corner castings, rust runs, dents, scrapes; our fonts) over the model's long
  sides and closed end, found by the container's atlas uvs (pixel rects in arenaView.ts: if props_build.py ever
  repacks the container's island layout they must be re-measured). props.webp is untouched. Tints: navy / green a
  stop lighter; propGain 1.5. Still muted.
- **Deck paint**: FloorPaint.strips: the mezzanines and the gantry are strips of the same map (walkway and door
  thresholds, lane line, yellow behind rails, red / white + arrows + DROP where the edge is open, box junction and
  GANTRY, RAMP, JUMP chevrons). The map is 200 x 236 m now (4096 x 4832; 2048 wide on phones).
- **Cove and plinths**: dark steel (tint), not the pale kerb.
- **Rooms**: flight ops and the workshop bays have their own even light (`room()` in hangar.ts) and ops a situation
  wall (stands, airfield plan, clock).
- **Out of bounds / arena select**: env/kit.ts Builder binned lamps once per builder, so after the hangar's bake the
  airfield's flood masts were never applied: fixed (bins per bake; Melee is the only arena that swaps bakes). Outer
  cladding, door leaves, gables take the airfield's bake and run to the ground; the bays and ops are clad annexes with
  lit windows (they were open black boxes from above); wall packs round the outside; apron albedo up. Loop + poster
  re-recorded on the full bake.
- **Left / flags**: walls keep their layers (judged good; no use-wear added); the container doors (+z end) carry no
  markings (their islands are fragments); the situation wall's small text is soft (label atlas); the stack's bottom
  row on the north side is still the darkest thing on the floor; deck lettering reads facing the offices, not along
  the direction of travel; phones not measured with the larger paint map.
