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
// tools/culltest.ts compares pictures with culling on and off; tools/vis.ts counts; tools/cullperf.ts times.
// `?nocull` (or cull.on = false) draws everything, for tools and for checking.
import * as THREE from "three";
import { buildTree, type Tree } from "./cullTree.ts";
import { CAMERA, ENDS, GUARD, OCC, SIDES, UMBRA, Walker, type Source } from "./cullWalk.ts";
import type { Answer, Ask } from "./cullWorker.ts";
import type { Occluder } from "./occluders.ts";
import { spots, weld } from "./weld.ts";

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

interface View {
  ok: boolean;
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
  private walker: Walker | null = null;
  private worker: Worker | null = null;
  /** Counts arenas: an answer for the last one is dropped. */
  private arena = 0;
  /** Things that move, hidden for a view that can't see any of a ball round them (follow). */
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

  /** Forgets the last arena's meshes; `occluders`: the new one's. */
  clear(occluders: Occluder[] = []): void {
    this.items = [];
    this.things = [];
    this.now = null;
    this.occluders = occluders;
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

  /** Takes over every big static mesh under `root`, one a step. */
  *add(root: THREE.Object3D): Generator<void> {
    root.updateMatrixWorld(true);
    const list: THREE.Mesh[] = [];
    const visit = (o: THREE.Object3D): void => {
      if (o.userData.moves) return;
      if ((o as THREE.Mesh).isMesh) list.push(o as THREE.Mesh);
      o.children.forEach(visit);
    };
    visit(root);
    for (const m of list) {
      const mat = m.material as THREE.Material;
      // (what is drawn many times over is not walked, but welded all the same)
      const many = (m as THREE.InstancedMesh).isInstancedMesh || m.geometry instanceof THREE.InstancedBufferGeometry;
      if (many || m.geometry.attributes.position?.count > 1000) weld(m.geometry);
      if (!isStatic(m) || !isIdentity(m.matrixWorld)) continue;
      const g = m.geometry,
        p = g.attributes.position;
      const n = Math.floor((g.index?.count ?? p.count) / 3);
      // (what is pulled forward in depth, or not tested, shows through what is in front of it: nothing hides it)
      const forward = mat.polygonOffset && mat.polygonOffsetUnits < 1;
      if (!n || !mat.depthTest || forward || p instanceof THREE.InterleavedBufferAttribute) continue;
      this.take(m, buildTree(p.array, n, g.index?.array ?? null));
      yield;
    }
  }

  /** Takes over a mesh, given the tree over its triangles. */
  take(m: THREE.Mesh, tree: Tree): void {
    const g = m.geometry;
    // (three.js sorts by the sphere's centre: the same one as before)
    if (!g.boundingSphere) g.computeBoundingSphere();
    const item: Item = {
      mesh: m,
      passes: [m, ...m.children.filter((c): c is THREE.Mesh => (c as THREE.Mesh).geometry === g)],
      tree,
      oneSided: (m.material as THREE.Material).side === THREE.FrontSide,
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
    p.onAfterRender = (...a) => {
      after.apply(p, a);
      if (this.now) info.render.triangles -= item.tree.tris - item.count / 3;
      this.now = null;
    };
  }

  /** Another mesh of the same triangles as `m`, drawn in a pass of its own (src/view/gfx/screen.ts), until leave(). */
  join(m: THREE.Mesh, p: THREE.Mesh): void {
    const item = this.items.find((i) => i.mesh === m);
    if (!item) return;
    this.hook(p, item);
    item.passes.push(p);
    this.guests.push({ item, p });
  }

  leave(): void {
    for (const { item, p } of this.guests) item.passes = item.passes.filter((q) => q !== p);
    this.guests = [];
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
    };
  }

  private makeView(): View {
    if (!this.walker) {
      this.walker = new Walker(this.items, this.occluders);
      this.fill();
      this.load();
    }
    return {
      ok: false,
      now: this.answer(),
      spare: this.answer(),
      buffer: this.indexBuffer(),
      room: 0,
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
    const sources = this.items.map(({ tree, oneSided }) => ({ tree, oneSided }));
    this.worker.postMessage({ arena: this.arena, sources, occluders: this.occluders } satisfies Ask);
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
   * for the one render that follows. */
  view(n: number, cam: THREE.PerspectiveCamera): void {
    if (!this.on || !this.items.length) return;
    const v = (this.views[n] ??= this.makeView());
    const C = v.camera,
      e = cam.matrixWorld.elements,
      p = cam.projectionMatrix.elements;
    if (C[25]) for (let k = 0; k < 3; k++) ((C[19 + k] = C[12 + k]), (C[22 + k] = -C[8 + k]));
    else for (let k = 0; k < 3; k++) ((C[19 + k] = e[12 + k]), (C[22 + k] = -e[8 + k]));
    for (let k = 0; k < 16; k++) C[k] = e[k];
    C[16] = 1 / p[0];
    C[17] = 1 / p[5];
    C[18] = cam.near;
    if (!v.ok || !this.holds(v.now.guard, C)) {
      // (the worker may have the spare arrays: these are then made anew, and its answer kept as the next spare)
      v.spare ??= this.answer();
      this.walker!.run(C, v.spare.guard, v.spare.runs, v.spare.at);
      this.holds(v.spare.guard, C);
      this.cuts++;
      this.swap(v);
    } else if (this.worn(v) && this.worker && v.spare && v.sent) {
      v.sent.set(C);
      const { guard, runs, at } = v.spare;
      this.worker.postMessage({ arena: this.arena, view: n, answer: v.spare, camera: v.sent } satisfies Ask, [
        guard.buffer,
        runs.buffer,
        at.buffer,
        v.sent.buffer,
      ]);
      v.spare = v.sent = null;
    }
    C[25] = 1;
    this.show(v);
  }

  /** View number `n` again, its camera as it was at this frame's view(). */
  again(n: number): void {
    if (this.on && this.views[n]) this.show(this.views[n]);
  }

  private show(v: View): void {
    const at = v.first;
    for (let i = 0; i < this.items.length; i++) {
      const it = this.items[i];
      it.first = at[i];
      it.count = at[i + 1] - at[i];
      it.firstFlat = v.flat[i];
      for (const p of it.passes) p.layers.mask = it.count ? 1 : 0;
    }
    this.cur = v;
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
