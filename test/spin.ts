// The car select's turntable (src/ui/spin.ts), and that the right stick means it on every pad, by position, and nothing
// else in the menus.
import { InputManager } from "@kindling/input";
import { ACTIONS } from "../src/app/actions.ts";
import { PAD_BINDINGS } from "../src/app/padBindings.ts";
import { PROFILES } from "../src/app/pads.ts";
import { Spin, TILT_MAX, TILT_MIN } from "../src/ui/spin.ts";

type Test = (name: string, f: () => void) => void;
type Ok = (c: unknown, msg: string) => void;

const run = (s: Spin, secs: number, x = 0, y = 0) => {
  for (let i = 0; i < Math.round(secs * 60); i++) s.step(1 / 60, x, y);
};

export function spinTests(test: Test, ok: Ok): void {
  test("car select: the stick turns the car, it stays, then turns by itself again", () => {
    const s = new Spin(0, 0.45);
    run(s, 1);
    ok(Math.abs(s.yaw - 0.45) < 0.01, "idle at first");
    run(s, 1, 1, 0);
    ok(s.yaw > 3, "the stick turns it");
    run(s, 2.4);
    const left = s.yaw;
    run(s, 1.4);
    ok(Math.abs(s.yaw - left) < 0.02, "let go, it stays where it was left");
    run(s, 4);
    ok(s.yaw > left + 0.4, "and goes back to its idle turn");
    s.twirl(7);
    run(s, 1, -1, 0);
    ok(s.yaw < left + 1, "the other way round, whatever it was doing");
  });
  test("car select: the view leans with the stick, never under the floor, and springs back past level once", () => {
    const s = new Spin(0, 0.45);
    let low = 0;
    for (let i = 0; i < 120; i++) {
      s.step(1 / 60, 0, 1);
      low = Math.min(low, s.tilt);
    }
    ok(low === TILT_MIN && Math.abs(s.tilt - TILT_MIN) < 0.01, "down to the floor, no further");
    run(s, 2, 1, -1);
    ok(Math.abs(s.tilt - TILT_MAX) < 0.01 && s.lean > 0.08, "up and over with the stick, and held there");
    run(s, 0.3);
    ok(s.lean < 0.02, "let go, it springs back at once");
    run(s, 1.2);
    ok(Math.abs(s.tilt) < 0.01 && Math.abs(s.lean) < 0.005, "and settles level");
  });
  test("car select: a drag turns it and throws it; a flick to the next car leaves no pose", () => {
    const s = new Spin(0, 0.45);
    s.grab();
    for (let i = 0; i < 10; i++) {
      s.drag(8, 0);
      s.step(1 / 60);
    }
    const at = s.yaw;
    ok(Math.abs(at - 0.96) < 0.01, "by the pointer");
    s.drop();
    run(s, 1);
    ok(s.yaw > at + 0.2 && s.posed, "and on a little by itself");
    s.grab();
    s.drop(false);
    ok(!s.posed, "a flick is no pose");
  });
  test("car select: the right stick is read by position on the pads, each its own seat, and presses nothing", () => {
    const ids: [string, string, number, number][] = [
      ["Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)", "standard", 2, 3],
      ["DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)", "standard", 2, 3],
    ];
    const pads = ids.map(([id, mapping], index) => ({
      id,
      index,
      mapping,
      connected: true,
      axes: [0, 0, 0, 0],
      buttons: Array.from({ length: 17 }, () => ({ value: 0, pressed: false })),
    }));
    const input = new InputManager({
      actions: ACTIONS,
      seats: 4,
      bindings: PAD_BINDINGS,
      profiles: PROFILES,
      gamepads: () => pads,
      joinActions: ["ok"],
    });
    input.joining = true;
    input.poll(0);
    pads.forEach((p, i) => {
      p.buttons[0] = { value: 1, pressed: true };
      input.poll(i * 2 + 1);
      p.buttons[0] = { value: 0, pressed: false };
      input.poll(i * 2 + 2);
    });
    pads[1].axes[2] = 1;
    input.poll(9);
    const [a, b] = input.players;
    ok(a.connected && b.connected, "both seated");
    ok(b.cX > 0.9 && a.cX === 0, "only its own seat's");
    ok(!ACTIONS.some((x) => b.pressed[x]), "and no button of the menus");
  });
}
