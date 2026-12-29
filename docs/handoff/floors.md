# floors (markings, stains, ramps' surfaces, Road Kill's yard)

2026-12-29. Pictures, before / after: runs/floors/ (main tree). View only: no sim, collision, light or bake change.

- **Why the lines were jagged**: each arena's paint threw away 7 cm (Atomic), 2.6 cm (Road Kill), 4.5 cm (Plaza), 3.6 cm (Downtown)
  squares of itself by `step(0.72, hash(floor(p * 14.0)))`: worked out per pixel, so it has no mip levels and no filtering. The lines
  themselves were a white cell of an atlas pulled out to 0.1 x 8 m: 80 : 1, past what 8x anisotropy filters. The Stadium's were in a
  map of 11 cm a texel; Plaza's glyphs filled half their cell, so its 12 cm lines were 3 to 6 cm.
- **src/view/paint.ts** is every arena's paint now (Melee's is still the arena shader's map, src/view/floorPaint.ts). `Paint.add` with
  "solid" / "open" / "hatch" / "bump" carries its own metres and the shader works out what a pixel covers; other names are glyphs of
  the arena's atlas. "open" = one piece of a longer line. `rubber()` lays a car's two tracks along points. wear 0 = a soft thing.
- **src/view/decals.ts is gone** (the soft black blobs, square drains and scribbled cracks). src/view/floorDecals.ts does all of it in
  one draw: KINDS says per atlas cell its size, strength, wetness, oil film and how far the next of its kind stays away. `covers` in
  data/textures.json: manholes, drains, valve boxes. tools/floor_tex.py draws the atlas's last row (no generation).
- **src/view/rampWear.ts**: one more layer on `ramp` prims with the skin "ramp" and top Mat.Ramp (hulls and boost ramps are left
  alone). Atomic's `yellow` layer is bare steel now, the orange is this layer's coat: change the colour there.
- **data/rubber.json**: the lines CPU drivers drive on Road Kill's ground, from tools/rubberlines.ts. Run it again if the layout moves.
- The paint and the decals multiply what is drawn (dst x src): a colour is written as itself over the floor's own mean (BASE).
- **Cost** (perfab, capture builds, four views, twice the resolution, this machine): Road Kill +0.04 ms, Stadium -0.03, Atomic +0.03 of about 10.
  That is a tie: the ramps' and the yard's new layers are paid for by the second decal draw that went.
- **An arena's folded shader has no `textureSize`**: a sampler the arena does not use is folded away, and a query on it does not link. The
  game then falls back to the plain grey look without an error in the console. `uPaintRef.y` carries the map's texels a metre instead.
