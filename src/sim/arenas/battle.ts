// The battle arenas (docs/arenas.md has the design notes and flow sketches): Rush 2049's eight battle arenas,
// redesigned for wings and 2-4 players from the modular kit (kit.ts) and themed set pieces (props.ts). Each has 8
// spawns, all 8 weapons and the three power-ups on spots (the repair somewhere hard, often by air).
import { STATUE, TREE } from "./models/downtown.ts";
import * as dm from "../dmath.ts";
import { Mat, boostPad, type ArenaDef, type Prim } from "../arena.ts";
import type { WeaponKind } from "../tuning.ts";
import { snowPine, TUNDRA_BULKHEADS, tundraFittings, tundraIcicles, tundraStation } from "./tundraDeco.ts";
import { lakeShore, tundraYard } from "./tundraYard.ts";
import { Surface } from "../collide.ts";
import {
  column,
  deck,
  deco,
  named,
  solidCopy,
  floor,
  floorHole,
  rectProf,
  perimRect,
  pool,
  floorDisc,
  inward,
  boostRamp,
  kicker,
  padFrame,
  perimRing,
  railing,
  ramp,
  ngon,
  rect,
  sq,
  turn,
  xf,
  type P2,
  type P3,
  skinned,
} from "./kit.ts";
import {
  CONTAINER_TINTS,
  fallenDrum,
  ruinedColumn,
  container,
  billboardTower,
  building,
  containerStack,
  coolingTower,
  crashedCar,
  planter,
  towerCrane,
  rolledCar,
  wreckH,
  dome,
  fountain,
  iceSpires,
  pine,
  crates,
  jersey,
  jet,
  lampPost,
  pipe,
  plinth,
  rng,
  scaffold,
  statue,
  tank,
  tankerTruck,
  truss,
  tyreStack,
  tyreWall,
} from "./props.ts";
import { hirise } from "./hirise.ts";
import { SEDAN } from "./models/hirise.ts";
import { dungeonDress } from "./dungeonDress.ts";
import { arch, block, bridgeHead } from "./dungeonStone.ts";
import { canopyColumn, lampFittings, pumpIsland, roofTank, soffitLights, tanker, wreck } from "./roadkillDress.ts";

const RAD = Math.PI / 180;
/** Polar (r, angle in degrees from +z toward +x) to (x, z). */
const pol = (r: number, a: number): P2 => [dm.sin(a * RAD) * r, dm.cos(a * RAD) * r];
const at = (r: number, a: number, y: number): P3 => {
  const [x, z] = pol(r, a);
  return [x, y, z];
};
type Spot = { p: P3; kind: WeaponKind };
type Light = NonNullable<ArenaDef["lights"]>[number];
/** A street lamp (geometry) and its baked light; `pole` false: a wall-mounted post with no collision. */
function lamp(
  prims: Prim[],
  lights: Light[],
  x: number,
  y: number,
  z: number,
  yaw: number,
  h = 8,
  color = "#ffb070",
  power = 9000,
  pole = true,
) {
  const post = xf(lampPost(h, 1.8), x, y, z, yaw);
  prims.push(...(pole ? post : post.map((p) => ({ ...p, deco: true }))));
  const [ax, az] = pol(1.8, yaw);
  lights.push({ p: [x + ax, y + h - 0.6, z + az], color, power, r: 0.4 });
}
const pad = (x: number, z: number, yaw: number, w = 10, len = 12, y = 0, cap = 0): Prim[] => [
  boostPad(x, z, yaw, w, len, y, cap),
  ...padFrame(x, z, yaw, w, len, y + 0.06),
];

/**
 * A deflector filling an inside corner at (x, z): a prism whose 45 degree face (legs `leg` m along the walls, toward
 * local +x and +z once turned by yaw) steers a car off the corner instead of stopping it.
 */
const deflector = (x: number, z: number, yaw: number, leg = 8, y = 0, h = 1.6, mat = Mat.Trim): Prim => ({
  t: "poly",
  p: [x, y, z],
  pts: [turn(0, 0, yaw), turn(leg, 0, yaw), turn(0, leg, yaw)],
  h,
  // a steep sloped top (70 deg): a car dropping onto it slides off rather than sitting on a ledge
  inset: h * 0.37,
  skin: "deflector",
  mat,
});

// 1. STADIUM: a floodlit stunt bowl. A loop of kickers round the outer track, four grandstand sniping decks against
// the wall (open bays under them), a concrete bunker in the infield with a roof you drive onto, and the scoreboard
// HOOP standing north of it: the roof kicker and the north ramp both fire you through it. Repair on the hoop's crown.
const STADIUM_ACCENT = "#ffd21e";
const STADIUM_PAD = 30;
function stadium(): ArenaDef {
  const R = 110;
  const prims: Prim[] = [floorDisc(R), ...perimRing(R, 10, 32, { cove: 1.4, ribs: 30 })];
  // outer track kickers, all counter-clockwise (a loop of jumps)
  // (aimed 12 deg in from the tangent: a flat-out launch along the tangent flew into the perimeter wall. No boost
  // pads in the run-ups and the big ones 2.4 m, not 2.8: off a pad at 39 m/s the flight was 87 m, into the side of
  // the next deck's ramp when lined up and into the wall 6 m up when on the tangent; at 32-34 m/s it is 60-65 m and
  // comes down on the track)
  [22.5, 67.5, 112.5, 157.5, 202.5, 247.5, 292.5, 337.5].forEach((a, i) => {
    const [x, z] = pol(80, a);
    const yaw = a + 90 + 12;
    prims.push(...kicker(x, z, yaw, i % 2 === 0 ? 2.4 : 2, 13, 11));
    // a capped arrow strip before each big kicker: it pushes up to 33 m/s (the speed a lap arrives at) and no
    // further, so a car from a crawl makes the same 60 m flight and a flat-out one gains nothing
    if (i % 2 === 0)
      prims.push(...pad(x - dm.sin(yaw * RAD) * 15, z - dm.cos(yaw * RAD) * 15, yaw, 9, 12, 0, STADIUM_PAD));
  });
  // four grandstand decks against the wall (6 m), ramps up from the track (counter-clockwise), a lip in the middle
  // of the inner rail for a glide to the hoop; the bays under them are cover
  // (back edge on the wall: a lane behind the back legs snagged cars sliding along the wall)
  for (const a of [0, 90, 180, 270]) {
    const [x, z] = pol(101.5, a);
    const local: Prim[] = [
      ...deck(0, 0, 26, 17, 6, {
        rails: [["n", 0, 0.3] as ["n", number, number], ["n", 0.7, 1] as ["n", number, number], "s"],
        // legs only at the corners: the bay's mouth is open
        span: 24,
        against: ["s", "e"],
      }),
      ...ramp(23, -3.5, -90, 10, 20, 6, { rails: true }),
      ...plinth(3).map((p) => xf([p], 0, 6, 3)[0]),
    ];
    prims.push(...xf(local, x, 0, z, a + 180));
  }
  // infield ring at r 62: jersey runs and a tyre wall round each cardinal point, wide entries on the diagonals
  for (const c of [0, 90, 180, 270]) {
    const [x, z] = pol(62, c);
    // (none east / west: down the bunker's ramps you met them head-on 23 m on; the ring is open there)
    if (c === 0 || c === 180) prims.push(...xf(tyreWall(16, 3), x, 0, z, c));
    for (const [a0, a1] of [
      [c - 36, c - 6.5],
      [c + 6.5, c + 36],
    ]) {
      const path: P3[] = [];
      for (let k = 0; k <= 5; k++) path.push(at(62, a0 + ((a1 - a0) * k) / 5, 0));
      prims.push(...jersey(path, 1.1));
    }
  }
  // the bunker: an octagon of thick walls (doors north and south), roof deck at 5 m, ramps up east and west
  const BR = 13,
    BH = 5;
  for (let i = 0; i < 8; i++) {
    const a = i * 45;
    if (a === 0 || a === 180) continue;
    const [x, z] = pol(BR, a);
    prims.push({ t: "box", p: [x, (BH - 0.6) / 2, z], s: [11.2, BH - 0.6, 1.6], yaw: a, mat: Mat.Wall });
    prims.push(
      ...xf([{ t: "poly", p: [0, 0, 0], pts: rect(11.4, 2.3), h: 0.5, bevel: 0.2, mat: Mat.Trim }], x, 0, z, a),
    );
  }
  prims.push({ t: "poly", p: [0, BH - 0.6, 0], pts: octo(BR + 1.2), h: 0.6, mat: Mat.Struct, topMat: Mat.Deck });
  prims.push({ t: "poly", p: [0, BH - 0.62, 0], pts: octo(BR + 1.5), h: 0.3, bevel: 0.1, mat: Mat.Trim, deco: true });
  const AP = BR + 1.2;
  prims.push(
    ...ramp(-AP - 12, 0, 90, 10, 24, BH, { rails: true }),
    ...ramp(AP + 12, 0, -90, 10, 24, BH, { rails: true }),
  );
  // roof kicker aimed north through the hoop
  prims.push(...kicker(0, 6, 0, 2.2, 9, 9, BH));
  // the scoreboard hoop (plane facing z) at z 40: ring 6.5..8.6, centre 10 m (low enough to fly through off the north
  // kicker at 14 m/s), on a cradle; a crown deck on top
  const HZ = 40,
    HY = 10,
    RI = 6.5,
    RO = 8.6;
  prims.push({
    t: "lathe",
    p: [0, HY, HZ],
    prof: [
      [RI, -0.9],
      [RO, -0.9],
      [RO, 0.9],
      [RI, 0.9],
      [RI, -0.9],
    ],
    seg: 32,
    tilt: [90, 0],
    mat: Mat.Prop,
    tint: "#4a5058",
  });
  // screens on both faces (glowing ring bands)
  for (const s of [-1, 1])
    prims.push({
      t: "lathe",
      p: [0, HY, HZ + s * 0.92],
      prof:
        s > 0
          ? [
              [RO - 0.4, 0],
              [RI + 0.5, 0],
            ]
          : [
              [RI + 0.5, 0],
              [RO - 0.4, 0],
            ],
      seg: 32,
      tilt: [90, 0],
      mat: Mat.Glow,
      deco: true,
    });
  prims.push({ t: "poly", p: [0, 0, HZ], pts: rect(13, 3.2), h: 1.8, bevel: 0.4, mat: Mat.Struct, topMat: Mat.Struct });
  for (const sx of [-1, 1])
    prims.push({ t: "box", p: [sx * 6.3, 2.9, HZ], s: [1.4, 2.6, 1.6], tilt: [0, sx * 12], mat: Mat.Struct });
  prims.push({ t: "box", p: [0, HY + RO + 0.2, HZ], s: [6, 0.6, 4], mat: Mat.Struct, topMat: Mat.Deck });
  prims.push(...plinth(1.6).map((p) => xf([p], 0, HY + RO + 0.5, HZ)[0]));
  // the north kicker: launches south through the hoop, and is the landing slope for cars coming north through it
  prims.push(...kicker(0, 68, 180, 5, 20, 14));
  // wreck piles and tyre stacks in the infield quarters
  for (const [a, d] of [
    [60, 34],
    [130, 38],
    [230, 36],
    [300, 34],
  ]) {
    const [x, z] = pol(d, a);
    // (burnt-out shells, tools/props.ts: one on its wheels, the other on its roof across it)
    const kind = (a / 10) % 2;
    prims.push(...xf(crashedCar(kind), x, 0, z, a + 20));
    prims.push(...xf(crashedCar(kind + 1, 180), x + 0.3, wreckH(kind) - 0.02, z + 0.2, a - 10));
    const [tx, tz] = pol(d + 6, a + 4);
    prims.push(...xf(tyreStack(4, 1.1), tx, 0, tz));
  }
  // floodlit truss gantries over the track between the decks (deco, high)
  for (const a of [45, 135, 225, 315]) {
    const p0 = at(109, a - 12, 15),
      p1 = at(109, a + 12, 15);
    prims.push(...truss(p0, p1, 1.4, 1.2));
  }
  // boost ramps onto the bunker's roof, over its shoulders beside the roof kicker: north to south on the west side
  // (comes off the roof toward the ram), south to north on the east (docs/arenas.md 'Boost pads and boost ramps')
  prims.push(...boostRamp(-12, 24, 180, { tint: STADIUM_ACCENT }), ...boostRamp(12, -24, 0, { tint: STADIUM_ACCENT }));
  const spawns = [0, 45, 90, 135, 180, 225, 270, 315].map((a) => {
    const [x, z] = pol(70, a + 22.5);
    return { p: [x, 1.2, z] as P3, yaw: a + 22.5 + 90 };
  });
  const weapons: Spot[] = [
    { p: at(99, 0, 7.2), kind: "missile" },
    { p: at(99, 180, 7.2), kind: "rocket" },
    { p: [0, 1.2, 0], kind: "sonic" },
    { p: [46, 1.2, 0], kind: "plasma" },
    { p: at(80, 315, 1.2), kind: "gatling" },
    { p: at(80, 135, 1.2), kind: "grenade" },
    { p: at(62, 45, 1.2), kind: "mine" },
    { p: at(40, 200, 1.2), kind: "ram" },
  ];
  return {
    name: "stadium",
    size: R * 2 + 8,
    prims,
    boards: { y: 10, r: R + 3, h: 7 },
    spawns,
    weapons,
    powerSpots: [[0, HY + RO + 1.7, HZ], at(99, 90, 7.2), at(99, 270, 7.2), [-46, 1.2, 0], at(70, 225, 1.2)],
    powers: ["repair", "shield", "invis"],
  };
}

// 3. TUNDRA: a covered winter-games hall. A frozen river (3 m deep ice) splits it east-west, crossed by two
// bridges, with escape ramps on alternating banks and a turning basin at each end. THE SKI JUMP: a long ramp up the south wall to a 12 m tower, the
// in-run down to a take-off lip at the river, and a landing hill on the far bank that is itself a launch back the
// other way. A quarter-pipe on the east wall throws flyers up to the ice shelf on the north wall (repair). Two
// frozen lakes ringed by ice spires and pines, a research station (domes, mast) in the north-west.
function tundra(): ArenaDef {
  const HX = 120,
    HZ = 80;
  const W = HX * 2 + 8;
  // the river (z -10..10) widens to a snow turning basin (z -20..20) at each end, past the last escape ramp: a car
  // on the ice always has room (and grip) to come round
  const RB = 90,
    BZ = 20;
  const prims: Prim[] = [
    floor(RB * 2, HZ + 4 - 10, 0, (10 + HZ + 4) / 2),
    floor(RB * 2, HZ + 4 - 10, 0, -(10 + HZ + 4) / 2),
    ...[-1, 1].flatMap((sx) => [
      floor(W / 2 - RB, HZ + 4 - BZ, (sx * (W / 2 + RB)) / 2, (BZ + HZ + 4) / 2),
      floor(W / 2 - RB, HZ + 4 - BZ, (sx * (W / 2 + RB)) / 2, -(BZ + HZ + 4) / 2),
    ]),
    // ice down the middle, packed snow drifts along the banks (grip to steer off a bank or round an escape ramp)
    { t: "box", p: [0, -4, 0], s: [RB * 2, 2, 12], surf: Surface.Ice, mat: Mat.Ice },
    { t: "box", p: [0, -4, 8.5], s: [RB * 2, 2, 5], mat: Mat.Floor },
    { t: "box", p: [0, -4, -8.5], s: [RB * 2, 2, 5], mat: Mat.Floor },
    ...[-1, 1].map((sx): Prim => ({
      t: "box",
      p: [(sx * (W / 2 + RB)) / 2, -4, 0],
      s: [W / 2 - RB, 2, BZ * 2 + 2],
      // packed snow, not ice: grip to come round on
      mat: Mat.Floor,
    })),
    ...perimRect(HX, HZ, 10, { ribs: 15 }),
  ];
  // river banks (down to the ice) with a coping, escape ramps on alternating banks
  for (const sz of [-1, 1]) {
    prims.push({ t: "box", p: [0, -1.5, sz * 11], s: [RB * 2, 3, 2], mat: Mat.Trim });
    for (const sx of [-1, 1])
      prims.push(
        { t: "box", p: [(sx * (W / 2 + RB)) / 2, -1.5, sz * (BZ + 1)], s: [W / 2 - RB, 3, 2], mat: Mat.Trim },
        // under the floor slab only (the slab's end face is the bank's upper part: flush faces z-fought)
        { t: "box", p: [sx * (RB - 1), -2.5, sz * (10 + BZ) * 0.5], s: [2, 1, BZ - 10], mat: Mat.Trim },
      );
    // the basin's end walls under the perimeter wall (it starts above the bank), deflectors in its corners
    prims.push(
      { t: "box", p: [sz * (HX + 2), -1, 0], s: [4, 4.4, BZ * 2 + 2], mat: Mat.Trim },
      deflector(sz * HX, BZ, sz > 0 ? 180 : 90, 6, -3),
      deflector(sz * HX, -BZ, sz > 0 ? -90 : 0, 6, -3),
    );
    prims.push({
      t: "sweep",
      path: [
        [-HX, 0, sz * BZ],
        [-RB, 0, sz * BZ],
        [-RB, 0, sz * 10],
        [RB, 0, sz * 10],
        [RB, 0, sz * BZ],
        [HX, 0, sz * BZ],
      ],
      prof: rectProf(0.7, -0.05, 0.12, sz > 0 ? -0.25 : 0.25),
      shut: true,
      mat: Mat.Trim,
      deco: true,
    });
  }
  // escape ramps on alternating banks, short and steep so their feet stay out of the middle lane (a foot across the
  // centre line rolled cars driving down the river)
  [-78, -30, 30, 78].forEach((x, i) => {
    const sz = i % 2 ? -1 : 1;
    // at 45 degrees to the bank: going down one you meet the far bank at a glance, not head-on
    const yaw = sz > 0 ? 45 : 225;
    prims.push(...ramp(x - 3.54 * sz, sz * 6.46, yaw, 10, 10, 3, { y: -3, shape: "linear", topMat: Mat.Ice }));
  });
  // bridges at x -60 / 60 (flat at floor level, on legs at the banks: drive under them on the ice; they were solid
  // blocks, which cut the river into three dead-end pieces)
  for (const x of [-60, 60])
    prims.push(
      ...deck(x, 0, 14, 22, 3, { y: -3, slab: 0.6, rails: ["e", "w"], span: 20, legs: true, against: ["n", "s"] }),
    );
  // the ski jump: tower (12 m, solid: bots wedged among its legs), the access ramp along the south wall, the in-run, the take-off, the landing
  // (to the south wall, its access ramp as wide as the room beside it, and a deflector across the tower top's far
  // corner: up the in-run at speed you used to meet the rail head-on 14 m on; now you're turned onto the access ramp)
  prims.push(...deck(0, -70.5, 16, 19, 12, { legs: false }));
  prims.push(...ramp(34, -73.25, -90, 13.5, 52, 12, { rails: true }));
  // (low: a car cresting the access ramp at speed flies over it and off the open west lip)
  prims.push(deflector(-8, -80, 0, 12, 12, 0.8));
  prims.push(...ramp(0, -41.5, 180, 12, 39, 9, { base: 3, shape: "linear", rails: true }));
  prims.push({ t: "box", p: [0, 1.5, -19], s: [12, 3, 6], mat: Mat.Struct });
  prims.push(...kicker(0, -19, 0, 1.4, 6, 12, 3));
  // the take-off is a table: its front is a ramp down into the river (a landing slope for a short jump, and the
  // way up from the ice onto the in-run: river -> take-off -> tower -> access ramp is a loop)
  prims.push(...ramp(0, -9.25, 180, 24, 13.5, 7.4, { y: -3, shape: "linear", rails: true }));
  prims.push(...ramp(0, 37, 180, 16, 50, 5.5, { rails: true }));
  // a cutwater under the landing hill: rolling off the take-off and down the table you met the bank head-on 13 m
  // on, on ice; its two faces (41 degrees to that line; it stands against the hill's end) turn a car along the river instead. A beacon on its point.
  prims.push({
    t: "poly",
    p: [0, -3, 0],
    pts: [
      [-8, 12],
      [8, 12],
      [0, 2.8],
    ],
    // (steep sides to a narrow top above the bank, as the corner deflectors: a short jump slides off it)
    h: 4.6,
    inset: 1.7,
    // (glacier ice like the arch: it glows, so the one thing standing in the river shows from either end)
    mat: Mat.Ice,
    topMat: Mat.Ice,
  });
  prims.push(...plinth(2.5).map((p) => xf([p], 0, 12, -68)[0]));
  // judges' booth beside the take-off (cover, a landmark)
  prims.push(...deck(-16, -30, 8, 8, 6, { legs: false, rails: ["n", "e", "s", "w"] }));
  prims.push({ t: "poly", p: [-16, 6, -30], pts: rect(6, 6), h: 3.2, mat: Mat.Struct, deco: true });
  prims.push({ t: "box", p: [-16, 9.3, -30], s: [6.8, 0.2, 6.8], mat: Mat.Trim, deco: true });
  // the quarter-pipe on the east wall (north half) and the ice shelf on the north wall (repair)
  prims.push({
    t: "ramp",
    p: [113, 0, (BZ + HZ) / 2],
    w: HZ - BZ,
    d: 13,
    h: 10,
    shape: "qpipe",
    yaw: 90,
    mat: Mat.Struct,
    topMat: Mat.Ramp,
  });
  // the ice arch over the river east of the jump (repair, by wing)
  prims.push({ t: "box", p: [22, 6.4, 0], s: [9, 1.2, 30], mat: Mat.Ice, topMat: Mat.Ice });
  for (const sz of [-1, 1])
    prims.push({ t: "poly", p: [22, 0, sz * 14], pts: ngon(6, 3.2), h: 6, inset: 1, mat: Mat.Ice, topMat: Mat.Ice });
  // (the spires that stood on its north end are gone: off the boost ramp you run its length and drop off there)
  prims.push(...plinth(2.2).map((p) => xf([p], 22, 7, 0)[0]));
  // (no kicker at it: one launched cars into the deck's end at 20 m/s; flyers reach it off the ski jump)
  // boost ramps: onto the ice arch from the south bank (the repair, then off its north end), and over the river
  // north to south west of the jump
  prims.push(...boostRamp(22, -32, 0, { launch: 22, tint: "#ff5a3c" }));
  prims.push(...boostRamp(-38, 16, 180, { launch: 18, tint: "#ff5a3c" }));
  // frozen lakes with spires and pines
  for (const [x, z, seed] of [
    [-60, 45, 3],
    [60, -45, 9],
  ]) {
    // (an uneven shoreline: they read as rectangles from the tower and the air)
    prims.push({ t: "poly", p: [x, 0, z], pts: lakeShore(21, 13, seed), h: 0.08, surf: Surface.Ice, mat: Mat.Ice });
    // spire clusters (each spire collides as drawn); the small one clear of the access ramp
    for (const [sx, sz, n, r, h, sd] of [
      [x + (x < 0 ? -26 : 26), z, 6, 5, 7, seed],
      [x + (x < 0 ? 10 : -10), z + (z > 0 ? 10 : -10), 4, 3, 5, seed + 1],
    ])
      prims.push(...xf(iceSpires(n, r, h, sd), sx, 0, sz));
  }
  const R = rng(4);
  for (const [x, z] of [
    [-112, -10 - 20],
    [-110, -50],
    [-90, -72],
    [112, 14],
    [-25, 74],
    [34, 26],
    [-25, 22],
    [70, -22],
    [-70, -22],
    // (quality pass 2: a few more where the moon throws their shadows across open floor)
    // (these two stood at 15, 36 and 18, 52: under the drop off the ice arch's north end)
    [38, 40],
    [36, 58],
    [-54, -38],
    [-24, -58],
    [98, -72],
  ])
    prims.push(...xf(snowPine(7 + R() * 5, Math.round(x + z)), x, 0, z));
  // the research station (north-west): domes (insulated skin), container huts, a mast
  const skin = (ps: Prim[]) => ps.map((p) => (p.mat === Mat.Prop ? { ...p, mat: Mat.Canvas } : p));
  prims.push(...xf(skin(dome(6.5, 1.5, 24)), -102, 0, 60), ...xf(skin(dome(5, 1.2, 20)), -84, 0, 70));
  prims.push(...xf(container("#ffffff"), -100, 0, 44, 90), ...xf(container("#f0e4d8"), -100, 2.62, 44, 90));
  // dressing (deco: src/sim/arenas/tundraDeco.ts): the fittings that carry the lamps, icicles, the station's details
  prims.push(...tundraFittings(TUNDRA_BULKHEADS), ...tundraIcicles(), ...tundraStation());
  prims.push({ t: "cyl", p: [-88, 0, 52], r: 0.6, h: 22, seg: 8, mat: Mat.Rail });
  prims.push(...truss([-88, 22, 52], [-80, 22, 52], 0.8, 0.8));
  // red and white barrier runs on the south bank (cover for the bridges)
  for (const [x0, x1] of [
    [-88, -70],
    [-52, -44],
    [30, 50],
  ])
    for (let k = 0; k < 5; k++) {
      const a = x0 + ((x1 - x0) * k) / 5,
        b = x0 + ((x1 - x0) * (k + 1)) / 5 - 0.1;
      prims.push(
        ...jersey(
          [
            [a, 0, -16],
            [b, 0, -16],
          ],
          1,
          k % 2 ? "#ffffff" : "#ff5a48",
        ),
      );
    }
  // snow humps (low and long: a taller one rolled cars at 20 m/s)
  prims.push(
    ...ramp(-60, -55, 90, 12, 16, 0.8, { shape: "hump" }),
    ...ramp(60, 50, -90, 12, 16, 0.8, { shape: "hump" }),
  );
  // the yard (src/sim/arenas/tundraYard.ts): rig, pipeline, snowcats and sledges, tanks, drifts, cut ice, a mast
  prims.push(...tundraYard());
  // deflectors in the open corners
  prims.push(deflector(-HX, HZ, 90), deflector(-HX, -HZ, 0), deflector(HX, -HZ, -90));
  // cold lights under the banks so the river reads
  const lights: Light[] = [];
  for (let x = -105; x <= 105; x += 30)
    for (const sz of [-1, 1]) lights.push({ p: [x + sz * 7, -1.2, sz * 8.6], color: "#a8d8ff", power: 2500, r: 0.5 });
  return {
    name: "tundra",
    size: 250,
    prims,
    lights,
    boards: { y: 10, hx: HX + 1, hz: HZ + 1, h: 6 },
    spawns: [
      { p: [-100, 1.2, -40], yaw: 90 },
      { p: [100, 1.2, 30], yaw: -90 },
      { p: [-40, 1.2, -60], yaw: 0 },
      { p: [40, 1.2, 62], yaw: 180 },
      { p: [-100, 1.2, 25], yaw: 90 },
      { p: [100, 1.2, -55], yaw: -90 },
      { p: [-30, 1.2, 66], yaw: 180 },
      { p: [30, 1.2, -40], yaw: 0 },
    ],
    weapons: [
      { p: [0, 13.2, -68], kind: "missile" },
      { p: [0, 6.7, 15], kind: "rocket" },
      { p: [-93, 1.2, 60], kind: "sonic" },
      { p: [2, 1.2, 66], kind: "plasma" },
      { p: [-60, 1.2, 0], kind: "gatling" },
      { p: [-34, -1.8, 0], kind: "grenade" },
      { p: [60, 1.2, 0], kind: "mine" },
      { p: [60, 1.2, -45], kind: "ram" },
    ],
    powerSpots: [
      [22, 8.2, 0],
      [-100, -1.8, 0],
      [100, 1.2, 60],
      [-70, 1.2, -62],
      [100, -1.8, 0], // on the east basin's floor (on its lip a car down in the basin passed under it)
    ],
    powers: ["repair", "shield", "invis"],
  };
}

// 4. ATOMIC: a reactor plant at night. The middle is the open reactor shaft (fall in and you're gone), fenced at
// ground level; four bridge ramps climb over it to the APEX, a platform on the glowing core column (power-ups, like
// Rush). From the apex you glide out over the core in any direction to four pads on pylons (repair on one). Two
// cooling towers and two tank farms with coolant spills break up the outer ring; kickers aim at the pads.
/** Atomic's shaft dressing (deco: drawn and baked, nothing collides; cars are gone at killY -7): a steel liner on
 * the eight walls, ring beams with a lit strip under each, corner ribs, a grated service gallery, riser pipes, a caged
 * ladder and the braces that hold the core column. */
function atomicShaft(PIT: number): Prim[] {
  const out: Prim[] = [];
  const side = 2 * PIT * dm.tan(Math.PI / 8);
  const cv = dm.cos(Math.PI / 8);
  for (let i = 0; i < 8; i++) {
    const a = i * 45;
    const face = (r: number, y: number, w: number, h: number, d: number, mat: Mat, o: Partial<Prim> = {}): Prim =>
      ({ t: "box", p: at(r, a, y), s: [w, h, d], yaw: a, mat, deco: true, ...o }) as Prim;
    // liner plates from under the rim beam to the pool
    out.push(face(PIT - 0.08, -23.2, side, 41.6, 0.16, Mat.Brick));
    // ring beams every 8 m, a lit strip tucked under each (the shaft's own light, level by level)
    for (const y of [-6, -14, -22, -30, -38]) {
      out.push(face(PIT - 0.35, y, side - 0.3, 0.7, 0.7, Mat.Trim));
      out.push(face(PIT - 0.3, y - 0.45, side - 1.6, 0.14, 0.3, Mat.Glow));
    }
    // corner ribs
    const [cx, cz] = pol((PIT - 0.25) / cv, a + 22.5);
    out.push({ t: "box", p: [cx, -23, cz], s: [0.7, 42, 0.7], yaw: a + 22.5, mat: Mat.Rail, deco: true });
    // the service gallery at -14: grating on brackets, a handrail
    out.push(face(PIT - 1.15, -13.75, side - 0.9, 0.2, 1.7, Mat.Struct, { topMat: Mat.Deck }));
    for (const u of [-0.3, 0.3]) {
      const [bx, bz] = turn(u * side, PIT - 1.0, a);
      out.push({
        t: "box",
        p: [bx, -14.4, bz],
        s: [0.25, 0.9, 1.6],
        yaw: a,
        tilt: [-28, 0],
        mat: Mat.Rail,
        deco: true,
      });
    }
    out.push(
      face(PIT - 1.95, -12.65, side - 1.6, 0.1, 0.1, Mat.Rail),
      face(PIT - 1.95, -13.15, side - 1.6, 0.07, 0.07, Mat.Rail),
    );
    for (const u of [-0.42, -0.14, 0.14, 0.42]) {
      const [px, pz] = turn(u * side, PIT - 1.95, a);
      out.push({ t: "box", p: [px, -13.15, pz], s: [0.1, 1.0, 0.1], yaw: a, mat: Mat.Rail, deco: true });
    }
    // risers: coolant mains on four faces (yellow / blue like the yard's), a caged ladder on two
    if (i % 2 === 1) {
      for (const [u, r, tint] of [
        [-0.28, 0.55, "#c8b040"],
        [-0.12, 0.38, "#5a8acc"],
        [0.2, 0.3, "#a8aca8"],
      ] as [number, number, string][]) {
        const [px, pz] = turn(u * side, PIT - 0.3 - r, a);
        out.push({ t: "cyl", p: [px, -41.8, pz], r, h: 39.2, seg: 10, mat: Mat.Rail, tint, deco: true, skin: "pipe" });
        for (const y of [-10, -18, -26, -34]) {
          out.push({
            t: "box",
            p: [px, y, pz],
            s: [r * 2 + 0.3, 0.25, r * 2 + 0.3],
            yaw: a,
            mat: Mat.Rail,
            deco: true,
          });
        }
      }
    } else if (i % 4 === 2) {
      for (const u of [-0.3, 0.3]) {
        const [px, pz] = turn(u, PIT - 0.4, a);
        out.push({ t: "box", p: [px, -22, pz], s: [0.08, 39, 0.08], yaw: a, mat: Mat.Rail, deco: true });
      }
      for (let y = -3; y > -41; y -= 0.5) out.push(face(PIT - 0.4, y, 0.6, 0.05, 0.05, Mat.Rail));
      for (let y = -4; y > -41; y -= 2.5) {
        out.push(face(PIT - 1.05, y, 0.9, 0.08, 0.06, Mat.Rail));
        for (const u of [-0.45, 0.45]) {
          const [px, pz] = turn(u, PIT - 0.72, a);
          out.push({ t: "box", p: [px, y, pz], s: [0.06, 0.08, 0.7], yaw: a, mat: Mat.Rail, deco: true });
        }
      }
    } else {
      // a maintenance door and its lamp housing on the gallery
      out.push(face(PIT - 0.2, -12.5, 1.4, 2.3, 0.12, Mat.Metal));
      out.push(face(PIT - 0.22, -11.1, 1.8, 0.25, 0.3, Mat.Rail));
    }
  }
  // the column's braces: four trussed arms from the walls at -20, a collar on the core
  for (const a of [45, 135, 225, 315]) out.push(...deco(truss(at(PIT - 0.4, a, -20), at(5.2, a, -20), 1.4, 1.0)));
  out.push({
    t: "lathe",
    p: [0, -21.8, 0],
    prof: [
      [5.2, 0],
      [5.9, 0.2],
      [5.9, 2.0],
      [5.2, 2.2],
    ],
    seg: 20,
    mat: Mat.Rail,
    deco: true,
  });
  return out;
}

/** Dressing on one of Atomic's cooling towers (deco, hugging the shell): stiffening rings, a caged ladder up the
 * side facing the yard wall, a walkway bracket and lamp housings at the lip. */
function atomicTowerDress(r: number, h: number): Prim[] {
  const out: Prim[] = [];
  const rad = (y: number) => {
    const u = y / h;
    return r * (0.62 + 0.38 * dm.pow(Math.abs(u - 0.72) / 0.72, 1.6) * (u < 0.72 ? 1 : 0.55));
  };
  for (const y of [7.5, 15, 22.5, 29.2]) {
    const rr = rad(y) + 0.02;
    out.push({
      t: "lathe",
      p: [0, y, 0],
      prof: [
        [rr, 0],
        [rr + 0.14, 0.06],
        [rr + 0.14, 0.34],
        [rr, 0.4],
      ],
      seg: 28,
      mat: y > 29 ? Mat.Trim : Mat.Canvas,
      deco: true,
    });
  }
  // ladder: stringers follow the shell in short straight runs, rungs between, hoops every 2 m above 3 m
  const N = 12;
  for (let k = 0; k < N; k++) {
    const y0 = 1.1 + ((h - 1.1) * k) / N,
      y1 = 1.1 + ((h - 1.1) * (k + 1)) / N;
    const r0 = rad(y0) + 0.18,
      r1 = rad(y1) + 0.18;
    for (const x of [-0.3, 0.3])
      out.push({
        t: "box",
        p: [x, (y0 + y1) / 2, (r0 + r1) / 2],
        s: [0.07, dm.hypot(y1 - y0, r1 - r0) + 0.05, 0.07],
        tilt: [dm.atan2(r1 - r0, y1 - y0) / RAD, 0],
        mat: Mat.Rail,
        deco: true,
      });
    for (let j = 0; j < 5; j++) {
      const t = (j + 0.5) / 5;
      out.push({
        t: "box",
        p: [0, y0 + (y1 - y0) * t, r0 + (r1 - r0) * t],
        s: [0.6, 0.05, 0.05],
        mat: Mat.Rail,
        deco: true,
      });
    }
    if (y0 > 3)
      out.push({
        t: "lathe",
        p: [0, y0, (r0 + r1) / 2 - 0.05],
        prof: [
          [0.42, 0],
          [0.46, 0],
          [0.46, 0.08],
          [0.42, 0.08],
        ],
        seg: 8,
        a0: -90,
        a1: 90,
        mat: Mat.Rail,
        deco: true,
      });
  }
  // uplights on the foot kerb (data/lights.json atomic spots; lenses in src/view/env/atomic.ts)
  for (let k = 0; k < 6; k++) {
    const [x, z] = pol(r + 0.3, k * 60);
    out.push({ t: "box", p: [x, 0.78, z], s: [0.6, 0.36, 0.5], yaw: k * 60, mat: Mat.Rail, deco: true });
  }
  // lamp housings round the lip (the red obstruction lights sit on them: src/view/env/atomic.ts)
  for (let k = 0; k < 6; k++) {
    const [x, z] = pol(rad(h) + 0.1, k * 60 + 30);
    out.push({ t: "box", p: [x, h + 0.2, z], s: [0.5, 0.4, 0.5], yaw: k * 60 + 30, mat: Mat.Rail, deco: true });
  }
  return out;
}

/** The yard wall's lamps (data/lights.json atomic rings at r 104: green, yellow, blue, twelve each): a bracket and a
 * hooded housing on the wall behind each baked pool; the lenses glow in src/view/env/atomic.ts. */
export const ATOMIC_LAMPS = { r: 114.2, y: 7.4, n: 12, offs: [0, 10, 20], cols: ["#ffb050", "#ff8a30", "#ff8a30"] };
function atomicWallLamps(R: number): Prim[] {
  const out: Prim[] = [];
  const L = ATOMIC_LAMPS;
  for (const off of L.offs)
    for (let i = 0; i < L.n; i++) {
      const a = off + (i * 360) / L.n;
      // conduit down the wall, back plate, arm, hood
      out.push({ t: "box", p: at(R - 0.12, a, L.y + 1.2), s: [0.12, 2.4, 0.12], yaw: a, mat: Mat.Rail, deco: true });
      out.push({ t: "box", p: at(R - 0.1, a, L.y), s: [0.7, 0.9, 0.16], yaw: a, mat: Mat.Rail, deco: true });
      out.push({ t: "box", p: at(R - 0.5, a, L.y + 0.2), s: [0.14, 0.14, 0.8], yaw: a, mat: Mat.Rail, deco: true });
      out.push({
        t: "box",
        p: at(L.r - 0.25, a, L.y - 0.05),
        s: [0.9, 0.3, 0.7],
        yaw: a,
        tilt: [-18, 0],
        mat: Mat.Trim,
        deco: true,
      });
    }
  return out;
}

/** Rotating warning beacons on the yard wall's coping, one over each spawn bay (the light: themes.ts atomic
 * `beacons`; lens and beams: src/view/env/atomic.ts): a foot plate, a short post and the lamp's cage (deco). */
export const ATOMIC_BEACONS = { r: 115.35, y: 10.85, n: 8, off: 22.5 };
function atomicBeacons(): Prim[] {
  const out: Prim[] = [];
  const B = ATOMIC_BEACONS;
  for (let i = 0; i < B.n; i++) {
    const a = B.off + (i * 360) / B.n;
    out.push({ t: "box", p: at(B.r + 0.1, a, 10.06), s: [0.9, 0.12, 0.9], yaw: a, mat: Mat.Rail, deco: true });
    out.push({ t: "box", p: at(B.r, a, 10.35), s: [0.22, 0.5, 0.22], yaw: a, mat: Mat.Rail, deco: true });
    out.push({ t: "box", p: at(B.r, a, 10.63), s: [0.5, 0.08, 0.5], yaw: a, mat: Mat.Trim, deco: true });
    out.push({ t: "box", p: at(B.r, a, 11.08), s: [0.5, 0.06, 0.5], yaw: a, mat: Mat.Trim, deco: true });
  }
  return out;
}

/** Atomic's pump houses (north and south, on the bridge ramps' line between the ramp foot and the wall): two plant
 * rooms under one roof with a drive-through between them (6.4 m wide, 4.4 m clear, its mouths chamfered so a car a
 * little off line is funnelled in), the power-up spot behind it at the wall. Roof plant and pipes over to the wall
 * (deco pipes: overhead, soft). Local +z points out from the shaft. */
export const ATOMIC_PUMPS = { r: 86, hw: 9.2, hd: 4.5, h: 5.2, bay: 3.2, angles: [0, 180] };
function atomicPumpHouse(): Prim[] {
  const { r: Z, hw, hd, h, bay } = ATOMIC_PUMPS;
  const out: Prim[] = [];
  const clear = 4.4;
  for (const sx of [-1, 1]) {
    const pts: P2[] = [
      [bay + 1.5, -hd],
      [hw, -hd],
      [hw, hd],
      [bay + 1.5, hd],
      [bay, hd - 1.5],
      [bay, -hd + 1.5],
    ].map(([x, z]) => [sx * x, z] as P2);
    out.push({ t: "poly", p: [0, 0, Z], pts, h: clear, mat: Mat.Prop });
    // a steel door and its frame on the outer end, control panels down the tunnel side
    out.push({
      t: "box",
      p: [sx * (hw + 0.03), 1.25, Z - 1.6],
      s: [0.1, 2.5, 1.5],
      skin: "door",
      mat: Mat.Metal,
      topMat: Mat.Metal,
      deco: true,
    });
    out.push({ t: "box", p: [sx * (hw + 0.05), 2.62, Z - 1.6], s: [0.16, 0.2, 1.9], mat: Mat.Rail, deco: true });
    out.push({
      t: "box",
      p: [sx * (bay - 0.03), 2.1, Z],
      s: [0.08, 2.2, 4.6],
      mat: Mat.Metal,
      topMat: Mat.Metal,
      deco: true,
    });
    // lit strips under the roof along the tunnel
    out.push({ t: "box", p: [sx * (bay - 0.18), clear - 0.1, Z], s: [0.3, 0.12, 5.6], mat: Mat.Glow, deco: true });
    // roof plant: a plant housing against the roof's outer and back edges (collides: a car that lands up here meets
    // it; flush to the edges so no slot is left beside it), a cowl on it, risers to the pipes
    const px0 = 5.2,
      px1 = hw + 0.4;
    const mx = (sx * (px0 + px1)) / 2;
    out.push({ t: "box", p: [mx, h + 0.8, Z + 1.95], s: [px1 - px0, 1.6, 5.9], mat: Mat.Metal, topMat: Mat.Trim });
    out.push({ t: "cyl", p: [mx, h + 1.6, Z + 0.4], r: 0.7, h: 0.9, seg: 10, mat: Mat.Prop2, deco: true });
    for (const [dx, pr, tint] of [
      [-0.9, 0.42, "#c8b040"],
      [0.5, 0.3, "#5a8acc"],
    ] as [number, number, string][]) {
      const x = mx + dx;
      out.push(
        pipe(
          [
            [x, h + 1.5, Z + 3.2],
            [x, 7.6, Z + 4.2],
            [x, 7.6, 115.2],
          ],
          pr,
          false,
          tint,
        ),
      );
      // wall bracket under the run
      out.push({ t: "box", p: [x, 7.6 - pr - 0.12, 114.5], s: [pr * 2 + 0.5, 0.14, 1.0], mat: Mat.Rail, deco: true });
    }
  }
  // the roof slab over both rooms and the bay, a fascia with a hazard-plate lintel over each mouth
  out.push({
    t: "box",
    p: [0, (clear + h) / 2, Z],
    s: [hw * 2 + 0.8, h - clear, hd * 2 + 0.8],
    mat: Mat.Struct,
    topMat: Mat.Deck,
  });
  for (const sz of [-1, 1]) {
    out.push({
      t: "box",
      p: [0, clear + 0.4, Z + sz * (hd + 0.44)],
      s: [bay * 2 + 3, 0.5, 0.1],
      mat: Mat.Rail,

      deco: true,
    });
    // the lamp over the mouth (data/lights.json atomic lamps; lens in src/view/env/atomic.ts)
    out.push({
      t: "box",
      p: [0, h + 0.1, Z + sz * (hd + 0.7)],
      s: [1.4, 0.22, 0.7],
      tilt: [sz * 14, 0],
      mat: Mat.Trim,
      deco: true,
    });
  }
  return named("pump house", out);
}

/** Atomic's sump caps (east and west, beside the bridge ramps' line): a low octagonal mound of chequer plate, a
 * slope on every side (nothing to stop against; taken at speed it is a jump from any direction), a weapon on its
 * grated crown. */
export const ATOMIC_SUMPS = { r: 82, off: -9, R: 10, h: 2.2, top: 3.5, angles: [90, 270] };
function atomicSump(x: number, z: number): Prim[] {
  const S = ATOMIC_SUMPS;
  return named("sump cap", [
    { t: "poly", p: [x, 0, z], pts: octo(S.R), h: S.h, inset: S.R - S.top, mat: Mat.Ramp, topMat: Mat.Deck } as Prim,
  ]);
}

function atomic(): ArenaDef {
  const R = 115,
    PIT = 22,
    AY = 10;
  const prims: Prim[] = [...perimRing(R, 10, 32, { cove: 1.2, ribs: 30 })];
  const cv = dm.cos(Math.PI / 8);
  for (let i = 0; i < 8; i++) {
    const a0 = (i * 45 - 22.5) * RAD,
      a1 = (i * 45 + 22.5) * RAD;
    const ri = PIT / cv,
      ro = (R + 8) / cv;
    prims.push({
      t: "poly",
      p: [0, -2, 0],
      pts: [
        [dm.sin(a0) * ri, dm.cos(a0) * ri],
        [dm.sin(a0) * ro, dm.cos(a0) * ro],
        [dm.sin(a1) * ro, dm.cos(a1) * ro],
        [dm.sin(a1) * ri, dm.cos(a1) * ri],
      ],
      h: 2,
      topMat: Mat.Floor,
      mat: Mat.Trim,
    });
    // the shaft below, a railing round the rim
    const [x, z] = pol(PIT + 1, i * 45);
    prims.push({
      t: "box",
      p: [x, -24, z],
      s: [2 * (PIT + 2) * dm.tan(Math.PI / 8) + 0.4, 44, 2],
      yaw: i * 45,
      mat: Mat.Struct,
    });
  }
  const rim: P2[] = [];
  for (let i = 0; i <= 8; i++) rim.push(pol((PIT + 0.6) / cv, i * 45 + 22.5));
  prims.push(...railing(rim, 0, { h: 1.2 }));
  prims.push({
    t: "sweep",
    path: inward(rim.slice(0, 8).map(([x, z]) => [x * 1.03, 0, z * 1.03] as P3)),
    prof: rectProf(1.2, -0.02, 0.06, -0.8),
    closed: true,
    shut: true,
    mat: Mat.Glow,
    deco: true,
  });
  // the core column (glowing bands) and the apex platform on it
  const core: Prim = {
    t: "lathe",
    p: [0, -46, 0],
    prof: [
      [5, 0],
      [5, 46 + AY - 4],
      [6.5, 46 + AY - 2.5],
      [6.5, 46 + AY - 1.2],
    ],
    seg: 20,
    mat: Mat.Metal,
    deco: true,
  };
  prims.push(solidCopy(core), core);
  for (let y = -30; y < AY - 5; y += 5)
    prims.push({
      t: "lathe",
      p: [0, y, 0],
      prof: [
        [5.2, 0],
        [5.2, 1.2],
      ],
      seg: 20,
      mat: Mat.Glow,
      deco: true,
    });
  prims.push({
    t: "lathe",
    p: [0, -42, 0],
    prof: [
      [0, 0],
      [PIT + 3, 0],
    ],
    seg: 24,
    mat: Mat.Glow,
    deco: true,
  });
  prims.push(...atomicShaft(PIT));
  prims.push({ t: "poly", p: [0, AY - 1.2, 0], pts: octo(9.5), h: 1.2, mat: Mat.Struct, topMat: Mat.Deck });
  prims.push(...plinth(3).map((p) => xf([p], 0, AY, 0)[0]));
  // four bridges: a ramp from r 60 up to r 32, then a deck over the rim to the apex
  for (const a of [0, 90, 180, 270]) {
    const local: Prim[] = [
      ...ramp(0, 46, 180, 10, 28, AY, { rails: true }),
      { t: "box", p: [0, AY - 0.6, 20.5], s: [10, 1.2, 23], mat: Mat.Struct, topMat: Mat.Deck },
      // legs on the rim (at 28.5 they pinched the passage round the rim under the bridge to 3 m)
      { t: "box", p: [-3.5, (AY - 1.2) / 2, 23], s: [1.2, AY - 1.2, 1.2], mat: Mat.Struct },
      { t: "box", p: [3.5, (AY - 1.2) / 2, 23], s: [1.2, AY - 1.2, 1.2], mat: Mat.Struct },
      ...railing(
        [
          [-4.7, 9.6],
          [-4.7, 31.8],
        ],
        AY,
      ),
      ...railing(
        [
          [4.7, 9.6],
          [4.7, 31.8],
        ],
        AY,
      ),
      ...truss([0, AY - 1.2, 31], [0, AY - 1.2, 10], 1.6, 6),
    ];
    prims.push(...xf(local, 0, 0, 0, a));
  }
  // pads on pylons (8 m) between the bridges, fly-only; kickers on the outer ring aimed at them
  for (const a of [45, 135, 225, 315]) {
    const [x, z] = pol(66, a);
    prims.push({ t: "poly", p: [x, 6.8, z], pts: octo(5.5), h: 1.2, mat: Mat.Struct, topMat: Mat.Deck });
    prims.push(...column(x, z, 1.4, 6.8));
    prims.push(...plinth(2.4).map((p) => xf([p], x, 8, z)[0]));
    const [kx, kz] = pol(84, a - 24);
    const yaw = dm.atan2(x - kx, z - kz) / RAD;
    prims.push(...kicker(kx, kz, yaw, 3, 12, 10));
    const [bx, bz] = [kx - dm.sin(yaw * RAD) * 16, kz - dm.cos(yaw * RAD) * 16];
    prims.push(...pad(bx, bz, yaw, 9, 10));
  }
  // the ram's pad (south-west) also has a ramp (owner: bots never took it): up from the ring along the pad's tangent
  // (clear of the cooling tower outside it and of its kicker's line), across the pad, off its far side
  {
    const [x, z] = pol(66, 225);
    prims.push(...ramp(x - 14.1, z + 14.1, 135, 8, 30, 8, { rails: true }));
  }
  // cooling towers (north-east, south-west) and tank farms with coolant spills (north-west, south-east)
  for (const a of [45, 225]) {
    const [x, z] = pol(97, a);
    // the shell in its own material (the tower concrete), a caged ladder and band rings on it (deco)
    const tower = coolingTower(11, 30).map((p) => (p.mat === Mat.Prop ? { ...p, mat: Mat.Canvas } : p));
    prims.push(...xf([...tower, ...atomicTowerDress(11, 30)], x, 0, z, a + 180));
  }
  for (const a of [135, 315]) {
    const [x, z] = pol(94, a);
    const steel = (ps: Prim[]) => ps.map((p) => (p.mat === Mat.Prop ? { ...p, mat: Mat.Prop2 } : p));
    prims.push(...xf(steel(tank(4.5, 8, "#f0f0e8")), x, 0, z));
    const [x2, z2] = pol(98, a + 9);
    const [x3, z3] = pol(98, a - 9);
    prims.push(...xf(steel(tank(3.2, 6, "#f0f0e8")), x2, 0, z2), ...xf(steel(tank(3.2, 6, "#f0f0e8")), x3, 0, z3));
    const [cx, cz] = pol(78, a);
    prims.push({
      t: "poly",
      p: [cx, 0, cz],
      pts: octo(7),
      h: 0.08,
      surf: Surface.Ice,
      mat: Mat.Glow,
      topMat: Mat.Glow,
    });
    // overhead pipes from the farm toward the rim (on gantries you drive under)
    const p0 = at(90, a, 7),
      p1 = at(40, a, 7);
    prims.push(
      pipe([p0, p1], 0.6, false, "#c8b040"),
      pipe([at(90, a + 3, 7), at(40, a + 4, 7)], 0.45, false, "#5a8acc"),
    );
    for (const r of [50, 70]) {
      const [gx, gz] = pol(r, a + 1.5);
      prims.push(
        ...xf(
          [
            { t: "box", p: [-3.4, 3.4, 0], s: [0.5, 6.8, 0.5], mat: Mat.Rail },
            { t: "box", p: [3.4, 3.4, 0], s: [0.5, 6.8, 0.5], mat: Mat.Rail },
            { t: "box", p: [0, 6.4, 0], s: [7.4, 0.4, 0.8], mat: Mat.Rail, deco: true },
          ],
          gx,
          0,
          gz,
          a + 90,
        ),
      );
    }
  }
  // the outer ring's set pieces on the four open quarters (it was a bare ring road): pump houses with a drive-through
  // north and south, sump caps east and west
  for (const a of ATOMIC_PUMPS.angles) prims.push(...xf(atomicPumpHouse(), 0, 0, 0, a));
  for (const a of ATOMIC_SUMPS.angles) {
    const sa = a + ATOMIC_SUMPS.off;
    prims.push(...atomicSump(...pol(ATOMIC_SUMPS.r, sa)));
    // its flood on the yard wall (data/lights.json atomic spots): bracket, housing tipped at the cap
    prims.push(
      { t: "box", p: at(R - 0.3, sa, 8.9), s: [0.16, 0.16, 0.9], yaw: sa, mat: Mat.Rail, deco: true },
      { t: "box", p: at(R - 0.9, sa, 8.75), s: [1.3, 0.5, 0.8], yaw: sa, tilt: [-24, 0], mat: Mat.Trim, deco: true },
    );
  }
  prims.push(...skinned("lamp", atomicWallLamps(R)));
  prims.push(...skinned("lamp", atomicBeacons()));
  const spawns = [0, 45, 90, 135, 180, 225, 270, 315].map((a) => {
    const [x, z] = pol(100, a + 22.5);
    return { p: [x, 1.2, z] as P3, yaw: a + 22.5 + 180 };
  });
  return {
    name: "atomic",
    size: R * 2 + 8,
    prims,
    boards: { y: 10, r: R + 3, h: 7 },
    spawns,
    weapons: [
      { p: [0, AY + 1.2, 0], kind: "rocket" },
      { p: at(46, 0, 6.2), kind: "plasma" },
      // the sonic on a pylon pad (glide off the apex or a kicker), not by the spawns on the ring (owner: too easy)
      { p: at(66, 315, 9.2), kind: "sonic" },
      { p: at(66, 135, 9.2), kind: "missile" },
      // mine and grenade on the sump caps' crowns
      { p: at(ATOMIC_SUMPS.r, 90 + ATOMIC_SUMPS.off, ATOMIC_SUMPS.h + 1.2), kind: "mine" },
      { p: at(46, 180, 6.2), kind: "gatling" },
      // the ram on the pad with a ramp; the missile, a power weapon, on one only a kicker or wings reach
      { p: at(66, 225, 9.2), kind: "ram" },
      { p: at(ATOMIC_SUMPS.r, 270 + ATOMIC_SUMPS.off, ATOMIC_SUMPS.h + 1.2), kind: "grenade" },
    ],
    // (north / south: inside the pump houses' drive-through)
    powerSpots: [
      at(66, 45, 9.2),
      at(40, 135, 1.2),
      at(40, 315, 1.2),
      at(ATOMIC_PUMPS.r, 0, 1.2),
      at(ATOMIC_PUMPS.r, 180, 1.2),
    ],
    powers: ["repair", "shield", "invis"],
  };
}

// 5. DOWNTOWN: a San Francisco hillside. Three terraces (0 / 8 / 16 m) joined by two steep streets whose crests
// throw you into the air and a third street up the middle from the garage; Union Square (statue) on the middle
// terrace, a parking garage on the bottom one (footbridges onto its roof from the middle terrace) whose roof kicker
// jumps north up the middle street to the square. THE
// ROOFTOP RUN: the middle blocks' roofs run level off the top terrace, a kicker off their far end drops you onto the
// bottom blocks' roofs (level with the square), a ramp at their far end back to the street: a loop over the city.
// The blocks fill each side from terrace to wall (no alleys behind them). Kickers on the top terrace's edge launch
// over the square toward the garage's elevator tower (repair).
function downtown(): ArenaDef {
  const HX = 70,
    HZ = 130;
  const prims: Prim[] = [
    floor(HX * 2 + 8, 98, 0, -89),
    { t: "box", p: [0, 4, 10], s: [HX * 2 + 8, 8, 100], topMat: Mat.Floor, mat: Mat.Wall },
    { t: "box", p: [0, 8, 97], s: [HX * 2 + 8, 16, 74], topMat: Mat.Floor, mat: Mat.Wall },
    ...perimRect(HX, HZ, 30, { mat: Mat.Brick, ribs: 0 }),
  ];
  const lights: Light[] = [];
  // the streets: steep linear slopes (crests launch) at x +-31.5 and a middle street on each face; between them the
  // terrace above juts out as a bastion (an open lip, no corner to get stuck in)
  for (const [z, y] of [
    [-51, 0],
    [49, 8],
  ]) {
    for (const sx of [-1, 1]) {
      prims.push(...ramp(sx * 31.5, z, 0, 23, 22, 8, { shape: "linear", y }));
      prims.push({ t: "box", p: [sx * 14, y + 4, z], s: [12, 8, 22], topMat: Mat.Floor, mat: Mat.Wall });
    }
    prims.push(...ramp(0, z, 0, 16, 22, 8, { shape: "linear", y, rails: true }));
  }
  // bottom terrace: the garage (roof 8, an open car park level under it: the middle street runs straight through)
  // and the elevator tower (repair). Its roof is reached off the middle terrace by two footbridges from the bastions
  // (its entry ramp started 2 m off the south wall: you could only get on it sideways, and it climbed at a wall)
  prims.push(...deck(0, -88.5, 40, 33, 8, { span: 40 }));
  for (const sx of [-1, 1]) prims.push(...deck(sx * 14, -67, 12, 10, 8, { against: ["n", "s"] }));
  prims.push(...kicker(0, -76.5, 0, 1.6, 7, 12, 8));
  prims.push({ t: "poly", p: [14, 8, -99], pts: rect(8, 8), h: 6, bevel: 0.3, mat: Mat.Brick, topMat: Mat.Deck });
  prims.push(...plinth(2).map((p) => xf([p], 14, 14, -99)[0]));
  for (const sx of [-1, 1]) {
    // bottom blocks (roof 8, level with the middle terrace) from the south wall to it, x 43..70: the rooftop
    // route's way down is the roof's open street side
    prims.push(
      ...xf(building(27, 90, 8, { awnings: [sx > 0 ? "w" : "e"], seed: 2, shopBay: 6.25 }), sx * 56.5, 0, -85),
    );
    // middle blocks: 8 m buildings on the middle terrace (roof 16, level with the top terrace), a kicker at their
    // south end
    prims.push(
      ...xf(building(27, 94, 8, { awnings: [sx > 0 ? "w" : "e"], tank: false, shopBay: 6.25 }), sx * 56.5, 8, 13),
    );
    prims.push(...kicker(sx * 57, -31.5, 180, 0.6, 4, 12, 16));
    // top terrace: tall towers against the north wall (their water towers: src/view/env/downtown.ts)
    prims.push(
      ...xf(
        building(27, 45, 14, { parapet: true, awnings: [sx > 0 ? "w" : "e"], shopBay: 6.25 }),
        sx * 56.5,
        16,
        107.5,
      ),
    );
  }
  // deflectors in the inside corners where a block meets a wall (yaw turns the legs onto the two walls): raised
  // stone beds like the square's, a tree in each (the square's model, smaller; its trunk collides)
  const bed = (x: number, z: number, yaw: number, leg = 8, y = 0) => {
    const [tx, tz] = turn(leg * 0.3, leg * 0.3, yaw);
    const k = 0.62 + ((((x * 7 + z * 3 + 700) % 5) + 5) % 5) * 0.035;
    prims.push(
      deflector(x, z, yaw, leg, y),
      { t: "cyl", p: [x + tx, y + 1.5, z + tz], r: 0.2, h: 2.2, seg: 6, ghost: true, tag: "pine" },
      {
        t: "mesh",
        p: [x + tx, y + 1.5, z + tz],
        model: TREE,
        part: "draw",
        yaw: (x * 37 + z * 11) % 360,
        scale: [k, k, k],
        deco: true,
        mat: Mat.Prop,
      },
    );
  };
  for (const sx of [-1, 1]) {
    bed(sx * 43, -130, sx > 0 ? -90 : 0); // bay: block front / south wall
    bed(sx * 43, 130, sx > 0 ? 180 : 90, 8, 16); // top street: tower front / north wall
    bed(sx * 70, 85, sx > 0 ? 180 : 90, 8, 16); // top: tower's south face / side wall
    bed(sx * 70, -34, sx > 0 ? 180 : 90, 8, 8); // bottom roof: middle block / side wall
    bed(sx * 70, -130, sx > 0 ? -90 : 0, 10, 8); // bottom roof's far end
  }
  // the rooftop run's furniture: on each middle roof a hump in the felt to hop on the way to the missile / rocket
  // (room to pass either side), and a stair bulkhead against the side wall of every roof (its flanks at 45 degrees:
  // nothing to stop on) with a lamp over its door (the west roofs stand in the wall's shade)
  for (const sx of [-1, 1]) {
    prims.push(...ramp(sx * 56.5, 34, 180, 11, 14, 0.9, { shape: "hump", y: 16 }));
    for (const [z, y] of [
      [14, 16],
      [-68, 8],
    ]) {
      prims.push(
        {
          t: "poly",
          p: [sx * 70, y, z],
          pts: [
            [0, -7.5],
            [0, 7.5],
            [-sx * 4.5, 3],
            [-sx * 4.5, -3],
          ],
          h: 3.2,
          mat: Mat.Brick,
          topMat: Mat.Deck,
        },
        // the door and its hood
        { t: "box", p: [sx * 65.47, y + 1.05, z], s: [0.08, 2.1, 1.1], mat: Mat.Rail, deco: true, skin: "door" },
        { t: "box", p: [sx * 65.2, y + 2.35, z], s: [0.7, 0.1, 1.7], mat: Mat.Rail, deco: true },
      );
      lights.push({
        p: [sx * 64.9, y + 2.85, z],
        color: "#ffd9a8",
        power: sx < 0 ? 5200 : 2600,
        r: 0.3,
      });
    }
  }
  // Union Square: statue, planters with trees (clear of the kicker and middle-street lines)
  // (the statue and the trees are generated models, tools/dtprops.ts; their collision is the old pieces', undrawn)
  prims.push(
    ...xf(
      [
        ...statue(10)
          .map((p): Prim => (p.deco ? p : { ...p, ghost: true }))
          .filter((p) => !p.deco),
        { t: "mesh", p: [0, 0, 0], model: STATUE, part: "draw", deco: true, mat: Mat.Prop },
      ],
      0,
      8,
      6,
    ),
  );
  [
    [-24, -22, 20],
    [24, -22, 140],
    [-16, 26, 250],
    [16, 26, 75],
  ].forEach(([x, z, yaw]) => {
    prims.push({ t: "poly", p: [x, 8, z], pts: octo(2.6), h: 0.9, bevel: 0.2, mat: Mat.Trim });
    prims.push(
      ...xf(
        pine(6).filter((p) => !p.deco),
        x,
        8.9,
        z,
      ),
    );
    prims.push({ t: "mesh", p: [x, 8.85, z], model: TREE, part: "draw", yaw, deco: true, mat: Mat.Prop });
  });
  // kickers on the top bastions over the square, a park and billboards
  for (const sx of [-1, 1]) {
    prims.push(...kicker(sx * 14, 50, 180, 2.6, 10, 10, 16));
    prims.push(...pad(sx * 14, 70, 180, 8, 10, 16));
  }
  prims.push(...xf(billboardTower(10, 16, 6), 0, 16, 122));
  // street lamps along both streets, their posts on the building fronts (no poles to snag a car sliding along)
  for (const x of [-35, 35])
    for (const [z, y] of [
      [-110, 0],
      [-75, 0],
      [-20, 8],
      [20, 8],
      [90, 16],
      [115, 16],
    ])
      lamp(prims, lights, x + (x < 0 ? -7.7 : 7.7), y, z, x < 0 ? 90 : -90, 7, "#ffa24a", 9000, false);
  // a crashed car in the square
  prims.push(...xf(crashedCar(1), -20, 8, -6, 70));
  return {
    name: "downtown",
    size: 280,
    prims,
    lights,
    boards: { y: 30, hx: HX + 1, hz: HZ + 1, h: 6 },
    spawns: [
      { p: [-35, 1.2, -110], yaw: 0 },
      { p: [35, 1.2, -110], yaw: 0 },
      { p: [-24, 9.2, -30], yaw: 45 },
      { p: [24, 9.2, 30], yaw: -135 },
      { p: [-35, 17.2, 120], yaw: 180 },
      { p: [35, 17.2, 120], yaw: 180 },
      { p: [-35, 9.2, 10], yaw: 180 },
      { p: [35, 9.2, -10], yaw: 0 },
    ],
    weapons: [
      { p: [57, 17.2, 0], kind: "missile" },
      { p: [-57, 17.2, 0], kind: "rocket" },
      { p: [0, 9.2, 20], kind: "sonic" },
      { p: [0, 17.2, 74], kind: "plasma" },
      { p: [-33, 1.2, -76], kind: "gatling" },
      { p: [0, 17.2, 104], kind: "grenade" },
      { p: [35, 1.2, -66], kind: "mine" },
      { p: [-56, 17.2, 72], kind: "ram" },
    ],
    powerSpots: [
      [14, 15.2, -99],
      [57, 9.2, -95],
      [-57, 9.2, -95],
      [0, 1.2, -118],
      [56, 17.2, 72],
    ],
    powers: ["repair", "shield", "invis"],
  };
}

// 6. PLAZA: a corporate plaza at dusk. A raised civic deck (5 m, fountain) with the lit tunnel running under it,
// a three-level car park in the north-west whose roof kicker is THE DIVE over the tunnel's west mouth, an office
// tower in the south-east with a glowing canopy over its drive (repair on top, by air), parking lots of wrecks,
// a loading dock of containers on the east wall.
/** Plaza's lots: parked saloons (HIRISE's generated car, tools/hiprops.ts, tinted; collides as its own hulls) and,
 * every third bay and wherever one lies on its roof, a burnt-out wreck (tools/props.ts). */
function plazaWreck(tint: string, roll: number, k: number): Prim[] {
  if (roll || k % 3 === 2) return crashedCar(k, roll);
  return named("crashed car", rolledCar(SEDAN, 1.42, 0, tint));
}

/** A granite seat wall round a bed of clipped planting (w x d, 0.8 m to the seat, the hedge to 1.3 m): low cover that
 * collides as drawn. */
function seatPlanter(x: number, z: number, w: number, d: number, y = 5): Prim[] {
  return named("seat planter", [
    { t: "poly", p: [x, y, z], pts: rect(w, d), h: 0.8, bevel: 0.12, mat: Mat.Trim, topMat: Mat.Trim },
    { t: "poly", p: [x, y + 0.8, z], pts: rect(w - 1, d - 1), h: 0.5, bevel: 0.2, mat: Mat.Brick, topMat: Mat.Brick },
  ]);
}

/** The armillary on the court's south-east corner block: three bronze rings on a granite drum, round a lit core
 * (a lamp: src/view/plazaDress.ts). Collides as drawn. */
function armillary(): Prim[] {
  const ring = (R: number, t: number, tilt: P2, yaw: number): Prim => ({
    t: "lathe",
    p: [0, 5.6, 0],
    prof: Array.from({ length: 9 }, (_, i): P2 => {
      const a = (i / 8) * Math.PI * 2 - Math.PI / 2;
      return [R + dm.cos(a) * t, dm.sin(a) * t * 1.6];
    }),
    seg: 28,
    tilt,
    yaw,
    mat: Mat.Rail,
    tint: "#c9a15c",
  });
  return named("armillary", [
    { t: "poly", p: [0, 0, 0], pts: octo(3), h: 0.5, bevel: 0.15, mat: Mat.Trim, topMat: Mat.Trim },
    { t: "poly", p: [0, 0.5, 0], pts: octo(2.1), h: 1.3, inset: 0.25, bevel: 0.1, mat: Mat.Trim, topMat: Mat.Trim },
    // (a steep cap: nothing that lands among the rings can sit on the drum)
    { t: "poly", p: [0, 1.8, 0], pts: octo(1.85), h: 1.7, inset: 1.5, mat: Mat.Trim, topMat: Mat.Trim },
    { t: "cyl", p: [0, 3.5, 0], r: 0.3, h: 1.0, seg: 8, mat: Mat.Rail, tint: "#c9a15c" },
    ring(3.4, 0.16, [90, 0], 20),
    ring(3.0, 0.14, [62, 0], 110),
    ring(2.6, 0.12, [24, 0], 200),
  ]);
}

/**
 * Plaza's civic deck (5 m, 90 x 80, the tunnel under its middle), a place to fight on rather than a square:
 *   north   a sunken court (2 m down, a ramp on each of its four sides, a planted seat wall on each corner): the
 *           north ramp and the east / west ramps all run straight through it; the armillary on its south-east corner;
 *           a drive-through pavilion on the east lane, two long planters lining the west one
 *   spine   over the tunnel: the fountain (west), a paved mound to hop (middle), the east end clear
 *   south   a pergola over the east-west lane: two wings of columns to weave through, seat walls in alternate bays
 */
function plazaDeck(): Prim[] {
  const Y = 5;
  const out: Prim[] = [];
  const slab = (x0: number, x1: number, z0: number, z1: number, y0: number, y1: number, topMat = Mat.Trim): Prim => ({
    t: "box",
    p: [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2],
    s: [x1 - x0, y1 - y0, z1 - z0],
    mat: Mat.Struct,
    topMat,
  });
  // the plinth band of each half as deck()'s; the body is a grid of blocks whose tops share whole edges
  // (the view darkens a top's outer edges: blocks that met part-way along an edge drew dark joints across the paving)
  // (one fascia round the whole deck: a lip round each half ran across the paving along the tunnel's edges)
  out.push(...deck(0, -24, 90, 32, Y, { legs: false }).slice(1, 2));
  out.push(...deck(0, 24, 90, 32, Y, { legs: false }).slice(1, 2));
  out.push(...deck(0, 0, 90, 80, Y, { legs: false }).slice(2));
  const [X0, X1, Z0, Z1] = PLAZA_COURT;
  const L = 6,
    D = 2;
  const xs = [-45, X0, X0 + L, X1 - L, X1, 45],
    zs = [-40, -8, 8, Z0, Z0 + L, Z1 - L, Z1, 40];
  for (let i = 0; i < xs.length - 1; i++)
    for (let k = 0; k < zs.length - 1; k++) {
      const [x0, x1, z0, z1] = [xs[i], xs[i + 1], zs[k], zs[k + 1]];
      const court = x0 >= X0 && x1 <= X1 && z0 >= Z0 && z1 <= Z1;
      const corner = (x0 === X0 || x1 === X1) && (z0 === Z0 || z1 === Z1);
      // (the tunnel's roof; the court's corner blocks stand on its floor block; the rest of the court is open)
      if (z0 === -8) out.push(slab(x0, x1, z0, z1, 4.4, Y));
      else if (!court) out.push(slab(x0, x1, z0, z1, 0, Y));
      else if (corner) out.push(slab(x0, x1, z0, z1, Y - D, Y));
    }
  out.push(slab(X0, X1, Z0, Z1, 0, Y - D, Mat.Floor));
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) {
      const cx = sx > 0 ? X1 - L / 2 : X0 + L / 2,
        cz = sz > 0 ? Z1 - L / 2 : Z0 + L / 2;
      // (the south-east corner carries the armillary; the east end of the spine stays a clear run to the deck's
      // edge: the wing line to the canopy's repair)
      if (sx > 0 && sz < 0) out.push(...xf(armillary(), cx, Y, cz));
      else out.push(...seatPlanter(cx, cz, L, L));
    }
  const cz = (Z0 + Z1) / 2;
  const wedge = (x: number, z: number, yaw: number, w: number): Prim[] =>
    // (each wedge starts 1.2 m down inside the court's floor block: no underside flush with the floor's top)
    ramp(x, z, yaw, w, L, D, { y: Y - D - 1.2, base: 1.2, topMat: Mat.Floor }).filter((p) => p.t === "ramp");
  out.push(
    ...wedge(0, Z1 - L / 2, 0, X1 - X0 - 2 * L),
    ...wedge(0, Z0 + L / 2, 180, X1 - X0 - 2 * L),
    ...wedge(X1 - L / 2, cz, 90, Z1 - Z0 - 2 * L),
    ...wedge(X0 + L / 2, cz, -90, Z1 - Z0 - 2 * L),
  );
  // ramps north and south, and up the deck's east and west ends
  for (const sz of [-1, 1]) out.push(...ramp(0, sz * 52, sz > 0 ? 180 : 0, 18, 24, Y, { rails: true }));
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) out.push(...ramp(sx * 51, sz * 24, sx > 0 ? -90 : 90, 10, 12, Y, { rails: true }));
  // tunnel portals (deco frames)
  for (const sx of [-1, 1])
    out.push({ t: "box", p: [sx * 45.3, 5.4, 0], s: [0.8, 1.6, 18], mat: Mat.Trim, deco: true });

  // ── the spine ──
  out.push(...xf(fountain(5), -26, Y, 0));
  // (a low paved dome: any heading rides over it, flat out you leave the ground)
  out.push({
    t: "lathe",
    p: [0, Y, 0],
    prof: Array.from({ length: 9 }, (_, i): P2 => [7.5 * (1 - i / 8), 0.6 * (1 - dm.cos((Math.PI * i) / 8))]),
    seg: 28,
    mat: Mat.Trim,
    tag: "mound",
  });

  // ── north: the pavilion over the east lane (a slab on four columns, lit from its soffit) ──
  for (const x of [26, 38]) for (const z of [16.5, 31.5]) out.push(...column(x, z, 0.6, 4.6, { y: Y }));
  out.push({ t: "box", p: [32, Y + 4.9, 24], s: [17, 0.6, 20], mat: Mat.Trim, topMat: Mat.Trim });
  out.push({ t: "box", p: [32, Y + 4.55, 24], s: [15.5, 0.1, 18.5], mat: Mat.Glow, deco: true });
  // long planters either side of the west lane, flush to the court's corners
  for (const z of [14.5, 33.5]) out.push(...xf(planter(), -27, Y, z, z > 24 ? 180 : 0));

  // ── south: the pergola ──
  const PZ = [-16.5, -31.5];
  for (const sx of [-1, 1]) {
    for (const x of [14, 23, 32]) for (const z of PZ) out.push(...column(sx * x, z, 0.55, 5, { y: Y }));
    for (const z of PZ) out.push({ t: "box", p: [sx * 23, Y + 5.25, z], s: [21, 0.5, 0.7], mat: Mat.Trim, deco: true });
    for (let x = 13; x <= 33.01; x += 2)
      out.push({
        t: "box",
        p: [sx * x, Y + 5.68, -24],
        s: [0.22, 0.36, 17.4],
        mat: Mat.Rail,
        tint: "#5a4a3c",
        deco: true,
      });
    // seat walls: the inner bay of the north row, the outer bay of the south row
    out.push(...seatPlanter(sx * 18.5, PZ[0], 7.1, 1.7), ...seatPlanter(sx * 27.5, PZ[1], 7.1, 1.7));
  }
  return out;
}
/** The sunken court's outer edge on the deck (x0, x1, z0, z1). */
const PLAZA_COURT = [-20, 20, 12, 36];

function plaza(): ArenaDef {
  const H = 105;
  const prims: Prim[] = [floor(H * 2 + 8, H * 2 + 8), ...perimRect(H, H, 16, { ribs: 14 })];
  prims.push(...plazaDeck());
  // the car park (north-west): level 1 at 5, the roof at 10; ramps up from the east and along the west side
  // (level 1 runs to the walls: the strips behind it were dead ends)
  const CX0 = -105,
    CX1 = -62,
    CZ0 = 45,
    CZ1 = 105;
  prims.push(
    ...deck((CX0 + CX1) / 2, (CZ0 + CZ1) / 2, CX1 - CX0, CZ1 - CZ0, 5, {
      span: 12,
      rails: [["s", 0, 0.3] as ["s", number, number]],
      against: ["w", "n"],
    }),
  );
  prims.push(...ramp(-51, 55, -90, 10, 22, 5, { rails: true }));
  prims.push(
    ...deck(-74, 72.5, 24, 55, 5, {
      y: 5,
      span: 12,
      rails: ["n", ["e", 0.25, 1] as ["e", number, number]],
      against: ["w"],
    }),
  );
  // the ramp to the roof runs up the west wall onto a solid corner block (no lane beside it or pocket under it)
  prims.push({ t: "box", p: [-95.5, 7.5, 97.5], s: [19, 5, 15], mat: Mat.Struct, topMat: Mat.Deck });
  // the top of the ramp faces the north wall 15 m on, its foot level 1's rail: deflectors turn you east
  prims.push(deflector(-105, 105, 90, 14, 10), deflector(-105, 45, 0, 12, 5));
  prims.push(...ramp(-95.5, 75, 0, 19, 30, 5, { y: 5, rails: true }));
  prims.push(...kicker(-68, 50, 172, 2, 9, 10, 10));
  // stair tower at the car park's corner (landmark)
  prims.push({
    t: "poly",
    p: [-102.5, 0, 42.5],
    pts: rect(5, 5),
    h: 15,
    bevel: 0.3,
    mat: Mat.Struct,
    topMat: Mat.Struct,
  });
  // the office tower (south-east, in the corner: a 5 m gap behind it was a dead-end lane), its colonnade and the
  // glowing canopy over the drive
  prims.push(...xf(building(40, 40, 32, { parapet: true }), 85, 0, -85));
  for (const x of [67, 76, 85, 94, 103.5]) prims.push(...column(x, -53, 0.8, 7.4));
  prims.push({ t: "box", p: [85, 7.7, -58], s: [42, 0.6, 14], mat: Mat.Struct, topMat: Mat.Deck });
  prims.push({ t: "box", p: [85, 7.35, -58], s: [40, 0.1, 12], mat: Mat.Glow, deco: true });
  prims.push(...plinth(2).map((p) => xf([p], 85, 8, -58)[0]));
  // parking lots: parked wrecks in rows, lamps
  const R = rng(21);
  const tints = ["#a83028", "#2850a0", "#c8a030", "#408050", "#8a8a90", "#202024"];
  for (const [x0, z0, sx] of [
    [50, 55, 1],
    [-95, -95, 1],
  ])
    for (let row = 0; row < 2; row++)
      for (let k = 0; k < 5; k++) {
        if (R() < 0.2) continue;
        const x = x0 + k * 9,
          z = z0 + row * 26;
        prims.push(
          ...xf(
            plazaWreck(tints[Math.floor(R() * tints.length)], R() < 0.15 ? 180 : 0, k + row * 2),
            x,
            0,
            z,
            (row ? 180 : 0) + (R() - 0.5) * 8,
          ),
        );
        void sx;
      }
  const lights: Light[] = [];
  for (const [x, z, yaw] of [
    [70, 68, 0],
    [-75, -82, 180],
    [45, 85, 90],
    [-50, -82, 0],
    [-66, 20, 90],
    [66, -20, -90],
    [66, 30, -90],
    [-66, -30, 90],
    [20, -75, 0],
    [-20, 75, 180],
  ])
    lamp(prims, lights, x, 0, z, yaw, 9, "#eef3ff", 11000);
  for (const [x, z] of [
    [-40, -36],
    [40, 36],
    [-40, 36],
    [40, -36],
  ])
    lamp(prims, lights, x, 5, z, x > 0 ? -90 : 90, 6, "#ffc27a", 9000);
  // the car park's roof: three lamps standing in its east rail (drawn, no collision: the rail is what you hit)
  for (const z of [62, 79, 96]) lamp(prims, lights, -62.5, 10, z, -90, 6, "#c4dcff", 7000, false);
  // column shafts: turned (a lathe has one lightmap chart round the shaft; a cylinder's facets are a chart each,
  // 1.2 texels wide, and baked as light and dark stripes), in the cast concrete
  for (let i = 0; i < prims.length; i++) {
    const p = prims[i];
    if (p.tag !== "column" || p.t !== "cyl") continue;
    prims[i] = {
      t: "lathe",
      p: p.p,
      prof: [
        [p.r, 0],
        [p.r, p.h],
      ],
      seg: 16,
      mat: Mat.Deck,
      tag: p.tag,
    };
  }
  // dark painted posts (bare steel a hand from the lamp bloomed white from foot to head)
  for (const p of prims) if (p.tag === "lamp post" && p.mat !== Mat.Glow) p.tint = "#4c4f58";
  // loading dock: containers on the east wall
  prims.push(
    ...xf(
      containerStack(
        [
          [0, -14, 0],
          [0, -14, 1],
          [0, 6, 0],
          [0, 18, 0],
          [0, 18, 1],
        ],
        5,
      ),
      103.7,
      0,
      0,
    ),
  );
  // planters along the north and south walls
  for (const x of [-30, 0, 30]) for (const z of [-99, 99]) prims.push(...xf(planter(), x, 0, z, z > 0 ? 180 : 0));
  // the boost ramp to the canopy's repair: south of the civic deck, east along the canopy's length (it lands 10-14 m
  // in, 9 m before the kit, 30 m before the wall)
  prims.push(...boostRamp(40, -58, 90, { launch: 24, tint: "#35c8ff" }));
  // the canopy's west edge is a nose (the slab's square edge stopped a launch that came in 0.5 m low: now it rides up)
  prims.push({
    t: "hull",
    p: [64, 7.4, -58],
    faces: [
      [
        [-4, 0, -7],
        [-4, 0, 7],
        [0, 0.6, 7],
        [0, 0.6, -7],
      ],
      [
        [-4, 0, -7],
        [0, 0, -7],
        [0, 0, 7],
        [-4, 0, 7],
      ],
      [
        [0, 0, -7],
        [0, 0.6, -7],
        [0, 0.6, 7],
        [0, 0, 7],
      ],
      [
        [-4, 0, -7],
        [0, 0.6, -7],
        [0, 0, -7],
      ],
      [
        [-4, 0, 7],
        [0, 0, 7],
        [0, 0.6, 7],
      ],
    ],
    mat: Mat.Struct,
    topMat: Mat.Deck,
  });
  return {
    name: "plaza",
    size: 220,
    prims,
    lights,
    boards: { y: 16, hx: H + 1, hz: H + 1, h: 7 },
    spawns: [
      { p: [-85, 1.2, 0], yaw: 90 },
      { p: [85, 1.2, 45], yaw: -90 },
      { p: [0, 1.2, -88], yaw: 0 },
      { p: [0, 1.2, 88], yaw: 180 },
      { p: [-45, 1.2, -60], yaw: 45 },
      { p: [45, 1.2, 60], yaw: -135 },
      { p: [30, 6.2, -24], yaw: 270 },
      { p: [-36, 6.2, 24], yaw: 90 },
    ],
    weapons: [
      { p: [-74, 11.2, 80], kind: "missile" },
      { p: [0, 4.2, 24], kind: "rocket" },
      { p: [0, 1.2, 0], kind: "sonic" },
      { p: [72, 1.2, 92], kind: "plasma" },
      { p: [-70, 1.2, -82], kind: "gatling" },
      { p: [88, 1.2, 12], kind: "grenade" },
      { p: [-72, 1.2, -28], kind: "mine" },
      { p: [22, 1.2, -66], kind: "ram" },
    ],
    powerSpots: [
      [85, 9.2, -58],
      [-28, 1.2, 76],
      [-88, 1.2, 32],
      [48, 1.2, -85],
      [56, 1.2, -20],
    ],
    powers: ["repair", "shield", "invis"],
  };
}

// 7. ROAD KILL: a highway interchange at twilight, the biggest arena. A ground grid of roads (three each way)
// between four blocks (gas station, warehouses, truck depot, a warehouse with a roof ramp) and a warehouse strip
// along the walls; over it an east-west viaduct (8 m) and, crossing above it, the north-south flyover (14 m), whose
// unfinished section is THE OVERPASS GAP: a kicker over the construction site, a billboard catwalk (repair) beside
// it for the flyers. Wrecks and jersey barriers make the traffic.
function roadkill(): ArenaDef {
  // (shrunk from H 160 to 124, owner: "a good design, just too big": the blocks and lots moved in, the overpasses
  // and the gap kept their sizes)
  const H = 124;
  // container tints that read under the sodium light (blue / purple ones went near black)
  const BRIGHT = ["#d89a28", "#c86a2c", "#9aa0a8"];
  const prims: Prim[] = [floor(H * 2 + 8, H * 2 + 8), ...perimRect(H, H, 14, { ribs: 16 })];
  const lights: Light[] = [];
  // every block (x, z, w, d, h): the lamps on their fronts get fittings (roadkillDress.ts)
  const blocks: [number, number, number, number, number][] = [];
  const block = (w: number, d: number, h: number, o: Parameters<typeof building>[3], x: number, z: number) => {
    blocks.push([x, z, w, d, h]);
    // (roofs are roofing felt, not the decks' concrete; the roof tank is this arena's own: roadkillDress.ts)
    const b = building(w, d, h, { ...o, tank: false });
    b[0] = { ...b[0], topMat: Mat.Trim };
    return [...xf(b, x, 0, z), ...(o?.tank ? roofTank(x + (w > d ? w * 0.22 : 0), h, z + (w > d ? 0 : d * 0.22)) : [])];
  };
  // street lamps: high-pressure sodium, the lens in the lamp's colour (themes.ts lensTint)
  const SODIUM = "#ffb46e";
  const sodiumLamp = (ps: Prim[], ls: Light[], x: number, y: number, z: number, yaw: number) => {
    const post: Prim[] = [];
    lamp(post, ls, x, y, z, yaw, 8, SODIUM);
    ps.push(...post.map((p) => (p.mat === Mat.Glow ? { ...p, tint: SODIUM } : p)));
  };
  // the viaduct (8 m), x -92..92; at each end a platform with ramps down both ways along the wall (an overpass:
  // up either ramp at speed you carry straight on down the other, the viaduct joins from the side)
  const VE = 92;
  prims.push(...deck(0, 0, VE * 2, 18, 8, { span: 22, rails: ["n", "s"] }));
  for (const sx of [-1, 1]) {
    prims.push(...deck(sx * (VE + 7.5), 0, 15, 18, 8, { rails: [sx > 0 ? "e" : "w"], legs: false }));
    for (const sz of [-1, 1])
      prims.push(...ramp(sx * (VE + 7.5), sz * 29, sz > 0 ? 180 : 0, 14, 40, 8, { rails: true }));
  }
  // the flyover (14 m), wall to wall in z, with the crossing span over the viaduct and the gap at z 32..46
  const FY = 14,
    FE = H - 15;
  prims.push(...deck(0, -(FE + 12) / 2, 16, FE - 12, FY, { span: 22, rails: ["e", "w"], against: ["s"] }));
  prims.push({ t: "box", p: [0, FY - 0.6, 0], s: [16, 1.2, 24], mat: Mat.Struct, topMat: Mat.Deck });
  prims.push(
    ...railing(
      [
        [-7.7, -12],
        [-7.7, 12],
      ],
      FY,
    ),
    ...railing(
      [
        [7.7, -12],
        [7.7, 12],
      ],
      FY,
    ),
  );
  prims.push(...truss([0, FY - 1.2, -12], [0, FY - 1.2, 12], 1.4, 14));
  prims.push(...deck(0, 22, 16, 20, FY, { span: 16, rails: ["e", "w"] }));
  // kickers on both broken ends, the full deck width (no slot at the rails): northbound jumps the gap onto the north
  // span, southbound off the north span's end lands on the south kicker
  prims.push(...kicker(0, 29, 0, 1.6, 6, 16, FY));
  prims.push(...kicker(0, 49, 180, 1.6, 6, 16, FY));
  // (the pad is on the north span, southbound: the south span is 150 m, so the boosted flight (60-95 m) comes down on
  // it with room to spare. Northbound at z -30 it threw every car, even from a standstill at the pad, into the
  // flyover's end wall 75 m past the gap, in the air)
  prims.push(...pad(0, 82, 180, 10, 12, FY));
  prims.push(...deck(0, (FE + 46) / 2, 16, FE - 46, FY, { span: 22, rails: ["e", "w"], against: ["n"] }));
  for (const sz of [-1, 1]) {
    // the end decks (solid piers) against the wall with ramps down both ways along it: an overpass
    prims.push(...deck(0, sz * (FE + 7.5), 16, 15, FY, { legs: false }));
    for (const sx of [-1, 1])
      prims.push(...ramp(sx * 33, sz * (FE + 7.5), sx > 0 ? -90 : 90, 15, 50, FY, { rails: true }));
  }
  // the construction site under the gap: scaffolding, cones (jersey runs), a crane mast
  prims.push(...xf(scaffold(16, 16, 6), 0, 0, 39));
  for (const sx of [-1, 1])
    prims.push(
      ...jersey(
        [
          [sx * 17, 0, 28],
          [sx * 17, 0, 50],
        ],
        1,
        "#d87020",
      ),
    );
  prims.push(...xf(towerCrane(22, 24), -14, 0, 39));
  // the billboard catwalk beside the gap (repair, by air)
  prims.push({ t: "cyl", p: [18, 0, 56], r: 0.8, h: 17.6, seg: 10, mat: Mat.Rail });
  prims.push({ t: "box", p: [18, 17.8, 56], s: [9, 0.6, 6], mat: Mat.Rail, topMat: Mat.Deck });
  prims.push(
    ...railing(
      [
        [22.3, 53.4],
        [22.3, 58.6],
      ],
      18.1,
    ),
  );
  prims.push({ t: "box", p: [18, 22, 59.2], s: [14, 6, 0.4], mat: Mat.Glow, deco: true });
  prims.push(...plinth(2).map((p) => xf([p], 18, 18.1, 56)[0]));
  // blocks: NW gas station
  prims.push({ t: "box", p: [-40, 6.4, 40], s: [30, 0.8, 18], mat: Mat.Canopy, topMat: Mat.Canopy, tint: "#a09a94" });
  prims.push(...soffitLights(-40, 6.0, 40, 28, 16));
  for (const x of [-51, -29]) for (const z of [35, 45]) prims.push(...canopyColumn(x, z, 0.6, 6));
  for (const x of [-45, -35]) prims.push(...pumpIsland(x, 40));
  prims.push(...block(30, 16, 6, { awnings: ["s"] }, -40, 66));
  prims.push(...xf(billboardTower(10, 8, 4), -66, 0, 20, 45));
  // NE warehouses with an alley
  prims.push(...block(22, 48, 11, {}, 38, 52), ...block(22, 48, 13, { tank: true }, 68, 52));
  // SE truck depot
  prims.push(
    ...xf(
      containerStack(
        [
          [-18, -12, 0, 90],
          [-18, -12, 1, 90],
          [-18, -9, 0, 90],
          [8, 14, 0],
          [11.2, 14, 0],
          [11.2, 14, 1],
          [14, -20, 0, 30],
        ],
        13,
        BRIGHT,
      ),
      44,
      0,
      -44,
    ),
  );
  prims.push(...xf(tanker(), 34, 0, -24, 80));
  // SW warehouse with a roof ramp (roof 10)
  prims.push(...block(32, 32, 10, { parapet: false }, -46, -50));
  prims.push(...ramp(-56, -21.5, 180, 12, 25, 10, { rails: true, shape: "linear" }));
  // the outer strip of warehouses along the walls, flush with them and meeting at the corners, clear of the
  // overpass ramps' lanes (38 m of open ground below the flyover ramps' feet)
  const SX = H - 17; // side strips x SX..H
  for (const [x, z, w, d] of [
    [-(96 + H) / 2, (104 + H) / 2, H - 96, H - 104],
    [(96 + H) / 2, (104 + H) / 2, H - 96, H - 104],
    [-(96 + H) / 2, -(104 + H) / 2, H - 96, H - 104],
    [(96 + H) / 2, -(104 + H) / 2, H - 96, H - 104],
    [(SX + H) / 2, 82, H - SX, 44],
    [(SX + H) / 2, -82, H - SX, 44],
    [-(SX + H) / 2, -82, H - SX, 44],
    [-(SX + H) / 2, 82, H - SX, 44],
  ])
    prims.push(...block(w, d, 10 + ((x * 3 + z) & 3) * 2, { tank: (x + z) % 3 === 0 }, x, z));
  // deflectors where the wall lanes below the flyover ramps meet the corner warehouses
  for (const sx of [-1, 1])
    for (const sz of [-1, 1])
      prims.push(deflector(sx * 96, sz * H, sx > 0 ? (sz > 0 ? 180 : -90) : sz > 0 ? 90 : 0, 8));
  // cover in the open lots (it was wide open between the blocks): container pairs and a stack per lot
  for (const [x, z, yaw] of [
    [-80, 62, 90],
    [-80, -78, 90],
    [78, -80, 0],
    [62, 92, 90],
    [-30, 98, 90],
    [28, -92, 0],
  ])
    prims.push(
      ...xf(
        containerStack(
          [
            [0, 0, 0],
            [2.6, 0, 0],
            [0, 0, 1],
          ],
          x + z,
          BRIGHT,
        ),
        x,
        0,
        z,
        yaw,
      ),
    );
  // traffic: wrecks and barriers on the viaduct and the roads
  const R = rng(77);
  let wrecks = 0;
  const tints = ["#a83028", "#c8a030", "#8a8a90", "#d86a20", "#b8b4a8", "#c85030", "#a89060"];
  for (const [x, y, z, yaw, roll] of [
    [-54, 8, 0, 95, 0],
    [31, 8, 0, 265, 0],
    [70, 8, 0, 275, 0],
    [-85, 0, 31, 5, 0],
    [85, 0, -23, 170, 90],
    [-16, 0, -85, 85, 0],
    [20, 0, 85, 275, 0],
    [-85, 0, -62, 30, 180],
  ]) {
    const k = wrecks++;
    prims.push(...xf(wreck(tints[Math.floor(R() * tints.length)], roll, k % 3 === 1 && !roll, k + 1), x, y, z, yaw));
  }
  for (const [x0, z0, x1, z1] of [
    [-78, -15, -66, -15],
    [20, 15, 32, 15],
    [78, 23, 78, 37],
    [-78, -23, -78, -37],
  ])
    prims.push(
      ...jersey(
        [
          [x0, 0, z0],
          [x1, 0, z1],
        ],
        1,
      ),
    );
  // street lamps along the roads (both sides), sodium
  for (const k of [-70, -39, 39, 70])
    for (const r of [-92, 92]) {
      sodiumLamp(prims, lights, r - 9, 0, k, 90);
      sodiumLamp(prims, lights, k, 0, r - 9, 0);
    }
  for (const k of [-46, 46]) {
    sodiumLamp(prims, lights, k * 0.65, 0, -13, 0);
    sodiumLamp(prims, lights, -11, 0, k, 90);
  }
  prims.push(...lampFittings(H, blocks));
  // a boost ramp in the north-west lot: over the container stack, down beside the power-up
  prims.push(...boostRamp(-80, 43, 0, { launch: 18, tint: "#ffb43c" }));
  return {
    name: "roadkill",
    size: H * 2 + 10,
    prims,
    lights,
    boards: { y: 14, hx: H + 1, hz: H + 1, h: 7 },
    spawns: [
      { p: [-85, 1.2, -40], yaw: 0 },
      { p: [85, 1.2, 40], yaw: 180 },
      { p: [-50, 1.2, 92], yaw: 90 },
      { p: [40, 1.2, -85], yaw: -90 },
      { p: [-60, 1.2, -92], yaw: 90 },
      { p: [35, 1.2, 96], yaw: -90 },
      { p: [0, 1.2, -80], yaw: 0 },
      { p: [0, 1.2, 80], yaw: 180 },
    ],
    weapons: [
      // one thing on the flyover (owner: it had three): the catwalk's repair; the missile on the viaduct, the rocket up
      // the roof ramp, the plasma in the lane behind the viaduct's east ramps
      { p: [40, 9.2, 0], kind: "missile" },
      { p: [-46, 11.2, -50], kind: "rocket" },
      { p: [-40, 1.2, 40], kind: "sonic" },
      { p: [113, 1.2, 0], kind: "plasma" },
      { p: [74, 1.2, -24], kind: "gatling" },
      { p: [43, 1.2, -43], kind: "grenade" },
      { p: [0, 1.2, 18], kind: "mine" },
      { p: [86, 1.2, 86], kind: "ram" },
      // the biggest arena by half again: two more common weapons for its south-west and west streets
      { p: [-30, 1.2, -100], kind: "gatling" },
      { p: [-84, 1.2, 22], kind: "mine" },
    ],
    powerSpots: [
      [18, 19.3, 56],
      [-94, 1.2, -82],
      [53, 1.2, 52],
      [-85, 1.2, 85],
      [91, 1.2, -90],
    ],
    powers: ["repair", "shield", "invis"],
    theme: "roadkill",
  };
}

// 8. DUNGEON (Rush's Battle 8): a mossy stone vault under a low roof. A bottomless chasm splits it east-west; THE
// BROKEN BRIDGE crosses it in the middle, its span fallen in (jump it or fall). The safe ways round are the side
// colonnades under the U of the upper gallery (7 m) at the east and west ends. Ruined columns rise out of the chasm
// as stepping stones; a high stone beam under the roof crosses it (repair, by air). Arches, fallen drums and the
// glowing green blocks fill the floors.
function dungeon(): ArenaDef {
  const HX = 80,
    HZ = 60,
    CEIL = 24,
    CX = 60,
    CZ = 8;
  const prims: Prim[] = [
    ...floorHole(HX * 2 + 8, HZ * 2 + 8, -CX, CX, -CZ, CZ),
    ...perimRect(HX, HZ, CEIL + 2, { ribs: 10 }),
    { t: "box", p: [0, CEIL + 1, 0], s: [HX * 2 + 8, 2, HZ * 2 + 8], mat: Mat.Metal },
  ];
  // the chasm: bedrock walls down into the dark (Mat.Ice is this arena's rock), a green glow far below
  for (const sz of [-1, 1]) prims.push({ t: "box", p: [0, -24, sz * (CZ + 1)], s: [CX * 2, 44, 2], mat: Mat.Ice });
  for (const sx of [-1, 1]) prims.push({ t: "box", p: [sx * (CX + 1), -24, 0], s: [2, 44, CZ * 2 + 4], mat: Mat.Ice });
  for (const sz of [-1, 1])
    prims.push({
      t: "sweep",
      path: [
        [-CX, 0, sz * CZ],
        [CX, 0, sz * CZ],
      ],
      prof: rectProf(0.9, -0.05, 0.25, sz > 0 ? 0.3 : -0.3),
      shut: true,
      mat: Mat.Trim,
      deco: true,
    });
  // the upper gallery: north side and the east / west wings on arcades, ramps up from the south
  prims.push(
    ...deck(0, 49, 156, 22, 7, {
      // legs ~22 m apart, none in line with the bridge (one stood where the bridge ramp's side led)
      span: 22,
      against: ["n", "e", "w"],
      rails: [["s", 0.18, 0.42] as ["s", number, number], ["s", 0.58, 0.82] as ["s", number, number]],
    }),
  );
  for (const sx of [-1, 1]) {
    prims.push(
      ...deck(sx * 69, 10, 22, 56, 7, {
        span: 12,
        rails: [[sx > 0 ? "w" : "e", 0.3, 0.75] as ["w", number, number]],
        against: [sx > 0 ? "e" : "w", "s"],
      }),
    );
    prims.push(...ramp(sx * 66, -30, 0, 14, 24, 7, { rails: true }));
  }
  // the broken bridge: ramps up to 4 m, spans out over the chasm to the break (|z| < 5), lips at the break
  for (const sz of [-1, 1]) {
    prims.push(...ramp(0, sz * 24, sz > 0 ? 180 : 0, 10, 20, 4, { rails: true }));
    prims.push({ t: "box", p: [0, 3.4, sz * 9.5], s: [10, 1.2, 9], mat: Mat.Struct, topMat: Mat.Deck });
    for (const sx of [-1, 1])
      prims.push({ t: "box", p: [sx * 5.4, 4.45, sz * 9.5], s: [0.8, 0.9, 9], mat: Mat.Struct });
    prims.push(...kicker(0, sz * 6.5, sz > 0 ? 180 : 0, 1.2, 3, 8.4, 4));
    // the abutment wall at the lip (the passage under the span is a tunnel), the fallen arch's stub, the break
    prims.push(...bridgeHead(sz, 10, 5, 14, CZ, 4));
    // (the plinths; the guardians standing on them are dungeonDress's)
    for (const sx of [-1, 1])
      prims.push(
        ...xf(
          statue(6).filter((p) => p.t === "poly"),
          sx * 12,
          0,
          sz * 30,
        ),
      );
  }
  // (stones of the fallen span lodged on the ledges below)
  for (const [x, y, z, a, w] of [
    [3.4, -8.6, -6.4, 30, 3],
    [-2.6, -9.4, 6.3, 70, 2.6],
    [-1.2, -8.9, -6.7, -50, 1.6],
    [2.2, -9.8, 6.6, 15, 1.9],
  ])
    prims.push(block([x, y, z], [w, w * 0.5, w * 0.62], a, [a / 3, a / 5], { deco: true }));
  // kerbs (jersey runs) along the chasm's edge where a wall funnels you at it: beside each bridge ramp and at the
  // colonnade mouths
  for (const sz of [-1, 1])
    for (const [x0, x1] of [
      [-16, -5.6],
      [5.6, 16],
      [-60, -46],
      [46, 60],
    ])
      prims.push(
        ...jersey(
          [
            [x0, 0, sz * (CZ + 0.8)],
            [x1, 0, sz * (CZ + 0.8)],
          ],
          1,
          "#d4e0d4",
          true,
        ),
      );
  // deflectors in the corners the colonnades and the gallery run into
  prims.push(
    // (big at the south corners: down the wing ramps you faced the south wall 18 m on)
    deflector(-HX, -HZ, 0, 20),
    deflector(HX, -HZ, -90, 20),
    deflector(-HX, HZ, 90, 14),
    deflector(HX, HZ, 180, 14),
    deflector(-HX, HZ, 90, 14, 7),
    deflector(HX, HZ, 180, 14, 7),
  );
  // stepping stones: ruined columns rising out of the chasm
  for (const x of [-30, 30, -48])
    prims.push({
      t: "cyl",
      p: [x, -46, 0],
      r: 3.2,
      h: 47,
      seg: 14,
      mat: Mat.Struct,
      topMat: Mat.Struct,
      skin: "pillar",
    });
  // a low kicker on the south bank lined up on the ram's stone (x 30): a hop onto it and on across the chasm to the
  // north bank (it was only reached by wing; one way: a kicker on the far bank stood its lip in the landing)
  prims.push(...kicker(30, -(CZ + 2), 0, 0.7, 4, 7));
  // a boost ramp over the chasm, north to south, east of the bridge: a crossing that needs no run-up; it comes
  // down toward the south bank's power-up
  prims.push(...boostRamp(20, CZ + 9, 180, { launch: 18, tint: "#b46cff" }));
  // the high beam (12 m) under the roof, wall to gallery, a platform over the chasm
  prims.push({ t: "box", p: [-30, 11.4, -10], s: [4, 1.2, 100], mat: Mat.Struct, topMat: Mat.Deck });
  prims.push({ t: "box", p: [-30, 11.4, 0], s: [10, 1.2, 9], mat: Mat.Struct, topMat: Mat.Deck });
  prims.push(...plinth(2.5).map((p) => xf([p], -30, 12, 0)[0]));
  // floors: arches, ruined columns, fallen drums, glowing blocks, roof pillars
  prims.push(...xf(arch(10, 6, 3, 2.4), -38, 0, -32), ...xf(arch(10, 6, 3, 2.4, true), 30, 0, -32));
  prims.push(...xf(arch(10, 6, 3, 2.4), -42, 0, 24, 0), ...xf(ruinedColumn(1.6, 7, 3), 45, 0, 24));
  prims.push(...xf(ruinedColumn(1.6, 5, 5), -45, 0, -20), ...xf(ruinedColumn(1.6, 9, 8), 16, 0, -49));
  prims.push(...xf(fallenDrum(1.5, 6), 48, 0, -18, 30), ...xf(fallenDrum(1.5, 5), -20, 0, 22, 70));
  // (the first stood at -24, -40: on the line from the south spawn to the gatling, CPU drivers nosed into it)
  for (const [x, z] of [
    [-27, -46],
    [24, -40],
    [-12, -52],
    [38, 33],
    [-56, 31],
  ])
    prims.push({ t: "poly", p: [x, 0, z], pts: sq(2.4), h: 2.4, bevel: 0.25, mat: Mat.Glow, topMat: Mat.Glow });
  for (const x of [-36, 36]) prims.push(...column(x, -50, 2, CEIL));
  // pillars off the gallery's railed edges up to the beams (the gallery was a bare corridor: cover on it, and the
  // vault stands on something)
  for (const x of [-40, -20, 20, 40]) prims.push(...column(x, 39.6, 1, CEIL - 1.6 - 7, { y: 7 }));
  // the dressing and every lamp's fixture (deco only)
  const dress = dungeonDress(HX, HZ, CEIL, CX, CZ);
  prims.push(...dress.prims);
  return {
    name: "dungeon",
    size: 180,
    killY: -7,
    prims,
    lights: dress.lights,
    boards: { y: CEIL, hx: HX + 1, hz: HZ + 1, band: false },
    spawns: [
      { p: [-50, 1.2, -45], yaw: 45 },
      { p: [50, 1.2, -45], yaw: -90 },
      { p: [-20, 1.2, -50], yaw: 0 },
      { p: [15, 1.2, 40], yaw: 180 },
      { p: [-69, 8.2, 20], yaw: 180 },
      { p: [69, 8.2, 20], yaw: 180 },
      { p: [-40, 8.2, 49], yaw: 90 },
      { p: [70, 1.2, -5], yaw: 0 },
    ],
    weapons: [
      { p: [0, 8.2, 49], kind: "missile" },
      { p: [69, 8.2, 49], kind: "rocket" },
      { p: [-70, 1.2, 10], kind: "sonic" },
      { p: [0, 5.2, -11], kind: "plasma" },
      { p: [-35, 1.2, -22], kind: "gatling" },
      { p: [36, 1.2, 18], kind: "grenade" },
      { p: [70, 1.2, 28], kind: "mine" },
      { p: [30, 2.2, 0], kind: "ram" },
    ],
    powerSpots: [
      [-30, 13.2, 0],
      [-69, 8.2, 49],
      [18, 1.2, -32],
      [-35, 1.2, 30],
    ],
    powers: ["repair", "shield", "invis"],
  };
}

/** Octagon with apothem r, faces toward the axes. */
// 2. MELEE: an aircraft hangar. Office mezzanines (6 m) along the north and south walls on legs (garage bays under
// them), reached by long ramps up the east / west walls; a steel gantry bridge crosses the hangar between them,
// broken over the glowing blue pool in the middle: THE GAP. Above the gap hangs the overhead crane: its cab deck
// (repair) is only reachable by flying off the gantry's kickers. A parked jet and container stacks (one leaning
// container is a ramp onto the stack tops) make the ground floor's cover and hidden corners.
// (paint that survives the hangar's teal light: the stock container colours went near black in it)
// (used boxes: oxide red, navy, faded orange, dark green, grey, rust brown; muted so they sit in the teal light)
// (navy and green a stop lighter than they were: in the shade their sides went to black)
const MELEE_TINTS = ["#8c4434", "#526a8c", "#a8703c", "#56786a", "#8c9090", "#7a5a44"];
const FOOT_TINT = "#5c7078";
const TABLE_H = 1.3;
const CRATE_TINTS = ["#ffffff", "#e0d6c4", "#c8ccc0", "#f0e4d0", "#d4c8b0"];
function melee(): ArenaDef {
  const HX = 100,
    HZ = 70,
    MY = 6;
  const prims: Prim[] = [
    ...floorHole(HX * 2 + 8, HZ * 2 + 8, -30, 30, -9, 9),
    ...pool(-30, 30, -9, 9, 1.5, 9, { rampMat: Mat.Ramp }),
    // (a rib every second 4 m wall bay, on the bays' joints: data/textures.json melee "bay" / "plate" modules)
    // (the cove at the wall foot is dark painted steel: bare, it read as a pale kerb under the foot strip)
    ...perimRect(HX, HZ, 12, { mat: Mat.Brick, ribs: 8, ribGrid: 4 }).map((p) =>
      p.mat === Mat.Trim ? { ...p, tint: FOOT_TINT } : p,
    ),
  ];
  // mezzanines: wall to wall (their east / west ends meet the wall ramps)
  for (const sz of [1, -1]) {
    const x0 = -100,
      x1 = 100;
    const cz = sz * (HZ - 9);
    prims.push(
      ...deck((x0 + x1) / 2, cz, x1 - x0, 18, MY, {
        span: 13,
        against: [sz > 0 ? "n" : "s", "e", "w"],
        // inner-edge rails with gaps: drop-offs, the gantry (x -6..6) and the wall ramp stay open
        rails: (sz > 0
          ? [
              [-88, -52],
              [-22, -8],
              [8, 22],
              [40, 89.6],
            ]
          : [
              [-89.6, -40],
              [-22, -8],
              [8, 22],
              [52, 88],
            ]
        ).map(([a, b]) => [sz > 0 ? "s" : "n", (a - x0) / (x1 - x0), (b - x0) / (x1 - x0)] as ["s", number, number]),
      }),
    );
    // the long wall ramp: north one up the east wall (rising north), south one up the west wall (rising south)
    prims.push(...ramp(sz * 95, sz * 37, sz > 0 ? 0 : 180, 10, 30, MY, { rails: true }));
    // under the mezzanine behind the ramp's top: a closed store room (it was a nook cars wedged in)
    // (to the first leg in from the wall, so no slot is left between them)
    prims.push({ t: "box", p: [sz * 92.3, (MY - 1.2) / 2, sz * 61], s: [15.4, MY - 1.2, 18], mat: Mat.Brick });
    // deflectors in the corners: on the deck at both ends (a slide along the back wall is turned out, toward the
    // ramp at one end) and on the floor under its far end
    prims.push(
      deflector(-sz * 100, sz * 70, sz > 0 ? 90 : -90),
      deflector(-sz * 100, sz * 70, sz > 0 ? 90 : -90, 8, MY),
      // (the wall ramp's top faced the back wall 18 m on: this one spans its lane and turns you along the deck)
      deflector(sz * 100, sz * 70, sz > 0 ? 180 : 0, 16, MY),
    );
  }
  // the gantry bridge (x -6..6) from each mezzanine to the gap (|z| < 8), a kicker at each broken end
  for (const sz of [1, -1]) {
    const zEnd = sz * 8,
      zMez = sz * (HZ - 18);
    const len = Math.abs(zMez - zEnd);
    prims.push(
      ...deck(0, (zMez + zEnd) / 2, 12, len, MY, {
        span: 14,
        slab: 1,
        against: [sz > 0 ? "n" : "s"],
        // rails only over the pool: past it the sides are open lips, so a fast landing can veer off
        rails: (["e", "w"] as const).map((e) => [e, sz > 0 ? 0 : 0.75, sz > 0 ? 0.25 : 1] as ["e", number, number]),
      }),
    );
    // no boost pad: a flat-out car off a boosted kicker flew the whole far gantry into the mezzanine's back wall
    prims.push(...kicker(0, zEnd + sz * 3.5, sz > 0 ? 180 : 0, 1.1, 7, 10, MY));
  }
  // the overhead crane over the gap: rails along the long walls, a girder bridge (x -3..3) and the cab deck
  for (const sz of [1, -1])
    prims.push({ t: "box", p: [0, 16.4, sz * (HZ - 0.8)], s: [HX * 2, 1, 1.6], mat: Mat.Rail, deco: true });
  prims.push({ t: "box", p: [0, 16, 0], s: [4, 1.4, HZ * 2], mat: Mat.Rail, topMat: Mat.Rail });
  prims.push(
    ...truss([2.6, 15.3, -HZ], [2.6, 15.3, HZ], 1.6, 0.6),
    ...truss([-2.6, 15.3, -HZ], [-2.6, 15.3, HZ], 1.6, 0.6),
  );
  // the cab deck hangs beside the girder (east), its hoist block under the girder
  prims.push({ t: "box", p: [7.4, 14.6, 0], s: [10, 1.2, 9], mat: Mat.Rail, topMat: Mat.Deck });
  prims.push(
    ...railing(
      [
        [12.1, -4.2],
        [12.1, 4.2],
      ],
      15.2,
    ),
  );
  prims.push({ t: "box", p: [0, 14.2, 0], s: [4, 2.2, 3], mat: Mat.Prop, tint: "#d8a020" });
  prims.push(...plinth(2).map((p) => xf([p], 7.4, 15.2, 0)[0]));
  // the jet, west of the pool, nose east; its south wing is a route (the invis spot): a maintenance ramp up to the
  // wing's trailing edge (2.85 m, outboard of the tailplane), across the flat wing, off its leading edge forward
  prims.push(...xf(jet(), -58, 0, -5, -90));
  prims.push(...ramp(-71.4, -14.3, 90, 6, 14, 2.85, { rails: true }));
  // container stacks east of the pool: two rows two high, a leaning container as a ramp onto them
  prims.push(
    ...containerStack(
      [
        [0, 0, 0, 90],
        [0, 0, 1, 90],
        [0, 2.47, 0, 90],
        [0, 2.47, 1, 90],
        [0, 4.94, 0, 90],
        [0, 4.94, 1, 90],
        [16, 8, 0, 0],
        [-14, -18, 0, 90],
      ],
      7,
      MELEE_TINTS,
      true,
    ).map((p) => xf([p], 58, 0, 4)[0]),
  );
  // the leaning containers: their tops run from the floor up to the stack's south face (z 2.78) at 5.24 m
  const L = 12.2,
    th = dm.asin(5.24 / L),
    zTop = 4 - 1.225,
    zMid = zTop - (dm.cos(th) * L) / 2;
  // (three wide: two, 4.9 m, was a ramp only a car lined up dead straight could take; bots never did)
  for (const [x, ti] of [
    [56.8, 0],
    [59.27, 3],
    [61.74, 2],
  ] as const)
    prims.push(
      ...xf(
        container(MELEE_TINTS[ti], L, [-th / RAD, 0], 7 + ti),
        x,
        2.62 - dm.cos(th) * 1.3 - 1.3,
        zMid + dm.sin(th) * 1.3,
      ),
    );
  // crate piles as islands on the open floor (not in corners, where they made pockets); each crate collides as drawn
  // (the two that stood at -70, -36 and 70, 36 made way for the service ramps: they lay in the landing lanes)
  for (const [x, z, n] of [
    [-30, 44, 5],
    [30, -44, 5],
    [88, -30, 6],
    [-88, 30, 6],
  ]) {
    // wooden shipping crates (the layer is a whole crate face: no steel band across it), each its own weathering
    const pile = crates(n, 3, x * 7 + z).filter((p) => !(p.deco && p.mat === Mat.Rail));
    let k = 0;
    prims.push(
      ...xf(
        pile.map((p) => (p.mat === Mat.Prop2 ? { ...p, tint: CRATE_TINTS[(k++ + n) % CRATE_TINTS.length] } : p)),
        x,
        0,
        z,
      ),
    );
  }
  // fuel tanks by the walls
  for (const [x, z] of [
    [-90, -8],
    [90, 8],
  ])
    prims.push(
      // (painted steel plate, not the containers' corrugated sheet)
      ...[
        ...xf(tank(3.2, 6, "#e4e8e4"), x, 0, z),
        ...xf(tank(2.4, 4.5, "#e4e8e4"), x + (x > 0 ? 1 : -1), 0, z + (x > 0 ? 5.6 : -5.6)),
      ].map((p) => (p.mat === Mat.Prop ? { ...p, mat: Mat.Trim } : p)),
    );
  // service ramps on the open north-east and south-west floor (it was 70 x 35 m of nothing): a low tabletop to jump
  // along (east-west, clear landings both ways) and to take cover behind; a power-up on one, the grenade on the other
  for (const s of [1, -1]) {
    const cx = s * 46,
      cz = s * 36;
    prims.push({ t: "box", p: [cx, TABLE_H / 2, cz], s: [8, TABLE_H, 8], mat: Mat.Struct, topMat: Mat.Deck });
    for (const e of [1, -1]) prims.push(...ramp(cx + e * 8.5, cz, -e * 90, 8, 9, TABLE_H, { shape: "linear" }));
  }
  // pillars round the pool (hangar columns)
  for (const x of [-40, 40]) for (const z of [-26, 26]) prims.push(...column(x, z, 1.2, 12));
  // boost ramps over the pool, a loop: south to north on the west half (comes down on the power-up), north to
  // south on the east half
  prims.push(...boostRamp(-20, -14, 0, { launch: 17, tint: "#ff7a1e" }));
  prims.push(...boostRamp(16, 14, 180, { launch: 17, tint: "#ff7a1e" }));
  // (plinths under the legs and columns: the cove's dark steel)
  for (const [i, p] of prims.entries())
    if (p.t === "poly" && p.mat === Mat.Trim && p.deco && !p.tint) prims[i] = { ...p, tint: FOOT_TINT };
  return {
    name: "melee",
    size: 220,
    prims,
    boards: { y: 12, hx: HX + 1, hz: HZ + 1, h: 6 },
    spawns: [
      { p: [-85, 1.2, -38], yaw: 45 },
      { p: [85, 1.2, 38], yaw: -135 },
      { p: [-20, 1.2, -38], yaw: 0 },
      { p: [20, 1.2, 38], yaw: 180 },
      { p: [-60, 7.2, 61], yaw: 90 },
      { p: [60, 7.2, -61], yaw: -90 },
      { p: [-85, 1.2, 40], yaw: 135 },
      { p: [85, 1.2, -40], yaw: -45 },
    ],
    weapons: [
      { p: [0, 7.2, -40], kind: "plasma" },
      { p: [35, 7.2, 61], kind: "rocket" },
      { p: [0, -0.3, 0], kind: "sonic" },
      { p: [-20, 7.2, -61], kind: "missile" },
      { p: [88, 1.2, -8], kind: "mine" },
      { p: [58, 6.4, 6.5], kind: "ram" },
      { p: [-40, 1.2, 61], kind: "gatling" },
      { p: [-46, TABLE_H + 1.2, -36], kind: "grenade" },
    ],
    powerSpots: [
      [7.4, 16.4, 0],
      [-61, 4.05, -14.3],
      [40, 1.2, -60],
      [46, TABLE_H + 1.2, 36],
      [-20, 1.2, 15],
    ],
    powers: ["repair", "shield", "invis"],
  };
}

const octo = (r: number): P2[] =>
  Array.from({ length: 8 }, (_, i) => {
    const a = ((i + 0.5) / 8) * Math.PI * 2;
    const rv = r / dm.cos(Math.PI / 8);
    return [dm.sin(a) * rv, dm.cos(a) * rv] as P2;
  });

export const BATTLE_ARENAS: Record<string, ArenaDef> = {
  stadium: stadium(),
  melee: melee(),
  tundra: tundra(),
  atomic: atomic(),
  downtown: downtown(),
  plaza: plaza(),
  roadkill: roadkill(),
  dungeon: dungeon(),
  hirise: hirise(),
};
