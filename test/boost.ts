// The boost (src/sim/dash.ts, the BOOST rule), what sees a homing shot coming (src/sim/incoming.ts) and the pads' button
// for wings and slide together (src/app/touchMap.ts Context).
import { beatAt, glowAt } from "../src/app/warning.ts";
import { drivingOnly } from "../src/app/pads.ts";
import { PAD_BINDINGS } from "../src/app/padBindings.ts";
import type { ArenaDef } from "../src/sim/arena.ts";
import { Bot } from "../src/sim/bot.ts";
import { newCarBody } from "../src/sim/car.ts";
import { dashKick, dashWait } from "../src/sim/dash.ts";
import { incoming } from "../src/sim/incoming.ts";
import { qYaw, v3 } from "../src/sim/math.ts";
import { mergeCommands, packCommand, unpackCommand, worldHash } from "../src/sim/netcode.ts";
import { defaultTuning, type WeaponKind } from "../src/sim/tuning.ts";
import { parseRules, PRESETS, presetRules } from "../src/sim/rules.ts";
import { BOT_SKILL, botSetup, cleanSave, defaultSave, matchParams, type Save } from "../src/ui/setup.ts";
import { TEST_ARENA } from "../src/sim/arenas/test.ts";
import { IDLE, World, type Command } from "../src/sim/world.ts";

type Test = (name: string, f: () => void) => void;
type Ok = (c: unknown, msg: string) => void;
type Eq = <T>(a: T, b: T, msg: string) => void;

const OPEN: ArenaDef = {
  name: "open",
  size: 900,
  prims: [{ t: "box", p: [0, -1, 0], s: [900, 2, 900] }],
  spawns: [
    { p: [0, 1.2, 0], yaw: 0 },
    { p: [200, 1.2, 0], yaw: 0 },
  ],
  weapons: [],
  powerSpots: [],
  powers: [],
};

function make(boost = true, weapon?: WeaponKind, cars?: string[]): World {
  const T = defaultTuning();
  T.rules.spawnShield = 0;
  return new World({
    arena: OPEN,
    players: [0, 1].map((i) => ({ team: i, car: cars?.[i] })),
    seed: 5,
    tuning: T,
    startWeapon: weapon,
    spawnAt: [0, 1],
    rules: { boost },
  });
}
/** Car 0 at height y, heading +z, moving at vx, vz. */
function put(w: World, y: number, vx = 0, vz = 0): void {
  w.cars[0].body = newCarBody(w.cars[0].T, v3(0, y, 0), qYaw(0));
  w.cars[0].body.vel = v3(vx, 0, vz);
}
const step = (w: World, c: Partial<Command> = {}, other: Partial<Command> = {}) =>
  w.step([
    { ...IDLE, ...c },
    { ...IDLE, ...other },
  ]);
const run = (w: World, n: number, c: Partial<Command> = {}) => {
  for (let k = 0; k < n; k++) step(w, c);
};

/** A shot fired at car 1 from its side: it boosts ahead `at` s before the hit (0: never). Was it hit, and did the shot turn
 * after it again once it had gone past? */
function shotAt(weapon: WeaponKind, at: number, vz = 0): { hit: boolean; again: boolean } {
  const w = make(true, weapon);
  const D = weapon === "missile" ? 75 : 42;
  put(w, 0.95);
  w.cars[1].body = newCarBody(w.cars[1].T, v3(0, 0.95, D), qYaw(-Math.PI / 2));
  w.cars[1].body.vel = v3(-vz, 0, 0);
  let pressed = false,
    past = false,
    near = 99,
    again = false;
  for (let k = 0; k < 260; k++) {
    const s = incoming(w, 1);
    again ||= past && !!s;
    const go: boolean = at > 0 && !pressed && !!s && s.secs < at;
    pressed ||= go;
    step(w, { fire: k === 1 }, { boost: go });
    const shot = w.shots[0];
    if (shot) {
      const d = Math.hypot(shot.pos.x - w.cars[1].body.pos.x, shot.pos.z - w.cars[1].body.pos.z);
      past ||= near < 12 && d > near + 1.5;
      near = Math.min(near, d);
    }
    if (w.events.some((e) => e.type === "hit" && e.car === 1)) return { hit: true, again };
  }
  return { hit: false, again };
}

export function boostTests(test: Test, ok: Ok, eq: Eq): void {
  test("boost: on unless switched off; off, no car has one and the button changes nothing", () => {
    ok(
      new World({ arena: OPEN, players: [{ team: 0 }], seed: 1, tuning: defaultTuning() }).cars[0].dash,
      "on by default",
    );
    ok(
      PRESETS.every((p) => presetRules(p.id).boost),
      "under every preset",
    );
    ok(parseRules(new URLSearchParams("boost")).rules.boost, "?boost");
    ok(!parseRules(new URLSearchParams("boost=0")).rules.boost, "?boost=0");
    const w = make(false),
      q = make(false);
    for (let k = 0; k < 90; k++) {
      step(w, { throttle: 1, boost: k % 20 === 0 });
      step(q, { throttle: 1 });
    }
    ok(
      w.cars.every((c) => c.dash === null),
      "no charge",
    );
    eq(worldHash(w), worldHash(q), "the same battle");
  });

  test("boost: saved rules from before have it on; switched off it stays off", () => {
    const old = JSON.parse(JSON.stringify(defaultSave()));
    const boost = (s: Save) => parseRules(matchParams([botSetup(0, 1)], s.rules, s.cheats)).rules.boost;
    ok(boost(cleanSave(old)), "saved before there was one");
    for (const was of ["a", "b", "c", "off"]) {
      old.rules.mutators = { boost: was };
      ok(boost(cleanSave(old)), `saved with ${was}`);
    }
    old.rules.mutators = { boost: false };
    ok(!boost(cleanSave(old)), "switched off");
  });

  test("boost: one charge, back after its wait and no sooner; heavy cars sooner, light ones harder", () => {
    const w = make();
    put(w, 0.95);
    run(w, 30);
    const T = w.cars[0].T;
    let n = 0,
      at = 0,
      again = 0;
    for (let k = 0; k < 60 * 30 && n < 2; k++) {
      step(w, { boost: true });
      if (!w.events.some((e) => e.type === "dash" && e.car === 0)) continue;
      if (n++) again = w.time - at;
      else at = w.time;
    }
    // (the wait starts as the push ends)
    ok(Math.abs(again - dashWait(T) - T.dash.time) < 0.05, `back after ${again.toFixed(2)} s`);
    const [light, heavy] = make(true, undefined, ["apex", "stomper"]).cars.map((c) => c.T);
    ok(dashWait(light) > dashWait(heavy) + 4, "the heavy one waits less");
    ok(dashKick(light, false) > dashKick(heavy, false) * 1.1, "the light one goes harder");
  });

  test("boost: full at the start and full again with every respawn, in Last Car Standing too", () => {
    for (const mode of ["frag", "stock", "gungame"] as const) {
      const w = new World({
        arena: OPEN,
        players: [{ team: 0 }, { team: 1 }],
        seed: 5,
        tuning: defaultTuning(),
        rules: { mode, lives: 3 },
      });
      const d = w.cars[0].dash!;
      eq(d.charge, 1, `${mode}: at the start`);
      run(w, 40);
      step(w, { boost: true });
      run(w, 5);
      ok(d.charge < 0.1, `${mode}: spent`);
      w.kill(w.cars[0], 1, "pea");
      let k = 0;
      while (!w.cars[0].alive && k++ < 900) step(w, { boost: true });
      ok(w.cars[0].alive && d.charge === 1 && d.t === 0, `${mode}: back with a full one, not going off by itself`);
    }
  });

  test("boost: from rest and rolling backward it goes ahead at once; at top speed it adds little and it wears off", () => {
    const from = (vz: number, throttle = 0) => {
      const w = make();
      put(w, 0.95);
      run(w, 30);
      put(w, 0.95, 0, vz);
      step(w, { boost: true, throttle });
      run(w, 20, { throttle });
      return w.cars[0].body.vel.z;
    };
    ok(from(0) > 12, `${from(0).toFixed(1)} m/s a third of a second after rest`);
    ok(from(-20) > 8, `from 20 m/s backward: ${from(-20).toFixed(1)}`);
    const top = from(66, 1);
    ok(top > 67 && top < 78, `from 66 to ${top.toFixed(1)}`);
  });

  test("boost: in the air the stick bends the flight there and then", () => {
    for (const side of [-1, 1]) {
      const w = make();
      put(w, 30, 0, 40);
      step(w, { boost: true, steer: side });
      run(w, 24, { steer: side });
      const v = w.cars[0].body.vel;
      // (+x is the car's left)
      const deg = (Math.atan2(-v.x * side, v.z) * 180) / Math.PI;
      ok(deg > 20 && deg < 50, `${side}: the flight turned ${deg.toFixed(0)} deg`);
      ok(w.cars[0].dash!.air, "in the air");
    }
  });

  test("boost: a press just before it is charged, or on a boost ramp, waits for its moment", () => {
    const w = make();
    put(w, 0.95);
    run(w, 30);
    const d = w.cars[0].dash!;
    d.charge = 1 - 0.1 / dashWait(w.cars[0].T);
    step(w, { boost: true });
    ok(d.t === 0, "not yet");
    run(w, 10);
    ok(d.t > 0, "a moment later");
    d.t = d.after = 0;
    d.charge = 1;
    w.cars[0].body.launchT = 0.1;
    step(w, { boost: true });
    ok(d.t === 0 && d.charge === 1, "a ramp's throw is left alone");
  });

  test("boost: a shot from the side is slipped close to the hit; early it finds the car again, late is too late", () => {
    for (const weapon of ["rocket", "missile"] as const) {
      ok(shotAt(weapon, 0).hit, `${weapon}: hit when it sits there`);
      for (const at of [0.35, 0.45, 0.55]) ok(!shotAt(weapon, at).hit, `${weapon}: ${at} s before: away`);
      for (const at of [0.8, 0.9, 1]) ok(shotAt(weapon, at).hit, `${weapon}: ${at} s before: it turned back in`);
      for (const at of [0.1, 0.2]) ok(shotAt(weapon, at).hit, `${weapon}: ${at} s before: too late`);
    }
    // (a missile that went past is not dead: it comes round after the car)
    ok(
      [0.4, 0.5, 0.6, 0.65].some((at) => shotAt("missile", at, 8).again || shotAt("missile", at, 15).again),
      "a slipped missile tracks the car again",
    );
  });

  test("boost: the button goes through the command codec; without it a command is what it always was", () => {
    const c: Command = { ...IDLE, steer: 1, throttle: 1, brake: 1, pitch: 1, shiftDown: true, wings: true };
    const n = packCommand({ ...c, boost: true });
    ok(Number.isSafeInteger(n) && n < 2 ** 49, "fits");
    const u = unpackCommand(n);
    ok(u.boost && u.steer === 1 && u.pitch === 1 && u.shiftDown && u.wings && !u.fire, "round trip");
    ok(packCommand(c) < 2 ** 48 && !unpackCommand(packCommand(c)).boost, "without");
    ok(mergeCommands([{ ...IDLE, boost: true }, { ...IDLE }], IDLE).boost, "a press in any merged input");
    ok(!mergeCommands([], { ...IDLE, boost: true }).boost, "not held over");
  });

  test("boost: CPU battles with it are deterministic, and the drivers use it", () => {
    for (const skill of BOT_SKILL.map((b) => b.skill)) {
      const go = () => {
        const w = new World({
          arena: TEST_ARENA,
          players: [0, 1, 2, 3].map((i) => ({ team: i })),
          seed: 9,
          tuning: defaultTuning(),
          rules: { spawnWeapon: "missile" },
        });
        const bots = w.cars.map((c) => new Bot(c.id, w, 4, skill));
        let n = 0;
        for (let k = 0; k < 60 * 40; k++) {
          w.step(bots.map((b) => unpackCommand(packCommand(b.command(w)))));
          n += w.events.filter((e) => e.type === "dash").length;
        }
        return [worldHash(w), n];
      };
      const [h, n] = go();
      eq(go()[0], h, `skill ${skill}: the same twice`);
      ok(n > 0, `skill ${skill}: used ${n} times`);
    }
  });

  test("warning: only a homing shot on its way to the car counts, and looking changes nothing", () => {
    const w = make(false, "missile");
    put(w, 0.95);
    w.cars[1].body = newCarBody(w.cars[1].T, v3(0, 0.95, 70), qYaw(0));
    run(w, 5);
    eq(incoming(w, 1), null, "nothing yet");
    step(w, { fire: true });
    const h = worldHash(w);
    const s = incoming(w, 1)!;
    ok(s && s.z < -0.99 && s.secs > 0.8 && s.secs < 2, `from behind, ${s?.secs.toFixed(2)} s away`);
    eq(incoming(w, 0), null, "not the one who fired");
    eq(worldHash(w), h, "the World is as it was");
    let last = s.secs;
    for (let k = 0; k < 40; k++) {
      step(w);
      const t = incoming(w, 1);
      if (t) ok(t.secs < last + 0.05, "nearer all the time");
      last = t?.secs ?? last;
    }
    w.cars[1].invisUntil = w.time + 5;
    eq(incoming(w, 1), null, "it can't see an invisible car");
    ok(glowAt(0.2) > glowAt(1) && glowAt(1) > glowAt(1.7), "stronger as it closes");
    ok(beatAt(0) <= 3 && beatAt(0.2) > beatAt(1.5), "faster, never over three a second");
  });

  test("pads: A boosts, B slides and opens the wings; saved remaps with two buttons are brought along", () => {
    const D = PAD_BINDINGS.default;
    eq(String(D.boost), "south", "boost");
    eq(String(D.stunt), "east", "slide / wings");
    const saved = drivingOnly({
      pad: { wings: ["b4"], slide: ["b1"], fire: ["b2"], ok: ["b0"] },
      "keyboard-1": { wings: ["Space"], slide: ["KeyX"] },
    });
    eq(
      JSON.stringify(saved.pad),
      JSON.stringify({ wings: [], slide: [], fire: ["b2"], boost: ["b4"], stunt: ["b1"] }),
      "a pad",
    );
    eq(saved["keyboard-1"].wings[0], "Space", "a keyboard keeps both");
  });
}
