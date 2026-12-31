// The Station's train, THE CHINOOK (docs/handoff/station.md): five battered coaches of the Meridian & Western, drawn where the sim
// says they are (src/sim/trains.ts). The picture asks for the moment it shows, so the train moves with it in slow motion and in
// replays: its doors, its lamps, the sparks off its brakes and the litter its wind throws up are all functions of the clock.
// Painted sides, nose and roof plant: public/textures/station_train.webp (tools/station_tex.py train); frames, bogies, wheels,
// bellows and gutters are built here. One draw a train, and three small ones for its light, its sparks and the litter.
import * as THREE from "three";
import ART from "../../data/stationtrain.json" with { type: "json" };
import type { World } from "../sim/world.ts";
import { runAt, trainsNear, type TrainAt, type TrainRun } from "../sim/trains.ts";
import { GLOW, glsl } from "./glow.ts";
import type { LightAt } from "./fx/wheels.ts";
import { MOMENT_U } from "./gfx/lit.ts";
import { loadImage } from "./images.ts";
import { noiseTexture } from "./noise.ts";

/** Coaches of a train, and the gap between two (m). */
const COACHES = 5,
  GAP = 0.9;
/** The body: its foot and shoulder (y), half its width there; how the roof goes on from the shoulder [half width, y]. */
const SILL = 0.02,
  SHOULDER = 2.2,
  ROOF: [number, number][] = [
    [1.6, SHOULDER],
    [1.55, 2.42],
    [1.4, 2.62],
    [1.12, 2.79],
    [0.7, 2.91],
    [0, 2.97],
  ];
/** In the painted side: where the shoulder is (v), the doors' middles and half width (share of the body's length), top, foot. */
const V_SHOULDER = (140 - 59) / 415,
  DOORS = [(517 - 46) / 2310, (1877 - 46) / 2310],
  DOOR_HALF = 88 / 2310,
  DOOR_V = [(173 - 59) / 415, (450 - 59) / 415];
const KIND = { art: 0, plain: 1, head: 2, tail: 3, nose: 4 } as const;

class Shape {
  pos: number[] = [];
  nor: number[] = [];
  uv: number[] = [];
  /** Colour (plain) or lens; and what kind of face it is. */
  col: number[] = [];
  kind: number[] = [];
  /** A quad a b c d (counterclockwise from outside); uvs by corner, or none. */
  quad(p: number[][], n: number[][] | number[], kind: number, col: number[], uv?: number[][]): void {
    for (const i of [0, 1, 2, 0, 2, 3]) {
      this.pos.push(...p[i]);
      this.nor.push(...((Array.isArray(n[0]) ? n[i] : n) as number[]));
      this.uv.push(...(uv ? uv[i] : [0, 0]));
      this.col.push(...col);
      this.kind.push(kind);
    }
  }
  box(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, col: number[]): void {
    const q = (a: number[], b: number[], c: number[], d: number[], n: number[]) =>
      this.quad([a, b, c, d], n, KIND.plain, col);
    q([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1]);
    q([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [0, 0, -1]);
    q([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [1, 0, 0]);
    q([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [-1, 0, 0]);
    q([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], [0, 1, 0]);
    q([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [0, -1, 0]);
  }
  /** A disc or a drum lying along x: from x0 to x1 about (y, z). */
  wheel(x0: number, x1: number, y: number, z: number, r: number, col: number[], face: number[], n = 14): void {
    const out = Math.abs(x1) > Math.abs(x0) ? x1 : x0,
      s = Math.sign(out);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2,
        b = ((i + 1) / n) * Math.PI * 2;
      const P = (x: number, t: number, k = 1) => [x, y + Math.sin(t) * r * k, z + Math.cos(t) * r * k];
      const N = (t: number) => [0, Math.sin(t), Math.cos(t)];
      this.quad([P(x0, a), P(x0, b), P(x1, b), P(x1, a)], [N(a), N(b), N(b), N(a)], KIND.plain, col);
      // tread, web and hub
      for (const [k0, k1, d, c] of [
        [1, 0.8, 0, face],
        [0.8, 0.3, 0.035, col],
        [0.3, 0, -0.03, face],
      ] as [number, number, number, number[]][])
        this.quad(
          [P(out - s * d, a, k0), P(out - s * d, b, k0), P(out - s * d, b, k1), P(out - s * d, a, k1)],
          [s, 0, 0],
          KIND.plain,
          c,
        );
    }
  }
}

const W = ART.w,
  H = ART.h;
const sideV = (variant: number, v: number): number => 1 - (variant * (ART.side + 4) + 1 + v * (ART.side - 2)) / H;

/** The train with its nose at the origin, looking along +z. */
function build(length: number): THREE.BufferGeometry {
  const S = new Shape();
  const len = length / COACHES;
  const IRON = [0.05, 0.046, 0.042],
    RUST = [0.105, 0.062, 0.04],
    STEEL = [0.3, 0.29, 0.27],
    RUBBER = [0.02, 0.02, 0.022],
    DARK = [0.028, 0.026, 0.025];
  for (let i = 0; i < COACHES; i++) {
    const z1 = -len * i - (i ? GAP / 2 : 0.5),
      z0 = -len * (i + 1) + (i < COACHES - 1 ? GAP / 2 : 0.5),
      L = z1 - z0,
      variant = [0, 1, 0, 1, 1][i];
    // the sides and the roof: one painted skin, its middle row the shoulder
    const prof: [number, number, number][] = [
      [1.52, SILL, 1],
      [1.6, 0.3, 1 - ((0.3 - SILL) / (SHOULDER - SILL)) * (1 - V_SHOULDER)],
    ];
    ROOF.forEach(([x, y], k) => prof.push([x, y, V_SHOULDER * (1 - k / (ROOF.length - 1))]));
    const nrm = prof.map((_, k) => {
      const a = prof[Math.max(0, k - 1)],
        b = prof[Math.min(prof.length - 1, k + 1)],
        l = Math.hypot(b[0] - a[0], b[1] - a[1]);
      return [(b[1] - a[1]) / l, -(b[0] - a[0]) / l];
    });
    nrm[1] = nrm[2] = [1, 0.04];
    for (const s of [-1, 1])
      for (let k = 0; k < prof.length - 1; k++) {
        const [a, b] = [prof[k], prof[k + 1]],
          [na, nb] = [nrm[k], nrm[k + 1]];
        // (read from left to right on either side; cut in lengths, so that the light along the platform is taken often)
        const pieces = 8;
        for (let q = 0; q < pieces; q++) {
          const f0 = q / pieces,
            f1 = (q + 1) / pieces;
          const zz = (f: number) => (s > 0 ? z1 - L * f : z0 + L * f);
          const P = (r: [number, number, number], f: number) => [r[0] * s, r[1], zz(f)];
          const U = (r: [number, number, number], f: number) => [(1 + f * (W - 2)) / W, sideV(variant, r[2])];
          S.quad(
            [P(a, f0), P(a, f1), P(b, f1), P(b, f0)],
            [
              [na[0] * s, na[1], 0],
              [na[0] * s, na[1], 0],
              [nb[0] * s, nb[1], 0],
              [nb[0] * s, nb[1], 0],
            ],
            KIND.art,
            [s, i, L],
            [U(a, f0), U(a, f1), U(b, f1), U(b, f0)],
          );
        }
      }
    // a coach's ends: a plain bulkhead, the bellows to the next one
    for (const [z, n] of [
      [z1, 1],
      [z0, -1],
    ]) {
      if ((i === 0 && n > 0) || (i === COACHES - 1 && n < 0)) continue;
      for (let k = 0; k < prof.length - 1; k++) {
        const [a, b] = [prof[k], prof[k + 1]];
        const p = [
          [-a[0], a[1], z],
          [a[0], a[1], z],
          [b[0], b[1], z],
          [-b[0], b[1], z],
        ];
        S.quad(n > 0 ? p : [p[1], p[0], p[3], p[2]], [0, 0, n], KIND.plain, [0.12, 0.115, 0.11]);
      }
    }
    if (i < COACHES - 1) {
      for (let k = 0; k < 4; k++)
        S.box(
          -0.86 - 0.06 * (k % 2),
          0.86 + 0.06 * (k % 2),
          0.05,
          2.45 + 0.05 * (k % 2),
          z0 - (GAP * (k + 1)) / 4,
          z0 - (GAP * k) / 4,
          RUBBER,
        );
      S.box(-0.2, 0.2, -0.42, -0.14, z0 - GAP, z0, IRON);
    }
    // the frame under it: a sole bar, tanks and cases between the bogies, steps under the doors, gutters over them
    S.box(-1.5, 1.5, -0.16, 0.03, z0 + 0.1, z1 - 0.1, IRON);
    for (const [f, w, h, c] of [
      [0.36, 2.2, 0.5, IRON],
      [0.47, 1.4, 0.62, RUST],
      [0.57, 1.9, 0.46, DARK],
      [0.65, 0.9, 0.6, IRON],
    ] as [number, number, number, number[]][]) {
      const zc = z1 - L * f;
      S.box(-1.42, 1.42, -0.16 - h, -0.16, zc - w / 2, zc + w / 2, c);
      for (const s of [-1, 1])
        S.box(s > 0 ? 1.42 : -1.45, s > 0 ? 1.45 : -1.42, -0.1 - h * 0.8, -0.22, zc - w * 0.42, zc + w * 0.42, DARK);
    }
    for (const s of [-1, 1])
      for (const d of DOORS) {
        const zc = s > 0 ? z1 - L * d : z0 + L * d;
        S.box(
          Math.min(s * 1.5, s * 1.63),
          Math.max(s * 1.5, s * 1.63),
          -0.02,
          0.06,
          zc - 0.95,
          zc + 0.95,
          [0.42, 0.3, 0.04],
        );
        S.box(
          Math.min(s * 1.55, s * 1.66),
          Math.max(s * 1.55, s * 1.66),
          2.2,
          2.26,
          zc - 1.05,
          zc + 1.05,
          [0.2, 0.2, 0.19],
        );
      }
    // two bogies: side frames, axle boxes, springs, four wheels each
    for (const f of [0.14, 0.86]) {
      const zc = z1 - L * f;
      for (const s of [-1, 1]) {
        const x = (a: number, b: number): [number, number] => (s > 0 ? [a, b] : [-b, -a]);
        S.box(...x(1.12, 1.28), -0.56, -0.34, zc - 1.65, zc + 1.65, RUST);
        S.box(...x(1.1, 1.3), -0.7, -0.24, zc - 0.32, zc + 0.32, IRON);
        for (const a of [-1.15, 1.15]) {
          S.box(...x(1.1, 1.34), -0.62, -0.3, zc + a - 0.2, zc + a + 0.2, IRON);
          S.box(...x(1.16, 1.36), -0.52, -0.4, zc + a - 0.1, zc + a + 0.1, [0.3, 0.2, 0.03]);
          S.wheel(s * 0.68, s * 0.82, -0.45, zc + a, 0.42, RUST, STEEL);
        }
        for (const a of [-0.55, 0.55]) S.wheel(s * 1.14, s * 1.25, -0.32, zc + a, 0.12, DARK, IRON, 8);
        // the brake's blocks and the shoe on the live rail
        S.box(...x(1.3, 1.62), -0.74, -0.68, zc - 0.22, zc + 0.22, [0.2, 0.13, 0.08]);
      }
    }
    // the roof: the plant, two vents, a run of conduit
    {
      const zc = (z0 + z1) / 2,
        [px, pw, ph] = ART.plant,
        y0 = 2.86,
        y1 = 3.24,
        hw = 0.95,
        hl = 1.9;
      const u0 = px / W,
        u1 = (px + pw) / W,
        v0 = 1 - (ART.side * 2 + 8) / H,
        v1 = 1 - (ART.side * 2 + 8 + ph) / H;
      const T = [
        [u0, v1],
        [u1, v1],
        [u1, v0],
        [u0, v0],
      ];
      for (const s of [-1, 1])
        S.quad([[s * hw, y0 - 0.1, zc + s * hl], [s * hw, y0 - 0.1, zc - s * hl], [s * (hw - 0.12), y1, zc - s * hl], [s * (hw - 0.12), y1, zc + s * hl]], [s * 0.95, 0.3, 0], KIND.nose, [0, 0, 0], T); // prettier-ignore
      S.quad([[-hw + 0.12, y1, zc + hl], [hw - 0.12, y1, zc + hl], [hw - 0.12, y1, zc - hl], [-hw + 0.12, y1, zc - hl]], [0, 1, 0], KIND.plain, [0.26, 0.25, 0.24]); // prettier-ignore
      for (const n of [-1, 1])
        S.quad([[-n * hw, y0 - 0.1, zc + n * (hl + 0.6)], [n * hw, y0 - 0.1, zc + n * (hl + 0.6)], [n * (hw - 0.12), y1, zc + n * hl], [-n * (hw - 0.12), y1, zc + n * hl]], [0, 0.8, n * 0.6], KIND.plain, [0.24, 0.23, 0.22]); // prettier-ignore
      for (const f of [0.2, 0.8]) S.box(-0.42, 0.42, 2.9, 3.05, z1 - L * f - 0.5, z1 - L * f + 0.5, [0.2, 0.19, 0.18]);
      for (const x of [-0.62, 0.62]) S.box(x - 0.03, x + 0.03, 2.9, 2.97, z0 + 0.4, z1 - 0.4, IRON);
    }
  }
  // ── the two ends: a grid over the painted nose, bent back toward its sides and its brow ──
  const nose = (z: number, n: 1 | -1): void => {
    const [nw, nh] = ART.nose,
      top = ART.side * 2 + 8;
    const wide = (y: number): number => {
      if (y < 0.05) return 1.56;
      if (y <= SHOULDER) return 1.6;
      for (let k = 0; k < ROOF.length - 1; k++) {
        const [a, b] = [ROOF[k], ROOF[k + 1]];
        if (y <= b[1]) return a[0] + ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]);
      }
      return 0.02;
    };
    const ys = [-0.85, -0.5, -0.16, 0.05, 0.7, 1.4, SHOULDER, ...ROOF.slice(1).map((r) => r[1])];
    const N = 8;
    const P = (y: number, k: number): number[] => {
      const x = (k / N) * 2 - 1,
        w = wide(y) * x;
      const back =
        0.42 * Math.abs(w / 1.6) ** 2.6 +
        0.55 * Math.max(0, (y - 1.75) / 1.2) ** 2 -
        (y < -0.1 ? 0.16 * (1 - Math.abs(x)) : 0);
      return [w * n, y, z + n * (0.5 - back)];
    };
    const T = (p: number[]): number[] => {
      const u = (p[0] * n + 1.6) / 3.2;
      const v = p[1] > 0 ? (1 - p[1] / 2.97) * (500 / 670) : (500 + (170 * -p[1]) / 0.85) / 670;
      return [(1.5 + u * (nw - 3)) / W, 1 - (top + 1.5 + Math.min(1, Math.max(0, v)) * (nh - 3)) / H];
    };
    for (let i = 0; i < ys.length - 1; i++)
      for (let k = 0; k < N; k++) {
        const p = [P(ys[i], k), P(ys[i], k + 1), P(ys[i + 1], k + 1), P(ys[i + 1], k)];
        const e = (a: number[], b: number[]) => a.map((v, q) => v - b[q]);
        const A = e(p[1], p[0]),
          B = e(p[3], p[0]);
        const c = [A[1] * B[2] - A[2] * B[1], A[2] * B[0] - A[0] * B[2], A[0] * B[1] - A[1] * B[0]],
          l = Math.hypot(...c) || 1;
        S.quad(p, c.map((v) => v / l), KIND.nose, [0, 0, 0], p.map(T)); // prettier-ignore
      }
    // rim and glass of the three lamps, the two red ones; the coupler, the plough's edge
    const disc = (x: number, y: number, r: number, kind: number, col: number[], out = 0.03) => {
      const m = P(y, ((x / wide(y) + 1) / 2) * N),
        q = 14;
      for (let i = 0; i < q; i++) {
        const a = (i / q) * Math.PI * 2,
          b = ((i + 1) / q) * Math.PI * 2;
        const at = (t: number, k: number, d: number) => [
          m[0] + n * Math.cos(t) * r * k,
          m[1] + Math.sin(t) * r * k,
          m[2] + n * (out + d),
        ];
        const uvOf = (t: number, k: number) => [Math.cos(t) * k, Math.sin(t) * k];
        S.quad([at(a, 0, 0.05), at(a, 1, 0), at(b, 1, 0), at(b, 0, 0.05)], [0, 0, n], kind, col, [
          uvOf(a, 0),
          uvOf(a, 1),
          uvOf(b, 1),
          uvOf(b, 0),
        ]);
        S.quad(
          [at(a, 1.0, -0.12), at(b, 1.0, -0.12), at(b, 1.18, 0.02), at(a, 1.18, 0.02)].reverse(),
          [0, 0, n],
          KIND.plain,
          STEEL,
        );
        S.quad(
          [at(a, 1.0, 0.02), at(a, 1.18, 0.02), at(b, 1.18, 0.02), at(b, 1.0, 0.02)],
          [0, 0, n],
          KIND.plain,
          STEEL,
        );
      }
    };
    for (const [x, y, r] of LAMPS) disc(x, y, r, KIND.head, [n, 0, 0]);
    for (const [x, y, r] of REDS) disc(x, y, r, KIND.tail, [n, 0, 0], 0.02);
    S.box(-0.16, 0.16, -0.4, -0.12, Math.min(z + n * 0.4, z + n * 0.86), Math.max(z + n * 0.4, z + n * 0.86), IRON);
  };
  nose(-0.5, 1);
  nose(-length + 0.5, -1);

  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(S.pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(S.nor, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(S.uv, 2));
  g.setAttribute("aCol", new THREE.Float32BufferAttribute(S.col, 3));
  g.setAttribute("aKind", new THREE.Float32BufferAttribute(S.kind, 1));
  g.computeBoundingSphere();
  return g;
}
/** The nose's lamps [x, y, radius]: two low, one over the blind; the red ones. */
const LAMPS: [number, number, number][] = [
    [-1.06, 0.66, 0.2],
    [1.06, 0.66, 0.2],
    [0, 2.72, 0.21],
  ],
  REDS: [number, number, number][] = [
    [-1.2, 2.42, 0.09],
    [1.2, 2.42, 0.09],
  ];

/** Papers, tickets, wrappers, leaves: one sheet each, by its seed; lit by a platform's row of light. */
export function sheets(
  seeds: number[],
  light: THREE.Texture | null,
  reach: number,
): [THREE.BufferGeometry, THREE.ShaderMaterial] {
  const g = new THREE.PlaneGeometry(0.34, 0.25).rotateX(-Math.PI / 2);
  g.setAttribute("aWhat", new THREE.InstancedBufferAttribute(new Float32Array(seeds), 1));
  const m = new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: { tLight: { value: light }, reach: { value: reach } },
    vertexShader: /* glsl */ `
      attribute float aWhat; uniform sampler2D tLight; uniform float reach;
      varying vec2 vUv; flat varying float vS; varying vec3 vL;
      void main() {
        vUv = uv; vS = aWhat;
        vec4 w = modelMatrix * instanceMatrix * vec4(position, 1.0);
        int i = int(clamp((w.z + reach) / (2.0 * reach), 0.0, 1.0) * ${(LUT - 1).toFixed(1)});
        vL = texelFetch(tLight, ivec2(i, w.x > 0.0 ? 1 : 2), 0).rgb;
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */ `
      varying vec2 vUv; flat varying float vS; varying vec3 vL;
      float h2(vec2 p) { return fract(sin(dot(p, vec2(12.98, 78.23))) * 43758.5); }
      void main() {
        float k = fract(vS * 17.0); vec2 u = vUv;
        vec3 c;
        // torn and creased: no edge of any of them is straight
        float torn = 0.03 + 0.05 * h2(floor(u.yx * 9.0) + vS * 90.0);
        if (min(min(u.x, 1.0 - u.x), min(u.y, 1.0 - u.y)) < torn) discard;
        if (k < 0.5) {
          // a page of the paper: a headline, a picture, columns
          float col = fract(u.x * 4.0), row = fract(u.y * 26.0);
          float ink = step(0.1, col) * step(col, 0.9) * step(0.45, row) * step(0.25, h2(vec2(floor(u.x * 44.0), floor(u.y * 26.0)) + vS));
          if (u.y > 0.8) ink = step(0.06, u.x) * step(u.x, 0.94) * step(0.84, u.y) * step(u.y, 0.93) * step(0.3, fract(u.x * 13.0));
          else if (u.x < 0.48 && u.y > 0.46) ink = 0.35 + 0.4 * h2(floor(u * 14.0) + vS);
          c = mix(vec3(0.52, 0.49, 0.4), vec3(0.07), ink * 0.75);
        } else if (k < 0.72) {
          // a ticket: a coloured stub, a punched hole
          if (abs(u.y - 0.5) > 0.27 || length((u - vec2(0.76, 0.5)) * vec2(1.36, 1.0)) < 0.05) discard;
          c = u.x > 0.62 ? vec3(0.42, 0.09, 0.06) : mix(vec3(0.55, 0.47, 0.3), vec3(0.08), step(0.6, fract(u.y * 11.0)) * step(0.2, h2(floor(u * vec2(24.0, 11.0)))));
        } else if (k < 0.88) {
          // a sweet wrapper
          if (abs(u.y - 0.5) > 0.2 + 0.1 * abs(u.x - 0.5)) discard;
          c = mix(vec3(0.4, 0.03, 0.03), vec3(0.6, 0.58, 0.5), step(0.35, abs(u.x - 0.5)) + step(abs(u.y - 0.5), 0.05));
        } else {
          // a leaf that blew in
          vec2 q = u - 0.5; if (abs(q.y) > 0.34 * (0.25 - q.x * q.x) * 4.0 * (0.8 + 0.2 * sin(u.x * 40.0))) discard;
          c = mix(vec3(0.3, 0.16, 0.04), vec3(0.16, 0.08, 0.02), step(abs(q.y), 0.02));
        }
        float crease = 0.82 + 0.36 * h2(floor(u * vec2(3.0, 2.0)) + vS * 7.0);
        gl_FragColor = vec4(c * crease * (vL + 0.02), 1.0);
      }`,
  });
  return [g, m];
}

/** Points along a platform's edge where its light is taken. */
const LUT = 40;
interface Unit {
  mesh: THREE.Mesh;
  glow: THREE.Mesh;
  spill: THREE.Mesh;
  sparks: THREE.Mesh;
  u: Record<string, THREE.IUniform>;
}

export class TrainView {
  readonly root = new THREE.Group();
  private units: Unit[] = [];
  private litter: THREE.InstancedMesh | null = null;
  private papers: { z: number; x: number; y: number; seed: number; track: number }[] = [];
  private lut: THREE.DataTexture;
  private lutAt = 0;
  private c = new THREE.Color();
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private e = new THREE.Euler();
  private p = new THREE.Vector3();
  private s = new THREE.Vector3();

  constructor(
    private readonly world: World,
    fogDensity = 0.0014,
    private readonly lightAt?: LightAt,
    lite = false,
  ) {
    const D = world.spec.arena.trains!;
    const geo = build(D.length);
    this.lut = new THREE.DataTexture(
      new Float32Array(LUT * 4 * 4).fill(0.25),
      LUT,
      4,
      THREE.RGBAFormat,
      THREE.FloatType,
    );
    this.lut.minFilter = this.lut.magFilter = THREE.NearestFilter;
    this.lut.needsUpdate = true;
    const map = { value: null as THREE.Texture | null },
      on = { value: 0 };
    void loadImage("textures/station_train.webp", { srgb: true, flipY: true, aniso: 8, arena: true })
      .then((t) => ((map.value = t), (on.value = 1)))
      .catch(() => undefined);
    D.tracks.forEach((T, k) => {
      const u: Unit["u"] = {
        map,
        mapOn: on,
        tNoise: { value: noiseTexture() },
        tLight: { value: this.lut },
        row: { value: k * 2 },
        doors: { value: 0 },
        // which side the platforms are on is both: the doors open on either
        speed: { value: 0 },
        dir: { value: T.dir },
        time: { value: 0 },
        brake: { value: 0 },
        fogDensity: { value: fogDensity },
        reach: { value: D.tracks[0].z },
        len: { value: D.length },
        ...MOMENT_U,
      };
      const add = (g: THREE.BufferGeometry, m: THREE.ShaderMaterial, order = 0) => {
        m.userData.day = "none";
        const o = new THREE.Mesh(g, m);
        o.renderOrder = order;
        o.userData.day = "none";
        if (order) o.userData.air = true;
        o.frustumCulled = !order;
        this.root.add(o);
        return o;
      };
      const mesh = add(geo, new THREE.ShaderMaterial({ uniforms: u, vertexShader: VERT, fragmentShader: FRAG }));
      const additive = {
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
      };
      const glow = add(
        halos(D.length),
        new THREE.ShaderMaterial({ uniforms: u, ...additive, vertexShader: GLOW_VERT, fragmentShader: GLOW_FRAG }),
        6,
      );
      const spill = add(
        floors(D.length, D.y0),
        new THREE.ShaderMaterial({
          uniforms: u,
          ...additive,
          polygonOffset: true,
          polygonOffsetFactor: -3,
          polygonOffsetUnits: -3,
          vertexShader: SPILL_VERT,
          fragmentShader: SPILL_FRAG,
        }),
        3,
      );
      const sparks = add(
        brakes(D.length, lite ? 40 : 130),
        new THREE.ShaderMaterial({ uniforms: u, ...additive, vertexShader: SPARK_VERT, fragmentShader: SPARK_FRAG }),
        6,
      );
      this.units.push({ mesh, glow, spill, sparks, u });
    });
    if (!lite) this.makeLitter();
  }

  /** Papers, cups and leaves on the platforms' edges, that the wind of a train takes. */
  private makeLitter(): void {
    const D = this.world.spec.arena.trains!;
    let s = 91;
    const R = () => (s = (Math.imul(s, 1103515245) + 12345) >>> 0) / 4294967296;
    D.tracks.forEach((T, track) => {
      for (let i = 0; i < 46; i++) {
        const side = i % 2 ? 1 : -1;
        this.papers.push({
          z: (R() * 2 - 1) * (T.z - 3),
          x: T.x + side * (T.half + 0.6 + R() * 2.6),
          y: 0.02,
          seed: R(),
          track,
        });
      }
    });
    const [g, m] = sheets(
      this.papers.map((q) => q.seed),
      this.lut,
      D.tracks[0].z,
    );
    m.userData.day = "none";
    const o = new THREE.InstancedMesh(g, m, this.papers.length);
    o.frustumCulled = false;
    o.userData.day = "none";
    this.litter = o;
    this.root.add(o);
    const T0 = Math.abs(D.tracks[0].x);
    // and what lies where no wind gets at it: along the walls, round the columns, in the corners
    const lie: [number, number][] = [];
    const at = (x: number, z: number, n: number, sx: number, sz: number) => {
      for (let i = 0; i < n; i++) lie.push([x + (R() + R() - 1) * sx, z + (R() + R() - 1) * sz]);
    };
    for (const [x, z0, z1, s] of [
      [69.4, -74, -8, -1],
      [69.4, 32, 74, -1],
      [-73.4, -74, -40, 1],
      [-65.4, 34, 74, 1],
    ])
      for (let z = z0; z < z1; z += 1 + R() * 4) at(x + s * R() * 0.6, z, 1 + Math.floor(R() * R() * 9), 0.6, 1.4);
    for (const z of [-74.4, 74.4])
      for (let x = -64; x < 65; x += 1.4 + R() * 4)
        if (Math.abs(Math.abs(x) - T0) > 5)
          at(x, z - Math.sign(z) * R() * 0.5, 1 + Math.floor(R() * R() * 8), 1.3, 0.5);
    for (const [x, z] of [
      [26, 23],
      [26, 34.6],
      [10, 23],
      [10, 34.6],
      [7, 56],
      [-7, 56],
    ] as [number, number][])
      // prettier-ignore
      for (const s of [-1, 1]) at(x * s, z * s, 9, 1.5, 1.5);
    for (const s of [-1, 1]) (at(0, s * 50, 26, 5, 3.4), at(0, 0, 14, 6, 6), at(s * 18, s * -26, 22, 7, 2.4));
    const [dg, dm] = sheets(
      lie.map(() => R()),
      this.lut,
      D.tracks[0].z,
    );
    dm.userData.day = "none";
    const dr = new THREE.InstancedMesh(dg, dm, lie.length);
    lie.forEach(([x, z], i) => {
      const k = 0.6 + R() * 0.7;
      this.m.compose(
        this.p.set(x, 0.012 + R() * 0.02, z),
        this.q.setFromEuler(this.e.set((R() - 0.5) * 0.25, R() * 6.28, (R() - 0.5) * 0.25)),
        this.s.set(k, 1, k),
      );
      dr.setMatrixAt(i, this.m);
    });
    dr.frustumCulled = false;
    dr.userData.day = "none";
    this.root.add(dr);
  }

  private blow(time: number): void {
    const o = this.litter;
    if (!o) return;
    const D = this.world.spec.arena.trains!,
      T = this.world.spec.tuning.train;
    // (the last two trains a track: where their wind left each piece)
    const runs = trainsNear(D, T, this.world.spec.seed, Math.max(0, time - 60), 60).filter((r) => r.in < time);
    const last: (TrainRun | undefined)[] = D.tracks.map((_, k) => runs.filter((r) => r.track === k).pop());
    this.papers.forEach((p, i) => {
      const S = D.tracks[p.track],
        r = last[p.track],
        k = p.seed * 6.283;
      let { x, y, z } = p;
      let a = k,
        b = 0,
        c = 0;
      if (r) {
        // when the nose comes by, near enough: on the way in at line speed, past the stop with what it has when it leaves
        const at = p.z * S.dir;
        const v = r.express ? T.expressSpeed : T.speed;
        const brake = r.express ? 0 : Math.max(0, at - (S.stop - (T.speed * T.speed) / (2 * T.brake)));
        const t0 =
          r.in +
          (at + S.z - brake) / v +
          (brake ? T.speed / T.brake - Math.sqrt(Math.max(0, (T.speed / T.brake) ** 2 - (2 * brake) / T.brake)) : 0);
        const t = time - t0;
        if (t > 0 && at < S.stop + (r.express ? 999 : 0)) {
          const force = (r.express ? 1.5 : 1 - 0.7 * Math.min(1, brake / 60)) * (0.6 + 0.8 * ((p.seed * 13.7) % 1));
          const life = 1.6 + 1.5 * ((p.seed * 7.3) % 1),
            f = Math.min(1, t / life),
            go = 1 - (1 - f) ** 2;
          z += S.dir * go * 8.5 * force;
          x += Math.sign(p.x - S.x) * go * 1.7 * force + Math.sin(t * 5 + k) * 0.3 * (1 - f) * f * 4;
          y += Math.sin(Math.PI * f) * (0.7 + 1.5 * ((p.seed * 3.1) % 1)) * force * (1 - 0.3 * Math.sin(t * 9 + k));
          const spin = (1 - f) * 9 + 3 * go;
          a += go * 7;
          b = Math.sin(t * spin + k) * 1.4 * (1 - f);
          c = Math.cos(t * spin * 0.8 + k) * 1.4 * (1 - f);
          // (and back to where it lay, piece by piece, long after)
          const home = Math.min(1, Math.max(0, (t - 14 - p.seed * 10) / 0.4));
          if (home >= 1) ({ x, y, z } = p);
        }
      }
      const lie = 1 - 0.45 * ((p.seed * 5.3) % 1);
      this.m.compose(
        this.p.set(x, y, Math.max(-88, Math.min(88, z))),
        this.q.setFromEuler(this.e.set(b, a, c)),
        this.s.set(lie, 1, lie),
      );
      o.setMatrixAt(i, this.m);
    });
    o.instanceMatrix.needsUpdate = true;
  }

  /** The platforms' own light along the tracks, a few places a frame. */
  private takeLight(): void {
    if (!this.lightAt) return;
    const D = this.world.spec.arena.trains!,
      a = this.lut.image.data as Float32Array;
    for (let n = 0; n < 6; n++) {
      const i = this.lutAt++ % (LUT * 4),
        row = Math.floor(i / LUT),
        T = D.tracks[row >> 1],
        side = row & 1 ? 1 : -1;
      const z = ((i % LUT) / (LUT - 1)) * 2 * T.z - T.z;
      this.lightAt(T.x + side * (T.half + 1.2), 0, z * 0.985, this.c);
      const k = this.lutAt > LUT * 4 ? 0.5 : 1;
      a[i * 4] += (this.c.r - a[i * 4]) * k;
      a[i * 4 + 1] += (this.c.g - a[i * 4 + 1]) * k;
      a[i * 4 + 2] += (this.c.b - a[i * 4 + 2]) * k;
    }
    this.lut.needsUpdate = true;
  }

  update(time = this.world.time): void {
    const D = this.world.spec.arena.trains!,
      T = this.world.spec.tuning.train;
    const now: (TrainAt | null)[] = D.tracks.map(() => null);
    for (const r of trainsNear(D, T, this.world.spec.seed, time, 2.5)) now[r.track] ??= runAt(D, T, r, time);
    this.takeLight();
    this.units.forEach((q, k) => {
      const a = now[k],
        S = D.tracks[k];
      for (const o of [q.mesh, q.glow, q.spill, q.sparks]) {
        o.visible = !!a;
        if (!a) continue;
        o.position.set(S.x, 0, a.s * S.dir);
        o.rotation.y = S.dir > 0 ? 0 : Math.PI;
      }
      if (!a) return;
      q.u.doors.value = a.doors * a.doors * (3 - 2 * a.doors);
      q.u.speed.value = a.v;
      q.u.time.value = time % 1000;
      const braking = a.state === "arriving" && a.v < T.speed - 0.1 && a.v > 0.4;
      q.u.brake.value = braking
        ? 1
        : a.state === "through"
          ? 0.3
          : a.state === "leaving" && time - a.run.go < 1.2
            ? 0.4
            : 0;
      q.sparks.visible = q.u.brake.value > 0;
    });
    this.blow(time);
  }
}

const COMMON = /* glsl */ `
uniform float fogDensity; uniform float time;
float h1(float x) { return fract(sin(x * 127.1) * 43758.5453); }`;
const VERT = /* glsl */ `
attribute vec3 aCol; attribute float aKind;
varying vec2 vUv; flat varying vec3 vC; flat varying float vK; varying vec3 vN; varying vec3 vW; varying vec3 vL;
void main() {
  vUv = uv; vC = aCol; vK = aKind; vL = position;
  vN = mat3(modelMatrix) * normal;
  vec4 w = modelMatrix * vec4(position, 1.0);
  vW = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;
const FRAG = /* glsl */ `
uniform sampler2D map; uniform float mapOn; uniform sampler2D tNoise; uniform sampler2D tLight; uniform float row; uniform float doors;
uniform float reach; uniform float dir; uniform float speed;
uniform vec4 uCar[4]; uniform vec4 uCarF[4]; uniform vec3 uCarC[4]; uniform vec3 uHead; uniform vec4 uBoom[4];
varying vec2 vUv; flat varying vec3 vC; flat varying float vK; varying vec3 vN; varying vec3 vW; varying vec3 vL;
${COMMON}
vec3 along(float side) {
  float z = clamp((vW.z + reach) / (2.0 * reach), 0.0, 1.0) * ${(LUT - 1).toFixed(1)};
  int i = int(z), r = int(row + side + 0.5);
  return mix(texelFetch(tLight, ivec2(i, r), 0).rgb, texelFetch(tLight, ivec2(min(i + 1, ${LUT - 1}), r), 0).rgb, fract(z));
}
void main() {
  vec3 n = normalize(vN), v = normalize(cameraPosition - vW);
  int k = int(vK + 0.5);
  vec3 alb = vC, emit = vec3(0.0);
  float gloss = 0.12;
  if (k == ${KIND.art}) {
    vec2 uv = vUv;
    float side = vC.x, f = uv.x, v0 = (1.0 - uv.y) * ${H.toFixed(1)} - 1.0;
    v0 = mod(v0, ${(ART.side + 4).toFixed(1)}) / ${(ART.side - 2).toFixed(1)};
    vec2 gx = dFdx(vUv), gy = dFdy(vUv);
    // the doors: two leaves that slide away into the flank, the vestibule behind them
    float d1 = f - ${DOORS[0].toFixed(5)}, d2 = f - ${DOORS[1].toFixed(5)}, d = abs(d1) < abs(d2) ? d1 : d2;
    bool in_ = abs(d) < ${DOOR_HALF.toFixed(5)} && v0 > ${DOOR_V[0].toFixed(4)} && v0 < ${DOOR_V[1].toFixed(4)};
    float gap = doors * ${(DOOR_HALF * 0.94).toFixed(5)};
    if (in_ && abs(d) < gap) {
      vec2 q = vec2(d / ${DOOR_HALF.toFixed(5)}, (v0 - ${DOOR_V[0].toFixed(4)}) / ${(DOOR_V[1] - DOOR_V[0]).toFixed(4)});
      // (a box 2.6 m deep behind the opening, 1.6 wide, 1.9 high, seen from where the eye is)
      vec3 e = -v;
      vec3 rd = vec3(e.z / 0.8, -e.y / 0.95, max(abs(e.x), 0.05) / 2.6);
      vec2 p = vec2(q.x, q.y * 2.0 - 1.0);
      rd.x *= vC.x * dir > 0.0 ? -1.0 : 1.0;
      vec2 t = (sign(rd.xy) - p) / (rd.xy + sign(rd.xy) * 1e-4);
      float tt = min(min(t.x, t.y), 1.0 / rd.z);
      vec3 h = vec3(p, 0.0) + rd * tt;
      // the far doors with their dark windows, ribbed sides with a rail, a worn floor, a strip of light overhead
      vec3 room;
      float glass = step(0.12, abs(h.x)) * step(abs(h.x), 0.72) * step(-0.62, h.y) * step(h.y, 0.1);
      if (h.z > 0.985) room = mix(vec3(0.34, 0.33, 0.3), vec3(0.03, 0.035, 0.04), glass) * (0.6 + 0.4 * smoothstep(0.0, 0.05, abs(h.x)));
      else if (h.y > 0.99) room = vec3(0.13, 0.11, 0.09) * (0.75 + 0.25 * step(0.5, fract(h.x * 6.0)));
      else if (h.y < -0.99) room = mix(vec3(0.4, 0.36, 0.28), vec3(3.2, 2.8, 2.1), step(abs(h.x), 0.22));
      else room = mix(vec3(0.42, 0.37, 0.28) * (0.78 + 0.22 * step(0.08, fract(h.z * 7.0))), vec3(0.32, 0.05, 0.04), step(0.05, h.y) * step(h.y, 0.85) * step(0.35, h.z));
      // (dark in its corners and near the door, a stain here and there)
      room *= (0.45 + 0.35 * (1.0 - h.y)) * (0.45 + 0.55 * smoothstep(0.0, 0.3, h.z)) * (0.8 + 0.4 * texture2D(tNoise, h.xy * 0.3 + h.z).g);
      float pole = smoothstep(0.045, 0.03, abs(p.x + rd.x * 0.3));
      room = mix(room, vec3(0.95, 0.72, 0.28), pole);
      emit = room * (0.9 - 0.3 * clamp(h.z, 0.0, 1.0)) * ${glsl(0.62)};
      alb = vec3(0.02);
    } else {
      if (in_) uv.x -= sign(d) * gap;
      vec4 t = textureGrad(map, uv, gx, gy);
      alb = mix(vec3(0.2), t.rgb, mapOn) * 0.9;
      // every coach has had its own years: dirt from the roof, brake dust from below
      vec4 nz = texture2D(tNoise, vec2(vL.z / 13.0 + side * 0.4, vL.y / 17.0)), n2 = texture2D(tNoise, vec2(vL.z / 2.1, vL.y / 23.0));
      float low = smoothstep(1.1, 0.0, vL.y);
      alb *= 0.72 + 0.4 * nz.g + 0.1 * h1(vC.y);
      alb = mix(alb, vec3(0.05, 0.036, 0.026), 0.55 * low * smoothstep(0.3, 0.7, n2.g + nz.r * 0.3) + 0.3 * smoothstep(0.62, 0.8, n2.b));
      float dark = step(0.72, h1(floor(uv.x * 11.0) + vC.y * 7.0 + side)) * 0.75;
      float fail = h1(vC.y + 4.0) > 0.75 ? 0.45 + 0.55 * step(0.3, h1(floor(time * 1.6))) : 1.0;
      emit = t.rgb * t.rgb * vec3(1.0, 0.86, 0.6) * (1.0 - t.a) * 9.0 * (1.0 - dark) * fail * mapOn;
      gloss = 0.3 * (1.0 - low);
    }
  } else if (k == ${KIND.nose}) {
    vec4 t = texture2D(map, vUv);
    alb = mix(vec3(0.2, 0.14, 0.03), t.rgb, mapOn) * 0.85;
    float low = smoothstep(0.9, -0.6, vL.y);
    alb = mix(alb, vec3(0.05, 0.036, 0.026), 0.4 * low * texture2D(tNoise, vL.xy / 1.9).g * 1.5);
    emit = t.rgb * vec3(1.0, 0.8, 0.45) * (1.0 - t.a) * 2.4 * mapOn;
    gloss = 0.25;
  } else if (k == ${KIND.head} || k == ${KIND.tail}) {
    // (lit at the end they belong to: the lamps ahead, the red ones behind)
    bool ahead = vC.x > 0.0;
    float r = length(vUv), on = (k == ${KIND.head}) == ahead ? 1.0 : 0.03;
    vec3 c = k == ${KIND.head} ? vec3(1.0, 0.92, 0.74) * ${glsl(GLOW.headLens * 2)} : vec3(1.0, 0.06, 0.03) * ${glsl(GLOW.tailLens * 4)};
    float flute = 0.8 + 0.2 * cos(vUv.x * 38.0);
    gl_FragColor = vec4(c * on * (1.1 - 0.7 * r * r) * flute + vec3(0.05) * (1.0 - r), 1.0);
    return;
  }
  // the platforms' light from both sides, what the bed gives back, dark in the tunnels
  float in_ = 1.0 - smoothstep(reach - 1.0, reach + 6.0, abs(vW.z));
  vec3 a = along(0.0), b = along(1.0), m = (a + b) * 0.5;
  float w = n.x * 0.5 + 0.5;
  vec3 e = mix(a, b, w) * (0.72 + 0.28 * max(n.y, 0.0)) * (0.5 + 0.5 * smoothstep(-1.1, 1.6, vW.y)) * (n.y < -0.5 ? 0.3 : 1.0);
  e = e * (0.08 + 0.92 * in_) + vec3(0.012, 0.01, 0.008);
  vec3 c = alb * e;
  // strips of tube light sliding over the steel
  vec3 r = reflect(-v, n);
  float bars = r.y > 0.02 ? smoothstep(0.86, 0.98, cos((vW.z + r.z / r.y * (6.0 - vW.y)) * 0.7222)) * smoothstep(0.02, 0.3, r.y) : 0.0;
  float fr = 0.25 + 0.75 * pow(1.0 - max(dot(n, v), 0.0), 4.0);
  c += m * gloss * fr * (0.25 + 2.2 * bars) * in_;
  for (int i = 0; i < 4; i++) {
    vec3 L = uCar[i].xyz - vW; float d = length(L), ca = dot(-L, uCarF[i].xyz) / max(d, 0.01);
    if (uCar[i].w > 0.0 && ca > 0.7) c += alb * uCar[i].w * uCarC[i] * min(uHead * (smoothstep(0.7, 0.97, ca) / (1.0 + d * d * 0.0035) * smoothstep(60.0, 20.0, d) * 0.05), vec3(1.6)) * max(dot(n, L / d), 0.0);
    vec3 B = uBoom[i].xyz - vW; float q = length(B);
    if (uBoom[i].w > 0.0) c += alb * vec3(1.0, 0.55, 0.22) * min(uBoom[i].w * 0.9 / (1.0 + q * q * 0.02) * smoothstep(40.0, 4.0, q), 3.0) * max(dot(n, B / max(q, 0.01)), 0.0);
  }
  gl_FragColor = vec4((c + emit) * exp(-fogDensity * length(cameraPosition - vW)), 1.0);
}`;

/** Halos of the lamps, and the light of the ones ahead in the dust before it. */
function halos(length: number): THREE.BufferGeometry {
  const pos: number[] = [],
    q: number[] = [],
    c: number[] = [];
  const add = (p: number[], s: number, col: number[], facing: number) => {
    for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]]) {
      pos.push(...p);
      q.push(x * s, y * s, facing);
      c.push(...col);
    }
  }; // prettier-ignore
  for (const [x, y] of LAMPS) add([x, y, 0.15], 3.1, [2.6, 2.2, 1.5], 1);
  for (const [x, y] of REDS) add([x, y, -length - 0.1], 0.8, [1.3, 0.09, 0.04], -1);
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("aQ", new THREE.Float32BufferAttribute(q, 3));
  g.setAttribute("aCol", new THREE.Float32BufferAttribute(c, 3));
  return g;
}
const GLOW_VERT = /* glsl */ `
attribute vec3 aQ; attribute vec3 aCol; varying vec2 vQ; varying vec3 vC; ${COMMON}
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vec3 to = cameraPosition - w.xyz; float d = length(to);
  // (a headlight shines ahead: from the side there is little of it)
  float f = dot(to / d, mat3(modelMatrix) * vec3(0.0, 0.0, aQ.z));
  vC = aCol * smoothstep(-0.15, 0.9, f) * exp(-fogDensity * d) * smoothstep(1.0, 6.0, d);
  vQ = aQ.xy / max(abs(aQ.x), 0.01);
  vec4 mv = viewMatrix * w; mv.xyz *= 1.0 - min(0.6, d * 0.1) / d; mv.xy += aQ.xy * (1.0 + min(d, 80.0) * 0.014);
  gl_Position = projectionMatrix * mv;
}`;
const GLOW_FRAG = /* glsl */ `varying vec2 vQ; varying vec3 vC;
void main() { float r = length(vQ); float a = pow(max(1.0 - r, 0.0), 2.6) + 0.7 * exp(-r * r * 60.0); gl_FragColor = vec4(vC * a * ${glsl(GLOW.halo * 1.6)}, 1.0); }`;

/** What its windows and open doors throw on the platforms, and its headlights on the bed ahead. */
function floors(length: number, y0: number): THREE.BufferGeometry {
  const pos: number[] = [],
    q: number[] = [];
  const quad = (x0: number, x1: number, y: number, z0: number, z1: number, k: number) => {
    for (const [a, b] of [[0, 0], [1, 0], [1, 1], [0, 0], [1, 1], [0, 1]]) {
      pos.push(x0 + (x1 - x0) * a, y, z0 + (z1 - z0) * b);
      q.push(a, b, k);
    }
  }; // prettier-ignore
  const len = length / COACHES;
  for (let i = 0; i < COACHES; i++) {
    const z1 = -len * i - (i ? GAP / 2 : 0.5),
      z0 = -len * (i + 1) + (i < COACHES - 1 ? GAP / 2 : 0.5);
    quad(4.02, 9, 0.022, z1, z0, 0);
    quad(-4.02, -9, 0.022, z0, z1, 0);
  }
  quad(-3.4, 3.4, y0 + 0.05, 0, 46, 1);
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("aQ", new THREE.Float32BufferAttribute(q, 3));
  return g;
}
const SPILL_VERT = /* glsl */ `
attribute vec3 aQ; varying vec3 vQ; varying vec3 vW;
void main() { vQ = aQ; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`;
const SPILL_FRAG = /* glsl */ `
uniform float doors; uniform float reach; varying vec3 vQ; varying vec3 vW; ${COMMON}
void main() {
  float a;
  vec3 c = vec3(1.0, 0.72, 0.38);
  if (vQ.z < 0.5) {
    float far = vQ.x;
    // (a row of windows, wider and softer the further out)
    float w = 0.0;
    float f = vQ.y;
    float rows = smoothstep(0.42 - 0.2 * far, 0.1, abs(fract((f - 0.262) / 0.0768) - 0.5)) * step(0.262, f) * step(f, 0.722);
    w = 0.3 * rows;
    float d = min(abs(f - ${DOORS[0].toFixed(4)}), abs(f - ${DOORS[1].toFixed(4)}));
    w += 0.95 * doors * smoothstep(0.052 + 0.05 * far, 0.02, d);
    a = w * pow(1.0 - far, 1.7) * step(abs(vW.z), reach);
  } else {
    float x = abs(vQ.x * 2.0 - 1.0);
    a = 0.42 * (1.0 - x * x) * smoothstep(0.0, 0.08, vQ.y) * pow(1.0 - vQ.y, 1.8);
    c = vec3(1.0, 0.9, 0.68);
  }
  gl_FragColor = vec4(c * a * exp(-fogDensity * length(cameraPosition - vW)), 1.0);
}`;

/** Sparks off the brakes: short streaks back and out from every bogie. */
function brakes(length: number, n: number): THREE.InstancedBufferGeometry {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  const a = new Float32Array(n * 4),
    len = length / COACHES;
  for (let i = 0; i < n; i++) {
    const c = i % COACHES,
      b = Math.floor(i / COACHES) % 2;
    a.set(
      [
        (i % 4 < 2 ? 1 : -1) * 0.8,
        -len * (c + (b ? 0.83 : 0.17)) + (i % 3 ? 1.15 : -1.15),
        (i * 0.61803) % 1,
        (i * 0.7548) % 1,
      ],
      i * 4,
    );
  }
  g.setAttribute("aS", new THREE.InstancedBufferAttribute(a, 4));
  g.instanceCount = n;
  return g;
}
const SPARK_VERT = /* glsl */ `
attribute vec4 aS; uniform float brake; uniform float speed; varying vec3 vC; ${COMMON}
void main() {
  float life = 0.22 + 0.3 * aS.z, k = time / life + aS.w * 9.0, id = floor(k), t = fract(k) * life;
  float on = step(h1(id + aS.w * 31.0), brake * 0.85) * step(0.8, speed);
  float s = sign(aS.x);
  vec3 v0 = vec3(s * (1.0 + 3.2 * h1(id + 1.3)), 0.6 + 2.6 * h1(id * 1.7 + aS.z), -(0.25 + 0.4 * h1(id + 7.7)) * speed * 0.35 - 1.0);
  float t0 = max(t - 0.035, 0.0);
  vec3 o = vec3(aS.x, -0.84, aS.y);
  vec3 p = o + v0 * t - vec3(0.0, 4.9 * t * t, 0.0), q = o + v0 * t0 - vec3(0.0, 4.9 * t0 * t0, 0.0);
  vec4 a = viewMatrix * modelMatrix * vec4(q, 1.0), b = viewMatrix * modelMatrix * vec4(p, 1.0), mv = mix(a, b, position.y);
  vec2 d = b.xy - a.xy; d = length(d) > 1e-5 ? normalize(d) : vec2(0.0, 1.0);
  mv.xy += vec2(-d.y, d.x) * position.x * max(0.011, -mv.z * 0.0008);
  vC = mix(vec3(1.0, 0.86, 0.6), vec3(1.0, 0.36, 0.08), t / life) * 5.0 * (1.0 - t / life) * exp(fogDensity * mv.z);
  gl_Position = on < 0.5 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * mv;
}`;
const SPARK_FRAG = `varying vec3 vC; void main() { gl_FragColor = vec4(vC, 1.0); }`;
