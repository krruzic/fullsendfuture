// The default pad bindings per family (no DOM: the tests read them), in kindling's canonical buttons, which are
// positions (south / east / west / north), not labels. Gameplay: Rush-like on a GameCube pad (A gas, B brake, Z
// wings, R fire, L powerslide; manual shifts on the d-pad and C-stick, Rush N64's C-down). Menus: the button PRINTED A confirms and the one printed B goes back on every pad:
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
    fire: ["rb", "west"],
    wings: ["south"],
    slide: ["east"],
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
  // GameCube (canonical: A south, B west, X east, Y north, Z rb, L lt, R rt): Rush's own layout.
  gc: {
    gas: ["south"],
    brake: ["west"],
    wings: ["rb"],
    fire: ["rt"],
    slide: ["lt"],
    look: ["east"],
    drop: ["north"],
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
