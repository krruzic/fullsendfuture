# Map changes 3: Stadium (2026-12-27)

Brief: docs/handoff/map-changes-3.md. Before / after: `runs/map3/stadium/sheet.jpg` (main tree). Full GPU bake, loop and
poster re-recorded. **Sim data: an old build and this one desync online.**

## The owner's items

- **Jersey barriers:** all gone (they stood at r 62). They shielded nothing: spawns are 28 m and more from an item as
  before. Tyre walls stay, moved out of the way: the south one (it stood across the new run-up) is two halves, a gate to
  aim through; the north one (it stood inside the north kicker) lies along the flanks of the landing slope.
- **The repair is in the ring**, and going through takes it (`ArenaDef.powerReach`, new: 6 m on that spot, 2.8
  elsewhere). As before it is a shared power-up spot: the repair starts there each match, then moves between the five spots.
- **The jump is a line**, both ways. South: tyre gate, boost strip, 36 m ramp, a crown on the bunker's roof (no crest
  before it), strip, hoop, down on the north kicker's new back slope or past it. North: strip, kicker, hoop, over the
  bunker, down the south ramp. `tools/hoopcheck.ts` (new; 3 cars, a crawl to 44 m/s, up to 7 m aside and 12 degrees
  across): through + repair 124 of 126 from the south, 123 of 126 from the roof, 126 of 126 from the north.
- **The hoop** is steel: a channel ring, a lattice rim, two legs with rakers; centre 12.5 m (was 10), 14 m clear (was
  13), and you can drive under it. Collision is the drawn steel (tools/hitbox.ts 0.00). Lights: src/view/stadiumHoop.ts,
  432 x 12 square pixels round the inner face, 72 lamp blocks on each face, blue with orange / white comets climbing both
  sides; `GLOW.sign`. It flashes white 0.33 s before the car crosses, so that its own driver sees it.

## Every map

- Railings: the ramps' (no collision) and the decks' inner ones (solid) are gone. None left.
- Weapons, all eight, one a spot, none moved: missile N deck, rocket S deck, sonic bunker, plasma (46, 0), gatling
  (-57, 57), grenade (57, -57), mine (44, 44), ram (-14, -38). Power-up spots: hoop, E and W decks, (-46, 0), (-49, -49).
- Boost ramps now (-16, 34) south and (16, -34) north: over the bunker's side ramps, 50-112 m, 8 and 6 of 54 into a wall.
- The big kickers' pads are uncapped; those kickers aim 28 degrees in (were 12), or the flight ends in the next deck's ramp.

## Flow pass

- Bunker: the south door is under the new ramp, so it has a south-east and a south-west one instead; the ramp's upper part
  is a bridge you drive under.
- Two of the four wreck piles removed, the others moved out from r 34-38 to r 52.
- Deck ramps 16 m wide (were 10): without the ring, cars came at them from every angle and slid off the inner edge.

## Checks

- flowcheck: pinch 1, air 2 (the slots between ring and legs), ramp 1 (the landing slope driven straight on), no traps.
  Before: pinch 4, ramp 1.
- pickups: every ground spot 3 of 3, decks in 13-15 s (were 14-18). The hoop: 0 of 3, see below.
- bots2, 4 seeds: 5.4 s stuck / bot-minute, 71 kills; master with the new boost ramps 6.8 s, 55 kills. Longest single
  episode 7.8 s (master 5.0).

## Flags

- **CPU drivers don't go for the hoop** (the nav grid has no route through it, as before).
- A flat-out run from the south (36 m/s and more at the strip) with the throttle held ends in the north deck or the wall.
- **The landing page's hero and wings clips show the old hoop.** The run in site/tools/shots.ts is updated (starts on the
  south ramp at z -32, 28 m/s; hoop centre 12.5) and flown in the sim, not filmed: `pnpm site:shots --only=hero,wings`.
  The Stadium card is stale too (`--only=arenas --arenas=stadium`).
