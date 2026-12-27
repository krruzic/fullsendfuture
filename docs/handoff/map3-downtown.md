# map3-downtown

Owner: the Downtown agent of map changes 3 (docs/handoff/map-changes-3.md). Before / after: runs/map3/downtown/sheet.jpg
(main tree). fal: $0. Sim data changed: old and new builds desync online.

## Layout

- **Railings.** The only ones were the middle street's four handrails (drawn, no collision, standing in the bastions'
  walls): gone. Also gone: the parapets on the two 30 m towers and the footbridges' eight legs, all drawn without
  collision. Every terrace and roof edge was already an open lip and stays one.
- **Union Square** is the statue alone: four tree planters and the crashed car sat on the lines off the street crests.
- **Bastion faces** (upper and lower) have a wedge-shaped stone bed: 45 degrees into the streets either side instead of
  a flat wall. The upper two carry the square's trees.
- **Street corner beds** are 11 m along the walls (were 8): flowcheck's four street corners are gone (7 -> 3).
- **Lift tower**: a 12 x 22 m deck at 14 m in front of a shaft; 4.8 m clear under the overhang.
- **Weapons**: all eight pickups were there and stay put. The south street's power-up moved 0, -118 -> -14, -122, off the
  new ramp's line; the lift tower's moved with its deck to 14, -94.

## Boost ramps (tools/boostcheck.ts: light / stock / heavy, 0-45 m/s)

| ramp (x, z), heading           | launch | apex m | lands m | what for                                            |
| ------------------------------ | ------ | ------ | ------- | --------------------------------------------------- |
| west middle roof (-49, -12), E | 34     | 18-24  | 92-113  | over Union Square onto the east middle roof         |
| east middle roof (49, 50), W   | 34     | 18-24  | 92-112  | back over the top streets onto the west middle roof |
| Union Square (14, -46), S      | 24     | 12-21  | 42-76   | onto the lift tower's deck: the repair              |
| south street (10, -117), E     | 24     | 12-21  | 37-54   | onto the east bottom roof                           |
| garage roof (-9, -90), WSW     | 22     | 11-21  | 45-61   | over the west street onto the west bottom roof      |

All pass, no hit points lost. More than half the runs meet a wall (up to 28 m/s): the wall behind each landing is what
stops a fast car on the roof. Flat out (45 m/s) at the lift tower some cars clear the shaft or land on its top and come
down in the south street.

## The boundary: a street wall

- `src/sim/arenas/downtownWall.ts` lists 30 buildings (side, extent, type, storeys, brick, sign) and builds them as
  deco. The collision is the old plain wall as a ghost; the air fence is unchanged. Party walls stand where the ground
  steps, so a ground storey is level along a building.
- Skins with a `kind` (data/textures.json: tenement 1, gable 2, warehouse 3) go through `building()` in arenaView.ts: one
  grid over the whole face, lit and dark by window, a rusticated (tenement) or loading-door (warehouse) ground storey,
  blind on party walls. The prim's tint is its brick. No other arena uses `kind`.
- Three layers added (wh_1, wh_2, wh_door: tools/facades.py): Downtown now has 28 of 28.
- Door lamps are baked lights (`wallLamps()`): they also lift the west roofs, the darkest floor on the map.
- Fire escapes, air conditioners, downpipes and cornices do not collide. Fire escapes start 8 m over the ground at their
  foot; a car flying along the wall can clip through one.
