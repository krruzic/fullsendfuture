# Performance round 2, lane SHADE: per-pixel cost and pass order

Brief: docs/handoff/perf-pass.md "Round 2". Worktree `perf2-shade`.

## pixdiff is trustworthy now (2026-12-24): rebase and use it

- **Two saves of the same tree are bit-identical: 63 of 63 pictures, no masks, `--allow` 0**, also when one of them
  runs on a 3x slower CPU (`save x --throttle=3`: assets arrive in another order).
- `save` fails (exit 1, "NOT STILL") when a pixel changes from one frame to the next with nothing stepped.
  `tools/shimmer.ts <arena> [view] --who` then names the mesh. `tools/lib/still.ts` is the page both use.
- **Old tags are not comparable** (the effects' random numbers and the seam pixels changed once). Re-save your own
  baseline from the master you are rebased on, with the new tool. `base` is re-saved from the merge of this.

What made pictures differ, all fixed at the source:

| cause                                                                                                                                                                                    | was seen as                                                                                                             | fix                                                                                                                                                                              |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Derivatives and implicit-LOD texture reads inside branches that only some pixels of a 2x2 quad take (GLSL: undefined). `facade()` took `dFdx(c)` where a wall meets its base band or cap | **the shimmer** on Tundra / Downtown (1000-2900 px a picture, up to 110 levels), Plaza's streets, Tundra's snow terrain | every derivative once, before any branch, then explicit gradients (arenaView.ts `gUx`..., plaza, tundra, kit, surfaces). Seams on every arena also lose a 1 px line of wrong mip |
| the damage rim faded per rendered frame in clip mode                                                                                                                                     | Stadium (149k px), Plaza (431k px) quad-b                                                                               | HUD gets no time in clip mode                                                                                                                                                    |
| HIRISE's lift gate moved 0.08 per frame, the Stadium's floodlight shadows eased 20% per frame                                                                                            | HIRISE quads                                                                                                            | on game time (they ran ~6x too fast at 400 fps)                                                                                                                                  |
| effects drew from Math.random, which three.js uses for every object's UUID                                                                                                               | particles moved when anything was created earlier                                                                       | src/view/rand.ts: the view's own stream, seeded per match. **Use `rnd()` in src/view, not Math.random**                                                                          |
| wreck bounces applied on frames with no time in them                                                                                                                                     | debris                                                                                                                  | no step without time                                                                                                                                                             |
| a 2D canvas is rasterised on the GPU or CPU as timing has it                                                                                                                             | 1-4 levels on painted decals                                                                                            | tool only: forced to the CPU                                                                                                                                                     |
| shots before late assets had landed                                                                                                                                                      | HIRISE, Downtown                                                                                                        | the tool waits until the scene stops changing                                                                                                                                    |

**Rule for shaders: no `dFdx` / `fwidth` / `texture2D` on a mipmapped texture inside a branch whose condition varies
within a face.** Take the gradient before the branch and use `textureGrad`.

## Batch 2: pass order and one shader per arena (merged; re-save your baseline)

GPU ms, 4 players, mean of nine arenas, `tools/perfab.ts` (the same frozen picture on both builds, alternating):

| change                              | arena colour pass, 1080p | whole frame, 4x the pixels |
| ----------------------------------- | ------------------------ | -------------------------- |
| before                              | 1.54                     | 7.07                       |
| arena depth pre-pass                | 1.20                     | 5.75                       |
| sky last, on the far plane          | -                        | 5.26                       |
| arena shader compiled for its arena | 0.81                     | 4.20                       |

At 1080p on this card a frame waits for draw submission, so the frame rate shows only part of it (`--scale=2` makes the
frame the GPU's). Pictures: within 1 level, except Melee, where a bug is fixed (every third marked container had lost
its lettering).

- **LOOK**: src/view/foldUniforms.ts writes every uniform of the arena shader that stays what it is after loading into
  the source as a constant (features an arena does not use vanish). Nothing to do for a new uniform, unless it changes
  while the battle runs: then name it in `LIVE` (arenaView.ts). To change uniforms live in a tool, load with `?nofold`.
- **CULL**: the arena mesh has a child, the depth pre-pass (same geometry, renderOrder -1). Give it the same ranges as
  its parent, or more; never fewer.
- Why the parked branch failed pixdiff: the test's own noise, and one real cause: drawing the arena's colour after the
  other solids gives it the pixels where decor lies in its planes at equal depth. **Dropped** (also for the cars alone:
  1 pixel in 60 million still changed, for 0.05 ms).

## Batch 3: lights on a grid, rings, crowd (rebased over look b4a065f; re-save your baseline)

- **src/view/lightGrid.ts**: the CPU marks once a frame which of the 16 moving lights reach each cell of a top-down grid;
  the arena shader reads one texel and works out only those. Arena pass 2.23 -> 1.75 ms, whole frame 4.23 -> 3.75
  (GPU ms at 4x the pixels, measured on the shader before the look).
  **LOOK**: where a headlight and a blast end is in `BEAM` / `BLAST` (arenaView.ts), used by the shader and the grid
  both. Change them there. A light with no end to its range cannot go through the grid.
- Mountain / skyline rings (env/kit.ts): drawn last of the solids, noise skipped where it is multiplied by zero (Tundra's
  whole frame -15%); the Stadium's far crowd no longer draws its near figures; flat varyings, integer masks.
- **Fixed**: the reflection probes were taken with the headlights and pickup glows of the first frame, or before any frame
  with 16 lights at the origin (`new THREE.Vector4()` has w = 1), and kept them. They are taken with those lights off now:
  reflections change a little everywhere there are probes, against b4a065f.
- Shader warm-up: LOAD has it (`Game.warm()`), so this lane does not. `tools/hitches.ts <arena> --weapons` is the check:
  it lists every program linked after the battle starts (8-10 an arena before the warm-up) and exits 1 if there are any.
- Measured and not worth more work: effects are pixel-bound only in a big fight (0.3-0.4 ms at 4x the pixels in the
  smoke, less than 0.1 otherwise).

## Final numbers (2026-12-24, 4 players, 1920x1080 unless said)

**before** = dbf139b (this lane's start); **after** = the same pictures at 05f3de8, before the look was merged (it also has
CPU's batches 1-2 and LOAD's batch 2; the GPU columns are nearly all this lane's); **now** = 353b581, with the look.

fps / p50 / p90 ms (tools/perf.ts, live battle) and arena-shader GPU ms (tools/perfab.ts, frozen frame, mean of two):

| arena    | before          | after           | now (with the look) | arena shader before -> after | GPU ms, 4x the pixels |
| -------- | --------------- | --------------- | ------------------- | ---------------------------- | --------------------- |
| stadium  | 386 / 2.5 / 3.3 | 513 / 1.8 / 2.6 | 448 / 2.1 / 2.9     | 1.31 -> 0.65                 | 6.44 -> 3.84          |
| melee    | 425 / 2.2 / 3.0 | 609 / 1.5 / 2.1 | 509 / 1.8 / 2.5     | 1.24 -> 0.55                 | 6.20 -> 3.40          |
| tundra   | 365 / 2.6 / 3.6 | 554 / 1.7 / 2.4 | 457 / 2.1 / 2.9     | 1.44 -> 0.69                 | 7.59 -> 3.88          |
| atomic   | 491 / 1.9 / 2.4 | 667 / 1.4 / 1.8 | 587 / 1.6 / 2.1     | 1.19 -> 0.48                 | 5.55 -> 2.85          |
| downtown | 302 / 3.3 / 4.2 | 423 / 2.2 / 3.1 | 355 / 2.6 / 3.8     | 1.55 -> 0.66                 | 8.22 -> 4.17          |
| plaza    | 356 / 2.7 / 3.4 | 485 / 1.9 / 2.7 | 429 / 2.2 / 3.0     | 1.57 -> 0.80                 | 7.04 -> 3.60          |
| roadkill | 383 / 2.5 / 3.5 | 557 / 1.7 / 2.5 | 468 / 2.0 / 2.9     | 1.49 -> 0.77                 | 6.97 -> 3.71          |
| dungeon  | 387 / 2.5 / 3.1 | 552 / 1.6 / 2.4 | 486 / 1.9 / 2.7     | 1.69 -> 0.75                 | 6.56 -> 3.04          |
| hirise   | 303 / 3.2 / 4.2 | 426 / 2.2 / 3.1 | 371 / 2.5 / 3.5     | 1.97 -> 0.94                 | 8.03 -> 3.88          |

- The GPU's work is about halved (arena shader 1.50 -> 0.70, -53%; a GPU-bound frame 6.96 -> 3.60, -48%). **The frame rate is
  not doubled: +36 to +52% at 1080p**, because this card then waits for the main thread's draw submission.
- Weak profile (CPU x4), p50 mean of nine: 12.6 -> 10.3 ms; with `--scale=0.5` 12.8 -> 10.3. That is mostly CPU's lane.
- Phone preset (Pixel 7 viewport, CPU x4, no vsync, Melee): 95.8 -> 98.1 fps, now 97.3: bound by the CPU, nothing to win
  here in emulation. A real phone's GPU was not measured. Its GPU textures went 163 -> 196 MB since the start (180 before
  the look): over the 150 MB target.
- Warm-up (LOAD's 679383f): 0 programs linked and 0 frames over 25 ms after the start, all nine arenas with every weapon.

## Dropped

- Arena colour after other solids, also for the cars alone: pixels change where depths tie, for 0.05 ms.
- Cutting the sprites' empty corners: at most 0.05 ms in a big fight, for four more vertices on each of 5000 sprites.
- Implicit instead of explicit gradients on the layers: 0.01 ms once the rest was done, and it is what shimmered.

## Left

- The GPU is no longer the limit at 1080p; draw submission is (CULL, CPU).
- The look costs 0.85 GPU ms in the arena shader and about 0.45 in the post passes at 4x the pixels (0.3 at 1080p).
  Dearest parts now: hex tiling and blended layers (up to 0.5), probes (0.25-0.43), glints (0.1-0.3).
- The scene target is RGBA16F; R11F_G11F_B10F would halve its bandwidth, which a phone would feel, but is not identical.
- `wt/perf-render-parked` can be deleted: everything in it is landed or dropped above.
