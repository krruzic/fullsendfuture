// Photo mode's camera (src/app/photo.ts): flown freely, or round a car. A small ball that slides along the arena's walls
// and round the cars, never through them, inside the arena's own fence and roof and no further than `reach` from where it
// started. No DOM, no renderer: the tests fly it.
import * as THREE from "three";
import type { World } from "../sim/world.ts";
import type { Contact } from "../sim/collide.ts";

/** Room it keeps to a wall (m): more than its near plane's corner is away. */
const BALL = 0.25;
/** Half a car (m), with a little air. */
const CAR = { x: 1.12, y: 0.75, z: 2.3 };
export const FOV = { min: 12, max: 110 };
const PITCH = 1.54;
const TAU = Math.PI * 2;
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

/** One frame's wish: metres right / up / ahead, radians left / up / round. */
export interface Fly {
  right: number;
  up: number;
  ahead: number;
  yaw: number;
  pitch: number;
  roll: number;
}

export interface CarAt {
  pos: THREE.Vector3;
  q: THREE.Quaternion;
}

export class PhotoCam {
  readonly pos = new THREE.Vector3();
  yaw = 0;
  pitch = 0;
  roll = 0;
  fov = 50;
  /** Round this car (null: free). */
  round: number | null = null;
  dist = 7;
  /** How far over the car's middle it looks. */
  rise = 0.5;
  private from = new THREE.Vector3();
  private v = new THREE.Vector3();
  private d = new THREE.Vector3();
  private r = new THREE.Vector3();
  private q = new THREE.Quaternion();
  private e = new THREE.Euler(0, 0, 0, "YXZ");
  private hits: Contact[] = [];
  private half: { hx: number; hz: number } | { r: number };
  private low: number;

  constructor(
    private world: World,
    private cars: () => readonly CarAt[],
    /** How far from its start it may go (m). */
    readonly reach: number,
    /** The roof the collision world does not have. */
    private ceil = Infinity,
  ) {
    const A = world.spec.arena;
    this.half = world.fence ?? { hx: A.size / 2, hz: A.size / 2 };
    const ys = A.spawns.map((s) => s.p[1]);
    this.low = Math.min(...ys) - 30;
    this.ceil = Math.min(ceil, Math.max(...ys) + 45);
  }

  /** Stands where another camera does. */
  take(cam: THREE.PerspectiveCamera): void {
    this.e.setFromQuaternion(cam.quaternion, "YXZ");
    this.pos.copy(cam.position);
    this.yaw = this.e.y;
    this.pitch = clamp(this.e.x, -PITCH, PITCH);
    this.roll = 0;
    this.fov = clamp(cam.fov, FOV.min, FOV.max);
    this.round = null;
    this.from.copy(cam.position);
  }

  get quaternion(): THREE.Quaternion {
    return this.q.setFromEuler(this.e.set(this.pitch, this.yaw, this.roll, "YXZ"));
  }

  /** The way it looks. */
  ahead(out = new THREE.Vector3()): THREE.Vector3 {
    const c = Math.cos(this.pitch);
    return out.set(-Math.sin(this.yaw) * c, Math.sin(this.pitch), -Math.cos(this.yaw) * c);
  }

  /** Round car i from where it is; null: free again, on the spot. */
  orbit(i: number | null): void {
    this.round = i;
    const c = i === null ? null : this.cars()[i];
    if (!c) return void (this.round = null);
    this.rise = 0.5;
    this.v.copy(c.pos).setY(c.pos.y + this.rise);
    this.d.copy(this.v).sub(this.pos);
    const far = this.d.length();
    // (another car across the arena: come to it, from the side the camera looked from)
    if (far > 0.5 && far < 30) {
      this.yaw = Math.atan2(-this.d.x, -this.d.z);
      this.pitch = clamp(Math.asin(this.d.y / far), -PITCH, PITCH);
    }
    this.dist = clamp(far, 2.6, 9);
    this.place(c.pos);
  }

  /** The cars it may go round: those within its reach. */
  near(i: number): boolean {
    const c = this.cars()[i];
    return !!c && c.pos.distanceTo(this.from) < this.reach;
  }

  fly(f: Fly): void {
    this.yaw = (this.yaw + f.yaw) % TAU;
    this.pitch = clamp(this.pitch + f.pitch, -PITCH, PITCH);
    this.roll = clamp(this.roll + f.roll, -Math.PI / 2, Math.PI / 2);
    const c = this.round === null ? null : this.cars()[this.round];
    if (c) {
      this.yaw -= f.right / Math.max(3, this.dist);
      this.dist = clamp(this.dist - f.ahead, 1.6, 40);
      this.rise = clamp(this.rise + f.up, -0.6, 4);
      this.place(c.pos);
      return;
    }
    this.r.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    const go = this.ahead(this.d).multiplyScalar(f.ahead).addScaledVector(this.r, f.right);
    go.y += f.up;
    this.go(go);
  }

  /** On its circle, in front of whatever stands between it and the car. */
  private place(at: THREE.Vector3): void {
    const eye = this.v.copy(at);
    eye.y += this.rise;
    const over = this.world.arena.world.raycast(at, { x: 0, y: 1, z: 0 }, Math.max(0.01, this.rise + BALL));
    if (over) eye.y = Math.min(eye.y, over.point.y - BALL);
    const back = this.ahead(this.d).negate();
    const hit = this.world.arena.world.raycast(eye, back, this.dist + BALL, true);
    const far = hit ? Math.max(0.6, hit.t - BALL * 1.4) : this.dist;
    this.pos.copy(eye).addScaledVector(back, far);
    this.keep();
  }

  private go(by: THREE.Vector3): void {
    const n = Math.min(80, Math.max(1, Math.ceil(by.length() / (BALL * 0.6))));
    by.divideScalar(n);
    const was = new THREE.Vector3();
    for (let k = 0; k < n; k++) {
      was.copy(this.pos);
      this.pos.add(by);
      this.keep();
      // (a face seen from behind does not push: never through one either)
      const step = this.d.copy(this.pos).sub(was),
        l = step.length();
      if (l > 1e-5 && this.world.arena.world.raycast(was, step.divideScalar(l), l + 0.05, true)) this.pos.copy(was);
    }
  }

  /** Out of walls and cars, inside the fence, the roof and its reach. */
  private keep(): void {
    const p = this.pos,
      W = this.world.arena.world;
    for (const c of this.cars()) this.clearOf(c);
    for (let k = 0; k < 3; k++) {
      this.hits.length = 0;
      W.sphere(p, BALL, this.hits);
      if (!this.hits.length) break;
      let most = this.hits[0];
      for (const h of this.hits) if (h.depth > most.depth) most = h;
      p.x += most.normal.x * most.depth;
      p.y += most.normal.y * most.depth;
      p.z += most.normal.z * most.depth;
    }
    const F = this.half;
    if ("r" in F) {
      const d = Math.hypot(p.x, p.z),
        r = F.r - 0.4;
      if (d > r) ((p.x *= r / d), (p.z *= r / d));
    } else ((p.x = clamp(p.x, 0.4 - F.hx, F.hx - 0.4)), (p.z = clamp(p.z, 0.4 - F.hz, F.hz - 0.4)));
    p.y = clamp(p.y, this.low, this.ceil);
    const off = this.r.copy(p).sub(this.from),
      l = off.length();
    if (l > this.reach) p.copy(this.from).addScaledVector(off, this.reach / l);
    this.r.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
  }

  private clearOf(c: CarAt): void {
    const l = this.r.copy(this.pos).sub(c.pos),
      inv = this.q.copy(c.q).invert();
    if (l.lengthSq() > 9) return;
    l.applyQuaternion(inv);
    const dx = CAR.x - Math.abs(l.x),
      dy = CAR.y - Math.abs(l.y),
      dz = CAR.z - Math.abs(l.z);
    if (dx <= 0 || dy <= 0 || dz <= 0) return;
    if (dy <= dx && dy <= dz) l.y += Math.sign(l.y || 1) * dy;
    else if (dx <= dz) l.x += Math.sign(l.x || 1) * dx;
    else l.z += Math.sign(l.z || 1) * dz;
    this.pos.copy(l.applyQuaternion(c.q)).add(c.pos);
  }
}
