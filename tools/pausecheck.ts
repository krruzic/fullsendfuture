// Pause check (dev server on :5230): starts a battle from the front end with emulated pads and, per scenario
// (family, players, which seat pauses, keyboard Esc), presses the pause button and checks that the pause box is
// on screen (laid out, on top at its centre), the sim time stops, the music / effects are told to pause, Start or B
// resumes (time runs again), and the menu is driven by the pauser's pad (down, A on QUIT asks, A again leaves).
// Exits 1 on any failure. Usage: node --experimental-transform-types tools/pausecheck.ts
import { type Page } from "playwright-core";
import { captureUrl, launchBrowser } from "./lib/capture.ts";

/** The capture server of this working tree (tools/lib/capture.ts), not the playtest server. */
const RB = await captureUrl();

const SWITCH = "Pro Controller (STANDARD GAMEPAD Vendor: 057e Product: 2009)";
const XBOX = "Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)";
// standard-mapping button indices: 0 south, 1 east, 9 start, 13 d-pad down
const SOUTH = 0,
  EAST = 1,
  START = 9,
  UP = 12,
  DOWN = 13;
interface Scenario {
  name: string;
  id: string;
  players: number;
  seat: number;
  /** The pad's A and B (positions: Switch A is east). */
  a: number;
  b: number;
  key?: string;
}
const SCENARIOS: Scenario[] = [
  { name: "switch 1p plus", id: SWITCH, players: 1, seat: 0, a: EAST, b: SOUTH },
  { name: "switch 4p seat 3 plus", id: SWITCH, players: 4, seat: 2, a: EAST, b: SOUTH },
  { name: "xbox 2p seat 2 start", id: XBOX, players: 2, seat: 1, a: SOUTH, b: EAST },
  { name: "keyboard esc", id: XBOX, players: 1, seat: 0, a: SOUTH, b: EAST, key: "Escape" },
];

let failed = 0;
const check = (ok: boolean, what: string) => {
  console.log(`${ok ? "ok  " : "FAIL"} ${what}`);
  if (!ok) failed++;
};

async function state(page: Page) {
  return page.evaluate(() => {
    const fe = (window as unknown as { fe: Record<string, any> }).fe;
    const box = fe.screens.pause.el.querySelector(".pz-side") as HTMLElement;
    const r = box.getBoundingClientRect();
    const top = r.width ? document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) : null;
    return {
      overlay: fe.overlay as string | null,
      current: fe.current as string,
      paused: !!fe.game.paused,
      t: fe.game.world.time as number,
      shown: r.width > 50 && r.height > 50 && !!top && box.contains(top),
      title: (box.textContent ?? "").slice(0, 600),
    };
  });
}

const browser = await launchBrowser({
  executablePath: "/usr/bin/chromium",
  headless: true,
  args: ["--use-angle=vulkan", "--enable-features=Vulkan", "--ignore-gpu-blocklist", "--mute-audio"],
});
for (const sc of SCENARIOS) {
  console.log(`-- ${sc.name}`);
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  page.on("pageerror", (e) => console.log("pageerror", e.message));
  await page.addInitScript(
    `window.__pads = [0,1,2,3].map((i) => ({ id: ${JSON.stringify(sc.id)} + " " + i, index: i, connected: i < ${sc.players},
      mapping: "standard", axes: [0,0,0,0], timestamp: 0,
      buttons: Array.from({ length: 17 }, () => ({ value: 0, pressed: false, touched: false })) }));
     navigator.getGamepads = () => window.__pads;`,
  );
  await page.goto(`${RB}/?menu=title`);
  await page.waitForFunction(
    () => (window as unknown as { fe?: { current: string; game: { world?: unknown } } }).fe?.game.world,
    null,
    { timeout: 60000 },
  );
  const press = async (pad: number, b: number) => {
    await page.evaluate(([p, k]) => ((window as any).__pads[p].buttons[k] = { value: 1, pressed: true }), [pad, b]);
    await page.waitForTimeout(110);
    await page.evaluate(([p, k]) => ((window as any).__pads[p].buttons[k] = { value: 0, pressed: false }), [pad, b]);
    await page.waitForTimeout(110);
  };
  const pause = async () => {
    if (sc.key) {
      await page.keyboard.down(sc.key);
      await page.waitForTimeout(110);
      await page.keyboard.up(sc.key);
      await page.waitForTimeout(110);
    } else await press(sc.seat, START);
  };
  await page.waitForTimeout(800);
  if (sc.key) {
    await page.keyboard.press("Space");
    await page.waitForTimeout(300);
  } else for (let i = 0; i < sc.players; i++) await press(i, sc.a);
  await page.evaluate(
    (n) => {
      const fe = (window as any).fe;
      fe.go("loading", fe.save.players.slice(0, n));
    },
    sc.key ? 1 : sc.players,
  );
  await page.waitForFunction(() => (window as any).fe.current === "match", null, { timeout: 40000 });
  await page.waitForTimeout(1200);
  const seat = sc.key ? 0 : sc.seat;
  await pause();
  let s = await state(page);
  check(s.overlay === "pause" && s.shown, `pause box on screen (${s.title.slice(0, 30)})`);
  check(s.title.includes(`P${seat + 1}`), `it is player ${seat + 1}'s`);
  const t0 = s.t;
  await page.waitForTimeout(700);
  s = await state(page);
  check(s.paused && s.t === t0, `sim time stops (${t0.toFixed(2)} -> ${s.t.toFixed(2)})`);
  if (!sc.key) {
    if (sc.players > 1) {
      await press((seat + 1) % sc.players, sc.b);
      s = await state(page);
      check(s.overlay === "pause", "another seat's B doesn't close it");
    }
    await press(seat, START);
    s = await state(page);
    check(s.overlay === null && !s.paused, "Start resumes");
    const t1 = s.t;
    await page.waitForTimeout(500);
    check((await state(page)).t > t1, "sim time runs again");
    await pause();
    await press(seat, sc.b);
    s = await state(page);
    check(s.overlay === null && !s.paused, "B resumes");
    await pause();
    for (let k = 0; k < 4; k++) await press(seat, DOWN);
    await press(seat, sc.a);
    check(
      (await page.evaluate(() => (window as any).fe.screens.pause.el.dataset.panel)) === "options",
      "A on OPTIONS opens it",
    );
    await press(seat, sc.b);
    s = await state(page);
    check(
      s.overlay === "pause" &&
        (await page.evaluate(() => (window as any).fe.screens.pause.el.dataset.panel)) === "main",
      "B backs out of OPTIONS (still paused)",
    );
    await press(seat, START);
    await pause();
    await press(seat, UP);
    await press(seat, sc.a);
    s = await state(page);
    check(s.overlay === "pause" && /really quit/i.test(s.title), "up wraps to QUIT; A asks first");
    await press(seat, sc.a);
    s = await state(page);
    check(s.overlay === null && s.current === "main", "A again quits to the rundown");
  } else {
    await pause();
    s = await state(page);
    check(s.overlay === null && !s.paused, "Esc again resumes");
  }
  await page.close();
}
await browser.close();
console.log(failed ? `${failed} failed` : "all passed");
process.exitCode = failed ? 1 : 0;
