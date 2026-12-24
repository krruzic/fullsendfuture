// A vertical list of broadcast rows (the rundown, the match card, the options): an optional number, the label, a
// value that steps with left / right, an optional note; the selected row is the white "on air" slab that wipes in
// from the left. Rows hide and grey out; the mouse selects a row and the left / right halves of a value step it.
// By touch (#fe.touch) a value's target is the row's whole right side: its left half steps down, its right half up
// (the value cell itself is a few millimetres wide on a phone). The cursor logic (ListCursor) has no DOM so the
// tests drive it. On a phone (ui.phone, src/ui/phone.css) the list scrolls natively and a row with a value has real
// buttons: a ◂ ▸ pair round the value, or a switch for an on / off row.
import { h, ui } from "./dom.ts";
import { uiSound } from "./sfx.ts";
import { ListCursor, type Item } from "./cursor.ts";

export { ListCursor, type Item };

/** Shows a value (text or node) in a cell. */
export function showValue(cell: Element, val: string | Node): void {
  if (typeof val === "string") {
    if (cell.childElementCount || cell.textContent !== val) cell.textContent = val;
  } else if (cell.firstChild !== val) cell.replaceChildren(val);
}

export class ListMenu {
  readonly el: HTMLDivElement;
  readonly cur: ListCursor;
  private rowEls: HTMLDivElement[] = [];
  /** Called whenever the cursor moves or a value changes. */
  onChange: (() => void) | null = null;
  /** Rows shown at once (0: all); the list scrolls to keep the cursor in view. */
  window = 0;
  rowH = 64;

  constructor(
    items: Item[],
    cls = "",
    private opts: { numbered?: boolean; sounds?: boolean } = {},
  ) {
    this.cur = new ListCursor(items);
    this.el = h("div", `rl ${cls}`);
    items.forEach((it, i) => {
      const val = h("span", "v");
      const row = h(
        "div",
        `r ${it.value ? "" : "single "}${it.change ? "chg " : ""}${it.cls ?? ""}`,
        opts.numbered ? h("span", "n", String(i + 1).padStart(2, "0")) : null,
        h("span", "l"),
        it.value ? val : null,
        it.note ? h("span", "d") : null,
      );
      if (ui.phone && it.change) {
        const btn = (cls: string, text: string, dx: number) =>
          h(
            "span",
            {
              class: cls,
              onclick: (e: Event) => {
                e.stopPropagation();
                if (!this.cur.usable(i)) return;
                this.cur.index = i;
                this.step(dx);
              },
            },
            text,
          );
        if (it.toggle) row.append(btn("sw", "", 1));
        else {
          val.before(btn("st dn", "◂", -1));
          val.after(btn("st up", "▸", 1));
        }
      }
      if (!ui.phone)
        val.addEventListener("click", (e) => {
          if (row.closest("#fe.touch")) return;
          e.stopPropagation();
          if (!this.cur.usable(i)) return;
          this.cur.index = i;
          const r = val.getBoundingClientRect();
          const x = ((e as MouseEvent).clientX - r.left) / r.width;
          if (it.activate && x > 0.3 && x < 0.7) this.ok();
          else this.step(x < 0.5 ? -1 : 1);
          this.render();
        });
      row.addEventListener("click", (e) => {
        if (!this.cur.usable(i)) return;
        this.cur.index = i;
        const r = row.getBoundingClientRect();
        const x = ((e as MouseEvent).clientX - r.left) / Math.max(1, r.width);
        if (ui.phone) {
          // (a phone: the row selects, or does its one thing; values have their own buttons)
          if (it.toggle) this.step(1);
          else if (it.change) this.onChange?.();
          else if (it.activate) this.ok();
        } else if (it.change && row.closest("#fe.touch") && (!it.activate || x > 0.55)) {
          if (x > 0.55) this.step(x < 0.775 ? -1 : 1);
          else this.onChange?.();
        } else if (it.activate) this.ok();
        else if (it.change) this.step(1);
        else this.onChange?.();
        this.render();
      });
      row.addEventListener("mouseenter", () => {
        if (this.cur.usable(i) && this.cur.index !== i) {
          this.cur.index = i;
          this.sound("move");
          this.onChange?.();
          this.render();
        }
      });
      this.rowEls.push(row);
      this.el.append(row);
    });
    this.cur.settle();
    this.render();
  }

  private sound(n: Parameters<typeof uiSound>[0]): void {
    if (this.opts.sounds !== false) uiSound(n);
  }

  get index(): number {
    return this.cur.index;
  }

  set index(i: number) {
    this.cur.index = i;
    this.cur.settle();
  }

  private step(dx: number): void {
    const it = this.cur.item;
    if (!it?.change) return;
    if (it.change(dx) !== false) {
      this.sound("change");
      this.onChange?.();
    } else this.sound("error");
    this.render();
  }

  private ok(): void {
    const it = this.cur.item;
    if (it?.activate) {
      this.sound("select");
      it.activate();
    } else if (it?.change) this.step(1);
  }

  /** Menu input for this frame; true if it did something. */
  input(n: { dx: number; dy: number; confirm: boolean }): boolean {
    let did = false;
    if (n.dy && this.cur.move(n.dy)) {
      this.sound("move");
      this.onChange?.();
      did = true;
    }
    if (n.dx && this.cur.item?.change) {
      this.step(n.dx);
      did = true;
    }
    if (n.confirm) {
      this.ok();
      did = true;
    }
    if (did) this.render();
    if (did && ui.phone) this.rowEls[this.cur.index]?.scrollIntoView({ block: "nearest" });
    return did;
  }

  render(): void {
    const sel = this.cur.index;
    this.cur.items.forEach((it, i) => {
      const row = this.rowEls[i];
      const hidden = !!it.hidden?.();
      row.style.display = hidden ? "none" : "";
      if (hidden) return;
      row.classList.toggle("sel", i === sel);
      row.classList.toggle("off", !!it.off?.());
      const lab = row.querySelector(".l")!;
      const text = typeof it.label === "function" ? it.label() : it.label;
      if (lab.textContent !== text) lab.textContent = text;
      if (it.value) showValue(row.querySelector(".v")!, it.value());
      if (ui.phone && it.toggle) row.querySelector(".sw")?.classList.toggle("on", it.toggle());
      if (it.note) {
        const d = row.querySelector(".d")!;
        const t = it.note();
        if (d.textContent !== t) d.textContent = t;
      }
    });
    if (this.window && !ui.phone) {
      const vis = this.cur.items.flatMap((it, i) => (it.hidden?.() ? [] : [i]));
      const at = vis.indexOf(sel);
      const top = Math.max(0, Math.min(at - 1, vis.length - this.window));
      this.el.style.transform = `translateY(${-top * this.rowH}px)`;
    }
  }
}
