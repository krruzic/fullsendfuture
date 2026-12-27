# map3-dungeon

The Dungeon agent of "map changes 3" (docs/handoff/map-changes-3.md). Before / after: runs/map3/dungeon/sheet.jpg (main
tree). Layout and lines: docs/arenas.md "8. Dungeon"; why: docs/decisions.md "Dungeon, map changes 3".

## Removed

- **All 40 gallery legs** (16 of them solid, the rest drawn against the walls) and the 4 pillars on the gallery. Twelve
  half arches corbelled off the walls carry the galleries now (`galleryRib`, dungeonStone.ts), springing at 2.9 m.
- **10 floor props**: 2 roof pillars, 2 of 3 ruined columns, both fallen drums, 4 of 5 rune blocks.
- The railings: the galleries' (solid) and the ramps' (drawn only, no collision).

## Moved

- Three arches off the loop, over the lanes along the chasm's lip; the ruined column and one rune block inside the loop;
  four guardian plinths against the bridge ramps' sides.
- Wing ramps against the side walls (12 m wide, 28 m long, straight); chasm 120 -> 104 m; north gallery 22 -> 16 m deep,
  wings 22 -> 18.
- Bridge: straight ramps, the break 10 -> 9.2 m, the passage under each head 5 -> 6 m wide.
- Boost ramp to (22, 31); a second at (-16, -21).
- Kerbs round both ends of the chasm. Lamps moved with their fixtures; four new lanterns on the wing ramps' sides.

## Lines (`tools/dunlap.ts`: 13 cars, never the brake, the best of a few steering styles and speeds)

| line                      | before (same path)  | now                                               |
| ------------------------- | ------------------- | ------------------------------------------------- |
| loop, both ways           | 0 of 13 clean       | 13 of 13, 32 m/s, throttle eased, not held        |
| lanes along the chasm     | 0-2 of 13           | 13 of 13, throttle held, 34 m/s                   |
| bridge, both ways         | 12-13 of 13, 26 m/s | 13 of 13, 28 m/s (12 of 13 with throttle held)    |
| ramp, round gallery, down | 0 of 13             | 4 of 13 (the rest: a 3 m/s bump at a ramp's foot) |

The "before" paths are the new hall's lines driven in the old one: they show what stood in the way, not the old hall's
best lap. No car can hold full throttle round the loop: above ~38 m/s they turn wider than the hall.

## Checks

flowcheck clean; hitbox 0 pieces over 0.2 m (was 4); pickups: every ground spot 3 of 3, ram 2 of 3 (was 1), the beam's
repair by wing as before; bots2 60 s x 3: 6.5 s stuck per bot-minute, 4 falls (before, x 2: 9.1 s, 4 falls); boostcheck:
both ramps fly with no hit points lost.

## Flags

- **The hall is dark on master too**: `tools/light2.ts` has 234 of 247 spots under its target, 246 of 261 on unchanged
  master (the old notes say 10 of 261, before the look and graphics lanes). Median brightness is the same (17.5). Other
  arenas read low as well (Plaza, Downtown), so it is the picture or the tool, not one map.
- CPU drivers rarely line up on the boost ramps here (they come at them side-on).
- Drop-offs: the galleries have no railings at all now.
