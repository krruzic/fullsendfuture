// Floor wear that does not sit on the texture's grid: stains, tyre marks, scorches, damp and grit from one decal
// atlas (public/textures/stains.webp, 4 x 4 cells; tools/antitile_tex.py), scattered once per arena by a seeded RNG
// over the flat tops you drive on, skid marks gathered where cars brake and turn (ramp feet, boost pads, spawns).
// One draw, multiplied into the lit floor (so it takes the baked light, headlights and fog); per-arena mix, count and
// strength in data/textures.json `decals`.
import { RAW } from "./caps.ts";
import * as THREE from "three";
import { loadImage } from "./images.ts";
import { Mat, type Arena, type Tri } from "../sim/arena.ts";
import { arenaGeo } from "./arenaPrep.ts";
import { onGrass } from "../sim/arenas/plazaGreen.ts";
import cfg from "../../data/textures.json" with { type: "json" };

type Decals = {
  /** How many to place (phones: half). */
  n: number;
  /** Strength 0..1. */
  k: number;
  /** Atlas cells to use, with repeats as weights (0 skid, 1 curved skid, 2 doughnut, 3 braking, 4 oil, 5 drips,
   * 6 damp, 7 rust, 8 scorch, 9 cracks, 10 mud, 11 splash, 12 spots, 13 tide rings, 14 grit, 15 tar lines). */
  kinds: number[];
  /** Mats whose tops take them (default floor, deck). */
  mats?: string[];
  /** Size multiplier. */
  size?: number;
  seed?: number;
};
const SIZE: [number, number][] = [
  [7, 11],
  [8, 12],
  [6, 9],
  [5, 7],
  [2.2, 3.8],
  [2.5, 4],
  [4, 8],
  [2, 3.2],
  [4, 6.5],
  [3, 5],
  [3, 4.5],
  [1.8, 3],
  [1.6, 2.6],
  [3, 5.5],
  [4, 7],
  [3.5, 6],
];
const MATS: Record<string, Mat> = {
  floor: Mat.Floor,
  deck: Mat.Deck,
  struct: Mat.Struct,
  metal: Mat.Metal,
  trim: Mat.Trim,
  ice: Mat.Ice,
};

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

type Face = Pick<Tri, "a" | "b" | "c" | "mat">;

export function makeFloorDecals(arena: Arena, name: string, fogDensity: number, lite: boolean): THREE.Mesh | null {
  const d = (cfg.arenas as unknown as Record<string, { decals?: Decals }>)[name]?.decals;
  if (!d || d.n <= 0) return null;
  const R = rng(d.seed ?? 7);
  const mats = new Set((d.mats ?? ["floor", "deck"]).map((m) => MATS[m]));
  const flat: Face[] = [];
  const hot: [number, number, number][] = arena.def.spawns.map((s) => [s.p[0], s.p[1] - 1.2, s.p[2]]);
  const { mat, xyz } = arenaGeo(arena.def).floor;
  for (let i = 0; i < mat.length; i++) {
    const p = (k: number) => ({ x: xyz[i * 9 + k], y: xyz[i * 9 + k + 1], z: xyz[i * 9 + k + 2] });
    const t: Face = { a: p(0), b: p(3), c: p(6), mat: mat[i] };
    const ny = (t.b.z - t.a.z) * (t.c.x - t.a.x) - (t.b.x - t.a.x) * (t.c.z - t.a.z);
    const level = Math.abs(t.a.y - t.b.y) < 0.01 && Math.abs(t.a.y - t.c.y) < 0.01;
    if ((t.mat === Mat.Ramp || t.mat === Mat.Boost) && R() < 0.5) {
      // (the low end of a ramp, either end of a pad: where rubber goes down)
      const lo = [t.a, t.b, t.c].reduce((p, q) => (q.y < p.y ? q : p));
      hot.push([lo.x, lo.y, lo.z]);
    }
    if (level && ny > 0 && mats.has(t.mat)) flat.push(t);
  }
  if (!flat.length) return null;
  // (a grid over the flat triangles, for the corner tests)
  const G = 8;
  const grid = new Map<string, Face[]>();
  const areas: number[] = [];
  let total = 0;
  for (const t of flat) {
    const x0 = Math.floor(Math.min(t.a.x, t.b.x, t.c.x) / G),
      x1 = Math.floor(Math.max(t.a.x, t.b.x, t.c.x) / G),
      z0 = Math.floor(Math.min(t.a.z, t.b.z, t.c.z) / G),
      z1 = Math.floor(Math.max(t.a.z, t.b.z, t.c.z) / G);
    for (let x = x0; x <= x1; x++)
      for (let z = z0; z <= z1; z++) {
        const k = `${x},${z}`;
        if (!grid.has(k)) grid.set(k, []);
        grid.get(k)!.push(t);
      }
    total += Math.abs((t.b.x - t.a.x) * (t.c.z - t.a.z) - (t.c.x - t.a.x) * (t.b.z - t.a.z)) / 2;
    areas.push(total);
  }
  const on = (x: number, y: number, z: number): boolean => {
    for (const t of grid.get(`${Math.floor(x / G)},${Math.floor(z / G)}`) ?? []) {
      if (Math.abs(t.a.y - y) > 0.03) continue;
      const s = (p: Tri["a"], q: Tri["a"]) => (q.x - p.x) * (z - p.z) - (q.z - p.z) * (x - p.x);
      const d0 = s(t.a, t.b),
        d1 = s(t.b, t.c),
        d2 = s(t.c, t.a);
      if ((d0 >= 0 && d1 >= 0 && d2 >= 0) || (d0 <= 0 && d1 <= 0 && d2 <= 0)) return true;
    }
    return false;
  };
  const pos: number[] = [],
    uv: number[] = [],
    idx: number[] = [];
  const want = Math.round(d.n * (lite ? 0.5 : 1));
  let placed = 0;
  for (let tries = 0; tries < want * 12 && placed < want; tries++) {
    const kind = d.kinds[Math.floor(R() * d.kinds.length)];
    const [s0, s1] = SIZE[kind];
    const s = (s0 + (s1 - s0) * R()) * (d.size ?? 1);
    let x: number, y: number, z: number;
    const h = hot[Math.floor(R() * hot.length)];
    if (kind < 4 && h && R() < 0.6) {
      const a = R() * Math.PI * 2,
        r = 3 + R() * 9;
      x = h[0] + Math.cos(a) * r;
      y = h[1];
      z = h[2] + Math.sin(a) * r;
    } else {
      const pick = R() * total;
      let lo = 0,
        hi = areas.length - 1;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (areas[mid] < pick) lo = mid + 1;
        else hi = mid;
      }
      const t = flat[lo];
      let u = R(),
        v = R();
      if (u + v > 1) {
        u = 1 - u;
        v = 1 - v;
      }
      x = t.a.x + (t.b.x - t.a.x) * u + (t.c.x - t.a.x) * v;
      y = t.a.y;
      z = t.a.z + (t.b.z - t.a.z) * u + (t.c.z - t.a.z) * v;
    }
    // (drips, cracks and drains are the paving's)
    if (name === "plaza" && kind > 3 && onGrass(x, y, z)) continue;
    const a = R() * Math.PI * 2,
      cs = (Math.cos(a) * s) / 2,
      sn = (Math.sin(a) * s) / 2;
    const cx = [-cs + sn, cs + sn, cs - sn, -cs - sn],
      cz = [-sn - cs, sn - cs, sn + cs, -sn + cs];
    if (![0, 1, 2, 3].every((i) => on(x + cx[i] * 0.8, y, z + cz[i] * 0.8)) || !on(x, y, z)) continue;
    const b = pos.length / 3;
    const flip = R() < 0.5;
    const u0 = (kind % 4) / 4,
      v0 = Math.floor(kind / 4) / 4;
    for (let i = 0; i < 4; i++) {
      pos.push(x + cx[i], y + 0.025, z + cz[i]);
      const uu = i === 1 || i === 2 ? 1 : 0,
        vv = i >= 2 ? 1 : 0;
      uv.push(u0 + (flip ? 1 - uu : uu) / 4, 1 - (v0 + vv / 4));
    }
    idx.push(b, b + 2, b + 1, b, b + 3, b + 2);
    placed++;
  }
  if (!placed) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  const map = { value: null as THREE.Texture | null };
  void loadImage("textures/stains.webp", { srgb: true, flipY: true, aniso: 8, arena: true })
    .then((t) => (map.value = t))
    .catch(() => undefined);
  const mesh = new THREE.Mesh(
    geo,
    new THREE.ShaderMaterial({
      uniforms: { map, fogDensity: { value: fogDensity }, k: { value: d.k } },
      vertexShader: `varying vec2 vUv; varying float vD; void main(){ vUv = uv;
        vec4 mv = modelViewMatrix * vec4(position, 1.0); vD = -mv.z; gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `${RAW}uniform sampler2D map; uniform float fogDensity; uniform float k; varying vec2 vUv; varying float vD;
        void main(){ vec3 c = texture2D(map, vUv).rgb;
          gl_FragColor = vec4(mix(vec3(1.0), c, k * exp(-fogDensity * max(vD - 8.0, 0.0))), 1.0); }`,
      transparent: true,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendSrc: THREE.DstColorFactor,
      blendDst: THREE.ZeroFactor,
      blendEquation: THREE.AddEquation,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    }),
  );
  mesh.renderOrder = 1;
  mesh.matrixAutoUpdate = false;
  mesh.frustumCulled = false;
  return mesh;
}
