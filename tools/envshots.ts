// Surroundings review (dev server on :5230): per arena the arena-select orbit, a high overview, low looks out over
// the walls, chase views from three spawns and a 4-player split, into runs/env2/<arena>/<tag>/ plus a sheet; prints
// the surroundings' cost (draw calls, triangles, 4-view render ms) shown vs hidden (objects with userData.env).
// Usage: node --experimental-transform-types tools/envshots.ts <arena|all> <tag> [--noperf] [--t=seconds]
//   [--cam=x,y,z,atx,aty,atz[,fov]] (one still only)
import { type Page } from "playwright-core";
import { captureUrl, launchBrowser } from "./lib/capture.ts";
import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync } from "node:fs";

/** The capture server of this working tree (tools/lib/capture.ts), not the playtest server. */
const RB = await captureUrl();

const ALL = ["tundra", "atomic", "downtown", "plaza", "roadkill", "melee", "dungeon"];
const which = process.argv[2] ?? "all";
const tag = process.argv[3] ?? "now";
const noperf = process.argv.includes("--noperf");
const tArg = Number(process.argv.find((a) => a.startsWith("--t="))?.slice(4) ?? 0.5);
const arenas = which === "all" ? ALL : which.split(",");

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
  await page.goto(`${RB}/${url}&hour=own`);
  await page.waitForFunction(() => (window as unknown as { rb?: { world?: unknown } }).rb?.world, null, {
    timeout: 60000,
  });
  await page.evaluate(() => (window as unknown as { rb: { arenaLoaded: Promise<void> } }).rb.arenaLoaded);
  await page.evaluate(() => ((window as unknown as { rb: { clip: boolean } }).rb.clip = true));
}

const ENV_JS = `(show, sky) => window.rb.renderer.scene.traverse((o) => { if (o.userData.env) o.visible = show; if (o.userData.sky) o.visible = sky; })`;

for (const arena of arenas) {
  const out = `runs/env2/${arena}/${tag}`;
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  const errors: string[] = [];
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  await open(page, `?players=1&arena=${arena}`);
  await page.evaluate(`(() => { const rb = window.rb; rb.hud.canvas.style.display = "none"; rb.advance(${tArg}); })()`);
  const size = (await page.evaluate(`window.rb.world.arena.def.size`)) as number;
  const r = size * 0.62;
  const indoor = arena === "dungeon";
  type Cam = { name: string; p: number[]; at: number[]; fov?: number };
  const only = process.argv.find((a) => a.startsWith("--cam="));
  const v = only?.slice(6).split(",").map(Number);
  const cams: Cam[] = v
    ? [{ name: "cam", p: v.slice(0, 3), at: v.slice(3, 6), fov: v[6] ?? 60 }]
    : [
        indoor
          ? { name: "orbit", p: [Math.sin(0.6) * 50, 18, Math.cos(0.6) * 50], at: [0, 0, 0], fov: 50 }
          : { name: "orbit", p: [Math.sin(0.6) * r, r * 0.42, Math.cos(0.6) * r], at: [0, 0, 0], fov: 50 },
        { name: "overview", p: [0, size * 0.55, -size * 0.62], at: [0, 0, size * 0.1], fov: 60 },
        ...(
          [
            ["outN", 0, 1],
            ["outE", 1, 0],
            ["outS", 0, -1],
            ["outW", -1, 0],
          ] as const
        ).map(([name, x, z]) => ({
          name,
          p:
            arena === "atomic"
              ? [x * 75 + z * 9, 7, z * 75 + x * 9]
              : [-x * size * 0.2 + z * 9, indoor ? 6 : arena === "downtown" ? 26 : 9, -z * size * 0.2 + x * 9],
          at: [x * size, indoor ? 10 : 24, z * size],
          fov: 70,
        })),
      ];
  for (const c of cams) {
    await page.evaluate(`(() => {
      const rb = window.rb;
      const cam = rb.cams[0].cam.clone();
      cam.fov = ${c.fov ?? 60}; cam.aspect = 1600 / 900; cam.near = 1; cam.far = 2400; cam.updateProjectionMatrix();
      cam.position.set(${c.p.join(",")}); cam.lookAt(${c.at.join(",")}); cam.updateMatrixWorld();
      rb.camera = () => [{ cam, rect: { x: 0, y: 0, w: rb.renderer.width, h: rb.renderer.height }, car: 0 }];
      rb.advance(0.05);
    })()`);
    await page.waitForTimeout(80);
    await page.screenshot({ path: `${out}/${c.name}.jpg`, type: "jpeg", quality: 88 });
  }
  if (v) {
    await page.close();
    console.log(`${out}/cam.jpg`);
    continue;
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
    await page.waitForTimeout(80);
    await page.screenshot({ path: `${out}/chase${s}.jpg`, type: "jpeg", quality: 88 });
  }
  await page.close();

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
    // render-only, uncapped: the four views drawn 60 times, synced by a pixel read; draw calls / triangles per frame
    const measure = (show: boolean, sky = true) =>
      p4.evaluate(`(() => {
        const rb = window.rb, gl = rb.renderer.gl, ctx = gl.getContext(), px = new Uint8Array(4);
        (${ENV_JS})(${show}, ${sky});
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
        return { ms: +ms.toFixed(2), calls: Math.round(calls), tris: Math.round(tris) };
      })()`);
    const noSky = ((await measure(false, false)) as { ms: number }).ms;
    const res = [await measure(false), await measure(true), await measure(false), await measure(true)] as {
      ms: number;
      calls: number;
      tris: number;
    }[];
    const off = (res[0].ms + res[2].ms) / 2,
      on = (res[1].ms + res[3].ms) / 2;
    console.log(
      `${arena} 4p: hidden ${off.toFixed(2)} ms ${res[0].calls} calls ${res[0].tris} tris | shown ${on.toFixed(2)} ms ` +
        `${res[1].calls} calls ${res[1].tris} tris | +${(on - off).toFixed(2)} ms, +${res[1].calls - res[0].calls} calls ` +
        `(${((res[1].calls - res[0].calls) / 4).toFixed(1)} a view); sky ${(off - noSky).toFixed(2)} ms`,
    );
  }
  await p4.close();
  if (errors.length) console.log("console:\n  " + [...new Set(errors)].slice(0, 8).join("\n  "));
  execFileSync("bash", [
    "-c",
    `montage ${out}/orbit.jpg ${out}/overview.jpg ${out}/outN.jpg ${out}/outE.jpg ${out}/outS.jpg ${out}/outW.jpg ` +
      `${out}/chase*.jpg ${out}/quad.jpg -tile 3x -geometry 640x360+3+3 -background '#111' ${out}/sheet.jpg`,
  ]);
  console.log(`${out}/sheet.jpg`);
}
await browser.close();
