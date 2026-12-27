// What stands out of bounds, seen from inside: per arena eight views outward (four from chase height, four from the
// highest places a car gets to) and the arena-select orbit's, at a list of hours, as one contact sheet per hour:
// <dir>/<tag>-<arena>-<hour>.jpg, and the full frames beside it with --full.
// Usage: node --experimental-transform-types tools/oobshots.ts <tag> <arena[,arena]|all> [--hours=12.5,0.5]
//   [--only=lowN,orbit1] [--dir=runs/oob/work] [--w=1280] [--cols=3] [--q=quality=low] [--full] [name:x,y,z,ax,ay,az[,fov]]
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { captureUrl, launchBrowser } from "./lib/capture.ts";
import { fenceOf } from "../src/sim/arena.ts";
import { BATTLE_ARENAS } from "../src/sim/arenas/battle.ts";

const argv = process.argv.slice(2);
const [tag = "now", which = "all"] = argv;
const opt = (k: string, d: string) => argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const arenas = which === "all" ? Object.keys(BATTLE_ARENAS) : which.split(",");
const free = argv.slice(2).filter((a) => a.includes(":") && !a.startsWith("--"));
const only = opt("only", free.length ? "none" : "")
  .split(",")
  .filter(Boolean);
const dir = opt("dir", join(homedir(), "Projects/rushbattle/runs/oob/work"));
const W = Number(opt("w", "1280")),
  H = Math.round((W * 9) / 16);
mkdirSync(dir, { recursive: true });

/** Highest place a car stands or flies: [low camera height over the floor there, high camera height]. */
const HIGH: Record<string, number> = {
  stadium: 20,
  melee: 14,
  tundra: 24,
  atomic: 22,
  downtown: 27,
  plaza: 24,
  roadkill: 24,
  dungeon: 18,
  hirise: 36,
};
const FLOOR: Record<string, [number, number, number, number]> = {
  downtown: [17.5, 9.5, 1.8, 9.5],
  hirise: [12, 12, 12, 12],
};
type Cam = [string, number[]];
function views(name: string): Cam[] {
  const f = fenceOf(BATTLE_ARENAS[name])!;
  const hx = "r" in f ? f.r * 0.8 : f.hx,
    hz = "r" in f ? f.r * 0.8 : f.hz;
  const C: Cam[] = [];
  (
    [
      ["N", 0, 1],
      ["E", 1, 0],
      ["S", 0, -1],
      ["W", -1, 0],
    ] as const
  ).forEach(([n, x, z], i) => {
    const y = (FLOOR[name]?.[i] ?? 0) + 3;
    C.push([`low${n}`, [-x * hx * 0.3 + z * 9, y, -z * hz * 0.3 + x * 9, x * hx * 1.4, y + 9, z * hz * 1.4, 68]]);
    const h = HIGH[name];
    C.push([`high${n}`, [x * hx * 0.55, h, z * hz * 0.55, x * (hx + 120), h - 4, z * (hz + 120), 74]]);
  });
  if (name !== "dungeon") {
    C.push(["orbit1", [140, 73, 104, 0, 4, 0, 50]]);
    C.push(["orbit2", [-140, 73, -104, 0, 4, 0, 50]]);
  }
  return C.filter(([n]) => !only.length || only.includes(n));
}

const base = await captureUrl();
const browser = await launchBrowser({ executablePath: "/usr/bin/chromium", headless: true });
const errors = new Set<string>();
for (const arena of arenas) {
  const day = arena !== "dungeon";
  const hours = day ? opt("hours", "12.5,0.5").split(",").map(Number) : [0];
  const cams: Cam[] = [
    ...views(arena),
    ...free.map((a): Cam => [a.split(":")[0], a.split(":")[1].split(",").map(Number)]),
  ];
  const page = await browser.newPage({ viewport: { width: W, height: H } });
  page.on("pageerror", (e) => errors.add(String(e)));
  page.on("console", (m) => m.type() === "error" && errors.add(m.text().slice(0, 1500)));
  await page.goto(`${base}/?players=1&arena=${arena}&${opt("q", "quality=high")}`);
  await page.waitForFunction("window.rb?.world", null, { timeout: 90000 });
  await page.evaluate("window.rb.arenaLoaded");
  await page.evaluate(`(() => {
    const rb = window.rb; rb.clip = true;
    rb.override[0] = { steer: 0, throttle: 0, brake: 1, pitch: 0, handbrake: false, wings: false, fire: false, drop: false };
    rb.advance(1);
    rb.hud.canvas.style.display = "none";
  })()`);
  const tmp = mkdtempSync(join(tmpdir(), "oob"));
  for (const h of hours) {
    const files: string[] = [];
    let first = true;
    for (const [name, v] of cams) {
      await page.evaluate(`(async () => {
        const rb = window.rb, raf = () => new Promise(requestAnimationFrame);
        window.__cam ??= rb.cams[0].cam.clone();
        const cam = window.__cam;
        cam.fov = ${v[6] ?? 65}; cam.aspect = 16 / 9; cam.near = 0.3; cam.far = 2400; cam.updateProjectionMatrix();
        cam.position.set(${v.slice(0, 3)}); cam.lookAt(${v.slice(3, 6)}); cam.updateMatrixWorld();
        rb.camera = () => [{ cam, rect: { x: 0, y: 0, w: rb.renderer.width, h: rb.renderer.height }, car: 0 }];
        if (${day && first}) {
          rb.day.hold = ${h};
          for (let i = 0; i < 4; i++) await raf();
          if (rb.day.cost.probes) { rb.renderer.gfx.screen.without(() => { rb.renderer.once.begin(); rb.renderer.probeCam?.all(); }); }
          for (let i = 0; i < 20; i++) { rb.advance(0.02); await raf(); }
        }
        for (let i = 0; i < 8; i++) { rb.advance(0.02); await raf(); }
      })()`);
      first = false;
      const f = join(tmp, `${h}-${name}.png`);
      await page.screenshot({ path: f });
      const mark = ["-fill", "white", "-undercolor", "#0008", "-pointsize", "26", "-gravity", "northwest"];
      execFileSync("magick", [f, ...mark, "-annotate", "+8+6", ` ${arena} ${name} ${h} `, f]);
      if (argv.includes("--full"))
        execFileSync("magick", [f, "-quality", "92", `${dir}/${tag}-${arena}-${name}-${h}.jpg`]);
      files.push(f);
    }
    const cols = Math.min(files.length, Number(opt("cols", files.length > 4 ? "3" : "2")));
    const out = `${dir}/${tag}-${arena}-${h}.jpg`;
    const cell = cols > 2 ? ["-resize", "960x"] : [];
    execFileSync("magick", [
      "montage",
      ...files,
      ...cell,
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
    console.log(out);
  }
  rmSync(tmp, { recursive: true, force: true });
  await page.close();
}
await browser.close();
if (errors.size) console.log("console:\n  " + [...errors].slice(0, 6).join("\n  "));
