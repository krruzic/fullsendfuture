# polish-dungeon

Owner: the Dungeon polish agent (docs/handoff/polish-pass.md). Before / after: runs/polish/dungeon/sheet.jpg.

- 2026-12-23 POLISH-DUNGEON (docs/decisions.md "Dungeon polish"): the hall's dressing and every baked lamp now live in
  `src/sim/arenas/dungeonDress.ts` (deco prims + `def.lights`; `data/lights.json` dungeon.lamps is empty on purpose):
  move a fixture and its light moves with it. Generated props (guardian, chandelier, lantern + a violet 2.4x lantern)
  come from `tools/dunprops.ts` -> `tools/blender/dungeon_build.py` (models/dungeon.ts, public/models/arena/
  dungeon.webp). Texture sheet C added four layers (rock, moss, door, banner): in this arena Mat.Ice = rock, Mat.Brick
  = door, Mat.Prop = banner. New per-arena texture option `grow` (data/textures.json; arenaView.ts `uGrow`): a moss
  layer blended over stone in noisy patches, puddles on floors, the wall-top streak strength; off for every other
  arena. The chasm's bottom (slime river, mist sheets, drain falls) is `src/view/env/dungeon.ts`, registered as the
  Dungeon's "surround"; phones get two mist sheets and no falls. Review stills: `tools/dungeonshots.ts <tag>`.
  Left alone: the arches' blocky voussoirs and the bridge's fallen blocks (collision as drawn), the sponsor panels on
  the walls, the rune glow band at the wall feet and along the chasm lip (it marks the edge). Chandeliers and violet
  lanterns hang at 15.6-21 m over the floor (chains to the beams): cars on wings can pass through them.
