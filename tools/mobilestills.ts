// MOBILE preset stills, two builds side by side (docs/handoff/perf-load.md): a phone viewport (844x390 at 3x, which
// the preset renders at 1.5x), one view against three CPU cars, the battle stepped to the same moments on both, the
// (each build runs live until its arena is loaded, so the two frames are near, not the same, moments)
// frames written as <arena>-<n>.jpg = build A over build B, plus a 3x crop of the middle of each.
// Usage: node --experimental-transform-types tools/mobilestills.ts <urlA> <urlB> [arena ...] [--out=runs/mobilestills]
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { launchBrowser } from "./lib/capture.ts";
import { BATTLE_ARENAS } from "../src/sim/arenas/battle.ts";

const argv = process.argv.slice(2);
const words = argv.filter((a) => !a.startsWith("--"));
const [urlA, urlB] = words;
const arenas = words.length > 2 ? words.slice(2) : Object.keys(BATTLE_ARENAS).filter((a) => a !== "test");
const out = argv.find((a) => a.startsWith("--out="))?.slice(6) ?? "runs/mobilestills";
mkdirSync(out, { recursive: true });
const browser = await launchBrowser();
try {
  for (const arena of arenas) {
    for (const [tag, url] of [
      ["a", urlA],
      ["b", urlB],
    ]) {
      const ctx = await browser.newContext({
        viewport: { width: 844, height: 390 },
        deviceScaleFactor: 3,
        hasTouch: true,
        isMobile: true,
      });
      await ctx.addInitScript(
        "navigator.getGamepads = () => []; let s = 7; Math.random = () => ((s = (s * 16807) % 2147483647) / 2147483647);",
      );
      const page = await ctx.newPage();
      await page.goto(`${url}?players=1&bots=3&watch&arena=${arena}&seed=7&quality=mobile&touch`);
      await page.waitForFunction(() => (window as unknown as { rb?: { world?: unknown } }).rb?.world, null, {
        timeout: 120000,
      });
      await page.evaluate(() => (window as unknown as { rb: { arenaLoaded: Promise<void> } }).rb.arenaLoaded);
      for (const [n, secs] of [3, 6].entries()) {
        await page.evaluate(async (s) => {
          const rb = (window as unknown as { rb: { advance(s: number): void; hud: { canvas: HTMLElement } } }).rb;
          rb.advance(s);
          await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        }, secs);
        await page.screenshot({ path: `${out}/${arena}-${n}-${tag}.png` });
      }
      await ctx.close();
    }
    for (const n of [0, 1])
      execFileSync(
        "python3",
        [
          "-c",
          `from PIL import Image
a=Image.open("${out}/${arena}-${n}-a.png").convert("RGB"); b=Image.open("${out}/${arena}-${n}-b.png").convert("RGB")
w,h=a.size; s=Image.new("RGB",(w,h*2+8),(255,0,255)); s.paste(a,(0,0)); s.paste(b,(0,h+8)); s.save("${out}/${arena}-${n}.jpg",quality=92)
c=(w//2-211,h//2-98,w//2+211,h//2+98); z=Image.new("RGB",(422*3,196*6+8),(255,0,255)); z.paste(a.crop(c).resize((422*3,196*3),Image.NEAREST),(0,0)); z.paste(b.crop(c).resize((422*3,196*3),Image.NEAREST),(0,196*3+8)); z.save("${out}/${arena}-${n}-zoom.jpg",quality=92)
import numpy as np; d=np.abs(np.asarray(a).astype(int)-np.asarray(b).astype(int)); print("${arena} ${n}: mean diff %.2f, p99 %d" % (d.mean(), np.percentile(d,99)))`,
        ],
        { stdio: "inherit" },
      );
  }
} finally {
  await browser.close();
}
