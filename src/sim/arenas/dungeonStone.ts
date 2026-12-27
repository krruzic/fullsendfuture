// The Dungeon's carved masonry (docs/handoff/quality2-dungeon.md): the standing and broken arches (wedge voussoirs
// with chamfered joints, a keystone, a hood mould, moulded piers) and the broken bridge's heads (the abutment wall at
// the chasm's lip, the stub of the fallen arch springing from the chasm face, the ragged break, coped parapets).
// Stones are prisms cut in a vertical plane (`slab`); the collision is one plain prism per stone (ghost).
import * as dm from "../dmath.ts";
import { Mat, type Prim } from "../arena.ts";
import { named, rect, solidCopy, type P2, type P3 } from "./kit.ts";
import { rng } from "./props.ts";

const RAD = Math.PI / 180;

/**
 * A prism whose outline lies in a vertical plane through o: pts are (u, v) with v up and u along +x (axis "x": the
 * prism runs along z) or along +z (axis "z": it runs along x), from a to b on that axis. A bevel chamfers the b face.
 */
export function slab(axis: "x" | "z", o: P3, pts: P2[], a: number, b: number, look: Partial<Prim> = {}): Prim {
  const fwd = b > a;
  const h = Math.abs(b - a);
  if (axis === "x")
    return {
      t: "poly",
      p: [o[0], o[1], o[2] + a],
      pts: pts.map(([u, v]) => [u, fwd ? -v : v] as P2),
      h,
      tilt: [fwd ? 90 : -90, 0],
      mat: Mat.Struct,
      topMat: Mat.Struct,
      ...look,
    } as Prim;
  return {
    t: "poly",
    p: [o[0] + a, o[1], o[2]],
    pts: pts.map(([u, v]) => [fwd ? -v : v, u] as P2),
    h,
    tilt: [0, fwd ? -90 : 90],
    mat: Mat.Struct,
    topMat: Mat.Struct,
    ...look,
  } as Prim;
}

/** The same outline as two halves meeting on the plane, each chamfered on its outer face (a stone with arrises). */
function stone(axis: "x" | "z", o: P3, pts: P2[], half: number, bevel: number, look: Partial<Prim> = {}): Prim[] {
  return [
    slab(axis, o, pts, 0, half, { bevel, deco: true, ...look }),
    slab(axis, o, pts, 0, -half, { bevel, deco: true, ...look }),
  ];
}

/** A wedge of a ring round the origin of the plane: radii r0..r1, angles a0..a1 (radians from +u, toward +v). */
const wedge = (r0: number, r1: number, a0: number, a1: number): P2[] => [
  [dm.cos(a0) * r0, dm.sin(a0) * r0],
  [dm.cos(a0) * r1, dm.sin(a0) * r1],
  [dm.cos(a1) * r1, dm.sin(a1) * r1],
  [dm.cos(a1) * r0, dm.sin(a1) * r0],
];

/** A rectangle with its corners cut (a chamfered pier's footprint). */
const cham = (w: number, d: number, c: number): P2[] => [
  [-w / 2 + c, -d / 2],
  [w / 2 - c, -d / 2],
  [w / 2, -d / 2 + c],
  [w / 2, d / 2 - c],
  [w / 2 - c, d / 2],
  [-w / 2 + c, d / 2],
  [-w / 2, d / 2 - c],
  [-w / 2, -d / 2 + c],
];

/** A loose block (a fallen stone): chamfered, lying at a tilt. */
export function block(p: P3, s: P3, yaw = 0, tilt: P2 = [0, 0], look: Partial<Prim> = {}): Prim {
  return {
    t: "poly",
    p,
    pts: rect(s[0], s[2]),
    h: s[1],
    bevel: Math.min(0.12, s[1] * 0.2),
    yaw,
    tilt,
    mat: Mat.Struct,
    topMat: Mat.Struct,
    ...look,
  } as Prim;
}

/**
 * A stone arch over local x: two moulded piers and a round ring of thirteen voussoirs springing from their imposts
 * at h (span between the piers; the ring is pier - 0.5 thick). `broken`: the crown and the +x haunch have fallen:
 * the -x haunch stands, the +x pier is a stump with two of its stones lying beside it.
 */
export function arch(span: number, h: number, depth = 3, pier = 2.4, broken = false): Prim[] {
  const out: Prim[] = [];
  const rIn = span / 2,
    rOut = rIn + pier - 0.5;
  const N = 13,
    KEY = 6;
  const R = rng(span * 7 + (broken ? 3 : 1));
  for (const sx of [-1, 1]) {
    const x = sx * (span / 2 + pier / 2);
    const stump = broken && sx > 0;
    const top = stump ? h - 1.7 : h;
    out.push({ t: "poly", p: [x, 0, 0], pts: cham(pier, depth, 0.16), h: top, mat: Mat.Struct, topMat: Mat.Struct });
    out.push({ t: "poly", p: [x, 0, 0], pts: rect(pier + 0.6, depth + 0.6), h: 0.55, bevel: 0.16, mat: Mat.Trim });
    out.push({
      t: "poly",
      p: [x, 0.55, 0],
      pts: rect(pier + 0.28, depth + 0.28),
      h: 0.3,
      bevel: 0.12,
      mat: Mat.Trim,
      deco: true,
    });
    if (stump) {
      // the break: two courses stepping down, a shard standing on them
      const a: Prim = {
        t: "poly",
        p: [x - 0.35, top, 0.2],
        pts: rect(pier - 0.7, depth - 0.5),
        h: 0.55,
        inset: 0.25,
        tilt: [4, -7],
        mat: Mat.Struct,
        topMat: Mat.Struct,
        deco: true,
      };
      const b: Prim = {
        t: "poly",
        p: [x - 0.6, top + 0.45, -0.4],
        pts: rect(pier - 1.3, depth - 1.6),
        h: 0.7,
        inset: 0.3,
        tilt: [-9, 6],
        mat: Mat.Struct,
        topMat: Mat.Struct,
        deco: true,
      };
      out.push(a, solidCopy(a), b, solidCopy(b));
      continue;
    }
    // the impost: a necking and an abacus the ring springs from
    const neck: Prim = {
      t: "poly",
      p: [x, h - 0.62, 0],
      pts: rect(pier + 0.26, depth + 0.26),
      h: 0.24,
      bevel: 0.08,
      mat: Mat.Trim,
      deco: true,
    };
    const abacus: Prim = {
      t: "poly",
      p: [x, h - 0.38, 0],
      pts: rect(pier + 0.56, depth + 0.56),
      h: 0.38,
      bevel: 0.1,
      mat: Mat.Trim,
      deco: true,
    };
    out.push(neck, abacus, solidCopy(abacus));
  }
  const o: P3 = [0, h, 0];
  const da = Math.PI / N;
  for (let i = 0; i < N; i++) {
    if (broken && i < 8) continue;
    const a0 = i * da,
      a1 = (i + 1) * da;
    if (i === KEY) {
      const k = wedge(rIn - 0.14, rOut + 0.42, a0 - 0.012, a1 + 0.012);
      out.push(...stone("x", o, k, depth / 2 + 0.14, 0.14, { mat: Mat.Trim, topMat: Mat.Trim }));
      out.push(slab("x", o, k, -depth / 2 - 0.14, depth / 2 + 0.14, { ghost: true }));
      continue;
    }
    const w = wedge(rIn, rOut, a0, a1);
    out.push(...stone("x", o, w, depth / 2, 0.1));
    out.push(slab("x", o, w, -depth / 2, depth / 2, { ghost: true }));
    // the hood mould round the extrados
    out.push(
      ...stone("x", o, wedge(rOut, rOut + 0.18, a0, a1), depth / 2 + 0.12, 0.06, { mat: Mat.Trim, topMat: Mat.Trim }),
    );
  }
  if (broken) {
    // the ragged end of the standing haunch: a cracked stone hanging on, slipped out of line
    const a1 = 8 * da,
      a0 = a1 - da * 0.55;
    const w = wedge(rIn + 0.1, rOut - 0.35, a0, a1);
    out.push(slab("x", [0.12, h - 0.1, 0.15], w, -depth / 2 + 0.5, depth / 2 - 0.2, { bevel: 0.2, deco: true }));
    out.push(slab("x", [0.12, h - 0.1, 0.15], w, -depth / 2 + 0.5, depth / 2 - 0.2, { ghost: true }));
    // two voussoirs lying where they fell beside the stump, a few chunks
    const xo = span / 2 + pier + 0.6;
    const mid = (rIn + rOut) / 2;
    const fallen = wedge(rIn, rOut, Math.PI / 2 - da / 2, Math.PI / 2 + da / 2).map(([u, v]) => [u, v - mid] as P2);
    out.push({
      t: "poly",
      p: [xo, 0, 0.5],
      pts: fallen.map(([u, v]) => [v, u * 2.1] as P2),
      h: 1.25,
      bevel: 0.12,
      yaw: 24,
      mat: Mat.Struct,
      topMat: Mat.Struct,
    });
    out.push(block([xo - 0.3, 1.2, -0.1], [1.5, 0.8, 1.7], -18, [7, -5]));
    for (let i = 0; i < 4; i++) {
      const s = 0.45 + R() * 0.5;
      const c = block(
        [span / 2 + pier / 2 + (R() - 0.5) * 2.6, 0, (R() < 0.5 ? -1 : 1) * (depth / 2 + 0.35 + R() * 0.25)],
        [s * 1.4, s, s],
        R() * 180,
        [(R() - 0.5) * 16, (R() - 0.5) * 16],
        { deco: true },
      );
      out.push(c, solidCopy(c));
    }
  }
  return named(broken ? "broken arch" : "arch", out);
}

/**
 * One head of the broken bridge (sz = the bank's side; the deck slab, the parapets' blocks, the ramp and the kicker
 * are battle.ts's): the abutment wall at the chasm's lip under the span (the passage behind it, under the deck,
 * stays), the stub of the bridge's arch springing from the chasm face, the ragged break, copings and end posts.
 * W = the deck's width, z0 = the break, z1 = the ramp's head, lip = the chasm's edge, top = the deck's height.
 */
export function bridgeHead(sz: number, W: number, z0: number, z1: number, lip: number, top: number): Prim[] {
  const out: Prim[] = [];
  const R = rng(sz > 0 ? 41 : 77);
  const soffit = top - 1.2;
  const Z = (z: number) => sz * z;
  // the abutment wall along the lip (collides: the passage under the span is a tunnel now, shut on the chasm's side)
  // (Mat.Wall: the hall's rune band runs along its feet and lights the passage, with the ramp head's facing)
  out.push({ t: "box", p: [0, soffit / 2, Z(lip + 0.5)], s: [W, soffit, 1], mat: Mat.Wall, topMat: Mat.Struct });
  out.push({ t: "box", p: [0, soffit / 2, Z(z1 - 0.05)], s: [W - 1.6, soffit, 0.12], mat: Mat.Wall, deco: true });
  out.push({ t: "box", p: [0, soffit - 0.2, Z(lip + 1.05)], s: [W + 0.2, 0.4, 0.12], mat: Mat.Trim, deco: true });
  // the passage's mouths: a flat arch's lintel stones under the slab, jambs at the ramp's head
  for (const sx of [-1, 1]) {
    out.push({
      t: "box",
      p: [sx * (W / 2 - 0.2), soffit - 0.22, Z((lip + 1 + z1) / 2)],
      s: [0.4, 0.44, z1 - lip - 1],
      mat: Mat.Trim,
      deco: true,
    });
    out.push({
      t: "poly",
      p: [sx * (W / 2 - 0.25), 0, Z(z1 - 0.3)],
      pts: rect(0.7, 0.6),
      h: soffit,
      mat: Mat.Trim,
      deco: true,
    });
  }
  // the arch that carried the span: a segmental ring through the springings (lip, -3.5) and the crown under the deck
  const rise = soffit - 0.6 + 3.5;
  const Rin = (lip * lip + rise * rise) / (2 * rise),
    Rout = Rin + 0.95;
  const yc = soffit - 0.6 - Rin;
  const o: P3 = [0, yc, 0];
  // (angles in the z-y plane from +u = toward the bank; the stub runs from the springing up to the break)
  const aSpring = dm.acos(lip / Rin),
    aBreak = dm.acos(z0 / Rin);
  const n = 5;
  const da = (aBreak - aSpring) / n;
  const U = (pts: P2[]) => pts.map(([u, v]) => [sz * u, v] as P2);
  for (let i = -1; i < n; i++) {
    const w = U(wedge(Rin, Rout, aSpring + i * da, aSpring + (i + 1) * da));
    out.push(...stone("z", o, w, W / 2, 0.1));
  }
  // the ragged end: part stones still hanging on past the break
  out.push(
    slab("z", o, U(wedge(Rin + 0.05, Rout - 0.1, aBreak, aBreak + da * 0.8)), -W / 2 + 0.3, -1.2, {
      bevel: 0.18,
      deco: true,
    }),
    slab("z", o, U(wedge(Rin + 0.1, Rout - 0.2, aBreak, aBreak + da * 0.45)), 0.4, W / 2 - 1.1, {
      bevel: 0.18,
      deco: true,
    }),
  );
  // the spandrel between the ring and the deck, set back from the ring's face
  const ext = (a: number): P2 => [dm.cos(a) * Rout, yc + dm.sin(a) * Rout];
  const aLip = dm.acos(Math.min(1, (lip + 0.3) / Rout));
  const m = 4;
  for (let i = 0; i < m; i++) {
    const [ua, va] = ext(aLip + ((aBreak - aLip) * i) / m),
      [ub, vb] = ext(aLip + ((aBreak - aLip) * (i + 1)) / m);
    out.push(
      slab(
        "z",
        [0, 0, 0],
        U([
          [ua, va],
          [ub, vb],
          [ub, soffit],
          [ua, soffit],
        ]),
        -W / 2 + 0.12,
        W / 2 - 0.12,
        { deco: true },
      ),
    );
  }
  // the springer: a corbel course on the chasm face under the ring's foot, a buttress down the face below it
  out.push({ t: "box", p: [0, -3.75, Z(lip - 0.35)], s: [W + 0.5, 0.5, 0.9], mat: Mat.Trim, deco: true });
  out.push({ t: "box", p: [0, -4.25, Z(lip - 0.2)], s: [W + 0.2, 0.5, 0.6], mat: Mat.Trim, deco: true });
  for (const sx of [-1, 1])
    out.push({
      t: "poly",
      p: [sx * (W / 2 - 0.8), -12, Z(lip - 0.2)],
      pts: rect(1.5, 0.8),
      h: 7.6,
      inset: 0.12,
      mat: Mat.Struct,
      topMat: Mat.Struct,
      deco: true,
    });
  // the break: the slab's core stones left sticking out of its end, under the kicker's lip
  for (let x = -W / 2 + 0.2; x < W / 2 - 0.6;) {
    const w = 0.7 + R() * 0.9,
      len = 0.25 + R() * 0.75,
      hgt = 0.35 + R() * 0.3;
    const y = soffit + 0.05 + R() * (1.05 - hgt);
    out.push({
      t: "poly",
      p: [x + w / 2, y, Z(z0 - len / 2 + 0.15)],
      pts: rect(w, len + 0.3),
      h: hgt,
      bevel: 0.07,
      yaw: (R() - 0.5) * 14,
      tilt: [sz * R() * 8, (R() - 0.5) * 8],
      mat: Mat.Struct,
      topMat: Mat.Struct,
      deco: true,
    });
    x += w + 0.05 + R() * 0.25;
  }
  // parapets: a coping on each, a capped post at the ramp's head, the broken end stepping down
  for (const sx of [-1, 1]) {
    const x = sx * (W / 2 + 0.4);
    out.push({
      t: "poly",
      p: [x, top + 0.9, Z((z0 + 1.1 + z1) / 2)],
      pts: rect(1.04, z1 - z0 - 1.1),
      h: 0.2,
      bevel: 0.07,
      mat: Mat.Struct,
      topMat: Mat.Struct,
      deco: true,
    });
    out.push({
      t: "poly",
      p: [x, top, Z(z1 - 0.1)],
      pts: rect(1.2, 1.2),
      h: 1.5,
      mat: Mat.Struct,
      topMat: Mat.Struct,
      deco: true,
    });
    out.push({
      t: "poly",
      p: [x, top + 1.5, Z(z1 - 0.1)],
      pts: rect(1.44, 1.44),
      h: 0.5,
      inset: 0.5,
      bevel: 0.1,
      mat: Mat.Struct,
      topMat: Mat.Struct,
      deco: true,
    });
    out.push(
      block([x + sx * 0.02, top + 0.86, Z(z0 + 0.75)], [0.9, 0.3, 0.6], sx * 6, [sz * 5, 0], { deco: true }),
      block([x, top + 0.84, Z(z0 + 0.2)], [0.5, 0.2, 0.4], sx * -14, [0, 6], { deco: true }),
    );
  }
  return out;
}

/**
 * A half arch corbelled off a wall under a gallery `depth` deep (top 7 m, soffit 5.8): a web of stones over a curve
 * springing at 2.9 m (over a car's roof) and out 9 m, a moulded rib along the curve, a joist on to the gallery's edge.
 * `side` = the wall ("n" at z = face, "e" / "w" at x = +-face), at = where along it. All of it collides as drawn.
 */
export function galleryRib(side: "n" | "e" | "w", at: number, face: number, depth: number): Prim[] {
  const soffit = 5.8,
    y0 = 2.9,
    reach = 9,
    rise = soffit - y0 - 0.5,
    N = 6;
  const axis = side === "n" ? "z" : "x";
  const s = side === "w" ? -1 : 1;
  const o: P3 = side === "n" ? [at, 0, 0] : [0, 0, at];
  // (u = the distance out from the wall's face)
  const U = (pts: P2[]) => pts.map(([u, v]) => [s * (face - u), v] as P2);
  const on = (i: number, k = 0): P2 => {
    const t = ((i / N) * Math.PI) / 2;
    return [reach - dm.cos(t) * (reach - k), y0 + dm.sin(t) * rise + k * 0.55];
  };
  const out: Prim[] = [];
  const cut = (pts: P2[], half: number, look: Partial<Prim> = {}) => out.push(slab(axis, o, U(pts), -half, half, look));
  for (let i = 0; i < N; i++) {
    const [ua, va] = on(i),
      [ub, vb] = on(i + 1);
    cut(
      [
        [ua, va],
        [ub, vb],
        [ub, soffit],
        [ua, soffit],
      ],
      0.5,
    );
    const [uc, vc] = on(i, 0.45),
      [ud, vd] = on(i + 1, 0.45);
    cut(
      [
        [ua, va],
        [ub, vb],
        [ud, Math.min(soffit, vd)],
        [uc, Math.min(soffit, vc)],
      ],
      0.7,
      { mat: Mat.Trim, topMat: Mat.Trim },
    );
  }
  // the corbel it springs from, the joist from its crown to the gallery's edge beam
  cut(
    [
      [0, y0 - 0.7],
      [0.35, y0 - 0.45],
      [0.75, y0],
      [0.75, y0 + 0.3],
      [0, y0 + 0.3],
    ],
    0.85,
    { mat: Mat.Trim, topMat: Mat.Trim },
  );
  cut(
    [
      [reach, soffit - 0.5],
      [depth - 1.2, soffit - 0.5],
      [depth - 1.2, soffit],
      [reach, soffit],
    ],
    0.5,
  );
  return named("gallery rib", out);
}
