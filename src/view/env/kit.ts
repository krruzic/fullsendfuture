// The surroundings kit (src/view/surround.ts): what each outdoor arena's world beyond the walls is built from. Deco
// only, never collides. Static pieces are vertex-coloured triangles with their light baked at build (a sky / ground
// hemisphere, the arena's moon or sun, nearby lamps with falloff, a little ground AO), merged into a few sector meshes
// (so a view culls what is behind it) drawn by one shader that also draws facade windows procedurally (lit / dark
// per cell, floor bands, storefronts; averaged out when a cell gets small, so no shimmer). Far away: silhouette rings
// (a band of mountains or skyline whose outline, snow, forest, windows come from the fragment shader), layered at a
// few radii for parallax. Moving and blinking lights (traffic, gondolas, aviation lamps, warnings) are one instanced
// draw of soft sprites on segments; steam and snow one instanced particle draw. Distance fades toward the arena's
// fog near and the sky's horizon far (atmospheric depth).
import * as THREE from "three";
import { airFollows, DAY_GLSL, DAY_U, DAYLIGHT } from "../day/relight.ts";
import { GLOW } from "../glow.ts";
import { dressing, TEX } from "../assets.ts";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import shopData from "../../../data/shops.json" with { type: "json" };
import { SHOPS } from "../arenaTextures.ts";
import { SURF_GLSL } from "./surfaces.ts";
import { as, ENV_GLSL, envL, envUniforms, green, layerFor, tagOf, type EnvLayer } from "./envTex.ts";

export type V3 = [number, number, number];
export const lin = (c: string): V3 => {
  const k = new THREE.Color(c).convertSRGBToLinear();
  return [k.r, k.g, k.b];
};
export const mul = (a: V3, s: number): V3 => {
  const c: V3 = [a[0] * s, a[1] * s, a[2] * s],
    t = tagOf(a);
  return t ? as(t, c) : c;
};

/** Seeded random (the same world every load: the arena-select loops are deterministic). */
export function rng(seed: number): () => number {
  let s = seed % 2147483647 || 1;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

/** Facade window styles (aFac.z); 0 = plain wall. */
export const Win = {
  None: 0,
  Office: 1,
  Flats: 2,
  Shops: 3,
  Plant: 4,
  Lodge: 5,
  Glass: 6,
  OfficeHi: 7,
  FlatsHi: 8,
  /** A tower seen from a few hundred metres: a curtain wall, ribbon windows or stone piers (by the building's
   * seed), lit by tenancy (runs of bays on a floor), dark floors, the sky in the dark glass. */
  Tower: 9,
} as const;
/** The close-up facades' modules (m): an office curtain wall's bay and storey, a block of flats' (Win.OfficeHi / FlatsHi:
 * mullions, spandrels, blinds, rooms drawn behind the glass by interior mapping). */
export const HI = { officeBay: 1.5, officeStorey: 3.9, flatBay: 3.6, flatStorey: 3.1 };
/** Steel surface styles (aFac.z, drawn in the same shader): corrugated cladding (ribs along v, panel joints every
 * 6 m, streaks), a corrugated roof deck (ribs along u), floor grating, hangar door leaves (cladding + stiffeners). */
export const Steel = { Clad: 10, Deck: 11, Grate: 12, Door: 13 } as const;

/** Street-level shops (Win.Shops) draw fronts from the shopfront atlas (data/shops.json): a face is cut into whole
 * fronts (~6.25 m), each picked from its index and the face's seed (shopOf, the same in the shader), so the 3D
 * awnings (shopRow) match the front they hang over. */
export const SHOP_W = shopData.cell.w,
  SHOP_H = shopData.cell.h;
const shopSeed = (s: number) => Math.floor(Math.abs(s) * 7.31) % 997;
export const shopOf = (i: number, sd: number) => (i * 7 + sd * 13) % shopData.shops.length;

export interface Lamp {
  p: V3;
  /** Linear colour x strength (lit at 1 m ~ col). */
  col: V3;
  /** Soft radius (m). */
  r: number;
  /** A downlight (high-bay): what is above it only gets a little of it. */
  down?: boolean;
}
export interface Bake {
  sky: V3;
  ground: V3;
  /** Toward the moon / sun, its colour. */
  key?: { dir: V3; col: V3 };
  lamps?: Lamp[];
  /** Ground height for the contact AO (m). */
  floor?: number;
  /** A flat readability floor added everywhere (like the arena's fill). */
  fill?: V3;
  /** Ground bounce falls off with height (m: halves at this height above the floor). */
  groundFall?: number;
}

type Opt = {
  emit?: boolean;
  fac?: [number, number];
  ao?: number[];
  sub?: number;
  /** The material (envTex.ts) where the colour doesn't carry one. */
  tex?: EnvLayer;
  /** Where the texture starts across a -> b and a -> d (m): faces that go on round a curve. */
  uv0?: [number, number];
};

const SECTORS = 6;

/** A sector's vertices, in arrays that double as they fill. */
class Verts {
  n = 0;
  pos = new Float32Array(3 * 256);
  col = new Float32Array(4 * 256);
  fac = new Float32Array(4 * 256);
  /** With a day and a night (DAYLIGHT): the bare colour and how much sky and ground reach it (square roots), the normal
   * and what the light on it is (1 the hour's, on the lamps' `col`; 0 `col` is a lamp or paint in a light of its own). */
  alb = new Uint8Array(4 * 256);
  nor = new Int8Array(4 * 256);
  /** Makes room for `k` more vertices. */
  room(k: number): void {
    if ((this.n + k) * 3 <= this.pos.length) return;
    const more = (a: Float32Array) => {
      const b = new Float32Array(a.length * 2);
      b.set(a);
      return b;
    };
    this.pos = more(this.pos);
    this.col = more(this.col);
    this.fac = more(this.fac);
    const a = new Uint8Array(this.alb.length * 2),
      n = new Int8Array(this.nor.length * 2);
    a.set(this.alb);
    n.set(this.nor);
    this.alb = a;
    this.nor = n;
  }
}
/** Builder.quad's grid of vertices: position, colour, facade, openness (12 numbers each, 13 x 13 at most). */
const GRID = new Float64Array(12 * 169);
const LIT = new Float64Array(3);
/** Of the light at that point: what the lamps give, its share of the open (0..1), the ground's fall-off with height. */
const PART = new Float64Array(5);
const rt = (x: number) => Math.round(Math.sqrt(Math.min(1, Math.max(0, x))) * 255);
const NO_LAMPS: Lamp[] = [];
const FLAT = [0, 1, 2, 0, 2, 3],
  FLIP = [0, 2, 1, 0, 3, 2];

/** Vertex-coloured, baked triangles in angular sectors (one draw each, culled per view). */
export class Builder {
  private sec = Array.from({ length: SECTORS }, () => new Verts());
  tris = 0;
  constructor(public bake: Bake) {}

  // the bake's lamps binned on a 48 m grid by their reach (a lamp list of hundreds, a light() call a vertex):
  // lamps pushed to bake.lamps later are binned as they come, in order, so the sums are the same as a plain loop
  // (per bake: Melee builds its hangar under one bake and the airfield under another with the same builder; with one
  // set of bins the second bake's lamps were never binned and the apron's masts lit nothing)
  private binsOf = new WeakMap<Bake, { bins: Map<number, Lamp[]>; binned: number }>();
  private near(x: number, z: number): Lamp[] | undefined {
    const all = this.bake.lamps;
    if (!all) return undefined;
    let st = this.binsOf.get(this.bake);
    if (!st) this.binsOf.set(this.bake, (st = { bins: new Map(), binned: 0 }));
    const C = 48;
    for (; st.binned < all.length; st.binned++) {
      const L = all[st.binned];
      const R = L.r * 8;
      for (let i = Math.floor((L.p[0] - R) / C); i <= Math.floor((L.p[0] + R) / C); i++)
        for (let j = Math.floor((L.p[2] - R) / C); j <= Math.floor((L.p[2] + R) / C); j++) {
          const k = i * 4096 + j;
          const bin = st.bins.get(k);
          if (bin) bin.push(L);
          else st.bins.set(k, [L]);
        }
    }
    return st.bins.get(Math.floor(x / C) * 4096 + Math.floor(z / C));
  }

  light(p: V3, n: V3): V3 {
    this.lightAt(p[0], p[1], p[2], n[0], n[1], n[2]);
    return [LIT[0], LIT[1], LIT[2]];
  }

  /** The light at a point facing n, into LIT. */
  private lightAt(px: number, py: number, pz: number, nx: number, ny: number, nz: number): void {
    const B = this.bake;
    const up = 0.5 + 0.5 * ny;
    const gf = B.groundFall ? 1 / (1 + Math.max(0, (py - (B.floor ?? 0)) / B.groundFall) ** 2) : 1;
    let r = B.sky[0] * up + B.ground[0] * (1 - up) * gf,
      g = B.sky[1] * up + B.ground[1] * (1 - up) * gf,
      b = B.sky[2] * up + B.ground[2] * (1 - up) * gf;
    const r0 = r,
      g0 = g,
      b0 = b;
    let kr = 0,
      kg = 0,
      kb = 0;
    if (B.key) {
      const d = Math.max(0, nx * B.key.dir[0] + ny * B.key.dir[1] + nz * B.key.dir[2]);
      r += kr = B.key.col[0] * d;
      g += kg = B.key.col[1] * d;
      b += kb = B.key.col[2] * d;
    }
    for (const L of this.near(px, pz) ?? NO_LAMPS) {
      const dx = L.p[0] - px,
        dy = L.p[1] - py,
        dz = L.p[2] - pz;
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 > L.r * L.r * 64) continue;
      const d = Math.sqrt(d2) || 1;
      const lam = Math.max(0, (nx * dx + ny * dy + nz * dz) / d) * 0.8 + 0.2;
      let f = (lam / (d2 / (L.r * L.r) + 1)) * Math.max(0, 1 - d / (L.r * 8));
      if (L.down && py > L.p[1] - 0.3) f *= 0.12;
      r += L.col[0] * f;
      g += L.col[1] * f;
      b += L.col[2] * f;
    }
    const ao = 0.55 + 0.45 * Math.min(1, Math.max(0, (py - (B.floor ?? 0)) / 5));
    const f = B.fill;
    LIT[0] = r * ao + (f ? f[0] : 0);
    LIT[1] = g * ao + (f ? f[1] : 0);
    LIT[2] = b * ao + (f ? f[2] : 0);
    PART[0] = (r - r0 - kr) * ao;
    PART[1] = (g - g0 - kg) * ao;
    PART[2] = (b - b0 - kb) * ao;
    PART[3] = ao;
    PART[4] = gf;
  }

  /** The sector a triangle goes to, by the angle of its centre (the sums of its corners' x and z). */
  private sector(sx: number, sz: number): Verts {
    const a = Math.atan2(sz / 3, sx / 3);
    const v = this.sec[Math.min(SECTORS - 1, Math.floor(((a + Math.PI) / (Math.PI * 2)) * SECTORS))];
    v.room(3);
    this.tris++;
    return v;
  }

  /** Day and night: a vertex's bare colour, share of the open, ground share, normal, and whether the hour lights it. */
  private bare(
    v: Verts,
    r: number,
    g: number,
    b: number,
    open: number,
    gf: number,
    n: readonly number[],
    k: number,
  ): void {
    const i = v.n * 4;
    v.alb[i] = rt(r);
    v.alb[i + 1] = rt(g);
    v.alb[i + 2] = rt(b);
    v.alb[i + 3] = rt(open);
    v.nor[i] = Math.round(n[0] * 127);
    v.nor[i + 1] = Math.round(n[1] * 127);
    v.nor[i + 2] = Math.round(n[2] * 127);
    // (> 0: the hour's light, the ground's share of it; -127: a lamp; -64: paint in a flat light of its own)
    v.nor[i + 3] = k > 0 ? Math.max(1, Math.round(gf * 127)) : k === 0 ? -127 : -64;
  }

  private tri(ps: V3[], cs: number[][], fs: number[][], bs?: number[][]): void {
    const v = this.sector(ps[0][0] + ps[1][0] + ps[2][0], ps[0][2] + ps[1][2] + ps[2][2]);
    for (let i = 0; i < 3; i++, v.n++) {
      for (let k = 0; k < 3; k++) v.pos[v.n * 3 + k] = ps[i][k];
      for (let k = 0; k < 4; k++) {
        v.col[v.n * 4 + k] = cs[i][k];
        v.fac[v.n * 4 + k] = fs[i][k];
      }
      const q = bs?.[i];
      if (q) this.bare(v, q[0], q[1], q[2], q[3], q[4], [q[5], q[6], q[7]], 1);
    }
  }

  /** A quad a b c d facing `want` (flipped if needed), subdivided so the vertex light has resolution. Facade
   * windows: fac = [style, seed]; u runs a -> b (m), v up from a's height. */
  quad(a: V3, b: V3, c: V3, d: V3, alb: V3, want: V3 | null, o: Opt = {}): void {
    const u: V3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]],
      v: V3 = [d[0] - a[0], d[1] - a[1], d[2] - a[2]];
    let n: V3 = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const l = Math.hypot(n[0], n[1], n[2]) || 1;
    n = [n[0] / l, n[1] / l, n[2] / l];
    let flip = false;
    if (want && n[0] * want[0] + n[1] * want[1] + n[2] * want[2] < 0) {
      flip = true;
      n = [-n[0], -n[1], -n[2]];
    }
    const sub = o.sub ?? 14;
    const hu = Math.hypot(u[0], u[1], u[2]),
      hv = Math.hypot(v[0], v[1], v[2]);
    const nu = Math.max(1, Math.min(12, Math.ceil(hu / sub))),
      nv = Math.max(1, Math.min(12, Math.ceil(hv / sub)));
    const ao = o.ao;
    const lu = Math.hypot(u[0], u[2]) > 0.01 ? hu : 0;
    // shops carry the face's length (dm) and seed packed in w, so the fronts fit the face
    const fac = o.fac;
    const fw = fac ? (fac[0] === Win.Shops ? Math.round(lu * 10) * 1000 + shopSeed(fac[1]) : fac[1]) : 0;
    const flat = Math.abs(n[1]) > 0.7;
    const [nx, ny, nz] = n;
    // the material: its layer goes in the colour's w (+ 1; 0 = none), its coordinates in the facade's x, y (walls: along
    // the face and up; flat faces: the plan), carried on from face to face where they lie in one plane
    const lay =
      o.emit && !o.tex ? -1 : o.tex ? envL(o.tex) : layerFor(alb, fac ? fac[0] : 0, fac ? fac[1] : 0, hu, hv, flat);
    const hl = Math.hypot(nx, nz) || 1;
    const tx = flat ? 1 : nz / hl,
      tz = flat ? 0 : -nx / hl;
    const wx = flat ? 0 : ny * tz,
      wy = flat ? 0 : hl,
      wz = flat ? 1 : -ny * tx;
    const uv0 = o.uv0;
    const day = DAYLIGHT.on,
      lamp = o.emit && Math.max(alb[0], alb[1], alb[2]) > 0.55;
    let at = 0;
    for (let j = 0; j <= nv; j++)
      for (let i = 0; i <= nu; i++, at += 12) {
        const s = i / nu,
          t = j / nv;
        // bilinear over the four corners
        const wa = (1 - s) * (1 - t),
          wb = s * (1 - t),
          wc = s * t,
          wd = (1 - s) * t;
        for (let k = 0; k < 3; k++) GRID[at + k] = wa * a[k] + wb * b[k] + wc * c[k] + wd * d[k];
        if (o.emit) {
          for (let k = 0; k < 3; k++) GRID[at + 3 + k] = alb[k];
        } else {
          const occ = ao ? wa * ao[0] + wb * ao[1] + wc * ao[2] + wd * ao[3] : wa * 1 + wb * 1 + wc * 1 + wd * 1;
          this.lightAt(GRID[at], GRID[at + 1], GRID[at + 2], nx, ny, nz);
          for (let k = 0; k < 3; k++) GRID[at + 3 + k] = alb[k] * (day ? PART[k] : LIT[k]) * occ;
          GRID[at + 11] = occ * PART[3];
        }
        GRID[at + 6] = lay + 1;
        // facade coordinates: along a -> b and up for walls; along a -> b and a -> d for flat faces
        GRID[at + 7] = fac ? s * (lu || hu) : uv0 ? uv0[0] + s * hu : GRID[at] * tx + GRID[at + 2] * tz;
        GRID[at + 8] = fac
          ? flat
            ? t * hv
            : GRID[at + 1] - a[1]
          : uv0
            ? uv0[1] + t * hv
            : GRID[at] * wx + GRID[at + 1] * wy + GRID[at + 2] * wz;
        GRID[at + 9] = fac ? fac[0] : 0;
        GRID[at + 10] = fw;
      }
    const ord = flip ? FLIP : FLAT;
    const row = (nu + 1) * 12;
    for (let j = 0; j < nv; j++)
      for (let i = 0; i < nu; i++) {
        const q0 = j * row + i * 12;
        const corner = (k: number) => (k === 0 ? q0 : k === 1 ? q0 + 12 : k === 2 ? q0 + row + 12 : q0 + row);
        for (let t = 0; t < 6; t += 3) {
          const k0 = corner(ord[t]),
            k1 = corner(ord[t + 1]),
            k2 = corner(ord[t + 2]);
          const v = this.sector(GRID[k0] + GRID[k1] + GRID[k2], GRID[k0 + 2] + GRID[k1 + 2] + GRID[k2 + 2]);
          for (let c = 0; c < 3; c++, v.n++) {
            const g = c === 0 ? k0 : c === 1 ? k1 : k2;
            for (let k = 0; k < 3; k++) v.pos[v.n * 3 + k] = GRID[g + k];
            for (let k = 0; k < 4; k++) {
              v.col[v.n * 4 + k] = GRID[g + 3 + k];
              v.fac[v.n * 4 + k] = GRID[g + 7 + k];
            }
            if (day)
              this.bare(v, alb[0], alb[1], alb[2], o.emit ? 1 : GRID[g + 11], PART[4], n, o.emit ? (lamp ? 0 : -1) : 1);
          }
        }
      }
  }

  /** A box on the ground at (x, y0, z), size w x h x d, turned yaw (rad) about y. faces: subset of "xXzZYy" (y = the underside). Facade
   * windows on the side faces when fac is given (seed per face added). */
  box(
    x: number,
    y0: number,
    z: number,
    w: number,
    h: number,
    d: number,
    yaw: number,
    alb: V3,
    o: { faces?: string; fac?: [number, number]; top?: V3; emit?: boolean; sub?: number; tex?: EnvLayer } = {},
  ): void {
    const c = Math.cos(yaw),
      s = Math.sin(yaw);
    const P = (sx: number, sy: number, sz: number): V3 => {
      const lx = (sx * w) / 2,
        lz = (sz * d) / 2;
      return [x + lx * c + lz * s, y0 + sy * h, z - lx * s + lz * c];
    };
    const ax: V3 = [c, 0, -s],
      az: V3 = [s, 0, c];
    const faces = o.faces ?? "xXzZY";
    const f = (k: number) => (o.fac ? ([o.fac[0], o.fac[1] + k * 0.137] as [number, number]) : undefined);
    const base = { emit: o.emit, sub: o.sub, tex: o.tex };
    if (faces.includes("Z"))
      this.quad(P(-1, 0, 1), P(1, 0, 1), P(1, 1, 1), P(-1, 1, 1), alb, az, { ...base, fac: f(0) });
    if (faces.includes("z"))
      this.quad(P(1, 0, -1), P(-1, 0, -1), P(-1, 1, -1), P(1, 1, -1), alb, mul(az, -1), { ...base, fac: f(1) });
    if (faces.includes("X"))
      this.quad(P(1, 0, 1), P(1, 0, -1), P(1, 1, -1), P(1, 1, 1), alb, ax, { ...base, fac: f(2) });
    if (faces.includes("x"))
      this.quad(P(-1, 0, -1), P(-1, 0, 1), P(-1, 1, 1), P(-1, 1, -1), alb, mul(ax, -1), { ...base, fac: f(3) });
    if (faces.includes("Y"))
      this.quad(P(-1, 1, -1), P(1, 1, -1), P(1, 1, 1), P(-1, 1, 1), o.top ?? alb, [0, 1, 0], {
        ...base,
        tex: o.top ? undefined : o.tex,
      });
    if (faces.includes("y")) this.quad(P(-1, 0, -1), P(1, 0, -1), P(1, 0, 1), P(-1, 0, 1), alb, [0, -1, 0], base);
  }

  /** A surface of revolution about (x, z): profile [r, y] from bottom to top, seg sides; caps the top if wanted. */
  lathe(
    x: number,
    z: number,
    prof: [number, number][],
    seg: number,
    alb: V3,
    o: { top?: V3; emit?: boolean; fac?: [number, number]; tex?: EnvLayer } = {},
  ) {
    const chord = 2 * Math.max(...prof.map((p) => p[0])) * Math.sin(Math.PI / seg);
    let up = prof[0][1];
    for (let k = 0; k < prof.length - 1; k++) {
      const [r0, y0] = prof[k],
        [r1, y1] = prof[k + 1];
      if (k) up += Math.hypot(r0 - prof[k - 1][0], y0 - prof[k - 1][1]);
      for (let i = 0; i < seg; i++) {
        const a0 = (i / seg) * Math.PI * 2,
          a1 = ((i + 1) / seg) * Math.PI * 2,
          am = (a0 + a1) / 2;
        const P = (a: number, r: number, y: number): V3 => [x + Math.cos(a) * r, y, z + Math.sin(a) * r];
        const nr = y1 - y0,
          ny = r0 - r1;
        const want: V3 = [Math.cos(am) * nr, ny, Math.sin(am) * nr];
        this.quad(P(a0, r0, y0), P(a1, r0, y0), P(a1, r1, y1), P(a0, r1, y1), alb, want, {
          emit: o.emit,
          sub: 40,
          fac: o.fac,
          tex: o.tex,
          uv0: [i * chord, up],
        });
      }
    }
    if (o.top) {
      const [r, y] = prof[prof.length - 1];
      for (let i = 0; i < seg; i++) {
        const a0 = (i / seg) * Math.PI * 2,
          a1 = ((i + 1) / seg) * Math.PI * 2;
        const p0: V3 = [x + Math.cos(a0) * r, y, z + Math.sin(a0) * r],
          p1: V3 = [x + Math.cos(a1) * r, y, z + Math.sin(a1) * r];
        this.quad([x, y, z], p0, p1, [x, y, z], o.top, [0, 1, 0], { sub: 1e3 });
      }
    }
  }

  /** A bar of square section (half width w) between two points. */
  bar(p: V3, q: V3, w: number, alb: V3, emit = false): void {
    const t: V3 = [q[0] - p[0], q[1] - p[1], q[2] - p[2]];
    const L = Math.hypot(...t) || 1;
    t[0] /= L;
    t[1] /= L;
    t[2] /= L;
    const ref: V3 = Math.abs(t[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
    let s1: V3 = [t[1] * ref[2] - t[2] * ref[1], t[2] * ref[0] - t[0] * ref[2], t[0] * ref[1] - t[1] * ref[0]];
    const l1 = Math.hypot(...s1);
    s1 = [s1[0] / l1, s1[1] / l1, s1[2] / l1];
    const s2: V3 = [s1[1] * t[2] - s1[2] * t[1], s1[2] * t[0] - s1[0] * t[2], s1[0] * t[1] - s1[1] * t[0]];
    const at = (o: V3, a: number, b: number): V3 => [
      o[0] + (s1[0] * a + s2[0] * b) * w,
      o[1] + (s1[1] * a + s2[1] * b) * w,
      o[2] + (s1[2] * a + s2[2] * b) * w,
    ];
    for (const [a, b, c, d] of [
      [1, 1, 1, -1],
      [-1, -1, -1, 1],
      [-1, 1, 1, 1],
      [1, -1, -1, -1],
    ]) {
      const n: V3 = [(s1[0] * (a + b)) / 2 + (s2[0] * (c + d)) / 2, 0, 0];
      n[1] = (s1[1] * (a + b)) / 2 + (s2[1] * (c + d)) / 2;
      n[2] = (s1[2] * (a + b)) / 2 + (s2[2] * (c + d)) / 2;
      // (`emit`: a thin bar in a light of its own, not a lamp: still steel)
      const plain = tagOf(alb) === "none" || (emit && Math.max(...alb) > 0.9);
      const tex = plain ? undefined : (tagOf(alb) ?? "steel");
      this.quad(at(p, a, c), at(q, a, c), at(q, b, d), at(p, b, d), alb, n, {
        emit,
        sub: 1e3,
        tex: tex === "none" ? undefined : tex,
        uv0: [p[0] + p[2] + a, a * w],
      });
    }
  }

  /** A round tube (duct, pipe, tank) between two points, radius r, seg sides, open ends unless caps. */
  tube(
    p: V3,
    q: V3,
    r: number,
    seg: number,
    alb: V3,
    o: { emit?: boolean; caps?: boolean; tex?: EnvLayer } = {},
  ): void {
    const t: V3 = [q[0] - p[0], q[1] - p[1], q[2] - p[2]];
    const L = Math.hypot(...t) || 1;
    const d: V3 = [t[0] / L, t[1] / L, t[2] / L];
    const ref: V3 = Math.abs(d[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
    let a: V3 = [d[1] * ref[2] - d[2] * ref[1], d[2] * ref[0] - d[0] * ref[2], d[0] * ref[1] - d[1] * ref[0]];
    const la = Math.hypot(...a);
    a = [a[0] / la, a[1] / la, a[2] / la];
    const c: V3 = [a[1] * d[2] - a[2] * d[1], a[2] * d[0] - a[0] * d[2], a[0] * d[1] - a[1] * d[0]];
    const ring = (o: V3, k: number): V3 => {
      const an = (k / seg) * Math.PI * 2,
        ca = Math.cos(an) * r,
        sa = Math.sin(an) * r;
      return [o[0] + a[0] * ca + c[0] * sa, o[1] + a[1] * ca + c[1] * sa, o[2] + a[2] * ca + c[2] * sa];
    };
    for (let k = 0; k < seg; k++) {
      const am = ((k + 0.5) / seg) * Math.PI * 2;
      const n: V3 = [
        a[0] * Math.cos(am) + c[0] * Math.sin(am),
        a[1] * Math.cos(am) + c[1] * Math.sin(am),
        a[2] * Math.cos(am) + c[2] * Math.sin(am),
      ];
      const tag = tagOf(alb);
      const tex = o.emit || tag === "none" ? o.tex : (o.tex ?? tag ?? (r > 1.2 ? "tank" : "galv"));
      this.quad(ring(p, k), ring(q, k), ring(q, k + 1), ring(p, k + 1), alb, n, {
        emit: o.emit,
        sub: 30,
        tex,
        uv0: [p[0], k * 2 * r * Math.sin(Math.PI / seg)],
      });
      if (o.caps)
        for (const [e, s] of [
          [p, -1],
          [q, 1],
        ] as [V3, number][])
          this.quad(e, ring(e, k), ring(e, k + 1), e, alb, mul(d, s), { emit: o.emit, sub: 1e3, tex });
    }
  }

  /** A heightfield over a rectangle (cells of `cell` m), coloured per vertex, skipping cells where keep() is false. */
  terrain(
    x0: number,
    z0: number,
    x1: number,
    z1: number,
    cell: number,
    h: (x: number, z: number) => number,
    alb: (x: number, z: number, y: number, slope: number) => V3,
    keep: (x: number, z: number) => boolean = () => true,
  ): void {
    const nx = Math.ceil((x1 - x0) / cell),
      nz = Math.ceil((z1 - z0) / cell);
    for (let j = 0; j < nz; j++)
      for (let i = 0; i < nx; i++) {
        const xa = x0 + i * cell,
          za = z0 + j * cell;
        if (!keep(xa + cell / 2, za + cell / 2)) continue;
        const ps: V3[] = [
          [xa, 0, za],
          [xa + cell, 0, za],
          [xa + cell, 0, za + cell],
          [xa, 0, za + cell],
        ];
        for (const p of ps) p[1] = h(p[0], p[2]);
        const bs: number[][] = [];
        const cols = ps.map((p) => {
          const e = 1;
          const nxv = h(p[0] - e, p[2]) - h(p[0] + e, p[2]),
            nzv = h(p[0], p[2] - e) - h(p[0], p[2] + e);
          const l = Math.hypot(nxv, 2 * e, nzv);
          const n: V3 = [nxv / l, (2 * e) / l, nzv / l];
          const a = alb(p[0], p[2], p[1], 1 - n[1]);
          const L = this.light([p[0], p[1] + 5, p[2]], n);
          bs.push([a[0], a[1], a[2], PART[3], PART[4], ...n]);
          return DAYLIGHT.on
            ? [a[0] * PART[0], a[1] * PART[1], a[2] * PART[2], 0]
            : [a[0] * L[0], a[1] * L[1], a[2] * L[2], 0];
        });
        // (one material a cell, the middle's)
        const m = alb(xa + cell / 2, za + cell / 2, h(xa + cell / 2, za + cell / 2), 0),
          t = tagOf(m);
        for (const q of cols)
          q[3] = 1 + (t ? (t === "none" ? -1 : envL(t)) : green(m) ? envL("grass") : envL("concrete"));
        const f = ps.map((p) => [p[0], p[2], 0, 0]);
        this.tri([ps[0], ps[2], ps[1]], [cols[0], cols[2], cols[1]], [f[0], f[2], f[1]], [bs[0], bs[2], bs[1]]);
        this.tri([ps[0], ps[3], ps[2]], [cols[0], cols[3], cols[2]], [f[0], f[3], f[2]], [bs[0], bs[3], bs[2]]);
      }
  }

  /** A flat ellipse (a lake, a basin, a plaza) at height y, coloured per vertex. */
  disc(cx: number, cz: number, rx: number, rz: number, y: number, alb: (x: number, z: number) => V3, seg = 48): void {
    const rings = 6;
    const pt = (k: number, i: number): V3 => {
      const a = (i / seg) * Math.PI * 2,
        f = k / rings;
      return [cx + Math.cos(a) * rx * f, y, cz + Math.sin(a) * rz * f];
    };
    const col = (p: V3) => {
      const a = alb(p[0], p[2]),
        L = this.light([p[0], p[1] + 5, p[2]], [0, 1, 0]);
      const lay = 1 + (t === "none" ? -1 : envL(t ?? "concrete"));
      return DAYLIGHT.on
        ? [a[0] * PART[0], a[1] * PART[1], a[2] * PART[2], lay]
        : [a[0] * L[0], a[1] * L[1], a[2] * L[2], lay];
    };
    const bare = (p: V3) => [...alb(p[0], p[2]), 1, 1, 0, 1, 0];
    const t = tagOf(alb(cx, cz));
    const f = (p: V3) => [p[0], p[2], 0, 0];
    for (let k = 0; k < rings; k++)
      for (let i = 0; i < seg; i++) {
        const a = pt(k, i),
          b = pt(k, i + 1),
          c = pt(k + 1, i + 1),
          d = pt(k + 1, i);
        // up-facing: (c - a) x (d - a) has +y for these angles
        this.tri([a, c, d], [col(a), col(c), col(d)], [f(a), f(c), f(d)], [bare(a), bare(c), bare(d)]);
        if (k > 0) this.tri([a, b, c], [col(a), col(b), col(c)], [f(a), f(b), f(c)], [bare(a), bare(b), bare(c)]);
      }
  }

  meshes(mat: THREE.Material): THREE.Mesh[] {
    const out: THREE.Mesh[] = [];
    const u = (mat as THREE.ShaderMaterial).uniforms;
    if (u?.bkSky) {
      const B = this.bake;
      u.bkSky.value.set(...B.sky);
      u.bkGround.value.set(...B.ground);
      u.bkKey.value.set(...(B.key?.col ?? [0, 0, 0]));
      u.bkDir.value.set(...(B.key?.dir ?? [0, 1, 0])).normalize();
      u.bkFill.value.set(...(B.fill ?? [0, 0, 0]));
    }
    if (u?.glSky) {
      u.glSky.value.set(...this.bake.sky);
      if (this.bake.key) {
        u.glKey.value.set(...this.bake.key.dir).normalize();
        u.glKeyCol.value.set(...this.bake.key.col);
      }
    }
    for (const v of this.sec) {
      if (!v.n) continue;
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.BufferAttribute(v.pos.slice(0, v.n * 3), 3));
      g.setAttribute("aCol", new THREE.BufferAttribute(v.col.slice(0, v.n * 4), 4));
      g.setAttribute("aFac", new THREE.BufferAttribute(v.fac.slice(0, v.n * 4), 4));
      if (DAYLIGHT.on) {
        g.setAttribute("aAlb", new THREE.BufferAttribute(v.alb.slice(0, v.n * 4), 4, true));
        g.setAttribute("aNor", new THREE.BufferAttribute(v.nor.slice(0, v.n * 4), 4, true));
      }
      g.computeBoundingSphere();
      out.push(new THREE.Mesh(g, mat));
    }
    return out;
  }
}

/** A row of shopfronts (Win.Shops faces SHOP_H tall from y0) with an awning over each front that has one, in its
 * colours (striped when the shop has a stripe colour). */
export function shopRow(
  b: Builder,
  x: number,
  y0: number,
  z: number,
  w: number,
  d: number,
  yaw: number,
  alb: V3,
  seed: number,
  /** Far rows: each awning one piece in the mean of its stripes. */
  plain = false,
  /** Which faces carry the row (a block on a slope steps its rows face by face). */
  sides = "xXzZ",
) {
  b.box(x, y0, z, w, SHOP_H, d, yaw, alb, { fac: [Win.Shops, seed], faces: sides });
  const c = Math.cos(yaw),
    s = Math.sin(yaw);
  const P = (sx: number, sz: number): V3 => {
    const lx = (sx * w) / 2,
      lz = (sz * d) / 2;
    return [x + lx * c + lz * s, y0, z - lx * s + lz * c];
  };
  const ax: V3 = [c, 0, -s],
    az: V3 = [s, 0, c];
  // the faces as Builder.box makes them (u from a to b, seed + k * 0.137)
  const faces: [V3, V3, V3][] = [
    [P(-1, 1), P(1, 1), az],
    [P(1, -1), P(-1, -1), mul(az, -1)],
    [P(1, 1), P(1, -1), ax],
    [P(-1, -1), P(-1, 1), mul(ax, -1)],
  ];
  faces.forEach(([a, bb, out], k) => {
    if (!sides.includes("ZzXx"[k])) return;
    const len = Math.hypot(bb[0] - a[0], bb[2] - a[2]);
    const n = Math.max(1, Math.round(len / SHOP_W)),
      cw = len / n;
    const t: V3 = [(bb[0] - a[0]) / len, 0, (bb[2] - a[2]) / len];
    const sd = shopSeed(seed + k * 0.137);
    for (let i = 0; i < n; i++) {
      const aw = shopData.shops[shopOf(i, sd)].awning;
      if (!aw) continue;
      const cols = [lin(aw[0]!), aw[1] ? lin(aw[1]) : lin(aw[0]!)];
      const u0 = i * cw + 0.45,
        u1 = (i + 1) * cw - 0.45;
      const strips = aw[1] && !plain ? Math.max(2, Math.round((u1 - u0) / 0.45)) : 1;
      if (aw[1] && plain)
        cols[0] = mul([cols[0][0] + cols[1][0], cols[0][1] + cols[1][1], cols[0][2] + cols[1][2]], 0.5);
      const at = (u: number, o: number, y: number): V3 => [
        a[0] + t[0] * u + out[0] * o,
        y0 + y,
        a[2] + t[2] * u + out[2] * o,
      ];
      for (let j = 0; j < strips; j++) {
        const ua = u0 + ((u1 - u0) * j) / strips,
          ub = u0 + ((u1 - u0) * (j + 1)) / strips;
        const col = cols[j % 2];
        const up: V3 = [out[0] * 0.33, 1, out[2] * 0.33];
        b.quad(at(ua, 0.05, 3.55), at(ub, 0.05, 3.55), at(ub, 1.35, 3.1), at(ua, 1.35, 3.1), col, up, { sub: 1e3 });
        b.quad(at(ua, 1.35, 3.1), at(ub, 1.35, 3.1), at(ub, 1.35, 2.82), at(ua, 1.35, 2.82), mul(col, 0.85), out, {
          sub: 1e3,
        });
      }
    }
  });
}

/** Fog shared by every surroundings shader: exponential toward the arena's fog colour, shading into the sky's
 * horizon colour with distance (far things melt into the sky, not into black). */
export interface Air {
  fog: V3;
  haze: V3;
  density: number;
}
export function airUniforms(a: Air, scale = 1) {
  return airFollows({
    fogCol: { value: new THREE.Vector3(...a.fog) },
    hazeCol: { value: new THREE.Vector3(...a.haze) },
    fogDensity: { value: a.density * scale },
  });
}
export const FOG_GLSL = /* glsl */ `
uniform vec3 fogCol; uniform vec3 hazeCol; uniform float fogDensity;
vec3 air(vec3 c, float d) {
  float f = 1.0 - exp(-fogDensity * max(d - 8.0, 0.0));
  return mix(c, mix(fogCol, hazeCol, smoothstep(120.0, 600.0, d)), f);
}`;
export const HASH_GLSL = /* glsl */ `
float h11(float p) { p = fract(p * 0.1031); p *= p + 33.33; p *= p + p; return fract(p); }
float h21(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float vn(float x) { float i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f); return mix(h11(i), h11(i + 1.0), f); }
float n2(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y); }`;

/** The static pieces' shader: baked vertex colour (or emissive), procedural facade windows, air. */
export function envMaterial(a: Air, time: { value: number }): THREE.ShaderMaterial {
  const v3 = () => ({ value: new THREE.Vector3() });
  return new THREE.ShaderMaterial({
    defines: DAYLIGHT.on ? { DAY: "" } : {},
    uniforms: {
      ...DAY_U,
      // (the light the pieces were made for: Builder.meshes)
      bkSky: v3(),
      bkGround: v3(),
      bkKey: v3(),
      bkDir: v3(),
      bkFill: v3(),
      // what its lamps keep by day
      bkLamp: { value: 0.12 },
      ...airUniforms(a),
      ...envUniforms(),
      time,
      // brightness of the lit rooms of the close-up facades (OfficeHi / FlatsHi); an arena sets it on its material
      hiGain: { value: 1 },
      // a tint on those rooms' light (the Plaza tower's rooms are as warm as what they spill on the paving)
      hiTint: { value: new THREE.Vector3(1, 1, 1) },
      // a low sun's afterglow in the glass that faces it (direction toward it, colour x strength; 0 = none), and
      // the sky overhead in the rest
      duskDir: { value: new THREE.Vector3(1, 0, 0) },
      duskCol: { value: new THREE.Vector3(0, 0, 0) },
      zenCol: { value: new THREE.Vector3(0, 0, 0) },
      // the moon or sun and the sky in what is glossy close by (Builder.meshes fills them from its bake)
      glKey: { value: new THREE.Vector3(0, 1, 0) },
      glKeyCol: { value: new THREE.Vector3() },
      glSky: { value: new THREE.Vector3() },
      sShop: SHOPS.tex,
      shopOn: SHOPS.on,
      SHOP: {
        value: new THREE.Vector4(SHOP_W, SHOP_H, Math.ceil(Math.sqrt(shopData.shops.length)), shopData.shops.length),
      },
    },
    vertexShader: /* glsl */ `
      attribute vec4 aCol; attribute vec4 aFac;
      varying vec4 vCol; varying vec4 vFac; varying vec3 vW;
      #ifdef DAY
      ${DAY_GLSL}
      attribute vec4 aAlb; attribute vec4 aNor;
      uniform vec3 bkSky; uniform vec3 bkGround; uniform vec3 bkKey; uniform vec3 bkDir; uniform vec3 bkFill; uniform float bkLamp;
      #endif
      void main() {
        vCol = aCol; vFac = aFac;
        #ifdef DAY
        if (aNor.w > 0.0) {
          // the hour's sky, ground and sun (or moon) on the bare colour; at the designed look its own
          vec3 n = normalize(aNor.xyz);
          vec4 q = aAlb * aAlb;
          float up = 0.5 + 0.5 * n.y, s = dyKey.w;
          vec3 l = mix(dySky, bkSky, s) * up + mix(dyGround, bkGround, s) * (1.0 - up) * aNor.w;
          l += mix(dyKey.rgb * max(dot(n, dyDir), 0.0), bkKey * max(dot(n, bkDir), 0.0), s);
          vCol.rgb = aCol.rgb * max(dyLamp.x, bkLamp - 0.12) + q.rgb * (l * q.a + mix(dySky * 0.06, bkFill, s));
        } else vCol.rgb = aCol.rgb * (aNor.w < -0.8 ? vec3(mix(bkLamp, 1.0, dyLamp.x)) : dyLit);
        #endif
        vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz;
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */ `
      ${FOG_GLSL}
      ${HASH_GLSL}
      uniform float time; uniform float hiGain; uniform vec3 hiTint; uniform vec3 duskDir; uniform vec3 duskCol; uniform vec3 zenCol; uniform vec3 glKey; uniform vec3 glKeyCol; uniform vec3 glSky;
      uniform sampler2D sShop; uniform float shopOn; uniform vec4 SHOP;
      varying vec4 vCol; varying vec4 vFac; varying vec3 vW;
      ${DAY_GLSL}
      ${ENV_GLSL}
      ${SURF_GLSL}
      float near0(float px) { return 1.0 - smoothstep(0.1, 0.3, px); }
      void main() {
        vec3 grain = envTex(vCol.a - 1.0, vFac.xy);
        vec3 c = vCol.a > 0.5 ? vCol.rgb * grain : vCol.rgb;
        int k = int(vFac.z + 0.5);
        // (surfaces that were drawn here before there were textures for them)
        if (envOn > 0.5 && vCol.a > 0.5 && (k == 10 || k == 11 || k == 20 || k == 23 || k == 24 || k == 25 || k == 26)) k = 0;
        // what a pane of dark glass on this face shows of the dusk sky (walls only; nothing unless the arena sets it)
        vec3 sky = vec3(0.0);
        if (k > 0 && k < 10 && duskCol.r + zenCol.b > 0.0) {
          vec3 gn = cross(dFdx(vW), dFdy(vW));
          float gl = length(gn);
          if (gl > 1e-12) {
            gn /= gl;
            if (dot(gn, vW - cameraPosition) > 0.0) gn = -gn;
            float f = max(dot(gn, duskDir), 0.0);
            sky = dyKey.w * duskCol * f * f * (0.55 + 0.45 * smoothstep(10.0, 90.0, vW.y)) + mix(dySky * 0.35, zenCol, dyKey.w) * (0.6 + 0.4 * gn.y);
          }
        }
        if (k >= 20) c = surf(k, c, vFac, vW, time);
        else if (k == 3 && shopOn > 0.5) {
          // shopfronts from the atlas: whole fronts across the face, one row; the wall above them plain
          float len = floor(vFac.w / 1000.0) / 10.0, sd = mod(vFac.w, 1000.0);
          float cw = len / max(1.0, floor(len / SHOP.x + 0.5));
          vec2 cc = vec2(vFac.x / cw, vFac.y / SHOP.y);
          vec2 id = floor(cc), f = fract(cc);
          // (before the branch: its edge runs through 2x2 quads, and a derivative inside reads the idle pixels)
          vec2 gx = dFdx(cc), gy = dFdy(cc);
          if (id.y < 0.5) {
            float s = mod(id.x * 7.0 + sd * 13.0, SHOP.w);
            vec2 o = vec2(mod(s, SHOP.z), floor(s / SHOP.z));
            gx.y = -gx.y; gy.y = -gy.y;
            vec4 A = textureGrad(sShop, (o + clamp(vec2(f.x, 1.0 - f.y), 0.002, 0.998)) / SHOP.z, gx / SHOP.z, gy / SHOP.z);
            c = A.rgb * c * 3.0 + A.rgb * A.a * 1.6 * dyLamp.z;
          } else c *= 0.85;
        } else if (k >= 10) {
          // steel: corrugation shaded as ribs (a light / dark pair per pitch), panel joints, a little grime and
          // streaking; averaged out to the mean when the ribs get under ~2 px
          vec2 q = vFac.xy;
          float ribU = q.x;
          float pitch = k == 12 ? 0.05 : 0.3;
          float fw = fwidth(ribU / pitch);
          float far = smoothstep(0.35, 0.8, fw);
          float rib = 0.5 + 0.5 * cos(6.2832 * ribU / pitch);
          float shade = mix(0.82 + 0.3 * rib, 0.97, far);
          float jy = q.y;
          float joint = 1.0 - 0.35 * (1.0 - smoothstep(0.0, 0.05 + fwidth(jy), abs(fract(jy / 6.0 + 0.5) - 0.5) * 6.0));
          float jx = 1.0 - 0.25 * (1.0 - smoothstep(0.0, 0.04 + fwidth(q.x), abs(fract(q.x / 9.0 + 0.5) - 0.5) * 9.0));
          float grime = 0.85 + 0.25 * vn(q.x * 0.31 + vFac.w) * vn(q.y * 0.07 + q.x * 0.013);
          float streak = 1.0 - 0.18 * smoothstep(0.55, 0.95, vn(q.x * 1.7 + vFac.w * 3.0)) * (k == 10 ? 1.0 : 0.0);
          c *= shade * joint * jx * grime * streak;
          if (k == 12) {
            // grating: bars both ways over the dark below
            vec2 g = abs(fract(q / 0.04) - 0.5);
            float bar = step(0.32, max(g.x, g.y));
            c *= mix(mix(0.25, 1.0, bar), 0.55, smoothstep(0.3, 0.7, max(fwidth(q.x / 0.04), fwidth(q.y / 0.04))));
          }
          if (k == 13) {
            // door leaves: horizontal stiffeners every 3 m, a kick plate
            float st = 1.0 - smoothstep(0.0, 0.12 + fwidth(q.y), abs(fract(q.y / 3.0) - 0.5) * 3.0 - 1.3);
            c *= 1.0 + 0.35 * st;
          }
        } else if (k == 7 || k == 8) {
          // close-up facades (HIRISE's neighbours, 15-40 m away): real bays with frames, and rooms behind the glass
          // by interior mapping (the view ray carried on into a box per room: ceiling lights, back wall, furniture)
          vec2 q = vFac.xy;
          vec3 Wx = dFdx(vW), Wy = dFdy(vW);
          // (a face seen so edge-on that its derivatives vanish must not normalise a zero: one NaN pixel in the HDR
          // target comes out of the bloom as a black square)
          vec3 N = cross(Wx, Wy);
          N = dot(N, N) > 1e-20 ? normalize(N) : vec3(0.0, 0.0, 1.0);
          vec3 V = normalize(vW - cameraPosition);
          if (dot(N, V) > 0.0) N = -N;
          float det = dFdx(q.x) * dFdy(q.y) - dFdy(q.x) * dFdx(q.y);
          vec3 T = (Wx * dFdy(q.y) - Wy * dFdx(q.y)) * (det < 0.0 ? -1.0 : 1.0);
          T = dot(T, T) > 1e-20 ? normalize(T) : vec3(1.0, 0.0, 0.0);
          vec3 d = vec3(dot(V, T), V.y, clamp(dot(V, -N), 0.02, 1.0));
          float seed = vFac.w * 131.7;
          bool office = k == 7;
          vec2 cell = office ? vec2(${HI.officeBay.toFixed(2)}, ${HI.officeStorey.toFixed(2)}) : vec2(${HI.flatBay.toFixed(2)}, ${HI.flatStorey.toFixed(2)});
          vec2 uv = q / cell;
          vec2 id = floor(uv), f = fract(uv);
          vec2 fwc = fwidth(uv);
          float px = max(fwc.x, fwc.y);
          vec2 m = f * cell;                       // metres inside the cell
          float aa = max(fwidth(q.x), fwidth(q.y));
          vec3 wall = c;
          // the glazed opening inside the cell (x0, y0, x1, y1 in m), its room (width in bays, depth)
          vec4 op; float bays; float depth; float litP;
          float door = 0.0;
          if (office) { op = vec4(0.04, 1.0, cell.x - 0.04, cell.y - 0.1); bays = 4.0; depth = 9.0; litP = 0.42; }
          else {
            door = step(abs(mod(id.x, 3.0) - 1.0), 0.5);
            op = door > 0.5 ? vec4(0.8, 0.12, 2.8, 2.35) : vec4(1.0, 0.95, 2.6, 2.35);
            bays = 1.0; depth = 4.6; litP = 0.4;
          }
          vec2 o0 = op.xy, o1 = op.zw;
          vec2 inb = smoothstep(o0 - aa, o0 + aa, m) * (1.0 - smoothstep(o1 - aa, o1 + aa, m));
          float glassM = inb.x * inb.y;
          // the room this pane looks into
          vec2 rid = vec2(floor(id.x / bays), id.y);
          float rh = h21(rid + seed);
          litP *= dyLamp.y;
          float lit = step(h21(rid + seed * 1.37 + 7.0), litP * (0.7 + 0.6 * h11(vFac.w * 3.1 + id.y * 0.07)));
          vec3 tone = (rh < 0.55 ? vec3(1.0, 0.86, 0.66) : rh < 0.85 ? vec3(0.82, 0.92, 1.0) : vec3(1.0, 0.7, 0.42)) * hiTint;
          float bright = (office ? 1.25 : 0.85) * (0.6 + 0.7 * h21(rid + seed + 3.0)) * hiGain;
          // room space: x across the room, y up from its floor, z into it
          float rw = bays * cell.x;
          vec3 p = vec3(mod(q.x, rw), m.y - (office ? 0.0 : 0.1), 0.0);
          float ceilY = office ? cell.y - 0.25 : cell.y - 0.3;
          vec3 tA = vec3(d.x > 0.0 ? (rw - p.x) / d.x : -p.x / min(d.x, -1e-4),
                         d.y > 0.0 ? (ceilY - p.y) / d.y : -p.y / min(d.y, -1e-4),
                         depth / d.z);
          float t = min(tA.x, min(tA.y, tA.z));
          vec3 hp = p + d * t;
          vec3 room;
          float fall = exp(-hp.z * (office ? 0.1 : 0.16));
          if (t == tA.y && d.y > 0.0) {
            // ceiling: office light panels in a grid, a single lamp glow in a flat
            if (office) {
              vec2 g = fract(vec2(hp.x / 1.5, hp.z / 2.4)) - 0.5;
              float panel = step(abs(g.x), 0.2) * step(abs(g.y), 0.25);
              room = mix(vec3(0.5), vec3(3.2), panel) * tone;
            } else {
              float lamp = exp(-dot(hp.xz - vec2(rw * 0.5, depth * 0.45), hp.xz - vec2(rw * 0.5, depth * 0.45)) * 2.5);
              room = (vec3(0.55) + vec3(3.0) * lamp) * tone;
            }
          } else if (t == tA.y) {
            // floor: carpet / boards
            room = (office ? vec3(0.16, 0.17, 0.2) : vec3(0.3, 0.22, 0.15)) * tone * fall * 1.4;
          } else if (t == tA.z) {
            // back wall: doors and boards in an office, a picture and a shelf in a flat
            vec2 w = vec2(hp.x, hp.y);
            float thing = office
              ? step(fract(w.x / 3.0 + rh), 0.3) * step(w.y, 2.1)
              : step(abs(w.x - rw * (0.3 + 0.4 * rh)), 0.45) * step(abs(w.y - 1.6), 0.32);
            vec3 back = mix(vec3(0.62, 0.6, 0.56), office ? vec3(0.3, 0.24, 0.2) : vec3(0.18, 0.3, 0.4) + 0.3 * rh, thing);
            if (!office) back = mix(back, vec3(0.5 + 0.4 * rh, 0.45, 0.4), step(w.y, 0.9) * step(fract(w.x * 0.7 + rh), 0.5) * 0.7);
            room = back * tone * (0.75 + 0.25 * w.y / ceilY) * 0.9;
          } else {
            // side walls / partitions
            room = vec3(0.5, 0.49, 0.46) * tone * fall * 0.9;
          }
          // furniture between the glass and the back wall: desks and screens (office), a sofa and a lamp (flat)
          float zf = office ? 2.6 : 2.2;
          vec3 fp = p + d * (zf / d.z);
          if (zf / d.z < t && fp.y > 0.0) {
            float hx = h11(floor(fp.x / 1.5) + rid.x * 7.0 + rid.y * 3.0 + seed);
            float sil = office
              ? step(fp.y, 0.75) * step(0.12, fract(fp.x / 1.5)) + step(abs(fp.y - 1.05), 0.2) * step(abs(fract(fp.x / 1.5) - 0.5), 0.2) * step(0.35, hx)
              : step(fp.y, 0.85) * step(abs(fp.x - rw * 0.55), 1.0);
            vec3 fc = office ? vec3(0.1, 0.11, 0.13) : vec3(0.22 + 0.3 * rh, 0.16, 0.14 + 0.2 * hx);
            float scr = office ? step(abs(fp.y - 1.05), 0.16) * step(abs(fract(fp.x / 1.5) - 0.5), 0.17) * step(0.55, hx) : 0.0;
            room = mix(room, fc * tone * 0.5 + vec3(0.5, 0.7, 1.0) * scr * 1.5, clamp(sil, 0.0, 1.0));
          }
          room *= bright;
          // a TV's flicker in some flats
          if (!office && rh > 0.8) room = mix(room, vec3(0.35, 0.5, 1.0) * (0.5 + 0.5 * vn(time * 6.0 + rh * 40.0)), 0.55);
          // dark rooms: just the glass
          vec3 refl = hazeCol * (0.55 + 0.5 * f.y) + wall * 0.15 + sky * 2.0;
          float fres = 0.08 + 0.5 * pow(1.0 - d.z, 3.0);
          vec3 pane = mix(lit > 0.5 ? room : vec3(0.012, 0.014, 0.02), refl, fres);
          // blinds / curtains: per bay (office: slats part-way down) or per flat (curtains at the sides, some drawn)
          vec2 gf = (m - o0) / (o1 - o0);
          float bh = h21(id + seed + 9.0);
          if (office) {
            float drop = step(0.55, bh) * step(1.0 - (0.25 + 0.6 * h21(id + seed + 4.0)), gf.y);
            float slat = 0.75 + 0.25 * step(0.5, fract(m.y / 0.06));
            pane = mix(pane, (lit > 0.5 ? tone * bright * 0.55 : vec3(0.06)) * slat * (1.0 - smoothstep(0.2, 0.6, fwidth(m.y / 0.06)) * 0.2), drop);
          } else {
            float drawn = step(0.72, bh);
            float cur = max(step(gf.x, 0.16), step(0.84, gf.x));
            cur = max(cur, drawn);
            vec3 cc = (0.35 + 0.4 * vec3(h11(rh * 91.0), h11(rh * 37.0), h11(rh * 53.0))) * (0.8 + 0.2 * sin(m.x * 28.0));
            pane = mix(pane, cc * (lit > 0.5 ? tone * bright * 0.7 : vec3(0.05)), cur * 0.92);
          }
          // frames: office mullions and a transom; a flat's window frame, a centre bar, a sill
          float frame = 0.0;
          if (office) {
            frame = max(1.0 - smoothstep(0.03, 0.03 + aa, min(m.x, cell.x - m.x)), 1.0 - smoothstep(0.03, 0.03 + aa, abs(m.y - 1.0)));
            // the spandrel under the glass: back-painted panel and the slab edge
            float sp = 1.0 - smoothstep(1.0 - aa, 1.0 + aa, m.y);
            vec3 spc = wall * 0.55 + hazeCol * 0.12 * (1.0 - d.z);
            spc *= 1.0 - 0.5 * step(m.y, 0.22);
            c = mix(pane, spc, max(sp, 1.0 - step(m.y, cell.y - 0.1)));
            c = mix(c, vec3(0.05, 0.055, 0.06) + wall * 0.25, frame);
          } else {
            vec2 dg = min(m - o0, o1 - m);
            float edge = (1.0 - smoothstep(0.05, 0.05 + aa, min(dg.x, dg.y))) * glassM;
            float bar = (1.0 - smoothstep(0.025, 0.025 + aa, abs(m.x - (o0.x + o1.x) * 0.5))) * glassM;
            // wall: courses, a slab band at each floor, soot under the sills, a darker reveal round the opening
            float course = 1.0 - 0.07 * step(0.92, fract(m.y / 0.3)) * near0(px * 4.0);
            vec3 wc2 = wall * course * (0.86 + 0.2 * n2(q * vec2(0.4, 0.15) + seed));
            wc2 *= 1.0 - 0.3 * step(m.y, 0.1);
            float sill = step(abs(m.y - (o0.y - 0.06)), 0.06) * step(o0.x - 0.12, m.x) * step(m.x, o1.x + 0.12) * (1.0 - door);
            wc2 = mix(wc2, wall * 1.25, sill);
            wc2 *= 1.0 - 0.25 * smoothstep(0.5, 0.0, o0.y - m.y) * step(m.y, o0.y) * step(o0.x, m.x) * step(m.x, o1.x) * (1.0 - door);
            c = mix(wc2, pane, glassM);
            c = mix(c, vec3(0.75, 0.74, 0.7) * (wall * 0.6 + 0.12), max(edge, bar));
            // light spilling from a lit room onto its balcony / reveal
            c += wall * tone * bright * 0.18 * lit * (1.0 - glassM) * smoothstep(1.2, 0.0, length(max(max(o0 - m, m - o1), 0.0)));
          }
          // mid distance (bays under a pixel, rooms and storeys still several): each room one flat pane, lit or
          // dark, between the storeys' spandrel bands and the piers at the room lines; far away the mean, no shimmer
          vec3 dark = vec3(0.03) + hazeCol * 0.2;
          float gl = office ? 0.72 : 0.3;
          float band = office ? step(m.y, 1.0) : step(m.y, 0.9);
          vec3 midc = mix(mix(wall * 0.8, lit > 0.5 ? tone * bright * 0.75 : dark, gl), wall * 0.55, band * (office ? 1.0 : 0.0));
          float rpx = max(fwidth(q.x / rw), fwc.y);
          c = mix(c, midc, smoothstep(0.3, 0.75, px));
          dark += sky * 0.5;
          vec3 avg = mix(wall * 0.75, mix(dark, tone * bright * 0.7, litP * 0.8), gl * 0.95);
          c = mix(c, avg, smoothstep(0.3, 0.7, rpx));
        } else if (k == 9) {
          // a tower at a distance: bays 1.6 or 3.2 m by 3.9 m storeys; one of three walls by the building's seed
          // (ribbon windows between spandrel bands, stone piers with a window a bay, an all-glass grid); the lights
          // are on by tenancy (a run of bays on a floor), whole floors dark, a floor or two blazing; dark glass
          // shows the sky. Bays average out to the tenancy's pane, then storeys to the building's mean.
          float sd = vFac.w * 131.7;
          float ha = h11(vFac.w * 5.7 + 0.3), hb = h11(vFac.w * 9.1 + 2.0);
          vec2 cell = vec2(ha < 0.5 ? 1.6 : 3.2, 3.9);
          vec2 uv = vFac.xy / cell;
          vec2 id = floor(uv), f = fract(uv);
          vec2 fw = fwidth(uv);
          int ty = hb < 0.38 ? 0 : hb < 0.72 ? 1 : 2;
          float runLen = 3.0 + floor(h11(id.y * 3.7 + sd) * 9.0);
          float ten = floor(id.x / runLen + h11(id.y + sd) * 5.0);
          float floorH = h11(id.y * 1.31 + sd * 0.7);
          float litP = (0.2 + 0.3 * h11(vFac.w * 3.1 + 1.0)) * (floorH < 0.14 ? 0.0 : floorH > 0.93 ? 3.0 : 1.0);
          litP *= dyLamp.y;
          float lit = step(h21(vec2(ten, id.y) + sd), litP);
          float th = h21(vec2(ten, id.y) + sd + 5.0);
          vec3 tone = th < 0.6 ? vec3(1.0, 0.8, 0.52) : th < 0.9 ? vec3(0.8, 0.9, 1.0) : vec3(1.0, 0.62, 0.3);
          float bright = (0.55 + 0.6 * h21(vec2(ten, id.y) + sd + 3.0)) * hiGain;
          // the glass in the cell
          vec2 g0 = ty == 0 ? vec2(0.0, 0.34) : ty == 1 ? vec2(0.26, 0.2) : vec2(0.03, 0.1);
          vec2 g1 = ty == 0 ? vec2(1.0, 0.94) : ty == 1 ? vec2(0.74, 0.84) : vec2(0.97, 0.97);
          vec2 m2 = smoothstep(g0 - fw, g0 + fw, f) * (1.0 - smoothstep(g1 - fw, g1 + fw, f));
          float inWin = ty == 0 ? m2.y : m2.x * m2.y;
          float share = ty == 0 ? 0.6 : ty == 1 ? 0.31 : 0.82;
          vec3 wall = ty == 2 ? c * 0.45 + sky * 0.25 : c * (ty == 1 ? 1.0 + 0.12 * step(abs(f.x - 0.5), 0.24) : 0.92);
          // (stone piers catch the afterglow too)
          vec3 dark = c * 0.12 + hazeCol * 0.16 + sky;
          // a lit pane: brighter under its ceiling lights, a blind part-way down now and then, a mullion a bay
          float blind = step(0.62, h21(id + sd + 9.0)) * step(1.0 - 0.5 * h21(id + sd + 4.0), (f.y - g0.y) / (g1.y - g0.y));
          vec3 room = tone * bright * (0.75 + 0.5 * (f.y - g0.y)) * (1.0 - 0.5 * blind) * (0.85 + 0.3 * h21(id + sd));
          float mull = ty == 1 ? 0.0 : (1.0 - smoothstep(0.02, 0.02 + fw.x, min(f.x, 1.0 - f.x))) * (1.0 - smoothstep(0.25, 0.6, fw.x));
          vec3 pane = mix(mix(dark * (0.8 + 0.4 * f.y), room, lit), wall * 0.6, mull);
          vec3 near = mix(wall, pane, inWin);
          vec3 mid = mix(wall, mix(dark, tone * bright * 0.9, lit), share);
          vec3 far = mix(wall, mix(dark, tone * 0.85 * hiGain, min(litP, 1.0) * 0.9), share);
          float runPx = max(fw.x / runLen, fw.y);
          c = mix(near, mid, smoothstep(0.25, 0.6, max(fw.x, fw.y * 0.6)));
          c = mix(c, far, smoothstep(0.35, 0.8, runPx));
        } else if (k > 0) {
          // window grid: cell (bay x storey), window inside it; style picks sizes, lit share and colours
          vec2 cell = k == 3 ? vec2(6.0, 4.5) : k == 4 ? vec2(9.0, 7.0) : k == 6 ? vec2(1.6, 3.6) : k == 5 ? vec2(3.0, 3.2) : vec2(3.2, 3.5);
          vec2 win = k == 3 ? vec2(0.86, 0.62) : k == 4 ? vec2(0.3, 0.18) : k == 6 ? vec2(0.92, 0.82) : k == 2 ? vec2(0.45, 0.55) : k == 5 ? vec2(0.4, 0.45) : vec2(0.62, 0.58);
          // offices: some buildings have ribbon windows
          if (k == 1 && h11(vFac.w * 5.7) > 0.5) win = vec2(0.94, 0.42);
          float litP = k == 3 ? 0.85 : k == 4 ? 0.35 : k == 5 ? 0.7 : k == 6 ? 0.3 : k == 2 ? 0.24 : 0.2;
          // each building its own bay / storey size and its own share of lit rooms
          cell *= 0.85 + 0.35 * h11(vFac.w * 7.3);
          litP *= 0.6 + 0.8 * h11(vFac.w * 3.1 + 1.0);
          vec2 uv = vFac.xy / cell;
          vec2 id = floor(uv), f = fract(uv);
          // storefronts only on the ground floor; glass curtain walls light in office blocks of cells
          float row = id.y;
          vec2 fw = fwidth(uv);
          float px = max(fw.x, fw.y);
          vec2 e = win * 0.5;
          vec2 m2 = smoothstep(vec2(0.5) - e - fw, vec2(0.5) - e, f) * (1.0 - smoothstep(vec2(0.5) + e, vec2(0.5) + e + fw, f));
          float inWin = m2.x * m2.y;
          float seed = vFac.w * 131.7;
          float hs = h21(id + seed);
          vec2 blk = k == 6 ? floor(id / vec2(4.0, 1.0)) : id;
          litP *= dyLamp.y;
          float lit = step(h21(blk + seed * 1.37 + 7.0), litP);
          if (k == 3) { inWin *= step(row, 0.5); lit = step(row, 0.5); }
          vec3 warm = vec3(1.0, 0.62, 0.28), cool = vec3(0.62, 0.78, 1.0), tv = vec3(0.45, 0.6, 1.0);
          vec3 wc = k == 4 ? vec3(1.0, 0.7, 0.35) : k == 5 ? vec3(1.0, 0.45, 0.14) : (hs < 0.62 ? warm : hs < 0.9 ? cool : tv);
          float bright = (0.4 + 0.8 * h21(id + seed + 3.0)) * (k == 3 ? 1.8 : k == 6 ? 0.7 : k == 5 ? 0.8 : 0.9);
          // a lit window glows, a dark one is glass (a hint of the sky)
          vec3 glass = c * 0.35 + hazeCol * 0.25 + sky;
          // a lit room: brighter low (the ceiling light falls off up the glass), sometimes a blind half down
          vec2 wf = (f - (vec2(0.5) - e)) / (2.0 * e);
          float blind = step(0.6, h21(id + seed + 9.0)) * step(1.0 - 0.45 * h21(id + seed + 4.0), wf.y);
          vec3 room = wc * bright * (1.1 - 0.4 * wf.y) * (1.0 - 0.55 * blind);
          vec3 wcol = mix(glass * (0.7 + 0.6 * wf.y), room, lit);
          // averaged when a cell is smaller than ~3 px: the mean of the pattern, no shimmer
          vec3 avg = mix(c, mix(glass, wc * bright * 0.8, litP), win.x * win.y);
          // the wall: darker toward the street, piers between bays
          c *= (0.75 + 0.25 * smoothstep(0.0, 12.0, vFac.y)) * (1.0 - 0.1 * step(abs(f.x - 0.5), e.x + 0.08) * near0(px));
          c = mix(c, wcol, inWin);
          c = mix(c, avg, smoothstep(0.18, 0.4, px));
          // a floor band every storey (slabs), piers between bays, a sill under each window
          float near = 1.0 - smoothstep(0.1, 0.3, px);
          if (k != 3 && k != 6) {
            c *= 1.0 - 0.25 * step(f.y, 0.08) * near;
            c *= 1.0 + 0.12 * step(abs(f.x - 0.5), e.x + 0.06) * step(abs(f.y - 0.5 + e.y + 0.03), 0.03) * near;
          }
        }
        float d = length(vW - cameraPosition);
        // close by, what is glossy gives back the sky, the moon and the light it stands in (sheet metal, felt after
        // rain, damp slabs): the grain breaks it up
        vec3 gN = cross(dFdx(vW), dFdy(vW));
        float gl2 = dot(gN, gN);
        if (vCol.a > 0.5 && k == 0 && d < 170.0 && gl2 > 1e-20) {
          vec3 v = (vW - cameraPosition) / d;
          gN *= inversesqrt(gl2);
          if (dot(gN, v) > 0.0) gN = -gN;
          float g = envGloss(vCol.a - 1.0, grain, d);
          vec3 r = reflect(v, normalize(gN + (grain - 1.0) * 0.12));
          float fr = 0.08 + 0.92 * pow(1.0 - max(dot(-v, gN), 0.0), 4.0);
          float ks = pow(max(dot(r, dyKey.w > 0.5 ? glKey : dyDir), 0.0), mix(12.0, 90.0, g));
          c += g * (fr * mix(hazeCol, mix(dySky, glSky, dyKey.w), smoothstep(-0.05, 0.6, r.y)) * 0.9 + mix(dyKey.rgb, glKeyCol, dyKey.w) * ks * (0.25 + fr) + vCol.rgb * fr * 1.6);
        }
        gl_FragColor = vec4(air(c, d), 1.0);
      }`,
  });
}

/** Moving / blinking light sprites: per instance a segment (p0 -> p1, loops at `speed` lengths a second), colour,
 * size (m, at least ~1.6 px), blink (rate Hz, duty; 0 = steady). */
export interface Spark {
  p0: V3;
  p1?: V3;
  speed?: number;
  phase?: number;
  col: V3;
  size: number;
  blink?: number;
  duty?: number;
}
export function sparks(
  list: Spark[],
  a: Air,
  time: { value: number },
  /** GLSL `float envLift(vec3 p)`: metres added to each sprite's height where it is (lights riding a hillside). */
  lift = "",
): THREE.Mesh {
  const n = list.length;
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  const A = (k: number) => new Float32Array(n * k);
  const p0 = A(3),
    p1 = A(3),
    col = A(4),
    anim = A(4);
  list.forEach((s, i) => {
    p0.set(s.p0, i * 3);
    p1.set(s.p1 ?? s.p0, i * 3);
    col.set([...s.col.map((x) => x * GLOW.spark), s.size], i * 4);
    anim.set([s.speed ?? 0, s.phase ?? 0, s.blink ?? 0, s.duty ?? 0.5], i * 4);
  });
  g.setAttribute("aP0", new THREE.InstancedBufferAttribute(p0, 3));
  g.setAttribute("aP1", new THREE.InstancedBufferAttribute(p1, 3));
  g.setAttribute("aC", new THREE.InstancedBufferAttribute(col, 4));
  g.setAttribute("aA", new THREE.InstancedBufferAttribute(anim, 4));
  g.instanceCount = n;
  const m = new THREE.Mesh(
    g,
    new THREE.ShaderMaterial({
      uniforms: { ...airUniforms(a, 0.45), time },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `
        attribute vec3 aP0; attribute vec3 aP1; attribute vec4 aC; attribute vec4 aA;
        uniform float time;
        varying vec2 vUv; varying vec3 vC; varying float vD;
        ${lift}
        void main() {
          float t = fract(time * aA.x + aA.y);
          vec3 p = aA.x != 0.0 ? mix(aP0, aP1, t) : aP0;
          ${lift ? "p.y += envLift(p);" : ""}
          float on = aA.z > 0.0 ? step(fract(time * aA.z + aA.y * 7.0), aA.w) : 1.0;
          float edge = aA.x != 0.0 ? smoothstep(0.0, 0.03, t) * smoothstep(1.0, 0.97, t) : 1.0;
          vec4 mv = viewMatrix * modelMatrix * vec4(p, 1.0);
          float d = -mv.z;
          // at least ~1.6 px wide: far lights stay points, never vanish
          float pxm = 2.0 * d / (projectionMatrix[1][1] * 540.0);
          float s = max(aC.w, pxm * 1.6);
          mv.xy += position.xy * s;
          vUv = position.xy; vD = d;
          vC = aC.rgb * on * edge * (aC.w / s) * (aC.w / s) * 0.5 + aC.rgb * on * edge * 0.5;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        ${FOG_GLSL}
        varying vec2 vUv; varying vec3 vC; varying float vD;
        void main() {
          float r = dot(vUv, vUv);
          float a = exp(-r * 4.0) + 0.6 * exp(-r * 18.0);
          float f = 1.0 - exp(-fogDensity * max(vD - 8.0, 0.0));
          gl_FragColor = vec4(vC * a * (1.0 - f * 0.85), 1.0);
        }`,
    }),
  );
  m.frustumCulled = false;
  return m;
}

/** Soft billboard puffs: steam plumes rising from vents (spawn points), or snow falling round the camera. */
export function puffs(
  kind: "steam" | "snow",
  src: { p: V3; r: number; h: number; n: number; col: V3; lit?: V3 }[],
  a: Air,
  time: { value: number },
  /** Snow: no flakes inside this box round the origin (half x, half z, top y): a roofed hall. */
  hole: V3 = [0, 0, -1e3],
): THREE.Mesh {
  const total = src.reduce((s, x) => s + x.n, 0);
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  const base = new Float32Array(total * 4),
    par = new Float32Array(total * 4),
    col = new Float32Array(total * 3),
    lit = new Float32Array(total * 3);
  let i = 0;
  for (const s of src)
    for (let k = 0; k < s.n; k++, i++) {
      base.set([...s.p, s.r], i * 4);
      par.set([s.h, k / s.n, (k * 0.618) % 1, ((k * 0.377) % 1) * 6.283], i * 4);
      col.set(s.col, i * 3);
      lit.set(s.lit ?? s.col, i * 3);
    }
  g.setAttribute("aB", new THREE.InstancedBufferAttribute(base, 4));
  g.setAttribute("aQ", new THREE.InstancedBufferAttribute(par, 4));
  g.setAttribute("aC", new THREE.InstancedBufferAttribute(col, 3));
  g.setAttribute("aL", new THREE.InstancedBufferAttribute(lit, 3));
  g.instanceCount = total;
  const snow = kind === "snow";
  const m = new THREE.Mesh(
    g,
    new THREE.ShaderMaterial({
      uniforms: {
        ...airUniforms(a, snow ? 1 : 0.6),
        ...(snow ? {} : DAY_U),
        time,
        hole: { value: new THREE.Vector3(...hole) },
      },
      transparent: true,
      depthWrite: false,
      blending: snow ? THREE.AdditiveBlending : THREE.NormalBlending,
      vertexShader: /* glsl */ `
        attribute vec4 aB; attribute vec4 aQ; attribute vec3 aC; attribute vec3 aL;
        uniform float time; uniform vec3 hole;
        varying vec2 vUv; varying vec3 vC; varying float vA; varying float vD;
        void main() {
          vec3 p; float s; float al;
          ${
            snow
              ? `
          // a 60 m box of flakes wrapped round the camera, drifting down and sideways
          vec3 o = vec3(aQ.y, aQ.z, fract(aQ.w * 0.159)) * 60.0;
          vec3 drift = vec3(sin(time * 0.4 + aQ.w) * 1.5 + time * 0.8, -time * 1.6 * (0.7 + 0.6 * aQ.z), time * 0.3);
          p = cameraPosition + mod(o + drift - cameraPosition, 60.0) - 30.0;
          s = 0.05 + 0.05 * aQ.z; al = 1.0;`
              : `
          // a plume: puffs rise, widen and drift downwind, each on its own loop
          float t = fract(time * 0.045 + aQ.y);
          float h = aQ.x * pow(t, 0.75);
          vec3 wind = vec3(0.8, 0.0, 0.35) * h * 0.55;
          float sw = aB.w * (0.55 + 2.2 * t);
          p = aB.xyz + vec3(cos(aQ.w), 0.0, sin(aQ.w)) * aB.w * 0.45 * aQ.z + vec3(0.0, h, 0.0) + wind;
          s = sw; al = smoothstep(0.0, 0.08, t) * (1.0 - t) * 0.55;`
          }
          vec4 mv = viewMatrix * vec4(p, 1.0);
          mv.xy += position.xy * s;
          vUv = position.xy; vD = -mv.z;
          ${snow ? "vA = smoothstep(30.0, 6.0, vD) * smoothstep(0.5, 2.0, vD) * (1.0 - step(abs(p.x), hole.x) * step(abs(p.z), hole.y) * step(p.y, hole.z));" : "vA = al;"}
          vC = ${snow ? "aC" : "mix(aL, aC, smoothstep(0.0, 1.0, (p.y - aB.y) / aQ.x))"};
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        ${FOG_GLSL}
        ${HASH_GLSL}
        ${snow ? "" : DAY_GLSL}
        varying vec2 vUv; varying vec3 vC; varying float vA; varying float vD;
        void main() {
          float r = length(vUv);
          ${
            snow
              ? "float a = smoothstep(1.0, 0.2, r) * vA; gl_FragColor = vec4(vC * a, 1.0);"
              : `float a = smoothstep(1.0, 0.25, r) * vA * (0.75 + 0.25 * vn(atan(vUv.y, vUv.x) * 3.0 + vD));
          vec3 lit = mix((dySky + dyKey.rgb * 0.35) * 0.4, vC, dyKey.w);
          a *= mix(0.5, 1.0, dyKey.w);
          gl_FragColor = vec4(air(lit, vD), a);`
          }
        }`,
    }),
  );
  m.frustumCulled = false;
  m.renderOrder = 2;
  return m;
}

/** A far silhouette ring: layers of bands at radius r (m), bottom y0, up to y0 + h, whose outline and fill come from
 * the fragment shader: "ridge" (mountains: noise ridgeline, snow above a noisy line, forest teeth at the foot) or
 * "city" (blocks of stepped towers with lit windows, a few spires with aviation lamps) or "works" (low sheds, stacks,
 * flare towers). Nearer layers are darker; farther ones take more of the haze. */
export interface Ring {
  r: number;
  y0: number;
  h: number;
  style: "ridge" | "city" | "works";
  seed: number;
  /** Silhouette colour (lit side), and how much haze it takes (0 near .. 1 far). */
  col: V3;
  haze: number;
  /** Arc to draw (rad); default the full ring. */
  a0?: number;
  a1?: number;
  /** Snow / window / lamp colour. */
  acc?: V3;
}
export function rings(list: Ring[], a: Air, time: { value: number }, key?: V3): THREE.Mesh {
  const geos: THREE.BufferGeometry[] = [];
  for (const R of list) {
    const a0 = R.a0 ?? 0,
      a1 = R.a1 ?? Math.PI * 2;
    const seg = Math.max(8, Math.ceil(((a1 - a0) * R.r) / 40));
    const pos: number[] = [],
      prm: number[] = [];
    const style = R.style === "ridge" ? 0 : R.style === "city" ? 1 : 2;
    for (let i = 0; i < seg; i++) {
      const b0 = a0 + ((a1 - a0) * i) / seg,
        b1 = a0 + ((a1 - a0) * (i + 1)) / seg;
      const q = [
        [b0, 0],
        [b1, 0],
        [b1, 1],
        [b0, 0],
        [b1, 1],
        [b0, 1],
      ];
      for (const [b, t] of q) {
        pos.push(Math.cos(b) * R.r, R.y0 + t * R.h, Math.sin(b) * R.r);
        prm.push(b * R.r, t, style, R.seed, ...R.col, R.haze, ...(R.acc ?? [1, 1, 1]), R.h, Math.PI * 2 * R.r);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    const ib = new THREE.InterleavedBuffer(new Float32Array(prm), 13);
    g.setAttribute("aS", new THREE.InterleavedBufferAttribute(ib, 4, 0));
    g.setAttribute("aCol", new THREE.InterleavedBufferAttribute(ib, 4, 4));
    g.setAttribute("aAcc", new THREE.InterleavedBufferAttribute(ib, 4, 8));
    g.setAttribute("aLen", new THREE.InterleavedBufferAttribute(ib, 1, 12));
    geos.push(g);
  }
  // nearest first (fewer overdrawn pixels: the farther bands are depth-tested behind them)
  const g = mergeGeometries(geos.reverse())!;
  g.computeBoundingSphere();
  const m = new THREE.Mesh(
    g,
    new THREE.ShaderMaterial({
      uniforms: {
        ...airUniforms(a),
        ...envUniforms(),
        ...DAY_U,
        time,
        key: { value: new THREE.Vector3(...(key ?? [0, 1, 0])) },
      },
      side: THREE.DoubleSide,
      vertexShader: /* glsl */ `
        attribute vec4 aS; attribute vec4 aCol; attribute vec4 aAcc; attribute float aLen;
        varying vec4 vS; varying vec4 vCol; varying vec4 vAcc; varying vec3 vW; varying float vLen;
        void main() {
          vS = aS; vCol = aCol; vAcc = aAcc; vLen = aLen;
          vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz;
          gl_Position = projectionMatrix * viewMatrix * w;
        }`,
      fragmentShader: /* glsl */ `
        ${FOG_GLSL}
        ${HASH_GLSL}
        ${ENV_GLSL}
        ${DAY_GLSL}
        uniform float time; uniform vec3 key;
        varying vec4 vS; varying vec4 vCol; varying vec4 vAcc; varying vec3 vW; varying float vLen;
        float fbm(float x) { float s = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { s += a * vn(x); x = x * 2.03 + 17.0; a *= 0.5; } return s; }
        // ridged: sharp peaks
        float ridge(float x) { float s = 0.0, a = 0.55; for (int i = 0; i < 5; i++) { s += a * (1.0 - abs(vn(x) * 2.0 - 1.0)); x = x * 2.1 + 5.0; a *= 0.45; } return s; }
        void main() {
          float u = vS.x, t = vS.y, H = vAcc.w; int st = int(vS.z + 0.5); float sd = vS.w;
          float y = t * H; // metres above the band's foot
          vec3 c = vCol.rgb;
          float px = fwidth(y);
          // cliffs and snowfields at the scale of a mountainside (a repeat of 150 m and 90 m)
          vec3 gRock = envTex(${envL("rock")}.0, vec2(u, y) / 6.0), gSnow = envTex(${envL("snow")}.0, vec2(u, y) / 10.0);
          gRock = mix(vec3(1.0), gRock, 0.85);
          if (st == 0) {
            float wrap = smoothstep(0.85, 1.0, u / vLen);
            // (every noise below is left out where what it feeds is multiplied by zero: this band is the dearest
            // thing in the surroundings)
            float rd = ridge(u / 520.0 + sd);
            if (wrap > 0.0) rd = mix(rd, ridge((u - vLen) / 520.0 + sd), wrap);
            float top = H * (0.25 + 0.75 * rd * 0.95);
            if (y > top + px) discard;
            // shading: faces turned to the key by the ridge's slope plus 2D facets; snow lies above a noisy line and
            // in streaks down the gullies; forest teeth at the foot
            float sl = (ridge((u + 8.0) / 520.0 + sd) - ridge((u - 8.0) / 520.0 + sd));
            float facet = n2(vec2(u / 70.0, y / 55.0) + sd) * 0.6 + n2(vec2(u / 22.0, y / 18.0) - sd) * 0.4;
            float lit = 0.7 + 0.45 * clamp(sl * 30.0 * sign(dyDir.x + dyDir.z + 0.001), -0.6, 0.6) + 0.5 * (facet - 0.5);
            // (the fbms and noises are 0..1: no snow under the lowest line they can make, no trees over the tallest)
            float snow = 0.0;
            if (y > top - H * 0.75) {
              float snowLine = top - H * (0.22 + 0.3 * fbm(u / 110.0 + sd * 2.0));
              float streak = n2(vec2(u / 9.0, y / 70.0) + sd * 4.0);
              float sn = (y - snowLine) / (H * 0.12) + (streak - 0.5) * 1.6 + (facet - 0.5) * 1.2;
              snow = smoothstep(-0.2, 0.25, sn);
            }
            // (the rock breaks through where it stands proud: its own light and dark set the snow's edge)
            snow = clamp(snow * smoothstep(0.35, 0.95, gRock.g + snow * 0.75), 0.0, 1.0);
            c = mix(c * lit * gRock, vAcc.rgb * (0.75 + 0.4 * facet) * mix(0.8, 1.15, lit - 0.5) * gSnow, snow);
            if (y < H * 0.151 + 3.1 + px) {
              float tree = H * 0.1 * (0.5 + fbm(u / 40.0 + sd)) + 6.0 * abs(fract(u / 7.0) - 0.5);
              c = mix(c, c * 0.35, (1.0 - smoothstep(tree - px, tree + px, y)) * step(0.3, fbm(u / 160.0 + sd * 5.0)));
            }
            c *= dyLit;
          } else {
            // stepped blocks: a building every 18-40 m with its own height, setbacks, a spire now and then
            float w = 24.0;
            float id = floor(u / w), f = fract(u / w);
            float hb = h11(id * 1.7 + sd);
            float top = H * (st == 1 ? 0.2 + 0.8 * pow(hb, 2.2) : 0.12 + 0.18 * hb);
            float wide = 0.15 + 0.5 * h11(id + sd * 3.0);
            bool tower = st == 1 && hb > 0.82;
            float set = tower ? top * (1.0 + 0.12 * step(abs(f - 0.5), 0.18)) : top;
            if (tower && abs(f - 0.5) < 0.02) set = top * 1.3;
            // works: stacks and flare towers
            if (st == 2 && h11(id + 4.0 + sd) > 0.7 && abs(f - 0.5) < 0.06) set = H * (0.6 + 0.4 * h11(id + 9.0));
            bool gap = st == 1 && f < wide * 0.25;
            if (gap) set = top * 0.55;
            if (y > set + px) discard;
            // windows (city) / sparse lamps (works)
            vec2 cell = st == 1 ? vec2(3.6, 3.6) : vec2(11.0, 8.0);
            vec2 q = vec2(u, y) / cell;
            vec2 qi = floor(q), qf = fract(q);
            float on = step(h21(qi + sd + id * 3.1), st == 1 ? 0.3 : 0.08) * step(abs(qf.x - 0.5), 0.25) * step(abs(qf.y - 0.5), 0.2);
            float fade = 1.0 - smoothstep(0.25, 0.5, fwidth(q.x));
            float glow = on * fade + (st == 1 ? 0.1 : 0.03) * (1.0 - fade);
            c = mix(c * dyLit * (0.8 + 0.3 * hb), vAcc.rgb * (0.6 + 0.8 * h21(qi + 2.0)), glow * dyLamp.y);
            // aviation lamps on the tallest tops (blinking) and flare tips
            if (tower && y > set - 2.5 && abs(f - 0.5) < 0.03) c += vec3(3.0, 0.2, 0.1) * step(fract(time * 0.5 + id * 0.37), 0.3);
          }
          float d = length(vW - cameraPosition);
          // the band's own haze on top of the distance fog
          c = mix(c, hazeCol, vCol.a * (1.0 - t * 0.4));
          gl_FragColor = vec4(air(c, d), 1.0);
        }`,
    }),
  );
  // behind everything else out there: after it, so only what shows of it is worked out
  m.renderOrder = 900;
  return m;
}

/** A catenary between two points (n segments) as thin bars: power lines, ski-lift cables. */
export function wire(b: Builder, p: V3, q: V3, sag: number, w: number, alb: V3, n = 8): V3[] {
  const pts: V3[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    pts.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t - sag * 4 * t * (1 - t), p[2] + (q[2] - p[2]) * t]);
  }
  for (let i = 0; i < n; i++) b.bar(pts[i], pts[i + 1], w, alb, true);
  return pts;
}

/** Soft light cones under fixtures: a frustum from a rect (w x d at the lamp, y top) down to a wider rect at y
 * bottom, additive, brightest at the axis and the top, fading out down and at grazing angles. One draw. */
export function cones(
  /** lean: the foot's offset (x, z) from under the lamp, for a head turned to one side (a floodlight's throw). */
  list: { p: V3; w: number; d: number; h: number; spread: number; col: V3; lean?: [number, number] }[],
  a: Air,
): THREE.Mesh {
  const pos: number[] = [],
    t: number[] = [];
  for (const c of list) {
    const [x, y, z] = c.p;
    const top = (sx: number, sz: number): V3 => [x + (sx * c.w) / 2, y, z + (sz * c.d) / 2];
    const [lx, lz] = c.lean ?? [0, 0];
    const bot = (sx: number, sz: number): V3 => [
      x + lx + sx * (c.w / 2 + c.spread),
      y - c.h,
      z + lz + sz * (c.d / 2 + c.spread),
    ];
    const corners: [number, number][] = [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ];
    for (let i = 0; i < 4; i++) {
      const [ax, az] = corners[i],
        [bx, bz] = corners[(i + 1) % 4];
      const q = [top(ax, az), top(bx, bz), bot(bx, bz), bot(ax, az)];
      for (const k of [0, 1, 2, 0, 2, 3]) {
        pos.push(...q[k]);
        t.push(k < 2 ? 0 : k === 2 || k === 3 ? 1 : 0, ...c.col.map((x) => x * GLOW.cone));
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("aT", new THREE.Float32BufferAttribute(t, 4));
  g.computeVertexNormals();
  const m = new THREE.Mesh(
    g,
    new THREE.ShaderMaterial({
      uniforms: airUniforms(a),
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `
        attribute vec4 aT; varying vec4 vT; varying vec3 vW; varying vec3 vN;
        void main() { vT = aT; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; vN = normalize(mat3(modelMatrix) * normal);
          gl_Position = projectionMatrix * viewMatrix * w; }`,
      fragmentShader: /* glsl */ `
        ${FOG_GLSL}
        varying vec4 vT; varying vec3 vW; varying vec3 vN;
        void main() {
          vec3 v = normalize(cameraPosition - vW);
          float face = pow(abs(dot(v, vN)), 1.5);
          // (max: the interpolated edge can land a hair past 1, and pow of a negative is NaN: one such pixel went
          // through the bloom as a black square)
          float fall = pow(max(1.0 - vT.x, 0.0), 1.6);
          float d = length(vW - cameraPosition);
          float f = 1.0 - exp(-fogDensity * max(d - 8.0, 0.0));
          float nearFade = smoothstep(2.0, 10.0, d);
          gl_FragColor = vec4(vT.yzw * face * fall * nearFade * (1.0 - f), 1.0);
        }`,
    }),
  );
  m.renderOrder = 3;
  // light in the air, not a thing: allowed over the play space (test/surround.ts)
  m.userData.air = true;
  return m;
}

/** Glazing: transparent panes (quads a b c d) that dim what is behind them and show faint reflections of the room's
 * lights (soft streaks that move with the view), cleaner at the top. One draw. */
export function glazing(list: [V3, V3, V3, V3][], a: Air, tint: V3, refl: V3): THREE.Mesh {
  const pos: number[] = [],
    uv: number[] = [];
  for (const q of list) {
    const L = Math.hypot(q[1][0] - q[0][0], q[1][1] - q[0][1], q[1][2] - q[0][2]),
      H = Math.hypot(q[3][0] - q[0][0], q[3][1] - q[0][1], q[3][2] - q[0][2]);
    const t = [
      [0, 0],
      [L, 0],
      [L, H],
      [0, H],
    ];
    for (const k of [0, 1, 2, 0, 2, 3]) {
      pos.push(...q[k]);
      uv.push(...t[k]);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.computeVertexNormals();
  g.computeBoundingSphere();
  const m = new THREE.Mesh(
    g,
    new THREE.ShaderMaterial({
      uniforms: {
        ...airUniforms(a),
        tint: { value: new THREE.Vector3(...tint) },
        refl: { value: new THREE.Vector3(...refl) },
      },
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      vertexShader: /* glsl */ `
        varying vec2 vUv; varying vec3 vW; varying vec3 vN;
        void main() { vUv = uv; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; vN = normalize(mat3(modelMatrix) * normal);
          gl_Position = projectionMatrix * viewMatrix * w; }`,
      fragmentShader: /* glsl */ `
        ${FOG_GLSL}
        ${HASH_GLSL}
        uniform vec3 tint; uniform vec3 refl;
        varying vec2 vUv; varying vec3 vW; varying vec3 vN;
        void main() {
          vec3 v = normalize(cameraPosition - vW);
          float fres = pow(1.0 - abs(dot(v, normalize(vN))), 3.0);
          // reflections: soft diagonal streaks sliding with the view, a grime gradient up the pane
          float s = vUv.x * 0.25 + vUv.y * 0.6 + dot(v, vec3(3.0, 1.0, 3.0));
          float streak = smoothstep(0.55, 1.0, vn(s)) * 0.6 + 0.4 * smoothstep(0.7, 1.0, vn(s * 3.1 + 7.0));
          vec3 c = tint + refl * (0.25 + streak + fres * 2.0);
          float al = 0.42 + 0.3 * fres + 0.1 * smoothstep(0.0, 4.0, vUv.y);
          gl_FragColor = vec4(air(c, length(vW - cameraPosition)), al);
        }`,
    }),
  );
  m.renderOrder = 4;
  return m;
}

/** Painted / backlit text and signs (lettering from our fonts drawn on a canvas atlas, never generated): each item a
 * rect at p (bottom centre) facing yaw (deg, 0 = +z), w x h m, its baked light (lit) or backlit (emit). One draw.
 * Fonts are loaded first; in node (tests) only the geometry is built. */
export interface Label {
  p: V3;
  yaw: number;
  w: number;
  h: number;
  draw: (g: CanvasRenderingContext2D, w: number, h: number) => void;
  lit: V3;
  emit?: number;
  /** Pixels a metre in the atlas (default 48; far signs need fewer). */
  px?: number;
}
export const FONTS = { display: '"EnvBS", "Arial Narrow", Impact, sans-serif', body: '"EnvAR", Arial, sans-serif' };
let fontsReady: Promise<unknown> | null = null;
export function envFonts(): Promise<unknown> {
  fontsReady ??= Promise.all(
    [
      new FontFace(
        "EnvBS",
        `url(${new URL("../../../assets/fonts/BigShouldersDisplay.woff2", import.meta.url).href})`,
        {
          weight: "100 900",
        },
      ),
      new FontFace("EnvAR", `url(${new URL("../../../assets/fonts/Archivo.woff2", import.meta.url).href})`, {
        weight: "100 900",
        stretch: "62% 125%",
      }),
    ].map((f) => f.load().then((ff) => document.fonts.add(ff))),
  ).catch(() => null);
  return fontsReady;
}
interface Sheet {
  W: number;
  H: number;
  /** Drawn at this scale. */
  k: number;
  cells: { x: number; y: number; w: number; h: number }[];
}
const PX = 48; // px a metre

/** Shelf-packs the signs in their order; the height rounded up to a power of two. (Whole blocks of 256 rows would do:
 * HIRISE 179 -> 118 MB, Plaza 89 -> 50, Melee 45 -> 25. The other sheet height rounds the uvs differently and up to 27
 * pixels of a picture change, so it waits for the owner's yes: docs/handoff/perf2-load.md.) */
function sheet(list: Label[]): Sheet {
  const W = 2048;
  let x = 0,
    y = 0,
    row = 0;
  const cells = list.map((l) => {
    const w = Math.min(W, Math.ceil(l.w * (l.px ?? PX))),
      h = Math.ceil(l.h * (l.px ?? PX));
    if (x + w > W) ((x = 0), (y += row + 2), (row = 0));
    const c = { x, y, w, h };
    x += w + 2;
    row = Math.max(row, h);
    return c;
  });
  return { W, H: 2 ** Math.ceil(Math.log2(Math.max(16, y + row))), k: 1, cells };
}

/** MOBILE: one 1024 x 1024 sheet, the tallest signs first, at the largest scale they all fit at. (HIRISE's full one is
 * 2048 x 16384: an iPhone makes no canvas over 16.7 million pixels, and shrunk to the preset's 1024 it was 128 wide.) */
export function sheetLite(list: Pick<Label, "w" | "h" | "px">[]): Sheet {
  const S = 1024;
  const order = list
    .map((_, i) => i)
    .sort((i, j) => list[j].h * (list[j].px ?? PX) - list[i].h * (list[i].px ?? PX) || i - j);
  for (let k = 1; ; k *= 0.96) {
    const cells: Sheet["cells"] = [];
    let x = 0,
      y = 0,
      row = 0,
      fits = true;
    for (const i of order) {
      const px = (list[i].px ?? PX) * k;
      const w = Math.max(1, Math.ceil(list[i].w * px)),
        h = Math.max(1, Math.ceil(list[i].h * px));
      if (x + w > S) ((x = 0), (y += row + 2), (row = 0));
      cells[i] = { x, y, w, h };
      x += w + 2;
      row = Math.max(row, h);
      if (w > S || y + row > S) {
        fits = false;
        break;
      }
    }
    if (fits) return { W: S, H: S, k, cells };
  }
}

export function labels(list: Label[], a: Air): THREE.Mesh {
  const { W, H, k, cells } = TEX.lite ? sheetLite(list) : sheet(list);
  const pos: number[] = [],
    uv: number[] = [],
    col: number[] = [];
  list.forEach((l, i) => {
    const c = cells[i];
    const an = (l.yaw * Math.PI) / 180;
    const n: V3 = [Math.sin(an), 0, Math.cos(an)],
      r: V3 = [Math.cos(an), 0, -Math.sin(an)];
    const P = (s: number, t: number): V3 => [
      l.p[0] + r[0] * (l.w / 2) * s + n[0] * 0.03,
      l.p[1] + l.h * t,
      l.p[2] + r[2] * (l.w / 2) * s + n[2] * 0.03,
    ];
    const u0 = c.x / W,
      u1 = (c.x + c.w) / W,
      v0 = 1 - (c.y + c.h) / H,
      v1 = 1 - c.y / H;
    const q = [P(-1, 0), P(1, 0), P(1, 1), P(-1, 1)];
    const t = [
      [u0, v0],
      [u1, v0],
      [u1, v1],
      [u0, v1],
    ];
    for (const k of [0, 1, 2, 0, 2, 3]) {
      pos.push(...q[k]);
      uv.push(...t[k]);
      col.push(...l.lit, l.emit ?? 0);
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute("aL", new THREE.Float32BufferAttribute(col, 4));
  g.computeBoundingSphere();
  const u = { ...airUniforms(a), map: { value: null as THREE.Texture | null } };
  const m = new THREE.Mesh(
    g,
    new THREE.ShaderMaterial({
      uniforms: u,
      transparent: true,
      vertexShader: /* glsl */ `
        attribute vec4 aL; varying vec4 vL; varying vec2 vUv; varying vec3 vW;
        void main() { vL = aL; vUv = uv; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz;
          gl_Position = projectionMatrix * viewMatrix * w; }`,
      fragmentShader: /* glsl */ `
        ${FOG_GLSL}
        uniform sampler2D map; varying vec4 vL; varying vec2 vUv; varying vec3 vW;
        void main() {
          vec4 t = texture2D(map, vUv);
          if (t.a < 0.02) discard;
          vec3 c = t.rgb * vL.rgb + t.rgb * vL.a;
          gl_FragColor = vec4(air(c, length(vW - cameraPosition)), t.a);
        }`,
    }),
  );
  if (typeof document === "undefined" || !list.length) {
    m.visible = false;
    return m;
  }
  const cv = document.createElement("canvas");
  cv.width = W;
  cv.height = H;
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  u.map.value = tex;
  const paint = () => {
    const g2 = cv.getContext("2d")!;
    g2.clearRect(0, 0, W, H);
    list.forEach((l, i) => {
      const c = cells[i];
      g2.save();
      g2.beginPath();
      g2.rect(c.x, c.y, c.w, c.h);
      g2.clip();
      g2.translate(c.x, c.y);
      if (k !== 1) g2.scale(k, k);
      l.draw(g2, c.w / k, c.h / k);
      g2.restore();
    });
    tex.needsUpdate = true;
  };
  paint();
  void dressing(envFonts().then(paint));
  return m;
}

/** The group every arena's surroundings hang under (userData.env: tools/envshots.ts hides it for the cost). */
export function envGroup(): THREE.Group {
  const g = new THREE.Group();
  g.userData.env = true;
  return g;
}
