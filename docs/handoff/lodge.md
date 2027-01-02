# lodge: THE LODGE, the new Tundra, with its avalanche

The owner (2027-01-01): "I like A. But, I have an idea. Avalanches can happen at the north end and if you get hit you're wrecked, and
the accumulated snow stays a bit and is tough to drive through." Later: full day and night, the name stays TUNDRA, $10 added to fal ($8 of it for this).
Design round: tundra4-concepts.md.

## Stage 1: the avalanche

Pictures and clips: runs/lodge/stage1 (main tree). Sim: src/sim/slide.ts (when and where, from the clock and the seed alone, as the trains), `World.slide()`
(what it does), tuning `slide`. View: src/view/slideView.ts. Sound: src/app/audio/slide.ts, tools/audio/slide.py (made from numbers). Test: test/slide.ts.

| what     | number                                                                                                                                                                                                            |
| -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| when     | the first at 40 s, then every 75 s, each up to 8 s early or late: three or four in a 4 to 5 minute match                                                                                                          |
| warning  | 9 s: siren and a first crack; at 6 s it breaks loose 150 m up and can be seen coming; the zone is marked on the snow; AVALANCHE and the seconds in every view; GET OUT and the red edge glow for whoever is in it |
| zone     | 92 m wide, from the north edge 40 to 50 m in, and the north porch to the hall's edge. From its middle a car that reacts after 2 s is out with time to spare                                                       |
| front    | 34 m/s, runs out in 2.6 s. Whatever it passes is wrecked, shield or not (as the train); 2.2 m over its snow you are over it. Credit: whoever hit the car last (KNOCKOUTS), else the arena                         |
| its snow | up to 3 m, full height for 12 s, sunk away 26 s later. Full throttle gives about 16 m/s in it on the flat, 11 up its ramp; grip and steering are the road's; a boost goes through                                 |
| porch    | filled to the line of the roof for 24 s: the way into the hall is shut, and the roof can be driven up over its whole width. Then it gives way in 3 s                                                              |
| pickups  | come up with the snow and stay takeable; mines are swept away; nobody comes back to life there from the siren until the snow is gone                                                                              |

- The snow is two movers (`SLIDE`, `SLIDE_GAP`): prims at their full height that lie under the ground until they are wanted. Surface `Deep`.
- CPU drivers: run to the nearest way out from the siren; no goal, no prey in the zone till it stands; then a second drive graph with the snow on it
  (`moundNav`), deep snow 1.7 times as dear, until the porch gives way. 2 buried in 62 car-minutes.
- For the announcer, not written: buried on his own; shoved into it; got out with under a second left; two or more at once; up over the porch on to the ridge.

## Stage 2: the arena (2027-01-02, in the old Tundra's place, id `tundra`)

Pictures: runs/lodge/final (main tree), `lodge-*`, by day (13), golden hour (16.5) and night (22). Measured against docs/handoff/arena-checklist.md.

| file                                     | what                                                                                                      |
| ---------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| src/sim/arenas/lodge.ts                  | what collides: ground, roof, hall, deck, chalets, the avalanche's snow; spawns, items                     |
| src/sim/arenas/lodgeDress.ts             | what is drawn: walls, the hall's rooms, roof timbers, windows, lamps, fires, letters                      |
| src/view/lodgeView.ts                    | the rooms behind the windows (set `lodge`, interiors.md) and the gables' glass, with the real hall behind |
| src/view/env/tundra.ts, env/flames.ts    | valley, the mountain the avalanche comes from, halos, fires                                               |
| tools/lodge_tex.py, tools/interiors.py   | materials (`--pack tundra` after) and rooms (`--only=lodge`)                                              |
| tools/draftshots.ts, tools/slideshots.ts | stills from a list of cameras (`--hour`, `--quality`, `--split`); the avalanche at moments of one slide   |

Numbers, old Tundra / the Lodge (Station where it is the yardstick):

| what                                    | old Tundra | round 1 | Station |
| --------------------------------------- | ---------- | ------- | ------- |
| four views: draws                       | 231        | 263     | 319     |
| four views: thousands of triangles      | 1135       | 1298    | 1347    |
| texture memory, MB                      | 625        | 581     | 850     |
| cold load of a battle, MB (built game)  | 63.9       | 63.4    |         |
| cold load, s (median of 12, built game) | 4.95       | 4.98    |         |
| CPU drivers: times backed up a minute   |            | 1.2     | 1.6     |
| floor nobody uses                       |            | 9%      | 15%     |

To confirm on the 3400G (not run):

    c() { git log --format=%h -1 --fixed-strings --grep="$1" master; }; node tools/perf3400.ts --commit=$(c "Tundra is the Lodge") --vs=$(c "Tundra is the Lodge")~1 --arenas=tundra,station --runs=2 --frames=900 --rest=45 --label=lodge

Known and left: the hitch between the snowcat and its sledge reads as a slot of two cells in flowcheck (it is the top of the filler: no car gets there).
The announcer's only line for the arena ("Brakes are OPTIONAL tonight!", n08) is about ice and wants replacing, with the five moments listed above.

## Round 1 (2027-01-02): what was sent back, what was done

Pictures: runs/lodge/round1 (main tree).

- **Boundary** (`lodgeYard.ts`, in place of tundraWalls.ts): see docs/arenas.md. `drifted()` lies on the ground's own mesh (`meshed`); test "drifts".
- **House**: a storey and gable over the south porch, four dormers (their roofs are ramps down), a tower round the chimney on the ridge; shakes wherever cars run.
- **Mountain** (`mountain()`, env/tundra.ts): bowl, gully, cornice, bent barriers, snapped trees. `slideState.ts` carries the crack, the missing slab and the scoured track.
- **Deposit** (slideView.ts): the field's snow colour, baked light and key with its shadow; slabs, boughs, a length of fence; a trodden skin for up to 34 s after it has sunk.
- **Lift** (env/lift.ts): cars pass 3.9 m over the deck. No collision.
- **Snow** (tools/tundra_ground.py): dunes, combed lanes (`LANES`), footprints, ski tracks. Move a lane there when the layout moves.
- **Loading**: a second worker makes the drive graphs and the seams' map (`buildAside`); `numMap.ts` for the edge tables. Every arena gains.
- Low-end chip, offline compiler: the arena 64 registers, 4 waves; the deposit 4; the mountain 5.
