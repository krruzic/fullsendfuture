// What Tundra's big pieces are built of (the walls: tundraWalls.ts): the tower's timber face in its steel frame, the
// tunnel's portals, buttresses and boards along the in-run, the access ramp and the landing hill, girders under the
// bridges, the drill rig's pipes and hoses, wires overhead. All deco: within 0.3 m of a face that collides, under a
// deck, or above anything that drives.
import { Mat, type Prim } from "../arena.ts";
import { deco, named, rect, rectProf, xf, type P2, type P3 } from "./kit.ts";
import { rng } from "./props.ts";
import { icicleRun } from "./tundraDeco.ts";
import { GALLERY, HUMP, runTop, RIVER, TUNNEL } from "./tundraRiver.ts";
import * as dm from "../dmath.ts";
import { bar, FIT, fit, ladder, pipe, SIGN, sign, slab, snowline, windowBand } from "./tundraWalls.ts";
import { strut, TUNDRA_YARD } from "./tundraYard.ts";

const AMBER = "#ffa24a";

/** Snow along an edge from u0 to u1, at height y(u), z off the face. */
const crust = (u0: number, u1: number, y: (u: number) => number, z: number, R: () => number, h = 0.3): Prim[] =>
  snowline(u0, u1, y, z - 0.17, z + 0.17, h, R, true);

/** The tower's open side (x -8, z -88 to -73): boards between steel columns, floors told by rails, two rooms with a light. */
function tower(): Prim[] {
  // (local: u to the viewer's right along the face from its middle, 15 m wide, 12 m high)
  const R = rng(41);
  const out: Prim[] = [];
  for (const u of [-7.3, -2.4, 2.4, 7.0]) out.push(slab(u - 0.26, 0, 0.52, 12, 0.24, "girder", { pic: [0.24, 0, 0.96, 12] })); // prettier-ignore
  for (const y of [3.7, 7.6, 11.3]) out.push(slab(-7.5, y, 15, 0.34, 0.27, "girder", { pic: [0, 0.3, 15, 0.62] }));
  out.push(bar([-7, 4], [-2.6, 7.6], 0.2, 0.08), bar([-2.6, 4], [-7, 7.6], 0.2, 0.18));
  out.push(bar([2.6, 7.9], [6.8, 11.3], 0.2, 0.08), bar([6.8, 7.9], [2.6, 11.3], 0.2, 0.18));
  out.push(slab(-7.5, 0, 15, 1.1, 0.16, "conc", { pic: [2, 0, 17, 1.1] }));
  out.push(fit(FIT.cargo, -1.5, 0.3, 3, 3.1, 0.16, "#c0b8a8"), fit(FIT.valves, 3.4, 1.2, 1.7, 1.7, 0.14));
  out.push(...windowBand(-1.6, 5, 3.2, 1.3, 0.04, 3), ...windowBand(-6.3, 8.8, 3, 1.2, 0.04, 3, false));
  out.push(...windowBand(-1.6, 8.8, 3.2, 1.2, 0.04, 3));
  out.push(sign(SIGN.jumpR, 3.2, 4.5, 2.6, 0.06), sign(SIGN.height, -6.2, 1.5, 1.3, 0.06));
  out.push(...ladder(6.2, 0.4, 12, 0.02), ...pipe([[-7.0, 1], [-7.0, 11.8]], 0.24, 0.05)); // prettier-ignore
  for (let k = 0; k < 6; k++) out.push(sign(k % 2 ? SIGN.chequer : SIGN.crash, 7.32, 0.4 + k * 1.9, 0.4, 0.05, 1.8));
  for (const y of [3.7, 7.6]) out.push(...crust(-7.4, 7.2, () => y + 0.34, 0.1, R, 0.24));
  out.push(...icicleRun(-7.3, 0.24, 7.2, 0.24, 11.3, R, { len: 1.3, gap: 0.36, fill: 0.5 }));
  out.push(...icicleRun(-7.3, 0.24, 7.2, 0.24, 3.7, R, { len: 0.7, gap: 0.36, fill: 0.35 }));
  return named("tower", xf(out, -8, 0, -80.6, -90));
}

/** A portal's face (z -69 to -49, x -+11): pilasters, a stepped arch of stones, a coping with its snow and icicles. */
function portal(sx: number): Prim[] {
  const T = TUNNEL,
    R = rng(sx + 50);
  const out: Prim[] = [];
  // (local: u to the viewer's right, 0 at the bore's middle: z = T.z - sx u)
  const zOf = (u: number) => T.z - sx * u,
    top = (u: number) => runTop(zOf(u));
  const l = -9,
    r = 9;
  const [lo, hi] = sx > 0 ? [l, r + 2] : [l - 2, r];
  for (const u of [lo + 0.5, -8, 8, hi - 0.5])
    if (u > lo && u < hi) {
      const h = Math.min(top(Math.max(lo, u - 0.45)), top(Math.min(hi, u + 0.45))) - 0.5;
      out.push(slab(u - 0.45, 0, 0.9, h, 0.28, "conc", { pic: [u, 0, u + 0.9, h] }));
      out.push(slab(u - 0.6, 0, 1.2, 0.8, 0.3, "conc", { pic: [u, 1, u + 1.2, 1.8] }));
    }
  // the coping, down the run's slope
  const a: P3 = [lo, top(lo), 0],
    b: P3 = [hi, top(hi), 0];
  out.push({ t: "sweep", path: [a, b], prof: rectProf(0.44, -0.55, 0.1, 0), shut: true, mat: Mat.Trim, skin: "conc" });
  out.push(...crust(lo, hi, (u) => top(u) + 0.08, 0, R, 0.42));
  // the ring of stones round the bore, a few standing proud
  // (an ellipse cut into equal lengths, each stone square to it)
  const on = (t: number): P2 => [dm.cos(t) * 7.9, 2.9 + dm.sin(t) * 4.4];
  const fine = Array.from({ length: 181 }, (_, i) => on((Math.PI * i) / 180));
  const n = 17,
    run = [0];
  for (let i = 1; i < fine.length; i++) run.push(run[i - 1] + dm.hypot(fine[i][0] - fine[i - 1][0], fine[i][1] - fine[i - 1][1])); // prettier-ignore
  const at = (d: number): P2 =>
    fine[
      Math.max(
        0,
        run.findIndex((r) => r >= d),
      )
    ];
  for (let i = 0; i < n; i++) {
    const L = run[180],
      [u, y] = at((L * (i + 0.5)) / n),
      a = at((L * i) / n),
      b = at((L * (i + 1)) / n);
    if (y + 0.75 > top(u) - 0.5) continue;
    out.push({ t: "box", p: [u, y, 0.02], s: [L / n - 0.07, 0.8, i === (n - 1) / 2 ? 0.52 : 0.4], tilt: [0, (dm.atan2(a[1] - b[1], a[0] - b[0]) * 180) / Math.PI], mat: Mat.Rail, skin: "conc" }); // prettier-ignore
  }
  out.push(sign(SIGN.height, sx > 0 ? -6.9 : 5.6, 6.6, 1.2, 0.05), sign(sx > 0 ? SIGN.riverL : SIGN.riverR, sx > 0 ? 5.9 : -7.2, 3.9, 1.3, 0.22)); // prettier-ignore
  out.push(
    ...pipe(
      [
        [-8.6, 0.6],
        [-8.6, 5.4],
        [-6.6, 7.2],
      ].slice(0, 2) as P2[],
      0.24,
      0.08,
    ),
  );
  const drip = (u0: number, u1: number, y: number, len: number) => icicleRun(u0, 0.24, u1, 0.24, y, R, { len, gap: 0.34, fill: 0.6 }); // prettier-ignore
  out.push(...drip(-3, 3, 6.5, 1.0));
  return named("tunnel", xf(out, sx * T.len, 0, T.z, sx * 90));
}

/** Buttresses and boards along a straight side from z0 to z1 at x (its face looks to sx), the top's height by z. */
function flank(x: number, z0: number, z1: number, sx: number, top: (z: number) => number, seed: number): Prim[] {
  const R = rng(seed);
  const out: Prim[] = [];
  const mid = (z0 + z1) / 2,
    L = z1 - z0;
  const h = (u: number) => top(mid - sx * u);
  for (let u = -L / 2 + 0.6; u < L / 2; u += 3.3) {
    const y = Math.min(h(u - 0.3), h(u + 0.3)) - 0.75;
    if (y < 0.9) continue;
    out.push(slab(u - 0.28, 0, 0.56, y, 0.24, "conc", { pic: [u * 3, 0, u * 3 + 0.56, y] }));
    out.push({ t: "poly", p: [u, 0, 0.1], pts: rect(1, 0.4), h: 0.5 + R() * 0.3, inset: 0.12, mat: Mat.Trim, skin: "drift" }); // prettier-ignore
    if (y > 2.4 && R() < 0.55) out.push(slab(u + 0.28, 0.5, 2.7, 1.0 + R() * 0.8, 0.12, "timber"));
  }
  return xf(out, x, 0, mid, sx * 90);
}

/** The access ramp's side (z -74.5, x 8 to 60, looking north over the tunnel's mouth): a store and its sheds against it. */
function rampSide(): Prim[] {
  const R = rng(77);
  // (local u = x - 26)
  const out: Prim[] = [
    slab(-13, 0.4, 7, 5.2, 0.16, "hut", { pic: [5, 0, 12, 5.2] }),
    slab(-13.2, 5.6, 7.4, 0.24, 0.3, "timber"),
    fit(FIT.cargo, -12, 0.5, 2.7, 2.9, 0.24, "#d0a890"),
    ...windowBand(-8.7, 2.6, 2, 1.2, 0.17, 2),
    sign(SIGN.stores, -8.6, 4.1, 1.1, 0.16),
    ...crust(-13, -5.8, () => 5.84, 0.12, R, 0.4),
    ...icicleRun(-13, 0.28, -5.9, 0.28, 5.6, R, { len: 0.9, gap: 0.36, fill: 0.5 }),
    fit(FIT.valves, -3.4, 1.4, 1.8, 1.8, 0.12),
    ...pipe([[-5.8, 2.3], [-3.2, 2.3]], 0.06, 0.1), // prettier-ignore
    ...pipe([[-1.4, 2.3], [5, 2.3], [5, 0.3]], 0.06, 0.1), // prettier-ignore
    sign(SIGN.jumpL, 0.6, 3.1, 1.6, 0.05),
    fit(FIT.tools, 6, 1, 1.7, 1.7, 0.1),
    slab(9, 0.4, 5.4, 1.1, 0.14, "timber"),
  ];
  return named("ramp side", xf(out, 26, 0, -74.5, 0));
}

/** The booth's stand (8 x 8 x 6 m at (-20, -36)): a steel frame over its boards, a side for each thing. */
function boothStand(): Prim[] {
  const out: Prim[] = [];
  for (let s = 0; s < 4; s++) {
    const f: Prim[] = [];
    for (const u of [-4.02, 3.5]) f.push(slab(u, 0, 0.52, 5.9, 0.2, "girder", { pic: [0.24, 0, 0.96, 5.9] }));
    f.push(slab(-4, 2.9, 8, 0.28, 0.22, "girder", { pic: [0, 0.3, 8, 0.58] }));
    if (s === 0) f.push(fit(FIT.door, -0.7, 0.3, 1.4, 2.5, 0.12), sign(SIGN.crew, 1.4, 1.2, 1, 0.05), ...ladder(2.9, 0.4, 6, 0.04)); // prettier-ignore
    if (s === 1) f.push(sign(SIGN.days, -1.5, 3.3, 2.4, 0.05), fit(FIT.valves, 0.9, 0.7, 1.7, 1.7, 0.1));
    if (s === 2) f.push(bar([-3.5, 0.4], [3.5, 2.8], 0.18, 0.06), bar([-3.5, 3.2], [3.5, 5.7], 0.18, 0.06), sign(SIGN.fire, -2.8, 1.6, 1, 0.05)); // prettier-ignore
    if (s === 3) f.push(sign(SIGN.station, -1.3, 3.3, 2.4, 0.05), bar([3.5, 0.4], [-3.5, 2.8], 0.18, 0.06), fit(FIT.shutter, 0.9, 0.7, 1.7, 1.6, 0.1)); // prettier-ignore
    const a = s * 90;
    out.push(...xf(f, 4 * dm.sin((a * Math.PI) / 180), 0, 4 * dm.cos((a * Math.PI) / 180), a));
  }
  return named("booth stand", xf(out, -20, 0, -36));
}

/** Under each bridge two plate girders and cross members, following its hump. */
function girders(x: number): Prim[] {
  const out: Prim[] = [];
  const y = (z: number) => {
    const c = dm.cos((Math.PI * z) / (RIVER.tight * 2));
    return HUMP * c * c - 0.6;
  };
  const zs = Array.from({ length: 9 }, (_, i) => -14 + i * 3.5);
  for (const u of [-4.6, 0, 4.6])
    out.push({
      t: "sweep",
      path: zs.map((z): P3 => [x + u, y(z), z]),
      prof: rectProf(0.26, -0.36, 0.02),
      shut: true,
      mat: Mat.Rail,
      skin: "iron",
      tint: "#b08070",
    });
  for (const z of [-12.2, -4, 4, 12.2])
    out.push({ t: "box", p: [x, y(z) - 0.12, z], s: [12.6, 0.2, 0.2], mat: Mat.Rail, topMat: Mat.Rail, skin: "iron" });
  return named("bridge", out);
}

/** A wire hung from a to b. */
function wire(a: P3, b: P3, sag: number): Prim {
  return {
    t: "sweep",
    path: [0, 0.2, 0.4, 0.6, 0.8, 1].map((t): P3 => [
      a[0] + (b[0] - a[0]) * t,
      a[1] + (b[1] - a[1]) * t - sag * 4 * t * (1 - t),
      a[2] + (b[2] - a[2]) * t,
    ]),
    prof: rectProf(0.05, 0, 0.05),
    shut: true,
    mat: Mat.Rail,
    skin: "iron",
    tint: "#303236",
  };
}

/** On the rig: drill pipe racked in the derrick, hoses, a tarpaulin on the weather side, snow on its girts. */
function rigGear(): Prim[] {
  const R = rng(9);
  const out: Prim[] = [];
  for (let i = 0; i < 5; i++) {
    out.push(strut([2.9 - i * 0.3, 5.4, 2.5], [1.75 - i * 0.14, 15, 1.45], 0.13, { skin: "iron", tint: i % 2 ? "#a08a78" : "#909498" })); // prettier-ignore
  }
  out.push(wire([0.3, 14, 0.2], [-2.6, 6.4, -2.4], 1.4), wire([-0.3, 14, 0.1], [2.8, 5.6, -2.6], 1.0));
  out.push(slab(-4.9, 5.4, 9.8, 0.36, 5.13, "girder", { from: 5.0, pic: [0, 0.3, 9.8, 0.66] }));
  out.push(...xf([sign(SIGN.drill, -1.1, 5.5, 1.4, 0.04), sign(SIGN.icicles, 0.6, 5.5, 1.1, 0.04)], 0, -0.62, 5.13, 0));
  for (const s of [0, 90, 180, 270]) {
    out.push(...xf(icicleRun(-4.6, 5.1, 4.6, 5.1, 5.0, R, { len: 0.8, gap: 0.4, fill: 0.4 }), 0, 0, 0, s));
    out.push(
      ...xf(
        crust(-1.9, 1.9, () => 9.06, 3.02, R, 0.2),
        0,
        0,
        0,
        s,
      ),
    );
  }
  return named("drill rig", xf(out, TUNDRA_YARD.rig[0], 0, TUNDRA_YARD.rig[1]));
}

export function tundraDress(): Prim[] {
  const G = GALLERY;
  const hill = (z: number) => {
    const t = Math.min(1, Math.max(0, (63 - z) / 32));
    return 6 * t * t * (3 - 2 * t);
  };
  const out: Prim[] = [...tower(), ...portal(1), ...portal(-1), ...rampSide(), ...boothStand(), ...girders(-60), ...girders(60), ...rigGear()]; // prettier-ignore
  for (const s of [-1, 1]) {
    out.push(...named("in-run", flank(s * 8, -42, -24, s, runTop, 60 + s)));
    out.push(...named("landing hill", flank(s * 8, G.z1 + 0.3, 58, s, hill, 70 + s)));
    // how far they flew: a board every ten metres up the hill
    for (const [k, z] of [[1, 34], [2, 41], [3, 48]] as P2[]) // prettier-ignore
      out.push(...named("landing hill", xf([sign(k, -0.62, hill(z + 0.6) * 0.42, 0.62, 0.26, 0.86), sign(0, 0, hill(z + 0.6) * 0.42, 0.62, 0.26, 0.86)], s * 8, 0, z, s * 90))); // prettier-ignore
  }
  // power from the mast to the domes, the huts and the north wall; the rig's to the wall; the booth's to the tower
  const mast: P3 = [-88, 21.4, 60];
  out.push(
    ...named("wire", [
      wire(mast, [-100, 7.8, 68], 1.6),
      wire(mast, [-81, 6, 72], 1.4),
      wire(mast, [-82.5, 10.2, 88.4], 1.2),
      wire([-88, 16, 60], [-120.4, 10.2, 58.7], 2),
      wire([78, 22.6, 72], [67.5, 10.3, 88.4], 0.9),
      wire([78, 22.6, 72], [97.5, 10.3, 88.4], 0.9),
      wire([-20, 9.4, -36], [-8, 12.6, -73], 1.1),
    ]),
  );
  return deco(out);
}
/** Lamps in the tower's rooms and over the ramp's store (tools/tundralamps.ts). */
export const DRESS_LAMPS: { p: P3; color: string; power: number }[] = [
  { p: [-9.4, 5.6, -80.6], color: "#ffd6a0", power: 2000 },
  { p: [-9.4, 9.2, -80.6], color: "#ffd6a0", power: 1800 },
  { p: [18.4, 3.2, -73], color: "#ffd6a0", power: 1300 },
  { p: [-20, 4.4, -30.6], color: AMBER, power: 1300 },
];
