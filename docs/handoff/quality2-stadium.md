# Quality pass 2: Stadium (2026-12-23)

Owner's brief: docs/handoff/quality-pass-2.md. Before / after: `runs/quality2/stadium/sheet.jpg` (main tree; same
cameras). Looks: `tools/q2stadium.ts <tag> [name=x,y,z,atx,aty,atz[,fov] ...] [--park=x,z;x,z] [--probe=x,z;...]
[--four]` (with `--park` the cameras are relative to the parked car). No fal spend. Full CPU bake (292 s), loop and
poster re-recorded.

## Judged good, left alone

- The bowl, crowd, aisle stairs, concourse stands, suites / press box, sponsor band, both video screens, the six
  floodlight towers, pennants: from the floor, the decks, the bunker roof, looking up, and in the arena-select orbit.
  Nothing black, flat or floating. The sky (stars, moon, low haze) is plain but right for a floodlit bowl.
- Wreck piles, tyre stacks, tyre walls, jersey runs: the props pass's generated models, none reads as a primitive.
- The clay infield's materials and the mood's lighting (key towers, sodium shade, show spill, shafts, grade).
- The infield's layout: ring, bunker, hoop, wrecks. The roof transfer already works without help (up one bunker
  ramp at 31-33 m/s, over the roof, down on the far ramp's foot; at 27 m/s you land on the roof for the roof kicker).
- Pickups and spawns: untouched. `tools/pickupmap.ts`: p50 30.7 m, p90 54 m, the same as before.

## Changed

- **Broken: the big kickers threw cars into things in the air.** Flat out over the boost pad a car left a big
  kicker at 39-41 m/s and flew 87 m: into the side of the next deck's ramp (2.6 m up, 34 -> 12 m/s) when lined up
  with the kicker, into the perimeter wall 6-7 m up when on the track's tangent. The four pads are gone and the big
  kickers are 2.4 m (were 2.8): five cars flat out now land at r 83-87 lined up and r 101-107 on the tangent, on
  their wheels, nothing hit in the air. **Sim data: an old build and this one desync online.**
- **Wall** (`wallWear` in data/textures.json, shader in arenaView.ts): each panel its own fade (a few bleached),
  shade gathering toward the foot, rubber scraped on at bumper height, clay dust up the first 1-3 m, runs down from
  the cap. The saturated yellow stays.
- **Wear that follows use** (src/view/stadiumGround.ts, a second map beside the paint): twin ruts fanning into every
  kicker, deck ramp, ring gap and bunker door and off the grid boxes; churned soil at the landings, ramp feet and
  south of the bunker under the hoop jump; clay packed pale along the loop; dust drifted against the wall and under
  the decks. The paint flakes where the soil is turned.
- **Decals**: the grey "mud" and "damp" cells and the black scorch / splash blobs are out of the Stadium's mix (on
  red clay they read as grey slabs and as shadows of nothing); skids, doughnuts, grit and spots stay. The mud
  layer's roughness 0.35 -> 0.5 (its patches mirrored the floodlights as pale grey).
- **Pickup beams**: `Theme.beams` (default 1), Stadium 0.5.
- **Car shadows in baked shade**: the two floodlight shadows fade out where the baked light under the car is shade
  (behind the bunker, under the decks, inside): `FloodShadows.SHADE`, the lightmap's CPU probe.

## Checks

- `tools/flowcheck.ts stadium`: pinch 4, ramp 1, trap cells 0: the same as before (the ramp note is the north
  kicker's hoop, as before).
- `tools/pickups.ts stadium`: every spot as before (ground, 2-3 of 3 CPU drivers; the hoop's repair by wing).
- `tools/hitbox.ts stadium`: no piece changed; the same allowances.
- `tools/bots2.ts stadium 60 2`: 5.2 s stuck / bot-minute (master 5.5), longest 4.0 s (4.0), kills 28 (28).

## Flags

- **The Stadium has no boost pads now.** Nowhere on a 110 m bowl takes 39 m/s into a jump; measured and rejected:
  pads before the small kickers (land at the wall on the tangent), pads before the bunker's ramps (overfly the roof
  and the far ramp, flat landing from 10 m, and you can no longer land on the roof for the hoop). An idea not built
  because it needs playing: a boosted lap inside the jersey ring at r 50 (clear all the way round, past both infield
  pickups and the ring's gaps).
- A long flight on a round track always ends heading outward: the fastest car (apex) on the tangent still lands 1-2 m
  from the wall off a big kicker. Smaller than that the big kickers are the small ones.
- The spawns sit beside the kickers' cheeks (r 70 against 74.5): as before, not touched.
- `wallWear` assumes the layer's two panel joints (u 0.265 and 0.815 of the 5 m repeat): another wall texture needs
  its own.
- Phones: the wear map is 1024 like the paint map (one more texture read on the floor dressing's draw); not measured
  on a device.
