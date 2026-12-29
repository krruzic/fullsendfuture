// Tundra's yard (quality pass 2; src/sim/arenas/battle.ts tundra()): what stands on the snowfields between the river,
// the lakes and the walls, so there is something to drive round, over, through and behind and the low moon has things
// to throw shadows from. A drill rig you drive under (north-east), a half-buried pipeline with two snow crossings
// behind it, parked snowcats towing cargo sledges, fuel tanks on skids, wind-packed drifts and mounds (slopes a car
// rides over from any side), a stack of cut lake ice, a weather mast. The three vehicles are generated models
// (tools/tundraprops.ts, models/tundra.ts) on their own convex hulls; everything else is kit pieces that collide as
// drawn.
import * as dm from "../dmath.ts";
import { Mat, type MeshModel, type Prim } from "../arena.ts";
import { circleProf, named, ngon, sq, xf, type P2, type P3 } from "./kit.ts";
import { FUELTANK, SLEDGE, SNOWCAT } from "./models/tundra.ts";
import { rng } from "./props.ts";

const RAD = Math.PI / 180;
const OXIDE = "#b8482c",
  STEEL = "#6a7480",
  AMBER = "#ffa24a",
  WARM = "#ffd6a0",
  RED = "#ff3020";

/** A straight member from a to b, th m square (a box along the line). */
export function strut(a: P3, b: P3, th: number, o: Partial<Prim> = {}): Prim {
  const dx = b[0] - a[0],
    dy = b[1] - a[1],
    dz = b[2] - a[2];
  const flat = dm.hypot(dx, dz);
  return {
    t: "box",
    p: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2],
    s: [th, th, dm.hypot(flat, dy)],
    tilt: [-dm.atan2(dy, flat) / RAD, 0],
    yaw: flat < 1e-6 ? 0 : dm.atan2(dx, dz) / RAD,
    mat: Mat.Rail,
    ...o,
  } as Prim;
}

const model = (m: MeshModel, tag: string): Prim[] =>
  named(tag, [
    { t: "mesh", p: [0, 0, 0], model: m, part: "col", ghost: true, mat: Mat.Prop },
    { t: "mesh", p: [0, 0, 0], model: m, part: "draw", deco: true, mat: Mat.Prop },
  ] as Prim[]);
/** A tracked snowcat, 3.1 x 3.2 x 6.3 m along z, the blade at +z. */
export const snowcat = (): Prim[] => model(SNOWCAT, "snowcat");
/** A cargo sledge under a net, 2.2 x 1.9 x 6 m along z, the tow bar at +z. */
export const sledge = (): Prim[] => model(SLEDGE, "sledge");
/** A fuel tank on a skid, 2.4 x 3 x 6 m along z. */
export const fuelTank = (): Prim[] => model(FUELTANK, "fuel tank");

/**
 * A wind-packed drift: a long low dune (w across, d along local z, h high) in two courses, every side a slope a car
 * rides up (the lower course ~20 degrees, the crown ~8).
 */
export function drift(w: number, d: number, h: number, seed = 1): Prim[] {
  const R = rng(seed * 13 + 5);
  const n = 18;
  const k = Array.from({ length: n }, () => 0.9 + 0.1 * R());
  const ring = (in_: number): P2[] =>
    Array.from({ length: n }, (_, i) => {
      const a = (i / n) * Math.PI * 2;
      // a superellipse: blunt ends, straight flanks
      const c = dm.cos(a),
        s = dm.sin(a);
      const e = 1 / dm.pow(dm.pow(Math.abs(c), 2.6) + dm.pow(Math.abs(s), 2.6), 1 / 2.6);
      return [c * e * (w / 2 - in_) * k[i], s * e * (d / 2 - in_) * k[i]] as P2;
    });
  const h1 = h * 0.68,
    in1 = h1 / 0.36,
    in2 = (h - h1) / 0.14;
  const solid: Prim[] = [
    { t: "poly", p: [0, 0, 0], pts: ring(0), h: h1, inset: in1, mat: Mat.Trim },
    { t: "poly", p: [0, h1 - 0.02, 0], pts: ring(in1 + 0.05), h: h - h1 + 0.02, inset: in2, mat: Mat.Trim },
  ];
  if (in1 + in2 < d / 2 - 0.3) return named("drift", solid);
  // (too narrow for its crown, which folds over on itself: that collides as it always has, and one smooth back is drawn)
  const rows: P3[][] = Array.from({ length: 9 }, (_, j) => {
    const u = (j / 8) * (d / 2 - 0.05),
      y = u < in1 ? 0.36 * u : h1 + (h - h1) * dm.sin((Math.PI / 2) * ((u - in1) / (d / 2 - 0.05 - in1)));
    const r = ring(u).map(([x, z]): P3 => [x, y, z]);
    return [...r, r[0]];
  });
  return named("drift", [
    ...solid.map((p) => ({ ...p, ghost: true })),
    { t: "patch", p: [0, 0, 0], rows, mat: Mat.Trim, deco: true },
  ] as Prim[]);
}

/** A round snow mound, smooth: r across, h high (the rim ~16 degrees). */
export const mound = (r: number, h: number): Prim =>
  named("drift", {
    t: "lathe",
    p: [0, 0, 0],
    prof: [
      [r, 0],
      [r * 0.72, h * 0.5],
      [r * 0.42, h * 0.86],
      [0.02, h],
    ],
    seg: 20,
    mat: Mat.Trim,
  });

/**
 * The drill rig: a derrick on a raised drill floor (5.2 m: drive under it between the four legs, 8.4 m clear), a
 * doghouse on the floor, the string hanging to the bore's glow. Everything collides as drawn.
 */
export function drillRig(): Prim[] {
  const out: Prim[] = [];
  const A = 4.5,
    F = 5.2,
    H = 23;
  const a1 = 3.5,
    b1 = 0.9;
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) {
      out.push({ t: "poly", p: [sx * A, 0, sz * A], pts: sq(1.7), h: 0.5, bevel: 0.2, mat: Mat.Trim });
      out.push({ t: "box", p: [sx * A, F / 2, sz * A], s: [0.6, F, 0.6], mat: Mat.Rail, tint: OXIDE });
      // knee braces under the floor (above a car's roof)
      out.push(strut([sx * A, 3.4, sz * A], [sx * (A - 1.7), F - 0.3, sz * A], 0.22, { tint: OXIDE }));
      out.push(strut([sx * A, 3.4, sz * A], [sx * A, F - 0.3, sz * (A - 1.7)], 0.22, { tint: OXIDE }));
      // derrick legs
      out.push(strut([sx * a1, F + 0.2, sz * a1], [sx * b1, H, sz * b1], 0.34, { tint: OXIDE }));
    }
  out.push({ t: "box", p: [0, F, 0], s: [A * 2 + 1.2, 0.4, A * 2 + 1.2], mat: Mat.Deck, topMat: Mat.Deck });
  // girts and diagonals, bay by bay
  const bays = 5;
  const at = (k: number) => {
    const t = k / bays;
    return [a1 + (b1 - a1) * t, F + 0.2 + (H - F - 0.2) * t];
  };
  for (let k = 1; k <= bays; k++) {
    const [r0, y0] = at(k - 1),
      [r1, y1] = at(k);
    for (const [ux, uz] of [
      [1, 0],
      [0, 1],
    ])
      for (const s of [-1, 1]) {
        // the face at s * r along the other axis
        const pt = (r: number, y: number, e: number): P3 => (ux ? [e * r, y, s * r] : [s * r, y, e * r]);
        out.push(strut(pt(r1, y1, -1), pt(r1, y1, 1), 0.2, { tint: OXIDE }));
        const d = (k + (ux ? 0 : 1) + (s > 0 ? 0 : 1)) % 2 ? 1 : -1;
        out.push(strut(pt(r0, y0, -d), pt(r1, y1, d), 0.14, { tint: OXIDE }));
      }
  }
  // crown block, beacon, the travelling block and the string down to the floor, a stub under it
  out.push(
    { t: "box", p: [0, H + 0.35, 0], s: [2.4, 0.7, 2.4], mat: Mat.Rail, tint: STEEL },
    { t: "cyl", p: [0, H + 0.7, 0], r: 0.14, h: 1.2, seg: 6, mat: Mat.Rail, tint: STEEL },
    { t: "cyl", p: [0, H + 1.9, 0], r: 0.2, h: 0.3, seg: 6, mat: Mat.Glow, tint: RED, deco: true },
    { t: "box", p: [0, 14.2, 0], s: [0.9, 1.5, 0.7], mat: Mat.Rail, tint: "#d8b030" },
    { t: "cyl", p: [0, F + 0.2, 0], r: 0.16, h: 14 - F - 0.2, seg: 8, mat: Mat.Rail, tint: STEEL },
    { t: "cyl", p: [0, F + 0.2, 0], r: 0.7, h: 0.5, seg: 10, mat: Mat.Rail, tint: STEEL },
    { t: "cyl", p: [0, F - 1.5, 0], r: 0.4, h: 1.3, seg: 10, mat: Mat.Rail, tint: STEEL },
    // the bore: a lit ring of ice in the snow (flush)
    { t: "cyl", p: [0, 0, 0], r: 1.5, h: 0.05, seg: 14, mat: Mat.Ice, topMat: Mat.Ice, deco: true },
  );
  // the doghouse on the floor
  out.push(
    { t: "box", p: [-A + 1.3, F + 0.2 + 1.2, A - 1.1], s: [3.2, 2.4, 2.4], mat: Mat.Prop },
    { t: "box", p: [-A + 1.3, F + 1.75, A - 2.32], s: [1.4, 0.6, 0.04], mat: Mat.Glow, tint: AMBER, deco: true },
  );
  // soffit lights under the floor, a flood up the derrick
  for (const [x, z] of RIG_SOFFITS)
    out.push(
      { t: "box", p: [x, F - 0.25, z], s: [1.5, 0.1, 0.6], mat: Mat.Rail, tint: STEEL, deco: true },
      { t: "box", p: [x, F - 0.32, z], s: [1.3, 0.06, 0.4], mat: Mat.Glow, tint: AMBER, deco: true },
    );
  out.push({ t: "box", p: [0, 11.6, a1 * 0.62 + 0.2], s: [1.0, 0.3, 0.3], mat: Mat.Glow, tint: WARM, deco: true });
  return named("drill rig", out);
}
/** Where the rig's lamps hang (local x, z; data/lights.json has them in world coordinates). */
export const RIG_SOFFITS: P2[] = [
  [-2.2, -2.2],
  [2.2, 2.2],
];

/**
 * A pipeline along local z from -len / 2 to len / 2: lagged pipe on sleepers, snow drifted against it (1.15 m to its
 * crown: a wall you can see), a valve house at its south end (and the north one unless it runs into a crossing).
 */
export function pipeline(len: number, north = true): Prim[] {
  const r = 0.6;
  const out: Prim[] = [
    {
      t: "sweep",
      path: [
        [0, 0.55, -len / 2],
        [0, 0.55, len / 2],
      ],
      prof: circleProf(r, 0, 0, 10),
      shut: true,
      mat: Mat.Rail,
      tint: "#b9a078",
    },
  ];
  for (const s of north ? [-1, 1] : [-1]) {
    const z = s * (len / 2 + 0.6);
    out.push(
      { t: "poly", p: [0, 0, z], pts: sq(1.9), h: 1.5, bevel: 0.25, mat: Mat.Prop },
      { t: "cyl", p: [0, 1.5, z], r: 0.16, h: 0.5, seg: 6, mat: Mat.Rail, tint: STEEL },
      { t: "cyl", p: [0, 2.0, z], r: 0.42, h: 0.08, seg: 10, mat: Mat.Rail, tint: RED },
    );
  }
  for (let z = -len / 2 + 3; z < len / 2 - 2; z += 6)
    out.push({
      t: "poly",
      p: [0, 0, z],
      pts: [
        [-1.1, -0.3],
        [1.1, -0.3],
        [1.1, 0.3],
        [-1.1, 0.3],
      ],
      h: 0.5,
      inset: 0.25,
      mat: Mat.Trim,
    });
  return named("pipeline", out);
}

/** Cut lake ice stacked for hauling: blocks 1.6 x 0.8 x 1 m in ragged courses (collide as drawn). */
export function iceBlocks(seed = 2): Prim[] {
  const R = rng(seed);
  const out: Prim[] = [];
  const course = [
    [4, 3],
    [3, 3],
    [2, 2],
  ];
  course.forEach(([nx, nz], lvl) => {
    for (let i = 0; i < nx; i++)
      for (let k = 0; k < nz; k++) {
        if (lvl === 2 && R() < 0.3) continue;
        out.push({
          t: "box",
          p: [(i - (nx - 1) / 2) * 1.66 + (R() - 0.5) * 0.08, lvl * 0.8 + 0.4, (k - (nz - 1) / 2) * 1.06],
          s: [1.6, 0.8, 1.0],
          yaw: (R() - 0.5) * 5,
          mat: Mat.Ice,
          topMat: Mat.Ice,
        });
      }
  });
  return named("ice blocks", out);
}

/** A weather mast: a braced pole on a sloped concrete foot, a cross-arm with instruments, a beacon. */
export function metMast(h = 13): Prim[] {
  const out: Prim[] = [
    { t: "poly", p: [0, 0, 0], pts: ngon(8, 1.5), h: 0.8, inset: 0.7, mat: Mat.Trim },
    { t: "cyl", p: [0, 0.8, 0], r: 0.22, h: h - 0.8, seg: 8, mat: Mat.Rail, tint: STEEL },
    strut([-1.6, h - 2, 0], [1.6, h - 2, 0], 0.12, { tint: STEEL }),
    { t: "box", p: [-1.5, h - 1.7, 0], s: [0.4, 0.5, 0.4], mat: Mat.Canvas },
    { t: "cyl", p: [1.5, h - 1.94, 0], r: 0.3, h: 0.12, seg: 8, mat: Mat.Rail, tint: STEEL },
    { t: "box", p: [0, 2.6, 0.5], s: [1.4, 1.0, 0.08], tilt: [-35, 0], mat: Mat.Deck, topMat: Mat.Deck },
    { t: "cyl", p: [0, h, 0], r: 0.14, h: 0.24, seg: 6, mat: Mat.Glow, tint: RED, deco: true },
  ];
  for (const a of [30, 150, 270]) {
    const c = dm.cos(a * RAD),
      s = dm.sin(a * RAD);
    out.push(strut([c * 0.9, 0.7, s * 0.9], [c * 0.2, 3.4, s * 0.2], 0.1, { tint: STEEL }));
  }
  return named("weather mast", out);
}

/** A bulkhead lamp on a wall face at (x, y, z) whose outward normal is +x or -x. */
const bulkhead = (x: number, y: number, z: number, nx: number): Prim[] => [
  { t: "box", p: [x + nx * 0.04, y, z], s: [0.12, 0.34, 0.72], mat: Mat.Rail, tint: STEEL, deco: true },
  { t: "box", p: [x + nx * 0.09, y, z], s: [0.08, 0.2, 0.56], mat: Mat.Glow, tint: AMBER, deco: true },
];

/** World placements shared with the view (beacons, halos) and data/lights.json. */
export const TUNDRA_YARD = {
  rig: [78, 72] as P2,
  /** Snowcats: x, z, yaw (the blade's heading), sledges in tow. */
  cats: [
    [89, 55, 195, 1],
    [-88, -60, 90, 2],
  ] as [number, number, number, number][],
  masts: [[98, -34, 13]] as [number, number, number][],
};

/** Everything on the snowfields. */
export function tundraYard(): Prim[] {
  const out: Prim[] = [];
  const Y = TUNDRA_YARD;
  // north-east: the rig, the pipeline running south from it with two snow crossings, a snowcat and sledge
  out.push(...xf(drillRig(), Y.rig[0], 0, Y.rig[1]));
  // (short: the bank lane and the east spawn's lane pass south of it, the hump's run-out goes over its snowed-in end)
  out.push(...xf(pipeline(14, false), 78, 0, 51));
  for (const z of [58])
    out.push(
      named("drift", {
        t: "lathe",
        p: [78, 0, z],
        // broad shoulders: the pipe (1.15 m) is under the snow 4 m either side of the middle
        prof: [
          [7, 0],
          [5.6, 0.75],
          [4, 1.2],
          [2.5, 1.36],
          [0.02, 1.42],
        ],
        seg: 24,
        mat: Mat.Trim,
      }),
    );
  for (const [x, z, yaw, n] of Y.cats) {
    out.push(...xf(snowcat(), x, 0, z, yaw));
    const fx = dm.sin(yaw * RAD),
      fz = dm.cos(yaw * RAD);
    for (let i = 0; i < n; i++) {
      const d = 6.2 + i * 6.05;
      out.push(...xf(sledge(), x - fx * d, 0, z - fz * d, yaw));
      // the hitch: the step from the wider vehicle to the sledge closed as a taper (a car sliding along the train
      // snagged on it; nothing fits between them)
      const w0 = i ? 1.1 : 1.53;
      out.push(
        ...xf(
          [
            named("gap fill", {
              t: "poly",
              p: [0, 0, 0],
              pts: [
                [-w0, 3.0],
                [w0, 3.0],
                [1.1, 2.3],
                [-1.1, 2.3],
              ],
              h: 1.1,
              ghost: true,
            } as Prim),
          ],
          x - fx * d,
          0,
          z - fz * d,
          yaw,
        ),
      );
    }
  }
  out.push(...xf([mound(7, 1.2)], 60, 0, 36));
  // north-west: the station's fuel tanks along the north wall
  for (const x of [-68, -61.4]) out.push(...xf(fuelTank(), x, 0, 84.8, 90));
  // south-west: the sledge train (above), a windrow where cars come down off the tower's west lip, a mound
  out.push(...xf(drift(28, 9, 1.25, 2), -42, 0, -80, 0));
  out.push(...xf([mound(6, 1.05)], -92, 0, -38));
  // south-east: cut ice by the lake, the weather mast
  out.push(...xf(iceBlocks(), 79, 0, -68, 12));
  for (const [x, z, h] of Y.masts) out.push(...xf(metMast(h), x, 0, z, 20));
  // lamps on the tower's shaded east face (data/lights.json)
  // (and the landing hill's and the take-off table's: the moon never reaches them)
  out.push(
    ...named("fitting", [
      ...bulkhead(8, 8.4, -71.8, 1),
      ...bulkhead(8, 2.8, 38, 1),
      ...bulkhead(8, 1.4, 52, 1),
      ...bulkhead(8, 1.7, -34, 1),
    ]),
  );
  return out;
}

/** The lakes' shorelines: an uneven convex outline about rx x rz (was a rectangle). */
export function lakeShore(rx: number, rz: number, seed: number): P2[] {
  const R = rng(seed * 31 + 7);
  const n = 13;
  const pts: P2[] = [];
  for (let i = 0; i < n; i++) {
    const a = ((i + (R() - 0.5) * 0.5) / n) * Math.PI * 2;
    const k = 0.9 + 0.14 * R();
    const c = dm.cos(a),
      s = dm.sin(a);
    const e = 1 / dm.pow(dm.pow(Math.abs(c), 2.4) + dm.pow(Math.abs(s), 2.4), 1 / 2.4);
    pts.push([c * e * rx * k, s * e * rz * k]);
  }
  // keep it convex (a prism's footprint must be): the hull of the points
  const p = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cr = (o: P2, a: P2, b: P2) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo: P2[] = [],
    hi: P2[] = [];
  for (const q of p) {
    while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop();
    lo.push(q);
  }
  for (let i = p.length - 1; i >= 0; i--) {
    while (hi.length >= 2 && cr(hi[hi.length - 2], hi[hi.length - 1], p[i]) <= 0) hi.pop();
    hi.push(p[i]);
  }
  return [...lo.slice(0, -1), ...hi.slice(0, -1)];
}
