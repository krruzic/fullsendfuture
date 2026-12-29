# parkedcars (the ordinary cars that stand about)

2026-12-28. Owner: "Why do they look so bad? Can we make them look proper." Pictures: runs/parkedcars/ (main tree).

- **Why they looked like that**: always did. HIRISE's saloon and SUV (5039b22) were white 900-triangle meshes with one small, scrambled picture; the arena shader multiplied all of it, windows, lamps
  and tyres too, by one tint, at 0.4 of its brightness and with no gloss. Plaza got them in b2281d6, Road Kill in its polish. Nothing had regressed: the texture still loaded.
- **Now**: `python3 tools/parkedcars.py [--look]` builds six bodies (saloon, hatchback, pickup, estate, SUV, van; near ~4300 triangles, far ~1050) and one atlas from a table of measures: no Blender, no
  spend. Outputs: public/models/arena/parked.{webp,bin}, parked_lo.webp (MOBILE). The atlas says what a spot is made of (paint, glass, lamp, second colour, rubber to chrome), the shader has the colours.
- **src/view/parkedAt.ts**: which prims they are (tags "parked car", "crashed car" that are not the shared props'), and each one's body, paint (12, taxi yellow beside), dirt, wheels (4), plate (8), what is on it.
- **src/view/parkedCars.ts**: instanced per view, near and far (edgeMarks.ts `Batch`), a MeshStandardMaterial under gfx/lit.ts; the light map's light at nose and tail; `casters`: one plain mesh for the still
  shadow map and the depth pass.
- **The arena's own meshes of them are still there**, only not drawn (arenaGeo.ts `isParked`): they hold their charts and the arena's hash, so no bake, no sim change, no desync. The light map's shade under
  them is the old body's, which is the same size.
- **Collision is the old hulls.** `hull` in the table: S = the saloon's (4.5 x 1.42 m), V = the SUV's (4.4 x 1.74 m). Fit a new body to one of them. Farthest off: the hatchback's back window stands some 0.2 m
  over the saloon's boot, the estate's roof is 0.2 m under the SUV's.
- HIRISE's cars with their lights left on (its `head` lights) have lit lamps; one in five others has sidelights from dusk.
- Looked at and left: burnt-out wrecks (Stadium, Plaza, Road Kill), Road Kill's tanker, HIRISE's covered cars, Melee's service vehicles: all have materials by part. Downtown has none inside the walls.
- Not checked: a phone, an integrated GPU.
