// `pnpm test`: the node tests (test/run.ts) on several workers. Each worker is the whole of test/run.ts running its
// share of the tests (test/select.ts deals them out by the time they took last run); the output is each worker's
// FAIL lines and one total. `pnpm test <pattern ...>` / `pnpm test @file` runs just those tests in one process.
// --workers=N (default: 6, RB_TEST_WORKERS), --serial = one process.
import { spawn } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { cpus } from "node:os";
import { fileURLToPath } from "node:url";
import { TIMES } from "../test/select.ts";

const args = process.argv.slice(2);
const patterns = args.filter((a) => !a.startsWith("--"));
const opt = (k: string) => args.find((a) => a.startsWith(`--${k}=`))?.split("=")[1];
// a test/run.ts from before test/select.ts runs everything in every process: then one process, no patterns
const shardable = readFileSync(new URL("../test/run.ts", import.meta.url), "utf8").includes("./select.ts");
if (!shardable && patterns.length) console.log("this test/run.ts has no test selection yet: running everything");
const want = !shardable ? 1 : Number(opt("workers") ?? process.env.RB_TEST_WORKERS ?? (patterns.length ? 1 : 6));
const N = args.includes("--serial") ? 1 : Math.max(1, Math.min(want, cpus().length));
const t0 = Date.now();
const times: Record<string, number> = {};
let passed = 0,
  failed = 0,
  crashed = 0;

await Promise.all(
  Array.from(
    { length: N },
    (_, i) =>
      new Promise<void>((done) => {
        const child = spawn(
          process.execPath,
          ["--experimental-transform-types", "--no-warnings", "test/run.ts", ...patterns],
          {
            cwd: fileURLToPath(new URL("..", import.meta.url)),
            env: { ...process.env, RB_TEST_SHARD: `${i}/${N}`, RB_TEST_TIMES: "1" },
            stdio: ["ignore", "pipe", "inherit"],
          },
        );
        let buf = "",
          total = false;
        child.stdout.on("data", (d) => (buf += d));
        child.on("close", (code) => {
          for (const line of buf.split("\n")) {
            const t = line.match(/^@time (\d+) (.*)$/);
            const sum = line.match(/^(\d+) passed, (\d+) failed$/);
            if (t) times[t[2]] = Number(t[1]);
            else if (sum) ((passed += Number(sum[1])), (failed += Number(sum[2])), (total = true));
            else if (line) console.log(line);
          }
          if (!total) (crashed++, console.log(`worker ${i} died (exit ${code}) before its total`));
          done();
        });
      }),
  ),
);
if (!patterns.length && !crashed && shardable) {
  mkdirSync(new URL(".", TIMES), { recursive: true });
  writeFileSync(TIMES, JSON.stringify(times));
}
if (patterns.length && !passed && !failed) console.log(`no test matches ${patterns.join(" ")}`);
const slow = Object.entries(times).sort((a, b) => b[1] - a[1]);
if (args.includes("--slow")) for (const [n, ms] of slow.slice(0, 25)) console.log(`${(ms / 1000).toFixed(1)} s  ${n}`);
console.log(
  `${passed} passed, ${failed} failed (${((Date.now() - t0) / 1000).toFixed(0)} s, ${N} worker${N > 1 ? "s" : ""})`,
);
process.exitCode = failed || crashed ? 1 : 0;
