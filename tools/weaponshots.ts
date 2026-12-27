// Weapon review shots with the dev server running (:5230): headless Chromium into runs/weapons/.
//   weaponshots sheet     armoury.html: every weapon on the racer, monster truck, formula car and van (2 angles)
//   weaponshots mounts    every car with the longest weapons (gatling, ram, sonic), side and 3/4 rear
//   weaponshots pickups   the pickup models
//   weaponshots ram       the battering ram on all 13 noses: front, side, above (ram-front.png)
//   weaponshots rocket    the RPG on all 13 cars: side, rear, front (rocket.png)
//   weaponshots mine      the mine dropper on all 13 cars in a battle: the chase camera (quarter screens), 3/4 rear in
//                         the special skins, and a drop frame by frame (runs/minemount/sheet.jpg)
//   weaponshots anim      every weapon firing on the racer (frames, sheet, clip)
//   weaponshots icons [kinds]  public/icons/weapons/<kind>.png (256 px, clear background) for the HUD / menus
//   weaponshots game [kinds] [--cars=a,b,c,d]  a 4-player split screen in Stadium, everyone holding a weapon, firing: frames,
//                         a contact sheet and clip.mp4 (ffmpeg)
// `weaponshots` = node --experimental-transform-types --no-warnings tools/weaponshots.ts
import { type Page } from "playwright-core";
import { captureUrl, launchBrowser } from "./lib/capture.ts";
import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync } from "node:fs";

/** The capture server of this working tree (tools/lib/capture.ts), not the playtest server. */
const RB = await captureUrl();

const out = "runs/weapons";
mkdirSync(out, { recursive: true });
const browser = await launchBrowser({
  executablePath: "/usr/bin/chromium",
  headless: true,
  args: ["--use-angle=vulkan", "--enable-features=Vulkan", "--ignore-gpu-blocklist"],
});
const errs: string[] = [];
async function open(url: string, w = 1600, h = 900): Promise<Page> {
  const page = await browser.newPage({ viewport: { width: w, height: h } });
  page.on("pageerror", (e) => errs.push(String(e)));
  page.on("console", (m) => m.type() === "error" && errs.push(m.text()));
  await page.goto(`${RB}/${url}`);
  return page;
}
async function armoury(name: string, q: string, w: number, h: number, t = 0): Promise<string> {
  const page = await open(`armoury.html${q}`, w, h);
  await page.waitForFunction(() => (window as unknown as { armoury?: unknown }).armoury, null, { timeout: 30000 });
  await page.evaluate(() => (window as unknown as { armoury: { ready: Promise<void> } }).armoury.ready);
  if (t) await page.evaluate(`window.armoury.t(${t})`);
  await page.waitForTimeout(700);
  const f = `${out}/${name}.png`;
  await page.screenshot({ path: f });
  await page.close();
  return f;
}
const what = process.argv[2] ?? "sheet";
const shots: string[] = [];

if (what === "sheet") {
  const cars = "vortex,stomper,apex,freighter";
  shots.push(await armoury("sheet-front", `?cars=${cars}&yaw=35`, 2400, 1100));
  shots.push(await armoury("sheet-rear", `?cars=${cars}&yaw=200&elev=4.2`, 2400, 1100));
} else if (what === "mounts") {
  const all =
    "vortex,brawler,pip,interceptor,hauler,stomper,glider,sandstorm,freighter,inferno,monarch,apex,cabbie".split(",");
  for (const [n, yaw, elev] of [
    ["side", 90, 1.6],
    ["rear", 160, 4.4],
  ] as const) {
    const parts: string[] = [];
    for (let i = 0; i < all.length; i += 5) {
      const cars = all.slice(i, i + 5).join(",");
      parts.push(
        await armoury(
          `mounts-${n}-${i}`,
          `?cars=${cars}&weapons=gatling,ram,sonic,mine&yaw=${yaw}&elev=${elev}`,
          1600,
          1500,
        ),
      );
    }
    shots.push(...parts);
  }
} else if (what === "ram") {
  // the battering ram on every car's nose from the front, the side and above: runs/weapons/ram-front.png
  const all = "vortex,brawler,pip,interceptor,hauler,stomper,glider,sandstorm,freighter,inferno,monarch,apex,cabbie";
  const views: [string, string, number][] = [
    ["front", "cols=7&yaw=20&elev=1.8&dist=9", 700],
    ["side", "cols=5&yaw=90&elev=0.8&dist=11", 900],
    ["top", "cols=7&yaw=0&elev=11&dist=0.1", 700],
  ];
  const parts: string[] = [];
  for (const [n, q, h] of views) parts.push(await armoury(`ram-${n}`, `?cars=${all}&weapons=ram&${q}`, 2100, h));
  execFileSync("magick", [...parts, "-append", `${out}/ram-front.png`]);
  shots.push(`${out}/ram-front.png`);
} else if (what === "rocket") {
  // the RPG on all 13 cars from the side, 3/4 rear (the chase view) and 3/4 front: runs/weapons/rocket.png
  const all = "vortex,brawler,pip,interceptor,hauler,stomper,glider,sandstorm,freighter,inferno,monarch,apex,cabbie";
  const views: [string, string][] = [
    ["side", "yaw=90&elev=1.0&dist=11"],
    ["rear", "yaw=200&elev=4.2&dist=10"],
    ["front", "yaw=35&elev=2.6&dist=10"],
  ];
  const parts: string[] = [];
  for (const [n, q] of views)
    parts.push(await armoury(`rocket-${n}`, `?cars=${all}&weapons=rocket&cols=5&${q}`, 2000, 900));
  execFileSync("magick", [...parts, "-append", `${out}/rocket.png`]);
  shots.push(`${out}/rocket.png`);
} else if (what === "mine") {
  const dir = "runs/minemount";
  mkdirSync(dir, { recursive: true });
  const all = "vortex,brawler,pip,interceptor,hauler,stomper,glider,sandstorm,freighter,inferno,monarch,apex,cabbie";
  const ids = all.split(",");
  const battle = async (cars: string, extra = "") => {
    const page = await open(`?players=4&arena=plaza&cars=${cars}${extra}`, 1600, 900);
    await page.waitForFunction("window.rb?.world", null, { timeout: 60000 });
    await page.evaluate("window.rb.arenaLoaded");
    await page.evaluate(`(() => { const rb = window.rb, w = rb.world; rb.clip = true;
      const idle = { steer:0, throttle:0, brake:0, pitch:0, handbrake:false, wings:false, fire:false, drop:false };
      rb.override = w.cars.map(() => ({ ...idle, throttle: 0.6 })); rb.advance(1.2);
      w.cars.forEach((c) => { c.weapon = "mine"; c.ammo = 3; c.safeUntil = 0; }); rb.advance(0.5); })()`);
    return page;
  };
  const chase: string[] = [];
  const rear: string[] = [];
  for (let k = 0; k < ids.length; k += 4) {
    const four = [0, 1, 2, 3].map((i) => ids[(k + i) % ids.length]);
    const page = await battle(four.join(","), "&livery=special,special,special,special");
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${dir}/chase${k}.png` });
    await page.evaluate(`(() => { const rb = window.rb; rb.world.cars.forEach((car, i) => { const p = car.body.pos,
      f = car.body.q, h = Math.atan2(2 * (f.x * f.z + f.w * f.y), 1 - 2 * (f.x * f.x + f.y * f.y)) + Math.PI - 0.7;
      const c = rb.cams[i].cam; c.position.set(p.x + 4.6 * Math.sin(h), p.y + 1.1, p.z + 4.6 * Math.cos(h));
      c.lookAt(p.x, p.y, p.z); }); })()`);
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${dir}/rear${k}.png` });
    await page.close();
    four.forEach((_, i) => {
      if (k + i >= ids.length) return;
      for (const [n, list] of [
        ["chase", chase],
        ["rear", rear],
      ] as const) {
        const f = `${dir}/${n}-${ids[k + i]}.png`;
        const at = `500x320+${(i % 2) * 800 + (n === "rear" ? 200 : 150)}+${Math.floor(i / 2) * 450 + 130}`;
        execFileSync("magick", [`${dir}/${n}${k}.png`, "-crop", at, "+repage", f]);
        list.push(f);
      }
    });
  }
  // the three mines go: beside the tail (top right view), every 1/20 s for the first
  const page = await battle("vortex,brawler,monarch,cabbie");
  const strip: string[] = [];
  await page.evaluate("rb.override.forEach((o) => { o.fire = true; o.throttle = 0.2; })");
  for (let i = 0; i < 20; i++) {
    if (i) await page.evaluate(`rb.advance(${i < 12 ? 1 / 20 : 1 / 8}); 0`);
    await page.evaluate(`(() => { const rb = window.rb, car = rb.world.cars[1], p = car.body.pos, f = car.body.q;
      const h = Math.atan2(2 * (f.x * f.z + f.w * f.y), 1 - 2 * (f.x * f.x + f.y * f.y)) + Math.PI;
      const at = (d, s, y) => [p.x + d * Math.sin(h) + s * Math.cos(h), p.y + y, p.z + d * Math.cos(h) - s * Math.sin(h)];
      const c = rb.cams[1].cam; c.position.set(...at(6.4, 3.6, 1.5)); c.lookAt(...at(3.2, 0, -0.2)); })()`);
    await page.waitForTimeout(120);
    const f = `${dir}/drop${String(i).padStart(2, "0")}.png`;
    await page.screenshot({ path: f });
    execFileSync("magick", [f, "-crop", "500x290+950+80", "+repage", f]);
    strip.push(f);
  }
  const tile = (f: string[], cols: number, to: string) =>
    execFileSync("magick", ["montage", ...f, "-tile", `${cols}x`, "-geometry", "+3+3", "-background", "#111", to]);
  tile(chase, 5, `${dir}/a.png`);
  tile(rear, 5, `${dir}/b.png`);
  tile(strip, 5, `${dir}/c.png`);
  const parts = ["a", "b", "c"].map((n) => `${dir}/${n}.png`);
  execFileSync("magick", [...parts, "-append", "-quality", "88", `${dir}/sheet.jpg`]);
  shots.push(`${dir}/sheet.jpg`);
} else if (what === "anim") {
  // every weapon firing every 0.4 s on the racer (recoil, gatling spin, drum, pod / stack emptying, dish, ram)
  const page = await open("armoury.html?cars=vortex&yaw=150&elev=2.6&dist=6.5&fire", 2400, 420);
  await page.waitForFunction(() => (window as unknown as { armoury?: unknown }).armoury, null, { timeout: 30000 });
  await page.evaluate(() => (window as unknown as { armoury: { ready: Promise<void> } }).armoury.ready);
  const dir = `${out}/anim`;
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  for (let i = 0; i < 40; i++) {
    await page.screenshot({ path: `${dir}/f${String(i).padStart(3, "0")}.jpg`, quality: 85 });
    await page.waitForTimeout(60);
  }
  execFileSync("ffmpeg", [
    ...["-y", "-loglevel", "error", "-framerate", "12", "-i", `${dir}/f%03d.jpg`],
    ...["-pix_fmt", "yuv420p", "-vf", "scale=1920:-2", `${out}/anim-clip.mp4`],
  ]);
  const pick = [0, 3, 6, 9, 12, 15].map((i) => `${dir}/f${String(i).padStart(3, "0")}.jpg`);
  execFileSync("magick", [...pick, "-append", "-resize", "1800x", `${out}/anim-sheet.jpg`]);
  shots.push(`${out}/anim-sheet.jpg`, `${out}/anim-clip.mp4`);
} else if (what === "icons") {
  // a 256 px icon per pickup on a clear background for the HUD / menus: public/icons/weapons/<kind>.png
  const dir = "public/icons/weapons";
  mkdirSync(dir, { recursive: true });
  const kinds = process.argv[3] ?? "ram,gatling,grenade,missile,sonic,mine,plasma,rocket,repair,shield,invis";
  for (const k of kinds.split(",")) {
    const page = await open(`armoury.html?pickups&only=${k}&transparent&yaw=30&still`, 256, 256);
    await page.waitForFunction(() => (window as unknown as { armoury?: unknown }).armoury, null, { timeout: 30000 });
    await page.evaluate(() => (window as unknown as { armoury: { ready: Promise<void> } }).armoury.ready);
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${dir}/${k}.png`, omitBackground: true });
    await page.close();
    shots.push(`${dir}/${k}.png`);
  }
} else if (what === "pickups") {
  shots.push(await armoury("pickups", "?pickups&yaw=25", 1600, 1000));
} else if (what === "game") {
  const carsArg = process.argv.find((a) => a.startsWith("--cars="))?.slice(7) ?? "vortex,stomper,apex,freighter";
  const page = await open(`?players=4&arena=stadium&cars=${carsArg}&perf`, 1920, 1080);
  await page.waitForFunction(() => (window as unknown as { rb?: { world?: unknown } }).rb?.world, null, {
    timeout: 30000,
  });
  await page.evaluate(() => (window as unknown as { rb: { arenaLoaded: Promise<void> } }).rb.arenaLoaded);
  const kinds = process.argv[3]?.split(",") ?? ["gatling", "missile", "plasma", "rocket"];
  await page.evaluate(`(() => { const rb = window.rb; rb.clip = true; const w = rb.world; const kinds = ${JSON.stringify(kinds)};
    const idle = { steer:0, throttle:0, brake:0, pitch:0, handbrake:false, wings:false, fire:false, drop:false };
    rb.override = w.cars.map(() => ({ ...idle }));
    rb.advance(0.5);
    w.cars.forEach((c, i) => { c.weapon = kinds[i]; c.ammo = w.T.weapons[kinds[i]].ammo; c.safeUntil = 0; });
    rb.override = [{...idle, throttle:0.7, steer:0.15}, {...idle, throttle:0.6, steer:-0.2}, {...idle, throttle:0.7},
      {...idle, throttle:0.6, steer:0.3}];
    rb.advance(0.6); })()`);
  const dir = `${out}/game`;
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  for (let i = 0; i < 48; i++) {
    await page.evaluate(`(() => { const rb = window.rb; const f = ${i} % 8 < 5;
      rb.override.forEach((o) => (o.fire = f)); rb.advance(1 / 15); })()`);
    await page.screenshot({ path: `${dir}/f${String(i).padStart(3, "0")}.jpg`, quality: 85 });
  }
  execFileSync("ffmpeg", [
    "-y",
    "-loglevel",
    "error",
    "-framerate",
    "15",
    "-i",
    `${dir}/f%03d.jpg`,
    "-pix_fmt",
    "yuv420p",
    "-vf",
    "scale=1280:-2",
    `${out}/game-clip.mp4`,
  ]);
  const pick = [4, 12, 20, 28, 36, 44].map((i) => `${dir}/f${String(i).padStart(3, "0")}.jpg`);
  execFileSync("magick", ["montage", ...pick, "-tile", "2x3", "-geometry", "960x540+2+2", `${out}/game-sheet.jpg`]);
  shots.push(`${out}/game-sheet.jpg`, `${out}/game-clip.mp4`);
  console.log(JSON.stringify(await page.evaluate(() => (window as unknown as { rbPerf?: unknown }).rbPerf)));
}
console.log(shots.join("\n"));
if (errs.length) console.log("page errors:\n" + errs.slice(0, 10).join("\n"));
await browser.close();
