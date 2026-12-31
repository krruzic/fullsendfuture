// The announcer in the game (docs/handoff/announcer-system.md): moments -> director -> voice and caption, one commentator for the
// whole screen however many views it has. Loaded on its own, when a battle comes up and the option is on: src/app/game.ts `announce`. In a battle its clock is the battle's ticks (it stops with a pause), in the
// menus the frames'. What has no recording he doesn't say; ?announcer=log adds the commentary log, and captions stand in
// for the lines that are missing.
import type { GameEvent, World } from "../../sim/world.ts";
import { matchHour, partOf, PLANS, type DayRule } from "../../view/day/plan.ts";
import { safeArea } from "../mobile.ts";
import type { Sound } from "../sound.ts";
import { Director, Memory, type LogEntry, type Mode, type Moment, type Said } from "./director.ts";
import { Moments } from "./moments.ts";
import { EVENTS, Script, type EventId } from "./script.ts";
import { Voice } from "./voice.ts";

const KEY = "rushbattle.announcer.v1";
const FONT = "HudJB,'JetBrains Mono',monospace";

/** What he says of a match that is decided, after the deciding kill. */
const CALLS: EventId[] = ["win", "team.win", "close", "rout"];

/** What a menu tells him: the arena, its hour. */
export interface Stage {
  arena?: string;
  hour?: string;
  mode?: string;
  rules?: boolean;
  teams?: boolean;
}

export class Announcer {
  subtitles = false;
  readonly voice: Voice;
  readonly director: Director;
  private readonly script: Script;
  private moments: Moments;
  private clock = 0;
  private world: World | null = null;
  private skins: string[] = [];
  private caption = document.createElement("div");
  private capText = document.createElement("span");
  private capUntil = 0;
  private place = "";
  private logEl: HTMLPreElement | null = null;
  private lines: string[] = [];

  constructor(
    private sound: Sound,
    log: boolean,
  ) {
    this.voice = new Voice(sound);
    this.script = new Script(undefined, log);
    let saved: string | null = null;
    try {
      saved = localStorage.getItem(KEY);
    } catch {
      // private mode
    }
    this.director = new Director(
      this.script,
      (_l, _m, clips) => {
        const secs = this.voice.say(clips);
        this.heard = secs !== null;
        return secs ?? undefined;
      },
      {
        log: (e) => this.note(e),
        hush: () => this.quiet(),
        memory: Memory.read(saved),
        has: (clips) => this.voice.has(clips),
        length: (clips) => this.voice.length(clips),
      },
    );
    this.moments = this.newMoments();
    this.caption.id = "announcer";
    this.caption.append(document.createElement("i"), this.capText);
    this.caption.firstElementChild!.textContent = "LIVE";
    this.caption.style.display = "none";
    document.body.append(this.caption);
    if (log) {
      this.logEl = document.createElement("pre");
      this.logEl.style.cssText =
        "position:fixed;right:0;top:22%;z-index:12;margin:0;padding:6px 10px;pointer-events:none;color:#f2efe8;" +
        `background:rgba(10,11,15,0.78);font:600 11px/1.45 ${FONT};max-width:46vw;overflow:hidden`;
      document.body.append(this.logEl);
    }
  }
  /** The broadcast's scenes after the win (src/ui/scenes.ts): how much later the winner is called, s. */
  later: (() => number) | null = null;
  private late: Moment[] = [];
  private heard = false;
  private live = false;
  private views = 1;
  private touch = false;

  private newMoments(): Moments {
    this.late = [];
    const ask = (m: Moment) => {
      const by = CALLS.includes(m.event) ? (this.later?.() ?? 0) : 0;
      if (by > 0) {
        m.at += by;
        this.late.push(m);
      }
      this.director.request(m);
    };
    return new Moments(ask, { skins: this.skins, hour: () => this.hour() });
  }

  /** The scene he was waiting for is skipped: the winner now. */
  callNow(): void {
    for (const m of this.late) m.at = Math.min(m.at, this.clock - EVENTS[m.event].delay);
    this.late = [];
  }

  private hour(): string {
    const w = this.world;
    const arena = w ? (w.spec.arena.theme ?? w.spec.arena.name) : "";
    if (!w || !PLANS[arena]) return "";
    return partOf(matchHour(arena, w.rules.daytime as DayRule, w.spec.seed, w.time)).toLowerCase();
  }

  set mode(m: Mode) {
    if (m === this.director.mode) return;
    if (m === "off") this.stop();
    this.director.mode = m;
  }
  get mode(): Mode {
    return this.director.mode;
  }

  /** The special liveries of the coming battle's cars. */
  dress(skins: string[]): void {
    this.skins.splice(0, this.skins.length, ...skins);
  }

  // ── the menus ──

  /** A screen he has something to say over; it also fetches what the battle after it needs. `fresh`: it only just came up. */
  screen(name: "setup" | "open", s: Stage = {}, fresh = true): void {
    if (this.mode === "off") return;
    if (name === "setup") {
      this.voice.want(["menu", "core"]);
      this.director.clear("another screen");
    }
    if (name === "open") {
      this.fetch(s);
      this.director.fresh();
    }
    const tags = [...(s.arena ? [`arena:${s.arena}`] : []), ...(s.hour ? [`hour:${s.hour.toLowerCase()}`] : [])];
    if (fresh) this.director.request({ event: name, at: this.clock, names: {}, tags });
  }

  /** The recordings of a battle, and no other's. */
  private fetch(s: Stage): void {
    const packs = [
      "core",
      "menu",
      "clock",
      `arena:${s.arena}`,
      ...(s.mode && s.mode !== "frag" ? [`mode-${s.mode}`] : []),
      ...(s.rules ? ["rules"] : []),
      ...(s.teams ? ["teams"] : []),
    ];
    this.voice.keep(packs);
    this.voice.want(packs);
  }

  // ── the battle ──

  step(w: World, events: readonly GameEvent[], quiet: boolean): void {
    if (this.mode === "off") return;
    if (w !== this.world) {
      this.world = w;
      this.moments = this.newMoments();
      const R = w.rules;
      this.fetch({
        arena: w.spec.arena.theme ?? w.spec.arena.name,
        mode: R.mode,
        rules: R.lava || R.shrink || R.bomb || R.meteors !== "off" || R.mineField || R.roulette > 0,
        teams: R.teams,
      });
      this.director.clear("another battle", "open");
      this.director.fresh();
    }
    this.clock += w.dt;
    this.moments.step(w, events, this.clock, quiet);
    if (!quiet) this.director.update(this.clock);
  }

  /** One who follows a battle that is only tried out (src/app/tryout.ts): nothing of it is said or remembered. */
  understudy(w: World): (events: readonly GameEvent[]) => void {
    const director = new Director(this.script, () => 0.2);
    director.mode = this.mode;
    const moments = new Moments((m) => director.request(m), { skins: this.skins, hour: () => this.hour() });
    let clock = 0;
    return (events) => {
      clock += w.dt;
      moments.step(w, events, clock, false);
      director.update(clock);
    };
  }

  /** Every frame. `live`: the battle's ticks keep the time; `views`, `touch`: its layout; `menu`: a menu is up over it. */
  frame(dt: number, live: boolean, views: number, touch: boolean, menu: boolean): void {
    if (this.mode === "off") return;
    this.live = live;
    this.views = views;
    this.touch = touch;
    this.caption.style.visibility = menu ? "hidden" : "visible";
    if (!live) {
      this.clock += dt;
      this.director.update(this.clock);
    }
    const on = this.director.speaking;
    this.sound.under(!!on && this.heard);
    if (this.caption.style.display !== "none" && this.clock > this.capUntil) this.caption.style.display = "none";
  }

  /** Off the air: the battle was left. */
  stop(): void {
    this.director.hush();
    this.quiet();
    this.world = null;
  }

  private quiet(): void {
    this.voice.stop();
    this.sound.under(false);
    this.caption.style.display = "none";
    try {
      localStorage.setItem(KEY, this.director.memory.write());
    } catch {
      // private mode
    }
  }

  // ── on screen ──

  private show(s: Said): void {
    if (this.heard ? !this.subtitles : !this.logEl) return;
    const phone = !!document.querySelector("#fe.phone") || this.touch;
    const sa = safeArea();
    // in a battle: the bottom, right of the gauge with one or two views, between the plates with more, between the thumbs
    // on a phone; in the menus over the ticker, a phone's under the top edge
    const beside = this.live && this.views < 3 && !this.touch;
    const at = beside ? "left:44vw" : "left:50%;transform:translateX(-50%)";
    const edge = phone && !this.live ? `top:${sa.t + 6}px` : `bottom:${this.touch ? `${sa.b + 20}px` : "1.1vh"}`;
    const wide = beside ? 52 : phone && !this.live ? 60 : phone ? 44 : 40;
    const place = `${at};${edge};max-width:${wide}vw;font-size:${phone ? "11px" : "clamp(12px, 1.75vh, 30px)"}`;
    if (place !== this.place) {
      this.place = place;
      this.caption.style.cssText =
        `position:fixed;${place};z-index:60;pointer-events:none;display:flex;` +
        `align-items:stretch;width:max-content;background:rgba(10,11,15,0.86);color:#f2efe8;` +
        `font-family:${FONT};font-weight:700;line-height:1.3;text-align:left`;
      const tag = this.caption.firstElementChild as HTMLElement;
      tag.style.cssText =
        "display:flex;align-items:center;padding:0 0.6em;background:#ff5b14;color:#0a0b0f;font-style:normal;font-size:0.8em";
      this.capText.style.cssText = "padding:0.35em 0.8em";
    }
    this.capText.textContent = s.text;
    this.caption.style.display = "flex";
    this.capUntil = s.end + 0.5;
  }

  private note(e: LogEntry): void {
    if (e.type === "said") this.show(e);
    if (e.type === "said" && (e.at === e.end || this.director.memory.n % 8 === 0))
      try {
        localStorage.setItem(KEY, this.director.memory.write());
      } catch {
        // private mode
      }
    if (!this.logEl) return;
    const t = this.world ? this.world.time.toFixed(1).padStart(6) : "  menu";
    const id = (x: EventId) => `${x} (${EVENTS[x].intensity})`;
    const s =
      e.type === "said"
        ? `${t} ▶ ${id(e.m.event)} "${e.text}"  ${(e.end - e.at).toFixed(1)} s${this.heard ? "" : ", no recording"}`
        : e.type === "cut"
          ? `${t} ✂ cut off by ${e.by}`
          : `${t}   ${id(e.m.event)}: ${e.why}`;
    console.log(`[announcer] ${s}`);
    this.lines = [...this.lines, s].slice(-16);
    this.logEl.textContent = this.lines.join("\n");
  }
}
