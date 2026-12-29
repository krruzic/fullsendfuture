# plazagreen (the Plaza's lawns, trees and beds)

2026-12-28. Owner: "just a big parking lot with a raised middle: maybe some grassy areas and leafy trees". Pictures: runs/plazagreen/ (main tree).
**Trunks are solid: the arena's data changed. Builds from before and after this do not play online together.**

- **Where things are: src/sim/arenas/plazaGreen.ts**, for the sim (trunks), the light (battle.ts: a lamp a tree) and the view alike. Deck: lawns are what the ten racing lines leave
  over (`LINES`: a line that moves takes its path along). Ground: `PANELS`, few and each with something real on its sides: the verge at the foot of the walls, medians on the parking
  rows' heads (`BAY_ROWS`, which plazaDress.ts paints the bays from), a panel at each of the deck's corners cut along its diagonals, a grove by the tower's lobby.
- **The first ground plan was thrown out** (owner: it "looks bad"): lawns were put wherever no line ran, so they were leftovers, blobs and strips tied to nothing on the site.
- **Grass is the paving's own surface**: no sim surface, no grip or speed change, no geometry. src/view/lawn.ts paints a map of distances; the arena shader (`HAS_LAWN`) takes the grass,
  bed or worn layer from it, draws the kerb, and it is lit as any floor. fx.ts: blades fly, slides leave earth marks. Other arenas' shaders have none of it.
- **Albedo**: this arena's asphalt is drawn at 0.016 and its paving at 0.009 (tints are decoded twice). Grass at a real lawn's 0.16 looked floodlit day and night, with nothing emissive about it.
  It is 0.022 now. Anything new on this floor: compare the drawn numbers, not the texture's.
- **Trees: src/view/trees.ts.** Built in code (two shapes, four leaves, 190 cards near, 60 far, one goes over into the other by distance), instanced per view like the edge lamps. Leaves near
  the lens or in front of what it looks at shrink away. `casters`: opaque quads for the still shadow map alone (Shadows.setArena), so shade is dappled without an alpha test.
- **Placement rules** (tools/flowcheck.ts): a trunk 4.3 m or more from the wall or right at a car's nose, else it reports a pinch or a slot. None on the west wall north of the tunnel: cars run
  wide there out of the figure eight.
- **Lamps**: the lots' four stand in the medians and the verge now, 15 kW for 11.
- **The poster** (boardSpots.ts): a print 10 cm off the tower's curtain wall, which is drawn with a slope-scaled depth offset: at a slant the lit windows won. Now a framed box 0.75 m off it, above the string
  course. The wall panels hang on the arena's own mesh (a constant offset of one step), the roof board has had its rim since Road Kill's fix: both left alone.
- **Art**: three fal sheets, $0.34 ("plazagreen:" in SPEND.md), `python3 tools/green_tex.py` then `python3 tools/textures.py --pack plaza`.
- Not checked: a phone, an integrated GPU, a full match by CPU drivers.
- **Loading** (plazaload, 2026-12-28): the lawn map was worked out at load, a million places on the main thread, 4 to 5 s of the loading card. It is a file now (public/textures/lawn_plaza.webp, 25 KB, the same
  pixels). **After any change in plazaGreen.ts: `node --experimental-transform-types tools/lawnmap.ts`**; a test fails until then. The card: 6.4 s -> 2.6 s, 2.5 s before the lawns.
- **Second pass** (plazagreen2, 2026-12-28; owner: round the statue and the fountain "it gets wonky", and kerbs). The landmarks stood 1.75 m off their panels' axis (z 2.5, the diagonals' is 4.25), so the fountain ran over
  its panel's edge and the flowers round it were cut flat on one side. They stand at (-31, 4.25) and (31, 4.25) now (`PLAZA_POST`: its lights, water, flowers and collision follow it; tools/plazalights.py has a
  copy), each in the same paved ring, the fountain on a footing where the slope falls away under it. The brown worn arcs are gone. The yellow band across the deck was the tunnel's reflection box reaching over the deck.
- **Kerbs**: the outline is a list of sides (`LAWN_EDGES`), written under the lawn map as a table. The arena shader takes the nearest side from the map and draws the units along it (`KERB`, 22 cm; joints, bevels, mitres, a
  strip of earth). Drawn only. A side on a wall (`walled`) has its course on the lawn's side. Path strips hold only between their ends.
