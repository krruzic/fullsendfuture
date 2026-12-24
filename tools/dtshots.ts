// Downtown polish review shots: chase-height cameras on every level, looking along, at, up and out.
// Usage: node --experimental-transform-types tools/dtshots.ts <tag> [view ...]   -> runs/polish/downtown/<tag>/
import { captureUrl, launchBrowser } from "./lib/capture.ts";
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";

const RB = await captureUrl();
type Cam = { n: string; p: [number, number, number]; at: [number, number, number]; fov?: number };
export const VIEWS: Cam[] = [
  { n: "b-north", p: [35, 2.5, -122], at: [36, 3, -60] },
  { n: "b-shops", p: [34, 2.2, -100], at: [43, 2.6, -90] },
  { n: "b-shops-w", p: [-30, 2.4, -112], at: [-43, 3.2, -92] },
  { n: "b-garage", p: [28, 2.5, -115], at: [0, 3, -90] },
  { n: "garage-in", p: [0, 2.2, -103], at: [4, 3, -70] },
  { n: "b-south", p: [20, 2.5, -95], at: [-10, 8, -130] },
  { n: "b-up", p: [35, 2.5, -100], at: [60, 30, -60] },
  { n: "b-ramp", p: [31, 2.5, -80], at: [20, 6, -45] },
  { n: "m-square", p: [-30, 10.5, -30], at: [0, 11, 6] },
  { n: "m-north", p: [35, 10.5, -14], at: [36, 12, 50] },
  { n: "m-shops", p: [34, 10.2, 0], at: [43, 10.6, 10] },
  { n: "m-south", p: [0, 10.5, 30], at: [0, 8, -80] },
  { n: "m-out", p: [0, 10.5, 0], at: [-70, 25, -20] },
  { n: "m-up", p: [0, 10.5, 0], at: [30, 80, 60] },
  { n: "t-south", p: [0, 18.5, 122], at: [0, 14, 0] },
  { n: "t-tower", p: [30, 18.5, 92], at: [50, 23, 110] },
  { n: "t-north", p: [0, 18.5, 80], at: [0, 25, 130] },
  { n: "t-west", p: [-20, 18.5, 100], at: [-200, 30, 60] },
  { n: "roof-mid", p: [57, 18.5, 45], at: [57, 17, -30] },
  { n: "roof-east", p: [50, 18.5, 0], at: [200, 22, -20] },
  { n: "roof-bot", p: [57, 10.5, -55], at: [57, 9, -130] },
  { n: "roof-se", p: [50, 10.5, -90], at: [200, 14, -200] },
  { n: "groof-n", p: [0, 10.5, -103], at: [0, 12, -40] },
  { n: "groof-s", p: [0, 10.5, -78], at: [10, 16, -200] },
  { n: "over", p: [0, 70, -190], at: [0, 8, 0] },
];
if (import.meta.url.endsWith(process.argv[1].split("/").pop()!)) {
  const args = process.argv.slice(2);
  const tag = args[0] ?? "now";
  const T = Number(args.find((a) => a.startsWith("--t="))?.slice(4) ?? 0.5);
  const pick = args.slice(1).filter((a) => !a.startsWith("--"));
  const q = args.find((a) => a.startsWith("--q="))?.slice(4) ?? "";
  // ad-hoc cameras: --cam=name:x,y,z:atx,aty,atz[:fov]
  const extra: Cam[] = args
    .filter((a) => a.startsWith("--cam="))
    .map((a) => {
      const [n, p, at, fov] = a.slice(6).split(":");
      return {
        n,
        p: p.split(",").map(Number) as [number, number, number],
        at: at.split(",").map(Number) as [number, number, number],
        fov: fov ? Number(fov) : undefined,
      };
    });
  const views = extra.length
    ? [...extra, ...VIEWS.filter((v) => pick.some((p) => v.n.startsWith(p)))]
    : pick.length
      ? VIEWS.filter((v) => pick.some((p) => v.n.startsWith(p)))
      : VIEWS;
  const out = `runs/polish/downtown/${tag}`;
  mkdirSync(out, { recursive: true });
  const browser = await launchBrowser({ executablePath: "/usr/bin/chromium", headless: true });
  if (args.includes("--p4")) {
    // a 4-player frame: everyone at their spawn, chase cameras settled
    const p4 = await browser.newPage({ viewport: { width: 1600, height: 900 } });
    await p4.goto(`${RB}/?players=4&arena=downtown${q}`);
    await p4.waitForFunction(() => (window as unknown as { rb?: { world?: unknown } }).rb?.world, null, {
      timeout: 90000,
    });
    await p4.evaluate(() => (window as unknown as { rb: { arenaLoaded: Promise<void> } }).rb.arenaLoaded);
    await p4.evaluate(() => ((window as unknown as { rb: { clip: boolean } }).rb.clip = true));
    await p4.evaluate(`window.rb.advance(${T + 2})`);
    await p4.waitForTimeout(200);
    await p4.screenshot({ path: `${out}/p4.jpg`, type: "jpeg", quality: 88 });
    await p4.close();
  }
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  await page.goto(`${RB}/?players=1&arena=downtown${q}`);
  await page.waitForFunction(() => (window as unknown as { rb?: { world?: unknown } }).rb?.world, null, {
    timeout: 90000,
  });
  await page.evaluate(() => (window as unknown as { rb: { arenaLoaded: Promise<void> } }).rb.arenaLoaded);
  await page.evaluate(() => ((window as unknown as { rb: { clip: boolean } }).rb.clip = true));
  await page.evaluate(`window.rb.advance(${T})`);
  const ev = args.find((a) => a.startsWith("--eval="))?.slice(7);
  if (ev) console.log(await page.evaluate(ev));
  const files: string[] = [];
  for (const c of views) {
    await page.evaluate(`(() => {
      const rb = window.rb;
      const c = rb.world.cars[0], sp = rb.world.spec.arena.spawns[0];
      c.body.pos = { x: sp.p[0], y: sp.p[1], z: sp.p[2] }; c.body.vel = { x: 0, y: 0, z: 0 };
      const cam = rb.cams[0].cam.clone();
      cam.fov = ${c.fov ?? 62}; cam.aspect = 1600 / 900; cam.far = 3000; cam.updateProjectionMatrix();
      cam.position.set(${c.p.join(",")}); cam.lookAt(${c.at.join(",")}); cam.updateMatrixWorld();
      rb.camera = () => [{ cam, rect: { x: 0, y: 0, w: rb.renderer.width, h: rb.renderer.height }, car: 0 }];
      rb.advance(0.05);
    })()`);
    await page.waitForTimeout(80);
    const f = `${out}/${c.n}.jpg`;
    await page.screenshot({ path: f, type: "jpeg", quality: 88 });
    files.push(f);
  }
  for (let i = 0; i < files.length; i += 6)
    execFileSync("bash", [
      "-c",
      `montage ${files.slice(i, i + 6).join(" ")} -tile 2x -geometry 800x450+2+2 -background '#111' ${out}/sheet${i / 6}.jpg`,
    ]);
  console.log(out);
  await browser.close();
}
