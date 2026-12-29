# blend (where two grounds meet; Tundra's ice; repeats)

2026-12-29. Pictures, before / after: runs/blend/ (main tree). View only: no sim, collision or surface change.

- **The owner's rule**: only what is LOOSE thins out over what it lies on (snow, frost, clay, grit, moss). Two BUILT things (concrete,
  asphalt, paving, steel, paint) never run into each other: straight line, and a joint, a course or a threshold on it, dirt along it.
- **src/view/seams.ts** makes a 512 x 512 map from the drawn triangles (in the geometry worker): metres to the nearest meeting. Rules
  per arena: data/textures.json `seams` (loose: `o`, `t`, `litter`; built: `edge`). The arena shader (HAS_SEAM, HAS_EDGE) reads it. It
  follows the layout; nothing to bake or regenerate. An arena without `seams` has none of it in its shader.
- **Zero on the map is where the faces meet, and so where the sim's grip changes** (Tundra: snow / ice). The drawn edge wanders to
  either side of it. Wheel spray goes by the triangle, so it changes at zero.
- **One height a place**: of storeys over each other (HIRISE, Downtown) only the nearest meeting is in the map.
- **LOW / MOBILE** (no shadow passes, or LITE): one layer a pixel, a ragged edge instead of a faded one.
- **Ice**: `sheet` lays one picture (layer `icesheet`, 88 x 38 m, mirrored at x 0) over the river, the tile only close up, frost by the
  distance to the snow. tools/ice_tex.py. The lakes' 8 cm sides are drawn as part of their tops (arenaGeo.ts foldLips).
- **`patchSoft`**: how soft the edges of a layer's `blend` patches are. Below 0: square repairs with a tar line (Downtown, Road Kill, HIRISE).
- **Tried and taken out**: asphalt over paving, asphalt over concrete, worn paint at Melee's ramp (hard to hard: the owner's rule);
  joints at Melee's and Road Kill's ramp feet (0.15 to 0.2 ms for a line one hardly sees).
- **Comparing frame times: restart the base tree's dev server after a sync.** A stale one drew Plaza without its sun and looked 0.8 ms faster.
