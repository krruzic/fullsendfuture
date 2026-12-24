# polish-atomic

Owner: the ATOMIC polish agent (docs/handoff/polish-pass.md). Sheet: runs/polish/atomic/sheet.jpg (before | after).

- 2026-12-23 POLISH-ATOMIC. Changed (visual only: no collision prim added or moved; everything new is `deco`, a
  sprite or flush paint):
  - **Textures**: two new sheets (atomic_c: panel, shell, asphalt, gravel; atomic_d: tank, clad, liner, scrub; $0.29,
    styled on atomic_a / _b), eight more layers in the atomic arrays (16 = the arena's limit). The yard wall uses the
    plain `panel` (the old `wall` layer repeated its stencils every 5 m); the cooling towers `shell` (Mat.Canvas),
    the tanks `tank` (Mat.Prop2), the shaft `liner` (Mat.Brick); the floor inside r 27.5 is a steel apron (`zone`).
  - **Shaft** (src/sim/arenas/battle.ts atomicShaft, deco): liner plates, ring beams with a lit strip under each
    (Mat.Glow: they light the bake), corner ribs, a grated gallery at -14 with a handrail, riser pipes, caged ladders,
    doors, trussed braces to the core column. The pool faces up now and the theme's dark ground plane moved from -25
    to -47 (`groundY`): it was hiding the bottom 17 m. src/view/atomicDress.ts adds the coolant's glow (the coolant
    layer, two drifting samples, additive).
  - **Yard wall lamps**: the 36 baked lamps (lights.json rings at r 104) now have fixtures on the wall behind them
    (atomicWallLamps, deco) and coloured lenses (sprites in env/atomic.ts, positions from ATOMIC_LAMPS).
  - **Towers in the arena**: band rings, a ladder, lip lamp housings with red obstruction lights, six uplights on the
    foot kerb (lights.json atomic `spots`, 12 in all), steam.
  - **Paint** (src/view/atomicDress.ts; one canvas atlas in Big Shoulders, multiplied into the baked light, worn):
    hazard band on the apron's edge, CORE + trefoils, ramp thresholds and arrows, numbered pad rings, kicker chevrons,
    keep-clear rings at the towers, COOLANT / DANGER and a stain halo at the spills, lettered spawn bays, SECTOR A-H /
    REACTOR 4 / DANGER stencils on the wall.
  - **Surroundings** (src/view/env/atomic.ts, rewritten): everything solid is textured from the arena's own layers by
    world-space projection over the baked vertex light (yardMaterial; arenaTextures.whenArenaArrays hands the arrays
    over); the ground is one disc whose shader lays out apron / gravel / ring road and spurs with painted lines /
    slabs / scrub with noisy transitions and analytic lamp pools (the old 15 m vertex-colour cells were the red
    blobs). Cooling towers on leg rings with stiffening rings, lip, mid-height lamps and floods (they read now: the
    fog was eating them, density x0.32); turbine hall with plinth, cladding, glazed bays between piers, roller doors,
    clerestory, vents, an office annexe; dome with buttresses and a hatch; tank farm in a bund; switchyard
    transformers with radiators, bushings, lattice gantries and droppers; lattice pylons with insulators; fence with
    mesh, outriggers and a gate with barriers; lamp posts with heads; every yard light has a pole. 10 draws (was 9).
  - Perf (tools/perf.ts atomic, 4 players 1080p): 403 fps, p90 3.5 ms; surroundings +0.12 ms a frame (was +0.13).
    Phones (`lite`): one ground sample instead of two, 32-segment towers, fewer legs / puffs.
  - Left alone: the wall coping's yellow hazard plate (reads as intended from inside); the 8 baked white lamps at
    r 30, y 16 over the rim still have no fixture (a mast there would stand in the glide paths: wants a decision);
    the weapon beacons; the sky. The yard wall's foot strip blooms hard at close range (the existing look).
  - tools/atomicshots.ts: named free-camera stills of the arena (runs/polish/atomic/<tag>/).
  - tools/fal.ts looks for `../grudge/.env` from its own tree, which a worktree doesn't have: pass FAL_KEY in the
    environment there.
