// HUD cost: a 4-player split-screen match of CPU drivers (?watch) on the dev server (:5230) in headless Chromium,
// the HUD's draw calls (Hud.draw, and RulesHud.draw when it has one: the old HUD) timed per frame in JS, with Chromium's CPU throttle (default 4x,
// the release's weak profile). Prints the HUD's mean / p90 ms per frame and the frame p50 / p90.
// Usage: node --experimental-transform-types tools/hudperf.ts [arena] [--rules=chaos] [--players=4] [--throttle=4]
//   [--secs=8] [--size=1920x1080] [--url=http://localhost:5230/] [--parts=stock.manual.stock.stock,...] [--no-gauge] (the
//   speedometer switched off: its cost by difference)
import { captureUrl, launchBrowser } from "./lib/capture.ts";

/** The capture server of this working tree (tools/lib/capture.ts), not the playtest server. */
const RB = await captureUrl();

const argv = process.argv.slice(2);
const opt = (k: string, d: string) => argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const arena = argv.find((a) => !a.startsWith("--")) ?? "tundra";
const [w, h] = opt("size", "1920x1080").split("x").map(Number);
const browser = await launchBrowser({
  executablePath: "/usr/bin/chromium",
  headless: true,
  args: ["--use-angle=vulkan", "--enable-features=Vulkan", "--ignore-gpu-blocklist", "--disable-gpu-vsync"],
});
// other agents' edits reload the dev server's page now and then: try again
const rules = opt("rules", "");
async function run() {
  const page = await browser.newPage({ viewport: { width: w, height: h } });
  await page.goto(
    `${opt("url", `${RB}/`)}?players=${opt("players", "4")}&watch&arena=${arena}&quality=low${rules ? `&rules=${rules}` : ""}${opt("parts", "") ? `&parts=${opt("parts", "")}` : ""}`,
  );
  await page.waitForFunction(() => (window as unknown as { rb?: { world?: unknown } }).rb?.world, null, {
    timeout: 60000,
  });
  await page.evaluate(() => (window as unknown as { rb: { arenaLoaded: Promise<void> } }).rb.arenaLoaded);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: Number(opt("throttle", "4")) });
  const r = await page.evaluate(
    async ([secs, noGauge]) => {
      type Drawable = { draw?: (...a: unknown[]) => unknown };
      const rb = (window as unknown as { rb: { hud: Drawable; rulesHud: Drawable } }).rb;
      const H = rb.hud as { gauge: (...a: unknown[]) => unknown };
      let gAcc = 0,
        gSum = 0;
      if (noGauge) H.gauge = () => {};
      else {
        const gd = H.gauge.bind(H);
        H.gauge = (...a: unknown[]) => {
          const t = performance.now();
          gd(...a);
          gAcc += performance.now() - t;
        };
      }
      const hud: number[] = [];
      let acc = 0;
      for (const o of [rb.hud, rb.rulesHud]) {
        if (typeof o.draw !== "function") continue;
        const d = o.draw.bind(o);
        o.draw = (...a: unknown[]) => {
          const t = performance.now();
          const v = d(...a);
          acc += performance.now() - t;
          return v;
        };
      }
      await new Promise((res) => setTimeout(res, 2500));
      const frames: number[] = [];
      let last = performance.now();
      const t0 = last;
      await new Promise<void>((done) => {
        const f = (now: number) => {
          frames.push(now - last);
          hud.push(acc);
          acc = 0;
          gSum += gAcc;
          gAcc = 0;
          last = now;
          if (now - t0 < secs * 1000) requestAnimationFrame(f);
          else done();
        };
        acc = 0;
        gAcc = 0;
        requestAnimationFrame(f);
      });
      const q = (a: number[], p: number) => [...a].sort((x, y) => x - y)[Math.floor(a.length * p)];
      return {
        frames: frames.length,
        hudMean: hud.reduce((a, b) => a + b, 0) / hud.length,
        hudP90: q(hud, 0.9),
        hudMax: Math.max(...hud),
        gauge: gSum / hud.length,
        frameP50: q(frames, 0.5),
        frameP90: q(frames, 0.9),
      };
    },
    [Number(opt("secs", "8")), argv.includes("--no-gauge")] as const,
  );
  return r;
}
let r!: Awaited<ReturnType<typeof run>>;
for (let k = 0; k < 4; k++)
  try {
    r = await run();
    break;
  } catch (e) {
    if (k === 3) throw e;
  }
console.log(
  `${arena} ${rules || "standard"}${argv.includes("--no-gauge") ? " (no gauge)" : ""} x${opt("throttle", "4")}: HUD mean ${r.hudMean.toFixed(2)} ms (gauge ${r.gauge.toFixed(3)}), p90 ${r.hudP90.toFixed(2)}, max ${r.hudMax.toFixed(1)}; frame p50 ${r.frameP50.toFixed(1)} p90 ${r.frameP90.toFixed(1)} ms (${r.frames} frames)`,
);
await browser.close();
