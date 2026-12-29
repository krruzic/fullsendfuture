// The battle arenas (docs/arenas.md has the design notes and flow sketches): Rush 2049's eight battle arenas,
// redesigned for wings and 2-4 players from the modular kit (kit.ts) and themed set pieces (props.ts). Each has 8
// spawns, all 8 weapons and the three power-ups on spots (the repair somewhere hard, often by air).
import { atomicCore, bridgeSteel } from "./atomicCore.ts";
import { ATOMIC_OOZE, oozeFilm } from "./ooze.ts";
import { RESPAWNS } from "./respawns.ts";
import { station } from "./station.ts";
import { STATUE, TREE } from "./models/downtown.ts";
import * as dm from "../dmath.ts";
import { Mat, boostPad, profile, type ArenaDef, type Prim } from "../arena.ts";
import type { WeaponKind } from "../tuning.ts";
import {
  ARCH_X,
  cornerPines,
  snowPine,
  tundraFittings,
  tundraIcicles,
  tundraRoofSnow,
  tundraStation,
} from "./tundraDeco.ts";
import {
  gallery,
  HUMP,
  humpBridge,
  inRun,
  inRunPad,
  RIVER,
  rimFittings,
  riverGround,
  tableFront,
  TUNNEL,
} from "./tundraRiver.ts";
import { iceArch } from "./tundraArch.ts";
import { tundraDress } from "./tundraDress.ts";
import { booth, stationWalls } from "./tundraWalls.ts";
import { drift, lakeShore, tundraYard } from "./tundraYard.ts";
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
import { PLAZA_POST, PLAZA_TREES, plazaBenches, plazaTrunks } from "./plazaGreen.ts";
import { SEDAN } from "./models/hirise.ts";
import { downtownWall, wallAt, wallLamps } from "./downtownWall.ts";
import { dungeonDress } from "./dungeonDress.ts";
import { arch, block, bridgeHead, galleryRib } from "./dungeonStone.ts";
import {
  bracketLamp,
  canopyColumn,
  girders,
  hammerhead,
  lampFittings,
  OPEN_RAILS,
  openRail,
  portal,
  pumpIsland,
  roofTank,
  soffitLights,
  spanDeck,
  tanker,
  wreck,
  structureDetail,
} from "./roadkillDress.ts";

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
/** The strips on the hoop's run-ups push up to this (m/s): any run flies the same line through the ring. */
const STADIUM_RUN = 30;
/** The Stadium's hoop: centre, inner / outer radius, half depth (the view and the tools read it). */
export const HOOP = { x: 0, y: 12.5, z: 40, ri: 7, ro: 8.1, rim: 8.95, hw: 0.8 };
/**
 * The crown on the bunker's roof (height y, from its south edge z0): the hoop line's last 25 m, a 9 m strip that climbs
 * gently and then harder to its lip, with flanks sloping down to the roof so the east-west crossing goes over it.
 */
function crown(z0: number, y: number): Prim[] {
  const W = 4.5,
    S = [
      [z0, 0, 0],
      [CROWN.knee, CROWN.kneeH, 5],
      [CROWN.lip, CROWN.lipH, 8],
    ];
  const out: Prim[] = [];
  for (let i = 0; i < 2; i++) {
    const [za, ha, fa] = S[i],
      [zb, hb, fb] = S[i + 1];
    const A = [-W, ha, za] as P3,
      B = [W, ha, za] as P3,
      C = [W, hb, zb] as P3,
      D = [-W, hb, zb] as P3,
      A0 = [-W - fa, 0, za] as P3,
      B0 = [W + fa, 0, za] as P3,
      C0 = [W + fb, 0, zb] as P3,
      D0 = [-W - fb, 0, zb] as P3;
    const look = { mat: Mat.Struct, topMat: Mat.Ramp, skin: "ramp" };
    const base: P3 = [0, y, 0];
    out.push({
      t: "hull",
      p: base,
      faces: ha
        ? [
            [A, B, C, D],
            [B, B0, C0, C],
            [A0, A, D, D0],
            [D, C, C0, D0],
            [A, A0, B0, B],
            [A0, D0, C0, B0],
          ]
        : [
            [A, B, C, D],
            [B, C0, C],
            [A, D, D0],
            [D, C, C0, D0],
            [A, D0, C0, B],
          ],
      ...look,
    });
    if (i === 1) {
      // (an arrow strip up the last climb: from the roof it makes the jump out of a crawl)
      const t = 0.05,
        w = W - 0.5;
      const top = (z: number, dy: number): P3[] => {
        const h = ha + ((hb - ha) * (z - za)) / (zb - za) + dy;
        return [
          [-w, h, z],
          [w, h, z],
        ];
      };
      const [p0, p1] = top(za + 0.4, t),
        [q0, q1] = top(zb - 0.4, t),
        [r0, r1] = top(za + 0.4, -0.1),
        [s0, s1] = top(zb - 0.4, -0.1);
      out.push({
        t: "hull",
        p: base,
        faces: [
          [p0, p1, q1, q0],
          [r0, r1, s1, s0],
          [p0, p1, r1, r0],
          [q0, q1, s1, s0],
          [p0, q0, s0, r0],
          [p1, q1, s1, r1],
        ],
        surf: Surface.Pad,
        launch: STADIUM_RUN,
        mat: Mat.Boost,
      });
      const e = 13.8;
      const E = [-W - 2, 0, e] as P3,
        F = [W + 2, 0, e] as P3;
      out.push({
        t: "hull",
        p: base,
        faces: [
          [D, C, F, E],
          [C, C0, F],
          [D, E, D0],
          [D, D0, C0, C],
          [D0, E, F, C0],
        ],
        ...look,
      });
    }
  }
  return out;
}
/** A sloping slab from (z0, y0) up to (z1, y1), hw m either side of x 0, open underneath. */
function bridge(z0: number, y0: number, z1: number, y1: number, hw: number): Prim[] {
  const T = 0.55;
  const ring = (z: number, y: number): P3[] => [
    [-hw, y, z],
    [hw, y, z],
    [hw, y - T, z],
    [-hw, y - T, z],
  ];
  const a = ring(z0, y0),
    b = ring(z1, y1);
  const side = (i: number): P3[] => [a[i], a[(i + 1) % 4], b[(i + 1) % 4], b[i]];
  return [
    {
      t: "hull",
      p: [0, 0, 0],
      faces: [a, b, side(0), side(1), side(2), side(3)],
      mat: Mat.Struct,
      topMat: Mat.Ramp,
      skin: "ramp",
    },
    ...[-1, 1].map((sx): Prim => ({
      t: "sweep",
      path: [
        [sx * hw, y0, z0],
        [sx * hw, y1, z1],
      ],
      prof: rectProf(0.28, -0.7, 0.12, -sx * 0.14),
      shut: true,
      mat: Mat.Trim,
      deco: true,
      skin: "edge",
    })),
  ];
}
const CROWN = { knee: 1.5, kneeH: 1.9, lip: 10.5, lipH: 3.4 };

/** The hoop's steel: a channel ring (its trough takes the LED band), a tube round it on lattice struts, two legs with rakers. */
function hoop(): Prim[] {
  const { x, y, z, ri, ro, rim, hw } = HOOP;
  const steel = { mat: Mat.Rail, tint: "#d8dce4" };
  const dark = { mat: Mat.Prop, tint: "#8a909c" };
  const out: Prim[] = [
    {
      t: "lathe",
      p: [x, y, z],
      prof: [
        [ri + 0.14, -hw + 0.14],
        [ri, -hw + 0.14],
        [ri, -hw],
        [ro, -hw],
        [ro, hw],
        [ri, hw],
        [ri, hw - 0.14],
        [ri + 0.14, hw - 0.14],
        [ri + 0.14, -hw + 0.14],
      ],
      seg: 64,
      tilt: [90, 0],
      ...dark,
    },
    {
      t: "lathe",
      p: [x, y, z],
      prof: [
        [rim - 0.16, -0.16],
        [rim + 0.16, -0.16],
        [rim + 0.16, 0.16],
        [rim - 0.16, 0.16],
        [rim - 0.16, -0.16],
      ],
      seg: 48,
      tilt: [90, 0],
      ...steel,
    },
  ];
  // lattice between the ring and the tube, a zigzag
  const n = 48;
  for (let i = 0; i < n; i++) {
    const a = ((i + 0.5) / n) * 360,
      m = (ro + rim) / 2 - 0.05;
    const w = (Math.PI * 2 * m) / n,
      h = rim - ro;
    out.push({
      t: "box",
      p: [x + dm.sin(a * RAD) * m, y + dm.cos(a * RAD) * m, z],
      s: [0.14, dm.hypot(w, h), 0.14],
      tilt: [0, -a + (i % 2 ? 1 : -1) * (dm.atan2(w, h) / RAD)],
      ...steel,
    });
  }
  for (const s of [-1, 1]) {
    const lx = x + s * (rim + 0.75);
    out.push(
      // the leg, its foot, the two collars that hold the ring, a cap
      { t: "box", p: [lx, (y + 1.6) / 2, z], s: [0.9, y + 1.6, 1.3], ...steel },
      { t: "poly", p: [lx, 0, z], pts: rect(2.4, 3.2), h: 0.6, bevel: 0.2, mat: Mat.Struct, topMat: Mat.Struct },
      { t: "box", p: [x + s * (ro + 0.7), y - 1.1, z], s: [1.5, 0.4, 1], ...dark },
      { t: "box", p: [x + s * (ro + 0.7), y + 1.1, z], s: [1.5, 0.4, 1], ...dark },
      { t: "box", p: [lx, y + 1.7, z], s: [1.2, 0.24, 1.6], ...dark },
    );
    // a raker outward, the web plate under it and its foot
    const h = 8.5,
      run = 3.8;
    out.push(
      {
        t: "box",
        p: [lx + (s * run) / 2, h / 2, z],
        s: [0.4, dm.hypot(h, run), 0.5],
        tilt: [0, (s * dm.atan2(run, h)) / RAD],
        ...steel,
      },
      {
        t: "poly",
        p: [lx + s * (run / 2), 0.3, z],
        pts: rect(run, 0.24),
        h: 2.2,
        ...dark,
      },
      {
        t: "poly",
        p: [lx + s * run, 0, z],
        pts: rect(1.5, 1.8),
        h: 0.5,
        bevel: 0.15,
        mat: Mat.Struct,
        topMat: Mat.Struct,
      },
    );
  }
  return named("hoop", out);
}

function stadium(): ArenaDef {
  const R = 110;
  const prims: Prim[] = [floorDisc(R), ...perimRing(R, 10, 32, { cove: 1.4, ribs: 30 })];
  // outer track kickers, all counter-clockwise (a loop of jumps)
  // (aimed in from the tangent, so the flight ends on the track and not in the perimeter wall: 12 deg the small ones; 28 the
  // big ones, 2.4 m with a full boost pad before them: 70-90 m of flight past the next deck's front)
  [22.5, 67.5, 112.5, 157.5, 202.5, 247.5, 292.5, 337.5].forEach((a, i) => {
    const [x, z] = pol(80, a);
    const yaw = a + 90 + (i % 2 === 0 ? 28 : 12);
    prims.push(...kicker(x, z, yaw, i % 2 === 0 ? 2.4 : 2, 13, 11));
    if (i % 2 === 0) prims.push(...pad(x - dm.sin(yaw * RAD) * 15, z - dm.cos(yaw * RAD) * 15, yaw, 9, 12));
  });
  // four grandstand decks against the wall (6 m), ramps up from the track (counter-clockwise), a lip in the middle
  // of the inner rail for a glide to the hoop; the bays under them are cover
  // (back edge on the wall: a lane behind the back legs snagged cars sliding along the wall)
  for (const a of [0, 90, 180, 270]) {
    const [x, z] = pol(101.5, a);
    const local: Prim[] = [
      ...deck(0, 0, 26, 17, 6, {
        // legs only at the corners: the bay's mouth is open
        span: 24,
        against: ["s", "e"],
      }),
      ...ramp(23, -0.4, -90, 16, 20, 6),
      ...plinth(3).map((p) => xf([p], 0, 6, 3)[0]),
    ];
    prims.push(...xf(local, x, 0, z, a + 180));
  }
  // tyre walls: a gate to aim through on the south run-up to the hoop (r 62), and along the flanks of the landing slope
  // north of it; open floor everywhere else
  for (const sx of [-1, 1]) {
    prims.push(...xf(tyreWall(8.4, 3), sx * 14.5, 0, -62, -sx * 20));
    prims.push(...xf(tyreWall(8.4, 3), sx * 8, 0, 54, 90));
  }
  // the bunker: an octagon of thick walls (doors north, south-east and south-west), roof deck at 5 m, ramps up east,
  // west and south
  const BR = 13,
    BH = 5;
  for (let i = 0; i < 8; i++) {
    const a = i * 45;
    if (a === 0 || a === 135 || a === 225) continue;
    const [x, z] = pol(BR, a);
    prims.push({ t: "box", p: [x, (BH - 0.6) / 2, z], s: [11.2, BH - 0.6, 1.6], yaw: a, mat: Mat.Wall });
    prims.push(
      ...xf([{ t: "poly", p: [0, 0, 0], pts: rect(11.4, 2.3), h: 0.5, bevel: 0.2, mat: Mat.Trim }], x, 0, z, a),
    );
  }
  prims.push({ t: "poly", p: [0, BH - 0.6, 0], pts: octo(BR + 1.2), h: 0.6, mat: Mat.Struct, topMat: Mat.Deck });
  prims.push({ t: "poly", p: [0, BH - 0.62, 0], pts: octo(BR + 1.5), h: 0.3, bevel: 0.1, mat: Mat.Trim, deco: true });
  const AP = BR + 1.2,
    SR = 36,
    SL = 21.5;
  prims.push(
    ...ramp(-AP - 12, 0, 90, 11.8, 24, BH),
    ...ramp(AP + 12, 0, -90, 11.8, 24, BH),
    // THE LINE through the hoop, both ways: from the south a straight strip, a ramp up to the roof and a crown over it that
    // goes on at nearly the same slope (a crest there threw fast cars over the lip), steeper at the end
    // (its upper part is a bridge: a car drives under it from one side of the bunker to the other)
    ...ramp(0, -AP - SR + SL / 2, 0, 11.8, SL, (BH * SL) / SR, { shape: "linear" }),
    ...bridge(-AP - SR + SL, (BH * SL) / SR, -AP, BH, 5.9),
    ...pad(0, -AP - SR - 6.5, 0, 9, 12, 0, STADIUM_RUN),
    ...crown(-AP, BH),
    ...pad(0, 84.5, 180, 11, 12, 0, STADIUM_RUN),
  );
  // THE HOOP (plane facing z): a steel ring on two legs, high enough to drive under; the repair floats in its opening.
  // Its LED band lies in the channel of the inner face, lit strips on both faces (src/view/stadiumHoop.ts)
  prims.push(...hoop());
  // the landing: the north kicker (it launches south through the hoop) with a slope up its back, so a car coming
  // north through the hoop comes down on a slope wherever it lands
  prims.push(...kicker(0, 68, 180, 5, 20, 14));
  prims.push(...ramp(0, 50, 0, 14, 16, 5, { shape: "linear" }));
  // wreck piles and tyre stacks in the infield quarters
  for (const [a, d, kind] of [
    [62, 52, 0],
    [242, 52, 1],
  ]) {
    const [x, z] = pol(d, a);
    // (burnt-out shells, tools/props.ts: one on its wheels, the other on its roof across it)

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
  prims.push(...boostRamp(-16, 34, 180, { tint: STADIUM_ACCENT }), ...boostRamp(16, -34, 0, { tint: STADIUM_ACCENT }));
  const spawns = [0, 45, 90, 135, 180, 225, 270, 315].map((a) => {
    const [x, z] = pol(70, a + 22.5);
    return { p: [x, 1.2, z] as P3, yaw: a + 22.5 + 90 };
  });
  const weapons: Spot[] = [
    { p: at(99, 0, 7.2), kind: "missile" },
    { p: at(99, 180, 7.2), kind: "rocket" },
    { p: [0, 1.2, 0], kind: "sonic" },
    { p: at(99, 270, 7.2), kind: "plasma" },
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
    powerReach: [HOOP.ri - 1],
    powerSpots: [[HOOP.x, HOOP.y, HOOP.z], at(99, 90, 7.2), [46, 1.2, 0], [-46, 1.2, 0], at(70, 225, 1.2)],
    powers: ["repair", "shield", "invis"],
  };
}

// 3. TUNDRA: a winter-games hall under the open sky. A frozen river (a 48 m trough, 2 m deep, its banks slopes you
// drive anywhere, a banked bowl at each end; tundraRiver.ts) splits it east-west, crossed by two hump bridges. THE SKI
// JUMP: a long ramp up the south wall to a 12 m tower, the in-run down to a take-off lip at the river, and a landing
// hill on the far bank that is itself a launch back the other way. A tunnel goes through the in-run and a gallery under
// the landing hill's head, so both banks can be raced end to end. A quarter-pipe on the east wall, an ice arch over the
// river (repair), two frozen lakes, a research station (domes, mast) in the north-west.
function tundra(): ArenaDef {
  const HX = 120,
    HZ = 88;
  const prims: Prim[] = [
    ...riverGround(HX, HZ),
    ...rimFittings(),
    ...perimRect(HX, HZ, 10, { ribs: 0 }),
    ...stationWalls(HX, HZ),
    ...humpBridge(-60),
    ...humpBridge(60),
  ];
  // the ski jump: tower (12 m, solid: bots wedged among its legs), the access ramp along the south wall, the in-run
  // (the tunnel through it), the take-off, the landing hill
  // (to the south wall, its access ramp as wide as the room beside it, and a deflector across the tower top's far
  // corner: up the in-run at speed you used to meet the rail head-on 14 m on; now you're turned onto the access ramp)
  prims.push(...deck(0, -78.5, 16, 19, 12, { legs: false }));
  prims.push(...ramp(34, -81.25, -90, 13.5, 52, 12));
  // (low: a car cresting the access ramp at speed flies over it and off the open west lip)
  prims.push(deflector(-8, -88, 0, 12, 12, 0.8));
  prims.push(...inRun());
  // (rolling down it a car reached the lip at 20 m/s, not enough for the river: a strip down its west lane, the
  // east one left to climb)
  prims.push(...inRunPad());
  // the take-off is a table: its front is a ramp down into the river (a landing slope for a short jump, and the
  // way up from the ice onto the in-run: river -> take-off -> in-run -> tower -> access ramp is a loop); its foot
  // stands on the line of the bank's
  prims.push(...tableFront());
  prims.push(...gallery(), ...ramp(0, 47, 180, 16, 32, 6));
  prims.push(...plinth(2.5).map((p) => xf([p], 0, 12, -76)[0]));
  // judges' booth beside the take-off (cover, a landmark)
  prims.push(...deck(-20, -36, 8, 8, 6, { legs: false, rails: ["n", "e", "s", "w"] }));
  prims.push(...booth(-20, 6, -36));
  // the quarter-pipe on the east wall (north part); its south end is a quarter horn, so the lane up the wall past the
  // river's end runs onto it
  const QZ = 46;
  prims.push({
    t: "ramp",
    p: [113.5, 0, (QZ + HZ) / 2],
    w: HZ - QZ,
    d: 13,
    h: 10,
    shape: "qpipe",
    yaw: 90,
    mat: Mat.Struct,
    topMat: Mat.Ramp,
  });
  prims.push({
    t: "lathe",
    p: [120, 0, QZ],
    prof: Array.from({ length: 11 }, (_, i): P2 => [13 * (1 - i / 10), 10 * profile("qpipe", i / 10)]),
    seg: 10,
    a0: 180,
    a1: 270,
    mat: Mat.Struct,
    topMat: Mat.Ramp,
  });
  // the ice arch over the river east of the jump (repair, off the boost ramp or by wing)
  // (this is what collides; what is drawn is the ice round it: tundraArch.ts)
  const solid = { mat: Mat.Ice, topMat: Mat.Ice, ghost: true, tag: "arch" };
  prims.push({ t: "box", p: [ARCH_X, 6.4, 0], s: [9, 1.2, 38], ...solid });
  prims.push(...iceArch(ARCH_X));
  for (const sz of [-1, 1])
    prims.push({
      t: "poly",
      // (on the banks' slopes: clear of the bed and of the lanes along the rims)
      p: [ARCH_X, -2.4, sz * 15.6],
      pts: ngon(6, 3),
      h: 8.4,
      inset: 1,
      ...solid,
    });
  prims.push(...plinth(2.2).map((p) => xf([p], ARCH_X, 7, 0)[0]));
  // boost ramps, both right over the river: off the north field onto the ice arch (the repair; flat out you clear it),
  // and south to north west of the jump, down between the lake and the drift
  prims.push(...boostRamp(ARCH_X, 58, 180, { tint: "#ff5a3c" }));
  prims.push(...boostRamp(-36, -44, 0, { tint: "#ff5a3c" }));
  // frozen lakes with spires at the edge that is nobody's lane, and pines
  for (const [x, z, seed] of [
    [-60, 53, 3],
    [60, -53, 9],
  ])
    // (an uneven shoreline: they read as rectangles from the tower and the air)
    prims.push({ t: "poly", p: [x, 0, z], pts: lakeShore(21, 13, seed), h: 0.08, surf: Surface.Ice, mat: Mat.Ice });
  // (each spire collides as drawn)
  prims.push(...xf(iceSpires(6, 5, 7, 9), 84, 0, -54));
  const R = rng(4);
  for (const [x, z] of [
    [-72, -44],
    [-60, -48],
    [44, 48],
    [48, 76],
    [76, -36],
  ])
    prims.push(...xf(snowPine(7 + R() * 5, Math.round(x + z)), x, 0, z));
  // the research station (north-west): domes (insulated skin), container huts, a mast
  const skin = (ps: Prim[]) => ps.map((p) => (p.mat === Mat.Prop ? { ...p, mat: Mat.Canvas } : p));
  prims.push(...xf(skin(dome(6.5, 1.5, 24)), -100, 0, 68), ...xf(skin(dome(5, 1.2, 20)), -81, 0, 72));
  prims.push(...xf(container("#ffffff"), -100, 0, 52, 90), ...xf(container("#f0e4d8"), -100, 2.62, 52, 90));
  // dressing (deco: src/sim/arenas/tundraDeco.ts): the fittings that carry the lamps, icicles, the station's details
  prims.push(...tundraFittings(), ...tundraIcicles(), ...tundraStation(), ...tundraRoofSnow(), ...tundraDress());
  prims.push({ t: "cyl", p: [-88, 0, 60], r: 0.6, h: 22, seg: 8, mat: Mat.Rail });
  prims.push(...truss([-88, 22, 60], [-80, 22, 60], 0.8, 0.8));
  // snow humps (low and long, a slope on every side: a taller one rolled cars at 20 m/s)
  prims.push(...xf(drift(18, 13, 0.9, 4), -60, 0, -63), ...xf(drift(18, 13, 0.9, 5), 60, 0, 58));
  // the yard (src/sim/arenas/tundraYard.ts): rig, pipeline, snowcats and sledges, tanks, drifts, cut ice, a mast
  prims.push(...tundraYard());
  // deflectors in the open corners
  prims.push(deflector(-HX, HZ, 90), deflector(-HX, -HZ, 0), deflector(HX, -HZ, -90));
  prims.push(
    ...cornerPines([
      [-HX, HZ, 1, -1],
      [-HX, -HZ, 1, 1],
      [HX, -HZ, -1, 1],
    ]),
  );
  return {
    name: "tundra",
    rink: true,
    size: 250,
    prims,
    boards: { y: 10, hx: HX + 1, hz: HZ + 1, h: 6 },
    spawns: [
      { p: [-100, 1.2, -48], yaw: 90 },
      { p: [100, 1.2, 38], yaw: -90 },
      { p: [-36, 1.2, -68], yaw: 0 },
      { p: [46, 1.2, 64], yaw: 180 },
      { p: [-100, 1.2, 33], yaw: 90 },
      { p: [100, 1.2, -63], yaw: -90 },
      { p: [-30, 1.2, 74], yaw: 180 },
      { p: [20, 1.2, -44], yaw: 0 },
    ],
    weapons: [
      { p: [0, 13.2, -76], kind: "missile" },
      { p: [0, 7.2, 20], kind: "rocket" },
      { p: [-90.5, 1.2, 70], kind: "sonic" },
      // on the ice arch: off the boost ramp north of the river, or by wing
      { p: [ARCH_X, 8.2, 0], kind: "plasma" },
      { p: [-60, 1.2 + HUMP, 0], kind: "gatling" },
      { p: [-30, 1.2 - RIVER.deep, 0], kind: "grenade" },
      { p: [60, 1.2 + HUMP, 0], kind: "mine" },
      { p: [60, 1.2, -53], kind: "ram" },
    ],
    powerSpots: [
      [2, 1.2, 79],
      [-92, 1.2 - RIVER.deep, 0],
      [100, 1.2, 68],
      [-70, 1.2, -70],
      [92, 1.2 - RIVER.deep, 0],
      [0, 1.2, TUNNEL.z],
    ],
    powers: ["repair", "shield", "invis"],
  };
}

// 4. ATOMIC: a reactor plant at night. The middle is the open reactor shaft (fall in and you're gone: no
// railing, a lit kerb and hazard paint mark it), the yard's wall is a bowl you wall-ride (ATOMIC_BOWL); four bridge ramps climb over it to the APEX, a platform on the glowing core column (power-ups, like
// Rush). From the apex you glide out over the core in any direction to four pads on pylons (repair on one). Two
// cooling towers and two tank farms that leak ooze (it burns) break up the outer ring; kickers aim at the pads.
const RIM_KERB = 0.09;
/** The lamps on the shaft's kerb (src/view/edgeMarks.ts draws them): a line of light in 2 m lengths round all eight sides,
 * broken by a beacon at each corner and half way along, a marker between those. All of it burns by day too. */
function atomicRimLamps(PIT: number): Prim[] {
  const out: Prim[] = [];
  const r = PIT + 0.24,
    side = 2 * r * dm.tan(Math.PI / 8),
    RED = "#ff5220";
  const lamp = (u: number, a: number, turned: number, kind: "marker" | "beacon" | "bar", s: P3, size = 1): Prim => {
    const [x, z] = turn(u, r, a);
    const fixture = { kind, size, edge: 0.3, drop: RIM_KERB, pulse: kind === "beacon", always: true };
    return { t: "box", p: [x, RIM_KERB, z], s, yaw: a + turned + 180, tint: RED, deco: true, fixture };
  };
  // (half of what stands at each quarter of a side, from corner to corner)
  const half = [0.3, 0.27, 0.24, 0.27, 0.3];
  for (let i = 0; i < 8; i++) {
    const a = i * 45;
    const beacon = (u: number, turned: number) => out.push(lamp(u, a, turned, "beacon", [0.48, 0.37, 0.48], 1.2));
    beacon(side / 2, 22.5);
    beacon(0, 0);
    for (const u of [-side / 4, side / 4]) out.push(lamp(u, a, 0, "marker", [0.54, 0.11, 0.2]));
    for (let k = 0; k < 4; k++) {
      const u0 = (k / 4 - 0.5) * side + half[k],
        u1 = ((k + 1) / 4 - 0.5) * side - half[k + 1];
      for (const t of [0.25, 0.75]) out.push(lamp(u0 + (u1 - u0) * t, a, 0, "bar", [1.96, 0.12, 0.26]));
    }
  }
  return out;
}

/** Atomic's shaft dressing (deco: drawn and baked, nothing collides; cars are gone at killY): a steel liner on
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
    out.push(face(PIT - 0.08, -23.2, side, 41.6, 0.16, Mat.Brick, { skin: "shaft liner" }));
    // ring beams every 8 m, a lit strip tucked under each (the shaft's own light, level by level)
    for (const y of [-6, -14, -22, -30, -38]) {
      out.push(face(PIT - 0.35, y, side - 0.3, 0.7, 0.7, Mat.Trim, { skin: "shaft beam" }));
      out.push(face(PIT - 0.3, y - 0.45, side - 1.6, 0.14, 0.3, Mat.Glow));
    }
    // corner ribs
    const [cx, cz] = pol((PIT - 0.25) / cv, a + 22.5);
    out.push({
      t: "box",
      p: [cx, -23, cz],
      s: [0.7, 42, 0.7],
      yaw: a + 22.5,
      mat: Mat.Rail,
      skin: "shaft beam",
      deco: true,
    });
    // the service gallery at -14: grating on brackets
    out.push(face(PIT - 1.15, -13.75, side - 0.9, 0.2, 1.7, Mat.Struct, { topMat: Mat.Deck, skin: "bridge" }));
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

/** The bowl round the yard: a bank from the floor at `foot` up to the lip at `lip`, its curve tightening from
 * radius `r0` at the floor to `r1` at `top` degrees, then straight for `run` m; a slippery flared cap over the lip.
 * Cars ride it (Surface.Bank). `prof`: (radius, height) from the foot to the lip. */
export const ATOMIC_BOWL = (() => {
  const r0 = 18,
    r1 = 8.5,
    top = 81,
    run = 1.2,
    lip = 122,
    n = 14;
  const pts: P2[] = [[0, 0]];
  let s = 0,
    y = 0;
  for (let i = 0; i < n; i++) {
    const a0 = (i / n) * top * RAD,
      a1 = ((i + 1) / n) * top * RAD;
    const l = (r0 + ((r1 - r0) * (i + 0.5)) / n) * (a1 - a0),
      a = (a0 + a1) / 2;
    ((s += l * dm.cos(a)), (y += l * dm.sin(a)));
    pts.push([s, y]);
  }
  ((s += run * dm.cos(top * RAD)), (y += run * dm.sin(top * RAD)));
  pts.push([s, y]);
  const foot = lip - s;
  const prof = pts.map(([q, h]) => [foot + q, h] as P2);
  return { foot, lip, h: y, cap: 1.4, back: 125, segs: 128, wrap: 720 / (2 * Math.PI), prof };
})();
/** The bank at height y: its radius there and its slope (degrees). */
export function bowlAt(y: number): { r: number; slope: number } {
  const P = ATOMIC_BOWL.prof;
  let i = 1;
  while (i < P.length - 1 && P[i][1] < y) i++;
  const [r0, y0] = P[i - 1],
    [r1, y1] = P[i];
  return { r: r0 + ((r1 - r0) * (y - y0)) / (y1 - y0), slope: dm.atan2(y1 - y0, r1 - r0) / RAD };
}
function atomicBowl(): Prim[] {
  const B = ATOMIC_BOWL;
  const cap = B.lip + B.cap * dm.cos(66 * RAD);
  const lathe = (prof: P2[], o: Partial<Prim>): Prim =>
    ({ t: "lathe", p: [0, 0, 0], prof, seg: B.segs, tag: "bowl", ...o }) as Prim;
  // (walked from the lip down: the face looks in)
  const inside = B.prof.slice().reverse();
  const top = B.h + B.cap * dm.sin(66 * RAD);
  const line = (y: number, w: number, mat: Mat): Prim => {
    // a flush band w metres wide up the curve from height y, 1.5 cm proud
    const at = (h: number): P2 => {
      const q = bowlAt(h);
      return [q.r - 0.015 * dm.sin(q.slope * RAD), h + 0.015 * dm.cos(q.slope * RAD)];
    };
    const dy = w * dm.sin(bowlAt(y + 0.01).slope * RAD);
    return lathe([at(y + dy), at(y)], { mat, deco: true, skin: mat === Mat.Glow ? "strip" : "line" });
  };
  return [
    lathe(inside, { mat: Mat.Struct, skin: "bowl", surf: Surface.Bank, wrap: B.wrap }),
    // the cap: flared out and slick, nothing to stand on
    lathe(
      [
        [B.back - 1, top],
        [cap, top],
        [B.lip, B.h],
      ],
      { mat: Mat.Trim, skin: "coping" },
    ),
    // the outer face: a battered wall with buttresses
    lathe(
      [
        [B.back, -2],
        [B.back - 1, top],
      ],
      { mat: Mat.Struct, skin: "bowl", deco: true },
    ),
    // the lit line under the lip
    line(B.h - 0.45, 0.22, Mat.Glow),
  ];
}

/** Lamps on masts round the lip (data/lights.json atomic rings: sodium floods and the amber markers between them): a
 * post on the cap, an arm in over the bank and a hooded head; the lenses glow in src/view/env/atomic.ts. */
export const ATOMIC_LAMPS = {
  r: 123.2,
  y: ATOMIC_BOWL.h + 5.2,
  n: 12,
  offs: [0, 10, 20],
  cols: ["#ffb050", "#ff8a30", "#ff8a30"],
};
function atomicWallLamps(): Prim[] {
  const out: Prim[] = [];
  const L = ATOMIC_LAMPS;
  const foot = ATOMIC_BOWL.h + 1.2;
  const mast = (a: number, big: boolean) => {
    const w = big ? 0.3 : 0.18;
    const h = L.y + 0.35 - foot;
    out.push({ t: "box", p: at(124, a, foot + 0.15), s: [0.8, 0.3, 0.7], yaw: a, mat: Mat.Rail, deco: true });
    out.push({ t: "box", p: at(124, a, foot + h / 2), s: [w, h, w], yaw: a, mat: Mat.Rail, deco: true });
    out.push({ t: "box", p: at(123.7, a, L.y + 0.3), s: [w * 0.7, w * 0.7, 1], yaw: a, mat: Mat.Rail, deco: true });
    out.push({
      t: "box",
      p: at(L.r, a, L.y),
      s: big ? [1.5, 0.34, 0.9] : [0.7, 0.24, 0.5],
      yaw: a,
      tilt: [-18, 0],
      mat: Mat.Trim,
      deco: true,
    });
  };
  L.offs.forEach((off, k) => {
    for (let i = 0; i < L.n; i++) mast(off + (i * 360) / L.n, k === 0);
  });
  return out;
}

/** Rotating warning beacons on the bowl's cap, one over each spawn bay (the light: themes.ts atomic `beacons`; lens
 * and beams: src/view/env/atomic.ts): a foot plate, a short post and the lamp's cage (deco). */
export const ATOMIC_BEACONS = { r: 123.6, y: ATOMIC_BOWL.h + 2.1, n: 8, off: 22.5 };
function atomicBeacons(): Prim[] {
  const out: Prim[] = [];
  const B = ATOMIC_BEACONS;
  for (let i = 0; i < B.n; i++) {
    const a = B.off + (i * 360) / B.n;
    out.push({ t: "box", p: at(B.r + 0.1, a, B.y - 0.79), s: [0.8, 0.12, 0.7], yaw: a, mat: Mat.Rail, deco: true });
    out.push({ t: "box", p: at(B.r, a, B.y - 0.5), s: [0.22, 0.5, 0.22], yaw: a, mat: Mat.Rail, deco: true });
    out.push({ t: "box", p: at(B.r, a, B.y - 0.22), s: [0.5, 0.08, 0.5], yaw: a, mat: Mat.Trim, deco: true });
    out.push({ t: "box", p: at(B.r, a, B.y + 0.23), s: [0.5, 0.06, 0.5], yaw: a, mat: Mat.Trim, deco: true });
  }
  return out;
}

/** Atomic's pump houses (north and south, on the bridge ramps' line between the ramp foot and the wall): two plant
 * rooms under one roof with a drive-through between them (6.4 m wide, 4.4 m clear, its mouths chamfered so a car a
 * little off line is funnelled in), the power-up spot inside it. Roof plant, pipes
 * across the roof between its two housings. Local +z points out from the shaft. */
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
            [x, h + 1.5, Z + 3.2 - dx * 0.8],
            [x, h + 2.3, Z + 3.2 - dx * 0.8],
            [0, h + 2.3, Z + 3.2 - dx * 0.8],
          ],
          pr,
          false,
          tint,
        ),
      );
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
/** The two boost ramps over the core: where they stand and how hard they throw. */
export const ATOMIC_JUMPS = { r: 40, angles: [67.5, 337.5] };
const JUMP = { launch: 27, tint: "#20e0a0" };
/** The two power-ups on the bowl (behind the tank farms) and the two cooling towers' distance out. */
const BANK_SPOT = { r: bowlAt(2.6).r, y: 2.6 };
export const ATOMIC_TOWER_R = 93;
export const ATOMIC_SUMPS = { r: 82, off: -9, R: 10, h: 2.2, top: 3.5, angles: [90, 270] };
function atomicSump(x: number, z: number): Prim[] {
  const S = ATOMIC_SUMPS;
  return named("sump cap", [
    { t: "poly", p: [x, 0, z], pts: octo(S.R), h: S.h, inset: S.R - S.top, mat: Mat.Ramp, topMat: Mat.Deck } as Prim,
  ]);
}

function atomic(): ArenaDef {
  const B = ATOMIC_BOWL,
    PIT = 22,
    AY = 10;
  const prims: Prim[] = atomicBowl();
  const cv = dm.cos(Math.PI / 8);
  for (let i = 0; i < 8; i++) {
    const a0 = (i * 45 - 22.5) * RAD,
      a1 = (i * 45 + 22.5) * RAD;
    const ri = PIT / cv,
      // (just under the bank's foot)
      ro = (B.foot + 1.2) / cv;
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
      skin: "shaft rim",
    });
    // the shaft below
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
  for (let i = 0; i < 8; i++) rim.push(pol(PIT / cv, i * 45 + 22.5));
  // a painted steel kerb on the very edge, its lamps on it (drawn only, both; the hazard paint behind it:
  // src/view/atomicDress.ts)
  prims.push({
    t: "sweep",
    path: inward(rim.map(([x, z]) => [x, 0, z] as P3)),
    prof: [
      [-0.6, -0.3],
      [0.06, -0.3],
      [0.06, 0.06],
      [0.02, RIM_KERB],
      [-0.5, RIM_KERB],
      [-0.6, 0.01],
    ],
    closed: true,
    shut: true,
    mat: Mat.Trim,
    tint: "#e0a428",
    deco: true,
  });
  prims.push(...atomicRimLamps(PIT));
  // the reactor and the apex platform on it: what is hit is a plain column, what is seen is src/sim/arenas/atomicCore.ts
  prims.push(
    solidCopy({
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
    }),
    ...atomicCore(AY),
  );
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
  prims.push({
    t: "poly",
    p: [0, AY - 1.2, 0],
    pts: octo(9.5),
    h: 1.2,
    mat: Mat.Struct,
    topMat: Mat.Deck,
    skin: "apex",
  });
  prims.push(...plinth(3).map((p) => xf([p], 0, AY, 0)[0]));
  // four bridges: a ramp from r 60 up to r 32, then a deck over the rim to the apex
  for (const a of [0, 90, 180, 270]) {
    const local: Prim[] = [
      // (open underneath from half way up: the ring round the shaft runs on under all four)
      ...ramp(0, 46, 180, 10, 28, AY, { open: { u: 0.5, slab: 0.8 } }),
      { t: "box", p: [0, AY - 0.6, 20.5], s: [10, 1.2, 23], mat: Mat.Struct, topMat: Mat.Deck, skin: "bridge" },
      // raked struts out of the shaft's wall (legs on the rim stood in the way round it)
      ...[-3.5, 3.5].map((x): Prim => ({
        t: "box",
        p: [x, 2.7, 17.4],
        s: [0.7, 16, 0.7],
        tilt: [-36.3, 0],
        mat: Mat.Struct,
        skin: "strut",
      })),
      ...bridgeSteel(AY),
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
    prims.push(...ramp(x - 14.1, z + 14.1, 135, 8, 30, 8, { open: { u: 0.5, slab: 0.8 } }));
  }
  // two boost ramps that throw you clean over the core: from the ring inside the bridges, over the apex, down on the
  // far side between a bridge ramp and a pylon pad
  for (const a of ATOMIC_JUMPS.angles) prims.push(...boostRamp(...pol(ATOMIC_JUMPS.r, a), a + 180, JUMP));
  // cooling towers (north-east, south-west) and tank farms (north-west, south-east)
  for (const a of [45, 225]) {
    const [x, z] = pol(ATOMIC_TOWER_R, a);
    // the shell in its own material (the tower concrete), a caged ladder and band rings on it (deco)
    const tower = coolingTower(11, 30).map((p) =>
      p.mat === Mat.Prop && p.t === "lathe" ? { ...p, mat: Mat.Canvas, wrap: 56 / (2 * Math.PI) } : p,
    );
    prims.push(...xf([...tower, ...atomicTowerDress(11, 30)], x, 0, z, a + 180));
  }
  for (const a of [135, 315]) {
    const [x, z] = pol(94, a);
    const steel = (ps: Prim[]) => ps.map((p) => (p.mat === Mat.Prop ? { ...p, mat: Mat.Prop2 } : p));
    prims.push(...xf(steel(tank(4.5, 8, "#f0f0e8")), x, 0, z));
    const [x2, z2] = pol(98, a + 9);
    const [x3, z3] = pol(98, a - 9);
    prims.push(...xf(steel(tank(3.2, 6, "#f0f0e8")), x2, 0, z2), ...xf(steel(tank(3.2, 6, "#f0f0e8")), x3, 0, z3));
    // overhead pipes from the farm to the pylon pad (they used to run on to the rim on eight gantry legs)
    prims.push(
      pipe([at(90, a, 7.2), at(71, a, 7.2)], 0.5, false, "#c8b040"),
      pipe([at(90.2, a + 1.2, 7.3), at(71, a + 1.5, 7.3)], 0.35, false, "#5a8acc"),
    );
  }
  // the tanks' leaks (src/sim/arenas/ooze.ts)
  prims.push(...ATOMIC_OOZE.map(oozeFilm));
  // the outer ring's set pieces on the four open quarters (it was a bare ring road): pump houses with a drive-through
  // north and south, sump caps east and west
  for (const a of ATOMIC_PUMPS.angles) prims.push(...xf(atomicPumpHouse(), 0, 0, 0, a));
  for (const a of ATOMIC_SUMPS.angles) {
    const sa = a + ATOMIC_SUMPS.off;
    prims.push(...atomicSump(...pol(ATOMIC_SUMPS.r, sa)));
  }
  prims.push(...skinned("lamp", atomicWallLamps()));
  prims.push(...skinned("lamp", atomicBeacons()));
  const spawns = [0, 45, 90, 135, 180, 225, 270, 315].map((a) => {
    const [x, z] = pol(100, a + 22.5);
    return { p: [x, 1.2, z] as P3, yaw: a + 22.5 + 180 };
  });
  return {
    name: "atomic",
    ooze: ATOMIC_OOZE,
    // (past the gallery in the shaft: the fall is seen, the wait is short)
    killY: -24,
    size: B.back * 2 + 8,
    prims,
    // (a car on the bank at the lip has its centre 0.9 m in from it)
    fence: { r: B.lip - 0.4 },
    spawns,
    weapons: [
      { p: [0, AY + 1.2, 0], kind: "gatling" },
      { p: at(46, 0, 6.2), kind: "plasma" },
      // the sonic on a pylon pad (glide off the apex or a kicker), not by the spawns on the ring (owner: too easy)
      { p: at(66, 315, 9.2), kind: "sonic" },
      { p: at(66, 135, 9.2), kind: "missile" },
      // mine and grenade on the sump caps' crowns
      { p: at(ATOMIC_SUMPS.r, 90 + ATOMIC_SUMPS.off, ATOMIC_SUMPS.h + 1.2), kind: "mine" },
      { p: at(46, 180, 6.2), kind: "ram" },
      // the rocket on the pad with a ramp: one way up, and off its edge the way back round is long; the missile on one only
      // a kicker or wings reach
      { p: at(66, 225, 9.2), kind: "rocket" },
      { p: at(ATOMIC_SUMPS.r, 270 + ATOMIC_SUMPS.off, ATOMIC_SUMPS.h + 1.2), kind: "grenade" },
    ],
    // (the pad: off the ring's kicker aimed at it, from about 24 m/s; north / south: inside the pump houses' drive-through)
    powerReach: [4],
    powerSpots: [
      at(66, 45, 9.2),
      // on the bank behind the tank farms: ride up to it
      at(BANK_SPOT.r, 135, BANK_SPOT.y + 1.2),
      at(BANK_SPOT.r, 315, BANK_SPOT.y + 1.2),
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
/** Downtown's lift tower on the garage's roof: the shaft at the back, its landing deck (top 14 m) reaching north
 * over the roof (4.8 m clear under it), braced off the shaft's base. */
function liftTower(): Prim[] {
  const x = 14,
    y = 8;
  const out: Prim[] = [
    { t: "box", p: [x, y + 2.4, -99.5], s: [9, 4.8, 9], mat: Mat.Brick },
    { t: "box", p: [x, y + 5.4, -93], s: [12, 1.2, 22], mat: Mat.Struct, topMat: Mat.Deck, skin: "slab" },
    { t: "box", p: [x, y + 11.5, -102.25], s: [9, 11, 3.5], mat: Mat.Brick, topMat: Mat.Deck },
    ...plinth(2).map((p) => xf([p], x, y + 6, -94)[0]),
    // raking struts under the deck's overhang (over a car's roof)
    ...[-3.6, 3.6].map((dx): Prim => ({
      t: "box",
      p: [x + dx, y + 3.2, -93.4],
      s: [0.5, 0.5, 4.6],
      tilt: [-45, 0],
      mat: Mat.Rail,
      deco: true,
    })),
    // the lift's doors and their hood
    { t: "box", p: [x, y + 7.3, -100.46], s: [3, 2.6, 0.08], mat: Mat.Rail, deco: true, skin: "door" },
    { t: "box", p: [x, y + 8.8, -100.1], s: [3.8, 0.14, 0.9], mat: Mat.Rail, deco: true },
  ];
  return out;
}

function downtown(): ArenaDef {
  const HX = 70,
    HZ = 130;
  const prims: Prim[] = [
    floor(HX * 2 + 8, 98, 0, -89),
    { t: "box", p: [0, 4, 10], s: [HX * 2 + 8, 8, 100], topMat: Mat.Floor, mat: Mat.Wall },
    { t: "box", p: [0, 8, 97], s: [HX * 2 + 8, 16, 74], topMat: Mat.Floor, mat: Mat.Wall },
    // the boundary: a plain wall to hit, a row of buildings to look at
    ...perimRect(HX, HZ, 30, { mat: Mat.Brick, ribs: 0, coping: false }).map((p) =>
      p.t === "box" ? { ...p, ghost: true } : p,
    ),
    ...downtownWall(),
  ];
  const lights: Light[] = wallLamps().map(({ q, u, y }) => {
    const [x, z] = wallAt(q.side, u, 0.9);
    return { p: [x, y, z], color: "#ffcf98", power: q.side === "w" ? 3600 : 2200, r: 0.3 };
  });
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
    prims.push(...ramp(0, z, 0, 16, 22, 8, { shape: "linear", y }));
  }
  // bottom terrace: the garage (roof 8, an open car park level under it: the middle street runs straight through)
  // and the elevator tower (repair). Its roof is reached off the middle terrace by two footbridges from the bastions
  // (its entry ramp started 2 m off the south wall: you could only get on it sideways, and it climbed at a wall)
  prims.push(...deck(0, -88.5, 40, 33, 8, { span: 40 }));
  for (const sx of [-1, 1])
    // (a 10 m span between two bearings: no legs in the cross lane under it)
    prims.push(...deck(sx * 14, -67, 12, 10, 8).filter((p) => p.skin !== "leg" && p.skin !== "foot"));
  prims.push(...kicker(0, -76.5, 0, 1.6, 7, 12, 8));
  prims.push(...liftTower());
  lights.push({ p: [14, 17.4, -99.6], color: "#ffd9a8", power: 5200, r: 0.3 });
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
    prims.push(...xf(building(27, 45, 14, { awnings: [sx > 0 ? "w" : "e"], shopBay: 6.25 }), sx * 56.5, 16, 107.5));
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
  const prow = (x: number, z: number, y: number, tree: boolean) => {
    prims.push({
      t: "poly",
      p: [x, y, z],
      pts: [
        [-6, 0],
        [0, -6],
        [6, 0],
      ],
      h: 1.6,
      inset: 0.5,
      skin: "deflector",
      mat: Mat.Trim,
    });
    if (!tree) return;
    prims.push(
      { t: "cyl", p: [x, y + 1.5, z - 1.9], r: 0.2, h: 2.2, seg: 6, ghost: true, tag: "pine" },
      {
        t: "mesh",
        p: [x, y + 1.5, z - 1.9],
        model: TREE,
        part: "draw",
        yaw: x * 9 + 180,
        scale: [0.62, 0.62, 0.62],
        deco: true,
        mat: Mat.Prop,
      },
    );
  };
  for (const sx of [-1, 1]) {
    bed(sx * 43, -130, sx > 0 ? -90 : 0, 11); // bay: block front / south wall
    bed(sx * 43, 130, sx > 0 ? 180 : 90, 11, 16); // top street: tower front / north wall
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
  // Union Square: the statue alone in the open (tools/dtprops.ts; its collision is the old pieces', undrawn)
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
  // the bastions' faces turn a car into the streets either side instead of stopping it: stone beds with two 45 degree
  // flanks, a tree in each of the square's
  for (const sx of [-1, 1]) {
    prow(sx * 14, 38, 8, true);
    prow(sx * 14, -62, 0, false);
  }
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
  // boost ramps. THE SKYLINE LOOP: off the west middle roof over Union Square onto the east one, up that roof and back
  // west at its north end (90 m across: these two launch harder; the roof's 27 m keep the run-up slow)
  const tint = "#ffa24a";
  prims.push(...boostRamp(-48.6, -12, 90, { y: 16, launch: 34, tint }));
  prims.push(...boostRamp(48.6, 50, -90, { y: 16, launch: 34, tint }));
  // the square to the lift tower's deck (the repair): over the footbridge and the garage, the shaft stops the fast ones
  prims.push(...boostRamp(14, -46, 180, { y: 8, launch: 24, tint }));
  // the south street up onto the east bottom roof; the garage's roof over the west street onto the west one
  prims.push(...boostRamp(10, -117, 90, { launch: 24, tint }));
  prims.push(...boostRamp(-9, -90, 250, { y: 8, launch: 22, tint }));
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
      // on the garage's lift tower: off the square's boost ramp or the garage roof's kicker
      { p: [14, 15.2, -94], kind: "plasma" },
      { p: [-33, 1.2, -76], kind: "gatling" },
      { p: [0, 17.2, 104], kind: "grenade" },
      { p: [35, 1.2, -66], kind: "mine" },
      { p: [-56, 17.2, 72], kind: "ram" },
    ],
    powerSpots: [
      [0, 17.2, 74],
      [57, 9.2, -95],
      [-57, 9.2, -95],
      [-14, 1.2, -122],
      [56, 17.2, 72],
    ],
    powers: ["repair", "shield", "invis"],
  };
}

/** Where the rocket sits along the Plaza's canopy, its plinth under it. */
const CANOPY_ITEM_X = 97;

// 6. PLAZA: a corporate plaza at dusk. A raised civic deck (5 m, fountain) with the lit tunnel running under it,
// a three-level car park in the north-west whose roof kicker is THE DIVE over the tunnel's west mouth, an office
// tower in the south-east with a glowing canopy over its drive (rocket on top, by air), parking lots of wrecks,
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
 * Plaza's civic deck (90 x 80, the tunnel under its middle), built round lines you hold flat out:
 *   upper terrace  5 m, z -40..8: the south lane between its two long ramps, the south ramp, and the two landmarks you
 *                  turn round (the fountain west, the armillary east), 44 m apart
 *   the slope      z 8..20, the deck's whole width: drop off it northbound, a launch onto the south ramp southbound
 *   sunken court   3 m, z 20..40: the north lane; its ramps climb 3 m, not 5, so nothing on it goes up and down again
 * Everything that stands stands beside a line: the pergola's one row of columns along the south edge (a slalom), a
 * planted seat wall round each lamp in the court's north corners.
 */
function plazaDeck(): Prim[] {
  const { hx, z0, zTop, zFoot, z1, y: Y, yLow } = PLAZA_DECK;
  const out: Prim[] = [];
  const slab = (za: number, zb: number, y0: number, y1: number, topMat: Mat): Prim => ({
    t: "box",
    p: [0, (y0 + y1) / 2, (za + zb) / 2],
    s: [hx * 2, y1 - y0, zb - za],
    mat: Mat.Struct,
    topMat,
  });
  // the plinth band of each half as deck()'s, one fascia round the whole deck, down the slope's ends with it
  out.push(...deck(0, (z0 - 8) / 2, hx * 2, -8 - z0, Y, { legs: false }).slice(1, 2));
  out.push(...deck(0, (z1 + 8) / 2, hx * 2, z1 - 8, Y, { legs: false }).slice(1, 2));
  out.push({
    t: "sweep",
    path: inward([
      [-hx, Y, z0],
      [hx, Y, z0],
      [hx, Y, zTop],
      [hx, yLow, zFoot],
      [hx, yLow, z1],
      [-hx, yLow, z1],
      [-hx, yLow, zFoot],
      [-hx, Y, zTop],
    ]),
    prof: [
      [0.02, 0.06],
      [-0.12, 0.06],
      [-0.12, -0.45],
      [0, -0.5],
    ],
    closed: true,
    shut: false,
    skin: "fascia",
    mat: Mat.Trim,
    deco: true,
  });
  out.push(slab(z0, -8, 0, Y, Mat.Trim), slab(-8, 8, 4.4, Y, Mat.Trim), slab(zFoot, z1, 0, yLow, Mat.Trim));
  out.push(
    ...ramp(0, (zTop + zFoot) / 2, 180, hx * 2, zFoot - zTop, Y - yLow, {
      base: yLow,
      shape: "kicker",
      topMat: Mat.Trim,
    }).filter((p) => p.t === "ramp"),
  );
  // the ways on and off: each on its lane's axis, straight slopes gentle enough to take flat out (1 in 5 to 1 in 7)
  for (const [x, z, yaw, w, d, h] of PLAZA_RAMPS) out.push(...ramp(x, z, yaw, w, d, h, { shape: "linear" }));
  // the inside corners where a ramp meets the deck's side: deflectors turn you along it instead of stopping you
  for (const [x, z, yaw, leg] of [
    [10, -40, 90, 9],
    [-10, -40, 180, 9],
    [10, 40, 0, 9],
    [-10, 40, -90, 9],
    [45, -33, 90, 7],
    [-45, -33, 180, 7],
  ])
    out.push(deflector(x, z, yaw, leg));
  // tunnel portals: a lintel flush with the deck (it stood 1.2 m over the edge, drawn and not solid)
  for (const sx of [-1, 1])
    out.push({ t: "box", p: [sx * 45.2, 4.53, 0], s: [0.6, 0.9, 18], mat: Mat.Trim, deco: true });

  // the two landmarks, on the spine: the posts of the loop and the figure eight
  out.push(...xf(fountain(5), -PLAZA_POST.x, Y, PLAZA_POST.z), ...xf(armillary(), PLAZA_POST.x, Y, PLAZA_POST.z));
  // (the fountain's north side stands out over the slope: a round footing keeps it level)
  out.push({
    t: "lathe",
    p: [-PLAZA_POST.x, Y, PLAZA_POST.z],
    prof: [
      [5.5, -0.9],
      [5.5, 0.07],
      [5.44, 0.11],
      [5.2, 0.11],
    ],
    seg: 32,
    mat: Mat.Trim,
    skin: "foot",
    tag: "fountain",
  });
  // the court's north corners: a seat wall round each lamp
  for (const sx of [-1, 1]) out.push(...seatPlanter(sx * 38, 37.6, 11, 3.2, yLow));

  // the pergola: one row of columns a wing, the slats carried either side of it like wings, over the lane's south half
  for (const sx of [-1, 1]) {
    for (const x of [17, 28, 39]) out.push(...column(sx * x, PERGOLA_Z, 0.55, 5, { y: Y }));
    out.push({ t: "box", p: [sx * 28, Y + 5.25, PERGOLA_Z], s: [25, 0.5, 0.9], mat: Mat.Trim, deco: true });
    for (let x = 16.5; x <= 39.51; x += 2.3)
      out.push({
        t: "box",
        p: [sx * x, Y + 5.68, PERGOLA_Z],
        s: [0.22, 0.36, 9.6],
        mat: Mat.Rail,
        tint: "#5a4a3c",
        deco: true,
      });
  }
  return out;
}
/** The civic deck: half width, south edge, the slope's top and foot, north edge, the terrace's and the court's height. */
const PLAZA_DECK = { hx: 45, z0: -40, zTop: 8, zFoot: 20, z1: 40, y: 5, yLow: 3 };
/** Its ramps: x, z (centre), yaw (uphill), width, length, rise. */
const PLAZA_RAMPS: [number, number, number, number, number, number][] = [
  [0, -55, 0, 20, 30, 5],
  [0, 51, 180, 20, 22, 3],
  [57, -22, -90, 22, 24, 5],
  [-57, -22, 90, 22, 24, 5],
  [55, 30, -90, 20, 20, 3],
  [-55, 30, 90, 20, 20, 3],
];
/** The pergola's row (the fountain and the armillary: plazaGreen.ts PLAZA_POST). */
const PERGOLA_Z = -35.5;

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
  prims.push(...ramp(-51, 55, -90, 10, 22, 5));
  prims.push(
    ...deck(-74, 72.5, 24, 55, 5, {
      y: 5,
      span: 12,
      rails: ["n"],
      against: ["w"],
    }),
  );
  // the ramp to the roof runs up the west wall onto a solid corner block (no lane beside it or pocket under it)
  prims.push({ t: "box", p: [-95.5, 7.5, 97.5], s: [19, 5, 15], mat: Mat.Struct, topMat: Mat.Deck });
  // the top of the ramp faces the north wall 15 m on, its foot level 1's rail: deflectors turn you east
  prims.push(deflector(-105, 105, 90, 14, 10), deflector(-105, 45, 0, 12, 5));
  prims.push(...ramp(-95.5, 75, 0, 19, 30, 5, { y: 5 }));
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
  prims.push(...plinth(2).map((p) => xf([p], CANOPY_ITEM_X, 8, -58)[0]));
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
        // (bays left empty: the corners the lap of the ground floor sweeps through, and a lamp's)
        const clear = (x === 86 && z === 81) || (x < -80 && z === -69) || (x === 68 && z === 55);
        const wreck = xf(
          plazaWreck(tints[Math.floor(R() * tints.length)], R() < 0.15 ? 180 : 0, k + row * 2),
          x,
          0,
          z,
          (row ? 180 : 0) + (R() - 0.5) * 8,
        );
        if (!clear) prims.push(...wreck);
        void sx;
      }
  const lights: Light[] = [];
  for (const [x, z, yaw] of [
    // (the lots': in the medians and the verge, between the trees)
    [68, 50.4, 0],
    [-81.5, -100.1, 0],
    [59, 85, 180],
    [-53, -95, 0],
    [-60, 19.7, 90],
    [62, -10.7, -90],
    [60, 19.7, -90],
    [-62, -10.7, 90],
    [10.4, -60, 90],
    [-10.4, 54, -90],
  ])
    lamp(prims, lights, x, 0, z, yaw, 9, "#eef3ff", Math.abs(z) > 48 && Math.abs(x) > 40 ? 15000 : 11000);
  // (the court's stand in its two corner seat walls, the terrace's in the south corners beyond the pergola's ends)
  for (const [x, z] of [
    [-43.5, -38.5],
    [38, 37.6],
    [-38, 37.6],
    [43.5, -38.5],
  ])
    lamp(prims, lights, x, z > 0 ? 3 : 5, z, x > 0 ? -90 : 90, 6, "#ffc27a", 9000);
  // the car park's roof: three lamps on its east edge (open: you drive off it anywhere)
  for (const z of [58, 74, 90]) lamp(prims, lights, -62.5, 10, z, -90, 6, "#c4dcff", 7000);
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
  // the trees (trunks: solid, drawn by the view), benches under them; from dusk the light their crowns throw back down
  prims.push(...plazaTrunks(), ...plazaBenches(xf));
  for (const t of PLAZA_TREES) {
    if (t.pot) continue;
    const l = dm.hypot(t.x, t.z);
    const lot = Math.abs(t.z) > 48 && Math.abs(t.x) > 44;
    lights.push({
      p: [t.x - (t.x / l) * 1.7, 3.5, t.z - (t.z / l) * 1.7],
      color: "#ffd0a0",
      power: lot ? 1500 : 900,
      r: 0.8,
      tag: "tree",
    });
  }
  // planters along the north and south walls
  for (const x of [-30, 0, 30]) for (const z of [-99, 99]) prims.push(...xf(planter(), x, 0, z, z > 0 ? 180 : 0));
  // the boost ramp to the canopy's rocket: south of the civic deck, east along the canopy's length (it lands 10-14 m
  // in, 9 m before the kit, 30 m before the wall)
  prims.push(...boostRamp(40, -58, 90, { tint: "#35c8ff" }));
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
      { p: [30, 6.2, -22], yaw: 270 },
      { p: [-36, 4.2, 29], yaw: 90 },
    ],
    weapons: [
      { p: [72, 1.2, 92], kind: "missile" },
      // at the far end of the canopy: over the drive by the boost ramp, then on the brakes before the wall (it was in the
      // middle of the deck's north lane, and every lap went through it)
      { p: [CANOPY_ITEM_X, 9.2, -58], kind: "rocket" },
      { p: [0, 1.2, 0], kind: "sonic" },
      // on the car park's roof, where the dive's run-up starts
      { p: [-74, 11.2, 66], kind: "plasma" },
      { p: [-70, 1.2, -82], kind: "gatling" },
      { p: [88, 1.2, 12], kind: "grenade" },
      { p: [-80, 1.2, -44], kind: "mine" },
      { p: [22, 1.2, -66], kind: "ram" },
    ],
    powerSpots: [
      [0, 4.2, 29],
      [-28, 1.2, 76],
      [-88, 1.2, 32],
      [48, 1.2, -85],
      [82, 1.2, -30],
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
  const BRIGHT = ["#d89a28", "#c86a2c", "#9aa0a8", "#3f8f86", "#c9b98e", "#7c9450", "#a83c30"];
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
  const SODIUM = "#ffb46e";
  // the viaduct (8 m), x -92..92; at each end a platform with ramps down both ways along the wall (an overpass:
  // up either ramp at speed you carry straight on down the other, the viaduct joins from the side)
  const VE = 92;
  prims.push(...spanDeck(0, 0, VE * 2, 18, 8, ["n", "s"]));
  // (four piers on its middle line, clear of the ring road, the middle street, the forecourt and the roof ramp)
  const VP = [-71, -26, 26, 71];
  prims.push(
    ...girders(
      true,
      -VE,
      VE,
      6.8,
      5.4,
      0.9,
      VP.map((x) => [x, 1.5]),
    ),
  );
  for (const x of VP) prims.push(...hammerhead(x, 0, 6.8, 15, 1.3, true));
  for (const sx of [-1, 1]) {
    prims.push(...deck(sx * (VE + 7.5), 0, 15, 18, 8, { legs: false, lips: [sx > 0 ? "e" : "w"] }));
    // (no handrails on any ramp: they were drawn only, cars went through them)
    for (const sz of [-1, 1]) prims.push(...ramp(sx * (VE + 7.5), sz * 29, sz > 0 ? 180 : 0, 14, 40, 8));
  }
  // the flyover (14 m), wall to wall in z, with the crossing span over the viaduct and the gap at z 32..46
  const FY = 14,
    FE = H - 15;
  prims.push(...spanDeck(0, (32 - FE) / 2, 16, FE + 32, FY, ["n", "e", "w"]));
  prims.push(...spanDeck(0, (FE + 46) / 2, 16, FE - 46, FY, ["s", "e", "w"]));
  // two portals with their legs outside the deck's edges, and a pier at each broken end inside the scaffold
  const FP = [-70, -26];
  prims.push(
    ...girders(false, -FE, 32, 12.8, 5, 1.2, [...FP.map((z): P2 => [z, 2.2]), [31, 1.8]]),
    ...girders(false, 46, FE, 12.8, 5, 1.2, [[47, 1.8]]),
  );
  for (const z of FP) prims.push(...portal(z, 9.5, 10.6, 1.15));
  for (const z of [31, 47]) prims.push(...hammerhead(0, z, 12.8, 13, 1.1, false));
  // the guardrails of both, with their open stretches
  for (const r of OPEN_RAILS) prims.push(...openRail(r));
  // kickers on both broken ends, the full deck width (no slot at the rails): northbound jumps the gap onto the north
  // span, southbound off the north span's end lands on the south kicker
  // (the northbound one is lower: it still clears the gap from 15 m/s, and flat out it lands before the end deck)
  prims.push(...kicker(0, 29, 0, 1.25, 6, 16, FY));
  prims.push(...kicker(0, 49, 180, 1.6, 6, 16, FY));
  // (the pad is on the north span, southbound: the south span is 150 m, so the boosted flight (60-95 m) comes down on
  // it with room to spare. Northbound at z -30 it threw every car, even from a standstill at the pad, into the
  // flyover's end wall 75 m past the gap, in the air)
  prims.push(...pad(0, 82, 180, 10, 12, FY));
  for (const sz of [-1, 1]) {
    // the end decks (solid piers) against the wall with ramps down both ways along it: an overpass
    prims.push(...deck(0, sz * (FE + 7.5), 16, 15, FY, { legs: false, lips: [] }));
    for (const sx of [-1, 1]) prims.push(...ramp(sx * 33, sz * (FE + 7.5), sx > 0 ? -90 : 90, 15, 50, FY));
  }
  // the construction site under the gap: scaffolding and a crane mast against it (one block, no slots)
  prims.push(...xf(scaffold(16, 18, 6), 0, 0, 39));
  prims.push(...xf(towerCrane(22, 24), -9.3, 0, 39));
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
  // (the canopy stands on the pump islands: two things to steer round, not six)
  for (const x of [-45, -35]) prims.push(...pumpIsland(x, 40), ...canopyColumn(x, 42.2, 0.5, 6));
  prims.push(...block(30, 16, 6, { awnings: ["s"] }, -40, 66));
  prims.push(...xf(billboardTower(10, 8, 4), -56, 0, 60, 45));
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
  prims.push(...ramp(-56, -21.5, 180, 12, 25, 10, { shape: "linear" }));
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
  // (beside the ring road and the streets, along them)
  for (const [x, z, yaw] of [
    [-66, 62, 0],
    [-72, -91, 90],
    [74, -84, 90],
    [62, 92, 90],
    [-30, 98, 90],
    [28, -97, 90],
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
  // (off the driving lines: against a rail, a ramp's side or a wall)
  for (const [x, y, z, yaw, roll] of [
    [-61, 8, 7.4, 78, 0],
    [36, 8, -7.4, 262, 0],
    [91.0, 0, -20, 180, 0],
    [-63, 0, -58, 0, 0],
    [40, 0, 77, 270, 0],
  ]) {
    const k = wrecks++;
    prims.push(...xf(wreck(tints[Math.floor(R() * tints.length)], roll, k % 3 === 1 && !roll, k + 1), x, y, z, yaw));
  }
  // barriers: only at the south portal's legs, along the lane they guard
  for (const sx of [-1, 1])
    prims.push(
      ...jersey(
        [
          [sx * 9.5, 0, -74.5],
          [sx * 9.5, 0, -65.5],
        ],
        1,
      ),
    );
  // street lamps on brackets high on the walls and the portals' legs, out of reach (their posts stood in the ring road
  // and on the ramps), sodium
  for (const [x, z, yaw, y] of [
    [79, 38, 90, 8],
    [79, 66, 90, 8],
    [38, 28, 180, 8],
    [68, 28, 180, 8],
    [68, 76, 0, 8],
    [-55, 70, -90, 5],
    [-34, 74, 0, 5],
    [-62, -42, -90, 8],
    [-40, -66, 180, 8],
    [-30, -56, 90, 8],
    [107, 72, -90, 8],
    [107, -72, -90, 8],
    [-107, 72, 90, 8],
    [-107, -72, 90, 8],
    [10.65, -70, 90, 8],
    [-10.65, -70, -90, 8],
    [10.65, -26, 90, 8],
    [-10.65, -26, -90, 8],
    // (on the sides of the overpass ramps)
    [92, 14, -90, 5.5],
    [92, -14, -90, 5.5],
    [-92, 14, 90, 5.5],
    [-92, -14, 90, 5.5],
    [13, 109, 180, 8],
    [-13, 109, 180, 8],
    [13, -109, 0, 8],
    [-13, -109, 0, 8],
    [42, 109, 180, 4],
    [-42, -109, 0, 4],
  ]) {
    prims.push(...xf(bracketLamp(SODIUM), x, y, z, yaw));
    const [ax, az] = pol(1.8, yaw);
    lights.push({ p: [x + ax, y - 0.6, z + az], color: SODIUM, power: 16000, r: 0.4 });
  }
  prims.push(...lampFittings(H, blocks), ...structureDetail());
  // boost ramps over the viaduct: down the west side, up the east side to the ram
  prims.push(...boostRamp(-76, 34, 180, { tint: "#ffb43c" }), ...boostRamp(86, -36, 0, { tint: "#ffb43c" }));
  return {
    name: "roadkill",
    size: H * 2 + 10,
    prims: prims.map((p) => (p.t === "ramp" ? { ...p, strip: true } : p)),
    lights,
    boards: { y: 14, hx: H + 1, hz: H + 1, h: 7 },
    spawns: [
      { p: [-85, 1.2, -40], yaw: 0 },
      { p: [85, 1.2, 40], yaw: 180 },
      { p: [-54, 1.2, 89], yaw: 90 },
      { p: [40, 1.2, -85], yaw: -90 },
      { p: [-52, 1.2, -92], yaw: 90 },
      { p: [35, 1.2, 96], yaw: -90 },
      { p: [0, 1.2, -80], yaw: 0 },
      { p: [0, 1.2, 80], yaw: 180 },
    ],
    weapons: [
      // one thing on the flyover (owner: it had three): the repair in its gap; the plasma on the viaduct, the rocket up
      // the roof ramp, the missile in the lane behind the viaduct's east ramps
      { p: [113, 1.2, 0], kind: "missile" },
      { p: [-46, 11.2, -50], kind: "rocket" },
      { p: [-40, 1.2, 40], kind: "sonic" },
      { p: [40, 9.2, 0], kind: "plasma" },
      { p: [43, 1.2, -43], kind: "grenade" },
      { p: [0, 1.2, 18], kind: "mine" },
      { p: [86, 1.2, 86], kind: "ram" },
      // (the south street, not the east one: that side has the plasma, the grenades, the missile and the ram)
      { p: [-30, 1.2, -100], kind: "gatling" },
    ],
    // the repair hangs in the flyover's gap (it was over the catwalk beside it: wings only)
    powerReach: [4.5],
    powerSpots: [
      [0, 18.3, 39],
      [-94, 1.2, -82],
      [53, 1.2, 52],
      [-85, 1.2, 85],
      [91, 1.2, -90],
      [-84, 1.2, 22],
    ],
    powers: ["repair", "shield", "invis"],
    theme: "roadkill",
  };
}

// 8. DUNGEON (Rush's Battle 8): a mossy stone vault under a low roof. A bottomless chasm splits it east-west; THE
// BROKEN BRIDGE crosses it in the middle, its span fallen in (jump it or fall). The safe ways round are the side
// colonnades under the U of the upper gallery (7 m) at the east and west ends. Ruined columns rise out of the chasm
// as stepping stones; a high stone beam under the roof crosses it (repair, by air). Arches, fallen drums and the
// a glowing block stand inside the loop.
function dungeon(): ArenaDef {
  const HX = 80,
    HZ = 60,
    CEIL = 24,
    CX = 52,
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
  // the upper gallery: north side and the east / west wings, carried on half arches corbelled off the walls (no legs:
  // the floor under them is open), no railings (drop off anywhere), ramps up from the south against the side walls
  const slab = (x: number, z: number, w: number, dz: number) =>
    deck(x, z, w, dz, 7).filter((p) => p.skin !== "leg" && p.skin !== "foot");
  prims.push(...slab(0, HZ - 8, HX * 2, 16));
  for (const x of [-62, -37.5, -12.5, 12.5, 37.5, 62]) prims.push(...galleryRib("n", x, HZ, 16));
  for (const sx of [-1, 1]) {
    prims.push(...slab(sx * (HX - 9), 16, 18, 56));
    for (const z of [1, 19, 37]) prims.push(...galleryRib(sx > 0 ? "e" : "w", z, HX, 18));
    prims.push(...ramp(sx * (HX - 6), -26, 0, 12, 28, 7, { shape: "linear" }));
  }
  // the broken bridge: ramps up to 4 m, spans out over the chasm to the break (|z| < 4.6), lips at the break
  for (const sz of [-1, 1]) {
    prims.push(...ramp(0, sz * 25, sz > 0 ? 180 : 0, 10, 20, 4, { shape: "linear" }));
    prims.push({ t: "box", p: [0, 3.4, sz * 9.8], s: [10, 1.2, 10.4], mat: Mat.Struct, topMat: Mat.Deck });
    for (const sx of [-1, 1])
      prims.push({ t: "box", p: [sx * 5.4, 4.45, sz * 9.8], s: [0.8, 0.9, 10.4], mat: Mat.Struct });
    prims.push(...kicker(0, sz * 6.1, sz > 0 ? 180 : 0, 1.2, 3, 8.4, 4));
    // the abutment wall at the lip (the passage under the span is a tunnel), the fallen arch's stub, the break
    prims.push(...bridgeHead(sz, 10, 4.6, 15, CZ, 4));
    // (the plinths, flanking the ramp against its sides; the guardians standing on them are dungeonDress's)
    for (const sx of [-1, 1])
      prims.push(
        ...xf(
          statue(6).filter((p) => p.t === "poly"),
          sx * 6.2,
          0,
          sz * 20.5,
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
  // kerbs (jersey runs) at the chasm's edge where a line leads you along or at it: beside each bridge ramp, and round
  // both ends of the chasm (the inside of the loop's bends); between them the lip is open
  const E = CX + 0.8,
    L = CZ + 0.8;
  const kerbs: P3[][] = [];
  for (const s of [-1, 1]) {
    for (const x of [-16, 5.6])
      kerbs.push([
        [x, 0, s * L],
        [x + 10.4, 0, s * L],
      ]);
    kerbs.push([
      [s * 40, 0, L],
      [s * E, 0, L],
      [s * E, 0, -L],
      [s * 40, 0, -L],
    ]);
  }
  for (const k of kerbs) prims.push(...jersey(k, 1, "#d4e0d4", true));
  // (under the wings: a long shallow guide from the side wall to the ramp's head, so a car running wide out of the
  // north bend slides on down the ramp's side instead of meeting its back)
  const wingGuide = (sx: number): Prim => ({
    t: "poly",
    p: [sx * HX, 0, -12],
    pts: (sx > 0
      ? [
          [0, -4],
          [0, 26],
          [-12.5, -1],
          [-12, -4],
        ]
      : [
          [0, -4],
          [12, -4],
          [12.5, -1],
          [0, 26],
        ]) as P2[],
    h: 1.6,
    inset: 0.6,
    skin: "deflector",
    mat: Mat.Trim,
  });
  // deflectors in the corners the colonnades and the gallery run into
  prims.push(
    // (the south ones end short of the wing ramps' feet)
    deflector(-HX, -HZ, 0, 12),
    deflector(HX, -HZ, -90, 12),
    deflector(-HX, HZ, 90, 14),
    deflector(HX, HZ, 180, 14),
    deflector(-HX, HZ, 90, 14, 7),
    deflector(HX, HZ, 180, 14, 7),
    wingGuide(-1),
    wingGuide(1),
  );
  // stepping stones: ruined columns rising out of the chasm
  for (const x of [-30, 30, -42])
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
  // boost ramps over the chasm: southward east of the bridge, down round the south bank's power-up, and northward
  // west of it, up onto the gallery
  prims.push(...boostRamp(22, 31, 180, { tint: "#b46cff" }));
  prims.push(...boostRamp(-16, -21, 0, { launch: 25, tint: "#b46cff" }));
  // the high beam (12 m) under the roof, wall to wall, a platform over the chasm
  prims.push({ t: "box", p: [-30, 11.4, 0], s: [4, 1.2, HZ * 2], mat: Mat.Struct, topMat: Mat.Deck });
  prims.push({ t: "box", p: [-30, 11.4, 0], s: [10, 1.2, 9], mat: Mat.Struct, topMat: Mat.Deck });
  prims.push(...plinth(2.5).map((p) => xf([p], -30, 12, 0)[0]));
  // cover, all of it inside the loop (the lanes round the bridge feet and the chasm's ends are clear): an arch over
  // each lane along the chasm's lip, a ruined column, a glowing block
  prims.push(...xf(arch(10, 6, 3, 2.4), -34, 0, -17, 90), ...xf(arch(10, 6, 3, 2.4), 34, 0, 17, 90));
  prims.push(...xf(arch(10, 6, 3, 2.4, true), -34, 0, 17, -90), ...xf(ruinedColumn(1.6, 7, 3), 44, 0, -19));
  prims.push({ t: "poly", p: [38.6, 0, 24.6], pts: sq(2.4), h: 2.4, bevel: 0.25, mat: Mat.Glow, topMat: Mat.Glow });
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
      { p: [-24, 1.2, -50], yaw: 0 },
      { p: [15, 1.2, 40], yaw: 180 },
      { p: [-72, 8.2, 20], yaw: 180 },
      { p: [72, 8.2, 20], yaw: 180 },
      { p: [-40, 8.2, 52], yaw: 90 },
      { p: [66, 1.2, -5], yaw: 0 },
    ],
    weapons: [
      { p: [0, 8.2, 52], kind: "missile" },
      { p: [71, 8.2, 51], kind: "rocket" },
      { p: [-70, 1.2, 10], kind: "sonic" },
      { p: [-71, 8.2, 51], kind: "plasma" },
      { p: [-34, 1.2, -17], kind: "gatling" },
      { p: [34, 1.2, 17], kind: "grenade" },
      { p: [70, 1.2, 28], kind: "mine" },
      { p: [30, 2.2, 0], kind: "ram" },
    ],
    // the repair hangs in the bridge's break: every jump across goes through it, either way, slow or flat out
    powerReach: [3.5],
    powerSpots: [
      [0, 7, 0],
      [71, 8.2, -6],
      [22, 1.2, -34],
      [-35, 1.2, 34],
    ],
    powers: ["repair", "shield", "invis"],
  };
}

/** Octagon with apothem r, faces toward the axes. */
// 2. MELEE: an aircraft hangar. Office mezzanines (6 m) along the north and south walls, carried on brackets off the
// walls and an edge girder (garage bays under them), reached by long ramps up the east / west walls; a steel gantry
// bridge crosses the hangar between them, broken over the glowing blue pool in the middle: THE GAP. The overhead
// crane holds a pallet in the gap with the repair over it: every jump across, slow or flat out, passes through it.
// No rails: every edge is a drop. A parked jet and a container stack (leaning containers are a ramp onto its top) make
// the ground floor's cover.
// (paint that survives the hangar's teal light: the stock container colours went near black in it)
// (used boxes: oxide red, navy, faded orange, dark green, grey, rust brown; muted so they sit in the teal light)
// (navy and green a stop lighter than they were: in the shade their sides went to black)
const MELEE_TINTS = ["#8c4434", "#526a8c", "#a8703c", "#56786a", "#8c9090", "#7a5a44"];
const FOOT_TINT = "#5c7078";
const TABLE_H = 1.3;
/** The mezzanines' free columns (x, both sides) and the gantry's single piers (z). */
export const MELEE_POSTS = { x: [-46, 46], z: 53.5, gantry: 30 };
/** The crane's pallet in the gap: its top, its half sizes, the item over it. */
export const MELEE_PALLET = { y: 6.3, hx: 5.8, hz: 2.4, item: 9.2 };
const CRATE_TINTS = ["#ffffff", "#e0d6c4", "#c8ccc0", "#f0e4d0", "#d4c8b0"];
/** A kit deck without its legs. */
const legless = (prims: Prim[]): Prim[] =>
  prims.filter((p) => p.skin !== "leg" && p.skin !== "foot" && p.skin !== "beam");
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
    // (open along its whole inner edge; the kit's legs make way for brackets, a girder and two columns)
    prims.push(...legless(deck((x0 + x1) / 2, cz, x1 - x0, 18, MY)));
    const zi = sz * MELEE_POSTS.z;
    prims.push({ t: "box", p: [0, 4.15, zi], s: [x1 - x0, 1.3, 0.7], mat: Mat.Struct, skin: "beam" });
    for (const x of MELEE_POSTS.x) prims.push(...column(x, zi, 0.7, 3.5));
    // brackets off the back wall, between the battens (src/view/env/meleeDress.ts), tapering out to the girder
    for (let x = -93.5; x < 94; x += 17) {
      if (x * sz > 84) continue;
      const side = (dx: number): P3[] => [
        [dx, 0, sz * 9],
        [dx, 1.9, sz * 9],
        [dx, 1.9, sz * -7.2],
        [dx, 1.3, sz * -7.2],
      ];
      const [p, q] = [side(-0.25), side(0.25)];
      prims.push({
        t: "hull",
        p: [x, 2.9, cz],
        faces: [p, q, ...p.map((_, k) => [p[k], p[(k + 1) % 4], q[(k + 1) % 4], q[k]])],
        mat: Mat.Struct,
        skin: "beam",
      });
    }
    // the long wall ramp: north one up the east wall (rising north), south one up the west wall (rising south)
    prims.push(...ramp(sz * 95, sz * 37, sz > 0 ? 0 : 180, 10, 30, MY));
    // its inside corner with the deck plated over (a car cutting it dropped a wheel into the notch and hung there)
    {
      const h6 = MY * 0.896;
      const top: P3[] = [
        [sz * 90, h6, sz * 46],
        [sz * 90, MY, sz * 52],
        [sz * 81, MY, sz * 52],
      ];
      const low = top.map(([x, y, z]): P3 => [x, y - 0.8, z]);
      prims.push({
        t: "hull",
        p: [0, 0, 0],
        faces: [top, low, ...top.map((_, k) => [top[k], top[(k + 1) % 3], low[(k + 1) % 3], low[k]])],
        mat: Mat.Struct,
        topMat: Mat.Ramp,
        skin: "ramp",
      });
    }
    // under the mezzanine behind the ramp's top: a closed store room (it was a nook cars wedged in)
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
    prims.push(...legless(deck(0, (zMez + zEnd) / 2, 12, len, MY, { slab: 1 })));
    // flared where it meets the mezzanine: the turn on or off is a sweep, not a square corner over the drop
    for (const e of [1, -1]) {
      const tri: P2[] = [
        [e * 6, sz * 43],
        [e * 6, sz * 52],
        [e * 17, sz * 52],
      ];
      prims.push({ t: "poly", p: [0, MY - 1, 0], pts: tri, h: 1, mat: Mat.Struct, topMat: Mat.Deck, skin: "slab" });
    }
    // two girders on one pier with a crosshead (the lanes underneath run either side of it)
    for (const x of [-4.2, 4.2])
      prims.push({ t: "box", p: [x, 4.4, (zMez + zEnd) / 2], s: [0.7, 1.2, len - 1], mat: Mat.Struct, skin: "beam" });
    prims.push({ t: "box", p: [0, 4.3, sz * MELEE_POSTS.gantry], s: [7.7, 1.4, 1.6], mat: Mat.Struct, skin: "beam" });
    prims.push(...column(0, sz * MELEE_POSTS.gantry, 0.8, 3.6));
    // no boost pad: a flat-out car off a boosted kicker flew the whole far gantry into the mezzanine's back wall
    prims.push(...kicker(0, zEnd + sz * 3.5, sz > 0 ? 180 : 0, 1.1, 7, 10, MY));
    // a raked nose under each lip: a car that comes over short rides up it (the kicker's square back stopped it dead)
    {
      const nose = (x: number): P3[] => [
        [x, 1.08, 0],
        [x, -0.95, 0],
        [x, -0.95, -sz * 0.5],
        [x, -0.2, -sz * 1.9],
      ];
      const [p, q] = [nose(-5.2), nose(5.2)];
      prims.push({
        t: "hull",
        p: [0, MY, zEnd],
        faces: [p, q, ...p.map((_, k) => [p[k], p[(k + 1) % 4], q[(k + 1) % 4], q[k]])],
        mat: Mat.Struct,
        topMat: Mat.Ramp,
        skin: "lip",
      });
    }
  }
  // the overhead crane over the gap: rails along the long walls, a girder bridge (x -3..3), the hoist under it
  for (const sz of [1, -1])
    prims.push({ t: "box", p: [0, 16.4, sz * (HZ - 0.8)], s: [HX * 2, 1, 1.6], mat: Mat.Rail, deco: true });
  prims.push({ t: "box", p: [0, 16, 0], s: [4, 1.4, HZ * 2], mat: Mat.Rail, topMat: Mat.Rail });
  prims.push(
    ...truss([2.6, 15.3, -HZ], [2.6, 15.3, HZ], 1.6, 0.6),
    ...truss([-2.6, 15.3, -HZ], [-2.6, 15.3, HZ], 1.6, 0.6),
  );
  prims.push({ t: "box", p: [0, 14.2, 0], s: [4, 2.2, 3], mat: Mat.Prop, tint: "#d8a020" });
  // its load: a pallet slung in the gap from a spreader beam, wider than the kickers so its slings hang clear of the
  // jump. The repair floats where every car crosses the middle (8.8-9.6 m up from 8 to 40 m/s); a hop too slow for
  // the far side comes down on the pallet
  {
    const { y, hx, hz } = MELEE_PALLET;
    prims.push({ t: "box", p: [0, 12.85, 0], s: [hx * 2, 0.5, 0.7], mat: Mat.Prop, tint: "#d8a020" });
    prims.push({ t: "box", p: [0, y - 0.25, 0], s: [hx * 2, 0.5, hz * 2], mat: Mat.Struct, topMat: Mat.Deck });
    for (const x of [-1, 1])
      prims.push({ t: "box", p: [x * (hx - 0.1), (y + 12.6) / 2, 0], s: [0.12, 12.6 - y, 0.12], mat: Mat.Rail });
  }
  // the jet, west of the pool, nose east; its south wing is a route (the invis spot): a maintenance ramp up to the
  // wing's trailing edge (2.85 m, outboard of the tailplane), across the flat wing, off its leading edge forward
  prims.push(...xf(jet(), -58, 0, -5, -90));
  prims.push(...ramp(-71.4, -14.3, 90, 6, 14, 2.85));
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
        // (on end against the stack's east side: 10 m further out it split the lane past the tanks)
        [7.4, 4.8, 0, 0],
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
  // crate piles beside the fuel tanks, one island each (the four out on the open floor stood in the racing lines);
  // each crate collides as drawn
  for (const [x, z, n] of [
    [90.4, 2.6, 5],
    [-90.4, -2.6, 5],
  ]) {
    // wooden shipping crates (the layer is a whole crate face: no steel band across it), each its own weathering
    const pile = crates(n, 1.7, x * 7 + z).filter((p) => !(p.deco && p.mat === Mat.Rail));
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
  // boost ramps down the hall, one each way: over the gantry, close enough to pass under the crane, and down on
  // the open floor beyond (the pool's cross line ends at a mezzanine, too short for their flight)
  prims.push(...boostRamp(-17, 24, 90, { tint: "#ff7a1e" }));
  prims.push(...boostRamp(17, -24, -90, { tint: "#ff7a1e" }));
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
      // on the container stack, up the leaning ones
      { p: [58, 6.4, 6.5], kind: "plasma" },
      { p: [35, 7.2, 61], kind: "rocket" },
      { p: [0, -0.3, 0], kind: "sonic" },
      { p: [-20, 7.2, -61], kind: "missile" },
      { p: [84, 1.2, -13], kind: "mine" },
      { p: [0, 7.2, -40], kind: "ram" },
      { p: [-40, 1.2, 61], kind: "gatling" },
      { p: [-46, TABLE_H + 1.2, -36], kind: "grenade" },
    ],
    powerReach: [3.6],
    powerSpots: [
      [0, MELEE_PALLET.item, 0],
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
for (const def of Object.values(BATTLE_ARENAS)) def.respawns = RESPAWNS[def.name];

/**
 * Arenas in the making (the Station): played by name (`?arena=station`, any tool given the name), but on no list: not in
 * the menus, RANDOM, the records, nor what walks over "all" arenas. Built when first asked for.
 */
export const HIDDEN_ARENAS: Record<string, () => ArenaDef> = { station };
for (const [name, make] of Object.entries(HIDDEN_ARENAS)) {
  let def: ArenaDef | null = null;
  Object.defineProperty(BATTLE_ARENAS, name, { enumerable: false, get: () => (def ??= make()) });
}
/** With `test` and the hidden ones reachable: for tools that take an arena by name. */
export function arenaTable(more: Record<string, ArenaDef> = {}): Record<string, ArenaDef> {
  const t = { ...more, ...BATTLE_ARENAS };
  for (const name of Object.keys(HIDDEN_ARENAS))
    Object.defineProperty(t, name, { enumerable: false, get: () => BATTLE_ARENAS[name] });
  return t;
}
