// HIRISE raced: every car driven flat out (pure pursuit, braking only for the line's own bends) round each deck's
// loop, up and down the straight ramps and the corkscrew, across the lift and through under ramp 1. Per route: the
// mean speed, body contacts that cost more than 2 m/s, and runs that did not finish.
//   node --experimental-transform-types tools/hirace.ts [--defs=file.ts] [--v]
import { CAR_IDS } from "../src/sim/cars.ts";
import { fwdOf, leftOf, newCarBody } from "../src/sim/car.ts";
import type { ArenaDef } from "../src/sim/arena.ts";
import { len, qYaw, v3 } from "../src/sim/math.ts";
import { defaultTuning } from "../src/sim/tuning.ts";
import { IDLE, World, type Command } from "../src/sim/world.ts";
import { heavy } from "./lib/queue.ts";

const opt = (n: string) =>
  process.argv
    .slice(2)
    .find((a) => a.startsWith(`--${n}=`))
    ?.slice(n.length + 3);
const V = process.argv.includes("--v");
const { hirise } = (await import(opt("defs") ?? "../src/sim/arenas/hirise.ts")) as { hirise: () => ArenaDef };
await heavy("hirace");
const def: ArenaDef = { ...hirise(), weapons: [], powers: [], powerSpots: [[-60, 60, 40]] };
type P = [number, number, number];
const loop = (y: number, n: number, s: number, w: number, e: number, laps = 2): P[] => {
  const one: P[] = [
    [0, y, s],
    [e - 12, y, s],
    [e - 3, y, s + 3],
    [e, y, s + 12],
    [e, y, n - 12],
    [e - 3, y, n - 3],
    [e - 12, y, n],
    [w + 12, y, n],
    [w + 3, y, n - 3],
    [w, y, n - 12],
    [w, y, s + 12],
    [w + 3, y, s + 3],
    [w + 12, y, s],
  ];
  return Array.from({ length: laps }, () => one).flat();
};
const helix = (up: boolean): P[] => {
  const out: P[] = [[-16, 0, -25]];
  for (let a = 0; a <= 1080; a += 15) {
    const t = Math.floor((a + 26) / 360),
      k = Math.max(0, Math.min(1, (a - t * 360 - 26) / 308));
    const r = 13 + (up ? 1.2 : -1.2);
    const c = (a * Math.PI) / 180;
    out.push([-47 + Math.cos(c) * r, Math.min(24, t * 8 + k * 8), -25 + Math.sin(c) * r]);
  }
  out.push([-24, 24, -28], [0, 24, -26]);
  return up ? out : out.reverse();
};
const rev = (p: P[]) => p.slice().reverse();
const ramps: P[] = [
  [20, 0, -32], [46, 0, -34], [58, 0, -28], [60, 0, -18], [60, 4, 0], [60, 8, 20], [58, 8, 32], [50, 8, 38],
  [40, 8, 38], [24, 12, 38], [4, 16, 38], [-5, 16, 38], [-24, 20, 38], [-42, 24, 38], [-49, 24, 36], [-53, 24, 30], [-52, 24, 23], [-43, 24, 18],
  [-32, 24, 17], [0, 24, 18],
]; // prettier-ignore
const routes: Record<string, P[]> = {};
["P1", "P2", "P3", "roof"].forEach((d, lv) => {
  routes[`${d} inner loop`] = loop(lv * 8, 16, -16, -17, 36);
  routes[`${d} outer loop`] = loop(lv * 8, 26, -26, -22, 47);
});
Object.assign(routes, { "ramps up": ramps, "ramps down": rev(ramps), "corkscrew up": helix(true) });
routes["corkscrew down"] = helix(false);
routes["P1 lift, N-S"] = [[-1, 0, 34], [-1, 0, 20], [-1, 0, 0], [-1, 0, -18], [-1, 0, -32]]; // prettier-ignore
routes["P1 past ramp 1"] = [[26, 0, 36], [42, 0, 34], [53, 0, 30], [59, 0, 22], [58, 0, 13], [48, 0, 9], [34, 0, 12]]; // prettier-ignore

let runs = 0,
  hits = 0,
  fails = 0,
  vsum = 0;
for (const [name, path] of Object.entries(routes)) {
  let v = 0,
    h = 0,
    f = 0;
  const where: string[] = [];
  for (const car of CAR_IDS) {
    const w = new World({ arena: def, players: [{ team: 0, car }, { team: 1 }], seed: 1, tuning: defaultTuning() });
    const c = w.cars[0];
    const [a, b] = path;
    c.body = newCarBody(c.T, v3(a[0], a[1] + 1.1, a[2]), qYaw(Math.atan2(b[0] - a[0], b[2] - a[2])));
    c.safeUntil = 1e9;
    w.cars[1].body = newCarBody(w.cars[1].T, v3(-60, 1.1, 38), qYaw(0));
    let k = 1,
      dist = 0,
      t = 0,
      idle = 0,
      last = 0,
      hitAt = -9;
    for (; t < 90 && k < path.length && idle < 3; t += w.dt) {
      const p = c.body.pos;
      while (k < path.length && Math.hypot(path[k][0] - p.x, path[k][2] - p.z) < 7) k++;
      if (k >= path.length) break;
      // the aim: this far along the line from here; the speed the bends in the next stretch allow
      const sp = len(c.body.vel);
      let ax = p.x,
        az = p.z,
        left = 5 + sp * 0.32,
        j = k;
      while (j < path.length && left > 0) {
        const dx = path[j][0] - ax,
          dz = path[j][2] - az,
          d = Math.hypot(dx, dz);
        const m = Math.min(1, left / Math.max(d, 1e-3));
        ((ax += dx * m), (az += dz * m), (left -= d));
        if (left > 0) j++;
      }
      let lim = 60,
        run = Math.hypot(path[k][0] - p.x, path[k][2] - p.z);
      for (let i = k; i + 1 < path.length && run < 60; i++) {
        const q = path[i - 1],
          r = path[i],
          s = path[i + 1];
        const l1 = Math.hypot(r[0] - q[0], r[2] - q[2]),
          l2 = Math.hypot(s[0] - r[0], s[2] - r[2]);
        let turn = Math.atan2(s[0] - r[0], s[2] - r[2]) - Math.atan2(r[0] - q[0], r[2] - q[2]);
        turn = Math.abs(turn - Math.round(turn / (2 * Math.PI)) * 2 * Math.PI);
        const R = (l1 + l2) / 2 / Math.max(turn, 0.02);
        lim = Math.min(lim, Math.sqrt(9 * R + 24 * Math.max(0, run - 3)));
        run += l2;
      }
      const f0 = fwdOf(c.body.q),
        l0 = leftOf(c.body.q);
      const g = Math.atan2((ax - p.x) * l0.x + (az - p.z) * l0.z, (ax - p.x) * f0.x + (az - p.z) * f0.z);
      const cmd: Command = { ...IDLE, steer: Math.max(-1, Math.min(1, -g * 2.6)) };
      if (sp > lim + 2) cmd.brake = Math.min(1, (sp - lim) / 8);
      else if (sp < lim) cmd.throttle = 1;
      w.step([cmd, IDLE]);
      const now = len(c.body.vel);
      dist += now * w.dt;
      idle = now < 1.5 && t > 1 ? idle + w.dt : 0;
      if (c.body.bodyContact && last - now > 2 && t - hitAt > 0.7) {
        hitAt = t;
        h++;
        where.push(`${car} ${p.x.toFixed(0)},${p.y.toFixed(0)},${p.z.toFixed(0)} -${(last - now).toFixed(0)}`);
      }
      last = now;
    }
    if (k < path.length) {
      f++;
      where.push(`${car} STOPPED ${c.body.pos.x.toFixed(0)},${c.body.pos.y.toFixed(0)},${c.body.pos.z.toFixed(0)}`);
    }
    v += dist / t;
  }
  const n = CAR_IDS.length;
  ((runs += n), (hits += h), (fails += f), (vsum += v));
  console.log(
    `${name.padEnd(18)} mean ${(v / n).toFixed(1).padStart(5)} m/s  hits ${(h / n).toFixed(1)} a run  not finished ${f} / ${n}`,
  );
  if (V && where.length) console.log("    " + where.slice(0, 9).join(" | "));
}
console.log(
  `all: ${(vsum / runs).toFixed(1)} m/s, ${(hits / runs).toFixed(2)} hits a run, ${fails} of ${runs} not finished`,
);
