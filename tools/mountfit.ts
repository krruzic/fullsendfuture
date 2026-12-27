// Seats every car's roof weapon on its body (dev server running): for each car's data/cars.json `mount` (x, z, scale
// from PLACE below, else as is), reads the highest point of the body under the turret ring's footprint in
// armoury.html and sets the mount's height to it, so the ring sits on the roof / pod / airbox and the cowl
// (src/view/weapons.ts `seat`) hugs the surface below. The mine dropper (`rearMount`): at the height and scale in TAIL,
// as close behind the tail as its leaning back plate goes without touching the body, its arms reaching in. Rewrites only
// the `mount` and `rearMount` lines.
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
/** The dropper per car: how far its foot hangs over the ground (m), and its scale. */
const TAIL: Record<string, [number, number]> = {
  // under the rear window
  pip: [0.28, 0.8],
  // between the tall tyres, up at the bumper
  stomper: [0.62, 0.95],
  // over the foot of the thruster in the back doors: lower, the speedometer hides it in split screen
  freighter: [0.4, 0.86],
  // small enough for the tail lights beside it and the rear wing over it
  apex: [0.2, 0.72],
  // where its bumper is
  sandstorm: [0.27, 0.84],
  vortex: [0.24, 0.82],
};
const TAIL_ANY: [number, number] = [0.25, 0.86];
/** The dropper from the side (tools/blender/weapon_greybox.py `mine`): it leans back LEAN; its front along the lean
 * (t, z before leaning, half width), its foot, and how far its arms reach into the car. */
const LEAN = (22 * Math.PI) / 180;
const BACK: [number, number, number][] = [
  ...[-0.41, -0.33, -0.25].map((t): [number, number, number] => [t, -0.04, 0.42]),
  ...[-0.17, -0.08, 0, 0.1, 0.2, 0.3, 0.42].map((t): [number, number, number] => [t, 0.003, 0.65]),
  ...[0.45, 0.52, 0.6].map((t): [number, number, number] => [t, -0.06, 0.3]),
];
const FOOT = 0.46;
const ARM = 0.56;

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
for (const c of cars) {
  const [up, scale] = TAIL[c.id] ?? TAIL_ANY;
  const rear = (at: number[][]) =>
    page.evaluate(`window.armoury.rear(${JSON.stringify(c.id)}, ${JSON.stringify(at)})`) as Promise<{
      z: (number | null)[];
      ground: number;
    }>;
  const { ground } = await rear([]);
  const y = Math.round((ground + up + FOOT * scale) * 100) / 100;
  const pts = BACK.flatMap(([t, z, w]) =>
    [-1, -0.75, -0.5, -0.25, 0, 0.25, 0.5, 0.75, 1].map((k) => ({
      x: k * w * scale,
      y: y + (t * Math.cos(LEAN) - z * Math.sin(LEAN)) * scale,
      dz: (t * Math.sin(LEAN) + z * Math.cos(LEAN)) * scale,
    })),
  );
  const { z: tail } = await rear(pts.map((p) => [p.x, p.y]));
  let z = 9,
    by = pts[0];
  pts.forEach((p, i) => {
    const at = tail[i];
    if (at !== null && at - p.dz < z) [z, by] = [at - p.dz, p];
  });
  z = Math.floor((z - 0.01) * 100) / 100;
  const { z: arms } = await rear([-0.3, 0.3].map((x) => [x * scale, y - 0.06 * scale]));
  const gaps = arms.map((a) => (a === null ? "none" : ((a - z) / scale).toFixed(2)));
  const far = arms.some((a) => a === null || (a - z) / scale > ARM);
  console.log(
    `${c.id.padEnd(12)} dropper at ${y}, ${z} scale ${scale}  (against x ${by.x.toFixed(2)} y ${by.y.toFixed(2)}; arms reach the body at ${gaps}${far ? ", TOO FAR" : ""})`,
  );
  const re = new RegExp(`("id": "${c.id}"[\\s\\S]*?)"rearMount": \\{[^}]*\\}`);
  out = out.replace(re, `$1"rearMount": { "at": [0, ${y}, ${z}], "scale": ${scale} }`);
}
await browser.close();
if (!process.argv.includes("--dry")) writeFileSync(file, out);
