# mood-dungeon

Owner: the Dungeon lighting-mood agent (docs/handoff/lighting-mood.md). Before / after: runs/mood/dungeon/sheet.jpg
(top row before, bottom after; last frame is 4 players).

- 2026-12-23 MOOD-DUNGEON (docs/decisions.md "Dungeon mood"): firelight and crystal in a stone hall, and green only
  where the slime is. Key = six candle-gold chandeliers baked as wide downward spots (pools on the floor, vault and
  wall tops in shade) + a small point at each wheel for the beams; amber lanterns under the galleries / on the walls
  (the colonnade ones raised for readability); shade = a cool blue fill (themes.ts dungeon: fill 0.34 "#6496dc",
  exposure 1.32, blue lift, warm gain, violet rim on cars); violet = the three big lanterns and the guardians'
  crystals; runes = ice blue (bake foot strip "#6fb8ff"); green = the slime lamps at -40 m, sixteen spots at -10 m
  thrown across at the faces under each lip, and the rising glow in the view.
- All lamps are still in `src/sim/arenas/dungeonDress.ts` with their fixtures. `tools/dunglow.py` recolours the green
  glow texels (rune layer, guardian crystals, chandelier crystals); rerun it after `pnpm textures dungeon` or
  tools/blender/dungeon_build.py, then `python3 tools/textures.py --pack dungeon`.
- The air is `hallAir()` in `src/view/env/dungeon.ts`: glow sprites (flames flicker, crystals breathe) built from
  `def.lights`, so a moved lamp takes its glow with it; cones + dust under the big fixtures; chasm glow curtains.
  Phones (`lite`): glows and four curtains only.
- One material number changed: the floor layer's tint in data/textures.json went from a green-grey "#8aa098" to a
  neutral "#9a9ea8" (it put a green cast on every floor whatever the light).
- `tools/dungeonshots.ts` gained `--out=dir` and `--p4` (a 4-player frame).
- Not done / to know: the stone textures themselves lean ~10% green (moss is real green: left). light2: 13 / 261
  spots under target, in shade behind arches and columns. Perf could not be measured cleanly (machine load 18-24 from
  the other agents: the same build read 26-277 fps, CPU-bound); nothing here runs JS per frame. Fal: $0 spent.
