// Frame cost on the owner's test machine (a Ryzen 5 3400G with its own graphics; docs/perf-rig.md): builds a commit or
// a worktree, puts it on the machine, opens it in the machine's own Chromium on its own screen, plays a four-CPU
// battle in four views that is the same battle frame for frame on every run, and prints what the frames cost.
//   node tools/perf3400.ts [--commit=<rev|worktree>] [--vs=<rev|worktree>] [--config=owner|high] [--arenas=a,b|all]
//     [--runs=3] [--modes=clean,vsync,cpu,gpu,fine,deep,calls,trace,profile] [--frames=1500] [--warm=300] [--seed=7]
//     [--views=2] [--daytime=night] [--over=1] [--query=aa=off] [--label=x] [--rest=45] [--flags="--use-angle=vulkan"] [--eval="rb.hud.canvas.style.display = 'none'"]
//   node tools/perf3400.ts --status
// --commit: "." (this worktree as it stands, the default), a worktree's path or name, or any git revision.
// --rest: seconds the machine stands idle between two runs. --vs: the one to compare with: the two take turns, run by run, and the table says how much faster the first is and how
// sure that is. Modes: clean (no vsync, a step of 1/60 s a frame: the frame's true cost), vsync (what a player sees, in
// real time), cpu / gpu (per pass and view), fine (the GPU per kind of thing in the views), deep (and per
// object of the surroundings), calls (GL calls per pass),
// trace (Chromium's own trace; vtrace: with vsync, over --warm and --frames), profile (V8's, on a readable build), settle (vsync with the render scale left free).
// --eval: a line of script run in the page as the battle starts (rb: the game, R: its renderer), on the first side only:
// with --vs=. it says what something costs by switching it off, before anyone writes code.
// The render scale is pinned (PIN) in every mode but settle. The machine is locked for the run: others queue.
import { readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import {
  type Browser,
  deploy,
  launch,
  lock,
  ready,
  ROOT,
  sample,
  type Sample,
  save,
  status,
  treeOf,
} from "./perf3400/device.ts";

const argv = process.argv.slice(2);
const opt = (k: string, d = ""): string => {
  const i = argv.findIndex((a) => a === `--${k}` || a.startsWith(`--${k}=`));
  if (i < 0) return d;
  const a = argv[i];
  return a.includes("=") ? a.slice(a.indexOf("=") + 1) : argv[i + 1]?.startsWith("--") ? "1" : (argv[i + 1] ?? "1");
};
const say = (s: string) => console.log(`[${new Date().toTimeString().slice(0, 8)}] ${s}`);

if (argv.includes("--status")) {
  console.log((await status()).trim());
  process.exit(0);
}

const ARENAS = [
  "stadium",
  "melee",
  "tundra",
  "atomic",
  "downtown",
  "plaza",
  "roadkill",
  "dungeon",
  "hirise",
  "station",
];
const CONFIGS: Record<string, object> = {
  // (the owner's: video HIGH, reflections off, ambient occlusion HIGH, shadows LOW)
  owner: { quality: "high", shadows: 1, ao: 2, refl: 0, fps: 1 },
  high: { quality: "high", shadows: 2, ao: 2, refl: 2, fps: 1 },
};
/** Where HIGH's own pacing settles on this machine at 1920 x 1080 in four views (--modes=settle, 2026-12-28): its floor,
 * 1200 x 676, in every arena, with either set of passes. */
const PIN: Record<string, number> = { owner: 0.625, high: 0.625 };

const config = opt("config", "owner");
if (!CONFIGS[config]) throw new Error(`--config: ${Object.keys(CONFIGS).join(" or ")}`);
const arenas = opt("arenas", "all") === "all" ? ARENAS : opt("arenas").split(",");
const runs = Number(opt("runs", "3"));
const modes = opt("modes", "clean").split(",");
const frames = Number(opt("frames", "1500")),
  warm = Number(opt("warm", "300"));
const seed = opt("seed", "7"),
  daytime = opt("daytime"),
  more = opt("query");
const over = Number(opt("over", String(PIN[config])));
const views = Number(opt("views", "4"));

interface Result {
  mode: string;
  arena: string;
  build: string;
  run: number;
  renderer: string;
  size: number[];
  t: number[];
  js: number[];
  gpu: number[];
  over: number[];
  overT?: number[];
  sect: Record<string, number[]>;
  labels: Record<string, { ms: number; gpu: number; n: Record<string, number> }>;
  perGpu: Record<string, number[]>;
  long: object[];
  world: number[];
  missing?: string[];
  threads: Record<string, number>;
  machine: { sclk: number[]; gpu: number[]; cpu: number[]; rss: number };
}

const mean = (a: number[]) => a.reduce((s, x) => s + x, 0) / Math.max(1, a.length);
const sd = (a: number[]) =>
  a.length < 2 ? 0 : Math.sqrt(a.reduce((s, x) => s + (x - mean(a)) ** 2, 0) / (a.length - 1));
const pct = (a: number[], p: number) => [...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * p))];
export const deltas = (r: { t: number[] }) => r.t.slice(1).map((x, i) => x - r.t[i]);

const PROBE = readFileSync(join(ROOT, "tools/perf3400/probe.js"), "utf8");
const UNCAPPED = ["--disable-frame-rate-limit", "--disable-gpu-vsync"];
const CATS = [
  ...["toplevel", "gpu", "viz", "cc", "blink", "v8", "disabled-by-default-v8.gc", "devtools.timeline"],
  ...[
    "disabled-by-default-devtools.timeline",
    "disabled-by-default-gpu.service",
    "blink.user_timing",
    "loading",
    "media",
    "audio",
    "base",
    "ipc",
    "mojom",
    "disabled-by-default-v8.compile",
  ],
];

/** ms of CPU a frame, by thread kind. */
function perThread(a: Sample, b: Sample, n: number): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(b.threads)) {
    const ms = ((v - (a.threads[k] ?? 0)) * 1000) / n;
    const kind = k.replace(/#\d+$/, "").replace(/(ThreadPool\w*?)\d*$/, "$1");
    if (ms > 0.002) out[kind] = (out[kind] ?? 0) + ms;
  }
  return Object.fromEntries(Object.entries(out).sort((x, y) => y[1] - x[1]));
}

async function play(build: string, arena: string, mode: string, run: number, change: string): Promise<Result> {
  const real = mode === "vsync" || mode === "settle" || mode === "vtrace";
  const pin = mode !== "settle";
  const cfg = {
    mode: mode === "trace" || mode === "profile" || real ? "clean" : mode,
    settings: CONFIGS[config],
    every: real ? null : 1 / 60,
    frames: mode === "trace" ? 240 : frames,
    warm,
    pin,
    change,
  };
  let b: Browser | null = null;
  try {
    b = await launch(build, [...(real ? [] : UNCAPPED), ...opt("flags").split(" ").filter(Boolean)]);
    const { cdp } = b;
    await cdp.send("Runtime.addBinding", { name: "rigEvent" });
    await cdp.send("Page.addScriptToEvaluateOnNewDocument", {
      source: `if (location.protocol === "http:") window.__rigCfg = ${JSON.stringify(cfg)};\n${PROBE}`,
    });
    const errors: string[] = [];
    const seen = new Map<string, () => void>();
    let broke: (e: Error) => void = () => undefined;
    const when = (what: string) => new Promise<void>((ok) => seen.set(what, ok));
    cdp.listen((m) => {
      if (m.method === "Runtime.bindingCalled") {
        if (m.params.payload === "error") broke(new Error("the probe failed in the page"));
        seen.get(m.params.payload)?.();
      }
      if (m.method === "Runtime.exceptionThrown")
        errors.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
      if (m.method === "Runtime.consoleAPICalled" && m.params.type === "error")
        errors.push(
          m.params.args.map((x: { value?: unknown; description?: string }) => x.value ?? x.description).join(" "),
        );
    });
    const begin = when("begin"),
      end = when("end"),
      done = when("done");
    const limit = setTimeout(
      () => broke(new Error(`nothing after 240 s (${errors.join(" | ") || "no error"})`)),
      240000,
    );
    const failed = new Promise<never>((_, no) => (broke = no));
    failed.catch(() => undefined);
    const q = new URLSearchParams({ watch: "", arena, seed, kills: "0", time: "20", ...(daytime ? { daytime } : {}) });
    if (pin) q.set("over", String(over));
    // (that is a dev URL, past the menus and the settings kept: the config by its switches)
    if (views < 4) {
      const c = CONFIGS[config] as Record<string, number | string>;
      for (const k of ["shadows", "ao", "refl"]) q.set(k, ["off", "low", "high"][c[k] as number]);
      q.set("quality", String(c.quality));
      q.set("players", String(views));
      q.set("bots", String(4 - views));
    }
    for (const [k, v] of new URLSearchParams(more)) q.set(k, v);
    await cdp.send("Page.navigate", { url: b.url(q.toString()) });
    await Promise.race([begin, failed]);
    const file = join(ROOT, "runs/perf3400", `${label}-${arena}-${build.slice(0, 6)}-${run}`);
    if (mode === "trace" || mode === "vtrace")
      await cdp.send(
        "Tracing.start",
        { transferMode: "ReturnAsStream", traceConfig: { includedCategories: CATS, traceBufferSizeInKb: 900000 } },
        "",
      );
    if (mode === "profile") {
      await cdp.send("Profiler.enable");
      await cdp.send("Profiler.setSamplingInterval", { interval: 200 });
      await cdp.send("Profiler.start");
    }
    const s0 = await sample();
    await Promise.race([end, failed]);
    const s1 = await sample();
    if (mode === "profile") save(`${file}.cpuprofile`, (await cdp.send("Profiler.stop")).profile);
    if (mode === "trace" || mode === "vtrace") {
      const got = new Promise<string>((ok) =>
        cdp.listen((m) => m.method === "Tracing.tracingComplete" && ok(m.params.stream)),
      );
      await cdp.send("Tracing.end", {}, "");
      const handle = await got;
      const parts: string[] = [];
      for (;;) {
        const r = await cdp.send("IO.read", { handle, size: 1 << 22 }, "");
        parts.push(r.base64Encoded ? Buffer.from(r.data, "base64").toString() : r.data);
        if (r.eof) break;
      }
      save(`${file}.trace.json`, {});
      writeFileSync(`${file}.trace.json`, parts.join(""));
    }
    await Promise.race([done, failed]);
    clearTimeout(limit);
    const r = JSON.parse(await cdp.eval<string>("window.__rig.result()")) as Result;
    // (what the samples saw is a little shorter than the frames: a frame's share by the clock)
    const ms = mean(deltas(r));
    r.threads = perThread(s0, s1, ((s1.at - s0.at) * 1000) / ms);
    r.machine = {
      sclk: [s0.sclk, s1.sclk],
      gpu: [s0.temp.gpu, s1.temp.gpu],
      cpu: [s0.temp.cpu, s1.temp.cpu],
      rss: s1.rss,
    };
    if (opt("shot")) {
      const shot = await cdp.send("Page.captureScreenshot", { format: "png" });
      save(`${file}.png`, {});
      writeFileSync(`${file}.png`, Buffer.from(shot.data, "base64"));
    }
    if (errors.length) say(`  page errors: ${[...new Set(errors)].slice(0, 3).join(" | ").slice(0, 400)}`);
    return Object.assign(r, { arena, run, mode, build });
  } finally {
    await b?.close();
  }
}

// ── the run ──

const label = opt("label") || new Date().toISOString().slice(5, 16).replace(/[-:]/g, "").replace("T", "-");
const sides = [opt("commit", "."), ...(opt("vs") ? [opt("vs")] : [])].map((w) => ({ what: w, ...treeOf(w) }));
await ready();
const plain = modes.some((m) => m !== "profile"),
  readable = modes.includes("profile");
const ids: { name: string; id: string; read: string }[] = [];
for (const s of sides)
  ids.push({
    name: s.name,
    id: plain ? await deploy(s.tree, false, say) : "",
    read: readable ? await deploy(s.tree, true, say) : "",
  });
const release = await lock(`${basename(ROOT)} ${argv.join(" ")}`, say);
const results: Result[] = [];
try {
  // (a machine that has stood idle is cool, and its first run a few percent faster than all the others)
  if (modes.includes("clean")) {
    say("warming the machine up (a run that does not count)");
    await play(ids[0].id, arenas[0], "clean", -1, "").catch(() => undefined);
  }
  for (const mode of modes)
    for (const arena of arenas)
      for (let run = 0; run < (["clean", "vsync", "vtrace"].includes(mode) ? runs : 1); run++)
        // (the two sides take turns, and turns at going first)
        for (let k = 0; k < ids.length; k++) {
          const i = (k + run) % ids.length;
          const id = mode === "profile" ? ids[i].read : ids[i].id,
            change = i ? "" : opt("eval");
          // (nothing runs meanwhile: the browser of the last run is closed)
          if (results.length) await new Promise((r) => setTimeout(r, Number(opt("rest", "0")) * 1000));
          let r: Result;
          try {
            r = await play(id, arena, mode, run, change);
          } catch (e) {
            say(`${arena} ${mode}: ${(e as Error).message}; once more`);
            r = await play(id, arena, mode, run, change);
          }
          r.build = ids[i].name + (ids.length > 1 ? (i ? " (vs)" : "") : "");
          results.push(r);
          const d = deltas(r),
            m = mean(d);
          say(
            `${arena.padEnd(9)} ${mode.padEnd(7)} ${r.build} #${run}: ${(1000 / m).toFixed(1)} fps, ${m.toFixed(2)} ms ` +
              `(p95 ${pct(d, 0.95).toFixed(1)}, p99 ${pct(d, 0.99).toFixed(1)}, worst ${Math.max(...d).toFixed(0)}), js ${mean(r.js).toFixed(2)}, ` +
              `gpu ${mean(r.gpu.filter((x) => x >= 0)).toFixed(2)}, ${r.size[1]}x${r.size[2]}, ${r.machine.sclk[1]} MHz ${r.machine.gpu[1]} C`,
          );
          if (r.overT)
            for (const x of [...new Set(r.overT)].sort()) {
              const at = d.map((_, n) => n).filter((n) => r.overT![n] === x);
              say(
                `  scale ${x.toFixed(3)}: ${(at.reduce((s, n) => s + d[n], 0) / 1000).toFixed(1)} s, ` +
                  `gpu ${mean(at.map((n) => r.gpu[n]).filter((g) => g >= 0)).toFixed(2)}, late ${((at.filter((n) => d[n] > 25).length / Math.max(1, at.length)) * 100).toFixed(1)}%`,
              );
            }
          save(join(ROOT, "runs/perf3400", `${label}.json`), { argv, config, over, sides, results });
        }
} finally {
  release();
}

// ── the tables ──

const row = (...c: (string | number)[]) =>
  console.log(c.map((x, i) => (i ? String(x).padStart(9) : String(x).padEnd(20))).join(" "));
const of = (mode: string, arena: string, build?: string) =>
  results.filter((r) => r.mode === mode && r.arena === arena && (!build || r.build === build));
const builds = [...new Set(results.map((r) => r.build))];

for (const mode of ["clean", "vsync", "settle"]) {
  if (!modes.includes(mode)) continue;
  console.log(`\n${mode} · ${config} · ${mode === "settle" ? "free scale" : `scale ${over}`}`);
  row("arena", "fps", "ms", "+-", "p50", "p95", "p99", "worst", "late %", "js", "gpu", "gpu-proc");
  for (const arena of arenas)
    for (const b of builds) {
      const R = of(mode, arena, b);
      if (!R.length) continue;
      const D = R.flatMap(deltas);
      const m = R.map((r) => mean(deltas(r)));
      const thread = (r: Result) => r.threads["gpu-process/CrGpuMain"] ?? r.threads["gpu-process/chromium"] ?? 0;
      row(
        builds.length > 1 ? `${arena} ${b}` : arena,
        (1000 / mean(m)).toFixed(1),
        mean(m).toFixed(2),
        sd(m).toFixed(2),
        ...[0.5, 0.95, 0.99].map((p) => pct(D, p).toFixed(1)),
        Math.max(...D).toFixed(0),
        // (over 16.7 ms; with vsync, a refresh missed)
        ((D.filter((x) => x > (mode === "clean" ? 16.7 : 25)).length / D.length) * 100).toFixed(1),
        mean(R.map((r) => mean(r.js))).toFixed(2),
        mean(R.map((r) => mean(r.gpu.filter((x) => x >= 0)))).toFixed(2),
        mean(R.map(thread)).toFixed(2),
      );
    }
}

if (builds.length > 1 && modes.includes("clean")) {
  console.log(`\n${builds[0]} against ${builds[1]} (ms a frame, the pairs of runs; + is faster)`);
  row("arena", "before", "after", "gain %", "+- %");
  const all: number[] = [];
  for (const arena of arenas) {
    const [a, b] = builds.map((x) => of("clean", arena, x).map((r) => mean(deltas(r))));
    const gain = a.map((x, i) => (b[i] / x - 1) * 100);
    all.push(...gain);
    row(
      arena,
      mean(b).toFixed(2),
      mean(a).toFixed(2),
      mean(gain).toFixed(1),
      gain.length > 1 ? (sd(gain) / Math.sqrt(gain.length)).toFixed(1) : "?",
    );
  }
  row("all", "", "", mean(all).toFixed(1), all.length > 1 ? (sd(all) / Math.sqrt(all.length)).toFixed(1) : "?");
}

for (const mode of modes.filter((m) => ["cpu", "gpu", "fine", "deep"].includes(m))) {
  const what = mode === "cpu" ? "ms" : "gpu";
  for (const b of builds) {
    console.log(`\n${mode} ms a frame by pass, all views (${b})`);
    const R = arenas.flatMap((a) => of(mode, a, b));
    const sum = (r: Result) => {
      const o: Record<string, number> = {};
      for (const [k, v] of Object.entries(r.labels)) {
        const n = k.replace(/^v\d/, "views");
        o[n] = (o[n] ?? 0) + v[what];
      }
      return o;
    };
    const T = R.map(sum);
    row("pass", ...R.map((r) => r.arena.slice(0, 8)), "mean");
    const keys = [...new Set(T.flatMap((t) => Object.keys(t)))];
    const avg = (k: string) => mean(T.map((t) => t[k] ?? 0));
    for (const k of keys.sort((x, y) => avg(y) - avg(x)))
      if (avg(k) > 0.004) row(k, ...T.map((t) => (t[k] ?? 0).toFixed(2)), avg(k).toFixed(2));
    row(
      "all",
      ...T.map((t) =>
        Object.values(t)
          .reduce((s, x) => s + x, 0)
          .toFixed(2),
      ),
    );
  }
}

if (modes.includes("calls"))
  for (const b of builds) {
    const cols = [
      "gl",
      "draws",
      "tris",
      "programs",
      "textures",
      "uniforms",
      "vaos",
      "targets",
      "uploads",
      "upBytes",
      "texUploads",
    ];
    console.log(`\nGL calls a frame by pass, mean of ${arenas.length} arenas (${b})`);
    row("pass", ...cols);
    const o: Record<string, Record<string, number>> = {};
    for (const a of arenas)
      for (const r of of("calls", a, b))
        for (const [k, v] of Object.entries(r.labels)) {
          const t = (o[k.replace(/^v\d/, "views")] ??= {});
          for (const c of cols) t[c] = (t[c] ?? 0) + (v.n[c] ?? 0) / arenas.length;
        }
    for (const [k, v] of Object.entries(o).sort((x, y) => (y[1].gl ?? 0) - (x[1].gl ?? 0)))
      row(k, ...cols.map((c) => (v[c] >= 100 ? Math.round(v[c]) : +v[c].toFixed(1))));
  }
console.log(`\nruns/perf3400/${label}.json`);
process.exit(0);
