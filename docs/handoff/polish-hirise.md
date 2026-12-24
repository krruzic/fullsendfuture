# polish-hirise

Owner: the HIRISE polish agent (polish pass, docs/handoff/polish-pass.md). Before / after: runs/polish/hirise/sheet.jpg.

- 2026-12-23: done and merged. What changed (decisions.md "HIRISE polish pass"):
  - The world below is a real street: src/view/env/street.ts (shared: docs/handoff/street-kit.md) + a new layout in
    env/hirise.ts (grid 150 m, the avenue from the west into the car park's entrance, three service alleys).
  - Low-poly traffic carries the head / tail lights (green wave, signals in step), parked cars, a bus at its stop.
  - Neutral street lighting (warm-white lamp pools, shopfront spill); the orange bounce is gone.
  - Blocks: shops + precast podiums with roofs, roofscapes (plant, rooflights, tanks, huts with lamps), low-rises,
    a pocket park, a ball court, car lots; signs lettered from our fonts on frames; board rigs on the roofs.
  - The car park outside: open lower decks (interior mapping), entrance canopy with booths, screens with the P /
    HIRISE super-graphic on the corkscrew block; the corkscrew's cap (plant drum, ribbed metal cone, lantern), the
    crown ring carries HIRISE letters.
  - The blocky "covered car" is drawn as the generated saloon (collision unchanged).
  - No fal spend. Full bake, loop + poster re-recorded. Surroundings cost +0.45 ms a 4-view frame (was +0.83..0.99),
    282k triangles (as before), build 2.2 s -> 0.55 s.
- Left: the black blade signs at two corners (only the P's gain lowered); the frame columns outside the parapets
  are plain precast up close; far skyline rings untouched (the blocks hide them); deck interiors only reviewed
  (they read fine on the full bake; a DRAFT bake shows dark blotches on levels 2-3: not a bug in the full one);
  a dust-cover prop through the pipeline instead of the primer saloon; perf measured with env3shots on a loaded
  machine, not tools/perf.ts on a build.
- tools/hipolish.ts: free-camera review stills (`--cam=x,y,z,atx,aty,atz[,fov]`, repeatable).
