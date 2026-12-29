# Perf 3, area C: the day, the probes, the surroundings

**State (2026-12-28): all of it is on master, by the owner's decision, and NONE of it has been measured on the test
machine** (Ryzen 5 3400G), which was in use. The gains below are expectations, not results. The one full comparison made
(label `b1`) is void: the rig served the wrong build for some "before" runs (docs/perf-rig.md); do not use its numbers.
Two of the changes alter the picture a little, and the owner has been told: cars behind the cone of a lamp that is out keep
their protection from the haze, and the clouds.

## Where area C's time went (one build alone, `--modes=deep`: not affected by that fault)

`deep` is new: `fine`, with the surroundings and dressing split per object (`what` in the JSON says what each is). Master
4f0b883, before A's packed target; hour 13 to 14.4, as seed 7 has it. ms of GPU a frame, four views:

- See-through: Stadium's floodlight shafts 0.84, Melee's lamp cones 0.97 and roof shafts 0.92, Atomic's column 0.68,
  Tundra's cones 0.44, Road Kill's sun curtains 0.37, Plaza's cones 0.36. **All but Melee's roof shafts were multiplied by
  lamps that are out at that hour: full price, nothing on the screen.**
- Solid: Stadium's bowl 0.85, Road Kill's traffic 0.58, street vehicles 0.51 Downtown and 0.41 HIRISE.
- Clouds and panorama 0.5, still shadows 0.2 (0.4 to 1.1 every fourth frame), light map strips 0.13.
- A probe's crossfade was 0.4 a frame for 40 frames of 130: most of the probes' average.

## The commits, in order

| commit subject (oldest first)      | expected at the owner's settings                                              | picture                          |
| ---------------------------------- | ----------------------------------------------------------------------------- | -------------------------------- |
| perf3400 `--modes=deep`            | tool only                                                                     |                                  |
| equal vertices sent once           | 1 to 2%, most in HIRISE and Downtown                                          | same                             |
| depth passes by places alone       | 1 to 2%; Dungeon's headlight maps too                                         | same                             |
| unlit glows not drawn              | 2 to 3% by day, **nothing by night** (lamps are fully out 39 to 50% of a day) | same but for the car mask, below |
| clouds: reads only where needed    | about 0.5%                                                                    | same                             |
| light map strips only when changed | 0.3% at most: by day 0.53 to 0.64 strips a frame, not 1                       | see "with time running"          |
| probes in pieces                   | mean 0.5%; the 8 ms frame gone, no wait for the readback: p99, late frames    | bit-exact                        |
| Melee's unlit shafts               | Melee only, by the hour                                                       | same                             |
| panorama only when changed         | about 0.2% by day (0.13 draws a frame, not 0.5)                               | see "with time running"          |
| clouds over 120 frames, not 80     | about 1%                                                                      | **not the same pixels**, below   |

They overlap; together perhaps 5 to 8% by day, less by night.

## Still to be measured, when the machine is free

`git log --oneline --grep=...` finds each commit by its subject above; `C` is one of them, `B` the last commit before the
first of them (the parent of "perf3400: --modes=deep").

    node tools/perf3400.ts --commit=master --vs=B --runs=3 --modes=clean,gpu --label=c-all     (with A's, B's and D's merges in it)
    node tools/perf3400.ts --commit=C --vs=C~1 --runs=3 --label=c-one                          one change: this is area C's own gain
    node tools/perf3400.ts --commit=C --vs=C~1 --runs=3 --daytime=night --label=c-glows-night  the glows commit: expected 0 at night
    node tools/perf3400.ts --commit=master --vs=B --modes=vsync --label=c-late                 late frames; `perGpu.probes` in a gpu run: was 8 ms at worst
    node tools/perf3400.ts --commit=master --vs=B --config=high --label=c-high

**Never quote a total from the rig's own hour alone**: it is noon, which flatters the glows commit. One by one, start with
the glows, places and weld commits. If the strips' or the panorama's shows nothing, take it out again.

## Evidence that the picture is the same

- **Frozen frames** (pixdiff, 9 arenas x 7 pictures x 4 hours: 0.5, 6.7, 13, 17.55; master fc50924 against the stack), with
  the car mask's read and the probes' refresh switched off on both sides: 148 of 252 identical, 103 within 2 levels, 1 with a
  single pixel 3 levels off. These stand still in time: they say nothing about how often a map is redrawn.
- **The car mask is the one real difference.** Additive layers write "not a car" into it, so a cone from a lamp that is out,
  between the camera and a car, took that car's protection from the haze away. Now it does not. Seen at noon in Melee, Road
  Kill, Tundra, Stadium: mostly 1 to 8 levels on cars, up to 74 on a few pixels of a far pickup. It is what carMask.ts
  means to happen, but it is a change; the owner may want to look. As lamps come on it returns gradually.
- **Probes**, 8 arenas: the arena's atlas and each probe's level bit-exact, culled or not, in pieces or whole; the cars' sheet
  bit-exact in all 11 levels.
- **With time running** (30 s each of dawn, day, dusk, night; 4 arenas; against maps drawn for the moment): light map off by
  at most 0.05 level more on the mean than master, the worst texel about the same (over all: master 10.4, here 9.9; Plaza's dawn 7.0 and 9.6); panorama at
  most 0.3 level off by day, where master is exact.
- **Clouds over 120 frames**: finished maps are now carried on at 1875 m, the middle of what one sees, not at the
  layer's foot. Against maps drawn for the moment, at 8, 13 and 17.2 h: mean error 1.95 / 2.27 / 1.72 levels at 120 frames
  as it was, 1.38 / 1.61 / 1.22 on master (80), **1.22 / 1.46 / 1.09 now**. Not looked at in motion by a person.
- tools/daysteps.ts on the whole stack, 60 to 140 s and 270 to 350 s, Stadium, Downtown, Melee: no steps.

This machine (a hint only, HIGH / MEDIUM / LOW, `over=1`): level or a little faster. MEDIUM Downtown looked 17% slower
once; six more pairs had the GPU's time lower each time (3.45 against 3.68 ms). MOBILE, two pairs: level.

**Cost at load** (release builds, the commit before area C's first against its last, four runs each, medians, a busy
machine): building a match on the main thread 446 -> 574 ms Stadium, 892 -> 1253 Downtown, 1012 -> 1266 HIRISE, so 0.13 to
0.36 s more here; page to arena ready 6.7 -> 6.9, 8.2 -> 8.4, 9.6 -> 10.7 s, with runs up to 3 s apart. With the CPU slowed
four times the runs are too far apart to say (Downtown's build 5.7 -> 8.5 s, HIRISE's 6.5 -> 5.7). **Downtown may pass half a
second on the test machine: time it there** (tools/firstload.ts). If it does, weld in a worker, or keep the result.

**After the merge** (master with A's and B's in it, 2026-12-28): Stadium, Melee, Downtown, HIRISE at noon and night, the first
three at dusk too before B's: no WebGL or page errors, glows on by night and off by day; 20 s of clouds: no frame changes more
than 0.17 of a level on the mean, none stands out where a finished map takes over.

## Rejected, and why

- Longer cloud cycles as they were: 40% more error at 120 frames, 75% at 160.
- Still shadows every 8th frame: the sun's shadows would move by a texel at a time, 7 times a second.
- Welding the arena's whole vertices: 0.76 to 0.95 of them are unique (the distances to each face's own edges).
- Merging the front and back of a light shaft into one layer: another picture.

## Left on the table

- **Still shadows over four frames**, drawn into a second map and swapped: takes 0.3 to 0.8 ms off every fourth frame. Needs a
  second 2048 map in the atlas, in `gfx/shadows.ts`, which B is changing; what a larger atlas costs to read needs the machine.
- Instanced vehicles (Road Kill, Downtown, HIRISE: 0.4 to 0.6 ms) are drawn whole in every view: groups by road with a
  frustum test.
- Melee's roof shafts, Stadium's bowl shader and its ground decal (0.5).
- Shaders linked during the battle (map, worst frames 4) are D's.
