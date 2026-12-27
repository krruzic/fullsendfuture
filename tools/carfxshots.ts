// Stills of the car effects: the team underglow, the invisible car in its own and in others' views, the shield bubble.
//   carfxshots <dir> [under|ghost|shield|menu ...] [--arenas=dungeon,tundra] [--quality=high] [--teams=1] [--cars=a,b,c,d]
// under: four cars in formation seen from behind (one view, then four); ghost: car 1 invisible in 2 and 4 views;
// shield: --cars from the side, the front and above, wings in and out.
import { mkdirSync } from "node:fs";
import { captureUrl, launchBrowser } from "./lib/capture.ts";
import { CAR_IDS } from "../src/sim/cars.ts";

const words = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const opt = (k: string, d: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const [dir = "runs/carfx/out", ...what] = words;
const arenas = opt("arenas", "dungeon,tundra").split(",");
const quality = opt("quality", "high");
const teams = opt("teams", "1");
const cars = opt("cars", "stomper,interceptor,hauler,pip");
const livery = opt("livery", "none,special,stripes,special");
mkdirSync(dir, { recursive: true });
const base = await captureUrl();
const browser = await launchBrowser();

async function open(arena: string, players: number, ids: string, extra = "", size = { width: 1600, height: 900 }) {
  const page = await browser.newPage({ viewport: size });
  page.on("pageerror", (e) => console.log("page error:", String(e)));
  page.on("console", (m) => (m.type() === "error" || /GL_|WebGL/.test(m.text())) && console.log("console:", m.text()));
  await page.goto(
    `${base}/?players=${players}&field=4&arena=${arena}&cars=${ids}&livery=${livery}&quality=${quality}&teams=${teams}${teams === "1" ? "&team=0,1,0,1" : ""}${extra}`,
  );
  await page.waitForFunction("window.rb?.world", null, { timeout: 120000 });
  await page.evaluate("window.rb.arenaLoaded");
  // cars 1-3 ahead of car 0 on its own floor, everyone idle
  await page.evaluate(`(() => { const rb = window.rb; rb.clip = true;
    const idle = { steer:0, throttle:0, brake:0, pitch:0, handbrake:false, wings:false, fire:false, drop:false };
    rb.override = rb.world.cars.map(() => ({ ...idle }));
    rb.wings = (on) => rb.override.forEach((o) => (o.wings = on));
    rb.line = (at) => { const w = rb.world, a = w.cars[0].body, W = w.arena.world;
      const f = { x: 2 * (a.q.x * a.q.z + a.q.w * a.q.y), z: 1 - 2 * (a.q.x * a.q.x + a.q.y * a.q.y) };
      const l = Math.hypot(f.x, f.z); f.x /= l; f.z /= l;
      w.cars.forEach((c, i) => { if (!i) return; const [ahead, side, yaw] = at[i - 1];
        const x = a.pos.x + f.x * ahead + f.z * side, z = a.pos.z + f.z * ahead - f.x * side;
        const hit = W.raycast({ x, y: a.pos.y + 1.5, z }, { x: 0, y: -1, z: 0 }, 6);
        if (!hit) return console.log("no floor for car", i);
        Object.assign(c.body.pos, { x, y: hit.point.y + 0.9, z });
        const h = Math.atan2(f.x, f.z) + yaw; Object.assign(c.body.q, { x: 0, y: Math.sin(h / 2), z: 0, w: Math.cos(h / 2) });
        Object.assign(c.body.vel, { x: 0, y: 0, z: 0 }); }); };
    rb.advance(0.4); rb.line([[9, -3.2, 0.5], [13, 2.2, -0.4], [24, -1, 1.3]]); rb.advance(0.8); })()`);
  await page.waitForTimeout(300);
  const shot = async (name: string) => {
    await page.waitForTimeout(150);
    await page.screenshot({ path: `${dir}/${name}.png` });
    console.log(`${dir}/${name}.png`);
  };
  return { page, shot };
}

if (what.includes("under"))
  for (const a of arenas)
    for (const n of opt("views", "1,4").split(",").map(Number)) {
      const { page, shot } = await open(a, n, cars);
      await shot(`under-${a}-${n}`);
      await page.close();
    }
if (what.includes("ghost"))
  for (const a of arenas)
    for (const n of opt("views", "2,4").split(",").map(Number)) {
      const { page, shot } = await open(a, n, cars);
      await page.evaluate(`(() => { const rb = window.rb, c = rb.world.cars[0]; c.weapon = "${opt("weapon", "missile")}"; c.ammo = 9;
        if (${opt("beam", "0")}) {
          // behind a pickup's beam, on fire, at speed
          const p = rb.world.pickups[${opt("beam", "1")} - 1].pos, b = c.body; Object.assign(b.pos, { x: p.x, y: p.y + 0.6, z: p.z - 11 });
          Object.assign(b.q, { x: 0, y: 0, z: 0, w: 1 }); Object.assign(b.vel, { x: 0, y: 0, z: 4 }); c.hp = c.T.car.hp * 0.15;
          rb.line([[14, 2, 0.5], [18, -3, 0], [40, 0, 0]]); }
        rb.world.cars[1].shieldUntil = rb.world.time + 99; ${opt("shield", "0") === "1" ? "c.shieldUntil = rb.world.time + 99;" : ""}
        c.invisUntil = rb.world.time + 99; rb.advance(${opt("fade", "0.6")}); })()`);
      await shot(`ghost-${a}-${n}`);
      await page.close();
    }
// CPU cars at play: ramps, banks, jumps and wrecks as they come
if (what.includes("live"))
  for (const a of arenas) {
    const { page, shot } = await open(a, 4, cars, "&watch");
    for (let k = 0; k < Number(opt("n", "3")); k++) {
      await page.evaluate("(() => { const rb = window.rb; rb.override = []; rb.advance(2.7); })()");
      await shot(`live-${a}-${k}`);
    }
    await page.close();
  }
if (what.includes("menu")) {
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  page.on("pageerror", (e) => console.log("page error:", String(e)));
  await page.addInitScript(`
    window.__pads = [0, 1, 2, 3].map((i) => ({ id: "Xbox 360 Controller (XInput STANDARD GAMEPAD) " + i, index: i,
      connected: true, mapping: "standard", axes: [0, 0, 0, 0], timestamp: 0,
      buttons: Array.from({ length: 17 }, () => ({ value: 0, pressed: false, touched: false })) }));
    navigator.getGamepads = () => window.__pads;`);
  await page.goto(`${base}/?menu=title`);
  await page.waitForFunction("window.fe?.screens?.cars", null, { timeout: 60000 });
  await page.waitForTimeout(4000);
  const tap = async (i: number) => {
    for (const b of [1, 0]) {
      await page.evaluate(`window.__pads[${i}].buttons[0] = { value: ${b}, pressed: ${!!b} }`);
      await page.waitForTimeout(100);
    }
  };
  await tap(0);
  await page.waitForTimeout(1200);
  await page.evaluate("fe.go('setup', 'rules')");
  await page.waitForTimeout(1200);
  await page.evaluate("fe.go('cars')");
  await page.waitForTimeout(1000);
  for (let i = 0; i < 4; i++)
    for (let t = 0; t < 12 && !(await page.evaluate(`fe.screens.cars.state.seats[${i}].joined`)); t++) await tap(i);
  for (const on of [true, false]) {
    await page.evaluate(`(() => { const c = window.fe.screens.cars, ids = ${JSON.stringify(cars)}.split(","); c.state.teams = ${on};
      c.state.seats.forEach((s, i) => { s.setup.car = ids[i]; s.setup.team = i % 2; s.setup.livery = i % 2 ? "special" : null; });
      c.cols.forEach((x) => (x.key = "")); })()`);
    await page.waitForTimeout(3000);
    console.log("joined", await page.evaluate("fe.current + fe.screens.cars.state.joined().length"));
    await page.screenshot({ path: `${dir}/menu-${on ? "teams" : "solo"}.png` });
  }
  await page.close();
}
if (what.includes("shield")) {
  const ids = cars === "all" ? CAR_IDS : cars.split(",");
  const weapon = opt("weapon", "missile");
  const { page, shot } = await open(arenas[0], 1, ids[0], "", { width: 700, height: 440 });
  await page.close();
  void shot;
  for (const id of ids) {
    const { page, shot } = await open(arenas[0], 1, `${id},pip,pip,pip`, "", { width: 700, height: 440 });
    for (const wings of opt("wings", "0,1").split(",")) {
      await page.evaluate(`(() => { const rb = window.rb, c = rb.world.cars[0]; c.weapon = "${weapon}"; c.ammo = 9;
        rb.line([[60, 0, 0], [60, 5, 0], [60, 10, 0]]);
        c.shieldUntil = rb.world.time + 99; rb.advance(0.9); if (${wings}) { c.body.pos.y += 9; rb.wings(true); rb.advance(0.6); } if (rb.hud.root) rb.hud.root.style.display = "none"; })()`);
      for (const [v, x, y, z] of [
        ["side", 8.5, 1.2, 0],
        ["front", 0, 1.2, 8.5],
        ["top", 0.01, 9, 0],
      ] as const) {
        await page.evaluate(`(() => { const rb = window.rb, b = rb.world.cars[0].body, cam = rb.cams[0].cam;
          const h = Math.atan2(2 * (b.q.w * b.q.y + b.q.x * b.q.z), 1 - 2 * (b.q.y * b.q.y + b.q.x * b.q.x)), s = Math.sin(h), k = Math.cos(h);
          cam.position.set(b.pos.x + ${x} * k + ${z} * s, b.pos.y + ${y}, b.pos.z - ${x} * s + ${z} * k); cam.lookAt(b.pos.x, b.pos.y, b.pos.z); })()`);
        await shot(`shield-${id}-${weapon}-${wings === "1" ? "open-" : ""}${v}`);
      }
      const fit = await page.evaluate(`(() => { const v = window.rb.carViews; if (!v.shieldFit) return null;
        const f = v.shieldFit(0, ${wings}); return [f.r.x, f.r.y, f.r.z, f.y, f.z].map((n) => +n.toFixed(2)); })()`);
      console.log(id, weapon, wings === "1" ? "wings" : "", JSON.stringify(fit));
    }
    await page.close();
  }
}
await browser.close();
