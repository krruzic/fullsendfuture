// Touch play (src/app/touchMap.ts; no DOM): the on-screen layout on real phone sizes and the touch -> Command rules,
// driven through the touch pad (src/app/touchStick.ts) and InputManager the way the game wires them (src/app/controls.ts).
import { InputManager } from "@kindling/input";
import { ACTIONS, type Action } from "../src/app/actions.ts";
import { PAD_BINDINGS } from "../src/app/padBindings.ts";
import { StickPad } from "../src/app/touchStick.ts";
import {
  AIR_AFTER,
  SLIDE_TO_WINGS,
  STICK_TOP,
  TOP_BAND,
  TOUCH_BUTTON,
  TOUCH_DEFAULTS,
  TOUCH_KEYS,
  TouchDrive,
  steerCurve,
  touchPlan,
  type CarAir,
  type TouchKey,
  type TouchOpts,
} from "../src/app/touchMap.ts";
import type { ArenaDef } from "../src/sim/arena.ts";
import { fwdOf } from "../src/sim/car.ts";
import { len } from "../src/sim/math.ts";
import { defaultTuning } from "../src/sim/tuning.ts";
import { IDLE, World, type Command } from "../src/sim/world.ts";
import { packCommand, unpackCommand } from "../src/sim/netcode.ts";

type Test = (name: string, f: () => void) => void;
type Ok = (c: unknown, msg: string) => void;
type Eq = <T>(a: T, b: T, msg: string) => void;

const PHONES: [string, number, number, [number, number, number, number]][] = [
  ["iPhone 14", 844, 390, [47, 0, 47, 21]],
  ["Pixel 7", 915, 412, [0, 0, 0, 0]],
  ["iPhone SE", 667, 375, [0, 0, 0, 0]],
  ["small Android", 640, 360, [0, 0, 0, 0]],
  ["iPhone 15 Pro Max", 932, 430, [59, 0, 59, 21]],
  ["iPad", 1180, 820, [0, 24, 0, 20]],
];

/** The game's wiring: a TouchPad as a provider of the InputManager, its seat's state mapped to a Command. */
function rig(o: Partial<TouchOpts> = {}, manual = true, w = 844, h = 390) {
  let now = 0;
  const pad = new StickPad({ clock: () => now, buttons: TOUCH_KEYS.map((k) => TOUCH_BUTTON[k]) });
  const opts = { ...TOUCH_DEFAULTS, ...o };
  pad.drive = !opts.classic;
  const plan = touchPlan(w, h, { l: 0, t: 0, r: 0, b: 0 }, opts, manual);
  pad.setLayout({
    stick: { ...plan.stick, mode: "floating", deadzone: 0.1 },
    buttons: plan.buttons.map((b) => ({ id: TOUCH_BUTTON[b.key], x: b.x, y: b.y, r: b.r * 1.12 })),
  });
  const input = new InputManager<Action>({
    actions: ACTIONS,
    seats: 4,
    bindings: PAD_BINDINGS,
    keyboards: [],
    providers: [pad],
    joinActions: ["ok", "pause", "gas"],
    gamepads: () => [],
  });
  const drive = new TouchDrive();
  const at = (k: TouchKey) => plan.buttons.find((b) => b.key === k)!;
  const latch = { drop: false, up: false, down: false };
  /** One frame and one tick: poll, then the seat's Command exactly as Controls.command builds it. */
  const car: CarAir = { airTime: 0, groundTime: 1, bodyContact: false };
  const tick = (body: CarAir = car): Command => {
    now += 1 / 60;
    input.poll(now);
    if (input.seatOf("touch-1") < 0 && input.deviceList().length) input.join("touch-1");
    const p = input.players[0];
    if (!p.connected) return IDLE;
    if (p.pressed.drop) latch.drop = true;
    if (p.pressed.shiftUp) latch.up = true;
    if (p.pressed.shiftDown) latch.down = true;
    const cmd: Command = {
      steer: Math.max(-1, Math.min(1, p.stickX)),
      throttle: p.held.gas ? 1 : 0,
      brake: p.held.brake ? 1 : 0,
      pitch: Math.max(-1, Math.min(1, -p.stickY)),
      handbrake: p.held.slide,
      wings: p.held.wings,
      fire: p.held.fire,
      drop: latch.drop,
      shiftUp: latch.up,
      shiftDown: latch.down,
    };
    latch.drop = latch.up = latch.down = false;
    return drive.apply(cmd, p.held, opts, !!cmd.shiftUp || !!cmd.shiftDown, body);
  };
  const down = (id: number, k: TouchKey) => pad.down(id, at(k).x, at(k).y);
  /** A thumb sliding from where it is to a button's centre, in steps (as touchmove events come). */
  const slide = (id: number, from: TouchKey, to: TouchKey, steps = 6): Command[] => {
    const a = at(from),
      b = at(to);
    const out: Command[] = [];
    for (let k = 1; k <= steps; k++) {
      pad.move(id, a.x + ((b.x - a.x) * k) / steps, a.y + ((b.y - a.y) * k) / steps);
      out.push(tick());
    }
    return out;
  };
  /** A tap away from the controls seats the touchscreen (the game: any tap in the menus). */
  const join = () => {
    pad.down(99, 2, 2);
    pad.up(99);
    tick();
    tick();
  };
  /** The stick thumb: down in the middle of the zone, then at x right / f forward (shares of the travel). */
  const z = plan.stick.zone;
  const C = { x: z.x + z.w / 2, y: z.y + z.h / 2 };
  const stick = (x: number, f: number) => pad.move(1, C.x + x * plan.stick.radius, C.y - f * plan.stick.radius);
  const thumb = () => pad.down(1, C.x, C.y);
  /** Ticks in the air (or on the ground), the car's clocks as the sim keeps them. */
  const fly = (secs: number) => {
    let c = IDLE;
    for (let k = 0; k < Math.round(secs * 60); k++) {
      car.airTime += 1 / 60;
      car.groundTime = 0;
      c = tick();
    }
    return c;
  };
  const roll = (secs: number) => {
    let c = IDLE;
    for (let k = 0; k < Math.round(secs * 60); k++) {
      car.airTime = 0;
      car.groundTime += 1 / 60;
      c = tick();
    }
    return c;
  };
  return { pad, input, plan, tick, down, slide, at, opts, join, stick, thumb, fly, roll, drive };
}

export function touchTests(test: Test, ok: Ok, eq: Eq): void {
  test("touch layout: every button on screen, inside the safe area, clear of the others and of the HUD's top band", () => {
    for (const [name, w, h, s] of PHONES)
      for (const lefty of [false, true])
        for (const size of [0.8, 1, 1.3])
          for (const [classic, manual, boost] of [0, 1, 2, 3, 4, 5, 6, 7].map((n) => [
            !!(n & 4),
            !!(n & 2),
            !!(n & 1),
          ])) {
            const safe = { l: s[0], t: s[1], r: s[2], b: s[3] };
            const p = touchPlan(w, h, safe, { ...TOUCH_DEFAULTS, classic, lefty, size }, manual, boost);
            const tag = `${name} ${classic ? "CLASSIC " : ""}${lefty ? "lefty " : ""}x${size}${manual ? " manual" : ""}${boost ? " boost" : ""}`;
            eq(
              p.buttons.length,
              (classic ? 8 : 5) + (manual ? 2 : 0) + (boost ? 1 : 0),
              `${tag}: the shift pair only with a manual box`,
            );
            for (const b of p.buttons) {
              ok(
                b.x - b.r >= safe.l - 0.01 && b.x + b.r <= w - safe.r + 0.01 && b.y + b.r <= h - safe.b + 0.01,
                `${tag}: ${b.key} inside the safe area`,
              );
              ok(b.y - b.r >= safe.t - 0.01, `${tag}: ${b.key} below the top inset`);
              if (b.key !== "pause")
                ok(b.y - b.r >= safe.t + h * TOP_BAND - 0.01, `${tag}: ${b.key} under the HUD's top band`);
              // thumbs: the main buttons at least 9 mm across on a phone, the small ones 6.5 mm
              const mm = (b.r * 2) / (Math.min(w, h) < 520 ? 5.5 : 4.8);
              if (size >= 1 && h >= 375) ok(mm >= (b.small ? 6.5 : 10.5), `${tag}: ${b.key} is ${mm.toFixed(1)} mm`);
              for (const c of p.buttons)
                if (c !== b)
                  ok(Math.hypot(b.x - c.x, b.y - c.y) >= b.r + c.r, `${tag}: ${b.key} and ${c.key} don't overlap`);
              const z = p.stick.zone;
              const nx = Math.max(z.x, Math.min(b.x, z.x + z.w)),
                ny = Math.max(z.y, Math.min(b.y, z.y + z.h));
              ok(Math.hypot(b.x - nx, b.y - ny) >= b.r, `${tag}: ${b.key} is out of the stick's zone`);
            }
            const gas = p.buttons.find((b) => b.key === (classic ? "gas" : "fire"))!;
            ok(
              p.buttons.every((b) => b.r <= gas.r),
              `${tag}: the corner button is the biggest`,
            );
            eq(gas.x > w / 2, !lefty, `${tag}: it is on the ${lefty ? "left" : "right"}`);
            eq(p.stick.zone.x + p.stick.zone.w / 2 < w / 2, !lefty, `${tag}: the stick on the other side`);
            ok(
              p.stick.zone.y >= safe.t + h * STICK_TOP - 1,
              `${tag}: the stick's zone starts under the plate and gauge`,
            );
            ok(p.stick.zone.w >= 0.3 * w, `${tag}: a wide zone to land the thumb in`);
          }
  });

  test("touch STICK: forward is gas, back is brake, sideways steers; full gas and full lock together", () => {
    const r = rig();
    r.join();
    r.thumb();
    let c = r.tick();
    ok(c.throttle === 0 && c.brake === 0 && c.steer === 0, "the thumb lands: nothing (coasting)");
    r.stick(0, 0.36);
    c = r.tick();
    ok(c.throttle > 0.4 && c.throttle < 0.6 && c.brake === 0, `part way forward: part gas (${c.throttle.toFixed(2)})`);
    r.stick(0, 0.7);
    eq(r.tick().throttle, 1, "well forward: full gas");
    r.stick(0.9, 0.62);
    c = r.tick();
    ok(c.throttle === 1 && c.steer === 1, "forward and right: full gas and full lock");
    r.stick(-0.9, 0.62);
    c = r.tick();
    ok(c.throttle === 1 && c.steer === -1, "... and left");
    r.stick(0.95, -0.1);
    eq(r.tick().throttle, 1, "the thumb swings down to the side: the gas stays on");
    r.stick(0, 0);
    c = r.tick();
    ok(c.throttle === 0 && c.brake === 0, "back to the middle: coasting");
    r.stick(0.95, 0);
    c = r.tick();
    ok(c.throttle === 0 && c.steer === 1, "straight to the side from there: no gas by itself");
    r.stick(0.3, -0.8);
    c = r.tick();
    ok(c.brake === 1 && c.throttle === 0, "pulled back: braking");
    ok(
      Math.abs(c.steer) < 0.3,
      `... a little crooked still brakes straight and reverses (steer ${c.steer.toFixed(2)})`,
    );
    r.stick(0.9, -0.85);
    c = r.tick();
    ok(c.brake > 0.8 && c.steer > 0.95, `back and to the side: brake and lock (${c.brake.toFixed(2)})`);
    r.pad.up(1);
    c = r.tick();
    ok(c.throttle === 0 && c.brake === 0 && c.steer === 0, "thumb off: coasting");
  });

  test("touch STICK: the origin stays where the thumb landed; an edge shortens the travel", () => {
    const r = rig();
    r.join();
    r.thumb();
    r.stick(0, 1.35);
    r.tick();
    r.stick(0, 0);
    let c = r.tick();
    ok(c.brake === 0 && c.throttle === 0, "pushed too far and back to where it landed: no brake");
    r.stick(1.6, 0.3);
    r.stick(0.4, 0.3);
    c = r.tick();
    eq(c.steer, 0, "far past the side it follows: straight again without coming all the way back");
    r.pad.up(1);
    const z = r.plan.stick.zone;
    r.pad.down(1, z.x + z.w / 2, z.y + z.h - 4);
    c = r.tick();
    ok(c.brake === 0 && c.throttle === 0, "landed at the bottom edge: nothing yet");
    r.pad.move(1, z.x + z.w / 2, z.y + z.h - 4 + r.plan.stick.radius * 0.4);
    ok(r.tick().brake === 1, "... and half the travel is the whole brake");
  });

  test("touch STICK: AUTO-GAS drives by itself, pulling back brakes", () => {
    const r = rig({ autoGas: true });
    r.join();
    eq(r.tick().throttle, 1, "nothing touched: full gas");
    r.thumb();
    r.stick(1, -0.3);
    ok(r.tick().throttle === 1, "steering with a dip: still full gas");
    r.stick(0, -0.8);
    const c = r.tick();
    ok(c.throttle === 0 && c.brake === 1, "pulled back: the brake");
    r.pad.up(1);
    eq(r.tick().throttle, 1, "let go: gas again");
  });

  test("touch STICK: one button slides on the ground and opens the wings in the air", () => {
    const r = rig();
    r.join();
    r.thumb();
    const shows = () => r.drive.context.shows;
    r.down(2, "slide");
    let c = r.roll(0.5);
    ok(c.handbrake && !c.wings && shows() === "slide", "on the ground: the slide");
    c = r.fly(AIR_AFTER + 0.05);
    ok(c.handbrake && !c.wings && shows() === "slide", "a hop in mid-slide: still the slide");
    c = r.roll(0.2);
    ok(c.handbrake, "... and after it");
    c = r.fly(SLIDE_TO_WINGS + 0.05);
    ok(c.wings && !c.handbrake && shows() === "wings", "held into a real flight: the wings open");
    c = r.roll(0.5);
    ok(!c.wings && !c.handbrake && shows() === "slide", "held into the landing: no handbrake");
    c = r.fly(0.1);
    ok(!c.wings, "a bounce doesn't open them");
    c = r.roll(0.1);
    r.pad.up(2);
    r.tick();
    r.down(2, "slide");
    ok(r.roll(0.05).handbrake, "pressed again: the slide");
    r.pad.up(2);
    r.roll(0.1);
    r.down(2, "slide");
    r.roll(0.05);
    c = r.fly(AIR_AFTER + 0.03);
    ok(c.wings, "pressed just before the lip: the wings, as soon as it flies");
    r.pad.up(2);
    r.roll(0.3);
    ok(shows() === "slide", "the label on the ground");
    r.fly(0.1);
    ok(shows() === "slide", "... over a bump");
    r.fly(0.2);
    ok(shows() === "wings", "... in the air");
    r.down(2, "slide");
    ok(r.tick().wings, "pressed in the air: the wings at once");
    const seq = r.slide(2, "slide", "fire");
    ok(seq.every((x) => x.wings) && seq[seq.length - 1].fire, "slid across onto FIRE: firing with the wings open");
    c = r.roll(0.1);
    ok(!c.wings && !c.handbrake && c.fire, "... until it lands");
  });

  test("touch STICK: the gas held off a ramp isn't a dive, the pull in the air isn't a brake on landing", () => {
    const r = rig();
    r.join();
    r.thumb();
    r.stick(0, 0.9);
    r.roll(0.3);
    r.fly(0.3);
    r.down(2, "slide");
    let c = r.fly(0.2);
    ok(c.wings && c.pitch === 0 && c.throttle === 1, "still pushing from the ground: level");
    r.stick(0, 0);
    r.tick();
    r.stick(0, 0.9);
    ok(r.fly(0.05).pitch > 0.7, "eased and pushed again: nose down");
    r.stick(0, -0.9);
    c = r.fly(0.1);
    ok(c.pitch < -0.7 && c.brake === 0, "pulled back: nose up, no brake");
    c = r.roll(0.2);
    ok(c.brake === 0 && c.pitch === 0, "just landed, still pulling: not the brake");
    ok(r.roll(0.3).brake === 1, "... it is if it's held");
    r.fly(0.1);
    ok(r.tick().brake === 1, "a bump while braking changes nothing");
  });

  test("touch STICK in the sim: drives off, 180s on the brakes, reverses with a crooked pull", () => {
    const flat: ArenaDef = {
      name: "flat",
      size: 4000,
      prims: [{ t: "box", p: [0, -1, 0], s: [4000, 2, 4000] }],
      spawns: [{ p: [0, 1.2, -1800], yaw: 0 }],
      weapons: [],
      powerSpots: [[0, -100, 0]],
      powers: [],
    };
    const w = new World({ arena: flat, players: [{ team: 0 }], seed: 1, tuning: defaultTuning() });
    const b = () => w.cars[0].body;
    const r = rig();
    r.join();
    const run = (secs: number, until = () => false) => {
      let t = 0;
      for (; t < secs && !until(); t += 1 / 60) w.step([r.tick(b())]);
      return t;
    };
    run(1);
    r.thumb();
    r.stick(0.05, 0.8);
    run(4);
    ok(len(b().vel) > 20, `pushed forward: ${len(b().vel).toFixed(0)} m/s after 4 s`);
    r.stick(0.95, -0.85);
    const t = run(4, () => fwdOf(b().q).z < -0.98);
    ok(t < 2.5, `back and to the side: turned round in ${t.toFixed(1)} s`);
    r.stick(0.25, -0.85);
    run(4);
    ok(b().reversing, "pulled back, a little crooked: reversing");
    r.stick(0.95, 0.7);
    run(0.3);
    ok(!b().reversing, "forward: gas again");
  });

  test("touch STICK: what a phone sends online is an ordinary command", () => {
    const r = rig();
    r.join();
    r.thumb();
    r.stick(0.5, 0.33);
    const c = r.tick();
    const back = unpackCommand(packCommand(c));
    ok(Math.abs(back.steer - c.steer) < 0.001 && Math.abs(back.throttle - c.throttle) < 0.001, "analog gas and steer");
    eq(packCommand(back), packCommand(c), "stable");
  });

  test("touch CLASSIC: the stick steers (analog, softened round the centre) while GAS and FIRE are held", () => {
    const r = rig({ classic: true });
    eq(r.tick().throttle, 0, "nothing touched: no device, idle");
    r.join();
    const z = r.plan.stick.zone;
    const sx = z.x + z.w / 2,
      sy = z.y + z.h / 2;
    r.pad.down(1, sx, sy);
    let c = r.tick();
    eq(c.steer, 0, "the thumb lands: centred where it landed (floating)");
    r.pad.move(1, sx + r.plan.stick.radius, sy);
    r.down(2, "gas");
    r.down(3, "fire");
    c = r.tick();
    eq(c.steer, 1, "full tilt right: full lock");
    eq(c.throttle, 1, "GAS with another finger");
    ok(c.fire, "FIRE with a third");
    eq(c.brake, 0, "no brake");
    r.pad.move(1, sx + r.plan.stick.radius * 0.55, sy);
    c = r.tick();
    ok(c.steer > 0.2 && c.steer < 0.5, `half tilt is well under half lock (${c.steer.toFixed(2)})`);
    r.pad.move(1, sx - r.plan.stick.radius * 2, sy);
    c = r.tick();
    eq(c.steer, -1, "dragged past the radius: full left");
    r.pad.move(1, sx - r.plan.stick.radius * 2, sy - r.plan.stick.radius);
    c = r.tick();
    ok(c.pitch > 0.3 && c.steer < -0.5, "up on the stick pitches (wings) while steering");
    r.pad.up(1);
    c = r.tick();
    eq(c.steer, 0, "thumb off: straight");
    eq(c.throttle, 1, "the other fingers still hold");
    eq(steerCurve(1), 1, "curve: full is full");
    eq(steerCurve(-1), -1, "curve: both ways");
    ok(Math.abs(steerCurve(0.5) + steerCurve(-0.5)) < 1e-12 && steerCurve(0.5) < 0.5, "curve: odd, soft in the middle");
  });

  test("touch CLASSIC: a thumb sliding off GAS onto FIRE / SLIDE keeps the gas down; onto BRAKE lets go", () => {
    const r = rig({ classic: true });
    r.join();
    r.down(1, "gas");
    r.tick();
    let seq = r.slide(1, "gas", "fire");
    ok(
      seq.every((c) => c.throttle === 1),
      "gas never drops on the way to FIRE",
    );
    ok(seq[seq.length - 1].fire, "and FIRE is down at the end");
    for (let k = 0; k < 30; k++) {
      const c = r.tick();
      ok(c.throttle === 1 && c.fire, "held on FIRE: firing on the gas");
    }
    seq = r.slide(1, "fire", "slide");
    ok(seq.every((c) => c.throttle === 1) && seq[seq.length - 1].handbrake, "on to SLIDE: still on the gas");
    seq = r.slide(1, "slide", "brake");
    const last = seq[seq.length - 1];
    ok(last.brake === 1 && last.throttle === 0, "on to BRAKE: braking, gas let go");
    seq = r.slide(1, "brake", "slide");
    eq(seq[seq.length - 1].throttle, 0, "back off BRAKE onto SLIDE: the gas doesn't come back");
    r.pad.up(1);
    eq(r.tick().throttle, 0, "lifted: nothing");
    // FIRE pressed on its own never brings gas
    r.down(1, "fire");
    const c = r.tick();
    ok(c.fire && c.throttle === 0, "FIRE alone fires without gas");
    r.pad.up(1);
    r.tick();
    // GAS -> SLIDE (powerslide on the gas)
    r.down(1, "gas");
    r.tick();
    seq = r.slide(1, "gas", "slide");
    ok(seq[seq.length - 1].handbrake && seq[seq.length - 1].throttle === 1, "GAS -> SLIDE: powerslide on the gas");
    r.pad.up(1);
    eq(r.tick().throttle, 0, "lifted: the carried gas ends");
    eq(r.tick().handbrake, false, "and the slide");
  });

  test("touch CLASSIC: AUTO-GAS holds the gas, BRAKE overrides it; brake alone brakes (the sim reverses from a stop)", () => {
    const r = rig({ classic: true, autoGas: true });
    r.join();
    let c = r.tick();
    eq(c.throttle, 1, "auto-gas: full gas with nothing held");
    r.down(1, "brake");
    c = r.tick();
    eq(c.throttle, 0, "BRAKE overrides it");
    eq(c.brake, 1, "and brakes");
    r.down(2, "gas");
    c = r.tick();
    eq(c.throttle, 0, "GAS can't fight the brake with auto-gas on");
    r.pad.up(1);
    r.pad.up(2);
    c = r.tick();
    eq(c.throttle, 1, "brake released: gas again");
    const m = rig({ classic: true });
    m.join();
    m.down(1, "brake");
    c = m.tick();
    ok(c.brake === 1 && c.throttle === 0, "without auto-gas: BRAKE brakes");
    m.down(2, "gas");
    c = m.tick();
    ok(c.brake === 1 && c.throttle === 1, "both held with two fingers: both, as on a pad");
  });

  test("touch CLASSIC: DROP and the shift pair are one press each, however short the tap; LOOK and PAUSE reach the seat", () => {
    const r = rig({ classic: true });
    r.join();
    r.down(1, "drop");
    r.pad.up(1);
    let c = r.tick();
    ok(c.drop, "a tap shorter than a frame still drops");
    c = r.tick();
    ok(!c.drop, "once");
    r.down(1, "shiftUp");
    c = r.tick();
    ok(c.shiftUp && !c.shiftDown, "SHIFT UP");
    c = r.tick();
    ok(!c.shiftUp, "held: no repeat");
    r.pad.up(1);
    r.down(1, "shiftDown");
    c = r.tick();
    ok(c.shiftDown && !c.shiftUp, "SHIFT DOWN");
    r.pad.up(1);
    r.tick();
    r.down(1, "look");
    r.tick();
    ok(r.input.players[0].held.look, "LOOK BACK is held on the seat (the camera reads it)");
    r.pad.up(1);
    r.down(1, "pause");
    r.tick();
    ok(r.input.players[0].pressed.pause, "PAUSE is a press on the seat");
    r.pad.up(1);
    r.tick();
    ok(
      !r.input.players[0].held.gas && !r.input.players[0].pressed.ok,
      "no menu buttons on a touchscreen: taps do that",
    );
    eq(r.input.players[0].family, "touch", "the seat's device is the touchscreen");
    eq(
      rig({ classic: true }, false).plan.buttons.some((b) => b.key === "shiftUp"),
      false,
      "an automatic has no shift buttons",
    );
  });

  test("touch CLASSIC: what a phone sends online is an ordinary command (the lockstep codec round-trips it)", () => {
    const r = rig({ classic: true });
    r.join();
    const z = r.plan.stick.zone;
    r.pad.down(1, z.x + z.w / 2, z.y + z.h / 2);
    r.pad.move(1, z.x + z.w / 2 + r.plan.stick.radius * 0.7, z.y + z.h / 2 - r.plan.stick.radius * 0.4);
    r.down(2, "gas");
    r.tick();
    r.slide(2, "gas", "fire");
    const c = r.tick();
    const back = unpackCommand(packCommand(c));
    eq(back.throttle, 1, "gas survives");
    ok(back.fire, "fire survives");
    ok(Math.abs(back.steer - c.steer) < 0.001 && Math.abs(back.pitch - c.pitch) < 0.001, "the stick to a thousandth");
    eq(packCommand(unpackCommand(packCommand(c))), packCommand(c), "stable");
  });

  test("touch layout: the mirror image is exact", () => {
    for (const classic of [false, true]) {
      const o = { ...TOUCH_DEFAULTS, classic };
      const a = touchPlan(844, 390, { l: 20, t: 0, r: 20, b: 10 }, o, true);
      const b = touchPlan(844, 390, { l: 20, t: 0, r: 20, b: 10 }, { ...o, lefty: true }, true);
      for (const x of a.buttons) {
        const y = b.buttons.find((q) => q.key === x.key)!;
        ok(Math.abs(x.x + y.x - 844) < 1e-6 && Math.abs(x.y - y.y) < 1e-6 && x.r === y.r, `${x.key} mirrors`);
      }
    }
  });
}
