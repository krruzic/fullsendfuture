// The wheels of every car in one instanced draw per tyre part (docs/handoff/perf2-cpu.md), instead of a draw a wheel in
// every view. The wheels stay Object3Ds in the scene (src/view/cars.ts poses, flings and reattaches them), they just don't
// draw themselves. An instance holds the view-space matrices three.js would have given the wheel as uniforms (same
// doubles, same rounding to float), so the picture is the same; that makes the buffers per view: `beforeView` fills the
// view's own just before three.js draws it (src/view/renderer.ts calls it), leaving out what is hidden or outside the
// view, as three.js would. (The blob shadows can't be merged like this: they share their render order with floor decals
// and skid marks that three.js sorts between them.)
import * as THREE from "three";
import { wear } from "./wear.ts";
import { rimTexture } from "./carModels.ts";
import { tyreBatchMaterial, tyreGeometry } from "./tyres.ts";

/** One wheel: posed by the car views (its world matrix is used), with what its material used to hold. */
export interface WheelPart {
  o: THREE.Object3D;
  tyre: string;
  /** The rim's atlas cell offset and finish. */
  cell: THREE.Vector2;
  tint: THREE.Color;
  /** Tread blur and normal strength at its speed (tyres.ts wheelSpin). */
  spin: { blur: number; k: number };
  local: THREE.Color;
  rim: THREE.Color;
  /** Ooze on the tyre: how bright (scene units). */
  ooze: number;
}

const mv = new THREE.Matrix4();
const nm = new THREE.Matrix3();
const frustum = new THREE.Frustum();
const pv = new THREE.Matrix4();
const ball = new THREE.Sphere();

/** Whether the part and everything above it is shown. */
function shown(o: THREE.Object3D): boolean {
  for (let p: THREE.Object3D | null = o; p; p = p.parent) if (!p.visible) return false;
  return true;
}

const STRIDE = 35;
const ATTRS: [string, number][] = [
  ["i0", 4],
  ["i1", 4],
  ["i2", 4],
  ["i3", 4],
  ["i4", 4],
  ["i5", 4],
  ["i6", 4],
  ["i7", 3],
  ["i8", 4],
];

interface View {
  geo: THREE.InstancedBufferGeometry;
  buf: THREE.InstancedInterleavedBuffer;
  data: Float32Array;
}

/** One tyre part's draw, with a buffer (and a vertex array) per view. */
class Batch {
  readonly mesh: THREE.Mesh;
  private views: View[] = [];
  private v: View;
  private n = 0;

  constructor(
    readonly base: THREE.BufferGeometry,
    mat: THREE.Material,
    private cap: number,
  ) {
    this.v = this.view(0);
    this.mesh = new THREE.Mesh(this.v.geo, mat);
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
    // (the match's teardown disposes the geometry the mesh holds then: the other views' go with it)
    let gone = false;
    this.mesh.userData.dispose = () => {
      if (gone) return;
      gone = true;
      // (forEach: a view nobody drew leaves a hole in the list)
      this.views.forEach((v) => v.geo.dispose());
    };
  }

  private view(i: number): View {
    let v = this.views[i];
    if (v) return v;
    const data = new Float32Array(this.cap * STRIDE);
    const buf = new THREE.InstancedInterleavedBuffer(data, STRIDE, 1).setUsage(THREE.DynamicDrawUsage);
    const geo = new THREE.InstancedBufferGeometry();
    geo.index = this.base.index;
    for (const [k, a] of Object.entries(this.base.attributes)) geo.setAttribute(k, a);
    let off = 0;
    for (const [k, n] of ATTRS) {
      geo.setAttribute(k, new THREE.InterleavedBufferAttribute(buf, n, off));
      off += n;
    }
    geo.boundingSphere = this.base.boundingSphere;
    geo.addEventListener("dispose", () => this.mesh.userData.dispose());
    this.views[i] = v = { geo, buf, data };
    return v;
  }

  begin(i: number): void {
    this.v = this.view(i);
    this.n = 0;
  }

  get data(): Float32Array {
    return this.v.data;
  }

  /** The next instance's place in `data`. */
  slot(): number {
    return this.n++ * STRIDE;
  }

  end(): void {
    this.mesh.visible = this.n > 0;
    if (!this.n) return;
    const { geo, buf } = this.v;
    geo.instanceCount = this.n;
    buf.clearUpdateRanges();
    buf.addUpdateRange(0, this.n * STRIDE);
    buf.needsUpdate = true;
    wear(this.mesh, this.v);
  }
}

export class WheelBatches {
  readonly root = new THREE.Group();
  private batches = new Map<string, Batch>();

  constructor(private parts: WheelPart[]) {
    const mat = tyreBatchMaterial(rimTexture());
    for (const p of parts) {
      if (this.batches.has(p.tyre)) continue;
      const b = new Batch(tyreGeometry(p.tyre), mat, parts.length);
      this.batches.set(p.tyre, b);
      this.root.add(b.mesh);
    }
  }

  /** Fills view i's instances for its camera (whose matrices are up to date). */
  beforeView(cam: THREE.Camera, i: number): void {
    frustum.setFromProjectionMatrix(pv.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
    for (const b of this.batches.values()) b.begin(i);
    for (const p of this.parts) {
      if (!shown(p.o)) continue;
      const b = this.batches.get(p.tyre)!;
      if (!frustum.intersectsSphere(ball.copy(b.base.boundingSphere!).applyMatrix4(p.o.matrixWorld))) continue;
      const o = b.slot(),
        d = b.data;
      mv.multiplyMatrices(cam.matrixWorldInverse, p.o.matrixWorld);
      nm.getNormalMatrix(mv);
      const m = mv.elements,
        n = nm.elements;
      d[o] = m[0];
      d[o + 1] = m[1];
      d[o + 2] = m[2];
      d[o + 3] = p.tint.r;
      d[o + 4] = m[4];
      d[o + 5] = m[5];
      d[o + 6] = m[6];
      d[o + 7] = p.tint.g;
      d[o + 8] = m[8];
      d[o + 9] = m[9];
      d[o + 10] = m[10];
      d[o + 11] = p.tint.b;
      d[o + 12] = m[12];
      d[o + 13] = m[13];
      d[o + 14] = m[14];
      d[o + 15] = p.spin.blur;
      d[o + 16] = n[0];
      d[o + 17] = n[1];
      d[o + 18] = n[2];
      d[o + 19] = p.cell.x;
      d[o + 20] = n[3];
      d[o + 21] = n[4];
      d[o + 22] = n[5];
      d[o + 23] = p.cell.y;
      d[o + 24] = n[6];
      d[o + 25] = n[7];
      d[o + 26] = n[8];
      d[o + 27] = p.spin.k;
      d[o + 28] = p.local.r;
      d[o + 29] = p.local.g;
      d[o + 30] = p.local.b;
      d[o + 31] = p.rim.r;
      d[o + 32] = p.rim.g;
      d[o + 33] = p.rim.b;
      d[o + 34] = p.ooze;
    }
    for (const b of this.batches.values()) b.end();
  }
}
