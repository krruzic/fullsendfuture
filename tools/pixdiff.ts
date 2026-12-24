// Before / after pictures for the performance pass (docs/handoff/perf-pass.md: "no quality loss"): deterministic
// captures of every arena, and an image diff with a tight tolerance.
//   node --experimental-transform-types tools/pixdiff.ts save <tag> [arena ...] [--players=4] [--query=a=1&b=2]
//   node --experimental-transform-types tools/pixdiff.ts compare <tagA> <tagB> [arena ...] [--tol=2] [--allow=0]
//   node --experimental-transform-types tools/pixdiff.ts list
// save: per arena, on this tree's capture server (tools/lib/capture.ts) at 1920x1080, a 4-player battle of CPU
// drivers with seed 7. The page has no clock of its own: performance.now / Date.now are a virtual clock,
// requestAnimationFrame only fires when the tool pumps a frame, Math.random is a seeded generator re-seeded before
// every shot, and the battle is stepped with rb.advance() (clip mode). Shots: `quad-a` (the 4-way split after 4 s),
// `quad-b` (after 10 s: weapons, effects, the HUD's feed), then five fixed cameras on the same moment (`cam0`..`cam4`:
// two high corners, two at spawn points at car height, one from the middle looking out at the surroundings).
// Pictures are page screenshots (the WebGL canvas with the HUD over it), PNG, in ~/.cache/rushbattle/pixdiff/<tag>/
// (shared by every worktree: the tag `master-<sha>` is the baseline everybody compares with).
// Each picture is also rendered on eleven more frames with nothing stepped: pixels that change between those frames
// are not stable in the build itself (undefined shader behaviour; Tundra has ~0.1% of them along wall edges) and are
// saved as <picture>.mask.png.
// compare: per picture the largest channel difference, the number of pixels whose difference is over --tol (of 255,
// default 2) and the mean difference, leaving out the pixels within 1 px of either tag's mask (their number is
// printed); a picture fails when more than --allow pixels (default 40 = 0.002%: what leaks past the masks) are over
// the tolerance. Failing pictures get a sheet (A | B | difference x16, half size) in runs/pixdiff/<tagA>-vs-<tagB>/.
// Exit code 1 on any failure. Two saves of the same tree pass with 0-10 pixels over (most pictures identical).
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { captureUrl, launchBrowser, ROOT } from "./lib/capture.ts";
import { BATTLE_ARENAS } from "../src/sim/arenas/battle.ts";

const argv = process.argv.slice(2);
const opt = (k: string, d: string) => argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const words = argv.filter((a) => !a.startsWith("--"));
const cmd = words[0];
const STORE = join(homedir(), ".cache/rushbattle/pixdiff");
const ALL = Object.keys(BATTLE_ARENAS).filter((a) => a !== "test");

/** Runs before any page script: the virtual clock, the held frame callbacks, the seeded Math.random. */
const INIT = `(() => {
  let t = 1000;
  performance.now = () => t;
  Date.now = () => 1766000000000 + t;
  let s = 1;
  Math.random = () => {
    s = (s + 0x6d2b79f5) | 0;
    let r = Math.imul(s ^ (s >>> 15), 1 | s);
    r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
  let q = [];
  window.requestAnimationFrame = (f) => (q.push(f), q.length);
  window.__seed = (n) => { s = n | 0; };
  window.__pump = (ms) => { t += ms; const c = q; q = []; for (const f of c) f(t); };
})()`;

type Rb = {
  world: {
    time: number;
    spec: { arena: { size: number; spawns: { p: [number, number, number]; yaw: number }[] } };
    cars: unknown[];
  };
  arenaLoaded: Promise<void>;
  clip: boolean;
  advance(secs: number): void;
  camera: unknown;
  cams: {
    cam: {
      clone(): {
        position: { set(x: number, y: number, z: number): void };
        lookAt(x: number, y: number, z: number): void;
        updateMatrixWorld(): void;
        fov: number;
      };
    };
  }[];
  renderer: { width: number; height: number };
};

async function save(tag: string, arenas: string[]): Promise<void> {
  const base = await captureUrl();
  const dir = join(STORE, tag);
  mkdirSync(dir, { recursive: true });
  const browser = await launchBrowser();
  try {
    for (const arena of arenas) {
      const t0 = Date.now();
      const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(String(e)));
      await page.addInitScript(INIT);
      await page.goto(
        `${base}/?players=${opt("players", "4")}&watch&arena=${arena}&seed=7&cartex=4096&quality=high${opt("query", "") ? "&" + opt("query", "") : ""}`,
      );
      await page.waitForFunction(() => (window as unknown as { rb?: { world?: unknown } }).rb?.world, null, {
        timeout: 300000,
        polling: 100,
      });
      await page.evaluate(() => {
        const rb = (window as unknown as { rb: Rb }).rb;
        rb.clip = true;
        return rb.arenaLoaded;
      });
      const pump = (n: number) =>
        page.evaluate((n) => {
          for (let i = 0; i < n; i++) (window as unknown as { __pump(ms: number): void }).__pump(1000 / 60);
        }, n);
      // everything fetched, decoded and on the GPU before the battle starts: frames, quiet network, frames
      await pump(3);
      await page.waitForLoadState("networkidle");
      await pump(3);
      await page.waitForLoadState("networkidle");
      await page.evaluate(() => new Promise((r) => setTimeout(r, 300)));
      await pump(2);
      // Every picture is also rendered on eleven more frames with nothing stepped. Pixels that change between
      // them are not stable in this build (Tundra has ~0.1% of them along wall edges, see
      // docs/handoff/perf-render.md): they go into <name>.mask.png and `compare` leaves them out.
      const unstable: string[] = [];
      const shot = async (name: string) => {
        // (a few frames first: lights that ease per rendered frame in clip mode, e.g. an explosion's, settle)
        await pump(8);
        await page.screenshot({ path: join(dir, `${arena}-${name}.png`), type: "png" });
        const mask = await page.evaluate(() => {
          const W = window as unknown as {
            __pump(ms: number): void;
            rb: { renderer: { gl: { getContext(): WebGL2RenderingContext } } };
          };
          const gl = W.rb.renderer.gl.getContext();
          const w = gl.drawingBufferWidth,
            h = gl.drawingBufferHeight;
          const grab = (buf: Uint8Array) => {
            W.__pump(1000 / 60);
            gl.bindFramebuffer(gl.FRAMEBUFFER, null);
            gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, buf);
          };
          const A = new Uint8Array(w * h * 4),
            B = new Uint8Array(w * h * 4);
          const cv = document.createElement("canvas");
          cv.width = w;
          cv.height = h;
          const g = cv.getContext("2d")!;
          const img = g.createImageData(w, h);
          let n = 0;
          grab(A);
          for (let k = 0; k < 11; k++) {
            grab(B);
            for (let y = 0; y < h; y++)
              for (let x = 0; x < w; x++) {
                const i = (y * w + x) * 4;
                if (A[i] === B[i] && A[i + 1] === B[i + 1] && A[i + 2] === B[i + 2]) continue;
                const o = ((h - 1 - y) * w + x) * 4;
                if (!img.data[o]) n++;
                img.data[o] = img.data[o + 1] = img.data[o + 2] = img.data[o + 3] = 255;
              }
          }
          if (!n) return null;
          for (let i = 3; i < img.data.length; i += 4) img.data[i] = 255;
          g.putImageData(img, 0, 0);
          return { n, png: cv.toDataURL("image/png").split(",")[1] };
        });
        const mp = join(dir, `${arena}-${name}.mask.png`);
        rmSync(mp, { force: true });
        if (mask) {
          writeFileSync(mp, Buffer.from(mask.png, "base64"));
          unstable.push(`${name} ${mask.n}`);
        }
      };
      const advance = (secs: number, seed: number) =>
        page.evaluate(
          ([secs, seed]) => {
            (window as unknown as { __seed(n: number): void }).__seed(seed);
            (window as unknown as { rb: Rb }).rb.advance(secs);
          },
          [secs, seed],
        );
      await advance(4, 11);
      await shot("quad-a");
      await advance(6, 12);
      await shot("quad-b");
      for (let k = 0; k < 5; k++) {
        await page.evaluate((k) => {
          const rb = (window as unknown as { rb: Rb }).rb;
          (window as unknown as { __seed(n: number): void }).__seed(20 + k);
          const A = rb.world.spec.arena;
          const S = A.size;
          const cam = rb.cams[0].cam.clone();
          cam.fov = 60;
          const sp = (i: number) => A.spawns[i % A.spawns.length];
          const eye = (i: number, back: number) => {
            const s = sp(i);
            const yaw = (s.yaw * Math.PI) / 180;
            cam.position.set(s.p[0] - Math.sin(yaw) * back, s.p[1] + 2.5, s.p[2] - Math.cos(yaw) * back);
            cam.lookAt(s.p[0] + Math.sin(yaw) * 30, s.p[1] + 1, s.p[2] + Math.cos(yaw) * 30);
          };
          if (k === 0) (cam.position.set(S * 0.8, S * 0.55, S * 0.8), cam.lookAt(0, 0, 0));
          else if (k === 1) (cam.position.set(-S * 0.6, S * 0.3, -S * 0.45), cam.lookAt(S * 0.2, 0, 0));
          else if (k === 2) eye(0, 8);
          else if (k === 3) eye(Math.floor(A.spawns.length / 2), -4);
          else (cam.position.set(0, S * 0.25, 0), cam.lookAt(S, S * 0.3, S * 0.4));
          cam.updateMatrixWorld();
          rb.camera = () => [{ cam, rect: { x: 0, y: 0, w: rb.renderer.width, h: rb.renderer.height }, car: 0 }];
        }, k);
        await shot(`cam${k}`);
      }
      await page.close();
      console.log(
        `${arena}: 7 pictures, ${((Date.now() - t0) / 1000).toFixed(1)} s${errors.length ? `, PAGE ERRORS: ${errors[0]}` : ""}${unstable.length ? `, pixels not stable frame to frame (masked): ${unstable.join(", ")}` : ""}`,
      );
      if (errors.length) process.exitCode = 1;
    }
  } finally {
    await browser.close();
  }
  let sha = "";
  try {
    sha = execFileSync("git", ["describe", "--always", "--dirty"], { cwd: ROOT, encoding: "utf8" }).trim();
  } catch {
    // not a git tree
  }
  writeFileSync(join(dir, "info.json"), JSON.stringify({ tag, tree: ROOT, sha, when: new Date().toISOString() }));
  console.log(`saved ${dir}`);
}

function compare(a: string, b: string, arenas: string[]): void {
  const da = join(STORE, a),
    db = join(STORE, b);
  for (const d of [da, db]) if (!existsSync(d)) throw new Error(`no such tag: ${d}`);
  const names = readdirSync(da)
    .filter((f) => f.endsWith(".png") && !f.endsWith(".mask.png") && existsSync(join(db, f)))
    .filter((f) => !arenas.length || arenas.includes(f.split("-")[0]))
    .sort();
  if (!names.length) throw new Error("no pictures in common");
  const out = join(ROOT, "runs/pixdiff", `${a}-vs-${b}`);
  mkdirSync(out, { recursive: true });
  try {
    execFileSync(
      "python3",
      [join(ROOT, "tools/pixdiff.py"), da, db, out, opt("tol", "2"), opt("allow", "40"), ...names],
      { stdio: "inherit" },
    );
  } catch {
    process.exitCode = 1;
  }
}

if (cmd === "save" && words[1]) await save(words[1], words.length > 2 ? words.slice(2) : ALL);
else if (cmd === "compare" && words[2]) compare(words[1], words[2], words.slice(3));
else if (cmd === "list") {
  for (const t of existsSync(STORE) ? readdirSync(STORE) : [])
    console.log(
      t,
      readdirSync(join(STORE, t)).filter((f) => f.endsWith(".png") && !f.endsWith(".mask.png")).length,
      "pictures",
    );
} else {
  console.log(
    "usage: pixdiff.ts save <tag> [arena ...] | compare <tagA> <tagB> [arena ...] [--tol=2] [--allow=0] | list",
  );
  process.exitCode = 2;
}
