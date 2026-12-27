// The scene passes' switches (OPTIONS > VIDEO: SHADOWS, AMBIENT OCCLUSION, REFLECTIONS; defaults per quality preset in
// src/ui/setup.ts): 0 off, 1 low, 2 high. `?shadows=` / `?ao=` / `?refl=` (off, low, high) win over both, for tools.
export type Level = 0 | 1 | 2;
export interface Gfx {
  shadows: Level;
  ao: Level;
  refl: Level;
}
export const LEVELS = ["OFF", "LOW", "HIGH"] as const;

/** What the picture is drawn with now. Off until the game says: a tool's page or a menu stage has none of it. */
export const GFX: Gfx = { shadows: 0, ao: 0, refl: 0 };

/** `fit`: less what the machine has no room for (src/view/caps.ts). */
export function setGfx(g: Gfx, fit: (g: Gfx) => Gfx = (x) => x): void {
  const q = new URLSearchParams(typeof location === "undefined" ? "" : location.search);
  for (const k of ["shadows", "ao", "refl"] as const) {
    const i = LEVELS.indexOf((q.get(k) ?? "").toUpperCase() as (typeof LEVELS)[number]);
    GFX[k] = i >= 0 ? (i as Level) : g[k];
  }
  Object.assign(GFX, fit(GFX));
}
