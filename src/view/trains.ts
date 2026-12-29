// The Station's trains, drawn where the sim says they are (src/sim/trains.ts): the picture asks for the moment it shows, so
// the train moves with it in slow motion and replays too.
import * as THREE from "three";
import type { World } from "../sim/world.ts";
import { runAt, trainsNear } from "../sim/trains.ts";

/** Coaches of a train, and the gap between two (m). */
const COACHES = 5,
  GAP = 0.9;

export class TrainView {
  readonly root = new THREE.Group();
  private trains: THREE.Group[] = [];

  constructor(private readonly world: World) {
    const D = world.spec.arena.trains!;
    const len = D.length / COACHES;
    const steel = new THREE.MeshBasicMaterial({ color: "#aeb4b8" }),
      band = new THREE.MeshBasicMaterial({ color: "#7a2420" }),
      nose = new THREE.MeshBasicMaterial({ color: "#f0b81c" }),
      dark = new THREE.MeshBasicMaterial({ color: "#1a1c20" }),
      lamp = new THREE.MeshBasicMaterial({ color: "#fff4d8" });
    const box = (w: number, h: number, l: number, m: THREE.Material, y: number, z: number, x = 0) => {
      const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, l), m);
      o.position.set(x, y, z);
      return o;
    };
    for (let k = 0; k < 2; k++) {
      const t = new THREE.Group();
      // (its nose at the origin, looking along +z)
      for (let i = 0; i < COACHES; i++) {
        const z = -len * (i + 0.5),
          l = len - GAP;
        t.add(box(D.half * 2 - 0.1, D.y1 - 0.1, l, steel, D.y1 / 2 + 0.05, z));
        t.add(box(D.half * 2, 0.5, l, band, 1.05, z), box(D.half * 2 - 0.02, 0.7, l - 2, dark, 1.85, z));
        t.add(box(D.half * 2 - 0.6, 0.9, l - 3, dark, -0.45, z));
      }
      t.add(box(D.half * 2 + 0.04, D.y1 - 0.4, 0.3, nose, D.y1 / 2, -GAP / 2 + 0.05));
      for (const x of [-1, 1]) t.add(box(0.4, 0.4, 0.1, lamp, 0.6, -GAP / 2 + 0.22, x));
      t.add(box(0.4, 0.4, 0.1, lamp, 2.5, -GAP / 2 + 0.22));
      this.trains.push(t);
      this.root.add(t);
    }
  }

  update(time = this.world.time): void {
    const D = this.world.spec.arena.trains!,
      T = this.world.spec.tuning.train;
    for (const t of this.trains) t.visible = false;
    for (const r of trainsNear(D, T, this.world.spec.seed, time, 3)) {
      const S = D.tracks[r.track],
        a = runAt(D, T, r, time),
        t = this.trains[r.track];
      t.visible = true;
      t.position.set(S.x, 0, a.s * S.dir);
      t.rotation.y = S.dir > 0 ? 0 : Math.PI;
    }
  }
}
