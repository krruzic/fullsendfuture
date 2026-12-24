# Arena design notes

The nine battle arenas (src/sim/arenas/battle.ts; HIRISE in src/sim/arenas/hirise.ts) are built from the kit (src/sim/arenas/kit.ts: perimeter walls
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

## Pickups you can get

Every pickup and power-up spot has a way there (owner: "check that all power-ups are reasonably obtainable"):
on wheels (a path on the drive graph), a jump you can make over a wide speed range, or by wing for the spots meant
for flyers (the repair spots on high: Stadium's hoop crown, Melee's crane cab, Tundra's ski-jump tower, Downtown's
elevator tower, Plaza's canopy, Dungeon's beam; Atomic's missile / sonic / repair pads also by their kickers; Tundra's
arch and Plaza's canopy also by their boost ramps: CPU drivers take both, 3 of 3 in ~19 s).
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
- **Power weapons and power-ups on the exposed / committed spots** (decks, roofs, bridges, the pit rim, a basin);
  common weapons on the main lines. The deliberate special spots stay: the wing-only repair spots, Atomic's sonic pad,
  Melee's wing, Stadium's hoop.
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

- **Arrow strip** (flat, Rush's): a push of 27 m/s^2 along the arrows while a wheel is on it. A strip can carry a
  **cap** (the speed it pushes up to and no further): Stadium's.
- **Boost ramp**: a wedge 2.8 m wide (the widest car is 2.25) and 6.9 m up a 30 degree slope (6.0 m run, lip 3.45 m),
  with a 3 m strip on the floor before it. The strip **sets the launch**: it brings the speed along the slope to the
  ramp's own launch speed (a push of 90 m/s^2 from below it, a drag of 260 from above it), takes the sideways slide
  off, holds the car to the slope's line until its middle is past the lip and holds that flight for 0.12 s more (the
  chassis scraping over the lip). So the hop is the same from a crawl or flat out, for a 900 kg car or a 1700 kg one:
  the landing spread is 1.5-2.5 m per ramp, and a ramp can be aimed at a pickup. Without the drag a flat-out car left
  the lip at 35 m/s and flew 90 m (the Stadium's old failure); without the rest the launch angle was 17-32 degrees by
  car and approach and the landing spread 10-14 m. The push and the centring need the car's middle over the strip
  and travel within 45 degrees of the arrows; the drag acts on any wheel. Collision is what is drawn
  (tools/hitbox.ts: 0.00 m over): skirts that flare 0.8 m to the back (walls: a car that clips one slides along it)
  and a raked bow behind the lip (a car that meets it from behind is turned aside). Deco: rails in the arena's accent,
  a lip plate, hazard blocks along the skirts' feet, lit chevron strips on the floor beside them. Off line: up to 1 m
  off or 20 degrees across, the same hop; 1.5 m off (half on), a short one (10-17 m, on the wheels); 2.2 m off (one
  side's wheels up the wedge), the car tips onto its side and rights itself. BOOST PADS off: no push, the drag stays
  (a plain wedge, a hop of under 12 m); MEGA: 1.3x the launch speed.

Launch speed to hop, on a flat floor, six cars from 0 to 45 m/s (`tools/boostramp.ts --launch=N`; apex = the car's
middle over the floor):

| launch m/s | 14        | 16        | 18        | 20        | 22        | 24        | 26        | 28        |
| ---------- | --------- | --------- | --------- | --------- | --------- | --------- | --------- | --------- |
| lands (m)  | 19.3-20.8 | 23.7-25.7 | 28.7-30.5 | 34.1-36.3 | 40.1-42.4 | 46.4-49.3 | 53.1-56.1 | 60.4-63.3 |
| apex (m)   | 7.0-7.5   | 7.6-8.1   | 8.2-8.8   | 9.0-9.7   | 9.9-10.6  | 10.8-11.6 | 11.9-12.6 | 12.9-13.6 |

Every placement, flown in its arena by `tools/boostcheck.ts` (light / stock / heavy = Apex 900 kg, Interceptor
1300, Stomper 1700; from 0, 12, 25 and 45 m/s, on line and 1 m off either side, throttle held / coasting / braking
after the landing; it fails on a hit in the air, a hard hit within 15 m of the landing, a roof landing, a wreck,
leaving the fence). Ramp rows: speed off the lip / apex over the foot / distance from the lip to the wheels coming
down, the same for the three cars to 0.3 m, so one figure each:

| arena     | piece (x, z), heading          | launch | lip m/s   | apex m    | lands m   | what for                                                                      |
| --------- | ------------------------------ | ------ | --------- | --------- | --------- | ----------------------------------------------------------------------------- |
| Stadium   | 4 pads before the big kickers  | cap 30 | -         | -         | r 92-96   | a crawl makes the same flight as a lap; from 30 m/s up the pad adds nothing   |
| Stadium   | ramp (-12, 24), south          | 16     | 15.9-16.4 | 7.7-8.1   | 16.3-17.9 | onto the bunker's roof over its west shoulder, off it toward the ram          |
| Stadium   | ramp (12, -24), north          | 16     | 15.9-16.4 | 7.7-8.1   | 16.3-17.7 | the same over the east shoulder, off it north past the hoop                   |
| Melee     | ramp (-20, -14), north         | 17     | 16.9-17.5 | 8.1-8.5   | 26.2-27.7 | over the pool, down on the power-up at -20, 15                                |
| Melee     | ramp (16, 14), south           | 17     | 16.9-17.5 | 8.1-8.5   | 26.2-27.7 | over the pool the other way (a loop)                                          |
| Tundra    | ramp (22, -32), north          | 22     | 21.9-22.6 | 10.1-10.7 | 28.2-30.6 | onto the ice arch (7 m), through its repair, off the north end                |
| Tundra    | ramp (-38, 16), south          | 18     | 17.9-18.5 | 8.5-8.9   | 28.8-30.4 | over the river (20 m of ice 3 m down)                                         |
| Plaza     | ramp (40, -58), east           | 24     | 23.9-24.6 | 11.0-11.6 | 31.5-34.7 | onto the canopy (8 m), 9 m before its repair                                  |
| Road Kill | pad (0, 82) on the flyover     | -      | 36-50     | -         | z -30..-68 | southbound over the gap, down on the 150 m south span                        |
| Road Kill | ramp (-80, 43), north          | 18     | 17.9-18.5 | 8.5-8.9   | 28.8-30.4 | over the north-west lot's container stack, down beside the power-up           |
| Dungeon   | ramp (20, 17), south           | 18     | 17.9-18.5 | 8.5-8.9   | 28.8-30.4 | over the chasm east of the bridge, toward the south bank's power-up           |
| HIRISE    | ramp (22, 15) on the roof, south | 18   | 17.9-18.5 | 8.5-8.9   | 28.8-30.4 | over the atrium                                                               |
| Atomic    | 4 pads (unchanged)             | -      | 34-49     | -         | -         | the kickers' run-ups to the pylon pads                                        |
| Downtown  | 2 pads (unchanged)             | -      | 35-49     | -         | -         | the bastion kickers                                                           |

Why there, and why not elsewhere:

- **Stadium.** Flat pads: measured and dropped, a boosted lap inside the jersey ring (four pads on r 50). The lap is
  already at the tyres' limit without them (28-40 m/s, clean); with them every car ran wide into the jersey run's end
  at the west gap (-23 m/s). Kept: the four run-up pads, capped at 30 m/s. From 10-20 m/s a car lands at r 92-96 on
  its wheels, where a lap's 31 m/s lands it with no pad; from 30 m/s up the flight is identical with and without the
  pad (same landing to the metre). Boost ramps: onto the bunker's roof beside the roof kicker (x +-12), not into it:
  a ramp from the south onto the roof's middle fed the roof kicker at 21-25 m/s, which goes through the hoop and then
  into the back of the north kicker (-18 m/s, in the air), every car.
- **Plaza.** The owner's: the canopy's repair. From the ground south of the deck, east along the canopy's length (the
  tower stands behind it, the wall at its east end). It lands 10-14 m onto the canopy at 21 m/s with 30 m to the
  wall: brake, or turn left off the north edge. Throttle held all the way meets the parapet wall (flowcheck: a
  corner, reported). A launch taken half off the strip comes in low: the canopy's nose is for that.
- **Melee.** Over the pool both ways. The crane cab (16 m) and the mezzanines (landing 19 m deep, facing the wall)
  are not hops.
- **Tundra.** The arch was wing-only and had spires across its north end. The river ramp is a crossing between the
  bridges that needs no bank ramp.
- **Road Kill.** The lots are its open floor; the roofs are 6-13 m with walls or the scaffold in every run-out, the
  catwalk's repair is 4 m above the flyover and 10 m off its side.
- **Dungeon.** A crossing that works from a crawl (the bridge wants speed, the ram's kicker a line). The ram's stone
  keeps its kicker (a 3.45 m lip passes 5 m over the pickup); the beam's repair is 12 m up.
- **HIRISE.** The roof only: under the covered decks' beams there are 6.4 m, the smallest hop's roof line is 7.6 m.
- **Atomic: none added.** Its four pad-fed kickers are its launches, the sump caps are jumps from any side, and the
  middle is the shaft: a launcher near it fires careless cars in.
- **Downtown: none added.** Every roof is level with a terrace (you drive on), the elevator tower's top is 8 x 9 m
  with the south wall 27 m behind it, the bottom streets are 20 m wide with spawns at their feet; it has its two
  pad-fed kickers.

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
by turns). Four grandstand decks (6 m) stand against the wall, ramped from the track, open bays underneath and a
gap in the inner rail as a launch lip. An infield ring of jersey barriers and tyre walls opens on the diagonals.
In the middle a concrete bunker (doors north and south, sonic inside) with a roof you drive onto from east and
west; its roof kicker fires you north **through the scoreboard hoop**, and the north kicker fires you back
through it the other way (it is also the landing slope). Repair on the hoop's crown, by wing.

```
              #####=M=#####
           K      ##K##      K
        =         | O |  <- hoop (R on top)
      =   (o)  ---/ ^ \---  (o)   =
     ==  jersey  [bunker S]  jersey ==  invis / shield decks E / W
      =   (o)  ---\   /---  (o)   =
        =          ###          =
           K      =r=        K
```

Around it (deco, src/view/stadium.ts): a two-tier bowl in 32 sections (aisle stairs, vomitories, a concourse under
the upper tier's overhang, suites and a press box, an LED sponsor ribbon), video screens north and south, six
lattice floodlight towers, pennants round the rim; the crowd stands up for kills and the north end for the hoop
jump. The floor carries a dressing layer (src/view/stadiumGround.ts): grime where things meet the ground, worn track
paint.

Layout fixes: outer kickers aimed 12 degrees in from the tangent (a flat-out launch flew into the wall); the big ones
2.4 m, not 2.8, and the pads in their run-ups capped at 30 m/s (off an uncapped pad the flight was 87 m: into the next
deck's ramp or the wall, in the air; now 60-65 m, down on the track, from a crawl or flat out); the decks' backs and their ramps sit on the wall, legs only at the bay's corners; wreck piles in rounded
ghosts; the hoop is lower (centre 10 m) so the north kicker's slow launch goes through it; no tyre walls east and
west (down the bunker's ramps you met them head-on).

Signature: bunker roof -> kicker -> through the hoop -> land on the north kicker's slope. Weapons: M / r on the
north / south decks (long sightlines over the bowl), S in the bunker, P in the east infield at the foot of the bunker's
ramp, G / g on the track between kickers, m at a diagonal entry, B in the south infield. Power-up spots: the hoop,
the east and west decks, the west infield, the south-west track (the bunker's roof has none: it sat over the sonic
and under the hoop). Boost: a capped pad before each big kicker, two boost ramps over the bunker's shoulders.

## 2. Melee (Battle 2): the gantry gap

An aircraft hangar. Office mezzanines (6 m) along the north and south walls on legs (garage bays below), each
reached by a long ramp up a side wall (north from the east, south from the west, so the upper level is a
loop). A steel gantry bridge crosses the hangar between them, **broken over the glowing blue pool**: kickers on
both broken ends. Above the gap hangs the overhead crane; its cab deck (repair) is reached by wing off the
gantry kickers. Ground floor: a parked jet (drive under its wings, or up the maintenance ramp onto the south
wing: invis there), container stacks three wide with three leaning containers as a ramp onto them (ram on top),
crate piles in the corners, fuel tanks.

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
  #   (shield) ~~~ S ~~~  (crane R above)          #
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

Signature: the gap jump over the pool, the crane deck above it for flyers. Weapons: M on the south mezzanine (west of
the gantry), r on the north one (east of it), each away from the spawn on its deck; P on the gantry, S at the bottom
of the pool (slippery, everyone sees you), m on the east apron behind the containers, g on the south-west service
ramp, G in the north garage bays, B on the container tops. Power-up spots: the crane cab, the jet's wing, the south
bays (east), the north-east service ramp, between the pool and the jet. Boost: two boost ramps over the pool (a loop;
the northbound one comes down on the power-up between the pool and the jet).

## 3. Tundra (Battle 3): the ski jump

A winter-games hall open to the sky (light banks over the long walls; outside a moonlit valley, src/view/env/
tundra.ts). The frozen river (3 m deep ice) runs east-west; two bridges (legs on the ice, you
drive under them) and six escape ramps on alternating banks keep it from being a trap. **The ski jump**: a long
ramp up the south wall to a 12 m tower (missile), the in-run down to a take-off lip at the river, a landing hill
on the north bank that is itself a launch back south. East of the jump an ice arch spans the river (repair, by
wing from the jump or the landing hill). Quarter-pipe on the east wall, two frozen lakes ringed by ice spires and
pines, red/white barrier runs on the south bank, a research station (domes, mast; sonic between the domes).

```
  ###############################################
  #  [station S]            r   pines          q#
  #   ~~lake~~          landing hill         q#  <- quarter-pipe
  #==bridge G==~~~~~~~~~~~~ ^ ~~~~[arch R]~~==bridge m==~~~
  #   river (g, invis)       K take-off       #
  #  barriers          in-run |   [booth]  ~~lake~~ B
  #                    tower M /=================/   <- ramp up the south wall
  ###############################################
```

Layout fixes: the bridges were solid blocks that cut the river into three dead-end pieces (now on legs at the banks);
the river ends in snow turning basins, has snow lanes along the banks (grip to steer off a bank) and escape ramps
at x +-30 / +-78; the take-off is a table whose front is a ramp up from the ice (river -> take-off -> in-run -> tower ->
access ramp is a loop, and a short jump off the landing hill lands on it); the tower is solid with an open west lip;
the landing hill is 5.5 m, the take-off kicker 1.4 m; the arch has no kicker (it launched cars into the deck's end);
spire clusters (gap fills between spires closer than a car), the quarter-pipe runs to the north wall, deflectors in the corners. Second pass:
the escape ramps meet the bank at 45 degrees (down one you used to face the far bank 13 m on), the tower top runs
to the wall with a low deflector turning in-run climbers onto the access ramp, the barrier runs stand clear of the
escape ramps. Quality pass 2: an ice cutwater under the landing hill's end turns a car that rolls off the take-off
and down the table along the river (it met the bank head-on 13 m on); the lakes have uneven shores; the snowfields
carry a yard (src/sim/arenas/tundraYard.ts): a drill rig to drive under and a pipeline with two snow crossings in the
north-east, snowcats towing sledges (north-east, south-west), fuel tanks off the north wall, drifts and mounds to
drive over, cut ice in the south-east, a weather mast. Known: falling short off the landing hill at low speed lands
on the table's up-slope. Boost ramps: the spires that stood on the arch's north end are gone (off the south bank's
ramp you land on the arch, run its length through the repair and drop off there) and three pines moved out of that
drop and the approach; the south bank's middle barrier run ends at x -44 (the river ramp's landing).

Signature: the ski jump over the river (and the landing hill's jump back). Weapons: M on the tower, r on the
landing hill top, g in the river west of the jump (it bounces down the channel), G / m on the bridges, B on the
south-east lake, P on the north bank behind the landing hill. Power-up spots: the ice arch, the floors of both river
basins, the quarter-pipe's corner, the south-west barriers.

## 4. Atomic (Battle 4): over the core

A reactor plant at night. The middle is the open reactor shaft, fenced at ground level (fall in and you're
gone, so only flyers and jumpers risk it). Four bridge ramps climb to **the apex**, a platform on the glowing
core column (rocket and the shield, like Rush's power-ups in the centre). From the apex you glide out over the
core to four pads on pylons (repair, missile, ram, invis); kickers on the outer ring are aimed at them. Two
cooling towers, two tank farms with coolant spills (slippery, glowing; sonic on one) and overhead pipe gantries
break up the outer ring's diagonals. Its four open quarters (a bare ring road before quality pass 2) each hold a set
piece: north and south a **pump house** on the bridge ramp's line (two plant rooms under one roof, a 6.4 m
drive-through between them with chamfered mouths, a power-up inside it, pipes over to the wall), east and west a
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

Layout fix: the bridges' legs stand on the rim (they pinched the passage round the rim under each bridge to 3 m).

Signature: launching off the apex and gliding over the core to a pad. Weapons: r alone on the apex, P / G half way
up the north / south bridge ramps (the apex had four things within 20 m), M / S / repair on pads (air or a kicker: 24-40 m/s off it carries you through the pickup), B on the
south-west pad, which also has a ramp up from the ring along its tangent (owner: bots never took the ram; they do
now), m / g on the sump caps east / west. Power-up spots: the repair pad, the pit rim south-east and north-west, the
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

Signature: the rooftop run (and the garage-roof jump up the middle street). Weapons: M / r on the rooftops, S in the
square, P at the top of the middle street between the bastion kickers, g by the billboard, B on the top terrace's
west wing, G / m on the bottom streets west / east. Power-up spots: the elevator tower (the garage's only item: it had
three), both bottom roofs, the south street, the top terrace's east wing.

## 6. Plaza (Battle 6): the dive

A corporate plaza at dusk. A raised civic deck (5 m) with the lit tunnel running under it (sonic in the tunnel). A
three-level car park in the north-west (missile on the roof, nothing else in it) whose roof kicker is **the dive**
over the tunnel's west mouth. An office tower in the south-east with a glowing canopy over its drive (repair on top,
by wing from the deck). Parking lots of wrecks, a loading dock of containers (grenade).
Also: plasma in the north-east lot's far corner, gatling in the south-west lot, mine on the west plaza, ram south of
the deck; power-up spots on the north, west, south-east and east plazas.

**The civic deck** (quality pass 2; owner: "it's just an empty square ... nothing to drive around"; `plazaDeck()`):

- North half: a **sunken court** (x -20..20, z 12..36, 2 m down) with a ramp on each of its four sides and a planted
  seat wall on each corner block. The north ramp's line and the east / west ramps' lane all run straight through it
  (down, across, up), so nothing dead-ends; the **rocket** sits in the middle of its floor (the deck's one pickup:
  you are seen from every rim). East of it a **pavilion** (a lit slab on four columns) stands over the lane: you
  drive through it. West of it two long planters line the lane.
- The court's south-east corner block carries the **armillary** (three bronze rings round a lit core, on a drum).
- The spine over the tunnel: the **fountain** (west), a paved **mound** (r 7.5, 1.2 m: any heading rides over it, a
  hop at speed) in the middle of the north-south line; its east end is kept clear: the run off the deck's east edge
  is the wing line to the canopy's repair (`pnpm soak wings plaza`).
- South half: a **pergola** over the east-west lane, two wings of six columns with seat walls in alternate bays
  (inner bay of the north row, outer bay of the south row: you weave), the middle 28 m open for the south ramp.
- Ways on and off as before: six ramps and any edge.

```
  ####################################################
  # [car park  M]           ramp           lot P     #
  # [          ]K\      [pl] /==\ [pavil]            #
  #               \ ==  [pl] 
=/ [ ion ] ==    dock g
  #  tunnel  -->  S  == (~)   ()  O     ==      [cont]#
  #                 == o o o      o o o ==            #
  #   lot G         == o o o ramp o o o  [canopy R]   #
  #                        B          [office tower]  #
  ####################################################
```

Layout fixes: ramps (not stairs) up the civic deck's east and west ends, four more ways on; the car park's level 1
runs to the walls and its roof ramp climbs the west wall onto a solid corner block (no lane beside it, no pocket
under it); the office tower stands in the corner (a 5 m lane behind it was a dead end); the dock's containers sit on
the wall; the dive aims 172 degrees (at 160 a flat-out launch hit the deck's west face); two spawns moved off walls; the
fountain stands off the deck ramps' lines; deflectors at the top and foot of the car park's roof ramp. The court's
ramp wedges start 1.2 m down inside its floor block (an underside flush with the floor's top read as a cavity to
flowcheck). The canopy's west edge is a 4 m nose (a 0.6 m rise): the boost ramp south of the deck lands you on the
canopy, and a launch that comes in low rides up the nose instead of meeting the slab's edge.


## 7. Road Kill (Battle 7): the overpass gap

Still the biggest arena, but cut down (owner: "a good design, just too big"): walls at 124 m (were 160; fence
61.5k m^2, was 102k), the blocks and lots moved in, the overpasses and the gap kept their sizes, a container stack
in each open lot. A highway interchange at twilight: a ground grid of roads between four blocks (gas station with
sonic under the canopy, warehouses with an alley, a truck depot of containers, a warehouse with a roof ramp) and
a warehouse strip along the walls. Over it an east-west viaduct (8 m; missile) and, crossing above it, the
north-south flyover (14 m; only the catwalk's repair: owner, "the upper overpass has 3"). Rocket up the warehouse's
roof ramp, plasma in the lane behind the viaduct's east ramps, ram in the north-east lot, a gatling and a mine each
side of the map (10 weapons: the arena is half again the others' size). **The overpass gap**: the flyover's unfinished section, a kicker over the
construction site, a billboard catwalk beside it (repair) for the flyers. Wrecks and barriers are the traffic.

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
at the corners (2 m slots behind them stopped wall slides); wrecks on the viaduct's middle line, none on the flyover;
the warehouse roof ramp is linear (its steep middle threw cars over the roof).

Size (`node --experimental-transform-types tools/arenasize.ts`: drivable area on wheels, median distance between two
random drivable spots, median sightline at car height):

| arena            | fence m^2 | drivable m^2 | apart p50 / p90 | sightline p50 |
|------------------|-----------|--------------|-----------------|---------------|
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

A mossy stone vault under a low roof. A bottomless chasm splits it east-west; **the broken bridge** crosses it in
the middle, its span fallen in (jump it, or fall: plasma on the south half). The safe ways round are the side
colonnades under the U of the upper gallery (7 m) at the east and west ends (sonic in the west one, mine in the east
one; missile in the middle of the gallery, rocket and a power-up in its far corners, nothing on the wings over the
colonnades; four power-up spots, the arena being half the others' size). Ruined
columns rise from the chasm as stepping stones (ram on one, a low kicker on the south bank lined up on it: 12-40 m/s
hops onto it and across to the north bank; it was wing-only); a high stone beam under the roof crosses it
(repair, by wing). Arches, fallen drums and glowing rune blocks fill the floors. Under each bridge head a low
passage runs along the bank behind the abutment wall (rune-lit, shut on the chasm's side); four pillars stand on the
north gallery's railed edge under the main beams. A boost ramp on the north bank east of the bridge crosses the chasm
southward from any speed.

```
  ####################################################
  # = = = = = = M gallery = = = = = = = = = = = = = = #
  # =  arch     statue  /  statue   ruin     g      = #
  # = colonnade  XXXXX  K  XXXXX  o(B) XXXXX  colon. = #  <- chasm, bridge broken in the middle
  # = S   XX o XXXXXXX  K  XXXXXXX R-beam XXX   m    = #
  # /     arch(broken) statue/statue  arch          / #
  #   G                                               #
  ####################################################
```

Layout fixes: kerbs (jersey runs) along the chasm where a wall leads you at it (beside the bridge ramps, at the
colonnade mouths); the gallery's legs ~22 m apart and none in line with the bridge; legs against walls drawn only;
deflectors in the corners (20 m ones at the feet of the wing ramps); an arch and two glowing blocks moved out of
the colonnade exits; the bridge's kickers 1.2 m; the north corner deflectors 14 m on both levels; props moved off
three pinches and off the south spawn's line to the gatling.

Masonry (`src/sim/arenas/dungeonStone.ts`): the arches (wedge voussoirs, keystone, hood mould, moulded piers; one
collision prism per stone) and the bridge heads (abutment wall, the fallen arch's stub on a corbel, the ragged break,
coped parapets). Dressing (deco, `src/sim/arenas/dungeonDress.ts`, which also owns every baked lamp): a coffered
ceiling of stone beams, wheel chandeliers and violet lanterns hung close under them (19 m and up), amber lanterns
under the galleries / on wall brackets / under the arches / off the bridge's parapets, guardians holding crystals on
the bridge-head plinths, banners and doors on the walls; the chasm is dressed stone under the lip, then bedrock with
ledges down to a slime river in mist (`src/view/env/dungeon.ts`).

## 9. HIRISE: the car park

Ours, not one of Rush's (owner: "a parkade, 3 or 4 levels, ramps going up and down per floor, gaps in each floor so
you can fall down a level, an elevator to the top; no jump ramps"). The top four decks (P1-P3 covered, the open
roof P4; 8 m floor to floor, 7.2 m clear, 0.75 m beams) of a ten-storey car park among the towers of a night city,
132 x 88 m, the street 40 m below. Accent parking blue (#2b78ff); each deck has its own colour (yellow, red, blue,
green: column bands, the wall band over the blockwork, numerals, a wash of light on the corkscrew block).

Ways up and down (all two-way, no kickers, flowcheck clean):

- **The corkscrew**: a helix in the south-west block (lane 10 m wide round an 8 m core, 6.4 deg, a flat landing and
  a 14 m mouth facing east at every deck). A swept slab (`sweep` along a rising path), solid under its first turn. Kerbs,
  a painted dado with the level's stripe, a dark dado and each turn's level colour as a stripe on both walls, a white bulkhead every quarter turn with a lit strip in the turn's colour on the core half way between (light, dark, light), the level's numeral on the core's colour
  band at each landing, a centre line and arrows; a spire on the core (nothing to land on up there).
- **Three straight ramps** scissored round the edge (40 x 12 m, eased, solid underneath, a barrier down both sides):
  P1 -> P2 north along the east edge, P2 -> P3 west along the north edge, P3 -> roof west again (9 m of level deck
  between ramp 2's top and ramp 3's foot); each top has 20-26 m to a corner stair core whose diagonal face turns you
  (the cores are the corners' deflectors).
- **The bridge** (P2 only): a steel deck straight across the atrium (x 10..19), open-sided, a drop to P1 either side.
- **The lift** (below): ground <-> roof through a notch at the atrium's west end, driven across north-south.
- **The roof's boost ramp**: over the atrium north to south (the covered decks have none: 6.4 m under the beams).
- **Holes**: the atrium (22 x 18 m, roof to ground, railed with gaps on its long sides, the east end open), the lift
  shaft, the well over each ramp (railed with gaps along its side, its end open) and a missing slab bay on each upper deck (broken through the
  edge: rebar, chunks, hatching; P2 south, P3 south, the roof west): every drop is one deck onto clear floor, except
  the atrium (as far as you like).

```
  one deck (north up; the same plan on all four, what stands on it changes):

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

- **P1, long stay** (amber): the fullest deck. Two islands of bays in the middle (two rows nose to nose on a column
  line, every bay taken): the west hall, and south of the atrium.
- **P2, the works** (white / red): the bridge over the atrium; by the broken bay a site hut (a container against the
  south parapet), a run of jersey barriers across the south lane, a store (a short container), cones.
- **P3, laid up** (green / blue): cars under dust covers (an island of them in the west hall, half the edge bays),
  bays along the east edge, two tyre walls either side of the east lane (low cover round the plasma).
- **The roof** (moonlight): the emptiest; two chiller units in the east half (3 x 9 x 2.6 m, drive round or land on),
  bays along the east edge, pole lamps, the gantry.
- Parked cars stand in runs of one to three neighbouring bays with two or more bays open between runs (the slot
  between neighbours is filled: `gap fill`); the islands collide as one block to roof height.

`(( ))` the corkscrew in its block, `LIFT` the lift's notch (the mast on its atrium side), `XX` a missing bay, `o` a column.

**The lift** (src/sim/world.ts `stepLifts`, `ArenaDef.lifts`, tuning `lift`): a 10 x 10 m deck with kerb rails east
and west and corner posts, its mast a braced lattice wall on the atrium side. A continuous cycle: 3 s at each of the
four stops, 7 m/s between them under 8 m/s^2 (a car stays on going down), ~30 s a round trip; on the ground it sits
on a low podium (a frustum you drive over when it is away). It is a *mover*: collision triangles that shift
vertically in the static world (src/sim/collide.ts `moveTris`; rays, spheres, shots, mines, the camera and the CPU
drivers' probes all see it where it is), stepped per physics substep, part of the state hash (`match` section), so
online lockstep carries it. Cars ride it on their suspension (ride height within 0.2 m, never a wheel off); going
down, the deck never comes within 2.6 m of a car in the shaft below (any body sphere under the footprint): it stops
over it and after 1.5 s goes back up to the stop it left; a car that falls down the shaft lands on the deck or the
podium; resting mines ride along. The view (src/view/hiriseDress.ts): the generated cage, a level display over each
open side, gate bars that drop while it moves, and a call board on the mast at every deck (four dots: where it is;
an arrow: where it goes next; green waiting, amber flashing just before it leaves and while it moves). CPU drivers
don't plan with it (their nav sees the shaft as a drop) but ride it when they are on it. test/lift.ts.

Dressing as gameplay: 1 m square columns on two rows, parked cars nose to the parapets in every second bay
(generated saloon / SUV, tinted; a few under dust covers), two trolley bays, a ticket booth with a raised arm at the
corkscrew's ground mouth and one on the north edge, a pay station at each stair lobby; overhead and soft: beams,
pendant tube fittings, cable trays, sprinkler mains, jet fans, height bars at the ramps, the hung signs.

Signature: the atrium: drop a deck (or three) onto someone, or glide from the roof to **the cradle**, a maintenance
platform hung in the middle of it 5.4 m under the roof (repair: by wing, or a precise drop off the roof's east
edge). Three things a deck, in different bays from deck to deck, none under a hole in the slab above, and only the
cradle in the atrium's column. Weapons: M / r on the roof (west, south-east), S in the corkscrew between P2 and P3
(enclosed, point blank), g on P1's south lane, G north-west on P1 (beside the island), m at the top of ramp 1 on P2 (north-east),
B on P2's west lane, P on P3's east lane. Power-up spots: the cradle, P1 east, P2 east, P3 where its ramps meet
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
