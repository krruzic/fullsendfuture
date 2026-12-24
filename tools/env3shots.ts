// Out-of-bounds review from inside the play space (dev server on :5230): per arena 12 views from where you drive
// and fly (chase-cam height on the floor, decks, in the air) looking up and out at everything past the walls and
// above the playfield, plus a 4-player split, into runs/env3/<arena>/<tag>/ with a sheet; prints the surroundings'
// cost shown vs hidden (objects with userData.env: draw calls, triangles, 4-view render ms at 1080p).
// Usage: node --experimental-transform-types tools/env3shots.ts <arena[,arena]> <tag> [--noperf] [--mobile]
//   [--cam=x,y,z,atx,aty,atz[,fov]] (one still only)
import { type Page } from "playwright-core";
import { captureUrl, launchBrowser } from "./lib/capture.ts";
import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync } from "node:fs";
import { BATTLE_ARENAS } from "../src/sim/arenas/battle.ts";
import { fenceOf } from "../src/sim/arena.ts";

/** The capture server of this working tree (tools/lib/capture.ts), not the playtest server. */
const RB = await captureUrl();

const arenas = (process.argv[2] ?? "melee").split(",");
const tag = process.argv[3] ?? "now";
const noperf = process.argv.includes("--noperf");
const mobile = process.argv.includes("--mobile");
const camArg = process.argv
  .find((a) => a.startsWith("--cam="))
  ?.slice(6)
  .split(",")
  .map(Number);

const browser = await launchBrowser({
  executablePath: "/usr/bin/chromium",
  headless: true,
  args: ["--use-angle=vulkan", "--enable-features=Vulkan", "--ignore-gpu-blocklist", "--enable-gpu-rasterization"],
});

async function open(page: Page, url: string) {
  await page.route("**/@vite/client", async (route) => {
    const res = await route.fetch();
    const body = (await res.text()).replace(
      /new WebSocket\(/g,
      "new (class { constructor() {} addEventListener() {} removeEventListener() {} send() {} close() {} })(",
    );
    await route.fulfill({ response: res, body });
  });
  await page.goto(`${RB}/${url}`);
  await page.waitForFunction(() => (window as unknown as { rb?: { world?: unknown } }).rb?.world, null, {
    timeout: 60000,
  });
  await page.evaluate(() => (window as unknown as { rb: { arenaLoaded: Promise<void> } }).rb.arenaLoaded);
  await page.evaluate(() => ((window as unknown as { rb: { clip: boolean } }).rb.clip = true));
}
const ENV_JS = `(show) => window.rb.renderer.scene.traverse((o) => { if (o.userData.env) o.visible = show; })`;

type Cam = { name: string; p: number[]; at: number[]; fov?: number };
/** Twelve views from inside: floor at chase height looking out over each wall and up, decks / air looking out and
 * up, a steep look at the roof or sky, a corner diagonal. */
function views(name: string): Cam[] {
  const def = BATTLE_ARENAS[name];
  const f = fenceOf(def)!;
  const hx = "r" in f ? f.r * 0.7 : f.hx,
    hz = "r" in f ? f.r * 0.7 : f.hz;
  const wallY = def.boards?.y ?? 10;
  const low = 3,
    deck = Math.min(wallY - 2, 9),
    air = name === "dungeon" ? 14 : 20;
  const C: Cam[] = [];
  const dirs: [string, number, number][] = [
    ["N", 0, 1],
    ["E", 1, 0],
    ["S", 0, -1],
    ["W", -1, 0],
  ];
  for (const [n, x, z] of dirs)
    C.push({
      name: `floor${n}`,
      p: [-x * hx * 0.35 + z * 8, low, -z * hz * 0.35 + x * 8],
      at: [x * hx * 1.5, wallY + 14, z * hz * 1.5],
      fov: 70,
    });
  C.push({ name: "wallUpN", p: [hx * 0.2, low, hz * 0.6], at: [hx * 0.3, wallY * 2.6, hz * 1.4], fov: 75 });
  C.push({ name: "wallUpE", p: [hx * 0.7, low, -hz * 0.2], at: [hx * 1.4, wallY * 2.6, -hz * 0.1], fov: 75 });
  C.push({ name: "deckNW", p: [-hx * 0.8, deck, hz * 0.8], at: [hx * 0.6, wallY + 10, -hz * 0.9], fov: 70 });
  C.push({ name: "deckSE", p: [hx * 0.8, deck, -hz * 0.8], at: [-hx * 0.6, wallY + 12, hz * 1.2], fov: 70 });
  C.push({ name: "airN", p: [0, air, -hz * 0.2], at: [0, air + 2, hz * 1.6], fov: 65 });
  C.push({ name: "airW", p: [hx * 0.2, air, 0], at: [-hx * 1.6, air + 4, 0], fov: 65 });
  C.push({ name: "up", p: [-hx * 0.3, low, -hz * 0.3], at: [hx * 0.1, 60, hz * 0.2], fov: 80 });
  C.push({ name: "corner", p: [-hx * 0.5, deck, -hz * 0.5], at: [hx * 1.3, wallY + 6, hz * 1.3], fov: 70 });
  return C;
}

for (const arena of arenas) {
  const out = `runs/env3/${arena}/${tag}`;
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  const errors: string[] = [];
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  await open(page, `?players=1&arena=${arena}${mobile ? "&quality=mobile" : ""}`);
  await page.evaluate(`(() => { const rb = window.rb; rb.hud.canvas.style.display = "none"; rb.advance(0.5); })()`);
  const cams = camArg
    ? [{ name: "cam", p: camArg.slice(0, 3), at: camArg.slice(3, 6), fov: camArg[6] ?? 60 }]
    : views(arena);
  for (const c of cams) {
    await page.evaluate(`(() => {
      const rb = window.rb;
      const cam = rb.cams[0].cam.clone();
      cam.fov = ${c.fov ?? 60}; cam.aspect = 1600 / 900; cam.near = 0.5; cam.far = 2400; cam.updateProjectionMatrix();
      cam.position.set(${c.p.join(",")}); cam.lookAt(${c.at.join(",")}); cam.updateMatrixWorld();
      rb.camera = () => [{ cam, rect: { x: 0, y: 0, w: rb.renderer.width, h: rb.renderer.height }, car: 0 }];
      rb.advance(0.05);
    })()`);
    await page.waitForTimeout(80);
    await page.screenshot({ path: `${out}/${c.name}.jpg`, type: "jpeg", quality: 88 });
  }
  await page.close();
  if (camArg) {
    console.log(`${out}/cam.jpg`);
    continue;
  }
  const p4 = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  p4.on("pageerror", (e) => errors.push(String(e)));
  await open(p4, `?players=4&perf&arena=${arena}`);
  await p4.evaluate(`(() => {
    const rb = window.rb, base = { steer: 0, throttle: 1, brake: 0, pitch: 0, handbrake: false, wings: false, fire: false, drop: false };
    [0.1, -0.2, 0.3, 0].forEach((s, i) => (rb.override[i] = { ...base, steer: s }));
    rb.advance(2.5);
  })()`);
  await p4.waitForTimeout(80);
  await p4.screenshot({ path: `${out}/quad.jpg`, type: "jpeg", quality: 88 });
  if (!noperf) {
    await p4.evaluate(() => ((window as unknown as { rb: { clip: boolean } }).rb.clip = false));
    const measure = (show: boolean) =>
      p4.evaluate(`(() => {
        const rb = window.rb, gl = rb.renderer.gl, ctx = gl.getContext(), px = new Uint8Array(4);
        (${ENV_JS})(${show});
        const views = rb.views(0), run = (n) => {
          const t0 = performance.now();
          for (let i = 0; i < n; i++) rb.renderer.render(views, (k) => rb.carViews.setViewer(rb.world, k));
          ctx.readPixels(0, 0, 1, 1, ctx.RGBA, ctx.UNSIGNED_BYTE, px);
          return (performance.now() - t0) / n;
        };
        run(10);
        gl.info.autoReset = false; gl.info.reset();
        const ms = run(60);
        const calls = gl.info.render.calls / 60, tris = gl.info.render.triangles / 60;
        gl.info.autoReset = true;
        return { ms, calls, tris };
      })()`) as Promise<{ ms: number; calls: number; tris: number }>;
    const r = [];
    for (let i = 0; i < 3; i++) r.push(await measure(false), await measure(true));
    const med = (a: number[]) => a.sort((x, y) => x - y)[1];
    const off = med(r.filter((_, i) => i % 2 === 0).map((x) => x.ms)),
      on = med(r.filter((_, i) => i % 2 === 1).map((x) => x.ms));
    console.log(
      `${arena} 4p: hidden ${off.toFixed(2)} ms ${Math.round(r[0].calls)} calls ${Math.round(r[0].tris)} tris | shown ` +
        `${on.toFixed(2)} ms ${Math.round(r[1].calls)} calls ${Math.round(r[1].tris)} tris | +${(on - off).toFixed(2)} ms, ` +
        `+${((r[1].calls - r[0].calls) / 4).toFixed(1)} calls a view`,
    );
  }
  await p4.close();
  if (errors.length) console.log("console:\n  " + [...new Set(errors)].slice(0, 8).join("\n  "));
  const names = [...cams.map((c) => c.name), "quad"].map((n) => `${out}/${n}.jpg`).join(" ");
  execFileSync("bash", ["-c", `montage ${names} -tile 4x -geometry 480x270+2+2 -background '#111' ${out}/sheet.jpg`]);
  console.log(`${out}/sheet.jpg`);
}
await browser.close();
