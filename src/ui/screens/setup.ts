// Tonight's venue (battle setup), in two steps (src/ui/setupFlow.ts). STEP 1, pick the stage: the nine arenas and
// RANDOM (its window shuffles the nine posters; the loading card reveals what each battle rolled) as
// a running order down the left (up / down or LB / RB, or a click), the chosen one orbiting in the venue window (CPU
// cars fighting in it: pre-rendered loops, public/ui2/arenas from tools/arenaloops.ts, because building an arena live
// costs 1-3 s of main thread; switching is a class flip, instant), and under it the arena's own colour flooding a
// field with its huge number, name, line and facts (not on a phone: those on an ink band, and beside it the venue map,
// src/ui/venueMap.ts: the city's streets in the arena's colour, sliding from arena to arena); A confirms the stage, B goes back to the rundown. STEP 2, set the
// rules: the match card slides in for that arena (named in its header, locked): FIRST TO, NEGATIVE POINTS, TEAMS,
// RULEBOOK (every rule and mutator with presets, weapons and wheel loss among them: src/ui/screens/rulebook.ts), CPU
// CARS and their skill, then PICK CARS. With `?watchmenu` in the URL (kept for the tab's session) also WATCH 4 CPU CARS:
// straight to a battle the CPU drives in all four views, as `?watch` does. The card's rule rows are the rulebook's own
// entries. Left / right (or A) change a row, A opens RULEBOOK; the PICK CARS row, or Start / Enter from any
// row but WATCH, goes on to the car select unless the rules clash; B goes back to the stage. The hint bar under the card follows
// the row. An online guest only watches the host's setup: its prompts say so and nothing but leaving works.
import type { FrontEnd } from "../frontend.ts";
import { BATTLE_ARENAS } from "../../sim/arenas/battle.ts";
import { ARENA_ACCENT, planEl, sponsorItems } from "../broadcast.ts";
import { fitText, glyphEl, h, ui } from "../dom.ts";
import { ListMenu, type Item } from "../list.ts";
import { formatValue, stepEntry, type Book } from "../mutators.ts";
import type { Nav, Screen } from "../screen.ts";
import { ARENA_IDS, ARENA_INFO, RANDOM, STAGE_IDS, stageNo } from "../setup.ts";
import { arenaFacts } from "../arenaCard.ts";
import { HintBar, type Hint } from "../hints.ts";
import { SetupFlow } from "../setupFlow.ts";
import { uiSound } from "../sfx.ts";
import { VenueMap } from "../venueMap.ts";
import { Rulebook, makeBook, rulesSummary } from "./rulebook.ts";

/** `?watchmenu`: WATCH 4 CPU CARS is on the match card, until the tab closes. */
function watchMenu(): boolean {
  const asked = new URLSearchParams(location.search).has("watchmenu");
  try {
    const k = "rushbattle.watchmenu";
    if (asked) sessionStorage.setItem(k, "1");
    return asked || sessionStorage.getItem(k) === "1";
  } catch {
    return asked;
  }
}

export class SetupScreen implements Screen {
  readonly el = h("div", "setup");
  private menu: ListMenu;
  private book: Book;
  private venues: HTMLDivElement[] = [];
  private win = h("div", "window");
  private field = h("div", "field blk");
  private num = h("div", "num deco");
  private name = h("div", "name");
  private line = h("div", "line ml");
  private facts = h("div", "facts");
  /** The card's last row, kept under the list so a phone always shows it. */
  private go: HTMLElement;
  private goPad = h("span", "gp");
  private hints = new HintBar("chint");
  private rowHints: (() => Hint[])[] = [];
  private step1 = h("div", "step1");
  private cardArena = h("b", "arenachip");
  private card: HTMLDivElement;
  private sideT = h("div", "t");
  private sideK = h("div", "k");
  readonly flow = new SetupFlow(STAGE_IDS, "stadium");
  private loops = new Map<string, HTMLVideoElement>();
  private rulebook: Rulebook;
  /** RANDOM's window: three strips, each flicking through the nine posters in turn. */
  private shuffle = h("div", "shuffle deco");
  private reels: HTMLImageElement[][] = [];
  private shuffleT = 0;
  private shuffleN = 0;
  private map = ui.phone ? null : new VenueMap();
  private shown = "";
  private goKey = "";

  constructor(private fe: FrontEnd) {
    const R = () => fe.save.rules;
    this.book = makeBook(fe);
    /** A card row for one of the rulebook's entries (skipped when the rules don't have it). */
    const rule = (id: string, label: string): Item[] => {
      const e = this.book.entries.find((x) => x.id === id);
      if (!e) return [];
      return [
        {
          label,
          value: () => (this.book.active(e) ? formatValue(e, e.get()) : this.book.whyOff(e) || "—"),
          toggle: e.type === "bool" ? () => !!e.get() : undefined,
          change: (dx: number) => {
            if (!stepEntry(e, dx)) return false;
            fe.persist();
          },
          activate: () => {
            // (A goes round: past the top of a number it starts again)
            if (!stepEntry(e, 1)) e.set(e.min ?? e.get());
            fe.persist();
            this.menu.onChange?.();
          },
          off: () => !this.book.active(e),
        },
      ];
    };
    const canWatch = watchMenu();
    const items: Item[] = [
      ...rule("kills", "First to"),
      ...rule("neg", "Negative points"),
      ...rule("teams", "Teams"),
      {
        label: "Rulebook",
        value: () => rulesSummary(this.book),
        activate: () => this.rulebook.show(true),
        cls: "muts",
      },
      ...rule("bots", "CPU cars"),
      ...rule("botSkill", "CPU skill").map((it) => ({ ...it, hidden: () => !R().bots })),
      {
        label: "Watch 4 CPU cars",
        value: () => "4 VIEWS",
        activate: () => this.watch(),
        hidden: () => !canWatch || !!fe.online?.active,
        cls: "watch",
      },
      {
        label: () => (fe.online?.isGuest ? "The host sets the rules" : "Pick cars"),
        activate: () => this.forward(),
        cls: "go",
      },
    ];
    this.rowHints = items.map((it) => () => {
      if (it.toggle) return [[["x", "open"], it.toggle() ? "off" : "on"]];
      if (it.change) return [[["x", "open"], "change"]];
      if (it.cls === "watch") return [["open", "start watching"]];
      return [["open", it.cls === "go" ? "pick cars" : "open rulebook"]];
    });
    this.menu = new ListMenu(items, "card");
    this.go = this.menu.el.lastElementChild as HTMLElement;
    this.go.prepend(this.goPad);
    this.menu.onChange = () => this.refresh();
    const list = h("div", "venues");
    STAGE_IDS.forEach((id, i) => {
      const v = h(
        "div",
        { class: "v", style: `--k:${ARENA_ACCENT[id]}` },
        h("span", "n", stageNo(id)),
        h("span", "t", ARENA_INFO[id].name),
        id === RANDOM ? h("span", "qm", "?") : ui.phone ? planEl(i) : null,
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
    this.win.append(this.shuffle);
    this.card = h(
      "div",
      "cardbox blk",
      h("div", "hd", h("span", "", h("i", "", "Step 2 / 2"), h("b", "", "Match card")), this.cardArena),
      this.menu.el,
      this.go,
      this.hints.el,
    );
    // (a guest's clicks do nothing here: the host's setup is mirrored)
    this.el.addEventListener(
      "click",
      (e) => {
        if (!fe.online.isGuest || (e.target as Element).closest(".bk")) return;
        e.stopPropagation();
        fe.toast("THE HOST PICKS THE ARENA AND THE RULES");
      },
      true,
    );
    this.step1.addEventListener("click", () => this.forward());
    this.rulebook = new Rulebook(fe, this.book, () => this.menu.render());
    this.rulebook.onClose = () => this.venueTicker();
    const kick = ui.phone ? null : h("div", "kick", h("i", "", "Tonight's arena"), h("b", "", "Calgary"));
    this.field.append(
      ...(this.map ? [this.map.el] : []),
      this.num,
      h("div", "words", kick, this.name, this.line, this.facts),
    );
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
      // (where a video can take the graphics down, its poster stays: src/view/caps.ts videoSafe)
      if (on && this.fe.game.renderer.videos) void v.play().catch(() => undefined);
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

  /** Four CPU cars in four views, here and on these rules: no cars to pick. */
  private watch(): void {
    const pr = this.book.problems();
    if (pr.length) {
      uiSound("error");
      return this.fe.toast(pr[0].why.toUpperCase());
    }
    uiSound("go");
    this.fe.watching = true;
    this.fe.watchUrl = null;
    this.fe.go("loading");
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
    const guest = this.fe.online.isGuest;
    this.el.classList.toggle("rules", rules);
    this.el.classList.toggle("stage", !rules);
    // (a phone has no map to say where we are)
    this.fe.segment(ui.phone ? "SEG 02 · CALGARY" : "SEG 02", rules ? "SET THE RULES" : "PICK THE ARENA");
    this.el.classList.toggle("guest", guest);
    this.sideK.textContent = rules
      ? "Step 1 / 2 · locked in"
      : guest
        ? "Step 1 / 2 · the host picks"
        : "Step 1 / 2 · nine to choose from";
    this.sideT.textContent = rules ? "The arena" : "Pick the arena";
    if (rules) this.menu.index = 0;
    this.goKey = "";
    this.venueTicker();
    this.refresh();
  }

  refresh(): void {
    const fe = this.fe;
    const id = fe.save.rules.arena;
    const i = STAGE_IDS.indexOf(id);
    const random = id === RANDOM;
    const info = ARENA_INFO[id];
    this.flow.arena = id;
    this.venues.forEach((c, k) => c.classList.toggle("sel", k === i));
    this.cardArena.textContent = `${stageNo(id)} · ${info.name}`;
    this.el.classList.toggle("random", random);
    this.showLoop(id);
    if (this.shown !== id) {
      const first = !this.shown;
      this.shown = id;
      const acc = fe.arenaAccent(id);
      fe.setAccent(acc);
      this.el.style.setProperty("--acc", acc);
      this.map?.set(id, first);
      this.num.textContent = stageNo(id);
      this.name.textContent = info.name;
      fitText(this.name, 96);
      this.line.textContent = info.line;
      for (const el of [this.num, this.name]) {
        el.classList.remove("in");
        void el.offsetWidth;
        el.classList.add("in");
      }
    }
    // (the hour is a rule: it can change while the arena stays)
    const facts = arenaFacts(id, BATTLE_ARENAS[id], String(this.book.value("daytime") ?? "cycle"));
    const fk = JSON.stringify(facts);
    if (this.facts.dataset.key !== fk) {
      this.facts.dataset.key = fk;
      this.facts.replaceChildren(...facts.map(([k, v]) => h("div", "", h("i", "", k), h("b", "", v))));
    }
    this.menu.render();
  }

  /** The nine venue posters (1.4 MB): asked for when the menus open, not with the title. */
  warm(): void {
    for (const [id, v] of this.loops) if (!v.poster) v.poster = `ui2/arenas/${id}.webp`;
    if (this.reels.length) return;
    this.reels = [0, 1, 2].map(() => ARENA_IDS.map((id) => h("img", { src: `ui2/arenas/${id}.webp`, alt: "" })));
    this.shuffle.append(...this.reels.map((r) => h("div", "reel", ...r)), h("b", "", "?"));
    for (let k = 0; k < 3; k++) this.flick();
  }

  /** One strip on to its next poster (the three never show the same one). */
  private flick(): void {
    const n = this.shuffleN++;
    const reel = this.reels[n % 3];
    const at = (Math.floor(n / 3) + (n % 3) * 3) % ARENA_IDS.length;
    reel.forEach((img, k) => img.classList.toggle("on", k === at));
  }

  /** arg "rules": straight to the match card (back from the car select); otherwise the stage step. */
  enter(arg?: unknown): void {
    const fe = this.fe;
    // the loops download the first time the venue opens (not with the title)
    this.warm();
    if (this.fe.game.renderer.videos) for (const v of this.loops.values()) if (v.preload !== "auto") v.preload = "auto";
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
    this.fe.ticker.set(rules ? "RULES" : "ARENA", [
      ...(rules
        ? ["Presets and every last rule are in the rulebook", "Tonight's rules are saved for next time"]
        : ["Nine arenas on tonight's card", "The rules come next"]),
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

  update(dt: number, n: Nav): void {
    const fe = this.fe;
    this.map?.update(fe.zoom);
    if (this.shown === RANDOM && (this.shuffleT += dt) > 0.24) {
      this.shuffleT = 0;
      this.flick();
    }
    const g = fe.glyph("ok"),
      b = fe.glyph("back");
    const s = fe.startGlyph();
    const guest = fe.online.isGuest;
    const onGo = this.menu.cur.item.cls === "go",
      onWatch = this.menu.cur.item.cls === "watch";
    const leave = guest ? "Leave the room" : fe.online.active ? "Close the room" : "Back";
    const gk = `${this.flow.step}|${g?.label}${g?.color}|${b?.label}${b?.color}|${s?.label}|${onGo}|${onWatch}|${leave}`;
    if (gk !== this.goKey) {
      this.goKey = gk;
      this.goPad.replaceChildren(guest || onWatch ? "" : glyphEl(onGo ? g : s, "START"));
      this.step1.replaceChildren(
        ...(guest
          ? [h("span", "a", h("b", "", "The host picks the arena"))]
          : [h("span", "k", "Step 1 / 2"), h("span", "a", glyphEl(g), h("b", "", "Set the rules"))]),
        h(
          "span",
          {
            class: "bk",
            onclick: (e: Event) => {
              e.stopPropagation();
              this.back();
            },
          },
          glyphEl(b, "B"),
          h("i", "", leave),
        ),
      );
    }
    this.hints.set(
      fe,
      guest
        ? [["back", "leave the room"]]
        : [
            ...this.rowHints[this.menu.index](),
            ...(onGo || onWatch ? [] : [["start", "pick cars"] as Hint]),
            ["back", "arenas"],
          ],
    );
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
    if (n.start) return onWatch ? this.watch() : this.forward();
    this.menu.input(n);
  }
}
