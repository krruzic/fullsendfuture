// The tag picker / on-screen keyboard as a broadcast panel (src/tags/entry.ts has the logic): drawn over a car
// select column (the seat picks who's driving) or in the records screen (new tag, rename). Mouse: click a row or a
// key. Re-renders only when its state changes.
import { KEYS, KEY_COLS, TagEntry } from "../tags/entry.ts";
import { TAG_MAX } from "../tags/book.ts";
import { h } from "./dom.ts";
import { uiSound } from "./sfx.ts";

const LIST_ROWS = 7;

export class TagEntryView {
  readonly el = h("div", "tagentry");
  private key = "";
  /** Set by a click; read (and cleared) by the owner's update. */
  clicked: ReturnType<TagEntry["update"]> = null;

  constructor(
    public entry: TagEntry,
    private title = "Who's driving?",
  ) {}

  render(prompts: Node[] = []): void {
    const e = this.entry;
    const k = JSON.stringify([e.mode, e.focus, e.text, e.key, e.error, e.rows.length]);
    if (k === this.key) return;
    this.key = k;
    if (e.mode === "list") {
      const top = Math.max(0, Math.min(e.focus - Math.floor(LIST_ROWS / 2), e.rows.length - LIST_ROWS));
      this.el.replaceChildren(
        h("div", "th", this.title),
        h(
          "div",
          "tl",
          ...e.rows.slice(top, top + LIST_ROWS).map((r, j) => {
            const i = top + j;
            const row = h(
              "div",
              `tr${i === e.focus ? " sel" : ""}${r.taken ? " taken" : ""}${r.id === "+" ? " new" : ""}${r.id === null ? " guest" : ""}`,
              h("b", "", r.label),
              h("i", "", r.taken ? "IN USE" : r.sub),
            );
            row.addEventListener("click", () => {
              e.focus = i;
              this.clicked = e.update({ dx: 0, dy: 0, confirm: true, back: false }, uiSound);
            });
            return row;
          }),
        ),
        h("div", "tp", ...prompts),
      );
      return;
    }
    const caret = e.text.length < TAG_MAX ? h("span", "caret") : null;
    const grid = h("div", { class: "kb", style: `grid-template-columns:repeat(${KEY_COLS},1fr)` });
    for (const c of TagEntry.cells()) {
      const on = KEYS[e.key] === c.k && (c.k.length > 1 || e.key === c.at);
      const cell = h(
        "div",
        {
          class: `key${on ? " sel" : ""}${c.k.length > 1 ? ` w ${c.k.toLowerCase()}` : ""}`,
          style: `grid-column:span ${c.span}`,
        },
        c.k === "SPACE" ? "␣" : c.k,
      );
      cell.addEventListener("click", () => (this.clicked = e.press(c.at, uiSound)));
      grid.append(cell);
    }
    this.el.replaceChildren(
      h("div", "th", e.renaming ? "Rename tag" : "New tag"),
      h("div", "tx", h("b", "", e.text), caret, h("i", "", `${e.text.length}/${TAG_MAX}`)),
      h("div", "te", e.error),
      grid,
      h("div", "tp", ...prompts),
    );
  }

  /** The result of a click since the last call. */
  take(): ReturnType<TagEntry["update"]> {
    const r = this.clicked;
    this.clicked = null;
    return r;
  }
}
