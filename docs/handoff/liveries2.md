# liveries2: a second special livery for every car

- 2026-12-27 done: thirteen `special2` skins (docs/cars.md "Special liveries"). Sheet: runs/liveries2/sheet.jpg, fal
  candidates in runs/liveries2/candidates/ (main tree, not in git).
- Redo one: `tools/liveryortho.ts`, `python3 tools/specials.py refs|prompt <car>2`, `pnpm fal`, put the pick at
  runs/liveries/gen/<car>2.png, `python3 tools/specials.py build <car>2`, look with `tools/liveryshots.ts <dir> <car> special2`.
- What worked: asking for the design straight on the square-on sheet (no mockup step). What did not: telling the model
  in words to turn a leaf round; laying the leaf on the sheet first and asking it to finish round it did.
- No livery has an underglow; with teams on that is every car's own (branch carfx).
- 2026-12-27 props: every 3D extra is a model (docs/cars.md "Solid extras"); change one in tools/blender/skin_props.py, run
  `blender -b --python tools/blender/skin_props.py -- <skin>`, look with `tools/liveryshots.ts <dir> <car> special2
  x:y:z:lookx:looky:lookz:fov --studio`. Before / after: runs/liveries2/props.jpg (main tree).
- 2026-12-27 thirds: the same way, one design a car (`LOOK3`; `STRAIGHT` for the two played straight). Models: the block "the
  thirds" in tools/blender/skin_props.py. Sheet: runs/liveries3/sheet.jpg (main tree).
- 2026-12-27 fourths: `LOOK4`, tools/specials4.py, the block "the fourths" in tools/blender/skin_props.py, generated models by
  tools/skingen.ts (comet, pigeon, skull, hen). Sheet: runs/liveries/sheet-set4.jpg (main tree).
