# mood-tundra

Owner: the TUNDRA lighting agent (mood pass, docs/handoff/lighting-mood.md). Before / after:
runs/mood/tundra/sheet.jpg (pairs, same cameras, the last pair is the 4-player frame).

- 2026-12-23. Light only: collision untouched; new deco is eight yard floods on the end walls. Full GPU bake,
  arena-select loop + poster re-recorded. fal: $0.
- **The mood: a polar night.** Key = a low moon in the west-north-west (30 degrees up, near-neutral white): long soft
  shadows down the arena, a glitter path along the river when you look west. Fill = the aurora in the north (green,
  baked as an area light) plus a dim blue sky, so shade is blue-teal, about a third of the moonlit floor. Warm
  islands = sodium lamps along the river banks, under the bridges, on the barrier runs and round the station (mast
  flood, dome doors, hut windows), and yard floods on both end walls. The light banks are the one harsh white source,
  pooling under the long walls. The river and lakes glow cyan from within.
- **Where things are**: data/lights.json `tundra` (moon, sky, `rects` = aurora, `spots` = banks, lamps by colour,
  `emitMats` 4 = ice); src/view/themes.ts `tundra` (grade, sky, `iceGlow`, `glint`, `lensTint`: three opt-in arena
  shader extras, off for every other arena); src/sim/arenas/tundraDeco.ts (lens tints, `yard` floods);
  src/view/env/tundra.ts (halos, beacons, the mast cone, haze; the moon direction comes from the theme);
  src/view/env/snow.ts (flakes lit per lamp colour, banks read from `spots`).
- **Moon direction lives in three places** that must agree: lights.json `moon.dir`, the theme's `sky.moon.dir` and
  `glint.dir`. A moon lower than ~25 degrees in the west hides behind the mountains and the ski hill.
- Lightmap values are irradiance / pi (see decisions.md): scale a sun by pi / sin(elevation) to hit a floor level.
- tools/tundrashots.ts got `--out=dir` and `--split` (a 4-player frame of CPU drivers, seed 7, 8 s in).
- Checks: light2 10 / 491 spots under target (2%, was 4%); perf 4 players 1080p 200 fps, p90 8.4 ms on a busy machine.
- Left / to flag: the open floor between the pools is still a fairly even moonlit blue from the chase cam (few
  things stand on it to cast shadows, and the floor texture is dark blue-grey: more contrast would need the floor
  material, which this pass may not touch). Six spots against the tower's east face are under the survey's target
  (deliberate moon shade, the tower's windows still read). The bank spots have no cones in the air: the kit's cone
  is a vertical frustum and the banks throw at 45 degrees. The far aurora band is a hard-edged green slab near the
  ridge line (backdrop.ts, shared).
