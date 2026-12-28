// Does the landing page play smoothly: scrolls it top to bottom at reading speed in Chromium and in the installed
// Firefox (WebDriver BiDi, a throwaway profile), at desktop and phone size (touch, 3x), and prints how many clips
// played at once, frames dropped of those decoded (getVideoPlaybackQuality) and screen frames that came late. Then, in
// Firefox with autoplay blocked: a play button must show and a tap must start the clip. Screens of each stop of a
// phone and a desktop go to --out.
// Usage: node --experimental-transform-types site/tools/plays.ts [--url=http://.../site/] [--out=runs/site/plays] [--in=firefox]
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { captureUrl, launchBrowser } from "../../tools/lib/capture.ts";

const arg = (k: string, d: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const URL_ = arg("url", "") || `${await captureUrl()}/site/`;
const OUT = arg("out", "runs/site/plays");
mkdirSync(OUT, { recursive: true });

const SIZES = [
  { name: "desktop", width: 1920, height: 1080, dpr: 1, phone: false },
  { name: "phone", width: 390, height: 844, dpr: 3, phone: true },
];
const SCROLL = `(async () => {
  const vs = [...document.querySelectorAll("video")];
  const last = vs.map(() => [0, 0]), sum = vs.map(() => [0, 0]);
  const count = [];
  let late = 0, frames = 0, before = performance.now();
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  await wait(2500);
  const end = document.documentElement.scrollHeight - innerHeight, t0 = performance.now(), speed = 260;
  before = t0;
  for (;;) {
    const now = await new Promise(requestAnimationFrame);
    if (now - before > 34) late++;
    frames++;
    before = now;
    const y = ((now - t0) / 1000) * speed;
    scrollTo(0, Math.min(y, end));
    count.push(vs.filter((v) => !v.paused && v.readyState > 2).length);
    vs.forEach((v, i) => {
      const q = v.getVideoPlaybackQuality(), n = [q.totalVideoFrames, q.droppedVideoFrames];
      if (n[0] < last[i][0]) last[i] = [0, 0];
      sum[i][0] += n[0] - last[i][0];
      sum[i][1] += Math.max(0, n[1] - last[i][1]);
      last[i] = n;
    });
    if (y > end + speed) break;
  }
  const add = (k) => sum.reduce((a, s) => a + s[k], 0);
  return JSON.stringify({
    most: Math.max(...count),
    mean: +(count.reduce((a, b) => a + b, 0) / count.length).toFixed(1),
    clips: sum.map((s) => s.join("/")).join(" "),
    shown: add(0),
    dropped: add(1),
    late: late + " of " + frames,
  });
})()`;
const say = (who: string, json: string) => {
  const r = JSON.parse(json) as Record<string, number | string>;
  console.log(
    `${who}: at once ${r.most} at most, ${r.mean} on average; dropped ${r.dropped} of ${r.shown} frames ` +
      `(${((100 * Number(r.dropped)) / Math.max(1, Number(r.shown))).toFixed(1)}%); late screen frames ${r.late}; ` +
      `decoded/dropped per clip ${r.clips}`,
  );
};

// ── Chromium
const browser = await launchBrowser({ headless: true });
for (const s of arg("in", "chromium").includes("chromium") ? SIZES : []) {
  const ctx = await browser.newContext({
    viewport: { width: s.width, height: s.height },
    deviceScaleFactor: s.dpr,
    isMobile: s.phone,
    hasTouch: s.phone,
  });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => console.log(`  page error: ${e.message}`));
  await page.goto(URL_);
  say(`chromium ${s.name}`, (await page.evaluate(SCROLL)) as string);
  await ctx.close();
}
await browser.close();

// ── Firefox
type Bidi = { send(method: string, params: object): Promise<Record<string, never>>; close(): void };
async function firefox(prefs: Record<string, number | boolean>): Promise<Bidi> {
  const dir = mkdtempSync(join(tmpdir(), "rbff"));
  const all = {
    "browser.shell.checkDefaultBrowser": false,
    "datareporting.policy.dataSubmissionEnabled": false,
    ...prefs,
  };
  writeFileSync(
    join(dir, "user.js"),
    Object.entries(all)
      .map(([k, v]) => `user_pref("${k}", ${JSON.stringify(v)});`)
      .join("\n"),
  );
  const child = spawn("firefox", ["--headless", "--no-remote", "--profile", dir, "--remote-debugging-port", "0"], {
    stdio: ["ignore", "ignore", "pipe"],
  });
  process.once("exit", () => child.kill());
  const at = await new Promise<string>((done, fail) => {
    let text = "";
    child.stderr.on("data", (d) => {
      text += d;
      const m = /WebDriver BiDi listening on (ws:\S+)/.exec(text);
      if (m) done(m[1]);
    });
    setTimeout(() => fail(new Error("firefox did not start:\n" + text)), 30000).unref();
  });
  const ws = new WebSocket(`${at}/session`);
  await new Promise((done, fail) => ((ws.onopen = done), (ws.onerror = fail)));
  let id = 0;
  const open = new Map<number, (m: { result: never; error?: string; message?: string }) => void>();
  ws.onmessage = (e) => {
    const m = JSON.parse(String(e.data));
    open.get(m.id)?.(m);
  };
  const send: Bidi["send"] = (method, params) =>
    new Promise((done, fail) => {
      open.set(++id, (m) => (m.error ? fail(new Error(`${method}: ${m.message}`)) : done(m.result)));
      ws.send(JSON.stringify({ id, method, params }));
    });
  await send("session.new", { capabilities: {} });
  return {
    send,
    close: () => {
      ws.close();
      child.once("exit", () => rmSync(dir, { recursive: true, force: true }));
      child.kill();
    },
  };
}
const TOUCH = { "ui.primaryPointerCapabilities": 1, "ui.allPointerCapabilities": 1, "dom.w3c_touch_events.enabled": 1 };
for (const [s, blocked] of [
  [SIZES[0], false],
  [SIZES[1], false],
  [SIZES[1], true],
] as const) {
  const ff = await firefox({
    ...(s.phone ? TOUCH : {}),
    ...(blocked ? { "media.autoplay.default": 5, "media.autoplay.blocking_policy": 0 } : {}),
  });
  // (a tab of its own: the first one is a page of the browser's)
  const { context } = (await ff.send("browsingContext.create", { type: "tab" })) as unknown as { context: string };
  await ff.send("browsingContext.setViewport", {
    context,
    viewport: { width: s.width, height: s.height },
    devicePixelRatio: s.dpr,
  });
  await ff.send("browsingContext.navigate", { context, url: URL_, wait: "complete" });
  const run = async (expression: string) => {
    const r = (await ff.send("script.evaluate", {
      expression,
      target: { context },
      awaitPromise: true,
    })) as unknown as {
      result?: { value: string };
      exceptionDetails?: { text: string };
    };
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.text);
    return r.result?.value ?? "";
  };
  const shot = async (name: string) => {
    const r = (await ff.send("browsingContext.captureScreenshot", { context })) as unknown as { data: string };
    writeFileSync(`${OUT}/${name}.png`, Buffer.from(r.data, "base64"));
  };
  const pause = (ms: number) => run(`new Promise((r) => setTimeout(() => r(""), ${ms}))`);
  if (!blocked) {
    say(`firefox ${s.name}`, await run(SCROLL));
    const stops = Number(await run(`String(Math.ceil(document.documentElement.scrollHeight / innerHeight))`));
    for (let k = 0; k < stops; k++) {
      await run(`(scrollTo(0, ${k} * innerHeight * 0.95), "")`);
      await pause(900);
      await shot(`firefox-${s.name}-${k}`);
    }
  } else {
    await run(`(document.querySelector(".clip")?.scrollIntoView({ block: "center" }), "")`);
    await pause(4000);
    const state = `(() => { const c = document.querySelector(".clip"); if (!c) return "no .clip"; const v = c.querySelector("video"); return "button " + (c.querySelector("button").hidden ? "hidden" : "shown") + ", " + (v.paused ? "paused" : "playing at " + v.currentTime.toFixed(1)); })()`;
    console.log(`firefox phone, autoplay blocked: ${await run(state)}`);
    await shot("firefox-blocked");
    await ff.send("input.performActions", {
      context,
      actions: [
        {
          type: "pointer",
          id: "finger",
          parameters: { pointerType: "touch" },
          actions: [
            { type: "pointerMove", x: s.width / 2, y: s.height / 2 },
            { type: "pointerDown", button: 0 },
            { type: "pointerUp", button: 0 },
          ],
        },
      ],
    });
    await pause(1500);
    console.log(`  after a tap: ${await run(state)}`);
  }
  ff.close();
}
