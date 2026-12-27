// Release perf: a 4-player split-screen match of CPU drivers (?watch) at 1920x1080 per arena, measured in headless
// Chromium on the real GPU with vsync off. Prints fps, frame p50 / p90 / max, the game's CPU ms, draw calls,
// triangles, JS heap and a GPU memory estimate (textures + render targets, by walking the scene), then where the
// frame goes (src/view/prof.ts): ms per frame for input, sim, views (car sync + cameras), fx, sound, arena, each
// view's draw submission (view0..3), post (bloom + grade), hud, and `idle` = the rest of the frame interval (GC, the
// browser, waiting for the GPU process); `gpuMs` = the frame's GL work timed on the GPU
// (EXT_disjoint_timer_query_webgl2; -1 when the browser has none); and, from a second short pass with the GL context's
// functions wrapped, per-frame counts: draws, useProgram, uniform uploads, texture binds, VAO binds, buffer uploads
// (count / KB), texture uploads, other state calls; plus the number of linked programs.
// Usage: node --experimental-transform-types tools/perf.ts [arena|all] [--url=http://127.0.0.1:5231/]
//   [--dsf=2 (a 4K screen at 200%)] [--query=aa=off&over=1] [--rules=chaos] [--scale=1|0.75|0.5] [--throttle=4] [--secs=10] [--vsync] [--sw] [--players=4]
//   [--profile] [--trace] [--tag=name] [--md] [--eval="js run in the page before measuring (rb = the Game)"]
// --scale is the render scale (the LOW / MEDIUM presets: 0.5 / 0.75), --quality=mobile another preset, --throttle Chromium's CPU slowdown.
// --profile samples the main thread during the measurement (V8 CPU profile, 100 us): saves
//   runs/perf/<tag>-<arena>.cpuprofile (open in Chrome DevTools > Performance, or speedscope) and prints the top
//   functions by self time; the frame times of such a run are a little slower: don't compare them with plain runs.
// --trace saves a Chrome trace (runs/perf/<tag>-<arena>.trace.json: main thread, GPU process, V8 GC).
// --tag=name writes the rows to runs/perf/<name>.json; --md prints them as a markdown table.
import { mkdirSync, writeFileSync } from "node:fs";
import { launchBrowser } from "./lib/capture.ts";
import { BATTLE_ARENAS as ARENAS } from "../src/sim/arenas/battle.ts";

const argv = process.argv.slice(2);
const opt = (k: string, d: string) => argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const which = argv.find((a) => !a.startsWith("--")) ?? "all";
const arenas = which === "all" ? Object.keys(ARENAS).filter((a) => a !== "test") : [which];
const url = opt("url", "http://127.0.0.1:5231/");
const rules = opt("rules", "");
const scale = Number(opt("scale", "1"));
const quality = opt("quality", "") || (scale <= 0.5 ? "low" : scale < 1 ? "medium" : "high");
const throttle = Number(opt("throttle", "1"));
const secs = Number(opt("secs", "10"));
const sw = argv.includes("--sw");
const profile = argv.includes("--profile");
const trace = argv.includes("--trace");
const tag = opt("tag", "perf");
const players = opt("players", "4");
mkdirSync("runs/perf", { recursive: true });
const args = sw
  ? ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"]
  : ["--use-angle=vulkan", "--enable-features=Vulkan", "--ignore-gpu-blocklist"];
if (!argv.includes("--vsync")) args.push("--disable-gpu-vsync", "--disable-frame-rate-limit");

type Row = Record<string, number | string | Record<string, number>>;

async function measure(arena: string): Promise<Row> {
  const browser = await launchBrowser({ executablePath: "/usr/bin/chromium", headless: true, args });
  try {
    const page = await browser.newPage({
      viewport: { width: 1920, height: 1080 },
      deviceScaleFactor: Number(opt("dsf", "1")),
    });
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(String(e)));
    // (the designed hour, unless the query says another)
    const more = opt("query", "")
      .replace(/^(?!.*\bhour=)/, "hour=own&")
      .replace(/&$/, "");
    const q = `?${more ? more + "&" : ""}top=${opt("top", "0")}&cartex=${opt("cartex", "4096")}&players=${players}&watch&perf&arena=${arena}&quality=${quality}${rules ? `&rules=${rules}` : ""}`;
    await page.goto(url + q);
    await page.waitForFunction(() => (window as unknown as { rb?: { world?: unknown } }).rb?.world, null, {
      timeout: 60000,
    });
    await page.evaluate(() => (window as unknown as { rb: { arenaLoaded: Promise<void> } }).rb.arenaLoaded);
    await page.evaluate((s) => {
      (window as unknown as { rb: { renderer: { scale: number } } }).rb.renderer.scale = s;
    }, scale);
    const js = opt("eval", "");
    if (js) await page.evaluate(js);
    const cdp = await page.context().newCDPSession(page);
    if (throttle > 1) {
      await cdp.send("Emulation.setCPUThrottlingRate", { rate: throttle });
    }
    await page.evaluate(() => new Promise((res) => setTimeout(res, 3000)));
    if (profile) {
      await cdp.send("Profiler.enable");
      await cdp.send("Profiler.setSamplingInterval", { interval: 100 });
      await cdp.send("Profiler.start");
    }
    if (trace)
      await browser.startTracing(page, {
        path: `runs/perf/${tag}-${arena}.trace.json`,
        categories: ["toplevel", "v8", "v8.gc", "gpu", "blink", "cc", "viz", "disabled-by-default-v8.gc"],
      });
    const r = await page.evaluate(async (secs) => {
      type Tex = {
        isTexture: true;
        isCompressedTexture?: boolean;
        mipmaps?: { data: ArrayBufferView }[];
        image?: { width?: number; height?: number; data?: ArrayBufferView };
        generateMipmaps: boolean;
        type: number;
        uuid: string;
      };
      type Rb = {
        renderer: {
          gl: { info: { render: { calls: number; triangles: number }; memory: { textures: number } } };
          scene: { traverse(f: (o: Record<string, unknown>) => void): void };
          width: number;
          height: number;
        };
        cpuMs: number;
        prof: { take(): { frames: number; sections: Record<string, number>; gpu: number } };
        stats: { snapshot: { calls: number; triangles: number } | null };
        world: { time: number };
      };
      const rb = (window as unknown as { rb: Rb }).rb;
      rb.prof.take();
      const times: number[] = [];
      let calls = 0,
        tris = 0,
        cpu = 0,
        n = 0,
        last = performance.now();
      const t0 = last;
      await new Promise<void>((done) => {
        const f = (now: number) => {
          times.push(now - last);
          last = now;
          cpu += rb.cpuMs;
          n++;
          if (now - t0 < secs * 1000) requestAnimationFrame(f);
          else done();
        };
        requestAnimationFrame(f);
      });
      const pr = rb.prof.take();
      const mean = (last - t0) / Math.max(1, n - 1);
      const sections: Record<string, number> = {};
      let used = 0;
      for (const k in pr.sections) {
        sections[k] = +pr.sections[k].toFixed(3);
        used += pr.sections[k];
      }
      sections.idle = +Math.max(0, mean - used).toFixed(3);
      const submitMs = ["view0", "view1", "view2", "view3"].reduce((s, k) => s + (pr.sections[k] ?? 0), 0);
      calls = rb.stats.snapshot?.calls ?? 0;
      tris = rb.stats.snapshot?.triangles ?? 0;
      times.sort((a, b) => a - b);
      const pct = (p: number) => times[Math.min(times.length - 1, Math.floor(times.length * p))];
      // GPU memory estimate: every texture the scene's materials reach (uniforms included)
      const seen = new Map<string, number>();
      const top: string[] = [];
      const texBytes = (t: Tex) => {
        if (t.isCompressedTexture && t.mipmaps) return t.mipmaps.reduce((s, m) => s + (m.data?.byteLength ?? 0), 0);
        const w = t.image?.width ?? 0,
          h = t.image?.height ?? 0;
        const bpp = t.type === 1016 ? 8 : t.type === 1015 ? 16 : 4;
        return w * h * bpp * (t.generateMipmaps ? 4 / 3 : 1);
      };
      const visit = (v: unknown) => {
        if (v && typeof v === "object" && (v as Tex).isTexture && !seen.has((v as Tex).uuid)) {
          seen.set((v as Tex).uuid, texBytes(v as Tex));
          const t = v as Tex;
          top.push(
            `${Math.round(texBytes(t) / 1e5) / 10}MB ${t.image?.width}x${t.image?.height} ${t.isCompressedTexture ? "c" : ""}`,
          );
        }
      };
      rb.renderer.scene.traverse((o) => {
        const mats = ([] as unknown[]).concat(o.material ?? []);
        for (const m of mats as Record<string, unknown>[]) {
          for (const k in m) visit(m[k]);
          const u = m.uniforms as Record<string, { value: unknown }> | undefined;
          if (u) for (const k in u) visit(u[k]?.value);
        }
      });
      const texMB = [...seen.values()].reduce((a, b) => a + b, 0) / 1e6;
      // render targets: the HDR scene target (half float RGBA + depth) and two bloom targets at reduced size
      const rtMB = (rb.renderer.width * rb.renderer.height * (8 + 4) * 1.4) / 1e6;
      const mem = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory;
      return {
        fps: Math.round((times.length / secs) * 10) / 10,
        p50: +pct(0.5).toFixed(1),
        p90: +pct(0.9).toFixed(1),
        max: +times[times.length - 1].toFixed(1),
        cpuMs: +(cpu / n).toFixed(2),
        submitMs: +submitMs.toFixed(3),
        gpuMs: +pr.gpu.toFixed(3),
        calls: Math.round(calls),
        ktris: Math.round(tris / 1000),
        heapMB: mem ? Math.round(mem.usedJSHeapSize / 1e6) : -1,
        gpuTexMB: Math.round(texMB),
        gpuRtMB: Math.round(rtMB),
        size: `${rb.renderer.width}x${rb.renderer.height}`,
        textures: rb.renderer.gl.info.memory.textures,
        simT: Math.round(rb.world.time),
        top: top
          .sort((a, b) => parseFloat(b) - parseFloat(a))
          .slice(0, Number(new URLSearchParams(location.search).get("top") ?? 0))
          .join(", "),
        sections,
      };
    }, secs);
    if (trace) await browser.stopTracing();
    if (profile) {
      const { profile: p } = (await cdp.send("Profiler.stop")) as { profile: CpuProfile };
      writeFileSync(`runs/perf/${tag}-${arena}.cpuprofile`, JSON.stringify(p));
      console.log(topSelf(p, Number(opt("topfn", "40"))));
    }
    const gl = await page.evaluate(glCounters, 120);
    return { arena, ...r, gl, errors: errors.length };
  } finally {
    await browser.close();
  }
}

interface CpuProfile {
  nodes: { id: number; callFrame: { functionName: string; url: string; lineNumber: number }; children?: number[] }[];
  samples: number[];
  timeDeltas: number[];
}

/** The profile's heaviest functions by self time (ms per second of profile, and % of the samples). */
function topSelf(p: CpuProfile, n: number): string {
  const self = new Map<number, number>();
  let total = 0;
  p.samples.forEach((id, i) => {
    self.set(id, (self.get(id) ?? 0) + p.timeDeltas[i]);
    total += p.timeDeltas[i];
  });
  const by = new Map<string, number>();
  for (const nd of p.nodes) {
    const f = nd.callFrame;
    const key = `${f.functionName || "(anonymous)"} ${f.url.split("/").pop()?.split("?")[0] ?? ""}:${f.lineNumber + 1}`;
    by.set(key, (by.get(key) ?? 0) + (self.get(nd.id) ?? 0));
  }
  return [...by.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, n)
    .map(([k, v]) => `${((100 * v) / total).toFixed(1).padStart(5)}%  ${k}`)
    .join("\n");
}

/** In the page: wraps the GL context's functions for `frames` frames and returns the calls per frame by kind. */
async function glCounters(frames: number): Promise<Record<string, number>> {
  const rb = (
    window as unknown as {
      rb: { renderer: { gl: { getContext(): WebGL2RenderingContext; info: { programs: unknown[] | null } } } };
    }
  ).rb;
  const gl = rb.renderer.gl.getContext() as unknown as Record<string, unknown>;
  const c: Record<string, number> = {
    draws: 0,
    instanced: 0,
    useProgram: 0,
    uniforms: 0,
    texBinds: 0,
    vaoBinds: 0,
    bufUploads: 0,
    bufKB: 0,
    texUploads: 0,
    fboBinds: 0,
    state: 0,
    total: 0,
  };
  const kind = (k: string): string =>
    /^draw(Arrays|Elements)$/.test(k) || k === "drawRangeElements"
      ? "draws"
      : /^draw.*Instanced$/.test(k)
        ? "instanced"
        : k === "useProgram"
          ? "useProgram"
          : /^uniform/.test(k)
            ? "uniforms"
            : k === "bindTexture"
              ? "texBinds"
              : k === "bindVertexArray"
                ? "vaoBinds"
                : /^buffer(Sub)?Data$/.test(k)
                  ? "bufUploads"
                  : /^(compressed)?tex(Sub)?Image/.test(k) || k === "generateMipmap"
                    ? "texUploads"
                    : k === "bindFramebuffer"
                      ? "fboBinds"
                      : "state";
  // (the culling's own drawArrays / drawElements sit on the context object: wrapped, and put back)
  const own = new Map<string, unknown>();
  for (const k of Object.keys(gl)) if (typeof gl[k] === "function") own.set(k, gl[k]);
  const patched: string[] = [];
  for (let o = Object.getPrototypeOf(gl); o && o !== Object.prototype; o = Object.getPrototypeOf(o))
    for (const k of Object.getOwnPropertyNames(o)) {
      const d = Object.getOwnPropertyDescriptor(o, k);
      if (!d || typeof d.value !== "function" || k === "constructor") continue;
      const f = (own.get(k) ?? d.value) as (...a: unknown[]) => unknown;
      const kd = kind(k);
      const isBuf = kd === "bufUploads";
      gl[k] = function (this: unknown, ...a: unknown[]) {
        c[kd]++;
        c.total++;
        if (isBuf) {
          const data = a[k === "bufferData" ? 1 : 2] as ArrayBufferView | number | null;
          c.bufKB += (typeof data === "number" ? data : (data?.byteLength ?? 0)) / 1024;
        }
        return f.apply(gl, a);
      };
      patched.push(k);
    }
  await new Promise<void>((done) => {
    let n = 0;
    const f = () => {
      if (++n > frames) done();
      else requestAnimationFrame(f);
    };
    requestAnimationFrame(f);
  });
  for (const k of patched) {
    delete gl[k];
    if (own.has(k)) gl[k] = own.get(k);
  }
  for (const k in c) c[k] = +(c[k] / frames).toFixed(k === "bufKB" ? 1 : 0);
  c.programs = rb.renderer.gl.info.programs?.length ?? 0;
  return c;
}

console.log(
  `${players} players 1920x1080, rules ${rules || "normal"}, scale ${scale}, cpu x${throttle}${sw ? ", swiftshader" : ""}`,
);
const rows: Row[] = [];
for (const a of arenas) {
  const r = await measure(a);
  rows.push(r);
  console.log(JSON.stringify(r));
}
if (argv.some((a) => a.startsWith("--tag="))) writeFileSync(`runs/perf/${tag}.json`, JSON.stringify(rows, null, 1));
if (argv.includes("--md")) {
  const cols = ["arena", "fps", "p50", "p90", "cpuMs", "submitMs", "gpuMs", "calls", "ktris", "gpuTexMB"];
  console.log(`| ${cols.join(" | ")} |\n|${cols.map(() => "---").join("|")}|`);
  for (const r of rows) console.log(`| ${cols.map((c) => r[c]).join(" | ")} |`);
}
const p90s = rows.map((r) => r.p90 as number);
console.log(`worst p90 ${Math.max(...p90s)} ms, min fps ${Math.min(...rows.map((r) => r.fps as number))}`);
