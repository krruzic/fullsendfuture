// What a battle leaves on the arena (docs/handoff/battlemarks.md): burns, craters, bullet pocks, glazed floor. A mark is
// cut out of the arena's own collision triangles (a box round the hit, turned to the surface), so it lies on slopes and
// steps, ends where the surface ends and never hangs over an edge; a blast near a corner marks each face it reached. All
// of them live in one vertex buffer, two rings of it (big marks, bullet pocks), the oldest written over.
// A mark multiplies what is there: a share of the lit floor, so it is right at every hour, in shade and under
// headlights, and lane paint stays readable through it. What glows, and what shines wet, is a second draw of the same
// triangles that adds. Everything runs on the fx clock: a mark born later than the clock says does not show.
import * as THREE from "three";
import { Mat } from "../../sim/arena.ts";
import { closestOnTri, Surface, type CollisionWorld } from "../../sim/collide.ts";
import type { World } from "../../sim/world.ts";
import { oozeDepth } from "../../sim/arenas/ooze.ts";
import { art, uploadOnce } from "../art.ts";
import { noiseTexture } from "../noise.ts";
import { isParked } from "../parkedAt.ts";
import { rnd } from "../rand.ts";
import { Loose, type Ground } from "./ground.ts";
import { M, TILES } from "./marksPixels.ts";
import { fxAmbient, FX_TIME, fxTime, fxSize } from "./sprites.ts";

/** The atlas's tiles, in order (marksPixels.ts). */
export const enum Mark {
  Blast = 0,
  Blast2 = 1,
  Glaze = 2,
  Pits = 3,
  Crater = 4,
  Pock = 5,
  Scuff = 6,
  Burn = 7,
  Strike = 8,
  Chip = 9,
}

export interface MarkLook {
  tile: Mark;
  /** Half its size (m). */
  r: number;
  /** Seconds it lasts, the last tenth of them fading. */
  life: number;
  /** How strong, 0..1. */
  k: number;
  /** What stays hot in it: linear colour, and the seconds it takes to fall to a third. */
  hot?: readonly [number, number, number];
  tau?: number;
}

const FIRE = [2.2, 0.55, 0.08] as const;
export const MARKS = {
  rocket: { tile: Mark.Blast, r: 3.9, life: 150, k: 0.95, hot: FIRE, tau: 1.2 },
  missile: { tile: Mark.Strike, r: 1.8, life: 120, k: 0.85, hot: FIRE, tau: 0.8 },
  grenade: { tile: Mark.Pits, r: 2.1, life: 130, k: 0.9, hot: FIRE, tau: 0.8 },
  mine: { tile: Mark.Crater, r: 2.7, life: 150, k: 1, hot: FIRE, tau: 1.6 },
  car: { tile: Mark.Blast2, r: 4.6, life: 150, k: 0.9, hot: FIRE, tau: 2 },
  meteor: { tile: Mark.Blast, r: 5.4, life: 150, k: 0.95 },
  pit: { tile: Mark.Crater, r: 3.6, life: 150, k: 1, hot: FIRE, tau: 5 },
  wreck: { tile: Mark.Burn, r: 2.5, life: 150, k: 0.95, hot: [1.3, 0.3, 0.04], tau: 6 },
  plasma: { tile: Mark.Glaze, r: 1.15, life: 120, k: 0.95, hot: [1.0, 0.33, 0.05], tau: 8 },
  burst: { tile: Mark.Strike, r: 1.6, life: 90, k: 0.75, hot: FIRE, tau: 0.6 },
  sonic: { tile: Mark.Scuff, r: 7.5, life: 60, k: 0.8 },
  bullet: { tile: Mark.Pock, r: 0.27, life: 75, k: 0.9, hot: FIRE, tau: 0.35 },
} satisfies Record<string, MarkLook>;

/** By preset: how many big marks, bullet pocks; whether the glow, the shine and the faint marks are there. */
const LEVELS: Record<string, { big: number; small: number; full: boolean }> = {
  mobile: { big: 20, small: 0, full: false },
  low: { big: 32, small: 0, full: false },
  medium: { big: 70, small: 160, full: true },
  high: { big: 140, small: 420, full: true },
  ultra: { big: 140, small: 420, full: true },
};

/** Floats a vertex: place, atlas uv, (born, end, tau, strength), kind of ground, hot. */
const STRIDE = 13;
/** Vertices: the pocks' ring first, then the big marks'. */
const SMALL = 3600,
  BIG = 10800;
/** The most one mark may take. */
const MOST = 1500;
/** A face more than 45 degrees off the mark's own would stretch it. */
const ALONG = 0.7;

/** Kinds of ground, as the shader's tables have them. */
const enum On {
  Hard = 0,
  Clay = 1,
  Snow = 2,
  Ice = 3,
  Grass = 4,
}

const VERT = /* glsl */ `
uniform float uTime;
uniform float fogNear;
uniform float fogFar;
uniform float fogDensity;
attribute vec2 aUv;
attribute vec4 aLife;
attribute float aOn;
attribute vec3 aHot;
varying vec2 vUv;
varying vec3 vP;
varying vec4 vSoot;
varying vec4 vOpen;
varying vec4 vBits;
varying vec4 vHot;
// (shares of the lit surface: soot; laid open: a chipped slab, damp clay, ground under snow, dark water in ice, earth
// under turf; bits thrown about)
const vec3 SOOT[5] = vec3[5](vec3(0.17, 0.16, 0.155), vec3(0.22, 0.2, 0.18), vec3(0.17, 0.15, 0.13), vec3(0.12, 0.13, 0.14), vec3(0.22, 0.2, 0.17));
const vec3 OPEN[5] = vec3[5](vec3(0.5, 0.48, 0.46), vec3(0.42, 0.37, 0.33), vec3(0.3, 0.19, 0.12), vec3(0.05, 0.11, 0.15), vec3(1.45, 0.72, 0.95));
const vec3 BITS[5] = vec3[5](vec3(1.7, 1.66, 1.6), vec3(0.45, 0.4, 0.36), vec3(0.34, 0.22, 0.14), vec3(1.7, 1.7, 1.7), vec3(1.4, 0.7, 0.9));
// (how far the heat opened it beyond the hole itself; how wet that shines)
const vec2 MELT[5] = vec2[5](vec2(0.0, 0.0), vec2(0.15, 0.0), vec2(0.62, 0.3), vec2(0.6, 0.6), vec2(0.42, 0.0));
void main() {
  float age = uTime - aLife.x;
  if (age < 0.0 || uTime >= aLife.y) { gl_Position = vec4(0.0, 0.0, -2.0, 1.0); return; }
  float fade = aLife.w * smoothstep(0.0, 0.12, age) * smoothstep(0.0, 0.1 * (aLife.y - aLife.x), aLife.y - uTime);
  int on = int(aOn + 0.5);
  vec4 mv = viewMatrix * vec4(position, 1.0);
  float fd = -mv.z;
  fade *= 1.0 - (fogDensity > 0.0 ? 1.0 - exp(-fogDensity * fogDensity * fd * fd) : smoothstep(fogNear, fogFar, fd));
  vUv = aUv;
  vP = position;
  vSoot = vec4(SOOT[on], fade);
  vOpen = vec4(OPEN[on], MELT[on].x);
  vBits = vec4(BITS[on], MELT[on].y);
  vHot = vec4(aHot, aLife.z > 0.0 ? exp(-age / aLife.z) : 0.0);
  #ifdef ADDS
  if (vHot.w * (aHot.r + aHot.g + aHot.b) < 0.03 && MELT[on].y == 0.0) { gl_Position = vec4(0.0, 0.0, -2.0, 1.0); return; }
  #endif
  gl_Position = projectionMatrix * mv;
}`;

const FRAG = /* glsl */ `
uniform sampler2D tMarks;
uniform sampler2D tNoise;
uniform vec3 uAmbient;
varying vec2 vUv;
varying vec3 vP;
varying vec4 vSoot;
varying vec4 vOpen;
varying vec4 vBits;
varying vec4 vHot;
void main() {
  vec4 t = texture2D(tMarks, vUv);
  vec3 n = texture2D(tNoise, vP.xz * 0.62 + vP.y * vec2(0.53, 0.37)).rgb;
  float open = smoothstep(0.36, 0.64, t.g + vOpen.w * smoothstep(0.3, 0.85, t.r) + (n.b - 0.5) * 0.34);
  #ifdef ADDS
  vec3 c = vHot.rgb * vHot.w * t.b * (0.5 + n.g);
  if (vBits.w > 0.0) {
    vec3 nor = normalize(cross(dFdx(vP), dFdy(vP)) + vec3(n.r - 0.5, 0.0, n.g - 0.5) * 1e-4);
    float f = 1.0 - abs(dot(nor, normalize(cameraPosition - vP)));
    c += uAmbient * vBits.w * open * (0.04 + 0.7 * f * f * f * f) * smoothstep(0.35, 0.6, n.r);
  }
  gl_FragColor = vec4(c * vSoot.w, 0.0);
  #else
  float soot = t.r * (0.72 + 0.5 * n.g);
  vec3 f = mix(vec3(1.0), vSoot.rgb, min(soot, 1.0) * (1.0 - 0.6 * open * step(0.3, vOpen.w)));
  f = mix(f, vOpen.rgb * (0.7 + 0.6 * n.r), open);
  f = mix(f, vBits.rgb, smoothstep(0.35, 0.7, t.a) * 0.85);
  gl_FragColor = vec4(mix(vec3(1.0), f, vSoot.w), 1.0);
  #endif
}`;

let atlas: THREE.DataTexture | null = null;
function marksTexture(): THREE.DataTexture {
  if (atlas) return atlas;
  atlas = new THREE.DataTexture(art().marks, M, M, THREE.RGBAFormat);
  atlas.generateMipmaps = true;
  atlas.minFilter = THREE.LinearMipmapLinearFilter;
  atlas.magFilter = THREE.LinearFilter;
  atlas.anisotropy = 4;
  atlas.needsUpdate = true;
  uploadOnce(atlas);
  return atlas;
}

function material(adds: boolean): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    defines: adds ? { ADDS: "" } : {},
    uniforms: {
      uTime: FX_TIME,
      uAmbient: { value: fxAmbient() },
      tMarks: { value: marksTexture() },
      tNoise: { value: noiseTexture() },
      fogColor: { value: new THREE.Color() },
      fogNear: { value: 1 },
      fogFar: { value: 2000 },
      fogDensity: { value: 0 },
    },
    vertexShader: VERT,
    fragmentShader: FRAG,
    fog: true,
    transparent: true,
    depthWrite: false,
    blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation,
    blendSrc: adds ? THREE.OneFactor : THREE.DstColorFactor,
    blendDst: adds ? THREE.OneFactor : THREE.ZeroFactor,
    blendSrcAlpha: THREE.ZeroFactor,
    blendDstAlpha: THREE.OneFactor,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -4,
  });
}

interface Placed {
  at: number;
  n: number;
  end: number;
  /** The battle's time it was made at. */
  when: number;
  x: number;
  y: number;
  z: number;
  r: number;
}

/** A stretch of the buffer, written round and round. */
class Ring {
  marks: Placed[] = [];
  private head: number;
  constructor(
    private from: number,
    private to: number,
    private drop: (m: Placed) => void,
    private soon: (m: Placed) => void,
  ) {
    this.head = from;
  }

  /** Room for `n` vertices, `max` marks at most: the oldest make way. */
  room(n: number, max: number): number {
    const L = this.marks;
    if (this.head + n > this.to) {
      while (L.length && L[0].at >= this.head) this.drop(L.shift()!);
      this.head = this.from;
    }
    while (L.length && L[0].at < this.head + n && L[0].at + L[0].n > this.head) this.drop(L.shift()!);
    while (L.length && L.length >= max) this.drop(L.shift()!);
    const at = this.head;
    this.head += n;
    // (those next in line begin to fade, so that none goes at a stroke)
    const line = this.head + (this.to - this.from) * 0.08;
    for (let i = 0; i < L.length && i < 24; i++)
      if (i < L.length - max * 0.93 || (L[i].at >= this.head && L[i].at < line)) this.soon(L[i]);
    return at;
  }
}

interface Face {
  d: number;
  /** The blast's foot on the plane, and the plane's normal. */
  x: number;
  y: number;
  z: number;
  nx: number;
  ny: number;
  nz: number;
  /** It stands up from the first face: a wall, not a kerb. */
  high: boolean;
}

/** Sutherland and Hodgman, one half space at a time, in the mark's own axes. */
let poly = new Float64Array(96),
  next = new Float64Array(96);
function cut(n: number, a: number, b: number, c: number, d: number): number {
  let m = 0;
  for (let i = 0; i < n; i++) {
    const p = i * 3,
      q = ((i + 1) % n) * 3;
    const sp = poly[p] * a + poly[p + 1] * b + poly[p + 2] * c + d,
      sq = poly[q] * a + poly[q + 1] * b + poly[q + 2] * c + d;
    if (sp >= 0) {
      next[m * 3] = poly[p];
      next[m * 3 + 1] = poly[p + 1];
      next[m * 3 + 2] = poly[p + 2];
      m++;
    }
    if (sp >= 0 !== sq >= 0) {
      const t = sp / (sp - sq);
      for (let k = 0; k < 3; k++) next[m * 3 + k] = poly[p + k] + (poly[q + k] - poly[p + k]) * t;
      m++;
    }
  }
  [poly, next] = [next, poly];
  return m;
}

export class BattleMarks {
  readonly root = new THREE.Group();
  private data = new Float32Array((SMALL + BIG) * STRIDE);
  private buf: THREE.InterleavedBuffer;
  private geo = new THREE.BufferGeometry();
  private adds: THREE.Mesh;
  private level = LEVELS.high;
  private small: Ring;
  private big: Ring;
  private W: CollisionWorld;
  /** Which triangles take no mark: not drawn, liquid, lit, pads, parked cars, what moves. */
  private bare: Uint8Array;
  private seen: Uint32Array;
  private pass = 0;
  private list: number[] = [];
  private out = new Float32Array(MOST * STRIDE);
  private used = 0;
  /** Until when the adding draw has something to add, and when the last mark is gone. */
  private hotUntil = 0;
  private until = 0;
  private lastPocks: THREE.Vector3[] = [0, 1, 2, 3].map(() => new THREE.Vector3(1e9, 0, 0));
  private pockN = 0;

  constructor(
    private world: World,
    private ground: Ground,
  ) {
    const arena = world.arena;
    this.W = arena.world;
    this.seen = new Uint32Array(this.W.count);
    this.bare = Uint8Array.from(arena.col, (t, i) => {
      const s = t.surface,
        liquid = s === Surface.Ice && !arena.world.rink;
      return t.hidden || liquid || s === Surface.Pad || s === Surface.Launch || t.mat === Mat.Glow || t.mat === Mat.Boost || i >= this.W.dynFrom || isParked(t) ? 1 : 0; // prettier-ignore
    });
    this.buf = new THREE.InterleavedBuffer(this.data, STRIDE).setUsage(THREE.DynamicDrawUsage);
    let off = 0;
    for (const [name, n] of [
      ["position", 3],
      ["aUv", 2],
      ["aLife", 4],
      ["aOn", 1],
      ["aHot", 3],
    ] as const) {
      this.geo.setAttribute(name, new THREE.InterleavedBufferAttribute(this.buf, n, off));
      off += n;
    }
    this.geo.setDrawRange(0, 3);
    const drop = (m: Placed) => this.ends(m, -1),
      soon = (m: Placed) => void (m.end > fxTime() + 5 && this.ends(m, fxTime() + 5));
    this.small = new Ring(0, SMALL, drop, soon);
    this.big = new Ring(SMALL, SMALL + BIG, drop, soon);
    const meshes = [false, true].map((adds) => {
      const mesh = new THREE.Mesh(this.geo, material(adds));
      mesh.frustumCulled = mesh.matrixAutoUpdate = mesh.visible = false;
      mesh.renderOrder = adds ? 1.2 : 1.1;
      this.root.add(mesh);
      return mesh;
    });
    this.adds = meshes[1];
  }

  setQuality(id: string): void {
    this.level = LEVELS[id] ?? LEVELS.high;
  }

  /** The picture goes back to battle time `to`, and what happened since will be told again: its marks go. */
  back(to: number): void {
    for (const ring of [this.small, this.big]) {
      for (const m of ring.marks) if (m.when > to) this.ends(m, -1);
      ring.marks = ring.marks.filter((m) => m.when <= to);
    }
    for (const p of this.lastPocks) p.set(1e9, 0, 0);
  }

  /** Every mark gone at once (tools; a match starts with none). */
  clear(): void {
    for (const { marks } of [this.small, this.big]) for (const m of marks.splice(0)) this.ends(m, -1);
  }

  /** For the tools and the tests. */
  get count(): { big: number; small: number; bytes: number } {
    return { big: this.big.marks.length, small: this.small.marks.length, bytes: this.data.byteLength };
  }

  private dirty(at: number, n: number): void {
    // (nobody may be drawing: a clip steps many times between two pictures)
    if (this.buf.updateRanges.length > 60) {
      this.buf.clearUpdateRanges();
      this.buf.addUpdateRange(0, this.data.length);
    } else this.buf.addUpdateRange(at * STRIDE, n * STRIDE);
    this.buf.needsUpdate = true;
  }

  private ends(m: Placed, end: number): void {
    m.end = end;
    // (the shader fades over the last tenth of the life it is told)
    const now = fxTime();
    for (let i = m.at; i < m.at + m.n; i++) {
      const o = i * STRIDE;
      this.data[o + 6] = end;
      if (end > now) this.data[o + 5] = Math.min(this.data[o + 5], end - 50);
    }
    this.dirty(m.at, m.n);
  }

  /** The arena's triangles in the cells round a point (its grid, read as it is). */
  private near(x: number, z: number, r: number): number[] {
    const W = this.W,
      L = this.list,
      stamp = ++this.pass;
    L.length = 0;
    for (let row = W["row"](z - r); row <= W["row"](z + r); row++)
      for (let col = W["col"](x - r); col <= W["col"](x + r); col++)
        for (const i of W["cells"][row * W.cols + col]) {
          if (this.seen[i] === stamp || this.bare[i]) continue;
          this.seen[i] = stamp;
          L.push(i);
        }
    return L;
  }

  /** Something went off at a point: a mark on every face it reached, each the slice of the blast that face cut. */
  blast(look: MarkLook, x: number, y: number, z: number, scale = 1): void {
    const R = look.r * scale * fxSize,
      reach = R * 0.72;
    const v = this.W.verts,
      nm = this.W.normals;
    const at = { x, y, z };
    const faces: Face[] = [];
    for (const i of this.near(x, z, reach)) {
      const o = i * 9,
        nx = nm[i * 3],
        ny = nm[i * 3 + 1],
        nz = nm[i * 3 + 2];
      const s = (x - v[o]) * nx + (y - v[o + 1]) * ny + (z - v[o + 2]) * nz;
      // (behind it, the blast never met it)
      if (s > reach || s < -0.05) continue;
      const [a, b, c] = [0, 3, 6].map((k) => ({ x: v[o + k], y: v[o + k + 1], z: v[o + k + 2] }));
      const p = closestOnTri(at, a, b, c),
        d = Math.hypot(p.x - x, p.y - y, p.z - z);
      if (d > reach) continue;
      const f = { d, x: x - nx * s, y: y - ny * s, z: z - nz * s, nx, ny, nz, high: false };
      const same = faces.findIndex((q) => q.nx * nx + q.ny * ny + q.nz * nz > 0.85);
      if (same < 0) faces.push(f);
      else if (d < faces[same].d) faces[same] = f;
    }
    if (!faces.length) return;
    faces.sort((a, b) => a.d - b.d);
    const first = faces[0];
    const from = { x: x + first.nx * 0.3, y: y + first.ny * 0.3, z: z + first.nz * 0.3 };
    const seen = faces.filter(
      (f, i) =>
        i === 0 ||
        (i < 5 && this.W.clear(from, { x: f.x + f.nx * 0.12, y: f.y + f.ny * 0.12, z: f.z + f.nz * 0.12 })), // prettier-ignore
    );
    for (const f of seen) f.high = this.stands(f, R);
    for (const f of seen.slice(0, 3)) {
      // (a kerb's side is too low to be worth one of its own)
      if (f !== first && !f.high && Math.abs(f.ny) < 0.5) continue;
      const r = Math.sqrt(R * R - f.d * f.d);
      this.lay(look, f, r, look.k * (1 - 0.45 * (f.d / R)), seen);
    }
  }

  /** Whether a face goes on for more than a kerb's height on the side the blast was. */
  private stands(f: Face, r: number): boolean {
    if (Math.abs(f.ny) > 0.7) return true;
    const v = this.W.verts,
      nm = this.W.normals;
    let lo = Infinity,
      hi = -Infinity;
    for (const i of this.near(f.x, f.z, r * 0.5)) {
      if (nm[i * 3] * f.nx + nm[i * 3 + 1] * f.ny + nm[i * 3 + 2] * f.nz < 0.85) continue;
      const o = i * 9;
      if (Math.abs((v[o] - f.x) * f.nx + (v[o + 1] - f.y) * f.ny + (v[o + 2] - f.z) * f.nz) > 0.3) continue;
      lo = Math.min(lo, v[o + 1], v[o + 4], v[o + 7]);
      hi = Math.max(hi, v[o + 1], v[o + 4], v[o + 7]);
    }
    return hi - lo > 0.8;
  }

  /** One mark on the surface at a point, facing `n`. */
  put(look: MarkLook, x: number, y: number, z: number, nx: number, ny: number, nz: number, scale = 1): void {
    this.lay(look, { d: 0, x, y, z, nx, ny, nz, high: false }, look.r * scale * fxSize, look.k, null);
  }

  /** A bullet's pock; a stream on one spot leaves one. */
  pock(look: MarkLook, x: number, y: number, z: number, nx: number, ny: number, nz: number): void {
    if (this.lastPocks.some((p) => Math.hypot(p.x - x, p.y - y, p.z - z) < 0.2)) return;
    this.lastPocks[this.pockN++ % 4].set(x, y, z);
    const l = this.pockN % 2 ? look : { ...look, tile: Mark.Chip };
    this.lay(l, { d: 0, x, y, z, nx, ny, nz, high: false }, look.r * (0.75 + 0.5 * rnd()) * fxSize, look.k, null);
  }

  private lay(look: MarkLook, f: Face, r: number, k: number, faces: Face[] | null): void {
    const tiny = look.r < 0.5,
      ring = tiny ? this.small : this.big,
      max = tiny ? this.level.small : this.level.big;
    if (!max || r < 0.05 || (!this.level.full && look.tile === Mark.Scuff)) return;
    const pools = this.world.spec.arena.ooze;
    if (pools?.some((p) => Math.hypot(f.x - p.at[0], f.z - p.at[1]) < 13 && oozeDepth(p, f.x, f.z) < r * 0.4)) return;
    // (ground that is black already takes less: a favourite corner does not become a hole)
    if (!tiny) {
      let on = 0;
      for (const m of ring.marks)
        if (Math.hypot(m.x - f.x, m.y - f.y, m.z - f.z) < 0.4 * (m.r + r) && m.r < r * 3) on++;
      k /= 1 + 0.4 * on;
    }
    // the mark's axes: turned at random round the normal
    const { nx, ny, nz } = f;
    const a = rnd() * Math.PI * 2,
      side = Math.abs(ny) < 0.95;
    let tx = side ? nz : 1,
      ty = 0,
      tz = side ? -nx : 0;
    const dn = tx * nx + ty * ny + tz * nz;
    tx -= nx * dn;
    ty -= ny * dn;
    tz -= nz * dn;
    const tl = Math.hypot(tx, ty, tz);
    ((tx /= tl), (ty /= tl), (tz /= tl));
    let bx = ny * tz - nz * ty,
      by = nz * tx - nx * tz,
      bz = nx * ty - ny * tx;
    const ca = Math.cos(a),
      sa = Math.sin(a);
    [tx, ty, tz, bx, by, bz] = [tx * ca + bx * sa, ty * ca + by * sa, tz * ca + bz * sa, bx * ca - tx * sa, by * ca - ty * sa, bz * ca - tz * sa]; // prettier-ignore
    const v = this.W.verts,
      nm = this.W.normals,
      deep = Math.max(tiny ? 0.12 : 0.35, r * 0.24) / r;
    const now = fxTime(),
      life = look.life * (0.85 + 0.3 * rnd()),
      hot = this.level.full ? look.hot : undefined;
    const [ox, oy, size] = TILES[look.tile];
    const O = this.out;
    let n = 0,
      wet = false;
    // (a sphere round the box: the grid is on the ground plane)
    const span = r * 1.42;
    for (const i of this.near(f.x, f.z, span)) {
      const o = i * 9,
        mx = nm[i * 3],
        my = nm[i * 3 + 1],
        mz = nm[i * 3 + 2];
      if (mx * nx + my * ny + mz * nz < ALONG) continue;
      for (let j = 0; j < 3; j++) {
        const dx = (v[o + j * 3] - f.x) / r,
          dy = (v[o + j * 3 + 1] - f.y) / r,
          dz = (v[o + j * 3 + 2] - f.z) / r;
        poly[j * 3] = dx * tx + dy * ty + dz * tz;
        poly[j * 3 + 1] = dx * bx + dy * by + dz * bz;
        poly[j * 3 + 2] = dx * nx + dy * ny + dz * nz;
      }
      let c = cut(3, 1, 0, 0, 1);
      if (c) c = cut(c, -1, 0, 0, 1);
      if (c) c = cut(c, 0, 1, 0, 1);
      if (c) c = cut(c, 0, -1, 0, 1);
      if (c) c = cut(c, 0, 0, 1, deep);
      if (c) c = cut(c, 0, 0, -1, deep);
      // (nothing gets through a wall the blast stood in front of)
      if (faces)
        for (const w of faces) {
          if (w === f || !w.high || !c) continue;
          const d = ((f.x - w.x) * w.nx + (f.y - w.y) * w.ny + (f.z - w.z) * w.nz) / r;
          c = cut(c, w.nx * tx + w.ny * ty + w.nz * tz, w.nx * bx + w.ny * by + w.nz * bz, w.nx * nx + w.ny * ny + w.nz * nz, d + 0.02); // prettier-ignore
        }
      if (c < 3 || n + (c - 2) * 3 > MOST) continue;
      let ux = 0,
        uy = 0,
        uz = 0;
      for (let j = 0; j < c; j++) {
        const p = poly[j * 3] * r,
          q = poly[j * 3 + 1] * r,
          s = poly[j * 3 + 2] * r;
        next[j * 3] = f.x + tx * p + bx * q + nx * s + mx * 0.015;
        next[j * 3 + 1] = f.y + ty * p + by * q + ny * s + my * 0.015;
        next[j * 3 + 2] = f.z + tz * p + bz * q + nz * s + mz * 0.015;
        ux += next[j * 3] / c;
        uy += next[j * 3 + 1] / c;
        uz += next[j * 3 + 2] / c;
      }
      const kind = my > 0.5 ? this.ground.kind(i, ux, uy, uz) : Loose.None;
      if (kind === Loose.Water) continue;
      const on =
        kind === Loose.Clay
          ? On.Clay
          : kind === Loose.Snow
            ? On.Snow
            : kind === Loose.Ice
              ? On.Ice
              : kind === Loose.Grass
                ? On.Grass
                : On.Hard;
      wet ||= on === On.Snow || on === On.Ice;
      for (let j = 1; j < c - 1; j++)
        for (const g of [0, j, j + 1]) {
          const w = n++ * STRIDE;
          O[w] = next[g * 3];
          O[w + 1] = next[g * 3 + 1];
          O[w + 2] = next[g * 3 + 2];
          O[w + 3] = (ox + (poly[g * 3] * 0.5 + 0.5) * size) / M;
          O[w + 4] = (oy + (poly[g * 3 + 1] * 0.5 + 0.5) * size) / M;
          O[w + 5] = now;
          O[w + 6] = now + life;
          O[w + 7] = hot ? look.tau! : 0;
          O[w + 8] = k;
          O[w + 9] = on;
          O[w + 10] = hot?.[0] ?? 0;
          O[w + 11] = hot?.[1] ?? 0;
          O[w + 12] = hot?.[2] ?? 0;
        }
    }
    if (!n) return;
    const at = ring.room(n, max);
    ring.marks.push({ at, n, end: now + life, when: this.world.time, x: f.x, y: f.y, z: f.z, r });
    this.data.set(O.subarray(0, n * STRIDE), at * STRIDE);
    this.dirty(at, n);
    this.used = Math.max(this.used, at + n);
    this.geo.setDrawRange(0, this.used);
    this.until = Math.max(this.until, now + life);
    if (this.level.full && (hot || wet)) this.hotUntil = Math.max(this.hotUntil, now + (wet ? life : look.tau! * 4));
  }

  update(): void {
    const now = fxTime();
    this.root.children[0].visible = now < this.until;
    this.adds.visible = now < this.hotUntil;
    // (those that have faded: their room is free, their triangles are points already)
    for (const { marks } of [this.small, this.big]) while (marks.length && marks[0].end <= now) marks.shift();
  }
}
