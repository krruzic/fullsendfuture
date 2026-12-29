// The hint bar: what each button does on the highlighted row, with the glyphs of the device used last. A screen gives
// its hints every frame ([what to press, what it does]); the bar redraws when they or the device change. Only list a
// button that does something on the row the cursor is on. Hidden by touch (rows are tapped).
import type { Action } from "../app/controls.ts";
import type { FrontEnd } from "./frontend.ts";
import { glyphEl, h } from "./dom.ts";

/** An action, or `pair` (the P key), `x` (left / right), `y` (up / down), `right`, `start` (Start, or Enter on a keyboard), `open` (the
 * confirm button where Start does something else: on a keyboard, the confirm key that isn't Enter). */
export type HintKey = Action | "x" | "y" | "start" | "open" | "pair";
export type Hint = [HintKey | HintKey[], string];

const arrows = (t: string) => h("span", "pad key arr", t);

function keyEl(fe: FrontEnd, k: HintKey): HTMLSpanElement {
  if (k === "x") return arrows("◀ ▶");
  if (k === "y") return arrows("▲ ▼");
  if (k === "pair") return arrows("P");
  if (k === "right") return arrows("▶");
  if (k === "start") return glyphEl(fe.startGlyph(), "START");
  if (k === "open") return glyphEl(fe.openGlyph(), "A");
  return glyphEl(fe.glyph(k), fe.btn(k));
}

export class HintBar {
  readonly el: HTMLDivElement;
  private key = "";

  constructor(private cls = "") {
    this.el = h("div", `hints ${cls}`);
  }

  /** `note`: a line after the buttons that isn't about one. */
  set(fe: FrontEnd, hints: Hint[], note = ""): void {
    // (a foot bar has room for the key that works on every screen)
    if (this.cls === "foot" && hints.length && fe.pairable) hints = [...hints, ["pair", "pair a pad"]];
    const list = hints.map(([keys, what]) => ({ keys: [keys].flat().map((k) => keyEl(fe, k)), what }));
    const key = JSON.stringify([list.map((x) => [x.keys.map((e) => e.textContent + e.style.cssText), x.what]), note]);
    if (key === this.key) return;
    this.key = key;
    this.el.replaceChildren(
      ...list.map((x) => h("span", "hint", ...x.keys, h("i", "", x.what))),
      ...(note ? [h("span", "note", note)] : []),
    );
  }
}
