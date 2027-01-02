// Wired pads made for the Switch (PowerA, PDP, Hori; no DOM: test/pads.ts). They all send the same plain report and no
// browser knows them, so they arrive raw: the buttons in the report's order (Y B A X L R ZL ZR - + LS RS Home Capture), the
// d-pad as a hat. Taken for a standard pad, Y was the boost, B the slide and A the gun, B confirmed, Y went back and the
// d-pad was dead. plainWired() puts what each browser and system makes of the report in one order: the 14 buttons under
// their own numbers (saved remaps stay right), the d-pad as buttons HAT.., the sticks on axes 0-3.
// Layouts: SDL's SDL_hidapi_switch.c and controller_list.h, gamecontrollerdb, Chromium's MapperHoripadSwitch.
// Kindling has the same (packages/input/src/wired.ts on its branch pads-and-page): this file goes once that is in.
import type { GamepadLike, Profile } from "@kindling/input";

/** The d-pad's first button: past any real one (browsers stop at 32). */
const HAT = 32;
/** Vendor and the start of the product: every PowerA Switch pad is a7xx, its Xbox ones are not. */
const PADS = [
  "20d6 a7",
  ...["0180", "0181", "0184", "0185", "0187", "0188", "018b", "0196", "0197", "0198"].map((p) => `0e6f ${p}`),
  "0f0d 0092",
  "0f0d 00c1",
].map((s) => s.split(" "));
/** As Chromium writes them in a pad's id, and Firefox. */
const MATCH = PADS.flatMap(([v, p]) => [`vendor: ${v} product: ${p}`, `${v}-${p}`]);

export const WIRED_PROFILE: Profile = {
  id: "switch_wired",
  match: MATCH,
  family: "switch",
  rawOnly: true,
  stick: { x: { axis: 0 }, y: { axis: 1 } },
  cstick: { x: { axis: 2 }, y: { axis: 3 } },
  buttons: {
    west: [0],
    south: [1],
    east: [2],
    north: [3],
    lb: [4],
    rb: [5],
    lt: [6],
    rt: [7],
    back: [8],
    start: [9],
    ls: [10],
    rs: [11],
    home: [12],
    capture: [13],
    up: [HAT],
    down: [HAT + 1],
    left: [HAT + 2],
    right: [HAT + 3],
  },
};

/** Firefox on Linux calls them standard and has the buttons by their Linux key codes: where each of the report's 14 is
 * (-1: it leaves - and + out). The right stick is on the triggers' values there. */
const FIREFOX_LINUX = [0, 1, 17, 3, 2, 18, 4, 5, -1, -1, 8, 9, 16, 10];

interface PlainPad extends GamepadLike {
  axes: number[];
  buttons: { value: number; pressed: boolean }[];
  /** Firefox on Linux: the right stick's axes that have reported (0, a full tilt, until they do). */
  awake: boolean[];
}

/** A hat on one axis: -1 is up, clockwise in eighths to 1; outside that (or 0, before the first report) is centred.
 * Bits: up 1, down 2, left 4, right 8. */
function hat8(v: number): number {
  const at = (v + 1) * 3.5;
  const n = Math.round(at);
  return n < 0 || n > 7 || Math.abs(at - n) > 0.1 ? 0 : [1, 9, 8, 10, 2, 6, 4, 5][n];
}

/** A wired Switch pad in that order; any other pad as it is. `into`: the last result for this index, written over. */
export function plainWired(p: GamepadLike, into?: GamepadLike | null): GamepadLike {
  const id = p.id.toLowerCase();
  if (p.buttons.length > HAT || !MATCH.some((m) => id.includes(m))) return p;
  const firefox = p.mapping === "standard";
  // (a pad Chromium has a layout of its own for is right already)
  if (firefox && !(/^[0-9a-f]{1,4}-/.test(id) && p.buttons.length >= 19)) return p;
  let out = into as PlainPad | null | undefined;
  if (!out?.awake || out.id !== p.id || out.index !== p.index)
    out = {
      id: p.id,
      index: p.index,
      connected: true,
      mapping: "",
      axes: [0, 0, 0, 0],
      buttons: Array.from({ length: HAT + 4 }, () => ({ value: 0, pressed: false })),
      awake: [false, false],
    };
  const to = out;
  const down = (i: number) => (p.buttons[i]?.value ?? 0) > 0.5;
  const set = (i: number, on: boolean) => {
    to.buttons[i].value = on ? 1 : 0;
    to.buttons[i].pressed = on;
  };
  const axis = (i: number) => p.axes[i] ?? 0;
  to.axes[0] = axis(0);
  to.axes[1] = axis(1);
  let hat = 0;
  if (firefox) {
    FIREFOX_LINUX.forEach((from, i) => set(i, down(from)));
    for (let k = 0; k < 2; k++) {
      const v = p.buttons[6 + k].value;
      if (v > 0) to.awake[k] = true;
      to.axes[2 + k] = to.awake[k] ? v * 2 - 1 : 0;
    }
    for (let k = 0; k < 4; k++) if (down(12 + k)) hat |= 1 << k;
  } else {
    for (let i = 0; i < HAT; i++) set(i, down(i));
    // ten axes: one per HID usage (Windows, Chromium on macOS); five: Firefox on macOS; else Chromium on Linux
    const n = p.axes.length;
    to.axes[2] = axis(2);
    to.axes[3] = axis(n >= 10 ? 5 : 3);
    if (n >= 10 || n === 5) hat = hat8(axis(n >= 10 ? 9 : 4));
    else {
      const x = axis(4),
        y = axis(5);
      hat = (y < -0.5 ? 1 : 0) | (y > 0.5 ? 2 : 0) | (x < -0.5 ? 4 : 0) | (x > 0.5 ? 8 : 0);
    }
  }
  for (let k = 0; k < 4; k++) set(HAT + k, !!(hat & (1 << k)));
  return to;
}
