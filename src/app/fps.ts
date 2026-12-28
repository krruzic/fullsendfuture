// SHOW FPS (options, video): the battle's frame rate in a line at the bottom of the screen: frames drawn over the last
// second, on request the time each took, and the size the picture is rendered at (it moves with the load on HIGH). Kept
// off the HUD (src/app/hud.ts): with one or two views the bottom right corner is empty; with three or four a plate stands
// there, so the line shrinks into the margin under it (2.8 of the view's hundredths); by touch the corners are the thumbs',
// so it stands in the middle, over the home bar.
import { safeArea } from "./mobile.ts";

/** 0 off, 1 the rate, 2 the rate and the frame time. */
export type FpsLevel = 0 | 1 | 2;

/** Frames and time over the last second, in halves: a number that moves twice a second. */
export class FrameRate {
  private last = -1;
  private n = 0;
  private t = 0;
  private half = { n: 0, t: 0 };

  /** A frame drawn at `now` (ms): the new average when there is one. */
  frame(now: number): { fps: number; ms: number } | null {
    const dt = now - this.last;
    const first = this.last < 0;
    this.last = now;
    // (a hidden tab, a pause for loading: not frames)
    if (first || dt > 1000) {
      this.n = this.t = this.half.n = this.half.t = 0;
      return null;
    }
    this.n++;
    this.t += dt;
    if (this.t < 500) return null;
    const n = this.n + this.half.n,
      t = this.t + this.half.t;
    this.half = { n: this.n, t: this.t };
    this.n = this.t = 0;
    return { fps: (n / t) * 1000, ms: t / n };
  }

  stop(): void {
    this.last = -1;
  }
}

export class FpsLine {
  level: FpsLevel = 0;
  private rate = new FrameRate();
  private el: HTMLDivElement | null = null;
  private place = "";

  hide(): void {
    this.rate.stop();
    if (this.el) this.el.style.display = "none";
  }

  /** After a battle's frame: the views on the screen and the size they were rendered at. */
  frame(now: number, views: number, w: number, h: number, touch: boolean): void {
    if (!this.level) return this.hide();
    const r = this.rate.frame(now);
    if (!r) return;
    const el = (this.el ??= this.make());
    const place = touch ? `t${safeArea().b}` : views > 2 ? "margin" : "corner";
    if (place !== this.place) {
      this.place = place;
      el.style.cssText =
        "position:fixed;z-index:11;pointer-events:none;white-space:pre;color:#f2efe8;background:rgba(10,11,15,0.72);" +
        "font-family:HudJB,'JetBrains Mono',monospace;font-weight:700;letter-spacing:0.04em;" +
        (touch
          ? `left:50%;transform:translateX(-50%);bottom:${safeArea().b}px;font-size:10px;line-height:14px;padding:0 6px`
          : place === "margin"
            ? "right:0;bottom:0;font-size:min(1.05vh,0.7vw);line-height:1.2;padding:0 0.6em"
            : "right:0;bottom:0;font-size:max(11px,1.4vh);line-height:1.7;padding:0 0.8em");
    }
    el.style.display = "";
    const ms = this.level > 1 ? ` · ${r.ms.toFixed(1)} MS` : "";
    el.textContent = `${Math.round(r.fps)} FPS${ms} · ${w}×${h}`;
  }

  private make(): HTMLDivElement {
    const el = document.createElement("div");
    el.id = "fps";
    document.body.append(el);
    return el;
  }
}
