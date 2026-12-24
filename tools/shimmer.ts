// What changes from one frame to the next in a battle that stands still (nothing stepped: tools/lib/still.ts), and
// which mesh does it. Every such pixel is a bug: a shimmer on screen, or an animation running on rendered frames
// instead of game time, and tools/pixdiff.ts refuses the picture.
//   node --experimental-transform-types tools/shimmer.ts <arena> [view ...] [--query=a=1] [--who] [--eval="js"]
// Per view: the pixels that changed over 11 frames, the largest step and their box; runs/shimmer/<arena>-<view>.png
// marks them. --who hides the scene's subtrees one at a time (two levels, then the meshes of the guilty one) and
// prints those whose absence changes the count. --eval runs JS in the page once it has loaded (rb = the Game).
import { mkdirSync, writeFileSync } from "node:fs";
import { captureUrl, launchBrowser } from "./lib/capture.ts";
import { goTo, openStill, unstable, VIEWS, type View } from "./lib/still.ts";

const argv = process.argv.slice(2);
const opt = (k: string, d: string) => argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const [arena, ...views] = argv.filter((a) => !a.startsWith("--"));
if (!arena) throw new Error("usage: shimmer.ts <arena> [view ...]");
const want = views.length ? (views as View[]) : [...VIEWS];
mkdirSync("runs/shimmer", { recursive: true });

type O = { name: string; type: string; visible: boolean; children: O[]; material?: { type: string } };
type Win = { rb: { renderer: { scene: O } } };

const base = await captureUrl();
const browser = await launchBrowser();
try {
  const { page, errors } = await openStill(browser, base, arena, { query: opt("query", "") });
  const js = opt("eval", "");
  if (js) await page.evaluate(js);
  for (const v of VIEWS) {
    await goTo(page, v);
    if (!want.includes(v)) continue;
    const u = await unstable(page);
    console.log(`${arena} ${v}: ${u ? `${u.n} pixels change, by up to ${u.most}, in ${u.box.join(" ")}` : "still"}`);
    if (!u) continue;
    writeFileSync(`runs/shimmer/${arena}-${v}.png`, Buffer.from(u.png, "base64"));
    if (!argv.includes("--who")) continue;
    const kids = (path: number[]) =>
      page.evaluate((path) => {
        let o = (window as unknown as Win).rb.renderer.scene;
        for (const i of path) o = o.children[i];
        return o.children.map((c) => ({
          visible: c.visible,
          kids: c.children.length,
          label: `${c.type} ${c.name} ${([] as { type: string }[])
            .concat(c.material ?? [])
            .map((m) => m.type)
            .join("+")}`,
        }));
      }, path);
    const show = (path: number[], on: boolean) =>
      page.evaluate(
        ([path, on]) => {
          let o = (window as unknown as Win).rb.renderer.scene;
          for (const i of path as number[]) o = o.children[i];
          o.visible = on as boolean;
        },
        [path, on] as const,
      );
    let cap = 40;
    const dig = async (path: number[], n0: number): Promise<void> => {
      const list = await kids(path);
      for (let i = 0; i < list.length; i++) {
        if (!list[i].visible) continue;
        const p = [...path, i];
        await show(p, false);
        const n = (await unstable(page, 4))?.n ?? 0;
        await show(p, true);
        if (n > n0 * 0.5 || --cap < 0) continue;
        console.log(`  without ${p.join(".")} ${list[i].label}: ${n}`);
        if (list[i].kids && p.length < 5) await dig(p, n0);
      }
    };
    await dig([], (await unstable(page, 4))?.n ?? 0);
  }
  if (errors.length) console.log(`PAGE ERRORS: ${errors.join("\n")}`);
} finally {
  await browser.close();
}
