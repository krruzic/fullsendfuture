# The perf rig: frame cost on the owner's test machine

`node tools/perf3400.ts` builds a commit or a worktree, puts it on the test machine (Ryzen 5 3400G, its own Vega 11
graphics), opens it in that machine's Chromium on its real screen, plays a four-CPU battle in four views and prints what
the frames cost. Works from any worktree. The address lives in `docs/perf.local.md` (git-ignored; `host: user@address`,
`key: file`) or `RB_PERF_HOST` / `RB_PERF_KEY`: **never in a tracked file, a commit message or a handoff** (public repo).

    node tools/perf3400.ts --vs=master                      this worktree against master, nine arenas, 3 pairs of runs
    node tools/perf3400.ts --vs=master --arenas=plaza,melee,hirise --runs=2 --frames=900     the quick look (6 min)
    node tools/perf3400.ts --modes=gpu,fine --arenas=melee  where the GPU's time goes: per pass, per kind of thing
    node tools/perf3400.ts --modes=cpu,calls,profile        the main thread's: per pass, GL calls, V8's profile
    node tools/perf3400.ts --modes=clean --over=0.15        next to no pixels: the main thread's own limit
    node tools/perf3400.ts --modes=vsync                    what a player sees: real time, late refreshes
    node tools/perf3400.ts --modes=settle --views=2         the pacer left free, two views: seconds, GPU and late frames a size
    node tools/perf3400.ts --vs=. --eval="R.reflect=()=>{}" what a thing costs: this tree with it off, against itself
    node tools/perf3400.ts --config=high ...                stock HIGH instead of the owner's settings
    node tools/perf3400.ts --status                         who has the machine, who waits

Results: a table, and `runs/perf3400/<label>.json` with every frame. `tools/perf3400/trace.py` and `profile.py` read the
traces and profiles. `tools/perf3400.ts` lists the options.

By hand: `?watch` (`&arena=plaza&seed=7&kills=5`, any rule) opens straight on a battle of four CPU cars in four views.
`?watchmenu` puts the same thing in the menus, as WATCH 4 CPU CARS on the match card, until the tab closes; without it the row
is not there.

## What it holds still

- **The same frames.** `Game.every` gives each drawn frame exactly 1/60 s of game time, and the seed is fixed, so frame n shows
  the same battle on every run and build: 5 s of battle to warm up, then 1500 frames (25 s). Only `vsync` and `settle` run
  in real time. A change to the sim, the bots or the view's random numbers gives another battle: then compare more arenas.
- **The same pixels.** HIGH paces its render scale by the GPU's time (`Renderer.pace`), so a faster build would draw more
  pixels, not more frames. The rig pins it with `&over=0.625`: where it settles here, its floor, in every arena.
- **One at a time.** A lock on the machine, held for a whole command; the next waits its turn. Killing the command frees it.
- **Warm.** A cool machine is up to 3% faster: a `clean` command first plays one run that does not count. One pair of runs
  is no answer (`+-` says `?`): two at least.
- The machine's GPU stands at its top clock (1400 MHz; it is set so there) and the rig keeps the screen awake.

## Reading it

- **`settle` runs from before round 4 did not test the game's pacer**: the rig's own GPU query had taken the place of the
  game's, so the pacer thought the browser had no timer and went by the frame rate alone. Fixed in tools/perf3400/probe.js.

- `clean` has no vsync. Trust its **mean**; its p95 / p99 / worst are mostly the browser's queue filling and draining, which
  a player with vsync does not get. For stutter use `vsync`, or `perGpu` in the JSON of a `gpu` run.
- `js` is wall time and includes waiting for the GPU's queue: in a GPU-bound frame it is as long as the frame. The main
  thread's own need is the frame time at `--over=0.15`.
- The per-pass GPU times add up to about 0.8 ms more than one query round the frame says (0.1 to 1.1 by arena).
- Two builds from the same source files share a build; docs, tests and tools do not count.
- `--eval` and the probe reach into the game by its members' names (`tools/perf3400/probe.js`): rename one and the run says
  `missing` in the JSON, and its time goes to the pass round it.
- **Comparisons made before 2026-12-28 08:20 are not to be trusted**: when Chromium had ended by itself the last build's
  server stayed up, and in some arenas the "before" side was the "after" build again (a gain of about 0 there). Fixed;
  each launch now checks which build is served. `--vs=. --eval` runs and single builds were never affected.
