# Performance pass (three agents, one lane each)

Owner, 2026-12-23: "A serious optimization pass: every gamedev optimization technique, multithreaded, GPU rendering
everything. The game needs to at least 2x in perf with no quality loss."

## The target

- **At least 2x**, measured, on every arena: frame time at 4 players 1920x1080 (tools/perf.ts on a served build:
  p50 and p90 ms halve, fps doubles), AND on the weak profile (`--throttle=4`, and `--scale=0.5 --throttle=4`) AND
  on the phone preset (tools/mobile.ts perf). The baseline is docs/perf/baseline-c9c54e7.md (313-521 fps); take
  your own before run on a quiet machine too (perf tools take the heavy-job queue exclusively).
- **No quality loss.** The picture must not change: prove it with image diffs of deterministic captures before and
  after (per arena: the 4-player frame and several fixed cameras, on the capture server with the virtual clock;
  write the diff tool once and share it: tools/pixdiff.ts). Anything that changes pixels beyond noise is not an
  optimisation for this pass, unless it is strictly an improvement and you say so.
- Also wanted: load time and download size down, memory (JS heap, GPU textures: 320-640 MB per arena now) down.

## First: measure where the time goes

Frames are 2-3 ms and tools/perf.ts reports ~1.7-2.5 ms of that as the game's CPU time, so the desktop is very
likely CPU-bound (JS: sim, draw submission for 4 views x 190-290 draw calls, HUD, uniforms, GC), not GPU-bound; a
phone may be the reverse. Don't guess: add to tools/perf.ts a breakdown per frame (sim, per-view render submission,
HUD, fx, audio, idle/GC; GPU time via EXT_disjoint_timer_query_webgl2 where available; draw calls, programs,
uniform uploads, texture binds, buffer uploads per frame) and a Chrome CPU profile / trace export. Optimise the
biggest thing, re-measure, repeat. Report honestly what gave what.

## Lanes (stay in yours; rebase often; shared files are named)

- **A. Renderer / GPU** (src/view/**, the render loop's submission): draw-call and state-change reduction (merge
  static arena geometry per material, instancing for repeated props/fixtures/cars' parts, texture arrays/atlases
  already exist: use them to collapse materials), render-list caching for static scenes (no per-frame scene-graph
  traversal or matrix updates for things that never move: matrixAutoUpdate off, frozen world matrices, pre-sorted
  lists), per-view frustum culling with a spatial structure (and per-level / portal / occlusion culling for HIRISE
  and enclosed maps), LODs and impostors for surroundings that are pixel-identical at their distance, depth
  pre-pass or front-to-back order where overdraw is the cost, shader cost (precompute per-vertex what doesn't need
  per-pixel, fewer texture fetches, cheaper branches, no dead uniforms), uniform buffers / fewer uniform uploads,
  one pass for things drawn per view that could be shared, resolution-independent effects at lower internal
  resolution only if pixel-identical after upsample (probably not: skip), GPU-driven particles/fx (already GPU:
  check their CPU side), texture memory (right-sized mips, compressed formats everywhere, no duplicate uploads),
  shader compile/warm-up hitches (the first kill hitches ~40 ms: precompile), WebGPU: evaluate honestly whether
  three's WebGPURenderer would give 2x here and at what risk; do not migrate unless it is clearly worth it and can
  be done safely behind a flag with identical output.
- **B. CPU / threading** (src/sim/** internals, src/app/game.ts loop, src/app/hud*, input, audio glue): move the
  simulation off the main thread (a Web Worker stepping the deterministic sim, snapshots/interpolation state passed
  with transferable or SharedArrayBuffer typed arrays; input sent in; lockstep online unchanged: the hash must stay
  identical; check cross-origin isolation headers needed for SharedArrayBuffer on the live server and the dev
  server, and have a fallback), OffscreenCanvas rendering in a worker if it helps, bots' AI and nav on a worker or
  time-sliced, collision broadphase and narrowphase cost, zero per-frame allocations in the hot loops (typed arrays,
  pooled vectors: the GC shows up as p90/max spikes), HUD cost (already cached digits: check uploads per frame),
  the audio engine's main-thread cost, event dispatch, the 4x catch-up behaviour under load. Determinism tests and
  `pnpm online` must stay green; the sim's results must be bit-identical to before (the existing hash tests).
- **C. Loading / memory / phones** (boot path, asset pipeline, vite config, tools/server.ts, the MOBILE preset):
  the title screen downloads ~35-41 MB: one arena lightmap (~6.8 MB) is fetched twice on some loads (boot game and
  the title's attract both request it); load car models, weapons and arena textures on demand instead of up front;
  smaller lightmaps on the wire without visible change (better codec settings, right-sized per arena), texture
  transcoding off the main thread, streaming/priority (title interactive first, the rest behind it), HTTP caching
  and compression (brotli), code splitting (JS is 2.2 MB), time-to-title and time-to-battle per arena, memory
  budget for phones (GPU textures 320-640 MB is too much for a phone: the MOBILE preset needs right-sized textures
  and lightmaps), service-worker caching if it fits the server. Measure with tools/firstload.ts and add what's
  missing.

## Rules

- Own worktree each; never end your turn while a job is queued or running; bakes are CPU-only and you should not
  need any (if a change invalidates a bake, it is probably not "no quality loss").
- Gameplay, physics feel, determinism and online compatibility between machines on the same build must not change.
- Every optimisation lands as its own commit with its measured effect in the message; `pnpm check --release` green.
- Finish: merge, a note in docs/handoff/perf-<lane>.md with the before/after table per arena and profile, what was
  tried and dropped, and what is left on the table.

## Note (2026-12-23): arenaView.ts changed on master

`src/view/arenaView.ts` got a small fix on master: boost strips' chevrons are centred per strip (aTuv z = 0.25 on
boost top faces carries the strip's centre line; one line in the fragment shader before `tuv = uv / sc`). Rebase and
keep it. Pixel baselines taken before it differ on every boost pad and ramp: re-save your pixdiff baseline from master.

## Round 2 (owner, 2026-12-23 evening): "continue the perf work, finish anything that got tabled, and implement proper culling"

Round 1 landed measuring tools, sim / nav / HUD savings and the loading work, but no frame-time gain: the 2x target
stands, with no quality loss. No deadline this time: do it properly. Read docs/handoff/perf-render.md, perf-cpu.md
and perf-load.md first (what was measured, what is parked and why).

Facts from round 1: at 4 players 1080p the frame is GPU-bound (2.3-3.1 ms GPU against ~2 ms main thread); the arena
fragment shader is the biggest single cost (0.86-1.34 ms), surroundings 0.6-1.1 ms (HIRISE and Downtown draw
0.8-0.9 M unculled triangles of them), effects 0.3-0.9 ms; draw calls are cheap at x1 and matter on the throttled
profile. Parked branches: `wt/perf-render-parked` (depth pre-pass, arena pass after other solids, sky last, world
matrices once a frame: fails pixdiff, cause not found), `perf-cpu-worker` (CPU drivers on a worker: untested online,
pause, phones; an unexplained small picture difference).

Lanes for round 2 (own worktree each; rebase often; say in docs/handoff/perf2-<lane>.md what you changed in shared files):
- **cull**: proper culling. Owns how geometry is split and submitted (arena mesh chunks, surroundings, props).
- **shade**: per-pixel cost and pass order. Owns GLSL and the renderer's passes; first job: make pixdiff trustworthy.
- **cpu**: main-thread leftovers (bots worker, HUD in WebGL, instancing / fewer draws for the throttled profile).
- **load**: loading leftovers (arena build off the main thread, mesh data per arena, desktop texture memory).

## Note (2026-12-23): a look-development agent is changing the picture on purpose

A lighting agent (worktree `look`, notes in docs/handoff/look.md) is reworking tone mapping, the arena shader's
surface model (PBR), image-based lighting, fog and the bakes, at the owner's request. Its merges change every picture.
When docs/handoff/look.md says "look merged <hash>", rebase and re-save your pixdiff baseline from that master before
comparing; SHADE: it edits the same shader, so keep your changes structural and rebase often.
