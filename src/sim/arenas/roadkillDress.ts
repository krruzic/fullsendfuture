// Road Kill's dressing that is baked with the arena (deco: drawn and lit, no collision; docs/handoff/polish-roadkill.md).
// The collision of every piece is the old one, prim for prim: only what is drawn over it changed.
//   wrecks      HIRISE's generated saloon / SUV (re-packed into Road Kill's atlas, models/roadkill.ts) over
//               crashedCar()'s collision hulls
//   tanker      the generated tanker (tools/rkprops.ts) over tankerTruck()'s collision
//   pump island the generated island (tools/rkprops.ts) over the gas station's two pump blocks
//   canopy      square steel shoes and heads on the canopy's columns, recessed light panels in its soffit
//   fittings    a lamp body for every baked lamp that has something to hang from: bulkheads under the viaduct and
//               the flyover, wall packs on the perimeter wall and the warehouse fronts (data/lights.json)
import * as dm from "../dmath.ts";
import { Mat, type MeshModel, type Prim } from "../arena.ts";
import LIGHTS from "../../../data/lights.json" with { type: "json" };
import { column, named } from "./kit.ts";
import { crashedCar, rolledCar, tankerTruck } from "./props.ts";
import { PUMP, SEDAN, TANKER, VAN } from "./models/roadkill.ts";

type P2 = [number, number];
const rect = (w: number, d: number): P2[] => [
  [-w / 2, -d / 2],
  [w / 2, -d / 2],
  [w / 2, d / 2],
  [-w / 2, d / 2],
];
const mesh = (model: MeshModel, p: [number, number, number], o: Partial<Prim> = {}): Prim =>
  ({ t: "mesh", p, model, part: "draw", deco: true, mat: Mat.Prop, ...o }) as Prim;

/** A wreck: a burnt-out shell when it lies on its side (90) or roof (180) and for every third upright one, else an
 * abandoned saloon / SUV (HIRISE's generated cars); each collides as its own hulls. */
export function wreck(tint: string, roll = 0, suv = false, k = 0): Prim[] {
  if (roll || k % 3 === 0) return crashedCar(k, roll);
  return named("crashed car", rolledCar(suv ? VAN : SEDAN, suv ? 1.7 : 1.42, 0, tint));
}

/** The generated tanker over tankerTruck()'s collision (along z, the cab at +z). */
export function tanker(): Prim[] {
  return named("tanker truck", [...tankerTruck().filter((p) => p.ghost), mesh(TANKER, [0, 0, 0])]);
}

/** The pump island over a pump block's collision (1.2 x 3 m, 1.8 tall, long along z). */
export function pumpIsland(x: number, z: number): Prim[] {
  return named("pump island", [
    { t: "poly", p: [x, 0, z], pts: rect(1.2, 3), h: 1.8, bevel: 0.1, ghost: true },
    mesh(PUMP, [x, 0, z]),
  ]);
}

/** A canopy column: kit column()'s collision and shaft, with a square steel shoe and head for its classical
 * plinth and capital. */
export function canopyColumn(x: number, z: number, r: number, h: number): Prim[] {
  const out = column(x, z, r, h).filter((p) => !(p.deco && p.t === "lathe"));
  out.push(
    { t: "poly", p: [x, 0, z], pts: rect(r * 3.0, r * 3.0), h: 0.9, bevel: 0.14, mat: Mat.Rail, deco: true },
    { t: "box", p: [x, h - 0.26, z], s: [r * 2.9, 0.5, r * 2.9], mat: Mat.Rail, deco: true },
  );
  return named("column", out);
}

/** Recessed light panels in a canopy's soffit (its underside at y), nx x nz of them over w x d. */
export function soffitLights(x: number, y: number, z: number, w: number, d: number, nx = 3, nz = 2): Prim[] {
  const out: Prim[] = [];
  for (let i = 0; i < nx; i++)
    for (let k = 0; k < nz; k++) {
      const px = x + ((i + 0.5) / nx - 0.5) * w,
        pz = z + ((k + 0.5) / nz - 0.5) * d;
      out.push(
        { t: "box", p: [px, y - 0.05, pz], s: [5.4, 0.1, 1.7], mat: Mat.Rail, deco: true },
        { t: "box", p: [px, y - 0.11, pz], s: [5.0, 0.04, 1.3], mat: Mat.Glow, deco: true },
      );
    }
  return out;
}

/** A roof water tank (deco) on a block's roof at height h: a riveted steel drum with hoops and a conical cap on a braced
 * steel stand, a feed pipe down to the roof (the kit's was one bare lathe in the tyre material: it drew black). */
export function roofTank(x: number, h: number, z: number, r = 2.1, tint = "#a8a096"): Prim[] {
  const out: Prim[] = [];
  const leg = r * 0.66,
    stand = 2.6,
    RUST = "#6a4e40";
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) {
      out.push({
        t: "box",
        p: [x + sx * leg, h + stand / 2, z + sz * leg],
        s: [0.2, stand, 0.2],
        mat: Mat.Rail,
        deco: true,
      });
      out.push({ t: "box", p: [x + sx * leg, h + 0.04, z + sz * leg], s: [0.5, 0.08, 0.5], mat: Mat.Rail, deco: true });
    }
  for (const y of [0.9, stand - 0.1])
    for (const s of [-1, 1]) {
      out.push({ t: "box", p: [x, h + y, z + s * leg], s: [leg * 2, 0.12, 0.12], mat: Mat.Rail, deco: true });
      out.push({ t: "box", p: [x + s * leg, h + y, z], s: [0.12, 0.12, leg * 2], mat: Mat.Rail, deco: true });
    }
  const ang = dm.atan2(stand - 1.0, leg * 2) / (Math.PI / 180);
  const diag = dm.hypot(stand - 1.0, leg * 2);
  for (const s of [-1, 1]) {
    out.push({
      t: "box",
      p: [x, h + stand / 2 + 0.4, z + s * leg],
      s: [diag, 0.07, 0.07],
      tilt: [0, s * ang],
      mat: Mat.Rail,
      deco: true,
    });
    out.push({
      t: "box",
      p: [x + s * leg, h + stand / 2 + 0.4, z],
      s: [0.07, 0.07, diag],
      tilt: [s * ang, 0],
      mat: Mat.Rail,
      deco: true,
    });
  }
  out.push({ t: "cyl", p: [x, h + stand, z], r: r + 0.18, h: 0.16, seg: 16, mat: Mat.Rail, deco: true });
  out.push({
    t: "lathe",
    p: [x, h + stand + 0.16, z],
    prof: [
      [0, 0],
      [r, 0],
      [r, 3.3],
    ],
    seg: 16,
    mat: Mat.Prop,
    tint,
    deco: true,
  });
  for (const y of [0.5, 1.65, 2.8])
    out.push({
      t: "cyl",
      p: [x, h + stand + 0.16 + y, z],
      r: r + 0.05,
      h: 0.1,
      seg: 16,
      mat: Mat.Rail,
      tint: RUST,
      deco: true,
    });
  out.push({
    t: "lathe",
    p: [x, h + stand + 3.46, z],
    prof: [
      [r + 0.2, 0],
      [r + 0.2, 0.08],
      [0.25, 1.25],
      [0, 1.3],
    ],
    seg: 16,
    mat: Mat.Rail,
    tint: RUST,
    deco: true,
  });
  out.push({ t: "cyl", p: [x + r * 0.5, h, z + r * 0.3], r: 0.09, h: stand + 0.1, seg: 6, mat: Mat.Rail, deco: true });
  return named("roof tank", out);
}

/** A bulkhead lamp under a soffit at y (its lens just under p). */
function bulkhead(x: number, y: number, z: number, alongX: boolean, tint?: string): Prim[] {
  const s = (a: number, b: number): [number, number, number] => (alongX ? [a, 0, b] : [b, 0, a]);
  const [hw, , hd] = s(1.5, 0.5),
    [lw, , ld] = s(1.2, 0.3);
  return [
    { t: "box", p: [x, y - 0.09, z], s: [hw, 0.18, hd], mat: Mat.Rail, deco: true },
    { t: "box", p: [x, y - 0.2, z], s: [lw, 0.05, ld], mat: Mat.Glow, tint, deco: true },
  ];
}

/** A wall pack: a lamp housing flush on the wall point w at height y, facing out along (nx, nz), its lens below. */
function wallPack(w: P2, y: number, nx: number, nz: number, tint?: string): Prim[] {
  const ax = Math.abs(nx) > 0.5;
  const sz = (out: number, across: number, h: number): [number, number, number] =>
    ax ? [out, h, across] : [across, h, out];
  const at = (o: number, dy: number): [number, number, number] => [w[0] + nx * o, y + dy, w[1] + nz * o];
  return [
    { t: "box", p: at(0.04, 0.2), s: sz(0.08, 1.3, 0.8), mat: Mat.Rail, deco: true },
    {
      t: "box",
      p: at(0.24, 0.3),
      s: sz(0.4, 1.0, 0.34),
      tilt: ax ? [0, nx > 0 ? 14 : -14] : [nz > 0 ? -14 : 14, 0],
      mat: Mat.Rail,
      deco: true,
    },
    { t: "box", p: at(0.26, 0.1), s: sz(0.34, 0.8, 0.06), mat: Mat.Glow, tint, deco: true },
  ];
}

/**
 * Lamp bodies for the baked lamps (data/lights.json roadkill.lamps): under the viaduct (soffit 6.8) and the flyover
 * (12.8) a bulkhead; within 4 m of the perimeter wall (half size H) or of a block's face (blocks: x, z, w, d, h),
 * a wall pack on it. Lamps in the open (the lots' fill) get none.
 */
export function lampFittings(H: number, blocks: [number, number, number, number, number][]): Prim[] {
  const out: Prim[] = [];
  const lamps = (LIGHTS as unknown as { roadkill: { lamps: { p: [number, number, number]; color: string }[] } })
    .roadkill.lamps;
  for (const { p, color } of lamps) {
    const [x, y, z] = p;
    if (Math.abs(z) < 9 && Math.abs(y - 6.6) < 0.01) {
      out.push(...bulkhead(x, 6.8, z, true, color));
      continue;
    }
    if (Math.abs(x) < 8 && y > 12 && y < 12.7) {
      out.push(...bulkhead(x, 12.8, z, false, color));
      continue;
    }
    let best: { d: number; w: P2 } | null = null;
    const tryW = (d: number, w: P2) => {
      if (d > 0.3 && d < 4 && (!best || d < best.d)) best = { d, w };
    };
    tryW(H - x, [H, z]);
    tryW(H + x, [-H, z]);
    tryW(H - z, [x, H]);
    tryW(H + z, [x, -H]);
    for (const [bx, bz, w, d, h] of blocks) {
      if (y > h - 0.8) continue;
      const x0 = bx - w / 2,
        x1 = bx + w / 2,
        z0 = bz - d / 2,
        z1 = bz + d / 2;
      if (z > z0 + 0.5 && z < z1 - 0.5) {
        tryW(x0 - x, [x0, z]);
        tryW(x - x1, [x1, z]);
      }
      if (x > x0 + 0.5 && x < x1 - 0.5) {
        tryW(z0 - z, [x, z0]);
        tryW(z - z1, [x, z1]);
      }
    }
    if (best) {
      const w = (best as { d: number; w: P2 }).w;
      const l = dm.hypot(x - w[0], z - w[1]);
      out.push(...wallPack(w, y, (x - w[0]) / l, (z - w[1]) / l, color));
    }
  }
  return named("lamp fitting", out);
}
