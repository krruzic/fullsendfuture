# oob (everything out of bounds)

2026-12-27. View only: no simulation file changed. One picture per arena: runs/oob/<arena>.jpg (main tree).

- **Boost ramps on Downtown.** The wedge's skirts are `Mat.Metal`, which on Downtown means "shop wall": each skirt was
  given a shop with its sign, awning and spill light. src/view/shopBays.ts now skips any piece with a skin or tag of its
  own; test/surround.ts guards it. No collision was involved. Downtown re-baked (the shop light at the ramps is gone).
- **Facades**: data/backfac.json, `python3 tools/backfac.py` (sheets in runs/gen/oob, prompts in tools/prompts/oob) ->
  public/textures/fac_alb.ktx2, 14 layers of 1024 (12 walls, a layer of ground floors, a layer of crowns), alpha = glass.
  src/view/env/facadeTex.ts draws it: faces take whole bays and storeys; glass shows sky and a broken skyline by day,
  tenancies by night. The old window styles (kit.ts `Win`) map to it (`facadeOf`).
- **Buildings**: src/view/env/towers.ts. `raise` (one building, its top by its kind), `shed`, `skyline`, `works`. Pointed
  roofs only on slender stone towers: base storey, eaves, standing seams, ribs, lantern, mast.
- **Horizon**: src/view/env/ranges.ts: mountain strips (ridge_snow, ridge_dry) and Tundra's pines on cards. The painted
  `rings` are gone from kit.ts.
- **Daylight**: streets, Atomic's yard and Tundra's snow and lamp banks take the hour's sky and sun with their lamps out;
  before, the night's lamp pools were scaled up with the day and bleached the ground. relight.ts `relit` lowers noon out
  there. Downtown's own windows go dark by day (arenaView.ts `unlit`).
- **Atomic's warehouse**: src/view/env/turbineHall.ts (HELIONEX POWER, TURBINE HALL 2).
- fal: $1.12 (8 sheets, "oob:" in SPEND.md).
- tools/oobshots.ts: the views from inside looking out, by hour.
- Left: menu loops and posters, LOW / MOBILE by eye, dusk. tools/perfab.ts no longer settles with the day clock running.

## Second pass (oob2, 2026-12-27): what stands between the arena and the skyline

- HIRISE's bar roof and helipad: src/view/env/rooftop.ts. Labels can lie flat now (kit.ts `Label.flat`).
- Trees and people are cards (`Builder.cards`, ranges.ts `cards`, `treeCard`, `guest`), one sheet with the trucks' sides:
  `python3 tools/backfac.py --cards` -> public/textures/cards.ktx2, data/cards.json. Loaded on Plaza, HIRISE, Road Kill.
- Dark hexes through `lin()` are decoded twice and came out black by day: Builder.bare gives every lit face a floor.
  Vehicles, jets and gondolas take the hour's light through `dayOn` (relight.ts) instead of a scaled night.
- Four env layers: membrane, decking, yard, a new grass. env_alb.ktx2 is 26 layers.
- fal: $0.56 ("oob2:" in SPEND.md).
