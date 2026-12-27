// The special skins in use (docs/cars.md "Special liveries"): a burst of a battle with the lights flashing, a wreck, and
// the car select with SPECIAL picked: specialshots [dir] [car,car,car,car] [arena] [special|special2] -> <dir>/burst.jpg, select.png
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { captureUrl, launchBrowser } from "./lib/capture.ts";

const [
  dir = "runs/liveries/special",
  cars = "interceptor,freighter,cabbie,hauler",
  arena = "plaza",
  livery = "special",
] = process.argv.slice(2);
mkdirSync(dir, { recursive: true });
const base = await captureUrl();
const browser = await launchBrowser();
const errs: string[] = [];
const watch = (p: import("playwright-core").Page) => {
  p.on("pageerror", (e) => errs.push(String(e)));
  p.on("console", (m) => m.type() === "error" && errs.push(m.text()));
};
const page = await browser.newPage({ viewport: { width: 1000, height: 1125 } });
watch(page);
await page.goto(
  `${base}/?players=2&field=4&arena=${arena}&cars=${cars}${process.env.EXTRA ?? `&livery=${Array(4).fill(livery)}&teams=1&team=0,1,0,1`}`,
);
await page.waitForFunction("window.rb?.world", null, { timeout: 120000 });
await page.evaluate("window.rb.arenaLoaded");
await page.evaluate(`(() => { const rb = window.rb; rb.clip = true;
  const idle = { steer:0, throttle:0, brake:0, pitch:0, handbrake:false, wings:false, fire:false, drop:false };
  rb.override = rb.world.cars.map(() => ({ ...idle, throttle: 0.5 })); rb.advance(0.8);
  rb.orbit = (i, a) => { const p = rb.world.cars[i].body.pos, c = rb.cams[i].cam;
    c.position.set(p.x + 6 * Math.sin(a), p.y + 2.2, p.z + 6 * Math.cos(a)); c.lookAt(p.x, p.y + 0.3, p.z); }; })()`);
const files: string[] = [];
for (let k = 0; k < 8; k++) {
  if (k === 6)
    await page.evaluate(`(() => { const w = window.rb.world; w.cars.forEach((c, i) => { c.safeUntil = 0;
      if (i < 2) w.kill(c, 1 - i, "missile"); }); window.rb.advance(0.4); })()`);
  await page.evaluate(
    `(() => { const rb = window.rb; rb.advance(0.1); rb.orbit(0, ${0.7 + k * 0.3}); rb.orbit(1, ${2.6 + k * 0.3}); })()`,
  );
  await page.waitForTimeout(120);
  const f = `${dir}/b${k}.png`;
  await page.screenshot({ path: f });
  files.push(f);
}
execFileSync("magick", [
  "montage",
  ...files,
  "-tile",
  "4x",
  "-geometry",
  "700x788+2+2",
  "-quality",
  "88",
  `${dir}/burst.jpg`,
]);
await page.close();

const menu = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
watch(menu);
await menu.addInitScript(`
  window.__pads = [0, 1, 2, 3].map((i) => ({ id: "Xbox 360 Controller (XInput STANDARD GAMEPAD) " + i, index: i,
    connected: true, mapping: "standard", axes: [0, 0, 0, 0], timestamp: 0,
    buttons: Array.from({ length: 17 }, () => ({ value: 0, pressed: false, touched: false })) }));
  navigator.getGamepads = () => window.__pads;`);
await menu.goto(`${base}/?menu=cars`);
await menu.waitForFunction("window.fe?.screens?.cars?.state", null, { timeout: 60000 });
await menu.waitForTimeout(3000);
for (const b of [1, 0])
  for (let i = 0; i < 4; i++) {
    const at = `Object.assign(window.__pads[${i}].buttons[0], { value: ${b}, pressed: ${!!b} })`;
    await menu.evaluate(at);
    await menu.waitForTimeout(150);
  }
await menu.evaluate(`(() => { const c = window.fe.screens.cars; const ids = ${JSON.stringify(cars)}.split(",");
  c.state.seats.forEach((s, i) => { s.joined = true; s.setup.car = ids[i]; s.setup.livery = ${JSON.stringify(livery)}; s.row = 8; });
  c.cols.forEach((x) => (x.key = "")); })()`);
await menu.waitForTimeout(6000);
await menu.screenshot({ path: `${dir}/select.png` });
await browser.close();
console.log(errs.length ? errs.slice(0, 8).join("\n") : "no page errors");
