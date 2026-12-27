# map3-melee

Owner: the Melee agent of "map changes 3" (docs/handoff/map-changes-3.md). Sheet: runs/map3/melee/sheet.jpg (main tree).

- 2026-12-27 MAP3-MELEE: done. **Sim data and the CPU drivers changed: old and new builds desync online.**

## The owner's items

- **Repair**: it hangs in the gantry gap, over a pallet slung from the crane (`MELEE_PALLET` in battle.ts), under a lit
  POWER UP sign. Jump the gap and you have it: light, stock and heavy cars cross the middle at 8.8-9.6 m from 8 to
  40 m/s, the item is at 9.2 m, and anything within 2 m of the centre line takes it (3.5 m off misses). Miss the jump and
  you are in the pool. CPU drivers 3 of 3, median 13 s (they were 0 of 3). The cab deck is gone.
- **Rails**: none left (mezzanines, gantry, cab, and the wall and jet ramps' rails, which had no collision). Edges have a
  lit kerb line (meleeDress.ts `kerbs`), red-and-white paint, studs. Plates fill the inside corners at the wall ramps'
  tops and the gantry's mouths: without them a car cutting the corner hung on the notch.
- **Pillars**: 44 on the floor -> 6 (`MELEE_POSTS`): four under the mezzanines, one pier per gantry half. Brackets off the
  back walls and a deep edge girder carry the decks. Hangers from the roof would have stood on the open edges.

## Flow pass

- The four free-standing hall columns and the four crate piles are off the open floor (two smaller piles sit against the
  fuel tanks); the lone container by the stack stands against it.
- The gantry's broken ends have a raked nose: a car landing short hit a square 1.1 m step (17 -> 3 m/s), now it rides up.
- Boost ramps moved to (-17, 24) east and (17, -24) west: over the gantry, down on open floor 52-111 m on. A flat-out
  heavy car reaches the end wall (19 of 108 runs), no damage.
- The mine moved to 84, -13 (the crates took its place). All eight pickup weapons are here, as before.

## Bots (shared code: src/sim/nav.ts, bot.ts)

- `NavGrid.through(p)`: the lip whose launch passes an item with no floor of its own within 2 m; the driver goes to the
  lip and holds the line. Any arena can hang an item this way.
- A shortcut beside a drop needs floor under both sides of the car (`NavGrid.sides`, flag 8). Other arenas, 4 x 90 s:
  kills, pickups and self-wrecks about level with master (Dungeon self-wrecks over
  16 seeds: 58, master 49, 53 against 61 before Atomic's bot changes merged: noise). Atomic's flag 4 (beside a pit) costs
  more; flag 8 (a drop to a floor) does not.

## Checks

flowcheck: the two pinches gone, else as before. hitbox: 2 pieces over 0.2 m (18 before): the jet, one crate pile. Every
spot reached by CPU drivers. bots2 3.1 s stuck / bot-min (5.7 before), no falls off the mezzanines, no self-wrecks.

## Flags

- A power-up moves to a random free spot when taken, so the repair starts in the gap but is not always there afterwards;
  the sign says POWER UP for that reason.
- The sonic lies in the pool under the repair (9.5 m, a level apart).
- The crane girder's lattice is still drawn without collision (13.7 m up).
- Brightness was not re-surveyed (tools/light2.ts).
