# polish-downtown2

Owner: the Downtown second-pass polish agent (docs/handoff/polish-pass.md "Queued" 2; docs/decisions.md "Polish:
Downtown, pass two"). Before / after: runs/polish/downtown2/sheet.jpg.

- 2026-12-23 What changed (visual only; collision, pickups, spawns as before):
  - `src/view/downtownFronts.ts`: per shop bay a sign with depth (box / neon / channel), its glow on the wall, a
    blade sign, a real awning (frame, sagging canvas, valance, stripes) or a steel canopy; the billboard tower's LED
    wall. `shopBays(arena)` lists every drivable-side shop bay with its shop: use it if you hang more on the fronts.
  - `src/view/shopPick.ts`: the shop of each bay is computed on the CPU and passed as `aShop` (the shader no longer
    hashes it). If you change the pick, change it there only.
  - data/textures.json `facade: { align, min, exact, panels }` (arenaView.ts `uFac`): upper bays fitted to the shop
    bays, exact 4 m storeys, no windows on walls lower than `min` (a parapet panel per shop instead). Off elsewhere.
  - `src/view/env/downtown.ts` replaces the Downtown half of env/city.ts: street-kit grid on a hillside, towers,
    lettered roof signs, the El with a station and a stopping train. `downtownBoards()` gives the two sponsor boards.
  - Shared, additive: street.ts `StreetPlan.height`, `streetGround(..., breaks)`, `vehicles(..., lift)`; kit.ts
    `sparks(..., lift)`, `Win.Tower`, `duskDir / duskCol / zenCol` uniforms on envMaterial (0 = off), `Label.px`,
    `shopRow(..., sides)`; themes.ts `sky.dusk` (backdrop.ts DUSK).
  - fx.ts: the pickup beams' NaN (a black square in the sky after bloom) clamped. Affects every arena, for the better.
- Lighting agents: the surroundings' light is the Builder bake in env/downtown.ts (sky / ground / key at the top of
  `downtown()`), the street's lamps `plan.lamp` / `plan.amb`; the sky is `THEMES.downtown.sky.dusk` (colours are
  decoded twice: write them lighter than they should come out); signs' wash is `glow` in downtownFronts.ts.
- Left: sponsor banners hang across windows on the tower walls; perimeter-wall windows start at the ground on the
  top terrace; deflector wedges are plain stone; phone branches not measured on a device.
- tools/dtshots.ts gained `--cam=name:x,y,z:atx,aty,atz[:fov]`, `--t=<secs>` and `--eval=`.
- fal: $0.
