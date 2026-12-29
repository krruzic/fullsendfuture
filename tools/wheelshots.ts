// What the wheels kick up (src/view/fx/wheels.ts), as sheets: each surface pulling away, sliding and landing, from the
// chase camera and from the side, by day and at night; and a four-way split of cars sliding.
//   node --experimental-transform-types tools/wheelshots.ts [case,case|split|all] [--dir=runs/wheelfx] [--hours=12.5,0.5]
//     [--quality=high] [--rules=...]
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { captureUrl, launchBrowser } from "./lib/capture.ts";

const argv = process.argv.slice(2);
const opt = (k: string, d: string) => argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const which = argv.find((a) => !a.startsWith("--")) ?? "all";
const dir = opt("dir", "runs/wheelfx"),
  hours = opt("hours", "12.5,0.5").split(",").map(Number),
  extra = opt("rules", "");
/** Arena, where the car starts (x, y over the floor there, z) and heads (degrees). */
const CASES: Record<string, [string, number, number, number, number]> = {
  stadium: ["stadium", 62, 1, -20, 0],
  plaza: ["plaza", 39, 5.5, -5, 0],
  tundra: ["tundra", -28, 1, 38, 270],
  ice: ["tundra", -25, -2, 0, 90],
  atomic: ["atomic", 0, 1, 78, 90],
  coolant: ["atomic", 49, 1, -55, 90],
  roadkill: ["roadkill", -20, 1, 20, 90],
};
/** Speed, height, command, seconds. */
const MOVES: [string, number, number, object, number][] = [
  ["launch", 0, 0, { throttle: 1 }, 0.75],
  ["slide", 24, 0, { throttle: 1, steer: 1, handbrake: true }, 0.55],
  ["cruise", 32, 0, { throttle: 0.6 }, 0.6],
  ["land", 18, 5, {}, 0],
];
mkdirSync(dir, { recursive: true });
const base = await captureUrl();
const browser = await launchBrowser();
const errors = new Set<string>();
const open = async (arena: string, players: number, w: number, h: number) => {
  const page = await browser.newPage({ viewport: { width: w, height: h } });
  page.on("pageerror", (e) => errors.add(String(e)));
  page.on("console", (m) => (m.type() === "error" || /GL_|WebGL/.test(m.text())) && errors.add(m.text().slice(0, 900)));
  await page.goto(`${base}/?players=${players}&field=4&arena=${arena}&quality=${opt("quality", "high")}${extra}`);
  await page.waitForFunction("window.rb?.world", null, { timeout: 120000 });
  await page.evaluate("window.rb.arenaLoaded");
  await page.evaluate(`(() => { const rb = window.rb; rb.clip = true;
    const idle = { steer: 0, throttle: 0, brake: 0, pitch: 0, handbrake: false, wings: false, fire: false, drop: false };
    rb.cmd = (i, o) => (rb.override[i] = { ...idle, ...o });
    rb.world.cars.forEach((_, i) => rb.cmd(i, {}));
    rb.put = (i, x, y, z, deg, v, up) => { const b = rb.world.cars[i].body, h = (deg * Math.PI) / 180;
      const hit = rb.world.arena.world.raycast({ x, y: y + 2, z }, { x: 0, y: -1, z: 0 }, 20);
      Object.assign(b.pos, { x, y: (hit ? hit.point.y : y) + 0.62 + up, z });
      Object.assign(b.q, { x: 0, y: Math.sin(h / 2), z: 0, w: Math.cos(h / 2) }); Object.assign(b.w, { x: 0, y: 0, z: 0 });
      Object.assign(b.vel, { x: Math.sin(h) * v, y: 0, z: Math.cos(h) * v }); }; })()`);
  return page;
};
const settle = (h: number) => `(async () => { const rb = window.rb, raf = () => new Promise(requestAnimationFrame);
  if (rb.day) rb.day.hold = ${h}; for (let i = 0; i < 6; i++) { rb.advance(0.02); await raf(); } })()`;
const sheet = (files: string[], cols: number, out: string) => {
  execFileSync("magick", [
    "montage",
    ...files,
    "-tile",
    `${cols}x`,
    "-geometry",
    "+3+3",
    "-background",
    "#111",
    "-quality",
    "88",
    out,
  ]);
  for (const f of files) execFileSync("rm", [f]);
  console.log(out);
};
for (const [name, [arena, x, y, z, deg]] of Object.entries(CASES)) {
  if (which !== "all" && !which.split(",").includes(name)) continue;
  const page = await open(arena, 1, 800, 450);
  const files: string[] = [];
  for (const h of hours) {
    for (const [move, v, up, cmd, secs] of MOVES) {
      await page.evaluate(`(() => { const rb = window.rb; rb.camera = null; rb.cmd(0, {});
        rb.put(0, ${x}, ${y}, ${z}, ${deg}, 0, 0); rb.advance(3.2); rb.put(0, ${x}, ${y}, ${z}, ${deg}, 0, 0); })()`);
      await page.evaluate(settle(h));
      await page.evaluate(`(() => { const rb = window.rb; rb.put(0, ${x}, ${y}, ${z}, ${deg}, ${v}, ${up}); rb.cmd(0, ${JSON.stringify(cmd)});
        if (${up}) { rb.advance(0.1); for (let k = 0; k < 200 && !rb.world.cars[0].body.wheels.some((w) => w.contact); k++) rb.advance(0.0167); rb.advance(0.14); }
        else rb.advance(${secs}); rb.hud.canvas.style.display = "none"; })()`);
      for (const view of ["chase", "side"]) {
        if (view === "side")
          await page.evaluate(`(() => { const rb = window.rb, b = rb.world.cars[0].body, cam = rb.cams[0].cam.clone();
            const l = Math.hypot(b.vel.x, b.vel.z) || 1, fx = b.vel.x / l, fz = b.vel.z / l;
            cam.fov = 50; cam.aspect = 16 / 9; cam.updateProjectionMatrix();
            cam.position.set(b.pos.x - fx * 4 + fz * 9.5, b.pos.y + 1.6, b.pos.z - fz * 4 - fx * 9.5);
            cam.lookAt(b.pos.x - fx * 2.5, b.pos.y + 0.3, b.pos.z - fz * 2.5); cam.updateMatrixWorld();
            rb.camera = () => [{ cam, rect: { x: 0, y: 0, w: rb.renderer.width, h: rb.renderer.height }, car: 0 }]; })()`);
        await page.waitForTimeout(160);
        const f = `${dir}/_${name}-${files.length}.png`;
        await page.screenshot({ path: f });
        execFileSync("magick", [
          f,
          "-fill",
          "white",
          "-undercolor",
          "#0008",
          "-pointsize",
          "18",
          "-annotate",
          "+8+20",
          ` ${name} ${move} ${h}h `,
          f,
        ]);
        files.push(f);
      }
    }
  }
  const live = await page.evaluate("Math.round(window.rb.fx.particles.live)");
  sheet(files, 4, `${dir}/${name}.jpg`);
  console.log(`  sprites a second at the end: ${live}`);
  await page.close();
}
if (which === "all" || which.includes("split"))
  for (const arena of ["stadium", "tundra"]) {
    const page = await open(arena, 4, 1920, 1080);
    const files: string[] = [];
    const [, x, y, z, deg] = CASES[arena];
    for (const h of hours) {
      await page.evaluate(settle(h));
      const at = (v: number) =>
        `[0, 1, 2, 3].forEach((i) => rb.put(i, ${x} + (i % 2) * 7, ${y}, ${z} + (i >> 1) * 11, ${deg}, ${v}, 0));`;
      await page.evaluate(`(() => { const rb = window.rb; rb.world.cars.forEach((_, i) => rb.cmd(i, {})); ${at(0)} rb.advance(2.5); ${at(22)}
        [0.9, -0.8, 0.6, -1].forEach((s, i) => rb.cmd(i, { steer: s, throttle: 1, handbrake: i !== 2 })); rb.advance(0.7); })()`);
      await page.waitForTimeout(250);
      const f = `${dir}/_split-${arena}-${h}.png`;
      await page.screenshot({ path: f });
      files.push(f);
    }
    sheet(files, 1, `${dir}/split-${arena}.jpg`);
    await page.close();
  }
await browser.close();
if (errors.size) console.log("console:\n  " + [...errors].slice(0, 6).join("\n  "));
