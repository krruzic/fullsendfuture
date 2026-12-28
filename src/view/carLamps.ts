// A car's lamps (data/carlights.json, measured on the models by tools/blender/car_lamps.py; docs/handoff/carlights.md):
// how bright they are now (headlights with the arena's lamps, tail lights brighter on the brakes, white when it backs up,
// flashing for a moment on a wreck), the uniforms by which the body's own shader lights its lenses (src/view/carPaint.ts),
// a halo at each, the red they lay on the road behind, and where the beams start (src/view/arenaLights.ts).
import * as THREE from "three";
import DATA from "../../data/carlights.json" with { type: "json" };
import { GLOW } from "./glow.ts";

export interface Lamp {
  kind: "head" | "tail" | "reverse";
  /** 2: a pair, `at` is the left one; 1: one in the middle. */
  n: 1 | 2;
  at: number[];
  half: number[];
  z: number[];
  round: number;
  slope: number;
  way: number[];
  lens: "flutes" | "bowl" | "bar" | "grid" | "slats" | "blade";
  made?: boolean;
}
interface CarLights {
  light: "warm" | "cool";
  lamps: Lamp[];
}

const KINDS = ["head", "tail", "reverse"],
  LENSES = ["flutes", "bowl", "bar", "grid", "slats", "blade"];
/** The most lamps (pairs) a car has; the shader's table. */
export const LAMPS = 4;
const COLORS = { warm: [1, 0.84, 0.6], cool: [0.8, 0.91, 1] };
const RED = [1, 0.035, 0.012],
  WHITE = [1, 0.95, 0.86];

export const lightsOf = (id: string): CarLights =>
  (DATA as unknown as Record<string, CarLights>)[id] ?? { light: "warm", lamps: [] };

/** The body shader's: where each lens is, the headlights' colour, how bright (head, tail, reverse; w: how dark it is out,
 * 0..1). On a display car they glow softly. */
export function lampUniforms(id: string) {
  const { light, lamps } = lightsOf(id);
  const v = (f: (l: Lamp) => number[]) =>
    Array.from({ length: LAMPS }, (_, i) => new THREE.Vector4(...(lamps[i] ? f(lamps[i]) : [0, 0, 0, 0])));
  return {
    uLensA: { value: v((l) => [l.n === 1 ? 0 : l.at[0], l.at[1], l.half[0], l.half[1]]) },
    /** Middle and half of its depth, corner radius; kind * 10 + lens, and its slope over -0.5 as the fraction. */
    uLensB: {
      value: v((l) => [
        (l.z[0] + l.z[1]) / 2,
        (l.z[1] - l.z[0]) / 2,
        l.round,
        KINDS.indexOf(l.kind) * 10 + LENSES.indexOf(l.lens) + 0.5 + l.slope,
      ]),
    },
    uLensC: { value: new THREE.Color(...(COLORS[light] as [number, number, number])) },
    uLensK: { value: new THREE.Vector4(GLOW.headLens * 0.5, GLOW.tailLens * 0.6, 0, 1) },
  };
}

/** Where a car's headlights shine from, as one: between them (car frame), and half the way from one to the other. */
export function beamOf(id: string): { y: number; z: number; half: number } {
  const heads = lightsOf(id).lamps.filter((l) => l.kind === "head");
  let a = 0,
    y = 0,
    x = 0;
  for (const l of heads) {
    const s = l.half[0] * l.half[1];
    a += s;
    y += s * l.at[1];
    x += s * (l.n === 1 ? 0 : l.at[0]);
  }
  return a > 0 ? { y: y / a, z: Math.max(...heads.map((l) => l.at[2])), half: x / a } : { y: -0.3, z: 2, half: 0.6 };
}

const additive = (vertexShader: string, fragmentShader: string, k: THREE.IUniform) =>
  new THREE.ShaderMaterial({
    uniforms: { k },
    vertexShader,
    fragmentShader,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });

const CORNERS = [
  [-1, -1],
  [1, -1],
  [1, 1],
  [-1, 1],
];

/** A halo at each lamp, a few along a long one: position its place, aWay the way it faces, aCol its colour, aSize its
 * radius (m) and kind. */
function halos(id: string): THREE.BufferGeometry {
  const { light, lamps } = lightsOf(id);
  const pos: number[] = [],
    way: number[] = [],
    col: number[] = [],
    size: number[] = [],
    uv: number[] = [],
    idx: number[] = [];
  for (const l of lamps) {
    const long = Math.max(...l.half),
      n = Math.max(1, Math.round(long / 0.2)),
      across = l.half[0] >= l.half[1] ? 1 : 0;
    const k = Math.min(1.2, Math.max(0.7, Math.sqrt(l.half[0] * l.half[1]) / 0.08)) / Math.sqrt(n);
    const c = (l.kind === "head" ? COLORS[light] : l.kind === "tail" ? RED : WHITE).map((x) => x * k);
    for (const s of l.n === 1 ? [1] : [1, -1])
      for (let i = 0; i < n; i++) {
        const off = long * ((2 * i + 1) / n - 1),
          at = [
            s * (l.at[0] + off * across),
            l.at[1] + (across ? off * l.slope : off),
            l.at[2] + Math.sign(l.way[2]) * 0.02,
          ],
          b = pos.length / 3;
        for (const [u, v] of CORNERS) {
          pos.push(...at);
          way.push(s * l.way[0], l.way[1], l.way[2]);
          col.push(...c);
          size.push(0.16 + 1.1 * Math.min(0.15, Math.sqrt(l.half[0] * l.half[1])), KINDS.indexOf(l.kind));
          uv.push(u, v);
        }
        idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
      }
  }
  const g = new THREE.BufferGeometry();
  const set = (n: string, v: number[], s: number) => g.setAttribute(n, new THREE.Float32BufferAttribute(v, s));
  set("position", pos, 3);
  set("aWay", way, 3);
  set("aCol", col, 3);
  set("aSize", size, 2);
  set("uv", uv, 2);
  g.setIndex(idx);
  return g;
}

/** The red (and a reverse lamp's white) on the road behind, in the contact shadow's plane (x right, y back). */
function poolQuads(id: string): THREE.BufferGeometry {
  const pos: number[] = [],
    uv: number[] = [],
    idx: number[] = [];
  const tails = lightsOf(id).lamps.filter((l) => l.kind === "tail");
  const l = tails.reduce((a, b) => (b.half[0] * b.half[1] > a.half[0] * a.half[1] ? b : a), tails[0]);
  if (l)
    for (const s of l.n === 1 ? [0] : [1, -1]) {
      const x = s * l.at[0],
        w = 1.25 + (l.n === 1 ? l.half[0] : 0),
        b = pos.length / 3;
      for (const [u, v] of CORNERS) {
        pos.push(x + u * w, -l.at[2] + 0.2 + v * 1.7, 0);
        uv.push(u, v);
      }
      idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

/** What the lamps need to know of the hour: one level of the picture in the scene's units, how much the arena's burn. */
export interface LampHour {
  unit: number;
  lamps: number;
}

/** A wreck's lamps flash this long (s), this often a second. */
const HAZARD = 2,
  FLASH = 2.6;

export class CarLamps {
  /** On the body (its own frame). */
  readonly lamps: THREE.Mesh;
  /** On the ground, under the contact shadow's transform. */
  readonly pool: THREE.Mesh;
  readonly beam: { y: number; z: number; half: number };
  /** How far the headlights are switched on (0..1). */
  on = 0;
  private started = false;
  private time = -1;
  private v = 0;
  private slowing = false;
  private brake = 0;
  private back = 0;
  private died = -99;
  private wasAlive = true;

  /** `k`: the body material's uLensK; `i`: the car's place (they do not all switch on at once). */
  constructor(
    id: string,
    private k: { value: THREE.Vector4 },
    private i: number,
  ) {
    this.beam = beamOf(id);
    this.lamps = new THREE.Mesh(
      halos(id),
      additive(
        `attribute vec3 aWay, aCol; attribute vec2 aSize; uniform vec4 k; varying vec2 vUv; varying vec3 vC; varying float vFar;
        void main(){ vUv = uv;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          float d = max(length(mv.xyz), 0.01), face = smoothstep(0.05, 0.75, dot(normalize(normalMatrix * aWay), -mv.xyz / d));
          vFar = smoothstep(10.0, 45.0, d);
          vC = aCol * face * (aSize.y < 0.5 ? k.x : aSize.y < 1.5 ? k.y : k.z);
          // (never smaller than two points of light far down the arena; ahead of the panel it sits in)
          float s = max(aSize.x * length(modelMatrix[0].xyz), -mv.z * 0.013);
          mv.xyz *= 1.0 - min(0.2, d * 0.1) / d;
          mv.xy += uv * s;
          gl_Position = projectionMatrix * mv;
          if (vC.r + vC.g + vC.b < 1e-4) gl_Position = vec4(2.0, 2.0, 2.0, 1.0); }`,
        `varying vec2 vUv; varying vec3 vC; varying float vFar;
        void main(){ float r = min(length(vUv), 1.0), soft = (1.0 - r) * (1.0 - r);
          gl_FragColor = vec4(vC * (soft * soft * ${GLOW.carHalo.toFixed(3)} + exp(-r * r * 16.0) * (1.0 - r) * vFar * 2.0), 1.0); }`,
        k,
      ),
    );
    this.lamps.renderOrder = 3;
    this.pool = new THREE.Mesh(
      poolQuads(id),
      additive(
        `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
        `uniform vec4 k; varying vec2 vUv;
        void main(){ float a = max(1.0 - length(vUv), 0.0);
          gl_FragColor = vec4((vec3(1.0, 0.04, 0.02) * k.y + vec3(1.0, 0.93, 0.82) * k.z) * a * a * k.w * ${GLOW.tailPool.toFixed(3)}, 1.0); }`,
        k,
      ),
    );
    const pm = this.pool.material as THREE.ShaderMaterial;
    pm.polygonOffset = true;
    pm.polygonOffsetFactor = pm.polygonOffsetUnits = -4;
    this.pool.renderOrder = 2;
  }

  /** `forward`: its speed the way it faces; `time`: the battle's. */
  update(alive: boolean, forward: number, reversing: boolean, time: number, dt: number, hour: LampHour): void {
    const to = hour.lamps > 0.25 + 0.07 * this.i ? 1 : 0;
    this.on = this.started ? this.on + (to - this.on) * Math.min(1, dt * 7) : to;
    this.started = true;
    if (this.wasAlive && !alive) this.died = time;
    this.wasAlive = alive;
    const step = time - this.time;
    if (step < 0 || step > 0.5) this.v = forward;
    else if (step > 1e-4) {
      // (harder than any brakes: it hit something)
      const slower = (Math.abs(this.v) - Math.abs(forward)) / step;
      this.slowing = alive && slower > 9 && slower < 90;
      this.v = forward;
    }
    if (step !== 0) this.time = time;
    this.brake += ((this.slowing ? 1 : 0) - this.brake) * Math.min(1, dt * 14);
    this.back += ((alive && reversing ? 1 : 0) - this.back) * Math.min(1, dt * 14);
    const mix = THREE.MathUtils.lerp;
    let head = mix(GLOW.headDay, GLOW.headLens, this.on),
      tail = mix(mix(GLOW.tailDay, GLOW.tailLens, this.on), GLOW.brakeLens, this.brake),
      back = GLOW.reverseLens * this.back;
    if (!alive) {
      const t = time - this.died,
        lit = t < HAZARD && (t * FLASH) % 1 < 0.5 ? 1 - (0.5 * t) / HAZARD : 0;
      head = GLOW.headLens * 0.35 * lit;
      tail = GLOW.brakeLens * lit;
      back = 0;
    }
    this.k.value.set(head * hour.unit, tail * hour.unit, back * hour.unit, mix(0.25, 1, this.on));
    this.lamps.visible = head + tail > 0;
  }
}
