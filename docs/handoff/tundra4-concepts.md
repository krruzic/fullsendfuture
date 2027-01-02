# tundra4: four concepts for a new Tundra

2027-01-01. The owner: "Tundra map still sucks, the ice is just super annoying and the ski jump is just boring ... a radical
redesign, still snow themed (no ice) but something totally different that ideally reuses all the stuff we built for it."
**Concepts only: Tundra itself is as it was.** Pictures in the main tree, runs/tundra4/: `overview.jpg` (start here), `inventory.jpg`,
`concept-a..d.jpg` (plan and pictures), `plan-a..d.png`, `heat-now.png`, `heat-drafts.png`. Nothing was spent.

**Drivable** (in no menu): `?arena=tundra4a` THE LODGE, `?arena=tundra4b` THE DOUBLE PIPE; add `&players=2`, or `&players=4&watch` to
watch CPU drivers. `tundra4c` and `tundra4d` open too, but were only blocked out to draw the plans from. No bake: flat light, Tundra's own
materials, its valley outside. Code: src/sim/arenas/drafts/.

## Why the present one fails

CPU drivers, 12 matches of 90 s with two, three and four cars, 50 car-minutes an arena (`tools/arenaheat.ts`, maps in heat-now.png).
Kills are 80 to 120 an arena, so read them to +-10%. CPU drivers stand in for people: they say where an arena sends you, not what is fun.

| per car                              | Tundra | Stadium | Downtown | Station |
| ------------------------------------ | ------ | ------- | -------- | ------- |
| wrecks within 40 m of the middle     | 12%    | 40%     | 40%      | 51%     |
| ... for the share of the floor there | 1.0x   | 2.9x    | 2.8x     | 2.1x    |
| floor, m2                            | 48,200 | 41,500  | 35,200   | 39,100  |
| floor nobody used                    | 24%    | 15%     | 17%      | 21%     |
| time 3 m or more up                  | 4%     | 5%      | 80%      | 44%     |
| flights that lead to a fight in 4 s  | 48%    | 61%     | 55%      | 53%     |
| (any moment that does)               | 45%    | 50%     | 52%      | 45%     |
| kills a minute                       | 1.8    | 2.3     | 2.0      | 1.6     |
| pickups a minute                     | 2.9    | 4.0     | 3.6      | 2.5     |
| stalled, s a minute                  | 7.2    | 8.8     | 8.1      | 10.5    |
| times reversing a minute             | 0.7    | 1.2     | 1.2      | 1.7     |
| time on ice                          | 13%    | 0       | 0        | 0       |

- **It has no middle.** Wrecks are spread as evenly as the floor is. The best-liked arenas put two to three times their share in the middle.
- **Annoying: the ice.** 8% of the floor, but 13% of the time, because the river is the main road (a third of all driving). At 25 m/s a
  quarter turn takes 6.9 s and a 136 m radius on it, against 1.7 s and 27 m on snow: five times as wide, a circle wider than the arena is long.
  From 25 m/s a simple driver never got to a target 40 m aside and 30 m ahead within 20 s; on snow it takes 2 s. Stopping takes twice as long.
- **Boring: the ski jump.** Flown over the river **0 times in 50 car-minutes**; 59% of the in-run was never driven on, and the missile on the
  tower was taken 3 times (the ram 26). Driven on purpose it works: 1.8 s in the air, 8 s from the foot of the ramp. It ends on top
  of the landing hill, straight on, with nobody there. It is a detour, not a route.
- **Empty ends.** The north-east corner (quarter-pipe, rig) has 3% of the floor and 0.3% of the driving.
- **Not the trouble:** getting stuck. It stalls and reverses less than the other three. A new one has to keep that.

## The inventory

inventory.jpg: 32 pieces with size and verdict. Best: the two halls, the wall bays, snowcat, fuel tanks, rig, domes, tunnel portals, pines, boards
with snow on them, the Rockies. Filler: sledges, container huts, weather mast. Too low or thin as they are: pipeline, drifts, hump bridges. To drop:
river, lakes, ice arch (handsome, but it is ice), spires, ski jump, quarter-pipe. The announcer's one Tundra line is about ice ("Brakes are
OPTIONAL tonight!"), as are the setup line and the three tips: all need new words.

## The concepts

Sizes: A 200 x 172 m, B 248 x 156, C 200 across, D 208 x 180; Tundra 240 x 176, Stadium 220 across.

| CPU drivers, same test              | A Lodge | B Pipe | C Boiler | D Spillway |
| ----------------------------------- | ------- | ------ | -------- | ---------- |
| floor, m2                           | 36,500  | 36,800 | 31,600   | 41,000     |
| wrecks in the middle, for its floor | 1.6x    | 1.8x   | 1.7x     | 1.8x       |
| flights that lead to a fight        | 54%     | 76%    | 57%      | 61%        |
| kills a minute                      | 2.2     | 2.4    | 1.6      | 2.0        |
| pickups a minute                    | 3.6     | 4.4    | 3.4      | 3.5        |
| floor nobody used                   | 17%     | 28%    | 14%      | 30%        |
| stalled, s a minute                 | 8.2     | 6.4    | 10.3     | 11.5       |
| times reversing a minute            | 1.0     | 0.8    | 1.9      | 2.3        |
| flowcheck ("never back up")         | clean   | clean* | not run  | not run    |

What is said below of boost, homing, mines and two players is judgement from the layouts, not measured.

\* Three notes about gaps in the air between the pines on the islands and by the bridge; none on the ground.

### A. THE LODGE: a grand ski hotel the snow has half buried. Over it, through it or round it

- **A minute there.** You come in at the west gable, lit windows either side, someone's rocket hits the hearth in front of you. Out by the
  south porch, round, and up the snow on the roof: 2 s in the air off the ridge, across a car that a boost ramp is throwing along it. You
  fall short at the skylight and drop into the hall beside the one who was waiting there. Everybody's way goes through that one building.
- **Reuses** the halls (roof, trusses, eaves, icicles: now a building you drive on and in), timber and hut boards, the portals for the porches,
  wall bays, snowcats, tanks, pines, the booth as the gondola's cabin, the gondola outside, lamps. **New**: the hall's inside (hearth,
  gallery rooms, chandeliers), gable fronts, two chalets, the gondola deck, the fire.
- **Boost**: from the porches' forecourts up onto the eaves, or over the skylight from a slow start. **Homing**: the house breaks every line between
  the halves; on the ridge you are seen from everywhere. **Mines**: porches and the skylight's landing. **Two players**: the hall is where
  you find each other. **Four**: three layers keep them from one heap. **CPU drivers** use all three ways already.
- **Risks**: the hall must be higher than in the grey-box (5.8 m at the eaves feels low) without a steeper roof; camera indoors (Station solved it);
  the outer corners are still the quiet part; a car going over at 40 m/s comes down 7 m from the north wall.
- **Cost**: 4 to 5 agent-sessions (layout and flow; house and hall; walls and village; light and day; polish).

### B. THE DOUBLE PIPE: a figure-eight half-pipe of packed snow. Nothing in it ends

- **A minute there.** Flat out round the west bend, high on the bank, down through the crossing as two cars come the other way under the bridge.
  Up the inside bank and off the lip onto the island for the rocket; the boost ramp throws you over the bridge onto the other island;
  drop back in behind whoever passes.
- **Lines, driven by a script**: a clean lap is 14 to 15 s at 40 to 46 m/s. Flat out all the way, some cars climb over the rim at 50 m/s and lose it: a lift
  at the far bends is needed. Island to island was clean with all three cars, from a standstill to 30 m/s.
- **Reuses** snow, walls, pines, rig, snowcats, tanks, domes, boards (the bridge), lamps, the river's bank curve. The halls can stand behind the long walls
  as now. **New**: the sculpted ground (the code is there), the bridge's structure, edge marks: poles, nets, banners.
- **Boost**: up a bank and out, or over the crossing. **Homing**: islands hide you from the other side of a loop, the crossing is open. **Mines**: the
  bed at the crossing. **Two players**: on a closed loop you can chase for long; the crossing and the islands cut it. **Four**: the best numbers
  of all. **CPU drivers**: the fewest stalls of all eight measured, but they seldom lap it.
- **Risks**: white on white: the banks have to read in a quarter screen at night, and the grey-box only half does it. Little to look at. The outer rim is
  dead floor (28%): it should be drawn in. Nearest in kind to Atomic's bowl.
- **Cost**: 3 agent-sessions.

### C. THE BOILER: a steaming hill of terraces round a crater. Vents throw you up it

- **A minute there.** A vent hisses; you turn onto it, it blows, you open the wings and steer for the top terrace. Three others have the same
  idea. The missile is in the crater, and the crater is the great geyser.
- **Reuses** rig (the well), tanks, pipeline (at last big enough), domes, wall bays, portals, the steam other arenas have. **New**: vents in the sim on a
  clock (with the CPU drivers' and online's part in it), terraces, pools, the boiler house, steam that does not hide cars.
- **Boost**: up a terrace in one go. **Homing**: the hill hides the far side. **Mines**: terrace lips. **Two players**: they can circle the hill
  and miss each other. **CPU drivers**: they gather and stall in the crater and never took the rocket on the boiler house: both would have to move.
- **Risks**: being thrown by a clock can annoy as the ice does; steam against visibility. Boost ramps stand in for the vents in the numbers above.
- **Cost**: 5 to 6 agent-sessions, one of them sim work.

### D. THE SPILLWAY: a dam between a high side and a low side

- **A minute there.** Over the snowed-in reservoir (snow you grip, no ice), up the slope, across the crest road and down a chute into the yard. Back up by
  the abutment road, a penstock tunnel, or a boost ramp onto the crest.
- **Reuses** the tunnel and portals, concrete, tanks, snowcats, wall bays, boards, lamps, the halls as the powerhouse. **New**: the dam's face, gates and
  gantry, chutes, a transformer yard.
- **Boost**: out of the yard onto the chutes' sides. **Homing**: the dam cuts all lines between the halves. **Mines**: the penstocks. **Two players**: one up, one
  down, and they lose each other. **CPU drivers**: they fight in the yard and leave the reservoir empty.
- **Risks**: two halves that do not meet; the buckets at the chutes' feet stall cars and do not throw them over the yard yet; 12 m faces to turn away from.
- **Cost**: 5 agent-sessions, the largest build.

**Bake**: as now, 93 to 125 s for a full one with day and night, a few over a build. **Download**: none should grow it. Of Tundra's own files about 24 MB is
light (fixed by the 2048 map, whatever stands in it) and 19 MB textures; five ice layers of 28 go and make room for what is new. To check at the end.

## Recommendation: A, with B driven before deciding

B has the better numbers. A has what Tundra lacks most: a place. It has a middle you can name, it turns the best art we have (the halls) from a
backdrop into the thing you drive on, and no other arena lets you go over, through and round one building. Its numbers already
beat Tundra's on kills, pickups, unused floor and a middle. B is the one to take if, after driving both, speed matters more than place.

**From the owner**: drive both, then (1) A, B or another; (2) night as now, or day too; (3) whether the name TUNDRA stays; (4) for A, a go-ahead to price
a few generated pieces (hearth, chandelier, chalet fronts), or kit pieces only.

## Tools and shared code

- `tools/arenaheat.ts` + `.py` (numbers and maps of any arena; `--grip`: ice against snow), `tools/arenaplan.ts` + `.py` (a plan to scale from
  the collision), `tools/draftshots.ts` (cameras on any arena).
- View, for drafts only: theme `draft`, Tundra's textures and valley under it, and a key light where nothing is baked (also the test arena).
- The drafts go (src/sim/arenas/drafts, the theme) when the new arena is built.
- Checks: `pnpm check`; flowcheck on A and B. Not checked: phones, online, frame rate. Nobody has driven them by hand yet.
