// Into and out of the battle: "coming up" (the loading card in the arena's colour: its huge number and name, the
// drivers, a tip, while the arena builds, its textures arrive and the CPU drivers' nav grid is made), the match
// itself (the menus step aside; shots, hits, kills by weapon, crashes and wing time are counted for the results),
// the pause (TIME OUT: src/ui/screens/pause.ts, re-exported here) and full time (the winner on a field of their colour with the car live on its stage, the table,
// the night's numbers, then rematch, change cars, change arena or the rundown).
import type { FrontEnd } from "../frontend.ts";
import type { GameEvent, World } from "../../sim/world.ts";
import { carDef } from "../../sim/cars.ts";
import { navFor } from "../../sim/nav.ts";
import { PCOL, planEl, sponsorItems, weaponImg } from "../broadcast.ts";
import { fitText, glyphEl, h } from "../dom.ts";
import { ListMenu } from "../list.ts";
import type { Nav, Screen } from "../screen.ts";
import { ARENA_IDS, ARENA_INFO, TEAMS, WEAPON_NAMES, matchParams, type PlayerSetup } from "../setup.ts";
import { setWorldLevel, uiSound } from "../sfx.ts";
import { settled } from "../../view/limit.ts";
import { makeBook } from "./rulebook.ts";

const TIPS = [
  "Hold the wing button in the air: the stick pitches and rolls, a centred stick glides.",
  "Can't pick up while you hold a weapon: drop it first.",
  "Mines arm after a moment; your own car disarms them.",
  "The sonic blaster hits through walls and flips cars.",
  "Ram a car faster than it's going with the battering ram and it explodes.",
  "The repair is always somewhere hard to reach. Often only by air.",
  "Powerslide round tight corners; brake at a stop to reverse.",
  "With negative points on, wrecking yourself costs a point.",
];

/** The battle in progress (who's playing, for rematches) and its numbers for the results. */
export class MatchScreen implements Screen {
  readonly el = h("div", "match");
  players: PlayerSetup[] = [];
  fired = [0, 0, 0, 0];
  hits = [0, 0, 0, 0];
  /** Kills by weapon. */
  weaponKills: Record<string, number> = {};
  /** The hardest crash: closing speed (m/s) and the car that dealt it. */
  bigCrash = { speed: 0, car: -1 };
  /** The longest time with wings open, per car (s). */
  glide = [0, 0, 0, 0];
  wheels = 0;
  private wingsAt = [-1, -1, -1, -1];

  constructor(private fe: FrontEnd) {}

  reset(): void {
    this.fired = [0, 0, 0, 0];
    this.hits = [0, 0, 0, 0];
    this.weaponKills = {};
    this.bigCrash = { speed: 0, car: -1 };
    this.glide = [0, 0, 0, 0];
    this.wingsAt = [-1, -1, -1, -1];
    this.wheels = 0;
  }

  events(w: World, ev: readonly GameEvent[]): void {
    if (this.fe.current !== "match") return;
    for (const e of ev) {
      if (e.type === "fire" && e.car < 4) this.fired[e.car]++;
      if (e.type === "hit" && e.by >= 0 && e.by < 4 && e.by !== e.car && e.weapon !== "crash") this.hits[e.by]++;
      if (e.type === "kill" && e.killer >= 0 && e.killer !== e.victim)
        this.weaponKills[e.weapon] = (this.weaponKills[e.weapon] ?? 0) + 1;
      if (e.type === "crash" && e.speed > this.bigCrash.speed) this.bigCrash = { speed: e.speed, car: e.car };
      if (e.type === "wheelOff") this.wheels++;
      if (e.type === "wings" && e.car < 4) {
        if (e.open) this.wingsAt[e.car] = w.time;
        else if (this.wingsAt[e.car] >= 0) {
          this.glide[e.car] = Math.max(this.glide[e.car], w.time - this.wingsAt[e.car]);
          this.wingsAt[e.car] = -1;
        }
      }
    }
  }

  enter(): void {
    const fe = this.fe;
    fe.backdrop("none");
    fe.segment(null);
    fe.ticker.show(false);
    fe.game.hud.canvas.style.visibility = "visible";
    fe.game.hud.names = fe.tags.names(fe.game.players, fe.game.world.cars.length);
    fe.input.joining = false;
    setWorldLevel(1);
  }

  update(): void {}
}

/** Seconds on the card before it gives up (every step behind it has a shorter limit of its own). */
const GIVE_UP = 75;

export class LoadingScreen implements Screen {
  readonly el = h("div", "loading");
  private num = h("div", "num");
  private name = h("div", "name");
  private sub = h("div", "sub");
  private drivers = h("div", "drivers");
  private tip = h("div", "tip");
  private arms = h("div", "arms");
  private muts = h("div", "muts");
  private plan = h("div", "lplan");
  private t = 0;
  private ready = false;
  private started = false;
  /** The battle can't start: the card says so and any button leaves. */
  private failed = false;
  private failEl = h("div", "lfail");
  private players: PlayerSetup[] = [];
  private seed = 1;

  constructor(private fe: FrontEnd) {
    this.el.append(
      h("div", "k", "Coming up"),
      this.num,
      h("div", "words", this.name, this.sub, this.muts),
      this.drivers,
      this.arms,
      this.plan,
      h("div", "foot", h("div", "bar", h("i")), this.tip),
      this.failEl,
    );
    this.failEl.addEventListener("click", () => fe.tap({ confirm: true }));
  }

  /** arg: the players' setups in seat order (the car select's joined seats). */
  enter(arg?: unknown): void {
    const fe = this.fe;
    this.players = (arg as PlayerSetup[] | undefined) ?? (fe.screens.match as MatchScreen).players;
    // the seated devices move down to seats 0..n-1 so car i is seat i (online: the room maps seats to cars)
    let k = 0;
    for (let s = 0; s < 4 && !fe.online.active; s++)
      if (fe.input.players[s].connected) {
        if (s !== k) fe.input.move(s, k);
        k++;
      }
    fe.input.joining = false;
    fe.idle();
    fe.backdrop("studio");
    fe.game.hud.canvas.style.visibility = "hidden";
    const r = fe.save.rules;
    const acc = fe.arenaAccent();
    fe.setAccent(acc);
    this.el.style.setProperty("--acc", acc);
    fe.segment("SEG 04", "COMING UP");
    fe.ticker.show(false);
    const info = ARENA_INFO[r.arena];
    this.num.textContent = String(info.n).padStart(2, "0");
    this.name.textContent = info.name;
    fitText(this.name, 230);
    const book = makeBook(fe);
    const preset = book.current();
    const muts = book.summary();
    this.muts.textContent = [
      ...(preset && preset.id !== "standard" ? [preset.name] : []),
      ...(preset && preset.id !== "standard" ? [] : muts),
    ].join(" · ");
    this.sub.textContent = `Battle ${info.n} · first to ${r.kills}${r.teams ? " · teams" : ""}${r.neg ? " · negative points" : ""}`;
    this.drivers.replaceChildren(
      ...this.players.map((p, i) =>
        h(
          "div",
          { class: "d", style: `--c:${r.teams ? TEAMS[p.team].css : PCOL[i]}` },
          h("b", "", fe.tags.name(i) ?? `P${i + 1}`),
          h("span", "", carDef(p.car)?.name ?? p.car),
        ),
      ),
      ...Array.from({ length: Math.min(r.bots, 4 - this.players.length) }, (_, k) =>
        h("div", { class: "d cpu", style: "--c:#8a8f9c" }, h("b", "", `CPU ${k + 1}`), h("span", "", "Bot")),
      ),
    );
    this.arms.replaceChildren(
      h("i", "", "In the arena"),
      ...(r.weapons.length ? r.weapons.map((w) => weaponImg(w)) : [h("b", "", "Pea shooters only")]),
    );
    this.plan.replaceChildren(planEl(ARENA_IDS.indexOf(r.arena), "var(--ink)"));
    for (const b of this.drivers.querySelectorAll<HTMLElement>(".d b, .d span")) fitText(b, b.matches("b") ? 52 : 30);
    this.tip.textContent = TIPS[Math.floor(Math.random() * TIPS.length)];
    this.t = 0;
    this.ready = false;
    this.started = false;
    this.failed = false;
    this.failEl.classList.remove("on");
    this.visit++;
    this.seed = Math.floor(Math.random() * 1e6);
  }

  /** Which visit to the card a build belongs to. */
  private visit = 0;

  /** The battle, behind the card: the arena off the main thread, then the scene in slices. */
  private async build(): Promise<void> {
    const fe = this.fe,
      g = fe.game;
    const visit = this.visit;
    const wanted = () => visit === this.visit && fe.current === "loading";
    g.autopilot = null;
    g.camera = null;
    fe.attractOn = "";
    const m = fe.screens.match as MatchScreen;
    m.players = this.players;
    m.reset();
    g.mode = "idle";
    const online = fe.online.active;
    const params = online
      ? fe.online.matchParams()
      : matchParams(this.players, fe.save.rules, fe.save.cheats, this.seed);
    // (the menus' stage held its own copies of the cars all through the battle)
    fe.cars3d.rest();
    if (params) await g.prepare(params);
    if (!wanted()) return;
    const make = async () => (online ? (fe.online.buildMatch(), true) : g.configureInSteps(params!, wanted));
    const made = await make().catch((e: unknown) => {
      console.error("the battle's build failed, once more:", e);
      return wanted() && make();
    });
    if (!made || !wanted()) return;
    g.hud.accent = fe.arenaAccent();
    g.mode = "idle";
    // the CPU drivers' nav grid now, not on the battle's first frame
    if (g.bots) navFor(g.world.arena.world, g.world.spec.arena.size);
    await settled(g.arenaLoaded, 8000, "the arena's last pieces");
    if (wanted()) this.ready = true;
  }

  private fail(why: unknown): void {
    console.error("the battle could not start:", why);
    const fe = this.fe;
    this.visit++;
    this.ready = false;
    this.failed = true;
    fe.game.mode = "idle";
    this.failEl.replaceChildren(
      h("b", "", "The battle could not start"),
      h("span", "", glyphEl(fe.glyph("ok")), this.wayOut()),
    );
    this.failEl.classList.add("on");
  }

  private wayOut(): string {
    if (this.fe.game.renderer.lost) return "reload the game (the graphics driver was reset)";
    return this.fe.online.isGuest ? "leave the room" : "back to the car select";
  }

  update(dt: number, n: Nav): void {
    const fe = this.fe;
    if (this.failed) {
      if (!n.confirm && !n.back) return;
      if (fe.game.renderer.lost) location.reload();
      else if (fe.online.isGuest) fe.online.leave("THE BATTLE COULD NOT START HERE");
      else fe.go("cars");
      return;
    }
    this.t += dt;
    if (fe.game.renderer.lost) return this.fail("the WebGL context was lost");
    if (this.t > GIVE_UP) return this.fail(`nothing after ${GIVE_UP} s`);
    // build on the second frame, once the card is on screen
    if (!this.started && this.t > 0.05) {
      this.started = true;
      const visit = this.visit;
      this.build().catch((e: unknown) => visit === this.visit && fe.current === "loading" && this.fail(e));
    }
    if (!this.ready || this.t <= 1.6) return;
    try {
      if (!fe.online.mayStart()) return;
      this.ready = false;
      fe.game.mode = "match";
      fe.game.sound.ui?.("confirm");
      fe.wipe();
      fe.go("match", undefined, false);
    } catch (e) {
      if (fe.current !== "loading") throw e;
      this.fail(e);
    }
  }
}

export { PauseScreen } from "./pause.ts";

interface Line {
  car: number;
  team: number;
  score: number;
  kills: number;
  deaths: number;
  acc: number;
}

export class ResultsScreen implements Screen {
  readonly el = h("div", "results");
  private hero = h("div", "hero");
  private stage = h("canvas", "stage");
  private big = h("div", "bignum deco");
  private head = h("div", "headline");
  private sum = h("div", "sum");
  private table = h("div", "table");
  private tiles = h("div", "tiles");
  private menu: ListMenu;
  private lines: Line[] = [];
  private winSetup: PlayerSetup | null = null;
  private winColor = PCOL[0];
  private t = 0;
  private yaw = 0.5;

  constructor(private fe: FrontEnd) {
    const again = (to: "loading" | "cars" | "setup" | "main") => () => {
      fe.game.hud.canvas.style.visibility = "hidden";
      if (to === "loading") fe.go("loading", (fe.screens.match as MatchScreen).players);
      else fe.go(to);
    };
    this.menu = new ListMenu(
      [
        { label: "Rematch", note: () => "Up next", activate: again("loading") },
        { label: "Change cars", note: () => "Seg 03", activate: again("cars") },
        { label: "Change arena", note: () => "Seg 02", activate: again("setup") },
        { label: "Main menu", note: () => "Seg 01", activate: again("main") },
      ],
      "next",
    );
    this.hero.append(this.big, this.stage, this.head, this.sum);
    this.el.append(
      this.hero,
      h("div", "right", h("div", "k", "Final standings"), h("div", "t", "The table"), this.table, this.tiles),
      this.menu.el,
    );
  }

  enter(): void {
    const fe = this.fe;
    const w = fe.game.world;
    const m = fe.screens.match as MatchScreen;
    const teams = w.T.rules.teams;
    const lines: Line[] = w.cars.map((c, i) => ({
      car: i,
      team: c.team,
      score: c.score,
      kills: c.kills,
      deaths: c.deaths,
      acc: m.fired[i] ? m.hits[i] / m.fired[i] : 0,
    }));
    const win = w.over?.team ?? -1;
    const teamScore = (t: number) => (teams ? w.teamScore(t) : 0);
    lines.sort(
      (a, b) =>
        Number(b.team === win) - Number(a.team === win) ||
        teamScore(b.team) - teamScore(a.team) ||
        b.score - a.score ||
        b.kills - a.kills ||
        a.deaths - b.deaths,
    );
    this.lines = lines;
    const top = lines[0];
    const humans = fe.game.players;
    const who = (car: number) =>
      car < humans ? (fe.tags.name(car) ?? `Player ${car + 1}`) : `CPU ${car - humans + 1}`;
    const col = (l: Line) => (teams ? TEAMS[l.team % 4].css : PCOL[l.car % 4]);
    this.winColor = teams && win >= 0 ? TEAMS[win].css : col(top);
    this.hero.style.setProperty("--w", this.winColor);
    const arena = ARENA_INFO[fe.save.rules.arena]?.name ?? "";
    this.big.textContent = "1";
    this.head.replaceChildren(
      h("div", "k", `Full time · ${arena}`),
      h("div", "t ml", teams && win >= 0 ? `${TEAMS[win].name} team` : who(top.car), h("br"), "takes it"),
    );
    fitText(this.head.querySelector<HTMLElement>(".t")!, 166);
    this.sum.replaceChildren(
      h("span", "", this.carName(top.car)),
      h("span", "", `${top.kills} kills`),
      h("span", "", `${top.deaths} deaths`),
      h("span", "", `${Math.round(top.acc * 100)}% hit`),
    );
    this.table.replaceChildren(
      h(
        "div",
        "tr hd",
        h("span"),
        h("span", "", "Driver"),
        h("span", "", "K"),
        h("span", "", "D"),
        h("span", "", "Hit %"),
        h("span", "", "Pts"),
      ),
      ...lines.map((l, k) =>
        h(
          "div",
          { class: `tr${k === 0 ? " win" : ""}`, style: `--c:${col(l)}` },
          h("span", "pos", String(k + 1)),
          h(
            "span",
            "who",
            h("b", "", who(l.car)),
            h("i", "", `${this.carName(l.car)}${teams ? ` · team ${TEAMS[l.team].name}` : ""}`),
          ),
          h("span", "", String(l.kills)),
          h("span", "", String(l.deaths)),
          h("span", "", String(Math.round(l.acc * 100))),
          h("span", "pts", String(l.score)),
        ),
      ),
    );
    const wk = Object.entries(m.weaponKills).sort((a, b) => b[1] - a[1])[0];
    const gl = m.glide.map((g, i) => [g, i] as const).sort((a, b) => b[0] - a[0])[0];
    const tile = (k: string, v: string, s: string, c: string, img?: string) =>
      h(
        "div",
        { class: "tile", style: `--c:${c}` },
        img ? weaponImg(img) : null,
        h("i", "", k),
        h("b", "", v),
        h("span", "", s),
      );
    this.tiles.replaceChildren(
      wk
        ? tile(
            "Weapon of the night",
            WEAPON_NAMES[wk[0]] ?? wk[0].toUpperCase(),
            `${wk[1]} kills`,
            "var(--acc)",
            wk[0] in WEAPON_NAMES ? wk[0] : undefined,
          )
        : tile("Weapon of the night", "None", "Nobody scored", "var(--acc)"),
      m.bigCrash.car >= 0
        ? tile("Biggest hit", `${Math.round(m.bigCrash.speed)} M/S`, who(m.bigCrash.car), PCOL[m.bigCrash.car % 4])
        : tile("Biggest hit", "—", "Clean racing", "#8a8f9c"),
      gl && gl[0] > 0.5
        ? tile("Longest glide", `${gl[0].toFixed(1)} S`, who(gl[1]), PCOL[gl[1] % 4])
        : tile("Wheels lost", String(m.wheels), "Tonight", "#8a8f9c"),
    );
    this.winSetup = this.setupOf(top.car);
    fe.idle();
    fe.backdrop("studio");
    fe.setAccent(fe.arenaAccent());
    fe.segment("SEG 06", "FULL TIME");
    fe.ticker.show(true);
    fe.ticker.set("RESULT", [
      `FT ${arena}: ${lines.map((l) => `${who(l.car)} ${l.score}`).join(" · ")}`,
      ...(m.wheels ? [{ brand: "stopline" }, `Wheels lost tonight: ${m.wheels}`] : []),
      ...(fe.tags.saved.length
        ? [{ em: "Records" }, `Stats saved for ${fe.tags.saved.map((t) => fe.tags.book.name(t)).join(", ")}`]
        : []),
      ...sponsorItems(9, 2),
    ]);
    fe.input.joining = true;
    fe.game.hud.canvas.style.visibility = "hidden";
    this.menu.index = 0;
    this.menu.render();
    this.t = 0;
    uiSound("ready");
  }

  private carName(car: number): string {
    return carDef(this.fe.game.world.cars[car]?.model ?? "")?.name ?? "";
  }

  /** A car's setup (players' from the match, CPU cars' from the params the battle ran on). */
  private setupOf(i: number): PlayerSetup | null {
    const w = this.fe.game.world;
    const m = this.fe.screens.match as MatchScreen;
    if (m.players[i]) return m.players[i];
    const p = new URLSearchParams(this.fe.game.params);
    const field = (k: string) => p.get(k)?.split(",")[i];
    if (!w.cars[i]) return null;
    return {
      car: w.cars[i].model,
      parts: { engine: "stock", trans: "auto", tyres: "stock", frame: "stock" },
      zones: (field("paint")?.split("-") ?? ["red", "black", "gunmetal"]) as [string, string, string],
      livery: field("livery") === "none" ? null : (field("livery") ?? null),
      rim: field("rims") ?? "star-chrome",
      team: w.cars[i].team,
    };
  }

  update(dt: number, n: Nav): void {
    this.t += dt;
    this.yaw += dt * 0.4;
    if (this.t > 0.8) this.menu.input({ dx: 0, dy: n.dx || n.dy, confirm: n.confirm });
    this.fe.cars3d.draw(this.stage, "hero", this.winSetup, this.yaw, "#ffffff", this.fe.arenaAccent(), 0, "hero");
  }
}
