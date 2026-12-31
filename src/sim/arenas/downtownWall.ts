// Downtown's perimeter as a street wall of real buildings (drawn only: the collision is the plain wall behind, its
// face at |x| = 70, |z| = 130). Each building has its own width, height in whole storeys, brick and type; the arena's
// shader fills its face with one regular grid of openings (arenaView.ts facade(), textures.json skins `kind`):
//   tenement   sash windows on every storey over a rusticated stone base, a bracketed cornice, some a fire escape
//   warehouse  wide steel windows, loading doors at the ground, a plain parapet with a raised middle
//   gable      no windows: a painted sign (src/view/downtownDress.ts)
// Party walls stand where the ground steps (the terraces' ends), so every ground storey is level.
import * as dm from "../dmath.ts";
import { Mat, type Prim } from "../arena.ts";

type Side = "e" | "w" | "n" | "s";
type Kind = "tenement" | "warehouse" | "gable";
export interface WallBuilding {
  side: Side;
  /** Extent along the wall (z on e / w, x on n / s). */
  a: number;
  b: number;
  kind: Kind;
  /** Storeys of 4 m, counted from the bottom street. */
  n: number;
  /** Parapet over the last storey (m). */
  top: number;
  tint: string;
  /** The ground at its foot (m). */
  ground: number;
  escape?: boolean;
  /** Gables: the painted sign. */
  sign?: [string, string];
  tank?: boolean;
  /** The bay its street door stands in, from `a` (the middle one unless something stands in front of it). */
  door?: number;
  /** No openings: only a strip of it shows over a tower's roof, which would cut its windows. */
  blank?: boolean;
  /** Warehouses: no loading doors at the ground (a stair bulkhead stands against it). */
  shut?: boolean;
}

const RED = "#b85a48",
  OX = "#a04c44",
  BUFF = "#c8a878",
  GREY = "#a8a8b4",
  CREAM = "#d8ccb8",
  UMBER = "#a07c64",
  PLUM = "#94707c",
  SLATE = "#8494a4";

type Row = [
  number,
  Kind,
  number,
  string,
  Partial<Pick<WallBuilding, "escape" | "sign" | "tank" | "door" | "blank" | "shut">>?,
];
/** Runs of buildings from `a` on: width, type, storeys, brick. */
function run(side: Side, a: number, ground: (mid: number) => number, rows: Row[]): WallBuilding[] {
  return rows.map(([w, kind, n, tint, o], i) => {
    const b = { side, a, b: a + w, kind, n, tint, top: 1.1 + (i % 3) * 0.35, ground: ground(a + w / 2), ...o };
    a += w;
    return b;
  });
}
const sideGround = (z: number) => (z < -34 ? 8 : 16);
export const WALL_BUILDINGS: WallBuilding[] = [
  ...run("w", -130, sideGround, [
    [24, "tenement", 8, BUFF, { escape: true }],
    [20, "tenement", 7, OX],
    [28, "warehouse", 8, UMBER, { tank: true, door: 1, shut: true }],
    [24, "tenement", 7, GREY, { escape: true }],
    [28, "tenement", 8, RED, { escape: true, tank: true }],
    [16, "gable", 9, CREAM, { sign: ["NOVA COLA", "TASTE THE SUPERNOVA"] }],
    [32, "warehouse", 7, PLUM, { shut: true }],
    [24, "tenement", 8, CREAM, { escape: true }],
    // (the party wall stands at the tower's corner)
    [19, "tenement", 9, OX, { tank: true, door: 1 }],
    [45, "warehouse", 8, SLATE, { blank: true }],
  ]),
  ...run("e", -130, sideGround, [
    [28, "warehouse", 7, RED],
    [16, "gable", 9, BUFF, { sign: ["ZEPHYR OIL", "SMOOTH AS THE WIND"], tank: true }],
    [28, "tenement", 8, GREY, { escape: true, door: 1 }],
    [24, "tenement", 7, OX, { escape: true }],
    [32, "warehouse", 8, BUFF, { tank: true }],
    [24, "tenement", 7, RED, { escape: true, door: 1 }],
    [20, "tenement", 9, CREAM],
    [28, "tenement", 8, PLUM, { escape: true }],
    [15, "gable", 9, UMBER, { sign: ["GLIDEWAX", "SHINE AT ANY SPEED"], door: 0 }],
    [45, "warehouse", 8, GREY, { blank: true }],
  ]),
  ...run("s", -70, (x) => (Math.abs(x) < 43 ? 0 : 8), [
    [27, "tenement", 8, UMBER],
    [28, "tenement", 7, CREAM, { escape: true }],
    [30, "warehouse", 9, OX, { tank: true }],
    [28, "tenement", 8, GREY, { escape: true }],
    [27, "tenement", 7, BUFF],
  ]),
  ...run("n", -70, () => 16, [
    [27, "tenement", 8, OX, { blank: true }],
    [28, "warehouse", 9, BUFF, { tank: true }],
    [30, "tenement", 8, RED, { escape: true }],
    [28, "tenement", 9, GREY, { escape: true }],
    [27, "tenement", 8, UMBER, { blank: true }],
  ]),
];

/** How far the wall runs back, and the wall's own line. */
const FACE = { e: 70, w: 70, n: 130, s: 130 };
const DEPTH = { e: 10, w: 10, n: 7, s: 7 };
/** World place of a point u along a building's wall, d inward of the wall's line. */
export function wallAt(side: Side, u: number, d: number): [number, number] {
  const f = FACE[side] - d;
  return side === "e" ? [f, u] : side === "w" ? [-f, u] : side === "n" ? [u, f] : [u, -f];
}
export const wallTop = (q: WallBuilding) => q.n * 4 + q.top;
/** The street doors' lamps (baked light: battle.ts; the lenses: src/view/downtownDress.ts). None at the bottom street's
 * shop corners or behind the top terrace's towers. */
export const wallLamps = () =>
  WALL_BUILDINGS.filter((q) => (q.side === "e" || q.side === "w" ? q.b < 84 : Math.abs(q.a + q.b) < 80)).map((q) => ({
    q,
    u: wallDoor(q),
    y: q.ground + 3.1,
  }));
/** The door of a building: where along the wall, and the lamp's place over it. */
export const wallDoor = (q: WallBuilding) => {
  const w = q.b - q.a,
    bays = Math.max(1, Math.round(w / 4));
  return q.a + (w / bays) * ((q.door ?? Math.floor(bays / 2)) + 0.5);
};

export function downtownWall(): Prim[] {
  const out: Prim[] = [];
  const add = (
    q: WallBuilding,
    u: number,
    y: number,
    d: number,
    w: number,
    h: number,
    t: number,
    look: { mat: Mat; skin?: string; tint?: string; topMat?: Mat },
  ) => {
    const [x, z] = wallAt(q.side, u, d);
    const along = q.side === "n" || q.side === "s";
    out.push({ t: "box", p: [x, y, z], s: along ? [w, h, t] : [t, h, w], deco: true, ...look });
  };
  WALL_BUILDINGS.forEach((q, i) => {
    const w = q.b - q.a,
      mid = (q.a + q.b) / 2,
      H = wallTop(q),
      T = DEPTH[q.side];
    // every other front stands back a hand's breadth: the party walls show as an edge
    const back = q.ground > 0 && i % 2 ? 0.18 : 0;
    const g = q.ground;
    const face = -back;
    add(q, mid, H / 2, face - (T - back) / 2, w, H, T - back, {
      mat: Mat.Brick,
      topMat: Mat.Deck,
      skin: q.blank ? "gable" : q.shut ? "warehouse shut" : q.kind,
      tint: q.tint,
    });
    const trim = (u: number, y: number, ww: number, h: number, o: number, skin = "cornice") =>
      add(q, u, y, face + o / 2 - 0.02, ww, h, o + 0.04, { mat: Mat.Trim, skin });
    const eave = q.n * 4;
    const bays = Math.max(1, Math.round(w / 4)),
      bay = w / bays;
    if (q.kind === "tenement") {
      trim(mid, eave + 0.1, w, 0.5, 0.22);
      trim(mid, eave + 0.52, w + 0.1, 0.34, 0.55);
      for (let k = 0; k <= bays; k++)
        trim(Math.min(q.b - 0.2, Math.max(q.a + 0.2, q.a + k * bay)), eave - 0.1, 0.3, 0.75, 0.42);
    } else trim(mid, eave + 0.1, w, 0.4, 0.2);
    // the coping, and a raised middle on some
    const cope = (u: number, y: number, ww: number) =>
      add(q, u, y + 0.1, face - 0.3, ww, 0.2, 0.8, { mat: Mat.Trim, skin: "coping" });
    cope(mid, H, w);
    if (q.kind === "warehouse" || i % 3 === 0) {
      const mw = bay * (bays % 2 ? 3 : 4);
      add(q, mid, H + 0.75, face - 0.3, mw, 1.5, 0.6, { mat: Mat.Brick, skin: "gable", tint: q.tint });
      cope(mid, H + 1.5, mw + 0.2);
    }
    // the downpipe at the party wall, from its hopper to the ground
    add(q, q.a + 0.28, (g + eave) / 2, face + 0.09, 0.14, eave - g, 0.14, { mat: Mat.Rail });
    add(q, q.a + 0.28, eave - 0.4, face + 0.14, 0.36, 0.4, 0.28, { mat: Mat.Rail });
    // the street door (hidden behind the shop blocks on the bottom of the side walls' north end)
    if (q.kind !== "warehouse" && !q.blank) {
      const u = wallDoor(q);
      add(q, u, g + 1.15, face + 0.03, 1.2, 2.3, 0.06, { mat: Mat.Rail, skin: "door" });
      trim(u, g + 2.5, 1.7, 0.3, 0.12);
      for (const s of [-1, 1]) trim(u + s * 0.72, g + 1.2, 0.24, 2.4, 0.1);
    }
    // a fire escape: a landing at every storey over the first, a stair between each pair, off the play space's floor
    if (q.escape) {
      const u = q.a + bay * (bays > 5 ? 2 : 1),
        out0 = face + 0.5;
      const f0 = g / 4 + 2;
      for (let f = f0; f < q.n; f++) {
        const y = f * 4 + 0.7;
        const iron = { mat: Mat.Rail, skin: "railing" };
        add(q, u, y, out0, 4.6, 0.08, 0.9, iron);
        for (const h of [0.5, 0.95]) add(q, u, y + h, out0 + 0.43, 4.6, 0.05, 0.05, iron);
        for (const s of [-1, 1]) {
          add(q, u + s * 2.27, y + 0.95, out0, 0.05, 0.05, 0.9, iron);
          add(q, u + s * 2.27, y + 0.48, out0 + 0.43, 0.05, 0.95, 0.05, iron);
        }
        add(q, u, y + 0.48, out0 + 0.43, 0.05, 0.95, 0.05, iron);
        if (f + 1 < q.n) {
          const run0 = 3.0,
            s = f % 2 ? 1 : -1;
          const L = dm.hypot(run0, 4);
          const [x, z] = wallAt(q.side, u, out0 + 0.1);
          const a = (dm.atan2(run0, 4) * 180) / Math.PI;
          const along = q.side === "n" || q.side === "s";
          for (const o of [-0.22, 0.22])
            out.push({
              t: "box",
              p: along ? [x, y + 2, z + o] : [x + o, y + 2, z],
              s: [0.06, L, 0.06],
              tilt: along ? [0, s * a] : [s * a, 0],
              mat: Mat.Rail,
              skin: "railing",
              deco: true,
            });
        }
      }
    }
    // air conditioners on a few sills (the shader's windows: two to a bay, at its quarters)
    if (q.kind === "tenement" && !q.blank)
      for (let k = 0; k < 4; k++) {
        const b0 = (i * 3 + k * 5 + 3) % bays,
          f = g / 4 + 2 + ((i + k * 2) % Math.max(1, q.n - g / 4 - 2));
        if (f >= q.n || (q.escape && b0 < 4)) continue;
        add(q, q.a + bay * (b0 + (k % 2 ? 0.75 : 0.25)), f * 4 + 1.2, face + 0.2, 0.72, 0.46, 0.4, {
          mat: Mat.Rail,
        });
      }
  });
  // the corner blocks behind the ends
  for (const sx of [-1, 1])
    for (const sz of [-1, 1])
      out.push({
        t: "box",
        p: [sx * 75, 14.5, sz * 133.5],
        s: [10, 29, 7],
        mat: Mat.Brick,
        topMat: Mat.Deck,
        skin: "gable",
        tint: UMBER,
        deco: true,
      });
  return out;
}
