// Per-arena result cache for the headless sim tools (flowcheck, pickups, hitbox): a tool run for an arena is skipped
// when nothing it depends on changed, and its printed lines and files are replayed. The key is the content of every
// source file the tool imports (the sim, data/*.json; the arena definition modules left out) + the arena's own
// definition as data + the options, so editing one arena reruns only that arena and editing the sim reruns all.
//   await perArena({ list, defs, files })   // at the top of a tool that loops over arenas: reruns itself once per
//                                           // stale arena (several at a time), replays the rest, then exits
//   memoJson(tool, def, extra, compute)     // a value instead of a whole run
// Cache: ~/.cache/rushbattle/tools (shared by worktrees). --no-cache or RB_NO_CACHE=1 turns it off.
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { cpus, homedir } from "node:os";
import { basename, dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { heavy } from "./queue.ts";

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const CACHE = process.env.RB_TOOL_CACHE ?? join(homedir(), ".cache/rushbattle/tools");
const sha = (s: string | Buffer) => createHash("sha1").update(s).digest("hex");
const off = () => process.env.RB_NO_CACHE === "1" || process.argv.includes("--no-cache");

const IMPORT = /(?:from|import)\s*\(?\s*["'](\.{1,2}\/[^"']+)["']/g;
/** Files a module imports, transitively, by relative path (packages left out), paths relative to the repo. */
export function closure(entry: string, memo = new Map<string, string[]>()): Set<string> {
  const seen = new Set<string>();
  const walk = (f: string) => {
    if (seen.has(f) || !existsSync(join(ROOT, f))) return;
    seen.add(f);
    if (!/\.(ts|js|mjs)$/.test(f)) return;
    let deps = memo.get(f);
    if (!deps) {
      deps = [...readFileSync(join(ROOT, f), "utf8").matchAll(IMPORT)].map((m) =>
        relative(ROOT, resolve(ROOT, dirname(f), m[1])),
      );
      memo.set(f, deps);
    }
    for (const d of deps) walk(d);
  };
  walk(entry);
  return seen;
}

let codeKeys = new Map<string, string>();
/** Fingerprint of a tool's code and data, the arena definition modules aside. */
function codeKey(tool: string): string {
  let k = codeKeys.get(tool);
  if (!k) {
    const files = [...closure(relative(ROOT, tool))].filter((f) => !f.startsWith("src/sim/arenas/")).sort();
    k = sha(files.map((f) => f + sha(readFileSync(join(ROOT, f)))).join("|"));
    codeKeys.set(tool, k);
  }
  return k;
}

/** JSON that survives Infinity / NaN. */
const pack = (v: unknown) =>
  JSON.stringify(v, (_k, x) => (typeof x === "number" && !Number.isFinite(x) ? { $n: String(x) } : x));
const unpack = (s: string) =>
  JSON.parse(s, (_k, x) => (x && typeof x === "object" && "$n" in x ? Number((x as { $n: string }).$n) : x));

export function arenaKey(tool: string, def: unknown, extra: unknown = ""): string {
  return sha(codeKey(tool) + sha(pack(def)) + pack(extra));
}

/** `compute()` once per (tool code, arena definition, extra). */
export function memoJson<T>(tool: string, def: unknown, extra: unknown, compute: () => T): T {
  if (off()) return compute();
  const f = join(CACHE, `${basename(tool, ".ts")}-${arenaKey(tool, def, extra)}.json`);
  if (existsSync(f)) return unpack(readFileSync(f, "utf8")) as T;
  const v = compute();
  mkdirSync(CACHE, { recursive: true });
  writeFileSync(f, pack(v));
  return v;
}

/**
 * For a tool that loops over arenas and whose work per arena is independent: runs the tool once per arena as a child
 * process (up to `jobs` at a time), or replays an arena's cached output and files when nothing changed, then exits
 * with the worst exit code. Returns at once inside such a child (the tool then does its normal work for its one
 * arena) and when the cache is off.
 *   list: the arenas asked for; defs: their definitions; files(arena): the files the run writes for an arena;
 *   skip: true for runs that must not be cached (debug options).
 */
export async function perArena(o: {
  list: string[];
  defs: Record<string, unknown>;
  files?: (arena: string) => string[];
  skip?: boolean;
  jobs?: number;
}): Promise<void> {
  if (process.env.RB_MEMO_CHILD === "1" || off() || o.skip) return void (await heavyIfLong());
  const tool = process.argv[1];
  const flags = process.argv.slice(2).filter((a) => a.startsWith("--"));
  const name = basename(tool, ".ts");
  mkdirSync(CACHE, { recursive: true });
  const plan = o.list.map((arena) => {
    const base = join(CACHE, `${name}-${arenaKey(tool, o.defs[arena], flags)}`);
    const files = o.files?.(arena) ?? [];
    const hit = existsSync(`${base}.out`) && files.every((_f, i) => existsSync(`${base}.f${i}`));
    return { arena, base, files, hit, out: "", code: 0 };
  });
  const todo = plan.filter((p) => !p.hit);
  if (todo.length) await heavy(`${name} ${todo.map((p) => p.arena).join(" ")}`);
  const jobs = Math.max(1, Math.min(o.jobs ?? 4, todo.length, cpus().length));
  let next = 0;
  await Promise.all(
    Array.from({ length: jobs }, async () => {
      while (next < todo.length) {
        const p = todo[next++];
        await new Promise<void>((done) => {
          const c = spawn(process.execPath, [...process.execArgv, tool, p.arena, ...flags], {
            env: { ...process.env, RB_MEMO_CHILD: "1" },
            stdio: ["ignore", "pipe", "inherit"],
          });
          c.stdout.on("data", (d) => (p.out += d));
          c.on("close", (code) => {
            p.code = code ?? 1;
            if (!p.code && p.files.every((f) => existsSync(f))) {
              p.files.forEach((f, i) => copyFileSync(f, `${p.base}.f${i}`));
              writeFileSync(`${p.base}.out`, p.out);
            }
            done();
          });
        });
      }
    }),
  );
  // in the order asked for; lines every run prints (a header) once
  const said = new Set<string>();
  for (const p of plan) {
    if (p.hit) {
      p.out = readFileSync(`${p.base}.out`, "utf8");
      p.files.forEach((f, i) => (mkdirSync(dirname(f), { recursive: true }), copyFileSync(`${p.base}.f${i}`, f)));
    }
    const lines = p.out.replace(/\n$/, "").split("\n");
    const head = lines.findIndex((l) => l.includes(p.arena));
    lines.forEach((l, i) => {
      if (i < head && said.has(l)) return;
      if (i < head) said.add(l);
      console.log(l);
    });
    if (p.hit) console.log(`   (${p.arena}: unchanged since the last run, replayed; --no-cache to rerun)`);
  }
  process.exit(Math.max(0, ...plan.map((p) => p.code)));
}

/** A sim tool running uncached takes a heavy-job slot like any other long job. */
async function heavyIfLong(): Promise<void> {
  if (process.env.RB_MEMO_CHILD !== "1")
    await heavy(`${basename(process.argv[1], ".ts")} ${process.argv.slice(2).join(" ")}`);
}
