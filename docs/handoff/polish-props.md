# Props pass: every arena's set pieces (polish-pass.md, "Queued" item 1)

- 2026-12-23 POLISH-PROPS. The kit-primitive props are generated models now, or dressed kit pieces where a model
  would be wrong (lattices). One shared set, `src/sim/arenas/models/props.ts` + `public/models/arena/props.webp`
  (4096 x 2048; `props_lo.webp` at half size on phones / `?envlite`), drawn by any arena beside its own model atlas
  (arenaView.ts: `tProps`, aTuv z = 3; brightness `propGain` in data/textures.json, default the arena's modelGain).
  Pipeline: `tools/props.ts grey|concept|mesh <prop>` (greybox at the collision's size -> NB3 -> Tripo) ->
  `blender -b --python tools/blender/props_build.py [-- --profile]` (--profile prints each model's size by height:
  what the collision below was fitted to). Prim "mesh" takes `scale` and `tilt` now (src/sim/arena.ts).
  Review stills: `tools/propshots.ts <tag> [arena]`, `tools/propshots.ts sheet before after` (the sheet in
  runs/polish/props/sheet.jpg).
- The models (props.ts in src/sim/arenas): `crashedCar(kind, roll)` burnt-out saloon / estate (WRECK, WRECK2),
  `tyreStack` / `tyreWall` (TYRES, scaled per stack), `container(tint, len, tilt)` (CONTAINER, off-white, painted by
  the tint; doors and locking bars at +z), `jersey(path, k, tint)` (BARRIER: 3 m precast segments butted along the
  path; `kerb = true` keeps the plain sweep), `planter()` (PLANTER x2), `fountain(r)` (FOUNTAIN), HIRISE's
  `coveredCar` (COVERED); kit pieces rebuilt: `scaffold()` (tubes on base plates, couplers, steel deck boards, toe
  boards, hoarding, a ladder), `towerCrane(h, len)` (lattice mast, cab, jib, counterweights, hook).
- Per arena, what changed and what it collides as:
  - **Stadium**: the four wreck piles (a burnt saloon / estate, the second on its roof across the first), tyre
    stacks, both tyre walls, all eight jersey runs. Collision: wrecks = the model's own convex hulls (body + cabin,
    the estate's bonnet a third); tyres and jerseys as before (cylinder, rounded slab, the sweep).
  - **Tundra**: the station's two containers, the red / white barrier runs (tinted barrier segments). Collision
    unchanged (box, sweep).
  - **Atomic**: nothing (its tanks, towers and pipes are textured kit pieces; no prop was a bare primitive).
  - **Downtown**: the wreck in the square (burnt estate, its hulls). Statue, trees, planters were pass one's.
  - **Plaza**: the lots are parked saloons (HIRISE's car, its own hulls, not the old boxes) with a burnt wreck every
    third bay and wherever one lies on its roof; the fountain (model; collision a lathe fitted inside the model's
    profile: the basin is a solid stepped disc now, 0.8 m, it was a hollow rim); the six planters (granite troughs
    with shrubs; collision the trough 0.9 m + the bed of planting to 1.1 m, was a 1 m glowing slab); the dock's
    containers.
  - **Road Kill**: wrecks (burnt shells for the rolled ones and every third, the rest abandoned saloon / SUV; all on
    their own hulls), every container, jersey runs (the orange site run too), the scaffold (dressed; collision as
    before), the crane (was a concrete column + truss: `towerCrane`, collision a 1.6 m square mast on a 2.6 m foot,
    was a r 0.8 column on its plinth).
  - **Dungeon**: nothing (stone kit pieces with the vault's textures; its kerbs stay stone sweeps: `jersey(..., true)`).
  - **Melee**: every container, the three leaning ones included (`container(tint, 12.2, [tilt, 0])`). Crates and
    tanks were textured in pass one.
  - **HIRISE**: the covered cars are a car under a dust cover (collision: the two blocks it was built on, corners
    cut as the cover rounds them).
- Checks: test/hitbox.ts passes with two new allowances (crashed car 0.4: window openings and the gap under the
  sills, closed by the hulls; crane 0.5: a lattice); tools/hitbox.ts: Plaza / Road Kill wrecks were over 0.30 on
  boxes drawn as another car, containers 0.20, planters 0.20, fountain < 0.20, covered car 0.15. flowcheck on the
  seven changed arenas against master: same issues, Plaza loses a wall stop, Road Kill's 20 m/s trap cells 106 -> 0.
- Cost in triangles (drawn): Stadium 24k -> 60k, Plaza 31k -> 65k, Road Kill 44k -> 72k, Melee +6k, Tundra +5k
  (still one draw; HIRISE is 81k). If a phone needs it back: the planter (2200 tris x 12: its shrubs don't decimate
  below ~1100) and the barrier (260 x ~80 on Stadium) are the ones to thin.
- Left: no lettering on the containers (the model has a hazard plate only); the crane and scaffold are dark steel
  under Road Kill's light (the lighting pass may want a lamp on them); Tundra's hut doors / windows (tundraDeco) sit
  on the container model's corrugation; rubble / drum / pallet props were not needed anywhere (no arena has them).
- fal: $4.34 of the $8 (eight concept sheets, eight meshes; SPEND.md "polish-props:").
- 2026-12-23 Melee's containers only (owner: "way too bright, it looks like a kid's toy"): MELEE_TINTS are used-box
  colours (oxide red, navy, faded orange, dark green, grey, rust brown); Melee's `propGain` 1 with `propWear` 1 in
  data/textures.json: a wear term in the arena shader for the shared props (rust blooms, chalky fade, grime at each
  box's foot, tops scuffed to bare steel with tyre streaks: the ramp). `propWear` is 0 on every other map (their
  containers are untouched). No lettering yet (it needs the model's texture, which the other maps share). Lightmap
  unchanged (tints only).
