// Dev server on :5230. POST /__tuning writes data/tuning.json (the in-game tuning panel's SAVE). The online relay
// (@kindling/net, docs/deploy.md) rides on the dev / preview server: rooms at /net/ws, /net/info, /net/stats.
// The build (docs/deploy.md) then makes dist/ ready to serve: the lightmaps as lossless WebP (python3 + PIL), the old
// menu kit (public/ui, unused at runtime) dropped, and a .gz beside every file that compresses (nginx gzip_static).
// The landing page (site/, site/README.md) is copied in as dist/site; tools/server.ts serves it at / and the game at /play.
import { defineConfig } from "vite";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { brotliCompressSync, constants as zc, gzipSync } from "node:zlib";
import { createRelay } from "@kindling/net/relay";
import { landing } from "./site/vite.ts";
import { leanThree } from "./vite.three.ts";
import { stripTopMip } from "./tools/lib/ktxlod.ts";
import { litePath, wantsLite } from "./tools/lib/litetex.ts";
import { meshSplit } from "./tools/lib/meshsplit.ts";

// The build id online peers compare (another build would desync: the relay refuses the join): UTC yymmdd.hhmm of
// the dev server's start or of the build.
const d = new Date();
const p2 = (n: number) => String(n).padStart(2, "0");
const BUILD = `${String(d.getUTCFullYear()).slice(2)}${p2(d.getUTCMonth() + 1)}${p2(d.getUTCDate())}.${p2(d.getUTCHours())}${p2(d.getUTCMinutes())}`;

const GZIP = /\.(js|css|html|json|wasm|glb|bin|ttf|svg|txt|mjs)$/;

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

/** Content versions of the public/ files the game fetches by path (src/view/assets.ts puts them on the URL as
 * `?v=`, tools/server.ts caches those for a year). A light map is keyed by the names the build ships it under. */
function assetVersions(): Record<string, string> {
  const out: Record<string, string> = {};
  for (const dir of ["light", "textures", "models", "basis", "draco"])
    for (const f of walk(join("public", dir))) {
      const v = createHash("sha1")
        .update(/\.[dsk]\.png$/.test(f) ? DIR_CODEC : LIGHT_CODEC)
        .update(readFileSync(f))
        .digest("hex")
        .slice(0, 8);
      const rel = f.slice("public/".length);
      out[rel] = v;
      if (dir === "light" && rel.endsWith(".png"))
        // (<arena>.webp / .m.webp; the direction map's MOBILE copy is <arena>.m.d.webp)
        out[rel.slice(0, -4) + ".webp"] = out[mobileLight(rel)] = v;
      // (the MOBILE preset's copies, release() below: a KTX2 one mip down, an image or a model's images at 1024 px)
      if (dir === "textures" && rel.endsWith(".ktx2")) out[litePath(rel)] = v;
      if ((dir === "textures" || dir === "models") && wantsLite(rel, readFileSync(f))) out[litePath(rel)] = v;
    }
  return out;
}
/** light/<arena>.png -> light/<arena>.m.webp, light/<arena>.d.png (.a, .n, .s, .k) -> light/<arena>.m.d.webp */
const mobileLight = (png: string) => png.replace(/((?:\.[adnskf])?)\.png$/, ".m$1.webp");
/** Bumped when the build's own encodings of public/ files change (the light maps' WebP settings). */
const LIGHT_CODEC = "1";
/** The same for the light direction maps (tools/lightwebp.py --dir). */
const DIR_CODEC = "3";

function release(dist: string): void {
  // release gate: a draft lightmap (pnpm bake --draft) never ships; RB_ALLOW_DRAFT=1 for a local perf build
  const drafts = walk(join(dist, "light"))
    .filter((f) => f.endsWith(".json") && (JSON.parse(readFileSync(f, "utf8")) as { draft?: boolean }).draft)
    .map((f) => f.split("/").pop()!.slice(0, -5));
  if (drafts.length && process.env.RB_ALLOW_DRAFT !== "1")
    throw new Error(`draft lightmaps: ${drafts.join(", ")} (pnpm bake ${drafts.join(" ")}, or RB_ALLOW_DRAFT=1)`);
  // lossless WebP lightmaps, cached by the PNG's hash (a conversion takes ~20 s an arena)
  const cache = "node_modules/.cache/lightwebp";
  mkdirSync(cache, { recursive: true });
  // (and each at half size for the MOBILE preset: <arena>.m.webp, a quarter of the bytes and of the memory)
  const todo: string[] = [];
  const pngs = walk(join(dist, "light")).filter((f) => f.endsWith(".png"));
  const keys = (png: string) => {
    const h =
      createHash("sha1").update(readFileSync(png)).digest("hex") + (/\.[dskf]\.png$/.test(png) ? `.d${DIR_CODEC}` : "");
    return [join(cache, h + ".webp"), join(cache, h + ".m.webp")];
  };
  // (the maps without the key light, <arena>.b.*, belong to the live shadows, which MOBILE leaves out)
  const base = (png: string) => /\.b(\.d)?\.png$/.test(png);
  for (const png of pngs)
    for (const key of keys(png).slice(0, base(png) ? 1 : 2))
      if (!existsSync(key))
        todo.push(/\.d\.png$/.test(png) ? `--dir=${png}` : /\.[skf]\.png$/.test(png) ? `--flat=${png}` : png, key);
  if (todo.length) execFileSync("python3", ["tools/lightwebp.py", ...todo], { stdio: "inherit" });
  for (const png of pngs) {
    const [full, half] = keys(png);
    copyFileSync(full, png.slice(0, -4) + ".webp");
    if (!base(png)) copyFileSync(half, mobileLight(png));
    rmSync(png);
  }
  // the MOBILE preset's arena textures: each KTX2 without its largest mip (tools/lib/ktxlod.ts: lossless)
  mkdirSync(join(dist, "textures/m"), { recursive: true });
  for (const f of readdirSync(join(dist, "textures")).filter((x) => x.endsWith(".ktx2")))
    writeFileSync(join(dist, "textures/m", f), stripTopMip(readFileSync(join(dist, "textures", f))));
  // and its image textures: every .webp, and every .glb's images, over 1024 px, at 1024 (tools/litetex.py; cached)
  const lite = "node_modules/.cache/litetex";
  mkdirSync(lite, { recursive: true });
  const shrink: [string, string, string][] = [];
  for (const dir of ["textures", "models"])
    for (const f of walk(join(dist, dir))) {
      const rel = f.slice(dist.length + 1);
      if (rel.split("/")[1] === "m") continue;
      const raw = readFileSync(f);
      if (!wantsLite(rel, raw)) continue;
      const key = join(lite, createHash("sha1").update(LIGHT_CODEC).update(raw).digest("hex") + rel.slice(-5));
      shrink.push([f, key, join(dist, litePath(rel))]);
    }
  const make = shrink.filter(([, key]) => !existsSync(key)).flatMap(([f, key]) => [f, key]);
  if (make.length) execFileSync("python3", ["tools/litetex.py", ...make], { stdio: "inherit" });
  for (const [, key, to] of shrink) {
    mkdirSync(join(to, ".."), { recursive: true });
    copyFileSync(key, to);
  }
  rmSync(join(dist, "ui"), { recursive: true, force: true });
  for (const f of walk(dist)) {
    if (!GZIP.test(f)) continue;
    const raw = readFileSync(f);
    const gz = gzipSync(raw, { level: 9 });
    if (gz.length < raw.length * 0.9) writeFileSync(f + ".gz", gz);
    // (the server prefers .br: the game's script is 18% smaller than its .gz)
    const br = brotliCompressSync(raw, {
      params: { [zc.BROTLI_PARAM_QUALITY]: 11, [zc.BROTLI_PARAM_SIZE_HINT]: raw.length },
    });
    if (br.length < raw.length * 0.9) writeFileSync(f + ".br", br);
  }
}

// Capture servers (tools/lib/capture.ts starts them with RB_CAPTURE=1 on a free port): the dev server without HMR or
// file watching, so an edit never reloads a page a tool is shooting; one serves the tree as it was when it started
// (the page's modules are transformed at startup) and exits after ten idle minutes.
const CAPTURE = process.env.RB_CAPTURE === "1";

export default defineConfig({
  base: "./",
  resolve: { dedupe: ["three"] },
  define: {
    __BUILD__: JSON.stringify(BUILD),
    __ASSETS__: process.argv.includes("build") ? JSON.stringify(assetVersions()) : "undefined",
  },
  plugins: [
    leanThree(),
    meshSplit(),
    // the landing page (site/): /site/ on the dev server, /play = the game; copied into dist/site by the build
    landing(),
    createRelay({ kinds: ["rushbattle"], maxPeers: 6 }).vitePlugin(),
    {
      name: "rush-release",
      apply: "build",
      closeBundle() {
        release("dist");
      },
    },
    {
      name: "rush-capture-idle",
      apply: () => CAPTURE,
      configureServer(server) {
        let last = Date.now();
        server.middlewares.use((_req, _res, next) => {
          last = Date.now();
          next();
        });
        // tools using this server leave their pid in .agent/capture/<port>.users (a long capture makes no requests)
        const inUse = () => {
          const dir = `.agent/capture/${server.config.server.port}.users`;
          if (!existsSync(dir)) return false;
          return readdirSync(dir).some((pid) => {
            try {
              process.kill(Number(pid), 0);
              return true;
            } catch {
              rmSync(join(dir, pid), { force: true });
              return false;
            }
          });
        };
        setInterval(() => {
          if (inUse()) last = Date.now();
          else if (Date.now() - last > 600000) process.exit(0);
        }, 30000).unref();
      },
    },
    {
      name: "rush-tuning",
      configureServer(server) {
        server.middlewares.use((req, res, next) => {
          if (req.method !== "POST" || req.url !== "/__tuning") return next();
          let body = "";
          req.on("data", (c) => (body += c));
          req.on("end", () => {
            try {
              JSON.parse(body);
              writeFileSync("data/tuning.json", body + "\n");
              res.end("ok");
            } catch {
              res.statusCode = 400;
              res.end("bad json");
            }
          });
        });
      },
    },
  ],
  cacheDir: CAPTURE ? "node_modules/.vite-capture" : undefined,
  server: CAPTURE
    ? { host: "localhost", hmr: false, watch: null, warmup: { clientFiles: ["./src/main.ts"] } }
    : { host: true, port: 5230, strictPort: true },
  build: { target: "es2022", chunkSizeWarningLimit: 1500 },
});
