// What the MOBILE preset's smaller textures cost in the picture: the same frame of the same battle on a phone's screen
// (844 x 390 at 3x, drawn at 1.5x), once with the desktop's textures (&fulltex) and once with the preset's own, on the
// frozen page of tools/lib/still.ts: one seed, a virtual clock, both worlds stepped to the same tick (checked: their
// whole state must be equal, or the pair is refused). One view against three CPU cars, after 3 s and after 9 s.
// Needs a served build: the preset's files are made by the build.
//   node --experimental-transform-types tools/mobilestills.ts <url> [arena ...] [--b=<url of another build>]
//        [--out=runs/mobilestills]
// Written per moment: <arena>-<n>.jpg (full textures over the preset's, as the phone shows them) and <arena>-<n>-zoom.jpg
// (the middle of both at 3x), and the mean and 99th percentile difference (of 255).
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { launchBrowser } from "./lib/capture.ts";
import { advance, openStill, pump } from "./lib/still.ts";
import { BATTLE_ARENAS } from "../src/sim/arenas/battle.ts";

const argv = process.argv.slice(2);
const opt = (k: string, d: string) => argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const [url, ...words] = argv.filter((a) => !a.startsWith("--"));
if (!url) throw new Error("usage: mobilestills.ts <url of a served build> [arena ...]");
const arenas = words.length ? words : Object.keys(BATTLE_ARENAS).filter((a) => a !== "test");
const out = opt("out", "runs/mobilestills");
const other = opt("b", "");
const MOMENTS = [3, 6];
const device = { viewport: { width: 844, height: 390 }, deviceScaleFactor: 3, hasTouch: true, isMobile: true };
mkdirSync(out, { recursive: true });

const SHEET = `import sys
from PIL import Image
import numpy as np
base, name = sys.argv[1:3]
a, b = (Image.open(f"{base}-{t}.png").convert("RGB") for t in "ab")
w, h = a.size
s = Image.new("RGB", (w, h * 2 + 8), (255, 0, 255)); s.paste(a, (0, 0)); s.paste(b, (0, h + 8)); s.save(base + ".jpg", quality=92)
cw, ch = w // 3, h // 3
c = ((w - cw) // 2, (h - ch) // 2, (w + cw) // 2, (h + ch) // 2)
z = Image.new("RGB", (cw * 3, ch * 6 + 8), (255, 0, 255))
for i, im in enumerate((a, b)): z.paste(im.crop(c).resize((cw * 3, ch * 3), Image.NEAREST), (0, i * (ch * 3 + 8)))
z.save(base + "-zoom.jpg", quality=92)
d = np.abs(np.asarray(a).astype(int) - np.asarray(b).astype(int))
print(f"{name}: mean difference {d.mean():.2f}, 99th percentile {np.percentile(d, 99):.0f}")`;

const browser = await launchBrowser();
try {
  for (const arena of arenas) {
    const states: string[][] = [];
    for (const [tag, base, query] of [
      ["a", url, "bots=3&touch&fulltex"],
      ["b", other || url, "bots=3&touch"],
    ]) {
      const { page, errors } = await openStill(browser, base.replace(/\/+$/, ""), arena, {
        players: "1",
        quality: "mobile",
        query,
        device,
      });
      const seen: string[] = [];
      for (const [n, secs] of MOMENTS.entries()) {
        await advance(page, secs, 11 + n);
        await pump(page, 8);
        seen.push(
          await page.evaluate(() => {
            const w = (
              window as unknown as {
                rb: { world: { tick: number; cars: { body: { pos: object; vel: object }; hp?: number }[] } };
              }
            ).rb.world;
            return JSON.stringify([w.tick, w.cars.map((c) => [c.body.pos, c.body.vel, c.hp])]);
          }),
        );
        await page.screenshot({ path: `${out}/${arena}-${n}-${tag}.png` });
      }
      if (errors.length) throw new Error(`${arena} ${tag}: ${errors[0]}`);
      states.push(seen);
      await page.close();
    }
    for (const n of MOMENTS.keys()) {
      if (states[0][n] !== states[1][n]) throw new Error(`${arena} ${n}: the two battles are not at the same moment`);
      execFileSync("python3", ["-c", SHEET, `${out}/${arena}-${n}`, `${arena} ${n}`], { stdio: "inherit" });
    }
  }
} finally {
  await browser.close();
}
