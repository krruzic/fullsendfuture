// Screenshots of the tags (runs/tags/): a seeded record book (four tags with a season of made-up matches folded in
// through the real stats model), the main menu's Records row, the car select's "who's driving?" picker and
// on-screen keyboard, tags on the columns, the HUD's names and kill feed in a real battle, the results, then the
// record book's three pages, the tag actions and the rename keyboard. Checks the battle was recorded. Four fake
// Xbox pads (navigator.getGamepads). Dev server on :5230.
// Usage: node --experimental-transform-types tools/tagshots.ts
import { type Page } from "playwright-core";
import { captureUrl, launchBrowser } from "./lib/capture.ts";
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { TagBook, type KeyStore } from "../src/tags/book.ts";
import { MatchLog } from "../src/tags/stats.ts";
import type { GameEvent } from "../src/sim/world.ts";
import { defaultPlayer } from "../src/ui/setup.ts";

/** The capture server of this working tree (tools/lib/capture.ts), not the playtest server. */
const CAP = await captureUrl();

const dir = "runs/tags";
mkdirSync(dir, { recursive: true });

// ── a season for four tags ──
const mem = new Map<string, string>();
const store: KeyStore = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => void mem.set(k, v) };
let t0 = Date.UTC(2026, 10, 2);
const book = new TagBook(store, { now: () => (t0 += 3_600_000) });
const names = ["KRIS", "MAXINE", "ZED", "JO"];
const ids = names.map((n, i) => {
  const s = defaultPlayer(i);
  s.car = ["vortex", "brawler", "glider", "inferno"][i];
  return book.add(n, s)!;
});
let seed = 7;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const WEAPONS = ["pea", "gatling", "grenade", "missile", "sonic", "mine", "plasma", "rocket"] as const;
const ARENAS = ["stadium", "melee", "tundra", "atomic", "downtown", "plaza", "roadkill", "dungeon"];
const CARS = ["vortex", "brawler", "glider", "inferno", "apex", "stomper"];
const skill = [1.3, 1, 0.8, 0.9];
for (let m = 0; m < 26; m++) {
  const seats = [0, 1, 2, 3].filter((i) => i === 0 || rnd() < 0.8);
  const n = seats.length + 1;
  const log = new MatchLog(n);
  const car = (alive = true) => ({
    alive,
    body: { vel: { x: 18 + rnd() * 20, y: 0, z: 0 }, airTime: rnd() < 0.12 ? 1 : 0, wingsOpen: rnd() < 0.5 ? 1 : 0 },
  });
  const score = Array(n).fill(0);
  for (let tick = 0; tick < 2400 && Math.max(...score) < 10; tick++) {
    const ev: GameEvent[] = [];
    for (let c = 0; c < n; c++)
      if (rnd() < 0.03) {
        const w = WEAPONS[Math.floor(rnd() * WEAPONS.length)];
        ev.push({ type: "fire", car: c, weapon: w, pos: { x: 0, y: 0, z: 0 }, dir: { x: 0, y: 0, z: 1 } });
        const k = c < seats.length ? skill[seats[c]] : 0.7;
        if (rnd() < 0.35 * k) {
          const v = (c + 1 + Math.floor(rnd() * (n - 1))) % n;
          ev.push({ type: "hit", car: v, by: c, dmg: 20, pos: { x: 0, y: 0, z: 0 }, weapon: w, shielded: false });
          if (rnd() < 0.22 * k) {
            ev.push({ type: "kill", victim: v, killer: c, weapon: w });
            score[c]++;
          }
        }
      }
    if (rnd() < 0.002) ev.push({ type: "kill", victim: Math.floor(rnd() * n), killer: -1, weapon: "wreck" });
    if (rnd() < 0.003) ev.push({ type: "wheelOff", car: Math.floor(rnd() * n), wheel: 0, pos: { x: 0, y: 0, z: 0 } });
    log.tick({ dt: 1 / 60, cars: Array.from({ length: n }, () => car()) }, ev);
  }
  const win = score.indexOf(Math.max(...score));
  book.record(
    log,
    {
      arena: ARENAS[Math.floor(rnd() * rnd() * ARENAS.length)],
      winner: win,
      at: (t0 += 86_400_000 / 3),
      cars: score.map((s, c) => ({ team: c, model: CARS[Math.floor(rnd() * rnd() * CARS.length)], score: s })),
    },
    [...seats.map((i) => ids[i]), null],
  );
}
book.setSeats([ids[0]]);
const SEEDED = mem.get("rushbattle.tags")!;
writeFileSync(`${dir}/seed.json`, book.export());

// ── the browser ──
const PADS = `
  localStorage.setItem("rushbattle.tags", ${JSON.stringify(SEEDED)});
  window.__pads = [0, 1, 2, 3].map((i) => ({
    id: "Xbox 360 Controller (XInput STANDARD GAMEPAD) " + i, index: i, connected: true, mapping: "standard",
    axes: [0, 0, 0, 0], timestamp: 0,
    buttons: Array.from({ length: 17 }, () => ({ value: 0, pressed: false, touched: false })),
  }));
  navigator.getGamepads = () => window.__pads;
`;
const A = 0,
  B = 1,
  RB = 5,
  START = 9,
  UP = 12,
  DOWN = 13,
  LEFT = 14,
  RIGHT = 15;

async function press(page: Page, pad: number, button: number): Promise<void> {
  const set = (on: boolean) =>
    page.evaluate(
      ([p, b, v]) => {
        (window as unknown as { __pads: { buttons: { value: number; pressed: boolean }[] }[] }).__pads[p].buttons[b] = {
          value: v ? 1 : 0,
          pressed: !!v,
        };
      },
      [pad, button, on ? 1 : 0] as const,
    );
  await set(true);
  await page.waitForTimeout(90);
  await set(false);
  await page.waitForTimeout(90);
}

const browser = await launchBrowser({
  executablePath: "/usr/bin/chromium",
  headless: true,
  args: ["--use-angle=vulkan", "--enable-features=Vulkan", "--ignore-gpu-blocklist"],
});
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
page.on("pageerror", (e) => console.log("pageerror", e.message));
page.on("console", (m) => m.type() === "error" && console.log("console", m.text()));
await page.addInitScript(PADS);
await page.route("**/@vite/client", async (route) => {
  const res = await route.fetch();
  const body = (await res.text()).replace(
    /new WebSocket\(/g,
    "new (class { constructor() {} addEventListener() {} removeEventListener() {} send() {} close() {} })(",
  );
  await route.fulfill({ response: res, body });
});
await page.goto(`${CAP}/?menu=title`);
const at = (s: string, timeout = 60000) =>
  page.waitForFunction((n) => (window as unknown as { fe?: { current: string } }).fe?.current === n, s, { timeout });
await at("title");
await page.evaluate(() => document.fonts.ready);
const fe = <T = unknown>(code: string) => page.evaluate(`(() => { const fe = window.fe; ${code} })()`) as Promise<T>;
const shot = async (n: string, wait = 600) => {
  await page.waitForTimeout(wait);
  await page.screenshot({ path: `${dir}/${n}.png` });
  console.log(`${dir}/${n}.png`);
};

await page.waitForTimeout(3000);
// the first A seats the pad, the second goes on
await press(page, 0, A);
await page.waitForTimeout(600);
await press(page, 0, A);
await at("main");
await press(page, 0, DOWN);
await shot("01-main", 900);
await fe(`fe.go("cars")`);
await page.waitForTimeout(400);
await press(page, 1, A);
await press(page, 2, A);
await shot("02-cars-picker", 1500);
// P2 makes a new tag on the keyboard: ACE
await press(page, 1, UP);
await press(page, 1, A);
await press(page, 1, A);
await press(page, 1, RIGHT);
await press(page, 1, RIGHT);
await press(page, 1, A);
await press(page, 1, RIGHT);
await press(page, 1, RIGHT);
await press(page, 1, A);
await press(page, 1, DOWN);
await shot("03-keyboard", 500);
await press(page, 1, START);
// P3 picks the tag above GUEST / NEW TAG (the last of the saved ones)
await press(page, 2, UP);
await press(page, 2, UP);
await press(page, 2, A);
await shot("04-cars-tags", 1200);
for (const p of [0, 1, 2]) {
  await fe(`fe.screens.cars.state.seats[${p}].row = fe.screens.cars.state.rows().length - 1`);
  await press(page, p, A);
}
await at("loading", 20000);
await at("match", 30000);
await page.waitForTimeout(1500);
// kills between steps: hand their events to the HUD and the tags log as a step would
const kill = (victim: number, killer: number, weapon: string) =>
  fe(
    `const w = fe.game.world; const n = w.events.length; w.kill(w.cars[${victim}], ${killer}, "${weapon}"); const ev = w.events.slice(n); fe.game.hud.handle(w, ev); fe.game.onEvents(w, ev);`,
  );
await kill(1, 0, "missile");
await kill(0, 2, "gatling");
await shot("05-hud", 900);
const lineup = await fe<string[]>(`return fe.tags.lineup`);
await fe(`const w = fe.game.world; w.cars[0].score = w.T.rules.killsToWin - 1;`);
await kill(2, 0, "rocket");
await at("results", 20000);
await shot("06-results", 2200);
const rec = await fe<{ name: string; matches: number; kills: number }[]>(
  `return fe.tags.lineup.map((id) => ({ name: fe.tags.book.name(id), matches: fe.tags.book.get(id)?.stats.matches, kills: fe.tags.book.get(id)?.stats.kills }))`,
);
console.log("lineup", lineup, "recorded", JSON.stringify(rec));
await fe(`fe.go("records")`);
await page.waitForTimeout(600);
await press(page, 0, DOWN);
await shot("07-records", 1200);
await press(page, 0, RB);
await shot("08-weapons", 500);
await press(page, 0, RB);
await shot("09-rivals", 500);
await press(page, 0, RB);
await press(page, 0, A);
await press(page, 0, RIGHT);
await press(page, 0, A);
await shot("10-delete-confirm", 400);
await press(page, 0, LEFT);
await press(page, 0, A);
await shot("11-rename", 500);
await page.close();
await browser.close();
execFileSync("montage", [
  ...execFileSync("ls", [dir])
    .toString()
    .trim()
    .split("\n")
    .filter((f) => /^\d\d-.*\.png$/.test(f))
    .map((f) => `${dir}/${f}`),
  "-tile",
  "4x",
  "-geometry",
  "640x360+4+4",
  "-background",
  "#000",
  `${dir}/sheet.jpg`,
]);
console.log(`${dir}/sheet.jpg`);
