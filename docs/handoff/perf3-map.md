# Perf 3: where a frame goes on the owner's test machine

Measured 2026-12-28 on master 79c58c3 with `tools/perf3400.ts` (docs/perf-rig.md: how to run it). Ryzen 5 3400G, Vega 11,
four CPU cars in four views, 1920x1080. **owner** = video HIGH, reflections off, ambient occlusion HIGH, shadows LOW.

**Goal: +20% frame rate at the owner's settings, same rendered size, same picture.** The mean frame has to go from 16.5 to
13.8 ms.

## In short

- **The GPU is the limit in all nine arenas, and the main thread is close behind it.** GPU 13.9 to 17.0 ms a frame; the main
  thread alone 11.1 to 13.7. At +20% the two meet in Atomic, Plaza and HIRISE: GPU work alone gets most of the way, but there
  is no room left after it unless the main thread gives up 1.5 ms or more too.
- **The owner is looking at 1200x676, not 1920x1080.** HIGH paces its scale by the GPU's time and sits at its floor, 0.625,
  nearly all the time, in every arena, at stock HIGH too. The rig pins it there.
- Multisampling's share of a frame is 17%, shadows' 17%, ambient occlusion's 10%, the day's 6% (each switched off, below).
- Garbage collection does not matter (0.8 ms every 9 frames, never over 1.3).

## Baseline, owner's settings

| arena    | fps, no vsync | ms    | GPU ms mean / p50 / p95 / p99 | main thread's limit ms | = fps | vsync: late refreshes | p99 / worst ms |
| -------- | ------------- | ----- | ----------------------------- | ---------------------- | ----- | --------------------- | -------------- |
| stadium  | 60.8          | 16.45 | 15.3 / 14.8 / 18.8 / 22.6     | 11.5                   | 87    | 3.2%                  | 33 / 66        |
| melee    | 54.9          | 18.22 | 17.0 / 16.9 / 19.6 / 21.2     | 13.7                   | 73    | 11.6%                 | 33 / 38        |
| tundra   | 58.9          | 16.99 | 15.9 / 15.7 / 18.2 / 20.2     | 12.9                   | 78    | 5.5%                  | 33 / 50        |
| atomic   | 66.4          | 15.07 | 13.9 / 13.5 / 17.5 / 21.5     | 12.2                   | 82    | 1.6%                  | 33 / 42        |
| downtown | 56.8          | 17.59 | 16.3 / 15.9 / 19.5 / 21.3     | 13.2                   | 76    | 6.8%                  | 33 / 44        |
| plaza    | 64.3          | 15.54 | 14.4 / 14.2 / 16.4 / 17.2     | 12.3                   | 81    | 0.9%                  | 20 / 34        |
| roadkill | 61.4          | 16.30 | 15.1 / 14.9 / 18.1 / 20.1     | 12.8                   | 78    | 3.4%                  | 33 / 41        |
| dungeon  | 63.6          | 15.73 | 15.5 / 15.4 / 18.4 / 19.4     | 11.1                   | 90    | 3.2%                  | 33 / 38        |
| hirise   | 59.2          | 16.89 | 15.6 / 15.3 / 18.8 / 21.3     | 13.6                   | 73    | 5.2%                  | 33 / 81        |

"Main thread's limit" is the frame at `--over=0.15` (288x162). It still holds some waiting, so it is an upper bound.
Stock HIGH (Plaza / Melee / HIRISE): 50.5 / 45.1 / 48.7 fps; 22 / 34 / 28% of refreshes late.

**Noise floor**: the same build against itself, nine arenas, two pairs: -0.1% +-0.2 over all; single arenas within 0.4%,
HIRISE 1.0%. So 0.5% shows over nine arenas, about 1% on one, 2% on HIRISE.

## The GPU's side (ms a frame, all four views, mean of nine arenas)

| pass                                                        | owner  | what moves it                                                 |
| ----------------------------------------------------------- | ------ | ------------------------------------------------------------- |
| arena, colour                                               | 5.1    | 4.2 Stadium and Atomic, 6.7 Dungeon                           |
| cars                                                        | 2.1    | 203 k triangles; the same in every arena                      |
| props and surroundings, solid                               | 1.2    | 0.8 Atomic, 1.9 HIRISE and Downtown; none in the Dungeon      |
| props, see-through (air, shafts, crowd)                     | 0.8    | **2.1 Melee**, 1.3 Stadium, 0.4 Downtown                      |
| effects                                                     | 0.9    | 0.6 to 1.2                                                    |
| arena, depth first                                          | 0.6    |                                                               |
| _the views' own drawing, together_                          | _10.9_ | 9.6 Atomic, 12.4 Melee; within 0.7 ms between views           |
| resolve (4 samples to 1, colour and depth)                  | 1.0    | fixed                                                         |
| post: grade 0.62, edge 0.35, out 0.32, bloom 0.25           | 1.5    | fixed                                                         |
| depth + normal before AO                                    | 0.7    | 475 k triangles, much of the arena and dressing a second time |
| AO 0.35 + its blur 0.15                                     | 0.5    | fixed                                                         |
| day: clouds 0.44, light map strips 0.11, still shadows 0.19 | 0.7    | none in the Dungeon                                           |
| clears (`render.other`)                                     | 0.34   | fixed: four scissored clears of the multisampled target       |
| moving shadows                                              | 0.33   | the Dungeon adds 0.38 for headlight maps                      |
| probes                                                      | 0.23   | **8 ms in one frame**, little in the others                   |
| HUD                                                         | 0.08   |                                                               |

These add up to 15.7 to 18.2 where one query round the frame says 13.9 to 17.0. The frame is 0.3 to 1.2 ms longer than that
query: the browser putting the game, the HUD and the page together. About 5 ms of the GPU's frame does not depend on
what is on screen.

What a whole feature costs, by switching it off (`--eval`; Plaza, Melee, HIRISE; faster by):

| off                                  | gain        | note                                                                                    |
| ------------------------------------ | ----------- | --------------------------------------------------------------------------------------- |
| multisampling (FAST instead of FULL) | 17.4% +-1.5 | Melee 21%: see-through layers blend four samples                                        |
| shadows                              | 17.4% +-0.6 | its maps are only 0.5 ms: the rest is reading them in the arena's and the cars' shaders |
| ambient occlusion                    | 10.1% +-0.6 | 1.2 ms of passes, 0.4 of reading it back                                                |
| see-through props                    | 7.2% +-1.7  | Melee 12%                                                                               |
| the day standing still               | 6.1% +-0.5  |                                                                                         |
| HUD                                  | 1.0% +-0.6  | 3.5% of the main thread's limit                                                         |
| probes                               | -0.1% +-0.5 | matters for stutter only                                                                |

At stock HIGH: arena 6.3, cars 3.1, still shadows 0.8, moving shadows 0.8, reflections 0.5.

## The main thread's side

Wall time by pass includes waiting for the GPU, so these are from the `--over=0.15` runs (ms a frame, nine arenas):
the four views' draws 7.2, passes before each view 1.1, shadows 0.8, sim 0.76, arena / day / lights 0.6, HUD 0.4, culling 0.4,
cameras and cars 0.3. Audio's update is 0.01.

V8's profile (Plaza, Melee, HIRISE; wall time, a little high):

- **`setProgram` 6.5 to 8.0 ms, of it uniform `upload` 4.2 to 5.0.** three.js flattens every array uniform into a fresh
  buffer each time a material comes round (`flatten` + `toArray` 2.1 to 2.4 alone): shadow, lamp and moment tables
  (`SHADOW_U`, `MOMENT_U`) for every lit material, in every view, though they change once a frame. `UniformsOnce`
  (submit.ts) spares only the arena's material this.
- `projectObject` 1.4 to 1.5: the scene walked for every render of it.
- GL calls: 3,900 a frame, 1,800 of them uniforms in the views' drawing. Cars are 55 draws and 920 uniform calls, solid effects
  (pickups, rounds) 20 draws and 430.
- Dropping repeated `uniform*v` calls at the GL level gains nothing (-0.9% +-0.5 at the main thread's limit): the cost is in
  three.js before the call. It has to be skipped there.

Other threads: the GPU process's main thread 7 to 8.8 ms of CPU, not the limit. In a trace it changes GL context 21
times a frame (1.8 ms of CPU, 6.5 of wall time): game, HUD and compositor, plus polling for pending timer queries.
HIGH's pacing keeps one such query open every frame.

## The worst frames

With vsync, nearly every late refresh is the GPU's: frames that take 17 to 23 ms. The slowest 5% of GPU frames take 4.9 ms
more than a middling one (mean of nine arenas): see-through effects 1.6, probes 1.5, cars 0.8, the arena 0.7, still shadows
0.3. The causes seen:

1. **Smoke and blasts close to the camera**: +3.5 ms in Atomic's slowest frames, +2.4 in Stadium's.
2. **Probes**: one piece in the round, the cars' reflection (`PMREMGenerator.fromCubemap`, probes.ts `step`, k = 6), takes
   8 ms of GPU in one frame. In arenas with a day it comes round for good.
3. **Probe readback**: the round's last piece reads pixels back (`readRenderTargetPixelsAsync`). Its timer blocks the main
   thread until the GPU's queue is empty: 21 to 126 ms in uncapped traces, less with vsync.
4. **Shaders linked during the battle**: 1 to 3 an arena, up to 119 ms of waiting uncapped. Phong and Lambert materials under a
   group (first pickup or debris of a kind), the ghost's quad, in HIRISE also a Physical one and the pea shooter's base.
   `Game.warm()` misses them. (None in Stadium and Dungeon.)
5. **The first battle after a load**: pacing starts at 1.5x and steps down. Plaza: 18 fps for 0.6 s, 35 for 0.8 s, 44 for
   1.5 s, then 53 at 0.75 until it reached 0.625 after 14 s. Not in any number above; the owner sees it.

Not causes: garbage collection, texture uploads (0.3 a frame), the sim.

## Done four times, or every frame, for little

- Lit materials' uniform tables: per material and view; they change once a frame.
- Clears: the target is cleared in four scissored parts, all to the same colour.
- The scene is walked and sorted per view, and again for the passes before it.
- The arena goes down three times a view: half-size depth, depth first, colour.
- Clouds (a strip of a 1280 map) and a light map strip are drawn every frame, the still shadows every fourth, for a sky that
  takes 7 minutes to go round.
- The depth of all four samples is resolved for haze and shimmer, which need one.

## Opportunities, ranked

Gain = frame rate at the owner's settings. _Measured_ = switched on the rig in three arenas; the others are estimates. They
overlap, so do not add them up.

| #   | what                                                                                                                            | gain                                                    | how sure                                                                                                        | area |
| --- | ------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- | ---- |
| 1   | Scene target in R11F_G11F_B10F instead of RGBA16F                                                                               | 8.6% +-2.2 measured (Melee 15%)                         | high on speed; the alpha holds the car mask, which needs a new home, and dark gradients need a look for banding | A    |
| 2   | Shadow reads in the arena's and cars' shaders: leave early, fewer lamp tests a pixel (as the light grid does for moving lights) | 4 to 7%                                                 | medium; the ceiling is 17%                                                                                      | B    |
| 3   | Uniform tables once a frame for lit materials (a uniform buffer, or skipping three's upload)                                    | 0 while the GPU is the limit; main thread -2 to -3 ms   | high on the cost, medium on the saving. **Needed for +20%**                                                     | D    |
| 4   | Car shader: a loop over 18 lights per pixel, two lobes                                                                          | 3 to 5%                                                 | medium                                                                                                          | B    |
| 5   | Day's work spread thinner: clouds, light map, still shadows                                                                     | 3 to 4%                                                 | medium; the ceiling is 6.1%                                                                                     | C    |
| 6   | No depth in the resolve                                                                                                         | 2.4% +-0.2 measured                                     | high on speed; haze then needs its depth from elsewhere                                                         | A    |
| 7   | See-through air: Melee's shafts, Stadium's crowd and air                                                                        | 2 to 3%, Melee 5%                                       | medium                                                                                                          | C    |
| 8   | AO: the depth pass's triangles, the read-back in the lit shaders                                                                | 2 to 4%                                                 | medium; the ceiling is 10%                                                                                      | B    |
| 9   | Post: edge, out and grade in fewer passes                                                                                       | 2 to 3%                                                 | medium                                                                                                          | A    |
| 10  | One clear for all four views                                                                                                    | 1.7% +-0.7 measured                                     | medium: HIRISE showed 0.3%                                                                                      | A    |
| 11  | Scene walk once for four views, fewer material changes                                                                          | main thread -1 ms                                       | medium                                                                                                          | D    |
| 12  | Probes: cut the 8 ms piece up, no readback; warm the missed shaders                                                             | about 0 on average; 1.5 ms off the slowest 5% of frames | high                                                                                                            | C, D |

Reaching +20% on the mean needs 1, 2 and a few of 4 to 10 on the GPU, and 3 on the main thread.

For the owner to decide, not for an agent: 2 samples instead of 4 would be cheaper, but edges would show it. And the start
of pacing (worst frames, 5) could be the last battle's scale instead of 1.5x.

## Work areas

Each file has one owner; anyone else asks for a hook.

| area                             | owns                                                                                                                                                    | from the list       |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------- |
| **A. Targets and post**          | `src/view/renderer.ts` (except `reflect()`), `post.ts`, `glow.ts`, `ghost.ts`, `carMask.ts`                                                             | 1, 6, 9, 10         |
| **B. Lit shaders, shadows, AO**  | GLSL in `arenaView.ts`, `foldUniforms.ts`, `lightGrid.ts`; `gfx/shadows.ts`, `gfx/screen.ts`, `gfx/lit.ts`, `gfx/casters.ts`; `carPaint.ts`, `tyres.ts` | 2, 4, 8             |
| **C. Day, probes, surroundings** | `src/view/day/*`, `probes.ts`, `reflect()` in renderer.ts, `lightmap.ts`, `src/view/env/*`, `*Dress.ts`, `*Air.ts`, `stadium*.ts`, `backdrop.ts`        | 5, 7, 12 (probes)   |
| **D. Main thread and HUD**       | `submit.ts`, `cull*.ts`, `cars.ts`, `wheelBatch.ts`, `weapons.ts`, `fx.ts`, `fx/*`, `edge*.ts`; `src/app/hud*.ts`, `game.ts` (`warm()`)                 | 3, 11, 12 (shaders) |

Where they touch:

- **1 and the car mask**: A moves the mask out of the alpha; the materials that write it are B's (`carPaint.ts`, `tyres.ts`)
  and D's (`weapons.ts`). A does that change in one commit, first, before the others branch far.
- **3**: B owns what `SHADOW_U`, `MOMENT_U` and `SCREEN_U` declare, D how they are sent. If D goes for a uniform buffer, the
  declarations in `lit.ts` and `shadows.ts` change: agree on it before B starts on the same lines.
- A GPU gain is judged by `clean`; D's by `clean --over=0.15`, since it will not show otherwise until A and B have landed.

## Against the older notes (read after the above)

- perf2-shade and perf2-cpu found the frame bound by draw submission: true on the development machine's card, not here.
- "Uniform buffers: dropped, GC is 0.3%" (perf2-cpu) judged them by garbage. The time is in flattening and sending, and the live
  shadow tables came after that note.
- "0 programs linked after the start" (perf2-shade) no longer holds: 1 to 3 an arena.
- R11F_G11F_B10F was noted there as an idea for phones. Here it is the largest single gain measured.
- Still true: the depth pre-pass, the light grid, culling as one indexed draw, matrices once a frame.

## Not looked into

- Other seeds and fixed hours: all of this is seed 7 on CYCLE, 5 to 30 s into the battle.
- Whether the browser could show the game without compositing (one canvas, no page over it).
