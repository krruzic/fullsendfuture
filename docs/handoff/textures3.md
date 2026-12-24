# textures3

Owner: the TEXTURES agent. Brief: find every untextured surface, in and out of bounds, and give it a real material.
Before / after: runs/tex3/sheet-1.jpg (main tree). Stills: `tools/tex3shots.ts <tag> <arena,..|all> [cam ...|walk]`
(`walk` = from every pickup and spawn).

## How it works

- `public/textures/env_alb.ktx2`: 23 materials for everything outside the arena shader, listed in `data/envtex.json`,
  built by `python3 tools/env_tex.py [layer ...]` (`--pack` only packs, `--arenas` cuts the arena layers made from them,
  then `tools/textures.py --pack <arena>`). Every layer has the same mean, so a surface keeps the colour it was given.
  Albedo only: surroundings have baked vertex light, no normals or roughness.
- `src/view/env/envTex.ts`: `as("steel", lin("#30343a"))` = a colour that carries its material (`mul()` keeps it).
  Colours nobody tagged get one from what they are (`layerFor`): bars steel, big flat tops felt, warm walls brick.
  `as("none", c)` = plain. Other shaders take `ENV_GLSL` + `envUniforms()`; Lambert / Basic materials `envMat()`.
- Loaded with the arena's own arrays (not in the Dungeon). The build cuts the phone copy like any other KTX2.

## Found -> now

| arena     | what it was                                                                                                                                                  | what it is now                                                                                      |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------- |
| Stadium   | bowl walls and treads: noise on flat colour; board frames flat                                                                                               | poured concrete, worn terrace; galvanised                                                           |
| Melee     | apron, grass, taxiways vertex colours with metre-wide paint smears; hangar cladding, roof deck and doors shader ribs; steel, ducts, terminal, tower flat     | jointed apron slabs with painted lines, asphalt, grass; profiled sheet; steel, galvanised, concrete |
| Tundra    | snowfields, mountains, pines, lodge, huts, light-bank frames and backs flat or noise                                                                         | snow crust, rock, boughs, timber, stone, steel, sheet                                               |
| Atomic    | posts, fence, pylons, bars, dark roofs flat (the rest had the arena's layers)                                                                                | steel, felt                                                                                         |
| Downtown  | blocks, roofs, plant, the El, fittings: flat or shader patterns; retaining walls one repeating stamp                                                         | brick / panels / render / ashlar, felt, plant panels, steel, timber; coursed ashlar                 |
| Plaza     | street, pavements, lawns noise; galleria, bridge, offices flat; wall cladding with broken joints and white blotches                                          | asphalt, paving, grass; stone, steel; jointed cladding                                              |
| Road Kill | freeways, piers, lots, sheds, tanks, containers flat; roofs a felt picture scrambled into shingles, also worn by wall caps, kerbs; canopy top blotched sheet | concrete, asphalt, gravel, sheet, tank plate; felt in rolls; concrete caps and kerbs; felt canopy   |
| Dungeon   | nothing found: every surface has a layer                                                                                                                     | unchanged                                                                                           |
| HIRISE    | streets and pavements noise; towers' fins, roofs, plant, pad, sign frames flat                                                                               | asphalt, paving, steel, felt, plant panels                                                          |

## Left

- Windows, shopfronts and rooms (shader-drawn, look right); low-poly traffic; people; skyline rings' towers (mountain
  rings are textured); water, skies; lamp lenses.
- The Stadium bowl's outside: near black, never seen from play or the orbit.
- Far things on dark maps (Melee's tower and hills, Road Kill's lots in haze) are textured but the light hides it.

## For the perf lanes

- One more array per arena: 4.15 MB download, 23 layers of 1024 px; two array reads a pixel in the surroundings (four in
  the snowfield and mountain shaders). **Not measured.** Cheapest cuts: layers to 512 in tools/env_tex.py, or drop the
  second sample (`free`) on phones.

# Round two: the play space

Sheet: runs/tex3/sheet-2.jpg (main tree). Every surface, before and now: docs/handoff/textures3-list.md.

- **Parts have their own material.** `Prim.skin` ("cove", "coping", "rib", "ramp", "edge", "slab", "leg", "beam", "fascia",
  "railing" ...) is set in the kit builders; set pieces already had `tag`. data/textures.json `skins` (written from
  data/kittex.json) maps skin or tag, or `name/mat`, to a layer or `{top, side, under, tint}`; `mats.*.under` is new too.
  A skin drops the piece's tint unless `tint: true`. View only: the sim, its hash and the collision never read it.
- **Layers**: `python3 tools/kit_tex.py [arena] [--cfg]` cuts runs/gen/<sheet>_k.png (3 x 3, prompts in
  tools/prompts/tex4) with a height map painted over each sheet (_kh.png): normals come from relief, not from
  brightness. `pbr` metalness below 0 = painted steel, metal only where the paint is gone (the albedo's alpha).
  `like` / `gain` set how bright a layer comes out.
- **Capacity**: 28 arena layers + 28 shared slots + 60 skins (`SHARED_AT`, `SLOTS`, `SKINS` in arenaTextures.ts); the
  uniforms fold to constants. An `atlas` layer must be the arena's last (it has no slot in the array).
- **Walls**: two more weathered states blended in per perimeter (Plaza: one jointed granite, no blend; Downtown and
  Tundra keep their facade / panel modules).
- **Surroundings**: `gloss` per material (data/envtex.json): within 170 m sheet metal, felt and slabs give back sky, moon
  and lamp light; street lamps stand in damp asphalt (street.ts, plaza.ts, atomic.ts). Light: the Stadium's outside has
  ribs and uplights, Melee's tower floods and lit hills, Road Kill's lots more sky and less haze.
- **Cost, not measured as frame time**: per arena on desktop +7 to +10 MB download and about 20 layers more
  (about 1.75 MB of GPU memory each, by calculation); phones a quarter of that. Layers nobody draws any more are already
  out. Cheapest cut left: layers at 512 (SIZE in tools/textures.py).
- **Left**: generated models keep their own atlas (cars, containers, crates' faces, jet, statue, tyres); Mat.Glow lenses;
  floors, decks and ramp tops (done by the anti-tiling pass) except Downtown's ramps; far skyline and traffic.
