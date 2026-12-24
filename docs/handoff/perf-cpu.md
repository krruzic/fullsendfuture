# Performance pass, lane B: CPU / threading (2026-12-23)

Merged: four commits (sim cost x3, HUD x1) and three tools. Parked, not merged: the CPU drivers on a Web Worker
(branch `perf-cpu-worker`). Not done: the simulation itself on a worker (measured, argued below, not built).
**Lane B does not get the game to 2x: at most a few percent of the frame on a desktop, about a tenth on the weak
profile.** The frame is the 3D submission (lane A).

## Where the main thread's time goes (measured first)

4 players, 1920x1080, CPU drivers, vsync off, capture server (`tools/cpuprof.ts`), master before this lane.

| part (stadium)                    | CPU x1, ms per frame (397 fps) | CPU x4, ms per frame (~70 fps) |
| --------------------------------- | ------------------------------ | ------------------------------ |
| 3D render (three.js + GL)         | 1.62                           | 7.6                            |
| HUD draw                          | 0.25                           | 1.5                            |
| sim step + bots (per tick: 60 /s) | 0.06 (0.23 + 0.14 per tick)    | 1.8 (1.44 + 0.56 per tick)     |
| poses + cameras                   | 0.08                           | 0.57                           |
| input poll (Kindling)             | 0.065                          | 0.31                           |
| fx update                         | 0.045                          | 0.34                           |
| sound update                      | 0.003                          | 0.015                          |

- `--bounds` (frame time with one part switched off, paired windows): at x1 switching the HUD off gains 1.5-2.4%,
  the sim 0.3%, input / sound within the noise (+-1.5%); the 3D render is 85%. At x4: HUD 15-18%, sim + bots 13.5%,
  render 78%. So on a desktop nothing in this lane moves the frame rate; on the weak profile the HUD and the tick do.
- GC (`--gc`, trace): 23 scavenges in 8 s, 0.5 ms each (longest 0.66 ms), 1.5 ms per second in total, no major
  collection: **not** the source of p90 / max spikes. Garbage is 86 MB/s = 247 kB per frame (`--alloc`): three.js
  uniform setters 97 kB per frame (setValueM4 38, setValueV3f 30, setValueV3fArray 19, setValueM3 11: lane A's),
  the sim 43, the HUD 31, Kindling's input poll 13.
- The sim in node is 0.06-0.1 ms a tick; in the page the same tick costs 3-4x that (it runs once every six frames
  with cold caches).

## What landed, and what each gave

| commit | what | measured |
| ------ | ---- | -------- |
| car tunings built once | `carTuning()` was called per car per tick (two 217-key spreads), and under rules `Mutators.tune` / `carTune` rebuilt sections per tick; kept now while their inputs stand (checked every tick, so live tuning edits still apply) | sim step in the page at CPU x4 1.44 -> 0.86 ms per tick (-41%); it was 4.0% of the main thread, the check is 0.3% |
| collision queries | `sphere()` (48 a tick) allocates nothing until a contact; `raycast()` skips triangles above / below the ray | node, both commits: step summed over nine arenas 0.883 -> 0.681 ms (-23%), garbage 195 -> 137 kB per tick, step p99 down a quarter |
| nav fields | one heap per grid, no pair per pop | a field 0.73 -> 0.42 ms (stadium), -35..45% everywhere; bots' p99 per tick about 1.0 -> 0.75 ms |
| HUD | health bar as two blits (was 20 rects per view), digits by one lookup, no `closePath` | `Hud.draw` on a fixed frame 0.127 -> 0.109 ms (-15%), canvas calls 348 -> 248 |

Sim cost after rebasing onto master with the boost pads (node, `tools/simperf.ts`, 4 CPU drivers, 30 s, each tick's
fastest of 5 runs; the master run shared the machine with another job, so read the ratio as "about half", not to
the digit):

| arena    | step ms/tick master -> now | step p99 | bots mean | bots p99     | garbage kB/tick |
| -------- | -------------------------- | -------- | --------- | ------------ | --------------- |
| stadium  | 0.071 -> 0.059             | 0.18 -> 0.15 | 0.063 -> 0.052 | 1.13 -> 0.98 | 191 -> 140 |
| melee    | 0.109 -> 0.053             | 0.21 -> 0.09 | 0.101 -> 0.055 | 1.25 -> 0.73 | 201 -> 131 |
| tundra   | 0.184 -> 0.061             | 0.36 -> 0.11 | 0.105 -> 0.042 | 1.84 -> 0.82 | 222 -> 137 |
| atomic   | 0.160 -> 0.056             | 0.31 -> 0.10 | 0.136 -> 0.058 | 1.71 -> 0.75 | 226 -> 138 |
| downtown | 0.114 -> 0.044             | 0.24 -> 0.07 | 0.107 -> 0.043 | 1.49 -> 0.59 | 187 -> 132 |
| plaza    | 0.169 -> 0.051             | 0.67 -> 0.16 | 0.163 -> 0.062 | 1.97 -> 0.80 | 210 -> 136 |
| roadkill | 0.135 -> 0.047             | 0.36 -> 0.09 | 0.186 -> 0.071 | 3.11 -> 1.25 | 200 -> 139 |
| dungeon  | 0.217 -> 0.060             | 0.46 -> 0.10 | 0.106 -> 0.033 | 1.33 -> 0.42 | 245 -> 132 |
| hirise   | 0.314 -> 0.106             | 0.60 -> 0.19 | 0.117 -> 0.049 | 1.17 -> 0.69 | 161 -> 143 |

The earlier, quieter comparison on the pre-boost-pad master (same tool) was 0.883 -> 0.681 ms summed (-23%) for the
first two commits; the truth for the whole set is between a quarter and a half off the step.

**Not measured: frame p50 / p90 / max per arena on a served build, before and after, and the phone preset.** The
machine was shared all afternoon (the same build gave 54-77 fps at x4 from one run to the next); the only frame
numbers here are the ones above from the capture server. Run `tools/perf.ts all` on a quiet machine for the table.

Proof of no change: `tools/simhash.ts` (29 matches x 40 s: every arena under normal rules and every rules preset,
mixed cars and parts, section hashes every 10 s) identical against master before and after the rebase;
`test/perf.ts` for the caches; pixdiff (lane A's tool) on melee and hirise with the HUD commit: 14 pictures, 0 pixels
differ. Input latency: nothing here touches input, the loop or the tick order, so it was not re-measured.

## Parked: CPU drivers on a Web Worker (branch `perf-cpu-worker`, one commit on top of the HUD commit, pre-rebase)

`src/sim/botHost.ts` (worker: its own World stepped on the commands the game stepped on, answers with the bots'
commands for the next tick, a World hash every 64 ticks), `src/app/botBrain.ts` (game side), `src/app/botWorker.ts`,
hooks in `game.ts` (`driver()`, `startBrain()`), `&botthread=0`. No latency is added: a bot's command depends only on
the state before the tick.

- Works: node tests (World hashes identical to bots on the main thread when answers are on time, also with a late
  start and under chaos rules; a late answer holds the command; a hash mismatch or 30 silent ticks hands the bots
  back). In the page it engages; bots on the main thread 0.165 -> 0.005 ms per car per tick at CPU x4 (about 0.6 ms
  a tick with four bots, ~4% of that frame), and the nav grid build (~70 ms) leaves the main thread when the worker
  is ready before the first tick.
- **Why it is not merged:** pixdiff on hirise differs from master by a few levels near the skid marks (41 pixels
  over tolerance in one picture, repeatable), although clip mode never uses the worker and the World's state at the
  shots is identical to master's to the last digit. Cause not found. Also untested: online (it is meant to be off
  there), pause, phones, the built bundle (worker chunk under `/play`), the attract mode.
- Known behaviour change: in a frame that runs two ticks (below 60 fps) the bots hold their command for the second
  one (8% of ticks at ~60 fps under x4). Needs the owner's yes.
- The branch predates the boost-pad merge: rebase it (`bot.ts` end of file will conflict trivially).

## Not built: the simulation on a worker

The frame is input -> tick -> render, in that order. A worker that steps the sim either makes the frame render the
tick before (one tick, 16.7 ms, more input latency: ruled out by the brief) or makes the main thread wait for it
(no gain). Speculating the next tick on held inputs would need an exact World snapshot / restore and misses on every
moving stick. What it could give at best is the step: 0.86 ms a tick at x4 before the later commits (~6% of that
frame), nothing measurable at x1. SharedArrayBuffer and the COOP / COEP headers were therefore not added (they are
only needed for that, and cross-origin isolation is a risk for the landing page's embeds).

## Left on the table

- **HUD by WebGL** (the biggest thing left in this lane on the weak profile: `Hud.draw` is ~10% of the x4 frame, 44%
  of it `drawImage` at 1.3 us a blit, the same from an ImageBitmap). Blocked on the renderer: the back buffer is at
  the render scale, the HUD must stay at full resolution, so it needs a full-resolution final pass (lane A's file).
- Rival markers: two path triangles each (5 canvas calls a triangle); sprites would snap them to whole pixels.
- Kindling's input poll: 0.065 ms and 13 kB of garbage per frame with no pad connected (`readGamepad`,
  `readKeyboard`, `emptyFlags`). Kindling is not ours to change here.
- Sim: the suspension rays and the six body spheres still walk whole grid cells (raycast is 17% of the step); the
  vector maths still allocates (137 kB a tick) but GC is 0.15% of the time, so rewriting the car physics without
  objects was judged not worth the risk to bit-identity.
- Rendering on a worker (OffscreenCanvas): bounded by the non-render share (~15% at x1), and every view reads the
  World directly.

## For lane A

- pixdiff: two saves of the same master tree differ on stadium `quad-b`, `cam0`, `cam1` (wreck debris in other
  places: 31 000 pixels in quad-b). Not from this lane.
- The uniform setters' garbage above.

## Tools

- `tools/cpuprof.ts [arena]`: Chrome CPU profile by part and function; `--timers` (ms per frame and per call for the
  sim step, bots, HUD, input, render), `--bounds`, `--gc`, `--alloc`, `--hud`, `--throttle=4`.
- `tools/simperf.ts [arena|all]`: node, step / bots ms per tick, garbage per tick, final hash.
- `tools/simhash.ts --write=f` on the commit before, `--check=f` after: bit-identity of a sim change.
