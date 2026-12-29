// Stadium bowl tests (src/view/stadium.ts): the bowl sits outside the arena wall and its floodlight towers match the
// baked ring in data/lights.json; the crowd stands up near a kill and the north end goes up for the hoop jump.
import * as THREE from "three";
import lights from "../data/lights.json" with { type: "json" };
import { BATTLE_ARENAS } from "../src/sim/arenas/battle.ts";
import { defaultTuning } from "../src/sim/tuning.ts";
import { IDLE, World } from "../src/sim/world.ts";
import { BOWL_R0, Crowd, stadiumFascia } from "../src/view/stadium.ts";

type T = (name: string, f: () => void) => void;
type Ok = (c: unknown, msg: string) => void;

export function stadiumTests(test: T, ok: Ok): void {
  test("stadium: the bowl and its LED ribbon are outside the play space, towers on the baked ring", () => {
    const def = BATTLE_ARENAS.stadium;
    ok(BOWL_R0 >= (def.boards?.r ?? 0) + 1, `bowl front ${BOWL_R0} m inside the sponsor band`);
    for (const f of stadiumFascia()) ok(Math.hypot(f.p[0], f.p[2]) > BOWL_R0, "a fascia board inside the bowl");
    // the baked floodlights (spots: unequal towers since the mood pass) all sit on a tower head: r 155, y 73, 30 + 60 k
    const spots = lights.stadium.spots as { p: number[] }[];
    ok(spots.length >= 6, "no baked floodlights");
    for (const s of spots) {
      const az = (Math.atan2(s.p[0], s.p[2]) * 180) / Math.PI;
      const off = (((az - 30) % 60) + 60) % 60;
      ok(
        Math.abs(Math.hypot(s.p[0], s.p[2]) - 155) < 0.05 && s.p[1] === 73 && Math.min(off, 60 - off) < 0.05,
        "lights.json floodlight off its tower: move the towers",
      );
    }
  });
  test("stadium: the line through the hoop, both ways: any run flies it and takes the repair", () => {
    for (const [z, yaw, v] of [
      [-78, 0, 0],
      [-78, 0, 30],
      [-12, 0, 8],
      [104, 180, 0],
      [104, 180, 25],
    ]) {
      const w = new World({
        arena: BATTLE_ARENAS.stadium,
        players: [{ team: 0 }],
        seed: 1,
        tuning: defaultTuning(),
      });
      for (const p of w.powers) p.readyAt = 0;
      const b = w.cars[0].body;
      const s = yaw ? -1 : 1;
      b.pos = { x: 0, y: z === -12 ? 6 : 1, z };
      b.q = yaw ? { x: 0, y: 1, z: 0, w: 0 } : { x: 0, y: 0, z: 0, w: 1 };
      b.vel = { x: 0, y: 0, z: s * v };
      let got = false;
      for (let i = 0; i < 60 * 7 && !got; i++) {
        w.step([{ ...IDLE, throttle: 1 }]);
        got = w.events.some((e) => e.type === "pickup" && e.kind === "repair");
      }
      ok(got, `from z ${z} at ${v} m/s the car misses the hoop's repair`);
    }
  });
  test("stadium: the crowd cheers a kill near it and the hoop jump", () => {
    const w = new World({
      arena: BATTLE_ARENAS.stadium,
      players: [{ team: 0 }, { team: 1 }],
      seed: 5,
      tuning: defaultTuning(),
    });
    const crowd = new Crowd([], new THREE.Color(0), 0.003);
    const step = (n: number) => {
      for (let i = 0; i < n; i++) {
        w.step([IDLE, IDLE]);
        crowd.update(w);
      }
    };
    step(5);
    const idle = crowd.level(Math.PI / 2);
    ok(idle < 0.3, `idle crowd at ${idle.toFixed(2)}`);
    // a kill on the east side: east stands up, west stays seated
    w.cars[1].body.pos = { x: 90, y: 1, z: 0 };
    crowd.handle(w, [{ type: "kill", victim: 1, killer: 0, weapon: "missile" }]);
    crowd.update(w);
    ok(crowd.level(Math.PI / 2) > 0.9, "east stands not up for the kill");
    ok(crowd.level(-Math.PI / 2) < 0.3, "west stands up for a kill across the bowl");
    // through the hoop (z 40, 12.5 m up) heading north
    const c = w.cars[0];
    c.body.pos = { x: 0, y: 12.5, z: 39 };
    crowd.update(w);
    c.body.pos = { x: 0, y: 12.5, z: 41 };
    crowd.update(w);
    ok(crowd.level(0) > 1, "north end not up for the hoop jump");
  });
}
