// The rulebook (battle setup -> RULEBOOK, WEAPONS): every rule, grouped (PRESETS, MATCH, WEAPONS, CARS,
// PHYSICS, CHAOS) down the left, the group's rows as a big card in the middle, what the selected one does on the
// right, readable from the sofa. LB / RB (or the group list) changes group, up / down picks a row, left / right
// changes it, A toggles / puts a preset on air, B goes back to the venue. Rules that don't matter with the current
// ones grey out; clashes are listed (and the venue won't start until they're fixed). The rules come from
// src/ui/mutators.ts (the GAMEPLAY schema, src/sim/rules.ts, or the setup's own); everything saves at once.
// On a phone (src/ui/phone.css): the groups are a strip of chips, the presets chips too, the rules a scrolling list
// with switches and steppers, and a FIND box filters every rule by name or description.
import type { FrontEnd } from "../frontend.ts";
import { h, ui } from "../dom.ts";
import { HintBar, type Hint } from "../hints.ts";
import { ListMenu, type Item } from "../list.ts";
import { Book, GROUPS, formatValue, stepEntry, type RuleEntry } from "../mutators.ts";
import { schemaSources } from "../rulesSchema.ts";
import type { Nav } from "../screen.ts";
import { uiSound } from "../sfx.ts";

type Tab = "PRESETS" | (typeof GROUPS)[number];

/** The rules bound to the front end's save. */
export function makeBook(fe: FrontEnd): Book {
  return new Book(() => fe.save, schemaSources());
}

/** The match card's RULEBOOK value: the preset we're on, the one rule that is on, or how many differ. */
export function rulesSummary(book: Book): string {
  const p = book.current();
  if (book.problems().length) return "! CLASH";
  if (p) return p.name;
  const on = book.summary();
  return on.length === 1 && on[0].length <= 20 ? on[0] : `CUSTOM · ${on.length}`;
}

export class Rulebook {
  readonly el = h("div", "rulebook ovl");
  open = false;
  /** Called when the rulebook closes (the venue puts its ticker back). */
  onClose: (() => void) | null = null;
  private tab: Tab = "PRESETS";
  private tabsEl = h("div", "groups");
  private body = h("div", "rbody");
  private count = h("div", "count");
  private sideT = h("div", "t ml");
  private sideD = h("div", "d ml");
  private sideF = h("div", "f");
  private warn = h("div", "warn");
  private hints = new HintBar("foot");
  private menu: ListMenu | null = null;
  private rows: RuleEntry[] = [];
  /** A phone's FIND box: rules whose name or description has the text, from every group. */
  private find = h("input", {
    class: "find",
    type: "search",
    placeholder: "FIND A RULE",
    enterkeyhint: "search",
    autocomplete: "off",
    autocapitalize: "off",
    spellcheck: "false",
  });
  private query = "";

  constructor(
    private fe: FrontEnd,
    public book: Book,
    private onChange: () => void,
  ) {
    this.el.append(
      h("div", "hd", h("div", "k", "Bend them, break them"), h("div", "t", "Rulebook"), this.count),
      this.tabsEl,
      this.body,
      h("div", "rside", h("div", "k", "What it does"), this.sideT, this.sideD, this.sideF, this.warn),
      this.hints.el,
    );
    if (ui.phone) {
      this.el.append(this.find);
      this.find.addEventListener("input", () => {
        this.query = this.find.value.trim().toLowerCase();
        this.build();
      });
      // (typing here must not drive the menus or seat a keyboard half)
      const typing = (on: boolean) => {
        fe.input.keyboardEnabled = !on;
        fe.input.keyboard.typing = on;
      };
      this.find.addEventListener("focus", () => typing(true));
      this.find.addEventListener("blur", () => typing(false));
      this.find.addEventListener("keydown", (e) => e.key === "Enter" && this.find.blur());
    }
  }

  private tabs(): Tab[] {
    return ["PRESETS", ...GROUPS.filter((g) => this.book.entries.some((e) => e.group === g))];
  }

  show(on: boolean, tab: Tab = "PRESETS"): void {
    this.open = on;
    this.el.classList.toggle("on", on);
    this.query = this.find.value = "";
    if (!on) this.find.blur();
    if (on) {
      this.tab = this.tabs().includes(tab) ? tab : "PRESETS";
      this.build();
      this.fe.ticker.set("RULEBOOK", [
        "Greyed out: another rule has the last word",
        { brand: "razorbolt" },
        "Razorbolt: sharpen your reflexes",
      ]);
    }
    uiSound(on ? "open" : "close");
    if (!on) this.onClose?.();
  }

  private changed(): void {
    this.fe.persist();
    this.onChange();
    this.menu?.render();
    this.refresh();
  }

  private build(): void {
    const b = this.book;
    const items: Item[] = [];
    this.rows = [];
    const q = this.query;
    if (q) {
      for (const e of b.entries.filter((x) => `${x.name} ${x.group} ${x.desc}`.toLowerCase().includes(q))) {
        this.rows.push(e);
        items.push(this.ruleItem(e));
      }
    } else if (this.tab === "PRESETS")
      for (const p of b.presets)
        items.push({
          label: p.name,
          value: () => (b.current()?.id === p.id ? "ON AIR" : "APPLY"),
          activate: () => {
            b.applyPreset(p);
            uiSound("ready");
            this.changed();
          },
          cls: "preset",
        });
    else
      for (const e of b.entries.filter((x) => x.group === this.tab)) {
        this.rows.push(e);
        items.push(this.ruleItem(e));
      }
    this.menu = new ListMenu(items, "card rules", { numbered: true });
    this.menu.window = 10;
    this.menu.rowH = 64;
    this.menu.onChange = () => this.refresh();
    this.body.replaceChildren(this.menu.el);
    this.refresh();
  }

  private ruleItem(e: RuleEntry): Item {
    return {
      label: e.name,
      value: () => this.book.whyOff(e) || formatValue(e, e.get()),
      toggle: e.type === "bool" ? () => !!e.get() : undefined,
      change: (dx) => {
        if (!stepEntry(e, dx)) return false;
        this.changed();
      },
      off: () => !this.book.active(e),
    };
  }

  private refresh(): void {
    const b = this.book;
    this.tabsEl.replaceChildren(
      ...this.tabs().map((t) => {
        const list = b.entries.filter((e) => e.group === t);
        const n = list.filter((e) => b.changed(e)).length;
        const sub =
          t === "PRESETS"
            ? `${b.presets.length} · ${b.current()?.name ?? "CUSTOM"}`
            : n
              ? `${n} changed`
              : `${b.rules(t)} rules`;
        const el = h("div", `g${t === this.tab && !this.query ? " sel" : ""}`, h("b", "", t), h("i", "", sub));
        el.addEventListener("click", () => {
          this.query = this.find.value = "";
          this.tab = t;
          this.build();
        });
        return el;
      }),
    );
    const ch = b.summary().length;
    this.count.textContent = `${b.rules()} rules · ${ch} changed`;
    if (this.menu && (this.tab !== "PRESETS" || this.query))
      this.rows.forEach((e, i) => this.menu!.el.children[i]?.classList.toggle("changed", b.changed(e)));
    this.describe();
  }

  private describe(): void {
    const m = this.menu;
    if (!m) return;
    const b = this.book;
    const i = m.index;
    if (this.query && !this.rows.length) {
      this.sideT.textContent = "Nothing found";
      this.sideD.textContent = "No rule has that in its name or description.";
      this.sideF.replaceChildren();
      return;
    }
    if (this.tab === "PRESETS" && !this.query) {
      const p = b.presets[i];
      if (!p) return;
      this.sideT.textContent = p.name;
      this.sideD.textContent = p.desc;
      const ch = b.presetChanges(p);
      this.sideF.replaceChildren(
        h("i", "", ch.length ? "Puts on air" : "Everything at its default"),
        h("div", "chips", ...ch.map((c) => h("span", "", c))),
      );
    } else {
      const e = this.rows[i];
      if (!e) return;
      this.sideT.textContent = e.name;
      const opt = e.type === "choice" ? e.choices?.find((c) => c.value === e.get()) : undefined;
      this.sideD.textContent = [e.desc, opt?.desc].filter(Boolean).join(" ") || "—";
      const range =
        e.type === "number"
          ? `${formatValue(e, e.min ?? 0)} – ${formatValue(e, e.max ?? 0)}`
          : e.type === "choice"
            ? (e.choices ?? []).map((c) => c.name).join(" · ")
            : "On / off";
      this.sideF.replaceChildren(
        h("i", "", "Default"),
        h("span", "", formatValue(e, e.def)),
        h("i", "", e.type === "choice" ? "Choices" : "Range"),
        h("span", "", range),
        ...(b.active(e)
          ? []
          : [h("i", "", "Not in play"), h("span", "", b.whyOff(e) || "Another rule has to be on first")]),
      );
    }
    const pr = b.problems();
    this.warn.replaceChildren(
      ...(pr.length ? [h("i", "", "Can't start"), ...pr.map((p) => h("span", "", p.why))] : []),
    );
  }

  /** This frame's input while open. */
  update(n: Nav): void {
    const it = this.menu?.cur.item;
    const row: Hint[] = !it
      ? []
      : it.activate
        ? [["ok", "put on air"]]
        : it.toggle
          ? [[["x", "ok"], it.toggle() ? "off" : "on"]]
          : [["x", "change"]];
    this.hints.set(this.fe, [...row, [["prev", "next"], "group"], ["back", "match card"]]);
    if (n.back) {
      uiSound("back");
      this.show(false);
      return;
    }
    if (n.pressed.prev || n.pressed.next) {
      const tabs = this.tabs();
      const k = tabs.indexOf(this.tab);
      this.tab = tabs[(k + (n.pressed.next ? 1 : -1) + tabs.length) % tabs.length];
      uiSound("change");
      this.build();
      return;
    }
    this.menu?.input(n);
  }
}
