// The Station (src/sim/arenas/station.ts) and its trains (src/sim/trains.ts): the timetable follows from the clock and the
// seed, never a train on both tracks, a standing train shuts its jumps; a car in a track bed or touched by a train is
// wrecked, shield or not, and whoever knocked it there has the kill; shots stop at a train; nobody comes back on a
// track or facing one close by; two worlds with the same commands stay the same; the arena is on the lists.
import { BATTLE_ARENAS } from "../src/sim/arenas/battle.ts";
import { BOOSTS, HALL, JUMPS, jumpAt, PN, STATION_TRAINS as D } from "../src/sim/arenas/station.ts";
import { flickerAt, SETS } from "../src/view/stationFlicker.ts";
import { ChaseCam } from "../src/view/camera.ts";
import { Bot } from "../src/sim/bot.ts";
import { newCarBody } from "../src/sim/car.ts";
import { qYaw, v3 } from "../src/sim/math.ts";
import { navFor } from "../src/sim/nav.ts";
import { worldSections } from "../src/sim/netcode.ts";
import { respawnPoints } from "../src/sim/respawn.ts";
import { runAt, trainNow, trainRun, trainsNear, warningOn } from "../src/sim/trains.ts";
import { defaultTuning } from "../src/sim/tuning.ts";
import { IDLE, World } from "../src/sim/world.ts";
import { ARENA_IDS } from "../src/ui/setup.ts";

type T = (name: string, f: () => void) => void;
type Ok = (c: unknown, msg: string) => void;
type Eq = (a: unknown, b: unknown, msg: string) => void;

const TUNE = defaultTuning();
const P = TUNE.train;
const mk = (seed = 3, first?: number) => {
  const tuning = defaultTuning();
  if (first !== undefined) tuning.train.first = first;
  const w = new World({ arena: BATTLE_ARENAS.station, players: [{ team: 0 }, { team: 1 }], seed, tuning });
  // (the other one out of the way, on the hall's floor)
  put(w, 1, 40, HALL + 1, 60);
  return w;
};
const put = (w: World, id: number, x: number, y: number, z: number, yaw = 0) => {
  const c = w.cars[id];
  c.body = newCarBody(c.T, v3(x, y, z), qYaw(yaw));
  c.safeUntil = 0;
};
const until = (w: World, t: number, each?: () => void) => {
  while (w.time < t) {
    w.step([IDLE, IDLE]);
    each?.();
  }
};

export function stationTests(test: T, ok: Ok, eq: Eq): void {
  test("station: the timetable: turns, 22 s apart, never two trains", () => {
    for (let seed = 1; seed <= 60; seed++) {
      let was = trainRun(D, P, seed, 0);
      ok(!was.express, "the first one stops");
      ok(was.in - P.warnBoard > 1, "the first one is called from its start");
      for (let n = 1; n < 40; n++) {
        const r = trainRun(D, P, seed, n);
        ok(r.track !== was.track, `seed ${seed}: arrival ${n} on the same track`);
        ok(Math.abs(r.in - was.in - P.every) <= 2 * P.jitter + 1e-9, `seed ${seed}: ${r.in - was.in} s apart`);
        ok(r.in > was.out + 1, `seed ${seed}: ${n} comes ${r.in - was.out} s after the last one left`);
        was = r;
      }
      // the same questions asked in another order give the same answers
      eq(
        JSON.stringify(trainRun(D, P, seed, 7)),
        JSON.stringify(trainsNear(D, P, seed, trainRun(D, P, seed, 7).in, 0)[0]),
        "asked by time",
      );
    }
    ok(
      JSON.stringify(trainRun(D, P, 1, 3)) !== JSON.stringify(trainRun(D, P, 2, 3)),
      "another seed, another timetable",
    );
  });

  test("station: a train moves without a jump and stands where it shuts the jumps", () => {
    for (const n of [0, 1, 2, 3, 4, 5, 6]) {
      const r = trainRun(D, P, 1, n);
      let last = runAt(D, P, r, r.in - 1).s;
      for (let t = r.in - 1 + 1 / 60; t < r.out; t += 1 / 60) {
        const a = runAt(D, P, r, t);
        ok(a.s >= last - 1e-9 && a.s - last < 0.7, `arrival ${n}: ${last} to ${a.s}`);
        last = a.s;
      }
      ok(Math.abs(runAt(D, P, r, r.in).s + PN) < 0.02, "the nose is at the tunnel's mouth");
      ok(Math.abs(last - D.length - PN) < 1, "the tail is gone at the end");
      if (r.express) continue;
      const S = D.tracks[r.track];
      const [a, b] = [S.dir * S.stop, S.dir * (S.stop - D.length)].sort((p, q) => p - q);
      for (const j of JUMPS.filter((j) => Math.sign(-j.e) === Math.sign(S.x))) {
        const { lip, dir } = jumpAt(j);
        const z = lip[1] + ((-S.x - lip[0]) / dir[0]) * dir[1];
        ok(z > a + 1.5 && z < b - 1.5, `the train (${a} to ${b}) covers the jump at ${z}`);
      }
    }
  });

  test("station: the warnings come in order", () => {
    const r = trainRun(D, P, 5, 2);
    const at = (d: number) => warningOn(D, P, 5, r.in - d, r.track).level;
    eq(
      [P.warnBoard + 0.5, P.warnBoard - 0.5, P.warnChime - 0.5, P.warnRed - 0.5, P.warnHorn - 0.5, -0.5].map(at).join(),
      "0,1,2,3,4,5",
      "levels",
    );
  });

  test("station: a car in a track bed is wrecked, whoever knocked it there has the kill", () => {
    for (const s of [1, -1]) {
      const w = mk();
      put(w, 0, 42 * s, 1.2, 10);
      until(w, 1);
      ok(!w.cars[0].alive, "dead");
      eq(w.cars[1].kills, 0, "nobody's kill");
    }
    const w = mk();
    put(w, 0, 42, 1.2, 10);
    w.markHit(w.cars[0], 1, "ram");
    until(w, 1);
    eq(w.cars[1].kills, 1, "the pusher's kill");
    const safe = mk();
    put(safe, 0, 42, 3.4, 10);
    safe.cars[0].body.vel = v3(24, 4, 0);
    until(safe, 1);
    ok(safe.cars[0].alive, "over it in the air is no harm");
  });

  test("station: a train wrecks what it touches, roof too, shield or not; the pusher has the kill", () => {
    const seed = 3;
    const r = trainRun(D, P, seed, 0);
    const S = D.tracks[r.track];
    const drop = (x: number, y: number, vx: number, vy: number, before = 0) => {
      const w = mk(seed);
      until(w, r.stand + 0.5, () => put(w, 0, 0, 1.2, 60));
      put(w, 0, x, y, -20, Math.PI / 2);
      w.cars[0].body.vel = v3(vx, vy, 0);
      w.cars[0].shieldUntil = 1e9;
      if (before) w.markHit(w.cars[0], 1, "sonic");
      let how = "";
      until(w, r.stand + 1.4, () => {
        for (const e of w.events) if (e.type === "kill") how = e.forced ?? e.weapon;
      });
      return { w, how };
    };
    eq(drop(S.x, 5, 0, 0).how, "train", "dropped on its roof");
    const side = drop(S.x - 8, 1.5, 22, 1);
    eq(side.how, "train", "jumped into its side");
    eq(side.w.cars[1].kills, 0, "his own doing");
    eq(drop(S.x - 8, 1.5, 22, 1, 1).w.cars[1].kills, 1, "knocked into it");
    ok(drop(0, 1.2, 0, 0).how === "", "a car on the platform is left alone");
  });

  test("station: shots stop at a train, and pass when it is gone", () => {
    const w = mk(3);
    const r = trainRun(D, P, 3, 0),
      S = D.tracks[r.track];
    const ray = () => w.arena.world.raycast(v3(S.x - 6, 1.2, 0), v3(1, 0, 0), 12);
    until(w, r.in - 1, () => put(w, 0, 0, 1.2, 60));
    ok(!ray(), "an empty track is open");
    until(w, r.stand + 1, () => put(w, 0, 0, 1.2, 60));
    ok(Math.abs((ray()?.t ?? 0) - (6 - D.half)) < 1e-6, "its side is there");
    until(w, r.out + 0.5, () => put(w, 0, 0, 1.2, 60));
    ok(!ray(), "gone");
  });

  test("station: nobody starts or comes back on a track, or facing one close by", () => {
    const def = BATTLE_ARENAS.station;
    const pts = respawnPoints(def);
    eq(pts.length, 16, "places");
    for (const s of pts) {
      const [x, y, z] = s.p;
      if (y > 4) continue;
      const a = (s.yaw * Math.PI) / 180;
      for (const t of D.tracks) {
        ok(Math.abs(x - t.x) > t.half + 4, `${s.p}: on a track`);
        const d = (Math.sign(t.x - x) * (Math.abs(t.x - x) - t.half)) / Math.sin(a);
        ok(!(d > 0 && d < 28 && Math.abs(z + d * Math.cos(a)) < PN), `${s.p}: ${d} m to a track`);
      }
    }
  });

  test("station: the drivers' graph has the jumps, the boost ramps and every pickup, and no floor in the beds", () => {
    const w = mk();
    const def = BATTLE_ARENAS.station;
    const nav = navFor(w.arena.world, def.size, []);
    eq(nav.ramps.length, BOOSTS.length + JUMPS.length, "launch edges");
    for (let i = 0; i < nav.count; i++)
      ok(
        !(nav.y[i] < 0.1 && D.tracks.some((t) => Math.abs(nav.x[i] - t.x) < t.half)),
        `a node in a bed at ${nav.z[i]}`,
      );
    const from = nav.nearest(v3(...def.spawns[4].p));
    for (const p of [...def.weapons.map((q) => q.p), ...def.powerSpots]) {
      const to = nav.nearest(v3(...p), 1.6, 1);
      ok(to >= 0 && isFinite(nav.field(to)[from]), `a way to ${p}`);
    }
  });

  test("station: two worlds with the same drivers stay the same through three trains", () => {
    const run = () => {
      const w = new World({
        arena: BATTLE_ARENAS.station,
        players: [0, 1, 2, 3].map((team) => ({ team })),
        seed: 11,
        tuning: defaultTuning(),
      });
      const bots = w.cars.map((c) => new Bot(c.id, w, 5));
      const hashes: string[] = [];
      const calls: string[] = [];
      for (let i = 0; i < 70 * 60; i++) {
        w.step(bots.map((b) => b.command(w)));
        for (const e of w.events) if (e.type === "train") calls.push(`${e.what}${e.track}@${w.tick}`);
        if (i % 600 === 0) hashes.push(JSON.stringify(worldSections(w)));
      }
      return { hashes: hashes.join("|"), calls };
    };
    const a = run(),
      b = run();
    eq(a.hashes, b.hashes, "hashes");
    eq(a.calls.join(), b.calls.join(), "the trains' events");
    ok(a.calls.length >= 8, `events: ${a.calls}`);
  });

  test("station: the bad tubes never strobe: under two flashes in any second, the same at the same moment", () => {
    for (let set = 0; set < SETS; set++) {
      const ev: number[] = [];
      let last = flickerAt(set, 0),
        up = false;
      for (let t = 0; t < 1200; t += 1 / 60) {
        const v = flickerAt(set, t);
        ok(v >= 0 && v <= 1.0001 && v === flickerAt(set, t), `set ${set} at ${t}: ${v}`);
        if (up ? v > last : v < last) last = v;
        else if (Math.abs(v - last) > 0.1) {
          ev.push(t);
          up = !up;
          last = v;
        }
      }
      ok(ev.length > 100, `set ${set} hardly flickers: ${ev.length}`);
      ok(
        ev.every((t, i) => i < 3 || t - ev[i - 3] > 1),
        `set ${set}: more than three changes in a second`,
      );
    }
  });

  test("station: over a train a car takes the light of the arena under it, and is wrecked by touching it", () => {
    const w = mk();
    const r = trainRun(D, P, 3, 0),
      S = D.tracks[r.track];
    until(w, r.stand + 0.5, () => put(w, 0, 0, 1.2, 60));
    const at = v3(S.x, D.y1 + 2, S.dir * (S.stop - 10));
    const W = w.arena.world;
    eq(W.raycast(at, v3(0, -1, 0), 30)?.tri, -1, "a ray meets the train, which is no triangle");
    const bed = W.ground(at, 30);
    ok(bed && bed.tri >= 0 && bed.point.y < D.y0 + 1, `the bed: ${bed?.tri} at ${bed?.point.y}`);
    W.boxes = [];
    const bare = W.raycast(at, v3(0, -1, 0), 30)!;
    eq(bed!.tri, bare.tri, "the same as with no train there");
  });

  test("station: driven into, under and onto trains for minutes, cars and cameras stay sound", () => {
    const w = mk(5);
    const cams = w.cars.map(() => new ChaseCam(w.T));
    for (const c of cams) c.cam.aspect = 32 / 9;
    let hits = 0;
    for (let k = 0; k < 150 * 60; k++) {
      const a = w.trainAt();
      if (a && k % 40 === 0)
        for (const c of w.cars) {
          if (!c.alive) continue;
          const S = D.tracks[a.run.track],
            n = k / 40 + c.id * 3;
          const side = n % 2 ? 1 : -1;
          put(w, c.id, S.x + side * (n % 5), 1.2 + (n % 7), S.dir * (a.s - (n % 11) * 4), side * (n % 3));
          c.body.vel = v3(-side * 20, (n % 4) - 2, (n % 3) * 15);
        }
      w.step([IDLE, IDLE]);
      hits += w.events.filter((e) => e.type === "kill" && e.weapon === "train").length;
      w.cars.forEach((c, i) => {
        cams[i].update(c, w.dt, false, w.arena.world, w.time);
        const { position: p, quaternion: q, fov } = cams[i].cam;
        const all = [c.body.pos, c.body.vel, c.body.w].map((v) => v.x + v.y + v.z);
        ok(
          [...all, p.x + p.y + p.z, q.x + q.y + q.z + q.w, fov].every(Number.isFinite),
          `car ${i} or its camera at ${w.time.toFixed(2)} s`,
        );
      });
    }
    ok(hits > 30, `trains hit ${hits}`);
    until(w, w.time + 6);
    ok(
      w.cars.every((c) => c.alive),
      "everybody came back",
    );
  });

  test("station: no train at the other arenas; the arena is on the lists", () => {
    const w = new World({ arena: BATTLE_ARENAS.melee, players: [{ team: 0 }], seed: 1, tuning: TUNE });
    ok(w.trainAt() === null && !w.arena.world.pits.length, "none");
    ok(Object.keys(BATTLE_ARENAS).includes("station"), "a battle arena");
    ok(ARENA_IDS.includes("station"), "in the menus");
    ok(!trainNow(D, P, 1, 0), "none at the start");
  });
}
