// The effects atlas: one 1024 x 1024 RGBA texture of 4 x 4 procedural sprites (made once at start-up, no files),
// so every particle, decal and projectile sprite can share one texture and one draw per blend mode. RGB carries
// shading (smoke puffs are lit from above, fire tongues are hot at the root), A the coverage.
import * as THREE from "three";

export const enum Tile {
  Glow = 0,
  Core = 1,
  Streak = 2,
  Star = 3,
  Puff0 = 4,
  Puff1 = 5,
  Puff2 = 6,
  Puff3 = 7,
  Ring = 8,
  Shock = 9,
  Scorch = 10,
  Shard = 11,
  Arc = 12,
  Plus = 13,
  Flame = 14,
  Disc = 15,
}

const S = 256;
const G = 4;

function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;
}

/** Tileable 2D value noise with fBm; `cells` lattice cells per tile. */
function noise2(seed: number, cells: number): (x: number, y: number) => number {
  const r = rng(seed);
  const g = Float32Array.from({ length: cells * cells }, r);
  const at = (i: number, j: number) => g[(((j % cells) + cells) % cells) * cells + (((i % cells) + cells) % cells)];
  return (x, y) => {
    const fx = x * cells,
      fy = y * cells;
    const x0 = Math.floor(fx),
      y0 = Math.floor(fy);
    const tx = fx - x0,
      ty = fy - y0;
    const sx = tx * tx * (3 - 2 * tx),
      sy = ty * ty * (3 - 2 * ty);
    const a = at(x0, y0) + (at(x0 + 1, y0) - at(x0, y0)) * sx;
    const b = at(x0, y0 + 1) + (at(x0 + 1, y0 + 1) - at(x0, y0 + 1)) * sx;
    return a + (b - a) * sy;
  };
}

function fbm(seed: number, base: number, oct = 4): (x: number, y: number) => number {
  const ns = Array.from({ length: oct }, (_, i) => noise2(seed + i * 77, base << i));
  return (x, y) => {
    let v = 0,
      a = 0.5,
      t = 0;
    for (const n of ns) {
      v += n(x, y) * a;
      t += a;
      a *= 0.5;
    }
    return v / t;
  };
}

const sat = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth = (a: number, b: number, v: number) => {
  const t = sat((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};

type Px = (u: number, v: number) => [number, number, number, number];

function tiles(): Px[] {
  const puff = (seed: number): Px => {
    const n = fbm(seed, 4, 5);
    const warp = fbm(seed + 9, 3, 3);
    return (u, v) => {
      const dx = u - 0.5,
        dy = v - 0.5;
      const wx = (warp(u, v) - 0.5) * 0.18,
        wy = (warp(v + 0.3, u) - 0.5) * 0.18;
      const r = Math.hypot(dx + wx, dy + wy) * 2;
      const r0 = Math.hypot(dx, dy) * 2;
      const d = n(u, v);
      const a = sat((1 - smooth(0.3, 0.95, r + (d - 0.5) * 0.7)) * (0.55 + d * 0.8)) * (1 - smooth(0.7, 0.97, r0));
      // lit from above (v = 0 is the top of the sprite): bright crown, dark belly
      const light = 0.55 + 0.45 * sat(0.5 - dy * 1.4 + (d - 0.5) * 0.6);
      return [light, light, light, a];
    };
  };
  const scorchN = fbm(31, 5, 5);
  const shardR = rng(5);
  const shardPts = Array.from({ length: 7 }, (_, i) => {
    const a = (i / 7) * Math.PI * 2 + shardR() * 0.5;
    const r = 0.22 + shardR() * 0.22;
    return [0.5 + Math.cos(a) * r, 0.5 + Math.sin(a) * r];
  });
  const inPoly = (x: number, y: number) => {
    let c = false;
    for (let i = 0, j = shardPts.length - 1; i < shardPts.length; j = i++) {
      const [xi, yi] = shardPts[i],
        [xj, yj] = shardPts[j];
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
    }
    return c;
  };
  const arcN = fbm(41, 6, 3);
  const flameN = fbm(51, 4, 4);
  return [
    // Glow: soft gaussian
    (u, v) => {
      const r2 = ((u - 0.5) ** 2 + (v - 0.5) ** 2) * 4;
      const a = Math.exp(-r2 * 4.5) * (1 - smooth(0.8, 1, Math.sqrt(r2)));
      return [1, 1, 1, a];
    },
    // Core: hot centre + wide falloff
    (u, v) => {
      const r = Math.hypot(u - 0.5, v - 0.5) * 2;
      const a = sat(Math.exp(-r * r * 30) + 0.35 * Math.exp(-r * r * 5)) * (1 - smooth(0.85, 1, r));
      return [1, 1, 1, a];
    },
    // Streak: a line along u, gaussian across v, tapering ends
    (u, v) => {
      const across = Math.exp(-(((v - 0.5) * 2) ** 2) * 14);
      const along = Math.sin(Math.PI * sat(u)) ** 0.6;
      return [1, 1, 1, across * along];
    },
    // Star: 4-point flare + core
    (u, v) => {
      const dx = Math.abs(u - 0.5) * 2,
        dy = Math.abs(v - 0.5) * 2;
      const r = Math.hypot(dx, dy);
      const ray = Math.exp(-dy * 40) * (1 - dx) + Math.exp(-dx * 40) * (1 - dy);
      const d1 = Math.abs(dx - dy);
      const diag = Math.exp(-d1 * 22) * sat(1 - r * 1.3) * 0.35;
      const a = sat(ray + diag + Math.exp(-r * r * 14)) * (1 - smooth(0.9, 1, r));
      return [1, 1, 1, a];
    },
    puff(11),
    puff(12),
    puff(13),
    puff(14),
    // Ring: thin bright ring
    (u, v) => {
      const r = Math.hypot(u - 0.5, v - 0.5) * 2;
      return [1, 1, 1, Math.exp(-(((r - 0.86) / 0.06) ** 2))];
    },
    // Shock: a ring with a soft trailing inside
    (u, v) => {
      const r = Math.hypot(u - 0.5, v - 0.5) * 2;
      const edge = Math.exp(-(((r - 0.9) / 0.05) ** 2));
      const inner = smooth(0.3, 0.9, r) * (1 - smooth(0.88, 0.96, r)) * 0.35;
      return [1, 1, 1, sat(edge + inner)];
    },
    // Scorch: irregular dark blotch with radial streaks, soft edge
    (u, v) => {
      const dx = u - 0.5,
        dy = v - 0.5;
      const r = Math.hypot(dx, dy) * 2;
      const ang = Math.atan2(dy, dx);
      const rays = 0.5 + 0.5 * Math.sin(ang * 9 + Math.sin(ang * 4) * 2);
      const n = scorchN(u, v);
      const edge = 1 - smooth(0.45 + rays * 0.25, 1.0, r + (n - 0.5) * 0.5);
      const a = sat(edge * (0.6 + n * 0.5));
      const c = 0.12 + n * 0.15;
      return [c, c * 0.95, c * 0.9, a];
    },
    // Shard: a flat irregular chunk with a lit edge
    (u, v) => {
      if (!inPoly(u, v)) return [0, 0, 0, 0];
      const shade = 0.55 + 0.45 * sat(1 - v * 1.4 + u * 0.3);
      return [shade, shade, shade, 1];
    },
    // Arc: crackling electric lines
    (u, v) => {
      const r = Math.hypot(u - 0.5, v - 0.5) * 2;
      const n = arcN(u, v);
      const line = Math.exp(-(((n - 0.5) / 0.025) ** 2));
      const a = sat(line * (1 - smooth(0.6, 1, r)) + Math.exp(-r * r * 10) * 0.4);
      return [1, 1, 1, a];
    },
    // Plus: a soft cross (repair sparkles)
    (u, v) => {
      const dx = Math.abs(u - 0.5) * 2,
        dy = Math.abs(v - 0.5) * 2;
      const bar = (a: number, b: number) => (1 - smooth(0.16, 0.24, a)) * (1 - smooth(0.62, 0.72, b));
      const a = sat(bar(dx, dy) + bar(dy, dx));
      const glow = Math.exp(-(dx * dx + dy * dy) * 3) * 0.5;
      return [1, 1, 1, sat(a + glow)];
    },
    // Flame: a tongue, root at u = 1 (hot, white; the head of a streak), licking back along -u
    (uu, v) => {
      const u = 1 - uu;
      const n = flameN(u * 0.7, v);
      const w = 0.4 * Math.sin(Math.PI * Math.min(1, u * 0.85 + 0.15)) ** 0.7 * (0.75 + n * 0.5);
      const d = Math.abs(v - 0.5) / Math.max(0.001, w);
      const a = sat(1 - smooth(0.5, 1, d)) * smooth(0, 0.08, u) * (1 - smooth(0.7, 1, u));
      const hot = sat(1 - u * 1.4);
      return [1, 0.75 + hot * 0.25, 0.5 + hot * 0.5, a];
    },
    // Disc: a solid soft-edged disc (light pools, bubbles)
    (u, v) => {
      const r = Math.hypot(u - 0.5, v - 0.5) * 2;
      return [1, 1, 1, (1 - r * r) ** 2 * (r < 1 ? 1 : 0)];
    },
  ];
}

let atlas: THREE.DataTexture | null = null;

export function fxAtlas(): THREE.DataTexture {
  if (atlas) return atlas;
  const W = S * G;
  const data = new Uint8Array(W * W * 4);
  tiles().forEach((fn, t) => {
    const ox = (t % G) * S,
      oy = Math.floor(t / G) * S;
    for (let y = 0; y < S; y++)
      for (let x = 0; x < S; x++) {
        const [r, g, b, a] = fn((x + 0.5) / S, (y + 0.5) / S);
        const i = ((oy + y) * W + ox + x) * 4;
        data[i] = Math.round(sat(r) * 255);
        data[i + 1] = Math.round(sat(g) * 255);
        data[i + 2] = Math.round(sat(b) * 255);
        data[i + 3] = Math.round(sat(a) * 255);
      }
  });
  atlas = new THREE.DataTexture(data, W, W, THREE.RGBAFormat);
  atlas.generateMipmaps = true;
  atlas.minFilter = THREE.LinearMipmapLinearFilter;
  atlas.magFilter = THREE.LinearFilter;
  atlas.anisotropy = 1;
  atlas.needsUpdate = true;
  return atlas;
}

/** GLSL: the uv of tile `t` (float) in the atlas for a quad uv in [0,1]. Half-texel inset against mip bleed. */
export const ATLAS_GLSL = /* glsl */ `
vec2 atlasUv(float t, vec2 uv) {
  float tx = mod(t, ${G}.0), ty = floor(t / ${G}.0);
  uv = clamp(vec2(uv.x, 1.0 - uv.y), 0.004, 0.996);
  return (vec2(tx, ty) + uv) / ${G}.0;
}`;
