// Live mix check in headless Chromium against the dev server (:5230): starts a match, unlocks audio, drives the
// cars by script (full throttle, a slide, firing), and samples the output meter after the limiter (window.rb.sound
// .meter()) every 100 ms: loudness (RMS dBFS), peaks, limiter gain reduction, live voices, sounds requested but
// missing from the bank, and whether the engine worklet came up. Prints a summary; non-zero exit on errors.
//   node --experimental-transform-types tools/audio/soundcheck.ts [--players 4] [--arena stadium] [--secs 20] [--solo music|sfx]
import { captureUrl, launchBrowser } from "../lib/capture.ts";

/** The capture server of this working tree (tools/lib/capture.ts), not the playtest server. */
const RB = await captureUrl();

const args = process.argv.slice(2);
const opt = (k: string, d: string) => (args.includes(`--${k}`) ? args[args.indexOf(`--${k}`) + 1] : d);
const players = opt("players", "2");
const arena = opt("arena", "stadium");
const secs = Number(opt("secs", "20"));
/** --solo music|sfx|engines: mute the other buses to measure one stem. */
const solo = opt("solo", "");

const browser = await launchBrowser({
  executablePath: "/usr/bin/chromium",
  headless: true,
  args: ["--autoplay-policy=no-user-gesture-required", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
});
const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
const errors: string[] = [];
page.on("console", (m) => {
  if (m.type() === "error" || m.type() === "warning") errors.push(m.text());
});
page.on("pageerror", (e) => errors.push(String(e)));
await page.goto(`${RB}/?players=${players}&arena=${arena}&weapon=rocket`);
await page.waitForFunction(() => (window as unknown as { rb?: unknown }).rb, null, { timeout: 60000 });
await page.mouse.click(10, 10);
await page.keyboard.press("Shift");
await page.waitForTimeout(1500);
if (solo)
  await page.evaluate((solo) => {
    const a = (window as unknown as { rb: { sound: { audio: { setLevel(b: string, v: number): void } } } }).rb.sound
      .audio;
    if (solo !== "music") a.setLevel("music", 0);
    if (solo === "music") a.setLevel("sfx", 0);
    if (solo === "engines") for (const b of ["music"]) a.setLevel(b, 0);
  }, solo);
// scripted driving: everyone floors it, P1 fires and slides, P2 weaves
await page.evaluate((n) => {
  const rb = (window as unknown as { rb: { override: unknown[]; world: { time: number } } }).rb;
  const base = { steer: 0, throttle: 1, brake: 0, pitch: 0, handbrake: false, wings: false, fire: false, drop: false };
  setInterval(() => {
    const t = rb.world.time;
    for (let i = 0; i < n; i++)
      rb.override[i] = {
        ...base,
        throttle: t % 7 < 5.5 ? 1 : 0,
        steer: i === 0 ? (t % 6 > 3 ? 1 : 0) : Math.sin(t + i),
        handbrake: i === 0 && t % 6 > 3 && t % 6 < 3.6,
        fire: t % 3 < 0.2,
      };
  }, 50);
}, Number(players));
const samples: { rms: number; peak: number; reduction: number }[] = [];
for (let k = 0; k < secs * 10; k++) {
  await page.waitForTimeout(100);
  const m = await page.evaluate(() => {
    const s = (
      window as unknown as { rb: { sound: { meter(): { rms: number; peak: number; reduction: number } | null } } }
    ).rb.sound;
    return s.meter();
  });
  if (m) samples.push(m);
}
const info = await page.evaluate(() => {
  const s = (
    window as unknown as {
      rb: {
        sound: {
          audio: { voices: number; bank: { missing: Map<string, number> }; ctx: AudioContext | null };
          node: unknown;
        };
      };
    }
  ).rb.sound;
  return {
    voices: s.audio.voices,
    missing: [...s.audio.bank.missing.entries()],
    worklet: !!s.node,
    state: s.audio.ctx?.state,
    rate: s.audio.ctx?.sampleRate,
  };
});
await browser.close();
const act = samples.filter((s) => s.rms > -70);
const pct = (a: number[], p: number) => a.sort((x, y) => x - y)[Math.floor((a.length - 1) * p)] ?? -99;
const rms = act.map((s) => s.rms);
const lin = act.reduce((t, s) => t + Math.pow(10, s.rms / 10), 0) / Math.max(1, act.length);
console.log(
  JSON.stringify(
    {
      ...info,
      samples: samples.length,
      audible: act.length,
      meanRmsDb: +(10 * Math.log10(lin + 1e-12)).toFixed(1),
      rmsP10: +pct([...rms], 0.1).toFixed(1),
      rmsP50: +pct([...rms], 0.5).toFixed(1),
      rmsP90: +pct([...rms], 0.9).toFixed(1),
      peakMax: +Math.max(-99, ...act.map((s) => s.peak)).toFixed(1),
      limiterMaxDb: +Math.min(0, ...act.map((s) => s.reduction)).toFixed(1),
      limiterActive: act.filter((s) => s.reduction < -0.5).length,
      errors: errors.slice(0, 10),
    },
    null,
    1,
  ),
);
if (!info.worklet || info.missing.length || errors.some((e) => /audio|worklet|sound/i.test(e))) process.exit(1);
