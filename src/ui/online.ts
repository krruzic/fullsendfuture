// The front end's side of online play (src/app/net.ts has the protocol): opens / joins rooms from the ONLINE screen,
// keeps every machine's input seats on the room's seats (a guest's pads move to the seat the host gave them; seats
// held elsewhere are blocked), reports this machine's car selects, mirrors the host's menus on guests (the setup's
// two steps and its rules, the car select's remote columns, the phase: setup / cars / loading / match / results),
// builds the battle from the host's spec, keeps a local pause from pausing the battle, and shows the room chip, the
// WAITING FOR ... overlay and notices. Navigation goes through `route`: a guest only goes where the host's phase says,
// the host's menus drive the room, and leaving the room from a menu asks twice.
import type { FrontEnd } from "./frontend.ts";
import type { ScreenName } from "./screen.ts";
import type { Nav } from "./screen.ts";
import { Net, type HostView, type LobbyWire, type LocalSeat, type MatchSpec, type NetGame } from "../app/net.ts";
import { IDLE, type Command } from "../sim/world.ts";
import { Gate, skipOf } from "../app/introGate.ts";
import { navFor } from "../sim/nav.ts";
import { defaultPlayer, matchParams, type PlayerSetup } from "./setup.ts";
import { h, ui } from "./dom.ts";
import type { CarsScreen } from "./screens/cars.ts";
import type { MatchScreen } from "./screens/match.ts";
import type { SetupScreen } from "./screens/setup.ts";
import type { OnlineScreen } from "./screens/online.ts";

/** A per-tab client id: a guest that loses its socket comes back as itself. */
function clientId(): string {
  try {
    const k = "rushbattle.cid";
    let v = sessionStorage.getItem(k);
    if (!v) sessionStorage.setItem(k, (v = Math.random().toString(36).slice(2, 12)));
    return v;
  } catch {
    return Math.random().toString(36).slice(2, 12);
  }
}

const IN_ROOM: ScreenName[] = ["setup", "cars", "loading", "match", "results"];

export class Online {
  readonly net: Net;
  private chip = h("div", "netchip");
  private wait = h("div", "netwait ml", h("b"), h("i"));
  private waitText = "";
  /** Guest: this machine's own rules, put back when it leaves the room. */
  private own: { rules: string; cheats: string } | null = null;
  private applied = "";
  private leaveAt = -1e9;
  private namesFor = -1;
  private builtFor = -1;
  private loadedFor = -1;
  private routing = false;
  /** The tick the battle was won on, its world hash and the scores (the online test compares machines). */
  overAt: { tick: number; hash: number; scores: number[]; team: number } | null = null;
  /** The opening's ticks of the battle on now, and whether somebody here has pressed to skip them. */
  gate = new Gate(0);
  skipping = false;
  private go0: FrontEnd["go"];

  constructor(private fe: FrontEnd) {
    const delay = Number(new URLSearchParams(location.search).get("delay"));
    this.net = new Net(this.netGame(), {
      build: __BUILD__,
      cid: clientId(),
      delay: Number.isInteger(delay) && delay > 0 ? delay : undefined,
    });
    this.net.hostHeld = (i) => fe.input.seated(i);
    this.net.heldLocal = () => [0, 1, 2, 3].filter((i) => fe.input.seated(i) && !this.net.isRemote(i));
    this.net.events = {
      onConnected: () => this.connected(),
      onClosed: (why) => this.closed(why),
      onStarted: (resume) => this.started(resume),
      onEnded: () => this.ended(),
      onStall: (text, sub) => this.stall(text, sub),
      say: (text) => fe.toast(text, 4),
      onDesync: (line) => {
        if (import.meta.env.DEV && this.net.counts.desyncs === 1) fe.toast(line, 6);
      },
    };
    fe.stage.append(this.chip, this.wait);
    this.go0 = fe.go.bind(fe);
    fe.go = (name, arg, sound) => {
      if (this.route(name, arg)) this.go0(name, arg, sound);
    };
    const restart = fe.game.newMatch.bind(fe.game);
    fe.game.newMatch = () => {
      if (this.net.running) return fe.toast("NO RESTART ONLINE · THE HOST CAN END THE MATCH");
      restart();
    };
    (window as unknown as { net: Online }).net = this;
  }

  /** In a room (or connecting). */
  get active(): boolean {
    return this.net.online;
  }

  get isGuest(): boolean {
    return this.net.isGuest;
  }

  private name(): string {
    const id = this.fe.tags.book.ids()[0];
    return (this.fe.tags.book.name(id) ?? (this.net.isHost ? "HOST" : "DRIVER")).slice(0, 12);
  }

  host(): void {
    this.net.host(this.name());
  }

  join(code: string): void {
    this.net.join(code, this.name());
  }

  /** Leaves the room and goes to the online menu (with why). */
  leave(why = ""): void {
    this.net.leave();
    this.closed(why);
  }

  private go(name: ScreenName, arg?: unknown): void {
    this.routing = true;
    try {
      this.fe.go(name, arg);
    } finally {
      this.routing = false;
    }
  }

  // ── navigation ──

  private route(name: ScreenName, arg?: unknown): boolean {
    const fe = this.fe;
    const net = this.net;
    if (!net.online || name === "online") return true;
    if (name === "main" || name === "title") {
      if (net.running) {
        // the pause menu's QUIT: the host ends the battle for everyone, a guest leaves the room
        if (net.isHost) {
          net.endMatch();
          fe.game.hud.canvas.style.visibility = "hidden";
          this.go("cars");
        } else this.leave("YOU LEFT THE ROOM");
        return false;
      }
      if (performance.now() - this.leaveAt < 3000) {
        this.leave(net.isHost ? "ROOM CLOSED" : "YOU LEFT THE ROOM");
        return false;
      }
      this.leaveAt = performance.now();
      fe.toast(net.isHost ? "AGAIN TO CLOSE THE ROOM" : "AGAIN TO LEAVE THE ROOM", 3);
      return false;
    }
    if (net.isHost) {
      if (name === "loading") this.prepare();
      else if (net.running && name !== "match") net.endMatch();
      return true;
    }
    // guests go where the host's phase says (or to full time when their battle is over)
    if (this.routing) return true;
    if (name === "results" && fe.game.world?.over) return true;
    if (name === "match" && net.running) return true;
    if (fe.current === "results") fe.toast("THE HOST PICKS WHAT'S NEXT", 2);
    void arg;
    return false;
  }

  /** Host: the battle's spec from the room's seats. */
  private prepare(): void {
    const fe = this.fe;
    this.hostReport();
    fe.tags.saved = [];
    // (RANDOM is rolled here, on the host alone: everyone builds the arena the spec names)
    const rules = { ...fe.save.rules, arena: fe.nextArena() };
    const spec = this.net.prepare((players) => {
      const p = matchParams(players, rules, fe.save.cheats, Math.floor(Math.random() * 1e6));
      const intro = fe.scenes.opening(rules.arena);
      if (intro) p.set("intro", String(intro));
      if (fe.scenes.after) p.set("after", String(fe.scenes.after));
      return p;
    });
    this.driverNames(spec);
    this.hostReport();
  }

  // ── per frame (before the screens) ──

  /** Every frame, before the screen's update: the link, seats, reports, mirrors. May edit the menu input. */
  frame(_dt: number, nav: Nav): void {
    const fe = this.fe;
    const net = this.net;
    net.pump();
    this.drawChip();
    if (!net.online) return;
    const blocked = [0, 1, 2, 3].map((i) => net.isRemote(i));
    fe.input.blocked = blocked;
    if (net.isGuest) this.guestFrame(nav);
    else this.hostReport();
    this.mirrorCars();
    if (net.running) this.matchFrame();
  }

  private cars(): CarsScreen {
    return this.fe.screens.cars as CarsScreen;
  }

  /** This machine's seats on the car select. */
  private localSeats(): Map<number, LocalSeat> {
    const out = new Map<number, LocalSeat>();
    const cs = this.cars();
    const on = this.fe.current === "cars" && cs.state;
    for (let i = 0; i < 4; i++) {
      if (!this.fe.input.seated(i) || this.net.isRemote(i)) continue;
      const s = on ? cs.state.seats[i] : null;
      // (the tag stays reported after the car select: the rematch's spec is built from these)
      const tag = cs.tags?.[i] ?? null;
      out.set(i, {
        name: this.fe.tags.book.name(tag) ?? "",
        tag: this.fe.tags.book.name(tag) ? tag : null,
        setup: s?.joined ? s.setup : (cs.state?.seats[i]?.setup ?? null),
        row: s?.row ?? 0,
        ready: !!s?.ready,
      });
    }
    return out;
  }

  private phase(): HostView["phase"] {
    const c = this.fe.current;
    return c === "cars" || c === "loading" || c === "match" || c === "results" ? c : "setup";
  }

  private hostReport(): void {
    const fe = this.fe;
    const setup = fe.screens.setup as SetupScreen;
    this.net.hostView({
      phase: this.phase(),
      step: setup.flow.step,
      rules: fe.save.rules,
      cheats: fe.save.cheats,
      count: fe.current === "cars" ? (this.cars().state?.countdown ?? null) : null,
      local: this.localSeats(),
    });
  }

  private guestFrame(nav: Nav): void {
    const fe = this.fe;
    const net = this.net;
    // this machine's pads sit in the seats the host gave them
    if (!net.running) {
      const map = fe.input.seatMap();
      for (let s = 0; s < 4; s++) {
        const hnd = map[s];
        if (!hnd) continue;
        const t = net.seatOfHandle(hnd);
        if (t >= 0 && t !== s && !fe.input.seated(t)) fe.input.move(s, t);
      }
      const seated = fe.input.seatMap().flatMap((hnd, seat) => (hnd ? [{ handle: hnd, seat }] : []));
      net.guestView(seated, this.localSeats());
    }
    const L = net.lobby;
    if (L) this.follow(L);
    // the host runs the setup: a guest's only say there is leaving
    if (fe.current === "setup") {
      const back = nav.back;
      nav.dx = nav.dy = 0;
      nav.confirm = nav.start = false;
      nav.back = false;
      nav.pressed = {} as Nav["pressed"];
      for (const e of nav.each) {
        e.dx = e.dy = 0;
        e.confirm = e.back = false;
      }
      if (back) this.fe.go("main");
    }
  }

  /** Guest: be on the host's screen with the host's rules. */
  private follow(L: LobbyWire): void {
    const fe = this.fe;
    const key = JSON.stringify([L.rules, L.cheats]);
    if (key !== this.applied && (L.phase === "setup" || L.phase === "cars" || fe.current === "online")) {
      this.applied = key;
      fe.save.rules = structuredClone(L.rules);
      fe.save.cheats = structuredClone(L.cheats);
    }
    if (L.phase === "setup") {
      const s = fe.screens.setup as SetupScreen & { showStep(): void; refresh(): void };
      if (fe.current !== "setup") this.go("setup", L.step === "rules" ? "rules" : undefined);
      else if (s.flow.step !== L.step) {
        s.flow.step = L.step;
        s.showStep();
      } else if (s.flow.arena !== L.rules.arena) s.refresh();
    } else if (L.phase === "cars" && fe.current !== "cars") {
      if (fe.overlay) fe.closePause();
      fe.game.hud.canvas.style.visibility = "hidden";
      this.go("cars");
    } else if ((L.phase === "loading" || L.phase === "match") && L.match && L.match.id !== this.builtFor) {
      if (fe.current !== "loading" && L.phase === "loading") {
        this.driverNames(L.match);
        this.go("loading", this.playersOf(L.match, L));
      }
    }
  }

  /** The setups of a battle's human cars, in car order. */
  private playersOf(spec: MatchSpec, L: LobbyWire | null = this.net.lobby): PlayerSetup[] {
    const out: PlayerSetup[] = [];
    spec.cars.forEach((car, seat) => {
      if (car >= 0) out[car] = L?.seats[seat]?.setup ?? defaultPlayer(seat);
    });
    return out.filter(Boolean);
  }

  /** The car select's columns held on other machines, as they report them. */
  private mirrorCars(): void {
    const fe = this.fe;
    if (fe.current !== "cars") return;
    const cs = this.cars();
    const st = cs.state;
    const L = this.net.lobby;
    if (!st || !L) return;
    for (let i = 0; i < 4; i++) {
      if (!this.net.isRemote(i)) continue;
      const v = L.seats[i];
      const cur = st.seats[i];
      // (another machine's driver: its tag is theirs, never one of this book's)
      cs.tags[i] = null;
      cur.joined = true;
      cur.setup = v?.setup ? structuredClone(v.setup) : (cur.setup ?? defaultPlayer(i));
      cur.row = v?.row ?? 0;
      cur.ready = !!v?.ready;
    }
  }

  /** The tag another machine's driver in this seat plays as (null: a guest driver, or not another machine's). */
  remoteName(seat: number): string | null {
    if (!this.net.online || !this.net.isRemote(seat)) return null;
    return this.net.lobby?.seats[seat]?.name || null;
  }

  /** Tags other machines' drivers hold (a tag can't drive two cars: an imported copy of one is greyed out). */
  remoteTags(): string[] {
    const L = this.net.lobby;
    if (!this.net.online || !L) return [];
    return L.seats.flatMap((s, i) => (s?.tag && this.net.isRemote(i) ? [s.tag] : []));
  }

  /** Whether car select column i is taken by another machine. */
  remoteSeat(i: number): boolean {
    return this.net.online && this.net.isRemote(i);
  }

  // ── the battle ──

  /** The battle the loading card is for. */
  private comingSpec(): MatchSpec | null {
    const net = this.net;
    return net.isHost ? net.spec : (net.lobby?.match ?? net.spec);
  }

  matchParams(): URLSearchParams | null {
    const spec = this.comingSpec();
    return spec && new URLSearchParams(spec.params);
  }

  /** The loading card builds the battle (instead of its own params). */
  buildMatch(): void {
    const net = this.net;
    const spec = this.comingSpec();
    if (!spec) return;
    if (net.isGuest) net.prepareGuest(spec);
    else if (this.builtFor !== spec.id) net.build();
  }

  /** The loading card may go on to the battle (host: everyone's arena is up; guest: the host started). */
  mayStart(): boolean {
    const net = this.net;
    if (!net.online) return true;
    const id = net.spec?.id ?? -1;
    if (this.loadedFor !== id) {
      this.loadedFor = id;
      net.reportLoaded();
    }
    return net.isHost ? net.mayStart() : net.running;
  }

  private netGame(): NetGame {
    const fe = () => this.fe;
    const self = this;
    return {
      get world() {
        return self.builtFor >= 0 ? fe().game.world : null;
      },
      build(spec: MatchSpec, local: number[], pads: number[]) {
        const g = fe().game;
        const p = new URLSearchParams(spec.params);
        p.set("local", local.length ? local.join(",") : "0");
        p.set("pads", pads.length ? pads.join(",") : "0");
        g.autopilot = null;
        g.camera = null;
        fe().attractOn = "";
        const m = fe().screens.match as MatchScreen;
        m.players = self.playersOf(spec);
        m.reset();
        g.configure(p);
        self.gate = new Gate(Number(p.get("intro")) || 0);
        if (g.bots && self.net.isHost) navFor(g.world.arena.world, g.world.spec.arena.size);
        self.builtFor = spec.id;
        self.namesFor = -1;
        self.overAt = null;
        self.driverNames(spec);
      },
      step(sent: Command[], quiet: boolean) {
        const g = fe().game;
        const cmds = self.gate.pass(sent);
        if (!cmds) return;
        g.step(cmds, quiet);
        if (g.world.over && !self.overAt)
          self.overAt = {
            tick: g.world.tick,
            hash: self.net.hash(),
            scores: g.world.cars.map((c) => c.score),
            team: g.world.over.team,
          };
      },
      command(pad: number) {
        const c = fe().game.controls.command(pad);
        return self.skipping && self.gate.left > 0 ? skipOf(c) : c;
      },
      cpu(car: number) {
        const g = fe().game;
        // (the opening is on: nobody drives)
        return self.gate.left > 0 ? IDLE : (g.bots?.(g.world, car) ?? null);
      },
      attach(d) {
        fe().game.net = d;
      },
    };
  }

  /** Who drives each car of a battle, for every screen (car select columns aside): this machine's tags for its own
   * cars, the tag names the other machines sent for theirs. Set before the loading card shows. */
  private driverNames(spec: MatchSpec): void {
    const fe = this.fe;
    const cs = this.cars();
    const me = this.net.me;
    const humans = spec.peers.filter((p) => p >= 0).length;
    fe.tags.lineup = Array.from({ length: humans }, (_, car) =>
      spec.peers[car] === me ? (cs.tags[spec.cars.indexOf(car)] ?? null) : null,
    );
    fe.tags.remote = spec.names.map((n, car) => (spec.peers[car] === me ? null : n || null));
  }

  private started(resume: boolean): void {
    const fe = this.fe;
    // (a rejoin, or a start that overtook the lobby's word of it)
    if ((resume || this.net.isGuest) && fe.current !== "loading" && fe.current !== "match") {
      const spec = this.net.spec!;
      this.driverNames(spec);
      this.go("loading", this.playersOf(spec));
    }
  }

  private matchFrame(): void {
    const fe = this.fe;
    const g = fe.game;
    const spec = this.net.spec;
    if (fe.current === "match" && spec && this.namesFor !== spec.id) {
      this.namesFor = spec.id;
      g.hud.names = fe.tags.names(g.players, g.world.cars.length);
    }
    // a pause menu is this player's alone: the battle goes on and their car coasts
    const pause = fe.overlay === "pause" ? (fe.screens.pause as unknown as { seat: number }).seat : -1;
    this.net.paused.clear();
    if (pause >= 0) {
      this.net.paused.add(pause);
      g.paused = false;
    }
    this.wait.classList.toggle("on", !!this.waitText && fe.current === "match");
  }

  private ended(): void {
    const fe = this.fe;
    const w = fe.game.world;
    this.stall(null, "");
    if (fe.overlay) fe.closePause();
    // full time on the host: to the results like the host (the guest may be a few ticks short of it)
    if (w?.over && (fe.current === "match" || fe.current === "loading")) fe.game.onOver?.(w);
  }

  private stall(text: string | null, sub: string): void {
    this.waitText = text ?? "";
    const [b, i] = this.wait.children as unknown as HTMLElement[];
    b.textContent = text ?? "";
    i.textContent = sub;
    this.wait.classList.toggle("on", !!text && this.fe.current === "match");
  }

  // ── room ──

  private connected(): void {
    const fe = this.fe;
    if (this.net.isHost) {
      this.go("setup");
      return;
    }
    this.own = { rules: JSON.stringify(fe.save.rules), cheats: JSON.stringify(fe.save.cheats) };
    this.applied = "";
    this.builtFor = -1;
    (fe.screens.online as OnlineScreen).setStatus(`IN ROOM ${this.net.room} · WAITING FOR THE HOST'S SCREEN`);
  }

  private closed(why: string): void {
    const fe = this.fe;
    if (this.own) {
      fe.save.rules = JSON.parse(this.own.rules);
      fe.save.cheats = JSON.parse(this.own.cheats);
      this.own = null;
    }
    fe.input.blocked = [];
    fe.tags.remote = [];
    this.builtFor = -1;
    this.stall(null, "");
    if (fe.overlay) fe.closePause();
    if (IN_ROOM.includes(fe.current)) {
      fe.tags.drop();
      fe.game.hud.canvas.style.visibility = "hidden";
      fe.game.net = null;
    }
    this.go("online", { status: why });
  }

  private drawChip(): void {
    const fe = this.fe;
    const net = this.net;
    const show = net.online && IN_ROOM.includes(fe.current) && fe.current !== "match";
    this.chip.classList.toggle("on", show);
    if (!show) return;
    const ping = net.ping;
    const t = ui.phone
      ? `ROOM ${net.room} · ${net.isHost ? "HOST" : "GUEST"} · ${net.machines}${ping >= 0 ? ` · ${ping} MS` : ""}`
      : `ONLINE · ROOM ${net.room} · ${net.isHost ? "HOST" : "GUEST"} · ${net.machines} MACHINE${net.machines > 1 ? "S" : ""}${ping >= 0 ? ` · ${ping} MS` : ""}`;
    if (this.chip.textContent !== t) this.chip.textContent = t;
  }
}
