# Arena design notes

The ten battle arenas (src/sim/arenas/battle.ts; HIRISE in src/sim/arenas/hirise.ts, the Station in station.ts) are built from the kit (src/sim/arenas/kit.ts: perimeter walls
with a curved cove at the foot, ribs and a coping; ramps with edge beams, piers and handrails; decks on legs with
fascias, capitals and railings; kickers with cheeks and a lip plate) and themed set pieces (src/sim/arenas/props.ts).
Collision stays simple (boxes, wedges, cylinders, convex prisms; set pieces collide as drawn, see "Prop collision"); the detail is
`deco` (drawn and baked, never hit). Every arena keeps Rush 2049's identity and adds what wings make possible.

Rules all of them follow:

- **A landmark you can see from anywhere** (the hoop, the crane, the ski jump, the core, the garage tower, the car
  park, the flyover, the bridge) so a quarter-screen view still tells you where you are.
- **Loops, not dead ends**: every upper level has two ways down (a ramp and an open lip); rails only where leaving
  the edge would be a mistake.
- **Never back up** (owner): "I should never have to back up unless I drove straight into an obvious wall". Checked by
  `node --experimental-transform-types tools/flowcheck.ts [arena|all]` (maps in runs/layout2/<arena>/): every car's
  turning circle is measured from the sim (no handbrake; widest R 9.5 m at 10 m/s), and a forward-only state graph
  (cell, heading, distance since the last 45 degree turn) finds places you can drive into but not out of, places a hit
  or respawn can leave you with no way out, and corners; plus gaps narrower than the widest car + 2 m, every ramp /
  kicker flown with the real sim at the speeds its run-up allows (then straight / brake / steer / veer / brake-steer;
  it must end rolling or able to drive on forward), every ramp that runs onto a level checked up and down: no wall
  across the lane (head-on; a deflector at 40+ degrees doesn't count, the air fence does) closer than it takes to
  brake to 10 m/s and turn away (the cars brake at ~26 m/s^2) from the approach speed (30 m of run-up at least, as
  cars swing in from the side) or, going down, from 15 m/s over the top plus the drop,
  wall slides at 15 m/s turned out four ways, and spawns facing a wall. What it taught: no lane narrower than ~22 m that
  ends; decks, buildings and ramps flush to the walls (a 1-5 m slot behind them snags); legs against a wall or a ramp
  end are drawn but don't collide (`deck({ against })`); notches in prop piles narrower than a car get a gap fill (no rounded ghost round the pile); inside corners get a
  `deflector` (a 70 degree prism) so wall contact steers you out; no boost pad that lets a flat-out car fly a gap and
  the deck beyond it. Corners you can only drive into nose first are reported, not failed.
- **Repair is hard** (by air, or a precise jump); **power weapons (missile, rocket) sit on high ground** you commit
  to reach; **sonic sits somewhere enclosed or slippery** (point blank); **grenades where they bounce** (channels,
  under wings, among containers); **mines on chokepoints**; **gatling / plasma on open ground or bridges**.
- Spawns face open ground away from the nearest pickup; `pnpm soak` checks spawn kills.
- Boost pads only where speed matters: before kickers and gap jumps; boost ramps (small, car-wide, their own launch
  speed) to high or awkward spots and over gaps. Every placement and its measured launch: "Boost pads and boost
  ramps" below.

Legend for the sketches: `#` wall / building, `=` deck or bridge, `/` ramp (rises toward the arrow side), `K`
kicker, `>` boost pad, `o` column / pylon, `~` ice / water / pool, `X` pit, `R` repair, `M` missile, `r` rocket,
`S` sonic, `P` plasma, `G` gatling, `g` grenade, `m` mine, `B` ram.

## Prop collision

Owner: "the icicles and some other props' hitboxes are way bigger than they are". A set piece's collision hugs what
is drawn, within ~0.2 m and never outside it: the drawn shape itself where it is simple (crates, containers, spires,
domes), else ghost copies of the drawn parts (`solidCopy()` in kit.ts: fuselage, engines, statues, fountain tiers,
arch stones, column plinths and capitals, lamp bases, board frames) or tight proxies (a wreck's convex hulls made from
its model, a tyre wall's rounded slab, a tanker's wheel blocks, the fountain's lathe inside the model's profile, a
planter's trough and planting bed). Generated props (tools/props.ts, docs/handoff/polish-props.md) are built on a
greybox of their collision, so the two start out the same size. Shots ray-cast the same faces, so they burst on the surface you
see. Ghosts never stale the bake (src/view/lightmapUV.ts skips hidden faces).

Deliberate exceptions (`node --experimental-transform-types tools/hitbox.ts [arena|all] [--cars] [--shots]` lists
everything over 0.2 m, runs/hitbox/<arena>/): gap fills (`webs()` in props.ts) across notches in a pile narrower
than the widest car + 0.15 m (2.4 m) up to the lower item, so a car glances off instead of wedging (up to ~1.2 m of
air inside such a gap); the jet's 0.8 m keel under the belly (a roof can't wedge under the fuselage); the scaffold's
lattice below its top planks (a wall; above them its poles and ledgers collide as drawn, so a car landing up there
can drive out); tyre holes (closed); the gaps between a railing's rails. Soft by design (drawn, no collision): pine
foliage (you drive under the branches; the trunk collides), overhead trusses and pipes, lamp heads and wall-mounted
lamps, the billboard catwalk. test/hitbox.ts checks every arena's pieces against their drawn bounds and every prop
type's faces against its surface.

Posts need no fattening: a car meets anything thinner than itself with the hull round its body spheres (src/sim/car.ts
`collidePosts`, tuning `car.postHull`, `postSlide`, `postFriction`), so a lamp post or a trunk can collide at its drawn
radius. Moving platforms' edges are left out (the lift's cage).

## Pickups you can get

Every pickup and power-up spot has a way there (owner: "check that all power-ups are reasonably obtainable"):
on wheels (a path on the drive graph) or by a jump you can make over a wide speed range. **No spot needs wings** (2026-12-28,
docs/handoff/rush-pickups.md): Dungeon's and Road Kill's repairs hang in their gaps, Atomic's pads are on their kickers' lines,
HIRISE's cradle is a slow roll off the roof's east edge.
`node --experimental-transform-types tools/pickups.ts [arena|all]` lists per spot the route (ground / jump / none on
the drive graph) and how many of three CPU drivers from the farthest spawns got it inside 60 s; `pnpm soak wings`
flies the wing-only ones. Fixed in this pass: Melee's wing (invis) had no way up, its ram stack's lean was too
narrow for bots; Atomic's ram pad was fly-only; Tundra's east power spot sat on a basin lip (passed under);
Dungeon's ram stone was wing-only from 90 m.

## Pickup placement

Owner: "on some maps they feel too grouped together and some areas are just empty. A POI should have a max of 1 thing
at it." The rules every arena follows (docs/handoff/pickups.md has the moves and the reasoning per arena):

- **One item (weapon or power-up spot) per point of interest**: a deck, a roof, a bridge, a car park with all its
  levels, a lot, a pad. Things stacked on levels you can drop between in a second or two are one place.
- **A minimum road distance between any two items** (drive graph, drops and jumps included): 25 m in Dungeon and
  HIRISE, 28-30 m in the others, 35 m in Road Kill.
- **Nothing on a spawn**: the nearest item is 24 m or more by road from every spawn (it was 3-19 m in seven arenas),
  and every spawn has a weapon within ~75 m.
- **The one-shot weapons (rocket, plasma) where taking them carries you off or costs a climb** (a deck, a stack, a pad, a
  jump), so nobody circles the spot: on open floor any spot can be had again every 6 s (`tools/pickuploop.ts`; aim for
  12 s and more). Where only flat floor is to be had (HIRISE; Road Kill's viaduct) they take 12 s to come back
  (`arenaPickups`). How Rush does it: docs/handoff/rush-pickups.md.
- **Power-ups on the exposed spots, some in the middle of things**; common weapons on the main lines. The deliberate special spots stay: the wing-only repair spots, Atomic's sonic pad,
  Melee's wing, Stadium's hoop. (Melee's repair is no longer wing-only: map changes 3.)
- Counts: 8 weapons + 5 power-up spots everywhere, except Road Kill (10 + 5: half again the floor of the others, so a
  second gatling and a second mine) and Dungeon (8 + 4: half the floor of the others).

`node --experimental-transform-types tools/pickupmap.ts [arena|all]` measures a placement (road distance from every
floor sample to the nearest item, item to item, spawn to weapon), `python3 tools/pickupsheet.py plan|table|sheet`
draws the plans with the zones of `tools/pickupzones.json` (runs/pickups/), `tools/pickupshots.ts` looks at every spot
in the game, `tools/pickuprate.ts` counts what the CPU drivers collect. The sketches below show the layout; where
their letters disagree with the "Weapons:" lines, the lines are right.

## Boost pads and boost ramps

Owner: "Stadium needs boost pads ... add a few small boost pad ramps ... the width of the car and length of 1.5x the
car at like a 30 degree angle. Really small." Two pieces (src/sim/arena.ts `boostPad`, src/sim/arenas/kit.ts
`boostRamp`; tuning `boost`):

- **Arrow strip** (flat, Rush's): a push of 27 m/s^2 along the arrows while a wheel is on it (a crawl leaves at ~34 m/s,
  45 m/s at ~49). A strip can carry a **cap** (the speed it pushes up to and no further): Stadium's, 40 m/s.
- **Boost ramp**: a wedge 2.8 m wide (the widest car is 2.25) and 6.9 m up a 30 degree slope (6.0 m run, lip 3.45 m),
  with a 3 m strip on the floor before it. It **throws you**: the strip pushes the speed along the slope up to the
  ramp's launch speed (default 24 m/s) + 0.2 x the approach speed (a push of 90 m/s^2), and never slows a car that is
  faster (what the 30 degree slope itself takes is all it loses: 45 m/s in, 33-40 m/s off the lip). It takes the
  sideways slide off, holds the car to the slope's line until its middle is past the lip and holds that flight for
  0.12 s more, so every car leaves at 30 degrees and level enough to come down on its wheels. The push and the centring
  need the car's middle over the strip and travel within 45 degrees of the arrows. Wings open in the flight as in any.
  Collision is what is drawn (tools/hitbox.ts: 0.00 m over): skirts that flare 0.8 m to the back (walls: a car that
  clips one slides along it) and a raked bow behind the lip (a car that meets it from behind is turned aside). Deco:
  rails in the arena's accent, a lip plate, hazard blocks along the skirts' feet, lit chevron strips on the floor
  beside them. Off line: up to 1 m off or 10 degrees across, the same flight; 20 degrees across or 1.5 m off, usually a
  shorter one on the wheels; 2.2 m off at a crawl, the car can tip onto its side. BOOST PADS off: no push and a drag
  (`boost.ramp.brake`), a plain wedge with a hop of under 12 m; MEGA: 1.2x the launch.
- **Per ramp**: `boostRamp(x, z, yaw, { launch, len, angle, y, tint })`. `launch` is the strength; `len` 4.6 gives a
  2.3 m lip and nearly the same flight.

Approach speed to flight, on a flat floor, light / stock / heavy (`tools/boostramp.ts --launch=N`; apex = the car's
middle over the floor). 0-25 m/s: the same for every car to 1 m; from 40 up a heavy car keeps more of its own speed:

| launch 24 (default) | 0    | 12   | 25   | 40    | 45     |
| ------------------- | ---- | ---- | ---- | ----- | ------ |
| off the lip (m/s)   | 25.6 | 28   | 30   | 32-37 | 33-40  |
| apex (m)            | 12   | 13.4 | 14.3 | 16-19 | 17-22  |
| lands (m)           | 52   | 61   | 68   | 78-97 | 82-115 |

| stock car, lands (m) | 0   | 12  | 25  | 40  |
| -------------------- | --- | --- | --- | --- |
| launch 16            | 28  | 35  | 47  | 58  |
| launch 20            | 39  | 47  | 53  | 62  |
| launch 24            | 52  | 61  | 68  | 78  |
| launch 28            | 67  | 77  | 85  | 96  |

Every placement, flown in its arena by `tools/boostcheck.ts` (light / stock / heavy = Apex 900 kg, Interceptor
1300, Stomper 1700; from 0, 12, 25 and 45 m/s, on line and 1 m off either side, throttle held / coasting / braking
after the landing). It fails on no launch, a roof landing, a car left on its roof, a wreck or leaving the fence; walls
met in the air or after the landing are counted and reported (the owner: "it's fine if you hit a wall"). As the kit
pass left them, 2026-12-26 (the map agents re-aim them): no wrecks, no hit points lost, no roof landings:

| arena     | piece (x, z), heading                       | lands m | into a wall |
| --------- | ------------------------------------------- | ------- | ----------- |
| Stadium   | ramp (-16, 34), south                       | 52-111  | 8 of 54     |
| Stadium   | ramp (16, -34), north                       | 52-111  | 6 of 54     |
| Melee     | ramp (-17, 24), east                        | 52-111  | 9 of 54     |
| Melee     | ramp (17, -24), west                        | 52-111  | 10 of 54    |
| Tundra    | ramp (30, 58), south, onto the ice arch     | 40-111  | 1 of 54     |
| Tundra    | ramp (-36, -44), north                      | 53-111  | 8 of 54     |
| Plaza     | ramp (40, -58), east                        | 37-61   | 21 of 54    |
| Road Kill | ramp (-76, 34), south                       | 37-111  | 11 of 54    |
| Road Kill | ramp (86, -36), north                       | 37-111  | 21 of 54    |
| Dungeon   | ramp (22, 31), south                        | 52-86   | 14 of 54    |
| Dungeon   | ramp (-16, -21), north, onto the gallery    | 55-75   | 24 of 54    |
| HIRISE    | ramp (32, 7) on the roof, west              | 52-94   | 13 of 54    |
| HIRISE    | ramp (-19, -35.5) on the roof, east         | 52-80   | 19 of 54    |
| Atomic    | ramps (37, 15) and (-15, 37), to the middle | 43-111  | 11 of 108   |

Pads: Stadium 4 before the big kickers (cap 40), Atomic 4 and Downtown 2 on the kickers' run-ups, Road Kill 1 on the
flyover (0, 82), HIRISE one on a long lane of each covered deck: P1 (6, -30) east, P2 (24, 22) west, P3 (16, -24) east.

(The reasons below were written for the old, fixed 16-24 m/s hop.)

Why there, and why not elsewhere:

- **Stadium.** Since map changes 3: real boost before the big kickers (they are aimed further in, 28 degrees, so the
  long flight stays on the track), a capped strip (30 m/s) on each run-up to the hoop and on the crown of the
  bunker's roof, and the two boost ramps clear of the hoop's line, over the bunker's side ramps.
- **Plaza.** The owner's: the canopy's repair. From the ground south of the deck, east along the canopy's length (the
  tower stands behind it, the wall at its east end). It lands 10-14 m onto the canopy at 21 m/s with 30 m to the
  wall: brake, or turn left off the north edge. Throttle held all the way meets the parapet wall (flowcheck: a
  corner, reported). A launch taken half off the strip comes in low: the canopy's nose is for that.
- **Melee.** Down the hall both ways, over the gantry (map changes 3): the length is the only 110 m of clear flight. The
  ramps stand 11 m from the gantry's edge, so cars pass over its deck and under the crane girder.
- **Tundra.** The arch was wing-only and had spires across its north end. The river ramp is a crossing between the
  bridges that needs no bank ramp.
- **Road Kill.** The lots are its open floor; the roofs are 6-13 m with walls or the scaffold in every run-out, the
  catwalk is 4 m above the flyover and 10 m off its side.
- **Dungeon.** Two flights over the chasm, one each way: southward onto the open south bank, northward onto the
  gallery (at racing speed; slower, under it onto the north floor). The ram's
  stone keeps its kicker; the beam's repair is 12 m up.
- **HIRISE.** The roof only: under the covered decks' beams there are 6.4 m, the smallest hop's roof line is 7.6 m.
- **Atomic** (map changes 3): two ramps over the core (r 40, at 67.5 and 337.5 degrees, heading for the middle, launch
  27). From a crawl you come down on the apex; faster, you clear it and the shaft (81 m from 12 m/s, up to 111 m flat
  out, at the foot of the bowl). A slow heavy car clips the apex. Its four pad-fed kickers stay.
- **Downtown** (map changes 3): five ramps. Two launch at 34 across Union Square, roof to roof (90 m; the roof's 27 m
  keep the run-up slow), one from the square onto the lift tower's deck (the shaft behind it stops the fast ones), one
  from the south street onto the east bottom roof, one from the garage's roof over the west street.

Checks (after / before, where there is a before): `tools/flowcheck.ts` on the seven changed arenas: the same issue
lists as master except Plaza's canopy corner (above). `tools/hitbox.ts`: boost ramps 0.00 m over, 0.18 m under.
`tools/pickups.ts`: every spot as before, Tundra's arch and Plaza's canopy now "jump", 3 of 3. CPU drivers
(src/sim/nav.ts, bot.ts): no nav edge runs against a strip's arrows, edges along them cost 0.6; a wedge has no nodes
and one launch edge from the nodes behind its foot to where the flight comes down; a driver on that edge goes round to
a point 16 m behind the foot unless it is in the funnel and pointing along the arrows, then steers along the axis, and
keeps its wings shut for the flight. `tools/bots2.ts all 60 2`, s stuck per bot-minute, before -> after: Stadium 5.2 ->
4.9, Melee 5.9 -> 6.1, Tundra 8.7 -> 7.5, Atomic 6.1 -> 4.5, Downtown 6.1 -> 5.2, Plaza 6.7 -> 5.2, Road Kill 5.7 ->
5.7, Dungeon 9.2 -> 9.0, HIRISE 11.5 -> 11.9 (the figure moves +-1 with any geometry change). `tools/boostbots.ts`
counts their launches and landings. Sheet: runs/boostpads/sheet.jpg (`tools/boostshots.ts`, `tools/boostcheck.ts
--json`, `python3 tools/boostsheet.py`); plans for placing: `tools/boostplan.ts` + `tools/boostplan.py`.

## 1. Stadium (Rush Battle 1): the hoop

A floodlit stunt bowl. Outer track: eight kickers all facing counter-clockwise (a loop of jumps, 2.4 m and 2 m
by turns; a boost pad before each big one). Four grandstand decks (6 m) stand against the wall, each with a 16 m wide
ramp up from the track, open bays underneath, no railings. The infield is open floor all the way in from the track
(map changes 3: no jersey ring). In the middle a concrete bunker (doors north, south-east and south-west, sonic
inside) with a roof you drive onto from east, west and south. **The line through the hoop** runs north-south through
the middle, both ways: from the south, between two tyre walls, over a boost strip, up a 36 m ramp (its upper part a
bridge you can drive under), over the crown on the roof and its strip, through the hoop, down on the north kicker's
back or the track behind it; from the north, off a boost strip and the north kicker, through the hoop, over the bunker
and down the south ramp. **The repair floats in the ring** and is taken by going through (`powerReach` 6 m).

```
              #####=M=#####
           K      ##v##      K
        =         | R |  <- hoop
      =     m     / ^ \     G     =
     ==      P [bunker S] i       ==  invis / shield decks E / W
      =           | ^ |     r     =
        =       oo  ^  oo       =
           K      =r=        K
```

Around it (deco, src/view/stadium.ts): a two-tier bowl in 32 sections (aisle stairs, vomitories, a concourse under
the upper tier's overhang, suites and a press box, an LED sponsor ribbon), video screens north and south, six
lattice floodlight towers, pennants round the rim; the crowd stands up for kills and the north end for the hoop
jump. The floor carries a dressing layer (src/view/stadiumGround.ts): grime where things meet the ground, worn track
paint.

Hoop: centre 12.5 m up at z 40, 14 m clear, a channel ring on a lattice rim and two legs, 3.5 m of air under it
(`HOOP` in battle.ts; its lights: src/view/stadiumHoop.ts). `tools/hoopcheck.ts` flies the lines (three cars, a crawl
to 44 m/s, up to 7 m aside and 12 degrees across): from the south 124 of 126 go through and take the repair, from the
roof 125, from the north 126. Run it after touching anything on the line. The two run-up strips and the crown's push up
to 30 m/s (`STADIUM_RUN`), which is what makes a crawl fly the same line.

Outer kickers: the small ones aimed 12 degrees in from the tangent, the big ones 28 with an uncapped pad (70-90 m of
flight, down on the track in front of the next deck). Two boost ramps, (-16, 34) south and (16, -34) north, fly over
the bunker's side ramps and across the infield (52-110 m).

Weapons: M / r / P on the north / south / west decks, S in the bunker,
G / g on the track between kickers, m at the north-east diagonal, B (ram) in the south infield beside the south ramp.
Power-up spots: the hoop, the east deck, the east and west infield, the south-west track.

## 2. Melee (Battle 2): the gantry gap

An aircraft hangar. Office mezzanines (6 m) along the north and south walls (garage bays below), each reached by a long
ramp up a side wall (north from the east, south from the west, so the upper level is a loop). A steel gantry bridge
crosses the hangar between them, **broken over the glowing blue pool**: kickers on both broken ends. **The crane holds a
pallet in the gap with the repair over it: jump the gap and you have it.** No rails anywhere: every edge is a 6 m drop,
marked by a lit kerb line, red-and-white paint and studs. Ground floor: a parked jet (drive under its wings, or up the
maintenance ramp onto the south wing: invis there), one container yard with three leaning containers as a ramp onto it
(ram on top), fuel tanks with crates by the end walls.

The jet is a generated model (owner: "improve the airplane"): greybox at the game's size
(tools/blender/jet_greybox.py) -> Nano Banana 3 concept -> Tripo H3.5 (tools/jetgen.ts, assets/env/jet/) ->
tools/blender/jet_build.py (welded, the stores under the wings cut away, the wings' tops flattened to one plane at
2.85 m, 5000 drawn / 1800 collision triangles, a fresh uv and 2048 albedo, a lightmap chart per uv island) ->
src/sim/arenas/models/jet.ts + public/models/arena/jet.webp. Prim `mesh` (src/sim/arena.ts) places it: part
"draw" (deco, the arena shader samples the model's albedo, the bake lights it) and part "col" (ghost, the decimated
twin; tools/hitbox.ts: within 0.07 m). The wing route: a 6 m ramp (2.85 m, 14 m long) up to the south wing's
trailing edge outboard of the tailplane, 7 m of flat wing, off the leading edge forward; driven at 6-20 m/s, you
can also stop on the wing.

```
  ##################################################
  #  = = = = r = = = = = = N mezz = = = = = = = = /#   <- ramp up the east wall
  #   G (bays)          |gantry|                 / #
  #                     |  K   |       [cont]B    #
  #  [ jet ]   ~~~~~~~~~  gap  ~~~~~~~~  [cont]    #
  #   (shield) ~~~ S ~~~  (R in the gap)           #
  #/                    |  K   |                   #
  #/ = = = = = = = = = = S mezz = = = M = = = = = #
  ##################################################
```

Layout fixes (tools/flowcheck.ts): the pool's end ramps were built backwards (the pool was sealed); the mezzanines
run wall to wall with store rooms under the ramp tops and deflectors in their corners; gantry rails only over the
pool (past it the sides are lips), no boost pads and 1.1 m kickers (a boosted car flew the far gantry into the back
wall); crate piles are islands (gap fills between crates closer than a car); the jet has a keel under its belly;
the leaning containers are three wide (two, 4.9 m, only took a car lined up dead straight: bots never made it).
Quality pass 2: a service ramp (a 1.3 m tabletop, 9 m ramps east and west, 8 m wide) on the open north-east and
south-west floor at +-46, +-36, each with an item on its deck; the crate piles that stood at +-70, +-36 are gone (they
lay in the ramps' landing lanes); the mezzanine rails run up to the wall ramps' tops (a 6 m gap beside each let a
car turning off the ramp drop over the inside edge).

Map changes 3 (docs/handoff/map3-melee.md): rails gone; 6 columns on the floor instead of 44 (brackets off the walls, a
deep edge girder, one pier per gantry half); corner plates where the wall ramps and the gantry meet the decks; the four
crate piles off the open floor; boost ramps over the gantry instead of the pool.

Signature: the gap jump over the pool, through the repair. Weapons: M on the south mezzanine (west of
the gantry), r on the north one (east of it), each away from the spawn on its deck; B on the gantry, S at the bottom
of the pool (slippery, everyone sees you), m on the east apron south of the tanks, g on the south-west service
ramp, G in the north garage bays, P on the container tops. Power-up spots: the gantry gap, the jet's wing, the south
bays (east), the north-east service ramp, between the pool and the jet. Boost: two boost ramps
over the gantry, one each way down the hall.

## 3. Tundra (Battle 3): the ski jump

A winter-games hall open to the sky (light banks over the long walls; outside a moonlit valley, src/view/env/
tundra.ts), 240 x 176 m since map changes 3. **The river** (src/sim/arenas/tundraRiver.ts) runs east-west: a trough
48 m wide and 2 m deep, 14 m of flat bed (12 m of ice) and banks you drive up or down anywhere: one long curve in and out
of the climb, 13 degrees at the steepest (a 43 m radius at the foot, 29 m at the crest), so crossing the lip costs next to
nothing (`tools/lipcheck.ts`: every car, speed and angle against flat road); a bowl at each end to come round in, a 12 m
lane past the bowls. The ice is `rink` ice (ArenaDef.rink, tuning `ice.drive`): the engine's pull holds on it, steering and
brakes slide. At the two hump bridges (2 m crown, no railings, 3.4 m clear) the river is 36 m wide and the banks steepen
into abutments by drawing back from the bed, so nothing sticks out into it; under the gallery the north rim draws in too.
Lamps set flush along the rim draw its line. **The ski jump**: a ramp up the south
wall to a 12 m tower, the in-run (16 m wide, a boost strip down its west lane, the east lane is the way up), a take-off
that bends up to 5.6 m, 23 m of air over the river, a landing hill that is itself a launch back. **The tunnel** (13 m
wide, 6.2 m high) goes east-west through the in-run; **the gallery** (5.1 m clear, two columns) carries the landing
hill's head over the north bank's lane. So each bank can be raced end to end, and both close into loops over the
bridges, or round the walls. An ice arch over the river east of the jump (its feet on the banks' slopes), a
quarter-pipe on the east wall ending in a horn you can ride from the south, two frozen lakes, a research station, a
drill rig to drive under.

```
  ###############################################
  # [station S]           P                     #
  #  ~~lake~~          landing hill      rig  q# #  <- quarter-pipe + horn
  #                  ==gallery=== <-(boost to arch)
  # (bowl ~~~G bridge~~~g~~ ^ ~~[arch R]~m bridge~~ bowl)
  #      (boost north)-> take-off               #
  #                  ==TUNNEL====    ~~lake B~~ #
  #                    tower M /=====/          #  <- ramp up the south wall
  ###############################################
```

The walls (src/sim/arenas/tundraWalls.ts): a drilling station's yard wall. One windbreak of corrugated steel on a concrete
plinth with a post every 15 m, and in its bays, each written out by hand and none like another: orange modules 01 to 17, the
first expedition's timber hut, stores in containers, two power houses, garages, walls of cut snow, bays left bare with their
bracing, shoring and patches; the end walls' tops rise and fall with what stands on them. Over
the long walls the station's two halls (data/tundraroof.json, view/env/tundraBanks.ts): an open gallery between steel columns,
riveted trusses, steep roofs under sliding snow, the names STATION 78 and TUNDRA on the ridges. The ice arch is carved ice
(tundraArch.ts) round the old deck and legs, which are what collides. What the big pieces are built of: tundraDress.ts. The snow has a map of its own
(tools/tundra_tracks.ts, tools/tundra_ground.py): ruts and packed snow where the CPU drivers drive, wind ridges elsewhere.
After moving a ramp, the river or a pickup: run both, or the ruts go where nobody drives.

`tools/riverrun.ts` races lines (the river, the tunnel loop, round the walls) with a line-following driver and lists every
hit: run it after moving anything here.

Signature: the ski jump over the river (and the landing hill's jump back). Weapons: M on the tower, r on the landing
hill's head, g in the river west of the jump, G / m on the bridges, B on the south-east lake, S between the domes, P on
the ice arch. Power-up spots: the north bank behind the landing hill, both river bowls, the tunnel, the quarter-pipe's
foot, the south-west field.

## 4. Atomic (Battle 4): over the core

A reactor plant at night, and a bowl to ride. The middle is the open reactor shaft: no railing (owner), a lit red kerb
line, hazard plate and red studs mark the edge; drive in and you're gone. Four bridge ramps climb to **the apex**, a platform on the
reactor vessel (src/sim/arenas/atomicCore.ts; rocket and the shield, like Rush's power-ups in the centre). From the apex you glide out over the
core to four pads on pylons (repair, missile, ram, invis); kickers on the outer ring are aimed at them. Two
cooling towers, two tank farms that leak ooze (slippery, glowing; it sticks to the tyres and burns; sonic by one) and overhead pipes
break up the outer ring's diagonals. Its four open quarters (a bare ring road before quality pass 2) each hold a set
piece: north and south a **pump house** on the bridge ramp's line (two plant rooms under one roof, a 6.4 m
drive-through between them with chamfered mouths, a power-up inside it), east and west a
**sump cap** (a 2.2 m octagonal mound of grating just off the ramp's line: a slope on every side, so it stops nobody
and is a jump from any direction; mine / grenade on its crown).

```
                 (tower)        o pad R
        o pad B      \         /
                   ===  P  ===
       K     ===   XX apex XX   ===     K
   [tanks]   ===   XX  r/sh XX  ===  (tower)
       ~~    ===    G  ===               ~~ S
        o pad invis              o pad M
```

**The bowl** (map changes 3; owner: "make the border wall like a bowl, so you can wall-ride around it";
`ATOMIC_BOWL` in src/sim/arenas/battle.ts): the whole perimeter is a bank from the floor at r 107.7 to a lip at r 122,
11.2 m up. The curve tightens from an 18 m radius at the foot to 8.5 m at 81 degrees, then 1.2 m straight; 128 facets
round. Slopes: 20 degrees 1 m up, 32 at 2.7 m, 55 at 5.4 m, 72 at 8.3 m, 81 at the lip. Over the lip a 1.4 m flared cap
too steep and slick to stand on; the air fence stands 0.8 m in from the lip. Its surface is `Surface.Bank` (tuning
`bank`): full tyre grip however steep, no righting hop while riding, the air assist lines a car up with the slope and
its nose with its flight so it comes back down on its wheels, and upward speed is held to 19 m/s so the lip throws a
car about 15 m over it at most. `tools/bowlride.ts` prints the ride table, `test/bowl.ts` keeps it.

**Flow** (same pass): the bridge ramps and the ram pad's ramp are open underneath from half way up and the bridges hang
on raked struts out of the shaft's wall, so the ring round the shaft (r 24-46) runs on under all four; the pipe
gantries' eight posts are gone; the cooling towers stand 4 m further in (r 93), clear of the bank.

Layout fix: the bridges' legs stand on the rim (they pinched the passage round the rim under each bridge to 3 m).

Signature: launching off the apex and gliding over the core to a pad. Weapons: G alone on the apex, P / B half way
up the north / south bridge ramps (the apex had four things within 20 m), M / S / repair on pads (air or a kicker: 24-40 m/s off it carries you through the pickup), r on the
south-west pad, which also has a ramp up from the ring along its tangent, m / g on the sump caps east / west. Power-up spots: the repair pad, on the bank behind the two tank farms (2.6 m up), the
pump houses' drive-throughs north and south (at the wall behind them the CPU drivers from the east spawns drove against
the kicker's boost pad to reach it).

## 5. Downtown (Battle 5): the rooftop run

A San Francisco hillside: three terraces (0 / 8 / 16 m) joined on each face by two steep streets whose crests launch
you and a middle street; between them the upper terrace juts out as a bastion (an open lip). Union Square (statue)
on the middle terrace, a parking garage on the bottom one (an open car park level under it: the middle street runs
straight through; its roof is reached by two footbridges off the bastions, the old entry ramp started 2 m off the
south wall and climbed at a wall) whose roof kicker jumps north up the middle street to the square, and its elevator
tower (repair) for flyers. The blocks fill each side from terrace to wall (the alleys behind them were the owner's dead ends):
**the rooftop run** goes from the top terrace straight onto the middle blocks' roofs (level with it), off a low kicker
at their far end down onto the bottom blocks' roofs (level with the square), whose street side is an open lip.

```
  top (16)     [tower]   K bastion K   [tower]       billboard, park g, B
               [roof r]   / mid st \  [roof M]     <- middle roofs level with the top terrace
  middle (8)  street  square S statue  street        (deflectors in the corners)
               K drop     bastions       drop K
  street /    [roof]    / mid st \    [roof]   / street (crest jumps)
  bottom (0)  [roof]   [garage P] R   [roof]       <- bottom roofs level with the square, open street side
              bay      under-garage     bay
```

Map changes 3 (docs/handoff/map3-downtown.md): no rails anywhere, every terrace and roof edge is an open lip; the square
holds only the statue; the bastions' faces are stone beds that steer; the garage's lift tower carries a 12 x 22 m
landing deck. **The skyline loop**: west middle roof -> over the square -> east middle roof -> north -> back over the
top streets. The boundary is a street wall of 30 buildings (src/sim/arenas/downtownWall.ts).

Signature: the rooftop run (and the garage-roof jump up the middle street). Weapons: M / r on the rooftops, S in the
square, P on the garage's lift tower, g by the billboard, B on the top terrace's
west wing, G / m on the bottom streets west / east. Power-up spots: the top of the middle street between the bastion
kickers, both bottom roofs, the south street (-14, -122), the top terrace's east wing.

## 6. Plaza (Battle 6): the dive

A corporate plaza at dusk. A raised civic deck (5 m) with the lit tunnel running under it (sonic in the tunnel). A
three-level car park in the north-west (plasma on the roof, nothing else in it) whose roof kicker is **the dive**
over the tunnel's west mouth. An office tower in the south-east with a glowing canopy over its drive (**rocket** at
its far end, by the boost ramp or by wing). Parking lots of wrecks, a loading dock of containers (grenade).
Also: missile in the north-east lot's far corner, gatling in the south-west lot, mine on the west plaza (-80, -44), ram
south of the deck; power-up spots on the deck and the north, west, south-east and east plazas.

**The civic deck** (map changes 3; owner: "too crowded and saps all speed and is hard to navigate"; `plazaDeck()`), built
round ten lines every car holds flat out, straight across it (`tools/plazalines.ts`):

- **Upper terrace** (5 m, z -40..8): the south lane (z -22, 22 m wide) between its two ramps, the south ramp, and the two
  landmarks you turn round: the **fountain** (-31, 4.25) and the **armillary** (31, 4.25).
- **The slope** (z 8..20, the deck's whole width): northbound you drop off it, southbound it launches you to the south
  ramp. In-ground markers run along its top and its foot.
- **Sunken court** (3 m, z 20..40): the north lane (z 30, 20 m wide) with a power-up spot (the repair starts there). Its three ramps climb 3 m, not 5,
  so nothing on it goes down and up again. A planted seat wall round a lamp in each north corner.
- **Lines**: north-south, both lanes, and two diagonals (south-west ramp to north-east, north-west to south-east) that pass
  between the landmarks. Six ramps, 20-22 m wide and straight, on the lines; every edge is open.
- **Turning round** takes one lift or a brake an end: the deck loop (both lanes, radius 26) and the figure eight (both
  diagonals, turned on the east and west plazas). A flat-out half turn needs a radius of 55 m or more; banked ends were
  tried in the sim and every car climbed over them.
- **Pergola**: one row of three columns a wing, 11 m apart, along the south edge: a slalom beside the lane.

```
  ####################################################
  # [car park  P]          ramp            lot M     #
  # [          ]K\    [pl]-----------[pl]            #
  #              ===   sunken court  +  ===          #
  #                    ~~~~ slope ~~~~          dock g
  #  tunnel  -->       (~)     S     (O)        [cont]#
  #              ===    upper terrace   ===          #
  #   B                o  o  o   o  o  o    r         #
  #   lot G                 ramp      B/r=>[canopy r] #
  #                                    [office tower]#
  ####################################################
```

**Planting** (docs/handoff/plazagreen.md; src/sim/arenas/plazaGreen.ts): lawns between the deck's lines, a verge with trees round
the walls, medians on the parking rows, a panel at each of the deck's corners, a grove by the tower. Grass is only a look.

Layout fixes: ramps (not stairs) up the civic deck's east and west ends, four more ways on; the car park's level 1
runs to the walls and its roof ramp climbs the west wall onto a solid corner block (no lane beside it, no pocket
under it); the office tower stands in the corner (a 5 m lane behind it was a dead end); the dock's containers sit on
the wall; the dive aims 172 degrees (at 160 a flat-out launch hit the deck's west face); two spawns moved off walls; the
fountain stands off the deck ramps' lines; deflectors at the top and foot of the car park's roof ramp. The canopy's west edge is a 4 m nose (a 0.6 m rise): the boost ramp south of the deck lands you on the
canopy, and a launch that comes in low rides up the nose instead of meeting the slab's edge.

## 7. Road Kill (Battle 7): the overpass gap

Still the biggest arena, but cut down (owner: "a good design, just too big"): walls at 124 m (were 160; fence
61.5k m^2, was 102k), the blocks and lots moved in, the overpasses and the gap kept their sizes, a container stack
in each open lot. A highway interchange at twilight: a ground grid of roads between four blocks (gas station with
sonic under the canopy, warehouses with an alley, a truck depot of containers, a warehouse with a roof ramp) and
a warehouse strip along the walls. Over it an east-west viaduct (8 m; plasma) and, crossing above it, the
north-south flyover (14 m; only the repair, in its gap: owner, "the upper overpass has 3"). Rocket up the warehouse's
roof ramp, missile in the lane behind the viaduct's east ramps, ram in the north-east lot, the gatling in
the south street, the mine under the flyover (one of each weapon, as everywhere: test/gungame.ts), a power-up spot in the
west street. **The overpass gap**: the flyover's unfinished section, a kicker over the
construction site, the repair hangs in it (every jump across takes it), a billboard catwalk beside it for the flyers. Wrecks and barriers are the traffic.

```
            [warehouses]   ramp=====flyover end
   gas S    [billboard]       |  =  |   [warehouses]  invis alley
            ===== gap (K) ====|  =  |
   ==========================viaduct r ===== B =========
   ramp     [roof P]          |  =  M         [depot g]
            [warehouses] =====flyover end   ramp
```

Layout fixes: the flyover runs to the walls (solid piers at its ends, a corridor behind them was a 20 m dead end) and
each end, like each viaduct end, is an overpass: ramps down both ways along the wall (up one at speed you carry on
down the other; they were T junctions with a rail 16-18 m past the top), with 38 m of open ground below their feet;
both broken ends of the gap have full-width kickers (southbound used to drive off onto the scaffold) and the gap is
14 m; its boost pad is on the north span, southbound (northbound it flew every car the 75 m north span into the end
wall, in the air; the south span is 150 m); the scaffold fills the gap's floor, the cones stand clear of it; the outer warehouses sit on the walls and meet
at the corners (2 m slots behind them stopped wall slides); wrecks against the viaduct's rails, none on the flyover;
the warehouse roof ramp is linear (its steep middle threw cars over the roof).

Since map changes 3 (docs/handoff/map3-roadkill.md): 16 openings in the overpass rails, 10 piers where there were 40 (two
portals and two hammerheads under the flyover, four hammerheads under the viaduct), no handrails on the ramps, the
barriers down to two short runs at the south portal, lamps on wall brackets, a boost ramp over the viaduct each way.

Size (`node --experimental-transform-types tools/arenasize.ts`: drivable area on wheels, median distance between two
random drivable spots, median sightline at car height):

| arena            | fence m^2 | drivable m^2 | apart p50 / p90 | sightline p50 |
| ---------------- | --------- | ------------ | --------------- | ------------- |
| Road Kill (H160) | 102 400   | 105 444      | 156 / 270       | 74            |
| Road Kill (H124) | 61 504    | 70 506       | 125 / 217       | 50            |
| Stadium          | 38 013    | 40 446       | 100 / 168       | 49            |
| Plaza            | 44 100    | 47 016       | 106 / 179       | 49            |
| Melee            | 28 000    | 35 271       | 90 / 150        | 41            |

Surfaces and light since quality pass 2: docs/handoff/quality2-roadkill.md (lamp colours by place, lane paint on the
paint layer, jointless deck and wall concrete).

Light: its lamps (data/lights.json `roadkill.lamps`: under the viaduct and the flyover spans, the wall lanes below
the overpass ramps, the warehouse fronts, a lamp per open lot and both sides of each container stack, the gas
station, depot and catwalk) and `exposure` 1.12; the cover containers use tints that read under sodium light (blue /
purple ones went near black). `tools/light2.ts` on all 835 chase-cam spots: none under the target (worst p10 8.7,
median p10 25, median 60; the H160 layout had 224 of 1243 under).

## 8. Dungeon (Battle 8): the broken bridge

A mossy stone vault, 160 x 120 m, under a low roof. A bottomless chasm (104 x 16 m) splits it east-west; **the broken
bridge** crosses it in the middle, its span fallen in (jump the 9 m break, or fall: the repair hangs in the break, every jump across takes it).

The lines (docs/handoff/map3-dungeon.md; `tools/dunlap.ts` drives them with every car):

- **The loop**: round the bridge's feet and both ends of the chasm, straights at z +-43 joined by 43 m half circles.
  Nothing stands in it: every car laps it at about 32 m/s without the brake, either way round.
- **The lip lanes**: along each bank beside the chasm, through an arch and the low passage under the bridge head,
  throttle held all the way (34 m/s).
- **The bridge**, throttle held; **the ram's stone** (a low kicker on the south bank at x 30).
- **The gallery** (7 m): a U along the north, east and west walls, up a straight ramp against each side wall. It has no
  legs and no railings: half arches corbelled off the walls carry it, and you drop off it anywhere.
- **Two boost ramps**: (22, 31) southward over the chasm to the south bank; (-16, -21) northward over it:
  onto the gallery from about 27 m/s, across to the north floor below that.

```
  ####################################################
  # P = = = = = = = = M gallery = = = = = = = = = = R #
  # =        p              /                       = #
  # =      (arch)     s   | b |   v boost  arch G   = #
  # S    XXXXXXX o XXXXXXXX X XXXXXXX o(B) XXXXXX   m #  <- chasm, bridge broken in the middle
  # =     arch g    ^boost| K |       k      col    = #
  # /                     s /       p               / #
  #                                                   #
  ####################################################
```

Weapons: missile on the north gallery 0, 52; rocket in the gallery's north-east corner 71, 51, plasma in its north-west -71, 51; sonic under the west wing
-70, 10; mine under the east wing 70, 28; gatling under the south-west arch -34, -17;
grenade under the north-east arch 34, 17; ram on the chasm's stone 30, 0. Power-ups: the bridge's break, the
east gallery's south end, the south bank 22, -34 (where the boost ramp comes down), the north bank -35, 34.

Kerbs stand at the chasm's edge beside each bridge ramp and round both of its ends (the inside of the loop's bends);
between them the lip is open. A long shallow guide under each wing leads a car running wide along the ramp's side.
All cover is inside the loop: three arches (one broken), a ruined column, a rune block, the guardians' plinths against
the bridge ramps.

Masonry (`src/sim/arenas/dungeonStone.ts`): the arches (wedge voussoirs, keystone, hood mould, moulded piers; one
collision prism per stone), the gallery's half arches (`galleryRib`) and the bridge heads (abutment wall, the fallen
arch's stub on a corbel, the ragged break, coped parapets). Dressing (deco, `src/sim/arenas/dungeonDress.ts`, which also
owns every baked lamp): a coffered ceiling of stone beams, wheel chandeliers and violet lanterns hung close under them
(19 m and up), amber lanterns under the galleries / on wall brackets / off the wing ramps' sides / under the arches /
off the bridge's parapets, guardians holding crystals beside the bridge ramps, banners and doors on the walls; the
chasm is dressed stone under the lip, then bedrock with ledges down to a slime river in mist
(`src/view/env/dungeon.ts`).

## 9. HIRISE: the car park

Ours, not one of Rush's (owner: "a parkade, 3 or 4 levels, ramps going up and down per floor, gaps in each floor so
you can fall down a level, an elevator to the top; no jump ramps"). The top four decks (P1-P3 covered, the open
roof P4; 8 m floor to floor, 7.2 m clear, 0.75 m beams) of a ten-storey car park among the towers of a night city,
132 x 88 m, the street 40 m below. Accent parking blue (#2b78ff); each deck has its own colour (yellow, red, blue,
green: column bands, the wall band over the blockwork, numerals, a wash of light on the corkscrew block).

Ways up and down (all two-way, no kickers, flowcheck clean):

- **The corkscrew**: a helix in the south-west block (lane 12 m wide round a 13 m core, 7.7 deg, a flat landing at every
  deck). Its mouth is a quarter of the turn: the block's whole east side is open, its north corner is cut off and the
  south jamb is a 45 degree wall, so a car running wide comes out onto the deck. A painted dado with each turn's
  colour, a white bulkhead every quarter turn, a lit strip on the core between them; a spire on the core.
- **Three straight ramps** scissored round the edge (12 m wide; ramp 1 40 m long, ramps 2 and 3 36 m): P1 -> P2 north
  along the east edge, P2 -> P3 west along the north edge, P3 -> roof west again. The outer side has a barrier and a
  louvre screen up to the deck above; the inner side has a skirt you can cut across at the foot, a guard wall only where
  the deck above is too close to fall past, and nothing over the last ten metres: ramp and deck run into each other.
- **Under ramp 1** (P1): the ramp's upper half is hollow. The old dead end behind it is a way through: in from the
  north-east corner, out west under the ramp (or back).
- **The bridge** (P2 only): a steel deck straight across the atrium (x 9..20), open-sided, a drop to P1 either side.
- **The lift** (below): ground <-> roof through a notch at the atrium's west end, driven across north-south.
- **The roof's boost ramps**: west along the atrium, east along the south parapet; a flat boost pad on each covered deck.
- **Holes**: the atrium (22 x 18 m, roof to ground, no rails, its edges sloped off into the hole), the lift shaft (a rail on
  its closed west side only), the well over each ramp (no rails) and a missing slab bay on each upper deck (P2 south, P3
  south, the roof west): every drop is one deck onto clear floor, except the atrium (as far as you like).

```
  one deck, before map changes 3 (its columns `o` are gone; the frame is the same: tools/hiplan.ts draws the current one):

  /core#####[ ramp P3 > roof ]###[ ramp P2 > P3 ]########core\      P1: ramp 1 rises north on the east edge
  #  NW bays      (P3: wedge;     (P2: wedge; P3: well)       #      P2: its well, ramp 2's wedge on the north edge,
  #  cars         roof: well)                                 #          a missing bay on the south edge
  #   o       o        o        o        o          o      [r]#      P3: ramp 2's well, ramp 3's wedge, a missing
  #                 +----+----------------+                [a]#          bay on the south edge
  #  bay XX (roof)  |LIFT|  atrium  (R)   :  open east end [m]#      roof: ramp 3's well, a missing bay on the west
  #                 +----+----------------+                [p]#          edge, pole lamps, the gantry over the atrium
  ######+                                                  [1]#
  # ((  | mouth >      o        o        o          o         #
  #  )) |                                                     #
  ######+####XX bay (P3)####XX bay (P2)##################core/
```

Each deck its own things to drive round (quality pass 2; the plan above is the shared frame):

- **P1, long stay** (amber): an island of bays in the west hall (two rows nose to nose round the hall's column).
- **P2, the works** (white / red): the bridge over the atrium; a site hut and a store against the south parapet, cones.
- **P3, laid up** (green / blue): cars under dust covers (an island of them in the west hall, half the edge bays).
- **The roof** (moonlight): two chiller units (one against the south parapet, one end on to the lane); lamps stand
  against the parapets, floodlights on the lift mast light the middle.
- **Columns**: five a deck, none in a lane: four round ones in the atrium's corners, inside the hole, one in the west hall.
- Parked cars stand against the parapets only, in runs of two to four with four or more bays open between runs (the
  slot between neighbours is filled: `gap fill`); the islands collide as one block to roof height.

`(( ))` the corkscrew in its block, `LIFT` the lift's notch (the mast on its atrium side), `XX` a missing bay, `o` a column.

**The lift** (src/sim/world.ts `stepLifts`, `ArenaDef.lifts`, tuning `lift`): a 10 x 10 m deck with kerb rails east
and west and corner posts, its mast a braced lattice wall on the atrium side. A continuous cycle: 3 s at each of the
four stops, 7 m/s between them under 8 m/s^2 (a car stays on going down), ~30 s a round trip; on the ground it sits
on a low podium (a frustum you drive over when it is away). It is a _mover_: collision triangles that shift
vertically in the static world (src/sim/collide.ts `moveTris`; rays, spheres, shots, mines, the camera and the CPU
drivers' probes all see it where it is), stepped per physics substep, part of the state hash (`match` section), so
online lockstep carries it. Cars ride it on their suspension (ride height within 0.2 m, never a wheel off); going
down, the deck never comes within 2.6 m of a car in the shaft below (any body sphere under the footprint): it stops
over it and after 1.5 s goes back up to the stop it left; a car that falls down the shaft lands on the deck or the
podium; resting mines ride along. The view (src/view/hiriseDress.ts): the generated cage, a level display over each
open side, gate bars that drop while it moves, and a call board on the mast at every deck (four dots: where it is;
an arrow: where it goes next; green waiting, amber flashing just before it leaves and while it moves). CPU drivers
don't plan with it (their nav sees the shaft as a drop) but ride it when they are on it. test/lift.ts.

Dressing as gameplay: parked cars nose to the parapets
(generated saloon / SUV, tinted; a few under dust covers), two trolley bays, a ticket booth with a raised arm on
the north edge, a pay station at each stair lobby; overhead and soft: beams,
pendant tube fittings, cable trays, sprinkler mains, jet fans, height bars at the ramps, the hung signs.

Signature: the atrium: drop a deck (or three) onto someone, or glide from the roof to **the cradle**, a maintenance
platform hung in the middle of it 5.4 m under the roof (repair: by wing, or a precise drop off the roof's east
edge). Three things a deck, in different bays from deck to deck, none under a hole in the slab above, and only the
cradle in the atrium's column. Weapons: M / r on the roof (west, south-east), S in the corkscrew between P2 and P3
(enclosed, point blank), g on P1's south lane, G north-west on P1 (beside the island), m at the top of ramp 1 on P2 (north-east),
B on P2's west lane, P on P3's east lane. Power-up spots: the cradle, P1 under ramp 1, P2 east, P3 where its ramps meet
(north), the roof north of the atrium.

Rules on four decks (all kept): KING OF THE HILL uses the spawns' spots (two a deck; the zone is 5 m tall, so a
hill is one deck); THE FLOOR IS LAVA floods P1 (go up a deck); the closing ring is a cylinder through every deck
round the atrium; meteors fall from under the soffit indoors (6 m) and from the sky on the roof; the minefield
drops on any deck.

Generated pieces (owner rule: greybox -> NB3 -> Tripo -> Blender): tools/hiprops.ts, tools/blender/
hirise_greybox.py and hirise_build.py -> src/sim/arenas/models/hirise.ts + public/models/arena/hirise.webp (one
2048 atlas; alpha under 1 = lit windows / screens): the ticket booth (1600 tris), the pay station (500), the lift
cage (3200, drawn by the view), a saloon and an SUV (900 each; collision: two convex hulls, body and cabin, up to
0.3 m of air in the wheel arches: a deliberate exception).

Size (tools/arenasize.ts): one deck's fence is 11 616 m^2; drivable over the four decks, ramps and the corkscrew
38 700 m^2 (Stadium 40 446, Melee 35 271); two random spots are 55 m apart on plan (p90 96) and usually a deck or two
apart in height; the sightline figure (86 m) is inflated by rays leaving through the open sides: inside, lines run
40-60 m between the columns, cores and ramp wedges.

Light (tools/light2.ts, 458 chase-cam spots on all decks, the final bake): 10 under the target (2%), p10 of p10
21.3, median p10 37, median 79. Baked: a downward spot per pendant fitting (pools, the soffit lit by the bounce; a tenth of the tubes
dead, a quarter warm), level-colour washes on the corkscrew block, warm lobby spill at the cores, bulkhead lamps in
the corkscrew, pole lamps + moon + sky on the roof; `denoise` in data/lights.json (a gaussian over the atlas: ~250
small lamps under low ceilings left sampling noise that read as static) and bake levels kept high with `exposure`
0.33 (RGBM steps showed at low levels).

## 10. STATION: the terminal

It is STATION wherever the game names it; the signs inside it say MERIDIAN TERMINAL. Plan and
state of the build: docs/handoff/station.md. src/sim/arenas/station.ts is written in the plan's directions (e east, n north; the game's
x is -e).

- **The concourse** (140 x 150 m, floor at 8 m): a 346 m loop, 12-13 s a lap; six tall windows in each long wall. Four boost ramps
  onto the catwalk behind the departures board (rocket), the ticket ledge (plasma), the window sill and the rotunda's roof
  (power-ups). Missile on the mezzanine, gatling on the loop.
- **The platforms** (floor at 0, 6.4 m under the beams): an island between two tracks, a side platform beyond each. Three jumps a
  track, two of them out to the island and one back; the grand loop takes four of the six (424 m, 21 s).
- **Between them**: two stairs 14 m wide (hollow at the top: sonic and a power-up under them), two ramps 10 m wide, two light wells.
- **The track beds** kill at any time (`TrainsDef.killY`): their floor stops shots, but is no floor to the drivers' graph
  (`CollisionWorld.pits`); the jumps over them are handed to it (`jumps`).
- **The trains** (src/sim/trains.ts, tuning `train`): worked out from the match clock and seed, no state. One every 22 s, the tracks taking
  turns. Most brake, stand 4 s and leave (16.7 s in all); 3 in 10 run through. A standing train shuts all three jumps. Touching one
  anywhere is the end; the kill is the last attacker's (KNOCKOUTS). `World.trainWarning` has the warnings for boards, lamps and the PA.

`tools/stationlines.ts` drives every line with every car, `tools/stationbots.ts` counts what the CPU drivers do there, test/station.ts keeps
the rules, `tools/stationshots.ts` takes the pictures.
