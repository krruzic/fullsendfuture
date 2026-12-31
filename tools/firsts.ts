// What the first of everything in a battle costs the main thread against the ones after it: the first kill, the first
// shot, blast and pickup of each kind, respawn, shield ... (docs/handoff/perf4-cpu.md). What is dearer the first time
// belongs in the loading card's rehearsal (Game.rehearse).
//   node --experimental-transform-types tools/firsts.ts [--url=<served build>] [--arena=stadium] [--views=4] [--secs=60]
//     [--dear=20 (lists each run's dearest frames)] [--force] [--profile=kill[,hit...]] [--top=30] [--runs=3] [--query=meteors=heavy] [--throttle=1]
// Plays `?watch` in real time through the loading card. --force makes everything happen in turn (each weapon handed out,
// shields, invisibility, deaths), else the battle is as it falls. --profile: V8's profile of those events' first frame
// against the middle of the later ones, function by function (a readable build: vite build --minify false).
import { captureUrl, launchBrowser } from "./lib/capture.ts";

const opt = (k: string, d: string) =>
  process.argv
    .find((a) => a === `--${k}` || a.startsWith(`--${k}=`))
    ?.slice(k.length + 3)
    .replace(/^$/, "1") ?? d;
const base = opt("url", "") || (await captureUrl());
const kinds = opt("profile", "").split(",").filter(Boolean);
const secs = Number(opt("secs", "60")),
  top = Number(opt("top", "30"));

type Frame = { t: number; ms: number; ev: string[]; w: number };
type Node = { id: number; callFrame: { functionName: string; url: string; lineNumber: number }; children?: number[] };
type Profile = { nodes: Node[]; startTime: number; samples: number[]; timeDeltas: number[] };

const HOOK = ([force, secs]: [boolean, number]) => {
  localStorage.setItem(
    "rushbattle.save.v1",
    JSON.stringify({
      v: 2,
      settings: { quality: "high", shadows: 1, ao: 2, refl: 0, fps: 1, announcer: "full", subtitles: true },
    }),
  );
  const W = window as any;
  W.__clockMark = function clockMark() {
    const t = performance.now();
    while (performance.now() < t + 3);
    return t;
  };
  const wait = () => {
    if (W.fe?.current !== "match" || W.rb?.mode !== "match") return void setTimeout(wait, 1);
    const rb = W.rb,
      frames: Frame[] = (W.__frames = []),
      run = rb.frame.bind(rb),
      world = rb.world,
      step = world.step.bind(world);
    let ev: string[] = [],
      n = 0;
    const KINDS = ["gatling", "grenade", "missile", "sonic", "mine", "plasma", "rocket", "ram", "pea"];
    world.step = (cmds: any[]) => {
      if (force && !world.over && world.time > 3) {
        const slot = Math.floor(n / 120);
        if (n % 120 === 0)
          world.cars.forEach((c: any, i: number) => {
            if (!c.alive) return;
            ((c.weapon = KINDS[(slot + i * 2) % KINDS.length]), (c.ammo = 6), (c.pickup = -1));
            const what = (slot + i) % 9;
            if (what === 1) (ev.push("shield"), (c.shieldUntil = world.time + 2.2));
            if (what === 3) (ev.push("invisible"), (c.invisUntil = world.time + 2.2));
            if (what === 5) (ev.push("low hp"), (c.hp = c.T.car.hp * 0.14));
            if (what === 7) ((c.hp = 0.01), (c.safeUntil = c.shieldUntil = 0));
          });
        cmds = cmds.map((c) => ({ ...c, fire: n % 40 < 30, wings: n % 300 > 200 }));
        n++;
      }
      const out = step(cmds);
      // (the battle's own mark: every event and where the cars are, to a tick all runs reach)
      if (world.time <= secs)
        for (const c of JSON.stringify([world.tick, world.events, world.cars.map((c: any) => [c.body.pos, c.hp])]))
          W.__print = (Math.imul(W.__print ?? 7, 31) + c.charCodeAt(0)) | 0;
      for (const e of world.events)
        ev.push(e.type + (e.weapon ? ` ${e.weapon}` : e.kind ? ` ${e.kind}` : e.what ? ` ${e.what}` : ""));
      return out;
    };
    rb.frame = (at?: number) => {
      const t = performance.now();
      ev = [];
      run(at);
      frames.push({ t, ms: performance.now() - t, ev, w: world.time });
    };
  };
  wait();
};

const mid = (a: number[]) => [...a].sort((x, y) => x - y)[a.length >> 1] ?? NaN;
const firsts = new Map<string, { first: number[]; later: number[]; at: number }>();
const costs = new Map<string, { first: number[]; later: number[] }>();
const add = <T>(m: Map<string, T>, k: string, make: () => T): T => m.get(k) ?? (m.set(k, make()), m.get(k)!);

for (let r = 0; r < Number(opt("runs", "3")); r++) {
  const browser = await launchBrowser();
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  await page.addInitScript(HOOK, [!!opt("force", ""), secs] as [boolean, number]);
  page.on("console", (m) => /TRYOUT|try-out|rror/.test(m.text()) && console.log(`  page: ${m.text().slice(0, 300)}`));
  page.on("pageerror", (e) => console.log(`  page: ${e.stack ?? e}`));
  const cdp = await page.context().newCDPSession(page);
  if (opt("throttle", "")) await cdp.send("Emulation.setCPUThrottlingRate", { rate: Number(opt("throttle", "1")) });
  await page.goto(
    `${base}/?watch&seed=7&kills=${opt("kills", "0")}&time=20&arena=${opt("arena", "stadium")}&${opt("query", "")}`,
  );
  await page.waitForFunction(() => (window as any).__frames, null, { timeout: 180000, polling: 1 });
  let mark = 0;
  if (kinds.length) {
    await cdp.send("Profiler.enable");
    await cdp.send("Profiler.setSamplingInterval", { interval: 50 });
    await cdp.send("Profiler.start");
    mark = await page.evaluate(() => (window as any).__clockMark());
  }
  await page.waitForFunction(
    (s) => (window as any).rb.world.time > s || (window as any).fe.current === "results",
    secs,
    { timeout: 600000, polling: 200 },
  );
  const profile = kinds.length ? ((await cdp.send("Profiler.stop")).profile as unknown as Profile) : null;
  const F: Frame[] = await page.evaluate(() => (window as any).__frames);
  const print: number = await page.evaluate(() => (window as any).__print);
  await browser.close();

  const quiet = mid(F.map((f) => f.ms));
  const open = F.slice(0, 20).map((f) => f.ms);
  console.log(`  the opening frames: ${open.map((x) => x.toFixed(0)).join(" ")} ms`);
  console.log(
    `run ${r}: ${F.length} frames, the middle one ${quiet.toFixed(1)} ms of script; battle ${(print >>> 0).toString(16)}`,
  );
  const dear = F.slice(20).filter((f) => f.ms > quiet * 2.4);
  for (const f of dear.slice(0, Number(opt("dear", "0"))))
    console.log(
      `  ${f.w.toFixed(2).padStart(6)} s +${((f.t - F[0].t) / 1000).toFixed(1)}: ${f.ms.toFixed(0)} ms ${f.ev.join(", ")}`,
    );
  const seen = new Map<string, Frame[]>();
  for (const f of F) for (const e of new Set(f.ev)) add(seen, e, () => []).push(f);
  for (const [e, list] of seen) {
    const x = add(firsts, e, () => ({ first: [], later: [], at: list[0].w }));
    x.first.push(list[0].ms);
    x.later.push(...list.slice(1).map((f) => f.ms));
  }
  if (!profile) continue;

  const node = new Map(profile.nodes.map((n) => [n.id, n])),
    up = new Map<number, number>();
  for (const n of profile.nodes) for (const c of n.children ?? []) up.set(c, n.id);
  const name = (n: Node) => {
    const c = n.callFrame;
    return `${c.functionName || "(anonymous)"} ${c.url.split("/").pop()?.split("-")[0].split("?")[0] ?? ""}:${c.lineNumber + 1}`;
  };
  const stacks = new Map<number, string[]>();
  const stack = (id: number): string[] =>
    stacks.get(id) ??
    (stacks.set(id, [
      ...new Set([
        `= ${name(node.get(id)!)}`,
        name(node.get(id)!),
        ...(up.has(id) ? stack(up.get(id)!).filter((s) => !s.startsWith("= ")) : []),
      ]),
    ]),
    stacks.get(id)!);
  let t = profile.startTime;
  const T = profile.timeDeltas.map((d) => (t += d) / 1000);
  const clock = T[profile.samples.findIndex((s) => name(node.get(s)!).startsWith("clockMark"))] - mark;
  const cost = (f: Frame): Map<string, number> => {
    const out = new Map<string, number>();
    let lo = 0,
      hi = T.length;
    while (lo < hi) T[(lo + hi) >> 1] - clock < f.t ? (lo = ((lo + hi) >> 1) + 1) : (hi = (lo + hi) >> 1);
    for (let i = lo; i < T.length && T[i] - clock <= f.t + f.ms; i++)
      for (const s of stack(profile.samples[i])) out.set(s, (out.get(s) ?? 0) + profile.timeDeltas[i] / 1000);
    return out;
  };
  for (const k of kinds) {
    const list = [...seen].filter(([e]) => e.startsWith(k)).flatMap(([, l]) => l);
    const fs = [...new Set(list)].sort((a, b) => a.t - b.t);
    if (fs.length < 2) continue;
    const first = cost(fs[0]),
      rest = fs.slice(1).map(cost);
    for (const s of first.keys()) {
      const c = add(costs, `${k}|${s}`, () => ({ first: [], later: [] }));
      c.first.push(first.get(s)!);
      c.later.push(mid(rest.map((m) => m.get(s) ?? 0)));
    }
  }
}
console.log("ms of script in the frame that has it: the first (middle of the runs; each) against the later ones");
for (const [e, x] of [...firsts].sort((a, b) => a[1].at - b[1].at))
  console.log(
    `${e.padEnd(18)} ${x.at.toFixed(1).padStart(5)} s  first ${mid(x.first).toFixed(1).padStart(5)} (${x.first.map((v) => v.toFixed(0)).join(" ")})  later ${mid(x.later).toFixed(1).padStart(5)}  of ${x.later.length}`,
  );
for (const k of kinds) {
  console.log(`\n${k}: the first frame's functions, with what they call ("=": without), dearest over the later ones`);
  const rows = [...costs]
    .filter(([s]) => s.startsWith(`${k}|`))
    .map(([s, c]) => ({ s: s.slice(k.length + 1), a: mid(c.first), b: mid(c.later) }))
    .sort((x, y) => y.a - y.b - (x.a - x.b));
  for (const own of [false, true])
    for (const x of rows.filter((q) => q.s.startsWith("= ") === own).slice(0, own ? top / 2 : top))
      console.log(`  ${x.a.toFixed(2).padStart(6)} later ${x.b.toFixed(2).padStart(5)}  ${x.s}`);
}
