// Tundra's surroundings: the ice hall stands in a snowy valley at night. Snowfields rising to wooded hills, a frozen
// lake east of the hall with ice-fishing huts and a lit shore path, a timber lodge west with warm windows and chimney
// smoke, a gondola line climbing the west hill (cabins moving), three ranges of snow-capped mountains behind (rings),
// a low moon, an aurora and gentle snow outside the hall's open ends.
import * as THREE from "three";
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
  rings,
  rng,
  sparks,
  Win,
  wire,
  type Spark,
  type V3,
  HASH_GLSL,
} from "./kit.ts";
import { as, ENV_GLSL, envL, envUniforms } from "./envTex.ts";

const HX = 124,
  HZ = 84;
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
  c.air.density *= 0.42;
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
  // the frozen lake: snow-dusted ice, darker clear patches swept by the wind
  b.disc(LAKE.x, LAKE.z, LAKE.rx * 1.02, LAKE.rz * 1.02, -0.6, (x, z) => {
    // snow-dusted ice in the moonlight, darker clear lanes swept by the wind, drifts toward the shore
    const l = Math.hypot((x - LAKE.x) / LAKE.rx, (z - LAKE.z) / LAKE.rz);
    const clear = noise(x * 3.3, z * 2.9) > 0.35 ? 0.62 : 0.95 + 0.15 * noise(x * 9, z * 9);
    return mul(ice, (clear + (l > 0.8 ? (l - 0.8) * 1.5 : 0)) * 1.0);
  });
  // ice-fishing huts on the lake (lit doors / windows)
  const R = rng(31);
  for (let i = 0; i < 7; i++) {
    const a = R() * Math.PI * 2,
      r = 0.3 + R() * 0.5;
    const x = LAKE.x + Math.cos(a) * LAKE.rx * r,
      z = LAKE.z + Math.sin(a) * LAKE.rz * r;
    const col = as("timber", [lin("#b85a48"), lin("#5a86b0"), lin("#b0a058")][i % 3]);
    b.box(x, -0.6, z, 3, 2.4, 2.4, R() * 3, col, { faces: "xXzZ" });
    b.quad(
      [x - 1.6, 1.8, z - 1.3],
      [x + 1.6, 1.8, z - 1.3],
      [x + 1.6, 2.6, z],
      [x - 1.6, 2.6, z],
      mul(col, 0.6),
      [0, 1, -1],
    );
    b.quad(
      [x - 1.6, 1.8, z + 1.3],
      [x + 1.6, 1.8, z + 1.3],
      [x + 1.6, 2.6, z],
      [x - 1.6, 2.6, z],
      mul(col, 0.6),
      [0, 1, 1],
    );
    b.box(x + 1.51, 0, z, 0.02, 1.0, 0.7, 0, mul(lin("#ffb050"), 1.6), { emit: true, faces: "X" });
  }
  // the lodge: a two-storey timber hall under a steep snowy roof with closed gables, a stone chimney, a lit porch
  // facing the hall, warm windows (the lamps above light the snow round it)
  const wood = as("timber", lin("#b08e74")),
    roofC = as("snow", lin("#c8d4e4")),
    stone = as("ashlar", lin("#a8a49c"));
  const ly = height(LODGE.x, LODGE.z);
  const L = { w: 14, d: 40, h: 7.5, r: 6 };
  b.box(LODGE.x, ly - 2, LODGE.z, L.w, L.h + 2, L.d, 0, wood, { fac: [Win.Lodge, 3] });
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
    b.box(p[0], p[1] - 2, p[2], 18, 9, 14, yaw, lin("#9a9aa2"), { fac: [Win.Plant, 7 + n] });
    b.box(p[0], p[1] + 7, p[2], 20, 1.2, 16, yaw, roofC);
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
  for (const s of [-1, 1]) {
    const pts = cab.map((p) => [p[0] + side[0] * s * 3.5, p[1] - 0.2, p[2] + side[2] * s * 3.5] as V3);
    for (let i = 0; i < N; i++) {
      wire(b, pts[i], pts[i + 1], 1.5, 0.06, mul(steel, 0.5), 4);
      const L = Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][2] - pts[i][2]);
      for (let k = 0; k < 2; k++) {
        const [p0, p1] = s > 0 ? [pts[i], pts[i + 1]] : [pts[i + 1], pts[i]];
        lights.push({
          p0: [p0[0], p0[1] - 2.5, p0[2]],
          p1: [p1[0], p1[1] - 2.5, p1[2]],
          speed: 5 / L,
          phase: (k * 0.5 + i * 0.37) % 1,
          col: mul(lin("#ffc070"), 3),
          size: 1.3,
        });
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
  // pine forests on the hills: tiered cones, snow lying on each tier's upper half, the moon side lit
  const pine = as("pine", lin("#8fb0a6")),
    pineSnow = as("pine", mul(snow, 1.15));
  let n = 0;
  const maxTrees = c.lite ? 600 : 1000;
  for (let i = 0; i < 6000 && n < maxTrees; i++) {
    const x = (R() * 2 - 1) * 540,
      z = (R() * 2 - 1) * 540;
    if (Math.abs(x) < HX + 30 && Math.abs(z) < HZ + 40) continue;
    if (Math.hypot((x - LAKE.x) / LAKE.rx, (z - LAKE.z) / LAKE.rz) < 1.15) continue;
    if (Math.hypot(x - LODGE.x, z - LODGE.z) < 34) continue;
    // keep a cleared strip under the gondola
    const t = ((x - la[0]) * dir[0] + (z - la[2]) * dir[2]) / (dl * dl);
    const off = Math.abs((x - la[0]) * side[0] + (z - la[2]) * side[2]);
    if (t > -0.05 && t < 1.05 && off < 14) continue;
    // in clumps
    if (noise(x * 2.3 + 40, z * 2.1) < -0.05) continue;
    const g = height(x, z);
    const h = 9 + R() * 12;
    const rr = h * (0.24 + R() * 0.08);
    const near = Math.hypot(x, z) < 300;
    const tiers = near ? 3 : 2,
      sides = near ? 6 : 5;
    const shade = 0.8 + R() * 0.4;
    if (near)
      b.lathe(
        x,
        z,
        [
          [0.35, g - 0.5],
          [0.3, g + h * 0.2],
        ],
        4,
        as("timber", lin("#4a3a30")),
      );
    for (let k = 0; k < tiers; k++) {
      const f = k / tiers;
      const y0 = g + h * (0.12 + f * 0.62),
        y1 = g + h * (tiers - 1 === k ? 1 : 0.12 + (f + 1 / tiers) * 0.62 + 0.14),
        r0 = rr * (1 - f * 0.72),
        ym = y0 + (y1 - y0) * 0.42;
      b.lathe(
        x,
        z,
        [
          [r0, y0],
          [r0 * 0.56, ym],
        ],
        sides,
        mul(pine, shade * (0.75 + 0.25 * f)),
      );
      b.lathe(
        x,
        z,
        [
          [r0 * 0.56, ym],
          [k === tiers - 1 ? 0.01 : r0 * 0.2, y1],
        ],
        sides,
        mul(pineSnow, 0.62 + 0.2 * f),
      );
    }
    n++;
  }
  root.add(...b.meshes(envMaterial(c.air, c.time)));
  // the arena's own lamps glowing in the cold air (data/lights.json: every baked lamp gets a halo in its colour),
  // warning beacons blinking on the barrier runs, the mast and the bank frames, the mast floods' cone
  const hall = (lightsJson.tundra as unknown as { lamps: { p: V3; color: string; power: number }[] }).lamps;
  hall.forEach((L, i) => {
    const y = L.p[1];
    const beacon = y === 1.4 || y === 3,
      mast = y > 20,
      small = y === -0.6;
    if (c.lite && small && i % 2) return;
    lights.push({
      p0: [L.p[0], y + (beacon ? -0.35 : 0), L.p[2]],
      col: mul(lin(L.color), mast ? 1.6 : small ? 0.45 : 0.6),
      size: mast ? 5 : small ? 1.2 : beacon ? 1.2 : 1.7,
      ...(beacon ? { blink: 0.7, duty: 0.4, phase: i * 0.37 } : {}),
    });
  });
  lights.push({ p0: [-88, 23.9, 52], col: [3.2, 0.12, 0.06], size: 2.2, blink: 0.55, duty: 0.35 });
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
  for (const sz of [-1, 1])
    for (let x = -124; x <= 124; x += 62)
      lights.push({ p0: [x, 30.7, sz * 96.5], col: [2.4, 0.1, 0.05], size: 1.5, blink: 0.4, duty: 0.6, phase: 0.2 });
  // the light banks' throw in the snowy air: one leaning cone per bay, from the frame down to where its spot lands
  // (data/lights.json `spots`), and the rig's soffit lamps
  const spots = (lightsJson.tundra as unknown as { spots: { p: V3; at: V3 }[] }).spots;
  const bankCol = mul(lin("#dfe8ff"), c.lite ? 0.012 : 0.018);
  root.add(
    cones(
      [
        { p: [-84.5, 20.3, 52], w: 4.4, d: 0.8, h: 20.3, spread: 9, col: mul(lin("#ffc27a"), c.lite ? 0.05 : 0.07) },
        ...spots
          .filter((_, i) => !c.lite || i % 2 === 0)
          .map((S) => ({
            p: [S.p[0], S.p[1] - 0.5, S.p[2] + (S.p[2] < 0 ? 6 : -6)] as V3,
            w: 22,
            d: 2,
            h: S.p[1] - 0.5,
            spread: 5,
            col: bankCol,
            lean: [S.at[0] - S.p[0], S.at[2] - S.p[2] - (S.p[2] < 0 ? 6 : -6)] as [number, number],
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
  root.add(snowfall(c.def, c.air, c.time, c.lite));
  // mountains: three ranges, the nearest darkest; snow lit by the moon
  const range = lin("#2c3548"),
    cap = mul(lin("#c8d6f0"), 0.75);
  root.add(
    rings(
      [
        { r: 600, y0: 40, h: 230, style: "ridge", seed: 3, col: range, haze: 0.15, acc: cap },
        { r: 720, y0: 20, h: 330, style: "ridge", seed: 11, col: mul(range, 1.2), haze: 0.35, acc: cap },
        { r: 850, y0: 0, h: 430, style: "ridge", seed: 23, col: mul(range, 1.3), haze: 0.55, acc: mul(cap, 0.9) },
      ],
      c.air,
      c.time,
      moonDir,
    ),
  );
  return { root };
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
        vec3 col = alb * (vLit * 0.6 + moonCol * ml * 1.6);
        gl_FragColor = vec4(air(col, d), 1.0);
      }`,
  });
  const m = new THREE.Mesh(g, mat);
  m.matrixAutoUpdate = false;
  return m;
}
