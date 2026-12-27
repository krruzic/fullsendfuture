// The driving stick's rules compared with a scripted thumb (no browser): the same driver takes the same cones through
// the real StickPad -> TouchDrive -> sim, with the gas as a plain axis, with the gas kept while the thumb rolls to the
// side (the default), with AUTO-GAS, and on CLASSIC. The thumb is a rough model, not a person: it lags, has a top
// speed, trembles, lands a little off, and swings about its base, so a push to one side dips. Lap times rank the
// rules; they say nothing about comfort.
// Usage: node --experimental-transform-types tools/touchfeel.ts [--dip=0.45]
import { StickPad } from "../src/app/touchStick.ts";
import { TOUCH_DEFAULTS, TouchDrive, touchPlan, type TouchOpts } from "../src/app/touchMap.ts";
import type { ArenaDef } from "../src/sim/arena.ts";
import { fwdOf } from "../src/sim/car.ts";
import { defaultTuning } from "../src/sim/tuning.ts";
import { IDLE, World } from "../src/sim/world.ts";

const FLAT: ArenaDef = {
  name: "flat",
  size: 4000,
  prims: [{ t: "box", p: [0, -1, 0], s: [4000, 2, 4000] }],
  spawns: [{ p: [0, 1.2, 0], yaw: 0 }],
  weapons: [],
  powerSpots: [[0, -100, 0]],
  powers: [],
};
/** Slalom, a hairpin, sweepers, a chicane back (x, z in metres). */
const CONES: [number, number][] = [
  [0, 60],
  [18, 95],
  [-18, 130],
  [18, 165],
  [50, 185],
  [75, 160],
  [70, 100],
  [100, 70],
  [130, 100],
  [125, 40],
  [80, 10],
  [40, 30],
  [30, -20],
  [0, -30],
];

/** How far a full push to the right drags the thumb down (1: a stiff thumb at 45 degrees). */
const DIP = Number(process.argv.find((a) => a.startsWith("--dip="))?.slice(6) ?? 0.45);

interface Kind {
  name: string;
  o: Partial<TouchOpts>;
  hold?: boolean;
}
const KINDS: Kind[] = [
  { name: "stick, plain axis", o: {}, hold: false },
  { name: "stick, gas held to the side", o: {} },
  { name: "stick, AUTO-GAS", o: { autoGas: true } },
  { name: "CLASSIC", o: { classic: true } },
];

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

function lap(k: Kind, seed: number) {
  const o = { ...TOUCH_DEFAULTS, ...k.o };
  const plan = touchPlan(844, 390, { l: 47, t: 0, r: 47, b: 21 }, o, false);
  let now = 0;
  const pad = new StickPad({ clock: () => now });
  pad.drive = !o.classic;
  pad.setLayout({ stick: { ...plan.stick, mode: "floating", deadzone: 0.1 }, buttons: [] });
  const drive = new TouchDrive();
  if (k.hold === false) drive.holdGas = false;
  const w = new World({ arena: FLAT, players: [{ team: 0 }], seed: 1, tuning: defaultTuning() });
  let r = seed * 7919 + 1;
  const rnd = () => ((r = (r * 48271) % 2147483647) / 2147483647) * 2 - 1;
  const R = plan.stick.radius;
  const z = plan.stick.zone;
  const X = z.x + z.w * 0.45 + rnd() * R * 0.4,
    Y = z.y + z.h * 0.6 + rnd() * R * 0.4;
  pad.down(1, X, Y);
  let tx = 0,
    ty = 0,
    nx = 0,
    ny = 0,
    at = 0,
    ticks = 0,
    lost = 0,
    stray = 0,
    missed = 0,
    wide = 0,
    since = 0;
  const lag: [number, number, string][] = [];
  for (; ticks < 60 * 90 && at < CONES.length; ticks++) {
    now += 1 / 60;
    const b = w.cars[0].body;
    const [cx, cz] = CONES[at];
    const dx = cx - b.pos.x,
      dz = cz - b.pos.z;
    const dist = Math.hypot(dx, dz);
    const f = fwdOf(b.q);
    const err = wrap(Math.atan2(dx, dz) - Math.atan2(f.x, f.z));
    const v = Math.hypot(b.vel.x, b.vel.z);
    // round it (near and no longer closing), or lost it
    if (dist < 4 || (dist < 14 && dx * b.vel.x + dz * b.vel.z < 0) || ticks - since > 900) {
      wide += dist;
      at++;
      since = ticks;
      continue;
    }
    // what the driver wants: point at the cone, no faster than the turn to it takes: lift, or brake
    const steer = Math.max(-1, Math.min(1, -err * 1.8));
    const limit = 11 + 24 * Math.max(0, 1 - Math.abs(err)) * Math.min(1, dist / 35);
    const want = v > limit + 7 ? "brake" : v > limit ? "lift" : "gas";
    const fwd = { gas: o.autoGas ? 0 : 0.85, lift: -0.2 - 0.3 * Math.abs(steer), brake: -0.85 }[want];
    lag.push([steer, o.classic ? 0 : fwd, want]);
    const [ws, wf, wb] = lag.length > 9 ? lag.shift()! : lag[0];
    // the thumb: toward there at up to 9 radii a second, trembling, dipping as it swings right (up as it goes left)
    nx = nx * 0.96 + rnd() * 0.02;
    ny = ny * 0.96 + rnd() * 0.02;
    const gx = ws * 1.05,
      gy = wf - gx * DIP;
    const go = Math.min(1, 0.15 / Math.max(1e-6, Math.hypot(gx - tx, gy - ty)));
    tx += (gx - tx) * Math.max(go * 0.9, 0.05);
    ty += (gy - ty) * Math.max(go * 0.9, 0.05);
    pad.move(1, X + (tx + nx) * R, Y - (ty + ny) * R);
    const [sx, sy] = pad.output();
    const held = {
      gas: !!o.classic && wb === "gas",
      brake: !!o.classic && wb === "brake",
      fire: false,
      wings: false,
      slide: false,
    };
    const c = drive.apply({ ...IDLE, steer: sx, pitch: -sy }, held, o, false, b);
    if (wb === "gas" && c.throttle < 0.5) lost++;
    if (wb !== "brake" && c.brake > 0.1) stray++;
    if (wb === "brake" && c.brake < 0.3) missed++;
    w.step([c]);
  }
  return { t: ticks / 60, lost: lost / ticks, stray: stray / ticks, missed: missed / ticks, wide: wide / CONES.length };
}

for (const k of KINDS) {
  const L = Array.from({ length: 12 }, (_, i) => lap(k, i + 1));
  const m = (f: (x: (typeof L)[number]) => number) => L.reduce((a, x) => a + f(x), 0) / L.length;
  const s = L.map((x) => x.t).sort((a, b) => a - b);
  console.log(
    `${k.name.padEnd(28)} lap ${m((x) => x.t).toFixed(1)} s (${s[0].toFixed(1)}-${s[11].toFixed(1)})  gas lost ${(100 * m((x) => x.lost)).toFixed(1)}%  stray brake ${(100 * m((x) => x.stray)).toFixed(1)}%  missed brake ${(100 * m((x) => x.missed)).toFixed(1)}%  passes the cones at ${m((x) => x.wide).toFixed(1)} m`,
  );
}
