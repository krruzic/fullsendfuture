# tundra2 (Tundra inside its walls: walls, structures, snow, cost)

2026-12-29. Pictures: runs/tundra2/ (main tree; sheet-day.jpg, sheet-night.jpg: before, after). View only: the collision triangles are
the same to the millimetre (compared by hash before and after). fal: $0.41 ("tundra2:" rows).

- **Walls**: src/sim/arenas/tundraWalls.ts: NORTH, SOUTH, WEST, EAST list every bay by hand (module, hut, stores, power, snowWall,
  bare). Change a bay there, then `tools/tundralamps.ts` (the lamps come from the bays) and bake.
- **Structures**: tundraDress.ts: tower, portals, buttresses, ramp store, booth stand, girders, rig, wires.
- **Pictures on boxes**: Prim box `pic` (what of its layer each side shows, in the layer's metres) and `flush` (no back face). Layers
  `fit` (3 x 3 doors, shutters, vents) and `signs` (6 x 6, drawn by tools/tundra_tex.py).
- **Snow**: one layer, `snow`, and a map (textures.json `groundMap`, arenaView.ts HAS_GROUND): r packed, g and b the slope. It took the
  place of the stochastic floor layer, its patches and the snow-over-snow seam.
- **Seams**: `seams.baked`: the noise is worked out once in the worker (seams.ts bakeSeams), one read a pixel (HAS_BAKED).
- **Every arena**: the mirror is not read past roughness 0.68, where it showed nothing.
- **Glitter**: crystals on a world grid within 17 m, a few pixels each; the moon's streak goes by the roughness at that distance.
- **Cost**, tools/perfab.ts, 4 players HIGH, GPU ms a frame, master > this: 1080p 6.98 > 6.75 and 7.39 > 7.13 (two runs), at double scale
  12.74 > 12.19. The arena's own draws: 3.22 > 3.00, 3.42 > 3.18, 5.70 > 5.19. Both views faster in every run; other agents were on the
  machine. Drawn triangles 73,362 > 90,181 (in those numbers). Uniforms LOW / MOBILE: 116 fragment, 198 vertex; 15 samplers of 16.
- **Left**: a faint wedge in the lamp light where the west bowl's ground meets the field (light map charts, there before); wires throw
  broken shadows; download +2.27 MB (the snow's map) and +0.95 MB (the arrays).
