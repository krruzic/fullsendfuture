// Pictures of an arena from given cameras (drafts and real ones), flat on: no HUD.
//   node --experimental-transform-types tools/draftshots.ts <arena> <out dir> <cams.json> [--hour=H] [--split | --still] [--size=1600x900] [--quality=low]
// cams.json: [{ name, p: [e, y, n], at: [e, y, n], fov? }] on the plan (e east, n north). --split adds a four-player frame; --still: nobody
// is fighting in the pictures.
import { mkdirSync, readFileSync } from "node:fs";
import { captureUrl, launchBrowser } from "./lib/capture.ts";

const [arena, out, file] = process.argv.slice(2);
const opt = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const [W, H] = (opt("size") ?? "1600x900").split("x").map(Number);
const cams = JSON.parse(readFileSync(file, "utf8")) as {
  name: string;
  p: number[];
  at: number[];
  fov?: number;
  after?: number;
}[];
const RB = await captureUrl();
const browser = await launchBrowser({
  executablePath: "/usr/bin/chromium",
  headless: true,
  args: ["--use-angle=vulkan", "--enable-features=Vulkan", "--ignore-gpu-blocklist", "--enable-gpu-rasterization"],
});
mkdirSync(out, { recursive: true });
const page = await browser.newPage({ viewport: { width: W, height: H } });
const errors: string[] = [];
page.on("pageerror", (e) => errors.push(String(e)));
page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
const open = async (q: string) => {
  await page.goto(
    `${RB}/?arena=${arena}${opt("hour") ? `&hour=${opt("hour")}` : ""}${opt("quality") ? `&quality=${opt("quality")}` : ""}&${q}`,
  );
  await page.waitForFunction(() => (window as unknown as { rb?: { world?: unknown } }).rb?.world, null, { timeout: 90000 }); // prettier-ignore
  await page.evaluate(() => (window as unknown as { rb: { arenaLoaded: Promise<void> } }).rb.arenaLoaded);
  await page.evaluate(() => ((window as unknown as { rb: { clip: boolean } }).rb.clip = true));
};
const still = process.argv.includes("--still");
await open(still ? "players=1" : "players=4&seed=7&watch");
await page.evaluate(
  `(() => { const rb = window.rb; for (let i = 0; i < ${still ? 10 : 160}; i++) rb.advance(0.05); })()`,
);
if (process.argv.includes("--split")) {
  await page.waitForTimeout(150);
  await page.screenshot({ path: `${out}/split4.jpg`, type: "jpeg", quality: 88 });
}
await page.evaluate(`window.rb.hud.canvas.style.display = "none"`);
for (const c of cams) {
  await page.evaluate(`(() => {
    const rb = window.rb, cam = rb.cams[0].cam.clone();
    cam.fov = ${c.fov ?? 62}; cam.aspect = ${W / H}; cam.near = 0.5; cam.far = 2400; cam.updateProjectionMatrix();
    cam.position.set(${-c.p[0]}, ${c.p[1]}, ${c.p[2]}); cam.lookAt(${-c.at[0]}, ${c.at[1]}, ${c.at[2]}); cam.updateMatrixWorld();
    rb.camera = () => [{ cam, rect: { x: 0, y: 0, w: rb.renderer.width, h: rb.renderer.height }, car: 0 }];
    rb.advance(0.05);
  })()`);
  // (`after`: this much of the battle's time first)
  if (c.after)
    await page.evaluate(`(() => { for (let t = 0; t < ${c.after}; t += 1 / 30) window.rb.advance(1 / 30); })()`);
  await page.waitForTimeout(80);
  await page.screenshot({ path: `${out}/${c.name}.jpg`, type: "jpeg", quality: 90 });
}
await browser.close();
if (errors.length) console.log("console:\n  " + [...new Set(errors)].slice(0, 8).join("\n  "));
console.log(out);
