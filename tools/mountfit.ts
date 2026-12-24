// Seats every car's roof weapon on its body (dev server running): for each car's data/cars.json `mount` (x, z, scale
// from PLACE below, else as is), reads the highest point of the body under the turret ring's footprint in
// armoury.html and sets the mount's height to it, so the ring sits on the roof / pod / airbox and the cowl
// (src/view/weapons.ts `seat`) hugs the surface below. Rewrites only the `mount` lines.
// node --experimental-transform-types --no-warnings tools/mountfit.ts [--dry]
import { captureUrl, launchBrowser } from "./lib/capture.ts";
import { readFileSync, writeFileSync } from "node:fs";

/** The capture server of this working tree (tools/lib/capture.ts), not the playtest server. */
const RB = await captureUrl();

/** Where the weapon goes per car: x, z (car frame: +z forward) and scale; why in docs/weapons.md. */
const PLACE: Record<string, [number, number, number]> = {
  // on top of the roof jet pod, as its cap
  pip: [0, -0.7, 1.15],
  // in front of the taxi sign (behind it the barrels would graze the sign)
  cabbie: [0, 0.1, 1.25],
  // on the engine cover right behind the cockpit, like an airbox turret
  apex: [0, -0.85, 1.05],
  // on the cab roof, clear of the light bar at its front edge
  hauler: [0, -0.33, 1.34],
  // on the short cab roof behind the exposed engine
  inferno: [0, -0.9, 1.2],
};
const RING = 0.3;

const file = "data/cars.json";
const text = readFileSync(file, "utf8");
const cars = JSON.parse(text).cars as { id: string; mount?: { at: number[]; scale: number } }[];
const browser = await launchBrowser({
  executablePath: "/usr/bin/chromium",
  headless: true,
  args: ["--use-angle=vulkan", "--enable-features=Vulkan", "--ignore-gpu-blocklist"],
});
const page = await browser.newPage({ viewport: { width: 400, height: 300 } });
await page.goto(`${RB}/armoury.html?cars=${cars.map((c) => c.id).join(",")}&weapons=pea&still`);
await page.waitForFunction(() => (window as unknown as { armoury?: unknown }).armoury, null, { timeout: 30000 });
await page.evaluate(() => (window as unknown as { armoury: { ready: Promise<void> } }).armoury.ready);
let out = text;
for (const c of cars) {
  if (!c.mount) continue;
  const [x, z, scale] = PLACE[c.id] ?? [c.mount.at[0], c.mount.at[2], c.mount.scale];
  const r = (await page.evaluate(`window.armoury.roof(${JSON.stringify(c.id)}, ${x}, ${z}, ${RING * scale})`)) as {
    top: number;
    low: number;
    hits: number;
  } | null;
  if (!r) {
    console.log(c.id, "no body under", x, z);
    continue;
  }
  const y = Math.round((r.top - 0.01) * 100) / 100;
  console.log(
    `${c.id.padEnd(12)} at ${x}, ${y}, ${z} scale ${scale}  (was y ${c.mount.at[1]}; under the ring ${r.low.toFixed(2)}..${r.top.toFixed(2)}, ${r.hits} hits)`,
  );
  const re = new RegExp(`("id": "${c.id}"[\\s\\S]*?)"mount": \\{[^}]*\\}`);
  out = out.replace(re, `$1"mount": { "at": [${x}, ${y}, ${z}], "scale": ${scale} }`);
}
await browser.close();
if (!process.argv.includes("--dry")) writeFileSync(file, out);
