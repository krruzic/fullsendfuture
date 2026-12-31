// What stands about in the Station (drawn and baked; what a car could meet collides: named). Upstairs a terminal at work: ropes at
// the ticket windows, rows of benches, a mountain of lost luggage, flowers, coffee, banners, painted advertisements; behind the
// departures board the works of it. Downstairs what fifty years of nobody caring have left. Everything keeps to the walls, the
// piers and the kiosks: the lanes are free. Plan directions (e east, n north) as in station.ts.
import * as dm from "../dmath.ts";
import { Mat, type ArenaDef, type Prim } from "../arena.ts";
import { BOOST_RAMP, named, type P2, type P3 } from "./kit.ts";
import { cabinet, panel, round, wide, type Pic } from "./stationArt.ts";
import {
  at,
  BOARD,
  BOOSTS,
  bx,
  CATWALK,
  HALL,
  HN,
  LEDGE,
  MEZZ,
  PN,
  ROTUNDA,
  SILL,
  SLAB,
  STAIRS,
  TRACK,
  WELLS,
} from "./station.ts";
import { globe, lens, s, tube, vaultAt } from "./stationDress.ts";

type Light = NonNullable<ArenaDef["lights"]>[number];
interface Kit {
  P: Prim[];
  L: Light[];
  Q: () => number;
  pick: <T>(l: readonly T[]) => T;
}
interface HallKit extends Kit {
  framed: (pic: Pic, e: number, y: number, n: number, w: number, to: number, out?: number) => void;
  palm: (e: number, y: number, n: number, k?: number) => void;
  trunk: (e: number, y: number, n: number, w: number, h: number, d: number, c: string) => Prim[];
}
const RAD = Math.PI / 180;
const WARM = "#ffca8c";
/** The same skin, but it stops cars. */
const S = (k: string, t?: string) => ({ ...s(k, t), deco: false });
const INKY = "#16181a";
const LEATHERS = ["#b4683a", "#7a8a5c", "#c29a62", "#9a5632", "#5c5a78", "#b04a3c", "#caa878", "#7a5640"];

/** A frame of its own at (e, y, n), looking `to`: boxes by right u, height, forward d. */
function local(e: number, y: number, n: number, to: number) {
  const f: P2 = [dm.sin(to * RAD), dm.cos(to * RAD)],
    r: P2 = [f[1], -f[0]];
  // (right and forward as who stands there and looks `to` has them)
  const pt = (u: number, h: number, d: number): P3 => at(e + r[0] * u + f[0] * d, y + h, n + r[1] * u + f[1] * d);
  const box = (
    u0: number,
    u1: number,
    h0: number,
    h1: number,
    d0: number,
    d1: number,
    look: object,
    lean = 0,
  ): Prim => {
    // (`lean`: its top is that much further back)
    const A = [pt(u0, h0, d0), pt(u1, h0, d0), pt(u1, h0, d1), pt(u0, h0, d1)],
      B = [pt(u0, h1, d0 - lean), pt(u1, h1, d0 - lean), pt(u1, h1, d1 - lean), pt(u0, h1, d1 - lean)];
    return {
      t: "hull",
      p: [0, 0, 0],
      faces: [A, B, ...A.map((_, k): P3[] => [A[k], A[(k + 1) % 4], B[(k + 1) % 4], B[k]])],
      ...look,
    } as Prim;
  };
  const cyl = (u: number, h: number, d: number, rr: number, hh: number, look: object, seg = 10): Prim =>
    ({ t: "cyl", p: pt(u, h, d), r: rr, h: hh, seg, ...look }) as Prim;
  const rod = (a: [number, number, number], b: [number, number, number], rr: number, look: object, seg = 6): Prim =>
    // (a sweep that goes straight up has no sides)
    dm.hypot(a[0] - b[0], a[2] - b[2]) < 0.01
      ? cyl(a[0], Math.min(a[1], b[1]), a[2], rr, Math.abs(a[1] - b[1]), look, seg)
      : ({ t: "sweep", path: [pt(...a), pt(...b)], prof: tube(rr, seg), shut: true, ...look } as Prim);
  const lathe = (u: number, h: number, d: number, prof: P2[], look: object, seg = 12): Prim =>
    ({ t: "lathe", p: pt(u, h, d), prof, seg, ...look }) as Prim;
  return { pt, box, cyl, rod, lathe };
}
/** A rope, a cable: hung between two points, `sag` deep. */
function hung(a: P3, b: P3, sag: number, r: number, look: object, k = 6, seg = 5): Prim {
  return {
    t: "sweep",
    path: Array.from({ length: k + 1 }, (_, i): P3 => {
      const t = i / k;
      return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t - sag * 4 * t * (1 - t), a[2] + (b[2] - a[2]) * t];
    }),
    prof: tube(r, seg),
    shut: true,
    ...look,
  } as Prim;
}

/** Runs of tiny things in one place (letters, petals, bulbs, tools, stitching) become bundles: one chart for a handful. */
export function bundled(list: Prim[]): void {
  let id = 0,
    from: P3 | null = null,
    last: Prim | null = null,
    many = 0;
  for (const q of list)
    if (q.t === "lathe" && q.deco) {
      const r = Math.max(...q.prof.map((v) => Math.abs(v[0])));
      q.seg = Math.min(q.seg ?? 16, r < 0.1 ? 5 : r < 0.2 ? 7 : r < 0.36 ? 9 : 99);
    } else if (q.t === "cyl" && q.deco && q.r < 0.12) q.seg = Math.min(q.seg ?? 12, 6);
  for (const q of list) {
    if (q.bundle || q.ghost || q.fixture) {
      from = last = null;
      continue;
    }
    const pts: P3[] = q.t === "hull" ? q.faces.flat() : q.t === "sweep" ? q.path : q.t === "mesh" ? [] : [[0, 0, 0]];
    const o = (q as { p?: P3 }).p ?? [0, 0, 0];
    const r =
      q.t === "box"
        ? Math.max(...q.s)
        : q.t === "cyl"
          ? Math.max(q.r * 2, q.h)
          : q.t === "lathe"
            ? Math.max(...q.prof.flat()) * 2
            : 0;
    const w = pts.map((v): P3 => [v[0] + o[0], v[1] + o[1], v[2] + o[2]]);
    const size = Math.max(
      r,
      ...[0, 1, 2].map((k) => Math.max(...w.map((v) => v[k])) - Math.min(...w.map((v) => v[k]))),
    );
    if (!w.length || size > 0.62) {
      from = last = null;
      continue;
    }
    const near = from && Math.max(...[0, 1, 2].map((k) => Math.abs(w[0][k] - from![k]))) < 0.8;
    if (last && near && many < 14 && !!last.deco === !!q.deco && last.skin === q.skin) {
      last.bundle ??= `b${id++}`;
      q.bundle = last.bundle;
      many++;
    } else {
      from = w[0];
      many = 1;
    }
    last = q;
  }
}

export function hallGoods(K: HallKit): void {
  const { P, L, Q, pick, framed, palm, trunk } = K;
  const Y = HALL;

  // ── ropes before the ticket windows: brass posts, oxblood rope, a gap at every other window ──
  {
    const e = LEDGE.e0 - 0.95,
      n0 = LEDGE.n0 + 2.4,
      n1 = LEDGE.n1 - 2.4,
      k = 22;
    const post = (i: number) => n0 + ((n1 - n0) * i) / k;
    for (let i = 0; i <= k; i++) {
      const q = local(e, Y, post(i), 270);
      P.push(
        q.lathe(0, 0, 0, [[0.2, 0], [0.2, 0.03], [0.05, 0.08], [0.035, 0.14], [0.035, 0.88], [0.07, 0.92], [0.07, 0.96], [0.03, 1.0], [0, 1.02]], s("brass"), 10), // prettier-ignore
      );
      if (i < k && i % 4 !== 2)
        P.push(hung(at(e, Y + 0.86, post(i)), at(e, Y + 0.86, post(i + 1)), 0.2, 0.035, s("rosso"), 6, 6));
    }
    // (what stops a car: one smooth rail with raked ends, so nobody hangs on a post)
    const pts: P2[] = [
      [LEDGE.e0, LEDGE.n0 + 0.4],
      [e - 0.08, n0 - 0.2],
      [e - 0.08, n1 + 0.2],
      [LEDGE.e0, LEDGE.n1 - 0.2],
    ];
    P.push({
      t: "poly",
      p: [0, Y, 0],
      pts: pts.map(([a, b]): P2 => [-a, b]),
      h: 1,
      mat: Mat.Rail,
      ghost: true,
      tag: "ropes",
    } as Prim);
    for (const n of [n0 + 5, n1 - 12]) {
      const q = local(e - 0.02, Y, n, 270);
      P.push(
        q.cyl(0, 1.0, 0, 0.02, 0.5, s("brass"), 6),
        cabinet("TO TRACKS", e, Y + 1.45, n, 1.0, 1.0 / wide("TO TRACKS"), 0.05, 270, "s_brass", true),
      );
    }
  }

  // ── the waiting rows: walnut benches back to back in two corners, a lamp at each end ──
  for (const [e0, n0, z] of [
    // (clear of who comes up the ramps along the long walls)
    [-58.4, 60, 1],
    [49.6, 60, 1],
  ])
    for (let i = 0; i < 3; i++) {
      const n = n0 + z * i * 6.4,
        e1 = e0 + 5;
      const wood = S("walnut"),
        out: Prim[] = [
          bx(e0, e1, Y + 0.5, Y + 1.15, n - 0.06, n + 0.06, wood),
          bx(e0, e1, Y + 1.15, Y + 1.21, n - 0.1, n + 0.1, S("brass")),
        ];
      for (const o of [-1, 1])
        out.push(
          bx(e0, e1, Y + 0.42, Y + 0.5, Math.min(n + o * 0.06, n + o * 0.7), Math.max(n + o * 0.06, n + o * 0.7), wood),
        );
      for (const u of [0, 1 / 3, 2 / 3, 1]) {
        const e = e0 + 0.06 + (e1 - e0 - 0.12) * u;
        out.push(bx(e - 0.05, e + 0.05, Y, Y + 0.62, n - 0.68, n + 0.68, S("brass")));
      }
      P.push(...named("waiting bench", out));
      const e = z > 0 ? e1 - 0.1 : e0 + 0.1;
      P.push(bx(e - 0.03, e + 0.03, Y + 1.2, Y + 2.2, n - 0.03, n + 0.03, s("brass")), {
        t: "lathe",
        p: at(e, Y + 2.2, n),
        prof: globe(0.17),
        seg: 10,
        ...lens("#ffe4c4"),
      } as Prim);
      L.push({ p: at(e + z * 0.6, Y + 2.35, n + 0.4), color: "#ffe4c4", power: 900, r: 0.2, tag: "hall" });
      // things people have put down
      const c = local(e0 + 1.2 + i * 1.1, Y + 0.5, n + (i % 2 ? 0.36 : -0.36), 0);
      P.push(
        c.box(-0.28, 0.28, 0, 0.36, -0.13, 0.13, s("leather", LEATHERS[i + 1])),
        c.box(-0.09, 0.09, 0.36, 0.42, -0.02, 0.02, s("leather", INKY)),
      );
    }

  // ── lost property: a mountain of it in the south-west corner ──
  {
    const heap: Prim[] = [];
    const ce = -64.8,
      cn = -69.4;
    for (let i = 0; i < 64; i++) {
      const lvl = i < 28 ? 0 : i < 48 ? 1 : i < 59 ? 2 : 3;
      const R = [3.9, 2.9, 1.9, 0.8][lvl];
      const a = Q() * Math.PI * 2,
        d = Math.sqrt(Q()) * R;
      const w = 0.6 + Q() * 0.6,
        h = 0.55 + Q() * 0.25,
        dd = 0.35 + Q() * 0.35;
      const e = ce + dm.sin(a) * d,
        n = cn + dm.cos(a) * d * 0.95,
        y = Y + lvl * 0.62 + Q() * 0.05;
      const b = local(e, y, n, Q() * 180);
      const c = pick(LEATHERS);
      heap.push(b.box(-w / 2, w / 2, 0, h, -dd / 2, dd / 2, S("leather", c)));
      P.push(b.box(-w / 2 - 0.012, w / 2 + 0.012, h * 0.6, h * 0.66, -dd / 2 - 0.012, dd / 2 + 0.012, s("brass")));
      if (i % 3 === 0)
        for (const o of [-0.27, 0.27])
          P.push(b.box(o * w - 0.03, o * w + 0.03, -0.004, h + 0.012, -dd / 2 - 0.016, dd / 2 + 0.016, s("walnut")));
      if (i % 5 === 0) P.push(b.box(-0.1, 0.1, h * 0.2, h * 0.45, dd / 2, dd / 2 + 0.014, s("plaster")));
    }
    P.push(...named("lost luggage", heap));
    // (an umbrella, a pair of skis, a globe on top of it)
    const t = local(ce, Y + 2.4, cn, 30);
    P.push(
      t.rod([0.6, -0.4, 0.2], [1.5, 2.3, -0.4], 0.04, s("walnut")),
      t.rod([0.75, -0.4, 0.2], [1.72, 2.25, -0.4], 0.04, s("walnut")),
      t.rod([-0.8, 0, 0.4], [-1.4, 0.9, 0.9], 0.05, s("leather", INKY)),
      t.lathe(0, 0.35, 0, globe(0.34), s("honey"), 16),
    );
    P.push(
      cabinet("LOST PROPERTY", ce + 0.4, Y + 4.2, -HN + 0.12, 4.6, 4.6 / wide("LOST PROPERTY"), 0.16, 0, "s_black"),
    );
    L.push({ p: at(ce + 0.4, Y + 4.0, -HN + 1.6), color: WARM, power: 2600, r: 0.3, tag: "shop" });
  }

  // ── trolleys, timetables on brass legs, boards at the kiosks ──
  const trolley = (e: number, n: number, to: number, load: number): void => {
    const b = local(e, Y, n, to);
    const c: Prim[] = [
      b.box(-0.5, 0.5, 0.18, 0.28, -0.95, 0.95, S("walnut")),
      b.box(-0.45, 0.45, 0.28, 1.5, -0.95, -0.9, S("brass")),
    ];
    for (const u of [-0.4, 0.4])
      for (const v of [-0.7, 0.7]) c.push(b.box(u - 0.04, u + 0.04, 0, 0.2, v - 0.1, v + 0.1, S("leather", INKY)));
    let y = 0.28;
    for (let i = 0; i < load; i++) {
      const h = 0.34 + Q() * 0.24,
        w = 0.36 + Q() * 0.08,
        d = 0.4 + Q() * 0.4;
      c.push(b.box(-w, w, y, y + h, -d - 0.05, d - 0.05, S("leather", pick(LEATHERS))));
      P.push(b.box(-w - 0.012, w + 0.012, y + h * 0.55, y + h * 0.62, -d - 0.062, d - 0.038, s("brass")));
      y += h;
    }
    P.push(...named("trolley", c));
  };
  for (const [e, n, to, k] of [
    [-57.6, -71.5, 60, 3],
    [-41.6, -55.6, 20, 2],
    [41.4, 55.8, 200, 3],
    [-41.4, 47.6, 150, 1],
    [60.6, -72.4, 100, 4],
    [-60.4, 72.6, 80, 2],
    [34.4, 38.4, 10, 2],
  ])
    trolley(e, n, to, k);
  const stand = (e: number, n: number, to: number): void => {
    const b = local(e, Y, n, to);
    P.push(
      ...named("timetable", [
        b.box(-0.78, -0.7, 0, 2.5, -0.05, 0.05, S("brass")),
        b.box(0.7, 0.78, 0, 2.5, -0.05, 0.05, S("brass")),
        b.box(-0.7, 0.7, 0.5, 2.46, -0.03, 0.03, S("walnut")),
        b.box(-0.95, -0.55, 0, 0.06, -0.35, 0.35, S("brass")),
        b.box(0.55, 0.95, 0, 0.06, -0.35, 0.35, S("brass")),
      ]),
    );
    for (const z of [0, 180])
      P.push(
        panel("TIMETABLE", e + dm.sin((to + z) * RAD) * 0.04, Y + 1.48, n + dm.cos((to + z) * RAD) * 0.04, 1.3, to + z),
      );
  };
  for (const [e, n, to] of [
    [-49.4, 55.4, 45],
    [49.4, -55.4, 45],
    [-49.6, -55.2, -45],
    [-12.6, 71.4, 0],
    [12.6, 71.4, 0],
    [37.2, 69.6, 20],
  ])
    stand(e, n, to);
  for (const [e, n, to] of [
    [-33.2, 26.6, 60],
    [-14.6, -59.6, 20],
  ]) {
    const b = local(e, Y, n, to);
    P.push(
      ...named("menu board", [
        b.box(-0.46, 0.46, 0, 1.36, -0.3, -0.26, S("walnut"), -0.24),
        b.box(-0.46, 0.46, 0, 1.36, 0.26, 0.3, S("walnut"), 0.24),
      ]),
    );
    const c = b.pt(0, 0.7, 0.21);
    P.push(panel("menu", -c[0], c[1], c[2], 0.84, to, 1.24));
  }

  // ── flowers beside the news, coffee on wheels beside the café, both again at a pier ──
  const flowers = (e: number, n: number, to: number): void => {
    const b = local(e, Y, n, to);
    P.push(
      ...named("flower stall", [
        b.box(-1.5, 1.5, 0, 0.5, -0.8, 0.9, S("green")),
        b.box(-1.5, 1.5, 0.5, 1.0, -0.8, 0.3, S("green")),
        b.box(-1.5, 1.5, 1.0, 1.5, -0.8, -0.3, S("green")),
        b.box(-1.56, -1.46, 0, 2.8, -0.85, -0.75, S("brass")),
        b.box(1.46, 1.56, 0, 2.8, -0.85, -0.75, S("brass")),
      ]),
      b.box(-1.7, 1.7, 2.5, 2.56, -0.9, 1.1, s("green")),
    );
    for (let i = 0; i < 9; i++)
      P.push(b.box(-1.7 + i * 0.378, -1.7 + (i + 1) * 0.378, 2.2, 2.5, 1.08, 1.12, s(i % 2 ? "plaster" : "green")));
    for (const [h, d, k] of [
      [0.5, 0.6, 7],
      [1.0, 0, 7],
      [1.5, -0.55, 7],
    ])
      for (let i = 0; i < k; i++) {
        const u = -1.26 + (i * 2.52) / (k - 1);
        const col = pick(["#ff5040", "#ffd050", "#fff4e8", "#ff90b0", "#b060e0", "#ff9040"]);
        P.push(b.lathe(u, h, d, [[0.1, 0], [0.15, 0.3], [0.16, 0.31], [0, 0.29]], s("steel"), 8)); // prettier-ignore
        for (let f = 0; f < 6; f++) {
          const a = f * 1.05 + Q(),
            rr = f ? 0.12 : 0;
          P.push(b.lathe(u + dm.sin(a) * rr, h + 0.38 + Q() * 0.14, d + dm.cos(a) * rr, [[0, 0], [0.09, 0.05], [0.07, 0.11], [0, 0.12]], s("leaf", f % 3 === 2 ? "#5a9a44" : col), 5)); // prettier-ignore
        }
      }
    P.push(
      cabinet(
        "FLOWERS",
        b.pt(0, 0, 1.0)[0] * -1,
        Y + 2.56,
        b.pt(0, 0, 1.0)[2],
        1.9,
        1.9 / wide("FLOWERS"),
        0.08,
        to,
        "s_green",
      ),
    );
    const p = b.pt(0, 2.3, 0.9);
    L.push({ p, color: WARM, power: 1500, r: 0.3, tag: "shop" });
  };
  flowers(31, 38.4, 0);
  flowers(46, -55.2, 180);
  const cart = (e: number, y: number, n: number, to: number): void => {
    const b = local(e, y, n, to);
    const w = 2.2;
    P.push(
      ...named("coffee cart", [
        b.box(-w / 2, w / 2, 0.45, 1.05, -0.5, 0.5, S("walnut")),
        b.box(-w / 2 - 0.06, w / 2 + 0.06, 1.05, 1.1, -0.56, 0.56, S("brass")),
      ]),
      b.box(-w / 2 - 0.2, w / 2 + 0.2, 2.5, 2.56, -0.7, 0.8, s("rosso"), 0),
      b.lathe(-0.6, 1.1, 0, [[0.2, 0], [0.24, 0.1], [0.24, 0.5], [0.12, 0.66], [0.05, 0.72], [0.05, 0.86], [0, 0.88]], s("brass"), 14), // prettier-ignore
      b.box(-0.2, 0.4, 1.1, 1.5, -0.25, 0.2, s("steel")),
      b.lathe(0.75, 1.1, 0.1, [[0.22, 0], [0.22, 0.02], [0.03, 0.04], [0.03, 0.2], [0.18, 0.22], [0, 0.23]], s("brass"), 12), // prettier-ignore
    );
    for (let i = 0; i < 10; i++)
      P.push(
        b.box(
          -w / 2 - 0.2 + i * 0.26,
          -w / 2 - 0.2 + (i + 1) * 0.26,
          2.24,
          2.5,
          0.78,
          0.82,
          s(i % 2 ? "plaster" : "rosso"),
        ),
      );
    for (const u of [-1, 1]) {
      P.push(
        b.rod([u * 1.06, 1.1, -0.5], [u * 1.06, 2.5, -0.5], 0.03, s("brass")),
        b.rod([u * 1.06, 1.1, 0.5], [u * 1.06, 2.5, 0.5], 0.03, s("brass")),
      );
      // wheels with spokes
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI;
        P.push(
          b.rod(
            [u * 0.75 + dm.cos(a) * 0.42, 0.44 + dm.sin(a) * 0.42, 0.56],
            [u * 0.75 - dm.cos(a) * 0.42, 0.44 - dm.sin(a) * 0.42, 0.56],
            0.02,
            s("walnut"),
            4,
          ),
        );
      }
      const ring = Array.from({ length: 13 }, (_, i) =>
        b.pt(u * 0.75 + dm.cos((i / 12) * Math.PI * 2) * 0.43, 0.44 + dm.sin((i / 12) * Math.PI * 2) * 0.43, 0.56),
      );
      P.push({ t: "sweep", path: ring, prof: tube(0.035, 6), shut: true, ...s("brass") } as Prim);
    }
    for (let i = 0; i < 8; i++)
      P.push(b.cyl(-0.05 + (i % 4) * 0.14, 1.5 + Math.floor(i / 4) * 0.09, -0.02, 0.05, 0.08, s("plaster"), 7));
    L.push({ p: b.pt(0, 2.2, 0.6), color: WARM, power: 1300, r: 0.2, tag: "shop" });
  };
  cart(-37, Y, 27.4, 0);
  cart(-46, Y, 55, 0);
  cart(14, Y + MEZZ.h, -HN + 0.85, 0);

  // ── at the piers: a bench on a side each, a clock with hands (src/view/stationDress.ts) toward the middle ──
  for (const e of [-46, 46])
    for (const n of [-52, 52]) {
      const to = e < 0 ? 90 : 270;
      const a = to * RAD;
      const f: P2 = [e + dm.sin(a) * 1.8, n];
      P.push(
        { t: "lathe", p: at(f[0], Y + 10.4, n), prof: [[1.2, 0], [1.2, 0.14], [1.42, 0.14], [1.5, 0.05], [1.5, 0]], seg: 28, tilt: [0, dm.sin(a) > 0 ? 90 : -90], ...s("brass") } as Prim, // prettier-ignore
        round("clock", f[0] + dm.sin(a) * 0.05, Y + 10.4, n, 1.22, to),
      );
    }
  // round the rotunda's drum: four benches, four palms under its roof
  for (let i = 0; i < 8; i++) {
    const deg = i * 45,
      a = deg * RAD;
    if (i % 2) palm(dm.sin(a) * 9.4, Y, dm.cos(a) * 9.4, 0.62);
  }
  for (const deg of [22.5, 112.5, 202.5, 292.5]) {
    const b = local(dm.sin(deg * RAD) * 8.62, Y, dm.cos(deg * RAD) * 8.62, deg);
    P.push(
      ...named("bench", [
        b.box(-1.6, 1.6, 0.42, 0.5, -0.05, 0.55, S("walnut")),
        b.box(-1.6, 1.6, 0.12, 0.42, 0.05, 0.4, S("verde")),
        b.box(-1.66, -1.6, 0, 0.62, -0.05, 0.58, S("brass")),
        b.box(1.6, 1.66, 0, 0.62, -0.05, 0.58, S("brass")),
      ]),
    );
  }

  // ── banners from the vault, advertisements painted on the end walls, a sign over every way down ──
  [-62.5, -37.5, -12.5, 12.5, 37.5, 62.5].forEach((n, i) => {
    for (const z of [-1, 1]) {
      const e = z * 35,
        y1 = vaultAt(e) - 1.2,
        h = 10.6,
        w = 3.25;
      P.push(cabinet(`b${(i + (z > 0 ? 3 : 0)) % 6}` as Pic, e, y1 - h - 0.3, n, w, h, 0.05, 0, "s_cream", true));
      P.push(bx(e - w / 2 - 0.35, e + w / 2 + 0.35, y1 - 0.36, y1 - 0.24, n - 0.07, n + 0.07, s("brass")));
      for (const o of [-1, 1]) {
        P.push(
          { t: "lathe", p: at(e + o * (w / 2 + 0.42), y1 - 0.42, n), prof: globe(0.13), seg: 8, ...s("brass") } as Prim,
          bx(e + o * 1.1 - 0.02, e + o * 1.1 + 0.02, y1 - 0.24, y1 + 1.2, n - 0.02, n + 0.02, s("brass")),
        );
      }
    }
  });
  const ad = (pic: Pic, e: number, y: number, z: number, w: number): void => {
    const n = z * HN,
      to = z > 0 ? 180 : 0,
      h = w / 2;
    P.push(panel(pic, e, y, n - z * 0.05, w, to));
    // (a stone frame, and a brass trough of lamps over it)
    const q = (a: number, b: number, c: number, d: number, out: number, k: string) =>
      P.push(bx(a, b, c, d, Math.min(n, n - z * out), Math.max(n, n - z * out), s(k)));
    q(e - h - 0.35, e + h + 0.35, y + h, y + h + 0.35, 0.22, "trim");
    q(e - h - 0.35, e + h + 0.35, y - h - 0.35, y - h, 0.22, "trim");
    q(e - h - 0.35, e - h, y - h, y + h, 0.22, "trim");
    q(e + h, e + h + 0.35, y - h, y + h, 0.22, "trim");
    q(e - h * 0.8, e + h * 0.8, y + h + 0.75, y + h + 0.87, 1.0, "brass");
    P.push(
      bx(
        e - h * 0.78,
        e + h * 0.78,
        y + h + 0.68,
        y + h + 0.75,
        Math.min(n - z * 0.75, n - z * 0.98),
        Math.max(n - z * 0.75, n - z * 0.98),
        lens("#ffe4c4"),
      ),
    );
    for (const o of [-0.5, 0.5])
      L.push({
        p: at(e + o * h, y + h + 0.6, n - z * 1.7),
        at: at(e + o * h, y - h * 0.4, n),
        angle: 95,
        color: "#ffe4c4",
        power: 5200,
        r: 0.25,
        tag: "hall",
      });
  };
  ad("ad_cola", -42, Y + 13.2, -1, 9.6);
  ad("ad_banff", 42, Y + 13.2, -1, 9.6);
  ad("ad_tyres", -58, Y + 13.2, -1, 9.6);
  ad("ad_coffee", 58, Y + 13.2, -1, 9.6);
  ad("ad_coffee", -42, Y + 15.9, 1, 6.6);
  ad("ad_tyres", 42, Y + 15.9, 1, 6.6);
  ad("ad_banff", -58, Y + 13.2, 1, 9.6);
  STAIRS.forEach((q, i) => {
    const e = (q.hole[0] + q.hole[1]) / 2,
      n = q.up > 0 ? q.hole[3] - 1 : q.hole[2] + 1,
      w = i < 2 ? 8 : 6.4,
      pic: Pic = i === 0 || i === 2 ? "PLATFORM 1" : "PLATFORM 2",
      h = w / wide(pic),
      y = Y + 5.4;
    P.push(cabinet(pic, e, y, n, w, h, 0.4, 0, "s_blue", true));
    P.push(
      bx(e - w / 2 - 0.15, e + w / 2 + 0.15, y + h, y + h + 0.16, n - 0.3, n + 0.3, s("brass")),
      bx(e - w / 2 - 0.15, e + w / 2 + 0.15, y - 0.14, y, n - 0.3, n + 0.3, s("brass")),
    );
    for (const o of [-1, 1]) {
      const x = e + o * w * 0.36;
      P.push(bx(x - 0.05, x + 0.05, y + h, vaultAt(x), n - 0.05, n + 0.05, s("brass")), {
        t: "lathe",
        p: at(x, y - 0.62, n),
        prof: globe(0.22),
        seg: 10,
        ...lens("#ffe4c4"),
      } as Prim);
      L.push({ p: at(x, y - 0.8, n), color: "#ffe4c4", power: 3000, r: 0.3, tag: "hall" });
    }
  });

  // ── the boost ramps: what they are when nobody jumps off them ──
  for (const b of BOOSTS) {
    const B = BOOST_RAMP,
      d = B.len * dm.cos(B.angle * RAD),
      h = B.len * dm.sin(B.angle * RAD);
    const q = local(b.e, Y, b.n, b.to);
    const back: Prim[] = [];
    if (b.at === "catwalk") {
      // a scissor lift somebody parked: its legs, a control box, a beacon, a chain
      for (const o of [-1, 1])
        for (let i = 0; i < 3; i++) {
          const y0 = 0.2 + i * 0.95,
            u = o * (1.62 - i * 0.03);
          back.push(
            q.rod([u, y0, d / 2 + 0.5], [u, y0 + 0.95, d / 2 + 2.3], 0.07, S("yellow"), 4),
            q.rod([u, y0, d / 2 + 2.3], [u, y0 + 0.95, d / 2 + 0.5], 0.07, S("yellow"), 4),
          );
        }
      back.push(
        q.box(-1.8, 1.8, 0, 0.2, d / 2 + 0.3, d / 2 + 2.5, S("steel")),
        q.box(-1.75, 1.75, 3.05, 3.2, d / 2 + 0.35, d / 2 + 2.45, S("yellow")),
      );
      back.push(q.box(0.5, 1.1, 3.2, 3.7, d / 2 + 1.6, d / 2 + 2.0, S("green")));
      P.push(q.lathe(-1.3, 3.2, d / 2 + 2.1, [[0.12, 0], [0.12, 0.05], [0.1, 0.22], [0, 0.26]], lens("#ff9a20"), 10)); // prettier-ignore
    } else if (b.at === "rotunda") {
      // a parcel conveyor: rollers up its sides, parcels that never made it
      for (const o of [-1, 1])
        for (let i = 0; i < 13; i++) {
          const t = (i + 0.5) / 13;
          P.push(
            q.rod(
              [o * 1.38, h * t + 0.02, -d / 2 + d * t],
              [o * (1.5 + 0.1 * t), h * t - 0.02, -d / 2 + d * t],
              0.09,
              s("steel"),
              7,
            ),
          );
        }
      for (const [u, v, y, w, hh, c] of [
        [-0.9, 2.9, 0, 0.55, 0.8, "#b08a58"],
        [0.3, 3.0, 0, 0.6, 1.0, "#9a7646"],
        [1.2, 2.7, 0, 0.35, 0.6, "#c09a66"],
        [-0.4, 2.9, 0.8, 0.45, 0.5, "#a88050"],
        [0.4, 3.0, 1.0, 0.4, 0.45, "#c6a270"],
      ] as [number, number, number, number, number, string][]) {
        back.push(q.box(u - w, u + w, y, y + hh, d / 2 + v - w, d / 2 + v + w * 0.7, S("board", c)));
        P.push(
          q.box(
            u - 0.05,
            u + 0.05,
            y - 0.002,
            y + hh + 0.01,
            d / 2 + v - w - 0.01,
            d / 2 + v + w * 0.7 + 0.01,
            s("rosso"),
          ),
          q.box(u + 0.12, u + w * 0.8, y + hh, y + hh + 0.012, d / 2 + v - w * 0.7, d / 2 + v - w * 0.2, s("plaster")),
        );
      }
    } else {
      // a luggage ramp: trunks behind it, a brass hand on each post
      let k = 0;
      for (const [u, v, y, w, hh] of [
        [-1.0, 2.7, 0, 0.6, 0.75],
        [0.3, 2.9, 0, 0.62, 0.9],
        [1.35, 2.6, 0, 0.4, 0.6],
        [-0.9, 2.7, 0.75, 0.5, 0.5],
        [0.25, 2.9, 0.9, 0.5, 0.55],
        [-0.3, 2.8, 1.45, 0.45, 0.4],
      ]) {
        back.push(
          q.box(
            u - w,
            u + w,
            y,
            y + hh,
            d / 2 + v - 0.35,
            d / 2 + v + 0.35,
            S("leather", LEATHERS[(k++ + (b.e > 0 ? 3 : 0)) % LEATHERS.length]),
          ),
        );
        P.push(
          q.box(
            u - w - 0.012,
            u + w + 0.012,
            y + hh * 0.6,
            y + hh * 0.67,
            d / 2 + v - 0.362,
            d / 2 + v + 0.362,
            s("brass"),
          ),
        );
        for (const o of [-0.6, 0.6])
          P.push(
            q.box(
              u + o * w - 0.04,
              u + o * w + 0.04,
              y - 0.003,
              y + hh + 0.012,
              d / 2 + v - 0.366,
              d / 2 + v + 0.366,
              s("walnut"),
            ),
          );
      }
    }
    P.push(...named("ramp goods", back));
  }

  // ══ the high places ══
  // the sill: a waiting room with the best view in town
  {
    const y = Y + SILL.h,
      w = SILL.e0;
    P.push(cabinet("WAITING ROOM", w - 0.35, y + 6.1, -25, 4.0, 4.0 / wide("WAITING ROOM"), 0.14, 90, "s_black"));
    const chair = (n: number, to: number, c: string): void => {
      const b = local(w + 1.0, y, n, to);
      P.push(
        ...named("armchair", [
          b.box(-0.5, 0.5, 0.12, 0.48, -0.45, 0.5, S("leather", c)),
          b.box(-0.5, 0.5, 0.48, 1.15, -0.5, -0.25, S("leather", c), 0.08),
          b.box(-0.62, -0.42, 0.12, 0.7, -0.48, 0.5, S("leather", c)),
          b.box(0.42, 0.62, 0.12, 0.7, -0.48, 0.5, S("leather", c)),
        ]),
      );
      for (const u of [-0.5, 0.5])
        for (const d of [-0.4, 0.4]) P.push(b.box(u - 0.04, u + 0.04, 0, 0.12, d - 0.04, d + 0.04, s("brass")));
    };
    for (const [n, to, c] of [
      [-40.4, 70, "#a84a30"],
      [-37.4, 110, "#a84a30"],
      [-17.6, 65, "#4c7a5c"],
      [-14.4, 115, "#4c7a5c"],
    ] as [number, number, string][]) chair(n, to, c); // prettier-ignore
    for (const n of [-38.9, -16]) {
      // a rug under them, a chess table between them, a lamp behind
      for (const [m, k, h] of [
        [0, "rosso", 0.016],
        [0.25, "honey", 0.02],
        [0.38, "rosso", 0.024],
      ] as [number, string, number][])
        P.push(bx(w + 0.2 + m, w + 2.6 - m, y, y + h, n - 2.6 + m, n + 2.6 - m, s(k)));
      const b = local(w + 1.15, y, n, 90);
      P.push(
        ...named("chess table", [
          b.cyl(0, 0, 0, 0.28, 0.05, S("brass"), 12),
          b.cyl(0, 0.05, 0, 0.05, 0.6, S("brass"), 8),
          b.box(-0.4, 0.4, 0.65, 0.72, -0.4, 0.4, S("walnut")),
        ]),
      );
      for (let i = 0; i < 8; i++)
        for (let j = 0; j < 8; j++)
          if ((i + j) % 2)
            P.push(
              b.box(-0.32 + i * 0.08, -0.24 + i * 0.08, 0.72, 0.726, -0.32 + j * 0.08, -0.24 + j * 0.08, s("plaster")),
            );
      for (let i = 0; i < 13; i++)
        P.push(
          b.cyl(
            -0.28 + Math.floor(Q() * 8) * 0.08,
            0.725,
            -0.28 + Math.floor(Q() * 8) * 0.08,
            0.022,
            0.06 + Q() * 0.06,
            s(i % 2 ? "nero" : "marble"),
            6,
          ),
        );
      P.push(b.cyl(1.9, 0, 0.3, 0.2, 0.04, s("brass"), 12), b.cyl(1.9, 0, 0.3, 0.02, 1.75, s("brass"), 6), b.lathe(1.9, 1.62, 0.3, [[0.3, 0], [0.17, 0.34]], lens("#c89058"), 14)); // prettier-ignore
      L.push({ p: b.pt(1.9, 1.5, 0.6), color: WARM, power: 900, r: 0.2, tag: "shop" });
    }
    // a brass telescope at the glass, turned to the mountains; shelves of what travellers left to read
    const t = local(w + 1.4, y, -31, 270);
    P.push(
      ...named("telescope", [
        t.rod([0, 1.3, 0], [0.45, 0, 0.35], 0.03, S("walnut")),
        t.rod([0, 1.3, 0], [-0.45, 0, 0.35], 0.03, S("walnut")),
        t.rod([0, 1.3, 0], [0, 0, -0.5], 0.03, S("walnut")),
      ]),
    );
    P.push(
      t.rod([0, 1.2, -0.55], [0, 1.62, 0.6], 0.08, s("brass"), 10),
      t.rod([0, 1.13, -0.75], [0, 1.2, -0.55], 0.055, s("brass"), 10),
      t.rod([0, 1.6, 0.55], [0, 1.65, 0.68], 0.1, s("brass"), 10),
    );
    for (const n of [-31.9, -20.6])
      P.push(
        ...named("bookcase", [bx(w, w + 0.4, y, y + 2.3, n - 0.05 - 1.1, n - 0.05, S("walnut"))]),
        panel("pigeon", w + 0.42, y + 1.15, n - 0.6, 1.0, 90, 2.1),
      );
  }
  // the ledge: the post room: pigeonholes, parcels, a sorting table, scales
  {
    const y = Y + LEDGE.h,
      x = LEDGE.e1;
    for (const n of [25, 50]) {
      P.push(...named("pigeonholes", [bx(x - 0.32, x, y, y + 2.75, n - 2.9, n + 2.9, S("walnut"))]));
      for (const o of [-1, 1]) P.push(panel("pigeon", x - 0.34, y + 1.4, n + o * 1.42, 2.75, 270, 2.5));
      P.push(cabinet("POST ROOM", x - 0.3, y + 2.85, n, 3.0, 3.0 / wide("POST ROOM"), 0.14, 270, "s_black"));
      L.push({ p: at(x - 1.5, y + 3.0, n), color: WARM, power: 1900, r: 0.3, tag: "shop" });
    }
    const b = local(x - 1.0, y, 31.5, 270);
    P.push(
      ...named("sorting table", [
        b.box(-2, 2, 0.86, 0.94, -0.55, 0.55, S("walnut")),
        ...[-1.9, 1.9].flatMap((u) =>
          [-0.45, 0.45].map((d) => b.box(u - 0.05, u + 0.05, 0, 0.86, d - 0.05, d + 0.05, S("walnut"))),
        ),
      ]),
    );
    for (let i = 0; i < 26; i++) {
      const c = local(x - 1.0 + (Q() - 0.5) * 0.9, y + 0.94 + Q() * 0.05, 31.5 + (Q() - 0.5) * 3.6, Q() * 180);
      P.push(c.box(-0.13, 0.13, 0, 0.012, -0.08, 0.08, s(i % 4 ? "plaster" : "board", i % 4 ? undefined : "#c8a470")));
    }
    P.push(b.lathe(1.5, 0.94, 0, [[0.16, 0], [0.16, 0.05], [0.04, 0.1], [0.04, 0.3], [0.24, 0.34], [0.24, 0.36], [0, 0.35]], s("brass"), 14)); // prettier-ignore
    const heap: Prim[] = [];
    for (let i = 0; i < 26; i++) {
      const w = 0.2 + Q() * 0.25,
        h = 0.25 + Q() * 0.35,
        lvl = i < 12 ? 0 : i < 21 ? 1 : 2;
      const c = local(
        x - 0.55 - Q() * (0.9 - lvl * 0.2),
        y + lvl * 0.5,
        43.2 + (Q() - 0.5) * (4.4 - lvl * 1.2),
        Q() * 40 - 20,
      );
      heap.push(c.box(-w, w, 0, h, -w * 0.8, w * 0.8, S("board", pick(["#b08a58", "#9a7646", "#c09a66", "#a88050"]))));
      P.push(c.box(-0.03, 0.03, -0.002, h + 0.008, -w * 0.8 - 0.008, w * 0.8 + 0.008, s(i % 3 ? "sleeper" : "rosso")));
    }
    P.push(...named("parcels", heap));
  }
  // the rotunda's roof: the clock keeper's: a ladder, a spare dial, a hand as long as a man, his chair, a pigeon loft
  {
    const y = Y + ROTUNDA.h,
      l = ROTUNDA.lantern;
    const f = local(0, y, 0, 200);
    P.push(
      ...named("keeper", [
        f.box(-0.32, -0.26, 0, 4.6, l + 1.4, l + 1.5, S("walnut"), 1.05),
        f.box(0.26, 0.32, 0, 4.6, l + 1.4, l + 1.5, S("walnut"), 1.05),
      ]),
    );
    for (let i = 1; i < 13; i++)
      P.push(f.box(-0.28, 0.28, i * 0.35, i * 0.35 + 0.04, l + 1.42 - i * 0.08, l + 1.48 - i * 0.08, s("walnut")));
    const g = local(0, y, 0, 140);
    P.push(
      ...named("keeper", [
        g.box(-0.5, 0.5, 0, 0.45, l + 0.5, l + 1.0, S("green")),
        g.box(0.7, 1.4, 0, 0.3, l + 0.4, l + 0.8, S("rosso")),
        g.box(-1.6, -0.8, 0, 1.0, l + 0.25, l + 0.8, S("walnut")),
      ]),
      g.rod([-0.3, 0.45, l + 0.75], [0.35, 2.6, l + 0.42], 0.05, s("leather", INKY)),
      g.lathe(0.2, 0.45, l + 0.75, [[0.07, 0], [0.07, 0.2], [0.03, 0.27], [0, 0.28]], s("brass"), 8), // prettier-ignore
    );
    // (his loft: slats, straw)
    for (let i = 0; i < 6; i++)
      P.push(g.box(-1.56 + i * 0.13, -1.5 + i * 0.13, 0.1, 0.9, l + 0.8, l + 0.83, s("board", "#c8a470")));
    const c = local(dm.sin(300 * RAD) * (l + 1.1), y, dm.cos(300 * RAD) * (l + 1.1), 300);
    P.push(
      ...named("keeper", [
        c.box(-0.35, 0.35, 0.32, 0.38, -0.4, 0.4, S("walnut")),
        c.box(-0.35, 0.35, 0.38, 1.1, -0.42, -0.36, S("walnut"), 0.2),
      ]),
      c.box(-0.33, 0.33, 0.38, 0.4, -0.3, 0.38, s("rosso")),
    );
    const dial = local(dm.sin(60 * RAD) * (l + 0.62), y, dm.cos(60 * RAD) * (l + 0.62), 60);
    const q = dial.pt(0, 1.2, 0.1);
    P.push(
      round("clock", -q[0], q[1], q[2], 1.15, 60),
      ...named("keeper", [dial.box(-0.9, 0.9, 0, 2.2, -0.3, 0.02, S("walnut"))]),
    );
  }
  // the terrace: strings of bulbs, stools at the bar
  {
    const y = Y + MEZZ.h,
      w = -HN;
    for (const [a, b] of [
      [-21, -5.4],
      [5.4, 21],
    ]) {
      const p = at(a, y + 3.5, w + 0.15),
        q = at(b, y + 3.5, w + 0.15);
      for (let k = 0; k < 3; k++) {
        const u: P3 = [p[0] + ((q[0] - p[0]) * k) / 3, p[1], p[2]],
          v: P3 = [p[0] + ((q[0] - p[0]) * (k + 1)) / 3, q[1], q[2]];
        P.push(hung(u, v, 0.45, 0.012, s("leather", INKY), 8, 4));
        for (let i = 1; i < 8; i++) {
          const t = i / 8;
          P.push({
            t: "lathe",
            p: [u[0] + (v[0] - u[0]) * t, u[1] - 0.45 * 4 * t * (1 - t) - 0.13, u[2]],
            prof: globe(0.055),
            seg: 6,
            ...lens("#ffd9a0"),
          } as Prim);
        }
      }
      L.push({ p: at((a + b) / 2, y + 2.9, w + 0.8), color: WARM, power: 1500, r: 0.6, tag: "shop" });
    }
    for (const e of [-3.8, -2.6, -1.4, 0, 1.3, 2.6, 3.8])
      P.push(
        ...named("stool", [
          { t: "cyl", p: at(e, y + 0.68, w + 1.75), r: 0.2, h: 0.08, seg: 12, ...S("rosso") } as Prim,
          { t: "cyl", p: at(e, y, w + 1.75), r: 0.03, h: 0.68, seg: 6, ...S("brass") } as Prim,
          { t: "cyl", p: at(e, y, w + 1.75), r: 0.19, h: 0.03, seg: 12, ...S("brass") } as Prim,
        ]),
      );
    P.push(panel("menu", -4.0, y + 3.7, w + 0.06, 1.2, 0));
    framed("p_rodeo", -13, y + 2.3, w, 1.4, 0);
    framed("p_krono", 10.6, y + 2.3, w, 1.4, 0);
    palm(-6.6, y, w + 0.9, 0.7);
  }
}

/** The back of the departures board (its face `back`, the catwalk's floor `y`): flap drums, motors, relays, looms, a ladder. */
export function boardBack(K: Kit, back: number, y: number): void {
  const { P, L, Q, pick } = K;
  const kit: Prim[] = [];
  const W = (BOARD.e * 2) / 10;
  for (let i = 0; i < 10; i++) {
    const e = -BOARD.e + W * (i + 0.5);
    // the frame's uprights
    kit.push(bx(e - W / 2 - 0.05, e - W / 2 + 0.05, y, HALL + BOARD.y1, back, back + 0.5, S("green")));
    // two storeys of pictures and two of real drums, turn about
    for (let r = 0; r < 3; r++) {
      const y0 = y + 2.35 + r * 1.85;
      if ((i + r) % 2) P.push(panel("flapback", e, y0 + 0.92, back + 0.06, W - 0.14, 0, 1.78));
      else
        for (let q = 0; q < 2; q++) {
          const h = y0 + 0.48 + q * 0.88;
          P.push({
            t: "sweep",
            path: [at(e - W / 2 + 0.3, h, back + 0.34), at(e + W / 2 - 0.5, h, back + 0.34)],
            prof: tube(0.31, 8),
            shut: true,
            ...s(q ? "steel" : "leather", q ? undefined : INKY),
          } as Prim);
          for (let k = 0; k < 7; k++) {
            const x = e - W / 2 + 0.36 + k * 0.27;
            P.push({
              t: "sweep",
              path: [at(x, h, back + 0.34), at(x + 0.03, h, back + 0.34)],
              prof: tube(0.35, 8),
              shut: true,
              ...s("brass"),
            } as Prim);
          }
          P.push(
            bx(e + W / 2 - 0.46, e + W / 2 - 0.12, h - 0.2, h + 0.2, back + 0.1, back + 0.5, s("green")),
            bx(
              e + W / 2 - 0.34,
              e + W / 2 - 0.26,
              h + 0.2,
              h + 0.24,
              back + 0.28,
              back + 0.34,
              lens(Q() < 0.3 ? "#ff4020" : "#40e070"),
            ),
          );
        }
    }
    // the foot: relay racks, motors, drawers of spare letters
    const kind = [0, 1, 2, 0, 3, 1, 0, 2, 1, 0][i];
    if (kind === 0) {
      kit.push(bx(e - 0.85, e + 0.85, y, y + 2.2, back, back + 0.5, S("green")));
      P.push(panel("relays", e, y + 1.12, back + 0.52, 1.5, 0, 2.05));
      L.push({ p: at(e, y + 1.2, back + 1.2), color: "#ffb070", power: 260, r: 0.2, tag: "sign" });
    } else if (kind === 1) {
      kit.push(
        bx(e - 0.95, e + 0.95, y + 0.25, y + 1.15, back, back + 0.6, S("green")),
        bx(e - 0.7, e + 0.7, y, y + 0.25, back, back + 0.55, S("steel")),
      );
      P.push(
        {
          t: "sweep",
          path: [at(e - 0.8, y + 1.5, back + 0.35), at(e + 0.5, y + 1.5, back + 0.35)],
          prof: tube(0.33, 12),
          shut: true,
          ...s("rosso"),
        } as Prim,
        {
          t: "sweep",
          path: [at(e + 0.5, y + 1.5, back + 0.35), at(e + 0.62, y + 1.5, back + 0.35)],
          prof: tube(0.46, 14),
          shut: true,
          ...s("brass"),
        } as Prim,
      );
    } else if (kind === 2) {
      kit.push(bx(e - 1.0, e + 1.0, y, y + 1.9, back, back + 0.55, S("walnut")));
      for (let a = 0; a < 5; a++)
        for (let b = 0; b < 6; b++)
          P.push(
            bx(
              e - 0.92 + a * 0.375,
              e - 0.6 + a * 0.375,
              y + 0.1 + b * 0.3,
              y + 0.35 + b * 0.3,
              back + 0.55,
              back + 0.57 + (Q() < 0.12 ? 0.18 : 0),
              s("board", "#8a6438"),
            ),
            bx(
              e - 0.8 + a * 0.375,
              e - 0.72 + a * 0.375,
              y + 0.2 + b * 0.3,
              y + 0.24 + b * 0.3,
              back + 0.57,
              back + 0.6,
              s("brass"),
            ),
          );
    } else {
      kit.push(bx(e - 0.5, e + 0.5, y, y + 1.95, back, back + 0.5, S("yellow")));
      P.push(panel("locker", e, y + 0.98, back + 0.52, 0.98, 0, 1.92));
    }
  }
  P.push(...named("board works", kit));
  // its name for who comes behind it
  P.push(
    cabinet("HANDS OFF", -5.2, y + 2.1, back + 0.6, 2.6, 2.6 / wide("HANDS OFF"), 0.05, 0, "s_yellow"),
    cabinet("HIGH VOLTAGE", 5.2, y + 2.1, back + 0.6, 2.0, 2.0 / wide("HIGH VOLTAGE"), 0.05, 0, "s_red"),
  );
  // a ladder on a rail
  P.push(
    ...[-0.3, 0.3].map((o) => bx(2.6 + o - 0.03, 2.6 + o + 0.03, y, y + 7.6, back + 0.72, back + 0.78, s("steel"))),
  );
  for (let i = 1; i < 21; i++)
    P.push(bx(2.3, 2.9, y + i * 0.36, y + i * 0.36 + 0.035, back + 0.73, back + 0.77, s("steel")));
  P.push({
    t: "sweep",
    path: [at(-BOARD.e, y + 7.7, back + 0.75), at(BOARD.e, y + 7.7, back + 0.75)],
    prof: tube(0.05, 6),
    shut: true,
    ...s("brass"),
  } as Prim);
  // looms: from the board over to a trunk along the wall, tied in bundles, none of them the same
  const COL = ["#1c1c1e", "#7a2a22", "#2a4a6a", "#b08a20", "#3a5a38", "#1c1c1e", "#5a3a6a"];
  for (let i = 0; i < 15; i++) {
    const e = -12.4 + i * 1.78,
      f = e * 0.96 + (Q() - 0.5) * 2;
    for (let k = 0; k < 3; k++)
      P.push(
        hung(
          at(e + k * 0.13, y + 7.4, back + 0.3),
          at(f + k * 0.11, y + 6.9, HN - 0.25),
          0.7 + Q() * 1.1,
          0.035 + Q() * 0.03,
          s("leather", COL[(i * 3 + k) % 7]),
          8,
          5,
        ),
      );
  }
  P.push(
    bx(CATWALK.e0 + 1, CATWALK.e1 - 1, y + 6.7, y + 7.05, HN - 0.4, HN - 0.02, s("steel")),
    bx(-14, 14, y + 6.2, y + 6.6, HN - 0.26, HN - 0.02, s("duct")),
  );
  for (let i = 0; i < 6; i++)
    P.push(
      hung(
        at(-34 + i * 1.3, y + 6.7, HN - 0.2),
        at(-33.4 + i * 1.4, y + 2.6, HN - 0.12),
        -0.12,
        0.04,
        s("leather", COL[i]),
        4,
        5,
      ),
    );
  // shelves along the wall: spare drums, tins, boxes of letters; drawings of it, a slate of what is broken
  for (const e0 of [-13.2, -4.4, 6.0]) {
    const w = 5.4;
    P.push(
      ...named("shelves", [
        bx(e0, e0 + w, y, y + 0.1, HN - 0.7, HN, S("green")),
        ...[0, w].map((u) => bx(e0 + u - 0.04, e0 + u + 0.04, y, y + 2.7, HN - 0.7, HN, S("green"))),
      ]),
    );
    for (const h of [0.75, 1.4, 2.05, 2.66]) P.push(bx(e0, e0 + w, y + h, y + h + 0.05, HN - 0.68, HN, s("walnut")));
    for (let r = 0; r < 4; r++)
      for (let u = 0.35; u < w - 0.3; u += 0.42 + Q() * 0.5) {
        const h0 = y + [0.1, 0.8, 1.45, 2.1][r],
          q = Q();
        if (q < 0.35)
          P.push({
            t: "sweep",
            path: [at(e0 + u - 0.16, h0 + 0.2, HN - 0.35), at(e0 + u + 0.2, h0 + 0.2, HN - 0.35)],
            prof: tube(0.19, 9),
            shut: true,
            ...s(Q() < 0.5 ? "steel" : "leather", Q() < 0.5 ? undefined : "#2a2c2e"),
          } as Prim);
        else if (q < 0.7)
          P.push(
            bx(
              e0 + u - 0.2,
              e0 + u + 0.16,
              h0,
              h0 + 0.2 + Q() * 0.25,
              HN - 0.6,
              HN - 0.1,
              s("board", pick(["#8a6a44", "#a88050", "#6a5034"])),
            ),
          );
        else
          P.push({
            t: "cyl",
            p: at(e0 + u, h0, HN - 0.35),
            r: 0.07 + Q() * 0.06,
            h: 0.16 + Q() * 0.24,
            seg: 8,
            ...s("pipe", pick(["#7a2a22", "#2a4a6a", "#8a8f92", "#b08a20", "#3a5a38"])),
          } as Prim);
      }
    P.push(
      bx(e0 + 1, e0 + w - 1, y + 3.3, y + 3.38, HN - 0.62, HN - 0.4, s("green")),
      bx(e0 + 1.05, e0 + w - 1.05, y + 3.25, y + 3.3, HN - 0.6, HN - 0.42, lens(WARM)),
    );
    L.push({ p: at(e0 + w / 2, y + 3.0, HN - 1.0), color: WARM, power: 2200, r: 0.3, tag: "shop" });
  }
  for (const [pic, e, w, h] of [
    ["TIMETABLE", -29.4, 1.2, 2.3],
    ["menu", -31.2, 1.0, 2.2],
    ["TIMETABLE", 12.4, 1.1, 4.0],
    ["HANDS OFF", 27.6, 2.4, 3.2],
    ["HIGH VOLTAGE", -16.2, 1.9, 3.4],
    ["p_smash", 22.0, 1.1, 2.2],
    ["p_krono", 33.0, 1.1, 2.2],
    ["pigeon", 35.4, 2.0, 1.5],
  ] as [Pic, number, number, number][])
    P.push(panel(pic, e, y + h, HN - 0.05, w, 180));
  // his desk: two screens that glow, a lamp, a chair, a radio; crates of letters on the floor
  const b = local(-26.6, y, HN - 0.75, 180);
  P.push(
    ...named("desk", [
      b.box(-1.5, 1.5, 0.74, 0.82, -0.6, 0.5, S("walnut")),
      b.box(-1.5, -0.95, 0, 0.74, -0.55, 0.45, S("green")),
      b.box(0.95, 1.5, 0, 0.74, -0.55, 0.45, S("green")),
      b.box(-0.3, 0.3, 0.42, 0.5, 0.75, 1.25, S("rosso")),
      b.box(-0.3, 0.3, 0.5, 1.1, 1.2, 1.27, S("rosso")),
      b.cyl(0, 0, 1.0, 0.22, 0.42, S("steel"), 8),
    ]),
  );
  for (const [u, c] of [
    [-0.55, "#50d890"],
    [0.35, "#f0a040"],
  ] as [number, string][]) {
    P.push(
      b.box(u - 0.36, u + 0.36, 0.82, 1.42, -0.5, -0.05, s("plaster")),
      b.box(u - 0.28, u + 0.28, 0.92, 1.34, -0.05, -0.03, lens(c)),
    );
    L.push({ p: b.pt(u, 1.2, 0.6), color: c, power: 160, r: 0.2, tag: "sign" });
  }
  P.push(b.rod([1.15, 0.82, -0.3], [1.25, 1.35, -0.2], 0.02, s("brass")), b.lathe(1.3, 1.24, -0.1, [[0.14, 0], [0.05, 0.14]], s("green"), 10)); // prettier-ignore
  const crate: Prim[] = [];
  for (const [e, n, to] of [
    [-15.4, 73.7, 8],
    [-14.2, 74.0, -12],
    [13.2, 73.9, 14],
    [24.6, 73.6, -6],
    [26.0, 74.1, 20],
  ]) {
    const c = local(e, y, n, to);
    crate.push(c.box(-0.5, 0.5, 0, 0.5, -0.38, 0.38, S("board", "#8a6a44")));
    for (let i = 0; i < 9; i++)
      P.push(
        c.box(
          -0.42 + i * 0.09,
          -0.36 + i * 0.09,
          0.44,
          0.6 + Q() * 0.14,
          -0.28,
          0.28,
          s("leather", i % 3 ? "#1c1e20" : "#d8c890"),
          (Q() - 0.5) * 0.1,
        ),
      );
  }
  P.push(...named("crates", crate));
}

export function platformGoods(K: Kit): void {
  const { P, L, Q, pick } = K;
  const C = HALL - SLAB;
  const holes = [...STAIRS.map((q) => q.hole), ...WELLS];
  const open = (e: number, n: number, m = 0) =>
    holes.some((h) => e > h[0] - m && e < h[1] + m && n > h[2] - m && n < h[3] + m);
  const BLACK = s("leather", INKY);

  /** A machine against a wall that looks `to`; its foot (u along the wall) at e, n. */
  const machine = (pic: Pic, e: number, n: number, to: number, paint: Pic, w = 1.05, h = 1.95, d = 0.8): void => {
    P.push(cabinet(pic, e, 0, n, w, h, d, to, paint));
    const x = to % 180 ? d / 2 : w / 2,
      z = to % 180 ? w / 2 : d / 2;
    P.push(bx(e - x, e + x, 0, h, n - z, n + z, { mat: Mat.Prop, ghost: true, tag: "machine" }));
  };
  // one kicked in and still glowing, one dead, lockers, a row of them where the kicker's run-up does not go
  machine("colabust", -69.55, 37.7, 90, "s_red", 1.1, 2.0);
  machine("colabust", 73.55, -53.2, 270, "s_red", 1.1, 2.0);
  machine("colabust", 24.2, PN - 0.45, 180, "s_red", 1.1, 2.0);
  for (const [e, n] of [
    [-68.4, 37.7],
    [72.4, -53.2],
    [24.2, PN - 1.6],
  ])
    L.push({ p: at(e, 1.3, n), color: "#ff7a60", power: 520, r: 0.3, tag: "failing glow" });
  for (const [e, n, to] of [
    [-69.6, -66.3, 90],
    [-69.6, -65.3, 90],
    [-69.6, -64.3, 90],
    [73.6, -41.8, 270],
    [73.6, -42.8, 270],
    [65.6, 58.4, 270],
    [-31.4, -PN + 0.4, 0],
    [-30.4, -PN + 0.4, 0],
  ])
    machine("locker", e, n, to, "s_yellow", 0.94, 1.95, 0.7);
  P.push(cabinet("OUT OF ORDER", -69.1, 1.2, 37.75, 0.9, 0.9 / wide("OUT OF ORDER"), 0.02, 90, "s_white"));

  // ── at the tunnels' mouths: relay cabinets, nests of cable, a fan in a cage above ──
  for (const side of [-1, 1])
    for (const z of [-1, 1]) {
      const wall = z * (PN - 0.35),
        to = z > 0 ? 180 : 0;
      for (const [e, k] of [
        [side * (TRACK.out + 1.6), 1],
        [side * (TRACK.in - 1.6), -1],
      ]) {
        machine("relays", e, wall, to, "s_grey", 1.5, 2.1, 0.6);
        L.push({ p: at(e, 1.4, wall - z * 1.1), color: "#ffb070", power: 220, r: 0.2, tag: "sign" });
        // (cables out of its top, some to the tray, some into the tunnel, some to nowhere)
        const COL = ["#1c1c1e", "#5a2018", "#1e2c40", "#1c1c1e", "#6a5418", "#24341f"];
        for (let i = 0; i < 9; i++) {
          const a = at(e + (Q() - 0.5) * 1.2, 2.1, wall),
            far = Q();
          const b =
            far < 0.45
              ? at(e + (Q() - 0.5) * 3, 5.5, wall + z * 0.1)
              : at(e - side * k * (1.4 + Q() * 1.2), 2.4 + Q() * 1.9, wall + z * 0.2);
          P.push(hung(a, b, 0.25 + Q() * 0.6, 0.025 + Q() * 0.025, s("leather", COL[i % 6]), 6, 4));
        }
        for (let i = 0; i < 3; i++) {
          const r = 0.34 + Q() * 0.2,
            c = [e + (Q() - 0.5) * 1.8, wall - z * (0.7 + Q() * 0.5)];
          P.push({
            t: "sweep",
            path: Array.from({ length: 15 }, (_, j) =>
              at(
                c[0] + dm.cos((j / 7) * Math.PI) * (r + j * 0.008),
                0.05 + j * 0.012,
                c[1] + dm.sin((j / 7) * Math.PI) * (r - j * 0.006),
              ),
            ),
            prof: tube(0.03, 4),
            shut: true,
            ...s("leather", COL[i]),
          } as Prim);
        }
      }
      const c = side * ((TRACK.in + TRACK.out) / 2) + side * 2.3,
        f = local(c, 5.95, z * PN, to);
      P.push(f.box(-0.75, 0.75, -0.55, 0.6, 0, 0.35, s("steel")), f.box(-0.62, 0.62, -0.45, 0.5, 0.35, 0.37, BLACK));
      for (let i = 0; i < 6; i++) P.push(f.box(-0.62, 0.62, -0.4 + i * 0.17, -0.37 + i * 0.17, 0.37, 0.4, s("steel")));
      for (let i = 0; i < 4; i++)
        P.push(
          f.rod(
            [0, 0.03, 0.375],
            [dm.cos(i * 1.57 + 0.4) * 0.4, 0.03 + dm.sin(i * 1.57 + 0.4) * 0.4, 0.375],
            0.05,
            s("green"),
            4,
          ),
        );
    }

  // ── tactile paving along the edges: laid once, since then broken, lifted, gone ──
  for (const edge of [-TRACK.out, -TRACK.in, TRACK.in, TRACK.out]) {
    const back = Math.abs(edge) === TRACK.in ? -Math.sign(edge) : Math.sign(edge);
    let gone = 0;
    for (let n = -PN + 0.4; n < PN - 1.5; n += 1.2) {
      if (gone > 0) {
        gone--;
        continue;
      }
      if (Q() < 0.1) gone = Math.floor(Q() * 4);
      const a = edge + back * 1.5,
        b = edge + back * (Q() < 0.14 ? 1.8 : 2.1);
      P.push(
        bx(Math.min(a, b), Math.max(a, b), -0.01, 0.014, n + 0.008, n + 1.192 - (Q() < 0.12 ? 0.6 : 0), {
          ...s("tactile"),
          tag: "track",
        }),
      );
    }
  }

  // ── rubbish: black bags by every bin, a bench with a leg gone, crates, drums, a mattress ──
  const bags = (e: number, n: number, k: number, spread = 1.1): void => {
    const out: Prim[] = [];
    for (let i = 0; i < k; i++) {
      const r = 0.26 + Q() * 0.16;
      out.push({ t: "lathe", p: at(e + (Q() - 0.5) * spread, 0, n + (Q() - 0.5) * spread), prof: [[r * 0.7, 0], [r, 0.12], [r * 0.95, r * 0.9], [r * 0.4, r * 1.5], [r * 0.1, r * 1.7], [r * 0.2, r * 1.95], [0, r * 1.9]], seg: 9, ...S("leather", Q() < 0.75 ? INKY : "#2c3a30") } as Prim); // prettier-ignore
    }
    P.push(...named("rubbish", out));
  };
  for (const [e, n, k] of [
    [-69.2, -41.6, 4],
    [-69.2, 53.7, 5],
    [73.2, -50.0, 3],
    [65.3, 42.1, 5],
    [-18.2, 74.2, 4],
    [18.2, -74.2, 4],
    [-68.9, 73.6, 6],
    [64.6, 73.8, 6],
    [72.8, -73.9, 4],
    [-68.8, -73.9, 5],
    [-31.5, 74.0, 3],
  ])
    bags(e, n, k);
  // (bins that have been full for years)
  for (const [e, n] of [
    [-69.3, -42.5],
    [-69.3, 52.8],
    [73.3, -51],
    [65.4, 41],
    [-17, 74.4],
    [17, -74.4],
  ])
    for (let i = 0; i < 7; i++) {
      const c = local(e + (Q() - 0.5) * 0.5, 0.9 + Q() * 0.24, n + (Q() - 0.5) * 0.5, Q() * 180);
      P.push(
        c.box(
          -0.1,
          0.1,
          0,
          0.12 + Q() * 0.12,
          -0.07,
          0.07,
          s("leather", pick(["#c8c0a8", "#b03020", "#d8d0b8", "#4060a0", "#8a6a44", "#d0a030"])),
          (Q() - 0.5) * 0.14,
        ),
      );
    }
  {
    const b = local(73.75, 0, -58.6, 270);
    P.push(
      ...named("broken bench", [
        b.box(-1.3, 0.2, 0.42, 0.5, 0.1, 0.7, S("green")),
        b.box(-1.3, 0.2, 0.55, 1.05, 0.02, 0.1, S("green")),
        b.box(-1.25, -1.15, 0, 1.05, 0, 0.68, S("iron", "#2c2c2c")),
        b.box(-0.05, 0.05, 0, 1.05, 0, 0.68, S("iron", "#2c2c2c")),
        b.box(0.35, 1.6, 0.02, 0.1, 0.3, 0.9, S("green")),
      ]),
      b.box(0.9, 1.7, 0.1, 0.17, 0.1, 0.55, s("green")),
    );
  }
  const drum = (e: number, n: number, c: string): Prim[] => [
    { t: "lathe", p: at(e, 0, n), prof: [[0.29, 0], [0.3, 0.02], [0.29, 0.28], [0.31, 0.3], [0.29, 0.32], [0.29, 0.58], [0.31, 0.6], [0.29, 0.62], [0.29, 0.88], [0.26, 0.9], [0.26, 0.86], [0, 0.86]], seg: 14, ...S("pipe", c) } as Prim, // prettier-ignore
  ];
  const crates = (e: number, n: number, k: number, to = 0): void => {
    const out: Prim[] = [];
    for (let i = 0; i < k; i++) {
      const lvl = i < k * 0.6 ? 0 : 1,
        q = i - (lvl ? Math.ceil(k * 0.6) : 0);
      const c = local(
        e + (to % 180 ? 0 : q * 0.95) + (Q() - 0.5) * 0.12,
        lvl * 0.72,
        n + (to % 180 ? q * 0.95 : 0) + (Q() - 0.5) * 0.12,
        (Q() - 0.5) * 16,
      );
      const tint = pick(["#8a6a44", "#7a5c3c", "#9a7a52"]);
      out.push(c.box(-0.42, 0.42, 0, 0.7, -0.42, 0.42, S("board", tint)));
      for (const h of [0.04, 0.6]) P.push(c.box(-0.44, 0.44, h, h + 0.09, -0.44, 0.44, s("sleeper")));
    }
    P.push(...named("crates", out));
  };
  crates(-36.2, 73.9, 4);
  crates(31.8, -74.0, 5);
  crates(-69.3, -11.4, 4, 90);
  crates(65.3, 33.6, 3, 90);
  P.push(
    ...named("drums", [
      ...drum(-32.3, 74.4, "#2a4a6a"),
      ...drum(36.4, -74.3, "#7a2a22"),
      ...drum(35.7, -73.8, "#8a7a20"),
      ...drum(73.4, -63.6, "#2a4a6a"),
      ...drum(-69.4, -7.6, "#7a2a22"),
      ...drum(65.4, 69.6, "#8a7a20"),
    ]),
  );

  // ── a taped-off puddle nobody has come back for ──
  {
    const e0 = -66.6,
      e1 = -61.6,
      n0 = -72.6,
      n1 = -69.2;
    const posts: P2[] = [
      [e0, n0],
      [e1, n0],
      [e1 - 0.6, n1],
      [e0 + 0.3, n1 + 0.4],
    ];
    P.push(
      ...named(
        "cones",
        posts.map(([e, n]): Prim => ({ t: "lathe", p: at(e, 0, n), prof: [[0.24, 0], [0.24, 0.04], [0.17, 0.05], [0.05, 0.72], [0, 0.73]], seg: 12, ...S("leather", "#e0541c") }) as Prim), // prettier-ignore
      ),
    );
    posts.forEach(([e, n], i) => {
      const [f, m] = posts[(i + 1) % 4];
      P.push({ t: "lathe", p: at(e, 0.3, n), prof: [[0.135, 0], [0.1, 0.18]], seg: 12, ...s("plaster") } as Prim); // prettier-ignore
      if (i !== 2) P.push(hung(at(e, 0.7, n), at(f, 0.7, m), 0.14, 0.035, s("yellow"), 6, 4));
      else P.push(hung(at(e, 0.7, n), at(e - 1.3, 0.03, n + 0.5), 0.1, 0.035, s("yellow"), 5, 4));
    });
    for (const [e, n, to] of [
      [-64.2, -68.6, 30],
      [22, 62.5, 200],
    ]) {
      const b = local(e, 0, n, to);
      P.push(
        ...named("wet floor", [
          b.box(-0.3, 0.3, 0, 1, -0.24, -0.21, S("yellow"), -0.2),
          b.box(-0.3, 0.3, 0, 1, 0.21, 0.24, S("yellow"), 0.2),
        ]),
      );
      const p = b.pt(0, 0.52, 0.155);
      P.push(panel("WET", -p[0], p[1], p[2], 0.54, to, 0.92));
    }
  }
  // ── the maintenance cart: a flat truck with a ladder, a lamp still turning, tools ──
  {
    const b = local(71.2, 0, -66.4, 8);
    const c: Prim[] = [
      b.box(-0.75, 0.75, 0.34, 0.46, -1.7, 1.7, S("yellow")),
      b.box(-0.7, 0.7, 0.46, 1.25, 1.0, 1.65, S("yellow")),
      b.box(-0.55, 0.55, 0.46, 0.9, -1.5, -0.6, S("green")),
    ];
    for (const u of [-0.68, 0.68])
      for (const d of [-1.1, 1.1])
        c.push(b.rod([u - 0.09, 0.24, d], [u + 0.09, 0.24, d], 0.24, S("leather", INKY), 12));
    P.push(...named("maintenance cart", c));
    P.push(
      b.box(-0.5, 0.5, 1.25, 1.32, 1.0, 1.65, s("steel")),
      b.lathe(0.4, 1.32, 1.3, [[0.1, 0], [0.1, 0.04], [0.09, 0.18], [0, 0.22]], lens("#ff8a18"), 10), // prettier-ignore
      ...[-0.18, 0.18].map((u) => b.rod([u - 0.35, 0.92, -1.9], [u - 0.35, 1.36, 1.3], 0.035, s("steel"), 5)),
      ...Array.from({ length: 8 }, (_, i) =>
        b.rod(
          [-0.53, 0.95 + i * 0.052, -1.7 + i * 0.4],
          [-0.17, 0.95 + i * 0.052, -1.7 + i * 0.4],
          0.02,
          s("steel"),
          4,
        ),
      ),
      b.lathe(0.42, 0.46, 0.2, [[0.16, 0], [0.18, 0.34], [0, 0.32]], s("pipe", "#7a2a22"), 10), // prettier-ignore
      b.rod([0.1, 0.46, -0.3], [0.5, 1.7, 0.1], 0.025, s("walnut"), 5),
    );
    L.push({ p: at(71.2, 1.9, -65.2), color: "#ff8a30", power: 700, r: 0.2, tag: "sign" });
  }

  // ── under the hollow stairs: somebody lives in one, somebody works in the other ──
  {
    const b = local(-18, 0, 23.1, 0);
    P.push(
      ...named("den", [
        b.box(-6.2, -3.9, 0.1, 0.45, 0.2, 1.1, S("leather", "#9a5040")),
        b.box(-6.2, -3.9, 0.45, 1.0, 0.1, 0.38, S("leather", "#9a5040"), 0.05),
        b.box(-6.4, -6.15, 0.1, 0.7, 0.1, 1.1, S("leather", "#80402f")),
        b.box(-3.95, -3.7, 0.1, 0.7, 0.1, 1.1, S("leather", "#80402f")),
        b.box(3.4, 5.6, 0, 0.22, 0.3, 1.4, S("leaf", "#8a8468")),
        b.box(-2.9, -2.2, 0, 0.45, 0.3, 0.9, S("board", "#8a6a44")),
        ...drum(-17.2, 23.8, "#5a3a28"),
      ]),
      b.box(3.5, 4.2, 0.22, 0.34, 0.45, 1.25, s("leaf", "#c8c0a0")),
      b.box(4.3, 5.6, 0.22, 0.27, 0.3, 1.4, s("leaf", "#6a3030")),
      // the drum burns
      b.lathe(0.8, 0.86, 0.7, [[0.25, 0], [0.18, 0.1], [0.08, 0.34], [0, 0.42]], lens("#ff7a20"), 7), // prettier-ignore
      b.box(-2.75, -2.35, 0.45, 0.8, 0.45, 0.7, s("leather", "#30343a")),
      b.box(-2.7, -2.4, 0.5, 0.74, 0.7, 0.72, s("duct")),
    );
    L.push({ p: at(-17.2, 1.7, 24.2), color: "#ff8030", power: 2300, r: 0.25, tag: "failing glow" });
    P.push(
      hung(at(-24.6, 4.4, 23.2), at(-18, 4.5, 23.2), 0.7, 0.012, BLACK, 8, 4),
      hung(at(-18, 4.5, 23.2), at(-11.4, 4.4, 23.2), 0.7, 0.012, BLACK, 8, 4),
    );
    for (let i = 0; i < 14; i++) {
      const t = ((i % 7) + 1) / 8,
        e = (i < 7 ? -24.6 : -18) + 6.6 * t;
      P.push({
        t: "lathe",
        p: at(e, 4.42 - 0.7 * 4 * t * (1 - t) - 0.1, 23.2),
        prof: globe(0.05),
        seg: 6,
        ...lens(["#ff5040", "#ffd050", "#50d080", "#5090ff"][i % 4]),
      } as Prim);
    }
  }
  {
    const b = local(18, 0, -23.1, 180);
    P.push(
      ...named("workshop", [
        b.box(-6.2, -2.4, 0.84, 0.94, 0.05, 0.85, S("walnut")),
        b.box(-6.1, -5.9, 0, 0.84, 0.1, 0.8, S("green")),
        b.box(-2.7, -2.5, 0, 0.84, 0.1, 0.8, S("green")),
        b.box(-5.2, -4.2, 0.2, 0.84, 0.1, 0.75, S("green")),
      ]),
    );
    for (const [pic, u, w] of [
      ["locker", 2.6, 0.94],
      ["locker", 3.6, 0.94],
      ["relays", 5.1, 1.5],
    ] as [Pic, number, number][]) {
      const p = b.pt(u, 0, 0.4);
      machine(pic, -p[0], p[2], 180, pic === "locker" ? "s_yellow" : "s_grey", w, 2.0, 0.7);
    }
    P.push(b.box(-6.2, -2.4, 1.3, 2.6, 0, 0.05, s("board", "#6a5034")));
    for (let i = 0; i < 16; i++) {
      const u = -6.0 + Q() * 3.4,
        h = 0.15 + Q() * 0.45,
        y = 1.45 + Q() * 0.6;
      P.push(b.box(u - 0.02 - Q() * 0.05, u + 0.03, y, y + h, 0.05, 0.09, s(pick(["steel", "brass", "walnut"]))));
      if (i < 8)
        P.push(
          b.cyl(
            -5.9 + i * 0.44,
            0.94,
            0.25 + Q() * 0.4,
            0.05 + Q() * 0.06,
            0.1 + Q() * 0.2,
            s("pipe", pick(["#7a2a22", "#2a4a6a", "#8a8f92", "#b08a20"])),
            8,
          ),
        );
    }
    P.push(
      b.box(-4.9, -3.7, 2.72, 2.8, 0.35, 0.6, s("green")),
      b.box(-4.85, -3.75, 2.68, 2.72, 0.37, 0.58, lens("#f0ffe6")),
    );
    L.push({ p: b.pt(-4.3, 2.5, 0.8), color: "#f0ffe6", power: 1500, r: 0.3, tag: "tube" });
  }

  // ── overhead: loops of cable that have come out of their trays, brackets, a sprinkler main with its heads ──
  for (let i = 0; i < 46; i++) {
    const e = pick([-31.5, 30.6, -3.2, -52.4, 53.2]) + (Q() - 0.5) * 0.5,
      n = (Q() * 2 - 1) * 68,
      l = 2 + Q() * 3.6;
    if (open(e, n, 1) || open(e, n + l, 1)) continue;
    P.push(
      hung(
        at(e, C - 1.0, n),
        at(e + (Q() - 0.5) * 0.6, C - 1.0, n + l),
        0.18 + Q() * 0.62,
        0.022 + Q() * 0.03,
        s("leather", pick([INKY, INKY, "#5a2018", "#20303c"])),
        6,
        4,
      ),
    );
  }
  for (const e of [-20, 20, -60, 58]) {
    for (let n = -72; n < 70; n += 9) {
      if (open(e, n, 0.6) || open(e, n + 9, 0.6)) continue;
      P.push({
        t: "sweep",
        path: [at(e, C - 1.12, n), at(e, C - 1.12, n + 9)],
        prof: tube(0.075, 7),
        shut: true,
        ...s("pipe", "#7a2a22"),
      } as Prim);
      P.push({ t: "lathe", p: at(e, C - 1.36, n + 4.5), prof: [[0.09, 0], [0.02, 0.02], [0.03, 0.2]], seg: 6, ...s("brass") } as Prim, bx(e - 0.1, e + 0.1, C - 1.24, C - 1.0, n - 0.06, n + 0.06, s("steel"))); // prettier-ignore
    }
  }
  // roundels between the name plates, on the long walls and on the ends
  for (const [e, n, to, k] of [
    [-70, -20, 90, 0],
    [-70, -52, 90, 1],
    [-70, 36, 90, 1],
    [-70, 68, 90, 0],
    [74, -52, 270, 0],
    [74, -68, 270, 1],
    [66, 52, 270, 1],
    [66, 60, 270, 0],
    [-58, PN, 180, 0],
    [57, PN, 180, 1],
    [-58, -PN, 0, 1],
    [60, -PN, 0, 0],
    [18, PN, 180, 1],
    [-18, -PN, 0, 0],
  ]) {
    const o = to * RAD;
    P.push(panel(k ? "roundel" : "roundel2", e + dm.sin(o) * 0.07, 3.75, n + dm.cos(o) * 0.07, 1.9, to));
  }
}
