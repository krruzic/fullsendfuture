// Films the trailer's shots (shots.ts, staged by director.ts in the running game) into --out: <id>/0000.jpg ... and log.json.
// Every shot is a page of its own on this tree's capture server, ULTRA, at --size (more than the film's 1920 x 1080: the edit
// punches in and shakes). --jobs browsers side by side, each a slot of the queue.
// Usage: node --experimental-transform-types tools/trailer/shoot.ts [id|prefix*|all ...] [--peek=12] [--jobs=2]
//        [--size=2304x1296] [--cut=v2|v1] [--out=runs/trailer/<cut>/takes] [--missing] (only shots with no take yet)
// --peek=n: every n-th frame, small, one sample, and one sheet of them all: <out>/../peek/<id>.jpg
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { dirname, join } from "node:path";
import { captureUrl, launchBrowser } from "../lib/capture.ts";
import type { Shot } from "./shots.ts";

const argv = process.argv.slice(2);
const opt = (k: string, d: string) => argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const cut = opt("cut", "v2");
const list = cut === "v1" ? "v1/shots.ts" : "shots.ts";
const { SHOTS } = (await import(`./${list}`)) as { SHOTS: Record<string, Shot> };
const peek = Number(opt("peek", "0"));
const home = opt("out", `runs/trailer/${cut}/takes`);
const out = peek ? join(dirname(home), "peek") : home;
const [W, H] = opt("size", peek ? "640x360" : "2304x1296")
  .split("x")
  .map(Number);
const asked = argv.filter((a) => !a.startsWith("--"));
const ids = Object.keys(SHOTS).filter(
  (id) =>
    (!asked.length ||
      asked.some((a) => a === "all" || a === id || (a.endsWith("*") && id.startsWith(a.slice(0, -1))))) &&
    !(argv.includes("--missing") && existsSync(join(out, id, "log.json"))),
);
const base = await captureUrl();
const server = createServer((q, r) => {
  r.setHeader("Access-Control-Allow-Origin", "*");
  r.setHeader("Access-Control-Allow-Headers", "*");
  const parts: Buffer[] = [];
  q.on("data", (d: Buffer) => parts.push(d));
  q.on("end", () => {
    if (q.method === "POST") writeFileSync(join(out, q.url!), Buffer.concat(parts));
    r.end();
  });
});
await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
const post = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
console.log(`${ids.length} shots at ${W} x ${H}${peek ? `, every ${peek}th frame` : ""}`);
/** The Couchbox ident off the game's own page, a frame at a time (its animations wound on by hand), and its jingle. */
async function splash(): Promise<void> {
  const dir = join(out, "x_splash");
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const browser = await launchBrowser({ label: "trailer ident", args: ["--mute-audio"] });
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1.2 });
  await page.route("**/src/main.ts*", (r) => r.abort());
  // (its own clock would take it down before the last frame is shot)
  await page.addInitScript("window.setTimeout = () => 0;");
  await page.goto(`${base}/?splash`, { waitUntil: "domcontentloaded" });
  await page.evaluate(
    "window.anims = document.getAnimations(); anims.forEach((a) => a.pause()); document.getElementById('boot').remove()",
  );
  for (let f = 0; f < 158; f++) {
    await page.evaluate(`anims.forEach((a) => (a.currentTime = ${(f * 1000) / 60}))`);
    await page.screenshot({ path: join(dir, `${String(f).padStart(4, "0")}.jpg`), type: "jpeg", quality: 96 });
  }
  const wav = (await page.evaluate(`(async () => {
    const { couchboxJingle } = await import("/splash/couchbox-jingle.js");
    const ctx = new OfflineAudioContext(2, 48000 * 4, 48000);
    couchboxJingle(ctx, { style: "smooth", t0: 0, at: { on: 0.05, thud: 0.7, letters: [0, 1, 2, 3, 4, 5, 6, 7].map((i) => 1.15 + i * 0.07) } });
    const b = await ctx.startRendering(), l = b.getChannelData(0), r = b.getChannelData(1);
    const y = new Float32Array(l.length * 2);
    for (let i = 0; i < l.length; i++) ((y[2 * i] = l[i]), (y[2 * i + 1] = r[i]));
    const u = new Uint8Array(y.buffer); let s = "";
    for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode(...u.subarray(i, i + 32768));
    return btoa(s); })()`)) as string;
  writeFileSync(join(dir, "jingle.f32"), Buffer.from(wav, "base64"));
  writeFileSync(join(dir, "log.json"), JSON.stringify({ id: "x_splash", frames: 158, car: "", drive: [], events: [] }));
  await browser.close();
  console.log("x_splash: 158 frames");
}
if (
  !peek &&
  (asked.includes("x_splash") ||
    ((!asked.length || asked.includes("all")) && !existsSync(join(out, "x_splash/log.json"))))
)
  await splash();
const queue = [...ids];
let bad = 0;
await Promise.all(
  Array.from({ length: Math.min(ids.length, Number(opt("jobs", "2"))) }, async (_, k) => {
    const browser = await launchBrowser({ label: `trailer ${k}`, args: ["--mute-audio"] });
    for (let id = queue.shift(); id; id = queue.shift()) {
      const s = SHOTS[id];
      const t0 = Date.now();
      const page = await browser.newPage({ viewport: { width: W, height: H } });
      const err = new Set<string>();
      page.on("pageerror", (e) => err.add(e.message.slice(0, 300)));
      page.on("console", (m) => m.type() === "error" && err.add(m.text().slice(0, 300)));
      try {
        const dir = join(out, id);
        rmSync(dir, { recursive: true, force: true });
        mkdirSync(dir, { recursive: true });
        await page.goto(`${base}/?arena=${s.arena}&${s.q}&quality=ultra&over=${peek ? 1 : (s.over ?? 1)}&hour=12`);
        await page.waitForFunction("window.rb?.world", null, { timeout: 120000 });
        await page.evaluate("window.rb.arenaLoaded");
        await page.waitForLoadState("networkidle");
        const r = (await page.evaluate(
          `import("/tools/trailer/director.ts").then((d) => d.shootShot(${JSON.stringify({ id, post, list: `/tools/trailer/${list}`, peek: peek || undefined })}))`,
        )) as { frames: number };
        if (peek) {
          const n = readdirSync(dir).filter((f) => f.endsWith(".jpg")).length;
          execFileSync("ffmpeg", [
            ...["-y", "-v", "error", "-i", join(dir, "%04d.jpg"), "-vf", `scale=400:-1,tile=6x${Math.ceil(n / 6)}`],
            ...["-frames:v", "1", "-q:v", "3", join(out, `${id}.jpg`)],
          ]);
        }
        console.log(`${id}: ${r.frames} frames in ${((Date.now() - t0) / 1000).toFixed(0)} s`);
      } catch (e) {
        bad++;
        console.log(`${id}: FAILED ${String(e).slice(0, 400)}`);
      }
      if (err.size) console.log(`  ${id} page errors: ${[...err].slice(0, 3).join(" | ")}`);
      await page.close();
    }
    await browser.close();
  }),
);
server.close();
process.exit(bad ? 1 : 0);
