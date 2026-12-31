// The rooms behind the windows (docs/handoff/interiors.md), photographed: walking past, from the chase camera, at a slant, four ways;
// by day and by night. Pictures go to runs/interiors/<tag>/ of the main tree.
//   node --experimental-transform-types tools/interiorshots.ts <tag> [view ...] [--hours=13,22] [--quality=high] [--strip] [--query=..]
import { mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { captureUrl, encodeFrames, launchBrowser } from "./lib/capture.ts";

type V = [number, number, number];
interface View {
  n: string;
  arena: string;
  p: V;
  at: V;
  fov?: number;
}
const VIEWS: View[] = [
  // Downtown: the bottom street's shops from a walker's eye, the chase camera, along the wall
  { n: "dt-eye", arena: "downtown", p: [37.5, 1.7, -98], at: [43, 1.9, -91] },
  { n: "dt-front", arena: "downtown", p: [36.5, 1.8, -87.3], at: [43, 1.9, -87.3], fov: 70 },
  { n: "dt-chase", arena: "downtown", p: [34, 3.2, -112], at: [42, 1.8, -88] },
  { n: "dt-slant", arena: "downtown", p: [41.4, 1.7, -108], at: [42.6, 1.8, -90] },
  { n: "dt-west", arena: "downtown", p: [-36, 9.9, -6], at: [-43, 9.7, 6] },
  { n: "dt-up", arena: "downtown", p: [30, 10, -24], at: [43, 14.5, -2] },
  { n: "dt-upclose", arena: "downtown", p: [36, 11, 10], at: [43, 15.2, 16] },
  { n: "dt-quik", arena: "downtown", p: [36.5, 1.8, -68.4], at: [43, 1.9, -68.4], fov: 70 },
  { n: "dt-street", arena: "downtown", p: [34, 11, -36], at: [38, 11, 40] },
  // its street wall: from the roofs one drives on, from the street, close
  { n: "dw-roof", arena: "downtown", p: [55, 18.2, 30], at: [69.8, 24, 8] },
  { n: "dw-street", arena: "downtown", p: [0, 11, -20], at: [70, 25, 20] },
  { n: "dw-close", arena: "downtown", p: [59, 18.4, 4], at: [70, 22, -4] },
  { n: "dw-south", arena: "downtown", p: [10, 2.4, -100], at: [-20, 14, -130] },
  // Plaza: the office tower's lobby and floors
  { n: "pz-lobby", arena: "plaza", p: [57, 1.8, -74], at: [65, 2.4, -82] },
  { n: "pz-tower", arena: "plaza", p: [44, 3, -40], at: [65, 13, -78] },
  { n: "pz-slant", arena: "plaza", p: [63, 1.9, -62], at: [66, 6, -100] },
  { n: "pz-deck", arena: "plaza", p: [30, 8, -30], at: [75, 12, -65] },
  // Station: the street through the hall's windows, then the street itself (nobody gets there: the worst case)
  { n: "st-hall", arena: "station", p: [58, 18.2, -30], at: [125, 14, -34] },
  { n: "st-sill", arena: "station", p: [66, 18.4, -40], at: [140, 12, -60] },
  { n: "st-zoom", arena: "station", p: [66, 18.4, -30], at: [140, 12, -52], fov: 22 },
  { n: "st-street", arena: "station", p: [126, 9.8, -62], at: [141, 10, -46], fov: 66 },
  { n: "st-along", arena: "station", p: [134, 9.8, -86], at: [141, 11, -50], fov: 66 },
];
/** The clips: from, looking at, the way. */
const WALKS: Record<string, [V, V, V]> = {
  downtown: [
    [37, 2.1, -114],
    [43, 1.9, -110.5],
    [0, 0, 1],
  ],
  plaza: [
    [59, 2.1, -100],
    [65, 2.8, -96],
    [0, 0, 1],
  ],
  station: [
    [133, 10.2, -78],
    [141, 11, -73],
    [0, 0, 1],
  ],
};
const args = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const flag = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const tag = args[0] ?? "now";
const list = VIEWS.filter((v) => args.length < 2 || args.slice(1).some((w) => v.n.startsWith(w)));
const out = `${homedir()}/Projects/rushbattle/runs/interiors/${tag}`;
mkdirSync(out, { recursive: true });
const RB = await captureUrl();
const browser = await launchBrowser();
const jobs: Promise<void>[] = [];
type Win = { rb: { world?: unknown; arenaLoaded: Promise<void> } };
async function open(arena: string, hour: string, players: number, size: [number, number]) {
  const page = await browser.newPage({ viewport: { width: size[0], height: size[1] } });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  await page.goto(
    `${RB}/?players=${players}&arena=${arena}&hour=${hour}&seed=1&quality=${flag("quality") ?? "high"}${flag("query") ? "&" + flag("query") : ""}`,
  );
  await page.waitForFunction(() => (window as unknown as Win).rb?.world, null, { timeout: 90000 });
  await page.evaluate(() => (window as unknown as Win).rb.arenaLoaded);
  await page.evaluate("window.rb.clip = true; window.rb.advance(0.5)");
  await page.waitForTimeout(2500);
  return { page, errors };
}
const look = (p: V, at: V, fov: number, [w, h]: [number, number]) => `(() => {
  const rb = window.rb, cam = rb.cams[0].cam.clone();
  cam.fov = ${fov}; cam.aspect = ${w / h}; cam.near = 0.1; cam.far = 3000; cam.updateProjectionMatrix();
  cam.position.set(${p}); cam.lookAt(${at}); cam.updateMatrixWorld();
  rb.camera = () => [{ cam, rect: { x: 0, y: 0, w: rb.renderer.width, h: rb.renderer.height }, car: 0 }];
  rb.hud.canvas.style.display = "none";
  rb.advance(1 / 60);
})()`;
for (const hour of (flag("hours") ?? "13,22").split(",")) {
  for (const arena of [...new Set(list.map((v) => v.arena))]) {
    const size: [number, number] = [1600, 900];
    const { page, errors } = await open(arena, hour, 1, size);
    for (const v of list.filter((q) => q.arena === arena)) {
      await page.evaluate(look(v.p, v.at, v.fov ?? 62, size));
      await page.waitForTimeout(150);
      await page.evaluate(look(v.p, v.at, v.fov ?? 62, size));
      await page.screenshot({ path: `${out}/${v.n}-${hour}.jpg`, type: "jpeg", quality: 92 });
    }
    if (process.argv.includes("--strip")) {
      // past the windows at 9 m/s, looking half forward
      const dir = `/tmp/opencode/interiors/strip-${tag}-${arena}-${hour}`;
      mkdirSync(dir, { recursive: true });
      for (let i = 0; i < 90; i++) {
        const [p, at, by] = WALKS[arena],
          k = i * 0.3;
        await page.evaluate(look(p.map((x, j) => x + by[j] * k) as V, at.map((x, j) => x + by[j] * k) as V, 62, size));
        await page.screenshot({ path: `${dir}/f${String(i).padStart(3, "0")}.jpg`, type: "jpeg", quality: 90 });
      }
      jobs.push(encodeFrames(`${dir}/f%03d.jpg`, `${out}/past-${arena}-${hour}.mp4`, { fps: 30 }));
    }
    if (errors.length) console.log(arena, hour, [...new Set(errors)].slice(0, 6).join("\n  "));
    await page.close();
    if (arena !== "downtown" || !process.argv.includes("--split")) continue;
    // four chase cameras down the shop streets
    const four = await open("downtown", hour, 4, [1920, 1080]);
    await four.page.evaluate(`(() => {
      const rb = window.rb, w = rb.world;
      const at = [[37, 0.9, -112, 0.25], [-37, 0.9, -112, -0.25], [37, 8.9, -30, 0.2], [-37, 8.9, -20, -0.35]];
      w.cars.forEach((c, i) => {
        const [x, y, z, a] = at[i], b = c.body;
        b.pos = { x, y, z }; b.q = { x: 0, y: Math.sin(a / 2), z: 0, w: Math.cos(a / 2) };
        b.vel = { x: Math.sin(a) * 6, y: 0, z: Math.cos(a) * 6 }; b.w = { x: 0, y: 0, z: 0 };
        rb.override[i] = { steer: 0, throttle: 0.2, brake: 0, pitch: 0, handbrake: false, wings: false, fire: false, drop: false };
      });
      rb.advance(0.9);
    })()`);
    await four.page.waitForTimeout(200);
    await four.page.screenshot({ path: `${out}/dt-split-${hour}.jpg`, type: "jpeg", quality: 92 });
    if (four.errors.length) console.log("split", hour, four.errors.slice(0, 4).join("\n  "));
    await four.page.close();
  }
}
await Promise.all(jobs);
await browser.close();
console.log(out);
