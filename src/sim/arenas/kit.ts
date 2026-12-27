// Modular arena kit: helpers that return primitives (src/sim/arena.ts). Every piece has simple collision (boxes,
// wedges, cylinders, convex prisms) and richer deco on top (render + bake only): perimeter walls with a curved
// cove at the foot, ribs and a coping; ramps with edge beams, piers and handrails; decks on legs with fascias,
// capitals and railings; kickers with cheeks and a steel lip. Positions in metres; yaw in degrees (0 = facing /
// rising toward +z). Local pieces are placed with xf().
import * as dm from "../dmath.ts";
import { Surface } from "../collide.ts";
import { Mat, profile, type Prim } from "../arena.ts";

export type P2 = [number, number];
export type P3 = [number, number, number];
const RAD = Math.PI / 180;

/** Rotates local (x, z) by yaw degrees (local +z -> (sin, cos)). */
export function turn(x: number, z: number, yaw: number): P2 {
  const a = yaw * RAD,
    c = dm.cos(a),
    s = dm.sin(a);
  return [x * c + z * s, -x * s + z * c];
}

/** Moves local prims to (x, y, z), turned by yaw degrees. */
export function xf(prims: Prim[], x: number, y: number, z: number, yaw = 0): Prim[] {
  return prims.map((p) => {
    if (p.t === "sweep") {
      return {
        ...p,
        path: p.path.map(([px, py, pz]) => {
          const [wx, wz] = turn(px, pz, yaw);
          return [wx + x, py + y, wz + z] as P3;
        }),
      };
    }
    const [wx, wz] = turn(p.p[0], p.p[2], yaw);
    const out = { ...p, p: [wx + x, p.p[1] + y, wz + z] as P3 } as Prim;
    if (p.t !== "cyl") (out as { yaw?: number }).yaw = ((p as { yaw?: number }).yaw ?? 0) + yaw;
    return out;
  });
}

/** Tags prims with the set piece they belong to (Prim.tag: tools/hitbox.ts names props by it). */
export const named = <T extends Prim | Prim[]>(tag: string, p: T): T =>
  (Array.isArray(p) ? p.map((q) => ({ ...q, tag })) : { ...p, tag }) as T;

/** A collision-only copy of a drawn piece (hits exactly what is drawn; tools/hitbox.ts). */
export const solidCopy = (p: Prim): Prim => ({ ...p, deco: false, ghost: true });

/** Says which part of a structure these are (Prim.skin: the arena's textures.json gives each part its material). */
export const skinned = (skin: string, prims: Prim[]): Prim[] => prims.map((p) => ({ ...p, skin }));

/** Marks prims as deco (no collision). */
export const deco = (prims: Prim[]): Prim[] => prims.map((p) => ({ ...p, deco: true }));

/** A closed path's points ordered so the sweep's right-hand side (+s) faces its inside. */
export function inward(pts: P3[]): P3[] {
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i],
      q = pts[(i + 1) % pts.length];
    a += p[0] * q[2] - q[0] * p[2];
  }
  return a > 0 ? pts : pts.slice().reverse();
}

// ── profiles (s, y): s = horizontal offset to the right of travel ──

/** Concave fillet from the floor (s = r) up to the wall (s = 0, y = r). */
export function coveProf(r: number, n = 5): P2[] {
  const out: P2[] = [];
  for (let i = 0; i <= n; i++) {
    const t = (i / n) * (Math.PI / 2);
    out.push([r - r * dm.sin(t), r - r * dm.cos(t)]);
  }
  return out;
}

/** A coping on a wall top (wall face at s = 0, the wall behind at s < 0): overhang o, height h. Closed. */
export const copingProf = (o = 0.35, h = 0.45, back = 4.2): P2[] => [
  [-back, -0.05],
  [o * 0.4, -0.05],
  [o, h * 0.35],
  [o, h * 0.7],
  [o * 0.6, h],
  [-back, h],
];

/** Closed rectangle profile centred on s = 0, from y0 to y1. */
export const rectProf = (w: number, y0: number, y1: number, s0 = 0): P2[] => [
  [s0 - w / 2, y0],
  [s0 + w / 2, y0],
  [s0 + w / 2, y1],
  [s0 - w / 2, y1],
];

/** Closed circle profile (pipes, rails), centre (s, y), radius r. */
export function circleProf(r: number, s = 0, y = 0, n = 8): P2[] {
  return Array.from({ length: n }, (_, i) => {
    const a = (i / n) * Math.PI * 2;
    return [s + dm.cos(a) * r, y + dm.sin(a) * r] as P2;
  });
}

/** Jersey (concrete road barrier) profile, closed, 0.8 m tall. */
export const jerseyProf = (k = 1): P2[] =>
  [
    [-0.3, 0],
    [0.3, 0],
    [0.3, 0.08],
    [0.18, 0.3],
    [0.08, 0.8],
    [-0.08, 0.8],
    [-0.18, 0.3],
    [-0.3, 0.08],
  ].map(([s, y]) => [s * k, y * k] as P2);

// ── perimeter ──

export interface PerimOpts {
  mat?: Mat;
  /** Cove radius at the foot (collision: cars ride up it). */
  cove?: number;
  /** Ribs (deco) every n metres from 2.4 m up the wall face; 0 none. */
  ribs?: number;
  /** Ribs on a grid (m) along each run instead: the first one grid step in, then every `ribs` rounded to the grid, so
   * they sit on the joints of a wall's facade cells. */
  ribGrid?: number;
  coping?: boolean;
}

function perimFrom(path: P3[], boxes: Prim[], h: number, o: PerimOpts): Prim[] {
  const r = o.cove ?? 1.2;
  const out: Prim[] = [...boxes];
  out.push({ t: "sweep", path, prof: coveProf(r), closed: true, mat: Mat.Trim, topMat: Mat.Trim, skin: "cove" });
  if (o.coping !== false)
    out.push({
      t: "sweep",
      path: path.map(([x, , z]) => [x, h, z] as P3),
      prof: copingProf(),
      closed: true,
      shut: true,
      skin: "coping",
      mat: Mat.Trim,
      deco: true,
    });
  const step = o.ribs ?? 14;
  if (step > 0) {
    // ribs along each straight run, corbelled at the foot
    for (let i = 0; i < path.length; i++) {
      const a = path[i],
        b = path[(i + 1) % path.length];
      const dx = b[0] - a[0],
        dz = b[2] - a[2];
      const L = dm.hypot(dx, dz);
      // (on a grid: from one grid step in, every `step` rounded to the grid)
      const sp = o.ribGrid ? Math.max(1, Math.round(step / o.ribGrid)) * o.ribGrid : 0;
      const n = sp ? Math.floor((L - o.ribGrid! - 1) / sp) + 1 : Math.max(1, Math.round(L / step));
      for (let k = 0; k < n; k++) {
        const t = sp ? (o.ribGrid! + k * sp) / L : (k + 0.5) / n;
        const x = a[0] + dx * t,
          z = a[2] + dz * t;
        // right of travel = inside: (-dz, dx) / L
        const ix = -dz / L,
          iz = dx / L;
        const rib: Prim[] = [
          { t: "box", p: [0, (2.6 + h) / 2, 0.16], s: [0.9, h - 2.6, 0.32], mat: Mat.Struct },
          {
            t: "poly",
            p: [0, 1.9, 0],
            pts: [
              [-0.45, 0],
              [0.45, 0],
              [0.45, 0.5],
              [-0.45, 0.5],
            ],
            h: 0.7,
            mat: Mat.Struct,
          },
        ];
        out.push(...deco(xf(skinned("rib", rib), x + ix * 0.01, 0, z + iz * 0.01, dm.atan2(ix, iz) / RAD)));
      }
    }
  }
  return out;
}

/** Rectangular perimeter: inner faces at |x| = hx, |z| = hz, height h. */
export function perimRect(hx: number, hz: number, h = 10, o: PerimOpts = {}): Prim[] {
  const mat = o.mat ?? Mat.Wall;
  const y0 = o.cove ?? 1.2;
  const bh = h - y0;
  const boxes: Prim[] = [
    { t: "box", p: [0, y0 + bh / 2, hz + 2], s: [hx * 2 + 8, bh, 4], mat },
    { t: "box", p: [0, y0 + bh / 2, -hz - 2], s: [hx * 2 + 8, bh, 4], mat },
    { t: "box", p: [hx + 2, y0 + bh / 2, 0], s: [4, bh, hz * 2], mat },
    { t: "box", p: [-hx - 2, y0 + bh / 2, 0], s: [4, bh, hz * 2], mat },
  ];
  const path = inward([
    [-hx, 0, -hz],
    [hx, 0, -hz],
    [hx, 0, hz],
    [-hx, 0, hz],
  ]);
  return perimFrom(path, boxes, h, o);
}

/** Ring perimeter: a polygon of segs walls, inner faces at radius r. */
export function perimRing(r: number, h = 10, segs = 32, o: PerimOpts = {}): Prim[] {
  const mat = o.mat ?? Mat.Wall;
  const y0 = o.cove ?? 1.2;
  const bh = h - y0;
  const boxes: Prim[] = [];
  const len = 2 * (r + 2) * dm.tan(Math.PI / segs) + 0.6;
  for (let i = 0; i < segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    boxes.push({
      t: "box",
      p: [dm.sin(a) * (r + 2), y0 + bh / 2, dm.cos(a) * (r + 2)],
      s: [len, bh, 4],
      yaw: a / RAD,
      mat,
    });
  }
  const rv = r / dm.cos(Math.PI / segs);
  const path: P3[] = [];
  for (let i = 0; i < segs; i++) {
    const a = ((i + 0.5) / segs) * Math.PI * 2;
    path.push([dm.sin(a) * rv, 0, dm.cos(a) * rv]);
  }
  return perimFrom(inward(path), boxes, h, { ribs: 0, ...o });
}

// ── floors ──

export const floor = (w: number, d: number, x = 0, z = 0, y = 0, mat?: Mat): Prim => ({
  t: "box",
  p: [x, y - 1, z],
  s: [w, 2, d],
  ...(mat !== undefined ? { topMat: mat } : {}),
});

/** A disc floor approximated by a square big enough (rings sit on it). */
export const floorDisc = (r: number): Prim => floor(r * 2 + 12, r * 2 + 12);

// ── railings ──

/**
 * A railing along a polyline of (x, z) at height y: ghost collision (0.4 m thick, h tall) unless open, deco posts,
 * a top rail and a mid rail.
 */
export function railing(pts: P2[], y: number, o: { h?: number; collide?: boolean; post?: number } = {}): Prim[] {
  const h = o.h ?? 1.1;
  const out: Prim[] = [];
  const path = pts.map(([x, z]) => [x, y, z] as P3);
  out.push({ t: "sweep", path, prof: rectProf(0.12, h - 0.1, h), shut: true, mat: Mat.Rail, deco: true });
  out.push({ t: "sweep", path, prof: rectProf(0.06, h * 0.5 - 0.05, h * 0.5), shut: true, mat: Mat.Rail, deco: true });
  out.push({ t: "sweep", path, prof: rectProf(0.2, 0, 0.12), shut: true, mat: Mat.Rail, deco: true });
  const step = o.post ?? 2.4;
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, az] = pts[i],
      [bx, bz] = pts[i + 1];
    const L = dm.hypot(bx - ax, bz - az);
    const yaw = dm.atan2(bx - ax, bz - az) / RAD;
    if (o.collide !== false)
      out.push({
        t: "box",
        p: [(ax + bx) / 2, y + h / 2, (az + bz) / 2],
        s: [0.4, h, L + 0.2],
        yaw,
        ghost: true,
      });
    const n = Math.max(1, Math.round(L / step));
    for (let k = 0; k <= n; k++) {
      if (k === 0 && i > 0) continue;
      const t = k / n;
      out.push({
        t: "box",
        p: [ax + (bx - ax) * t, y + h / 2, az + (bz - az) * t],
        s: [0.12, h, 0.12],
        yaw,
        mat: Mat.Rail,
        deco: true,
      });
    }
  }
  return named("railing", out);
}

// ── ramps ──

export interface RampOpts {
  shape?: "linear" | "kicker" | "qpipe" | "hump" | "ease";
  /** Base height (ramps on decks). */
  y?: number;
  /** Flat deck after the rise. */
  top?: number;
  /** Height of the low end (the rise is from base to base + h). */
  base?: number;
  /** Handrails along the sides (deco, outside the edges). */
  rails?: boolean;
  /** Side faces / edge look. */
  mat?: Mat;
  topMat?: Mat;
  surf?: Surface;
  /** Open underneath from u of the rise on (a slab that thick): no piers there. */
  open?: { u: number; slab: number };
}

/** A ramp (collision wedge) rising along yaw from its foot centre... given as its centre (x, z). */
export function ramp(x: number, z: number, yaw: number, w: number, d: number, h: number, o: RampOpts = {}): Prim[] {
  const shape = o.shape ?? "ease";
  const y = o.y ?? 0;
  const top = o.top ?? 0;
  const out: Prim[] = [
    {
      t: "ramp",
      p: [0, 0, 0],
      w,
      d,
      h,
      shape,
      top,
      base: o.base ?? 0,
      skin: "ramp",
      mat: o.mat ?? Mat.Struct,
      topMat: o.topMat ?? Mat.Ramp,
      ...(o.surf !== undefined ? { surf: o.surf } : {}),
      ...(o.open ? { open: o.open } : {}),
    },
  ];
  // the edge beams: a fascia hugging each side's top edge, 0.12 above the deck
  const n = shape === "linear" ? 1 : 10;
  const edge: P3[] = [];
  const b0 = o.base ?? 0;
  for (let i = 0; i <= n; i++) edge.push([0, b0 + h * profile(shape, i / n), -d / 2 + (d * i) / n]);
  if (top > 0) edge.push([0, edge[edge.length - 1][1], d / 2 + top]);
  for (const sx of [-1, 1]) {
    const path = edge.map(([, ey, ez]) => [sx * (w / 2), ey, ez] as P3);
    // travel +z: the right side (+s) is -x, so the outside of the +x edge is s < 0
    out.push({
      t: "sweep",
      path,
      prof: rectProf(0.28, -0.7, 0.12, -sx * 0.14),
      shut: true,
      mat: Mat.Trim,
      deco: true,
      skin: "edge",
    });
    if (o.rails) out.push(...rail3(path.map(([px, py, pz]) => [px + sx * 0.45, py, pz] as P3)));
    // piers on high sides
    if (h >= 3)
      for (let zz = -d / 2 + d * 0.45; zz < d / 2 + top - 1; zz += 6) {
        const u = Math.min(1, (zz + d / 2) / d);
        if (o.open && u > o.open.u - 0.02) continue;
        const hh = b0 + h * profile(shape, u);
        if (hh < 1.6) continue;
        out.push({
          t: "box",
          p: [sx * (w / 2 + 0.18), hh / 2 - 0.4, zz],
          s: [0.36, hh - 0.8, 0.9],
          skin: "pier",
          mat: Mat.Struct,
          deco: true,
        });
      }
  }
  return xf(out, x, y, z, yaw);
}

/** A launch kicker at (x, z) facing yaw: curved wedge with steel cheeks and a lip plate. */
export function kicker(x: number, z: number, yaw: number, h = 5, d = 18, w = 14, y = 0): Prim[] {
  const out: Prim[] = [
    { t: "ramp", p: [0, 0, 0], w, d, h, shape: "kicker", mat: Mat.Struct, topMat: Mat.Ramp, skin: "ramp" },
  ];
  // lip plate along the top edge and cheeks
  // (1 cm proud of the wedge's back face: flush, the two faces z-fought)
  out.push({
    t: "box",
    p: [0, h - 0.12, d / 2 - 0.14],
    s: [w + 0.4, 0.3, 0.3],
    mat: Mat.Trim,
    deco: true,
    skin: "lip",
  });
  for (const sx of [-1, 1]) {
    const pts: P3[] = [];
    for (let i = 0; i <= 8; i++) pts.push([sx * (w / 2), h * profile("kicker", i / 8), -d / 2 + (d * i) / 8]);
    out.push({
      t: "sweep",
      path: pts,
      prof: [
        [-0.25, -0.6],
        [0.25, -0.6],
        [0.25, 0.1],
        [-0.25, 0.1],
      ],
      shut: true,
      skin: "lip",
      mat: Mat.Trim,
      deco: true,
    });
    // braces down the back
    if (h > 1.5)
      out.push({
        t: "box",
        p: [sx * (w / 2 - 1), h / 2, d / 2 + 0.2],
        s: [0.6, h, 0.4],
        skin: "pier",
        mat: Mat.Struct,
        deco: true,
      });
  }
  out.push({ t: "box", p: [0, h / 2, d / 2 + 0.2], s: [0.6, h, 0.4], mat: Mat.Struct, deco: true, skin: "pier" });
  return xf(out, x, y, z, yaw);
}

/** A deco handrail along a 3D path (posts at the points and every ~2.4 m between). */
export function rail3(path: P3[], h = 1.0): Prim[] {
  const out: Prim[] = [
    { t: "sweep", path, prof: rectProf(0.1, h - 0.1, h), shut: true, mat: Mat.Rail, deco: true },
    { t: "sweep", path, prof: rectProf(0.06, h * 0.5 - 0.05, h * 0.5), shut: true, mat: Mat.Rail, deco: true },
  ];
  let acc = 99;
  for (let i = 0; i < path.length; i++) {
    const [x, y, z] = path[i];
    if (i > 0) acc += dm.hypot(x - path[i - 1][0], z - path[i - 1][2]);
    if (acc < 2.2 && i < path.length - 1) continue;
    acc = 0;
    out.push({ t: "box", p: [x, y + h / 2, z], s: [0.1, h, 0.1], mat: Mat.Rail, deco: true });
  }
  return skinned("railing", out);
}

// ── decks ──

export interface DeckOpts {
  yaw?: number;
  /** Open underneath on legs (default when h >= 4.5), else a solid block with a plinth. */
  legs?: boolean;
  /** Edges with a railing (local sides: n +z, s -z, e +x, w -x); parts given as [side, from, to] in 0..1. */
  rails?: ("n" | "s" | "e" | "w" | ["n" | "s" | "e" | "w", number, number])[];
  slab?: number;
  topMat?: Mat;
  mat?: Mat;
  /** Leg spacing (m). */
  span?: number;
  /** Base height. */
  y?: number;
  /** The edges with a lip (default all): leave out the ones a road runs across, the lip stands 6 cm over it. */
  lips?: ("n" | "s" | "e" | "w")[];
  /** Edges against a wall: their legs are drawn but don't collide (no slot between leg and wall to snag a car). */
  against?: ("n" | "s" | "e" | "w")[];
}

/** A deck of w x d with its top at h, centred on (x, z). */
export function deck(x: number, z: number, w: number, d: number, h: number, o: DeckOpts = {}): Prim[] {
  const legs = o.legs ?? h >= 4.5;
  const slab = Math.min(o.slab ?? 1.2, h);
  const out: Prim[] = [];
  const topMat = o.topMat ?? Mat.Deck;
  if (legs) {
    out.push({ t: "box", p: [0, h - slab / 2, 0], s: [w, slab, d], topMat, mat: o.mat ?? Mat.Struct, skin: "slab" });
    const span = o.span ?? 14;
    const nx = Math.max(1, Math.round((w - 3) / span)),
      nz = Math.max(1, Math.round((d - 3) / span));
    const lh = h - slab;
    for (let i = 0; i <= nx; i++)
      for (let k = 0; k <= nz; k++) {
        if (i > 0 && i < nx && k > 0 && k < nz) continue;
        const lx = -w / 2 + 1.5 + ((w - 3) * i) / nx,
          lz = -d / 2 + 1.5 + ((d - 3) * k) / nz;
        const ag = o.against ?? [];
        const walled =
          (i === 0 && ag.includes("w")) ||
          (i === nx && ag.includes("e")) ||
          (k === 0 && ag.includes("s")) ||
          (k === nz && ag.includes("n"));
        out.push({
          t: "box",
          p: [lx, lh / 2, lz],
          s: [1, lh, 1],
          mat: Mat.Struct,
          skin: "leg",
          ...(walled ? { deco: true } : {}),
        });
        // plinth and capital
        out.push({
          t: "poly",
          p: [lx, 0, lz],
          pts: sq(1.5),
          h: 0.5,
          bevel: 0.2,
          skin: "foot",
          mat: Mat.Trim,
          deco: true,
        });
        out.push({
          t: "poly",
          p: [lx, lh - 0.7, lz],
          pts: sq(1),
          h: 0.7,
          inset: -0.35,
          skin: "leg",
          mat: Mat.Struct,
          deco: true,
        });
      }
    // beams under the slab along the long edges
    out.push(
      {
        t: "box",
        p: [0, h - slab - 0.3, -d / 2 + 1.5],
        s: [w - 2, 0.6, 0.7],
        mat: Mat.Struct,
        deco: true,
        skin: "beam",
      },
      {
        t: "box",
        p: [0, h - slab - 0.3, d / 2 - 1.5],
        s: [w - 2, 0.6, 0.7],
        mat: Mat.Struct,
        deco: true,
        skin: "beam",
      },
    );
  } else {
    out.push({ t: "box", p: [0, h / 2, 0], s: [w, h, d], topMat, mat: o.mat ?? Mat.Struct, skin: "block" });
    // plinth band at the foot (collision: it's what you hit)
    out.push({
      t: "poly",
      p: [0, 0, 0],
      pts: rect(w + 0.6, d + 0.6),
      h: 0.6,
      bevel: 0.25,
      mat: Mat.Trim,
      skin: "foot",
    });
  }
  // a fascia lip round the slab top
  const ring = inward([
    [-w / 2, h, -d / 2],
    [w / 2, h, -d / 2],
    [w / 2, h, d / 2],
    [-w / 2, h, d / 2],
  ]);
  const lip = (path: P3[], closed: boolean): Prim => ({
    t: "sweep",
    path,
    prof: [
      [0.02, 0.06],
      [-0.12, 0.06],
      [-0.12, -0.45],
      [0, -0.5],
    ],
    closed,
    shut: false,
    skin: "fascia",
    mat: Mat.Trim,
    deco: true,
  });
  if (!o.lips) out.push(lip(ring, true));
  else
    ring.forEach((p, i) => {
      const q = ring[(i + 1) % 4];
      const side = p[0] === q[0] ? (p[0] > 0 ? "e" : "w") : p[2] > 0 ? "n" : "s";
      if (o.lips!.includes(side)) out.push(lip([p, q], false));
    });
  for (const r of o.rails ?? []) {
    const [side, f0, f1] = typeof r === "string" ? [r, 0, 1] : r;
    const c: Record<string, [P2, P2]> = {
      n: [
        [-w / 2 + 0.3, d / 2 - 0.3],
        [w / 2 - 0.3, d / 2 - 0.3],
      ],
      s: [
        [-w / 2 + 0.3, -d / 2 + 0.3],
        [w / 2 - 0.3, -d / 2 + 0.3],
      ],
      e: [
        [w / 2 - 0.3, -d / 2 + 0.3],
        [w / 2 - 0.3, d / 2 - 0.3],
      ],
      w: [
        [-w / 2 + 0.3, -d / 2 + 0.3],
        [-w / 2 + 0.3, d / 2 - 0.3],
      ],
    };
    const [a, b] = c[side];
    const lerp = (t: number): P2 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    out.push(...railing([lerp(f0), lerp(f1)], h));
  }
  return xf(out, x, o.y ?? 0, z, o.yaw ?? 0);
}

export const sq = (s: number): P2[] => rect(s, s);
export const rect = (w: number, d: number): P2[] => [
  [-w / 2, -d / 2],
  [w / 2, -d / 2],
  [w / 2, d / 2],
  [-w / 2, d / 2],
];
/** Regular n-gon footprint of radius r. */
export const ngon = (n: number, r: number, off = 0): P2[] =>
  Array.from({ length: n }, (_, i) => {
    const a = ((i + off) / n) * Math.PI * 2;
    return [dm.cos(a) * r, dm.sin(a) * r] as P2;
  });

// ── misc structure ──

/** A column: plinth, shaft and capital (all collide). */
export function column(x: number, z: number, r: number, h: number, o: { y?: number; seg?: number } = {}): Prim[] {
  const y = o.y ?? 0;
  const out: Prim[] = [
    { t: "cyl", p: [x, y, z], r, h, seg: o.seg ?? 12, mat: Mat.Struct, topMat: Mat.Struct },
    {
      t: "lathe",
      p: [x, y, z],
      prof: [
        [r * 1.45, 0],
        [r * 1.45, 0.4],
        [r * 1.25, 0.6],
        [r, 0.9],
      ],
      seg: 12,
      mat: Mat.Trim,
      deco: true,
    },
    {
      t: "lathe",
      p: [x, y, z],
      prof: [
        [r, h - 1],
        [r * 1.3, h - 0.4],
        [r * 1.4, h - 0.4],
        [r * 1.4, h],
        [0, h],
      ],
      seg: 12,
      mat: Mat.Trim,
      deco: true,
    },
  ];
  // the plinth and the capital collide as drawn
  return named("column", [...out, solidCopy(out[1]), solidCopy(out[2])]);
}

/** A plain wall (cover) with a plinth and a coping: collision box, deco trims. */
export function wall(x: number, z: number, len: number, yaw = 0, h = 4, mat = Mat.Wall, th = 2): Prim[] {
  const out: Prim[] = [
    { t: "box", p: [0, h / 2, 0], s: [len, h, th], mat },
    { t: "poly", p: [0, 0, 0], pts: rect(len + 0.5, th + 0.5), h: 0.5, bevel: 0.2, mat: Mat.Trim },
    { t: "poly", p: [0, h, 0], pts: rect(len + 0.4, th + 0.4), h: 0.35, bevel: 0.15, mat: Mat.Trim, deco: true },
  ];
  return xf(out, x, 0, z, yaw);
}

/** A boost-pad apron (deco): a steel frame round a pad of w x len centred at (x, z), at height y. */
export function padFrame(x: number, z: number, yaw: number, w: number, len: number, y = 0): Prim[] {
  return xf(
    [
      {
        t: "sweep",
        path: inward([
          [-w / 2, 0, -len / 2],
          [w / 2, 0, -len / 2],
          [w / 2, 0, len / 2],
          [-w / 2, 0, len / 2],
        ]),
        prof: [
          [0.05, 0],
          [0, 0.06],
          [-0.35, 0],
        ],
        closed: true,
        skin: "padframe",
        mat: Mat.Trim,
        deco: true,
      },
    ],
    x,
    y,
    z,
    yaw,
  );
}

/** A sunken pool / channel bottom (icy). */
export const poolBottom = (x: number, z: number, w: number, d: number, depth: number): Prim => ({
  t: "box",
  p: [x, -depth - 1, z],
  s: [w, 2, d],
  surf: Surface.Ice,
  mat: Mat.Ice,
});

export const P = (x: number, y: number, z: number): P3 => [x, y, z];

/** Floor with a rectangular hole (x0..x1, z0..z1) in a w x d slab centred on 0. */
export function floorHole(w: number, d: number, x0: number, x1: number, z0: number, z1: number, mat?: Mat): Prim[] {
  const hw = w / 2,
    hd = d / 2;
  return [
    floor(w, z0 + hd, 0, (-hd + z0) / 2, 0, mat),
    floor(w, hd - z1, 0, (z1 + hd) / 2, 0, mat),
    floor(x0 + hw, z1 - z0, (-hw + x0) / 2, (z0 + z1) / 2, 0, mat),
    floor(hw - x1, z1 - z0, (x1 + hw) / 2, (z0 + z1) / 2, 0, mat),
  ];
}

/**
 * A sunken pool in a floor hole x0..x1 / z0..z1, depth deep: the bottom (surf, mat), ease ramps in and out at the
 * x ends (len long), the long sides vertical with a coping (deco) round the rim.
 */
export function pool(
  x0: number,
  x1: number,
  z0: number,
  z1: number,
  deep: number,
  len: number,
  o: { surf?: Surface; mat?: Mat; rampMat?: Mat } = {},
): Prim[] {
  const cx = (x0 + x1) / 2,
    cz = (z0 + z1) / 2,
    w = z1 - z0;
  const out: Prim[] = [
    {
      t: "box",
      p: [cx, -deep - 1, cz],
      s: [x1 - x0, 2, w],
      surf: o.surf ?? Surface.Ice,
      mat: o.mat ?? Mat.Glow,
    },
    // each rises toward its own end of the pool (yaw 90 rises toward +x)
    ...ramp(x0 + len / 2, cz, -90, w, len, deep, { y: -deep, topMat: o.rampMat ?? Mat.Trim }).filter(
      (p) => p.t === "ramp",
    ),
    ...ramp(x1 - len / 2, cz, 90, w, len, deep, { y: -deep, topMat: o.rampMat ?? Mat.Trim }).filter(
      (p) => p.t === "ramp",
    ),
  ];
  for (const z of [z0, z1])
    out.push({
      t: "sweep",
      path: [
        [x0 + len, 0, z],
        [x1 - len, 0, z],
      ],
      prof: rectProf(0.6, -0.02, 0.1, z === z0 ? -0.3 : 0.3),
      shut: true,
      mat: Mat.Trim,
      deco: true,
    });
  return out;
}

/** The boost ramp's size: one car wide (the widest car is 2.25 m) and 1.5 car lengths up a 30 degree slope. */
export const BOOST_RAMP = { w: 2.8, len: 6.9, angle: 30, skirt: 0.8, bow: 2.3, apron: 3, launch: 24 };
export interface BoostRampOpts {
  y?: number;
  /** m/s it launches a crawling car at; the approach adds boost.ramp.carry of its speed on top, and a car that is
   * faster still keeps its own. Default 24. */
  launch?: number;
  /** Slope length (m). */
  len?: number;
  angle?: number;
  /** Frame colour (the arena's accent). */
  tint?: string;
}

/**
 * A small boost ramp: (x, z) is the centre of the wedge's footprint, rising along yaw.
 * Collision is what is drawn: the wedge (its top the strip, surf Launch), skirts that flare 0.8 m to the back (walls:
 * a car that clips one slides along it) and a raked bow behind the lip (a car that meets it from behind is turned
 * aside). A 3 m strip on the floor leads in. Deco: side rails, a lip plate, hazard blocks along the skirts' feet,
 * lit chevron strips on the floor beside them.
 */
export function boostRamp(x: number, z: number, yaw: number, o: BoostRampOpts = {}): Prim[] {
  const B = BOOST_RAMP;
  const w = B.w,
    L = o.len ?? B.len,
    ang = (o.angle ?? B.angle) * RAD,
    launch = o.launch ?? B.launch;
  const d = L * dm.cos(ang),
    h = L * dm.sin(ang),
    k = h / (B.len * dm.sin(B.angle * RAD));
  const hw = w / 2,
    c = B.skirt * k,
    bow = B.bow * k;
  const z0 = -d / 2,
    z1 = d / 2;
  const A0: P3 = [-hw, 0, z0],
    A1: P3 = [hw, 0, z0],
    B0: P3 = [-hw, h, z1],
    B1: P3 = [hw, h, z1],
    C0: P3 = [-hw - c, 0, z1],
    C1: P3 = [hw + c, 0, z1],
    Pb: P3 = [0, 0, z1 + bow],
    // (the cap behind the lip is steeper than 60 degrees: a wall, so the rear wheels can't ride it)
    Pt: P3 = [0, h * 0.42, z1 + bow * 0.45];
  const tint = o.tint ?? "#ffb020";
  const out: Prim[] = [
    // the strip on the floor before the foot
    {
      t: "box",
      p: [0, 0.03, z0 - B.apron / 2],
      s: [w, 0.06, B.apron],
      surf: Surface.Launch,
      launch,
      mat: Mat.Boost,
    },
    {
      t: "hull",
      p: [0, 0, 0],
      faces: [
        [A0, A1, B1, B0],
        [A1, C1, B1],
        [A0, B0, C0],
        [B1, C1, Pb],
        [B1, Pb, Pt],
        [B0, Pb, C0],
        [B0, Pt, Pb],
        [B0, B1, Pt],
        [A0, A1, C1, Pb, C0],
      ],
      surf: Surface.Launch,
      launch,
      mat: Mat.Metal,
      topMat: Mat.Boost,
      tint: "#6a6e78",
    },
    // lip plate
    { t: "box", p: [0, h - 0.05, z1 + 0.03], s: [w + 0.3, 0.22, 0.16], mat: Mat.Trim, tint, deco: true },
  ];
  const glow: Prim[] = [];
  for (const sx of [-1, 1]) {
    // side rail along the strip's edge
    out.push({
      t: "sweep",
      path: [
        [sx * hw, 0, z0],
        [sx * hw, h, z1],
      ],
      prof: rectProf(0.16, -0.12, 0.1, -sx * 0.08),
      shut: true,
      mat: Mat.Trim,
      tint,
      deco: true,
    });
    // hazard blocks along the skirt's foot, a lit strip on the floor outside them
    const n = Math.max(4, Math.round(d / 0.75));
    for (let i = 0; i < n; i++) {
      const u = (i + 0.5) / n;
      out.push({
        t: "box",
        p: [sx * (hw + c * u + 0.06), 0.09, z0 + d * u],
        s: [0.16, 0.18, d / n],
        yaw: sx * dm.atan2(c, d) * (180 / Math.PI),
        mat: Mat.Trim,
        tint: i % 2 ? "#17181c" : "#ffc81e",
        deco: true,
      });
    }
    glow.push({
      t: "box",
      p: [sx * (hw + c / 2 + 0.5), 0.02, 0],
      s: [0.45, 0.04, d],
      yaw: sx * dm.atan2(c, d) * (180 / Math.PI),
      mat: Mat.Boost,
      deco: true,
    });
  }
  // (the lit strips on the floor are paint, not part of the piece: tools/hitbox.ts)
  return [
    ...named("boost ramp", xf(out, x, o.y ?? 0, z, yaw)),
    ...xf([...glow, ...padFrame(0, z0 - B.apron / 2, 0, w, B.apron, 0.06)], x, o.y ?? 0, z, yaw),
  ];
}

/** A boost piece of an arena, read back from its prims: a flat arrow strip or a boost ramp (the wedge). */
export interface BoostPiece {
  kind: "pad" | "ramp";
  /** Centre of the strip / of the wedge's footprint, at its foot height. */
  p: P3;
  yaw: number;
  w: number;
  /** Length along the arrows (the wedge's run). */
  d: number;
  /** Ramps: the lip's height over the foot and the launch speed. */
  h: number;
  launch: number;
}
export function boostPieces(prims: Prim[]): BoostPiece[] {
  const out: BoostPiece[] = [];
  for (const p of prims) {
    if (p.t === "box" && p.surf === Surface.Pad)
      out.push({
        kind: "pad",
        p: [p.p[0], p.p[1] - p.s[1] / 2, p.p[2]],
        yaw: p.yaw ?? 0,
        w: p.s[0],
        d: p.s[2],
        h: 0,
        launch: 0,
      });
    if (p.t === "hull" && p.surf === Surface.Launch) {
      const [a0, a1, b1] = p.faces[0];
      out.push({
        kind: "ramp",
        p: [p.p[0], p.p[1], p.p[2]],
        yaw: p.yaw ?? 0,
        w: a1[0] - a0[0],
        d: b1[2] - a1[2],
        h: b1[1],
        launch: p.launch ?? 0,
      });
    }
  }
  return out;
}
