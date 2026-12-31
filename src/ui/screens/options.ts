// Options, as the network's set-up desk: three sections as big tabs (LB / RB, or left / right on the SECTION row),
// that section's rows as a match card, and a side panel with what the selection does. Video: quality presets
// (render scale for weaker PCs), fullscreen. Audio: master, effects, music. Controls: every connected device's
// bindings, a guided remap (press each action's button in turn, hold to skip) and reset, pairing (src/app/pairing.ts),
// what every pad sends live, and a test in which the buttons do nothing else. The cheats moved to the
// battle setup's rulebook (mutators). Everything saves at once. On a touchscreen a fourth section, TOUCH: layout, auto-gas,
// left-handed, button size and opacity (src/app/touchMap.ts).
import { FAMILY_NAME } from "@kindling/input";
import type { Action } from "../../app/controls.ts";
import type { FrontEnd } from "../frontend.ts";
import { glyphEl, h, ui } from "../dom.ts";
import { SIGNAL } from "../broadcast.ts";
import { ListMenu, type Item } from "../list.ts";
import type { Nav, Screen } from "../screen.ts";
import {
  aaName,
  aaStep,
  announcerName,
  announcerStep,
  BRIGHTNESS,
  brightnessName,
  feelStep,
  FPS_MODES,
  INTRO_MODES,
  passesOf,
  QUALITY,
  RUMBLE_MODES,
  SHAKE_MODES,
  shakeLevel,
} from "../setup.ts";
import { LEVELS, type Level } from "../../view/gfx/settings.ts";
import { HintBar, type Hint } from "../hints.ts";
import { uiSound } from "../sfx.ts";
import { touchCapable } from "../../app/mobile.ts";
import { PadLive, triggerNews } from "../padLive.ts";

type Section = "VIDEO" | "AUDIO" | "CONTROLS" | "TOUCH";
const SECTIONS: Section[] = ["VIDEO", "AUDIO", "CONTROLS", ...(touchCapable() ? (["TOUCH"] as const) : [])];
/** `on`: only a keyboard has it, or only a pad. */
const DRIVE: [Action, string, ("keys" | "pads")?][] = [
  ["gas", "GAS"],
  ["brake", "BRAKE / REVERSE"],
  ["fire", "FIRE"],
  ["boost", "BOOST"],
  ["stunt", "SLIDE / WINGS", "pads"],
  ["wings", "WINGS", "keys"],
  ["slide", "POWERSLIDE", "keys"],
  ["look", "LOOK BACK"],
  ["drop", "DROP WEAPON"],
  ["shiftUp", "SHIFT UP (MANUAL)"],
  ["shiftDown", "SHIFT DOWN (MANUAL)"],
  ["pause", "PAUSE"],
];

const driveOf = (family: string) => DRIVE.filter(([, , on]) => !on || (on === "keys") === (family === "keyboard"));

const QUALITY_HELP: Record<string, string> = {
  mobile: "Small textures, and fewer pixels whenever the frame rate drops.",
  low: "For laptops and graphics built into the processor.",
  medium: "For older graphics cards.",
  high: "Extra pixels in split screen, and fewer for a while whenever the frame rate would drop.",
  ultra: "For strong graphics cards.",
};

const PAIR_WAKE = "Pair a Switch 2 pad";
const PAIR_FIND = "Pair a GameCube adapter";

function meter(v: number): HTMLSpanElement {
  const m = h("span", "meter");
  for (let i = 0; i < 10; i++) m.append(h("i", i < Math.round(v * 10) ? "on" : ""));
  m.append(h("b", "", String(Math.round(v * 10))));
  return m;
}

export class OptionsScreen implements Screen {
  readonly el = h("div", "opts");
  private section: Section = "VIDEO";
  private menu: ListMenu;
  private noteT = h("div", "t ml");
  private noteS = h("div", "s ml");
  private binds = h("div", "binds");
  private devIndex = 0;
  private bindKey = "";
  private tabs = h("div", "tabs");
  private tabKey = "";
  private hints = new HintBar("foot");
  private live = new PadLive();
  /** Testing the buttons: they show, and do nothing else, until B is held (or Escape, or the mouse). */
  private testing = false;
  private backHeld = 0;

  constructor(private fe: FrontEnd) {
    const S = () => fe.save.settings;
    const only = (s: Section) => () => this.section !== s;
    const save = () => {
      fe.applySettings();
      fe.persist();
    };
    const announcer = () => this.section !== "AUDIO";
    const vol = (k: "master" | "sfx" | "music" | "ambience" | "voice", label: string): Item => ({
      label,
      value: () => meter(S()[k]),
      change: (dx) => {
        const v = Math.round(Math.max(0, Math.min(10, S()[k] * 10 + dx))) / 10;
        if (v === S()[k]) return false;
        S()[k] = v;
        save();
      },
      hidden: k === "voice" ? announcer : only("AUDIO"),
    });
    const pass = (k: "shadows" | "ao" | "refl", label: string): Item => ({
      label,
      value: () => LEVELS[S()[k]],
      change: (dx) => {
        const v = Math.max(0, Math.min(2, S()[k] + dx)) as Level;
        if (v === S()[k]) return false;
        S()[k] = v;
        save();
      },
      hidden: only("VIDEO"),
    });
    const items: Item[] = [
      { label: "Section", value: () => this.section, change: (dx) => this.flip(dx), hidden: () => true },
      {
        label: "Quality",
        value: () => QUALITY.find((q) => q.id === S().quality)!.name,
        change: (dx) => {
          const i = QUALITY.findIndex((q) => q.id === S().quality);
          const j = Math.max(0, Math.min(QUALITY.length - 1, i + dx));
          if (i === j) return false;
          Object.assign(S(), { quality: QUALITY[j].id, ...passesOf(QUALITY[j].id) });
          save();
        },
        hidden: only("VIDEO"),
      },
      pass("shadows", "Shadows"),
      pass("ao", ui.phone ? "Occlusion" : "Ambient occlusion"),
      pass("refl", "Reflections"),
      {
        label: "Anti-aliasing",
        value: () => aaName(S()),
        change: (dx) => {
          if (!aaStep(S(), dx)) return false;
          save();
        },
        hidden: only("VIDEO"),
      },
      {
        label: "Brightness",
        value: () => brightnessName(S().brightness),
        change: (dx) => {
          const v = Math.max(-BRIGHTNESS.max, Math.min(BRIGHTNESS.max, S().brightness + dx));
          if (v === S().brightness) return false;
          S().brightness = v;
          save();
        },
        hidden: only("VIDEO"),
      },
      {
        label: "Show FPS",
        value: () => FPS_MODES[S().fps],
        change: (dx) => {
          const v = Math.max(0, Math.min(2, S().fps + dx)) as Level;
          if (v === S().fps) return false;
          S().fps = v;
          save();
        },
        hidden: only("VIDEO"),
      },
      {
        label: "Camera shake",
        value: () => SHAKE_MODES[shakeLevel(S())],
        change: (dx) => {
          if (!feelStep(S(), "shake", dx)) return false;
          save();
        },
        hidden: only("VIDEO"),
      },
      {
        label: "Match intro",
        value: () => INTRO_MODES.find((m) => m.id === S().intro)!.name,
        change: (dx) => {
          const i = INTRO_MODES.findIndex((m) => m.id === S().intro);
          const j = Math.max(0, Math.min(INTRO_MODES.length - 1, i + dx));
          if (i === j) return false;
          S().intro = INTRO_MODES[j].id;
          save();
        },
        hidden: only("VIDEO"),
      },
      {
        label: "Fullscreen",
        value: () => (document.fullscreenElement ? "ON" : "OFF"),
        toggle: () => !!document.fullscreenElement,
        change: () => {
          S().fullscreen = !document.fullscreenElement;
          fe.setFullscreen(S().fullscreen);
          save();
        },
        hidden: only("VIDEO"),
      },
      vol("master", "Master"),
      vol("sfx", "Effects"),
      vol("music", "Music"),
      vol("ambience", "Ambience"),
      {
        label: "Announcer",
        value: () => announcerName(S().commentary),
        change: (dx) => {
          const v = announcerStep(S().commentary, dx);
          if (v === S().commentary) return false;
          S().commentary = v;
          save();
        },
        hidden: announcer,
      },
      vol("voice", "Announcer volume"),
      {
        label: "Subtitles",
        value: () => (S().subtitles ? "ON" : "OFF"),
        toggle: () => S().subtitles,
        change: () => {
          S().subtitles = !S().subtitles;
          save();
        },
        hidden: announcer,
      },
      {
        label: "Device",
        value: () => this.device()?.name.toUpperCase().slice(0, 24) ?? "NONE",
        change: (dx) => {
          const n = fe.input.deviceList().length;
          if (n < 2) return false;
          this.devIndex = (((this.devIndex + dx) % n) + n) % n;
        },
        hidden: only("CONTROLS"),
      },
      { label: "Remap", activate: () => this.remap(), hidden: only("CONTROLS") },
      {
        label: "Reset to defaults",
        activate: () => {
          const d = this.device();
          if (!d) return;
          fe.input.resetBindings(d.key);
          fe.toast(`${d.name.toUpperCase()}: DEFAULT CONTROLS`);
        },
        hidden: only("CONTROLS"),
      },
      {
        label: "Rumble",
        value: () => RUMBLE_MODES[S().rumble],
        change: (dx) => {
          if (!feelStep(S(), "rumble", dx)) return false;
          save();
          this.fe.game.controls.rumble.play(this.pad()?.handle ?? null, "kill");
        },
        hidden: only("CONTROLS"),
      },
      {
        label: () => (this.testing ? "Testing the buttons" : "Test buttons"),
        activate: () => this.test(!this.testing),
        hidden: () => ui.phone || this.section !== "CONTROLS",
      },
      {
        label: PAIR_WAKE,
        activate: () => fe.game.controls.pairing.request("wake", performance.now() / 1000),
        // (pads on a cable: not on a phone)
        hidden: () => ui.phone || this.section !== "CONTROLS",
      },
      {
        label: PAIR_FIND,
        activate: () => fe.game.controls.pairing.request("find", performance.now() / 1000),
        hidden: () => ui.phone || this.section !== "CONTROLS",
      },
    ];
    const flag = (k: "touchAutoGas" | "touchLefty", label: string): Item => ({
      label,
      value: () => (S()[k] ? "ON" : "OFF"),
      toggle: () => S()[k],
      change: () => {
        S()[k] = !S()[k];
        save();
      },
      hidden: only("TOUCH"),
    });
    const step = (k: "touchSize" | "touchAlpha", label: string): Item => ({
      label,
      value: () => meter(S()[k] / 10),
      change: (dx) => {
        const v = Math.max(0, Math.min(10, S()[k] + dx));
        if (v === S()[k]) return false;
        S()[k] = v;
        save();
      },
      hidden: only("TOUCH"),
    });
    items.push(
      {
        label: "Layout",
        value: () => (S().touchClassic ? "CLASSIC" : "STICK"),
        change: () => {
          S().touchClassic = !S().touchClassic;
          save();
        },
        hidden: only("TOUCH"),
      },
      flag("touchAutoGas", "Auto-gas"),
      flag("touchLefty", "Left-handed"),
      step("touchSize", ui.phone ? "Size" : "Button size"),
      step("touchAlpha", "Opacity"),
    );
    this.menu = new ListMenu(items, "card");
    this.menu.onChange = () => this.describe();
    this.el.append(
      h("div", "hd", h("div", "k", "The set-up desk"), h("div", "t", "Options")),
      this.tabs,
      h("div", "body", this.menu.el, this.live.el),
      h("div", "side", h("div", "k", "What this does"), this.noteT, this.noteS, this.binds),
      this.hints.el,
    );
    this.describe();
  }

  private device() {
    const list = this.fe.input.deviceList();
    return list[Math.min(this.devIndex, list.length - 1)];
  }

  /** The pad last used, for a sample of the rumble. */
  private pad() {
    const list = this.fe.input.deviceList().filter((d) => d.kind !== "keyboard");
    return list.find((d) => d.handle === this.fe.input.lastDevice) ?? list[0];
  }

  private flip(dx: number): boolean {
    const i = SECTIONS.indexOf(this.section);
    this.section = SECTIONS[(i + dx + SECTIONS.length) % SECTIONS.length];
    this.menu.cur.settle();
    this.describe();
    return true;
  }

  private remap(): void {
    const d = this.device();
    if (!d) return;
    const s = this.fe.input.startRemap(
      d.handle,
      driveOf(d.family).map(([a]) => a),
    );
    if (!s) this.fe.toast("CAN'T REMAP THAT DEVICE");
  }

  private test(on: boolean): void {
    this.testing = on;
    this.backHeld = 0;
    this.describe();
    this.menu.render();
  }

  /** The pairing rows: what the last try did, and what this site may already use. */
  private pairHelp(what: string): string {
    const p = this.fe.game.controls.pairing;
    if (p.support !== "yes")
      return p.support === "insecure"
        ? "Pairing needs a secure address: open the game on https or localhost."
        : "This browser can't pair pads. Use Chrome or Edge: Firefox and Safari have no way to.";
    const here = p.allowed?.length
      ? `Paired on this site: ${p.allowed.join(", ")}.`
      : "Nothing is paired on this site yet. Browsers keep this per site: a pad paired on another one has to be paired here once too.";
    return `${what} ${here}`;
  }

  /** What the highlighted row does: a title and a line or two. */
  private help(): [string, string] {
    const S = this.fe.save.settings;
    const it = this.menu.cur.item;
    const row = typeof it.label === "string" ? it.label : it.label();
    switch (row) {
      case PAIR_WAKE:
        return [
          "Switch 2 pads",
          this.pairHelp(
            this.fe.game.controls.pro.asleep
              ? "One is plugged in but asleep: pair it here to wake it."
              : "A Switch 2 Pro or NSO GameCube pad on a USB cable sends nothing until it is woken. P does it too.",
          ),
        ];
      case PAIR_FIND:
        return [
          "GameCube adapter",
          this.pairHelp(
            "The adapter (its switch on Wii U), a Switch Pro pad, and the analog L / R of an NSO GameCube pad. Shift + P does it too.",
          ),
        ];
      case "Test buttons":
        return ["Test buttons", "Press everything: the strip shows what each pad sends, and the menu stays put."];
      case "Testing the buttons":
        return ["Testing", triggerNews(this.fe) || "Press everything. Pull L and R all the way to see what they send."];
      case "Quality": {
        const q = QUALITY.find((x) => x.id === S.quality)!;
        return [
          `${q.name}: ${q.note}`,
          `${QUALITY_HELP[q.id]} Quality also sets the rows under it. Change any of them by hand afterwards.`,
        ];
      }
      case "Shadows":
        return ["Shadows", "Cars, shots and wreckage throw moving shadows. High makes them finer."];
      case "Occlusion":
      case "Ambient occlusion":
        return ["Ambient occlusion", "Darkens corners and the ground under the cars, so things sit where they stand."];
      case "Reflections":
        return ["Reflections", "Wet and polished floors mirror what is over them."];
      case "Anti-aliasing":
        return [
          "Anti-aliasing",
          "Smooths jagged edges. Fast costs next to nothing, full is the cleanest. Auto lets quality decide.",
        ];
      case "Brightness":
        return ["Brightness", "Of the battle, not the menus. Turn it up for a dim screen or a bright room."];
      case "Show FPS":
        return [
          "Show FPS",
          "Frames a second at the bottom of the battle, and the size the picture is drawn at. FPS + TIME adds how long each frame takes.",
        ];
      case "Camera shake":
        return [
          "Camera shake",
          "How much hits, blasts and landings move your view, and the moment of slow motion as a car blows up. Off keeps the picture steady.",
        ];
      case "Rumble": {
        const d = this.pad();
        const has = d && this.fe.game.controls.rumble.has(d.handle);
        const pad = !d ? "" : has ? ` ${d.name}: ${has}.` : ` ${d.name} has nothing here to rumble with.`;
        return ["Rumble", `Every pad feels its own car: hits, landings, tyres, weapons.${pad}`];
      }
      case "Match intro":
        return [
          "Match intro",
          "A flight over the arena before the battle. Any button skips it, and a rematch goes straight to the grid. Online, the host's choice counts.",
        ];
      case "Fullscreen":
        return ["Fullscreen", "The whole screen for the game. F11 does it too."];
      case "Master":
        return ["Master", "Everything at once."];
      case "Effects":
        return ["Effects", "Engines, weapons, crashes and the menus."];
      case "Music":
        return ["Music", "In the menus and in battle."];
      case "Ambience":
        return ["Ambience", "The arena itself: the crowd, the wind, the city."];
      case "Announcer":
        return [
          "Announcer",
          "The voice of FSF LIVE. Key moments keeps him to the kills and turns that decide the match.",
        ];
      case "Announcer volume":
        return ["Announcer volume", "The music and the effects step back a little while he talks."];
      case "Subtitles":
        return ["Subtitles", "What the announcer says, along the bottom of the screen."];
      case "Auto-gas":
        return ["Auto-gas", `The car drives by itself. ${S.touchClassic ? "BRAKE stops it." : "Pull back to brake."}`];
      case "Left-handed":
        return ["Left-handed", "Swaps the sides: the stick on the right, the buttons on the left."];
      case "Size":
      case "Button size":
        return ["Button size", "Bigger buttons for bigger thumbs."];
      case "Opacity":
        return ["Opacity", "How solid the buttons look while you aren't touching them."];
      case "Layout":
        return S.touchClassic
          ? [
              "Classic: a button for everything",
              "The left thumb only steers. GAS is in the right corner with BRAKE, SLIDE and FIRE round it. Slide your thumb from GAS onto FIRE or SLIDE and the gas stays down.",
            ]
          : [
              "Stick: one thumb drives",
              "Left thumb anywhere on the left: forward is gas, back is brake and reverse, sideways steers. On the right, FIRE, one button that slides on the ground and opens your wings in the air, and BOOST.",
            ];
      default:
        return [
          "Pads and keys",
          "Remap: press the button you want for each action, or hold one to skip. Manual gearboxes also shift with a flick of the right stick (GameCube: C-stick), up or down.",
        ];
    }
  }

  private describe(): void {
    const sec = (this.el.dataset.section = this.section);
    const [t, s] = this.help();
    this.noteT.textContent = t;
    this.noteS.textContent = s;
    this.binds.style.display = sec === "CONTROLS" ? "" : "none";
    this.live.el.style.display = sec === "CONTROLS" && !ui.phone ? "" : "none";
    this.bindKey = "";
    this.drawTabs();
  }

  private drawTabs(): void {
    const fe = this.fe;
    const p = fe.glyph("prev"),
      nx = fe.glyph("next");
    const key = `${this.section}|${p?.label}|${nx?.label}`;
    if (key === this.tabKey) return;
    this.tabKey = key;
    this.tabs.replaceChildren(
      glyphEl(p, "LB"),
      ...SECTIONS.map((sec, i) => {
        const t = h(
          "div",
          `tab${sec === this.section ? " sel" : ""}`,
          h("i", "", String(i + 1).padStart(2, "0")),
          h("b", "", sec),
        );
        t.addEventListener("click", () => {
          this.section = sec;
          this.menu.cur.settle();
          this.describe();
          this.menu.render();
        });
        return t;
      }),
      glyphEl(nx, "RB"),
    );
  }

  private drawBinds(): void {
    const fe = this.fe;
    const d = this.device();
    const s = fe.input.session;
    const key = `${d?.handle}|${s?.step}|${s?.status}|${JSON.stringify(d ? fe.input.bindingsOf(d) : null)}`;
    if (key === this.bindKey) return;
    this.bindKey = key;
    this.binds.replaceChildren();
    if (!d) {
      this.binds.append(h("div", "b", h("span", "", "Connect a pad or press a key")));
      return;
    }
    this.binds.append(h("div", "b lay", h("span", "", "Layout"), h("b", "", FAMILY_NAME[d.family] ?? d.family)));
    for (const [a, label] of driveOf(d.family)) {
      const waiting = s?.active && s.device === d.handle && s.action === a;
      const g = fe.input.glyph(a, { device: d.handle, mode: "physical" });
      this.binds.append(
        h("div", `b${waiting ? " wait" : ""}`, h("span", "", label), waiting ? h("b", "", "PRESS…") : glyphEl(g)),
      );
    }
  }

  private leaveTo(): void {
    this.testing = false;
    this.fe.input.cancelRemap();
    uiSound("back");
    this.fe.go("main");
  }

  enter(): void {
    const fe = this.fe;
    fe.resumeAttract();
    fe.backdrop("live", 1);
    fe.setAccent(SIGNAL);
    fe.segment("SEG 05", "SET-UP DESK");
    fe.ticker.show(true);
    fe.ticker.set("SET-UP", ["Everything here is saved at once", ...sponsorItemsShort()]);
    this.menu.render();
    this.describe();
  }

  leave(): void {
    this.testing = false;
    this.fe.input.cancelRemap();
  }

  /** What the buttons do on the highlighted row (nothing but the pressed button counts during a remap). */
  private drawHints(): void {
    const fe = this.fe;
    if (fe.input.session) return this.hints.set(fe, [], "Press the button for each action · hold one to skip");
    if (this.testing) return this.hints.set(fe, [], `Hold ${fe.btn("back")} for a second, or press Esc, to stop`);
    const it = this.menu.cur.item;
    const row: Hint[] = it.toggle
      ? [[["x", "ok"], it.toggle() ? "off" : "on"]]
      : it.activate
        ? [
            [
              "ok",
              it.label === "Remap"
                ? "start the remap"
                : it.label === "Reset to defaults"
                  ? "reset"
                  : it.label === PAIR_WAKE || it.label === PAIR_FIND
                    ? "open the browser's list"
                    : "start the test",
            ],
          ]
        : it.label === "Device" && fe.input.deviceList().length < 2
          ? []
          : [["x", "change"]];
    this.hints.set(fe, [...row, [["prev", "next"], "section"], ["back", "back"]]);
  }

  update(dt: number, n: Nav): void {
    this.drawTabs();
    this.drawHints();
    if (this.section === "CONTROLS") {
      this.drawBinds();
      this.menu.render();
      if (!ui.phone) this.live.draw(this.fe);
      const s = this.help()[1];
      if (this.noteS.textContent !== s) this.noteS.textContent = s;
    }
    if (this.fe.input.session) return;
    if (this.testing) {
      const held = this.fe.input.deviceList().filter((d) => d.state.held.back);
      this.backHeld = held.length ? this.backHeld + dt : 0;
      if (this.backHeld > 1 || held.some((d) => d.kind === "keyboard")) {
        uiSound("back");
        this.test(false);
      }
      return;
    }
    if (n.back) return this.leaveTo();
    if (n.pressed.prev || n.pressed.next) {
      this.flip(n.pressed.next ? 1 : -1);
      uiSound("change");
      this.menu.render();
    }
    this.menu.input(n);
  }
}

function sponsorItemsShort() {
  return [{ brand: "omnitek" }, "Omnitek: drive smarter", { brand: "voltex" }, "Voltex: charge ahead"];
}
