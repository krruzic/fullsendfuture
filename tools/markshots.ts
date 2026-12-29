// What a battle leaves behind (src/view/fx/marks.ts, litter.ts), as sheets: every weapon's mark on every kind of ground
// and on a wall; a wreck's place fresh and a minute later, by day and at night; an arena from above after five minutes of
// four CPU cars. The marks come from events given to the effects, the wreck and the battle from the sim.
//   node --experimental-transform-types tools/markshots.ts [marks,wreck,battle] [--dir=runs/battlemarks] [--quality=high]
//     [--arena=downtown] [--secs=300] [--rules=...]
import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync } from "node:fs";
import { captureUrl, launchBrowser } from "./lib/capture.ts";

const argv = process.argv.slice(2);
const opt = (k: string, d: string) => argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const which = (argv.find((a) => !a.startsWith("--")) ?? "marks,wreck,battle").split(",");
const dir = opt("dir", "runs/battlemarks"),
  quality = opt("quality", "high");
mkdirSync(dir, { recursive: true });
const base = await captureUrl();
const browser = await launchBrowser();
const errors = new Set<string>();
const open = async (arena: string, query: string, w: number, h: number) => {
  const page = await browser.newPage({ viewport: { width: w, height: h } });
  page.on("pageerror", (e) => errors.add(String(e)));
  page.on("console", (m) => (m.type() === "error" || /GL_|WebGL/.test(m.text())) && errors.add(m.text().slice(0, 900)));
  await page.goto(`${base}/?arena=${arena}&quality=${quality}${query}`);
  await page.waitForFunction("window.rb?.world", null, { timeout: 120000 });
  await page.evaluate("window.rb.arenaLoaded");
  await page.evaluate(`(() => { const rb = window.rb; rb.clip = true;
    rb.raf = async (n) => { for (let i = 0; i < n; i++) await new Promise(requestAnimationFrame); };
    rb.idle = { steer: 0, throttle: 0, brake: 0, pitch: 0, handbrake: false, wings: false, fire: false, drop: false };
    rb.floor = (x, y, z) => rb.world.arena.world.raycast({ x, y: y + 2, z }, { x: 0, y: -1, z: 0 }, 20)?.point.y ?? 0;
    rb.look = (p, t, fov = 50) => { const cam = rb.cams[0].cam.clone(); cam.fov = fov; cam.aspect = 16 / 10; cam.updateProjectionMatrix();
      cam.position.set(...p); cam.lookAt(...t); cam.updateMatrixWorld();
      rb.camera = () => [{ cam, rect: { x: 0, y: 0, w: rb.renderer.width, h: rb.renderer.height }, car: 0 }]; };
    rb.hud.canvas.style.display = "none"; })()`);
  return page;
};
const label = (f: string, text: string) =>
  execFileSync("magick", [f, "-fill", "white", "-undercolor", "#0008", "-pointsize", "18", "-annotate", "+8+20", ` ${text} `, f]); // prettier-ignore
const sheet = (files: string[], cols: number, out: string) => {
  execFileSync("magick", ["montage", ...files, "-tile", `${cols}x`, "-geometry", "+3+3", "-background", "#111", "-quality", "88", out]); // prettier-ignore
  for (const f of files) rmSync(f);
  console.log(out);
};

/** Arena, a place on the ground (x, about y, z). */
const GROUND: Record<string, [string, number, number, number]> = {
  street: ["downtown", 12, 9, -34],
  clay: ["stadium", 62, 1, -20],
  lawn: ["plaza", 38, 5.5, -1],
  snow: ["tundra", -28, 1, 38],
  ice: ["tundra", -25, -2, 0],
};
/** A look at a tall wall: from (x, y, z) along (x, z). (Not Downtown's: its house fronts stand before the arena's own.) */
const WALLS: Record<string, number[]> = { clay: [62, 2.2, -20, 1, 0] };
const WEAPONS = ["rocket", "missile", "grenade", "mine", "plasma", "gatling", "sonic", "car"];
if (which.includes("marks")) {
  const files: string[] = [];
  const shoot = async (
    page: Awaited<ReturnType<typeof open>>,
    ground: string,
    w: string,
    wall: boolean,
    wait: number,
  ) => {
    await page.evaluate(`(async () => { const rb = window.rb, [gx, gy, gz] = rb.at; rb.fx.marks.clear();
      const V = (x, y, z) => ({ x, y, z }), n = ${wall} ? rb.wall.normal : V(0, 1, 0), p = ${wall} ? rb.wall.point : V(gx, gy, gz);
      const s = V(n.z, 0, -n.x), side = ${wall} ? s : V(1, 0, 0), k = "${w}", ev = [];
      const R = rb.world.T.weapons[k]?.radius ?? 5;
      if (k === "gatling") for (let i = 0; i < 13; i++) { const d = (i - 6) * 0.42 + Math.sin(i * 5) * 0.1, u = Math.sin(i * 3.1) * 0.15;
        ev.push({ type: "impact", kind: k, normal: n, pos: V(p.x + side.x * d, p.y + (${wall} ? u : 0), p.z + side.z * d + (${wall} ? 0 : u)) }); }
      else if (k === "plasma") ev.push({ type: "impact", kind: k, normal: n, pos: p });
      else if (k === "sonic") { Object.assign(rb.world.cars[0].body.pos, { x: gx, y: gy + 0.7, z: gz }); ev.push({ type: "sonic", pos: V(gx, gy + 0.7, gz), owner: 0 }); }
      else ev.push({ type: "explode", kind: k, radius: R, pos: V(p.x + n.x * 0.25, p.y + n.y * 0.25, p.z + n.z * 0.25) });
      rb.fx.handle(ev);
      const back = k === "sonic" ? 15 : k === "gatling" ? 4.5 : k === "plasma" ? 4 : k === "car" ? 10 : 8;
      if (${wall}) rb.look([p.x + n.x * back + side.x * back * 0.35, p.y + 0.9, p.z + n.z * back + side.z * back * 0.35], [p.x, p.y - 0.2, p.z]);
      else rb.look([gx + back * 0.2, gy + back * 0.62, gz + back * 0.75], [gx, gy, gz]);
      for (let t = 0; t < ${wait}; t += 0.5) { rb.fx.update(0.5, rb.world.time); }
      Object.assign(rb.world.cars[0].body.pos, { x: gx + 60, y: gy + 0.7, z: gz + 30 });
      await rb.raf(3); })()`);
    const f = `${dir}/_m${files.length}.png`;
    await page.screenshot({ path: f });
    label(f, `${w}, ${ground}`);
    files.push(f);
  };
  for (const [name, [arena, x, y, z]] of Object.entries(GROUND)) {
    const page = await open(arena, "&players=1&field=1", 480, 300);
    await page.evaluate(`(async () => { const rb = window.rb; if (rb.day) rb.day.hold = 12.5; rb.override[0] = rb.idle; rb.advance(0.5);
      rb.at = [${x}, rb.floor(${x}, ${y}, ${z}), ${z}]; rb.carViews.root.visible = false;
      const [wx, wy, wz, dx, dz] = ${JSON.stringify(WALLS[name] ?? [0, 5, 0, 1, 0])};
      rb.wall = rb.world.arena.world.raycast({ x: wx, y: wy, z: wz }, { x: dx, y: 0, z: dz }, 200);  await rb.raf(5); })()`);
    for (const w of WEAPONS) await shoot(page, name, w, false, 9);
    if (WALLS[name])
      for (const w of WEAPONS)
        if (w !== "sonic") await shoot(page, `wall, ${arena}`, w, true, 9);
        else {
          // (in the dome's place: what glows, at night)
          await page.evaluate(
            "(async () => { if (window.rb.day) window.rb.day.hold = 0.5; await window.rb.raf(12); })()",
          );
          await shoot(page, "at night", "plasma", false, 1.5);
          await page.evaluate(
            "(async () => { if (window.rb.day) window.rb.day.hold = 12.5; await window.rb.raf(12); })()",
          );
        }
    await page.close();
  }
  sheet(files, 8, `${dir}/marks.jpg`);
}
if (which.includes("wreck")) {
  const files: string[] = [];
  for (const [name, h] of [
    ["street", 12.5],
    ["street", 0.5],
    ["lawn", 12.5],
    ["snow", 12.5],
  ] as const) {
    const [arena, x, y, z] = GROUND[name];
    const page = await open(arena, "&players=2&field=2&car=taxi,vortex", 960, 600);
    await page.evaluate(`(async () => { const rb = window.rb; if (rb.day) rb.day.hold = ${h}; rb.override[0] = rb.override[1] = rb.idle; rb.advance(3.5);
      const fy = rb.floor(${x}, ${y}, ${z}), b = rb.world.cars[1].body; rb.world.cars[1].safeUntil = 0;
      Object.assign(b.pos, { x: ${x}, y: fy + 0.7, z: ${z} }); Object.assign(b.vel, { x: 3, y: 0, z: 2 });
      Object.assign(rb.world.cars[0].body.pos, { x: ${x} + 40, y: fy + 1, z: ${z} });
      rb.look([${x} + 4, fy + 5, ${z} + 11], [${x} + 1, fy + 0.2, ${z}]);
      rb.advance(0.1);
      // (outside a tick: its events have to be handed on)
      rb.world.events.length = 0;
      rb.world.damage(rb.world.cars[1], 999, 0, "rocket", { ...b.pos }); rb.fx.handle(rb.world.events); await rb.raf(2); })()`);
    let t = 0;
    for (const at of [0.5, 5, 60]) {
      await page.evaluate(`(async () => { for (let k = 0; k < ${Math.round((at - t) * 10)}; k++) { window.rb.advance(0.1); if (k % 5 === 0) await window.rb.raf(1); } await window.rb.raf(3); })()`); // prettier-ignore
      t = at;
      const f = `${dir}/_w${files.length}.png`;
      await page.screenshot({ path: f });
      label(f, `${name} ${h > 6 ? "day" : "night"}, ${at} s after`);
      files.push(f);
    }
    await page.close();
  }
  sheet(files, 3, `${dir}/wreck.jpg`);
}
if (which.includes("battle")) {
  const arena = opt("arena", "downtown"),
    secs = Number(opt("secs", "300"));
  const page = await open(
    arena,
    `&watch&bots=4&players=4&field=4&seed=3&kills=99&time=0${opt("rules", "")}`,
    1600,
    1000,
  );
  await page.evaluate("window.rb.day && (window.rb.day.hold = 12.5)");
  for (let t = 0; t < secs; t += 5)
    await page.evaluate("(async () => { window.rb.advance(5); await window.rb.raf(1); })()");
  const at = (await page.evaluate(`(() => { const rb = window.rb, m = rb.fx.marks, L = m.big.marks;
    // (the busiest forty metres)
    let best = [0, 0, 0, -1]; for (const a of L) { const n = L.filter((b) => Math.hypot(a.x - b.x, a.z - b.z) < 22).length; if (n > best[3]) best = [a.x, a.y, a.z, n]; }
    return { count: m.count, litter: rb.fx.litter.count, time: rb.world.time, kills: rb.world.cars.map((c) => c.kills), over: rb.world.over, best, size: rb.world.arena.def.size, updates: m.buf.updateRanges.length }; })()`)) as { best: number[]; size: number }; // prettier-ignore
  console.log(JSON.stringify(at));
  const [x, y, z] = at.best;
  for (const [name, p, t, fov] of [
    ["above", [0, at.size * 0.62, at.size * 0.42], [0, 0, 0], 55],
    ["busiest", [x + 4, y + 30, z + 24], [x, y, z], 55],
    ["near", [x + 3, y + 4, z + 13], [x, y + 0.5, z], 60],
  ] as const) {
    await page.evaluate(
      `(async () => { window.rb.look(${JSON.stringify(p)}, ${JSON.stringify(t)}, ${fov}); await window.rb.raf(6); })()`,
    );
    await page.screenshot({ path: `${dir}/battle-${arena}-${name}.jpg`, type: "jpeg", quality: 90 });
  }
  await page.close();
}
await browser.close();
if (errors.size) console.log("console:\n  " + [...errors].slice(0, 6).join("\n  "));
