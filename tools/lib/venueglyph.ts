// The venue map's glyphs (src/ui/venueMap.ts), drawn from the arenas themselves: each one's collision triangles seen
// from above on a coarse grid, cut into regions by height or by set piece (LAYERS says which make that arena
// recognisable), their edges traced and simplified. The wall is the air fence. A glyph is centred on 0,0 in a box about
// 100 across, all nine to one visual weight, not to one scale.
import { buildArena, fenceOf, type ArenaDef, type Tri } from "../../src/sim/arena.ts";
import { BATTLE_ARENAS } from "../../src/sim/arenas/battle.ts";

export interface Glyph {
  /** The wall's half sizes; one number: a round arena's radius. */
  wall: number[];
  /** What stands in it, filled. */
  solid: string;
  /** What is cut into it or open (a river, a shaft, a pit), outlined. */
  open: string;
}

interface Layer {
  as: "solid" | "open";
  /** The height of the topmost surface (m), from .. to. */
  y: [number, number];
  /** Ignore everything that starts above this (a roof). */
  under?: number;
  /** Only this set piece. */
  tag?: string;
  /** Smaller pieces than this are left out (m²). */
  min?: number;
}

const PIT = -900;
export const LAYERS: Record<string, Layer[]> = {
  stadium: [{ as: "solid", y: [2.5, 99], min: 260 }],
  melee: [
    { as: "solid", y: [5, 13], under: 12, min: 700 },
    { as: "open", y: [PIT, -1], min: 100 },
  ],
  tundra: [
    { as: "open", y: [PIT, -0.8], min: 300 },
    { as: "solid", y: [3.5, 99], min: 330 },
  ],
  atomic: [
    { as: "solid", y: [3, 14], min: 1000 },
    { as: "open", y: [-999, -10], min: 100 },
  ],
  downtown: [
    { as: "solid", y: [6, 14], min: 200 },
    { as: "open", y: [14, 99], min: 400 },
  ],
  plaza: [{ as: "solid", y: [2.5, 99], min: 500 }],
  roadkill: [{ as: "solid", y: [6.5, 99], min: 500 }],
  dungeon: [
    { as: "solid", y: [6.5, 14], under: 13, min: 300 },
    { as: "open", y: [-999, -5], under: 13, min: 200 },
  ],
  hirise: [
    { as: "solid", y: [-1, 9], under: 9, tag: "corkscrew", min: 40 },
    { as: "open", y: [PIT, 22], min: 300 },
  ],
  // (the hall under its vault: what stands in it, the ways down)
  station: [
    { as: "solid", y: [13, 21], under: 20, min: 120 },
    { as: "open", y: [PIT, 7.9], under: 20, min: 90 },
  ],
};

const N = 100;

/** The topmost surface's height over an N x N grid across the arena (-999: nothing there). */
function heights(tris: Tri[], hx: number, hz: number, cell: number, l: Layer): Float64Array {
  const H = new Float64Array(N * N).fill(-999);
  for (const t of tris) {
    if (l.under !== undefined && Math.min(t.a.y, t.b.y, t.c.y) > l.under) continue;
    const X = [t.a, t.b, t.c].map((p) => p.x / cell + N / 2);
    const Z = [t.a, t.b, t.c].map((p) => p.z / cell + N / 2);
    const D = (X[1] - X[0]) * (Z[2] - Z[0]) - (X[2] - X[0]) * (Z[1] - Z[0]);
    if (Math.abs(D) < 1e-9) continue;
    for (let j = Math.max(0, Math.floor(Math.min(...Z))); j <= Math.min(N - 1, Math.max(...Z)); j++)
      for (let i = Math.max(0, Math.floor(Math.min(...X))); i <= Math.min(N - 1, Math.max(...X)); i++) {
        const px = i + 0.5,
          pz = j + 0.5;
        const u = ((px - X[0]) * (Z[2] - Z[0]) - (X[2] - X[0]) * (pz - Z[0])) / D;
        const v = ((X[1] - X[0]) * (pz - Z[0]) - (px - X[0]) * (Z[1] - Z[0])) / D;
        if (u < 0 || v < 0 || u + v > 1) continue;
        H[j * N + i] = Math.max(H[j * N + i], t.a.y + u * (t.b.y - t.a.y) + v * (t.c.y - t.a.y));
      }
  }
  return H;
}

/** Drops the pieces under `min` cells, and fills the holes under it. */
function sweep(on: Uint8Array, min: number): void {
  for (const want of [1, 0]) {
    const seen = new Uint8Array(N * N);
    for (let s = 0; s < N * N; s++) {
      if (seen[s] || on[s] !== want) continue;
      const piece = [s];
      seen[s] = 1;
      for (let k = 0; k < piece.length; k++) {
        const i = piece[k] % N,
          j = (piece[k] - i) / N;
        for (const [a, b] of [
          [i + 1, j],
          [i - 1, j],
          [i, j + 1],
          [i, j - 1],
        ]) {
          const n = b * N + a;
          if (a < 0 || b < 0 || a >= N || b >= N || seen[n] || on[n] !== want) continue;
          seen[n] = 1;
          piece.push(n);
        }
      }
      if (piece.length < min) for (const c of piece) on[c] = 1 - want;
    }
  }
}

type P = [number, number];

/** Douglas-Peucker on an open line. */
function thin(p: P[], eps: number): P[] {
  if (p.length < 3) return p;
  const [a, b] = [p[0], p[p.length - 1]];
  const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
  let far = 0,
    at = 0;
  for (let i = 1; i < p.length - 1; i++) {
    const d = l
      ? Math.abs((b[0] - a[0]) * (p[i][1] - a[1]) - (b[1] - a[1]) * (p[i][0] - a[0])) / l
      : Math.hypot(p[i][0] - a[0], p[i][1] - a[1]);
    if (d > far) ((far = d), (at = i));
  }
  return far <= eps ? [a, b] : [...thin(p.slice(0, at + 1), eps).slice(0, -1), ...thin(p.slice(at), eps)];
}

/** The region's edges as closed loops of grid corners (holes the other way round). */
function trace(on: Uint8Array): P[][] {
  const at = (i: number, j: number) => i >= 0 && j >= 0 && i < N && j < N && on[j * N + i] === 1;
  const next = new Map<number, number[]>();
  const edge = (x0: number, y0: number, x1: number, y1: number) => {
    const k = y0 * (N + 1) + x0;
    next.set(k, [...(next.get(k) ?? []), y1 * (N + 1) + x1]);
  };
  for (let j = 0; j < N; j++)
    for (let i = 0; i < N; i++) {
      if (!at(i, j)) continue;
      if (!at(i, j - 1)) edge(i, j, i + 1, j);
      if (!at(i + 1, j)) edge(i + 1, j, i + 1, j + 1);
      if (!at(i, j + 1)) edge(i + 1, j + 1, i, j + 1);
      if (!at(i - 1, j)) edge(i, j + 1, i, j);
    }
  const loops: P[][] = [];
  for (const start of next.keys()) {
    while (next.get(start)?.length) {
      const loop: P[] = [];
      let k = start;
      do {
        loop.push([k % (N + 1), Math.floor(k / (N + 1))]);
        k = next.get(k)!.pop()!;
      } while (k !== start);
      loops.push(loop);
    }
  }
  return loops;
}

function simple(loop: P[]): P[] {
  // (a closed line is thinned in two halves, split at the corner farthest from its centre and the one farthest from that)
  const far = (from: P) =>
    loop.reduce((m, p, i) => {
      const d = (q: P) => Math.hypot(q[0] - from[0], q[1] - from[1]);
      return d(p) > d(loop[m]) + 1e-9 ? i : m;
    }, 0);
  const mid: P = [0, 1].map((k) => loop.reduce((s, p) => s + p[k], 0) / loop.length) as P;
  const a = far(mid);
  const turned = [...loop.slice(a), ...loop.slice(0, a)];
  loop = turned;
  const b = far(turned[0]);
  return [
    ...thin(turned.slice(0, b + 1), 1.05).slice(0, -1),
    ...thin([...turned.slice(b), turned[0]], 1.05).slice(0, -1),
  ];
}

/** Edges a cell off the straight are straight. */
function square(p: P[]): P[] {
  const q = p.map((v) => [...v] as P);
  for (let i = 0; i < q.length; i++) {
    const a = q[i],
      b = q[(i + 1) % q.length];
    for (const k of [0, 1])
      if (a[k] !== b[k] && Math.abs(a[k] - b[k]) <= 1 && Math.abs(a[1 - k] - b[1 - k]) > 4) a[k] = b[k];
  }
  return q;
}

export function glyphOf(id: string, def: ArenaDef): Glyph {
  const f = fenceOf(def);
  if (!f) throw new Error(`${id} has no fence`);
  const round = "r" in f;
  const [hx, hz] = round ? [f.r, f.r] : [f.hx, f.hz];
  const cell = (2 * Math.max(hx, hz)) / N;
  // one weight: the same area where the longer side allows it
  const k = Math.min(42 / Math.sqrt(hx * hz), 50 / Math.max(hx, hz));
  const num = (v: number) => String(Math.round(v * 2) / 2 || 0);
  const whole = buildArena(def).col;
  const out: Glyph = { wall: round ? [+num(hx * k)] : [+num(hx * k), +num(hz * k)], solid: "", open: "" };
  for (const l of LAYERS[id]) {
    const tris = l.tag ? buildArena({ ...def, prims: def.prims.filter((p) => p.tag === l.tag) }).col : whole;
    const H = heights(tris, hx, hz, cell, l);
    const on = new Uint8Array(N * N);
    for (let c = 0; c < N * N; c++) {
      const x = ((c % N) + 0.5 - N / 2) * cell,
        z = (Math.floor(c / N) + 0.5 - N / 2) * cell;
      const inside = round ? Math.hypot(x, z) < hx - cell * 2 : Math.abs(x) < hx && Math.abs(z) < hz;
      on[c] = inside && H[c] >= l.y[0] && H[c] <= l.y[1] ? 1 : 0;
    }
    sweep(on, (l.min ?? 0) / (cell * cell));
    for (const loop of trace(on)) {
      const p = square(simple(loop)).map(([x, z]) => `${num((x - N / 2) * cell * k)} ${num((z - N / 2) * cell * k)}`);
      if (p.length > 2) out[l.as] += `M${p.join("L")}Z`;
    }
  }
  return out;
}

const all = (): [string, Glyph][] => Object.keys(BATTLE_ARENAS).map((id) => [id, glyphOf(id, BATTLE_ARENAS[id])]);

/** src/ui/venueGlyphs.ts, as it should be. */
export function glyphFile(): string {
  // (as prettier has it: a long string goes on a line of its own, unless its key is a short one)
  const line = (k: string, v: string) =>
    k === "solid" && v.length > 105 ? `    ${k}:\n      "${v}",\n` : `    ${k}: "${v}",\n`;
  const row = ([id, g]: [string, Glyph]) =>
    `  ${id}: {\n    wall: [${g.wall.join(", ")}],\n${line("solid", g.solid)}${line("open", g.open)}  },\n`;
  return `// Generated from the arenas by \`pnpm glyphs\` (tools/venueglyphs.ts): don't edit.
export const VENUE_GLYPHS: Record<string, { wall: number[]; solid: string; open: string }> = {
${all().map(row).join("")}};
`;
}

/** The nine side by side (SVG), to look at. */
export function sheet(): string {
  const one = ([, g]: [string, Glyph], i: number) => {
    const [x, z = x] = g.wall;
    return `<g transform="translate(${60 + i * 120} 60)"><rect x="${-x}" y="${-z}" width="${2 * x}" height="${2 * z}" rx="${g.wall[1] ? 0 : x}" stroke-width="4"/><path d="${g.solid}" fill="#f2efe8" fill-rule="evenodd" stroke="none"/><path d="${g.open}" stroke-width="3"/></g>`;
  };
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 120" fill="none" stroke="#f2efe8"><rect width="1200" height="120" fill="#0a0b0f" stroke="none"/>${all().map(one).join("")}</svg>`;
}
