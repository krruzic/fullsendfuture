// Atomic's bowl, ridden in the real sim. hold: a driver steers to stay at a height on the bank at a speed, three laps'
// worth of joints (height held, wheels off, scrapes, hops); climb: straight at the bank at an angle and a speed, hands
// off, then steering back down (how high, how long in the air, how it lands, the speed it keeps).
//   node --experimental-transform-types tools/bowlride.ts [hold|climb|all] [--v [--deg=90] [--speed=35]]
import { fwdOf, upOf, wheelsDown, type CarBody } from "../src/sim/car.ts";
import { dot, len } from "../src/sim/math.ts";
import { climb, hold } from "../test/bowl.ts";

const args = process.argv.slice(2);
const what = args.find((a) => !a.startsWith("--")) ?? "all";
const verbose = args.includes("--v");
const CARS = ["apex", "interceptor", "stomper"];
const f1 = (...q: number[]) => q.map((x) => x.toFixed(1)).join(" ");
const trace = (t: number, b: CarBody) => {
  if (Math.round(t * 60) % 12) return;
  const slip = (Math.acos(Math.min(1, dot(fwdOf(b.q), b.vel) / (len(b.vel) || 1))) * 180) / Math.PI;
  const up = upOf(b.q);
  console.log(
    `${t.toFixed(2)}  at ${f1(b.pos.x, b.pos.y, b.pos.z)}  v ${f1(b.vel.x, b.vel.y, b.vel.z)}  up ${up.y.toFixed(2)}`,
    `slip ${slip.toFixed(0)} wheels ${wheelsDown(b)}${b.bodyContact ? " body" : ""}`,
  );
};

const f = (n: number, d = 1) => n.toFixed(d).padStart(6);
if (what !== "climb") {
  console.log("hold     car          v    h |  y lo   y hi  v avg  v min  <4 wheels %  body %  hit");
  for (const car of CARS)
    for (const v of [15, 20, 25, 30, 36, 45, 55])
      for (const h of [3, 6, 9]) {
        const r = hold(car, v, h);
        console.log(
          `hold ${car.padEnd(12)} ${f(v, 0)} ${f(h, 0)} |${f(r.lo)} ${f(r.hi)} ${f(r.v)} ${f(r.minV)}  ${f(r.off)}      ${f(r.hits)} ${f(r.worst)}`,
        );
      }
}
if (what !== "hold") {
  console.log("climb    car          v  deg |    top   air s   hops   hit   roof   back s  v back");
  for (const car of verbose ? ["interceptor"] : CARS)
    for (const v of verbose
      ? [Number(args.find((a) => a.startsWith("--speed="))?.slice(8) ?? 35)]
      : [15, 25, 35, 45, 55])
      for (const d of verbose
        ? [Number(args.find((a) => a.startsWith("--deg="))?.slice(6) ?? 90)]
        : [15, 30, 45, 60, 90]) {
        const r = climb(car, v, d, verbose ? trace : undefined);
        console.log(
          `climb ${car.padEnd(12)}${f(v, 0)} ${f(d, 0)} |${f(r.top)} ${f(r.maxAir, 2)} ${f(r.hops, 0)} ${f(r.hit)} ${f(r.roof)} ${f(r.back, 2)} ${f(r.vBack)}`,
        );
      }
}
