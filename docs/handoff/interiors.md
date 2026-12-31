# Rooms behind the windows (2026-12-31)

To confirm on the 3400G (not run), windows against none, about ten minutes:

    c() { git log --format=%h -1 --fixed-strings --grep="$1" master; }; node tools/perf3400.ts --commit=$(c "Station's surroundings may take 17 draws") --vs=$(c "Rooms behind the windows (?interiors=1)")~1 --arenas=downtown,plaza,station --runs=2 --frames=900 --rest=45 --label=interiors

Pictures: `runs/interiors/final/` in the main tree (13 h and 22 h; `past-<arena>-<hour>.mp4`), `final-low`, `final-mobile`, `before`.

## Where

| windows                                 | how many     | set        | code                                                          |
| --------------------------------------- | ------------ | ---------- | ------------------------------------------------------------- |
| Downtown's shops                        | 150 bays     | `downtown` | `downtownFronts.ts`, panes in data/interiors.json             |
| Downtown's street wall over the ground  | 25 buildings | `wall`     | `downtownWindows.ts`                                          |
| Plaza's office tower, lobby and offices | two faces    | `plaza`    | `towerRooms` in `plazaDress.ts`                               |
| Station's shops across the street       | 173          | `station`  | `shop` in `env/stationOut.ts`                                 |
| Station's storeys over them             | 1,472 bays   | `station`  | `env/bays.ts` (its own shader, `ROOM_GLSL` and its own glass) |

Left as they are: Station's hall windows (real), Plaza's galleria, HIRISE, Melee, Road Kill, Tundra, Atomic, the Stadium's suites, all towers of the towns.

## How it works (src/view/interiors.ts)

1. **The ray** goes from a flat pane into a box room; its way is worked out per corner, in the room's own measure.
2. **An empty shell** in one-point perspective (back wall = the middle half): one projection for all five faces.
3. **Two upright cards** hold what stands in the room, each at its depth (`tools/interiors.py` reads it from where things touch the floor).
4. **Glass**: the frame's shade on the room, dust (thick at the foot, in runs), a sheen that wanders, roofs and sky. Head on 10% (shops) to 30% (tower) of it is
   reflection; from some 30 degrees off the wall the reflection takes over, up to 94%. So the cards are hidden where one would see that they are flat.
5. **Drawn before the arena, with depth**: the arena's shader does not run there.

Light: by night a room has its lamp (`lit`, `tone`), by day only the day's share (`gain`), the same for every room, so nothing glows at noon. Which rooms are lit:

- shops: all, in the pictures' own colours, as their glow on the pavement was baked;
- the street wall: the arena shader's own dice (`building()` in arenaView.ts), thrown again in downtownWindows.ts. **Change one, change the other**, and the sheets' window
  places (`SASH`, `STEEL`) if the brick is painted anew;
- the tower: the lobby always (it lights the paving), offices by tenant, some 40%;
- Station: a third of the shops shut, with no lamp on the pavement either; half the flats.

LOW and MOBILE: nothing of this is built or loaded; the walls show their flat pictures (Station its boxes, Plaza the facade's rooms).

## Art

Three sheets of 16 rooms (`assets/textures/rooms/`, prompts in tools/prompts/interiors/, raw in runs/gen/interiors): a the shops', b Station's, c QUIK 24, flats, lofts, offices,
lobby. $1.17 in all (SPEND.md "interiors:"). A new room: add it to a sheet, `python3 tools/interiors.py`. The shops' shells are 768 px now (512 before): the side walls' shelves
are sharper. What stands along a side wall belongs in the shell, not on a card (QUIK 24's counter).

## Cost

Raven (the 3400G's chip), Mesa's compiler, owner's settings:

| shader               | registers  | waves     | code, bytes      |
| -------------------- | ---------- | --------- | ---------------- |
| Downtown's arena     | 84, as was | 3, as was | 40,604 -> 39,708 |
| Station's arena      | 64, as was | 4, as was | 37,436, the same |
| Plaza's arena        | 84, as was | 3, as was | 40,284, the same |
| the panes with glass | 48         | 5         | 3,184 to 3,268   |
| Station's bays       | 48, as was | 5, as was | 5,848 -> 5,436   |

A pane's pixel: four texture reads, 13 or 14 uniforms. Without the glass it was 28 registers and nine waves.

| four views at the windows     | Downtown       | Station        | Plaza        |
| ----------------------------- | -------------- | -------------- | ------------ |
| this desktop's card, ms, 13 h | 2.48 -> 2.50   | 2.28 -> 2.28   | 1.83 -> 1.80 |
| ... 22 h                      | 2.69 -> 2.69   | 2.35 -> 2.34   | 1.94 -> 1.91 |
| draws a frame                 | 331 -> 339     | 317 -> 319     | 311 -> 312   |
| thousand triangles a frame    | 1,074 -> 1,114 | 1,214 -> 1,211 | 915 -> 916   |
| texture memory, MB            | 653 -> 673     | 844 -> 850     | 760 -> 766   |

(Times: the mean of the four best of 24 rounds in turns; others were using the card. So no difference that can be told.)

## owncheck and the Station

Its "moments that differ" were neither our draw path nor the windows. A floor's mirror takes its colours from the picture before; the tool draws one moment again and again, and in
the Station's marble one mirror shows another, so the picture takes several drawings to come to rest. The tool compared too early: with three.js in our place (`--control`) as many
pixels moved. It now draws until two pictures are the same, then compares: Station 0 pixels in 24 moments. A real difference still shows: only the start is another.

## Where it still breaks

- Shelves and pictures on side walls are painted: flat when close.
- Headlights, blasts and shots do not light the rooms; no marks on the glass.
- The roofs in the glass are made up: not the ones across the street, and no cars in it.
- The street wall's windows have shallow frames: they are painted, only the glass has depth.
