// The tuning data (data/tuning.json) and its type. Every gameplay number lives in that file; keys ending in "_" are
// notes. The sim reads the live object, so the tuning panel's edits apply on the next tick.
import data from "../../data/tuning.json" with { type: "json" };

export type Tuning = typeof data;
export type WeaponKind = "pea" | "gatling" | "grenade" | "missile" | "sonic" | "mine" | "plasma" | "rocket" | "ram";
export type PowerKind = "repair" | "shield" | "invis";
export const PICKUP_WEAPONS: WeaponKind[] = [
  "gatling",
  "grenade",
  "missile",
  "sonic",
  "mine",
  "plasma",
  "rocket",
  "ram",
];

/** A fresh deep copy of the defaults (tests and tools mutate their own). */
export function defaultTuning(): Tuning {
  return structuredClone(data);
}

/** The shared live tuning the game uses (the panel edits this one). */
export const TUNING: Tuning = data;

/** Every leaf value under `o` (nested objects and arrays walked in key order), appended to `out`: with sameLeaves(),
 * how the per-tick tuning caches (carTuningCached, Mutators.tune / carTune) notice a live edit of what they were
 * built from. */
export function leaves(o: unknown, out: unknown[] = []): unknown[] {
  if (o !== null && typeof o === "object") for (const k in o) leaves((o as Record<string, unknown>)[k], out);
  else out.push(o);
  return out;
}

let at = 0;
function walk(o: unknown, snap: readonly unknown[]): boolean {
  if (o !== null && typeof o === "object") {
    for (const k in o) if (!walk((o as Record<string, unknown>)[k], snap)) return false;
    return true;
  }
  const v = snap[at++];
  return o === v || (o !== o && v !== v);
}

/** Whether leaves(o) would equal `snap` (allocates nothing). */
export function sameLeaves(o: unknown, snap: readonly unknown[]): boolean {
  at = 0;
  return walk(o, snap) && at === snap.length;
}
