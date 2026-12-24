# street-kit

Owner: polish-hirise. A shared street kit for the city surroundings (-> polish-roadkill, polish-downtown,
polish-plaza: reuse it rather than building another).

- 2026-12-23: `src/view/env/street.ts` and `src/view/env/surfaces.ts` (HIRISE uses all of it: env/hirise.ts).
  - **Plan**: `StreetPlan { y, roads[], lampH, lamp, amb, points[], rects[], shop }`; a `Road` is a straight
    axis-aligned strip (`axis` "x" | "z", centre `c`, `t0..t1`, half carriageway `hw`, `kind` RoadKind.Main / Avenue
    (planted median) / Alley / Drive, lamp `gap` + `off`). Up to 28 roads, 28 extra point pools, 40 footprints.
  - **`streetGround(plan, rects, air)`**: one draw, one shader over flat quads you give it (keep them outside the
    air fence): asphalt (patches, sealed cracks, wheel tracks, manholes, oil at stop lines), centre lines, lane
    dashes, parking bays, stop lines, zebra crossings, kerbs with rounded corners, paved pavements, plot pavers; lit by
    the plan's lamps as pools (the same positions `lampPosts` builds), by `points` (wall lamps, entrances) and by the
    shopfronts of `rects` (building footprints). Analytic AA: crisp from any height. Flat ground only (no hills:
    Downtown's hillside would need a height term).
  - **Furniture for a `Builder`**: `lampPosts`, `signals` (mast arms; the green / red sprites follow the traffic's
    cycle), `tree` (with an LOD), `busStop`, `bits` (bin, bench, planter, news box, hydrant), `dumpster`;
    `bakeLamps(plan, within)` gives the plan's lamps as Builder bake lamps so buildings and trees take their light.
  - **Vehicles**: `vehicles(list, plan, air, time)` = instanced low-poly saloon / taxi / van / bus (three draws),
    lit by the plan's lamps as they pass under them. `trafficFlow(plan, road, a, b, lanes, grid, fill, seed, cars,
lights)` fills a road with platoons on a green wave (`TRAFFIC`: roads 150 m apart, 15 m/s, 20 s cycle: cross
    traffic never meets in a junction; `b - a` must be a multiple of 300 m) and adds the head / tail lamp sprites and
    headlight pools to your `sparks` list; `parkedCars` lines the kerbs; a static vehicle is `speed: 0`.
    `vehicleLights(v, sparks)` for your own paths. Right-hand traffic.
  - **Surface styles** (`Surf.*`, kit.ts envMaterial `aFac.z >= 20`, additive): Roof (felt, seams, ponding), Skylight
    (lit glazing in a frame), ParkDeck (a car park's open decks by interior mapping), Louvre, Precast, Timber, Brick.
    `b.quad(..., { fac: [Surf.Roof, seed] })`; `b.box(..., { fac: [Surf.Precast, seed] })`.
  - kit.ts changes that reach everybody: `Builder.light` bins the bake lamps on a grid (same sums, HIRISE's build
    2.2 s -> 0.55 s); `shopRow(..., plain)` draws each awning as one piece (far rows: striped awnings were ~1.4k
    triangles a building).
  - In env/hirise.ts and worth lifting if you need them: `roofscape` (parapet, stair hut with its lamp, louvred plant
    on plinths, ducts, condensers, lit rooflights, tank, mast), `roofSign` / `bladeSign` (lettered from our fonts
    through `labels()`, on frames), `boardRig` (what carries a sponsor board on a roof), `tower` / `lowrise` / `park`
    / `carLot`.
