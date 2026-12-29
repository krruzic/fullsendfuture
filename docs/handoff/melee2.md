# melee2: Melee's airfield

2026-12-29. View only: no collision, no sim change, the arena's geometry and its bake untouched. No fal spend. Pictures:
runs/melee2/ (main tree).

- **Files**: src/view/env/airfield.ts (all of the field), planes.ts (the airliner and the heavy, lofted, painted by their
  shader), groundCrew.ts (vehicles, cones, chocks), hangarOut.ts (the hall's own outside and roof), meleeBits.ts (stains,
  night horizon, the strike jet's material); melee.ts only puts them together. hangar.ts is still the hall's inside.
- **Who sees it**: `low` is drawn only for a camera outside the hall, or one so far over the 12 m wall that its line through the open door comes down on the apron
  (`beforeView`). `high` is what shows over the wall from the floor: the heavy's fin at the door, masts, control tower
  (moved on to the door's axis), head office, town, lamps on the hills, the airliner that climbs out. Something new that
  is meant to be seen from the hall belongs in `high`, over y = 12 + 0.09 x (its distance past the wall).
- **The roof from above is not the roof from below**: the deck inside is drawn from below only, so the outer one has ten
  glass strips (inside: two) and the battle shows through it.
- **The hall's meshes keep a wide `boundingBox` on purpose** (melee.ts): with their own they would join the live shadows
  and the depth pass, and the hall would go dark and cost more.
- **Ground**: one shader; `TAXILINES`, `BOXES`, `MASTS` are its tables. Stand letters are flat labels: their top points
  away from `yaw`.
- test/surround.ts counts the draws a battle sees (16 at most) apart from those under `userData.low` (22).
- The arena select's orbit is outside now (tools/arenaloops.ts).
- **Cost: level with before the airfield** (melee3; c68964b against it, four players, HIGH). Main thread in running battles 17.0 to 17.3
  million instructions a frame before, 17.1 to 17.5 after; GL calls 3160 to 3180 -> 3040 to 3100, uniform calls 1112 to 1115 -> 1064 to 1092, draws
  333 to 335 -> 312 to 319, the same buffer uploads. Times, in both orders, 0 to 4% in its favour.
  **The "2 to 7% slower" noted here before was the measurement**: master was timed on the owner's :5230, mine on a fresh server. With
  the same code on both, :5230 differed from the fresh one by 12%. Compare two worktrees' own servers, in both orders.

## melee3 (2026-12-29): no tiles

- **Apron**: src/view/env/apronWear.ts paints one picture of the whole apron (698 x 518 m, 2048 x 1536; 1024 on phones), each mark put
  where something makes it: `TAXILINES`, `TURNS`, the aircraft, `ROADS`, `DRAINS`. Move a stand and its soot goes with it. The ground's
  shader has the grain and faint joints. No tone a slab, no concrete layer, no stains atlas: don't bring them back.
- **Walls and roofs**: surfaces.ts `Sheet` and `SheetRoof` (compiled only with `defines.SHEET`): one coat a wall, seams, runs from the
  gutter, rust at a few screws. `fac` = [style, 16 x gutter height + wall number], 4 and up is the weather side. The `clad`
  layer gives every 1.5 x 3 m its own tone (envTex.ts `cell`): right for a shed, a mosaic on a wall 200 m long.
- **Filled**: `YARDS` (FSF LIVE with its dishes, stage and crane; equipment park; bowsers), `PAD` and heli.ts, five more jets' stands,
  one more airliner's, service roads with vans.
- **Hills**: ranges.ts `sharp` (Melee only): the strip sharpened, scrub finer than it has.
- What moves (taxiing, climbing) is a group moved as a whole: no instance buffer is written in a battle.
