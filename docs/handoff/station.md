# Station: the tenth arena, design round (2026-12-29)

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
