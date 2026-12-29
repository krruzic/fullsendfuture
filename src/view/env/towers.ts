// The backdrop's buildings: what a facade (facadeTex.ts) stands on and ends in. A building has a ground floor, a shaft of
// whole storeys, ledges, corner piers, and a top that suits its kind: stone towers step back to a crown or carry a
// copper roof on a base storey of its own, glass and concrete ones end in a louvred plant floor and a parapet, brick
// ones in a cornice and a felt roof with huts and tanks. No bare cones on boxes: a pointed roof is only ever put on a
// slender top storey, with its eaves, ribs, lantern and mast.
import { mul, type Builder, type Lamp, type Spark, type V3 } from "./kit.ts";
import { as } from "./envTex.ts";
import { Surf } from "./surfaces.ts";
import {
  bayW,
  crown,
  crownH,
  ground,
  groundH,
  storeyH,
  wall,
  type Crown,
  type Ground,
  type Wall,
} from "./facadeTex.ts";

/** Per wall: its ground floor, its crown, and the colour of its ledges, piers and copings (as they are in the sheet). */
const KIND: Record<Wall, { ground: Ground; crown: Crown; trim: V3; stone?: boolean; brick?: boolean }> = {
  curtain: { ground: "lobby", crown: "louvre", trim: [0.42, 0.45, 0.47] },
  bronze: { ground: "lobby", crown: "louvre", trim: [0.06, 0.052, 0.045] },
  ribbon: { ground: "arcade", crown: "louvre", trim: [0.5, 0.46, 0.39] },
  eggcrate: { ground: "arcade", crown: "parapet", trim: [0.45, 0.42, 0.37] },
  deco: { ground: "stone", crown: "finial", trim: [0.52, 0.44, 0.33], stone: true },
  granite: { ground: "lobby", crown: "parapet", trim: [0.4, 0.32, 0.29] },
  sash: { ground: "stone", crown: "cornice", trim: [0.46, 0.41, 0.33], brick: true },
  terracotta: { ground: "stone", crown: "finial", trim: [0.6, 0.53, 0.42], stone: true },
  loft: { ground: "service", crown: "cornice", trim: [0.3, 0.26, 0.22], brick: true },
  balcony: { ground: "arcade", crown: "parapet", trim: [0.55, 0.55, 0.54] },
  cassette: { ground: "lobby", crown: "louvre", trim: [0.1, 0.11, 0.12] },
  council: { ground: "arcade", crown: "parapet", trim: [0.5, 0.49, 0.45], brick: true },
};
/** Paint and weather: a building is never exactly its sheet. */
const TINTS: V3[] = [
  [0.98, 0.98, 0.98],
  [0.86, 0.9, 0.97],
  [0.98, 0.91, 0.82],
  [0.8, 0.81, 0.85],
  [0.92, 0.95, 0.9],
  [0.78, 0.74, 0.7],
];
export const TALL: Wall[] = ["curtain", "deco", "ribbon", "granite", "bronze", "terracotta", "eggcrate", "cassette"];
export const LOW: Wall[] = ["sash", "loft", "council", "terracotta", "sash", "balcony"];

const COPPER = as("zinc", [0.17, 0.3, 0.25]),
  SLATE = as("zinc", [0.1, 0.11, 0.135]),
  LEAD = as("zinc", [0.2, 0.21, 0.23]);
const FELT = as("membrane", [0.13, 0.13, 0.128]);
const STEEL = as("steel", [0.09, 0.095, 0.105]);

export interface Top {
  /** Where things can stand: the roof's height and size. */
  y: number;
  w: number;
  d: number;
  /** Whether it is a flat one (signs, tanks). */
  flat: boolean;
}
export interface Spec {
  x: number;
  z: number;
  w: number;
  d: number;
  /** The shaft starts here (a ground floor of its own is put under it when `ground`). */
  y0: number;
  top: number;
  yaw?: number;
  seed: number;
  wall: Wall;
  ground?: boolean;
  /** 2 = near (piers, finials, ribs, huts), 1 = middle, 0 = a box and its bands. */
  detail: 0 | 1 | 2;
  lights?: Spark[];
  lamps?: Lamp[];
  mast?: boolean;
  /** Keep the top flat (a sign goes on it). */
  flat?: boolean;
}

/** A seeded stream for one building: the kit's rng starts almost where its seed does, so neighbours came out alike. */
export function dice(seed: number): () => number {
  let s = (Math.imul(seed + 1, 0x9e3779b1) >>> 1) % 2147483647 || 1;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

/** One building from its ground floor to its roof; returns the roof. */
export function raise(b: Builder, o: Spec, Q: () => number): Top {
  const K = KIND[o.wall],
    yaw = o.yaw ?? 0;
  const tint = TINTS[Math.floor(Q() * TINTS.length)];
  const trim: V3 = [K.trim[0] * tint[0], K.trim[1] * tint[1], K.trim[2] * tint[2]];
  const near = o.detail > 1;
  const sub = near ? 24 : 60;
  const c = Math.cos(yaw),
    s = Math.sin(yaw);
  const at = (u: number, v: number): [number, number] => [o.x + u * c + v * s, o.z - u * s + v * c];
  const slab = (y: number, h: number, w: number, d: number, col = trim, faces = "xXzZYy") =>
    b.box(o.x, y, o.z, w, h, d, yaw, col, { faces, sub: 60 });
  let y = o.y0;
  let { w, d } = o;
  if (o.ground) {
    const gh = Math.min(groundH(K.ground), (o.top - y) * 0.4);
    b.box(o.x, y, o.z, w + 0.5, gh, d + 0.5, yaw, tint, { fac: [ground(K.ground), o.seed], faces: "xXzZ", sub });
    y += gh;
    slab(y - 0.05, 0.45, w + 1.1, d + 1.1);
  }
  const roof = (rw: number, rd: number, ry: number, col: V3 = FELT) =>
    b.box(o.x, ry - 0.3, o.z, rw, 0.3, rd, yaw, col, { faces: "Y", sub: 40 });
  /** The walls between two heights, with corner piers and a ledge every few storeys where they can be made out. */
  const shaft = (ya: number, yb: number, sw: number, sd: number, k: number) => {
    b.box(o.x, ya, o.z, sw, yb - ya, sd, yaw, tint, { fac: [wall(o.wall), o.seed + k], faces: "xXzZ", sub });
    if (o.detail < 1) return;
    const pier = K.stone ? 1.5 : 1.1;
    for (const [u, v] of [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ]) {
      const [px, pz] = at((u * (sw - pier * 0.6)) / 2, (v * (sd - pier * 0.6)) / 2);
      b.box(px, ya, pz, pier, yb - ya + 0.3, pier, yaw, trim, { faces: "xXzZY", sub: 60 });
    }
    const st = storeyH(o.wall),
      n = Math.max(1, Math.round((yb - ya) / st)),
      real = (yb - ya) / n;
    const every = K.stone ? 9 : K.brick ? 5 : 12;
    for (let i = every; i < n - 2; i += every) slab(ya + i * real - 0.2, 0.42, sw + 0.55, sd + 0.55);
    // stone towers: the piers between the bays carried past the glass, so the shaft has relief against the sun
    if (near && K.stone && yb - ya > 12) {
      const bays = Math.max(1, Math.round(sw / bayW(o.wall))),
        baysD = Math.max(1, Math.round(sd / bayW(o.wall)));
      for (let i = 1; i < bays; i++)
        for (const v of [-1, 1]) {
          const [px, pz] = at(-sw / 2 + (sw * i) / bays, (v * (sd + 0.25)) / 2);
          b.box(px, ya, pz, 0.7, yb - ya, 0.45, yaw, trim, { faces: "xXzZY", sub: 60 });
        }
      for (let i = 1; i < baysD; i++)
        for (const u of [-1, 1]) {
          const [px, pz] = at((u * (sw + 0.25)) / 2, -sd / 2 + (sd * i) / baysD);
          b.box(px, ya, pz, 0.45, yb - ya, 0.7, yaw, trim, { faces: "xXzZY", sub: 60 });
        }
    }
  };
  /** The crown band of this kind of wall, its ledge under it and its coping. */
  const band = (ya: number, bw: number, bd: number, cr: Crown = K.crown, k = 9): number => {
    const h = crownH(cr);
    slab(ya - 0.15, 0.4, bw + 0.7, bd + 0.7);
    const inset = cr === "louvre" ? -1.2 : cr === "cornice" ? 0.5 : 0.3;
    b.box(o.x, ya, o.z, bw + inset, h, bd + inset, yaw, tint, { fac: [crown(cr), o.seed + k], faces: "xXzZ", sub });
    const over = cr === "cornice" ? 1.5 : 0.35;
    slab(ya + h - 0.05, cr === "cornice" ? 0.5 : 0.3, bw + inset + over, bd + inset + over);
    if (cr === "finial" && near)
      // the piers end above the coping
      for (let i = 0; i <= 4; i++)
        for (const e of [-1, 1])
          for (const [u, v] of [
            [-0.5 + i / 4, e / 2],
            [e / 2, -0.5 + i / 4],
          ]) {
            const [px, pz] = at(u * (bw + 0.2), v * (bd + 0.2));
            b.box(px, ya + h * 0.4, pz, 1.1, h * 0.6 + 1.3, 1.1, yaw, trim, { sub: 60 });
            b.box(px, ya + h + 1.3, pz, 0.6, 0.7, 0.6, yaw, trim, { sub: 60 });
          }
    return ya + h + (cr === "cornice" ? 0.6 : 0.4);
  };
  const rim = (ry: number, rw: number, rd: number): void => {
    if (!near) return;
    for (const e of [-1, 1]) {
      const [px, pz] = at(0, e * (rd / 2 - 0.2)),
        [qx, qz] = at(e * (rw / 2 - 0.2), 0);
      b.box(px, ry - 0.1, pz, rw, 1, 0.4, yaw, trim, { sub: 60 });
      b.box(qx, ry - 0.1, qz, 0.4, 1, rd - 0.8, yaw, trim, { sub: 60 });
    }
  };
  /** What stands on a flat roof: a plant room behind louvres, a stair hut, units on plinths, a mast. */
  const plant = (ry: number, rw: number, rd: number): void => {
    roof(rw, rd, ry);
    rim(ry, rw, rd);
    if (o.detail < 1) return;
    const m = Math.min(rw, rd);
    if (m > 12) {
      const pw = rw * (0.34 + 0.2 * Q()),
        pd = rd * (0.34 + 0.2 * Q()),
        ph = 2.8 + Q() * 1.6;
      const [px, pz] = at((Q() - 0.5) * (rw - pw - 5), (Q() - 0.5) * (rd - pd - 5));
      b.box(px, ry, pz, pw, ph, pd, yaw, tint, { fac: [crown("louvre"), o.seed + 5], faces: "xXzZ", sub: 60 });
      b.box(px, ry + ph, pz, pw + 0.5, 0.25, pd + 0.5, yaw, mul(FELT, 1.3), { sub: 60 });
      if (near)
        for (let i = 0; i < 3; i++) {
          const [ux, uz] = at((Q() - 0.5) * (rw - 6), (Q() - 0.5) * (rd - 6));
          b.box(ux, ry, uz, 2.4 + Q() * 1.6, 1.5 + Q() * 0.7, 1.9 + Q(), yaw, as("galv", [0.3, 0.31, 0.32]), {
            fac: [Surf.Louvre, o.seed + i],
            top: [0.16, 0.165, 0.17],
            sub: 60,
          });
        }
    }
  };
  const mast = (ry: number, h: number): void => {
    b.bar([o.x, ry, o.z], [o.x, ry + h * 0.6, o.z], 0.28, STEEL);
    b.bar([o.x, ry + h * 0.6, o.z], [o.x, ry + h, o.z], 0.12, STEEL);
    if (o.detail > 0)
      for (const k of [0.3, 0.45]) b.box(o.x, ry + h * k, o.z, 2.2, 0.12, 0.12, yaw + k * 5, STEEL, { sub: 60 });
    o.lights?.push({
      p0: [o.x, ry + h + 0.3, o.z],
      col: [4, 0.15, 0.05],
      size: 0.9,
      blink: 0.5,
      duty: 0.45,
      phase: Q(),
    });
  };
  /** Four slopes from an eaves rectangle up to a smaller one, in standing-seam metal, with rolls on the hips. */
  const slopes = (ya: number, yb: number, w0: number, d0: number, w1: number, d1: number, col: V3): void => {
    const P = (u: number, v: number, t: number): V3 => {
      const [px, pz] = at((u * (t ? w1 : w0)) / 2, (v * (t ? d1 : d0)) / 2);
      return [px, t ? yb : ya, pz];
    };
    const C: [number, number][] = [
      [-1, 1],
      [1, 1],
      [1, -1],
      [-1, -1],
    ];
    C.forEach(([u, v], i) => {
      const [u2, v2] = C[(i + 1) % 4];
      const mid = at((u + u2) / 2, (v + v2) / 2);
      b.quad(P(u, v, 0), P(u2, v2, 0), P(u2, v2, 1), P(u, v, 1), col, [mid[0] - o.x, 0.3, mid[1] - o.z], {
        sub: 60,
      });
      if (o.detail > 0) b.bar(P(u, v, 0), P(u, v, 1), 0.22, mul(col, 0.8));
    });
  };

  const H = o.top - y;
  const kq = Q();
  if (K.stone && H > 34 && !o.flat) {
    // stone: the shaft, one to three setbacks, then a crown
    const tiers = Math.min(3, 1 + Math.floor(H / 34));
    let yb = y + H * (0.56 + Q() * 0.14);
    shaft(y, yb, w, d, 0);
    slab(yb - 0.2, 0.7, w + 0.9, d + 0.9);
    roof(w, d, yb + 0.55);
    const rest = o.top - yb;
    for (let k = 0; k < tiers; k++) {
      const f = 0.78 - k * 0.04;
      w *= f;
      d *= f;
      const h = (rest / tiers) * (k === tiers - 1 ? 0.8 : 1);
      for (const e of [-1, 1]) {
        const [lx, lz] = at((e * (w + 4)) / 2, 0);
        o.lamps?.push({ p: [lx, yb + 1.5, lz], col: [2.2, 1.7, 1.05], r: 7 });
      }
      shaft(yb, yb + h, w, d, k + 1);
      yb += h;
      if (k < tiers - 1) {
        slab(yb - 0.2, 0.6, w + 0.8, d + 0.8);
        roof(w, d, yb + 0.4);
      }
    }
    yb = band(yb, w, d);
    roof(w, d, yb);
    const slim = Math.min(w, d);
    if (kq < 0.24 && slim < 19) {
      // a copper or slate roof: a base storey set in from the crown, eaves, steep slopes, a lantern, a mast
      const bw = w * 0.76,
        bd = d * 0.76,
        bh = 3.8;
      b.box(o.x, yb, o.z, bw, bh, bd, yaw, tint, { fac: [wall(o.wall), o.seed + 6], faces: "xXzZ", sub });
      slab(yb + bh, 0.55, bw + 1.3, bd + 1.3);
      const col = Q() < 0.6 ? COPPER : SLATE;
      const y1 = yb + bh + 0.55,
        rh = Math.min(bw, bd) * (0.75 + Q() * 0.35);
      slopes(y1, y1 + rh, bw + 0.5, bd + 0.5, bw * 0.2, bd * 0.2, col);
      const ly = y1 + rh;
      slab(ly - 0.1, 0.35, bw * 0.28, bd * 0.28);
      slab(ly + 0.25, 1.9, bw * 0.17, bd * 0.17, trim, "xXzZ");
      slab(ly + 2.1, 0.3, bw * 0.25, bd * 0.25);
      slopes(ly + 2.4, ly + 4.2, bw * 0.21, bd * 0.21, 0.4, 0.4, col);
      mast(ly + 4.1, 7 + Q() * 6);
      return { y: ly + 4, w: 0, d: 0, flat: false };
    }
    if (o.mast) mast(yb, 12 + Q() * 14);
    else if (o.detail > 0) plant(yb, w, d);
    return { y: yb, w, d, flat: true };
  }
  if (o.wall === "terracotta" && !o.flat && kq < 0.55 && Math.min(w, d) > 14) {
    // a mansard: a steep skirt of slate to a flat deck, dormers in it
    const mh = 5.2,
      yb = o.top - mh;
    shaft(y, yb, w, d, 0);
    slab(yb - 0.1, 0.7, w + 1.5, d + 1.5);
    slopes(yb + 0.6, yb + mh, w + 0.2, d + 0.2, w - 5, d - 5, SLATE);
    if (o.detail > 0) {
      const dormers = (L: number, put: (u: number) => [number, number], turn: number) => {
        const n = Math.max(2, Math.round(L / 6));
        for (let i = 0; i < n; i++) {
          const [px, pz] = put(-L / 2 + (L * (i + 0.5)) / n);
          b.box(px, yb + 1.1, pz, 2.0, 2.5, 2.0, yaw + turn, trim, { sub: 60 });
          b.box(px, yb + 1.5, pz, 1.4, 1.7, 2.06, yaw + turn, [0.05, 0.06, 0.075], { faces: "zZ", sub: 60 });
          b.box(px, yb + 3.6, pz, 2.4, 0.25, 2.3, yaw + turn, LEAD, { sub: 60 });
        }
      };
      for (const e of [-1, 1]) {
        dormers(w - 5, (u) => at(u, e * (d / 2 - 1.3)), 0);
        dormers(d - 5, (u) => at(e * (w / 2 - 1.3), u), Math.PI / 2);
      }
    }
    slab(yb + mh, 0.35, w - 4.6, d - 4.6, LEAD);
    plant(yb + mh + 0.4, w - 5, d - 5);
    return { y: yb + mh + 0.4, w: w - 5, d: d - 5, flat: true };
  }
  // the rest: a shaft (some with a setback), a crown band, a flat roof with its plant
  let ytop = o.top - crownH(K.crown);
  if (!K.brick && !o.flat && H > 60 && Q() < 0.45) {
    const ys = y + H * (0.6 + 0.15 * Q());
    shaft(y, ys, w, d, 0);
    slab(ys - 0.2, 1.2, w + 0.5, d + 0.5, trim, "xXzZY");
    roof(w - 0.8, d - 0.8, ys + 1.05);
    w *= 0.72 + 0.1 * Q();
    d *= 0.72 + 0.1 * Q();
    y = ys;
  }
  shaft(y, ytop, w, d, 2);
  ytop = band(ytop, w, d);
  const rw = w - (K.crown === "louvre" ? 1.4 : 0),
    rd = d - (K.crown === "louvre" ? 1.4 : 0);
  if (o.mast) {
    roof(rw, rd, ytop + 0.1);
    b.box(o.x, ytop, o.z, 5, 2.6, 5, yaw, trim, { sub: 60 });
    mast(ytop + 2.6, 10 + Q() * 18);
  } else plant(ytop + 0.1, rw, rd);
  return { y: ytop, w: rw, d: rd, flat: true };
}

/** The far skyline: towers on a ring, real boxes with facades (they turn against each other as the view moves, which a
 * painted band does not), thinning into the haze. Twelve to thirty faces each. */
export function skyline(
  b: Builder,
  o: { n: number; r0: number; r1: number; g?: number; h: [number, number]; seed: number; a0?: number; a1?: number },
  lights?: Spark[],
): void {
  let s = o.seed * 7919 + 13;
  const Q = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const a0 = o.a0 ?? 0,
    span = (o.a1 ?? Math.PI * 2) - a0;
  for (let i = 0; i < o.n; i++) {
    const a = a0 + (span * (i + Q() * 0.8)) / o.n,
      r = o.r0 + (o.r1 - o.r0) * Q();
    // (clusters: a city has a middle or two)
    const mid = 0.35 + 0.65 * Math.abs(Math.sin(a * 1.5 + o.seed)) ** 2;
    const h = o.h[0] + (o.h[1] - o.h[0]) * mid * (0.25 + 0.75 * Q() ** 1.6);
    const tall = h > 60;
    const w = (tall ? 26 : 34) + Q() * 20,
      d = (tall ? 26 : 30) + Q() * 18;
    const list = tall ? TALL : LOW;
    raise(
      b,
      {
        x: Math.cos(a) * r,
        z: Math.sin(a) * r,
        w,
        d,
        y0: (o.g ?? 0) - 4,
        top: (o.g ?? 0) + h,
        yaw: Math.PI / 2 - a + (Q() - 0.5) * 0.7,
        seed: o.seed * 100 + i,
        wall: list[Math.floor(Q() * list.length)],
        detail: 0,
        lights,
        mast: tall && Q() < 0.3,
      },
      Q,
    );
  }
}

/** An industrial shed: a block or brick dado with roller doors, profiled cladding over it with its flashings and
 * downpipes, a strip of glazing, a pitched sheet roof with a ridge vent. */
export function shed(
  b: Builder,
  o: { x: number; z: number; w: number; d: number; h: number; yaw?: number; seed: number; col: V3; detail: 0 | 1 | 2 },
  Q: () => number,
): void {
  const yaw = o.yaw ?? 0,
    c = Math.cos(yaw),
    s = Math.sin(yaw);
  const at = (u: number, v: number): [number, number] => [o.x + u * c + v * s, o.z - u * s + v * c];
  const clad = as("clad", o.col),
    dark = as("clad", mul(o.col, 0.55) as V3);
  const gh = Math.min(5, o.h * 0.5);
  const brick = Q() < 0.4;
  b.box(o.x, 0, o.z, o.w, gh, o.d, yaw, [0.92, 0.9, 0.86], {
    fac: [ground("service"), o.seed],
    faces: "xXzZ",
    sub: 40,
  });
  if (brick)
    b.box(o.x, gh, o.z, o.w, o.h - gh, o.d, yaw, [0.9, 0.86, 0.82], {
      fac: [wall("loft"), o.seed],
      faces: "xXzZ",
      sub: 40,
    });
  else {
    b.box(o.x, gh, o.z, o.w + 0.3, o.h - gh, o.d + 0.3, yaw, clad, { faces: "xXzZ", sub: 40 });
    if (o.h - gh > 5)
      b.box(o.x, gh + (o.h - gh) * 0.45, o.z, o.w * 0.86, 2.2, o.d + 0.42, yaw, [0.85, 0.87, 0.9], {
        fac: [wall("curtain"), o.seed + 2],
        faces: "zZ",
        sub: 60,
      });
  }
  b.box(o.x, gh - 0.1, o.z, o.w + 0.5, 0.3, o.d + 0.5, yaw, dark, { sub: 60 });
  // the roof: two slopes to a ridge along the length, gables, eaves
  const rise = Math.min(3.5, o.d * 0.09),
    e = 0.6;
  const P = (u: number, y: number, v: number): V3 => {
    const [x, z] = at(u, v);
    return [x, y, z];
  };
  const hw = o.w / 2 + e,
    hd = o.d / 2 + e;
  const roofC = as("clad", mul([0.34, 0.35, 0.35] as V3, 0.7 + 0.5 * Q()) as V3);
  for (const v of [-1, 1])
    b.quad(P(-hw, o.h, v * hd), P(hw, o.h, v * hd), P(hw, o.h + rise, 0), P(-hw, o.h + rise, 0), roofC, [0, 1, 0], {
      sub: 40,
    });
  for (const u of [-1, 1]) {
    const [nx, nz] = [u * c, -u * s];
    b.quad(
      P(u * (hw - e), o.h - 0.1, -hd + e),
      P(u * (hw - e), o.h - 0.1, hd - e),
      P(u * (hw - e), o.h + rise, 0),
      P(u * (hw - e), o.h + rise, 0),
      clad,
      [nx, 0, nz],
      { sub: 60 },
    );
  }
  b.box(o.x, o.h - 0.35, o.z, o.w + 2 * e, 0.4, o.d + 2 * e, yaw, dark, { faces: "xXzZ", sub: 60 });
  if (o.detail < 1) return;
  b.box(o.x, o.h + rise - 0.4, o.z, o.w * 0.7, 1.3, 2.4, yaw, [0.3, 0.31, 0.32], {
    fac: [Surf.Louvre, o.seed],
    top: [0.2, 0.205, 0.21],
    sub: 60,
  });
  const n = Math.max(2, Math.round(o.w / 14));
  for (let i = 0; i <= n; i++)
    for (const v of [-1, 1]) {
      const [x, z] = at(-o.w / 2 + 0.4 + ((o.w - 0.8) * i) / n, v * (o.d / 2 + 0.28));
      b.box(x, 0, z, 0.22, o.h - 0.3, 0.22, yaw, dark, { faces: "xXzZ", sub: 60 });
    }
}

/** A works on the horizon: sheds, stacks with their bands, a few tanks and columns. */
export function works(
  b: Builder,
  o: { n: number; r0: number; r1: number; g?: number; seed: number; a0: number; a1: number },
  lights?: Spark[],
  /** Floodlit: where given, each piece gets lamps at its foot toward the middle (the builder's own list). */
  lamps?: Lamp[],
): void {
  let s = o.seed * 6007 + 29;
  const Q = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const PAINT: V3[] = [
    [0.3, 0.33, 0.35],
    [0.36, 0.33, 0.27],
    [0.2, 0.27, 0.25],
    [0.4, 0.4, 0.38],
  ];
  for (let i = 0; i < o.n; i++) {
    const a = o.a0 + ((o.a1 - o.a0) * (i + Q() * 0.8)) / o.n,
      r = o.r0 + (o.r1 - o.r0) * Q();
    const x = Math.cos(a) * r,
      z = Math.sin(a) * r;
    const yaw = Math.PI / 2 - a + (Q() - 0.5) * 0.5;
    const kind = Q();
    if (lamps) {
      const k = 1 - 44 / r;
      for (const e of [-1, 1])
        lamps.push({ p: [x * k - e * Math.sin(a) * 26, 9, z * k + e * Math.cos(a) * 26], col: [15, 10.5, 5.5], r: 15 });
      for (let q = 0; q < 5; q++)
        lights?.push({
          p0: [x * k - (q - 2) * 17 * Math.sin(a), 5 + ((q * 7 + i) % 5), z * k + (q - 2) * 17 * Math.cos(a)],
          col: (q + i) % 3 ? [2.6, 1.5, 0.6] : [2, 2.3, 2.6],
          size: 1.3,
        });
    }
    if (kind < 0.6)
      shed(
        b,
        {
          x,
          z,
          w: 50 + Q() * 60,
          d: 26 + Q() * 20,
          h: 12 + Q() * 14,
          yaw,
          seed: o.seed * 50 + i,
          col: PAINT[Math.floor(Q() * 4)],
          detail: 0,
        },
        Q,
      );
    if (kind > 0.45) {
      const h = 45 + Q() * 60,
        r0 = 2.6 + Q() * 1.6;
      for (let k = 0; k < 6; k++) {
        const top = k >= 4;
        b.lathe(
          x + 24,
          z + 9,
          [
            [r0 * (1 - k * 0.07), (h * k) / 6 - (k ? 0 : 4)],
            [r0 * (1 - (k + 1) * 0.07), (h * (k + 1)) / 6],
          ],
          10,
          top ? (k % 2 ? [0.62, 0.6, 0.56] : [0.46, 0.09, 0.06]) : as("concrete", [0.4, 0.38, 0.35]),
        );
      }
      lights?.push({
        p0: [x + 24, h + 0.8, z + 9],
        col: [4, 0.15, 0.05],
        size: 1.2,
        blink: 0.4,
        duty: 0.5,
        phase: Q(),
      });
    } else if (kind > 0.3)
      for (let k = 0; k < 3; k++)
        b.lathe(
          x + k * 24 - 24,
          z + 20,
          [
            [10, -3],
            [10, 12],
            [7, 13.6],
            [0.4, 14.2],
          ],
          16,
          as("tank", [0.5, 0.49, 0.45]),
        );
  }
}
