// Headlights against walls (docs/handoff/gfx-scene.md): a parked car turns through +-10 degrees in half-degree steps in
// front of a wall's end, a pillar or a ramp, the camera still, at night; and blasts beside slabs and ledges, the source
// moved in small steps. A strip and a clip per place, and the numbers that tell a cut or a jump: `edge`, the largest step
// between two neighbouring spots of open floor in the beam, and `flip`, the most a spot changes in one step of the turn.
// Usage: node --experimental-transform-types tools/headsweep.ts <tag> [arena,...|all] [--out=runs/gfx-fix2] [--places=2]
//   [--q=quality=medium] [--blast] [--split]     (places are found once and kept in <out>/places.json)
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { captureUrl, launchBrowser } from "./lib/capture.ts";

const args = process.argv.slice(2);
const [tag = "now", which = "all"] = args.filter((a) => !a.startsWith("--"));
const opt = (k: string, d: string) => args.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const out = opt("out", "runs/gfx-fix2");
const ALL = ["stadium", "hirise", "dungeon", "downtown", "tundra", "melee"];
mkdirSync(out, { recursive: true });
type Place = { x: number; y: number; z: number; yaw: number };
const file = `${out}/places.json`;
const kept: Record<string, Place[]> = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {};
const base = await captureUrl();
const browser = await launchBrowser({ label: `headsweep ${tag} ${which}` });

const blast = args.includes("--blast"),
  split = args.includes("--split");

/** Open floor to park on whose view ahead is half shut: a wall's end 14 to 40 m off, nothing beside it. */
const FIND = (n: number) => `(() => {
  const W = rb.world.arena.world, B = rb.arenaFx.mesh.geometry.boundingBox, out = [];
  const ray = (p, a, h) => { const r = W.raycast({ x: p.x, y: p.y + h, z: p.z }, { x: Math.sin(a), y: 0, z: Math.cos(a) }, 75); return r ? r.t : 99; };
  for (let i = 0; i < 6000 && out.length < 60; i++) {
    const x = B.min.x * 0.85 + ((i * 0.61803) % 1) * (B.max.x - B.min.x) * 0.85, z = B.min.z * 0.85 + ((i * 0.38197 + 0.13) % 1) * (B.max.z - B.min.z) * 0.85;
    const f = W.raycast({ x, y: i % 3 ? 5 : 14, z }, { x: 0, y: -1, z: 0 }, 20);
    if (!f || f.normal.y < 0.99) continue;
    const p = f.point, yaw = i * 2.4;
    if ([0, 1, 2, 3, 4, 5, 6, 7].some((k) => ray(p, k * 0.785, 0.8) < 5)) continue;
    let flat = true; for (let d = 3; d < 26; d += 4) { const g = W.raycast({ x: p.x + Math.sin(yaw) * d, y: p.y + 2, z: p.z + Math.cos(yaw) * d }, { x: 0, y: -1, z: 0 }, 4); if (!g || Math.abs(g.point.y - p.y) > 0.15) flat = false; }
    if (!flat || ray(p, yaw + Math.PI, 2.2) < 8) continue;
    const mid = ray(p, yaw, 1.1), side = Math.min(ray(p, yaw + 0.35, 1.1), ray(p, yaw - 0.35, 1.1)), other = Math.max(ray(p, yaw + 0.35, 1.1), ray(p, yaw - 0.35, 1.1));
    if (mid < 50 || side < 14 || side > 34 || other < 45) continue;
    out.push({ x: p.x, y: p.y, z: p.z, yaw, score: side });
  }
  const pick = []; for (const c of out.sort((a, b) => a.score - b.score)) if (pick.length < ${n} && pick.every((q) => Math.hypot(q.x - c.x, q.z - c.z) > 25)) pick.push(c);
  return pick; })()`;

for (const arena of which === "all" ? ALL : which.split(",")) {
  const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
  const errors = new Set<string>();
  page.on("pageerror", (e) => errors.add(String(e)));
  page.on("console", (m) => m.type() === "error" && errors.add(m.text().slice(0, 400)));
  await page.goto(
    `${base}/?players=${split ? 4 : 1}&field=${split ? 4 : 1}&arena=${arena}&hour=0.5&over=1&${opt("q", "")}`,
  );
  await page.waitForFunction("window.rb?.world", null, { timeout: 120000 });
  await page.evaluate("window.rb.arenaLoaded");
  await page.evaluate(`rb.clip = true; rb.hud.canvas.style.display = "none"; rb.advance(0.5)`);
  const places = (kept[arena] ??= (await page.evaluate(FIND(Number(opt("places", "2"))))) as Place[]);
  writeFileSync(file, JSON.stringify(kept, null, 1));
  for (const [n, s] of places.entries()) {
    const name = `${arena}-${n}${blast ? "-blast" : ""}${split ? "-split" : ""}`,
      dir = `${out}/${tag}/${name}`;
    rmSync(dir, { recursive: true, force: true });
    mkdirSync(dir, { recursive: true });
    await page.evaluate(`(() => { const s = ${JSON.stringify(s)}, cam = rb.cams[0].cam.clone(); cam.fov = 62; cam.aspect = 16 / 9; cam.near = 0.3; cam.far = 2400; cam.updateProjectionMatrix();
      const f = [Math.sin(s.yaw), Math.cos(s.yaw)]; cam.position.set(s.x - f[0] * 7, s.y + 4.4, s.z - f[1] * 7); cam.lookAt(s.x + f[0] * 16, s.y, s.z + f[1] * 16); cam.updateMatrixWorld();
      const W = rb.renderer.width, H = rb.renderer.height; rb.camera = () => ${split} ? [0, 1, 2, 3].map((i) => ({ cam, rect: { x: (i % 2) * W / 2, y: (i >> 1) * H / 2, w: W / 2, h: H / 2 }, car: i, level: 0.3 })) : [{ cam, rect: { x: 0, y: 0, w: W, h: H }, car: 0, level: 0.3 }];
      window.__put = (a) => { for (const [i, c] of rb.world.cars.entries()) { const b = c.body, o = (i ? 2.6 : 0) * (i === 2 ? -1 : 1) * (i === 3 ? 2 : 1); b.pos = { x: s.x + f[1] * o, y: s.y + 0.75, z: s.z - f[0] * o }; b.q = { x: 0, y: Math.sin(a / 2), z: 0, w: Math.cos(a / 2) }; b.vel = { x: 0, y: 0, z: 0 }; b.angVel && (b.angVel = { x: 0, y: 0, z: 0 }); } }; })()`);
    const steps = blast ? 24 : 41;
    for (let k = 0; k < steps; k++) {
      const a = blast ? s.yaw : s.yaw + ((k - 20) * 0.5 * Math.PI) / 180;
      await page.evaluate(
        `(() => { __put(${a}); rb.advance(1 / 60); __put(${a}); if (${blast}) { const s = ${JSON.stringify(s)}, d = 6 + ${k} * 0.75; rb.lighting.booms.length = 0;
          rb.lighting.handle([{ type: "explode", kind: "car", pos: { x: s.x + Math.sin(s.yaw + 0.25) * d, y: s.y + 0.6, z: s.z + Math.cos(s.yaw + 0.25) * d } }], rb.world.time); } rb.advance(1 / 60); })()`,
      );
      await page.waitForTimeout(90);
      await page.screenshot({ path: `${dir}/${String(k).padStart(2, "0")}.png` });
    }
    execFileSync("ffmpeg", [
      "-y",
      "-v",
      "error",
      "-framerate",
      "10",
      "-i",
      `${dir}/%02d.png`,
      "-pix_fmt",
      "yuv420p",
      `${out}/${tag}-${name}.mp4`,
    ]);
    console.log(
      `${name} at ${s.x.toFixed(0)}, ${s.y.toFixed(1)}, ${s.z.toFixed(0)}:`,
      execFileSync("python3", ["tools/headsweep.py", dir, `${out}/${tag}-${name}.jpg`], { encoding: "utf8" }).trim(),
    );
  }
  for (const e of errors) console.log("ERR", arena, e);
  await page.close();
}
await browser.close();
