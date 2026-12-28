// Looks at the landing page at phone to 4K widths: a full-page screenshot per width into runs/site/, plus checks
// (nothing wider than the window, no broken images, the PLAY links) and what the page downloads (everything, lazy
// loops included after a scroll to the bottom: the budget is ~8 MB, the hero <= ~2 MB, a beat <= ~1.2 MB) with the
// biggest files. Whether it plays smoothly: site/tools/plays.ts.
// Usage: node --experimental-transform-types site/tools/check.ts [--url=http://localhost:5230/site/]
//        [--out=runs/site] [--sizes=390x844,768x1024,1280x720,1920x1080,3840x2160]
import { captureUrl, launchBrowser } from "../../tools/lib/capture.ts";
import { mkdirSync } from "node:fs";

/** The capture server of this working tree (tools/lib/capture.ts), not the playtest server. */
const RB = await captureUrl();

const arg = (k: string, d: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const URL_ = arg("url", `${RB}/site/`);
const OUT = arg("out", "runs/site");
const SIZES = arg("sizes", "390x844,768x1024,1280x720,1920x1080,3840x2160")
  .split(",")
  .map((s) => s.split("x").map(Number) as [number, number]);
mkdirSync(OUT, { recursive: true });

const browser = await launchBrowser({ executablePath: process.env.CHROMIUM ?? "/usr/bin/chromium", headless: true });
let bad = 0;
for (const [w, h] of SIZES) {
  const mobile = w < 500;
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, isMobile: mobile, hasTouch: mobile });
  const page = await ctx.newPage();
  // the dev server's HMR would reload the page when other files change mid-run
  await page.route("**/@vite/client", (route) =>
    route.fulfill({ contentType: "text/javascript", body: "export {}; export const createHotContext = () => ({});" }),
  );
  let bytes = 0;
  const cdp = await ctx.newCDPSession(page);
  await cdp.send("Network.enable");
  const urls = new Map<string, string>();
  const files = new Map<string, number>();
  cdp.on("Network.responseReceived", (e) => urls.set(e.requestId, e.response.url));
  cdp.on("Network.loadingFinished", (e) => {
    bytes += e.encodedDataLength;
    const u = (urls.get(e.requestId) ?? "?").replace(/^https?:\/\/[^/]+/, "");
    files.set(u, (files.get(u) ?? 0) + e.encodedDataLength);
  });
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(`page error: ${e.message}`));
  // (a clip scrolled past is let go in the middle of its download: that is the page's own doing)
  page.on("requestfailed", (r) => {
    if (!r.url().includes(".mp4") || r.failure()?.errorText !== "net::ERR_ABORTED") problems.push(`failed: ${r.url()}`);
  });
  await page.goto(URL_);
  await page.evaluate("document.fonts.ready");
  // walk down so the lazy loops load, then back up
  const height = (await page.evaluate("document.documentElement.scrollHeight")) as number;
  for (let y = 0; y < height; y += h / 2) {
    await page.evaluate(`window.scrollTo(0, ${y})`);
    await page.waitForTimeout(120);
  }
  await page.waitForLoadState("networkidle");
  await page.evaluate("window.scrollTo(0, 0)");
  await page.evaluate("document.querySelector('.clip').scrollIntoView({ block: 'center' })");
  await page.waitForFunction("document.querySelector('.clip.on')", null, { timeout: 5000 }).catch(() => {});
  problems.push(
    ...((await page.evaluate(`(() => {
      const out = [];
      const vw = document.documentElement.clientWidth;
      if (document.documentElement.scrollWidth > vw) out.push("page scrolls sideways: " + document.documentElement.scrollWidth + " > " + vw);
      for (const img of document.images) if (!img.complete || !img.naturalWidth) out.push("image missing: " + img.src);
      for (const a of document.querySelectorAll("a.play")) if (a.getAttribute("href") !== "/play") out.push("PLAY goes to " + a.getAttribute("href"));
      if (!document.querySelector(".clip.on")) out.push("hero video not playing");
      return out;
    })()`)) as string[]),
  );
  await page.evaluate("window.scrollTo(0, 0)");
  const file = `${OUT}/page-${w}.png`;
  await page.screenshot({ path: file, fullPage: true });
  console.log(`${w}x${h}: ${file}, ${(bytes / 1024 / 1024).toFixed(2)} MB downloaded`);
  for (const [u, b] of [...files].filter(([, b]) => b > 300e3).sort((a, b) => b[1] - a[1]))
    console.log(`  ${(b / 1024 / 1024).toFixed(2)} MB ${u}`);
  for (const p of problems) console.log(`  ${p}`);
  bad += problems.length;
  await ctx.close();
}
await browser.close();
if (bad) process.exitCode = 1;
