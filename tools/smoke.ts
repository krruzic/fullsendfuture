// Release smoke test (docs/deploy.md): loads the landing page (/), then the game's title screen (/play) and a 2-player
// battle of CPU drivers (/play?watch...) in headless Chromium against a URL, for 20 s real time, then three battles in one
// page through the loading card (another arena, back, and a rematch in the same one), and fails on any page
// error or console error, a landing page without its PLAY link, a title that never shows, or a battle that doesn't
// run. Screenshots in runs/smoke/. On the dev server (http://localhost:5230/) / is the game too, so the landing check
// is skipped there (its page is /site/).
// Usage: node --experimental-transform-types tools/smoke.ts [url] [arena] (default https://fsf.couchbox.games/)
import { launchBrowser } from "./lib/capture.ts";
import { mkdirSync } from "node:fs";

const url = process.argv[2] ?? "https://fsf.couchbox.games/";
const arena = process.argv[3] ?? "melee";
const play = new URL("play", url).href;
mkdirSync("runs/smoke", { recursive: true });
const browser = await launchBrowser({
  executablePath: "/usr/bin/chromium",
  headless: true,
  args: ["--use-angle=vulkan", "--enable-features=Vulkan", "--ignore-gpu-blocklist", "--mute-audio"],
});
const errors: string[] = [];
let ok = true;
try {
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  page.on("pageerror", (e) => errors.push(`pageerror: ${e}`));
  page.on("console", (m) => m.type() === "error" && errors.push(`console: ${m.text()}`));
  page.on("requestfailed", (r) => {
    const why = r.failure()?.errorText;
    // (a clip still loading when the page is left, or given back by the page's own player: not a fault)
    if (r.resourceType() === "media" && why === "net::ERR_ABORTED") return;
    errors.push(`failed: ${r.url()} ${why}`);
  });
  await page.goto(url);
  const link = await page.$("a.play");
  if (!link) console.log("/ is the game here (dev server?): landing page not checked");
  else {
    const href = await link.getAttribute("href");
    if (href !== "/play") errors.push(`landing page: PLAY goes to ${href}`);
    await page.screenshot({ path: "runs/smoke/landing.jpg", type: "jpeg", quality: 85 });
    console.log("landing page ok");
  }
  const t0 = Date.now();
  await page.goto(play);
  await page.waitForFunction(() => !document.getElementById("boot") && document.querySelector(".logo"), null, {
    timeout: 60000,
  });
  console.log(`title up in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  await page.waitForTimeout(4000);
  await page.screenshot({ path: "runs/smoke/title.jpg", type: "jpeg", quality: 85 });
  await page.goto(`${play}?players=2&watch&arena=${arena}`);
  await page.waitForFunction(() => (window as unknown as { rb?: { world?: unknown } }).rb?.world, null, {
    timeout: 60000,
  });
  await page.evaluate(() => (window as unknown as { rb: { arenaLoaded: Promise<void> } }).rb.arenaLoaded);
  await page.waitForTimeout(20000);
  type W = { time: number; cars: { score: number; body: { pos: { x: number; z: number } } }[] };
  const s = await page.evaluate(() => {
    const w = (window as unknown as { rb: { world: W } }).rb.world;
    return { time: w.time, scores: w.cars.map((c) => c.score) };
  });
  await page.screenshot({ path: "runs/smoke/battle.jpg", type: "jpeg", quality: 85 });
  console.log(`battle: ${s.time.toFixed(1)} s of match time, scores ${s.scores.join(" ")}`);
  if (s.time < 10) ok = false;
  // one page, several matches: what a match leaves behind has to serve the next one
  await page.goto(`${play}?attract=${arena}`);
  await page.waitForFunction(() => !document.getElementById("boot"), null, { timeout: 60000 });
  type Fe = {
    current: string;
    save: { players: unknown[]; rules: { arena: string; bots: number } };
    game: { world: { time: number } };
    go(name: string, arg?: unknown): void;
  };
  for (const a of [arena === "hirise" ? "melee" : "hirise", arena, arena]) {
    await page.evaluate((a) => {
      const fe = (window as unknown as { fe: Fe }).fe;
      fe.save.rules.arena = a;
      fe.save.rules.bots = 3;
      fe.go("setup");
      fe.go("loading", fe.save.players.slice(0, 1));
    }, a);
    await page.waitForFunction(
      () => {
        const fe = (window as unknown as { fe: Fe }).fe;
        return fe.current === "match" && fe.game.world.time > 2;
      },
      null,
      { timeout: 60000 },
    );
    console.log(`through the menus: a battle in ${a}`);
  }
} catch (e) {
  errors.push(String(e));
} finally {
  await browser.close();
}
for (const e of errors) console.log(e);
if (errors.length || !ok) {
  console.log("SMOKE FAILED");
  process.exit(1);
}
console.log("smoke ok (runs/smoke/landing.jpg, title.jpg, battle.jpg)");
