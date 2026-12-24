// The pause screen (src/ui/screens/pause.ts) at every size, 1-4 players, every panel, and online: screenshots to
// runs/ui5/pause/ and the layout check (tools/uilayout.ts) on each; exits 1 on any layout issue. Long tag names
// (10 letters) are put in. Dev server on :5230.
// Usage: node --experimental-transform-types tools/pauseshots.ts [sizes: 720,1080,1440,4k,uw,1610,p844,p667] [--online]
//   NOSHOT=1: only the 1080 / p844 shots are saved.
import { chromium, type Browser, type Page } from "playwright-core";
import { captureUrl, launchBrowser } from "./lib/capture.ts";
import { mkdirSync } from "node:fs";
import { LAYOUT_CHECK, type LayoutIssue } from "./uilayout.ts";

/** The capture server of this working tree (tools/lib/capture.ts), not the playtest server. */
const RB = await captureUrl();

const SIZES: Record<string, [number, number, boolean]> = {
  "720": [1280, 720, false],
  "1080": [1920, 1080, false],
  "1440": [2560, 1440, false],
  "4k": [3840, 2160, false],
  uw: [3440, 1440, false],
  "1610": [1920, 1200, false],
  p844: [844, 390, true],
  p667: [667, 375, true],
};
const args = process.argv.slice(2);
const pick = (args.find((a) => !a.startsWith("--")) ?? Object.keys(SIZES).join(",")).split(",");
const ONLINE = args.includes("--online");
const out = "runs/ui5/pause";
mkdirSync(out, { recursive: true });
const PADS = `window.__pads = [0,1,2,3].map((i) => ({ id: "Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13) " + i,
  index: i, connected: true, mapping: "standard", axes: [0,0,0,0], timestamp: 0,
  buttons: Array.from({ length: 17 }, () => ({ value: 0, pressed: false, touched: false })) }));
  navigator.getGamepads = () => window.__pads;`;
const LONG = ["WWWWWWWWWW", "MMMMMMMMMM", "QUEENBEE99", "WOLFGANG W"];
let issues = 0;

const ev = <T>(p: Page, code: string) => p.evaluate(code) as Promise<T>;
const noHmr = (page: Page) =>
  page.route("**/@vite/client", async (route) => {
    const res = await route.fetch();
    const body = (await res.text()).replace(
      /new WebSocket\(/g,
      "new (class { constructor() {} addEventListener() {} removeEventListener() {} send() {} close() {} })(",
    );
    await route.fulfill({ response: res, body });
  });

async function check(page: Page, name: string, save: boolean): Promise<void> {
  await page.waitForTimeout(650);
  if (save || !process.env.NOSHOT) await page.screenshot({ path: `${out}/${name}.png` });
  const list = (await page.evaluate(LAYOUT_CHECK)) as LayoutIssue[];
  issues += list.length;
  for (const i of list)
    console.log(`  LAYOUT ${name} ${i.kind}: ${i.what}${i.other ? ` / ${i.other}` : ""} @${i.rect.join(",")}`);
  console.log(`${name}: ${list.length ? `${list.length} issues` : "ok"}`);
}

/** The pause's panels, driven from the page (the pauser's input is covered by tools/pausecheck.ts). */
async function panels(page: Page, tag: string, save: boolean): Promise<void> {
  await check(page, `${tag}-main`, save);
  await ev(page, `(() => { const p = fe.screens.pause; p.armed = "quit"; p.index = p.rows.length - 1; p.draw(); })()`);
  await check(page, `${tag}-quit`, save);
  await ev(page, `fe.screens.pause.open("options")`);
  await check(page, `${tag}-options`, save);
  await ev(page, `fe.screens.pause.open("howto")`);
  await check(page, `${tag}-howto`, save);
}

async function local(browser: Browser, size: string): Promise<void> {
  const [w, hh, phone] = SIZES[size];
  const ctx = await browser.newContext({
    viewport: { width: w, height: hh },
    ...(phone ? { isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : {}),
  });
  await ctx.addInitScript(PADS);
  const page = await ctx.newPage();
  await noHmr(page);
  page.on("pageerror", (e) => console.log("pageerror", e.message));
  await page.goto(`${RB}/?menu=title${phone ? "&phone" : ""}`);
  await page.waitForFunction(() => (window as any).fe?.game?.world, null, { timeout: 60000 });
  for (const n of [1, 2, 3, 4]) {
    await ev(page, `(() => { fe.closePause?.(); fe.go("loading", fe.save.players.slice(0, ${n})); })()`);
    await page.waitForFunction(() => (window as any).fe.current === "match", null, { timeout: 60000 });
    await page.waitForTimeout(800);
    await ev(
      page,
      `(() => { const L = ${JSON.stringify(LONG)}; fe.game.hud.names = fe.game.world.cars.map((c, i) => L[i] ?? "");
        fe.game.world.cars.forEach((c, i) => (c.score = [7, 12, 3, 9][i])); fe.openPause(${n - 1}); })()`,
    );
    await panels(page, `${size}-${n}p`, size === "1080" || size === "p844");
  }
  await ctx.close();
}

/** Online: a host alone in a room with CPU cars (the battle keeps running under the pause). */
async function online(browser: Browser, size: string): Promise<void> {
  const [w, hh, phone] = SIZES[size];
  const ctx = await browser.newContext({
    viewport: { width: w, height: hh },
    ...(phone ? { isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : {}),
  });
  await ctx.addInitScript("navigator.getGamepads = () => []");
  const page = await ctx.newPage();
  await noHmr(page);
  page.on("pageerror", (e) => console.log("pageerror", e.message));
  await page.goto(`${RB}/?menu=online${phone ? "&phone" : ""}`);
  await page.waitForFunction(() => (window as any).fe?.current === "online", null, { timeout: 90000 });
  const key = async (k: string) => {
    await page.keyboard.down(k);
    await page.waitForTimeout(70);
    await page.keyboard.up(k);
    await page.waitForTimeout(300);
  };
  for (let k = 0; k < 6 && (await ev<string>(page, "fe.current")) !== "setup"; k++) await key("Enter");
  if ((await ev<string>(page, "fe.current")) !== "setup") {
    console.log(`online ${size}: couldn't open a room (relay?) - skipped`);
    issues++;
    return ctx.close();
  }
  await ev(page, "fe.save.rules.bots = 3");
  await key("Enter");
  await key("Enter");
  for (let k = 0; k < 10 && (await ev<string>(page, "fe.current")) === "cars"; k++) {
    await key("ArrowUp");
    await ev(
      page,
      "(() => { const c = fe.screens.cars; c.state.joined().forEach((i) => (c.state.seats[i].row = c.state.rows().length - 1)); })()",
    );
    await key("Enter");
    await page.waitForTimeout(500);
  }
  await page.waitForFunction(() => (window as any).fe.current === "match", null, { timeout: 90000 });
  await page.waitForTimeout(1500);
  const seat = await ev<number>(page, "fe.input.players.findIndex((p) => p.connected)");
  await ev(page, `fe.openPause(${Math.max(0, seat)})`);
  const t0 = await ev<number>(page, "fe.game.world.time");
  await panels(page, `${size}-online`, true);
  const t1 = await ev<number>(page, "fe.game.world.time");
  const on = await ev<boolean>(page, "fe.screens.pause.el.classList.contains('online')");
  console.log(`online ${size}: pause shows LIVE ${on}, battle ran on ${t0.toFixed(1)} -> ${t1.toFixed(1)}`);
  if (!on || !(t1 > t0)) issues++;
  await ctx.close();
}

const browser = await launchBrowser({
  executablePath: "/usr/bin/chromium",
  headless: true,
  args: ["--use-angle=vulkan", "--enable-features=Vulkan", "--ignore-gpu-blocklist", "--mute-audio"],
});
for (const s of pick) if (SIZES[s]) await (ONLINE ? online : local)(browser, s);
await browser.close();
console.log(`layout issues: ${issues}`);
process.exitCode = issues ? 1 : 0;
