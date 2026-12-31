// The game's input actions (no DOM: the tests and the bindings read them; src/app/controls.ts wires the devices).
export const ACTIONS = [
  "gas",
  "brake",
  "fire",
  "wings",
  "slide",
  // both on one button, as on a phone (src/app/touchMap.ts Context): the pads' own
  "stunt",
  "boost",
  "look",
  "drop",
  // manual gearboxes (Rush 2049 N64: R up, C-down down); pads also flick the right stick up / down
  "shiftUp",
  "shiftDown",
  "pause",
  "up",
  "down",
  "left",
  "right",
  // menus (src/ui): confirm, back, previous / next page
  "ok",
  "back",
  "prev",
  "next",
] as const;
export type Action = (typeof ACTIONS)[number];
