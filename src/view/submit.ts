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
 * What is hidden and has `userData.idle` (pools of things that wait for their turn) is left until it shows.
 */
export function syncMatrices(o: THREE.Object3D, force = false): void {
  if (!o.visible && o.userData.idle) {
    if (force) o.matrixWorldNeedsUpdate = true;
    return;
  }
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

type Uniforms = Record<string, THREE.IUniform>;

/** What this file knows of a material, on the material itself: asked at every draw. */
interface Note {
  /** For the renderer whose it is. */
  of: UniformsOnce;
  live: readonly string[] | undefined;
  props: Props;
  /** three.js's list of its uniforms when `Tables.adopt` last saw it. */
  list: Slot[] | null | undefined;
  once: Once | null;
}
type Noted = THREE.Material & { __note?: Note };
type Flat = { toArray(to: Float32Array, at: number): void };

/** One array uniform many programs read: its numbers in a row, and how often they have changed. */
interface Table {
  value: unknown[];
  flat: Float32Array;
  /** Numbers an entry has. */
  size: number;
  version: number;
}
/** three.js's own (WebGLUniforms): one uniform of a program. */
interface Slot {
  id: string | number;
  addr: WebGLUniformLocation;
  type: number;
  size?: number;
  setValue(gl: WebGL2RenderingContext, v: unknown, textures: unknown): void;
}
interface Program {
  usedTimes: number;
  getUniforms(): { seq: Slot[] };
}
interface Props {
  currentProgram?: Program;
  uniforms: Uniforms;
  uniformsList: Slot[] | null;
}

// Each: the values into `to`, and whether they were there already (a function a kind: they are read every frame).
function floats(from: number[], to: Float32Array): boolean {
  let same = true;
  for (let i = 0; i < from.length; i++) {
    const x = Math.fround(from[i]);
    if (to[i] !== x) ((to[i] = x), (same = false));
  }
  return same;
}
function vectors(from: THREE.Vector4[], to: Float32Array): boolean {
  let same = true;
  for (let i = 0, o = 0; i < from.length; i++, o += 4) {
    const v = from[i],
      x = Math.fround(v.x),
      y = Math.fround(v.y),
      z = Math.fround(v.z),
      w = Math.fround(v.w);
    if (to[o] === x && to[o + 1] === y && to[o + 2] === z && to[o + 3] === w) continue;
    ((to[o] = x), (to[o + 1] = y), (to[o + 2] = z), (to[o + 3] = w));
    same = false;
  }
  return same;
}
function matrices(from: THREE.Matrix4[], to: Float32Array): boolean {
  let same = true;
  for (let i = 0, o = 0; i < from.length; i++) {
    const e = from[i].elements;
    for (let k = 0; k < 16; k++, o++) {
      const x = Math.fround(e[k]);
      if (to[o] !== x) ((to[o] = x), (same = false));
    }
  }
  return same;
}
const next = new Float32Array(16);
function others(from: Flat[], to: Float32Array, size: number): boolean {
  let same = true;
  for (let i = 0, o = 0; i < from.length; i++) {
    from[i].toArray(next, 0);
    for (let k = 0; k < size; k++, o++) if (to[o] !== next[k]) ((to[o] = next[k]), (same = false));
  }
  return same;
}

/** What three.js knows a material's tables by. */
const TABLES = "__tables";

/** What one uniform of a program was last sent. */
interface Sent {
  addr: WebGLUniformLocation;
  type: number;
  t: Table | null;
  version: number;
  /** For whole numbers. */
  ints: Int32Array | null;
}

/**
 * The array uniforms of what the scene draws (shadow and lamp tables all lit materials share, a street's lamps, a car's
 * lenses) sent to a program only when it does not have them. three.js flattens and sends each of them whenever another
 * material comes round, in every view: some twenty-five tables, thirty times a frame. They may be written to between
 * frames, before `begin`, and never between two views.
 */
class Tables {
  private all = new Map<unknown, Table & { users: number }>();
  private programs = new WeakMap<Program, Map<Slot["id"], Sent>>();
  private held = new WeakMap<THREE.Material, unknown[]>();

  constructor(private gl: THREE.WebGLRenderer) {}

  private table(value: unknown[]): Table {
    let t = this.all.get(value);
    if (!t) {
      const one = value[0] as number | (Flat & { elements?: number[]; isColor?: boolean });
      const size = typeof one === "number" ? 1 : (one.elements?.length ?? (one.isColor ? 3 : Object.keys(one).length));
      t = { value, flat: new Float32Array(value.length * size), size, version: 0, users: 0 };
      this.all.set(value, t);
      this.read(t);
    }
    t.users++;
    return t;
  }

  private read(t: Table): void {
    const { value, flat, size } = t;
    const same =
      size === 1
        ? floats(value as number[], flat)
        : size === 4
          ? vectors(value as THREE.Vector4[], flat)
          : size === 16
            ? matrices(value as THREE.Matrix4[], flat)
            : others(value as Flat[], flat, size);
    if (!same || !t.version) t.version++;
  }

  /** Before the first draw after they were written to. */
  begin(): void {
    for (const t of this.all.values()) this.read(t);
  }

  private free(mat: THREE.Material): void {
    for (const v of this.held.get(mat) ?? []) {
      const t = this.all.get(v);
      if (t && --t.users <= 0) this.all.delete(v);
    }
    this.held.delete(mat);
  }

  private fits(u: Slot, value: unknown): value is unknown[] {
    if (u.size === undefined || !Array.isArray(value) || !value.length) return false;
    const gl = this.gl.getContext() as WebGL2RenderingContext;
    const known: number[] = [gl.FLOAT, gl.FLOAT_VEC2, gl.FLOAT_VEC3, gl.FLOAT_VEC4, gl.FLOAT_MAT4, gl.INT];
    if (!known.includes(u.type)) return false;
    return typeof value[0] === "number" || typeof (value[0] as Partial<Flat> | null)?.toArray === "function";
  }

  /** After a draw with `mat`: three.js has made its list of uniforms by then, and made it anew where the program changed. */
  adopt(mat: THREE.Material, note: Note): void {
    const props = note.props;
    const list = props.uniformsList;
    if (!list || note.list === list) return;
    if (!this.held.has(mat)) mat.addEventListener("dispose", () => this.free(mat));
    this.free(mat);
    // (UniformsOnce looks after its materials' own: only what is written to in place is left to compare)
    const mine = list.filter(
      (u) => (!note.live || note.live.includes(String(u.id))) && this.fits(u, props.uniforms[u.id]?.value),
    );
    if (mine.length) props.uniformsList = [this.group(mat, mine, props), ...list.filter((u) => !mine.includes(u))];
    else this.held.set(mat, []);
    note.list = props.uniformsList;
  }

  /** What stands for all of a material's tables in its list. */
  private group(mat: THREE.Material, slots: Slot[], { uniforms, currentProgram }: Props): Slot {
    let sent = this.programs.get(currentProgram!);
    if (!sent) this.programs.set(currentProgram!, (sent = new Map()));
    const list = slots.map((u) => {
      let to = sent.get(u.id);
      if (!to) sent.set(u.id, (to = { addr: u.addr, type: u.type, t: null, version: 0, ints: null }));
      return { u, from: uniforms[u.id], t: this.table(uniforms[u.id].value), to };
    });
    // (just drawn as three.js does it: what the program has now is not known here)
    for (const e of list) e.to.t = null;
    this.held.set(
      mat,
      list.map((e) => e.t.value),
    );
    // (a name of its own: one of its members' may be marked as sent already)
    uniforms[TABLES] ??= { value: null };
    return {
      ...slots[0],
      id: TABLES,
      setValue: (gl, _v, textures) => {
        for (const e of list) {
          const { t, to } = e;
          if (e.from.value !== t.value) {
            // (another array in its place)
            e.u.setValue(gl, e.from.value, textures);
            to.t = null;
          } else if (to.t !== t || to.version !== t.version) {
            to.t = t;
            to.version = t.version;
            send(gl, to, t);
          }
        }
      },
    };
  }
}

function send(gl: WebGL2RenderingContext, to: Sent, { flat }: Table): void {
  const { addr, type } = to;
  if (type === gl.FLOAT_VEC4) gl.uniform4fv(addr, flat);
  else if (type === gl.FLOAT_MAT4) gl.uniformMatrix4fv(addr, false, flat);
  else if (type === gl.FLOAT_VEC3) gl.uniform3fv(addr, flat);
  else if (type === gl.FLOAT_VEC2) gl.uniform2fv(addr, flat);
  else if (type === gl.FLOAT) gl.uniform1fv(addr, flat);
  else {
    if (to.ints?.length !== flat.length) to.ints = new Int32Array(flat.length);
    to.ints.set(flat);
    gl.uniform1iv(addr, to.ints);
  }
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
  private tables: Tables;

  /** `main`: its materials' array uniforms are sent once they change. */
  constructor(
    private gl: THREE.WebGLRenderer,
    main: THREE.Scene,
  ) {
    const tables = (this.tables = new Tables(gl));
    const draw = gl.renderBufferDirect;
    gl.renderBufferDirect = (cam, scene, geo, mat, obj, group) => {
      draw(cam, scene, geo, mat, obj, group);
      let note = (mat as Noted).__note;
      if (note === undefined || note.of !== this) note = this.note(mat);
      if (scene === main && note.props.uniformsList !== note.list) tables.adopt(mat, note);
      if (!note.live) return;
      const o = (note.once ??= this.add(mat as THREE.ShaderMaterial, note.live));
      if (!o.sent) this.done(o);
    };
  }

  private note(mat: THREE.Material): Note {
    const props = this.gl.properties.get(mat) as Props;
    const note: Note = {
      of: this,
      live: mat.userData.live as string[] | undefined,
      props,
      list: undefined,
      once: this.mats.get(mat) ?? null,
    };
    // (three.js forgets a material that is disposed of, and keeps new notes on one that is drawn again)
    const gone = () => {
      (mat as Noted).__note = undefined;
      mat.removeEventListener("dispose", gone);
    };
    mat.addEventListener("dispose", gone);
    return ((mat as Noted).__note = note);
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
    this.tables.begin();
    for (const o of this.mats.values()) {
      const p = this.program(o);
      const all = !p || p !== o.program || p.usedTimes > 1 || o.mat.version !== o.version;
      for (const e of o.list) e.u.needsUpdate = all || e.live || e.u.value !== e.last;
      o.sent = false;
    }
  }

  /** `mat`, one with `live` uniforms, has been drawn with by src/view/own.ts. */
  after(mat: THREE.Material): void {
    const o = (mat as Noted).__note?.once;
    if (o && !o.sent) this.done(o);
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

/**
 * A see-through material seen from both sides is drawn twice, back faces first; three.js does it by turning the one
 * material round before each, and looks its program up again both times, in every view. Here once and for all: two
 * meshes, one after the other in the order of drawing. For things made once, whose material nobody holds on to.
 */
export function splitSides(root: THREE.Object3D): void {
  const list: THREE.Mesh[] = [];
  root.traverse((o) => {
    const m = (o as THREE.Mesh).material as THREE.Material | undefined;
    if (!(o as THREE.Mesh).isMesh || !m || Array.isArray(m) || o.children.length || !o.parent) return;
    if (m.transparent && m.side === THREE.DoubleSide && !m.forceSinglePass) list.push(o as THREE.Mesh);
  });
  for (const o of list) {
    const m = o.material as THREE.Material;
    const back = m.clone();
    back.onBeforeCompile = m.onBeforeCompile;
    back.customProgramCacheKey = m.customProgramCacheKey;
    back.side = THREE.BackSide;
    m.side = THREE.FrontSide;
    m.needsUpdate = true;
    const front = o.clone();
    o.material = back;
    front.matrixAutoUpdate = o.matrixAutoUpdate;
    front.onBeforeRender = o.onBeforeRender;
    o.parent!.add(front);
  }
}
