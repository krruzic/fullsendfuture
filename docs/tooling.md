# Agent tooling: worktrees, the heavy-job queue, fast bakes / surveys / checks

Why: over two days 20 agents spent ~45 agent-hours, about 70% of it waiting on commands (headless-browser captures
13.4 h, of which the brightness survey 8.7 h; fixed `sleep`s 9.8 h; sim tools 4.9 h; tests 3.9 h; bakes 3.6 h), with up
to six heavy jobs at once on one 8-core machine and everybody in one working tree behind one dev server. The rules are
at the top of AGENTS.md; this is how the pieces work and what was measured (2026-12-22, machine under load 25-50 from
other agents unless noted, which is the normal state here).

## Worktrees (`tools/agent-worktree.sh`)

`new <name>` makes `~/Projects/rushbattle-wt/<name>` on branch `wt/<name>` from master: `pnpm install --offline` (hard
links from the store, ~10 s; `../kindling` resolves through a symlink beside the worktrees), `ref/` linked, its own
`runs/`, and a dev server on a free port in 5240-5269 (pid, port and log in `.agent/`). `finish` rebases onto master,
runs `pnpm check`, fast-forwards master in the main tree (git refuses, changing nothing, if that would overwrite an
uncommitted file there) and removes the worktree; `sync` only rebases; `list`, `dev`, `stop`, `clean`.
Shared between worktrees, all content addressed under `~/.cache/rushbattle`: the bake cache and the sim tools' result
cache; the release build's WebP lightmap cache is the main tree's. Bake outputs (`public/light`) are committed, so a
worktree starts with every arena baked.

Conflict magnets: handoffs are one file per topic in `docs/handoff/` (`tools/handoff.sh` prints the index from the
files; a committed index would be the next magnet); `docs/decisions.md` and `SPEND.md` merge with `merge=union`.

## Waiting (`tools/waitfor.sh`)

`tools/waitfor.sh <pid|pidfile>` or `tools/waitfor.sh <log> <regex> [--pid=...] [--timeout=s]` return within 0.25 s of
the job ending / the line appearing. Prefer the shell tool's background mode (you get notified).

## Heavy-job queue (`tools/lib/queue.ts`)

Three lanes machine-wide (lock files in `/tmp/opencode/locks` with pid / label / start; a dead holder's lock is taken
over): browser captures (through `launchBrowser`) four at once; sim tools and other CPU jobs (`heavy(label)`: bots2,
flowcheck / pickups / hitbox when they have work, soak, camaudit, roundrobin) six at once, never held up by a bake; a
GPU bake (`pnpm bake`) alone holds every capture slot. Frame-rate tools no longer take the machine: measure on a quiet
machine if the number matters. A waiting job prints `[queue] <label>: waiting for a slot (held by ...)` every 30 s and
the wait when it gets one. A tool started by a slot holder rides on its slot. Shell and python jobs:
`node tools/lib/queue.ts <label> -- <command>` (CPU lane; `--exclusive` for a GPU job that must run alone);
`node tools/lib/queue.ts status`. `RB_HEAVY=0` skips it (don't), `RB_HEAVY_SLOTS` / `RB_CPU_SLOTS` resize the lanes.

## Browser tools (`tools/lib/capture.ts`)

- `launchBrowser()`: Chromium headless with `--use-angle=vulkan --enable-features=Vulkan --ignore-gpu-blocklist`.
  Measured renderer strings: with those flags `ANGLE (AMD, Vulkan 1.4 (AMD Radeon RX 5700 XT (RADV NAVI10)))`;
  `--use-angle=gl` also reaches the card (radeonsi); with **no flags it is SwiftShader** (site/tools/check.ts ran that
  way). The helper reads `WEBGL_debug_renderer_info` after launch and throws on SwiftShader / llvmpipe unless the tool
  asked for software (soundcheck, `mobile.ts --sw`). WebGPU is not exposed in this headless build.
- `captureUrl()`: a capture server for the tool's own working tree: the vite dev server with HMR and file watching off
  (`RB_CAPTURE=1` in vite.config.ts, the page's modules transformed at startup), on a free port, recorded in
  `.agent/capture/`. A later tool reuses it while no file under src / data / tools / site / public / assets is newer
  than its start, otherwise starts another; a server exits after ten minutes with no request and no live tool. So an
  edit (yours or anyone's) never reloads a page mid-capture, and nothing shoots :5230. A static `vite build` was not
  used: a third of the tools import `/src/...` or `/tools/...` modules into the page, which only a dev server serves.
  `RB_URL=`, or `--url=` / `--base=` / `--port=` on any tool, points it elsewhere (a build under `pnpm serve`).
- `encodeFrames()`: review clips as H.264 through VAAPI on the Radeon. 122 frames of 1600 x 900: x264 (old settings)
  5.1 s, x264 veryfast 3.9 s, `h264_vaapi` 2.4 s, `hevc_vaapi` 1.3 s (not used: players), `h264_vulkan` 2.0 s;
  `av1_vaapi` fails (Navi 10 has no AV1 encoder). Only boomshots / sonicshots use it so far; the landing page's
  SVT-AV1 encodes (site/tools/shots.ts) are untouched: they are a quality choice, not a review clip.
- Not done: restructuring each shots tool's page reuse / clock stepping. They already keep one page per arena; the
  time was in contention and HMR retries, which the queue and the capture server remove.

## Bake (`pnpm bake`, tools/bake.ts, tools/blender/bake_light.py)

Cycles **does** run on the RX 5700 XT: Blender 5.2.3 ships a `kernel_gfx1010` HIP kernel, the only thing missing was
`libamdhip64.so` (Arch `hip-runtime-amd` 7.2.4, matching the installed ROCm; unpacked without root into
`~/.local/opt/hip`, found by tools/bake.ts, which puts it on Blender's loader path; `sudo pacman -S hip-runtime-amd`
would make it system-wide). Melee, 2048 atlas, against a 1024-sample reference (tools/bakecompare.py: mean |diff| as %
of mean luminance; "border" = texels within 2 of a chart edge):

| bake                                   | time (loaded machine) | all   | inner | border |
| -------------------------------------- | --------------------- | ----- | ----- | ------ |
| old: CPU, 16 threads, 256 samples      | 610 s (~180-200 idle) | 3.6 % | 3.9 % | 3.0 %  |
| CPU, 8 threads, 256 samples            | 836 s                 | same  |       |        |
| **full: GPU (HIP), 256 samples**       | **85 s**              | 3.6 % | 3.8 % | 2.8 %  |
| GPU, 256 adaptive (threshold 0.02)     | 69 s                  | 4.0 % | 4.2 % | 3.5 %  |
| GPU, 64 samples + OIDN                 | 63 s                  | 3.7 % | 3.3 % | 5.1 %  |
| **draft: GPU, 16 samples + OIDN**      | **37-45 s**           | 7.1 % | 6.0 % | 10.6 % |
| draft on the CPU (8 threads)           | 64 s                  |       |       |        |

- **Since 2026-12-24 (docs/handoff/look.md)** full = 128 samples + OpenImageDenoise, plus the direction / AO map: the look
  pass's narrower lamps left blotches on Melee's floor at 256 raw samples. What follows is how it was before.
- **Since 2026-12-27 (docs/handoff/daynight.md)** the eight arenas with a day and a night are baked as five layers in one run: 93 to
  125 s each, 15 minutes for all, drafts 40 to 50 s. The command is the same.
- **Full** = the same 256 samples, on the GPU: the same image statistically (the committed CPU bake and the GPU bake
  differ from the reference by the same 3.6 %), 7x faster on a busy machine, ~2.3x on an idle one. Without a HIP
  device it falls back to the CPU on 8 threads.
- **Draft** (`--draft`): 16 samples + OpenImageDenoise, metadata `"draft": true`. The geometry hash is the same, so the
  freshness test and the game accept it; `pnpm check --release` and `pnpm build` refuse it. Denoising a lightmap atlas
  smears across charts unless guided: the bake gives OIDN a flat colour per chart as its albedo guide and grows charts
  into the gaps first (without that, chart borders were 14 % off and 1.7 % dark; with it 10.6 % and unbiased at 16
  samples). Borders are still the weak spot (5 % at 64 samples vs 2.8 % raw at 256), which is why the full bake is not
  "fewer samples + denoise".
- Committed bakes are untouched: nothing in the hash or the layout changed.
- **Cache**: `~/.cache/rushbattle/bake/<sha1>.{png,json}`, keyed by everything the image depends on (geometry, uvs,
  lights, layer textures, the bake script, samples / denoise); the device is not in the key. Another worktree, or the
  same arena after a revert, copies instead of baking. `--no-cache` bakes anyway.
- Also cheaper: layer textures and the result are read with `foreach_get` (scene setup 14 s -> 3.6 s), draft PNGs use
  zlib 3 (5.4 s -> 0.8 s).
- Options: `--draft`, `--device=auto|gpu|cpu`, `--threads=N`, `--samples N`, `--adaptive=T`, `--denoise` /
  `--no-denoise`, `--out=dir`, `--legacy` (the old CPU / all-threads bake), `--verbose`.
- Tried, not adopted: adaptive sampling (25 % faster, 12 % more error); rebaking only the charts that changed (with
  five bounces every texel depends on all geometry, and the atlas is re-packed when geometry changes, so there is no
  sound dirty region: the draft bake and the cache cover the iteration case instead); a WebGL path tracer (not needed
  once Cycles ran on the GPU); persistent data (one bake per Blender process); lower texel density (the layout is
  part of the committed bakes' freshness).

## Brightness survey (`tools/light2.ts`)

Same grid, targets (p10 >= 8, median >= 20 in the worst view) and outputs. Views are rendered at 320 x 180 and read
with `readPixels` in the page (was 960 x 540 through a 2D canvas, twice per view), the car settles once per spot and is
turned in place for the other three headings with the chase cam snapped round, percentiles come from histograms, 25
spots per call. Same machine, same load, same server:

| arena   | spots | old survey loop | new  | below target old -> new | pass / fail agreement |
| ------- | ----- | --------------- | ---- | ----------------------- | --------------------- |
| Melee   | 448   | 561 s           | 23 s | 33 -> 33                | 440 / 448             |
| Dungeon | 261   | 321 s           | 17 s | 2 -> 4                  | 259 / 261             |

Whole run for Melee (page load, check-spot pictures, map): 586 s -> 45 s. The spots that flip sit at the threshold or
have the camera against a wall (the old camera was still swinging after 0.6 s; the new one is settled). With no arena
argument it surveys only the arenas whose bake / lights / grade changed since their last survey (`all` for every one).
Tried and dropped: a coarse grid with refinement around failing spots (17 % faster again, missed 3 of 33 failing spots).

## Tests and checks

- `pnpm test` runs test/run.ts on 6 workers (tools/testpar.ts; test/select.ts deals the tests out by their last
  measured time). `pnpm test <pattern ...>` runs the tests whose name contains a pattern, `pnpm test @ui` a test file.
- `pnpm check` runs typecheck, tests and prettier side by side, prettier with its cache. Loaded machine: 211 s -> 76 s
  (tests alone 91 s serial on an idle machine; the floor is the longest single test, 23 s).
- `pnpm check --changed`: only the test files whose imports (transitively) include a file that differs from master,
  prettier on the changed files, the whole typecheck. A UI-only change runs `@ui`-style suites in seconds; a change
  under src/sim runs everything.
- `pnpm check --release`: everything plus the draft-lightmap gate (docs/deploy.md).
- Sim tools (tools/lib/memo.ts): `flowcheck` and `pickups` run each arena as its own process (four at a time) and
  replay an arena's output and files when neither its definition nor any imported source changed (Dungeon flowcheck
  46 s -> 0.9 s, pickups 29 s -> 0.7 s); `hitbox` caches its measurements (7.9 s -> 0.9 s). `pnpm soak all` and
  `bots2.ts all` default to 45 s / 30 s and one seed (numbers are per bot-minute; give secs and seeds for the long
  run).
