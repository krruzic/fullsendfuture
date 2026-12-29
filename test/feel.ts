// What the drivers feel (src/app/feel.ts, rumble.ts, rumbleOut.ts; no hardware): made-up pads that write down what they are
// told, a real World's events, and a view's held picture.
import type { HIDDeviceLike } from "@kindling/input/hid";
import { TEST_ARENA } from "../src/sim/arenas/test.ts";
import { defaultTuning } from "../src/sim/tuning.ts";
import { IDLE, World } from "../src/sim/world.ts";
import { ChaseCam, MOTION } from "../src/view/camera.ts";
import { Feel, type FinalKill } from "../src/app/feel.ts";
import { GcPads, PadTriggers, SwitchPads } from "../src/app/pads.ts";
import { Channel, Rumble } from "../src/app/rumble.ts";
import { Chop, coil, hd1 } from "../src/app/rumbleOut.ts";
import { cleanSave } from "../src/ui/setup.ts";

type Test = (name: string, f: () => void) => void;
type Ok = (c: unknown, msg: string) => void;
type Eq = <T>(a: T, b: T, msg: string) => void;

interface Sent {
  type: string;
  strongMagnitude: number;
  weakMagnitude: number;
  leftTrigger?: number;
  rightTrigger?: number;
}

function pad(index: number, effects: string[] | null) {
  const log: Sent[] = [];
  const actuator = effects && {
    effects,
    playEffect: (type: string, p: Omit<Sent, "type">) => (log.push({ type, ...p }), Promise.resolve("complete")),
    reset: () => (log.push({ type: "reset", strongMagnitude: 0, weakMagnitude: 0 }), Promise.resolve("complete")),
  };
  return {
    id: "pad",
    index,
    connected: true,
    mapping: "standard",
    axes: [],
    buttons: [],
    vibrationActuator: actuator,
    log,
  };
}

class Hid extends EventTarget {
  opened = true;
  vendorId = 0x057e;
  sent: [number, Uint8Array][] = [];
  constructor(public productId: number) {
    super();
  }
  open(): Promise<void> {
    return Promise.resolve();
  }
  sendReport(id: number, data: BufferSource): Promise<void> {
    this.sent.push([id, data as Uint8Array]);
    return Promise.resolve();
  }
  send(reportId: number, bytes: Uint8Array<ArrayBuffer>): void {
    this.dispatchEvent(Object.assign(new Event("inputreport"), { reportId, data: new DataView(bytes.buffer) }));
  }
}

function rig(pads: ReturnType<typeof pad>[] = []) {
  const t = { now: 1000 };
  const triggers = new PadTriggers();
  const gc = new GcPads(triggers, () => t.now / 1000);
  const pro = new SwitchPads(triggers, () => t.now / 1000);
  const buzzes: (number | number[])[] = [];
  const touch = { haptic: 1, buzz: (ms: number | number[]) => void buzzes.push(ms), hush: () => void buzzes.push(0) };
  const rumble = new Rumble({ gamepads: () => pads, gc, pro, touch, now: () => t.now });
  const run = (secs: number) => {
    for (let s = 0; s < secs - 1e-9; s += 1 / 60) {
      rumble.frame(1 / 60);
      t.now += 1000 / 60;
    }
  };
  return { t, gc, pro, rumble, run, buzzes };
}

function battle(rumble: Rumble, seats: string[]) {
  const T = defaultTuning();
  const w = new World({
    arena: TEST_ARENA,
    players: [0, 1, 2].map((i) => ({ team: i, car: "vortex" })),
    seed: 3,
    tuning: T,
    rules: { kills: 2 },
  });
  const host = {
    world: w,
    cams: w.cars.map(() => new ChaseCam(T)),
    viewCars: [0, 1],
    humans: 2,
    mode: "match",
    paused: false,
    clip: false,
    camera: null,
    menuUp: null,
    controls: { input: { seatMap: () => seats } },
    padOf: (c: number) => c,
  };
  const feel = new Feel(host, rumble);
  feel.reset();
  const step = (then?: () => void) => {
    feel.before();
    w.step([IDLE, IDLE, IDLE]);
    then?.();
    feel.step(w.events);
  };
  return { w, host, feel, step };
}

export function feelTests(test: Test, ok: Ok, eq: Eq): void {
  test("rumble: the important note plays, the others and the road step back", () => {
    const c = new Channel();
    c.bed = { low: 0.2, high: 0.3, rt: 0 };
    ok(c.mix(0).highL === 0.3, "the road by itself");
    c.play("gatling");
    c.play("wreck");
    const m = c.mix(0);
    eq(m.lowL, 1, "the wreck");
    c.voices = c.voices.filter((v) => v.id === "gatling");
    ok(c.mix(1).highL >= 0.44, "the gatling alone");
    ok(c.mix(0).highL === 0.3 && !c.voices.length, "and the road again");
    c.play("crash", 1, -1);
    const l = c.mix(0);
    ok(l.lowL > 0.9 && l.lowR < 0.25, "a crash on the left is in the left grip");
  });

  test("rumble: a gamepad gets dual-rumble, or the triggers' own, once a change and not every frame", () => {
    const a = pad(0, ["dual-rumble"]),
      b = pad(1, ["dual-rumble", "trigger-rumble"]),
      none = pad(2, null);
    const g = rig([a, b, none]);
    for (const h of ["pad-0", "pad-1", "pad-2", "keyboard-1"]) g.rumble.play(h, "rocket");
    g.run(0.5);
    eq(a.log[0].type, "dual-rumble", "two motors");
    ok(a.log[0].strongMagnitude > 0.8 && a.log[0].weakMagnitude > 0.4, "both of them");
    eq(b.log[0].type, "trigger-rumble", "the triggers too");
    ok(b.log[0].rightTrigger! > 0.8 && !b.log[0].leftTrigger, "the right one fires");
    eq(a.log.at(-1)!.type, "reset", "ends");
    eq(g.rumble.has("pad-2"), "", "no motor");
    a.log.length = 0;
    g.rumble.bed("pad-0", { low: 0, high: 0.25, rt: 0 });
    g.run(1);
    ok(a.log.length >= 8 && a.log.length <= 13, `a steady road is sent ${a.log.length} times a second`);
    g.rumble.stop();
    eq(a.log.at(-1)!.type, "reset", "stops dead");
    const n = a.log.length;
    g.run(0.2);
    eq(a.log.length, n, "and stays so");
    g.rumble.level = 1;
    g.rumble.play("pad-0", "wreck");
    g.run(0.02);
    ok(a.log.at(-1)!.strongMagnitude < 0.5, "LIGHT");
    g.rumble.level = 0;
    const m = a.log.length;
    g.rumble.play("pad-0", "wreck");
    g.run(0.1);
    eq(a.log.length, m, "OFF");
  });

  test("rumble: Switch 2 Pro, NSO GameCube, Switch Pro and the adapter get SDL's packets", () => {
    const g = rig();
    const pads = [new Hid(0x2069), new Hid(0x2073), new Hid(0x2009)];
    for (const d of pads) void g.pro.open(d as unknown as HIDDeviceLike);
    pads[0].send(0x09, new Uint8Array(63));
    pads[1].send(0x0a, new Uint8Array(63));
    pads[2].send(0x30, new Uint8Array(63));
    g.rumble.play("hid-pro-1", "crash", 1, -1);
    g.rumble.play("hid-pro-2", "crash");
    g.rumble.play("hid-pro-3", "crash");
    g.run(0.01);
    const [id, b] = pads[0].sent[0];
    eq(id, 0x02, "its report");
    eq(b.length, 63, "63 bytes after the id");
    ok(b[0] >> 4 === 5 && b[0] === b[16], "the count, both sides");
    ok(b[5] > b[21] * 3, "left heavier than right");
    eq(pads[1].sent[0][0], 0x03, "the GameCube pad's");
    ok(pads[1].sent[0][1][0] >> 4 === 5 && pads[1].sent[0][1][1] === 1, "on");
    eq(pads[2].sent[0][0], 0x01, "the first Switch's rumble is turned on first");
    eq([...pads[2].sent[0][1].slice(9, 11)].join(), "72,1", "by its command");
    g.rumble.stop();
    eq(coil(0, 0).join(), "135,1,32,17,0", "silence as SDL writes it");
    eq(coil(1, 1).join(), "135,21,39,81,113", "and all of it");
    eq(hd1(0, 0).join(), "0,1,64,64", "neutral");
    eq(hd1(1, 1).join(), "116,200,61,114", "full");
    eq(hd1(0, 0.5)[1], 0x88, "half");

    const d = new Hid(0x0337);
    (g.gc as unknown as { device: unknown }).device = d;
    const r = new Uint8Array(37);
    r[0] = 0x21;
    r[1] = 0x14;
    r[10] = 0x10;
    g.gc.decoder.feed(0x21, new DataView(r.buffer));
    eq(g.rumble.has("gc-port-1"), "a motor", "wired, second plug in");
    eq(g.rumble.has("gc-port-2"), "", "no power");
    g.rumble.play("gc-port-1", "wreck");
    g.run(0.01);
    eq(`${d.sent[0][0]}:${[...d.sent[0][1]].join()}`, "17:1,0,0,0", "port 1 on");
    g.rumble.stop();
    const c = new Chop();
    const on = Array.from({ length: 100 }, () => c.next(0.3)).filter(Boolean).length;
    ok(on >= 29 && on <= 31, `a motor that is on or off runs ${on} of 100 at 0.3`);
  });

  test("feel: a kill slows the blast in the killer's and the victim's view, never the drive; each pad feels its own", () => {
    const pads = [pad(0, ["dual-rumble"]), pad(1, ["dual-rumble"])];
    const g = rig(pads);
    const { w, feel, step, host } = battle(g.rumble, ["pad-0", "pad-1"]);
    feel.motion = 2;
    feel.variant = "e";
    let final: FinalKill | null | undefined;
    feel.onFinal = (k) => (final = k);
    for (let i = 0; i < 90; i++) step();
    g.rumble.stop();
    pads.forEach((p) => (p.log.length = 0));
    step(() => w.kill(w.cars[1], 0, "rocket"));
    g.run(0.03);
    ok(pads[1].log[0].strongMagnitude > 0.9, "the wreck");
    ok(pads[0].log[0].weakMagnitude > 0.9 && pads[0].log[0].strongMagnitude < 0.75, "the kill's tap");
    let most = [0, 0],
      slowest = 1,
      was = 0;
    for (let i = 0; i < 480; i++) {
      feel.frame(1 / 240);
      const b = [feel.behind(0), feel.behind(1)];
      ok(!b[0]?.view && !b[1]?.view, "the blast alone");
      most = most.map((m, c) => Math.max(m, b[c]?.lag ?? 0));
      const lag = b[1]?.lag ?? 0;
      slowest = Math.min(slowest, 1 - (lag - was) * 240);
      was = lag;
    }
    ok(most[0] > 0.1 && most[0] < 0.4 && most[1] > most[0], `behind by ${most.map((x) => x.toFixed(2)).join(", ")} s`);
    ok(slowest > 0.1, `it never stands still (${slowest.toFixed(2)} of its speed)`);
    ok(!feel.slowing, "and it is all of now again");
    host.paused = true;
    feel.frame(1 / 60);
    const n = pads[1].log.length;
    eq(pads[1].log.at(-1)!.type, "reset", "a pause stops it dead");
    g.run(0.2);
    eq(pads[1].log.length, n, "nothing under the menu");
    host.paused = false;
    for (let i = 0; i < 60; i++) feel.frame(1 / 60);
    step(() => w.kill(w.cars[2], 0, "rocket"));
    ok(!feel.finalPending, "not yet won");
    step();
    ok(w.over, "won");
    ok(feel.finalPending && final === undefined, "the broadcast waits for the slow motion");
    for (let i = 0; i < 60; i++) feel.frame(1 / 60);
    eq(final?.victim, w.over ? 2 : -1, "then it is told who");
    feel.motion = 0;
    eq(MOTION.scale, 0, "CAMERA SHAKE off");
    feel.reset();
    step(() => w.kill(w.cars[1], 0, "rocket"));
    ok(!feel.slowing, "off: nothing is slowed");
    feel.motion = 2;
  });

  test("feel: a kick goes out along the force and is still in a third of a second; off means none", () => {
    const T = defaultTuning();
    const w = new World({ arena: TEST_ARENA, players: [{ team: 0, car: "vortex" }], seed: 3, tuning: T });
    for (let i = 0; i < 90; i++) w.step([IDLE]);
    const cam = new ChaseCam(T);
    const go = () => cam.update(w.cars[0], 1 / 60, false, w.arena.world, w.time);
    for (let i = 0; i < 120; i++) go();
    const x = cam.cam.position.x;
    const swing = () => {
      let most = 0;
      cam.kick(1, 0, 0, 0.3);
      for (let i = 0; i < 20; i++) {
        go();
        most = Math.max(most, cam.cam.position.x - x);
      }
      return most;
    };
    const m = swing();
    ok(m > 0.2 && m < 0.36, `out ${m.toFixed(2)} m`);
    ok(Math.abs(cam.cam.position.x - x) < 0.02, "and back");
    MOTION.scale = 0;
    ok(swing() < 0.02, "off");
    MOTION.scale = 1;
  });

  test("feel: the two options are kept, and a save without them gets full and the system's word", () => {
    const S = (s: object) => cleanSave({ settings: s as never }).settings;
    eq(S({}).rumble, 2, "rumble full");
    eq(S({}).shake, -1, "camera shake: never touched");
    eq(S({ rumble: 0, shake: 1 }).rumble, 0, "off kept");
    eq(S({ rumble: 0, shake: 1 }).shake, 1, "low kept");
    eq(S({ rumble: 7, shake: "x" }).rumble, 2, "nonsense");
  });
}
