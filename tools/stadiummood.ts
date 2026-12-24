// Stadium lighting looks (docs/handoff/mood-stadium.md): free cameras (name=x,y,z,atx,aty,atz[,fov]) plus the chase
// view and a 4-player frame after a few seconds of CPU battle, into runs/mood/stadium/<tag>/.
// Usage: node --experimental-transform-types tools/stadiummood.ts <tag> [cam ...] [--no4] [--t=secs] [--q=query]
import { captureUrl, launchBrowser } from "./lib/capture.ts";
import { mkdirSync } from "node:fs";

const RB = await captureUrl();
const tag = process.argv[2] ?? "now";
const extra = process.argv.find((a) => a.startsWith("--q="))?.slice(4) ?? "";
const t0 = Number(process.argv.find((a) => a.startsWith("--t="))?.slice(4) ?? 0.5);
const out = `runs/mood/stadium/${tag}`;
mkdirSync(out, { recursive: true });
const DEF: Record<string, string> = {
  chaseS: "0,3.2,-95,0,5,0,70",
  wallE: "80,3.2,0,112,5,10,70",
  bunker: "30,3.2,-30,0,3,0,70",
  deckN: "0,9,96,0,6,-40,70",
  corner: "-70,3.2,-70,-110,14,-110,70",
  low: "-40,2.4,40,60,6,-50,65",
  down: "0,60,-30,0,0,0,70",
  stands: "60,24,77,88,22.5,88,60",
  tower: "60,10,20,134,70,78,45",
  screen: "0,6,-60,0,62,150,40",
  orbit: `${Math.sin(0.6) * 141},59,${Math.cos(0.6) * 141},0,0,0,50`,
};
const cams = process.argv.slice(3).filter((a) => !a.startsWith("--"));
const list = (cams.length ? cams : Object.keys(DEF)).map((c) => {
  const [name, v] = c.includes("=") ? c.split("=") : [c, DEF[c]];
  const n = v.split(",").map(Number);
  return { name, p: n.slice(0, 3), at: n.slice(3, 6), fov: n[6] ?? 70 };
});
const browser = await launchBrowser({ executablePath: "/usr/bin/chromium", headless: true });
const errors: string[] = [];
async function open(players: number) {
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  await page.route("**/@vite/client", async (route) => {
    const res = await route.fetch();
    const body = (await res.text()).replace(
      /new WebSocket\(/g,
      "new (class { constructor() {} addEventListener() {} removeEventListener() {} send() {} close() {} })(",
    );
    await route.fulfill({ response: res, body });
  });
  await page.goto(`${RB}/?players=${players}&arena=stadium${extra ? "&" + extra : ""}`);
  await page.waitForFunction("window.rb?.world", null, { timeout: 90000 });
  await page.evaluate("window.rb.arenaLoaded");
  await page.evaluate(`(() => { const rb = window.rb; rb.clip = true; rb.advance(${t0}); })()`);
  return page;
}
const page = await open(1);
await page.evaluate(`window.rb.hud.canvas.style.display = "none"`);
for (const c of list) {
  await page.evaluate(`(() => {
    const rb = window.rb;
    const cam = rb.cams[0].cam.clone();
    cam.fov = ${c.fov}; cam.aspect = 1600 / 900; cam.near = 0.5; cam.far = 3000; cam.updateProjectionMatrix();
    cam.position.set(${c.p.join(",")}); cam.lookAt(${c.at.join(",")}); cam.updateMatrixWorld();
    rb.camera = () => [{ cam, rect: { x: 0, y: 0, w: rb.renderer.width, h: rb.renderer.height }, car: 0 }];
    rb.advance(0.05);
  })()`);
  await page.waitForTimeout(80);
  await page.screenshot({ path: `${out}/${c.name}.jpg`, type: "jpeg", quality: 88 });
}
if (!cams.length || process.argv.includes("--car")) {
  // car 0 from above its shoulder: the floodlight shadows on the ground
  await page.evaluate(`(() => {
    const rb = window.rb;
    const p = rb.world.cars[0].body.pos;
    const cam = rb.cams[0].cam.clone();
    cam.fov = 55; cam.aspect = 1600 / 900; cam.near = 0.5; cam.far = 3000; cam.updateProjectionMatrix();
    cam.position.set(p.x + 9, p.y + 8, p.z + 12); cam.lookAt(p.x, p.y, p.z - 2); cam.updateMatrixWorld();
    rb.camera = () => [{ cam, rect: { x: 0, y: 0, w: rb.renderer.width, h: rb.renderer.height }, car: 0 }];
    rb.advance(0.05);
  })()`);
  await page.waitForTimeout(80);
  await page.screenshot({ path: `${out}/car.jpg`, type: "jpeg", quality: 88 });
}
await page.close();
if (!process.argv.includes("--no4") && !cams.length) {
  const p4 = await open(4);
  await p4.evaluate(`(() => { const rb = window.rb; for (let i = 0; i < 60; i++) rb.advance(0.1); })()`);
  await p4.waitForTimeout(120);
  await p4.screenshot({ path: `${out}/four.jpg`, type: "jpeg", quality: 88 });
  await p4.close();
}
await browser.close();
if (errors.length) console.log("console:\n  " + [...new Set(errors)].slice(0, 8).join("\n  "));
console.log(out);
