// Tundra's surroundings: the ice hall stands in a snowy valley at night. Snowfields rising to wooded hills, a frozen
// lake east of the hall with ice-fishing huts and a lit shore path, a timber lodge west with warm windows and chimney
// smoke, a gondola line climbing the west hill (cabins moving), three ranges of snow-capped mountains behind (rings),
// a low moon, an aurora and gentle snow outside the hall's open ends.
import * as THREE from "three";
import type { Herd } from "../herds.ts";
import type { EnvCtx, Surround } from "../surround.ts";
import { snowfall } from "./snow.ts";
import { noiseTexture } from "../noise.ts";
import lightsJson from "../../../data/lights.json" with { type: "json" };
import { RIG_SOFFITS, TUNDRA_YARD } from "../../sim/arenas/tundraYard.ts";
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
  wire,
  type Spark,
  type V3,
  HASH_GLSL,
} from "./kit.ts";
import { as, ENV_GLSL, envL, envUniforms } from "./envTex.ts";
import { pines, ranges, type Tree } from "./ranges.ts";
import { ridgePlumes, roofMasts } from "./tundraBanks.ts";
import { DAY_GLSL, DAY_ON_GLSL, DAY_U } from "../day/relight.ts";

const HX = 124,
  HZ = 92;
const LAKE = { x: 255, z: -20, rx: 85, rz: 125 };
const LODGE = { x: -200, z: 70 };
const LIFT = { a: [-175, 0, -30] as V3, b: [-470, 0, -200] as V3 };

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
      X0 = 124,
      Z0 = 92,
      X1 = 142,
      Z1 = 110;
    const run = (a: V3, bb: V3, cc: V3, d: V3) => b.quad(a, bb, cc, d, bank, [0, 1, 0], { sub: 9 });
    for (const s of [-1, 1]) {
      const n = 8;
      for (let i = 0; i < n; i++) {
        const lift = (k: number) => 2.7 + 0.7 * Math.sin(k * 1.9 + s) + 0.4 * Math.sin(k * 4.3);
        const at = (h: number, k: number) => -h + (2 * h * k) / n;
        run([at(X0, i), lift(i), s * Z0], [at(X0, i + 1), lift(i + 1), s * Z0], [at(X1, i + 1), -0.2, s * Z1], [at(X1, i), -0.2, s * Z1]); // prettier-ignore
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
  // the gondola: base and top stations, towers on the line, two cables, cabins moving both ways
  const la: V3 = [LIFT.a[0], height(LIFT.a[0], LIFT.a[2]), LIFT.a[2]],
    lb: V3 = [LIFT.b[0], height(LIFT.b[0], LIFT.b[2]), LIFT.b[2]];
  const steel = lin("#2a2e36");
  const dir: V3 = [lb[0] - la[0], 0, lb[2] - la[2]];
  const dl = Math.hypot(dir[0], dir[2]);
  const side: V3 = [-dir[2] / dl, 0, dir[0] / dl];
  const yaw = Math.atan2(dir[0], dir[2]);
  for (const [p, n] of [
    [la, 0],
    [lb, 1],
  ] as [V3, number][]) {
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
  const N = 7;
  const cab: V3[] = [];
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    const x = la[0] + (lb[0] - la[0]) * t,
      z = la[2] + (lb[2] - la[2]) * t;
    const top = height(x, z) + 16;
    cab.push([x, i === 0 || i === N ? (i === 0 ? la[1] + 9 : lb[1] + 9) : top, z]);
    if (i > 0 && i < N) {
      const g = height(x, z);
      for (const s of [-1, 1])
        b.bar([x + side[0] * s * 1.6, g - 1, z + side[2] * s * 1.6], [x, top, z], 0.3, steel, true);
      b.bar([x - side[0] * 4, top, z - side[2] * 4], [x + side[0] * 4, top, z + side[2] * 4], 0.3, steel, true);
    }
  }
  const lights: Spark[] = [];
  const cabins: Spark[] = [];
  for (const s of [-1, 1]) {
    const pts = cab.map((p) => [p[0] + side[0] * s * 3.5, p[1] - 0.2, p[2] + side[2] * s * 3.5] as V3);
    for (let i = 0; i < N; i++) {
      wire(b, pts[i], pts[i + 1], 1.5, 0.06, mul(steel, 0.5), 4);
      const L = Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][2] - pts[i][2]);
      for (let k = 0; k < 2; k++) {
        const [p0, p1] = s > 0 ? [pts[i], pts[i + 1]] : [pts[i + 1], pts[i]];
        const lamp: Spark = {
          p0: [p0[0], p0[1] - 2.5, p0[2]],
          p1: [p1[0], p1[1] - 2.5, p1[2]],
          speed: 5 / L,
          phase: (k * 0.5 + i * 0.37) % 1,
          col: mul(lin("#ffc070"), 3),
          size: 1.3,
        };
        lights.push(lamp);
        cabins.push(lamp);
      }
    }
  }
  // tower lamps on the line, the stations' floods, shore path lamps, lodge porch lights, distant chalet windows
  for (const p of cab.slice(1, -1))
    lights.push({ p0: [p[0], p[1] + 0.8, p[2]], col: [3, 0.2, 0.1], size: 0.5, blink: 0.5, duty: 0.5 });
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
  for (let i = 0; i < 26000 && trees.length < maxTrees; i++) {
    const x = (R() * 2 - 1) * 552,
      z = (R() * 2 - 1) * 552;
    if (Math.abs(x) < HX + 30 && Math.abs(z) < HZ + 40) continue;
    if (Math.hypot((x - LAKE.x) / LAKE.rx, (z - LAKE.z) / LAKE.rz) < 1.15) continue;
    if (Math.hypot(x - LODGE.x, z - LODGE.z) < 34) continue;
    // keep a cleared strip under the gondola
    const t = ((x - la[0]) * dir[0] + (z - la[2]) * dir[2]) / (dl * dl);
    const off = Math.abs((x - la[0]) * side[0] + (z - la[2]) * side[2]);
    if (t > -0.05 && t < 1.05 && off < 14) continue;
    // in stands, with clearings
    const far = Math.hypot(x, z) / 552;
    if (noise(x * 2.3 + 40, z * 2.1) < 0.12 - 0.5 * far) continue;
    const g = height(x, z);
    if (g > 150 + R() * 60) continue;
    trees.push({ p: [x, g - 0.4, z], h: 10 + R() * 13, kind: Math.floor(R() * 4), shade: 0.82 + R() * 0.3 });
  }
  // clumps close behind the bare end walls: their tops stand over the windbreak from inside
  for (const s of [-1, 1])
    for (const z0 of s < 0 ? [-66, -30, 14, 40] : [-70, -34, 6, 30])
      for (let k = 0; k < 4; k++) {
        const x = s * (131 + k * 3.4 + R() * 3),
          z = z0 + (R() - 0.5) * 17;
        trees.push({ p: [x, height(x, z) + 0.2, z], h: 15 + R() * 6, kind: Math.floor(R() * 4), shade: 0.85 + R() * 0.25 }); // prettier-ignore
      }
  root.add(pines(trees, c.air, { sky: [0.21, 0.25, 0.32], key: mul(lin("#f0f4ff"), 0.42), dir: moonDir }));
  root.add(...b.meshes(envMaterial(c.air, c.time)));
  // the arena's own lamps glowing in the cold air (data/lights.json: every baked lamp gets a halo in its colour),
  // warning beacons blinking on the mast and the bank frames, the mast floods' cone
  const hall = (lightsJson.tundra as unknown as { lamps: { p: V3; color: string; power: number }[] }).lamps;
  hall.forEach((L, i) => {
    // (the modules' windows are no point lights)
    if (L.p[1] === 5.4) return;
    const y = L.p[1];
    const mast = y > 20,
      // (the rim's: a halo on every one, kept small)
      small = y === 1;
    if (c.lite && small && i % 2) return;
    lights.push({
      p0: [L.p[0], small ? 0.15 : y, L.p[2]],
      col: mul(lin(L.color), mast ? 1.6 : small ? 0.45 : 0.6),
      size: mast ? 5 : small ? 1.2 : 1.7,
    });
  });
  lights.push({ p0: [-88, 23.9, 60], col: [3.2, 0.12, 0.06], size: 2.2, blink: 0.55, duty: 0.35 });
  // the yard's beacons (src/sim/arenas/tundraYard.ts): the rig's crown, the weather mast
  lights.push({
    p0: [TUNDRA_YARD.rig[0], 25.1, TUNDRA_YARD.rig[1]],
    col: [3.2, 0.12, 0.06],
    size: 2.2,
    blink: 0.55,
    duty: 0.35,
    phase: 0.5,
  });
  for (const [x, z, h] of TUNDRA_YARD.masts)
    lights.push({ p0: [x, h + 0.15, z], col: [3.2, 0.12, 0.06], size: 1.6, blink: 0.55, duty: 0.35, phase: 0.25 });
  for (const p0 of roofMasts(HZ - 4))
    lights.push({ p0, col: [2.4, 0.1, 0.05], size: 1.5, blink: 0.4, duty: 0.6, phase: 0.2 });
  // the floodlights' throw in the snowy air: a leaning cone each, from its bracket down to where its spot lands
  // (data/lights.json `spots`), and the rig's soffit lamps
  const spots = (lightsJson.tundra as unknown as { spots: { p: V3; at: V3 }[] }).spots;
  const bankCol = mul(lin("#dfe8ff"), c.lite ? 0.012 : 0.018);
  root.add(
    cones(
      [
        { p: [-84.5, 20.3, 60], w: 4.4, d: 0.8, h: 20.3, spread: 9, col: mul(lin("#ffc27a"), c.lite ? 0.05 : 0.07) },
        ...spots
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
        ...RIG_SOFFITS.map(([x, z]) => ({
          p: [TUNDRA_YARD.rig[0] + x, 4.8, TUNDRA_YARD.rig[1] + z] as V3,
          w: 1.3,
          d: 0.4,
          h: 4.8,
          spread: 2.6,
          col: mul(lin("#ffb060"), c.lite ? 0.05 : 0.08),
        })),
      ],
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
  root.add(gondolas(cabins, c));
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
  return { root };
}

/** The gondola's cabins, hung from the rope where the lamps ride: a red shell with a band of glass, a roof, a hanger. */
function gondolas(list: Spark[], c: EnvCtx): THREE.Mesh {
  const pos: number[] = [],
    nor: number[] = [],
    col: number[] = [];
  const box = (y: number, h: number, w0: number, w1: number, d0: number, d1: number, k: V3) => {
    const P = (sx: number, t: number, sz: number): V3 => [
      (sx * (t ? w1 : w0)) / 2,
      y + t * h,
      (sz * (t ? d1 : d0)) / 2,
    ];
    const F: [V3, V3, V3, V3, V3][] = [
      [P(-1, 0, 1), P(1, 0, 1), P(1, 1, 1), P(-1, 1, 1), [0, 0, 1]],
      [P(1, 0, -1), P(-1, 0, -1), P(-1, 1, -1), P(1, 1, -1), [0, 0, -1]],
      [P(1, 0, 1), P(1, 0, -1), P(1, 1, -1), P(1, 1, 1), [1, 0, 0]],
      [P(-1, 0, -1), P(-1, 0, 1), P(-1, 1, 1), P(-1, 1, -1), [-1, 0, 0]],
      [P(-1, 1, 1), P(1, 1, 1), P(1, 1, -1), P(-1, 1, -1), [0, 1, 0]],
      [P(-1, 0, -1), P(1, 0, -1), P(1, 0, 1), P(-1, 0, 1), [0, -1, 0]],
    ];
    for (const [a, b, d, e, n] of F)
      for (const v of [a, b, d, a, d, e]) {
        pos.push(...v);
        nor.push(...n);
        col.push(...k);
      }
  };
  const red: V3 = [0.42, 0.035, 0.02],
    glass: V3 = [0.03, 0.045, 0.06],
    pale: V3 = [0.6, 0.6, 0.58];
  // (y from the lamp's height, 2.3 m under the rope)
  box(-1.5, 0.35, 1.7, 2.3, 2.0, 2.7, red);
  box(-1.15, 0.7, 2.3, 2.4, 2.7, 2.8, red);
  box(-0.45, 0.95, 2.32, 2.1, 2.72, 2.5, glass);
  for (const sx of [-1, 1])
    for (const sz of [-1, 0, 1]) {
      const n = pos.length;
      box(-0.45, 0.95, 0.12, 0.12, 0.12, 0.12, red);
      for (let i = n; i < pos.length; i += 3) ((pos[i] += sx * 1.12), (pos[i + 2] += sz * 1.3));
    }
  box(0.5, 0.18, 2.3, 1.7, 2.7, 2.0, pale);
  box(0.68, 1.75, 0.12, 0.12, 0.12, 0.12, [0.25, 0.26, 0.27]);
  box(2.3, 0.3, 0.3, 0.3, 1.1, 1.1, [0.25, 0.26, 0.27]);
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute("aCol", new THREE.Float32BufferAttribute(col, 3));
  const at = (f: (s: Spark) => number[], n: number) =>
    new THREE.InstancedBufferAttribute(new Float32Array(list.flatMap(f)), n);
  g.setAttribute(
    "aP0",
    at((s) => s.p0, 3),
  );
  g.setAttribute(
    "aP1",
    at((s) => s.p1!, 3),
  );
  g.setAttribute(
    "aA",
    at((s) => [s.speed!, s.phase!], 2),
  );
  g.instanceCount = list.length;
  const m = new THREE.Mesh(
    g,
    new THREE.ShaderMaterial({
      uniforms: { ...airUniforms(c.air), ...DAY_U, time: c.time },
      vertexShader: /* glsl */ `
        attribute vec3 aCol; attribute vec3 aP0; attribute vec3 aP1; attribute vec2 aA; uniform float time;
        varying vec3 vC; varying vec3 vN; varying vec3 vW;
        void main() {
          vec3 o = mix(aP0, aP1, fract(time * aA.x + aA.y));
          vec3 f = normalize(vec3(aP1.x - aP0.x, 0.0, aP1.z - aP0.z)), r = vec3(f.z, 0.0, -f.x);
          vW = o + r * position.x + vec3(0.0, position.y, 0.0) + f * position.z;
          vN = r * normal.x + vec3(0.0, normal.y, 0.0) + f * normal.z; vC = aCol;
          gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 fogCol; uniform vec3 hazeCol; uniform float fogDensity;
        ${DAY_GLSL}
        ${DAY_ON_GLSL}
        varying vec3 vC; varying vec3 vN; varying vec3 vW;
        void main() {
          vec3 n = normalize(vN);
          vec3 c = vC * mix(dayOn(n), vec3(0.24, 0.28, 0.36) * (0.7 + 0.3 * n.y), dyKey.w);
          if (vC.b > vC.r && vC.r < 0.04) c += vec3(1.0, 0.68, 0.36) * 0.6 * dyLamp.y + hazeCol * 0.12;
          float d = length(vW - cameraPosition);
          float f = 1.0 - exp(-fogDensity * max(d - 8.0, 0.0));
          gl_FragColor = vec4(mix(c, mix(fogCol, hazeCol, smoothstep(120.0, 600.0, d)), f), 1.0);
        }`,
    }),
  );
  m.frustumCulled = false;
  m.userData.herd = { r: 2.4, y0: -1.6, y1: 2.8, time: c.time } satisfies Herd;
  return m;
}

/** The snowfields: the heightfield with the valley's light baked per vertex, and in the shader wind-packed drifts
 * and sastrugi shading the moon side, rock breaking through the steep faces in strata, crusted hollows, a groomed
 * piste under the gondola (was flat vertex colour: a blue sheet). */
function snowTerrain(c: EnvCtx, b: Builder, moon: V3, skip: (x: number, z: number) => boolean): THREE.Mesh {
  const S = 560,
    cell = 14,
    N = (S * 2) / cell;
  const pos: number[] = [],
    nrm: number[] = [],
    lit: number[] = [],
    idx: number[] = [];
  for (let j = 0; j <= N; j++)
    for (let i = 0; i <= N; i++) {
      const x = -S + i * cell,
        z = -S + j * cell;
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
  for (let j = 0; j < N; j++)
    for (let i = 0; i < N; i++) {
      if (skip(-S + (i + 0.5) * cell, -S + (j + 0.5) * cell)) continue;
      const a = j * (N + 1) + i;
      idx.push(a, a + N + 1, a + 1, a + 1, a + N + 1, a + N + 2);
    }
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
      uniform float lite; uniform sampler2D tNoise;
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
        float rk = 0.8 * smoothstep(0.24, 0.4, slope + (A.g - 0.5) * 0.3);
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
        vec3 alb = mix(sn, rock, rk * (1.0 - piste));
        // the moon on the detailed normal: lit flanks, blue shadowed lee sides
        float ml = max(dot(nd, moon), 0.0);
        vec3 night = vLit * 0.6 + moonCol * ml * 1.6;
        vec3 day = (dySky * (0.6 + 0.4 * nd.y) + dyKey.rgb * max(dot(nd, dyDir), 0.0)) * 0.5;
        vec3 col = alb * mix(day, night, dyKey.w);
        gl_FragColor = vec4(air(col, d), 1.0);
      }`,
  });
  const m = new THREE.Mesh(g, mat);
  m.matrixAutoUpdate = false;
  return m;
}
