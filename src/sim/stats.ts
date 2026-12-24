// Battle stats from a car's tuning (docs/decisions.md "Parts and car profiles"): how hard knockback moves it, how
// crash damage splits between two cars by mass and bull bars, and the hit that knocks a wheel off. The World and the
// balance tool (tools/balance.ts) both use these, so bots, players and the car select read the same numbers.
import * as dm from "./dmath.ts";
import type { Tuning } from "./tuning.ts";

/** Knockback (blasts, sonic, shot knock) a car takes: (base mass / its mass)^blast.massExp; 1 for the base car. */
export function knockScale(T: Tuning, CT: Tuning): number {
  const e = T.blast.massExp;
  return e ? dm.pow(T.car.mass / CT.car.mass, e) : 1;
}

/** Crash damage multipliers when `a` drives into `b`: `dealt` (to b) and `taken` (to a, before carDamageAggressor).
 * Each car's share follows its share of the change of speed (the other car's mass), and the other car's bash. */
export function crashShares(T: Tuning, a: Tuning, b: Tuning): { dealt: number; taken: number } {
  const e = T.rules.carDamageMassExp;
  const ma = a.car.mass,
    mb = b.car.mass;
  const dealt = e ? dm.pow((2 * ma) / (ma + mb), e) : 1;
  const taken = e ? dm.pow((2 * mb) / (ma + mb), e) : 1;
  return { dealt: dealt * a.car.bash, taken: taken * b.car.bash };
}

/** Damage of one hit that knocks a wheel off this car (below wheels.loseBelow of its health). */
export function wheelLossHit(T: Tuning, CT: Tuning): number {
  return T.wheels.loseHit * CT.car.wheelHold;
}
