// The Plaza's trees and border plants (where they stand: src/sim/arenas/plazaGreen.ts; docs/handoff/plazagreen.md).
// A tree is a trunk with limbs and a crown of leaf clusters on cards, set over the lobes the limbs carry; two shapes, four
// kinds of leaf, each stretched to its own size. Drawn instanced, per view as the edge lamps are (edgeMarks.ts Batch):
// near all of its cards, further off fewer and larger ones, going over from one to the other without a step. All light
// is worked out per vertex: the light map's at its foot, the key's (one ray a tree), the warm uplights at its foot from
// dusk, headlights and blasts. Cards close to the camera, or before what it looks at, shrink away: no leaves in the lens.
// What throws the shade is a mesh of its own (`casters`): a leaf cluster is one small opaque quad there, so the still
// shadow map (gfx/shadows.ts) gets a dappled shade without an alpha test, and is as cheap to draw again as walls are.
import * as THREE from "three";
import { bedAt, lawnAt, PLAZA_POST, PLAZA_TREES, type PlazaTree } from "../sim/arenas/plazaGreen.ts";
import { onGrass } from "../sim/arenas/plazaGreen.ts";
import type { Arena } from "../sim/arena.ts";
import { DAY_U } from "./day/relight.ts";
import type { DayState } from "./day/state.ts";
import { STRIDE } from "./edgeLamps.ts";
import { Batch } from "./edgeMarks.ts";
import { HORIZON } from "./env/horizonTex.ts";
import { MOMENT_U } from "./gfx/lit.ts";
import { ownKeys } from "./gfx/keys.ts";
import type { Lightmap } from "./lightmap.ts";
import type { Theme } from "./themes.ts";

type V3 = [number, number, number];
/** Cards of a whole crown, and of the far one (the first of the same list). */
const CARDS = 190,
  FAR = 60;
/** A card's side as a share of the crown's radius. */
const CARD = 0.6;
/** Metres (at a full view's 60 degrees) over which a crown goes over to its far self. */
const NEAR0 = 22,
  NEAR1 = 75;

function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const len = (v: V3) => Math.hypot(v[0], v[1], v[2]) || 1;
const unit = (v: V3): V3 => {
  const l = len(v);
  return [v[0] / l, v[1] / l, v[2] / l];
};
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** A crown's own units: x, z over its radius; y -1..0 the trunk up to the crown's foot, 0..1 from there to the top. */
interface Card {
  c: V3;
  /** Its two half axes, unit length, and the way the crown looks there. */
  a: V3;
  b: V3;
  n: V3;
  /** How deep inside (0) or out in the light (1), its place in the order they go, its size. */
  open: number;
  k: number;
  size: number;
}
interface Shape {
  cards: Card[];
  limbs: { from: V3; to: V3; r0: number; r1: number }[];
}

/** Lobes round a middle, cards over the outside of them all. */
function shape(seed: number): Shape {
  const R = rng(seed);
  const lobes: { c: V3; r: number }[] = [{ c: [0.05, 0.7, -0.04], r: 0.42 }];
  const ring = (n: number, y: number, d: number, r: number, off: number) => {
    for (let i = 0; i < n; i++) {
      const a = ((i + off + (R() - 0.5) * 0.35) / n) * Math.PI * 2;
      lobes.push({
        c: [Math.cos(a) * d, y + (R() - 0.5) * 0.12, Math.sin(a) * d],
        r: r * (0.9 + R() * 0.25),
      });
    }
  };
  ring(5, 0.32, 0.64, 0.37, 0);
  ring(4, 0.62, 0.46, 0.35, 0.4);
  const cards: Card[] = [];
  // (y is as tall as half a crown is wide, more or less: lobes are round in the world)
  const Y = 0.62;
  for (let tries = 0; tries < 6000 && cards.length < CARDS; tries++) {
    const L = lobes[Math.floor(R() * lobes.length)];
    const u = R() * 2 - 1,
      t = R() * Math.PI * 2,
      s = Math.sqrt(1 - u * u);
    const d: V3 = [s * Math.cos(t), u, s * Math.sin(t)];
    const c: V3 = [L.c[0] + d[0] * L.r, L.c[1] + d[1] * L.r * Y, L.c[2] + d[2] * L.r];
    if (c[1] < 0.02) continue;
    const inside = Math.min(
      ...lobes.map((o) => (o === L ? 9 : Math.hypot(c[0] - o.c[0], (c[1] - o.c[1]) / Y, c[2] - o.c[2]) / o.r)),
    );
    if (inside < 0.72) continue;
    // (spread out: none right on another)
    if (cards.some((q) => Math.hypot(q.c[0] - c[0], (q.c[1] - c[1]) / Y, q.c[2] - c[2]) < 0.13)) continue;
    const out = unit([c[0], (c[1] - 0.42) / Y, c[2]]);
    const n = unit([
      d[0] + out[0] + (R() - 0.5) * 2.2,
      d[1] + out[1] + (R() - 0.5) * 2.2,
      d[2] + out[2] + (R() - 0.5) * 2.2,
    ]);
    const a0 = unit(cross(Math.abs(n[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0], n)),
      b0 = cross(n, a0);
    const w = (R() - 0.5) * 1.6,
      cw = Math.cos(w),
      sw = Math.sin(w);
    const mix = (p: V3, q: V3, x: number, y: number): V3 => [
      p[0] * x + q[0] * y,
      p[1] * x + q[1] * y,
      p[2] * x + q[2] * y,
    ];
    cards.push({
      c,
      a: mix(a0, b0, cw, sw),
      b: mix(a0, b0, -sw, cw),
      n: unit([d[0] * 0.6 + out[0], d[1] * 0.6 + out[1] + 0.12, d[2] * 0.6 + out[2]]),
      open: Math.min(
        1,
        0.25 + 0.75 * Math.min(1, Math.hypot(c[0], (c[1] - 0.42) / Y, c[2]) / 0.92) + (inside < 1 ? -0.2 : 0),
      ),
      k: 0,
      size: CARD * (0.6 + R() * 0.6),
    });
  }
  cards.forEach((c, i) => (c.k = i / cards.length));
  const limbs: Shape["limbs"] = [{ from: [0, -1, 0], to: [0.02, 0.05, -0.02], r0: 1.12, r1: 0.74 }];
  lobes.forEach((l, i) => {
    const y0 = i === 0 ? 0.05 : -0.1 + 0.03 * (i % 4);
    limbs.push({
      from: [0.01, y0, 0],
      to: [l.c[0] * 0.82, l.c[1] - 0.05, l.c[2] * 0.82],
      r0: i ? 0.42 : 0.7,
      r1: 0.12,
    });
  });
  return { cards, limbs };
}

/** The shape as a mesh: cards from the first to `n`, the wood with `seg` sides (and only the trunk where it is far). */
function meshOf(s: Shape, n: number, seg: number, limbs: number): THREE.BufferGeometry {
  const at: number[] = [], // the middle (crown units), the card's place in the order (wood: -1)
    off: number[] = [], // from there: metres over the card's size, or trunk radii
    nor: number[] = [],
    uv: number[] = [],
    idx: number[] = [];
  const vert = (c: V3, k: number, o: V3, open: number, nn: V3, u: number, v: number): number => {
    at.push(...c, k);
    off.push(...o, open);
    nor.push(...nn);
    uv.push(u, v);
    return at.length / 4 - 1;
  };
  for (const c of s.cards.slice(0, n)) {
    const q = [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ].map(([x, y]) =>
      vert(
        c.c,
        c.k,
        [0, 1, 2].map((i) => (c.a[i] * x + c.b[i] * y) * 0.5 * c.size) as V3,
        c.open,
        c.n,
        x * 0.5 + 0.5,
        0.5 - y * 0.5,
      ),
    );
    idx.push(q[0], q[1], q[2], q[0], q[2], q[3]);
  }
  for (const [i, l] of s.limbs.slice(0, limbs).entries()) {
    const d = unit([l.to[0] - l.from[0], (l.to[1] - l.from[1]) * 0.9, l.to[2] - l.from[2]]);
    const x = unit(cross([0, 0, 1], d)),
      z = cross(d, x);
    const rows = i ? 2 : 4,
      sides = i ? Math.max(3, seg - 3) : seg;
    let last: number[] = [];
    for (let r = 0; r <= rows; r++) {
      const f = r / rows;
      // (a trunk flares at its foot; a limb bows up)
      const rad = l.r0 + (l.r1 - l.r0) * f + (i === 0 && r === 0 ? 0.35 : 0);
      const c: V3 = [
        l.from[0] + (l.to[0] - l.from[0]) * f,
        l.from[1] + (l.to[1] - l.from[1]) * (i ? f ** 0.8 : f),
        l.from[2] + (l.to[2] - l.from[2]) * f,
      ];
      const now: number[] = [];
      for (let j = 0; j <= sides; j++) {
        const a = (j / sides) * Math.PI * 2;
        const nn: V3 = [0, 1, 2].map((q) => x[q] * Math.cos(a) + z[q] * Math.sin(a)) as V3;
        now.push(
          vert(
            c,
            -1,
            nn.map((v) => v * rad) as V3,
            0.35 + 0.65 * (c[1] < 0 ? 1 : 0.3),
            nn,
            j / sides,
            f * (i ? 0.5 : 1),
          ),
        );
      }
      if (r) for (let j = 0; j < sides; j++) idx.push(last[j], now[j], now[j + 1], last[j], now[j + 1], last[j + 1]);
      last = now;
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("aOff", new THREE.Float32BufferAttribute(off, 4));
  g.setAttribute("aAt", new THREE.Float32BufferAttribute(at, 4));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

/** Where a point of the crown's units is in the world. */
const place = (t: PlazaTree, yaw: number, c: V3): V3 => {
  const cs = Math.cos(yaw),
    sn = Math.sin(yaw);
  return [
    t.x + (c[0] * cs + c[2] * sn) * t.r,
    t.y + (c[1] < 0 ? (c[1] + 1) * t.foot : t.foot + c[1] * (t.h - t.foot)),
    t.z + (-c[0] * sn + c[2] * cs) * t.r,
  ];
};
const yawOf = (i: number) => (i * 2.39996) % (Math.PI * 2);

/** What stands in the light: a small quad a leaf cluster, and the wood. */
function casterMeshes(shapes: Shape[]): THREE.Mesh[] {
  const leaf: number[] = [],
    wood: number[] = [];
  PLAZA_TREES.forEach((t, i) => {
    const yaw = yawOf(i),
      cs = Math.cos(yaw),
      sn = Math.sin(yaw),
      s = shapes[i % shapes.length];
    const turn = (v: V3): V3 => [v[0] * cs + v[2] * sn, v[1], -v[0] * sn + v[2] * cs];
    for (const c of s.cards) {
      const p = place(t, yaw, c.c),
        a = turn(c.a),
        b = turn(c.b),
        k = c.size * t.r * 0.33;
      const P = (x: number, y: number) => p.map((v, q) => v + (a[q] * x + b[q] * y) * k);
      leaf.push(...P(-1, -0.7), ...P(0.8, -1), ...P(1, 0.7), ...P(-1, -0.7), ...P(1, 0.7), ...P(-0.7, 1));
    }
    for (const [q, l] of s.limbs.entries()) {
      const p0 = place(t, yaw, l.from),
        p1 = place(t, yaw, l.to),
        n = q ? 3 : 6;
      for (let j = 0; j < n; j++) {
        const R = (m: number, r: number, p: V3) => {
          const a = (m / n) * Math.PI * 2;
          return [p[0] + Math.cos(a) * r * t.trunk, p[1], p[2] + Math.sin(a) * r * t.trunk];
        };
        const A = R(j, l.r0, p0),
          B = R(j + 1, l.r0, p0),
          C = R(j + 1, l.r1, p1),
          D = R(j, l.r1, p1);
        wood.push(...A, ...B, ...C, ...A, ...C, ...D);
      }
    }
  });
  return [leaf, wood].map((pos, i) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    const m = new THREE.Mesh(g);
    m.userData.leaves = i === 0;
    m.matrixAutoUpdate = false;
    return m;
  });
}

const LIT = /* glsl */ `
uniform vec4 dyLamp; uniform vec3 keyCol; uniform vec3 keyDir; uniform float uLevel; uniform float time;
uniform vec4 uCar[4]; uniform vec4 uCarF[4]; uniform vec3 uHead; uniform vec4 uBoom[4];
/** Headlights and blasts at p. */
vec3 moment(vec3 p) {
  vec3 e = vec3(0.0);
  for (int i = 0; i < 4; i++) {
    vec3 d = p - uCar[i].xyz;
    float r = length(d);
    e += uHead * uCar[i].w * smoothstep(0.7, 0.97, dot(d, uCarF[i].xyz) / max(r, 0.1)) / (1.0 + r * r * 0.0035) * smoothstep(60.0, 15.0, r) * 0.05;
    d = p - uBoom[i].xyz;
    e += vec3(1.0, 0.55, 0.22) * uBoom[i].w * 0.6 / (1.0 + dot(d, d) * 0.02) * smoothstep(40.0, 4.0, length(d));
  }
  return min(e, vec3(2.0));
}`;
const FRAG = /* glsl */ `
uniform sampler2D map; uniform float on; uniform vec3 fogCol; uniform float fogDensity;
varying vec2 vUv; varying vec3 vL; varying vec3 vT; varying float vD; varying float vCut;
void main() {
  vec4 t = texture2D(map, vUv);
  // (leaves average away in the small mips: a lower bar there keeps the crown whole)
  if (on < 0.5 || t.a < vCut) discard;
  vec3 c = t.rgb * vT * vL;
  gl_FragColor = vec4(mix(c, fogCol, 1.0 - exp(-fogDensity * max(vD - 8.0, 0.0))), 1.0);
}`;

type Uniforms = Record<string, THREE.IUniform>;

const treeMaterial = (u: Uniforms): THREE.ShaderMaterial => {
  const m = new THREE.ShaderMaterial({
    uniforms: u,
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
attribute vec4 aAt;
attribute vec4 aOff;
attribute vec4 i0; // foot, turn
attribute vec4 i1; // height, crown's radius, its foot, trunk
attribute vec4 i2; // light at its foot, its share of the key
attribute vec4 i3; // leaf cell, its own moment, tone
uniform float uFar; uniform float uKeep;
varying vec2 vUv; varying vec3 vL; varying vec3 vT; varying float vD; varying float vCut;
${LIT}
void main() {
  float cs = cos(i0.w), sn = sin(i0.w);
  mat3 R = mat3(cs, 0.0, -sn, 0.0, 1.0, 0.0, sn, 0.0, cs);
  vec3 c = R * vec3(aAt.x, 0.0, aAt.z) * i1.y;
  c.y = aAt.y < 0.0 ? (aAt.y + 1.0) * i1.z : i1.z + aAt.y * (i1.x - i1.z);
  // the wind: the whole crown leans and comes back, every cluster on its own beside it
  float up = c.y / i1.x, ph = i3.y * 6.2832;
  float gust = 0.6 + 0.4 * sin(time * 0.23 + i0.x * 0.03);
  c.xz += vec2(sin(time * 0.9 + ph), cos(time * 0.7 + ph * 1.7)) * 0.13 * up * up * gust;
  vec3 w = i0.xyz + c;
  vec3 n = R * normal;
  bool leaf = aAt.w >= 0.0;
  float d = distance(cameraPosition, w);
  if (leaf) {
    float far = smoothstep(${NEAR0.toFixed(1)}, ${NEAR1.toFixed(1)}, distance(cameraPosition, i0.xyz + vec3(0.0, i1.z, 0.0)) * uFar);
    float f = mix(uKeep, ${((FAR / CARDS) * 0.96).toFixed(3)}, far);
    float s = clamp((f - aAt.w) * 14.0, 0.0, 1.0) / sqrt(mix(1.0, max(f, 0.1), 0.72));
    // out of the lens, and out of the way of what it looks at
    vec3 e = (viewMatrix * vec4(w, 1.0)).xyz;
    float aside = length(e.xy) / max(-e.z, 0.5);
    s *= smoothstep(4.0, 8.0, d) * mix(smoothstep(0.08, 0.5, aside), 1.0, smoothstep(10.0, 17.0, d));
    vec3 o = R * aOff.xyz * i1.y * s;
    o += 0.05 * s * vec3(sin(time * 2.3 + aAt.x * 21.0 + ph), sin(time * 1.9 + aAt.z * 17.0), cos(time * 2.1 + aAt.y * 23.0)) * gust * (uv.y < 0.5 ? 1.0 : 0.3);
    w += o;
    vec2 cell = vec2(mod(i3.x, 2.0) * 0.25, floor(i3.x * 0.5) * 0.5);
    vUv = cell + (0.09 + 0.82 * uv) * vec2(0.25, 0.5);
    vCut = mix(0.5, 0.22, smoothstep(20.0, 120.0, d * uFar));
  } else {
    w += R * aOff.xyz * i1.w;
    vUv = vec2(0.5 + 0.25 * uv.x, uv.y * 0.98 + 0.01);
    vCut = -1.0;
  }
  vD = d;
  float open = aOff.w;
  vec3 v = normalize(w - cameraPosition);
  // the sky from above, the ground's own light from below
  vec3 e = i2.rgb * (0.55 + 0.4 * n.y) * mix(0.25, 1.1, open);
  float nk = dot(n, keyDir);
  // (a crown shades itself: the far side has what comes through it)
  float side = leaf ? smoothstep(-0.75, 0.55, nk) : max(nk, 0.0);
  float through = leaf ? pow(max(dot(v, keyDir), 0.0), 5.0) * 0.8 * open : 0.0;
  e += keyCol * i2.w * (side * mix(0.4, 1.0, open) * 0.85 + through + (leaf ? 0.05 : 0.0));
  // the lamps at its foot
  float low = leaf ? pow(1.0 - clamp(aAt.y, 0.0, 1.0), 1.4) * (0.55 - 0.45 * n.y) : 0.75;
  e += dyLamp.x * uLevel * vec3(1.0, 0.72, 0.4) * i3.w * low;
  e += moment(w) * (leaf ? 0.6 : 0.8);
  vL = e;
  float tone = 0.86 + 0.28 * fract(aAt.w * 37.0 + i3.y);
  vT = leaf ? vec3(0.23, 0.27, 0.24) * tone * (0.92 + 0.16 * i3.z) : vec3(0.24);
  gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
}`,
    fragmentShader: FRAG,
  });
  m.userData.day = "none";
  return m;
};

/** Border plants: two pictures crossed, standing in the beds; the pergola's climbers the same way. */
const tuftMaterial = (u: Uniforms): THREE.ShaderMaterial => {
  const m = new THREE.ShaderMaterial({
    uniforms: u,
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
attribute vec4 i0; // foot, turn
attribute vec4 i1; // width, height, how far it is drawn, its own moment
attribute vec4 i2; // light, share of the key
attribute vec4 i3; // its cell: corner, size
uniform float uFar;
varying vec2 vUv; varying vec3 vL; varying vec3 vT; varying float vD; varying float vCut;
${LIT}
void main() {
  float a = i0.w + position.z * 1.5708;
  vec3 r = vec3(cos(a), 0.0, sin(a));
  float d = distance(cameraPosition, i0.xyz);
  float s = 1.0 - smoothstep(i1.z * 0.75, i1.z, d * uFar);
  vec3 w = i0.xyz + r * position.x * i1.x * s + vec3(0.0, position.y * i1.y * s, 0.0);
  w.xz += position.y * i1.y * 0.09 * vec2(sin(time * 1.7 + i1.w * 9.0 + i0.x), cos(time * 1.4 + i0.z));
  vUv = i3.xy + vec2(position.x + 0.5, 1.0 - position.y) * i3.zw;
  vD = d;
  vCut = mix(0.45, 0.25, smoothstep(10.0, 50.0, d));
  vL = i2.rgb * (0.55 + 0.5 * position.y) + keyCol * i2.w * (0.35 + 0.45 * position.y) * max(keyDir.y, 0.25) + moment(w) * 0.6;
  vT = vec3(0.3) * (0.9 + 0.2 * i1.w);
  gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
}`,
    fragmentShader: FRAG,
  });
  m.userData.day = "none";
  return m;
};
function crossed(): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  const p = [0, 1].flatMap((k) => [-0.5, 0, k, 0.5, 0, k, 0.5, 1, k, -0.5, 1, k]);
  g.setAttribute("position", new THREE.Float32BufferAttribute(p, 3));
  g.setIndex([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7]);
  return g;
}

interface Tuft {
  p: V3;
  w: number;
  h: number;
  reach: number;
  cell: V3 | [number, number, number, number];
}
const PLANT = { grass: 0, lavender: 1, flowers: 2, box: 3 } as const;
const plant = (k: keyof typeof PLANT): [number, number, number, number] => [
  0.752,
  PLANT[k] * 0.25 + 0.004,
  0.246,
  0.242,
];

/** The deck's height at z, near enough for a plant: level, then the top of its slope (battle.ts plazaDeck). */
const deckAt = (z: number): number => {
  const u = Math.min(1, (20 - z) / 12);
  return 3 + 2 * u * (0.6 * u + 0.4);
};

/** Plants in the beds, grass grown long at the lawns' edges against the walls, climbers over the pergola. */
function tufts(): Tuft[] {
  const R = rng(77),
    out: Tuft[] = [];
  const put = (x: number, y: number, z: number, k: keyof typeof PLANT, h: number) =>
    out.push({ p: [x, y, z], w: h * (1.7 + R() * 0.4), h, reach: k === "grass" ? 34 : 60, cell: plant(k) });
  // the beds under the walls: box at the back, lavender and flowers in runs before it
  for (const s of [-1, 1])
    for (const along of [0, 1])
      for (let u = -102; u <= 102; u += 1.15) {
        const w = u + (R() - 0.5) * 0.6;
        const back = R() < 0.4;
        const v = s * (back ? 104 : 103.1 + R() * 0.3);
        const [x, z] = along ? [w, v] : [v, w];
        if (bedAt(x, z) < 0.1) continue;
        const run = Math.sin(u * 0.21 + s * 2 + along) > 0;
        if (back) put(x, 0, z, "box", 0.75 + R() * 0.25);
        else put(x, 0, z, run ? "lavender" : "flowers", 0.5 + R() * 0.18);
      }
  // round the landmarks: along the lawn's side of each paved ring, and the armillary's own bed
  for (const s of [-1, 1]) {
    const rows: [number, number][] = [[PLAZA_POST.outer + 0.95, 46]];
    if (s > 0) rows.push([4.7, 26], [3.7, 18]);
    for (const [r, n] of rows)
      for (let i = 0; i < n; i++) {
        // (the two sides mirror each other)
        const a = ((i + 0.5) / n) * Math.PI * 2,
          x = s * (PLAZA_POST.x + Math.cos(a) * r),
          z = PLAZA_POST.z + Math.sin(a) * r;
        if (bedAt(x, z) < 0.22) continue;
        put(x, deckAt(z), z, i % 3 ? "lavender" : "flowers", 0.4 + R() * 0.1);
      }
  }
  // at the foot of the garden trees
  for (const t of PLAZA_TREES) {
    if (t.y || bedAt(t.x, t.z) < 0.5 || Math.max(Math.abs(t.x), Math.abs(t.z)) > 95) continue;
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + t.x;
      put(t.x + Math.cos(a) * 0.85, 0, t.z + Math.sin(a) * 0.85, i % 2 ? "flowers" : "lavender", 0.42 + R() * 0.12);
    }
  }
  // long grass where no wheel comes: along the beds, against the deck's sides
  for (let i = 0; i < 1400; i++) {
    const wall = R() < 0.6;
    const x = wall ? (R() < 0.5 ? 1 : -1) * (101 + R() * 1.5) : -62 + R() * 124,
      z = wall ? -103 + R() * 206 : (R() < 0.5 ? -1 : 1) * (40.8 + R() * 1.4);
    const [px, pz] = wall && R() < 0.5 ? [z, x] : [x, z];
    if (lawnAt(px, pz) < 0.4 || bedAt(px, pz) > 0 || !onGrass(px, 0, pz)) continue;
    put(px, 0, pz, "grass", 0.2 + R() * 0.16);
  }
  // climbers on the pergola's slats (battle.ts plazaDeck: z -35.5, the slats' tops at 10.86)
  for (const s of [-1, 1])
    for (let i = 0; i < 56; i++) {
      const k = i % 4,
        h = 1.0 + R() * 0.7;
      out.push({
        p: [s * (16.2 + R() * 23.6), 10.15 - 0.25 * R(), -35.5 + (R() - 0.5) * 8.6],
        w: h * 1.5,
        h,
        reach: 150,
        cell: [(k % 2) * 0.25 + 0.022, Math.floor(k / 2) * 0.5 + 0.045, 0.206, 0.41],
      });
    }
  return out;
}

const pv = new THREE.Matrix4(),
  frustum = new THREE.Frustum(),
  ball = new THREE.Sphere();

export class Trees {
  readonly root = new THREE.Group();
  readonly casters: THREE.Mesh[];
  private crowns: [Batch, Batch][];
  private low: Batch;
  private data = new Float32Array(PLAZA_TREES.length * STRIDE);
  private small: Tuft[];
  private smallData: Float32Array;
  private u: Uniforms;
  private lm: Lightmap | null = null;
  private hour = -1;
  private at = 0;
  private due = 0;
  private tmp = new THREE.Color();
  private fill: THREE.Color;

  /** `reach`: how far the small things are drawn and how full the crowns are, as a share of what HIGH has. */
  constructor(
    private arena: Arena,
    th: Theme,
    private reach = 1,
  ) {
    const deep = (c: string) => new THREE.Color(c).convertSRGBToLinear();
    this.fill = deep(th.fillColor).multiplyScalar(th.fill);
    const u: Uniforms = (this.u = {
      map: HORIZON.green,
      on: HORIZON.on,
      time: { value: 0 },
      uLevel: { value: 1 / th.exposure },
      uFar: { value: 1 },
      uKeep: { value: Math.min(1, 0.35 + 0.65 * reach) },
      keyCol: { value: new THREE.Color(0, 0, 0) },
      keyDir: { value: new THREE.Vector3(0, 1, 0) },
      fogCol: { value: deep(th.fog) },
      fogDensity: { value: th.fogDensity },
      dyLamp: DAY_U.dyLamp,
      uCar: MOMENT_U.uCar,
      uCarF: MOMENT_U.uCarF,
      uHead: MOMENT_U.uHead,
      uBoom: MOMENT_U.uBoom,
    });
    const shapes = [shape(11), shape(29)];
    const mat = treeMaterial(u);
    const n = PLAZA_TREES.length;
    this.crowns = shapes.map((s) => [
      new Batch(meshOf(s, CARDS, 8, 99), mat, n),
      new Batch(meshOf(s, FAR, 5, 1), mat, n),
    ]);
    PLAZA_TREES.forEach((t, i) => {
      const own = ((i * 7) % 16) / 16;
      this.data.set([t.x, t.y, t.z, yawOf(i), t.h, t.r, t.foot, t.trunk], i * STRIDE);
      this.data.set([0.05, 0.05, 0.05, 0, t.kind, own, ((i * 5) % 9) / 9, t.pot ? 0.22 : 0.32], i * STRIDE + 8);
    });
    this.small = tufts();
    this.smallData = new Float32Array(this.small.length * STRIDE);
    this.small.forEach((t, i) => {
      this.smallData.set([...t.p, (i * 2.4) % 3.14, t.w, t.h, t.reach * reach, ((i * 5) % 11) / 11], i * STRIDE);
      this.smallData.set([0.05, 0.05, 0.05, 0, ...t.cell], i * STRIDE + 8);
    });
    this.low = new Batch(crossed(), tuftMaterial(u), this.small.length);
    this.casters = casterMeshes(shapes);
    this.root.add(...this.crowns.flat().map((b) => b.mesh), this.low.mesh);
    this.root.matrixAutoUpdate = false;
    // (all of them, from afar, for the reflections: they are taken before any view is drawn)
    for (const b of this.crowns.flat()) b.begin(0);
    for (let i = 0; i < n; i++) this.crowns[i % 2][1].put(this.data, i);
    for (const b of this.crowns.flat()) b.end();
  }

  /** The light at the foot of number `i`: the light map's, the fill, whether the key gets to it. */
  private light(i: number, S: DayState | null): void {
    const n = PLAZA_TREES.length,
      big = i < n;
    const D = big ? this.data : this.smallData,
      o = (big ? i : i - n) * STRIDE + 8;
    let x: number, y: number, z: number, top: number;
    if (big) {
      const t = PLAZA_TREES[i],
        l = Math.hypot(t.x, t.z) || 1;
      // (beside its crown, on the side of the open ground: not under its own lamp)
      ((x = t.x - (t.x / l) * 5), (y = t.y + 0.2), (z = t.z - (t.z / l) * 5), (top = t.y + t.foot + 2));
    } else {
      const t = this.small[i - n];
      ((x = t.p[0]), (y = t.p[1] + 0.2), (z = t.p[2]), (top = y + 0.4));
    }
    const got = this.lm?.lightAt({ x, y, z }, this.tmp);
    const c = got ? got.multiplyScalar(this.lm!.exposure) : this.tmp.setRGB(0.05, 0.05, 0.05);
    c.add(S ? S.fill : this.fill);
    ((D[o] = c.r), (D[o + 1] = c.g), (D[o + 2] = c.b));
    const dir = S ? S.key.dir : ownKeys(this.arena.def)[0]?.dir;
    D[o + 3] = dir && !this.arena.world.raycast({ x, y: top, z }, dir, 260) ? 1 : 0;
  }

  /** Once a frame: the clock, the hour's key light, the light on a few of them. */
  update(time: number, lm: Lightmap | null, S: DayState | null): void {
    const n = PLAZA_TREES.length + this.small.length;
    this.u.time.value = time;
    const jump = !!S && Math.abs(S.hour - this.hour) > 0.12;
    if (S) this.hour = S.hour;
    if (lm !== this.lm || jump) ((this.lm = lm), (this.due = n), (this.at = 0));
    if (S) {
      (this.u.keyDir.value as THREE.Vector3).copy(S.key.dir);
      (this.u.keyCol.value as THREE.Color).copy(S.key.color).multiplyScalar(lm?.exposure ?? 1);
      (this.u.fogCol.value as THREE.Color).copy(S.fog);
      this.u.fogDensity.value = S.fogDensity;
      this.u.uLevel.value = 1 / Math.max(S.exposure * 2 ** -S.dim, 1e-3);
    }
    for (let k = this.due > 0 ? 160 : 5; k > 0; k--) {
      this.light(this.at, S);
      this.at = (this.at + 1) % n;
      this.due--;
    }
  }

  /** Before view i is drawn: what it shows, near and far. */
  beforeView(cam: THREE.PerspectiveCamera, i: number, h: number): void {
    cam.updateMatrixWorld();
    frustum.setFromProjectionMatrix(pv.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
    // (a quarter of the screen shows half as much of a leaf: it goes over to the far crown at half the distance)
    const small = 1.75 / (cam.projectionMatrix.elements[5] * Math.min(1.3, Math.max(0.45, h / 1080)));
    const far = (this.u.uFar.value = Math.min(1.7, small) / Math.max(0.5, this.reach));
    const e = cam.matrixWorld.elements;
    for (const b of this.crowns) (b[0].begin(i), b[1].begin(i));
    this.low.begin(i);
    const ex = e[12],
      ey = e[13],
      ez = e[14];
    for (let k = 0; k < PLAZA_TREES.length; k++) {
      const t = PLAZA_TREES[k];
      ball.center.set(t.x, t.y + t.h * 0.55, t.z);
      ball.radius = Math.max(t.h * 0.6, t.r * 1.5);
      if (!frustum.intersectsSphere(ball)) continue;
      const x = t.x - ex,
        y = t.y + t.foot - ey,
        z = t.z - ez,
        d = Math.sqrt(x * x + y * y + z * z) * far;
      this.crowns[k % 2][d < NEAR1 ? 0 : 1].put(this.data, k);
    }
    // (some thousands a view, most of them too far: squares, as Math.hypot costs more than all the rest here)
    const D = this.smallData,
      n = this.small.length;
    for (let k = 0; k < n; k++) {
      const o = k * STRIDE;
      const x = D[o] - ex,
        y = D[o + 1] - ey,
        z = D[o + 2] - ez,
        most = D[o + 6] / far;
      if (x * x + y * y + z * z > most * most) continue;
      ball.center.set(D[o], D[o + 1] + 0.5, D[o + 2]);
      ball.radius = 1.4;
      if (frustum.intersectsSphere(ball)) this.low.put(D, k);
    }
    for (const b of this.crowns) (b[0].end(), b[1].end());
    this.low.end();
  }
}
