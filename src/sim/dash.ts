// The boost (the BOOST rule, on unless switched off; docs/handoff/boost.md): one charge on a timer, spent on a short sharp kick
// that gets a stopped car going, bends a flight, or slips a homing shot. Numbers: data/tuning.json `dash`. ("boost"
// everywhere else in the sim is the arrow strips, so this one is a dash in the code.) On the ground it goes ahead along the
// nose, leaning to the stick's side; in the air any way the stick points, seen from behind the flight (ahead when centred).
// (RAPID, the rule's fast setting, charges it in `rapid.recharge` s, but only on the wheels: with wings out and a boost
// every few seconds a car climbed for as long as it liked. One a flight, as ever.)
// It adds speed for `time` s and no more: less of it the faster the car already goes that way, none past `to`. For a
// moment longer homing shots can hardly follow the car, and then for a while they turn after it harder than ever. A car without the rule has no Dash and none of this runs.
import { fwdOf, stepCar, upOf, wheelsDown, type CarBody, type DriveInput } from "./car.ts";
import type { CollisionWorld } from "./collide.ts";
import * as dm from "./dmath.ts";
import { addScaled, clamp, dot, flatten, norm, type V3 } from "./math.ts";
import type { Tuning } from "./tuning.ts";

/** A car's boost (plain values only: src/view/tape.ts copies them). */
export interface Dash {
  /** 0..1; 1: ready. */
  charge: number;
  /** s of push left; s left of what comes with it (loose tyres, homing shots left behind). */
  t: number;
  after: number;
  /** s left in which the shots it slipped look for it again (from the press). */
  find: number;
  /** A press waiting for its moment (s), and the stick as it was: right, ahead. */
  want: number;
  sx: number;
  sy: number;
  /** The way it goes (flat, unit) and how hard (m/s^2). */
  x: number;
  z: number;
  push: number;
  air: boolean;
}

export const newDash = (): Dash => ({
  charge: 1,
  t: 0,
  after: 0,
  find: 0,
  want: 0,
  sx: 0,
  sy: 0,
  x: 0,
  z: 1,
  push: 0,
  air: false,
});

/** Seconds for a car to charge it again: heavy builds sooner. */
export function dashWait(T: Tuning): number {
  const D = T.dash;
  return D.recharge * T.car.dashTime * dm.pow(D.massRef / T.car.mass, D.massTime);
}

/** The speed it gives a car (m/s): light builds more. */
export function dashKick(T: Tuning, air: boolean): number {
  const D = T.dash;
  return (air ? D.kickAir : D.kick) * T.car.dashKick * dm.pow(D.massRef / T.car.mass, D.massKick);
}

const UP: V3 = { x: 0, y: 1, z: 0 };
const flat = (v: V3): V3 | null => {
  const l = dm.hypot(v.x, v.z);
  return l > 0.2 ? { x: v.x / l, y: 0, z: v.z / l } : null;
};

/** Which way a boost pressed now would go (flat, unit): the stick at `sx` right, `sy` ahead. */
export function dashWay(b: CarBody, air: boolean, sx: number, sy: number, T: Tuning): V3 {
  const nose = flat(fwdOf(b.q)) ?? { x: b.vel.x, y: 0, z: b.vel.z };
  const turned = (f: V3, a: number, r: number): V3 => norm({ x: f.x * a - f.z * r, y: 0, z: f.z * a + f.x * r });
  if (!air) {
    const lean = (clamp(sx, -1, 1) * T.dash.lean * Math.PI) / 180;
    return turned(nose, dm.cos(lean), dm.sin(lean));
  }
  if (dm.hypot(sx, sy) < T.dash.stick) return norm(nose);
  // (the camera is behind the flight, not behind the nose)
  const from = air && dm.hypot(b.vel.x, b.vel.z) > 3 ? { x: b.vel.x, y: 0, z: b.vel.z } : nose;
  return turned(norm(from), sy, sx);
}

/** One tick, before the car is stepped: the timer, a press, the start. True on the tick it goes off. */
export function dashTick(d: Dash, b: CarBody, cmd: DriveInput & { boost?: boolean }, T: Tuning, dt: number): boolean {
  const D = T.dash;
  d.t = Math.max(0, d.t - dt);
  d.after = Math.max(0, d.after - dt);
  d.find = Math.max(0, d.find - dt);
  const down = wheelsDown(b);
  const air = down === 0 && !b.bodyContact;
  if (d.t < 1e-6) d.charge = Math.min(1, d.charge + (dt / dashWait(T)) * (down ? 1 : D.airCharge));
  if (cmd.boost) [d.want, d.sx, d.sy] = [D.hold, cmd.steer, cmd.pitch];
  if (d.want <= 0) return false;
  d.want = Math.max(0, d.want - dt);
  // (a boost ramp's throw is the arena's own; on its roof a car rights itself first)
  const thrown = b.launchT > 0 || (b.boostT > 0 && b.launchV > 0);
  if (d.charge < 1 || thrown || (upOf(b.q).y < 0.3 && (down > 0 || b.bodyContact))) return false;
  const way = dashWay(b, air, d.sx, d.sy, T);
  const along = b.vel.x * way.x + b.vel.z * way.z;
  const gain = dashKick(T, air) * clamp((D.to - along) / (D.to - D.from), 0, 1) + Math.max(0, -along) * D.cancel;
  Object.assign(d, {
    charge: 0,
    want: 0,
    t: D.time,
    after: D.time + D.after,
    find: D.time + D.after + D.find,
    x: way.x,
    z: way.z,
    air,
  });
  d.push = gain / D.time;
  return true;
}

/** The car's tuning while it lasts: a sideways one slides. */
export function dashTune(d: Dash, b: CarBody, T: Tuning): Tuning {
  if (d.after <= 0 || d.air) return T;
  const nose = flat(fwdOf(b.q));
  const side = nose ? Math.abs(d.x * nose.z - d.z * nose.x) : 0;
  if (side < 0.2) return T;
  return { ...T, car: { ...T.car, grip: T.car.grip * (1 - (1 - T.dash.slip) * side) } };
}

/** stepCar() with the push in it. */
export function dashStep(d: Dash, b: CarBody, cmd: DriveInput, world: CollisionWorld, T: Tuning, h: number): void {
  const D = T.dash;
  if (d.after <= 0) return stepCar(b, cmd, world, T, h);
  if (d.t > 0) {
    const nose = flat(fwdOf(b.q));
    const ahead = nose ? d.x * nose.x + d.z * nose.z : 0;
    let way: V3 = { x: d.x, y: 0, z: d.z };
    const grounded = wheelsDown(b) >= 2;
    if (grounded) way = norm(flatten(way, upOf(b.q)));
    b.vel = addScaled(b.vel, way, d.push * h);
    // what the car brought along across it goes: all but the fall, and not when it only steps aside on the ground
    const rate = grounded ? (ahead > 0.7 ? D.clean : 0) : D.bend;
    const al = b.vel.x * d.x + b.vel.z * d.z;
    b.vel.x -= (b.vel.x - d.x * al) * rate * h;
    b.vel.z -= (b.vel.z - d.z * al) * rate * h;
    // (no brakes against it, no parking hold on the wheels; the gas with it)
    cmd = { ...cmd, brake: 0, handbrake: false, throttle: Math.max(cmd.throttle, ahead > 0.5 ? 1 : 0.15) };
  }
  if (d.air && wheelsDown(b) === 0 && !b.bodyContact) yaw(d, b, D);
  stepCar(b, cmd, world, T, h);
}

/** In the air: the nose comes round to the new way, and stops turning when the push is over. */
function yaw(d: Dash, b: CarBody, D: Tuning["dash"]): void {
  const nose = flat(fwdOf(b.q));
  let want = 0;
  if (d.t > 0 && nose) {
    // (+ left)
    const off = dm.atan2(d.x * nose.z - d.z * nose.x, d.x * nose.x + d.z * nose.z);
    if (Math.abs(off) < 2) want = clamp(off * 6, -D.yaw, D.yaw);
  }
  b.w = addScaled(b.w, UP, (want - dot(b.w, UP)) * D.yawGrip);
}

/** Dash or not, how much of its turn a homing shot has on this car: next to none, then more than its own, then its own. */
export const follows = (d: Dash | null, T: Tuning): number =>
  !d || d.find <= 0 ? 1 : d.after > 0 ? T.dash.homing : T.dash.refind;
