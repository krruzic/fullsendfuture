// The last moments of what flies when a car blows up, for a view that shows them in slow motion (src/app/feel.ts) while
// the battle and the other views go on. Nearly all of a blast runs on the effects' clock in the graphics card, so a view
// only has to be drawn with an earlier one; what the processor moves (the wreck, its wheels and weapon, the litter) is
// remembered here from the blow on, put back for the length of that view's drawing and taken out again. `view`: the
// other cars and the camera too.
import * as THREE from "three";
import type { World } from "../sim/world.ts";
import type { ChaseCam } from "./camera.ts";
import type { CarView, CarViews } from "./cars.ts";
import type { Fx } from "./fx.ts";

/** Frames kept: half a second of lag at 144 a second. */
const SIZE = 80;
const NODES = 6;
const CARS = 4;
const W = 7;

interface Shot {
  t: number;
  dead: boolean[];
  nodes: Float64Array;
  cams: Float64Array;
  litter: Float32Array;
}

const nodes = (v: CarView): THREE.Object3D[] => [v.root, ...v.wheels.map((w) => w.mesh), v.weapon.root];
const write = (a: Float64Array, o: number, p: THREE.Vector3, q: THREE.Quaternion) => {
  a[o] = p.x;
  a[o + 1] = p.y;
  a[o + 2] = p.z;
  a[o + 3] = q.x;
  a[o + 4] = q.y;
  a[o + 5] = q.z;
  a[o + 6] = q.w;
};
const qa = new THREE.Quaternion(),
  qb = new THREE.Quaternion();
/** Between two; false when they are too far apart to be one movement. */
function between(a: Float64Array, b: Float64Array, o: number, k: number, x: THREE.Object3D): boolean {
  if (Math.hypot(a[o] - b[o], a[o + 1] - b[o + 1], a[o + 2] - b[o + 2]) > 6) return false;
  x.position.set(a[o] + (b[o] - a[o]) * k, a[o + 1] + (b[o + 1] - a[o + 1]) * k, a[o + 2] + (b[o + 2] - a[o + 2]) * k);
  qa.set(a[o + 3], a[o + 4], a[o + 5], a[o + 6]);
  x.quaternion.copy(qa.slerp(qb.set(b[o + 3], b[o + 4], b[o + 5], b[o + 6]), k));
  return true;
}

export class Past {
  private ring: Shot[] = [];
  private n = 0;
  private live = new Float64Array(CARS * NODES * W);
  private still: Float32Array | null = null;
  private moved: { o: THREE.Object3D; at: number }[] = [];
  private lens: { c: THREE.PerspectiveCamera; at: Float64Array }[] = [];

  constructor(
    private cars: CarViews,
    private fx: Fx,
  ) {}

  /** Nothing is slow: what is remembered is over. */
  forget(): void {
    this.n = 0;
  }

  /** The scene as it is about to be drawn, at `t`. */
  record(t: number, w: World, cams: readonly ChaseCam[]): void {
    const L = this.fx.litter.placed.array as Float32Array;
    const s = (this.ring[this.n++ % SIZE] ??= {
      t: 0,
      dead: [],
      nodes: new Float64Array(CARS * NODES * W),
      cams: new Float64Array(CARS * (W + 1)),
      litter: new Float32Array(L.length),
    });
    s.t = t;
    s.litter.set(L);
    this.cars.views.forEach((v, i) => {
      s.dead[i] = !w.cars[i].alive;
      nodes(v).forEach((o, k) => write(s.nodes, (i * NODES + k) * W, o.position, o.quaternion));
      const c = cams[i]?.cam;
      if (!c) return;
      write(s.cams, i * (W + 1), c.position, c.quaternion);
      s.cams[i * (W + 1) + W] = c.fov;
    });
  }

  private find(t: number): [Shot, Shot, number] | null {
    const first = Math.max(0, this.n - SIZE);
    if (this.n - first < 2) return null;
    let i = this.n - 1;
    while (i > first && this.ring[i % SIZE].t > t) i--;
    const a = this.ring[i % SIZE],
      b = this.ring[Math.min(i + 1, this.n - 1) % SIZE];
    return [a, b, b.t > a.t ? Math.max(0, Math.min(1, (t - a.t) / (b.t - a.t))) : 0];
  }

  /** The scene `lag` s before `t`; `view`: with the cars that still drive. */
  enter(t: number, lag: number, view: boolean): void {
    this.fx.behind(lag);
    const f = this.find(t - lag);
    this.moved.length = 0;
    if (!f) return;
    const [a, b, k] = f;
    this.cars.views.forEach((v, i) => {
      const all = a.dead[i] && b.dead[i];
      if (!all && !(view && !a.dead[i] && !b.dead[i])) return;
      nodes(v).forEach((o, j) => {
        if (!all && j) return;
        const at = (i * NODES + j) * W;
        write(this.live, at, o.position, o.quaternion);
        this.moved.push({ o, at });
        between(a.nodes, b.nodes, at, k, o);
      });
    });
    const L = this.fx.litter.placed,
      to = L.array as Float32Array;
    (this.still ??= new Float32Array(to.length)).set(to);
    for (let i = 0; i < to.length; i++) to[i] = a.litter[i] + (b.litter[i] - a.litter[i]) * k;
    L.needsUpdate = true;
  }

  leave(): void {
    this.fx.behind(0);
    for (const { o, at } of this.moved) {
      const a = this.live;
      o.position.set(a[at], a[at + 1], a[at + 2]);
      o.quaternion.set(a[at + 3], a[at + 4], a[at + 5], a[at + 6]);
    }
    this.moved.length = 0;
    if (!this.still) return;
    const L = this.fx.litter.placed;
    (L.array as Float32Array).set(this.still);
    L.needsUpdate = true;
  }

  /** View `i`'s camera where it was `lag` s ago, until `camBack`. */
  camAt(t: number, i: number, c: THREE.PerspectiveCamera): void {
    const f = this.find(t);
    if (!f) return;
    const [a, b, k] = f,
      o = i * (W + 1);
    const at = new Float64Array(W + 1);
    write(at, 0, c.position, c.quaternion);
    at[W] = c.fov;
    this.lens.push({ c, at });
    if (between(a.cams, b.cams, o, k, c)) c.fov = a.cams[o + W] + (b.cams[o + W] - a.cams[o + W]) * k;
  }

  camBack(): void {
    for (const { c, at } of this.lens) {
      c.position.set(at[0], at[1], at[2]);
      c.quaternion.set(at[3], at[4], at[5], at[6]);
      c.fov = at[W];
    }
    this.lens.length = 0;
  }
}
