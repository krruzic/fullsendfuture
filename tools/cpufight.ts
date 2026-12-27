// CPU drivers in fights, measured from outside (headless): the same matches for any bot file, every arena, five
// set-ups (two, three, four CPU cars; a scripted driver with one or three CPU cars). Per bot-minute:
//   circling  a car that keeps turning the same way for 300 deg or more, moving (not pivoting on the spot) inside a
//             20 m radius, with another car within 25 m: the whole turn counts. "both": two cars doing it at once,
//             round each other. orbit: the line between two cars going round 360 deg or more, both moving, within 25 m
//   stuck     within 3 m of one spot for 1.5 s or more (as tools/bots2.ts, a turn of 100 deg is progress)
//   shots, hits, damage dealt; idle: seconds a loaded, ready weapon had a clear shot (`clearShot`) and wasn't fired;
//             close: the part of it with the enemy within 10 m
//   kills, falls (into a pit), self-wrecks, pickups (weapons + power-ups), boost ramp launches, repairs taken hurt;
//   mob       share of the CPU cars' damage that went to the scripted driver (1 / 3 is even with three CPU cars)
//   node --experimental-transform-types tools/cpufight.ts [arena,arena|all] [secs=60] [seeds=2] [--old=bot_old.ts]
//        [--trace=arena:cfg:seed:car:t0:t1] [--skill=0.7] [--cfg=duel,three,four,human,solo] [--tag=x] [--dump=arena:cfg:seed:t0:t1] [--v] [--weapons]
// --dump writes runs/cpu2/<tag>-<arena>-<cfg>-<seed>.json, which tools/cpufight.py draws as a top-down clip.
import { fork } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { Mulberry32 } from "@kindling/core";
import { BATTLE_ARENAS } from "../src/sim/arenas/battle.ts";
import { Bot as NewBot } from "../src/sim/bot.ts";
import { fwdOf, leftOf, wheelsDown } from "../src/sim/car.ts";
import { CAR_IDS } from "../src/sim/cars.ts";
import { dist, dot, len, sub, type V3 } from "../src/sim/math.ts";
import { navFor } from "../src/sim/nav.ts";
import { defaultTuning } from "../src/sim/tuning.ts";
import { IDLE, World, type Car, type Command } from "../src/sim/world.ts";
import { heavy } from "./lib/queue.ts";

const flags = process.argv.slice(2).filter((a) => a.startsWith("--"));
const args = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const opt = (k: string) => flags.find((f) => f.startsWith(`--${k}=`))?.slice(k.length + 3);
const list = !args[0] || args[0] === "all" ? Object.keys(BATTLE_ARENAS) : args[0].split(",");
const SECS = Number(args[1] ?? 60),
  SEEDS = Number(args[2] ?? 2);
const SKILL = Number(opt("skill") ?? 0.7);
const TAG = opt("tag") ?? "x";
const V = flags.includes("--v");
/** Cars, and how many of them (the first) are the scripted driver. */
const CFGS: Record<string, [number, number]> = {
  duel: [2, 0],
  three: [3, 0],
  four: [4, 0],
  human: [4, 1],
  solo: [2, 1],
};
const cfgs = (opt("cfg") ?? "duel,three,four,human").split(",");

const KEYS = [
  "min",
  "circ",
  "both",
  "orbit",
  "stuck",
  "over3",
  "pinned",
  "shots",
  "hits",
  "dmg",
  "idle",
  "close",
  "clear",
  "kills",
  "falls",
  "wrecks",
  "picks",
  "launches",
  "heals",
  "onHuman",
  "dmgHuman",
  "deaths",
  "minHuman",
  "speed",
] as const;
type Sum = Record<(typeof KEYS)[number], number>;
const zero = (): Sum => Object.fromEntries(KEYS.map((k) => [k, 0])) as Sum;

/** Someone a sensible player would shoot at now with what this car holds (its own rule, not the bot's): the enemy. */
function clearShot(w: World, car: Car): Car | null {
  const b = car.body,
    f = fwdOf(b.q);
  if (!car.alive || car.weapon === "ram" || w.time < car.nextFire || !w.mods.canFire(car)) return null;
  const from = { x: b.pos.x + f.x * 2, y: b.pos.y + 0.8, z: b.pos.z + f.z * 2 };
  const carV = Math.max(0, dot(b.vel, f));
  for (const o of w.cars) {
    if (!o.alive || !w.enemies(car, o) || w.invisible(o) || w.time < o.safeUntil) continue;
    const l = dist(o.body.pos, b.pos);
    const aim = (deg: number, near: number, far: number, speed: number) => {
      if (l < near || l > far) return false;
      const t = l / Math.max(1, speed);
      const p = o.body.pos,
        v = o.body.vel;
      const d = sub({ x: p.x + v.x * t, y: p.y + v.y * t, z: p.z + v.z * t }, from);
      const z = dot(d, f);
      if (z <= 0) return false;
      const yaw = Math.abs(Math.atan2(dot(d, leftOf(b.q)), z)),
        pitch = Math.abs(d.y) / len(d);
      return yaw < (deg * Math.PI) / 180 && pitch < 0.2 && w.arena.world.clear(from, p);
    };
    let ok = false;
    switch (car.weapon) {
      case "pea":
        ok = aim(14, 0, 70, 78 + carV);
        break;
      case "gatling":
        ok = aim(6, 0, 60, 72 + carV) || aim(18, 0, 9, 72 + carV);
        break;
      case "plasma":
        ok = aim(3, 0, 60, 95 + carV) || aim(10, 0, 8, 95 + carV);
        break;
      case "rocket":
        ok = aim(8, 6, 50, 30 + carV);
        break;
      case "missile":
        ok = aim(15, 5, 90, 1000);
        break;
      case "grenade":
        ok = aim(8, 6, 40, 40 + carV);
        break;
      case "sonic":
        ok = l < 14;
        break;
      case "mine":
        ok = l < 20 && dot(sub(o.body.pos, b.pos), f) < -0.75 * l && dot(o.body.vel, f) > 0;
        break;
    }
    if (ok) return o;
  }
  return null;
}

/** A plain human-like driver, the same for every bot measured: tours the pickups along the drive graph, looks at
 * enemies ahead and shoots what it is pointed at, backs out when stuck. */
function scripted(w: World, id: number, seed: number): () => Command {
  const rng = new Mulberry32(seed * 977 + id);
  const A = w.spec.arena;
  const nav = navFor(w.arena.world, A.size);
  const spots = [...A.weapons.map((p) => p.p), ...A.spawns.map((s) => s.p)]
    .map(([x, y, z]) => nav.nearest({ x, y, z }, 1.6, 1))
    .filter((n) => n >= 0);
  let goal = spots[rng.int(spots.length)],
    until = 14,
    backTill = 0,
    slowT = 0;
  return () => {
    const c = w.cars[id],
      b = c.body;
    if (!c.alive) return IDLE;
    if (w.time > until || dist(nav.pos(goal), b.pos) < 5) [goal, until] = [spots[rng.int(spots.length)], w.time + 14];
    const cmd: Command = { ...IDLE, throttle: 1 };
    let n = nav.nearest(b.pos, 2.5, 2);
    const f = nav.field(goal);
    for (let k = 0; k < 3 && n >= 0; k++) n = Math.max(n, -1) >= 0 && nav.next(n, f) >= 0 ? nav.next(n, f) : n;
    const p = n >= 0 && isFinite(f[n]) ? nav.pos(n) : nav.pos(goal);
    const d = sub(p, b.pos);
    const a = Math.atan2(dot(d, leftOf(b.q)), dot(d, fwdOf(b.q)));
    cmd.steer = Math.max(-1, Math.min(1, -a * 2));
    const v = len(b.vel);
    if (Math.abs(a) > 0.8 && v > 14) [cmd.throttle, cmd.brake] = [0, 0.6];
    slowT = v < 1.5 ? slowT + w.dt : 0;
    if (slowT > 0.8) [backTill, slowT] = [w.time + 1.3, 0];
    if (w.time < backTill) [cmd.throttle, cmd.brake, cmd.steer] = [0, 1, b.reversing ? -cmd.steer : 0];
    cmd.fire = !!clearShot(w, c) && Math.floor(w.time * 2) % 3 !== 0;
    return cmd;
  };
}

const yaw = (c: Car) => {
  const f = fwdOf(c.body.q);
  return Math.atan2(f.x, f.z);
};
const wrap = (a: number) => a - Math.round(a / (2 * Math.PI)) * 2 * Math.PI;

type Frame = { t: number; cars: number[][]; shots: number[][]; ev: string[] };

function run(arena: string, cfg: string, seed: number, Bot: typeof NewBot, by: Record<string, number[]>): Sum {
  const S = zero();
  const [n, first] = CFGS[cfg];
  const T = defaultTuning();
  T.rules.killsToWin = 999;
  const w = new World({
    arena: BATTLE_ARENAS[arena],
    players: Array.from({ length: n }, (_, i) => ({ team: i, car: CAR_IDS[(i * 5 + seed) % CAR_IDS.length] })),
    seed,
    tuning: T,
  });
  const minds: (NewBot | null)[] = [];
  const drive = w.cars.map((c) => {
    minds.push(null);
    if (c.id < first) return scripted(w, c.id, seed);
    const b = (minds[c.id] = new Bot(c.id, w, seed * 31, SKILL));
    return () => b.command(w);
  });
  const trace = opt("trace")?.split(":");
  const dump = opt("dump")?.split(":");
  const film =
    dump && dump[0] === arena && dump[1] === cfg && Number(dump[2]) === seed ? dump.slice(3).map(Number) : null;
  const frames: Frame[] = [];
  // one turn the same way, per car
  const turn = w.cars.map(() => ({
    s: 0,
    rot: 0,
    t0: 0,
    last: 0,
    path: 0,
    near: 0,
    ticks: 0,
    lo: [0, 0],
    hi: [0, 0],
    doing: {} as Record<string, number>,
  }));
  const prevYaw = w.cars.map(yaw);
  const spells: { car: number; a: number; b: number }[] = [];
  const endTurn = (i: number) => {
    const r = turn[i];
    const wide = Math.max(r.hi[0] - r.lo[0], r.hi[1] - r.lo[1]);
    const dur = r.last - r.t0;
    const doing = Object.entries(r.doing)
      .sort((a, b) => b[1] - a[1])
      .map(([k, v]) => `${k} ${v}`)
      .slice(0, 3)
      .join(", ");
    if (r.s && Math.abs(r.rot) > (300 * Math.PI) / 180 && r.path > 2.5 * dur && wide < 40 && r.near > r.ticks * 0.6) {
      spells.push({ car: i, a: r.t0, b: r.last });
      if (V)
        console.log(
          `  circle ${arena} ${cfg}#${seed} car${i} t${r.t0.toFixed(1)}-${r.last.toFixed(1)} ${((r.rot * 180) / Math.PI).toFixed(0)} deg, ${wide.toFixed(0)} m wide | ${doing}`,
        );
    }
    r.s = 0;
  };
  const pair = new Map<number, { a: number; rot: number; t0: number }>();
  const endPair = (p: { rot: number; t0: number } | undefined) => {
    if (p && Math.abs(p.rot) > 2 * Math.PI) S.orbit += 2 * (w.time - p.t0);
  };
  const an = w.cars.map((c) => ({
    p: { ...c.body.pos } as V3,
    t: 0,
    yaw: yaw(c),
    rot: 0,
    spun: 0,
    doing: {} as Record<string, number>,
    near: 0,
  }));
  const endStuck = (i: number) => {
    const d = w.time - an[i].t;
    const doing = Object.entries(an[i].doing)
      .sort((a, b) => b[1] - a[1])
      .map(([k, v]) => `${k} ${v}`)
      .slice(0, 4)
      .join(", ");
    const pinned = an[i].near > d * 30;
    [an[i].doing, an[i].near] = [{}, 0];
    if (i >= first && d >= 1.5) {
      S.stuck += d;
      if (pinned) S.pinned += d;
      if (d > 3) S.over3++;
      if (V)
        console.log(
          `  stuck ${arena} ${cfg}#${seed} car${i} t${an[i].t.toFixed(1)} ${d.toFixed(1)} s @${an[i].p.x.toFixed(0)},${an[i].p.y.toFixed(0)},${an[i].p.z.toFixed(0)} | ${pinned ? "car" : "-"} | ${doing}`,
        );
    }
  };
  const launchAt = w.cars.map(() => -9);
  /** Where each car last stood on its wheels, for the falls' log. */
  const stood = w.cars.map(() => "");
  const killY = w.spec.arena.killY ?? T.sim.killY;
  for (let k = 0; k < SECS * 60; k++) {
    const cmds = drive.map((d) => d());
    for (let i = first; i < n; i++) {
      const c = w.cars[i];
      const o = clearShot(w, c);
      if (!o) continue;
      const W = (by[c.weapon] ??= [0, 0, 0, 0, 0, 0]);
      S.clear += w.dt;
      W[0] += w.dt;
      if (cmds[i].fire) continue;
      S.idle += w.dt;
      W[1] += w.dt;
      if (dist(o.body.pos, c.body.pos) < 10) S.close += w.dt;
    }
    if (trace && trace[0] === arena && trace[1] === cfg && +trace[2] === seed && k % 9 === 0) {
      const [ci, t0, t1] = trace.slice(3).map(Number);
      if (w.time >= t0 && w.time <= t1) {
        const c = w.cars[ci],
          q = c.body.pos,
          D = minds[ci]!.debug(),
          m = cmds[ci];
        const at = (p: V3 | null) => (p ? `${p.x.toFixed(1)},${p.y.toFixed(1)},${p.z.toFixed(1)}` : "-");
        console.log(
          `t${w.time.toFixed(2)} ${at(q)} hd${((yaw(c) * 180) / Math.PI).toFixed(0)} v${dot(c.body.vel, fwdOf(c.body.q)).toFixed(1)} wd${wheelsDown(c.body)} ${D.goal}/${D.mode} r${+D.reachable} aim ${at(D.aim)} thr${m.throttle.toFixed(1)} br${m.brake.toFixed(1)} st${m.steer.toFixed(1)} ${c.weapon} | ${w.cars
            .filter((o) => o !== c && o.alive)
            .map((o) => `${o.id}:${dist(o.body.pos, q).toFixed(0)}m`)
            .join(" ")}`,
        );
      }
    }
    const hurt = w.cars.map((c) => c.hp / c.T.car.hp);
    const held = w.cars.map((c) => c.weapon);
    w.step(cmds);
    for (const e of w.events) {
      if (e.type === "fire" && e.car >= first) {
        S.shots++;
        (by[e.weapon] ??= [0, 0, 0, 0, 0, 0])[2]++;
      }
      if (e.type === "hit" && e.by >= first && e.by !== e.car) {
        if (e.weapon in T.weapons && e.weapon !== "ram") {
          S.hits++;
          const W = (by[e.weapon] ??= [0, 0, 0, 0, 0, 0]);
          (W[3]++, (W[4] += e.dmg));
        }
        const d = Math.min(e.dmg, 100);
        S.dmg += d;
        if (first) {
          S.dmgHuman += d;
          if (e.car < first) S.onHuman += d;
        }
      }
      if (e.type === "kill") {
        const fell = (e.weapon === "wreck" || e.forced === "wreck") && w.cars[e.victim].body.pos.y < killY + 3;
        if (e.killer >= first && e.killer !== e.victim) {
          S.kills++;
          (by[e.weapon] ??= [0, 0, 0, 0, 0, 0])[5]++;
        }
        if (e.victim < first && e.killer !== e.victim) S.deaths++;
        if (e.victim >= first && fell) S.falls++;
        if (e.victim >= first && e.killer === e.victim && !fell) S.wrecks++;
        if (V && e.victim >= first && (fell || e.killer === e.victim)) {
          const p = an[e.victim].p;
          console.log(
            `  ${fell ? "fall" : "wreck"} ${arena} ${cfg}#${seed} car${e.victim} t${w.time.toFixed(1)} left ${stood[e.victim]}, hit ${(w.time - w.cars[e.victim].lastHitAt).toFixed(1)} s ago, launch ${(w.time - launchAt[e.victim]).toFixed(1)} s ago, wedged at ${p.x.toFixed(0)},${p.y.toFixed(0)},${p.z.toFixed(0)}`,
          );
        }
      }
      if (e.type === "pickup" && e.car >= first) {
        S.picks++;
        if (e.kind === "repair" && hurt[e.car] < 0.7) S.heals++;
        if (V && e.kind === "repair")
          console.log(
            `  repair ${arena} ${cfg}#${seed} car${e.car} t${w.time.toFixed(1)} @${e.pos.x.toFixed(0)},${e.pos.y.toFixed(0)},${e.pos.z.toFixed(0)} hp ${hurt[e.car].toFixed(2)}`,
          );
      }
    }
    void held;
    if (film && w.time >= film[0] && w.time <= film[1] && k % 2 === 0)
      frames.push({
        t: +w.time.toFixed(2),
        cars: w.cars.map((c, i) => {
          const f = fwdOf(c.body.q);
          return [c.body.pos.x, c.body.pos.z, f.x, f.z, +c.alive, c.hp / c.T.car.hp, +cmds[i].fire, c.body.pos.y].map(
            (v) => +v.toFixed(2),
          );
        }),
        shots: [
          ...w.shots.map((s) => [s.pos.x, s.pos.z, s.owner, 0]),
          ...w.mines.map((s) => [s.pos.x, s.pos.z, s.owner, 1]),
          ...w.waves.map((s) => [s.pos.x, s.pos.z, s.owner, 2]),
        ].map((a) => a.map((v) => +v.toFixed(1))),
        ev: w.cars.map((c) => c.weapon),
      });
    for (const c of w.cars) {
      const i = c.id,
        b = c.body;
      const y = yaw(c);
      const dy = wrap(y - prevYaw[i]);
      prevYaw[i] = y;
      const r = turn[i];
      const a = an[i];
      if (!c.alive) {
        endTurn(i);
        if (w.time - a.t > 0.1) endStuck(i);
        [a.p, a.t, a.rot, a.spun] = [{ ...b.pos }, w.time, 0, 0];
        continue;
      }
      if (i < first) S.minHuman += w.dt / 60;
      if (i >= first) {
        S.min += w.dt / 60;
        S.speed += (len(b.vel) * w.dt) / 60;
      }
      if (b.launchT > 0 && w.time - launchAt[i] > 1) {
        launchAt[i] = w.time;
        if (i >= first) S.launches++;
      }
      if (V && wheelsDown(b) >= 3 && b.pos.y > killY + 4) {
        const D = minds[i]?.debug();
        stood[i] =
          `${b.pos.x.toFixed(1)},${b.pos.y.toFixed(1)},${b.pos.z.toFixed(1)} t${w.time.toFixed(1)} v${len(b.vel).toFixed(0)} ${D ? `${D.goal}/${D.mode.split("[")[0]}` : "script"}`;
      }
      // circling
      const rate = dy / w.dt;
      const sg = Math.abs(rate) > 0.35 ? Math.sign(rate) : 0;
      if (r.s && (sg === -r.s || w.time - r.last > 0.5 || wheelsDown(b) === 0)) endTurn(i);
      if (!r.s && sg)
        Object.assign(r, {
          s: sg,
          rot: 0,
          t0: w.time,
          last: w.time,
          path: 0,
          near: 0,
          ticks: 0,
          lo: [b.pos.x, b.pos.z],
          hi: [b.pos.x, b.pos.z],
          doing: {},
        });
      if (r.s) {
        if (sg) r.last = w.time;
        r.rot += dy;
        r.path += len(b.vel) * w.dt;
        r.ticks++;
        const D = minds[i]?.debug();
        const what = D ? `${D.goal}/${D.mode.split("[")[0]}` : "script";
        r.doing[what] = (r.doing[what] ?? 0) + 1;
        if (w.cars.some((o) => o !== c && o.alive && dist(o.body.pos, b.pos) < 25)) r.near++;
        r.lo = [Math.min(r.lo[0], b.pos.x), Math.min(r.lo[1], b.pos.z)];
        r.hi = [Math.max(r.hi[0], b.pos.x), Math.max(r.hi[1], b.pos.z)];
      }
      // stuck
      const D2 = minds[i]?.debug();
      const now = D2 ? `${D2.goal}/${D2.mode.split("[")[0]}` : "script";
      a.doing[now] = (a.doing[now] ?? 0) + 1;
      if (w.cars.some((o) => o !== c && o.alive && dist(o.body.pos, b.pos) < 5.5)) a.near++;
      const ady = wrap(y - a.yaw);
      a.yaw = y;
      a.rot += ady;
      a.spun += Math.abs(ady);
      const turned = Math.abs(a.rot) > 1.75 && a.spun < 2 * Math.PI;
      if (dist(b.pos, a.p) > 3 || turned) {
        endStuck(i);
        if (!turned) a.spun = 0;
        [a.p, a.t, a.rot] = [{ ...b.pos }, w.time, 0];
      }
    }
    // orbits: the line between two CPU cars going round
    for (let i = first; i < n; i++)
      for (let j = i + 1; j < n; j++) {
        const A = w.cars[i],
          B = w.cars[j],
          key = i * 8 + j;
        const p = pair.get(key);
        const on =
          A.alive && B.alive && dist(A.body.pos, B.body.pos) < 25 && len(A.body.vel) > 3 && len(B.body.vel) > 3;
        const ang = Math.atan2(B.body.pos.x - A.body.pos.x, B.body.pos.z - A.body.pos.z);
        if (!on) {
          endPair(p);
          pair.delete(key);
          continue;
        }
        if (!p) {
          pair.set(key, { a: ang, rot: 0, t0: w.time });
          continue;
        }
        const d = wrap(ang - p.a);
        p.a = ang;
        if (d * p.rot < 0 && Math.abs(d) > 0.01) {
          endPair(p);
          pair.set(key, { a: ang, rot: 0, t0: w.time });
        } else p.rot += d;
      }
  }
  w.cars.forEach((_, i) => (endTurn(i), endStuck(i)));
  for (const p of pair.values()) endPair(p);
  for (const s of spells) {
    if (s.car < first) continue;
    S.circ += s.b - s.a;
    let both = 0;
    for (const o of spells) if (o.car !== s.car) both = Math.max(both, Math.min(s.b, o.b) - Math.max(s.a, o.a));
    S.both += Math.max(0, both);
  }
  if (film) {
    const nav = navFor(w.arena.world, w.spec.arena.size);
    mkdirSync("runs/cpu2", { recursive: true });
    writeFileSync(
      `runs/cpu2/${TAG}-${arena}-${cfg}-${seed}.json`,
      JSON.stringify({
        size: w.spec.arena.size,
        first,
        nodes: Array.from({ length: nav.count }, (_, i) => [nav.x[i], nav.y[i], nav.z[i]].map((v) => +v.toFixed(1))),
        frames,
      }),
    );
  }
  return S;
}

type Out = { arena: string; cfg: string; sum: Sum; by: Record<string, number[]> };
if (process.send) {
  const old = opt("old");
  const Bot: typeof NewBot = old ? (await import(`../src/sim/${old}`)).Bot : NewBot;
  process.on("message", ([arena, cfg, seed]: [string, string, number]) => {
    const by: Record<string, number[]> = {};
    const sum = run(arena, cfg, seed, Bot, by);
    process.send!({ arena, cfg, sum, by } satisfies Out);
  });
} else {
  await heavy(`cpufight ${args.join(" ")} ${TAG}`);
  const jobs: [string, string, number][] = [];
  for (const a of list) for (const c of cfgs) for (let s = 1; s <= SEEDS; s++) jobs.push([a, c, s]);
  const res: Out[] = [];
  await Promise.all(
    Array.from({ length: Math.min(5, jobs.length) }, () => {
      const kid = fork(process.argv[1], process.argv.slice(2), { env: { ...process.env, RB_HEAVY: "0" } });
      return new Promise<void>((done, fail) => {
        const next = () => {
          const j = jobs.shift();
          if (j) kid.send(j);
          else (kid.disconnect(), done());
        };
        kid.on("message", (m: Out) => (res.push(m), next()));
        kid.on("exit", (code) => code && fail(new Error(`worker ${code}`)));
        next();
      });
    }),
  );
  const add = (rs: Out[]) => {
    const s = zero();
    for (const r of rs) for (const k of KEYS) s[k] += r.sum[k];
    return s;
  };
  const head =
    "circ  both orbit | stuck  >3s  cars | shots  hits   dmg | idle close clear | kills falls wreck picks boost heals | m/s mob deaths";
  const row = (label: string, s: Sum) => {
    const m = (k: keyof Sum, d = 1, wide = 5) => (s[k] / s.min).toFixed(d).padStart(wide);
    console.log(
      `${label.padEnd(9)} ${m("circ")} ${m("both")} ${m("orbit")} | ${m("stuck")} ${m("over3", 2, 4)} ${m("pinned")} | ${m("shots")} ${m("hits", 2)} ${m("dmg", 0)} | ${m("idle", 2)} ${m("close", 2)} ${m("clear", 2)} | ${m("kills", 2)} ${m("falls", 2)} ${m("wrecks", 2)} ${m("picks", 2)} ${m("launches", 2)} ${m("heals", 2)} | ${m("speed", 0, 3)} ${s.dmgHuman ? `${(s.onHuman / s.dmgHuman).toFixed(2)} ${(s.deaths / s.minHuman).toFixed(1)}` : "-"}`,
    );
  };
  console.log(
    `${TAG}: ${opt("old") ?? "bot.ts"}, skill ${SKILL}, ${SECS} s x ${SEEDS} seeds, per bot-minute\n${"".padEnd(9)} ${head}`,
  );
  for (const a of list) row(a, add(res.filter((r) => r.arena === a)));
  if (cfgs.length > 1) for (const c of cfgs) row(`[${c}]`, add(res.filter((r) => r.cfg === c)));
  row("ALL", add(res));
  if (flags.includes("--weapons")) {
    const tot = add(res).min;
    const by: Record<string, number[]> = {};
    for (const r of res)
      for (const [k, v] of Object.entries(r.by)) v.forEach((x, i) => ((by[k] ??= [0, 0, 0, 0, 0, 0])[i] += x));
    console.log("weapon    clear s  not fired  shots  hits  damage  kills (per bot-minute)");
    for (const [k, v] of Object.entries(by))
      console.log(`${k.padEnd(9)} ${v.map((x) => (x / tot).toFixed(2).padStart(7)).join(" ")}`);
  }
  mkdirSync("runs/cpu2", { recursive: true });
  writeFileSync(`runs/cpu2/${TAG}.json`, JSON.stringify(res));
}
