// A trailer from its takes: picture (compose.ts, in a browser on the graphics card), sound (sound.py), files. Two cuts:
//   --cut=v2  (the default) with the commentator: tools/trailer/*, out in runs/trailer/v2/
//   --cut=v1  the first one, no voice: tools/trailer/v1/*, out in runs/trailer/v1/, with its two cut-downs
// Both were shot again on 2026-12-29; the films before that are in old-2026-12-27/ and old-2026-12-28/ beside them.
// runs/ is the main tree's, from any worktree.
// Usage: node --experimental-transform-types tools/trailer/render.ts [--cut=v2] [films: v2 trailer; v1 trailer short tall]
//        [--voice=owner] (the owner's clips from runs/announcer/owner/trailer where there are any, else tools/trailer/voice;
//        or a folder of clips)
//        [--mix] (only the sound again, under the picture there is: what a swapped clip needs)  [--master] (ProRes 422 too)
//        [--small] (also <film>-under50mb-1080p30.mp4)  [--small=only] [--sheet] (one frame a cut, the lines marked)
//        [--stills=1.5,12.2] (seconds)  [--from=0 --to=20] (a piece: work/piece.mkv)  [--all] (shoot what is missing first)
import { execFileSync, spawn } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { dirname, join, resolve } from "node:path";
import { captureUrl, launchBrowser } from "../lib/capture.ts";
import type { Film, Logs } from "./edl.ts";

const argv = process.argv.slice(2);
const opt = (k: string, d = "") => argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const has = (k: string) => argv.some((a) => a === `--${k}` || a.startsWith(`--${k}=`));
const git = execFileSync("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], { encoding: "utf8" });
const RUNS = join(dirname(git.trim()), "runs");
const v1 = opt("cut", "v2") === "v1";
const code = v1 ? "tools/trailer/v1" : "tools/trailer";
const home = resolve(opt("home", join(RUNS, "trailer", v1 ? "v1" : "v2"))),
  work = join(home, "work");
mkdirSync(work, { recursive: true });
const { FILMS, WALL } = (await import(v1 ? "./v1/edl.ts" : "./edl.ts")) as {
  FILMS: Record<string, (logs: Logs) => Film>;
  WALL: string[];
};
const VOICES = [
  ...(opt("voice") ? [opt("voice") === "owner" ? join(RUNS, "announcer/owner/trailer") : resolve(opt("voice"))] : []),
  resolve("tools/trailer/voice"),
].join(",");
const run = (cmd: string, args: string[]) => execFileSync(cmd, args, { stdio: "inherit" });
const NODE = ["--experimental-transform-types", "--no-warnings"];
const COLOR = ["-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-color_range", "tv"];
const X264 = ["-c:v", "libx264", "-profile:v", "high", "-pix_fmt", "yuv420p", ...COLOR];
const FAST = ["-movflags", "+faststart"];

if (has("all")) {
  const shoot = [...NODE, "tools/trailer/shoot.ts", `--cut=${v1 ? "v1" : "v2"}`, "--missing"];
  if (!existsSync(join(home, "liveries/apex-1.png")))
    run("node", [...NODE, "tools/trailer/liveries.ts", `--out=${home}/liveries`]);
  run("node", [...shoot, "all", `--out=${home}/takes`]);
  // (upright: what the cut-downs use)
  if (v1) {
    const edl = readFileSync(`${code}/edl.ts`, "utf8");
    const used = edl.slice(edl.indexOf("export function short")).matchAll(/take: "(\w+)"/g);
    const ids = [...new Set([...used].map((m) => m[1]))];
    run("node", [...shoot, ...ids, "--size=1188x2112", `--out=${home}/takes-tall`]);
  }
}

function logsOf(dir: string): Logs {
  const d = join(home, dir);
  return Object.fromEntries(
    readdirSync(d)
      .filter((id) => existsSync(join(d, id, "log.json")))
      .map((id) => [id, JSON.parse(readFileSync(join(d, id, "log.json"), "utf8"))]),
  );
}

/** The whole film under 50 MB: two passes at what the length leaves, 1080p; half the frames unless --fps=60. */
function small(name: string, picture: string, sound: string, frames: number): void {
  const LIMIT = 50e6,
    audio = 160,
    fps = Number(opt("fps", "30"));
  // (the sound 1.7 dB down: AAC at this rate puts its peaks over the top otherwise. 30 frames: each the mean of two, never of two sides of a cut)
  const file = join(home, `${name}-under50mb-1080p${fps}.mp4`);
  let kbps = Math.floor((LIMIT * 0.975 * 8) / (frames / 60) / 1000) - audio;
  for (;;) {
    const v = [
      ...[
        "-map",
        "0:v",
        "-vf",
        fps === 60 ? "null" : "tmix=frames=2:weights=1 1,select='mod(n,2)',setpts=N/30/TB",
        ...X264,
      ],
      ...["-preset", "veryslow", "-tune", "film", "-b:v", `${kbps}k`, "-maxrate", "14M", "-bufsize", "20M"],
      ...["-r", String(fps), "-g", String(fps * 4), "-passlogfile", join(work, "x264")],
    ];
    const i = ["-y", "-v", "error", "-i", picture, "-i", sound];
    run("ffmpeg", [...i, ...v, "-pass", "1", "-an", "-f", "null", "/dev/null"]);
    run("ffmpeg", [
      ...i,
      ...v,
      "-pass",
      "2",
      "-map",
      "1:a",
      "-af",
      "volume=-1.7dB",
      "-c:a",
      "aac",
      "-b:a",
      `${audio}k`,
      ...FAST,
      file,
    ]);
    const size = statSync(file).size;
    console.log(`${file}: ${(size / 1e6).toFixed(1)} MB, 1080p${fps}, ${kbps} kbit/s`);
    if (size < LIMIT) return;
    kbps = Math.floor(kbps * 0.97);
  }
}

let base = "";
let browser: Awaited<ReturnType<typeof launchBrowser>> | null = null;
const names = argv.filter((a) => !a.startsWith("--"));
for (const name of names.length ? names : Object.keys(FILMS)) {
  const dir = name === "tall" ? "takes-tall" : "takes";
  const logs = logsOf(dir);
  const film = FILMS[name](logs);
  const plan = film.plan();
  const cuts = plan.cuts as { start: number; len: number; take: string | null }[];
  const at = (x: string) => join(work, `${film.name}${x}`);
  writeFileSync(at(".json"), JSON.stringify(plan));
  if (opt("small") === "only") {
    small(film.name, at(".mkv"), at(".wav"), film.frames);
    continue;
  }
  const sound = () => {
    run("node", [...NODE, `${code}/engines.ts`, at(".json"), join(home, dir)]);
    run("python3", [`${code}/sound.py`, at(".json"), join(home, dir), at(".wav"), ...(v1 ? [] : [VOICES])]);
  };
  const lines = (): { clip: string; start: number; end: number; beat: number }[] =>
    existsSync(at("-voice.json")) ? JSON.parse(readFileSync(at("-voice.json"), "utf8")) : [];
  if (has("sheet") && !v1) sound();
  const stills = opt("stills")
    ? opt("stills")
        .split(",")
        .map((s) => Math.round(Number(s) * 60))
    : has("sheet")
      ? [
          ...new Set([
            ...cuts.flatMap((c) =>
              c.len > 100
                ? [c.start + 30, c.start + c.len - 14]
                : [c.start + Math.min(c.len - 1, Math.round(c.len * 0.5))],
            ),
            // (and the frame each line's beat falls on)
            ...lines().map((l) => Math.round(l.beat * 60) + 2),
            // (and one while it is said)
            ...lines().map((l) => Math.round((l.start + l.end) * 30)),
          ]),
        ].sort((a, b) => a - b)
      : null;
  if (!has("mix")) {
    base ||= await captureUrl();
    browser ??= await launchBrowser({ label: "trailer edit" });
    const from = Math.round(Number(opt("from", "0")) * 60),
      to = Math.min(film.frames, opt("to") ? Math.round(Number(opt("to")) * 60) : film.frames);
    let ff: ReturnType<typeof spawn> | null = null;
    if (!stills)
      ff = spawn(
        "ffmpeg",
        [
          ...["-y", "-v", "error", "-f", "image2pipe", "-c:v", "mjpeg", "-framerate", "60", "-i", "-"],
          ...["-vf", "scale=in_range=pc:out_range=tv:out_color_matrix=bt709,format=yuv444p"],
          ...["-c:v", "libx264", "-preset", "ultrafast", "-crf", "9", ...COLOR],
          opt("to") ? join(work, "piece.mkv") : at(".mkv"),
        ],
        { stdio: ["pipe", "inherit", "inherit"] },
      );
    // (frames may land out of turn: they go on in order)
    const held = new Map<number, Buffer>();
    let turn = from;
    const server = createServer({ keepAliveTimeout: 120000 }, (q, r) => {
      r.setHeader("Access-Control-Allow-Origin", "*");
      r.setHeader("Access-Control-Allow-Headers", "*");
      if (q.method === "GET")
        try {
          r.end(readFileSync(join(home, decodeURIComponent(q.url!))));
        } catch {
          r.statusCode = 404;
          r.end();
        }
      else {
        const parts: Buffer[] = [];
        q.on("data", (d: Buffer) => parts.push(d));
        q.on("end", () => {
          const f = Number(q.url!.split("/").pop());
          if (q.method === "POST" && stills)
            writeFileSync(join(work, `still-${film.name}-${String(f).padStart(5, "0")}.jpg`), Buffer.concat(parts));
          else if (q.method === "POST") {
            held.set(f, Buffer.concat(parts));
            const pump = (): void => {
              for (let b = held.get(turn); b; b = held.get(turn)) {
                held.delete(turn++);
                // (the page waits while the encoder is behind)
                if (!ff!.stdin!.write(b)) return void ff!.stdin!.once("drain", pump);
              }
              r.end();
            };
            return pump();
          }
          r.end();
        });
      }
    });
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    const files = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const page = await browser.newPage({ viewport: { width: film.W, height: film.H } });
    page.on("pageerror", (e) => console.log("page:", e.message));
    page.on("console", (m) => m.type() === "error" && console.log("page:", m.text().slice(0, 400)));
    await page.goto(`${base}/tools/trailer/room.html`);
    const t0 = Date.now();
    await page.evaluate(
      `(async () => { const [{ Room }, { FILMS }] = await Promise.all([import("/${code}/compose.ts"), import("/${code}/edl.ts")]);
        window.room = new Room({ film: FILMS[${JSON.stringify(name)}](${JSON.stringify(logs)}), files: ${JSON.stringify(files)}, liveries: ${JSON.stringify(name === "trailer" ? WALL : [])} });
        await window.room.load(); })()`,
    );
    if (stills) for (const f of stills) await page.evaluate(`window.room.run(${f}, ${f + 1})`);
    else await page.evaluate(`window.room.run(${from}, ${to})`);
    if (ff) {
      ff.stdin!.end();
      await new Promise((done) => ff.on("close", done));
    }
    console.log(
      `${film.name}: ${stills ? stills.length : to - from} frames in ${((Date.now() - t0) / 1000).toFixed(0)} s`,
    );
    await page.close();
    server.close();
    if (has("sheet")) {
      const tall = film.H > film.W;
      const words = Object.fromEntries(
        (JSON.parse(readFileSync("data/announcer.json", "utf8")).trailer as Record<string, never>[]).flatMap((t) =>
          (t.dynamics as { part: string; say: string }[]).map((d, _, all) => [
            all.length > 1 ? `${t.id}.${d.part}` : t.id,
            d.say,
          ]),
        ),
      );
      const cells = stills!.map((f) => {
        const tc = `${Math.floor(f / 3600)}:${String(Math.floor(f / 60) % 60).padStart(2, "0")}.${String(f % 60).padStart(2, "0")}`;
        const cut = cuts.find((c) => f >= c.start && f < c.start + c.len)!;
        const say = lines().find((l) => f / 60 >= l.start && f / 60 < l.end);
        return `${join(work, `still-${film.name}-${String(f).padStart(5, "0")}.jpg`)}=${tc}  ${cut.take ?? "graphics"}${say ? `|“${words[say.clip] ?? say.clip}”` : ""}`;
      });
      const sheet = join(home, `${film.name}-sheet.jpg`);
      run("python3", ["tools/trailer/sheet.py", sheet, tall ? "10" : "6", tall ? "270" : "480", ...cells]);
      continue;
    }
    if (stills || opt("to")) continue;
  }
  sound();
  const film0 = join(home, `${film.name}.mp4`);
  const both = ["-y", "-v", "error", "-i", at(".mkv"), "-i", at(".wav"), "-map", "0:v", "-map", "1:a"];
  // (only the sound is new: the picture is not encoded again)
  const old = has("mix") && existsSync(film0);
  const tmp = at("-new.mp4");
  run("ffmpeg", [
    ...(old
      ? ["-y", "-v", "error", "-i", film0, "-i", at(".wav"), "-map", "0:v", "-map", "1:a", "-c:v", "copy"]
      : both),
    ...(old ? [] : [...X264, "-preset", "slow", "-crf", "17", "-maxrate", "40M", "-bufsize", "60M", "-g", "60"]),
    ...["-c:a", "aac", "-b:a", "320k", ...FAST, tmp],
  ]);
  run("mv", [tmp, film0]);
  if (!v1) {
    mkdirSync(join(home, "stems"), { recursive: true });
    for (const k of ["music", "effects", "voice"])
      copyFileSync(at(`-${k}.wav`), join(home, "stems", `${film.name}-${k}.wav`));
  }
  if (has("master"))
    run("ffmpeg", [
      ...[...both, "-c:v", "prores_ks", "-profile:v", "2", "-pix_fmt", "yuv422p10le", "-vendor", "apl0", ...COLOR],
      ...["-c:a", "pcm_s24le", join(home, `${film.name}-master.mov`)],
    ]);
  if (has("small")) small(film.name, at(".mkv"), at(".wav"), film.frames);
  console.log(film0);
}
await browser?.close();
process.exit(0);
