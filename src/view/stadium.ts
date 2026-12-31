// The Stadium's bowl (docs/arenas.md, docs/style.md): everything round the arena outside the play space, deco only.
// Two tiers of seating in 32 sections (aisle staircases with nosings and handrails between them, a cross walkway
// with vomitory tunnels in each tier, section numbers on the walkway walls), a concourse under the upper tier's
// overhang (gates A..P, lit concessions), the suites / press box band, an LED sponsor ribbon on the upper fascia
// (billboards.ts via stadiumFascia), two video screens on the rim and six floodlight towers (their light is
// data/lights.json's ring, baked into the arena). The bowl's light is baked here once into vertex colours (the six
// floodlight heads with occlusion by the tiers, sky, overhang shade, riser AO). The crowd: one draw of row cards
// drawing seated / standing people per seat procedurally (seat gaps, shirts, arms; far away each seat averages to
// a mottled band, no shimmer) and one instanced draw of low-poly figures in the two front rows that swap with the
// cards by distance. They cheer per section: a kill stands up the stands near it, the hoop jump the whole north
// end, waves run round from both, and an idle Mexican wave goes round now and then (Crowd.handle / update from the
// game loop); three sections in eight wear a player's colour and go up for his kills; phones and cameras flash.
import { DAY_GLSL, DAY_U } from "./day/relight.ts";
import * as THREE from "three";
import type { Herd } from "./herds.ts";
import { HOOP } from "../sim/arenas/battle.ts";
import { GLOW, glsl } from "./glow.ts";
import type { GameEvent, World } from "../sim/world.ts";
import { SKY_TIME } from "./backdrop.ts";
import { noiseTexture } from "./noise.ts";
import { HASH_GLSL as N2_GLSL } from "./env/kit.ts";
import { ENV_GLSL, envL, envUniforms } from "./env/envTex.ts";
import { HoopLights } from "./stadiumHoop.ts";
import { Screens, TEAM_COLS } from "./stadiumScreen.ts";
import { THEMES, showColor } from "./themes.ts";

const NS = 32;
const DA = (Math.PI * 2) / NS;
const AISLE = 1.0;
const SEAT = 0.55;
/** Vomitory slot half width (m). */
const VW = 1.3;
type V3 = [number, number, number];
const P = (a: number, r: number, y: number): V3 => [Math.sin(a) * r, y, Math.cos(a) * r];

interface TierSpec {
  r0: number;
  y0: number;
  tread: number;
  riser: number;
  front: number;
  back: number;
  walkW: number;
  wallH: number;
  seat: string;
  num0: number;
  tier: number;
}
const LOWER: TierSpec = {
  r0: 114.6,
  y0: 17.6,
  tread: 0.85,
  riser: 0.4,
  front: 10,
  back: 12,
  walkW: 2.2,
  wallH: 1.2,
  seat: "#5a2a1a",
  num0: 101,
  tier: 0,
};
const UPPER: TierSpec = {
  r0: 133.5,
  y0: 38.2,
  tread: 0.8,
  riser: 0.55,
  front: 7,
  back: 14,
  walkW: 2.0,
  wallH: 1.2,
  seat: "#1c2a4c",
  num0: 201,
  tier: 1,
};
interface Row {
  r: number;
  d: number;
  y: number;
  /** Tread top of the row in front (riser bottom). */
  yp: number;
  walk: boolean;
  /** Seat row index within the tier (-1 for the walkway). */
  k: number;
}
function tierRows(t: TierSpec): Row[] {
  const out: Row[] = [];
  let r = t.r0,
    y = t.y0,
    yp = t.y0 - 0.8,
    k = 0;
  for (let i = 0; i < t.front + 1 + t.back; i++) {
    const walk = i === t.front;
    const d = walk ? t.walkW : t.tread;
    out.push({ r, d, y, yp, walk, k: walk ? -1 : k++ });
    r += d;
    yp = y;
    y += walk ? t.wallH : t.riser;
  }
  return out;
}
const LROWS = tierRows(LOWER);
const UROWS = tierRows(UPPER);
const lastL = LROWS[LROWS.length - 1];
const lastU = UROWS[UROWS.length - 1];
/** Concourse (behind the lower tier, under the upper one), the suites band and the upper fascia. */
const CONC = { r0: lastL.r + lastL.d, r1: 139, y: lastL.y + LOWER.riser };
const SUITE = { r: 139.5, y0: CONC.y + 4, y1: 35.6 };
const FASCIA = { r: UPPER.r0 - 0.1, y0: SUITE.y1, y1: UPPER.y0 + 0.6 };
const RIM = { r: lastU.r + lastU.d, y: lastU.y + 1.2 };
/** Innermost radius of the bowl (its front parapet), outside the arena wall (r 110-114). */
export const BOWL_R0 = LOWER.r0 - 0.4;
/** Floodlight heads (data/lights.json stadium ring: off 30, r 155, y 73). */
const TOWER = { n: 6, off: 30, r: 155, y: 73, mast: 162 };
const HEADS: V3[] = Array.from({ length: TOWER.n }, (_, i) =>
  P(((TOWER.off + (i * 360) / TOWER.n) * Math.PI) / 180, TOWER.r, TOWER.y),
);
/** How hard each tower burns (data/lights.json stadium spots): the two north towers (30 and 330 degrees) are the
 * key, east / west run at half, the south pair is a warm fill. */
const TOWER_W = [1, 0.5, 0.32, 0.32, 0.5, 1];
/** The beams that show as shafts in the haze: tower, where it lands on the floor (x, z), colour (the bake's). */
const BEAMS: { tower: number; to: [number, number]; col: V3 }[] = [
  { tower: 5, to: [-45, 40], col: [0.72, 0.82, 1] },
  { tower: 5, to: [10, -45], col: [0.72, 0.82, 1] },
  { tower: 0, to: [45, 40], col: [0.72, 0.82, 1] },
  { tower: 0, to: [-10, -45], col: [0.72, 0.82, 1] },
  { tower: 1, to: [75, 0], col: [0.9, 0.88, 0.82] },
  { tower: 4, to: [-75, 0], col: [0.9, 0.88, 0.82] },
  { tower: 2, to: [60, -70], col: [1, 0.8, 0.55] },
  { tower: 3, to: [-60, -70], col: [1, 0.8, 0.55] },
];

/** Stepped surface height of a tier at radius r (or -Infinity outside it). */
function surf(rows: Row[], r: number): number {
  if (r < rows[0].r || r > rows[rows.length - 1].r + rows[rows.length - 1].d) return -Infinity;
  for (let i = rows.length - 1; i >= 0; i--) if (r >= rows[i].r) return rows[i].y;
  return -Infinity;
}
/** The tiers' solid per 5 cm of radius: the lower tier's top (from 9 m up) and the upper tier's bottom / top. */
const LUT_R0 = 112,
  LUT_N = 900;
const LUT = (() => {
  const lo = new Float32Array(LUT_N).fill(-1),
    u0 = new Float32Array(LUT_N).fill(-1),
    u1 = new Float32Array(LUT_N).fill(-1);
  for (let i = 0; i < LUT_N; i++) {
    const r = LUT_R0 + i * 0.05;
    if (r > LOWER.r0 - 0.6 && r < CONC.r1) lo[i] = (r > CONC.r0 ? CONC.y : surf(LROWS, r)) - 0.02;
    if (r > FASCIA.r && r < RIM.r) {
      u0[i] = r > CONC.r1 ? 9 : FASCIA.y0;
      u1[i] = Math.max(surf(UROWS, r), FASCIA.y1) - 0.02;
    }
  }
  return { lo, u0, u1 };
})();
/** Inside the solid of a tier (the lower one down to the arena wall top, the upper one down to its soffit). */
function solid(r: number, y: number): boolean {
  const i = Math.round((r - LUT_R0) * 20);
  if (i < 0 || i >= LUT_N) return false;
  return (y > 9 && y < LUT.lo[i]) || (y > LUT.u0[i] && y < LUT.u1[i]);
}
const MARCH = Array.from({ length: 14 }, (_, s) => ((s + 1) / 15) ** 1.6 * 0.6);

/** Baked light at a point with normal n: the floodlight heads (occluded by the tiers), sky and bounce. */
function bake(p: V3, n: V3): number {
  const o: V3 = [p[0] + n[0] * 0.2, p[1] + n[1] * 0.2, p[2] + n[2] * 0.2];
  let flood = 0;
  for (const [hi, h] of HEADS.entries()) {
    const lx = h[0] - o[0],
      ly = h[1] - o[1],
      lz = h[2] - o[2];
    const d = Math.hypot(lx, ly, lz);
    const ndl = (n[0] * lx + n[1] * ly + n[2] * lz) / d;
    if (ndl <= 0) continue;
    let hit = false;
    for (let s = 0; s < MARCH.length && !hit; s++) {
      const t = MARCH[s];
      const x = o[0] + lx * t,
        y = o[1] + ly * t,
        z = o[2] + lz * t;
      hit = solid(Math.hypot(x, z), y);
    }
    if (!hit) flood += TOWER_W[hi] * ndl * Math.min(1.6, (260 / d) ** 2);
  }
  const r = Math.hypot(o[0], o[2]);
  // sky: open above, a slot of sky under the overhang
  const under = r > FASCIA.r - 2 && r < SUITE.r + 1 && o[1] < FASCIA.y0;
  const sky = (under ? 0.22 : 1) * (0.55 + 0.45 * Math.max(0, n[1]));
  // the floods are aimed at the floor: the stands get their spill, most of it from the two key towers opposite
  return 0.34 * flood + 0.07 * sky + 0.04;
}

const lin = (c: string): V3 => {
  const k = new THREE.Color(c).convertSRGBToLinear();
  return [k.r, k.g, k.b];
};
const C = {
  concrete: lin("#8a867e"),
  step: lin("#a29d92"),
  nosing: lin("#d8b020"),
  wall: lin("#28324a"),
  dark: lin("#15171c"),
  steel: lin("#3a3e46"),
  rail: lin("#c0c4cc"),
  fascia: lin("#1c2028"),
  glass: [0.6, 0.4, 0.2] as V3,
  glassDim: [0.03, 0.028, 0.026] as V3,
  lamp: [4, 3.6, 3] as V3,
  warm: [1.8, 1.1, 0.5] as V3,
  mouth: [0.05, 0.035, 0.02] as V3,
  /** Galvanised lattice steel in the floodlights' spill (the masts stand behind the heads, so the bake leaves them
   * black against the sky: they carry their own light, brighter toward the head). */
  mastLo: [0.035, 0.038, 0.046] as V3,
  mastHi: [0.15, 0.15, 0.16] as V3,
  beacon: [3.2, 0.25, 0.12] as V3,
  housing: [0.02, 0.021, 0.024] as V3,
};

const FAN = [0, 1, 2, 0, 2, 3];
/** Vertex-coloured triangles; colours are linear albedo x baked light (emissive ones as given, w = 0). */
class Builder {
  pos: number[] = [];
  col: number[] = [];
  private cache = new Map<number, number>();
  /** The bake, cached: the six towers repeat every 60 degrees, so a point is looked up in its 60-degree slice
   * (0.5 degree, 0.25 m, normal in the radial frame to 0.1). */
  private light(p: V3, n: V3): number {
    const a = Math.atan2(p[0], p[2]),
      r = Math.hypot(p[0], p[2]);
    const per = Math.PI / 3,
      off = (TOWER.off * Math.PI) / 180;
    const am = Math.round((((((a - off) % per) + per) % per) * 360) / Math.PI) / (360 / Math.PI);
    const ca = Math.cos(a),
      sa = Math.sin(a);
    const nr = n[0] * sa + n[2] * ca,
      nt = n[0] * ca - n[2] * sa;
    const q4 = (v: number) => Math.round(v * 4),
      q10 = (v: number) => Math.round(v * 10);
    // (11 + 13 + 11 + 5 + 5 + 5 bits: one exact integer)
    const k =
      ((((Math.round(am * 1000) * 8192 + q4(r)) * 2048 + q4(p[1]) + 1024) * 32 + q10(nr) + 16) * 32 + q10(nt) + 16) *
        32 +
      q10(n[1]) +
      16;
    let v = this.cache.get(k);
    if (v === undefined) {
      const b = am + off,
        cb = Math.cos(b),
        sb = Math.sin(b);
      v = bake(P(b, r, p[1]), [nr * sb + nt * cb, n[1], nr * cb - nt * sb]);
      this.cache.set(k, v);
    }
    return v;
  }
  /** A quad a b c d (any winding: turned to face `want`), ao per corner. */
  quad(a: V3, b: V3, c: V3, d: V3, alb: V3, want: V3, o: { emit?: boolean; ao?: number[] } = {}): void {
    const ux = b[0] - a[0],
      uy = b[1] - a[1],
      uz = b[2] - a[2],
      vx = d[0] - a[0],
      vy = d[1] - a[1],
      vz = d[2] - a[2];
    let n: V3 = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    const l = Math.hypot(...n) || 1;
    n = [n[0] / l, n[1] / l, n[2] / l];
    let ps = [a, b, c, d],
      ao = o.ao ?? [1, 1, 1, 1];
    if (n[0] * want[0] + n[1] * want[1] + n[2] * want[2] < 0) {
      ps = [a, d, c, b];
      ao = [ao[0], ao[3], ao[2], ao[1]];
      n = [-n[0], -n[1], -n[2]];
    }
    const cs = ps.map((p, i) => {
      if (o.emit) return [alb[0], alb[1], alb[2], 0];
      const L = this.light(p, n) * ao[i];
      return [alb[0] * L, alb[1] * L, alb[2] * L, 1];
    });
    for (const i of FAN) {
      const p = ps[i],
        c = cs[i];
      this.pos.push(p[0], p[1], p[2]);
      this.col.push(c[0], c[1], c[2], c[3]);
    }
  }
  /** A box from its centre, half sizes along the radial frame at angle a (x: tangent, y: up, z: inward). */
  box(c: V3, h: V3, a: number, alb: V3, o: { emit?: boolean; faces?: string } = {}): void {
    const ax: V3 = [-Math.cos(a), 0, Math.sin(a)],
      ay: V3 = [0, 1, 0],
      az: V3 = [-Math.sin(a), 0, -Math.cos(a)];
    this.obox(c, [ax, ay, az], h, alb, o);
  }
  /** An oriented box: axes (unit), half sizes; faces: subset of "xXyYzZ" to draw (default all but -y). */
  obox(c: V3, axes: V3[], h: V3, alb: V3, o: { emit?: boolean; faces?: string } = {}): void {
    const faces = o.faces ?? "xXYzZ";
    const pt = (sx: number, sy: number, sz: number): V3 => [
      c[0] + axes[0][0] * h[0] * sx + axes[1][0] * h[1] * sy + axes[2][0] * h[2] * sz,
      c[1] + axes[0][1] * h[0] * sx + axes[1][1] * h[1] * sy + axes[2][1] * h[2] * sz,
      c[2] + axes[0][2] * h[0] * sx + axes[1][2] * h[1] * sy + axes[2][2] * h[2] * sz,
    ];
    const neg = (v: V3): V3 => [-v[0], -v[1], -v[2]];
    if (faces.includes("X")) this.quad(pt(1, -1, -1), pt(1, 1, -1), pt(1, 1, 1), pt(1, -1, 1), alb, axes[0], o);
    if (faces.includes("x"))
      this.quad(pt(-1, -1, -1), pt(-1, 1, -1), pt(-1, 1, 1), pt(-1, -1, 1), alb, neg(axes[0]), o);
    if (faces.includes("Y")) this.quad(pt(-1, 1, -1), pt(1, 1, -1), pt(1, 1, 1), pt(-1, 1, 1), alb, axes[1], o);
    if (faces.includes("y"))
      this.quad(pt(-1, -1, -1), pt(1, -1, -1), pt(1, -1, 1), pt(-1, -1, 1), alb, neg(axes[1]), o);
    if (faces.includes("Z")) this.quad(pt(-1, -1, 1), pt(1, -1, 1), pt(1, 1, 1), pt(-1, 1, 1), alb, axes[2], o);
    if (faces.includes("z"))
      this.quad(pt(-1, -1, -1), pt(1, -1, -1), pt(1, 1, -1), pt(-1, 1, -1), alb, neg(axes[2]), o);
  }
  /** A thin bar between two points (square section 2 w). */
  bar(p: V3, q: V3, w: number, alb: V3, o: { emit?: boolean } = {}): void {
    const dx = q[0] - p[0],
      dy = q[1] - p[1],
      dz = q[2] - p[2];
    const L = Math.hypot(dx, dy, dz) || 1;
    const t: V3 = [dx / L, dy / L, dz / L];
    const ref: V3 = Math.abs(t[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
    const s1 = norm(cross(t, ref)),
      s2 = cross(s1, t);
    const c: V3 = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2, (p[2] + q[2]) / 2];
    this.obox(c, [s1, s2, t], [w, w, L / 2], alb, { ...o, faces: "xXyY" });
  }
  /** A ring band (vertical face at r facing in, or flat at y facing up) from angle a0 to a1. */
  arcWall(
    a0: number,
    a1: number,
    r: number,
    y0: number,
    y1: number,
    alb: V3,
    o: { emit?: boolean; out?: boolean } = {},
  ) {
    const m = Math.max(1, Math.ceil(((a1 - a0) * r) / 9));
    for (let j = 0; j < m; j++) {
      const b0 = a0 + ((a1 - a0) * j) / m,
        b1 = a0 + ((a1 - a0) * (j + 1)) / m;
      const bm = (b0 + b1) / 2;
      const s = o.out ? 1 : -1;
      this.quad(
        P(b0, r, y0),
        P(b1, r, y0),
        P(b1, r, y1),
        P(b0, r, y1),
        alb,
        [s * Math.sin(bm), 0, s * Math.cos(bm)],
        o,
      );
    }
  }
  arcFloor(
    a0: number,
    a1: number,
    r0: number,
    r1: number,
    y: number,
    alb: V3,
    o: { emit?: boolean; down?: boolean } = {},
  ) {
    const m = Math.max(1, Math.ceil(((a1 - a0) * r1) / 9));
    for (let j = 0; j < m; j++) {
      const b0 = a0 + ((a1 - a0) * j) / m,
        b1 = a0 + ((a1 - a0) * (j + 1)) / m;
      this.quad(P(b0, r0, y), P(b1, r0, y), P(b1, r1, y), P(b0, r1, y), alb, [0, o.down ? -1 : 1, 0], o);
    }
  }
  /** A rail along an arc at height y (top bar and posts). */
  arcRail(a0: number, a1: number, r: number, y: number, h = 1, alb = C.rail): void {
    // flat ribbons facing the middle: a top rail and posts every ~6 m (thin things read fine as one quad)
    this.arcWall(a0, a1, r, y + h - 0.07, y + h, alb);
    const m = Math.max(1, Math.ceil(((a1 - a0) * r) / 6));
    for (let j = 0; j <= m; j++) {
      const b0 = a0 + ((a1 - a0) * j) / m;
      this.arcWall(b0 - 0.03 / r, b0 + 0.03 / r, r, y, y + h - 0.07, alb);
    }
  }
  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute("color", new THREE.Float32BufferAttribute(this.col, 4));
    g.computeBoundingSphere();
    return g;
  }
}
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a: V3): V3 => {
  const l = Math.hypot(...a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
const inward = (a: number): V3 => [-Math.sin(a), 0, -Math.cos(a)];

// ── the crowd's seats: the same hash in JS (figures) and GLSL (cards) so both LODs agree ──

function hu(x: number): number {
  x >>>= 0;
  x ^= x >>> 16;
  x = Math.imul(x, 0x7feb352d) >>> 0;
  x ^= x >>> 15;
  x = Math.imul(x, 0x846ca68b) >>> 0;
  x ^= x >>> 16;
  return x >>> 0;
}
const seatRand = (row: number, seat: number, k: number) =>
  hu((hu(row * 4096 + seat) ^ Math.imul(k, 0x9e3779b9)) >>> 0) / 4294967296;
const SHIRTS = [
  "#c8501c",
  "#e06a28",
  "#e8e4dc",
  "#2a2e38",
  "#1a1c22",
  "#22305a",
  "#3a5aa0",
  "#8a2a22",
  "#6a6a70",
  "#c8a030",
  "#2e5a3a",
  "#1a1c22",
  "#4a4a52",
  "#d8d4cc",
  // (the last four: the players' colours, on the sections that came for one of them)
  "#2a58bc",
  "#b82a20",
  "#cc9c1e",
  "#2c8a48",
].map(lin);
const NSHIRT = SHIRTS.length - 4;
/** Whose section it is: three in eight, a player each round the bowl, the upper tier half a turn of that on; -1 = anybody's. */
const fansOf = (section: number, tier: number): number => {
  const g = (section + tier * 4) % 32;
  return g % 8 < 3 ? g >> 3 : -1;
};
const SKINS = ["#f0c8a0", "#d8a078", "#a86c48", "#6c4028", "#e8b890"].map(lin);
const HAIR = ["#1c140e", "#3a2414", "#6a4a24", "#c8a058", "#101010", "#8a8a8a"].map(lin);
const PANTS = ["#1c2030", "#2c2c30", "#30405a", "#4a3a2a"].map(lin);
/** Distance (m) where a front-row figure gives way to its card (per seat between NEAR and NEAR + 30). */
const NEAR = 70;

interface Card {
  a0: number;
  a1: number;
  r: number;
  y: number;
  row: number;
  dens: number;
  near: boolean;
  seat: V3;
}

const HASH_GLSL = /* glsl */ `
uint hu(uint x){ x ^= x >> 16u; x *= 0x7feb352du; x ^= x >> 15u; x *= 0x846ca68bu; x ^= x >> 16u; return x; }
float sr(uint s, uint k){ return float(hu(s ^ (k * 0x9e3779b9u))) / 4294967296.0; }
`;
const CHEER_GLSL = /* glsl */ `
uniform float uCheer[${NS}];
float cheerAt(vec3 p){
  float a = atan(p.x, p.z) / ${DA.toFixed(8)};
  a = mod(a + ${NS}.0, ${NS}.0);
  int i0 = int(floor(a));
  int i1 = i0 + 1 >= ${NS} ? 0 : i0 + 1;
  return mix(uCheer[i0], uCheer[i1], fract(a));
}
`;

/** Coloured spill off the two video screens (themes.ts show), strongest on the stands round each screen. */
const SHOW_GLSL = /* glsl */ `
uniform vec3 uShowC[2];
vec3 showAt(vec3 p){
  float dn = abs(atan(p.x, p.z)), ds = 3.14159265 - dn;
  return uShowC[0] * exp(-dn * dn * 2.2) + uShowC[1] * exp(-ds * ds * 2.2);
}
`;
/** The floodlights' colour on what they light in the bowl (cool white against the warm concourse). */
const KEY_TINT = "vec3(0.7, 0.76, 0.86)";

/** The light on a seat's people: what the bowl's bake says of it by day, and the floodlights' spill turned up onto the
 * stands by night (a crowd nobody can see is no crowd). Needs DAY_GLSL. */
const SEAT_LIGHT = /* glsl */ `
vec3 seatLight(float l) { return ${KEY_TINT} * (l * dyLit + (l + 0.07) * 3.1 * dyLamp.x * vec3(1.0, 0.97, 0.92)); }
`;

const cardVert = /* glsl */ `
attribute vec4 aInfo; attribute vec3 aSeat;
varying vec2 vUv; varying float vD; varying float vLight; varying float vCheer; varying vec4 vInfo; varying vec3 vSeat;
varying vec3 vShow;
${CHEER_GLSL}
${SHOW_GLSL}
void main(){
  vUv = uv; vInfo = aInfo; vLight = aSeat.x; vSeat = aSeat;
  vShow = showAt(position);
  vCheer = cheerAt(position);
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vD = -mv.z;
  gl_Position = projectionMatrix * mv;
}`;
const cardFrag = /* glsl */ `
uniform vec3 uShirt[${SHIRTS.length}]; uniform vec3 uSkin[${SKINS.length}]; uniform vec3 uHair[${HAIR.length}];
uniform vec3 uPants[${PANTS.length}];
uniform float uTime; uniform vec3 fogCol; uniform float fogDensity; uniform vec2 uPop; uniform float uFlashAt;
${DAY_GLSL}
${SEAT_LIGHT}
varying vec2 vUv; varying float vD; varying float vLight; varying float vCheer; varying vec4 vInfo; varying vec3 vSeat;
varying vec3 vShow;
${HASH_GLSL}
float box(vec2 p, vec2 c, vec2 h, float r){ vec2 d = abs(p - c) - h + r; return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0) - r; }
float seg(vec2 p, vec2 a, vec2 b){ vec2 pa = p - a, ba = b - a; float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0); return length(pa - ba * h); }
void main(){
  float cell = floor(vUv.x);
  uint s = hu(uint(vInfo.x + 0.5) * 4096u + uint(cell));
  float x = (fract(vUv.x) - 0.5) * ${SEAT.toFixed(2)};
  float y = vUv.y;
  bool occ = sr(s, 0u) < vInfo.y;
  // front rows: the figure draws this seat up close
  if (vInfo.z > 0.5 && occ && vD < ${NEAR.toFixed(1)} + 30.0 * sr(s, 7u)) discard;
  int seatRow = int(vInfo.x + 0.5), block = (seatRow / 64 + (seatRow / 32 % 2) * 4) % 32;
  int own = block % 8 < 3 && sr(s, 14u) < 0.55 ? ${NSHIRT} + block / 8 : int(sr(s, 1u) * ${NSHIRT}.0);
  vec3 shirt = uShirt[own];
  vec3 skin = uSkin[int(sr(s, 2u) * ${SKINS.length}.0)];
  vec3 hair = uHair[int(sr(s, 3u) * ${HAIR.length}.0)];
  vec3 pants = uPants[int(sr(s, 8u) * ${PANTS.length}.0)];
  vec3 seatC = vSeat.yzz * vec3(1.0, 1.0, 0.0) + vec3(0.0, 0.0, vInfo.w);
  float ch = vCheer;
  float bias = sr(s, 4u);
  float stand = occ ? smoothstep(0.3 + 0.5 * bias, 0.45 + 0.5 * bias, ch) : 0.0;
  float ph = sr(s, 6u) * 6.283;
  float arms = occ ? smoothstep(0.15 + 0.6 * sr(s, 5u), 0.3 + 0.6 * sr(s, 5u), ch) : 0.0;
  // somebody is always up to something: an arm waved, a turn on their feet, the row swaying
  float slot = uTime * 0.45 + sr(s, 11u) * 97.0, gf = fract(slot);
  float mood = occ ? sr(s ^ (uint(slot) * 7919u), 12u) : 1.0, turn = smoothstep(0.0, 0.12, gf) * smoothstep(1.0, 0.75, gf);
  arms = max(arms, step(mood, 0.05 + 0.2 * ch) * turn);
  stand = max(stand, step(mood, 0.018) * turn);
  float jit = (sr(s, 9u) - 0.5) * 0.08 + sin(uTime * 1.1 + cell * 0.35 + vInfo.x * 0.9) * 0.02 + stand * sin(uTime * 7.0 + ph) * 0.02;
  float hip = 0.45 + 0.42 * stand + abs(sin(uTime * 9.0 + ph)) * 0.05 * stand;
  // pixel footprint (m / px): near draws shapes, far averages the seat
  float fw = max(fwidth(vUv.x) * ${SEAT.toFixed(2)}, fwidth(y));
  float aa = max(fw, 0.004);
  // near: back to front: seat back, legs, torso, arms, head
  vec3 c = vec3(0.0); float a = 0.0;
  float k;
  // (each only where the blend at the end shows any of it)
  float lod = smoothstep(0.05, 0.12, fw);
  if (lod < 1.0) {
  float dSeat = box(vec2(x, y), vec2(0.0, 0.45), vec2(0.23, 0.3), 0.04);
  k = 1.0 - smoothstep(-aa, aa, dSeat);
  c = mix(c, seatC * (0.6 + 0.5 * smoothstep(0.15, 0.75, y)), k); a = max(a, k);
  if (y < 0.2) { a = 1.0; c = mix(vec3(0.0), c, k); }
  if (occ) {
    float dLeg = box(vec2(x, y), vec2(jit, hip * 0.5), vec2(0.15, hip * 0.5), 0.03);
    k = 1.0 - smoothstep(-aa, aa, dLeg); c = mix(c, pants * 0.7, k); a = max(a, k);
    float dT = box(vec2(x, y), vec2(jit, hip + 0.27), vec2(0.19, 0.27), 0.08);
    k = 1.0 - smoothstep(-aa, aa, dT); c = mix(c, shirt * (0.75 + 0.35 * (y - hip) / 0.55), k); a = max(a, k);
    if (arms > 0.01) {
      float sh = hip + 0.48;
      float w = sin(uTime * 10.0 + ph) * 0.12 * arms;
      vec2 hl = vec2(jit - 0.2 - 0.14 * arms + w, sh + 0.05 + 0.45 * arms);
      vec2 hr = vec2(jit + 0.2 + 0.14 * arms + w, sh + 0.05 + 0.45 * arms);
      float dA = min(seg(vec2(x, y), vec2(jit - 0.17, sh), hl), seg(vec2(x, y), vec2(jit + 0.17, sh), hr)) - 0.05;
      k = (1.0 - smoothstep(-aa, aa, dA)) * step(0.02, arms);
      float hand = min(length(vec2(x, y) - hl), length(vec2(x, y) - hr));
      c = mix(c, hand < 0.08 ? skin : shirt * 0.85, k); a = max(a, k);
    }
    vec2 hc = vec2(jit, hip + 0.68);
    float dH = length(vec2(x, y) - hc) - 0.115;
    k = 1.0 - smoothstep(-aa, aa, dH);
    vec3 head = y > hc.y + 0.02 + 0.05 * sr(s, 10u) ? hair : skin * (0.85 + 0.3 * (y - hc.y + 0.1) / 0.2);
    c = mix(c, head, k); a = max(a, k);
  }
  }
  // far: the seat's average colour, a band up to the shoulders (standing: taller)
  // far: a shirt block with a head on it per occupied seat (seat back when empty), pulled toward the crowd's tone
  if (lod > 0.0) {
  vec3 crowd = vec3(0.16, 0.12, 0.1);
  float top = occ ? hip + 0.8 : 0.75;
  float neck = hip + 0.56;
  float dx = abs(x - jit);
  // shoulders narrower than the seat, the head narrower still, raised arms either side of it: the row behind
  // shows between people, so the far crowd keeps its grain instead of turning into a wall of blocks
  vec3 avg = seatC * (0.35 + 0.3 * smoothstep(0.15, 0.75, y));
  float af = y < 0.75 && dx < 0.23 ? 1.0 : 0.0;
  if (y < 0.2) { af = 1.0; avg = vec3(0.0); }
  if (occ) {
    if (y > neck) {
      if (dx < 0.115 && y < top) { af = 1.0; avg = y > hip + 0.7 ? hair : skin; }
      else if (arms > 0.4 && dx > 0.17 && dx < 0.26 && y < top + 0.3 * arms) { af = 1.0; avg = y > top + 0.12 ? skin : shirt * 0.85; }
    } else if (y > 0.2 && dx < 0.21) { af = 1.0; avg = (y < hip ? pants * 0.7 : shirt) * (0.72 + 0.35 * smoothstep(0.3, neck, y)); }
  }
  avg = mix(avg, crowd, 0.22);
  // further still (a seat under ~2 px): a shirt-and-head block per seat, which cannot shimmer
  float lod2 = smoothstep(0.18, 0.34, fw);
  vec3 blk = mix(occ ? (y > neck ? mix(skin, hair, 0.4) : shirt) : seatC * 0.55, crowd, 0.3);
  avg = mix(avg, blk, lod2);
  af = mix(af, y < (occ ? 1.12 + 0.42 * stand : 0.75) ? 1.0 : 0.0, lod2);
  c = mix(c, avg, lod); a = mix(a, af, lod);
  }
  // a phone or a camera going off
  float pop = occ && sr(s ^ (uint(uTime * 9.0) * 15485863u), 13u) < uPop.x + uPop.y * ch && abs(x - jit) < 0.2 + 0.8 * fw && abs(y - hip - 0.75) < 0.2 + 0.9 * fw ? 1.0 : 0.0;
  if (max(a, pop) < 0.5) discard;
  c *= 1.0 + 0.09 * sin(cell * 0.21 - uTime * 1.6 + vInfo.x * 0.5);
  c *= seatLight(vLight) + vShow * dyLit;
  c = mix(c, vec3(0.92, 0.96, 1.0) * uFlashAt, pop);
  gl_FragColor = vec4(mix(c, fogCol, (1.0 - exp(-fogDensity * vD * (1.0 - 0.5 * dyLamp.x))) * (1.0 - 0.7 * pop)), 1.0);
}`;

/** The bowl, its crowd and the screens (a group with userData.crowd: the Crowd controller). */
export function makeStadium(fog: THREE.Color, fogDensity: number, lite = false): THREE.Group {
  const root = new THREE.Group();
  const show = { value: [new THREE.Vector3(), new THREE.Vector3()] };
  const b = new Builder();
  const cards: Card[] = [];
  const signs: { a: number; r: number; y: number; w: number; h: number; cell: number; lit: number }[] = [];
  const signCells: SignCell[] = [];
  /** aspect: the sign's width / height when it isn't the cell's 2 : 1 (the text is drawn squeezed to suit). */
  const signCell = (text: string, style: number, aspect = 2) => {
    const at = signCells.findIndex((c) => c.text === text && c.style === style && c.aspect === aspect);
    return at >= 0 ? at : signCells.push({ text, style, aspect }) - 1;
  };

  for (const T of [LOWER, UPPER]) {
    const rows = T.tier === 0 ? LROWS : UROWS;
    const seat = lin(T.seat);
    const walk = rows[T.front];
    // vomitory: a slot from the walkway into the rows behind it until there is head room
    const vomRows = rows.filter((r) => !r.walk && r.k >= T.front && r.y < walk.y + 2.5);
    const vomR1 = vomRows[vomRows.length - 1].r + vomRows[vomRows.length - 1].d;
    const vomTop = rows.find((r) => r.r >= vomR1)!;
    for (let i = 0; i < NS; i++) {
      const c = i * DA;
      const s0 = c - DA / 2,
        s1 = c + DA / 2;
      for (const [ri, row] of rows.entries()) {
        const ea = AISLE / row.r;
        const vw = VW / row.r;
        const spans: [number, number][] = vomRows.includes(row)
          ? [
              [s0 + ea, c - vw],
              [c + vw, s1 - ea],
            ]
          : [[s0 + ea, s1 - ea]];
        for (const [a0, a1] of spans) {
          // riser (painted behind a walkway) and tread (AO at the back, under the next riser)
          b.arcWall(a0, a1, row.r, row.yp, row.y, rows[ri - 1]?.walk ? C.wall : C.concrete);
          const m = Math.max(1, Math.ceil(((a1 - a0) * row.r) / 9));
          for (let j = 0; j < m; j++) {
            const b0 = a0 + ((a1 - a0) * j) / m,
              b1 = a0 + ((a1 - a0) * (j + 1)) / m;
            b.quad(
              P(b0, row.r, row.y),
              P(b1, row.r, row.y),
              P(b1, row.r + row.d, row.y),
              P(b0, row.r + row.d, row.y),
              row.walk ? C.step : C.concrete,
              [0, 1, 0],
              { ao: [1, 1, 0.7, 0.7] },
            );
          }
          if (!row.walk)
            cards.push({
              a0,
              a1,
              r: row.r + row.d - 0.14,
              y: row.y,
              row: i * 64 + T.tier * 32 + row.k,
              dens: densityOf(i, T.tier, row.k),
              near: T.tier === 0 && row.k === 0,
              seat,
            });
        }
        // the aisle staircase on the boundary at s1: two steps a row with yellow nosings; across the walkway flat,
        // then three steps up its back wall
        const aa0 = s1 - AISLE / row.r,
          aa1 = s1 + AISLE / row.r;
        if (row.walk) {
          b.arcWall(aa0, aa1, row.r, row.yp + T.riser / 2, row.y, C.concrete);
          b.arcFloor(aa0, aa1, row.r, row.r + row.d - 0.9, row.y, C.step);
          for (let st = 0; st < 3; st++) {
            const rr = row.r + row.d - 0.9 + st * 0.3,
              yy = row.y + ((st + 1) * T.wallH) / 3;
            b.arcWall(aa0, aa1, rr, yy - T.wallH / 3, yy - 0.06, C.concrete);
            b.arcWall(aa0, aa1, rr, yy - 0.06, yy, C.nosing);
            b.arcFloor(aa0, aa1, rr, rr + 0.3, yy, C.step);
          }
        } else {
          const prevTop = ri === 0 ? row.yp : rows[ri - 1].walk ? row.y : row.y - T.riser / 2;
          const steps: [number, number, number][] = [
            [row.r, prevTop, row.y],
            [row.r + row.d / 2, row.y, row.y + T.riser / 2],
          ];
          for (const [rr, y0, y1] of steps) {
            if (y1 - y0 > 0.07) {
              b.arcWall(aa0, aa1, rr, y0, y1 - 0.06, C.concrete);
              b.arcWall(aa0, aa1, rr, y1 - 0.06, y1, C.nosing);
            }
            b.arcFloor(aa0, aa1, rr, rr + row.d / 2, y1, C.step);
          }
        }
      }
      // aisle handrail down the middle of the staircase (front block and back block), posts every 3 rows
      for (const block of [rows.slice(0, T.front), rows.slice(T.front + 1)]) {
        const f = block[0],
          l = block[block.length - 1];
        const ra = f.r + 0.3,
          rb = l.r + l.d - 0.3;
        const ya = f.y + 0.95,
          yb = l.y + T.riser / 2 + 0.95;
        b.bar(P(s1, ra, ya), P(s1, rb, yb), 0.035, C.rail);
        for (let k = 0; k < block.length; k += 3) {
          const rr = block[k].r + 0.3;
          b.bar(P(s1, rr, block[k].y), P(s1, rr, ya + ((rr - ra) / (rb - ra)) * (yb - ya)), 0.025, C.rail);
        }
      }
      // the vomitory slot: side walls, floor, the dark mouth with a warm light over it, rails round the top
      const r0 = walk.r + walk.d;
      for (const sgn of [-1, 1]) {
        for (const row of vomRows) {
          const aw = c + (sgn * VW) / row.r;
          const t: V3 = [-sgn * Math.cos(aw), 0, sgn * Math.sin(aw)];
          b.quad(
            P(aw, row.r, walk.y),
            P(aw, row.r + row.d, walk.y),
            P(aw, row.r + row.d, row.y),
            P(aw, row.r, row.y),
            C.wall,
            t,
          );
        }
        const aw = c + (sgn * VW) / r0;
        const top = vomRows[vomRows.length - 1];
        b.bar(P(aw, r0, vomRows[0].y + 1.0), P(c + (sgn * VW) / vomR1, vomR1, top.y + 1.0), 0.035, C.rail);
        b.bar(P(aw, r0, vomRows[0].y), P(aw, r0, vomRows[0].y + 1.0), 0.03, C.rail);
      }
      const vm0 = c - VW / vomR1,
        vm1 = c + VW / vomR1;
      b.arcFloor(c - VW / r0, c + VW / r0, r0, vomR1, walk.y + 0.01, C.step);
      b.arcWall(vm0, vm1, vomR1, walk.y, vomTop.yp - 0.12, C.mouth, { emit: true });
      b.arcWall(vm0, vm1, vomR1, vomTop.yp - 0.12, vomTop.yp, C.warm, { emit: true });
      b.arcWall(vm0, vm1, vomR1, vomTop.yp, vomTop.y, C.concrete);
      b.arcRail(vm0, vm1, vomR1 + 0.15, vomTop.y, 0.95);
      // section number plates on the walkway wall either side of the slot
      const cell = signCell(`${T.num0 + i}`, T.tier);
      for (const sgn of [-1, 1])
        signs.push({ a: c + (sgn * (VW + 1.6)) / r0, r: r0 - 0.04, y: walk.y + 0.12, w: 2.0, h: 1.0, cell, lit: 0.9 });
    }
  }
  // the riser from the lower tier's top row up to the concourse
  b.arcWall(0, Math.PI * 2, CONC.r0, lastL.y, CONC.y, C.concrete);

  // lower front: the parapet behind the sponsor band and its rail
  b.arcWall(0, Math.PI * 2, LOWER.r0 - 0.4, 9.8, LOWER.y0 + 0.75, C.wall);
  b.arcFloor(0, Math.PI * 2, LOWER.r0 - 0.4, LOWER.r0, LOWER.y0 + 0.75, C.steel);
  b.arcRail(0, Math.PI * 2, LOWER.r0 - 0.25, LOWER.y0 + 0.75, 0.5);

  // the concourse: floor, front rail, back wall with gates (A..P) and lit concessions between, soffit lamps
  b.arcFloor(0, Math.PI * 2, CONC.r0, CONC.r1, CONC.y, C.step);
  b.arcRail(0, Math.PI * 2, CONC.r0 + 0.1, CONC.y, 1.0);
  for (let i = 0; i < NS; i++) {
    const c = i * DA,
      s0 = c - DA / 2,
      s1 = c + DA / 2;
    const gw = 2.0 / CONC.r1;
    if (i % 2 === 0) {
      b.arcWall(s0, c - gw, CONC.r1, CONC.y, SUITE.y0 - 0.4, C.wall);
      b.arcWall(c + gw, s1, CONC.r1, CONC.y, SUITE.y0 - 0.4, C.wall);
      b.arcWall(c - gw, c + gw, CONC.r1 + 2, CONC.y, CONC.y + 2.8, C.mouth, { emit: true });
      b.arcWall(c - gw, c + gw, CONC.r1, CONC.y + 2.8, SUITE.y0 - 0.4, C.wall);
      for (const sgn of [-1, 1]) {
        const aw = c + sgn * gw;
        b.quad(
          P(aw, CONC.r1, CONC.y),
          P(aw, CONC.r1 + 2, CONC.y),
          P(aw, CONC.r1 + 2, CONC.y + 2.8),
          P(aw, CONC.r1, CONC.y + 2.8),
          C.dark,
          [-sgn * Math.cos(aw), 0, sgn * Math.sin(aw)],
        );
      }
      b.arcFloor(c - gw, c + gw, CONC.r1, CONC.r1 + 2, CONC.y + 2.8, C.dark, { down: true });
      const g = String.fromCharCode(65 + i / 2);
      signs.push({
        a: c,
        r: CONC.r1 - 0.04,
        y: CONC.y + 2.95,
        w: 2.4,
        h: 0.6,
        cell: signCell(`GATE ${g}`, 2),
        lit: 1.6,
      });
    } else {
      b.arcWall(s0, s1, CONC.r1, CONC.y, SUITE.y0 - 0.4, C.wall);
      // a concession stand: the counter, the lit serving hatch behind it, a menu board over the hatch, a striped
      // awning and the stand's name on a lit fascia
      const st = STANDS[((i - 1) / 2) % STANDS.length];
      const hw = 3.1 / CONC.r1;
      const R = CONC.r1;
      b.box(P(c, R - 0.45, CONC.y + 0.52), [3.1, 0.52, 0.45], c, C.steel);
      b.arcWall(c - hw, c + hw, R - 0.9, CONC.y + 0.86, CONC.y + 1.0, st.a, { emit: true });
      b.arcWall(c - hw, c + hw, R - 0.05, CONC.y + 1.05, CONC.y + 1.5, [0.5, 0.3, 0.13], { emit: true });
      b.arcWall(c - hw, c + hw, R - 0.05, CONC.y + 1.5, CONC.y + 1.95, [0.95, 0.62, 0.3], { emit: true });
      for (const f of [-1, -0.34, 0.34, 1])
        b.arcWall(c + f * hw - 0.05 / R, c + f * hw + 0.05 / R, R - 0.07, CONC.y + 1.05, CONC.y + 2.8, C.dark);
      signs.push({ a: c, r: R - 0.1, y: CONC.y + 1.98, w: 6.0, h: 0.8, cell: signCell(st.menu, 4, 7.5), lit: 1.25 });
      const ns = 8;
      for (let k = 0; k < ns; k++) {
        const b0 = c - hw * 1.06 + (hw * 2.12 * k) / ns,
          b1 = c - hw * 1.06 + (hw * 2.12 * (k + 1)) / ns;
        b.quad(
          P(b0, R, CONC.y + 3.0),
          P(b1, R, CONC.y + 3.0),
          P(b1, R - 1.25, CONC.y + 2.62),
          P(b0, R - 1.25, CONC.y + 2.62),
          k % 2 ? st.a : st.b,
          [-Math.sin(c) * 0.3, 1, -Math.cos(c) * 0.3],
          { emit: true },
        );
        // the valance hanging off its front edge
        b.arcWall(b0, b1, R - 1.25, CONC.y + 2.4, CONC.y + 2.62, k % 2 ? st.b : st.a, { emit: true });
      }
      signs.push({ a: c, r: R - 0.06, y: CONC.y + 3.02, w: 5.6, h: 0.56, cell: signCell(st.name, 5, 10), lit: 1.5 });
    }
    // soffit lamps under the upper tier
    for (const f of [-0.3, 0.3]) {
      const a = c + f * DA;
      b.quad(
        P(a - 0.6 / 136, 135.4, FASCIA.y0 - 0.2),
        P(a + 0.6 / 136, 135.4, FASCIA.y0 - 0.2),
        P(a + 0.6 / 136, 136, FASCIA.y0 - 0.2),
        P(a - 0.6 / 136, 136, FASCIA.y0 - 0.2),
        C.lamp,
        [0, -1, 0],
        { emit: true },
      );
    }
  }

  // suites: balcony slab and rail, lit glass boxes with mullions (the press box over three sections in the west)
  b.arcWall(0, Math.PI * 2, CONC.r1 - 1.2, SUITE.y0 - 0.4, SUITE.y0, C.fascia);
  b.arcFloor(0, Math.PI * 2, CONC.r1 - 1.2, SUITE.r, SUITE.y0, C.step);
  b.arcFloor(0, Math.PI * 2, CONC.r1 - 1.2, CONC.r1, SUITE.y0 - 0.4, C.dark, { down: true });
  b.arcRail(0, Math.PI * 2, CONC.r1 - 1.1, SUITE.y0, 1.0);
  const nSuite = NS * 8;
  const glass: Pane[] = [];
  const yg = SUITE.y1 - 0.25;
  for (let i = 0; i < nSuite; i++) {
    const a0 = (i / nSuite) * Math.PI * 2,
      a1 = ((i + 1) / nSuite) * Math.PI * 2;
    const press = Math.abs((((a0 / Math.PI) * 180 + 360) % 360) - 270) < 16;
    const m = 0.08 / SUITE.r;
    // the room behind the glass: lit and busy, blinds down, TV-lit, or dark (SUITE_KINDS), mirrored now and then
    const h = seatRand(9999, i, 1);
    const kind = h < 0.2 ? 4 : h < 0.3 ? 5 : h < 0.42 ? 3 : h < 0.55 ? 2 : h < 0.78 ? 0 : 1;
    if (!press)
      glass.push({ a0: a0 + m, a1: a1 - m, r: SUITE.r, y0: SUITE.y0, y1: yg, kind, flip: seatRand(9999, i, 2) < 0.5 });
    // mullion, and a fin between the suites' balconies (real depth in front of the glass)
    b.arcWall(a1 - m, a1 + m, SUITE.r - 0.05, SUITE.y0, SUITE.y1, C.fascia);
    if (!press || i % 2 === 0)
      for (const sgn of [-1, 1])
        b.quad(
          P(a1, SUITE.r - 1.0, SUITE.y0),
          P(a1, SUITE.r, SUITE.y0),
          P(a1, SUITE.r, SUITE.y1),
          P(a1, SUITE.r - 1.0, SUITE.y1 - 0.9),
          C.fascia,
          [sgn * Math.cos(a1), 0, -sgn * Math.sin(a1)],
        );
  }
  b.arcWall(0, Math.PI * 2, SUITE.r - 0.02, yg, SUITE.y1, C.fascia);
  // press box: a glazed box pushed out over the concourse, west: a row of desks and monitors under white light
  {
    const a0 = (254 * Math.PI) / 180,
      a1 = (286 * Math.PI) / 180;
    const R = CONC.r1 - 1.6;
    const np = 22;
    for (let i = 0; i < np; i++) {
      const b0 = a0 + ((a1 - a0) * i) / np,
        b1 = a0 + ((a1 - a0) * (i + 1)) / np;
      glass.push({
        a0: b0 + 0.06 / R,
        a1: b1 - 0.06 / R,
        r: R,
        y0: SUITE.y0 - 0.1,
        y1: SUITE.y1 - 0.3,
        kind: 6,
        flip: i % 2 === 0,
      });
      b.arcWall(b1 - 0.06 / R, b1 + 0.06 / R, R - 0.04, SUITE.y0 - 0.4, SUITE.y1, C.fascia);
    }
    b.arcWall(a0, a1, R, SUITE.y0 - 0.4, SUITE.y0 - 0.1, C.fascia);
    b.arcWall(a0, a1, R - 0.02, SUITE.y1 - 0.3, SUITE.y1, C.fascia);
    for (const [aw, sgn] of [
      [a0, -1],
      [a1, 1],
    ])
      b.quad(
        P(aw, R, SUITE.y0 - 0.4),
        P(aw, SUITE.r, SUITE.y0 - 0.4),
        P(aw, SUITE.r, SUITE.y1),
        P(aw, R, SUITE.y1),
        C.fascia,
        [sgn * Math.cos(aw), 0, -sgn * Math.sin(aw)],
      );
    signs.push({
      a: (270 * Math.PI) / 180,
      r: FASCIA.r - 0.06,
      y: FASCIA.y0 - 0.85,
      w: 5,
      h: 0.8,
      cell: signCell("PRESS", 2),
      lit: 1.4,
    });
  }
  // upper fascia (the LED ribbon boards sit on it), soffit back to the suites, top parapet and rail
  b.arcWall(0, Math.PI * 2, FASCIA.r, FASCIA.y0, FASCIA.y1, C.fascia);
  b.arcFloor(0, Math.PI * 2, FASCIA.r, FASCIA.r + 0.4, FASCIA.y1, C.steel);
  b.arcFloor(0, Math.PI * 2, FASCIA.r, SUITE.r, FASCIA.y0, C.dark, { down: true });
  b.arcRail(0, Math.PI * 2, FASCIA.r + 0.2, FASCIA.y1, 0.5);
  // the rim: back wall above the top row, cap, the lip outside
  b.arcWall(0, Math.PI * 2, RIM.r, lastU.y, RIM.y, C.wall);
  b.arcFloor(0, Math.PI * 2, RIM.r, RIM.r + 0.6, RIM.y, C.steel);
  // (the rest of the outside: src/view/env/stadiumOut.ts)
  b.arcWall(0, Math.PI * 2, RIM.r + 0.6, RIM.y - 3, RIM.y, C.mastHi, { out: true, emit: true });

  // floodlight towers: tapering lattice masts behind the rim (legs, ring girts and cross bracing every bay, a
  // service platform under the head, a red beacon on top), the head a framed bank of lamps in dark housings
  // leaning over the rim toward the middle, hung off the mast on two booms with stays
  for (let i = 0; i < TOWER.n; i++) {
    const a = ((TOWER.off + (i * 360) / TOWER.n) * Math.PI) / 180;
    const R = TOWER.mast,
      y0 = 2.6,
      top = TOWER.y + 6;
    const mix3 = (t: number): V3 => [
      C.mastLo[0] + (C.mastHi[0] - C.mastLo[0]) * t,
      C.mastLo[1] + (C.mastHi[1] - C.mastLo[1]) * t,
      C.mastLo[2] + (C.mastHi[2] - C.mastLo[2]) * t,
    ];
    const half = (y: number) => 3.4 - 2.0 * ((y - y0) / (top - y0));
    const corner = (k: number, y: number): V3 => {
      const h = half(y);
      const sx = k === 0 || k === 3 ? -1 : 1,
        sr = k < 2 ? -1 : 1;
      return P(a + (sx * h) / R, R + sr * h, y);
    };
    const lit = (y: number) => mix3(Math.max(0, Math.min(1, (y - 44) / (top - 44))) ** 1.5);
    const BAY = 4.5;
    const bays = Math.round((top - y0) / BAY);
    for (let k = 0; k < bays; k++) {
      const ya = y0 + ((top - y0) * k) / bays,
        yb = y0 + ((top - y0) * (k + 1)) / bays;
      const col = lit((ya + yb) / 2);
      for (let c = 0; c < 4; c++) {
        b.bar(corner(c, ya), corner(c, yb), 0.2, col, { emit: true });
        b.bar(corner(c, yb), corner((c + 1) % 4, yb), 0.09, col, { emit: true });
        // cross bracing on the faces seen from the bowl and the sides (the back face: one diagonal)
        b.bar(corner(c, ya), corner((c + 1) % 4, yb), 0.07, col, { emit: true });
        if (c !== 2) b.bar(corner((c + 1) % 4, ya), corner(c, yb), 0.07, col, { emit: true });
      }
    }
    // platform and rail under the head, the beacon
    const py = TOWER.y - 7.5;
    b.box(P(a, R - 1.2, py), [3.4, 0.12, 3.6], a, C.mastHi, { emit: true, faces: "xXyYzZ" });
    for (const sx of [-1, 1])
      b.bar(P(a + (sx * 3.4) / R, R - 4.8, py + 1.1), P(a + (sx * 3.4) / R, R + 2.4, py + 1.1), 0.05, C.mastHi, {
        emit: true,
      });
    b.bar(P(a - 3.4 / R, R - 4.8, py + 1.1), P(a + 3.4 / R, R - 4.8, py + 1.1), 0.05, C.mastHi, { emit: true });
    b.bar(P(a, R, top), P(a, R, top + 2.2), 0.07, C.mastHi, { emit: true });
    b.box(P(a, R, top + 2.4), [0.22, 0.22, 0.22], a, C.beacon, { emit: true, faces: "xXyYzZ" });
    // the head: a frame pitched down toward the middle, a 6 x 4 grid of lamps in housings
    const hc = HEADS[i];
    const fwd = norm([-hc[0], -hc[1], -hc[2]]);
    const right = norm(cross([0, 1, 0], fwd));
    const up = cross(fwd, right);
    const at = (x: number, y: number, z: number): V3 => [
      hc[0] + right[0] * x + up[0] * y + fwd[0] * z,
      hc[1] + right[1] * x + up[1] * y + fwd[1] * z,
      hc[2] + right[2] * x + up[2] * y + fwd[2] * z,
    ];
    // booms from the mast's top bays to the back of the frame, stays up to the frame's top corners
    for (const sx of [-1, 1]) {
      const m0 = P(a + (sx * 1.3) / R, R - 1.4, top - 1),
        m1 = P(a + (sx * 1.6) / R, R - 1.8, top - 9.5);
      b.bar(m0, at(sx * 4.5, 3.6, -0.9), 0.16, C.mastHi, { emit: true });
      b.bar(m1, at(sx * 4.5, -3.6, -0.9), 0.16, C.mastHi, { emit: true });
      b.bar(m0, at(sx * 8.2, 4.8, -0.9), 0.06, C.mastHi, { emit: true });
      b.bar(m1, at(sx * 8.2, -4.8, -0.9), 0.06, C.mastHi, { emit: true });
    }
    b.obox(at(0, 0, -0.7), [right, up, fwd], [8.9, 5.4, 0.35], C.housing, { emit: true, faces: "xXyYzZ" });
    // the frame's rim catches the lamps' light
    for (const sy of [-1, 1])
      b.obox(at(0, sy * 5.5, -0.3), [right, up, fwd], [9.1, 0.14, 0.55], C.mastHi, { emit: true, faces: "xXyYZ" });
    for (const sx of [-1, 1])
      b.obox(at(sx * 9.0, 0, -0.3), [right, up, fwd], [0.14, 5.5, 0.55], C.mastHi, { emit: true, faces: "xXyYZ" });
    for (let gx = 0; gx < 6; gx++)
      for (let gy = 0; gy < 4; gy++) {
        const cx = (gx - 2.5) * 2.85,
          cy = (gy - 1.5) * 2.55;
        // a hooded housing round each lamp (its sides lit by the lamp), the lens
        b.obox(at(cx, cy, -0.05), [right, up, fwd], [1.2, 1.08, 0.3], [0.5, 0.45, 0.38], {
          emit: true,
          faces: "xXyY",
        });
        // the key towers burn every lamp (cool white); east / west rest their outer columns, the south pair
        // runs every other lamp on a warmer set
        const w = TOWER_W[i];
        const on = w > 0.9 || (w > 0.4 ? gx > 0 && gx < 5 : (gx + gy) % 2 === 0);
        const lens: V3 = !on
          ? [0.06, 0.06, 0.065]
          : w > 0.9
            ? [3.6, 4.1, 4.8]
            : w > 0.4
              ? [3.8, 3.6, 3.2]
              : [4, 3.1, 2];
        b.obox(at(cx, cy, 0), [right, up, fwd], [1.08, 0.96, 0.04], lens, { emit: true, faces: "Z" });
      }
  }

  // sponsor band (billboards.ts: boards standing on the arena wall's top, in front of the parapet): a steel post
  // in each gap between boards, tied back to the parapet, and a top rail carrying a row of gooseneck lamps
  {
    const n = Math.max(8, Math.round((2 * Math.PI * BAND.r) / (BAND.h * 4.2)));
    const r = BAND.r + 0.25;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      b.box(P(a, r, BAND.y + BAND.h / 2 + 0.2), [0.2, BAND.h / 2 + 0.2, 0.22], a, C.steel);
      for (const y of [BAND.y + 1.2, BAND.y + BAND.h - 0.6])
        b.bar(P(a, r, y), P(a, LOWER.r0 - 0.4, y + 0.5), 0.07, C.steel);
      for (const f of [0.25, 0.5, 0.75]) {
        const al = a + (f * Math.PI * 2) / n;
        const foot = P(al, r, BAND.y + BAND.h + 0.25),
          neck = P(al, r - 0.15, BAND.y + BAND.h + 1.0),
          head = P(al, r - 0.8, BAND.y + BAND.h + 0.85);
        b.bar(foot, neck, 0.04, C.steel);
        b.bar(neck, head, 0.04, C.steel);
        b.box([head[0], head[1] - 0.08, head[2]], [0.28, 0.07, 0.16], al, [1.5, 1.3, 1.0], {
          emit: true,
          faces: "xXyzZ",
        });
        b.box([head[0], head[1] + 0.02, head[2]], [0.32, 0.05, 0.2], al, C.steel, { faces: "xXYzZ" });
      }
    }
    b.arcWall(0, Math.PI * 2, r - 0.2, BAND.y + BAND.h, BAND.y + BAND.h + 0.3, C.steel);
    b.arcFloor(0, Math.PI * 2, r - 0.2, r + 0.2, BAND.y + BAND.h + 0.3, C.steel);
  }

  // supporters' banners over the suites' balcony rail, and over the lower tier's front between the sponsors' lamps
  {
    const say = [
      "SEND IT",
      "GO BLUE",
      "HOOP DREAMS",
      "GO RED",
      "FULL SEND",
      "TURN 4 CREW",
      "GO YELLOW",
      "WRECK EM",
      "GO GREEN",
      "FLY HIGH",
      "NO BRAKES",
    ];
    const cloth: Record<string, number> = { "GO BLUE": 6, "GO RED": 7, "GO YELLOW": 8, "GO GREEN": 9 };
    for (let i = 0; i < NS; i++) {
      const t = say[(i * 5) % say.length];
      const a = (i + 0.24 * (seatRand(31, i, 0) - 0.5)) * DA;
      if (i % 2)
        signs.push({
          a,
          r: CONC.r1 - 1.27,
          y: SUITE.y0 - 0.45,
          w: 9,
          h: 1.5,
          cell: signCell(t, cloth[t] ?? (i % 4 === 1 ? 3 : 5), 6),
          lit: 1.1,
        });
      if (i % 3 === 1)
        signs.push({
          a: a + DA * 0.2,
          r: LOWER.r0 - 0.46,
          y: LOWER.y0 - 0.2,
          w: 6,
          h: 0.95,
          cell: signCell(t, cloth[t] ?? 3, 6),
          lit: 1.1,
        });
    }
  }

  // the video screens on the rim, north and south: a deep cabinet in a lit steel frame on two lattice legs braced
  // back to the rim, a catwalk under it, a header sign over it and line-array speakers either side
  const screens: { a: number }[] = [{ a: 0 }, { a: Math.PI }];
  for (const s of screens) {
    const R = SCREEN.r + 0.9;
    const hw = SCREEN.w / 2,
      hh = SCREEN.h / 2;
    const cy = SCREEN.y + hh;
    b.box(P(s.a, R, cy), [hw + 0.5, hh + 0.5, 0.8], s.a, C.housing, { emit: true, faces: "xXyYzZ" });
    // the frame round the face
    for (const sy of [-1, 1])
      b.box(P(s.a, R - 0.7, cy + sy * (hh + 0.75)), [hw + 1.1, 0.28, 0.35], s.a, C.mastHi, {
        emit: true,
        faces: "xXyYzZ",
      });
    for (const sx of [-1, 1]) {
      const ax = s.a + (sx * (hw + 0.8)) / R;
      b.box(P(ax, R - 0.7, cy), [0.28, hh + 1.0, 0.35], ax, C.mastHi, { emit: true, faces: "xXyYzZ" });
      // speakers: a curved line array hung off the frame's side
      for (let k = 0; k < 7; k++)
        b.box(
          P(s.a + (sx * (hw + 2.6)) / R, R - 0.9 - k * 0.12, cy + hh - 2 - k * 1.25),
          [0.95, 0.55, 0.6],
          ax,
          C.dark,
          {
            faces: "xXyYzZ",
          },
        );
      b.bar(P(ax, R - 0.7, cy + hh + 0.6), P(s.a + (sx * (hw + 2.6)) / R, R - 0.9, cy + hh - 1.3), 0.08, C.mastHi, {
        emit: true,
      });
    }
    // legs: two lattice columns from behind the rim up the back of the cabinet, braces down to the rim
    for (const sx of [-0.32, 0.32]) {
      const off = (sx * SCREEN.w) / R;
      const q = (dx: number, dr: number, y: number) => P(s.a + off + dx / R, R + 1.6 + dr, y);
      const ya = RIM.y - 6,
        yb = SCREEN.y + SCREEN.h - 1;
      for (const [dx, dr] of [
        [-0.9, -0.7],
        [0.9, -0.7],
        [0.9, 0.9],
        [-0.9, 0.9],
      ])
        b.bar(q(dx, dr, ya), q(dx, dr, yb), 0.16, C.mastHi, { emit: true });
      for (let y = ya, k = 0; y < yb - 2; y += 3, k++) {
        b.bar(q(-0.9, -0.7, y + (k % 2 ? 3 : 0)), q(0.9, -0.7, y + (k % 2 ? 0 : 3)), 0.06, C.mastHi, { emit: true });
        b.bar(q(-0.9, -0.7, y), q(0.9, -0.7, y), 0.06, C.mastHi, { emit: true });
      }
      b.bar(q(0, -0.7, SCREEN.y + 1), P(s.a + off, RIM.r - 6, RIM.y - 0.2), 0.12, C.mastHi, { emit: true });
    }
    // catwalk under the face
    b.box(P(s.a, R - 1.4, SCREEN.y - 1.0), [hw + 0.5, 0.08, 0.7], s.a, C.mastHi, { emit: true, faces: "xXyYzZ" });
    b.arcRail(s.a - (hw + 0.5) / R, s.a + (hw + 0.5) / R, R - 2.05, SCREEN.y - 0.92, 1.0, C.mastHi);
    signs.push({
      a: s.a,
      r: SCREEN.r - 0.3,
      y: SCREEN.y + SCREEN.h + 1.3,
      w: 22,
      h: 3.4,
      cell: signCell("FSF LIVE", 3, 6.5),
      lit: 1.5,
    });
  }

  // pennants round the rim, one over every aisle (not behind the screens): poles on the rim's cap
  const flags: Flag[] = [];
  for (let i = 0; i < NS; i++) {
    const a = (i + 0.5) * DA;
    const deg = (a * 180) / Math.PI;
    if (Math.min(deg, 360 - deg) < 12 || Math.abs(deg - 180) < 12) continue;
    const pr = RIM.r + 0.3;
    // a base bolted to the cap, a mast in two steps, a truck with its ball, the halyard and its cleat
    b.box(P(a, pr, RIM.y + 0.12), [0.34, 0.12, 0.28], a, C.mastHi, { emit: true });
    b.box(P(a, pr, RIM.y + 0.6), [0.17, 0.4, 0.17], a, C.mastHi, { emit: true });
    b.bar(P(a, pr, RIM.y), P(a, pr, RIM.y + 6), 0.12, C.mastHi, { emit: true });
    b.bar(P(a, pr, RIM.y + 6), P(a, pr, RIM.y + 11.6), 0.08, C.mastHi, { emit: true });
    b.box(P(a, pr, RIM.y + 11.75), [0.17, 0.17, 0.17], a, [0.5, 0.33, 0.08], { emit: true, faces: "xXyYzZ" });
    b.bar(P(a - 0.16 / pr, pr, RIM.y + 1.3), P(a - 0.13 / pr, pr, RIM.y + 11.5), 0.018, [0.4, 0.4, 0.38], {
      emit: true,
    });
    const pal = FLAG_COLS[i % FLAG_COLS.length];
    flags.push({ a, y: RIM.y + 8.2, col: pal[0], col2: pal[1], ph: seatRand(555, i, 0) * 6.283, kind: i % 5 });
  }

  const structMat = new THREE.ShaderMaterial({
    uniforms: {
      fogCol: { value: fog.clone().convertSRGBToLinear() },
      fogDensity: { value: fogDensity },
      tNoise: { value: noiseTexture() },
      uShowC: show,
      ...DAY_U,
      ...envUniforms(),
    },
    vertexShader: `attribute vec4 color; varying vec4 vC; varying float vD; varying vec3 vW; varying vec3 vShow;
      ${SHOW_GLSL}
      void main(){ vC = color; vW = position; vShow = showAt(position); vec4 mv = modelViewMatrix * vec4(position, 1.0); vD = -mv.z; gl_Position = projectionMatrix * mv; }`,
    // weathered cast concrete on everything lit (alpha 1; lamps / glass / steel in its own light: alpha 0): the
    // noise texture wrapped a whole number of times round the bowl (no seam), so stains, damp patches and the
    // streaks running down the walls are continuous; pour joints every 1.2 m up the walls and every 2.4 m round
    // them, tread wear and stains on the flats. Lines fade out as they shrink under a pixel (no shimmer).
    fragmentShader: `uniform vec3 fogCol; uniform float fogDensity; uniform sampler2D tNoise;
      ${N2_GLSL}
      ${ENV_GLSL}
      ${DAY_GLSL}
      varying vec4 vC; varying float vD; varying vec3 vW; varying vec3 vShow;
      float line(float x, float w){ float f = abs(fract(x) - 0.5); float a = fwidth(x);
        return (1.0 - smoothstep(w, w + a, f)) * clamp(1.0 - a * 3.0, 0.0, 1.0); }
      void main(){
        vec3 c = vC.rgb;
        if (vC.a > 0.5) {
          vec3 n = normalize(cross(dFdx(vW), dFdy(vW)));
          float r = length(vW.xz);
          float ang = atan(vW.x, vW.z);
          // d(angle) from the position's own derivatives (atan's jump at the south seam would break the mips)
          vec2 dA = vec2(vW.z * dFdx(vW.x) - vW.x * dFdx(vW.z), vW.z * dFdy(vW.x) - vW.x * dFdy(vW.z)) / (r * r);
          float k = 1.0;
          // the cast face's grain: poured concrete up the walls (157 repeats round the bowl: no seam), worn terrace
          // on the treads
          bool up = abs(n.y) < 0.6;
          const float RA = 149.924;
          c *= up
            ? envTexG(${envL("concrete")}.0, vec2(ang * RA, vW.y), vec2(dA.x * RA, dFdx(vW.y)), vec2(dA.y * RA, dFdy(vW.y)))
            : envTexG(${envL("terrace")}.0, vW.xz, dFdx(vW.xz), dFdy(vW.xz));
          if (up) {
            vec2 dY = vec2(dFdx(vW.y), dFdy(vW.y));
            const float T = 0.15915494;
            vec4 mac = textureGrad(tNoise, vec2(ang * T * 14.0, vW.y / 60.0), vec2(dA.x * T * 14.0, dY.x / 60.0), vec2(dA.y * T * 14.0, dY.y / 60.0));
            vec4 str = textureGrad(tNoise, vec2(ang * T * 70.0, vW.y / 90.0 + r * 0.013), vec2(dA.x * T * 70.0, dY.x / 90.0), vec2(dA.y * T * 70.0, dY.y / 90.0));
            k = 0.82 + 0.36 * mac.r;
            k *= 1.0 - 0.3 * smoothstep(0.5, 0.85, str.b);
            k *= 1.0 - 0.22 * smoothstep(0.55, 0.95, mac.a);
            k *= 1.0 - 0.3 * line(vW.y / 1.2, 0.012);
            k *= 1.0 - 0.3 * line(ang * r / 2.4, 0.006);
          } else {
            vec4 mac = texture2D(tNoise, vW.xz / 37.0);
            vec4 fin = texture2D(tNoise, vW.xz / 9.0 + 0.31);
            k = 0.8 + 0.3 * mac.r + 0.14 * (fin.g - 0.5);
            k *= 1.0 - 0.3 * smoothstep(0.5, 0.95, fin.a);
            k *= 1.0 - 0.25 * line(ang * r / 4.8, 0.004);
          }
          // cool floodlight on the concrete; the screens' colour where it had light to begin with
          // (by day the sky and the sun on what the floodlights' own light says it is: their mean is a third)
          vec3 sn = dot(n, vW - cameraPosition) > 0.0 ? -n : n;
          vec3 daylight = (dySky * (0.55 + 0.45 * sn.y) + dyKey.rgb * max(dot(sn, dyDir), 0.0) * 0.8) * 2.4 * (1.0 - dyKey.w);
          c *= k * (${KEY_TINT} * 1.9 * dyLamp.x + vShow * 1.3 + daylight);
        } else c *= max(c.r, c.g) > 1.0 ? vec3(0.12 + 0.88 * dyLamp.x) : mix(dyLit * 0.35, vec3(1.0), dyLamp.x);
        gl_FragColor = vec4(mix(c, fogCol, 1.0 - exp(-fogDensity * vD * (1.0 - 0.4 * dyLamp.x))), 1.0); }`,
  });
  root.add(new THREE.Mesh(b.geometry(), structMat));

  root.add(signMesh(signs, signCells, fog, fogDensity));
  root.add(glassMesh(glass, fog, fogDensity));
  const crowd = new Crowd(cards, fog, fogDensity, show);
  root.add(crowd.cards, crowd.figures);
  root.add(
    shaftMesh(
      screens.map((sc) => sc.a),
      show,
      lite,
    ),
    showBars(
      screens.map((sc) => sc.a),
      show,
    ),
  );
  crowd.shadows = new FloodShadows();
  root.add(crowd.shadows.root);
  root.add(flagMesh(flags, crowd.time, fog, fogDensity, lite));
  const scr = new Screens(
    screens.map((s) => s.a),
    SCREEN,
    fog,
    fogDensity,
  );
  root.add(scr.mesh);
  crowd.screens = scr;
  crowd.hoop = new HoopLights(THEMES.stadium.accents as [string, string], fog, fogDensity);
  root.add(crowd.hoop.mesh);
  root.userData.crowd = crowd;
  return root;
}

interface SignCell {
  text: string;
  style: number;
  aspect: number;
}
/** A pane of the suites' / press box's glazing: which room is behind it (SUITE_KINDS). */
interface Pane {
  a0: number;
  a1: number;
  r: number;
  y0: number;
  y1: number;
  kind: number;
  flip: boolean;
}
/** The concourse's stands (made-up names; the cola is brands.md's): name, menu, awning stripes. */
const STANDS: { name: string; menu: string; a: V3; b: V3 }[] = [
  {
    name: "PIT LANE GRILL",
    menu: "BURGER 9|DOUBLE 12|FRIES 5|ONION RINGS 6|SHAKE 6",
    a: [0.7, 0.16, 0.03],
    b: [0.62, 0.58, 0.5],
  },
  {
    name: "NOVA COLA",
    menu: "COLA 4|LARGE 6|SUPERNOVA 7|ICE TEA 4|WATER 3",
    a: [0.55, 0.03, 0.04],
    b: [0.62, 0.6, 0.58],
  },
  {
    name: "FULL SEND MERCH",
    menu: "CAPS 25|TEES 30|FLAGS 15|DIE-CAST 20|PROGRAMME 8",
    a: [0.05, 0.08, 0.3],
    b: [0.7, 0.2, 0.04],
  },
  {
    name: "HOT DOGS",
    menu: "DOG 6|CHILI DOG 8|CORN DOG 6|NACHOS 7|PRETZEL 5",
    a: [0.62, 0.45, 0.04],
    b: [0.5, 0.05, 0.03],
  },
  {
    name: "ZAPRA BAR",
    menu: "ZAPRA 5|ZAPRA ZERO 5|DOUBLE VOLT 8|SLUSH 6|COFFEE 4",
    a: [0.1, 0.42, 0.06],
    b: [0.08, 0.08, 0.1],
  },
  {
    name: "TURN 4 PIZZA",
    menu: "SLICE 5|PEPPERONI 6|WHOLE PIE 24|GARLIC KNOTS 5|SODA 4",
    a: [0.6, 0.08, 0.03],
    b: [0.08, 0.34, 0.1],
  },
  {
    name: "PADDOCK TACOS",
    menu: "TACO 4|THREE FOR 10|BURRITO 9|CHURROS 5|HORCHATA 4",
    a: [0.05, 0.36, 0.38],
    b: [0.66, 0.5, 0.1],
  },
  {
    name: "RED FLAG ICES",
    menu: "CONE 4|DOUBLE 6|SUNDAE 7|ICE LOLLY 3|FLOAT 6",
    a: [0.6, 0.1, 0.25],
    b: [0.62, 0.6, 0.58],
  },
];
const FLAG_COLS: [V3, V3][] = [
  [lin("#ff5b14"), lin("#f2efe8")],
  [lin("#f2efe8"), lin("#16244a")],
  [lin("#16244a"), lin("#ff5b14")],
  [lin("#f2c21a"), lin("#0a0b0f")],
];

const SCREEN = { r: RIM.r + 1.2, y: RIM.y + 3.2, w: 44, h: 19.4 };
/** The sponsor band over the arena wall (src/sim/arenas/battle.ts stadium boards: r 113, y 10, 7 m tall). */
const BAND = { r: 113, y: 10, h: 7 };

/** Seat density: fuller low and in the middle of the long sides, thinner high up and in a few sections. */
function densityOf(section: number, tier: number, k: number): number {
  const base = 0.86 - tier * 0.12 - k * (tier ? 0.012 : 0.006);
  const sec = seatRand(7777, section * 2 + tier, 0);
  return Math.max(0.25, Math.min(0.96, base - (sec < 0.2 ? 0.25 : 0) + (sec - 0.5) * 0.1));
}

/** The LED ribbon boards along the upper fascia (sponsor ads, billboards.ts adds them to its one draw). */
export function stadiumFascia(): { p: V3; yaw: number; w: number; h: number }[] {
  const H = 2.2;
  const r = FASCIA.r - 0.05;
  const n = Math.round((2 * Math.PI * r) / (H * 4.2));
  const out: { p: V3; yaw: number; w: number; h: number }[] = [];
  for (let i = 0; i < n; i++) {
    const a = ((i + 0.5) / n) * Math.PI * 2;
    out.push({
      p: P(a, r, FASCIA.y0 + 0.3),
      yaw: (a * 180) / Math.PI + 180,
      w: 2 * r * Math.sin(Math.PI / n) - 0.3,
      h: H,
    });
  }
  return out;
}

function signMesh(
  signs: { a: number; r: number; y: number; w: number; h: number; cell: number; lit: number }[],
  cells: SignCell[],
  fog: THREE.Color,
  fogDensity: number,
): THREE.Mesh {
  const CW = 256,
    CH = 128,
    COLS = 4;
  const rowsN = Math.ceil(cells.length / COLS);
  const cv = document.createElement("canvas");
  cv.width = CW * COLS;
  cv.height = THREE.MathUtils.ceilPowerOfTwo(rowsN * CH);
  const g = cv.getContext("2d")!;
  const BS = `"Big Shoulders", "Arial Narrow", Impact, sans-serif`;
  cells.forEach((c, i) => {
    const x = (i % COLS) * CW,
      y = Math.floor(i / COLS) * CH;
    const [bg, fg, bar] =
      c.style === 0
        ? ["#16244a", "#f2efe8", "#ff5b14"]
        : c.style === 1
          ? ["#5a1c08", "#f2efe8", "#4a8aff"]
          : c.style === 3
            ? ["#ff5b14", "#0a0b0f", "#0a0b0f"]
            : c.style === 4
              ? ["#14120e", "#f2efe8", "#ffcc33"]
              : c.style === 5
                ? ["#f2efe8", "#0a0b0f", "#ff5b14"]
                : c.style > 5
                  ? [TEAM_COLS[c.style - 6], c.style < 8 ? "#f2efe8" : "#0a0b0f", "#f2efe8"]
                  : ["#0c0d10", "#ffcc33", "#ffcc33"];
    g.fillStyle = bg;
    g.fillRect(x, y, CW, CH);
    g.fillStyle = fg;
    g.textAlign = "center";
    g.textBaseline = "middle";
    // a sign wider than the cell's 2 : 1: the text is drawn squeezed, so it comes out right on the sign
    const sq = 2 / c.aspect;
    g.save();
    g.beginPath();
    g.rect(x, y, CW, CH);
    g.clip();
    g.translate(x + CW / 2, y + CH / 2);
    g.scale(sq, 1);
    const W = CW / sq;
    if (c.style === 4) {
      // a menu board: items in columns, the price in yellow
      const items = c.text.split("|");
      const colW = W / items.length;
      items.forEach((it, k) => {
        const cut = it.lastIndexOf(" ");
        const cx = -W / 2 + colW * (k + 0.5);
        g.fillStyle = fg;
        g.font = `800 40px ${BS}`;
        g.fillText(it.slice(0, cut), cx, -24, colW - 24);
        g.fillStyle = bar;
        g.font = `900 54px ${BS}`;
        g.fillText(it.slice(cut + 1), cx, 28);
        if (k) {
          g.fillStyle = "#3a352c";
          g.fillRect(cx - colW / 2 - 1, -46, 2, 92);
        }
      });
    } else if (c.style >= 5 || c.style === 3) {
      g.fillStyle = bar;
      g.fillRect(-W / 2, CH / 2 - 12, W, 12);
      g.fillStyle = fg;
      g.font = `900 104px ${BS}`;
      g.fillText(c.text, 0, -2, W - 40);
    } else {
      g.fillStyle = bar;
      g.fillRect(-W / 2, CH / 2 - 14, W, 14);
      g.fillStyle = fg;
      const sz = c.text.length > 4 ? 74 : 104;
      if (c.style < 2) {
        g.font = `700 26px "Archivo", Arial, sans-serif`;
        g.fillText("SEC", 34 - CW / 2, 30 - CH / 2);
        g.font = `900 ${sz}px ${BS}`;
        g.fillText(c.text, 20, -4);
      } else {
        g.font = `900 ${sz}px ${BS}`;
        g.fillText(c.text, 0, -4);
      }
    }
    g.restore();
  });
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  const pos: number[] = [],
    uv: number[] = [],
    lit: number[] = [];
  for (const s of signs) {
    const da = s.w / 2 / s.r;
    const u0 = (s.cell % COLS) / COLS,
      u1 = u0 + 1 / COLS;
    const v1 = 1 - (Math.floor(s.cell / COLS) * CH) / cv.height,
      v0 = v1 - CH / cv.height;
    // left of the text at the larger angle (seen from inside)
    const A = P(s.a + da, s.r, s.y),
      B = P(s.a - da, s.r, s.y),
      Cc = P(s.a - da, s.r, s.y + s.h),
      D = P(s.a + da, s.r, s.y + s.h);
    pos.push(...A, ...B, ...Cc, ...A, ...Cc, ...D);
    uv.push(u0, v0, u1, v0, u1, v1, u0, v0, u1, v1, u0, v1);
    for (let k = 0; k < 6; k++) lit.push(s.lit);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geo.setAttribute("aLit", new THREE.Float32BufferAttribute(lit, 1));
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      map: { value: tex },
      fogCol: { value: fog.clone().convertSRGBToLinear() },
      fogDensity: { value: fogDensity },
    },
    vertexShader: `attribute float aLit; varying vec2 vUv; varying float vLit; varying float vD;
      void main(){ vUv = uv; vLit = aLit; vec4 mv = modelViewMatrix * vec4(position, 1.0); vD = -mv.z; gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `uniform sampler2D map; uniform vec3 fogCol; uniform float fogDensity; varying vec2 vUv; varying float vLit; varying float vD;
      void main(){ vec3 c = texture2D(map, vUv).rgb * vLit;
        gl_FragColor = vec4(mix(c, fogCol, 1.0 - exp(-fogDensity * vD)), 1.0); }`,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  return new THREE.Mesh(geo, mat);
}

/** What is behind a pane of the suites: 0 / 1 lit and busy, 2 blinds down, 3 TV-lit, 4 / 5 dark, 6 the press box,
 * 7 spare. Far glass (60 m and more from any car): lit rooms as soft light, never a painted interior up close. */
const SUITE_KINDS = 8;
function suiteAtlas(): HTMLCanvasElement {
  const S = 256;
  const cv = document.createElement("canvas");
  cv.width = S * 4;
  cv.height = S * 2;
  const g = cv.getContext("2d")!;
  for (let k = 0; k < SUITE_KINDS; k++) {
    const rnd = (j: number) => seatRand(4242, k, j);
    const x = (k % 4) * S,
      y = Math.floor(k / 4) * S;
    g.save();
    g.translate(x, y);
    g.beginPath();
    g.rect(0, 0, S, S);
    g.clip();
    g.fillStyle = "#05060a";
    g.fillRect(0, 0, S, S);
    const dark = k === 4 || k === 5 || k === 7;
    const wall = k === 6 ? ["#8e949c", "#4a4e56"] : k === 3 ? ["#1c2434", "#0a0c12"] : ["#c08a48", "#4a2c14"];
    if (!dark) {
      // the room: back wall lit from the ceiling, falling off toward the floor
      const gr = g.createLinearGradient(0, 30, 0, S);
      gr.addColorStop(0, wall[0]);
      gr.addColorStop(1, wall[1]);
      g.fillStyle = gr;
      g.fillRect(0, 26, S, S);
      // ceiling: a dark soffit with downlights (a white strip in the press box)
      g.fillStyle = k === 6 ? "#30343a" : "#1a120a";
      g.fillRect(0, 0, S, 30);
      if (k === 6) {
        g.fillStyle = "#dfe6f4";
        g.fillRect(14, 12, S - 28, 9);
      } else if (k !== 3)
        for (let j = 0; j < 3; j++) {
          const cx = 46 + j * 82;
          const sp = g.createRadialGradient(cx, 20, 1, cx, 30, 54);
          sp.addColorStop(0, "rgba(255,236,200,1)");
          sp.addColorStop(0.25, "rgba(255,200,130,0.55)");
          sp.addColorStop(1, "rgba(255,180,100,0)");
          g.fillStyle = sp;
          g.fillRect(cx - 60, 0, 120, 110);
        }
      if (k === 3) {
        // a TV on the side wall washing the room blue
        const tv = g.createRadialGradient(60, 110, 4, 60, 110, 170);
        tv.addColorStop(0, "rgba(150,200,255,0.95)");
        tv.addColorStop(0.12, "rgba(90,140,230,0.6)");
        tv.addColorStop(1, "rgba(30,50,110,0)");
        g.fillStyle = tv;
        g.fillRect(0, 0, S, S);
        g.fillStyle = "#cfe4ff";
        g.fillRect(34, 92, 54, 32);
      }
      if (k === 6) {
        // desks: a dark counter with a row of monitors glowing
        g.fillStyle = "#16181c";
        g.fillRect(0, 168, S, 88);
        for (let j = 0; j < 4; j++) {
          g.fillStyle = j % 2 ? "#9fd0ff" : "#d8f0ff";
          g.fillRect(18 + j * 62, 146, 38, 22);
        }
      }
      // people at the glass: soft dark shapes against the light
      const np = k === 1 ? 4 : k === 0 ? 2 : k === 6 ? 3 : k === 3 ? 1 : 0;
      g.fillStyle = k === 6 ? "#1c1e24" : "#1a0e06";
      g.filter = "blur(2.5px)";
      for (let j = 0; j < np; j++) {
        const px = 30 + ((j + rnd(j + 3) * 0.7) * (S - 60)) / Math.max(1, np),
          ph = (k === 6 ? 150 : 96) + rnd(j + 9) * 26;
        g.beginPath();
        g.arc(px, ph, 12, 0, Math.PI * 2);
        g.fill();
        g.beginPath();
        if (g.roundRect) g.roundRect(px - 21, ph + 14, 42, S, 14);
        else g.rect(px - 21, ph + 14, 42, S);
        g.fill();
      }
      g.filter = "none";
      if (k === 2) {
        // blinds: slats most of the way down, the room's light between them
        for (let yy = 26; yy < 190; yy += 9) {
          g.fillStyle = "#e8d0a0";
          g.fillRect(0, yy, S, 6.5);
          g.fillStyle = "rgba(60,36,14,0.85)";
          g.fillRect(0, yy + 6.5, S, 2.5);
        }
        g.fillStyle = "#3a2a18";
        g.fillRect(0, 188, S, 5);
      }
    } else {
      // dark: the glass mirrors the bowl (a faint warm band of crowd, floodlight glints)
      const gr = g.createLinearGradient(0, 0, 0, S);
      gr.addColorStop(0, "#080a12");
      gr.addColorStop(0.5, "#1a1410");
      gr.addColorStop(0.62, "#0e0c0c");
      gr.addColorStop(1, "#06070a");
      g.fillStyle = gr;
      g.fillRect(0, 0, S, S);
      if (k === 5) {
        const sp = g.createRadialGradient(170, 60, 1, 170, 60, 60);
        sp.addColorStop(0, "rgba(255,240,210,0.7)");
        sp.addColorStop(1, "rgba(255,220,170,0)");
        g.fillStyle = sp;
        g.fillRect(100, 0, 140, 130);
      }
      if (k === 7) {
        g.fillStyle = "rgba(255,150,70,0.35)";
        g.fillRect(0, 214, S, 8);
      }
    }
    // the glass itself: a cool tint, a sheen across it, the transom and the sill
    g.fillStyle = "rgba(20,40,70,0.16)";
    g.fillRect(0, 0, S, S);
    const sh = g.createLinearGradient(0, 0, S, S * 0.7);
    sh.addColorStop(0.3, "rgba(255,255,255,0)");
    sh.addColorStop(0.45, "rgba(255,255,255,0.07)");
    sh.addColorStop(0.55, "rgba(255,255,255,0)");
    g.fillStyle = sh;
    g.fillRect(0, 0, S, S);
    g.fillStyle = "#08090c";
    g.fillRect(0, 66, S, 4);
    g.fillRect(0, S - 8, S, 8);
    g.restore();
  }
  return cv;
}

/** The suites' and the press box's glazing: one draw, each pane a cell of the room atlas, glowing as lit. */
function glassMesh(panes: Pane[], fog: THREE.Color, fogDensity: number): THREE.Mesh {
  const tex = new THREE.CanvasTexture(suiteAtlas());
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  const pos: number[] = [],
    uv: number[] = [];
  for (const p of panes) {
    const cx = p.kind % 4,
      cy = Math.floor(p.kind / 4);
    const e = 0.004;
    let u0 = (cx + e) / 4,
      u1 = (cx + 1 - e) / 4;
    if (p.flip) [u0, u1] = [u1, u0];
    const v1 = 1 - (cy + e) / 2,
      v0 = 1 - (cy + 1 - e) / 2;
    const A = P(p.a1, p.r, p.y0),
      B = P(p.a0, p.r, p.y0),
      Cc = P(p.a0, p.r, p.y1),
      D = P(p.a1, p.r, p.y1);
    pos.push(...A, ...B, ...Cc, ...A, ...Cc, ...D);
    uv.push(u0, v0, u1, v0, u1, v1, u0, v0, u1, v1, u0, v1);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      map: { value: tex },
      fogCol: { value: fog.clone().convertSRGBToLinear() },
      fogDensity: { value: fogDensity },
    },
    vertexShader: `varying vec2 vUv; varying float vD;
      void main(){ vUv = uv; vec4 mv = modelViewMatrix * vec4(position, 1.0); vD = -mv.z; gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `uniform sampler2D map; uniform vec3 fogCol; uniform float fogDensity; varying vec2 vUv; varying float vD;
      void main(){ vec3 c = texture2D(map, vUv).rgb; c *= 0.55 + 1.3 * dot(c, vec3(0.33));
        gl_FragColor = vec4(mix(c, fogCol, 1.0 - exp(-fogDensity * vD)), 1.0); }`,
  });
  return new THREE.Mesh(geo, mat);
}

interface Flag {
  a: number;
  y: number;
  col: V3;
  col2: V3;
  ph: number;
  /** What is on it: a band, checks, a slash, chevrons, halves. */
  kind: number;
}

/** The rim's flags, one draw: cloth hung by one edge, its folds running out to the free end and deepening on the way, the
 * free corner dropping and lifting as the wind does. The shader has the cloth's shape, so its normals too; the hour's
 * light and the floodlights go through it as well as on it. */
function flagMesh(
  flags: Flag[],
  time: THREE.IUniform,
  fog: THREE.Color,
  fogDensity: number,
  lite: boolean,
): THREE.Mesh {
  const NX = lite ? 9 : 18,
    NY = lite ? 2 : 5;
  const pos: number[] = [],
    at: number[] = [],
    c1: number[] = [],
    c2: number[] = [];
  for (const f of flags) {
    const pr = RIM.r + 0.3;
    const foot = P(f.a, pr, f.y);
    for (let i = 0; i < NX; i++)
      for (let j = 0; j < NY; j++)
        for (const [u, v] of [
          [0, 0],
          [1, 0],
          [1, 1],
          [0, 0],
          [1, 1],
          [0, 1],
        ]) {
          pos.push(...foot);
          at.push((i + u) / NX, (j + v) / NY, f.ph, f.kind);
          c1.push(...f.col);
          c2.push(...f.col2);
        }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("aInfo", new THREE.Float32BufferAttribute(at, 4));
  geo.setAttribute("aC1", new THREE.Float32BufferAttribute(c1, 3));
  geo.setAttribute("aC2", new THREE.Float32BufferAttribute(c2, 3));
  const mat = new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: {
      uTime: time,
      fogCol: { value: fog.clone().convertSRGBToLinear() },
      fogDensity: { value: fogDensity },
      ...DAY_U,
    },
    vertexShader: /* glsl */ `attribute vec4 aInfo; attribute vec3 aC1; attribute vec3 aC2; uniform float uTime;
      varying vec3 vC1; varying vec3 vC2; varying vec3 vT; varying float vD; varying vec3 vN; varying vec3 vP;
      const float LEN = 5.4, H = 2.9;
      // a point of the cloth (along the rim, up, across the wind)
      vec3 cloth(float t, float v) {
        float k = aInfo.z, gust = 0.75 + 0.25 * sin(uTime * 0.37 + k) + 0.15 * sin(uTime * 0.91 + k * 2.0);
        float ph = t * 7.4 - uTime * (4.6 + gust) + k + v * 0.9;
        float free = t * (1.25 - 0.25 * t);
        float x = t * LEN * (0.95 - 0.05 * free * (1.0 - gust));
        float side = (sin(ph) * 0.6 + sin(ph * 1.9 + 1.3 + v * 1.7) * 0.22) * free + 0.12 * sin(t * 19.0 - uTime * 11.0 + v * 3.0 + k) * t * t;
        float drop = t * t * (1.5 - 1.0 * gust) + 0.16 * t * sin(ph * 0.8 - 0.6);
        // (the hoist's two corners are tied: it sags a little between them)
        return vec3(x - 0.16 * sin(v * 3.1416) * (1.0 - t), v * H * (1.0 - 0.07 * free) - drop, side);
      }
      void main(){
        float t = aInfo.x, v = aInfo.y;
        vC1 = aC1; vC2 = aC2; vT = vec3(t, v, aInfo.w);
        vec3 r = normalize(vec3(position.x, 0.0, position.z)), along = vec3(r.z, 0.0, -r.x);
        vec3 p = cloth(t, v), n = normalize(cross(cloth(t + 0.02, v) - p, cloth(t, v + 0.04) - p));
        vN = along * n.x + vec3(0.0, n.y, 0.0) + r * n.z;
        vec3 at = position + along * (p.x + 0.1) + vec3(0.0, p.y, 0.0) + r * p.z;
        vP = at;
        vec4 mv = modelViewMatrix * vec4(at, 1.0); vD = -mv.z; gl_Position = projectionMatrix * mv; }`,
    fragmentShader: /* glsl */ `uniform vec3 fogCol; uniform float fogDensity;
      ${DAY_GLSL}
      varying vec3 vC1; varying vec3 vC2; varying vec3 vT; varying float vD; varying vec3 vN; varying vec3 vP;
      void main(){
        vec2 q = vT.xy;
        int k = int(vT.z + 0.5);
        float aa = fwidth(q.x) + fwidth(q.y), m;
        if (k == 0) m = 1.0 - smoothstep(0.17, 0.17 + aa, abs(q.y - 0.5));
        else if (k == 1) { vec2 c = q * vec2(8.0, 4.0), e = sin(c * 3.14159); m = smoothstep(-0.5, 0.5, e.x * e.y / (length(fwidth(c)) * 3.0 + 0.02)); }
        else if (k == 2) m = 1.0 - smoothstep(0.16, 0.16 + aa, abs(q.x - 0.25 - q.y * 0.45));
        else if (k == 3) m = smoothstep(0.5 - aa, 0.5 + aa, abs(fract(q.x * 2.2 + abs(q.y - 0.5) * 1.1) - 0.5) * 2.0);
        else m = smoothstep(0.5 - aa, 0.5 + aa, q.y);
        vec3 c = mix(vC1, vC2, m);
        // the hems, doubled; the rope's sleeve
        float hem = max(max(step(q.y, 0.03), step(0.97, q.y)), step(0.985, q.x));
        c = mix(c, vec3(0.5), step(q.x, 0.025)) * (1.0 - 0.18 * hem);
        vec3 n = normalize(vN), v = normalize(cameraPosition - vP);
        if (dot(n, v) < 0.0) n = -n;
        // on this side, and through the cloth from the other (warmer, the weave's own colour deeper)
        float s = dot(n, dyDir), up = 0.5 + 0.5 * n.y;
        vec3 day = dySky * (0.5 + 0.5 * up) + dyKey.rgb * (max(s, 0.0) + 0.45 * max(-s, 0.0));
        vec3 in_ = -normalize(vec3(vP.x, 0.0, vP.z));
        float f = dot(n, normalize(in_ + vec3(0.0, 0.25, 0.0)));
        vec3 flood = vec3(0.7, 0.76, 0.86) * (0.2 + 1.0 * max(f, 0.0) + 0.5 * max(-f, 0.0));
        c *= day * (1.0 - dyKey.w) * 1.1 + flood * 1.15 * dyLamp.x;
        gl_FragColor = vec4(mix(c, fogCol, 1.0 - exp(-fogDensity * vD * 0.7)), 1.0); }`,
  });
  const m = new THREE.Mesh(geo, mat);
  m.frustumCulled = false;
  // (the cloth hangs from its foot: its length, its height and how far that drops)
  m.userData.reach = 8;
  return m;
}

/** The crowd: cards for every seat row, figures in the front rows, cheering per section. */
export class Crowd {
  cards: THREE.Mesh;
  figures: THREE.Mesh;
  screens?: Screens;
  shadows?: FloodShadows;
  /** The baked light at a spot (game.ts hands over the lightmap's probe): a car in baked shade throws no key shadow. */
  lightAt?: (p: { x: number; y: number; z: number }, out: THREE.Color) => THREE.Color | null;
  private cheer = new Float32Array(NS);
  private boost = new Float32Array(NS);
  private uniforms: Record<string, THREE.IUniform>;
  /** Flashes in the stands, a seat's chance a ninth of a second: anywhere, and where they are on their feet. */
  private pop = new THREE.Vector2();
  private thrill = 0;
  /** Waves on their way round both sides of the bowl from where something happened: section, when, how high. */
  private waves: { at: number; t0: number; k: number }[] = [];
  /** What the Stadium stands in (env/stadiumOut.ts), on the same clock. */
  outside?: { update(w: World): void };
  private last = 0;
  private prevZ: number[] = [];

  constructor(
    cards: Card[],
    fog: THREE.Color,
    fogDensity: number,
    private show: { value: THREE.Vector3[] } = { value: [new THREE.Vector3(), new THREE.Vector3()] },
  ) {
    this.uniforms = {
      uShowC: show,
      uCheer: { value: this.cheer },
      uTime: { value: 0 },
      uPop: { value: this.pop },
      uFlashAt: { value: (GLOW.crowdFlash * 2 ** (THEMES.stadium.dim ?? 0)) / THEMES.stadium.exposure },
      ...DAY_U,
      uShirt: { value: SHIRTS.map((c) => new THREE.Vector3(...c)) },
      uSkin: { value: SKINS.map((c) => new THREE.Vector3(...c)) },
      uHair: { value: HAIR.map((c) => new THREE.Vector3(...c)) },
      uPants: { value: PANTS.map((c) => new THREE.Vector3(...c)) },
      fogCol: { value: fog.clone().convertSRGBToLinear() },
      fogDensity: { value: fogDensity },
    };
    // cards: one vertical quad strip per row of a section, uv.x in seats, uv.y in metres
    const pos: number[] = [],
      uv: number[] = [],
      info: number[] = [],
      seatA: number[] = [];
    const figs: { p: V3; a: number; row: number; seat: number; light: number }[] = [];
    for (const cd of cards) {
      const len = (cd.a1 - cd.a0) * cd.r;
      const n = Math.max(1, Math.round(len / SEAT));
      const m = Math.max(1, Math.ceil(len / 6));
      const am = (cd.a0 + cd.a1) / 2;
      const n0 = norm([inward(am)[0], 0.6, inward(am)[2]]);
      const L0 = bake(P(am, cd.r - 0.3, cd.y + 0.6), n0);
      const H = 2.1;
      for (let j = 0; j < m; j++) {
        const b0 = cd.a0 + ((cd.a1 - cd.a0) * j) / m,
          b1 = cd.a0 + ((cd.a1 - cd.a0) * (j + 1)) / m;
        const u0 = (n * j) / m,
          u1 = (n * (j + 1)) / m;
        const A = P(b0, cd.r, cd.y),
          B = P(b1, cd.r, cd.y),
          Cc = P(b1, cd.r, cd.y + H),
          D = P(b0, cd.r, cd.y + H);
        // faces inward: counter-clockwise seen from the middle
        pos.push(...A, ...Cc, ...B, ...A, ...D, ...Cc);
        uv.push(u0, 0, u1, H, u1, 0, u0, 0, u0, H, u1, H);
        for (let k = 0; k < 6; k++) {
          info.push(cd.row, cd.dens, cd.near ? 1 : 0, cd.seat[2]);
          seatA.push(L0, cd.seat[0], cd.seat[1]);
        }
      }
      if (cd.near)
        for (let s = 0; s < n; s++) {
          if (seatRand(cd.row, s, 0) >= cd.dens) continue;
          const a = cd.a0 + ((s + 0.5) / n) * (cd.a1 - cd.a0);
          figs.push({ p: P(a, cd.r - 0.32, cd.y), a, row: cd.row, seat: s, light: L0 });
        }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    geo.setAttribute("aInfo", new THREE.Float32BufferAttribute(info, 4));
    geo.setAttribute("aSeat", new THREE.Float32BufferAttribute(seatA, 3));
    geo.computeBoundingSphere();
    this.cards = new THREE.Mesh(
      geo,
      new THREE.ShaderMaterial({ uniforms: this.uniforms, vertexShader: cardVert, fragmentShader: cardFrag }),
    );
    this.figures = makeFigures(figs, this.uniforms);
  }

  /** The crowd's clock (the world's time): the rim's flags run on it too. */
  get time(): THREE.IUniform {
    return this.uniforms.uTime;
  }

  /** How worked up the section facing angle a (radians, 0 = north) is: ~0.1 idle, 1 on their feet. */
  level(a: number): number {
    return this.cheer[((Math.round(a / DA) % NS) + NS) % NS];
  }

  /** Every section to at least v (screenshots, tests). */
  cheerAll(v: number): void {
    this.boost.fill(v);
    this.cheer.fill(v);
  }

  /** Big moments from the battle's events: a kill stands up the stands nearest it. */
  handle(w: World, events: GameEvent[]): void {
    for (const e of events) {
      if (e.type !== "kill") continue;
      const p = w.cars[e.victim]?.body.pos;
      if (!p) continue;
      const a = Math.atan2(p.x, p.z);
      this.bump(a, 1.1, 5);
      this.surge(a, w.time, 0.85, 0.45);
      const k = w.cars[e.killer];
      if (k && k.id !== e.victim) this.fans(k.team % 4, 1);
      this.screens?.kill(w, e.killer, e.victim);
    }
  }

  /** A wave both ways round from bearing a, and cameras out. */
  private surge(a: number, now: number, k: number, thrill: number): void {
    this.waves = this.waves.filter((v) => now - v.t0 < 6).slice(-3);
    this.waves.push({ at: a / DA, t0: now, k });
    this.thrill = Math.max(this.thrill, thrill);
  }

  /** The sections that came for one player, up. */
  private fans(team: number, v: number): void {
    for (let i = 0; i < NS; i++)
      if (fansOf(i, 0) === team || fansOf(i, 1) === team) this.boost[i] = Math.max(this.boost[i], v);
  }

  /** The hoop's lights (none in the tests). */
  hoop?: HoopLights;

  private bump(a: number, v: number, spread: number): void {
    for (let i = 0; i < NS; i++) {
      let d = Math.abs(a / DA - i) % NS;
      d = Math.min(d, NS - d);
      this.boost[i] = Math.max(this.boost[i], v * Math.exp(-((d / spread) ** 2)));
    }
  }

  /** Per frame: the hoop jump, decay, the idle wave; uniforms. */
  update(w: World): void {
    const now = w.time;
    const dt = Math.max(0, Math.min(0.1, now - this.last));
    this.last = now;
    // through the hoop: the whole north end goes up
    w.cars.forEach((c, i) => {
      const p = c.body.pos;
      const z0 = this.prevZ[i];
      this.prevZ[i] = p.z;
      if (z0 === undefined || !c.alive) return;
      const { x, y, z, ri } = HOOP;
      // its lights go off a third of a second ahead of the car, so its own driver sees them (the chase camera is
      // through the ring just behind the car)
      const v = c.body.vel;
      const eta = v.z ? (z - p.z) / v.z : -1;
      if (eta > 0 && eta < 0.33 && Math.hypot(p.x + v.x * eta - x, p.y + (v.y - 6 * eta) * eta - y) < ri - 0.5)
        this.hoop?.flash(now);
      if ((z0 - z) * (p.z - z) <= 0 && Math.hypot(p.x - x, p.y - y) < ri && Math.abs(p.z - z0) < 3) {
        this.bump(0, 1.3, 9);
        this.bump(Math.PI, 0.7, 6);
        this.surge(0, now, 1.15, 1);
        this.screens?.hoop(w, i);
      }
    });
    // the last kill: everybody, for as long as the picture stays on the winner
    if (w.over) {
      this.thrill = 1;
      for (let i = 0; i < NS; i++) this.boost[i] = Math.max(this.boost[i], 1 + 0.25 * Math.sin(now * 2.1 + i * 0.8));
    }
    if (dt === 0 && now < this.last - 0.5) this.waves = [];
    const k = Math.exp(-dt / 3.5);
    this.thrill *= Math.exp(-dt / 2.2);
    const lamp = DAY_U.dyLamp.value.x;
    this.pop.set(0.00008 * lamp + 0.0008 * this.thrill, (0.0003 * lamp + 0.006 * this.thrill) * (0.5 + 0.5 * lamp));
    // the Mexican wave: once a minute when nothing else is happening, round the bowl in ~14 s
    const cyc = (now + 25) % 60;
    const wave = cyc < 16 ? ((cyc / 14) * NS) % NS : -100;
    for (let i = 0; i < NS; i++) {
      this.boost[i] *= k;
      let d = Math.abs(wave - i);
      d = Math.min(d, NS - d);
      const wv = wave < 0 ? 0 : 0.95 * Math.exp(-((d / 1.2) ** 2));
      const idle = 0.12 + 0.06 * Math.sin(now * 0.7 + i * 1.7);
      let up = Math.max(idle, this.boost[i], wv);
      for (const v of this.waves) {
        let e = Math.abs(v.at - i) % NS;
        e = Math.min(e, NS - e);
        const t = now - v.t0;
        // (round to the far side in 3.2 s, a little lower there)
        if (t >= 0) up = Math.max(up, v.k * (1 - e / 40) * Math.exp(-(((e - t * 5) / 1.5) ** 2)));
      }
      this.cheer[i] = up;
    }
    this.uniforms.uTime.value = now;
    this.outside?.update(w);
    SKY_TIME.value = now;
    this.screens?.update(w, now);
    this.hoop?.update(now);
    const sh = THEMES.stadium.show;
    if (sh) this.show.value.forEach((c, i) => c.fromArray(showColor(sh, i, now, SHOW_TMP)));
    this.shadows?.update(w, dt, this.lightAt);
  }
}

/** Low-poly spectators (one instanced draw): torso, head, thighs, shins and two arms, posed in the shader. */
function makeFigures(
  figs: { p: V3; a: number; row: number; seat: number; light: number }[],
  uniforms: Record<string, THREE.IUniform>,
): THREE.Mesh {
  const pos: number[] = [],
    nrm: number[] = [],
    part: number[] = [];
  // part ids: 0 torso, 1 head, 2 thighs, 3 shins, 4 / 5 arms; colour keys: 0 shirt, 1 skin, 2 pants, 3 hair
  const box = (c: V3, h: V3, pid: number, ck: number, faces = "xXYzZ", topCk = ck) => {
    const b = new Builder();
    b.obox(
      c,
      [
        [1, 0, 0],
        [0, 1, 0],
        [0, 0, 1],
      ],
      h,
      [1, 1, 1],
      { emit: true, faces },
    );
    for (let i = 0; i < b.pos.length; i += 18) {
      const p = b.pos.slice(i, i + 18);
      const ux = p[3] - p[0],
        uy = p[4] - p[1],
        uz = p[5] - p[2],
        vx = p[6] - p[0],
        vy = p[7] - p[1],
        vz = p[8] - p[2];
      const n = norm([uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx]);
      const k = n[1] > 0.5 ? topCk : n[1] < -0.5 && pid >= 4 ? 1 : ck;
      for (let j = 0; j < 6; j++) {
        pos.push(p[j * 3], p[j * 3 + 1], p[j * 3 + 2]);
        nrm.push(...n);
        part.push(pid, k);
      }
    }
  };
  // local frame: x right, y up, z toward the arena (forward); origin on the tread under the seat
  box([0, 0.27, 0], [0.19, 0.27, 0.12], 0, 0, "xXYZ");
  box([0, 0.68, 0], [0.1, 0.12, 0.11], 1, 1, "xXYZ", 3);
  box([0, 0, 0.21], [0.17, 0.07, 0.21], 2, 2, "YZ");
  box([0, -0.22, 0], [0.16, 0.22, 0.06], 3, 2, "Z");
  box([0, -0.25, 0], [0.055, 0.25, 0.055], 4, 0, "xXyzZ");
  box([0, -0.25, 0], [0.055, 0.25, 0.055], 5, 0, "xXyzZ");
  const geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("normal", new THREE.Float32BufferAttribute(nrm, 3));
  geo.setAttribute("aPart", new THREE.Float32BufferAttribute(part, 2));
  const seat = new Float32Array(figs.length * 4),
    look = new Float32Array(figs.length * 4),
    cols = new Float32Array(figs.length * 4);
  figs.forEach((f, i) => {
    seat.set([f.p[0], f.p[1], f.p[2], f.a], i * 4);
    const r = (k: number) => seatRand(f.row, f.seat, k);
    const fan = fansOf(f.row >> 6, (f.row >> 5) & 1);
    look.set([r(4), r(5), r(6), r(7)], i * 4);
    cols.set(
      [
        fan >= 0 && r(14) < 0.55 ? NSHIRT + fan : Math.floor(r(1) * NSHIRT),
        Math.floor(r(2) * SKINS.length),
        Math.floor(r(3) * HAIR.length),
        Math.floor(r(8) * PANTS.length) + Math.min(0.99, f.light / 2),
      ],
      i * 4,
    );
  });
  geo.setAttribute("aSeat", new THREE.InstancedBufferAttribute(seat, 4));
  geo.setAttribute("aLook", new THREE.InstancedBufferAttribute(look, 4));
  geo.setAttribute("aCol", new THREE.InstancedBufferAttribute(cols, 4));
  geo.instanceCount = figs.length;
  const mat = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: /* glsl */ `
attribute vec4 aSeat; attribute vec4 aLook; attribute vec4 aCol; attribute vec2 aPart;
uniform float uTime; uniform vec3 uShirt[${SHIRTS.length}]; uniform vec3 uSkin[${SKINS.length}];
uniform vec3 uHair[${HAIR.length}]; uniform vec3 uPants[${PANTS.length}];
varying vec3 vC; varying float vD;
${DAY_GLSL}
${SEAT_LIGHT}
${CHEER_GLSL}
${SHOW_GLSL}
mat3 rx(float t){ float c = cos(t), s = sin(t); return mat3(1.0, 0.0, 0.0, 0.0, c, s, 0.0, -s, c); }
mat3 rz(float t){ float c = cos(t), s = sin(t); return mat3(c, s, 0.0, -s, c, 0.0, 0.0, 0.0, 1.0); }
void main(){
  vec3 seat = aSeat.xyz; float ang = aSeat.w;
  vec3 right = vec3(-cos(ang), 0.0, sin(ang)), inw = vec3(-sin(ang), 0.0, -cos(ang));
  float ph = aLook.z * 6.283;
  float ch = cheerAt(seat);
  float stand = smoothstep(0.3 + 0.5 * aLook.x, 0.45 + 0.5 * aLook.x, ch);
  float arms = smoothstep(0.15 + 0.6 * aLook.y, 0.3 + 0.6 * aLook.y, ch);
  float slot = uTime * 0.45 + aLook.w * 97.0, gf = fract(slot);
  float turn = step(fract(sin(floor(slot) * 12.9898 + aLook.x * 78.233) * 437.585), 0.06 + 0.2 * ch) * smoothstep(0.0, 0.12, gf) * smoothstep(1.0, 0.75, gf);
  arms = max(arms, turn);
  float hip = 0.45 + 0.42 * stand + abs(sin(uTime * 9.0 + ph)) * 0.05 * stand;
  vec3 p = position; vec3 n = normal;
  int part = int(aPart.x + 0.5);
  if (part <= 1) { p.y += hip; p.x += stand * sin(uTime * 7.0 + ph) * 0.02; }
  else if (part == 2) { mat3 r = rx(1.5708 * stand); p = r * p; n = r * n; p.y += hip; }
  else if (part == 3) { p += rx(1.5708 * stand) * vec3(0.0, 0.0, 0.42); p.y += hip; }
  else {
    float side = part == 4 ? -1.0 : 1.0;
    float pitch = mix(-0.9, -2.9, arms) - sin(uTime * 10.0 + ph) * 0.25 * arms;
    mat3 r = rz(-side * (0.12 + 0.35 * arms)) * rx(pitch); p = r * p; n = r * n;
    p += vec3(side * 0.24, hip + 0.48, 0.0);
  }
  vec3 w = seat + right * p.x + vec3(0.0, p.y, 0.0) + inw * p.z;
  vec3 wn = right * n.x + vec3(0.0, n.y, 0.0) + inw * n.z;
  int ck = int(aPart.y + 0.5);
  vec3 col = ck == 0 ? uShirt[int(aCol.x)] : ck == 1 ? uSkin[int(aCol.y)] : ck == 2 ? uPants[int(aCol.w)] * 0.7 : uHair[int(aCol.z)];
  float light = fract(aCol.w) * 2.0;
  vC = col * (seatLight(light) * (0.7 + 0.3 * max(0.0, dot(wn, normalize(inw + vec3(0.0, 0.8, 0.0))))) + showAt(seat) * dyLit);
  vec4 mv = modelViewMatrix * vec4(w, 1.0);
  vD = -mv.z;
  gl_Position = projectionMatrix * mv;
  // past the swap distance the seat's card draws this one
  if (vD > ${NEAR.toFixed(1)} + 30.0 * aLook.w) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}`,
    fragmentShader: `${DAY_GLSL} uniform vec3 fogCol; uniform float fogDensity; varying vec3 vC; varying float vD;
      void main(){ gl_FragColor = vec4(mix(vC, fogCol, 1.0 - exp(-fogDensity * vD * (1.0 - 0.5 * dyLamp.x))), 1.0); }`,
  });
  const m = new THREE.Mesh(geo, mat);
  m.frustumCulled = false;
  m.userData.herd = { at: "aSeat", r: 1.1, y0: -0.6, y1: 2.4, far: NEAR + 30 } satisfies Herd;
  return m;
}

const SHOW_TMP: [number, number, number] = [0, 0, 0];

/** Light in the bowl's haze, one additive draw: a shaft from each floodlight bank down its beam (BEAMS), and three
 * thin coloured ones fanned out from the rig under each video screen (the show lighting; colour from uShowC).
 * Cones seen edge-on fade out (|n.v|), so each reads as a soft volume from outside and a faint veil from inside.
 * Lite: the four key shafts only. */
function shaftMesh(screens: number[], show: { value: THREE.Vector3[] }, lite: boolean): THREE.Mesh {
  const pos: number[] = [],
    nor: number[] = [],
    col: number[] = [],
    info: number[] = [];
  const cone = (a: V3, to: V3, r0: number, r1: number, c: V3, src: number, s0 = 0.04, s1 = 0.93) => {
    const ax = norm([to[0] - a[0], to[1] - a[1], to[2] - a[2]]);
    const len = Math.hypot(to[0] - a[0], to[1] - a[1], to[2] - a[2]);
    const u = norm(cross(ax, [0, 1, 0])),
      v = cross(ax, u);
    const N = 20;
    const ring = (t: number, k: number): [V3, V3] => {
      const ph = (k / N) * Math.PI * 2;
      const d: V3 = [
        u[0] * Math.cos(ph) + v[0] * Math.sin(ph),
        u[1] * Math.cos(ph) + v[1] * Math.sin(ph),
        u[2] * Math.cos(ph) + v[2] * Math.sin(ph),
      ];
      const r = r0 + (r1 - r0) * t;
      return [
        [a[0] + ax[0] * len * t + d[0] * r, a[1] + ax[1] * len * t + d[1] * r, a[2] + ax[2] * len * t + d[2] * r],
        d,
      ];
    };
    for (let k = 0; k < N; k++) {
      const q = [ring(s0, k), ring(s0, k + 1), ring(s1, k + 1), ring(s1, k)];
      const ts = [0, 0, 1, 1];
      for (const i of [0, 1, 2, 0, 2, 3]) {
        pos.push(...q[i][0]);
        nor.push(...q[i][1]);
        col.push(...c);
        info.push(ts[i], src);
      }
    }
  };
  for (const [i, bm] of BEAMS.entries()) {
    if (lite && i > 3) break;
    const k = 0.05 * (0.55 + 0.45 * TOWER_W[bm.tower]);
    cone(HEADS[bm.tower], [bm.to[0], 0, bm.to[1]], 7, 21, [bm.col[0] * k, bm.col[1] * k, bm.col[2] * k], 0);
  }
  if (!lite)
    for (const [si, a] of screens.entries())
      for (const f of [-1, 0, 1]) {
        const from = P(a + (f * 15) / SCREEN.r, SCREEN.r - 2, SCREEN.y - 0.6);
        const ta = a + f * 0.55;
        cone(from, P(ta, f === 0 ? 38 : 62, 0), 1.2, 9, [0.05, 0.05, 0.05], si + 1, 0.0, 0.9);
      }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  geo.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  geo.setAttribute("aInfo", new THREE.Float32BufferAttribute(info, 2));
  const mat = new THREE.ShaderMaterial({
    uniforms: { uShowC: show },
    vertexShader: `attribute vec3 color; attribute vec2 aInfo; uniform vec3 uShowC[2];
      varying vec3 vC; varying vec3 vN; varying vec3 vW; varying float vT;
      void main(){ vT = aInfo.x; vN = normal; vW = position;
        int s = int(aInfo.y + 0.5);
        vC = color * (s == 0 ? vec3(1.0) : uShowC[s - 1] * 1.6 + 0.15);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `varying vec3 vC; varying vec3 vN; varying vec3 vW; varying float vT;
      void main(){
        float f = clamp(abs(dot(normalize(vN), normalize(cameraPosition - vW))), 0.0, 1.0);
        // brightest at the lamp, thinning down the beam, gone before the floor
        float along = mix(1.0, 0.22, clamp(vT, 0.0, 1.0)) * smoothstep(1.0, 0.72, vT) * smoothstep(0.0, 0.05, vT);
        gl_FragColor = vec4(vC * f * f * along * ${glsl(GLOW.cone)}, 1.0); }`,
    blending: THREE.AdditiveBlending,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const m = new THREE.Mesh(geo, mat);
  m.frustumCulled = false;
  m.renderOrder = 4;
  return m;
}

/** The show rig: a row of LED wash lights on the catwalk under each video screen, burning in the screen's colour
 * of the moment (what the coloured spill on the floor and the stands comes from). */
function showBars(screens: number[], show: { value: THREE.Vector3[] }): THREE.Mesh {
  const pos: number[] = [],
    src: number[] = [];
  for (const [si, a] of screens.entries()) {
    const n = 12;
    for (let k = 0; k < n; k++) {
      const c = a + (((k + 0.5) / n - 0.5) * (SCREEN.w - 2)) / SCREEN.r;
      const hw = 1.1 / SCREEN.r;
      const q = [
        P(c - hw, SCREEN.r - 2.2, SCREEN.y - 0.85),
        P(c + hw, SCREEN.r - 2.2, SCREEN.y - 0.85),
        P(c + hw, SCREEN.r - 2.2, SCREEN.y - 0.1),
        P(c - hw, SCREEN.r - 2.2, SCREEN.y - 0.1),
      ];
      for (const i of [0, 2, 1, 0, 3, 2]) {
        pos.push(...q[i]);
        src.push(si);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("aSrc", new THREE.Float32BufferAttribute(src, 1));
  const m = new THREE.Mesh(
    geo,
    new THREE.ShaderMaterial({
      uniforms: { uShowC: show },
      vertexShader: `attribute float aSrc; uniform vec3 uShowC[2]; varying vec3 vC;
        void main(){ vC = uShowC[int(aSrc + 0.5)] * 5.0 + 0.4; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `varying vec3 vC; void main(){ gl_FragColor = vec4(vC, 1.0); }`,
      side: THREE.DoubleSide,
    }),
  );
  m.frustumCulled = false;
  return m;
}

/** Long car shadows from the two key floodlight towers (the bake shadows only what stands still): two soft dark
 * quads a car, laid on the ground under it and pointing away from each tower, longer the lower the tower stands
 * from there and sliding out as the car leaves the ground. No shadow map: 16 quads at most. */
class FloodShadows {
  root = new THREE.Group();
  private quads: THREE.Mesh[] = [];
  private static KEYS = [0, 5];
  /** Baked light (linear luminance) under the car: no key shadow below the first, the full one above the second. */
  static SHADE = [1.5, 2.8];
  private static MAX = 8;
  constructor() {
    const c = document.createElement("canvas");
    c.width = 32;
    c.height = 64;
    const g = c.getContext("2d")!;
    const img = g.createImageData(32, 64);
    for (let y = 0; y < 64; y++)
      for (let x = 0; x < 32; x++) {
        const u = Math.abs((x + 0.5) / 32 - 0.5) * 2,
          v = Math.abs((y + 0.5) / 64 - 0.5) * 2;
        const e = (t: number) => 1 - Math.min(1, Math.max(0, (t - 0.3) / 0.7)) ** 2;
        img.data[(y * 32 + x) * 4 + 3] = 255 * e(u) * e(v);
      }
    g.putImageData(img, 0, 0);
    const tex = new THREE.CanvasTexture(c);
    const geo = new THREE.PlaneGeometry(1, 1);
    for (let i = 0; i < FloodShadows.MAX * 2; i++) {
      const m = new THREE.Mesh(
        geo,
        new THREE.MeshBasicMaterial({ map: tex, color: 0x000000, transparent: true, depthWrite: false, fog: false }),
      );
      m.renderOrder = 1;
      m.userData.moves = true;
      m.visible = false;
      this.quads.push(m);
      this.root.add(m);
    }
  }
  private lit = new Float32Array(FloodShadows.MAX).fill(1);
  private tmp = new THREE.Color();
  update(w: World, dt: number, lightAt?: Crowd["lightAt"]): void {
    this.quads.forEach((q) => (q.visible = false));
    w.cars.forEach((car, i) => {
      if (i >= FloodShadows.MAX || !car.alive || w.time < car.invisUntil) return;
      const p = car.body.pos;
      const hit = w.arena.world.raycast(p, { x: 0, y: -1, z: 0 }, 30);
      if (!hit) return;
      const h = Math.max(0, p.y - hit.point.y - 0.9);
      // the floodlit floor bakes at 3 and up (probe units), the shade behind the bunker, under the decks and inside at 2 and
      // less: no key light there, no key shadow (eased: the edge of a baked shadow is a texel wide)
      const got = lightAt?.(hit.point, this.tmp);
      const lum = got ? got.r * 0.3 + got.g * 0.6 + got.b * 0.1 : 1;
      const want = Math.min(
        1,
        Math.max(0, (lum - FloodShadows.SHADE[0]) / (FloodShadows.SHADE[1] - FloodShadows.SHADE[0])),
      );
      this.lit[i] += (want - this.lit[i]) * (1 - 0.8 ** (dt * 60));
      const lit = this.lit[i];
      if (lit < 0.02) return;
      FloodShadows.KEYS.forEach((t, j) => {
        const head = HEADS[t];
        const dx = p.x - head[0],
          dz = p.z - head[2];
        const run = Math.hypot(dx, dz);
        const per = run / Math.max(10, head[1] - p.y);
        const len = 4.4 + 1.5 * per;
        const off = (0.75 + h) * per;
        const q = this.quads[i * 2 + j];
        q.visible = true;
        q.position.set(hit.point.x + (dx / run) * off, hit.point.y + 0.05, hit.point.z + (dz / run) * off);
        q.rotation.set(-Math.PI / 2, 0, Math.atan2(dx, dz));
        q.scale.set(3.4 + h * 0.15, len + 1, 1);
        (q.material as THREE.MeshBasicMaterial).opacity = 0.58 * Math.max(0, 1 - h / 14) * lit;
      });
    });
  }
}
