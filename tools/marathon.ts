// Many matches in one page (docs/deploy.md): what a match leaves behind has to serve the next one. Plays short battles
// back to back through the real menus with emulated Switch Pro pads: rematches, other arenas (all nine, and A, B, A),
// other cars, 1 to 4 players with CPU cars in the empty seats, then the same for a host and a guest in an online room.
// Per match: the time on the loading card, JS heap, GPU textures and buffers, workers alive. Fails on a battle that
// does not start, a page error, an unhandled rejection, a console error, a lost WebGL context or memory that climbs.
// Usage: node --experimental-transform-types tools/marathon.ts [url] [--matches=8] [--online=2] [--secs=2] (of battle
//        before it is ended) [--seed=1] [--players=N] (always N; else 1 to 4 in turn) [--quality=high] [--verbose] [--angle=gl] (Chromium's
//        desktop default, which compiles shaders in parallel; vulkan otherwise) [--firefox] [--chrome=--a-flag,--another] (default url https://fsf.couchbox.games/)
import { firefox, type Browser, type Page } from "playwright-core";
import { launchBrowser } from "./lib/capture.ts";
import { heavy } from "./lib/queue.ts";
import { PROBE } from "./lib/loadprobe.ts";

const arg = (k: string, d: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const url = process.argv.slice(2).find((a) => !a.startsWith("--")) ?? "https://fsf.couchbox.games/";
const MATCHES = Number(arg("matches", "8"));
const ONLINE = Number(arg("online", "2"));
const SECS = Number(arg("secs", "2"));
const QUALITY = arg("quality", "high");
const VERBOSE = process.argv.includes("--verbose");
/** Longer than this on the loading card is a hang (it holds for 1.6 s; the slowest arena takes about 3). */
const STUCK_MS = 30000;
const ARENAS = [
  "stadium",
  "melee",
  "tundra",
  "atomic",
  "downtown",
  "plaza",
  "roadkill",
  "dungeon",
  "hirise",
  "station",
];

// standard-mapping button indices; a Switch pad's A is the east button, its B the south one
const A = 1,
  B = 0,
  START = 9,
  DOWN = 13,
  RIGHT = 15;

let rnd = Number(arg("seed", "1"));
const random = () => {
  rnd = (rnd * 1103515245 + 12345) % 2147483648;
  return rnd / 2147483648;
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const t0 = Date.now();
const log = (s: string) => console.log(`[${((Date.now() - t0) / 1000).toFixed(0).padStart(4)}] ${s}`);
const errors: string[] = [];

const INIT = (quality: string) => `(() => {
  try {
    const k = "rushbattle.save.v1", s = JSON.parse(localStorage.getItem(k) ?? "null") ?? { v: 2 };
    s.settings = { ...s.settings, quality: ${JSON.stringify(quality)} };
    s.rules = { ...s.rules, kills: 1 };
    localStorage.setItem(k, JSON.stringify(s));
  } catch {}
  window.__pads = [0, 1, 2, 3].map((i) => ({ id: "Pro Controller (STANDARD GAMEPAD Vendor: 057e Product: 2009) " + i,
    index: i, connected: true, mapping: "standard", axes: [0, 0, 0, 0], timestamp: 0,
    buttons: Array.from({ length: 17 }, () => ({ value: 0, pressed: false, touched: false })) }));
  navigator.getGamepads = () => window.__pads;
  const M = (window.__marathon = { workers: 0 });
  addEventListener("unhandledrejection", (e) => console.error("unhandled rejection: " + (e.reason?.stack ?? e.reason)));
  addEventListener("webglcontextlost", () => console.error("webgl context lost"), true);
  const W = window.Worker;
  window.Worker = class extends W {
    constructor(...a) { super(...a); M.workers++; }
    terminate() { if (!this.__off) M.workers--; this.__off = true; super.terminate(); }
  };
})();`;

/* eslint-disable @typescript-eslint/no-explicit-any */
class Player {
  /** Pads that are in a seat. */
  seated = 0;
  mem: { arena: string; heap: number; tex: number; buf: number }[] = [];

  constructor(
    readonly name: string,
    readonly page: Page,
  ) {}

  static async open(browser: Browser, name: string, menu: string): Promise<Player> {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    await ctx.addInitScript(INIT(QUALITY));
    await ctx.addInitScript(PROBE);
    const page = await ctx.newPage();
    page.on("pageerror", (e) => errors.push(`${name}: pageerror: ${e.stack ?? e}`));
    page.on("console", (m) => {
      if (m.type() === "error") errors.push(`${name}: console: ${m.text()}`);
      if (VERBOSE || m.type() === "error" || m.type() === "warning") log(`${name}: ${m.type()}: ${m.text()}`);
    });
    await page.goto(new URL(`play?menu=${menu}`, url).href);
    await page.waitForFunction(() => !document.getElementById("boot"), null, { timeout: 90000 });
    return new Player(name, page);
  }

  eval<T>(js: string): Promise<T> {
    return this.page.evaluate(js) as Promise<T>;
  }

  screen(): Promise<string> {
    return this.eval("fe.current");
  }

  async hold(pad: number, button: number, on: boolean): Promise<void> {
    await this.eval(`__pads[${pad}].buttons[${button}] = { value: ${on ? 1 : 0}, pressed: ${on} }`);
  }

  async press(pad: number, button: number): Promise<void> {
    await this.hold(pad, button, true);
    await sleep(70);
    await this.hold(pad, button, false);
    await sleep(70);
  }

  async wait(js: string, what: string, ms = 20000): Promise<void> {
    await this.page.waitForFunction(js, null, { timeout: ms }).catch(async () => {
      throw new Error(`${this.name}: ${what}: not after ${ms / 1000} s\n${await this.state()}`);
    });
  }

  /** Presses until it is so (a press during a transition may not count). */
  async until(js: string, what: string, act: () => Promise<void>, times = 30): Promise<void> {
    for (let k = 0; k < times; k++) {
      if (await this.eval(`!!(${js})`)) return;
      await act();
    }
    throw new Error(`${this.name}: ${what}: not after ${times} presses\n${await this.state()}`);
  }

  state(): Promise<string> {
    return this.eval(`JSON.stringify({ screen: fe.current, overlay: fe.overlay, mode: rb.mode, paused: rb.paused,
      card: (({ t, ready, started, visit }) => ({ t, ready, started, visit }))(fe.screens.loading),
      time: rb.world?.time, arena: fe.save.rules.arena, seats: fe.input.seatMap(), running: net.net.running,
      workers: __marathon.workers, lost: rb.renderer.gl.getContext().isContextLost() })`);
  }

  /** The stage and the match card. */
  async setup(arena: string): Promise<void> {
    await this.until(`fe.save.rules.arena === "${arena}"`, `picks ${arena}`, () => this.press(0, DOWN));
    await this.until(`fe.screens.setup.flow.step === "rules"`, "the match card", () => this.press(0, A));
    await this.eval("fe.save.rules.kills = 1");
    // (A changes the row it is on; Start goes on from any)
    await this.until(`fe.current === "cars"`, "the car select", () => this.press(0, START));
  }

  /** The car select: seats this many pads, maybe other cars, all locked in. */
  async cars(players: number, change: boolean): Promise<void> {
    const joined = (i: number) => `fe.screens.cars.state.seats[${i}].joined`;
    for (let i = 3; i >= players; i--)
      await this.until(`!${joined(i)}`, `seat ${i + 1} leaves`, () => this.press(i, B));
    for (let i = 0; i < players; i++) await this.until(joined(i), `seat ${i + 1} joins`, () => this.press(i, A));
    if (change)
      for (let i = 0; i < players; i++) for (let k = Math.floor(random() * 4); k >= 0; k--) await this.press(i, RIGHT);
    await this.lock(players);
  }

  async lock(players: number): Promise<void> {
    for (let i = 0; i < players; i++)
      await this.until(
        `fe.current !== "cars" || fe.screens.cars.state.seats[${i}].ready`,
        `pad ${i + 1} locks in`,
        () => this.press(i, A),
      );
  }

  /** From the loading card to a running battle; returns the time on the card (s). */
  async loads(): Promise<number> {
    await this.wait(`fe.current === "loading" || fe.current === "match"`, "the loading card");
    const from = Date.now();
    await this.wait(`fe.current === "match"`, "the battle after the loading card", STUCK_MS);
    const secs = (Date.now() - from) / 1000;
    const at = await this.eval<number>("rb.world.time");
    await this.wait(`rb.world.time > ${at} + 0.3`, "the battle runs", STUCK_MS);
    return secs;
  }

  /** Somebody scores the last point; full time. */
  async finish(): Promise<void> {
    await this.eval(`(() => { const w = rb.world, hit = () => {
      if (w.over || rb.world !== w) return;
      const c = w.cars[1];
      if (c.alive) { c.shieldUntil = 0; w.damage(c, 1e5, 0, "rocket", c.body.pos); }
      setTimeout(hit, 100);
    }; hit(); })()`);
    await this.wait(`fe.current === "results"`, "full time", 40000);
    await sleep(900);
  }

  async measure(arena: string): Promise<string> {
    if (!FIREFOX) {
      const cdp = await this.page.context().newCDPSession(this.page);
      await cdp.send("HeapProfiler.collectGarbage");
      await cdp.detach();
    }
    const m = await this.eval<{ heap: number; tex: number; buf: number; workers: number }>(
      `(() => { const g = __probe.gpu(); return { heap: Math.round((performance.memory?.usedJSHeapSize ?? 0) / 1e6),
        tex: Math.round(g.texMB), buf: Math.round(g.bufMB), workers: __marathon.workers }; })()`,
    );
    this.mem.push({ arena, ...m });
    return `heap ${m.heap} MB, textures ${m.tex} MB, buffers ${m.buf} MB, ${m.workers} workers`;
  }

  /** The results' menu: 0 rematch, 1 change cars, 2 change arena. */
  async results(item: number): Promise<void> {
    await this.until(`fe.screens.results.menu.index === ${item}`, "the results' menu", () => this.press(0, DOWN));
    await this.until(`fe.current !== "results"`, "leaves the results", () => this.press(0, A));
  }

  /** Memory of the last matches against the first ones in the same arenas. */
  climbs(): void {
    const first = new Map<string, { heap: number; tex: number; buf: number }>();
    for (const [k, m] of this.mem.entries()) {
      const f = first.get(m.arena);
      if (!f) first.set(m.arena, m);
      // (the CPU cars are random, 28 MB of textures a body)
      else if (m.heap > f.heap + 60 || m.tex > f.tex + 130 || m.buf > f.buf + 30)
        errors.push(
          `${this.name}: memory climbs: ${m.arena} heap ${f.heap} -> ${m.heap}, textures ${f.tex} -> ${m.tex}, buffers ${f.buf} -> ${m.buf} MB (match ${k + 1})`,
        );
    }
  }
}

interface Plan {
  arena: string;
  how: "first" | "rematch" | "cars" | "arena";
  players: number;
}
/** --players=2: always this many. */
const SEATS = Number(arg("players", "0"));
/** What a player would do: every arena in turn, and in between a rematch, other cars, or there and back again. */
function plan(n: number, most: number): Plan[] {
  const out: Plan[] = [];
  const from = Math.floor(random() * ARENAS.length);
  let next = 0,
    turn = 0;
  // (big steps down: a match with fewer views than the last one)
  const others = () => SEATS || Math.min(most, [2, 4, 1, 3][turn++ % 4]);
  let players = others();
  const arena = (k: number) => ARENAS[(from + k * 2) % ARENAS.length];
  while (out.length < n) {
    const last = out[out.length - 1];
    const k = out.length;
    if (!last) out.push({ arena: arena(next++), how: "first", players });
    else if (k % 4 === 2) out.push({ ...last, how: "rematch" });
    else if (k % 7 === 5) out.push({ ...last, how: "cars", players: (players = others()) });
    else if (k % 5 === 4 && out.length > 2) out.push({ arena: out[k - 3].arena, how: "arena", players });
    else out.push({ arena: arena(next++), how: "arena", players: (players = others()) });
  }
  return out;
}

const FIREFOX = process.argv.includes("--firefox");
/** The installed Firefox, over WebDriver BiDi. */
async function launchFirefox(): Promise<Browser> {
  await heavy("marathon --firefox", { gpu: true });
  return firefox.launch({
    channel: "moz-firefox",
    executablePath: process.env.FIREFOX ?? "/usr/bin/firefox",
    firefoxUserPrefs: { "webgl.force-enabled": true, "media.volume_scale": "0.0" },
  });
}
const launchChromium = () =>
  launchBrowser({
    args: [
      `--use-angle=${arg("angle", "vulkan")}`,
      ...(arg("angle", "vulkan") === "vulkan" ? ["--enable-features=Vulkan"] : []),
      "--ignore-gpu-blocklist",
      "--mute-audio",
      "--enable-precise-memory-info",
      "--disable-background-timer-throttling",
      "--disable-renderer-backgrounding",
      "--disable-backgrounding-occluded-windows",
      ...arg("chrome", "").split(",").filter(Boolean),
    ],
  });
const browser = await (FIREFOX ? launchFirefox() : launchChromium());

async function offline(): Promise<void> {
  const p = await Player.open(browser, "local", "title");
  await p.until(`fe.current === "main"`, "past the title", () => p.press(0, A));
  await p.until(`fe.current === "setup"`, "the setup", () => p.press(0, A));
  for (const [k, m] of plan(MATCHES, 4).entries()) {
    if (m.how !== "first") await p.results(m.how === "rematch" ? 0 : m.how === "cars" ? 1 : 2);
    if (m.how === "first" || m.how === "arena") await p.setup(m.arena);
    if (m.how !== "rematch") await p.cars(m.players, k % 2 === 1);
    const secs = await p.loads();
    await p.hold(0, 7, true);
    await sleep(SECS * 1000);
    await p.hold(0, 7, false);
    log(
      `match ${k + 1}: ${m.arena} (${m.how}, ${m.players}P): ${secs.toFixed(1)} s on the card, ${await p.measure(m.arena)}`,
    );
    await p.finish();
  }
  p.climbs();
  await p.page.context().close();
}

async function online(): Promise<void> {
  const host = await Player.open(browser, "host", "online");
  const guest = await Player.open(browser, "guest", "online");
  const all = [host, guest];
  await host.until(`fe.current === "setup"`, "opens a room", async () => {
    await host.press(0, A);
    await sleep(400);
  });
  await guest.press(0, A);
  await guest.eval(`net.join(${JSON.stringify(await host.eval("net.net.room"))})`);
  await guest.wait(`fe.current === "setup"`, "in the room");
  for (const [k, m] of plan(ONLINE, 1).entries()) {
    if (m.how !== "first") await host.results(m.how === "rematch" ? 0 : m.how === "cars" ? 1 : 2);
    if (m.how === "first" || m.how === "arena") await host.setup(m.arena);
    if (m.how !== "rematch") {
      for (const p of all) {
        await p.wait(`fe.current === "cars"`, "the car select");
        // (its pad sits in the seat the host gave it)
        const mine = `[0, 1, 2, 3].filter((i) => fe.input.seated(i) && !net.remoteSeat(i))`;
        await p.until(`${mine}.some((i) => fe.screens.cars.state.seats[i].joined)`, "joins", () => p.press(0, A));
      }
      for (const p of all) await p.wait("fe.screens.cars.state.joined().length === 2", "both on the car select");
      for (const p of all)
        await p.until(
          `fe.current !== "cars" || [0, 1, 2, 3].some((i) => fe.input.seated(i) && !net.remoteSeat(i) && fe.screens.cars.state.seats[i].ready)`,
          "locks in",
          () => p.press(0, A),
        );
    }
    const secs = await Promise.all(all.map((p) => p.loads()));
    await sleep(SECS * 1000);
    for (const [i, p] of all.entries())
      log(
        `online ${k + 1}: ${m.arena} (${m.how}), ${p.name}: ${secs[i].toFixed(1)} s on the card, ${await p.measure(m.arena)}`,
      );
    // (a car hurt on one machine only is a desync: the drivers have to do it, so the clock runs out on both instead)
    const at = Math.max(...(await Promise.all(all.map((p) => p.eval<number>("rb.world.tick"))))) + 90;
    for (const p of all)
      await p.eval(`(() => { const w = rb.world, step = w.step.bind(w);
        w.step = (c) => { if (w.tick === ${at}) { const v = w.cars[1]; v.shieldUntil = 0; w.damage(v, 1e5, 0, "rocket", v.body.pos); } step(c); }; })()`);
    for (const p of all) await p.wait(`fe.current === "results"`, "full time", 60000);
    const bad = await guest.eval<number>("net.net.stats.desyncs");
    if (bad) errors.push(`online ${k + 1}: ${bad} desyncs`);
    await sleep(900);
  }
  for (const p of all) p.climbs();
  for (const p of all) await p.page.context().close();
}

try {
  if (MATCHES) await offline();
  if (ONLINE) await online();
} catch (e) {
  errors.push(String((e as Error).message ?? e));
} finally {
  await browser.close();
}
for (const e of errors) console.log(e);
console.log(errors.length ? "MARATHON FAILED" : `marathon ok (${MATCHES} matches, ${ONLINE} online)`);
process.exitCode = errors.length ? 1 : 0;
