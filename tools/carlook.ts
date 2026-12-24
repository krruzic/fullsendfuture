// Car look audit (dev server on :5230): how much of a paint's colour survives the lighting, grade and fog on screen.
// Shoots the car select (13 cars x 8 paints, four seats a shot), the results hero, the title's attract battle and
// the in-game 4-player chase on a few arenas; every shot is taken three times with the world frozen: as seen, then
// with the car bodies' paint zones drawn as flat code colours and their complements (carModels.ts uDbg), so
// tools/carlook.py measures exactly the painted pixels of each car against its swatch (OKLab chroma / lightness).
// Usage: node --experimental-transform-types tools/carlook.ts <tag> [cars,results,title,game] (runs/carlook/<tag>/),
//   then python3 tools/carlook.py <tag> [<before-tag>]. ARENAS=stadium,melee,roadkill picks the in-game arenas.
import { type Page } from "playwright-core";
import { captureUrl, launchBrowser } from "./lib/capture.ts";

/** The capture server of this working tree (tools/lib/capture.ts), not the playtest server. */
const RB = await captureUrl();
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";

const tag = process.argv[2] ?? "now";
const what = (process.argv[3] ?? "cars,results,title,game").split(",");
const dir = `runs/carlook/${tag}`;
mkdirSync(dir, { recursive: true });
const URL = `${process.env.PORT ? `http://localhost:${process.env.PORT}` : RB}/`;
const CARS = [
  "vortex",
  "brawler",
  "pip",
  "interceptor",
  "hauler",
  "stomper",
  "glider",
  "sandstorm",
  "freighter",
  "inferno",
  "monarch",
  "apex",
  "cabbie",
];
/** The paints: the four player colours, white, black, a metallic, a two-tone livery. */
const PAINTS: { id: string; zones: [string, string, string]; livery: string | null }[] = [
  { id: "p1blue", zones: ["blue", "white", "gunmetal"], livery: null },
  { id: "p2red", zones: ["red", "black", "gunmetal"], livery: null },
  { id: "p3yellow", zones: ["yellow", "black", "gunmetal"], livery: null },
  { id: "p4green", zones: ["green", "white", "black"], livery: null },
  { id: "white", zones: ["white", "black", "gunmetal"], livery: null },
  { id: "black", zones: ["black", "silver", "gunmetal"], livery: null },
  { id: "metal", zones: ["silver", "gunmetal", "black"], livery: null },
  { id: "twotone", zones: ["cyan", "orange", "black"], livery: "split" },
];
/** Experiments: PRE (page JS run before every shot, e.g. lights off), LIMIT (car select shots). */
const PRE = process.env.PRE ?? "";
/** VARIANTS: JSON [[id, js], ...] applied in turn (cumulative) to each frozen world shot, measured on its masks. */
const VARIANTS: [string, string][] = JSON.parse(process.env.VARIANTS ?? "[]");
const LIMIT = Number(process.env.LIMIT ?? 99);
const ARENAS = (process.env.ARENAS ?? "stadium,melee,roadkill").split(",");

interface Sample {
  shot: string;
  mask: string;
  car: string;
  paint: string;
  zones: string[];
  livery: string | null;
  rect: number[];
  where: string;
}
const samples: Sample[] = [];

const browser = await launchBrowser({
  executablePath: "/usr/bin/chromium",
  headless: true,
  args: ["--use-angle=vulkan", "--enable-features=Vulkan", "--ignore-gpu-blocklist"],
});

async function open(url: string, init?: string): Promise<Page> {
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  if (init) await page.addInitScript(init);
  page.on("pageerror", (e) => console.log("pageerror", String(e)));
  page.on("console", (m) => m.text().startsWith("DBG") && console.log(m.text()));
  // other agents edit files while this runs: no HMR reloads mid-run
  await page.route("**/@vite/client", async (route) => {
    const res = await route.fetch();
    const body = (await res.text()).replace(
      /new WebSocket\(/g,
      "new (class { constructor() {} addEventListener() {} removeEventListener() {} send() {} close() {} })(",
    );
    await route.fulfill({ response: res, body });
  });
  await page.goto(URL + url);
  return page;
}

const frames = (page: Page, n = 3) =>
  page.evaluate(
    (k) =>
      new Promise<void>((r) => {
        const f = (i: number) => (i <= 0 ? r() : requestAnimationFrame(() => f(i - 1)));
        f(k);
      }),
    n,
  );

/** Sets uDbg on the bodies `sel` returns (in page), shoots name.A / name.B, resets. */
async function masks(page: Page, name: string, sel: string): Promise<void> {
  for (const [v, s] of [
    [1, "A"],
    [2, "B"],
  ] as const) {
    await page.evaluate(`(() => { for (const u of (${sel})()) u.uDbg.value = ${v}; })()`);
    await frames(page);
    await page.screenshot({ path: `${dir}/${name}.${s}.png` });
  }
  await page.evaluate(`(() => { for (const u of (${sel})()) u.uDbg.value = 0; })()`);
  await frames(page);
}

const STAND_U = (key: string) => `() => {
  const out = []; const s = window.fe.cars3d.stands.get(${JSON.stringify(key)});
  s?.car?.traverse((o) => { const u = o.material?.userData?.u; if (u?.uDbg) out.push(u); });
  return out; }`;
const ALL_STANDS = `() => { const out = [];
  for (const s of window.fe.cars3d.stands.values()) s.car?.traverse((o) => { const u = o.material?.userData?.u; if (u?.uDbg) out.push(u); });
  return out; }`;

const PADS = `
  window.__pads = [0, 1, 2, 3].map((i) => ({
    id: "Xbox 360 Controller (XInput STANDARD GAMEPAD) " + i, index: i, connected: true, mapping: "standard",
    axes: [0, 0, 0, 0], timestamp: 0,
    buttons: Array.from({ length: 17 }, () => ({ value: 0, pressed: false, touched: false })),
  }));
  navigator.getGamepads = () => window.__pads;
`;

async function frontEnd(): Promise<Page> {
  const page = await open("?menu=title", PADS);
  await page.waitForFunction(
    () => !!document.querySelector("#fe .title.on") && !document.getElementById("boot"),
    null,
    {
      timeout: 90000,
    },
  );
  await page.evaluate(() => document.fonts.ready);
  await page.evaluate(() => {
    const fe = (window as unknown as { fe: { cars3d: { draw: (...a: unknown[]) => void; __p?: boolean } } }).fe;
    const d = fe.cars3d.draw.bind(fe.cars3d);
    fe.cars3d.draw = (cv: unknown, k: unknown, s: unknown, yaw: unknown, ...r: unknown[]) =>
      d(cv, k, s, (window as unknown as { __yaw?: number }).__yaw ?? yaw, ...r);
  });
  return page;
}

const setupOf = (car: string, p: (typeof PAINTS)[number]) => ({
  car,
  parts: { engine: "stock", trans: "auto", tyres: "stock", frame: "stock" },
  zones: p.zones,
  livery: p.livery,
  rim: "star-chrome",
  team: 0,
});

if (what.includes("cars")) {
  const page = await frontEnd();
  console.log(
    await page.evaluate(() => {
      const fe = (window as unknown as { fe: { go: (s: string) => void; current: string } }).fe;
      try {
        fe.go("cars");
      } catch (e) {
        return String((e as Error).stack);
      }
      return fe.current;
    }),
  );
  await page.waitForTimeout(800);
  for (const p of [0, 1, 2, 3]) {
    await page.evaluate(`window.__pads[${p}].buttons[0] = { value: 1, pressed: true }`);
    await page.waitForTimeout(90);
    await page.evaluate(`window.__pads[${p}].buttons[0] = { value: 0, pressed: false }`);
    await page.waitForTimeout(90);
  }
  await page.waitForTimeout(800);
  const combos = CARS.flatMap((car, ci) => PAINTS.map((_, pi) => ({ car, paint: PAINTS[(pi + ci) % PAINTS.length] })));
  for (let k = 0; k < Math.min(combos.length, LIMIT * 4); k += 4) {
    const four = combos.slice(k, k + 4);
    const name = `cars-${String(k / 4).padStart(2, "0")}`;
    await page.evaluate(
      ([setups, yaw]) => {
        const w = window as unknown as {
          __yaw: number;
          fe: {
            screens: {
              cars: {
                state: { seats: { joined: boolean; setup: unknown; row: number }[]; join(i: number): void };
                seatJoined?: (i: number) => void;
                cols: { key: string }[];
              };
            };
          };
        };
        w.__yaw = yaw as number;
        const c = w.fe.screens.cars;
        (setups as unknown[]).forEach((s, i) => {
          if (!c.state.seats[i].joined) {
            c.state.join(i);
            c.seatJoined?.(i);
          }
          c.state.seats[i].setup = structuredClone(s);
        });
        c.cols.forEach((x) => (x.key = ""));
      },
      [four.map((f) => setupOf(f.car, f.paint)), 0.6] as const,
    );
    await page.waitForTimeout(500);
    if (PRE) await page.evaluate(PRE);
    await frames(page, 4);
    await page.screenshot({ path: `${dir}/${name}.png` });
    await masks(page, name, ALL_STANDS);
    const rects = (await page.evaluate(() =>
      [...document.querySelectorAll("#fe .cars .tt")].map((e) => {
        const r = e.getBoundingClientRect();
        return [r.left, r.top, r.width, r.height];
      }),
    )) as number[][];
    four.forEach((f, i) =>
      samples.push({
        shot: name,
        mask: name,
        car: f.car,
        paint: f.paint.id,
        zones: f.paint.zones,
        livery: f.paint.livery,
        rect: rects[i],
        where: "cars",
      }),
    );
    console.log(name);
  }
  await page.close();
}

if (what.includes("results")) {
  const page = await frontEnd();
  await page.waitForTimeout(3000);
  await page.evaluate(() => {
    const fe = (window as unknown as { fe: Record<string, any> }).fe;
    const w = fe.game.world;
    w.cars.forEach((c: Record<string, number>, i: number) => {
      c.score = [10, 6, 3, 1][i];
      c.kills = [11, 7, 4, 2][i];
      c.deaths = [3, 6, 9, 7][i];
    });
    const m = fe.screens.match;
    m.fired = [140, 220, 90, 60];
    m.hits = [61, 70, 22, 9];
    w.over = { team: 0 };
    fe.go("results");
  });
  await page.waitForTimeout(1500);
  const picks = [
    ["vortex", 0],
    ["brawler", 1],
    ["interceptor", 2],
    ["stomper", 3],
    ["monarch", 4],
    ["apex", 5],
    ["glider", 6],
    ["cabbie", 7],
  ] as const;
  for (const [car, pi] of picks.filter(([c]) => !process.env.ONLY || process.env.ONLY.split(",").includes(c))) {
    const p = PAINTS[pi];
    const name = `results-${car}-${p.id}`;
    await page.evaluate(
      ([s]) => {
        const w = window as unknown as { __yaw: number; fe: { screens: { results: { winSetup: unknown } } } };
        w.__yaw = 0.55;
        w.fe.screens.results.winSetup = s;
      },
      [setupOf(car, p)] as const,
    );
    await page.waitForTimeout(400);
    if (PRE) await page.evaluate(PRE);
    await frames(page, 4);
    await page.screenshot({ path: `${dir}/${name}.png` });
    await masks(page, name, STAND_U("hero"));
    const rect = (await page.evaluate(() => {
      const r = document.querySelector("#fe .results .stage")!.getBoundingClientRect();
      return [r.left, r.top, r.width, r.height];
    })) as number[];
    samples.push({
      shot: name,
      mask: name,
      car,
      paint: p.id,
      zones: p.zones,
      livery: p.livery,
      rect,
      where: "results",
    });
    console.log(name);
  }
  await page.close();
}

/** The four cars in a world: frozen (clip), each one's masks. */
async function worldShots(page: Page, name: string, where: string, cars: string[], paints: number[], g: string) {
  await page.evaluate(`${g}.clip = true`);
  if (PRE) await page.evaluate(PRE);
  await frames(page, 4);
  await page.screenshot({ path: `${dir}/${name}.png` });
  const views = (await page.evaluate(
    `${g}.viewCars ? (${g}.camera ? [${g}.camera(0)[0].car] : ${g}.viewCars) : [0]`,
  )) as number[];
  const rects = (await page.evaluate(
    `(() => { const g = ${g}; const n = g.camera ? 1 : g.viewCars.length; const W = innerWidth, H = innerHeight;
      if (n === 1) return [[0, 0, W, H]];
      const hw = W / 2, hh = H / 2; return [[0,0,hw,hh],[hw,0,hw,hh],[0,hh,hw,hh],[hw,hh,hw,hh]]; })()`,
  )) as number[][];
  const alive = (await page.evaluate(`${g}.world.cars.map((c) => c.alive)`)) as boolean[];
  for (const [k, ci] of views.entries()) {
    if (!alive[ci]) continue;
    const mname = `${name}.c${ci}`;
    await masks(page, mname, `() => [${g}.carViews.views[${ci}].body.material.userData.u]`);
    const p = PAINTS[paints[ci]];
    samples.push({
      shot: name,
      mask: mname,
      car: cars[ci],
      paint: p.id,
      zones: p.zones,
      livery: p.livery,
      rect: rects[k],
      where,
    });
  }
  for (const [id, js] of VARIANTS) {
    await page.evaluate(js);
    await frames(page, 3);
    await page.screenshot({ path: `${dir}/${name}.${id}.png` });
    for (const s of samples.filter((x) => x.shot === name && x.where === where))
      samples.push({ ...s, shot: `${name}.${id}`, where: `${where}+${id}` });
  }
  await page.evaluate(`${g}.clip = false`);
  console.log(name);
}

const params = (cars: string[], paints: number[]) =>
  `cars=${cars.join(",")}&paint=${paints.map((i) => PAINTS[i].zones.join("-")).join(",")}&livery=${paints
    .map((i) => PAINTS[i].livery ?? "none")
    .join(",")}`;

if (what.includes("title")) {
  const page = await frontEnd();
  for (const [n, arena] of ARENAS.entries()) {
    const cars = [CARS[(n * 4) % 13], CARS[(n * 4 + 1) % 13], CARS[(n * 4 + 2) % 13], CARS[(n * 4 + 3) % 13]];
    const paints = [0, 1, 2, 3].map((i) => (n * 4 + i) % PAINTS.length);
    await page.evaluate(
      ([arena, q]) => {
        const fe = (window as unknown as { fe: Record<string, any> }).fe;
        fe.game.clip = false;
        const orig = fe.__ap ?? fe.attractParams.bind(fe);
        fe.__ap = orig;
        fe.attractParams = (a: string) => {
          const p = orig(a);
          for (const [k, v] of new URLSearchParams(q as string)) p.set(k, v);
          p.set("seed", "7");
          return p;
        };
        fe.attractArena = ["stadium", "melee", "tundra", "atomic", "downtown", "plaza", "roadkill", "dungeon"].indexOf(
          arena as string,
        );
        fe.attract();
      },
      [arena, params(cars, paints)] as const,
    );
    for (const [m, wait] of [2500, 3000, 3000].entries()) {
      await page.waitForTimeout(wait);
      await worldShots(page, `title-${arena}-${m}`, "title", cars, paints, "window.fe.game");
    }
  }
  await page.close();
}

if (what.includes("game")) {
  for (const [n, arena] of ARENAS.entries()) {
    const cars = [CARS[(n * 4 + 5) % 13], CARS[(n * 4 + 6) % 13], CARS[(n * 4 + 7) % 13], CARS[(n * 4 + 8) % 13]];
    const paints = [0, 1, 2, 3].map((i) => (n * 4 + i + 2) % PAINTS.length);
    const page = await open(`?arena=${arena}&players=4&watch&seed=5&${params(cars, paints)}`);
    await page.waitForFunction(() => !!(window as unknown as { rb?: unknown }).rb, null, { timeout: 90000 });
    await page.waitForFunction(() => !document.getElementById("boot"), null, { timeout: 90000 });
    for (const [m, wait] of [2500, 2500].entries()) {
      await page.waitForTimeout(wait);
      await worldShots(page, `game-${arena}-${m}`, "game", cars, paints, "window.rb");
    }
    await page.close();
  }
}

// other runs' samples are kept (one place re-shot at a time)
const ran = new Set(samples.map((s) => s.where));
const old: Sample[] = existsSync(`${dir}/samples.json`) ? JSON.parse(readFileSync(`${dir}/samples.json`, "utf8")) : [];
samples.unshift(...old.filter((s) => !ran.has(s.where)));
writeFileSync(`${dir}/samples.json`, JSON.stringify(samples, null, 1));
console.log(`${dir}/samples.json (${samples.length} samples)`);
await browser.close();
