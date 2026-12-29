// Headless online test (docs/decisions.md "Online"): a host and one or two guests (separate browser contexts: separate
// saves) on the running dev server, through the real menus with the keyboard: the host opens ONLINE > HOST, guests
// ONLINE > JOIN and type the room code; the host sets the rules (a CPU car, mutators: random spawn weapons, infinite
// ammo, the roulette, heavy meteors), confirms the stage and the match card; every machine's keyboard halves join the
// car select (the host plays two split-screen, each guest one) and lock in; a full battle to 2 points with every
// driver mashing gas / steer / fire; then everyone at full time. Asserts: every machine won on the same tick with
// the same world hash, scores and winner; guests checked hashes every tick and none desynced; no stalls past the
// start; no console errors. Measures the input latency (key down -> the tick that applies it) online on the host and
// a guest, and offline for comparison. Screenshots in runs/online/.
// The test runs its own Vite server (no HMR, no file watching: other agents' edits can't reload its pages) with its
// own relay, unless --base points at one.
// --scenes: with the broadcast's scenes on (src/ui/scenes.ts), which a driven page doesn't get by itself.
// Usage: node --experimental-transform-types tools/online-test.ts [--guests=1|2] [--base=http://localhost:5230]
//        [--arena=N] (steps down the stage list) [--kills=2] [--delay=N] [--max=240] (seconds of battle before giving up) [--drop] (in the rematch the last
//        guest's tab closes: WAITING on the host, a CPU after 10 s, the battle goes on)
import { type Browser, type Page } from "playwright-core";
import { launchBrowser } from "./lib/capture.ts";
import { mkdirSync } from "node:fs";
import { createServer, type ViteDevServer } from "vite";

const arg = (k: string, d: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
let vite: ViteDevServer | null = null;
if (!arg("base", "")) {
  vite = await createServer({
    configFile: "vite.config.ts",
    cacheDir: "node_modules/.vite-online",
    logLevel: "warn",
    server: { port: 5239, strictPort: false, hmr: false, watch: null, host: "127.0.0.1" },
  });
  await vite.listen();
}
const BASE = (arg("base", "") || (vite?.resolvedUrls?.local[0] ?? "http://127.0.0.1:5239/")).replace(/\/+$/, "");
const GUESTS = Number(arg("guests", "1"));
const KILLS = Number(arg("kills", "2"));
const DELAY = arg("delay", "");
const MAX = Number(arg("max", "240"));
const DROP = process.argv.includes("--drop");
const SCENES = process.argv.includes("--scenes");
const OUT = "runs/online";
mkdirSync(OUT, { recursive: true });

const log = (...a: unknown[]) => console.log(`[${new Date().toISOString().slice(11, 19)}]`, ...a);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const failures: string[] = [];
const clients: Client[] = [];
const check = (ok: boolean, what: string) => {
  if (!ok) failures.push(what);
  log(ok ? "ok  " : "FAIL", what);
};

interface Client {
  name: string;
  page: Page;
  errors: string[];
  tagsBefore?: number;
  /** Keyboard halves this machine plays: "R" (arrows, Enter, . fire), "L" (WASD, F). */
  halves: ("L" | "R")[];
}

const KEYS = {
  R: { gas: "ArrowUp", left: "ArrowLeft", right: "ArrowRight", ok: "Enter", fire: "Period" },
  L: { gas: "KeyW", left: "KeyA", right: "KeyD", ok: "KeyF", fire: "KeyJ" },
};

const tap = async (p: Page, key: string, ms = 70) => {
  await p.keyboard.down(key);
  await sleep(ms);
  await p.keyboard.up(key);
  await sleep(90);
};

/* eslint-disable @typescript-eslint/no-explicit-any */
const W = (p: Page, f: string) => p.evaluate(f);

async function open(browser: Browser, name: string, halves: ("L" | "R")[]): Promise<Client> {
  const ctx = await browser.newContext({ viewport: { width: 960, height: 540 } });
  // low quality: three WebGL pages in one headless browser
  await ctx.addInitScript(() => {
    try {
      const k = "rushbattle.save.v1";
      const s = JSON.parse(localStorage.getItem(k) ?? "null") ?? { v: 1 };
      s.settings = { quality: "low", fullscreen: false, master: 0, sfx: 0, music: 0 };
      localStorage.setItem(k, JSON.stringify(s));
    } catch {
      /* first visit */
    }
  });
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(`pageerror: ${e}`));
  page.on("console", (m) => {
    const t = m.text();
    if (m.type() === "error" && !/favicon|AudioContext|autoplay/i.test(t)) errors.push(`console: ${t}`);
    if (/\[net\]/.test(t)) log(`${name}:`, t);
  });
  await page.goto(`${BASE}/?menu=online${DELAY ? `&delay=${DELAY}` : ""}${SCENES ? "&scenes" : ""}`);
  await page.waitForFunction(() => (window as any).fe?.current === "online" && !document.getElementById("boot"), null, {
    timeout: 90000,
  });
  return { name, page, errors, halves };
}

const screen = (c: Client) => W(c.page, "window.fe.current") as Promise<string>;
const until = async (what: string, f: () => Promise<boolean>, ms = 20000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await f()) return true;
    await sleep(150);
  }
  check(false, `timed out: ${what}`);
  for (const c of clients)
    log(
      `  ${c.name}: ${await W(c.page, "JSON.stringify([fe.current, fe.overlay, rb.mode, net.net.running, rb.world.tick, rb.world.over, net.net.seats.map((s) => s && s.peer), fe.input.seatMap(), fe.input.blocked, fe.screens.cars.state?.joined()])")}`,
    );
  return false;
};
const shot = (c: Client, tag: string) => c.page.screenshot({ path: `${OUT}/${c.name}-${tag}.jpg`, type: "jpeg" });

/** Key down -> the tick whose command for the car has fire on (ms), sampled on a page's own clock. */
const PROBE = `(() => {
  const g = window.rb;
  if (g.__probe) return;
  const st = g.__probe = { armed: -1, car: -1, out: [] };
  window.addEventListener("keydown", (e) => {
    if (st.armed === -2 && (e.code === "Period" || e.code === "KeyJ")) st.armed = performance.now();
  }, true);
  const step = g.step.bind(g);
  g.step = (cmds, quiet) => {
    if (st.armed >= 0 && st.car >= 0 && cmds[st.car]?.fire) { st.out.push(performance.now() - st.armed); st.armed = -1; }
    step(cmds, quiet);
  };
  window.__arm = (car) => { st.car = car; st.armed = -2; };
})()`;

/** Measures latency on a page: releases fire, then presses it n times. */
async function probe(c: Client, car: number, n = 8): Promise<number[]> {
  const key = KEYS[c.halves[0]].fire;
  await W(c.page, PROBE);
  for (let k = 0; k < n; k++) {
    await c.page.keyboard.up(key);
    await sleep(250 + Math.random() * 100);
    await W(c.page, `window.__arm(${car})`);
    await c.page.keyboard.down(key);
    await sleep(200);
  }
  await c.page.keyboard.up(key);
  return (await W(c.page, "window.rb.__probe.out.splice(0)")) as number[];
}

const browser = await launchBrowser({
  executablePath: process.env.CHROMIUM ?? "/usr/bin/chromium",
  headless: true,
  args: [
    "--use-angle=vulkan",
    "--enable-features=Vulkan",
    "--ignore-gpu-blocklist",
    "--mute-audio",
    "--disable-background-timer-throttling",
    "--disable-renderer-backgrounding",
    "--disable-backgrounding-occluded-windows",
  ],
});
const stats = (a: number[]) => {
  const s = [...a].sort((x, y) => x - y);
  return s.length
    ? `median ${s[s.length >> 1].toFixed(0)} ms (min ${s[0].toFixed(0)}, max ${s[s.length - 1].toFixed(0)}, n ${s.length})`
    : "none";
};

try {
  const t0 = Date.now();
  const host = await open(browser, "host", ["R", "L"]);
  const guests: Client[] = [];
  for (let k = 0; k < GUESTS; k++) guests.push(await open(browser, `guest${k + 1}`, ["R"]));
  const all = [host, ...guests];
  clients.push(...all);
  log(`pages up in ${((Date.now() - t0) / 1000).toFixed(1)} s`);

  // offline input latency on the host, for comparison: a one-player battle on the same build
  {
    const p = await browser.newPage({ viewport: { width: 640, height: 360 } });
    await p.goto(`${BASE}/?players=1&arena=melee&seed=3`);
    await p.waitForFunction(() => (window as any).rb?.world, null, { timeout: 60000 });
    await sleep(1500);
    await tap(p, "ArrowUp");
    const c: Client = { name: "offline", page: p, errors: [], halves: ["R"] };
    const off = await probe(c, 0, 8);
    log(`input latency offline: ${stats(off)}`);
    await p.close();
  }

  /** Presses a key until a condition holds (a keyboard half's first press only seats it). */
  const pressUntil = async (c: Client, key: string, f: () => Promise<boolean>, what: string) => {
    for (let k = 0; k < 4 && !(await f()); k++) {
      await tap(c.page, key);
      await sleep(400);
    }
    check(await f(), what);
  };
  // host: ONLINE > HOST A ROOM
  await pressUntil(host, "Enter", async () => (await screen(host)) === "setup", "the host opened a room");
  const room = (await W(host.page, "window.net.net.room")) as string;
  check(/^[A-Z]{4}$/.test(room), `room code ${room}`);

  // guests: ONLINE > JOIN A ROOM, type the code
  for (const g of guests) {
    await tap(g.page, "ArrowDown");
    const typing = () =>
      W(g.page, "document.querySelector('.online-menu').classList.contains('typing')") as Promise<boolean>;
    await pressUntil(g, "Enter", typing, `${g.name}: the letter pad is open`);
    for (const ch of room) await tap(g.page, `Key${ch}`);
    await tap(g.page, "Enter");
    await until(`${g.name} in the room, on the host's setup`, async () => (await screen(g)) === "setup");
  }
  const info = await (await fetch(`${BASE}/net/info`)).json();
  check(
    info.rooms?.some((r: any) => r.code === room && r.peers === GUESTS),
    `/net/info lists the room with ${GUESTS} guest(s) (${info.players} players on the relay)`,
  );

  // host: the rules (as the match card would set them), then stage -> match card -> car select
  await W(
    host.page,
    `(() => { const r = window.fe.save.rules; r.kills = ${KILLS}; r.bots = 1; r.botSkill = 2;
      r.mutators = { spawnWeapon: "random", ammo: "infinite", roulette: 10, meteors: "heavy", respawnDelay: 1 }; })()`,
  );
  // --arena=N: N steps down the stage list first (8 = HIRISE: its lift is in the state hash; 9 = RANDOM)
  for (let i = 0; i < Number(arg("arena", "0")); i++) await tap(host.page, "ArrowDown");
  await tap(host.page, "Enter");
  await until("guests see the match card", async () => {
    for (const g of guests) if (!(await W(g.page, "window.fe.screens.setup.flow.step === 'rules'"))) return false;
    return true;
  });
  check((await W(guests[0].page, "window.fe.save.rules.kills")) === KILLS, "a guest's setup shows the host's rules");
  await shot(guests[0], "setup");
  await tap(host.page, "Enter");
  await until("everyone on the car select", async () => {
    for (const c of all) if ((await screen(c)) !== "cars") return false;
    return true;
  });

  // join the car select with each machine's keyboard halves; each plays as its machine's tag (the last guest's
  // driver as a guest driver, no tag)
  const TAGS: Record<string, string[]> = { host: ["ACE", "BEE"], guest1: ["KAY"] };
  const bySeat: (string | null)[] = [null, null, null, null];
  const humans = all.reduce((n, c) => n + c.halves.length, 0);
  for (const c of all) {
    c.tagsBefore = (await W(c.page, "fe.tags.book.ids().length")) as number;
    for (const n of TAGS[c.name] ?? []) await W(c.page, `fe.tags.book.add(${JSON.stringify(n)})`);
  }
  for (const c of all)
    for (const [k, half] of c.halves.entries()) {
      const dev = half === "L" ? "keyboard-1" : "keyboard-2";
      const seated = () =>
        W(
          c.page,
          `(() => { const s = fe.input.seatOf("${dev}"); return s >= 0 && fe.screens.cars.state.seats[s].joined; })()`,
        ) as Promise<boolean>;
      await pressUntil(c, KEYS[half].gas, seated, `${c.name}: keyboard ${half} joined the car select`);
      const name = TAGS[c.name]?.[k] ?? null;
      const seat = (await W(
        c.page,
        `(() => { const s = fe.input.seatOf("${dev}"); const cs = fe.screens.cars;
          cs.setTag(s, ${name ? `fe.tags.book.find(${JSON.stringify(name)})` : "null"}); cs.closeTags(s); return s; })()`,
      )) as number;
      bySeat[seat] = name;
    }
  await until(
    `${humans} drivers on every machine's car select`,
    async () => {
      for (const c of all)
        if ((await W(c.page, "window.fe.screens.cars.state.joined().length")) !== humans) return false;
      return true;
    },
    15000,
  );
  await sleep(1000);
  await shot(guests[0], "cars");
  // the car select: every column shows its driver's own tag on every machine, no tag hint on other machines' columns
  for (const c of all) {
    const cols = (await W(
      c.page,
      `[...document.querySelectorAll(".cars .col")].map((el, i) => ({ i, joined: !el.classList.contains("empty"),
        name: el.querySelector(".tagname b")?.textContent ?? "", hint: !!el.querySelector(".tagname i"),
        remote: window.net.remoteSeat(i),
        lock: el.querySelector(".golock")?.textContent ?? "", btn: !!el.querySelector(".golock span") }))`,
    )) as { i: number; joined: boolean; name: string; hint: boolean; remote: boolean; lock: string; btn: boolean }[];
    const want = cols.filter((x) => x.joined).map((x) => (bySeat[x.i] ?? "GUEST").toUpperCase());
    const got = cols.filter((x) => x.joined).map((x) => x.name.toUpperCase());
    check(JSON.stringify(got) === JSON.stringify(want), `${c.name}: car select names ${got.join(" / ")}`);
    check(!cols.some((x) => x.remote && x.hint), `${c.name}: no tag hint on other machines' columns`);
    const rem = cols.filter((x) => x.joined && x.remote);
    check(
      rem.every((x) => !x.btn && /^(Choosing…|Locked in)$/i.test(x.lock)),
      `${c.name}: other machines' columns show their state (${rem.map((x) => x.lock).join(" / ")}), no button`,
    );
  }
  for (const c of all) for (const half of c.halves) await tap(c.page, KEYS[half].ok);
  await until(
    "everyone in the battle",
    async () => {
      for (const c of all)
        if ((await screen(c)) !== "match" || !(await W(c.page, "window.net.net.running"))) return false;
      return true;
    },
    60000,
  );
  // every screen names each car's driver: P-number for a guest driver, CPU n for the CPU
  const cars0 = (await W(host.page, "window.net.net.spec.cars")) as number[];
  const byCar: (string | null)[] = [];
  cars0.forEach((car, seat) => car >= 0 && (byCar[car] = bySeat[seat]));
  const hudWant = [0, 1, 2, 3].map((c) => (c < humans ? (byCar[c] ?? `P${c + 1}`) : `CPU ${c - humans + 1}`));
  const names = async (what: string) => {
    for (const c of all) {
      const loading = (await W(
        c.page,
        `[...document.querySelectorAll(".loading .drivers .d b")].map((b) => b.textContent)`,
      )) as string[];
      check(
        JSON.stringify(loading) ===
          JSON.stringify(hudWant.map((n, i) => (n.startsWith("CPU") ? `CPU ${i - humans + 1}` : n))),
        `${c.name} ${what}: loading card ${loading.join(" / ")}`,
      );
      const hud = (await W(c.page, "rb.hud.names")) as string[];
      check(
        JSON.stringify(hud) === JSON.stringify(hudWant),
        `${c.name} ${what}: HUD / kill feed names ${hud.join(" / ")}`,
      );
    }
  };
  await names("battle");
  const delay = (await W(host.page, "window.net.net.stats.delay")) as number;
  log(`battle on: input delay ${delay} ticks (${((delay * 1000) / 60).toFixed(0)} ms)`);
  const cars = (await W(host.page, "window.rb.world.cars.length")) as number;
  check(cars === 4, `four cars (${humans} drivers + ${4 - humans} CPU): ${cars}`);
  const myCars = async (c: Client) => (await W(c.page, "window.net.net.local")) as number[];

  // the hour of the arena's day (src/view/day), noted by tick on every machine, and what its picture shows of it
  for (const c of all)
    await W(
      c.page,
      `(() => { const at = (window.__hours = {}); let off = 0; setInterval(() => { const g = window.rb, d = g.day; if (!d || g.world.over) return;
        const h = d.hour(g.world.time); at[Math.round(g.world.time * 60)] = h; off = Math.max(off, Math.abs(h - d.S.hour)); window.__off = off; }, 5); })()`,
    );

  // everyone drives: gas held, steering at random, fire in bursts
  let driving = true;
  const drive = async (c: Client, half: "L" | "R") => {
    const k = KEYS[half];
    await c.page.keyboard.down(k.gas);
    while (driving) {
      const steer = Math.random() < 0.5 ? k.left : k.right;
      await c.page.keyboard.down(steer);
      if (Math.random() < 0.6) await c.page.keyboard.down(k.fire);
      await sleep(200 + Math.random() * 500);
      await c.page.keyboard.up(steer);
      await c.page.keyboard.up(k.fire);
      await sleep(Math.random() * 300);
    }
    await c.page.keyboard.up(k.gas);
  };
  // latency probes (fire on the probed half only) while the others drive
  const hostCar = (await myCars(host))[0];
  const guestCar = (await myCars(guests[0]))[0];
  const drivers = all.flatMap((c) => c.halves.slice(c === host || c === guests[0] ? 1 : 0).map((h) => drive(c, h)));
  await sleep(2000);
  await host.page.keyboard.down(KEYS.R.gas);
  await guests[0].page.keyboard.down(KEYS[guests[0].halves[0]].gas);
  const onHost = await probe(host, hostCar, 10);
  const onGuest = await probe(guests[0], guestCar, 10);
  log(`input latency online, host: ${stats(onHost)}`);
  log(`input latency online, guest: ${stats(onGuest)}`);
  log(`guest ping ${(await W(guests[0].page, "window.net.net.ping")) as number} ms`);
  drivers.push(drive(host, "R"), drive(guests[0], guests[0].halves[0]));
  await shot(host, "battle");
  await shot(guests[0], "battle");

  const start = Date.now();
  await until("full time on the host", async () => !!(await W(host.page, "window.rb.world.over")), MAX * 1000);
  log(`battle over after ${((Date.now() - start) / 1000).toFixed(0)} s of driving`);
  driving = false;
  await Promise.all(drivers);
  await until(
    "everyone at full time",
    async () => {
      for (const c of all) if ((await screen(c)) !== "results") return false;
      return true;
    },
    20000,
  );
  const hours = (await Promise.all(all.map((c) => W(c.page, "window.__hours")))) as Record<string, number>[];
  const off = (await Promise.all(all.map((c) => W(c.page, "window.__off ?? 0")))) as number[];
  if (Object.keys(hours[0]).length)
    for (let k = 1; k < all.length; k++) {
      const both = Object.keys(hours[0]).filter((t) => t in hours[k]);
      const ends = [both[0], both[both.length - 1]].map((t) => hours[0][t]?.toFixed(2));
      check(
        both.length > 30 && both.every((t) => hours[0][t] === hours[k][t]),
        `${all[k].name} has the host's hour at all ${both.length} ticks both looked at (${ends.join(" to ")} h)`,
      );
    }
  check(
    off.every((x) => x < 0.05),
    `the pictures show it (${off.map((x) => x.toFixed(3)).join(", ")} h behind at most)`,
  );
  // the kill sheet and the arena are the same on every machine, and the sheet adds up
  const sheet = (c: Client) => W(c.page, "JSON.stringify([fe.playing, fe.kills.grid, fe.kills.arena])");
  const first = (await sheet(host)) as string;
  for (const g of guests) check((await sheet(g)) === first, `${g.name}: same arena and kill sheet as the host`);
  check(
    (await W(host.page, "fe.game.world.cars.every((c, i) => c.kills === fe.kills.kills(i))")) as boolean,
    `the kill sheet adds up to the kills (${first})`,
  );
  await shot(host, "results");
  await shot(guests[0], "results");
  const resWant = hudWant.map((n, c) => (c < humans && !byCar[c] ? `Player ${c + 1}` : n)).sort();
  for (const c of all) {
    const res = (
      (await W(
        c.page,
        `[...document.querySelectorAll(".results .table .who b")].map((b) => b.textContent)`,
      )) as string[]
    ).sort();
    check(JSON.stringify(res) === JSON.stringify(resWant), `${c.name}: results table ${res.join(" / ")}`);
    const tags = (await W(c.page, "fe.tags.book.ids().length")) as number;
    check(
      tags === (c.tagsBefore ?? 0) + (TAGS[c.name]?.length ?? 0),
      `${c.name}: no tags made for other machines' drivers (${tags})`,
    );
  }

  const ends = [];
  for (const c of all) {
    const r = (await W(
      c.page,
      `({ over: window.net.overAt, stats: window.net.net.stats, cars: window.net.net.local })`,
    )) as any;
    ends.push(r);
    log(
      `${c.name}: won at tick ${r.over?.tick} hash ${(r.over?.hash >>> 0).toString(16)} scores ${r.over?.scores} · ` +
        `${r.stats.hashChecks} hash checks, ${r.stats.desyncs} desyncs, ${r.stats.stalls} stalls, ` +
        `${r.stats.hitches.n} hitches (${Math.round(r.stats.hitches.ms)} ms, longest ${Math.round(r.stats.hitches.max)})`,
    );
  }
  const h = ends[0].over;
  check(!!h, "the host saw full time");
  for (let k = 1; k < ends.length; k++) {
    const e = ends[k].over;
    check(e?.tick === h?.tick, `${all[k].name} won on the same tick (${e?.tick} vs ${h?.tick})`);
    check(e?.hash === h?.hash, `${all[k].name} has the same world hash at full time`);
    check(
      JSON.stringify(e?.scores) === JSON.stringify(h?.scores) && e?.team === h?.team,
      `${all[k].name}: same scores and winner`,
    );
    check(
      ends[k].stats.hashChecks > (h?.tick ?? 0) * 0.9,
      `${all[k].name} checked the hash every tick (${ends[k].stats.hashChecks})`,
    );
  }
  check(
    ends.every((e) => e.stats.desyncs === 0),
    "no desync anywhere",
  );

  // the host's REMATCH: everyone in a new battle; then the host's pause > QUIT ends it: everyone on the car select
  await sleep(1500);
  await tap(host.page, "Enter");
  await until(
    "everyone in the rematch",
    async () => {
      for (const c of all)
        if ((await screen(c)) !== "match" || !(await W(c.page, "window.net.net.running"))) return false;
      return true;
    },
    60000,
  );
  await names("rematch");
  const again = await Promise.all(all.map((c) => W(c.page, "fe.playing + '/' + fe.game.world.spec.arena.name")));
  check(new Set(again).size === 1, `the rematch is in one arena everywhere (${again.join(", ")})`);
  if ((await W(host.page, "fe.save.rules.arena")) === "random")
    check(
      !String(again[0]).startsWith(`${JSON.parse(first)[0]}/`),
      `RANDOM: the rematch rolled another arena (${JSON.parse(first)[0]} -> ${again[0]})`,
    );
  await sleep(4000);
  if (DROP) {
    // a guest's tab goes away mid-battle: WAITING on the host, then a CPU drives its car after 10 s
    const g = guests[guests.length - 1];
    await g.page.close();
    all.splice(all.indexOf(g), 1);
    clients.splice(clients.indexOf(g), 1);
    await until(
      "the host shows WAITING",
      async () => !!(await W(host.page, "document.querySelector('.netwait.on b')?.textContent")),
      8000,
    );
    log(
      `host: ${await W(host.page, "document.querySelector('.netwait b').textContent + ' / ' + document.querySelector('.netwait i').textContent")}`,
    );
    await shot(host, "waiting");
    await until(
      "a CPU takes the dropped car",
      async () => ((await W(host.page, "window.net.net.stats.drops")) as number) >= 1,
      15000,
    );
    const t0 = (await W(host.page, "rb.world.tick")) as number;
    await sleep(2000);
    check(((await W(host.page, "rb.world.tick")) as number) > t0 + 60, "the battle goes on without the dropped guest");
  }
  await W(host.page, "fe.go('main')");
  await until(
    "the host's QUIT brings everyone to the car select",
    async () => {
      for (const c of all) if ((await screen(c)) !== "cars") return false;
      return true;
    },
    15000,
  );
  for (const c of all) check(!(await W(c.page, "window.net.net.running")), `${c.name}: the battle stopped`);
  const st2 = (await W(guests[0].page, "window.net.net.stats")) as any;
  check(st2.desyncs === 0, `rematch in sync (${st2.hashChecks} checks)`);
  for (const c of all)
    check(
      c.errors.length === 0,
      `${c.name}: no console errors${c.errors.length ? ": " + c.errors.slice(0, 3).join(" | ") : ""}`,
    );
} catch (e) {
  failures.push(String((e as Error).stack ?? e));
  log("FAIL", e);
} finally {
  await browser.close();
  await vite?.close();
}
if (failures.length) {
  console.log(`ONLINE TEST FAILED (${failures.length})`);
  process.exit(1);
}
console.log(`online test ok (${OUT}/)`);
