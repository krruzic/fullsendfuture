// The scene as one list (docs/handoff/perf3-D.md). three.js finds what to draw by walking the tree, for every view, and
// asks each node on the way what it is; before that the matrices took a walk of their own. Here the tree is written out
// once, in the order of that walk, and again only when something is added or taken away: a frame then goes down the list
// once for the matrices and the balls round the meshes, and each view once for what of it shows (vite.three.ts calls
// `project` in the place of the walk; without that three.js walks as ever). The same things in the same order.
import * as THREE from "three";
import type { OwnPath } from "./own.ts";

/** Goes up with every change to any tree. */
let trees = 0;
const P = THREE.Object3D.prototype;
for (const k of ["add", "remove", "attach"] as const) {
  const own = P[k] as (...a: THREE.Object3D[]) => THREE.Object3D;
  (P as unknown as Record<string, unknown>)[k] = function (this: THREE.Object3D, ...a: THREE.Object3D[]) {
    trees++;
    return own.apply(this, a);
  };
}
const plain = P.updateMatrixWorld;

/** What a node is to a drawing: nothing (a joint), a mesh of one material, or something to ask three.js about. */
const JOINT = 0,
  MESH = 1,
  OTHER = 2,
  /** An InstancedMesh: to be asked about, unless src/view/own.ts draws. */
  MANY = 3;
/** (a number a node has: its transform's own objects never change, and reading them off nodes of a dozen kinds costs more
 * than all that is done with them) */
interface Placed {
  p: THREE.Vector3;
  q: THREE.Quaternion;
  s: THREE.Vector3;
}

type Push = (o: THREE.Mesh, g: THREE.BufferGeometry, m: THREE.Material, group: number, z: number) => void;

export class Flat {
  /** Who draws what shows, while a view of the picture is drawn (null: three.js). */
  drawer: OwnPath | null = null;
  private nodes: THREE.Object3D[] = [];
  private kind = new Uint8Array(0);
  private placed: Placed[] = [];
  /** Works its matrices out in a way of its own. */
  private own = new Uint8Array(0);
  /** The node after a node's last descendant; its parent; the nearest THREE.Group above it (-1: none). */
  private skip = new Int32Array(0);
  private up = new Int32Array(0);
  private group = new Int32Array(0);
  /** Its transform when last looked at: position, quaternion, scale, or the matrix itself. */
  private was = new Float64Array(0);
  private moved = new Uint8Array(0);
  /** The ball round a mesh in the world, and what it was made from. */
  private ball = new Float64Array(0);
  private round: (THREE.Sphere | null)[] = [];
  private at = -1;
  private sphere = new THREE.Sphere();

  /** `roams`: a child of the scene that is moved between two views. */
  constructor(
    private scene: THREE.Scene,
    private roams: () => THREE.Object3D,
  ) {
    (scene as { __flat?: Flat }).__flat = this;
  }

  /** Whether the list is the tree's as it is now. */
  get fresh(): boolean {
    return this.at === trees;
  }

  private build(): void {
    this.at = trees;
    const nodes: THREE.Object3D[] = [],
      up: number[] = [],
      group: number[] = [],
      skip: number[] = [],
      kind: number[] = [];
    const roams = this.roams();
    const visit = (o: THREE.Object3D, parent: number, g: number) => {
      const i = nodes.push(o) - 1,
        m = o as THREE.Mesh;
      up.push(parent);
      group.push(g);
      const joint = o.type === "Object3D" || o.type === "Group" || o === this.scene;
      const simple =
        m.isMesh && !Array.isArray(m.material) && (m as { boundingSphere?: unknown }).boundingSphere === undefined;
      const many = (m as THREE.InstancedMesh).isInstancedMesh && !Array.isArray(m.material);
      kind.push(joint ? JOINT : simple && o !== roams ? MESH : many ? MANY : OTHER);
      skip.push(0);
      const below = (o as THREE.Group).isGroup ? i : g;
      for (const c of o.children) visit(c, i, below);
      skip[i] = nodes.length;
    };
    visit(this.scene, -1, -1);
    const n = nodes.length;
    this.nodes = nodes;
    this.kind = Uint8Array.from(kind);
    this.placed = nodes.map((o) => ({ p: o.position, q: o.quaternion, s: o.scale }));
    this.own = Uint8Array.from(nodes, (o) => (o.updateMatrixWorld !== plain ? 1 : 0));
    this.skip = Int32Array.from(skip);
    this.up = Int32Array.from(up);
    this.group = Int32Array.from(group);
    this.was = new Float64Array(n * 16).fill(NaN);
    this.moved = new Uint8Array(n);
    this.ball = new Float64Array(n * 4);
    this.round = new Array<THREE.Sphere | null>(n).fill(null);
  }

  /** World matrices, only where a transform (or an ancestor's) is not what it was; once a frame, before the first view.
   * What is hidden and has `userData.idle` (pools of things that wait for their turn) is left until it shows. */
  sync(): void {
    if (this.at !== trees) this.build();
    const { nodes, skip, up, was, moved, kind, round, sphere, placed, own: strange } = this;
    for (let i = 0; i < nodes.length; i++) {
      const o = nodes[i],
        above = up[i];
      let dirty = above >= 0 && moved[above] === 1;
      if (!o.visible && o.userData.idle) {
        // (all of it anew when it shows)
        for (let k = i; k < skip[i]; k++) was[k * 16] = NaN;
        i = skip[i] - 1;
        continue;
      }
      if (strange[i] === 1) {
        o.updateMatrixWorld(true);
        for (let k = i; k < skip[i]; k++) round[k] = null;
        for (let k = i; k < skip[i]; k++) if (kind[k] === MESH) this.bound(k);
        i = skip[i] - 1;
        continue;
      }
      const v = i * 16;
      if (o.matrixAutoUpdate) {
        const { p, q, s } = placed[i];
        if (
          was[v] !== p.x ||
          was[v + 1] !== p.y ||
          was[v + 2] !== p.z ||
          was[v + 3] !== q.x ||
          was[v + 4] !== q.y ||
          was[v + 5] !== q.z ||
          was[v + 6] !== q.w ||
          was[v + 7] !== s.x ||
          was[v + 8] !== s.y ||
          was[v + 9] !== s.z
        ) {
          was[v] = p.x;
          was[v + 1] = p.y;
          was[v + 2] = p.z;
          was[v + 3] = q.x;
          was[v + 4] = q.y;
          was[v + 5] = q.z;
          was[v + 6] = q.w;
          was[v + 7] = s.x;
          was[v + 8] = s.y;
          was[v + 9] = s.z;
          o.updateMatrix();
          dirty = true;
        }
      } else {
        const e = o.matrix.elements;
        for (let k = 0; k < 16; k++)
          if (was[v + k] !== e[k]) {
            was[v + k] = e[k];
            dirty = true;
          }
      }
      if (o.matrixWorldNeedsUpdate) dirty = true;
      moved[i] = dirty ? 1 : 0;
      if (dirty) {
        if (o.parent) o.matrixWorld.multiplyMatrices(o.parent.matrixWorld, o.matrix);
        else o.matrixWorld.copy(o.matrix);
        o.matrixWorldNeedsUpdate = false;
      }
      if (kind[i] !== MESH) continue;
      const own = (o as THREE.Mesh).geometry.boundingSphere;
      if (dirty || own === null || own !== round[i]) {
        if (own === null) this.bound(i);
        else {
          sphere.copy(own).applyMatrix4(o.matrixWorld);
          this.keep(i, own);
        }
      }
    }
  }

  private bound(i: number): void {
    const o = this.nodes[i] as THREE.Mesh;
    if (o.geometry.boundingSphere === null) o.geometry.computeBoundingSphere();
    this.sphere.copy(o.geometry.boundingSphere!).applyMatrix4(o.matrixWorld);
    this.keep(i, o.geometry.boundingSphere);
  }

  private keep(i: number, from: THREE.Sphere | null): void {
    const { center: c, radius } = this.sphere,
      b = this.ball;
    this.round[i] = from;
    b[i * 4] = c.x;
    b[i * 4 + 1] = c.y;
    b[i * 4 + 2] = c.z;
    b[i * 4 + 3] = radius;
  }

  /** What `cam` shows, handed to three.js in the walk's order: `push` a mesh, `ask` about anything else. */
  project(
    cam: THREE.Camera,
    frustum: THREE.Frustum,
    pv: THREE.Matrix4,
    touch: (o: THREE.Object3D) => THREE.BufferGeometry,
    push: Push,
    ask: (o: THREE.Object3D, group: number) => void,
  ): void {
    const { nodes, kind, skip, group, ball, round, sphere, drawer } = this;
    const e = pv.elements,
      layers = cam.layers.mask;
    drawer?.begin();
    for (let i = 0; i < nodes.length; i++) {
      const k = kind[i];
      // (meshes are looked at in a place of their own: V8 then knows what it reads)
      if (k !== MESH) {
        const o = nodes[i];
        if (o.visible === false) i = skip[i] - 1;
        else if (k === MANY && drawer !== null) this.many(o as THREE.InstancedMesh, i, layers, frustum, e, drawer);
        else if (k === OTHER || k === MANY) ask(o, group[i] < 0 ? 0 : nodes[group[i]].renderOrder);
        continue;
      }
      const m = nodes[i] as THREE.Mesh;
      if (m.visible === false) {
        i = skip[i] - 1;
        continue;
      }
      if ((m.layers.mask & layers) === 0) continue;
      const g = group[i] < 0 ? 0 : nodes[group[i]].renderOrder,
        mat = m.material as THREE.Material;
      // (another geometry since the frame began: a batch's own for this view)
      if (m.geometry.boundingSphere !== round[i] || round[i] === null) this.bound(i);
      const b = i * 4,
        x = ball[b],
        y = ball[b + 1],
        z = ball[b + 2];
      if (m.frustumCulled) {
        sphere.center.set(x, y, z);
        sphere.radius = ball[b + 3];
        if (!frustum.intersectsSphere(sphere)) continue;
      }
      if (drawer !== null) {
        if (mat.visible) drawer.push(m, mat, g, e[2] * x + e[6] * y + e[10] * z + e[14], 0);
        continue;
      }
      const geo = touch(m);
      if (mat.visible) push(m, geo, mat, g, e[2] * x + e[6] * y + e[10] * z + e[14]);
    }
  }

  private many(
    m: THREE.InstancedMesh,
    i: number,
    layers: number,
    frustum: THREE.Frustum,
    e: number[],
    drawer: OwnPath,
  ): void {
    const mat = m.material as THREE.Material;
    if ((m.layers.mask & layers) === 0 || !mat.visible) return;
    if (m.boundingSphere === null) m.computeBoundingSphere();
    const s = this.sphere.copy(m.boundingSphere!).applyMatrix4(m.matrixWorld);
    if (m.frustumCulled && !frustum.intersectsSphere(s)) return;
    const { x, y, z } = s.center,
      g = this.group[i];
    drawer.push(m, mat, g < 0 ? 0 : this.nodes[g].renderOrder, e[2] * x + e[6] * y + e[10] * z + e[14], 2);
  }
}
