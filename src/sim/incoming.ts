// The homing shot that is about to reach a car: read by its driver's warning (src/app/warning.ts) and by the CPU drivers'
// dodge (src/sim/bot.ts). Only reads the World.
import * as dm from "./dmath.ts";
import { clamp, dot, len, sub } from "./math.ts";
import type { WeaponKind } from "./tuning.ts";
import type { World } from "./world.ts";

export interface Incoming {
  shot: number;
  kind: WeaponKind;
  /** s until it is here, as both move now. */
  secs: number;
  dist: number;
  /** The way to it, flat (unit). */
  x: number;
  z: number;
}

/** The first to arrive of the shots that track car `id` (null: none). A gatling's stream bends too little to count. */
export function incoming(w: World, id: number): Incoming | null {
  const car = w.cars[id];
  if (!car?.alive || w.invisible(car) || w.over) return null;
  let best: Incoming | null = null;
  for (const s of w.shots) {
    if (s.target !== id || s.burnt || s.kind === "gatling" || w.mods.turnRate(s) <= 0) continue;
    const d = sub(s.pos, car.body.pos);
    const l = len(d);
    if (l < 1e-3) continue;
    // (a missile has its speed in no time; one going past is no danger)
    const v = s.kind === "missile" ? w.T.weapons.missile.speed / Math.max(1, len(s.vel)) : 1;
    if (dot(s.vel, d) > 0) continue;
    const closing = (dot(car.body.vel, d) - dot(s.vel, d) * v) / l;
    if (closing < 2) continue;
    const secs = l / closing;
    if (best && best.secs <= secs) continue;
    // (it falls out of the air before it gets here)
    if (s.kind === "rocket" && secs > w.T.weapons.rocket.burn - (w.time - s.born) + 0.4) continue;
    const h = dm.hypot(d.x, d.z);
    best = {
      shot: s.id,
      kind: s.kind,
      secs: clamp(secs, 0, 99),
      dist: l,
      x: h > 0.01 ? d.x / h : 0,
      z: h > 0.01 ? d.z / h : 0,
    };
  }
  return best;
}
