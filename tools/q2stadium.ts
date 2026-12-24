// Quality pass 2 looks for the Stadium (docs/handoff/quality2-stadium.md): free cameras (name=x,y,z,atx,aty,atz[,fov])
// into runs/quality2/stadium/<tag>/, with car 0 parked at --park=x,z (a shot from over its shoulder: the floodlight
// shadows in lit ground and in baked shade), the baked light printed at --probe=x,z;x,z, and --four (a 4-player frame
// after 6 s of CPU battle).
// Usage: node --experimental-transform-types tools/q2stadium.ts <tag> [cam ...] [--park=x,z] [--probe=...] [--four]
import { captureUrl, launchBrowser } from "./lib/capture.ts";
import { mkdirSync } from "node:fs";

const RB = await captureUrl();
const tag = process.argv[2] ?? "now";
const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const out = `runs/quality2/stadium/${tag}`;
mkdirSync(out, { recursive: true });
const DEF: Record<string, string> = {
  chaseS: "0,3.2,-95,0,5,0,70",
  wallE: "80,3.2,0,112,5,10,70",
  wallfoot: "60,2.2,-60,84,2,-84,65",
  corner: "-70,3.2,-70,-110,14,-110,70",
  kickB: "40,3.2,96,30,1,74,70",
  land: "70,5,10,96,0,-30,70",
  infE: "66,3.2,6,20,1,0,70",
  wreck: "18,2.6,26,30,1,17,60",
  tyres: "22,2.4,-40,30.6,0.8,-25.7,55",
  ringS: "-30,3.2,-80,0,1,-60,65",
  bunker: "30,3.2,-30,0,3,0,70",
  deckN: "0,9,96,0,6,-40,70",
  down: "0,60,-30,0,0,0,70",
  top: "0,150,-1,0,0,0,75",
  upE: "60,3.2,0,130,60,20,75",
  sky: "0,3,-40,-60,70,-90,75",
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
  await page.goto(`${RB}/?players=${players}&arena=stadium`);
  await page.waitForFunction("window.rb?.world", null, { timeout: 90000 });
  await page.evaluate("window.rb.arenaLoaded");
  await page.evaluate(`(() => { const rb = window.rb; rb.clip = true; rb.advance(0.5); })()`);
  return page;
}
const page = await open(1);
await page.evaluate(`window.rb.hud.canvas.style.display = "none"`);
const shot = async (name: string, p: number[], at: number[], fov: number) => {
  await page.evaluate(`(() => {
    const rb = window.rb;
    const cam = rb.cams[0].cam.clone();
    cam.fov = ${fov}; cam.aspect = 1600 / 900; cam.near = 0.5; cam.far = 3000; cam.updateProjectionMatrix();
    cam.position.set(${p.join(",")}); cam.lookAt(${at.join(",")}); cam.updateMatrixWorld();
    rb.camera = () => [{ cam, rect: { x: 0, y: 0, w: rb.renderer.width, h: rb.renderer.height }, car: 0 }];
    rb.advance(0.05);
  })()`);
  await page.waitForTimeout(80);
  await page.screenshot({ path: `${out}/${name}.jpg`, type: "jpeg", quality: 88 });
};
if (!arg("park")) for (const c of list) await shot(c.name, c.p, c.at, c.fov);
const probe = arg("probe");
if (probe)
  console.log(
    await page.evaluate(`(() => { const lm = window.rb.arenaFx.lightmap; const c = window.rb.arenaFx.mesh.material.uniforms.tint?.value?.clone?.() ?? { r: 0, g: 0, b: 0, setRGB(r, g, b) { this.r = r; this.g = g; this.b = b; return this; } };
      return ${JSON.stringify(probe)}.split(";").map((s) => { const [x, z] = s.split(",").map(Number);
        const l = lm.lightAt({ x, y: 1, z }, c); return s + ": " + (l ? (l.r * 0.3 + l.g * 0.6 + l.b * 0.1).toFixed(3) : "none"); }).join("\\n"); })()`),
  );
for (const [k, park] of (arg("park") ?? "").split(";").filter(Boolean).entries()) {
  const [x, z] = park.split(",").map(Number);
  await page.evaluate(`(() => { const rb = window.rb; const b = rb.world.cars[0].body;
    b.pos.x = ${x}; b.pos.z = ${z}; b.pos.y = 1.0; b.vel.x = b.vel.y = b.vel.z = 0; for (let i = 0; i < 20; i++) rb.advance(0.05); })()`);
  await shot(`park${k}`, [x + 9, 9, z + 12], [x, 0.5, z - 2], 55);
  // (cameras given with --park are shot after each parking, relative to the car)
  if (cams.length)
    for (const c of list)
      await shot(`${c.name}-p${k}`, [x + c.p[0], c.p[1], z + c.p[2]], [x + c.at[0], c.at[1], z + c.at[2]], c.fov);
}
await page.close();
if (process.argv.includes("--four")) {
  const p4 = await open(4);
  await p4.evaluate(`(() => { const rb = window.rb; for (let i = 0; i < 60; i++) rb.advance(0.1); })()`);
  await p4.waitForTimeout(120);
  await p4.screenshot({ path: `${out}/four.jpg`, type: "jpeg", quality: 88 });
  await p4.close();
}
await browser.close();
if (errors.length) console.log("console:\n  " + [...new Set(errors)].slice(0, 8).join("\n  "));
console.log(out);
