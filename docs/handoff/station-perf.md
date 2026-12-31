# Station's frame cost (2026-12-30)

**To confirm on the 3400G, about 3 minutes, one run each with four views and with two** (compare with the table in ownpath.md: 55.1 fps uncapped, card 17.8 ms,
19.7% late, 1200x676 with four; card 13.6 ms, 3.1% late, 1200x676 with two):

    for v in 4 2; do node tools/perf3400.ts --commit=master --arenas=station --modes=settle --runs=1 --frames=900 --rest=45 --views=$v --label=station-fixed-$v; done

Whether Station holds 60 there is **not measured**: everything below but the first table is counts and this desktop.

## Where it went (3400G, one run each, four views, before the machine was withdrawn; f45a803f against fe07622)

| part                                                   | GPU ms       | script ms                          |
| ------------------------------------------------------ | ------------ | ---------------------------------- |
| the outside: stone, blocks, yard, street and yard cars | 0 -> 4.3     | most of +1.7 in the views' drawing |
| the arena's own shader                                 | 3.67 -> 5.22 |                                    |
| headlights' depth maps, now at every hour              | 0 -> 0.29    | +0.06                              |
| reflections taken again (they draw the outside, too)   | 0.22 -> 0.27 | 0.5 -> 2.7, frames of 200 ms       |

## What it was, and the fixes

1. **The outside never got into the culler.** It is built while files load, after `Culler.add` had run: each view drew it whole. `add` now runs again once the
   dressing is in, and bays and cityCars are herds.
2. **Openings** (`src/view/openings.ts`, cullWalk.ts): from inside the hall what stands outside (`userData.beyond`) is drawn only where one of the 12 windows shows it. A
   window that is out of view or behind something shows nothing; with none in view the sky is left out as well. The joint between vault and wall is an opening of its
   own: a hairline of the eaves shows there.
3. **Headlights' depth maps** cut to the beam (the held commit of perf4-geo, only where `Theme.under`).
4. **Three waves instead of four** in the arena's shader on Raven: `bare0` ("a covered sample is not read") beside the inlay took 84 registers, not 64. Found with
   Mesa's compiler (perf3-B.md); nothing to see on this desktop.
5. A headlight above its cut or past its range is skipped.

A frame, four views by day (`tools/geocount.ts station`, which works here now: the train's light map is left out of "has it settled"):

|                         | 9d9e279 | f45a803f | now     |
| ----------------------- | ------- | -------- | ------- |
| draws                   | 336     | 402      | 315     |
| thousand triangles      | 1356    | 2565     | 1170    |
| ... by night            | 1727    | 2710     | 1208    |
| ... two views           | 620     | 1234     | 553     |
| ... of the outside      | 117     | 1305     | 111     |
| script, M instructions  | 23.8    | 19.5     | 18.7    |
| layers shaded a pixel   | 3.6-3.8 |          | 3.1-3.5 |
| this desktop's card, ms | 3.00    | 3.55     | 3.17    |
| ... two views           | 2.61    | 2.96     | 2.73    |

The 6% left over 9d9e279: headlights at every hour (3.3% of a frame), the flicker map (0.5%); the rest was not taken apart. Plaza's and Melee's times are the same in all three.

## The picture

- **It was wrong before, and is put right**: under our own draw path (on in Station since today) the town outside was lit by the hall's five-fold sky. `temper()` swaps the
  uniforms after the first drawing; own.ts kept the old ones. **Any material whose uniform objects are replaced after it was drawn needs `needsUpdate = true`.**
- Now the own path and three.js give the same picture to the pixel (21 stills: 13, 19, 23 h). Against the base drawn by three.js (17 h, golden, as well) at most 63 pixels of a four-way
  picture are over 2 levels, in the floor's reflections. The reflections were taken whole and then held, or two builds are at different points of their round.
- culltest: 1662 of 1680 poses the same. In 18, on the platforms, 2 to 78 pixels: cracks a pixel wide between its pieces, where a speck of the outside used to shine through.

## Left

- Vertex data is 169 MB (104 at 9d9e279), textures 844 as before; the outside keeps 51 MB of copies in main memory that could go once they are on the card.
- Two draws a view for the live rails' sparks, mostly with nothing to show: their moment comes out of the shader's own dice.
- The 200 ms frames in the reflections' part on the 3400G: their cause was not proven. The outside is no longer drawn whole there, and the desktop shows none in 1,500 frames
  (master: some of 50 ms); look at the late frames when the machine is there.
