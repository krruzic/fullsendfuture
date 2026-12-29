// The Stadium's lines through the hoop, flown in the real sim: every line, light / stock / heavy cars, a range of
// approach speeds, on line and off it (metres aside, degrees across), throttle held, with and without steering. Per line: how many
// go through the ring, how many take the repair in it, where they cross, how they land, the hardest hit after it.
//   node --experimental-transform-types tools/hoopcheck.ts [--v] [--line=south]
import { BATTLE_ARENAS, HOOP } from "../src/sim/arenas/battle.ts";
import { fwdOf, upOf, wheelsDown } from "../src/sim/car.ts";
import { qYaw } from "../src/sim/math.ts";
import { defaultTuning } from "../src/sim/tuning.ts";
import { IDLE, World } from "../src/sim/world.ts";

const verbose = process.argv.includes("--v");
const only = process.argv.find((a) => a.startsWith("--line="))?.slice(7);
/** +1 when a positive steer turns toward -x seen along +z. */
const STEER = 1;
const RAD = Math.PI / 180;
/** Where each line starts (on the floor / deck it stands on), its heading and the speeds a driver brings. */
const LINES = [
  { name: "south", p: [0, 1, -78], yaw: 0, v: [0, 10, 20, 28, 36, 44] },
  { name: "roof", p: [0, 6, -12], yaw: 0, v: [5, 10, 15, 20, 25, 30] },
  { name: "north", p: [0, 1, 104], yaw: 180, v: [0, 8, 14, 20, 26, 32] },
];
const CARS = ["apex", "interceptor", "stomper"];
/** Metres aside, degrees across, and whether the driver steers back to the line. */
const OFF = [
  [0, 0, 0],
  [2, 0, 0],
  [-3, 0, 0],
  [0, 2, 0],
  [7, 0, 1],
  [-5, 8, 1],
  [4, 12, 1],
];
const def = BATTLE_ARENAS.stadium;
const radius = def.powerReach?.[0] ?? defaultTuning().rules.pickupRadius;

for (const L of LINES) {
  if (only && only !== L.name) continue;
  let n = 0,
    thru = 0,
    got = 0,
    roofs = 0,
    wrecks = 0;
  const ys: number[] = [],
    hits: number[] = [];
  for (const car of CARS)
    for (const v of L.v)
      for (const [side, deg, steers] of OFF) {
        const w = new World({ arena: def, players: [{ team: 0, car }], seed: 1, tuning: defaultTuning() });
        for (const p of w.powers) p.readyAt = 0;
        const b = w.cars[0].body;
        const yaw = L.yaw + deg;
        const s = Math.sin(yaw * RAD),
          c = Math.cos(yaw * RAD);
        b.pos = { x: L.p[0] + side, y: L.p[1], z: L.p[2] };
        b.q = qYaw(yaw * RAD);
        b.vel = { x: s * v, y: 0, z: c * v };
        const go = Math.cos(L.yaw * RAD);
        let cross: number[] | null = null,
          near = 99,
          hit = 0,
          hitAt: number[] = [],
          land: number[] | null = null,
          landUp = 1,
          prev = v,
          dead = false;
        for (let i = 0; i < 60 * 7; i++) {
          const z0 = b.pos.z;
          // (a plain driver: aims at a point 25 m ahead on the line)
          const f = fwdOf(b.q);
          const want = Math.atan2(go * (HOOP.x - b.pos.x), 25) * (steers && Math.abs(b.pos.z - HOOP.z) > 30 ? 1 : 0);
          const err = want - Math.atan2(f.x * go, f.z * go);
          const steer = steers && want !== 0 ? Math.max(-1, Math.min(1, -err * 3)) * STEER : 0;
          w.step([{ ...IDLE, throttle: 1, steer }]);
          if (!w.cars[0].alive) {
            dead = true;
            break;
          }
          near = Math.min(near, Math.hypot(b.pos.x - HOOP.x, b.pos.y - HOOP.y, b.pos.z - HOOP.z));
          const sp = Math.hypot(b.vel.x, b.vel.z);
          if (!cross && (z0 - HOOP.z) * (b.pos.z - HOOP.z) <= 0) cross = [b.pos.x, b.pos.y, b.vel.z * go, b.vel.y];
          if (prev - sp > 3 && prev - sp > hit) ((hit = prev - sp), (hitAt = [b.pos.x, b.pos.y, b.pos.z]));
          if (cross && !land && wheelsDown(b) >= 2) ((land = [b.pos.x, b.pos.y, b.pos.z]), (landUp = upOf(b.q).y));
          prev = sp;
          if (land && i > 60 * 5) break;
        }
        n++;
        const through = !!cross && Math.hypot(cross[0] - HOOP.x, cross[1] - HOOP.y) < HOOP.ri;
        if (through) thru++;
        if (through && near < radius) got++;
        if (landUp < 0.3) roofs++;
        if (dead) wrecks++;
        if (cross) ys.push(cross[1] - HOOP.y);
        hits.push(hit);
        if (verbose) {
          const f = (a: number[] | null) => (a ? a.map((q) => q.toFixed(1)).join(", ") : "-");
          console.log(
            `  ${L.name} ${car.padEnd(11)} v ${String(v).padStart(2)} off ${side}/${deg}${steers ? "s" : ""}: ${through ? "THRU" : "miss"} near ${near.toFixed(1)} ` +
              `cross ${f(cross)} | land ${f(land)} up ${landUp.toFixed(2)} | hit ${hit.toFixed(0)} at ${f(hitAt)}${dead ? " WRECK" : ""}`,
          );
        }
      }
  ys.sort((a, b) => a - b);
  hits.sort((a, b) => a - b);
  const q = (a: number[], t: number) => (a.length ? a[Math.floor((a.length - 1) * t)].toFixed(1) : "-");
  console.log(
    `${L.name.padEnd(6)} through ${thru}/${n}  repair ${got}/${n}  height off the middle p10 ${q(ys, 0.1)} p50 ${q(ys, 0.5)} p90 ${q(ys, 0.9)}  ` +
      `hits p50 ${q(hits, 0.5)} p90 ${q(hits, 0.9)} m/s  on the roof ${roofs}  wrecks ${wrecks}`,
  );
}
