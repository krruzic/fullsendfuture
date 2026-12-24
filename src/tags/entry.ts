// Picking and typing a tag with a pad (Heroes in a Hurry's name entry, reworked): first a list (the saved tags,
// those another seat has greyed out, NEW TAG, GUEST), then for a new tag or a rename an on-screen keyboard (A-Z,
// - . SPACE, 0-9, DEL, OK; A types, B deletes and backs out when empty, Start finishes). No DOM: the car select and
// the records screen draw it (src/ui/tagEntry.ts) and the tests drive it. update() returns a result once it
// closes: { id } the chosen / new tag (null: guest), or { cancel } when backed out.
import { TAG_MAX, cleanTagName, type TagBook } from "./book.ts";

export const KEY_COLS = 10;
/** The keyboard, row by row; wide keys repeat over the cells they cover. */
export const KEYS = [
  ..."ABCDEFGHIJ",
  ..."KLMNOPQRST",
  ..."UVWXYZ-.",
  "SPACE",
  "SPACE",
  ..."0123456789",
  ...Array(5).fill("DEL"),
  ...Array(5).fill("OK"),
] as string[];
const OK_AT = KEYS.indexOf("OK");

export interface PickRow {
  /** Tag id, "+" (new tag) or null (guest). */
  id: string | null;
  label: string;
  sub: string;
  taken: boolean;
}

export type EntryResult = { id: string | null } | { cancel: true } | { renamed: string };

export interface EntryInput {
  dx: number;
  dy: number;
  confirm: boolean;
  back: boolean;
  /** Start: finish typing. */
  start?: boolean;
}

export type EntrySound = "move" | "select" | "back" | "error" | "change";

export class TagEntry {
  mode: "list" | "type";
  text = "";
  key = 0;
  focus = 0;
  /** What the keyboard is for: a new tag, or renaming this id. */
  renaming: string | null = null;
  /** Why the last OK failed ("TAKEN"), shown under the text. */
  error = "";
  rows: PickRow[] = [];

  constructor(
    private book: TagBook,
    current: string | null,
    taken: ReadonlySet<string>,
    opts: { rename?: string; type?: boolean; guest?: boolean } = {},
  ) {
    for (const id of book.ids()) {
      const t = book.get(id)!;
      const s = t.stats;
      this.rows.push({ id, label: t.name, sub: `${s.wins}W ${s.matches}M`, taken: taken.has(id) && id !== current });
    }
    this.rows.push({ id: "+", label: "NEW TAG", sub: "", taken: false });
    if (opts.guest !== false) this.rows.push({ id: null, label: "GUEST", sub: "NO STATS", taken: false });
    const at = this.rows.findIndex((r) => r.id === current && !r.taken);
    this.focus = at >= 0 ? at : this.rows.length - 1;
    this.mode = opts.rename || opts.type ? "type" : "list";
    if (opts.rename) {
      this.renaming = opts.rename;
      this.text = book.name(opts.rename) ?? "";
      this.key = OK_AT;
    }
  }

  get row(): PickRow {
    return this.rows[this.focus];
  }

  /** Lays the keyboard's wide keys out once: the first cell of each key and how many cells it spans. */
  static cells(): { k: string; at: number; span: number }[] {
    const out: { k: string; at: number; span: number }[] = [];
    KEYS.forEach((k, i) => {
      const prev = i % KEY_COLS ? KEYS[i - 1] : null;
      if (k.length > 1 && prev === k) out[out.length - 1].span++;
      else out.push({ k, at: i, span: 1 });
    });
    return out;
  }

  update(n: EntryInput, sound: (s: EntrySound) => void = () => {}): EntryResult | null {
    return this.mode === "list" ? this.list(n, sound) : this.type(n, sound);
  }

  private list(n: EntryInput, sound: (s: EntrySound) => void): EntryResult | null {
    if (n.dy) {
      this.focus = (this.focus + Math.sign(n.dy) + this.rows.length) % this.rows.length;
      sound("move");
    }
    if (n.back) {
      sound("back");
      return { cancel: true };
    }
    if (!n.confirm) return null;
    const r = this.row;
    if (r.taken) {
      sound("error");
      return null;
    }
    if (r.id === "+") {
      this.mode = "type";
      this.text = "";
      this.key = 0;
      this.error = "";
      sound("select");
      return null;
    }
    sound("select");
    return { id: r.id };
  }

  /** A click on a keyboard cell: types it. */
  press(cell: number, sound: (s: EntrySound) => void = () => {}): EntryResult | null {
    this.key = cell;
    return this.type({ dx: 0, dy: 0, confirm: true, back: false }, sound);
  }

  private type(n: EntryInput, sound: (s: EntrySound) => void): EntryResult | null {
    const rowsN = KEYS.length / KEY_COLS;
    if (n.dx || n.dy) {
      const was = KEYS[this.key];
      let c = this.key % KEY_COLS;
      let r = Math.floor(this.key / KEY_COLS);
      r = (r + Math.sign(n.dy) + rowsN) % rowsN;
      c = (c + Math.sign(n.dx) + KEY_COLS) % KEY_COLS;
      // step over the rest of a wide key
      for (let g = 0; n.dx && was.length > 1 && KEYS[r * KEY_COLS + c] === was && g < KEY_COLS; g++)
        c = (c + Math.sign(n.dx) + KEY_COLS) % KEY_COLS;
      this.key = r * KEY_COLS + c;
      sound("move");
    }
    if (n.back) {
      this.error = "";
      if (this.text) this.text = this.text.slice(0, -1);
      else if (this.renaming) return { cancel: true };
      else this.mode = "list";
      sound("back");
      return null;
    }
    const k = KEYS[this.key];
    if (n.start || (n.confirm && k === "OK")) return this.finish(sound);
    if (!n.confirm) return null;
    this.error = "";
    if (k === "DEL") this.text = this.text.slice(0, -1);
    else if (this.text.length >= TAG_MAX) {
      this.key = OK_AT;
      sound("error");
      return null;
    } else if (k === "SPACE") {
      if (!this.text || this.text.endsWith(" ")) {
        sound("error");
        return null;
      }
      this.text += " ";
    } else this.text += k;
    if (this.text.length >= TAG_MAX) this.key = OK_AT;
    sound("change");
    return null;
  }

  private finish(sound: (s: EntrySound) => void): EntryResult | null {
    const name = cleanTagName(this.text);
    if (!name) {
      this.error = "TYPE A NAME";
      sound("error");
      return null;
    }
    const other = this.book.find(name);
    if (this.renaming) {
      if (other && other !== this.renaming) {
        this.error = "TAKEN";
        sound("error");
        return null;
      }
      this.book.rename(this.renaming, name);
      sound("select");
      return { renamed: this.renaming };
    }
    // an existing tag's name picks that tag, unless another seat has it
    if (other && this.rows.find((r) => r.id === other)?.taken) {
      this.error = "IN USE";
      sound("error");
      return null;
    }
    const id = this.book.add(name);
    if (!id) {
      this.error = "BOOK FULL";
      sound("error");
      return null;
    }
    sound("select");
    return { id };
  }
}
