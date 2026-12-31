// Small signs of life in the arenas (docs/handoff/arenafix.md), all of it only drawn, a handful of instanced sprites each:
//   birds    pigeons on ledges that scatter from a car or a blast and come back, gulls wheeling, a flock crossing now and then
//   vapour   steam from manholes and vents, pipe leaks, breath out of the Dungeon's chasm, snow blown off drift crests
//   leaves   drifting over the Plaza's lawns
//   motes    dust in the light under Melee's skylights
//   hot      where the air shimmers over HIRISE's roof plant (Renderer.setHeat)
// Off on LOW and MOBILE (AMBIENT.on, Game.setQuality). It reads the world and never writes it.
import * as THREE from "three";
import type { Arena } from "../sim/arena.ts";
import type { GameEvent, World } from "../sim/world.ts";
import { ATOMIC_PUMPS } from "../sim/arenas/battle.ts";
import { DECK, lawnAt, PLAZA_TREES } from "../sim/arenas/plazaGreen.ts";
import { DAY_GLSL, DAY_U } from "./day/relight.ts";
import { LIDS } from "./floorDecals.ts";
import { HG } from "./env/hangar.ts";
import { airUniforms, FOG_GLSL, HASH_GLSL, lin, mul, type Air, type V3 } from "./env/kit.ts";
import { MOON } from "./env/meleeAir.ts";
import { THEMES } from "./themes.ts";

export const AMBIENT = { on: true };

const DOWN = { x: 0, y: -1, z: 0 };
const QUAD = [-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0];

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

function instanced(n: number, attrs: Record<string, [number, Float32Array]>): THREE.InstancedBufferGeometry {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(QUAD, 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  for (const [k, [size, a]] of Object.entries(attrs)) g.setAttribute(k, new THREE.InstancedBufferAttribute(a, size));
  g.instanceCount = n;
  return g;
}
function drawn(g: THREE.BufferGeometry, m: THREE.Material, order: number): THREE.Mesh {
  const o = new THREE.Mesh(g, m);
  o.frustumCulled = false;
  o.renderOrder = order;
  o.userData.air = true;
  return o;
}

// ── vapour ──

interface Source {
  p: V3;
  /** Radius at the mouth, how far a puff goes in its life (m), its seconds, how much it widens. */
  r: number;
  go: V3;
  life: number;
  grow: number;
  n: number;
  /** Strength 0..1, its colour in the lamps' light, 1 = in gusts. */
  k: number;
  col: V3;
  gust?: number;
}

function vapour(list: Source[], air: Air, time: { value: number }, gain: number): THREE.Mesh {
  const n = list.reduce((s, q) => s + q.n, 0);
  const B = new Float32Array(n * 4),
    G = new Float32Array(n * 4),
    Q = new Float32Array(n * 4),
    C = new Float32Array(n * 4);
  let i = 0;
  list.forEach((s, j) => {
    for (let k = 0; k < s.n; k++, i++) {
      B.set([...s.p, s.r], i * 4);
      G.set([...s.go, s.life], i * 4);
      Q.set([(k + 0.5 * ((j * 0.37) % 1)) / s.n, (j * 0.618) % 1, s.grow, s.gust ?? 0], i * 4);
      C.set([...s.col, s.k], i * 4);
    }
  });
  const m = new THREE.ShaderMaterial({
    uniforms: { ...airUniforms(air), ...DAY_U, time },
    transparent: true,
    depthWrite: false,
    vertexShader: /* glsl */ `
      attribute vec4 aB; attribute vec4 aG; attribute vec4 aQ; attribute vec4 aC;
      uniform float time;
      varying vec2 vUv; varying vec4 vC; varying float vD; varying float vS;
      ${HASH_GLSL}
      void main() {
        float k = time / aG.w + aQ.x, t = fract(k), id = floor(k) + aQ.x * 31.0 + aQ.y * 57.0;
        float h = h11(id), h2 = h11(id + 17.3);
        float gust = 0.5 + 0.5 * sin(time * 0.43 + aQ.y * 40.0) * sin(time * 0.19 + aQ.y * 23.0);
        float on = mix(0.7 + 0.3 * gust, smoothstep(0.3, 0.62, gust), aQ.w);
        vec3 p = aB.xyz + vec3(cos(h * 6.283), 0.0, sin(h * 6.283)) * aB.w * 0.6 * h2;
        p += aG.xyz * pow(t, 0.8) * (0.8 + 0.4 * h);
        p.xz += vec2(sin(t * 5.0 + h * 9.0), cos(t * 4.0 + h2 * 9.0)) * aB.w * 0.5 * t;
        vec4 mv = viewMatrix * vec4(p, 1.0);
        vD = -mv.z;
        float a = h2 * 6.283 + (h - 0.5) * t, c = cos(a), s = sin(a);
        mv.xy += mat2(c, s, -s, c) * position.xy * aB.w * (0.6 + aQ.z * t);
        vUv = position.xy;
        vS = h * 40.0;
        vC = vec4(aC.rgb, aC.a * on * smoothstep(0.0, 0.14, t) * (1.0 - t) * (1.0 - t * 0.5) * smoothstep(1.5, 8.0, vD));
        gl_Position = vC.a < 0.004 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      ${FOG_GLSL}
      ${HASH_GLSL}
      ${DAY_GLSL}
      varying vec2 vUv; varying vec4 vC; varying float vD; varying float vS;
      void main() {
        float r = length(vUv);
        float n = n2(vUv * 1.7 + vS) * 0.65 + n2(vUv * 4.1 - vS) * 0.35;
        float a = vC.a * smoothstep(1.0, 0.15, r + (n - 0.5) * 0.7) * (0.45 + 0.75 * n);
        vec3 day = (dySky + dyKey.rgb * 0.35) * ${gain.toFixed(2)} + vC.rgb * dyLamp.x * 0.8;
        gl_FragColor = vec4(air(mix(day, vC.rgb, dyKey.w), vD), clamp(a, 0.0, 1.0));
      }`,
  });
  return drawn(instanced(n, { aB: [4, B], aG: [4, G], aQ: [4, Q], aC: [4, C] }), m, 4);
}

function sources(name: string, arena: Arena): Source[] {
  const out: Source[] = [];
  const steam = (p: V3, col: V3, o: Partial<Source> = {}) =>
    out.push({ p, r: 0.45, go: [0.9, 3.9, 0.4], life: 4.4, grow: 2.6, n: 13, k: 0.5, col, ...o });
  if (name === "downtown" || name === "roadkill") {
    const col = mul(lin(name === "downtown" ? "#ffd8b8" : "#ffd8b8"), name === "downtown" ? 0.3 : 0.5);
    // (the lids the floor has; none beside another)
    const lids = [
      ...(name === "roadkill"
        ? ([[-87.5, 58], [82.5, 14], [14, 82.5], [-72, -87.5], [16, -30]] as const).map(([x, z]): V3 => [x, 0.05, z]) // prettier-ignore
        : []),
      ...(name === "downtown" ? (LIDS.get(name) ?? []) : []),
    ];
    const kept: V3[] = [];
    for (const p of lids) {
      if (kept.length >= 6) break;
      if (kept.some((q) => Math.hypot(q[0] - p[0], q[2] - p[2]) < 26)) continue;
      kept.push(p);
      steam(p, col);
    }
  }
  if (name === "atomic") {
    // leaks at the bends of the pump houses' pipes, a sigh from the cowls beside them
    const { r, h, angles } = ATOMIC_PUMPS;
    const col = mul(lin("#ffe0b0"), 0.42);
    for (const a of angles) {
      const c = Math.cos((a * Math.PI) / 180);
      for (const s of [-1, 1]) {
        steam([s * 6.6, h + 2.3, c * (r + 3.6)], col, {
          r: 0.16,
          go: [s * 2.6, 1.5, -c * 0.8],
          life: 1.5,
          grow: 5,
          n: 9,
          k: 0.5,
          gust: s > 0 ? 1 : 0.6,
        });
        steam([s * 7.4, h + 2.6, c * (r + 0.4)], col, { r: 0.5, go: [0.8, 3.2, 0.3], n: 7, k: 0.26 });
      }
    }
  }
  if (name === "dungeon") {
    const col = mul(lin("#60ff98"), 0.17);
    for (const x of [-46, -36, -22, -10, 10, 22, 37, 46])
      steam([x, -5, x % 4 ? 2.5 : -2.5], col, { r: 2.6, go: [0.6, 8.5, 0.2], life: 11, grow: 1.4, n: 6, k: 0.42 });
  }
  if (name === "hirise") {
    const y = ROOF + 2.9,
      col = mul(lin("#c8ccd8"), 0.12);
    for (const [x, z] of FANS) steam([x, y, z], col, { r: 0.8, go: [0.7, 3.4, 0.3], life: 2.6, grow: 1.3, n: 5, k: 0.09 }); // prettier-ignore
  }
  if (name === "station") {
    // out of the clock's works under the rotunda, leaks on the platforms' pipes, a breath from each tunnel
    const col = mul(lin("#e8ead8"), 0.2);
    for (const [x, z] of [
      [4.6, 2.2],
      [-4.4, -2.6],
    ])
      steam([x, 0.4, z], col, { r: 0.3, go: [0.3, 3.6, 0.2], life: 3.6, n: 10, k: 0.34 });
    for (const [x, y, z, go] of [
      [69.6, 5.6, -58, -1],
      [69.6, 5.6, 47, -1],
      [-73.6, 5.6, -62, 1],
      [-65.6, 5.6, 54, 1],
      [-22, 5.7, 74.6, 0],
    ])
      steam([x, y, z], col, {
        r: 0.12,
        go: [go * 1.6, -2.4, go ? 0.3 : -1.6],
        life: 1.3,
        grow: 5,
        n: 9,
        k: 0.5,
        gust: 1,
      });
    for (const x of [42, -42])
      for (const z of [-80, 80])
        steam([x, -0.6, z], col, { r: 1.4, go: [0, 2.6, -z * 0.03], life: 7, grow: 1.6, n: 6, k: 0.2 });
  }
  if (name === "tundra") {
    // off the crests, down the wind the snow falls on
    const col = mul(lin("#dce8ff"), 0.34);
    for (const [x, z, half, seedY] of [
      [-42, -80, 11, 1.2],
      [-60, -63, 6, 0.9],
      [60, 58, 6, 0.9],
      [60, 36, 2, 1.2],
      [-92, -38, 2, 1.05],
      [78, 58, 2, 1.42],
    ])
      for (let u = -half; u <= half; u += Math.max(2, half / 2)) {
        const g = arena.world.raycast({ x: x + u, y: 9, z }, DOWN, 9);
        out.push({
          p: [x + u, (g?.point.y ?? seedY) + 0.12, z],
          r: 0.75,
          go: [6.4, 1.3, 2.4],
          life: 1.9,
          grow: 2.6,
          n: 5,
          k: 0.6,
          col,
          gust: 1,
        });
      }
  }
  return out;
}

/** HIRISE's roof, and its chillers' fans (src/sim/arenas/hirise.ts chiller()). */
const ROOF = 24;
const FANS: [number, number][] = [
  [11.1, -41.8],
  [16.9, -41.8],
  [31.1, -21],
  [36.9, -21],
];

// ── birds ──

const PIGEON: V3[] = [
  [0.1, 0.115, 0.14],
  [0.17, 0.18, 0.2],
  [0.07, 0.075, 0.09],
  [0.36, 0.34, 0.32],
];
const GULL: V3 = [0.72, 0.73, 0.74];

/** A bird 1 m from wing tip to wing tip, nose to +z: x, y, z, then how far out on its wing a corner is. */
const BIRD = (() => {
  const v: number[] = [];
  const tri = (...p: [number, number, number, number][]) => p.forEach((q) => v.push(...q));
  const nose: [number, number, number, number] = [0, 0.01, 0.27, 0],
    top: [number, number, number, number] = [0, 0.07, 0.05, 0],
    low: [number, number, number, number] = [0, -0.06, 0.04, 0],
    end: [number, number, number, number] = [0, 0.01, -0.18, 0];
  for (const s of [-1, 1]) {
    const side: [number, number, number, number] = [s * 0.065, 0, 0.04, 0];
    tri(nose, side, top);
    tri(top, side, end);
    tri(nose, low, side);
    tri(side, low, end);
    tri(end, [s * 0.075, 0.01, -0.33, 0], [0, 0.01, -0.31, 0]);
    tri([s * 0.04, 0.03, 0.13, 0], [s * 0.04, 0.03, -0.1, 0], [s * 0.26, 0.03, 0.15, 0.5]);
    tri([s * 0.26, 0.03, 0.15, 0.5], [s * 0.04, 0.03, -0.1, 0], [s * 0.25, 0.03, -0.05, 0.5]);
    tri([s * 0.26, 0.03, 0.15, 0.5], [s * 0.25, 0.03, -0.05, 0.5], [s * 0.5, 0.03, -0.04, 1]);
  }
  return new Float32Array(v);
})();

interface Group {
  at: THREE.Vector3;
  birds: Pigeon[];
}
interface Pigeon {
  p: THREE.Vector3;
  /** Away from the wall behind it. */
  nx: number;
  nz: number;
  yaw: number;
  size: number;
  seed: number;
  /** When its flight begins (s), how long it takes, its circle, its height, which way round. */
  from: number;
  T: number;
  R: number;
  H: number;
  way: number;
  col: V3;
}

/** Straight edges of level tops well over what is beside them, far from each other: where pigeons sit. */
function ledges(arena: Arena, seed: number, want: number, hx: number, hz: number): { p: V3; n: [number, number] }[] {
  const R = rng(seed);
  const W = arena.world;
  const top = (x: number, z: number) => {
    const h = W.raycast({ x, y: 27, z }, DOWN, 40);
    return h && h.normal.y > 0.97 ? h.point.y : null;
  };
  const out: { p: V3; n: [number, number] }[] = [];
  for (let k = 0; k < 2600 && out.length < want; k++) {
    const x = (R() * 2 - 1) * hx,
      z = (R() * 2 - 1) * hz;
    const y = top(x, z);
    if (y === null || y < 2.5) continue;
    for (const [nx, nz] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      const level = (u: number, v: number) => {
        const q = top(x + nx * u - nz * v, z + nz * u + nx * v);
        return q !== null && Math.abs(q - y) < 0.08;
      };
      const drop = (v: number) => {
        const h = W.raycast({ x: x + nx * 1.4 - nz * v, y: 27, z: z + nz * 1.4 + nx * v }, DOWN, 60);
        return !!h && y - h.point.y > 2.4;
      };
      if (!drop(0) || !drop(1.6) || !drop(-1.6) || !level(-1.2, 0) || !level(0, 1.6) || !level(0, -1.6)) continue;
      let a = 0,
        b = 1.4;
      for (let i = 0; i < 6; i++) level((a + b) / 2, 0) ? (a = (a + b) / 2) : (b = (a + b) / 2);
      const p: V3 = [x + nx * (a - 0.16), y, z + nz * (a - 0.16)];
      if (out.some((o) => Math.hypot(o.p[0] - p[0], o.p[2] - p[2]) < 26)) break;
      out.push({ p, n: [nx, nz] });
      break;
    }
  }
  return out;
}

class Birds {
  readonly mesh: THREE.Mesh;
  private groups: Group[] = [];
  private pigeons: Pigeon[] = [];
  private P: THREE.InstancedBufferAttribute;
  private S: THREE.InstancedBufferAttribute;
  private C: THREE.InstancedBufferAttribute;
  private seen = 0;
  private a = new THREE.Vector3();
  private b = new THREE.Vector3();

  constructor(
    air: Air,
    private gulls: number,
    private flock: number,
    perches: { p: V3; n: [number, number] }[],
  ) {
    const R = rng(811);
    for (const { p, n } of perches) {
      const birds: Pigeon[] = [];
      const many = 5 + Math.floor(R() * 3);
      for (let i = 0; i < many; i++) {
        const v = (i - (many - 1) / 2) * 0.48 + (R() - 0.5) * 0.3,
          turn = (R() - 0.5) * 1.1;
        birds.push({
          p: new THREE.Vector3(p[0] - n[1] * v, p[1] + 0.1, p[2] + n[0] * v),
          nx: n[0] * Math.cos(turn) - n[1] * Math.sin(turn),
          nz: n[1] * Math.cos(turn) + n[0] * Math.sin(turn),
          yaw: Math.atan2(n[0], n[1]) + (R() - 0.5) * 1.8 + (R() < 0.2 ? Math.PI : 0),
          size: 0.64 + R() * 0.1,
          seed: R() * 100,
          from: -1e3,
          T: 1,
          R: 1,
          H: 1,
          way: 1,
          col: PIGEON[Math.floor(R() * PIGEON.length)],
        });
      }
      this.groups.push({ at: new THREE.Vector3(...p), birds });
      this.pigeons.push(...birds);
    }
    const n = Math.max(1, this.pigeons.length + gulls + flock);
    const g = new THREE.InstancedBufferGeometry();
    const buf = new THREE.InterleavedBuffer(BIRD, 4);
    g.setAttribute("position", new THREE.InterleavedBufferAttribute(buf, 3, 0));
    g.setAttribute("aW", new THREE.InterleavedBufferAttribute(buf, 1, 3));
    const attr = (size: number) => {
      const a = new THREE.InstancedBufferAttribute(new Float32Array(n * size), size);
      a.setUsage(THREE.DynamicDrawUsage);
      return a;
    };
    g.setAttribute("aP", (this.P = attr(4)));
    g.setAttribute("aS", (this.S = attr(4)));
    g.setAttribute("aC", (this.C = attr(4)));
    g.instanceCount = 0;
    this.mesh = drawn(
      g,
      new THREE.ShaderMaterial({
        uniforms: { ...airUniforms(air), ...DAY_U },
        side: THREE.DoubleSide,
        vertexShader: /* glsl */ `
          attribute float aW; attribute vec4 aP; attribute vec4 aS; attribute vec4 aC;
          varying vec3 vW; varying vec3 vC;
          void main() {
            vec3 p = position;
            // (at rest: plumper, sitting up)
            p.xy *= 1.0 + 0.5 * (1.0 - aS.y) * step(aW, 0.0);
            // aS: size, wings out (0 folded), the beat's phase, bank; aP.w heading; aC.w pitch
            float beat = sin(aS.z), late = sin(aS.z - 0.9);
            p.y += aS.y * (min(aW, 0.5) * 0.62 * beat + max(aW - 0.5, 0.0) * 0.62 * late);
            float shut = (1.0 - aS.y) * step(0.01, aW);
            p = mix(p, vec3(sign(p.x) * (0.1 - 0.04 * aW), 0.045 - 0.02 * aW, position.z * 0.7 - 0.2 * aW), shut);
            float cb = cos(aS.w), sb = sin(aS.w), cp = cos(aC.w), sp = sin(aC.w), cy = cos(aP.w), sy = sin(aP.w);
            p.xy = vec2(p.x * cb - p.y * sb, p.x * sb + p.y * cb);
            p.yz = vec2(p.y * cp + p.z * sp, p.z * cp - p.y * sp);
            p.xz = vec2(p.x * cy + p.z * sy, p.z * cy - p.x * sy);
            vW = aP.xyz + p * aS.x;
            vC = aC.rgb * (1.0 - 0.45 * smoothstep(0.7, 1.0, aW));
            gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0);
          }`,
        fragmentShader: /* glsl */ `
          ${FOG_GLSL}
          ${DAY_GLSL}
          varying vec3 vW; varying vec3 vC;
          void main() {
            vec3 n = cross(dFdx(vW), dFdy(vW));
            n = dot(n, n) > 1e-16 ? normalize(n) : vec3(0.0, 1.0, 0.0);
            if (dot(n, cameraPosition - vW) < 0.0) n = -n;
            vec3 l = dySky * (0.65 + 0.35 * n.y) + dyKey.rgb * max(dot(n, dyDir), 0.0) * 0.8 + dySky * 0.1;
            gl_FragColor = vec4(air(vC * l, length(vW - cameraPosition)), 1.0);
          }`,
      }),
      0,
    );
  }

  /** Up and away: from somewhere (a car, a blast). */
  private scatter(g: Group, t: number, urgent: boolean): void {
    for (const b of g.birds) {
      if (t < b.from + b.T) continue;
      const h = Math.abs(Math.sin(b.seed * 12.9 + t * 3.1) * 437.5) % 1,
        k = (h * 7.13) % 1;
      b.from = t + h * (urgent ? 0.18 : 0.4);
      b.T = 11 + k * 6;
      b.R = 9 + h * 8;
      b.H = 8 + k * 8;
      b.way = k < 0.5 ? 1 : -1;
    }
  }

  handle(events: GameEvent[], t: number): void {
    for (const e of events) {
      if (e.type !== "explode") continue;
      for (const g of this.groups)
        if (Math.hypot(g.at.x - e.pos.x, g.at.y - e.pos.y, g.at.z - e.pos.z) < 48) this.scatter(g, t, true);
    }
  }

  private flight(b: Pigeon, u: number, out: THREE.Vector3): THREE.Vector3 {
    const s = u * u * (3 - 2 * u),
      a = b.way * Math.PI * 4 * s,
      c = Math.cos(a),
      q = Math.sin(a);
    return out.set(
      b.p.x + b.R * (b.nx - (b.nx * c - b.nz * q)),
      b.p.y + b.H * Math.sin(Math.PI * u) ** 0.7,
      b.p.z + b.R * (b.nz - (b.nz * c + b.nx * q)),
    );
  }

  update(w: World): void {
    const t = w.time;
    // (a rejoin or a rematch: the clock went back)
    if (t < this.seen - 1) for (const b of this.pigeons) b.from = -1e3;
    this.seen = t;
    for (const g of this.groups)
      for (const c of w.cars) {
        const p = c.body.pos;
        if (c.alive && Math.abs(p.y - g.at.y) < 9 && Math.hypot(p.x - g.at.x, p.z - g.at.z) < 12)
          this.scatter(g, t, false);
      }
    let n = 0;
    const put = (p: THREE.Vector3, yaw: number, size: number, out: number, beat: number, roll: number, pitch: number, c: V3) => {
      this.P.setXYZW(n, p.x, p.y, p.z, yaw);
      this.S.setXYZW(n, size, out, beat, roll);
      this.C.setXYZW(n++, c[0], c[1], c[2], pitch);
    }; // prettier-ignore
    for (const b of this.pigeons) {
      const u = (t - b.from) / b.T;
      if (u > 0 && u < 1) {
        const p = this.flight(b, u, this.a),
          q = this.flight(b, Math.min(1, u + 0.004), this.b).sub(p);
        const flat = Math.hypot(q.x, q.z) || 1e-4;
        const open = Math.min(1, Math.min(u, 1 - u) * b.T * 4);
        // (hard at it going up, a glide now and then, braking to land)
        const glide = u > 0.3 && u < 0.85 && Math.sin(t * 0.9 + b.seed) > 0.45;
        const beat = glide ? 0.5 : t * (u < 0.15 || u > 0.9 ? 46 : 32) + b.seed;
        put(p, Math.atan2(q.x, q.z), b.size, open, beat, -b.way * 0.4 * open, Math.max(-0.6, Math.min(0.7, Math.atan2(q.y, flat))), b.col); // prettier-ignore
      } else {
        // at rest: a look round, a peck
        const look = Math.floor(t * 0.7 + b.seed),
          j = Math.abs(Math.sin(look * 91.7 + b.seed) * 43.7) % 1;
        const peck = j > 0.7 ? -0.55 * Math.max(0, Math.sin(t * 9 + b.seed)) : 0.42;
        put(b.p, b.yaw + (j - 0.5) * 0.9, b.size, 0, 0, 0, peck, b.col);
      }
    }
    // (out in daylight only)
    const light = DAY_U.dySky.value.y + DAY_U.dyKey.value.y > 0 && DAY_U.dyLamp.value.x < 0.8;
    const dusk = DAY_U.dyKey.value.w > 0.5 && DAY_U.dyLamp.value.x >= 0.8 && this.gulls > 0;
    if (light || dusk)
      for (let i = 0; i < this.gulls; i++) {
        const r = 20 + ((i * 7.3) % 24),
          v = (i % 3 ? 1 : -1) * (7.5 + (i % 4)),
          a = (t * v) / r + i * 2.4;
        const cx = Math.sin(t * 0.021 + i * 1.9) * 46,
          cz = Math.cos(t * 0.017 + i * 2.7) * 46;
        this.a.set(cx + Math.cos(a) * r, 23 + ((i * 5.7) % 14) + 2.5 * Math.sin(t * 0.3 + i), cz + Math.sin(a) * r);
        const yaw = Math.atan2(-Math.sin(a) * Math.sign(v), Math.cos(a) * Math.sign(v));
        const flap = Math.sin(t * 0.5 + i * 3.1) > 0.55;
        put(this.a, yaw, 2.2, 1, flap ? t * 11 + i : 0.35, 0.42 * Math.sign(v), 0, GULL);
      }
    if (this.flock && light) {
      const every = 71,
        k = Math.floor(t / every),
        s = (t - k * every) / 30;
      if (s < 1 && k >= 0) {
        const way = (Math.abs(Math.sin(k * 7.7 + 2) * 91.3) % 1) * Math.PI * 2,
          dx = Math.sin(way),
          dz = Math.cos(way);
        for (let i = 0; i < this.flock; i++) {
          // a loose arrowhead
          const row = Math.ceil(i / 2),
            side = i % 2 ? 1 : -1;
          const f = (s - 0.5) * 420 - row * 3.4 + 1.2 * Math.sin(t * 0.7 + i * 2.1),
            o = side * row * 2.6 + 34 + 1.4 * Math.sin(t * 0.5 + i * 1.3);
          this.a.set(dx * f + dz * o, 64 + 1.6 * Math.sin(t * 0.6 + i), dz * f - dx * o);
          put(this.a, way, 1.3, 1, t * 10 + i * 1.7, 0, 0, PIGEON[0]);
        }
      }
    }
    (this.mesh.geometry as THREE.InstancedBufferGeometry).instanceCount = n;
    this.P.needsUpdate = this.S.needsUpdate = this.C.needsUpdate = true;
  }
}

// ── leaves ──

function leaves(air: Air, time: { value: number }): THREE.Mesh {
  const R = rng(55),
    N = 260;
  const A = new Float32Array(N * 4),
    C = new Float32Array(N * 4);
  const COL: V3[] = [
    [0.3, 0.22, 0.05],
    [0.34, 0.14, 0.03],
    [0.16, 0.2, 0.05],
    [0.4, 0.3, 0.08],
  ];
  let n = 0;
  const under = PLAZA_TREES.filter((t) => !t.pot);
  for (let k = 0; k < 9000 && n < N; k++) {
    // under the trees, most of them
    const t = under[Math.floor(R() * under.length)],
      a = R() * Math.PI * 2,
      d = t.r * (0.3 + 1.3 * R());
    const x = t.x + Math.cos(a) * d - 1.5,
      z = t.z + Math.sin(a) * d - 0.6;
    // (the ground's lawns: the deck's lie on a slope)
    if (Math.abs(x) < DECK.hx + 1 && z > DECK.z0 - 1 && z < DECK.z1 + 1) continue;
    if (lawnAt(x, z) < 0.2) continue;
    A.set([x, z, R(), 7 + R() * 7], n * 4);
    C.set([...COL[Math.floor(R() * COL.length)], 0.15 + R() * 0.09], n * 4);
    n++;
  }
  const m = new THREE.ShaderMaterial({
    uniforms: { ...airUniforms(air), ...DAY_U, time },
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      attribute vec4 aA; attribute vec4 aC; uniform float time;
      varying vec3 vW; varying vec3 vC; varying vec2 vUv; varying vec3 vN;
      ${HASH_GLSL}
      void main() {
        float k = time / aA.w + aA.z, t = fract(k), h = h11(floor(k) + aA.z * 71.0);
        // a gust takes it, sets it down, takes it again
        float g = smoothstep(0.1, 0.75, t), hop = abs(sin(g * 9.4 + h * 3.0)) * sin(3.1416 * g);
        vec3 p = vec3(aA.x, 0.07, aA.y);
        p.xz += vec2(0.92, 0.38) * g * (2.5 + 4.0 * h) + vec2(-0.38, 0.92) * sin(g * 7.0 + h * 6.0) * 0.7;
        p.y += hop * (0.35 + 0.9 * h);
        float a = h * 6.283 + g * 9.0, b = hop * 3.0 + g * 14.0 * step(0.001, hop);
        vec3 u = vec3(cos(a), 0.0, sin(a)), v = vec3(-sin(a) * cos(b), sin(b), cos(a) * cos(b));
        float s = aC.w * smoothstep(0.0, 0.05, t) * smoothstep(1.0, 0.94, t);
        vW = p + (u * position.x * 0.62 + v * position.y) * s;
        vN = cross(v, u); vUv = position.xy; vC = aC.rgb;
        gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      ${FOG_GLSL}
      ${DAY_GLSL}
      varying vec3 vW; varying vec3 vC; varying vec2 vUv; varying vec3 vN;
      void main() {
        if (abs(vUv.x) > 1.0 - vUv.y * vUv.y) discard;
        vec3 l = dySky * 0.8 + dyKey.rgb * abs(dot(normalize(vN), dyDir)) * 0.8;
        gl_FragColor = vec4(air(vC * l * (0.8 + 0.4 * step(0.12, abs(vUv.x))), length(vW - cameraPosition)), 1.0);
      }`,
  });
  return drawn(instanced(n, { aA: [4, A], aC: [4, C] }), m, 0);
}

// ── motes ── (in the shafts of meleeAir.ts: the same openings, down the hour's own light)

function motes(air: Air, time: { value: number }): THREE.Mesh {
  const R = rng(9),
    N = 460;
  const A = new Float32Array(N * 4),
    K = new Float32Array(N * 2);
  for (let i = 0; i < N; i++) {
    const s = i % 2 ? 1 : -1;
    const bay = Math.floor(R() * 10) * 20 - 100;
    A.set([bay + 2.5 + R() * 15, 42.4, s * (30.4 + R() * 5.8), R()], i * 4);
    K.set([R(), 0.5 + R()], i * 2);
  }
  const own = Math.hypot(...MOON);
  const m = new THREE.ShaderMaterial({
    uniforms: { ...airUniforms(air), ...DAY_U, time },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      ${DAY_GLSL}
      const vec3 OWN = vec3(${MOON.map((v) => (v / own).toFixed(4))});
      attribute vec4 aA; attribute vec2 aK; uniform float time;
      varying vec2 vUv; varying vec3 vC; varying float vD;
      void main() {
        vec3 L = dyDir.y < 1.0 ? normalize(vec3(dyDir.x, max(dyDir.y, 0.05), dyDir.z)) : OWN;
        float r = aA.y / L.y;
        if (abs(L.x) > 1e-3) r = min(r, (${(HG.X - 2).toFixed(1)} + sign(L.x) * aA.x) / abs(L.x));
        if (abs(L.z) > 1e-3) r = min(r, (${(HG.Z - 2).toFixed(1)} + sign(L.z) * aA.z) / abs(L.z));
        float ph = aK.x * 6.283;
        // sinking slowly down the light, turning about; most of them where the cars are
        float along = fract(aA.w - time * 0.006 * aK.y);
        vec3 p = aA.xyz - L * r * sqrt(1.0 - along * 0.96);
        p += vec3(sin(time * 0.23 * aK.y + ph), sin(time * 0.17 + ph * 2.0) * 0.6, cos(time * 0.19 * aK.y + ph * 1.7)) * 0.8;
        vec4 mv = viewMatrix * vec4(p, 1.0);
        vD = -mv.z;
        float px = 2.0 * vD / (projectionMatrix[1][1] * 540.0), s = max(0.038, px * 1.4);
        float spark = 0.3 + 0.7 * pow(0.5 + 0.5 * sin(time * 1.4 * aK.y + ph * 5.0), 3.0);
        vC = mix(dyKey.rgb * 0.55, vec3(0.7, 1.0, 1.7), dyKey.w) * spark * smoothstep(60.0, 22.0, vD) * smoothstep(1.0, 4.0, vD);
        mv.xy += position.xy * s;
        vUv = position.xy;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      varying vec2 vUv; varying vec3 vC; varying float vD;
      void main() { gl_FragColor = vec4(vC * max(1.0 - length(vUv), 0.0), 1.0); }`,
  });
  // (it works the hour out by itself)
  m.userData.day = "none";
  return drawn(instanced(N, { aA: [4, A], aK: [2, K] }), m, 4);
}

export interface Ambient {
  root: THREE.Group;
  handle(events: GameEvent[], time: number): void;
  update(w: World): void;
  /** The air over something hot: where, how strong; its width against the hot potato's. */
  readonly hot: THREE.Vector4 | null;
}

export function makeAmbient(arena: Arena): Ambient | null {
  const name = arena.def.name;
  const th = THEMES[arena.def.theme ?? name];
  if (!th || name === "stadium" || name === "test") return null;
  const root = new THREE.Group();
  root.userData.moves = true;
  const time = { value: 0 };
  const hor = lin(th.skyHorizon);
  const air = (): Air => ({ fog: lin(th.fog), haze: hor, density: th.fogDensity });
  const src = sources(name, arena);
  if (src.length) root.add(vapour(src, air(), time, name === "tundra" ? 0.75 : 0.42));
  if (name === "plaza") root.add(leaves(air(), time));
  if (name === "melee") root.add(motes(air(), time));
  const perches =
    name === "downtown"
      ? ledges(arena, 3, 5, 60, 118)
      : name === "plaza"
        ? ledges(arena, 8, 4, 96, 96)
        : name === "station"
          ? ledges(arena, 12, 5, 68, 72)
          : [];
  const flock = ["downtown", "plaza", "roadkill", "hirise", "atomic"].includes(name) ? 13 : 0;
  const birds = perches.length || flock ? new Birds(air(), name === "roadkill" ? 7 : 0, flock, perches) : null;
  if (birds) root.add(birds.mesh);
  if (!root.children.length) return null;
  const hot = name === "hirise" ? new THREE.Vector4(FANS[2][0] + 2.9, ROOF + 2.9, FANS[2][1], 0.9) : null;
  return {
    root,
    handle(events, t) {
      if (AMBIENT.on) birds?.handle(events, t);
    },
    update(w) {
      root.visible = AMBIENT.on;
      if (!AMBIENT.on) return;
      time.value = w.time;
      birds?.update(w);
    },
    get hot() {
      return AMBIENT.on ? hot : null;
    },
  };
}
