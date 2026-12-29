// The aircraft on Melee's airfield (airfield.ts): an airliner (two engines, 40 m) and a heavy lifter (four engines, high
// wing, a T-tail 22 m up, 62 m), lofted from tables of sections, one instanced draw a type. The shader paints them from
// where a point is on the aircraft: the firms' colours, windows, cockpit, titles, panels, the dark of the intakes. (The
// strike jets are the arena's own model: melee.ts jetMesh.) Nose toward +z, wheels on y = 0.
import * as THREE from "three";
import { DAY_GLSL, DAY_ON_GLSL, DAY_U } from "../day/relight.ts";
import { airUniforms, FOG_GLSL, FONTS, HASH_GLSL, type Air, type V3 } from "./kit.ts";

export type PlaneKind = "airliner" | "heavy";
/** Where one stands: x, y, z, yaw (its nose toward (sin, cos)), livery 0..3, how much of the apron's light it has (0..1). */
export interface PlaneAt {
  p: V3;
  yaw: number;
  livery: number;
  flood: number;
}

/** What a face is made of (the shader's `part`). */
const HULL = 0,
  WING = 1,
  FIN = 2,
  POD = 3,
  DARK = 4,
  TYRE = 5,
  LEG = 6;

class Loft {
  pos: number[] = [];
  nor: number[] = [];
  part: number[] = [];
  /** A skin over rows of points; `mid`: a point inside each row (which way is out). */
  skin(rows: V3[][], mid: V3[], part: number, round = true): void {
    const n = rows[0].length;
    const at = (i: number, j: number): V3 =>
      rows[Math.min(rows.length - 1, Math.max(0, i))][round ? (j + n) % n : Math.min(n - 1, Math.max(0, j))];
    const normal = (i: number, j: number): V3 => {
      const a = at(i - 1, j),
        b = at(i + 1, j),
        c = at(i, j - 1),
        d = at(i, j + 1);
      const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]],
        v = [d[0] - c[0], d[1] - c[1], d[2] - c[2]];
      const q: V3 = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
      const p = at(i, j),
        m = mid[i];
      const s = (p[0] - m[0]) * q[0] + (p[1] - m[1]) * q[1] + (p[2] - m[2]) * q[2] < 0 ? -1 : 1;
      const l = Math.hypot(...q) || 1;
      return [(q[0] / l) * s, (q[1] / l) * s, (q[2] / l) * s];
    };
    const N = rows.map((r, i) => r.map((_, j) => normal(i, j)));
    for (let i = 0; i < rows.length - 1; i++)
      for (let j = 0; j < (round ? n : n - 1); j++) {
        const k = (j + 1) % n;
        const q: [number, number][] = [
          [i, j],
          [i + 1, j],
          [i + 1, k],
          [i, k],
        ];
        const [A, B, C] = [q[0], q[1], q[2]].map(([a, b]) => rows[a][b]);
        const D = rows[q[3][0]][q[3][1]];
        // (the diagonals' cross: a triangle's own is nothing where a ring closes to a point)
        const u = [C[0] - A[0], C[1] - A[1], C[2] - A[2]],
          v = [D[0] - B[0], D[1] - B[1], D[2] - B[2]];
        const f = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
        const o = N[i][j].map((x, h) => x + N[i + 1][k][h]);
        const flip = f[0] * o[0] + f[1] * o[1] + f[2] * o[2] < 0;
        for (const h of flip ? [0, 2, 1, 0, 3, 2] : [0, 1, 2, 0, 2, 3]) {
          this.pos.push(...rows[q[h][0]][q[h][1]]);
          this.nor.push(...N[q[h][0]][q[h][1]]);
          this.part.push(part);
        }
      }
  }
  /** Rings along z: [z, y, half width, half height]. */
  body(st: [number, number, number, number][], part: number, x = 0, seg = 20): void {
    this.skin(
      st.map(([z, y, rx, ry]) =>
        Array.from({ length: seg }, (_, k): V3 => {
          const a = (k / seg) * Math.PI * 2;
          return [x + Math.cos(a) * rx, y + Math.sin(a) * ry, z];
        }),
      ),
      st.map(([z, y]): V3 => [x, y, z]),
      part,
    );
  }
  /** Sections from root to tip: leading edge, chord, thickness; `up`: across the section. Closed at the tip. */
  wing(sec: { e: V3; c: number; t: number; up?: V3 }[], part: number): void {
    const U = [0, 0.04, 0.15, 0.4, 0.7, 1],
      T = [0, 0.55, 0.92, 1, 0.6, 0.04];
    const loop = [
      ...U.map((u, i) => [u, T[i]]),
      ...U.map((u, i) => [u, -T[i]])
        .slice(1, -1)
        .reverse(),
    ];
    const rows = sec.map(({ e, c, t, up = [0, 1, 0] }) =>
      loop.map(([u, h]): V3 => [e[0] + (up[0] * h * t) / 2, e[1] + (up[1] * h * t) / 2, e[2] - u * c]),
    );
    const mid = sec.map(({ e, c }): V3 => [e[0], e[1], e[2] - c * 0.45]);
    this.skin(rows, mid, part);
    // the tip, folded shut on its middle line
    const last = rows[rows.length - 1],
      m = mid[mid.length - 1],
      p = rows[rows.length - 2][0];
    const o = last[0].map((x, i) => x - p[i]);
    const l = Math.hypot(...o) || 1;
    for (let j = 0; j < last.length; j++)
      for (const q of [last[j], last[(j + 1) % last.length], m, last[(j + 1) % last.length], last[j], m]) {
        this.pos.push(...q);
        this.nor.push(o[0] / l, o[1] / l, 0);
        this.part.push(part);
      }
  }
  both(sec: { e: V3; c: number; t: number; up?: V3 }[], part: number): void {
    for (const s of [1, -1])
      this.wing(
        sec.map((q) => ({
          ...q,
          e: [q.e[0] * s, q.e[1], q.e[2]],
          up: q.up ? [q.up[0] * s, q.up[1], q.up[2]] : undefined,
        })),
        part,
      );
  }
  /** A round bar from p to q with its ends closed. */
  rod(p: V3, q: V3, r: number, part: number, seg = 10): void {
    const d = new THREE.Vector3(q[0] - p[0], q[1] - p[1], q[2] - p[2]).normalize();
    const u = new THREE.Vector3(...(Math.abs(d.y) > 0.9 ? [1, 0, 0] : [0, 1, 0])).cross(d).normalize(),
      v = d.clone().cross(u);
    const ring = (c: V3, k: number): V3[] =>
      Array.from({ length: seg }, (_, i): V3 => {
        const a = (i / seg) * Math.PI * 2,
          x = Math.cos(a) * k,
          y = Math.sin(a) * k;
        return [c[0] + u.x * x + v.x * y, c[1] + u.y * x + v.y * y, c[2] + u.z * x + v.z * y];
      });
    const mid = (t: number): V3 => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, p[2] + (q[2] - p[2]) * t];
    this.skin([ring(p, 0.001), ring(p, r), ring(q, r), ring(q, 0.001)], [mid(0.1), mid(0.4), mid(0.6), mid(0.9)], part);
  }
  /** An engine: cowl, the dark inside it, the hot end, its fan's spinner. */
  engine(x: number, y: number, z: number, r: number, l: number): void {
    this.body(
      [
        [z - 0.1, y, r * 0.84, r * 0.84],
        [z + 0.04, y, r * 0.92, r * 0.92],
        [z - l * 0.12, y, r * 1.02, r * 1.02],
        [z - l * 0.4, y, r, r],
        [z - l * 0.75, y, r * 0.8, r * 0.8],
        [z - l * 0.76, y, r * 0.62, r * 0.62],
      ],
      POD,
      x,
      18,
    );
    this.body(
      [
        [z - 0.3, y, r * 0.85, r * 0.85],
        [z - 0.31, y, 0.01, 0.01],
      ],
      DARK,
      x,
      18,
    );
    this.body(
      [
        [z + 0.02, y, 0.01, 0.01],
        [z - 0.3, y, r * 0.26, r * 0.26],
      ],
      LEG,
      x,
      10,
    );
    this.body(
      [
        [z - l * 0.7, y, r * 0.6, r * 0.6],
        [z - l * 0.95, y, r * 0.42, r * 0.42],
        [z - l * 1.12, y, 0.02, 0.02],
      ],
      LEG,
      x,
      12,
    );
  }
  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute("aPart", new THREE.Float32BufferAttribute(this.part, 1));
    return g;
  }
}

function airliner(): THREE.BufferGeometry {
  const g = new Loft();
  g.body(
    [
      [20, 3.35, 0.03, 0.03],
      [19.8, 3.36, 0.4, 0.4],
      [19.2, 3.42, 0.88, 0.85],
      [18.2, 3.56, 1.38, 1.36],
      [17, 3.72, 1.72, 1.74],
      [15.4, 3.86, 1.95, 1.97],
      [13.4, 3.9, 2.03, 2.05],
      [2, 3.9, 2.03, 2.05],
      [-7, 3.9, 2.03, 2.05],
      [-10.5, 4.08, 1.85, 1.88],
      [-14, 4.42, 1.4, 1.48],
      [-17.4, 4.84, 0.78, 0.92],
      [-19.6, 5.12, 0.28, 0.36],
      [-20, 5.16, 0.02, 0.02],
    ],
    HULL,
  );
  // the fairing where the wing goes through
  g.body(
    [
      [7.4, 2.5, 0.1, 0.1],
      [5.4, 2.4, 1.9, 0.75],
      [-1.6, 2.4, 2.1, 0.85],
      [-5, 2.5, 0.1, 0.1],
    ],
    HULL,
    0,
    14,
  );
  g.both(
    [
      { e: [1.2, 2.7, 6.2], c: 8.2, t: 1 },
      { e: [6.2, 3.1, 3], c: 5, t: 0.55 },
      { e: [16.6, 4, -3.2], c: 1.9, t: 0.2 },
      { e: [17.3, 4.5, -3.9], c: 1.5, t: 0.14, up: [-0.7, 0.7, 0] },
      { e: [17.8, 6.3, -5.2], c: 0.8, t: 0.08, up: [-1, 0.1, 0] },
    ],
    WING,
  );
  g.both(
    [
      { e: [0.4, 5.1, -14], c: 4.2, t: 0.42 },
      { e: [6.4, 5.8, -17.8], c: 1.6, t: 0.14 },
    ],
    WING,
  );
  const side: V3 = [1, 0, 0];
  g.wing(
    [
      { e: [0, 5.4, -8.6], c: 9.8, t: 0.2, up: side },
      { e: [0, 6.5, -12.2], c: 6.2, t: 0.46, up: side },
      { e: [0, 12.4, -17.2], c: 2.7, t: 0.2, up: side },
    ],
    FIN,
  );
  for (const s of [-1, 1]) {
    g.engine(s * 5.7, 1.75, 6.8, 1.12, 4.4);
    g.wing(
      [
        { e: [s * 5.7, 2.6, 5], c: 4.2, t: 0.3, up: side },
        { e: [s * 5.7, 3.2, 3.6], c: 3.6, t: 0.3, up: side },
      ],
      POD,
    );
    g.rod([s * 2.75, 2.6, -1.2], [s * 2.75, 0.55, -1.2], 0.13, LEG);
    for (const w of [2.42, 3.08]) g.rod([s * (w - 0.17), 0.56, -1.2], [s * (w + 0.17), 0.56, -1.2], 0.56, TYRE, 14);
    g.rod([s * 0.3 - 0.11, 0.38, 14.6], [s * 0.3 + 0.11, 0.38, 14.6], 0.38, TYRE, 12);
  }
  g.rod([0, 2.2, 14.8], [0, 0.4, 14.6], 0.09, LEG);
  return g.geometry();
}

function heavy(): THREE.BufferGeometry {
  const g = new Loft();
  g.body(
    [
      [31, 3.7, 0.04, 0.04],
      [30.7, 3.75, 0.75, 0.7],
      [29.8, 3.95, 1.6, 1.5],
      [28.2, 4.4, 2.5, 2.45],
      [26, 4.85, 3.2, 3.3],
      [22.6, 5.1, 3.62, 3.85],
      [18, 5.15, 3.75, 3.95],
      [4, 5.15, 3.75, 3.95],
      [-8, 5.15, 3.75, 3.95],
      [-13, 5.8, 3.5, 3.45],
      [-19, 7, 2.8, 2.5],
      [-25, 8.2, 1.8, 1.55],
      [-29.6, 9, 0.8, 0.8],
      [-31, 9.2, 0.03, 0.03],
    ],
    HULL,
    0,
    24,
  );
  // the hump the wing sits on, the sponsons the wheels fold into
  g.body(
    [
      [13, 8.6, 0.1, 0.1],
      [9.5, 8.7, 2.1, 1],
      [-3, 8.7, 2.2, 1],
      [-8.5, 8.6, 0.1, 0.1],
    ],
    HULL,
    0,
    14,
  );
  for (const s of [-1, 1])
    g.body(
      [
        [7.5, 2.7, 0.1, 0.1],
        [5, 2.5, 1.15, 1.3],
        [-6, 2.5, 1.25, 1.35],
        [-10, 2.9, 0.1, 0.1],
      ],
      HULL,
      s * 3.5,
      14,
    );
  g.both(
    [
      { e: [1.4, 9.3, 9.6], c: 13, t: 1.7 },
      { e: [13, 8.8, 3.4], c: 8.2, t: 0.95 },
      { e: [29.6, 7.6, -5.8], c: 3.4, t: 0.35 },
      { e: [31.2, 8.6, -7.4], c: 1.9, t: 0.16, up: [-0.8, 0.6, 0] },
    ],
    WING,
  );
  const side: V3 = [1, 0, 0];
  g.wing(
    [
      { e: [0, 8.2, -12.4], c: 18, t: 0.5, up: side },
      { e: [0, 10.2, -17.2], c: 12.4, t: 1.1, up: side },
      { e: [0, 22.4, -26], c: 8.2, t: 0.62, up: side },
    ],
    FIN,
  );
  g.body(
    [
      [-24.4, 22.5, 0.05, 0.05],
      [-26, 22.5, 0.62, 0.62],
      [-32.6, 22.5, 0.5, 0.45],
      [-35.4, 22.5, 0.04, 0.04],
    ],
    FIN,
    0,
    12,
  );
  g.both(
    [
      { e: [0.3, 22.6, -26], c: 7.6, t: 0.7 },
      { e: [12, 21.9, -31.4], c: 2.9, t: 0.22 },
    ],
    WING,
  );
  for (const s of [-1, 1]) {
    for (const [x, y, z] of [
      [10.6, 6.1, 12.4],
      [20, 5.5, 6.4],
    ]) {
      g.engine(s * x, y, z, 1.6, 6.2);
      g.wing(
        [
          { e: [s * x, y + 1.3, z - 1.8], c: 6.4, t: 0.42, up: side },
          { e: [s * x, y + 2.6, z - 5], c: 5.4, t: 0.42, up: side },
        ],
        POD,
      );
    }
    for (const z of [4.4, 1.6, -1.2, -4, -6.8])
      for (const w of [2.75, 3.75]) g.rod([s * (w - 0.24), 0.72, z], [s * (w + 0.24), 0.72, z], 0.72, TYRE, 14);
    for (const z of [4.4, 1.6, -1.2, -4, -6.8]) g.rod([s * 3.25, 2, z], [s * 3.25, 0.7, z], 0.2, LEG, 8);
    g.rod([s * 0.5 - 0.18, 0.6, 24], [s * 0.5 + 0.18, 0.6, 24], 0.6, TYRE, 12);
  }
  g.rod([0, 2.4, 24.3], [0, 0.6, 24], 0.16, LEG);
  return g.geometry();
}

const GEO: Partial<Record<PlaneKind, THREE.BufferGeometry>> = {};
/** Titles, a row a livery; the last one is the heavy's. */
const TITLES = ["FULL SEND AIR", "AEROVANCE", "NOVA COLA", "HELIONEX", "AEROVANCE HEAVY LIFT"];
let titles: THREE.CanvasTexture | null = null;
function titleSheet(): THREE.CanvasTexture | null {
  if (typeof document === "undefined") return null;
  // (a match's end frees the textures of what goes with it: a new one each time)
  const cv = document.createElement("canvas");
  cv.width = 1024;
  cv.height = 640;
  const t = (titles = new THREE.CanvasTexture(cv));
  const paint = () => {
    const g = cv.getContext("2d")!;
    g.fillStyle = "#000";
    g.fillRect(0, 0, 1024, 640);
    g.fillStyle = "#fff";
    g.textAlign = "center";
    g.textBaseline = "middle";
    TITLES.forEach((s, i) => {
      g.font = `900 118px ${FONTS.display}`;
      g.fillText(s, 512, i * 128 + 69, 1000);
    });
    t.needsUpdate = true;
  };
  paint();
  void document.fonts?.ready.then(paint);
  return titles;
}

export function planes(kind: PlaneKind, list: PlaneAt[], a: Air): THREE.InstancedMesh {
  const g = (GEO[kind] ??= kind === "heavy" ? heavy() : airliner()).clone();
  const own = new Float32Array(list.length * 2);
  list.forEach((p, i) => own.set([p.livery, p.flood], i * 2));
  g.setAttribute("aOwn", new THREE.InstancedBufferAttribute(own, 2));
  const mat = new THREE.ShaderMaterial({
    defines: kind === "heavy" ? { HEAVY: "" } : {},
    uniforms: { ...airUniforms(a), ...DAY_U, map: { value: titleSheet() } },
    vertexShader: /* glsl */ `
      attribute float aPart; attribute vec2 aOwn;
      varying vec3 vL; varying vec3 vN; varying vec3 vW; varying vec3 vK;
      void main() {
        mat4 m = modelMatrix * instanceMatrix;
        vL = position; vK = vec3(aPart, aOwn);
        vN = mat3(m) * normal;
        vec4 w = m * vec4(position, 1.0); vW = w.xyz;
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */ `
      ${FOG_GLSL}
      ${HASH_GLSL}
      ${DAY_GLSL}
      ${DAY_ON_GLSL}
      uniform sampler2D map;
      varying vec3 vL; varying vec3 vN; varying vec3 vW; varying vec3 vK;
      const vec3 TAIL[4] = vec3[4](vec3(0.012, 0.03, 0.12), vec3(0.02, 0.2, 0.62), vec3(0.45, 0.012, 0.02), vec3(0.02, 0.3, 0.27));
      const vec3 TRIM[4] = vec3[4](vec3(0.9, 0.2, 0.01), vec3(0.75, 0.8, 0.85), vec3(0.8, 0.78, 0.74), vec3(0.85, 0.55, 0.03));
      float band(float x, float c, float w, float aa) { return clamp((w - abs(x - c)) / aa + 0.5, 0.0, 1.0); }
      void main() {
        int part = int(vK.x + 0.5), liv = clamp(int(vK.y + 0.5), 0, 3);
        vec3 p = vL, n = normalize(vN), v = normalize(cameraPosition - vW);
        if (dot(n, v) < 0.0 && part == 1) n = -n;
        float side = p.x < 0.0 ? -1.0 : 1.0;
        vec3 fw = fwidth(p);
        float ay = max(fw.y, 0.004), az = max(fw.z, 0.004), fine = 1.0 - smoothstep(0.05, 0.25, max(ay, az));
        vec3 tail = TAIL[liv], trim = TRIM[liv], alb = vec3(0.6, 0.61, 0.62), glow = vec3(0.0);
        float gloss = 0.5;
        float dirt = n2(p.zy * vec2(0.35, 0.9)) * 0.6 + n2(p.zy * vec2(2.1, 0.5) + 7.0) * 0.4;
        #ifdef HEAVY
        const float BELLY = 3.1, SEAM = 2.6;
        #else
        const float BELLY = 2.75, SEAM = 1.9;
        #endif
        if (part == 0) {
          // white over grey, a trim line, the tail's colour swept up from the back
          alb = mix(alb, vec3(0.3, 0.315, 0.33), 1.0 - smoothstep(BELLY - ay, BELLY + ay, p.y));
          alb = mix(alb, trim, band(p.y, BELLY + 0.16, 0.11, ay));
          #ifdef HEAVY
          float sweep = p.z + 13.0 - (p.y - 6.0) * 1.1;
          #else
          float sweep = p.z + 9.5 - (p.y - 4.0) * 1.3;
          #endif
          alb = mix(alb, trim, smoothstep(0.9 + az, 0.9 - az, sweep));
          alb = mix(alb, tail, smoothstep(az, -az, sweep));
          #ifdef HEAVY
          // the cargo ramp and its doors, the crew's windows, a few portholes
          alb *= 1.0 - 0.55 * fine * max(band(p.y - (-8.0 - p.z) * 0.24, 2.2, 0.04, ay) * step(p.z, -8.0) * step(-22.0, p.z), band(p.z, -8.2, 0.05, az) * step(p.y, 5.0));
          float cock = step(26.4, p.z) * step(p.z, 28.9) * step(6.5 - (p.z - 26.4) * 0.38, p.y) * step(p.y, 7.55 - (p.z - 26.4) * 0.5);
          cock *= 1.0 - band(fract(atan(p.x, p.z - 24.0) * 3.4), 0.5, 0.045, 0.03);
          float port = band(p.y, 6.7, 0.17, ay) * band(mod(p.z, 5.2), 2.6, 0.17, az) * step(-7.0, p.z) * step(p.z, 24.0);
          vec2 t = vec2(0.5 - side * (p.z - 16.6) / 17.0, (p.y - 5.3) / 2.2);
          float row = 4.0;
          #else
          float cock = step(16.9, p.z) * step(p.z, 18.5) * step(4.08 - (p.z - 16.9) * 0.1, p.y) * step(p.y, 4.85 - (p.z - 16.9) * 0.33);
          cock *= 1.0 - band(fract(atan(p.x, p.z - 15.6) * 3.2), 0.5, 0.04, 0.03);
          float cabin = step(-11.5, p.z) * step(p.z, 14.4);
          float cell = floor(p.z / 0.54), lit = step(0.35, h11(cell + vK.y * 31.0 + side * 7.0));
          float port = band(p.y, 4.35, 0.17, ay) * mix(band(fract(p.z / 0.54), 0.5, 0.22, az / 0.54), 0.44, smoothstep(0.3, 0.9, az / 0.54)) * cabin;
          glow += port * lit * vec3(1.0, 0.78, 0.5) * 1.5 * dyLamp.y;
          // doors: an outline fore and aft
          float dz = min(abs(p.z - 15.1), abs(p.z + 9.4));
          alb *= 1.0 - 0.6 * fine * max(band(dz, 0.45, 0.025, az) * band(p.y, 4.05, 0.95, ay), (band(p.y, 5.0, 0.025, ay) + band(p.y, 3.1, 0.025, ay)) * step(dz, 0.45));
          vec2 t = vec2(0.5 - side * (p.z - 5.8) / 11.0, (p.y - 4.62) / 1.32);
          float row = float(liv);
          #endif
          float ink = t.x > 0.0 && t.x < 1.0 && t.y > 0.0 && t.y < 1.0 ? texture2D(map, vec2(t.x, 1.0 - (row + 1.0 - t.y) / 5.0)).r : 0.0;
          alb = mix(alb, tail, ink);
          alb = mix(alb, vec3(0.012, 0.016, 0.022), clamp(cock + port, 0.0, 1.0));
          gloss = mix(0.45, 1.0, clamp(cock + port, 0.0, 1.0));
          alb *= 1.0 - 0.28 * fine * max(band(fract(p.z / SEAM), 0.5, 0.008, az / SEAM), band(fract(atan(p.y - 4.4, abs(p.x)) * 1.7), 0.5, 0.012, 0.012));
          alb *= 1.0 - 0.22 * dirt * smoothstep(BELLY + 1.2, BELLY - 1.0, p.y);
        } else if (part == 1) {
          // bare leading edge, panels, the flaps' and ailerons' gaps, walkway lines
          alb = vec3(0.54, 0.555, 0.57);
          alb *= 0.88 + 0.2 * n2(p.xz * 0.8);
          alb *= 1.0 - 0.3 * fine * max(band(fract(p.x / 1.7), 0.5, 0.01, max(fw.x, 0.004) / 1.7), band(fract((p.z + abs(p.x) * 0.36) / 1.5), 0.5, 0.01, max(fw.z + fw.x, 0.004) / 1.5));
          alb *= 0.93;
        } else if (part == 2) {
          // the mark: slashes of the trim colour up a field of the tail's
          alb = tail;
          #ifdef HEAVY
          float u = p.z + 25.0 + (p.y - 16.0) * 0.62, q = p.y - 16.0;
          float s1 = band(u - abs(q) * 0.55, 1.6, 0.62, az + ay) + band(u - abs(q) * 0.55, -0.4, 0.62, az + ay);
          alb = mix(alb, trim, clamp(s1, 0.0, 1.0) * step(abs(q), 4.2));
          alb = mix(alb, trim, smoothstep(21.6 - ay, 21.6 + ay, p.y));
          #else
          float u = p.z + 16.2 + (p.y - 9.0) * 0.8, q = p.y - 9.2;
          float s1 = band(u - abs(q) * 0.55, 0.9, 0.36, az + ay) + band(u - abs(q) * 0.55, -0.25, 0.36, az + ay);
          alb = mix(alb, trim, clamp(s1, 0.0, 1.0) * step(abs(q), 2.3));
          #endif
          alb *= 1.0 - 0.3 * fine * band(fract(p.y / 2.4), 0.5, 0.008, ay / 2.4);
        } else if (part == 3) { alb = mix(tail, vec3(0.55), 0.12); alb *= 1.0 - 0.3 * fine * band(fract(p.z / 1.6), 0.5, 0.012, az / 1.6); }
        else if (part == 4) { alb = vec3(0.012); gloss = 0.1; }
        else if (part == 5) { alb = vec3(0.016); gloss = 0.05; }
        else alb = vec3(0.24, 0.25, 0.26);
        // the masts' light at night comes from above and all round, the slabs give some of it back
        float up = 0.5 + 0.5 * n.y;
        vec3 night = vec3(0.24, 0.29, 0.42) * (0.4 + 0.6 * up);
        vec3 key = normalize(vec3(-0.35, 0.72, -0.4));
        vec3 flood = vec3(1.9, 2.05, 2.3) * vK.z * (0.5 + 0.8 * max(dot(n, key), 0.0) + 0.45 * max(dot(n, vec3(0.62, 0.5, 0.6)), 0.0) + 0.16 * (1.0 - up));
        // (and out of the hall's open door, on what faces it)
        flood += vec3(0.9, 1.5, 1.6) * max(-n.x, 0.0) * smoothstep(190.0, 120.0, vW.x) * step(100.0, vW.x) * vK.z;
        vec3 c = alb * (mix(dayOn(n), night, dyKey.w) + flood * dyLamp.x) + glow;
        vec3 r = reflect(-v, n);
        float fr = 0.04 + 0.96 * pow(1.0 - max(dot(n, v), 0.0), 5.0);
        vec3 env = mix(hazeCol, dySky, smoothstep(-0.1, 0.6, r.y));
        c += gloss * (fr * env * 0.7 + mix(dyKey.rgb, vec3(0.5) * vK.z, dyKey.w) * pow(max(dot(r, mix(dyDir, key, dyKey.w)), 0.0), 60.0) * 0.35);
        gl_FragColor = vec4(air(c, length(vW - cameraPosition)), 1.0);
      }`,
  });
  const m = new THREE.InstancedMesh(g, mat, list.length);
  list.forEach((p, i) => m.setMatrixAt(i, placed(p.p, p.yaw)));
  m.frustumCulled = false;
  return m;
}

const Q = new THREE.Quaternion(),
  E = new THREE.Euler(0, 0, 0, "YXZ");
/** `pitch` nose up, `bank` right wing down (radians). */
export function placed(p: V3, yaw: number, pitch = 0, bank = 0, s = 1): THREE.Matrix4 {
  return new THREE.Matrix4().compose(
    new THREE.Vector3(...p),
    Q.setFromEuler(E.set(-pitch, yaw, bank)).clone(),
    new THREE.Vector3(s, s, s),
  );
}
