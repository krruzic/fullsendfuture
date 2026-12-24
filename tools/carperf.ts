// Car material cost, A / B: a 4-player split screen on one arena, frozen (clip) so every frame draws the same
// thing; the GPU time of the game's render (EXT_disjoint_timer_query_webgl2 round Renderer.render, so a busy CPU
// doesn't count) over N frames, with the cars shown and hidden; the difference is what the cars cost. Builds served on the given URLs (pnpm build,
// any static server). Usage: node --experimental-transform-types tools/carperf.ts <arena> <urlA> [<urlB>]
//   [--rounds=3] [--frames=240]
import { type Page } from "playwright-core";
import { launchBrowser } from "./lib/capture.ts";

const argv = process.argv.slice(2);
const opt = (k: string, d: string) => argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const [arena, ...urls] = argv.filter((a) => !a.startsWith("--"));
const rounds = Number(opt("rounds", "3"));
const frames = Number(opt("frames", "240"));
const browser = await launchBrowser({
  executablePath: "/usr/bin/chromium",
  headless: true,
  args: [
    "--use-angle=vulkan",
    "--enable-features=Vulkan",
    "--ignore-gpu-blocklist",
    "--disable-gpu-vsync",
    "--disable-frame-rate-limit",
  ],
});

async function open(url: string): Promise<Page> {
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  await page.goto(`${url}?arena=${arena}&players=4&watch&seed=5&quality=high`);
  await page.waitForFunction(() => (window as unknown as { rb?: { world?: unknown } }).rb?.world, null, {
    timeout: 60000,
  });
  await page.evaluate(() => (window as unknown as { rb: { arenaLoaded: Promise<void> } }).rb.arenaLoaded);
  await page.waitForTimeout(4000);
  await page.evaluate(() => ((window as unknown as { rb: { clip: boolean } }).rb.clip = true));
  return page;
}

/** Median GPU ms of the game's render over n frames, cars on or off. */
async function time(page: Page, cars: boolean): Promise<number> {
  return page.evaluate(
    ([n, on]) =>
      new Promise<number>((done) => {
        type R = { render: (...a: unknown[]) => void; gl: { getContext(): WebGL2RenderingContext } };
        const rb = (window as unknown as { rb: { carViews: { root: { visible: boolean } }; renderer: R } }).rb;
        const gl = rb.renderer.gl.getContext();
        const ext = gl.getExtension("EXT_disjoint_timer_query_webgl2") as { TIME_ELAPSED_EXT: number } | null;
        if (!ext) return done(NaN);
        rb.carViews.root.visible = on as boolean;
        const orig = rb.renderer.render;
        const pending: WebGLQuery[] = [];
        const ts: number[] = [];
        rb.renderer.render = function (this: R, ...a: unknown[]) {
          const q = gl.createQuery()!;
          gl.beginQuery(ext.TIME_ELAPSED_EXT, q);
          orig.apply(this, a);
          gl.endQuery(ext.TIME_ELAPSED_EXT);
          pending.push(q);
          while (pending.length && gl.getQueryParameter(pending[0], gl.QUERY_RESULT_AVAILABLE)) {
            const q0 = pending.shift()!;
            ts.push(gl.getQueryParameter(q0, gl.QUERY_RESULT) / 1e6);
            gl.deleteQuery(q0);
          }
          if (ts.length >= (n as number)) {
            rb.renderer.render = orig;
            rb.carViews.root.visible = true;
            ts.sort((x, y) => x - y);
            done(ts[ts.length >> 1]);
          }
        };
      }),
    [frames, cars] as const,
  );
}

const res = urls.map(() => ({ on: [] as number[], off: [] as number[] }));
for (const [i, u] of urls.entries()) {
  const p = await open(u);
  for (let r = 0; r < rounds; r++) {
    res[i].on.push(await time(p, true));
    res[i].off.push(await time(p, false));
  }
  await p.close();
}
const med = (a: number[]) => [...a].sort((x, y) => x - y)[a.length >> 1];
for (const [i, u] of urls.entries()) {
  const on = med(res[i].on),
    off = med(res[i].off);
  console.log(
    `${arena} ${u}: GPU ${on.toFixed(2)} ms a frame with cars, ${off.toFixed(2)} without, cars ${(on - off).toFixed(2)} ms`,
  );
}
await browser.close();
