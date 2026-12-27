// Downtown's surroundings: the arena is a block cut into a San Francisco hillside at dusk. Round it, on the shared
// street kit (street.ts): a 150 m grid of streets stepping up the hill (level benches at the cross streets, steep
// blocks between), sodium lamps on posts with their pools on the road, traffic on a green wave riding the slope,
// parked cars, signals, trees; blocks of buildings on it: brick walk-ups with shops, water tanks and roof plant near
// by, towers behind them (podium, shaft, setbacks, a crown: plant, a lit band, a spire) whose glass shows the
// afterglow on the faces turned west; roof signs lettered with our brands; the elevated railway on its steel
// viaduct over the street behind the north wall with a station over the junction and a train that brakes, stops and
// pulls out; three landmarks (the pyramid, the stepped deco tower, the TV mast on the far hill) and the far skyline.
import * as THREE from "three";
import type { EnvCtx, Surround } from "../surround.ts";
import { WALL_BUILDINGS, wallAt, wallTop } from "../../sim/arenas/downtownWall.ts";
import type { Board } from "../billboards.ts";
import {
  Builder,
  envGroup,
  envMaterial,
  FONTS,
  labels,
  lin,
  mul,
  rings,
  rng,
  shopRow,
  SHOP_H,
  sparks,
  Win,
  type Label,
  type Lamp,
  type Spark,
  type V3,
} from "./kit.ts";
import {
  bakeLamps,
  bits,
  busStop,
  lampPosts,
  parkedCars,
  RoadKind,
  signals,
  streetGround,
  trafficFlow,
  tree,
  vehicles,
  type Road,
  type StreetPlan,
  type Vehicle,
} from "./street.ts";
import { Surf } from "./surfaces.ts";
import { waterTower } from "./waterTower.ts";

/** The arena's outer wall, the street grid's pitch and reach. */
const WALL = { hx: 74, hz: 134 };
const D = 150;
const GRID = [-450, -300, -150, 150, 300, 450];
const EXT = 560,
  GROUND = 640;
/** The hillside along z: flat in the south, level benches where the cross streets run, steep blocks between. */
const NODES: [number, number][] = [
  [-60, 0],
  [-13, 7],
  [13, 7],
  [137, 22],
  [163, 22],
  [287, 37],
  [313, 37],
  [437, 54],
  [463, 54],
  [640, 74],
];
export function hillY(z: number): number {
  let y = 0;
  for (let i = 0; i < NODES.length - 1; i++) {
    const [z0, h0] = NODES[i],
      [z1, h1] = NODES[i + 1];
    if (z > z0) y = h0 + (h1 - h0) * Math.min(1, (z - z0) / (z1 - z0));
  }
  return y;
}
const HILL_GLSL = `float envLift(vec3 p) { float y = 0.0;
${NODES.slice(0, -1)
  .map(([z0, h0], i) => {
    const [z1, h1] = NODES[i + 1];
    return `  if (p.z > ${z0.toFixed(1)}) y = mix(${h0.toFixed(1)}, ${h1.toFixed(1)}, min((p.z - ${z0.toFixed(1)}) / ${(z1 - z0).toFixed(1)}, 1.0));`;
  })
  .join("\n")}
  return y; }`;

/** The El: over the street behind the north wall. */
const EL = { z: 150, h: 12.5, x0: -600, x1: 600, bent: 30 };
const EL_Y = hillY(EL.z) + EL.h;
const STATION = { x0: -34, x1: 34 };

/** Sponsor boards on two roofs across the avenues, facing the arena (their buildings are built to carry them). */
const BOARD_ROOFS = [
  { x: -196, z: -40, top: 55, bx: -165.5, yaw: 90 },
  { x: 196, z: 40, top: 52, bx: 165.5, yaw: 270 },
];
export function downtownBoards(): Board[] {
  return BOARD_ROOFS.map((r) => ({
    p: [r.bx, r.top + 3, r.z] as [number, number, number],
    yaw: r.yaw,
    w: 18,
    h: 7,
    kind: "wide" as const,
    lit: 0.9,
    frame: 0.5,
    legs: 3,
  }));
}

/** Roof signs: brands.md names, letters and their colour. */
const ROOF_SIGNS: [string, string][] = [
  ["KRONODYNE", "#c9a8ff"],
  ["NOVA COLA", "#ff5a4a"],
  ["VOLTEX", "#4ae0ff"],
  ["HELIONEX", "#ffd84a"],
  ["TURBOLUX", "#ffc870"],
  ["OMNITEK", "#7ab8ff"],
  ["ZEPHYR OIL", "#8ad8ff"],
  ["SLIPSTREAM", "#b8f0ff"],
  ["LUMENX", "#e8f4ff"],
  ["AEROVANCE", "#a8d8ff"],
  ["BUMPERGUARD", "#ffd060"],
  ["HOTEL ALTA", "#ff6a8a"],
];

const STONE = ["#a89c8c", "#8c8c96", "#b4a892", "#8a909e", "#9c8878", "#c0b8a8", "#868e9c", "#948a80"].map(lin);
// (the three darkest were #7a5c50, #6e5c58, #787478: black in the shade once decoded twice)
const BRICK = ["#8a6252", "#96705a", "#8e6c5e", "#a88e70", "#8c7e76", "#8a7670", "#b09c86", "#908c92"].map(lin);

const SUN: V3 = [-0.85, 0.12, 0.42];
/** The surroundings' baked light (Builder): dusk sky, the streets' glow carried up the walls, the last sun. */
const bakeOf = (lamps: Lamp[]) => ({
  sky: mul(lin("#9a94c4"), 3.6),
  ground: [0.55, 0.42, 0.4] as V3,
  groundFall: 60,
  key: { dir: SUN, col: mul([1, 0.76, 0.64], 1.1) },
  lamps,
  floor: -3,
  fill: mul(lin("#a0a0c8"), 0.05),
});

/** What stands on the arena's own two towers on the top terrace (roofs at 30 m, inside the fence, so part of the
 * arena's dressing, src/view/downtownDress.ts, not of the surroundings): a water tower and roof plant each, in the
 * skyline's material and light. */
export function downtownTowerRoofs(fog: V3, density: number): THREE.Mesh[] {
  const lamps: Lamp[] = [];
  const b = new Builder(bakeOf(lamps));
  for (const s of [-1, 1]) {
    const Q = rng(90 + s);
    waterTower(b, s * 60, 30, 100, Q, { r: 2.5, steel: false, yaw: s > 0 ? -2.2 : 2.2, lamps });
    for (const [px, pz, pw, pd, ph] of [
      [52, 114, 4.6, 3.2, 2.2],
      [61, 118, 3, 2.6, 1.7],
      [50, 96, 3.4, 4.2, 2.9],
    ])
      b.box(s * px, 30.1, pz, pw, ph, pd, 0, lin("#a4a8ae"), {
        fac: [Surf.Louvre, px],
        top: lin("#80848a"),
        sub: 40,
      });
  }
  // and on the street wall's buildings
  WALL_BUILDINGS.forEach((q, i) => {
    if (!q.tank) return;
    const [x, z] = wallAt(q.side, (q.a + q.b) / 2 + 3, -4.4);
    waterTower(b, x, wallTop(q), z, rng(40 + i), { r: 2.1, lamps });
  });
  return b.meshes(envMaterial({ fog, haze: lin("#6e5c8c"), density: density * 0.7 }, { value: 0 }));
}

export function downtown(c: EnvCtx): Surround {
  const root = envGroup();
  c.air.haze = lin("#6e5c8c");
  c.air.density *= 0.7;
  const lite = c.lite;
  const R = rng(5);
  const sunDir = SUN;
  // (sodium as it reads on a street, not as its spectrum: a saturated orange turned the asphalt red)
  const sodium: V3 = [1, 0.74, 0.5];
  const lights: Spark[] = [];
  const signsL: Label[] = [];

  // ── the street plan ──
  const roads: Road[] = [];
  const GAP = 37.5;
  const main = (axis: "x" | "z", cc: number, t0: number, t1: number): Road => ({
    axis,
    c: cc,
    t0,
    t1,
    hw: 8,
    kind: RoadKind.Main,
    gap: GAP,
    off: GAP / 2,
  });
  for (const x of GRID) roads.push(main("z", x, -GROUND, GROUND));
  for (const z of GRID) roads.push(main("x", z, -GROUND, GROUND));
  // the grid's middle lines stop at the arena's superblock
  roads.push(
    main("z", 0, -GROUND, -142),
    main("z", 0, 142, GROUND),
    main("x", 0, -GROUND, -142),
    main("x", 0, 142, GROUND),
  );
  // service alleys between the arena's side walls and the rows that back onto them
  const ALLEY = WALL.hx + 4.5;
  for (const s of [-1, 1]) roads.push({ axis: "z", c: s * ALLEY, t0: -142, t1: 142, hw: 3.2, kind: RoadKind.Alley });
  const plan: StreetPlan = {
    y: 0,
    roads,
    lampH: 9,
    lamp: mul(sodium, 2.3),
    amb: mul(lin("#8c86b8"), 0.95),
    points: [],
    rects: [],
    shop: mul([1, 0.88, 0.72], 0.9),
    height: (_x, z) => hillY(z),
  };
  const flat: StreetPlan = { ...plan, height: undefined };
  const road = (axis: "x" | "z", cc: number) => roads.find((r) => r.axis === axis && r.c === cc && r.t0 < -600)!;

  const lamps: Lamp[] = [];
  // (the streets' glow carries up the walls: it was #7a6a66 x 1.8 through lin(), which decodes twice, so next to
  // nothing, falling off over 30 m: the shaded sides of the rows behind the west wall came out black)
  const b = new Builder(bakeOf(lamps));
  lamps.push(...bakeLamps(plan, lite ? 260 : 400));

  // ── blocks ──
  const steel: V3 = [0.04, 0.042, 0.05];
  /** A flat roof: felt, a parapet, and (near enough to be looked down on) a stair hut, plant, maybe a tank. */
  const roofTop = (x: number, z: number, w: number, d: number, y: number, wall: V3, seed: number, detail: number) => {
    b.quad(
      [x - w / 2, y + 0.02, z - d / 2],
      [x + w / 2, y + 0.02, z - d / 2],
      [x + w / 2, y + 0.02, z + d / 2],
      [x - w / 2, y + 0.02, z + d / 2],
      mul([0.12, 0.115, 0.105], 0.75 + (seed % 5) * 0.08),
      [0, 1, 0],
      { fac: [Surf.Roof, seed % 50], sub: 30 },
    );
    if (detail < 1) return;
    roofBits(x, z, w, d, y, wall, seed, detail);
  };
  /** What stands on a roof: the parapet, a stair hut with its lamp, plant behind louvres. */
  const roofBits = (
    x: number,
    z: number,
    w: number,
    d: number,
    y: number,
    wall: V3,
    seed: number,
    detail: number,
    parapet = true,
  ) => {
    const t = 0.35,
      ph = 0.9,
      pc = mul(wall, 1.12);
    if (parapet) {
      b.box(x, y, z - d / 2 + t / 2, w, ph, t, 0, pc, { sub: 40 });
      b.box(x, y, z + d / 2 - t / 2, w, ph, t, 0, pc, { sub: 40 });
      b.box(x - w / 2 + t / 2, y, z, t, ph, d - 2 * t, 0, pc, { sub: 40 });
      b.box(x + w / 2 - t / 2, y, z, t, ph, d - 2 * t, 0, pc, { sub: 40 });
    }
    const Q = rng(seed * 13 + 5);
    const at = (): [number, number] => [x + (Q() - 0.5) * (w - 9), z + (Q() - 0.5) * (d - 9)];
    // the stair hut and its lamp
    const [hx, hz] = at();
    lamps.push({ p: [hx + 2.4, y + 2.25, hz], col: mul(lin("#e0e8ff"), 2.2), r: 2.4, down: true });
    b.box(hx, y, hz, 3.4, 2.9, 4.2, 0, mul(wall, 0.95), { fac: [Surf.Precast, seed], sub: 40 });
    b.box(hx + 1.76, y + 2.25, hz, 0.12, 0.14, 0.4, 0, mul(lin("#e0e8ff"), 2.4), { emit: true });
    lights.push({ p0: [hx + 1.9, y + 2.25, hz], col: mul(lin("#e0e8ff"), 0.7), size: 0.5 });
    const n = detail > 1 ? 2 : 1;
    for (let k = 0; k < n; k++) {
      const [px, pz] = at();
      const pw = 2.6 + Q() * 3.2,
        pd = 2.2 + Q() * 2.2,
        hh = 1.6 + Q() * 1.2;
      b.box(px, y + 0.2, pz, pw, hh, pd, 0, lin("#a4a8ae"), {
        fac: [Surf.Louvre, seed + k],
        top: lin("#80848a"),
        sub: 40,
      });
    }
  };
  /** A water tower (env/waterTower.ts), detailed where it can be looked at from the arena or the select orbit. */
  const tank = (tx: number, tz: number, y: number, Q: () => number) =>
    waterTower(b, tx, y, tz, Q, { lod: Math.hypot(tx, tz) < 230 && !lite ? 0 : 1, lamps, sparks: lights });
  /** Letters on a steel frame along a roof edge, facing yaw (deg). */
  let signK = 0;
  const roofSign = (x: number, y: number, z: number, yaw: number, w: number, far: boolean) => {
    const [text, colr] = ROOF_SIGNS[signK++ % ROOF_SIGNS.length];
    const h = Math.min(7, Math.max(3.2, (w / text.length) * 1.55));
    const an = (yaw * Math.PI) / 180;
    const rx = Math.cos(an),
      rz = -Math.sin(an),
      nx = Math.sin(an),
      nz = Math.cos(an);
    const lc = lin(colr);
    lamps.push({ p: [x + nx * 2, y + 1.5 + h / 2, z + nz * 2], col: mul(lc, 2.4), r: 6 });
    const np = Math.max(2, Math.round(w / 5));
    for (let k = 0; k <= np; k++) {
      const u = -w / 2 + (w * k) / np;
      const px = x + rx * u - nx * 0.3,
        pz = z + rz * u - nz * 0.3;
      b.bar([px, y, pz], [px, y + 1.5 + h, pz], 0.1, steel);
      if (!far) b.bar([px, y + 1.2 + h * 0.75, pz], [px - nx * 3, y, pz - nz * 3], 0.07, steel);
    }
    for (const hh of [1.4, 1.5 + h * 0.5, 1.6 + h])
      b.bar(
        [x - (rx * w) / 2 - nx * 0.3, y + hh, z - (rz * w) / 2 - nz * 0.3],
        [x + (rx * w) / 2 - nx * 0.3, y + hh, z + (rz * w) / 2 - nz * 0.3],
        0.07,
        steel,
      );
    signsL.push({
      p: [x, y + 1.5, z],
      yaw,
      w,
      h,
      lit: [0, 0, 0],
      emit: 2.0,
      px: far ? 14 : 22,
      draw: (g, cw, ch) => {
        // open channel letters: only the letters are there, the frame shows between them
        g.clearRect(0, 0, cw, ch);
        g.textAlign = "center";
        g.textBaseline = "middle";
        let px = ch * 0.92;
        g.font = `800 ${px}px ${FONTS.display}`;
        const tw = g.measureText(text).width;
        if (tw > cw * 0.97) px *= (cw * 0.97) / tw;
        g.font = `800 ${px}px ${FONTS.display}`;
        g.fillStyle = colr;
        g.fillText(text, cw / 2, ch * 0.54);
      },
    });
    lights.push({ p0: [x + nx * 0.8, y + 1.5 + h / 2, z + nz * 0.8], col: mul(lc, 0.45), size: Math.min(w, 12) * 0.5 });
  };

  interface Lot {
    x0: number;
    z0: number;
    x1: number;
    z1: number;
  }
  const shopRects: [number, number, number, number][] = [];
  let seed = 1;
  /** The foot of a building on the hill: a plinth, and the shop rows: level on the faces along the cross streets
   * (each at its own street's height), stepping up bay by bay on the faces along the climbing avenues. Returns the
   * height the walls above start from. */
  const foot = (l: Lot, col: V3, sd: number, r: number): number => {
    const x = (l.x0 + l.x1) / 2,
      z = (l.z0 + l.z1) / 2,
      w = l.x1 - l.x0,
      d = l.z1 - l.z0;
    const hA = hillY(l.z0),
      hB = hillY(l.z1);
    const gLo = Math.min(hA, hB),
      gHi = Math.max(hA, hB);
    const shops = r < 430;
    b.box(x, gLo - 3, z, w, 3 + (shops ? SHOP_H : 0), d, 0, mul(col, 0.6), {
      faces: "xXzZ",
      fac: [Surf.Precast, sd],
      sub: 40,
    });
    if (!shops) return gLo;
    const plain = r > 215 || lite;
    const alb = mul(col, 0.7);
    const P = 0.24; // the rows stand this proud of the plinth
    if (gHi - gLo < 0.05) shopRow(b, x, gLo, z, w + 2 * P, d + 2 * P, 0, alb, sd, plain);
    else {
      shopRow(b, x, hA, z, w + 2 * P, d + 2 * P, 0, alb, sd, plain, "z");
      shopRow(b, x, hB, z, w + 2 * P, d + 2 * P, 0, alb, sd, plain, "Z");
      const n = Math.max(1, Math.min(Math.floor(d / 6.3), Math.ceil((gHi - gLo) / 1.1)));
      for (let k = 0; k < n; k++) {
        const za = l.z0 + (d * k) / n,
          zb = l.z0 + (d * (k + 1)) / n;
        shopRow(
          b,
          x,
          Math.max(hillY(za), hillY(zb)),
          (za + zb) / 2,
          w + 2 * P,
          zb - za,
          0,
          alb,
          sd + k * 3,
          plain,
          "xX",
        );
      }
    }
    if (r < 330) shopRects.push([l.x0, l.z0, l.x1, l.z1]);
    return gLo + SHOP_H;
  };
  /** A brick walk-up or mid-rise: shops, flats over them, a cornice, the roof. */
  const midrise = (l: Lot, top: number, o: { tank?: boolean; sign?: number } = {}) => {
    const x = (l.x0 + l.x1) / 2,
      z = (l.z0 + l.z1) / 2,
      w = l.x1 - l.x0,
      d = l.z1 - l.z0;
    const r = Math.hypot(x, z);
    const sd = seed++;
    const col = BRICK[sd % BRICK.length];
    const near = r < 340 && !lite;
    const y0 = foot(l, col, sd, r);
    b.box(x, y0, z, w, top - y0, d, 0, col, {
      fac: [near ? Win.FlatsHi : Win.Tower, sd],
      faces: "xXzZ",
      sub: near ? 14 : 30,
    });
    b.box(x, top - 0.8, z, w + 1.0, 0.8, d + 1.0, 0, mul(col, 1.18), { faces: "xXzZy", sub: 40 });
    const Q = rng(sd * 31 + 7);
    roofTop(x, z, w, d, top, col, sd, r < 300 && !lite ? 2 : r < 420 ? 1 : 0);
    if (o.tank && r < 420) tank(x + (Q() - 0.5) * w * 0.4, z + (Q() - 0.5) * d * 0.4, top, Q);
    if (o.sign !== undefined) {
      // along the roof edge that faces the arena
      const yaw = o.sign;
      const along = yaw === 90 || yaw === 270 ? d : w;
      const sx = yaw === 90 ? l.x1 - 1.2 : yaw === 270 ? l.x0 + 1.2 : x,
        sz = yaw === 0 ? l.z1 - 1.2 : yaw === 180 ? l.z0 + 1.2 : z;
      roofSign(sx, top, sz, yaw, Math.min(along * 0.7, 30), r > 260);
    }
  };
  /** A tower: podium with shops, shaft, a setback or two, a crown. */
  const tower = (l: Lot, top: number, o: { mast?: boolean; sign?: number } = {}) => {
    const x = (l.x0 + l.x1) / 2,
      z = (l.z0 + l.z1) / 2,
      w = l.x1 - l.x0,
      d = l.z1 - l.z0;
    const gHi = Math.max(hillY(l.z0), hillY(l.z1));
    const r = Math.hypot(x, z);
    const sd = seed++;
    const Q = rng(sd * 17 + 3);
    const col = STONE[sd % STONE.length];
    const near = r < 330 && !lite;
    const style = near && Q() < 0.6 ? Win.OfficeHi : Win.Tower;
    const sub = near ? 20 : 40;
    // the podium
    const ph = 9 + Math.floor(Q() * 3) * 3.9;
    const p0 = foot(l, col, sd, r),
      pTop = gHi + SHOP_H + ph;
    b.box(x, p0, z, w, pTop - p0, d, 0, col, { fac: [near ? Win.OfficeHi : Win.Tower, sd + 0.5], faces: "xXzZ", sub });
    b.box(x, pTop - 0.7, z, w + 0.8, 0.7, d + 0.8, 0, mul(col, 1.15), { faces: "xXzZy", sub: 40 });
    roofTop(x, z, w, d, pTop, col, sd, 0);
    // the shaft, set back from the podium's edge
    const inset = 3 + Q() * 5;
    let sw = Math.max(18, w - 2 * inset),
      sdp = Math.max(18, d - 2 * inset);
    // (slender shafts on big lots)
    if (sw > 46) sw = 34 + Q() * 12;
    if (sdp > 46) sdp = 34 + Q() * 12;
    const kq = Q();
    const kind = kq < 0.3 ? 0 : kq < 0.6 ? 1 : kq < 0.9 ? 2 : 3;
    const tiers = kind === 1 ? 2 + Math.floor(Q() * 2) : kind === 3 ? 1 : 0;
    const crownH = Math.min(18, (top - pTop) * 0.16) * (tiers ? 1 : 0.45);
    const shaftTop = top - crownH;
    b.box(x, pTop, z, sw, shaftTop - pTop, sdp, 0, col, { fac: [style, sd], faces: "xXzZ", sub });
    // corner piers on some: the shaft reads as built, not as a sheet of windows
    if (Q() < 0.5)
      for (const [u, v] of [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ])
        b.box(x + (u * sw) / 2, pTop, z + (v * sdp) / 2, 2.2, shaftTop - pTop + 1.2, 2.2, 0, mul(col, 1.1), {
          sub: 40,
        });
    const accent = lin(["#ffd8a0", "#a8d8ff", "#ffb080", "#d0c0ff", "#b0ffd8"][sd % 5]);
    let y = shaftTop,
      tw = sw,
      td = sdp;
    b.box(x, y - 0.6, z, tw + 0.7, 0.6, td + 0.7, 0, mul(col, 1.15), { faces: "xXzZy", sub: 40 });
    if (tiers) {
      // setbacks stepping in, each with its own floors, floodlit from the ledge below
      for (let k = 0; k < tiers; k++) {
        const th = (crownH / tiers) * (k === tiers - 1 ? 1.2 : 1);
        tw *= 0.74;
        td *= 0.74;
        for (const s of [-1, 1]) lamps.push({ p: [x + s * (tw / 2 + 1.5), y + 1, z], col: mul(accent, 2.6), r: 7 });
        for (const s of [-1, 1]) lamps.push({ p: [x, y + 1, z + s * (td / 2 + 1.5)], col: mul(accent, 2.6), r: 7 });
        b.box(x, y, z, tw, th, td, 0, col, { fac: [Win.Tower, sd + k + 1], faces: "xXzZ", sub: 40 });
        b.box(x, y + th - 0.5, z, tw + 0.6, 0.5, td + 0.6, 0, mul(col, 1.15), { sub: 40 });
        y += th;
      }
      if (kind === 3) {
        // a pyramid cap
        b.lathe(
          x,
          z,
          [
            [Math.min(tw, td) * 0.7, y],
            [0.3, y + Math.min(tw, td) * 0.9],
          ],
          4,
          mul(col, 0.9),
        );
        y += Math.min(tw, td) * 0.9;
      }
    } else {
      // a flat top: plant behind louvres, a lit band under the parapet
      const ch = crownH;
      b.box(x, y, z, tw - 3, ch, td - 3, 0, lin("#70747c"), { fac: [Surf.Louvre, sd], top: lin("#4a4e56"), sub: 40 });
      if (kind === 2)
        b.box(x, y - 1.6, z, tw + 0.3, 0.7, td + 0.3, 0, mul(accent, 1.5), { emit: true, faces: "xXzZ", sub: 1e3 });
      y += ch;
    }
    if (o.mast && r > 200) {
      const mh = 10 + Q() * 22;
      b.bar([x, y, z], [x, y + mh, z], 0.22, lin("#44464c"));
      lights.push({ p0: [x, y + mh + 0.4, z], col: [4, 0.15, 0.05], size: 0.9, blink: 0.5, duty: 0.45, phase: Q() });
    }
    if (o.sign !== undefined && !tiers) {
      const yaw = o.sign;
      const along = yaw === 90 || yaw === 270 ? td : tw;
      const sx = yaw === 90 ? x + tw / 2 - 1.5 : yaw === 270 ? x - tw / 2 + 1.5 : x,
        sz = yaw === 0 ? z + td / 2 - 1.5 : yaw === 180 ? z - td / 2 + 1.5 : z;
      roofSign(sx, y, sz, yaw, Math.min(along * 0.9, 34), r > 260);
    }
  };

  // lots: every cell of the grid (and of its middle lines) outside the arena's superblock, cut in two each way
  const E = [-EXT, -450, -300, -150, 0, 150, 300, 450, EXT];
  const reserved = (x: number, z: number) =>
    (x < -300 && x > -450 && z > 300 && z < 450) ||
    (x > 300 && x < 450 && z < -300 && z > -450) ||
    (x > 300 && x < 450 && z > 450);
  /** The yaw (deg) that turns a sign on this lot to the arena. */
  const facing = (x: number, z: number) => (Math.abs(x) > Math.abs(z) ? (x > 0 ? 270 : 90) : z > 0 ? 180 : 0);
  for (let i = 0; i < E.length - 1; i++)
    for (let j = 0; j < E.length - 1; j++) {
      const xa = E[i],
        xb = E[i + 1],
        za = E[j],
        zb = E[j + 1];
      if (xa >= -150 && xb <= 150 && za >= -150 && zb <= 150) continue;
      if (reserved((xa + xb) / 2, (za + zb) / 2)) continue;
      const X0 = xa + (xa === -EXT ? 0 : 13),
        X1 = xb - (xb === EXT ? 0 : 13),
        Z0 = za + (za === -EXT ? 0 : 13),
        Z1 = zb - (zb === EXT ? 0 : 13);
      const fx = 0.42 + R() * 0.16;
      const xm = X0 + (X1 - X0) * fx;
      // rows along the hill: no building falls more than a storey from one end to the other
      const fall = Math.abs(hillY(Z1) - hillY(Z0));
      const rows = Math.max(2, Math.ceil(fall / 4.2));
      const cuts = [Z0];
      for (let k = 1; k < rows; k++) cuts.push(Z0 + ((Z1 - Z0) * (k + (R() - 0.5) * 0.2)) / rows);
      cuts.push(Z1);
      const cell: Lot[] = [];
      for (let k = 0; k < rows; k++) {
        cell.push({ x0: X0, z0: cuts[k] + (k ? 0.3 : 0), x1: xm - 0.3, z1: cuts[k + 1] - (k < rows - 1 ? 0.3 : 0) });
        cell.push({ x0: xm + 0.3, z0: cuts[k] + (k ? 0.3 : 0), x1: X1, z1: cuts[k + 1] - (k < rows - 1 ? 0.3 : 0) });
      }
      for (const l of cell) {
        const cx = (l.x0 + l.x1) / 2,
          cz = (l.z0 + l.z1) / 2;
        const r = Math.hypot(cx, cz);
        // the nearest point of the lot to the arena's middle: the arena-select orbit (r 174, 73 m up) and its
        // sightline to the middle stay clear
        const rn = Math.hypot(Math.max(l.x0, Math.min(0, l.x1)), Math.max(l.z0, Math.min(0, l.z1)));
        const g = Math.max(hillY(l.z0), hillY(l.z1));
        const forced = BOARD_ROOFS.find((q) => q.x > l.x0 && q.x < l.x1 && q.z > l.z0 && q.z < l.z1);
        let h = r < 330 ? 34 + R() * 70 : 26 + R() * 60;
        if (R() < 0.16 && r > 240) h += 45 + R() * 55;
        let top = g + h;
        if (rn < 200) top = Math.min(top, 0.42 * rn - 2);
        top = Math.max(top, g + 14, 36);
        if (rn < 200) top = Math.min(top, Math.max(0.42 * rn - 2, 34));
        const sign = r < 400 && R() < 0.3 ? facing(cx, cz) : undefined;
        if (forced) midrise(l, forced.top);
        else if (top - g > 52 && Math.min(l.x1 - l.x0, l.z1 - l.z0) > 24) tower(l, top, { mast: R() < 0.5, sign });
        else midrise(l, top, { tank: R() < 0.6, sign });
      }
    }
  // the rows that back onto the arena's side walls: their roofs, tanks and signs show just over the wall
  for (const s of [-1, 1]) {
    let z = -137;
    while (z < 136) {
      const d = Math.min(137 - z, 24 + R() * 10);
      const z1 = 137 - (z + d) < 14 ? 137 : z + d;
      const deep = 40 + R() * 15;
      const l: Lot =
        s > 0
          ? { x0: 137 - deep, z0: z + 0.2, x1: 137, z1: z1 - 0.2 }
          : { x0: -137, z0: z + 0.2, x1: -137 + deep, z1: z1 - 0.2 };
      const g = Math.max(hillY(l.z0), hillY(l.z1));
      midrise(l, Math.max(g + 12, 31.5 + R() * 6.5), {
        tank: R() < 0.7,
        sign: R() < 0.35 ? (s > 0 ? 270 : 90) : undefined,
      });
      z = z1;
    }
  }

  // ── landmarks ──
  {
    // the pyramid
    const [x, z] = [-375, 375];
    const g = hillY(z - 40);
    b.box(x, g - 6, z, 70, hillY(z + 40) - g + 8, 70, 0, lin("#8c8c96"), { fac: [Surf.Precast, 3], sub: 40 });
    const prof: [number, number][] = [];
    for (let k = 0; k <= 8; k++) prof.push([30 * (1 - k / 8) + 0.3, g + 6 + k * 28]);
    b.lathe(x, z, prof, 4, lin("#d8d4cc"));
    lights.push({ p0: [x, g + 232, z], col: [4, 0.2, 0.06], size: 1.6, blink: 0.4, duty: 0.5 });
    for (let k = 0; k < 4; k++) {
      const a = (k / 4) * Math.PI * 2 + Math.PI / 4;
      lamps.push({ p: [x + Math.cos(a) * 34, g + 14, z + Math.sin(a) * 34], col: mul(lin("#fff0d0"), 9), r: 16 });
      lights.push({
        p0: [x + Math.cos(a) * 30, g + 12, z + Math.sin(a) * 30],
        col: mul(lin("#fff0d0"), 1.6),
        size: 1.2,
      });
    }
  }
  {
    // the stepped deco tower
    const [x, z] = [375, -375];
    let y = -3,
      w = 48;
    for (const h of [70, 50, 35, 22, 12]) {
      b.box(x, y, z, w, h, w, 0, lin("#b0a490"), { fac: [Win.Tower, 77 + h], top: lin("#5a564c"), sub: 40 });
      b.box(x, y + h - 1, z, w + 1, 1, w + 1, 0, lin("#c8bca8"), { sub: 40 });
      y += h;
      w *= 0.76;
      for (const s of [-1, 1])
        lamps.push({ p: [x + s * (w / 2 + 2), y + 1.5, z], col: mul(lin("#ffe0b0"), 3.5), r: 9 });
      for (const s of [-1, 1])
        lamps.push({ p: [x, y + 1.5, z + s * (w / 2 + 2)], col: mul(lin("#ffe0b0"), 3.5), r: 9 });
    }
    b.bar([x, y, z], [x, y + 30, z], 0.5, lin("#c8bca8"));
    lights.push({ p0: [x, y + 30.5, z], col: [4, 0.2, 0.06], size: 1.4, blink: 0.4, duty: 0.5, phase: 0.5 });
  }
  {
    // the TV mast on the far hill
    const [x, z] = [375, 520];
    const g = hillY(z);
    const H = 190;
    const legs: V3[] = [0, 1, 2].map((k) => [
      x + Math.cos((k * 2 * Math.PI) / 3) * 24,
      g,
      z + Math.sin((k * 2 * Math.PI) / 3) * 24,
    ]);
    const red = lin("#b02a1a"),
      wht = lin("#d8d4cc");
    for (const p of legs) {
      b.box(p[0], g - 4, p[2], 5, 5, 5, 0, lin("#8a8a8c"), { sub: 40 });
      for (let k = 0; k < 8; k++) {
        const P = (t: number): V3 => [p[0] + (x - p[0]) * t * 0.8, g + H * 0.75 * t, p[2] + (z - p[2]) * t * 0.8];
        b.bar(P(k / 8), P((k + 1) / 8), 0.8, k % 2 ? wht : red, true);
      }
    }
    // rings of bracing between the legs
    for (const t of [0.25, 0.5, 0.75]) {
      const P = (p: V3): V3 => [p[0] + (x - p[0]) * t * 0.8, g + H * 0.75 * t, p[2] + (z - p[2]) * t * 0.8];
      for (let k = 0; k < 3; k++) b.bar(P(legs[k]), P(legs[(k + 1) % 3]), 0.35, wht, true);
    }
    b.bar([x, g + H * 0.75, z], [x, g + H, z], 0.6, red, true);
    for (const y of [0.35, 0.6, 0.75, 1])
      lights.push({ p0: [x, g + H * y + 1, z], col: [4, 0.15, 0.05], size: 1.6, blink: 0.35, duty: 0.5 });
  }

  // ── the El ──
  const elSteel = lin("#3e4a4a"),
    elDark = lin("#2a3232");
  const gEl = hillY(EL.z);
  // (the street's lamps reach up into the steelwork: the viaduct is lit from below, as it would be)
  for (let x = -345; x <= 345; x += 15) lamps.push({ p: [x, EL_Y - 7, EL.z], col: mul(sodium, 7), r: 6.5 });
  for (let x = EL.x0; x <= EL.x1; x += EL.bent) {
    const near = Math.abs(x) < 330;
    for (const s of [-1, 1]) {
      const z = EL.z + s * 8.9;
      b.box(x, gEl, z, 0.85, EL.h - 1.5, 0.85, 0, elSteel, { sub: 40 });
      b.box(x, gEl, z, 1.5, 0.5, 1.5, 0, lin("#6a6a6c"), { sub: 40 });
      // knee braces up to the cross girder
      if (near) b.bar([x, EL_Y - 4.6, z], [x, EL_Y - 1.6, z - s * 3.2], 0.16, elSteel);
    }
    b.box(x, EL_Y - 1.7, EL.z, 1.0, 1.5, 19.4, 0, elSteel, { sub: 40 });
  }
  for (let x = EL.x0; x < EL.x1; x += EL.bent) {
    const near = Math.abs(x + EL.bent / 2) < 330;
    // plate girders under each rail pair, the deck of ties between them, a walkway down the middle with railings
    for (const zt of [-3.5, 3.5]) {
      for (const s of [-1, 1])
        b.box(x + EL.bent / 2, EL_Y - 1.5, EL.z + zt + s * 1.25, EL.bent, 1.5, 0.3, 0, elSteel, {
          faces: "zZy",
          fac: [Surf.Precast, 9],
          sub: 40,
        });
      b.quad(
        [x, EL_Y + 0.02, EL.z + zt - 1.7],
        [x + EL.bent, EL_Y + 0.02, EL.z + zt - 1.7],
        [x + EL.bent, EL_Y + 0.02, EL.z + zt + 1.7],
        [x, EL_Y + 0.02, EL.z + zt + 1.7],
        lin("#5a4a3c"),
        [0, 1, 0],
        { fac: [Surf.Timber, 3], sub: 40 },
      );
      b.box(x + EL.bent / 2, EL_Y - 0.25, EL.z + zt, EL.bent, 0.25, 3.4, 0, elDark, { faces: "zZy", sub: 40 });
      if (near)
        for (const s of [-1, 1])
          b.box(x + EL.bent / 2, EL_Y + 0.02, EL.z + zt + s * 0.72, EL.bent, 0.16, 0.08, 0, lin("#8a8e92"), {
            faces: "zZY",
            sub: 40,
          });
    }
    b.box(x + EL.bent / 2, EL_Y - 0.2, EL.z, EL.bent, 0.2, 1.2, 0, lin("#55595c"), { faces: "zZYy", sub: 40 });
    // outer walkways' railings (they are what you see from below against the sky)
    for (const s of [-1, 1]) {
      const z = EL.z + s * 5.6;
      b.box(x + EL.bent / 2, EL_Y + 1.05, z, EL.bent, 0.07, 0.07, 0, elDark, { sub: 40 });
      if (near) {
        b.box(x + EL.bent / 2, EL_Y + 0.55, z, EL.bent, 0.05, 0.05, 0, elDark, { sub: 40 });
        for (let k = 0; k < 5; k++)
          b.box(x + k * 6 + 3, EL_Y, z, 0.07, 1.05, 0.07, 0, elDark, { faces: "xXzZ", sub: 40 });
      }
    }
  }
  // signal lamps along the line
  for (let x = -480; x <= 480; x += 120) {
    if (Math.abs(x) < 60) continue;
    b.bar([x, EL_Y, EL.z + 5.9], [x, EL_Y + 3.4, EL.z + 5.9], 0.07, elDark);
    b.box(x, EL_Y + 3.4, EL.z + 5.9, 0.35, 0.9, 0.3, 0, lin("#141618"), { sub: 40 });
    lights.push({ p0: [x - 0.2, EL_Y + 3.9, EL.z + 5.9], col: x % 240 ? [0.3, 2.6, 0.9] : [3, 0.2, 0.08], size: 0.35 });
  }
  // the station over the junction: side platforms, canopies on posts, windscreens, name boards, stairs to the street
  {
    const { x0, x1 } = STATION;
    const L = x1 - x0,
      xm = (x0 + x1) / 2;
    const tube = lin("#fff0d8");
    for (const s of [-1, 1]) {
      const zin = EL.z + s * 5.3,
        zout = EL.z + s * 9.4,
        zc = (zin + zout) / 2;
      // the platform: a deck on brackets off the viaduct, a yellow edge
      b.box(xm, EL_Y + 0.75, zc, L, 0.3, Math.abs(zout - zin), 0, lin("#77787c"), { sub: 12 });
      b.box(xm, EL_Y + 1.05, zin + s * 0.25, L, 0.02, 0.4, 0, lin("#c8a020"), { faces: "Y", sub: 12 });
      b.box(xm, EL_Y - 0.6, zc, L, 1.35, 0.3, 0, elSteel, { faces: "zZy", sub: 40 });
      // the canopy: posts along the back, a roof leaning to the track, tube lights under it
      const yr = EL_Y + 4.9;
      for (let x = x0 + 2; x <= x1 - 2; x += (L - 4) / 8) {
        b.box(x, EL_Y + 1.05, zout - s * 0.5, 0.22, 3.6, 0.22, 0, elSteel, { faces: "xXzZ", sub: 40 });
        b.bar([x, yr - 0.5, zout - s * 0.5], [x, yr + 0.25, zin - s * 0.4], 0.09, elSteel);
      }
      b.quad(
        [x0, yr + 0.45, zin - s * 0.6],
        [x1, yr + 0.45, zin - s * 0.6],
        [x1, yr - 0.25, zout + s * 0.3],
        [x0, yr - 0.25, zout + s * 0.3],
        lin("#4a5656"),
        [0, 1, 0],
        { fac: [Surf.Roof, 7], sub: 12 },
      );
      b.quad(
        [x0, yr + 0.38, zin - s * 0.6],
        [x1, yr + 0.38, zin - s * 0.6],
        [x1, yr - 0.32, zout + s * 0.3],
        [x0, yr - 0.32, zout + s * 0.3],
        lin("#b8b4a8"),
        [0, -1, 0],
        { sub: 6 },
      );
      for (let x = x0 + 4; x <= x1 - 4; x += 7.5) {
        lamps.push({ p: [x, yr - 0.5, zc], col: mul(tube, 5), r: 3.5, down: true });
        b.box(x, yr - 0.42, zc, 2.6, 0.08, 0.16, 0, mul(tube, 2.6), { emit: true, sub: 1e3 });
        lights.push({ p0: [x, yr - 0.6, zc], col: mul(tube, 0.8), size: 0.9 });
      }
      // the back of the platform: a steel dado with a handrail, the canopy's posts above it (the train shows
      // over it from the street side), a lit advert case now and then
      b.box(xm, EL_Y + 1.05, zout - s * 0.1, L, 1.15, 0.12, 0, elSteel, { sub: 12 });
      b.box(xm, EL_Y + 2.2, zout - s * 0.1, L, 0.08, 0.16, 0, elDark, { sub: 40 });
      for (const x of [x0 + 12, x1 - 12])
        b.box(x, EL_Y + 2.3, zout - s * 0.14, 2.4, 1.5, 0.14, 0, mul(lin("#ffe8c8"), 1.1), { emit: true, faces: "zZ" });
      // name boards: one on the canopy's edge facing the arena, enamel boards on the windscreen
      if (s < 0)
        signsL.push({
          p: [xm, yr + 0.55, zout + s * 0.36],
          yaw: 180,
          w: 22,
          h: 2.3,
          lit: [0, 0, 0],
          emit: 1.7,
          px: 30,
          draw: (g, cw, ch) => {
            g.fillStyle = "#12222a";
            g.fillRect(0, 0, cw, ch);
            g.fillStyle = "#e8e4d8";
            g.fillRect(0, ch * 0.86, cw, ch * 0.06);
            g.fillRect(0, ch * 0.08, cw, ch * 0.06);
            g.textAlign = "center";
            g.textBaseline = "middle";
            g.font = `800 ${ch * 0.62}px ${FONTS.display}`;
            g.fillText("UNION SQUARE", cw / 2, ch * 0.52);
          },
        });
      // stairs down to the pavement at both ends: a flight to a landing, a flight back
      for (const e of [-1, 1]) {
        const xe = e < 0 ? x0 : x1;
        const top = EL_Y + 1.05;
        const mid = (top + gEl) / 2;
        const run = 11;
        const zs = zout - s * 0.9;
        const flight = (xa: number, ya: number, xb: number, yb: number, zz: number) => {
          b.quad(
            [xa, ya, zz - 0.8],
            [xb, yb, zz - 0.8],
            [xb, yb, zz + 0.8],
            [xa, ya, zz + 0.8],
            lin("#6a6c70"),
            [0, 1, 0],
            {
              sub: 40,
            },
          );
          for (const q of [-0.8, 0.8]) {
            b.bar([xa, ya - 0.2, zz + q], [xb, yb - 0.2, zz + q], 0.12, elSteel);
            b.bar([xa, ya + 1.0, zz + q], [xb, yb + 1.0, zz + q], 0.04, elDark);
          }
        };
        flight(xe, top, xe + e * run, mid, zs);
        b.box(xe + e * (run + 1), mid - 0.15, zs, 2, 0.15, 3.6, 0, lin("#6a6c70"), { sub: 40 });
        b.box(xe + e * (run + 1.6), gEl, zs, 0.4, mid - gEl, 0.4, 0, elSteel, { sub: 40 });
        flight(xe + e * run, mid, xe, gEl, zs + s * 1.8);
        lamps.push({ p: [xe + e * 6, mid + 3, zs], col: mul(tube, 4), r: 4 });
      }
    }
  }

  // ── street furniture ──
  lampPosts(b, plan, lights, lite ? 150 : 270);
  const J = (x: number, z: number) => Math.hypot(x, z) < 345;
  for (const [i, x] of GRID.entries())
    for (const [j, z] of GRID.entries())
      if (J(x, z) && !lite)
        signals(b, plan, road("x", z), road("z", x), i + (i > 2 ? 1 : 0), j + (j > 2 ? 1 : 0), lights);
  if (!lite) {
    const TR = rng(77);
    // trees along the pavements of the streets round the arena, a bus stop and bits on each
    for (const r of roads) {
      if (r.kind !== RoadKind.Main) continue;
      for (let u = -330; u <= 330; u += 12.5) {
        if (u < r.t0 + 14 || u > r.t1 - 14) continue;
        for (const s of [-1, 1]) {
          const x = r.axis === "x" ? u : r.c + s * 10.2,
            z = r.axis === "x" ? r.c + s * 10.2 : u;
          const rr = Math.hypot(x, z);
          if (rr > 330 || TR() < 0.45) continue;
          // not in a crossing street, not under the El
          if (roads.some((o) => o !== r && o.axis !== r.axis && Math.abs((o.axis === "x" ? z : x) - o.c) < 15))
            continue;
          if (Math.abs(z - EL.z) < 12) continue;
          if (Math.abs(x) < WALL.hx + 1 && Math.abs(z) < WALL.hz + 1) continue;
          if (TR() < 0.8) tree(b, x, hillY(z), z, TR, 0.9 + TR() * 0.4, rr > 200 ? 1 : 0);
          else bits(b, x, hillY(z), z, 0, Math.floor(TR() * 5));
        }
      }
    }
    busStop(b, 160.6, hillY(-60), -60, Math.PI / 2, lights);
    busStop(b, -160.6, hillY(60), 60, -Math.PI / 2, lights);
    busStop(b, 60, hillY(-160.6), -160.6, 0, lights);
  }

  // ── traffic: platoons on the green wave, parked cars ──
  const cars: Vehicle[] = [];
  const moving: Spark[] = [];
  const grid = { x0: -450, z0: -450 };
  const fill = lite ? 0.22 : 0.42;
  let ts = 300;
  for (const v of GRID) {
    trafficFlow(
      flat,
      road("x", v),
      -600,
      600,
      [1.7, 4.6],
      grid,
      fill * (Math.abs(v) < 200 ? 1 : 0.7),
      ts++,
      cars,
      moving,
    );
    trafficFlow(
      flat,
      road("z", v),
      -600,
      600,
      [1.7, 4.6],
      grid,
      fill * (Math.abs(v) < 200 ? 1 : 0.7),
      ts++,
      cars,
      moving,
    );
  }
  {
    const PR = rng(41);
    const reach = lite ? 0 : 320;
    for (const r of roads)
      if (r.kind === RoadKind.Main && reach)
        parkedCars(
          flat,
          r,
          Math.max(r.t0 + 14, -reach),
          Math.min(r.t1 - 14, reach),
          Math.abs(r.c) < 200 ? 0.5 : 0.3,
          PR,
          cars,
        );
  }

  // far house and street lights on the hills beyond the grid
  for (let i = 0; i < 220; i++) {
    const a = R() * Math.PI * 2,
      r = 600 + R() * 120;
    const x = Math.cos(a) * r,
      z = Math.sin(a) * r;
    lights.push({
      p0: [x, hillY(z) + 2 + R() * 22, z],
      col: mul(lin(R() < 0.7 ? "#ffc080" : "#c0d8ff"), 1.1),
      size: 0.9,
    });
  }

  // ── draw ──
  const mat = envMaterial(c.air, c.time);
  mat.uniforms.hiGain.value = 0.5;
  (mat.uniforms.duskDir.value as THREE.Vector3).set(sunDir[0], 0, sunDir[2]).normalize();
  (mat.uniforms.duskCol.value as THREE.Vector3).set(0.95, 0.42, 0.34).multiplyScalar(0.55);
  (mat.uniforms.zenCol.value as THREE.Vector3).set(0.05, 0.05, 0.12);
  plan.rects = shopRects
    .sort((p, q) => Math.hypot(p[0] + p[2], p[1] + p[3]) - Math.hypot(q[0] + q[2], q[1] + q[3]))
    .slice(0, 40);
  // the ground: everything out to the skyline but the arena itself
  root.add(
    streetGround(
      plan,
      [
        [-GROUND, -GROUND, -WALL.hx, GROUND],
        [WALL.hx, -GROUND, GROUND, GROUND],
        [-WALL.hx, -GROUND, WALL.hx, -WALL.hz],
        [-WALL.hx, WALL.hz, WALL.hx, GROUND],
      ],
      c.air,
      NODES.map((n) => n[0]),
    ),
  );
  root.add(...b.meshes(mat));
  root.add(...vehicles(cars, plan, c.air, c.time, HILL_GLSL));
  root.add(labels(signsL, c.air));

  // the train: four cars; lit windows between dark posts, doors, a stripe, roof units, bogies, lamps at each end
  const OFF = 2000;
  const tb = new Builder({
    sky: mul(lin("#9a94c4"), 3.4),
    ground: mul(lin("#7a6a66"), 1.8),
    key: { dir: sunDir, col: mul([1, 0.76, 0.64], 1.1) },
    floor: -20,
  });
  const CAR = 18.4,
    NC = 4,
    TL = CAR * NC;
  const body = lin("#aeb4bc"),
    stripe = lin("#c8402a"),
    glassLit = mul(lin("#ffe6b8"), 1.5);
  for (let k = 0; k < NC; k++) {
    const cx = OFF + TL / 2 - CAR / 2 - k * CAR,
      cz = OFF;
    const Lc = CAR - 0.7;
    // underframe and bogies
    tb.box(cx, 0.55, cz, Lc - 1, 0.45, 2.5, 0, lin("#2a2c30"), { sub: 40 });
    for (const e of [-1, 1]) tb.box(cx + e * (Lc / 2 - 3), 0.1, cz, 3.2, 0.6, 2.3, 0, lin("#1c1d20"), { sub: 40 });
    // the body: lower panel with the stripe, the window band, the roof
    tb.box(cx, 1.0, cz, Lc, 1.15, 2.9, 0, body, { faces: "xXzZ", sub: 40 });
    tb.box(cx, 1.55, cz, Lc + 0.02, 0.22, 2.92, 0, stripe, { faces: "xXzZ", sub: 40 });
    tb.box(cx, 2.15, cz, Lc - 0.1, 1.0, 2.84, 0, glassLit, { faces: "zZ", emit: true, sub: 1e3 });
    tb.box(cx, 3.15, cz, Lc, 0.5, 2.9, 0, body, { faces: "xXzZ", sub: 40 });
    tb.box(cx, 3.65, cz, Lc - 0.4, 0.22, 2.5, 0, mul(body, 0.7), { sub: 40 });
    for (const e of [-0.5, 0.5]) tb.box(cx + e * Lc * 0.5, 3.87, cz, 3.4, 0.3, 1.7, 0, lin("#5a5e66"), { sub: 40 });
    // window posts and the three doors a side (darker leaves with a small light each)
    const nW = 12;
    for (let q = 0; q <= nW; q++) {
      const x = cx - Lc / 2 + (Lc * q) / nW;
      const door = q === 2 || q === 6 || q === 10;
      tb.box(x, 2.15, cz, door ? 1.3 : 0.16, 1.0, 2.9, 0, door ? mul(body, 0.8) : body, { faces: "zZ", sub: 40 });
      if (door) tb.box(x, 2.35, cz, 0.7, 0.6, 2.92, 0, mul(glassLit, 0.8), { faces: "zZ", emit: true, sub: 1e3 });
    }
    // ends: the cab's windscreen and lamps on the outer ones, a dark gangway between cars
    for (const e of [-1, 1]) {
      const outer = (k === 0 && e > 0) || (k === NC - 1 && e < 0);
      const xe = cx + (e * Lc) / 2;
      tb.box(xe, 1.0, cz, 0.04, 2.65, 2.9, 0, outer ? body : lin("#1a1b1e"), { faces: e > 0 ? "X" : "x", sub: 40 });
      if (outer) {
        tb.box(xe + e * 0.03, 2.2, cz, 0.04, 0.95, 2.2, 0, mul(lin("#9ab8c8"), 0.5), {
          faces: e > 0 ? "X" : "x",
          emit: true,
        });
        tb.box(xe + e * 0.03, 3.2, cz, 0.04, 0.32, 1.5, 0, mul(lin("#ffb030"), 1.8), {
          faces: e > 0 ? "X" : "x",
          emit: true,
        });
        for (const q of [-1, 1])
          tb.box(
            xe + e * 0.04,
            1.25,
            cz + q * 1.0,
            0.04,
            0.22,
            0.34,
            0,
            e > 0 ? mul(lin("#fff4d8"), 4) : [3, 0.12, 0.06],
            {
              faces: e > 0 ? "X" : "x",
              emit: true,
            },
          );
      }
    }
  }
  const train = new THREE.Group();
  train.userData.moves = true;
  const tm = tb.meshes(mat);
  for (const m of tm) m.position.set(-OFF, 0, -OFF);
  train.add(...tm);
  const tl: Spark[] = [
    { p0: [TL / 2 + 0.2, 1.3, -1.0], col: mul(lin("#fff4d8"), 3), size: 0.7 },
    { p0: [TL / 2 + 0.2, 1.3, 1.0], col: mul(lin("#fff4d8"), 3), size: 0.7 },
    { p0: [-TL / 2 - 0.2, 1.3, -1.0], col: [2.6, 0.1, 0.05], size: 0.55 },
    { p0: [-TL / 2 - 0.2, 1.3, 1.0], col: [2.6, 0.1, 0.05], size: 0.55 },
  ];
  // the collector shoes arcing on the third rail: quick blue-white flashes under the leading bogies
  for (let k = 0; k < NC; k++)
    tl.push({
      p0: [TL / 2 - 3 - k * CAR, 0.15, -1.5],
      col: mul(lin("#bfe0ff"), 5),
      size: 0.9,
      blink: 0.9 + k * 0.23,
      duty: 0.035,
      phase: k * 0.31,
    });
  train.add(sparks(tl, c.air, c.time));
  root.add(train);

  // every other light: static ones stand where they were put; the traffic's ride the hill
  const rel = (s: Spark): Spark => ({
    ...s,
    p0: [s.p0[0], s.p0[1] - hillY(s.p0[2]), s.p0[2]],
    p1: s.p1 ? [s.p1[0], s.p1[1] - hillY(s.p1[2]), s.p1[2]] : undefined,
  });
  root.add(sparks([...lights.map(rel), ...moving], c.air, c.time, HILL_GLSL));
  root.add(
    rings(
      [
        { r: 700, y0: 30, h: 190, style: "city", seed: 7, col: lin("#2c2a40"), haze: 0.3, acc: lin("#ffc890") },
        {
          r: 800,
          y0: 20,
          h: 150,
          style: "city",
          seed: 13,
          col: lin("#3a3654"),
          haze: 0.5,
          acc: mul(lin("#ffc890"), 0.8),
        },
        { r: 880, y0: -20, h: 170, style: "ridge", seed: 4, col: lin("#46426a"), haze: 0.7, acc: lin("#46426a") },
      ],
      c.air,
      c.time,
      sunDir,
    ),
  );

  // the train's run (s along the line from its west end): cruise in, brake to the platform, stand, pull out
  const V = 19,
    ACC = 1.05,
    DWELL = 9,
    PERIOD = 110;
  const tBrake = V / ACC,
    dBrake = (V * V) / (2 * ACC);
  const stopX = (STATION.x0 + STATION.x1) / 2,
    startX = EL.x0 - TL;
  const tIn = (stopX - dBrake - startX) / V;
  const xAt = (t: number): number => {
    let u = t % PERIOD;
    if (u < tIn) return startX + V * u;
    u -= tIn;
    if (u < tBrake) return stopX - dBrake + V * u - 0.5 * ACC * u * u;
    u -= tBrake;
    if (u < DWELL) return stopX;
    u -= DWELL;
    if (u < tBrake) return stopX + 0.5 * ACC * u * u;
    u -= tBrake;
    return stopX + dBrake + V * u;
  };
  const update = (t: number) => {
    const x = xAt(t + 38);
    train.position.set(x, EL_Y + 0.2, EL.z - 3.5);
    train.visible = Math.abs(x) < EL.x1 + 40;
  };
  update(0);
  return { root, update };
}
