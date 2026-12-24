// Tonight's venue (battle setup), in two steps (src/ui/setupFlow.ts). STEP 1, pick the stage: the nine arenas as
// a running order down the left (up / down or LB / RB, or a click), the chosen one orbiting in the venue window (CPU
// cars fighting in it: pre-rendered loops, public/ui2/arenas from tools/arenaloops.ts, because building an arena live
// costs 1-3 s of main thread; switching is a class flip, instant), and under it the arena's own colour flooding a
// field with its huge number, name, line and facts; A confirms the stage, B goes back to the rundown. STEP 2, set the
// rules: the match card slides in for that arena (named in its header, locked): FIRST TO, NEGATIVE POINTS, TEAMS,
// WHEEL LOSS, WEAPONS and MUTATORS (both open the rulebook: every rule and mutator with presets,
// src/ui/screens/rulebook.ts), CPU CARS and their skill, then PICK CARS. The card's rule rows are the rulebook's own
// entries. Left / right change a row; A goes on to the car select unless the rules clash; B goes back to the stage.
import type { FrontEnd } from "../frontend.ts";
import { PICKUP_WEAPONS } from "../../sim/tuning.ts";
import { BATTLE_ARENAS } from "../../sim/arenas/battle.ts";
import { ARENA_ACCENT, planEl, sponsorItems, weaponImg } from "../broadcast.ts";
import { fitText, glyphEl, h } from "../dom.ts";
import { ListMenu, type Item } from "../list.ts";
import { formatValue, stepEntry, type Book } from "../mutators.ts";
import type { Nav, Screen } from "../screen.ts";
import { ARENA_IDS, ARENA_INFO } from "../setup.ts";
import { SetupFlow } from "../setupFlow.ts";
import { uiSound } from "../sfx.ts";
import { Rulebook, makeBook, rulesSummary } from "./rulebook.ts";

export class SetupScreen implements Screen {
  readonly el = h("div", "setup");
  private menu: ListMenu;
  private book: Book;
  private venues: HTMLDivElement[] = [];
  private win = h("div", "window");
  private field = h("div", "field blk");
  private sweep = h("div", "sweep");
  private num = h("div", "num deco");
  private name = h("div", "name");
  private line = h("div", "line ml");
  private facts = h("div", "facts");
  private plan = h("div", "bigplan");
  private go = h("div", "go");
  private step1 = h("div", "step1");
  private cardArena = h("b", "arenachip");
  private card: HTMLDivElement;
  private sideT = h("div", "t");
  private sideK = h("div", "k");
  readonly flow = new SetupFlow(ARENA_IDS, "stadium");
  private loops = new Map<string, HTMLVideoElement>();
  private rulebook: Rulebook;
  private shown = "";
  private goKey = "";

  constructor(private fe: FrontEnd) {
    const R = () => fe.save.rules;
    this.book = makeBook(fe);
    const next = () => this.start();
    /** A card row for one of the rulebook's entries (skipped when the rules don't have it). */
    const rule = (id: string, label: string): Item[] => {
      const e = this.book.entries.find((x) => x.id === id);
      if (!e) return [];
      return [
        {
          label,
          value: () => formatValue(e, e.get()),
          toggle: e.type === "bool" ? () => !!e.get() : undefined,
          change: (dx: number) => {
            if (!stepEntry(e, dx)) return false;
            fe.persist();
          },
          activate: next,
          off: () => !this.book.active(e),
        },
      ];
    };
    const weaponsOn = () => {
      const v = this.book.value("weapons");
      return Array.isArray(v) ? (v as string[]) : PICKUP_WEAPONS;
    };
    const items: Item[] = [
      ...rule("kills", "First to"),
      ...rule("neg", "Negative points"),
      ...rule("teams", "Teams"),
      ...rule("wheels", "Wheel loss"),
      {
        label: "Weapons",
        value: () => {
          const on = weaponsOn();
          const w = h("span", "wpips");
          for (const k of PICKUP_WEAPONS) w.append(weaponImg(k, on.includes(k) ? "" : "off"));
          w.append(
            h("b", "", `${on.filter((k) => PICKUP_WEAPONS.includes(k as never)).length}/${PICKUP_WEAPONS.length}`),
          );
          return w;
        },
        activate: () => this.rulebook.show(true, "WEAPONS"),
      },
      {
        label: "Mutators",
        value: () => rulesSummary(this.book),
        activate: () => this.rulebook.show(true),
        cls: "muts",
      },
      ...rule("bots", "CPU cars"),
      ...rule("botSkill", "CPU skill").map((it) => ({ ...it, hidden: () => !R().bots })),
    ];
    this.menu = new ListMenu(items, "card");
    this.menu.onChange = () => this.refresh();
    const list = h("div", "venues");
    ARENA_IDS.forEach((id, i) => {
      const v = h(
        "div",
        { class: "v", style: `--k:${ARENA_ACCENT[id]}` },
        h("span", "n", String(i + 1).padStart(2, "0")),
        h("span", "t", ARENA_INFO[id].name),
        planEl(i),
      );
      v.addEventListener("click", () => {
        if (this.flow.step === "rules") this.toStage();
        if (this.flow.pick(id)) this.forward();
        else {
          uiSound("move");
          this.pickArena(id);
        }
      });
      this.venues.push(v);
      list.append(v);
    });
    for (const id of ARENA_IDS) {
      const v = h("video", {
        src: `ui2/arenas/${id}.webm`,
        muted: "",
        loop: "",
        playsinline: "",
        preload: "none",
        disablepictureinpicture: "",
      });
      v.muted = true;
      this.loops.set(id, v);
      this.win.append(v);
    }
    this.card = h(
      "div",
      "cardbox blk",
      h("div", "hd", h("span", "", h("i", "", "Step 2 / 2"), h("b", "", "Match card")), this.cardArena),
      this.menu.el,
      this.go,
    );
    this.go.addEventListener("click", () => this.forward());
    this.step1.addEventListener("click", () => this.forward());
    this.rulebook = new Rulebook(fe, this.book, () => this.menu.render());
    this.rulebook.onClose = () => this.venueTicker();
    this.field.append(this.sweep, this.num, h("div", "words", this.name, this.line, this.facts), this.plan);
    this.el.append(
      this.win,
      h("div", "side blk", h("div", "hd", this.sideK, this.sideT), list),
      this.field,
      this.step1,
      this.card,
      this.rulebook.el,
    );
  }

  private pickArena(id: string): void {
    this.fe.save.rules.arena = id;
    this.fe.persist();
    this.refresh();
  }

  /** The chosen arena's loop on, the others paused (switching is a class flip: no loading, no hitch). */
  private showLoop(id: string): void {
    for (const [k, v] of this.loops) {
      const on = k === id;
      v.classList.toggle("on", on);
      if (on) void v.play().catch(() => undefined);
      else if (!v.paused) v.pause();
    }
  }

  /** Forward (A / Start): stage -> rules -> the car select, unless the rules clash. */
  private forward(): void {
    const pr = this.book.problems();
    const r = this.flow.forward(pr.length > 0);
    if (r === "rules") {
      uiSound("select");
      this.showStep();
    } else if (r === "blocked") {
      uiSound("error");
      this.fe.toast(pr[0].why.toUpperCase());
    } else this.fe.go("cars");
  }

  private start(): void {
    this.forward();
  }

  private toStage(): void {
    this.flow.step = "stage";
    this.showStep();
  }

  private back(): void {
    if (this.rulebook.open) return this.rulebook.show(false);
    uiSound("back");
    if (this.flow.back() === "stage") this.showStep();
    else this.fe.go("main");
  }

  /** Shows the step the flow is on: the stage prompt, or the match card sliding in. */
  showStep(): void {
    const rules = this.flow.step === "rules";
    this.el.classList.toggle("rules", rules);
    this.el.classList.toggle("stage", !rules);
    this.fe.segment("SEG 02", rules ? "SET THE RULES" : "PICK THE STAGE");
    this.sideK.textContent = rules ? "Step 1 / 2 · locked in" : "Step 1 / 2 · choose the venue";
    this.sideT.textContent = rules ? "The stage" : "Pick the stage";
    if (rules) this.menu.index = 0;
    this.goKey = "";
    this.venueTicker();
    this.refresh();
  }

  refresh(): void {
    const fe = this.fe;
    const id = fe.save.rules.arena;
    const i = ARENA_IDS.indexOf(id);
    const info = ARENA_INFO[id];
    this.flow.arena = id;
    this.venues.forEach((c, k) => c.classList.toggle("sel", k === i));
    this.cardArena.textContent = `${String(info.n).padStart(2, "0")} · ${info.name}`;
    this.showLoop(id);
    if (this.shown !== id) {
      const first = !this.shown;
      this.shown = id;
      const acc = fe.arenaAccent(id);
      fe.setAccent(acc);
      this.el.style.setProperty("--acc", acc);
      if (!first) {
        this.sweep.style.background = acc;
        this.sweep.classList.remove("go");
        void this.sweep.offsetWidth;
        this.sweep.classList.add("go");
      }
      this.num.textContent = String(info.n).padStart(2, "0");
      this.name.textContent = info.name;
      fitText(this.name, 150);
      this.line.textContent = info.line;
      const def = BATTLE_ARENAS[id];
      const facts: [string, string][] = [
        ...info.facts,
        ["PICKUPS", String((def?.weapons.length ?? 0) + (def?.powerSpots.length ?? 0))],
        ["SPAWNS", String(def?.spawns.length ?? 0)],
      ];
      this.facts.replaceChildren(...facts.map(([k, v]) => h("div", "", h("i", "", k), h("b", "", v))));
      this.plan.replaceChildren(planEl(i, "var(--ink)"));
      for (const el of [this.num, this.name]) {
        el.classList.remove("in");
        void el.offsetWidth;
        el.classList.add("in");
      }
    }
    this.menu.render();
  }

  /** The nine venue posters (1.4 MB): asked for when the menus open, not with the title. */
  warm(): void {
    for (const [id, v] of this.loops) if (!v.poster) v.poster = `ui2/arenas/${id}.webp`;
  }

  /** arg "rules": straight to the match card (back from the car select); otherwise the stage step. */
  enter(arg?: unknown): void {
    const fe = this.fe;
    // the loops download the first time the venue opens (not with the title)
    this.warm();
    for (const v of this.loops.values()) if (v.preload !== "auto") v.preload = "auto";
    fe.idle();
    fe.backdrop("studio");
    fe.ticker.show(true);
    fe.input.joining = true;
    if (this.rulebook.open) this.rulebook.show(false);
    this.menu.index = 0;
    this.shown = "";
    this.flow.arena = fe.save.rules.arena;
    this.flow.step = arg === "rules" ? "rules" : "stage";
    this.showStep();
  }

  private venueTicker(): void {
    const rules = this.flow.step === "rules";
    const b = (a: "ok" | "back") => this.fe.btn(a);
    this.fe.ticker.set(rules ? "RULES" : "STAGE", [
      ...(rules
        ? [`${b("ok")} pick cars`, "Left / right change a rule", `${b("back")} change the stage`]
        : ["Up / down pick the stage", `${b("ok")} set the rules`, `${b("back")} back to the rundown`]),
      { brand: "crashcove" },
      "Stadium sponsor wall by Crashcove Mutual",
      { brand: "lumenx" },
      "Floodlights by LumenX: see further",
      ...sponsorItems(3, 2),
    ]);
  }

  leave(): void {
    if (this.rulebook.open) this.rulebook.show(false);
    for (const v of this.loops.values()) v.pause();
  }

  update(_dt: number, n: Nav): void {
    const fe = this.fe;
    const g = fe.glyph("ok"),
      b = fe.glyph("back");
    const gk = `${this.flow.step}|${g?.label}${g?.color}|${b?.label}${b?.color}`;
    if (gk !== this.goKey) {
      this.goKey = gk;
      this.go.replaceChildren(glyphEl(g), h("span", "", "Pick cars"));
      this.step1.replaceChildren(
        h("span", "k", "Step 1 / 2"),
        h("span", "a", glyphEl(g), h("b", "", "Set the rules")),
        h("span", "bk", glyphEl(b, "B"), h("i", "", "Back")),
      );
    }
    // (touch: the card is drawn larger, as an overlay over the venue's field)
    const big = fe.touchLive && this.flow.step === "rules";
    if (this.card.classList.contains("ovl") !== big) {
      this.card.classList.toggle("ovl", big);
      this.card.classList.toggle("blk", !big);
    }
    if (this.rulebook.open) return this.rulebook.update(n);
    if (n.back) return this.back();
    if (this.flow.step === "stage") {
      const d = n.dy || n.dx || (n.pressed.next ? 1 : n.pressed.prev ? -1 : 0);
      if (this.flow.move(d)) {
        uiSound("move");
        this.pickArena(this.flow.arena);
      }
      if (n.confirm) this.forward();
      return;
    }
    this.menu.input(n);
  }
}
