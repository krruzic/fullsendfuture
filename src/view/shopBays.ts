// Shop bays (pure: no three.js, so the bake can use it too): the extent of each flat wall face along its wall, and
// every drivable-side shop bay of an arena's shop walls with the shop the shader draws there (shopPick.ts).
import shopsJson from "../../data/shops.json" with { type: "json" };
import type { Arena } from "../sim/arena.ts";
import { Mat } from "../sim/arena.ts";
import { drawnTris } from "./coplanar.ts";
import { SHOP_ROWS } from "../sim/arenas/downtownShops.ts";
import { shopAt, shopOffset } from "./shopPick.ts";

type V3 = [number, number, number];
const NSHOP = shopsJson.shops.length;

/** Per-vertex extent (u min, max) of each flat wall face along the wall, u as the shader measures it (dot of the
 * position's xz with the face's horizontal tangent); faces = coplanar triangles joined by shared edges. Tops,
 * curved / unrolled pieces: 0, 0. */
export function sideSpans(arena: Arena): Float32Array {
  const tris = drawnTris(arena);
  const out = new Float32Array(tris.length * 6);
  const parent = tris.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const key = (p: { x: number; y: number; z: number }) =>
    `${Math.round(p.x * 100)},${Math.round(p.y * 100)},${Math.round(p.z * 100)}`;
  const tan: ([number, number] | null)[] = [];
  const edges = new Map<string, number>();
  tris.forEach((t, i) => {
    tan.push(null);
    if (t.hidden || t.ns || t.lm) return;
    const ux = t.b.x - t.a.x,
      uy = t.b.y - t.a.y,
      uz = t.b.z - t.a.z,
      vx = t.c.x - t.a.x,
      vy = t.c.y - t.a.y,
      vz = t.c.z - t.a.z;
    let nx = uy * vz - uz * vy,
      ny = uz * vx - ux * vz,
      nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l;
    ny /= l;
    nz /= l;
    if (Math.abs(ny) >= 0.5) return;
    const h = Math.hypot(nz, nx) || 1;
    tan[i] = [-nz / h, nx / h];
    const plane = `${Math.round(nx * 100)},${Math.round(ny * 100)},${Math.round(nz * 100)},${Math.round((nx * t.a.x + ny * t.a.y + nz * t.a.z) * 10)}`;
    const ps = [t.a, t.b, t.c].map(key);
    for (let e = 0; e < 3; e++) {
      const k0 = ps[e],
        k1 = ps[(e + 1) % 3];
      const k = `${plane}|${k0 < k1 ? k0 + "|" + k1 : k1 + "|" + k0}`;
      const j = edges.get(k);
      if (j === undefined) edges.set(k, i);
      else parent[find(i)] = find(j);
    }
  });
  const lo = new Map<number, number>(),
    hi = new Map<number, number>();
  tris.forEach((t, i) => {
    const tt = tan[i];
    if (!tt) return;
    const r = find(i);
    for (const p of [t.a, t.b, t.c]) {
      const u = p.x * tt[0] + p.z * tt[1];
      lo.set(r, Math.min(lo.get(r) ?? Infinity, u));
      hi.set(r, Math.max(hi.get(r) ?? -Infinity, u));
    }
  });
  tris.forEach((_, i) => {
    if (!tan[i]) return;
    const r = find(i);
    for (let k = 0; k < 3; k++) out.set([lo.get(r)!, hi.get(r)!], i * 6 + k * 2);
  });
  return out;
}

/** The step a shop row's ends are kept in (m from the face's ends), and what a face's code is made of: the first
 * bay's offset into the atlas, then the steps at the low and the high end (whole numbers under 2^24: exact in the
 * attribute; arenaView.ts shopRow()). */
export const ROW_STEP = 0.05,
  ROW_LO = 16,
  ROW_HI = 16 * 1024;

/** The stretch of a wall face (outward normal, plane, foot, extent) its shops stand on, the first one's offset into
 * the atlas (each front as near as can be to where it would stand on the whole face) and both as one number. */
function shopRow(arena: Arena, nx: number, nz: number, d: number, foot: number, lo: number, hi: number) {
  const off = shopOffset(lo, hi, NSHOP);
  const whole = { lo, hi, code: off, off };
  if (arena.def.name !== "downtown") return whole;
  const r = SHOP_ROWS.find((q) =>
    Math.abs(q.y - foot) > 0.1
      ? false
      : q.axis === "x"
        ? Math.abs(nx) > 0.9 && Math.abs(d + q.at) < 0.1
        : nz < -0.9 && Math.abs(d + q.at) < 0.1,
  );
  if (!r) return whole;
  // (u = dot(xz, (-nz, nx)))
  const side = Math.sign(lo + hi);
  const ends = r.axis === "x" ? [r.a * nx, r.b * nx] : [r.a * side, r.b * side];
  const a = Math.round((Math.min(...ends) - lo) / ROW_STEP),
    b = Math.round((hi - Math.max(...ends)) / ROW_STEP);
  const W = hi - lo;
  const cw = W / Math.max(1, Math.floor(W / shopsJson.cell.w + 0.5));
  const first = shopAt(off, Math.round((b * ROW_STEP) / cw), NSHOP);
  return { lo: lo + a * ROW_STEP, hi: hi - b * ROW_STEP, off: first, code: first + a * ROW_LO + b * ROW_HI };
}

/** Per vertex, a side face's shop code (shopRow above). */
export function shopCodes(arena: Arena, spans: Float32Array): Float32Array {
  const tris = drawnTris(arena);
  const out = new Float32Array(tris.length * 3);
  tris.forEach((t, i) => {
    const lo = spans[i * 6],
      hi = spans[i * 6 + 1];
    if (!(hi > lo)) return;
    const ux = t.b.x - t.a.x,
      uy = t.b.y - t.a.y,
      uz = t.b.z - t.a.z,
      vx = t.c.x - t.a.x,
      vy = t.c.y - t.a.y,
      vz = t.c.z - t.a.z;
    const nx = uy * vz - uz * vy,
      nz = ux * vy - uy * vx;
    const h = Math.hypot(nx, nz) || 1;
    const code =
      t.mat === Mat.Metal
        ? shopRow(arena, nx / h, nz / h, (nx * t.a.x + nz * t.a.z) / h, Math.min(t.a.y, t.b.y, t.c.y), lo, hi).code
        : shopOffset(lo, hi, NSHOP);
    out.fill(code, i * 3, i * 3 + 3);
  });
  return out;
}

export interface ShopBay {
  /** The bay's left foot on the wall plane (seen from the street), the direction along the wall to its right, the
   * wall's outward normal. */
  o: V3;
  a: V3;
  n: V3;
  w: number;
  shop: number;
}

/** Every shop bay of the arena's shop walls that faces somewhere you can drive (the faces sunk into a terrace or
 * against the perimeter are skipped), with the shop the shader draws on it. */
export function shopBays(arena: Arena, spans = sideSpans(arena), bay = shopsJson.cell.w): ShopBay[] {
  const tris = drawnTris(arena);
  const out: ShopBay[] = [];
  const seen = new Set<string>();
  tris.forEach((t, i) => {
    // (only bare building walls are shops: a set piece of the same material, like a boost ramp's skirts and back, has
    // a skin of its own and no shop on it, so no sign, awning or shop light either)
    if (t.hidden || t.mat !== Mat.Metal || t.ns || t.lm || t.part?.some(Boolean)) return;
    const lo = spans[i * 6],
      hi = spans[i * 6 + 1];
    if (!(hi > lo)) return;
    const ux = t.b.x - t.a.x,
      uy = t.b.y - t.a.y,
      uz = t.b.z - t.a.z,
      vx = t.c.x - t.a.x,
      vy = t.c.y - t.a.y,
      vz = t.c.z - t.a.z;
    let nx = uy * vz - uz * vy,
      nz = ux * vy - uy * vx;
    const ny = uz * vx - ux * vz;
    const l = Math.hypot(nx, ny, nz) || 1;
    if (Math.abs(ny / l) > 0.5) return;
    const h = Math.hypot(nx, nz);
    nx /= h;
    nz /= h;
    // the shader's tangent (u = dot(xz, tan)); bays count from the high-u end, so "right" along the wall is -tan
    const tx = -nz,
      tz = nx;
    const foot = Math.min(t.a.y, t.b.y, t.c.y);
    const d = nx * t.a.x + nz * t.a.z;
    const key = `${Math.round(nx * 10)},${Math.round(nz * 10)},${Math.round(d * 10)},${Math.round(lo * 10)},${Math.round(foot * 10)}`;
    if (seen.has(key)) return;
    seen.add(key);
    // somewhere to stand in front of it?
    const um = (lo + hi) / 2;
    const px = nx * (d + 1.0) + tx * um,
      pz = nz * (d + 1.0) + tz * um;
    const hit = arena.world.raycast({ x: px, y: foot + 1.5, z: pz }, { x: 0, y: -1, z: 0 }, 2.5);
    if (!hit || Math.abs(hit.point.y - foot) > 0.3) return;
    const row = shopRow(arena, nx, nz, d, foot, lo, hi);
    const W = row.hi - row.lo;
    const n = Math.max(1, Math.floor(W / bay + 0.5)),
      cw = W / n;
    for (let k = 0; k < n; k++) {
      const u = row.hi - k * cw;
      out.push({
        o: [nx * d + tx * u, foot, nz * d + tz * u],
        a: [-tx, 0, -tz],
        n: [nx, 0, nz],
        w: cw,
        shop: shopAt(row.off, k, NSHOP),
      });
    }
  });
  return out;
}
