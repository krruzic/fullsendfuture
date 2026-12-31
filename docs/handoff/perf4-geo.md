# Perf 4: what is drawn, and how it is submitted

**On master. On the 3400G, four views: a win in five of six arenas measured (+0.8 to +2.7%), Plaza loses 1.0%. Two views: +2.2%.**
Triangles are 14 to 35% down in nine arenas, draws hardly (0 to 4%). The picture is the same as far as the build itself repeats.

## Measured on the 3400G

Owner's settings, 900 frames, two pairs a line (the last: three). "Before" was the merge base with master each time (its id was
checked). The stack grew during the night, so the lines are not of one build.

| arena     | stack 560f39c | without beams, a38e69a | + `wear`, 9b67f0c | + small ones whole, ba3371d | two views, 560f39c |
| --------- | ------------- | ---------------------- | ----------------- | --------------------------- | ------------------ |
| stadium   | +2.7 +-0.0    |                        | +2.3 +-0.0        |                             | +1.7 +-0.4         |
| hirise    | +2.1 +-0.3    | +1.4 +-0.4             | +2.2 +-0.3        | +1.4 +-0.2                  | +2.7 +-0.4         |
| downtown  | +1.5 +-0.3    |                        | +2.6 +-0.2        |                             |                    |
| roadkill  | +1.3 +-0.0    |                        |                   |                             |                    |
| dungeon   |               | +2.0 +-0.2             |                   |                             |                    |
| melee     |               | +0.8 +-0.4             |                   |                             |                    |
| **plaza** |               | **-0.6 +-0.0**         | **-1.2 +-0.4**    | **-1.0 +-0.4**              |                    |

- Merged is ba3371d, rebased. In that very form only Plaza and HIRISE were measured. **Tundra, Atomic and Station: never.**
- The slowest frames gain more: p99 in HIRISE 56 -> 23 ms, Downtown 68 -> 25, Road Kill 40 -> 21, Stadium 102 -> 64. From 900 frames each,
  so read them as a direction.
- **Plaza is not explained.** Its GPU time falls by 0.2 ms like the others', but there a frame waits for the main thread, which takes
  0.1 to 0.2 ms longer (`cpu`: +0.15 in `render.other`, +0.03 in the culler). Two guesses of mine (uploads a view, herds not worth it) were
  fixed and did not cure it. Switched off one at a time: the bodies' shadow index -0.6 +-0.1 and the wheels' culling -0.5 +-0.4 (both help
  Plaza); herds +0.7 +-0.7 and hidden lamps +0.3 +-0.8 (no answer). Next to try: herds off in Plaza, five pairs.

Alone: wheels HIRISE +1.0 +-0.5, Plaza -0.6 +-0.3; herds Downtown +0.8 +-0.2, HIRISE +0.7 +-0.5; hidden lamps and parked cars HIRISE +0.7
+-0.1, Plaza -0.2 +-0.1. Decals, and Tundra's roofs, never alone.

**Held**, branch `perf4-geo-held`: headlights' shadow maps cut to the beam. Dungeon +0.5 +-0.1, Plaza by night -0.9 +-0.6. It takes 60 to 160 k
triangles off a night frame, 100 k off every Dungeon frame.

    node tools/perf3400.ts --commit=perf4-geo-held --vs=perf4-geo-held~1 --arenas=dungeon,plaza,hirise --daytime=night --runs=3 --frames=900 --rest=45
    node tools/perf3400.ts --commit=. --vs=. --arenas=plaza --runs=5 --frames=900 --rest=45 --eval='R.cull.herds.forEach(h=>h.whole());R.cull.herds=[]'

## What a view leaves out now

| what                                                                                                                  | how                                                                                                          | since  |
| --------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ | ------ |
| arena, surroundings, dressing that stand still                                                                        | tree over runs of up to 64 triangles: outside the view, facing away, **hidden behind the arena's big faces** | before |
| whole cars                                                                                                            | a 5 m ball, the same tests                                                                                   | before |
| streets' cars, their lamps, tree cards, gondolas, the Stadium's front rows (`herds.ts`)                               | cells of 24 m, the same tests; each view gets the instances in cells it can see                              | now    |
| parked cars, edge lamps' models                                                                                       | a ball each, the same tests                                                                                  | now    |
| floor decals from 600 triangles                                                                                       | outside the view, facing away; not behind walls (they are pulled forward and may show through)               | now    |
| Tundra's roofs and ice, the Stadium's flags                                                                           | the tree, boxes larger by how far the shader moves them (`userData.reach`)                                   | now    |
| wheels in the depth pass before the occlusion                                                                         | a ball each against the view. Every wheel was drawn twice in every view, one of the two thrown away          | now    |
| cars in shadow maps that are not in use                                                                               | drawn once a map in use, not always twice                                                                    | now    |
| **not cut**: car bodies' own triangles, effects, sky, ooze, trees behind walls, anything under 3,000 triangles a herd |                                                                                                              |        |

### Occlusion culling: what there is, and what "real" would add

What there is **is** occlusion culling, by geometry: the 24 biggest-looking faces of the arena cast "umbras", and what lies wholly in one or
in several together is not drawn. It misses what small or many-cornered things hide together. **I built nothing beyond it.** What a perfect
one, cluster by cluster, could still take off (`tools/vis.ts`, 40 chase-camera poses, thousand triangles a view):

| arena    | sent by the culler | holding a visible pixel | could still go | four views, three passes                                      |
| -------- | ------------------ | ----------------------- | -------------- | ------------------------------------------------------------- |
| hirise   | 41                 | 7                       | 34             | at most 170 of the arena mesh's 230 k; the rest is drawn once |
| downtown | 62                 | 18                      | 44             | at most 85 k of the arena mesh, 150 k of the others           |
| dungeon  | 29                 | 9                       | 20             | at most 240 k                                                 |
| station  | not measured       |                         |                |                                                               |

- These are limits, not forecasts: part of "sent" is the margin that lets an answer live for some 20 frames.
- At 1.5 ns a triangle on that machine (perf3-map) the Dungeon's 240 k are 0.35 ms of GPU at the very most, half of it more likely. **No pixel
  shading is saved**: the arena's depth goes down first. And with four views the main thread is the limit.
- Ways, by worth: (1) sets worked out ahead per place (Dungeon, Station: rooms and storeys): nearly free per frame, a day or two of work,
  a bake step, some 100 KB an arena, and wrong for cameras outside the places sampled; (2) more or merged occluders: no new code path, walk
  time in the worker; (3) the last frame's depth read back: a frame late, so things pop in at corners; (4) occlusion queries: a draw each,
  the thing we have too many of. I would do (1) for the Dungeon only, after the own path, if the GPU is the limit again.

## For `ownpath`

**The culler's output** (`src/view/cull.ts`). `cull.view(n, cam, depth)` before a view, `again(n)` for its picture, `end()` after. In between:

- `items[]`: `mesh`, `first` / `count` (in numbers, uint32) into **the view's own index buffer** (`views[n].buffer`); `firstFlat` the same by
  position alone (only where `flat >= 0`), for depth passes; `count` 0: do not draw. One `drawElements(TRIANGLES, count, UNSIGNED_INT, first * 4)`
  a mesh, over the mesh's own vertex buffers. Take these and drop the hooks (`drawElements` patched, `onBeforeRender`, layers).
- **All four views in one submission**: `first` / `count` differ by view, so one draw cannot serve all four unless the lists are joined. Raw runs
  are in `views[n].now`: `runs` (first triangle, how many) between `at[i]` and `at[i + 1]`. Joining sends some triangles to views that do not show them.
- `views[n].turn` changes with the answer, about every 20 frames: record per-view command lists against it. `views[n].now.shut`: a byte per herd
  cell and watched ball, 1 = hidden; `known(watched, n)` gives your stretch of it, or null where this frame's is not there yet.
- Never draw a mesh as many short ranges on Navi 10 with RADV, multi-draw or not (perf2-cull.md): pixels go wrong now and then.
- **Never reorder triangles** where colour or normals are written: at equal depth the later one shows. I tried it inside leaves for the pass
  before the occlusion: HIRISE, Plaza and Road Kill changed. Depth alone may (`reuse.ts`).
- A run is allowed 128 hidden triangles (`GAP`). 24 sends 5% less but drew HIRISE pose 118 differently in 5 runs of 5. The same triangles were in the
  list (checked on the CPU: 37 million left out, none visible), so I put it down to that driver fault; not proven.

**Batches**: per view, one interleaved instance buffer each: `herds.ts` (filled only when the set changes, some 1 to 3 fills a frame in all),
`edgeMarks.ts` `Batch` (edge lamps, trees, parked cars), `wheelBatch.ts` (view-space matrices: truly per view). For one submission: herds and `Batch`
hold world-space numbers, so a view number an instance is all they need; wheels need world matrices instead.

**What your path makes redundant**: `wear.ts` (three.js's memory of a draw), the hooks in `cull.ts`, `herds.ts` `show` / `whole` swapping
geometry (keep `find` and the cells). **Keep**: the trees, walker, worker, cells, `reach`, `casters.ts` (shadow and depth stand-ins; its one buffer with a
stretch per view is already the shape you want).

I built no own path for static draws. The nearest thing is that every static mesh is already one draw out of one shared index buffer; vertex
buffers are still each mesh's own, and formats differ.

## Counts

`node --experimental-transform-types tools/geocount.ts [arena] [--players=2] [--by=mesh] [--vs=<tag>]`: the same frozen frames on any machine.
Thousand triangles a frame, all passes, master 25f9a81 -> a38e69a (the last commit adds under 2% back in Plaza, HIRISE and Road Kill):

| arena    | 4 views, day        | 4 views, night      | 2 views           | vertices, 4 views   | draws      | MB: textures / vertices / index / targets |
| -------- | ------------------- | ------------------- | ----------------- | ------------------- | ---------- | ----------------------------------------- |
| stadium  | 1108 -> 719 (-35%)  | 1166 -> 795 (-32%)  | 501 -> 362 (-28%) | 1519 -> 1065 (-30%) | 242 -> 239 | 707 / 35 / 3 / 34                         |
| melee    | 1063 -> 843 (-21%)  | 1130 -> 908 (-20%)  | 434 -> 365 (-16%) | 1409 -> 1250 (-11%) | 311 -> 311 | 854 / 26 / 2 / 29                         |
| tundra   | 1446 -> 1140 (-21%) | 1669 -> 1361 (-18%) | 725 -> 626 (-14%) | 2451 -> 2184 (-11%) | 236 -> 231 | 625 / 68 / 4 / 29                         |
| atomic   | 1141 -> 914 (-20%)  | 1238 -> 1008 (-19%) | 497 -> 428 (-14%) | 1463 -> 1318 (-10%) | 276 -> 277 | 622 / 40 / 3 / 29                         |
| downtown | 1505 -> 1074 (-29%) | 1618 -> 1168 (-28%) | 653 -> 487 (-25%) | 2463 -> 1869 (-24%) | 330 -> 327 | 653 / 70 / 6 / 29                         |
| plaza    | 1187 -> 909 (-23%)  | 1331 -> 1046 (-21%) | 526 -> 431 (-18%) | 1824 -> 1534 (-16%) | 313 -> 308 | 760 / 52 / 4 / 29                         |
| roadkill | 1430 -> 984 (-31%)  | 1604 -> 1129 (-30%) | 531 -> 336 (-37%) | 2294 -> 1696 (-26%) | 295 -> 291 | 730 / 55 / 3 / 29                         |
| dungeon  | 1506 -> 1292 (-14%) | 1506 -> 1292 (-14%) | 584 -> 509 (-13%) | 2678 -> 2515 (-6%)  | 269 -> 260 | 428 / 47 / 3 / 28                         |
| hirise   | 1483 -> 995 (-33%)  | 1672 -> 1166 (-30%) | 701 -> 524 (-25%) | 2542 -> 1923 (-24%) | 331 -> 318 | 874 / 91 / 6 / 29                         |

By day, mean: cars' depth pass 376 -> 186, surroundings 147 -> 66 (seen by no pixel: 67 -> 12), dressing 71 -> 41, shadows 206 -> 178. "Vertices" is an
upper bound (no reuse counted). Textures are with 4096 car sheets, more than a player has; other megabytes moved by 5 at most. **Station is not
counted**: its trains never hold still, which the frozen-frame tool needs.

## Is the picture the same?

- `tools/culltest.ts` (culling on against off, in one page; it had rotted and is repaired: use it with reflections off): ten arenas, 100 to 1,100 poses
  each. Plaza and HIRISE exact in the final runs, Road Kill and Station 0 to 2 poses a run. Stadium, Melee, Tundra, Downtown and the
  Dungeon have 10 to 25 poses with a few pixels off; **master has as many**, in Downtown the same ones.
- Old and new wheels, shadow maps, lamps and parked cars in one page, 40 moments, nine arenas by night, three to five by day with two views:
  no more pixels differ than between two drawings of the old way.
- Not compared: pixdiff between builds (on master its pictures do not hold still: up to 1.3 million pixels change by themselves).
- The merged form itself, rebased: culltest on five arenas (Plaza, HIRISE, Road Kill exact; Station 1 pose; Dungeon as master), old against new
  on four, simhash 31 matches identical.

## The catalogue

| technique                                     | verdict                                                                                                                                                            |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| frustum, per view, hierarchical               | there; now also for instances, decals, moving shaders                                                                                                              |
| occlusion                                     | there by geometry; more: above                                                                                                                                     |
| back faces, by cluster                        | there. Off for lamps' maps                                                                                                                                         |
| small props by size on the screen             | not done: what is under a pixel still flickers in; lamps, trees and parked cars have their distances                                                               |
| shadow casters per view                       | maps not in use: done. A car's map is always in its own driver's view                                                                                              |
| world outside the walls                       | herds and trees do it by themselves now; Stadium and Melee keep their hand-made switch                                                                             |
| LOD for cars                                  | no: a body is 11,000 triangles at any distance, and no switch was tested. The largest thing left: 174 k in the views, 180 k in shadows and depth                   |
| impostors, far backdrop                       | no: 11 k a frame in all                                                                                                                                            |
| merging per material and cell                 | no: more draws or fewer cuts; perf3-D measured 0 to 1.5% for the depth pass                                                                                        |
| instancing                                    | there wherever things repeat; not looked for further                                                                                                               |
| multi-draw                                    | no: the driver fault above                                                                                                                                         |
| quantised vertices, interleaving              | not tried: vertex data is 26 to 91 MB, the arena's formats are its shader's; for `ownpath`                                                                         |
| order for the vertex cache                    | shadow stand-ins of car bodies: 1.22 -> 0.64 vertices a triangle. Not where colour or normals are written                                                          |
| order against overdraw                        | no: depth goes down first                                                                                                                                          |
| one big vertex buffer, fewer vertex arrays    | for `ownpath`                                                                                                                                                      |
| work once for all views                       | herds' cells, wheels' upload: done                                                                                                                                 |
| compressed textures, mips, atlases, streaming | **not worked on.** Seen: sign sheets lie uncompressed (HIRISE 171 MB, Melee 101, Plaza 85). Compressing them changes the picture a little: the owner's word needed |
