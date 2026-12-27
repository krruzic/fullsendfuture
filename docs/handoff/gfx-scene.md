# gfx-scene (live shadows, ambient occlusion, reflections, lights from action)

Code: `src/view/gfx/`. Stills: `tools/gfxstage.ts <tag> <arena|all> [edge lamp floor blast split]`, before / after pairs in
`runs/gfx-scene/sheets/pairs-*.jpg`. Switches: OPTIONS > VIDEO, `?shadows=|ao=|refl=` (off, low, high).

## How it works

- **Key light** (keys.ts): the sun or moon in data/lights.json, or `key: {spots}` (the Stadium's two towers). Its direct
  light is not in the bake the shadows use: `pnpm bake` also writes `<arena>.b.png` / `.b.d.png`, the same bake without the
  key's direct part (its bounce stays: Blender light linking). The shaders add the direct part in the bake's own units,
  so nothing is darkened twice. Shadows off = the old whole bake, the old shader.
- **Shadows** (shadows.ts): one 16-bit depth atlas for all views. A still map per key (4096, drawn once), a coarse map of
  rounds, mines, wreck pieces and pickups (2048), and per car two maps of 512: its key shadow, and its shadow from the lamp
  that lights it most (Stadium: both towers; Dungeon: two lamps). Edge width follows the caster's distance.
- **A lamp's shadow** takes that lamp's computed share off the baked light, never more than 85% of it. The lamp is
  chosen by brightness and a clear line to the car, and fades over when it changes.
- **Occlusion and reflections** (screen.ts): a depth + normal pass per view at half the screen's size (whatever the supersampling), GTAO, then a screen march from the
  floors, coloured from that view's last frame. All in one texture array. Probes stay underneath as the fallback.
- **Cars and props** (lit.ts): three.js's lit materials take the key with shadows, blasts, other cars' headlights and
  pickup glows from where they are, and the occlusion.
- **Through walls** (shadows.ts `moment`, `headVis`, `blastVis`): a small depth map of what stands still per car's headlights
  (two cars a frame, by night only) and six faces per blast, drawn once when it goes off, all in the shadow atlas. Without
  live shadows (LOW, MOBILE) headlights are not stopped and a blast fades over 7 m past its floor or ceiling. Pickup glows
  fade over 2.5 m past theirs; the shader's eight are the nearest to any viewed car, the last ones fading out. No ray or
  plane tests: three rays a car cut the pool along a straight line. `tools/headsweep.ts` shows a turn as a strip.

## For IMAGE

- The passes run before each view and read `target.texture` (the last frame, resolved). They have their own depth. The
  target must have its real `samples` while they run, or it comes back bound without its multisampling. Binding a target puts three.js's scissor back: set it again after `gfx.view`.
- `gfx.screen.pre`: half-size depth, normals (rgb, world) and car number (a). No velocity buffer; `uMoved` has each
  car's motion.
- The arena shader is at 16 samplers at most in Downtown, WebGL2's guaranteed number: do not add one. foldUniforms drops
  those an arena does not use.

## Cost (served build, 4 players, 1920x1080, 2026-12-26)

These passes alone at 1920x1080, before the image lane's supersampling was merged: +1.0 to +1.7 ms of GPU time, 300-565 fps
-> 217-333. Texture memory +105 MB (the atlas; 12 in the Dungeon, 117 in the Stadium).

With the image lane's work merged, HIGH renders up to 2880x1620 and `Renderer.pace` spends 7 ms of GPU a frame whatever is in
it, so what these passes save or cost shows as resolution more than as frame rate:

| arena    | HIGH, fps / p90 ms |
| -------- | ------------------ |
| stadium  | 142 / 9.7          |
| melee    | 151 / 9.3          |
| tundra   | 139 / 9.3          |
| atomic   | 159 / 7.8          |
| downtown | 137 / 8.8          |
| plaza    | 155 / 8.9          |
| roadkill | 164 / 9.1          |
| dungeon  | 157 / 8.1          |
| hirise   | 158 / 8.1          |

The same build with the three rows OFF: tundra 170, downtown 179. MEDIUM: tundra 280, downtown 241. LOW and MOBILE have
none of it: no difference from the old build beyond the noise (measured on Road Kill). More frames on HIGH: lower the
budget in `Renderer.pace`. Not measured: a real phone, an integrated GPU, 4K.

## Rules

- A texture that outlives a match and sits in a scene material's uniforms needs `userData.cached`: teardown frees the rest.
- A new opaque lit material that moves goes through `litBy` (or stands under the cars or effects when `litTree` runs).

- Uniform budgets, fallbacks and the checks for them: docs/deploy.md "Shader limits, weak machines". A loop over filter reads
  ends at `uTaps`, not at a constant: compilers write constant loops out in full.

## Dropped

- Cascades: a fitted 4096 map is already 6-7 cm a texel. A shadow filter that tested each tap along the light's cone:
  taps that could not reach a near caster counted as lit, and cars had no shadow.
- Planar reflections: a second drawing of the scene per view and floor height; the march was good enough everywhere.

## Left

- Reflections only know what is on the screen; past its edge the probe takes over.
- Dressing with its own shaders (env/kit.ts, shop fronts) casts and occludes but takes no live shadow. HIRISE's lift
  gate casts none.
- After an arena's geometry or lights change, `pnpm bake` makes both maps (about twice as long).

## Day / night cycle from here (built since: docs/handoff/daynight.md)

`Shadows.setKeys(keys)` takes a new direction and colour at any time and redraws the still map. Still needed:

1. a base bake without the key's **bounce** too, or a few base sets blended over time;
2. sky fill, fog, `air` and the sky dome as functions of the time (themes.ts has one value each);
3. the probes and the cars' environment taken again as the light changes;
4. sun and moon both live at dusk: there is room for two keys;
5. LOW and MOBILE have the key baked in: they need the live path or a fixed hour.
