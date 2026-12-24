# polish-plaza

Owner: the PLAZA polish agent (docs/handoff/polish-pass.md). Before / after: runs/polish/plaza/sheet.jpg.

- 2026-12-23 POLISH-PLAZA. **Surroundings** moved out of env/city.ts into `src/view/env/plaza.ts` and rebuilt on a
  street grid (centre lines at |x|, |z| = 126 + 170 k): the streets are one mesh with its own shader (asphalt, lane
  lines, zebra crossings, kerbs, pavers, lawn beds, lamp pools matching the posts); traffic is instanced low-poly cars
  (`carMesh`) carrying their lamps (the sprites ride the same loop), parked cars at the kerbs; every street lamp is a
  post with a head; the galleria has real depth (four open galleries of shopfronts from the shop atlas, slabs, piers,
  glass, people, a barrel-vault roof); skybridge as a glazed truss on piers (raised to y 22 so it shows over the wall);
  office campus towers and the near blocks use Win.OfficeHi / FlatsHi; rooftop signs are lettered from our fonts with
  brands.md names (no blank colour slabs); floodlights on the wall coping over every baked pool that had no post.
  Theme: overcast deck (cover 1), a faint dusk glow west, slightly lighter horizon. 13 draws (test allows 16).
- **In the play space** (`src/view/plazaDress.ts`, hooked in props.ts like hiriseDress; nothing collides): the office
  tower's two open faces are a curtain wall with interior-mapped rooms (overlay 4 cm off the wall, envMaterial);
  wall packs at the eight baked wall lamps; the stair tower's glass block, door and sign; floor paint (bays in both
  lots and the car park, arrows, tunnel centre line, helipad) blended dst x paint; the deck fountain's spray.
- **Arena data** (collision untouched): the wrecks draw HIRISE's generated SEDAN (`plazaWreck` in battle.ts keeps
  crashedCar()'s collision prims); lamp posts tinted dark; structure / trim / cap use `shared/concrete` (Plaza's own
  concrete layer has a yellow band that the stochastic blend smeared diagonally everywhere: now unused); a granite
  dado (`base: floor`, 3 m) on the perimeter wall; wall panels snap to the bays between the wall's ribs
  (billboards.ts, `name === "plaza"` only). Full bake, loop and poster re-recorded. No fal spend.
- Left: tools/hitbox.ts now reports the wrecks at over 0.30 / pen 0.18 m (a sedan drawn over the old box collision;
  the boxes were exact before); the planters stay glowing water troughs; the fountain is still the lathe prim;
  phone `lite` branches (fewer cars / people, no glazing, no hedges) were not measured on a device.
- Tools: `tools/plazashots.ts <tag> [names]` (free cameras round the arena), `tools/plazasheet.sh <tag>`.
