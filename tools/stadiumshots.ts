// Stadium bowl review (dev server on :5230): the arena-select orbit, a high overview, chase views, close looks at
// the stands and a 4-player split with draw calls / triangles / fps, into runs/stadium2/<tag>/ plus a sheet.
// Usage: node --experimental-transform-types tools/stadiumshots.ts <tag> [--cheer]
import { type Page } from "playwright-core";
import { captureUrl, launchBrowser } from "./lib/capture.ts";
import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync } from "node:fs";

/** The capture server of this working tree (tools/lib/capture.ts), not the playtest server. */
const RB = await captureUrl();

const tag = process.argv[2] ?? "now";
const cheer = process.argv.includes("--cheer");
const out = `runs/stadium2/${tag}`;
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

type Cam = { name: string; p: [number, number, number]; at: [number, number, number]; fov?: number };
const only = process.argv.find((a) => a.startsWith("--cam="));
const CAMS: Cam[] = only
  ? [
      {
        name: "cam",
        p: only.slice(6).split(",").slice(0, 3).map(Number),
        at: only.slice(6).split(",").slice(3).map(Number),
      } as Cam,
    ]
  : [
      { name: "orbit", p: [Math.sin(0.6) * 141, 59, Math.cos(0.6) * 141], at: [0, 0, 0], fov: 50 },
      { name: "overview", p: [0, 142, -108], at: [0, 0, -6], fov: 60 },
      { name: "low", p: [-60, 4, -60], at: [40, 22, 70], fov: 70 },
      { name: "stands", p: [60, 12, 40], at: [120, 28, 90], fov: 55 },
      { name: "close", p: [60.3, 24, 77.2], at: [88.4, 22.5, 88.4], fov: 60 },
      { name: "upper", p: [-38.3, 36, -105.2], at: [-63.6, 40, -124.7], fov: 60 },
      { name: "hoop", p: [0, 8, -4], at: [0, 14, 40], fov: 70 },
    ];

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
const shoot = async (page: Page, f: string) => {
  await page.waitForTimeout(80);
  await page.screenshot({ path: `${out}/${f}.jpg`, type: "jpeg", quality: 88 });
};

const errors: string[] = [];
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
page.on("pageerror", (e) => errors.push(String(e)));
page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
await open(page, "?players=1&arena=stadium");
await page.evaluate(`(() => { const rb = window.rb; rb.hud.canvas.style.display = "none"; rb.advance(0.5); })()`);
if (cheer) await page.evaluate(`window.rb.props?.userData.crowd?.cheerAll(1)`);
for (const c of CAMS) {
  await page.evaluate(`(() => {
    const rb = window.rb;
    const cam = rb.cams[0].cam.clone();
    cam.fov = ${c.fov ?? 60}; cam.aspect = 1600 / 900; cam.near = 1; cam.far = 3000; cam.updateProjectionMatrix();
    cam.position.set(${c.p.join(",")}); cam.lookAt(${c.at.join(",")}); cam.updateMatrixWorld();
    rb.camera = () => [{ cam, rect: { x: 0, y: 0, w: rb.renderer.width, h: rb.renderer.height }, car: 0 }];
    rb.advance(0.05);
  })()`);
  await shoot(page, c.name);
}
if (only) {
  await browser.close();
  process.exit(0);
}
await page.evaluate(`(() => { window.rb.camera = null; window.rb.hud.canvas.style.display = ""; })()`);
for (const s of [0, 3, 5]) {
  await page.evaluate(`(() => {
    const rb = window.rb, sp = rb.world.spec.arena.spawns[${s}];
    const c = rb.world.cars[0]; c.body.pos = { x: sp.p[0], y: sp.p[1], z: sp.p[2] };
    const a = sp.yaw * Math.PI / 360; c.body.q = { x: 0, y: Math.sin(a), z: 0, w: Math.cos(a) };
    c.body.vel = { x: 0, y: 0, z: 0 };
    rb.override[0] = { steer: 0, throttle: 0.6, brake: 0, pitch: 0, handbrake: false, wings: false, fire: false, drop: false };
    rb.advance(1.2);
  })()`);
  await shoot(page, `chase${s}`);
}
await page.close();

const p4 = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
p4.on("pageerror", (e) => errors.push(String(e)));
await open(p4, "?players=4&perf&arena=stadium");
await p4.evaluate(`(() => {
  const rb = window.rb, base = { steer: 0, throttle: 1, brake: 0, pitch: 0, handbrake: false, wings: false, fire: false, drop: false };
  [0.1, -0.2, 0.3, 0].forEach((s, i) => (rb.override[i] = { ...base, steer: s }));
  rb.advance(2.5);
})()`);
await shoot(p4, "quad");
await p4.evaluate(() => ((window as unknown as { rb: { clip: boolean } }).rb.clip = false));
// the bowl's cost: the same live 4-player battle with the Stadium dressing shown and hidden
const sample = async (show: boolean) => {
  await p4.evaluate(`window.rb.props.visible = ${show}`);
  await p4.waitForTimeout(4000);
  return p4.evaluate(() => {
    const p = (window as unknown as { rbPerf?: { fps: number; calls: number; triangles: number; cpuMs: number } })
      .rbPerf;
    return p
      ? {
          fps: +p.fps.toFixed(1),
          calls: Math.round(p.calls),
          tris: Math.round(p.triangles),
          cpuMs: +p.cpuMs.toFixed(2),
        }
      : null;
  });
};
// render-only cost, uncapped: the four views drawn 60 times, synced by a pixel read
const renderMs = (show: boolean) =>
  p4.evaluate(`(() => {
    const rb = window.rb, gl = rb.renderer.gl, ctx = gl.getContext(), px = new Uint8Array(4);
    rb.props.visible = ${show};
    const views = rb.views(0), run = (n) => {
      const t0 = performance.now();
      for (let i = 0; i < n; i++) rb.renderer.render(views, (k) => rb.carViews.setViewer(rb.world, k));
      ctx.readPixels(0, 0, 1, 1, ctx.RGBA, ctx.UNSIGNED_BYTE, px);
      return (performance.now() - t0) / n;
    };
    run(10);
    return +run(60).toFixed(2);
  })()`);
const ms = [await renderMs(false), await renderMs(true), await renderMs(false), await renderMs(true)];
console.log("4p render ms (without, with, without, with)", JSON.stringify(ms));
if (process.argv.includes("--parts")) {
  const parts = await p4.evaluate(`(() => {
    const rb = window.rb, gl = rb.renderer.gl, ctx = gl.getContext(), px = new Uint8Array(4);
    const bowl = rb.props.children[0], views = rb.views(0);
    const run = (n) => {
      const t0 = performance.now();
      for (let i = 0; i < n; i++) rb.renderer.render(views, (k) => rb.carViews.setViewer(rb.world, k));
      ctx.readPixels(0, 0, 1, 1, ctx.RGBA, ctx.UNSIGNED_BYTE, px);
      return (performance.now() - t0) / n;
    };
    run(10);
    const all = run(60), out = { all: +all.toFixed(2) };
    bowl.children.forEach((c, i) => { c.visible = false; run(5); out[i] = +(all - run(60)).toFixed(2); c.visible = true; });
    return out;
  })()`);
  console.log("per part ms saved when hidden", JSON.stringify(parts));
}
const shown = await sample(true);
const hidden = await sample(false);
await p4.evaluate(`window.rb.props.visible = true`);
console.log("4p with bowl", JSON.stringify(shown), "without", JSON.stringify(hidden));
await p4.close();
await browser.close();
if (errors.length) console.log("console:\n  " + [...new Set(errors)].slice(0, 8).join("\n  "));
execFileSync("bash", [
  "-c",
  `montage ${out}/orbit.jpg ${out}/overview.jpg ${out}/low.jpg ${out}/stands.jpg ${out}/close.jpg ${out}/upper.jpg ${out}/hoop.jpg ${out}/chase*.jpg ` +
    `${out}/quad.jpg -tile 3x -geometry 640x360+3+3 -background '#111' ${out}/sheet.jpg`,
]);
console.log(`${out}/sheet.jpg`);
