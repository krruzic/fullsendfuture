// What an arena leaves behind when another takes its place in the same page: part of `pnpm check --release`. Every preset goes
// from arena to arena with other cars and liveries each time, once drawn by our own path (src/view/own.ts) and once by three.js
// (`?draw=three`), and is weighed at each stop. Fails on any WebGL or page error, on a thing used after it was freed, and
// where our path holds on to more than three.js does (JS heap with its arrays, textures, buffers).
// Then the same through the menus (HIGH): photo mode, a match played to its end with the replay and the results, the next
// one; and a slow line (5 Mbit/s), where textures land in the middle of a battle.
//   node --experimental-transform-types tools/leakcheck.ts [--presets=ultra,high,...] [--arenas=a,b,a] [--angle=gl]
//     [--only=direct|menus|slow] [--url=<build>]
import type { Browser, Page } from "playwright-core";
import { captureUrl, launchBrowser } from "./lib/capture.ts";
import { PROBE } from "./lib/loadprobe.ts";
import { CAR_IDS } from "../src/sim/cars.ts";
import { LIVERIES } from "../src/view/liveries.ts";

const argv = process.argv.slice(2);
const opt = (k: string, d: string) => argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const presets = opt("presets", "ultra,high,medium,low,mobile").split(",");
// (there and back: what is kept shows when an arena comes round again)
const arenas = opt("arenas", "stadium,melee,station,dungeon,station,hirise,stadium").split(",");
const only = opt("only", "");
const built = opt("url", "");
/** MB our path may be over three.js: the same battle; through the menus the CPU cars are drawn by lot (28 MB of textures a body). */
const SAME = { heap: 25, tex: 30, buf: 8 },
  LOT = { heap: 60, tex: 130, buf: 30 };

/** Notes whatever is used after it was freed. */
const DEAD = `(() => {
  const P = WebGL2RenderingContext.prototype, dead = new WeakSet(), said = (window.__dead = new Set());
  for (const k of ["deleteBuffer", "deleteTexture", "deleteVertexArray", "deleteProgram"]) {
    const f = P[k]; P[k] = function (o) { if (o) dead.add(o); return f.call(this, o); };
  }
  for (const k of ["bindBuffer", "bindTexture", "bindVertexArray", "useProgram", "bindBufferBase", "bindBufferRange"]) {
    const f = P[k]; P[k] = function (...a) {
      for (const o of a) if (o && typeof o === "object" && dead.has(o)) said.add(k + " of a freed " + o.constructor.name + (new Error().stack || "").split("\\n").slice(2, 6).join(" ").replace(/https?:\\/\\/[^/]+/g, ""));
      return f.apply(this, a);
    };
  }
})();`;

interface Weight {
  arena: string;
  heap: number;
  tex: number;
  buf: number;
}
let bad = 0;
const fail = (s: string) => {
  bad++;
  console.log(`FAIL ${s}`);
};

async function open(browser: Browser, preset: string): Promise<{ page: Page; errors: Set<string> }> {
  const phone = preset === "mobile";
  const context = await browser.newContext({
    viewport: phone ? { width: 844, height: 390 } : { width: 1280, height: 720 },
    ...(phone ? { hasTouch: true, isMobile: true } : {}),
  });
  const page = await context.newPage();
  const errors = new Set<string>();
  const say = (t: string) => errors.add(t.replace(/0x\w+/g, "").replace(/\s+/g, " ").slice(0, 260));
  page.on("pageerror", (e) => say(String(e)));
  page.on("console", (m) => {
    if (m.type() === "error" || /INVALID_|CONTEXT_LOST|too many errors/.test(m.text())) say(m.text());
  });
  await page.addInitScript(PROBE);
  await page.addInitScript(DEAD);
  return { page, errors };
}

async function weigh(page: Page, arena: string): Promise<Weight> {
  const cdp = await page.context().newCDPSession(page);
  for (let i = 0; i < 3; i++) await cdp.send("HeapProfiler.collectGarbage");
  const h = (await cdp.send("Runtime.getHeapUsage")) as { usedSize: number; backingStorageSize?: number };
  await cdp.detach();
  const g = await page.evaluate<{ texMB: number; bufMB: number }>("__probe.gpu()");
  return { arena, heap: (h.usedSize + (h.backingStorageSize ?? 0)) / 1e6, tex: g.texMB, buf: g.bufMB };
}

/** What went wrong since the last stop. */
async function wrong(page: Page, errors: Set<string>, where: string): Promise<void> {
  const dead = await page.evaluate<string[]>("(() => { const d = [...__dead]; __dead.clear(); return d; })()");
  for (const e of [...errors, ...dead].slice(0, 6)) fail(`${where}: ${e}`);
  errors.clear();
}

function compare(what: string, own: Weight[], three: Weight[], most: typeof SAME): void {
  own.forEach((o, i) => {
    const t = three[i];
    const over = (["heap", "tex", "buf"] as const).filter((k) => o[k] > t[k] + most[k]);
    const line = `${what} ${i + 1} ${o.arena.padEnd(8)} heap ${o.heap.toFixed(0)} (three.js ${t.heap.toFixed(0)}), textures ${o.tex.toFixed(0)} (${t.tex.toFixed(0)}), buffers ${o.buf.toFixed(0)} (${t.buf.toFixed(0)}) MB`;
    if (over.length) fail(`${line}: more ${over.join(", ")} than three.js`);
    else console.log(`ok   ${line}`);
  });
}

/** Four of a list from the i-th on. */
const four = (l: readonly string[], i: number) => [0, 1, 2, 3].map((k) => l[(i * 3 + k) % l.length]).join(",");
/** (a skin of a car's own, too: its sheet comes later than the car) */
const COATS = [...LIVERIES, "special"];
async function direct(browser: Browser, base: string, preset: string, draw: string): Promise<Weight[]> {
  const { page, errors } = await open(browser, preset);
  const out: Weight[] = [];
  const q = `players=2&field=4&watch&seed=7&quality=${preset}${preset === "mobile" ? "&envlite&fxlite" : ""}${draw}`;
  await page.goto(`${base}/${built ? "play" : ""}?arena=${arenas[0]}&${q}`, { timeout: 120000 });
  await page.waitForFunction("window.rb?.world", null, { timeout: 180000 });
  await page.evaluate("window.rb.arenaLoaded");
  for (const [i, arena] of arenas.entries()) {
    const set = JSON.stringify([
      ["arena", arena],
      ["seed", String(7 + i)],
      ["cars", four(CAR_IDS, i)],
      ["livery", four(COATS, i)],
    ]);
    if (i)
      await page.evaluate(`(async () => {
        const rb = window.rb, p = new URLSearchParams(rb.params);
        for (const [k, v] of ${set}) p.set(k, v);
        rb.mode = "idle"; await rb.prepare(p); rb.configure(p); rb.mode = "match"; await rb.arenaLoaded; await rb.tryOut?.(); })()`);
    await page.waitForTimeout(1500);
    out.push(await weigh(page, arena));
    await wrong(page, errors, `${preset}${draw} ${i + 1} ${arena}`);
  }
  await page.context().close();
  return out;
}

async function boot(page: Page, base: string, draw: string): Promise<void> {
  await page.goto(`${base}/${built ? "play" : ""}?attract=stadium&scenes${draw}`, { timeout: 120000 });
  await page.waitForFunction("window.fe && !document.getElementById('boot')", null, { timeout: 120000 });
  await page.waitForTimeout(1200);
}
const go = (page: Page, arena: string, kills: number, ms = 90000) =>
  page
    .evaluate(
      `(() => { fe.save.settings.quality = "high"; fe.applySettings?.(); Object.assign(fe.save.rules, { arena: "${arena}", bots: 2, kills: ${kills} }); fe.go("loading", fe.save.players.slice(0, 2)); })()`,
    )
    .then(() => page.waitForFunction("fe.current === 'match' && rb.world.time > 1.5", null, { timeout: ms }));

async function menus(browser: Browser, base: string, draw: string): Promise<Weight[]> {
  const { page, errors } = await open(browser, "high");
  const out: Weight[] = [];
  await boot(page, base, draw);
  for (const [i, arena] of ["melee", "station", "dungeon", "station", "melee"].entries()) {
    await page.evaluate("fe.go('setup')");
    await page.waitForTimeout(700);
    // (the stage of the car select has a renderer of its own, and the same cars)
    await page.evaluate("fe.go('cars')");
    await page.waitForTimeout(900);
    for (let k = 0; k <= i; k++) await page.keyboard.press("ArrowRight");
    await go(page, arena, 1);
    if (i % 2 === 0) {
      await page.evaluate("fe.openPause(0)");
      await page.waitForFunction("fe.overlay === 'pause'", null, { timeout: 10000 });
      await page.waitForTimeout(300);
      await page.locator(".pz-r", { hasText: "Photo mode" }).click();
      await page.waitForFunction("!!fe.screens.pause.photo", null, { timeout: 30000 });
      await page.evaluate("fe.screens.pause.photo.mode.step(6)");
      await page.waitForTimeout(700);
      await page.keyboard.press("Escape");
      await page.waitForFunction("!rb.photo", null, { timeout: 10000 });
      await page.evaluate("fe.closePause?.()");
      for (let k = 0; k < 6 && (await page.evaluate("!!fe.overlay")); k++) {
        await page.keyboard.press("Escape");
        await page.waitForTimeout(300);
      }
    }
    await page.evaluate(`(() => { const w = rb.world, hit = () => { if (w.over || rb.world !== w) return; const c = w.cars[1];
      if (c.alive) { c.shieldUntil = 0; c.safeUntil = 0; w.damage(c, 1e5, 0, "rocket", c.body.pos); } setTimeout(hit, 100); }; hit(); })()`);
    // (the blow, the replay of it, the winner)
    await page.waitForFunction("fe.current === 'results'", null, { timeout: 60000 });
    await page.waitForTimeout(1500);
    out.push(await weigh(page, arena));
    await wrong(page, errors, `menus${draw} ${i + 1} ${arena}`);
  }
  await page.context().close();
  return out;
}

async function slow(browser: Browser, base: string): Promise<void> {
  const { page, errors } = await open(browser, "high");
  await boot(page, base, "");
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Network.enable");
  await cdp.send("Network.setCacheDisabled", { cacheDisabled: true });
  await cdp.send("Network.emulateNetworkConditions", {
    offline: false,
    latency: 60,
    downloadThroughput: 625000,
    uploadThroughput: 300000,
  });
  for (const arena of ["melee", "station", "hirise"]) {
    await go(page, arena, 50, 300000);
    await page.waitForTimeout(25000);
    const n = bad;
    // (the game says itself what it goes on without: that is as it should be here)
    for (const e of errors) if (/going on without/.test(e)) errors.delete(e);
    await wrong(page, errors, `slow line ${arena}`);
    if (n === bad) console.log(`ok   slow line ${arena}`);
  }
  await page.context().close();
}

const base = (built || (await captureUrl())).replace(/\/$/, "");
const browser = await launchBrowser({
  args: [`--use-angle=${opt("angle", "gl")}`, "--ignore-gpu-blocklist", "--mute-audio"],
});
try {
  if (!only || only === "direct")
    for (const p of presets)
      compare(p, await direct(browser, base, p, ""), await direct(browser, base, p, "&draw=three"), SAME);
  if (!only || only === "menus")
    compare("menus", await menus(browser, base, ""), await menus(browser, base, "&draw=three"), LOT);
  if (!only || only === "slow") await slow(browser, base);
} catch (e) {
  fail(String((e as Error).stack ?? e).slice(0, 600));
} finally {
  await browser.close();
}
console.log(bad ? `LEAKS OR ERRORS (${bad})` : "nothing left behind");
process.exit(bad ? 1 : 0);
