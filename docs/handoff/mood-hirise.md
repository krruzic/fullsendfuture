# mood-hirise

Owner: the HIRISE lighting-mood agent (docs/handoff/lighting-mood.md). Before / after: runs/mood/hirise/sheet.jpg.

- 2026-12-23: done and merged. A car park at 2 a.m. (decisions.md "HIRISE lighting mood"):
  - **Each deck its own light** (`LEVEL_LIGHT` in src/sim/arenas/hirise.ts): P1 sodium amber, P2 cool white with the
    red level colour, P3 green-white with blue, the roof cold moonlight with mercury-green pole lamps. Tubes are
    102-degree spots now (were 128): pools with blue shade between; one tube in six is dead, a few flicker.
  - **Level colour as light**: a lit strip at the head and foot of every column's band with its own small lamps.
  - **The city through the open sides**: spots outside each edge above the opening's head, so the soffit cuts them
    off ~15 m in: blue from the office tower (north), pink from the flats (east), green from the helipad block
    (south), sodium coming up off the avenue onto the west soffits. The core stays tube-lit.
  - **Beacons**: lobby doors 4x warmer and stronger, the gantry lamp down the atrium, a few parked cars left with
    head and tail lights on, red aviation lanterns on the three stair cores, the crown's sign spill on the roof.
  - **Corkscrew**: every second bulkhead lit, cold blue-white.
  - **Air** (src/view/hiriseMood.ts, drawn from the arena's light list by `tag`): halos, light cones under tubes and
    pole lamps, the atrium shaft, the flickering tubes (tube, halo, cone and floor pool together). Four additive
    draws; a phone gets no cones. `?nomood` hides it.
  - **Grade**: fill 0.3 -> 0.2 in blue, deeper blue lift, saturation 1.0, contrast 1.1, bluer and denser fog.
  - Shared, opt-in: textures.json `glowTint` (a glowing face takes its prim's tint), `ArenaDef.lights[].tag`.
  - Sim: only deco prims and lights changed (collision triangles the same, the arena's rng sequence untouched).
  - Light survey on the final bake: 458 spots, 13 under target (was 10), p10 of p10 21.4 (was 21.3), median 80;
    the low spots are roof views out over the parapet and one P2 west-edge spot.
  - Perf (tools/perf.ts on the worktree's dev server, 4 views 1080p): ~370-400 fps, 241 draws. No fal spend.
- Left / flags:
  - The corkscrew's light-dark rhythm is weak: the pale drum bounces the light round, so it reads as an evenly
    blue-white tunnel with brighter patches. Downward spots there baked near black; not chased further.
  - A **draft** bake of the corkscrew is garbage (blotches / dark): only judge it on the full bake.
  - The city spill has no new sign geometry: it is motivated by the neighbours' lit facades, not by a sign you can
    point at on the east and south sides.
  - The flickering tubes' floor pool is an additive sprite (it ignores the floor's albedo and draws over a car's
    wheels by 4 cm); the parked cars' head / tail lights are halos only, no lens geometry on the models.
  - P1 is strongly amber: car paints still read in the 4-player frame, but it is the deck to look at first.
- tools/himood.ts: the review stills (`[tag] [--only=..] [--cam=x,y,z,atx,aty,atz[,fov]]`) + a 4-player frame.
