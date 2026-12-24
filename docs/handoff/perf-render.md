# Performance pass, lane A: renderer / GPU (and the measuring tools all three lanes use)

Brief: docs/handoff/perf-pass.md. Worktree `perf-render`.

## For B and C: the tools (merged first; rebase to get them)

### Where the frame goes: `tools/perf.ts`

`pnpm build && PORT=5281 pnpm serve` in your worktree, then
`node --experimental-transform-types tools/perf.ts [arena|all] --url=http://127.0.0.1:5281/ [--secs=8]`
(the old options still work: `--scale`, `--throttle`, `--rules`, `--cartex`, `--vsync`, `--sw`; new: `--players=N`).
It takes the heavy-job queue exclusively, so it waits for a quiet machine. Per arena it now prints, besides fps / p50 /
p90 / max / calls / tris / heap / texture MB:

- `sections`: ms per frame, from `prof.mark()` calls in the frame (src/view/prof.ts; on only with `?perf`):
  `input` (controls, menus' onFrame, touch), `sim` (FixedLoop.advance or net.update: the sim ticks and everything
  step() hands the events to), `views` (car sync + chase cameras), `fx` (Fx.update), `sound`, `arena` (arena shader
  uniforms, crowd, car lighting), `view0`..`view3` (three.js draw submission per split-screen view), `post` (bloom +
  grade), `hud`, and `idle` = the frame interval minus all of those (GC, the browser's own work, waiting on the GPU
  process). `submitMs` = the four views together, `cpuMs` = the whole frame() as before.
  **B: if you move or split a stage in Game.frame(), keep a `prof.mark("name")` after it** (a mark gives the time
  since the previous mark to that name; new names just show up as new columns). A worker's time is not in here: time
  it in the worker and post it, or read it from the `--profile` / `--trace` output.
- `gpuMs`: the frame's GL work timed with EXT_disjoint_timer_query_webgl2 (one query round Renderer.render). In this
  headless Chromium (ANGLE on Vulkan) it is the GPU process's wall time for the frame's commands: command decoding and
  validation, ANGLE, the driver and the GPU itself. On the baseline it is about as long as the main thread's frame
  (Downtown: 3.1 ms against 3.6), so **the frame is bound on both sides at once**: main-thread JS and the GPU process
  run in parallel and the slower one sets the pace. Fewer GL calls helps both.
- `gl`: calls per frame by kind, counted in a second short pass with the context's functions wrapped (so the timing
  pass is not disturbed): `draws`, `instanced`, `useProgram`, `uniforms`, `texBinds`, `vaoBinds`, `bufUploads` /
  `bufKB`, `texUploads`, `fboBinds`, `state` (everything else), `total`, and `programs` (linked programs).
- `--profile`: a V8 CPU profile of the main thread during the measurement (100 us samples): the top functions by self
  time are printed, the profile is saved as `runs/perf/<tag>-<arena>.cpuprofile` (Chrome DevTools > Performance >
  load, or speedscope). Names are minified on a build: point `--url=` at a dev / capture server (e.g. your worktree's
  dev server) for readable ones; the numbers of a profiled or unminified run are not comparable with plain runs.
- `--trace`: a Chrome trace of the same window (`runs/perf/<tag>-<arena>.trace.json`: main thread, GPU process, GC).
- `--tag=name` writes the rows to `runs/perf/<name>.json`; `--md` prints the table for a handoff note.

### Did the picture change: `tools/pixdiff.ts`

```
node --experimental-transform-types tools/pixdiff.ts save <tag> [arena ...]
node --experimental-transform-types tools/pixdiff.ts compare base <tag> [arena ...]   # exit 1 on a difference
```

- `save` shoots this tree's capture server at 1920x1080: per arena a 4-player battle of CPU drivers on seed 7 with no
  real clock at all (performance.now / Date.now virtual, requestAnimationFrame fired by the tool, Math.random seeded,
  the battle stepped with `rb.advance()` in clip mode): `quad-a` (4-way split after 4 s), `quad-b` (after 10 s) and
  five fixed cameras on that moment (`cam0`..`cam4`). 63 pictures, ~10 s an arena. They are page screenshots, so the
  HUD is in them. Stored in `~/.cache/rushbattle/pixdiff/<tag>/` (shared by all worktrees).
- **The baseline is the tag `base`** (re-saved 2026-12-23 ~16:25 from master d9f5ae1 + tools: after the boost pads
  and the boost-chevron fix, before any optimisation). Compare your tree against it: `save mine && compare base mine`.
- `compare`: per picture the largest channel difference, the pixels over `--tol` (default 2 of 255), the mean; a
  picture fails with more than `--allow` pixels over (default 40 = 0.002%). `base` against `base-check`: 51 of 63
  identical, the rest within 1-4 pixels. A failing picture gets a sheet (A | B | difference x16) in
  `runs/pixdiff/<a>-vs-<b>/`.
- What is left out, so you know the blind spots: pixels that are **not stable from one frame to the next in the build
  itself** (each picture is rendered on 12 frames with nothing stepped; pixels that change go into
  `<picture>.mask.png`, and compare skips them and their neighbours, printing the count as `masked`).
  On master that is: Tundra ~1000-2900 px a picture and Downtown ~250-1100 px (single pixels along wall tops and feet
  that take another value every frame: the arena shader's layer fetch there is not deterministic on this driver; not
  found yet, see "Open" below); Stadium quad-b 113k px and HIRISE quad-b 26k px (something there animates per
  rendered frame rather than on game time; the same pixels every run); Plaza a few dozen.
- The battle must be the same battle: `rb.advance()` has to keep stepping the sim synchronously (B: a sim worker needs
  a synchronous path for clip mode anyway, every shots tool uses it), and anything random that shows must come from
  Math.random or the sim (not crypto, not the clock).
- One game change was needed and is in: the wreck debris pool (src/view/fx.ts) was filled in the order its four
  models arrived, so which chunk a wreck threw differed from load to load; it is now always door, bumper, plate,
  spoiler.

### What each mesh costs on the GPU: `tools/perfparts.ts`

`node --experimental-transform-types tools/perfparts.ts <arena ...> --url=<served build>`: pauses the battle 8 s in and
wraps every mesh's draws in a GPU timer query for 40 frames: GPU ms a frame per subtree and per mesh. (Each query adds
~0.015 ms, so tiny draws read high; the big ones are right.) `tools/perf.ts --eval="js"` runs JS in the page before
measuring (hide a group, flip a flag).

## State at the deadline (2026-12-23 17:00): tools merged, **no optimisation merged**

The owner's deadline came before any render change was proven pixel-identical, so none is on master. Everything
tried is on the branch **`wt/perf-render-parked`** (one commit on top of 5dc698f; debug flags `?nozpre ?noorder
?nosky ?nomat` switch each change off). Note: tools/pixdiff.ts and pixdiff.py were missing from the first tools
commit (5dc698f) by my mistake; they are on master from the second one.

### Before (master, my run on the quiet machine; `--secs=8`, 4 players, 1920x1080)

| arena | fps | p50 ms | p90 ms | submit ms (4 views) | GPU ms | draws | GPU tex MB |
|---|---|---|---|---|---|---|---|
| stadium | 411.9 | 2.3 | 3.1 | 1.63 | 2.29 | 240 | 439 |
| melee | 457.9 | 2 | 2.7 | 1.44 | 2.02 | 288 | 582 |
| tundra | 387.8 | 2.5 | 3.2 | 1.78 | 2.45 | 199 | 400 |
| atomic | 492.8 | 1.9 | 2.5 | 1.24 | 1.73 | 203 | 363 |
| downtown | 314 | 3.1 | 4 | 2.29 | 3.07 | 296 | 431 |
| plaza | 370.6 | 2.6 | 3.4 | 1.83 | 2.55 | 312 | 503 |
| roadkill | 404.4 | 2.3 | 3.3 | 1.67 | 2.35 | 228 | 422 |
| dungeon | 416.3 | 2.3 | 2.9 | 1.57 | 2.25 | 234 | 320 |
| hirise | 320.5 | 3 | 4 | 2.10 | 3.00 | 275 | 639 |

Weak profile (`--throttle=4`): 36-58 fps, p50 15.6-26.8 ms; `--throttle=4 --scale=0.5`: 58-81 fps, p50 12-16.6 ms
(runs/perf/before-t4*.json in my worktree). There is no "after" table: nothing changed on master.

### What was found (this is the useful part)

- **At 1080p the frame is bound by the GPU, not by JS.** Stadium: 2.3 ms a frame at scale 1, 1.97 ms at scale 0.5 and
  the same at 0.25 (that floor is the main thread). Downtown: 3.1 / 2.3 / 2.1 ms. The `submit` section at scale 1
  includes the main thread blocking on the GPU process (1.60 ms against 1.21 ms at half scale).
- **Draw calls are cheap here.** Hiding all four cars (115 of 260 draws) saves 0.13 ms; hiding everything but the
  arena mesh leaves 1.4-1.9 ms. So merging / instancing cars and props is worth little on this machine at 1080p (it
  still matters for the 4x-throttled profile, which is CPU-bound).
- GPU ms a frame by part (perfparts, 4 views together, with the depth pre-pass on): the **arena mesh's colour pass
  0.86 (Stadium) / 0.96 (Downtown) / 1.34 (HIRISE)**, the surroundings 0.6-1.1 (HIRISE and Downtown draw 0.8-0.9 M
  triangles of them a frame, unculled), effects 0.3-0.9 (smoke 0.15, glow 0.1-0.3, the fireball mesh 0.11-0.15: live
  sprites' fill on the half-float target), the sky 0.11-0.20 (drawn first over the whole view, then covered), cars
  ~0.5, bloom + grade + clears ~0.3.
- Two changes measured with **no effect** at 1080p (they only cut JS): world matrices once a frame instead of once a
  view, and uploading the arena material's ~100 static uniforms once (three already caches array uniforms; the GL
  call count did not move).
- For 2x both sides have to halve: the GPU's 2.3-3.1 ms and the main thread's ~2.0 ms floor. I do not think that is
  reachable with pixel-identical output by reordering alone; the arena fragment shader itself has to get cheaper.

### Left on the table (on `wt/perf-render-parked` unless noted)

| change | measured / expected | state |
|---|---|---|
| Arena depth pre-pass (same triangles depth-only first) | frame -0.11 to -0.29 ms (5-10%) measured by switching it off in a paused scene | **not pixel-verified**: the combined build fails pixdiff (see below) |
| Arena colour pass after the other solids (renderOrder 0.5) | expected -10..25% of the arena pass (the pixels cars and props cover) | not measured alone, not verified |
| Sky last, on the far plane (z = w) | expected -0.1 to -0.2 ms (its whole cost where it is covered) | not measured alone, not verified |
| World matrices once a frame | 0 at 1080p; a few % of JS on the throttled profile (expected) | not verified |
| Static uniforms for the arena material (src/view/staticUniforms.ts) | 0 measured | drop it |
| Arena shader cost per pixel (dynamic-light loops, uniform branches as per-arena defines) | the biggest item: 0.9-1.3 ms | not started; profile with shader variants + the timer query on the arena mesh |
| Surroundings in spatial chunks with frustum culling (HIRISE, Downtown) | up to ~0.4 ms there | not started |
| Cars: 4 wheels as one instanced draw, shadows merged | ~-12 draws a view: for the throttled / phone profile only | not started |
| Shader warm-up for the first kill's hitch | n/a | not started |
| WebGPU (three's WebGPURenderer) | not evaluated beyond: the headless Chromium here has no WebGPU (docs/tooling.md), every material is a hand-written GLSL ShaderMaterial or an onBeforeCompile patch (a full rewrite to TSL), and the bottleneck found is fragment shading, which WebGPU does not make cheaper. Not worth it for this goal. | dropped |

**Why the parked branch fails pixdiff** (base vs the branch: 32 of 63 pictures over tolerance; some whole views
differ slightly, e.g. Downtown quad-a views 1 and 3, and an area at the foot of Atomic cam1): not diagnosed. Each of
the four flags switched off three at a time still failed 14 of 21, so either the one change without a flag (static
uniforms) or more than one of them changes the picture. Start there: `pixdiff save x --query=nozpre&noorder&nosky&nomat`
isolates the static uniforms.

### Open

- Pixels that change from frame to frame with nothing moving (masked by pixdiff): Tundra ~1000-2900 a picture,
  Downtown ~250-1100, along wall caps and feet. It is in the arena fragment shader's layer textures path
  (`textureGrad` on tAlb / tNrm; forcing LOD 0 there makes it stable; constant gradients, no anisotropy, clamped LOD
  and hoisted derivatives do not). A real shimmer on screen, not found.
- Stadium quad-b (113k px) and HIRISE quad-b (26k px) animate per rendered frame in clip mode, the same pixels every
  run: masked, so those two pictures are partly blind.

## Log

- 2026-12-23 foundation merged: prof.ts + marks in game.ts / renderer.ts, perf.ts breakdown / GL counters /
  `--profile` / `--trace`, pixdiff.ts + pixdiff.py, baseline pictures `base`.
- 2026-12-23 17:00 deadline: pixdiff.ts / pixdiff.py (missing from the first commit), perfparts.ts, perf.ts --eval
  merged; baseline `base` re-saved from master d9f5ae1; render changes parked on `wt/perf-render-parked`.
