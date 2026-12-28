// Every car x livery x view from one showroom page (docs/cars.md "Liveries"): <dir>/<livery>/<car>-<view>.jpg and a
// sheet per car (rows: liveries, columns: views).
//   liveryshots <dir> [cars|all] [liveries|all] [views] [--paint=blue-yellow-black] [--size=800x560] [--bg=#889] [--wings=1] [--studio] [--lit (every lamp on at once)] [--floor=202e50] [--floorr=3.4] [--nosheet]
//   (--bg= : the showroom's own navy)
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { captureUrl, launchBrowser } from "./lib/capture.ts";
import { CAR_IDS } from "../src/sim/cars.ts";

const pos = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const opt = (k: string, d: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const [dir = "runs/liveries/out", carArg = "all", livArg = "all", viewArg = "front34,side,rear34,top"] = pos;
const cars = carArg === "all" ? CAR_IDS : carArg.split(",");
const ALL = ["flames", "stripes", "checks", "camo", "number", "split", "chevrons", "lightning"];
const livs = livArg === "all" ? ALL : livArg.split(",");
const views = viewArg.split(",");
const [w, h] = opt("size", "800x560").split("x").map(Number);
const base = await captureUrl();
const browser = await launchBrowser();
const page = await browser.newPage({ viewport: { width: w, height: h } });
page.on("pageerror", (e) => console.log("page error:", String(e)));
await page.goto(
  `${base}/showroom.html?api${process.argv.includes("--studio") ? "&studio" : ""}${process.argv.includes("--lit") ? "&lit" : ""}${opt("floor", "") && `&floor=${opt("floor", "")}&floorr=${opt("floorr", "3.4")}`}${opt("wings", "") && `&wings=${opt("wings", "")}`}`,
);
await page.waitForFunction("window.showroom", null, { timeout: 60000 });
await page.evaluate("window.showroom.ready");
for (const id of cars) {
  const files: string[] = [];
  for (const l of livs) {
    mkdirSync(`${dir}/${l}`, { recursive: true });
    for (const v of views) {
      const url = (await page.evaluate(
        `(async () => { await window.showroom.one(${JSON.stringify(id)}, ${JSON.stringify(l)}, ${JSON.stringify(v)}, ${JSON.stringify(opt("paint", "blue-yellow-black"))}, ${JSON.stringify(opt("bg", "#5a6470") || undefined)}); return document.querySelector("canvas").toDataURL("image/jpeg", 0.93); })()`,
      )) as string;
      const f = `${dir}/${l}/${id}-${v.replaceAll(":", "_")}.jpg`;
      writeFileSync(f, Buffer.from(url.split(",")[1], "base64"));
      files.push(f);
    }
  }
  if (process.argv.includes("--nosheet")) continue;
  const sheet = `${dir}/${id}.jpg`;
  execFileSync("magick", [
    "montage",
    ...files,
    "-tile",
    `${views.length}x`,
    "-geometry",
    "480x336+2+2",
    "-quality",
    "88",
    sheet,
  ]);
  console.log(sheet);
}
await browser.close();
