// Texture review stills (docs/handoff/textures3.md): for each arena fixed cameras inside and out of bounds, into
// runs/tex3/<arena>/<tag>-<name>.jpg; one browser for the whole list.
// Usage: node --experimental-transform-types tools/tex3shots.ts <tag> <arena[,arena]|all> [cam ...] [--q=query] [name:x,y,z,ax,ay,az[,fov]]
import { captureUrl, launchBrowser } from "./lib/capture.ts";
import { mkdirSync } from "node:fs";

const CAMS: Record<string, Record<string, number[]>> = {
  stadium: {
    floor: [-60, 3, -40, 40, 6, 40, 70],
    wall: [70, 3, 40, 112, 6, 60, 65],
    bunker: [30, 3.2, -30, 0, 3, 0, 70],
    under: [84, 2.4, -30, 74, 3, 20, 75],
    stands: [0, 14, 0, 140, 30, 60, 60],
    rim: [0, 40, 0, -160, 50, -120, 60],
    bowl: [40, 12, 60, 80, 34, 118, 35],
    orbit: [80, 59, 116, 0, 0, 0, 50],
    back: [230, 60, 230, 0, 20, 0, 60],
  },
  melee: {
    hall: [-92, 9, -60, 30, 3, 30, 68],
    roof: [-40, 3, 0, 40, 26, 10, 80],
    jet: [-24, 2.6, -30, -60, 4, -5, 65],
    mezz: [-60, 2.6, 56, 40, 2.5, 62, 65],
    door: [40, 6, 0, 140, 8, 0, 65],
    apron: [150, 14, 60, 260, 4, -60, 65],
    outside: [220, 50, 180, 0, 10, 0, 60],
    field: [160, 10, 150, 330, 20, 250, 50],
    skin: [150, 12, 110, 96, 14, 60, 60],
    orbit: [100, 90, 146, 0, 0, 0, 55],
  },
  tundra: {
    floorN: [-20, 2.6, -50, 10, 6, 80, 65],
    river: [20, -1.2, 0, -90, 0, 0, 65],
    station: [-70, 2.6, 40, -100, 4, 58, 65],
    rig: [40, 3, 40, 70, 8, 70, 70],
    airW: [60, 26, 0, -260, 20, -60, 60],
    airE: [-40, 26, 0, 300, 10, 60, 60],
    lodge: [-150, 34, -40, -260, 20, 40, 60],
    hills: [0, 20, -70, 40, 30, -300, 35],
    peak: [-90, 14, 0, -330, 90, -20, 40],
    orbit: [80, 62, 116, 0, 0, 0, 55],
  },
  atomic: {
    air: [40, 34, 100, 0, -6, 0, 62],
    rim: [30, 3, 12, 0, -6, 0, 70],
    wall: [40, 2.2, 84, 88, 5, 100, 70],
    tower: [44, 2.2, 52, 69, 14, 69, 72],
    pump: [10, 2.6, 60, 0, 3, 90, 70],
    airN: [0, 30, 40, 0, 20, -245, 60],
    airE: [-40, 30, 0, 245, 10, -40, 60],
    plant: [0, 18, -90, 20, 14, -245, 45],
    towers: [-90, 20, 60, -250, 40, 330, 45],
    orbit: [-30, 62, 126, 0, 0, 0, 55],
  },
  downtown: {
    north: [35, 2.5, -122, 36, 3, -60, 65],
    garage: [28, 2.5, -115, 0, 3, -90, 65],
    square: [-30, 10.5, -30, 0, 11, 6, 65],
    top: [0, 18.5, 122, 0, 14, 0, 65],
    airN: [0, 40, 60, 0, 25, -260, 60],
    airW: [40, 44, 0, -260, 20, 40, 60],
    airS: [0, 44, -40, 60, 30, 260, 60],
    roofs: [-60, 48, 60, -130, 24, 70, 60],
    el: [-40, 24, 120, 20, 24, 190, 50],
    orbit: [92, 80, 134, 0, 6, 0, 55],
  },
  plaza: {
    lotSW: [-70, 2.6, -70, 0, 6, 0, 65],
    deck: [-2, 7.6, 16, -26, 6.5, 35, 65],
    tower: [50, 2.6, -22, 88, 14, -80, 65],
    carpark: [-58, 2.6, 62, -100, 2.5, 90, 65],
    tunnel: [-60, 2.2, 0, 40, 2, 0, 70],
    airN: [0, 32, 20, 0, 16, -240, 60],
    airW: [40, 34, 0, -240, 10, 30, 60],
    galleria: [0, 24, 60, 0, 10, 140, 60],
    street: [100, 30, 0, 126, 0, 60, 65],
    orbit: [90, 74, 130, 0, 0, 0, 55],
  },
  roadkill: {
    gas: [-40, 2.6, 18, -40, 4, 50, 65],
    underVia: [-70, 2.6, 0, 20, 5, 0, 70],
    viaduct: [-80, 10.6, 0, 20, 10, 0, 65],
    crane: [10, 2.6, -40, 50, 16, -70, 70],
    airN: [0, 36, 40, 60, 20, -260, 60],
    airE: [-40, 36, 0, 300, 20, -40, 60],
    airW: [40, 40, 0, -260, 10, 60, 60],
    yards: [100, 24, 40, 170, 0, 60, 65],
    freeway: [100, 22, -110, 179, 30, -190, 55],
    canopy: [-60, 14, 30, -40, 4, 62, 60],
    orbit: [84, 72, 122, 0, 0, 0, 55],
  },
  dungeon: {
    hallS: [-20, 2.6, -50, 10, 4, 0, 65],
    wide: [70, 14, -52, -30, 2, 20, 75],
    colonnade: [-69, 2.6, -14, -68, 3, 30, 70],
    chasm: [18, 2.6, -14, -20, -6, 2, 70],
    vault: [0, 3, 40, 10, 26, -10, 80],
    gallery: [40, 9, 66, -40, 9, 62, 70],
  },
  hirise: {
    p1: [30, 2.4, 30, -30, 1.5, 10, 75],
    p2: [40, 10.4, -4, 66, 10, 24, 75],
    p3: [-10, 18.4, -30, 40, 19, 30, 75],
    roof: [30, 26.4, 30, -30, 25.5, 10, 75],
    airW: [-20, 34, 0, -200, 0, 20, 65],
    airE: [20, 36, 0, 200, 10, -40, 65],
    airS: [0, 36, 10, 40, 0, 200, 65],
    airN: [0, 36, -10, -20, 0, -200, 65],
    street: [-60, 40, 60, -110, -8, 110, 60],
    flats: [0, 28, 50, 0, 20, 110, 60],
    road: [-70, 30, 20, -110, -40, 20, 60],
    orbit: [-90, 70, -38, 0, 14, 0, 55],
  },
};
const [tag = "now", which = "all", ...rest] = process.argv.slice(2);
const list = which === "all" ? Object.keys(CAMS) : which.split(",");
const q = rest.find((a) => a.startsWith("--q="))?.slice(4) ?? "";
const free = rest.filter((a) => a.includes(":"));
const only = rest.filter((a) => !a.startsWith("--") && !a.includes(":"));
const want = (n: string) => (!only.length && !free.length && n !== "chase" && n !== "split") || only.includes(n);
const RB = await captureUrl();
const browser = await launchBrowser({ executablePath: "/usr/bin/chromium", headless: true });
const errors = new Set<string>();
async function open(arena: string, players: number, w: number, h: number) {
  const page = await browser.newPage({ viewport: { width: w, height: h } });
  page.on("pageerror", (e) => errors.add(String(e)));
  page.on("console", (m) => m.type() === "error" && errors.add(m.text().slice(0, 1500)));
  await page.goto(`${RB}/?players=${players}&arena=${arena}${q ? "&" + q : ""}`);
  await page.waitForFunction("window.rb?.world", null, { timeout: 90000 });
  await page.evaluate("window.rb.arenaLoaded");
  await page.evaluate(`(() => {
    const rb = window.rb; rb.clip = true;
    const base = { steer: 0, throttle: 1, brake: 0, pitch: 0, handbrake: false, wings: false, fire: false, drop: false };
    [0.1, -0.2, 0.3, 0].forEach((s, i) => (rb.override[i] = { ...base, steer: s }));
    rb.advance(2);
  })()`);
  return page;
}
for (const arena of list) {
  const out = `runs/tex3/${arena}`;
  mkdirSync(out, { recursive: true });
  const cams = Object.entries(CAMS[arena]).filter(([n]) => want(n));
  for (const f of free)
    // name:x,y,z,ax,ay,az[,fov]
    cams.push([f.split(":")[0], f.split(":")[1].split(",").map(Number)]);
  if (cams.length || want("chase")) {
    const page = await open(arena, 1, 1600, 900);
    if (want("chase")) {
      await page.waitForTimeout(120);
      await page.screenshot({ path: `${out}/${tag}-chase.jpg`, type: "jpeg", quality: 90 });
    }
    await page.evaluate(`window.rb.hud.canvas.style.display = "none"`);
    for (const [name, v] of cams) {
      await page.evaluate(`(() => {
        const rb = window.rb, cam = rb.cams[0].cam.clone();
        cam.fov = ${v[6] ?? 65}; cam.aspect = 16 / 9; cam.near = 0.3; cam.far = 2400; cam.updateProjectionMatrix();
        cam.position.set(${v.slice(0, 3)}); cam.lookAt(${v.slice(3, 6)}); cam.updateMatrixWorld();
        rb.camera = () => [{ cam, rect: { x: 0, y: 0, w: rb.renderer.width, h: rb.renderer.height }, car: 0 }];
        rb.advance(0.05);
      })()`);
      await page.waitForTimeout(80);
      await page.screenshot({ path: `${out}/${tag}-${name}.jpg`, type: "jpeg", quality: 90 });
    }
    await page.close();
  }
  if (only.includes("walk")) {
    // round the arena: from every pickup spot at car height, toward the middle, along, and up
    const page = await open(arena, 1, 1280, 720);
    await page.evaluate(`window.rb.hud.canvas.style.display = "none"`);
    const spots = (await page.evaluate(
      `(() => { const d = window.rb.world.arena.def; return [...d.weapons.map((w) => w.p), ...d.spawns.map((w) => w.p)]; })()`,
    )) as number[][];
    for (const [i, p] of spots.entries()) {
      const a = Math.atan2(-p[2], -p[0]) + (i % 4) * 0.9 - 0.6;
      const at = [p[0] + Math.cos(a) * 20, p[1] + (i % 3 === 2 ? 9 : 1.2), p[2] + Math.sin(a) * 20];
      await page.evaluate(`(() => {
        const rb = window.rb, cam = rb.cams[0].cam.clone();
        cam.fov = 68; cam.aspect = 16 / 9; cam.near = 0.3; cam.far = 2400; cam.updateProjectionMatrix();
        cam.position.set(${p[0]}, ${p[1] + 1.8}, ${p[2]}); cam.lookAt(${at}); cam.updateMatrixWorld();
        rb.camera = () => [{ cam, rect: { x: 0, y: 0, w: rb.renderer.width, h: rb.renderer.height }, car: 0 }];
        rb.advance(0.05);
      })()`);
      await page.waitForTimeout(60);
      await page.screenshot({ path: `${out}/${tag}-walk${String(i).padStart(2, "0")}.jpg`, type: "jpeg", quality: 88 });
    }
    await page.close();
  }
  if (want("split")) {
    const p4 = await open(arena, 4, 1920, 1080);
    await p4.waitForTimeout(150);
    await p4.screenshot({ path: `${out}/${tag}-split.jpg`, type: "jpeg", quality: 90 });
    await p4.close();
  }
  console.log(out);
}
await browser.close();
if (errors.size) console.log("console:\n  " + [...errors].slice(0, 6).join("\n  "));
