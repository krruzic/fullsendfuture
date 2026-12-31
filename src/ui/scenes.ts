// The broadcast round the battle, each scene one full-screen picture whatever the split: the opening (a flight over the
// arena with its name, the game and its rules, before the first tick), the instant replay of the deciding kill and the winner's moment. Any
// button skips one.
// Time. The replay and the winner live in the time the battle runs on after its win: 9 s after a kill (AFTER_KILL; online
// the host puts it in the battle's spec, so the results come on the same tick everywhere), else the old seven (AFTER_WIN).
// The World is stepped on under them as ever; offline a skip goes to the results early. The opening holds an offline battle before its first tick; online it is src/app/introGate.ts. A
// rematch has none, the arena just played a short one. Tools that drive the page (navigator.webdriver) get no scenes unless the address says
// `?scenes`; `?scenes=0` turns them off.
import * as THREE from "three";
import type { FrontEnd } from "./frontend.ts";
import type { Nav } from "./screen.ts";
import { AFTER_KILL, AFTER_WIN, type Scene } from "../app/game.ts";
import type { Action } from "../app/controls.ts";
import type { Stage } from "../app/announcer/announcer.ts";
import { carDef } from "../sim/cars.ts";
import { parseRules } from "../sim/rules.ts";
import { TUNING } from "../sim/tuning.ts";
import { ChaseCam } from "../view/camera.ts";
import { clockOf, matchHour, partOf, PLANS, type DayRule } from "../view/day/plan.ts";
import { Party } from "../view/fx/party.ts";
import {
  Aftermath,
  hero,
  heroReach,
  heroStart,
  opening,
  rateAt,
  replayCam,
  spanOf,
  TAILS,
  type Look,
  type ReplayCam,
  type Span,
} from "../view/sceneCams.ts";
import { dress, Tape, type Final } from "../view/tape.ts";
import { PCOL } from "./broadcast.ts";
import { fitText, glyphEl, h } from "./dom.ts";
import { THING_NAMES } from "./names.ts";
import { ARENA_IDS, ARENA_INFO, INTRO_MODES, matchParams, TEAMS } from "./setup.ts";
import { modeName, ruleList, ruleRows } from "./ruleList.ts";
import { uiSound } from "./sfx.ts";

/** Seconds after the win: the replay's wipe, its first picture (the battle's own slow blast, src/app/hitfx.ts, is over by
 * then); the winner's without a replay. */
const WIPE = 0.55,
  REPLAY = 0.9,
  HERO_ALONE = 1.7;
/** The winner's moment, where nobody waits for a tick (offline): after a replay, and without one. */
const HERO_SECS = 2.4,
  HERO_LONG = 2.8;
/** The transition slab covers the screen this long after it sets off. */
const COVER = 0.21;
/** He calls the winner this long after the win by himself (data/announcer-events.json `win`); with a replay, on its hit. */
const CALL = 1.5;
/** An opening this long (s) has the announcer's welcome in it. */
const WELCOME = 3;

const SKIP: Action[] = ["ok", "back", "pause", "fire", "drop", "wings", "slide", "stunt", "boost", "look"];
/** Right after the hit, thumbs are still on the triggers. */
const SKIP_EARLY: Action[] = ["ok", "back", "pause"];

type Phase = "off" | "intro" | "battle" | "replay" | "hero" | "done";

export class Scenes {
  /** The next battle is a rematch. */
  rematch = false;
  private readonly wanted: boolean;
  private phase: Phase = "off";
  private cam = new THREE.PerspectiveCamera(50, 16 / 9, TUNING.camera.near, 1400);
  private tape = new Tape();
  private tapped = false;
  /** The opening of the battle coming up, in ticks, and what the announcer says over it. */
  private ticks = 0;
  private welcome: Stage | null = null;
  /** The arena of the battle before this one. */
  private last = "";
  private world: unknown = null;
  /** After the win (s): when the winner's picture begins; Infinity: never. */
  private heroAt = Infinity;
  private planned = false;
  private wiped = false;
  private shot: ReplayCam | null = null;
  private span: Span | null = null;

  private el = h("div", "bc");
  private air = h("div", "bcair", h("b", "", "FSF"), h("i", "", "LIVE"));
  private tag = h("div", "bctag", h("b", "", "Replay"), h("i"));
  private slate = h("div", "bcslate");
  private low = h("div", "bclow");
  private card = h("div", "bccard");
  private skip = h("div", "bcskip");
  private sweep = h("div", "bcwipe", h("i"), h("b", "", "Replay"), h("i"));

  constructor(private fe: FrontEnd) {
    const q = new URLSearchParams(location.search).get("scenes");
    this.wanted = q === null ? !navigator.webdriver : q !== "0";
    this.el.append(this.air, this.tag, this.slate, this.card, this.low, this.skip, this.sweep);
    fe.stage.append(this.el);
    window.addEventListener("pointerdown", () => (this.tapped = true), { capture: true, passive: true });
  }

  // ── what is coming ──

  /** The time a battle won by a kill wants after it, in ticks (0: the usual). */
  get after(): number {
    return this.wanted ? AFTER_KILL * 60 : 0;
  }

  /** The opening for the next battle in this arena, in ticks (the host's or our own choice). */
  opening(arena: string): number {
    if (!this.wanted || this.rematch) return 0;
    const pick = this.fe.save.settings.intro;
    const id = pick === "on" && arena === this.last ? "short" : pick;
    const secs = INTRO_MODES.find((m) => m.id === id)!.secs;
    return Math.round((secs && Math.max(secs, this.reading())) * 60);
  }

  /** Seconds the match card needs to be read: the opening is never shorter. */
  private reading(): number {
    const n = ruleList(parseRules(matchParams([], this.fe.save.rules, this.fe.save.cheats)).rules).length;
    return n ? 2.4 + Math.min(n, 12) * 0.32 : 0;
  }

  /** The loading card is up for a battle on `p`. True: the announcer's welcome waits for its opening. */
  next(p: URLSearchParams | null, welcome: Stage): boolean {
    const online = this.fe.online.active;
    this.ticks = online ? Number(p?.get("intro")) || 0 : this.opening(this.fe.playing);
    if (!this.wanted && !online) this.ticks = 0;
    this.rematch = false;
    this.welcome = this.ticks >= WELCOME * 60 ? welcome : null;
    return !!this.welcome;
  }

  private get lite(): boolean {
    return ["mobile", "low"].includes(this.fe.save.settings.quality);
  }

  // ── the battle's life ──

  /** The battle comes on. */
  begin(): void {
    const g = this.fe.game;
    this.hide();
    this.world = g.world;
    this.tapped = false;
    this.planned = this.wiped = false;
    this.heroAt = Infinity;
    this.shot = this.span = null;
    if (!this.fe.online.active) g.after = this.after;
    this.last = this.fe.playing;
    this.phase = "battle";
    g.sound.finale = this.wanted;
    g.scene = null;
    g.tape = this.wanted ? this.tape.reset() : null;
    if (this.ticks > 0) this.intro(this.ticks / 60);
    this.ticks = 0;
  }

  /** The battle leaves the screen. */
  stop(): void {
    const g = this.fe.game;
    this.phase = "off";
    g.sound.finale = false;
    this.fe.online.skipping = false;
    g.scene = g.tape = null;
    if (g.announcer) g.announcer.later = null;
    this.hide();
  }

  /** Every frame of the battle's screen. True: a scene is on, and has the buttons. */
  update(nav: Nav): boolean {
    const fe = this.fe,
      g = fe.game;
    const tapped = this.tapped;
    this.tapped = false;
    if (this.phase === "off") return false;
    // (built again under it: a guest that came back)
    if (g.world !== this.world) this.begin();
    const press = (l: Action[], taps = true) => (taps && tapped) || l.some((a) => nav.pressed[a]);
    if (this.phase === "intro") {
      this.introFrame(press(SKIP));
      return true;
    }
    const tape = g.tape;
    if (!tape) return false;
    if (g.announcer)
      g.announcer.later ??= () => {
        const s = this.spanFor(tape);
        return s ? Math.max(0, REPLAY + s.hit - CALL) : 0;
      };
    if (tape.overAt === null) return false;
    const w = g.world;
    const t = g.won ? (w.tick - g.won.tick) * w.dt : 0;
    if (!this.planned) this.plan(tape);
    if (this.phase === "battle") {
      if (t > 0.6 && press(SKIP_EARLY, false) && this.heroAt < Infinity) this.toHero(t);
      else if (this.span) {
        if (!this.wiped && t >= WIPE) this.sweepOver();
        if (t >= REPLAY) this.replay(tape, tape.final!, this.span, t);
      } else this.heroDue(t);
    } else if (this.phase === "replay") {
      if (t > REPLAY + 0.4 && press(SKIP)) this.toHero(t);
      else this.heroDue(t);
    } else if (this.phase === "hero" && !g.net) {
      if ((t > this.heroAt + 0.4 && press(SKIP)) || t > this.heroAt + (this.span ? HERO_SECS : HERO_LONG)) {
        this.phase = "done";
        g.finish();
      }
    }
    return true;
  }

  /** Real seconds from the win to the results (GAME SPEED runs the usual ones too). */
  private room(): number {
    const g = this.fe.game,
      w = g.world;
    return g.won?.ticks ? g.won.ticks * w.dt : AFTER_WIN * (w.dt / w.simDt);
  }

  /** What the replay of the deciding kill shows, if there is one and time for it. */
  private spanFor(tape: Tape): Span | null {
    const g = this.fe.game,
      F = tape.final;
    if (!F || F.time - tape.from <= 0.8) return null;
    // (asked by the announcer in the very tick, before the battle has said how long it runs on)
    const room = g.won ? this.room() : g.after ? g.after * g.world.dt : this.room();
    for (const tail of TAILS) {
      const s = spanOf(tape, F, g.world.simDt, tail);
      if (REPLAY + s.secs + 1.6 <= room) return s;
    }
    return null;
  }

  private plan(tape: Tape): void {
    this.planned = true;
    const s = (this.span = this.spanFor(tape));
    if (s) {
      this.shot = replayCam(tape, tape.final!, this.fe.game.world.arena.world, s.from);
      this.heroAt = REPLAY + s.secs;
    } else if (this.room() > HERO_ALONE + 1.5) this.heroAt = HERO_ALONE;
    if (this.heroAt === Infinity) this.fe.game.sound.sting();
  }

  private heroDue(t: number): void {
    if (t >= this.heroAt - COVER && !this.heroWiped) {
      this.heroWiped = true;
      this.fe.wipe();
    }
    if (t >= this.heroAt) this.winner(t);
  }
  private heroWiped = false;

  private toHero(t: number): void {
    this.fe.wipe();
    this.fe.game.announcer?.callNow();
    this.winner(t);
  }

  // ── the opening ──

  private intro(secs: number): void {
    const fe = this.fe,
      g = fe.game,
      w = g.world;
    this.phase = "intro";
    this.introT = 0;
    this.introWiped = false;
    this.introSecs = secs;
    const arena = w.spec.arena.name;
    const moves = this.lite || secs < WELCOME ? 1 : 2;
    const scene: Scene = {
      hold: true,
      lead: -secs,
      recorded: false,
      step: (dt) => {
        this.introT += dt;
        if (fe.online.active) {
          // (the room's clock, smoothly)
          const G = fe.online.gate;
          this.introT += ((G.total - G.left) / 60 - this.introT) * Math.min(1, dt * 5);
        }
        this.introT = Math.min(secs, this.introT);
        scene.lead = this.introT - secs;
        return dt;
      },
      view: () => this.point(opening(arena, this.introT / secs, moves), 0),
    };
    g.scene = scene;
    g.hud.canvas.style.visibility = "hidden";
    if (this.welcome) g.announce("open", this.welcome);
    this.welcome = null;
    this.drawSlate();
    this.drawCard();
    this.show("intro", true);
  }
  private introT = 0;
  private introSecs = 0;
  private introWiped = false;

  private introFrame(press: boolean): void {
    const fe = this.fe;
    const online = fe.online.active;
    const G = fe.online.gate;
    if (press && !online) return this.introEnd(true);
    if (press) fe.online.skipping = true;
    const left = online ? G.left / 60 : this.introSecs - this.introT;
    if (left <= 0) return this.introEnd(!this.introWiped);
    if (left < COVER && !this.introWiped) {
      this.introWiped = true;
      fe.wipe();
    }
  }

  private introEnd(wipe: boolean): void {
    const fe = this.fe,
      g = fe.game;
    if (wipe) fe.wipe();
    fe.online.skipping = false;
    this.phase = "battle";
    g.scene = null;
    // (the press that skipped it is not one for the battle)
    g.controls.clearLatches();
    g.hud.canvas.style.visibility = "visible";
    this.hide();
  }

  /** The match card, top right over the arena's slate: the game, its target and every rule, one after the other. */
  private drawCard(): void {
    const w = this.fe.game.world,
      R = w.rules,
      kills = w.T.rules.killsToWin;
    const goal = w.match.gun
      ? `${w.match.gun.ladder.length} weapons, one kill each`
      : R.mode === "stock"
        ? `${R.lives} ${R.lives === 1 ? "life" : "lives"} each`
        : kills > 0
          ? `First to ${kills}`
          : "Play to the clock";
    const list = ruleList(R);
    // (all in by half time)
    const from = Math.min(0.9, this.introSecs * 0.25);
    const step = Math.min(0.2, (this.introSecs * 0.5 - from) / Math.max(1, list.length));
    this.card.classList.toggle("many", list.length > (this.fe.phone ? 5 : 8));
    this.card.replaceChildren(
      h("div", "hd", h("div", "md", modeName(R, w.T.rules.teams)), h("div", "gl", goal)),
      h(
        "div",
        "rs",
        ...ruleRows(list.length ? list : [["Standard rules", ""]], this.fe.phone ? 12 : 18, (i) => ({
          style: `animation-delay:${(from + i * step).toFixed(2)}s`,
        })),
      ),
    );
  }

  private drawSlate(): void {
    const fe = this.fe,
      w = fe.game.world;
    const id = fe.playing;
    const info = ARENA_INFO[id];
    if (!info) return this.slate.replaceChildren();
    const at = PLANS[id] ? matchHour(id, w.rules.daytime as DayRule, w.spec.seed, 0) : null;
    const name = h("div", "nm", info.name);
    this.slate.replaceChildren(
      h("div", "no", String(ARENA_IDS.indexOf(id) + 1).padStart(2, "0")),
      h(
        "div",
        "tx",
        h("div", "kk", "Live from Calgary"),
        name,
        h("div", "ln", at === null ? null : h("b", "", `${partOf(at)} ${clockOf(at)}`)),
      ),
    );
    this.el.style.setProperty("--w", fe.arenaAccent(id));
  }

  // ── the replay ──

  private replay(tape: Tape, F: Final, span: Span, t: number): void {
    const g = this.fe.game,
      W = g.world.arena.world;
    this.phase = "replay";
    this.heroAt = t + span.secs;
    let head = Math.max(tape.from, span.from),
      shown = head,
      hit = false;
    const end = span.to;
    const rate = this.tag.lastElementChild!;
    const chase = this.shot ? null : new ChaseCam(TUNING);
    const eye = F.killer >= 0 && F.killer !== F.victim ? F.killer : F.victim;
    let after: Aftermath | null = null;
    let dt = 0;
    g.scene = {
      hold: false,
      lead: 0,
      recorded: true,
      step: (real) => {
        const k = rateAt(F.time - head);
        const to = Math.min(end, tape.to, head + real * k);
        dt = to - head;
        head = to;
        const says = k > 0.8 ? "Full speed" : "Slo-mo";
        if (rate.textContent !== says) rate.textContent = says;
        if (!hit && head >= F.time) {
          hit = true;
          this.drawLow(F);
          this.el.classList.add("hit", "named");
        }
        return dt;
      },
      dress: (w) => {
        const f = tape.sample(head),
          v = f.cars[F.victim];
        let events = tape.events(shown, head).filter((e) => e.type !== "win" && e.type !== "rule");
        shown = head;
        // (a short RESPAWN DELAY: the wreck is what this is about, it stays one)
        if (hit && v.alive) {
          v.alive = false;
          events = events.filter((e) => !("car" in e && e.car === F.victim));
        }
        return { events, undo: dress(w, f) };
      },
      view: (poses) => {
        if (hit && !after) {
          // (from the picture on now, whichever camera it is)
          const c = chase?.cam;
          const d = c?.getWorldDirection(new THREE.Vector3()).multiplyScalar(12).add(c.position);
          const last = this.shot?.look(F.time) ?? { pos: { ...c!.position }, at: { ...d! }, fov: c!.fov };
          after = new Aftermath(W, last, g.carViews.views[F.victim].root.position, this.shot?.kind ?? null);
        }
        if (after) return this.point(after.look(g.carViews.views[F.victim].root.position, dt), eye);
        if (this.shot) return this.point(this.shot.look(head), eye);
        const w = g.world;
        chase!.cam.aspect = innerWidth / innerHeight;
        if (dt > 0) chase!.update(w.cars[eye], dt, false, W, w.time, poses[eye]);
        return { cam: chase!.cam, car: eye };
      },
    };
    g.cut(head);
    g.hud.canvas.style.visibility = "hidden";
    this.show("replay", true);
  }

  /** The slab with REPLAY on it. */
  private sweepOver(): void {
    this.wiped = true;
    this.el.classList.add("on");
    this.el.style.setProperty("--w", this.fe.arenaAccent(this.fe.playing));
    this.sweep.classList.remove("go");
    void this.sweep.offsetWidth;
    this.sweep.classList.add("go");
    uiSound("open");
  }

  // ── the winner ──

  private winner(t: number): void {
    const fe = this.fe,
      g = fe.game,
      w = g.world;
    this.phase = "hero";
    this.heroAt = t;
    g.sound.sting();
    const car = this.champion();
    const teams = w.T.rules.teams;
    const far = teams ? 8.6 : 6.6,
      turn = teams ? 0.3 : 0.36;
    const party = new Party(g.fx.systems, w.spec.arena.name, this.colour(car), this.lite, () => {
      const a = g.sound.audio;
      if (a.ready) a.play("boom", 0.16, { rate: 1.5 + Math.random() * 0.3 });
    });
    const at = new THREE.Vector3(),
      was = new THREE.Vector3(1e9, 0, 0),
      away = new THREE.Vector3();
    let a = 0,
      r = 0,
      dt = 0;
    // (what was still in the air may get the winner too, before this or during it: then it is the car as it won, from
    // the tape)
    let whole: number | null = null;
    const scene: Scene = {
      hold: false,
      lead: 0,
      recorded: false,
      step: (real) => (dt = real),
      dress: (now) => {
        if (whole === null && !now.cars[car].alive && this.phase === "hero") {
          whole = this.tape.lastAlive(car);
          if (whole === null) return null;
          if (was.x < 1e8) fe.wipe();
          scene.recorded = true;
          g.cut();
        }
        return whole === null ? null : { events: [], undo: dress(now, this.tape.sample(whole)) };
      },
      view: (poses) => {
        const c = w.cars[car],
          W = w.arena.world;
        at.copy(c.alive ? poses[car].pos : g.carViews.views[car].root.position);
        a += turn * dt;
        if (at.distanceTo(was) > 8) {
          const q = c.body.q;
          const yaw = Math.atan2(2 * (q.x * q.z + q.w * q.y), 1 - 2 * (q.x * q.x + q.y * q.y));
          a = heroStart(W, at, yaw, far, turn * 2.2);
          r = heroReach(W, at, a, far);
        }
        was.copy(at);
        r = Math.min(heroReach(W, at, a, far), r + dt * 3);
        const view = this.point(hero(at, a, r), car);
        away.set(-Math.sin(a), 0, -Math.cos(a));
        const ground = W.raycast({ x: at.x, y: at.y + 0.5, z: at.z }, { x: 0, y: -1, z: 0 }, 30);
        party.update(dt, at, view.cam.position, away, ground?.point.y ?? at.y - 0.7);
        return view;
      },
    };
    g.scene = scene;
    g.cut();
    // the Stadium's stands
    const crowd = g.props?.userData.crowd as { cheerAll?(v: number): void } | undefined;
    crowd?.cheerAll?.(1.3);
    g.hud.canvas.style.visibility = "hidden";
    this.drawLow(null);
    this.show("hero", !g.net);
    this.el.classList.add("named");
  }

  /** The car the moment is about: who made the deciding kill if it won, else the side's best, one that still drives first. */
  private champion(): number {
    const w = this.fe.game.world,
      F = this.tape.final;
    const side = w.over?.team ?? -1;
    const ours = w.cars.filter((c) => c.team === side);
    if (!ours.length) return 0;
    const by = ours.find((c) => c.id === F?.killer && c.alive);
    if (by) return by.id;
    return [...ours].sort(
      (a, b) => Number(b.alive) - Number(a.alive) || w.mods.shown(b) - w.mods.shown(a) || b.kills - a.kills,
    )[0].id;
  }

  private colour(car: number): string {
    const w = this.fe.game.world;
    return w.T.rules.teams ? TEAMS[(w.over?.team ?? 0) % 4].css : PCOL[car % 4];
  }

  /** The lower-third: over the replay's last picture (how it was won), and under the winner. */
  private drawLow(F: Final | null): void {
    const fe = this.fe,
      w = fe.game.world;
    const teams = w.T.rules.teams;
    const car = this.champion();
    const label = (i: number) => fe.tags.label(i, fe.game.humans);
    const model = carDef(w.cars[car].model)?.name ?? "";
    const side = TEAMS[(w.over?.team ?? 0) % 4];
    const name = h("div", "nm", teams ? `${side.name} team` : label(car));
    const how = F && (THING_NAMES[F.weapon] ?? "");
    const score = teams ? w.teamScore(w.over?.team ?? 0) : w.mods.shown(w.cars[car]);
    const line = F
      ? [teams ? label(car) : model, how, F.victim !== car ? `on ${label(F.victim)}` : ""]
      : [
          teams
            ? w.cars
                .filter((c) => c.team === w.over?.team)
                .map((c) => label(c.id))
                .join(" + ")
            : model,
          w.match.gun ? `${w.match.gun.ladder.length} weapons` : `${score} pt${score === 1 ? "" : "s"}`,
        ];
    this.low.replaceChildren(
      h("div", "kk", F ? "Wins it" : "Winner"),
      name,
      h("div", "ln", ...line.filter(Boolean).map((x) => h("span", "", x))),
    );
    this.el.style.setProperty("--w", this.colour(car));
    if (!fe.phone) fitText(name, 128);
  }

  // ── on screen ──

  private point(l: Look, car: number): { cam: THREE.PerspectiveCamera; car: number } {
    const c = this.cam;
    c.position.set(l.pos.x, l.pos.y, l.pos.z);
    c.up.set(0, 1, 0);
    c.lookAt(l.at.x, l.at.y, l.at.z);
    c.fov = l.fov;
    c.near = TUNING.camera.near;
    return { cam: c, car };
  }

  private show(what: "intro" | "replay" | "hero", skips: boolean): void {
    const fe = this.fe;
    this.el.classList.remove("intro", "replay", "hero", "hit", "named");
    void this.el.offsetWidth;
    this.el.classList.add("on", what);
    this.skip.replaceChildren(...(skips ? [glyphEl(fe.glyph("ok")), h("i", "", "Skip")] : []));
    if (what === "intro") {
      const nm = this.slate.querySelector<HTMLElement>(".nm");
      if (nm && !fe.phone) fitText(nm, 150);
      const md = this.card.querySelector<HTMLElement>(".md");
      if (md && !fe.phone) fitText(md, 130);
    }
  }

  private hide(): void {
    this.el.className = "bc";
    this.sweep.classList.remove("go");
    this.skip.replaceChildren();
    this.heroWiped = false;
  }
}
