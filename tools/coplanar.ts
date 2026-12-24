// Coplanar overlap scan (z-fighting): every pair of drawn arena triangles facing the same way in the same plane
// (normals within ~1 deg, planes within 1 mm) whose overlap is bigger than a threshold. Per arena: the pairs grouped by
// the prims they come from (index, type, position), the overlap area and where it is. Ghost (collision-only) faces
// are skipped; so are faces of the same prim (a prim's own faces never overlap).
// Usage: node --experimental-transform-types tools/coplanar.ts [arena|all] [--min=0.05] [--json]
import { BATTLE_ARENAS } from "../src/sim/arenas/battle.ts";
import { buildArena, fenceOf, type ArenaDef, type Prim, type Tri } from "../src/sim/arena.ts";
import { CollisionWorld } from "../src/sim/collide.ts";
import { drawnTris } from "../src/view/coplanar.ts";
import { heavy } from "./lib/queue.ts";

type V = { x: number; y: number; z: number };
const args = process.argv.slice(2);
await heavy(`coplanar ${args.join(" ")}`);
const which = args.find((a) => !a.startsWith("--")) ?? "all";
const MIN = Number(args.find((a) => a.startsWith("--min="))?.slice(6) ?? 0.05);
const SKIP = new Set(["hirise"]);

const sub = (a: V, b: V): V => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const cross = (a: V, b: V): V => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x });
const dot = (a: V, b: V) => a.x * b.x + a.y * b.y + a.z * b.z;

interface T {
  t: Tri;
  prim: number;
  n: V;
  d: number;
  box: [number, number, number, number, number, number];
}

/** Area and centroid of the intersection of two coplanar triangles (2D in the plane, Sutherland-Hodgman). */
function overlap(a: Tri, b: Tri, n: V): { area: number; c: V } {
  const ax = Math.abs(n.x) > 0.5 ? 0 : Math.abs(n.y) > 0.5 ? 1 : 2;
  const P = (p: V): [number, number] => (ax === 0 ? [p.y, p.z] : ax === 1 ? [p.x, p.z] : [p.x, p.y]);
  const area = (poly: [number, number][]) => {
    let s = 0;
    for (let i = 0; i < poly.length; i++) {
      const [x0, y0] = poly[i],
        [x1, y1] = poly[(i + 1) % poly.length];
      s += x0 * y1 - x1 * y0;
    }
    return s / 2;
  };
  let subj = [P(a.a), P(a.b), P(a.c)];
  let clip = [P(b.a), P(b.b), P(b.c)];
  if (area(subj) < 0) subj = subj.reverse();
  if (area(clip) < 0) clip = clip.reverse();
  let out = subj;
  for (let i = 0; i < 3 && out.length; i++) {
    const [cx0, cy0] = clip[i],
      [cx1, cy1] = clip[(i + 1) % 3];
    const side = (p: [number, number]) => (cx1 - cx0) * (p[1] - cy0) - (cy1 - cy0) * (p[0] - cx0);
    const inp = out;
    out = [];
    for (let k = 0; k < inp.length; k++) {
      const p = inp[k],
        q = inp[(k + 1) % inp.length];
      const sp = side(p),
        sq = side(q);
      if (sp >= -1e-9) out.push(p);
      if (sp >= -1e-9 !== sq >= -1e-9) {
        const t = sp / (sp - sq);
        out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]);
      }
    }
  }
  if (out.length < 3) return { area: 0, c: a.a };
  // projected area -> true area; centroid back onto the plane
  const nn = [Math.abs(n.x), Math.abs(n.y), Math.abs(n.z)][ax];
  const u = out.reduce((s, p) => s + p[0], 0) / out.length,
    v = out.reduce((s, p) => s + p[1], 0) / out.length;
  const d = dot(n, a.a);
  const c =
    ax === 0
      ? { x: (d - n.y * u - n.z * v) / n.x, y: u, z: v }
      : ax === 1
        ? { x: u, y: (d - n.x * u - n.z * v) / n.y, z: v }
        : { x: u, y: v, z: (d - n.x * u - n.y * v) / n.z };
  return { area: Math.abs(area(out)) / nn, c };
}

export interface Pair {
  a: number;
  b: number;
  pa: string;
  pb: string;
  area: number;
  at: [number, number, number];
  n: [number, number, number];
}

const desc = (p: Prim | undefined) =>
  !p
    ? "(a moved copy)"
    : `${p.t}${"tag" in p && p.tag ? `:${p.tag}` : ""}${"p" in p && p.p ? ` @${(p.p as number[]).map((v) => v.toFixed(1)).join(",")}` : ""}${"s" in p && p.s ? ` s${(p.s as number[]).map((v) => +v.toFixed(2)).join("x")}` : ""}${p.deco ? " deco" : ""}`;

export function scan(def: ArenaDef, min = MIN): Pair[] {
  // the whole arena as built (covered duplicates already hidden by src/sim/coplanar.ts), each triangle's prim found
  // by building the prims one by one (collision triangles come first in prim order, then the deco ones)
  const built = buildArena(def);
  const full = { tris: drawnTris(built) };
  const colOf: number[] = [],
    decoOf: number[] = [];
  def.prims.forEach((p, i) => {
    const a = buildArena({ ...def, prims: [p, { t: "box", p: [0, -500, 0], s: [1, 1, 1], ghost: true }] });
    const nc = a.nCol - 12;
    for (let k = 0; k < nc; k++) colOf.push(i);
    for (let k = a.nCol; k < a.tris.length; k++) decoOf.push(i);
  });
  // (moved copies of collision faces come after the deco ones: no prim)
  const primOf = [...colOf, ...decoOf];
  const tris: T[] = [];
  full.tris.forEach((t, i) => {
    if (t.hidden) return;
    const nr = cross(sub(t.b, t.a), sub(t.c, t.a));
    const l = Math.hypot(nr.x, nr.y, nr.z);
    if (l < 1e-6) return;
    const n = { x: nr.x / l, y: nr.y / l, z: nr.z / l };
    const xs = [t.a.x, t.b.x, t.c.x],
      ys = [t.a.y, t.b.y, t.c.y],
      zs = [t.a.z, t.b.z, t.c.z];
    tris.push({
      t,
      prim: primOf[i] ?? -1,
      n,
      d: dot(n, t.a),
      box: [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys), Math.min(...zs), Math.max(...zs)],
    });
  });
  // buried test: the point 2 cm in front of a face inside a solid (first hit along the normal is a face seen from its
  // back) can't be seen; every drawn triangle, both sides
  const world = new CollisionWorld(tris.map((t) => t.t));
  const buried = (p: V, n: V) => {
    const o = { x: p.x + n.x * 0.02, y: p.y + n.y * 0.02, z: p.z + n.z * 0.02 };
    const h = world.raycast(o, n, 400, true);
    return !!h && dot(h.normal, n) > 0.2;
  };
  // never seen: faces under the floor looking down, and faces outside the air fence looking away from it
  const fence = fenceOf(def);
  const unseen = (p: V, n: V) => {
    if (n.y < -0.7 && p.y < 0.1 && def.name !== "dungeon") return true;
    if (!fence) return false;
    const out =
      "r" in fence
        ? Math.hypot(p.x, p.z) > fence.r + 0.5
        : Math.abs(p.x) > fence.hx + 0.5 || Math.abs(p.z) > fence.hz + 0.5;
    return out && n.x * p.x + n.z * p.z >= -0.01 * Math.hypot(p.x, p.z);
  };
  // bucket by quantized normal and plane offset (1 mm), compare within a bucket and its +-1 offset neighbours
  const key = (n: V, d: number) =>
    `${Math.round(n.x * 60)},${Math.round(n.y * 60)},${Math.round(n.z * 60)}|${Math.round(d * 1000)}`;
  const buckets = new Map<string, number[]>();
  tris.forEach((t, i) => {
    const k = key(t.n, t.d);
    let b = buckets.get(k);
    if (!b) buckets.set(k, (b = []));
    b.push(i);
  });
  const found = new Map<string, Pair>();
  for (const [k, list] of buckets) {
    const [nk, dk] = k.split("|");
    const others = [list, buckets.get(`${nk}|${+dk + 1}`) ?? []];
    for (const [oi, other] of others.entries())
      for (let ii = 0; ii < list.length; ii++)
        for (let jj = oi === 0 ? ii + 1 : 0; jj < other.length; jj++) {
          const A = tris[list[ii]],
            B = tris[other[jj]];
          if (A.prim === B.prim) continue;
          if (dot(A.n, B.n) < 0.9998 || Math.abs(A.d - B.d) > 0.001) continue;
          const a = A.box,
            b = B.box;
          if (a[1] < b[0] || b[1] < a[0] || a[3] < b[2] || b[3] < a[2] || a[5] < b[4] || b[5] < a[4]) continue;
          const { area: ar, c: oc } = overlap(A.t, B.t, A.n);
          if (ar <= 1e-4 || unseen(oc, A.n) || buried(oc, A.n)) continue;
          const [p, q] = A.prim < B.prim ? [A.prim, B.prim] : [B.prim, A.prim];
          const id = `${p}-${q}`;
          const c: [number, number, number] = [oc.x, oc.y, oc.z];
          const e = found.get(id) ?? {
            a: p,
            b: q,
            pa: desc(def.prims[p]),
            pb: desc(def.prims[q]),
            area: 0,
            at: c,
            n: [A.n.x, A.n.y, A.n.z].map((v) => +v.toFixed(2)) as [number, number, number],
          };
          e.area += ar;
          found.set(id, e);
        }
  }
  return [...found.values()].filter((p) => p.area >= min).sort((x, y) => y.area - x.area);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const names = which === "all" ? Object.keys(BATTLE_ARENAS).filter((n) => !SKIP.has(n)) : which.split(",");
  for (const n of names) {
    const pairs = scan(BATTLE_ARENAS[n]);
    if (args.includes("--json")) console.log(JSON.stringify({ arena: n, pairs }));
    else {
      console.log(`${n}: ${pairs.length} coplanar overlaps >= ${MIN} m2`);
      for (const p of pairs.slice(0, 40))
        console.log(
          `  ${p.area.toFixed(2)} m2 at ${p.at.map((v) => v.toFixed(1)).join(",")} n ${p.n.join(",")}  #${p.a} ${p.pa}  |  #${p.b} ${p.pb}`,
        );
    }
  }
}
