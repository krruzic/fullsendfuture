# map3-plaza

The PLAZA agent of "map changes 3". Sheet: runs/map3/plaza/sheet.jpg (main tree). Plan: docs/arenas.md "6. Plaza".

- 2026-12-27 MAP3-PLAZA. **The deck** (`plazaDeck()`, numbers in `PLAZA_DECK` / `PLAZA_RAMPS` in battle.ts).
  - `tools/plazalines.ts` drives all 13 cars at full throttle along each line and counts lifts and bumps (4 m/s lost in
    0.1 s). `--defs=<old battle.ts>` runs another arena set.

    | line                          | before: lifts / bumps / mean m/s | after          |
    | ----------------------------- | -------------------------------- | -------------- |
    | north-south, both ways        | 0 / 0.6-1.0 / 22-24              | 0 / 0 / 29-32  |
    | north lane, both ways         | 0.5 / 1.4-2.2 / 16-19            | 0 / 0 / 36     |
    | south lane, both ways         | 0.2 / 0.8 / 24                   | 0 / 0 / 33     |
    | four diagonals                | 1.2-1.5 / 2.2-2.5 / 5-7          | 0 / 0 / 33-36  |
    | deck loop (30 s)              | 2.6 / 3.8 / 5                    | 6.4 / 0 / 21   |
    | figure eight (40 s)           | 1.5 / 2.6 / 4                    | 7.5 / 0 / 24   |
    | ground lap (50 s)             | 4.5 / 2.0 / 10                   | 11 / 0 / 28    |

    The diagonals, loop, figure eight and ground lap were drawn for the new layout, so their "before" is what stood in
    the way of them, not the best way round the old deck. More lifts after = more laps done: one an end or a corner.
  - **Cut**: the pavilion, the mound, both long planters, the court's four corner blocks and three of their seat walls,
    the pergola's four seat walls and half of its columns, the ramps' handrails (drawn, never solid), the tunnel portals'
    1.2 m upstand (the same). **Moved**: the armillary to the spine, the fountain 4 m west, the lamps out of the lanes.
  - Deflectors in the inside corners where ramps meet the deck.
- **The rest**: the ground lap (both lots, under the car park, both plazas) has no bump and one lift or brake a corner.
  Three wrecks and the lamps in the lots' aisles out of its way; the car park roof's east rail gone (drive off anywhere).
  Its ramps' handrails (not solid) gone.
- **Weapons**: all eight pickups were here already. Mine -72, -28 -> -80, -44 and power-up 56, -20 -> 82, -30 (ramps stand
  there now), rocket to the new court's middle.
- **Boost ramp**: not moved. With the kit's stronger launch it lands 37-61 m on; 21 of 54 flights end in the east wall.
- **Checks**: flowcheck 4 corners (8 before); bots2 60 s x 6: 5.0 s stuck a bot-minute (4.7 before), loiter 1.3 (2.7);
  pickups all 3 / 3; hitbox: nothing new over tolerance.
- **Flags**: tools/light2.ts puts 404 of 577 spots under its target, and 407 of 571 on master before this change: Plaza got
  dark with the brightness and graphics passes, not here. Phones not measured.
