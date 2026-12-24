// Car views: each car is a body (src/view/carModels.ts: Tripo mesh, 3 paint zones, livery) and four separate wheels
// placed on the sim's struts every frame (compression, steer, spin, the tyre radius incl. the big-tyres cheat).
// Wheels are their own objects: a wheel the sim knocks off (wheels.lost) flies away as debris, and when a car blows
// up its four wheels are flung and the burnt hulk tumbles until the respawn. Wings slide out of the flanks and swing open (src/view/carWings.ts); a blob
// shadow; a shield bubble; the held weapon on the roof (src/view/weapons.ts), flung with the wheels when the car
// blows up. Invisible cars are hidden from everyone else's views (setViewer).
import * as THREE from "three";
import type { Car, World } from "../sim/world.ts";
import type { Tuning } from "../sim/tuning.ts";
import { carDef, tyreRadius } from "../sim/cars.ts";
import {
  Arms,
  loadCarModels as loadBodies,
  makeBody,
  PALETTE,
  wheelGeometry,
  wheelMaterial,
  type Paint,
} from "./carModels.ts";
import { loadWeaponModels, RoofWeapon } from "./weapons.ts";
import { makeWings, poseWings } from "./carWings.ts";
import { setWheelSpin } from "./tyres.ts";
import type { Pose } from "./poses.ts";

/** Car bodies, wheels and the roof weapons. */
export async function loadCarModels(ids?: readonly string[]): Promise<void> {
  await Promise.all([loadBodies(undefined, ids), loadWeaponModels()]);
}

interface WheelView {
  /** Positioned and steered on the strut. */
  holder: THREE.Group;
  /** Spins about X. */
  spin: THREE.Group;
  mesh: THREE.Mesh;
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
  shield: THREE.Mesh;
  shadow: THREE.Mesh;
  shadowOn: boolean;
  alive: boolean;
  /** Burnt hulk after an explosion (view-only physics). */
  hulk: Flying | null;
  weapon: RoofWeapon;
  /** Exposed-wheel suspension arms (open-wheelers), or null. */
  arms: Arms | null;
  /** The weapon flying off the wreck. */
  weaponOff: Flying | null;
}

const shadowTex = (() => {
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d")!;
  const grd = g.createRadialGradient(32, 32, 4, 32, 32, 31);
  grd.addColorStop(0, "rgba(0,0,0,0.55)");
  grd.addColorStop(1, "rgba(0,0,0,0)");
  g.fillStyle = grd;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
})();

const rand = (a: number, b: number) => a + Math.random() * (b - a);

export class CarViews {
  views: CarView[] = [];
  readonly root = new THREE.Group();
  /** Wheels flying loose in the world. */
  private loose: { w: WheelView; f: Flying }[] = [];

  constructor(
    private world: World,
    private T: Tuning,
    paints: Paint[],
  ) {
    world.cars.forEach((car, i) => this.views.push(this.make(car, paints[i % paints.length])));
  }

  private make(car: Car, paint: Paint): CarView {
    const root = new THREE.Group();
    const body = makeBody(car.model, paint);
    root.add(body);
    const bu = (body.material as THREE.Material).userData.u;
    const weapon = new RoofWeapon(car.model, new THREE.Color(PALETTE[paint.zones[0]] ?? paint.zones[0]), bu);
    root.add(weapon.root);
    weapon.seat(body);
    const mat = wheelMaterial(paint.rim, bu);
    const wheels: WheelView[] = car.body.wheels.map((sw) => {
      const holder = new THREE.Group();
      const spin = new THREE.Group();
      const mesh = new THREE.Mesh(wheelGeometry(car.parts?.tyres), mat);
      if (!sw.left) mesh.rotation.y = Math.PI;
      spin.add(mesh);
      holder.add(spin);
      root.add(holder);
      return { holder, spin, mesh, front: sw.front, left: sw.left, off: null };
    });
    const arms = Arms.for(car.model);
    if (arms) root.add(arms.mesh);
    const wings = makeWings(
      paint.zones.map((z) => new THREE.Color(PALETTE[z] ?? z)),
      bu,
    );
    root.add(...wings);
    const shield = new THREE.Mesh(
      new THREE.SphereGeometry(3.1, 20, 12),
      new THREE.MeshBasicMaterial({
        color: 0x4aa0ff,
        transparent: true,
        opacity: 0.22,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        fog: false,
      }),
    );
    shield.scale.set(0.75, 0.55, 1);
    shield.visible = false;
    root.add(shield);
    const shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(2.6, 5.2),
      new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false }),
    );
    shadow.rotation.x = -Math.PI / 2;
    shadow.renderOrder = 1;
    this.root.add(root, shadow);
    return {
      root,
      body,
      wheels,
      wings,
      shield,
      shadow,
      shadowOn: false,
      alive: true,
      hulk: null,
      weapon,
      arms,
      weaponOff: null,
    };
  }

  /** Car i's local light (baked light where it is) and rim light. */
  setLight(i: number, local: THREE.Color, rim: THREE.Color): void {
    const u = (this.views[i].body.material as THREE.Material).userData.u;
    u.uLocal.value.copy(local);
    u.uRim.value.copy(rim);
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

  /** Put a flung / knocked-off wheel back on its strut. */
  private reattach(w: WheelView): void {
    if (!w.off) return;
    this.loose = this.loose.filter((l) => l.w !== w);
    w.off = null;
    w.mesh.position.set(0, 0, 0);
    w.mesh.quaternion.identity();
    w.mesh.visible = true;
    if (!w.left) w.mesh.rotation.set(0, Math.PI, 0);
    w.spin.add(w.mesh);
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
          vel: new THREE.Vector3(b.vel.x * 0.5, 7 + Math.random() * 3, b.vel.z * 0.5),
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
        for (const w of v.wheels) this.reattach(w);
        v.weaponOff = null;
        v.root.add(v.weapon.root);
        v.weapon.reset();
      }
      v.alive = car.alive;
      if (!car.alive) {
        v.shadow.visible = false;
        v.wings.forEach((m) => (m.visible = false));
        v.shield.visible = false;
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
        } else if (!sw.lost && w.off) this.reattach(w);
        const [r, width] = this.wheelSize(car, w.front);
        const len = sw.contact ? c.suspRest - sw.comp : c.suspRest;
        const x = sw.hp.x + Math.sign(sw.hp.x) * width * spread;
        w.holder.position.set(x, c.wheelY - len, sw.hp.z);
        v.arms?.pose(k, w.front, x, c.wheelY - len, sw.hp.z, width, r);
        w.holder.rotation.set(0, w.front ? b.steer : 0, 0);
        if (!sw.lost) fastest = Math.max(fastest, Math.hypot(b.vel.x, b.vel.y, b.vel.z) / r);
        w.spin.rotation.x = sw.spin;
        if (!w.off) w.mesh.scale.set(width, r, r);
      });
      setWheelSpin(v.wheels[0].mesh.material as THREE.Material, fastest, 1 / 60);
      poseWings(car.model, v.wings, b.wingsOpen);
      v.weapon.update(car, time, dt);
      v.shield.visible = time < car.shieldUntil;
      if (v.shield.visible) (v.shield.material as THREE.MeshBasicMaterial).opacity = 0.16 + 0.08 * Math.sin(time * 9);
      // blob shadow on whatever is under the car
      const at = v.root.position;
      const hit = world.arena.world.raycast(at, { x: 0, y: -1, z: 0 }, 40);
      if (hit) {
        const h = at.y - hit.point.y;
        v.shadow.visible = true;
        v.shadow.position.set(hit.point.x, hit.point.y + 0.04, hit.point.z);
        const yaw = Math.atan2(2 * (b.q.w * b.q.y + b.q.x * b.q.z), 1 - 2 * (b.q.y * b.q.y + b.q.x * b.q.x));
        v.shadow.rotation.set(-Math.PI / 2, 0, yaw);
        const k = Math.max(0, 1 - h / 25);
        (v.shadow.material as THREE.MeshBasicMaterial).opacity = k;
        v.shadow.scale.setScalar(1 + h * 0.04);
      } else v.shadow.visible = false;
      v.shadowOn = v.shadow.visible;
    });
    for (const l of this.loose) {
      l.f.life -= dt;
      this.tumble(l.w.mesh, l.f, dt, l.f.r);
      l.w.mesh.visible = l.f.life > 0;
    }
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

  /** Before drawing view `viewer`'s camera: invisible cars vanish for everyone but their driver. */
  setViewer(world: World, viewer: number): void {
    world.cars.forEach((car, i) => {
      if (!car.alive) return;
      const hide = world.invisible(car) && car.id !== viewer;
      this.views[i].root.visible = !hide;
      this.views[i].shadow.visible = this.views[i].shadowOn && !hide;
    });
  }
}

export type { Car };
