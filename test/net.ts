// Online play (src/app/net.ts) over @kindling/net's in-memory relay on a virtual clock: the lobby flow (seats across
// machines, a guest with two pads, setups reported and validated, the host's menus mirrored, a guest leaving frees
// its seats), the loading handshake, a lockstep battle with CPU cars and weapons that ends on the same hash on every
// machine, a guest saying goodbye mid-battle (a CPU takes its car, the others stay in sync), the command codec and
// the deterministic math.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { MemoryNet } from "@kindling/net/memory";
import { Net, type HostView, type LocalSeat, type MatchSpec, type NetGame } from "../src/app/net.ts";
import { TEST_ARENA } from "../src/sim/arenas/test.ts";
import { Bot } from "../src/sim/bot.ts";
import { CAR_IDS } from "../src/sim/cars.ts";
import * as dm from "../src/sim/dmath.ts";
import { packCommand, unpackCommand, worldHash } from "../src/sim/netcode.ts";
import { parseParts } from "../src/sim/parts.ts";
import { parseRules, type Rules as SimRules } from "../src/sim/rules.ts";
import { defaultTuning } from "../src/sim/tuning.ts";
import { IDLE, World, type Command } from "../src/sim/world.ts";
import { cleanSave, defaultPlayer, matchParams, type PlayerSetup } from "../src/ui/setup.ts";
import { TagSession } from "../src/ui/tags.ts";

type Test = (name: string, f: () => void) => void;
type Ok = (c: unknown, msg: string) => void;
type Eq = <T>(a: T, b: T, msg: string) => void;

/** A machine's game: the World from the spec's params (the test arena), scripted drivers. */
class FakeGame implements NetGame {
  world: World | null = null;
  driver: { update(nowMs: number): void; readonly alpha: number } | null = null;
  local: number[] = [];
  pads: number[] = [];
  bots: Bot[] = [];
  steps = 0;
  /** World hash after each tick. */
  hashes: number[] = [];
  build(spec: MatchSpec, local: number[], pads: number[]): void {
    const p = new URLSearchParams(spec.params);
    const { rules, given } = parseRules(p);
    const field = Number(p.get("players")) + Number(p.get("bots") ?? 0);
    const cars = (p.get("cars") ?? "").split(",");
    this.world = new World({
      arena: TEST_ARENA,
      players: Array.from({ length: field }, (_, i) => ({
        team: i,
        car: cars[i],
        parts: parseParts(p.get("parts")?.split(",")[i]),
      })),
      seed: Number(p.get("seed")),
      tuning: defaultTuning(),
      startWeapon: "rocket",
      rules: Object.fromEntries(given.map((k) => [k, rules[k as keyof SimRules]])),
    });
    this.bots = this.world.cars.map((c) => new Bot(c.id, this.world!, 3));
    this.local = local;
    this.pads = pads;
    this.steps = 0;
    this.hashes = [];
  }
  step(cmds: Command[]): void {
    this.world!.step(cmds);
    this.steps++;
    this.hashes.push(worldHash(this.world!));
  }
  command(pad: number): Command {
    const w = this.world!;
    const car = this.local[this.pads.indexOf(pad)];
    const t = w.tick;
    // a human-ish driver: full throttle, weaving, firing in bursts, wings now and then
    return {
      ...IDLE,
      throttle: 1,
      steer: Math.sin(t / 40 + car) * 0.8,
      fire: t % 50 < 20,
      wings: t % 300 > 280,
      drop: t % 400 === 399,
    };
  }
  cpu(car: number): Command | null {
    return this.bots[car]?.command(this.world!) ?? null;
  }
  attach(d: { update(nowMs: number): void; readonly alpha: number } | null): void {
    this.driver = d;
  }
}

interface Machine {
  net: Net;
  game: FakeGame;
  /** Seated input seats (host) / device handles (guest). */
  pads: string[];
  /** Car select per seat (this machine's). */
  setups: Map<number, LocalSeat>;
}

const RULES = () => ({
  ...cleanSave(null).rules,
  arena: "test",
  kills: 30,
  bots: 1,
  mutators: { meteors: "light", roulette: 20 },
});

export function netTests(test: Test, ok: Ok, eq: Eq): void {
  const setup = () => {
    const mem = new MemoryNet({ seed: 3, latencyMs: [10, 30] });
    const mk = (cid: string): Machine => {
      const game = new FakeGame();
      const net = new Net(game, {
        build: "t1",
        cid,
        url: "mem://relay/net/ws",
        socket: mem.socket,
        now: mem.clock,
        autoUpdateMs: 0,
      });
      return { net, game, pads: [], setups: new Map() };
    };
    const host = mk("host");
    const guests: Machine[] = [];
    let phase: HostView["phase"] = "setup";
    const rules = RULES();
    const frame = () => {
      mem.advance(16);
      for (const m of [host, ...guests]) {
        m.net.pump();
        if (m === host) {
          m.net.heldLocal = () => m.pads.map(Number);
          m.net.hostView({
            phase,
            step: "rules",
            rules,
            cheats: cleanSave(null).cheats,
            count: null,
            local: m.setups,
          });
        } else if (!m.net.running)
          m.net.guestView(
            m.pads.map((h, k) => ({ handle: h, seat: k })),
            m.setups,
          );
        m.game.driver?.update(mem.now);
      }
    };
    const until = (f: () => boolean, ms: number, what: string) => {
      const end = mem.now + ms;
      while (!f()) {
        if (mem.now > end) throw new Error(`timed out: ${what}`);
        frame();
      }
    };
    host.net.host("HOST");
    until(() => host.net.isHost && host.net.room !== "", 2000, "room");
    const addGuest = (cid: string, pads: string[]) => {
      const g = mk(cid);
      g.pads = pads;
      guests.push(g);
      g.net.join(host.net.room, cid.toUpperCase());
      until(() => g.net.isGuest, 3000, `${cid} joined`);
      return g;
    };
    return {
      mem,
      host,
      guests,
      addGuest,
      frame,
      until,
      rules,
      setPhase: (p: HostView["phase"]) => (phase = p),
    };
  };

  test("online lobby: seats across machines, setups reported and validated, the host's menus mirrored", () => {
    const L = setup();
    L.host.pads = ["0"];
    const a = L.addGuest("a", ["kbd-left"]);
    const b = L.addGuest("b", ["pad-1", "pad-2"]);
    L.until(() => L.host.net.seats.filter(Boolean).length === 4, 3000, "four seats");
    L.until(() => b.net.seats.filter((s) => s?.peer === b.net.me).length === 2, 3000, "guest sees its seats");
    const seats = L.host.net.seats;
    eq(seats[0]?.peer, 0, "the host's pad keeps its seat");
    ok(
      seats.slice(1).every((s) => s && s.peer !== 0),
      "guests fill the rest",
    );
    eq(b.net.seats.filter((s) => s?.peer === b.net.me).length, 2, "a guest with two pads holds two seats");
    const aSeat = a.net.seatOfHandle("kbd-left");
    ok(aSeat > 0, "the guest knows its seat");
    // the guest's car select reaches the host, a bad car id is cleaned on the way
    a.setups.set(aSeat, {
      name: "kay!",
      tag: "t-kay",
      setup: { ...defaultPlayer(1), car: "hovercraft" },
      row: 3,
      ready: true,
    });
    L.until(() => L.host.net.lobby?.seats[aSeat]?.name === "KAY", 2000, "report");
    const got = L.host.net.lobby!.seats[aSeat]!;
    ok(CAR_IDS.includes(got.setup!.car), "bad car id replaced");
    eq(got.row, 3, "row");
    eq(got.ready, true, "ready");
    eq(got.tag, "t-kay", "the tag's id travels with its name (cleaned like a tag name: KAY)");
    // the host's rules reach the guests
    L.rules.kills = 25;
    L.until(() => b.net.lobby?.rules.kills === 25, 2000, "rules mirrored");
    eq(b.net.lobby?.seats[aSeat]?.name, "KAY", "guests see each other's seats");
    // a guest leaving frees its seats for the next one
    b.net.leave();
    L.guests.splice(L.guests.indexOf(b), 1);
    L.until(() => L.host.net.seats.filter(Boolean).length === 2, 3000, "seats freed");
    const c = L.addGuest("c", ["pad-9"]);
    L.until(() => c.net.seatOfHandle("pad-9") >= 0, 3000, "new guest seated");
    for (const m of [L.host, ...L.guests]) m.net.leave();
  });

  test("online battle: loading handshake, lockstep with CPU cars and weapons, same hash everywhere; a guest leaves", () => {
    const L = setup();
    L.host.pads = ["0"];
    const a = L.addGuest("a", ["kbd-left"]);
    const b = L.addGuest("b", ["pad-1"]);
    L.until(() => a.net.seatOfHandle("kbd-left") > 0 && b.net.seatOfHandle("pad-1") > 0, 3000, "guests seated");
    const report = (m: Machine, seat: number, car: string, name: string) =>
      m.setups.set(seat, {
        name,
        tag: name ? `t-${name}` : null,
        setup: { ...defaultPlayer(seat), car },
        row: 0,
        ready: true,
      });
    report(L.host, 0, "vortex", "ACE");
    report(a, a.net.seatOfHandle("kbd-left"), "stomper", "KAY");
    report(b, b.net.seatOfHandle("pad-1"), "glider", "");
    L.until(() => (L.host.net.lobby?.seats.filter((s) => s?.ready).length ?? 0) === 3, 3000, "all ready");
    L.setPhase("loading");
    const spec = L.host.net.prepare((players: PlayerSetup[]) =>
      matchParams(players, L.rules, cleanSave(null).cheats, 4242),
    );
    L.host.net.build();
    eq(spec.peers.length, 4, "three humans and a CPU");
    eq(spec.peers[3], -1, "the CPU car");
    eq(spec.names.join(","), "ACE,KAY,,", "each driver's tag name in car order (a guest driver and the CPU: none)");
    L.until(() => a.net.lobby?.match?.id === spec.id && b.net.lobby?.match?.id === spec.id, 2000, "spec mirrored");
    for (const g of [a, b]) {
      g.net.prepareGuest(g.net.lobby!.match!);
      ok(g.game.world && g.game.local.length === 1, "a guest builds its world with its one car");
      eq(g.net.spec?.names.join(","), "ACE,KAY,,", "every machine gets the names");
      // what each machine shows: its own tag for its own car, the others' tags as sent, P-numbers / CPU otherwise
      const tags = new TagSession(null);
      tags.lineup = [null, null, null];
      tags.remote = g.net.spec!.names.map((n, car) => (g.game.local.includes(car) ? null : n || null));
      eq(tags.names(3, 4).join(","), g === a ? "ACE,P2,P3,CPU 1" : "ACE,KAY,P3,CPU 1", "names on a guest");
      eq(tags.book.ids().length, 0, "no stand-in tags made for other machines' drivers");
    }
    ok(!L.host.net.mayStart(), "the host waits for the guests' arenas");
    a.net.reportLoaded();
    L.until(() => L.host.net.lobby?.loaded.includes(a.net.me) ?? false, 2000, "a loaded");
    ok(!L.host.net.mayStart(), "still one to go");
    b.net.reportLoaded();
    L.until(() => L.host.net.mayStart(), 2000, "start");
    L.setPhase("match");
    L.until(() => a.net.running && b.net.running, 2000, "guests running");
    L.until(() => (b.game.world?.tick ?? 0) >= 900, 40000, "900 ticks");
    const delay = L.host.net.stats.delay;
    ok(delay >= 2 && delay <= 12, `input delay ${delay} ticks`);
    const w = L.host.game.world!;
    ok(w.cars.some((c) => c.kills + c.deaths > 0) || w.shots.length > 0, "weapons fired and something happened");
    b.net.leave();
    L.guests.splice(L.guests.indexOf(b), 1);
    L.until(() => L.host.net.stats.drops >= 1, 3000, "the leaver's car to a CPU");
    L.until(() => (a.game.world?.tick ?? 0) >= 1500, 40000, "1500 ticks");
    L.host.net.endMatch();
    L.until(() => !a.net.running, 3000, "the guest ends");
    const ha = a.game.hashes;
    const hh = L.host.game.hashes;
    ok(ha.length > 1490 && hh.length >= ha.length, `ticks: host ${hh.length}, guest ${ha.length}`);
    eq(
      ha.findIndex((h, t) => h !== hh[t]),
      -1,
      "the same world hash on host and guest every tick",
    );
    eq(a.net.stats.desyncs + L.host.net.stats.desyncs, 0, "no desync reported");
    ok(a.net.stats.hashChecks > 1000, `per-tick hash checks (${a.net.stats.hashChecks})`);
    for (const m of [L.host, ...L.guests]) m.net.leave();
  });

  test("online: a desync is caught on the tick it happens and names the section", () => {
    const L = setup();
    L.host.pads = ["0"];
    const a = L.addGuest("a", ["kbd-left"]);
    L.until(() => a.net.seatOfHandle("kbd-left") > 0, 3000, "seated");
    L.host.setups.set(0, { name: "", tag: null, setup: defaultPlayer(0), row: 0, ready: true });
    a.setups.set(1, { name: "", tag: null, setup: defaultPlayer(1), row: 0, ready: true });
    L.until(() => (L.host.net.lobby?.seats.filter((s) => s?.ready).length ?? 0) === 2, 3000, "ready");
    L.setPhase("loading");
    L.host.net.prepare((players) => matchParams(players, { ...L.rules, bots: 0 }, cleanSave(null).cheats, 9));
    L.host.net.build();
    L.until(() => !!a.net.lobby?.match, 2000, "spec");
    a.net.prepareGuest(a.net.lobby!.match!);
    a.net.reportLoaded();
    L.until(() => L.host.net.mayStart() && a.net.running, 3000, "start");
    L.until(() => (a.game.world?.tick ?? 0) >= 120, 10000, "120 ticks");
    const at = a.game.world!.tick;
    a.game.world!.cars[1].hp -= 1;
    L.until(() => a.net.stats.desyncs > 0, 2000, "desync seen");
    const line = a.net.stats.reports[0] ?? "";
    ok(line.includes("CARS") && !line.includes("SHOTS"), `the section: ${line}`);
    ok(Number(/TICK (\d+)/.exec(line)?.[1]) <= at + 2, `caught at once (${line}, tampered at ${at})`);
    L.until(() => L.host.net.stats.desyncs > 0, 2000, "the host hears of it");
    for (const m of [L.host, ...L.guests]) m.net.leave();
  });

  test("online: commands pack into one integer and back (thousandths)", () => {
    const c: Command = {
      steer: -0.4567,
      throttle: 0.999,
      brake: 0.25,
      pitch: 1,
      handbrake: true,
      wings: false,
      fire: true,
      drop: true,
    };
    const n = packCommand(c);
    ok(Number.isSafeInteger(n), "safe integer");
    const u = unpackCommand(n);
    eq(u.steer, -0.457, "steer");
    eq(u.throttle, 0.999, "throttle");
    eq(u.brake, 0.25, "brake");
    eq(u.pitch, 1, "pitch");
    ok(u.handbrake && !u.wings && u.fire && u.drop, "buttons");
    eq(packCommand(unpackCommand(packCommand(IDLE))), packCommand(IDLE), "idle round trip");
  });

  test("the sim calls no engine-dependent Math (sin, cos, pow...: src/sim/dmath.ts has them)", () => {
    const dir = new URL("../src/sim", import.meta.url).pathname;
    const walk = (d: string): string[] =>
      readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : [join(d, f)]));
    const bad = walk(dir)
      .filter((f) => f.endsWith(".ts") && !f.endsWith("dmath.ts"))
      .flatMap((f) =>
        readFileSync(f, "utf8")
          .split("\n")
          .flatMap((l, i) =>
            /Math\.(sin|cos|tan|atan2?|asin|acos|exp|expm1|pow|hypot|log\w*|cbrt|sinh|cosh|tanh|random)\(/.test(l)
              ? [`${f.slice(dir.length + 1)}:${i + 1}`]
              : [],
          ),
      );
    eq(bad.join(" "), "", "use dm.* from src/sim/dmath.ts");
  });

  test("dmath: the sim's sin / cos / atan2 / acos / exp match V8's Math bit for bit", () => {
    let bad = 0;
    for (let i = 0; i < 20000; i++) {
      const x = (i - 10000) * 0.0137;
      const y = ((i * 7919) % 2000) / 100 - 10;
      if (!Object.is(dm.sin(x), Math.sin(x)) || !Object.is(dm.cos(x), Math.cos(x))) bad++;
      if (!Object.is(dm.atan2(y, x), Math.atan2(y, x)) || !Object.is(dm.hypot(x, y), Math.hypot(x, y))) bad++;
      const c = Math.max(-1, Math.min(1, x / 140));
      if (!Object.is(dm.acos(c), Math.acos(c)) || !Object.is(dm.exp(x / 20), Math.exp(x / 20))) bad++;
      const p = dm.pow(Math.abs(y) / 10, 1.6);
      if (Math.abs(p - Math.pow(Math.abs(y) / 10, 1.6)) > 1e-15) bad++;
    }
    eq(bad, 0, "mismatches");
  });
}
