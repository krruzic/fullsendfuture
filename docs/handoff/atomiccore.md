# atomiccore (Atomic's reactor column and what touches it)

2026-12-29. Pictures: runs/atomiccore/pair-*.jpg in the main tree (before over after; midday, 3:00). Drawn only: the collision triangles are
master's, by hash.

- **What was wrong**: one 3 m sheet of pipes and dials (`machine`) laid on by the wall's direction: the same dials ten times round and every
  3 m up, sheared on the flare; the green bands were the pool's liquid on a ring; the struts' lime faces were a yellow plate layer; the teal
  was not paint but lamps in the vapour that burnt at full strength at noon.
- **src/sim/arenas/atomicCore.ts**: the vessel. `ATOMIC_CORE` has the angles and heights that the markings and the wear read too: move a
  hatch there and its stencil follows; ribs keep clear of what `busy` / `keep` name. A strake is ten plates of `vessel` (`pave`: a window
  of the sheet per plate); its lathe starts a whole turn further on than the last, which is what gives it other windows.
- **src/view/coreWear.ts**: one multiplied draw: welds, odd plates, heat at the head, rust, soot. Coordinates go once round, no repeats.
- **src/view/atomicDress.ts**: stencils, brushed notes, runs under named leaks, port and lamp lenses (`GLOW.port`, `portDay`), rubber on the apex.
- **Textures**: runs/gen/atomic_core.png -> `vessel`, `coat`, `cast`, `mill`, all jointless. `wall` and `k_wallc` were drawn nowhere and
  are gone: Atomic is at the limit of 28 layers. data/kittex.json still lists `wallc`: a tools/kit_tex.py run for Atomic would bring it back.
- **Light**: the lamps in the vapour and along the rim are out by day (day/plan.ts `allDay`), the four in the shaft are lower and weaker, four small
  bulkhead lamps on the vessel. The floor by the shaft is therefore grey by day, not teal. `THIN_CHARTS` has atomic (thin bars baked black).
- **Cost** (perfab, four players, HIGH, twice the resolution): +0.03 ms of 9.8, a tie. +13,000 triangles. Light map 3.95 -> 3.7 texels a metre.
- **Left**: the brackets, pipes and ladders do not collide (as the trusses never did). The standpipes end in the ramps' feet: nothing is
  drawn between there and the pump houses.
- 2026-12-29 atomiccore2: the bridges' grating and the ramps' tread plate had marks painted into their sheets (a green smear, four rusty bolts), so
  every panel wore the same ones. Both are drawn clean now (tools/deck_tex.py); the wear is src/view/deckWear.ts (bridges) and rampWear.ts (ramps),
  by place and not by panel. `yellow` and `grate` are no longer cut from atomic_a.
