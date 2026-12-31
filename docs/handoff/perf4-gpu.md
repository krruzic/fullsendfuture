# Perf 4: what it costs to shade a pixel

**Four of six changes are on master, one is held (`perf4-gpu-held`), one is dropped.** One by one on the test machine, in one arena each: the lift's lamp
+2.6% (its first version), four others +0.6 to +0.9%, the flakes nothing. **The 1.5% that HIRISE lost on 2026-12-29 did not come back in any of them, and is not explained.**

## Measured on the 3400G (2026-12-30, night)

Each commit against its parent, one arena, owner's settings, four views at 1200x676, two pairs of 900 frames, 45 s idle between runs.

| change                                           | arena   | GPU ms         | frame ms       | frame rate      | now                  |
| ------------------------------------------------ | ------- | -------------- | -------------- | --------------- | -------------------- |
| Occlusion alone in two half floats (59c89cb)     | hirise  | 12.70 -> 12.67 | 13.80 -> 13.69 | +0.9% +-0.5     | stays                |
| See-through layers, the level a number (29f9f10) | hirise  | 12.67 -> 12.63 | 13.74 -> 13.63 | +0.9% +-0.1     | stays                |
| Arena: samples that weigh nothing                | dungeon | 12.00 -> 11.95 | 12.27 -> 12.20 | +0.6% +-0.3     | **merged**           |
| HIRISE: the lift's lamp, first version           | hirise  | 12.64 -> 12.43 | 13.75 -> 13.41 | **+2.6% +-0.1** | **merged, reworked** |
| Surroundings: no grain read for what has none    | hirise  | 12.63 -> 12.60 | 13.68 -> 13.60 | +0.6% +-0.1     | held                 |
| Cars: flakes only on metallic paint              | plaza   | 10.98 -> 10.98 | 12.86 -> 12.87 | -0.1% +-0.4     | dropped              |
| _the same build against itself_                  | hirise  | 12.65 / 12.62  | 13.63 / 13.64  | -0.1% +-0.0     |                      |
| _the same build against itself_                  | dungeon | 11.95 / 11.95  | 12.24 / 12.27  | -0.3% +-0.2     |                      |

- **Small ones are small**: the same build's own runs lie up to 0.04 ms of GPU time apart. The two "stays" and the held one save no more than that;
  the arena's 0.05 is just over it. Their frame rate rose in both pairs, by more than the controls show.
- **The lift's lamp as merged is not the version that was measured.** That one summed the lamp in 16 bits and moved 4 or 5 pixels.
  Now three.js's own terms run after the other lights instead of before: 84 registers as in the measured one (128 before), and HIRISE's
  21 pictures match as well as two saves of master do. Its gain should be the same; it has not been on the machine.
- **HIRISE's loss**: all six at once against fe07622 had given -1.5% +-0.2 there on 2026-12-29, with 2.3% less GPU time. Apart, the four
  tried there all came out above zero; the arena's and the flakes were not tried there. That comparison ran without idle gaps, on a machine
  that switched itself off soon after; whether that had to do with it nobody knows.
- The first comparison, all six at once, four views, frame rate (GPU time saved): Plaza -0.5% (0.5%), Dungeon +0.2% (0.8%), HIRISE -1.5% (2.3%),
  Stadium +0.8% (0.8%), Melee -0.9% (-0.1%).
- The machine stayed up through all of these runs. In the round before it died in the warm-up of one of mine.
- **Not measured**: two views, night, the lift's lamp as merged, any change in a second arena.

  node tools/perf3400.ts --commit=<c> --vs=<c>~1 --runs=2 --frames=900 --arenas=hirise --rest=45 (`--rest` and `--views=2`: perf4-scale's)

First when there is time: `HIRISE: the lift's lamp is worked out after` in hirise; the held one (`git log perf4-gpu-held`) in plaza and melee.

## What was measured without the test machine

- **Registers and code size** of every program a frame draws, for Raven, by Mesa's own compiler (perf3-B.md "The compiler
  without the machine"), seven arenas. Waves a SIMD before this round: arena 3 (Dungeon 4), cars 3 but **2 in HIRISE**, the
  surroundings' shader 3, Tundra's ice 2 (few pixels), see-through layers 9 to 10.
- **Overdraw** (every fragment that passes the depth test, one sample a pixel, after 10 s of battle, night):

| arena   | layers a pixel | arena's colours | see-through, the largest                                                |
| ------- | -------------- | --------------- | ----------------------------------------------------------------------- |
| stadium | 4.9            | 0.80            | smoke and dust sprites 1.25 + 0.48, ground decal 0.44, light cones 0.28 |
| hirise  | 4.5            | 0.79            | glows 0.45 + 0.34, sprites 0.27                                         |
| melee   | 4.0            | 0.82            | lamp cones 0.70, air 0.60, sprites 0.17                                 |
| dungeon | 3.6            | 0.93            | sprites 0.56, glows 0.20                                                |
| plaza   | 3.6 (day 2.5)  | 0.67            | lamp cones 1.14 (none by day), sprites 0.18                             |
| tundra  | 3.2            | not listed      | 0.14 at most for one draw                                               |

Solid things are shaded about once: the depth pre-pass and the order do their work. Hardly any see-through fragment adds nothing.

- **This desktop's card** (RX 5700 XT) says little here: the same build against itself moved by up to 16% on one picture.

## The catalogue

Shaders

| technique                                  | verdict                                                                                                                                                                 |
| ------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| No read of a sample that weighs nothing    | **done**: the arena's second samples, ground under a patch that covers it, moss; the surroundings' grain is held                                                        |
| Registers, waves                           | **done** for HIRISE's cars, 2 to 3. The arena at 4 waves: perf3-B did what there was                                                                                    |
| A texture for a constant                   | **done**: the scene's level in every see-through layer                                                                                                                  |
| Work times zero                            | dropped for flakes on solid paint: nothing to measure                                                                                                                   |
| Features off at the owner's settings       | nothing left in the arena: reflections are compiled out. Cars test a uniform, which costs next to nothing. Occlusion's picture was sized for reflections: **done**      |
| A variant per arena / quality              | there already (foldUniforms.ts, `passes()`)                                                                                                                             |
| 16-bit maths                               | there where it is safe (perf3-B). Not in the grade: AgX's polynomial has terms of 40 that cancel, in 16 bits several levels off (reckoned, not tried)                   |
| Work moved to the vertices                 | no: what is left varies by pixel or by texture                                                                                                                          |
| Lookup tables                              | no: the grade as a table was rejected in perf3-A; a table for AgX is another picture                                                                                    |
| Lower anisotropy                           | rejected: 16 to 8 changed the arena's pass by under 2% here in four arenas of five (Road Kill 11%, one noisy run), and it is another picture. Not measured on the 3400G |
| Implicit gradients                         | rejected in perf3-B, no faster                                                                                                                                          |
| Splitting the surroundings' shader by kind | not done: more draws, and the main thread is close behind                                                                                                               |

Overdraw and see-through

| technique                                             | verdict                                                                                                                      |
| ----------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| Depth pre-pass, sky last, front to back               | there already                                                                                                                |
| `discard` for empty fragments                         | rejected: there are next to none                                                                                             |
| Tighter sprites                                       | rejected in perf2-shade; the counts agree                                                                                    |
| See-through layers after the resolve, or at half size | not built: smoke behind a car's outline would be cut by one sample, another picture. Here one sample was no faster than four |
| The car mask written only near cars                   | left: it can be exact, at a second draw a layer. Without the mask Melee's two large layers took about 15% less here          |
| Discard in solid shaders (late depth test)            | needed where it is: leaves, fences                                                                                           |

Passes and targets

| technique                                  | verdict                                                                                                                     |
| ------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------- |
| Fewer samples, or no edge pass             | another picture: each catches what the other does not (perf3-map: samples are 17%). The owner's to decide                   |
| Smaller formats                            | the scene and the bloom: perf3-A. Occlusion: **done**. Reflections in 11+11+10 bits: not tried, not bit-exact               |
| No depth in the resolve                    | no way found that keeps the haze (nor did perf3-A)                                                                          |
| Merging grade, edges, sharpening           | rejected in perf3-A: the last two read neighbours of the finished picture                                                   |
| Bloom, occlusion: fewer or separable reads | another picture: the occlusion's blur weighs by depth, which does not separate                                              |
| Occlusion carried over from the last frame | rejected: no motion vectors, and it would trail behind cars                                                                 |
| Static shadows kept, casters culled        | there already (gfx/shadows.ts); triangles are the geometry area's                                                           |
| Once for all views                         | shadows, sky maps, post are. Occlusion, culling and the light's reach differ by view                                        |
| Texture compression                        | layers are BC7. Not: Melee's painted floor (4096 x 4832), the props, the light maps. BC7 there would be close, not the same |
| Mips for the light map                     | another picture                                                                                                             |

## Pictures

pixdiff on GL, against fe07622: six arenas, day and night, four views and two, the owner's settings, and stock HIGH at dusk in three
(147 pictures). At most 6 pixels a picture are over 2 levels, the largest difference 20. **`fe07622` against itself does the same**
in the Dungeon and the Stadium (up to 7 pixels, 21 levels). HIRISE's 4 or 5 pixels, up to 10 levels, were the lift's lamp's first
version. Occlusion and reflections switched in a running battle: the same picture as before at each step.

The two on master alone, on the master they were merged to (9d9e279), three arenas, day, night and two views: 63 pictures, one with 2 pixels
over 2 levels (Stadium, by up to 5).

`quad-b` is "NOT STILL" on master too: something in it moves by rendered frames. Two saves still agree, as they draw the same number.

## Tools

`runs/perf4-gpu/tools/` of the main tree (not tracked): `dump.ts` (every program of a frame) with `rs.py` (its registers on Raven),
`count.ts` (fragments a program), `zero.ts` (those that add nothing), `blend.ts`, `aniso.ts`, `toggle.ts`, `pix.sh`.
