// The Lodge's gondola: one working lift from the wheel under the station's roof on the deck, out over the boundary wall, up the towers
// to the station under the summit and back. Scenery: nothing in the sim knows of it. Where every car is comes from the clock alone. The
// cars near the yard are the real model, the others a light one; which is which is sorted out here, a few numbers a frame.
import * as THREE from "three";
import { meshArrays } from "../../sim/arena.ts";
import { GONDOLA } from "../../sim/arenas/models/tundra.ts";
import { DAY_GLSL, DAY_ON_GLSL, DAY_U } from "../day/relight.ts";
import { loadImage } from "../images.ts";
import { airUniforms, type Air, type Builder, lin, mul, type Spark, type V3, wire } from "./kit.ts";
import { as } from "./envTex.ts";

/** The wheel over the deck (sim/arenas/lodgeDress.ts has its roof), the one under the summit; half the ropes' distance. */
const WHEEL: V3 = [92.6, 14.3, -1],
  HALF = 3.3;
/** Metres a second on the line and in the stations, and from one car to the next on the line. */
const FAST = 5,
  SLOW = 1.1,
  GAP = 36;

export interface LiftRoute {
  /** A lap in seconds, and where a car is t seconds into it: place, heading (x, z), how fast (0..1). */
  lap: number;
  cars: number;
  at(t: number, out: number[]): void;
  towers: { p: V3; g: number }[];
  dir: V3;
  side: V3;
  /** The two ropes, post to post. */
  ropes: V3[][];
  ends: [V3, V3];
}

export function liftRoute(top: V3, ground: (x: number, z: number) => number): LiftRoute {
  const dx = top[0] - WHEEL[0],
    dz = top[2] - WHEEL[2],
    L = Math.hypot(dx, dz);
  const dir: V3 = [dx / L, 0, dz / L],
    side: V3 = [-dir[2], 0, dir[0]];
  const on = (s: number): V3 => [WHEEL[0] + dir[0] * s, 0, WHEEL[2] + dir[2] * s];
  // the posts: the first close behind the wall, so that the cars are well over it; each as high as its hillside asks
  const marks = [0, 27, 84, 142, 200, 258, 314, 368, L];
  const posts = marks.map((s, i): V3 => {
    const p = on(s);
    const g = ground(p[0], p[2]);
    return [p[0], i === 0 ? WHEEL[1] : i === marks.length - 1 ? top[1] : Math.max(g + 15.5, i === 1 ? 23 : 0), p[2]];
  });
  const rope = (k: number): V3[] => posts.map((p) => [p[0] + side[0] * HALF * k, p[1], p[2] + side[2] * HALF * k]);
  // one loop: up, round the upper wheel, down, round the lower one; points a metre or two apart
  const pts: V3[] = [];
  const sag = (a: V3, b: V3) => {
    const n = Math.max(2, Math.round(Math.hypot(b[0] - a[0], b[2] - a[2]) / 3)),
      dip = 0.00032 * Math.hypot(b[0] - a[0], b[2] - a[2]) ** 2;
    for (let i = 0; i < n; i++) {
      const t = i / n;
      pts.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t - dip * 4 * t * (1 - t), a[2] + (b[2] - a[2]) * t]);
    }
  };
  const arc = (c: V3, k: number) => {
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI;
      const u = Math.cos(a) * HALF,
        v = Math.sin(a) * HALF * k;
      pts.push([c[0] + side[0] * u * k + dir[0] * v, c[1], c[2] + side[2] * u * k + dir[2] * v]);
    }
  };
  const up = rope(1),
    down = rope(-1).reverse();
  for (let i = 0; i + 1 < up.length; i++) sag(up[i], up[i + 1]);
  arc(posts[posts.length - 1], 1);
  for (let i = 0; i + 1 < down.length; i++) sag(down[i], down[i + 1]);
  arc(posts[0], -1);
  // seconds along it: slow about either wheel, as a lift whose cars let go of the rope
  const ends = [posts[0], posts[posts.length - 1]];
  const pace = (p: V3) => {
    const d = Math.min(...ends.map((e) => Math.hypot(p[0] - e[0], p[2] - e[2])));
    const k = Math.min(1, Math.max(0, (d - 6) / 16));
    return SLOW + (FAST - SLOW) * k * k * (3 - 2 * k);
  };
  const T = [0];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i],
      b = pts[(i + 1) % pts.length];
    T.push(T[i] + Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) / (0.5 * (pace(a) + pace(b))));
  }
  const lap = T[pts.length];
  return {
    lap,
    cars: Math.round(lap / (GAP / FAST)),
    at(t, out) {
      t = ((t % lap) + lap) % lap;
      let a = 0,
        b = pts.length;
      while (b - a > 1) {
        const m = (a + b) >> 1;
        if (T[m] <= t) a = m;
        else b = m;
      }
      const k = (t - T[a]) / (T[a + 1] - T[a]),
        p = pts[a],
        q = pts[(a + 1) % pts.length],
        r = pts[(a + 2) % pts.length];
      // (headings eased from one piece into the next)
      const hx = (q[0] - p[0]) * (1 - k) + (r[0] - q[0]) * k,
        hz = (q[2] - p[2]) * (1 - k) + (r[2] - q[2]) * k,
        h = Math.hypot(hx, hz) || 1;
      for (let i = 0; i < 3; i++) out[i] = p[i] + (q[i] - p[i]) * k;
      out[3] = hx / h;
      out[4] = hz / h;
      out[5] = (pace(p) - SLOW) / (FAST - SLOW);
    },
    towers: posts.slice(1, -1).map((p) => ({ p, g: ground(p[0], p[2]) })),
    dir,
    side,
    ropes: [rope(1), rope(-1)],
    ends: [posts[0], posts[posts.length - 1]],
  };
}

/** What stands still of it: towers on lattice legs with their sheaves, the ropes. Lamps go into `lights`. */
export function liftWorks(b: Builder, R: LiftRoute, lights: Spark[]): void {
  const steel = as("galv", [0.2, 0.215, 0.23]),
    dark = lin("#2a2e36"),
    red: V3 = [0.3, 0.04, 0.025],
    snow = as("snow", [0.74, 0.79, 0.86]);
  const { side: s, dir: d } = R;
  for (const { p, g } of R.towers) {
    const at = (u: number, y: number, v = 0): V3 => [p[0] + s[0] * u + d[0] * v, y, p[2] + s[2] * u + d[2] * v];
    // a tube on a concrete foot, a ladder, the yoke, a battery of wheels under either rope
    b.tube(at(0, g - 1.5), at(0, p[1] + 0.5), 0.55, 10, steel);
    b.box(p[0], g - 1, p[2], 2.4, 1.7, 2.4, 0, as("concrete", [0.36, 0.37, 0.38]));
    b.bar(at(-HALF - 0.9, p[1] + 0.55), at(HALF + 0.9, p[1] + 0.55), 0.42, steel, true);
    b.bar(at(-HALF - 0.9, p[1] + 0.82), at(HALF + 0.9, p[1] + 0.82), 0.3, snow, true);
    for (const k of [-1, 1]) {
      b.bar(at(k * 0.4, p[1] - 1.6), at(k * (HALF - 0.4), p[1] + 0.4), 0.2, steel, true);
      b.bar(at(k * HALF, p[1] + 0.2, -1.7), at(k * HALF, p[1] + 0.2, 1.7), 0.2, red, true);
      for (const v of [-1.5, -0.75, 0, 0.75, 1.5]) b.box(...at(k * HALF, p[1] - 0.2, v), 0.18, 0.34, 0.5, Math.atan2(d[0], d[2]), dark); // prettier-ignore
    }
    for (let y = g + 1; y < p[1] - 0.5; y += 0.8) b.bar(at(-0.3, y, 0.66), at(0.3, y, 0.66), 0.06, dark, true);
    lights.push({ p0: at(0, p[1] - 1.3, 0.8), col: mul(lin("#ffc888"), 2.6), size: 1 });
  }
  for (const r of R.ropes)
    for (let i = 0; i + 1 < r.length; i++) {
      const l = Math.hypot(r[i + 1][0] - r[i][0], r[i + 1][2] - r[i][2]);
      wire(b, r[i], r[i + 1], 0.00032 * l * l, 0.075, mul(dark, 0.6), Math.max(3, Math.round(l / 12)));
    }
  // the wheel over the deck on its beam from the machine house
  const w = R.ends[0];
  b.bar([w[0] + 8.5, w[1] + 1.5, w[2]], [w[0] - 1, w[1] + 1.5, w[2]], 0.5, steel, true);
  b.bar([w[0], w[1] + 1.5, w[2]], [w[0], w[1] - 0.3, w[2]], 0.4, steel, true);
}

const VERT = /* glsl */ `
  attribute vec4 aO; attribute vec4 aD;
  #ifdef SKIN
  varying vec2 vU;
  #else
  attribute vec3 aCol; varying vec3 vC; attribute float aWheel; uniform vec4 uWheel;
  #endif
  varying vec3 vN; varying vec3 vW;
  void main() {
    // (hung from the rope: it swings about it, along its way and across)
    vec3 f = vec3(aD.x, 0.0, aD.y), r = vec3(f.z, 0.0, -f.x), q = position, m = normal;
    float a = aD.z, b = aD.w;
    q.yz = mat2(cos(a), sin(a), -sin(a), cos(a)) * q.yz; m.yz = mat2(cos(a), sin(a), -sin(a), cos(a)) * m.yz;
    q.xy = mat2(cos(b), sin(b), -sin(b), cos(b)) * q.xy; m.xy = mat2(cos(b), sin(b), -sin(b), cos(b)) * m.xy;
    vW = aO.xyz + r * q.x + vec3(0.0, q.y, 0.0) + f * q.z;
    vN = r * m.x + vec3(0.0, m.y, 0.0) + f * m.z;
    #ifdef SKIN
    vU = uv;
    #else
    vC = aCol;
    #endif
    #ifndef SKIN
    // (the wheel over the deck comes with the first of them: once, in its own place)
    if (aWheel > 0.5) {
      float c = cos(uWheel.w), s = sin(uWheel.w);
      vW = gl_InstanceID == 0 ? uWheel.xyz + vec3(c * position.x - s * position.z, position.y, s * position.x + c * position.z) : uWheel.xyz;
      vN = vec3(c * normal.x - s * normal.z, normal.y, s * normal.x + c * normal.z);
    }
    #endif
    gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0);
  }`;
const FRAG = /* glsl */ `
  uniform vec3 fogCol; uniform vec3 hazeCol; uniform float fogDensity;
  ${DAY_GLSL}
  ${DAY_ON_GLSL}
  #ifdef SKIN
  uniform sampler2D map; varying vec2 vU;
  #else
  varying vec3 vC;
  #endif
  varying vec3 vN; varying vec3 vW;
  void main() {
    vec3 n = normalize(vN), glow = vec3(0.0);
    #ifdef SKIN
    vec4 t = texture2D(map, vU);
    vec3 c = t.rgb; glow = t.rgb * vec3(1.1, 0.95, 0.75) * (1.0 - t.a) * 3.2;
    #else
    vec3 c = vC;
    if (vC.b > vC.r && vC.r < 0.04) glow = vec3(1.0, 0.66, 0.32) * 1.5;
    #endif
    // (under the station's roof its lamps light them, at every hour)
    float roof = smoothstep(104.0, 99.0, vW.x);
    vec3 e = mix(dayOn(n), vec3(0.24, 0.28, 0.36) * (0.7 + 0.3 * n.y), dyKey.w);
    e = mix(e, e * 0.35 + vec3(0.95, 0.66, 0.4) * (0.5 + 0.4 * n.y), roof);
    c = c * e + glow * max(dyLamp.y, 0.35 * roof);
    float d = length(vW - cameraPosition);
    gl_FragColor = vec4(mix(c, mix(fogCol, hazeCol, smoothstep(120.0, 600.0, d)), 1.0 - exp(-fogDensity * max(d - 8.0, 0.0))), 1.0);
  }`;

/** A light car, its wheel: boxes in one geometry. y from the rope down. */
function simple(): { pos: number[]; nor: number[]; col: number[] } {
  const pos: number[] = [],
    nor: number[] = [],
    col: number[] = [];
  const box = (y: number, h: number, w0: number, w1: number, d0: number, d1: number, k: V3, ox = 0, oz = 0) => {
    const P = (sx: number, t: number, sz: number): V3 => [ox + (sx * (t ? w1 : w0)) / 2, y + t * h, oz + (sz * (t ? d1 : d0)) / 2]; // prettier-ignore
    const F: [V3, V3, V3, V3, V3][] = [
      [P(-1, 0, 1), P(1, 0, 1), P(1, 1, 1), P(-1, 1, 1), [0, 0, 1]],
      [P(1, 0, -1), P(-1, 0, -1), P(-1, 1, -1), P(1, 1, -1), [0, 0, -1]],
      [P(1, 0, 1), P(1, 0, -1), P(1, 1, -1), P(1, 1, 1), [1, 0, 0]],
      [P(-1, 0, -1), P(-1, 0, 1), P(-1, 1, 1), P(-1, 1, -1), [-1, 0, 0]],
      [P(-1, 1, 1), P(1, 1, 1), P(1, 1, -1), P(-1, 1, -1), [0, 1, 0]],
      [P(-1, 0, -1), P(1, 0, -1), P(1, 0, 1), P(-1, 0, 1), [0, -1, 0]],
    ];
    for (const [a, b, d, e, n] of F)
      for (const v of [a, b, d, a, d, e]) (pos.push(...v), nor.push(...n), col.push(...k));
  };
  const red: V3 = [0.42, 0.035, 0.02],
    glass: V3 = [0.03, 0.045, 0.06],
    iron: V3 = [0.25, 0.26, 0.27],
    snow: V3 = [0.72, 0.77, 0.84];
  box(-4.4, 0.4, 1.7, 2.1, 2.4, 3, red);
  box(-4, 0.75, 2.1, 2.15, 3, 3.1, red);
  box(-3.25, 0.9, 2.08, 1.95, 3, 2.85, glass);
  for (const x of [-1, 1]) for (const z of [-1, 0, 1]) box(-3.25, 0.9, 0.12, 0.12, 0.14, 0.14, red, x * 1.01, z * 1.44);
  box(-2.35, 0.2, 2.2, 1.9, 3.1, 2.7, red);
  box(-2.15, 0.14, 1.9, 1.3, 2.7, 2, snow);
  box(-2.05, 2, 0.12, 0.12, 0.14, 0.14, iron);
  box(-0.12, 0.26, 0.3, 0.3, 0.9, 0.9, iron);
  return { pos, nor, col };
}

const NEAR = 9;
/** The cars, the lower wheel turning. `update` puts everything where it is at time t. */
export function liftCars(R: LiftRoute, air: Air, lite: boolean): { root: THREE.Group; update(t: number): void } {
  const root = new THREE.Group();
  const near = lite ? 0 : NEAR;
  const N = R.cars;
  const inst = (g: THREE.InstancedBufferGeometry, n: number) => {
    const o = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4),
      d = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4);
    o.setUsage(THREE.DynamicDrawUsage);
    d.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute("aO", o);
    g.setAttribute("aD", d);
    g.instanceCount = n;
    return { o, d };
  };
  const mesh = (g: THREE.BufferGeometry, defines: Record<string, string>, uniforms: Record<string, THREE.IUniform>) => {
    const m = new THREE.Mesh(
      g,
      new THREE.ShaderMaterial({
        defines,
        uniforms: { ...airUniforms(air), ...DAY_U, ...uniforms },
        vertexShader: VERT,
        fragmentShader: FRAG,
      }),
    );
    m.frustumCulled = false;
    root.add(m);
    return m;
  };
  const far = new THREE.InstancedBufferGeometry(),
    S = simple(),
    cars = S.pos.length / 3;
  // the wheel, lying flat, turning as the rope runs: in the same draw (VERT)
  const turning = { value: new THREE.Vector4() };
  {
    const { pos, nor, col } = S;
    const K = 28,
      y: V3 = [0.46, 0.32, 0.06];
    const tri = (q: V3[], n: V3, c: V3) => { for (const v of [q[0], q[1], q[2], q[0], q[2], q[3]]) (pos.push(...v), nor.push(...n), col.push(...c)); }; // prettier-ignore
    const at = (i: number, r: number, h: number): V3 => [
      Math.cos((i / K) * 6.2832) * r,
      h,
      Math.sin((i / K) * 6.2832) * r,
    ];
    for (let i = 0; i < K; i++) {
      const n = at(i + 0.5, 1, 0);
      tri([at(i, HALF, -0.16), at(i, HALF, 0.16), at(i + 1, HALF, 0.16), at(i + 1, HALF, -0.16)], n, y);
      tri([at(i, HALF, -0.16), at(i + 1, HALF, -0.16), at(i + 1, HALF - 0.4, -0.16), at(i, HALF - 0.4, -0.16)], [0, -1, 0], y); // prettier-ignore
      tri([at(i, HALF - 0.4, -0.16), at(i + 1, HALF - 0.4, -0.16), at(i + 1, HALF - 0.4, 0.16), at(i, HALF - 0.4, 0.16)], [-n[0], 0, -n[2]], y); // prettier-ignore
    }
    for (let i = 0; i < K; i += 4) {
      const a = (i / K) * 6.2832,
        c = Math.cos(a),
        s = Math.sin(a),
        w = 0.13;
      tri([[-s * w, -0.1, c * w], [c * HALF - s * w, -0.1, s * HALF + c * w], [c * HALF + s * w, -0.1, s * HALF - c * w], [s * w, -0.1, -c * w]], [0, -1, 0], y); // prettier-ignore
    }
  }
  far.setAttribute("position", new THREE.Float32BufferAttribute(S.pos, 3));
  far.setAttribute("normal", new THREE.Float32BufferAttribute(S.nor, 3));
  far.setAttribute("aCol", new THREE.Float32BufferAttribute(S.col, 3));
  far.setAttribute("aWheel", new THREE.Float32BufferAttribute(S.pos.slice(0, S.pos.length / 3).map((_, i) => (i < cars ? 0 : 1)), 1)); // prettier-ignore
  const A = inst(far, N);
  const light = mesh(far, {}, { uWheel: turning });
  (light.material as THREE.ShaderMaterial).side = THREE.DoubleSide;
  light.name = "lift cars";
  // the model for the few that are in the yard
  const map = { value: null as THREE.Texture | null };
  let B: ReturnType<typeof inst> | null = null,
    heavy: THREE.Mesh | null = null;
  if (near) {
    const a = meshArrays(GONDOLA);
    let y1 = -1e9;
    for (let i = 1; i < a.pos.length; i += 3) y1 = Math.max(y1, a.pos[i]);
    const p = a.pos.slice();
    for (let i = 1; i < p.length; i += 3) p[i] -= y1 - 0.12;
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(p, 3));
    g.setAttribute("normal", new THREE.BufferAttribute(a.nrm, 3));
    g.setAttribute("uv", new THREE.BufferAttribute(a.uv, 2));
    g.setIndex(new THREE.BufferAttribute(a.idx, 1));
    B = inst(g, near);
    heavy = mesh(g, { SKIN: "" }, { map });
    heavy.name = "lift cars near";
    heavy.visible = false;
    if (typeof document !== "undefined")
      void loadImage("models/arena/tundra.webp", { srgb: true, aniso: 4, arena: true }).then((t) => (map.value = t));
  }
  for (const o of root.children) ((o as THREE.Mesh).userData.day = "none", ((o as THREE.Mesh).material as THREE.Material).userData.day = "none"); // prettier-ignore

  const q = [0, 0, 0, 0, 0, 0];
  const update = (t: number) => {
    let n = 0,
      m = 0;
    for (let i = 0; i < N; i++) {
      R.at(t + (i * R.lap) / N, q);
      const out = q[5];
      // (they swing with the wind out on the line, and when they are slowed)
      const a = out * 0.035 * Math.sin(t * 0.9 + i * 2.4) + 0.05 * out * (1 - out) * 4 * Math.sin(t * 1.7 + i),
        b = out * 0.03 * Math.sin(t * 0.63 + i * 1.3);
      const yard = q[0] < 138 && B && m < near;
      const to = yard ? B! : A,
        k = (yard ? m++ : n++) * 4;
      to.o.array.set([q[0], q[1], q[2], 0], k);
      to.d.array.set([q[3], q[4], a, b], k);
    }
    far.instanceCount = n;
    if (heavy) {
      heavy.visible = m > 0 && !!map.value;
      (heavy.geometry as THREE.InstancedBufferGeometry).instanceCount = m;
      B!.o.needsUpdate = B!.d.needsUpdate = true;
    }
    const w = R.ends[0],
      turn = (t * SLOW) / HALF;
    turning.value.set(w[0], w[1] + 0.02, w[2], turn);
    for (const s of [A]) s.o.needsUpdate = s.d.needsUpdate = true;
  };
  update(0);
  return { root, update };
}
