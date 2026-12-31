// Mobile play, checked in Chromium's device emulation (touch events, mobile viewport, device pixel ratio; the dev
// server on :5230): for a landscape iPhone 14 (844 x 390 @3, notch + home bar insets), Pixel 7 (915 x 412 @2.625)
// and iPhone SE (667 x 375 @2):
//  - `flow` (default): the whole front end by touch only: tap the title, BATTLE, a stage, the match card (a value,
//    the rulebook and back), the car select (next car, a part, a new tag typed on the on-screen keyboard, LOCK IN),
//    then the battle: driving on the default STICK layout (gas, brake and steering on the stick, FIRE, the one button
//    that is SLIDE or WINGS, the first battle's hints), then on CLASSIC (stick + GAS, a thumb sliding from GAS onto
//    FIRE keeps the gas down, BRAKE, WINGS, look back, drop), the pause screen (every row on screen; RESUME, OPTIONS and HOW TO PLAY and their BACK,
//    RESTART MATCH / QUIT / CHANGE ARENA / CHANGE CARS, each asked twice), the options' TOUCH section, ONLINE's
//    letter pad.
//    Every menu screen gets the layout check (tools/uilayout.ts) and a tap-target report; the battle HUD's panels
//    are checked against the stick zone and every button (plate, gauge, score tile, scorebug must be clear).
//  - `online`: a desktop host (keyboard) opens a room, the phone joins by tapping the code and drives by touch
//    against it; both machines must agree on the world hash.
//  - `perf`: a one-view battle against three CPU cars on the phone viewport with the MOBILE preset, CPU throttled
//    (--throttle=4), frames timed; --sw renders on SwiftShader (no GPU: the worst case).
// Screenshots in runs/mobile/<device>/. Exit code 1 on any failure.
// Usage: node --experimental-transform-types tools/mobile.ts [flow|online|perf|all] [--device=iphone14|pixel7|se]
//        [--base=http://localhost:5230] [--throttle=4] [--sw] [--arena=melee] [--stress=2] [--secs=10]
import { type Browser, type BrowserContext, type CDPSession, type Page } from "playwright-core";
import { captureUrl, launchBrowser } from "./lib/capture.ts";
import { PROBE } from "./lib/loadprobe.ts";
import { execFileSync } from "node:child_process";
import { mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { LAYOUT_CHECK, TAP_CHECK, TAP_SPY, type LayoutIssue, type TapIssue } from "./uilayout.ts";

/** The capture server of this working tree (tools/lib/capture.ts), not the playtest server. */
const RB = await captureUrl();

const argv = process.argv.slice(2);
const opt = (k: string, d: string) => argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const what = argv.find((a) => !a.startsWith("--")) ?? "flow";
const BASE = opt("base", RB).replace(/\/+$/, "");
const SW = argv.includes("--sw");

interface Device {
  name: string;
  w: number;
  h: number;
  dpr: number;
  /** Safe-area insets l,t,r,b (CSS px), given to the page as ?safe=. */
  safe: [number, number, number, number];
  ua: string;
}
const IOS =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1";
const ANDROID =
  "Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36";
const DEVICES: Device[] = [
  { name: "iphone14", w: 844, h: 390, dpr: 3, safe: [47, 0, 47, 21], ua: IOS },
  { name: "pixel7", w: 915, h: 412, dpr: 2.625, safe: [0, 0, 0, 0], ua: ANDROID },
  { name: "se", w: 667, h: 375, dpr: 2, safe: [0, 0, 0, 0], ua: IOS },
  { name: "small", w: 568, h: 320, dpr: 2, safe: [0, 0, 0, 0], ua: IOS },
];
const pick = opt("device", "");
const devices = pick ? DEVICES.filter((d) => pick.split(",").includes(d.name)) : DEVICES;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const log = (...a: unknown[]) => console.log(`[${new Date().toISOString().slice(11, 19)}]`, ...a);
const failures: string[] = [];
const check = (ok: boolean, msg: string) => {
  if (!ok) failures.push(msg);
  log(ok ? "ok  " : "FAIL", msg);
};

/* eslint-disable @typescript-eslint/no-explicit-any */
const ev = <T>(p: Page, code: string) => p.evaluate(code) as Promise<T>;

/** Fingers on the glass through CDP (page.touchscreen only taps): each call sends every finger still down. */
class Fingers {
  private pts = new Map<number, { x: number; y: number }>();
  constructor(private cdp: CDPSession) {}
  private send(type: string) {
    return this.cdp.send("Input.dispatchTouchEvent", {
      type: type as "touchStart",
      touchPoints: [...this.pts].map(([id, p]) => ({ x: Math.round(p.x), y: Math.round(p.y), id })),
    });
  }
  async down(id: number, x: number, y: number) {
    this.pts.set(id, { x, y });
    await this.send("touchStart");
  }
  async move(id: number, x: number, y: number, steps = 4) {
    const a = this.pts.get(id)!;
    const from = { ...a };
    for (let k = 1; k <= steps; k++) {
      this.pts.set(id, { x: from.x + ((x - from.x) * k) / steps, y: from.y + ((y - from.y) * k) / steps });
      await this.send("touchMove");
      await sleep(16);
    }
  }
  async up(id: number) {
    this.pts.delete(id);
    await this.send(this.pts.size ? "touchMove" : "touchEnd");
    if (this.pts.size) {
      // (CDP has no per-finger end: end them all and put the others back)
      const rest = [...this.pts];
      this.pts.clear();
      await this.send("touchEnd");
      for (const [i, p] of rest) this.pts.set(i, p);
      await this.send("touchStart");
    }
  }
  async upAll() {
    this.pts.clear();
    await this.send("touchEnd");
  }
}

async function launch(): Promise<Browser> {
  return launchBrowser({
    executablePath: process.env.CHROMIUM ?? "/usr/bin/chromium",
    headless: true,
    args: [
      ...(SW
        ? ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"]
        : ["--use-angle=vulkan", "--enable-features=Vulkan", "--ignore-gpu-blocklist"]),
      "--mute-audio",
      "--autoplay-policy=no-user-gesture-required",
      "--disable-background-timer-throttling",
      "--disable-renderer-backgrounding",
      "--disable-backgrounding-occluded-windows",
      ...(argv.includes("--novsync") ? ["--disable-gpu-vsync", "--disable-frame-rate-limit"] : []),
    ],
  });
}

/** Other agents edit files while this runs: no HMR reloads mid-run. */
async function noHmr(page: Page): Promise<void> {
  await page.route("**/@vite/client", async (route) => {
    const res = await route.fetch();
    const body = (await res.text()).replace(
      /new WebSocket\(/g,
      "new (class { constructor() {} addEventListener() {} removeEventListener() {} send() {} close() {} })(",
    );
    await route.fulfill({ response: res, body });
  });
}

async function phone(
  browser: Browser,
  d: Device,
  save?: object,
): Promise<{ ctx: BrowserContext; page: Page; errors: string[] }> {
  const ctx = await browser.newContext({
    viewport: { width: d.w, height: d.h },
    deviceScaleFactor: d.dpr,
    isMobile: true,
    hasTouch: true,
    userAgent: d.ua,
  });
  if (save)
    await ctx.addInitScript((s) => {
      if (!localStorage.getItem("rushbattle.save.v1")) localStorage.setItem("rushbattle.save.v1", JSON.stringify(s));
    }, save);
  await ctx.addInitScript(TAP_SPY);
  // (GPU memory as allocated at the WebGL context: tools/lib/loadprobe.ts)
  await ctx.addInitScript(PROBE);
  // (a real pad plugged into this machine, in someone's hands, must not drive the test pages)
  await ctx.addInitScript("navigator.getGamepads = () => []");
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(`pageerror: ${e}`));
  page.on("console", (m) => {
    const t = m.text();
    if (m.type() === "error" && !/favicon|AudioContext|autoplay|manifest/i.test(t)) errors.push(`console: ${t}`);
  });
  await noHmr(page);
  return { ctx, page, errors };
}

const safeQ = (d: Device) => (d.safe.some(Boolean) ? `&safe=${d.safe.join(",")}` : "");
/** Waits for a screen, then for its transition to settle (the wipe: 0.42 s). */
const screenIs = async (p: Page, name: string, ms = 30000) => {
  await p
    .waitForFunction((n) => (window as any).fe?.current === n, name, { timeout: ms })
    .catch(async () => {
      throw new Error(`never reached "${name}" (on "${await p.evaluate(() => (window as any).fe?.current)}")`);
    });
  await sleep(550);
};

/** Centre of the first visible element matching a selector (optionally with this text), CSS px. */
async function centre(p: Page, sel: string, text?: string, frac: [number, number] = [0.5, 0.5]) {
  const r = await p.evaluate(
    ([s, t, f]) => {
      for (const e of document.querySelectorAll(s as string)) {
        const b0 = e.getBoundingClientRect();
        if (b0.width < 1 || b0.height < 1) continue;
        if (t && !(e.textContent ?? "").toUpperCase().includes((t as string).toUpperCase())) continue;
        // (a finger would scroll it into view first)
        e.scrollIntoView({ block: "nearest", inline: "nearest" });
        const b = e.getBoundingClientRect();
        const fr = f as [number, number];
        return { x: b.left + b.width * fr[0], y: b.top + b.height * fr[1], w: b.width, h: b.height };
      }
      return null;
    },
    [sel, text ?? "", frac] as const,
  );
  if (!r) {
    await p.screenshot({ path: "runs/mobile/ui/fail.png" }).catch(() => undefined);
    throw new Error(
      `nothing to tap: ${sel}${text ? ` "${text}"` : ""} (on "${await p.evaluate(() => (window as any).fe?.current)}")`,
    );
  }
  return r;
}

const targets: Record<string, { what: string; w: number; h: number }[]> = {};
let dev = "";
/** Taps an element like a finger does (and notes how big the target was). */
async function tap(p: Page, sel: string, text?: string, frac: [number, number] = [0.5, 0.5]) {
  const c = await centre(p, sel, text, frac);
  (targets[dev] ??= []).push({ what: `${sel}${text ? ` "${text}"` : ""}`, w: Math.round(c.w), h: Math.round(c.h) });
  await p.touchscreen.tap(c.x, c.y);
  await sleep(220);
}

/** The pause screen's rows as a finger finds them: label, centre, and whether the whole row is on screen, on top
 * at its centre and its label unclipped. */
const pauseRows = (p: Page) =>
  p.evaluate(() =>
    [...document.querySelectorAll(".pause.on .pz-r")].map((e) => {
      const b = e.getBoundingClientRect();
      const l = e.querySelector(".pz-l") as HTMLElement;
      const x = b.left + b.width / 2,
        y = b.top + b.height / 2;
      const top = document.elementFromPoint(x, y);
      return {
        label: (l.textContent ?? "").toUpperCase(),
        x,
        y,
        w: b.width,
        h: b.height,
        seen: b.top >= -0.5 && b.bottom <= innerHeight + 0.5 && !!top && e.contains(top),
        under: top && !e.contains(top) ? `${top.tagName}#${top.id}.${top.className}` : "",
        fits: l.scrollWidth <= l.clientWidth,
      };
    }),
  );

/** Taps a pause row by its label, where it is: nothing is scrolled for it (a row out of sight fails). */
async function tapRow(p: Page, label: string) {
  const r = (await pauseRows(p)).find((x) => x.label === label.toUpperCase());
  if (!r) throw new Error(`no pause row "${label}"`);
  if (!r.seen) throw new Error(`pause row "${label}" is not on screen (${Math.round(r.x)}, ${Math.round(r.y)})`);
  (targets[dev] ??= []).push({ what: `.pause .pz-r "${label}"`, w: Math.round(r.w), h: Math.round(r.h) });
  await p.touchscreen.tap(r.x, r.y);
  await sleep(300);
}

/** OPTIONS and HOW TO PLAY from the pause screen's main panel: each opens by a tap, its BACK row is on screen and
 * goes back, still paused. */
async function pausePanels(p: Page, tag: string) {
  const panel = () => ev<string>(p, "fe.screens.pause.el.dataset.panel");
  for (const [row, id] of [
    ["Options", "options"],
    ["How to play", "howto"],
  ]) {
    await tapRow(p, row);
    check((await panel()) === id, `${tag}: ${row.toUpperCase()} opens by a tap`);
    await p.screenshot({ path: `runs/mobile/ui/pause-${id}-${tag}.png` });
    await tapRow(p, "Back");
    check(
      (await panel()) === "main" && (await ev<string | null>(p, "fe.overlay")) === "pause",
      `${tag}: ... and its BACK row goes back (still paused)`,
    );
  }
}

/** Taps the element whose text is exactly this. */
async function tapExact(p: Page, sel: string, text: string) {
  const k = await p.evaluate(
    ([s, c]) => {
      for (const e of document.querySelectorAll(s)) {
        if ((e.textContent ?? "").trim() !== c) continue;
        const b = e.getBoundingClientRect();
        if (b.width > 1) return { x: b.left + b.width / 2, y: b.top + b.height / 2, w: b.width, h: b.height };
      }
      return null;
    },
    [sel, text] as const,
  );
  if (!k) throw new Error(`nothing to tap: ${sel} = "${text}"`);
  (targets[dev] ??= []).push({ what: `${sel} = "${text}"`, w: Math.round(k.w), h: Math.round(k.h) });
  await p.touchscreen.tap(k.x, k.y);
  await sleep(200);
}

/** Whether an element is on screen: inside the viewport and not scrolled out of its container. */
const visible = (p: Page, sel: string) =>
  p.evaluate((s) => {
    const e = document.querySelector(s);
    if (!e) return false;
    const r = e.getBoundingClientRect();
    return (
      r.width > 1 &&
      r.height > 1 &&
      r.left >= -1 &&
      r.top >= -1 &&
      r.right <= innerWidth + 1 &&
      r.bottom <= innerHeight + 1
    );
  }, sel);

/** Brings an element (optionally the one with this text) into its scrolling container's view. */
async function scrollTo(p: Page, sel: string, text?: string) {
  await p.evaluate(
    ([s, t]) => {
      for (const e of document.querySelectorAll(s))
        if (!t || (e.textContent ?? "").toUpperCase().includes(t.toUpperCase()))
          return e.scrollIntoView({ block: "nearest", inline: "nearest" });
    },
    [sel, text ?? ""] as const,
  );
  await sleep(250);
}

/** The centre of zone z's swatch of this colour on the garage's PAINT tab. */
const swatchAt = (p: Page, z: number, hex: string) =>
  p.evaluate(
    ([zz, c]) => {
      const row = document.querySelectorAll(".pcars .pswatches")[zz as number];
      const probe = document.createElement("i");
      probe.style.background = c as string;
      for (const e of row.querySelectorAll<HTMLElement>(".psw"))
        if (e.style.background === probe.style.background) {
          e.scrollIntoView({ block: "nearest" });
          const b = e.getBoundingClientRect();
          return [b.left + b.width / 2, b.top + b.height / 2] as [number, number];
        }
      throw new Error("no such swatch");
    },
    [z, hex] as const,
  );

const layout: Record<string, Record<string, LayoutIssue[]>> = {};
const taps: Record<string, Record<string, TapIssue[]>> = {};
async function shot(p: Page, d: Device, name: string, wait = 700, menus = true) {
  await sleep(wait);
  const dir = `runs/mobile/ui/${d.name}`;
  mkdirSync(dir, { recursive: true });
  await p.screenshot({ path: `${dir}/${name}.png` });
  if (!menus) return;
  const issues = (await p.evaluate(LAYOUT_CHECK)) as LayoutIssue[];
  if (issues.length) (layout[d.name] ??= {})[name] = issues;
  for (const i of issues) log(`  LAYOUT ${d.name} ${name} ${i.kind}: ${i.what}${i.other ? ` / ${i.other}` : ""}`);
  check(issues.length === 0, `${d.name} ${name}: layout clean`);
  const small = (await p.evaluate(TAP_CHECK)) as TapIssue[];
  if (small.length) (taps[d.name] ??= {})[name] = small;
  for (const i of small)
    log(`  TAP ${d.name} ${name} ${i.kind}: ${i.what} ${i.w}x${i.h}${i.other ? ` / ${i.other}` : ""}`);
  check(small.length === 0, `${d.name} ${name}: every tap target at least 44 x 44, none stacked`);
}

type Btn = { key: string; x: number; y: number; r: number };
const plan = (p: Page) =>
  ev<{ buttons: Btn[]; stick: { zone: { x: number; y: number; w: number; h: number }; radius: number } }>(
    p,
    "JSON.parse(JSON.stringify(rb.controls.touch.plan))",
  );

/** The HUD's panels this frame (CSS px) against the controls: the essentials must be clear of every thumb. */
async function hudCheck(p: Page, d: Device, tag: string) {
  await ev(p, "rb.hud.boxes = []");
  await sleep(120);
  const r = await ev<{ boxes: [string, number, number, number, number, number][]; k: number }>(
    p,
    "({ boxes: rb.hud.boxes, k: rb.hud.canvas.width / innerWidth })",
  );
  await ev(p, "rb.hud.boxes = null");
  const pl = await plan(p);
  const must = ["plate", "gauge", "score", "bug"];
  const seen = new Set<string>();
  let bad = 0;
  for (const [name, , x, y, w, h] of r.boxes) {
    if (name === "view") continue;
    seen.add(name);
    const b = { x: x / r.k, y: y / r.k, w: w / r.k, h: h / r.k };
    const hitsBtn = pl.buttons.find((c) => {
      const nx = Math.max(b.x, Math.min(c.x, b.x + b.w)),
        ny = Math.max(b.y, Math.min(c.y, b.y + b.h));
      return Math.hypot(c.x - nx, c.y - ny) < c.r;
    });
    const z = pl.stick.zone;
    const inZone = b.x < z.x + z.w && b.x + b.w > z.x && b.y < z.y + z.h && b.y + b.h > z.y;
    const off =
      b.x < d.safe[0] - 0.5 ||
      b.y < d.safe[1] - 0.5 ||
      b.x + b.w > d.w - d.safe[2] + 0.5 ||
      b.y + b.h > d.h - d.safe[3] + 0.5;
    if (must.includes(name) && (hitsBtn || inZone || off)) {
      bad++;
      log(
        `  HUD ${d.name} ${tag}: ${name} ${JSON.stringify(b)} ${hitsBtn ? `under ${hitsBtn.key}` : inZone ? "in the stick zone" : "outside the safe area"}`,
      );
    } else if (hitsBtn) log(`  note ${d.name} ${tag}: ${name} (transient) passes under ${hitsBtn.key}`);
  }
  check(
    must.every((m) => seen.has(m)),
    `${d.name} ${tag}: plate, gauge, score tile and scorebug drawn (${[...seen].join(" ")})`,
  );
  check(bad === 0, `${d.name} ${tag}: HUD essentials clear of the thumbs and inside the safe area`);
  // the controls themselves: inside the safe area, not on each other
  const out = pl.buttons.filter(
    (c) =>
      c.x - c.r < d.safe[0] - 0.5 ||
      c.y - c.r < d.safe[1] - 0.5 ||
      c.x + c.r > d.w - d.safe[2] + 0.5 ||
      c.y + c.r > d.h - d.safe[3] + 0.5,
  );
  check(
    out.length === 0,
    `${d.name} ${tag}: every button inside the safe area${out.length ? ` (not ${out.map((c) => c.key).join(" ")})` : ""}`,
  );
}

const car = (p: Page) =>
  ev<{
    x: number;
    z: number;
    speed: number;
    yaw: number;
    weapon: string;
    ammo: number;
    alive: boolean;
    wings: number;
    t: number;
  }>(
    p,
    `(() => { const c = rb.world.cars[0], b = c.body, Q = b.q; const f = { x: 2 * (Q.x * Q.z + Q.w * Q.y), z: 1 - 2 * (Q.x * Q.x + Q.y * Q.y) };
      return { x: b.pos.x, z: b.pos.z, speed: Math.hypot(b.vel.x, b.vel.y, b.vel.z), yaw: Math.atan2(f.x, f.z), weapon: c.weapon, ammo: c.ammo, alive: c.alive, wings: b.wingsOpen, t: rb.world.time }; })()`,
  );
/** Records the touch seat's commands as the sim gets them. */
const SPY = `(() => { if (rb.__spy) return; const s = rb.__spy = { n: 0, gas: 0, brake: 0, fire: 0, wings: 0, slide: 0, drop: 0, up: 0, down: 0, steerMin: 0, steerMax: 0, both: 0 };
  const cmd = rb.controls.command.bind(rb.controls);
  rb.controls.command = (seat) => { const c = cmd(seat); if (seat === rb.controls.touchSeat) { s.n++; s.gas += c.throttle > 0; s.brake += c.brake > 0; s.fire += c.fire; s.wings += c.wings; s.slide += c.handbrake; s.drop += c.drop; s.up += !!c.shiftUp; s.down += !!c.shiftDown; s.both += c.fire && c.throttle > 0; s.steerMin = Math.min(s.steerMin, c.steer); s.steerMax = Math.max(s.steerMax, c.steer); } return c; };
})()`;
const spy = (p: Page) =>
  ev<Record<string, number>>(
    p,
    "(() => { const s = { ...rb.__spy }; for (const k in rb.__spy) rb.__spy[k] = 0; return s; })()",
  );

/** The default layout in a battle: the stick drives, FIRE, the button that is SLIDE or WINGS, the two hints. */
async function stickBattle(page: Page, d: Device, f: Fingers) {
  const pl = await plan(page);
  const B = (k: string) => pl.buttons.find((b) => b.key === k)!;
  const T = <X>(code: string) => ev<X>(page, `rb.controls.touch.${code}`);
  const z = pl.stick.zone,
    R = pl.stick.radius;
  const sx = z.x + z.w * 0.45,
    sy = z.y + z.h * 0.6;
  check(
    pl.buttons
      .map((b) => b.key)
      .sort()
      .join() === "boost,drop,fire,look,pause,shiftDown,shiftUp,slide",
    `${d.name}: STICK has BOOST and no GAS, BRAKE or WINGS button`,
  );
  check((await T<number>("coach")) === 0, `${d.name}: the first battle shows its hints`);
  const a = await car(page);
  await f.down(1, sx, sy);
  await f.move(1, sx, sy - R * 0.9, 5);
  await sleep(1400);
  const b = await car(page);
  check(
    b.speed > 5 && Math.hypot(b.x - a.x, b.z - a.z) > 3,
    `${d.name}: pushing forward drives (${b.speed.toFixed(1)} m/s)`,
  );
  check(
    (await T<number>("coach")) === 1 && (await ev<number>(page, "fe.save.settings.touchCoach")) === 1,
    `${d.name}: ... and that hint is gone, and saved`,
  );
  await f.move(1, sx + R * 0.95, sy - R * 0.7, 5);
  await spy(page);
  await f.down(2, B("fire").x, B("fire").y);
  await sleep(500);
  const s1 = await spy(page);
  check(
    s1.steerMax > 0.95 && s1.both > s1.n * 0.7,
    `${d.name}: full lock, on the gas and firing with two thumbs (${s1.both}/${s1.n})`,
  );
  await shot(page, d, "40a-stick-driving", 0, false);
  await f.up(2);
  // back and to the side: brake + lock (the thumb lands afresh: `up` puts the other fingers down again where they are)
  await f.upAll();
  await f.down(1, sx, sy);
  await f.move(1, sx + R * 0.9, sy + R * 0.9, 6);
  await sleep(150);
  await spy(page);
  await sleep(250);
  const s2 = await spy(page);
  check(s2.brake > s2.n * 0.9 && s2.gas === 0 && s2.steerMax > 0.9, `${d.name}: back and to the side: brake + lock`);
  await f.move(1, sx, sy - R * 0.9, 6);
  await f.down(2, B("slide").x, B("slide").y);
  await sleep(300);
  await spy(page);
  await sleep(200);
  const s3 = await spy(page);
  check(s3.slide > s3.n * 0.9 && s3.wings === 0, `${d.name}: the button slides on the ground`);
  await f.up(2);
  await sleep(200);
  check((await T<number>("coach")) === 3, `${d.name}: ... and its hint is gone`);
  await shot(page, d, "40c-stick-boost-hint", 0, false);
  await f.down(2, B("boost").x, B("boost").y);
  await sleep(250);
  check(
    (await T<number>("coach")) === 7 && (await ev<number>(page, "rb.world.cars[0].dash.charge")) < 1,
    `${d.name}: BOOST goes off, and its hint is gone`,
  );
  await f.up(2);
  // lifted into the air: the same button is WINGS
  await ev(
    page,
    "(() => { const b = rb.world.cars[0].body; b.pos = { ...b.pos, y: b.pos.y + 14 }; b.vel = { ...b.vel, y: 4 }; })()",
  );
  await sleep(350);
  check((await T<string>("drive.context.shows")) === "wings", `${d.name}: in the air it says WINGS`);
  await spy(page);
  await f.down(2, B("slide").x, B("slide").y);
  await sleep(250);
  const s4 = await spy(page);
  const w = await car(page);
  check(s4.wings > 3 && s4.slide === 0 && w.wings > 0, `${d.name}: ... and opens the wings (${w.wings.toFixed(2)})`);
  await shot(page, d, "40b-stick-wings", 0, false);
  await f.upAll();
  await sleep(200);
}

async function flow(browser: Browser, d: Device) {
  dev = d.name;
  log(`── ${d.name} ${d.w}x${d.h} @${d.dpr} ──`);
  const { ctx, page, errors } = await phone(browser, d);
  const cdp = await ctx.newCDPSession(page);
  const f = new Fingers(cdp);
  await page.goto(`${BASE}/?menu=title${safeQ(d)}`);
  await screenIs(page, "title", 90000);
  await page.waitForFunction(() => !document.getElementById("boot"));
  await ev(page, "document.fonts.ready");
  check(await ev<boolean>(page, "!!rb.controls.touch"), `${d.name}: a touchscreen is detected`);
  check(
    await ev<boolean>(page, "fe.phone && fe.root.classList.contains('phone')"),
    `${d.name}: the phone layouts are on`,
  );
  check(
    (await ev<string>(page, "fe.save.settings.quality")) === "mobile",
    `${d.name}: the MOBILE quality preset is picked`,
  );
  // tags with a history, for the record book and the tag picker
  await ev(
    page,
    `(() => { const b = fe.tags.book; b.add("QUEENBEE", fe.save.players[0]); const id = b.add("WOLFGANG", fe.save.players[1]); const id2 = b.ids()[0]; const s = b.get(id).stats;
      Object.assign(s, { matches: 14, wins: 6, kills: 71, deaths: 40, score: 66, streak: 5, time: 2400, dist: 51000, air: 300, glide: 120 });
      s.weapons = Object.fromEntries(["pea", "gatling", "grenade", "missile", "sonic", "mine", "plasma", "rocket", "ram", "crash"].map((k, i) => [k, { kills: 2345 - i * 90, shots: k === "ram" || k === "crash" ? 0 : 98765 - i * 900, hits: 34567 - i * 700 }]));
      s.cars = { vortex: 9 }; s.arenas = { melee: 7 }; s.vs = { [id2]: { matches: 5, wins: 3, losses: 2, kills: 12, deaths: 9 } }; })()`,
  );
  await shot(page, d, "01-title", 2200);
  check(
    (await ev<string>(page, "document.querySelector('.title .press b').textContent")) === "Tap to start",
    `${d.name}: the title says TAP TO START`,
  );
  // the title: a tap anywhere seats the touch player and goes on
  await page.touchscreen.tap(d.w / 2, d.h / 2);
  await screenIs(page, "main");
  check((await ev<number>(page, "rb.controls.touchSeat")) === 0, `${d.name}: the tap took seat 1`);
  await shot(page, d, "02-main");
  // ── options: every section, a stepper, a switch ──
  await tap(page, ".main-menu .rundown .r", "Options");
  await screenIs(page, "options");
  await shot(page, d, "03-options-video");
  await tap(page, ".opts .rl .r:not([style*=none]) .st.up");
  check((await ev<string>(page, "fe.save.settings.quality")) === "low", `${d.name}: ▸ steps QUALITY`);
  await tap(page, ".opts .rl .r:not([style*=none]) .st.dn");
  check((await ev<string>(page, "fe.save.settings.quality")) === "mobile", `${d.name}: ◂ steps it back`);
  await tap(page, ".opts .tabs .tab", "AUDIO");
  await shot(page, d, "04-options-audio");
  const vol = await ev<number>(page, "fe.save.settings.master");
  await tap(page, ".opts .rl .r:not([style*=none]) .st.dn");
  check((await ev<number>(page, "fe.save.settings.master")) < vol, `${d.name}: ◂ turns MASTER down`);
  await tap(page, ".opts .tabs .tab", "CONTROLS");
  await shot(page, d, "05-options-controls");
  await tap(page, ".opts .tabs .tab", "TOUCH");
  await shot(page, d, "06-options-touch");
  const layoutRow = () => tap(page, ".opts .rl .r:not([style*=none]) .st.up");
  await layoutRow();
  check(await ev<boolean>(page, "rb.controls.touch.opts.classic"), `${d.name}: LAYOUT steps to CLASSIC`);
  await layoutRow();
  check(!(await ev<boolean>(page, "rb.controls.touch.opts.classic")), `${d.name}: ... and back to STICK`);
  await tap(page, ".opts .rl .r:not([style*=none]) .sw");
  check(
    await ev<boolean>(page, "fe.save.settings.touchAutoGas && rb.controls.touch.opts.autoGas"),
    `${d.name}: the AUTO-GAS switch turns it on`,
  );
  await tap(page, ".opts .rl .r:not([style*=none])", "Auto-gas", [0.2, 0.5]);
  check(!(await ev<boolean>(page, "fe.save.settings.touchAutoGas")), `${d.name}: ... a tap on the row turns it off`);
  await tap(page, ".tback");
  await screenIs(page, "main");
  // credits: a tap goes back
  await tap(page, ".main-menu .rundown .r", "Credits");
  await screenIs(page, "credits");
  await shot(page, d, "07-credits", 2500);
  await page.touchscreen.tap(d.w / 2, d.h / 2);
  await screenIs(page, "main");
  // ── the record book: a tag's pages, its actions, a new tag on the keyboard ──
  await tap(page, ".main-menu .rundown .r", "Records");
  await screenIs(page, "records");
  await tap(page, ".records .rl .r", "WOLFGANG");
  await shot(page, d, "08-records-actions");
  check(
    (await ev<number | null>(page, "fe.screens.records.act")) !== null,
    `${d.name}: a tap on a tag opens its actions`,
  );
  await tapExact(page, ".records .pact span", "Cancel");
  await shot(page, d, "09-records-numbers");
  await tap(page, ".records .rtabs .tab", "Weapons");
  await shot(page, d, "10-records-weapons");
  await tap(page, ".records .rtabs .tab", "Rivals");
  await shot(page, d, "11-records-rivals");
  await scrollTo(page, ".records .rl .r.new");
  await tap(page, ".records .rl .r.new");
  await sleep(300);
  for (const ch of ["Z", "E", "D"]) await tapExact(page, ".records .tagentry .kb .key", ch);
  await shot(page, d, "12-records-new-tag", 300);
  await tap(page, ".records .tagentry .kb .key.ok");
  await sleep(400);
  check(
    await ev<boolean>(page, "fe.tags.book.ids().some((id) => fe.tags.book.name(id) === 'ZED')"),
    `${d.name}: a tag typed on the keyboard is in the book`,
  );
  await tap(page, ".tback");
  await screenIs(page, "main");
  // ── online: the menu, the letter pad (no such room: the relay says so), back out ──
  await tap(page, ".main-menu .rundown .r", "Online");
  await screenIs(page, "online");
  await shot(page, d, "13-online");
  await tap(page, ".online-menu .rundown .r", "Join a room");
  await sleep(500);
  for (const ch of "ZQXJ") await tapExact(page, ".online-menu .keys .key", ch);
  check(
    (await ev<string>(page, "fe.screens.online.code")) === "ZQXJ",
    `${d.name}: the room code typed on the letter pad`,
  );
  await shot(page, d, "14-online-pad", 400);
  await tapExact(page, ".online-menu .keys .key", "JOIN");
  await page.waitForFunction(() => !(window as any).fe.online.net.busy, null, { timeout: 15000 });
  await sleep(300);
  const status = await ev<string>(page, "fe.screens.online.status.textContent");
  check(
    status.length > 0 && (await visible(page, ".online-menu .netstatus")),
    `${d.name}: JOIN asked the relay and the answer shows (${status})`,
  );
  // BACK deletes the letters, then closes the pad, then leaves
  for (let k = 0; k < 7 && (await ev<string>(page, "fe.current")) === "online"; k++) await tap(page, ".tback");
  await screenIs(page, "main");
  // ── battle setup: the stage list scrolls, the match card's steppers and switches, the rulebook ──
  await tap(page, ".main-menu .rundown .r", "Battle");
  await screenIs(page, "setup");
  await sleep(500);
  await shot(page, d, "15-stage", 900);
  const list = await centre(page, ".setup .venues");
  const before = await ev<number>(page, "document.querySelector('.setup .venues').scrollTop");
  await f.down(1, list.x, list.y + list.h * 0.3);
  await f.move(1, list.x, list.y - list.h * 0.35, 8);
  await f.upAll();
  await sleep(500);
  const room = await ev<number>(
    page,
    "(() => { const v = document.querySelector('.setup .venues'); return v.scrollHeight - v.clientHeight; })()",
  );
  check(
    room < 30 || (await ev<number>(page, "document.querySelector('.setup .venues').scrollTop")) > before + 20,
    `${d.name}: the stage list scrolls with a finger (${room} px to scroll)`,
  );
  check(
    (await ev<string>(page, "fe.current")) === "setup" &&
      (await ev<string>(page, "fe.screens.setup.flow.step")) === "stage",
    `${d.name}: ... and the scroll didn't tap anything`,
  );
  await scrollTo(page, ".setup .venues .v:last-child");
  await tap(page, ".setup .venues .v", "DUNGEON");
  check((await ev<string>(page, "fe.save.rules.arena")) === "dungeon", `${d.name}: a tap picks the last stage`);
  await shot(page, d, "16-stage-scrolled", 700);
  await scrollTo(page, ".setup .venues .v:first-child");
  await tap(page, ".setup .venues .v", opt("arena", "melee"));
  check((await ev<string>(page, "fe.save.rules.arena")) === opt("arena", "melee"), `${d.name}: ... and another`);
  check(await visible(page, ".setup .step1"), `${d.name}: SET THE RULES stays on screen`);
  await tap(page, ".setup .step1");
  await sleep(500);
  check((await ev<string>(page, "fe.screens.setup.flow.step")) === "rules", `${d.name}: SET THE RULES by a tap`);
  await shot(page, d, "17-match-card");
  const kills0 = await ev<number>(page, "fe.save.rules.kills");
  await tap(page, ".setup .cardbox .rl .r .st.up");
  check((await ev<number>(page, "fe.save.rules.kills")) !== kills0, `${d.name}: ▸ steps FIRST TO`);
  await tap(page, ".setup .cardbox .rl .r .st.dn");
  check((await ev<number>(page, "fe.save.rules.kills")) === kills0, `${d.name}: ◂ steps it back`);
  await tap(page, ".setup .cardbox .rl .r", "Negative points", [0.3, 0.5]);
  check(await ev<boolean>(page, "fe.save.rules.neg"), `${d.name}: a tap on a switch row turns NEGATIVE POINTS on`);
  check((await ev<string>(page, "fe.current")) === "setup", `${d.name}: ... without leaving the card`);
  await tap(page, ".setup .cardbox .rl .r .sw");
  check(!(await ev<boolean>(page, "fe.save.rules.neg")), `${d.name}: the switch turns it off`);
  check(await visible(page, ".setup .cardbox .go"), `${d.name}: PICK CARS stays on screen`);
  await scrollTo(page, ".setup .cardbox .rl .r:last-child");
  await shot(page, d, "18-match-card-scrolled", 400);
  await scrollTo(page, ".setup .cardbox .rl .r.muts");
  await tap(page, ".setup .cardbox .rl .r", "Rulebook", [0.3, 0.5]);
  await sleep(400);
  check(await ev<boolean>(page, "fe.screens.setup.rulebook.open"), `${d.name}: the rulebook opens by a tap`);
  await shot(page, d, "19-rulebook-presets");
  await tap(page, ".rulebook .rl .r.preset", "CHAOS");
  check(
    (await ev<string>(page, "fe.screens.setup.rulebook.book.current()?.id")) === "chaos",
    `${d.name}: a preset chip puts CHAOS on air`,
  );
  await tap(page, ".rulebook .rl .r.preset", "STANDARD");
  check(
    (await ev<string>(page, "fe.screens.setup.rulebook.book.current()?.id")) === "standard",
    `${d.name}: ... and STANDARD back`,
  );
  await tap(page, ".rulebook .g", "WEAPONS");
  await shot(page, d, "20-rulebook-weapons", 400);
  const w0 = await ev<number>(page, "fe.save.rules.weapons.length");
  await tap(page, ".rulebook .rl .r .sw");
  check(
    (await ev<number>(page, "fe.save.rules.weapons.length")) === w0 - 1,
    `${d.name}: a switch takes a weapon out of the arena`,
  );
  await tap(page, ".rulebook .rl .r .sw");
  check((await ev<number>(page, "fe.save.rules.weapons.length")) === w0, `${d.name}: ... and puts it back`);
  await scrollTo(page, ".rulebook .g:last-child");
  await tap(page, ".rulebook .g", "CHAOS");
  await shot(page, d, "21-rulebook-chaos", 400);
  // the FIND box (typing must not drive the menus)
  await page.locator(".rulebook .find").tap();
  await page.keyboard.type("grav", { delay: 40 });
  await sleep(300);
  const found = await ev<number>(page, "fe.screens.setup.rulebook.rows.length");
  check(
    found > 0 && found < 12 && (await ev<boolean>(page, "fe.screens.setup.rulebook.open")),
    `${d.name}: FIND filters the rules (${found} for "grav") and typing leaves the menus alone`,
  );
  await shot(page, d, "22-rulebook-find", 300);
  await ev(page, "document.querySelector('.rulebook .find').blur()");
  await tap(page, ".tback");
  await sleep(300);
  check(!(await ev<boolean>(page, "fe.screens.setup.rulebook.open")), `${d.name}: BACK closes the rulebook`);
  await tap(page, ".setup .cardbox .go");
  await screenIs(page, "cars");
  await sleep(900);
  // ── the garage ──
  if (await ev<boolean>(page, "!!fe.screens.cars.cols[0].entry")) {
    // (tags exist: the seat is asked who's driving first)
    await shot(page, d, "23-who-is-driving", 300);
    await tap(page, ".cars .tagentry .tr.guest");
    await sleep(300);
  }
  await shot(page, d, "24-garage-parts");
  const S = (k: string) => ev<string>(page, `String(fe.screens.cars.state.seats[0].setup.${k})`);
  let was = await S("car");
  await tap(page, ".pcars .parrow.r");
  check((await S("car")) !== was, `${d.name}: › is the next car`);
  was = await S("car");
  const tt = await centre(page, ".pcars .ptt");
  await f.down(1, tt.x + 50, tt.y);
  await f.move(1, tt.x - 50, tt.y, 3);
  await f.upAll();
  await sleep(300);
  check((await S("car")) !== was, `${d.name}: a flick across the car is the next car`);
  was = await S("car");
  const yaw0 = await ev<number>(page, "fe.screens.cars.pspin.yaw");
  await f.down(1, tt.x - 40, tt.y);
  await f.move(1, tt.x + 40, tt.y, 30);
  await sleep(200);
  await f.upAll();
  await sleep(200);
  check(
    (await S("car")) === was && Math.abs((await ev<number>(page, "fe.screens.cars.pspin.yaw")) - yaw0) > 0.5,
    `${d.name}: a slow drag turns the car on its stand`,
  );
  await scrollTo(page, ".pcars .pchip", "7.0L V8");
  await tap(page, ".pcars .pchip", "7.0L V8");
  check((await S("parts.engine")) === "v8", `${d.name}: a part chip fits the 7.0L V8`);
  const panel = await centre(page, ".pcars .ppanel");
  await f.down(1, panel.x, panel.y + panel.h * 0.35);
  await f.move(1, panel.x, panel.y - panel.h * 0.4, 8);
  await f.upAll();
  await sleep(500);
  check(
    (await ev<number>(page, "document.querySelector('.pcars .ppanel').scrollTop")) > 30,
    `${d.name}: the parts panel scrolls with a finger`,
  );
  check((await S("parts.engine")) === "v8", `${d.name}: ... and the scroll didn't pick anything`);
  await shot(page, d, "25-garage-parts-scrolled", 300);
  await scrollTo(page, ".pcars .pchip", "MANUAL STANDARD");
  await tap(page, ".pcars .pchip", "MANUAL STANDARD");
  check((await S("parts.trans")) === "manual", `${d.name}: a manual gearbox`);
  check(await visible(page, ".pcars .plock"), `${d.name}: LOCK IN stays on screen`);
  await tap(page, ".pcars .ptab", "PAINT");
  await shot(page, d, "26-garage-paint");
  await page.touchscreen.tap(...(await swatchAt(page, 0, "#d81818")));
  await sleep(200);
  check((await S("zones[0]")) === "red", `${d.name}: a swatch paints the body red`);
  await tap(page, ".pcars .ptab", "LIVERY");
  await shot(page, d, "27-garage-livery");
  await scrollTo(page, ".pcars .pchip", "checks");
  await tap(page, ".pcars .pchip", "checks");
  check((await S("livery")) === "checks", `${d.name}: a livery chip`);
  await tap(page, ".pcars .ptab", "RIMS");
  await shot(page, d, "28-garage-rims");
  await scrollTo(page, ".pcars .pchip", "turbine");
  await tap(page, ".pcars .pchip", "turbine");
  await scrollTo(page, ".pcars .pchip", "gold");
  await tap(page, ".pcars .pchip", "gold");
  check((await S("rim")) === "turbine-gold", `${d.name}: rim design and finish`);
  await tap(page, ".pcars .ptab", "CAR");
  await shot(page, d, "29-garage-car");
  await scrollTo(page, ".pcars .pchip", "Glider");
  await tap(page, ".pcars .pchip", "Glider");
  check((await S("car")) === "glider", `${d.name}: a car chip`);
  await scrollTo(page, ".pcars .ptab:last-child");
  await tap(page, ".pcars .ptab", "TAG");
  await shot(page, d, "30-garage-tag");
  await scrollTo(page, ".pcars .pchip", "tag");
  await tap(page, ".pcars .pchip", "tag");
  await sleep(300);
  await shot(page, d, "31-tag-picker", 200);
  await scrollTo(page, ".cars .tagentry .tr.new");
  await tap(page, ".cars .tagentry .tr.new");
  await sleep(300);
  for (const ch of ["T", "A", "P"]) await tapExact(page, ".cars .tagentry .kb .key", ch);
  await shot(page, d, "32-tag-keyboard", 300);
  await tap(page, ".cars .tagentry .kb .key.ok");
  await sleep(400);
  check(
    (await ev<string | null>(page, "fe.tags.book.name(fe.screens.cars.tags[0])")) === "TAP",
    `${d.name}: a tag typed by touch drives`,
  );
  await tap(page, ".pcars .plock");
  await sleep(300);
  check(await ev<boolean>(page, "fe.screens.cars.state.seats[0].ready"), `${d.name}: LOCK IN by a tap`);
  await tap(page, ".pcars .plock");
  await sleep(300);
  check(
    !(await ev<boolean>(page, "fe.screens.cars.state.seats[0].ready")),
    `${d.name}: a tap on LOCKED IN takes it back`,
  );
  await tap(page, ".pcars .plock");
  await shot(page, d, "33-locked-in", 500);
  await screenIs(page, "loading", 15000);
  await shot(page, d, "34-loading", 100);
  await screenIs(page, "match", 60000);
  await ev(page, "rb.arenaLoaded");
  await sleep(1200);
  // ── the battle ──
  check((await ev<string>(page, "rb.controls.touch.mode")) === "play", `${d.name}: the touch controls are up`);
  check(
    (await ev<number>(page, "rb.world.cars.length")) === 4 && (await ev<number>(page, "rb.viewCars.length")) === 1,
    `${d.name}: one view, three CPU cars`,
  );
  check(await ev<boolean>(page, "rb.controls.touch.manual"), `${d.name}: the manual box's shift buttons are on`);
  await shot(page, d, "40-battle", 300, false);
  await hudCheck(page, d, "battle");
  await ev(page, SPY);
  await stickBattle(page, d, f);
  // ── CLASSIC, the separate buttons ──
  await ev(page, "(() => { fe.save.settings.touchClassic = true; fe.applySettings(); })()");
  await sleep(400);
  await shot(page, d, "40c-classic", 200, false);
  await hudCheck(page, d, "battle, CLASSIC");
  await ev(page, "rb.newMatch()");
  await sleep(1500);
  await spy(page);
  const pl = await plan(page);
  const B = (k: string) => pl.buttons.find((b) => b.key === k)!;
  const z = pl.stick.zone;
  const sx = z.x + z.w * 0.45,
    sy = z.y + z.h * 0.6;
  // gas with the right thumb, then steer with the left: the car drives off and turns
  const a = await car(page);
  await f.down(2, B("gas").x, B("gas").y);
  await sleep(1500);
  const a2 = await car(page);
  await spy(page);
  await f.down(1, sx, sy);
  await f.move(1, sx + pl.stick.radius * 0.9, sy, 5);
  await sleep(1300);
  const b = await car(page);
  const s1 = await spy(page);
  check(
    a2.speed > 5 && Math.hypot(a2.x - a.x, a2.z - a.z) > 3,
    `${d.name}: GAS drives (${a2.speed.toFixed(1)} m/s after 1.5 s)`,
  );
  check(
    s1.steerMax > 0.7 && s1.gas > s1.n * 0.9,
    `${d.name}: stick + GAS together (steer ${s1.steerMax.toFixed(2)}, gas ${s1.gas}/${s1.n} ticks)`,
  );
  check(
    Math.abs(b.yaw - a.yaw) > 0.15,
    `${d.name}: the stick steers (heading ${a.yaw.toFixed(2)} -> ${b.yaw.toFixed(2)})`,
  );
  await shot(page, d, "41-driving", 0, false);
  // half lock: analog
  await f.move(1, sx + pl.stick.radius * 0.5, sy, 3);
  await sleep(300);
  await spy(page);
  await sleep(300);
  const s2 = await spy(page);
  check(s2.steerMax > 0.15 && s2.steerMax < 0.6, `${d.name}: half tilt is part lock (${s2.steerMax.toFixed(2)})`);
  await f.move(1, sx - pl.stick.radius, sy, 5);
  await sleep(300);
  const s3 = await spy(page);
  check(s3.steerMin < -0.8, `${d.name}: full left (${s3.steerMin.toFixed(2)})`);
  // the right thumb slides from GAS onto FIRE without lifting: firing with the gas still down
  await ev(page, "(() => { const c = rb.world.cars[0]; c.weapon = 'gatling'; c.ammo = 200; })()");
  await f.move(2, B("fire").x, B("fire").y, 6);
  await sleep(700);
  const s4 = await spy(page);
  await shot(page, d, "42-gas-to-fire", 0, false);
  check(
    s4.fire > 10 && s4.both > s4.fire * 0.8,
    `${d.name}: GAS -> FIRE slide fires with the gas down (${s4.both}/${s4.fire} firing ticks on the gas)`,
  );
  check((await ev<number>(page, "fe.screens.match.fired[0]")) > 0, `${d.name}: shots were fired`);
  // onto BRAKE: the gas lets go
  await f.move(2, B("slide").x, B("slide").y, 4);
  await f.move(2, B("brake").x, B("brake").y, 4);
  await sleep(500);
  await spy(page);
  await sleep(400);
  const s5 = await spy(page);
  check(s5.brake > s5.n * 0.9 && s5.gas === 0, `${d.name}: sliding on to BRAKE brakes and lets the gas go`);
  await f.up(2);
  // a third finger: GAS + SLIDE + stick
  await f.down(2, B("gas").x, B("gas").y);
  await f.down(3, B("slide").x, B("slide").y);
  await sleep(400);
  const s6 = await spy(page);
  check(s6.slide > 5 && s6.gas > 5, `${d.name}: three fingers: stick + GAS + SLIDE`);
  await f.up(3);
  // small buttons: shifts, drop, look back
  for (const k of ["shiftUp", "shiftDown", "drop"]) {
    await f.down(3, B(k).x, B(k).y);
    await sleep(120);
    await f.up(3);
    await sleep(150);
  }
  const s7 = await spy(page);
  check(
    s7.up === 1 && s7.down === 1 && s7.drop === 1,
    `${d.name}: SHIFT UP / DOWN and DROP are one press each (${s7.up} ${s7.down} ${s7.drop})`,
  );
  check((await car(page)).weapon === "pea", `${d.name}: DROP dropped the gatling`);
  await f.down(3, B("look").x, B("look").y);
  await sleep(200);
  check(await ev<boolean>(page, "rb.controls.pad(0).held.look"), `${d.name}: LOOK BACK held`);
  await shot(page, d, "43-look-back", 100, false);
  await f.up(3);
  await f.down(3, B("wings").x, B("wings").y);
  await sleep(200);
  check((await spy(page)).wings > 3, `${d.name}: WINGS held`);
  await f.upAll();
  await sleep(200);
  const s8 = await spy(page);
  await sleep(200);
  const s9 = await spy(page);
  check(
    s9.gas === 0 && s9.fire === 0 && s9.steerMax === 0 && s9.steerMin === 0,
    `${d.name}: fingers off, nothing held (${JSON.stringify(s8.n)})`,
  );
  // HUD states with the controls: a pickup's lower-third, a shield chip, the kill feed
  await ev(
    page,
    "(() => { const w = rb.world; const c = w.cars[0]; c.weapon = 'rocket'; c.ammo = 5; c.shieldUntil = w.time + 9; rb.hud.handle(w, [{ type: 'pickup', car: 0, kind: 'rocket', pos: c.body.pos }, { type: 'kill', killer: 0, victim: 2, weapon: 'rocket' }, { type: 'kill', killer: 3, victim: 1, weapon: 'mine' }]); })()",
  );
  await shot(page, d, "44-hud-busy", 600, false);
  await hudCheck(page, d, "battle, busy HUD");
  // PAUSE: every row on screen; OPTIONS and HOW TO PLAY and back, RESTART MATCH (asked twice), RESUME
  const t0 = (await car(page)).t;
  await page.touchscreen.tap(B("pause").x, B("pause").y);
  await sleep(500);
  check(
    (await ev<string | null>(page, "fe.overlay")) === "pause" && (await ev<boolean>(page, "rb.paused")),
    `${d.name}: PAUSE opens the pause box`,
  );
  check((await ev<string>(page, "rb.controls.touch.mode")) === "off", `${d.name}: the controls step aside for it`);
  await shot(page, d, "45-pause", 300);
  const t1 = (await car(page)).t;
  await sleep(400);
  check((await car(page)).t === t1 && t1 - t0 < 1, `${d.name}: the battle stands still`);
  const rows = await pauseRows(page);
  const want = [
    "RESUME",
    "PHOTO MODE",
    "RESTART MATCH",
    "CHANGE CARS",
    "CHANGE ARENA",
    "OPTIONS",
    "HOW TO PLAY",
    "QUIT",
  ];
  check(
    rows.map((r) => r.label).join() === want.join() && rows.every((r) => r.seen && r.fits),
    `${d.name}: every pause row is on screen without scrolling (${
      rows
        .filter((r) => !r.seen || !r.fits)
        .map((r) => r.label)
        .join(", ") || rows.length
    })`,
  );
  await pausePanels(page, d.name);
  await shot(page, d, "45b-pause-main-again", 200);
  await tapRow(page, "Restart match");
  check(
    (await ev<string | null>(page, "fe.screens.pause.armed")) === "restart" &&
      (await pauseRows(page)).some((r) => r.label === "REALLY RESTART?" && r.seen && r.fits),
    `${d.name}: RESTART MATCH asks first (REALLY RESTART?)`,
  );
  await shot(page, d, "45c-pause-really", 200);
  await tapRow(page, "Really restart?");
  await sleep(600);
  check(
    (await ev<string | null>(page, "fe.overlay")) === null &&
      (await ev<string>(page, "fe.current")) === "match" &&
      (await car(page)).t < t1,
    `${d.name}: ... a second tap restarts the match`,
  );
  await page.touchscreen.tap(B("pause").x, B("pause").y);
  await sleep(500);
  check((await ev<string | null>(page, "fe.overlay")) === "pause", `${d.name}: PAUSE again`);
  await tapRow(page, "Resume");
  await sleep(400);
  check(
    (await ev<string | null>(page, "fe.overlay")) === null && !(await ev<boolean>(page, "rb.paused")),
    `${d.name}: RESUME by a tap`,
  );
  check((await ev<string>(page, "rb.controls.touch.mode")) === "play", `${d.name}: the controls are back`);
  // AUTO-GAS: the car drives by itself, BRAKE overrides
  await ev(page, "(() => { fe.save.settings.touchAutoGas = true; fe.applySettings(); })()");
  await sleep(300);
  await spy(page);
  await sleep(700);
  const s10 = await spy(page);
  check(s10.gas > s10.n * 0.9, `${d.name}: AUTO-GAS holds the gas`);
  await shot(page, d, "46-auto-gas", 0, false);
  await f.down(2, B("brake").x, B("brake").y);
  await sleep(400);
  await spy(page);
  await sleep(300);
  const s11 = await spy(page);
  check(s11.gas === 0 && s11.brake > s11.n * 0.9, `${d.name}: ... and BRAKE overrides it`);
  await f.upAll();
  // left-handed: everything mirrors, the HUD still clear
  await ev(
    page,
    "(() => { fe.save.settings.touchClassic = false; fe.save.settings.touchAutoGas = false; fe.save.settings.touchLefty = true; fe.save.settings.touchSize = 10; fe.applySettings(); })()",
  );
  await sleep(500);
  const pl2 = await plan(page);
  check(
    pl2.buttons.find((x) => x.key === "fire")!.x < d.w / 2 && pl2.stick.zone.x > d.w / 2,
    `${d.name}: left-handed mirrors the controls`,
  );
  await shot(page, d, "47-lefty-large", 300, false);
  await hudCheck(page, d, "left-handed, largest buttons");
  await ev(
    page,
    "(() => { fe.save.settings.touchLefty = false; fe.save.settings.touchSize = 4; fe.applySettings(); })()",
  );
  await sleep(300);
  // held upright mid-battle: the card, and the battle pauses
  await page.setViewportSize({ width: d.h, height: d.w });
  await sleep(600);
  check(
    await ev<boolean>(page, "getComputedStyle(document.getElementById('rotate')).display !== 'none'"),
    `${d.name}: upright shows TURN YOUR PHONE`,
  );
  check(await ev<boolean>(page, "rb.paused"), `${d.name}: ... and pauses the battle`);
  await shot(page, d, "48-portrait", 200, false);
  await page.setViewportSize({ width: d.w, height: d.h });
  await sleep(600);
  check(
    await ev<boolean>(page, "getComputedStyle(document.getElementById('rotate')).display === 'none'"),
    `${d.name}: back in landscape the card is gone`,
  );
  await tapRow(page, "Quit");
  check(
    (await ev<string | null>(page, "fe.overlay")) === "pause" &&
      (await pauseRows(page)).some((r) => r.label === "REALLY QUIT?" && r.seen),
    `${d.name}: QUIT asks first (REALLY QUIT?)`,
  );
  await tapRow(page, "Really quit?");
  await screenIs(page, "main");
  check(true, `${d.name}: QUIT (twice) by taps: back at the rundown`);
  // full time, with teams this time: the TEAM tab, then the results by touch
  await tap(page, ".main-menu .rundown .r", "Battle");
  await screenIs(page, "setup");
  await sleep(500);
  await tap(page, ".setup .step1");
  await sleep(400);
  await tap(page, ".setup .cardbox .rl .r", "Teams", [0.3, 0.5]);
  check(await ev<boolean>(page, "fe.save.rules.teams"), `${d.name}: TEAMS on by its switch row`);
  await tap(page, ".setup .cardbox .go");
  await screenIs(page, "cars");
  await sleep(700);
  if (await ev<boolean>(page, "!!fe.screens.cars.cols[0].entry")) await tap(page, ".cars .tagentry .tr.sel");
  await sleep(300);
  await scrollTo(page, ".pcars .ptab", "TEAM");
  await tap(page, ".pcars .ptab", "TEAM");
  await shot(page, d, "50-garage-team");
  await scrollTo(page, ".pcars .pchip", "GREEN");
  await tap(page, ".pcars .pchip", "GREEN");
  check((await ev<number>(page, "fe.screens.cars.state.seats[0].setup.team")) === 3, `${d.name}: a team chip`);
  await tap(page, ".pcars .ptab", "PAINT");
  await shot(page, d, "51-garage-paint-team", 300);
  await tap(page, ".pcars .plock");
  await screenIs(page, "match", 60000);
  await sleep(800);
  // CHANGE ARENA and CHANGE CARS from the pause screen, each asked twice, and back into a battle
  const pauseTo = async (row: string, to: string) => {
    const pb = (await plan(page)).buttons.find((x) => x.key === "pause")!;
    await page.touchscreen.tap(pb.x, pb.y);
    await sleep(500);
    await tapRow(page, row);
    check(
      (await ev<string | null>(page, "fe.overlay")) === "pause" &&
        (await pauseRows(page)).some((r) => r.label === "END THE MATCH?" && r.seen && r.fits),
      `${d.name}: ${row.toUpperCase()} asks first (END THE MATCH?)`,
    );
    await tapRow(page, "End the match?");
    await screenIs(page, to);
    check((await ev<string | null>(page, "fe.overlay")) === null, `${d.name}: ... a second tap goes to "${to}"`);
  };
  const lockIn = async () => {
    await sleep(700);
    if (await ev<boolean>(page, "!!fe.screens.cars.cols[0].entry")) await tap(page, ".cars .tagentry .tr.sel");
    await sleep(300);
    await tap(page, ".pcars .plock");
    await screenIs(page, "match", 60000);
    await sleep(800);
  };
  await pauseTo("Change arena", "setup");
  await sleep(500);
  await tap(page, ".setup .step1");
  await sleep(400);
  await tap(page, ".setup .cardbox .go");
  await screenIs(page, "cars");
  await lockIn();
  await pauseTo("Change cars", "cars");
  await lockIn();
  await ev(
    page,
    "(() => { const w = rb.world; w.cars.forEach((c, i) => { c.score = [10, 6, 3, 1][i]; c.kills = [11, 7, 4, 2][i]; c.deaths = [3, 6, 9, 7][i]; }); fe.kills.grid = [[0, 5, 4, 2], [4, 0, 2, 1], [2, 1, 1, 1], [0, 1, 1, 0]]; fe.kills.arena = [0, 0, 1, 3]; fe.kills.causes.add('falls'); const m = fe.screens.match; m.fired = [140, 220, 90, 60]; m.hits = [61, 70, 22, 9]; m.weaponKills = { rocket: 9 }; w.over = { team: 0 }; fe.go('results'); })()",
  );
  await screenIs(page, "results");
  await shot(page, d, "52-results", 1500);
  check(
    await visible(page, ".results .rl.next"),
    `${d.name}: REMATCH / CHANGE CARS / CHANGE ARENA / MAIN MENU stay on screen`,
  );
  check(
    await ev<boolean>(
      page,
      "(() => { const e = document.querySelector('.results .right'); return e.scrollHeight <= e.clientHeight; })()",
    ),
    `${d.name}: ... with the whole table and the award tiles above them`,
  );
  await tap(page, ".results .rl .r", "Main menu");
  await screenIs(page, "main");
  check(true, `${d.name}: results -> MAIN MENU by a tap`);
  await ev(page, "(() => { fe.save.rules.teams = false; fe.persist(); })()");
  check(errors.length === 0, `${d.name}: no page errors${errors.length ? `: ${errors.slice(0, 3).join(" | ")}` : ""}`);
  await ctx.close();
  sheet(d);
}

/** The device's contact sheet: every screenshot of the walk, in order. */
function sheet(d: Device): void {
  const dir = `runs/mobile/ui/${d.name}`;
  const files = readdirSync(dir)
    .filter((f) => /^\d\d-.*\.png$/.test(f))
    .sort();
  if (!files.length) return;
  const w = 480;
  execFileSync("montage", [
    ...files.flatMap((f) => ["-label", f.replace(/\.png$/, ""), `${dir}/${f}`]),
    "-tile",
    "6x",
    "-geometry",
    `${w}x${Math.round((w * d.h) / d.w)}+4+4`,
    "-background",
    "#111",
    "-fill",
    "#ccc",
    "-pointsize",
    "13",
    `runs/mobile/ui/sheet-${d.name}.jpg`,
  ]);
  log(`runs/mobile/ui/sheet-${d.name}.jpg`);
}

/** A desktop host (keyboard) and the phone as its guest (touch): room by code, car select, a battle in lockstep. */
async function online(browser: Browser, d: Device) {
  dev = `${d.name}-online`;
  log(`── online: desktop host + ${d.name} guest ──`);
  const low = { v: 2, settings: { quality: "low", fullscreen: false, master: 0, sfx: 0, music: 0 } };
  const hctx = await browser.newContext({ viewport: { width: 960, height: 540 } });
  await hctx.addInitScript("navigator.getGamepads = () => []");
  await hctx.addInitScript((s) => localStorage.setItem("rushbattle.save.v1", JSON.stringify(s)), low);
  const host = await hctx.newPage();
  await noHmr(host);
  const herr: string[] = [];
  host.on("pageerror", (e) => herr.push(String(e)));
  host.on("console", (m) => /\[net\]/.test(m.text()) && log("host:", m.text()));
  await host.goto(`${BASE}/?menu=online`);
  await screenIs(host, "online", 90000);
  const key = async (k: string) => {
    await host.keyboard.down(k);
    await sleep(70);
    await host.keyboard.up(k);
    await sleep(300);
  };
  for (let k = 0; k < 5 && (await ev<string>(host, "fe.current")) !== "setup"; k++) await key("Enter");
  await screenIs(host, "setup");
  const room = await ev<string>(host, "net.net.room");
  check(/^[A-Z]{4}$/.test(room), `the host (desktop, keyboard) opened room ${room}`);
  const { ctx, page, errors } = await phone(browser, d);
  page.on("console", (m) => /\[net\]/.test(m.text()) && log("phone:", m.text()));
  const f = new Fingers(await ctx.newCDPSession(page));
  await page.goto(`${BASE}/?menu=title${safeQ(d)}`);
  await screenIs(page, "title", 90000);
  await page.waitForFunction(() => !document.getElementById("boot"));
  await sleep(600);
  await page.touchscreen.tap(d.w / 2, d.h / 2);
  await screenIs(page, "main");
  await tap(page, ".main-menu .rundown .r", "Online");
  await screenIs(page, "online");
  await tap(page, ".online-menu .rundown .r", "Join a room");
  await sleep(500);
  for (const ch of room) await tapExact(page, ".online-menu .keys .key", ch);
  await shot(page, d, "60-online-code", 300);
  await tapExact(page, ".online-menu .keys .key", "JOIN");
  await screenIs(page, "setup", 20000);
  check(true, `the phone joined ${room} by tapping the code`);
  await shot(page, d, "61-online-guest-setup", 800);
  // the host confirms the stage and the match card; everyone lands on the car select
  await key("Enter");
  await key("Enter");
  await screenIs(host, "cars");
  await screenIs(page, "cars");
  // the host's keyboard half joins (its first press seats it) and locks in; the phone taps
  for (
    let k = 0;
    k < 6 && !(await ev<boolean>(host, "fe.screens.cars.state.joined().some((i) => !fe.online.remoteSeat(i))"));
    k++
  )
    await key("ArrowUp");
  const seat = await ev<number>(page, "rb.controls.touchSeat");
  check(
    seat >= 0 && (await ev<boolean>(page, `fe.screens.cars.state.seats[${seat}].joined`)),
    `the phone holds seat ${seat + 1} in the car select`,
  );
  check(
    (await ev<string>(page, "document.querySelector('.pcars .po')?.textContent ?? ''")).includes("Choosing"),
    `the host shows in the phone's strip as CHOOSING… (${await ev<string>(page, "document.querySelector('.pcars .po')?.textContent ?? ''")})`,
  );
  await shot(page, d, "62-online-garage", 800);
  await tap(page, ".pcars .parrow.r");
  await tap(page, ".pcars .plock");
  for (let k = 0; k < 8 && (await ev<string>(host, "fe.current")) === "cars"; k++) {
    await ev(
      host,
      "(() => { const c = fe.screens.cars; c.state.joined().forEach((i) => { if (!fe.online.remoteSeat(i)) c.state.seats[i].row = c.state.rows().length - 1; }); })()",
    );
    await key("Enter");
    await sleep(600);
  }
  await screenIs(page, "match", 90000);
  await screenIs(host, "match", 30000);
  await page.waitForFunction(() => (window as any).net.net.running, null, { timeout: 30000 });
  await sleep(1500);
  check(
    (await ev<string>(page, "rb.controls.touch.mode")) === "play",
    "the phone's touch controls are up in the online battle",
  );
  const mine = await ev<number>(page, "rb.viewCars[0]");
  const pos = (p: Page) =>
    ev<{ x: number; z: number; tick: number }>(
      p,
      `(() => { const b = rb.world.cars[${mine}].body; return { x: b.pos.x, z: b.pos.z, tick: rb.world.tick }; })()`,
    );
  const p0 = await pos(page);
  const pl = await plan(page);
  const B = (k: string) => pl.buttons.find((b) => b.key === k)!;
  const z = pl.stick.zone;
  await host.keyboard.down("ArrowUp");
  await f.down(1, z.x + z.w / 2, z.y + z.h / 2);
  for (let k = 0; k < 6; k++) {
    await f.move(1, z.x + z.w / 2 + pl.stick.radius * (k % 2 ? -0.8 : 0.8), z.y + z.h / 2 - pl.stick.radius * 0.8, 5);
    await sleep(700);
    if (k === 2) {
      await f.down(2, B("fire").x, B("fire").y);
      await shot(page, d, "63-online-battle", 200, false);
    }
    if (k === 4) await f.move(2, B("slide").x, B("slide").y, 5);
  }
  await f.upAll();
  await host.keyboard.up("ArrowUp");
  await sleep(500);
  await hudCheck(page, d, "online battle");
  const p1 = await pos(page);
  check(
    Math.hypot(p1.x - p0.x, p1.z - p0.z) > 8,
    `the phone's car drove ${Math.hypot(p1.x - p0.x, p1.z - p0.z).toFixed(0)} m by touch`,
  );
  type St = { hashChecks: number; desyncs: number; stalls: number; delay: number };
  const gs = await ev<St>(page, "net.net.stats");
  const hs = await ev<St>(host, "net.net.stats");
  log(`phone: ${JSON.stringify(gs)}`);
  log(`host:  ${JSON.stringify(hs)}`);
  check(gs.hashChecks > 200, `the phone checked the world hash against the host's every tick (${gs.hashChecks})`);
  check(gs.desyncs === 0 && hs.desyncs === 0, "no desync: the touch commands are ordinary commands");
  const fired = await ev<number>(host, `fe.screens.match.fired[${mine}]`);
  check(fired > 0, `the host saw the phone's car fire (${fired} shots)`);
  // the phone pauses (its own menu: the battle goes on): four rows, the panels, RESUME; then QUIT leaves the room
  await page.touchscreen.tap(B("pause").x, B("pause").y);
  await sleep(500);
  const t0 = await ev<number>(host, "rb.world.tick");
  check((await ev<string | null>(page, "fe.overlay")) === "pause", "PAUSE on the phone opens its pause box");
  await sleep(500);
  check(
    (await ev<number>(host, "rb.world.tick")) > t0,
    "... and the battle goes on for everyone (online pause is local)",
  );
  const prow = await pauseRows(page);
  check(
    prow.map((r) => r.label).join() === "RESUME,OPTIONS,HOW TO PLAY,QUIT" && prow.every((r) => r.seen && r.fits),
    `online: RESUME / OPTIONS / HOW TO PLAY / QUIT, all on screen (${prow.map((r) => r.label + (r.under ? ` under ${r.under}` : "")).join(", ")})`,
  );
  // (no layout check: the screenshot itself stalls the lockstep, and the WAITING card comes up over everything)
  await shot(page, d, "63b-online-pause", 200, false);
  await pausePanels(page, "online");
  await tapRow(page, "Resume");
  check((await ev<string>(page, "rb.controls.touch.mode")) === "play", "RESUME: the controls are back");
  await page.touchscreen.tap(B("pause").x, B("pause").y);
  await sleep(500);
  await tapRow(page, "Quit");
  check(
    (await ev<string | null>(page, "fe.overlay")) === "pause" &&
      (await pauseRows(page)).some((r) => r.label === "REALLY QUIT?" && r.seen),
    "online: QUIT asks first (REALLY QUIT?)",
  );
  await tapRow(page, "Really quit?");
  await page.waitForFunction(() => (window as any).fe.current !== "match" && !(window as any).fe.overlay, null, {
    timeout: 10000,
  });
  const after = await ev<string>(page, "fe.current");
  check(after === "main" || after === "online", `online: a second tap leaves the battle (on "${after}")`);
  const ht = await ev<number>(host, "rb.world.tick");
  await sleep(500);
  check(
    (await ev<string>(host, "fe.current")) === "match" && (await ev<number>(host, "rb.world.tick")) > ht,
    "... and the host's battle goes on",
  );
  check(
    errors.length === 0 && herr.length === 0,
    `online: no page errors${[...errors, ...herr].length ? `: ${[...errors, ...herr].slice(0, 2).join(" | ")}` : ""}`,
  );
  await ctx.close();
  await hctx.close();
  // a phone hosts too: HOST A ROOM by a tap opens a room and goes on to the setup
  const h2 = await phone(browser, d);
  await h2.page.goto(`${BASE}/?menu=title${safeQ(d)}`);
  await screenIs(h2.page, "title", 90000);
  await h2.page.waitForFunction(() => !document.getElementById("boot"));
  await sleep(600);
  await h2.page.touchscreen.tap(d.w / 2, d.h / 2);
  await screenIs(h2.page, "main");
  await tap(h2.page, ".main-menu .rundown .r", "Online");
  await screenIs(h2.page, "online");
  await tap(h2.page, ".online-menu .rundown .r", "Host a room");
  await screenIs(h2.page, "setup", 20000);
  const room2 = await ev<string>(h2.page, "net.net.room");
  check(/^[A-Z]{4}$/.test(room2), `a phone hosts: room ${room2} opened by a tap`);
  await shot(h2.page, d, "64-online-phone-hosts", 1200);
  await h2.ctx.close();
}

async function perf(browser: Browser, d: Device) {
  const throttle = Number(opt("throttle", "4"));
  const arena = opt("arena", "melee");
  const { ctx, page, errors } = await phone(browser, d, {
    v: 2,
    settings: { quality: opt("quality", "mobile"), fullscreen: false, master: 0, sfx: 0, music: 0 },
  });
  // (the front end isn't up on a dev URL: &quality= applies the preset, as the options screen does)
  const stress = Number(opt("stress", "1"));
  await page.goto(
    `${BASE}/?players=1&bots=3&arena=${arena}&perf&quality=${opt("quality", "mobile")}&lazycars&touch${safeQ(d)}${opt("rules", "") ? `&rules=${opt("rules", "")}` : ""}`,
  );
  await page.waitForFunction(() => (window as any).rb?.world, null, { timeout: 90000 });
  await ev(page, "rb.arenaLoaded");
  check(
    (await ev<number>(page, "Math.max(rb.renderer.width / innerWidth, 0)")) <= 1.51,
    `${d.name} perf: at most 1.5 device px per CSS px`,
  );
  await page.touchscreen.tap(d.w * 0.3, d.h * 0.7);
  const cdp = await ctx.newCDPSession(page);
  if (throttle > 1) await cdp.send("Emulation.setCPUThrottlingRate", { rate: throttle });
  // the touch seat's car drives itself (a CPU driver's commands through the override), the controls stay up
  await ev(
    page,
    "(async () => { const m = await import('/src/sim/bot.ts'); const bot = m.botAutopilot(0, 0.7); const o = rb.override; Object.defineProperty(rb, 'override', { get: () => [bot(rb.world, 0), null, null, null] }); void o; })()",
  );
  await sleep(6000);
  // --stress=2: start at that render scale (4x the pixels: a GPU-bound phone) and watch the dynamic resolution
  // bring it down (trace: second:frames; `scale` is where it ended)
  if (stress !== 1) await ev(page, `(() => { rb.renderer.scale = ${stress}; })()`);
  const r = await page.evaluate(
    async (secs) => {
      const rb = (window as any).rb;
      const times: number[] = [];
      let last = performance.now();
      const t0 = last;
      let cpu = 0;
      await new Promise<void>((done) => {
        const f = (now: number) => {
          times.push(now - last);
          last = now;
          cpu += rb.cpuMs;
          if (now - t0 < secs * 1000) requestAnimationFrame(f);
          else done();
        };
        requestAnimationFrame(f);
      });
      const n = times.length;
      const trace: [number, number, number][] = [];
      for (let k = 0, i = 0, t = 0; i < n; k++) {
        let c = 0;
        for (; i < n && t < (k + 1) * 1000; i++) ((t += times[i]), c++);
        trace.push([k + 1, c, 0]);
      }
      times.sort((a, b) => a - b);
      const pct = (p: number) => times[Math.min(n - 1, Math.floor(n * p))];
      const mem = (performance as any).memory;
      return {
        fps: Math.round((n / secs) * 10) / 10,
        p50: +pct(0.5).toFixed(1),
        p90: +pct(0.9).toFixed(1),
        p99: +pct(0.99).toFixed(1),
        cpuMs: +(cpu / n).toFixed(1),
        px: `${rb.renderer.width}x${rb.renderer.height}`,
        scale: rb.renderer.scale,
        trace: trace.map((x) => x.slice(0, 2).join(":")).join(" "),
        calls: Math.round(rb.stats?.snapshot?.calls ?? 0),
        ktris: Math.round((rb.stats?.snapshot?.triangles ?? 0) / 1000),
        heapMB: mem ? Math.round(mem.usedJSHeapSize / 1e6) : -1,
        textures: rb.renderer.gl.info.memory.textures,
        touch: rb.controls.touch.mode,
      };
    },
    Number(opt("secs", "10")),
  );
  const texMB = await ev<number>(page, "__probe.gpu(0).texMB");
  log(
    `perf ${d.name} ${arena} cpu x${throttle}${SW ? " swiftshader" : ""}: ${JSON.stringify({ ...r, gpuTexMB: texMB })}`,
  );
  check(errors.length === 0, `${d.name} perf: no page errors${errors.length ? `: ${errors[0]}` : ""}`);
  await ctx.close();
  return { device: d.name, arena, throttle, ...r, gpuTexMB: texMB };
}

const browser = await launch();
try {
  if (what === "flow" || what === "all")
    for (const d of devices) await flow(browser, d).catch((e) => check(false, `${d.name}: ${String(e).slice(0, 300)}`));
  if (what === "online" || what === "all")
    await online(browser, devices[0]).catch((e) => check(false, `online: ${String(e).slice(0, 300)}`));
  if (what === "perf" || what === "all") {
    const rows = [];
    for (const d of devices) rows.push(await perf(browser, d));
    mkdirSync("runs/mobile", { recursive: true });
    writeFileSync(`runs/mobile/perf${SW ? "-sw" : ""}.json`, JSON.stringify(rows, null, 1));
  }
} finally {
  await browser.close();
}
if (Object.keys(targets).length) {
  // tap targets under 7 mm (38 CSS px on a phone) in either direction: the small ones, for the report
  const small = Object.entries(targets).flatMap(([dv, list]) =>
    list.filter((t) => Math.min(t.w, t.h) < 24).map((t) => `${dv}: ${t.what} ${t.w}x${t.h}`),
  );
  mkdirSync("runs/mobile", { recursive: true });
  writeFileSync("runs/mobile/targets.json", JSON.stringify(targets, null, 1));
  writeFileSync("runs/mobile/layout.json", JSON.stringify(layout, null, 1));
  writeFileSync("runs/mobile/taps.json", JSON.stringify(taps, null, 1));
  log(`tap targets under 24 CSS px: ${small.length ? small.join("; ") : "none"}`);
}
log(failures.length ? `MOBILE FAILED (${failures.length}):\n  ${failures.join("\n  ")}` : "mobile ok");
process.exitCode = failures.length ? 1 : 0;
