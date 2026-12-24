// Plaza lighting-mood stills: the same free cameras every run plus a 4-player frame, into runs/mood/plaza/<tag>/
// (sheet.jpg per tag); `sheet <before> <after>` pairs two tags into runs/mood/plaza/sheet.jpg.
// Usage: node --experimental-transform-types tools/plazamood.ts <tag> [name,name...] [--cam=x,y,z,atx,aty,atz[,fov]]
//        node --experimental-transform-types tools/plazamood.ts sheet <before> <after>
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";

type Cam = { name: string; p: number[]; at: number[]; fov?: number };
const CAMS: Cam[] = [
  { name: "lotSW", p: [-70, 2.6, -70], at: [0, 6, 0] },
  { name: "tunnelW", p: [-70, 2.6, 0], at: [0, 2.5, 0] },
  { name: "tunnelIn", p: [-20, 2.6, 2], at: [40, 2.2, -2] },
  { name: "deckFountain", p: [-2, 7.6, 16], at: [-26, 6.5, 35] },
  { name: "deckE", p: [-30, 7.6, -20], at: [60, 9, -30] },
  { name: "carparkUnder", p: [-58, 2.6, 62], at: [-100, 2.5, 90] },
  { name: "carparkL1", p: [-66, 7.6, 60], at: [-100, 8, 100] },
  { name: "tower", p: [50, 2.6, -22], at: [88, 14, -80] },
  { name: "lotNE", p: [40, 2.6, 40], at: [80, 2, 75] },
  { name: "wallN", p: [0, 2.6, 60], at: [10, 14, 106] },
  { name: "over", p: [-60, 40, -75], at: [10, 0, 10], fov: 70 },
  { name: "dockE", p: [60, 2.6, 14], at: [104, 5, -6] },
  { name: "wallW", p: [-60, 2.6, -24], at: [-105, 6, -34] },
  { name: "deckTop", p: [34, 7.6, -32], at: [-20, 6, 20] },
  { name: "towerW", p: [30, 2.6, -70], at: [66, 8, -88] },
  { name: "cFountain", p: [-15, 7.4, 27], at: [-26, 5.6, 35] },
  { name: "cStrip", p: [54, 2.6, 36], at: [45, 3.6, 22] },
  { name: "cUplight", p: [12, 2.2, 90], at: [6, 2.5, 104] },
  { name: "cFlood", p: [-20, 2.6, 60], at: [-22, 14, 106] },
];
const FOUR = "four";
const dir = "runs/mood/plaza";

if (process.argv[2] === "sheet") {
  const [a, b] = [process.argv[3], process.argv[4]];
  const names = ["lotSW", "tunnelW", "deckFountain", "carparkUnder", "tower", "over", FOUR];
  const files = names.flatMap((n) => [`${dir}/${a}/${n}.jpg`, `${dir}/${b}/${n}.jpg`]).join(" ");
  execFileSync("bash", [
    "-c",
    `montage ${files} -tile 2x -geometry 960x540+3+3 -background '#111' -quality 88 ${dir}/sheet.jpg`,
  ]);
  console.log(`${dir}/sheet.jpg (left: before, right: after)`);
  process.exit(0);
}

const { captureUrl, launchBrowser } = await import("./lib/capture.ts");
const RB = await captureUrl();
const tag = process.argv[2] ?? "now";
const only = process.argv[3] && !process.argv[3].startsWith("--") ? process.argv[3].split(",") : null;
const camArg = process.argv
  .find((a) => a.startsWith("--cam="))
  ?.slice(6)
  .split(",")
  .map(Number);
const out = `${dir}/${tag}`;
mkdirSync(out, { recursive: true });
const browser = await launchBrowser({
  executablePath: "/usr/bin/chromium",
  headless: true,
  args: ["--use-angle=vulkan", "--enable-features=Vulkan", "--ignore-gpu-blocklist", "--enable-gpu-rasterization"],
});
const errors: string[] = [];
async function open(players: number) {
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  await page.route("**/@vite/client", async (route) => {
    const res = await route.fetch();
    const body = (await res.text()).replace(
      /new WebSocket\(/g,
      "new (class { constructor() {} addEventListener() {} removeEventListener() {} send() {} close() {} })(",
    );
    await route.fulfill({ response: res, body });
  });
  await page.goto(`${RB}/?players=${players}&arena=plaza`);
  await page.waitForFunction(() => (window as unknown as { rb?: { world?: unknown } }).rb?.world, null, {
    timeout: 60000,
  });
  await page.evaluate(() => (window as unknown as { rb: { arenaLoaded: Promise<void> } }).rb.arenaLoaded);
  return page;
}

const cams = camArg
  ? [{ name: "cam", p: camArg.slice(0, 3), at: camArg.slice(3, 6), fov: camArg[6] ?? 62 }]
  : CAMS.filter((c) => !only || only.includes(c.name));
if (cams.length) {
  const page = await open(1);
  await page.evaluate(
    `(() => { const rb = window.rb; rb.clip = true; rb.hud.canvas.style.display = "none"; rb.advance(0.5); })()`,
  );
  for (const c of cams) {
    await page.evaluate(`(() => {
      const rb = window.rb;
      const cam = rb.cams[0].cam.clone();
      cam.fov = ${c.fov ?? 62}; cam.aspect = 1600 / 900; cam.near = 0.3; cam.far = 2400; cam.updateProjectionMatrix();
      cam.position.set(${c.p.join(",")}); cam.lookAt(${c.at.join(",")}); cam.updateMatrixWorld();
      rb.camera = () => [{ cam, rect: { x: 0, y: 0, w: rb.renderer.width, h: rb.renderer.height }, car: 0 }];
      rb.advance(0.05);
    })()`);
    await page.waitForTimeout(80);
    await page.screenshot({ path: `${out}/${c.name}.jpg`, type: "jpeg", quality: 88 });
  }
  await page.close();
}
if (!camArg && (!only || only.includes(FOUR))) {
  // four players driving off their spawns for 3 s on fixed inputs: the same frame every run
  const page = await open(4);
  await page.evaluate(`(() => {
    const rb = window.rb; rb.clip = true;
    const base = { steer: 0, throttle: 1, brake: 0, pitch: 0, handbrake: false, wings: false, fire: false, drop: false };
    [0, 0.25, -0.2, 0.1].forEach((s, i) => (rb.override[i] = { ...base, steer: s }));
    rb.advance(3);
  })()`);
  await page.waitForTimeout(120);
  await page.screenshot({ path: `${out}/${FOUR}.jpg`, type: "jpeg", quality: 88 });
  await page.close();
}
await browser.close();
if (errors.length) console.log("console:\n  " + [...new Set(errors)].slice(0, 8).join("\n  "));
if (!camArg && !only) {
  const names = [...CAMS.map((c) => c.name), FOUR].map((n) => `${out}/${n}.jpg`).join(" ");
  execFileSync("bash", ["-c", `montage ${names} -tile 3x -geometry 800x450+2+2 -background '#111' ${out}/sheet.jpg`]);
}
console.log(out);
