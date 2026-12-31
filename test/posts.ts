// Posts, trunks and corners (src/sim/car.ts collidePosts): whatever is thinner than a car used to slip in between its
// body spheres and hold it. The worst cases of the matrix that found it (docs/decisions.md, 2026-12-30): nothing gets
// into the car, a hit off the middle slides past with the throttle held, reverse always frees it, and a flat wall is
// what it was.
import { buildArena, type ArenaDef, type Prim } from "../src/sim/arena.ts";
import { newCarBody, NO_INPUT, stepCar, type DriveInput } from "../src/sim/car.ts";
import { carTuning } from "../src/sim/cars.ts";
import { qYaw, rotInv, sub } from "../src/sim/math.ts";
import { defaultTuning } from "../src/sim/tuning.ts";

type T = (name: string, f: () => void) => void;
type Ok = (c: unknown, msg: string) => void;

const worldOf = (prims: Prim[]) => {
  const def: ArenaDef = {
    name: "posts",
    size: 400,
    prims: [{ t: "box", p: [0, -1, 0], s: [400, 2, 400] }, ...prims],
    spawns: [],
    weapons: [],
    powerSpots: [],
    powers: [],
  };
  return buildArena(def).world;
};
const H = 1 / 120;
const CARS = ["vortex", "pip", "stomper", "monarch"];
const POSTS: [string, number, Prim][] = [
  ["pole", 0.1, { t: "cyl", p: [0, 0, 0], r: 0.1, h: 6 }],
  ["trunk", 0.3, { t: "cyl", p: [0, 0, 0], r: 0.3, h: 6 }],
  ["square post", 0.15, { t: "box", p: [0, 3, 0], s: [0.3, 6, 0.3] }],
  ["bollard", 0.12, { t: "cyl", p: [0, 0, 0], r: 0.12, h: 1 }],
];

/** Runs a car at v along +z, turned by `yaw` degrees, at the post at the origin `off` m to its left; 0.25 s after it
 * touches, `then` takes over. How deep the post got (m inside the hull), and how long until the car was 4 m away. */
function hit(
  world: ReturnType<typeof worldOf>,
  r: number,
  car: string,
  yaw: number,
  off: number,
  v: number,
  first: Partial<DriveInput>,
  then: Partial<DriveInput>,
) {
  const T = carTuning(defaultTuning(), car);
  const rest = newCarBody(T, { x: 60, y: 0.95, z: 60 }, qYaw(0));
  for (let i = 0; i < 240; i++) stepCar(rest, NO_INPUT, world, T, H);
  const b = newCarBody(T, { x: -off, y: rest.pos.y, z: -3.4 - v * 0.05 }, qYaw((yaw * Math.PI) / 180));
  b.wheels.forEach((w, i) => (w.comp = rest.wheels[i].comp));
  b.vel = { x: 0, y: 0, z: v };
  const halfW = (0.55 * T.car.width) / 1.9 + T.car.bodyRadius + r,
    halfL = (1.55 * T.car.length) / 4.4 + T.car.bodyRadius + r;
  let at = -1,
    from = b.pos,
    lodged = 0;
  for (let k = 0; k < 600; k++) {
    if (at < 0 && first.brake) b.reversing = true;
    stepCar(b, { ...NO_INPUT, ...(at < 0 || k - at < 30 ? first : then) }, world, T, H);
    if (at < 0 && b.bodyContact) [at, from] = [k, { ...b.pos }];
    const q = rotInv(b.q, sub({ x: 0, y: b.pos.y, z: 0 }, b.pos));
    if (Math.min(halfW - Math.abs(q.x), halfL - Math.abs(q.z)) > 0.25) lodged += H;
    if (at >= 0 && Math.hypot(b.pos.x - from.x, b.pos.z - from.z) > 4) return { lodged, free: (k - at) * H };
  }
  return { lodged, free: at < 0 ? 0 : Infinity };
}

export function postTests(test: T, ok: Ok): void {
  const gas = { throttle: 1 },
    back = { brake: 1 };
  for (const [name, r, prim] of POSTS)
    test(`posts: a ${name} never lodges in a car, and it drives or backs off`, () => {
      const world = worldOf([prim]);
      for (const car of CARS) {
        const cases: [string, number, number, number, Partial<DriveInput>, Partial<DriveInput>][] = [
          ["nose, dead centre, then reverse", 0, 0, 25, gas, back],
          ["nose, off the middle, throttle held", 0, 0.6, 12, gas, gas],
          ["nose, corner, throttle held", 0, 0.8, 25, gas, gas],
          ["nose, corner, then reverse", 15, 0.8, 12, gas, back],
          ["tail, then forward", 180, 0.3, 12, back, gas],
          ["tail, off the middle, still backing", 180, 0.6, 12, back, back],
          ["sideways, between the wheels, then forward", 90, 0, 15, {}, gas],
          ["sideways, between the wheels, then reverse", 90, 0.6, 6, {}, back],
        ];
        for (const [what, yaw, off, v, first, then] of cases) {
          const h = hit(world, r, car, yaw, off, v, first, then);
          ok(h.lodged < 0.1, `${car}, ${what}: the post was inside it for ${h.lodged.toFixed(2)} s`);
          ok(h.free < 3, `${car}, ${what}: ${h.free.toFixed(2)} s to get 4 m away`);
        }
      }
    });

  test("posts: a flat wall, whole or of uneven blocks, meets the spheres only", () => {
    const blocks = (n: number) =>
      worldOf(
        Array.from({ length: n }, (_, i): Prim => {
          const w = 300 / n;
          return { t: "box", p: [-150 + (i + 0.5) * w, 3 + (i % 2), 1], s: [w, 6 + 2 * (i % 2), 2] };
        }),
      );
    for (const world of [blocks(1), blocks(75)])
      for (const car of CARS)
        for (const yaw of [0, 45, 85]) {
          const [x, z] = [0, 1].map((hull) => {
            const base = defaultTuning();
            base.car.postHull = hull;
            const T = carTuning(base, car);
            const a = (yaw * Math.PI) / 180;
            const b = newCarBody(T, { x: 0.4, y: 0.9, z: -8 }, qYaw(a));
            b.vel = { x: 25 * Math.sin(a), y: 0, z: Math.max(3, 25 * Math.cos(a)) };
            for (let i = 0; i < 240; i++) stepCar(b, { ...NO_INPUT, throttle: 1 }, world, T, H);
            return b.pos;
          });
          ok(x.x === z.x && x.y === z.y && x.z === z.z, `${car} at ${yaw} degrees: the wall hit changed`);
        }
  });
}
