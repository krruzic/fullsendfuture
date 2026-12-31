// Shared by every headless-browser tool (shots, clips, surveys, perf):
// - launchBrowser(): Chromium with the flags that give hardware WebGL on this machine (ANGLE on Vulkan = the Radeon
//   through RADV; with no flags headless Chromium falls back to SwiftShader and renders on the CPU), checked once per
//   launch (throws when the renderer is software, unless the tool asked for it or RB_ALLOW_SOFTWARE=1). It takes a
//   heavy-job slot first (tools/lib/queue.ts; every slot when `exclusive`: perf tools).
// - captureUrl(): the address of a capture server for THIS working tree: a private vite dev server with HMR and file
//   watching off (vite.config.ts under RB_CAPTURE), so someone's edit never reloads a page mid-capture; never the
//   playtest server on :5230. Started on demand on a free port, reused by later tools while no source file is newer
//   than it (else a fresh one is started; old ones exit after 10 idle minutes). RB_URL=http://host:port, or
//   --url= / --base= / --port= on any tool, points it somewhere else, e.g. at a build served by tools/server.ts.
// - encodeFrames(): frames -> review clip, H.264 on the Radeon through VAAPI (about twice as fast as x264 here; Navi
//   10 has no AV1 encoder), x264 veryfast when VAAPI is missing.
import { execFile, spawn } from "node:child_process";
import { mkdirSync, openSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, type Browser, type LaunchOptions } from "playwright-core";
import { heavy } from "./queue.ts";

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
/** Hardware WebGL in headless Chromium here: ANGLE's Vulkan backend on RADV. */
export const GPU_ARGS = ["--use-angle=vulkan", "--enable-features=Vulkan", "--ignore-gpu-blocklist"];

const toolName = () => basename(process.argv[1] ?? "tool").replace(/\.ts$/, "");

/** WebGL's unmasked renderer string in a fresh page. */
export async function rendererOf(browser: Browser): Promise<string> {
  const page = await browser.newPage();
  try {
    return await page.evaluate(() => {
      const gl = document.createElement("canvas").getContext("webgl2");
      const ext = gl?.getExtension("WEBGL_debug_renderer_info");
      return gl && ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : "no webgl2";
    });
  } finally {
    await page.close();
  }
}

export type CaptureLaunch = LaunchOptions & {
  /** Shown in the queue ("held by ..."); default: the tool's file name and arguments. */
  label?: string;
  /**
   * Perf measurement: wait for every heavy-job slot and hold them all. Default: on for tools named *perf* and for
   * runs with a `perf` / `--perf` argument.
   */
  exclusive?: boolean;
  /** The tool wants software rendering (audio checks, a few layout runs): no GPU flags, no GPU check. */
  software?: boolean;
};

export async function launchBrowser(opts: CaptureLaunch = {}): Promise<Browser> {
  const { label, software: soft, ...rest } = opts;
  const argv = process.argv.slice(2);
  const exclusive = opts.exclusive ?? (/perf/.test(toolName()) || argv.includes("perf") || argv.includes("--perf"));
  delete (rest as CaptureLaunch).exclusive;
  const args = [...(rest.args ?? [])];
  const software = soft || args.some((a) => a.includes("swiftshader"));
  if (!software && !args.some((a) => a.startsWith("--use-angle"))) args.unshift(...GPU_ARGS);
  if (!software && !args.includes("--ignore-gpu-blocklist")) args.push("--ignore-gpu-blocklist");
  // (ANGLE's Vulkan without the browser's own is a third setup nobody meant: docs/deploy.md)
  if (args.includes("--use-angle=vulkan") && !args.some((a) => /^--enable-features=.*Vulkan/.test(a)))
    args.push("--enable-features=Vulkan");
  void exclusive; // frame-rate tools no longer take the machine (tools/lib/queue.ts): an ordinary capture slot
  await heavy(label ?? `${toolName()} ${process.argv.slice(2).join(" ")}`.trim(), { gpu: true });
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM ?? "/usr/bin/chromium",
    headless: true,
    ...rest,
    args,
  });
  if (!software && process.env.RB_ALLOW_SOFTWARE !== "1") {
    const r = await rendererOf(browser);
    if (/swiftshader|llvmpipe|software|no webgl2/i.test(r)) {
      await browser.close();
      throw new Error(`Chromium is not rendering on the GPU (${r}); RB_ALLOW_SOFTWARE=1 to run anyway`);
    }
  }
  return browser;
}

const AGENT = join(ROOT, ".agent/capture");
const WATCHED = [
  "src",
  "data",
  "tools",
  "site",
  "public",
  "assets",
  "index.html",
  "vite.config.ts",
  "vite.three.ts",
  "package.json",
];
const SKIP = new Set(["node_modules", "__pycache__", "runs", "gen"]);

/** Newest modification time under the files the page is built from (ms). */
function newestSource(): number {
  let t = 0;
  const walk = (p: string) => {
    let st;
    try {
      st = statSync(p);
    } catch {
      return;
    }
    if (st.isDirectory()) {
      if (st.mtimeMs > t) t = st.mtimeMs;
      for (const f of readdirSync(p)) if (!SKIP.has(f)) walk(join(p, f));
    } else if (st.mtimeMs > t) t = st.mtimeMs;
  };
  for (const w of WATCHED) walk(join(ROOT, w));
  return t;
}

const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

async function up(port: number): Promise<boolean> {
  try {
    return (await fetch(`http://localhost:${port}/`, { signal: AbortSignal.timeout(2000) })).ok;
  } catch {
    return false;
  }
}

function freePort(): Promise<number> {
  return new Promise((done, fail) => {
    const s = createServer();
    s.once("error", fail);
    s.listen(0, () => {
      const { port } = s.address() as { port: number };
      s.close(() => done(port));
    });
  });
}

let urlPromise: Promise<string> | null = null;

/** Base url (no trailing slash) of the server captures of this tree run against. */
export function captureUrl(): Promise<string> {
  return (urlPromise ??= findOrStart());
}

/** Tells a capture server this process is using it (it stays up while a user lives, however quiet the page). */
function use(port: number): string {
  const dir = join(AGENT, `${port}.users`);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, String(process.pid)), "");
  process.once("exit", () => rmSync(join(dir, String(process.pid)), { force: true }));
  return `http://localhost:${port}`;
}

async function findOrStart(): Promise<string> {
  // a tool's own --url= / --base= / --port= wins (the tool reads the full value itself; this is just its origin)
  const given = process.argv.find((a) => /^--(url|base)=/.test(a))?.replace(/^--\w+=/, "");
  const port = process.argv.find((a) => a.startsWith("--port="))?.slice(7);
  if (given) return new URL(given).origin;
  if (port) return `http://localhost:${port}`;
  if (process.env.RB_URL) return new URL(process.env.RB_URL).origin;
  mkdirSync(AGENT, { recursive: true });
  const newest = newestSource();
  type Info = { pid: number; port: number; started: number };
  const infos = readdirSync(AGENT)
    .filter((f) => f.endsWith(".json"))
    .map((f) => {
      try {
        return JSON.parse(readFileSync(join(AGENT, f), "utf8")) as Info;
      } catch {
        return null;
      }
    })
    .filter((i): i is Info => !!i)
    .sort((a, b) => b.started - a.started);
  for (const i of infos) {
    if (!alive(i.pid)) rmSync(join(AGENT, `${i.port}.json`), { force: true });
    else if (i.started >= newest && (await up(i.port))) return use(i.port);
  }
  const p = await freePort();
  const started = Date.now();
  const log = openSync(join(AGENT, `${p}.log`), "w");
  const child = spawn(
    process.execPath,
    [join(ROOT, "node_modules/vite/bin/vite.js"), "--port", String(p), "--strictPort", "--bypass-lock"],
    { cwd: ROOT, detached: true, stdio: ["ignore", log, log], env: { ...process.env, RB_CAPTURE: "1" } },
  );
  child.unref();
  writeFileSync(join(AGENT, `${p}.json`), JSON.stringify({ pid: child.pid, port: p, started }));
  for (let k = 0; k < 150; k++) {
    if (await up(p)) return use(p);
    if (!alive(child.pid!)) break;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`capture server did not start (see ${join(AGENT, `${p}.log`)})`);
}

let vaapi: boolean | null = null;
const ff = (args: string[]) =>
  new Promise<void>((done, fail) =>
    execFile("ffmpeg", ["-y", "-loglevel", "error", ...args], (e, _o, err) =>
      e ? fail(new Error(err || e.message)) : done(),
    ),
  );

/**
 * Frames (printf pattern, e.g. dir/f%03d.jpg) -> an H.264 mp4 for review. Encoded on the Radeon (VAAPI) when that
 * works, else x264 veryfast on four threads; RB_ENCODE=x264 forces the CPU. Async, so a tool can shoot the next clip
 * while this one encodes (await them all before exiting).
 */
export async function encodeFrames(
  pattern: string,
  out: string,
  o: { fps?: number; crf?: number; vf?: string } = {},
): Promise<void> {
  const input = ["-framerate", String(o.fps ?? 30), "-i", pattern];
  const q = String(o.crf ?? 18);
  // H.264 wants even sizes
  const vf = [o.vf, "pad=ceil(iw/2)*2:ceil(ih/2)*2"].filter(Boolean).join(",");
  if (vaapi !== false && process.env.RB_ENCODE !== "x264")
    try {
      await ff([
        ...["-vaapi_device", "/dev/dri/renderD128", ...input, "-vf", `${vf},format=nv12,hwupload`],
        ...["-c:v", "h264_vaapi", "-qp", String(Number(q) + 2), "-movflags", "+faststart", out],
      ]);
      vaapi = true;
      return;
    } catch {
      vaapi = false;
    }
  await ff([
    ...input,
    ...["-vf", vf, "-c:v", "libx264", "-preset", "veryfast", "-threads", "4", "-pix_fmt", "yuv420p"],
    ...["-crf", q, "-movflags", "+faststart", out],
  ]);
}
