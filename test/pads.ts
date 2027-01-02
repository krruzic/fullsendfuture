// Controllers (src/app/pads.ts, src/app/pairing.ts; no hardware): made-up WebHID reports and Gamepad objects through the
// game's own wiring of the input manager (src/app/controls.ts), to the actions they press.
import { InputManager, type GamepadLike } from "@kindling/input";
import { gcPad, emptyGcPort, type HIDDeviceLike } from "@kindling/input/hid";
import { ACTIONS, type Action } from "../src/app/actions.ts";
import { PAD_BINDINGS } from "../src/app/padBindings.ts";
import { drivingOnly, GcPads, PadTriggers, PROFILES, pull, SwitchPads } from "../src/app/pads.ts";
import { Pairing } from "../src/app/pairing.ts";

type Test = (name: string, f: () => void) => void;
type Ok = (c: unknown, msg: string) => void;
type Eq = <T>(a: T, b: T, msg: string) => void;

const XBOX = "Xbox 360 Controller (STANDARD GAMEPAD Vendor: 045e Product: 028e)";
const PRO2 = "Nintendo Switch 2 Pro Controller (Vendor: 057e Product: 2069)";
const NSO = "Nintendo NSO GameCube Controller (Vendor: 057e Product: 2073)";
const UINPUT = "Wii U GameCube Adapter Port 1 (Vendor: 057e Product: 0337)";
const MAYFLASH = "mayflash limited MAYFLASH GameCube Controller Adapter (Vendor: 0079 Product: 1843)";

class Pad implements GamepadLike {
  connected = true;
  axes: number[];
  buttons: { value: number; pressed: boolean }[];
  constructor(
    public id: string,
    public index = 0,
    public mapping = "standard",
    buttons = 17,
    axes = 4,
  ) {
    this.axes = Array<number>(axes).fill(0);
    this.buttons = Array.from({ length: buttons }, () => ({ value: 0, pressed: false }));
  }
  set(i: number, value: number): void {
    this.buttons[i] = { value, pressed: value > 0.1 };
  }
}

class Hid extends EventTarget {
  opened = false;
  vendorId = 0x057e;
  constructor(public productId: number) {
    super();
  }
  open(): Promise<void> {
    this.opened = true;
    return Promise.resolve();
  }
  send(reportId: number, bytes: Uint8Array<ArrayBuffer>): void {
    this.dispatchEvent(Object.assign(new Event("inputreport"), { reportId, data: new DataView(bytes.buffer) }));
  }
}

function rig() {
  let now = 0;
  const triggers = new PadTriggers();
  const clock = () => now;
  const gc = new GcPads(triggers, clock);
  const pro = new SwitchPads(triggers, clock);
  const pads: Pad[] = [];
  const input = new InputManager<Action>({
    actions: ACTIONS,
    seats: 4,
    bindings: PAD_BINDINGS,
    providers: [gc, pro],
    profiles: PROFILES,
    gamepads: () => triggers.gamepads(pads, now),
    remaps: { save: drivingOnly },
    joinActions: ["ok", "pause", "gas"],
    joinPressCounts: true,
  });
  const step = (secs = 1 / 60) => {
    for (const end = now + secs; now < end - 1e-9;) {
      now += 1 / 60;
      input.poll(now);
    }
  };
  /** The actions a device holds (it takes the first seat first). */
  const held = (handle?: string) => {
    const d = handle ? input.getDevice(handle)! : input.deviceList()[0];
    return ACTIONS.filter((a) => d.state.held[a]).join(" ");
  };
  return { triggers, gc, pro, pads, input, step, held, now: clock };
}

/** A Switch 2 report with these button bits down (report id stripped, as WebHID gives it). */
function report2(bits: number[], l = 0, r = 0): Uint8Array<ArrayBuffer> {
  const b = new Uint8Array(63);
  for (const n of bits) b[2 + (n >> 3)] |= 1 << (n & 7);
  b.set([0x00, 0x08, 0x80, 0x00, 0x08, 0x80], 5);
  b[12] = l;
  b[13] = r;
  return b;
}

/** An adapter report with one pad in port 1. */
function reportGc(b2: number, l: number, r: number, b1 = 0): Uint8Array<ArrayBuffer> {
  const b = new Uint8Array(37);
  b[0] = 0x21;
  b.set([0x14, b1, b2, 128, 128, 128, 128, l, r], 1);
  return b;
}

const REST = 38,
  TOP = 205;

export function padTests(test: Test, ok: Ok, eq: Eq): void {
  test("pads: a Switch 2 Pro over WebHID: ZL / ZR drive, L / R are the shoulders, A confirms, B backs", () => {
    const g = rig();
    const d = new Hid(0x2069);
    void g.pro.open(d as unknown as HIDDeviceLike);
    ok(g.pro.asleep, "opened, silent: asleep");
    d.send(9, report2([]));
    ok(!g.pro.asleep, "awake");
    g.step();
    const want: [string, number, string][] = [
      ["ZR", 5, "gas"],
      ["ZL", 13, "brake"],
      ["R", 4, "fire next"],
      ["L", 12, "drop prev"],
      ["A", 1, "stunt ok"],
      ["B", 0, "boost back"],
      ["X", 3, "look"],
      ["Y", 2, "fire"],
      ["plus", 6, "pause"],
      ["up", 11, "shiftUp up"],
      ["GL", 19, ""],
      ["GR", 18, ""],
      ["C", 20, ""],
      ["home", 16, ""],
    ];
    for (const [name, bit, actions] of want) {
      d.send(9, report2([bit]));
      g.step();
      eq(g.held(), actions, name);
    }
    d.send(9, report2([19]));
    g.step();
    const dev = g.input.deviceList()[0];
    eq(dev.sources.get("gl")?.on, true, "GL shows");
    g.input.bind(dev.handle, "wings", "gl");
    g.step();
    eq(g.held(), "wings", "and can be bound");
    eq(g.input.glyph("wings", { device: dev.handle, mode: "physical" }).label, "GL", "under its name");
  });

  test("pads: a Switch 2 Pro as a plain gamepad (USB, the Bluetooth bridge): the same", () => {
    for (const [id, mapping, map] of [
      [PRO2, "", { gas: 5, brake: 13, "fire next": 4, "drop prev": 12, "stunt ok": 1, "boost back": 0 }],
      [
        "Switch 2 BT Pro (P1) (STANDARD GAMEPAD Vendor: 045e Product: 028e)",
        "standard",
        { gas: 7, brake: 6, "fire next": 5, "drop prev": 4, "stunt ok": 0, "boost back": 1 },
      ],
    ] as const) {
      const g = rig();
      const p = new Pad(id, 0, mapping, 21);
      g.pads.push(p);
      g.step();
      for (const [actions, b] of Object.entries(map)) {
        p.set(b, 1);
        g.step();
        eq(g.held(), actions, `${id} b${b}`);
        p.set(b, 0);
        g.step();
      }
    }
  });

  test("pads: driving is by position: a Switch Pro and a Pro 2 button for button, Xbox, PlayStation, GameCube", () => {
    // name: [Pro 2 bit and USB button, Pro byte and mask in report 0x30, standard button, driving]
    const switches: Record<string, [number, number, number, number, string]> = {
      ZR: [5, 2, 0x80, 7, "gas"],
      ZL: [13, 4, 0x80, 6, "brake"],
      Y: [2, 2, 0x01, 2, "fire"],
      R: [4, 2, 0x40, 5, "fire"],
      B: [0, 2, 0x04, 0, "boost"],
      A: [1, 2, 0x08, 1, "stunt"],
      X: [3, 2, 0x02, 3, "look"],
      L: [12, 4, 0x40, 4, "drop"],
      "+": [6, 3, 0x02, 9, "pause"],
      "-": [14, 3, 0x01, 8, ""],
      LS: [15, 3, 0x08, 10, ""],
      RS: [7, 3, 0x04, 11, ""],
      up: [11, 4, 0x02, 12, "shiftUp"],
      down: [8, 4, 0x01, 13, "shiftDown"],
      left: [10, 4, 0x08, 14, ""],
      right: [9, 4, 0x04, 15, ""],
    };
    const menu = new Set(["up", "down", "left", "right", "ok", "back", "prev", "next"]);
    const drives = (s: string) =>
      s
        .split(" ")
        .filter((a) => !menu.has(a))
        .join(" ");
    const pro2 = rig(),
      pro1 = rig(),
      api = rig();
    const d2 = new Hid(0x2069),
      d1 = new Hid(0x2009);
    void pro2.pro.open(d2 as unknown as HIDDeviceLike);
    void pro1.pro.open(d1 as unknown as HIDDeviceLike);
    const usb = new Pad(PRO2, 0, "", 21),
      std = [
        new Pad("Pro Controller (STANDARD GAMEPAD Vendor: 057e Product: 2009)", 1),
        new Pad(XBOX, 2),
        new Pad("DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)", 3),
      ];
    api.pads.push(usb, ...std);
    // (the sticks: left full right, right full up, the same raw numbers in both reports)
    const sticks = [0x00, 0x0e, 0x80, 0x00, 0x08, 0xe0];
    const send = (bit: number, byte: number, mask: number, tilt = false) => {
      const r2 = report2(bit < 0 ? [] : [bit]);
      const r1 = new Uint8Array(48);
      if (bit >= 0) r1[byte] = mask;
      r1.set([0x00, 0x08, 0x80, 0x00, 0x08, 0x80], 5);
      if (tilt) (r1.set(sticks, 5), r2.set(sticks, 5));
      d2.send(9, r2);
      d1.send(0x30, r1);
      for (const g of [pro2, pro1, api]) g.step();
    };
    send(-1, 0, 0);
    for (const [name, [bit, byte, mask, b, want]] of Object.entries(switches)) {
      usb.set(bit, 1);
      for (const p of std) p.set(b, 1);
      send(bit, byte, mask);
      eq(pro2.held(), pro1.held(), `${name}: the Pro 2 does what the Pro does, menus too`);
      eq(api.held("pad-0"), pro1.held(), `${name}: and as a plain gamepad`);
      eq(api.held("pad-1"), pro1.held(), `${name}: the Pro too`);
      for (const h of ["pad-0", "pad-1", "pad-2", "pad-3"]) eq(drives(api.held(h)), want, `${h} ${name}: driving`);
      usb.set(bit, 0);
      for (const p of std) p.set(b, 0);
      send(-1, 0, 0);
    }
    send(-1, 0, 0, true);
    const s2 = pro2.input.deviceList()[0].stick,
      s1 = pro1.input.deviceList()[0].stick;
    ok(s2[0] === 1 && s1[0] === 1 && s2[3] === -1 && s1[3] === -1, "both sticks, both ways up");
    const gc: [string, number, number, number, string][] = [
      // name, adapter bytes 1 and 2, NSO bit, driving and menus
      ["A", 0x01, 0, 1, "boost ok"],
      ["B", 0x02, 0, 0, "fire back"],
      ["X", 0x04, 0, 3, "stunt"],
      ["Y", 0x08, 0, 2, "look"],
      ["Z", 0, 0x02, 5, "drop"],
      ["L", 0, 0x08, 12, "brake prev"],
      ["R", 0, 0x04, 4, "gas next"],
      ["Start", 0, 0x01, 6, "pause"],
      ["up", 0x80, 0, 11, "shiftUp up"],
      ["down", 0x40, 0, 8, "shiftDown down"],
    ];
    const ad = rig(),
      nso = rig();
    const dn = new Hid(0x2073);
    void nso.pro.open(dn as unknown as HIDDeviceLike);
    const both = (b1: number, b2: number, bits: number[]) => {
      ad.gc.decoder.feed(0x21, new DataView(reportGc(b2, REST, REST, b1).buffer));
      dn.send(9, report2(bits, REST, REST));
      ad.step();
      nso.step();
    };
    both(0, 0, []);
    for (const [name, b1, b2, bit, want] of gc) {
      both(b1, b2, [bit]);
      eq(ad.held(), want, `adapter ${name}`);
      eq(nso.held(), want, `NSO ${name}`);
      both(0, 0, []);
    }
    both(0, 0, [13]);
    eq(nso.held(), "drop", "NSO ZL");
    const shown = (g: ReturnType<typeof rig>, h: string, a: Action) =>
      g.input.glyph(a, { device: h, mode: "physical" }).label;
    eq(shown(api, "pad-2", "fire"), "X", "the prompt for fire: Xbox");
    eq(shown(api, "pad-0", "fire"), "Y", "Switch");
    eq(shown(ad, "gc-port-1", "fire"), "B", "GameCube");
  });

  test("pads: a PowerA Switch pad (wired, unknown to browsers) plays as the Switch Pro does, in every browser", () => {
    const raw = "PowerA NSW wired controller (Vendor: 20d6 Product: a713)";
    const fox = "20d6-a713-PowerA NSW wired controller";
    // the report's order, as printed: what each does, driving and menus (the Switch Pro's own test above)
    const report: [string, string][] = [
      ["Y", "fire"],
      ["B", "boost back"],
      ["A", "stunt ok"],
      ["X", "look"],
      ["L", "drop prev"],
      ["R", "fire next"],
      ["ZL", "brake"],
      ["ZR", "gas"],
      ["-", ""],
      ["+", "pause"],
      ["LS", ""],
      ["RS", ""],
      ["HOME", ""],
      ["CAPTURE", ""],
    ];
    const keys = [0, 1, 17, 3, 2, 18, 4, 5, -1, -1, 8, 9, 16, 10];
    const eighths = (axis: number) => (p: Pad, d: number) => void (p.axes[axis] = d < 0 ? 9 / 7 : (d / 7) * 2 - 1);
    const kinds: [string, () => Pad, (p: Pad, d: number) => void, number[] | null][] = [
      [
        "Chromium, Linux",
        () => new Pad(raw, 0, "", 14, 6),
        (p, d) => ((p.axes[4] = d === 2 ? 1 : d === 6 ? -1 : 0), (p.axes[5] = d === 0 ? -1 : d === 4 ? 1 : 0)),
        null,
      ],
      ["Chromium, Windows and macOS", () => new Pad(raw, 0, "", 14, 10), eighths(9), null],
      ["Firefox, macOS", () => new Pad(fox, 0, "", 14, 5), eighths(4), null],
      [
        "Firefox, Linux",
        () => new Pad(fox, 0, "standard", 19, 4),
        (p, d) => [0, 4, 6, 2].forEach((at, k) => p.set(12 + k, d === at ? 1 : 0)),
        keys,
      ],
    ];
    for (const [name, make, hat, at] of kinds) {
      const g = rig();
      const p = make();
      g.pads.push(p);
      g.step();
      eq(g.held(), "", `${name}: at rest`);
      const d = g.input.deviceList()[0];
      eq(`${d.family} ${d.stick.join()}`, "switch 0,0,0,0", `${name}: a Switch pad, sticks at rest`);
      report.forEach(([label, want], i) => {
        const b = at ? at[i] : i;
        if (b < 0) return;
        p.set(b, 1);
        g.step();
        eq(g.held(), want, `${name}: ${label}`);
        eq(d.sources.get(`b${i}`)?.label, label, `${name}: its name`);
        p.set(b, 0);
        g.step();
      });
      for (const [dir, want] of [
        [0, "shiftUp up"],
        [2, "right"],
        [4, "shiftDown down"],
        [6, "left"],
        [-1, ""],
      ] as const) {
        hat(p, dir);
        g.step();
        eq(g.held(), want, `${name}: d-pad ${dir}`);
      }
    }
    const g = rig();
    g.pads.push(new Pad(raw, 0, "", 14, 6));
    g.step();
    const shown = (a: Action) => g.input.glyph(a, { device: "pad-0", mode: "physical" }).label;
    eq((["fire", "boost", "stunt", "look", "ok", "back"] as const).map(shown).join(""), "YBAXAB", "the prompts");
    // a remap from before the fix: the same buttons as then
    g.input.remaps.set(raw, { ...g.input.bindingsOf(g.input.deviceList()[0]), fire: ["b1"], boost: ["b2"] });
    g.pads[0].set(1, 1);
    g.step();
    eq(g.held(), "fire back", "a saved remap");
  });

  // the three modded pads, by what L sends when pulled: [click, travel]
  const kinds: [string, boolean, boolean][] = [
    ["both", true, true],
    ["click only", true, false],
    ["travel only", false, true],
  ];
  test("pads: GameCube L / R by click, travel or both: adapter, NSO pad, drivers, Mayflash, standard", () => {
    for (const [kind, click, travel] of kinds) {
      const raw = (on: boolean) => (on && travel ? TOP : REST);
      const axis = (on: boolean) => (raw(on) / 255) * 2 - 1;
      const hid = (id: number, make: (on: boolean) => [number, Uint8Array<ArrayBuffer>]) => () => {
        const g = rig();
        const d = new Hid(id);
        const target = id === 0x0337 ? g.gc.adopt(d as never) : g.pro.open(d as never);
        void target;
        // (the adapter attaches its listener after open() resolves: feed its decoder, as the listener does)
        const send = (on: boolean) => {
          const [rid, b] = make(on);
          if (id === 0x0337) g.gc.decoder.feed(rid, new DataView(b.buffer));
          else d.send(rid, b);
        };
        return { g, send };
      };
      const api = (id: string, mapping: string, axes: number, set: (p: Pad, on: boolean) => void) => () => {
        const g = rig();
        const p = new Pad(id, 0, mapping, 17, axes);
        g.pads.push(p);
        return { g, send: (on: boolean) => set(p, on) };
      };
      const paths: [string, () => { g: ReturnType<typeof rig>; send: (on: boolean) => void }][] = [
        ["adapter", hid(0x0337, (on) => [0x21, reportGc(on && click ? 0x08 : 0, raw(on), REST)])],
        ["NSO", hid(0x2073, (on) => [9, report2(on && click ? [12] : [], raw(on), REST)])],
        ["uinput", api(UINPUT, "", 6, (p, on) => (p.set(4, on && click ? 1 : 0), (p.axes[2] = axis(on))))],
        ["Mayflash", api(MAYFLASH, "", 6, (p, on) => (p.set(4, on && click ? 1 : 0), (p.axes[3] = axis(on))))],
        [
          "standard",
          api("GameCube Controller (STANDARD GAMEPAD)", "standard", 4, (p, on) => {
            p.buttons[6] = travel ? { value: raw(on) / 255, pressed: true } : { value: 0, pressed: on };
          }),
        ],
      ];
      for (const [name, make] of paths) {
        const what = `${name}, ${kind}`;
        const { g, send } = make();
        send(false);
        g.step(0.2);
        eq(g.held(), "", `${what}: at rest`);
        for (let k = 0; k < 2; k++) {
          send(true);
          g.step(0.1);
          eq(g.held(), "brake prev", `${what}: L pulled (driving and the menus)`);
          send(false);
          g.step(0.1);
          eq(g.held(), "", `${what}: let go`);
        }
        const h = g.input.deviceList()[0].handle;
        g.input.join(h);
        const id = g.input.bindingsOf(g.input.getDevice(h)!).brake[0];
        g.input.bind(h, "gas", id);
        send(true);
        g.step(0.1);
        eq(pull(g.input, g.triggers, 0, "gas"), 1, `${what}: full gas when bound to it`);
        g.step(30);
        eq(pull(g.input, g.triggers, 0, "gas"), 1, `${what}: still, half a minute later`);
      }
    }
  });

  test("pads: a GameCube trigger's rest and top are learnt; a first report of zeros doesn't hold it down", () => {
    const t = new PadTriggers();
    const at = (l: number, now: number, click = false) =>
      t.external(gcPad("x", "x", "X", { ...emptyGcPort(), connected: true, lRaw: l, l: click }), now).buttons.lt!
        .digital;
    at(0, 0);
    at(60, 0.1);
    eq(at(60, 6), false, "resting at 60 after a zero: let go");
    eq(at(200, 6.1), true, "pulled");
    ok(t.of("x")!.lt.amount > 0.95, "all the way is all of it, short of 255");
    at(130, 6.2);
    ok(Math.abs(t.of("x")!.lt.amount - 0.5) < 0.1, "half way is half");
    const s = new PadTriggers();
    eq(
      s.external(gcPad("y", "y", "Y", { ...emptyGcPort(), l: true, lRaw: 40 }), 0).buttons.lt!.digital,
      false,
      "a click stuck closed",
    );
  });

  test("pads: an Xbox trigger is as deep as it is pulled, and full gas held half a minute stays full", () => {
    const g = rig();
    const p = new Pad(XBOX);
    g.pads.push(p);
    g.step();
    g.input.join("pad-0");
    p.set(7, 0.425);
    g.step();
    ok(Math.abs(pull(g.input, g.triggers, 0, "gas") - 0.5) < 0.01, "half");
    p.set(7, 1);
    g.step(30);
    eq(pull(g.input, g.triggers, 0, "gas"), 1, "full");
    p.set(7, 0);
    g.step();
    eq(pull(g.input, g.triggers, 0, "gas"), 0, "let go");
  });

  test("pads: an NSO GameCube pad played as a gamepad doesn't hide the adapter", () => {
    const g = rig();
    g.pads.push(new Pad(NSO, 0, "", 21));
    g.gc.decoder.feed(0x21, new DataView(reportGc(0, REST, REST).buffer));
    g.step();
    eq(g.input.deviceList().length, 2, "both are there");
  });

  test("pads: a paired Switch 2 pad hides its gamepad double, not a second pad of its kind", () => {
    const g = rig();
    const d = new Hid(0x2069);
    void g.pro.open(d as unknown as HIDDeviceLike);
    const twin = new Pad(PRO2, 0, "", 21),
      other = new Pad(PRO2, 1, "", 21);
    g.pads.push(twin, other);
    d.send(9, report2([1]));
    twin.set(1, 1);
    g.step(0.5);
    eq(g.input.deviceList().length, 1, "one pad, once");
    d.send(9, report2([]));
    twin.set(1, 0);
    other.set(1, 1);
    g.step(0.5);
    eq(
      g.input
        .deviceList()
        .map((x) => x.handle)
        .sort()
        .join(),
      "hid-pro-1,pad-1",
      "the second one plays",
    );
  });

  test("pads: a remap changes the driving, not the menus", () => {
    const g = rig();
    const p = new Pad(XBOX);
    g.pads.push(p);
    g.step();
    g.input.bind("pad-0", "stunt", "b0");
    p.set(0, 1);
    g.step();
    eq(g.held(), "stunt ok", "A: what B did, and still confirms");
    p.set(0, 0);
    p.set(1, 1);
    g.step();
    eq(g.held(), "boost back", "B: the boost, and still goes back");
  });

  test("pairing: P opens the USB list from the key itself, then the HID list; a pad's press waits for a key", () => {
    const g = rig();
    const asked: string[] = [];
    let active = true;
    const none = () => Promise.resolve([]);
    const ids = (o: { filters: { vendorId: number; productId?: number }[] }) =>
      o.filters.map((f) => `${f.vendorId.toString(16)}:${f.productId!.toString(16)}`).join(" ");
    const device = (name: string) =>
      Object.assign(new EventTarget(), {
        getDevices: none,
        requestDevice: (o: never) => (asked.push(`${name} ${ids(o)}`), new Promise<never>(() => {})),
      });
    const make = () =>
      new Pairing({
        input: g.input,
        gc: g.gc,
        pro: g.pro,
        waker: { woken: 0 } as never,
        browser: { usb: device("usb"), hid: device("hid"), active: () => active, target: new EventTarget() },
      });
    const p = make();
    p.press(1);
    eq(asked.join(), "usb 57e:2069 57e:2073", "P: the Switch 2 pads, before the key event is over");
    p.press(1);
    eq(asked.length, 1, "not twice");
    const q = make();
    q.press(1, "find");
    eq(asked[1], "hid 57e:337 57e:2069 57e:2073 57e:2009", "the adapter's list");
    active = false;
    const r = make();
    r.press(1);
    eq(asked.length, 2, "no key, no list");
    ok(r.waiting && r.update(1) && /press P/.test(r.message), "it says to press one");
    for (const [secure, word] of [
      [true, "Chrome"],
      [false, "https"],
    ] as const) {
      const f = new Pairing({ input: g.input, gc: g.gc, pro: g.pro, waker: undefined, secure: () => secure });
      f.press(1);
      f.update(1);
      ok(f.message.includes(word), `without WebHID (${secure ? "Firefox" : "a plain http address"}) it says why`);
    }
  });
}
