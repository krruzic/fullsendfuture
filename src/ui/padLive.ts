// What every connected pad sends right now, a line each (OPTIONS > CONTROLS): its player, both sticks, how far L and R
// are in with a lamp for their end click, and the buttons that are down. For seeing at a glance what a modded pad has.
import { buttonFace, type Device } from "@kindling/input";
import type { Action } from "../app/controls.ts";
import type { FrontEnd } from "./frontend.ts";
import { h } from "./dom.ts";

const ROWS = 4;
const NAMES = 5;

const pads = (fe: FrontEnd): Device<Action>[] =>
  fe.input.deviceList().filter((d) => d.kind !== "keyboard" && d.family !== "touch");

class Line {
  readonly who = h("b", "who");
  readonly sticks = [h("i"), h("i")];
  readonly trig = [0, 1].map(() => ({ name: h("em"), fill: h("i"), lamp: h("u"), last: "" }));
  readonly down = h("span", "down");
  readonly el = h(
    "div",
    "ln",
    this.who,
    ...this.sticks.map((s) => h("span", "stk", s)),
    ...this.trig.map((t) => h("span", "trg", t.fill, t.name, t.lamp)),
    this.down,
  );

  draw(fe: FrontEnd, d: Device<Action>): void {
    const text = (el: HTMLElement, t: string) => {
      if (el.textContent !== t) el.textContent = t;
    };
    const seat = fe.input.seatOf(d.handle);
    text(this.who, `${seat < 0 ? "--" : `P${seat + 1}`} ${d.name.slice(0, 26)}`);
    this.sticks.forEach((s, k) => {
      s.style.transform = `translate(${(d.stick[k * 2] * 13).toFixed(1)}px, ${(d.stick[k * 2 + 1] * 13).toFixed(1)}px)`;
    });
    const T = fe.game.controls.triggers.of(d.handle);
    (["lt", "rt"] as const).forEach((side, k) => {
      const on = [...d.sources.values()].some((s) => s.on && s.button === side);
      const t = this.trig[k];
      const amount = T ? T[side].amount : on ? 1 : 0;
      text(t.name, buttonFace(d.family, side).label);
      const now = `${amount.toFixed(2)}|${on}|${!!T?.[side].click}`;
      if (now === t.last) return;
      t.last = now;
      t.fill.style.transform = `scaleX(${amount.toFixed(2)})`;
      t.fill.classList.toggle("on", on);
      t.lamp.classList.toggle("on", !!T?.[side].click);
    });
    const names = [...d.sources.values()].filter((s) => s.on && s.button !== "lt" && s.button !== "rt");
    text(
      this.down,
      names
        .slice(0, NAMES)
        .map((s) => s.label)
        .join(" "),
    );
  }
}

export class PadLive {
  readonly el = h("div", "padlive");
  private lines = Array.from({ length: ROWS }, () => new Line());
  private shown = -1;

  draw(fe: FrontEnd): void {
    const list = pads(fe).slice(0, ROWS);
    if (list.length !== this.shown) {
      this.shown = list.length;
      this.el.replaceChildren(
        ...(list.length
          ? this.lines.slice(0, list.length).map((l) => l.el)
          : [h("div", "ln none", "No pad yet: press a button on it, or pair it")]),
      );
    }
    list.forEach((d, i) => this.lines[i].draw(fe, d));
  }
}

/** What L and R of the pad used last have shown so far: the end click, the travel, or neither. */
export function triggerNews(fe: FrontEnd): string {
  const list = pads(fe);
  const d = list.find((x) => x.handle === fe.input.lastDevice) ?? list[0];
  const T = d && fe.game.controls.triggers.of(d.handle);
  if (!d || !T) return "";
  const byte = (v: number) => Math.round(v * 255);
  return (["lt", "rt"] as const)
    .map((side) => {
      const t = T[side];
      const travel = t.travelSeen ? `travel ${byte(t.rest)} to ${byte(t.rest + t.peak)}` : "no travel yet";
      const click = d.family === "gc" ? `, ${t.clickSeen ? "click works" : "no click yet"}` : "";
      return `${buttonFace(d.family, side).label}: ${travel}${click}.`;
    })
    .join(" ");
}
