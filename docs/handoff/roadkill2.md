# roadkill2 (Road Kill's walls, piers and decks: no stretch like another)

2026-12-29. Pictures, day and night: runs/roadkill2/ (main tree). View only: no sim or collision change; one full bake.

- **The rule: a tile has no mark in it.** The old concrete had its rust runs and streaks in the picture, so they came round every 4 m.
  tools/roadkill_wall.py makes the five concretes EVEN (board-marked wall, its weathered state, cast pier, precast girder, soffit) and
  every mark is drawn once, on top. Don't put a stain back into a layer. (tools/kit_tex.py would write the old ones over them: don't run
  it for roadkill's girder, wallc, pier, soffit.) Then `python3 tools/textures.py --pack roadkill`.
- **Broad weathering: the arena shader, `HAS_AGE`** (src/view/arenaView.ts; layers with an `age` in data/textures.json: 1 cast in bays and
  lifts, 2 smooth, 3 brick; the arena's `age`: decks, lanes, joints). By world position: a tone a bay and a lift, tie holes, runs,
  damp and salts at the foot, soot over the lanes, leaks at the piers' joints. Other arenas have none of it in their shader.
  The bays are counted from the buttresses (every 6 m from each ramp's own foot): move a ramp and the shift there moves too.
- **Single marks: src/view/roadkillWalls.ts**, one draw, multiplied into the lit wall. Placed by the layout, seeded. Runs, stains, scrapes,
  roller patches and chevrons are worked out in the shader from their own seed; graffiti, posters, spalls, stencils come from
  public/textures/roadkill_wall.webp (rects: data/roadkillwall.json). `LOOKS` is one entry a pier: edit a line to change one.
  A colour is written over the wall's own mean (BASE, RIM), so paint on another surface needs that one's mean. On brick only runs: its
  windows and shutters are lighter than the brick and a poster there burns out.
- **Structure: `structureDetail()`** in src/sim/arenas/roadkillDress.ts (deco: baked, no collision): bearing plates, pipes, conduit to the
  lamps, cover plates, bird spikes. `PIPES` and `PLATES` are read by the stains too. A change there needs a bake.
- **Cost** (perfab, four views at twice the resolution, HIGH): +0.27 ms of 10.6, nearly all the arena shader; the marks 0.05. `propWear` on the
  containers cost another 0.3 and was left out: they got more colours instead. LOW / MOBILE: half the runs, no scrapes, cracks or
  tie holes; uniforms as before (170 fragment, 198 vertex).
- A tint in textures.json is made linear twice (arenaTextures.ts fill): "#9a94a0" draws far darker and more purple than it looks. The
  perimeter wall was that; it is a neutral grey now.
