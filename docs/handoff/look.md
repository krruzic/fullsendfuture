# look (lighting and look-development)

Owner of the brief: "more realistic, like everything is just full brightness ... while still keeping visibility a
priority". Review stills: `tools/looks.ts <tag> <arena,..|all> [cam ...]` -> runs/look/<arena>/<tag>-<cam>.jpg
(`before-*` = master as of 0c02d37, same cameras).

## Merges (perf lanes: re-save your picture baselines after each line)

- look merged 0c49284: pictures change everywhere (2026-12-24; all nine arenas, cars, grade).

- look merged again, the commit "Look: S-curve grade": pictures change everywhere (grade, exposure and haze only; no bakes).

## What changed in shared files

- **Bake** (tools/blender/bake_light.py, tools/bake.ts): next to `<arena>.png` (irradiance, RGBM, as before) a second map
  at half size, `<arena>.d.png`: rgb = the dominant light direction (world), a = ambient occlusion within 5 m. The
  direction comes from three extra bakes with the shading normal tilted; averaged over a few texels, so where light
  comes from everywhere the vector gets short and the shader draws no highlight there. Costs ~20-40% more bake time.
  The build ships it as lossy WebP (`<arena>.d.webp`, phones `<arena>.m.d.webp`). No .d file = the old flat response.
- **Arena shader** (src/view/arenaView.ts, the block from "light: baked" to "col += emit"): metal / roughness GGX. The
  baked light is turned on the normal map by its direction (relief), gives a GGX highlight toward where it comes from,
  and loses what Fresnel reflects. Fill is multiplied by the baked AO. Reflections come from probes. Pickups and
  blasts glint in glossy floors (not on phones: `#define LITE`). Headlights are dipped beams with a cut-off.
- **Surfaces** (data/textures.json `pbr: [roughness, metalness]` per layer, src/view/arenaTextures.ts `surfaceOf`): authored
  for floors, steels, glass, ice; the texture's own roughness detail is laid round that value.
- **Probes** (src/view/probes.ts, themes.ts `probes`): when an arena has loaded, the scene itself is rendered into a cube at
  each probe (up to 4, each with a box), GGX-prefiltered into one octahedral atlas (one sampler). Reflected rays are
  carried to the box walls, so lamps stand where they are in a polished floor. Nothing is downloaded. The first
  probe is also the cars' environment. One probe outdoors; one a deck in HIRISE; Plaza's tunnel and car park and
  Downtown's garage have their own.
- **Grade** (src/view/renderer.ts): AgX in place of the per-channel ACES fit (theme `contrast` / `saturation` are scaled for
  it in setTheme; contrast is an S-curve about the middle: the first merge used a plain power and came out flat and hazy); exposure per view follows the baked level under that view's car a little (theme `adapt`: [level,
  strength]); a height haze from the depth buffer with light in it toward the sun / moon (theme `air`); bloom only
  from what is well above white *as exposed*, plus a wide faint glow; half a step of dither.
- **Cars**: the baked light where a car is now comes from its direction (`uToward`), with a lamp glint in the clear
  coat; the lamp's colour is taken down 40% on paint; a car-shaped contact shadow.
- **Lights** (data/lights.json; Melee's and Plaza's through their tools/*.py): sky fill down and less saturated, keys and
  pools up and narrower. `fill` in themes.ts is a third to a half of what it was.

## Turning it

Brighter / darker: theme `exposure`. More mood: lower `fill`, lower bake `sky`, raise the lamps. Too glossy: `keySpec`,
`reflect`, or the layer's `pbr`. Too hazy: `air.density` / `air.max`. Themes do not need a bake; lights.json does.

## Perf (one look, build, 4 players 1920x1080, vsync off, 2026-12-24, rebased on master e5edc83)

fps: stadium 424, melee 415, tundra 398, atomic 571, downtown 338, plaza 410, roadkill 438, dungeon 447, hirise 348; GPU
1.6-2.8 ms a frame, worst p90 4.2 ms. Measured before the S-curve grade (a few more operations in the one grade pass). No run without the look was made beside it, so what it costs is not known. Not
measured on a phone; the phone preset was only looked at (`tools/looks.ts phone ... "--q=quality=mobile&envlite&fxlite"`).

## For SHADE / LOAD

- The probe uniforms (uEnvN, uEnvLo, uEnvHi, uEnvP) are in arenaView.ts KEPT: they are set after the shader is folded.
  Folding them freezes uEnvN at 0 and the reflections vanish without an error.
- The probes render the scene 6 times per probe when an arena has loaded (up to 4 probes): it runs inside `arenaLoaded`.
  Its cost at load was not measured.
- The grade pass reads the scene's depth texture (theme `air`): the depth must survive until then.

## Left

- tools/light2.ts (the readability survey) was not run; its targets were set for the old grade.
- Surroundings (src/view/env/*) keep their own simple light: they get the new grade and air, not PBR.
- Props drawn with their own materials (HIRISE's parked cars, some dressing) have no probe reflections.
- No fal spend.
