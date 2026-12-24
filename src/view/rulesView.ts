// What the match rules put in the world (src/sim/mutators.ts state, read only): the lava sheet over the ground floor
// (bubbling on the warning, glowing when up), the shrinking ring's wall, the King of the Hill column, and GIANT /
// TINY car models scaled to the sim's car size (body, roof weapon, wings, blob shadow; wheels are placed from the
// sim already).
import * as THREE from "three";
import { frontMountOf, mountOf } from "../sim/mounts.ts";
import type { World } from "../sim/world.ts";
import type { CarViews } from "./cars.ts";

const HILL_FREE = new THREE.Color("#ffe14a");
const HILL_HELD = new THREE.Color("#4aff7a");
const HILL_CONTESTED = new THREE.Color("#ff4a3a");

export class RulesView {
  readonly root = new THREE.Group();
  private lava: THREE.Mesh | null = null;
  private ring: THREE.Mesh | null = null;
  private hill: THREE.Mesh | null = null;
  private scale = 1;

  constructor(private world: World) {
    const M = world.match;
    const size = world.spec.arena.size * 1.5;
    if (M.lava) {
      this.lava = new THREE.Mesh(
        new THREE.PlaneGeometry(size, size, 1, 1).rotateX(-Math.PI / 2),
        new THREE.MeshBasicMaterial({
          color: "#ff4a10",
          transparent: true,
          opacity: 0,
          depthWrite: false,
          side: THREE.DoubleSide,
        }),
      );
      this.lava.renderOrder = 2;
      this.root.add(this.lava);
    }
    if (M.ring) {
      this.ring = new THREE.Mesh(
        new THREE.CylinderGeometry(1, 1, 1, 96, 1, true),
        new THREE.MeshBasicMaterial({
          color: "#ff2a5a",
          transparent: true,
          opacity: 0.22,
          depthWrite: false,
          side: THREE.DoubleSide,
          blending: THREE.AdditiveBlending,
        }),
      );
      this.root.add(this.ring);
    }
    if (M.hill) {
      this.hill = new THREE.Mesh(
        new THREE.CylinderGeometry(1, 1, 1, 48, 1, true),
        new THREE.MeshBasicMaterial({
          color: HILL_FREE,
          transparent: true,
          opacity: 0.25,
          depthWrite: false,
          side: THREE.DoubleSide,
          blending: THREE.AdditiveBlending,
        }),
      );
      this.root.add(this.hill);
    }
    const T = world.spec.tuning.modes;
    const sz = world.rules.size;
    this.scale = sz === "giant" ? T.giantScale : sz === "tiny" ? T.tinyScale : 1;
  }

  update(time: number, cars: CarViews): void {
    const M = this.world.match;
    if (this.lava && M.lava) {
      const L = M.lava;
      const m = this.lava.material as THREE.MeshBasicMaterial;
      const up = L.phase === "up";
      const warn = L.phase === "warn";
      m.opacity = up ? 0.82 + 0.08 * Math.sin(time * 5) : warn ? 0.25 + 0.2 * Math.abs(Math.sin(time * 8)) : 0;
      this.lava.visible = m.opacity > 0.01;
      this.lava.position.y = up ? L.top : L.top - 0.6;
      m.color.setHSL(0.04 + 0.02 * Math.sin(time * 3), 1, up ? 0.5 : 0.4);
    }
    if (this.ring && M.ring) {
      this.ring.scale.set(M.ring.r, 40, M.ring.r);
      this.ring.position.y = this.world.mods.floorY + 18;
      (this.ring.material as THREE.MeshBasicMaterial).opacity = 0.18 + 0.06 * Math.sin(time * 4);
    }
    if (this.hill && M.hill) {
      const H = M.hill;
      this.hill.scale.set(H.r, 14, H.r);
      this.hill.position.set(H.pos.x, H.pos.y + 7, H.pos.z);
      const m = this.hill.material as THREE.MeshBasicMaterial;
      m.color.copy(H.holder === -1 ? HILL_FREE : H.holder === -2 ? HILL_CONTESTED : HILL_HELD);
      m.opacity = 0.2 + 0.08 * Math.sin(time * 3);
    }
    if (this.scale !== 1) this.scaleCars(cars);
  }

  /** After CarViews.sync: grow / shrink what isn't already placed from the sim's (scaled) car numbers. */
  private scaleCars(cars: CarViews): void {
    const s = this.scale;
    const S = new THREE.Matrix4().makeScale(s, s, s);
    this.world.cars.forEach((car, i) => {
      const v = cars.views[i];
      if (!v) return;
      v.body.scale.setScalar(s);
      v.shadow.scale.multiplyScalar(s);
      for (const w of v.wings) if (w.visible) w.matrix.premultiply(S);
      if (car.alive && !v.weaponOff) {
        const m = car.weapon === "ram" ? frontMountOf(car.model) : mountOf(car.model);
        if (m) {
          v.weapon.root.position.set(m.at[0] * s, m.at[1] * s, m.at[2] * s);
          v.weapon.root.scale.setScalar((m.scale ?? 1) * s);
        }
      }
    });
  }
}
