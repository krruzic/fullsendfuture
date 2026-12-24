// Effects cost: a 4-player 1920x1080 match in real time with vsync off, cars sliding and firing, plus an explosion
// near every car every 0.5 s (a heavy fight), measured with the effects on and with them switched off (no update,
// no draw). Prints fps, frame ms, the effects' CPU ms per frame, draw calls and live sprite slots.
// Usage: node --experimental-transform-types tools/vfxperf.ts [arena] [--sw] (--sw: SwiftShader, a slow-GPU proxy).
import { captureUrl, launchBrowser } from "./lib/capture.ts";

/** The capture server of this working tree (tools/lib/capture.ts), not the playtest server. */
const RB = await captureUrl();

const arena = process.argv.find((a, i) => i > 1 && !a.startsWith("--")) ?? "stadium";
const sw = process.argv.includes("--sw");
const args = sw
  ? ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"]
  : ["--use-angle=vulkan", "--enable-features=Vulkan", "--ignore-gpu-blocklist"];
args.push("--disable-gpu-vsync", "--disable-frame-rate-limit");

async function measure(fxOn: boolean): Promise<Record<string, number>> {
  const browser = await launchBrowser({ executablePath: "/usr/bin/chromium", headless: true, args });
  try {
    const page = await browser.newPage({ viewport: sw ? { width: 960, height: 540 } : { width: 1920, height: 1080 } });
    for (let k = 0; ; k++)
      try {
        await page.goto(`${RB}/?players=4&perf&weapon=gatling&arena=${arena}`);
        await page.waitForFunction(() => (window as unknown as { rb?: { world?: unknown } }).rb?.world, null, {
          timeout: 30000,
        });
        await page.evaluate(() => (window as unknown as { rb: { arenaLoaded: Promise<void> } }).rb.arenaLoaded);
        break;
      } catch (e) {
        if (k > 3) throw e;
      }
    return await page.evaluate(async (fxOn) => {
      type Rb = {
        override: unknown[];
        world: { time: number; cars: { body: { pos: { x: number; y: number; z: number } } }[] };
        fx: {
          update(...a: unknown[]): void;
          handle(e: unknown[]): void;
          root: { visible: boolean };
        };
        stats: { frame(n: number): unknown } | null;
      };
      const rb = (window as unknown as { rb: Rb }).rb;
      const base = { brake: 0, pitch: 0, wings: false, drop: false };
      const cmds = [
        { steer: 0.8, throttle: 1, handbrake: true, fire: true },
        { steer: -0.6, throttle: 1, handbrake: false, fire: true },
        { steer: 0.5, throttle: 1, handbrake: true, fire: true },
        { steer: -0.9, throttle: 1, handbrake: true, fire: true },
      ];
      cmds.forEach((c, i) => (rb.override[i] = { ...base, ...c }));
      let fxMs = 0;
      const upd = rb.fx.update.bind(rb.fx);
      if (fxOn)
        rb.fx.update = (...a: unknown[]) => {
          const t = performance.now();
          upd(...a);
          fxMs += performance.now() - t;
        };
      else {
        rb.fx.update = () => {};
        rb.fx.handle = () => {};
        rb.fx.root.visible = false;
      }
      let next = 0;
      const boom = () => {
        if (rb.world.time < next) return;
        next = rb.world.time + 0.5;
        if (fxOn)
          rb.fx.handle(
            rb.world.cars.map((c) => ({
              type: "explode",
              kind: "car",
              radius: 5,
              pos: { x: c.body.pos.x + 6, y: c.body.pos.y, z: c.body.pos.z + 6 },
            })),
          );
      };
      await new Promise((r) => setTimeout(r, 2000));
      const t0 = performance.now();
      let frames = 0;
      const times: number[] = [];
      fxMs = 0;
      await new Promise<void>((res) => {
        let last = performance.now();
        const tick = () => {
          const now = performance.now();
          times.push(now - last);
          last = now;
          frames++;
          boom();
          if (now - t0 < 6000) requestAnimationFrame(tick);
          else res();
        };
        requestAnimationFrame(tick);
      });
      const el = performance.now() - t0;
      times.sort((a, b) => a - b);
      const perf = (window as unknown as { rbPerf?: Record<string, number> }).rbPerf ?? {};
      return {
        fps: (frames * 1000) / el,
        frameMs: el / frames,
        p90: times[Math.floor(times.length * 0.9)],
        fxCpuMs: fxMs / frames,
        cpuMs: perf.cpuMs ?? 0,
        calls: perf.calls ?? 0,
        particles: perf.particles ?? 0,
      };
    }, fxOn);
  } finally {
    await browser.close();
  }
}

const off = await measure(false);
const on = await measure(true);
const f = (o: Record<string, number>) =>
  Object.entries(o)
    .map(([k, v]) => `${k} ${v.toFixed(2)}`)
    .join("  ");
console.log(`${arena}${sw ? " (swiftshader)" : ""}\n  fx off: ${f(off)}\n  fx on:  ${f(on)}`);
