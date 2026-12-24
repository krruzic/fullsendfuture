// Prop review stills at chase height (this tree's capture server): one view per prop type per arena, into
// runs/polish/props/<tag>/<arena>-<view>.jpg; `sheet` pairs two tags into runs/polish/props/sheet.jpg.
// Usage: node --experimental-transform-types tools/propshots.ts <tag> [arena ...|all] [--only=view]
//        node --experimental-transform-types tools/propshots.ts sheet <before> <after>
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
import { captureUrl, launchBrowser } from "./lib/capture.ts";

type View = [name: string, px: number, py: number, pz: number, ax: number, ay: number, az: number];
export const VIEWS: Record<string, View[]> = {
  stadium: [
    ["wrecks", 21, 2.4, 9, 29.4, 1.2, 17],
    ["tyres", 28, 2.2, 22, 36, 0.8, 17.5],
    ["tyrewall", -12, 2.2, -52, 0, 0.5, -62],
    ["jersey", -14, 2.2, 50, -22, 0.6, 58],
  ],
  tundra: [
    ["containers", -86, 2.4, 36, -100, 2, 44],
    ["barriers", -76, 2.2, -24, -80, 0.6, -16],
  ],
  atomic: [["tanks", 52, 3, -52, 68, 4, -68]],
  downtown: [
    ["wreck", -12, 10.2, -10, -20, 8.8, -6],
    ["planter", -16, 10.2, -15, -24, 9.5, -22],
  ],
  plaza: [
    ["wrecks", 62, 2.2, 46, 68, 0.8, 55],
    ["flipped", -64, 2.4, -60, -68, 0.8, -69],
    ["fountain", -14, 7.4, 28, -26, 6.5, 35],
    ["planter", 9, 2.2, 91, 0, 0.8, 99],
    ["containers", 90, 2.4, -4, 103.7, 2, -14],
  ],
  roadkill: [
    ["scaffold", 13, 2.6, 22, 0, 2.6, 39],
    ["crane", -34, 3, 16, -8, 15, 39],
    ["wreck", -76, 2.2, 26, -85, 0.8, 31],
    ["flipped", -77, 2.2, -56, -85, 0.8, -62],
    ["side", 76, 2.2, -18, 85, 0.9, -23],
    ["containers", -68, 2.4, 54, -80, 2, 62],
    ["jersey", 33, 2.2, 6, 26, 0.6, 15],
    ["cones", 24, 2.2, 30, 17, 0.6, 39],
  ],
  dungeon: [
    ["drum", 40, 2.4, -24, 48, 1.4, -18],
    ["block", -18, 2.4, -32, -24, 1.2, -40],
    ["barrier", -24, 2.2, 0, -11, 0.6, 12],
  ],
  melee: [
    ["containers", 44, 2.6, -10, 58, 3, 4],
    ["lean", 68, 2.6, -14, 59, 2, 0],
    ["crates", -61, 2.4, -44, -70, 1.2, -36],
    ["tanks", -78, 2.6, -16, -90, 3, -6],
  ],
  hirise: [
    ["covered", 11, 26, -35, 6.8, 24.8, -41.4],
    ["parked", -4, 2.2, 32, 0.2, 0.8, 41.4],
  ],
};

const args = process.argv.slice(2);
const OUT = "runs/polish/props";
if (args[0] === "sheet") {
  const [, a, b] = args;
  const rows: string[] = [];
  for (const [arena, vs] of Object.entries(VIEWS))
    for (const [v] of vs) {
      const fa = `${OUT}/${a}/${arena}-${v}.jpg`,
        fb = `${OUT}/${b}/${arena}-${v}.jpg`;
      if (!existsSync(fa) || !existsSync(fb)) continue;
      const row = `/tmp/opencode/proprow-${arena}-${v}.jpg`;
      execFileSync("magick", [
        "(",
        fa,
        "-resize",
        "640x360",
        "-gravity",
        "northwest",
        "-fill",
        "white",
        "-undercolor",
        "#000a",
        "-pointsize",
        "20",
        "-annotate",
        "+6+4",
        ` ${arena}: ${v}  before `,
        ")",
        "(",
        fb,
        "-resize",
        "640x360",
        "-gravity",
        "northwest",
        "-fill",
        "white",
        "-undercolor",
        "#000a",
        "-pointsize",
        "20",
        "-annotate",
        "+6+4",
        " after ",
        ")",
        "+append",
        row,
      ]);
      rows.push(row);
    }
  execFileSync("magick", [
    "montage",
    ...rows,
    "-tile",
    "2x",
    "-geometry",
    "+3+3",
    "-background",
    "#111",
    "-quality",
    "84",
    `${OUT}/sheet.jpg`,
  ]);
  console.log(`${OUT}/sheet.jpg (${rows.length} pairs)`);
  process.exit(0);
}
const tag = args[0] ?? "now";
const names = args.slice(1).filter((a) => !a.startsWith("--"));
const only = args.find((a) => a.startsWith("--only="))?.slice(7);
const list = !names.length || names[0] === "all" ? Object.keys(VIEWS) : names;
const RB = await captureUrl();
const browser = await launchBrowser();
mkdirSync(`${OUT}/${tag}`, { recursive: true });
for (const arena of list) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.route("**/@vite/client", async (route) => {
    const res = await route.fetch();
    const body = (await res.text()).replace(
      /new WebSocket\(/g,
      "new (class { constructor() {} addEventListener() {} removeEventListener() {} send() {} close() {} })(",
    );
    await route.fulfill({ response: res, body });
  });
  await page.goto(`${RB}/?players=1&arena=${arena}`);
  await page.waitForFunction("window.rb?.world", null, { timeout: 60000 });
  await page.evaluate("window.rb.arenaLoaded");
  await page.evaluate(`(() => { const rb = window.rb; rb.clip = true; rb.hud.canvas.style.display = "none";
    rb.advance(0.3); })()`);
  for (const [name, px, py, pz, ax, ay, az] of VIEWS[arena] ?? []) {
    if (only && only !== name) continue;
    await page.evaluate(`(() => {
      const rb = window.rb;
      const cam = rb.cams[0].cam.clone();
      cam.fov = 62; cam.aspect = 16 / 9; cam.near = 0.3; cam.far = 2400; cam.updateProjectionMatrix();
      cam.position.set(${px},${py},${pz}); cam.lookAt(${ax},${ay},${az}); cam.updateMatrixWorld();
      rb.camera = () => [{ cam, rect: { x: 0, y: 0, w: rb.renderer.width, h: rb.renderer.height }, car: 0 }];
      rb.advance(0.05);
    })()`);
    await page.waitForTimeout(80);
    await page.screenshot({ path: `${OUT}/${tag}/${arena}-${name}.jpg`, type: "jpeg", quality: 88 });
  }
  await page.close();
  if (errors.length) console.log(`${arena} console:\n  ` + [...new Set(errors)].slice(0, 6).join("\n  "));
}
await browser.close();
execFileSync("bash", [
  "-c",
  `montage ${OUT}/${tag}/*.jpg -tile 5x -geometry 512x288+2+2 -background '#111' -quality 80 ${OUT}/${tag}/all.jpg`,
]);
console.log(`${OUT}/${tag}/all.jpg`);
