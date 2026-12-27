// Road Kill's surroundings: the arena sits inside a freeway interchange at twilight. Elevated freeways on round
// piers pass on all four sides (two levels north and south where they cross), a looping ramp in the north-east,
// streams of head- and tail-lights both ways, tall lamp masts, billboards on poles, a refinery on the east edge with
// distillation columns, tank farms, lit pipe racks and burning flares against the sunset; warehouses and lots fill in
// between; a smoggy orange sky with clouds, the sun just down in the east-south-east.
import type { EnvCtx, Surround } from "../surround.ts";
import { Builder, envGroup, envMaterial, lin, mul, puffs, rng, sparks, type Lamp, type Spark, type V3 } from "./kit.ts";
import { traffic, type Stream } from "./traffic.ts";
import { arenaGeo } from "../arenaPrep.ts";
import { as } from "./envTex.ts";
import { ranges } from "./ranges.ts";
import { lampPosts, RoadKind, streetGround, type StreetPlan } from "./street.ts";
import { shed, skyline, works } from "./towers.ts";

/** sRGB hex to linear (kit.ts `lin` linearises twice: every colour here went dark and red through it). */
const hex = (c: string): V3 => {
  const f = (i: number) => {
    const v = parseInt(c.slice(i, i + 2), 16) / 255;
    return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  };
  return [f(1), f(3), f(5)];
};

// just outside the arena's walls (H 124 + 4); the freeways and the refinery keep their distance from it
const H = 128;
type P2 = [number, number];

export function roadkill(c: EnvCtx): Surround {
  const root = envGroup();
  c.air.haze = hex("#35304c");
  c.air.density *= 0.42;
  const R = rng(7);
  const sunDir: V3 = [0.8, 0.36, -0.5];
  const sodium = hex("#ffb46e");
  const lamps: Lamp[] = [];
  const lights: Spark[] = [];
  const conc = as("concrete", hex("#8c8882")),
    road = as("asphalt", hex("#36363c")),
    steel = as("steel", hex("#50525a"));

  // freeways: centre polylines (x, z) at a height; 4 lanes each way
  interface Fwy {
    pts: P2[];
    y: number;
    w: number;
  }
  const arc = (cx: number, cz: number, r: number, a0: number, a1: number, n: number): P2[] =>
    Array.from({ length: n + 1 }, (_, i) => {
      const a = a0 + ((a1 - a0) * i) / n;
      return [cx + Math.cos(a) * r, cz + Math.sin(a) * r];
    });
  const FW: Fwy[] = [
    {
      pts: [
        [-700, -179],
        [700, -179],
      ],
      y: 20,
      w: 26,
    },
    {
      pts: [
        [-700, 189],
        [700, 189],
      ],
      y: 20,
      w: 26,
    },
    {
      pts: [
        [-184, -700],
        [-184, 700],
      ],
      y: 34,
      w: 22,
    },
    {
      pts: [
        [179, -700],
        [179, 700],
      ],
      y: 34,
      w: 22,
    },
    // the loop ramp NE between the two levels
    { pts: arc(264, 274, 60, Math.PI, Math.PI * 2.5, 18), y: 27, w: 9 },
  ];
  for (const f of FW)
    for (let i = 0; i < f.pts.length - 1; i++) {
      const [x0, z0] = f.pts[i],
        [x1, z1] = f.pts[i + 1];
      const L = Math.hypot(x1 - x0, z1 - z0);
      for (let t = 30; t < L; t += 60) {
        const x = x0 + ((x1 - x0) * t) / L,
          z = z0 + ((z1 - z0) * t) / L;
        if (Math.hypot(x, z) < 900) lamps.push({ p: [x, f.y + 12, z], col: mul(sodium, 1.6), r: 6 });
      }
    }
  const RX = 384;
  const flares: V3[] = [
    [RX + 120, 0, 60],
    [RX + 150, 0, 110],
  ];
  for (const [x, , z] of flares) lamps.push({ p: [x, 74, z], col: mul(hex("#ff9a3c"), 9), r: 18 });
  const b = new Builder({
    sky: mul(hex("#7484c8"), 1.25),
    ground: mul(hex("#7a6a6a"), 0.7),
    key: { dir: sunDir, col: mul(hex("#ffc88c"), 1.9) },
    lamps,
    fill: mul(hex("#6478cc"), 0.02),
  });
  // ground: surface streets on a grid (street.ts), the blocks between them yards and lots
  const GRID = [-560, -400, -240, 240, 400, 560];
  const plan: StreetPlan = {
    y: -0.06,
    roads: GRID.flatMap((v) => [
      { axis: "x" as const, c: v, t0: -720, t1: 720, hw: 8, kind: RoadKind.Main, gap: 40, off: 20 },
      { axis: "z" as const, c: v, t0: -720, t1: 720, hw: 8, kind: RoadKind.Main, gap: 40, off: 20 },
    ]),
    lampH: 9,
    lamp: mul(sodium, 1.7),
    amb: [0.75, 0.66, 0.72],
    height: undefined,
  };
  const I = H + 4;
  root.add(
    streetGround(
      plan,
      [
        [-720, -720, -I, 720],
        [I, -720, 720, 720],
        [-I, -720, I, -I],
        [-I, I, I, 720],
      ],
      c.air,
    ),
  );
  lampPosts(b, plan, lights, c.lite ? 260 : 420);
  /** A yard's surface: tarmac or crushed stone with a kerb round it. */
  const lot = (x0: number, z0: number, x1: number, z1: number, stone: boolean, k: number) => {
    const col = as("yard", mul(stone ? hex("#8a7f70") : hex("#77777a"), k));
    b.quad([x0, 0, z0], [x1, 0, z0], [x1, 0, z1], [x0, 0, z1], col, [0, 1, 0], { sub: 24 });
    for (const [cx, cz, w, d] of [
      [(x0 + x1) / 2, z0, x1 - x0, 0.3],
      [(x0 + x1) / 2, z1, x1 - x0, 0.3],
      [x0, (z0 + z1) / 2, 0.3, z1 - z0],
      [x1, (z0 + z1) / 2, 0.3, z1 - z0],
    ])
      b.box(cx, -0.1, cz, w, 0.32, d, 0, mul(conc, 0.9), { sub: 60 });
  };
  {
    // every block between the streets (and the strip between the arena's service road and the first of them)
    const E = [-560, -400, -240, 240, 400, 560];
    let n = 0;
    for (let i = 0; i < 5; i++)
      for (let j = 0; j < 5; j++) {
        if (i === 2 && j === 2) continue;
        const [xa, xb, za, zb] = [E[i] + 14, E[i + 1] - 14, E[j] + 14, E[j + 1] - 14];
        const cx = i === 2 ? 3 : 1,
          cz = j === 2 ? 3 : 1;
        for (let p = 0; p < cx; p++)
          for (let q = 0; q < cz; q++) {
            n++;
            const w = (xb - xa) / cx,
              d = (zb - za) / cz;
            lot(
              xa + p * w + 1,
              za + q * d + 1,
              xa + (p + 1) * w - 1,
              za + (q + 1) * d - 1,
              (n * 7) % 5 < 2,
              0.8 + ((n * 13) % 7) * 0.06,
            );
          }
      }
    for (const s of [-1, 1]) {
      const [a, z] = [s > 0 ? I + 15 : -226, s > 0 ? 226 : -I - 15];
      lot(-226, a, 226, z, s > 0, 1);
      lot(a, -I - 14, z, I + 14, s < 0, 0.95);
    }
  }
  // the arena wall from outside (the baked arena has no light out here: the orbit saw a black box): a precast face
  // with buttresses and a plinth, lit like everything else out here; a service road round its foot, lamps on the wall
  for (const [sx, sz] of [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ]) {
    const yaw = sx ? Math.PI / 2 : 0;
    const at = (t: number, o: number): [number, number] => (sx ? [sx * (H + o), t] : [t, sz * (H + o)]);
    const [ax, az] = at(0, 9.2);
    b.box(ax, -0.4, az, 2 * H + 36.8, 0.43, 18, yaw, road);
    const [fx, fz] = at(0, 0.2);
    b.box(fx, 0, fz, 2 * H + 0.8, 13.9, 0.4, yaw, mul(conc, 0.7));
    const [px, pz] = at(0, 0.55);
    b.box(px, 0, pz, 2 * H + 1.5, 1.1, 0.5, yaw, mul(conc, 0.7));
    for (let t = -H + 8; t <= H - 8; t += 16) {
      const [x, z] = at(t, 0.65);
      b.box(x, 0, z, 1.4, 13.9, 0.9, yaw, mul(conc, 0.8));
      if (c.lite || (t / 16) % 2) continue;
      const [lx, lz] = at(t + 8, 0.7);
      b.box(lx, 7.6, lz, 0.9, 0.3, 0.5, yaw, steel);
      lamps.push({ p: [lx + sx * 1.2, 7.2, lz + sz * 1.2], col: mul(sodium, 1.3), r: 9 });
      lights.push({ p0: [lx + sx * 0.3, 7.5, lz + sz * 0.3], col: mul(sodium, 2.2), size: 0.7 });
    }
  }
  // container yards and trailer parks in the lots between the service road and the freeways (the orbit looked down
  // on bare ground): stacks one to three high in rows, a few lamp masts over them
  const BOX = ["#8a6a30", "#80492c", "#6c7078", "#34496a", "#642a26", "#3e5646", "#96938a"].map((h) =>
    as("clad", hex(h)),
  );
  const yard = (cx: number, cz: number, alongX: boolean, rows: number, n: number) => {
    for (let i = 0; i < rows; i++)
      for (let k = 0; k < n; k++) {
        if (R() < 0.18) continue;
        const u = (k - (n - 1) / 2) * 13.4,
          v = (i - (rows - 1) / 2) * 3.4 + (i > 1 ? 4 : 0);
        const x = cx + (alongX ? u : v),
          z = cz + (alongX ? v : u);
        const high = c.lite ? 1 : 1 + Math.floor(R() * R() * 3.2);
        for (let h = 0; h < high; h++)
          b.box(x, h * 2.6, z, alongX ? 12.2 : 2.44, 2.6, alongX ? 2.44 : 12.2, 0, BOX[Math.floor(R() * BOX.length)]);
      }
    const [mx, mz] = alongX ? [cx, cz - rows * 1.7 - 5] : [cx - rows * 1.7 - 5, cz];
    b.bar([mx, 0, mz], [mx, 16, mz], 0.3, steel, true);
    lamps.push({ p: [mx, 15, mz], col: mul(hex("#dfeaff"), 2.2), r: 12 });
    lights.push({ p0: [mx, 16.2, mz], col: [2.6, 2.8, 3.2], size: 1.1 });
  };
  for (const s of [-1, 1]) {
    yard(-70, s * 158, true, 4, 5);
    yard(40, s * 158, true, 3, 6);
    yard(s * 156, -60, false, 4, 5);
    yard(s * 156, 50, false, 3, 4);
  }
  // the pole billboards' backs (src/view/billboards.ts draws a plain box): walers and stiffeners, a service catwalk
  // with a rail and a ladder, braces to the poles, lamp arms over the face
  for (const bd of arenaGeo(c.def).boards.filter((q) => q.tag === "pole")) {
    const a = (bd.yaw * Math.PI) / 180;
    const n: V3 = [Math.sin(a), 0, Math.cos(a)],
      r: V3 = [Math.cos(a), 0, -Math.sin(a)];
    const d = (bd.frame ?? 0.6) + 0.02;
    const P = (s: number, y: number, back: number): V3 => [
      bd.p[0] + r[0] * s - n[0] * back,
      bd.p[1] + y,
      bd.p[2] + r[2] * s - n[2] * back,
    ];
    const hw = bd.w / 2 + 0.2;
    const galv = as("galv", hex("#8c9098")),
      rust = hex("#6a5a50");
    for (const y of [0.35, bd.h / 2, bd.h - 0.35]) b.bar(P(-hw, y, d + 0.1), P(hw, y, d + 0.1), 0.22, galv);
    for (let q = -hw + 0.6; q <= hw - 0.5; q += (2 * hw - 1.2) / 8)
      b.bar(P(q, 0, d + 0.24), P(q, bd.h, d + 0.24), 0.14, rust);
    // catwalk under the back edge: grating, toe rail, handrail on posts
    b.bar(P(-hw, -0.5, d + 0.7), P(hw, -0.5, d + 0.7), 1.0, mul(galv, 0.7));
    b.bar(P(-hw, 0.6, d + 1.2), P(hw, 0.6, d + 1.2), 0.07, galv);
    b.bar(P(-hw, 0.05, d + 1.2), P(hw, 0.05, d + 1.2), 0.05, galv);
    for (let q = -hw; q <= hw + 0.01; q += (2 * hw) / 8) b.bar(P(q, -0.5, d + 1.2), P(q, 0.6, d + 1.2), 0.06, galv);
    for (const sgn of [-0.3, 0.3]) {
      const px = bd.w * sgn;
      // braces from the poles up to the top waler, a ladder up the left pole to the catwalk
      b.bar(P(px, -4.5, d + 0.3), P(px - Math.sign(sgn) * 3.2, -0.5, d + 0.9), 0.14, rust);
      b.bar(P(px, -4.5, d + 0.3), P(px + Math.sign(sgn) * 3.2, -0.5, d + 0.9), 0.14, rust);
    }
    if (!c.lite) {
      for (const o of [-0.22, 0.22])
        b.bar(P(-bd.w * 0.3 + o, -14, d + 0.6), P(-bd.w * 0.3 + o, -0.5, d + 0.6), 0.05, galv);
      for (let y = -13.6; y < -0.6; y += 0.45)
        b.bar(P(-bd.w * 0.3 - 0.22, y, d + 0.6), P(-bd.w * 0.3 + 0.22, y, d + 0.6), 0.035, galv);
    }
    // lamp arms out over the face, their glow on it
    for (let q = -hw + 2; q <= hw - 2 + 0.01; q += (2 * hw - 4) / 3) {
      b.bar(P(q, bd.h + 0.1, 0), P(q, bd.h + 0.5, -1.5), 0.07, galv);
      b.bar(P(q - 0.3, bd.h + 0.5, -1.5), P(q + 0.3, bd.h + 0.5, -1.5), 0.16, galv);
      lights.push({ p0: P(q, bd.h + 0.38, -1.5), col: [2.4, 2.2, 1.9], size: 0.55 });
    }
  }
  // decks: slab, parapets with a lit seam, round piers with caps; lamp masts every 60 m
  for (const f of FW) {
    for (let i = 0; i < f.pts.length - 1; i++) {
      const [x0, z0] = f.pts[i],
        [x1, z1] = f.pts[i + 1];
      const L = Math.hypot(x1 - x0, z1 - z0);
      const tx = (x1 - x0) / L,
        tz = (z1 - z0) / L;
      const nx = -tz,
        nz = tx;
      const yaw = Math.atan2(tx, tz);
      const step = f.pts.length > 2 ? L : 40;
      for (let s = 0; s < L - 0.1; s += step) {
        const e = Math.min(L, s + step);
        const cx = x0 + tx * ((s + e) / 2),
          cz = z0 + tz * ((s + e) / 2);
        if (Math.hypot(cx, cz) > 950) continue;
        // a thin slab on steel box girders (a shadow line under the fascia), an open joint between spans, a
        // parapet with a steel rail
        const sl = f.pts.length > 2 ? e - s + 0.4 : e - s - 0.3;
        b.box(cx, f.y - 0.7, cz, f.w, 0.7, sl, yaw, conc, { top: road });
        for (const g of Math.hypot(cx, cz) > 420 ? [] : f.w > 12 ? [-0.3, 0, 0.3] : [0])
          b.box(
            cx + nx * g * f.w,
            f.y - 1.6,
            cz + nz * g * f.w,
            f.w > 12 ? f.w * 0.2 : f.w * 0.5,
            0.9,
            sl,
            yaw,
            mul(hex("#55525a"), 0.8),
          );
        for (const sd of [-1, 1]) {
          const ox = nx * sd * (f.w / 2 - 0.3),
            oz = nz * sd * (f.w / 2 - 0.3);
          b.box(cx + ox, f.y, cz + oz, 0.6, 0.9, sl, yaw, mul(conc, 1.1));
          b.bar(
            [x0 + tx * s + ox, f.y + 1.25, z0 + tz * s + oz],
            [x0 + tx * e + ox, f.y + 1.25, z0 + tz * e + oz],
            0.07,
            steel,
          );
          if (f.pts.length === 2)
            for (let q = s + 2.5; q < e; q += 5) {
              const px = x0 + tx * q + ox,
                pz = z0 + tz * q + oz;
              if (!c.lite && Math.hypot(px, pz) < 260) b.bar([px, f.y + 0.9, pz], [px, f.y + 1.25, pz], 0.05, steel);
            }
        }
        if (f.w > 12) b.box(cx, f.y, cz, 0.6, 0.9, e - s + 0.4, yaw, mul(conc, 1.1));
      }
      for (let t = f.pts.length > 2 ? L / 2 : 20; t < L; t += f.pts.length > 2 ? L : 40) {
        const x = x0 + tx * t,
          z = z0 + tz * t;
        if (Math.hypot(x, z) > 950) continue;
        for (const sd of f.w > 12 ? [-1, 1] : [0]) {
          const px = x + nx * sd * f.w * 0.25,
            pz = z + nz * sd * f.w * 0.25;
          b.lathe(
            px,
            pz,
            [
              [1.4, -1],
              [1.4, f.y - 3.4],
              [2.2, f.y - 1.6],
            ],
            10,
            conc,
          );
        }
        b.box(x, f.y - 3.4, z, f.w * 0.8, 1.8, 2.4, yaw, mul(conc, 0.9));
      }
      // lamp masts on the median
      for (let t = 30; t < L; t += 60) {
        const x = x0 + tx * t,
          z = z0 + tz * t;
        if (Math.hypot(x, z) > 900 || f.w < 12) continue;
        b.bar([x, f.y, z], [x, f.y + 12, z], 0.2, steel, true);
        for (const sd of [-1, 1]) {
          b.bar([x, f.y + 12, z], [x + nx * sd * 3, f.y + 12.3, z + nz * sd * 3], 0.12, steel, true);
          lights.push({ p0: [x + nx * sd * 3, f.y + 12, z + nz * sd * 3], col: mul(sodium, 3), size: 1.3 });
        }
      }
    }
  }
  // traffic (env/traffic.ts): vehicles carry the head- and tail-lights; three lanes each way on the freeways, the
  // loop ramp's single lane, sparse cars on the surface streets
  const streams: Stream[] = [];
  let lane = 0;
  for (const f of FW) {
    if (f.pts.length > 2) {
      streams.push({
        arc: { c: [264, f.y, 274], r: 60, a0: Math.PI, a1: Math.PI * 2.5 },
        n: c.lite ? 3 : 6,
        speed: 15,
        seed: 91,
      });
      continue;
    }
    const [x0, z0] = f.pts[0],
      [x1, z1] = f.pts[1];
    const L = Math.hypot(x1 - x0, z1 - z0);
    const nx = -(z1 - z0) / L,
      nz = (x1 - x0) / L;
    for (const ln of [3, 6.5, 9.5])
      for (const sd of [-1, 1]) {
        const off = ln * sd;
        const a: V3 = [x0 + nx * off, f.y, z0 + nz * off],
          bb: V3 = [x1 + nx * off, f.y, z1 + nz * off];
        streams.push({
          a: sd > 0 ? a : bb,
          b: sd > 0 ? bb : a,
          n: c.lite ? 12 : ln > 9 ? 20 : 24,
          speed: (ln > 9 ? 23 : ln > 5 ? 27 : 31) * (0.92 + R() * 0.16),
          seed: ++lane,
          trucks: ln > 9 ? 0.45 : ln > 5 ? 0.12 : 0.02,
        });
      }
  }
  for (const v of [-560, -400, -240, 240, 400, 560])
    for (const s of [-1, 1])
      for (const sd of [-1, 1]) {
        const a: V3 = s > 0 ? [v + sd * 2, 0.1, -700] : [-700, 0.1, v + sd * 2],
          bb: V3 = s > 0 ? [v + sd * 2, 0.1, 700] : [700, 0.1, v + sd * 2];
        streams.push({ a: sd > 0 ? a : bb, b: sd > 0 ? bb : a, n: c.lite ? 4 : 8, speed: 13 + R() * 2, seed: ++lane });
      }
  // the yards in use: painted bays with trailers and tractors backed into them, rows of parked cars, light masts, barriers
  const stand = (x: number, z: number, dx: number, dz: number, truck: boolean) =>
    streams.push({
      a: [x, 0.05, z],
      b: [x + dx, 0.05, z + dz],
      n: 1,
      speed: 0,
      seed: ++lane,
      trucks: truck ? 1 : 0,
      parked: true,
    });
  const paint = as("asphalt", [0.5, 0.49, 0.45]);
  const bays = (cx: number, cz: number, alongX: boolean, n: number, truck: boolean, face: number) => {
    const w = truck ? 4.4 : 2.9,
      len = truck ? 17 : 5.4;
    for (let i = 0; i <= n; i++) {
      const u = (i - n / 2) * w;
      b.box(cx + (alongX ? u : 0), 0, cz + (alongX ? 0 : u), alongX ? 0.18 : len, 0.05, alongX ? len : 0.18, 0, paint, {
        faces: "Y",
        sub: 1e3,
      });
      if (i === n || R() < 0.32) continue;
      const v = u + w / 2;
      stand(cx + (alongX ? v : 0), cz + (alongX ? 0 : v), alongX ? 0 : face, alongX ? face : 0, truck);
    }
  };
  const mast = (x: number, z: number) => {
    b.box(x, 0, z, 1.1, 0.9, 1.1, 0, conc, { sub: 60 });
    b.bar([x, 0.9, z], [x, 15, z], 0.17, steel);
    b.box(x, 15, z, 2.6, 0.3, 0.7, 0, steel, { sub: 60 });
    lights.push({ p0: [x, 14.8, z], col: mul(sodium, 2.4), size: 1 });
  };
  const barriers = (x0: number, z0: number, x1: number, z1: number) => {
    const n = Math.round(Math.hypot(x1 - x0, z1 - z0) / 3.4);
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n,
        ax = Math.abs(x1 - x0) > Math.abs(z1 - z0);
      const x = x0 + (x1 - x0) * t,
        z = z0 + (z1 - z0) * t;
      b.box(x, 0, z, ax ? 3.1 : 0.6, 0.3, ax ? 0.6 : 3.1, 0, conc, { sub: 60 });
      b.box(x, 0.3, z, ax ? 3.1 : 0.28, 0.6, ax ? 0.28 : 3.1, 0, conc, { sub: 60 });
    }
  };
  for (const s of [-1, 1]) {
    // between the arena's service road and the freeways
    bays(-150, s * 212, true, 12, true, -s);
    bays(20, s * 212, true, 14, true, -s);
    bays(118, s * 212, true, 16, false, -s);
    bays(s * 214, -104, false, 12, true, -s);
    bays(s * 214, 0, false, 18, false, s);
    bays(s * 214, 104, false, 12, true, -s);
    for (const u of [-90, 0, 90]) {
      mast(u + 32, s * 200);
      mast(s * 202, u + 36);
    }
    barriers(-215, s * 224, 215, s * 224);
    barriers(s * 224, -140, s * 224, 140);
    // the blocks across the first street
    for (const u of [-150, 0, 150]) {
      bays(u, s * 268, true, 14, u === 0, s);
      bays(s * 268, u + 20, false, 14, u !== 0, s);
      mast(u + 40, s * 284);
    }
  }
  const cars = traffic(streams, c.air, c.time, { sky: mul(hex("#7078b8"), 0.5), lamp: mul(sodium, 0.45) });
  lights.push(...cars.lights);
  root.add(cars.mesh);
  // the refinery east: columns, tanks, racks, flare stacks; lit by sodium floods
  const tank = as("tank", hex("#a8a298"));
  for (let i = 0; i < 10; i++) {
    const x = RX + 30 + (i % 5) * 38,
      z = -260 + Math.floor(i / 5) * 46;
    b.lathe(
      x,
      z,
      [
        [15, 0],
        [15, 12],
        [14, 13],
      ],
      20,
      tank,
      { top: mul(tank, 0.7) },
    );
  }
  for (let i = 0; i < 9; i++) {
    const x = RX + (i % 3) * 26 + 20,
      z = -40 + Math.floor(i / 3) * 30;
    const h = 30 + R() * 35,
      r = 2.5 + R() * 2.5;
    b.lathe(
      x,
      z,
      [
        [r, 0],
        [r, h],
        [r * 0.6, h + 2],
      ],
      10,
      as("tank", hex("#78767a")),
    );
    for (let y = 8; y < h; y += 9) {
      b.lathe(
        x,
        z,
        [
          [r + 1.2, y],
          [r + 1.2, y + 0.3],
        ],
        10,
        steel,
      );
      lights.push({ p0: [x + r + 1.2, y + 0.6, z], col: mul(sodium, 2.2), size: 0.6 });
    }
    lights.push({ p0: [x, h + 2.4, z], col: [3.5, 0.15, 0.05], size: 0.8, blink: 0.5, duty: 0.5, phase: R() });
  }
  for (let k = 0; k < 14; k++) {
    const z = -120 + k * 14;
    for (const x of [RX - 10, RX - 2]) b.bar([x, 0, z], [x, 10, z], 0.3, steel, true);
    b.bar([RX - 10, 10, z], [RX - 2, 10, z], 0.3, steel, true);
    lights.push({ p0: [RX - 6, 9.6, z], col: mul(sodium, 2), size: 0.7 });
  }
  for (const x of [RX - 9, RX - 6, RX - 3]) b.bar([x, 10.6, -120], [x, 10.6, 62], 0.4, hex("#7a6a5a"), true);
  const steam: Parameters<typeof puffs>[1] = [];
  for (const [x, , z] of flares) {
    b.bar([x, 0, z], [x, 70, z], 1, hex("#5a5650"), true);
    for (let k = 0; k < 6; k++)
      lights.push({
        p0: [x + (R() - 0.5) * 3, 74 + k * 3.2, z],
        col: mul(hex("#ffa040"), 6 - k * 0.6),
        size: 11 - k * 1.2,
        blink: 3 + R() * 4,
        duty: 0.8,
        phase: R(),
      });
    steam.push({ p: [x, 78, z], r: 2, h: 90, n: 18, col: mul(hex("#3a2a2a"), 0.12), lit: mul(hex("#ff9a50"), 0.3) });
  }
  // warehouses and lots between the freeways and the arena wall, low so the freeways read over them
  let seed = 3;
  const sheds: [number, number, number, number, number][] = [];
  for (let i = 0; i < 260; i++) {
    const a = R() * Math.PI * 2,
      r = 200 + R() * 420;
    const x = Math.cos(a) * r,
      z = Math.sin(a) * r;
    if (Math.max(Math.abs(x), Math.abs(z)) < H + 50) continue;
    if (x > RX - 20 && x < RX + 220 && z > -300 && z < 140) continue;
    const w = 30 + R() * 40,
      d = 22 + R() * 26,
      m = Math.hypot(w, d) / 2;
    // (clear of the freeways' piers and the streets; none through another)
    if (
      FW.some(
        (f) =>
          f.pts.length === 2 &&
          Math.abs(f.pts[0][0] === f.pts[1][0] ? x - f.pts[0][0] : z - f.pts[0][1]) < f.w * 0.5 + m * 0.8,
      )
    )
      continue;
    if (GRID.some((g) => Math.min(Math.abs(x - g), Math.abs(z - g)) < 10 + m)) continue;
    if (sheds.some((o) => Math.hypot(o[0] - x, o[1] - z) < Math.hypot(o[2], o[3]) / 2 + m)) continue;
    if (Math.hypot(x - 264, z - 274) < 66 + m) continue;
    sheds.push([x, z, w, d, 8 + R() * 8]);
  }
  for (const [x, z, w, d, h] of sheds) {
    const yaw = Math.round(R()) * Math.PI * 0.5;
    shed(
      b,
      {
        x,
        z,
        w,
        d,
        h,
        yaw,
        seed: seed++,
        col: hex(["#7d8a92", "#9a8a6c", "#5f7a74", "#a8a49a", "#8a5a48"][seed % 5]),
        detail: Math.hypot(x, z) < 330 && !c.lite ? 2 : 0,
      },
      R,
    );
    lights.push({ p0: [x + (w / 2) * Math.cos(yaw), h - 1, z], col: mul(sodium, 1.8), size: 0.8 });
  }
  // the dusk lights of the wider city: dots on the far grid
  for (let i = 0; i < 260; i++) {
    const a = R() * Math.PI * 2,
      r = 640 + R() * 120;
    lights.push({ p0: [Math.cos(a) * r, 1 + R() * 12, Math.sin(a) * r], col: mul(sodium, 1 + R()), size: 0.9 });
  }
  skyline(b, { n: c.lite ? 40 : 80, r0: 690, r1: 800, h: [24, 150], seed: 33, a0: 1.0, a1: 5.08 }, lights);
  works(b, { n: c.lite ? 10 : 18, r0: 660, r1: 760, seed: 31, a0: -1.2, a1: 1.0 }, lights);
  root.add(...b.meshes(envMaterial(c.air, c.time)));
  // the sun's disc, low in the haze on the bearing of the baked key (themes.ts sky.sun)
  // (only at the designed hour: the sky has its own that moves)
  const disc = sparks([{ p0: [0.8 * 880, 0.09 * 880, -0.5 * 880], col: [26, 13, 3.2], size: 36 }], c.air, c.time);
  disc.userData.day = "look";
  root.add(disc);
  root.add(sparks(lights, c.air, c.time));
  root.add(puffs("steam", steam, c.air, c.time));
  root.add(
    ranges(
      [
        { r: 840, y0: -20, h: 110, len: 1000, off: 0.4, haze: 0.2 },
        { r: 900, y0: -4, h: 160, len: 1450, off: 0.1, haze: 0.45 },
      ],
      c.air,
      { light: [0.3, 0.2, 0.2] },
    ),
  );
  return { root };
}
