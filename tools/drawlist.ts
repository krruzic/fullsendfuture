// Who draws what: every draw of a 4-player frame by its place in the scene (group path, material, triangles), with the
// GL uniform calls and JS microseconds each group costs, averaged over --frames frames of a running CPU-driver match.
// Usage: node --experimental-transform-types tools/drawlist.ts [arena] [--frames=60] [--q=<extra query>] [--top=60]
import { captureUrl, launchBrowser } from "./lib/capture.ts";

const argv = process.argv.slice(2);
const opt = (k: string, d: string) => argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const arenas = argv.filter((a) => !a.startsWith("--"));
const url = opt("url", "") || `${await captureUrl()}/`;
const browser = await launchBrowser();
try {
  for (const arena of arenas.length ? arenas : ["stadium"]) {
    const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
    await page.goto(`${url}?players=4&watch&draw=three&arena=${arena}${opt("q", "") ? `&${opt("q", "")}` : ""}`);
    await page.waitForFunction(() => (window as unknown as { rb?: { world?: unknown } }).rb?.world, null, {
      timeout: 120000,
    });
    await page.evaluate(() => (window as unknown as { rb: { arenaLoaded: Promise<void> } }).rb.arenaLoaded);
    await page.waitForTimeout(6000);
    const rows = await page.evaluate(
      async (frames) => {
        type O = { name: string; type: string; parent: O | null; userData: Record<string, unknown>; children: O[] };
        type Rb = Record<string, never> & {
          renderer: { gl: Record<string, (...a: unknown[]) => unknown> & { getContext(): Record<string, unknown> } };
        };
        const rb = (window as unknown as { rb: Rb }).rb as unknown as {
          renderer: Rb["renderer"];
          carViews: { root: O };
          fx: { root: O };
          rulesView: { root: O };
          arenaFx: { mesh: O };
          props: O;
        };
        const gl = rb.renderer.gl;
        const ctx = gl.getContext();
        let uni = 0;
        for (let o = Object.getPrototypeOf(ctx); o && o !== Object.prototype; o = Object.getPrototypeOf(o))
          for (const k of Object.getOwnPropertyNames(o))
            if (/^uniform\d|^uniformMatrix/.test(k)) {
              const f = o[k] as (...a: unknown[]) => unknown;
              ctx[k] = (...a: unknown[]) => (uni++, f.apply(ctx, a));
            }
        const top = (o: O): string => {
          const path: string[] = [];
          for (let p: O | null = o; p; p = p.parent) {
            const nm =
              p === rb.carViews.root
                ? "CARS"
                : p === rb.fx.root
                  ? "FX"
                  : p === rb.rulesView.root
                    ? "RULES"
                    : p === rb.arenaFx.mesh
                      ? "ARENA"
                      : p === rb.props
                        ? "PROPS"
                        : p.name || "";
            if (nm) path.unshift(nm);
          }
          return path.slice(0, 3).join("/") || o.type;
        };
        const acc: Record<string, { n: number; tris: number; uni: number; us: number }> = {};
        const was = gl.renderBufferDirect;
        gl.renderBufferDirect = function (this: unknown, ...a: unknown[]) {
          const [, , geo, mat, obj] = a as unknown as [
            unknown,
            unknown,
            { index: { count: number } | null; attributes: { position?: { count: number } } },
            { type: string; name: string; customProgramCacheKey(): string },
            O & { count?: number },
          ];
          const key = `${top(obj)} | ${obj.type}${obj.count !== undefined ? "*" : ""} | ${mat.name || mat.type} ${mat.customProgramCacheKey().length < 20 ? mat.customProgramCacheKey() : ""}`;
          const u0 = uni,
            t0 = performance.now();
          const r = was.apply(gl, a);
          const x = (acc[key] ??= { n: 0, tris: 0, uni: 0, us: 0 });
          x.us += (performance.now() - t0) * 1000;
          x.uni += uni - u0;
          x.n++;
          x.tris += ((geo.index?.count ?? geo.attributes.position?.count ?? 0) / 3) * (obj.count ?? 1);
          return r;
        };
        let n = 0;
        await new Promise<void>((done) => {
          const f = () => (++n > frames ? done() : requestAnimationFrame(f));
          requestAnimationFrame(f);
        });
        gl.renderBufferDirect = was;
        return Object.entries(acc).map(([k, v]) => ({
          k,
          n: v.n / frames,
          tris: v.tris / frames,
          uni: v.uni / frames,
          us: v.us / frames,
        }));
      },
      Number(opt("frames", "60")),
    );
    rows.sort((a, b) => b.n - a.n);
    const sum = (f: (r: (typeof rows)[0]) => number) => rows.reduce((s, r) => s + f(r), 0);
    console.log(
      `\n${arena}: ${sum((r) => r.n).toFixed(0)} draws, ${sum((r) => r.uni).toFixed(0)} uniform calls, ${(sum((r) => r.tris) / 1000).toFixed(0)}k tris, ${(sum((r) => r.us) / 1000).toFixed(2)} ms in renderBufferDirect a frame`,
    );
    console.log("  draws    uni      us   ktris  what");
    for (const r of rows.slice(0, Number(opt("top", "60"))))
      console.log(
        `${r.n.toFixed(1).padStart(7)} ${r.uni.toFixed(0).padStart(6)} ${r.us.toFixed(0).padStart(7)} ${(r.tris / 1000).toFixed(1).padStart(7)}  ${r.k}`,
      );
    await page.close();
  }
} finally {
  await browser.close();
}
