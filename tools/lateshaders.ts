// Shaders that link after a battle's loading card (docs/handoff/perf3-D.md): each is a frame of 30 to 120 ms on a slow
// machine. Plays battles through the front end (`?watch`: four CPU cars, four views) under every rules preset and the rules
// none of them has, and with every special livery, and makes everything happen: each weapon fired from each car, shields,
// invisibility, damage, lost wheels, wings, wrecks, respawns, the end and its results. Says what linked late, on which
// canvas and drawing what. Exit code 1 if anything did.
//   node --experimental-transform-types tools/lateshaders.ts [--only=<part of a case's name>] [--secs=70] [--quality=high]
//     [--url=] [--load] (instead: how long the loading card stands, five loads an arena)
import { readFileSync } from "node:fs";
import { captureUrl, launchBrowser } from "./lib/capture.ts";

const opt = (k: string, d: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const only = opt("only", ""),
  secs = Number(opt("secs", "70")),
  quality = opt("quality", "high");
const base = opt("url", "") || (await captureUrl());
const RULES = JSON.parse(readFileSync("data/rules.json", "utf8")) as { presets: { id: string }[] };
const CARS = (JSON.parse(readFileSync("data/cars.json", "utf8")) as { cars: { id: string }[] }).cars.map((c) => c.id);
const ARENAS = [
  "plaza",
  "melee",
  "stadium",
  "tundra",
  "atomic",
  "downtown",
  "roadkill",
  "dungeon",
  "hirise",
  "station",
];

type Case = { name: string; query: Record<string, string>; front: boolean };
const cases: Case[] = [];
let k = 0;
const arena = () => ARENAS[k++ % ARENAS.length];
for (const p of RULES.presets)
  cases.push({ name: `preset-${p.id}`, front: true, query: { arena: arena(), rules: p.id } });
const more: Record<string, Record<string, string>> = {
  teams: { teams: "1" },
  storm: { meteors: "heavy", bomb: "1", shrink: "1", lava: "1", vampire: "1" },
  roulette: { roulette: "10", bomb: "1" },
  wheels: { wheels: "always", explosive: "1", ricochet: "1" },
  "koth-teams": { mode: "koth", teams: "1", gravity: "0.5" },
  dawn: { daytime: "dawn" },
  day: { daytime: "day", randomWeapons: "1" },
  dusk: { daytime: "dusk" },
  night: { daytime: "night" },
};
for (const [name, query] of Object.entries(more))
  cases.push({ name, front: true, query: { arena: arena(), ...query } });
for (const a of ARENAS) cases.push({ name: `arena-${a}`, front: true, query: { arena: a, meteors: "light" } });
for (const s of ["special", "special2", "special3", "special4"])
  for (let i = 0; i < CARS.length; i += 4) {
    const four = [0, 1, 2, 3].map((n) => CARS[(i + n) % CARS.length]);
    cases.push({
      name: `${s}-${four.join("+")}`,
      front: false,
      query: { arena: arena(), players: "4", cars: four.join(), livery: [s, s, s, s].join(), teams: i % 8 ? "0" : "1" },
    });
  }

/** In the page before its scripts: every program linked, by canvas, with what was being drawn. */
const HOOK = (settings: Record<string, unknown>) => {
  const s = JSON.parse(localStorage.getItem("rushbattle.save.v1") ?? "null") ?? { v: 2 };
  s.settings = { ...s.settings, ...settings };
  localStorage.setItem("rushbattle.save.v1", JSON.stringify(s));
  const W = window as unknown as {
    __late: { on: boolean; now: string; list: string[]; all: number; canvases: number };
  };
  const L: (typeof W)["__late"] = (W.__late = { on: false, now: "", list: [], all: 0, canvases: 0 });
  const P = WebGL2RenderingContext.prototype,
    link = P.linkProgram;
  P.linkProgram = function (p) {
    L.all++;
    // (the front end's own word for it: the battle's first frame counts)
    if (L.on || (window as any).fe?.current === "match" || (window as any).fe?.current === "results") {
      const c = this.canvas as HTMLCanvasElement & { __n?: number };
      c.__n ??= ++L.canvases;
      const src = (this.getAttachedShaders(p) ?? []).map((x) => this.getShaderSource(x) ?? "").at(-1) ?? "";
      const own = src.slice(src.lastIndexOf("#define gl_FragColor") + 21);
      const reads = Array.from(own.matchAll(/uniform \S+(?: \S+)? (\w+)/g), (m) => m[1]).slice(0, 8);
      const fe = (window as any).fe?.current ?? "-";
      L.list.push(`${fe}, canvas ${c.__n} (${c.width}x${c.height}) ${L.now} reads ${reads.join(" ")}`);
    }
    return link.call(this, p);
  };
};

/** In the page, once the card is gone: names what is drawn, and makes everything happen. */
const PLAY = () => {
  const w = window as any,
    rb = w.rb,
    L = w.__late,
    gl = rb.renderer.gl;
  L.on = true;
  const draw = gl.renderBufferDirect;
  gl.renderBufferDirect = function (c: any, s: any, g: any, m: any, o: any, gr: any) {
    const path = [];
    for (let p = o; p; p = p.parent) path.push(p.name || p.type);
    L.now = `${rb.world.time.toFixed(1)}s view ${rb.renderer.view} ${m.type} ${m.customProgramCacheKey().slice(0, 40).replace(/\s+/g, " ")} ${path.join("<")}`;
    draw.call(this, c, s, g, m, o, gr);
    L.now = "";
  };
  const KINDS = ["gatling", "grenade", "missile", "sonic", "mine", "plasma", "rocket", "ram", "pea"];
  const world = rb.world,
    step = world.step.bind(world);
  let n = 0;
  const seen: Set<string> = (w.__seen = new Set<string>());
  world.step = (cmds: any[]) => {
    if (!world.over) {
      const slot = Math.floor(n / 150);
      if (n % 150 === 0)
        world.cars.forEach((c: any, i: number) => {
          if (!c.alive) return;
          if (world.rules.mode !== "gungame" && world.rules.only === "off") {
            c.weapon = KINDS[(slot + i * 2) % KINDS.length];
            c.ammo = 6;
            c.pickup = -1;
          }
          const what = (slot + i) % 7;
          if (what === 0) c.shieldUntil = world.time + 2.2;
          if (what === 1) c.invisUntil = world.time + 2.2;
          if (what === 2) c.hp = c.T.car.hp * 0.14;
          if (what === 3) c.body.wheels[slot % 4].lost = true;
          if (what === 4) ((c.hp = 0.01), (c.safeUntil = c.shieldUntil = 0));
        });
      cmds = cmds.map((c) => ({ ...c, fire: n % 40 < 30, wings: n % 300 > 200 }));
    }
    n++;
    const out = step(cmds);
    for (const e of world.events)
      seen.add(
        e.type === "fire"
          ? `fire ${e.weapon}`
          : e.type === "explode"
            ? `blast ${e.kind}`
            : e.type === "pickup"
              ? `pickup ${e.kind}`
              : e.type,
      );
    if (world.cars.some((c: any) => c.dest)) seen.add("respawn flight");
    return out;
  };
};

const settings = {
  quality,
  fps: 1,
  announcer: "full",
  subtitles: true,
  ...(quality === "high" ? { shadows: 1, ao: 2, refl: 0 } : {}),
};
// (--angle=gl: Chromium's desktop default on Linux, which compiles side by side)
const angle = opt("angle", "");
const browser = await launchBrowser(angle ? { args: [`--use-angle=${angle}`, "--ignore-gpu-blocklist"] } : {});
let bad = 0;
/** What took place, in how many of the battles. */
const happened = new Map<string, number>();

if (process.argv.includes("--load")) {
  for (const a of ARENAS) {
    const ms: number[] = [];
    for (let i = 0; i < 5; i++) {
      const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
      await page.addInitScript(HOOK, settings as Record<string, unknown>);
      await page.goto(`${base}/?watch&arena=${a}&seed=7`);
      ms.push(
        await page.evaluate(
          () =>
            new Promise<number>((ok) => {
              let t = 0;
              const f = () => {
                const fe = (window as any).fe;
                if (!t && fe?.current === "loading") t = performance.now();
                if (t && fe?.current === "match") return ok(performance.now() - t);
                setTimeout(f, 4);
              };
              f();
            }),
        ),
      );
      await page.close();
    }
    ms.sort((x, y) => x - y);
    console.log(`${a.padEnd(9)} loading card ${ms[2].toFixed(0)} ms (${ms.map((x) => x.toFixed(0)).join(" ")})`);
  }
  await browser.close();
  process.exit(0);
}

const queue = cases.filter((c) => c.name.includes(only));
const run = async (c: Case): Promise<void> => {
  const page = await browser.newPage({ viewport: { width: 800, height: 450 } });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  try {
    await page.addInitScript(HOOK, settings as Record<string, unknown>);
    const q = new URLSearchParams({ seed: "7", kills: "0", time: "1", ...c.query });
    // (without the front end a match that ends is built again with no card: it is not to end)
    if (!c.front) (q.set("quality", quality), q.set("time", "20"));
    await page.goto(`${base}/?watch&${q}${c.front ? "" : "&announcer=full"}`);
    if (c.front)
      await page.waitForFunction(() => (window as any).fe?.current === "match", null, { timeout: 120000, polling: 1 });
    else {
      await page.waitForFunction(() => (window as any).rb?.world, null, { timeout: 120000 });
      await page.evaluate(() => (window as any).rb.arenaLoaded);
      // (without a card the first frame is the last of the loading)
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    }
    const at = await page.evaluate(() => (window as any).__late.all);
    await page.evaluate(PLAY);
    // (as fast as it goes: a frame is a 60th of a second of the battle)
    const end = await page.evaluate(async (secs) => {
      const w = window as any,
        t0 = w.rb.world.time;
      w.rb.every = 1 / 30;
      const stop = performance.now() + 300000;
      while (performance.now() < stop && w.rb.world.time - t0 < secs && (w.fe?.current ?? "match") === "match")
        await new Promise((r) => setTimeout(r, 200));
      const seen = `${(w.rb.world.time - t0).toFixed(0)} s, ${w.rb.world.over ? "over" : "still on"}`;
      if (w.fe && w.rb.world.over) await new Promise((r) => setTimeout(r, 4000));
      return `${seen}, ends on ${w.fe?.current ?? "-"}`;
    }, secs);
    const late: string[] = await page.evaluate(() => (window as any).__late.list);
    const took: string[] = await page.evaluate(() => [...(window as any).__seen] as string[]);
    for (const e of took) happened.set(e, (happened.get(e) ?? 0) + 1);
    const uniq = [...new Set(late)];
    if (late.length || errors.length) bad++;
    console.log(`${late.length ? "LATE" : "ok  "} ${c.name} (${c.query.arena}): ${late.length} after ${at}; ${end}`);
    for (const l of uniq.slice(0, 40)) console.log(`       ${l.slice(0, 230)}`);
    for (const e of [...new Set(errors)].slice(0, 3)) console.log(`       error: ${e.slice(0, 200)}`);
  } catch (e) {
    bad++;
    console.log(`FAIL ${c.name}: ${String(e).slice(0, 200)} ${errors[0] ?? ""}`);
  } finally {
    await page.close();
  }
};
await Promise.all(
  [0, 1, 2, 3].map(async () => {
    for (let c = queue.shift(); c; c = queue.shift()) await run(c);
  }),
);
await browser.close();
console.log(
  `took place (battles): ${[...happened]
    .sort()
    .map(([e, n]) => `${e} ${n}`)
    .join(", ")}`,
);
console.log(bad ? `${bad} battles with something late or wrong` : "nothing links after the card");
process.exit(bad ? 1 : 0);
