// The Lodge's avalanche (src/sim/slide.ts, World.slide()): the timetable follows from the clock and the seed, the siren gives time
// to get out, its front never goes back and stops where it is told to; whatever it passes is wrecked, shield or not, and whoever
// knocked it there has the kill; beside it, over it and behind the house nobody is; its snow slows a car and never holds it, the
// filled porch is a way on to the roof, and afterwards the ground is as it was; nobody comes back in its way.
import { BATTLE_ARENAS } from "../src/sim/arenas/battle.ts";
import { Bot } from "../src/sim/bot.ts";
import { newCarBody } from "../src/sim/car.ts";
import { len, qYaw, v3 } from "../src/sim/math.ts";
import { worldSections } from "../src/sim/netcode.ts";
import { respawnDanger, respawnPoints } from "../src/sim/respawn.ts";
import { inSlide, slideFront, slideLeft, slideLies, slideNow, slideRun } from "../src/sim/slide.ts";
import { defaultTuning } from "../src/sim/tuning.ts";
import { IDLE, World, type Command } from "../src/sim/world.ts";

type T = (name: string, f: () => void) => void;
type Ok = (c: unknown, msg: string) => void;
type Eq = (a: unknown, b: unknown, msg: string) => void;

const A = BATTLE_ARENAS.tundra,
  D = A.slide!,
  P = defaultTuning().slide;
const mk = (at: number, seed = 1) => {
  const w = new World({ arena: A, players: [{ team: 0 }, { team: 1 }], seed, tuning: defaultTuning() });
  w.time = at;
  w.step([IDLE, IDLE]);
  return w;
};
/** On the plan: e, n, the way it looks (degrees from north) and its speed. */
const put = (w: World, id: number, e: number, y: number, n: number, to = 0, v = 0) => {
  const c = w.cars[id],
    a = (-to * Math.PI) / 180;
  c.body = newCarBody(c.T, v3(-e, y, n), qYaw(a));
  c.body.vel = v3(Math.sin(a) * v, 0, Math.cos(a) * v);
  c.safeUntil = 0;
};
const run = (w: World, secs: number, cmd: Command = IDLE, each?: () => void) => {
  for (let k = 0; k < secs * 60; k++) (w.step([cmd, IDLE]), each?.());
};

export function slideTests(test: T, ok: Ok, eq: Eq): void {
  test("avalanche: the timetable, and a front that only comes on", () => {
    for (let seed = 1; seed <= 40; seed++) {
      let was = slideRun(D, P, seed, 0);
      ok(was.warn > 8, "the first siren is not at the start");
      for (let n = 1; n < 6; n++) {
        const r = slideRun(D, P, seed, n);
        ok(Math.abs(r.in - was.in - P.every) <= 2 * P.jitter + 1e-9, `${r.in - was.in} s apart`);
        ok(r.warn > was.out + 5, `seed ${seed}: the snow of the last is gone before the next siren`);
        ok(r.in - r.warn === P.warn && r.go > r.warn + 1 && r.stop - r.in < 4, "warned, loose, in, done");
        was = r;
      }
    }
    const r = slideRun(D, P, 3, 1);
    ok(
      Math.abs(slideFront(D, 30, slideLeft(D, P, r, r.in)) - (D.z0 + slideFront(D, 30, 0) - D.z1)) < 0.01,
      "over the edge when it says",
    );
    let last = Infinity;
    for (let t = r.go; t <= r.stop; t += 1 / 60) {
      const l = slideLeft(D, P, r, t);
      ok(l <= last + 1e-9, "never back");
      last = l;
    }
    ok(last < 0.05, "it stops where it is told to");
    eq(slideNow(D, P, 3, r.in).n, 1, "asked by time");
  });

  test("avalanche: a car in the middle of it that heeds the siren is out in time", () => {
    for (const [e, n, to] of [
      [0, 66, 180],
      [20, 78, 90],
      [-30, 60, 270],
    ]) {
      const r = slideRun(D, P, 1, 0);
      // (two seconds to see it and turn)
      const w = mk(r.warn + 2);
      put(w, 0, e, 6, n, to);
      run(w, r.stop - w.time + 0.2, { ...IDLE, throttle: 1 });
      ok(w.cars[0].alive, `from ${e}, ${n}`);
    }
  });

  test("avalanche: its front wrecks, shield or not; the knock's owner has the kill; not beside it, over it or in the hall", () => {
    const r = slideRun(D, P, 1, 0);
    const caught = (e: number, y: number, n: number, more?: (w: World) => void) => {
      const w = mk(r.in - 0.1);
      put(w, 0, e, y, n);
      more?.(w);
      let how = "";
      run(w, 3.2, IDLE, () => {
        for (const x of w.events) if (x.type === "kill" && x.victim === 0) how = `${x.killer} ${x.forced ?? x.weapon}`;
      });
      return how;
    };
    eq(caught(0, 4, 70), "0 slide", "on the slope");
    eq(caught(0, 1, 35), "0 slide", "in the porch");
    eq(
      caught(20, 5, 66, (w) => (w.cars[0].shieldUntil = 1e9)),
      "0 slide",
      "a shield does not help",
    );
    eq(caught(20, 5, 66, (w) => { w.cars[0].lastHitBy = 1; w.cars[0].lastHitAt = w.time + 1; }), "1 slide", "a knockout"); // prettier-ignore
    eq(caught(52, 4, 70), "", "beside it");
    eq(caught(4, 1, 2), "", "in the hall");
    eq(caught(0, 14, 12), "", "on the roof over the porch");
  });

  test("avalanche: its snow slows and never holds, a boost goes through it, the filled porch leads on to the roof", () => {
    const r = slideRun(D, P, 1, 0);
    const over = (boost: boolean, at: number) => {
      const w = mk(at);
      put(w, 0, -60, 3, 66, 90, 35);
      let slow = 99,
        far = -99;
      for (let k = 0; k < 240; k++) {
        w.step([{ ...IDLE, throttle: 1, boost: boost && k === 45 }, IDLE]);
        const b = w.cars[0].body;
        if (Math.abs(b.pos.x) < 38) slow = Math.min(slow, len(b.vel));
        far = Math.max(far, -b.pos.x);
      }
      return { slow, far };
    };
    const snow = over(false, r.stop + 1),
      punch = over(true, r.stop + 1),
      clear = over(false, r.out + 1);
    ok(snow.slow > 8 && snow.slow < 26, `it slows: ${snow.slow}`);
    ok(punch.slow > snow.slow && punch.far > snow.far, "a boost helps");
    ok(clear.slow > snow.slow + 6, `the ground is clear again: ${clear.slow}`);
    // from a stand on the slope, over the porch, off the ridge
    const w = mk(r.stop + 0.5);
    put(w, 0, 6, 6, 62, 180);
    let top = 0;
    run(w, 9, { ...IDLE, throttle: 1 }, () => (top = Math.max(top, w.cars[0].body.pos.y)));
    ok(top > 12.5 && w.cars[0].body.pos.z < -10, `over the roof: ${top} high, to ${w.cars[0].body.pos.z}`);
    eq(slideLies(P, r, r.out).k, 0, "gone");
    eq(slideLies(P, r, r.stop + P.gapHold + P.gapSink, true).k, 0, "the porch is open again");
  });

  test("avalanche: pickups come up with the snow, mines are swept away, nobody comes back in its way", () => {
    const r = slideRun(D, P, 1, 0);
    const w = mk(r.in - 0.2);
    put(w, 0, 60, 2, 0);
    const inside = w.pickups.filter((p) => inSlide(D, p.pos.x, p.pos.z));
    ok(inside.length > 0, "a pickup lies there");
    const was = inside.map((p) => p.pos.y);
    w.mines.push({ id: 999, owner: 1, pos: v3(0, 3.2, 72), vel: v3(), born: w.time, resting: true } as never);
    run(w, 3.5);
    ok(!w.mines.length, "no mine left");
    ok(
      inside.every((p, i) => p.pos.y > was[i] + 1),
      "up on the snow",
    );
    const pts = respawnPoints(A);
    pts.forEach((s, i) => {
      if (inSlide(D, s.p[0], s.p[2], 4)) ok(respawnDanger(w, w.cars[0], i) > 500, `spot ${i}`);
    });
    run(w, r.out - w.time + 0.2);
    ok(
      inside.every((p, i) => Math.abs(p.pos.y - was[i]) < 1e-6),
      "and down again",
    );
  });

  test("avalanche: CPU drivers keep out of it, and two worlds stay the same", () => {
    let buried = 0;
    for (let seed = 1; seed <= 2; seed++) {
      const two = [0, 1].map(() => new World({ arena: A, players: [0, 1, 2].map((team) => ({ team })), seed, tuning: defaultTuning() })); // prettier-ignore
      const bots = two.map((w) => w.cars.map((c) => new Bot(c.id, w, seed)));
      for (let k = 0; k < 52 * 60; k++) {
        two.forEach((w, i) => w.step(bots[i].map((b) => b.command(w))));
        for (const e of two[0].events)
          if (e.type === "kill" && (e.weapon === "slide" || e.forced === "slide")) buried++;
        if (k % 600 === 599) eq(worldSections(two[0]).total, worldSections(two[1]).total, `seed ${seed}, tick ${k}`);
      }
    }
    ok(buried <= 1, `${buried} of them buried`);
  });
}
