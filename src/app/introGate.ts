// The opening online (src/ui/scenes.ts, src/ui/online.ts). Its length in ticks is in the battle's spec (`intro`, the
// host's option), so it is the same on every machine. The lockstep runs from the start as ever; for that many ticks the
// World is not stepped, on any of them, and a rejoin's replay drops the same ones. A skip travels as a command, so
// it ends the opening on the same tick for everybody. The World's own ticks are what they are without it. No DOM.
import type { Command } from "../sim/world.ts";

/** A driver's wish to skip: both shifts at once, which no hand makes. */
export const skipOf = (c: Command): Command => ({ ...c, shiftUp: true, shiftDown: true });
const isSkip = (c: Command | undefined): boolean => !!c?.shiftUp && !!c.shiftDown;

/** Ticks after the opening in which a late wish to skip may still arrive (net.ts DELAY.max, and some). */
const TAIL = 30;

export class Gate {
  /** Ticks of the opening still to go. */
  left: number;
  private tail = 0;

  constructor(readonly total: number) {
    this.left = Math.max(0, Math.min(600, Math.floor(total)));
  }

  /** One lockstep tick: the commands the World steps on, or null while the opening is on. */
  pass(cmds: Command[]): Command[] | null {
    if (this.left > 0) {
      this.left = cmds.some(isSkip) ? 0 : this.left - 1;
      if (!this.left) this.tail = TAIL;
      return null;
    }
    if (this.tail <= 0) return cmds;
    this.tail--;
    return cmds.some(isSkip) ? cmds.map((c) => (isSkip(c) ? { ...c, shiftUp: false, shiftDown: false } : c)) : cmds;
  }
}
