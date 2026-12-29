# wheelfx (what the wheels kick up)

2026-12-28. Owner: particles from the wheels on Stadium's mud, Plaza's grass, Tundra's snow. Pictures: runs/wheelfx/ (main tree), made by `node --experimental-transform-types tools/wheelshots.ts`.
View only: nothing in src/sim changed.

- **src/view/fx/ground.ts** says what is loose under a wheel: the collision triangle's texture layer (data/textures.json, by skin, then material), so a floor that is reshaped takes its spray
  along; a new layer needs a line in `LAYERS`. Plaza's lawns: `onGrass` / `wearAt` (plazaGreen.ts, what the lawn map is drawn from). The clay's and the snow's colour follow the arena shader's patches,
  the same noise read on the processor: **a change of `HAS_BLEND`'s mask or of a layer's tint or gain wants the same change there.**
- **src/view/fx/wheels.ts** throws it: power (from how fast the car gains speed: the sim keeps no throttle), braking, sideways slip, landing (the fall's own speed; the sim's `land` speed is only
  set by the body touching). `P`: the particles; `LEVELS`: the presets. MEDIUM about half, LOW and MOBILE a fifth to a quarter with a third of that share as cloud.
- **One draw** of its own, at most 2600 sprites: sprites.ts with `spray` (the program's `SPRAY` define). Lumps bounce once and lie; clouds fade near a lens, where they would fill the view, and by distance.
- **Light**: `groundLight()`: the light map under the car, the hour's key where it reaches, the floodlights, the fill; eight times a second a car. Tints are lit when thrown, so nothing follows a car from light into shade.
- Skid marks on clay, snow and turf are the ground's own colour, darker. Tyre smoke only on hard floors.
- An invisible car throws spray, as it leaves tyre smoke: a tell. Wrecks throw none; a wheel that is off makes its sparks as before.
