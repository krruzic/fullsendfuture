# carlights (every car's lamps shine from the lamps it has)

- 2026-12-27: `tools/blender/car_lamps.py` -> `data/carlights.json` -> `src/view/carLamps.ts` (state, halos, the red on the
  road), `src/view/carPaint.ts` (the lenses), `src/view/arenaLights.ts` (where the beams start). Levels: `src/view/glow.ts`
  (`headLens` ... `tailPool`).

## Audit

All thirteen bodies are one mesh with one material: no lamp is a part of its own, all are painted on the texture (flat white
or cream lenses, mostly with a modelled housing). Car frame, metres (x left, y up, z ahead; origin the centre of mass).

| car         | light | headlights                                                                                                 | tail lights                                                                                                 | reverse                                               |
| ----------- | ----- | ---------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| vortex      | cool  | 2 bar: x ±0.60, y -0.35, z 2.09; 39 x 6 cm                                                                 | 1 bar: x 0.00, y -0.23, z -2.20; 152 x 5 cm                                                                 | -                                                     |
| brawler     | warm  | 2 flutes: x ±0.69, y -0.31, z 2.34; 28 x 12 cm                                                             | 2 grid: x ±0.65, y -0.29, z -2.43; 41 x 9 cm                                                                | -                                                     |
| pip         | warm  | 2 flutes: x ±0.55, y -0.23, z 1.79; 28 x 10 cm<br>2 flutes: x ±0.73, y -0.23, z 1.77; 7 x 10 cm            | 2 grid: x ±0.60, y -0.17, z -1.81; 18 x 19 cm                                                               | 2 flutes (added): x ±0.77, y -0.23, z -1.79; 7 x 8 cm |
| interceptor | cool  | 2 flutes: x ±0.65, y -0.26, z 2.27; 38 x 9 cm                                                              | 2 grid: x ±0.64, y -0.22, z -2.24; 43 x 9 cm                                                                | -                                                     |
| hauler      | warm  | 2 flutes: x ±0.68, y -0.18, z 2.40; 32 x 7 cm                                                              | 2 grid: x ±0.91, y -0.27, z -2.44; 15 x 25 cm                                                               | -                                                     |
| stomper     | warm  | 2 flutes: x ±0.55, y 0.15, z 2.15; 26 x 9 cm                                                               | 2 grid: x ±0.64, y 0.13, z -2.07; 16 x 15 cm                                                                | -                                                     |
| glider      | cool  | 2 bar: x ±0.71, y -0.51, z 2.08; 24 x 7 cm<br>2 bar: x ±0.88, y -0.51, z 2.08; 9 x 7 cm                    | 2 slats (added): x ±0.80, y -0.27, z -1.94; 29 x 12 cm                                                      | -                                                     |
| sandstorm   | cool  | 2 bar: x ±0.51, y -0.36, z 1.72; 19 x 8 cm<br>2 flutes: x ±0.29, y 0.76, z 0.59; 21 x 9 cm                 | 2 grid: x ±0.29, y -0.40, z -1.76; 21 x 9 cm                                                                | -                                                     |
| freighter   | cool  | 2 flutes: x ±0.63, y -0.27, z 2.40; 30 x 9 cm                                                              | 2 grid: x ±0.91, y 0.14, z -2.46; 12 x 54 cm                                                                | -                                                     |
| inferno     | warm  | 2 bowl: x ±0.60, y -0.23, z 2.08; 21 x 20 cm                                                               | 2 grid: x ±0.59, y -0.36, z -2.33; 31 x 9 cm                                                                | -                                                     |
| monarch     | warm  | 2 flutes: x ±0.73, y -0.23, z 2.56; 31 x 10 cm<br>2 flutes: x ±0.74, y -0.57, z 2.60; 15 x 5 cm            | 2 grid: x ±0.87, y -0.02, z -2.58; 8 x 16 cm<br>2 grid (added): x ±0.87, y -0.17, z -2.58; 5 x 12 cm        | -                                                     |
| apex        | cool  | 2 bowl (added): x ±0.06, y -0.62, z 2.11; 9 x 9 cm<br>2 blade (added): x ±0.75, y -0.67, z 2.46; 4 x 23 cm | 1 grid (added): x 0.00, y -0.62, z -2.10; 8 x 5 cm<br>2 blade (added): x ±0.61, y -0.12, z -2.42; 4 x 34 cm | -                                                     |
| cabbie      | warm  | 2 flutes: x ±0.66, y -0.20, z 2.26; 22 x 13 cm                                                             | 2 grid: x ±0.66, y -0.15, z -2.25; 24 x 16 cm                                                               | 2 bar (added): x ±0.66, y -0.39, z -2.26; 18 x 4 cm   |

- **Apex has neither** (an open-wheeler): added two round lamps in the nose's intake, light blades on the front
  and the rear wing's end plates, and the rain light in the housing on its gearbox.
- **Glider has no tail light** (a jet and two grilles): added behind the top louvres of the pods' rear grilles.
- Monarch: the lower, amber half of each fin lamp burns red with the upper one. Pip: the clear segment beside its tail
  light, Cabbie: the cyan strips under its tail lights, are the reverse lamps.
- Not lamps, left alone: Hauler's two blank plates and Stomper's two dark ones in the bumpers, amber side markers, jets.

## How it works

- A lens is a rounded box on the nose or tail, cut in the body shader from the car's own coordinates: sharp at any texture
  size, no texture of its own, the same under every livery. `z` keeps push bars in front of it dark. Ten uniform vectors.
- Beams: one origin a car between its headlights (the mean of them all, by area, for cars with four), two pools `uCarF.w` to
  either side of it; one on phones (`LITE`). The wall map (gfx/shadows.ts) is drawn from that origin.
- On with the arena's lamps (`DayState.lamps`), each car a moment after the last; running lights by day. Brakes: the car
  slows by 9 to 90 m/s2. A wreck flashes for 2 s, then stays dark.
- Presets: HIGH / MEDIUM all of it. LOW: no wall maps (as before). MOBILE: that, and one merged pool.
- Moved a lamp, or a new car: a rough box in `LAMPS` (car_lamps.py), run it; `test/carlights.ts` checks the result.

## Special skins

- 2026-12-27: all 52 looked at by night, front and braking (`runs/carlights/specials.jpg`). No art shines or covers a lens: the
  shader draws the lens after the paint. What a skin has different is in `skins` of data/carlights.json (`gain` left / right,
  `color`, `cage`, `look`, `add`, `props`; its `_about` says how), kept by car_lamps.py; `lightsOf(car, skin)` merges it.
- EX-COP: left headlight dead, the beam starts at the right one, at half strength. BARN FIND: dusty, yellow, uneven. CARDBOARD
  GP: crayon lamps, next to no beam, brakes that still show. NIGHT SHIFT: violet lenses and beam. HOLDFAST: caged. OARSOME: warm.
  THE 10:49: the brass headlamp is the main light, the round ones are its markers; its red lamps go with the tail lights.
- `beamOf` weighs each lamp by size and gain, so a dead or added one moves the beam. `uCarC`: a beam's colour beside the arena's.
- Left: another car's headlights draw bright triangles on the front of the Glider's rear pods, in every livery (big triangles
  with bent normals under a sharp clear coat: the model, not the lamps).
