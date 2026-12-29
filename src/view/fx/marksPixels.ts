// The battle marks' atlas (src/view/fx/marks.ts): pure maths, made in the art worker. A 1024 px square: two blasts of 512
// over eight marks of 256. What a texel says is not a colour but what happened there, and the floor's own kind says how
// that looks: R soot, G the surface broken or melted through, B what stays hot, A bits thrown about. All four are 0 at a
// tile's edge.
export const M = 1024;

/** x, y, size (px) in the order of `Mark` (marks.ts). */
export const TILES: readonly (readonly [number, number, number])[] = [
  [0, 0, 512],
  [512, 0, 512],
  [0, 512, 256],
  [256, 512, 256],
  [512, 512, 256],
  [768, 512, 256],
  [0, 768, 256],
  [256, 768, 256],
  [512, 768, 256],
  [768, 768, 256],
];

function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;
}
const sat = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth = (a: number, b: number, v: number) => {
  const t = sat((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};

/** Value noise, three octaves from 6 cells, about 0..1, tiling: worked out once, each user reads it somewhere else. */
const T = 512;
let table: Float32Array | null = null;
function made(): Float32Array {
  const out = new Float32Array(T * T),
    r = rng(77);
  for (const [c, a] of [
    [6, 0.57],
    [12, 0.285],
    [24, 0.145],
  ]) {
    const g = Float32Array.from({ length: c * c }, r);
    for (let y = 0; y < T; y++) {
      const fy = (y / T) * c,
        y0 = Math.floor(fy),
        ty = fy - y0,
        sy = ty * ty * (3 - 2 * ty),
        ya = y0 * c,
        yb = ((y0 + 1) % c) * c;
      for (let x = 0; x < T; x++) {
        const fx = (x / T) * c,
          x0 = Math.floor(fx),
          tx = fx - x0,
          sx = tx * tx * (3 - 2 * tx),
          xb = (x0 + 1) % c;
        const p = g[ya + x0] + (g[ya + xb] - g[ya + x0]) * sx,
          q = g[yb + x0] + (g[yb + xb] - g[yb + x0]) * sx;
        out[y * T + x] += (p + (q - p) * sy) * a;
      }
    }
  }
  return out;
}
/** Over -1..1 squared, about `cells` a side. */
function noise(seed: number, cells: number): (x: number, y: number) => number {
  const g = (table ??= made()),
    k = (cells / 6) * T * 0.5,
    ox = T * 8 + ((seed * 197) % T),
    oy = T * 8 + ((seed * 331) % T);
  return (x, y) => g[((y * k + oy) & (T - 1)) * T + ((x * k + ox) & (T - 1))];
}

/** Noise round a circle: `n` values, eased between. */
function round(seed: number, n: number): (ang: number) => number {
  const r = rng(seed),
    g = Float32Array.from({ length: n }, r);
  return (ang) => {
    const f = (ang / (Math.PI * 2) + 1) * n,
      i = Math.floor(f),
      t = f - i;
    return g[i % n] + (g[(i + 1) % n] - g[i % n]) * t * t * (3 - 2 * t);
  };
}

type Px = (x: number, y: number, r: number, ang: number, out: Float32Array) => void;

/** A burn with soot thrown out in streaks; `core` how far the burnt middle goes, `reach` the streaks. */
function burst(seed: number, core: number, broken: number, reach: number): Px {
  const n = noise(seed, 6),
    fine = noise(seed + 1, 20),
    far = round(seed + 2, 23),
    thin = round(seed + 3, 97),
    hair = round(seed + 4, 211);
  return (x, y, r, ang, o) => {
    const a = ang + (n(x, y) - 0.5) * 0.12,
      m = n(x, y),
      len = core + 0.1 + (reach - core) * far(a) ** 1.4;
    const mid = 1 - smooth(core * 0.6, core * 1.35, r + (m - 0.5) * 0.3);
    const ray = (1 - smooth(len * 0.45, len, r)) * smooth(0.25, 0.75, thin(a) * 0.65 + hair(a) * 0.35 + 0.12);
    const haze = (1 - smooth(core * 0.7, reach * 0.8, r)) * 0.32;
    // (the very middle is blown clean)
    const clean = 1 - 0.4 * (1 - smooth(0, broken * 1.2, r));
    o[0] = sat((mid * 0.95 + ray * 0.72 + haze) * (0.62 + 0.6 * fine(x, y))) * clean;
    o[1] = 1 - smooth(broken * 0.6, broken * 1.5, r + (fine(x, y) - 0.5) * 0.24);
    const crack = 1 - smooth(0, 0.09, Math.abs(m - 0.5));
    o[2] = crack * (1 - smooth(core * 0.35, core * 1.1, r));
    o[3] = 0;
  };
}

function painters(): Px[] {
  const n1 = noise(101, 7),
    n2 = noise(102, 22),
    arc = round(103, 31),
    drip = round(104, 41);
  const r9 = rng(9);
  const pits = Array.from({ length: 9 }, (_, i) => {
    const a = i * 2.4 + r9() * 0.7,
      d = i ? 0.2 + 0.52 * Math.sqrt(r9()) : 0.05;
    return [Math.cos(a) * d, Math.sin(a) * d, 0.055 + r9() * 0.075];
  });
  const pock = (seed: number, size: number, long: number): Px => {
    const star = round(seed, 13),
      m = noise(seed + 1, 9);
    return (x, y, _r, _a, o) => {
      const r = Math.hypot(x * long, y),
        ang = Math.atan2(y, x * long);
      const e = r + (m(x, y) - 0.5) * 0.2 - star(ang) * 0.16;
      o[1] = 1 - smooth(size * 0.55, size, e);
      o[0] = (1 - smooth(size * 0.7, size * 2.1, e)) * 0.6;
      o[2] = (1 - smooth(0, size, r)) * 0.8;
      o[3] = 0;
    };
  };
  return [
    burst(11, 0.27, 0.1, 0.97),
    burst(12, 0.31, 0.12, 0.92),
    // plasma: a pool of glazed floor, crazed as it cooled, in a tight ring of soot that ran a little
    (x, y, r, ang, o) => {
      const e = r + (n1(x, y) - 0.5) * 0.14;
      const glaze = 1 - smooth(0.4, 0.5, e);
      const craze = 1 - smooth(0, 0.05, Math.abs(n1(x * 0.9, y * 0.9) - 0.5));
      const craze2 = 1 - smooth(0, 0.045, Math.abs(n2(x * 0.6, y * 0.6) - 0.5));
      const len = 0.62 + 0.3 * (0.5 * drip(ang) + 0.5 * n2(x * 0.5, y * 0.5));
      o[0] = sat(smooth(0.3, 0.5, e) * (1 - smooth(len * 0.78, len, e)) * (0.7 + 0.4 * n2(x, y)) + glaze * 0.3);
      o[1] = glaze;
      o[2] = sat(glaze * (0.07 + 0.85 * Math.max(craze, craze2 * 0.7)) + 0.45 * Math.exp(-(((e - 0.47) / 0.05) ** 2)));
      o[3] = 0;
    },
    // a grenade: pits in a cluster under one thin burn
    (x, y, r, _ang, o) => {
      let pit = 0,
        halo = 0;
      for (const [px, py, pr] of pits) {
        const d = Math.hypot(x - px, y - py) + (n2(x, y) - 0.5) * 0.06;
        pit = Math.max(pit, 1 - smooth(pr * 0.6, pr, d));
        halo = Math.max(halo, 1 - smooth(pr, pr * 2.6, d));
      }
      o[0] = sat(halo * 0.75 + (1 - smooth(0.25, 0.85, r + (n1(x, y) - 0.5) * 0.5)) * 0.42);
      o[1] = pit;
      o[2] = pit * 0.7;
      o[3] = 0;
    },
    // a mine: a bowl dug out, a dark ring round it
    (x, y, r, ang, o) => {
      const e = r + (n1(x, y) - 0.5) * 0.16 + (n2(x, y) - 0.5) * 0.06;
      const ring = smooth(0.24, 0.38, e) * (1 - smooth(0.44, 0.66, e));
      const ray = (1 - smooth(0.5, 0.65 + 0.3 * arc(ang), r)) * smooth(0.4, 0.9, drip(ang)) * 0.4;
      o[0] = sat(ring * 0.95 + ray + (1 - smooth(0.1, 0.4, e)) * 0.35);
      o[1] = 1 - smooth(0.26, 0.37, e);
      o[2] = (1 - smooth(0.05, 0.36, e)) * (1 - smooth(0, 0.1, Math.abs(n1(x, y) - 0.5)));
      o[3] = 0;
    },
    pock(31, 0.3, 1),
    // the sonic dome's foot: a worn ring, in patches
    (x, y, r, ang, o) => {
      const e = r + (n1(x, y) - 0.5) * 0.05;
      const band = smooth(0.66, 0.84, e) * (1 - smooth(0.88, 0.95, e));
      o[0] = band * smooth(0.25, 0.7, arc(ang) * 0.6 + n2(x, y) * 0.5) * 0.5 + (1 - smooth(0.1, 0.8, r)) * 0.08;
      o[1] = o[2] = o[3] = 0;
    },
    // under a wreck: burnt oil and paint, no middle to it, embers in the ash
    (x, y, r, _ang, o) => {
      const e = r + (n1(x, y) - 0.5) * 0.75;
      const body = 1 - smooth(0.42, 0.72, e);
      o[0] = sat(body * (0.75 + 0.45 * n2(x, y)) + (1 - smooth(0.5, 0.9, e)) * 0.25);
      o[1] = 0;
      o[2] = body * smooth(0.58, 0.74, n2(x * 2.1, y * 2.1));
      o[3] = body * smooth(0.62, 0.74, n2(y * 0.9, x * 0.9)) * 0.75;
    },
    burst(13, 0.24, 0.15, 0.8),
    pock(33, 0.26, 0.62),
  ];
}

/** Bits thrown about a tile's middle: how many, how near and far (of the half), how big (px). */
const BITS: Record<number, [number, number, number, number]> = {
  0: [170, 0.16, 0.85, 3.4],
  1: [170, 0.18, 0.85, 3.4],
  3: [60, 0.1, 0.8, 2.2],
  4: [150, 0.36, 0.92, 2.9],
  7: [40, 0.1, 0.8, 2.4],
  8: [50, 0.15, 0.75, 2.2],
};

export function marksPixels(): Uint8Array {
  const data = new Uint8Array(M * M * 4),
    o = new Float32Array(4);
  painters().forEach((fn, t) => {
    const [ox, oy, s] = TILES[t];
    for (let j = 0; j < s; j++)
      for (let i = 0; i < s; i++) {
        const x = ((i + 0.5) / s) * 2 - 1,
          y = ((j + 0.5) / s) * 2 - 1,
          r = Math.hypot(x, y);
        if (r > 0.985) continue;
        fn(x, y, r, Math.atan2(y, x), o);
        const edge = 255 * (1 - smooth(0.88, 0.98, r)),
          at = ((oy + j) * M + ox + i) * 4;
        for (let k = 0; k < 4; k++) data[at + k] = Math.round(sat(o[k]) * edge);
      }
    const bits = BITS[t];
    if (!bits) return;
    const [n, near, far, size] = bits,
      r = rng(700 + t);
    for (let k = 0; k < n; k++) {
      const a = r() * Math.PI * 2,
        d = near + (far - near) * r() ** 1.6,
        cx = (0.5 + Math.cos(a) * d * 0.5) * s,
        cy = (0.5 + Math.sin(a) * d * 0.5) * s,
        w = size * (0.35 + 0.65 * r() ** 2),
        tall = 0.55 + 0.45 * r(),
        turn = r() * Math.PI,
        c = Math.cos(turn),
        q = Math.sin(turn);
      for (let j = Math.floor(cy - w - 1); j <= cy + w + 1; j++)
        for (let i = Math.floor(cx - w - 1); i <= cx + w + 1; i++) {
          if (i < 0 || j < 0 || i >= s || j >= s) continue;
          const dx = i + 0.5 - cx,
            dy = j + 0.5 - cy;
          const e = Math.max(Math.abs(dx * c + dy * q), Math.abs(dy * c - dx * q) / tall);
          const at = ((oy + j) * M + ox + i) * 4 + 3;
          data[at] = Math.max(data[at], Math.round(255 * sat(w - e + 0.5)));
        }
    }
  });
  table = null;
  return data;
}
