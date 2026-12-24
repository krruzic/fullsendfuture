# quality2-tundra

Owner: the TUNDRA agent of quality pass 2 (docs/handoff/quality-pass-2.md). Before / after:
runs/quality2/tundra/sheet.jpg (main tree; six pairs on the same cameras, then four new views).

- 2026-12-23. Layout changed (collision 5318 -> 9594 triangles, drawn 69k); **an old build and this one desync
  online**. Pickups and spawns untouched. Full CPU bake (572 s), arena-select loop + poster re-recorded.
  fal: $1.63 ("quality2-tundra:" rows: three concept sheets, three Tripo meshes).
- **Judged good and left**: the walls (three panel variants, rime, the barrier band: they do not read as one
  repeating layer in any review view), the floor's anti-tiling materials and decals, the river / bridges / escape
  ramps, the tower, in-run, take-off and landing hill as they play, the station, the ice arch, the light banks and
  fittings, the aurora / moon / sky, the snowfall, the mood (lights.json's moon, sky, aurora, banks unchanged).
- **The yard** (src/sim/arenas/tundraYard.ts; all of it collides as drawn): a drill rig you drive under in the
  north-east (derrick on a 5.2 m drill floor, 8.4 m clear between the legs, soffit lamps under it), a pipeline
  running south from it with two snow crossings (the east spawn's lane goes over the first, the hump's run-out over
  the second), a snowcat towing a sledge beside it, a snowcat with two sledges in the south-west field, two fuel
  tanks on skids out from the north wall, three long drifts and four mounds (every side a slope: drive over them),
  cut lake ice stacked in the south-east, a weather mast, five more pines.
  The snowcat, sledge and fuel tank are generated models (`tools/tundraprops.ts grey|concept|mesh`,
  `blender -b --python tools/blender/tundra_build.py`, then the magick / prettier lines in its header ->
  src/sim/arenas/models/tundra.ts + public/models/arena/tundra.webp: Tundra's own atlas, not the shared props one).
  Their collision is convex hulls of the model's vertices in boxes (HULLS in tundra_build.py).
  Blender's collapse decimation wrecks these meshes below a point (the tank's barrel at 2600 triangles, the sledge
  at 2200): the triangle budgets in PROPS are the lowest that hold.
- **The lakes** are uneven convex outlines (lakeShore(); they were 40 x 24 m rectangles).
- **The ski jump.** Rolling off the take-off and down the table you met the bank head-on 13 m on, on ice: an ice
  cutwater now stands under the landing hill's end (faces 41 degrees to that line; flowcheck's "INTO A WALL" on the
  table is gone). It narrows the river to 5.3 m of flat at its point (the table's foot opposite is a ramp).
  **Not fixed**: falling short off the landing hill at 14 m/s still lands on the table's up-slope (flowcheck R1,
  "hit 17 at 0,1,-7"; 22 and 30 m/s are fine). A down-slope there needs either a second ramp in the river (leaves a
  4-6 m slot for river traffic) or the hill's crest moved north (a 40 m gap: spoils the jump). Left as it was.
- **Light**: sodium bulkheads on the shaded east faces of the tower, the landing hill and the table; lamps under
  the rig, a flood up the derrick, each snowcat's work lights; the cutwater's beacon. The two bank lamps the cutwater
  covers are gone. Bank spots have cones in the air now (kit cones() had gained `lean`), as do the rig's lamps.
  light2: 9 / 493 spots under target (was 10 / 491): the ones left hug east faces with the camera against the wall.
- **Out of bounds** (src/view/env/tundra.ts): kit `lin()` squares a colour, so the old sky fill was a navy tint and
  the moon a third of what the snowfield's shader used: pines, the lodge and the huts were black cut-outs on a
  saturated blue field. Now the same moon on both, a pale sky fill, a shade fill for the faces players see (the moon
  is behind the lodge and the west hill), lighter timber / stone / hut paint, the east lake as lit ice, and the
  valley's haze thinner (0.42 of the hall's fog, was 0.75).
- Checks: flowcheck {corner 6, pinch 1, air 3, ramp 1} (was corner 6, pinch 1, air 2, ramp 2: the new air one is the
  rig's drill floor, wings only); pickups as before (every ground spot 3 / 3, the south-west power spot 2 / 3 as
  before, the arch wings only); test/hitbox.ts passes with three allowances (snowcat 0.5, sledge 0.45, fuel tank
  0.6: spaces under them no car fits); bots2 120 s x 4 seeds: CPU-only 7.5 s stuck / bot-minute before and after,
  with a stationary human seat 6.1 -> 11.1 (one 30 s pile-up at the station in seed 1, which this pass did not
  touch, and bots nosing the cutwater ~0.7 s / bot-minute).
- Tools: tools/tundrashots.ts has twelve more cameras (30-42: the yard).
- **Flag**: perf was not measured (tools/perf.ts needs the machine alone and a build; eight agents were baking):
  Tundra draws ~26k more triangles than before, still one draw. The far forest band on the mountain rings is the
  shared ring shader's (kit.ts rings(): soft teeth): untouched, it still reads soft against the sharper pines.
  Bots treat the vehicles as walls but sometimes nose into the tanks and the north-east snowcat.
