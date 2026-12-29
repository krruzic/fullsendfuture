// HIRISE's surroundings: the car park's four play decks are the top of a ten-storey structure among the towers of a
// night city. Below the play space its lower decks (a shell of spandrels and tube-lit openings round the footprint,
// shops at street level), the streets 40 m down with streams of traffic, a glass office tower hard against the north
// side and an apartment block across the east alley (lit windows you look into), a lower neighbour to the south with
// a helipad and a rooftop bar, an open avenue west toward the landmark towers, blocks of towers all round with
// aviation lamps and lit signs, two skyline rings. Deco only: nothing inside the air fence (test/surround.ts).
import type { EnvCtx, Surround } from "../surround.ts";
import type { Board } from "../billboards.ts";
import { FH, HX, HZ, LEVELS, LEVEL_TINT } from "../../sim/arenas/hirise.ts";
import { building, type Bldg } from "./city.ts";
import {
  Builder,
  envGroup,
  envMaterial,
  FONTS,
  HI,
  labels,
  lin,
  mul,
  puffs,
  rng,
  shopRow,
  SHOP_H,
  sparks,
  Steel,
  Win,
  type Label,
  type Lamp,
  type Spark,
  type V3,
} from "./kit.ts";
import { as } from "./envTex.ts";
import { bayW, crown, crownH, facadeOf, storeyH, wall, type Crown, type Wall } from "./facadeTex.ts";
import { skyline } from "./towers.ts";
import { barRoof } from "./rooftop.ts";
import { cards } from "./ranges.ts";
import {
  bakeLamps,
  bits,
  busStop,
  dumpster,
  lampPosts,
  onCarriageway,
  onRoad,
  parkedCars,
  RoadKind,
  signals,
  streetGround,
  trafficFlow,
  tree,
  VehicleKind,
  vehicles,
  type Road,
  type StreetPlan,
  type Vehicle,
} from "./street.ts";
import { Surf } from "./surfaces.ts";

/** Street level under the play decks (m). */
export const STREET = -40;
/** The neighbours: the office tower (north), the apartment block (east), the low block with the helipad (south). */
export const TOWER = { x: 6, z: HZ + 14 + 22, w: 96, d: 44, h: 150 };
export const FLATS = { x: HX + 15 + 20, z: -4, w: 39.6, d: 86.4, h: 100 };
export const PAD = { x: -8, z: -(HZ + 16 + 30), w: 86, d: 60, h: 56 };
/** Sponsor boards on the neighbours' roofs, facing the decks: each stands on its roof (legs) in a braced frame with
 * a catwalk and floods (boardRig below); drawn with the arena's billboards (surround.ts). */
const T_ROOF = STREET + 10 + Math.floor((TOWER.h - 10) / HI.officeStorey) * HI.officeStorey + 10.2,
  F_ROOF = STREET + SHOP_H + 2.9 + Math.floor((FLATS.h - SHOP_H - 2.9) / HI.flatStorey) * HI.flatStorey + 0.9,
  P_ROOF = STREET + 8 + Math.floor((PAD.h - 8) / HI.officeStorey) * HI.officeStorey,
  W_ROOF = STREET + SHOP_H + 3 * HI.flatStorey + 0.2;
export function hiriseBoards(): Board[] {
  const B = (x: number, roof: number, z: number, yaw: number, w: number, h: number): Board => ({
    p: [x, roof + 4.2, z],
    yaw,
    w,
    h,
    kind: "wide",
    lit: 1,
    frame: 0.5,
    legs: 4.2,
  });
  return [
    B(FLATS.x - 8, F_ROOF, FLATS.z, 270, 26, 8),
    B(PAD.x + 20, P_ROOF, PAD.z - 22, 0, 24, 8),
    B(TOWER.x - 26, T_ROOF, TOWER.z - 14, 180, 30, 9),
    B(-62.5, W_ROOF, 61.5, 180, 20, 7),
  ];
}
/** The street grid: N-S streets at these x, E-W streets at these z (150 m apart: the traffic's green wave), the
 * avenue from the west along z = 0 into the car park's entrance; the car park's own block is two cells each way. */
const GX = [-540, -390, -240, -90, 210, 360, 510],
  GZ = [-450, -300, -150, 150, 300, 450];
const LAMP_GAP = 37.5;
/** Rooftop and blade signs: made-up companies and the sponsors (brands.md), lettered from our fonts. */
const SIGNS: [string, string, string][] = [
  ["KRONODYNE", "#c9a8ff", "#1a1226"],
  ["HOTEL ORBIT", "#ff5a7a", "#200a10"],
  ["VOLTEX", "#5ae0ff", "#06202a"],
  ["NOVA COLA", "#ff4a3a", "#2a0806"],
  ["OMNITEK", "#8ab8ff", "#0a1428"],
  ["HELIONEX", "#ffd84a", "#06282a"],
  ["PULSE", "#ff5ad8", "#28062a"],
  ["TURBOLUX", "#ffc85a", "#181006"],
  ["CRASHCOVE MUTUAL", "#6affc0", "#06241a"],
  ["LUMENX", "#e0f0ff", "#0a1420"],
  ["AEROVANCE", "#9ad8ff", "#0a1a28"],
  ["BUMPERGUARD", "#ffd060", "#0a1030"],
  ["ZEPHYR OIL", "#8ad0ff", "#0a1c2a"],
  ["THE MERIDIAN", "#ffe0a8", "#1c1408"],
  ["STOPLINE", "#ff5a4a", "#1c1c1e"],
  ["IGNIQ", "#4a9aff", "#060a14"],
];

export function hirise(c: EnvCtx): Surround {
  const root = envGroup();
  c.air.haze = lin("#4a4a66");
  c.air.fog = lin("#1e2236");
  c.air.density *= 1.7;
  const lite = c.lite;
  const R = rng(9);
  const cool = lin("#d8e8ff"),
    warm = lin("#ffd8a0"),
    lampCol: V3 = [1, 0.93, 0.82];
  const lights: Spark[] = [];
  const signsL: Label[] = [];
  const cars: Vehicle[] = [];
  // ── the street plan ──
  const E = 0.56;
  const roads: Road[] = [];
  for (const x of GX)
    roads.push({ axis: "z", c: x, t0: -700, t1: 700, hw: 8, kind: RoadKind.Main, gap: LAMP_GAP, off: LAMP_GAP / 2 });
  for (const z of GZ)
    roads.push({
      axis: "x",
      c: z,
      t0: -700,
      t1: 700,
      hw: 8,
      kind: RoadKind.Main,
      gap: LAMP_GAP,
      off: -90 + LAMP_GAP / 2,
    });
  const AVE: Road = {
    axis: "x",
    c: 0,
    t0: -700,
    t1: -90,
    hw: 11,
    kind: RoadKind.Avenue,
    gap: LAMP_GAP,
    off: -90 + LAMP_GAP / 2,
  };
  const DRIVE: Road = { axis: "x", c: 0, t0: -90, t1: -(HX + E), hw: 8.7, kind: RoadKind.Drive };
  const ALLEY_N: Road = { axis: "x", c: 50.3, t0: -90, t1: 74.2, hw: 3.2, kind: RoadKind.Alley },
    ALLEY_S: Road = { axis: "x", c: -52.5, t0: -90, t1: 74.2, hw: 3.2, kind: RoadKind.Alley },
    ALLEY_E: Road = { axis: "z", c: 74.2, t0: -150, t1: 150, hw: 3.2, kind: RoadKind.Alley };
  roads.push(AVE, DRIVE, ALLEY_N, ALLEY_S, ALLEY_E);
  const plan: StreetPlan = {
    y: STREET,
    roads,
    lampH: 9.5,
    lamp: mul(lampCol, 2.4),
    amb: mul(lin("#8a96c0"), 1.15),
    points: [],
    rects: [],
    shop: mul([1, 0.9, 0.76], 0.95),
  };
  const road = (axis: "x" | "z", cc: number) => roads.find((r) => r.axis === axis && r.c === cc && r.kind === 0)!;
  /** A wall lamp: a bracket, a lit box, its glow and its pool on the ground. */
  const wallLamp = (x: number, y: number, z: number, nx: number, nz: number, col = lampCol) => {
    b.box(
      x + nx * 0.25,
      y,
      z + nz * 0.25,
      0.14 + Math.abs(nx) * 0.4,
      0.1,
      0.14 + Math.abs(nz) * 0.4,
      0,
      lin("#2a2c30"),
    );
    b.box(x + nx * 0.45, y - 0.22, z + nz * 0.45, 0.36, 0.2, 0.36, 0, mul(col, 2.2), { emit: true });
    lights.push({ p0: [x + nx * 0.45, y - 0.3, z + nz * 0.45], col: mul(col, 1.0), size: 0.6 });
    plan.points!.push({ p: [x + nx * 1.6, y, z + nz * 1.6], r: y - STREET, col: mul(col, 4.2) });
  };
  // (the wall lamps are placed with their walls below; the bake needs every lamp first, so collect them here)
  const T = TOWER,
    F = FLATS,
    P = PAD;
  const tw = Math.round(T.w / (HI.officeBay * 4)) * HI.officeBay * 4,
    td = Math.round(T.d / (HI.officeBay * 4)) * HI.officeBay * 4;
  const pw = Math.round(P.w / (HI.officeBay * 4)) * HI.officeBay * 4,
    pd = Math.round(P.d / (HI.officeBay * 4)) * HI.officeBay * 4;
  const wl: [number, number, number, number, number][] = [];
  for (let x = -62; x <= 66; x += 25.6) wl.push([x, STREET + 5.6, T.z - td / 2 - 3, 0, -1]);
  for (let x = -62; x <= 66; x += 25.6) wl.push([x + 8, STREET + 5.6, P.z + pd / 2 + 0.1, 0, 1]);
  for (let z = -40; z <= 36; z += 19) wl.push([F.x - F.w / 2 - 0.1, STREET + 5.6, z, -1, 0]);
  const padTop = STREET + 8 + Math.floor((P.h - 8) / HI.officeStorey) * HI.officeStorey;
  const lamps: Lamp[] = [];
  const b = new Builder({
    sky: mul(lin("#7070a0"), 3.0),
    ground: mul(lin("#7c7670"), 1.5),
    groundFall: 26,
    key: { dir: [0.45, 0.5, 0.74], col: mul(lin("#c8d4ff"), 0.9) },
    lamps,
    floor: STREET,
    fill: mul(lin("#8088a8"), 0.14),
  });
  for (const w of wl) wallLamp(...w);
  const BOARDS = hiriseBoards();
  // the entrance's light
  plan.points!.push({ p: [-(HX + 6), STREET + 4, 0], r: 6, col: mul(cool, 2.6) });
  lamps.push(...bakeLamps(plan, lite ? 260 : 420));
  // the helipad's floods and the bar's glow, the decks' own light spilling onto the neighbours' faces
  lamps.push({ p: [P.x - 18, padTop + 6, P.z + 6], col: mul(cool, 3), r: 10 });
  lamps.push({ p: [P.x + 24, padTop + 4, P.z + 14], col: mul(warm, 4), r: 9 });
  for (const y of LEVELS) {
    lamps.push({ p: [0, y + 5, HZ + 4], col: mul(cool, 10), r: 12 });
    lamps.push({ p: [HX + 4, y + 5, 0], col: mul(cool, 10), r: 12 });
    // (and onto the frame's columns just outside the parapets)
    if (y < LEVELS[3])
      for (let t = -HX + 8; t < HX; t += 16.5)
        for (const s of [-1, 1]) lamps.push({ p: [t, y + 6, s * (HZ - 1)], col: mul(cool, 1.6), r: 5 });
    if (y < LEVELS[3])
      for (let t = -HZ + 5.5; t < HZ; t += 11)
        for (const s of [-1, 1]) lamps.push({ p: [s * (HX - 1), y + 6, t], col: mul(cool, 1.6), r: 5 });
  }
  const out = (x: number, z: number, m: number) => Math.abs(x) > HX + m || Math.abs(z) > HZ + m;
  let sd = 100;
  /** A flat face at height y (a roof, a deck) with a surface style. */
  const flat = (x0: number, z0: number, x1: number, z1: number, y: number, alb: V3, fac?: [number, number]) =>
    b.quad([x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1], alb, [0, 1, 0], { fac, sub: 24 });
  const parapet = (x0: number, z0: number, x1: number, z1: number, y: number, h: number, col: V3, t = 0.35) => {
    b.box((x0 + x1) / 2, y, z0 + t / 2, x1 - x0, h, t, 0, col);
    b.box((x0 + x1) / 2, y, z1 - t / 2, x1 - x0, h, t, 0, col);
    b.box(x0 + t / 2, y, (z0 + z1) / 2, t, h, z1 - z0 - 2 * t, 0, col);
    b.box(x1 - t / 2, y, (z0 + z1) / 2, t, h, z1 - z0 - 2 * t, 0, col);
  };
  const ROOF: V3 = [0.17, 0.168, 0.162];
  /** What is on a flat roof you look down on: felt, a parapet, the stair hut with its lamp, louvred plant on plinths,
   * ducts, rows of condensers, rooflights (some lit), a water tank, a mast. */
  const roofscape = (
    x0: number,
    z0: number,
    x1: number,
    z1: number,
    y: number,
    seed: number,
    wall: V3,
    o: { sky?: boolean; bare?: boolean; tank?: boolean; mast?: boolean } = {},
  ) => {
    const Q = rng(seed * 7 + 3);
    const tone = 0.8 + Q() * 0.5;
    // (the surface goes on last: it takes the light of the lamps the things on it bring)
    const surface = () => {
      b.quad(
        [x0, y + 0.02, z0],
        [x1, y + 0.02, z0],
        [x1, y + 0.02, z1],
        [x0, y + 0.02, z1],
        mul(ROOF, tone),
        [0, 1, 0],
        {
          fac: [Surf.Roof, seed % 50],
          sub: 7,
        },
      );
      parapet(x0, z0, x1, z1, y, 0.9, mul(wall, 1.1));
    };
    if (o.bare) return surface();
    const w = x1 - x0,
      d = z1 - z0;
    // a 3 x 3 grid of places, shuffled
    const cells = [0, 1, 2, 3, 4, 5, 6, 7, 8].sort(() => Q() - 0.5);
    const at = (k: number): [number, number] => [
      x0 + w * (0.2 + 0.3 * (cells[k] % 3)) + (Q() - 0.5) * w * 0.08,
      z0 + d * (0.2 + 0.3 * Math.floor(cells[k] / 3)) + (Q() - 0.5) * d * 0.08,
    ];
    const m = Math.min(w, d);
    // the stair hut: a door, a lamp over it
    {
      const [hx, hz] = at(0);
      lamps.push({ p: [hx + 2.6, y + 2.3, hz], col: mul(cool, 3.2), r: 3.2 });
      b.box(hx, y, hz, 3.4, 3.0, 4.4, 0, mul(wall, 0.95), { fac: [Surf.Precast, seed] });
      b.box(hx, y + 3.0, hz, 3.8, 0.2, 4.8, 0, mul(wall, 0.7));
      b.box(hx + 1.72, y, hz, 0.05, 2.1, 1.0, 0, lin("#3a4048"));
      b.box(hx + 1.76, y + 2.3, hz, 0.12, 0.14, 0.4, 0, mul(cool, 2.5), { emit: true });
      lights.push({ p0: [hx + 1.9, y + 2.3, hz], col: mul(cool, 0.8), size: 0.5 });
    }
    // plant: louvred units on plinths with a fan housing, a duct to the next one
    const np = m > 30 ? 3 : m > 16 ? 2 : 1;
    let last: [number, number] | null = null;
    for (let k = 0; k < np; k++) {
      const [px, pz] = at(1 + k);
      const pw2 = 2.6 + Q() * 3.4,
        pd2 = 2.2 + Q() * 2.4,
        ph = 1.7 + Q() * 1.3;
      b.box(px, y, pz, pw2 + 0.5, 0.25, pd2 + 0.5, 0, lin("#3a3a3c"));
      b.box(px, y + 0.25, pz, pw2, ph, pd2, 0, lin("#7a7e84"), { fac: [Surf.Louvre, seed + k], top: lin("#5a5e64") });
      b.lathe(
        px,
        pz,
        [
          [Math.min(pw2, pd2) * 0.36, y + 0.25 + ph],
          [Math.min(pw2, pd2) * 0.36, y + 0.5 + ph],
        ],
        10,
        lin("#3a3c40"),
        { top: lin("#141416") },
      );
      if (last && !lite) {
        const dy = y + 0.9;
        b.box((px + last[0]) / 2, dy, last[1], Math.abs(px - last[0]), 0.55, 0.7, 0, lin("#8a8e94"));
        b.box(px, dy, (pz + last[1]) / 2, 0.7, 0.55, Math.abs(pz - last[1]), 0, lin("#8a8e94"));
      }
      last = [px, pz];
    }
    // condensers in a row
    if (m > 12) {
      const [ax, az] = at(4);
      const n = 3 + Math.floor(Q() * 4),
        alongX = w > d;
      for (let k = 0; k < n; k++) {
        const cx = ax + (alongX ? (k - n / 2) * 1.7 : 0),
          cz = az + (alongX ? 0 : (k - n / 2) * 1.7);
        if (cx < x0 + 1.5 || cx > x1 - 1.5 || cz < z0 + 1.5 || cz > z1 - 1.5) continue;
        b.box(cx, y + 0.1, cz, 1.15, 0.95, 1.15, 0, lin("#a0a4a8"), { top: lin("#2a2c30") });
      }
    }
    // rooflights: gabled lanterns, most of them lit from the room below
    if (o.sky && m > 14) {
      const n = m > 30 ? 3 : 2;
      for (let k = 0; k < n; k++) {
        const [sx, sz] = at(5 + k);
        const alongX = w > d;
        const L = Math.min(alongX ? w : d, 22) * (0.3 + Q() * 0.15),
          W = 2.6;
        const col = Q() < 0.75 ? mul(Q() < 0.5 ? warm : cool, 0.75 + Q() * 0.5) : mul(cool, 0.06);
        if (col[0] > 0.3) lamps.push({ p: [sx, y + 1.6, sz], col: mul(col, 3.4), r: 4 });
        const p = (u: number, v: number, h: number): V3 => (alongX ? [sx + u, y + h, sz + v] : [sx + v, y + h, sz + u]);
        b.box(sx, y, sz, alongX ? L + 0.3 : W + 0.3, 0.35, alongX ? W + 0.3 : L + 0.3, 0, mul(wall, 0.8));
        for (const s of [-1, 1])
          b.quad(
            p(-L / 2, (s * W) / 2, 0.35),
            p(L / 2, (s * W) / 2, 0.35),
            p(L / 2, 0, 1.25),
            p(-L / 2, 0, 1.25),
            col,
            null,
            {
              emit: true,
              fac: [Surf.Skylight, seed + k],
              sub: 1e3,
            },
          );
        for (const s of [-1, 1])
          b.quad(
            p((s * L) / 2, -W / 2, 0.35),
            p((s * L) / 2, W / 2, 0.35),
            p((s * L) / 2, 0, 1.25),
            p((s * L) / 2, 0, 1.25),
            mul(col, 0.7),
            null,
            {
              emit: true,
              sub: 1e3,
            },
          );
      }
    }
    // a water tank on legs
    if (o.tank ?? Q() < 0.45) {
      const [tx, tz] = at(8);
      const tr = 1.9 + Q() * 0.9,
        legs = 3;
      for (const [u, v] of [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ])
        b.bar(
          [tx + u * tr * 0.7, y, tz + v * tr * 0.7],
          [tx + u * tr * 0.7, y + legs, tz + v * tr * 0.7],
          0.12,
          lin("#2a2420"),
          true,
        );
      b.lathe(
        tx,
        tz,
        [
          [tr, y + legs],
          [tr, y + legs + tr * 1.9],
          [0.1, y + legs + tr * 2.6],
        ],
        10,
        lin(Q() < 0.5 ? "#6a4a34" : "#7a8088"),
      );
    }
    if (o.mast ?? Q() < 0.5) {
      const [ax, az] = at(7);
      const ah = 7 + Q() * 12;
      b.bar([ax, y, az], [ax, y + ah, az], 0.16, lin("#3a3a3e"), true);
      for (const hh of [0.5, 0.75]) b.box(ax, y + ah * hh, az, 1.6, 0.08, 0.08, Q() * 3, lin("#3a3a3e"));
      lights.push({ p0: [ax, y + ah + 0.3, az], col: [4, 0.15, 0.05], size: 0.9, blink: 0.5, duty: 0.45, phase: Q() });
    }
    surface();
  };
  /** A lit sign on a steel frame along a roof edge (letters from our fonts), facing `yaw` (deg, 0 = +z). */
  const roofSign = (x: number, y: number, z: number, yaw: number, w: number, k: number) => {
    const [text, colr, back] = SIGNS[k % SIGNS.length];
    const h = Math.min(5.2, Math.max(2.6, (w / Math.max(5, text.length)) * 1.5));
    const an = (yaw * Math.PI) / 180;
    const rx = Math.cos(an),
      rz = -Math.sin(an),
      nx = Math.sin(an),
      nz = Math.cos(an);
    const steel = lin("#2c2e34");
    lamps.push({ p: [x + nx * 1.5, y + 1.4 + h / 2, z + nz * 1.5], col: mul(lin(colr), 2.2), r: 5 });
    lamps.push({ p: [x - nx * 1.5, y + 1.4 + h / 2, z - nz * 1.5], col: mul(lin(colr), 1.2), r: 5 });
    // posts with back stays, two rails
    for (let u = -w / 2; u <= w / 2 + 0.01; u += w / Math.max(2, Math.round(w / 4))) {
      const px = x + rx * u - nx * 0.25,
        pz = z + rz * u - nz * 0.25;
      b.bar([px, y, pz], [px, y + 1.4 + h, pz], 0.09, steel, true);
      b.bar([px, y + 1.2 + h * 0.7, pz], [px - nx * 2.4, y, pz - nz * 2.4], 0.06, steel, true);
    }
    for (const hh of [1.3, 1.5 + h])
      b.bar(
        [x - (rx * w) / 2 - nx * 0.25, y + hh, z - (rz * w) / 2 - nz * 0.25],
        [x + (rx * w) / 2 - nx * 0.25, y + hh, z + (rz * w) / 2 - nz * 0.25],
        0.07,
        steel,
        true,
      );
    signsL.push({
      p: [x, y + 1.4, z],
      yaw,
      w,
      h,
      lit: [0, 0, 0],
      emit: 1.5,
      draw: (g, cw, ch) => {
        g.clearRect(0, 0, cw, ch);
        g.fillStyle = back;
        g.globalAlpha = 0.92;
        g.fillRect(0, 0, cw, ch);
        g.globalAlpha = 1;
        g.strokeStyle = colr;
        g.lineWidth = ch * 0.035;
        g.strokeRect(ch * 0.06, ch * 0.06, cw - ch * 0.12, ch - ch * 0.12);
        g.fillStyle = colr;
        g.textAlign = "center";
        g.textBaseline = "middle";
        let px = ch * 0.74;
        g.font = `800 ${px}px ${FONTS.display}`;
        const tw2 = g.measureText(text).width;
        if (tw2 > cw * 0.88) px *= (cw * 0.88) / tw2;
        g.font = `800 ${px}px ${FONTS.display}`;
        g.fillText(text, cw / 2, ch * 0.54);
      },
    });
    // the sign's light on the roof behind and below it
    lights.push({
      p0: [x + nx * 0.6, y + 1.4 + h / 2, z + nz * 0.6],
      col: mul(lin(colr), 0.5),
      size: Math.min(w, 9) * 0.5,
    });
  };
  /** A blade sign down a wall: a lit box on brackets with the name stacked down it (both sides). */
  const bladeSign = (x: number, y: number, z: number, nx: number, nz: number, h: number, k: number) => {
    const [text, colr, back] = SIGNS[k % SIGNS.length];
    const word = text.split(" ")[0];
    const cx = x + nx * 1.5,
      cz = z + nz * 1.5;
    b.box(cx, y, cz, nx ? 2.2 : 0.5, h, nx ? 0.5 : 2.2, 0, lin(back));
    for (const hh of [0.15, 0.85]) b.bar([x, y + h * hh, z], [cx, y + h * hh, cz], 0.08, lin("#2c2e34"), true);
    for (const s of [-1, 1])
      signsL.push({
        p: [cx + (nx ? 0 : s * 0.26), y, cz + (nx ? s * 0.26 : 0)],
        yaw: nx ? (s > 0 ? 0 : 180) : s > 0 ? 90 : 270,
        w: 2.0,
        h,
        lit: [0, 0, 0],
        emit: 1.5,
        draw: (g, cw, ch) => {
          g.fillStyle = back;
          g.fillRect(0, 0, cw, ch);
          g.strokeStyle = colr;
          g.lineWidth = cw * 0.05;
          g.strokeRect(cw * 0.07, cw * 0.07, cw * 0.86, ch - cw * 0.14);
          g.fillStyle = colr;
          g.textAlign = "center";
          g.textBaseline = "middle";
          const stepY = (ch - cw * 0.4) / word.length;
          g.font = `800 ${Math.min(cw * 0.86, stepY * 1.05)}px ${FONTS.display}`;
          [...word].forEach((ch2, i) => g.fillText(ch2, cw / 2, cw * 0.2 + stepY * (i + 0.55)));
        },
      });
    lights.push({ p0: [cx, y + h / 2, cz], col: mul(lin(colr), 0.35), size: 3 });
  };

  /** What carries a sponsor board on a roof: posts with back stays and rails behind the face, a catwalk under it,
   * floods on arms washing it. */
  const boardRig = (bd: Board) => {
    const an = (bd.yaw * Math.PI) / 180;
    const nx = Math.sin(an),
      nz = Math.cos(an),
      rx = Math.cos(an),
      rz = -Math.sin(an);
    const [x, y, z] = bd.p;
    const roof = y - (bd.legs ?? 0),
      steel = lin("#30343a");
    const at = (s: number, n: number, h: number): V3 => [x + rx * s + nx * n, h, z + rz * s + nz * n];
    lamps.push({ p: at(0, 3, y + bd.h * 0.4), col: mul(warm, 5), r: 7 });
    const n = Math.max(3, Math.round(bd.w / 6));
    for (let k = 0; k <= n; k++) {
      const s = -bd.w / 2 + (bd.w * k) / n;
      b.bar(at(s, -0.9, roof), at(s, -0.9, y + bd.h), 0.1, steel, true);
      b.bar(at(s, -0.9, y + bd.h * 0.85), at(s, -4.2, roof), 0.07, steel, true);
      b.bar(at(s, -0.9, y + bd.h * 0.4), at(s, -2.6, roof + 2.0), 0.05, steel, true);
      if (k < n) {
        const s1 = -bd.w / 2 + (bd.w * (k + 1)) / n;
        b.bar(at(s, -0.9, y), at(s1, -0.9, y + bd.h), 0.05, steel, true);
        // a flood on an arm in front of the foot
        const sm = (s + s1) / 2;
        b.bar(at(sm, 0, y - 0.3), at(sm, 1.7, y - 0.5), 0.05, steel, true);
        b.box(...at(sm, 1.7, y - 0.55), 0.5, 0.22, 0.5, an, mul(warm, 2.6), { emit: true });
        lights.push({ p0: at(sm, 1.6, y - 0.3), col: mul(warm, 0.9), size: 0.6 });
      }
    }
    for (const hh of [y, y + bd.h * 0.5, y + bd.h])
      b.bar(at(-bd.w / 2, -0.9, hh), at(bd.w / 2, -0.9, hh), 0.06, steel, true);
    // the catwalk and its rail
    const c0 = at(0, 0.55, y - 0.5);
    b.box(c0[0], c0[1], c0[2], bd.w, 0.08, 0.9, an, lin("#4a4e56"), { fac: [Steel.Grate, 1] });
    b.bar(at(-bd.w / 2, 1.0, y + 0.5), at(bd.w / 2, 1.0, y + 0.5), 0.03, steel, true);
    for (let k = 0; k <= n * 2; k++) {
      const s = -bd.w / 2 + (bd.w * k) / (n * 2);
      b.bar(at(s, 1.0, y - 0.45), at(s, 1.0, y + 0.5), 0.03, steel, true);
    }
  };
  // ── the car park below the play decks: a shell round the footprint (never under it). Its lower decks are open
  // like the play decks: you see into them (Surf.ParkDeck: floor, soffit, tube lights, parked cars) between the
  // spandrels, behind a screen of fins; shops at the street ──
  const W = 2 * (HX + E),
    D = 2 * (HZ + E);
  const conc = lin("#8a8a8c");
  shopRow(b, 0, STREET, 0, W + 0.1, D + 0.1, 0, lin("#5a5a64"), 5);
  plan.rects!.push([-W / 2, -D / 2, W / 2, D / 2]);
  b.box(0, STREET + SHOP_H, 0, W, FH - SHOP_H, D, 0, mul(conc, 0.8), { faces: "xXzZ", fac: [Surf.Precast, 3] });
  b.box(0, STREET + FH, 0, W, -1.2 - STREET - FH, D, 0, conc, { faces: "xXzZ", fac: [Surf.ParkDeck, 1], sub: 30 });
  for (let y = -FH; y > STREET + SHOP_H; y -= FH)
    b.box(0, y - 0.9, 0, W + 0.5, 2.0, D + 0.5, 0, conc, { faces: "xXzZ", fac: [Surf.Precast, 5 + y] });
  // a screen of vertical fins over the lower decks (the play decks stay open), a band with a blue line at its top
  const fin = as("steel", lin("#9a9ea8"));
  if (!lite) {
    for (let x = -HX + 1.65; x < HX; x += 3.3)
      for (const sg of [-1, 1])
        b.box(x, STREET + FH + 1.1, sg * (HZ + E + 0.75), 0.16, -2.9 - STREET - FH - 1.1, 0.6, 0, fin, {
          faces: "xXzZ",
        });
    for (let z = -HZ + 1.1; z < HZ; z += 3.3)
      for (const sg of [-1, 1])
        b.box(sg * (HX + E + 0.75), STREET + FH + 1.1, z, 0.6, -2.9 - STREET - FH - 1.1, 0.16, 0, fin, {
          faces: "xXzZ",
        });
  }
  // (the fins' head rail: a band with no top, so from the parapets you look down between the fins to the street)
  b.box(0, -3.6, 0, W + 2.2, 0.7, D + 2.2, 0, lin("#5a5e68"), { faces: "xXzZ", fac: [Surf.Precast, 9] });
  b.box(0, -3.3, 0, W + 2.3, 0.14, D + 2.3, 0, mul(lin("#2b78ff"), 2.4), { emit: true, faces: "xXzZ" });
  // the frame outside the parapets: columns from the street to the roof. Up close (from a deck's edge) each is a
  // built thing: a haunch under every slab, the level's colour band where the columns inside carry theirs, a steel
  // collar and cast joint a storey, a downpipe with brackets, a capping
  const frameCol = (x: number, z: number, nx: number, nz: number, seed: number) => {
    const cc = mul(conc, 0.62);
    b.box(x, STREET, z, 0.9, LEVELS[3] - STREET - 1.2, 0.9, 0, cc, {
      fac: [Surf.Precast, seed],
      top: mul(conc, 0.4),
      sub: 4,
    });
    b.box(x, LEVELS[3] - 1.2, z, 1.1, 0.14, 1.1, 0, lin("#3a3e46"));
    if (lite) return;
    LEVELS.forEach((y, lv) => {
      // the haunch: from the column back to the slab's edge, under the deck
      b.box(x - nx * 0.6, y - 1.0, z - nz * 0.6, nx ? 0.5 : 0.7, 0.95, nz ? 0.5 : 0.7, 0, mul(conc, 0.5), {
        faces: "xXzZy",
      });
      b.box(x, y - 1.12, z, 0.98, 0.1, 0.98, 0, lin("#30343c"), { faces: "xXzZ" });
      if (lv < 3) b.box(x, y + 1.5, z, 0.96, 1.2, 0.96, 0, mul(lin(LEVEL_TINT[lv]), 0.55), { faces: "xXzZ" });
      // (not over the roof: the column ends under it, and the joint hung in the air)
      if (lv < 3) b.box(x, y + 4.4, z, 0.94, 0.05, 0.94, 0, mul(conc, 0.3), { faces: "xXzZ" });
    });
    // the downpipe on the column's flank, a bracket a storey
    const px = x + (nx ? 0 : 0.56),
      pz = z + (nz ? 0 : 0.56);
    b.bar([px, STREET + 3, pz], [px, LEVELS[3] - 1.3, pz], 0.07, lin("#6a7078"), true);
    for (let y = -6; y < LEVELS[3] - 2; y += 4) b.box(px, y, pz, 0.24, 0.08, 0.24, 0, lin("#3a3e46"));
  };
  for (let x = -HX; x <= HX + 0.1; x += 16.5)
    for (const s of [-1, 1]) if (s > 0 || x > -HX + 38) frameCol(x, s * (HZ + 1.1), 0, s, 11);
  for (let z = -HZ + 11; z <= HZ - 10; z += 11)
    for (const s of [-1, 1]) if (s > 0 || z > -HZ + 38) frameCol(s * (HX + 1.1), z, s, 0, 12);
  // the corkscrew block's blank outer walls (west and south): a slatted metal screen off the wall, washed from
  // its foot, with the car park's super-graphics painted on it
  {
    const bx0 = -HX - E,
      bz0 = -HZ - E,
      L = 37,
      top = LEVELS[3] + 0.6;
    const scr = lin("#56627a");
    for (let k = 0; k < 4; k++) {
      lamps.push({ p: [bx0 - 2.2, 1.2, -HZ + 5 + k * 9.5], col: mul(cool, 7), r: 6 });
      lamps.push({ p: [-HX + 5 + k * 9.5, 1.2, bz0 - 2.2], col: mul(cool, 7), r: 6 });
    }
    b.box(bx0 - 0.45, 0.2, -HZ + L / 2 + 0.5, 0.2, top - 0.2, L, 0, scr, {
      fac: [Surf.Louvre, 4],
      faces: "xzZY",
      sub: 5,
    });
    b.box(-HX + L / 2 + 0.5, 0.2, bz0 - 0.45, L, top - 0.2, 0.2, 0, scr, {
      fac: [Surf.Louvre, 5],
      faces: "zxXY",
      sub: 5,
    });
    // the wash lights: a trough along the foot
    b.box(bx0 - 1.3, 0.05, -HZ + L / 2 + 0.5, 0.5, 0.3, L, 0, lin("#2a2e36"));
    b.box(bx0 - 1.3, 0.35, -HZ + L / 2 + 0.5, 0.3, 0.04, L - 1, 0, mul(cool, 2.2), { emit: true, faces: "Y" });
    b.box(-HX + L / 2 + 0.5, 0.05, bz0 - 1.3, L, 0.3, 0.5, 0, lin("#2a2e36"));
    b.box(-HX + L / 2 + 0.5, 0.35, bz0 - 1.3, L - 1, 0.04, 0.3, 0, mul(cool, 2.2), { emit: true, faces: "Y" });
    const graphic = (p: V3, yaw: number, n: V3) => {
      const lit = b.light([p[0], p[1] + 7, p[2]], n);
      signsL.push({
        p,
        yaw,
        w: 30,
        h: 15,
        lit: mul(lit, 0.6),
        emit: 0.16,
        draw: (g, cw, ch) => {
          g.clearRect(0, 0, cw, ch);
          const u = ch / 15;
          g.fillStyle = "#1f5fd8";
          g.fillRect(0, u * 1.5, u * 12, u * 12);
          g.fillStyle = "#f2f2ec";
          g.textAlign = "center";
          g.textBaseline = "middle";
          g.font = `900 ${u * 11.5}px ${FONTS.display}`;
          g.fillText("P", u * 6, u * 8.1);
          g.textAlign = "left";
          g.font = `900 ${u * 6.4}px ${FONTS.display}`;
          g.fillText("HIRISE", u * 13.2, u * 5.2);
          g.font = `800 ${u * 2.3}px ${FONTS.display}`;
          g.fillText("P A R K I N G", u * 13.5, u * 9.6);
          g.font = `600 ${u * 1.25}px ${FONTS.body}`;
          g.fillText("LEVELS 1 – 4  ·  OPEN 24 H", u * 13.5, u * 13.0);
          g.fillStyle = "#f0b428";
          g.fillRect(u * 13.5, u * 11.1, u * 15.5, u * 0.35);
        },
      });
    };
    graphic([bx0 - 0.58, 5.5, -HZ + L / 2 + 0.5], 270, [-1, 0, 0]);
    graphic([-HX + L / 2 + 0.5, 5.5, bz0 - 0.58], 180, [0, 0, -1]);
  }
  // the entrance on the avenue: four lanes under a canopy (cars drive in and out under it), booths and barriers
  // between the lanes, a lit portal behind (the P over it is hiriseDress.ts's sign)
  {
    const x1 = -(HX + E),
      x0 = x1 - 10.5,
      cy = STREET + 4.5;
    b.box(x1 - 0.2, STREET, 0, 0.3, SHOP_H + 0.8, 19, 0, mul(cool, 0.5), {
      emit: true,
      faces: "x",
      fac: [Surf.Skylight, 4],
    });
    b.box((x0 + x1) / 2, cy, 0, x1 - x0, 0.55, 23, 0, lin("#3a3e48"), { faces: "xXzZ", fac: [Surf.Precast, 2] });
    flat(x0, -11.5, x1, 11.5, cy + 0.55, lin("#9a9ca4"), [Surf.Roof, 7]);
    parapet(x0, -11.5, x1, 11.5, cy + 0.55, 0.3, lin("#5a5e68"), 0.25);
    b.box(x0 - 0.06, cy + 0.14, 0, 0.12, 0.2, 23, 0, mul(lin("#2b78ff"), 3), { emit: true, faces: "xzZ" });
    // the soffit's light strips
    for (const z of [-7, -3.5, 0, 3.5, 7]) {
      b.quad(
        [x0 + 1, cy - 0.01, z - 0.2],
        [x1 - 1, cy - 0.01, z - 0.2],
        [x1 - 1, cy - 0.01, z + 0.2],
        [x0 + 1, cy - 0.01, z + 0.2],
        mul(cool, 2.4),
        [0, -1, 0],
        { emit: true, sub: 1e3 },
      );
    }
    for (const z of [-11, -5.4, 0, 5.4, 11]) {
      b.box(x0 + 0.8, STREET, z, 0.45, cy - STREET, 0.45, 0, lin("#5a5e68"));
      b.box(x1 - 1.2, STREET, z, 0.45, cy - STREET, 0.45, 0, lin("#5a5e68"));
    }
    // islands with a booth, a ticket post and a barrier arm across each lane
    for (const z of [-5.4, 0, 5.4]) {
      b.box(x0 + 4.5, STREET, z, 7, 0.2, 1.1, 0, lin("#9a9890"));
      b.box(x0 + 5, STREET + 0.2, z, 2.2, 2.4, 1.0, 0, lin("#c8ccd0"), { top: lin("#3a3e48") });
      b.box(x0 + 5, STREET + 1.2, z, 2.24, 0.9, 1.04, 0, mul(warm, 1.3), { emit: true, faces: "xXzZ" });
      b.box(x0 + 2.2, STREET + 0.2, z, 0.3, 1.1, 0.3, 0, lin("#d8a814"));
    }
    for (const z of [-8.2, -2.7, 2.7, 8.2]) {
      const up = z < 0;
      b.bar(
        [x0 + 1.9, STREET + 1.05, z - 2.5],
        [x0 + 1.9, STREET + (up ? 3.4 : 1.05), z - 2.5 + (up ? 1.2 : 4.6)],
        0.05,
        lin("#e8e4dc"),
        true,
      );
    }
    signsL.push({
      p: [x0 - 0.08, cy + 0.6, 0],
      yaw: 270,
      w: 21,
      h: 1.5,
      lit: [0, 0, 0],
      emit: 1.6,
      draw: (g, cw, ch) => {
        g.fillStyle = "#0c1424";
        g.fillRect(0, 0, cw, ch);
        g.fillStyle = "#2b78ff";
        g.fillRect(0, 0, ch * 1.2, ch);
        g.fillStyle = "#ffffff";
        g.textBaseline = "middle";
        g.textAlign = "center";
        g.font = `900 ${ch * 0.86}px ${FONTS.display}`;
        g.fillText("P", ch * 0.6, ch * 0.55);
        g.font = `800 ${ch * 0.7}px ${FONTS.display}`;
        g.fillText("HIRISE PARKING  ·  OPEN 24 HOURS  ·  10 LEVELS", cw / 2 + ch * 0.6, ch * 0.55);
      },
    });
    // the forecourt: planters and bollards either side of the drive, bikes' hoops
    for (const sg of [-1, 1]) {
      for (let k = 0; k < 3; k++) bits(b, x0 - 1.5 - k * 2.6, STREET, sg * 10.6, 0, 4);
      for (let k = 0; k < 4; k++) bits(b, -(HX + 3), STREET, sg * (14 + k * 6.5), 0, 2);
    }
  }
  for (const bd of BOARDS) boardRig(bd);
  // ── the neighbours ──
  // the north tower: an office slab 14 m across the alley, far taller than the roof: a curtain wall you see into
  // (Win.OfficeHi), vertical fins every four bays, a plant floor band, a lit crown; a podium with its own roof
  const t0 = STREET + 10;
  const tH = Math.floor((T.h - 10) / HI.officeStorey) * HI.officeStorey;
  shopRow(b, T.x, STREET, T.z, tw + 6, td + 6, 0, lin("#4a4a54"), 3);
  plan.rects!.push([T.x - tw / 2 - 3, T.z - td / 2 - 3, T.x + tw / 2 + 3, T.z + td / 2 + 3]);
  b.box(T.x, STREET + SHOP_H, T.z, tw + 6, 10 - SHOP_H, td + 6, 0, lin("#6a6a74"), {
    faces: "xXzZ",
    fac: [Surf.Precast, 21],
  });
  roofscape(T.x - tw / 2 - 3, T.z - td / 2 - 3, T.x + tw / 2 + 3, T.z + td / 2 + 3, t0, 21, lin("#6a6a74"), {
    bare: true,
  });
  for (let x = -tw / 2 + 4; x < tw / 2; x += 9) bits(b, T.x + x, t0, T.z - td / 2 - 1.6, 0, 2);
  b.box(T.x, t0, T.z, tw, tH, td, 0, lin("#566472"), { fac: [Win.OfficeHi, 21], faces: "xXzZ", sub: 30 });
  {
    // (over its plant floor another tenant's front, a hair proud; pale transoms every six storeys)
    const st = HI.officeStorey,
      from = t0 + (Math.floor(tH / st / 1.6) + 1) * st;
    b.box(T.x, from, T.z, tw + 0.2, t0 + tH - from, td + 0.2, 0, [0.98, 0.98, 1], {
      fac: [wall("granite"), 23],
      faces: "xXzZ",
      sub: 30,
    });
    for (let y = t0 + 6 * st; y < from - 3 * st; y += 6 * st)
      b.box(T.x, y - 0.3, T.z, tw + 0.8, 0.6, td + 0.8, 0, as("steel", lin("#a4aab4")), { sub: 60 });
  }
  for (let x = -tw / 2; x <= tw / 2 + 0.01; x += HI.officeBay * 4)
    for (const sg of [-1, 1])
      b.box(T.x + x, t0, T.z + sg * (td / 2 + 0.3), 0.22, tH, 0.6, 0, as("steel", lin("#8a909a")));
  for (let z = -td / 2; z <= td / 2 + 0.01; z += HI.officeBay * 4)
    for (const sg of [-1, 1])
      b.box(T.x + sg * (tw / 2 + 0.3), t0, T.z + z, 0.6, tH, 0.22, 0, as("steel", lin("#8a909a")));
  b.box(
    T.x,
    t0 + Math.floor(tH / HI.officeStorey / 1.6) * HI.officeStorey,
    T.z,
    tw + 0.5,
    HI.officeStorey,
    td + 0.5,
    0,
    lin("#3a3e46"),
    {
      fac: [Surf.Louvre, 3],
      faces: "xXzZ",
    },
  );
  flat(T.x - tw / 2, T.z - td / 2, T.x + tw / 2, T.z + td / 2, t0 + tH, ROOF, [Surf.Roof, 4]);
  b.box(T.x, t0 + tH, T.z, tw - 10, 9, td - 10, 0, mul(lin("#9ac4ff"), 1.0), {
    emit: true,
    faces: "xXzZ",
    fac: [Surf.Skylight, 9],
  });
  b.box(T.x, t0 + tH + 9, T.z, tw - 8, 1.2, td - 8, 0, lin("#2a2a32"));
  b.bar([T.x + 20, t0 + tH + 10, T.z], [T.x + 20, t0 + tH + 46, T.z], 0.5, lin("#3a3a40"), true);
  lights.push({ p0: [T.x + 20, t0 + tH + 47, T.z], col: [5, 0.2, 0.06], size: 1.6, blink: 0.5, duty: 0.4 });
  for (const sx of [-1, 1])
    lights.push({
      p0: [T.x + (sx * (tw - 10)) / 2, t0 + tH + 10.5, T.z - td / 2 + 5],
      col: [4, 0.2, 0.06],
      size: 1,
      blink: 0.5,
      duty: 0.4,
      phase: 0.5,
    });
  // the east block: flats (Win.FlatsHi): balconies on every third bay, AC units, a roof of tanks and plant
  const f0 = STREET + SHOP_H + 2.9;
  const fH = Math.floor((F.h - SHOP_H - 2.9) / HI.flatStorey) * HI.flatStorey;
  const brick = lin("#8a6e5c");
  shopRow(b, F.x, STREET, F.z, F.w + 0.2, F.d + 0.2, 0, lin("#5a5048"), 8);
  plan.rects!.push([F.x - F.w / 2, F.z - F.d / 2, F.x + F.w / 2, F.z + F.d / 2]);
  b.box(F.x, STREET + SHOP_H, F.z, F.w + 0.2, 2.9, F.d + 0.2, 0, mul(brick, 0.8), {
    faces: "xXzZ",
    fac: [Surf.Brick, 2],
  });
  b.box(F.x, f0, F.z, F.w, fH, F.d, 0, brick, { fac: [Win.FlatsHi, 2], faces: "xXzZ", sub: 30 });
  // (it was one sheet of the same window: a pale middle standing proud of the brick, the top storeys painted, stone
  // courses every few floors; all on the same grid, so the balconies and rooms stay where they are)
  {
    const pale = lin("#c4b8a6");
    let other = 40;
    while (facadeOf(Win.FlatsHi, other, pale)?.k !== wall("council")) other++;
    const mid = 8 * HI.flatBay,
      up = 5 * HI.flatStorey;
    b.box(F.x, f0, F.z, F.w + 0.5, fH - up, mid, 0, pale, { fac: [Win.FlatsHi, other], faces: "xX", sub: 30 });
    for (const sg of [-1, 1])
      b.box(F.x, f0, F.z + (sg * mid) / 2, F.w + 1, fH - up + 0.5, 0.5, 0, mul(pale, 1.1), { sub: 60 });
    b.box(F.x, f0 + fH - 2 * HI.flatStorey, F.z, F.w + 0.24, 2 * HI.flatStorey, F.d + 0.24, 0, mul(pale, 0.8), {
      fac: [Win.FlatsHi, 2],
      faces: "xXzZ",
      sub: 30,
    });
    for (const k of [4, 9, 14, 19, 24])
      if (k * HI.flatStorey < fH - 6)
        b.box(F.x, f0 + k * HI.flatStorey - 0.2, F.z, F.w + 0.9, 0.42, F.d + 0.6, 0, mul(pale, 1.1), { sub: 60 });
  }
  b.box(F.x, f0 + fH - 0.2, F.z, F.w + 1.2, 1.1, F.d + 1.2, 0, mul(brick, 1.2), { faces: "xXzZ" });
  roofscape(
    F.x - F.w / 2 - 0.6,
    F.z - F.d / 2 - 0.6,
    F.x + F.w / 2 + 0.6,
    F.z + F.d / 2 + 0.6,
    f0 + fH + 0.9,
    8,
    mul(brick, 1.1),
    {
      tank: true,
    },
  );
  {
    // the face toward the decks (-x): u runs from -d/2 to +d/2 along z; a balcony at bays 1, 4, 7...
    const rail = as("steel", [0.06, 0.065, 0.07]),
      slabC = lin("#9a968e");
    const nb = Math.round(F.d / HI.flatBay),
      nf = Math.round(fH / HI.flatStorey);
    const fx = F.x - F.w / 2;
    for (let j = 0; j < nf; j++)
      for (let i = 0; i < nb; i++) {
        const z = F.z - F.d / 2 + (i + 0.5) * HI.flatBay,
          y = f0 + j * HI.flatStorey;
        if (i % 3 === 1) {
          b.box(fx - 0.7, y - 0.05, z, 1.4, 0.16, 3.1, 0, slabC, { sub: 1e3 });
          // (a railing you see through: rail, foot rail, bars)
          for (const h of [0.2, 1.08]) {
            b.box(fx - 1.36, y + h, z, 0.05, 0.05, 3.1, 0, rail, { faces: "xXYy", sub: 1e3 });
            for (const sg of [-1, 1])
              b.box(fx - 0.7, y + h, z + sg * 1.52, 1.36, 0.05, 0.05, 0, rail, { faces: "zZY", sub: 1e3 });
          }
          for (let q = 0; q <= (lite ? 4 : 14); q++)
            b.box(fx - 1.36, y + 0.11, z - 1.5 + (q * 3) / (lite ? 4 : 14), 0.03, 0.98, 0.03, 0, rail, {
              faces: "xXz",
              sub: 1e3,
            });
          // things on some balconies: a plant, a chair, washing
          const k = R();
          if (k < 0.35)
            b.box(fx - 0.9, y + 0.11, z + (R() - 0.5) * 2, 0.4, 0.5 + R() * 0.6, 0.4, 0, lin("#2a5a30"), { sub: 1e3 });
          else if (k < 0.55)
            b.box(fx - 0.75, y + 0.11, z + (R() - 0.5) * 2, 0.5, 0.8, 0.5, 0, lin("#b8b0a0"), { sub: 1e3 });
        } else if (R() < 0.3) {
          // an AC unit under the window
          b.box(fx - 0.22, y + 0.3, z + 0.3, 0.44, 0.55, 0.85, 0, lin("#b4b6b8"), { sub: 1e3 });
        }
      }
  }
  // the south neighbour: lower than the roof, a helipad and a rooftop bar to look down on
  const pH = Math.floor((P.h - 8) / HI.officeStorey) * HI.officeStorey;
  shopRow(b, P.x, STREET, P.z, pw + 0.2, pd + 0.2, 0, lin("#5a5a64"), 11);
  plan.rects!.push([P.x - pw / 2, P.z - pd / 2, P.x + pw / 2, P.z + pd / 2]);
  b.box(P.x, STREET + SHOP_H, P.z, pw + 0.2, 8 - SHOP_H, pd + 0.2, 0, lin("#6a6a70"), {
    faces: "xXzZ",
    fac: [Surf.Precast, 31],
  });
  b.box(P.x, STREET + 8, P.z, pw, pH, pd, 0, [0.96, 0.95, 0.92], { fac: [wall("ribbon"), 4], faces: "xXzZ", sub: 30 });
  b.box(P.x, padTop - 0.2, P.z, pw + 1, 1.2, pd + 1, 0, lin("#7a7870"), { faces: "xXzZ" });
  barRoof(b, { x: P.x, z: P.z, w: pw + 1, d: pd + 1, y: padTop + 0.01 }, { lights, lamps, signs: signsL, R, lite });

  // ── buildings ──
  const PAL = ["#7a6a5e", "#5e6672", "#857868", "#565c68", "#6e625a", "#8a8478"];
  let signK = 0;
  // (one after another: neighbours are never of a kind)
  const OFFICES: Wall[] = ["granite", "cassette", "ribbon", "curtain", "deco", "eggcrate", "bronze"],
    HOMES: Wall[] = ["balcony", "terracotta", "council", "loft", "sash"];
  const CROWNS: Crown[] = ["louvre", "finial", "parapet", "cornice"];
  let kind = 0;
  /** A tower on a lot: shops at the street, a precast podium with a roof, a shaft with piers at the room lines,
   * maybe a setback and a lit crown, plant on the roof; a sign toward the decks on some. */
  const tower = (x: number, z: number, w0: number, d0: number, h: number, seed: number, near: boolean) => {
    const col = mul(lin(PAL[seed % 6]), 1.8);
    const office = seed % 3 !== 0,
      n = kind++;
    const face = office ? OFFICES[n % OFFICES.length] : HOMES[n % HOMES.length],
      style = wall(face);
    const bay = Math.max(1, Math.round((office ? 6 : 3.6) / bayW(face))) * bayW(face);
    const st = storeyH(face);
    const most = Math.max(...col);
    const paint = col.map((v) => (v / most) ** 0.35 * (0.8 + 0.2 * ((n * 0.618) % 1))) as V3;
    const w = Math.round(w0 / bay) * bay,
      d = Math.round(d0 / bay) * bay;
    const Q = rng(seed * 13 + 1);
    shopRow(b, x, STREET, z, w + 4.2, d + 4.2, 0, mul(col, 0.7), seed, Math.hypot(x, z) > 230);
    if (Math.hypot(x, z) < 300) plan.rects!.push([x - w / 2 - 2.1, z - d / 2 - 2.1, x + w / 2 + 2.1, z + d / 2 + 2.1]);
    const pod = STREET + SHOP_H + st;
    b.box(x, STREET + SHOP_H, z, w + 4.2, st, d + 4.2, 0, mul(col, 0.85), { faces: "xXzZ", fac: [Surf.Precast, seed] });
    if (near)
      roofscape(x - w / 2 - 2.1, z - d / 2 - 2.1, x + w / 2 + 2.1, z + d / 2 + 2.1, pod, seed + 1, mul(col, 0.85), {
        bare: true,
      });
    else flat(x - w / 2 - 2.1, z - d / 2 - 2.1, x + w / 2 + 2.1, z + d / 2 + 2.1, pod, mul(col, 0.4));
    const cut = Q() < 0.6 ? Math.floor((h * (0.6 + Q() * 0.25)) / st) * st : 0;
    const full = Math.floor((h - SHOP_H - st) / st) * st;
    const h1 = cut || full;
    b.box(x, pod, z, w, h1, d, 0, paint, { fac: [style, seed], faces: "xXzZ", sub: 40 });
    // storeys told apart: a ledge every few of them, a plant storey behind louvres half way up the tall ones
    const every = [5, 9, 7, 12][n % 4];
    if (Math.hypot(x, z) < 420)
      for (let y = every * st; y < h1 - 2 * st; y += every * st)
        b.box(x, pod + y - 0.25, z, w + 1.2, 0.5, d + 1.2, 0, mul(col, 1.2), { sub: 60 });
    if (office && h1 > 60)
      b.box(x, pod + Math.floor(h1 / st / 2 + 1) * st, z, w + 0.3, st, d + 0.3, 0, lin("#4a4e56"), {
        fac: [Surf.Louvre, seed],
        faces: "xXzZ",
        sub: 60,
      });
    const pier = mul(col, 1.25);
    if (Math.hypot(x, z) < (lite ? 150 : 270)) {
      for (let u = -w / 2; u <= w / 2 + 0.01; u += bay * (office ? 1 : 2))
        for (const sg of [-1, 1])
          b.box(x + u, pod, z + sg * (d / 2 + 0.25), 0.5, h1, 0.5, 0, pier, { faces: "xXzZ", sub: 1e3 });
      for (let v = -d / 2; v <= d / 2 + 0.01; v += bay * (office ? 1 : 2))
        for (const sg of [-1, 1])
          b.box(x + sg * (w / 2 + 0.25), pod, z + v, 0.5, h1, 0.5, 0, pier, { faces: "xXzZ", sub: 1e3 });
    }
    b.box(x, pod + h1 - 0.4, z, w + 1.4, 1.2, d + 1.4, 0, mul(col, 1.15), { faces: "xXzZ" });
    let roof = pod + h1 + 0.8;
    let rw = w + 1.4,
      rd = d + 1.4;
    if (cut) {
      const w2 = Math.round((w * 0.6) / bay) * bay,
        d2 = Math.round((d * 0.6) / bay) * bay;
      const h2 = full - cut;
      // the terrace round the setback
      if (near)
        roofscape(x - rw / 2, z - rd / 2, x + rw / 2, z + rd / 2, roof - 0.9, seed + 2, mul(col, 1.1), { bare: true });
      else flat(x - rw / 2, z - rd / 2, x + rw / 2, z + rd / 2, roof, mul(col, 0.4));
      b.box(x, roof - 0.8, z, w2, h2 + 0.8, d2, 0, mul(paint, 0.95), {
        fac: [style, seed + 1],
        faces: "xXzZ",
        sub: 40,
      });
      b.box(x, roof + h2 - 0.3, z, w2 + 1, 1, d2 + 1, 0, mul(col, 1.15), { faces: "xXzZ" });
      roof += h2 + 0.7;
      rw = w2 + 1;
      rd = d2 + 1;
      // a lit crown band on some: glazing in a frame, a dark cap
      if (Q() < 0.5) {
        const cc = mul(lin(["#9ac4ff", "#ffd890", "#7affd8"][seed % 3]), 0.9);
        b.box(x, roof, z, w2 - 4, 2.4, d2 - 4, 0, cc, { emit: true, faces: "xXzZ", fac: [Surf.Skylight, seed] });
        b.box(x, roof + 2.4, z, w2 - 3.4, 0.4, d2 - 3.4, 0, lin("#2a2a32"));
      }
    }
    // how it ends: a band of its own kind under a coping; every third steps in twice more to a mast
    {
      const cr = CROWNS[(n + (office ? 0 : 3)) % 4],
        ch = crownH(cr);
      b.box(x, roof - 0.3, z, rw - 0.8, ch, rd - 0.8, 0, paint, { fac: [crown(cr), seed + 7], faces: "xXzZ", sub: 60 });
      b.box(x, roof + ch - 0.4, z, rw, 0.5, rd, 0, mul(col, 1.2), { sub: 60 });
      roof += ch + 0.1;
      if (n % 3 === 1) {
        for (const [k, sh] of [
          [0.66, 2],
          [0.4, 2],
        ]) {
          b.box(x, roof - 0.2, z, rw * k, st * sh, rd * k, 0, paint, {
            fac: [style, seed + 3],
            faces: "xXzZ",
            sub: 60,
          });
          roof += st * sh - 0.2;
          b.box(x, roof, z, rw * k + 1, 0.5, rd * k + 1, 0, mul(col, 1.2), { sub: 60 });
          roof += 0.5;
        }
        rw = rw * 0.4 + 1;
        rd = rd * 0.4 + 1;
        b.bar([x, roof, z], [x, roof + 14, z], 0.25, lin("#3a3a3e"), true);
        lights.push({ p0: [x, roof + 14.3, z], col: [4, 0.15, 0.05], size: 1, blink: 0.45, duty: 0.45, phase: Q() });
      }
    }
    // a sign toward the car park: letters on a frame along the roof edge, or a blade down a corner
    if (Q() < (near ? 0.6 : 0.3)) {
      const toX = Math.abs(x) > Math.abs(z);
      const sx = toX ? -Math.sign(x) : 0,
        sz = toX ? 0 : -Math.sign(z);
      if (Q() < 0.55)
        roofSign(
          x + (sx * (rw - 1.6)) / 2,
          roof,
          z + (sz * (rd - 1.6)) / 2,
          toX ? (sx > 0 ? 90 : 270) : sz > 0 ? 0 : 180,
          Math.min((toX ? rd : rw) * 0.8, 22),
          signK++,
        );
      else
        bladeSign(
          x + sx * (w / 2 + 0.3) + (toX ? 0 : w / 2 - 3),
          pod + 5,
          z + sz * (d / 2 + 0.3) + (toX ? d / 2 - 3 : 0),
          sx,
          sz,
          Math.min(20, h1 * 0.35),
          signK++,
        );
    }
    if (near) roofscape(x - rw / 2, z - rd / 2, x + rw / 2, z + rd / 2, roof - 0.9, seed, mul(col, 1.1));
    else {
      flat(x - rw / 2, z - rd / 2, x + rw / 2, z + rd / 2, roof, mul(col, 0.4));
      for (let k = 0; k < 2; k++)
        b.box(
          x + (Q() - 0.5) * rw * 0.4,
          roof,
          z + (Q() - 0.5) * rd * 0.4,
          4 + Q() * 5,
          2 + Q() * 2,
          3 + Q() * 4,
          0,
          lin("#5a5c62"),
        );
      if (Q() < 0.5) {
        const ah = 8 + Q() * 16;
        b.bar([x + w * 0.2, roof, z - d * 0.2], [x + w * 0.2, roof + ah, z - d * 0.2], 0.2, lin("#3a3a3e"), true);
        lights.push({
          p0: [x + w * 0.2, roof + ah + 0.3, z - d * 0.2],
          col: [4, 0.15, 0.05],
          size: 0.9,
          blink: 0.5,
          duty: 0.45,
          phase: Q(),
        });
      }
    }
  };
  /** A low building (2-5 storeys over shops): brick walk-ups, a small office, or a blank hall with a big lit
   * sign; its roof is what you see: rooflights, plant, tanks. */
  const lowrise = (
    x0: number,
    z0: number,
    x1: number,
    z1: number,
    storeys: number,
    seed: number,
    o: { sign?: number } = {},
  ) => {
    const Q = rng(seed * 5 + 2);
    const kind = seed % 3; // 0 flats in brick, 1 offices, 2 a hall
    const st = kind === 0 ? HI.flatStorey : kind === 1 ? HI.officeStorey : 4.2;
    const bay = kind === 0 ? HI.flatBay : HI.officeBay * 4;
    const w = Math.max(bay, Math.floor((x1 - x0) / bay) * bay),
      d = Math.max(bay, Math.floor((z1 - z0) / bay) * bay);
    const x = (x0 + x1) / 2,
      z = (z0 + z1) / 2;
    const col = mul(
      lin(
        kind === 0
          ? ["#8a5e4c", "#7a6a58", "#94705a"][seed % 3]
          : kind === 1
            ? ["#6a7078", "#787468"][seed % 2]
            : ["#5a5e68", "#6e6258"][seed % 2],
      ),
      1.7,
    );
    shopRow(b, x, STREET, z, w + 0.4, d + 0.4, 0, mul(col, 0.75), seed, Math.hypot(x, z) > 230);
    plan.rects!.push([x - w / 2 - 0.2, z - d / 2 - 0.2, x + w / 2 + 0.2, z + d / 2 + 0.2]);
    const y0 = STREET + SHOP_H,
      h = storeys * st;
    b.box(x, y0, z, w, h, d, 0, col, {
      fac:
        kind === 0
          ? [Win.FlatsHi, seed]
          : kind === 1
            ? [Win.OfficeHi, seed]
            : [Q() < 0.5 ? Surf.Brick : Surf.Precast, seed],
      faces: "xXzZ",
      sub: 30,
    });
    b.box(x, y0 + h - 0.3, z, w + 0.8, 0.5, d + 0.8, 0, mul(col, 1.2), { faces: "xXzZ" });
    if (kind === 2 || o.sign !== undefined) {
      // the hall's name over its long side facing the car park
      const toX = Math.abs(x) > Math.abs(z);
      const sx = toX ? -Math.sign(x) : 0,
        sz = toX ? 0 : -Math.sign(z);
      roofSign(
        x + (sx * (w - 1)) / 2,
        y0 + h + 0.2,
        z + (sz * (d - 1)) / 2,
        toX ? (sx > 0 ? 90 : 270) : sz > 0 ? 0 : 180,
        Math.min((toX ? d : w) * 0.7, 20),
        o.sign ?? signK++,
      );
    }
    roofscape(x - w / 2 - 0.4, z - d / 2 - 0.4, x + w / 2 + 0.4, z + d / 2 + 0.4, y0 + h + 0.2, seed, mul(col, 1.1), {
      sky: true,
    });
    return y0 + h + 0.2;
  };
  /** A pocket park: lawn, a paved cross path, trees, benches, a lamp or two. */
  const park = (x0: number, z0: number, x1: number, z1: number, seed: number) => {
    const Q = rng(seed * 3 + 7);
    const lawn = lin("#2c4a2c");
    b.box((x0 + x1) / 2, STREET, (z0 + z1) / 2, x1 - x0, 0.18, z1 - z0, 0, lin("#8a8880"), { faces: "xXzZ" });
    const px = (x0 + x1) / 2,
      pz = (z0 + z1) / 2;
    // four lawns round a cross path
    for (const [a0, c0, a1, c1] of [
      [x0 + 0.4, z0 + 0.4, px - 1.4, pz - 1.4],
      [px + 1.4, z0 + 0.4, x1 - 0.4, pz - 1.4],
      [x0 + 0.4, pz + 1.4, px - 1.4, z1 - 0.4],
      [px + 1.4, pz + 1.4, x1 - 0.4, z1 - 0.4],
    ])
      if (a1 - a0 > 1 && c1 - c0 > 1)
        flat(a0, c0, a1, c1, STREET + 0.18, mul(lawn, 0.8 + Q() * 0.4), [Surf.Roof, seed]);
    flat(x0, z0, x1, z1, STREET + 0.1, lin("#7a766c"), [Surf.Precast, seed]);
    const n = Math.round(((x1 - x0) * (z1 - z0)) / 110);
    for (let k = 0; k < n; k++) {
      const tx = x0 + 2 + Q() * (x1 - x0 - 4),
        tz = z0 + 2 + Q() * (z1 - z0 - 4);
      if (Math.abs(tx - px) < 2.4 || Math.abs(tz - pz) < 2.4) continue;
      tree(b, tx, STREET + 0.18, tz, Q, 1.1, Math.hypot(tx, tz) > 130 ? 1 : 0);
    }
    bits(b, px + 1.9, STREET + 0.1, pz + 4, Math.PI / 2, 1);
    bits(b, px - 1.9, STREET + 0.1, pz - 4, Math.PI / 2, 1);
    bits(b, px + 2, STREET + 0.1, pz + 1.9, 0, 0);
  };
  /** A surface car park: tarmac with bays, parked cars, a hut. */
  const carLot = (x0: number, z0: number, x1: number, z1: number, seed: number) => {
    const Q = rng(seed * 3 + 11);
    flat(x0, z0, x1, z1, STREET + 0.05, lin("#3a3a40"), [Surf.Roof, seed]);
    const alongX = x1 - x0 > z1 - z0;
    const L = alongX ? x1 - x0 : z1 - z0,
      Wd = alongX ? z1 - z0 : x1 - x0;
    const rows = Math.max(1, Math.floor(Wd / 11));
    for (let rI = 0; rI < rows; rI++) {
      const v = (alongX ? z0 : x0) + Wd * ((rI + 0.5) / rows);
      for (const sg of [-1, 1])
        for (let u = 3; u < L - 3; u += 2.8) {
          const uu = (alongX ? x0 : z0) + u;
          // bay line
          const lx = alongX ? uu - 1.4 : v + sg * 2.6,
            lz = alongX ? v + sg * 2.6 : uu - 1.4;
          b.box(lx, STREET + 0.05, lz, alongX ? 0.1 : 4.6, 0.02, alongX ? 4.6 : 0.1, 0, lin("#b8b8b0"), { faces: "Y" });
          if (Q() < (Math.hypot(x0, z0) > 260 ? 0.2 : 0.55)) {
            const p: V3 = alongX ? [uu, STREET + 0.05, v + sg * 2.7] : [v + sg * 2.7, STREET + 0.05, uu];
            const q: V3 = alongX ? [uu, STREET + 0.05, v + sg * 3.7] : [v + sg * 3.7, STREET + 0.05, uu];
            const k = Q();
            cars.push({
              p0: p,
              p1: q,
              speed: 0,
              phase: 0,
              kind: k < 0.12 ? VehicleKind.Van : VehicleKind.Saloon,
              col: CARCOL[Math.floor(Q() * CARCOL.length)],
            });
          }
        }
    }
    b.box(x0 + 2, STREET, z0 + 2, 2.4, 2.6, 2.4, 0, lin("#c8ccd0"), { top: lin("#3a3e48") });
    b.box(x0 + 2, STREET + 1.2, z0 + 2, 2.44, 0.9, 2.44, 0, mul(warm, 1.2), { emit: true, faces: "xXzZ" });
  };
  const CARCOL = [
    "#c8ccd0",
    "#e8e8e4",
    "#22252a",
    "#3a3e46",
    "#8a1c1c",
    "#1c3c7a",
    "#56606a",
    "#b8b0a0",
    "#2a5a4a",
  ].map(lin);

  // ── the car park's own block (x -90..210, z -150..150): its corners ──
  // north-west: a brick walk-up on the alley corner, a pocket park behind it
  lowrise(-76, 56.5, -49, 96, 3, 3);
  park(-76, 100, -49, 136, 1);
  // south-west: a ball court in a cage under floodlights, a small substation, trees
  {
    const x0 = -76,
      x1 = -56,
      z0 = -104,
      z1 = -62;
    flat(x0, z0, x1, z1, STREET + 0.06, lin("#2c5a52"), [Surf.Roof, 5]);
    const ln = lin("#d8d8d0");
    const cx = (x0 + x1) / 2,
      cz = (z0 + z1) / 2;
    for (const [lx, lz, lw, ld] of [
      [cx, z0 + 1, x1 - x0 - 2, 0.1],
      [cx, z1 - 1, x1 - x0 - 2, 0.1],
      [x0 + 1, cz, 0.1, z1 - z0 - 2],
      [x1 - 1, cz, 0.1, z1 - z0 - 2],
      [cx, cz, x1 - x0 - 2, 0.1],
      [cx, z0 + 6.8, 4.9, 0.1],
      [cx, z1 - 6.8, 4.9, 0.1],
      [cx - 2.45, z0 + 3.9, 0.1, 5.8],
      [cx + 2.45, z0 + 3.9, 0.1, 5.8],
      [cx - 2.45, z1 - 3.9, 0.1, 5.8],
      [cx + 2.45, z1 - 3.9, 0.1, 5.8],
    ])
      b.box(lx, STREET + 0.06, lz, lw, 0.02, ld, 0, ln, { faces: "Y" });
    b.lathe(
      cx,
      cz,
      [
        [1.8, STREET + 0.07],
        [1.9, STREET + 0.08],
      ],
      16,
      ln,
    );
    for (const sg of [-1, 1]) {
      const pz = sg > 0 ? z1 - 1.2 : z0 + 1.2;
      b.bar([cx, STREET, pz + sg * 0.6], [cx, STREET + 3.2, pz + sg * 0.6], 0.08, lin("#3a3a40"), true);
      b.box(cx, STREET + 2.7, pz, 1.8, 1.1, 0.06, 0, lin("#e0e0e0"));
    }
    // the cage: posts and rails
    for (let z = z0; z <= z1 + 0.01; z += 6)
      for (const x of [x0, x1]) b.bar([x, STREET, z], [x, STREET + 4, z], 0.05, lin("#4a4e56"), true);
    for (const x of [x0, x1])
      for (const hh of [2, 4]) b.bar([x, STREET + hh, z0], [x, STREET + hh, z1], 0.04, lin("#4a4e56"), true);
    for (const z of [z0, z1])
      for (const hh of [2, 4]) b.bar([x0, STREET + hh, z], [x1, STREET + hh, z], 0.04, lin("#4a4e56"), true);
    for (const [fx, fz] of [
      [x0, z0],
      [x1, z1],
    ]) {
      b.bar([fx, STREET, fz], [fx, STREET + 9, fz], 0.1, lin("#30343a"), true);
      b.box(fx, STREET + 9, fz, 0.9, 0.3, 0.5, Math.PI / 4, mul(cool, 3), { emit: true });
      lights.push({ p0: [fx, STREET + 9, fz], col: mul(cool, 1.6), size: 1 });
    }
    plan.points!.push(
      { p: [cx, STREET + 9, cz - 10], r: 9, col: mul(cool, 2.4) },
      { p: [cx, STREET + 9, cz + 10], r: 9, col: mul(cool, 2.4) },
    );
    b.box(-66, STREET, -122, 14, 4.2, 12, 0, lin("#6a6460"), { fac: [Surf.Brick, 7], faces: "xXzZ" });
    roofscape(-73.2, -128.2, -58.8, -115.8, STREET + 4.2, 17, lin("#6a6460"));
    for (let k = 0; k < 4; k++) tree(b, -73 + k * 5.2, STREET, -110, R);
  }
  // south, behind the helipad block: a row of trees and its service yard
  for (let x = -44; x < 30; x += 9) tree(b, x, STREET, -128.5, R);
  // south-east (west of the alley): a hall with rooflights; east of it across the alley a tower and a car park
  lowrise(41, -134, 68, -60, 3, 5, { sign: 3 });
  tower(108, -92, 46, 50, 96, 41, true);
  carLot(142, -134, 194, -58, 3);
  // east, behind the flats: two towers and a court between
  tower(162, -20, 44, 44, 118, 43, true);
  park(128, -46, 138, 30, 5);
  tower(160, 44, 40, 36, 74, 44, true);
  // north-east: the market hall (a big roof of rooflights and plant) and an office over it
  lowrise(82, 52, 138, 102, 4, 8, { sign: 1 });
  lowrise(82, 108, 138, 136, 2, 6);
  tower(168, 106, 44, 46, 132, 46, true);
  // north, behind the tower: its forecourt's trees
  for (let x = -40; x <= 56; x += 12) tree(b, x, STREET, 122 + (R() - 0.5) * 6, R, 1.2);
  for (let x = -34; x <= 50; x += 12) tree(b, x, STREET, 112 + (R() - 0.5) * 2, R, 1.0);

  // ── the city: lots between the streets (none on the car park's block), landmarks to the west ──
  const xs = [-690, ...GX, 660],
    zs = [-600, ...GZ, 600];
  const far: Bldg[] = [];
  let seed = 31;
  for (let i = 0; i < xs.length - 1; i++)
    for (let j = 0; j < zs.length - 1; j++) {
      const own = xs[i] === -90 && zs[j] === -150;
      if (own) continue;
      // the avenue cuts the cells west of the car park in two
      const cut = xs[i + 1] <= -90 && zs[j] === -150;
      const parts: [number, number][] = cut
        ? [
            [zs[j] + 14, -18],
            [18, zs[j + 1] - 14],
          ]
        : [[zs[j] + 14, zs[j + 1] - 14]];
      for (const [za, zb] of parts) {
        const xa = xs[i] + 14,
          xb = xs[i + 1] - 14;
        const nx = Math.max(1, Math.round((xb - xa) / 60)),
          nz = Math.max(1, Math.round((zb - za) / 60));
        for (let a = 0; a < nx; a++)
          for (let c2 = 0; c2 < nz; c2++) {
            const lx0 = xa + ((xb - xa) * a) / nx + (a ? 3 : 0),
              lx1 = xa + ((xb - xa) * (a + 1)) / nx - (a < nx - 1 ? 3 : 0),
              lz0 = za + ((zb - za) * c2) / nz + (c2 ? 3 : 0),
              lz1 = za + ((zb - za) * (c2 + 1)) / nz - (c2 < nz - 1 ? 3 : 0);
            const cx = (lx0 + lx1) / 2,
              cz = (lz0 + lz1) / 2;
            const r = Math.hypot(cx, cz);
            seed++;
            if (r > 640) continue;
            const k = R();
            // (the landmarks' sites)
            if (Math.abs(cx + 330) < 60 && Math.abs(cz) < 70) continue;
            if (Math.abs(cx + 250) < 40 && Math.abs(Math.abs(cz) - 86) < 40) continue;
            if (r > 400) {
              if (k < 0.1) continue;
              far.push({
                x: cx,
                z: cz,
                w: Math.min(lx1 - lx0 - 6, 44 + R() * 10),
                d: Math.min(lz1 - lz0 - 6, 44 + R() * 10),
                h: 40 + R() * 150,
                g: STREET,
                seed,
                style: seed % 3 === 0 ? Win.FlatsHi : Win.OfficeHi,
              });
              continue;
            }
            const near = r < (lite ? 200 : 330);
            if (k < 0.14 && r > 150) lowrise(lx0 + 2, lz0 + 2, lx1 - 2, lz1 - 2, 2 + Math.floor(R() * 4), seed);
            else if (k < 0.2 && r > 150) park(lx0 + 2, lz0 + 2, lx1 - 2, lz1 - 2, seed);
            else if (k < 0.26 && r > 150) carLot(lx0 + 2, lz0 + 2, lx1 - 2, lz1 - 2, seed);
            else {
              const w = Math.min(lx1 - lx0 - 8, 42 + R() * 10),
                d = Math.min(lz1 - lz0 - 8, 42 + R() * 10);
              tower(cx, cz, w, d, r < 260 ? 60 + R() * 90 : 40 + R() * 150, seed, near);
            }
          }
      }
    }
  for (const o of far) building(b, o, R, lights, { shops: false });
  skyline(b, { n: lite ? 50 : 100, r0: 640, r1: 860, g: STREET, h: [50, 260], seed: 23 }, lights);
  // landmarks down the west avenue: a stepped spire and a twin tower with a skybridge
  const spire = (x: number, z: number, w: number, h: number, sd: number) => {
    let y = STREET,
      ww = w;
    for (const f of [0.5, 0.25, 0.15]) {
      b.box(x, y, z, ww, h * f, ww, 0, [0.95, 0.92, 0.86], { fac: [wall("deco"), sd], top: lin("#2a2a32") });
      y += h * f;
      ww *= 0.72;
    }
    // (a lead-covered spire in two pitches on a base storey, its ribs and a collar)
    const lead = as("zinc", [0.24, 0.255, 0.27]);
    b.box(x, y, z, ww * 0.86, 5, ww * 0.86, 0, [0.95, 0.92, 0.86], { fac: [wall("deco"), sd], faces: "xXzZ" });
    b.box(x, y + 5, z, ww * 0.86 + 1.4, 0.6, ww * 0.86 + 1.4, 0, [0.46, 0.4, 0.31]);
    for (const [ya, yb, r0, r1] of [
      [5.6, h * 0.07, 0.6, 0.3],
      [h * 0.07, h * 0.16, 0.27, 0.02],
    ])
      b.lathe(
        x,
        z,
        [
          [ww * r0, y + ya],
          [ww * r1, y + yb],
        ],
        8,
        lead,
      );
    for (let k = 0; k < 8; k++) {
      const an = (k / 8) * Math.PI * 2;
      const P = (r: number, yy: number): V3 => [x + Math.cos(an) * ww * r, y + yy, z + Math.sin(an) * ww * r];
      b.bar(P(0.6, 5.6), P(0.3, h * 0.07), 0.25, mul(lead, 0.7));
      b.bar(P(0.27, h * 0.07), P(0.02, h * 0.16), 0.16, mul(lead, 0.7));
    }
    b.box(x, y + h * 0.07 - 0.3, z, ww * 0.62, 0.7, ww * 0.62, 0, [0.46, 0.4, 0.31]);
    b.bar([x, y + h * 0.16, z], [x, y + h * 0.26, z], 0.3, lin("#4a4a50"), true);
    lights.push({
      p0: [x, y + h * 0.26 + 0.5, z],
      col: [5, 0.2, 0.06],
      size: 2,
      blink: 0.4,
      duty: 0.5,
      phase: sd * 0.1,
    });
  };
  spire(-330, 8, 60, 250, 7);
  for (const s of [-1, 1]) {
    b.box(-250, STREET, s * 86, 40, 210, 40, 0, lin("#566a80"), { fac: [Win.OfficeHi, 12 + s], top: lin("#24242a") });
    b.box(-250, STREET + 210, s * 86, 30, 6, 30, 0, mul(lin("#7affd8"), 0.9), { emit: true, faces: "xXzZ" });
    lights.push({
      p0: [-250, STREET + 218, s * 86],
      col: [4, 0.2, 0.06],
      size: 1.6,
      blink: 0.4,
      duty: 0.5,
      phase: 0.3,
    });
  }
  b.box(-250, STREET + 130, 0, 10, 7, 132, 0, lin("#566a80"), { fac: [Win.Glass, 15] });
  // ── the street: lamps, trees, signals, shelters, the alleys' clutter ──
  lampPosts(b, plan, lights, lite ? 150 : 250);
  const nearRoad = (x: number, z: number, m: number, skip?: Road) =>
    roads.some((o) => o !== skip && onCarriageway({ ...plan, roads: [o] }, x, z, m));
  for (const r of roads) {
    if (r.kind > 1 || Math.abs(r.c) > 260) continue;
    const off = r.off ?? 0;
    for (let u = -287.5; u < 290; u += 12.5) {
      // (not where a lamp stands)
      const k = (u - off) / LAMP_GAP;
      if (Math.abs(k - Math.round(k)) < 0.1) continue;
      if (u < r.t0 + 6 || u > r.t1 - 6) continue;
      for (const s of [-1, 1]) {
        const p = onRoad(plan, r, u, s * (r.hw + 2.3));
        const rr = Math.hypot(p[0], p[2]);
        if (rr > (lite ? 130 : 230) || !out(p[0], p[2], 6) || nearRoad(p[0], p[2], 7, r) || R() < 0.12) continue;
        tree(b, p[0], STREET, p[2], R, 1, rr > 130 ? 1 : 0);
      }
    }
  }
  // the avenue's median: bigger trees between the lamp posts
  for (let x = -110; x > -330; x -= 12.5) {
    const k = (x - AVE.off!) / LAMP_GAP;
    if (Math.abs(k - Math.round(k)) < 0.1 || nearRoad(x, 0, 12, AVE)) continue;
    tree(b, x, STREET, 0, R, 1.35, x < -200 ? 1 : 0);
  }
  const jx: [number, number][] = [
      [-240, -1],
      [-90, 0],
      [210, 2],
    ],
    jz: [number, number][] = [
      [-150, 0],
      [0, 1],
      [150, 2],
    ];
  for (const [x, i] of jx)
    for (const [z, j] of jz) {
      if (z === 0 && x > -90) continue;
      signals(b, plan, z === 0 ? AVE : road("x", z), road("z", x), i, j, lights);
    }
  busStop(b, -79.4, STREET, 26, -Math.PI / 2, lights);
  cars.push({
    p0: [-83.4, STREET, 27],
    p1: [-83.4, STREET, 26],
    speed: 0,
    phase: 0,
    kind: VehicleKind.Bus,
    col: lin("#2a5aa0"),
  });
  busStop(b, -150, STREET, 13.6, Math.PI, lights);
  busStop(b, 100, STREET, -139.4, 0, lights);
  // pavement bits along the car park's own kerb and the avenue
  for (let z = -130; z < 135; z += 17) {
    if (Math.abs(z) < 16 || nearRoad(-79, z, 2)) continue;
    bits(b, -80.4, STREET, z, 0, Math.abs(Math.round(z)) % 5);
  }
  // the alleys: skips against the neighbours' walls, a few vans loading, crates, steam from a grate
  for (const x of [-30, 5, 38])
    dumpster(b, x, STREET, 54.4, 0, lin(["#2a4a3a", "#2a3a5a", "#5a3a2a"][Math.abs(x) % 3]));
  for (const x of [-40, -10, 22])
    dumpster(b, x, STREET, -56.7, 0, lin(["#2a3a5a", "#2a4a3a", "#5a3a2a"][Math.abs(x) % 3]));
  for (const z of [-30, -5, 20])
    dumpster(b, 78.5, STREET, z, Math.PI / 2, lin(["#5a3a2a", "#2a4a3a", "#2a3a5a"][Math.abs(z) % 3]));
  for (const [x, z, n] of [
    [16, 54.3, 3],
    [-52, 54.5, 2],
    [78.6, 8, 3],
    [-26, -56.8, 2],
    [50, -47.6, 2],
  ])
    for (let k = 0; k < n; k++)
      b.box(
        x + k * 1.3,
        STREET,
        z,
        1.1,
        0.5 + ((k * 7) % 3) * 0.35,
        1.0,
        k * 0.3,
        lin(["#8a6a48", "#6a6e74", "#9a7a50"][k % 3]),
      );
  const van = (x: number, z: number, dx: number, dz: number, col: string) =>
    cars.push({
      p0: [x, STREET, z],
      p1: [x + dx, STREET, z + dz],
      speed: 0,
      phase: 0,
      kind: VehicleKind.Van,
      col: lin(col),
    });
  van(14, 48.6, 1, 0, "#e8e8e4");
  van(-44, 52, -1, 0, "#2850a0");
  van(72.6, -22, 0, 1, "#e8e8e4");
  van(75.8, 24, 0, -1, "#a83028");
  van(-18, -50.9, 1, 0, "#c8a030");
  van(40, -54.1, -1, 0, "#e8e8e4");

  // ── traffic: platoons on the green wave down every street near the car park, in and out of the entrance down
  // the avenue; cars parked along the kerbs ──
  const grid = { x0: -90, z0: -150 };
  const fill = lite ? 0.3 : 0.55;
  for (const x of [-390, -240, -90, 210, 360])
    trafficFlow(
      plan,
      road("z", x),
      -600,
      600,
      [1.5, 4.5],
      grid,
      Math.abs(x) > 300 ? fill * 0.6 : fill,
      1040 + x,
      cars,
      lights,
    );
  for (const z of [-300, -150, 150, 300])
    trafficFlow(
      plan,
      road("x", z),
      -690,
      510,
      [1.5, 4.5],
      grid,
      Math.abs(z) > 200 ? fill * 0.6 : fill,
      2060 + z,
      cars,
      lights,
    );
  trafficFlow(plan, AVE, -(HX + E + 1) - 600, -(HX + E + 1), [3.7, 7.0], grid, fill * 0.8, 77, cars, lights);
  const PR = rng(5);
  if (!lite) {
    for (const x of [-90, 210]) parkedCars(plan, road("z", x), -200, 200, 0.45, PR, cars);
    parkedCars(plan, road("z", -240), -120, 120, 0.4, PR, cars);
    for (const z of [-150, 150]) parkedCars(plan, road("x", z), -200, 260, 0.45, PR, cars);
    parkedCars(plan, AVE, -260, -104, 0.45, PR, cars);
  } else {
    parkedCars(plan, road("z", -90), -150, 150, 0.4, PR, cars);
    parkedCars(plan, AVE, -200, -104, 0.4, PR, cars);
  }
  // (no parked car in front of the entrance or under the bus)
  const keep = cars.filter(
    (v) =>
      v.speed !== 0 ||
      v.kind === VehicleKind.Bus ||
      !(
        (Math.abs(v.p0[2]) < 12 && v.p0[0] > -90 && v.p0[0] < -60) ||
        (Math.abs(v.p0[0] + 83) < 2 && Math.abs(v.p0[2] - 26) < 12)
      ),
  );

  plan.rects!.sort((p, q) => Math.hypot(p[0] + p[2], p[1] + p[3]) - Math.hypot(q[0] + q[2], q[1] + q[3]));
  const mat = envMaterial(c.air, c.time);
  mat.uniforms.facVary.value = 1;
  const hxo = HX + 0.5,
    hzo = HZ + 0.5,
    GR = 760;
  root.add(
    streetGround(
      plan,
      [
        [-GR, -GR, GR, -hzo],
        [-GR, hzo, GR, GR],
        [-GR, -hzo, -hxo, hzo],
        [hxo, -hzo, GR, hzo],
      ],
      c.air,
    ),
  );
  root.add(...b.meshes(mat));
  root.add(...vehicles(keep, plan, c.air, c.time));
  root.add(labels(signsL, c.air));
  root.add(sparks(lights, c.air, c.time));
  root.add(
    puffs(
      "steam",
      [
        {
          p: [F.x - 8, STREET + F.h + 2, F.z + 20],
          r: 1.2,
          h: 16,
          n: 16,
          col: mul(lin("#c8c8d8"), 0.2),
          lit: mul(lampCol, 0.25),
        },
        {
          p: [P.x + 30, padTop + 2, P.z - 20],
          r: 1.0,
          h: 12,
          n: 12,
          col: mul(lin("#c8c8d8"), 0.2),
          lit: mul(lampCol, 0.25),
        },
        {
          p: [-20, STREET + 0.4, 50.3],
          r: 1.3,
          h: 14,
          n: 14,
          col: mul(lin("#d8d8e8"), 0.2),
          lit: mul(lampCol, 0.4),
        },
      ],
      c.air,
      c.time,
    ),
  );
  root.add(cards(b.cards, c.air, { sky: [0.1, 0.11, 0.16], key: [0.07, 0.075, 0.09], dir: [0.45, 0.5, 0.74] }));
  return { root };
}
