// HUD screenshots: every HUD state at 1, 2, 3 and 4 players (plus 720p and 4K) over real CPU battles on the dev
// server (:5230), states forced through the sim (kills, pickups, shields, hits, wins) so each shot shows what it is
// meant to; a contact sheet and the 25% squint sheet. Output: runs/hud2/<name>.png, sheet.jpg, squint.jpg.
// `gauge`: the speedometer / shift light states (auto and manual boxes, 1-4 players, 720p to 4K) into runs/hud3/.
// Every shot is also a layout check: the HUD reports its panels (Hud.boxes) and overlaps are printed.
// Usage: node --experimental-transform-types tools/hudshots.ts [name ... | gauge]
import { type Page } from "playwright-core";
import { captureUrl, launchBrowser } from "./lib/capture.ts";
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";

/** The capture server of this working tree (tools/lib/capture.ts), not the playtest server. */
const RB = await captureUrl();

type Shot = {
  url: string;
  skip: number;
  size?: [number, number];
  set?: string;
  adv?: number;
  /** [car, gear, revs]: drive there for real before `set` (the CPU steers; we work the gas, brake and shifts). */
  drive?: [number, number, number][];
  /** After driving, these cars shift up (a real shift event: clean at the light). */
  shiftUp?: number[];
};
// `set` runs in the page with w (the World), rb (the Game), ev(list) (feeds events to the HUD) in scope; `adv`:
// seconds stepped after it (default 0.4). `drive` gets cars to a gear and revs by driving (src/sim/gearbox.ts revs).
const M = "stock.manual.stock.stock";
const MP = "v8.manualpro.slicks.light";
const A = "stock.auto.stock.stock";
// the speedometer and shift light (runs/hud3)
const GAUGE: Record<string, Shot> = {
  "g1-auto": { url: `players=1&arena=stadium&parts=${A}`, skip: 4, drive: [[0, 2, 0.7]], adv: 0.02 },
  "g1-manual-green": { url: `players=1&arena=stadium&parts=${M}`, skip: 4, drive: [[0, 1, 0.66]], adv: 0.02 },
  "g1-manual-amber": { url: `players=1&arena=stadium&parts=${M}`, skip: 4, drive: [[0, 1, 0.8]], adv: 0.02 },
  "g1-manual-shift": { url: `players=1&arena=stadium&parts=${M}`, skip: 4, drive: [[0, 1, 0.9]], adv: 0.02 },
  "g1-manual-limit": { url: `players=1&arena=tundra&parts=${M}`, skip: 4, drive: [[0, 1, 0.99]], adv: 0.3 },
  "g1-manual-bog": { url: `players=1&arena=plaza&parts=${M}`, skip: 4, drive: [[0, 3, 0.25]], adv: 0.02 },
  "g1-manual-clean": {
    url: `players=1&arena=stadium&parts=${M}`,
    skip: 4,
    drive: [[0, 1, 0.9]],
    shiftUp: [0],
    adv: 0.08,
  },
  "g2-mixed": {
    url: `players=2&arena=melee&parts=${M},${A}`,
    skip: 5,
    drive: [
      [0, 1, 0.9],
      [1, 2, 0.5],
    ],
    adv: 0.02,
  },
  "g3-manual": {
    url: `players=3&arena=dungeon&parts=${M},${M},${M}`,
    skip: 5,
    drive: [
      [0, 1, 0.66],
      [1, 1, 0.8],
      [2, 2, 0.25],
    ],
    adv: 0.02,
  },
  "g4-manual": {
    url: `players=4&arena=downtown&kills=10&parts=${M},${M},${MP},${M}`,
    skip: 5,
    drive: [
      [0, 1, 0.66],
      [1, 1, 0.8],
      [2, 1, 0.9],
      [3, 2, 0.25],
    ],
    set: `w.cars[0].weapon="missile";w.cars[0].ammo=4;
      w.cars[1].shieldUntil=w.time+6;w.cars[1].weapon="gatling";w.cars[1].ammo=38;kill(2,0,"missile");
      ev({type:"pickup",car:3,kind:"plasma",pos:w.cars[3].body.pos});`,
    adv: 0.3,
  },
  "g4-auto": {
    url: `players=4&arena=tundra&kills=10&parts=${A},${A},${A},${A}`,
    skip: 5,
    drive: [
      [0, 1, 0.6],
      [1, 1, 0.9],
      [2, 1, 0.75],
      [3, 2, 0.5],
    ],
    adv: 0.02,
  },
  "g4-rules": { url: `players=4&arena=stadium&rules=chaos&parts=${M},${A},${MP},${A}`, skip: 8 },
  "g4-720": {
    url: `players=4&arena=atomic&parts=${M},${A},${M},${A}`,
    skip: 5,
    size: [1280, 720],
    drive: [
      [0, 1, 0.9],
      [2, 2, 0.25],
    ],
    set: `kill(1,0,"rocket");`,
    adv: 0.05,
  },
  "g4-4k": {
    url: `players=4&arena=plaza&time=5&parts=${M},${A},${M},${A}`,
    skip: 5,
    size: [3840, 2160],
    drive: [
      [0, 1, 0.99],
      [2, 1, 0.9],
    ],
    adv: 0.3,
  },
  "g1-720": { url: `players=1&arena=roadkill&parts=${M}`, skip: 4, size: [1280, 720], drive: [[0, 1, 0.9]], adv: 0.02 },
  "g2-ultrawide": {
    url: `players=2&arena=plaza&parts=${M},${M}`,
    skip: 5,
    size: [3440, 1440],
    drive: [
      [0, 1, 0.9],
      [1, 2, 0.25],
    ],
    adv: 0.02,
  },
  "g4-1610": {
    url: `players=4&arena=stadium&parts=${M},${M},${M},${M}`,
    skip: 5,
    size: [1920, 1200],
    drive: [
      [0, 1, 0.66],
      [1, 1, 0.8],
      [2, 1, 0.9],
      [3, 2, 0.25],
    ],
    adv: 0.02,
  },
};

const S: Record<string, Shot> = {
  "p1-battle": {
    url: "players=1&arena=stadium&kills=10",
    skip: 8,
    set: `w.cars[0].score=3;w.cars[1].score=5;w.cars[0].weapon="missile";w.cars[0].ammo=4;
      ev({type:"kill",victim:2,killer:1,weapon:"plasma"});ev({type:"pickup",car:0,kind:"missile",pos:w.cars[0].body.pos});`,
  },
  "p2-battle": {
    url: "players=2&arena=melee&kills=10",
    skip: 9,
    set: `w.cars[0].score=4;w.cars[1].score=2;w.cars[1].shieldUntil=w.time+19;w.cars[1].hp=w.cars[1].T.car.hp*0.4;
      w.cars[0].weapon="gatling";w.cars[0].ammo=38;w.cars[1].weapon="plasma";w.cars[1].ammo=2;
      ev({type:"kill",victim:2,killer:0,weapon:"gatling"});ev({type:"kill",victim:3,killer:1,weapon:"rocket"});
      ev({type:"hit",car:1,by:3,dmg:10,pos:w.cars[3].body.pos,weapon:"gatling",shielded:true});`,
  },
  "p4-battle": {
    url: "players=4&arena=downtown&kills=10",
    skip: 10,
    set: `w.cars[0].score=3;w.cars[1].score=1;w.cars[2].score=2;w.cars[3].score=0;
      w.cars[0].weapon="missile";w.cars[0].ammo=4;w.cars[1].shieldUntil=w.time+6;w.cars[1].hp=w.cars[1].T.car.hp*0.2;
      w.cars[1].weapon="gatling";w.cars[1].ammo=38;w.cars[3].weapon="plasma";w.cars[3].ammo=2;
      ev({type:"hit",car:1,by:2,dmg:12,pos:w.cars[2].body.pos,weapon:"gatling",shielded:false});
      ev({type:"hit",car:1,by:3,dmg:12,pos:w.cars[3].body.pos,weapon:"gatling",shielded:false});
      kill(2,0,"missile");ev({type:"pickup",car:3,kind:"plasma",pos:w.cars[3].body.pos});`,
  },
  "p4-wrecked-self": { url: "players=4&arena=atomic", skip: 9, set: `kill(0,-1,"wreck");kill(3,1,"ram");` },
  "p4-clock": {
    url: "players=4&arena=plaza&kills=0&time=3&ammo=infinite",
    skip: 12,
    set: `w.cars[0].score=2;w.cars[2].score=1;`,
  },
  "p4-rules": { url: "players=4&arena=stadium&rules=chaos", skip: 3 },
  "p4-hill": { url: "players=4&arena=melee&rules=hill", skip: 14 },
  "p4-tag": { url: "players=4&arena=downtown&rules=tag", skip: 12 },
  "p4-jugg": { url: "players=4&arena=stadium&rules=juggernaut", skip: 12 },
  "p2-stock": {
    url: "players=2&arena=tundra&mode=stock&lives=3",
    skip: 9,
    set: `w.match.lives[0]=2;w.match.lives[2]=1;`,
  },
  "p2-bomb": { url: "players=2&arena=melee&bomb=1&knockouts=1", skip: 10 },
  "p2-roulette": { url: "players=2&arena=atomic&roulette=1", skip: 24 },
  "p4-teams": { url: "players=4&arena=roadkill&teams=1", skip: 10, set: `w.cars[0].score=3;w.cars[1].score=2;` },
  "p3-battle": { url: "players=3&arena=dungeon", skip: 9, set: `w.cars[0].score=2;w.cars[2].score=1;` },
  "p4-win": { url: "players=4&arena=stadium&kills=10", skip: 8, set: `w.cars[2].score=10;w.win(2);` },
  "p2-win": { url: "players=2&arena=melee&kills=10", skip: 8, set: `w.cars[0].score=10;w.win(0);` },
  "p1-720": { url: "players=1&arena=roadkill", skip: 8, size: [1280, 720], set: `kill(1,0,"rocket");` },
  "p2-720": { url: "players=2&arena=plaza", skip: 8, size: [1280, 720], set: `kill(1,0,"rocket");` },
  "p4-4k": { url: "players=4&arena=tundra&time=5", skip: 8, size: [3840, 2160], set: `kill(1,0,"plasma");` },
};

const problems: string[] = [];

async function shoot(page: Page, name: string, s: Shot, dir: string): Promise<void> {
  await page.setViewportSize({ width: s.size?.[0] ?? 1920, height: s.size?.[1] ?? 1080 });
  await page.goto(`${RB}/?watch&bots=4&seed=5&${s.url}`);
  await page.waitForFunction(() => (window as unknown as { rb?: { world?: unknown } }).rb?.world, null, {
    timeout: 60000,
  });
  await page.evaluate(() => (window as unknown as { rb: { arenaLoaded: Promise<void> } }).rb.arenaLoaded);
  await page.waitForFunction(() => !document.getElementById("boot"), null, { timeout: 30000 });
  await page.evaluate((secs) => (window as unknown as { rb: { advance(s: number): void } }).rb.advance(secs), s.skip);
  await page.evaluate(async () => {
    (window as unknown as { gearbox: unknown }).gearbox = await import("/src/sim/gearbox.ts" as string);
  });
  if (s.drive) {
    const left = await page.evaluate(
      ([targets, ups]) => {
        type Body = { gear: number; vel: { x: number; y: number; z: number } };
        type C = { T: { car: { manual: number }; gearbox: unknown }; body: Body; alive: boolean };
        type Cmd = Record<string, number | boolean>;
        const rb = (window as unknown as { rb: Record<string, never> }).rb as unknown as {
          world: { cars: C[] };
          bots: ((w: unknown, i: number) => Cmd | null) | null;
          override: (Cmd | null)[];
          advance(s: number): void;
        };
        const gb = (window as unknown as { gearbox: Record<string, (...a: unknown[]) => number> }).gearbox;
        const w = rb.world;
        const near = (c: C, g: number, r: number) => {
          const n = gb.revs(c.T.car, c.T.gearbox, c.body);
          return c.body.gear === g && n >= r && n < r + 0.09;
        };
        const best = targets.map(() => 0);
        const got = targets.map(() => false);
        let allAt = -1;
        // until every car is at its target at once, or (each having got there) up to 4 s more of holding it
        for (let k = 0; k < 60 * 60; k++) {
          targets.forEach(([i, g, r], j) => (got[j] ||= near(w.cars[i], g, r)));
          if (targets.every(([i, g, r]) => near(w.cars[i], g, r))) break;
          if (allAt < 0 && got.every((x) => x)) allAt = k;
          if (allAt >= 0 && k - allAt > 240) break;
          for (const [j, [i, g, r]] of targets.entries()) {
            const c = w.cars[i];
            const n = gb.revs(c.T.car, c.T.gearbox, c.body);
            if (c.body.gear === g) best[j] = Math.max(best[j], n);
            const base = rb.bots?.(w, i) ?? {};
            const manual = c.T.car.manual > 0;
            // manual: shift up at 0.95 revs until the gear (or at once when the target is a bog: an early shift)
            const up = manual && c.body.gear < g && (n >= 0.95 || r < 0.4);
            const down = manual && c.body.gear > g;
            const hi = c.body.gear > g || (c.body.gear === g && n >= r + 0.03);
            rb.override[i] = {
              ...base,
              throttle: hi ? 0 : 1,
              brake: hi && n > r + 0.08 ? 0.5 : 0,
              handbrake: false,
              wings: false,
              shiftUp: up,
              shiftDown: down,
            };
          }
          rb.advance(1 / 60);
        }
        for (const i of ups) {
          rb.override[i] = { ...(rb.override[i] ?? {}), throttle: 1, brake: 0, shiftUp: true };
          rb.advance(1 / 60);
          rb.override[i] = { ...rb.override[i], shiftUp: false };
        }
        for (const [i] of targets) rb.override[i] = { ...(rb.override[i] ?? {}), throttle: 1, brake: 0 };
        return targets
          .map(([i, g, r], j) =>
            got[j] || ups.includes(i)
              ? ""
              : `${i} (gear ${w.cars[i].body.gear}, best ${best[j].toFixed(2)} in gear ${g}, wanted ${r})`,
          )
          .filter((x) => x);
      },
      [s.drive, s.shiftUp ?? []] as const,
    );
    if (left.length) problems.push(`${name}: cars ${left.join(", ")} never reached their gear / revs`);
  }
  if (s.set)
    await page.evaluate((code) => {
      const rb = (window as unknown as { rb: Record<string, never> }).rb as unknown as {
        world: { events: unknown[]; cars: unknown[]; kill(v: unknown, k: number, w: string): void };
        hud: { handle(w: unknown, e: unknown[]): void };
        rulesHud: { handle(w: unknown, e: unknown[]): void };
        fx: { handle(e: unknown[]): void };
        override: unknown[];
      };
      const w = rb.world;
      const ev = (e: unknown) => rb.hud.handle(w, [e]);
      const kill = (v: number, k: number, weapon: string) => {
        const n = w.events.length;
        w.kill(w.cars[v], k, weapon);
        const out = w.events.slice(n);
        rb.hud.handle(w, out);
        rb.fx.handle(out);
      };
      new Function("w", "rb", "ev", "kill", code)(w, rb, ev, kill);
    }, s.set);
  await page.evaluate((secs) => {
    const rb = (window as unknown as { rb: { advance(s: number): void; hud: { boxes: unknown[] | null } } }).rb;
    rb.hud.boxes = [];
    rb.advance(secs);
  }, s.adv ?? 0.4);
  await page.waitForTimeout(250);
  const drawn = (await page.evaluate(
    () => (window as unknown as { rb: { hud: { boxes: unknown[] } } }).rb.hud.boxes,
  )) as [string, number, number, number, number, number][];
  problems.push(...overlaps(name, drawn));
  console.log(`${name}: ${drawn.filter((x) => x[0] !== "view").length} panels checked`);
  await page.screenshot({ path: `${dir}/${name}.png` });
}

/** Panels that overlap (in the same view, or a screen-wide one over a view's), or a gauge / plate out of its view. */
function overlaps(name: string, b: [string, number, number, number, number, number][]): string[] {
  const out: string[] = [];
  const views = b.filter((x) => x[0] === "view");
  const panels = b.filter((x) => x[0] !== "view");
  type Box = [string, number, number, number, number, number];
  const hit = (p: Box, q: Box) => p[2] < q[2] + q[4] && q[2] < p[2] + p[4] && p[3] < q[3] + q[5] && q[3] < p[3] + p[5];
  for (let i = 0; i < panels.length; i++)
    for (let j = i + 1; j < panels.length; j++) {
      const p = panels[i],
        q = panels[j];
      if (p[1] !== q[1] && p[1] >= 0 && q[1] >= 0) continue;
      if (p[0] === q[0] && (p[0] === "chip" || p[0] === "feed" || p[0] === "strap")) continue;
      if (hit(p, q)) out.push(`${name}: ${p[0]} (view ${p[1]}) overlaps ${q[0]} (view ${q[1]})`);
    }
  for (const p of panels) {
    if (p[1] < 0 || (p[0] !== "gauge" && p[0] !== "plate")) continue;
    const v = views.find((x) => x[1] === p[1]);
    if (v && (p[2] < v[2] || p[3] < v[3] || p[2] + p[4] > v[2] + v[4] || p[3] + p[5] > v[3] + v[5]))
      out.push(`${name}: ${p[0]} (view ${p[1]}) runs out of its view`);
  }
  return out;
}

const args = process.argv.slice(2);
const gaugeRun = args.includes("gauge");
const want = args.filter((a) => a !== "gauge");
const dir = gaugeRun ? "runs/hud3" : "runs/hud2";
const SHOTS = gaugeRun ? GAUGE : S;
mkdirSync(dir, { recursive: true });
const browser = await launchBrowser({
  executablePath: "/usr/bin/chromium",
  headless: true,
  args: ["--use-angle=vulkan", "--enable-features=Vulkan", "--ignore-gpu-blocklist", "--enable-gpu-rasterization"],
});
const page = await browser.newPage();
const errors: string[] = [];
page.on("pageerror", (e) => errors.push(String(e)));
for (const [name, s] of Object.entries(SHOTS)) {
  if (want.length && !want.includes(name)) continue;
  // other agents' edits reload the dev server's page now and then: try again
  for (let k = 0; k < 3; k++)
    try {
      await shoot(page, name, s, dir);
      break;
    } catch (e) {
      if (k === 2) throw e;
    }
}
await browser.close();
if (errors.length) console.log("ERRORS:\n" + errors.slice(0, 10).join("\n"));
console.log(problems.length ? `LAYOUT:\n${problems.join("\n")}` : "layout: no overlaps");
if (!want.length) {
  const files = Object.keys(SHOTS)
    .filter((n) => !n.includes("720") && !n.includes("4k"))
    .map((n) => `${dir}/${n}.png`);
  execFileSync("montage", [...files, "-tile", "4x", "-geometry", "960x540+4+4", `${dir}/sheet.jpg`]);
  execFileSync("montage", [...files, "-tile", "4x", "-geometry", "480x270+4+4", `${dir}/squint.jpg`]);
}
