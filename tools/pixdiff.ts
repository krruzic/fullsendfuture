// Before / after pictures for the performance pass (docs/handoff/perf-pass.md: "no quality loss"): deterministic
// captures of every arena, and an image diff with a tight tolerance.
//   node --experimental-transform-types tools/pixdiff.ts save <tag> [arena ...] [--players=4] [--query=a=1&b=2]
//   node --experimental-transform-types tools/pixdiff.ts compare <tagA> <tagB> [arena ...] [--tol=2] [--allow=0]
//   node --experimental-transform-types tools/pixdiff.ts list
// save: per arena, on this tree's capture server (tools/lib/capture.ts) at 1920x1080, a 4-player battle of CPU
// drivers with seed 7 that stands still (tools/lib/still.ts: a virtual clock, frames only when the tool pumps one,
// the battle stepped with rb.advance(), nothing shot before everything it loads has arrived). Shots: `quad-a` (the
// 4-way split after 4 s), `quad-b` (after 10 s: weapons, effects, the HUD's feed), then five fixed cameras on the
// same moment (`cam0`..`cam4`: two high corners, two at spawn points at car height, one from the middle looking out).
// Pictures are page screenshots (the WebGL canvas with the HUD over it), PNG, in ~/.cache/rushbattle/pixdiff/<tag>/
// (shared by every worktree). Each is drawn on three more frames with nothing stepped: a pixel that changes fails the
// save (exit code 1): something animates on rendered frames instead of game time, or a shader reads undefined
// values; tools/shimmer.ts finds what. --throttle=3 slows the page's CPU, so assets arrive in another order: such a
// save must match too.
// compare: per picture the largest channel difference, the number of pixels whose difference is over --tol (of 255,
// default 2) and the mean difference; a picture fails when more than --allow pixels (default 0) are over the
// tolerance. No pixel is masked. Failing pictures get a sheet (A | B | difference x16, half size) in
// runs/pixdiff/<tagA>-vs-<tagB>/. Exit code 1 on any failure. Two saves of the same tree are identical.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { captureUrl, launchBrowser, ROOT } from "./lib/capture.ts";
import { goTo, openStill, unstable, VIEWS } from "./lib/still.ts";
import { BATTLE_ARENAS } from "../src/sim/arenas/battle.ts";

const argv = process.argv.slice(2);
const opt = (k: string, d: string) => argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const words = argv.filter((a) => !a.startsWith("--"));
const cmd = words[0];
const STORE = join(homedir(), ".cache/rushbattle/pixdiff");
const ALL = Object.keys(BATTLE_ARENAS).filter((a) => a !== "test");

async function save(tag: string, arenas: string[]): Promise<void> {
  const base = await captureUrl();
  const dir = join(STORE, tag);
  mkdirSync(dir, { recursive: true });
  const browser = await launchBrowser();
  try {
    for (const arena of arenas) {
      const t0 = Date.now();
      const { page, errors } = await openStill(browser, base, arena, {
        players: opt("players", "4"),
        query: opt("query", ""),
        throttle: Number(opt("throttle", "1")),
      });
      const moving: string[] = [];
      for (const v of VIEWS) {
        await goTo(page, v);
        const file = join(dir, `${arena}-${v}.png`);
        await page.screenshot({ path: file, type: "png" });
        rmSync(join(dir, `${arena}-${v}.mask.png`), { force: true });
        const u = await unstable(page, 3);
        if (u) moving.push(`${v} ${u.n} (by up to ${u.most})`);
      }
      await page.close();
      console.log(
        `${arena}: ${VIEWS.length} pictures, ${((Date.now() - t0) / 1000).toFixed(1)} s${errors.length ? `, PAGE ERRORS: ${errors[0]}` : ""}${moving.length ? `, NOT STILL (tools/shimmer.ts ${arena} --who): ${moving.join(", ")}` : ""}`,
      );
      if (errors.length || moving.length) process.exitCode = 1;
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
      [join(ROOT, "tools/pixdiff.py"), da, db, out, opt("tol", "2"), opt("allow", "0"), ...names],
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
