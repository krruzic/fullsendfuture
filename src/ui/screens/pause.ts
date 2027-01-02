// TIME OUT: the pause screen in the FSF LIVE broadcast language (docs/style.md "Menus"). Over the frozen, dimmed
// battle: a side panel at the left (the network bug with PAUSED, a huge TIME OUT, who paused: their colour, shape,
// P-number, tag and device; the rows RESUME, PHOTO MODE, RESTART MATCH, CHANGE CARS, CHANGE ARENA, OPTIONS, HOW TO PLAY, QUIT,
// the ones that end the match asking twice) and the standings at the right as a lower-third (the game, its target
// or clock, every car's score by shape). OPTIONS (volumes, quality, fullscreen, the touch controls on a touchscreen)
// and HOW TO PLAY (that seat's own buttons, the shift pair with a manual box) open in the panel. Online the battle
// goes on (src/ui/online.ts keeps it running and the pauser's car coasting): a red LIVE strip says so, the
// standings tick live, and only RESUME / PHOTO MODE / OPTIONS / HOW TO PLAY / QUIT are offered. Only the pauser drives it
// (src/ui/pauseGate.ts: the opening press is ignored, Start resumes, B backs out). Phones get the same markup laid
// out in CSS px with 46 px rows, the main panel in two columns so every row is on screen (src/ui/pause.css).
// PHOTO MODE (src/ui/screens/photo.ts, loaded when the menu first opens) takes the screen until it is left.
import "../pause.css";
import type { FrontEnd } from "../frontend.ts";
import type { MatchScreen } from "./match.ts";
import type { World } from "../../sim/world.ts";
import type { Action } from "../../app/controls.ts";
import type { FpsLevel } from "../../app/fps.ts";
import { RulesHud } from "../../app/rulesHud.ts";
import { ruleList, ruleRows } from "../ruleList.ts";
import { PCOL } from "../broadcast.ts";
import { glyphEl, h } from "../dom.ts";
import type { Nav, Screen } from "../screen.ts";
import type { PhotoScreen } from "./photo.ts";
import {
  aaName,
  aaStep,
  announcerName,
  announcerStep,
  BRIGHTNESS,
  brightnessName,
  feelStep,
  FPS_MODES,
  passesOf,
  QUALITY,
  RUMBLE_MODES,
  SHAKE_MODES,
  shakeLevel,
  TEAMS,
} from "../setup.ts";
import { uiSound } from "../sfx.ts";
import { CONFIRM, PauseGate, pauseRows, type PauseRow } from "../pauseGate.ts";

const LABEL: Record<PauseRow, string> = {
  resume: "Resume",
  photo: "Photo mode",
  restart: "Restart match",
  cars: "Change cars",
  arena: "Change arena",
  options: "Options",
  howto: "How to play",
  quit: "Quit",
};
const NOTE: Partial<Record<PauseRow, string>> = {
  resume: "Back on air",
  photo: "Fly round · take a picture",
  restart: "Same cars · same arena",
  cars: "Seg 03 · driver intros",
  arena: "Seg 02 · ten to pick from",
  options: "Sound · picture",
  howto: "Your buttons",
  quit: "Off air",
};
const ASK: Partial<Record<PauseRow, string>> = {
  restart: "Really restart?",
  cars: "End the match?",
  arena: "End the match?",
  quit: "Really quit?",
};

/** The player's shape (P1 circle, P2 triangle, P3 square, P4 diamond; src/app/hudKit.ts) as an inline SVG polygon
 * (points, not r / x / width: the phone sheet's reset clears SVG geometry properties). */
export function shapeEl(i: number, color: string): SVGSVGElement {
  const NS = "http://www.w3.org/2000/svg";
  const s = document.createElementNS(NS, "svg");
  s.setAttribute("viewBox", "-10 -10 20 20");
  s.setAttribute("class", "shp");
  const k = ((i % 4) + 4) % 4;
  const pts =
    k === 0
      ? Array.from({ length: 28 }, (_, j) => {
          const a = (j / 28) * Math.PI * 2;
          return `${(Math.cos(a) * 9).toFixed(2)},${(Math.sin(a) * 9).toFixed(2)}`;
        }).join(" ")
      : k === 1
        ? "0,-10 10.5,8.5 -10.5,8.5"
        : k === 2
          ? "-8.2,-8.2 8.2,-8.2 8.2,8.2 -8.2,8.2"
          : "0,-10.5 9.5,0 0,10.5 -9.5,0";
  const el = document.createElementNS(NS, "polygon");
  el.setAttribute("points", pts);
  el.style.fill = color;
  s.append(el);
  return s;
}

interface Row {
  label: () => string;
  note?: () => string;
  value?: () => string | Node;
  change?: (dx: number) => void;
  act?: () => void;
  cls?: string;
}

const photoCode = () => import("./photo.ts");

type Panel = "main" | "options" | "howto";

export class PauseScreen implements Screen {
  readonly el = h("div", "pause");
  /** Whose pause it is, and the guard against the opening press closing it (src/ui/pauseGate.ts). */
  readonly gate = new PauseGate();
  seat = 0;
  private side = h("div", "pz-side");
  private head = h("div", "pz-head");
  private who = h("div", "pz-who");
  private live = h("div", "pz-live");
  private rowsEl = h("div", "pz-rows");
  private hint = h("div", "pz-hint");
  private board = h("div", "pz-board");
  private boardKey = "";
  private rules = new RulesHud();
  private rows: Row[] = [];
  private index = 0;
  private panel: Panel = "main";
  private armed: PauseRow | null = null;
  private hintKey = "";

  constructor(private fe: FrontEnd) {
    this.side.append(
      h("div", "pz-bug", h("b", "", "FSF"), h("span", "", h("i", "", "Seg 00"), h("em", "", "Paused"))),
      this.head,
      this.who,
      this.rowsEl,
      this.hint,
    );
    this.el.append(h("div", "pz-dim"), this.live, this.side, this.board);
  }

  private get online(): boolean {
    return !!(this.fe as unknown as { online?: { active?: boolean } }).online?.active;
  }

  private get world(): World {
    return this.fe.game.world;
  }

  private name(car: number): string {
    const humans = this.fe.game.humans;
    return car < humans ? this.fe.game.hud.names?.[car] || `P${car + 1}` : `CPU ${car - humans + 1}`;
  }

  private color(car: number): string {
    return PCOL[this.world.cars[car].team % 4];
  }

  // ── rows ──

  private mainRows(): Row[] {
    return pauseRows(this.online).map((id) => ({
      label: () => (this.armed === id ? (ASK[id] ?? LABEL[id]) : LABEL[id]),
      note: () => (this.armed === id ? `${this.fe.btn("ok", this.seat)} again to confirm` : (NOTE[id] ?? "")),
      act: () => this.pick(id),
      cls: CONFIRM.has(id) ? "ends" : "",
    }));
  }

  private optionRows(): Row[] {
    const fe = this.fe;
    const S = () => fe.save.settings;
    const save = () => {
      fe.applySettings();
      fe.persist();
    };
    const meter = (v: number) => {
      const m = h("span", "pz-meter");
      for (let i = 0; i < 10; i++) m.append(h("i", i < Math.round(v * 10) ? "on" : ""));
      return m;
    };
    const vol = (k: "master" | "sfx" | "music" | "ambience" | "voice", label: string): Row => ({
      label: () => label,
      value: () => meter(S()[k]),
      change: (dx) => {
        S()[k] = Math.round(Math.max(0, Math.min(10, S()[k] * 10 + dx))) / 10;
        save();
      },
    });
    const rows: Row[] = [
      vol("master", "Master"),
      vol("sfx", "Effects"),
      vol("music", "Music"),
      vol("ambience", "Ambience"),
    ];
    rows.push(
      {
        label: () => "Announcer",
        value: () => announcerName(S().commentary),
        change: (dx) => {
          S().commentary = announcerStep(S().commentary, dx);
          save();
        },
      },
      vol("voice", "Announcer volume"),
      {
        label: () => "Subtitles",
        value: () => (S().subtitles ? "ON" : "OFF"),
        change: () => {
          S().subtitles = !S().subtitles;
          save();
        },
      },
    );
    const q = QUALITY.filter((x) => (x.id as string) !== "mobile" || this.phone);
    rows.push({
      label: () => "Quality",
      value: () => QUALITY.find((x) => x.id === S().quality)?.name ?? S().quality.toUpperCase(),
      change: (dx) => {
        const i = Math.max(
          0,
          q.findIndex((x) => x.id === S().quality),
        );
        const id = q[Math.max(0, Math.min(q.length - 1, i + dx))].id;
        if (id !== S().quality) Object.assign(S(), { quality: id, ...passesOf(id) });
        save();
      },
    });
    if (!this.phone)
      rows.push({
        label: () => "Anti-aliasing",
        value: () => aaName(S()),
        change: (dx) => {
          if (aaStep(S(), dx)) save();
        },
      });
    rows.push({
      label: () => "Brightness",
      value: () => brightnessName(S().brightness),
      change: (dx) => {
        S().brightness = Math.max(-BRIGHTNESS.max, Math.min(BRIGHTNESS.max, S().brightness + dx));
        save();
      },
    });
    rows.push({
      label: () => "Show FPS",
      value: () => FPS_MODES[S().fps],
      change: (dx) => {
        S().fps = Math.max(0, Math.min(2, S().fps + dx)) as FpsLevel;
        save();
      },
    });
    rows.push({
      label: () => "Camera shake",
      value: () => SHAKE_MODES[shakeLevel(S())],
      change: (dx) => {
        if (feelStep(S(), "shake", dx)) save();
      },
    });
    rows.push({
      label: () => "Rumble",
      value: () => RUMBLE_MODES[S().rumble],
      change: (dx) => {
        if (feelStep(S(), "rumble", dx)) save();
      },
    });
    if (!this.phone)
      rows.push({
        label: () => "Fullscreen",
        value: () => (document.fullscreenElement ? "ON" : "OFF"),
        change: () => {
          S().fullscreen = !document.fullscreenElement;
          fe.setFullscreen(S().fullscreen);
          save();
        },
      });
    if (this.family === "touch") {
      const s = S() as unknown as Record<string, number | boolean>;
      const flag = (k: string, label: string): Row => ({
        label: () => label,
        value: () => (s[k] ? "ON" : "OFF"),
        change: () => {
          s[k] = !s[k];
          save();
        },
      });
      const step = (k: string, label: string): Row => ({
        label: () => label,
        value: () => meter(Number(s[k]) / 10),
        change: (dx) => {
          s[k] = Math.max(0, Math.min(10, Number(s[k]) + dx));
          save();
        },
      });
      if ("touchAutoGas" in s)
        rows.push(
          {
            label: () => "Layout",
            value: () => (s.touchClassic ? "CLASSIC" : "STICK"),
            change: () => {
              s.touchClassic = !s.touchClassic;
              save();
            },
          },
          flag("touchAutoGas", "Auto-gas"),
          flag("touchLefty", "Left-handed"),
          step("touchSize", "Button size"),
          step("touchAlpha", "Opacity"),
        );
    }
    rows.push({ label: () => "Back", note: () => "Remap: options, main menu", act: () => this.open("main") });
    return rows;
  }

  private get phone(): boolean {
    return this.fe.root.classList.contains("phone");
  }

  private get family(): string {
    return this.fe.glyph("ok", this.seat)?.family ?? "xbox";
  }

  /** That seat's own buttons, as glyphs (touch: the on-screen controls in words). */
  private howRows(): Row[] {
    const fe = this.fe;
    const seat = this.seat;
    const g = (a: Action, f?: string) => () => glyphEl(fe.glyph(a, seat), f);
    const manual = /^manual/.test((fe.screens.match as MatchScreen).players[seat]?.parts?.trans ?? "");
    const touch = this.family === "touch";
    const keys = this.family === "keyboard";
    const text = (t: string) => () => h("span", "pz-k", t);
    const steer = touch
      ? text("Left thumb stick")
      : keys
        ? () => h("span", "pz-ks", glyphEl(fe.glyph("left", seat)), glyphEl(fe.glyph("right", seat)))
        : text("Left stick");
    const boost = fe.game.world.rules.boost !== "off";
    if (touch && !fe.save.settings.touchClassic) return this.stickRows(manual, boost);
    const rows: Row[] = [
      { label: () => "Gas", value: touch ? text("GAS · right thumb") : g("gas") },
      { label: () => "Brake / reverse", value: touch ? text("BRAKE") : g("brake") },
      { label: () => "Steer", value: steer },
      { label: () => "Fire", value: touch ? text("FIRE") : g("fire") },
      ...(touch || keys
        ? [
            { label: () => "Wings (hold, in the air)", value: touch ? text("WINGS") : g("wings") },
            { label: () => "Powerslide", value: touch ? text("SLIDE") : g("slide") },
          ]
        : [{ label: () => "Slide · wings in the air (hold)", value: g("stunt") }]),
      ...(boost ? [{ label: () => "Boost", value: touch ? text("BOOST") : g("boost") }] : []),
      { label: () => "Look back", value: touch ? text("LOOK") : g("look") },
      { label: () => "Drop weapon", value: touch ? text("DROP") : g("drop") },
    ];
    if (manual)
      rows.push(
        { label: () => "Shift up", value: touch ? text("▲ shift") : g("shiftUp") },
        { label: () => "Shift down", value: touch ? text("▼ shift") : g("shiftDown") },
      );
    rows.push({ label: () => "Pause", value: touch ? text("II") : g("pause") });
    rows.push({ label: () => "Back", act: () => this.open("main") });
    return rows;
  }

  /** The controls list for the touch layout STICK. */
  private stickRows(manual: boolean, boost: boolean): Row[] {
    const auto = this.fe.save.settings.touchAutoGas;
    const row = (label: string, t: string): Row => ({ label: () => label, value: () => h("span", "pz-k", t) });
    return [
      row("Gas", auto ? "By itself" : "Stick forward"),
      row("Brake / reverse", "Stick back"),
      row("Steer", "Stick left / right"),
      row("Slide · wings in the air", "SLIDE / WINGS"),
      ...(boost ? [row("Boost", "BOOST")] : []),
      row("Fire", "FIRE"),
      row("Spin round", "Stick back + side"),
      row("Tilt with wings out", "Stick"),
      row("Look back", "LOOK"),
      row("Drop weapon", "DROP"),
      ...(manual ? [row("Shift up / down", "▲ ▼")] : []),
      row("Pause", "II"),
      { label: () => "Back", act: () => this.open("main") },
    ];
  }

  private open(p: Panel): void {
    this.panel = p;
    this.armed = null;
    this.rows = p === "main" ? this.mainRows() : p === "options" ? this.optionRows() : this.howRows();
    this.index = p === "main" ? Math.max(0, pauseRows(this.online).indexOf(this.lastMain)) : 0;
    if (p === "howto") this.index = this.rows.length - 1;
    this.el.dataset.panel = p;
    this.head.replaceChildren(
      h("div", "k", p === "main" ? "Broadcast paused" : "Time out"),
      h("div", "t", p === "main" ? "Time out" : p === "options" ? "Options" : "How to play"),
    );
    this.build();
  }

  /** The camera's screen while it is up. */
  private photo: PhotoScreen | null = null;
  private opening = false;

  private async shoot(): Promise<void> {
    if (this.opening || this.photo) return;
    this.opening = true;
    try {
      const { PhotoScreen } = await photoCode();
      // (resumed, or the match over, before it came)
      if (this.gate.seat < 0 || this.fe.game.world.over) return;
      this.photo = new PhotoScreen(this.fe, this.seat, this.online, () => this.putAway());
      this.el.classList.add("shooting");
    } catch (e) {
      console.error("no photo mode:", e);
      this.photo?.close();
      this.photo = null;
      this.fe.toast("PHOTO MODE DID NOT LOAD");
    } finally {
      this.opening = false;
    }
  }

  private putAway(): void {
    this.photo?.close();
    this.photo = null;
    this.el.classList.remove("shooting");
  }

  /** The main row to come back to from a sub-panel. */
  private lastMain: PauseRow = "resume";

  private pick(id: PauseRow): void {
    const fe = this.fe;
    this.lastMain = id;
    if (CONFIRM.has(id) && this.armed !== id) {
      this.armed = id;
      return this.draw();
    }
    if (id === "resume") return this.resume();
    if (id === "photo") return void this.shoot();
    if (id === "options" || id === "howto") return this.open(id);
    fe.closePause();
    if (id === "restart") {
      (fe.screens.match as MatchScreen).reset();
      fe.game.newMatch();
      fe.wipe();
      return;
    }
    fe.tags.drop();
    fe.game.hud.canvas.style.visibility = "hidden";
    fe.go(id === "cars" ? "cars" : id === "arena" ? "setup" : "main");
  }

  private build(): void {
    this.rowsEl.replaceChildren(
      ...this.rows.map((r, i) => {
        const el = h(
          "div",
          `pz-r ${r.cls ?? ""}${r.change ? " chg" : ""}${r.value && !r.change && !r.act ? " info" : ""}`,
          h("span", "pz-l"),
          r.note ? h("span", "pz-n") : null,
          r.value ? h("span", "pz-v") : null,
        );
        el.addEventListener("click", (e) => {
          this.index = i;
          if (r.change) {
            const b = el.getBoundingClientRect();
            r.change((e as MouseEvent).clientX < b.left + b.width * 0.75 ? -1 : 1);
          } else r.act?.();
          this.draw();
        });
        return el;
      }),
    );
    this.draw();
  }

  private draw(): void {
    [...this.rowsEl.children].forEach((el, i) => {
      const r = this.rows[i];
      if (!r) return;
      el.classList.toggle("sel", i === this.index);
      el.classList.toggle("armed", this.panel === "main" && this.armed === pauseRows(this.online)[i]);
      const l = el.querySelector(".pz-l")!;
      if (l.textContent !== r.label()) l.textContent = r.label();
      const n = el.querySelector(".pz-n");
      if (n && r.note && n.textContent !== r.note()) n.textContent = r.note();
      const v = el.querySelector(".pz-v");
      if (v && r.value) {
        const val = r.value();
        if (typeof val === "string") v.textContent = val;
        else v.replaceChildren(val);
      }
    });
    (this.rowsEl.children[this.index] as HTMLElement | undefined)?.scrollIntoView?.({ block: "nearest" });
  }

  // ── the standings ──

  private drawBoard(): void {
    const w = this.world;
    const teams = w.T.rules.teams;
    const B = this.rules.bug(w, (i) => this.name(i));
    const entries = teams
      ? [...new Set(w.cars.map((c) => c.team))].map((t) => ({
          key: `t${t}`,
          name: `${TEAMS[t]?.name ?? "TEAM"} TEAM`,
          color: PCOL[t % 4],
          shape: t,
          score: w.teamScore(t),
          me: w.cars[this.seat]?.team === t,
        }))
      : w.cars.map((c, i) => ({
          key: `c${i}`,
          name: this.name(i),
          color: this.color(i),
          shape: c.team,
          score: w.mods.shown(c),
          me: i === this.seat,
        }));
    entries.sort((a, b) => b.score - a.score);
    const rules = ruleList(w.rules);
    const key = JSON.stringify([B.mode, B.target, B.big, B.hot, entries, rules]);
    if (key === this.boardKey) return;
    this.boardKey = key;
    this.board.replaceChildren(
      h(
        "div",
        "pz-bhd",
        h("span", "", h("i", "", B.mode), h("b", "", B.target)),
        B.big ? h("em", B.hot ? "hot" : "", B.big) : null,
      ),
      ...(rules.length ? [h("div", `pz-rl${rules.length > 6 ? " many" : ""}`, ...ruleRows(rules, 14))] : []),
      ...entries.map((e, k) =>
        h(
          "div",
          { class: `pz-sc${e.me ? " me" : ""}`, style: `--c:${e.color}` },
          h("span", "pz-pos", String(k + 1)),
          shapeEl(e.shape, e.color),
          h("span", "pz-name", e.name),
          h("span", "pz-pts", String(e.score)),
        ),
      ),
    );
  }

  private drawHint(): void {
    const fe = this.fe;
    const seat = this.seat;
    const r = this.rows[this.index];
    const what = r?.act ? (this.armed ? "Confirm" : "Select") : r?.change ? "Change" : "";
    const key = `${fe.btn("ok", seat)}|${fe.btn("back", seat)}|${fe.btn("pause", seat)}|${this.panel}|${what}|${fe.pairable}`;
    if (key === this.hintKey) return;
    this.hintKey = key;
    const back = this.panel !== "main" ? "Back" : this.armed ? "Cancel" : "Resume";
    const same = fe.btn("pause", seat) === fe.btn("ok", seat) || fe.btn("pause", seat) === fe.btn("back", seat);
    const kids = [
      ...(what ? [h("span", "", r?.act ? glyphEl(fe.glyph("ok", seat)) : h("span", "pad key arr", "◀ ▶"), what)] : []),
      h("span", "", glyphEl(fe.glyph("back", seat), "B"), back),
    ];
    if (!same) kids.push(h("span", "", glyphEl(fe.glyph("pause", seat), "START"), "Resume"));
    if (fe.pairable) kids.push(h("span", "", h("span", "pad key arr", "P"), "Pair a pad"));
    this.hint.replaceChildren(...kids);
  }

  private resume(): void {
    uiSound("close");
    this.fe.closePause();
  }

  enter(arg?: unknown): void {
    const fe = this.fe;
    // (the broadcast stage, not Rush's 640 x 360 one: under the network bug, over the battle)
    if (this.el.parentElement !== fe.stage) fe.stage.insertBefore(this.el, fe.bug.el);
    this.seat = Number(arg ?? 0);
    void photoCode().catch(() => undefined);
    this.gate.close();
    this.gate.open(this.seat);
    this.lastMain = "resume";
    const car = this.world.cars[this.seat];
    const col = car ? this.color(this.seat) : PCOL[this.seat % 4];
    this.el.style.setProperty("--acc", fe.arenaAccent(fe.playing));
    this.el.style.setProperty("--pc", col);
    this.el.classList.toggle("online", this.online);
    this.who.replaceChildren(
      h("span", "pz-pn", `P${this.seat + 1}`),
      shapeEl(car?.team ?? this.seat, "currentColor"),
      h(
        "span",
        "pz-tag",
        h("b", "", this.name(this.seat)),
        h("i", "", [fe.deviceName(this.seat), "paused the show"].filter(Boolean).join(" · ")),
      ),
    );
    this.live.replaceChildren(h("b", "", "Live"), h("span", "ml", "The match is still running · your car coasts"));
    this.boardKey = "";
    this.hintKey = "";
    this.open("main");
    this.drawBoard();
    this.drawHint();
    this.el.classList.remove("in");
    void this.el.offsetWidth;
    this.el.classList.add("in");
    uiSound("open");
  }

  leave(): void {
    this.putAway();
    this.gate.close();
  }

  update(dt: number, n: Nav): void {
    if (this.photo) return this.photo.update(dt, n);
    const e = n.each[this.seat];
    this.drawBoard();
    this.drawHint();
    const a = this.gate.input(e && { back: e.back, confirm: e.confirm, dy: e.dy, dx: e.dx, pause: !!e.pressed.pause });
    if (!a) return;
    if (a === "resume") return this.resume();
    if (a === "back") {
      if (this.panel !== "main") {
        uiSound("back");
        return this.open("main");
      }
      if (this.armed) {
        this.armed = null;
        uiSound("back");
        return this.draw();
      }
      return this.resume();
    }
    const r = this.rows[this.index];
    if (a === "up" || a === "down") {
      this.index = (this.index + (a === "down" ? 1 : -1) + this.rows.length) % this.rows.length;
      this.armed = null;
      uiSound("move");
    } else if (a === "left" || a === "right") {
      if (!r?.change) return;
      r.change(a === "right" ? 1 : -1);
      uiSound("change");
    } else if (a === "select") {
      if (r?.act) {
        uiSound("select");
        r.act();
        if (!this.fe.overlay) return;
      } else if (r?.change) {
        r.change(1);
        uiSound("change");
      }
    }
    this.draw();
  }
}
