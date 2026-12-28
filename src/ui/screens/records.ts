// The record book (main menu > Records): every tag down the left (most recently driven first, then NEW TAG and the
// backup rows), the highlighted tag's profile on the right in three pages (LB / RB): THE NUMBERS (matches, wins,
// kills, deaths, K/D, self-wrecks, streak, air and wing time, distance, wheels, favourites, best match), WEAPONS
// (kills, shots, hits and accuracy per weapon) and RIVALS (head-to-head against the other tags). A on a tag:
// rename (the on-screen keyboard) or delete (asks twice). Every weapon fits (two columns); a page longer than its
// panel (many rivals; on a phone, most pages) scrolls: right on the stick / d-pad goes into it, or a finger / wheel. Backups: export downloads the book as JSON (and copies it
// to the clipboard); import takes a file (picker or dropped on the screen) and merges it in.
import type { FrontEnd } from "../frontend.ts";
import { carDef } from "../../sim/cars.ts";
import { TagEntry } from "../../tags/entry.ts";
import { accuracy, favourite, favouriteWeapon, kd, type TagStats } from "../../tags/stats.ts";
import type { Tag } from "../../tags/book.ts";
import { SIGNAL, planEl, weaponImg } from "../broadcast.ts";
import { h, ui } from "../dom.ts";
import { HintBar, type Hint } from "../hints.ts";
import { ListMenu, type Item } from "../list.ts";
import type { Nav, Screen } from "../screen.ts";
import { THING_NAMES } from "../names.ts";
import { ARENA_IDS, ARENA_INFO, WEAPON_NAMES } from "../setup.ts";
import { uiSound } from "../sfx.ts";
import { TagEntryView, entryPrompts } from "../tagEntry.ts";

const PAGES = ["The numbers", "Weapons", "Rivals"];
const ACTIONS = ["Rename", "Delete", "Cancel"];
const WEAPON_ORDER = ["pea", "gatling", "grenade", "missile", "sonic", "mine", "plasma", "rocket", "ram", "crash"];
export const weaponName = (k: string): string => THING_NAMES[k] ?? k.toUpperCase();
const carName = (id: string) => carDef(id)?.name.toUpperCase() ?? id.toUpperCase();
const arenaName = (id: string) => ARENA_INFO[id]?.name ?? id.toUpperCase();

/** 3725 s -> "1H 02M"; 75 -> "1M 15S". */
export function duration(s: number): string {
  const m = Math.floor(s / 60);
  if (m >= 60) return `${Math.floor(m / 60)}H ${String(m % 60).padStart(2, "0")}M`;
  return m ? `${m}M ${String(Math.floor(s % 60)).padStart(2, "0")}S` : `${s.toFixed(1)}S`;
}
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const miles = (m: number) => `${(m / 1609.344).toFixed(1)} MILES`;
const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : "—");
const date = (ms: number) =>
  ms ? new Date(ms).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }).toUpperCase() : "";

export class RecordsScreen implements Screen {
  readonly el = h("div", "records");
  private left = h("div", "rleft");
  private prof = h("div", "prof");
  private tabs = h("div", "rtabs");
  private body = h("div", "rbody");
  private modal = h("div", "rmodal ovl");
  private hints = new HintBar("foot");
  private count = h("div", "lh");
  /** The rivals' rows (a box that scrolls on the desktop; a phone scrolls the whole profile). */
  private vsRows = h("div", "vsrows");
  private vsAt = h("em");
  /** A phone's "more below" lines under the tag list and the profile. */
  private moreL = h("div", "rmore l");
  private moreR = h("div", "rmore");
  /** The stick / d-pad is in the page, scrolling it. */
  private inPage = false;
  private file = h("input", { type: "file", accept: ".json,application/json", style: "display:none" });
  private menu!: ListMenu;
  private ids: string[] = [];
  private page = 0;
  /** The action strip on a tag (index into ACTIONS), or null. */
  private act: number | null = null;
  private armed = false;
  private entry: TagEntryView | null = null;
  private key = "";

  constructor(private fe: FrontEnd) {
    this.el.append(
      h("div", "hd", h("div", "k", "The record book"), h("div", "t", "Records")),
      this.left,
      this.prof,
      this.moreL,
      this.moreR,
      this.modal,
      this.hints.el,
      this.file,
    );
    this.file.addEventListener("change", () => {
      const f = this.file.files?.[0];
      if (f) void f.text().then((t) => this.importText(t));
      this.file.value = "";
    });
    this.el.addEventListener("dragover", (e) => e.preventDefault());
    this.el.addEventListener("drop", (e) => {
      e.preventDefault();
      const f = (e as DragEvent).dataTransfer?.files?.[0];
      if (f) void f.text().then((t) => this.importText(t));
    });
  }

  private get book() {
    return this.fe.tags.book;
  }

  /** The list rebuilt from the book (keeps the cursor on `focus` if given). */
  private build(focus?: string | number): void {
    this.ids = this.book.ids();
    const items: Item[] = this.ids.map((id) => ({
      label: () => this.book.name(id) ?? "",
      value: () => {
        const s = this.book.get(id)?.stats;
        return s ? `${s.wins}W · ${s.matches}M` : "";
      },
      activate: () => this.openActions(),
    }));
    items.push(
      { label: "+ New tag", activate: () => this.openEntry(null), cls: "new" },
      { label: "Export backup", activate: () => this.exportBook(), cls: "io" },
      { label: "Import backup", activate: () => this.file.click(), cls: "io" },
    );
    this.menu = new ListMenu(items, "card tags");
    this.menu.window = 9;
    this.menu.rowH = 64;
    this.menu.onChange = () => {
      this.act = null;
      this.leavePage();
      this.key = "";
    };
    const at = typeof focus === "string" ? this.ids.indexOf(focus) : (focus ?? 0);
    this.menu.index = Math.max(0, Math.min(items.length - 1, at));
    this.menu.render();
    this.left.replaceChildren(this.count, h("div", "win", this.menu.el));
    this.key = "";
  }

  private get pager(): HTMLElement {
    return ui.phone ? this.prof : this.vsRows;
  }

  /** The page on screen is longer than its panel. */
  private get scrolls(): boolean {
    const p = this.pager;
    return !!this.focusId && p.isConnected && p.scrollHeight > p.clientHeight + 2;
  }

  private leavePage(): void {
    this.inPage = false;
    this.prof.scrollTop = this.vsRows.scrollTop = 0;
  }

  private turn(page: number): void {
    this.page = page;
    this.leavePage();
    this.key = "";
  }

  /** What is out of view, and which way. */
  private drawMore(): void {
    const n = this.ids.length;
    const w = this.menu.window;
    const at = this.menu.index;
    const long = !ui.phone && n + 3 > w;
    const t = `${n} tag${n === 1 ? "" : "s"}${long && at < n ? ` · ${at + 1} of ${n}` : ""}${long ? " ▲▼" : ""}`;
    if (this.count.textContent !== t) this.count.textContent = t;
    const way = (e: HTMLElement) => {
      const left = e.scrollHeight - e.clientHeight;
      if (left <= 2) return "";
      return e.scrollTop < left - 4 ? "▼ more" : "▲ back to the top";
    };
    if (ui.phone) {
      for (const [m, e] of [
        [this.moreL, this.left],
        [this.moreR, this.prof],
      ]) {
        const s = way(e);
        if (m.textContent !== s) m.textContent = s;
      }
    } else if (this.vsRows.isConnected) {
      const rows = this.vsRows.childElementCount;
      const rh = this.vsRows.scrollHeight / Math.max(1, rows);
      const a = Math.round(this.vsRows.scrollTop / rh);
      const b = Math.min(rows, a + Math.round(this.vsRows.clientHeight / rh));
      const s = this.scrolls ? `${a + 1}–${b} of ${rows} ${a ? "▲" : ""}${b < rows ? "▼" : ""}` : "";
      if (this.vsAt.textContent !== s) this.vsAt.textContent = s;
    }
    this.prof.classList.toggle("inpage", this.inPage);
  }

  private drawHints(): void {
    const row = this.menu.index - this.ids.length;
    const hints: Hint[] =
      this.act !== null
        ? [
            ["x", "choose"],
            ["ok", ACTIONS[this.act] === "Delete" ? (this.armed ? "really delete" : "delete") : ACTIONS[this.act]],
            ["back", "cancel"],
          ]
        : this.inPage
          ? [
              ["y", "scroll"],
              [["prev", "next"], "page"],
              ["back", "back to the tags"],
            ]
          : row < 0
            ? [
                ["ok", "rename or delete"],
                [["prev", "next"], "page"],
                ...(this.scrolls ? [["right", "scroll the page"] as Hint] : []),
                ["back", "back"],
              ]
            : [
                ["ok", ["new tag", "save the file", "pick a file"][row]],
                ["back", "back"],
              ];
    this.hints.set(this.fe, hints, row === 2 ? "Or drop a backup file anywhere here" : "");
  }

  private get focusId(): string | null {
    return this.ids[this.menu.index] ?? null;
  }

  private openActions(): void {
    if (!this.focusId) return;
    this.act = 0;
    this.armed = false;
    this.key = "";
  }

  private openEntry(rename: string | null): void {
    const e = new TagEntry(this.book, null, new Set(), rename ? { rename } : { type: true, guest: false });
    this.entry = new TagEntryView(e, rename ? "Rename tag" : "New tag");
    this.modal.replaceChildren(this.entry.el);
    this.modal.classList.add("on");
  }

  private closeEntry(focus?: string): void {
    this.entry = null;
    this.modal.classList.remove("on");
    this.modal.replaceChildren();
    this.build(focus ?? this.focusId ?? 0);
  }

  private exportBook(): void {
    const json = this.book.export();
    const d = new Date();
    const name = `fullsendfuture-tags-${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}.json`;
    try {
      const url = URL.createObjectURL(new Blob([json], { type: "application/json" }));
      const a = h("a", { href: url, download: name });
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
    } catch {
      // no downloads here: the clipboard copy still works
    }
    void navigator.clipboard?.writeText(json).catch(() => {});
    this.fe.toast(`BACKUP SAVED: ${name}`);
  }

  private importText(text: string): void {
    const r = this.book.import(text);
    if (!r.ok) {
      uiSound("error");
      this.fe.toast(`IMPORT FAILED: ${r.error}`);
      return;
    }
    uiSound("ready");
    this.fe.toast(`IMPORTED · ${r.added} NEW TAG${r.added === 1 ? "" : "S"}`);
    this.build(this.focusId ?? 0);
  }

  enter(): void {
    const fe = this.fe;
    fe.resumeAttract();
    fe.backdrop("live", 1);
    fe.setAccent(SIGNAL);
    fe.segment("SEG 07", "THE RECORD BOOK");
    fe.ticker.show(true);
    fe.ticker.set("RECORDS", [
      "Tags keep their stats: pick yours on the car select",
      "Guests and CPU cars aren't recorded",
      { brand: "kronodyne" },
      "Stats by Kronodyne: engineered beyond time",
    ]);
    this.turn(0);
    this.act = null;
    this.entry = null;
    this.modal.classList.remove("on");
    this.build(0);
  }

  update(_dt: number, n: Nav): void {
    const fe = this.fe;
    if (this.entry) {
      const e = this.entry;
      const r =
        e.take() ??
        e.entry.update(
          { dx: n.dx, dy: n.dy, confirm: n.confirm, back: n.back, start: n.start && !n.pressed.ok },
          uiSound,
        );
      e.render(entryPrompts(fe, e.entry));
      if (r) {
        if ("cancel" in r) this.closeEntry();
        else if ("renamed" in r) {
          fe.toast(`RENAMED: ${this.book.name(r.renamed)}`);
          this.closeEntry(r.renamed);
        } else if (r.id) {
          fe.toast(`NEW TAG: ${this.book.name(r.id)}`);
          this.closeEntry(r.id);
        } else this.closeEntry();
      }
      return;
    }
    if (this.focusId && (n.pressed.prev || n.pressed.next)) {
      this.turn((this.page + (n.pressed.next ? 1 : -1) + PAGES.length) % PAGES.length);
      uiSound("change");
    }
    if (this.act !== null) {
      if (n.back) {
        this.act = null;
        uiSound("back");
      } else if (n.dx) {
        this.act = (this.act + n.dx + ACTIONS.length) % ACTIONS.length;
        this.armed = false;
        uiSound("move");
      } else if (n.dy) {
        this.act = null;
        this.menu.input({ dx: 0, dy: n.dy, confirm: false });
      } else if (n.confirm) this.doAction(this.act);
      this.key = this.key && this.act === null ? "" : this.key;
      this.draw();
      return;
    }
    if (this.inPage) {
      if (n.back || n.dx < 0) {
        this.leavePage();
        uiSound("back");
      } else if (n.dy) {
        const p = this.pager;
        const was = p.scrollTop;
        p.scrollTop += n.dy * (ui.phone ? 48 : p.scrollHeight / Math.max(1, p.childElementCount));
        if (Math.abs(p.scrollTop - was) > 1) uiSound("move");
      }
      return this.draw();
    }
    if (n.back) {
      uiSound("back");
      return fe.go("main");
    }
    if (n.dx > 0 && this.scrolls) {
      this.inPage = true;
      uiSound("move");
      return this.draw();
    }
    this.menu.input({ dx: 0, dy: n.dy, confirm: n.confirm });
    this.draw();
  }

  private doAction(a: number): void {
    const id = this.focusId;
    if (!id) return;
    if (ACTIONS[a] === "Rename") {
      uiSound("select");
      this.act = null;
      this.openEntry(id);
    } else if (ACTIONS[a] === "Delete") {
      if (!this.armed) {
        this.armed = true;
        uiSound("error");
        this.key = "";
        return;
      }
      const name = this.book.name(id);
      this.book.remove(id);
      this.fe.tags.lineup = this.fe.tags.lineup.map((t) => (t === id ? null : t));
      uiSound("back");
      this.fe.toast(`DELETED: ${name}`);
      this.act = null;
      this.build(this.menu.index);
    } else {
      this.act = null;
      uiSound("back");
    }
    this.key = "";
  }

  private draw(): void {
    this.drawPage();
    this.drawMore();
    this.drawHints();
  }

  private drawPage(): void {
    const id = this.focusId;
    const key = JSON.stringify([id, this.page, this.act, this.armed, id ? this.book.get(id)?.name : null]);
    if (key === this.key) return;
    this.key = key;
    const tag = this.book.get(id);
    if (!tag || !id) {
      const row = this.menu.index - this.ids.length;
      const lines = [
        ["New tag", "Make a tag here, or with NEW TAG on the car select. A tag keeps your car, paint and stats."],
        ["Export backup", "Saves every tag and its stats as a JSON file (and copies it to the clipboard)."],
        [
          "Import backup",
          "Merges a backup file in. Tags already here keep their stats unless the file has the same tag.",
        ],
      ][Math.max(0, row)] ?? ["", ""];
      this.prof.replaceChildren(
        h("div", "pname empty", this.ids.length ? lines[0] : "No tags yet"),
        h(
          "div",
          "pnote",
          this.ids.length ? lines[1] : "Pick NEW TAG on the car select, or here. Guests and CPU cars play unrecorded.",
        ),
      );
      return;
    }
    const s = tag.stats;
    const actions =
      this.act === null
        ? null
        : h(
            "div",
            "pact",
            ...ACTIONS.map((a, i) =>
              h(
                "span",
                {
                  class: `${i === this.act ? "sel" : ""}${a === "Delete" && this.armed ? " armed" : ""}`,
                  // (a tap / click does it: Delete asks once more)
                  onclick: () => {
                    if (this.act !== i) this.armed = false;
                    this.act = i;
                    this.doAction(i);
                    this.draw();
                  },
                },
                a === "Delete" && this.armed && i === this.act ? "Really delete?" : a,
              ),
            ),
          );
    this.tabs.replaceChildren(
      ...PAGES.map((p, i) => {
        const t = h(
          "div",
          `tab${i === this.page ? " sel" : ""}`,
          h("i", "", String(i + 1).padStart(2, "0")),
          h("b", "", p),
        );
        t.addEventListener("click", () => {
          this.turn(i);
          this.draw();
        });
        return t;
      }),
    );
    const body = [this.numbers, this.weapons, this.rivals][this.page].call(this, tag, s);
    this.body.replaceChildren(...body);
    this.prof.replaceChildren(
      h(
        "div",
        "ptop",
        h("div", "pname", tag.name),
        h(
          "div",
          "psub",
          s.matches
            ? `${s.matches} match${s.matches === 1 ? "" : "es"} · since ${date(tag.made)} · last ${date(tag.last)}`
            : `Made ${date(tag.made)} · no battles yet`,
        ),
      ),
      actions ?? h("span"),
      this.tabs,
      this.body,
    );
  }

  private numbers(tag: Tag, s: TagStats): Node[] {
    const big = (k: string, v: string, hot = false) =>
      h("div", `big${hot ? " hot" : ""}`, h("i", "", k), h("b", "", v));
    const fact = (k: string, v: string) => h("div", "fact", h("i", "", k), h("b", "", v));
    const fc = favourite(s.cars);
    const fa = favourite(s.arenas);
    const fw = favouriteWeapon(s);
    const fav = (k: string, v: string, sub: string, pic: Node | null) =>
      h("div", "fav", pic, h("i", "", k), h("b", "", v), h("span", "", sub));
    const b = s.best;
    return [
      h(
        "div",
        "bigs",
        big("Matches", String(s.matches)),
        big("Wins", String(s.wins), true),
        big("Win rate", pct(s.wins, s.matches)),
        big("Kills", String(s.kills)),
        big("Deaths", String(s.deaths)),
        big("K / D", kd(s).toFixed(2), true),
      ),
      h(
        "div",
        "facts",
        fact("Self-wrecks", String(s.suicides)),
        fact("Best streak", `${s.streak} KILL${s.streak === 1 ? "" : "S"}`),
        fact("Points", String(s.score)),
        fact("Wheels lost", String(s.wheels)),
        fact("Airtime", duration(s.air)),
        fact("Wing time", duration(s.glide)),
        fact("Distance", miles(s.dist)),
        fact("Time driven", duration(s.time)),
      ),
      h(
        "div",
        "favs",
        fav("Favourite car", fc ? carName(fc) : "—", fc ? plural(s.cars[fc], "match", "matches") : "", null),
        fav(
          "Favourite arena",
          fa ? arenaName(fa) : "—",
          fa ? plural(s.arenas[fa], "match", "matches") : "",
          fa && ARENA_IDS.includes(fa) ? planEl(ARENA_IDS.indexOf(fa), "var(--paper)", "plan fplan") : null,
        ),
        fav(
          "Favourite weapon",
          fw ? weaponName(fw) : "—",
          fw ? plural(s.weapons[fw].kills, "kill", "kills") : "",
          fw && fw in WEAPON_NAMES ? weaponImg(fw) : null,
        ),
      ),
      h(
        "div",
        "best",
        h("i", "", "Best match"),
        b
          ? h(
              "b",
              "",
              `${plural(b.kills, "kill", "kills")} · ${plural(b.deaths, "death", "deaths")} · ${b.won ? "won" : "lost"} · ${carName(b.car)} · ${arenaName(b.arena)}${b.at ? ` · ${date(b.at)}` : ""}`,
            )
          : h("b", "", "Still to come"),
        s.gun.matches
          ? h(
              "span",
              "",
              `Gun Game: best rung ${s.gun.rung}, ${plural(s.gun.wins, "win", "wins")} in ${plural(s.gun.matches, "match", "matches")}`,
            )
          : null,
        tag.setup ? h("span", "", `Garage: ${carName(tag.setup.car)}, ${tag.setup.zones[0]} paint`) : null,
      ),
    ];
  }

  private weapons(_tag: Tag, s: TagStats): Node[] {
    const kinds = WEAPON_ORDER.filter((k) => s.weapons[k]).concat(
      Object.keys(s.weapons).filter((k) => !WEAPON_ORDER.includes(k)),
    );
    if (!kinds.length) return [h("div", "pnote", "No shots fired yet.")];
    const head = () =>
      h("div", "wr wh", h("span"), ...["Weapon", "Kills", "Shots", "Hits", "Hit %"].map((t) => h("span", "", t)));
    const row = (k: string) => {
      const w = s.weapons[k];
      return h(
        "div",
        "wr",
        k in WEAPON_NAMES ? weaponImg(k) : h("span", "noimg", k === "crash" ? "⟶" : "•"),
        h("b", "", weaponName(k)),
        h("span", "kl", String(w.kills)),
        h("span", "sh", k === "crash" || k === "ram" ? "—" : String(w.shots)),
        h("span", "ht", String(w.hits)),
        h("span", "acc", w.shots ? `${Math.round(accuracy(w) * 100)}%` : "—"),
      );
    };
    const half = Math.max(5, Math.ceil(kinds.length / 2));
    const cols = [kinds.slice(0, half), kinds.slice(half)].filter((c) => c.length);
    return [h("div", `wcols${half > 5 ? "" : " few"}`, ...cols.map((c) => h("div", "wt arms", head(), ...c.map(row))))];
  }

  private rivals(tag: Tag, s: TagStats): Node[] {
    const rows = Object.entries(s.vs)
      .filter(([id]) => this.book.get(id))
      .sort((a, b) => b[1].matches - a[1].matches);
    if (!rows.length)
      return [h("div", "pnote", `${tag.name} hasn't met another tag yet. Guests and CPU cars don't count.`)];
    const nem = [...rows].sort((a, b) => b[1].deaths - a[1].deaths)[0];
    const prey = [...rows].sort((a, b) => b[1].kills - a[1].kills)[0];
    this.vsRows.replaceChildren(
      ...rows.map(([id, v]) =>
        h(
          "div",
          "wr",
          h("b", "", this.book.name(id) ?? ""),
          h("span", "", String(v.matches)),
          h("span", v.wins > v.losses ? "up" : v.wins < v.losses ? "down" : "", `${v.wins}–${v.losses}`),
          h("span", "", String(v.kills)),
          h("span", "", String(v.deaths)),
          h("span", "", kd(v).toFixed(2)),
        ),
      ),
    );
    return [
      h(
        "div",
        "favs two",
        h(
          "div",
          "fav",
          h("i", "", "Nemesis"),
          h("b", "", nem[1].deaths ? this.book.name(nem[0])! : "—"),
          h("span", "", nem[1].deaths ? `destroyed ${tag.name} ${plural(nem[1].deaths, "time", "times")}` : ""),
        ),
        h(
          "div",
          "fav",
          h("i", "", "Favourite target"),
          h("b", "", prey[1].kills ? this.book.name(prey[0])! : "—"),
          h("span", "", prey[1].kills ? plural(prey[1].kills, "kill", "kills") : ""),
        ),
      ),
      h(
        "div",
        "wt vs",
        h(
          "div",
          "wr wh",
          h("span", "", "Rival", this.vsAt),
          h("span", "", "Met"),
          h("span", "", "W – L"),
          h("span", "", "Kills"),
          h("span", "", "Deaths"),
          h("span", "", "K / D"),
        ),
        this.vsRows,
      ),
    ];
  }
}
