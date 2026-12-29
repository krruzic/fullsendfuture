// The lines tools/stationlines.ts drives, on the Station's plan (e east, n north), and its boost-ramp runs.
import { BOOSTS, HALL, JUMPS, jumpAt, ROTUNDA, SILL, LEDGE, CATWALK } from "../../src/sim/arenas/station.ts";
import { CAR_IDS } from "../../src/sim/cars.ts";
import { qYaw } from "../../src/sim/math.ts";
import { IDLE, type World } from "../../src/sim/world.ts";

type P = [number, number];
export interface Line {
  name: string;
  pts: P[];
  y: number;
  v0: number;
  loop?: boolean;
  laps?: number;
  /** The height it has to end at. */
  end?: number;
  /** Eases off over this speed (m/s). */
  cap?: number;
  look?: number;
}
const arc = (ce: number, cn: number, r: number, a0: number, a1: number, n = 10): P[] =>
  Array.from({ length: n + 1 }, (_, i): P => {
    const a = ((a0 + ((a1 - a0) * i) / n) * Math.PI) / 180;
    return [ce + Math.sin(a) * r, cn + Math.cos(a) * r];
  });
const oval: P[] = [
  ...arc(-5, 11, 45, -90, 0),
  ...arc(5, 11, 45, 0, 90),
  ...arc(5, -11, 45, 90, 180),
  ...arc(-5, -11, 45, 180, 270),
];
const turned = (p: P[]) => p.map(([e, n]): P => [-e, -n]);
const back = (p: P[]) => p.slice().reverse();
/** Half the platforms' loop: up the west lane, over J1, round the north apron, over the island's jump to the east. */
const j1 = jumpAt(JUMPS[0]),
  j6 = jumpAt(JUMPS[5]);
const run = (j: ReturnType<typeof jumpAt>, a: number, b: number): P[] => [
  [j.lip[0] + j.dir[0] * a, j.lip[1] + j.dir[1] * a],
  [j.lip[0] + j.dir[0] * b, j.lip[1] + j.dir[1] * b],
];
const half: P[] = [
  [-58, -31],
  [-60, -22],
  [-57, -8],
  [-55, 6],
  [-57, 22],
  [-59, 32],
  ...run(j1, -10, 14),
  [-28, 66],
  [-10, 69],
  [8, 69],
  [22, 66],
  ...run(j6, -10, 17),
];
/** J1 and J4 are taken out of the lane beside the ramp. */
const laneRun = (J: ReturnType<typeof jumpAt>, west: boolean): P[] => {
  const lane: P[] = [
    [-55, 0],
    [-57, 22],
    [-59, 32],
  ];
  return [...(west ? lane : turned(lane)), ...run(J, -10, 24)];
};
const jumps: Line[] = JUMPS.map((j, i) => {
  const J = jumpAt(j);
  return {
    name: `jump ${i + 1} (from 14 m)`,
    pts: i % 3 === 0 ? laneRun(J, j.e < 0) : run(J, -23, i % 3 === 2 ? 24 : 34),
    y: 0,
    v0: 3,
    end: 0.8,
  };
});
export const LINES: Line[] = [
  { name: "hall loop, clockwise", pts: oval, y: HALL, v0: 20, loop: true },
  { name: "hall loop, the other way", pts: back(oval), y: HALL, v0: 20, loop: true },
  { name: "platforms' grand loop", pts: [...half, ...turned(half)], y: 0, v0: 14, loop: true, cap: 27 },
  {
    name: "round the island",
    pts: [
      ...arc(-19, 30, 12, -90, 0, 6).map(([e, n]): P => [e, n + 0]),
      ...arc(19, 30, 12, 0, 90, 6),
      ...arc(19, -30, 12, 90, 180, 6),
      ...arc(-19, -30, 12, 180, 270, 6),
    ],
    y: 0,
    v0: 14,
    loop: true,
  },
  ...jumps,
  {
    name: "north stair up",
    pts: [
      [-18, -30],
      [-18, 62],
    ],
    y: 0,
    v0: 14,
    end: HALL + 0.8,
  },
  {
    name: "north stair down",
    pts: [
      [-18, 66],
      [-18, -40],
    ],
    y: HALL,
    v0: 14,
    end: 0.8,
  },
  {
    name: "south stair up",
    pts: [
      [18, 30],
      [18, -50],
    ],
    y: 0,
    v0: 14,
    end: HALL + 0.8,
  },
  {
    name: "south stair down",
    pts: [
      [18, -54],
      [18, 40],
    ],
    y: HALL,
    v0: 14,
    end: 0.8,
  },
  {
    name: "west ramp up",
    pts: [
      [-65, -50],
      [-65, 60],
    ],
    y: 0,
    v0: 14,
    end: HALL + 0.8,
  },
  {
    name: "west ramp down",
    pts: [
      [-65, 66],
      [-65, -50],
    ],
    y: HALL,
    v0: 14,
    end: 0.8,
  },
  {
    name: "east ramp up",
    pts: [
      [65, 28],
      [65, 6],
      [65, -60],
    ],
    y: 0,
    v0: 10,
    end: HALL + 0.8,
  },
  {
    name: "east ramp down",
    pts: [
      [65, -66],
      [65, 12],
      [58, 40],
    ],
    y: HALL,
    v0: 14,
    end: 0.8,
  },
  {
    name: "mezzanine, over it",
    pts: [
      [-60, -52],
      [-62, -62],
      [-56, -68],
      [-46, -68],
      [60, -68],
    ],
    y: HALL,
    v0: 10,
  },
  {
    name: "under the north stair",
    pts: [
      [-36, 28.5],
      [10, 28.5],
    ],
    y: 0,
    v0: 12,
    end: 0.8,
  },
];

const DECK: Record<string, number> = {
  catwalk: HALL + CATWALK.h,
  ledge: HALL + LEDGE.h,
  sill: HALL + SILL.h,
  rotunda: HALL + ROTUNDA.h,
};
/** Every car over every boost ramp from a crawl to the fastest its run-up allows: is it on the deck it was aimed at when it
 * first comes down, and does it stay there on the brake? */
export function boostRampRuns(world: (car: string) => World, verbose: boolean): number {
  let bad = 0;
  for (const B of BOOSTS) {
    for (const v0 of [0, 10, 20, 30, 40]) {
      let on = 0,
        stay = 0;
      const lost: string[] = [];
      for (const car of CAR_IDS) {
        const w = world(car);
        const b = w.cars[0].body;
        const a = (-B.to * Math.PI) / 180,
          back = v0 ? 16 : 9;
        b.pos = { x: -B.e - Math.sin(a) * back, y: HALL + 1, z: B.n - Math.cos(a) * back };
        b.q = qYaw(a);
        b.vel = { x: Math.sin(a) * v0, y: 0, z: Math.cos(a) * v0 };
        let air = 0,
          land = -1;
        for (let i = 0; i < 480; i++) {
          w.step([
            {
              ...IDLE,
              throttle: land < 0 ? 1 : 0,
              brake: land >= 0 && Math.hypot(b.vel.x, b.vel.z) > 6 ? 1 : 0,
              handbrake: land >= 0,
            },
          ]);
          const down = b.wheels.filter((q) => q.contact).length;
          if (!down) air++;
          else {
            if (land < 0 && air > 40 && down >= 2) land = b.pos.y;
            if (land < 0 && air <= 40) air = 0;
          }
        }
        const deck = DECK[B.at];
        if (land > deck - 0.5) on++;
        else lost.push(`${car} landed at y ${land.toFixed(1)}`);
        if (b.pos.y > deck - 0.5) stay++;
      }
      // (40 m/s is more than the run-up gives anybody but a car thrown at it)
      if (on < CAR_IDS.length && v0 <= 30) bad++;
      console.log(
        `boost ramp to the ${B.at.padEnd(8)} at ${String(v0).padStart(2)} m/s: on the deck ${on}/13, still there ${stay}/13`,
      );
      if (lost.length && verbose) console.log("     " + lost.join("; "));
    }
  }
  return bad;
}
