// Records what the Station sounds like in the game (after the limiter) to runs/station/pa/<name>.mp3 and prints what the public
// address said and when. --solo: without music and engines. --up: the first car stands in the hall, else on the platform.
//   node --experimental-transform-types tools/audio/stationrec.ts <name> [--secs 45] [--solo] [--up]
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { captureUrl, launchBrowser } from "../lib/capture.ts";

const args = process.argv.slice(2);
const secs = Number(args.includes("--secs") ? args[args.indexOf("--secs") + 1] : 45);
const RB = await captureUrl();
const browser = await launchBrowser({
  executablePath: "/usr/bin/chromium",
  headless: true,
  args: ["--autoplay-policy=no-user-gesture-required", "--use-angle=gl", "--ignore-gpu-blocklist"],
});
const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
page.on(
  "console",
  (m) => (m.type() === "error" || m.type() === "warning") && console.log("  !", m.text().slice(0, 200)),
);
page.on("pageerror", (e) => console.log("  !", String(e).slice(0, 200)));
await page.goto(`${RB}/?players=1&arena=station&seed=1`);
await page.waitForFunction(() => (window as any).rb?.world, null, { timeout: 90000 });
await page.mouse.click(10, 10);
await page.keyboard.press("Shift");
await page.waitForFunction(() => (window as any).rb.sound.meterNode && (window as any).rb.sound.station, null, {
  timeout: 30000,
});
const out = await page.evaluate(
  async ([secs, solo, up]) => {
    const rb = (window as any).rb,
      s = rb.sound,
      a = s.audio;
    if (solo) (a.setLevel("music", 0), a.setLevel("engines", 0));
    const w = rb.world;
    const hold = setInterval(() => {
      const b = w.cars[0].body;
      Object.assign(b.pos, up ? { x: 30, y: 9.2, z: -20 } : { x: 52, y: 1.2, z: 6 });
      Object.assign(b.vel, { x: 0, y: 0, z: 0 });
    }, 15);
    const d = a.ctx.createMediaStreamDestination();
    s.meterNode.connect(d);
    const r = new MediaRecorder(d.stream, { audioBitsPerSecond: 192000 });
    const parts: Blob[] = [];
    r.ondataavailable = (e) => parts.push(e.data);
    r.start();
    const log: string[] = [];
    let n = 0;
    const t0 = performance.now();
    while (performance.now() - t0 < (secs as number) * 1000) {
      await new Promise((q) => setTimeout(q, 100));
      const said = s.station?.said ?? [];
      const at = w.trainAt();
      while (n < said.length)
        log.push(
          `${((performance.now() - t0) / 1000).toFixed(1)}s (sim ${w.time.toFixed(1)}) ${said[n++]} train ${at?.state ?? "-"}`,
        );
    }
    r.stop();
    await new Promise((q) => (r.onstop = q));
    clearInterval(hold);
    const buf = new Uint8Array(await new Blob(parts).arrayBuffer());
    let bin = "";
    for (let i = 0; i < buf.length; i += 32768) bin += String.fromCharCode(...buf.subarray(i, i + 32768));
    return { b: btoa(bin), log, bufs: s.station?.bufs?.size, playing: s.ambience?.playing };
  },
  [secs, args.includes("--solo"), args.includes("--up")] as const,
);
await browser.close();
mkdirSync("runs/station/pa", { recursive: true });
writeFileSync("/tmp/opencode/station2/rec.webm", Buffer.from(out.b, "base64"));
execFileSync("ffmpeg", [
  "-v",
  "error",
  "-y",
  "-i",
  "/tmp/opencode/station2/rec.webm",
  "-b:a",
  "160k",
  `runs/station/pa/${args[0]}.mp3`,
]);
console.log(out.log.join("\n"), `\n${out.bufs} files, beds and spots: ${out.playing}`);
