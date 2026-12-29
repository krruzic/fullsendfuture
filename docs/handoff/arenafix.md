# arenafix

Per-arena items from the survey, and the ambient touches. No collision or sim change. Pictures: runs/arenafix/.

- **Melee**: day fog 0.5 -> 0.17 of the theme's (day/state.ts). Apron (env/melee.ts): taxi line round the hangar, hatching, hold line, stand numbers, `apronStains` (the arenas' stains atlas). `apronPools`: light under
  the masts and the wall lamps, from dusk. (Lamps in that builder's vertices burn all day with the hall's: put night-only ones in `apronPools`.) From the floor the doorway shows sky and hills only: the 12 m wall hides
  the apron.
- **Tundra**: pines on the three corner beds (`cornerPines`, drawn only), snow heaped on the modules and the booth, icicles, pine clumps behind the end walls, snow banked against the walls' outside (there was a gap).
- **Atomic**: floods on hall, dome, stack, farm; `works()` takes a lamp list to floodlight the horizon; brighter windows (`hiGain`), plumes lit from below, more city light on the sky.
- **Dungeon**: lanterns on the chasm's kerbs, under the high beam and low on the south wall; four cold spots from the violet lanterns for a rim on the arches; stronger slime light; fill, bounce, exposure up. The survey
  (light2): spots under target 210 -> 65 of 232.
- **HIRISE**: neighbours take their walls in turn from twelve kinds, ledges at different steps, a louvred storey, four crowns; the flats have a pale middle and painted top; `facVary` in the facade shader weathers storeys
  and stacks and lights some stairwells (HIRISE only).
- **Ambient** (view/ambient.ts): `ledges()` finds the pigeons' perches from the collision world, `LIDS` (decals.ts) has Downtown's manholes, `hot` feeds the grade's shimmer when no hot potato does.
- **Not done**: two of the brief's touches are faint by choice (Melee's motes, HIRISE's shimmer). Quality: checked on HIGH only.
