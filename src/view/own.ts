// The scene's draws sent by our own code (docs/handoff/ownpath.md). three.js loads, builds and sorts out what a material
// needs; the first time a thing shows, it also draws it. From then on it is drawn here from what three.js made of it: the
// program, the vertex array, the uniforms' places and the texture units are looked up once and kept, and each view only asks
// what has changed. A value many materials read (the hour, the shadows' tables, the fog) is looked at once a view, not once a
// material. The same calls in the same order: the same picture. What is odd, new or changed since goes to three.js for that
// draw, in its place in the order; both keep the same notes of what the graphics card was told.
// `?draw=three` leaves all of it to three.js (vite.three.ts OWN: the places in three.js it takes hold of).
import * as THREE from "three";
import type { Culler, Item } from "./cull.ts";
import type { UniformsOnce } from "./submit.ts";

type GL = WebGL2RenderingContext;

/** three.js's own (WebGLUniforms): one uniform of a program. */
interface Slot {
  id: string | number;
  addr: WebGLUniformLocation;
  type: number;
  size?: number;
  seq?: Slot[];
  cache: ArrayLike<number> & { [i: number]: number };
  setValue(gl: GL, v: unknown, textures: unknown): void;
}
interface Named {
  shaded?: Slot;
  exposure?: Slot;
  normal?: Slot;
}
interface Uniforms {
  own?: Named;
  /** How often three.js has drawn with it. */
  others: number;
  seq: Slot[];
  named(): Named;
  place(gl: GL, o: THREE.Object3D): void;
}
interface Program {
  program: WebGLProgram;
  getUniforms(): Uniforms;
}
interface Props {
  currentProgram?: Program;
  uniforms: Record<string, THREE.IUniform>;
  uniformsList: Slot[] | null;
  needsLights?: boolean;
  lightsStateVersion?: number;
  envMap?: THREE.Texture | null;
  fog?: unknown;
  __version?: number;
}
interface Vao {
  object: WebGLVertexArrayObject;
}
interface Textures {
  setTexture2D(t: THREE.Texture, unit: number): void;
  setTexture2DArray(t: THREE.Texture, unit: number): void;
  setTexture3D(t: THREE.Texture, unit: number): void;
  setTextureCube(t: THREE.Texture, unit: number): void;
  isReversedDepthBuffer(): boolean;
}
interface Kept {
  version: number;
  __marked?: boolean;
  /** It has changed before. */
  __varies?: boolean;
  __type?: number;
}
/** What vite.three.ts lets out of the renderer. */
interface Inside {
  state: THREE.WebGLState & {
    useProgram(p: WebGLProgram): boolean;
    setMaterial(m: THREE.Material, cw: boolean): void;
    bindTexture(target: number, t: WebGLTexture | null, unit: number): void;
  };
  textures: Textures;
  attributes: {
    get(a: unknown): { type: number; bytesPerElement: number; buffer: WebGLBuffer } | undefined;
    update(a: unknown, target: number): void;
  };
  bindingStates: {
    make(o: THREE.Object3D, m: THREE.Material, p: Program, g: THREE.BufferGeometry, elements: WebGLBuffer): Vao;
    bind(v: Vao): void;
    bare(): void;
    drop(v: Vao): void;
    age(): object;
  };
  properties: { get(o: unknown): unknown };
  environment(t: THREE.Texture | null, prefiltered: boolean): THREE.Texture | null;
  objects: { update(o: THREE.Object3D): THREE.BufferGeometry };
  info: THREE.WebGLInfo;
  camera(c: THREE.Camera): void;
  draw(
    o: THREE.Object3D,
    s: THREE.Scene,
    c: THREE.Camera,
    g: THREE.BufferGeometry,
    m: THREE.Material,
    group: unknown,
  ): void;
  lights(): { version: number; directional: LightNumbers[]; hemi: LightNumbers[] } & Record<string, unknown>;
  forget(): void;
  refresh(m: THREE.Material, p: Props, s: THREE.Scene, c: THREE.Camera): void;
}
type LightNumbers = Record<string, { x?: number; y?: number; z?: number; r?: number; g?: number; b?: number }>;

const NUMBER = 0,
  V2 = 1,
  V3 = 2,
  V4 = 3,
  COLOUR = 4,
  ROW = 5,
  ELEMENTS = 6,
  TEXTURE = 7,
  LIGHT = 8,
  /** Sent whenever its material's turn comes. */
  ALWAYS = 9;

/** One uniform's value, for all the materials that read it. */
class Cell {
  /** Goes up with every change. */
  version = 1;
  a = NaN;
  b = NaN;
  c = NaN;
  d = NaN;
  all: Float64Array | null = null;
  /** A texture's: what is bound, or null where three.js has something to do first. */
  bound: WebGLTexture | null = null;
  /** Whose it is, of those that are drawn at present. */
  mats: Mat[] = [];
  /** Only three.js writes it (Mat.steady): not looked at in every view. */
  steady = false;

  constructor(
    readonly u: THREE.IUniform,
    public kind: number,
  ) {}

  changed(): void {
    this.version++;
    for (let i = 0; i < this.mats.length; i++) this.mats[i].version++;
  }
}

// Each kind of value is read in a loop of its own: V8 then knows what it reads.
function readNumbers(list: Cell[]): void {
  for (let i = 0; i < list.length; i++) {
    const c = list[i],
      v = Number(c.u.value);
    if (c.a !== v) ((c.a = v), c.changed());
  }
}
function readV2(list: Cell[]): void {
  for (let i = 0; i < list.length; i++) {
    const c = list[i],
      v = c.u.value as THREE.Vector2;
    if (c.a !== v.x || c.b !== v.y) put(c, v.x, v.y, 0, 0);
  }
}
function readV3(list: Cell[]): void {
  for (let i = 0; i < list.length; i++) {
    const c = list[i],
      v = c.u.value as THREE.Vector3;
    if (c.a !== v.x || c.b !== v.y || c.c !== v.z) put(c, v.x, v.y, v.z, 0);
  }
}
function readV4(list: Cell[]): void {
  for (let i = 0; i < list.length; i++) {
    const c = list[i],
      v = c.u.value as THREE.Vector4;
    if (c.a !== v.x || c.b !== v.y || c.c !== v.z || c.d !== v.w) put(c, v.x, v.y, v.z, v.w);
  }
}
function readColours(list: Cell[]): void {
  for (let i = 0; i < list.length; i++) {
    const c = list[i],
      v = c.u.value as THREE.Color;
    if (c.a !== v.r || c.b !== v.g || c.c !== v.b) put(c, v.r, v.g, v.b, 0);
  }
}
function readRows(list: Cell[]): void {
  for (let i = 0; i < list.length; i++) {
    const c = list[i],
      v = c.u.value as number[],
      z = v[2] ?? 0,
      w = v[3] ?? 0;
    if (c.a !== v[0] || c.b !== v[1] || c.c !== z || c.d !== w) put(c, v[0], v[1], z, w);
  }
}
function put(c: Cell, x: number, y: number, z: number, w: number): void {
  c.a = x;
  c.b = y;
  c.c = z;
  c.d = w;
  c.changed();
}
function readElements(list: Cell[]): void {
  for (let i = 0; i < list.length; i++) {
    const c = list[i],
      e = (c.u.value as THREE.Matrix4).elements,
      to = (c.all ??= new Float64Array(e.length).fill(NaN));
    let same = true;
    for (let k = 0; k < to.length; k++) if (to[k] !== e[k]) ((to[k] = e[k]), (same = false));
    if (!same) c.changed();
  }
}
function readTextures(list: Cell[], properties: Inside["properties"]): void {
  for (let i = 0; i < list.length; i++) {
    const c = list[i];
    c.bound = null;
    const t = c.u.value as (THREE.Texture & { isVideoTexture?: boolean; isExternalTexture?: boolean }) | null;
    if (!t || t.isVideoTexture || t.isExternalTexture) continue;
    const p = properties.get(t) as { __webglTexture?: WebGLTexture; __version?: number };
    if (t.version > 0 && p.__version !== t.version && t.isRenderTargetTexture !== true) continue;
    c.bound = p.__webglTexture ?? null;
  }
}
const READ = [readNumbers, readV2, readV3, readV4, readColours, readRows, readElements, readTextures];

/** One of three.js's programs. */
class Prog {
  /** Uniforms.others when it was last drawn with here. */
  others = -1;
  /** The view its matrices are of, for what stands still. */
  still = -1;
  /** Whose numbers it has, and which version of them; the frame it was last sent its tables in. */
  mat: Mat | null = null;
  version = -1;
  frame = -1;
  /** Per uniform (its place in `uniforms.seq`): whose value it was sent last, and which version of it. */
  readonly cell: (Cell | null)[];
  readonly sent: Int32Array;
  readonly named: Named;
  constructor(
    readonly own: Program,
    readonly uniforms: Uniforms,
  ) {
    this.named = uniforms.own ?? uniforms.named();
    this.cell = uniforms.seq.map(() => null);
    this.sent = new Int32Array(uniforms.seq.length).fill(-1);
  }

  /** Nothing is known of what it was sent. */
  forget(): void {
    this.others = this.still = this.version = this.frame = -1;
    this.mat = null;
    this.cell.fill(null);
  }
}

/** A material as three.js had it ready. */
class Mat {
  checked = -1;
  good = false;
  /** Goes up when any of its numbers changes; whether they are looked at in every view; the frame it was last drawn in. */
  version = 0;
  listed = false;
  used = 0;
  /** Its uniforms but the textures: three.js's, their places in the program's, their values. */
  slots: Slot[] = [];
  places: number[] = [];
  cells: Cell[] = [];
  /** Lists of numbers and the like, sent at every turn; the tables submit.ts looks after. */
  always: { s: Slot; u: THREE.IUniform }[] = [];
  tables: Slot | null = null;
  /** Of its values those only three.js writes, when it works them out from the material's members (Inside.refresh). */
  steady: Cell[] = [];
  tex: Slot[] = [];
  texCells: Cell[] = [];
  units: number[] = [];
  targets: number[] = [];
  /** UniformsOnce sends its numbers once a frame: three.js's way through the list. */
  live = false;
  /** three.js works its numbers out from the material's members. */
  worked = false;
  lit = false;
  standard = false;
  /** Its opacity when three.js did (the one member that is set for each view: cars' shadows, under a ghost). */
  opacity = NaN;
  /** Its state as numbers, and which of all the different ones that is. */
  state: number[] = [];
  key = -1;
  /** The frame its state and three.js's numbers were worked out in. */
  frame = -1;

  constructor(
    readonly m: THREE.Material,
    readonly card: unknown,
    readonly props: Props,
    readonly prog: Prog,
    readonly list: Slot[],
    readonly of: number,
  ) {}
}

/** How a thing is drawn with one of its geometries. */
interface Dress {
  geo: THREE.BufferGeometry;
  shape: number;
  index: THREE.BufferAttribute | null;
  prog: Prog;
  age: object;
  vao: Vao;
  /** For an index: its kind, and bytes a number. */
  type: number;
  bytes: number;
  elements: WebGLBuffer | null;
}
/** A thing in the scene. */
class Rec {
  /** The dress it wore last, and all it has worn. */
  last: Dress | null = null;
  all: Dress[] = [];
  /** The culler's things: a vertex array a view, by the view's index buffer. */
  cut: { buffer: WebGLBuffer; prog: Prog; shape: number; vao: Vao }[] = [];
  /** OwnPath.cuts when they were made. */
  cuts = -1;
}

type Owned = THREE.Mesh & {
  __own?: Rec;
  __vao?: { state: Vao; geometry: THREE.BufferGeometry; program: Program; age: object };
  __cull?: {
    item: Item;
    before: THREE.Object3D["onBeforeRender"];
    after: THREE.Object3D["onAfterRender"];
    hook: THREE.Object3D["onBeforeRender"];
  };
};
type OwnedMat = THREE.Material & { __own?: Mat; __card?: unknown; __version?: number };
type Shaped = THREE.BufferGeometry & {
  __shape?: number;
  __varies?: { at: number; shape: number | undefined; list: Kept[] };
};

/** One thing to draw in a view. */
interface Entry {
  o: Owned;
  g: THREE.BufferGeometry | null;
  m: THREE.Material;
  group: unknown;
  groupOrder: number;
  order: number;
  mat: number;
  variant: number;
  z: number;
  id: number;
}
interface Item3 {
  object: THREE.Object3D;
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
  group: unknown;
  groupOrder: number;
  renderOrder: number;
  materialVariant: number;
  z: number;
  id: number;
}

const plain = THREE.Object3D.prototype.onBeforeRender as unknown,
  plainAfter = THREE.Object3D.prototype.onAfterRender as unknown,
  plainMat = THREE.Material.prototype.onBeforeRender as unknown;

/** three.js's orders (painterSortStable, reversePainterSortStable). */
function sort(list: Entry[], n: number, back: boolean): void {
  for (let i = 1; i < n; i++) {
    const e = list[i];
    let k = i - 1;
    while (k >= 0 && after(list[k], e, back)) {
      list[k + 1] = list[k];
      k--;
    }
    list[k + 1] = e;
  }
}
function after(a: Entry, b: Entry, back: boolean): boolean {
  if (a.groupOrder !== b.groupOrder) return a.groupOrder > b.groupOrder;
  if (a.order !== b.order) return a.order > b.order;
  if (!back) {
    if (a.mat !== b.mat) return a.mat > b.mat;
    if (a.variant !== b.variant) return a.variant > b.variant;
  }
  if (a.z !== b.z) return back ? a.z < b.z : a.z > b.z;
  return a.id > b.id;
}

const idOf = (m: THREE.Material): number => (m as unknown as { id: number }).id;
/** The uniforms three.js's own materials have of their own: a copy each, which only it writes. */
const BUILT_IN = new Set(
  ["basic", "lambert", "phong", "standard", "physical"].flatMap((k) =>
    Object.keys((THREE.ShaderLib as Record<string, { uniforms: object }>)[k].uniforms),
  ),
);
/** submit.ts's name for a material's tables. */
const TABLES = "__tables";
const LIGHTS = new Set(["directionalLights", "hemisphereLights"]);

export class OwnPath {
  /** For measuring (docs/handoff/ownpath.md): the culler's meshes with three.js's vertex arrays, their index buffer changed
   * round each draw as three.js's way does: then both send the same calls to the last one. */
  rebind = false;
  /** Draws made here, and left to three.js, since the start (tools). */
  drawn = 0;
  left = 0;
  /** What was left to three.js, for tools that put a map here. */
  who: Map<string, number> | null = null;
  /** For tools (tools/owncheck.ts): every draw made ready here is handed over with three.js's way of drawing it. */
  probe: ((o: THREE.Object3D, draw: () => void) => void) | null = null;

  private at: Inside | null = null;
  private stamp = 0;
  private opaque: Entry[] = [];
  private nOpaque = 0;
  private clear: Entry[] = [];
  private nClear = 0;
  private cells = new WeakMap<THREE.IUniform, Cell>();
  private progs = new WeakMap<Program, Prog>();
  /** Those drawn with since the last `drop`: each remembers a material and its values. */
  private inUse = new Set<Prog>();
  private light = new Float64Array(64);
  private lights = 0;
  private lightsVersion = -1;
  private environment: THREE.Texture | null = null;
  private fog: unknown = null;
  /** What this path has bound a unit to since three.js last drew. */
  private bound: (WebGLTexture | null)[] = [];
  private states = new Map<string, number>();
  /** All the vertex arrays made here. */
  private made: Vao[] = [];
  private arena = -1;
  private marked = (THREE.BufferAttribute as unknown as { marked?: { on: boolean; list: Kept[] } }).marked;
  private unit = 0;
  private one: Record<string, unknown>;

  constructor(
    private r: THREE.WebGLRenderer,
    private cull: Culler,
    private once: UniformsOnce,
  ) {
    const T = () => this.at!.textures;
    // (three.js gives out units as it goes: for one texture alone, the one it has)
    this.one = {
      allocateTextureUnit: () => this.unit,
      setTexture2D: (t: THREE.Texture, u: number) => T().setTexture2D(t, u),
      setTexture2DArray: (t: THREE.Texture, u: number) => T().setTexture2DArray(t, u),
      setTexture3D: (t: THREE.Texture, u: number) => T().setTexture3D(t, u),
      setTextureCube: (t: THREE.Texture, u: number) => T().setTextureCube(t, u),
      isReversedDepthBuffer: () => T().isReversedDepthBuffer(),
    };
  }

  /** Whether this three.js has the places for it (node's has not). */
  get able(): boolean {
    return !!this.marked && !!(this.r as unknown as { __inside?: Inside }).__inside;
  }

  /** Before the frame's first view. */
  start(): void {
    // (now and then: what has not shown for a while is not looked at any more)
    if (++this.frame % 300 === 0) this.relist();
  }
  private frame = 0;

  /** Before a view's list is made. */
  begin(): void {
    this.nOpaque = this.nClear = 0;
    this.marked!.on = true;
  }

  /** A mesh that shows; `variant`: three.js's number for its kind (2: an InstancedMesh). */
  push(o: THREE.Mesh, m: THREE.Material, groupOrder: number, z: number, variant: number): void {
    this.add(o, null, m, null, groupOrder, o.renderOrder, variant, z, o.id);
  }

  private add(
    o: THREE.Mesh,
    g: THREE.BufferGeometry | null,
    m: THREE.Material,
    group: unknown,
    groupOrder: number,
    order: number,
    variant: number,
    z: number,
    id: number,
  ): void {
    const back = m.transparent === true,
      list = back ? this.clear : this.opaque,
      n = back ? this.nClear++ : this.nOpaque++,
      e = list[n];
    if (e === undefined) {
      list[n] = { o, g, m, group, groupOrder, order, mat: idOf(m), variant, z, id };
      return;
    }
    e.o = o;
    e.g = g;
    e.m = m;
    e.group = group;
    e.groupOrder = groupOrder;
    e.order = order;
    e.mat = idOf(m);
    e.variant = variant;
    e.z = z;
    e.id = id;
  }

  /** three.js's list has what is no plain mesh: into this one. */
  private take(list: Item3[]): void {
    for (const i of list)
      this.add(
        i.object as THREE.Mesh,
        i.geometry,
        i.material,
        i.group,
        i.groupOrder,
        i.renderOrder,
        i.materialVariant,
        i.z,
        i.id,
      );
  }

  /** The view's draws, in three.js's order and in its place (vite.three.ts). */
  run(opaque: Item3[], clear: Item3[], scene: THREE.Scene, camera: THREE.Camera): void {
    const at = (this.r as unknown as { __inside: Inside }).__inside;
    if (at !== this.at) this.forget(at);
    if (this.arena !== this.cull.arenas) {
      this.drop();
      this.arena = this.cull.arenas;
    }
    this.take(opaque);
    this.take(clear);
    sort(this.opaque, this.nOpaque, false);
    sort(this.clear, this.nClear, true);
    this.upload(at);
    at.camera(camera);
    this.look(at, scene);
    this.bound.fill(null);
    this.cur = null;
    this.key = -1;
    this.each(this.opaque, this.nOpaque, at, scene, camera);
    this.each(this.clear, this.nClear, at, scene, camera);
    // (a list is for one view: where three.js walks a tree that has just changed by itself, there is none of ours next time)
    this.nOpaque = this.nClear = 0;
  }

  /** The vertex data that has changed, of what shows: the rest waits until it does. */
  private upload(at: Inside): void {
    const list = this.marked!.list;
    if (!list.length) return;
    for (const a of list)
      if (a.__varies !== true) {
        a.__varies = true;
        this.varying++;
      }
    this.uploadFor(this.opaque, this.nOpaque, at);
    this.uploadFor(this.clear, this.nClear, at);
    let n = 0;
    for (const a of list)
      if (a.__marked === true && at.attributes.get(a) !== undefined) list[n++] = a;
      else a.__marked = false;
    list.length = n;
  }

  /** How many pieces of vertex data have ever changed: which those of a geometry are is looked up again with it. */
  private varying = 0;
  private uploadFor(list: Entry[], n: number, at: Inside): void {
    for (let i = 0; i < n; i++) {
      const o = list[i].o,
        geo = o.geometry as Shaped;
      let v = geo.__varies;
      if (v === undefined || v.at !== this.varying || v.shape !== geo.__shape) {
        const all = [...Object.values(geo.attributes), ...(geo.index ? [geo.index] : [])].map(
          (a) => ((a as THREE.InterleavedBufferAttribute).data ?? a) as unknown as Kept,
        );
        v = geo.__varies = { at: this.varying, shape: geo.__shape, list: [...new Set(all)].filter((a) => a.__varies) };
      }
      for (let k = 0; k < v.list.length; k++) this.fresh(v.list[k], at);
      const m = o as unknown as THREE.InstancedMesh;
      if (m.isInstancedMesh !== true) continue;
      this.fresh(m.instanceMatrix as unknown as Kept, at);
      if (m.instanceColor !== null) this.fresh(m.instanceColor as unknown as Kept, at);
    }
  }

  private fresh(a: Kept, at: Inside): void {
    if (a.__marked !== true || a.__type === undefined || at.attributes.get(a) === undefined) return;
    a.__marked = false;
    // (an index is part of the vertex array that is bound)
    if (a.__type === 0x8893) at.bindingStates.bare();
    at.attributes.update(a, a.__type);
  }

  /** The values of what is drawn at present, by kind. */
  private lists: Cell[][] = Array.from({ length: ALWAYS }, () => []);
  private mats = new Set<Mat>();

  /** Its values are looked at from now on. */
  private list(mat: Mat): void {
    mat.listed = true;
    this.mats.add(mat);
    for (const c of [...mat.cells, ...mat.texCells]) {
      if (!c.mats.length) {
        if (!c.steady) this.lists[c.kind].push(c);
        if (c.kind === LIGHT) c.version = this.lights;
        else READ[c.kind]([c], this.at!.properties);
      }
      if (!c.mats.includes(mat)) c.mats.push(mat);
    }
    mat.version++;
  }

  private relist(all = false): void {
    const was = [...this.mats];
    for (const l of this.lists) l.length = 0;
    for (const m of was)
      for (const c of [...m.cells, ...m.texCells]) {
        c.mats = [];
        c.bound = null;
      }
    this.mats.clear();
    for (const m of was) {
      m.listed = false;
      if (!all && this.frame - m.used < 300 && this.valid(m)) this.list(m);
    }
  }

  /** What all materials share in this view. */
  private look(at: Inside, scene: THREE.Scene): void {
    this.stamp++;
    this.view++;
    const L = at.lights(),
      to = this.light;
    let n = 0,
      same = true;
    const put = (x: number) => {
      if (to[n] !== x) ((to[n] = x), (same = false));
      n++;
    };
    for (const l of L.directional) {
      put(l.direction.x!);
      put(l.direction.y!);
      put(l.direction.z!);
      put(l.color.r!);
      put(l.color.g!);
      put(l.color.b!);
    }
    for (const l of L.hemi) {
      put(l.direction.x!);
      put(l.direction.y!);
      put(l.direction.z!);
      put(l.skyColor.r!);
      put(l.skyColor.g!);
      put(l.skyColor.b!);
      put(l.groundColor.r!);
      put(l.groundColor.g!);
      put(l.groundColor.b!);
    }
    if (!same) this.lights++;
    const lists = this.lists;
    if (!same) for (const c of lists[LIGHT]) ((c.version = this.lights), c.mats.forEach((m) => m.version++));
    for (let k = 0; k < READ.length; k++) READ[k](lists[k], at.properties);
    this.lightsVersion = L.version;
    this.environment = scene.environment;
    this.fog = scene.fog;
  }

  private single: Cell[] = [];
  private cur: Mat | null = null;
  private key = -1;
  /** Counts views. */
  private view = 0;

  private each(list: Entry[], n: number, at: Inside, scene: THREE.Scene, camera: THREE.Camera): void {
    const gl = this.r.getContext() as GL,
      info = at.info.render,
      bind = at.bindingStates,
      inverse = camera.matrixWorldInverse,
      elements = this.cull.elements;
    for (let i = 0; i < n; i++) {
      const e = list[i],
        o = e.o,
        cull = elements === null || o.__cull === undefined || o.__cull.hook !== o.onBeforeRender ? undefined : o.__cull,
        item = cull === undefined ? null : cull.item;
      if ((o.layers.mask & camera.layers.mask) === 0) continue;
      const mat = (e.m as OwnedMat).__own,
        rec = o.__own;
      if (mat === undefined || rec === undefined || rec.cuts !== this.cuts || e.group !== null || !this.valid(mat)) {
        this.three(e, at, scene, camera);
        continue;
      }
      const before = cull === undefined ? o.onBeforeRender : cull.before;
      if ((before as unknown) !== plain) {
        before.call(o, this.r, scene, camera, o.geometry, e.m, null as unknown as THREE.Group);
        this.doubt(mat);
        if (!this.valid(mat)) {
          this.three(e, at, scene, camera, true);
          continue;
        }
      }
      const geo = o.geometry as Shaped,
        prog = mat.prog;
      let vao: Vao,
        dress: Dress | null = null;
      if (item !== null && !this.rebind) vao = this.cutOf(rec, elements!, prog, geo, o, e.m, at);
      else {
        dress = rec.last;
        if (dress === null || dress.geo !== geo) dress = this.worn(rec, geo);
        if (
          dress === null ||
          dress.prog !== prog ||
          dress.shape !== geo.__shape ||
          dress.index !== geo.index ||
          dress.age !== bind.age()
        ) {
          this.three(e, at, scene, camera, (before as unknown) !== plain);
          continue;
        }
        vao = dress.vao;
      }

      // ── the material ──
      const still = item !== null || unmoved(o.matrixWorld.elements);
      const cw = !still && o.matrixWorld.determinantAffine() < 0;
      if (this.cur !== mat) this.turn(mat, at, gl, scene, camera);
      this.cur = mat;
      const key = mat.key * 2 + (cw ? 1 : 0);
      if (this.key !== key) {
        this.key = key;
        at.state.setMaterial(e.m, cw);
      }

      // ── the thing ──
      if (!still) {
        o.modelViewMatrix.multiplyMatrices(inverse, o.matrixWorld);
        prog.uniforms.place(gl, o);
        prog.still = -1;
      } else if (prog.still !== this.view) {
        // (one place for all of these in a view)
        o.modelViewMatrix.copy(inverse);
        prog.uniforms.place(gl, o);
        prog.still = this.view;
      }
      const shaded = prog.named.shaded;
      if (shaded !== undefined) shaded.setValue(gl, o.receiveShadow, null);
      bind.bind(vao);

      if (this.probe) {
        const again = (before as unknown) !== plain;
        this.probe(o, () => this.three(e, at, scene, camera, again));
        continue;
      }
      this.drawn++;

      // ── its triangles ──
      if (item !== null) {
        const from = o !== item.mesh && item.flat >= 0 ? item.firstFlat : item.first;
        if (this.rebind) gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, elements);
        gl.drawElements(gl.TRIANGLES, item.count, gl.UNSIGNED_INT, from * 4);
        if (this.rebind && dress!.index !== null) gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, dress!.elements);
        info.calls++;
        info.triangles += item.count / 3;
      } else {
        const range = geo.drawRange,
          index = dress!.index;
        const most = index !== null ? index.count : geo.attributes.position ? geo.attributes.position.count : Infinity;
        const first = Math.max(range.start, 0),
          count = Math.min(range.start + range.count, most) - first;
        if (count >= 0 && count !== Infinity) {
          const times =
            (o as unknown as THREE.InstancedMesh).isInstancedMesh === true
              ? (o as unknown as THREE.InstancedMesh).count
              : (geo as THREE.InstancedBufferGeometry).isInstancedBufferGeometry === true
                ? instances(geo as THREE.InstancedBufferGeometry)
                : -1;
          if (times < 0) {
            if (index !== null) gl.drawElements(gl.TRIANGLES, count, dress!.type, first * dress!.bytes);
            else gl.drawArrays(gl.TRIANGLES, first, count);
          } else if (times > 0) {
            if (index !== null) gl.drawElementsInstanced(gl.TRIANGLES, count, dress!.type, first * dress!.bytes, times);
            else gl.drawArraysInstanced(gl.TRIANGLES, first, count, times);
          }
          if (times) {
            info.calls++;
            info.triangles += (Math.abs(times) * count) / 3;
          }
        }
      }
      if (mat.live) this.once.after(e.m);
      const done = cull === undefined ? o.onAfterRender : cull.after;
      if ((done as unknown) !== plainAfter)
        done.call(o, this.r, scene, camera, geo, e.m, null as unknown as THREE.Group);
    }
  }

  /** A hook has run that may have written to its own material: that is looked at again. */
  private doubt(mat: Mat): void {
    mat.checked = -1;
    for (const c of mat.cells) if (c.kind !== LIGHT) READ[c.kind]([c], this.at!.properties);
    for (const c of mat.texCells) readTextures([c], this.at!.properties);
    if (this.cur === mat) this.cur = null;
  }

  /** three.js draws it, and it is learnt from for the next time; `again`: its onBeforeRender has run here already. */
  private three(e: Entry, at: Inside, scene: THREE.Scene, camera: THREE.Camera, again = false): void {
    const o = e.o,
      g = e.g !== null && e.g === o.geometry ? e.g : at.objects.update(o);
    this.left++;
    if (this.who !== null) {
      const k = `${e.m.type} m${idOf(e.m)} ${o.name || o.parent?.name || ""}`;
      this.who.set(k, (this.who.get(k) ?? 0) + 1);
    }
    at.forget();
    if (again && o.__cull === undefined) {
      const was = o.onBeforeRender;
      o.onBeforeRender = plain as THREE.Object3D["onBeforeRender"];
      at.draw(o, scene, camera, g, e.m, e.group);
      o.onBeforeRender = was;
    } else at.draw(o, scene, camera, g, e.m, e.group);
    this.cur = null;
    this.key = -1;
    this.bound.fill(null);
    const mat = (e.m as OwnedMat).__own;
    if (mat !== undefined && (o.onBeforeRender as unknown) !== plain) this.doubt(mat);
    if (this.probe === null || o.__own === undefined || (e.m as OwnedMat).__own === undefined) this.learn(e, at);
  }

  private worn(rec: Rec, geo: THREE.BufferGeometry): Dress | null {
    for (const d of rec.all) if (d.geo === geo) return (rec.last = d);
    return null;
  }

  private cutOf(rec: Rec, buffer: WebGLBuffer, prog: Prog, geo: Shaped, o: Owned, m: THREE.Material, at: Inside): Vao {
    for (const c of rec.cut) if (c.buffer === buffer && c.prog === prog && c.shape === geo.__shape) return c.vao;
    const vao = at.bindingStates.make(o, m, prog.own, geo, buffer);
    this.made.push(vao);
    rec.cut.push({ buffer, prog, shape: geo.__shape!, vao });
    return vao;
  }

  /** What three.js has just drawn, as it had it ready. */
  private learn(e: Entry, at: Inside): void {
    const { o, m } = e,
      M = m as OwnedMat & THREE.MeshPhongMaterial;
    if (!o.isMesh || e.group !== null || M.wireframe || (o as { isSkinnedMesh?: boolean }).isSkinnedMesh) return;
    if ((o as { isBatchedMesh?: boolean }).isBatchedMesh || Object.keys(o.geometry.morphAttributes).length) return;
    if ((m.onBeforeRender as unknown) !== plainMat || (m as { uniformsGroups?: unknown[] }).uniformsGroups?.length)
      return;
    if (m.transparent && m.side === THREE.DoubleSide && !m.forceSinglePass) return;
    const props = at.properties.get(m) as Props,
      own = props.currentProgram,
      list = props.uniformsList;
    if (!own || !list) return;
    let prog = this.progs.get(own);
    if (!prog) this.progs.set(own, (prog = new Prog(own, own.getUniforms())));
    let mat = M.__own;
    if (!mat || mat.prog !== prog || mat.list !== list || mat.of !== m.version || mat.card !== M.__card) {
      const made = this.material(m, props, prog, list);
      if (!made) return;
      mat = M.__own = made;
    }
    if (o.__own === undefined || o.__own.cuts !== this.cuts) (o.__own = new Rec()).cuts = this.cuts;
    const rec = o.__own,
      v = o.__vao;
    if (!v || v.geometry !== o.geometry || v.program !== own) return;
    const index = o.geometry.index,
      kind = index && at.attributes.get(index);
    if (index && !kind) return;
    const d: Dress = {
      geo: o.geometry,
      shape: (o.geometry as Shaped).__shape!,
      index,
      prog,
      age: v.age,
      vao: v.state,
      type: kind ? kind.type : 0,
      bytes: kind ? kind.bytesPerElement : 0,
      elements: kind ? kind.buffer : null,
    };
    // (few at a time: a thing that is given a new geometry again and again has only its last ones here)
    rec.all = [d, ...rec.all.filter((x) => x.geo !== d.geo)].slice(0, 12);
    rec.last = d;
  }

  private material(m: THREE.Material, props: Props, prog: Prog, list: Slot[]): Mat | null {
    const gl = this.r.getContext() as GL;
    const mat = new Mat(m, (m as OwnedMat).__card, props, prog, list, m.version);
    const any = m as THREE.MeshPhongMaterial & { isMeshBasicMaterial?: boolean };
    mat.live = !!m.userData.live;
    mat.lit = !!(
      any.isMeshPhongMaterial ||
      (any as { isMeshLambertMaterial?: boolean }).isMeshLambertMaterial ||
      (any as { isMeshStandardMaterial?: boolean }).isMeshStandardMaterial
    );
    if (!mat.lit && !any.isMeshBasicMaterial && !(any as { isShaderMaterial?: boolean }).isShaderMaterial) return null;
    mat.worked = mat.lit || !!any.isMeshBasicMaterial || (any as { fog?: boolean }).fog === true;
    mat.standard = !!(any as { isMeshStandardMaterial?: boolean }).isMeshStandardMaterial;
    if (!mat.lit && any.envMap) return null;
    const seq = prog.uniforms.seq,
      steady = (id: Slot["id"], c: Cell) => {
        if (!mat.lit && !any.isMeshBasicMaterial) return c;
        if (BUILT_IN.has(String(id)) && c.kind !== LIGHT) ((c.steady = true), mat.steady.push(c));
        return c;
      };
    for (const s of list) {
      const u = props.uniforms[s.id];
      const target = TARGETS[s.type];
      if (target !== undefined) {
        // (a row of textures in one uniform: three.js's)
        if (s.size !== undefined) return null;
        mat.tex.push(s);
        mat.units.push(s.cache[0]);
        mat.targets.push(gl[target]);
        mat.texCells.push(steady(s.id, this.cell(u, TEXTURE)));
        continue;
      }
      if (s.id === TABLES) {
        mat.tables = s;
        continue;
      }
      const kind =
          s.seq !== undefined ? (LIGHTS.has(String(s.id)) ? LIGHT : ALWAYS) : s.size ? ALWAYS : kindOf(u.value),
        place = seq.indexOf(s);
      if (kind === ALWAYS || place < 0) mat.always.push({ s, u });
      else {
        mat.slots.push(s);
        mat.places.push(place);
        mat.cells.push(steady(s.id, this.cell(u, kind)));
      }
    }
    return mat;
  }

  private cell(u: THREE.IUniform, kind: number): Cell {
    let c = this.cells.get(u);
    if (!c) this.cells.set(u, (c = new Cell(u, kind)));
    return c;
  }

  /** The surroundings' light it takes, as three.js wants it. */
  private lightOf(mat: Mat): THREE.Texture | null {
    const own = (mat.m as THREE.MeshPhongMaterial).envMap;
    return this.at!.environment(own || this.environment, mat.standard || !own);
  }

  /** Whether three.js would draw it with the same program and the same list. */
  private valid(mat: Mat): boolean {
    if (mat.checked === this.stamp) return mat.good;
    const { m, props } = mat;
    mat.good =
      m.version === mat.of &&
      props.__version === mat.of &&
      (m as OwnedMat).__card === mat.card &&
      props.currentProgram === mat.prog.own &&
      props.uniformsList === mat.list &&
      (props.needsLights !== true || props.lightsStateVersion === this.lightsVersion) &&
      ((m as { fog?: boolean }).fog !== true || props.fog === this.fog) &&
      (mat.lit === false || props.envMap === this.lightOf(mat));
    mat.checked = this.stamp;
    return mat.good;
  }

  /** The program, and what of the material's numbers and textures it does not have. */
  private turn(mat: Mat, at: Inside, gl: GL, scene: THREE.Scene, camera: THREE.Camera): void {
    const { prog, texCells } = mat;
    if (!mat.listed) this.list(mat);
    mat.used = this.frame;
    at.state.useProgram(prog.own.program);
    if (prog.others !== prog.uniforms.others) {
      this.inUse.add(prog);
      prog.others = prog.uniforms.others;
      prog.still = -1;
      prog.mat = null;
      prog.cell.fill(null);
    }
    // (what three.js makes of a material's members, and its state: once a frame)
    if (mat.frame !== this.frame || mat.opacity !== mat.m.opacity) {
      mat.frame = this.frame;
      mat.opacity = mat.m.opacity;
      if (mat.worked) {
        at.refresh(mat.m, mat.props, scene, camera);
        for (let i = 0; i < mat.steady.length; i++) {
          this.single[0] = mat.steady[i];
          READ[mat.steady[i].kind](this.single, at.properties);
        }
        // (a shader's fog)
        if (!mat.lit) for (const c of mat.cells) if (!c.steady && c.kind < TEXTURE) READ[c.kind]([c], at.properties);
      }
      this.stateOf(mat);
    }
    const same = prog.mat === mat;
    prog.mat = mat;
    if (mat.live) this.liven(mat, gl);
    else {
      if (!same || prog.version !== mat.version) {
        prog.version = mat.version;
        this.send(mat, prog, gl);
      }
      for (let i = 0; i < mat.always.length; i++) mat.always[i].s.setValue(gl, mat.always[i].u.value, null);
    }
    if (mat.tables !== null && (!same || prog.frame !== this.frame)) mat.tables.setValue(gl, null, null);
    prog.frame = this.frame;
    const exposure = prog.named.exposure;
    if (exposure !== undefined) exposure.setValue(gl, this.r.toneMappingExposure, null);
    for (let i = 0; i < texCells.length; i++) {
      const c = texCells[i],
        unit = mat.units[i];
      // (another material's textures lie elsewhere in the same program)
      if (!same && mat.tex[i].cache[0] !== unit) {
        gl.uniform1i(mat.tex[i].addr, unit);
        mat.tex[i].cache[0] = unit;
      }
      if (c.bound === null) {
        // (none yet, or to be sent first)
        this.unit = unit;
        mat.tex[i].setValue(gl, c.u.value, this.one);
        readTextures([c], at.properties);
        this.bound[unit] = null;
      } else if (this.bound[unit] !== c.bound) {
        this.bound[unit] = c.bound;
        at.state.bindTexture(mat.targets[i], c.bound, gl.TEXTURE0 + unit);
      }
    }
  }

  private send(mat: Mat, prog: Prog, gl: GL): void {
    const { cells, places, slots } = mat,
      { cell, sent } = prog;
    for (let i = 0; i < cells.length; i++) {
      const c = cells[i],
        k = places[i];
      if (cell[k] === c && sent[k] === c.version) continue;
      cell[k] = c;
      sent[k] = c.version;
      slots[i].setValue(gl, c.u.value, null);
    }
  }

  /** One whose numbers go once a frame, or when they are replaced (submit.ts UniformsOnce). */
  private liven(mat: Mat, gl: GL): void {
    const { slots, cells, always } = mat;
    const put = (s: Slot, u: THREE.IUniform & { needsUpdate?: boolean }) => {
      if (u.needsUpdate !== false) s.setValue(gl, u.value, null);
    };
    for (let i = 0; i < slots.length; i++) put(slots[i], cells[i].u);
    for (const { s, u } of always) put(s, u);
  }

  /** Which of all states of the graphics card it is drawn in. */
  private stateOf(mat: Mat): void {
    const m = mat.m,
      s = mat.state;
    let n = 0,
      same = mat.key >= 0;
    const put = (x: number) => {
      if (s[n] !== x) ((s[n] = x), (same = false));
      n++;
    };
    put(m.side);
    put(m.transparent ? 1 : 0);
    put(m.blending);
    put(m.blendEquation);
    put(m.blendSrc);
    put(m.blendDst);
    put(m.blendEquationAlpha ?? -1);
    put(m.blendSrcAlpha ?? -1);
    put(m.blendDstAlpha ?? -1);
    put(m.premultipliedAlpha ? 1 : 0);
    put(m.depthFunc);
    put(m.depthTest ? 1 : 0);
    put(m.depthWrite ? 1 : 0);
    put(m.colorWrite ? 1 : 0);
    put(m.polygonOffset ? 1 : 0);
    put(m.polygonOffsetFactor);
    put(m.polygonOffsetUnits);
    put(m.alphaToCoverage ? 1 : 0);
    // (nobody here uses these two: a state of its own)
    put(m.stencilWrite || (m.blending === THREE.CustomBlending && m.blendAlpha !== 0) ? idOf(m) : -1);
    if (same) return;
    const k = s.join();
    let id = this.states.get(k);
    if (id === undefined) this.states.set(k, (id = this.states.size));
    mat.key = id;
  }

  /** The arena is taken down: nothing of it is held any more, and everything that stays is learnt again. Programs, uniforms and
   * cars' materials outlive arenas, so what they remember goes, too. */
  drop(): void {
    this.relist(true);
    for (const p of this.inUse) p.forget();
    this.inUse.clear();
    // (the entries are used again and again, and each still has its last thing)
    this.opaque = [];
    this.clear = [];
    this.nOpaque = this.nClear = 0;
    this.cur = null;
    this.key = -1;
    this.single = [];
    this.bound = [];
    this.environment = null;
    this.fog = null;
    // (what has not gone up yet: three.js asks each for its version when it is learnt from again)
    const list = this.marked?.list ?? [];
    for (const a of list) a.__marked = false;
    list.length = 0;
    if (this.at) for (const v of this.made) this.at.bindingStates.drop(v);
    this.made = [];
    this.cuts++;
  }
  /** Goes up when nothing known of any thing holds any more. */
  private cuts = 0;

  /** The context is another one than before. */
  private forget(at: Inside): void {
    this.at = at;
    this.made = [];
    this.cuts++;
    this.relist(true);
    this.inUse.clear();
    this.progs = new WeakMap();
    this.cells = new WeakMap();
  }
}

/** Where it was made: at the origin, neither turned nor scaled. */
const unmoved = (e: number[]): boolean =>
  e[0] === 1 &&
  e[5] === 1 &&
  e[10] === 1 &&
  e[12] === 0 &&
  e[13] === 0 &&
  e[14] === 0 &&
  e[1] === 0 &&
  e[2] === 0 &&
  e[4] === 0 &&
  e[6] === 0 &&
  e[8] === 0 &&
  e[9] === 0;

function instances(g: THREE.InstancedBufferGeometry): number {
  const most = (g as { _maxInstanceCount?: number })._maxInstanceCount;
  return most === undefined ? g.instanceCount : Math.min(g.instanceCount, most);
}

/** Samplers, by WebGL's number for their kind. */
const TARGETS: Record<number, "TEXTURE_2D" | "TEXTURE_3D" | "TEXTURE_CUBE_MAP" | "TEXTURE_2D_ARRAY"> = {
  0x8b5e: "TEXTURE_2D",
  0x8dca: "TEXTURE_2D",
  0x8dd2: "TEXTURE_2D",
  0x8b62: "TEXTURE_2D",
  0x8b5f: "TEXTURE_3D",
  0x8dcb: "TEXTURE_3D",
  0x8dd3: "TEXTURE_3D",
  0x8b60: "TEXTURE_CUBE_MAP",
  0x8dcc: "TEXTURE_CUBE_MAP",
  0x8dd4: "TEXTURE_CUBE_MAP",
  0x8dc5: "TEXTURE_CUBE_MAP",
  0x8dc1: "TEXTURE_2D_ARRAY",
  0x8dcf: "TEXTURE_2D_ARRAY",
  0x8dd7: "TEXTURE_2D_ARRAY",
  0x8dc4: "TEXTURE_2D_ARRAY",
};

function kindOf(v: unknown): number {
  if (typeof v === "number" || typeof v === "boolean") return NUMBER;
  if (v === null || v === undefined) return ALWAYS;
  const o = v as { elements?: unknown; x?: number; z?: number; w?: number; r?: number; length?: number };
  if (o.elements) return ELEMENTS;
  if (o.r !== undefined) return COLOUR;
  if (o.x !== undefined) return o.w !== undefined ? V4 : o.z !== undefined ? V3 : V2;
  return o.length !== undefined && o.length <= 4 ? ROW : ALWAYS;
}
