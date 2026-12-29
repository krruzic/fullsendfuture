// The cold open (title: the live attract battle behind the logo, LIVE bug, "on screen now", press start; every
// device that presses joins a seat), tonight's rundown (the main menu over the same live battle) and the end credits
// (a slow roll, any button goes back).
import type { FrontEnd } from "../frontend.ts";
import { carDef } from "../../sim/cars.ts";
import { ARENA_INFO } from "../setup.ts";
import { SIGNAL, drawSlots, joinSlots, sponsorItems } from "../broadcast.ts";
import { glyphEl, h, ui } from "../dom.ts";
import { ListMenu } from "../list.ts";
import type { Nav, Screen } from "../screen.ts";
import { uiSound } from "../sfx.ts";

const logo = (cls: string) => h("img", { class: `logo ${cls}`, src: "ui2/logo.svg", alt: "Full Send Future" });

const names = (fe: FrontEnd) => [0, 1, 2, 3].map((i) => fe.deviceName(i));

/** "On screen now": the car the attract camera follows. */
function onScreen(fe: FrontEnd, t: HTMLElement, s: HTMLElement): void {
  const w = fe.game.world;
  const i = fe.attractCam.watch;
  const car = w?.cars[i];
  const def = car ? carDef(car.model) : undefined;
  const tt = def ? `CAR ${i + 1} · ${def.name}` : "";
  if (t.textContent !== tt) t.textContent = tt;
  const st = def && car ? `${def.kind} · ${car.kills} kill${car.kills === 1 ? "" : "s"}` : "";
  if (s.textContent !== st) s.textContent = st;
}

/** "press A on any pad to join", with the button the device in hand prints. */
function joinHint(fe: FrontEnd, el: HTMLElement): void {
  const t = fe.touchLive ? "On the grid · tap to join" : `On the grid · press ${fe.btn("ok")} to join`;
  if (el.textContent !== t) el.textContent = t;
}

export class TitleScreen implements Screen {
  readonly el = h("div", "title");
  private joinK = h("div", "k");
  private slots = joinSlots();
  private seated = 0;
  private shown = 0;
  private want = false;
  private nowT = h("div", "t");
  private nowS = h("div", "s");
  private glyph = h("span");
  private glyphKey = "";
  private pressT = h("b", "", "Press start");
  private pressHint = h("div", "presshint", "1–4 drivers · pads or keyboard");

  constructor(private fe: FrontEnd) {
    // (a tap anywhere starts, like any button)
    this.el.addEventListener("click", () => fe.tap({ confirm: true }));
    this.el.append(
      h("div", "veil"),
      logo("big"),
      h("div", "strap", h("i"), h("span", "", "The 2049 car-combat season · wings on")),
      h("div", "press", h("div", "bar"), h("div", "slab", this.pressT, this.glyph)),
      this.pressHint,
      h("div", "now", h("div", "k", "On screen now"), this.nowT, this.nowS),
      h("div", "grid", this.joinK, this.slots),
    );
  }

  enter(): void {
    const fe = this.fe;
    fe.resumeAttract();
    fe.backdrop("live", 0);
    fe.setAccent(SIGNAL);
    fe.segment("SEG 01", "OPENING TITLES");
    fe.live.el.style.display = "";
    fe.ticker.show(true);
    fe.ticker.set("PADDOCK", [
      { brand: "hypergrip" },
      "Wings are legal in battle this season",
      { brand: "zapra" },
      "Sonic blasters flip cars through walls",
      { brand: "pitstop49" },
      "Nine arenas, nine weapons, one repair: usually out of reach",
      ...sponsorItems(1, 2),
    ]);
    fe.input.joining = true;
    this.seated = fe.input.players.filter((p) => p.connected).length;
    this.shown = 0;
    this.want = false;
  }

  leave(): void {
    this.fe.live.el.style.display = "none";
  }

  update(dt: number, n: Nav): void {
    const fe = this.fe;
    this.shown += dt;
    drawSlots(this.slots, names(fe), fe.btn("ok"));
    joinHint(fe, this.joinK);
    onScreen(fe, this.nowT, this.nowS);
    fe.live.update(`${ARENA_INFO[fe.attractOn]?.name ?? ""} · ATTRACT`);
    const g = fe.glyph("ok");
    const gk = `${g?.label}${g?.color}`;
    if (gk !== this.glyphKey) {
      this.glyphKey = gk;
      const touch = fe.touchLive;
      this.glyph.replaceChildren(...(touch ? [] : [glyphEl(g)]));
      this.pressT.textContent = touch ? "Tap to start" : "Press start";
      this.pressHint.textContent = touch
        ? "Touch controls · online with a room code"
        : "1–4 drivers · pads or keyboard";
    }
    const seated = fe.input.players.filter((p) => p.connected).length;
    if (seated > this.seated) uiSound("join");
    // (a press in the first moments still counts once the screen has settled: an eager tap isn't lost)
    this.want ||= n.confirm || seated > this.seated || !!n.pressed.pause;
    if (this.shown > 0.4 && this.want) {
      fe.go("main");
      return;
    }
    this.seated = seated;
  }
}

export class MainScreen implements Screen {
  readonly el = h("div", "main-menu");
  private joinK = h("div", "k");
  private hdHint = h("span");
  private menu: ListMenu;
  private slots = joinSlots();
  private idleT = 0;
  private nowT = h("div", "t");
  private nowS = h("div", "s");

  constructor(private fe: FrontEnd) {
    const items = [
      { label: "Battle", note: () => "1–4 drivers · 9 arenas", activate: () => fe.go("setup") },
      { label: "Online", note: () => "Host or join a room · 4 cars", activate: () => fe.go("online") },
      { label: "Records", note: () => "Tags · stats · rivals", activate: () => fe.go("records") },
      { label: "Options", note: () => "Video · audio · controls", activate: () => fe.go("options") },
      { label: "Credits", note: () => "Who made the show", activate: () => fe.go("credits") },
      { label: "Quit", note: () => "Off air", activate: () => window.close(), hidden: () => !fe.canQuit },
    ];
    this.menu = new ListMenu(items, "rundown", { numbered: true });
    this.el.append(
      h("div", "veil"),
      logo("small"),
      h("div", "rd", h("div", "hd", h("span", "", "Tonight's rundown"), this.hdHint), this.menu.el),
      h("div", "now", h("div", "k", "On screen now"), this.nowT, this.nowS),
      h("div", "grid", this.joinK, this.slots),
    );
  }

  enter(): void {
    const fe = this.fe;
    fe.resumeAttract();
    fe.backdrop("live", 0);
    fe.setAccent(SIGNAL);
    fe.segment("SEG 01", "TONIGHT'S RUNDOWN");
    fe.ticker.show(true);
    fe.input.joining = true;
    this.idleT = 0;
    this.menu.render();
  }

  update(dt: number, n: Nav): void {
    const fe = this.fe;
    drawSlots(this.slots, names(fe), fe.btn("ok"));
    joinHint(fe, this.joinK);
    const hh = fe.touchLive
      ? "Tap to select"
      : `${fe.btn("ok")} select · ${fe.btn("back")} back${fe.pairable ? " · P pair a pad" : ""}`;
    if (this.hdHint.textContent !== hh) this.hdHint.textContent = hh;
    onScreen(fe, this.nowT, this.nowS);
    this.idleT += dt;
    if (n.dx || n.dy || n.confirm || n.back) this.idleT = 0;
    if (this.idleT > 75) return fe.go("title");
    if (n.back) {
      uiSound("back");
      return fe.go("title");
    }
    this.menu.input({ dx: 0, dy: n.dy, confirm: n.confirm });
  }
}

const CREDITS: [string, string[]][] = [
  ["A game in the spirit of", ["San Francisco Rush 2049 (Atari Games, 1999)", "Battle mode, with wings"]],
  ["Made with", ["three.js, TypeScript, Vite", "Kindling: input, audio, sim tools"]],
  ["Cars", ["Greybox to Tripo meshes in Blender", "Paint zones, liveries and rims in code"]],
  ["Arenas", ["Nine battle arenas from a modular kit", "Painted textures, light baked in Cycles"]],
  ["Map", ["Streets © OpenStreetMap contributors (ODbL)", "Contours: OGL – Canada, U.S. Geological Survey"]],
  ["Sound", ["Effects: ElevenLabs sound effects", "Music: Stable Audio 3 (Stability AI)", "Engines synthesised"]],
  [
    "Type",
    [
      "Big Shoulders Display · Patric King, Chicago Design (OFL)",
      "Archivo · Omnibus-Type (OFL)",
      "JetBrains Mono · JetBrains (OFL)",
      "Saira · Barlow · Fredoka (OFL)",
    ],
  ],
  ["Sponsors", ["Every brand on the network is made up", "Any resemblance is a coincidence"]],
  ["Thanks", ["Everyone who kept Rush 2049 alive", "And you, for watching"]],
];

export class CreditsScreen implements Screen {
  readonly el = h("div", "credits");
  private inner = h("div", "inner");
  private hint = h("div", "hint");
  private y = 0;

  constructor(private fe: FrontEnd) {
    this.inner.append(h("div", "top", h("div", "k", "End credits"), h("div", "t", "Full Send Future")));
    for (const [head, lines] of CREDITS)
      this.inner.append(h("div", "blk", h("div", "k", head), ...lines.map((l) => h("div", "l", l))));
    this.inner.append(h("div", "fine", "Working title. Not affiliated with Atari, Midway or Warner Bros."));
    this.el.append(h("div", "roll", this.inner), this.hint);
    this.el.addEventListener("click", () => fe.tap({ back: true }));
  }

  enter(): void {
    const fe = this.fe;
    fe.resumeAttract();
    fe.backdrop("live", 1);
    fe.setAccent(SIGNAL);
    fe.segment("SEG 99", "END CREDITS");
    fe.ticker.show(true);
    this.y = ui.phone ? -this.el.clientHeight * 0.7 : -700;
  }

  update(dt: number, n: Nav): void {
    this.y += dt * (n.dy > 0 ? 260 : 46);
    if (this.y > this.inner.offsetHeight) this.y = ui.phone ? -this.el.clientHeight * 0.7 : -700;
    const t = this.fe.touchLive
      ? "Tap · back to the rundown"
      : `${this.fe.btn("ok")} or ${this.fe.btn("back")} · back to the rundown`;
    if (this.hint.textContent !== t) this.hint.textContent = t;
    this.inner.style.transform = `translateY(${-Math.round(this.y)}px)`;
    if (n.back || n.confirm) {
      uiSound("back");
      this.fe.go("main");
    }
  }
}
