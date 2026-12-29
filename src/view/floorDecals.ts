// What lies on the floors and does not sit on the texture's grid: tyre marks, oil, drips, damp, rust, scorches, cracks,
// grit, and the covers of what runs under them (manholes, drains, valve boxes), from one atlas (public/textures/
// stains.webp, 4 x 5 cells; the last row is tools/floor_tex.py's), scattered once per arena by a seeded RNG over the flat
// tops you drive on: skids gathered where cars brake and turn (ramp feet, boost pads, spawns), covers square to the
// arena, no two of a kind near each other. One draw, multiplied into the lit floor (so it takes the baked light,
// headlights and fog). What is wet shines: it gives back more of the light toward the horizon, oil in colours. Per-arena
// mix, count and strength in data/textures.json `decals`.
import { RAW } from "./caps.ts";
import * as THREE from "three";
import { loadImage } from "./images.ts";
import { Mat, type Arena, type Tri } from "../sim/arena.ts";
import { arenaGeo } from "./arenaPrep.ts";
import { noiseTexture } from "./noise.ts";
import { onGrass } from "../sim/arenas/plazaGreen.ts";
import cfg from "../../data/textures.json" with { type: "json" };

type Decals = {
  /** How many to place (phones: half). */
  n: number;
  /** Strength 0..1. */
  k: number;
  /** Atlas cells to use, with repeats as weights (KINDS below, by number). */
  kinds: number[];
  /** Covers to set in the floor: how many manholes, drains, valve boxes. */
  covers?: [number, number, number];
  /** Mats whose tops take them (default floor, deck). */
  mats?: string[];
  /** Size multiplier. */
  size?: number;
  seed?: number;
};
const ROWS = 5;
/** Per cell: size (m, from .. to), its strength over the arena's, how wet it is, how much of an oil film; how far the next
 * of its kind is at least (m). */
const KINDS: [name: string, from: number, to: number, k: number, wet: number, film: number, apart: number][] = [
  ["skid", 7, 11, 1, 0, 0, 5],
  ["curved skid", 8, 12, 1, 0, 0, 7],
  ["doughnut", 6, 9, 0.9, 0, 0, 30],
  ["braking", 5, 7, 1, 0, 0, 12],
  ["oil", 2, 3.6, 1.6, 1, 1, 22],
  ["drips", 2.2, 3.6, 1.5, 0.6, 0.6, 18],
  ["damp", 4, 8, 1.6, 0.9, 0, 20],
  ["rust", 1.6, 2.8, 1.2, 0, 0, 18],
  ["scorch", 3.4, 5.6, 1.15, 0, 0, 45],
  ["cracks", 3, 5, 1.2, 0, 0, 14],
  ["mud", 3, 4.5, 1, 0, 0, 16],
  ["splash", 1.6, 2.6, 1.6, 1, 0.5, 26],
  ["spots", 1.4, 2.4, 1.3, 0.4, 0.4, 14],
  ["tide rings", 3, 5.5, 1.8, 0.2, 0, 18],
  ["grit", 4, 7, 1, 0, 0, 12],
  ["tar lines", 3.5, 6, 1.4, 0, 0, 12],
  ["manhole", 1.5, 1.5, 0, 0, 0, 26],
  ["drain", 1.3, 1.3, 0, 0, 0, 18],
  ["valve box", 0.75, 0.75, 0, 0, 0, 18],
  ["old oil", 2.2, 4.2, 1.6, 0.75, 0.8, 24],
];
const MANHOLE = 16;
/** Where an arena's manholes are (src/view/ambient.ts: steam). */
export const LIDS = new Map<string, [number, number, number][]>();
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
    look: number[] = [],
    idx: number[] = [];
  const put: { x: number; y: number; z: number; kind: number; r: number }[] = [];
  /** One more of a kind, somewhere it fits: on one floor, off the others. */
  const place = (kind: number): boolean => {
    const [, s0, s1, k, wet, film, apart] = KINDS[kind];
    const cover = kind >= MANHOLE && kind < MANHOLE + 3;
    const s = (s0 + (s1 - s0) * R()) * (cover ? 1 : (d.size ?? 1));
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
    if (name === "plaza" && kind > 3 && onGrass(x, y, z)) return false;
    for (const q of put) {
      const l = Math.hypot(q.x - x, q.z - z);
      if (Math.abs(q.y - y) < 1 && (l < (q.kind === kind ? apart : 0) || (kind > 3 && l < (q.r + s / 2) * 0.8)))
        return false;
    }
    // (longer than wide, now and then: the same stain twice is not the same shape)
    const sx = cover ? 1 : 0.8 + 0.4 * R(),
      sz = cover ? 1 : 0.8 + 0.4 * R();
    const a = cover ? (Math.floor(R() * 4) * Math.PI) / 2 : R() * Math.PI * 2,
      c = Math.cos(a) * s * 0.5,
      n = Math.sin(a) * s * 0.5;
    const cx = [-c * sx + n * sz, c * sx + n * sz, c * sx - n * sz, -c * sx - n * sz],
      cz = [-n * sx - c * sz, n * sx - c * sz, n * sx + c * sz, -n * sx + c * sz];
    if (![0, 1, 2, 3].every((i) => on(x + cx[i] * 0.8, y, z + cz[i] * 0.8)) || !on(x, y, z)) return false;
    const b = pos.length / 3;
    const flip = R() < 0.5;
    const u0 = (kind % 4) / 4,
      v0 = Math.floor(kind / 4) / ROWS;
    for (let i = 0; i < 4; i++) {
      pos.push(x + cx[i], y + 0.025, z + cz[i]);
      const uu = i === 1 || i === 2 ? 1 : 0,
        vv = i >= 2 ? 1 : 0;
      uv.push(u0 + (flip ? 1 - uu : uu) / 4, 1 - (v0 + vv / ROWS));
      // (strength; how wet; the film; 1 = iron, drawn at twice its picture, so that it can be lighter than the floor)
      look.push(cover ? 1 : Math.min(1, d.k * k), wet, film, cover ? 1 : 0);
    }
    idx.push(b, b + 2, b + 1, b, b + 3, b + 2);
    put.push({ x, y, z, kind, r: s / 2 });
    return true;
  };
  (d.covers ?? []).forEach((n, i) => {
    for (let tries = 0, got = 0; tries < n * 20 && got < n; tries++) if (place(MANHOLE + i)) got++;
  });
  LIDS.set(
    name,
    put.filter((q) => q.kind === MANHOLE).map((q) => [q.x, q.y + 0.02, q.z]),
  );
  const want = put.length + Math.round(d.n * (lite ? 0.5 : 1));
  for (let tries = 0; tries < want * 12 && put.length < want; tries++) place(d.kinds[Math.floor(R() * d.kinds.length)]);
  if (!put.length) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geo.setAttribute("aLook", new THREE.Float32BufferAttribute(look, 4));
  geo.setIndex(idx);
  const map = { value: null as THREE.Texture | null };
  void loadImage("textures/stains.webp", { srgb: true, flipY: true, aniso: 8, arena: true })
    .then((t) => (map.value = t))
    .catch(() => undefined);
  const mesh = new THREE.Mesh(
    geo,
    new THREE.ShaderMaterial({
      uniforms: { map, tNoise: { value: noiseTexture() }, fogDensity: { value: fogDensity } },
      vertexShader: `attribute vec4 aLook; varying vec2 vUv; varying float vD; varying vec3 vW; flat varying vec4 vL;
        void main(){ vUv = uv; vL = aLook; vW = position;
        vec4 mv = modelViewMatrix * vec4(position, 1.0); vD = -mv.z; gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `${RAW}uniform sampler2D map; uniform sampler2D tNoise; uniform float fogDensity;
        varying vec2 vUv; varying float vD; varying vec3 vW; flat varying vec4 vL;
        void main(){ vec3 c = texture2D(map, vUv).rgb;
          float n = texture2D(tNoise, vW.xz / 3.7).g;
          // (how deep it lies here, without the grain of its picture: the film is as smooth as the pool)
          float deep = 1.0 - dot(texture2D(map, vUv, 3.0).rgb, vec3(0.33));
          c = mix(c, c * 2.0, vL.w);
          c = mix(vec3(1.0), c, vL.x);
          // wet: the sky off it at a low angle, broken by the ground's grain; a film of oil in its colours at any
          float up = normalize(cameraPosition - vW).y;
          float low = (1.0 - up) * (1.0 - up); low *= low;
          vec3 hue = 0.5 + 0.5 * cos(6.283 * (vec3(0.0, 0.33, 0.67) + deep * 1.5 + n * 0.4 + up * 0.8));
          vec3 shine = vec3(0.92, 1.0, 1.1) * low * 3.0;
          shine = mix(shine, hue * (0.7 + 3.2 * low), vL.z * 0.42);
          c *= 1.0 + vL.y * smoothstep(0.1, 0.4, deep) * (0.6 + 0.8 * n) * shine;
          gl_FragColor = vec4(mix(vec3(1.0), c, exp(-fogDensity * max(vD - 8.0, 0.0))), 1.0); }`,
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
