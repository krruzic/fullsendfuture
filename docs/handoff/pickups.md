# pickups

Owner: level design, pickup placement on all nine arenas. Files: `src/sim/arenas/battle.ts` and `hirise.ts` (only the
`weapons` / `powerSpots` lists), `tools/pickupmap.ts`, `tools/pickupsheet.py`, `tools/pickupzones.json`,
`tools/pickupshots.ts`, `tools/pickuprate.ts`, docs/arenas.md ("Pickup placement" + the "Weapons:" lines).

- 2026-12-23: every arena re-placed (owner: "too grouped together and some areas are just empty; a POI should have a
  max of 1 thing; the parkade in Plaza has 3, the upper overpass on Road Kill has 3"). Evidence: runs/pickups/sheet.jpg
  (before | after plans). **Pickup positions are sim data: an old build and this one desync online.** No bake changed.

## The rule and how it is measured

- A POI (zones in `tools/pickupzones.json`, drawn on the sheet) holds at most one item, weapon or power-up spot. A
  building with levels you drop between is one POI (Plaza's car park, Downtown's garage, Stadium's bunker + roof,
  HIRISE's atrium column, Dungeon's colonnade + the gallery wing over it).
- Minimum road distance between two items (drive graph incl. drops and launches, the shorter direction): 25 m Dungeon
  / HIRISE, 28 m Melee / Downtown, 30 m Stadium / Tundra / Atomic / Plaza, 35 m Road Kill.
- Nothing near a spawn: nearest item by road at least 24 m from every spawn.
- Empty floor: share of drivable floor farther by road than `far` (40-65 m by arena size) from every item.
- Kept as they were: the wing-only repair spots (hoop, crane cab, ice arch, Atomic's pads, elevator tower, canopy,
  billboard catwalk, beam, cradle), Atomic's sonic pad and its slow return, Melee's wing invis, the ram on Melee's
  containers and Dungeon's stone, the missile on Plaza's car park roof (the dive), Tundra's tower / landing hill.

| arena    | POIs over 1 | pairs under min | far floor   | spawn to nearest item | spawn to weapon     |
|----------|-------------|-----------------|-------------|-----------------------|---------------------|
| Stadium  | 2 -> 0      | 1 -> 0          | 14% -> 14%  | 28 -> 28 m            | 28-56 -> 28-56 m    |
| Melee    | 2 -> 0      | 3 -> 0          | 24% -> 9%   | 19 -> 29 m            | 19-75 -> 32-72 m    |
| Tundra   | 1 -> 0      | 3 -> 0          | 22% -> 10%  | 3 -> 28 m             | 3-70 -> 32-64 m     |
| Atomic   | 3 -> 0      | 6 -> 0          | 26% -> 15%  | 19 -> 42 m            | 19-105 -> 44-65 m   |
| Downtown | 2 -> 0      | 0 -> 0          | 15% -> 7%   | 15 -> 28 m            | 15-61 -> 28-50 m    |
| Plaza    | 3 -> 0      | 1 -> 0          | 16% -> 10%  | 12 -> 30 m            | 12-84 -> 32-73 m    |
| Road Kill| 2 -> 0      | 0 -> 0          | 28% -> 9%   | 38 -> 34 m            | 43-122 -> 34-64 m   |
| Dungeon  | 4 -> 0      | 0 -> 0          | 17% -> 15%  | 16 -> 27 m            | 16-51 -> 27-52 m    |
| HIRISE   | 1 -> 0      | 2 -> 0          | 14% -> 19%  | 6 -> 24 m             | 20-64 -> 24-62 m    |

HIRISE's far floor went up: the two things on the atrium floor (grenade, the lift podium's power-up) served the middle
of every deck through the hole; with the atrium's column down to the cradle alone, the red floor left is round the
spawns of each deck.

## Moves per arena (x, y, z; +z north, +x east)

**Stadium.** Crowded: the bunker (sonic inside, a power-up on its roof 5 m above, the hoop's repair just off the roof
kicker); plasma on the track right under the north deck's missile (19 m by road). Empty: nothing really (track under
the east / west decks reads far, the decks over it hold power-ups).
- plasma 0, 85 -> 46, 0 (east infield, at the foot of the bunker's east ramp: open ground, everyone on the roof sees it)
- power-up spot bunker roof 0, 6.2, -2 -> -46, 0 (west infield, mirror of the plasma)

**Melee.** Crowded: the south mezzanine (missile + power-up), the rocket on the north mezzanine right over the gatling
(drop), the missile over the south bays' power-up, grenade + wing invis at the jet, ram + power-up at the containers;
rocket and missile each 20-30 m in front of the spawn on their mezzanine. Empty: the north-east floor and mezzanine,
the south-west floor.
- rocket -40 -> 35 on the north mezzanine (east of the gantry, 95 m from that deck's spawn, by the ramp top)
- missile 30 -> -20 on the south mezzanine (west of the gantry, the mirror)
- grenade jet's tail -88, -18 -> -48, -42 (south-west floor)
- mine -20, 15 -> 88, -8 (east apron behind the containers: the east spawns had no weapon within 57-75 m)
- power-up spots: south mezzanine west end -> 55, 48 (north-east floor); 80, 0 -> -20, 15 (between pool and jet)
- kept though close on plan: sonic in the pool under the crane cab's repair (17 m up, wing only).

**Tundra.** Crowded: the middle (rocket on the hill, grenade and a power-up in the river under the take-off 16 m apart,
the arch); plasma 3 m from a spawn. Empty: the north bank, the south bank west of the tower, both river ends.
- plasma 98, 30 -> 2, 66 (north bank behind the landing hill)
- grenade -15 -> -34 in the river (west of the jump, clear of the escape ramps)
- power-up spots: river centre -> 100, 60 (quarter-pipe corner); north-west lake -> west basin floor -100, -1.8, 0;
  100, -26 -> east basin floor 100, -1.8, 0 (on the floor this time: on the lip cars passed under it);
  -100, -62 -> -70, -62 (clear of the spawn, covers the south bank)

**Atomic.** Crowded: the apex (rocket + shield 9 m apart, plasma and gatling 16-20 m away on the bridge decks: four
things in 40 m); a power-up on the spill 12 m from the sonic pad; mine and grenade 19-23 m from spawns. Empty: the
north and south-west ring.
- rocket alone on the apex (centred)
- plasma / gatling from the bridge decks at r 20 down to the middle of the north / south ramps (r 46)
- mine -> ring east (r 80), grenade -> ring west (r 80)
- power-up spots: apex -> pit rim south-east (r 40, 135 deg); sonic pad's spill -> pit rim north-west (r 40, clear of
  the CORE floor lettering); wall west / east -> wall north / south (r 100): each compass point now has a weapon or a
  power-up at two radii, the diagonals have the pads.
- still far by road: the outer ring behind the tank farms (the pads over it are air-only).

**Downtown.** Crowded: the garage (plasma on the roof, repair on the tower, a power-up in the car park under it), the
top plaza (grenade, ram, power-up within 36 m); the gatling 15 m in front of a spawn. Empty: the top terrace's wings,
the south street, the bottom streets.
- plasma garage roof -> 0, 17.2, 74 (top of the middle street, between the bastion kickers and their boost pads)
- garage: only the elevator tower's repair left
- gatling -35, -95 -> -33, -76 (42 m from the spawn, off the crossing paint); mine stays opposite
- grenade 0, 100 -> 0, 104; ram -> -56, 72 (top terrace west wing, the start of the west rooftop run)
- power-up spots: under the garage -> 0, -118 (south street, between the two bottom spawns); 20, 120 -> 56, 72 (top
  terrace east wing)

**Plaza.** Crowded: the car park (missile on the roof, mine on level 1, power-up under it: the owner's example), the
civic deck (rocket + power-up), the office drive (power-up 13 m under the canopy's repair), ram 13 m in front of a
spawn. Empty: the whole west side, the north plaza.
- car park: only the roof's missile left; mine -> -72, -28 (west plaza, on the line from the west spawn to the tunnel)
- plasma 75, 68 -> 72, 92 (far corner of the north-east lot, 40+ m from both spawns there)
- grenade 80, 0 -> 88, 12 (dock; 45 m from the east plaza's power-up)
- ram 0, -75 -> 22, -66
- power-up spots: under the car park -> -28, 76 (north plaza); office drive -> -88, 32 (west plaza north);
  civic deck -> 48, -85 (south-east plaza)

**Road Kill.** Crowded: the flyover (missile, a power-up at its south end, the catwalk's repair: the owner's example),
the viaduct (rocket + ram). Empty: the whole south-west, the east side, a third of the floor over 65 m from anything.
Under-supplied: 13 items on 70 500 m2 of floor (the others: 13 on 35-47 000), so **two more common weapons** (15).
- flyover: only the catwalk's repair (the gap jump is what the flyover is for)
- missile -> viaduct 40, 9.2, 0; rocket -> the warehouse roof (up the roof ramp) -46, 11.2, -50
- plasma roof -> 113, 0 (the lane behind the viaduct's east ramps: out of the way, one way in each end)
- ram viaduct -> 86, 86 (north-east lot); gatling 85, -46 -> 74, -24
- new: gatling -30, -100 (south street), mine -84, 22 (west street)
- power-up spots: flyover south end -> -94, -82 (south-west lot); 85, -85 -> 91, -90 (it sat 2.5 m from a container)

**Dungeon.** Crowded: both colonnades under a gallery wing with an item on each level (sonic / power-up, mine /
rocket), the north gallery (missile + power-up) with another power-up right under the missile, gatling and a power-up
in the south-west floor; gatling, grenade and mine 16-20 m from spawns. Over-supplied: 13 items on 22 800 m2, so
**one power-up spot fewer** (4).
- rocket east wing -> 69, 8.2, 49 (north-east gallery corner); power-up west wing -> -69, 8.2, 49 (north-west corner)
- mine 70, 12 -> 70, 28 (colonnade's north mouth, 33 m from the spawn that faced it at 17 m)
- gatling 0, -45 -> -35, -22; grenade 20, 25 -> 36, 18
- power-up spots: north gallery 40, 49 -> north floor west -35, 30; -20, -25 -> 18, -32; the one under the missile
  removed

**HIRISE.** Crowded: the atrium's column (grenade on its floor, the lift podium's power-up, the cradle, plasma and a
roof power-up beside it), gatling / ram / missile stacked in the same north-west bay on three decks; a roof power-up
6 m from a spawn. Empty: P3's west half, the roof's south.
- atrium: only the cradle. grenade -> P1 south lane -2, -30; lift podium's power-up -> P1 east 44, 8
- P2: ram -> west lane -38, 4; mine -> 54, 30 (where the two ramps meet); power-up -> east lane 40, -10
- P3: plasma -> 44, 2; power-up -> 17, 21 (between ramp 2's top and ramp 3's foot)
- roof: missile -> -34, 14 (off the bay above P3's hole); rocket -> 34, -28; power-up -> 2, 20

## Checks

- `tools/pickups.ts` (all nine): every moved spot `ground`, 3 / 3 or 2 / 3 CPU drivers from the far spawns inside
  60 s; the air-only spots as before.
- `tools/pickupshots.ts`: every spot looked at in the game (runs/pickups/spots/<arena>.jpg); moved off paint / props
  after it: Atomic's rim spots (CORE lettering), Downtown's plasma and gatling (crossings), Tundra's plasma (the
  hill's rail end), HIRISE's roof and P3 spots (a lamp pole, columns), Road Kill's south-west and south-east spots
  (containers).
- `tools/pickuprate.ts all --secs=300 --seeds=3` (4 CPU drivers, 60 bot-minutes an arena), weapons / power-ups taken
  per bot-minute, before -> after: Stadium 2.98 / 0.10 -> 2.85 / 0.08; Melee 2.60 / 0.32 -> 2.53 / 0.42; Tundra
  1.95 / 0.50 -> 1.93 / 0.45; Atomic 2.37 / 0.50 -> 2.43 / 0.52; Downtown 2.67 / 0.23 -> 2.88 / 0.25; Plaza 2.25 /
  0.17 -> 2.67 / 0.38; Road Kill 1.98 / 0.22 -> 2.75 / 0.25; Dungeon 2.55 / 0.65 -> 2.53 / 0.63; HIRISE 1.92 / 0.67
  -> 1.75 / 0.53. HIRISE is the one that dropped (about a tenth): its drivers took the atrium-floor grenade and the
  lift podium on their way everywhere.
- Not done: the ASCII sketches in docs/arenas.md still carry the old letters (the "Weapons:" lines are current).
