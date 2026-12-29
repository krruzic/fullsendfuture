# Perf 3, area D: the main thread

**All of it merged on 2026-12-28 by the owner's decision, none of it measured on the 3400G.** (The one run finished there, `perfd-1`,
was from before 92d1306 and mixed the two builds up: do not use it.)

## Where it stands (development machine, the nine arenas, four views, owner's settings, `over=0.15`)

Per frame, the same 600 frames of the same battle. Instructions are the page's main thread's (`perf stat`, user mode):
they repeat within 1% on a busy machine, where times swung by 40%. **They are not milliseconds**: half the instructions is not
half the time, as waiting for memory and the calls into the browser's GL do not shrink alike.

| arena    | million instructions | GL calls     | uniform calls | draws      | KB allocated |
| -------- | -------------------- | ------------ | ------------- | ---------- | ------------ |
| stadium  | 32.8 -> 16.9         | 3726 -> 2864 | 1888 -> 1089  | 332 -> 297 | 623 -> 479   |
| melee    | 34.1 -> 17.9         | 3783 -> 3009 | 1839 -> 1136  | 388 -> 348 | 699 -> 487   |
| tundra   | 33.3 -> 16.8         | 3528 -> 2724 | 1788 -> 1039  | 306 -> 276 | 731 -> 459   |
| atomic   | 30.7 -> 16.5         | 3497 -> 2763 | 1683 -> 1018  | 324 -> 287 | 601 -> 447   |
| downtown | 33.1 -> 17.5         | 3694 -> 2960 | 1715 -> 1060  | 369 -> 324 | 583 -> 451   |
| plaza    | 31.3 -> 16.5         | 3628 -> 2851 | 1809 -> 1073  | 331 -> 308 | 582 -> 439   |
| roadkill | 39.2 -> 18.6         | 3731 -> 2843 | 1892 -> 1061  | 340 -> 309 | 906 -> 459   |
| dungeon  | 28.6 -> 16.2         | 2819 -> 2136 | 1393 -> 786   | 273 -> 232 | 769 -> 655   |
| hirise   | 35.1 -> 19.7         | 3520 -> 2885 | 1630 -> 1040  | 353 -> 328 | 682 -> 505   |

Other presets, measured with the stack up to 0c3c5c0, Plaza / HIRISE: MOBILE one view -10 / -15%, LOW four views -14 / -23%,
MEDIUM two views -42 / -34%, HIGH one view (Plaza) -33%.

On the test machine, baseline before any of it (4f0b883, `clean --over=0.15`, two runs): stadium 12.0, melee 14.2, tundra 13.4,
atomic 13.3, downtown 14.0, plaza 13.2, roadkill 13.2, dungeon 11.7, hirise 14.3 ms. A has merged since: measure master again.

## What was merged, oldest first

By the start of each commit's title (hashes: `git log --oneline --grep=perf3-D`). Expected gains are guesses for the 3400G,
`clean --over=0.15`.

| commit                    | what                                                                                                     | expected          |
| ------------------------- | -------------------------------------------------------------------------------------------------------- | ----------------- |
| The lit materials' shared | lit materials' tables compared once a frame, sent once a program, only when changed (submit.ts `Tables`) | -2 to -2.5 ms     |
| three.js: remembered      | three.js remembers what it worked out for a draw (vite.three.ts, edits its text as it is bundled)        | -0.5 to -0.8      |
| The battle's shaders      | shaders, buffers, vertex arrays made before the battle (`Renderer.rehearse`)                             | stutter only      |
| A see-through two-sided   | a two-sided see-through mesh is two meshes (Melee's skyline)                                             | -0.3, Melee       |
| Sound: a parameter        | sound: a parameter already on its way there is left alone                                                | -0.05             |
| Sim: the tick's           | sim: tuning check looks at the copied sections, once for all cars                                        | -0.1              |
| Hidden wreck pieces       | hidden wreck pieces wait outside the matrix pass                                                         | -0.03             |
| The depth pass leaves out | **picture:** hidden car parts no longer drawn into the views' depth                                      | -0.1              |
| The scene as a list       | the scene as a list (flat.ts): matrices and bounds once a frame                                          | -0.2 to -0.4      |
| Every array uniform       | every array uniform of the scene, not only the shared ones                                               | -1 HIRISE, -0.2   |
| Edge lamps                | edge lamps gathered once a view                                                                          | -0.2 to -0.3      |
| The render scale          | **picture:** render scale found in the first second, not in eleven                                       | start of a battle |
| A car's small parts       | a car's small parts are one mesh in shadow and depth passes                                              | -0.2 to -0.3      |
| Nothing links after       | the passes, the grade and the results' stage compiled behind the card too                                | first frame       |

The two marked **picture** show something else than before; the owner was told and said to merge.

- Hidden parts: a part that had shown once (wings, a missile, the cowl) went on darkening what was round it while hidden.
- Render scale: same final size, reached sooner (simulated, a card like the 3400G: 0.625 after 0.8 s instead of 10.8).

## To measure when the machine is free

`B` is the commit before the first of these on master (`git log --oneline --reverse --grep=perf3-D | head -1`, its parent).

    node tools/perf3400.ts --commit=master --vs=B --over=0.15 --runs=2             all of it, nine arenas (if nothing else has merged since)
    node tools/perf3400.ts --commit=<any one> --vs=<it>^ --over=0.15 --runs=2      one commit alone
    node tools/perf3400.ts --commit=master --vs=B --modes=clean,vsync              fps and late refreshes at the real size
    node tools/perf3400.ts --commit=master --vs=B --modes=settle --warm=0          the first seconds

Commits that are strictly less work need no run of their own: the two-sided split, sound, sim, edge lamps.

## Does the loading card compile everything?

It did not: 17 to 23 programs still linked after the card in every battle, on its first frame (occlusion, blurs, bloom, the
grade) and on the results' own small 3D stage. Now none, by `node --experimental-transform-types tools/lateshaders.ts`:
55 battles at HIGH, and CHAOS at MOBILE, LOW, MEDIUM and ULTRA. Every rules preset, meteors, lava, the ring, the hill, the bomb, tag and juggernaut, roulette, teams, the
hours of the day, nine arenas, every car in each of its four special liveries; each weapon fired and gone off, shields,
invisibility, pickups, low health, lost wheels, wings, wrecks, respawn flights, the announcer on, the end and its results.

- The announcer's subtitles and the HUD's text are the page's or the HUD's one shader: nothing to compile.
- Special liveries were tested through a dev URL, which has no results screen; their results' shaders come with `CarStage.warm`.
- Not covered: online battles, a skin that arrives over the network after the card, pages with a lost context.
- three.js forgets a shader with the last material that used it: `CarStage.spare` and the studio's kept rooms are there for that.
- Chromium's default (OpenGL) compiles side by side. **Cost, loading card, development machine, medians of five:** +0.10 to 0.18 s
  (Stadium 2.74 to 2.87, Downtown 3.43 to 3.53, HIRISE 4.18 to 4.37), +0.03 to 0.13 s where it cannot. Not timed on the 3400G or a phone.

## Seen on the way, not from here

- HIRISE lost the WebGL context while loading, on ANGLE's Vulkan without the browser's own (`--use-angle=vulkan` alone: flags no
  tool of ours uses). Its signs' 2D canvas wanted a 1.2 GB surface. Fixed: src/view/sheet2d.ts.
- Plaza's lawns (fa456cf) take about 3.5 s of the main thread while loading (`lawnMap`): the card stands 7 s instead of 3.3.

## Proof

- pixdiff, nine arenas by night and by day, against master with A, B and C in it: 116 of 126 identical. The rest: Tundra as above, twice; the other
  eight by 3 levels at most, in 2 pixels or fewer over the tolerance (equal depth, c992397).
- simhash: 30 matches identical. `pnpm check --changed`: 349 tests pass.
- Programs linked in 40 s of battle after the start: none in nine arenas (before: 1 to 7, five at once for HIRISE's ghost, whose
  drawing leaves out the lift's point light).
- Not done: online, phones in hand, `pnpm check --release`, a marathon (the rehearsal runs once a match).

## For the others

- **Array uniforms of what is drawn in the scene must not be written between two views** (between frames is fine). Scalars and
  vectors may.
- **A mesh's geometry attributes** change through `setAttribute` / `deleteAttribute`, not by assigning into `attributes`.
- A new three.js that moved something stops the build in vite.three.ts with the name of the edit.
- B: casters.ts has a fourth material a pass (`RIG`), and `trio()` returns it. `Casters.forView` follows what shows.
- A: `render()`'s `before(i, picture)`; `packed.begin` is skipped in the rehearsal, or its level starts elsewhere. `pace()` has `seek()`.

## Tried and dropped

- **All that stands still in one draw of the depth pass** (branch `perfd-solids`): most of that pass's draws are car parts. 0 to
  1.5% of instructions for a second buffer of places.
- **Rendering in a worker**: the sim and HUD are a tenth of the main thread, and input would be a frame later.
- **Garbage**: half a megabyte a frame, 0.5% of the time.
- **Dropping repeated GL calls below three.js**: perf3-map.md had measured nothing gained.

## Left on the table

- One draw for props of one material (some 24 draws a frame, perhaps 3%): the way of `perfd-solids`, now that C's culler is in.
- The camera's matrices as a uniform block: 300 calls a frame.
- Of Plaza's 17.3 million instructions before the last three commits: the views' own drawing 8.0, stand-ins 1.4, edge lamps 0.9,
  sim and bots 0.85, day 0.6, HUD 0.35, sound 0.3.
