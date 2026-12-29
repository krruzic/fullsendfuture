// Photo mode (src/app/photo.ts): a battle stepped on and put back is the same battle to the last bit, also in what comes
// after it (src/app/rewind.ts); its camera stays out of the walls, inside the arena and within its reach.
import * as THREE from "three";
import { PhotoCam } from "../src/app/photoCam.ts";
import { Rewind } from "../src/app/rewind.ts";
import { BATTLE_ARENAS } from "../src/sim/arenas/battle.ts";
import { worldHash } from "../src/sim/netcode.ts";
import type { Rules } from "../src/sim/rules.ts";
import { defaultTuning } from "../src/sim/tuning.ts";
import { World, type Command } from "../src/sim/world.ts";

type T = (name: string, f: () => void) => void;
type Ok = (c: unknown, msg: string) => void;
type Eq = <V>(a: V, b: V, msg: string) => void;

const mk = (arena: string, rules: Partial<Rules> = {}) =>
  new World({
    arena: BATTLE_ARENAS[arena],
    players: [0, 1, 2, 3].map((team) => ({ team })),
    seed: 11,
    tuning: defaultTuning(),
    startWeapon: "rocket",
    rules,
  });
const drive = (t: number): Command[] =>
  [0, 1, 2, 3].map((i) => ({
    steer: Math.sin(t / 40 + i),
    throttle: 1,
    brake: 0,
    pitch: 0,
    handbrake: t % 90 < 12,
    wings: t % 70 > 50,
    fire: (t + i * 7) % 20 < 10,
    drop: false,
  }));

export function photoTests(test: T, ok: Ok, eq: Eq): void {
  test("photo mode: a battle stepped on and rewound goes on exactly as if it had not been", () => {
    const chaos: Partial<Rules> = { meteors: "heavy", roulette: 5, ammo: "infinite" } as Partial<Rules>;
    for (const rules of [{}, chaos]) {
      const a = mk("hirise", rules),
        b = mk("hirise", rules);
      for (let t = 0; t < 400; t++) (a.step(drive(t)), b.step(drive(t)));
      const was = worldHash(a);
      eq(was, worldHash(b), "the same battle twice");
      const back = new Rewind([a], [a.arena, a.spec, a.spec.arena, a.spec.tuning]);
      for (let round = 0; round < 2; round++) {
        for (let t = 0; t < 300; t++) a.step(drive(399));
        ok(worldHash(a) !== was, "it went on");
        back.restore();
        a.lifts.forEach((L, i) => {
          const D = a.spec.arena.lifts![i],
            m = a.arena.movers.find((q) => q.id === D.id)!;
          a.arena.world.moveTris(m.first, m.count, L.y - D.stops[0], L.v);
        });
        eq(worldHash(a), was, "back at the pause");
      }
      for (let t = 400; t < 900; t++) {
        a.step(drive(t));
        b.step(drive(t));
        if (worldHash(a) !== worldHash(b)) throw new Error(`apart at tick ${t}`);
      }
    }
  });

  test("photo mode: the camera slides along walls, stays inside the arena and within its reach", () => {
    for (const arena of ["hirise", "dungeon", "plaza"]) {
      const w = mk(arena);
      const at = w.cars.map((c) => ({
        pos: new THREE.Vector3(c.body.pos.x, c.body.pos.y, c.body.pos.z),
        q: new THREE.Quaternion(c.body.q.x, c.body.q.y, c.body.q.z, c.body.q.w),
      }));
      const cam = new THREE.PerspectiveCamera(60, 1.7, 0.1, 100);
      cam.position.copy(at[0].pos).add(new THREE.Vector3(0, 2, 0));
      const P = new PhotoCam(w, () => at, 60, 40);
      P.take(cam);
      const from = cam.position.clone(),
        was = new THREE.Vector3();
      for (let k = 0; k < 1500; k++) {
        was.copy(P.pos);
        P.fly({ right: 0, up: Math.sin(k / 31) * 0.2, ahead: 0.6, yaw: Math.sin(k / 50) * 0.06, pitch: 0, roll: 0 });
        ok(P.pos.distanceTo(from) <= 60.01, `${arena}: ${P.pos.distanceTo(from)} m away`);
        const d = P.pos.clone().sub(was),
          l = d.length();
        const F = w.fence;
        if (F && "hx" in F) ok(Math.abs(P.pos.x) <= F.hx && Math.abs(P.pos.z) <= F.hz, `${arena}: over the fence`);
        if (l > 1e-3 && l < 0.7) {
          const hit = w.arena.world.raycast(was, d.divideScalar(l), l);
          // (it may have gone round a corner in its small steps: a wall met square on is one gone through)
          ok(
            !hit || d.dot(new THREE.Vector3(hit.normal.x, hit.normal.y, hit.normal.z)) > -0.7,
            `${arena}: through a wall`,
          );
        }
      }
      if (!P.near(1)) continue;
      P.orbit(1);
      ok(P.round === 1 && P.pos.distanceTo(at[1].pos) < 60 + 10, `${arena}: round the second car`);
    }
  });
}
