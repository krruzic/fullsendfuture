// What each mesh costs on the GPU: one 4-player battle of CPU drivers per arena (as tools/perf.ts: a served build,
// 1920x1080, vsync off, the machine to itself), paused --at seconds in (default 8), then every mesh's draws are
// wrapped in a GPU timer query (EXT_disjoint_timer_query_webgl2, through onBeforeRender / onAfterRender) for 40
// frames. Prints GPU ms a frame (all views together) per scene subtree down to --depth (default 2) and the --top
// (default 40) single meshes, with draws and triangles a frame. The sum is the scene passes only (no clears, bloom,
// grade). At 1080p the frame is bound by the GPU (docs/handoff/perf-render.md), so this is the list to work down.
// Usage: node --experimental-transform-types tools/perfparts.ts <arena ...> [--url=http://127.0.0.1:5231/]
//   [--scale=1] [--players=4] [--eval="js"]
import { launchBrowser } from "./lib/capture.ts";

const argv = process.argv.slice(2);
const opt = (k: string, d: string) => argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const arenas = argv.filter((a) => !a.startsWith("--"));
const url = opt("url", "http://127.0.0.1:5231/");
const browser = await launchBrowser({
  exclusive: true,
  args: [
    "--use-angle=vulkan",
    "--enable-features=Vulkan",
    "--ignore-gpu-blocklist",
    "--disable-gpu-vsync",
    "--disable-frame-rate-limit",
  ],
});
try {
  for (const arena of arenas) {
    const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
    await page.goto(`${url}?players=${opt("players", "4")}&watch&perf&arena=${arena}&cartex=4096&hour=own`);
    await page.waitForFunction(() => (window as unknown as { rb?: { world?: unknown } }).rb?.world, null, {
      timeout: 120000,
    });
    await page.evaluate(() => (window as unknown as { rb: { arenaLoaded: Promise<void> } }).rb.arenaLoaded);
    await page.evaluate(
      ([s, js]) => {
        (window as unknown as { rb: { renderer: { scale: number } } }).rb.renderer.scale = Number(s);
        if (js) (0, eval)(js);
      },
      [opt("scale", "1"), opt("eval", "")],
    );
    await page.evaluate((ms) => new Promise((r) => setTimeout(r, ms)), Number(opt("at", "8")) * 1000);
    const res = await page.evaluate(
      async (depth) => {
        type Hook = (...a: unknown[]) => void;
        type O = {
          children: O[];
          parent: O | null;
          name: string;
          type: string;
          isMesh?: boolean;
          count?: number;
          material?: { type: string; transparent: boolean } | { type: string; transparent: boolean }[];
          geometry?: { index: { count: number } | null; attributes: { position?: { count: number } } };
          onBeforeRender: Hook;
          onAfterRender: Hook;
        };
        const rb = (
          window as unknown as {
            rb: {
              paused: boolean;
              prof: { on: boolean };
              renderer: { scene: O; gl: { getContext(): WebGL2RenderingContext } };
            };
          }
        ).rb;
        const gl = rb.renderer.gl.getContext();
        const ext = gl.getExtension("EXT_disjoint_timer_query_webgl2") as { TIME_ELAPSED_EXT: number } | null;
        if (!ext) return null;
        const frames = (n: number) =>
          new Promise<void>((done) => {
            const f = () => (--n > 0 ? requestAnimationFrame(f) : done());
            requestAnimationFrame(f);
          });
        rb.paused = true;
        rb.prof.on = false;
        await frames(20);
        const meshes: O[] = [];
        const walk = (o: O) => {
          if (o.isMesh) meshes.push(o);
          o.children.forEach(walk);
        };
        walk(rb.renderer.scene);
        const pending: { q: WebGLQuery; i: number }[] = [];
        const draws = meshes.map(() => 0);
        const saved = meshes.map((m) => [m.onBeforeRender, m.onAfterRender] as [Hook, Hook]);
        meshes.forEach((m, i) => {
          const [b, a] = saved[i];
          m.onBeforeRender = function (this: unknown, ...args: unknown[]) {
            b.apply(this, args);
            const q = gl.createQuery()!;
            gl.beginQuery(ext.TIME_ELAPSED_EXT, q);
            pending.push({ q, i });
            draws[i]++;
          };
          m.onAfterRender = function (this: unknown, ...args: unknown[]) {
            gl.endQuery(ext.TIME_ELAPSED_EXT);
            a.apply(this, args);
          };
        });
        const N = 40;
        await frames(N);
        meshes.forEach((m, i) => ([m.onBeforeRender, m.onAfterRender] = saved[i]));
        await frames(10);
        const ns = meshes.map(() => 0);
        for (const p of pending) {
          if (gl.getQueryParameter(p.q, gl.QUERY_RESULT_AVAILABLE))
            ns[p.i] += gl.getQueryParameter(p.q, gl.QUERY_RESULT);
          gl.deleteQuery(p.q);
        }
        rb.paused = false;
        const path = (o: O) => {
          const p: number[] = [];
          for (let x = o; x.parent; x = x.parent) p.push(x.parent.children.indexOf(x));
          return p.reverse();
        };
        const single = meshes.map((m, i) => {
          const mats = ([] as { type: string; transparent: boolean }[]).concat(m.material ?? []);
          const g = m.geometry;
          const tris = ((g?.index?.count ?? g?.attributes.position?.count ?? 0) / 3) * (m.count ?? 1);
          return {
            path: path(m),
            label: `${m.type}${m.count !== undefined ? "x" + m.count : ""}${m.name ? " " + m.name : ""} ${mats.map((x) => x.type.replace("Material", "") + (x.transparent ? "(T)" : "")).join("+")}`,
            ms: ns[i] / N / 1e6,
            draws: draws[i] / N,
            ktris: (tris * draws[i]) / N / 1000,
          };
        });
        const groups = new Map<string, { ms: number; draws: number; ktris: number; meshes: number }>();
        for (const s of single)
          for (let d = 1; d <= Math.min(depth, s.path.length - 1); d++) {
            const k = s.path.slice(0, d).join(".");
            const g = groups.get(k) ?? { ms: 0, draws: 0, ktris: 0, meshes: 0 };
            g.ms += s.ms;
            g.draws += s.draws;
            g.ktris += s.ktris;
            g.meshes++;
            groups.set(k, g);
          }
        return {
          total: single.reduce((a, s) => a + s.ms, 0),
          groups: [...groups.entries()].map(([k, g]) => ({ k, ...g })),
          single: single.filter((s) => s.draws > 0).map((s) => ({ ...s, path: s.path.join(".") })),
        };
      },
      Number(opt("depth", "2")),
    );
    if (!res) {
      console.log(`${arena}: no EXT_disjoint_timer_query_webgl2 in this browser`);
      continue;
    }
    const row = (ms: number, draws: number, ktris: number, what: string) =>
      `  ${ms.toFixed(3).padStart(7)} ${draws.toFixed(1).padStart(6)} ${ktris.toFixed(0).padStart(6)}  ${what}`;
    console.log(`${arena}: scene passes ${res.total.toFixed(2)} GPU ms a frame`);
    console.log("   GPU ms  draws k tris  subtree");
    for (const g of res.groups.sort((a, b) => b.ms - a.ms))
      if (g.ms > 0.005) console.log(row(g.ms, g.draws, g.ktris, `${g.k} [${g.meshes} meshes]`));
    console.log("   GPU ms  draws k tris  mesh");
    for (const s of res.single.sort((a, b) => b.ms - a.ms).slice(0, Number(opt("top", "40"))))
      console.log(row(s.ms, s.draws, s.ktris, `${s.path} ${s.label}`));
    await page.close();
  }
} finally {
  await browser.close();
}
