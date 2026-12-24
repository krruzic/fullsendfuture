// Looks at every boost pad / boost ramp of an arena: a chase view approaching it (car 0 parked before the strip) and
// a three-quarter view, into runs/boostpads/shots/<arena>-<k>-{chase,side}.jpg.
//   node --experimental-transform-types tools/boostshots.ts [arena ...|all] [--only=k]
import { mkdirSync } from "node:fs";
import { BATTLE_ARENAS } from "../src/sim/arenas/battle.ts";
import { boostPieces } from "../src/sim/arenas/kit.ts";
import { captureUrl, launchBrowser } from "./lib/capture.ts";

const RB = await captureUrl();
const args = process.argv.slice(2);
const only = args.find((a) => a.startsWith("--only="))?.slice(7);
const names = args.filter((a) => !a.startsWith("--"));
const list = !names.length || names[0] === "all" ? Object.keys(BATTLE_ARENAS) : names;
mkdirSync("runs/boostpads/shots", { recursive: true });
const browser = await launchBrowser({ executablePath: "/usr/bin/chromium", headless: true });
const errors: string[] = [];
for (const name of list) {
  const pieces = boostPieces(BATTLE_ARENAS[name].prims);
  if (!pieces.length) continue;
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.route("**/@vite/client", async (route) => {
    const res = await route.fetch();
    const body = (await res.text()).replace(
      /new WebSocket\(/g,
      "new (class { constructor() {} addEventListener() {} removeEventListener() {} send() {} close() {} })(",
    );
    await route.fulfill({ response: res, body });
  });
  await page.goto(`${RB}/?players=1&arena=${name}`);
  await page.waitForFunction("window.rb?.world", null, { timeout: 90000 });
  await page.evaluate("window.rb.arenaLoaded");
  await page.evaluate(
    `(() => { const rb = window.rb; rb.clip = true; rb.advance(0.5); rb.hud.canvas.style.display = "none"; })()`,
  );
  for (const [k, P] of pieces.entries()) {
    if (only !== undefined && Number(only) !== k) continue;
    const a = (P.yaw * Math.PI) / 180,
      fx = Math.sin(a),
      fz = Math.cos(a);
    const back = P.d / 2 + (P.kind === "ramp" ? 3 : 0) + 4;
    const car = [P.p[0] - fx * back, P.p[1] + 0.9, P.p[2] - fz * back];
    const views: Record<string, [number[], number[], number]> = {
      chase: [
        [car[0] - fx * 7, P.p[1] + 3.1, car[2] - fz * 7],
        [P.p[0] + fx * 6, P.p[1] + (P.kind === "ramp" ? 3 : 0.5), P.p[2] + fz * 6],
        62,
      ],
      side: [
        [P.p[0] - fx * 9 + fz * 13, P.p[1] + 5.5, P.p[2] - fz * 9 - fx * 13],
        [P.p[0] + fx * 2, P.p[1] + 1.2, P.p[2] + fz * 2],
        55,
      ],
    };
    for (const [v, [p, at, fov]] of Object.entries(views)) {
      await page.evaluate(`(() => {
        const rb = window.rb;
        const b = rb.world.cars[0].body;
        b.pos = { x: ${car[0]}, y: ${car[1]}, z: ${car[2]} };
        b.q = { x: 0, y: Math.sin(${a} / 2), z: 0, w: Math.cos(${a} / 2) };
        b.vel = { x: 0, y: 0, z: 0 }; b.w = { x: 0, y: 0, z: 0 };
        const cam = rb.cams[0].cam.clone();
        cam.fov = ${fov}; cam.aspect = 1280 / 720; cam.near = 0.5; cam.far = 3000; cam.updateProjectionMatrix();
        cam.position.set(${p.join(",")}); cam.lookAt(${at.join(",")}); cam.updateMatrixWorld();
        rb.camera = () => [{ cam, rect: { x: 0, y: 0, w: rb.renderer.width, h: rb.renderer.height }, car: 0 }];
        rb.advance(0.3);
      })()`);
      await page.waitForTimeout(80);
      await page.screenshot({ path: `runs/boostpads/shots/${name}-${k}-${v}.jpg`, type: "jpeg", quality: 88 });
    }
  }
  await page.close();
  console.log(name, pieces.length, "pieces");
}
await browser.close();
if (errors.length) console.log("page errors:", [...new Set(errors)].slice(0, 5));
