// Hold B to go back, on the screens where a tap of it means something else (the car select) or could be an accident (the
// loading card). No DOM: the tests drive it. A screen says who pressed and, each frame, who still holds; it gets the
// taps (let go at once), nothing for a hold let go early, and the one that lasted.
import type { FrontEnd } from "./frontend.ts";
import { glyphEl, h } from "./dom.ts";

export const HOLD_S = 0.8;
/** Let go within this it was a tap. */
export const TAP_S = 0.3;
/** Nothing is drawn for less (a tap mustn't flash the bar). */
const SHOW_S = 0.12;

export class HoldBack {
  private at = new Map<number, { t: number; tap: boolean }>();

  /** `tap`: letting go at once still has something to do (else the press did it already). */
  press(who: number, tap = false): void {
    this.at.set(who, { t: 0, tap });
  }

  has(who: number): boolean {
    return this.at.has(who);
  }

  get active(): boolean {
    return this.at.size > 0;
  }

  /** Seconds held. */
  time(who: number): number {
    return this.at.get(who)?.t ?? 0;
  }

  /** The bar, 0..1: of one, or of whoever is furthest. */
  progress(who?: number): number {
    const t = who === undefined ? Math.max(0, ...[...this.at.values()].map((x) => x.t)) : this.time(who);
    return t < SHOW_S ? 0 : Math.min(1, t / HOLD_S);
  }

  clear(): void {
    this.at.clear();
  }

  frame(dt: number, held: (who: number) => boolean): { taps: number[]; done: boolean } {
    const taps: number[] = [];
    for (const [who, x] of [...this.at]) {
      if (held(who)) {
        x.t += dt;
        if (x.t < HOLD_S) continue;
        this.clear();
        return { taps: [], done: true };
      }
      this.at.delete(who);
      if (x.tap && x.t <= TAP_S) taps.push(who);
    }
    return { taps, done: false };
  }
}

/** "HOLD B: BACK" with its bar. */
export class HoldHint {
  readonly el: HTMLDivElement;
  private fill = h("i", "fill");
  private text = h("span", "tx");
  private key = "";

  constructor(cls: string) {
    this.el = h("div", `holdback ${cls}`, this.fill, this.text);
  }

  /** `tap`: a single press is enough now. */
  draw(fe: FrontEnd, progress: number, what: string, seat?: number, tap = false): void {
    const g = fe.glyph("back", seat);
    const key = `${g?.label}|${g?.color}|${what}|${tap}`;
    if (key !== this.key) {
      this.key = key;
      this.text.replaceChildren(...(tap ? [] : [h("em", "", "Hold")]), glyphEl(g, "B"), h("em", "", what));
    }
    this.fill.style.transform = `scaleX(${progress.toFixed(3)})`;
    this.el.classList.toggle("on", progress > 0);
  }
}
