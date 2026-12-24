# polish-tundra

Owner: the TUNDRA polish agent (polish pass, docs/handoff/polish-pass.md). Before / after: runs/polish/tundra/sheet.jpg.

- 2026-12-23. Visual only: collision triangles unchanged (5318), spawns / pickups untouched; flowcheck, hitbox and
  pickups read as before. Full GPU bake, arena-select loop + poster re-recorded. fal: $0.14 (one sheet).
- **Lying snow in the arena shader** (arenaView.ts `uSnow`, data/textures.json `snow`; off unless an arena sets it):
  drifts against whatever stands on the ground (noisy line, per face from its true foot: `aEdge.z`), rime creeping
  down from tops, snow feathered over the edges of ice and blown in streaks across it, the lakes' 8 cm ice lip buried.
  The river depth (-3) is written into the shader's ground test: another arena with sunk floors needs a uniform.
- **Light banks** (src/view/env/tundraBanks.ts, was a canvas grid on a floating plane in props.ts): troffer cells
  drawn by a shader (rim, diffuser, two tubes, louvres, uneven, a few dim / dead, frost in the corners, averaged with
  distance) in a steel frame that stands on the wall (stub columns, sill, mullions on the 15 m ribs, purlins, back
  legs, braces). Same place as data/lights.json's grids.
- **Fittings for every lamp** (src/sim/arenas/tundraDeco.ts, deco): bank floods and bulkheads, soffit lights under
  the bridges and the ice arch, beacons on the barrier runs, floods on the station mast. lights.json: the under-slab
  lamps moved up to their soffits, the basin end-wall lamps 0.6 m further off the wall (it was blown out), the four
  lamps that hung in the air behind the barriers now sit on the barriers, one new mast flood for the station. The new
  `lamp` layer glows on screen but not in the bake (`bakeGlow: 0` in textures.json, read by tools/bake.ts): its
  light is already the lamp.
- **New textures** (runs/gen/tundra_c.png, one Nano Banana 3 sheet): `boughs` (the arena's pines: five drooping
  skirts over the old collision trunk, were corrugated-steel cones), `glacier` (spire and arch sides; the lake ice
  stays on tops), `domeskin` (the station domes), `cladding` (the container huts, were near-black). `lamp` is made in
  PIL (a ribbed lens). Only the new sheet was cut (the snippet is in decisions.md), then `textures.py --pack tundra`.
- Also: icicles under the bank copings, bridge edges and the arch; dome airlocks, vents, mast collars / dish /
  beacon, hut doors and windows; the judges' booth is a panelled cabin (was an ice-textured block); the basin end
  walls are concrete like the banks (were a doubled red / white band); barrier paint lighter; `ramp` layer stochastic.
- **Surroundings** (src/view/env/tundra.ts): the snowfields have their own shader (dunes and ridges shading the moon
  side, rock strata on steep faces, crust, the piste; three noise-texture fetches), pines are three-tier with snow
  and no longer black, the lake reads as moonlit ice. Cost shown vs hidden (env3shots, 4 views): +0.24 ms (was
  +0.52; 1000 trees, 600 on phones). tools/perf.ts tundra, 4 players 1080p: p50 2.9 ms, p90 4.5 ms.
- Left: the three area lights over the centre line (lights.json grid 2) still have no visible source (nothing may
  hang over the play space); the far forest band on the mountain rings is the shared ring shader's; the lodge and
  lake only show from the tower / in the air; no hero prop was generated (anything new inside the walls would need
  collision, and outside them it is hidden by the 10 m wall).
- tools/tundrashots.ts <tag> [names] [--cam=...]: 28 review cameras at chase height into runs/polish/tundra/<tag>/.
