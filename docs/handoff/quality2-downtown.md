# quality2-downtown

Owner: the Downtown agent of quality pass 2 (docs/handoff/quality-pass-2.md). Before / after:
runs/quality2/downtown/sheet.jpg (main tree). fal: $0 (nothing here needed generated art).

- 2026-12-23 **The black water towers: cause.** Three things, all in the material / vertex light, none in the capture
  path (the game drew them the same way; the select orbit just looks straight down on them):
  1. env/downtown.ts drew every tank leg, sign frame, mast and El brace with `b.bar(..., steel, true)`: the fifth
     argument is `emit`, so the near-black steel colour (#2c2e34) was drawn as an unlit flat colour, not lit.
  2. The surroundings' Builder bake had its ground bounce as `mul(lin("#7a6a66"), 1.8)` falling off over 30 m: on a
     35 m roof, on the side away from the sun, there was next to no light, so the tank's shell and cone (dark
     albedos) came out black; the same made the shaded faces of the rows behind the west wall black.
  3. The arena's own two tanks (props.ts `building({ tank })`) were Mat.Prop2 = the shared rubber layer: black.
  Fixed: the bars are lit; ground bounce [0.55, 0.42, 0.4] falling off over 60 m; the three darkest brick / two
  darkest stone albedos lifted; `src/view/env/waterTower.ts` (new, shared: any city surround can call it) builds a
  proper tower: timber staves (Surf.Timber) with hoops closer toward the foot, or painted steel plate; a conical
  roof with an eave, hatch and finial; four splayed legs on pads with girts and cross bracing; a grillage; a ladder
  with rungs, stand-offs and a hook over the eave; riser and overflow pipes; a bulkhead lamp under the tank (a bake
  lamp + a light sprite) and a warm lamp from the arena's side (the city's glow). Two LODs (r < 230 m detailed).
  The arena's two towers are built by the same function (`downtownTowerRoofs` in env/downtown.ts, drawn by
  downtownDress.ts because they stand inside the air fence, with roof plant); `tank: true` is gone from Downtown's buildings (HIRISE's neighbour still uses props.ts's).
- **Other changes**
  - Roof plant boxes and stair-hut lamps out of bounds are lit (lighter louvres, a bake lamp at each hut door).
  - Perimeter / tower walls: the storey that stands on the ground of a terrace or a roof is blind brick under a
    string course (textures.json `facade.ground`, arenaView.ts `uGnd`): no window starts at the floor any more.
  - Sponsor banners: the flat ones across the tower windows are blade banners standing off a pier, two faces
    (billboards.ts `Board.blade`; boardFits lets a blade hang inside the fence if nothing passes through it).
  - Deflector wedges are raised stone beds with a tree (the square's model at 0.6-0.75; a thin trunk collides).
  - Roofs: their own material `felt` (mastic asphalt, hex-sampled, patch repairs) instead of the tiling `roof`
    sheet (kept on wall tops / caps). The `centreline` layer is gone (slot reused by `felt`: still 16 layers): the
    ramps are street asphalt (zones) and the lines are paint laid on the slopes (downtownDress.ts `slopeLine`);
    kickers are plain concrete.
  - Layout (small): a 0.9 m hump on each middle roof before the missile / rocket, and a stair bulkhead against the
    side wall on all four roofs (45 degree flanks) with a lamp over its door: the west ones are 5200 W, which is the
    motivated light the west roofs lacked. Nothing else moved: the streets, garage, square and top terrace play well.
  - Wet street: `wet.occ` boxes (garage columns and deck, bastions, the side ramps' high ends, the statue) cut the
    shop mirror (arenaView.ts `uOccA/B`, up to 16, a slab test per box on wet floor pixels only).
  - LED wall: cars take its changing colour (`ArenaMesh.ambientAt`, used by arenaLights.ts).
- **Judged good, left alone**: the shop rows and their signs / awnings / rooms, the street asphalt and its decals,
  the square's setts and the pavements (they read as laid stone at chase height; no visible tile at their scale),
  the garage, the El and its train, the far skyline and rings, the mood (key, shop spill, grade), pickups, spawns.
- Checks: flowcheck same issues as master (7 corners, 2 air; trap cells at 20 m/s 153 -> 154); tools/pickups.ts
  passes (power0 on the elevator tower is the flyers' spot, as before); bots2 30 s: 5.5 s stuck / bot-min, longest
  2.4 s; hitbox: the beds' trunks are tagged "pine" like the square's.
- Flags: test/surround.ts now lets a `blade` board hang inside the fence (the two banners are 6.4 m above the top
  terrace, 0.5-2.7 m off the tower fronts, not solid: a wing flight along the wall passes through them, as through
  the shops' blade signs); the tower roofs (30 m) can be landed on by wing (flowcheck's two "air" notes, as on
  master) and the water tower there does not collide, as the old tank didn't; the elevator tower in the garage (a 8 x 8 x 6 brick block) still draws facade windows on its sides; the
  arena's far wall faces are still one brick with building-to-building tints (no new wall materials); phones not
  measured on a device (the occluder loop is off there with the wet street).
