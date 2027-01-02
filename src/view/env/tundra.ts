// Tundra's surroundings: the ice hall stands in a snowy valley at night. Snowfields rising to wooded hills, a frozen
// lake east of the hall with ice-fishing huts and a lit shore path, a timber lodge west with warm windows and chimney
// smoke, a gondola line climbing the west hill (cabins moving), three ranges of snow-capped mountains behind (rings),
// a low moon, an aurora and gentle snow outside the hall's open ends.
import * as THREE from "three";
import type { EnvCtx, Surround } from "../surround.ts";
import { snowfall } from "./snow.ts";
import { noiseTexture } from "../noise.ts";
import lightsJson from "../../../data/lights.json" with { type: "json" };
import { FIRES } from "../../sim/arenas/lodgeDress.ts";
import { HE as LODGE_X, HN as LODGE_Z, mountain } from "../../sim/arenas/lodge.ts";
import {
  airUniforms,
  Builder,
  cones,
  envGroup,
  envMaterial,
  lin,
  mul,
  puffs,
  rng,
  sparks,
  Steel,
  type Spark,
  type V3,
  HASH_GLSL,
} from "./kit.ts";
import { as, ENV_GLSL, envL, envUniforms } from "./envTex.ts";
import { pines, ranges, type Tree } from "./ranges.ts";
import { liftCars, liftRoute, liftWorks } from "./lift.ts";
import { SLOPE } from "../slideState.ts";
import { flames } from "./flames.ts";
import { ridgePlumes, roofMasts } from "./tundraBanks.ts";
import { DAY_GLSL, DAY_ON_GLSL, DAY_U } from "../day/relight.ts";

const HX = LODGE_X + 4,
  HZ = LODGE_Z + 4;
const LAKE = { x: -255, z: -20, rx: 85, rz: 125 };
const LODGE = { x: -205, z: -60 };
const LIFT = { a: [92.6, 0, -1] as V3, b: [470, 0, -190] as V3 };
/** Buttresses, ribs and hollows on the mountain's flanks: folds that run down the slope, smaller ones across them. */
const fold = (v: number) => 1 - Math.abs((((v % 2) + 2) % 2) - 1);
function ribs(x: number, d: number): number {
  const w = x + 9 * Math.sin(d * 0.031 + x * 0.01) + 4 * Math.sin(d * 0.083);
  return (
    15 * (fold(w * 0.021 + 0.3) ** 1.4 - 0.5) +
    7 * (fold(w * 0.057 + 0.13 * Math.sin(d * 0.05)) ** 1.3 - 0.5) +
    3 * (fold(d * 0.05 + w * 0.02) - 0.5)
  );
}

function noise(x: number, z: number): number {
  return (
    Math.sin(x * 0.013 + Math.sin(z * 0.011) * 1.7) * 0.5 +
    Math.sin(z * 0.017 + x * 0.006) * 0.35 +
    Math.sin((x + z) * 0.041) * 0.15
  );
}
/** Ground height: flat round the hall, rising into hills; the lake a flat basin; the west hill under the lift. */
function height(x: number, z: number): number {
  const dx = Math.max(0, Math.abs(x) - HX - 20),
    dz = Math.max(0, Math.abs(z) - HZ - 20);
  const d = Math.hypot(dx, dz);
  let h = Math.min(1, d / 320) ** 1.8 * 95 + noise(x, z) * Math.min(1, d / 80) * 14;
  // west hill: up to the top station
  const t = Math.hypot(x - LIFT.b[0], z - LIFT.b[2]);
  h += Math.max(0, 1 - t / 330) ** 1.5 * 210;
  const l = Math.hypot((x - LAKE.x) / LAKE.rx, (z - LAKE.z) / LAKE.rz);
  if (l < 1.6) h = THREE.MathUtils.lerp(-1.5, h, THREE.MathUtils.smoothstep(l, 0.98, 1.6));
  if (z > HZ - 2) {
    const m = mountain(-x, z),
      d = z - LODGE_Z,
      a = Math.abs(x);
    // (the gully and the bowl are swept smooth)
    const S = THREE.MathUtils.smoothstep;
    const rough = S(a, 44 + 30 * S(d, 105, 165), 86 + 26 * S(d, 105, 165)) * S(d, 10, 60);
    h = THREE.MathUtils.lerp(h, m.y + ribs(x, d) * rough * (1 - 0.6 * S(d, 180, 260)), m.k);
  }
  return h;
}

export function tundra(c: EnvCtx): Surround {
  const root = envGroup();
  // moonlit air: far snow and ridges melt into a blue-grey, not into black; the hall's fog thinned outside
  // (thinner again in quality pass 2: at 0.75 the hills 300 m out were two thirds haze, a flat navy with black pines)
  c.air.haze = lin("#33456a");
  const moonDir: V3 = c.th.sky?.moon?.dir ?? [-0.82, 0.5, 0.28];
  const lodgeLamps = [
    { p: [LODGE.x + 12, 4, LODGE.z] as V3, col: mul(lin("#ffa850"), 4), r: 6 },
    { p: [LODGE.x - 4, 3, LODGE.z - 24] as V3, col: mul(lin("#ffa850"), 2.5), r: 5 },
  ];
  const shoreLamps: { p: V3; col: V3; r: number }[] = [];
  for (let i = 0; i < 10; i++) {
    const a = Math.PI * 0.62 + (i / 9) * Math.PI * 0.76;
    const x = LAKE.x + Math.cos(a) * LAKE.rx * 1.08,
      z = LAKE.z + Math.sin(a) * LAKE.rz * 1.08;
    shoreLamps.push({ p: [x, height(x, z) + 5, z], col: mul(lin("#ffc888"), 3), r: 4 });
  }
  const b = new Builder({
    // (quality pass 2: the moon on the pines, roofs and huts at the strength the snowfield's shader gives the snow,
    // and a sky fill that is a light, not a navy tint: kit lin() squares a colour, so these hexes are pale. They were
    // black cut-outs on a saturated blue field)
    sky: lin("#aab4c8"),
    ground: lin("#969ca8"),
    key: { dir: moonDir, col: lin("#f0f4ff") },
    lamps: [...lodgeLamps, ...shoreLamps],
    // (the faces a player sees are mostly the shaded ones: the moon is behind the lodge and the west hill)
    fill: lin("#86969c"),
  });
  const snow = lin("#dfe8f4"),
    ice = as("render", lin("#c4d2e2"));
  const inLake = (x: number, z: number) => Math.hypot((x - LAKE.x) / LAKE.rx, (z - LAKE.z) / LAKE.rz) < 0.97;
  const nearHall = (x: number, z: number) => Math.abs(x) < HX + 2 && Math.abs(z) < HZ + 2;
  root.add(snowTerrain(c, b, moonDir, nearHall));
  // snow banked against the outside of the walls (from above there was a dark gap between them and the snowfield)
  {
    const bank = as("snow", mul(snow, 0.92)),
      X0 = HX,
      Z0 = HZ,
      X1 = HX + 18,
      Z1 = HZ + 18;
    const run = (a: V3, bb: V3, cc: V3, d: V3) => b.quad(a, bb, cc, d, bank, [0, 1, 0], { sub: 9 });
    for (const s of [-1, 1]) {
      const n = 8;
      for (let i = 0; i < n; i++) {
        const lift = (k: number) => 2.7 + 0.7 * Math.sin(k * 1.9 + s) + 0.4 * Math.sin(k * 4.3);
        const at = (h: number, k: number) => -h + (2 * h * k) / n;
        if (s < 0) run([at(X0, i), lift(i), s * Z0], [at(X0, i + 1), lift(i + 1), s * Z0], [at(X1, i + 1), -0.2, s * Z1], [at(X1, i), -0.2, s * Z1]); // prettier-ignore
        run([s * X0, lift(i), at(Z0, i)], [s * X0, lift(i + 1), at(Z0, i + 1)], [s * X1, -0.2, at(Z1, i + 1)], [s * X1, -0.2, at(Z1, i)]); // prettier-ignore
      }
    }
  }
  // the frozen lake: snow-dusted ice, darker clear patches swept by the wind
  b.disc(LAKE.x, LAKE.z, LAKE.rx * 1.02, LAKE.rz * 1.02, -0.6, (x, z) => {
    // snow-dusted ice in the moonlight, darker clear lanes swept by the wind, drifts toward the shore
    const l = Math.hypot((x - LAKE.x) / LAKE.rx, (z - LAKE.z) / LAKE.rz);
    const clear = noise(x * 3.3, z * 2.9) > 0.35 ? 0.62 : 0.95 + 0.15 * noise(x * 9, z * 9);
    return mul(ice, (clear + (l > 0.8 ? (l - 0.8) * 1.5 : 0)) * 1.0);
  });
  // ice-fishing huts on the lake (lit doors / windows)
  const R = rng(31);
  const steelPipe = as("galv", [0.12, 0.125, 0.13]);
  for (let i = 0; i < 7; i++) {
    const a = R() * Math.PI * 2,
      r = 0.3 + R() * 0.5;
    const x = LAKE.x + Math.cos(a) * LAKE.rx * r,
      z = LAKE.z + Math.sin(a) * LAKE.rz * r;
    const col = as("timber", [lin("#b85a48"), lin("#5a86b0"), lin("#b0a058")][i % 3]);
    b.box(x, -0.6, z, 3, 2.4, 2.4, 0, col, { faces: "xXzZ" });
    void R();
    const lid = as("snow", [0.72, 0.77, 0.84]);
    for (const e of [-1, 1]) {
      b.quad([x - 1.8, 1.65, z + e * 1.5], [x + 1.8, 1.65, z + e * 1.5], [x + 1.8, 2.75, z], [x - 1.8, 2.75, z], lid, [
        0,
        1,
        e,
      ]);
      b.quad(
        [x + e * 1.5, 1.8, z - 1.2],
        [x + e * 1.5, 1.8, z + 1.2],
        [x + e * 1.5, 2.7, z],
        [x + e * 1.5, 2.7, z],
        col,
        [e, 0, 0],
      );
    }
    b.tube([x - 0.9, 2.2, z - 0.5], [x - 0.9, 3.4, z - 0.5], 0.1, 6, steelPipe);
    b.box(x + 1.51, 0, z, 0.02, 1.0, 0.7, 0, mul(lin("#ffb050"), 1.6), { emit: true, faces: "X" });
  }
  // the lodge: a two-storey timber hall under a steep snowy roof with closed gables, a stone chimney, a lit porch
  // facing the hall, warm windows (the lamps above light the snow round it)
  const wood = as("timber", lin("#b08e74")),
    roofC = as("snow", lin("#c8d4e4")),
    stone = as("ashlar", lin("#a8a49c"));
  const ly = height(LODGE.x, LODGE.z);
  const L = { w: 14, d: 40, h: 7.5, r: 6 };
  b.box(LODGE.x, ly - 2, LODGE.z, L.w, L.h + 2, L.d, 0, wood, { sub: 6 });
  // its windows: framed, with sills and shutters, two rows of them on the long sides, lit at dusk; log corners, a string
  const frame = as("timber", [0.5, 0.47, 0.4]),
    shut = as("timber", [0.07, 0.16, 0.12]),
    glow = mul(lin("#ffa850"), 0.62);
  const pane = (px: number, py: number, pz: number, nx: number, nz: number, k: number) => {
    const w = nx ? 0 : 1,
      d = nx ? 1 : 0;
    const box = (o: number, u: number, y: number, bw: number, bh: number, t: number, col: V3, emit = false) =>
      b.box(px + nx * o + w * u, y, pz + nz * o + d * u, w ? bw : t, bh, d ? bw : t, 0, col, { emit, sub: 1e3 });
    box(0, 0, py - 0.12, 1.55, 1.75, 0.16, frame);
    box(0.06, 0, py, 1.25, 1.5, 0.12, k % 3 === 1 ? [0.025, 0.03, 0.04] : glow, k % 3 !== 1);
    box(0.1, 0, py, 0.09, 1.5, 0.14, frame);
    box(0.1, 0, py + 0.95, 1.25, 0.08, 0.14, frame);
    for (const e of [-1, 1]) box(0.02, e * 1.12, py - 0.05, 0.62, 1.6, 0.12, shut);
    box(0.12, 0, py - 0.24, 1.9, 0.12, 0.4, as("snow", [0.8, 0.84, 0.9]));
  };
  for (const nx of [-1, 1])
    for (let i = 0; i < 9; i++)
      for (const row of [0, 1])
        if (row || nx < 0 || Math.abs(i - 4) > 1)
          pane(
            LODGE.x + (nx * L.w) / 2,
            ly + 1.2 + row * 3.4,
            LODGE.z - 16.8 + i * 4.2,
            nx,
            0,
            i * 2 + row * 5 + (nx > 0 ? 1 : 0),
          );
  for (const nz of [-1, 1])
    for (const row of [0, 1, 2])
      for (const u of row > 1 ? [0] : [-4, 0, 4])
        pane(LODGE.x + u, ly + 1.2 + row * 3.4, LODGE.z + (nz * L.d) / 2, 0, nz, u + row * 2 + 9);
  for (const sx of [-1, 1])
    for (const sz of [-1, 1])
      b.box(LODGE.x + (sx * L.w) / 2, ly - 1.5, LODGE.z + (sz * L.d) / 2, 0.8, L.h + 1.5, 0.8, 0, mul(wood, 0.6));
  b.box(LODGE.x, ly + 3.65, LODGE.z, L.w + 0.35, 0.3, L.d + 0.35, 0, mul(wood, 0.6), { faces: "xXzZ" });
  const ry = ly + L.h,
    x0 = LODGE.x - L.w / 2 - 1,
    x1 = LODGE.x + L.w / 2 + 1,
    z0 = LODGE.z - L.d / 2 - 1,
    z1 = LODGE.z + L.d / 2 + 1;
  for (const [xa, s] of [
    [x0, -1],
    [x1, 1],
  ] as const)
    b.quad([xa, ry - 0.6, z0], [xa, ry - 0.6, z1], [LODGE.x, ry + L.r, z1], [LODGE.x, ry + L.r, z0], roofC, [
      s,
      1.2,
      0,
    ]);
  for (const [zz, s] of [
    [z0 + 1, -1],
    [z1 - 1, 1],
  ] as const)
    b.quad(
      [x0 + 1, ry, zz],
      [x1 - 1, ry, zz],
      [LODGE.x, ry + L.r - 0.5, zz],
      [LODGE.x, ry + L.r - 0.5, zz],
      mul(wood, 0.8),
      [0, 0, s],
    );
  b.box(LODGE.x - 2, ly, LODGE.z + 12, 2.6, L.h + L.r + 4, 2.6, 0, stone);
  // porch: deck, posts, a lit doorway
  b.box(LODGE.x + L.w / 2 + 2, ly - 1, LODGE.z, 4, 1.4, 16, 0, mul(wood, 1.1));
  for (const z of [-7.5, 0, 7.5])
    b.bar(
      [LODGE.x + L.w / 2 + 3.7, ly, LODGE.z + z],
      [LODGE.x + L.w / 2 + 3.7, ly + 3.6, LODGE.z + z],
      0.14,
      mul(wood, 0.6),
      true,
    );
  b.box(LODGE.x + L.w / 2 + 2, ly + 3.6, LODGE.z, 4.4, 0.4, 17, 0, roofC);
  b.box(LODGE.x + L.w / 2 + 0.03, ly + 0.4, LODGE.z, 0.05, 2.4, 2.2, 0, mul(lin("#ffa850"), 1.4), {
    emit: true,
    faces: "X",
  });
  // the gondola: from the arena's own station on the deck up to the top station (lift.ts)
  const la = LIFT.a,
    lb: V3 = [LIFT.b[0], height(LIFT.b[0], LIFT.b[2]), LIFT.b[2]];
  const steel = lin("#2a2e36");
  const dir: V3 = [lb[0] - la[0], 0, lb[2] - la[2]];
  const dl = Math.hypot(dir[0], dir[2]);
  const side: V3 = [-dir[2] / dl, 0, dir[0] / dl];
  const yaw = Math.atan2(dir[0], dir[2]);
  for (const [p, n] of [[lb, 1]] as [V3, number][]) {
    // a station: a concrete base, timber and glass over it, the end the cabins come through open under a deep eave
    const f = n ? -1 : 1;
    const at = (u: number, v: number): [number, number] => [
      p[0] + u * Math.cos(yaw) + v * Math.sin(yaw),
      p[2] - u * Math.sin(yaw) + v * Math.cos(yaw),
    ];
    const bx = (u: number, h: number, v: number, w: number, hh: number, d: number, col: V3, faces?: string) => {
      const [x, z] = at(u, v);
      b.box(x, p[1] + h, z, w, hh, d, yaw, col, { faces, sub: 8, emit: col === glow });
    };
    const base = as("concrete", [0.4, 0.4, 0.4]),
      dark = as("timber", [0.1, 0.06, 0.04]);
    bx(0, -3, 0, 17, 5.2, 13, base);
    bx(0, 2.2, -f * 3.2, 16.4, 5, 6, wood);
    for (const u of [-8, -2.7, 2.7, 8]) bx(u, 2.2, f * 5.9, 0.4, 5, 0.4, dark);
    for (const u of [-8, 8]) for (const v of [-6, 0]) bx(u, 2.2, f * v, 0.5, 5, 0.5, dark);
    bx(0, 6.6, f * 5.9, 16.8, 0.6, 0.4, dark);
    // the windows round the hall, a bench rail along the platform, the wheel the rope turns on
    for (const e of [-1, 1])
      for (let q = 0; q < 2; q++) bx(e * 8.24, 3.6, -f * (1.9 + q * 2.6), 0.12, 2.1, 2, glow, e > 0 ? "X" : "x");
    for (let q = 0; q < 6; q++)
      bx(-6.8 + q * 2.7, 3.6, -f * 6.24, 2, 2.1, 0.12, q % 3 ? glow : [0.025, 0.03, 0.04], f > 0 ? "z" : "Z");
    for (const u of [-5.4, 0, 5.4]) bx(u, 3.1, f * 5.9, 2.4, 0.08, 0.1, dark);
    const [wx, wz] = at(0, f * 1.5);
    b.lathe(wx, wz, [[3.4, p[1] + 6], [3.6, p[1] + 6.2], [3.4, p[1] + 6.4]], 20, as("steel", [0.5, 0.36, 0.05])); // prettier-ignore
    b.bar([wx, p[1] + 2, wz], [wx, p[1] + 7, wz], 0.35, as("steel", [0.3, 0.31, 0.32]));
    // the roof: two snowy slopes over timber eaves
    const [ax, az] = [Math.cos(yaw), -Math.sin(yaw)];
    const R3 = (u: number, h: number, v: number): V3 => [at(u, v)[0], p[1] + h, at(u, v)[1]];
    for (const e of [-1, 1]) {
      b.quad(R3(e * 10, 7, -8.4), R3(e * 10, 7, 8.4), R3(0, 10.2, 8.4), R3(0, 10.2, -8.4), roofC, [e * ax, 2, e * az], {
        sub: 6,
      });
      b.quad(R3(e * 10, 6.7, -8.4), R3(e * 10, 6.7, 8.4), R3(e * 10, 7, 8.4), R3(e * 10, 7, -8.4), dark, [
        e * ax,
        0,
        e * az,
      ]);
      const g: V3 = [Math.sin(yaw) * e, 0, Math.cos(yaw) * e];
      b.quad(R3(-9.4, 6.9, e * 7.9), R3(9.4, 6.9, e * 7.9), R3(0, 10, e * 7.9), R3(0, 10, e * 7.9), wood, g);
    }
  }
  const lights: Spark[] = [];
  const route = liftRoute([lb[0] - 1.5 * Math.sin(yaw), lb[1] + 7.3, lb[2] - 1.5 * Math.cos(yaw)], height);
  liftWorks(b, route, lights);
  const lift = liftCars(route, c.air, c.lite);
  root.add(lift.root);
  works(b, lights);
  for (const L of [...shoreLamps, ...lodgeLamps]) lights.push({ p0: L.p, col: mul(lin("#ffd8a0"), 2.5), size: 1.2 });
  for (const L of shoreLamps) b.bar([L.p[0], L.p[1] - 6, L.p[2]], [L.p[0], L.p[1] - 0.2, L.p[2]], 0.12, steel, true);
  for (let i = 0; i < 40; i++) {
    const a = R() * Math.PI * 2,
      r = 330 + R() * 180;
    const x = Math.cos(a) * r,
      z = Math.sin(a) * r;
    if (inLake(x, z)) continue;
    lights.push({ p0: [x, height(x, z) + 2, z], col: mul(lin("#ffb060"), 1.2 + R()), size: 0.8 });
  }
  // the forest: pines on cards that turn to the view (ranges.ts), thick on the lower slopes, thinning up to a tree line
  const trees: Tree[] = [];
  const maxTrees = c.lite ? 1100 : 3200;
  for (let i = 0; i < 30000 && trees.length < maxTrees; i++) {
    const x = (R() * 2 - 1) * 552,
      z = (R() * 2 - 1) * 552;
    if (Math.abs(x) < HX + 30 && Math.abs(z) < HZ + 40) continue;
    if (Math.hypot((x - LAKE.x) / LAKE.rx, (z - LAKE.z) / LAKE.rz) < 1.15) continue;
    if (Math.hypot(x - LODGE.x, z - LODGE.z) < 34) continue;
    // (nothing stands in the avalanche's way)
    const dn = z - LODGE_Z,
      ax = Math.abs(x);
    const north = z > LODGE_Z - 10 && ax < 250;
    if (z > 0 && ax < 62 && z < LODGE_Z) continue;
    if (north && ax < 50 + 8 * noise(x * 4, z * 3) + (dn > 100 ? Math.min(64, (dn - 100) * 1.1) : 0)) continue;
    // keep a cleared strip under the gondola
    const t = ((x - la[0]) * dir[0] + (z - la[2]) * dir[2]) / (dl * dl);
    const off = Math.abs((x - la[0]) * side[0] + (z - la[2]) * side[2]);
    if (t > -0.05 && t < 1.05 && off < 14) continue;
    // in stands, with clearings
    const far = Math.hypot(x, z) / 552;
    if (noise(x * 2.3 + 40, z * 2.1) < 0.12 - 0.5 * far - (north ? 0.45 : 0)) continue;
    const g = height(x, z);
    if (g > (north ? 120 : z > 0 ? 105 : 150) + R() * 60) continue;
    trees.push({ p: [x, g - 0.4, z], h: 10 + R() * 13, kind: Math.floor(R() * 4), shade: 0.82 + R() * 0.3 });
  }
  // clumps close behind the bare end walls: their tops stand over the windbreak from inside
  for (const s of [-1, 1])
    for (const z0 of s < 0 ? [-66, -30, 14, 40] : [-70, -34, 6, 30])
      for (let k = 0; k < 4; k++) {
        const x = s * (131 + k * 3.4 + R() * 3),
          z = z0 + (R() - 0.5) * 17;
        // (the lift goes out here)
        if (s > 0 && Math.abs((x - la[0]) * side[0] + (z - la[2]) * side[2]) < 9) continue;
        trees.push({ p: [x, height(x, z) + 0.2, z], h: 15 + R() * 6, kind: Math.floor(R() * 4), shade: 0.85 + R() * 0.25 }); // prettier-ignore
      }
  root.add(pines(trees, c.air, { sky: [0.21, 0.25, 0.32], key: mul(lin("#f0f4ff"), 0.42), dir: moonDir }));
  root.add(...b.meshes(envMaterial(c.air, c.time)));
  // the arena's own lamps glowing in the cold air: every one out of doors gets a halo in its colour
  (c.def.lights ?? []).forEach((L, i) => {
    const [x, y, z] = L.p;
    const hall = Math.abs(x) < 36 && Math.abs(z) < 19;
    if (L.power < 1000 || (c.lite && i % 2) || (L.at && L.tag !== "piste")) return;
    // (the porches' and gables' light has no fitting of its own to glow: a red smudge in mid-air)
    if (!hall && Math.abs(x) < 40 && Math.abs(z) < 24) return;
    lights.push({
      // (the open fire's light is baked from over its flames)
      p0: [x, L.tag === "fire" && !hall ? 3.7 : y, z],
      col: mul(lin(L.color), hall ? 0.35 : 0.6),
      size: L.power > 9000 ? 4 : hall ? 1.1 : 1.6,
    });
  });
  for (const p0 of roofMasts(HZ - 4))
    lights.push({ p0, col: [2.4, 0.1, 0.05], size: 1.5, blink: 0.4, duty: 0.6, phase: 0.2 });
  // the floodlights' throw in the snowy air: a leaning cone each, from its bracket down to where its spot lands
  const spots = [
    ...(lightsJson.tundra as unknown as { spots: { p: V3; at: V3 }[] }).spots,
    ...((c.def.lights ?? []).filter((l) => l.at) as { p: V3; at: V3 }[]),
  ];
  const bankCol = mul(lin("#dfe8ff"), c.lite ? 0.012 : 0.018);
  root.add(
    cones(
      spots
        .filter((_, i) => !c.lite || i % 2 === 0)
        .map((S) => ({
          p: [S.p[0], S.p[1] - 0.2, S.p[2]] as V3,
          w: 2.4,
          d: 0.8,
          h: S.p[1] - 0.2,
          spread: 11,
          col: bankCol,
          lean: [S.at[0] - S.p[0], S.at[2] - S.p[2]] as [number, number],
        })),
      c.air,
    ),
  );
  root.add(sparks(lights, c.air, c.time));
  // chimney smoke and snowfall outside the hall's open ends
  root.add(
    puffs(
      "steam",
      [
        {
          p: [10.7, 26.5, 0.2],
          r: 0.9,
          h: 26,
          n: 22,
          col: lin("#6a7080"),
          lit: lin("#c08860"),
        },
        {
          p: [LODGE.x - 3, ly + L.h + L.r + 4, LODGE.z + 12],
          r: 1.2,
          h: 30,
          n: 24,
          col: lin("#5a6070"),
          lit: lin("#a07050"),
        },
      ],
      c.air,
      c.time,
    ),
  );
  root.add(flames(FIRES, c.time));
  root.add(snowfall(c.def, c.air, c.time, c.lite));
  if (!c.lite) root.add(ridgePlumes(HZ - 4, c.time));
  // mountains: three ranges, the nearest darkest; snow lit by the moon
  const range = lin("#2c3548"),
    cap = mul(lin("#c8d6f0"), 0.75);
  // mountains: three ranges, the farther the higher and the more in the haze
  root.add(
    ranges(
      [
        { r: 640, y0: 14, h: 200, len: 1150, off: 0.15, haze: 0.05 },
        { r: 760, y0: 20, h: 330, len: 1700, off: 0.55, haze: 0.18 },
        { r: 880, y0: 20, h: 470, len: 2300, off: 0.85, haze: 0.36 },
      ],
      c.air,
      { light: [0.2, 0.235, 0.3] },
    ),
  );
  return { root, update: (t) => lift.update(t) };
}

/** What people have put up against the slides, and what those have left of it: rows of steel bridges across the bowl (whole at the
 * sides, bent over and buried where it comes down), fences, snapped and leaning trunks along the gully. */
function works(b: Builder, lights: Spark[]): void {
  const R = rng(77);
  const rust = as("steel", [0.2, 0.115, 0.07]),
    snow = as("snow", [0.74, 0.79, 0.86]),
    bark = as("timber", [0.1, 0.07, 0.05]),
    pale = as("timber", [0.42, 0.31, 0.19]);
  const H = (x: number, d: number) => height(x, LODGE_Z + d);
  for (const [d, from, to] of [
    [192, 14, 92],
    [172, 30, 98],
    [150, 42, 104],
    [126, 50, 100],
  ])
    // prettier-ignore
    for (const s of [-1, 1])
      for (let a = from; a < to; a += 7.4) {
        // (the nearer the middle, the more it has had)
        const hit = Math.max(0, 1 - (a - from) / 17),
          lean = 0.25 + hit * (0.9 + 0.4 * R()),
          x = s * (a + 3);
        if (hit > 0.6 && R() < 0.35) continue;
        const h = 3.9 * (1 - 0.35 * hit),
          z = LODGE_Z + d + 1.5 * Math.sin(a * 0.4);
        const P = (u: number, t: number): V3 => {
          const g = H(x + u, z - LODGE_Z);
          return [x + u + hit * 0.8 * t * Math.sin(a * 7), g - 0.4 + Math.cos(lean) * h * t, z - Math.sin(lean) * h * t];
        };
        for (const u of [-2.4, 2.4]) {
          b.bar(P(u, 0), P(u, 1), 0.24, rust, true);
          const g = H(x + u, d - 3.4);
          b.bar([x + u, g - 0.3, z - 3.4], P(u, 0.72), 0.18, rust, true);
        }
        for (let k = 1; k <= 6; k++) if (!(hit > 0.5 && R() < 0.3)) b.bar(P(-3.5, k / 6), P(3.5, k / 6 - hit * 0.12 * R()), 0.19, rust, true); // prettier-ignore
        b.bar(P(-3.5, 1.03), P(3.5, 1.03), 0.26, snow, true);
      }
  // fences on the spurs over the gully, half under drifts
  for (const s of [-1, 1])
    for (let d = 44; d < 118; d += 6.5) {
      const x = s * (41 + 5 * Math.sin(d * 0.09) + d * 0.02),
        h = 1.9 * (0.55 + 0.45 * R());
      const g0 = H(x, d),
        g1 = H(x + s * 1.1, d + 5.8);
      if (R() < 0.22) continue;
      for (const k of [0.35, 0.65, 0.95]) b.bar([x, g0 + h * k, LODGE_Z + d], [x + s * 1.1, g1 + h * k, LODGE_Z + d + 5.8], 0.14, bark, true); // prettier-ignore
      b.bar([x, g0 - 0.5, LODGE_Z + d], [x + 0.3, g0 + h + 0.2, LODGE_Z + d], 0.18, bark, true);
    }
  // trees the last ones met: stumps torn off pale, trunks laid down the way it went
  for (let i = 0; i < 70; i++) {
    const s = i % 2 ? 1 : -1,
      d = 16 + 104 * R(),
      x = s * (34 + 13 * R() + (d < 40 ? 6 : 0)),
      g = H(x, d),
      z = LODGE_Z + d;
    if (R() < 0.5) {
      const h = 1.2 + 2.6 * R();
      b.tube([x, g - 0.5, z], [x + 0.2, g + h, z - 0.15 * h], 0.2, 5, bark);
      for (const k of [-0.09, 0.08])
        b.bar(
          [x + 0.2 + k, g + h - 0.2, z - 0.15 * h],
          [x + 0.2 + 2 * k, g + h + 0.35 + 3 * k, z - 0.2 * h],
          0.1,
          pale,
          true,
        );
    } else {
      const l = 3.5 + 4 * R(),
        q = (t: number): V3 => {
          const px = x - s * 1.5 * t,
            pd = d - l * t;
          return [px, H(px, pd) + 0.15, LODGE_Z + pd];
        };
      // (along the ground, in two pieces, roots up; a few boughs left)
      b.tube(q(0), q(0.5), 0.17, 5, bark);
      b.tube(q(0.5), q(1), 0.12, 5, bark);
      for (let k = 0; k < 4; k++) {
        const o = q(0.3 + 0.18 * k),
          a = R() * 6.28;
        b.bar(o, [o[0] + Math.cos(a) * 0.9, o[1] + 0.5 + 0.5 * R(), o[2] + Math.sin(a) * 0.9], 0.06, bark, true);
      }
      const o = q(0);
      for (let k = 0; k < 4; k++)
        b.bar(o, [o[0] + (R() - 0.5) * 1.2, o[1] + 0.3 + 0.6 * R(), o[2] + 0.4], 0.09, bark, true);
    }
  }
  // lamps along the top row: who looks up at night sees where it hangs
  for (const x of [-84, -52, 52, 84]) lights.push({ p0: [x, H(x, 190) + 4.6, LODGE_Z + 190], col: [2.6, 0.16, 0.08], size: 0.9, blink: 0.35, duty: 0.5, phase: x * 0.01 }); // prettier-ignore
}

/** The snowfields: the heightfield with the valley's light baked per vertex, and in the shader wind-packed drifts
 * and sastrugi shading the moon side, rock breaking through the steep faces in strata, crusted hollows, a groomed
 * piste under the gondola (was flat vertex colour: a blue sheet). */
function snowTerrain(c: EnvCtx, b: Builder, moon: V3, skip: (x: number, z: number) => boolean): THREE.Mesh {
  const pos: number[] = [],
    nrm: number[] = [],
    lit: number[] = [],
    idx: number[] = [];
  const near = (x: number, z: number) => Math.abs(x) < 140 && z > HZ - 4 && z < HZ - 4 + 218;
  const grid = (
    x0: number,
    z0: number,
    nx_: number,
    nz_: number,
    cell: number,
    off: (x: number, z: number) => boolean,
  ) => {
    const at = pos.length / 3;
    for (let j = 0; j <= nz_; j++)
      for (let i = 0; i <= nx_; i++) {
        const x = x0 + i * cell,
          z = z0 + j * cell;
        const y = height(x, z);
        const e = 2;
        const nx = height(x - e, z) - height(x + e, z),
          nz = height(x, z - e) - height(x, z + e);
        const l = Math.hypot(nx, 2 * e, nz);
        const n: V3 = [nx / l, (2 * e) / l, nz / l];
        // the valley's light without the moon (the shader adds it on the detailed normal)
        const key = b.bake.key;
        b.bake.key = undefined;
        const L = b.light([x, y + 5, z], n);
        b.bake.key = key;
        pos.push(x, y, z);
        nrm.push(...n);
        lit.push(...L);
      }
    for (let j = 0; j < nz_; j++)
      for (let i = 0; i < nx_; i++) {
        if (off(x0 + (i + 0.5) * cell, z0 + (j + 0.5) * cell)) continue;
        const a = at + j * (nx_ + 1) + i;
        idx.push(a, a + nx_ + 1, a + 1, a + 1, a + nx_ + 1, a + nx_ + 2);
      }
  };
  grid(-560, -560, 80, 80, 14, (x, z) => skip(x, z) || near(x, z));
  // (the gully the avalanche comes down, close to: finer; its edges reach under the coarse one)
  grid(-150, HZ - 4, 60, 46, 5, () => false);
  // only the vertices in use (nothing under the hall: test/surround.ts)
  const remap = new Map<number, number>();
  const pick = (src: number[]) => {
    const out: number[] = [];
    for (const k of remap.keys()) out.push(src[k * 3], src[k * 3 + 1], src[k * 3 + 2]);
    return out;
  };
  for (const k of idx) if (!remap.has(k)) remap.set(k, remap.size);
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pick(pos), 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(pick(nrm), 3));
  g.setAttribute("aLit", new THREE.Float32BufferAttribute(pick(lit), 3));
  g.setIndex(idx.map((k) => remap.get(k)!));
  g.computeBoundingSphere();
  const la = LIFT.a,
    lb = LIFT.b;
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      ...airUniforms(c.air),
      ...DAY_U,
      moon: { value: new THREE.Vector3(...moon).normalize() },
      moonCol: { value: new THREE.Vector3(...mul(lin("#eaf0ff"), 0.62)) },
      snowCol: { value: new THREE.Vector3(...lin("#dfe8f4")) },
      rockCol: { value: new THREE.Vector3(...lin("#5a606e")) },
      lift: { value: new THREE.Vector4(la[0], la[2], lb[0], lb[2]) },
      lite: { value: c.lite ? 1 : 0 },
      tNoise: { value: noiseTexture() },
      uSlope: SLOPE,
      ...envUniforms(),
    },
    vertexShader: /* glsl */ `
      attribute vec3 aLit; varying vec3 vLit; varying vec3 vW; varying vec3 vN;
      void main() {
        vLit = aLit; vN = normal;
        vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz;
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 fogCol; uniform vec3 hazeCol; uniform float fogDensity;
      uniform vec3 moon; uniform vec3 moonCol; uniform vec3 snowCol; uniform vec3 rockCol; uniform vec4 lift;
      ${HASH_GLSL}
      ${ENV_GLSL}
      ${DAY_GLSL}
      uniform float lite; uniform sampler2D tNoise; uniform vec4 uSlope;
      float ez(float v, float a, float b) { float t = clamp((v - a) / (b - a), 0.0, 1.0); return t * t * (3.0 - 2.0 * t); }
      varying vec3 vLit; varying vec3 vW; varying vec3 vN;
      vec3 air(vec3 c, float d) {
        float f = 1.0 - exp(-fogDensity * max(d - 8.0, 0.0));
        return mix(c, mix(fogCol, hazeCol, smoothstep(120.0, 600.0, d)), f);
      }
      void main() {
        float d = length(vW - cameraPosition);
        vec3 n = normalize(vN);
        vec2 p = vW.xz;
        // the crust close by, the same wind marks at the scale of a hillside; rock faces, hung down the slope
        vec3 gSnow = envTex(${envL("snow")}.0, p) * mix(vec3(1.0), envTex(${envL("snow")}.0, p.yx / 7.0), 0.9);
        vec3 gRock = envTex(${envL("rock")}.0, vec2(p.x + p.y, vW.y * 1.6 + (p.x - p.y) * 0.35) / 1.6);
        // drifts: dunes from the shared noise (its gradient tilts the normal), finer ridges near by
        vec4 A = texture2D(tNoise, p / 700.0);
        vec4 Ax = texture2D(tNoise, (p + vec2(5.0, 0.0)) / 700.0), Az = texture2D(tNoise, (p + vec2(0.0, 5.0)) / 700.0);
        float h0 = A.g * 0.6 + A.b * 0.4;
        vec2 gr = vec2(Ax.g * 0.6 + Ax.b * 0.4 - h0, Az.g * 0.6 + Az.b * 0.4 - h0) / 5.0;
        vec4 Bn = texture2D(tNoise, p / 160.0 + 0.37);
        float fine = (1.0 - smoothstep(60.0, 260.0, d)) * (1.0 - lite);
        vec3 nd = normalize(n + vec3(-gr.x, 0.0, -gr.y) * 9.0 + vec3(Bn.g - 0.5, 0.0, Bn.b - 0.5) * 0.45 * fine);
        float slope = 1.0 - n.y;
        // rock: steep faces, broken by noise, in strata
        // (the north face is loaded: there only what is too steep to hold it is bare)
        float dn = p.y - ${LODGE_Z.toFixed(1)}, ax = abs(p.x), north = step(0.0, dn) * smoothstep(300.0, 200.0, ax);
        float rk = 0.8 * smoothstep(mix(0.24, 0.5, north), mix(0.4, 0.6, north), slope + (A.g - 0.5) * 0.3 * (1.0 - 0.2 * north));
        vec3 rock = rockCol;
        // (its gradient before the branch: inside, the pixels along the edge read undefined neighbours)
        vec2 st = vec2(vW.y * 0.021 + A.r * 0.4, dot(p, vec2(0.0021, 0.0013)));
        vec2 stx = dFdx(st), sty = dFdy(st);
        if (rk > 0.01) {
          float strata = textureGrad(tNoise, st, stx, sty).b;
          rock *= (0.55 + 0.8 * strata) * (0.75 + 0.5 * Bn.r) * gRock * 1.25;
          // (snow lies on the ledges)
          rk *= 1.0 - 0.75 * smoothstep(1.1, 1.7, gRock.g);
        }
        // snow: wind crust in the hollows (greyer), powder on the crests
        float crust = smoothstep(0.45, 0.65, A.r);
        vec3 sn = snowCol * mix(1.0, 0.8, crust) * (0.92 + 0.16 * h0) * mix(vec3(1.0), gSnow, 0.9);
        // the piste under the gondola: groomed corduroy, brighter
        vec2 ab = lift.zw - lift.xy;
        float t = clamp(dot(p - lift.xy, ab) / dot(ab, ab), 0.0, 1.0);
        float off = length(p - lift.xy - ab * t);
        float piste = (1.0 - smoothstep(9.0, 13.0, off + (Bn.r - 0.5) * 6.0)) * step(0.001, t);
        sn = mix(sn, snowCol * 1.05, piste * (1.0 - rk));
        if (north > 0.0) {
          // the slide's ground. c: metres under the line the slab breaks along, a little below the ridge
          float e = -p.x, crest = 207.0 + 8.0 * sin(e * 0.031 + 0.8) + 4.0 * sin(e * 0.083) - 62.0 * ez(ax, 52.0, 165.0);
          vec4 Z = texture2D(tNoise, vec2(p.x / 90.0, 0.37)), Y = texture2D(tNoise, vec2(p.x / 21.0, 0.71));
          float c = crest - 31.0 - 0.0045 * ax * ax + (Z.g - 0.5) * 16.0 + (Y.r - 0.5) * 7.0 - dn;
          float wide = ax + (Bn.r - 0.5) * 16.0;
          float slab = smoothstep(68.0, 60.0, wide) * smoothstep(92.0, 128.0, dn);
          float gully = smoothstep(46.0 - 10.0 * ez(dn, 0.0, 60.0) + 26.0 * ez(dn, 100.0, 150.0), 24.0, wide) * (1.0 - step(crest - 32.0, dn));
          // streaks down the fall line: old tracks always there, a fresh one scoured to the hard layer
          float run = texture2D(tNoise, vec2(p.x / 17.0 + 0.1 * sin(dn * 0.03), dn / 420.0)).g, fine2 = texture2D(tNoise, vec2(p.x / 4.3, dn / 130.0)).r;
          float scour = gully * (0.42 * (1.0 - slab) + 0.58 * uSlope.z);
          sn *= 1.0 - scour * (0.34 * smoothstep(0.42, 0.62, run) + 0.16 * smoothstep(0.5, 0.7, fine2));
          // debris on the apron: lumps and dirty snow
          float fan = gully * smoothstep(64.0, 12.0, dn);
          sn *= 1.0 - fan * 0.3 * smoothstep(0.52, 0.6, texture2D(tNoise, p / 11.0).g) * (0.55 + 0.45 * uSlope.z);
          // the slab: gone, its bed is old blue snow raked downhill, and over it stands the crown, a wall a man high and more
          float gone = slab * uSlope.y * smoothstep(-0.6, 0.6, c);
          vec3 bed = snowCol * vec3(0.5, 0.62, 0.8) * (0.8 + 0.34 * run + 0.16 * fine2);
          sn = mix(sn, bed, gone * 0.92);
          float px = max(fwidth(c), 0.02);
          float wall = slab * uSlope.y * smoothstep(-px, px, c) * smoothstep(8.5 + px, 7.0, c);
          sn = mix(sn, snowCol * mix(vec3(0.2, 0.31, 0.5), vec3(0.36, 0.48, 0.66), step(0.5, fract(c * 0.42))), wall * 0.9);
          sn = mix(sn, snowCol * 1.1, slab * uSlope.y * smoothstep(px * 2.0, 0.0, abs(c + px)) * 0.7);
          // the crack before it goes: it runs out from the middle both ways, smaller ones under it
          float open = uSlope.x * smoothstep(0.0, 3.0, 70.0 * uSlope.x - ax) * slab * (1.0 - uSlope.y);
          float w = 1.0 + 3.0 * uSlope.x;
          float line = smoothstep(w + px, w * 0.4, abs(c)) * min(1.0, 2.2 * w / px)
            + 0.6 * smoothstep(w * 0.5 + px, w * 0.2, abs(c - 19.0 - 11.0 * (Bn.g - 0.5))) * smoothstep(0.35, 0.6, Z.b + 0.25 * uSlope.x) * min(1.0, 1.4 * w / px);
          sn = mix(sn, vec3(0.05, 0.085, 0.16), clamp(line, 0.0, 1.0) * open);
          rk *= 1.0 - max(slab, gully * 0.9);
          // (wind has laid it deep under the ridge: smooth, and brightest along the cornice)
          float lip = smoothstep(9.0, 2.0, abs(dn - crest + 3.0)) * smoothstep(190.0, 120.0, ax);
          sn *= 1.0 + 0.16 * lip; rk *= 1.0 - lip;
        }
        vec3 alb = mix(sn, rock, rk * (1.0 - piste));
        // the moon on the detailed normal: lit flanks, blue shadowed lee sides
        float ml = max(dot(nd, moon), 0.0);
        // (the face over the arena looks away from the moon: what the snow about it gives back)
        float face = smoothstep(${(LODGE_Z - 10).toFixed(1)}, ${(LODGE_Z + 20).toFixed(1)}, p.y) * smoothstep(200.0, 90.0, abs(p.x));
        vec3 night = vLit * (0.6 + 0.9 * face) + moonCol * (ml * 1.6 + 0.16 * face * (0.4 + 0.6 * max(nd.y, 0.0) + 0.8 * nd.x));
        vec3 day = (dySky * (0.6 + 0.4 * nd.y) + dyKey.rgb * max(dot(nd, dyDir), 0.0)) * 0.5;
        // (the same by day, when the sun stands behind it: a bright sky and a white valley in front of it)
        float flute = (texture2D(tNoise, vec2(p.x / 26.0 + 0.3 * sin(p.y * 0.02), p.y / 300.0)).r - 0.5) * smoothstep(0.12, 0.3, slope);
        day += face * (dySky * 0.34 + dyKey.rgb * 0.15) * (1.0 + 1.1 * nd.x * sign(dyDir.x) + 1.5 * flute);
        vec3 col = alb * mix(day, night * (1.0 + 0.8 * flute * face), dyKey.w);
        gl_FragColor = vec4(air(col, d), 1.0);
      }`,
  });
  const m = new THREE.Mesh(g, mat);
  m.matrixAutoUpdate = false;
  return m;
}
