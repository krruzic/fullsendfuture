// Culling of the static scene, per view. Every big static mesh (the arena, the surroundings, static dressing) has a
// bounding volume tree over runs of its triangles (src/view/cullTree.ts). For each view a walk of the trees
// (src/view/cullWalk.ts) skips what is outside the frustum, faces away, or is hidden behind one of the arena's big faces
// (src/view/occluders.ts); what is left is copied, on the GPU, out of one index buffer of
// everything into the view's own. The mesh stays one three.js object with its own
// material and place in the draw order; at its draw call the view's part of that buffer is drawn instead of all of it:
// no draw more, no shader changed, the triangles in their own order, and a mesh with nothing in view not drawn at all.
// A walk is made for a guard volume, not for one frame: a capsule from the camera a few metres along its way, and a
// frustum a few degrees wider than the view. While the camera's true frustum stays inside (checked exactly, every frame)
// the answer is reused. Walks run in a worker: the next is asked for a few frames before the camera leaves the volume; only a view that
// falls out of its volume before that (a cut) is walked on the main thread, by the same code.
// Conservative by construction: bounds are padded, facing and umbra tests have margins, only faces that are really
// drawn (front-facing, beyond the near plane) occlude, a mesh whose vertex shader moves its vertices is left alone
// (`isStatic`), as is one that moves as a whole (userData.moves).
// What is pulled forward in depth (decals) is only cut by the frustum: it shows through what is in front of it. A vertex
// shader that moves its vertices no further than userData.reach (m) says so, and its boxes are that much larger.
// What is drawn many times over is src/view/herds.ts's (userData.herd); a headlight's shadow map is a view, too (lamp()).
// What stands outside a building shut but for its windows (userData.beyond, on the mesh or anything above it) is seen from inside
// through one of those or not at all (cullWalk.ts Openings): cut to what they show; what has no tree or cells of its own as a whole.
// tools/culltest.ts compares pictures with culling on and off; tools/vis.ts counts; tools/cullperf.ts times.
// `?nocull` (or cull.on = false) draws everything, for tools and for checking.
import * as THREE from "three";
import { buildTree, type Tree } from "./cullTree.ts";
import { CAMERA, ENDS, GUARD, OCC, SIDES, UMBRA, Walker, type Boxes, type Openings, type Source } from "./cullWalk.ts";
import type { Answer, Ask } from "./cullWorker.ts";
import type { Occluder } from "./occluders.ts";
import { Herding, type Herd } from "./herds.ts";
import { spots, weld } from "./weld.ts";

/** The players' views: the others (reflections, screens, lamps) draw what is drawn many times over whole. */
const PLAYERS = 4;
/** Triangles from which it pays to cut a decal, and all of a herd together: it costs the main thread some calls a draw. */
const DECAL = 600,
  HERD = 3000;
/** The culler's views the insets have (the players' are 0 to 3, the probes' from 8: src/view/probes.ts). */
export const INSET = 40;
/** The headlights' maps' (src/view/gfx/shadows.ts). */
export const BEAMS = 60;
/** The next answer is asked for this many frames before it is needed. */
const LEAD = 3;

const plain = THREE.Material.prototype.onBeforeCompile;
/** Whether a mesh's triangles stay where its position attribute and world matrix put them (nothing instanced, skinned
 * or displaced in the vertex shader). */
export function isStatic(m: THREE.Mesh): boolean {
  const g = m.geometry;
  const mat = m.material;
  if (Array.isArray(mat) || (g as THREE.InstancedBufferGeometry).isInstancedBufferGeometry) return false;
  if ((m as THREE.InstancedMesh).isInstancedMesh || (m as THREE.SkinnedMesh).isSkinnedMesh) return false;
  if (g.groups.length || g.drawRange.start !== 0 || g.drawRange.count !== Infinity) return false;
  if (Object.keys(g.morphAttributes).length || !g.attributes.position) return false;
  if (mat.onBeforeCompile !== plain) return false;
  if (mat instanceof THREE.ShaderMaterial) {
    const vs = mat.vertexShader.replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, "").replace(/\s+/g, " ");
    return (
      /gl_Position = projectionMatrix \* modelViewMatrix \* vec4\(position, 1\.0\);/.test(vs) ||
      (/vec4 mv = modelViewMatrix \* vec4\(position, 1\.0\);/.test(vs) &&
        /gl_Position = projectionMatrix \* mv;/.test(vs) &&
        !/\bmv(\.\w+)? [-+*/]?= (?!modelViewMatrix)/.test(vs.replace("vec4 mv = ", ""))) ||
      (/vec4 w = modelMatrix \* vec4\(position, 1\.0\);/.test(vs) &&
        /gl_Position = projectionMatrix \* viewMatrix \* w;/.test(vs) &&
        !/\bw(\.\w+)? [-+*/]?= /.test(vs.replace("vec4 w = ", "")))
    );
  }
  return (
    (mat instanceof THREE.MeshBasicMaterial || mat instanceof THREE.MeshLambertMaterial) &&
    !(mat as THREE.MeshLambertMaterial).displacementMap
  );
}

/** A mesh's triangles by their places alone; kept with its geometry. */
export function placesOf(g: THREE.BufferGeometry): Uint32Array | null {
  const p = g.attributes.position;
  const has = g.userData.spots as Uint32Array | undefined;
  if (has) return has;
  if (!(p instanceof THREE.BufferAttribute) || !(p.array instanceof Float32Array) || p.itemSize !== 3) return null;
  if (!p.array.length) return null;
  return (g.userData.spots = spots(p.array, g.index?.array ?? null));
}

const isIdentity = (m: THREE.Matrix4) => m.elements.every((v, i) => v === (i % 5 ? 0 : 1));

export interface Item extends Source {
  mesh: THREE.Mesh;
  /** It and its children that draw the same triangles (the arena's depth pre-pass): one list for all. */
  passes: THREE.Mesh[];
  /** three.js's own index buffer, put back after each draw (undefined: not looked up yet; null: not indexed). */
  own: WebGLBuffer | null | undefined;
  /** Where its triangles begin in the index buffer of everything (in numbers). */
  base: number;
  /** The same triangles by their places alone (weld.ts spots), for the passes that only want depth: -1: has none. */
  flat: number;
  /** The view being drawn: first index and how many; the first of the places. */
  first: number;
  firstFlat: number;
  count: number;
}

export interface Watched {
  balls: Float32Array;
  /** Where its boxes begin among all that the walker is asked about. */
  at: number;
}

interface View {
  ok: boolean;
  /** Another number with every answer. */
  turn: number;
  /** Its answer is for the camera it has now (known()). */
  sure: boolean;
  lamp: boolean;
  now: Answer;
  /** The arrays for the next answer; null while the worker has them. */
  spare: Answer | null;
  buffer: WebGLBuffer;
  /** Numbers it has room for; per item where its part begins, and last where it all ends. */
  room: number;
  first: Int32Array;
  flat: Int32Array;
  /** The camera, as the walker takes it; two, one may be with the worker. */
  camera: Float64Array;
  sent: Float64Array | null;
  /** holds()'s two measures, a frame ago. */
  used: number;
  margin: number;
}

export class Culler {
  on = true;
  items: Item[] = [];
  /** Walks taken from the worker, and made on the main thread, since the start (tools). */
  walks = 0;
  cuts = 0;
  private occluders: Occluder[] = [];
  private views: View[] = [];
  /** Every mesh's index, one after the other. */
  private all: WebGLBuffer | null = null;
  /** How many numbers that is: no view can need more. */
  private total = 0;
  /** The same for a lamp's, which only what is solid is in. */
  private solid = 0;
  private walker: Walker | null = null;
  private worker: Worker | null = null;
  /** Counts arenas: an answer for the last one is dropped. */
  private arena = 0;
  /** Things that move, hidden for a view that can't see any of a ball round them (follow). */
  private herds: Herding[] = [];
  private openings: Openings | null = null;
  /** What stands outside and is only asked about as a whole: its ball, and where its box is among those asked about. */
  private wholes: { mesh: THREE.Mesh; ball: number[]; at: number }[] = [];
  private taken = new Set<THREE.Object3D>();
  /** Things that stand still, asked about one by one (watch). */
  private watched: Watched[] = [];
  private things: { o: THREE.Object3D; r: number }[] = [];
  private hidden: THREE.Object3D[] = [];
  private guests: { item: Item; p: THREE.Mesh }[] = [];
  /** The mesh being drawn, between its onBeforeRender and onAfterRender. */
  private now: Item | null = null;
  private flat = false;
  /** The view being drawn, between view() and end(). */
  private cur: View | null = null;
  private margin = 0;
  private ctx: WebGL2RenderingContext;

  constructor(private gl: THREE.WebGLRenderer) {
    if (typeof location !== "undefined" && new URLSearchParams(location.search).has("nocull")) this.on = false;
    const ctx = (this.ctx = gl.getContext() as WebGL2RenderingContext);
    const arrays = ctx.drawArrays.bind(ctx),
      elements = ctx.drawElements.bind(ctx);
    const draw = (mode: number) => {
      const it = this.now!;
      if (it.own === undefined)
        it.own = it.mesh.geometry.index
          ? (ctx.getParameter(ctx.ELEMENT_ARRAY_BUFFER_BINDING) as WebGLBuffer | null)
          : null;
      ctx.bindBuffer(ctx.ELEMENT_ARRAY_BUFFER, this.cur!.buffer);
      elements(mode, it.count, ctx.UNSIGNED_INT, (this.flat && it.flat >= 0 ? it.firstFlat : it.first) * 4);
      // (a mesh without an index never looks at it)
      if (it.own) ctx.bindBuffer(ctx.ELEMENT_ARRAY_BUFFER, it.own);
    };
    ctx.drawArrays = (mode, first, count) => (this.now ? draw(mode) : arrays(mode, first, count));
    ctx.drawElements = (mode, count, type, at) => (this.now ? draw(mode) : elements(mode, count, type, at));
  }

  /** Another number whenever the views' index buffers are made anew; the one being drawn from, between view() and end(). */
  get arenas(): number {
    return this.arena;
  }
  get elements(): WebGLBuffer | null {
    return this.cur && this.cur.buffer;
  }
  /** Told when the last arena's meshes are forgotten (src/view/own.ts). */
  cleared: (() => void) | null = null;

  /** Forgets the last arena's meshes; `occluders`, `openings`: the new one's. */
  clear(occluders: Occluder[] = [], openings: Openings | null = null): void {
    this.cleared?.();
    this.items = [];
    this.things = [];
    this.herds = [];
    this.watched = [];
    this.wholes = [];
    this.taken.clear();
    this.now = null;
    this.occluders = occluders;
    this.openings = openings;
    this.reset();
  }

  /** The meshes changed: every answer is out of date. */
  private reset(): void {
    this.arena++;
    this.walker = null;
    // (with gaps: the reflections' views have numbers of their own, src/view/probes.ts)
    this.views.forEach((v) => this.ctx.deleteBuffer(v.buffer));
    this.ctx.deleteBuffer(this.all);
    this.all = null;
    this.views = [];
  }

  /** Takes over every big static mesh under `root` that it has not yet, one a step. */
  *add(root: THREE.Object3D): Generator<void> {
    root.updateMatrixWorld(true);
    const list: THREE.Mesh[] = [];
    const out = new Set<THREE.Mesh>();
    const visit = (o: THREE.Object3D, beyond: boolean): void => {
      beyond ||= !!this.openings && !!o.userData.beyond;
      if (o.userData.moves && !beyond) return;
      if ((o as THREE.Mesh).isMesh && !this.taken.has(o)) {
        this.taken.add(o);
        list.push(o as THREE.Mesh);
        if (beyond) out.add(o as THREE.Mesh);
      }
      for (const c of o.children) visit(c, beyond);
    };
    visit(root, false);
    for (const m of list) {
      const mat = m.material as THREE.Material;
      // (what is drawn many times over is not walked, but welded all the same)
      const many = (m as THREE.InstancedMesh).isInstancedMesh || m.geometry instanceof THREE.InstancedBufferGeometry;
      if (many || m.geometry.attributes.position?.count > 1000) weld(m.geometry);
      const beyond = out.has(m);
      if (beyond && !this.big(m)) {
        this.whole(m);
        continue;
      }
      if (!isIdentity(m.matrixWorld)) continue;
      const herd = m.userData.herd as Herd | undefined;
      if (herd) {
        const g = m.geometry as THREE.InstancedBufferGeometry;
        if (((g.index?.count ?? g.attributes.position.count) / 3) * g.instanceCount < HERD) continue;
        this.herds.push(new Herding(m, herd, beyond));
        this.reset();
        yield;
        continue;
      }
      const reach = (m.userData.reach as number | undefined) ?? 0;
      if (!reach && !isStatic(m)) continue;
      const g = m.geometry,
        p = g.attributes.position;
      const n = Math.floor((g.index?.count ?? p.count) / 3);
      // (what is pulled forward in depth, or not tested, shows through what is in front of it: nothing hides it)
      const forward = mat.polygonOffset && mat.polygonOffsetUnits < 1;
      const open = !mat.depthTest || forward;
      if (!n || (open && n < DECAL) || p instanceof THREE.InterleavedBufferAttribute) continue;
      this.take(m, buildTree(p.array, n, g.index?.array ?? null, undefined, reach), open, reach > 0, beyond);
      yield;
    }
  }

  /** The sky round it all: not drawn where no opening shows any of the outside. */
  dome(sky: THREE.Mesh): void {
    if (!this.openings) return;
    this.taken.add(sky);
    this.wholes.push({ mesh: sky, ball: [0, 0, 0, 1e5], at: 0 });
    this.reset();
  }

  /** Whether a mesh gets a tree or cells of its own (add()'s conditions). */
  private big(m: THREE.Mesh): boolean {
    const g = m.geometry,
      mat = m.material as THREE.Material,
      p = g.attributes.position;
    if (!isIdentity(m.matrixWorld)) return false;
    const n = Math.floor((g.index?.count ?? p?.count ?? 0) / 3);
    if (m.userData.herd) return n * (g as THREE.InstancedBufferGeometry).instanceCount >= HERD;
    if (!(m.userData.reach as number | undefined) && !isStatic(m)) return false;
    const open = !mat.depthTest || (mat.polygonOffset && mat.polygonOffsetUnits < 1);
    return n > 0 && !(open && n < DECAL) && !(p instanceof THREE.InterleavedBufferAttribute);
  }

  /** Something outside that is there or not as a whole: the ball its geometry says it is in, wherever it turns to. */
  private whole(mesh: THREE.Mesh): void {
    const g = mesh.geometry,
      far = 1e5;
    const s = g instanceof THREE.InstancedBufferGeometry || mesh.userData.moves ? g.boundingSphere : null;
    if (!s && !(g instanceof THREE.InstancedBufferGeometry) && !mesh.userData.moves) g.computeBoundingSphere();
    const b = s ?? (g instanceof THREE.InstancedBufferGeometry || mesh.userData.moves ? null : g.boundingSphere);
    const e = mesh.matrixWorld.elements;
    const ball = b ? [e[12], e[13], e[14], b.center.length() + b.radius] : [0, 0, 0, far];
    // (one that stands where it was made: its own ball)
    if (b && isIdentity(mesh.matrixWorld)) ball.splice(0, 4, b.center.x, b.center.y, b.center.z, b.radius);
    this.wholes.push({ mesh, ball, at: 0 });
    this.reset();
  }

  /** Takes over a mesh, given the tree over its triangles; `open`: nothing hides it; `bends`: its faces turn. */
  take(m: THREE.Mesh, tree: Tree, open = false, bends = false, beyond = false): void {
    const g = m.geometry;
    // (three.js sorts by the sphere's centre: the same one as before)
    if (!g.boundingSphere) g.computeBoundingSphere();
    const item: Item = {
      mesh: m,
      passes: [m, ...m.children.filter((c): c is THREE.Mesh => (c as THREE.Mesh).geometry === g)],
      tree,
      oneSided: (m.material as THREE.Material).side === THREE.FrontSide && !bends,
      open,
      beyond,
      own: undefined,
      base: 0,
      flat: -1,
      first: 0,
      firstFlat: 0,
      count: 0,
    };
    for (const p of item.passes) this.hook(p, item);
    this.items.push(item);
    this.reset();
  }

  /** `p` draws the item's part of the view's triangles instead of all of its own. */
  private hook(p: THREE.Mesh, item: Item): void {
    const info = this.gl.info;
    p.frustumCulled = false;
    const before = p.onBeforeRender,
      after = p.onAfterRender;
    p.onBeforeRender = (...a) => {
      before.apply(p, a);
      if (!this.cur) return;
      this.now = item;
      // (the mesh itself is drawn with everything it has; the others are the depth passes: they read places only)
      this.flat = p !== item.mesh;
    };
    // (src/view/own.ts draws the item's part by itself, unless somebody has put another in this one's place)
    (p as THREE.Mesh & { __cull?: unknown }).__cull = { item, before, after, hook: p.onBeforeRender };
    p.onAfterRender = (...a) => {
      after.apply(p, a);
      if (this.now) info.render.triangles -= item.tree.tris - item.count / 3;
      this.now = null;
    };
  }

  /** Another mesh of the same geometry as `m`, drawn in a pass of its own (src/view/gfx/screen.ts), until leave();
   * `solid`: headlights are stopped by it. False: `m` is not one of these. */
  join(m: THREE.Mesh, p: THREE.Mesh, solid = false): boolean {
    const item = this.items.find((i) => i.mesh === m);
    if (!item) return false;
    if (solid && !item.solid) {
      item.solid = true;
      this.reset();
    }
    this.hook(p, item);
    item.passes.push(p);
    this.guests.push({ item, p });
    return true;
  }

  leave(): void {
    for (const { item, p } of this.guests) item.passes = item.passes.filter((q) => q !== p);
    this.guests = [];
  }

  /** `balls` (x, y, z, radius each) stand still: known() tells of them. */
  watch(balls: Float32Array): Watched {
    const w: Watched = { balls, at: 0 };
    this.watched.push(w);
    this.reset();
    return w;
  }

  /** Which of `w` view `n` cannot see any of (1), or null where that is not known before it is drawn. */
  known(w: Watched, n: number): Uint8Array | null {
    const v = this.views[n];
    if (!this.on || !v?.sure || !this.watched.includes(w)) return null;
    return v.now.shut.subarray(w.at, w.at + w.balls.length / 4);
  }

  /** Leaves `o` and all under it out of views that can't see the ball of radius r round its origin. */
  follow(o: THREE.Object3D, r: number): void {
    this.things.push({ o, r });
  }

  private answer(): Answer {
    return {
      guard: new Float64Array(GUARD),
      runs: new Int32Array(this.walker!.most * 2),
      at: new Int32Array(this.items.length + 1),
      shut: new Uint8Array(this.boxes.size.length),
    };
  }

  /** What the walker is asked about beside the meshes: the herds' cells, then what is watched. */
  private boxes: Boxes = { box: new Float64Array(0), size: new Float64Array(0), beyond: new Uint8Array(0) };
  private gather(): void {
    let n = 0;
    for (const h of this.herds) ((h.at = n), (n += h.size.length));
    for (const w of this.watched) ((w.at = n), (n += w.balls.length / 4));
    for (const w of this.wholes) w.at = n++;
    const box = new Float64Array(n * 6),
      size = new Float64Array(n),
      beyond = new Uint8Array(n);
    for (const h of this.herds) {
      box.set(h.box, h.at * 6);
      size.set(h.size, h.at);
      if (h.beyond) beyond.fill(1, h.at, h.at + h.size.length);
    }
    for (const { at, ball: b } of this.wholes) {
      box.set([b[0], b[1], b[2], b[3], b[3], b[3]], at * 6);
      beyond[at] = 1;
    }
    for (const { at, balls } of this.watched)
      for (let i = 0; i < balls.length / 4; i++) {
        const [x, y, z, r] = balls.subarray(i * 4, i * 4 + 4);
        box.set([x, y, z, r, r, r], (at + i) * 6);
      }
    this.boxes = { box, size, beyond };
  }

  /** `n` views from number `from` on made ready, while a battle loads. */
  ready(from: number, n: number): void {
    if (this.on && this.items.length) for (let i = from; i < from + n; i++) this.views[i] ??= this.makeView(i);
  }

  private makeView(n: number): View {
    if (!this.walker) {
      this.gather();
      this.walker = new Walker(this.items, this.occluders, this.boxes, this.openings);
      this.fill();
      this.load();
    }
    const gl = this.ctx,
      buffer = this.indexBuffer();
    // A view whose camera moves has room for everything from the start (1 to 6 MB): a buffer that has to grow in the
    // battle holds the graphics process up for 10 to 20 ms on integrated graphics, a frame lost (docs/handoff/perf4-cpu.md).
    // Filled once, so that the memory is really there. (The reflections' views, up to two dozen, stand still: they
    // take what they need.)
    const room = n >= BEAMS ? this.solid : n < 4 || n >= INSET ? this.total : 0;
    if (room) {
      gl.bindBuffer(gl.COPY_READ_BUFFER, this.all);
      gl.bindBuffer(gl.COPY_WRITE_BUFFER, buffer);
      gl.bufferData(gl.COPY_WRITE_BUFFER, room * 4, gl.STATIC_DRAW);
      gl.copyBufferSubData(gl.COPY_READ_BUFFER, gl.COPY_WRITE_BUFFER, 0, 0, room * 4);
      gl.bindBuffer(gl.COPY_READ_BUFFER, null);
      gl.bindBuffer(gl.COPY_WRITE_BUFFER, null);
    }
    return {
      ok: false,
      turn: 0,
      sure: false,
      lamp: false,
      now: this.answer(),
      spare: this.answer(),
      buffer,
      room,
      first: new Int32Array(this.items.length + 1),
      flat: new Int32Array(this.items.length + 1),
      camera: new Float64Array(CAMERA),
      sent: new Float64Array(CAMERA),
      used: 0,
      margin: 0,
    };
  }

  /** The index buffer of everything. */
  private fill(): void {
    let n = 0;
    const places = this.items.map((it) => (it.passes.length > 1 ? placesOf(it.mesh.geometry) : null));
    this.items.forEach((it, i) => {
      it.base = n;
      n += it.tree.tris * 3;
      it.flat = places[i] ? n : -1;
      if (places[i]) n += it.tree.tris * 3;
    });
    this.total = n;
    this.solid = this.items.reduce((s, it) => s + (it.solid ? it.tree.tris * (it.flat < 0 ? 3 : 6) : 0), 0);
    const data = new Uint32Array(n);
    this.items.forEach((it, i) => {
      const own = it.mesh.geometry.index?.array;
      if (places[i]) data.set(places[i], it.flat);
      if (own) data.set(own, it.base);
      else for (let k = 0; k < it.tree.tris * 3; k++) data[it.base + k] = k;
    });
    const gl = this.ctx;
    this.all = this.indexBuffer();
    gl.bindBuffer(gl.COPY_WRITE_BUFFER, this.all);
    gl.bufferData(gl.COPY_WRITE_BUFFER, data, gl.STATIC_DRAW);
    gl.bindBuffer(gl.COPY_WRITE_BUFFER, null);
  }

  /** An index buffer that was one from the start: WebGL lets no other become one, and binding one is part of a vertex
   * array, so three.js's must not be the one bound. */
  private indexBuffer(): WebGLBuffer {
    const gl = this.ctx,
      was = gl.getParameter(gl.VERTEX_ARRAY_BINDING) as WebGLVertexArrayObject | null;
    const own = gl.createVertexArray(),
      b = gl.createBuffer()!;
    gl.bindVertexArray(own);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, b);
    gl.bindVertexArray(was);
    gl.deleteVertexArray(own);
    return b;
  }

  /** Gives the worker this arena's trees. */
  private load(): void {
    if (typeof Worker === "undefined") return;
    if (!this.worker) {
      const w = (this.worker = new Worker(new URL("./cullWorker.ts", import.meta.url), { type: "module" }));
      w.onmessage = (e: MessageEvent<Extract<Ask, { view: number }>>) => this.answered(e.data);
      // (without it every walk is made here)
      w.onerror = () => {
        w.terminate();
        this.worker = null;
      };
    }
    const sources = this.items.map(({ tree, oneSided, open, solid, beyond }) => ({
      tree,
      oneSided,
      open,
      solid,
      beyond,
    }));
    const { arena, occluders, boxes, openings } = this;
    this.worker.postMessage({ arena, sources, occluders, boxes, openings } satisfies Ask);
  }

  private answered(d: Extract<Ask, { view: number }>): void {
    if (d.arena !== this.arena) return;
    const v = this.views[d.view];
    v.sent = d.camera;
    v.spare = d.answer;
    // (the camera may have gone another way meanwhile)
    if (!this.holds(d.answer.guard, v.camera)) return;
    this.walks++;
    this.swap(v);
  }

  /** The spare answer becomes the view's. */
  private swap(v: View): void {
    const a = v.spare!,
      gl = this.ctx;
    v.spare = v.now;
    v.now = a;
    v.ok = true;
    v.turn = ++this.turns;
    v.used = this.used;
    v.margin = this.margin;
    const { runs, at } = a,
      last = at[this.items.length];
    let n = 0;
    this.items.forEach((it, i) => {
      for (let r = at[i]; r < at[i + 1]; r++) n += runs[r * 2 + 1] * (it.flat < 0 ? 3 : 6);
    });
    gl.bindBuffer(gl.COPY_READ_BUFFER, this.all);
    gl.bindBuffer(gl.COPY_WRITE_BUFFER, v.buffer);
    if (n > v.room) gl.bufferData(gl.COPY_WRITE_BUFFER, (v.room = Math.ceil(n * 1.3)) * 4, gl.STATIC_DRAW);
    n = 0;
    const copy = (base: number, i: number) => {
      for (let r = at[i]; r < at[i + 1]; r++) {
        const c = runs[r * 2 + 1] * 3;
        gl.copyBufferSubData(gl.COPY_READ_BUFFER, gl.COPY_WRITE_BUFFER, (base + runs[r * 2] * 3) * 4, n * 4, c * 4);
        n += c;
      }
    };
    this.items.forEach((it, i) => {
      v.first[i] = n;
      copy(it.base, i);
    });
    v.first[this.items.length] = n;
    this.items.forEach((it, i) => {
      v.flat[i] = n;
      if (it.flat >= 0) copy(it.flat, i);
    });
    gl.bindBuffer(gl.COPY_READ_BUFFER, null);
    gl.bindBuffer(gl.COPY_WRITE_BUFFER, null);
  }

  /** Works out what view number `n`'s camera (its world and projection matrices up to date) can see of every mesh,
   * for the one render that follows. `depth`: that is only its depth pass, which draws no herds: again() does. */
  view(n: number, cam: THREE.PerspectiveCamera, depth = false): void {
    this.depth = depth;
    const p = cam.projectionMatrix.elements;
    this.from(n, cam.matrixWorld.elements, 1 / p[0], 1 / p[5], cam.near, false);
  }

  /** The same for a lamp's depth map: its place and axes, the tangents of half its angles, its near plane. */
  lamp(n: number, world: THREE.Matrix4, tx: number, ty: number, near: number): void {
    this.from(n, world.elements, tx, ty, near, true);
  }

  private turns = 0;
  private depth = false;
  private from(n: number, e: number[], tx: number, ty: number, near: number, lamp: boolean): void {
    if (!this.on || !this.items.length) return;
    const v = (this.views[n] ??= this.makeView(n));
    const C = v.camera;
    v.lamp = lamp;
    if (C[25]) for (let k = 0; k < 3; k++) ((C[19 + k] = C[12 + k]), (C[22 + k] = -C[8 + k]));
    else for (let k = 0; k < 3; k++) ((C[19 + k] = e[12 + k]), (C[22 + k] = -e[8 + k]));
    for (let k = 0; k < 16; k++) C[k] = e[k];
    C[16] = tx;
    C[17] = ty;
    C[18] = near;
    if (!v.ok || !this.holds(v.now.guard, C)) {
      // (the worker may have the spare arrays: these are then made anew, and its answer kept as the next spare)
      v.spare ??= this.answer();
      this.walker!.run(C, v.spare.guard, v.spare.runs, v.spare.at, v.spare.shut, lamp);
      this.holds(v.spare.guard, C);
      this.cuts++;
      this.swap(v);
    } else if (this.worn(v) && this.worker && v.spare && v.sent) {
      v.sent.set(C);
      const { guard, runs, at, shut } = v.spare;
      this.worker.postMessage({ arena: this.arena, view: n, answer: v.spare, camera: v.sent, lamp } satisfies Ask, [
        guard.buffer,
        runs.buffer,
        at.buffer,
        shut.buffer,
        v.sent.buffer,
      ]);
      v.spare = v.sent = null;
    }
    C[25] = 1;
    v.sure = true;
    this.show(v, n);
  }

  /** View number `n` again, its camera as it was at this frame's view(). */
  again(n: number): void {
    const v = this.views[n];
    if (!this.on || !v) return;
    v.sure = this.depth = false;
    this.show(v, n);
  }

  private show(v: View, n: number): void {
    const at = v.first;
    for (let i = 0; i < this.items.length; i++) {
      const it = this.items[i];
      it.first = at[i];
      it.count = at[i + 1] - at[i];
      it.firstFlat = v.flat[i];
      for (const p of it.passes) p.layers.mask = it.count ? 1 : 0;
    }
    this.cur = v;
    if (v.lamp) return;
    if (!this.depth) {
      for (const w of this.wholes) w.mesh.layers.mask = v.now.shut[w.at] ? 0 : 1;
      if (n < PLAYERS) for (const h of this.herds) h.show(n, v.turn, v.now.shut, v.camera);
      else for (const h of this.herds) if (h.beyond) h.none(v.now.shut);
    }
    for (const { o, r } of this.things) {
      const m = o.matrixWorld.elements;
      if (!o.visible || !this.hides(v.now.guard, m[12], m[13], m[14], r)) continue;
      o.visible = false;
      this.hidden.push(o);
    }
  }

  /** After that render: any other render of the scene (a tool's, a preview's) draws every mesh whole. */
  end(): void {
    if (!this.cur) return;
    this.cur = null;
    for (const o of this.hidden) o.visible = true;
    this.hidden.length = 0;
    for (const it of this.items) for (const p of it.passes) p.layers.mask = 1;
    if (this.depth) return;
    for (const w of this.wholes) w.mesh.layers.mask = 1;
    for (const h of this.herds) h.whole();
  }

  /** Whether a ball (centre, radius) is out of sight from all of a guard: outside its frustum or in an umbra. */
  private hides(G: Float64Array, x: number, y: number, z: number, r: number): boolean {
    for (let p = SIDES; p < SIDES + 16; p += 4) if (G[p] * x + G[p + 1] * y + G[p + 2] * z + G[p + 3] < -r) return true;
    for (let o = 0, p = UMBRA; o < G[OCC]; o++) {
      const end = UMBRA + G[ENDS + o];
      while (p < end && G[p] * x + G[p + 1] * y + G[p + 2] * z + G[p + 3] >= r) p += 4;
      if (p === end) return true;
      p = end;
    }
    return false;
  }

  /** How much of the capsule's length the camera has used (holds() leaves it here). */
  private used = 0;

  /** The camera's frustum lies inside the guard volume: the eye in the capsule, the four corner rays between the
   * planes. */
  private holds(G: Float64Array, e: Float64Array): boolean {
    const sx = G[3] - G[0],
      sy = G[4] - G[1],
      sz = G[5] - G[2],
      l2 = sx * sx + sy * sy + sz * sz;
    let dx = e[12] - G[0],
      dy = e[13] - G[1],
      dz = e[14] - G[2];
    let t = l2 > 0 ? (dx * sx + dy * sy + dz * sz) / l2 : 0;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    dx -= sx * t;
    dy -= sy * t;
    dz -= sz * t;
    const off = (dx * dx + dy * dy + dz * dz) / (G[6] * G[6]);
    if (off > 1) return false;
    this.used = Math.max(t, off);
    const tx = e[16],
      ty = e[17];
    let least = 1;
    for (let i = SIDES; i < SIDES + 16; i += 4) {
      const a = G[i],
        b = G[i + 1],
        c = G[i + 2];
      const f = -(a * e[8] + b * e[9] + c * e[10]),
        r = (a * e[0] + b * e[1] + c * e[2]) * tx,
        u = (a * e[4] + b * e[5] + c * e[6]) * ty;
      // (the least of the four corners)
      const m = f - (r < 0 ? -r : r) - (u < 0 ? -u : u);
      if (m < least) least = m;
    }
    this.margin = least;
    return least >= 1e-4;
  }

  /** After holds(): at this pace the camera leaves the volume within LEAD frames. */
  private worn(v: View): boolean {
    const du = this.used - v.used,
      dm = v.margin - this.margin;
    v.used = this.used;
    v.margin = this.margin;
    return this.used + du * LEAD > 1 || this.margin - dm * LEAD < 0;
  }
}
