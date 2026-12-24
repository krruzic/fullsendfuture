# Polish pass: Stadium (2026-12-23)

Visual only: no drivable geometry, collision, pickup or spawn changed (the lightmap's geometry hash is the same; full
GPU bake re-run, arena-select loop and poster re-recorded). No fal spend. Before / after: `runs/polish/stadium/sheet.jpg`.
Looks were shot with `tools/stadiumlook.ts <tag> [name=x,y,z,atx,aty,atz[,fov] ...]` (free cameras, one page load).

## Changed

- **Floodlights** (src/view/stadium.ts): the lamp banks floated (the masts were dark steel behind the heads, black on
  black). Now tapering lattice masts that carry their own spill light, a platform and rail under each head, booms and
  stays to a framed bank of hooded lamps, a red beacon on top.
- **Sky** (themes.ts): was flat black with stars. Broken cloud lit warm from below, a moon over the north-west stand;
  the speckle-window skyline boxes are off for the Stadium (only their tips showed over the rim).
- **Rim**: pennants on poles over every aisle (one draw, waving in the shader, on the world clock).
- **Video screens**: 44 x 19 m (were 34 x 15) in a lit frame on lattice legs braced to the rim, catwalk, line-array
  speakers, an FSF LIVE header; the picture has a header with the LIVE bug, score tiles (leader on white) and a
  sponsors' strap instead of numbers on black.
- **Suites / press box**: the flat tan slabs are glazing now: a small atlas of rooms (lit and busy, blinds down,
  TV-lit, dark with the bowl mirrored) per pane, fins between the balconies for real depth, the press box a row of
  desks and monitors behind mullions. They are 60 m and more from any car, so lit glass, not built interiors.
- **Concourse**: the glowing rectangles are concession stands: counter, lit hatch, a menu board and a name fascia
  rendered from our fonts (made-up stands; NOVA COLA from brands.md), striped awning with a valance.
- **Bowl concrete**: the blocky hash "grime" is replaced by weathering that wraps the bowl without a seam (damp
  patches, streaks down the walls, pour joints, tread stains).
- **Sponsor band**: steel posts in the gaps between boards tied back to the parapet, a top rail, gooseneck lamps.
- **Crowd, mid distance**: people keep a head, shoulders and raised arms further out (the row behind shows between
  them) before falling back to the per-seat block that cannot shimmer.
- **Playfield** (src/view/stadiumGround.ts, new): one texture over the floor disc blended as dst * (1 + src), so it
  takes the baked light and headlights like the asphalt: a grime skirt wherever anything meets the ground (built from
  the arena's own triangles) and worn paint (track edge lines, dashed centre line, direction chevrons, numbered grid
  boxes at the spawns, hatched keep-clear boxes at the bunker ramps / doors and the north kicker).
- **Materials** (data/textures.json, Stadium only): trim (wall cove, ribs, kerbs, jersey barriers, footings) was the
  shared bright steel, which blew out to white swirls under the orange strip: now concrete, with the Stadium's own
  lighter concrete tint; wrecks and the hoop ring were corrugated sheet (read as striped planks): now the arena's
  riveted steel; the yellow wall gets an anti-tiling second sample shifted along the planks.
- Shared code, additive: `arenaTextures.ts` per-arena `shared` overrides for shared layers and `bomb: "v"`;
  `arenaView.ts` the grain-preserving second sample (bomb 2).

Perf (tools/perf.ts stadium, 4 players 1080p, vsync off): 390 fps, p90 3.6 ms, 208 calls, 929 k tris. Phones get the
floor texture at 1024.

## Left

- The wreck piles and tyre stacks are still kit primitives (now dark steel, reading as burnt-out shells); a generated
  wreck model would be the next step (they are collision prims, so the model has to match the ghosts).
- The yellow wall keeps its saturated plank look and the floor its texture: the art direction, not touched.
- The front-row figures and near crowd cards are as they were.
- Outside the bowl (never visible from the play space) nothing is built.
