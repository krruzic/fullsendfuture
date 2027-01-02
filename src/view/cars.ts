// Car views: each car is a body (src/view/carModels.ts: Tripo mesh, 3 paint zones, livery) and four separate wheels
// placed on the sim's struts every frame (compression, steer, spin, the tyre radius incl. the big-tyres cheat).
// Wheels are their own objects: a wheel the sim knocks off (wheels.lost) flies away as debris, and when a car blows
// up its four wheels are flung and the burnt hulk tumbles until the respawn. Wings slide out of the flanks and swing open (src/view/carWings.ts); a blob
// shadow; with teams on, an underglow in the team's colour (src/view/underglow.ts); the held weapon on the roof
// (src/view/weapons.ts), flung with the wheels when the car blows up. An invisible car is hidden from everyone else's
// views and a ghost in its driver's (setViewer, src/view/ghost.ts).
import * as THREE from "three";
import type { Car, World } from "../sim/world.ts";
import type { Tuning } from "../sim/tuning.ts";
import { carDef, tyreRadius } from "../sim/cars.ts";
import {
  Arms,
  loadCarModels as loadBodies,
  makeBody,
  PALETTE,
  leafOn,
  rimCell,
  rimsOf,
  zonesOf,
  type Paint,
} from "./carModels.ts";
import { loadWeaponModels, RoofWeapon } from "./weapons.ts";
import { makeWings, poseWings, wingMatrix } from "./carWings.ts";
import { fitEllipsoid, hull, pushPoints, type Fit } from "./shieldFit.ts";
import { wheelSpin } from "./tyres.ts";
import { WheelBatches, type WheelPart } from "./wheelBatch.ts";
import type { Pose } from "./poses.ts";
import { CarLamps, type LampHour } from "./carLamps.ts";
import { rnd } from "./rand.ts";
import { loadSpecial, skinOf, type SpecialLights } from "./specials.ts";
import { footprint, Underglow } from "./underglow.ts";
import { GHOST, type Ghost } from "./ghost.ts";
import { RENDER } from "./renderer.ts";
import { GFX } from "./gfx/settings.ts";

/** Car bodies, wheels and the roof weapons; `specials`: the special skins worn (src/view/specials.ts). */
export async function loadCarModels(ids?: readonly string[], specials: readonly string[] = []): Promise<void> {
  await Promise.all([
    loadBodies(undefined, ids),
    loadWeaponModels(),
    // (one that does not come leaves its car in the skin's plain colours)
    ...specials.map((id) => loadSpecial(id).catch(() => null)),
  ]);
}

interface WheelView {
  /** Where the wheel is, on its strut in the car's frame or flying in the world (drawn with all the others:
   * src/view/wheelBatch.ts). */
  mesh: THREE.Object3D;
  front: boolean;
  left: boolean;
  /** Flying off (debris) since this time; null = on the car. */
  off: Flying | null;
}

interface Flying {
  vel: THREE.Vector3;
  rot: THREE.Vector3;
  life: number;
  r: number;
}

export interface CarView {
  root: THREE.Group;
  body: THREE.Mesh;
  wheels: WheelView[];
  wings: THREE.Mesh[];
  shadow: THREE.Mesh;
  shadowOn: boolean;
  /** The contact shadow's strength: under the solid car, and under its own driver's ghost (which has no live one). */
  shadowK: [number, number];
  /** Teams only. */
  under: Underglow | null;
  /** How see-through its driver sees it (0..1): the invisibility, eased in and out. */
  ghost: number;
  lamps: CarLamps;
  alive: boolean;
  /** Burnt hulk after an explosion (view-only physics). */
  hulk: Flying | null;
  weapon: RoofWeapon;
  /** Exposed-wheel suspension arms (open-wheelers), or null. */
  arms: Arms | null;
  /** The wheels' tread blur and normal strength. */
  spin: { blur: number; k: number };
  /** The weapon flying off the wreck. */
  weaponOff: Flying | null;
  /** A special skin's working lamps, or null. */
  lights: SpecialLights | null;
  /** The special skin's id, or null, and the car's colours: what its wreck leaves (src/view/fx/litter.ts). */
  skin: string | null;
  zones: THREE.Color[];
}

/** The contact shadow: the car's plan (a soft-edged rounded box), dark under the sills, a faint wide penumbra. */
const shadowTex = (() => {
  const W = 64,
    H = 128;
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const g = c.getContext("2d")!;
  const im = g.createImageData(W, H);
  const ss = (a: number, b: number, x: number) => THREE.MathUtils.smoothstep(x, a, b);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      // metres from the middle of a 4.4 x 8 plane; the car about 2 x 4.4
      const px = Math.abs(((x + 0.5) / W - 0.5) * 4.4) - 0.8,
        py = Math.abs(((y + 0.5) / H - 0.5) * 8) - 1.95;
      const d = Math.hypot(Math.max(px, 0), Math.max(py, 0)) + Math.min(Math.max(px, py), 0);
      im.data[(y * W + x) * 4 + 3] = 255 * (0.62 * (1 - ss(0.1, 0.85, d)) + 0.2 * (1 - ss(0.3, 1.4, d)));
    }
  g.putImageData(im, 0, 0);
  return new THREE.CanvasTexture(c);
})();

const X = new THREE.Vector3(1, 0, 0),
  Y = new THREE.Vector3(0, 1, 0);
const HALF = new THREE.Quaternion().setFromAxisAngle(Y, Math.PI);
const turn = new THREE.Quaternion();
const rand = (a: number, b: number) => a + rnd() * (b - a);
/** Seconds a car takes to turn into its driver's ghost, and back. */
const FADE = 0.3;

export class CarViews {
  views: CarView[] = [];
  readonly root = new THREE.Group();
  /** Wheels flying loose in the world. */
  private loose: { w: WheelView; f: Flying }[] = [];
  /** Set before each sync (src/app/game.ts). */
  private now: LampHour = { unit: 1, lamps: 1 };
  private dark: LampHour | null = null;
  get hour(): LampHour {
    return this.now;
  }
  set hour(h: LampHour) {
    this.now = h;
    this.dark = null;
  }
  /** Four a car, in the cars' order. */
  readonly wheelParts: WheelPart[] = [];

  constructor(
    private world: World,
    private T: Tuning,
    paints: Paint[],
  ) {
    world.cars.forEach((car, i) => this.views.push(this.make(car, paints[i % paints.length])));
    RoofWeapon.shareCowls(this.views.map((v) => v.weapon));
    const wheels = new WheelBatches(this.wheelParts);
    wheels.root.userData.wheels = true;
    this.root.add(wheels.root);
    this.root.userData.beforeView = (cam: THREE.Camera, i: number) => wheels.beforeView(cam, i);
  }

  private make(car: Car, paint: Paint): CarView {
    const root = new THREE.Group();
    const body = makeBody(car.model, paint);
    root.add(body);
    const bu = (body.material as THREE.Material).userData.u;
    body.userData.stepped = true;
    const zones = zonesOf(car.model, paint);
    const weapon = new RoofWeapon(
      car.model,
      new THREE.Color(PALETTE[zones[0]] ?? zones[0]),
      new THREE.Color(RENDER.playerColors[car.team % RENDER.playerColors.length]),
      bu,
    );
    root.add(weapon.root);
    weapon.seat(body);
    const rims = rimsOf(car.model, paint.livery, paint.rim).map(rimCell);
    const wheelsSpin = { blur: 0, k: 1 };
    const wheels: WheelView[] = car.body.wheels.map((sw, k) => {
      const mesh = new THREE.Object3D();
      this.wheelParts.push({
        o: mesh,
        tyre: car.parts?.tyres ?? "stock",
        ...rims[k],
        spin: wheelsSpin,
        local: bu.uLocal.value,
        rim: bu.uRim.value,
        ooze: 0,
      });
      root.add(mesh);
      return { mesh, front: sw.front, left: sw.left, off: null };
    });
    const arms = Arms.for(car.model);
    if (arms) root.add(arms.mesh);
    const wings = makeWings(
      zones.map((z) => new THREE.Color(PALETTE[z] ?? z)),
      bu,
      leafOn(car.model, paint.livery),
    );
    root.add(...wings);
    const shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(4.4, 8),
      new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false }),
    );
    shadow.rotation.x = -Math.PI / 2;
    shadow.renderOrder = 1;
    this.root.add(root, shadow);
    const lamps = new CarLamps(car.model, skinOf(car.model, paint.livery), bu.uLensK, car.id);
    body.add(lamps.lamps);
    shadow.add(lamps.pool);
    const under = this.T.rules.teams
      ? new Underglow(
          RENDER.playerColors[car.team % RENDER.playerColors.length],
          footprint(car.model, car.T, { min: bu.uBoxMin.value, max: bu.uBoxMax.value }),
        )
      : null;
    if (under) this.root.add(under.mesh);
    return {
      root,
      body,
      wheels,
      wings,
      shadow,
      shadowOn: false,
      shadowK: [0, 0],
      under,
      ghost: 0,
      lamps,
      alive: true,
      hulk: null,
      weapon,
      arms,
      spin: wheelsSpin,
      weaponOff: null,
      lights: (body.userData.lights as SpecialLights | undefined) ?? null,
      skin: skinOf(car.model, paint.livery),
      zones: zones.map((z) => new THREE.Color(PALETTE[z] ?? z)),
    };
  }

  /** Car i's local light (baked light where it is, and the way toward it) and rim light. */
  setLight(i: number, local: THREE.Color, rim: THREE.Color, toward: THREE.Vector3): void {
    const u = (this.views[i].body.material as THREE.Material).userData.u;
    u.uLocal.value.copy(local);
    u.uRim.value.copy(rim);
    u.uToward.value.copy(toward);
  }

  /** Wheel size on a car: radius (physics, with the cheat) and tyre width. */
  private wheelSize(car: Car, front: boolean): [number, number] {
    const r = tyreRadius(car.T, front);
    return [r, r * (carDef(car.model)?.tyreWidth ?? 0.72) * (front ? 1 : 1.08)];
  }

  /** Detach a wheel from its car as flying debris (world space), pushed away from `from`. */
  private fling(v: CarView, w: WheelView, from: THREE.Vector3, power: number, r: number): void {
    const p = new THREE.Vector3(),
      q = new THREE.Quaternion(),
      s = new THREE.Vector3();
    w.mesh.updateWorldMatrix(true, false);
    w.mesh.matrixWorld.decompose(p, q, s);
    this.root.add(w.mesh);
    w.mesh.position.copy(p);
    w.mesh.quaternion.copy(q);
    w.mesh.scale.copy(s);
    const away = p.clone().sub(from).setY(0);
    if (away.lengthSq() < 1e-4) away.set(rand(-1, 1), 0, rand(-1, 1));
    away.normalize().multiplyScalar(power * rand(0.6, 1.1));
    const car = this.world.cars[this.views.indexOf(v)];
    const bv = car.body.vel;
    const f: Flying = {
      vel: new THREE.Vector3(bv.x * 0.7 + away.x, Math.max(0, bv.y) + power * rand(0.7, 1.2), bv.z * 0.7 + away.z),
      rot: new THREE.Vector3(rand(-14, 14), rand(-6, 6), rand(-10, 10)),
      life: 6,
      r,
    };
    w.off = f;
    this.loose.push({ w, f });
  }

  /** Put a flung / knocked-off wheel back on its strut (sync poses it there). */
  private reattach(v: CarView, w: WheelView): void {
    if (!w.off) return;
    this.loose = this.loose.filter((l) => l.w !== w);
    w.off = null;
    w.mesh.visible = true;
    v.root.add(w.mesh);
  }

  /** `poses`: the cars' render-frame poses (src/view/poses.ts); without them each car's latest tick. */
  sync(world: World, time: number, dt = 1 / 60, poses?: Pose[]): void {
    world.cars.forEach((car, i) => {
      const v = this.views[i];
      const b = car.body;
      const c = car.T.car;
      // death: fling the wheels, the hulk hops and tumbles; respawn: all back together
      if (v.alive && !car.alive) {
        const at = v.root.position.clone();
        for (const w of v.wheels) if (!w.off) this.fling(v, w, at, rand(9, 14), this.wheelSize(car, w.front)[0]);
        v.hulk = {
          vel: new THREE.Vector3(b.vel.x * 0.5, 7 + rnd() * 3, b.vel.z * 0.5),
          rot: new THREE.Vector3(rand(-3, 3), rand(-2, 2), rand(-4, 4)),
          life: 0,
          r: 0.6,
        };
        (v.body.material as THREE.Material).userData.u.uBurn.value = 0.6;
        this.flingWeapon(v, b.vel);
      }
      if (!v.alive && car.alive) {
        v.hulk = null;
        (v.body.material as THREE.Material).userData.u.uBurn.value = 0;
        for (const w of v.wheels) this.reattach(v, w);
        v.weaponOff = null;
        v.root.add(v.weapon.root);
        v.weapon.reset();
      }
      v.alive = car.alive;
      const fx = 2 * (b.q.x * b.q.z + b.q.w * b.q.y),
        fy = 2 * (b.q.y * b.q.z - b.q.w * b.q.x),
        fz = 1 - 2 * (b.q.x * b.q.x + b.q.y * b.q.y);
      const ahead = b.vel.x * fx + b.vel.y * fy + b.vel.z * fz;
      v.lamps.update(
        car.alive,
        ahead,
        b.reversing && ahead < 0.5,
        time,
        dt,
        b.pos.y < (this.hour.under ?? -1e4) ? (this.dark ??= { ...this.hour, lamps: 1 }) : this.hour,
      );
      v.lights?.follow(v.lamps.level);
      v.lights?.update(dt, this.alarm(world, car), car.alive);
      if (!car.alive) {
        v.shadow.visible = v.shadowOn = false;
        v.ghost = 0;
        v.wings.forEach((m) => (m.visible = false));
        if (v.hulk) this.tumble(v.root, v.hulk, dt, 0.7);
        if (v.weaponOff) this.tumble(v.weapon.root, v.weaponOff, dt, 0.3);
        return;
      }
      v.root.visible = true;
      const pose = poses?.[i];
      if (pose) {
        v.root.position.copy(pose.pos);
        v.root.quaternion.copy(pose.q);
      } else {
        v.root.position.set(b.pos.x, b.pos.y, b.pos.z);
        v.root.quaternion.set(b.q.x, b.q.y, b.q.z, b.q.w);
      }
      const spread = (this.T.wheels.tyreScale - 1) * 0.5;
      let fastest = 0;
      v.wheels.forEach((w, k) => {
        const sw = b.wheels[k];
        if (sw.lost && !w.off) {
          const p = v.root.localToWorld(new THREE.Vector3(0, 0, 0));
          this.fling(v, w, p, 5, this.wheelSize(car, w.front)[0]);
        } else if (!sw.lost && w.off) this.reattach(v, w);
        const [r, width] = this.wheelSize(car, w.front);
        const len = sw.contact ? c.suspRest - sw.comp : c.suspRest;
        const x = sw.hp.x + Math.sign(sw.hp.x) * width * spread;
        v.arms?.pose(k, w.front, x, c.wheelY - len, sw.hp.z, width, r);
        if (!sw.lost) fastest = Math.max(fastest, Math.hypot(b.vel.x, b.vel.y, b.vel.z) / r);
        if (w.off) return;
        w.mesh.position.set(x, c.wheelY - len, sw.hp.z);
        // steered about Y, spun about X, the right side's wheels turned round
        w.mesh.quaternion.setFromAxisAngle(Y, w.front ? b.steer : 0).multiply(turn.setFromAxisAngle(X, sw.spin));
        if (!w.left) w.mesh.quaternion.multiply(HALF);
        w.mesh.scale.set(width, r, r);
      });
      wheelSpin(fastest, 1 / 60, v.spin);
      poseWings(car.model, v.wings, b.wingsOpen);
      v.weapon.update(car, time, dt);
      const gone = world.time < car.invisUntil ? 1 : 0;
      v.ghost += THREE.MathUtils.clamp(gone - v.ghost, -dt / FADE, dt / FADE);
      // blob shadow on whatever is under the car
      const at = v.root.position;
      const hit = world.arena.world.raycast(at, { x: 0, y: -1, z: 0 }, 40);
      if (hit) {
        const h = at.y - hit.point.y;
        v.shadow.visible = true;
        v.shadow.position.set(hit.point.x, hit.point.y + 0.04, hit.point.z);
        const yaw = Math.atan2(2 * (b.q.w * b.q.y + b.q.x * b.q.z), 1 - 2 * (b.q.y * b.q.y + b.q.x * b.q.x));
        v.shadow.rotation.set(-Math.PI / 2, 0, yaw);
        const alone = Math.max(0, 1 - h / 18) * (1 - 0.55 * THREE.MathUtils.smoothstep(h, 0.8, 4));
        // (with live shadows only the dark under the sills is left to it, gone as soon as the car leaves the ground)
        const k = GFX.shadows ? (GFX.ao ? 0.35 : 0.55) * (1 - THREE.MathUtils.smoothstep(h, 0.7, 2.2)) : alone;
        v.shadowK = [k, alone * GHOST];
        v.under?.lay(world.arena.world, hit, h, yaw);
        v.shadow.scale.setScalar(1 + Math.max(0, h - 0.6) * 0.05);
      } else v.shadow.visible = false;
      v.shadowOn = v.shadow.visible;
    });
    for (const l of this.loose) {
      l.f.life -= dt;
      this.tumble(l.w.mesh, l.f, dt, l.f.r);
      l.w.mesh.visible = l.f.life > 0;
    }
  }

  /** How fast a special's beacons flash: at a walk when parked, faster with a rival close ahead or while firing. */
  private alarm(world: World, car: Car): number {
    const { pos, vel, q } = car.body;
    if (car.nextFire > world.time) return 2.6;
    const fx = 2 * (q.x * q.z + q.w * q.y),
      fz = 1 - 2 * (q.x * q.x + q.y * q.y);
    for (const o of world.cars) {
      if (o === car || !o.alive || o.team === car.team) continue;
      const dx = o.body.pos.x - pos.x,
        dz = o.body.pos.z - pos.z,
        d = Math.hypot(dx, dz);
      if (d < 45 && dx * fx + dz * fz > 0.85 * d) return 2.6;
    }
    return Math.hypot(vel.x, vel.z) > 2 ? 1.5 : 0.7;
  }

  /** The roof weapon tears off the wreck: thrown up and spinning, burnt. */
  private flingWeapon(v: CarView, bv: { x: number; y: number; z: number }): void {
    const o = v.weapon.root;
    if (!o.visible) return;
    const p = new THREE.Vector3(),
      q = new THREE.Quaternion(),
      s = new THREE.Vector3();
    o.updateWorldMatrix(true, false);
    o.matrixWorld.decompose(p, q, s);
    this.root.add(o);
    o.position.copy(p);
    o.quaternion.copy(q);
    o.scale.copy(s);
    v.weapon.burn(0.7);
    v.weaponOff = {
      vel: new THREE.Vector3(bv.x * 0.6 + rand(-4, 4), 11 + rand(0, 5), bv.z * 0.6 + rand(-4, 4)),
      rot: new THREE.Vector3(rand(-9, 9), rand(-5, 5), rand(-9, 9)),
      life: 0,
      r: 0.3,
    };
  }

  /** View-only debris physics: gravity, bounces on the arena floor, spin dying down. */
  private tumble(o: THREE.Object3D, f: Flying, dt: number, r: number): void {
    // (a frame with no time in it: a bounce would still flip and damp the speed)
    if (dt <= 0) return;
    const g = this.T.sim.gravity;
    f.vel.y -= g * dt;
    o.position.addScaledVector(f.vel, dt);
    const e = new THREE.Euler(f.rot.x * dt, f.rot.y * dt, f.rot.z * dt);
    o.quaternion.multiply(new THREE.Quaternion().setFromEuler(e));
    const hit = this.world.arena.world.raycast(
      { x: o.position.x, y: o.position.y + 2, z: o.position.z },
      { x: 0, y: -1, z: 0 },
      2 + r,
    );
    if (hit && f.vel.y < 0 && o.position.y - r < hit.point.y) {
      o.position.y = hit.point.y + r;
      f.vel.y *= -0.38;
      f.vel.x *= 0.75;
      f.vel.z *= 0.75;
      f.rot.multiplyScalar(0.7);
    }
  }

  /** Each car's weapon on it, before the first frame (Renderer.rehearse). */
  ready(): void {
    this.views.forEach((v, i) => v.weapon.update(this.world.cars[i], this.world.time, 0));
  }

  /** What a car's shield and weapons need the first time they show: each kind's model, and the bubble round car `i` with
   * it (10 ms and more in one frame on a slow machine). */
  makeReady(i: number, kinds: readonly string[]): void {
    for (const k of kinds) {
      this.views[i].weapon.build(k);
      this.fitOf(i, k, false);
    }
  }

  private hulls = new Map<string, number[]>();
  private fits = new Map<string, Fit>();
  /** The shield bubble round car i as it is now: its body, wheels and weapon, and its wings when they are out. */
  shieldFit(i: number, wings: number): Fit {
    return this.fitOf(i, this.views[i].weapon.kind, wings > 0.02);
  }

  private fitOf(i: number, kind: string, out: boolean): Fit {
    const v = this.views[i],
      car = this.world.cars[i],
      size = car.T.car.size;
    const key = `${i} ${kind} ${out}`;
    let fit = this.fits.get(key);
    if (fit) return fit;
    const part = (name: string, fill: (p: number[]) => void): number[] => {
      let h = this.hulls.get(name);
      if (!h) {
        const p: number[] = [];
        fill(p);
        this.hulls.set(name, (h = p.length ? hull(p) : p));
      }
      return h;
    };
    const P = [
      ...part(`${i} body`, (p) => {
        // (with what a special skin puts on the roof)
        const add = (o: THREE.Object3D, m: THREE.Matrix4): void => {
          const mesh = o as THREE.Mesh;
          if (mesh.isMesh && !(mesh.material as THREE.Material).transparent) pushPoints(p, mesh.geometry, m);
          for (const c of o.children) {
            c.updateMatrix();
            add(c, m.clone().multiply(c.matrix));
          }
        };
        add(v.body, new THREE.Matrix4().makeScale(size, size, size));
        // the tyres where they rest
        const c = car.T.car;
        const y = c.wheelY - c.suspRest + this.T.sim.gravity / (2 * Math.PI * c.springHz) ** 2;
        for (const front of [true, false]) {
          const [r, w] = this.wheelSize(car, front);
          const x = c.wheelX + (w * this.T.wheels.tyreScale) / 2;
          for (let k = 0; k < 12; k++) {
            const a = (k / 6) * Math.PI;
            p.push(x, y + r * Math.sin(a), (front ? c.wheelFront : c.wheelBack) + r * Math.cos(a));
          }
        }
      }),
      ...part(`${i} ${kind}`, (p) => {
        v.weapon.points(p, kind);
        p.forEach((x, k) => (p[k] = x * size));
      }),
      ...(out
        ? part(`${i} wings`, (p) =>
            pushPoints(
              p,
              v.wings[0].geometry,
              wingMatrix(car.model, 1, 1, new THREE.Matrix4()).premultiply(
                new THREE.Matrix4().makeScale(size, size, size),
              ),
            ),
          )
        : []),
    ];
    this.fits.set(key, (fit = fitEllipsoid(P)));
    return fit;
  }

  /** Before drawing view `viewer`'s camera: an invisible car is left out of everyone's view but its driver's, who
   * gets a ghost of it (returned: the renderer lays it in). */
  setViewer(world: World, viewer: number): Ghost | null {
    let ghost: Ghost | null = null;
    world.cars.forEach((car, i) => {
      const v = this.views[i];
      const own = car.id === viewer,
        k = own ? v.ghost : 0;
      const hide = !own && world.invisible(car);
      v.under?.show(v.shadowOn && !hide, 1 - (1 - GHOST) * k);
      if (!car.alive) return;
      v.root.visible = !hide && k === 0;
      v.shadow.visible = v.shadowOn && !hide;
      (v.shadow.material as THREE.MeshBasicMaterial).opacity = THREE.MathUtils.lerp(...v.shadowK, k);
      if (k > 0) ghost = { cars: this.root, car: v.root, k };
    });
    return ghost;
  }
}

export type { Car };
