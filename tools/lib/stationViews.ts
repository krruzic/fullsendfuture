// The Station's views for tools/stationshots.ts, on the plan: e east, y up from the platforms (the hall's floor is 8), n north;
// `to` in degrees from north, clockwise. `t`: the battle's second (seed 1: the first train is in at 15.7, stands 21.7 to
// 25.7 on track 2, gone at 32.4; the next one on track 1 from 36.6).
export interface Shot {
  name: string;
  hour?: number | "own";
  t?: number;
  /** Seconds the cars drive before the picture. */
  run?: number;
  players?: number;
  size?: [number, number];
  cam?: {
    p: [number, number, number];
    at: [number, number, number];
    up?: [number, number, number];
    fov?: number;
    near?: number;
  };
  cars?: { e: number; y: number; n: number; to: number; v?: number; go?: boolean; steer?: number; throttle?: number }[];
}
const top = (name: string, near: number): Shot => ({
  name,
  size: [1500, 1500],
  cam: { p: [0, 400, 0], at: [0, 0, 0], up: [0, 0, 1], fov: 24.5, near },
});
const strip = (i: number, t: number): Shot => ({
  name: `train-${i}`,
  t,
  cars: [{ e: 34, y: 0, n: -8, to: 60 }],
  cam: { p: [30, 4.6, -46], at: [43, 1, 10], fov: 70 },
});
export const VIEWS: Shot[] = [
  top("top-hall", 300),
  top("top-platforms", 393.6),
  strip(1, 14.6),
  strip(2, 16.6),
  strip(3, 19),
  strip(4, 23.6),
  strip(5, 27.6),
  strip(6, 30.5),
  { name: "hall-wide", cam: { p: [-40, 24, -66], at: [8, 11, 20], fov: 78 } },
  { name: "hall-chase", cars: [{ e: 34, y: 8, n: -34, to: -20, v: 18 }] },
  { name: "platform-chase", cars: [{ e: -52, y: 0, n: 0, to: 0, v: 16 }] },
  { name: "platform-wide", cam: { p: [-30, 5.6, -66], at: [6, 2, 10], fov: 74 } },
];
