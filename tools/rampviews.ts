// Chase views lined up on every ramp of an arena (the car parked `back` m before the ramp's foot, facing up it), to
// find the one in a screenshot and to compare layouts: runs/layout2/ramp-check/<tag>/<arena>-<n>.jpg + a sheet.
// Point --url at another dev server (an old worktree) and --defs at that layout to shoot the old geometry.
// Usage: node --experimental-transform-types tools/rampviews.ts <tag> <arena> [--url=http://localhost:5230]
//   [--defs=path/to/battle.ts] [--back=22] [--only=i,j] [--cam=x,y,z,yaw,v:...] (extra starts)
import { captureUrl, launchBrowser } from "./lib/capture.ts";
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import type { ArenaDef } from "../src/sim/arena.ts";
import { BATTLE_ARENAS } from "../src/sim/arenas/battle.ts";

/** The capture server of this working tree (tools/lib/capture.ts), not the playtest server. */
const RB = await captureUrl();

const args = process.argv.slice(2);
const opt = (k: string) => args.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const [tag, arena] = args.filter((a) => !a.startsWith("--"));
const url = opt("url") ?? RB;
const back = Number(opt("back") ?? 22);
const defs: Record<string, ArenaDef> = opt("defs")
  ? (await import(new URL(opt("defs")!, `file://${process.cwd()}/`).href)).BATTLE_ARENAS
  : BATTLE_ARENAS;
const def = defs[arena];
type Start = { p: [number, number, number]; yaw: number; label: string };
const starts: Start[] = [];
def.prims.forEach((p) => {
  if (p.t !== "ramp" || p.deco || p.shape === "kicker" || p.shape === "qpipe") return;
  const yaw = p.yaw ?? 0;
  const a = (yaw * Math.PI) / 180;
  const d = p.d / 2 + back;
  starts.push({
    p: [p.p[0] - Math.sin(a) * d, p.p[1] + (p.base ?? 0) + 1.4, p.p[2] - Math.cos(a) * d],
    yaw,
    label: `${p.shape ?? "ease"} ramp at (${p.p[0].toFixed(0)}, ${p.p[2].toFixed(0)}) yaw ${yaw.toFixed(0)}, h ${p.h}`,
  });
});
for (const c of (opt("cam") ?? "").split(":").filter(Boolean)) {
  const [x, y, z, yaw] = c.split(",").map(Number);
  starts.push({ p: [x, y, z], yaw, label: `start (${x}, ${y}, ${z}) yaw ${yaw}` });
}
const only = opt("only")?.split(",").map(Number);
const out = `runs/layout2/ramp-check/${tag}`;
mkdirSync(out, { recursive: true });
const browser = await launchBrowser({
  executablePath: "/usr/bin/chromium",
  headless: true,
  args: ["--use-angle=vulkan", "--enable-features=Vulkan", "--ignore-gpu-blocklist", "--mute-audio"],
});
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
await page.route("**/@vite/client", async (route) => {
  const res = await route.fetch();
  const body = (await res.text()).replace(
    /new WebSocket\(/g,
    "new (class { constructor() {} addEventListener() {} removeEventListener() {} send() {} close() {} })(",
  );
  await route.fulfill({ response: res, body });
});
await page.goto(`${url}/?players=1&arena=${arena}`);
await page.waitForFunction(() => (window as unknown as { rb?: { world?: unknown } }).rb?.world, null, {
  timeout: 60000,
});
await page.evaluate(() => (window as unknown as { rb: { arenaLoaded: Promise<void> } }).rb.arenaLoaded);
await page.evaluate(() => ((window as unknown as { rb: { clip: boolean } }).rb.clip = true));
const files: string[] = [];
for (const [i, s] of starts.entries()) {
  if (only && !only.includes(i)) continue;
  for (let k = 0; k < 2; k++)
    await page.evaluate(`(() => {
      const rb = window.rb, c = rb.world.cars[0], a = ${s.yaw} * Math.PI / 180;
      c.body.pos = { x: ${s.p[0]}, y: ${s.p[1]}, z: ${s.p[2]} };
      c.body.q = { x: 0, y: Math.sin(a / 2), z: 0, w: Math.cos(a / 2) };
      c.body.vel = { x: 0, y: 0, z: 0 };
      c.body.w = { x: 0, y: 0, z: 0 };
      rb.override[0] = { steer: 0, throttle: 0, brake: 0, pitch: 0, handbrake: false, wings: false, fire: false, drop: false };
      rb.advance(0.6);
    })()`);
  await page.waitForTimeout(80);
  const f = `${out}/${arena}-${i}.jpg`;
  await page.screenshot({ path: f, type: "jpeg", quality: 85 });
  execFileSync("magick", [
    f,
    "-fill",
    "#fff",
    "-undercolor",
    "#000a",
    "-pointsize",
    "22",
    "-annotate",
    "+12+30",
    `${tag} #${i}: ${s.label}`,
    f,
  ]);
  files.push(f);
}
await browser.close();
execFileSync("montage", [
  ...files,
  "-tile",
  "3x",
  "-geometry",
  "640x360+3+3",
  "-background",
  "#111",
  `${out}/${arena}.jpg`,
]);
console.log(`${out}/${arena}.jpg`);
