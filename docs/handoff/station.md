# Station: the tenth arena, design round (2026-12-29)

**In the menus since 2026-12-30** (docs/decisions.md "Ten arenas"); on the map it stands in the rail yard south-east of downtown. "Hidden" below is history.

**MERIDIAN TERMINAL**, Calgary's grand railway terminal, a made-up one (the fifth meridian runs through the city). Upstairs a
sunlit marble hall, wide and fast, where boost ramps throw you up to ledges near the ceiling. Downstairs three filthy
platforms and two live tracks: jump them, cross them, or shove somebody in. Every 22 seconds or so a train comes through.

_Phase 1 is built (see the end); the plans below are the design round, before the owner's answers._ Pictures: `runs/station/` in the main tree (plans, `concept/sheet.jpg`); small copies of the plans in
[station/](station/). All coordinates: [station/layout.json](station/layout.json).

| plan                                             | what it shows                                      |
| ------------------------------------------------ | -------------------------------------------------- |
| [plan-1-concourse](station/plan-1-concourse.jpg) | upper level, 140 x 150 m, with its key             |
| [plan-2-platforms](station/plan-2-platforms.jpg) | lower level, 140 x 120 m, after the owner's sketch |
| [plan-3-cutaway](station/plan-3-cutaway.jpg)     | heights, flights, one train second by second       |
| [plan-4-stacked](station/plan-4-stacked.jpg)     | both levels in 3D, pulled apart                    |
| [plan-5-where](station/plan-5-where.jpg)         | the spot on the Calgary map                        |

About 35,400 m2 to drive on, both levels together: Melee's size (35,865), under HIRISE (40,167) and Stadium (41,490).

## The layout

- **Concourse.** One 346 m loop with 45 m bends (11-12 s a lap), four piers and three kiosks on the whole floor, no railings.
  Clock kiosk in the middle, evening windows west, ticket booths east, departures board north, shops under a mezzanine south.
- **Four hideaways by boost ramp:** behind the departures board (12 m up: **rocket**), on the ticket booths (8 m: **plasma**),
  the window sill (10 m: power-up), on top of the clock (9 m: power-up). The missile is on the mezzanine, up two drive-up stairs.
- **Six ways down:** four ramps (12-16 m wide, 12.5 degrees), two light wells to drop through.
- **Platforms.** A 76 x 120 m island between the tracks, a side platform beyond each, the east one narrowing to the north. A 372 m
  grand loop takes two jumps and two crossings (about 19 s). Flat boost pads only: 6.4 m under the beams, as in HIRISE.

## The tracks and the trains

- **The track bed kills at any time** (third rail). It is 8 m wide and 1.2 m deep. Knocked in by an enemy in the last 2.5 s: their
  kill, by the KNOCKOUTS rule that falls and lava already use.
- **Three jumps a track**, set at 45 degrees so you take them from a run along the platform. 13 m/s (29 mph) off the lip clears
  the gap; at 11 you are in.
- **One flat crossing a track**: the platform dips to rail level and boards cross the rails. Safe, except when a train comes.
- **A train every 44 s on each track, give or take 5**, so about every 22 s somewhere, never two at once. 80 m long, 28 m/s
  (63 mph), straight through. It is on that track for 7 s; any one spot is blocked for 2.9 s. West runs south, east runs north.
- **Warning:** board upstairs counts down from 12 s; chime, announcer and edge lamps at 8 s; red signals, rumble and wind at 5 s;
  headlights and horn at 3 s.
- **Touch it anywhere and you are wrecked**, roof included. Nothing stops it; shots burst on it. Its roof is 3 m above the platform, so
  a jump cannot clear it: train in, track shut.
- Its place comes from the match seed and the tick count alone, so it is the same on every machine online.

**Is an island behind death tracks good?** Yes, with the crossings. With jumps alone the train would only ever hit cars in mid-air,
and CPU drivers would have one risky way over. The island also has two ramps of its own up to the hall, and nobody comes back to life
facing a track closer than 30 m.

## Questions for the owner

1. **Crossings:** one flat crossing a track as well as the jumps (drawn), or jumps only as in your sketch?
2. **Trains:** straight through (drawn), or should some stop for a few seconds and block the track?
3. **Train roof:** deadly (drawn), or can you land on it and ride it into the tunnel? Riding is a good trick but the riskiest thing to
   build.
4. **How often:** a train every 22 s or so (drawn), or rarer and scarier, about every 45 s?
5. **Railings:** the concept art keeps painting stone balustrades on the ledges. The plan has none, by your rule. Keep it so?
6. **Name and place:** Meridian Terminal, shown as STATION in the menu, where the rail lines meet east of downtown? The other spot is
   downtown on the main line, but there it crowds Downtown's marker (0.4 km).

## Choices made, and the other way

| chosen                                         | instead of                                                                   |
| ---------------------------------------------- | ---------------------------------------------------------------------------- |
| 140 m hall on four piers                       | rows of columns: grander, but pillars in the lanes                           |
| drive-up "stairs" (smooth ramps, brass strips) | real steps: cars bounce and lose speed                                       |
| island 76 x 120 m                              | the square of the sketch: leaves no run-up for the jumps                     |
| plasma on the ticket ledge                     | plasma on the platforms: a CPU-friendly spot, but flat floor is easy to camp |
| track bed 1.2 m deep                           | deeper looks better, but the crossings would need long steep dips            |

## Build order, and what is risky

1. **Greybox both levels** and drive it: loops, ramps, jumps, camera. Everything after this depends on it.
2. **Tracks and trains in the sim**: a death box per track (like the ooze pools) and one moving box per train, worked out from the tick.
   Cars, shots and mines test against the box; no moving floor as HIRISE's lift needs. Tests as test/lift.ts.
3. **CPU drivers**: no path over the bed, the crossings closed to them from 5 s before a train, run-ups for the jumps.
4. **Pickups, starts, flow checks**, then the look: materials, train model, booths, board, shops, posters, graffiti.
5. **Light and bake, sounds and announcer lines, menu card, map marker.**

| risk                      | why                                                                          | what helps                                            |
| ------------------------- | ---------------------------------------------------------------------------- | ----------------------------------------------------- |
| CPU drivers at the tracks | they know pits, not timetables                                               | the crossings; upstairs needs none of it              |
| light                     | a huge hall with strong sun beside a dark cellar, day and night, in one bake | bake the greybox once, early                          |
| camera downstairs         | 6.4 m under the beams, and fast jumps come close to them                     | beams kept off the track bays; HIRISE's camera rules  |
| drawing cost              | from the hall you see both levels through six holes, times four players      | few, small holes; hide the lower level away from them |
| ramp D                    | flat out you fly over the clock                                              | intended: arrive slower                               |

## For whoever builds it

- **The plans are drawn as the owner will see it from above. In the game, facing +z, +x is on the left**, so negate the plan's x or the
  sketch comes out mirrored (our other plans have x to the right too).
- Flown in the real sim on a bare mock-up (three cars): ramps A-D land on their deck 9 of 9 times each from 0, 12 and 25 m/s, and A-C
  from 38 m/s too. Highest car 19.9 m, vault 22 m at the lowest. Kickers: 1.4 m lip, 9 m long, 8 m wide.
- Not tried: the whole layout driven, CPU drivers, flowcheck, camera, the dips at the crossings, two cars at once.
- The tight spots to look at first: the east platform's neck where it turns onto the crossing, the lane between the kickers and the
  side ramps, J3's landing beside the west crossing.
- Concept art differs from the plan in places: real steps and balustrades, a narrower hall, more pillars downstairs, a pantograph on the
  train (it has a third rail). The plan is right.
- Venue: 51.0433, -114.0445 (0.6 km from Dungeon, 1.5 km from Downtown). The real tracks run east-west there; ours north-south, so turn the
  marker or let it be.
- Spent: 21 pictures, $1.47 (SPEND.md, "station:").

## The owner's answers (2026-12-29) and standing instructions for the build

1. Crossings: "only jumps". No flat level crossings. The central platform is reached by the track jumps and the
   ramps / light wells from the concourse.
2. Trains: "should block but not for too long". Some trains stop at the platform briefly. And: "we need a train
   station announcer voice to play things like 'northbound train arriving', 'north train departing now', that kind of
   thing; doesn't need to be those exact lines; find a good voice or I can look for one".
3. "No riding it." The train kills on any contact, roof included.
4. "22 seconds across both tracks so they're staggered."
5. "No railings."
6. Map name Meridian Terminal is fine on the venue map, "but the stage name is STATION".
   Quality: "Remember: highly detailed, no untextured stuff. Probably needs an outside too that looks good. Let's get it
   right in one pass: high detail everywhere, no laziness."
   Clock: "The clock booth in the middle on concourse, it shows a platform above you can jump to: that's good, I like it,
   but the design needs to make sense."
   Light: "I want big windows on both long sides of the concourse where during golden hour light rays stream in and,
   WITHOUT blinding people, illuminates and gives a nice golden glint to the whole place."

## Build, phase 1: the arena that plays (2026-12-29)

Hidden: `?arena=station`. Pictures: runs/station/build/p1/ (main tree). A plain greybox: flat colours, no bake, a train of boxes.

Changed from the plan above, and why:

- **No crossings**, so each side platform needs its own way off: the six jumps are two out to the island and one back, on either track.
- **Platforms 150 m long** (were 120): room behind the jumps at both ends. The side ramps are 10 m wide (were 12): the lane beside them
  is where the northern jump's run-up starts. The island's stairs are 14 m wide and stand further apart.
- **The east platform** still narrows to the north, 28 to 20 m: at the plan's 14 m nobody could turn round without the crossing.
- **Kickers** 1.6 m, and the far edges are raked: a car landing short met a square step.
- **Trains** 110 m (the plan: 80): a shorter one leaves a jump open while it stands.
- **Rotunda** for the clock: a stone drum with a flat round roof 28 m across at 8 m, the clock on a lantern above it. The lantern catches
  what comes in fast. The ramp starts 22 m from the north wall, which limits the run-up.

Next: phase 2 (materials, windows, light, train, dressing), phase 3 (outside, PA, sound). View-side hooks are ready: `World.trainAt()`,
`trainWarning(track)`, and `train` events (in, stand, go, out).

## Build, phase 2: the look, inside (2026-12-29)

Still hidden (`?arena=station`; with that in the address the menus, the venue map and the cards show it too). Pictures: runs/station/build/ (main
tree): golden hour without a prefix, `day-`, `morning-`, `night-`.

| what                                                        | where                                                                                                                                     |
| ----------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| things and lamps, both floors (drawn and baked)             | src/sim/arenas/stationDress.ts; pictures on them: stationArt.ts                                                                           |
| materials                                                   | data/textures.json `arenas.station`; `python3 tools/station_tex.py layers art walls mural train`, then `tools/textures.py --pack station` |
| boards, clocks' hands, vault painting, floor paint, sparks  | src/view/stationDress.ts                                                                                                                  |
| light shafts, dust, panes, halos, signals, edges that flash | src/view/stationAir.ts                                                                                                                    |
| marks on the platforms' walls                               | src/view/stationWalls.ts, on src/view/wallMarks.ts (taken out of roadkillWalls.ts; Road Kill is the same to the byte)                     |
| the train, its light, sparks, litter in its wind            | src/view/trains.ts                                                                                                                        |
| light                                                       | data/lights.json, PLANS and LOOKS in src/view/day; `pnpm bake station` (75 s; `--draft` 45 s)                                             |

- **Nobody is blinded**: a shaft is a set of upright curtains along the sun's bearing. Seen from the side they show; whoever drives at a
  window looks along them. They follow the hour, and the moon at night.
- **The boards tell the truth**: they read src/sim/trains.ts.
- **Skins named `s-...`** set a material outright. No bare vertical `sweep`: it has no frame and comes out empty (use a `cyl`).
- **The walls' bays**: a pilaster stands on every eighth metre of the platforms' long walls; marks and signs go between them.
- The stone of the long walls stands 0.45 m behind the face that stops the cars (`REVEAL`).
- Platform boost pads are gone (they threw cars into the beds). Drivers jump a track about 0.7 to 0.9 times a minute each.

For the commentator, not written or recorded (owner's call). The events are there (`train`: in, stand, go, out; `World.trainWarning`):

1. a car wrecked by a train, nobody's doing: "He tried to catch the train. He caught it."
2. shoved under one: "Punched his ticket!"
3. shoved on to the live rail: "Seven hundred and fifty volts of bad idea!"
4. jumped a track with a train under 2 s away: "Mind the GAP!"
5. two or more wrecked by one train: "That's a group fare!"
6. first train of a battle: "Ladies and gentlemen, stand clear of the trains. Or don't."
7. the arena's own intro: "STATION! Marble upstairs, mayhem downstairs!"

Next: phase 3 (outside, PA, sound), then the arena-select loop and poster.

## The station's voice (2026-12-29)

The owner chose **Matilda** out of four auditions (Alice, Matilda, Daniel, Lily: runs/station/pa/*-dry.mp3 in the main tree, kept so the
choice can be revisited; a full set of an earlier Alice recording is in runs/gen/audio/pa_alice).

- Voice ID as sent to fal: `Matilda` (the ElevenLabs stock voice, by name; fal takes the name where another voice needs its id).
- Model: `elevenlabs/tts/eleven-v4` through fal ($0.08 per 1000 characters). Settings: `stability` 0.6, `language_code` "en", nothing else set.
- Direction, before every line: `[calm railway station announcer, clear, polite, deadpan]` (two lines say "calm American railway ...":
  one had slipped into a British accent). No "..." for pauses: the model then says a sentence twice.
- All 28 lines, with what is sent: tools/audio/station.json (`pnpm`-less: `node --experimental-transform-types tools/falaudio.ts tools/audio/station.json`, then
  `python3 tools/audio/station.py` writes assets/station). A new line: add it there and to LINES in src/app/audio/station.ts.
- The files are dry. The horns are put on in the game (src/app/audio/station.ts): in the hall 330 to 4600 Hz with a lift at 1.5 kHz and
  two late echoes; on the platforms 520 to 3300 Hz, a hard lift at 1.9 kHz, an overdriven cone and two quick echoes; each into
  its own room's reverb (data/ambience.json `station`). The room most players are in decides. The chime (made from numbers) goes first; a train she does not announce gets a short two-note bell.
- She waits while the commentator talks and drops to 0.22 of her level when he starts; at least 9 s between two announcements.

## Build, phase 3: seams, light, dressing, outside, sound (2026-12-29)

Still hidden behind `?arena=station`. Not deployed.

**Seams (the owner: "visible seams in many places").** `tools/seams.ts station` lists every joint between two faces of one surface and what
shows there; `tools/stitch.py` measures and evens the light. What they were, and the cause that was fixed:

| what showed                                                                      | cause                                                                                                                       | fix                                                                                                                       |
| -------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| tiles and stone courses jumping at every ramp segment, side wall, window arch    | a wall counted its courses from each triangle's own foot; small pieces took their texture from their place in the light map | `Prim.courses` (one foot for a whole wall), `lm.pack`                                                                     |
| steps in brightness between ramp segments, floor and ceiling strips, wall pieces | a light map chart for each                                                                                                  | `strip` / `soffit` on ramps; coplanar faces that touch anywhere share a chart (`src/view/flush.ts`, arenas with `packed`) |
| steps where a surface turns or two pieces meet                                   | two charts read differently at the border                                                                                   | evened after the bake (`tools/stitch.py`, run by `pnpm bake`)                                                             |
| pale hairlines at those joints                                                   | the shader's worn edge                                                                                                      | not drawn where a neighbour carries on (`boundaryDistances`)                                                              |
| a diagonal line across the ramps' side walls                                     | beam ends flush with the wall: the z-fighting fix lifted one triangle by a centimetre                                       | beams end inside the wall; a piece's whole face moves, never one triangle (`coplanar.ts`)                                 |
| violet dashed line along the ramps' feet                                         | the kerbs ran on inside the side walls                                                                                      | kerbs stop where the walls begin; none along a wall                                                                       |
| white and brown blocks on the vault's ribs, window arches, over the end walls    | built in lengths that stuck out into daylight                                                                               | one piece each, open where they meet the vault                                                                            |
| black brass rim and ribs (made by this pass, fixed in it)                        | bands narrower than a texel of the half-size maps were never baked                                                          | narrow curved bands get more texels (`lightmapUV.ts`)                                                                     |

Joints meant to be there stay: marble slabs, tile courses, ashlar, the arches' stones.

**Two-player camera.** The jumps came where the boom swung behind a column or the drum under the rotunda. In arenas with track beds a wide view now
pulls in for what it is about to swing behind: blocked frames 54 -> 9, jumps 72 -> 58 in 65,574. Not zero (Downtown has 180). One, three and four
players and the other arenas are as they were.

**Sound.** src/app/audio/station.ts (trains, doors, public address), assets/station, spaces and beds in data/ambience.json. `tools/audio/stationrec.ts`
records what is heard to runs/station/pa. Never import tools/audio/ambience.py's build by accident again: it empties assets/amb first (now guarded).

**Lanes.** `tools/stationlines.ts` gives the same as phase 2: check it after moving any furniture.

**Day.** LOOKS.station has `near` 1.6 (the golden look goes over into the day more slowly) or the light steps at 18 h (test/day.ts).

**Pictures**: runs/station/build in the main tree (golden hour without a prefix; day-, morning-, night-; beforeafter-*).

## Build: the outside again, of its parts (2026-12-29/30)

The owner: the tower's textures did not line up, the windows were painted, the elevators' side was bare. The painted shell (station_shell.webp,
data/stationshell.json) is gone; everything outside is geometry with plain tiling stone.

- `src/view/env/masonry.ts`: walls with holes, surrounds, casements, mitred mouldings, balustrades, letters, all on a `Face`. Stone courses are drawn
  over the world by the surroundings' shader (style 27, `COURSED`), so they go round corners and on from piece to piece. Colours: `rgb()` there, not the
  kit's `lin()` (decodes twice). `Works` is its Builder (one light for a small quad, lamps looked up by cell).
- `panes.ts` glass, one-sided (the hall looks out through its own); `bays.ts` window bays across the street with rooms the ray goes into; `cityCars.ts` the
  game's parked cars as traffic. Two blocks away the kit's boxes drive.
- `stationShell.ts` the terminal, `stationYard.ts` yard, elevators, prairie, `stationOut.ts` town, squares, buses, light.
- The ends stand off the hall (z 84) with a lit gallery behind the glass; the arcades show the hall itself; the tower is hollow.
- **Built twice, drawn little.** The layout runs once through `Survey` (builds nothing) so that all lamps are known, then in pieces while the arena's files
  load (`dressing`). Groups west / east / north: a camera in the hall draws only what the windows in its view look out on (`shy`). Whatever is added must go
  to the right one: `ends` is never drawn from the hall.
- The hall wants five times the sky's light; out of doors that burns white. `temper()` gives these materials a share of it. The hall's own outer wall face
  has the full light: `lining` covers it in the arches.
- `coplanar.ts` finds the same faces in 55 to 80 % of the time, in every arena (outputs compared bit for bit).
- Downtown stands far off to the north-west (the venue map has the Station in the rail yard south-east of it); round the terminal only low blocks.
- Views: `ext-*` in tools/lib/stationViews.ts. Pictures: runs/station/build/ext-*.
- tools/stationui.ts on the dev server shows MOBILE with pictures upside down (no small copies there); look at a build.

**The stone (second pass).** Style 27 is dressed limestone now (`HEWN_GLSL` in kit.ts): the hall's own `stone` and `frieze` layers with their normals (from the
arena's arrays, no new file), courses tall and low, a rusticated foot up to `BAND`, a tone a block, rain runs under the `LEDGES`, soot low down. `Look.cut`:
0 ashlar, 1 rusticated, 2 the carved frieze, 3 ashlar over a rusticated foot. Colours by `hewn()` in masonry.ts: anything built of one is drawn so. Of the
picture's own hue only a third is taken: under the blue sky its yellow went green. Carving (acanthus, volutes, feathers, urns, keystones) is geometry in
masonry.ts; the terminal's balusters are one turned shape, instanced (`balusters.ts`), those the hall sees are lathed on the spot.
The intro, a respawn flight and a replay stay inside the hall: of the outside they show the street through the windows.

## The platforms in the dark (2026-12-30)

The owner: "like flickering burnt-out bulbs, an old abandoned subway station, you need your headlights. The idea is the juxtaposition."

- **Fittings** (stationDress.ts): some 100 strip lights, 14 of them still working (at the jumps, the corners, the island), 12 that come and go, the rest dead,
  bare or hanging. Green over the foot of every ramp, a red bulkhead on every other column, the boards' and machines' own light. The dice (`Q`) fall as before: what is laid
  out after them has not moved.
- **Flicker is baked light.** Tags `flick0` .. `flick3` are in none of the light map's layers but in `station.f.png` (a set a channel, half size, square roots); the shader
  (`UNDER`) adds it with four numbers from `src/view/stationFlicker.ts`, which the tubes, their halos and lightAt() (the cars) read too. Out of the battle's clock, nothing in the
  sim. Never more than three changes of level in a second (test/station.ts): keep it so.
- **`Theme.under`**: under y 7.6 the readability floor is the theme's own at `fill` (0.5; `flat` 0.95 on LOW and MOBILE, whose headlights have no shadows), at every hour; no fog of the
  hour's sky; headlights on for every car whatever the hour, at `head` times the night's strength, with a shoulder in the shader (two cars nose to nose burnt the floor white). What falls down the ramps and wells follows the day as before.
- **The train's headlamp** is one of the shader's eight moving lights while it is in the station (ArenaLighting).
- `tools/stitch.py` took the s and k layers for RGBM at the seams (every arena with `packed`: only this one). Put right.
- Views: `dark-*`. Pictures: runs/station/build/dark-*.
- Cost: about 0.6 ms of GPU time for the flicker map in a four-way split at 1080p (perf.ts, three pairs), 0.5 MB of download, most of it won back by the darker layers.
