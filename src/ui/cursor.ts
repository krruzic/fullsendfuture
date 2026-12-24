// A menu list's rows and its cursor, with no DOM (the tests drive it): rows can hide or grey out; the cursor skips
// them and wraps.
export interface Item {
  label: string | (() => string);
  /** Two-column row: the value shown on the right (text, or a node such as a colour bar). */
  value?: () => string | Node;
  /** Left / right on the row; return false when nothing changed. */
  change?: (dx: number) => boolean | void;
  activate?: () => void;
  /** An on / off row: its state (a phone draws a switch instead of steppers). */
  toggle?: () => boolean;
  /** A short note shown in the row (the rundown's descriptions). */
  note?: () => string;
  hidden?: () => boolean;
  /** Greyed out (skipped by the cursor). */
  off?: () => boolean;
  cls?: string;
}

const wrap = (i: number, n: number) => ((i % n) + n) % n;

/** The cursor over a list whose rows can hide or grey out; it skips them and wraps. */
export class ListCursor {
  index = 0;
  constructor(public items: Item[]) {}

  usable(i: number): boolean {
    const it = this.items[i];
    return !!it && !it.hidden?.() && !it.off?.();
  }

  /** Moves by dy usable rows (wrapping); returns whether it moved. */
  move(dy: number): boolean {
    if (!dy) return false;
    const n = this.items.length;
    let i = this.index;
    for (let k = 0; k < n; k++) {
      i = wrap(i + Math.sign(dy), n);
      if (this.usable(i)) break;
    }
    if (i === this.index || !this.usable(i)) return false;
    this.index = i;
    return true;
  }

  /** Puts the cursor on a usable row (after rows hide). */
  settle(): void {
    if (!this.usable(this.index)) this.move(1);
  }

  get item(): Item {
    return this.items[this.index];
  }
}
