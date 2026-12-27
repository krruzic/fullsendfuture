// Online play (docs/decisions.md "Online"): the glue between @kindling/net (NetLink to the relay, LobbyHost /
// LobbyGuest for the menus, LockstepHost / LockstepGuest for the battle) and the game. No DOM: the front end
// (src/ui/online.ts) feeds it the host's menu state and reacts to its callbacks; the node tests drive it directly.
//
// Seats. Four seats = the four cars of the battle, across every machine. A device that joins on any machine asks for
// a seat; the host gives it the first free one (its own pads keep the seat they joined in). On every machine a seated
// device sits in the input seat of the same number (a guest moves its pads there; seats other machines hold are
// blocked), so the car select's column i is seat i everywhere. Each machine drives its own seats' car select
// (car, parts, paint, tag) and reports them; the host's lobby state carries every seat, the setup (stage step, then
// the match card: rules are the host's) and the phase; guests mirror it. CPU cars fill the battle as the host's CPU
// CARS rule says.
//
// Battle. The host's countdown ends -> it builds one MatchSpec (the Game params from the setups of the occupied
// seats in seat order, then CPU cars; seat -> car; names) and every machine builds the same World from it ("loading"
// phase). Guests report when their arena is up; the host then starts the lockstep (or after LOAD_WAIT_MS without a
// straggler). Lockstep with an input delay (src/app/net.ts DELAY: base + a round trip in ticks): commands sampled at
// tick t apply at t + D on every machine, the host steps once it holds every remote command for a tick, CPU drivers
// only think on the host (their commands travel in the frames), and the World is hashed every tick (sections: cars,
// shots, mines, pickups, match, rng, clock) so a desync says where.
//
// Leaving: a guest late for 0.3 s stalls the battle with WAITING FOR P3 everywhere; after 10 s (or at once when it
// says goodbye) a CPU drives its cars; a guest whose socket drops reconnects with its tab's client id within 10 s and
// replays every frame; the host leaving ends the battle for everyone. Pause online is a local menu: the battle goes
// on and the pausing player's car coasts (idle commands).
import {
  LobbyGuest,
  LobbyHost,
  LockstepGuest,
  LockstepHost,
  NetLink,
  type DesyncReport,
  type GuestStartInfo,
  type LobbySeat,
  type LockstepSim,
  type NetMsg,
  type SeatSpec,
  type SocketFactory,
  type StallInfo,
} from "@kindling/net";
import { IDLE, type Command, type World } from "../sim/world.ts";
import { Bot } from "../sim/bot.ts";
import { commandCodec, worldHash, worldSections } from "../sim/netcode.ts";
import { cleanTagName } from "../tags/book.ts";
import { cleanSave, type Cheats, type PlayerSetup, type Rules } from "../ui/setup.ts";

export const ROOM_KIND = "rushbattle";
export const SEATS = 4;
const TICK_MS = 1000 / 60;
/** How long the host waits for a guest's arena before starting without it (its cars stand still until it's in). */
const LOAD_WAIT_MS = 20000;
/** Input delay: BASE ticks (jitter and frame pacing) + one round trip in ticks (the guest's input has to reach the
 * host and the host's frame has to come back before the tick it applies on), never under MIN nor over MAX. One tick
 * under QUICKLORE's (3 + RTT): 2 + RTT, at least 3 (50 ms on a LAN); a fixed 2 stalled the host every few frames
 * (tools/online-test.ts: 775 stalls, 16 hitches in 23 s against 0 with 3, and no lower latency). */
export const DELAY = { base: 2, min: 3, max: 12 };

export function inputDelayTicks(rttsMs: number[], tickMs = TICK_MS): number {
  const rtt = Math.max(0, ...rttsMs);
  return Math.max(DELAY.min, Math.min(DELAY.max, DELAY.base + Math.ceil(rtt / tickMs)));
}

export type Phase = "setup" | "cars" | "loading" | "match" | "results";

/** A seat as everyone sees it. */
export interface SeatView {
  /** Relay peer of the machine that holds it (0: the host). */
  peer: number;
  /** The seat's tag name ("" for a guest driver): every machine shows it. */
  name: string;
  /** The tag's id on its own machine (null: a guest driver). Identity only: stats stay with the machine that has
   * the tag (no stand-in tags are made for other machines' drivers), and a tag can't drive two cars. */
  tag: string | null;
  /** Its car select (null: not on the car select yet). */
  setup: PlayerSetup | null;
  row: number;
  ready: boolean;
}

/** Everything a battle needs, the same on every machine. */
export interface MatchSpec {
  id: number;
  /** The Game's params (src/ui/setup.ts matchParams; no local / pads: each machine adds its own). */
  params: string;
  /** Lobby seat -> car index (-1: nobody in it). */
  cars: number[];
  /** Name per car (tags; "" = P-number / CPU). */
  names: string[];
  /** Lobby peer per car (0 host, -1 CPU). */
  peers: number[];
  build: string;
}

/** The host's menus as guests mirror them. */
export interface LobbyWire {
  phase: Phase;
  /** The setup's step (stage, then the match card). */
  step: "stage" | "rules";
  rules: Rules;
  cheats: Cheats;
  seats: (SeatView | null)[];
  /** The car select's countdown (s), or null. */
  count: number | null;
  match: MatchSpec | null;
  /** Peers whose arena for `match` is up. */
  loaded: number[];
}

/** A machine's own seat on the car select. */
export interface LocalSeat {
  name: string;
  tag: string | null;
  setup: PlayerSetup | null;
  row: number;
  ready: boolean;
}

/** What the host's front end reports every frame. */
export interface HostView {
  phase: Phase;
  step: "stage" | "rules";
  rules: Rules;
  cheats: Cheats;
  count: number | null;
  /** Seat -> its car select, for the seats this machine holds. */
  local: Map<number, LocalSeat>;
}

export type LobbyReq = { seat: LocalSeat } | { loaded: number };

/** What the game does for the net. */
export interface NetGame {
  /** The battle's world (null: none). */
  readonly world: World | null;
  /** Builds the battle for a spec with this machine's cars (local) and the input seats driving them (pads). */
  build(spec: MatchSpec, local: number[], pads: number[]): void;
  /** One tick (quiet: a rejoin's replay). */
  step(cmds: Command[], quiet: boolean): void;
  /** An input seat's command right now (IDLE while its pause menu is open). */
  command(pad: number): Command;
  /** The CPU driver's command for a car (host). */
  cpu(car: number): Command | null;
  /** Lockstep drives the world (null: back to the game's own loop). */
  attach(driver: { update(nowMs: number): void; readonly alpha: number } | null): void;
}

/** What the net tells the front end. */
export interface NetEvents {
  /** Room open (host) / joined (guest). */
  onConnected?(): void;
  /** Gone from the room (why: shown on the online menu; "" = we left). */
  onClosed?(why: string): void;
  /** Guest: the host's lobby state. */
  onLobby?(state: LobbyWire): void;
  /** The battle started (both roles; resume: a rejoin replaying). */
  onStarted?(resume: boolean): void;
  /** The battle ended for everyone (host's END MATCH or full time; guest side). */
  onEnded?(reason: string): void;
  /** WAITING FOR ... text (null: nothing to wait for). */
  onStall?(text: string | null, sub: string): void;
  /** A short notice (drops, returns, desyncs). */
  say?(text: string): void;
  onDesync?(line: string): void;
}

export interface NetOptions {
  build: string;
  cid?: string;
  url?: string;
  socket?: SocketFactory;
  now?: () => number;
  /** Fixed input delay in ticks (tests / ?delay=); default the DELAY policy. */
  delay?: number;
  hashEvery?: number;
  /** Heartbeat timer while the game loop is throttled (ms; 0: off, for tests). Default 500. */
  autoUpdateMs?: number;
}

const sim = (game: NetGame): LockstepSim<Command> => ({
  step: (cmds) => game.step(cmds, false),
  hash: () => (game.world ? worldHash(game.world) : 0),
  sections: () => (game.world ? worldSections(game.world) : { total: 0, sections: {} }),
});

/** The lobby before the host's menus report (defaults). */
export function emptyLobby(): LobbyWire {
  const d = cleanSave(null);
  return {
    phase: "setup",
    step: "stage",
    rules: d.rules,
    cheats: d.cheats,
    seats: [],
    count: null,
    match: null,
    loaded: [],
  };
}

/** A seat report from anyone, validated (a guest's setup goes through the save cleaner). */
export function cleanSeat(raw: unknown): LocalSeat | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Partial<LocalSeat>;
  const setup = r.setup && typeof r.setup === "object" ? cleanSave({ players: [r.setup] }).players[0] : null;
  return {
    name: cleanTagName(r.name),
    tag: typeof r.tag === "string" && /^[\w-]{1,64}$/.test(r.tag) ? r.tag : null,
    setup,
    row: Math.max(0, Math.min(20, Math.floor(Number(r.row) || 0))),
    ready: r.ready === true && !!setup,
  };
}

export class Net {
  link: NetLink;
  mode: "off" | "host" | "guest" = "off";
  /** Connecting. */
  busy = false;
  room = "";
  /** The last state (host: what it sent; guest: what it got). */
  lobby: LobbyWire | null = null;
  /** The battle being played or loaded. */
  spec: MatchSpec | null = null;
  /** The battle whose world is up (its build went through). */
  private builtId = -1;
  /** Lockstep is running. */
  running = false;
  /** This machine's cars in the battle, and the input seat driving each. */
  local: number[] = [];
  pads: number[] = [];
  /** Input seats whose pause menu is open (their cars coast). */
  readonly paused = new Set<number>();
  readonly counts = { desyncs: 0, drops: 0, stalls: 0, reconnects: 0, reports: [] as string[] };
  /** Hitches this battle: gaps of more than two ticks between steps (count, total ms, longest ms). */
  readonly hitches = { n: 0, ms: 0, max: 0 };
  private stepAt = -1;
  /** Host: each guest's round trips sampled on the menus (a guest building its arena answers late: those don't
   * count toward the input delay). */
  private rtts = new Map<number, number[]>();
  private rttAt = 0;
  events: NetEvents = {};

  private lobbyHost: LobbyHost<LobbyWire, LobbyReq> | null = null;
  private lsHost: LockstepHost<Command, number, MatchSpec> | null = null;
  private lobbyGuest: LobbyGuest<LobbyWire, LobbyReq> | null = null;
  private lsGuest: LockstepGuest<Command, number, MatchSpec> | null = null;
  /** Host: every guest seat's latest report. */
  private remote = new Map<number, LocalSeat>();
  private sentState = "";
  private nextId = 1;
  private loadingAt = 0;
  private loaded = new Set<number>();
  private bots = new Map<number, Bot>();
  /** Guest: device handle -> lobby device id, and what was last reported per seat. */
  private devIds = new Map<string, number>();
  private reported = new Map<number, { key: string; at: number }>();

  constructor(
    readonly game: NetGame,
    readonly opts: NetOptions,
  ) {
    this.link = this.newLink();
  }

  private newLink(): NetLink {
    const o = this.opts;
    return new NetLink({
      build: o.build,
      cid: o.cid,
      url: o.url,
      socket: o.socket,
      now: o.now,
      autoUpdateMs: o.autoUpdateMs ?? 500,
    });
  }

  private nowMs(): number {
    return this.opts.now?.() ?? performance.now();
  }

  get online(): boolean {
    return this.mode !== "off";
  }

  get isHost(): boolean {
    return this.mode === "host";
  }

  get isGuest(): boolean {
    return this.mode === "guest";
  }

  /** Round trip to the host (guest) or the worst guest (host), ms; -1 unknown. */
  get ping(): number {
    if (this.mode === "guest") return Math.round(this.link.rtt);
    const r = [...this.link.peers.keys()].map((p) => this.link.rttOf(p)).filter((x) => x >= 0);
    return r.length ? Math.round(Math.max(...r)) : -1;
  }

  /** Machines in the room (with this one). */
  get machines(): number {
    if (this.mode === "host") return 1 + this.link.peers.size;
    return new Set([0, this.me, ...this.seats.flatMap((s) => (s ? [s.peer] : []))]).size;
  }

  /** The lockstep's input delay (ticks) and checks so far. */
  get stats() {
    const h = this.lsHost?.stats;
    const g = this.lsGuest?.stats;
    return {
      delay: this.lsHost?.delay ?? this.lsGuest?.delay ?? 0,
      tick: this.lsHost?.tick ?? this.lsGuest?.tick ?? 0,
      steps: (h?.steps ?? 0) + (g?.steps ?? 0),
      hashChecks: g?.hashChecks ?? 0,
      desyncs: (h?.desyncs ?? 0) + (g?.desyncs ?? 0),
      stalls: h?.stalls ?? 0,
      hitches: { ...this.hitches },
      drops: this.counts.drops,
      reconnects: this.counts.reconnects,
      reports: this.counts.reports,
    };
  }

  /** Lobby seats (null: empty). */
  get seats(): (LobbySeat | null)[] {
    return this.lobbyHost?.seats ?? this.lobbyGuest?.seats ?? [];
  }

  /** The lobby peer of this machine (0 for the host). */
  get me(): number {
    return this.mode === "host" ? 0 : this.link.id;
  }

  /** Whether lobby seat i is held by another machine. */
  isRemote(i: number): boolean {
    const s = this.seats[i];
    return !!s && s.peer !== this.me;
  }

  // ── connecting ──

  host(name: string): void {
    this.leave();
    this.busy = true;
    this.link = this.newLink();
    this.link.host({ name, kind: ROOM_KIND, meta: { seats: SEATS, players: 1, phase: "lobby" } });
    this.lobbyHost = new LobbyHost<LobbyWire, LobbyReq>({
      link: this.link,
      state: emptyLobby(),
      seats: SEATS,
      resendMs: 5000,
      apply: (req, ctx) => this.apply(req, ctx.peer, ctx.seat),
      // (the host's pads keep the input seat they joined in; a guest's device takes the first seat nobody holds)
      seatFor: (want, seats) =>
        want.peer === 0 ? (seats[want.device] ? -1 : want.device) : seats.findIndex((s, i) => !s && !this.hostHeld(i)),
      nameFor: (peer, device, n) => (n > 1 ? `${peer.slice(0, 10)} ${device + 1}` : peer),
      onSeats: () => this.cleanRemote(),
    });
    this.lsHost = new LockstepHost<Command, number, MatchSpec>({
      link: this.link,
      codec: commandCodec,
      tickMs: TICK_MS,
      build: this.opts.build,
      hashEvery: this.opts.hashEvery ?? 1,
      delay: this.opts.delay ?? inputDelayTicks,
      leave: "stall",
      stallShowMs: 300,
      dropAfterMs: 10000,
      cpu: (car) => this.cpuCommand(car),
      onStall: (s) => this.stall(s),
      onDrop: (e) => this.dropped(e.seats, e.reason),
      onReturn: (e) => {
        for (const c of e.seats) this.bots.delete(c);
        this.events.say?.(`${this.label(e.seats)} IS BACK`);
      },
      onDesync: (r) => this.desync(r, true),
      onResume: (e) => {
        if (e.seats.length) this.counts.reconnects++;
      },
    });
  }

  /** Whether the host's input seat i has a pad in it (a guest can't be seated over it). */
  hostHeld: (seat: number) => boolean = () => false;

  join(code: string, name: string): void {
    this.leave();
    this.busy = true;
    this.room = code.toUpperCase();
    this.link = this.newLink();
    this.link.join({ name, kind: ROOM_KIND, room: this.room || undefined });
    this.lobbyGuest = new LobbyGuest<LobbyWire, LobbyReq>({
      link: this.link,
      wantEveryMs: 3000,
      onState: (s) => {
        this.lobby = s;
        this.events.onLobby?.(s);
      },
    });
    this.lsGuest = new LockstepGuest<Command, number, MatchSpec>({
      link: this.link,
      codec: commandCodec,
      build: this.opts.build,
      bufferTicks: 1,
      createSim: (spec, info) => this.guestStart(spec, info),
      onLive: () => this.events.onStall?.(null, ""),
      onStall: (s) => this.stall(s),
      onDrop: (e) => {
        this.counts.drops += e.seats.length;
        if (e.mine) this.events.say?.("YOU WERE DROPPED · A CPU DRIVES FOR YOU");
        else this.events.say?.(`${this.label(e.seats)} ${e.reason === "left" ? "LEFT" : "DROPPED"} · A CPU TAKES OVER`);
      },
      onReturn: (e) => this.events.say?.(`${this.label(e.seats)} IS BACK`),
      onDesync: (r) => this.desync(r, false),
      onEnd: (why) => this.guestEnded(why),
      onRefused: (why) => this.fail(why),
    });
  }

  /** Leaves the room (a guest says goodbye first so the host hands its cars to CPUs at once). */
  leave(): void {
    if (this.mode === "guest") this.link.toHost({ t: "bye" });
    if (this.mode === "host" && this.lsHost?.running) this.lsHost.end("host-left");
    this.link.dispose();
    this.stopMatch();
    this.mode = "off";
    this.busy = false;
    this.room = "";
    this.lobby = null;
    this.spec = null;
    this.builtId = -1;
    this.lobbyHost = null;
    this.lsHost = null;
    this.lobbyGuest = null;
    this.lsGuest = null;
    this.remote.clear();
    this.reported.clear();
    this.sentState = "";
    this.paused.clear();
  }

  private fail(why: string): void {
    this.leave();
    this.events.onClosed?.(why.replace(/\s*·\s*/g, ". "));
  }

  // ── per frame ──

  /** Every frame: the link, the lobby and (host) the room meta. Before the game steps. */
  pump(): void {
    if (this.mode === "off" && !this.busy) return;
    const now = this.nowMs();
    this.link.update(now);
    this.link.dispatch(
      (m) => this.lsHost?.receive(m),
      (m) => this.lsGuest?.receive(m),
      (m) => this.lobbyHost?.receive(m),
      (m) => this.lobbyGuest?.receive(m),
      (m) => this.onMessage(m),
    );
    if (this.mode === "host") {
      this.lobbyHost?.update(now);
      const menus = !this.lobby || this.lobby.phase === "setup" || this.lobby.phase === "cars";
      if (menus && now - this.rttAt > 500) {
        this.rttAt = now;
        for (const p of this.link.peers.keys()) {
          const r = this.link.rttOf(p);
          if (r < 0) continue;
          const list = this.rtts.get(p) ?? [];
          list.push(r);
          if (list.length > 20) list.shift();
          this.rtts.set(p, list);
        }
      }
      this.link.meta({
        players: Math.max(1, this.seats.filter(Boolean).length),
        phase: this.lobby && this.lobby.phase !== "setup" && this.lobby.phase !== "cars" ? "match" : "lobby",
      });
    } else if (this.mode === "guest" && !this.running) this.lobbyGuest?.update(now);
  }

  private onMessage(m: NetMsg): void {
    if (m.t === "closed") {
      const why = String(m.reason ?? "");
      if (why === "left") return;
      const inMatch = this.running;
      const text =
        why === "host-left"
          ? inMatch
            ? "THE HOST LEFT. THE BATTLE IS OVER"
            : "THE HOST CLOSED THE ROOM"
          : why === "host-silent"
            ? "THE HOST STOPPED RESPONDING"
            : why === "lost"
              ? "LOST THE CONNECTION TO THE SERVER"
              : why === "refused" || why === "kicked"
                ? this.link.status || "COULDN'T JOIN THE ROOM"
                : "COULDN'T REACH THE SERVER";
      this.fail(text);
      return;
    }
    if (m.t === "hosting") {
      this.mode = "host";
      this.busy = false;
      this.room = this.link.room;
      this.events.onConnected?.();
      return;
    }
    if (m.t === "welcome") {
      this.mode = "guest";
      this.busy = false;
      this.room = this.link.room;
      if (m.again) this.counts.reconnects++;
      else this.events.onConnected?.();
      return;
    }
    if (this.mode === "host") {
      if (m.t === "left") this.peerGone(Number(m.id), false);
      else if (m.t === "from" && (m.msg as NetMsg)?.t === "bye") this.peerGone(Number(m.id), true);
      return;
    }
  }

  private peerGone(peer: number, bye: boolean): void {
    this.rtts.delete(peer);
    for (const [seat, s] of this.seats.entries()) if (s?.peer === peer) this.remote.delete(seat);
    if (!this.running || !this.spec) return;
    const cars = this.spec.peers.flatMap((p, car) => (p === peer ? [car] : []));
    if (bye && cars.length) this.lsHost?.drop(cars, "left");
    else if (cars.length) this.events.say?.(`${this.label(cars)} DISCONNECTED`);
  }

  // ── lobby: host ──

  /** Host, every frame: the menus as they are. Broadcast when they change. */
  hostView(v: HostView): void {
    const lobby = this.lobbyHost;
    if (!lobby) return;
    if (v.phase === "setup" || v.phase === "cars") lobby.setLocal(this.heldLocal());
    const seats = lobby.seats.map((s, i): SeatView | null => {
      if (!s) return null;
      const own = s.peer === 0 ? v.local.get(i) : this.remote.get(i);
      return {
        peer: s.peer,
        name: own?.name ?? "",
        tag: own?.tag ?? null,
        setup: own?.setup ?? null,
        row: own?.row ?? 0,
        ready: own?.ready ?? false,
      };
    });
    const state: LobbyWire = {
      phase: v.phase,
      step: v.step,
      rules: v.rules,
      cheats: v.cheats,
      seats,
      count: v.count === null ? null : Math.ceil(v.count),
      match: v.phase === "loading" || v.phase === "match" || v.phase === "results" ? this.spec : null,
      loaded: [...this.loaded],
    };
    const key = JSON.stringify(state);
    if (key === this.sentState) return;
    this.sentState = key;
    this.lobby = state;
    lobby.change((s) => Object.assign(s, state));
  }

  /** The host's seated input seats (set by the front end each frame). */
  heldLocal: () => number[] = () => [];

  private apply(req: LobbyReq, peer: number, seat: number): boolean {
    if (!req || typeof req !== "object") return false;
    if ("loaded" in req) {
      if (this.spec && req.loaded === this.spec.id && !this.loaded.has(peer)) this.loaded.add(peer);
      this.sentState = "";
      return false;
    }
    if ("seat" in req) {
      if (seat < 0 || this.running) return false;
      const s = cleanSeat(req.seat);
      if (!s) return false;
      this.remote.set(seat, s);
      this.sentState = "";
      return false;
    }
    return false;
  }

  private cleanRemote(): void {
    for (const seat of [...this.remote.keys()]) {
      const s = this.seats[seat];
      if (!s || s.peer === 0) this.remote.delete(seat);
    }
  }

  // ── lobby: guest ──

  /** Guest, every frame (menus): the devices seated here and their car selects. */
  guestView(seated: { handle: string; seat: number }[], local: Map<number, LocalSeat>): void {
    const g = this.lobbyGuest;
    if (!g) return;
    const ids = seated.map((d) => this.devId(d.handle));
    g.setDevices(ids);
    const now = this.nowMs();
    for (const [seat, s] of local) {
      const dev = [...g.mine.entries()].find(([, v]) => v === seat)?.[0];
      if (dev === undefined) continue;
      const key = JSON.stringify(cleanSeat(s));
      // sent on change, and again while the host's state doesn't show it yet (a report can race a re-seat)
      const t = this.lobby?.seats[seat];
      const shown = !!t && JSON.stringify({ name: t.name, setup: t.setup, row: t.row, ready: t.ready }) === key;
      const last = this.reported.get(seat);
      if (last?.key === key && (shown || now - last.at < 500)) continue;
      this.reported.set(seat, { key, at: now });
      g.request(dev, { seat: s });
    }
  }

  /** Guest: the lobby seat given to a device handle (-1: none yet). */
  seatOfHandle(handle: string): number {
    const id = this.devIds.get(handle);
    return id === undefined ? -1 : (this.lobbyGuest?.mine.get(id) ?? -1);
  }

  private devId(handle: string): number {
    let id = this.devIds.get(handle);
    if (id === undefined) this.devIds.set(handle, (id = this.devIds.size));
    return id;
  }

  /** Guest: this machine's arena for the match is up. */
  reportLoaded(): void {
    if (this.mode === "host") {
      this.loaded.add(0);
      this.sentState = "";
    } else if (this.spec && this.lobbyGuest) this.lobbyGuest.request(0, { loaded: this.spec.id });
  }

  // ── the battle ──

  /** Host: the countdown ran out. Builds the spec from the seats (setups in seat order, then CPU cars). */
  prepare(params: (players: PlayerSetup[]) => URLSearchParams): MatchSpec {
    const seats = this.lobby?.seats ?? [];
    const order = seats.flatMap((s, i) => (s?.setup ? [i] : []));
    const p = params(order.map((i) => seats[i]!.setup!));
    const field = Math.max(order.length, Number(p.get("field") ?? 0), order.length + Number(p.get("bots") ?? 0));
    const cars = Array.from({ length: SEATS }, (_, i) => order.indexOf(i));
    const spec: MatchSpec = {
      id: this.nextId++,
      params: p.toString(),
      cars,
      names: Array.from({ length: field }, (_, c) => (c < order.length ? seats[order[c]]!.name : "")),
      peers: Array.from({ length: field }, (_, c) => (c < order.length ? seats[order[c]]!.peer : -1)),
      build: this.opts.build,
    };
    this.spec = spec;
    this.loaded.clear();
    this.loadingAt = this.nowMs();
    this.bots.clear();
    this.sentState = "";
    return spec;
  }

  /** Host: builds the prepared battle here (the loading card, once it's on screen). */
  build(): void {
    if (this.spec) this.buildFor(this.spec);
  }

  /** Guest: the host's lobby says a battle is loading: build it. */
  prepareGuest(spec: MatchSpec): void {
    if (this.builtId === spec.id && this.game.world) return;
    this.spec = spec;
    this.buildFor(spec);
  }

  private buildFor(spec: MatchSpec): void {
    const me = this.me;
    this.builtId = -1;
    this.local = [];
    this.pads = [];
    spec.cars.forEach((car, seat) => {
      if (car >= 0 && spec.peers[car] === me) {
        this.local.push(car);
        this.pads.push(seat);
      }
    });
    this.game.build(spec, this.local, this.pads);
    this.builtId = spec.id;
  }

  /** Host: everyone's arena is up (or the wait is over): start. */
  mayStart(): boolean {
    if (this.mode !== "host" || !this.spec) return this.running;
    if (this.running) return true;
    const peers = new Set(this.spec.peers.filter((p) => p > 0 && this.link.peers.has(p)));
    const all = [...peers].every((p) => this.loaded.has(p));
    if (!all && this.nowMs() - this.loadingAt < LOAD_WAIT_MS) return false;
    this.startHost();
    return true;
  }

  private startHost(): void {
    const spec = this.spec!;
    const seats: SeatSpec[] = spec.peers.map((peer, car) => {
      const name = spec.names[car] || (peer >= 0 ? `P${car + 1}` : "CPU");
      if (peer === 0) return { kind: "local", device: car, name };
      if (peer > 0 && this.link.peers.has(peer)) return { kind: "remote", peer, device: car, name };
      if (peer > 0) this.bots.set(car, this.botFor(car));
      return { kind: "cpu", name };
    });
    this.lobbyHost?.setOpen(false);
    const peers = [...new Set(seats.flatMap((s) => (s.kind === "remote" ? [s.peer] : [])))];
    const rtt = peers.map((p) => {
      const l = [...(this.rtts.get(p) ?? [])].sort((a, b) => a - b);
      return l.length ? l[l.length >> 1] : this.link.rttOf(p);
    });
    this.lsHost!.start(spec, seats, sim(this.game), { delay: this.opts.delay ?? inputDelayTicks(rtt) });
    this.attach();
    this.events.onStarted?.(false);
  }

  private guestStart(spec: MatchSpec, info: GuestStartInfo): LockstepSim<Command> {
    if (info.mathDiffers) console.warn("[net] the host's float math differs from ours (the sim doesn't use it)");
    if (this.builtId !== spec.id || !this.game.world || info.resume) {
      this.spec = spec;
      this.buildFor(spec);
    }
    this.attach();
    this.events.onStarted?.(info.resume);
    const s = sim(this.game);
    return { ...s, step: (cmds) => this.game.step(cmds, this.lsGuestReplaying()) };
  }

  private lsGuestReplaying(): boolean {
    const g = this.lsGuest;
    return !!g && g.top - g.tick > 120;
  }

  private attach(): void {
    this.running = true;
    this.stepAt = -1;
    Object.assign(this.hitches, { n: 0, ms: 0, max: 0 });
    this.paused.clear();
    const self = this;
    this.game.attach({
      update: (now: number) => self.stepFrame(now),
      get alpha() {
        return (self.mode === "host" ? self.lsHost?.alpha : self.lsGuest?.alpha) ?? 1;
      },
    });
  }

  /** Each frame of the battle: this machine's commands in, then lockstep steps as the clock allows. */
  private stepFrame(now: number): void {
    const ls = this.mode === "host" ? this.lsHost : this.lsGuest;
    if (!ls || !this.running) return;
    this.local.forEach((car, k) => {
      const pad = this.pads[k];
      ls.input(car, this.paused.has(pad) ? IDLE : this.game.command(pad));
    });
    const before = ls.tick;
    ls.update(now);
    if (ls.tick === before) return;
    const gap = this.stepAt < 0 ? 0 : now - this.stepAt;
    this.stepAt = now;
    if (gap > TICK_MS * 2.5 && ls.tick > 60) {
      this.hitches.n++;
      this.hitches.ms += gap;
      this.hitches.max = Math.max(this.hitches.max, gap);
    }
  }

  /** Host: ends the battle for everyone (full time -> results, or END MATCH -> the car select). */
  endMatch(): void {
    if (this.mode === "host" && this.lsHost?.running) this.lsHost.end();
    this.stopMatch();
    this.lobbyHost?.setOpen(true);
  }

  private stopMatch(): void {
    if (this.running) this.game.attach(null);
    this.running = false;
    this.paused.clear();
    this.bots.clear();
  }

  private guestEnded(why: string): void {
    this.stopMatch();
    if (why === "ended") this.events.onEnded?.(why);
  }

  private cpuCommand(car: number): Command {
    const bot = this.bots.get(car);
    const w = this.game.world;
    if (bot && w) return bot.command(w);
    return this.game.cpu(car) ?? IDLE;
  }

  private botFor(car: number): Bot {
    const w = this.game.world!;
    return new Bot(car, w, w.spec.seed, 0.7);
  }

  private dropped(cars: number[], why: string): void {
    for (const c of cars) if (this.game.world) this.bots.set(c, this.botFor(c));
    this.counts.drops += cars.length;
    const what = why === "slow" ? "TOO SLOW" : why === "left" ? "LEFT" : "DISCONNECTED";
    this.events.say?.(`${this.label(cars)} ${what} · A CPU TAKES OVER`);
  }

  private label(cars: number[]): string {
    return cars.map((c) => this.spec?.names[c] || `P${c + 1}`).join(", ");
  }

  private stall(s: StallInfo | null): void {
    if (!s) return this.events.onStall?.(null, "");
    this.counts.stalls++;
    if (s.reason === "host") return this.events.onStall?.("WAITING FOR THE HOST...", "THE BATTLE WAITS FOR EVERYONE");
    if (s.reason === "reconnecting") return this.events.onStall?.("RECONNECTING...", "THE OTHERS WAIT FOR YOU");
    const who = s.seats.length ? this.label(s.seats) : s.names.join(", ");
    this.events.onStall?.(
      `${s.reason === "gone" ? "LOST" : "WAITING FOR"} ${who}...`,
      s.dropInMs >= 0 ? `A CPU TAKES OVER IN ${Math.ceil(s.dropInMs / 1000)}` : "",
    );
  }

  private desync(r: DesyncReport, host: boolean): void {
    const who = host && r.seats?.length ? `${this.label(r.seats)} ` : "";
    const line = `${who}OUT OF SYNC${host ? "" : " WITH THE HOST"} AT TICK ${r.tick}: ${r.sections.join(", ").toUpperCase()}`;
    this.counts.desyncs++;
    if (this.counts.desyncs <= 3) console.warn(`[net] ${line}`);
    if (this.counts.reports.length < 20) this.counts.reports.push(line);
    if (this.counts.desyncs <= 3) this.events.onDesync?.(line);
  }

  /** The world hash now (tests). */
  hash(): number {
    return this.game.world ? worldHash(this.game.world) : 0;
  }
}
