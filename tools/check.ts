// `pnpm check`: typecheck, the node tests (on workers, tools/testpar.ts) and prettier, side by side.
//   pnpm check              everything (what must pass before a commit lands on master)
//   pnpm check --changed    while iterating: only the test files that import (directly or not) a file changed since
//                           master (committed on this branch, uncommitted, untracked), and prettier on changed files;
//                           the typecheck is always whole. Prints what it chose.
//   pnpm check --release    everything, plus the release gate: no arena may ship a draft lightmap (pnpm bake --draft), and
//                           every shader of every quality preset in every arena links in Chromium on OpenGL within the
//                           preset's budget of uniforms (tools/shadercheck.ts; the light presets on SwiftShader too), and
//                           nothing of an arena is used or held after the next has taken its place (tools/leakcheck.ts)
import { execFileSync, spawn } from "node:child_process";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { closure } from "./lib/memo.ts";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
process.chdir(ROOT);
const args = process.argv.slice(2);
const changedOnly = args.includes("--changed");
const release = args.includes("--release");
const NODE = [process.execPath, "--experimental-transform-types", "--no-warnings"];
const PRETTY = ["src/**/*.ts", "test/**/*.ts", "tools/**/*.ts", "site/**/*.ts"];

const git = (...a: string[]) => execFileSync("git", a, { encoding: "utf8" }).split("\n").filter(Boolean);

/** Files that differ from master: this branch's commits, uncommitted edits, untracked files. */
function changedFiles(): string[] {
  let base = "HEAD";
  try {
    base = git("merge-base", "HEAD", "master")[0] ?? "HEAD";
  } catch {
    // no master here: uncommitted changes only
  }
  return [...new Set([...git("diff", "--name-only", base), ...git("ls-files", "--others", "--exclude-standard")])];
}

/** Test selection for a set of changed files: patterns for tools/testpar.ts, or null = run everything. */
function select(changed: string[]): string[] | null {
  const memo = new Map<string, string[]>();
  const suites = readdirSync("test")
    .filter((f) => f.endsWith(".ts") && f !== "select.ts")
    .map((f) => f.slice(0, -3));
  const code = changed.filter((f) => /^(src|data|test|public\/light)\//.test(f) || f === "package.json");
  if (code.some((f) => f === "package.json" || f === "test/select.ts")) return null;
  const pick = new Set<string>();
  // test/run.ts imports the other suites: its own tests depend on what it imports apart from them
  const ownDeps = (s: string) => {
    if (s !== "run") return closure(`test/${s}.ts`, memo);
    const all = new Set<string>(["test/run.ts"]);
    const src = readFileSync("test/run.ts", "utf8");
    for (const m of src.matchAll(/(?:from|import)\s*\(?\s*["'](\.{1,2}\/[^"']+)["']/g)) {
      const d = relative(ROOT, resolve("test", m[1]));
      if (!d.startsWith("test/")) for (const x of closure(d, memo)) all.add(x);
    }
    return all;
  };
  for (const s of suites) {
    const deps = ownDeps(s);
    if (code.some((f) => deps.has(f))) pick.add(`@${s}`);
  }
  // read from disk by the tests, not imported
  if (changed.some((f) => f.startsWith("public/light/"))) pick.add("lightmap");
  if (pick.size >= suites.length) return null;
  return [...pick];
}

type Job = { name: string; cmd: string[] };
const jobs: Job[] = [{ name: "typecheck", cmd: ["node_modules/.bin/tsc", "--noEmit", "-p", "."] }];
const prettier = (files: string[]) => [
  "node_modules/.bin/prettier",
  ...["--check", "--cache", "--cache-location", "node_modules/.cache/prettier/.cache", "--log-level", "warn"],
  ...files,
];
if (changedOnly) {
  const changed = changedFiles();
  const sel = select(changed);
  const ts = changed.filter((f) => /^(src|test|tools|site)\/.*\.ts$/.test(f) && existsSync(f));
  console.log(
    `--changed: ${changed.length} files differ from master; tests: ${sel === null ? "all" : sel.length ? sel.join(" ") : "none needed"}`,
  );
  if (sel === null) jobs.push({ name: "tests", cmd: [...NODE, "tools/testpar.ts"] });
  else if (sel.length) jobs.push({ name: "tests", cmd: [...NODE, "tools/testpar.ts", "--workers=4", ...sel] });
  if (ts.length) jobs.push({ name: "prettier", cmd: prettier(ts) });
} else {
  jobs.push({ name: "tests", cmd: [...NODE, "tools/testpar.ts"] });
  jobs.push({ name: "prettier", cmd: prettier(PRETTY) });
}

let bad = 0;
if (release) {
  const drafts = readdirSync("public/light")
    .filter((f) => f.endsWith(".json"))
    .filter((f) => (JSON.parse(readFileSync(join("public/light", f), "utf8")) as { draft?: boolean }).draft)
    .map((f) => f.slice(0, -5));
  if (drafts.length) {
    bad++;
    console.log(`FAIL release: draft lightmaps (${drafts.join(", ")}): pnpm bake ${drafts.join(" ")}`);
  } else console.log("ok   release: no draft lightmaps");
}

const t0 = Date.now();
const run = (jobs: Job[]) =>
  Promise.all(
    jobs.map(
      (j) =>
        new Promise<void>((done) => {
          const c = spawn(j.cmd[0], j.cmd.slice(1), { stdio: ["ignore", "pipe", "pipe"] });
          let out = "";
          c.stdout.on("data", (d) => (out += d));
          c.stderr.on("data", (d) => (out += d));
          c.on("close", (code) => {
            if (code) bad++;
            const secs = ((Date.now() - t0) / 1000).toFixed(0);
            const tail = out.trim().split("\n");
            const last =
              j.name === "tests" || j.name.startsWith("shaders") || j.name.startsWith("arenas")
                ? `: ${tail[tail.length - 1]}`
                : "";
            console.log(`${code ? "FAIL" : "ok  "} ${j.name} (${secs} s)${code ? "" : last}`);
            if (code) console.log(out.trim());
            done();
          });
        }),
    ),
  );
await run(jobs);
if (release) {
  // (after the rest, one at a time: they take the graphics card)
  const shaders = (name: string, ...a: string[]): Job => ({ name, cmd: [...NODE, "tools/shadercheck.ts", ...a] });
  await run([shaders("shaders (OpenGL, five presets, ten arenas)", "--angle=gl")]);
  await run([
    shaders(
      "shaders (SwiftShader, LOW and MOBILE)",
      "--angle=swiftshader",
      "--presets=low,mobile",
      "--arenas=stadium,downtown,dungeon",
    ),
  ]);
  await run([{ name: "arenas one after the other (OpenGL, five presets)", cmd: [...NODE, "tools/leakcheck.ts"] }]);
}
process.exitCode = bad ? 1 : 0;
