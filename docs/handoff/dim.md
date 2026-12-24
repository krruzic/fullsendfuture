# dim (overall brightness)

Owner: "Lower the overall brightness to make it more realistic and nicer to play on." No re-bake: settings and shaders
only. Stills: `tools/looks.ts <tag> all --dir=runs/dim` (also `dark1` / `dark2` / `drop`: the chase view on the darkest
lines CPU drivers take and at a drop, kept in `<dir>/poses.json`). Sheet: runs/dim/sheet.jpg (main tree).

- 2026-12-24 What changed:
  - **Level** (src/view/renderer.ts `tone`, themes.ts `dim` / `toe` / `skyLevel`): after the exposure, everything that is
    only lit comes down by `dim` stops, the deepest shade by `toe` of that, and what is well above white (lamps, signs,
    fire, boost strips) keeps its strength. `exposure` itself is as it was, so bloom and emissives needed no retuning.
    Colour fades a little in the dark. Sky and surroundings pass through the same curve.
  - Stops down: stadium 1.3, roadkill 1.5, melee 1.4, tundra 1.6, atomic 1.45, downtown 1.45, plaza 1.4, dungeon 1.15,
    hirise 1.4. Sky a further x0.75 on roadkill and plaza.
  - **Eye adaptation** follows 0.26 (was 0.18), limits 0.7 .. 1.8.
  - **Headlights** (arenaView.ts BEAM, themes.ts `headlightPower`): wider, 75 m (was 55), more on the ground than on
    walls, power per arena by how dark its floor is. Floor paint is retroreflective in them (`retro`).
  - **Cars** (carLamps.ts): tail lights (brighter on hard slowing) with red on the road, headlamps; more rim and floor.
  - **Edge markers** (edgeMarks.ts): reflector studs on open edges, amber over a floor, red over a drop with none; found
    from the collision faces, reachable places only, one instanced draw.
  - **`bounce`**: light only where the bake is all but black (Atomic under its pads was a black hole before this too).
  - **BRIGHTNESS** (Options > Video, pause menu; setup.ts): -3 .. +3 steps of 0.35 stop, saved, in the grade pass.
- Turning it: darker / brighter = `dim`; crushed shade = lower `toe`; road ahead = `headlightPower`.
- Not measured: performance (two more small draws a car, one for the studs, a few operations in the grade and arena
  shaders, a longer headlight reach) and a real phone.
- Left: the landing page's pictures (`pnpm site:shots`) still show the old brightness.
- To know: `arena.tris` throws on the main thread in the release build (the drawn meshes are only in the arena worker);
  view code takes faces from `arenaGeo(def)`. The dev server does not show it: look at a served build.
