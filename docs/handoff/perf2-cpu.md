# Performance pass round 2, lane CPU

Brief: docs/handoff/perf-pass.md "Round 2". Worktree `perf2-cpu`.

## To the other lanes (read this)

- **SHADE / CULL, renderer.ts**: `Renderer.render` calls `syncMatrices(scene)` once a frame (world matrices, only what
  moved; src/view/submit.ts) and three's own per-view update is off (`scene.matrixWorldAutoUpdate = false`): whatever you
  move between two views needs `syncMatrices(it)` (the sky does that). `scene.onBeforeRender` is taken: it calls each
  scene child's `userData.beforeView(cam, viewIndex)`.
- **SHADE / CULL, arenaView.ts**: the arena material has `userData.live`, the uniforms written in place while a battle
  runs; all others are sent only when their `.value` is replaced. A new uniform that changes in place must be named there.
- **LOOK / SHADE, the final pass**: the WebGL HUD does not need a hook in renderer.ts. It draws into its own transparent
  canvas over the game's (as the 2D one did), so it is outside the grade and the tone mapping by construction and stays at
  native resolution at any render scale.
- **Material order is draw order**: three.js sorts opaque draws by material id (creation order), and where two parts meet
  at the same depth the later one shows. Sharing or creating materials earlier flips such pixels (found with the cowls).
- My servers: 5391 (master before a batch), 5392 (my branch). Early on I took 5292, LOAD's port: LOAD reran what it hit.
- **LOAD, for your shader warm-up** (`Game.warm()`): what compiles in the middle of a battle now, 45-70 ms each on the main
  thread, 3-6 times in the first 15 s (measured on master before and after my batch): trails and sprites (first burst),
  `round` (projectiles), `carwing`, the debris' Lambert, the boom's balls, shield and cloak shells, the sonic's field,
  `landmine` and its ring. **All their materials exist when the match is built**, so one compile pass over the scene
  (hidden objects included, with the game's half-float target bound: the target's colour space is in the program key) gets
  them all.
- **LOAD, the debris colormap**: still four requests a load (four GLBs name the same 12 KB `Textures/colormap.png`, each
  GLTFLoader asks for it). Not touched here because your `images.ts` is rewriting image loading; one shared texture for the
  four in fx.ts, or one cache by URL in yours, does it.

## Result (batch 1, merged 2026-12-24 as 0dfbc42)

Before = master dbf139b, after = 0dfbc42, served builds, `tools/abperf.ts`: the two builds alternate in windows of 0.8-1.5 s
on the same machine, several page loads each. Sequential `tools/perf.ts` runs were thrown away: other agents' bakes made the
same build 1.5x slower from one run to the next. A/A control at x4: 5% over three arenas, up to 15% on one.

**The weak profile's frame is a quarter shorter; the desktop's frame did not change** (it waits for the GPU: SHADE, CULL).
Not 2x: the main thread's work is down to 0.75 of what it was.

| profile (frozen frame, nine arenas) | frame | main thread |
| ----------------------------------- | ----- | ----------- |
| 4 players 1080p, CPU x1             | +0.4% | +4.6% (time blocked on the GPU moves into the draw calls) |
| 4 players 1080p, CPU x4             | -25%  | -25%        |
| same, render scale 0.5              | -26%  | -27%        |
| phone preset, 1 player + 3 CPU cars, CPU x4 | -28% | -30% |

Main thread, CPU x4, ms a frame, mean of the nine arenas: 3D submission 7.76 -> 6.14, HUD 1.25 -> 0.68, input 0.30 -> 0.10,
bloom + grade 0.29 -> 0.28, the rest without the sim 0.44 -> 0.33; together 10.05 -> 7.52.

Running battles (`--live`; sim and bots included), frame ms before -> after:

| arena    | x1 p50     | x1 p90     | x1 max   | x4 p50       | x4 p90       | x4 max     | x4 half scale p50 / p90      | phone main ms |
| -------- | ---------- | ---------- | -------- | ------------ | ------------ | ---------- | ---------------------------- | ------------- |
| stadium  | 2.7 -> 2.7 | 3.5 -> 3.7 | 34 -> 52 | 13.0 -> 9.7  | 17.0 -> 13.0 | 34 -> 35   | 13.0 -> 9.7 / 16.3 -> 13.3   | 6.83 -> 6.36  |
| melee    | 2.4 -> 2.4 | 3.1 -> 3.1 | 51 -> 69 | 13.8 -> 10.0 | 18.0 -> 12.7 | 65 -> 61   | 13.3 -> 10.3 / 15.9 -> 13.2  | 7.13 -> 6.22  |
| tundra   | 2.6 -> 2.6 | 3.6 -> 3.5 | 52 -> 86 | 11.3 -> 8.3  | 14.1 -> 11.1 | 34 -> 29   | 11.5 -> 8.3 / 15.7 -> 11.3   | 6.16 -> 5.63  |
| atomic   | 2.1 -> 2.1 | 2.8 -> 2.8 | 35 -> 52 | 12.7 -> 9.7  | 15.8 -> 13.0 | 66 -> 61   | 12.4 -> 9.2 / 17.6 -> 12.9   | 7.00 -> 6.15  |
| downtown | 3.3 -> 3.3 | 4.4 -> 4.6 | 10 -> 14 | 12.6 -> 9.3  | 16.4 -> 12.3 | 35 -> 34   | 13.7 -> 10.0 / 17.7 -> 13.4  | 6.94 -> 6.21  |
| plaza    | 2.9 -> 2.9 | 3.8 -> 4.0 | 17 -> 16 | 13.0 -> 9.5  | 17.6 -> 12.2 | 36 -> 27   | 12.2 -> 9.3 / 15.3 -> 12.5   | 6.66 -> 6.12  |
| roadkill | 2.7 -> 2.8 | 3.5 -> 3.4 | 69 -> 103 | 12.5 -> 8.4 | 16.4 -> 11.8 | 118 -> 111 | 12.0 -> 9.1 / 17.5 -> 13.5   | 7.30 -> 6.97  |
| dungeon  | 2.6 -> 2.6 | 3.2 -> 3.8 | 35 -> 70 | 11.8 -> 7.8  | 15.0 -> 10.2 | 35 -> 23   | 11.5 -> 8.0 / 14.3 -> 10.3   | 6.54 -> 5.71  |
| hirise   | 3.3 -> 3.3 | 4.3 -> 4.4 | 34 -> 52 | 15.4 -> 10.6 | 27.8 -> 13.3 | 35 -> 35   | 14.6 -> 10.5 / 19.7 -> 13.2  | 7.16 -> 6.39  |

(Phone frame times are left out: the preset paces itself to 60 Hz, before and after hold it. Its main-thread ms fall by 10%
in a running battle against 30% on the frozen frame, where no sim runs.)

- **The x1 max got worse, by 17-35 ms, reproducibly.** The long frames are shader compiles at an effect's first use, the same
  ones as before (45-70 ms, now 63-104). Not the HUD (`&hud2d` is the same). My guess, not verified: the main thread now runs
  further ahead of the GPU with vsync off, so waiting for the compiler drains a longer queue. Not measured with vsync on.
  LOAD's warm-up removes the compiles; measure the max again after it.

## What each change gave

| change | measured |
| ------ | -------- |
| world matrices once a frame, arena uniforms once, wheels instanced (~50 draws) | main thread at scale 0.25 x1: stadium -21%, hirise -10%, downtown -10%; x4 -8% |
| HUD in WebGL | HUD ms -45% (x4 1.33 -> 0.80, x1 0.32 -> 0.18), frame -11% at x4 (its canvas's raster too) |
| nav fields by buckets | a field 0.50 -> 0.34 ms (stadium), -30..44%; simhash identical |
| keyboard halves off when nobody plays on keys | input section x4 0.30 -> 0.10 ms, phone 0.29 -> 0.15 |
| shared cowl material, dead effect systems hidden, one node per wheel | not measured alone |

Proof: pixdiff of the branch against master dbf139b with the 2D HUD, 63 of 63 pictures bit-identical; the HUD by
tools/hudcmp.ts (its header says what differs on purpose); simhash identical; `pnpm check --release`; `pnpm online` on three
stages with 1700-1900 hash checks each in the rematch; `mobile.ts flow` on pixel7. Input latency, key down to the tick that uses it, 60
presses twice: mean 8.2 / 7.8 ms before, 8.1 / 7.9 after.

## Dropped, and why

- **CPU drivers on a worker.** The unexplained HIRISE difference was the tool's noise (base against base had it too). But the
  same commands on a frame's second tick need the main thread to think for that tick, so every bot's state and the nav
  grid's shared cache and budget would have to come back every tick. Bots are 3% of the x4 frame, at most ~2% would be
  saved, for a second core running the battle again. The state-shipping version was estimated, not built.
- **Merging the blob shadows** (and Stadium's flood shadows): three.js sorts them between floor decals and skid marks.
- **Skipping the input poll when nothing is held**: a gain only where nobody plays, i.e. in the benchmark.
- **Uniform buffers, pooled uniform garbage**: GC is 0.3% of the x4 frame.

## Left

- 3D submission is still ~80% of the x4 main thread: about 50 draws a view, most of them the surroundings (CULL).
- The roof weapons (2-3 draws a car) and the pickups' models could go through one multi-draw.
- No real phone was used.
