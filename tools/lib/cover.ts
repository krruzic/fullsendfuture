// tools/covertest.ts: which faces that are there to be read (doors, windows, signs, pictures) have something in front of them.
import { buildArena, type ArenaDef, type Prim, type Tri } from "../../src/sim/arena.ts";
import { Mat } from "../../src/sim/arena.ts";

type V = { x: number; y: number; z: number };
const READ = new Set(["pane", "vfit", "lfit", "fit", "signs"]);
/** What belongs to them: their own frames, sills and lamps. */
const OWN = new Set(["painted", "iron", "icicle"]);
const sub = (a: V, b: V): V => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const cross = (a: V, b: V): V => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x });
const dot = (a: V, b: V) => a.x * b.x + a.y * b.y + a.z * b.z;

export interface Cover {
  what: string;
  at: [number, number, number];
  share: number;
  by: string;
}
/** `most`: the share of a face that may be hidden. Looked at from up to `reach` metres in front. */
export function covered(def: ArenaDef, most = 0.12, reach = 1.6): { seen: number; bad: Cover[] } {
  const tris = buildArena(def).tris.filter((t) => !t.hidden);
  const C = 2,
    grid = new Map<string, Tri[]>();
  const cell = (x: number, y: number, z: number) => `${Math.floor(x / C)},${Math.floor(y / C)},${Math.floor(z / C)}`;
  for (const t of tris) {
    const P = [t.a, t.b, t.c];
    const lo = (k: "x" | "y" | "z") => Math.floor(Math.min(...P.map((p) => p[k])) / C),
      hi = (k: "x" | "y" | "z") => Math.floor(Math.max(...P.map((p) => p[k])) / C);
    for (let x = lo("x"); x <= hi("x"); x++)
      for (let y = lo("y"); y <= hi("y"); y++)
        for (let z = lo("z"); z <= hi("z"); z++) {
          const k = `${x},${y},${z}`,
            g = grid.get(k);
          if (g) g.push(t);
          else grid.set(k, [t]);
        }
  }
  const first = (o: V, d: V, far: number): Tri | null => {
    let best: Tri | null = null,
      near = far;
    const keys = new Set<string>();
    for (let s = 0; s <= far; s += C / 4) keys.add(cell(o.x + d.x * s, o.y + d.y * s, o.z + d.z * s));
    for (const k of keys)
      for (const t of grid.get(k) ?? []) {
        const e1 = sub(t.b, t.a),
          e2 = sub(t.c, t.a),
          p = cross(d, e2),
          det = dot(e1, p);
        if (Math.abs(det) < 1e-9) continue;
        const s = sub(o, t.a),
          u = dot(s, p) / det;
        if (u < 0 || u > 1) continue;
        const q = cross(s, e1),
          v = dot(d, q) / det;
        if (v < 0 || u + v > 1) continue;
        const l = dot(e2, q) / det;
        if (l > 0.02 && l < near) ((near = l), (best = t));
      }
    return best;
  };
  const bad: Cover[] = [];
  let seen = 0;
  for (const p of def.prims as (Prim & { t: "box" })[]) {
    if (
      p.t !== "box" ||
      p.ghost ||
      p.mover ||
      !p.skin ||
      !READ.has(p.skin) ||
      (p.tilt && (p.tilt[0] || p.tilt[1] % 90))
    )
      continue;
    if (p.skin === "pane" && p.mat !== Mat.Glow) continue;
    const a = ((p.yaw ?? 0) * Math.PI) / 180,
      n: V = { x: Math.sin(a), y: 0, z: Math.cos(a) },
      r: V = { x: Math.cos(a), y: 0, z: -Math.sin(a) };
    const [w, h, d] = p.s;
    seen++;
    const by = new Map<string, number>();
    let hid = 0,
      all = 0;
    for (let i = 1; i < 10; i++)
      for (let j = 1; j < 10; j++) {
        const u = (i / 10 - 0.5) * w,
          y = p.p[1] + (j / 10 - 0.5) * h;
        const o: V = { x: p.p[0] + r.x * u + n.x * (d / 2 + 0.01), y, z: p.p[2] + r.z * u + n.z * (d / 2 + 0.01) };
        all++;
        const t = first(o, n, reach);
        if (!t || (t.part?.[0] && OWN.has(t.part[0]))) continue;
        // (a balcony's railing across the lower half of a door or a window is what a balcony has)
        const rail = ["upright", "joiste", "tiein", "drift"].includes(t.part?.[0] ?? "");
        if (rail && j <= 6 && p.p[1] > 4 && !first(o, n, 0.13)) continue;
        hid++;
        const k = `${t.part?.[0] ?? (t.part?.[1] || "snow")}/${t.part?.[1] ?? "-"}`;
        by.set(k, (by.get(k) ?? 0) + 1);
      }
    if (hid / all > most)
      bad.push({ what: `${p.skin} ${p.pic ? Math.round(p.pic[0] * 6) + Math.round(p.pic[1] * 6) * 6 : ""} ${w.toFixed(1)}x${h.toFixed(1)}`, at: [-p.p[0], p.p[1], p.p[2]], share: hid / all, by: [...by].sort((x, y) => y[1] - x[1]).slice(0, 3).map(([k, c]) => `${k} ${c}`).join(", ") }); // prettier-ignore
  }
  return { seen, bad: bad.sort((x, y) => y.share - x.share) };
}
