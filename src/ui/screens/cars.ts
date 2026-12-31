// Driver introductions (car select): one column per seat, all at once. Each: the player's colour band and huge
// P-number, the car live on its stage (src/ui/stage3d.ts: the player's colour pool, the arena's accent rim light),
// its name, kind / frame / weight, the tale of the tape (speed, acceleration, handling, strength; the cells the last
// change added or took show), and a window of rows (CAR, the four parts, BODY / ACCENT / TRIM colours, LIVERY, RIMS,
// TEAM with teams on, LOCK IN). A on any row locks in (Rush: A = done): a LOCKED IN banner crosses the stage; B
// takes it back, B on the top row leaves; B held (src/ui/holdBack.ts) goes back to the rules, for everyone. A pad that isn't seated joins by pressing A. Everyone locked in: ON AIR IN
// 3, 2, 1, then the battle. Each seat drives as a tag (src/ui/tags.ts) or a guest: once any tags exist, a seat that
// joins without one is asked "who's driving?" (the saved tags, NEW TAG with the on-screen keyboard, GUEST); Y (look)
// or a click on the name chip asks any time. By touch (the touchscreen's own column): tap a row to select it, then
// the big ‹ › halves over the car step its value (a swipe left / right does too, up / down moves the rows); the
// tag picker and its keyboard open as a large panel over the whole screen.
// (Y / the name chip)
// The right stick (the C-stick) turns the driver's own car on its stage, as dragging it does (src/ui/spin.ts).
// On a phone (ui.phone; src/ui/phone.css `.pcars`) the four columns give way to one driver's garage: the car big on its
// turntable (drag to turn it, flick or ‹ › for the next car), tabs for CAR / PARTS (the five stat bars, each part's
// trade-off) / PAINT (big swatches per zone) / LIVERY / RIMS / TAG / TEAM in a scrolling panel, a LOCK IN bar that
// stays put, and everyone else as a strip of chips (name, car, CHOOSING… / LOCKED IN). Same state, same rules. Picking a tag loads the car it last locked in; locking in saves the setup to the tag.
import type { FrontEnd } from "../frontend.ts";
import { CAR_DEFS, CAR_IDS, carDef } from "../../sim/cars.ts";
import { PARTS, PART_SLOTS, applyParts, carStats, part, type Stats } from "../../sim/parts.ts";
import { defaultTuning } from "../../sim/tuning.ts";
import { PALETTE, RIM_DESIGNS, RIM_FINISHES } from "../../view/carModels.ts";
import { isSpecial } from "../../view/liveries.ts";
import { CarSelectState, ROW_LABEL, type Row } from "../carSelect.ts";
import { SPECIALS, skinOf } from "../../view/specials.ts";
import { PCOL, liveryEl, rimEl, segBar, setSegBar, sponsorItems } from "../broadcast.ts";
import { fitText, glyphEl, h, swatch, ui } from "../dom.ts";
import { showValue } from "../list.ts";
import { HoldBack, HoldHint, TAP_S } from "../holdBack.ts";
import type { Nav, Screen } from "../screen.ts";
import { ARENA_INFO, COLOURS, TEAMS, goalText, teamPaint, type PlayerSetup, LIVERY_OPTIONS, RANDOM } from "../setup.ts";
import { uiSound } from "../sfx.ts";
import { Spin } from "../spin.ts";
import { TagEntry } from "../../tags/entry.ts";
import { TagEntryView, entryPrompts } from "../tagEntry.ts";

const T0 = defaultTuning();
const ALL_CARS = CAR_DEFS.map((c) => ({ ...T0.car, ...c.tune }));
const STAT_ROWS: [keyof Stats, string][] = [
  ["speed", "SPEED"],
  ["accel", "ACCEL"],
  ["handling", "HANDLING"],
  ["armor", "ARMOUR"],
  ["weight", "WEIGHT"],
];
const ROW_H = 48;
const WINDOW = 4;
const SPONSOR = ["omnitek", "bumperguard", "aerovance", "thunderpipe"];

function statsOf(s: PlayerSetup): Stats {
  return carStats({ ...T0.car, ...carDef(s.car)?.tune }, s.parts, ALL_CARS);
}

interface Col {
  el: HTMLDivElement;
  tt: HTMLCanvasElement;
  name: HTMLDivElement;
  kind: HTMLDivElement;
  desc: HTMLDivElement;
  dev: HTMLDivElement;
  bars: HTMLDivElement[];
  nums: HTMLElement[];
  rows: HTMLDivElement;
  rowEls: Map<Row, HTMLDivElement>;
  go: HTMLDivElement;
  join: HTMLDivElement;
  tag: HTMLDivElement;
  entry: TagEntryView | null;
  stats: Stats | null;
  spin: Spin;
  key: string;
}

/** Who holds B, past the four seats: a keyboard half nobody plays on, the BACK slab. */
const KEYS = 4;
const SLAB = 5;

/** A livery's name; a special goes by its own. */
const liveryName = (car: string, l: string | null) => SPECIALS[skinOf(car, l) ?? ""]?.name ?? l ?? "none";

export class CarsScreen implements Screen {
  readonly el = h("div", "cars");
  state!: CarSelectState;
  private cols: Col[] = [];
  private status = h("div", "status");
  private count = h("div", "count ovl");
  private lastCount = -1;
  /** Each seat's tag id (null: guest). */
  tags: (string | null)[] = [null, null, null, null];
  /** Seats that chose to play as a guest (not asked again until they leave). */
  private guest = [false, false, false, false];

  private hold = new HoldBack();
  private holdHint = new HoldHint("cback");
  private holdCols = [0, 1, 2, 3].map(() => new HoldHint("chold"));
  private keyHeld = "";
  private keyPressed = false;

  constructor(private fe: FrontEnd) {
    for (let i = 0; i < 4; i++) {
      this.cols.push(this.makeCol(i));
      this.cols[i].el.append(this.holdCols[i].el);
    }
    this.holdHint.el.addEventListener("click", () => this.backOut());
    this.el.append(
      h("div", "head", h("b", "", "Driver introductions")),
      this.status,
      h("div", "cols", ...this.cols.map((c) => c.el)),
      this.count,
      this.holdHint.el,
    );
    if (ui.phone) this.buildPhone();
  }

  // ── a phone's garage ──

  private ptt = h("canvas", "ptt");
  private pname = h("div", "pname");
  private pkind = h("div", "pkind");
  private ptabs = h("div", "ptabs");
  private ppanel = h("div", "ppanel");
  private pothers = h("div", "pothers");
  private plock = h("div", "plock");
  private pjoin = h("div", "pjoin", h("b", "", "Tap to join"), h("i", "", "One driver per phone"));
  private ptagbox = h("div", "ptagbox ovl");
  private proot = h("div", "pcars");
  private ptab = "PARTS";
  private pkey = "";
  private pspin = new Spin(0.7, 0.4);

  /** The seat this phone shows: the touchscreen's, else the first seat driven on this machine. */
  private mine(): number {
    const st = this.state;
    const t = this.fe.touchSeat;
    if (t >= 0 && st.seats[t]?.joined) return t;
    return st.joined().find((i) => !this.fe.online.remoteSeat(i)) ?? -1;
  }

  private buildPhone(): void {
    const arrow = (dx: number) =>
      h("div", { class: `parrow ${dx < 0 ? "l" : "r"}`, onclick: () => this.pcar(dx) }, dx < 0 ? "‹" : "›");
    this.proot.append(
      h("div", "pleft", this.ptt, arrow(-1), arrow(1), h("div", "pid", this.pname, this.pkind), this.pjoin),
      h("div", "pright", this.ptabs, this.ppanel, this.pothers, this.plock),
    );
    this.el.append(this.proot, this.ptagbox);
    this.plock.addEventListener("click", () => {
      const i = this.mine();
      if (i < 0) return;
      if (this.state.seats[i].ready) {
        this.state.back(i);
        uiSound("unready");
      } else this.ready(i);
      this.render();
    });
    // the turntable: a drag turns the car, a quick flick is the next / previous car
    let at: { id: number; x: number; y: number; x0: number; t: number } | null = null;
    const tt = this.ptt;
    tt.addEventListener("pointerdown", (e) => {
      at = { id: e.pointerId, x: e.clientX, y: e.clientY, x0: e.clientX, t: performance.now() };
      this.pspin.grab();
      tt.setPointerCapture?.(e.pointerId);
    });
    tt.addEventListener("pointermove", (e) => {
      if (!at || at.id !== e.pointerId) return;
      this.pspin.drag(e.clientX - at.x, e.clientY - at.y);
      at.x = e.clientX;
      at.y = e.clientY;
    });
    const end = (e: PointerEvent) => {
      if (!at || at.id !== e.pointerId) return;
      const dx = e.clientX - at.x0;
      const flick = e.type === "pointerup" && performance.now() - at.t < 320 && Math.abs(dx) > 48;
      at = null;
      this.pspin.drop(!flick);
      if (flick) this.pcar(dx < 0 ? 1 : -1);
    };
    tt.addEventListener("pointerup", end);
    tt.addEventListener("pointercancel", end);
  }

  /** The next / previous car. */
  private pcar(dx: number): void {
    const i = this.mine();
    if (i < 0 || this.state.seats[i].ready) return;
    this.state.seats[i].row = 0;
    this.change(i, dx);
    this.render();
  }

  /** A direct pick on a phone's panel (a chip, a swatch). */
  private pick(f: (s: PlayerSetup) => void): void {
    const i = this.mine();
    const seat = this.state.seats[i];
    if (i < 0 || seat.ready) return;
    const before = statsOf(seat.setup);
    f(seat.setup);
    seat.row = 0;
    this.state.countdown = null;
    this.cols[i].stats = before;
    this.pstats = before;
    uiSound("change");
    this.render();
  }
  private pstats: Stats | null = null;
  private prow: Row | null = null;

  private renderPhone(): void {
    const fe = this.fe;
    const st = this.state;
    const i = this.mine();
    const seat = i >= 0 ? st.seats[i] : null;
    const others = st.joined().filter((k) => k !== i);
    const who = (k: number) =>
      (fe.online.remoteSeat(k) ? fe.online.remoteName(k) : fe.tags.book.name(this.tags[k])) ?? `P${k + 1}`;
    const tabs = ["CAR", "PARTS", "PAINT", "LIVERY", "RIMS", "TAG", ...(st.teams ? ["TEAM"] : [])];
    if (!tabs.includes(this.ptab)) this.ptab = "PARTS";
    // a pad on a phone still walks the rows: the panel follows its cursor (▸ marks the row)
    const row = seat && i !== fe.touchSeat ? st.row(i) : null;
    if (row && row !== this.prow) {
      const tab = row === "car" ? "CAR" : row.startsWith("paint") ? "PAINT" : row === "livery" ? "LIVERY" : null;
      this.ptab = tab ?? (row === "rim" ? "RIMS" : row === "team" ? "TEAM" : row === "ready" ? this.ptab : "PARTS");
    }
    this.prow = row;
    const key = JSON.stringify([
      i,
      seat?.setup,
      seat?.ready,
      this.ptab,
      row,
      st.teams,
      i >= 0 ? this.tags[i] : null,
      i >= 0 ? fe.tags.book.name(this.tags[i]) : null,
      others.map((k) => [k, who(k), st.seats[k].setup.car, st.seats[k].ready]),
      !!this.cols[i]?.entry,
    ]);
    if (key === this.pkey) return;
    this.pkey = key;
    this.proot.classList.toggle("empty", !seat);
    this.proot.classList.toggle("ready", !!seat?.ready);
    this.proot.style.setProperty("--c", PCOL[Math.max(0, i)]);
    this.pothers.replaceChildren(
      ...others.map((k) =>
        h(
          "span",
          { class: `po${st.seats[k].ready ? " ok" : ""}`, style: `--c:${PCOL[k]}` },
          h("b", "", `P${k + 1}`),
          h("i", "", `${who(k)} · ${carDef(st.seats[k].setup.car)?.name ?? ""}`),
          h("em", "", st.seats[k].ready ? "Locked in" : "Choosing…"),
        ),
      ),
    );
    this.pothers.style.display = others.length ? "" : "none";
    if (!seat) return;
    const s = seat.setup;
    const def = carDef(s.car)!;
    this.pname.textContent = def.name;
    fitText(this.pname, 40);
    const mass = Math.round(applyParts({ ...T0.car, ...def.tune }, s.parts).mass);
    this.pkind.textContent = `P${i + 1} · ${def.kind} · ${mass} kg`;
    this.ptabs.replaceChildren(
      ...tabs.map((t) =>
        h(
          "div",
          {
            class: `ptab${t === this.ptab ? " sel" : ""}`,
            onclick: () => {
              this.ptab = t;
              this.ppanel.scrollTop = 0;
              uiSound("move");
              this.render();
            },
          },
          t,
        ),
      ),
    );
    const chip = (label: string | Node, sel: boolean, on: () => void, cls = "") =>
      h("div", { class: `pchip${sel ? " sel" : ""} ${cls}`, onclick: on }, label);
    const sect = (label: string, ...kids: Node[]) =>
      h("div", `psect${row && label.startsWith(ROW_LABEL[row]) ? " cur" : ""}`, h("i", "", label), ...kids);
    const chips = (...kids: Node[]) => h("div", "pchips", ...kids);
    const top = this.ppanel.scrollTop;
    const body: Node[] = [];
    if (this.ptab === "CAR")
      body.push(
        h("div", "pdesc ml", h("b", "plus", `+ ${def.strong}`), " ", h("b", "minus", `− ${def.weak}`)),
        chips(
          ...CAR_IDS.map((id) =>
            chip(carDef(id)?.name ?? id, id === s.car, () => {
              this.pspin.twirl(7);
              this.pick((p) => (p.car = id));
            }),
          ),
        ),
      );
    else if (this.ptab === "PARTS") {
      const now = statsOf(s);
      const was = this.pstats ?? now;
      body.push(
        h(
          "div",
          "ptape",
          ...STAT_ROWS.map(([k, l]) => {
            const bar = segBar(now[k]);
            setSegBar(bar, now[k], was[k]);
            return h("div", "st", h("span", "", l), bar, h("em", "", String(Math.max(1, Math.round(now[k] * 10)))));
          }),
        ),
      );
      for (const slot of PART_SLOTS)
        body.push(
          sect(
            ROW_LABEL[slot],
            chips(
              ...PARTS[slot].map((p) =>
                chip(p.name, p.id === s.parts[slot], () => this.pick((x) => (x.parts = { ...x.parts, [slot]: p.id }))),
              ),
            ),
            h(
              "div",
              "pdesc ml",
              part(slot, s.parts[slot]).desc,
              // (its buttons are only on the screen with a manual box)
              ...(slot === "trans" && i === fe.touchSeat && applyParts(T0.car, s.parts).manual > 0
                ? [" ", h("b", "", "Shift with ▲ ▼, right thumb.")]
                : []),
            ),
          ),
        );
    } else if (this.ptab === "PAINT")
      for (const z of [0, 1, 2]) {
        const locked = z === 0 && st.teams;
        body.push(
          sect(
            `${ROW_LABEL[`paint${z + 1}` as Row]}${isSpecial(s.livery) ? " · under the special skin" : locked ? " · your team's colour" : ` · ${s.zones[z]}`}`,
            h(
              "div",
              `pswatches${locked ? " off" : ""}`,
              ...COLOURS.map((c) =>
                h("div", {
                  class: `psw${(locked ? TEAMS[s.team].id : s.zones[z]) === c ? " sel" : ""}`,
                  style: `background:${PALETTE[c]}`,
                  onclick: () => !locked && this.pick((p) => (p.zones[z] = c)),
                }),
              ),
            ),
          ),
        );
      }
    else if (this.ptab === "LIVERY")
      body.push(
        chips(
          ...LIVERY_OPTIONS.map((l) =>
            chip(h("span", "chipv", liveryEl(l), h("span", "", liveryName(s.car, l))), l === s.livery, () =>
              this.pick((p) => (p.livery = l)),
            ),
          ),
        ),
      );
    else if (this.ptab === "RIMS") {
      const [d, f] = s.rim.split("-");
      body.push(
        sect(
          "Design",
          chips(
            ...RIM_DESIGNS.map((x) =>
              chip(h("span", "chipv", rimEl(`${x}-${f}`), h("span", "", x)), x === d, () =>
                this.pick((p) => (p.rim = `${x}-${f}`)),
              ),
            ),
          ),
        ),
        sect(
          "Finish",
          chips(
            ...Object.keys(RIM_FINISHES).map((x) =>
              chip(h("span", "chipv", rimEl(`${d}-${x}`), h("span", "", x)), x === f, () =>
                this.pick((p) => (p.rim = `${d}-${x}`)),
              ),
            ),
          ),
        ),
      );
    } else if (this.ptab === "TAG") {
      const name = fe.tags.book.name(this.tags[i]);
      body.push(
        h("div", "ptagname", name ?? "Guest"),
        h(
          "div",
          "pdesc ml",
          name
            ? "This tag keeps your car, paint and stats. Locking in saves the car to it."
            : "A guest plays unrecorded. Pick or make a tag to keep your car and your stats.",
        ),
        chips(
          chip(name ? "Change tag" : "Pick or make a tag", false, () => this.openTags(i), "wide"),
          ...(name ? [chip("Play as a guest", false, () => (this.setTag(i, null), this.render()), "wide")] : []),
        ),
      );
    } else if (this.ptab === "TEAM")
      body.push(
        chips(
          ...TEAMS.map((t, k) =>
            chip(h("span", "chipv", swatch(t.css), h("span", "", t.name)), k === s.team, () =>
              this.pick((p) => (p.team = k)),
            ),
          ),
        ),
      );
    this.ppanel.replaceChildren(...body);
    this.ppanel.scrollTop = top;
    this.pstats = null;
    this.plock.replaceChildren(
      ...(seat.ready ? [h("b", "", "Locked in"), h("i", "", "tap to change")] : [h("b", "", "Lock in")]),
    );
  }

  private makeCol(i: number): Col {
    const tt = h("canvas", "tt");
    const name = h("div", "name");
    const kind = h("div", "kind");
    const desc = h("div", "desc");
    const dev = h("div", "dev");
    const bars = STAT_ROWS.map(() => segBar(0.5));
    const nums = STAT_ROWS.map(() => h("em"));
    const tape = h("div", "tape", ...STAT_ROWS.map(([, l], k) => h("div", "st", h("span", "", l), bars[k], nums[k])));
    const rows = h("div", "rows");
    const go = h("div", "golock");
    const join = h("div", "join");
    const tag = h("div", "tagname");
    tag.addEventListener("click", () => this.openTags(i));
    const spin = new Spin(0.6 + i * 1.3, 0.45);
    this.dragged(tt, i, spin);
    const nudge = (dx: number) =>
      h("div", { class: `nudge ${dx < 0 ? "l" : "r"}`, onclick: () => this.nudge(i, dx) }, dx < 0 ? "‹" : "›");
    const el = h(
      "div",
      { class: `col c${i}`, style: `--c:${PCOL[i]}` },
      h("div", "band"),
      h("div", "pn deco", `P${i + 1}`),
      tag,
      dev,
      tt,
      nudge(-1),
      nudge(1),
      h(
        "div",
        {
          class: "stamp",
          // (touch: a tap on the banner takes the lock back, as B does)
          onclick: () => i === this.fe.touchSeat && this.fe.tap({ back: true }),
        },
        h("b", "", "Locked in"),
        h("i", "", "B undo"),
      ),
      h("img", { class: "spons", src: `ui2/brands/${SPONSOR[i]}.webp`, alt: "" }),
      name,
      kind,
      tape,
      h("div", "win", rows),
      desc,
      go,
      join,
    );
    return {
      el,
      tt,
      name,
      kind,
      desc,
      dev,
      bars,
      nums,
      rows,
      rowEls: new Map(),
      go,
      join,
      tag,
      entry: null,
      stats: null,
      spin,
      key: "",
    };
  }

  /** A mouse turns the car it grabs (a finger's swipes are the menus': the phone has a stage of its own). */
  private dragged(tt: HTMLCanvasElement, seat: number, spin: Spin): void {
    let at: { x: number; y: number } | null = null;
    tt.addEventListener("pointerdown", (e) => {
      if (e.pointerType !== "mouse" || e.button || !this.state.seats[seat].joined || this.fe.online.remoteSeat(seat))
        return;
      at = { x: e.clientX, y: e.clientY };
      spin.grab();
      tt.setPointerCapture?.(e.pointerId);
    });
    tt.addEventListener("pointermove", (e) => {
      if (!at) return;
      spin.drag(e.clientX - at.x, e.clientY - at.y);
      at = { x: e.clientX, y: e.clientY };
    });
    for (const t of ["pointerup", "pointercancel", "lostpointercapture"] as const)
      tt.addEventListener(t, () => {
        if (at) spin.drop();
        at = null;
      });
  }

  private value(seat: number, row: Row): string | Node {
    const s = this.state.seats[seat].setup;
    switch (row) {
      case "car":
        return carDef(s.car)?.name.toUpperCase() ?? s.car;
      case "engine":
      case "trans":
      case "tyres":
      case "frame":
        return part(row, s.parts[row]).name;
      case "paint1":
      case "paint2":
      case "paint3": {
        const z = Number(row[5]) - 1;
        if (isSpecial(s.livery)) return h("span", "chipv", h("span", "", "special skin"));
        const locked = z === 0 && this.state.teams;
        const id = locked ? TEAMS[s.team].id : s.zones[z];
        return h("span", "chipv", swatch(PALETTE[id]), h("span", "", locked ? `${id} · team` : id));
      }
      case "livery":
        return h(
          "span",
          "chipv",
          liveryEl(s.livery),
          h("span", "", liveryName(s.car, s.livery)),
          // (where it is among them all: the car's own skins are the last three, one press left of none)
          h(
            "span",
            "lpips",
            ...LIVERY_OPTIONS.map((l) => h("i", `${isSpecial(l) ? "own" : ""}${l === s.livery ? " on" : ""}`)),
          ),
        );
      case "rim": {
        const [d, f] = s.rim.split("-");
        return h("span", "chipv", rimEl(s.rim), h("span", "", `${d} · ${f}`));
      }
      case "team":
        return h("span", "chipv", swatch(TEAMS[s.team].css), h("span", "", TEAMS[s.team].name));
      case "ready":
        return "";
    }
  }

  /** A manual gearbox's buttons for this seat: MANUAL [up] UP [down] DOWN (pads: the right stick / C-stick flicks). */
  private shiftHint(seat: number): HTMLElement {
    if (seat === this.fe.touchSeat) return h("span", "mshift", h("b", "", "Manual"), "▲ ▼ shift, right thumb");
    const one = (a: "shiftUp" | "shiftDown", arrow: string) => {
      const g = this.fe.glyph(a, seat);
      const dpad = g && g.kind !== "key" && (g.label === "UP" || g.label === "DOWN");
      return dpad ? h("span", "pad stick", `${g.family === "gc" ? "C" : "RS"}${arrow}`) : glyphEl(g, arrow);
    };
    return h("span", "mshift", h("b", "", "Manual"), one("shiftUp", "▲"), "up", one("shiftDown", "▼"), "down");
  }

  private buildRows(c: Col, seat: number): void {
    c.rows.replaceChildren();
    c.rowEls.clear();
    for (const row of this.state.rows()) {
      if (row === "ready") continue;
      const el = h("div", "r chg", h("span", "l", ROW_LABEL[row]), h("span", "v"));
      el.addEventListener("click", (e) => {
        const v = el.querySelector(".v")!.getBoundingClientRect();
        const x = (e as MouseEvent).clientX;
        this.pointer(seat, row, x > v.left ? (x < v.left + v.width / 2 ? -1 : 1) : 0);
      });
      c.rowEls.set(row, el);
      c.rows.append(el);
    }
    c.go.onclick = () => this.pointer(seat, "ready", 0);
    c.key = "";
  }

  /** Mouse on a seat's row: select it; the value's halves step it; LOCK IN (or a second click) locks in. */
  private pointer(seat: number, row: Row, dx: number): void {
    const st = this.state;
    if (!st.seats[seat].joined || this.fe.online.remoteSeat(seat)) return;
    const was = st.seats[seat].row;
    st.seats[seat].row = st.rows().indexOf(row);
    if (dx) this.change(seat, dx);
    else if (was === st.seats[seat].row || row === "ready") this.ready(seat);
    this.render();
  }

  /** Touch: the ‹ › halves over the car step the selected row. */
  private nudge(seat: number, dx: number): void {
    const s = this.state.seats[seat];
    if (!s.joined || s.ready || this.cols[seat].entry || this.fe.online.remoteSeat(seat)) return;
    if (this.state.row(seat) === "ready") s.row = 0;
    this.change(seat, dx);
    this.render();
  }

  private change(seat: number, dx: number): void {
    const before = statsOf(this.state.seats[seat].setup);
    if (this.state.change(seat, dx)) {
      uiSound("change");
      const c = this.cols[seat];
      c.stats = before;
      if (this.state.row(seat) === "car") (ui.phone ? this.pspin : c.spin).twirl(7 * dx);
    }
  }

  /** A = done, from any row (Rush). */
  private ready(seat: number): void {
    const st = this.state;
    st.seats[seat].row = st.rows().length - 1;
    if (st.confirm(seat) === "ready") uiSound("ready");
  }

  /** Opens the seat's "who's driving?" list (tags another seat has are greyed out). */
  openTags(seat: number): void {
    const st = this.state;
    const c = this.cols[seat];
    if (!st.seats[seat].joined || st.seats[seat].ready || c.entry || this.fe.online.remoteSeat(seat)) return;
    const taken = new Set(this.tags.filter((t, j): t is string => !!t && j !== seat && st.seats[j].joined));
    for (const t of this.fe.online.remoteTags()) taken.add(t);
    c.entry = new TagEntryView(new TagEntry(this.fe.tags.book, this.tags[seat], taken), "Who's driving?");
    // (the touchscreen's: a big panel over the screen; a column is too narrow for fingers on a phone)
    const big = seat === this.fe.touchSeat && this.fe.touchLive;
    c.entry.el.classList.toggle("big", big && !ui.phone);
    c.entry.el.style.setProperty("--c", PCOL[seat]);
    (ui.phone ? this.ptagbox : big ? this.el : c.el).append(c.entry.el);
    this.ptagbox.classList.add("on");
    c.key = "";
    uiSound("open");
  }

  private closeTags(seat: number): void {
    const c = this.cols[seat];
    c.entry?.el.remove();
    c.entry = null;
    if (!this.cols.some((x) => x.entry)) this.ptagbox.classList.remove("on");
    c.key = "";
  }

  /** Seat drives as this tag (null: guest); a tag's saved car comes with it. */
  setTag(seat: number, id: string | null): void {
    const book = this.fe.tags.book;
    this.tags[seat] = id;
    this.guest[seat] = !id;
    const t = book.get(id);
    if (t?.setup) this.state.seats[seat].setup = structuredClone(t.setup);
    if (id) book.use(id);
    this.cols[seat].key = "";
  }

  private seatJoined(seat: number): void {
    // (with no tags saved yet nobody is asked: the column's GUEST chip says how to make one)
    if (!this.tags[seat] && !this.guest[seat] && this.fe.tags.book.ids().length) this.openTags(seat);
  }

  private seatLeft(seat: number): void {
    this.closeTags(seat);
    this.tags[seat] = null;
    this.guest[seat] = false;
  }

  /** A seat's tag picker / keyboard input; true while it's open (the seat's other input waits). */
  private tagInput(seat: number, e: Nav["each"][number]): boolean {
    const c = this.cols[seat];
    if (!c.entry) return false;
    const v = c.entry;
    const r =
      v.take() ??
      v.entry.update(
        { dx: e.dx, dy: e.dy, confirm: e.confirm, back: e.back, start: !!e.pressed.pause && !e.confirm },
        uiSound,
      );
    if (r) {
      if ("id" in r) this.setTag(seat, r.id);
      else if ("cancel" in r && !this.tags[seat]) this.guest[seat] = true;
      this.closeTags(seat);
    }
    return true;
  }

  private drawTags(seat: number): void {
    const fe = this.fe;
    const c = this.cols[seat];
    if (c.entry) c.entry.render(entryPrompts(fe, c.entry.entry, seat, this.tags[seat] ? "keep" : "guest"));
    const remote = fe.online.remoteSeat(seat);
    const name = remote ? fe.online.remoteName(seat) : fe.tags.book.name(this.tags[seat]);
    const y = fe.glyph("look", seat);
    const key = `${name}|${remote}|${y?.label}|${this.state.seats[seat].ready}`;
    if (c.tag.dataset.key === key) return;
    c.tag.dataset.key = key;
    c.tag.classList.toggle("guest", !name);
    c.tag.replaceChildren(
      h("b", "", name ?? "Guest"),
      ...(this.state.seats[seat].ready || remote
        ? []
        : [h("span", "how", glyphEl(y, "Y"), h("i", "", name ? "Change" : "Pick tag"))]),
    );
  }

  enter(): void {
    const fe = this.fe;
    fe.idle();
    fe.backdrop("studio");
    const acc = fe.arenaAccent();
    fe.setAccent(acc);
    fe.segment("SEG 03", ui.phone ? "YOUR CAR" : "");
    fe.ticker.show(true);
    fe.ticker.set("TALE OF THE TAPE", [
      "Heavy cars win the shoving, light ones win the flying",
      "Every part costs you something: read the small print",
      { brand: "glidewax" },
      "Paint by Glidewax: shine at any speed",
      { brand: "vulcore" },
      "Rims and rubber by Vulcore",
      ...sponsorItems(5, 2),
    ]);
    // (the arena is known by now: its geometry is worked out while they choose, and not on the loading card)
    const { arena } = fe.save.rules;
    if (arena !== RANDOM && !fe.online.active) void fe.game.prepareGeometry(new URLSearchParams({ arena }));
    fe.input.joining = true;
    fe.cars3d.setTyres(fe.save.cheats.bigTyres ? 1.5 : 1);
    this.state = new CarSelectState(fe.save.players, fe.save.rules.teams);
    for (let i = 0; i < 4; i++) this.closeTags(i);
    const seats = fe.tags.book.data.seats;
    for (let i = 0; i < 4; i++) {
      this.tags[i] = null;
      if (seats[i] && fe.tags.book.get(seats[i])) this.setTag(i, seats[i]);
      else this.tags[i] = null;
    }
    for (let i = 0; i < 4; i++)
      if (fe.input.players[i].connected) {
        this.state.join(i);
        this.seatJoined(i);
      }
    this.cols.forEach((c, i) => {
      c.spin.reset();
      this.buildRows(c, i);
    });
    this.pspin.reset();
    this.lastCount = -1;
    this.pkey = "";
    this.hold.clear();
    this.keyHeld = "";
    this.keyPressed = false;
    window.addEventListener("keydown", this.onKey, true);
    window.addEventListener("keyup", this.onKeyUp, true);
    window.addEventListener("blur", this.onKeyUp);
    this.render();
    this.drawHold();
    fe.game.announce("setup");
  }

  leave(): void {
    window.removeEventListener("keydown", this.onKey, true);
    window.removeEventListener("keyup", this.onKeyUp, true);
    window.removeEventListener("blur", this.onKeyUp);
    this.hold.clear();
    this.fe.holdBar(0);
    this.saveSetups();
  }

  // ── back out: B held by anyone playing here, or just pressed when nobody is ──

  /** Esc / Backspace of a keyboard half nobody plays on: back, never a way to join (Esc is also its Start). */
  private onKey = (e: KeyboardEvent): void => {
    const half = e.code === "Escape" ? "keyboard-1" : e.code === "Backspace" ? "keyboard-2" : "";
    if (!half || this.fe.input.seatOf(half) >= 0 || this.fe.game.controls.pairing.waiting) return;
    e.stopPropagation();
    e.preventDefault();
    if (e.repeat) return;
    this.keyHeld = e.code;
    this.keyPressed = true;
  };
  private onKeyUp = (e: Event): void => {
    if (e.type === "blur" || (e as KeyboardEvent).code === this.keyHeld) this.keyHeld = "";
  };

  /** The seats played on this machine. */
  private local(): number[] {
    return this.state.joined().filter((i) => !this.fe.online.remoteSeat(i));
  }

  /** To the match card, everyone's cars and tags kept; a guest leaves the room (asked twice, as on every screen). */
  private backOut(): void {
    const fe = this.fe;
    const here = this.local();
    if (here.length) fe.tags.book.setSeats(this.tags.map((t, i) => (here.includes(i) ? t : null)));
    uiSound("count");
    if (fe.online.isGuest) fe.go("main");
    else fe.go("setup", "rules");
  }

  private holding(who: number): boolean {
    if (who === KEYS) return !!this.keyHeld;
    if (who === SLAB) return this.fe.backDown;
    const p = this.fe.input.players[who];
    return p.connected && p.held.back;
  }

  private drawHold(): void {
    const fe = this.fe;
    const what = fe.online.isGuest ? "Leave the room" : "Back";
    this.holdHint.draw(fe, this.hold.progress(), what, undefined, !this.local().length);
    this.holdCols.forEach((c, i) => c.draw(fe, this.hold.progress(i), what, i));
    fe.holdBar(this.hold.progress());
  }

  private leaveSeat(i: number): void {
    const fe = this.fe;
    this.state.leave(i);
    this.seatLeft(i);
    uiSound("leave");
    fe.input.release(i);
    if (!this.state.joined().length) fe.go("setup", "rules");
  }

  private saveSetups(): void {
    const fe = this.fe;
    this.state.seats.forEach((s, i) => {
      fe.save.players[i] = structuredClone(s.setup);
      const t = this.tags[i];
      if (t && s.joined) fe.tags.book.setSetup(t, s.setup);
    });
    fe.persist();
  }

  update(dt: number, n: Nav): void {
    const fe = this.fe;
    const st = this.state;
    for (let i = 0; i < 4; i++) {
      const on = fe.input.players[i].connected || fe.online.remoteSeat(i);
      if (on && !st.seats[i].joined) {
        st.join(i);
        uiSound("join");
        this.seatJoined(i);
      } else if (!on && st.seats[i].joined) {
        st.leave(i);
        this.seatLeft(i);
      }
    }
    const pressed = this.keyPressed;
    this.keyPressed = false;
    if (!this.local().length && (n.back || pressed)) {
      this.backOut();
      // (a guest is asked again, and stays)
      if (fe.current !== "cars") return;
    } else if (pressed) this.hold.press(KEYS);
    if (fe.backDown && !this.hold.has(SLAB) && !fe.backHeldLong) this.hold.press(SLAB);
    for (const [i, e] of n.each.entries()) {
      const seat = st.seats[i];
      if (!seat?.joined || fe.online.remoteSeat(i)) continue;
      if (this.hold.has(i)) continue;
      const entry = this.cols[i].entry?.entry;
      // (on the tag keyboard B deletes, and is held for that)
      if (entry && e.back && this.holding(i) && entry.mode === "list") this.hold.press(i);
      if (this.tagInput(i, e)) continue;
      if (e.pressed.look && !seat.ready) {
        this.openTags(i);
        continue;
      }
      if (e.back) {
        // (leaving the seat waits for the button to come up: it may be a hold)
        const leaves = !seat.ready && seat.row === 0;
        if (this.holding(i)) this.hold.press(i, leaves);
        else if (leaves) {
          this.leaveSeat(i);
          if (fe.current !== "cars") return;
        }
        if (!leaves) uiSound(st.back(i) === "unready" ? "unready" : "back");
        continue;
      }
      if (seat.ready) continue;
      if (e.dy) {
        const was = seat.row;
        st.move(i, e.dy);
        if (seat.row !== was) uiSound("move");
      }
      if (e.dx) this.change(i, e.dx);
      if (e.confirm || e.pressed.pause) this.ready(i);
      if (e.pressed.prev || e.pressed.next) this.change(i, e.pressed.next ? 1 : -1);
    }
    const held = this.hold.frame(dt, (who) => this.holding(who));
    if (this.hold.time(SLAB) > TAP_S || (held.done && fe.backDown)) fe.backHeldLong = true;
    if (held.done) this.backOut();
    for (const i of held.taps) if (st.seats[i].joined) this.leaveSeat(i);
    if (fe.current !== "cars") return;
    this.drawHold();
    // (the countdown waits for whoever may be backing out)
    if (!this.hold.active && st.tick(dt)) {
      uiSound("go");
      this.saveSetups();
      const lineup = st.joined().map((i) => this.tags[i]);
      fe.tags.lineup = lineup;
      fe.tags.book.setSeats(lineup);
      fe.watching = false;
      fe.go(
        "loading",
        st.players().map((p) => teamPaint(p, st.teams)),
      );
      return;
    }
    const c = st.countdown === null ? -1 : Math.ceil(st.countdown);
    if (c !== this.lastCount) {
      if (c > 0) uiSound("count");
      this.lastCount = c;
    }
    this.render();
    this.draw3d(dt);
  }

  private render(): void {
    const st = this.state;
    const fe = this.fe;
    const rows = st.rows();
    const r = fe.save.rules;
    const joined = st.joined();
    const locked = joined.filter((i) => st.seats[i].ready).length;
    const sk = `${r.arena}|${goalText(r)}|${r.teams}|${locked}|${joined.length}`;
    if (this.status.dataset.key !== sk) {
      this.status.dataset.key = sk;
      this.status.replaceChildren(
        h("span", "acc", `${ARENA_INFO[r.arena].name} · ${goalText(r).toUpperCase()}${r.teams ? " · TEAMS" : ""}`),
        h("span", locked && locked === joined.length ? "hot" : "", `${locked} OF ${joined.length} LOCKED IN`),
      );
    }
    this.cols.forEach((c, i) => {
      const seat = st.seats[i];
      c.el.classList.toggle("empty", !seat.joined);
      c.el.classList.toggle("mine", i === fe.touchSeat);
      c.el.classList.toggle("ready", seat.ready);
      if (!seat.joined) {
        const g = fe.glyph("ok");
        const key = `join|${g?.label}|${g?.color}`;
        if (c.key !== key) {
          c.key = key;
          c.join.replaceChildren(
            ...(fe.touchLive
              ? [h("div", "big", "Tap to join"), h("div", "s", "Or press a button on a pad")]
              : [
                  h("div", "big", "Press", glyphEl(g), "to join"),
                  h("div", "s", fe.pairable ? "Any pad or keyboard half · P pairs a pad" : "Any pad or keyboard half"),
                ]),
          );
        }
        return;
      }
      this.drawTags(i);
      const s = seat.setup;
      const key = JSON.stringify([s, seat.row, seat.ready, st.teams, fe.deviceName(i), fe.online.remoteSeat(i)]);
      if (key === c.key) return;
      c.key = key;
      const def = carDef(s.car)!;
      c.name.textContent = def.name;
      fitText(c.name, 74);
      const mass = Math.round(applyParts({ ...T0.car, ...def.tune }, s.parts).mass);
      c.kind.textContent = `${def.kind} · ${mass} kg`;
      if (applyParts(T0.car, s.parts).manual > 0) c.kind.append(this.shiftHint(i));
      fitText(c.kind, 13, 9.5);
      c.dev.textContent = `${fe.deviceName(i).slice(0, 16)}${st.teams ? ` · TEAM ${TEAMS[s.team].name}` : ""}`;
      const now = statsOf(s);
      STAT_ROWS.forEach(([k], j) => {
        setSegBar(c.bars[j], now[k], c.stats ? c.stats[k] : now[k]);
        c.nums[j].textContent = String(Math.max(1, Math.round(now[k] * 10)));
      });
      c.stats = null;
      const idx = Math.min(seat.row, rows.length - 1);
      const sel = rows[idx];
      const slot = sel === "engine" || sel === "trans" || sel === "tyres" || sel === "frame" ? sel : null;
      c.desc.replaceChildren(
        ...(slot
          ? [h("b", "", part(slot, s.parts[slot]).name), " ", part(slot, s.parts[slot]).desc]
          : [h("b", "plus", `+ ${def.strong}`), " ", h("b", "minus", `− ${def.weak}`)]),
      );
      const list = rows.filter((x) => x !== "ready");
      const at = sel === "ready" ? list.length - 1 : list.indexOf(sel);
      const top = Math.max(0, Math.min(at - 1, list.length - WINDOW));
      c.rows.style.transform = `translateY(${-top * ROW_H}px)`;
      for (const [k, row] of list.entries()) {
        const el = c.rowEls.get(row)!;
        el.classList.toggle("sel", row === sel);
        el.classList.toggle("fade", k < top || k >= top + WINDOW);
        showValue(el.querySelector(".v")!, this.value(i, row));
      }
      c.go.classList.toggle("sel", sel === "ready");
      const g = fe.glyph("ok", i);
      // (another machine's column: its state, no buttons to press here)
      const remote = fe.online.remoteSeat(i);
      c.go.classList.toggle("remote", remote);
      c.go.replaceChildren(
        ...(remote
          ? [h("b", "", seat.ready ? "Locked in" : "Choosing…")]
          : seat.ready
            ? [h("b", "", "Ready")]
            : [glyphEl(g), h("b", "", "Lock in")]),
      );
      c.el.querySelector(".stamp i")!.textContent = remote
        ? ""
        : i === fe.touchSeat
          ? "tap to undo"
          : `${fe.btn("back", i)} undo`;
    });
    if (ui.phone) this.renderPhone();
    const cd = st.countdown;
    this.count.classList.toggle("on", cd !== null);
    if (cd !== null) {
      const t = `On air in ${Math.max(1, Math.ceil(cd))}`;
      if (this.count.textContent !== t) this.count.textContent = t;
    }
  }

  /** Seat `i` has a pad of its own on this machine. */
  private padOf(i: number) {
    const p = this.fe.input.players[i];
    const own = p?.connected && !this.fe.online.remoteSeat(i) && p.family !== "keyboard" && p.family !== "touch";
    return own ? p : null;
  }

  /** Seat `i`'s right stick (GameCube: the C-stick), as its car's turntable reads it. */
  private stick(i: number): [number, number] {
    const p = this.padOf(i);
    return p ? [p.cX, p.cY] : [0, 0];
  }

  private draw3d(dt: number): void {
    const st = this.state;
    const acc = this.fe.arenaAccent();
    if (ui.phone) {
      const i = this.mine();
      const seat = i >= 0 ? st.seats[i] : null;
      this.pspin.step(dt, ...this.stick(i));
      const setup = seat ? { ...teamPaint(seat.setup, st.teams), number: String(Math.max(0, i) + 1) } : null;
      const team = seat && st.teams ? TEAMS[seat.setup.team].css : undefined;
      const { yaw, tilt, lean } = this.pspin;
      this.fe.cars3d.draw(
        this.ptt,
        "phone",
        setup,
        yaw,
        PCOL[Math.max(0, i)],
        acc,
        seat ? 0 : 1,
        "column",
        team,
        tilt,
        lean,
      );
      return;
    }
    this.cols.forEach((c, i) => {
      const seat = st.seats[i];
      if (!seat.joined) c.spin.reset();
      c.spin.step(dt, ...(seat.joined ? this.stick(i) : []));
      const setup = seat.joined ? { ...teamPaint(seat.setup, st.teams), number: String(i + 1) } : null;
      const team = seat.joined && st.teams ? TEAMS[seat.setup.team].css : undefined;
      const { yaw, tilt, lean } = c.spin;
      this.fe.cars3d.draw(c.tt, `seat${i}`, setup, yaw, PCOL[i], acc, seat.joined ? 0 : 1, "column", team, tilt, lean);
    });
  }
}
