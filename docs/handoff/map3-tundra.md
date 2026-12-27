# map3-tundra

Tundra in "map changes 3" (docs/handoff/map-changes-3.md). Sheet: runs/map3/tundra/sheet.jpg (main tree). The map as it
is now: docs/arenas.md "3. Tundra". **Old and new builds desync online.** fal: $0.

- 2026-12-27.
- **Tunnel**: 13 x 6.2 m, 22 m long, east-west through the in-run at z -58 (concrete arch, steel ribs, lamps, portals
  outlined in light). On the north bank the landing hill's head stands on two columns: a second way under (z 19-28,
  5.1 m clear).
- **River**: 20 -> 36 m rim to rim, 21 m flat (5.3 m at the old cutwater), banks are 27 degree slopes instead of walls,
  bowls instead of square basins, no escape ramps, cutwater, barriers or bridge railings. tools/riverrun.ts, flat out,
  three cars, both ways, three laps each: no hits, 14.4-15 s a lap, 26-28 m/s mean.
- **Size**: 240 x 160 -> 240 x 176 m (tools/arenasize.ts: 38 400 -> 42 240 m2 fenced; Road Kill is 61 500).
- **The jump**: over the wider river the old take-off fell short, so the in-run has a boost strip (cap 30 m/s, west lane)
  and the take-off bends to 21 degrees. From the tower you land 15-30 m into the hill. A car that only coasts through
  still drops in the river or meets the deck's edge.
- **Walls**: the old `panel` texture (four sci-fi cells picked at random per 4 m) is deleted with its three variants. Long
  walls: station modules (src/sim/arenas/tundraWalls.ts), end walls: corrugated windbreak; the judges' booth is a module
  too, bare structure is precast concrete. Tundra has no sponsor boards any more (three hung over the barrier band).
- **Removed**: 4 river escape ramps, cutwater, 3 barrier runs, all railings without collision (in-run, access ramp,
  table, landing hill) and the bridges' solid ones, 3 of 4 ice spire clusters, 2 of 3 drifts,
  9 pines, 20 m of pipeline and one crossing. **Moved**: fuel tanks to the north wall, cut ice to the lake, domes 1-3 m
  apart from the lane, both boost ramps (now the other way over the river).
- **Pickups**: all eight weapons were here already; same points of interest. New power-up spot in the tunnel.
- **Lamps**: data/lights.json entries with `"auto": 1` come from the geometry: run tools/tundralamps.ts after moving the
  river, tunnel, gallery or modules, then bake.
- Checks: flowcheck {corner 3, air 2, ramp 1} (was corner 6, pinch 1, air 3, ramp 1); bots2 5.4 s stuck / bot-min (6.9
  before); every spot reached by CPU drivers.
- **Flag**: CPU drivers are slower to the missile (42 s, was 13) and the bridge weapons (32-34 s, was 20): they fall off
  the open edges and go round. Rocket, sonic and mine 2 of 3 drivers (were 3 of 3). Jumping back off the hill you still
  meet the table's up-slope hard (about 20 m/s lost), as before. Frame rate was not measured.
