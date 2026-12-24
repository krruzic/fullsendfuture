# polish-melee

Owner: the Melee polish agent (docs/handoff/polish-pass.md; docs/decisions.md "Melee polish pass").

- 2026-12-23 POLISH-MELEE: done and merged. Where things live: floor markings / stains = src/view/meleePaint.ts
  (plan-view canvas in metres; any arena can register a painter in src/view/floorPaint.ts, the arena shader mixes it
  into Mat.Floor tops at y 0); wall bays, crates = data/textures.json melee (sheets melee_c/d/e in the main tree's
  runs/gen; layers `bay*` = wall-foot band, `plate*` = above, `crate*`); fittings, pipes, offices, shutters, signs =
  src/view/env/meleeDress.ts (its lamp lists mirror data/lights.json melee: move both together); jet grade =
  tools/jetgrade.py (rerun after jet_build.py). Review stills: tools/meleeshots.ts <tag> [names] [--cam=...] ->
  runs/polish/melee/<tag>/; before / after sheet runs/polish/melee/sheet.jpg.
- Left as they are: the containers (plain corrugated sheet, brighter paint only: lettering on the jittered stack
  faces would float); the mezzanine decks' plate has no painted markings (the paint map is the ground floor only);
  the steel cove at the wall foot still reads as a pale kerb; the control room and workshop bays unchanged apart
  from their ceiling lights now showing.
