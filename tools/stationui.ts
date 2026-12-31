// The Station in the menus: its card on the arena select, the venue map, the loading card, and a battle on a phone's preset and
// on LOW, to runs/station/ui/*.jpg.
//   node --experimental-transform-types tools/stationui.ts
import { mkdirSync } from "node:fs";
import { captureUrl, launchBrowser } from "./lib/capture.ts";

const RB = await captureUrl();
mkdirSync("runs/station/ui", { recursive: true });
const browser = await launchBrowser({ executablePath: "/usr/bin/chromium", headless: true });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
page.on("pageerror", (e) => console.log("!", String(e).slice(0, 200)));
const shot = async (n: string) => (
  await page.screenshot({ path: `runs/station/ui/${n}.jpg`, type: "jpeg", quality: 88 }),
  console.log(n)
);
for (const q of ["low", "mobile"]) {
  await page.goto(`${RB}/?players=1&arena=station&seed=1&hour=17.55&quality=${q}`);
  await page.waitForFunction(() => (window as any).rb?.arenaLoaded, null, { timeout: 90000 });
  await page.evaluate(() => (window as any).rb.arenaLoaded);
  await page.waitForTimeout(3500);
  await shot(`battle-${q}`);
}
await page.goto(`${RB}/?arena=station&menu=setup`);
await page.waitForTimeout(6000);
await shot("menu-setup");
const fe = await page.evaluate(() => Object.keys((window as any).fe ?? (window as any).rb?.fe ?? {}).slice(0, 30));
console.log(fe.join(" "));
await page.evaluate(() => {
  const fe = (window as any).fe;
  fe.save.rules.arena = "station";
  fe.go("setup");
});
await page.waitForTimeout(3500);
await shot("menu-card");
await page.evaluate(() => {
  const fe = (window as any).fe;
  fe.save.rules.arena = "station";
  fe.go("loading", fe.save.players.slice(0, 1));
});
await page.waitForTimeout(1600);
await shot("menu-loading");
await page.waitForFunction(() => (window as any).fe.current !== "loading", null, { timeout: 60000 });
for (const t of [0, 1, 2, 3]) {
  await page.waitForTimeout(t ? 1500 : 200);
  await shot(`menu-open${t}`);
}
await browser.close();
