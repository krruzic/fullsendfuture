// The test arena: a greybox with everything the driving and weapons need, to tune feel before the real arenas.
//   south   the launch kicker, aimed north over the trench (a 12 m deep gap with two escape ramps)
//   north   the high deck (14 m): only reachable by flying from the kicker with the wings (the repair spot)
//   west    tabletop jumps in three sizes (up ramp, deck, down ramp)
//   east    a quarter-pipe along the wall, speed humps, an ice sheet
//   centre  south: a two-level deck on pillars with ramps at both ends (drive under it too)
//   corners sniping towers with their own ramps; cover walls scattered between
import { Surface } from "../collide.ts";
import { boostPad, type ArenaDef, type Prim } from "../arena.ts";

const WALL = "#aab0bf";
const FLOOR = "#a9adb6";
const RAMP = "#d7b25a";
const DECK = "#8fb6dc";
const HIGH = "#d4785e";
const ICE = "#cfeaf6";

const prims: Prim[] = [
  // floor, with the trench cut out (x -45..45, z 10..60)
  { t: "box", p: [0, -1, -60], s: [260, 2, 140], col: FLOOR },
  { t: "box", p: [0, -1, 95], s: [260, 2, 70], col: FLOOR },
  { t: "box", p: [-87.5, -1, 35], s: [85, 2, 50], col: FLOOR },
  { t: "box", p: [87.5, -1, 35], s: [85, 2, 50], col: FLOOR },
  { t: "box", p: [0, -13, 35], s: [90, 2, 50], col: "#8d9098" },
  { t: "box", p: [0, -7, 9], s: [90, 14, 2], col: WALL },
  { t: "box", p: [0, -7, 61], s: [90, 14, 2], col: WALL },
  { t: "box", p: [-46, -7, 35], s: [2, 14, 54], col: WALL },
  { t: "box", p: [46, -7, 35], s: [2, 14, 54], col: WALL },
  // trench escape ramps
  { t: "ramp", p: [-38, -12, 35], w: 12, d: 50, h: 12, col: RAMP },
  { t: "ramp", p: [38, -12, 35], w: 12, d: 50, h: 12, yaw: 180, col: RAMP },
  // perimeter
  { t: "box", p: [0, 8, 132], s: [268, 20, 4], col: WALL },
  { t: "box", p: [0, 8, -132], s: [268, 20, 4], col: WALL },
  { t: "box", p: [132, 8, 0], s: [4, 20, 260], col: WALL },
  { t: "box", p: [-132, 8, 0], s: [4, 20, 260], col: WALL },
  // the launch kicker, aimed north over the trench
  { t: "ramp", p: [0, 0, -22], w: 16, d: 24, h: 7, shape: "kicker", col: RAMP },
  boostPad(-80, -10, 0, 12, 12),
  boostPad(100, -40, 90, 14, 12),
  // high deck (14 m): wings only
  { t: "box", p: [0, 7, 105], s: [56, 14, 40], col: HIGH },
  // west tabletops: small, medium, large (up, deck, down)
  { t: "ramp", p: [-100, 0, -95], w: 14, d: 8, h: 1.5, top: 6, col: RAMP },
  { t: "ramp", p: [-100, 0, -81], w: 14, d: 8, h: 1.5, yaw: 180, col: RAMP },
  { t: "ramp", p: [-100, 0, -50], w: 14, d: 12, h: 3, top: 8, col: RAMP },
  { t: "ramp", p: [-100, 0, -30], w: 14, d: 12, h: 3, yaw: 180, col: RAMP },
  { t: "ramp", p: [-100, 0, 8], w: 16, d: 16, h: 5, shape: "kicker", top: 10, col: RAMP },
  { t: "ramp", p: [-100, 0, 34], w: 16, d: 16, h: 5, yaw: 180, col: RAMP },
  // east: quarter-pipe on the wall, humps, ice
  { t: "ramp", p: [124, 0, -40], w: 70, d: 12, h: 11, shape: "qpipe", yaw: 90, col: RAMP },
  { t: "ramp", p: [95, 0, 20], w: 14, d: 9, h: 1.1, shape: "hump", col: RAMP },
  { t: "ramp", p: [95, 0, 34], w: 14, d: 9, h: 1.1, shape: "hump", col: RAMP },
  { t: "ramp", p: [95, 0, 48], w: 14, d: 9, h: 1.1, shape: "hump", col: RAMP },
  { t: "box", p: [70, 0.05, -95], s: [44, 0.1, 40], surf: Surface.Ice, col: ICE },
  // two-level deck (top 7 m) on pillars, ramps at both ends
  { t: "box", p: [0, 6.5, -95], s: [70, 1, 26], col: DECK },
  { t: "cyl", p: [-30, 0, -105], r: 1.2, h: 6, col: WALL },
  { t: "cyl", p: [30, 0, -105], r: 1.2, h: 6, col: WALL },
  { t: "cyl", p: [-30, 0, -85], r: 1.2, h: 6, col: WALL },
  { t: "cyl", p: [30, 0, -85], r: 1.2, h: 6, col: WALL },
  { t: "ramp", p: [-46, 0, -95], w: 14, d: 22, h: 7, yaw: 90, col: RAMP },
  { t: "ramp", p: [46, 0, -95], w: 14, d: 22, h: 7, yaw: -90, col: RAMP },
  // sniping towers (5 m) with ramps
  { t: "box", p: [-112, 2.5, 112], s: [16, 5, 16], col: DECK },
  { t: "ramp", p: [-112, 0, 97], w: 10, d: 14, h: 5, yaw: 0, col: RAMP },
  { t: "box", p: [112, 2.5, 112], s: [16, 5, 16], col: DECK },
  { t: "ramp", p: [112, 0, 97], w: 10, d: 14, h: 5, yaw: 0, col: RAMP },
  { t: "box", p: [-112, 2.5, -118], s: [16, 5, 12], col: DECK },
  { t: "ramp", p: [-97, 0, -118], w: 10, d: 14, h: 5, yaw: -90, col: RAMP },
  // cover walls
  { t: "box", p: [-50, 2, -30], s: [22, 4, 2], yaw: 25, col: WALL },
  { t: "box", p: [50, 2, -30], s: [22, 4, 2], yaw: -25, col: WALL },
  { t: "box", p: [-60, 2, 85], s: [2, 4, 24], col: WALL },
  { t: "box", p: [60, 2, 85], s: [2, 4, 24], col: WALL },
  { t: "box", p: [-62, 2, -62], s: [22, 4, 2], col: WALL },
  { t: "box", p: [62, 2, -62], s: [22, 4, 2], col: WALL },
  { t: "cyl", p: [-30, 0, -40], r: 2.5, h: 6, col: WALL },
  { t: "cyl", p: [30, 0, -40], r: 2.5, h: 6, col: WALL },
];

export const TEST_ARENA: ArenaDef = {
  name: "test",
  size: 264,
  boards: { y: 18, hx: 131, hz: 131, h: 7 },
  prims,
  spawns: [
    { p: [0, 1.2, -50], yaw: 0 },
    { p: [-70, 1.2, -60], yaw: 30 },
    { p: [70, 1.2, -60], yaw: -30 },
    { p: [-80, 1.2, 80], yaw: 150 },
    { p: [80, 1.2, 80], yaw: -150 },
    { p: [0, 1.2, 80], yaw: 180 },
    { p: [-110, 1.2, 0], yaw: 90 },
    { p: [110, 1.2, -5], yaw: -90 },
  ],
  weapons: [
    { p: [-60, 1.2, -45], kind: "gatling" },
    { p: [60, 1.2, -45], kind: "grenade" },
    { p: [0, 8.2, -95], kind: "missile" },
    { p: [20, 1.2, -95], kind: "sonic" },
    { p: [0, -10.8, 35], kind: "mine" },
    { p: [-112, 6.2, 112], kind: "plasma" },
    { p: [112, 6.2, 112], kind: "rocket" },
    { p: [-100, 6.2, 21], kind: "ram" },
  ],
  powerSpots: [
    [0, 15.2, 108],
    [100, 1.2, 0],
    [-100, 1.2, 75],
    [-112, 6.2, -118],
    [-40, 1.2, 100],
    [40, 1.2, 100],
    [20, 1.2, -72],
  ],
  powers: ["repair", "shield", "invis"],
};
