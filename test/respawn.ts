// Coming back after a wreck: the draw of the respawn point (src/sim/respawn.ts) and the camera's flight to it
// (src/view/respawnCam.ts, flown by src/view/camera.ts).
import { BATTLE_ARENAS } from "../src/sim/arenas/battle.ts";
import { TEST_ARENA } from "../src/sim/arenas/test.ts";
import { dist, v3 } from "../src/sim/math.ts";
import { pickRespawn, respawnDanger, respawnPoints } from "../src/sim/respawn.ts";
import type { Rules } from "../src/sim/rules.ts";
import { defaultTuning } from "../src/sim/tuning.ts";
import { IDLE, World } from "../src/sim/world.ts";
import { ChaseCam } from "../src/view/camera.ts";
import { flyCeil } from "../src/view/respawnCam.ts";

type Test = (name: string, f: () => void) => void;
type Ok = (c: unknown, msg: string) => void;
type Eq = <T>(a: T, b: T, msg: string) => void;

function make(arena: string, seed: number, n = 2, rules: Partial<Rules> = {}, teams?: number[]): World {
  const def = BATTLE_ARENAS[arena] ?? TEST_ARENA;
  const players = Array.from({ length: n }, (_, i) => ({ team: teams?.[i] ?? i }));
  return new World({ arena: def, players, seed, tuning: defaultTuning(), rules });
}
const steps = (w: World, n: number) => {
  for (let k = 0; k < n; k++) w.step(w.cars.map(() => IDLE));
};

export function respawnTests(test: Test, ok: Ok, eq: Eq): void {
  test("respawn point: drawn at the wreck, the same on every machine, and that is where the car comes back", () => {
    const run = (seed: number) => {
      const w = make("plaza", seed);
      steps(w, 5);
      w.kill(w.cars[1], 0, "plasma");
      const d = w.cars[1].dest!;
      ok(d, "chosen at the moment of the wreck");
      steps(w, Math.ceil(w.T.rules.respawnDelay / w.dt) + 1);
      ok(w.cars[1].alive && !w.cars[1].dest, "back on time");
      ok(dist(w.cars[1].body.pos, d.pos) < 1, "at the chosen point");
      return d.spot;
    };
    const spots = Array.from({ length: 12 }, (_, s) => run(s + 1));
    eq(spots.join(), Array.from({ length: 12 }, (_, s) => run(s + 1)).join(), "same seeds, same points");
    ok(new Set(spots).size >= 5, `random: ${spots.join()}`);
  });

  test("respawn point: never one with an enemy, a mine or another respawn on it; every other one can come up", () => {
    const w = make("stadium", 4, 3);
    const pts = respawnPoints(w.spec.arena);
    const car = w.cars[0];
    w.cars[1].body.pos = v3(...pts[3].p);
    w.kill(w.cars[2], -1, "wreck");
    const other = w.cars[2].dest!.spot;
    const mined = [5, 6].find((i) => i !== other)!;
    w.mines.push({ id: 999, owner: -1, pos: v3(...pts[mined].p), vel: v3(), born: 0, resting: true });
    car.body.pos = v3(...pts[9].p);
    const out = pts.map((_, i) => i).filter((i) => respawnDanger(w, car, i) > 0);
    for (const i of [3, other, mined, 9]) ok(out.includes(i), `point ${i} is ruled out`);
    ok(out.length <= pts.length / 2, `most points stay in: ${out.length} of ${pts.length} out`);
    const got = new Set<number>();
    for (let k = 0; k < 600; k++) got.add(pickRespawn(w, car).spot);
    ok(!out.some((i) => got.has(i)), "a ruled-out point was drawn");
    eq(got.size, pts.length - out.length, "all the others came up");
  });

  test("respawn point: outside a closed ring everything is bad: the least bad; out of lives: none", () => {
    const w = make("stadium", 2, 2, { shrink: true });
    w.match.ring!.r = 1;
    const near = respawnPoints(w.spec.arena).map((s) => Math.hypot(s.p[0], s.p[2]));
    ok(
      near.every((_, i) => respawnDanger(w, w.cars[0], i) > 0),
      "none passes",
    );
    const d = pickRespawn(w, w.cars[0]);
    ok(near[d.spot] < Math.min(...near) + 0.01, "the one nearest to the ring");
    const s = make("stadium", 2, 2, { mode: "stock", lives: 1 });
    s.kill(s.cars[0], 1, "pea");
    eq(s.cars[0].dest, null, "out of the match: nowhere");
  });

  test("respawn point: changed when an enemy parks on it during the countdown; a team-mate only when on top", () => {
    const w = make("plaza", 7);
    w.kill(w.cars[1], 0, "plasma");
    const first = w.cars[1].dest!;
    w.cars[0].body.pos = { ...first.pos };
    steps(w, Math.ceil(w.T.rules.respawnDelay / w.dt) + 1);
    ok(w.cars[1].alive && dist(w.cars[1].body.pos, first.pos) > w.T.rules.respawnClear, "another place");
    const t = make("plaza", 7, 2, { teams: true }, [0, 0]);
    const p = respawnPoints(t.spec.arena)[0].p;
    t.cars[1].body.pos = v3(500, 0, 500);
    t.cars[0].body.pos = v3(p[0] + 10, p[1], p[2]);
    eq(respawnDanger(t, t.cars[1], 0), 0, "a team-mate 10 m off");
  });

  test("respawn camera: ends where the chase camera starts, never in or through geometry, in every kind of arena", () => {
    for (const [arena, seeds] of [
      ["test", 4],
      ["plaza", 4],
      ["melee", 4],
      ["dungeon", 4],
      ["hirise", 6],
    ] as const)
      for (let seed = 1; seed <= seeds; seed++) {
        const w = make(arena, seed);
        const car = w.cars[0];
        const cam = new ChaseCam(w.T);
        cam.ceil = flyCeil(arena);
        steps(w, 20);
        cam.update(car, w.dt, false, w.arena.world, w.time);
        w.kill(car, -1, "wreck");
        const at = `${arena} seed ${seed}`;
        let black = 0,
          flew = 0;
        for (let k = 0; k < 400 && !car.alive; k++) {
          const p = cam.cam.position.clone(),
            q = cam.cam.quaternion.clone(),
            was = cam.flying;
          steps(w, 1);
          cam.update(car, w.dt, false, w.arena.world, w.time);
          const c = cam.cam.position;
          if (cam.fade > 0.5) black++;
          if (car.alive) {
            ok(was > 0.95, `${at}: arrived (${was.toFixed(2)})`);
            ok(p.distanceTo(c) < 0.6, `${at}: jumps ${p.distanceTo(c).toFixed(2)} m as the car appears`);
            ok(q.angleTo(cam.cam.quaternion) < 0.06, `${at}: turns ${q.angleTo(cam.cam.quaternion).toFixed(3)}`);
          } else if (cam.flying && was) {
            flew++;
            const d = c.clone().sub(p),
              l = d.length();
            if (l > 1e-4 && !cam.fade)
              ok(!w.arena.world.raycast(p, d.divideScalar(l), l, true), `${at}: through a wall at ${cam.flying}`);
            ok(!w.arena.world.sphere(c, 0.15).length, `${at}: in geometry at ${cam.flying}`);
          }
        }
        ok(car.alive && flew > 60, `${at}: flew ${flew} frames`);
        ok(black < 40, `${at}: black for ${black} frames`);
      }
  });
}
