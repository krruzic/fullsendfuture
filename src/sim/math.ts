// Small 3D math for the sim (no three.js here, so the sim runs in node tests and tools). Vectors are plain
// { x, y, z } objects; the helpers return new vectors (a handful of cars at 120 Hz allocates nothing that matters).
// Quaternions are { x, y, z, w }. Body frame of a car: +Z forward, +Y up, +X left (the Kenney models' frame).
import * as dm from "./dmath.ts";

export interface V3 {
  x: number;
  y: number;
  z: number;
}
export interface Quat {
  x: number;
  y: number;
  z: number;
  w: number;
}

export const v3 = (x = 0, y = 0, z = 0): V3 => ({ x, y, z });
export const add = (a: V3, b: V3): V3 => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z });
export const sub = (a: V3, b: V3): V3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
export const scale = (a: V3, s: number): V3 => ({ x: a.x * s, y: a.y * s, z: a.z * s });
export const addScaled = (a: V3, b: V3, s: number): V3 => ({ x: a.x + b.x * s, y: a.y + b.y * s, z: a.z + b.z * s });
export const dot = (a: V3, b: V3): number => a.x * b.x + a.y * b.y + a.z * b.z;
export const cross = (a: V3, b: V3): V3 => ({
  x: a.y * b.z - a.z * b.y,
  y: a.z * b.x - a.x * b.z,
  z: a.x * b.y - a.y * b.x,
});
export const len = (a: V3): number => Math.sqrt(a.x * a.x + a.y * a.y + a.z * a.z);
export const len2 = (a: V3): number => a.x * a.x + a.y * a.y + a.z * a.z;
export const dist = (a: V3, b: V3): number => len(sub(a, b));
export function norm(a: V3): V3 {
  const l = len(a);
  return l > 1e-9 ? scale(a, 1 / l) : { x: 0, y: 0, z: 0 };
}
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);
export const lerpV = (a: V3, b: V3, t: number): V3 => ({
  x: a.x + (b.x - a.x) * t,
  y: a.y + (b.y - a.y) * t,
  z: a.z + (b.z - a.z) * t,
});
/** The part of `a` perpendicular to unit `n`. */
export const flatten = (a: V3, n: V3): V3 => addScaled(a, n, -dot(a, n));
export const copyV = (dst: V3, s: V3): V3 => ((dst.x = s.x), (dst.y = s.y), (dst.z = s.z), dst);

export const qIdent = (): Quat => ({ x: 0, y: 0, z: 0, w: 1 });
export function qMul(a: Quat, b: Quat): Quat {
  return {
    w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z,
    x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
    y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
    z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
  };
}
export function qNorm(q: Quat): Quat {
  const l = Math.sqrt(q.x * q.x + q.y * q.y + q.z * q.z + q.w * q.w) || 1;
  return { x: q.x / l, y: q.y / l, z: q.z / l, w: q.w / l };
}
export function qAxisAngle(axis: V3, angle: number): Quat {
  const s = dm.sin(angle / 2);
  return { x: axis.x * s, y: axis.y * s, z: axis.z * s, w: dm.cos(angle / 2) };
}
export const qYaw = (yaw: number): Quat => qAxisAngle({ x: 0, y: 1, z: 0 }, yaw);
/** Rotates v by q. */
export function rot(q: Quat, v: V3): V3 {
  const tx = 2 * (q.y * v.z - q.z * v.y);
  const ty = 2 * (q.z * v.x - q.x * v.z);
  const tz = 2 * (q.x * v.y - q.y * v.x);
  return {
    x: v.x + q.w * tx + (q.y * tz - q.z * ty),
    y: v.y + q.w * ty + (q.z * tx - q.x * tz),
    z: v.z + q.w * tz + (q.x * ty - q.y * tx),
  };
}
/** Rotates v by the inverse of q (world -> body). */
export const rotInv = (q: Quat, v: V3): V3 => rot({ x: -q.x, y: -q.y, z: -q.z, w: q.w }, v);
/** Integrates angular velocity w (world frame, rad/s) over dt. */
export function qIntegrate(q: Quat, w: V3, dt: number): Quat {
  const a = len(w) * dt;
  if (a < 1e-9) return q;
  return qNorm(qMul(qAxisAngle(scale(w, 1 / len(w)), a), q));
}
/** Yaw of a direction on the ground plane (0 = +Z, positive turns toward +X). */
export const yawOf = (d: V3): number => dm.atan2(d.x, d.z);
export function wrapAngle(a: number): number {
  while (a > Math.PI) a -= 2 * Math.PI;
  while (a < -Math.PI) a += 2 * Math.PI;
  return a;
}
/** Rotates vector a toward unit-ish direction b by at most maxAngle radians, keeping |a|. */
export function rotateToward(a: V3, b: V3, maxAngle: number): V3 {
  const la = len(a);
  if (la < 1e-6) return a;
  const ua = scale(a, 1 / la);
  const ub = norm(b);
  const c = clamp(dot(ua, ub), -1, 1);
  const ang = dm.acos(c);
  if (ang <= maxAngle || ang < 1e-6) return scale(ub, la);
  let axis = cross(ua, ub);
  if (len(axis) < 1e-6) axis = Math.abs(ua.y) < 0.9 ? cross(ua, { x: 0, y: 1, z: 0 }) : cross(ua, { x: 1, y: 0, z: 0 });
  return scale(rot(qAxisAngle(norm(axis), maxAngle), ua), la);
}
