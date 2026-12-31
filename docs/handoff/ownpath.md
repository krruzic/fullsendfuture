# Our own way through the scene's draws

Worktree and branch `wt/ownpath`. **On by default in every arena**; `?draw=three` leaves it all to three.js.

## Measured on the 3400G (owner's settings, two pairs of runs, `runs/perf3400/own-*.json`)

|                                      | plaza                       | melee             | hirise                   | all        |
| ------------------------------------ | --------------------------- | ----------------- | ------------------------ | ---------- |
| four views, frames                   | 12.86 -> 12.19 ms **+5.5%** | 12.88 -> 12.90, 0 | 13.58 -> 13.31 **+2.0%** | +2.3 +-1.0 |
| four views, next to no pixels (main) | 11.01 -> 10.49 ms           | 10.40 -> 9.79     | 11.42 -> 10.94           | +4.9 +-0.4 |
| two views, frames                    | +0.5% +-0.1                 |                   | -0.1% +-0.1              | +0.2       |

- Melee's graphics card needs 12.06 ms of its 12.9: nothing on the main thread helps there any more. With two views it is the limit everywhere.
- Instructions of the main thread on the desktop: 20.9 -> 18.3 M (Plaza), 17.6 -> 15.4 (Melee), 22.1 -> 19.3 (HIRISE): -12.5%.

## Why it is not "the arena first"

The brief had the static arena, then the surroundings, then the cars. A census of one frame in all ten arenas (four views, 168 to 351
draws) says the arena itself is **2 draws a view** of some 55, and the rest is spread over 54 to 85 materials with some 180 changes of
material a frame. So there is one path for every kind of material, and the three steps are one.

## How it works (src/view/own.ts)

1. **three.js draws a thing the first time it shows.** That leaves everything ready: program, vertex array, uniforms' places, texture units.
   `learn` keeps them on the object (`Rec`, a `Dress` a geometry) and the material (`Mat`).
2. **From then on it is drawn here**, from flat.ts's list of what shows, in three.js's own order (`sort` is its two comparators).
3. **A value is looked at once a view, not once a material.** Every uniform object is a `Cell`; `look` reads them all, a loop a kind, and a
   change raises the `version` of the materials that read it. A change of material is then one comparison, unless the program had another's.
   - three.js's own materials (Phong, Standard, ...) have uniforms only three.js writes: worked out and read once a frame.
   - Array uniforms stay with submit.ts's `Tables`; the arena's own numbers with its `UniformsOnce`.
   - The camera is one block a view already (vite.three.ts CAMERA).
4. **The culler's answer is used directly**: `first` / `count` into the view's index buffer, over a vertex array of ours a view (`cutOf`), so its
   patched `drawElements` and hooks do not run.
5. Vertex data that changes says so itself (`needsUpdate` puts it on a list), instead of every geometry being asked in every view.

**Both ways keep the same notes.** Uniforms are sent through three.js's own setters, state and textures through its `state`, vertex arrays
through its `bindingStates`. So either may draw after the other, and anything new, changed or odd goes to three.js for that one draw, in its
place in the order. The hooks are in vite.three.ts (`OWN`, `OWN_CORE`).

## What three.js still does

- Loading, compiling, the scene, lights' numbers a view, the first draw of everything, and any draw whose material, program, lights, fog or
  environment has changed since (`valid`).
- For good: points (the Dungeon's embers), skinned, morphed and batched meshes, wireframe, lists of materials, see-through things drawn twice for two sides, uniform groups,
  rows of textures in one uniform. But for the points the battles have none of them today.
- Everything outside the views' picture: shadow maps, the depth pass before the occlusion, post, probes, insets, menus.

## When an arena is taken down

`Game.newMatch` calls `OwnPath.drop()` before anything is freed: draw entries, values, what programs that live on remember, our vertex arrays and
pending uploads all go, and everything is learnt again. Two rules, both broken until 2026-12-30 (a deploy was stopped for it):

- **A view's list is used once.** Where the tree has changed since `Flat.sync`, three.js walks it by itself and `Flat.project` does not run; the
  list left from the view before was then drawn again, of an arena already freed.
- **What outlives an arena must not point into it**: programs, uniform objects, cars' materials, the reused `Entry` objects.

`tools/leakcheck.ts` (in `pnpm check --release`) goes from arena to arena on every preset, through the menus with photo mode, replay and results, and on a slow
line; it fails on any WebGL error, on a freed thing used, and where our path holds more memory than three.js.

## Adding a material

Nothing to do. Two things to know:

- An `onBeforeRender` may write to **its own mesh's** material; that material is looked at again after it.
- Members of three.js's own materials (`color`, `map`, blending, `depthWrite`, ...) count **once a frame**. Only `opacity` may be set for each
  view. ShaderMaterials' uniforms may change at any time between views.

Then `node --experimental-transform-types tools/owncheck.ts <arena>`: every draw is made ready our way and handed to three.js, which sends
whatever was forgotten; then the same moments drawn by both and compared by pixel, beside three.js against itself.

## The graphics card's 0.05 to 0.1 ms

Until 64563b84 the path sent 18 uploads a frame for things nobody saw, and Tundra, Station and Dungeon were 0.5 to 0.9% slower than with three.js. Since
then, on the 3400G, two pairs an arena (own-now, own-back; ms a frame, own against three.js): Dungeon 12.11, 12.12 against 12.08, 12.06; Station 18.19,
18.22 against 18.16, 18.16; Tundra 13.95, 13.94 against 13.93, 13.93; the card's time +0.01 to +0.06 ms. So level but for some 0.3% in the Dungeon and the Station.

- The vertex arrays are not it: with three.js's own (`R.own.rebind = true`, own-rebind) the card takes the same, 11.79 / 11.79, 17.26 / 17.22 and 13.07 / 13.08 ms.
- One frozen frame each way sends the same draws, state, uniforms and textures; the desktop's card takes the same time over both.

## Is the picture the same?

`owncheck` holds reflections and shadow maps still and draws one moment by three.js, ours, and three.js again. Ten arenas by day and by
night with four views, by day with one and two, and LOW, MOBILE, MEDIUM, ULTRA: 80 runs of 20 moments. No call was missed. In nine arenas at most
45 of a picture's pixels are over 2 levels. **Station differs by up to 427, and by itself as much**: `--control` (three.js in our place)
finds more moments there than our way does (19 and 12 of 60). Cars seen as ghosts, and rematches (tools/marathon.ts), too.

Without holding those two still the comparison is useless: a new shadow map between two drawings looks like a fault.

## For tools

`gl.renderBufferDirect` sees only what is left to three.js. A tool that wraps it sets `renderer.own = null` first (or `?draw=three`).

## All views in one submission: built as a prototype, not worth it

Branch `ownpath-joined` (one commit on this path, `src/view/joined.ts`, `?draw=joined`), **not merged**: no gain, and the picture is not equal.

How: all views are looked at first. A solid thing that two or more show goes out in one `WEBGL_multi_draw` call with a draw for each of those
views; `gl_DrawID` picks the view's camera, matrices and lights, clip planes hold it to its part of the target. So each view keeps its own part of
the culler's triangles and nothing is sent to a view that cannot see it: better than instancing over four views, no batch has to be decided on. The
shaders are three.js's text with the camera's names changed. See-through things, batches filled for a view, hooks, a ghost or a view in slow motion
go view by view. `WEBGL_clip_cull_distance` is there in Chromium on Mesa's radeonsi (GL and GLES, the 3400G's way), not on ANGLE's Vulkan.

| four views, this desktop, GLES     | plaza    | melee    | hirise   | dungeon  | station          |
| ---------------------------------- | -------- | -------- | -------- | -------- | ---------------- |
| main thread, M instructions: own   | 18.50    | 15.55    | 19.34    | 14.44    | 18.90            |
| the same: joined                   | 18.55    | 15.71    | 19.64    | 14.66    | 18.99            |
| graphics process, M: own -> joined | 42 -> 45 | 43 -> 49 | 46 -> 52 | 47 -> 52 | 71 -> 57 (noisy) |

- About a third of the solid things' calls are left (Plaza 13,826 -> 4,590), GL calls a frame 3,149 -> 2,824 in Plaza (3,366 -> 3,036 Station; counted before
  the last fixes). What that saves on the main thread, 1.4 M, looking at all views first and sending for all of them costs again.
- The graphics card's time here: joined against three.js -0.6 to +2.1%, mean +0.9% over four arenas, two rounds.
- **Not equal**: a position goes through one more rounding on its way to the shared viewport, and the grain of the 11+11+10 bits tips over. By day,
  four views: 330 (Atomic) to 3,000 (Road Kill) of a picture's 921,600 pixels on average, by 23 to 147 levels at worst. HIRISE's worst moment
  (12,953 pixels) and Road Kill's with two views (25,386) are more than grain can explain and were not looked into. The depth pass and the colours of the arena must both be joined or neither, and need `invariant gl_Position`.
- The first use of each shader compiles it in the battle: a real version would need some 35 to 50 more programs at loading.
- **The ceiling on the 3400G** (own path, sim held still, 1.2 ms of the main thread given back): Plaza +0.4%, Melee and HIRISE 0. The card is the limit.
  `runs/perf3400/own-spin*.json`.

What would change the verdict: a machine with a slow processor and a fast card, and see-through things joined too (their order differs by view).

## Precomputed visibility for the Dungeon (perf4-geo's advice)

Not built. This path makes the drawing side easier: a set worked out ahead is only another source of `first` / `count` per mesh and view, and
`each` draws whatever `Item` says, with no hook or shader to change. It does nothing for the hard parts: the bake step, cameras outside the
sampled places, and filling a view's index buffer from the set (the culler's `swap` does that from runs already). The gain is the graphics
card's, at most 0.35 ms by perf4-geo's reckoning, and the Dungeon is a place where that card is the limit.

## The whole round 4 on the 3400G

b0de4809 against fe07622, the owner's settings, one run a cell, 900 frames (`runs/perf3400/rnd4-*`, `rnd2-*`). Uncapped at 1200x676; script, card, late and size
with vsync and the size left to the pacer (the card's ms are at that size, so more pixels cost more).

| arena   | views | uncapped fps   | script ms    | GPU ms       | late %      | settles at           |
| ------- | ----- | -------------- | ------------ | ------------ | ----------- | -------------------- |
| plaza   | 4     | 71.8 -> 82.9   | 12.4 -> 10.1 | 11.9 -> 13.3 | 0.3 -> 0.6  | 1200x676 -> 1440x810 |
| melee   | 4     | 71.9 -> 77.4   | 11.5 -> 9.2  | 12.0 -> 12.0 | 0.6 -> 0.4  | 1200x676             |
| hirise  | 4     | 69.8 -> 75.6   | 12.7 -> 10.5 | 12.9 -> 12.7 | 1.4 -> 0.9  | 1200x676             |
| stadium | 4     | 77.1 -> 81.2   | 10.5 -> 8.8  | 11.7 -> 11.6 | 0.7 -> 0.2  | 1200x676             |
| dungeon | 4     | 81.6 -> 82.5   | 9.9 -> 8.2   | 11.9 -> 12.4 | 0.2 -> 0.7  | 1200x676             |
| station | 4     | 79.9 -> 55.1   | 9.8 -> 12.6  | 11.2 -> 17.8 | 2.6 -> 19.7 | 1200x676             |
| plaza   | 2     | 101.5 -> 104.1 | 8.3 -> 7.6   | 11.4 -> 14.1 | 0.3 -> 0.6  | 1440x810 -> 1680x946 |
| melee   | 2     | 93.2 -> 92.1   | 8.1 -> 7.5   | 10.2 -> 11.9 | 0.3 -> 1.0  | 1200x676 -> 1440x810 |
| hirise  | 2     | 94.2 -> 98.7   | 8.1 -> 7.6   | 10.0 -> 12.8 | 0.2 -> 1.0  | 1200x676 -> 1440x810 |
| stadium | 2     | 94.4 -> 96.8   | 7.9 -> 7.4   | 12.3 -> 12.1 | 0.6 -> 0.3  | 1440x810             |
| dungeon | 2     | 97.9 -> 101.3  | 7.5 -> 7.1   | 11.9 -> 13.9 | 0.0 -> 0.2  | 1200x676 -> 1440x810 |
| station | 2     | 90.8 -> 66.4   | 8.2 -> 8.9   | 11.6 -> 13.6 | 2.6 -> 3.1  | 1440x810 -> 1200x676 |

**The Station cannot hold 60 there with four views**: its card time uncapped is 17.1 ms (fe07622: 10.5). 16.5 of that was there before the flicker layer
(5ff8de3), which adds 0.6 to 0.7. It is another arena than in fe07622, so this is what was built since, not the renderer.

The lone late frame in Melee at about 13.7 s (perf4-cpu.md, "The firsts of a battle"), traced with `--modes=vtrace --warm=1000 --frames=240`: in one of two runs
of 756dd711, in none of two of a4e4d454. Script 10.6 ms, card about 11.4, graphics process done 1 ms before the picture is handed over; then the display
confirms that picture one refresh late (33.3 ms between two confirmations), and Chromium, with its two pictures in flight, cannot start another. Page, graphics
process and card's work are not late. Every trace of 9.4 to 12.4 s has such a frame or two, on both builds. What holds the display up lies outside the browser's trace.

The machine reset itself once in this session, some ten seconds into the idle gap after a run, 60 to 70 C, nothing in its log.

## Still to run

    node tools/perf3400.ts --commit=ownpath-joined --vs=ownpath-joined --query=draw=joined --eval='R.joined=null' --arenas=plaza,melee,hirise --runs=3 --frames=900 --rest=45 --label=joined

Joined is the second, the own path the first.
