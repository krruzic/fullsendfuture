// Chase views of Atomic's bowl and its boost ramps over the core, driven in the running game (stepped in game time):
// ride (held 6 m up the bank at 40 m/s), carve (up over the lip at 45 degrees and back down), jump (over the core).
//   node --experimental-transform-types tools/bowlshots.ts [ride,carve,jump]  -> runs/map3/atomic/chase/<case>-<k>.jpg + sheet.jpg
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { captureUrl, launchBrowser } from "./lib/capture.ts";

const RB = await captureUrl();
const only = process.argv[2]?.split(",") ?? ["ride", "carve", "jump"];
const out = "runs/map3/atomic/chase";
mkdirSync(out, { recursive: true });
const CASES: Record<string, { p: number[]; v: number; dir: number[]; times: number[]; drive: string }> = {
  ride: {
    p: [104, 1, -30],
    v: 38,
    dir: [0.25, 1],
    times: [1.6, 2.4, 3.2, 4.2],
    drive: `const up = p.y - 0.6, want = Math.max(-0.3, Math.min(0.3, (6 - up) * 0.06)), e = want - v.y / Math.max(5, s);
      cmd.throttle = s < 40 ? 1 : 0; cmd.steer = Math.sign(-e * out) * Math.min(1, Math.abs(e) * 5) ** 0.5;`,
  },
  carve: {
    p: [94, 1, -20],
    v: 30,
    dir: [0.7, 0.7],
    times: [0.7, 1.1, 1.7, 2.5, 3.4, 4.2],
    drive: `cmd.throttle = 1; cmd.steer = p.y > 3 ? (out > 0 ? 0.6 : -0.6) : 0;`,
  },
  jump: {
    p: [Math.sin(-0.3927) * 66, 1, Math.cos(-0.3927) * 66],
    v: 22,
    dir: [Math.sin(0.3927), -Math.cos(0.3927)],
    times: [0.6, 1.2, 1.9, 2.6, 3.4],
    drive: `cmd.throttle = 1;`,
  },
};
const browser = await launchBrowser({
  executablePath: "/usr/bin/chromium",
  headless: true,
  args: ["--use-angle=vulkan", "--enable-features=Vulkan", "--ignore-gpu-blocklist", "--enable-gpu-rasterization"],
});
const files: string[] = [];
for (const name of only) {
  const c = CASES[name];
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  page.on("pageerror", (e) => console.log("page:", String(e)));
  await page.goto(`${RB}/?players=1&arena=atomic&seed=7`);
  await page.waitForFunction(() => (window as unknown as { rb?: { world?: unknown } }).rb?.world, null, {
    timeout: 60000,
  });
  await page.evaluate(() => (window as unknown as { rb: { arenaLoaded: Promise<void> } }).rb.arenaLoaded);
  await page.evaluate(`(() => {
    const rb = window.rb; rb.clip = true; rb.advance(0.5);
    const b = rb.world.cars[0].body, a = Math.atan2(${c.dir[0]}, ${c.dir[1]});
    b.pos = { x: ${c.p[0]}, y: ${c.p[1]}, z: ${c.p[2]} };
    b.q = { x: 0, y: Math.sin(a / 2), z: 0, w: Math.cos(a / 2) };
    b.vel = { x: Math.sin(a) * ${c.v}, y: 0, z: Math.cos(a) * ${c.v} };
    b.w = { x: 0, y: 0, z: 0 };
    window.__go = (secs) => {
      for (let k = 0; k < Math.round(secs * 60); k++) {
        const p = b.pos, v = b.vel, s = Math.hypot(v.x, v.y, v.z), q = b.q;
        // the car's left, along the way out
        const lx = 1 - 2 * (q.y * q.y + q.z * q.z), lz = 2 * (q.x * q.z - q.w * q.y), ly = 2 * (q.x * q.y + q.w * q.z);
        const r = Math.hypot(p.x, p.z), out = (lx * p.x + lz * p.z) / r + ly;
        const cmd = { steer: 0, throttle: 0, brake: 0, pitch: 0, handbrake: false, wings: false, fire: false, drop: false };
        ${c.drive}
        rb.override[0] = cmd;
        rb.advance(1 / 60);
      }
    };
  })()`);
  let t = 0;
  for (const [k, at] of c.times.entries()) {
    await page.evaluate(`window.__go(${at - t})`);
    t = at;
    await page.waitForTimeout(60);
    files.push(`${out}/${name}-${k}.jpg`);
    await page.screenshot({ path: files[files.length - 1], type: "jpeg", quality: 90 });
  }
  await page.close();
}
await browser.close();
execFileSync("bash", [
  "-c",
  `montage ${files.join(" ")} -tile 4x -geometry 800x450+2+2 -background '#111' ${out}/sheet.jpg`,
]);
console.log(`${out}/sheet.jpg`);
