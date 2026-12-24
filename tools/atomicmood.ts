// Mood review stills of Atomic (docs/handoff/mood-atomic.md): fixed free cameras, chase-cam views with the car put at
// named spots, and one 4-player frame. Usage: node --experimental-transform-types tools/atomicmood.ts <tag> [--mobile]
//   -> runs/mood/atomic/<tag>/<name>.jpg; `sheet <before> <after>` pairs two tags into runs/mood/atomic/sheet.jpg
import { captureUrl, launchBrowser } from "./lib/capture.ts";
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";

const FREE: { name: string; p: number[]; at: number[]; fov?: number }[] = [
  { name: "air", p: [40, 34, 100], at: [0, -6, 0], fov: 62 },
  { name: "rim", p: [30, 3, 12], at: [0, -6, 0], fov: 70 },
  { name: "wall", p: [40, 2.2, 84], at: [88, 5, 100], fov: 70 },
  { name: "tower", p: [44, 2.2, 52], at: [69, 14, 69], fov: 72 },
  { name: "spill", p: [-40, 3, 42], at: [-58, 0, 58], fov: 70 },
  { name: "apex", p: [0, 13, -4], at: [60, 6, 60], fov: 72 },
];
// chase views: the car at (x, z) heading yaw (degrees, 0 = +z)
const CHASE: { name: string; x: number; z: number; yaw: number }[] = [
  { name: "chaseYard", x: 30, z: 96, yaw: 100 },
  { name: "chaseCore", x: 52, z: -52, yaw: -45 },
  { name: "chaseRim", x: -6, z: 34, yaw: 250 },
];
const QUAD = [
  { x: 96, z: 30, yaw: 200 },
  { x: -50, z: 58, yaw: 135 },
  { x: 0, z: 74, yaw: 180 },
  { x: -30, z: -20, yaw: 20 },
];
const NAMES = [...FREE.map((c) => c.name), ...CHASE.map((c) => c.name), "quad"];

const tag = process.argv[2] ?? "now";
const root = "runs/mood/atomic";
if (tag === "sheet") {
  const [a, b] = [process.argv[3], process.argv[4]];
  const files = NAMES.flatMap((n) => [`${root}/${a}/${n}.jpg`, `${root}/${b}/${n}.jpg`]).join(" ");
  execFileSync("bash", [
    "-c",
    `montage ${files} -tile 4x -geometry 800x450+2+2 -background '#111' -quality 88 ${root}/sheet.jpg`,
  ]);
  console.log(`${root}/sheet.jpg (before | after, two pairs a row)`);
  process.exit(0);
}
const mobile = process.argv.includes("--mobile");
const RB = await captureUrl();
const browser = await launchBrowser({
  executablePath: "/usr/bin/chromium",
  headless: true,
  args: ["--use-angle=vulkan", "--enable-features=Vulkan", "--ignore-gpu-blocklist", "--enable-gpu-rasterization"],
});
const out = `${root}/${tag}`;
mkdirSync(out, { recursive: true });
const errors: string[] = [];
const place = (i: number, s: { x: number; z: number; yaw: number }) =>
  `{ const b = rb.world.cars[${i}].body; const y = ${s.yaw} * Math.PI / 180; b.pos = { x: ${s.x}, y: 0.8, z: ${s.z} };
     b.q = { x: 0, y: Math.sin(y / 2), z: 0, w: Math.cos(y / 2) }; b.vel = { x: Math.sin(y) * 8, y: 0, z: Math.cos(y) * 8 }; }`;
async function open(players: number) {
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  await page.goto(`${RB}/?players=${players}&arena=atomic&seed=7${mobile ? "&quality=mobile" : ""}`);
  await page.waitForFunction(() => (window as unknown as { rb?: { world?: unknown } }).rb?.world, null, {
    timeout: 60000,
  });
  await page.evaluate(() => (window as unknown as { rb: { arenaLoaded: Promise<void> } }).rb.arenaLoaded);
  await page.evaluate(`(() => { const rb = window.rb; rb.clip = true; rb.advance(0.5); })()`);
  return page;
}
const shot = async (page: Awaited<ReturnType<typeof open>>, name: string) => {
  await page.waitForTimeout(80);
  await page.screenshot({ path: `${out}/${name}.jpg`, type: "jpeg", quality: 90 });
};
{
  const page = await open(1);
  for (const c of CHASE) {
    await page.evaluate(`(() => { const rb = window.rb; ${place(0, c)} rb.advance(1.6); })()`);
    await shot(page, c.name);
  }
  await page.evaluate(`window.rb.hud.canvas.style.display = "none"`);
  for (const c of FREE) {
    await page.evaluate(`(() => {
      const rb = window.rb;
      const cam = rb.cams[0].cam.clone();
      cam.fov = ${c.fov ?? 60}; cam.aspect = 1600 / 900; cam.near = 0.5; cam.far = 2400; cam.updateProjectionMatrix();
      cam.position.set(${c.p.join(",")}); cam.lookAt(${c.at.join(",")}); cam.updateMatrixWorld();
      rb.camera = () => [{ cam, rect: { x: 0, y: 0, w: rb.renderer.width, h: rb.renderer.height }, car: 0 }];
      rb.advance(0.05);
    })()`);
    await shot(page, c.name);
  }
  await page.close();
}
{
  const page = await open(4);
  await page.evaluate(
    `(() => { const rb = window.rb; ${QUAD.map((s, i) => place(i, s)).join("\n")} rb.advance(1.6); })()`,
  );
  await shot(page, "quad");
}
await browser.close();
if (errors.length) console.log("console:\n  " + [...new Set(errors)].slice(0, 8).join("\n  "));
const files = NAMES.map((n) => `${out}/${n}.jpg`).join(" ");
execFileSync("bash", ["-c", `montage ${files} -tile 4x -geometry 800x450+2+2 -background '#111' ${out}/sheet.jpg`]);
console.log(`${out}/sheet.jpg`);
