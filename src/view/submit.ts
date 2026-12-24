// What the main thread does for the scene before three.js submits it (docs/handoff/perf2-cpu.md): work three.js repeats
// for every split-screen view, done once a frame here, and only for what changed.
import * as THREE from "three";

interface Seen {
  /** Position, quaternion, scale at the last update (or the matrix itself where matrixAutoUpdate is off). */
  v: Float64Array;
  parent: THREE.Object3D | null;
}
type Node = THREE.Object3D & { seen?: Seen };

const plain = THREE.Object3D.prototype.updateMatrixWorld;

/**
 * World matrices of a tree, recomputed only where a transform (or an ancestor's) differs from the last call: three.js
 * recomputes every matrix of the scene for every view. Safe for anything that animates: nothing has to be marked static.
 */
export function syncMatrices(o: THREE.Object3D, force = false): void {
  if (o.updateMatrixWorld !== plain) return o.updateMatrixWorld(true);
  let s = (o as Node).seen;
  if (!s) {
    s = (o as Node).seen = { v: new Float64Array(16).fill(NaN), parent: null };
  }
  const v = s.v;
  let dirty = force || o.matrixWorldNeedsUpdate || s.parent !== o.parent;
  if (o.matrixAutoUpdate) {
    const p = o.position,
      q = o.quaternion,
      k = o.scale;
    if (
      v[0] !== p.x ||
      v[1] !== p.y ||
      v[2] !== p.z ||
      v[3] !== q.x ||
      v[4] !== q.y ||
      v[5] !== q.z ||
      v[6] !== q.w ||
      v[7] !== k.x ||
      v[8] !== k.y ||
      v[9] !== k.z
    ) {
      v[0] = p.x;
      v[1] = p.y;
      v[2] = p.z;
      v[3] = q.x;
      v[4] = q.y;
      v[5] = q.z;
      v[6] = q.w;
      v[7] = k.x;
      v[8] = k.y;
      v[9] = k.z;
      o.updateMatrix();
      dirty = true;
    }
  } else {
    const e = o.matrix.elements;
    for (let i = 0; i < 16; i++)
      if (v[i] !== e[i]) {
        v[i] = e[i];
        dirty = true;
      }
  }
  if (dirty) {
    s.parent = o.parent;
    if (o.parent) o.matrixWorld.multiplyMatrices(o.parent.matrixWorld, o.matrix);
    else o.matrixWorld.copy(o.matrix);
    o.matrixWorldNeedsUpdate = false;
  }
  const c = o.children;
  for (let i = 0; i < c.length; i++) syncMatrices(c[i], dirty);
}

interface Once {
  mat: THREE.ShaderMaterial;
  /** Every uniform but the textures (those are bound per draw), its value when last sent, whether it moves in place. */
  list: { u: THREE.IUniform & { needsUpdate: boolean }; last: unknown; live: boolean }[];
  sent: boolean;
  program: unknown;
  version: number;
}

/**
 * Uniforms of a big shader sent once a frame instead of once a view, the still ones only when their value is replaced.
 * three.js flattens and uploads every array and vector uniform of a material each time a view starts using it; the
 * program keeps its uniforms, so that is only needed after a change. For ShaderMaterials with a program of their own
 * that set `userData.live`: the names of the uniforms whose value objects are written in place while the game runs
 * (between frames, never between views).
 */
export class UniformsOnce {
  private mats = new Map<THREE.Material, Once>();

  constructor(private gl: THREE.WebGLRenderer) {
    const draw = gl.renderBufferDirect;
    gl.renderBufferDirect = (cam, scene, geo, mat, obj, group) => {
      draw(cam, scene, geo, mat, obj, group);
      if (!mat.userData.live) return;
      const o = this.mats.get(mat) ?? this.add(mat as THREE.ShaderMaterial, mat.userData.live as string[]);
      if (!o.sent) this.done(o);
    };
  }

  private add(mat: THREE.ShaderMaterial, live: readonly string[]): Once {
    const list: Once["list"] = [];
    for (const [k, u] of Object.entries(mat.uniforms)) {
      const v = u.value as { isTexture?: boolean } | null;
      if (v === null || v.isTexture) continue;
      // (a stand-in of this material's own carries the flag: a uniform object may be shared with other materials)
      const own = {
        needsUpdate: true,
        get value() {
          return u.value;
        },
        set value(x) {
          u.value = x;
        },
      };
      mat.uniforms[k] = own;
      list.push({ u: own, last: undefined, live: live.includes(k) });
    }
    const o: Once = { mat, list, sent: false, program: null, version: -1 };
    this.mats.set(mat, o);
    mat.addEventListener("dispose", () => this.mats.delete(mat));
    return o;
  }

  private program(o: Once): { usedTimes: number } | undefined {
    return (this.gl.properties.get(o.mat) as { currentProgram?: { usedTimes: number } }).currentProgram;
  }

  /** Before the frame's first view. */
  begin(): void {
    for (const o of this.mats.values()) {
      const p = this.program(o);
      const all = !p || p !== o.program || p.usedTimes > 1 || o.mat.version !== o.version;
      for (const e of o.list) e.u.needsUpdate = all || e.live || e.u.value !== e.last;
      o.sent = false;
    }
  }

  private done(o: Once): void {
    o.sent = true;
    o.program = this.program(o);
    o.version = o.mat.version;
    for (const e of o.list) {
      e.u.needsUpdate = false;
      e.last = e.u.value;
    }
  }
}
