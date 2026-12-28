// The edge marker lamps' models and shaders (placed by src/view/edgeMarks.ts): a flush road stud, a kerb marker, a
// hazard beacon and a length of light line, each a cast housing bolted down, a lens and its guard, with a plain version for
// the distance.
// Local axes: x along the edge, y out of the surface it is bolted to, z out over the drop; the foot at y 0.
// The lens is one skin of glass, but its shader looks through it: the view ray is bent at the surface and followed to
// the diodes and to the reflector bowl behind them, so there is depth in it, lit or not.
import * as THREE from "three";
import { DAY_U } from "./day/relight.ts";
import { GLOW, glsl } from "./glow.ts";
import { MOMENT_U } from "./gfx/lit.ts";

export const KINDS = ["stud", "marker", "beacon", "bar"] as const;
export type LampKind = (typeof KINDS)[number];

/** Per kind: half its footprint along the edge and across it, the height of its light, the reach of its pool. */
export const LAMP: Record<LampKind, { hx: number; hz: number; y: number; pool: number }> = {
  stud: { hx: 0.18, hz: 0.18, y: 0.07, pool: 0.85 },
  marker: { hx: 0.27, hz: 0.1, y: 0.07, pool: 1.05 },
  beacon: { hx: 0.2, hz: 0.2, y: 0.18, pool: 1.8 },
  bar: { hx: 0.98, hz: 0.13, y: 0.08, pool: 1.5 },
};

type V3 = [number, number, number];
/** What a face is made of (aPart). */
const CAST = 0,
  LENS = 1,
  STEEL = 2,
  RUBBER = 3,
  PAINT = 4;

class Shape {
  private pos: number[] = [];
  private nor: number[] = [];
  private part: number[] = [];

  private tri(p: V3[], n: V3[], part: number): void {
    const [a, b, c] = p;
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]],
      v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const x = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    if (Math.hypot(x[0], x[1], x[2]) < 1e-9) return;
    const s = n.reduce((t, m) => t + m[0] * x[0] + m[1] * x[1] + m[2] * x[2], 0);
    for (const i of s < 0 ? [0, 2, 1] : [0, 1, 2]) {
      this.pos.push(...p[i]);
      this.nor.push(...n[i]);
      this.part.push(part);
    }
  }

  /** A profile (r, y) turned round the upright axis, walked so that its outside is on the right; `smooth`: rounded. */
  lathe(prof: [number, number][], seg: number, part: number, smooth = false, at: V3 = [0, 0, 0]): this {
    const flat = prof.slice(1).map((q, i) => {
      const dr = q[0] - prof[i][0],
        dy = q[1] - prof[i][1],
        l = Math.hypot(dr, dy) || 1;
      return [dy / l, -dr / l] as const;
    });
    const nAt = (i: number, band: number): readonly [number, number] => {
      if (!smooth) return flat[band];
      const a = flat[Math.max(0, i - 1)],
        b = flat[Math.min(flat.length - 1, i)],
        l = Math.hypot(a[0] + b[0], a[1] + b[1]) || 1;
      return prof[i][0] < 1e-6 ? [0, 1] : [(a[0] + b[0]) / l, (a[1] + b[1]) / l];
    };
    for (let k = 0; k < seg; k++) {
      const c = [k, k + 1].map((j) => {
        const a = ((j + 0.5) / seg) * Math.PI * 2;
        return [Math.sin(a), Math.cos(a)];
      });
      for (let i = 0; i + 1 < prof.length; i++) {
        const P = (j: number, s: number): V3 => [
          at[0] + prof[j][0] * c[s][0],
          at[1] + prof[j][1],
          at[2] + prof[j][0] * c[s][1],
        ];
        const N = (j: number, s: number): V3 => {
          const n = nAt(j, i);
          return [n[0] * c[s][0], n[1], n[0] * c[s][1]];
        };
        this.tri([P(i, 0), P(i, 1), P(i + 1, 1)], [N(i, 0), N(i, 1), N(i + 1, 1)], part);
        this.tri([P(i, 0), P(i + 1, 1), P(i + 1, 0)], [N(i, 0), N(i + 1, 1), N(i + 1, 0)], part);
      }
    }
    return this;
  }

  /** A solid between two loops of as many points, flat faces; `caps`: which ends are closed. */
  loft(a: V3[], b: V3[], part: number, caps = 3): this {
    const mid = [...a, ...b].reduce((m, p) => [m[0] + p[0], m[1] + p[1], m[2] + p[2]] as V3, [0, 0, 0] as V3);
    const C = mid.map((v) => v / (a.length * 2)) as V3;
    const face = (p: V3[]) => {
      const u = [0, 1, 2].map((k) => p[1][k] - p[0][k]),
        v = [0, 1, 2].map((k) => p[2][k] - p[0][k]);
      const n: V3 = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
      const l = Math.hypot(...n) || 1,
        s = n[0] * (p[0][0] - C[0]) + n[1] * (p[0][1] - C[1]) + n[2] * (p[0][2] - C[2]) < 0 ? -1 / l : 1 / l;
      const m: V3 = [n[0] * s, n[1] * s, n[2] * s];
      for (let i = 1; i + 1 < p.length; i++) this.tri([p[0], p[i], p[i + 1]], [m, m, m], part);
    };
    a.forEach((_, i) => {
      const j = (i + 1) % a.length;
      face([a[i], a[j], b[j], b[i]]);
    });
    if (caps & 1) face(a);
    if (caps & 2) face(b);
    return this;
  }

  /** A block with its upper edges cut back by `cut`. */
  block(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, cut: number, part: number): this {
    const loop = (y: number, c: number): V3[] => [
      [x0 + c, y, z0 + c],
      [x1 - c, y, z0 + c],
      [x1 - c, y, z1 - c],
      [x0 + c, y, z1 - c],
    ];
    this.loft(loop(y0, 0), loop(y1 - cut, 0), part, 0);
    return this.loft(loop(y1 - cut, 0), loop(y1, cut), part, 2);
  }

  /** A hexagon bolt on its washer. */
  bolt(x: number, y: number, z: number, r: number): this {
    const hex = (h: number, k: number): V3[] =>
      Array.from({ length: 6 }, (_, i) => {
        const a = (i / 6) * Math.PI * 2 + x * 9;
        return [x + Math.sin(a) * r * k, y + h, z + Math.cos(a) * r * k];
      });
    this.lathe(
      [
        [r * 1.45, 0],
        [r * 0.9, 0.004],
      ],
      6,
      STEEL,
      false,
      [x, y, z],
    );
    return this.loft(hex(0.002, 1), hex(0.013, 0.92), STEEL, 2);
  }

  /** A flat bar bent along `path` (in the plane that holds the y axis and `side`), w wide, t thick. */
  bar(path: V3[], side: V3, w: number, t: number, part: number): this {
    const ring = path.map((p, i): V3[] => {
      const a = path[Math.max(0, i - 1)],
        b = path[Math.min(path.length - 1, i + 1)];
      const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]],
        l = Math.hypot(d[0], d[1], d[2]) || 1;
      const o = [
        (d[1] * side[2] - d[2] * side[1]) / l,
        (d[2] * side[0] - d[0] * side[2]) / l,
        (d[0] * side[1] - d[1] * side[0]) / l,
      ];
      const q = (s: number, k: number): V3 =>
        [0, 1, 2].map((j) => p[j] + side[j] * s * w * 0.5 + o[j] * k * t * 0.5) as V3;
      return [q(-1, -1), q(1, -1), q(1, 1), q(-1, 1)];
    });
    for (let i = 0; i + 1 < ring.length; i++) this.loft(ring[i], ring[i + 1], part, 0);
    return this;
  }

  /** A lens lying along x: the arc of a circle about (y, z 0), from foot to foot. */
  barrel(hx: number, y: number, r: number, seg: number): this {
    const at = (i: number, x: number): [V3, V3] => {
      const a = (i / seg) * Math.PI,
        c = Math.cos(a),
        s = Math.sin(a);
      return [
        [x, y + r * s, r * c],
        [0, s, c],
      ];
    };
    for (let i = 0; i < seg; i++) {
      const [a, na] = at(i, -hx),
        [b, nb] = at(i + 1, -hx),
        [c] = at(i + 1, hx),
        [d] = at(i, hx);
      this.tri([a, b, c], [na, nb, nb], LENS);
      this.tri([a, c, d], [na, nb, na], LENS);
    }
    return this;
  }

  done(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute("aPart", new THREE.Float32BufferAttribute(this.part, 1));
    return g;
  }
}

const around = (n: number, r: number, off: number, f: (x: number, z: number, a: number) => void): void => {
  for (let i = 0; i < n; i++) {
    const a = ((i + off) / n) * Math.PI * 2;
    f(Math.sin(a) * r, Math.cos(a) * r, a);
  }
};

/** A cast disc with a dished shoulder, a glass dome in its seat, four ribs that take the wheels off the glass. */
function stud(): THREE.BufferGeometry {
  const s = new Shape();
  s.lathe(
    [
      [0.18, -0.01],
      [0.18, 0.009],
      [0.171, 0.017],
      [0.142, 0.021],
      [0.118, 0.05],
      [0.107, 0.056],
      [0.097, 0.056],
      [0.093, 0.044],
    ],
    20,
    CAST,
  );
  s.lathe(
    [
      [0.093, 0.046],
      [0.082, 0.066],
      [0.06, 0.082],
      [0.032, 0.09],
      [0, 0.092],
    ],
    16,
    LENS,
    true,
  );
  around(4, 1, 0.5, (x, z) => {
    const bar = (r: number, y: number): V3 => [x * r, y, z * r];
    s.bar([bar(0.168, 0.014), bar(0.13, 0.054), bar(0.104, 0.077), bar(0.076, 0.085)], [z, 0, -x], 0.021, 0.016, CAST);
  });
  around(4, 0.156, 0, (x, z) => s.bolt(x, 0.018, z, 0.0105));
  return s.done();
}
const studFar = () =>
  new Shape()
    .lathe(
      [
        [0.18, 0],
        [0.171, 0.017],
        [0.118, 0.05],
        [0.09, 0.054],
      ],
      8,
      CAST,
    )
    .lathe(
      [
        [0.093, 0.05],
        [0.06, 0.082],
        [0, 0.092],
      ],
      8,
      LENS,
      true,
    )
    .done();

/** Two cast shoulders on a foot plate, a ribbed barrel of glass between them under two hoops. */
function marker(): THREE.BufferGeometry {
  const s = new Shape();
  s.block(-0.27, 0.27, -0.01, 0.014, -0.1, 0.1, 0.005, CAST);
  // the gasket and the trough the glass sits in
  s.block(-0.15, 0.15, 0.014, 0.022, -0.088, 0.088, 0.003, RUBBER);
  s.block(-0.145, 0.145, 0.022, 0.044, -0.08, 0.08, 0.008, CAST);
  const section = (x: number, k: number): V3[] =>
    [
      [-0.088, 0.014],
      [-0.088, 0.046],
      [-0.054, 0.108],
      [0.054, 0.108],
      [0.088, 0.046],
      [0.088, 0.014],
    ].map(([z, y]) => [x, 0.014 + (y - 0.014) * k, z * (0.5 + 0.5 * k)]);
  for (const d of [-1, 1]) {
    s.loft(section(d * 0.128, 0.94), section(d * 0.136, 1), CAST, 1);
    s.loft(section(d * 0.136, 1), section(d * 0.172, 1), CAST, 0);
    s.loft(section(d * 0.172, 1), section(d * 0.206, 0.62), CAST, 2);
    for (const z of [-0.062, 0.062]) s.bolt(d * 0.242, 0.014, z, 0.0125);
    s.bar(
      Array.from({ length: 9 }, (_, i): V3 => {
        const a = (i / 8) * Math.PI;
        return [d * 0.046, 0.04 + 0.071 * Math.sin(a), 0.073 * Math.cos(a)];
      }),
      [1, 0, 0],
      0.013,
      0.01,
      STEEL,
    );
  }
  s.barrel(0.132, 0.042, 0.058, 10);
  return s.done();
}
const markerFar = () => {
  const s = new Shape().block(-0.27, 0.27, 0, 0.014, -0.1, 0.1, 0.004, CAST);
  for (const d of [-1, 1])
    s.block(Math.min(d * 0.13, d * 0.2), Math.max(d * 0.13, d * 0.2), 0.014, 0.106, -0.08, 0.08, 0.03, CAST);
  return s.barrel(0.132, 0.03, 0.068, 5).done();
};

/** A bell of painted cast iron on a bolted flange, a tall fresnel glass, a cage of four bars with a ring and a cap. */
function beacon(): THREE.BufferGeometry {
  const s = new Shape();
  s.lathe(
    [
      [0.2, -0.01],
      [0.2, 0.012],
      [0.193, 0.019],
      [0.15, 0.021],
    ],
    16,
    CAST,
  );
  s.lathe(
    [
      [0.152, 0.02],
      [0.147, 0.04],
      [0.128, 0.078],
      [0.12, 0.084],
    ],
    16,
    PAINT,
  );
  s.lathe(
    [
      [0.12, 0.084],
      [0.12, 0.1],
      [0.112, 0.106],
      [0.095, 0.106],
    ],
    16,
    RUBBER,
  );
  s.lathe(
    [
      [0.094, 0.104],
      [0.099, 0.12],
      [0.099, 0.205],
      [0.09, 0.238],
      [0.064, 0.262],
      [0.03, 0.271],
      [0, 0.272],
    ],
    16,
    LENS,
    true,
  );
  around(4, 1, 0.5, (x, z) => {
    const p = (r: number, y: number): V3 => [x * r, y, z * r];
    s.bar(
      [p(0.143, 0.045), p(0.13, 0.1), p(0.13, 0.21), p(0.115, 0.255), p(0.08, 0.283), p(0.035, 0.293)],
      [z, 0, -x],
      0.016,
      0.012,
      STEEL,
    );
  });
  s.lathe(
    [
      [0.125, 0.158],
      [0.136, 0.158],
      [0.136, 0.172],
      [0.125, 0.172],
    ],
    16,
    STEEL,
  );
  s.lathe(
    [
      [0, 0.278],
      [0.05, 0.283],
      [0.054, 0.291],
      [0.044, 0.303],
      [0, 0.308],
    ],
    12,
    PAINT,
  );
  around(6, 0.173, 0.25, (x, z) => s.bolt(x, 0.02, z, 0.012));
  return s.done();
}
const beaconFar = () =>
  new Shape()
    .lathe(
      [
        [0.2, 0],
        [0.193, 0.019],
        [0.15, 0.021],
      ],
      8,
      CAST,
    )
    .lathe(
      [
        [0.15, 0.021],
        [0.12, 0.1],
        [0.095, 0.106],
      ],
      8,
      PAINT,
    )
    .lathe(
      [
        [0.099, 0.106],
        [0.099, 0.205],
        [0.05, 0.28],
      ],
      8,
      LENS,
      true,
    )
    .lathe(
      [
        [0.056, 0.276],
        [0.05, 0.3],
        [0, 0.308],
      ],
      8,
      PAINT,
    )
    .done();

/** A 2 m length of light line: a cast channel on a bolted flange, a half-round opal diffuser, end caps where it meets the
 * next, straps over the joints of its lights. */
function bar(): THREE.BufferGeometry {
  const s = new Shape();
  s.block(-0.98, 0.98, -0.01, 0.013, -0.13, 0.13, 0.004, CAST);
  s.block(-0.975, 0.975, 0.013, 0.045, -0.092, 0.092, 0.01, CAST);
  s.barrel(0.93, 0.04, 0.078, 10);
  for (const d of [-1, 1]) {
    s.block(Math.min(d * 0.915, d * 0.975), Math.max(d * 0.915, d * 0.975), 0.04, 0.13, -0.088, 0.088, 0.022, CAST);
    s.bar(
      Array.from({ length: 9 }, (_, i): V3 => {
        const a = (i / 8) * Math.PI;
        return [d * 0.31, 0.036 + 0.088 * Math.sin(a), 0.09 * Math.cos(a)];
      }),
      [1, 0, 0],
      0.028,
      0.01,
      STEEL,
    );
    for (const x of [0.31, 0.88]) for (const z of [-0.111, 0.111]) s.bolt(d * x, 0.012, z, 0.011);
  }
  return s.done();
}
const barFar = () => {
  const s = new Shape().block(-0.98, 0.98, 0, 0.045, -0.12, 0.12, 0.02, CAST).barrel(0.93, 0.035, 0.083, 5);
  for (const d of [-1, 1])
    s.block(Math.min(d * 0.915, d * 0.975), Math.max(d * 0.915, d * 0.975), 0.04, 0.13, -0.088, 0.088, 0.022, CAST);
  return s.done();
};

/** Near and far shapes, made once. */
let shapes: Record<LampKind, [THREE.BufferGeometry, THREE.BufferGeometry]> | null = null;
export const lampShapes = () =>
  (shapes ??= {
    stud: [stud(), studFar()],
    marker: [marker(), markerFar()],
    beacon: [beacon(), beaconFar()],
    bar: [bar(), barFar()],
  });

/** One lamp's numbers, as the instance attributes i0 .. i5 hold them. */
export const STRIDE = 24;
const INSTANCE = /* glsl */ `
attribute vec4 i0; // foot, size
attribute vec4 i1; // out of the surface, its own moment
attribute vec4 i2; // out over the drop, how far that is (negative: as far the other way too)
attribute vec4 i3; // the glass's colour, 1 = it pulses, + 2 = lit by day too
attribute vec4 i4; // light on it, its share of the key light
attribute vec4 i5; // kind, how far the floor is under its foot, its pool's reach, the height of its light
uniform float time;
uniform vec4 dyLamp;
/** How much of it burns: from dusk, each at its own moment, with a stutter as it strikes (as the arena's lenses). */
float burning() {
  float always = step(1.5, i3.w);
  float x = (dyLamp.x * 1.12 - i1.w * 0.9) * 16.0;
  float on = clamp(x, 0.0, 1.0) * (x > 0.0 && x < 1.0 ? step(0.45, fract(time * 7.0 + i1.w * 3.0)) : 1.0);
  float beat = 0.5 + 0.5 * sin(time * 2.4 + i1.w * 1.5);
  on = max(on, 0.75 * always);
  return on * mix(1.0, 0.55 + 0.45 * beat * beat * (3.0 - 2.0 * beat), i3.w - 2.0 * always);
}`;

export interface LampUniforms {
  [k: string]: THREE.IUniform;
  time: { value: number };
  /** 1 / exposure: a level on the finished picture in the scene's numbers. */
  uLevel: { value: number };
  /** Metres a pixel covers at 1 m. */
  uPx: { value: number };
  keyCol: { value: THREE.Color };
  keyDir: { value: THREE.Vector3 };
  fogCol: { value: THREE.Color };
  fogDensity: { value: number };
}

/** Housing and glass. */
export function lampMaterial(u: LampUniforms, metal: THREE.Color): THREE.ShaderMaterial {
  const m = new THREE.ShaderMaterial({
    uniforms: { ...u, dyLamp: DAY_U.dyLamp, uCar: MOMENT_U.uCar, uCarF: MOMENT_U.uCarF, uMetal: { value: metal } },
    vertexShader: /* glsl */ `
${INSTANCE}
attribute float aPart;
uniform vec4 uCar[4]; uniform vec3 uCarF[4];
varying vec3 vQ; varying vec3 vN; varying vec3 vE; varying vec3 vUp; varying vec3 vOut;
varying vec4 vC; varying vec4 vL; varying vec3 vK; varying float vD;
void main() {
  vec3 side = cross(i1.xyz, i2.xyz);
  mat3 R = mat3(side, i1.xyz, i2.xyz);
  vec3 w = i0.xyz + R * (position * i0.w);
  vec3 e = cameraPosition - w;
  vD = length(e);
  vQ = position; vN = normal; vE = e * R; vUp = i1.xyz; vOut = i2.xyz;
  // cat's eyes: a headlight's beam comes back the way it came
  float back = 0.0;
  vec3 v = e / vD;
  for (int i = 0; i < 4; i++) {
    vec3 l = uCar[i].xyz - w;
    float r = length(l);
    l /= max(r, 0.01);
    back += step(0.5, uCar[i].w) * smoothstep(0.8, 0.97, -dot(l, uCarF[i])) * pow(max(dot(l, v), 0.0), 30.0) * smoothstep(75.0, 15.0, r);
  }
  vC = vec4(i3.rgb, burning());
  vL = i4;
  vK = vec3(aPart, i5.x, min(back, 1.0) * (0.25 + 0.75 * dyLamp.x));
  gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
}`,
    fragmentShader: /* glsl */ `
uniform vec3 uMetal; uniform vec3 keyCol; uniform vec3 keyDir; uniform vec3 fogCol; uniform float fogDensity; uniform float uLevel;
varying vec3 vQ; varying vec3 vN; varying vec3 vE; varying vec3 vUp; varying vec3 vOut;
varying vec4 vC; varying vec4 vL; varying vec3 vK; varying float vD;
float grit(vec3 p) { p = floor(p * 190.0); return fract(sin(dot(p, vec3(12.98, 78.23, 37.72))) * 43758.5); }
/** Light of a diode at c on the ray q + t d. */
float diode(vec3 q, vec3 d, vec3 c, float s) {
  vec3 k = c - q;
  vec3 o = k - d * dot(k, d);
  return s * s / (dot(o, o) + s * s);
}
void main() {
  vec3 n = normalize(vN), v = normalize(vE);
  mat3 R = mat3(cross(vUp, vOut), vUp, vOut);
  vec3 L = keyDir * R, up = vec3(0.0, 1.0, 0.0) * R;
  float part = floor(vK.x + 0.5), kind = floor(vK.y + 0.5);
  float nv = max(dot(n, v), 0.0), nl = max(dot(n, L), 0.0);
  vec3 key = keyCol * vL.w;
  vec3 sky = vL.rgb * (0.62 + 0.38 * dot(n, up));
  vec3 h = normalize(L + v);
  vec3 c;
  if (part != 1.0) {
    // cast aluminium, zinc bolts, rubber, enamel; dirt low down and in the seat of the glass
    vec3 a = part == 0.0 ? uMetal * (0.86 + 0.28 * grit(vQ)) : part == 2.0 ? uMetal * 1.25 : part == 3.0 ? vec3(0.018) : vec3(0.34, 0.17, 0.01);
    float gloss = part == 3.0 ? 0.1 : part == 4.0 ? 0.6 : 0.8;
    a *= 0.55 + 0.45 * smoothstep(-0.005, 0.03, vQ.y);
    vec3 r = reflect(-v, n);
    c = a * (sky + key * nl);
    c += mix(vec3(0.12), uMetal, 0.6) * gloss * (vL.rgb * smoothstep(-0.1, 0.9, dot(r, up)) * (0.25 + 0.75 * pow(1.0 - nv, 3.0)) + key * pow(max(dot(n, h), 0.0), 36.0) * 1.2);
    // what the glass throws on its own housing
    vec3 to = vec3(kind == 1.0 ? clamp(vQ.x, -0.1, 0.1) : kind == 3.0 ? clamp(vQ.x, -0.9, 0.9) : 0.0, kind == 2.0 ? clamp(vQ.y, 0.13, 0.22) : 0.085, 0.0) - vQ;
    float t2 = dot(to, to);
    c += a * vC.rgb * vC.a * uLevel * ${glsl(GLOW.stud)} * 2.6 * max(0.25 + 0.75 * dot(n, to) / sqrt(t2 + 1e-5), 0.0) * 0.006 / (t2 + 0.006);
  } else {
    // the ray bent into the glass, through the prisms cut on its inside
    vec3 f = n;
    float cut;
    if (kind == 0.0) { float a = atan(vQ.x, vQ.z) * 16.0 / 6.2832; cut = abs(fract(a) - 0.5) * 2.0; f += 0.34 * (cut - 0.5) * normalize(vec3(vQ.z, 0.0, -vQ.x) + 1e-4) * smoothstep(0.02, 0.06, length(vQ.xz)); }
    else if (kind == 1.0) { cut = abs(fract(vQ.x * 62.0) - 0.5) * 2.0; f.x += 0.4 * (cut - 0.5); }
    else if (kind == 3.0) { cut = abs(fract(atan(vQ.y - 0.04, vQ.z) * 5.0) - 0.5) * 2.0; f.yz += 0.12 * (cut - 0.5); }
    else { cut = abs(fract(vQ.y * 58.0) - 0.5) * 2.0; f.y += 0.5 * (cut - 0.5); }
    vec3 d = normalize(-v - f * 0.85);
    float core, y0 = kind == 2.0 ? 0.1 : kind == 1.0 ? 0.03 : 0.035;
    if (kind == 0.0) core = diode(vQ, d, vec3(0.0, 0.055, 0.0), 0.026);
    else if (kind == 1.0) core = max(diode(vQ, d, vec3(-0.085, 0.062, 0.0), 0.017), max(diode(vQ, d, vec3(0.0, 0.062, 0.0), 0.017), diode(vQ, d, vec3(0.085, 0.062, 0.0), 0.017)));
    else if (kind == 3.0) core = 0.62 * diode(vQ, d, vec3((floor(vQ.x / 0.124) + 0.5) * 0.124, 0.06, 0.0), 0.045);
    else core = max(diode(vQ, d, vec3(0.0, 0.145, 0.0), 0.024), max(diode(vQ, d, vec3(0.0, 0.18, 0.0), 0.036), diode(vQ, d, vec3(0.0, 0.215, 0.0), 0.024)));
    // the reflector: a faceted silver bowl under the diodes
    vec3 b = vQ + d * ((y0 - vQ.y) / min(d.y, -0.12));
    float br = kind == 1.0 ? abs(b.z) : length(b.xz);
    float facet = kind == 1.0 ? 0.62 + 0.38 * step(0.5, fract(b.x * 36.0)) * step(0.5, fract(b.z * 40.0 + 0.5)) : 0.62 + 0.38 * step(0.5, fract(atan(b.x, b.z) * 12.0 / 6.2832 + step(0.045, br) * 0.5));
    float bowl = facet * (0.35 + 0.65 * smoothstep(0.0, 0.07, br)) / (1.0 + br * br * 160.0);
    // (opal: what is behind it hardly shows)
    if (kind == 3.0) bowl = 0.55;
    float rim = 1.0 - 0.6 * pow(1.0 - nv, 2.0);
    float lens = 0.8 + 0.2 * cut;
    // dull by day: daylight through coloured glass onto the bowl and back
    c = (vC.rgb * 0.26 + 0.02) * (0.16 + 0.9 * bowl) * lens * (vL.rgb + key * (0.35 + 0.65 * nl));
    // a trickle of current by day, the whole of it from dusk
    float on = 0.03 + 0.97 * vC.a;
    vec3 hot = mix(vC.rgb, vec3(1.0, 0.86, 0.62), 0.62 * core * core);
    c += uLevel * ${glsl(GLOW.stud)} * on * rim * (vC.rgb * (0.7 + 2.0 * bowl) * lens + hot * core * 5.0);
    c += uLevel * ${glsl(GLOW.stud)} * 2.4 * vK.z * vC.rgb * (0.4 + 0.6 * facet) * lens;
    // the sky and the sun on the glass itself
    c += vL.rgb * (0.05 + 0.75 * pow(1.0 - nv, 4.0)) * smoothstep(-0.2, 0.8, dot(reflect(-v, n), up));
    c += key * pow(max(dot(n, h), 0.0), 220.0) * 5.0;
  }
  float g = 1.0 - exp(-fogDensity * max(vD - 8.0, 0.0));
  gl_FragColor = vec4(mix(c, fogCol, part == 1.0 ? g * 0.7 : g), 1.0);
}`,
  });
  m.userData.day = "none";
  return m;
}

/** Two quads a lamp: its light on the surface round it (aQuad.z 0), its glow in the eye (1). */
export function glowShape(): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  const q: number[] = [];
  for (const k of [0, 1])
    for (const [x, y] of [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ])
      q.push(x, y, k);
  g.setAttribute("position", new THREE.Float32BufferAttribute(q, 3));
  g.setIndex([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7]);
  return g;
}

export function glowMaterial(u: LampUniforms): THREE.ShaderMaterial {
  const m = new THREE.ShaderMaterial({
    uniforms: { ...u, dyLamp: DAY_U.dyLamp },
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
    vertexShader: /* glsl */ `
${INSTANCE}
uniform float uPx; uniform float fogDensity;
varying vec3 vP; varying vec4 vC; varying vec4 vS;
void main() {
  float on = burning();
  vec3 lamp = i0.xyz + i1.xyz * i5.w * i0.w;
  vec3 e = cameraPosition - lamp;
  float d = length(e), air = exp(-0.6 * fogDensity * max(d - 8.0, 0.0));
  float over = dot(e / d, i1.xyz);
  vC = vec4(i3.rgb, 0.0);
  if (position.z < 0.5) {
    // on the surface, cut off where that ends
    vec2 q = position.xy * i5.z;
    float far = min(i2.w, i5.z);
    q.y = clamp(q.y, i2.w < 0.0 ? i2.w : -i5.z, abs(far));
    vP = vec3(i5.x > 2.5 ? 0.0 : q.x, q.y, 0.0);
    if (i5.x > 2.5) q.x = position.x * i0.w;
    vS = vec4(i5.z, i5.w * i0.w + i5.y, 0.0, 0.0);
    vC.a = on * air * smoothstep(95.0, 50.0, d) * smoothstep(0.0, 0.05, over);
    vec3 w = i0.xyz + cross(i1.xyz, i2.xyz) * q.x + i2.xyz * q.y + i1.xyz * (0.008 - i5.y);
    gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
  } else {
    // a point of light and the haze of it; from afar it holds its size on the screen for a while, and a few pixels always
    float line = step(2.5, i5.x), big = line > 0.5 ? 0.55 : i5.x > 1.5 ? 1.45 : 1.0;
    float r = big * 0.42 * clamp(d / 15.0, 1.0, 3.6);
    r = max(r, (5.0 - 1.5 * line) * d * uPx);
    // (toward the eye, so that the ground it stands on does not cut it; not for one seen from under its deck)
    float pull = min(0.25 * d, r + 0.25) * smoothstep(-0.01, 0.06, over);
    float k = 1.0 - pull / d;
    vec4 mv = viewMatrix * vec4(lamp, 1.0);
    mv.xyz *= k;
    if (line > 0.5) {
      // (a length of line: as long as it is, its haze to either side of it on the screen)
      vec3 along = mat3(viewMatrix) * cross(i1.xyz, i2.xyz);
      vec3 a = mv.xyz - along * i0.w * k, b = mv.xyz + along * i0.w * k;
      vec2 s = b.xy / min(b.z, -0.05) - a.xy / min(a.z, -0.05);
      s = length(s) > 1e-5 ? normalize(s) : vec2(1.0, 0.0);
      mv.xyz = position.x < 0.0 ? a : b;
      mv.xy += vec2(-s.y, s.x) * position.y * r * k;
    } else mv.xy += position.xy * r * k;
    vP = vec3(line > 0.5 ? 0.0 : position.x, position.y, 1.0);
    vS = vec4(0.0, 0.0, smoothstep(12.0, 38.0, d), 0.0);
    vC.a = on * air * mix(0.45, 1.0, smoothstep(4.0, 30.0, d)) * smoothstep(-0.5, 0.0, over);
    gl_Position = projectionMatrix * mv;
  }
  if (vC.a < 0.004) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}`,
    fragmentShader: /* glsl */ `
uniform float uLevel;
varying vec3 vP; varying vec4 vC; varying vec4 vS;
void main() {
  float r2 = dot(vP.xy, vP.xy);
  vec3 c;
  if (vP.z < 0.5) {
    float R2 = vS.x * vS.x, h2 = vS.y * vS.y + 0.012, w = max(1.0 - r2 / R2, 0.0);
    c = vC.rgb * ${glsl(GLOW.studPool)} * w * w * (0.8 * h2 / (r2 + h2) + 0.35 * exp(-r2 * 5.0 / R2));
  } else {
    float edge = max(1.0 - r2, 0.0);
    float haze = edge * edge * exp(-r2 * 4.0), point = exp(-r2 * 34.0);
    c = vC.rgb * ${glsl(GLOW.studHalo)} * haze + mix(vC.rgb, vec3(1.0, 0.86, 0.62), 0.35 * point) * point * vS.z * ${glsl(GLOW.stud * 3)};
  }
  gl_FragColor = vec4(c * vC.a * uLevel, 1.0);
}`,
  });
  m.userData.day = "none";
  return m;
}
