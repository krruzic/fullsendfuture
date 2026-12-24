// Texture review shots (docs/decisions.md "Textures 2"): fixed chase-height and close cameras on the surfaces that
// fill the screen (warehouse / tenement facades, shopfronts, streets, walls, the surroundings' shops) per arena,
// into runs/tex2/<tag>/<arena>-<view>.jpg plus a sheet per arena. Dev server on :5230 (or --url=http://host:port/).
// Usage: node --experimental-transform-types tools/texshots.ts <tag> [arena ...|all] [--url=...]
import { type Page } from "playwright-core";
import { captureUrl, launchBrowser } from "./lib/capture.ts";
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";

/** The capture server of this working tree (tools/lib/capture.ts), not the playtest server. */
const RB = await captureUrl();

type Cam = { n: string; p: [number, number, number]; at: [number, number, number]; fov?: number };
const VIEWS: Record<string, Cam[]> = {
  roadkill: [
    { n: "sw-chase", p: [-12, 2.6, -62], at: [-30, 3.5, -50] },
    { n: "sw-close", p: [-24, 1.8, -44], at: [-30, 3.2, -52] },
    { n: "ne-alley", p: [12, 3, 24], at: [38, 5, 52] },
    { n: "station", p: [-22, 3, 22], at: [-40, 5, 40] },
    { n: "station-shop", p: [-36, 2.4, 52], at: [-40, 3, 58] },
    { n: "wall", p: [60, 3, -90], at: [100, 5, -110] },
    { n: "over", p: [0, 30, -20], at: [-40, 4, -60] },
  ],
  downtown: [
    { n: "street", p: [33, 2.5, -118], at: [43, 3, -85] },
    { n: "shops-close", p: [36.5, 1.8, -98], at: [43, 2.6, -92] },
    { n: "terrace", p: [-10, 2.5, -62], at: [-10, 5, -40] },
    { n: "perimeter", p: [-35, 2.5, -112], at: [-50, 8, -130] },
    { n: "awnings", p: [-34, 2.2, -100], at: [-43, 3.3, -88] },
    { n: "awnings-side", p: [-36, 6, -112], at: [-43, 3.2, -96] },
    { n: "top", p: [-35, 18.5, 100], at: [-43, 20, 120] },
    { n: "env", p: [0, 36, -120], at: [0, 6, -210] },
  ],
  tundra: [
    { n: "wall-chase", p: [-60, 3, -80], at: [-90, 5, -125] },
    { n: "wall-close", p: [-30, 2.2, -112], at: [-36, 4, -125] },
    { n: "side", p: [80, 3, 0], at: [125, 6, -20] },
    { n: "over", p: [0, 22, -40], at: [0, 3, 40] },
  ],
  dungeon: [
    { n: "chase", p: [-50, 2.6, -45], at: [-20, 3, -15] },
    { n: "wall-close", p: [-60, 2.2, -60], at: [-90, 4, -75] },
    { n: "floor", p: [-20, 3, -50], at: [-20, 0, -30] },
    { n: "vault", p: [0, 9, -34], at: [0, 3, 8] },
  ],
  plaza: [
    { n: "env-mall", p: [0, 30, 60], at: [0, 5, 200] },
    { n: "env-west", p: [-90, 25, 0], at: [-220, 5, 0] },
  ],
};

const args = process.argv.slice(2);
const tag = args[0] ?? "now";
const url = (args.find((a) => a.startsWith("--url="))?.slice(6) ?? `${RB}/`).replace(/\/?$/, "/");
const names = args.slice(1).filter((a) => !a.startsWith("--"));
const list = !names.length || names[0] === "all" ? Object.keys(VIEWS) : names;
const out = `runs/tex2/${tag}`;
mkdirSync(out, { recursive: true });

const browser = await launchBrowser({
  executablePath: "/usr/bin/chromium",
  headless: true,
  args: ["--use-angle=vulkan", "--enable-features=Vulkan", "--ignore-gpu-blocklist", "--enable-gpu-rasterization"],
});

async function open(page: Page, q: string) {
  await page.goto(`${url}${q}`);
  await page.waitForFunction(() => (window as unknown as { rb?: { world?: unknown } }).rb?.world, null, {
    timeout: 60000,
  });
  await page.evaluate(() => (window as unknown as { rb: { arenaLoaded: Promise<void> } }).rb.arenaLoaded);
  await page.evaluate(() => ((window as unknown as { rb: { clip: boolean } }).rb.clip = true));
}

for (const name of list) {
  for (let tries = 0; tries < 3; tries++) {
    const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
    try {
      await open(page, `?players=1&arena=${name}`);
      await page.evaluate(`window.rb.advance(0.5)`);
      const files: string[] = [];
      for (const c of VIEWS[name]) {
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
        const f = `${out}/${name}-${c.n}.jpg`;
        await page.screenshot({ path: f, type: "jpeg", quality: 90 });
        files.push(f);
      }
      execFileSync("bash", [
        "-c",
        `montage ${files.join(" ")} -tile 2x -geometry 800x450+2+2 -background '#111' ${out}/${name}.jpg`,
      ]);
      console.log(`${out}/${name}.jpg`);
      await page.close();
      break;
    } catch (e) {
      console.log(name, "retry:", String(e).split("\n")[0]);
      await page.close();
    }
  }
}
await browser.close();
