// The default pad bindings per family (no DOM: the tests read them), in kindling's canonical buttons, which are
// positions (south / east / west / north), not labels. Driving goes by position,
// the same on every pad: the triggers are gas and brake, west fires, south is the boost (nothing without the BOOST rule),
// east slides on the ground and opens the wings in the air (one button, by the phone's own rules), north looks back.
// A GameCube pad has it too (B fires, A boosts, X slides / wings, Y looks back, R gas, L brake), with Z to drop the weapon
// (its only shoulder; the NSO pad's ZL does it as well). Manual shifts: the d-pad and the right stick / C-stick. Menus: the button PRINTED A confirms and the one printed B goes back on every pad:
// south / east on Xbox and PlayStation (A / B, cross / circle), east / south on Switch-layout pads (Switch Pro,
// Switch 2 Pro, Joy-Con and the third-party Switch pads, whose A is on the right), A (south) / B (west) on a
// GameCube pad; Start confirms too (src/ui/frontend.ts). A touchscreen (family `touch`, src/app/touch.ts) has the
// on-screen buttons of src/app/touchMap.ts and no menu buttons: its menus are tapped.
import type { FamilyDefaults } from "@kindling/input";
import type { Action } from "./controls.ts";
import { TOUCH_BUTTON } from "./touchMap.ts";

export const PAD_BINDINGS: FamilyDefaults<Action> = {
  default: {
    gas: ["rt"],
    brake: ["lt"],
    // (the first is the one the prompts show)
    fire: ["west", "rb"],
    boost: ["south"],
    stunt: ["east"],
    // (apart: keyboards and the touchscreen)
    wings: [],
    slide: [],
    look: ["north"],
    drop: ["lb"],
    // the right stick's flicks shift too (src/app/controls.ts); the d-pad is the bindable pair
    shiftUp: ["up"],
    shiftDown: ["down"],
    pause: ["start"],
    up: ["up"],
    down: ["down"],
    left: ["left"],
    right: ["right"],
    ok: ["south"],
    back: ["east"],
    prev: ["lb"],
    next: ["rb"],
  },
  // Nintendo layout (canonical south = the button printed B, east = A): the menus confirm on A, back on B
  switch: { ok: ["east"], back: ["south"] },
  // GameCube (canonical: A south, B west, X east, Y north, Z rb, L lt, R rt, the NSO pad's ZL lb)
  gc: {
    fire: ["west"],
    drop: ["rb", "lb"],
    ok: ["south"],
    back: ["west"],
    prev: ["lt"],
    next: ["rt"],
  },
  touch: {
    gas: [TOUCH_BUTTON.gas],
    brake: [TOUCH_BUTTON.brake],
    fire: [TOUCH_BUTTON.fire],
    wings: [TOUCH_BUTTON.wings],
    slide: [TOUCH_BUTTON.slide],
    stunt: [],
    boost: [TOUCH_BUTTON.boost],
    look: [TOUCH_BUTTON.look],
    drop: [TOUCH_BUTTON.drop],
    shiftUp: [TOUCH_BUTTON.shiftUp],
    shiftDown: [TOUCH_BUTTON.shiftDown],
    pause: [TOUCH_BUTTON.pause],
    up: [],
    down: [],
    left: [],
    right: [],
    ok: [],
    back: [],
    prev: [],
    next: [],
  },
};
