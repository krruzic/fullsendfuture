# map3-roadkill

Owner: the Road Kill agent of "map changes 3". Before / after: runs/map3/roadkill/sheet.jpg (main tree).

- 2026-12-27. Sim data changed: old and new builds desync online. Full bake, loop and poster redone. No paid generation.

## The owner's items

- **Rails**: 16 openings of 10-18 m (`OPEN_RAILS` in src/sim/arenas/roadkillDress.ts: edit a line to move one). Viaduct 3
  north, 3 south and one at each end; flyover 4 each side, the middle pair onto the viaduct. Three looks: torn rail,
  chevron boards, an unfinished slip road's stub. Red-lit posts at both ends, striped edges.
- **Barriers**: 6 runs (92 m) -> 2 runs (18 m), at the south portal's legs, along the lane.
- **Pillars**: 40 piers -> 10. Viaduct: 4 hammerheads at x +-26, +-71. Flyover: portals at z -70 and -26 with their legs
  outside the deck, and 2 hammerheads inside the scaffold. Haunched girders. The canopy's 4 columns -> 2, on the pump
  islands.

## Flow pass

- 20 street lamps stood in the ring road and on the viaduct's ramps: wall brackets now, out of reach.
- 8 wrecks on the driving lines -> 5, against a rail, a ramp's side or a wall.
- Container stacks turned along the streets; one angled container removed from the depot; crane against the scaffold; price
  board's pole beside the shop. Two spawns moved 4-8 m.
- Ramp handrails (drawn only, no collision) removed.
- Boost ramps: (-76, 34) south and (86, -36) north, both over the viaduct; the old one at (-80, 43) is gone.
- Northbound kicker 1.6 -> 1.25 m.

## Checks

- `tools/rkdrops.ts` (new): 27 drops per opening with three cars. No wreck, no hit points lost. It does not steer until 4 s
  in, so its "drove on" count includes cars that rolled up to a wall first.
- flowcheck: no trap; 5 corners as before, pinches 8 -> 3, air 2 -> 3. bots2: 6.1 -> 3.7 s stuck per bot-minute.
  pickups: every spot on wheels but the catwalk's repair (wings), as before. hitbox: worst 1.15 m, the scaffold (was 1.21).
- light2: 162 of 837 spots under target, 165 on master's Road Kill measured the same day (median 34 against 32).
- Shared code: `lensTint` now reaches lamp lenses (src/view/arenaView.ts); only Road Kill has both settings.
