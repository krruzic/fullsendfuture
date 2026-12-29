// The 52 special liveries, three quarter front, one still each on the network's black: <out>/<car>-<n>.png
// Usage: node --experimental-transform-types tools/trailer/liveries.ts [--out=runs/trailer/liveries]
import { mkdirSync } from "node:fs";
import { captureUrl, launchBrowser } from "../lib/capture.ts";
import { CAR_IDS } from "../../src/sim/cars.ts";

const out = process.argv.find((a) => a.startsWith("--out="))?.slice(6) ?? "runs/trailer/liveries";
mkdirSync(out, { recursive: true });
const base = await captureUrl();
const browser = await launchBrowser({ label: "trailer liveries" });
for (const [k, livery] of ["special", "special2", "special3", "special4"].entries()) {
  // (every car on one page: a grid of viewports, cut up below)
  const page = await browser.newPage({ viewport: { width: 2400, height: 1500 } });
  page.on("pageerror", (e) => console.log("page:", e.message));
  await page.goto(`${base}/showroom.html?livery=${livery}&view=front34&yaw=0&cols=4&studio&lit&floor=14161d&floorr=30`);
  await page.waitForFunction("window.showroom?.ready", null, { timeout: 60000 });
  await page.evaluate("window.showroom.ready");
  await page.waitForLoadState("networkidle");
  await page.waitForTimeout(2500);
  for (const [i, id] of CAR_IDS.entries())
    await page.screenshot({
      path: `${out}/${id}-${k + 1}.png`,
      clip: { x: (i % 4) * 600, y: Math.floor(i / 4) * 375, width: 600, height: 375 },
    });
  await page.close();
}
await browser.close();
