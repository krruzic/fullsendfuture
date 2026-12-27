// Options, as the network's set-up desk: three sections as big tabs (LB / RB, or left / right on the SECTION row),
// that section's rows as a match card, and a side panel with what the selection does. Video: quality presets
// (render scale for weaker PCs), fullscreen. Audio: master, effects, music. Controls: every connected device's
// bindings, a guided remap (press each action's button in turn, hold to skip) and reset. The cheats moved to the
// battle setup's rulebook (mutators). Everything saves at once. On a touchscreen a fourth section, TOUCH: layout, auto-gas,
// left-handed, button size and opacity (src/app/touchMap.ts).
import { FAMILY_NAME } from "@kindling/input";
import type { Action } from "../../app/controls.ts";
import type { FrontEnd } from "../frontend.ts";
import { glyphEl, h, ui } from "../dom.ts";
import { SIGNAL } from "../broadcast.ts";
import { ListMenu, type Item } from "../list.ts";
import type { Nav, Screen } from "../screen.ts";
import { aaName, aaStep, BRIGHTNESS, brightnessName, passesOf, QUALITY } from "../setup.ts";
import { LEVELS, type Level } from "../../view/gfx/settings.ts";
import { HintBar, type Hint } from "../hints.ts";
import { uiSound } from "../sfx.ts";
import { touchCapable } from "../../app/mobile.ts";

type Section = "VIDEO" | "AUDIO" | "CONTROLS" | "TOUCH";
const SECTIONS: Section[] = ["VIDEO", "AUDIO", "CONTROLS", ...(touchCapable() ? (["TOUCH"] as const) : [])];
const DRIVE: [Action, string][] = [
  ["gas", "GAS"],
  ["brake", "BRAKE / REVERSE"],
  ["fire", "FIRE"],
  ["wings", "WINGS"],
  ["slide", "POWERSLIDE"],
  ["look", "LOOK BACK"],
  ["drop", "DROP WEAPON"],
  ["shiftUp", "SHIFT UP (MANUAL)"],
  ["shiftDown", "SHIFT DOWN (MANUAL)"],
  ["pause", "PAUSE"],
];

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

  constructor(private fe: FrontEnd) {
    const S = () => fe.save.settings;
    const only = (s: Section) => () => this.section !== s;
    const save = () => {
      fe.applySettings();
      fe.persist();
    };
    const vol = (k: "master" | "sfx" | "music", label: string): Item => ({
      label,
      value: () => meter(S()[k]),
      change: (dx) => {
        const v = Math.round(Math.max(0, Math.min(10, S()[k] * 10 + dx))) / 10;
        if (v === S()[k]) return false;
        S()[k] = v;
        save();
      },
      hidden: only("AUDIO"),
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
        label: "Find GameCube / Switch 2 pads",
        activate: () => fe.game.controls.findHid(),
        // (WebHID pads: not on a phone)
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
          this.describe();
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
      h("div", "body", this.menu.el),
      h("div", "side", h("div", "k", "What this does"), this.noteT, this.noteS, this.binds),
      this.hints.el,
    );
    this.describe();
  }

  private device() {
    const list = this.fe.input.deviceList();
    return list[Math.min(this.devIndex, list.length - 1)];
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
      DRIVE.map(([a]) => a),
    );
    if (!s) this.fe.toast("CAN'T REMAP THAT DEVICE");
  }

  private describe(): void {
    const sec = this.section;
    const q = QUALITY.find((x) => x.id === this.fe.save.settings.quality)!;
    const [t, s] =
      sec === "VIDEO"
        ? [
            `${q.name}: ${q.note}`,
            "High draws every pixel of the screen, more in split screen, and fewer for a while when the frame rate would drop. Low and medium are for integrated graphics. Anti-aliasing smooths edges: fast costs almost nothing, full is the cleanest. Quality sets the rows under it to what suits it; each can be set by hand after. Brightness is the battle's own: raise it on a dim screen or in a bright room.",
          ]
        : sec === "AUDIO"
          ? ["Levels", "Effects covers the battle and the menus; music is the menu and battle music."]
          : sec === "TOUCH"
            ? [
                this.fe.save.settings.touchClassic ? "Classic: separate buttons" : "Stick: one thumb drives",
                this.fe.save.settings.touchClassic
                  ? "The left thumb only steers; GAS in the right corner with BRAKE, SLIDE and FIRE round it: slide your thumb from GAS onto FIRE or SLIDE and the gas stays down. Auto-gas holds the gas for you: BRAKE overrides it. Left-handed mirrors everything."
                  : "Put your left thumb down anywhere on the left: forward is gas, back is brake and reverse, sideways steers. FIRE is in the right corner; the button beside it slides on the ground and opens your wings in the air. Auto-gas drives by itself: pull back to brake. Left-handed mirrors everything.",
              ]
            : [
                "Pads and keys",
                "Remap: press each action's button in turn; hold a button to skip one. Manual gearboxes also shift with a flick of the right stick (GameCube: C-stick) up or down.",
              ];
    this.noteT.textContent = t;
    this.noteS.textContent = s;
    this.binds.style.display = sec === "CONTROLS" ? "" : "none";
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
    for (const [a, label] of DRIVE) {
      const waiting = s?.active && s.device === d.handle && s.action === a;
      const g = fe.input.glyph(a, { device: d.handle, mode: "physical" });
      this.binds.append(
        h("div", `b${waiting ? " wait" : ""}`, h("span", "", label), waiting ? h("b", "", "PRESS…") : glyphEl(g)),
      );
    }
  }

  private leaveTo(): void {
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
    this.fe.input.cancelRemap();
  }

  /** What the buttons do on the highlighted row (nothing but the pressed button counts during a remap). */
  private drawHints(): void {
    const fe = this.fe;
    if (fe.input.session) return this.hints.set(fe, [], "Press the button for each action · hold one to skip");
    const it = this.menu.cur.item;
    const row: Hint[] = it.toggle
      ? [[["x", "ok"], it.toggle() ? "off" : "on"]]
      : it.activate
        ? [
            [
              "ok",
              it.label === "Remap" ? "start the remap" : it.label === "Reset to defaults" ? "reset" : "look for pads",
            ],
          ]
        : it.label === "Device" && fe.input.deviceList().length < 2
          ? []
          : [["x", "change"]];
    this.hints.set(fe, [...row, [["prev", "next"], "section"], ["back", "back"]]);
  }

  update(_dt: number, n: Nav): void {
    this.drawTabs();
    this.drawHints();
    if (this.section === "CONTROLS") {
      this.drawBinds();
      this.menu.render();
    }
    if (this.fe.input.session) return;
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
