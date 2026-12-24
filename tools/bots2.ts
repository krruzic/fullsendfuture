// CPU-driver stuck audit (headless, short): bots fight on every arena, CPU vs CPU and with a stationary human seat,
// and every car is watched from outside (not the bot's own idea of stuck):
//   stuck    alive and within 3 m of one spot for 1.5 s or more (the whole episode counts); turning round on the
//            spot (100 deg or more) is progress, spinning there (a full turn and more) is not
//   loiter   within 9 m of one spot for 6 s or more while moving (circling a pickup, bouncing off one wall)
// Each episode is classed where it starts (roof, pinned by a car, hung off its wheels, nose / tail on a wall,
// pivoting, unreachable goal, other). Prints stuck seconds per bot-minute, the longest episode and the classes;
// writes runs/bots2/<arena>/<tag>.png (top-down: floor by height, red = stuck, yellow = loiter, size = time) and
// runs/bots2/<tag>.json.
//   node --experimental-transform-types tools/bots2.ts [arena|all] [secs=60] [seeds=2] [--tag=after]
//        [--trace=cfg:seed:car:t0:t1] [--old=bot_old.ts]
// Before / after: `git show <rev>:src/sim/bot.ts > src/sim/bot_old.ts` (and its nav.ts as nav_old.ts, the import
// changed to match), run with --old=bot_old.ts --tag=before and without, side by side (the sim moves under parallel
// work), delete the copies after.
import { mkdirSync, writeFileSync } from "node:fs";
import { crc32, deflateSync } from "node:zlib";
import { BATTLE_ARENAS } from "../src/sim/arenas/battle.ts";
import { TEST_ARENA } from "../src/sim/arenas/test.ts";
import type { ArenaDef } from "../src/sim/arena.ts";
import { Bot as NewBot } from "../src/sim/bot.ts";
import { fwdOf, upOf, wheelsDown } from "../src/sim/car.ts";
import { CAR_IDS } from "../src/sim/cars.ts";
import { dist, len, type V3 } from "../src/sim/math.ts";
import { navFor } from "../src/sim/nav.ts";
import { defaultTuning } from "../src/sim/tuning.ts";
import { IDLE, World, type Command } from "../src/sim/world.ts";
import { heavy } from "./lib/queue.ts";

const ARENAS: Record<string, ArenaDef> = { test: TEST_ARENA, ...BATTLE_ARENAS };
const flags = process.argv.slice(2).filter((a) => a.startsWith("--"));
const args = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const which = args[0] && args[0] !== "all" ? [args[0]] : Object.keys(ARENAS);
// every arena at once is the long run: shorter by default (stuck time is reported per bot-minute either way);
// give secs / seeds to choose
const ALL = which.length > 1;
const SECS = Number(args[1] ?? (ALL ? 30 : 60));
const SEEDS = Number(args[2] ?? (ALL ? 1 : 2));
if (ALL && args[1] === undefined)
  console.log(`all arenas: ${SECS} s x ${SEEDS} seed by default (bots2.ts all 60 2 for the long run)`);
await heavy(`bots2 ${args.join(" ")}`);
// --old=<file>: the bot to measure instead (a copy of an older src/sim/bot.ts placed in src/sim/, for before / after)
const OLD = flags.find((f) => f.startsWith("--old="))?.slice(6);
const Bot: typeof NewBot = OLD ? (await import(`../src/sim/${OLD}`)).Bot : NewBot;
type Bot = NewBot;
/** --trace=cfg:seed:car:t0:t1 prints that bot's state every 0.1 s (arena = the first argument). */
const TRACE = flags
  .find((f) => f.startsWith("--trace="))
  ?.slice(8)
  .split(":");
const TAG = flags.find((f) => f.startsWith("--tag="))?.slice(6) ?? "after";

type Episode = {
  arena: string;
  cfg: string;
  seed: number;
  car: number;
  t: number;
  dur: number;
  p: V3;
  why: string;
  /** Ticks of the episode in each of the bot's driving modes. */
  modes?: Record<string, number>;
  /** The modes in order with their ticks (d / b / f / t / r; 0: under 1 m/s). */
  seq?: string;
};

function classify(w: World, bot: Bot, id: number): string {
  const car = w.cars[id];
  const b = car.body;
  if (upOf(b.q).y < 0.3) return "roof";
  if (w.cars.some((o) => o.id !== id && o.alive && dist(o.body.pos, b.pos) < 5.5)) return "pinned";
  if (wheelsDown(b) < 3) return "hung";
  const f = fwdOf(b.q);
  const ray = (s: number) =>
    w.arena.world.raycast({ x: b.pos.x, y: b.pos.y + 0.2, z: b.pos.z }, { x: f.x * s, y: 0, z: f.z * s }, 4)?.t ?? 9;
  if (ray(1) < 3.4) return "nose-wall";
  if (ray(-1) < 3.4) return "tail-wall";
  const st = bot.debug?.();
  if (st && !st.reachable) return "unreachable";
  if (Math.abs(b.w.y) > 0.8) return "pivoting";
  return "other";
}

const kills = { kills: 0, wrecks: 0 };

function run(name: string, cfg: "cpu" | "human", seed: number, eps: Episode[], loiters: Episode[]): number {
  const def = ARENAS[name];
  const T = defaultTuning();
  T.rules.killsToWin = 999;
  const n = 4;
  const w = new World({
    arena: def,
    players: Array.from({ length: n }, (_, i) => ({ team: i, car: CAR_IDS[(i * 5 + seed) % CAR_IDS.length] })),
    seed,
    tuning: T,
  });
  const first = cfg === "human" ? 1 : 0;
  const bots = w.cars.map((c) => new Bot(c.id, w, seed * 31));
  const yawOf = (i: number) => {
    const f = fwdOf(w.cars[i].body.q);
    return Math.atan2(f.x, f.z);
  };
  const anchor = w.cars.map((c) => ({
    p: { ...c.body.pos },
    t: 0,
    why: "",
    yaw: yawOf(c.id),
    turn: 0,
    spun: 0,
    modes: {} as Record<string, number>,
    seq: [] as [string, number][],
  }));
  const loit = w.cars.map((c) => ({ p: { ...c.body.pos }, t: 0, path: 0 }));
  const close = (i: number, now: number) => {
    const a = anchor[i];
    if (now - a.t >= 1.5)
      eps.push({
        arena: name,
        cfg,
        seed,
        car: i,
        t: a.t,
        dur: now - a.t,
        p: { ...a.p },
        why: a.why || "other",
        modes: a.modes,
        seq: a.seq.map(([m, n]) => `${m}${n}`).join(" "),
      });
    a.modes = {};
    a.seq = [];
  };
  const closeLoiter = (i: number, now: number) => {
    const l = loit[i];
    if (now - l.t >= 6 && l.path > (now - l.t) * 3)
      loiters.push({
        arena: name,
        cfg,
        seed,
        car: i,
        t: l.t,
        dur: now - l.t,
        p: { ...l.p },
        why: bots[i].debug().goal,
      });
  };
  const ticks = Math.round(SECS / w.dt);
  let botTicks = 0;
  for (let k = 0; k < ticks; k++) {
    const cmds: Command[] = bots.map((b, i) => (i < first ? IDLE : b.command(w)));
    w.step(cmds);
    for (const e of w.events) if (e.type === "kill") kills[e.weapon === "wreck" ? "wrecks" : "kills"]++;
    if (TRACE && TRACE[0] === cfg && Number(TRACE[1]) === seed && k % 6 === 0) {
      const [ci, t0, t1] = TRACE.slice(2).map(Number);
      if (w.time >= t0 && w.time <= t1) {
        const c = w.cars[ci].body,
          cm = cmds[ci],
          d = bots[ci].debug();
        const fx = (v: number) => v.toFixed(1);
        void fx;
        console.log(
          `t${fx(w.time)} p(${fx(c.pos.x)},${fx(c.pos.y)},${fx(c.pos.z)}) v${fx(len(c.vel))} up${fx(upOf(c.q).y)} ` +
            `wd${wheelsDown(c)} rev${+c.reversing} wy${fx(c.w.y)} | thr${fx(cm.throttle)} brk${fx(cm.brake)} ` +
            `st${fx(cm.steer)} hb${+cm.handbrake} fire${+cm.fire} | ${d.goal} ${d.mode} reach${+d.reachable} ` +
            `${w.cars[ci].weapon} ${classify(w, bots[ci], ci)} aim ${d.aim ? `${fx(d.aim.x)},${fx(d.aim.y)},${fx(d.aim.z)}` : "-"} hd${fx((Math.atan2(fwdOf(c.q).x, fwdOf(c.q).z) * 180) / Math.PI)}`,
        );
      }
    }
    for (let i = first; i < n; i++) {
      const c = w.cars[i];
      const a = anchor[i],
        l = loit[i];
      if (!c.alive) {
        close(i, w.time);
        closeLoiter(i, w.time);
        a.p = { ...c.body.pos };
        a.t = w.time;
        a.why = "";
        a.turn = a.spun = 0;
        l.p = { ...c.body.pos };
        l.t = w.time;
        l.path = 0;
        continue;
      }
      botTicks++;
      const md = bots[i].debug().mode.split("[")[0];
      a.modes[md] = (a.modes[md] ?? 0) + 1;
      const tag = md[0] + (len(c.body.vel) < 1 ? "0" : "");
      if (a.seq.at(-1)?.[0] !== tag) a.seq.push([tag, 1]);
      else a.seq.at(-1)![1]++;
      l.path += len(c.body.vel) * w.dt;
      const y = yawOf(i);
      let dy = y - a.yaw;
      dy -= Math.round(dy / (2 * Math.PI)) * 2 * Math.PI;
      a.yaw = y;
      a.turn += dy;
      a.spun += Math.abs(dy);
      const turned = Math.abs(a.turn) > (100 * Math.PI) / 180 && a.spun < 2 * Math.PI;
      if (dist(c.body.pos, a.p) > 3 || turned) {
        if (!turned) a.spun = 0;
        close(i, w.time);
        a.p = { ...c.body.pos };
        a.t = w.time;
        a.why = "";
        a.turn = 0;
      } else if (!a.why && w.time - a.t > 0.75) a.why = classify(w, bots[i], i);
      if (dist(c.body.pos, l.p) > 9) {
        closeLoiter(i, w.time);
        l.p = { ...c.body.pos };
        l.t = w.time;
        l.path = 0;
      }
    }
  }
  for (let i = first; i < n; i++) (close(i, w.time), closeLoiter(i, w.time));
  return (botTicks * w.dt) / 60;
}

function png(path: string, wpx: number, hpx: number, rgb: Uint8Array): void {
  const chunk = (type: string, data: Buffer) => {
    const l = Buffer.alloc(4);
    l.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const c = Buffer.alloc(4);
    c.writeUInt32BE(crc32(td) >>> 0);
    return Buffer.concat([l, td, c]);
  };
  const raw = Buffer.alloc((wpx * 3 + 1) * hpx);
  for (let y = 0; y < hpx; y++) {
    raw[y * (wpx * 3 + 1)] = 0;
    rgb.subarray(y * wpx * 3, (y + 1) * wpx * 3).forEach((v, x) => (raw[y * (wpx * 3 + 1) + 1 + x] = v));
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(wpx, 0);
  ihdr.writeUInt32BE(hpx, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  writeFileSync(
    path,
    Buffer.concat([
      Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
      chunk("IHDR", ihdr),
      chunk("IDAT", deflateSync(raw)),
      chunk("IEND", Buffer.alloc(0)),
    ]),
  );
}

function heatmap(name: string, eps: Episode[], loiters: Episode[]): void {
  const def = ARENAS[name];
  const w = new World({ arena: def, players: [{ team: 0 }], seed: 1, tuning: defaultTuning() });
  const nav = navFor(w.arena.world, def.size);
  const S = 3;
  const half = def.size / 2 + 6;
  const W = Math.ceil(half * 2 * S);
  const img = new Uint8Array(W * W * 3).fill(18);
  let yMin = Infinity,
    yMax = -Infinity;
  for (let i = 0; i < nav.count; i++) [yMin, yMax] = [Math.min(yMin, nav.y[i]), Math.max(yMax, nav.y[i])];
  const put = (x: number, z: number, r: number, g: number, b: number, a = 1) => {
    const px = Math.round((x + half) * S),
      pz = Math.round((z + half) * S);
    if (px < 0 || pz < 0 || px >= W || pz >= W) return;
    const o = (pz * W + px) * 3;
    img[o] = img[o] * (1 - a) + r * a;
    img[o + 1] = img[o + 1] * (1 - a) + g * a;
    img[o + 2] = img[o + 2] * (1 - a) + b * a;
  };
  for (let i = 0; i < nav.count; i++) {
    const v = 60 + (140 * (nav.y[i] - yMin)) / Math.max(1, yMax - yMin);
    for (let dx = -1.5; dx < 1.5; dx += 1 / S)
      for (let dz = -1.5; dz < 1.5; dz += 1 / S) put(nav.x[i] + dx, nav.z[i] + dz, v, v, v * 1.05);
  }
  const blob = (e: Episode, col: [number, number, number]) => {
    const r = 1.5 + Math.min(8, Math.sqrt(e.dur) * 1.6);
    for (let dx = -r; dx <= r; dx += 1 / S)
      for (let dz = -r; dz <= r; dz += 1 / S) if (dx * dx + dz * dz <= r * r) put(e.p.x + dx, e.p.z + dz, ...col, 0.55);
  };
  loiters.forEach((e) => blob(e, [255, 210, 40]));
  eps.forEach((e) => blob(e, [255, 40, 30]));
  mkdirSync(`runs/bots2/${name}`, { recursive: true });
  png(`runs/bots2/${name}/${TAG}.png`, W, W, img);
}

const all: Episode[] = [],
  allLoit: Episode[] = [];
const summary: Record<string, unknown> = {};
const f1 = (n: number) => n.toFixed(1);
for (const name of which) {
  const eps: Episode[] = [],
    loiters: Episode[] = [];
  let minutes = 0;
  [kills.kills, kills.wrecks] = [0, 0];
  const per: Record<string, { min: number; stuck: number }> = {};
  for (const cfg of ["cpu", "human"] as const)
    for (let seed = 1; seed <= SEEDS; seed++) {
      const before = eps.length;
      const m = run(name, cfg, seed, eps, loiters);
      minutes += m;
      per[cfg] ??= { min: 0, stuck: 0 };
      per[cfg].min += m;
      per[cfg].stuck += eps.slice(before).reduce((s, e) => s + e.dur, 0);
    }
  const stuck = eps.reduce((s, e) => s + e.dur, 0);
  const worst = eps.reduce((m, e) => Math.max(m, e.dur), 0);
  const why = new Map<string, number>();
  for (const e of eps) why.set(e.why, (why.get(e.why) ?? 0) + e.dur);
  const loit = loiters.reduce((s, e) => s + e.dur, 0);
  const lwhy = new Map<string, number>();
  for (const e of loiters) lwhy.set(e.why, (lwhy.get(e.why) ?? 0) + e.dur);
  console.log(
    `${name.padEnd(9)} ${f1(stuck / minutes).padStart(5)} s stuck / bot-min (cpu ${f1(per.cpu.stuck / per.cpu.min)}, ` +
      `+human ${f1(per.human.stuck / per.human.min)}), ${eps.length} episodes, longest ${f1(worst)} s, over 3 s ` +
      `${eps.filter((e) => e.dur > 3).length} | loiter ${f1(loit / minutes)} s/bot-min | kills ${kills.kills}, ` +
      `self-wrecks ${kills.wrecks}`,
  );
  if (why.size)
    console.log(
      "   " +
        [...why.entries()]
          .sort((a, b) => b[1] - a[1])
          .map(([k, v]) => `${k} ${f1(v)} s`)
          .join(", "),
    );
  if (lwhy.size)
    console.log(
      "   loiter by goal: " +
        [...lwhy.entries()]
          .sort((a, b) => b[1] - a[1])
          .map(([k, v]) => `${k} ${f1(v)} s`)
          .join(", "),
    );
  const top = [...eps].sort((a, b) => b.dur - a.dur).slice(0, 3);
  if (top.length)
    console.log(
      "   worst: " +
        top
          .map(
            (e) =>
              `${f1(e.dur)} s ${e.why} @(${e.p.x.toFixed(0)},${e.p.y.toFixed(0)},${e.p.z.toFixed(0)}) ${e.cfg}#${e.seed} car${e.car} t${f1(e.t)}`,
          )
          .join("  "),
    );
  heatmap(name, eps, loiters);
  summary[name] = {
    botMinutes: minutes,
    stuckPerBotMin: stuck / minutes,
    longest: worst,
    over3: eps.filter((e) => e.dur > 3).length,
    loiterPerBotMin: loit / minutes,
    kills: kills.kills,
    wrecks: kills.wrecks,
    why: Object.fromEntries(why),
  };
  all.push(...eps);
  allLoit.push(...loiters);
}
mkdirSync("runs/bots2", { recursive: true });
writeFileSync(`runs/bots2/${TAG}.json`, JSON.stringify({ summary, episodes: all, loiters: allLoit }, null, 1));
