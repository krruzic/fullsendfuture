# quality2-roadkill

Owner: the Road Kill agent of quality pass 2 (docs/handoff/quality-pass-2.md). Before / after:
runs/quality2/roadkill/sheet.jpg (main tree). Review stills: `tools/rkshots.ts <tag> [name:x,y,z,ax,ay,az,fov ...]`.

- 2026-12-23. No collision, spawn or pickup change (the sim is the same: online builds still match). fal: $0.14
  (one texture sheet, "quality2-roadkill:").
- **Judged good, left alone**: the layout (see below), the gas station, tanker, pumps, wrecks, containers, jersey
  runs, warehouse facades, the yard asphalt and its decals, the ground paint on the lots, the sky's structure, the
  sun shafts and lamp cones, the freeway decks and their traffic, the pickups.
- **Layout: judged, not changed.** Top-down and from every spawn each quadrant has a block, a container stack or the
  depot's scatter, wrecks and barrier runs; the open strips left are the roads the overpass ramps need (38 m below
  each ramp foot); sightline p50 is 50 m, the same as Stadium / Plaza (docs/arenas.md). Nothing clearly needed a
  piece, so the flyover / viaduct / gap lines are exactly as they were.
- **Found broken**:
  - Thin pieces were never baked: a chart narrower than a lightmap texel lay beside the texel centre, got no sample
    and drew black (the crane's lattice, the scaffold's tubes, lamp posts' arms: the "still kit primitives" look).
    `layoutLightmap(..., thin)` stretches such a chart over one whole texel; opt-in per arena
    (`THIN_CHARTS` in src/view/lightmapUV.ts: only Road Kill, so no other bake goes stale). The crane is yellow
    lattice and the scaffold galvanised tube now, as the props pass built them. **Other arenas with lattices
    (HIRISE's lift mast, Stadium's towers if baked) would gain from the flag: add the name and rebake.**
  - src/view/env/roadkill.ts linearised its colours twice (kit.ts `lin` is for sRGB hex going into a THREE.Color;
    the Builder wants linear): everything outside the walls was near black and red, and the levels had been
    cranked x4-9 to compensate. It has its own `hex()` now and sane levels. **The other env files use `lin` the
    same way** (not touched: their looks are tuned around it).
  - The kit's roof water tank was one lathe in the tyre material: black. Road Kill's blocks use `roofTank()`
    (src/sim/arenas/roadkillDress.ts: a hooped steel drum on a braced stand). Downtown's tanks are that agent's.
- **Light** (data/lights.json, themes.ts): sun 40 -> 25 and paler (#ffd0a0), sky fill 1.15 -> 2.2 and bluer
  (#6478cc): texels at the bake's ceiling 13.3 % -> ~2.5 %, the mean baked colour went from 4.3 : 2.1 : 1 (r : g : b)
  to 1.7 : 1.2 : 1. Lamp colours by place instead of one sodium everywhere: sodium under the viaduct and on the
  street posts and the east / west walls, mint-white tubes under the flyover and in the alley, cool white in the
  depot, on the south wall and the south-east fronts, warm white on the north side, white work lights on the site
  and catwalk, the station as it was. Every lens is drawn in its lamp's colour (`lensTint`). Fog and haze violet
  rather than brown. `tools/light2.ts`: 14 of 835 spots under target (was 16), median 92.
- **Flares light the arena**: themes.ts `flare` (direction, colour, power): a flickering unshadowed term in the
  arena shader on what faces the refinery (opt-in, zero elsewhere). Subtle by design (power 0.3).
- **Surfaces**: lane paint is out of the textures. Decks are jointless sealed concrete in 6 m pours (`deck`, `pave`);
  ramps are fresh asphalt (`shared/patch`); the lane and edge lines are drawn by src/view/roadkillDress.ts `line()`
  on the paint layer (worn, following the ramps' slope). Perimeter / ramp walls are two jointless concrete states
  (`panel` clean, `panelb` stained, blended in patches; 4 x 3.5 m panel joints by `pave`; the blend keeps the
  streaks vertical on grained sheets). Roofs are the roofing-felt layer, not the decks' concrete. Removed layers:
  lanes, edgeline, wall.
- **Ground dressing**: wall-foot dirt is deeper and about twice as strong; the manhole cover is in (a new one, no
  marks: 16 along the ring road and cross streets) and a steel utility hatch (station tank fills, warehouse doors).
  `tools/roadkill_tex.py` builds both into roadkill_dress.webp (now 2048 x 1024) from runs/gen/roadkill_q2.png.
- **Out of bounds** (src/view/env/roadkill.ts): the arena wall's outer face (it was unlit black in the orbit:
  precast face, buttresses, plinth, wall lamps), a service road round it, container yards with lamp masts between
  the wall and the freeways, the pole billboards' backs (walers, stiffeners, catwalk with rail, braces, ladder,
  lamp arms over the face), ground / sheds / tanks / columns at the right levels, cooler haze.
- Checks: 4 players 1080p 60 fps (frame p90 16.7 ms; 825k triangles, was 782k); phone path (`--mobile`) looked at.
- **Flag**: the wall cap strip and the cove at the wall foot are still the brightest things on sunlit walls; the
  outside wall and the yard boxes are flat-shaded (fine at orbit distance, plain if a camera ever goes close); the
  viaduct's west / east ramp tops are the darkest drivable spots (fresh asphalt in shade, 5 of the 14).
