// Chase camera tests (src/view/camera.ts, src/view/poses.ts): the camera stays out of walls and roofs and keeps the
// car in view on scripted drives in the test arena, render poses interpolate between ticks and cut on a respawn, and
// a 2-player (32:9) view narrows its fov. tools/camaudit.ts is the long version with the CPU drivers.
import * as THREE from "three";
import { TEST_ARENA } from "../src/sim/arenas/test.ts";
import { defaultTuning } from "../src/sim/tuning.ts";
import { IDLE, World, type Command } from "../src/sim/world.ts";
import { ChaseCam } from "../src/view/camera.ts";
import { Poses } from "../src/view/poses.ts";

type T = (name: string, f: () => void) => void;
type Ok = (c: unknown, msg: string) => void;

/** Drive car 0 from `at` with `cmd(t)` for `secs`, rendering at 144 Hz; returns the worst things seen. */
function drive(model: string, at: { x: number; y: number; z: number }, cmd: (t: number) => Partial<Command>, secs = 6) {
  const T = defaultTuning();
  const w = new World({ arena: TEST_ARENA, players: [{ team: 0, car: model }], seed: 3, tuning: T });
  w.cars[0].body.pos = { ...at };
  const cam = new ChaseCam(T);
  const poses = new Poses();
  let acc = 0;
  let blocked = 0,
    off = 0,
    inside = 0,
    frames = 0;
  for (let t = 0; t < secs; t += 1 / 144) {
    acc += 1 / 144;
    while (acc >= w.dt) {
      poses.before(w);
      w.step([{ ...IDLE, ...cmd(w.time) }]);
      acc -= w.dt;
    }
    const p = poses.at(w, acc / w.dt)[0];
    cam.update(w.cars[0], 1 / 144, false, w.arena.world, w.time, p);
    cam.cam.updateMatrixWorld();
    const c = cam.cam.position;
    frames++;
    const d = p.pos.clone().sub(c);
    const hit = w.arena.world.raycast(c, d.clone().normalize(), d.length(), true);
    if (hit) blocked++;
    if (w.arena.world.sphere(c, cam.cam.near).length) inside++;
    if (Math.abs(p.pos.clone().project(cam.cam).x) > 1 || Math.abs(p.pos.clone().project(cam.cam).y) > 1) off++;
  }
  return { blocked: blocked / frames, off: off / frames, inside, w, cam };
}

export function cameraTests(test: T, ok: Ok): void {
  test("camera: kicker jump under the deck, flight, landing: car in view, camera never in geometry", () => {
    const r = drive("interceptor", { x: 0, y: 1.2, z: -120 }, () => ({ throttle: 1 }), 9);
    ok(r.inside === 0, `camera inside geometry ${r.inside} frames`);
    ok(r.off < 0.01, `car off screen ${(r.off * 100).toFixed(1)}% of frames`);
    ok(r.blocked < 0.02, `car hidden ${(r.blocked * 100).toFixed(1)}% of frames`);
  });
  test("camera: monster truck reversing into the south wall stays out of it and sees the car", () => {
    const r = drive("stomper", { x: 20, y: 1.4, z: -122 }, () => ({ brake: 1 }), 5);
    ok(r.inside === 0, `camera inside geometry ${r.inside} frames`);
    ok(r.off < 0.01, `car off screen ${(r.off * 100).toFixed(1)}%`);
  });
  test("camera: wings, a barrel roll and a glide never roll the camera", () => {
    let maxRoll = 0;
    const T = defaultTuning();
    const w = new World({ arena: TEST_ARENA, players: [{ team: 0, car: "vortex" }], seed: 3, tuning: T });
    w.cars[0].body.pos = { x: 0, y: 1.2, z: -120 };
    const cam = new ChaseCam(T);
    for (let k = 0; k < 600; k++) {
      const t = w.time;
      w.step([{ ...IDLE, throttle: t < 3.6 ? 1 : 0, wings: t > 3.6, steer: t > 4.2 && t < 5.2 ? 1 : 0 }]);
      cam.update(w.cars[0], w.dt, false, w.arena.world, w.time);
      const right = new THREE.Vector3(1, 0, 0).applyQuaternion(cam.cam.quaternion);
      maxRoll = Math.max(maxRoll, Math.abs(right.y));
    }
    ok(maxRoll < 0.02, `camera rolled (right.y ${maxRoll.toFixed(3)})`);
  });
  test("camera: render poses sit between ticks and cut on a respawn", () => {
    const T = defaultTuning();
    const w = new World({ arena: TEST_ARENA, players: [{ team: 0, car: "vortex" }], seed: 3, tuning: T });
    const poses = new Poses();
    for (let k = 0; k < 60; k++) {
      poses.before(w);
      w.step([{ ...IDLE, throttle: 1 }]);
    }
    const before = { ...w.cars[0].body.pos };
    poses.before(w);
    w.step([{ ...IDLE, throttle: 1 }]);
    const mid = poses.at(w, 0.5)[0].pos;
    const after = w.cars[0].body.pos;
    ok(Math.abs(mid.z - (before.z + after.z) / 2) < 1e-6, "half way between the ticks");
    w.kill(w.cars[0], -1, "wreck");
    w.cars[0].respawnAt = w.time;
    poses.before(w);
    w.step([IDLE]);
    ok(w.cars[0].alive, "respawned");
    const p = poses.at(w, 0.1)[0].pos;
    ok(p.distanceTo(new THREE.Vector3(w.cars[0].body.pos.x, w.cars[0].body.pos.y, w.cars[0].body.pos.z)) < 1e-6, "cut");
  });
  test("camera: one that was given what is no number is itself again at once, and stands still over a car that is nowhere", () => {
    const T = defaultTuning();
    const w = new World({ arena: TEST_ARENA, players: [{ team: 0 }, { team: 1 }], seed: 3, tuning: T });
    const cam = new ChaseCam(T);
    const at = () => {
      const { position: p, quaternion: q, fov } = cam.cam;
      return [p.x, p.y, p.z, q.x, q.y, q.z, q.w, fov];
    };
    const go = () => (w.step([IDLE, IDLE]), cam.update(w.cars[0], w.dt, false, w.arena.world, w.time));
    for (let k = 0; k < 30; k++) go();
    const spoil: (() => void)[] = [
      () => cam.kick(NaN, 0, 0, 1),
      () => cam.addShake(NaN),
      () => cam.punch(NaN),
      () => (cam.cam.fov = NaN),
      () => cam.cam.position.set(NaN, NaN, NaN),
      () => (cam["yaw"].x = NaN),
      () => (cam["roof"].x = NaN),
    ];
    for (const [i, f] of spoil.entries()) {
      f();
      go();
      ok(at().every(Number.isFinite), `spoilt ${i}: ${at().join()}`);
      const d = cam.cam.position.distanceTo(w.cars[0].body.pos as THREE.Vector3);
      ok(d < 15, `spoilt ${i}: ${d} m off`);
    }
    const was = at().join();
    w.cars[0].body.pos.x = NaN;
    cam.update(w.cars[0], w.dt, false, w.arena.world, w.time);
    ok(at().join() === was, "stands still");
  });
  test("camera: a car whose numbers come apart is wrecked where it was and comes back", () => {
    for (const spoil of [
      (w: World) => (w.cars[0].body.vel.x = NaN),
      (w: World) => (w.cars[0].body.pos.y = NaN),
      (w: World) => (w.cars[0].body.pos.z = Infinity),
      (w: World) => (w.cars[0].body.vel.x = 1e6),
      (w: World) => (w.cars[0].body.q.w = NaN),
      (w: World) => (w.cars[0].hp = NaN),
    ]) {
      const w = new World({ arena: TEST_ARENA, players: [{ team: 0 }, { team: 1 }], seed: 3, tuning: defaultTuning() });
      for (let k = 0; k < 30; k++) w.step([IDLE, IDLE]);
      spoil(w);
      w.step([IDLE, IDLE]);
      ok(!w.cars[0].alive && w.cars[1].alive, "wrecked");
      ok(Number.isFinite(w.cars[0].body.pos.x + w.cars[0].body.pos.y + w.cars[0].body.pos.z), "somewhere");
      for (let k = 0; k < 60 * 4; k++) w.step([IDLE, IDLE]);
      ok(w.cars[0].alive && w.cars[0].hp > 0, "back");
    }
  });
  test("camera: a 32:9 view (2 players stacked) narrows its fov and keeps the horizontal angle", () => {
    const T = defaultTuning();
    const w = new World({ arena: TEST_ARENA, players: [{ team: 0, car: "vortex" }], seed: 3, tuning: T });
    const cam = new ChaseCam(T);
    cam.cam.aspect = 32 / 9;
    cam.update(w.cars[0], w.dt, false, w.arena.world, w.time);
    const h = (2 * Math.atan(Math.tan((cam.cam.fov * Math.PI) / 360) * cam.cam.aspect) * 180) / Math.PI;
    ok(cam.cam.fov < T.camera.fov - 10, `vertical fov ${cam.cam.fov.toFixed(1)}`);
    ok(h < 115, `horizontal fov ${h.toFixed(0)}`);
  });
}
