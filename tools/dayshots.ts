// Stills through the day (docs/handoff/daynight.md): the same view of an arena at a list of hours, the light, the sky and
// the reflections settled for each, as one sheet: <dir>/<tag>-<arena>-<cam>.jpg.
// Usage: node --experimental-transform-types tools/dayshots.ts <tag> <arena[,arena]|all> [--hours=5.3,7,12,17.5,20,0]
//   [--cams=wide,chase,split] [--q=quality=low] [--dir=runs/daynight/work] [--w=960] [--cols=3] [name:x,y,z,ax,ay,az[,fov]]
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { captureUrl, launchBrowser } from "./lib/capture.ts";
import { PLANS } from "../src/view/day/plan.ts";

const CAMS: Record<string, Record<string, number[]>> = {
  stadium: { wide: [70, 14, 78, -20, 9, -30, 68], corner: [-70, 3.2, -70, -110, 14, -110, 70] },
  melee: { wide: [-92, 9, -60, 30, 5, 30, 68], door: [30, 4, 40, 100, 7, 0, 68] },
  tundra: { wide: [-20, 7, -50, 30, 9, 80, 68], river: [20, 2.2, 0, -90, 9, 10, 65] },
  atomic: { wide: [40, 15, 100, -10, 6, 0, 66], wall: [40, 2.2, 84, 88, 5, 100, 70] },
  downtown: { wide: [28, 20, 122, -4, 14, 0, 68], north: [35, 2.5, -122, 36, 5, -60, 68] },
  plaza: { wide: [-80, 9, -80, 20, 9, 20, 68], carpark: [-58, 2.6, 62, -100, 2.5, 90, 65] },
  roadkill: { wide: [-80, 11.6, -20, 30, 10, 10, 68], gas: [-40, 2.6, 18, -40, 6, 50, 65] },
  hirise: { wide: [40, 28.4, 34, -40, 26, -10, 74], p2: [40, 10.4, -4, 66, 10.6, 24, 75] },
};
const argv = process.argv.slice(2);
const [tag = "now", which = "all"] = argv;
const opt = (k: string, d: string) => argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const arenas = which === "all" ? Object.keys(CAMS) : which.split(",");
const free = argv.slice(2).filter((a) => a.includes(":") && !a.startsWith("--"));
const cams = opt("cams", free.length ? "" : "wide")
  .split(",")
  .filter(Boolean);
const dir = opt("dir", "runs/daynight/work"),
  q = opt("q", ""),
  W = Number(opt("w", "960")),
  H = Math.round((W * 9) / 16);
mkdirSync(dir, { recursive: true });
const base = await captureUrl();
const browser = await launchBrowser({ executablePath: "/usr/bin/chromium", headless: true });
const errors = new Set<string>();
for (const arena of arenas) {
  const start = PLANS[arena].start;
  const hours = opt("hours", `${start},6.6,12.5,17.8,20,0.5`)
    .split(",")
    .map((h) => (h === "start" ? start : Number(h)));
  for (const cam of [...cams, ...free]) {
    const [name, nums] = cam.split(":");
    const v = nums ? nums.split(",").map(Number) : CAMS[arena][name];
    const players = name === "split" ? 4 : 1;
    const page = await browser.newPage({ viewport: { width: players > 1 ? 1920 : W, height: players > 1 ? 1080 : H } });
    page.on("pageerror", (e) => errors.add(String(e)));
    page.on("console", (m) => m.type() === "error" && errors.add(m.text().slice(0, 1200)));
    await page.goto(`${base}/?players=${players}&arena=${arena}${players > 1 ? "&field=4" : ""}${q ? "&" + q : ""}`);
    await page.waitForFunction("window.rb?.world", null, { timeout: 90000 });
    await page.evaluate("window.rb.arenaLoaded");
    await page.evaluate(`(() => {
      const rb = window.rb; rb.clip = true;
      const base = { steer: 0, throttle: 1, brake: 0, pitch: 0, handbrake: false, wings: false, fire: false, drop: false };
      [0.1, -0.2, 0.3, 0].forEach((s, i) => (rb.override[i] = { ...base, steer: s }));
      rb.advance(${players > 1 ? 3 : 2});
      ${
        v
          ? `rb.hud.canvas.style.display = "none";
      const cam = rb.cams[0].cam.clone();
      cam.fov = ${v[6] ?? 65}; cam.aspect = 16 / 9; cam.near = 0.3; cam.far = 2400; cam.updateProjectionMatrix();
      cam.position.set(${v.slice(0, 3)}); cam.lookAt(${v.slice(3, 6)}); cam.updateMatrixWorld();
      rb.camera = () => [{ cam, rect: { x: 0, y: 0, w: rb.renderer.width, h: rb.renderer.height }, car: 0 }];`
          : ""
      }
    })()`);
    const tmp = mkdtempSync(join(tmpdir(), "day"));
    const files: string[] = [];
    for (const h of hours) {
      await page.evaluate(`(async () => {
        const rb = window.rb, raf = () => new Promise(requestAnimationFrame);
        rb.day.hold = ${h};
        for (let i = 0; i < 4; i++) await raf();
        if (rb.day.cost.probes) { rb.renderer.gfx.screen.without(() => { rb.renderer.once.begin(); rb.renderer.probeCam?.all(); }); }
        // (the exposure and the light on the cars ease to where they go)
        for (let i = 0; i < 8; i++) { rb.advance(0.02); await raf(); }
      })()`);
      const f = join(tmp, `${files.length}.png`);
      await page.screenshot({ path: f });
      files.push(f);
    }
    await page.close();
    const cols = Math.min(files.length, Number(opt("cols", files.length > 4 ? "3" : "2")));
    files.forEach((f, i) => {
      const at = `${Math.floor(hours[i])}:${String(Math.round((hours[i] % 1) * 60)).padStart(2, "0")}`;
      const mark = ["-fill", "white", "-undercolor", "#0008", "-pointsize", "22", "-gravity", "northwest"];
      execFileSync("magick", [f, ...mark, "-annotate", "+8+6", ` ${arena} ${at} `, f]);
    });
    const out = `${dir}/${tag}-${arena}-${name}.jpg`;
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
    rmSync(tmp, { recursive: true, force: true });
    console.log(out);
  }
}
await browser.close();
if (errors.size) console.log("console:\n  " + [...errors].slice(0, 6).join("\n  "));
