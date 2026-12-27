// Where an arena's lamps are and which burn all day (plan.ts allDay): for the lenses of the fittings they belong to.
import type { ArenaDef } from "../../sim/arena.ts";
import { lightsOf } from "../gfx/keys.ts";
import { allDay, type LampLike, type V3 } from "./plan.ts";

export function lampSpots(def: ArenaDef): { p: V3; all: boolean }[] {
  const L = lightsOf(def);
  const out: { p: V3; all: boolean }[] = [];
  const add = (l: LampLike & { p: V3 }) => out.push({ p: l.p, all: allDay(def.name, l) });
  for (const l of [...(L.lamps ?? []), ...(L.spots ?? []), ...(def.lights ?? [])]) add(l as LampLike & { p: V3 });
  for (const g of L.rings ?? [])
    for (let i = 0; i < g.n; i++) {
      const a = ((g.off ?? 0) * Math.PI) / 180 + (i / g.n) * Math.PI * 2;
      out.push({ p: [Math.sin(a) * g.r, g.y, Math.cos(a) * g.r], all: allDay(def.name, g) });
    }
  return out;
}
