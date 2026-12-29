// Arena soak tests with the CPU drivers (src/sim/bot.ts), headless. Short and targeted.
//   pnpm soak [arena|all] [secs=90] [bots=4] [seeds=2]   bots fight; reports per arena: sim and bot cost per tick,
//        kills by weapon, self-wrecks (and why), cars out of the arena, stuck time and the spots it happened at,
//        pickups never taken, spawn kills (dead within 4 s of a respawn), the most camped 10 m cells
//   pnpm soak wings [arena|all]   for every pickup / power-up spot with no path on wheels, tries flying to it from
//        every launch lip in range (several run-up speeds, wings and a glide controller); reports the best miss
//   pnpm soak perf [arena|all]   worst case for the sim: 4 bots, every car with a weapon and endless ammo firing at
//        will (gatling, grenade, rocket, plasma); sim + bot ms per tick, p50 / p99 / max
//   pnpm soak rules [preset|all] [arena|mix] [secs=150]   4 bots play each rules preset (data/rules.json): kills by
//        cause, rule events, who won and when, broken states (NaN, cars lost under the world, a match that never
//        ends with a limit set), the mode's own numbers (tags, hill points, bombs, lava / ring / meteor kills)
import { arenaTable, BATTLE_ARENAS } from "../src/sim/arenas/battle.ts";
import { TEST_ARENA } from "../src/sim/arenas/test.ts";
import type { ArenaDef } from "../src/sim/arena.ts";
import { Bot } from "../src/sim/bot.ts";
import { fwdOf, leftOf, upOf, wheelsDown } from "../src/sim/car.ts";
import { CAR_IDS } from "../src/sim/cars.ts";
import { clamp, dot, len, qYaw, sub, v3, type V3 } from "../src/sim/math.ts";
import { navFor } from "../src/sim/nav.ts";
import { defaultTuning } from "../src/sim/tuning.ts";
import { IDLE, World, type Command } from "../src/sim/world.ts";
import { PRESETS, preset } from "../src/sim/rules.ts";
import { heavy } from "./lib/queue.ts";

const ARENAS: Record<string, ArenaDef> = arenaTable({ test: TEST_ARENA });
const args = process.argv.slice(2);
const mode = args[0] === "wings" || args[0] === "perf" || args[0] === "rules" ? args[0] : "fight";
const rest = mode === "fight" ? args : args.slice(1);
const which = rest[0] && rest[0] !== "all" ? [rest[0]] : Object.keys(ARENAS);
// every arena at once is the long run: shorter by default; give secs / seeds to choose
const ALL = which.length > 1 && mode === "fight";
const SECS = Number(rest[1] ?? (ALL ? 45 : 90));
const NBOTS = Number(rest[2] ?? 4);
const SEEDS = Number(rest[3] ?? (ALL ? 1 : 2));
if (ALL && rest[1] === undefined)
  console.log(`all arenas: ${SECS} s x ${SEEDS} seed by default (pnpm soak all 90 4 2 for the long run)`);
// a heavy-job slot (tools/lib/queue.ts); the perf mode measures, so it waits for the machine
await heavy(`soak ${args.join(" ")}`, { exclusive: mode === "perf" });
const f0 = (n: number) => n.toFixed(0);

function fight(name: string): void {
  const def = ARENAS[name];
  const kills = new Map<string, number>();
  const wrecks = new Map<string, number>();
  const taken = new Map<string, number>();
  const stuckAt = new Map<string, number>();
  const heat = new Map<string, number>();
  let out = 0,
    spawnKills = 0,
    respawns = 0,
    stepMs = 0,
    botMs = 0,
    ticks = 0,
    maxShots = 0,
    stuck = 0,
    gaveUp = 0;
  for (let seed = 1; seed <= SEEDS; seed++) {
    const T = defaultTuning();
    T.rules.killsToWin = 999;
    const w = new World({
      arena: def,
      players: Array.from({ length: NBOTS }, (_, i) => ({ team: i, car: CAR_IDS[(i * 5 + seed) % CAR_IDS.length] })),
      seed,
      tuning: T,
    });
    const bots = w.cars.map((c) => new Bot(c.id, w, seed * 31));
    const spawnedAt = w.cars.map(() => 0);
    const n = Math.round(SECS / w.dt);
    for (let k = 0; k < n; k++) {
      const t0 = performance.now();
      const cmds: Command[] = bots.map((b) => b.command(w));
      const t1 = performance.now();
      w.step(cmds);
      const t2 = performance.now();
      botMs += t1 - t0;
      stepMs += t2 - t1;
      ticks++;
      maxShots = Math.max(maxShots, w.shots.length);
      for (const e of w.events) {
        if (e.type === "kill") {
          const victim = w.cars[e.victim];
          if (e.weapon === "wreck") {
            const why = victim.body.pos.y < T.sim.killY + 1 ? "fell" : "wreck";
            wrecks.set(why, (wrecks.get(why) ?? 0) + 1);
          } else kills.set(e.weapon, (kills.get(e.weapon) ?? 0) + 1);
          if (w.time - spawnedAt[e.victim] < 4) spawnKills++;
        }
        if (e.type === "respawn") {
          spawnedAt[e.car] = w.time;
          respawns++;
        }
        if (e.type === "pickup") taken.set(`${e.kind}@${f0(e.pos.x)},${f0(e.pos.y)},${f0(e.pos.z)}`, 1);
      }
      w.cars.forEach((c, i) => {
        if (!c.alive) return;
        const p = c.body.pos;
        if (Math.abs(p.x) > def.size / 2 + 1 || Math.abs(p.z) > def.size / 2 + 1) out++;
        if (k % 30 === 0) {
          const key = `${Math.round(p.x / 10) * 10},${Math.round(p.y)},${Math.round(p.z / 10) * 10}`;
          heat.set(key, (heat.get(key) ?? 0) + 1);
        }
        const b = bots[i];
        if (b.stuckTicks > 0 && k % 30 === 0 && len(c.body.vel) < 2) {
          const key = `${Math.round(p.x / 6) * 6},${Math.round(p.y)},${Math.round(p.z / 6) * 6}`;
          stuckAt.set(key, (stuckAt.get(key) ?? 0) + 1);
        }
      });
    }
    stuck += bots.reduce((s, b) => s + b.stuckTicks, 0) * w.dt;
    gaveUp += bots.reduce((s, b) => s + b.gaveUp, 0);
  }
  const totalKills = [...kills.values()].reduce((a, b) => a + b, 0);
  const all = [
    ...def.weapons.map((p) => ({ kind: p.kind, p: p.p })),
    ...def.powerSpots.map((p) => ({ kind: "power", p })),
  ];
  const never = all.filter((s) => s.kind !== "power" && ![...taken.keys()].some((k) => k.startsWith(`${s.kind}@`)));
  const camp = [...heat.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3);
  const minutes = (SECS * SEEDS) / 60;
  console.log(
    `${name.padEnd(9)} ${f0(minutes * 60)} s x ${NBOTS} bots | step ${(stepMs / ticks).toFixed(3)} ms, bots ${(botMs / ticks).toFixed(3)} ms /tick (max ${maxShots} shots)`,
  );
  console.log(
    `  kills ${totalKills} (${(totalKills / minutes).toFixed(1)}/min): ` +
      [...kills.entries()]
        .sort((a, b) => b[1] - a[1])
        .map(([k, v]) => `${k} ${f0((100 * v) / totalKills)}%`)
        .join(", "),
  );
  console.log(
    `  self-wrecks ${[...wrecks.entries()].map(([k, v]) => `${k} ${v}`).join(", ") || "0"} | spawn kills ${spawnKills}/${respawns} | out of arena ${out} ticks | stuck ${stuck.toFixed(0)} s, gave up ${gaveUp}`,
  );
  if (never.length) console.log(`  never taken: ${never.map((s) => `${s.kind}@${s.p.join(",")}`).join("  ")}`);
  const st = [...stuckAt.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4);
  if (st.length) console.log(`  stuck spots: ${st.map(([k, v]) => `(${k}) ${(v / 2).toFixed(0)} s`).join("  ")}`);
  console.log(
    `  camped: ${camp.map(([k, v]) => `(${k}) ${((100 * v) / ((ticks / 30) * NBOTS)).toFixed(0)}%`).join("  ")}`,
  );
}

/** Flies a car from a launch lip toward p with wings; returns the closest it got (m) and whether it touched it. */
function flyTo(def: ArenaDef, from: V3, dir: V3, runUp: number, target: V3): { miss: number; got: boolean } {
  const T = defaultTuning();
  const w = new World({ arena: def, players: [{ team: 0, car: "interceptor" }], seed: 1, tuning: T });
  const b = w.cars[0].body;
  const yaw = Math.atan2(dir.x, dir.z);
  const sx = from.x - dir.x * runUp,
    sz = from.z - dir.z * runUp;
  const floor = w.arena.world.raycast(v3(sx, from.y + 0.5, sz), v3(0, -1, 0), 40);
  if (!floor || floor.normal.y < 0.9) return { miss: Infinity, got: false };
  b.pos = v3(sx, floor.point.y + 1.0, sz);
  b.q = qYaw(yaw);
  b.vel = v3(dir.x * 30, 0, dir.z * 30);
  let miss = Infinity,
    flown = false;
  for (let k = 0; k < 14 * 60 && w.cars[0].alive; k++) {
    const cmd: Command = { ...IDLE, throttle: 1 };
    const d = sub(target, b.pos);
    if (wheelsDown(b) === 0 && b.airTime > 0.12) {
      flown = true;
      const fwd = fwdOf(b.q);
      const h = Math.hypot(d.x, d.z);
      const gamma = clamp(Math.atan2(d.y + 3, h), -0.35, 0.3);
      cmd.wings = true;
      cmd.pitch = clamp((Math.asin(clamp(fwd.y, -1, 1)) - gamma) * 2.5, -0.7, 0.7);
      const a = Math.atan2(dot(d, leftOf(b.q)), dot(d, fwd));
      if (upOf(b.q).y > 0.6) cmd.steer = clamp(-a * 0.9, -0.5, 0.5);
    } else if (flown && b.groundTime > 0.3) break;
    else {
      const a = Math.atan2(dot(d, leftOf(b.q)), dot(d, fwdOf(b.q)));
      if (Math.hypot(d.x, d.z) < 60) cmd.steer = clamp(-a * 0.3, -0.2, 0.2);
    }
    w.step([cmd]);
    if (w.events.some((e) => e.type === "pickup")) return { miss: 0, got: true };
    miss = Math.min(miss, len(sub(target, b.pos)));
  }
  return { miss, got: miss < T.rules.pickupRadius };
}

function wings(name: string): void {
  const def = ARENAS[name];
  const w = new World({ arena: def, players: [{ team: 0 }], seed: 1, tuning: defaultTuning() });
  const nav = navFor(w.arena.world, def.size);
  const [sx, sy, sz] = def.spawns[0].p;
  const home = nav.nearest(v3(sx, sy, sz));
  const spots = [
    ...def.weapons.map((p) => ({ what: p.kind as string, p: v3(...p.p) })),
    ...def.powerSpots.map((p, i) => ({ what: `power${i}`, p: v3(...p) })),
  ];
  for (const s of spots) {
    const node = nav.nearest(s.p, 1.6, 1);
    if (node >= 0 && isFinite(nav.field(node)[home])) continue;
    // launch points: ramp / kicker lips, and deck edges (a drop of 2 m or more)
    const edges: { node: number; dir: V3 }[] = [];
    for (let a = 0; a < nav.count; a++)
      for (let k = nav.fStart[a]; k < nav.fStart[a + 1]; k++) {
        const b2 = nav.fTo[k];
        if (nav.y[b2] < nav.y[a] - 2) {
          const dx = nav.x[b2] - nav.x[a],
            dz = nav.z[b2] - nav.z[a];
          const l = Math.hypot(dx, dz);
          if (l > 0) edges.push({ node: a, dir: v3(dx / l, 0, dz / l) });
        }
      }
    const lips = [...nav.lips, ...edges]
      .map((l) => ({ ...l, pos: nav.pos(l.node) }))
      .filter((l) => {
        const d = sub(s.p, l.pos);
        const h = Math.hypot(d.x, d.z);
        return h < 160 && h > 8 && isFinite(nav.field(l.node)[home]) && dot(d, l.dir) > 0.5 * h;
      });
    // one lip per 6 m cluster
    const picked: typeof lips = [];
    for (const l of lips) if (!picked.some((q) => len(sub(q.pos, l.pos)) < 6)) picked.push(l);
    let best = { miss: Infinity, got: false, at: "" };
    // (the lip's own drop direction first; then, as a player would, a run-up aimed at the spot and one between)
    for (const l of picked) {
      const d = sub(s.p, l.pos);
      const h = Math.hypot(d.x, d.z);
      const aim = v3(d.x / h, 0, d.z / h);
      const mid = v3(aim.x + l.dir.x, 0, aim.z + l.dir.z);
      const ml = Math.hypot(mid.x, mid.z);
      const dirs = [l.dir, aim, ...(ml > 0.5 ? [v3(mid.x / ml, 0, mid.z / ml)] : [])];
      for (const dir of best.got ? [] : dirs)
        for (const runUp of [25, 50, 90]) {
          const r = flyTo(def, l.pos, dir, runUp, s.p);
          if (r.miss < best.miss)
            best = { ...r, at: `lip ${f0(l.pos.x)},${f0(l.pos.y)},${f0(l.pos.z)} run-up ${runUp}` };
          if (r.got) break;
        }
    }
    console.log(
      `${name.padEnd(9)} ${s.what.padEnd(8)} @${s.p.x},${s.p.y},${s.p.z}: ${best.got ? "REACHED by wing" : `NOT reached, best miss ${best.miss.toFixed(1)} m`} (${picked.length} lips) ${best.at}`,
    );
  }
}

function perf(name: string): void {
  const def = ARENAS[name];
  const kinds = ["gatling", "grenade", "rocket", "plasma"] as const;
  const T = defaultTuning();
  T.rules.killsToWin = 999;
  const w = new World({
    arena: def,
    players: kinds.map((_, i) => ({ team: i, car: CAR_IDS[i * 3] })),
    seed: 4,
    tuning: T,
  });
  w.cars.forEach((c, i) => ((c.weapon = kinds[i]), (c.ammo = 1e9)));
  const bots = w.cars.map((c) => new Bot(c.id, w, 4));
  const ms: number[] = [];
  let shots = 0;
  for (let k = 0; k < SECS * 60; k++) {
    w.cars.forEach((c, i) => {
      if (c.weapon === "pea") ((c.weapon = kinds[i]), (c.ammo = 1e9));
    });
    const t0 = performance.now();
    const cmds = bots.map((b) => ({ ...b.command(w), fire: true }));
    w.step(cmds);
    ms.push(performance.now() - t0);
    shots = Math.max(shots, w.shots.length);
  }
  ms.sort((a, b) => a - b);
  const q = (f: number) => ms[Math.floor(f * (ms.length - 1))].toFixed(3);
  console.log(
    `${name.padEnd(9)} sim+bots per tick: p50 ${q(0.5)} ms, p99 ${q(0.99)} ms, max ${q(1)} ms; up to ${shots} shots`,
  );
}

function rules(): void {
  const ids = rest[0] && rest[0] !== "all" ? [rest[0]] : PRESETS.map((p) => p.id);
  const arenaArg = rest[1] ?? "mix";
  const secs = Number(rest[2] ?? 150);
  const names = Object.keys(BATTLE_ARENAS);
  let bad = 0;
  ids.forEach((id, n) => {
    const pr = preset(id);
    if (!pr) throw new Error(`no preset ${id}`);
    const name = arenaArg === "mix" ? names[n % names.length] : arenaArg;
    const T = defaultTuning();
    const teams = !!pr.rules.teams;
    const w = new World({
      arena: ARENAS[name],
      players: Array.from({ length: 4 }, (_, i) => ({
        team: teams ? i % 2 : i,
        car: CAR_IDS[(i * 5 + n) % CAR_IDS.length],
      })),
      seed: 11 + n,
      tuning: T,
      rules: pr.rules,
    });
    const bots = w.cars.map((c) => new Bot(c.id, w, 7 + n));
    const causes = new Map<string, number>();
    const ruleEv = new Map<string, number>();
    const problems: string[] = [];
    let wonAt = -1,
      kills = 0,
      botMs = 0,
      stepMs = 0,
      ticks = 0,
      under = 0;
    const lim = Math.round(secs / w.dt);
    for (let k = 0; k < lim; k++) {
      const t0 = performance.now();
      const cmds = bots.map((b) => b.command(w));
      const t1 = performance.now();
      try {
        w.step(cmds);
      } catch (e) {
        problems.push(`threw at ${w.time.toFixed(1)} s: ${(e as Error).stack?.split("\n").slice(0, 3).join(" / ")}`);
        break;
      }
      stepMs += performance.now() - t1;
      botMs += t1 - t0;
      ticks++;
      for (const e of w.events) {
        if (e.type === "kill") {
          kills++;
          const v = w.cars[e.victim].body;
          const why =
            e.weapon !== "wreck"
              ? e.weapon
              : v.pos.y < T.sim.killY + 1
                ? "fell"
                : upOf(v.q).y < -0.3
                  ? "flipped"
                  : "wreck";
          causes.set(why, (causes.get(why) ?? 0) + 1);
        }
        if (e.type === "rule") ruleEv.set(e.what, (ruleEv.get(e.what) ?? 0) + 1);
        if (e.type === "win" && wonAt < 0) wonAt = w.time;
      }
      for (const c of w.cars) {
        const p = c.body.pos;
        if (![p.x, p.y, p.z, c.hp, c.body.vel.x].every(Number.isFinite)) {
          problems.push(`car ${c.id} NaN at ${w.time.toFixed(1)} s`);
          c.body.pos = v3(0, 5, 0);
        }
        if (c.alive && p.y < T.sim.killY + 5) under++;
      }
      if (w.over && w.time - wonAt > 1) break;
    }
    const limitSet = (pr.rules.kills ?? 10) > 0 || (pr.rules.time ?? 0) > 0 || pr.rules.mode === "stock";
    if (wonAt < 0 && limitSet && (pr.rules.time ?? 0) > 0 && secs > (pr.rules.time ?? 0) * 60 + 30)
      problems.push("the clock ran out but nobody won");
    if (kills === 0) problems.push("no kills at all");
    if (problems.length) bad++;
    const M = w.match;
    const f = (m: Map<string, number>) =>
      [...m.entries()]
        .sort((a, b) => b[1] - a[1])
        .map(([k, v]) => `${k} ${v}`)
        .join(", ");
    console.log(
      `${id.padEnd(11)} ${name.padEnd(9)} ${w.time.toFixed(0).padStart(4)} s | ${wonAt >= 0 ? `won by ${w.over?.team} at ${wonAt.toFixed(0)} s` : "no winner"} | scores ${w.cars.map((c) => c.score).join("/")} | sim ${(stepMs / ticks).toFixed(2)} ms, bots ${(botMs / ticks).toFixed(2)} ms`,
    );
    console.log(`  kills ${kills}: ${f(causes) || "-"}`);
    if (ruleEv.size) console.log(`  rule events: ${f(ruleEv)}`);
    const extra = [
      M.lives.some((l) => l !== w.rules.lives) ? `lives ${M.lives.join("/")}` : "",
      M.ring ? `ring r ${M.ring.r.toFixed(0)}` : "",
      under ? `ticks near killY ${under}` : "",
      `stuck ${(bots.reduce((s, b) => s + b.stuckTicks, 0) * w.dt).toFixed(0)} s`,
    ].filter(Boolean);
    console.log(`  ${extra.join(" | ")}`);
    for (const p of problems) console.log(`  PROBLEM: ${p}`);
  });
  if (bad) process.exitCode = 1;
}

if (mode === "rules") rules();
else for (const a of which) (mode === "wings" ? wings : mode === "perf" ? perf : fight)(a);
