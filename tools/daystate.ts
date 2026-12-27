// The numbers of an arena's day (src/view/day/state.ts), by the hour, as levels on the finished picture.
// Usage: node --experimental-transform-types tools/daystate.ts [arena ...]
import { BATTLE_ARENAS } from "../src/sim/arenas/battle.ts";
import { PLANS } from "../src/view/day/plan.ts";
import { DayState, envScale, stateAt } from "../src/view/day/state.ts";
import { THEMES } from "../src/view/themes.ts";
import type { Color } from "three";

const names = process.argv.slice(2);
for (const a of names.length ? names : Object.keys(PLANS)) {
  const def = BATTLE_ARENAS[a],
    th = THEMES[def.theme ?? a],
    S = new DayState();
  console.log(
    `${a}: hour, sun's height; lamps; key, sky light, fill; fog colour, density; dome's cloud sun, cloud sky`,
  );
  for (const h of [PLANS[a].start, 5, 6, 6.6, 8, 12.5, 16, 17.8, 18.5, 20, 0.5]) {
    stateAt(def, th, h, S);
    const e = S.exposure * 2 ** -S.dim;
    const f = (c: Color, k = e) => [c.r, c.g, c.b].map((x) => (x * k).toFixed(2)).join(" ");
    const x = e * envScale(def, th);
    console.log(
      `${h.toFixed(1).padStart(5)} ${S.height.toFixed(0).padStart(4)}  ${S.lamps.toFixed(2)}  ${f(S.key.color, x)} (y ${S.key.dir.y.toFixed(2)}) | ${f(S.sky, x)} | ${f(S.fill)} | ${f(S.fog)} ${S.fogDensity.toFixed(4)} | ${f(S.dome.cloudSun)} | ${f(S.dome.cloudSky)} | dim ${S.dim.toFixed(2)} sig ${S.sig.toFixed(2)}`,
    );
  }
}
