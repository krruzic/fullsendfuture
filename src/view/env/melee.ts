// Melee's surroundings: the hangar's superstructure (src/view/env/hangar.ts: trusses, roof and skylights, catwalks,
// ducts, high-bay fixtures with light cones, clad walls with a clerestory, workshop bays, the flight-ops room, the
// sliding doors) and the night airfield outside it: the apron in front of the doors with painted lead-in lines, stand
// boxes and hold bars, parked jets (the arena's own jet model) with tugs, a fuel bowser, stairs and baggage carts with
// amber beacons, a jet taxiing past with its nav lights and strobes, the runway with edge / centre / approach lights,
// blue-lit taxiways, the terminal with lit glazing and jet bridges, the tower with its lit cab and rotating beacon,
// flood masts with light cones, more hangars, the airport's lights, a far ridge, a moonlit sky.
import * as THREE from "three";
import { loadImage } from "../images.ts";
import { JET } from "../../sim/arenas/models/jet.ts";
import { meshArrays, type MeshModel } from "../../sim/arena.ts";
import type { EnvCtx, Surround } from "../surround.ts";
import {
  airUniforms,
  Builder,
  cones,
  envGroup,
  envMaterial,
  glazing,
  labels,
  lin,
  mul,
  rng,
  sparks,
  Win,
  type Air,
  type Bake,
  type Lamp,
  type Spark,
  type V3,
  Steel,
} from "./kit.ts";
import { as } from "./envTex.ts";
import { ranges } from "./ranges.ts";
import { DAY_GLSL, DAY_ON_GLSL, DAY_U } from "../day/relight.ts";
import { ground, wall } from "./facadeTex.ts";
import { skyline, works } from "./towers.ts";
import { buildHangar, hangarBake, HG } from "./hangar.ts";

const RWY = -340;
const TAXI = RWY + 75;
/** Parked jets: x, z, yaw (rad, nose direction), scale. */
const PARKED: [number, number, number, number][] = [
  [178, 0, -Math.PI / 2, 1.15],
  [170, -110, -Math.PI / 2, 1.0],
  [170, 110, -Math.PI / 2, 1.0],
  [-200, 160, Math.PI * 0.85, 1.3],
];

export function melee(c: EnvCtx): Surround {
  const root = envGroup();
  c.air.haze = lin("#0e1a22");
  c.air.density *= 0.5;
  const R = rng(2);
  const moonDir: V3 = [-0.5, 0.55, 0.88];
  const lamps: Lamp[] = [];
  const lights: Spark[] = [];
  const flood = lin("#d8e8ff");
  const masts: V3[] = [
    [150, 34, -60],
    [150, 34, 60],
    [240, 34, 0],
    [205, 44, 6],
    [-180, 34, 150],
    [0, 34, 170],
    [-200, 34, -150],
    [200, 34, -170],
  ];
  for (const p of masts) lamps.push({ p, col: mul(flood, 7), r: 22, down: true });
  // wall packs round the hangar's outside (sodium, at 11 m): pools along the foot of its walls, so the building
  // stands on lit ground in the arena-select orbit instead of in a black void
  const packs: [V3, V3][] = [];
  for (let x = -90; x <= 90; x += 30)
    for (const s of [-1, 1])
      packs.push([
        [x, 11, s * (HG.Z + 1.4)],
        [0, 0, s],
      ]);
  for (const z of [-55, -27.5, 0, 27.5, 55])
    packs.push([
      [-HG.X - 1.4, 11, z],
      [-1, 0, 0],
    ]);
  for (const z of [-60, -40, 40, 60])
    packs.push([
      [HG.X + 5.2, 11, z],
      [1, 0, 0],
    ]);
  const sodium = lin("#ffd9a6");
  for (const [p] of packs) lamps.push({ p, col: mul(sodium, 3.2), r: 8, down: true });
  const outside: Bake = {
    sky: mul(lin("#8aa2b4"), 0.85),
    ground: mul(lin("#6a7a80"), 0.5),
    key: { dir: moonDir, col: mul(lin("#c4d6ec"), 0.8) },
    lamps,
    fill: mul(lin("#70a0a8"), 0.02),
  };
  const b = new Builder(outside);

  // ---- inside: the hangar, baked with its fixtures and the lit floor's bounce
  const inner: Bake = hangarBake();
  b.bake = inner;
  const H = buildHangar(b, c.lite, outside);
  b.bake = outside;
  for (const [p, n] of packs) {
    b.box(p[0] - n[0] * 0.9, p[1], p[2] - n[2] * 0.9, 0.9, 0.3, 0.9, 0, lin("#2a2e30"));
    b.box(p[0] - n[0] * 0.9, p[1] - 0.04, p[2] - n[2] * 0.9, 0.7, 0.04, 0.7, 0, [3.2, 2.0, 0.8], {
      emit: true,
      faces: "xXzZy",
    });
  }

  // ---- the airfield ground: fine cells on the apron (markings), coarse beyond
  const apron = as("apron", lin("#a4a8a6")),
    grass = as("grass", [0.2, 0.185, 0.095]),
    paintY = as("asphalt", mul(lin("#e8b828"), 1.8)),
    paintW = as("asphalt", lin("#d8d8d0")),
    paintR = as("asphalt", lin("#b02a20"));
  const onApron = (x: number, z: number) => Math.abs(x) < 300 && Math.abs(z) < 220;
  const inShell = (x: number, z: number) => Math.abs(x) < HG.X + 1 && Math.abs(z) < HG.Z + 1;
  b.terrain(
    -304,
    -224,
    304,
    224,
    c.lite ? 8 : 4,
    () => 0,
    (x, z) => mul(apron, 0.85 + 0.25 * Math.abs(Math.sin(x * 0.11) * Math.sin(z * 0.09))),
    (x, z) => !inShell(x, z),
  );
  // the markings, painted on it as lines of their own width (they were whole cells of the ground: orange smears):
  // lead-in lines from the door and to each stand, stand boxes, a red hold bar, the apron's edge line
  const stripe = (x0: number, z0: number, x1: number, z1: number, col: V3) =>
    b.quad([x0, 0.03, z0], [x1, 0.03, z0], [x1, 0.03, z1], [x0, 0.03, z1], col, [0, 1, 0], { sub: 8 });
  stripe(HG.X + 1.5, -0.45, 268, 0.45, paintY);
  for (const [px, pz] of PARKED.slice(0, 3)) {
    stripe(HG.X + 8, pz - 0.4, px + 30, pz + 0.4, paintY);
    for (const s of [-1, 1]) {
      stripe(px + s * 24 - 0.2, pz - 22, px + s * 24 + 0.2, pz + 22, paintW);
      stripe(px - 24, pz + s * 22 - 0.2, px + 24, pz + s * 22 + 0.2, paintW);
    }
  }
  stripe(267.4, -200, 268.6, 200, paintR);
  for (const s of [-1, 1]) stripe(-295, s * 215 - 0.3, 295, s * 215 + 0.3, paintY);
  b.terrain(
    -760,
    -760,
    760,
    760,
    20,
    () => -0.14,
    (x, z) => mul(grass, 0.8 + 0.4 * Math.abs(Math.sin(x * 0.02 + z * 0.013))),
    (x, z) => !onApron(x, z) || !inShell(x, z),
  );
  // the runway and the taxiways as slabs with their own edges and paint (they were cells of the field: black smears)
  const tarmac = as("yard", [0.13, 0.132, 0.135]);
  const slab = (x0: number, z0: number, x1: number, z1: number, h = -0.02) =>
    b.quad([x0, h, z0], [x1, h, z0], [x1, h, z1], [x0, h, z1], tarmac, [0, 1, 0], { sub: 40 });
  slab(-760, RWY - 26, 760, RWY + 26);
  slab(-760, TAXI - 12, 760, TAXI + 12);
  slab(288, TAXI + 12, 312, 560);
  slab(-100, TAXI + 12, -76, -218);
  for (const s of [-1, 1]) {
    stripe(-750, RWY + s * 23.2, 750, RWY + s * 23.2 + 0.9, paintW);
    stripe(-760, TAXI + s * 11, 760, TAXI + s * 11 + 0.3, paintY);
    // thresholds, touchdown bars, the numbers
    for (let k = 0; k < 6; k++)
      for (const e of [-1, 1])
        stripe(
          Math.min(s * 700, s * 730),
          RWY + e * (3 + k * 3.2),
          Math.max(s * 700, s * 730),
          RWY + e * (3 + k * 3.2) + 1.7,
          paintW,
        );
    for (const u of [560, 480])
      for (const e of [-1, 1])
        stripe(Math.min(s * u, s * (u - 24)), RWY + e * 8, Math.max(s * u, s * (u - 24)), RWY + e * 8 + 3, paintW);
  }
  for (let x = -640; x < 640; x += 60) stripe(x, RWY - 0.45, x + 34, RWY + 0.45, paintW);
  stripe(-760, TAXI - 0.15, 760, TAXI + 0.15, paintY);
  stripe(299.85, TAXI + 12, 300.15, 560, paintY);
  // runway (edge, centreline), taxiway (blue edges, green centre), approach strobes
  for (let x = -740; x <= 740; x += 30)
    for (const s of [-1, 1]) lights.push({ p0: [x, 0.5, RWY + s * 24], col: mul(lin("#fff4e0"), 2.2), size: 0.5 });
  for (let x = -740; x <= 740; x += 15) lights.push({ p0: [x, 0.3, RWY], col: mul(lin("#ffffff"), 1.4), size: 0.35 });
  for (let x = -740; x <= 740; x += 25)
    for (const s of [-1, 1]) lights.push({ p0: [x, 0.4, TAXI + s * 12], col: mul(lin("#3a7aff"), 2.5), size: 0.45 });
  for (let x = -740; x <= 740; x += 15) lights.push({ p0: [x, 0.3, TAXI], col: mul(lin("#30ff60"), 1.5), size: 0.35 });
  for (let z = TAXI; z <= 300; z += 22)
    for (const s of [-1, 1]) lights.push({ p0: [300 + s * 12, 0.4, z], col: mul(lin("#3a7aff"), 2.5), size: 0.45 });
  for (let k = 0; k < 10; k++)
    lights.push({
      p0: [-760 - k * 30, 1, RWY],
      col: mul(lin("#ffffff"), 6),
      size: 1.2,
      blink: 1,
      duty: 0.08,
      phase: -k * 0.06,
    });
  // the control tower north-east: shaft, lit cab with mullions, roof, beacon
  const T = { x: 330, z: 250 };
  // (floods round its foot, a wash under the cab: it stood black against the hills)
  for (const [dx, dz] of [
    [-22, -14],
    [16, -22],
    [-14, 22],
  ])
    lamps.push({ p: [T.x + dx, 3, T.z + dz], col: mul(flood, 9), r: 20 });
  for (const [dx, dz] of [
    [-16, -10],
    [10, -16],
  ])
    lamps.push({ p: [T.x + dx, 50, T.z + dz], col: mul(flood, 3), r: 10 });
  b.lathe(
    T.x,
    T.z,
    [
      [7, 0],
      [5, 58],
      [9, 60],
    ],
    16,
    as("concrete", [0.46, 0.45, 0.42]),
  );
  b.lathe(
    T.x,
    T.z,
    [
      [9, 60],
      [10, 66],
    ],
    12,
    [0.9, 0.95, 0.95],
    { fac: [wall("curtain"), 9] },
  );
  for (let k = 0; k < 12; k++) {
    const a = (k / 12) * Math.PI * 2;
    b.bar(
      [T.x + Math.cos(a) * 9.1, 60, T.z + Math.sin(a) * 9.1],
      [T.x + Math.cos(a) * 10.1, 66, T.z + Math.sin(a) * 10.1],
      0.12,
      lin("#2a3032"),
      true,
    );
  }
  b.lathe(
    T.x,
    T.z,
    [
      [10.5, 66],
      [0.1, 68],
    ],
    12,
    as("zinc", [0.36, 0.37, 0.38]),
  );
  // the gallery under the cab, aerials on its roof
  b.lathe(T.x, T.z, [[10.4, 58.6], [10.4, 59], [9, 59.1]], 16, as("concrete", [0.5, 0.49, 0.46])); // prettier-ignore
  for (const [ax, az, h] of [
    [3, 2, 6],
    [-3, 1, 4.5],
    [0, -3, 3.4],
  ])
    // prettier-ignore
    b.bar([T.x + ax, 67, T.z + az], [T.x + ax, 67 + h, T.z + az], 0.08, as("steel", [0.5, 0.5, 0.5]));
  b.box(T.x - 14, 0, T.z, 26, 7, 20, 0, [0.95, 0.95, 0.95], {
    fac: [wall("ribbon"), 4],
    top: as("membrane", [0.36, 0.36, 0.35]),
  });
  lights.push({ p0: [T.x, 70, T.z], col: [0.3, 3, 0.6], size: 1.8, blink: 0.6, duty: 0.25 });
  lights.push({ p0: [T.x, 70, T.z], col: [3, 3, 3], size: 1.8, blink: 0.6, duty: 0.25, phase: 0.5 });
  // the terminal north: a long glazed hall, a roof lip, jet bridges reaching to the stands
  b.box(140, 0, 300, 260, 16, 40, 0, [0.95, 0.96, 0.97], {
    fac: [wall("curtain"), 81],
    top: as("zinc", [0.3, 0.31, 0.32]),
  });
  b.box(140, 16, 300, 268, 1.1, 50, 0, as("zinc", [0.5, 0.51, 0.52]));
  for (let x = 14; x <= 266; x += 18) {
    b.bar([x, 0, 274.6], [x, 16, 276.5], 0.28, as("steel", [0.42, 0.43, 0.44]));
    b.box(x, 17.1, 304, 7, 1.5, 5, 0, as("tank", [0.46, 0.47, 0.46]), { sub: 60 });
  }
  b.box(140, 0, 278, 260, 4.5, 2, 0, lin("#5a6068"), { fac: [Win.Shops, 82], faces: "z" });
  for (const x of [40, 110, 180, 250]) {
    // a jet bridge: a clad tunnel with a glazed strip, a rotunda at its root, the cab on its wheeled column
    const skin = as("clad", [0.5, 0.52, 0.53]);
    b.box(x, 4, 266, 3.4, 3.2, 22, 0, skin);
    for (const e of [-1, 1])
      b.box(x + e * 1.72, 5, 266, 0.06, 1.3, 20, 0, [0.9, 0.92, 0.94], {
        fac: [wall("curtain"), x + e],
        faces: e > 0 ? "X" : "x",
      });
    b.lathe(x, 277, [[2.8, 0], [2.8, 7.8], [3.1, 7.9], [3.1, 8.3], [0.1, 8.7]], 14, skin); // prettier-ignore
    b.box(x, 3.7, 254, 5, 3.9, 4, 0.2, mul(skin, 0.8));
    b.box(x, 0, 257, 0.8, 4, 0.8, 0, as("steel", [0.5, 0.36, 0.05]));
    b.box(x, 0.2, 257, 3.4, 0.9, 1, 0, as("steel", [0.05, 0.05, 0.05]));
  }
  // other hangars along the apron edge, their doors lit
  for (const [x, z, w] of [
    [-300, 30, 90],
    [-300, 150, 70],
    [-40, -250, 80],
  ] as const) {
    const facing = z < -200 ? "Z" : "X";
    // clad walls on a block dado, a low arched roof of sheets with its end walls, a gutter, downpipes
    const X = facing === "Z",
      W = X ? w : 60,
      D = X ? 50 : w,
      cl = as(
        "clad",
        (
          [
            [0.24, 0.29, 0.3],
            [0.33, 0.31, 0.25],
            [0.2, 0.27, 0.24],
          ] as V3[]
        )[Math.abs(x + z) % 3],
      ),
      trim = mul(cl, 0.45);
    b.box(x, 0, z, W + 0.5, 3.4, D + 0.5, 0, [0.9, 0.9, 0.88], { fac: [ground("service"), w], faces: "xXzZ" });
    b.box(x, 3.4, z, W, 22.6, D, 0, cl, { faces: "xXzZ" });
    b.box(x, 3.3, z, W + 0.9, 0.35, D + 0.9, 0, trim);
    b.box(x, 25.6, z, W + 1.4, 0.6, D + 1.4, 0, trim, { faces: "xXzZ" });
    const span = X ? W : D,
      long = X ? D : W,
      arc = (k: number): [number, number] => [(k / 5) * (span / 2 + 0.6), 26 + 6 * (1 - (k / 5) ** 2)];
    for (let k = -5; k < 5; k++) {
      const [u0, y0] = arc(k),
        [u1, y1] = arc(k + 1);
      const P = (u: number, y: number, v: number): V3 => (X ? [x + u, y, z + v] : [x + v, y, z + u]);
      const l = long / 2 + 0.6;
      b.quad(P(u0, y0, -l), P(u0, y0, l), P(u1, y1, l), P(u1, y1, -l), as("clad", [0.3, 0.31, 0.31]), [0, 1, 0]);
      for (const s of [-1, 1])
        b.quad(
          P(u0, 25.8, (s * long) / 2),
          P(u1, 25.8, (s * long) / 2),
          P(u1, y1, (s * long) / 2),
          P(u0, y0, (s * long) / 2),
          cl,
          X ? [0, 0, s] : [s, 0, 0],
        );
    }
    // the doors: ribbed leaves, one slid open on the lit bay, a strip of wired glass over them
    // (the open bay: a dim hall, its high-bay lamps along the back)
    const bay: V3 = [0.055, 0.07, 0.075];
    const leaves = 5;
    for (let k = 0; k < leaves; k++) {
      const lw = (w * 0.8) / leaves,
        o = (k - (leaves - 1) / 2) * lw;
      const open = k === 1;
      const col = open ? bay : ([0.42, 0.44, 0.44] as V3);
      const h = open ? 15 : 16.5;
      if (facing === "X")
        b.box(x + 30.1 + (k % 2) * 0.5, 0, z + o, 0.3, h, lw - 0.3, 0, col, {
          emit: open,
          faces: "X",
          ...(open ? {} : { fac: [Steel.Door, 70 + k] as [number, number] }),
        });
      else
        b.box(x + o, 0, z + 25.1 + (k % 2) * 0.5, lw - 0.3, h, 0.3, 0, col, {
          emit: open,
          faces: "Z",
          ...(open ? {} : { fac: [Steel.Door, 70 + k] as [number, number] }),
        });
      if (facing === "X") b.box(x + 30.1, 17.4, z + o, 0.2, 2, lw - 0.8, 0, mul(bay, 0.7), { emit: true, faces: "X" });
      else b.box(x + o, 17.4, z + 25.1, lw - 0.8, 2, 0.2, 0, mul(bay, 0.7), { emit: true, faces: "Z" });
    }
  }
  // service vehicles round the stands: tugs, a fuel bowser, a stairs truck, baggage carts, amber beacons
  const vehicle = (x: number, z: number, yaw: number, kind: "tug" | "fuel" | "stairs" | "carts") => {
    const cy = Math.cos(yaw),
      sy = Math.sin(yaw);
    const at = (u: number, v: number): [number, number] => [x + u * cy + v * sy, z - u * sy + v * cy];
    const V = (u: number, h: number, v: number): V3 => [at(u, v)[0], h, at(u, v)[1]];
    const bx = (u: number, h: number, v: number, w: number, hh: number, d: number, col: V3) => {
      const [px, pz] = at(u, v);
      b.box(px, h, pz, w, hh, d, yaw, col, { sub: 60 });
    };
    const yel = as("tank", [0.62, 0.4, 0.03]),
      wht = as("tank", [0.62, 0.62, 0.59]),
      glass = as("galv", [0.03, 0.045, 0.055]),
      gear = as("steel", [0.08, 0.085, 0.09]);
    const wheels = (vs: number[], hw: number, r: number) => {
      for (const v of vs)
        for (const s of [-1, 1])
          b.tube(V(s * (hw - 0.3), r, v), V(s * hw, r, v), r, 10, as("none", [0.025, 0.025, 0.027]), { caps: true });
    };
    // a cab: painted below, glass between its posts, a roof
    const cabin = (v: number, w: number, d: number, h0: number, col: V3) => {
      bx(0, h0, v, w, 0.75, d, col);
      bx(0, h0 + 0.75, v, w - 0.12, 0.8, d - 0.14, glass);
      for (const u of [-1, 1])
        for (const q of [-1, 1]) bx((u * (w - 0.1)) / 2, h0 + 0.75, v + (q * (d - 0.1)) / 2, 0.12, 0.8, 0.12, col);
      bx(0, h0 + 1.55, v, w, 0.12, d, col);
    };
    if (kind === "tug") {
      wheels([-1.6, 1.6], 1.35, 0.52);
      bx(0, 0.45, 0, 2.5, 0.75, 5, yel);
      bx(0, 1.2, 1.2, 2.3, 0.16, 2.4, mul(yel, 0.85));
      cabin(-1.4, 2.1, 1.7, 1.2, yel);
      bx(0, 0.5, 2.7, 2.6, 0.45, 0.35, gear);
      b.bar(V(0, 0.5, 2.8), V(0, 0.4, 5.6), 0.07, yel);
    } else if (kind === "fuel") {
      wheels([4, -1.8, -3.4], 1.3, 0.5);
      bx(0, 0.6, 0, 1.2, 0.35, 10, gear);
      cabin(4.1, 2.5, 2, 0.75, wht);
      b.tube(V(0, 2.2, -4.8), V(0, 2.2, 2.6), 1.2, 16, wht, { caps: true });
      for (const v of [-4.2, -2, 0.2, 2.2]) b.tube(V(0, 2.2, v - 0.05), V(0, 2.2, v + 0.05), 1.23, 16, gear);
      bx(0, 3.36, -1, 0.6, 0.1, 6, as("galv", [0.4, 0.4, 0.4]));
      for (const u of [-1, 1]) bx(u * 1.22, 0.7, -0.9, 0.12, 0.6, 3, as("tank", [0.5, 0.06, 0.03]));
    } else if (kind === "stairs") {
      wheels([-2, 2], 1.2, 0.45);
      bx(0, 0.5, 0, 2.2, 0.45, 6.4, wht);
      cabin(-2.4, 2.1, 1.5, 0.95, wht);
      for (let k = 0; k < 14; k++)
        bx(0, 1 + k * 0.28, -1.4 + k * 0.32, 1.5, 0.06, 0.34, as("galv", [0.42, 0.43, 0.44]));
      for (const u of [-0.8, 0.8]) {
        b.bar(V(u, 0.9, -1.6), V(u, 4.7, 2.9), 0.09, wht);
        b.bar(V(u, 2, -1.6), V(u, 5.8, 2.9), 0.04, wht);
        b.bar(V(u, 4.7, 4.1), V(u, 0.9, 2.8), 0.07, gear);
        for (let k = 0; k <= 5; k++)
          b.bar(V(u, 1 + k * 0.72, -1.4 + k * 0.85), V(u, 2.1 + k * 0.72, -1.4 + k * 0.85), 0.025, wht);
      }
      bx(0, 4.7, 3.6, 1.8, 0.1, 1.5, as("galv", [0.42, 0.43, 0.44]));
    } else
      for (let k = 0; k < 3; k++) {
        const v0 = k * 3.5;
        for (const q of [-0.9, 0.9])
          for (const s of [-1, 1])
            b.tube(V(s * 0.6, 0.24, v0 + q), V(s * 0.78, 0.24, v0 + q), 0.24, 8, as("none", [0.025, 0.025, 0.027]), {
              caps: true,
            });
        bx(0, 0.42, v0, 1.6, 0.12, 2.8, gear);
        b.bar(V(0, 0.45, v0 + 1.4), V(0, 0.45, v0 + 2.1), 0.05, gear);
        for (let q = 0; q < 8; q++)
          bx((R() - 0.5) * 0.9, 0.54 + (q > 4 ? 0.4 : 0), v0 + (R() - 0.5) * 2, 0.45, 0.3 + R() * 0.14, 0.7, as("render", ([[0.05, 0.06, 0.1], [0.3, 0.05, 0.04], [0.05, 0.05, 0.05], [0.12, 0.2, 0.22], [0.36, 0.28, 0.16]] as V3[])[Math.floor(R() * 5)])); // prettier-ignore
        for (const u of [-0.76, 0.76])
          for (const q of [-1.35, 1.35]) b.bar(V(u, 0.5, v0 + q), V(u, 1.75, v0 + q), 0.03, gear);
        bx(0, 1.75, v0, 1.75, 0.06, 2.95, as("render", [0.08, 0.2, 0.3]));
      }
    lights.push({
      p0: [x, kind === "fuel" ? 3.8 : 2.6, z],
      col: [3, 1.6, 0.1],
      size: 0.5,
      blink: 1.2,
      duty: 0.4,
      phase: R(),
    });
  };
  vehicle(150, 0, Math.PI / 2, "tug");
  vehicle(190, 22, 0.1, "fuel");
  vehicle(166, -16, 0.4, "stairs");
  vehicle(150, -128, Math.PI / 2, "carts");
  vehicle(200, 92, -0.3, "tug");
  vehicle(125, 60, 1.2, "carts");
  // flood masts, their heads and cones
  const coneList = [...H.cones];
  for (const p of masts) {
    b.bar([p[0], 0, p[2]], [p[0], p[1], p[2]], 0.34, as("galv", [0.38, 0.39, 0.4]));
    b.box(p[0], 0, p[2], 2.2, 1.1, 2.2, 0, as("concrete", [0.5, 0.42, 0.1]));
    b.box(p[0], p[1], p[2], 3.4, 0.6, 1.4, 0, as("galv", [0.34, 0.35, 0.36]));
    b.box(p[0], p[1] - 0.05, p[2], 2.6, 0.05, 1.0, 0, [3, 3.2, 3.4], { emit: true, faces: "y" });
    if (!c.lite)
      coneList.push({ p: [p[0], p[1] - 0.1, p[2]], w: 2.6, d: 1.0, h: p[1], spread: 16, col: [0.008, 0.01, 0.012] });
  }
  // the airport's lights and the town beyond
  for (let i = 0; i < 220; i++) {
    const a = R() * Math.PI * 2,
      r = 520 + R() * 200;
    lights.push({
      p0: [Math.cos(a) * r, 1 + R() * 10, Math.sin(a) * r],
      col: mul(lin(R() < 0.7 ? "#ffc080" : "#d0e8ff"), 1.3),
      size: 0.9,
    });
  }
  skyline(b, { n: c.lite ? 24 : 44, r0: 650, r1: 780, h: [14, 90], seed: 41 }, lights);
  works(b, { n: c.lite ? 8 : 14, r0: 560, r1: 640, seed: 43, a0: 2.4, a1: 4.2 }, lights);
  const mat = envMaterial(c.air, c.time);
  mat.uniforms.bkLamp.value = 1;
  root.add(...b.meshes(mat));
  root.add(labels(H.labels, c.air));
  root.add(glazing(H.glass, c.air, [0.012, 0.05, 0.06], [0.05, 0.16, 0.18]));
  if (coneList.length) root.add(cones(coneList, c.air));
  root.add(horizonGlow(c.th));
  // parked jets (instanced) and one taxiing past on the parallel taxiway with nav lights and strobes
  const jets = jetMesh(JET, c.air, PARKED.length, b);
  PARKED.forEach(([x, z, yaw, s], i) => {
    const m = new THREE.Matrix4().compose(
      new THREE.Vector3(x, 0, z),
      new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw),
      new THREE.Vector3(s, s, s),
    );
    jets.setMatrixAt(i, m);
  });
  root.add(jets);
  const taxi = new THREE.Group();
  taxi.userData.moves = true;
  const tj = jetMesh(JET, c.air, 1, b);
  tj.setMatrixAt(0, new THREE.Matrix4().makeScale(1.2, 1.2, 1.2));
  taxi.add(tj);
  taxi.add(
    sparks(
      [
        { p0: [-18, 3.3, 2], col: [3, 0.1, 0.05], size: 0.6 },
        { p0: [18, 3.3, 2], col: [0.1, 3, 0.2], size: 0.6 },
        { p0: [0, 1.2, 17], col: mul(lin("#fff4d8"), 4), size: 1.0 },
        { p0: [0, 11.5, -16], col: [3, 3, 3], size: 0.8, blink: 1, duty: 0.08 },
        { p0: [0, 4.5, 0], col: [3, 0.1, 0.05], size: 0.6, blink: 1.1, duty: 0.3, phase: 0.4 },
      ],
      c.air,
      c.time,
    ),
  );
  root.add(taxi);
  root.add(sparks(lights, c.air, c.time));
  root.add(
    ranges(
      [
        { r: 850, y0: -18, h: 120, len: 1100, off: 0.7, haze: 0.15 },
        { r: 895, y0: 0, h: 190, len: 1600, off: 0.25, haze: 0.35 },
      ],
      c.air,
      { light: [0.05, 0.07, 0.085] },
    ),
  );
  const update = (t: number) => {
    // west to east along the taxiway over 70 s, then a pause off-screen
    const u = ((t + 20) % 90) / 70;
    const x = -760 + Math.min(1, u) * 1520;
    taxi.position.set(x, 0, TAXI);
    taxi.rotation.y = Math.PI / 2;
    taxi.visible = u <= 1;
  };
  update(0);
  return { root, update };
}

/** The airfield's lit air on the horizon: a band of glow all round, strongest to the east where the apron's floods
 * are, fading up into the dark sky. From the floor the 12 m wall hides the apron itself, so this is what the open
 * doorway shows (it was a white blob on black). Opaque, behind the far ridge. */
function horizonGlow(th: { skyTop: string }): THREE.Mesh {
  const top = lin(th.skyTop);
  // (height at the ring's radius: 0, 3, 8, 18 and 38 degrees up from the hangar)
  const stops: [number, V3][] = [
    [-20, [0.1, 0.2, 0.25]],
    [47, [0.07, 0.15, 0.2]],
    [127, [0.04, 0.09, 0.13]],
    [294, [0.018, 0.042, 0.064]],
    [700, top],
  ];
  const pos: number[] = [],
    col: number[] = [];
  const N = 48,
    R = 905;
  const at = (i: number, k: number) => {
    const a = (i / N) * Math.PI * 2;
    const f = 0.3 + 0.7 * Math.max(0, Math.cos(a)) ** 2;
    const [y, c] = stops[k];
    pos.push(Math.cos(a) * R, y, Math.sin(a) * R);
    col.push(top[0] + (c[0] - top[0]) * f, top[1] + (c[1] - top[1]) * f, top[2] + (c[2] - top[2]) * f);
  };
  for (let i = 0; i < N; i++)
    for (let k = 0; k < stops.length - 1; k++) {
      at(i, k);
      at(i + 1, k);
      at(i + 1, k + 1);
      at(i, k);
      at(i + 1, k + 1);
      at(i, k + 1);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  g.computeBoundingSphere();
  const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, fog: false }));
  // (gives way to the sky itself as the night ends)
  m.userData.day = "fade";
  return m;
}

/** Decoded jet geometry (shared by every instance), its texture, and an instanced mesh lit like the surroundings: a
 * hemisphere (inside the hangar's fill / the apron's floods by height) and the model's albedo. */
let jetGeo: THREE.BufferGeometry | null = null;
const jetTex = { value: null as THREE.Texture | null };
function jetMesh(m: MeshModel, a: Air, n: number, b: Builder): THREE.InstancedMesh {
  if (!jetGeo) {
    const { pos, nrm, uv, idx } = meshArrays(m);
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    g.setAttribute("normal", new THREE.BufferAttribute(nrm, 3));
    g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    g.computeBoundingSphere();
    jetGeo = g;
  }
  jetTex.value = null;
  // (the parked jet's own atlas, the same way up: it was turned over, which put every panel on the wrong part)
  if (typeof document !== "undefined")
    void loadImage(`models/arena/${m.tex}.webp`, { srgb: true, aniso: 4, arena: true })
      .then((t) => (jetTex.value = t))
      .catch(() => undefined);
  const sky = b.light([0, 10, 0], [0, 1, 0]);
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      ...airUniforms(a),
      ...DAY_U,
      map: jetTex,
      sky: { value: new THREE.Vector3(...sky) },
      flood: { value: new THREE.Vector3(...mul(lin("#d8e8ff"), 0.9)) },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv; varying vec3 vN; varying vec3 vW;
      void main() {
        vUv = uv;
        mat4 m = modelMatrix;
        #ifdef USE_INSTANCING
        m = m * instanceMatrix;
        #endif
        vN = normalize(mat3(m) * normal);
        vec4 w = m * vec4(position, 1.0); vW = w.xyz;
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 fogCol; uniform vec3 hazeCol; uniform float fogDensity;
      uniform sampler2D map; uniform vec3 sky; uniform vec3 flood;
      varying vec2 vUv; varying vec3 vN; varying vec3 vW;
      ${DAY_GLSL}
      ${DAY_ON_GLSL}
      void main() {
        vec3 alb = texture2D(map, vUv).rgb * 0.8;
        vec3 n = normalize(vN);
        // apron floods from above-front, the moon and sky, ground bounce
        float up = 0.5 + 0.5 * n.y;
        vec3 L = sky * up + flood * (0.35 * max(0.0, dot(n, normalize(vec3(-0.6, 0.7, 0.2)))) + 0.12 * up);
        L = mix(dayOn(n) + flood * 0.25 * up * dyLamp.x, L, dyKey.w);
        vec3 c = alb * L;
        // a hint of clear-coat sheen from the floods
        vec3 v = normalize(cameraPosition - vW);
        c += mix(dySky, flood, dyKey.w) * 0.08 * pow(1.0 - max(dot(n, v), 0.0), 4.0);
        float d = length(vW - cameraPosition);
        float f = 1.0 - exp(-fogDensity * max(d - 8.0, 0.0));
        gl_FragColor = vec4(mix(c, mix(fogCol, hazeCol, smoothstep(120.0, 600.0, d)), f), 1.0);
      }`,
  });
  const im = new THREE.InstancedMesh(jetGeo, mat, n);
  im.frustumCulled = false;
  return im;
}
