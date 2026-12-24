// First load: opens the game in headless Chromium with an empty cache and reports what the title screen costs:
// bytes on the wire by type, requests (and any URL fetched more than once), time until the title is up, long
// main-thread tasks during the load, JS heap, GPU memory as allocated at the WebGL context (tools/lib/loadprobe.ts)
// and the CPU-side texture copies; then the same page again from the browser's cache (a repeat visit), and with
// --battle a cold load straight into a battle per arena (time to the first frame with the arena's textures up).
// Usage: node --experimental-transform-types tools/firstload.ts [url] (default http://127.0.0.1:5231/)
//   [--attract=<arena>]            the title's arena (random otherwise: sizes differ by arena)
//   [--battle=<arena>|all]         also time a cold battle load (4 players, CPU drivers) per arena
//   [--quality=mobile|low|medium|high]   the preset for the battle loads (default high; phone profile: mobile)
//   [--profile=phone]              a mid phone: 844x390 at 3x, touch, 9 Mbit/s down / 60 ms, CPU x4
//   [--net=<mbit>] [--rtt=<ms>] [--throttle=<n>]   or pick the throttles by hand
//   [--only=battle] [--top=8] [--json=<file>] [--exclusive]   (--exclusive: wait for the whole machine, for the timings)
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, type Browser, type BrowserContext, type Page } from "playwright-core";
import { GPU_ARGS, launchBrowser } from "./lib/capture.ts";
import { PROBE } from "./lib/loadprobe.ts";
import { BATTLE_ARENAS } from "../src/sim/arenas/battle.ts";

const argv = process.argv.slice(2);
const opt = (k: string, d = "") => argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const url = argv.find((a) => !a.startsWith("--")) ?? "http://127.0.0.1:5231/";
const phone = opt("profile") === "phone";
const net = Number(opt("net", phone ? "9" : "0"));
const rtt = Number(opt("rtt", phone ? "60" : "0"));
const throttle = Number(opt("throttle", phone ? "4" : "1"));
const top = Number(opt("top", "8"));
const only = opt("only");
const quality = opt("quality", phone ? "mobile" : "high");
const battle = opt("battle");
const arenas = battle === "all" ? Object.keys(BATTLE_ARENAS).filter((a) => a !== "test") : battle ? [battle] : [];
const mb = (b: number) => (b / 1e6).toFixed(2);

interface Load {
  what: string;
  /** Seconds until the title was up / the first battle frame with the arena's textures. */
  ready: number;
  /** Seconds until the network went idle. */
  idle: number;
  requests: number;
  bytes: number;
  byType: Record<string, number>;
  twice: string[];
  files: [string, number][];
  longTasks: number;
  longMs: number;
  longest: number;
  heapMB: number;
  gpuTexMB: number;
  gpuRbMB: number;
  textures: number;
  cpuTexMB: number;
  gpuTop: string[];
  errors: string[];
}

type Probe = {
  long: { t: number; ms: number }[];
  gpu(top: number): { texMB: number; rbMB: number; textures: number; top: string[] };
  buffers(): number;
};

const VIEW = phone
  ? { viewport: { width: 844, height: 390 }, deviceScaleFactor: 3, hasTouch: true, isMobile: true }
  : { viewport: { width: 1920, height: 1080 } };

/** A fresh profile; `disk`: with a disk cache as a real browser has (an incognito context's memory cache drops big
 * files, so a repeat visit would look worse than it is). */
async function context(browser: Browser, disk = false): Promise<BrowserContext> {
  const ctx = disk
    ? await chromium.launchPersistentContext(mkdtempSync(join(tmpdir(), "rb-firstload-")), {
        executablePath: process.env.CHROMIUM ?? "/usr/bin/chromium",
        headless: true,
        args: [...GPU_ARGS, "--disk-cache-size=1073741824"],
        ...VIEW,
      })
    : await browser.newContext(VIEW);
  await ctx.addInitScript(PROBE);
  await ctx.addInitScript("navigator.getGamepads = () => []");
  return ctx;
}

async function load(page: Page, what: string, to: string, kind: "title" | "battle", reload = false): Promise<Load> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Network.enable");
  if (net > 0)
    await cdp.send("Network.emulateNetworkConditions", {
      offline: false,
      latency: rtt,
      downloadThroughput: (net * 1e6) / 8,
      uploadThroughput: (net * 1e6) / 8 / 4,
    });
  if (throttle > 1) await cdp.send("Emulation.setCPUThrottlingRate", { rate: throttle });
  const urls = new Map<string, string>();
  const bytes = new Map<string, number>();
  const count = new Map<string, number>();
  let requests = 0;
  cdp.on("Network.responseReceived", (e) => urls.set(e.requestId, e.response.url));
  cdp.on("Network.loadingFinished", (e) => {
    const u = urls.get(e.requestId) ?? "";
    if (!u.startsWith("http")) return;
    requests++;
    bytes.set(u, (bytes.get(u) ?? 0) + e.encodedDataLength);
    count.set(u, (count.get(u) ?? 0) + 1);
  });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  const t0 = Date.now();
  if (reload) await page.reload({ waitUntil: "commit", timeout: 300000 });
  else await page.goto(to, { waitUntil: "commit", timeout: 300000 });
  if (kind === "title")
    await page.waitForFunction(() => !document.querySelector("#boot") || document.querySelector("#boot.done"), null, {
      timeout: 300000,
    });
  else {
    await page.waitForFunction(() => (window as unknown as { rb?: { world?: unknown } }).rb?.world, null, {
      timeout: 300000,
    });
    await page.evaluate(async () => {
      await (window as unknown as { rb: { arenaLoaded: Promise<void> } }).rb.arenaLoaded;
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    });
  }
  const ready = (Date.now() - t0) / 1000;
  await page.waitForLoadState("networkidle");
  await page.evaluate(() => (window as unknown as { rb: { arenaLoaded: Promise<void> } }).rb.arenaLoaded);
  await page.waitForLoadState("networkidle");
  const idle = (Date.now() - t0) / 1000;
  // (the background streams start once the title is up: let them finish)
  await page.waitForTimeout(3000);
  await page.waitForLoadState("networkidle");
  if (throttle > 1) await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 });
  // (the heap after a collection: what the page holds, not what it has yet to sweep)
  await cdp.send("HeapProfiler.collectGarbage");
  const m = await page.evaluate((n) => {
    const P = (window as unknown as { __probe: Probe }).__probe;
    const mem = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory;
    return { long: P.long, gpu: P.gpu(n), buf: P.buffers(), heap: mem ? mem.usedJSHeapSize / 1e6 : -1 };
  }, top);
  const byType: Record<string, number> = {};
  for (const [u, b] of bytes) {
    const p = new URL(u).pathname;
    const ext = p.includes(".") ? p.split(".").pop()!.toLowerCase() : "html";
    byType[ext] = (byType[ext] ?? 0) + b;
  }
  await cdp.detach();
  return {
    what,
    ready,
    idle,
    requests,
    bytes: [...bytes.values()].reduce((a, b) => a + b, 0),
    byType,
    twice: [...count].filter(([, n]) => n > 1).map(([u, n]) => `${new URL(u).pathname} x${n}`),
    files: [...bytes].sort((a, b) => b[1] - a[1]).map(([u, b]) => [new URL(u).pathname, b]),
    longTasks: m.long.length,
    longMs: m.long.reduce((a, l) => a + l.ms, 0),
    longest: m.long.reduce((a, l) => Math.max(a, l.ms), 0),
    heapMB: Math.round(m.heap),
    gpuTexMB: m.gpu.texMB,
    gpuRbMB: m.gpu.rbMB,
    textures: m.gpu.textures,
    cpuTexMB: m.buf,
    gpuTop: m.gpu.top,
    errors,
  };
}

function print(l: Load): void {
  console.log(
    `${l.what}: ready ${l.ready.toFixed(1)} s (network idle ${l.idle.toFixed(1)} s), ${l.requests} requests, ${mb(l.bytes)} MB on the wire`,
  );
  console.log(
    "  " +
      Object.entries(l.byType)
        .sort((a, b) => b[1] - a[1])
        .filter(([, v]) => v > 5000)
        .map(([k, v]) => `${k} ${mb(v)}`)
        .join(", "),
  );
  console.log(
    `  long tasks ${l.longTasks} (${l.longMs} ms, longest ${l.longest}); JS heap ${l.heapMB} MB, texture copies in RAM ${l.cpuTexMB} MB; GPU textures ${l.gpuTexMB} MB in ${l.textures}, renderbuffers ${l.gpuRbMB} MB`,
  );
  if (l.twice.length) console.log(`  fetched more than once: ${l.twice.join(", ")}`);
  for (const [p, b] of l.files.slice(0, top)) console.log(`  ${mb(b).padStart(7)} MB  ${p}`);
  for (const g of l.gpuTop) console.log(`  GPU ${g}`);
  if (l.errors.length) console.log("  errors:", l.errors.slice(0, 5));
}

const browser = await launchBrowser({ exclusive: argv.includes("--exclusive") });
const out: Load[] = [];
try {
  console.log(
    `${url} ${phone ? "phone 844x390@3" : "1920x1080"}${net ? `, ${net} Mbit/s ${rtt} ms` : ""}${throttle > 1 ? `, cpu x${throttle}` : ""}`,
  );
  const q = new URLSearchParams();
  if (opt("attract")) q.set("attract", opt("attract"));
  const title = url + (q.size ? `?${q}` : "");
  if (only !== "battle") {
    const ctx = await context(browser, true);
    const page = ctx.pages()[0] ?? (await ctx.newPage());
    out.push(await load(page, `title${opt("attract") ? ` (${opt("attract")})` : ""}`, title, "title"));
    print(out.at(-1)!);
    out.push(await load(page, "title again (cached)", title, "title", true));
    print(out.at(-1)!);
    await ctx.close();
  }
  for (const arena of arenas) {
    const c = await context(browser);
    const p = await c.newPage();
    const to = `${url}?players=4&watch&arena=${arena}&quality=${quality}&lazycars${phone ? "&touch" : ""}`;
    out.push(await load(p, `battle ${arena} (${quality})`, to, "battle"));
    print(out.at(-1)!);
    await c.close();
  }
  if (opt("json")) writeFileSync(opt("json"), JSON.stringify(out, null, 1));
} finally {
  await browser.close();
}
