// Roof weapon mounts (docs/weapons.md): where each car carries its weapon (data/cars.json `mount`: the bottom centre
// of the weapon's mount in the car's frame, and a scale) and where each weapon's muzzles are (data/weapons.json,
// written by tools/blender/weapon_build.py); the battering ram goes on the nose instead (`frontMount`). Shots leave
// from the held weapon's muzzle; the view draws the same.
import cars from "../../data/cars.json" with { type: "json" };
import weapons from "../../data/weapons.json" with { type: "json" };
import type { V3 } from "./math.ts";

export interface Mount {
  at: [number, number, number];
  scale: number;
}

export interface WeaponModel {
  cell: number;
  size: number[];
  muzzles: Record<string, number[]>;
  parts: Record<string, { at: number[]; axis: number[]; tris: number }>;
  tris: number;
}

export const WEAPON_MODELS = weapons.items as Record<string, WeaponModel>;

type CarMounts = { id: string; mount?: Mount; frontMount?: Mount }[];
const MOUNTS = new Map<string, Mount>(
  (cars.cars as unknown as CarMounts).flatMap((c) => (c.mount ? [[c.id, c.mount] as const] : [])),
);
const FRONT = new Map<string, Mount>(
  (cars.cars as unknown as CarMounts).flatMap((c) => (c.frontMount ? [[c.id, c.frontMount] as const] : [])),
);

/** The roof mount (every weapon but the ram). */
export function mountOf(model: string): Mount | null {
  return MOUNTS.get(model) ?? null;
}

/** The nose mount: the battering ram's plate sits here (origin where it meets the nose, facing forward). */
export function frontMountOf(model: string): Mount | null {
  return FRONT.get(model) ?? null;
}

/** The muzzle a shot leaves from: the pod's three missiles in turn (the pod reloads as ammo goes: 10 a pickup),
 * else the one muzzle (the RPG's warhead tip). */
export function muzzleName(kind: string, ammo: number): string {
  if (kind === "missile") return `muzzle_${ammo > 0 ? (ammo - 1) % 3 : 1}`;
  return "muzzle";
}

/** A weapon's muzzle in its car's frame (null: the car has no mount, e.g. the plain "base" test car). */
export function muzzleLocal(model: string, kind: string, ammo: number): V3 | null {
  const m = MOUNTS.get(model);
  const w = WEAPON_MODELS[kind];
  if (!m || !w) return null;
  const p = w.muzzles[muzzleName(kind, ammo)] ?? w.muzzles.muzzle;
  return { x: m.at[0] + p[0] * m.scale, y: m.at[1] + p[1] * m.scale, z: m.at[2] + p[2] * m.scale };
}
