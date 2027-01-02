// Everything the view derives from an arena's triangles, as plain typed arrays: the arena mesh's vertex attributes
// (src/view/arenaView.ts draws them), the light map's charts and what lightAt() needs of them, the faces the floor
// decals and the Stadium's ground paint read, shop bays, billboard spots, Tundra's roof heights. A pure function of
// the arena's definition (no three.js, no DOM, no randomness): it runs in a worker while the textures load
// (arenaWorker.ts; arenaPrep.ts asks for it and keeps the result), or on the main thread where there is no worker, or
// in node. Hundreds of milliseconds of work (seconds on a phone): nothing here belongs on the frame loop's thread.
import { ownJoints } from "./flush.ts";
import { NumMap } from "./numMap.ts";
import { spots } from "./weld.ts";
import { buildTree, type Tree } from "./cullTree.ts";
import { buildOccluders, type Occluder } from "./occluders.ts";
import {
  buildArena,
  giveDrawn,
  Mat,
  meshArrays,
  type Arena,
  type ArenaDef,
  type MeshArrays,
  type MeshModel,
} from "../sim/arena.ts";
import { moundNav, NavGrid, type NavData } from "../sim/nav.ts";
import { layoutOf, placeBoards, type Board } from "./boardSpots.ts";
import { drawnAlias, drawnTris } from "./coplanar.ts";
import { arenaHash, layoutLightmap, THIN_CHARTS } from "./lightmapUV.ts";
import { shopBays, shopCodes, sideSpans, type ShopBay } from "./shopBays.ts";
import { skinOf } from "./matNames.ts";
import { isParked } from "./parkedAt.ts";
import { buildSeams, type SeamMap } from "./seams.ts";
import type { Tri } from "../sim/arena.ts";
import hints from "../../data/lightmaps.json" with { type: "json" };

type RGB = [number, number, number];

/** What the build takes: plain data (it is posted to the worker). */
export interface ArenaGeoInput {
  def: ArenaDef;
  /** Linear albedo per Mat, and per Tri.tint. */
  albedo: Record<number, RGB>;
  tints: Record<string, RGB>;
  /** The arena's skins by name, and whether each keeps the piece's tint (src/view/matNames.ts skinOf). */
  skins: { name: string; tint: boolean }[];
  /** Boards of the dressing, to be checked against the layout with the arena's own. */
  boards: { ribbon: Board[]; around: Board[] };
  /** Models the view draws itself: unpacked with the rest. */
  models: MeshModel[];
  /** The release build's model files the build will read (src/sim/arena.ts MeshModel.drawn). */
  files: { url: string; bytes: ArrayBuffer }[];
}

/** Faces picked out of the drawn ones, in their order: material and corners (a, b, c: 9 numbers each). */
export interface Faces {
  mat: Uint8Array;
  xyz: Float64Array;
}

export interface ArenaGeo {
  /** For src/view/cull.ts: the clusters over the vertex arrays, the big faces. */
  cull: { tree: Tree; occluders: Occluder[] };
  name: string;
  /** Vertex attributes, three vertices a face: name -> values and item size. */
  attrs: Record<string, { array: Float32Array; size: number }>;
  /** Vertices. */
  count: number;
  /** Per vertex the first at its place (weld.ts): the index of the passes that only want depth. */
  spots: Uint32Array;
  /** Bounding sphere (centre, radius) and box (least and greatest corner). */
  sphere: [number, number, number, number];
  box: [number, number, number, number, number, number];
  /** arenaHash of the drawn faces (the bake must have been made for it) and the light map's chart layout. */
  hash: string;
  layout: { size: number; density: number; mode: number };
  /** lightAt's faces: the collision ones (index = the collision world's), then what shows the hidden ones of them. */
  probe: {
    hidden: Uint8Array;
    xyz: Float64Array;
    /** Light map uv per corner. */
    uv: Float32Array;
    /** Hidden face i shows through faces alias[start[i] .. start[i + 1]] (their own hidden ones followed once). */
    start: Int32Array;
    alias: Int32Array;
  };
  /** Level drawn tops, and every drawn ramp and boost face (floorDecals.ts). */
  floor: Faces;
  /** The Stadium: drawn faces that reach the ground (stadiumGround.ts). */
  foot: Faces | null;
  /** Where two grounds meet without a kerb (seams.ts); null: nowhere. */
  seams: SeamMap | null;
  bays: ShopBay[];
  boards: Board[];
  /** Tundra: the top surface's height per cell (env/snow.ts). */
  roof: { h: Float32Array; half: number; n: number } | null;
  /** The generated models' atlases the drawn faces use: the arena's own, the shared props'. */
  model: string | undefined;
  props: boolean;
  meshes: MeshArrays[];
  /** The CPU drivers' nav grid of its collision world (src/sim/nav.ts giveNav). */
  nav: NavData;
  /** ... and with an avalanche's snow lying there (giveMoundNav). */
  navPile: NavData | null;
}

const KNOWN = hints as Record<string, { hash: string; density: number; mode: number } | undefined>;

/** What of it nothing else waits for: the drive graphs, and where the grounds meet. Made beside the rest (arenaPrep.ts has a
 * second worker for them). */
export type ArenaAside = Pick<ArenaGeo, "nav" | "navPile" | "seams">;
export function buildAside({ def, files }: Pick<ArenaGeoInput, "def" | "files">): ArenaAside {
  for (const f of files) giveDrawn(f.url, f.bytes);
  const arena = buildArena(def);
  return {
    seams: buildSeams(drawnTris(arena), def.theme ?? def.name, def.size),
    nav: new NavGrid(arena.world, def.size).data(),
    navPile: moundNav(arena)?.data() ?? null,
  };
}

/** `at`: told after each stage of it, for the loading card's bar. `aside`: buildAside's part, when somebody else makes it. */
export function buildArenaGeo(q: ArenaGeoInput, at: () => void = () => undefined, aside?: ArenaAside): ArenaGeo {
  const { def } = q;
  for (const f of q.files) giveDrawn(f.url, f.bytes);
  const arena = buildArena(def);
  at();
  const tris = drawnTris(arena);
  at();
  const hash = arenaHash(tris);
  // (the search for the density is skipped when the bake left its answer for this geometry: the same uvs)
  const k = KNOWN[def.name];
  const lay = layoutLightmap(tris, def.size / 2, 2048, THIN_CHARTS.get(def.name), k && k.hash === hash ? k : undefined);
  at();
  const mesh = attributes(tris, q);
  if (def.rink) foldLips(tris, mesh, lay.uv);
  if (def.name === "tundra") softDrifts(tris, mesh.nor, mesh.pos);
  const spans = sideSpans(arena);
  const bays = shopBays(arena, spans);
  const canv = awningSpans(tris, spans);
  const shop = shopCodes(arena, spans);
  at();
  const bnd = boundaryDistances(tris);
  at();
  const cull = { tree: buildTree(mesh.pos, tris.length, null), occluders: buildOccluders(tris) };
  at();
  const beside = aside ?? {
    seams: buildSeams(tris, def.theme ?? def.name, def.size),
    nav: new NavGrid(arena.world, def.size).data(),
    navPile: moundNav(arena)?.data() ?? null,
  };
  at();
  return {
    name: def.name,
    attrs: {
      position: { array: mesh.pos, size: 3 },
      normal: { array: mesh.nor, size: 3 },
      color: { array: mesh.col, size: 3 },
      aMat: { array: mesh.mat, size: 1 },
      aEdge: { array: mesh.edge, size: 3 },
      aDir: { array: mesh.dir, size: 2 },
      aLm: { array: lay.uv, size: 2 },
      aTuv: { array: mesh.tuv, size: 3 },
      aTint: { array: mesh.tint, size: 3 },
      aBnd: { array: bnd, size: 3 },
      aCanv: { array: canv, size: 2 },
      aSpan: { array: spans, size: 2 },
      aShop: { array: shop, size: 1 },
    },
    count: tris.length * 3,
    spots: spots(mesh.pos),
    cull,
    ...bounds(mesh.pos),
    hash,
    layout: { size: lay.size, density: lay.density, mode: lay.mode },
    probe: probeFaces(arena, tris, lay.uv),
    floor: faces(tris, (t) => {
      if (t.hidden || t.tex) return false;
      if (t.mat === Mat.Ramp || t.mat === Mat.Boost) return true;
      const ny = (t.b.z - t.a.z) * (t.c.x - t.a.x) - (t.b.x - t.a.x) * (t.c.z - t.a.z);
      return ny > 0 && Math.abs(t.a.y - t.b.y) < 0.01 && Math.abs(t.a.y - t.c.y) < 0.01;
    }),
    foot:
      def.name !== "stadium"
        ? null
        : faces(tris, (t) => {
            const lo = Math.min(t.a.y, t.b.y, t.c.y),
              hi = Math.max(t.a.y, t.b.y, t.c.y);
            return !t.hidden && !(lo > 0.35 || hi < 0.06 || t.mat === Mat.Boost);
          }),
    bays,
    boards: placeBoards(def, q.boards, layoutOf(arena)),
    roof: def.name === "tundra" ? roofHeights(def, arena.tris) : null,
    model: tris.find((t) => t.tex && !t.hidden && t.tex.name !== "props" && !isParked(t))?.tex?.name,
    props: tris.some((t) => t.tex?.name === "props" && !t.hidden),
    meshes: q.models.map(meshArrays),
    ...beside,
  };
}

/** The buffers to hand over instead of copying (every array above, once). */
export function buffersOf(g: ArenaGeo | ArenaAside): ArrayBuffer[] {
  const out = new Set<ArrayBuffer>();
  const walk = (v: unknown): void => {
    if (ArrayBuffer.isView(v)) out.add(v.buffer as ArrayBuffer);
    else if (v && typeof v === "object") for (const x of Object.values(v)) walk(x);
  };
  walk("cull" in g ? [g.cull, g.attrs, g.spots, g.probe, g.floor, g.foot, g.seams, g.roof, g.meshes, g.nav, g.navPile] : [g.nav, g.navPile, g.seams]); // prettier-ignore
  return [...out];
}

function faces(tris: Tri[], use: (t: Tri) => boolean): Faces {
  const list = tris.filter(use);
  const mat = new Uint8Array(list.length),
    xyz = new Float64Array(list.length * 9);
  list.forEach((t, i) => {
    mat[i] = t.mat;
    corners(t, xyz, i * 9);
  });
  return { mat, xyz };
}

function corners(t: Tri, out: Float64Array | Float32Array, o: number): void {
  out[o] = t.a.x;
  out[o + 1] = t.a.y;
  out[o + 2] = t.a.z;
  out[o + 3] = t.b.x;
  out[o + 4] = t.b.y;
  out[o + 5] = t.b.z;
  out[o + 6] = t.c.x;
  out[o + 7] = t.c.y;
  out[o + 8] = t.c.z;
}

function probeFaces(arena: Arena, tris: Tri[], uv: Float32Array): ArenaGeo["probe"] {
  const n = arena.nCol;
  const via = drawnAlias(arena);
  const ids: number[] = Array.from({ length: n }, (_, i) => i);
  const slot = new Map<number, number>();
  const at = (j: number) => {
    if (j < n) return j;
    let s = slot.get(j);
    if (s === undefined) (slot.set(j, (s = ids.length)), ids.push(j));
    return s;
  };
  const start = new Int32Array(n + 1);
  const alias: number[] = [];
  for (let i = 0; i < n; i++) {
    // (a cover that was itself moved shows through its copy)
    if (tris[i].hidden)
      for (const j of via.get(i) ?? []) for (const m of tris[j].hidden ? (via.get(j) ?? []) : [j]) alias.push(at(m));
    start[i + 1] = alias.length;
  }
  const hidden = new Uint8Array(ids.length),
    xyz = new Float64Array(ids.length * 9),
    puv = new Float32Array(ids.length * 6);
  ids.forEach((j, i) => {
    hidden[i] = tris[j].hidden ? 1 : 0;
    corners(tris[j], xyz, i * 9);
    puv.set(uv.subarray(j * 6, j * 6 + 6), i * 6);
  });
  return { hidden, xyz, uv: puv, start, alias: Int32Array.from(alias) };
}

function attributes(tris: Tri[], q: ArenaGeoInput) {
  const n = tris.length;
  const pos = new Float32Array(n * 9),
    nor = new Float32Array(n * 9),
    col = new Float32Array(n * 9),
    mat = new Float32Array(n * 3),
    edge = new Float32Array(n * 9),
    dir = new Float32Array(n * 6),
    tuv = new Float32Array(n * 9),
    tint = new Float32Array(n * 9).fill(1);
  const skins = new Map(q.skins.map((s, i) => [s.name, i]));
  tris.forEach((t, i) => {
    // (ordinary cars are drawn by src/view/parkedCars.ts: these triangles only hold their place in the light map)
    if (t.hidden || isParked(t)) return;
    const { a, b, c: d } = t;
    // the face's normal
    const ax = b.x - a.x,
      ay = b.y - a.y,
      az = b.z - a.z,
      bx = d.x - a.x,
      by = d.y - a.y,
      bz = d.z - a.z;
    const cx = ay * bz - az * by,
      cy = az * bx - ax * bz,
      cz = ax * by - ay * bx;
    const il = 1 / (Math.sqrt(cx * cx + cy * cy + cz * cz) || 1);
    const face = { x: cx * il, y: cy * il, z: cz * il };
    // wall feet below the ground (perimeter boxes start at -1) count from the ground; curved / bevelled pieces
    // count from the whole piece's foot
    const lo = t.span ? t.span[0] : Math.min(a.y, b.y, d.y),
      hi = t.span ? t.span[1] : Math.max(a.y, b.y, d.y);
    const minY = Math.max(lo, Math.min(0, hi)),
      maxY = hi;
    const c = q.albedo[t.mat] ?? q.albedo[Mat.Wall];
    const sx = t.dir ? t.dir[0] : -face.x,
      sz = t.dir ? t.dir[1] : -face.z;
    let boostMid: number | null = null;
    if (t.mat === Mat.Boost && t.dir && face.y > 0.5) {
      const dl = Math.hypot(sx, sz) || 1;
      const cross = [a, b, d].map((p) => (p.x * sz - p.z * sx) / dl);
      boostMid = (Math.min(...cross) + Math.max(...cross)) / 2;
    }
    // (a skin is a whole material: the tint that told a generic layer what it was is dropped)
    const sk = t.tex ? -1 : skinOf(skins, t.part, t.mat);
    const tc = t.tint && (sk < 0 || q.skins[sk].tint) ? q.tints[t.tint] : null;
    corners(t, pos, i * 9);
    for (let k = 0; k < 3; k++) {
      const p = k === 0 ? a : k === 1 ? b : d;
      const o = i * 9 + k * 3;
      const sn = t.ns?.[k] ?? face;
      nor[o] = sn.x;
      nor[o + 1] = sn.y;
      nor[o + 2] = sn.z;
      col.set(c, o);
      // (the skin rides in the fraction: material + (skin + 1) / 128)
      mat[i * 3 + k] = t.mat + (sk + 1) / 128;
      edge[o] = p.y - minY;
      edge[o + 1] = maxY - p.y;
      edge[o + 2] = p.y - lo;
      dir[i * 6 + k * 2] = sx;
      dir[i * 6 + k * 2 + 1] = sz;
      if (tc) tint.set(tc, o);
      // (z: 2 = the arena's own model atlas, 3 = the shared props', + mark / 16)
      if (t.tex) {
        tuv[o] = t.tex.uv[k * 2];
        tuv[o + 1] = t.tex.uv[k * 2 + 1];
        tuv[o + 2] = t.tex.name === "props" ? 3 + (t.tex.mark ?? 0) / 16 : 2;
      } else if (t.wrap) {
        // (z 1.25: laid along the curve whichever way the face looks)
        tuv[o] = t.wrap[k * 2];
        tuv[o + 1] = t.wrap[k * 2 + 1];
        tuv[o + 2] = 1.25;
      } else if (t.lm && !t.lm.pack) {
        tuv[o] = t.lm.uv[k * 2];
        tuv[o + 1] = t.lm.uv[k * 2 + 1];
        tuv[o + 2] = 1;
      } else if (boostMid !== null) {
        // (z 0.25: a boost strip's top; x = its centre line across the push, so the chevrons sit centred on the
        // strip wherever it stands in the world)
        tuv[o] = boostMid;
        tuv[o + 2] = 0.25;
      }
    }
  });
  return { pos, nor, col, mat, edge, dir, tuv, tint };
}

/** The ice sheets on the snow stand a hand high: their sides are drawn as the last of their tops, laid out flat over the snow
 * round them (the top's light, its place in the seams' map), or a line round each outlined the sheet under the snow that is
 * blown over it. */
function foldLips(tris: Tri[], mesh: ReturnType<typeof attributes>, uv: Float32Array): void {
  const key = (p: Tri["a"]) => `${Math.round(p.x * 100)},${Math.round(p.z * 100)}`;
  const tops = new Map<string, number>(),
    lips: number[] = [],
    mid = [0, 0, 0, 0, 0, 0];
  tris.forEach((t, i) => {
    if (t.mat !== Mat.Ice || t.hidden || Math.max(t.a.y, t.b.y, t.c.y) > 0.2 || Math.min(t.a.y, t.b.y, t.c.y) < -0.01)
      return;
    if (mesh.nor[i * 9 + 1] > 0.5 && t.a.y > 0.06)
      [t.a, t.b, t.c].forEach((p, k) => {
        tops.set(key(p), i * 3 + k);
        // (the middle of the sheet on this side of the arena)
        const s = p.x > 0 ? 3 : 0;
        ((mid[s] += p.x), (mid[s + 1] += p.z), mid[s + 2]++);
      });
    else if (Math.abs(mesh.nor[i * 9 + 1]) < 0.5) lips.push(i);
  });
  for (const i of lips) {
    const from = [tris[i].a, tris[i].b, tris[i].c].map((p) => tops.get(key(p)));
    if (from.some((f) => f === undefined)) continue;
    from.forEach((f, k) => {
      mesh.nor.set([0, 1, 0], i * 9 + k * 3);
      uv.copyWithin((i * 3 + k) * 2, f! * 2, f! * 2 + 2);
      const o = i * 9 + k * 3;
      if (mesh.pos[o + 1] > 0.04) return;
      const s = mesh.pos[o] > 0 ? 3 : 0,
        x = mesh.pos[o] - mid[s] / mid[s + 2],
        z = mesh.pos[o + 2] - mid[s + 1] / mid[s + 2],
        l = Math.hypot(x, z) || 1;
      mesh.pos[o] += (x / l) * 1.1;
      mesh.pos[o + 1] = 0.004;
      mesh.pos[o + 2] += (z / l) * 1.1;
    });
  }
}

/** Drifts and mounds collide as a few flat faces; drawn, they are one soft shape that runs out level into the snow, its hem a
 * step wider than it was baked: the ground's light has a dark ragged edge along it, from the texels half under it. */
function softDrifts(tris: Tri[], nor: Float32Array, pos: Float32Array): void {
  const at: number[] = [],
    p: Tri["a"][] = [],
    n: RGB[] = [];
  tris.forEach((t, i) => {
    if (t.hidden || t.part?.[1] !== "drift" || nor[i * 9 + 1] < 0.4) return;
    const f = crossOf(t);
    [t.a, t.b, t.c].forEach((q, k) => (at.push(i * 9 + k * 3), p.push(q), n.push(f)));
  });
  at.forEach((o, i) => {
    let x = 0,
      y = 0,
      z = 0;
    p.forEach((q, j) => {
      if (Math.abs(q.x - p[i].x) > 0.7 || Math.abs(q.z - p[i].z) > 0.7) return;
      x += n[j][0];
      y += n[j][1];
      z += n[j][2];
    });
    if (p[i].y < 0.06) {
      const h = Math.hypot(x, z) || 1;
      pos[o] += (x / h) * 0.75;
      pos[o + 1] = 0.004;
      pos[o + 2] += (z / h) * 0.75;
      x = z = 0;
      y = 1;
    }
    const l = Math.hypot(x, y, z) || 1;
    nor.set([x / l, y / l, z / l], o);
  });
}

/** The mesh's bounding box and sphere as three.js computes them (the sphere: the box's centre, the farthest vertex). */
function bounds(p: Float32Array): Pick<ArenaGeo, "sphere" | "box"> {
  const lo = [Infinity, Infinity, Infinity],
    hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < p.length; i++) {
    const k = i % 3;
    if (p[i] < lo[k]) lo[k] = p[i];
    if (p[i] > hi[k]) hi[k] = p[i];
  }
  const c = [0, 1, 2].map((k) => (lo[k] + hi[k]) * 0.5);
  let r = 0;
  for (let i = 0; i < p.length; i += 3) {
    const dx = c[0] - p[i],
      dy = c[1] - p[i + 1],
      dz = c[2] - p[i + 2];
    r = Math.max(r, dx * dx + dy * dy + dz * dz);
  }
  return { sphere: [c[0], c[1], c[2], Math.sqrt(r)], box: [lo[0], lo[1], lo[2], hi[0], hi[1], hi[2]] };
}

const CELL = 2;
/** The arena's top surface height per cell (highest up-facing drawn face over it): what keeps
 * Tundra's snow (src/view/env/snow.ts) out from under a roof. */
export function roofHeights(def: ArenaDef, tris: Tri[]): { h: Float32Array; half: number; n: number } {
  const half = def.size / 2 + 8;
  const n = Math.ceil((half * 2) / CELL);
  const h = new Float32Array(n * n).fill(-50);
  for (const t of tris) {
    if (t.hidden) continue;
    const ux = t.b.x - t.a.x,
      uy = t.b.y - t.a.y,
      uz = t.b.z - t.a.z,
      vx = t.c.x - t.a.x,
      vy = t.c.y - t.a.y,
      vz = t.c.z - t.a.z;
    const ny = uz * vx - ux * vz,
      l = Math.hypot(uy * vz - uz * vy, ny, ux * vy - uy * vx);
    if (l < 1e-6 || ny / l < 0.3) continue;
    // rasterise: each cell centre inside the triangle (in xz) takes the triangle's height there
    const i0 = Math.max(0, Math.floor((Math.min(t.a.x, t.b.x, t.c.x) + half) / CELL)),
      i1 = Math.min(n - 1, Math.floor((Math.max(t.a.x, t.b.x, t.c.x) + half) / CELL)),
      j0 = Math.max(0, Math.floor((Math.min(t.a.z, t.b.z, t.c.z) + half) / CELL)),
      j1 = Math.min(n - 1, Math.floor((Math.max(t.a.z, t.b.z, t.c.z) + half) / CELL));
    const det = (t.b.x - t.a.x) * (t.c.z - t.a.z) - (t.c.x - t.a.x) * (t.b.z - t.a.z);
    if (Math.abs(det) < 1e-9) continue;
    for (let j = j0; j <= j1; j++)
      for (let i = i0; i <= i1; i++) {
        // the cell's centre and corners: the triangle covers the cell if any of them is inside
        let best = -Infinity;
        for (const [ox, oz] of [
          [0.5, 0.5],
          [0.05, 0.05],
          [0.95, 0.05],
          [0.05, 0.95],
          [0.95, 0.95],
        ]) {
          const x = (i + ox) * CELL - half,
            z = (j + oz) * CELL - half;
          const u = ((x - t.a.x) * (t.c.z - t.a.z) - (t.c.x - t.a.x) * (z - t.a.z)) / det,
            v = ((t.b.x - t.a.x) * (z - t.a.z) - (x - t.a.x) * (t.b.z - t.a.z)) / det;
          if (u < -1e-4 || v < -1e-4 || u + v > 1 + 1e-4) continue;
          best = Math.max(best, t.a.y + u * (t.b.y - t.a.y) + v * (t.c.y - t.a.y));
        }
        if (best > h[j * n + i]) h[j * n + i] = best;
      }
  }
  return { h, half, n };
}

/** Awnings (Mat.Canvas): per piece (triangles joined by shared corners) the wall's tangent (from the outward lean of
 * its top) and the wall's span (the awning stops 1 m short of each end), into aSpan / aCanv. */
function awningSpans(tris: Tri[], span: Float32Array): Float32Array {
  const out = new Float32Array(tris.length * 6);
  const idx = tris.flatMap((t, i) => (t.mat === Mat.Canvas && !t.hidden ? [i] : []));
  const parent = new Map(idx.map((i) => [i, i]));
  const find = (i: number): number => (parent.get(i) === i ? i : (parent.set(i, find(parent.get(i)!)), parent.get(i)!));
  const key = (p: { x: number; y: number; z: number }) =>
    `${Math.round(p.x * 100)},${Math.round(p.y * 100)},${Math.round(p.z * 100)}`;
  const seen = new Map<string, number>();
  for (const i of idx)
    for (const p of [tris[i].a, tris[i].b, tris[i].c]) {
      const k = key(p);
      const j = seen.get(k);
      if (j === undefined) seen.set(k, i);
      else parent.set(find(i), find(j));
    }
  const groups = new Map<number, number[]>();
  for (const i of idx) {
    const r = find(i);
    if (!groups.has(r)) groups.set(r, []);
    groups.get(r)!.push(i);
  }
  for (const g of groups.values()) {
    let ox = 0,
      oz = 0;
    for (const i of g) {
      const t = tris[i];
      const ux = t.b.x - t.a.x,
        uy = t.b.y - t.a.y,
        uz = t.b.z - t.a.z,
        vx = t.c.x - t.a.x,
        vy = t.c.y - t.a.y,
        vz = t.c.z - t.a.z;
      const nx = uy * vz - uz * vy,
        ny = uz * vx - ux * vz,
        nz = ux * vy - uy * vx;
      // area-weighted, upward faces only: the top's lean points away from the wall
      if (ny > 0.5 * Math.hypot(nx, ny, nz)) {
        ox += nx;
        oz += nz;
      }
    }
    const l = Math.hypot(ox, oz);
    if (l < 1e-6) continue;
    const tx = -oz / l,
      tz = ox / l;
    let lo = Infinity,
      hi = -Infinity;
    for (const i of g)
      for (const p of [tris[i].a, tris[i].b, tris[i].c]) {
        const u = p.x * tx + p.z * tz;
        lo = Math.min(lo, u);
        hi = Math.max(hi, u);
      }
    for (const i of g)
      for (let k = 0; k < 3; k++) {
        span.set([lo - 1, hi + 1], i * 6 + k * 2);
        out.set([tx, tz], i * 6 + k * 2);
      }
  }
  return out;
}

const crossOf = (t: Tri): RGB => {
  const ax = t.b.x - t.a.x,
    ay = t.b.y - t.a.y,
    az = t.b.z - t.a.z,
    bx = t.c.x - t.a.x,
    by = t.c.y - t.a.y,
    bz = t.c.z - t.a.z;
  return [ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx];
};
const length = (v: RGB) => Math.sqrt(v[0] * v[0] + v[1] * v[1] + v[2] * v[2]);

/**
 * Whether a top carries on beyond its edge p -> q: another drawn top, flush (4 cm) and at nearly the same slope, lies
 * just past at least half of it (a ramp's next segment, the deck or the floor it runs into, a deck's next slab). Such an
 * edge is a joint in one surface, not an edge: the shader's worn pale rim on it drew a line across the road.
 */
function flushBeyond(tris: Tri[]) {
  const C = 1;
  const grid = new Map<number, number[]>();
  const cell = (v: number) => Math.floor(v / C) + 4096;
  // (the tops' unit normals, once)
  const N = new Float64Array(tris.length * 3);
  const up = new Float64Array(tris.length);
  for (let i = 0; i < tris.length; i++) {
    if (tris[i].hidden || tris[i].tex) continue;
    const n = crossOf(tris[i]),
      l = length(n) || 1;
    up[i] = n[1] / l;
    for (let k = 0; k < 3; k++) N[i * 3 + k] = n[k] / l;
  }
  tris.forEach((t, i) => {
    if (up[i] < 0.5) return;
    for (let x = cell(Math.min(t.a.x, t.b.x, t.c.x)); x <= cell(Math.max(t.a.x, t.b.x, t.c.x)); x++)
      for (let z = cell(Math.min(t.a.z, t.b.z, t.c.z)); z <= cell(Math.max(t.a.z, t.b.z, t.c.z)); z++) {
        const k = x * 8192 + z;
        const g = grid.get(k);
        if (g) g.push(i);
        else grid.set(k, [i]);
      }
  });
  type P = Tri["a"];
  return (i: number, p: P, q: P, r: P): boolean => {
    const dx = q.x - p.x,
      dz = q.z - p.z,
      l = Math.hypot(dx, dz);
    if (up[i] < 0.5 || l < 1) return false;
    // away from the third corner
    const side = Math.sign((r.x - p.x) * dz - (r.z - p.z) * dx);
    const ox = (-dz / l) * side,
      oz = (dx / l) * side;
    const nx = N[i * 3],
      ny = N[i * 3 + 1],
      nz = N[i * 3 + 2];
    let hit = 0;
    for (let s = 0; s < 8 && hit < 4 && hit + 8 - s >= 4; s++) {
      const f = (s + 0.5) / 8;
      const x = p.x + dx * f + ox * 0.05,
        z = p.z + dz * f + oz * 0.05,
        y = p.y + (q.y - p.y) * f;
      for (const j of grid.get(cell(x) * 8192 + cell(z)) ?? []) {
        if (j === i) continue;
        const t = tris[j];
        const det = (t.b.x - t.a.x) * (t.c.z - t.a.z) - (t.c.x - t.a.x) * (t.b.z - t.a.z);
        if (Math.abs(det) < 1e-9) continue;
        const u = ((x - t.a.x) * (t.c.z - t.a.z) - (t.c.x - t.a.x) * (z - t.a.z)) / det,
          v = ((t.b.x - t.a.x) * (z - t.a.z) - (x - t.a.x) * (t.b.z - t.a.z)) / det;
        if (u < 0 || v < 0 || u + v > 1) continue;
        if (Math.abs(t.a.y + u * (t.b.y - t.a.y) + v * (t.c.y - t.a.y) - y) > 0.04) continue;
        if (N[j * 3] * nx + N[j * 3 + 1] * ny + N[j * 3 + 2] * nz < 0.9) continue;
        hit++;
        break;
      }
    }
    return hit >= 4;
  };
}

/** Per-vertex distances to the face's outer edges (edges no coplanar neighbour shares and no flush top carries on past). */
function boundaryDistances(tris: Tri[]): Float32Array {
  const out = new Float32Array(tris.length * 9);
  // corners and normals rounded to the centimetre / percent get a number each; an edge is (normal, corner, corner)
  // (the same grouping as keying on the rounded values' text, without building ~25 strings a triangle)
  const ids = new NumMap(tris.length);
  const id = (x: number, y: number, z: number) => {
    // (17 bits a coordinate in cm: one exact integer)
    if (Math.abs(x) > 650 || Math.abs(y) > 650 || Math.abs(z) > 650) throw new Error("arena too big for the edge keys");
    const k =
      ((Math.round(x * 100) + 65536) * 131072 + Math.round(y * 100) + 65536) * 131072 + Math.round(z * 100) + 65536;
    return ids.id(k);
  };
  // (corners and ways of looking: under 2^18 and 2^17 of them, so the three fit one exact integer)
  const nids = new NumMap(tris.length / 4),
    pairs = new NumMap(tris.length * 3);
  const edge = new Int32Array(tris.length * 3),
    count = new Int32Array(tris.length * 3);
  for (let i = 0; i < tris.length; i++) {
    const t = tris[i];
    const n = crossOf(t),
      il = 1 / (length(n) || 1);
    const nk =
      ((Math.round(n[0] * il * 100) + 128) * 256 + Math.round(n[1] * il * 100) + 128) * 256 +
      Math.round(n[2] * il * 100) +
      128;
    const ni = nids.id(nk);
    const v = [id(t.a.x, t.a.y, t.a.z), id(t.b.x, t.b.y, t.b.z), id(t.c.x, t.c.y, t.c.z)];
    for (let e = 0; e < 3; e++) {
      const p = v[(e + 1) % 3],
        q = v[(e + 2) % 3];
      const ei = pairs.id((ni * 262144 + Math.min(p, q)) * 262144 + Math.max(p, q));
      edge[i * 3 + e] = ei;
      count[ei]++;
    }
  }
  if (ids.size >= 262144 || nids.size >= 131072) throw new Error("arena too fine for the edge keys");
  const carriesOn = flushBeyond(tris);
  // (faces that meet along part of an edge: how much of it)
  const met = new Float32Array(tris.some((t) => t.fuse) ? tris.length * 3 : 0);
  if (met.length)
    for (const j of ownJoints(tris)) {
      const l = length([j.p.x - j.q.x, j.p.y - j.q.y, j.p.z - j.q.z]);
      met[j.i * 3 + j.ei] += l;
      met[j.j * 3 + j.ej] += l;
    }
  for (let i = 0; i < tris.length; i++) {
    const t = tris[i];
    if (t.ns && !t.road) {
      out.fill(1000, i * 9, i * 9 + 9);
      continue;
    }
    const P = [t.a, t.b, t.c];
    // (between its neighbours on all sides: no edge of its own)
    if (count[edge[i * 3]] > 1 && count[edge[i * 3 + 1]] > 1 && count[edge[i * 3 + 2]] > 1) {
      out.fill(1000, i * 9, i * 9 + 9);
      continue;
    }
    const area2 = length(crossOf(t));
    for (let e = 0; e < 3; e++) {
      // edge e is opposite vertex e
      const p = P[(e + 1) % 3],
        q = P[(e + 2) % 3];
      const outer =
        count[edge[i * 3 + e]] === 1 &&
        !(met.length && met[i * 3 + ((e + 1) % 3)] > 0.5 * length([p.x - q.x, p.y - q.y, p.z - q.z])) &&
        !(!t.hidden && carriesOn(i, p, q, P[e]));
      const alt = area2 / Math.max(1e-6, length([p.x - q.x, p.y - q.y, p.z - q.z]));
      for (let k = 0; k < 3; k++) out[i * 9 + k * 3 + e] = outer ? (k === e ? alt : 0) : 1000;
    }
  }
  return out;
}
