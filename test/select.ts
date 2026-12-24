// Which tests a `pnpm test` process runs (test/run.ts asks for every test):
//   pnpm test <pattern ...>     only tests whose name contains a pattern (case-insensitive), or whose file does
//                               when the pattern starts with @ (`pnpm test @ui lightmap`)
//   RB_TEST_SHARD=i/n           this process is worker i of n (tools/testpar.ts): the tests are dealt out by their
//                               measured cost (node_modules/.cache/test-times.json), unknown ones round-robin
// A test's file is the test/*.ts that called test() (read from the stack).
import { readFileSync } from "node:fs";

const patterns = process.argv
  .slice(2)
  .filter((a) => !a.startsWith("--"))
  .map((p) => p.toLowerCase());
const [shard, shards] = (process.env.RB_TEST_SHARD ?? "0/1").split("/").map(Number);
export const TIMES = new URL("../node_modules/.cache/test-times.json", import.meta.url);
let known: Record<string, number> = {};
if (shards > 1)
  try {
    known = JSON.parse(readFileSync(TIMES, "utf8")) as Record<string, number>;
  } catch {
    // first run: round-robin
  }
// the same plan in every worker: costly tests first, each to the least loaded worker
const plan = new Map<string, number>();
const load = Array.from({ length: shards }, () => 0);
for (const [name, ms] of Object.entries(known).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))) {
  const k = load.indexOf(Math.min(...load));
  plan.set(name, k);
  load[k] += ms;
}
let fresh = 0;

function callerFile(): string {
  const files = (new Error().stack ?? "")
    .split("\n")
    .map((l) => l.match(/\/test\/([\w.-]+)\.ts/)?.[1])
    .filter((f): f is string => !!f && f !== "select");
  // a suite's tests are called through run.ts's test(): the innermost frame that is not run.ts, else run.ts itself
  return files.find((f) => f !== "run") ?? "run";
}

export function wanted(name: string): boolean {
  if (patterns.length) {
    const n = name.toLowerCase();
    const file = patterns.some((p) => p.startsWith("@")) ? callerFile() : "";
    if (!patterns.some((p) => (p.startsWith("@") ? file === p.slice(1) : n.includes(p)))) return false;
  }
  if (shards <= 1) return true;
  const k = plan.get(name) ?? fresh++ % shards;
  return k === shard;
}

/** Workers report each test's time so the next run is dealt out evenly. */
export function timed(name: string, ms: number): void {
  if (process.env.RB_TEST_TIMES) console.log(`@time ${Math.round(ms)} ${name}`);
}
