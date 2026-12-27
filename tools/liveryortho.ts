// Square-on views of every body for livery layouts (data/liveries.json): <dir>/<car>-<view>.png (lit, white paint) and
// -zones.png (zone 1 magenta, 2 yellow, 3 blue, unpaintable black), <dir>/boxes.json (the body boxes, car frame).
//   liveryortho [dir] [cars|all] [--px=200]
import { mkdirSync, writeFileSync } from "node:fs";
import { captureUrl, launchBrowser } from "./lib/capture.ts";
import { CAR_IDS } from "../src/sim/cars.ts";

const pos = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const dir = pos[0] ?? "runs/liveries/ortho";
const cars = !pos[1] || pos[1] === "all" ? CAR_IDS : pos[1].split(",");
const px = Number(process.argv.find((a) => a.startsWith("--px="))?.slice(5) ?? 200);
mkdirSync(dir, { recursive: true });
const base = await captureUrl();
const browser = await launchBrowser();
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
page.on("pageerror", (e) => console.log("page error:", String(e)));
await page.goto(`${base}/showroom.html?api`);
await page.waitForFunction("window.showroom", null, { timeout: 60000 });
await page.evaluate("window.showroom.ready");
const boxes: Record<string, unknown> = {};
for (const id of cars)
  for (const v of ["left", "right", "top", "front", "rear"])
    for (const dbg of [0, 1]) {
      const [box, url] = (await page.evaluate(
        `(() => { const b = window.showroom.ortho("${id}", "${v}", ${dbg}, ${px}); return [b, document.querySelector("canvas").toDataURL("image/png")]; })()`,
      )) as [unknown, string];
      boxes[id] = box;
      writeFileSync(`${dir}/${id}-${v}${dbg ? "-zones" : ""}.png`, Buffer.from(url.split(",")[1], "base64"));
    }
writeFileSync(`${dir}/boxes.json`, JSON.stringify(boxes));
await browser.close();
