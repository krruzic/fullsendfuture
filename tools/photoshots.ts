// Photographs taken with photo mode (src/app/photo.ts), through the pause menu with real keys, in battles between CPU
// cars: per arena a battle runs until something happens, is paused, stepped on, framed and photographed; the pictures and
// the mode's own screen (desktop, a phone, online's still) go to runs/photomode/.
// Usage: node --experimental-transform-types tools/photoshots.ts [plan ...] [--ui] [--out=runs/photomode]
import { launchBrowser, captureUrl } from "./lib/capture.ts";
import { mkdirSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import type { Page } from "playwright-core";

interface Plan {
  arena: string;
  seed: number;
  hour?: number;
  /** Seconds of battle first; then the first of these events; then this much longer. */
  after: number;
  on: string;
  more: number;
  /** In the page, with `m` the mode: frames it. */
  frame: string;
}
/** Round the car of the event: degrees off its nose, pitch, metres, look height, field of view; from the first side with
 * room for it. */
const round = (deg: number, pitch: number, dist: number, rise: number, fov: number) =>
  `const at = rb.carViews.views[who].root, q = at.quaternion; const yaw = Math.atan2(2*(q.x*q.z+q.w*q.y), 1-2*(q.x*q.x+q.y*q.y));
   for (const more of [0, 25, -25, 50, -50, 80, -80, 120, -120, 180]) {
     m.cam.round = who; m.cam.yaw = yaw + (${deg} + more) * Math.PI / 180; m.cam.pitch = ${pitch}; m.cam.dist = ${dist}; m.cam.rise = ${rise}; m.cam.fov = ${fov};
     m.cam.fly({right:0,up:0,ahead:0,yaw:0,pitch:0,roll:0});
     if (m.cam.pos.distanceTo(at.position) > ${dist} * 0.9) break;
   }`;
const tilt = (r: number) => `m.cam.fly({right:0,up:0,ahead:0,yaw:0,pitch:0,roll:${r}});`;
const PLANS: Record<string, Plan> = {
  boom: {
    arena: "downtown",
    seed: 5,
    hour: 18.1,
    after: 14,
    on: "car",
    more: 0.3,
    frame: `${round(60, 0.06, 15, 1.2, 40)} m.look.stop = 2; m.look.film = 4; m.look.vignette = 0.35; m.look.beams = false; m.look.ev = 0.6;`,
  },
  wings: {
    arena: "hirise",
    seed: 9,
    hour: 19,
    after: 8,
    on: "wings",
    more: 0.55,
    frame: `${round(28, 0.12, 7.5, 0.2, 44)} m.look.stop = 3; m.look.film = 2; m.look.vignette = 0.3; ${tilt(-0.12)}`,
  },
  noir: {
    arena: "dungeon",
    seed: 3,
    after: 10,
    on: "fire",
    more: 0.05,
    frame: `${round(38, 0.04, 7, 0.1, 40)} m.look.stop = 3; m.look.film = 3; m.look.vignette = 0.5; m.look.ev = 1; m.look.beams = false;`,
  },
  snow: {
    arena: "tundra",
    seed: 4,
    after: 9,
    on: "wings",
    more: 0.5,
    frame: `m.setHour(6.75); ${round(150, 0.08, 8, 0.2, 42)} m.look.stop = 2; m.look.vignette = 0.25; m.look.frame = "live"; m.look.beams = false;`,
  },
  clay: {
    arena: "stadium",
    seed: 8,
    hour: 13,
    after: 7,
    on: "crash",
    more: 0.15,
    frame: `${round(140, -0.12, 8, 0.4, 42)} m.look.stop = 2; m.look.film = 1; m.look.frame = "logo"; m.look.beams = false;`,
  },
  plaza: {
    arena: "plaza",
    seed: 6,
    after: 12,
    on: "car",
    more: 0.3,
    frame: `m.setHour(17.75); ${round(35, 0.05, 13, 1.6, 44)} m.look.stop = 2; m.look.vignette = 0.3; m.look.beams = false; m.look.ev = 0.4;`,
  },
  road: {
    arena: "roadkill",
    seed: 12,
    hour: 6.6,
    after: 10,
    on: "wings",
    more: 0.6,
    frame: `${round(35, 0.1, 7.5, 0.2, 42)} m.look.stop = 3; m.look.film = 4; m.look.vignette = 0.3; m.look.beams = false; ${tilt(0.1)}`,
  },
};

const args = process.argv.slice(2);
const names = args.filter((a) => !a.startsWith("--"));
const out = args.find((a) => a.startsWith("--out="))?.slice(6) ?? "runs/photomode";
mkdirSync(out, { recursive: true });
const RB = await captureUrl();
const browser = await launchBrowser({ args: ["--autoplay-policy=no-user-gesture-required"] });
const js = <T>(p: Page, code: string) =>
  p.evaluate(`(async () => { const fe = window.fe, rb = window.rb; ${code} })()`) as Promise<T>;

async function battle(p: Page, P: Plan, keys = true, sit?: () => Promise<void>): Promise<void> {
  p.on("pageerror", (e) => console.log("pageerror", e.message));
  p.on("console", (m) => m.type() === "error" && console.log("console", m.text()));
  await p.goto(`${RB}/?watch&arena=${P.arena}&seed=${P.seed}${P.hour === undefined ? "" : `&hour=${P.hour}`}`);
  await p.waitForFunction("window.fe?.current === 'match' && window.rb?.world", null, {
    timeout: 180000,
    polling: 200,
  });
  // (nobody is seated in a battle to watch: the first press takes a seat and pauses, the second resumes)
  if (keys) {
    await p.waitForTimeout(500);
    await p.keyboard.press("Enter");
    await p.waitForFunction("window.fe.overlay === 'pause'", null, { timeout: 10000 });
    await p.waitForTimeout(300);
    await p.keyboard.press("Enter");
    await p.waitForFunction("!window.fe.overlay", null, { timeout: 10000 });
  }
  await sit?.();
  // until it happens, a moment longer, and paused
  await js(
    p,
    `
    const w = rb.world, t0 = w.time;
    window.who = -1;
    const was = rb.onStep;
    let at = 0;
    await new Promise((done) => {
      rb.onStep = (world, ev) => {
        was?.(world, ev);
        if (!at && world.time - t0 > ${P.after}) for (const [i, e] of ev.entries()) {
          const hit = "${P.on}" === "car" ? e.type === "explode" && e.kind === "car" : e.type === "${P.on}" && (e.type !== "wings" || e.open);
          if (!hit) continue;
          const k = ev.find((x) => x.type === "kill");
          window.who = e.car ?? k?.victim ?? 0;
          at = world.time;
          break;
        }
        if ((at && world.time - at >= ${P.more}) || world.time - t0 > 90) { rb.onStep = was; if (window.who < 0) window.who = 0; fe.openPause(0); done(); }
      };
    });`,
  );
  await p.waitForTimeout(500);
}
async function enter(p: Page, key: boolean): Promise<void> {
  if (key) {
    await p.keyboard.press("ArrowDown");
    await p.waitForTimeout(150);
    await p.keyboard.press("Enter");
  } else await p.locator(".pz-r", { hasText: "Photo mode" }).tap();
  await p.waitForFunction("!!window.fe.screens.pause.photo", null, { timeout: 30000 });
  await p.waitForTimeout(1500);
}
const HASH = `const h = JSON.stringify([rb.world.hash(), rb.world.time]);`;

for (const n of names.length ? names : args.includes("--ui") ? [] : Object.keys(PLANS)) {
  const P = PLANS[n];
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  await battle(page, P);
  const before = await js<string>(page, `${HASH} return h;`);
  if (n === names[0] || !names.length) await page.screenshot({ path: `${out}/ui-pause.png` });
  await enter(page, true);
  await js(page, `const m = fe.screens.pause.photo.mode; const who = window.who; m.step(3); ${P.frame}`);
  await page.waitForTimeout(3500);
  await page.screenshot({ path: `${out}/ui-${n}.png` });
  const t = Date.now();
  const r = await js<{ w: number; h: number; data: string } | null>(
    page,
    `
    const s = await fe.screens.pause.photo.mode.shoot();
    if (!s) return null;
    const data = await new Promise((d) => { const f = new FileReader(); f.onload = () => d(f.result.split(",")[1]); f.readAsDataURL(s.blob); });
    return { w: s.w, h: s.h, data };`,
  );
  if (r) {
    writeFileSync(`${out}/${n}.png`, Buffer.from(r.data, "base64"));
    execFileSync("ffmpeg", [
      "-y",
      "-loglevel",
      "error",
      "-i",
      `${out}/${n}.png`,
      "-vf",
      "scale=1600:-1",
      "-q:v",
      "3",
      `${out}/${n}-small.jpg`,
    ]);
  }
  console.log(n, r ? `${r.w} x ${r.h}, ${Date.now() - t} ms` : "NO PICTURE");
  await page.keyboard.press("Backspace");
  await page.waitForTimeout(500);
  const after = await js<string>(page, `${HASH} return h;`);
  const back = await js<boolean>(page, `return fe.overlay === "pause" && !rb.photo && rb.paused;`);
  console.log(
    n,
    before === after ? "the battle is as it was" : `CHANGED ${before} ${after}`,
    back ? "" : "NOT BACK IN THE MENU",
  );
  await page.keyboard.press("Backspace");
  await page.waitForTimeout(700);
  console.log(n, "resumed:", await js(page, `return !fe.overlay && !rb.paused && rb.world.time;`));
  if (n === names[0] || !names.length) await page.screenshot({ path: `${out}/ui-resumed.png` });
  await page.close();
}

if (args.includes("--ui")) {
  // a phone
  const ctx = await browser.newContext({
    viewport: { width: 844, height: 390 },
    deviceScaleFactor: 3,
    isMobile: true,
    hasTouch: true,
  });
  const p = await ctx.newPage();
  await battle(p, PLANS.clay, false);
  await p.screenshot({ path: `${out}/ui-phone-pause.png` });
  await enter(p, false);
  await p.screenshot({ path: `${out}/ui-phone.png` });
  await p.locator(".ph-b.set").tap();
  await p.waitForTimeout(300);
  await p.screenshot({ path: `${out}/ui-phone-panel.png` });
  await p.locator(".ph-b.set").tap();
  await p.locator(".ph-b.shut").tap();
  await p.waitForFunction("document.querySelector('.ph-card.on')", null, { timeout: 60000 });
  await p.waitForTimeout(400);
  await p.screenshot({ path: `${out}/ui-phone-card.png` });
  console.log("phone:", await p.locator(".ph-card span").textContent());
  await ctx.close();
  // a pad: every hint its own glyph, the stick flies, B goes back to the menu and no further
  const g = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  await g.addInitScript(`window.__pad = { id: "Xbox 360 Controller (XInput STANDARD GAMEPAD)", index: 0, connected: true, mapping: "standard",
    axes: [0, 0, 0, 0], timestamp: 0, buttons: Array.from({ length: 17 }, () => ({ value: 0, pressed: false, touched: false })) };
    navigator.getGamepads = () => [window.__pad];`);
  const press = async (b: number) => {
    await g.evaluate(`window.__pad.buttons[${b}] = { value: 1, pressed: true, touched: true }`);
    await g.waitForTimeout(100);
    await g.evaluate(`window.__pad.buttons[${b}] = { value: 0, pressed: false, touched: false }`);
    await g.waitForTimeout(250);
  };
  await battle(g, PLANS.wings, false, async () => {
    await press(9);
    await press(9);
  });
  await press(13);
  await press(0);
  await g.waitForFunction("!!window.fe.screens.pause.photo", null, { timeout: 30000 });
  await g.waitForTimeout(1000);
  const where = `return fe.screens.pause.photo.mode.cam.pos.toArray().map((x) => +x.toFixed(2));`;
  const p0 = await js<number[]>(g, where);
  await g.evaluate("window.__pad.axes = [0.6, -0.8, 0.3, 0]");
  await g.waitForTimeout(600);
  await g.evaluate("window.__pad.axes = [0, 0, 0, 0]");
  await g.waitForTimeout(900);
  console.log("pad: flew from", p0.join(), "to", (await js<number[]>(g, where)).join());
  await g.screenshot({ path: `${out}/ui-pad.png` });
  await press(1);
  console.log("pad: B", await js(g, `return { menu: fe.overlay, photo: !!rb.photo, paused: rb.paused };`));
  await g.close();
  // online: the battle runs on underneath (no room: the game's own ticks stand in for the lockstep)
  const q = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  await battle(q, PLANS.clay);
  await js(
    q,
    `rb.paused = false; rb.net = { alpha: 1, update() { rb.tick(); } };
    Object.defineProperty(fe.screens.pause, "online", { get: () => true }); fe.screens.pause.open("main");`,
  );
  await enter(q, true);
  const pose = `return [rb.world.time, rb.carViews.views.map((v) => v.root.position.toArray().map((x) => x.toFixed(3)).join()).join(" ")];`;
  const [t0, a] = await js<[number, string]>(q, pose);
  await q.screenshot({ path: `${out}/ui-online.png` });
  await q.waitForTimeout(4000);
  const [t1, b] = await js<[number, string]>(q, pose);
  console.log("online: the battle went on", (t1 - t0).toFixed(1), "s; the still", a === b ? "stood" : "MOVED");
  await q.keyboard.press("Escape");
  await q.waitForTimeout(800);
  await q.screenshot({ path: `${out}/ui-online-back.png` });
  await q.close();
}
await browser.close();
