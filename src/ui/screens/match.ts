// Into and out of the battle: "coming up" (the loading card in the arena's colour: its huge number and name, the
// drivers, a tip, while the arena builds, its textures arrive and the CPU drivers' nav grid is made), the match
// itself (the menus step aside; shots, hits, kills by weapon, crashes and wing time are counted for the results),
// the pause (TIME OUT: src/ui/screens/pause.ts, re-exported here) and full time (the winner on a field of their colour with the car live on its stage, the table,
// the night's numbers, then rematch, change cars, change arena or the rundown).
// The full-time table is also the kill sheet: a driver's row reads across who they destroyed (a column per driver in
// their colour; the favourite victim solid, the diagonal their own wrecks), then their nemesis (who destroyed them
// most), kills, deaths, hit % and points. THE ARENA is the last "killer", so a column adds up to that driver's deaths
// (src/app/killLog.ts). With teams a strip with the team's totals heads its drivers.
import type { FrontEnd } from "../frontend.ts";
import type { KillLog } from "../../app/killLog.ts";
import type { GameEvent, World } from "../../sim/world.ts";
import { carDef } from "../../sim/cars.ts";
import { GUN_LADDER } from "../../sim/mutators.ts";
import { navFor } from "../../sim/nav.ts";
import { PCOL, planEl, sponsorItems, weaponImg } from "../broadcast.ts";
import { fitName, fitText, glyphEl, h, onColor, ui } from "../dom.ts";
import { hasGlyph } from "../../app/weaponGlyphs.ts";
import { shapeEl } from "./pause.ts";
import { ListMenu } from "../list.ts";
import type { Nav, Screen } from "../screen.ts";
import {
  ARENA_IDS,
  ARENA_INFO,
  BOT_SKILL,
  RANDOM,
  TEAMS,
  WEAPON_NAMES,
  goalText,
  botSetup,
  matchParams,
  watchParams,
  type PlayerSetup,
  teamPaint,
} from "../setup.ts";
import { setWorldLevel, uiSound } from "../sfx.ts";
import { HoldBack, HoldHint } from "../holdBack.ts";
import { MPH, THING_NAMES } from "../names.ts";
import { pickTip } from "../tips.ts";
import { parseRules } from "../../sim/rules.ts";
import { settled } from "../../view/limit.ts";
import { clockOf, matchHour, partOf, PLANS, type DayRule } from "../../view/day/plan.ts";
import { ruleList } from "../ruleList.ts";
import { standings, wonWith, type Line } from "../standings.ts";
import { LEARNED, LoadBar, LONGEST_FILES, readLearned } from "../loadBar.ts";
import { listen, step } from "../../view/loadSteps.ts";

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
    fe.game.hud.names = fe.tags.names(fe.game.humans, fe.game.world.cars.length);
    // (nobody has a seat in a battle to watch: whoever presses a button gets one: update())
    fe.input.joining = fe.game.humans === 0;
    this.seated = this.joined();
    setWorldLevel(1);
    fe.scenes.begin();
  }

  leave(): void {
    this.fe.scenes.stop();
  }

  /** (the battle's first frame fills the loading card's bar) */
  rendered(): void {
    (this.fe.screens.loading as LoadingScreen).loaded(true);
  }

  private seated: number[] = [];
  private joined(): number[] {
    return this.fe.input.players.flatMap((p, i) => (p.connected ? [i] : []));
  }

  /** A battle to watch: the press that takes a seat opens the pause menu, there is nothing else to press it for. */
  update(_dt: number, nav: Nav): void {
    const busy = this.fe.scenes.update(nav);
    if (this.fe.game.humans) return;
    const now = this.joined();
    const fresh = now.find((i) => !this.seated.includes(i));
    this.seated = now;
    if (fresh !== undefined && !busy && !this.fe.game.world.over) this.fe.openPause(fresh);
  }
}

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** Seconds on the card before it gives up (every step behind it has a shorter limit of its own). */
const GIVE_UP = 75;

export class LoadingScreen implements Screen {
  readonly el = h("div", "loading");
  private num = h("div", "num");
  private name = h("div", "name");
  private sub = h("div", "sub");
  /** The hour the battle opens at. */
  private when = h("div", "when");
  private drivers = h("div", "drivers");
  private tip = h("div", "tip");
  private arms = h("div", "arms");
  private muts = h("div", "muts");
  private plan = h("div", "lplan");
  private fill = h("i");
  private bar: LoadBar | null = null;
  private glide: Animation | null = null;
  private glided = 0;
  private files: PerformanceObserver | null = null;
  private t = 0;
  private ready = false;
  private started = false;
  /** The battle can't start: the card says so and any button leaves. */
  private failed = false;
  private failEl = h("div", "lfail");
  private hold = new HoldBack();
  private holdHint = new HoldHint("lback");
  private players: PlayerSetup[] = [];
  private seed = 1;
  /** Four CPU cars, a view each. */
  private watch = false;

  constructor(private fe: FrontEnd) {
    this.el.append(
      h("div", "k", "Coming up · live from Calgary"),
      this.num,
      h("div", "words", this.name, this.sub, this.when, this.muts),
      this.drivers,
      this.arms,
      this.plan,
      h("div", "foot", h("div", "bar", this.fill), this.tip),
      this.failEl,
      this.holdHint.el,
    );
    this.failEl.addEventListener("click", () => fe.tap({ confirm: true }));
  }

  /** arg: the players' setups in seat order (the car select's joined seats). */
  enter(arg?: unknown): void {
    const fe = this.fe;
    this.seed = Math.floor(Math.random() * 1e6);
    this.watch = fe.watching && !fe.online.active;
    if (this.watch) {
      this.seed = Number(fe.watchUrl?.get("seed") ?? this.seed) || 0;
      fe.tags.lineup = [];
      this.players = [0, 1, 2, 3].map((i) => botSetup(i, this.seed));
    } else this.players = (arg as PlayerSetup[] | undefined) ?? (fe.screens.match as MatchScreen).players;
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
    fe.playing = fe.online.active ? (fe.online.matchParams()?.get("arena") ?? "") : fe.nextArena();
    this.hour();
    const acc = fe.arenaAccent(fe.playing);
    fe.setAccent(acc);
    this.el.style.setProperty("--acc", acc);
    fe.segment("SEG 04", "COMING UP");
    fe.ticker.show(false);
    const info = ARENA_INFO[fe.playing];
    this.num.textContent = String(info.n).padStart(2, "0");
    this.name.textContent = info.name;
    fitText(this.name, 230);
    this.sub.textContent = `Arena ${info.n} of ${ARENA_IDS.length}${r.arena === RANDOM ? " · random pick" : ""} · ${r.mutators.mode === "gungame" ? "first through the ladder" : goalText(r)}${r.teams ? " · teams" : ""}${r.neg && r.mutators.mode !== "gungame" ? " · negative points" : ""}`;
    this.drivers.replaceChildren(
      ...this.players.map((p, i) =>
        h(
          "div",
          { class: "d", style: `--c:${r.teams ? TEAMS[p.team].css : PCOL[i]}` },
          h("b", "", this.watch ? `CPU ${i + 1}` : (fe.tags.name(i) ?? `P${i + 1}`)),
          h("span", "", carDef(p.car)?.name ?? p.car),
        ),
      ),
      ...Array.from({ length: Math.min(r.bots, 4 - this.players.length) }, (_, k) =>
        h(
          "div",
          { class: "d cpu", style: "--c:#8a8f9c" },
          h("b", "", `CPU ${k + 1}`),
          h("span", "", `${BOT_SKILL[r.botSkill]?.name ?? "NORMAL"} skill`),
        ),
      ),
    );
    const gun = r.mutators.mode === "gungame";
    const arms = gun ? GUN_LADDER.filter((w) => w === "pea" || r.weapons.includes(w)) : r.weapons;
    this.arms.replaceChildren(
      h("i", "", gun ? "The ladder" : "In the arena"),
      ...(arms.length
        ? arms.map((w) => (w === "pea" ? h("b", "", "Pea") : weaponImg(w)))
        : [h("b", "", "Pea shooters only")]),
    );
    this.plan.replaceChildren(planEl(ARENA_IDS.indexOf(fe.playing), "var(--ink)"));
    for (const b of this.drivers.querySelectorAll<HTMLElement>(".d b, .d span")) fitText(b, b.matches("b") ? 52 : 30);
    const p = this.params();
    const rules = p ? parseRules(p).rules : null;
    // (every rule by name: a preset's name alone doesn't say what is on)
    this.muts.textContent = rules
      ? ruleList(rules)
          .map(([k, v]) => (v ? `${k} ${v}` : k))
          .join(" · ")
      : "";
    this.tip.textContent = rules ? pickTip(fe.playing, rules) : "";
    const says = p &&
      rules && {
        arena: fe.playing,
        hour: PLANS[fe.playing]
          ? partOf(matchHour(fe.playing, rules.daytime as DayRule, Number(p.get("seed")), 0))
          : undefined,
        mode: rules.mode,
        rules:
          rules.lava || rules.shrink || rules.bomb || rules.meteors !== "off" || rules.mineField || rules.roulette > 0,
        teams: rules.teams,
      };
    if (says) fe.game.announce("open", says, !fe.scenes.next(p, says));
    this.t = 0;
    this.watchLoad();
    this.ready = false;
    this.started = false;
    this.failed = false;
    this.failEl.classList.remove("on");
    this.hold.clear();
    this.holdHint.draw(fe, 0, this.outTo());
    this.visit++;
  }

  /** What the battle is made from: the room's, or our own. */
  private params(): URLSearchParams | null {
    const fe = this.fe;
    if (this.watch)
      return watchParams({ ...fe.save.rules, arena: fe.playing }, fe.save.cheats, this.seed, fe.watchUrl ?? undefined);
    return fe.online.active
      ? fe.online.matchParams()
      : matchParams(this.players, { ...fe.save.rules, arena: fe.playing }, fe.save.cheats, this.seed);
  }

  /** A small clock and a word for it: by the same numbers as the battle's own light (src/view/day). */
  private hour(): void {
    const p = this.params();
    this.when.replaceChildren();
    if (!p || !PLANS[this.fe.playing]) return;
    const at = matchHour(this.fe.playing, (p.get("daytime") ?? "cycle") as DayRule, Number(p.get("seed")), 0);
    const hand = (cls: string, turn: number) => h("i", { class: cls, style: `transform: rotate(${turn}turn)` });
    this.when.append(
      h("span", "dial", hand("hh", at / 12), hand("mm", at % 1)),
      h("b", "", partOf(at)),
      h("span", "", clockOf(at)),
    );
  }

  /** The bar goes by what the loading says of itself (src/ui/loadBar.ts). */
  private watchLoad(): void {
    // (bytes a ms: the best any big file so far has come at; else what the browser says, which is never more than 10 Mbit)
    let line = 0;
    for (const e of performance.getEntriesByType("resource") as PerformanceResourceTiming[])
      if (e.transferSize > 2e5) line = Math.max(line, e.transferSize / Math.max(1, e.responseEnd - e.responseStart));
    line ||= ((navigator as { connection?: { downlink?: number } }).connection?.downlink ?? 0) * 110;
    let kept: string | null = null;
    try {
      kept = localStorage.getItem(LEARNED);
    } catch {
      // private mode
    }
    const bar = (this.bar = new LoadBar(this.fe.playing, readLearned(kept), () => performance.now(), line));
    this.glideOn();
    listen({
      at: (s, tick, part) => {
        bar.at(s, tick, part);
        // (now: the next thing may hold the page up)
        if (performance.now() - this.glided > 60) this.glideOn();
      },
    });
    this.files?.disconnect();
    try {
      this.files = new PerformanceObserver((l) => {
        for (const e of l.getEntries() as PerformanceResourceTiming[]) bar.file(e.encodedBodySize, e.transferSize);
      });
      this.files.observe({ type: "resource" });
    } catch {
      // (a browser that does not tell: by time alone)
    }
  }

  /** Hands the browser the way ahead: it moves the bar by itself, however busy the page is. */
  private glideOn(): void {
    const way = this.bar!.ahead(),
      all = way[way.length - 1].t || 1;
    this.glided = performance.now();
    const last = this.glide;
    this.glide = this.fill.animate(
      way.map((x) => ({ transform: `scaleX(${x.p.toFixed(4)})`, offset: x.t / all })),
      { duration: all, fill: "both" },
    );
    // (from now, not from whenever the page next gets a frame)
    this.glide.startTime = this.glided;
    last?.cancel();
  }

  /** The battle's first frame is drawn, or the card is left before it. */
  loaded(there: boolean): void {
    const bar = this.bar;
    if (!bar) return;
    listen(null);
    this.files?.disconnect();
    this.bar = this.files = null;
    if (!there) return;
    bar.done();
    this.bar = bar;
    this.glideOn();
    this.bar = null;
    try {
      localStorage.setItem(LEARNED, JSON.stringify(bar.lesson()));
    } catch {
      // private mode
    }
    (window as unknown as { loadLog?: unknown }).loadLog = bar.log;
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
    const params = this.params();
    // (the menus' stage held its own copies of the cars all through the battle)
    fe.cars3d.rest();
    step("shape");
    if (params) await g.prepare(params);
    if (!wanted()) return;
    const make = async () => (online ? (fe.online.buildMatch(), true) : g.configureInSteps(params!, wanted));
    const made = await make().catch((e: unknown) => {
      console.error("the battle's build failed, once more:", e);
      return wanted() && make();
    });
    if (!made || !wanted()) return;
    step("files");
    g.hud.accent = fe.arenaAccent(fe.playing);
    g.mode = "idle";
    // the CPU drivers' nav grid now, not on the battle's first frame
    if (g.bots) navFor(g.world.arena.world, g.world.spec.arena.size);
    const cars = g.world.cars.map((_, i) => setupOf(fe, i)).filter((c) => !!c);
    await Promise.all([
      settled(g.arenaLoaded, LONGEST_FILES, "the arena's last pieces").then(async () => {
        if (!wanted()) return;
        g.hud.names = fe.tags.names(g.humans, g.world.cars.length);
        await settled(g.tryOut(), 3000, "the try-out");
        step("stage");
      }),
      settled(fe.cars3d.warm(cars, fe.arenaAccent(fe.playing)), 3000, "the results' stage"),
    ]);
    if (!wanted()) return;
    step("start");
    this.ready = true;
  }

  private fail(why: unknown): void {
    console.error("the battle could not start:", why);
    const fe = this.fe;
    this.visit++;
    this.ready = false;
    this.loaded(false);
    this.failed = true;
    fe.game.mode = "idle";
    this.failEl.replaceChildren(
      h("b", "", "The battle could not start"),
      h("span", "", glyphEl(fe.glyph("ok")), this.wayOut()),
    );
    this.failEl.classList.add("on");
  }

  private outTo(): string {
    return this.fe.online.isGuest ? "Leave the room" : "Back";
  }

  /** B held: out of the loading, to where the battle was set up. */
  private backOut(): void {
    const fe = this.fe;
    uiSound("count");
    this.visit++;
    this.loaded(false);
    if (fe.online.isGuest) fe.online.leave("YOU LEFT THE ROOM");
    else if (this.watch) fe.go("setup", "rules");
    else fe.go("cars");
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
    if (n.back) this.hold.press(0);
    if (this.hold.frame(dt, () => fe.input.deviceList().some((d) => d.state.held.back)).done) return this.backOut();
    this.holdHint.draw(fe, this.hold.progress(), this.outTo());
    this.t += dt;
    if (this.bar && performance.now() - this.glided > 250) {
      this.bar.again();
      this.glideOn();
    }
    if (fe.game.renderer.lost) return this.fail("the WebGL context was lost");
    if (this.t > GIVE_UP) return this.fail(`nothing after ${GIVE_UP} s`);
    // build on the second frame, once the card is on screen
    if (!this.started && this.t > 0.05) {
      this.started = true;
      const visit = this.visit;
      this.build().catch((e: unknown) => visit === this.visit && fe.current === "loading" && this.fail(e));
    }
    if (!this.ready || this.t <= 1.6 || this.hold.active) return;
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

/** A car's setup (players' from the match, CPU cars' from the params the battle ran on). */
function setupOf(fe: FrontEnd, i: number): PlayerSetup | null {
  const w = fe.game.world;
  const m = fe.screens.match as MatchScreen;
  if (m.players[i]) return m.players[i];
  const p = new URLSearchParams(fe.game.params);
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
  /** A winning team's cars, the top scorer first, and their drivers' name chips over the picture (empty: a solo win). */
  private side: PlayerSetup[] = [];
  private names: HTMLElement[] = [];
  private nameBox = h("div", "wnames");
  private placed = "";
  private drawn = 0;
  private winColor = PCOL[0];
  private t = 0;
  private yaw = 0.5;

  constructor(private fe: FrontEnd) {
    const again = (to: "loading" | "cars" | "setup" | "main") => () => {
      fe.game.hud.canvas.style.visibility = "hidden";
      fe.scenes.rematch = to === "loading";
      if (to === "loading") fe.go("loading", (fe.screens.match as MatchScreen).players);
      else fe.go(to);
    };
    this.menu = new ListMenu(
      [
        // (a guest of an online room: the host picks what's next, so only leaving is offered)
        { label: "Rematch", activate: again("loading"), hidden: () => fe.online?.isGuest },
        { label: "Change cars", activate: again("cars"), hidden: () => fe.online?.isGuest },
        { label: "Change arena", activate: again("setup"), hidden: () => fe.online?.isGuest },
        {
          label: () => (fe.online?.isGuest ? "Leave the room" : fe.online?.active ? "Close the room" : "Main menu"),
          note: () => (fe.online?.isGuest ? "The host picks next" : ""),
          activate: again("main"),
        },
      ],
      "next",
    );
    this.hero.append(this.big, this.stage, this.nameBox, this.head, this.sum);
    this.el.append(
      this.hero,
      h("div", "right", h("div", "k", "Final standings"), h("div", "t", "Who got who"), this.table, this.tiles),
      this.menu.el,
    );
  }

  enter(): void {
    const fe = this.fe;
    const w = fe.game.world;
    const m = fe.screens.match as MatchScreen;
    const teams = w.T.rules.teams;
    const log = fe.kills.of(w) ? fe.kills : null;
    const cars: Line[] = w.cars.map((c, i) => ({
      car: i,
      team: c.team,
      score: w.mods.shown(c),
      kills: c.kills,
      // (the world counts on through the seconds after the win)
      deaths: log ? log.deaths(i) : c.deaths,
      acc: m.fired[i] ? m.hits[i] / m.fired[i] : 0,
    }));
    const win = w.over?.team ?? -1;
    const lines = (this.lines = standings(w, cars));
    const top = lines[0];
    const humans = fe.game.humans;
    const who = (car: number) =>
      car < humans ? (fe.tags.name(car) ?? `Player ${car + 1}`) : `CPU ${car - humans + 1}`;
    const col = (l: Line) => (teams ? TEAMS[l.team % 4].css : PCOL[l.car % 4]);
    this.winColor = teams && win >= 0 ? TEAMS[win].css : col(top);
    this.hero.style.setProperty("--w", this.winColor);
    const arena = ARENA_INFO[fe.playing]?.name ?? "";
    this.big.textContent = "1";
    this.head.replaceChildren(
      h("div", "k ml", `Full time · ${arena}`),
      h("div", "t ml", teams && win >= 0 ? `${TEAMS[win].name} team` : who(top.car), h("br"), "takes it"),
    );
    fitText(this.head.querySelector<HTMLElement>(".t")!, 166, 56);
    const team = teams && win >= 0 ? lines.filter((l) => l.team === win) : [];
    const total = (f: (l: Line) => number) => team.reduce((n, l) => n + f(l), 0);
    const [much, what] = wonWith(w);
    this.sum.replaceChildren(
      ...(team.length
        ? [
            h("span", "", what === "life left" ? `${much} ${much === 1 ? "life" : "lives"} left` : count(much, what)),
            h(
              "span",
              "",
              count(
                total((l) => l.kills),
                "kill",
              ),
            ),
            h(
              "span",
              "",
              count(
                total((l) => l.deaths),
                "death",
              ),
            ),
          ]
        : [
            h("span", "", this.carName(top.car)),
            ...(w.match.gun ? [h("span", "", `${w.match.gun.ladder.length} weapons`)] : []),
            h("span", "", count(top.kills, "kill")),
            h("span", "", count(top.deaths, "death")),
          ]),
    );
    this.side = team.flatMap((l) => {
      const p = setupOf(fe, l.car);
      return p ? [{ ...teamPaint({ ...p, team: l.team }, true), number: String(l.car + 1) }] : [];
    });
    this.names = team.map((l) => h("span", "", shapeEl(l.team, this.winColor), who(l.car)));
    this.nameBox.replaceChildren(...this.names);
    this.nameBox.style.visibility = "hidden";
    this.placed = "";
    this.drawn = -1;
    this.hero.classList.toggle("side", team.length > 0);
    this.drawTable(lines, log, win, who, col);
    const wk = Object.entries(m.weaponKills).sort((a, b) => b[1] - a[1])[0];
    const gl = m.glide.map((g, i) => [g, i] as const).sort((a, b) => b[0] - a[0])[0];
    // (whose an award is: their shape and name on their colour)
    const by = (car: number) => {
      const c = col(lines.find((l) => l.car === car)!);
      const on = onColor(c);
      return h("span", { class: "by", style: `background:${c};color:${on}` }, shapeEl(w.cars[car].team, on), who(car));
    };
    const tile = (k: string, v: string, s: string | Node, c: string, pic: Node | null = null) =>
      h(
        "div",
        { class: "tile", style: `--c:${c}` },
        pic,
        h("i", "", k),
        h("b", "", v),
        typeof s === "string" ? h("span", "", s) : s,
      );
    const beam = (kind: string) =>
      (w.T.weapons as unknown as Record<string, { color?: string }>)[kind]?.color ?? "var(--acc)";
    const flat = (kind: string) =>
      h("span", {
        class: "wgl",
        style: `background:${beam(kind)};-webkit-mask-image:url(icons/glyphs/${kind}.png);mask-image:url(icons/glyphs/${kind}.png)`,
      });
    const awardOf = (car: number) => col(lines.find((l) => l.car === car)!);
    this.tiles.replaceChildren(
      wk
        ? tile(
            "Weapon of the night",
            THING_NAMES[wk[0]] ?? wk[0].toUpperCase(),
            count(wk[1], "kill"),
            beam(wk[0]),
            hasGlyph(wk[0]) ? flat(wk[0]) : null,
          )
        : tile("Weapon of the night", "None", "Nobody scored", "var(--acc)"),
      m.bigCrash.car >= 0
        ? tile("Biggest hit", `${Math.round(m.bigCrash.speed * MPH)} MPH`, by(m.bigCrash.car), awardOf(m.bigCrash.car))
        : tile("Biggest hit", "—", "Nobody touched", "#8a8f9c"),
      gl && gl[0] > 0.5
        ? tile("Longest glide", `${gl[0].toFixed(1)} S`, by(gl[1]), awardOf(gl[1]))
        : tile("Wheels lost", String(m.wheels), "Tonight", "#8a8f9c"),
    );
    for (const b of this.tiles.querySelectorAll<HTMLElement>(".tile b")) if (!ui.phone) fitText(b, 68, 44);
    this.winSetup = setupOf(this.fe, top.car);
    fe.idle();
    fe.backdrop("studio");
    fe.setAccent(fe.arenaAccent(fe.playing));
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

  /** The standings, with who destroyed whom. */
  private drawTable(
    lines: Line[],
    log: KillLog | null,
    win: number,
    who: (car: number) => string,
    col: (l: Line) => string,
  ): void {
    const fe = this.fe;
    const w = fe.game.world;
    const teams = w.T.rules.teams;
    const n = lines.length;
    const short = (car: number) => fe.tags.label(car, fe.game.humans);
    const paint = (l: Line) => `--c:${col(l)};--ct:${onColor(col(l))}`;
    const got = (k: Line, v: Line) => log?.grid[k.car][v.car] ?? 0;
    // (a strip per team only when a team has more than one car)
    const strips = teams && new Set(lines.map((l) => l.team)).size < n;
    const cell = (k: Line, v: Line): HTMLElement => {
      const x = got(k, v);
      const own = k === v;
      const mate = !own && teams && k.team === v.team;
      const top = !own && x > 0 && lines.every((o) => o === k || got(k, o) <= x);
      const cls = `kc${x ? "" : " no"}${own ? " own" : ""}${mate ? " mate" : ""}${top ? " top" : ""}`;
      if (!x) return h("span", cls, own ? null : "·");
      return h(
        "span",
        { class: cls, style: paint(v) },
        h("em", "", String(x)),
        own || mate ? h("small", "", own ? "self" : "mate") : null,
      );
    };
    const nemesis = (l: Line): HTMLElement => {
      const m = log?.nemesis(l.car);
      const by = m && lines.find((o) => o.car === m.car);
      if (!by) return h("span", "nem", "—");
      return h("span", "nem", h("em", { style: paint(by) }, short(by.car)), h("small", "", `×${m.n}`));
    };
    const rows: Node[] = [];
    lines.forEach((l, k) => {
      if (strips && lines[k - 1]?.team !== l.team) {
        const side = lines.filter((o) => o.team === l.team);
        const sum = (f: (o: Line) => number) => String(side.reduce((s, o) => s + f(o), 0));
        rows.push(
          h(
            "div",
            { class: `tr strip${l.team === win ? " first" : ""}`, style: paint(l) },
            h("b", "", `${TEAMS[l.team].name} team`),
            h(
              "span",
              "num",
              sum((o) => o.kills),
            ),
            h(
              "span",
              "num",
              sum((o) => o.deaths),
            ),
            h("span"),
            h("span", "pts", String(w.teamScore(l.team))),
          ),
        );
      }
      const team = teams && !strips ? ` · ${TEAMS[l.team].name}` : "";
      rows.push(
        h(
          "div",
          { class: `tr${k === 0 ? " win" : ""}`, style: paint(l) },
          h("span", "pos", String(k + 1)),
          h("span", "who", h("b", "", who(l.car)), h("i", "", `${this.carName(l.car)}${team}`)),
          ...lines.map((v) => cell(l, v)),
          nemesis(l),
          h("span", "num", String(l.kills)),
          h("span", "num", String(l.deaths)),
          h("span", "num", String(Math.round(l.acc * 100))),
          h("span", "pts", String(l.score)),
        ),
      );
    });
    if (log?.arena.some((x) => x > 0))
      rows.push(
        h(
          "div",
          "tr arena",
          h("span"),
          h("span", "who", h("strong", "", "The arena"), h("i", "", [...log.causes].join(" · "))),
          ...lines.map((v) => {
            const x = log.arena[v.car];
            return x ? h("span", "kc", h("em", "", String(x))) : h("span", "kc no", "·");
          }),
          // (a TV has room for it at the end of the row, a phone under the name)
          h("span", "why", [...log.causes].join(" · ")),
        ),
      );
    this.table.className = `table n${n}${strips ? " strips" : ""}`;
    this.table.replaceChildren(
      h(
        "div",
        "tr hd",
        h("span"),
        h("span", "dest", "Destroyed ▸"),
        ...lines.map((v) => h("span", { class: "vic", style: paint(v) }, h("b", "", short(v.car)))),
        h("span", "nem", "Nemesis"),
        h("span", "num", "K"),
        h("span", "num", "D"),
        h("span", "num", "Hit %"),
        h("span", "num", w.match.gun ? "Rung" : "Pts"),
      ),
      ...rows,
    );
    for (const b of this.table.querySelectorAll<HTMLElement>(".vic b, .nem em, .who b, .who i"))
      fitName(b, ui.phone ? 0.6 : 0.92);
  }

  private carName(car: number): string {
    return carDef(this.fe.game.world.cars[car]?.model ?? "")?.name ?? "";
  }

  update(dt: number, n: Nav): void {
    this.t += dt;
    this.yaw += dt * 0.4;
    if (this.t > 0.8) {
      // B: the way out, the last row; again, it is taken
      const last = this.menu.cur.items.length - 1;
      const out = n.back && this.menu.index === last;
      if (n.back && !out) {
        uiSound("back");
        this.menu.index = last;
        this.menu.render();
      } else this.menu.input({ dx: 0, dy: n.dx || n.dy, confirm: n.confirm || out });
      if (this.fe.current !== "results") return;
    }
    if (this.side.length) return this.drawSide();
    this.fe.cars3d.draw(
      this.stage,
      "hero",
      this.winSetup,
      this.yaw,
      "#ffffff",
      this.fe.arenaAccent(this.fe.playing),
      0,
      "hero",
    );
  }

  /** The winning team on the floor, each driver's name at their car: behind the front one over the roof, else under it. */
  private drawSide(): void {
    // (up to three cars and their reflections, hardly moving: every 1/30 s is plenty)
    if (this.t - this.drawn < 0.032 && this.t >= this.drawn && this.drawn >= 0) return;
    const fe = this.fe;
    const at = fe.cars3d.drawTeam(this.stage, this.side, Math.sin(this.t * 0.5) * 0.1, fe.arenaAccent(fe.playing));
    if (!at) return;
    this.drawn = this.t;
    const W = this.stage.clientWidth,
      H = this.stage.clientHeight;
    const key = `${W}x${H}`;
    if (key === this.placed) return;
    this.placed = key;
    const gap = ui.phone ? 2 : 8;
    this.names.forEach((el, i) => {
      const a = at[i];
      if (!a) return;
      const w = el.offsetWidth,
        hh = el.offsetHeight;
      const x = Math.max(gap * 2, Math.min(W - w - gap * 2, a.x * W - w / 2));
      const y = i === 0 ? Math.min(H - hh - gap, a.bottom * H + gap) : Math.max(0, a.top * H - hh - gap);
      el.style.left = `${x}px`;
      el.style.top = `${y}px`;
    });
    this.nameBox.style.visibility = "";
  }
}
