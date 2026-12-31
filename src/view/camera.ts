// Chase camera per player, fitted to Rush 2049's (docs/rush-reference.md "Camera"): a boom behind the car in polar
// form (yaw, elevation, length), each on a critically damped spring, around a pivot that follows the car's
// render-frame pose (src/view/poses.ts: no tick stepping) with only its height smoothed (bumps, landings). Rush keeps
// the boom behind the direction of travel, stretches it with speed and in the air swings it behind the 3D flight
// path without ever rolling; we do the same, with a softer pitch follow so wing glides keep the horizon readable.
// Collision: a cone of rays from the pivot to the camera (radius = the near plane's rectangle + a margin) shortens
// the boom; a wider "soft" cone starts pulling in early so the hard clamp rarely pops, and the boom lets out slowly.
// A boom that would end up short is lifted (and swung) toward a clearer line; under a roof the camera stays below
// it. Wrecked: a slow orbit pulled back and up round the wreck, then a flight to where the car comes back that ends in
// its chase position as it appears (src/view/respawnCam.ts); look-back is a clean cut. Per car, the
// boom scales with the car's size; per view, the field of view narrows so a very wide view (2 players stacked)
// doesn't fisheye. Shake, a kick along the force and a punch of the fov on top (src/app/feel.ts says when; MOTION how much).
import * as THREE from "three";
import type { CollisionWorld } from "../sim/collide.ts";
import type { Car } from "../sim/world.ts";
import type { Tuning } from "../sim/tuning.ts";
import type { Pose } from "./poses.ts";
import { rnd } from "./rand.ts";
import { arc, Route, settle, type CamShot, type Flight } from "./respawnCam.ts";
import { newCarBody } from "../sim/car.ts";
import { v3 } from "../sim/math.ts";
import { destQuat, type Dest } from "../sim/respawn.ts";

const TAU = Math.PI * 2;
const D2R = Math.PI / 180;
const angleDiff = (a: number, b: number) => {
  let d = (b - a) % TAU;
  if (d > Math.PI) d -= TAU;
  if (d < -Math.PI) d += TAU;
  return d;
};
const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

/** Critically damped spring (implicit: stable at any frame time). */
class Spring {
  v = 0;
  constructor(public x = 0) {}
  to(target: number, omega: number, dt: number): number {
    const f = 1 + 2 * dt * omega,
      oo = omega * omega,
      hoo = dt * oo,
      hhoo = dt * hoo,
      inv = 1 / (f + hhoo);
    const x = (f * this.x + dt * this.v + hhoo * target) * inv;
    this.v = (this.v + hoo * (target - this.x)) * inv;
    this.x = x;
    return x;
  }
  set(x: number): void {
    this.x = x;
    this.v = 0;
  }
}

/** The CAMERA SHAKE option: a share of all that shakes, kicks or punches a view (0: none). */
export const MOTION = { scale: 1 };
/** The kick's spring (rad/s, damping): out in 35 ms, still after a quarter of a second. How far it may go (m). */
const KICK_W = 26;
const KICK_Z = 0.6;
const KICK_MAX = 0.6;
/** Out wide round a wreck: how much further and higher, how fast it swings round at first
 * (rad/s), how much wider the lens (degrees), how fast (per s),
 * and how much longer it stays (s). */
const WIDE = { far: 0.1, high: 0.3, swing: 2.6, fov: 9, rate: 13, stay: 0.33 };

const UP = { x: 0, y: 1, z: 0 };
const DOWN = { x: 0, y: -1, z: 0 };

/** One wreck's trip to the respawn point. */
interface Trip {
  dest: Dest;
  /** The chase camera as it will be when the car appears. */
  end: CamShot;
  /** World time the camera leaves the wreck. */
  goAt: number;
  route: Route | null;
  /** The flight under way, and when it began. */
  path: Flight | null;
  from: number;
  /** No way to fly: when the fade to black began. */
  fadeAt: number | null;
}

export class ChaseCam {
  readonly cam: THREE.PerspectiveCamera;
  /** Black over the view (0..1): a respawn point there is no way to fly to. */
  fade = 0;
  /** How far along the flight to the respawn point is (0: not flying). */
  flying = 0;
  /** Nothing may fly higher (scenery over the arena that the collision world doesn't have). */
  ceil = Infinity;
  private trip: Trip | null = null;
  private ghost: ChaseCam | null = null;
  private was = new THREE.Vector3();
  shake = 0;
  /** Last frame's boom: its full length, the length it has, the clear length (tools/camaudit.ts). */
  readonly boomInfo = { full: 0, now: 0, clear: 0 };
  private seed = rnd() * 100;
  private init = false;
  private yaw = new Spring();
  private elev = new Spring();
  private len = new Spring();
  private pivotY = new Spring();
  private boom = new Spring();
  private lift = new Spring();
  private swing = new Spring();
  private fov = new Spring();
  private roof = new Spring(99);
  private orbit = 0;
  private vy = 0;
  private wasAir = false;
  private wasAlive = true;
  private wasLook = false;
  private last = new THREE.Vector3();
  private rawPose: Pose = { pos: new THREE.Vector3(), q: new THREE.Quaternion(), vel: new THREE.Vector3() };
  /** How far out it goes round the next wreck (0: the slow drift back, 1: at once and wide). */
  wide = 0;
  private kickX = new THREE.Vector3();
  private kickV = new THREE.Vector3();
  private punchTo = 0;
  private punchX = 0;
  private v1 = new THREE.Vector3();
  private v2 = new THREE.Vector3();
  private v3 = new THREE.Vector3();

  constructor(private T: Tuning) {
    this.cam = new THREE.PerspectiveCamera(T.camera.fov, 16 / 9, T.camera.near, 1400);
  }

  reset(): void {
    this.init = false;
    this.still();
    this.trip = null;
    this.fade = this.flying = 0;
  }

  /** The chase camera's first frame behind this car at `d`. */
  private arrival(car: Car, d: Dest, world: CollisionWorld): CamShot {
    const g = (this.ghost ??= new ChaseCam(this.T));
    g.cam.aspect = this.cam.aspect;
    g.reset();
    g.update({ ...car, alive: true, dest: null, body: newCarBody(car.T, d.pos, destQuat(d)) }, 1 / 60, false, world, 0);
    return g.shot();
  }

  private shot(): CamShot {
    const d = this.cam.getWorldDirection(new THREE.Vector3());
    const p = this.cam.position;
    return {
      pos: v3(p.x, p.y, p.z),
      yaw: Math.atan2(d.x, d.z),
      pitch: Math.asin(clamp(d.y, -1, 1)),
      fov: this.cam.fov,
    };
  }

  /** Wrecked, with a place to come back at: true once the camera has left the wreck (and is placed). */
  private fly(car: Car, dest: Dest, dt: number, world: CollisionWorld, time: number): boolean {
    const C = this.T.camera;
    const left = car.respawnAt - time;
    let t = this.trip;
    const plan = () => {
      const here = this.shot();
      const end = this.arrival(car, dest, world);
      // (an arc from here now: there will be one when it leaves, no need to look for a way round)
      const secs = Math.max(0.1, Math.min(left, C.flyMax));
      const over = arc(world, here, v3(), end, secs, C.flyRise, this.ceil);
      const reach = C.flyRoute * Math.max(0, left - C.flyHold);
      return { end, route: over ? null : new Route(world, here.pos, end.pos, reach, this.ceil) };
    };
    if (!t) {
      // (longer round a wreck shown wide: it is still coming apart)
      const stay = Math.min(C.flyHold + WIDE.stay * this.wide, left * (0.25 + 0.1 * this.wide));
      const goAt = time + Math.max(stay, left - C.flyMax);
      t = this.trip = { dest, ...plan(), goAt, path: null, from: 0, fadeAt: null };
    } else if (t.dest !== dest) {
      // another place at the last moment: turn to it from where the camera is, or cut there
      t.dest = dest;
      if (!t.path) Object.assign(t, plan());
      else {
        t.end = this.arrival(car, dest, world);
        const v = this.speed(dt);
        const turn = left > 0.35 ? arc(world, this.shot(), v, t.end, left, C.flyRise, this.ceil) : null;
        if (!turn) this.fade = 1;
        t.path = turn ?? settle(world, t.end);
        t.from = time;
      }
    }
    if (time < t.goAt) {
      t.route?.step(C.flyWork);
      return false;
    }
    if (!t.path && t.fadeAt === null) {
      const here = this.shot();
      t.end = this.arrival(car, dest, world);
      t.path =
        arc(world, here, this.speed(dt), t.end, Math.max(0.1, left), C.flyRise, this.ceil) ??
        t.route?.flight(here, t.end) ??
        null;
      if (t.path) t.from = time;
      else t.fadeAt = time;
    }
    if (!t.path) {
      const k = (time - t.fadeAt!) / C.flyFade;
      this.fade = clamp(k, 0, 1);
      if (k < 1 && left > 0.05) return false;
      t.path = settle(world, t.end);
      t.from = time;
    }
    const u = clamp((time - t.from) / Math.max(1e-3, car.respawnAt - t.from), 0, 1);
    this.flying = Math.max(1e-3, u);
    const s = t.path(u);
    this.was.copy(this.cam.position);
    const pos = this.cam.position.set(s.pos.x, s.pos.y, s.pos.z);
    this.still();
    const c = Math.cos(s.pitch);
    this.cam.up.set(0, 1, 0);
    this.cam.lookAt(pos.x + Math.sin(s.yaw) * c, pos.y + Math.sin(s.pitch), pos.z + Math.cos(s.yaw) * c);
    this.cam.fov = s.fov;
    this.cam.near = C.near;
    this.cam.updateProjectionMatrix();
    return true;
  }

  /** The camera's own velocity over the last frame (m/s). */
  private speed(dt: number) {
    const v = this.v1.subVectors(this.cam.position, this.was).divideScalar(Math.max(dt, 1e-3));
    if (v.length() > 120) v.set(0, 0, 0);
    return v3(v.x, v.y, v.z);
  }

  /** `pose`: the car's render-frame pose (Poses.at); without one the car's latest tick is used. */
  update(car: Car, dt: number, lookBack: boolean, world: CollisionWorld, time: number, pose?: Pose): void {
    const p = pose ?? this.raw(car);
    // (no place to look at: the view stays where it is)
    if (!Number.isFinite(p.pos.x + p.pos.y + p.pos.z + p.vel.x + p.vel.y + p.vel.z + p.q.x + p.q.y + p.q.z + p.q.w))
      return;
    this.place(car, dt, lookBack, world, time, p);
    if (this.sound) return;
    this.mend();
    this.place(car, dt, lookBack, world, time, p);
  }

  /** Its place, its way and its lens are numbers. */
  private get sound(): boolean {
    const { position: o, quaternion: q, fov } = this.cam;
    return Number.isFinite(o.x + o.y + o.z + q.x + q.y + q.z + q.w + fov);
  }

  /** Everything it remembers from frame to frame, forgotten: one number that is none would stay in it for good. */
  private mend(): void {
    this.reset();
    for (const s of [this.yaw, this.elev, this.len, this.pivotY, this.boom, this.lift, this.swing, this.fov]) s.set(0);
    this.roof.set(99);
    this.orbit = this.vy = this.wide = 0;
    this.cam.position.set(0, 0, 0);
    this.cam.quaternion.identity();
    this.cam.fov = this.T.camera.fov;
    this.was.set(0, 0, 0);
  }

  private place(car: Car, dt: number, lookBack: boolean, world: CollisionWorld, time: number, p: Pose): void {
    const C = this.T.camera;
    const b = car.body;
    const c = car.T.car;
    this.fade = Math.max(0, this.fade - dt / (C.flyFade * 1.6));
    if (car.alive || !car.dest) {
      this.trip = null;
      this.flying = 0;
    } else if (this.init && this.fly(car, car.dest, dt, world, time)) {
      this.wasAlive = false;
      this.wasLook = lookBack;
      this.last.copy(p.pos);
      return;
    }
    this.was.copy(this.cam.position);
    // car size: boom height / length / pivot scale with how tall and long the car is (monster truck vs formula car)
    const groundToCom = -c.wheelY + c.suspRest * 0.6 + c.wheelRadius * this.T.wheels.tyreScale;
    const roof = groundToCom + c.height * 0.75;
    const lenK = Math.sqrt(c.length / 4.4);
    const pivotUp = roof * C.pivotAt - groundToCom;
    const fwd = this.v1.set(0, 0, 1).applyQuaternion(p.q);
    const hv = Math.hypot(p.vel.x, p.vel.z);
    const fwdSpeed = p.vel.x * fwd.x + p.vel.z * fwd.z;
    const flat = Math.hypot(fwd.x, fwd.z);
    const air = b.airTime > 0.15;
    const alive = car.alive;
    // cuts: first frame, respawn, a teleport, look-back on / off
    const jumped = this.init && this.last.distanceToSquared(p.pos) > 36;
    const cut = !this.init || (alive && !this.wasAlive) || jumped || lookBack !== this.wasLook;
    this.wasAlive = alive;
    this.wasLook = lookBack;
    this.last.copy(p.pos);

    // where the boom points: behind the travel direction when moving forward (Rush), the nose when slow or reversing,
    // the flight path in the air (flips and spins don't turn the camera)
    const carYaw = flat > 0.2 ? Math.atan2(fwd.x, fwd.z) : this.yaw.x;
    const velYaw = Math.atan2(p.vel.x, p.vel.z);
    let want: number;
    if (!alive) want = this.yaw.x;
    else if (air) want = hv > 3 ? velYaw : this.yaw.x;
    else {
      const k = smooth(3, 10, fwdSpeed) * C.velBlend;
      want = carYaw + angleDiff(carYaw, velYaw) * k;
    }
    // elevation: the base angle, pitched behind the flight path in the air (a share of it, clamped)
    const baseH = Math.max(0.5, C.height + roof - 1.3 - roof * C.pivotAt);
    // a view narrower in height than 16:9's (2 players stacked) frames from further back so the car still fits
    const aspect = this.cam.aspect || 16 / 9;
    const fovBase = Math.max(
      C.minFov,
      Math.min(C.fov, (2 * Math.atan(Math.tan((C.maxHFov * D2R) / 2) / aspect)) / D2R),
    );
    const frameK = Math.pow(clamp(Math.tan((C.fov * D2R) / 2) / Math.tan((fovBase * D2R) / 2), 1, 1.8), C.wideBack);
    const baseLen = C.dist * lenK * frameK;
    const speed = p.vel.length();
    const stretch = Math.min(hv, C.stretchSpeed) * C.stretch;
    let wantLen = baseLen + stretch;
    let wantElev = Math.atan2(baseH, wantLen);
    if (air && speed > 4) {
      const vp = Math.asin(clamp(p.vel.y / speed, -1, 1));
      wantElev = clamp(wantElev - vp * C.airPitch, C.airElevMin * D2R, C.airElevMax * D2R);
    }
    if (!alive) {
      wantLen = C.deathDist * lenK * (1 + WIDE.far * this.wide);
      wantElev = Math.atan2(C.deathHeight * (1 + WIDE.high * this.wide), wantLen);
    }
    // under a roof: keep the boom low enough to stay under it (tunnels, under decks)
    const pivot = this.v2.set(p.pos.x, 0, p.pos.z);
    const pyTarget = p.pos.y + pivotUp;
    // the pivot height rides on the car's smoothed vertical speed (ramps and flight arcs: no lag) and a spring takes
    // out the rest (bumps, suspension, landings); it may hang up to maxHeightLag above the car (dropping off a deck)
    // but hardly below it (it would end up under the ramp the car is climbing)
    if (cut || !alive) {
      this.pivotY.set(pyTarget);
      this.vy = 0;
    } else {
      if (air) this.vy = p.vel.y;
      else if (this.wasAir) this.vy = 0;
      else this.vy += (p.vel.y - this.vy) * (1 - Math.exp(-C.vyLag * dt));
      this.pivotY.x += this.vy * dt;
    }
    this.wasAir = air;
    let py = this.pivotY.to(pyTarget, air ? C.airHeightLag : C.heightLag, dt);
    const lo = pyTarget - C.minHeightLag,
      hi = pyTarget + C.maxHeightLag;
    if (py < lo || py > hi) {
      py = clamp(py, lo, hi);
      this.pivotY.x = py;
    }
    pivot.y = py;
    const r = this.radius(C.near);
    const up = world.raycast(pivot, UP, 12, true);
    const roofClear = up ? up.t : 12;
    if (cut) this.roof.set(roofClear);
    const rc = roofClear < this.roof.x ? roofClear : this.roof.to(roofClear, 2, dt);
    this.roof.x = rc;
    if (rc < 11) {
      const maxH = Math.max(0.2, rc - r - 0.25);
      wantElev = Math.min(wantElev, Math.atan2(maxH, wantLen));
    }
    if (lookBack) want += Math.PI;

    if (cut) {
      this.yaw.set(want);
      this.elev.set(wantElev);
      this.len.set(wantLen);
      this.lift.set(0);
      this.swing.set(0);
      this.orbit = 0;
    } else {
      if (!alive) {
        // wrecked: ease into a slow orbit
        this.orbit = Math.min(1, this.orbit + dt);
        // (shown wide it swings round to the side: the wreck flies on ahead, behind its own fire)
        this.yaw.v = C.deathOrbit * this.orbit + WIDE.swing * this.wide * Math.exp(-3 * this.orbit);
        this.yaw.x += this.yaw.v * dt;
      } else this.yaw.to(this.yaw.x + angleDiff(this.yaw.x, want), air ? C.airYawLag : C.yawLag, dt);
      this.elev.to(wantElev, !alive ? 1.5 + (WIDE.rate - 1.5) * this.wide : C.elevLag, dt);
      this.len.to(wantLen, !alive ? 1.2 + (WIDE.rate - 1.2) * this.wide : C.lenLag, dt);
    }

    // collision: how far along the boom is clear (hard, exact radius) and a wider soft cone (start pulling early)
    const yawNow = this.yaw.x + this.swing.x;
    const el = this.elev.x + this.lift.x;
    const dir = this.v3.set(-Math.sin(yawNow) * Math.cos(el), Math.sin(el), -Math.cos(yawNow) * Math.cos(el));
    const L = this.len.x / Math.cos(this.elev.x);
    const hard = this.clearLen(world, pivot, dir, L, r);
    let soft = Math.min(hard, this.clearLen(world, pivot, dir, L, r + C.softPad));
    // (two players' wide views stand further back, and this hall is full of columns: what the boom is about to swing behind pulls it in already, or it popped there)
    const columns = !!world.pits?.length && aspect > 2.5 && alive && !cut;
    if (columns && Math.abs(this.yaw.v + this.swing.v) > 0.4) {
      const y = yawNow + clamp((this.yaw.v + this.swing.v) * 0.14, -0.7, 0.7);
      const d = new THREE.Vector3(-Math.sin(y) * Math.cos(el), Math.sin(el), -Math.cos(y) * Math.cos(el));
      soft = Math.min(soft, this.clearLen(world, pivot, d, L, r));
    }
    if (cut) this.boom.set(hard);
    else if (soft < this.boom.x) this.boom.to(soft, C.pullIn * (columns ? 1.7 : 1), dt);
    else this.boom.to(soft, alive ? C.letOut : Math.max(C.letOut, WIDE.rate * this.wide), dt);
    // the hard clamp only when the camera itself would touch geometry there (a pillar passing between the camera and
    // the car is pulled in on the spring: a few frames of occlusion beat a pop)
    if (this.boom.x > hard) {
      const at = this.v1.copy(pivot).addScaledVector(dir, this.boom.x);
      if (world.sphere(at, r).length) this.boom.set(hard);
    }
    this.boomInfo.full = L;
    this.boomInfo.now = this.boom.x;
    this.boomInfo.clear = hard;
    // a boom pulled in to under half: lift it (and swing it) toward a clearer line, back down when clear
    if (alive && !lookBack) {
      let liftT = 0,
        swingT = 0;
      if (soft < L * 0.8) {
        let best = hard;
        for (const [dl, ds] of [
          [0.25, 0],
          [0.5, 0],
          [0.9, 0],
          [0, 0.45],
          [0, -0.45],
          [0.3, 0.35],
          [0.3, -0.35],
        ]) {
          const e2 = this.elev.x + dl,
            y2 = this.yaw.x + ds;
          const d2 = new THREE.Vector3(-Math.sin(y2) * Math.cos(e2), Math.sin(e2), -Math.cos(y2) * Math.cos(e2));
          const l2 = this.clearLen(world, pivot, d2, L, r);
          if (l2 > best + 0.8) {
            best = l2;
            liftT = dl;
            swingT = ds;
          }
        }
      }
      this.lift.to(Math.min(liftT, Math.max(0, C.maxElev * D2R - this.elev.x)), C.liftLag, dt);
      this.swing.to(swingT, C.liftLag, dt);
    }
    const pos = this.cam.position.copy(pivot).addScaledVector(dir, Math.max(C.minBoom, this.boom.x));
    // a boom squeezed shorter than the car (backed into a wall, look-back nosed into one): rise over the roof so the
    // near plane isn't in the car, looking down past it
    const close = c.length * 0.5 + r + C.closeMargin;
    const horiz = this.boom.x * Math.cos(el);
    let k = 0;
    if (alive && horiz < close) {
      k = smooth(close, close * 0.45, horiz);
      const needH = roof * (1 - C.pivotAt) + r + 0.3;
      const room = world.raycast(pivot, UP, needH + r, true);
      const h = room ? Math.max(0, room.t - r) : needH;
      const back = Math.min(horiz, 1.2);
      const over = this.v1.set(pivot.x - Math.sin(yawNow) * back, pivot.y + h, pivot.z - Math.cos(yawNow) * back);
      if (over.y > pos.y) pos.lerp(over, k);
    }
    // above the floor under the camera (cast from just under any ceiling)
    const ceil = world.raycast(pos, UP, 2, true);
    const upT = ceil ? Math.max(0, ceil.t - r) : 2;
    const fl = world.raycast({ x: pos.x, y: pos.y + upT, z: pos.z }, DOWN, upT + r + 0.3);
    if (fl && fl.normal.y > 0.3) pos.y = Math.max(pos.y, fl.point.y + r + 0.1);
    // last resort: push the near plane's sphere out of whatever it still touches
    for (let k = 0; k < 4; k++) {
      const hits = world.sphere(pos, r);
      if (!hits.length) break;
      for (const h of hits) pos.addScaledVector(h.normal as THREE.Vector3, Math.min(0.3, h.depth + 0.01));
    }

    // look at the car (a little over its roof's height) and ahead along the boom
    // a shortened boom looks closer in (the car stays in frame)
    const ahead = alive ? C.lookAhead * (1 - k * 0.6) * clamp((this.boom.x / L - 0.2) / 0.6, 0, 1) : 0;
    const look = this.v1.set(
      p.pos.x + Math.sin(this.yaw.x) * ahead,
      pivot.y + (alive ? C.lookUp * (1 - k) : 0) - k * 0.5,
      p.pos.z + Math.cos(this.yaw.x) * ahead,
    );
    if (cut) this.still();
    if (alive) this.wide = 0;
    if (this.nudge(dt, pos, world, r)) look.addScaledVector(this.v2, 0.4);
    if (this.shake > 0.001) {
      const s = this.shake;
      const t = time * 40 + this.seed;
      pos.x += Math.sin(t * 1.3) * s * 0.35;
      pos.y += Math.sin(t * 1.7 + 1) * s * 0.3;
      pos.z += Math.cos(t * 1.1) * s * 0.35;
      this.shake *= Math.exp(-C.shakeDecay * dt);
    }
    this.cam.up.set(0, 1, 0);
    this.cam.lookAt(look);
    // field of view: per view shape (a wide view keeps the horizontal angle under maxHFov), a small speed kick
    const kick =
      C.fovKick * smooth(0.3, 1, speed / c.topSpeed / 0.68) +
      (b.boostT > 0 ? C.fovBoost : 0) +
      (alive ? 0 : WIDE.fov * this.wide);
    if (cut) this.fov.set(fovBase + kick);
    this.punchTo *= Math.exp(-6 * dt);
    this.punchX += (this.punchTo - this.punchX) * (1 - Math.exp(-28 * dt));
    const f =
      this.fov.to(fovBase + kick, C.fovLag + (alive ? 0 : 8 * this.wide), dt) + (this.punchX > 0.01 ? this.punchX : 0);
    if (Math.abs(this.cam.fov - f) > 0.01 || this.cam.near !== C.near) {
      this.cam.fov = f;
      this.cam.near = C.near;
      this.cam.updateProjectionMatrix();
    }
    this.init = true;
  }

  addShake(s: number): void {
    if (!this.flying) this.shake = Math.min(1.2, this.shake + s * MOTION.scale);
  }

  /** A push of about `m` metres along (x, y, z), and back. */
  kick(x: number, y: number, z: number, m: number): void {
    const l = Math.hypot(x, y, z);
    if (this.flying || l < 1e-3) return;
    const v = (m * MOTION.scale * KICK_W) / 0.55 / l;
    this.kickV.x += x * v;
    this.kickV.y += y * v;
    this.kickV.z += z * v;
    this.kickV.clampLength(0, (KICK_MAX * KICK_W) / 0.55);
  }

  /** The view opens by `deg` for a moment. */
  punch(deg: number): void {
    if (!this.flying) this.punchTo = Math.min(7, Math.max(this.punchTo, deg * MOTION.scale));
  }

  /** Nothing pushes the view any more. */
  still(): void {
    this.shake = this.punchTo = this.punchX = 0;
    this.kickX.set(0, 0, 0);
    this.kickV.set(0, 0, 0);
  }

  /** The kick, onto `pos` (kept out of walls); false when there is none. Leaves it in v2. */
  private nudge(dt: number, pos: THREE.Vector3, world: CollisionWorld, r: number): boolean {
    const n = Math.ceil(dt * 240);
    for (let i = 0, h = dt / n; i < n; i++) {
      this.kickV.addScaledVector(this.kickX, -KICK_W * KICK_W * h).multiplyScalar(Math.exp(-2 * KICK_Z * KICK_W * h));
      this.kickX.addScaledVector(this.kickV, h);
    }
    const o = this.v2.copy(this.kickX);
    const l = o.length();
    if (l < 0.002) return false;
    const hit = world.raycast(pos, this.v3.copy(o).divideScalar(l), l + r, true);
    if (hit) o.multiplyScalar(Math.max(0, hit.t - r) / l);
    pos.add(o);
    return true;
  }

  /** Radius of a sphere round the camera that holds its near plane's rectangle, plus a margin. */
  private radius(near: number): number {
    const t = Math.tan((this.cam.fov * D2R) / 2);
    const a = this.cam.aspect || 16 / 9;
    return near * Math.sqrt(1 + t * t * (1 + a * a)) + this.T.camera.pad;
  }

  /** Clear length along `dir` from `o` for a sphere of radius r: a centre ray and four rays to the rim at the end. */
  private clearLen(world: CollisionWorld, o: THREE.Vector3, dir: THREE.Vector3, L: number, r: number): number {
    let best = L;
    const centre = world.raycast(o, dir, L + r, true);
    if (centre) best = Math.min(best, centre.t - r);
    const side = new THREE.Vector3(dir.z, 0, -dir.x).normalize();
    const upv = new THREE.Vector3().crossVectors(dir, side).normalize();
    const end = new THREE.Vector3();
    const d = new THREE.Vector3();
    for (const [sx, sy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      end
        .copy(o)
        .addScaledVector(dir, L)
        .addScaledVector(side, sx * r)
        .addScaledVector(upv, sy * r);
      d.subVectors(end, o);
      const dl = d.length();
      d.multiplyScalar(1 / dl);
      const h = world.raycast(o, d, dl, true);
      if (h) best = Math.min(best, (h.t / dl) * L - r * 0.25);
    }
    return Math.max(0, best);
  }

  private raw(car: Car): Pose {
    const b = car.body;
    const p = this.rawPose;
    p.pos.set(b.pos.x, b.pos.y, b.pos.z);
    p.q.set(b.q.x, b.q.y, b.q.z, b.q.w);
    p.vel.set(b.vel.x, b.vel.y, b.vel.z);
    return p;
  }
}
