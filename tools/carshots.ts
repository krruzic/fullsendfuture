// Car review shots with the dev server running (:5230): headless Chromium screenshots into runs/cars/.
//   pnpm carshots showroom   showroom.html in 3 paint schemes x 2 angles, with liveries, and with big tyres
//   pnpm carshots game       a 4-player split screen (perf numbers printed)
//   pnpm carshots boom       an explosion sequence (P2 blown up by a missile: wheels flung) and a lost wheel
//   (env: CARS=vortex,hauler, OUT_DIR=runs/cars)
import { type Page } from "playwright-core";
import { captureUrl, launchBrowser } from "./lib/capture.ts";

/** The capture server of this working tree (tools/lib/capture.ts), not the playtest server. */
const RB = await captureUrl();
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";

const out = process.env.OUT_DIR ?? "runs/cars";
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
  await page.goto(`${process.env.PORT ? `http://localhost:${process.env.PORT}` : RB}/${url}`);
  return page;
}
const what = process.argv[2] ?? "showroom";

if (what === "showroom") {
  const shots: string[] = [];
  const runs: [string, string][] = [
    ["s0", "?scheme=0&yaw=35"],
    ["s1", "?scheme=1&yaw=145"],
    ["s2", "?scheme=2&yaw=-60&rims=1"],
    ["tyres", "?scheme=0&yaw=30&tyres=1.6&livery=none"],
    ["side", "?scheme=1&yaw=90&livery=flames"],
  ];
  for (const [name, q] of runs) {
    const page = await open(`showroom.html${q}`, 1800, 1000);
    await page.waitForFunction(() => (window as unknown as { showroom?: unknown }).showroom, null, { timeout: 30000 });
    await page.evaluate(() => (window as unknown as { showroom: { ready: Promise<void> } }).showroom.ready);
    await page.waitForTimeout(600);
    const f = `${out}/showroom-${name}.png`;
    await page.screenshot({ path: f });
    shots.push(f);
    await page.close();
  }
  console.log(shots.join("\n"));
} else if (what === "game") {
  const cars = process.env.CARS ? `&cars=${process.env.CARS}` : "";
  const parts = process.env.PARTS ? `&parts=${process.env.PARTS}` : "";
  const extra = process.env.EXTRA ?? "";
  const page = await open(`?players=4&perf&arena=${process.env.ARENA ?? "stadium"}${cars}${parts}${extra}`, 1920, 1080);
  await page.waitForFunction(() => (window as unknown as { rb?: { world?: unknown } }).rb?.world, null, {
    timeout: 120000,
  });
  await page.evaluate(() => (window as unknown as { rb: { arenaLoaded: Promise<void> } }).rb.arenaLoaded);
  await page.evaluate(`(() => { const rb = window.rb;
    rb.override = [{throttle:1,steer:0.2},{throttle:1,steer:-0.3},{throttle:0.8},{throttle:1,steer:0.5}]
      .map((c) => ({ steer:0, throttle:0, brake:0, pitch:0, handbrake:false, wings:false, fire:false, drop:false, ...c })); })()`);
  await page.waitForTimeout(3500);
  await page.screenshot({ path: `${out}/game4${process.env.TAG ?? ""}.png` });
  console.log(JSON.stringify(await page.evaluate(() => (window as unknown as { rbPerf?: unknown }).rbPerf)));
} else if (what === "boom") {
  // P2 (bottom view) at its spawn: a big hit knocks a wheel off (it drives on the hub), then it blows up
  const page = await open(`?players=2&cars=${process.env.CARS ?? "vortex,hauler"}&livery=flames,stripes`, 1200, 1000);
  await page.waitForFunction(() => (window as unknown as { rb?: { world?: unknown } }).rb?.world, null, {
    timeout: 30000,
  });
  await page.evaluate(() => (window as unknown as { rb: { arenaLoaded: Promise<void> } }).rb.arenaLoaded);
  await page.evaluate(`(() => { const rb = window.rb; rb.clip = true;
    const w = rb.world, a = w.cars[0].body, b = w.cars[1].body;
    const idle = { steer:0, throttle:0, brake:0, pitch:0, handbrake:false, wings:false, fire:false, drop:false };
    rb.override = [{...idle}, {...idle}]; rb.advance(1.0);
    rb.look = () => { const p = w.cars[1].body.pos, c = rb.cams[1].cam;
      c.position.set(p.x + 6.5, p.y + 2.6, p.z + 5.5); c.lookAt(p.x, p.y + 0.4, p.z); };
    w.cars[1].safeUntil = 0; w.cars[1].hp = 45;
    w.damage(w.cars[1], 22, 0, "rocket", { x: b.pos.x + 1, y: b.pos.y, z: b.pos.z + 1.5 }); })()`);
  const frames: string[] = [];
  const shot = async (n: number, js: string, dt: number) => {
    for (let i = 0; i < n; i++) {
      await page.evaluate(`(() => { const rb = window.rb; ${js}; rb.advance(${dt}); rb.look(); })()`);
      const f = `${out}/boom${String(frames.length).padStart(2, "0")}.png`;
      await page.screenshot({ path: f, clip: { x: 0, y: 500, width: 1200, height: 500 } });
      frames.push(f);
    }
  };
  await shot(4, "", 0.15);
  await shot(4, "rb.override[1] = { ...rb.override[1], throttle: 0.6, steer: 0.2 }", 0.35);
  await shot(
    8,
    "const w = rb.world; rb.override[1] = { ...rb.override[1], throttle: 0 }; if (w.cars[1].alive) w.kill(w.cars[1], 0, 'missile')",
    0.14,
  );
  execFileSync("magick", ["montage", ...frames, "-tile", "4x4", "-geometry", "480x200+2+2", `${out}/boom-sheet.jpg`]);
  console.log(`${out}/boom-sheet.jpg`);
} else if (what === "tyres") {
  // a car's front wheel from beside it, stopped and then accelerating (tread blur, no strobing): tyres <dir> <car>
  //   <tyre part> [tyre size] -> <dir>/<car>-<part>[-big].jpg (env CAM=rear: rear 3/4 low; PAINT, ARENA)
  const dir = process.argv[3] ?? "runs/tyres";
  const id = process.argv[4] ?? "vortex";
  const tyre = process.argv[5] ?? "stock";
  const size = process.argv[6] ?? "1";
  mkdirSync(dir, { recursive: true });
  const name = `${dir}/${id}-${tyre}${size !== "1" ? "-big" : ""}${process.env.CAM === "rear" ? "-rear" : ""}`;
  const page = await open(
    `?players=1&arena=${process.env.ARENA ?? "test"}&cars=${id}&parts=stock.auto.${tyre}.stock&tyres=${size}&rims=star-chrome&paint=${process.env.PAINT ?? "red-white-gunmetal"}`,
    800,
    600,
  );
  await page.waitForFunction(() => (window as unknown as { rb?: { world?: unknown } }).rb?.world, null, {
    timeout: 120000,
  });
  await page.evaluate(() => (window as unknown as { rb: { arenaLoaded: Promise<void> } }).rb.arenaLoaded);
  await page.evaluate(`(() => { const rb = window.rb; rb.clip = true; const b = rb.world.cars[0].body;
    const idle = { steer:0, throttle:0, brake:0, pitch:0, handbrake:false, wings:false, fire:false, drop:false };
    rb.override = [{...idle}]; rb.advance(1.0); rb.go = () => { rb.override = [{...idle, throttle: 1}]; };
    const rot = (q, v) => { const ix = q.w*v[0] + q.y*v[2] - q.z*v[1], iy = q.w*v[1] + q.z*v[0] - q.x*v[2],
      iz = q.w*v[2] + q.x*v[1] - q.y*v[0], iw = -q.x*v[0] - q.y*v[1] - q.z*v[2];
      return [ix*q.w + iw*-q.x + iy*-q.z - iz*-q.y, iy*q.w + iw*-q.y + iz*-q.x - ix*-q.z,
        iz*q.w + iw*-q.z + ix*-q.y - iy*-q.x]; };
    const w = rb.world.cars[0].T.car;
    rb.look = () => { const p = b.pos, c = rb.cams[0].cam, f = w.wheelFront, x = w.wheelX * ${size};
      const rear = ${process.env.CAM === "rear"};
      const o = rot(b.q, rear ? [2.6, 0.2, -4.4 - 0.5 * ${size}] : [x + 1.15 * ${size}, -0.2, f + 0.75 * ${size}]);
      const a = rot(b.q, rear ? [0, 0.1, -0.6] : [x, -0.5, f]);
      c.position.set(p.x + o[0], p.y + o[1], p.z + o[2]); c.lookAt(p.x + a[0], p.y + a[1], p.z + a[2]); }; })()`);
  const shots: string[] = [];
  for (const [n, secs] of [
    ["0", 0],
    ["1", 0.5],
    ["2", 0.6],
    ["3", 0.7],
  ] as [string, number][]) {
    await page.evaluate(`(() => { const rb = window.rb; rb.go(); rb.advance(${secs}); rb.look(); })()`);
    await page.waitForTimeout(250);
    const f = `${name}-${n}.png`;
    await page.screenshot({ path: f });
    shots.push(f);
  }
  await page.close();
  execFileSync("magick", [
    "montage",
    ...shots,
    "-tile",
    "4x1",
    "-geometry",
    "800x600+0+0",
    "-quality",
    "88",
    `${name}.jpg`,
  ]);
  console.log(`${name}.jpg`);
} else if (what === "wings") {
  // each car in the air with its wings: deploy steps (front 3/4) + open from behind / above: wings <dir> [ids] [tag]
  const dir = process.argv[3] ?? "runs/cars2/wings";
  const ids = (process.argv[4] ?? "").split(",").filter(Boolean);
  const tag = process.argv[5] ?? "";
  mkdirSync(dir, { recursive: true });
  const all = ids.length ? ids : (await import("../src/sim/cars.ts")).CAR_IDS;
  for (const id of all) {
    const shots: string[] = [];
    for (let tries = 3; tries > 0; tries--) {
      // other work can make vite reload the page mid-shot: try again
      shots.length = 0;
      try {
        const page = await open(`?players=1&arena=test&cars=${id}&paint=red-white-gunmetal`, 800, 600);
        await page.waitForFunction(() => (window as unknown as { rb?: { world?: unknown } }).rb?.world, null, {
          timeout: 120000,
        });
        await page.evaluate(() => (window as unknown as { rb: { arenaLoaded: Promise<void> } }).rb.arenaLoaded);
        await page.evaluate(`(() => { const rb = window.rb; rb.clip = true; const w = rb.world, b = w.cars[0].body;
            const idle = { steer:0, throttle:0, brake:0, pitch:0, handbrake:false, wings:false, fire:false, drop:false };
            rb.override = [{...idle}]; rb.advance(1.0);
            b.pos.y += 7; b.vel.x = b.vel.y = b.vel.z = 0; rb.override = [{...idle, wings:true}]; rb.advance(0.4);
            const rot = (q, v) => { const ix = q.w*v[0] + q.y*v[2] - q.z*v[1], iy = q.w*v[1] + q.z*v[0] - q.x*v[2],
              iz = q.w*v[2] + q.x*v[1] - q.y*v[0], iw = -q.x*v[0] - q.y*v[1] - q.z*v[2];
              return [ix*q.w + iw*-q.x + iy*-q.z - iz*-q.y, iy*q.w + iw*-q.y + iz*-q.x - ix*-q.z,
                iz*q.w + iw*-q.z + ix*-q.y - iy*-q.x]; };
            rb.look = (off, at) => { const p = b.pos, c = rb.cams[0].cam, o = rot(b.q, off), a = rot(b.q, at);
              c.position.set(p.x + o[0], p.y + o[1], p.z + o[2]); c.lookAt(p.x + a[0], p.y + a[1], p.z + a[2]); }; })()`);
        const views: [string, number, string][] = [
          ["d1", 0.2, "[3.3,1.5,3.6],[0.5,0,-0.3]"],
          ["d2", 0.45, "[3.3,1.5,3.6],[0.5,0,-0.3]"],
          ["d3", 0.7, "[3.3,1.5,3.6],[0.5,0,-0.3]"],
          ["open", 1, "[3.3,1.5,3.6],[0.5,0,-0.3]"],
          ["rear", 1, "[-2.6,3.0,-4.4],[0,0,-0.2]"],
        ];
        for (const [n, o, cam] of views) {
          await page.evaluate(
            `(() => { const rb = window.rb; rb.world.cars[0].body.wingsOpen = ${o}; rb.look(${cam}); })()`,
          );
          await page.waitForTimeout(250);
          const f = `${dir}/${id}-${n}${tag}.png`;
          await page.screenshot({ path: f });
          shots.push(f);
        }
        await page.close();
        tries = 0;
      } catch (e) {
        if (tries === 1) throw e;
      }
    }
    const row = `${dir}/${id}${tag}.jpg`;
    execFileSync("magick", ["montage", ...shots, "-tile", "5x1", "-geometry", "800x600+0+0", "-quality", "88", row]);
    console.log(row);
  }
} else if (what === "close") {
  // close-ups per car (one row: close, front 3/4, side, rear, top): close <dir> [id,id] [tag]; MODELS=models/x/
  const dir = process.argv[3] ?? "runs/cars2";
  const ids = (process.argv[4] ?? "").split(",").filter(Boolean);
  const tag = process.argv[5] ?? "";
  const models = process.env.MODELS ? `&models=${process.env.MODELS}` : "";
  mkdirSync(dir, { recursive: true });
  const all = ids.length ? ids : (await import("../src/sim/cars.ts")).CAR_IDS;
  for (const id of all) {
    const shots: string[] = [];
    for (const v of ["close", "front34", "side", "rear", "top"]) {
      const f = `${dir}/${id}-${v}${tag}.png`;
      for (let tries = 3; tries > 0; tries--) {
        // other work can make vite reload the page mid-shot: try again
        const page = await open(`showroom.html?only=${id}&yaw=0&livery=none&view=${v}&scheme=0${models}`, 900, 700);
        try {
          await page.waitForFunction(() => (window as unknown as { showroom?: unknown }).showroom, null, {
            timeout: 30000,
          });
          await page.evaluate(() => (window as unknown as { showroom: { ready: Promise<void> } }).showroom.ready);
          await page.waitForTimeout(400);
          await page.screenshot({ path: f });
          tries = 0;
        } catch (e) {
          if (tries === 1) throw e;
        }
        await page.close();
      }
      shots.push(f);
    }
    const row = `${dir}/${id}${tag}.jpg`;
    execFileSync("magick", ["montage", ...shots, "-tile", "5x1", "-geometry", "900x700+0+0", "-quality", "88", row]);
    console.log(row);
  }
}
if (errs.length) console.log("page errors:\n" + errs.slice(0, 10).join("\n"));
await browser.close();
