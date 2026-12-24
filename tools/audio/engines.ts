// Renders every engine profile (data/audio.json) through a scripted drive to WAVs in runs/audio/engines/ so they can
// be measured (tools/audio/analyze.py) and listened to: idle, a full-throttle run through the gears, a lift-off at
// speed (crackle), a jump with the throttle pinned (limiter), and back to idle. --trim prints the trim per profile
// that puts its full-throttle loudness at the target.
//   node --experimental-transform-types tools/audio/engines.ts [profile...] [--trim]
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { EngineVoice, type EngineProfile } from "../../src/app/audio/engineDsp.ts";
import { engineRpm } from "../../src/app/audio/rpm.ts";
import audio from "../../data/audio.json" with { type: "json" };

const root = new URL("../..", import.meta.url).pathname;
const out = join(root, "runs/audio/engines");
mkdirSync(out, { recursive: true });
const FS = 48000;
const BLOCK = 128;
const profiles = audio.engines as unknown as Record<string, EngineProfile>;
const args = process.argv.slice(2);
const names = args.filter((a) => !a.startsWith("--"));
const list = names.length ? names : Object.keys(profiles);

/** The script: (t) -> speed, throttle, airborne. */
function script(t: number): { speed: number; throttle: number; air: boolean } {
  if (t < 2) return { speed: 0, throttle: 0, air: false };
  if (t < 12) return { speed: 68 * (1 - Math.exp(-(t - 2) / 4.2)), throttle: 1, air: false };
  const v12 = 68 * (1 - Math.exp(-10 / 4.2));
  if (t < 14) return { speed: v12 - (t - 12) * 2, throttle: 0, air: false };
  if (t < 16) return { speed: v12 - 4, throttle: t < 15.2 ? 1 : 0, air: true };
  if (t < 19) return { speed: Math.max(0, v12 - 4 - (t - 16) * 25), throttle: 0, air: false };
  return { speed: 0, throttle: t > 20 && t < 20.6 ? 1 : 0, air: false };
}

function wav(samples: Float32Array): Buffer {
  const b = Buffer.alloc(44 + samples.length * 2);
  b.write("RIFF", 0);
  b.writeUInt32LE(36 + samples.length * 2, 4);
  b.write("WAVEfmt ", 8);
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22);
  b.writeUInt32LE(FS, 24);
  b.writeUInt32LE(FS * 2, 28);
  b.writeUInt16LE(2, 32);
  b.writeUInt16LE(16, 34);
  b.write("data", 36);
  b.writeUInt32LE(samples.length * 2, 40);
  for (let i = 0; i < samples.length; i++)
    b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, samples[i])) * 32767), 44 + i * 2);
  return b;
}

/** Energy share (dB) in 20-120 / 120-500 / 500-2k / 2k-6k / 6k+ Hz of a 65536-sample block (naive DFT bins). */
function spectrum(x: Float32Array): string {
  const N = x.length;
  const edges = [20, 120, 500, 2000, 6000, 20000];
  const e = new Float64Array(5);
  // Goertzel-free: a radix-2 FFT
  const re = new Float64Array(N);
  const im = new Float64Array(N);
  for (let i = 0; i < N; i++) re[i] = x[i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N));
  for (let i = 1, j = 0; i < N; i++) {
    let bit = N >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let len = 2; len <= N; len <<= 1) {
    const a = (-2 * Math.PI) / len;
    for (let i = 0; i < N; i += len)
      for (let k = 0; k < len / 2; k++) {
        const c = Math.cos(a * k);
        const s = Math.sin(a * k);
        const ur = re[i + k];
        const ui = im[i + k];
        const vr = re[i + k + len / 2] * c - im[i + k + len / 2] * s;
        const vi = re[i + k + len / 2] * s + im[i + k + len / 2] * c;
        re[i + k] = ur + vr;
        im[i + k] = ui + vi;
        re[i + k + len / 2] = ur - vr;
        im[i + k + len / 2] = ui - vi;
      }
  }
  let tot = 0;
  for (let k = 1; k < N / 2; k++) {
    const f = (k * FS) / N;
    const p = re[k] * re[k] + im[k] * im[k];
    tot += p;
    for (let b = 0; b < 5; b++) if (f >= edges[b] && f < edges[b + 1]) e[b] += p;
  }
  return [...e].map((v) => (10 * Math.log10(v / tot + 1e-12)).toFixed(0).padStart(4)).join("");
}

const DUR = 22;
for (const name of list) {
  const p = profiles[name];
  const v = new EngineVoice(p, FS, 3);
  const all = new Float32Array(DUR * FS);
  const blk = new Float32Array(BLOCK);
  let peak = 0;
  let bad = 0;
  const t0 = performance.now();
  let gear = 1;
  for (let i = 0; i < all.length; i += BLOCK) {
    const t = i / FS;
    const s = script(t);
    const g = Math.min(4, 1 + Math.floor((s.speed / 100) * 4 * 1.05));
    const shiftT = g > gear ? 0.12 : 0;
    gear = g;
    v.rpm = engineRpm(p, {
      speed: s.speed,
      gear: g,
      gears: 4,
      top: 100,
      throttle: s.throttle,
      airborne: s.air,
      shiftT,
    });
    v.throttle = s.throttle;
    v.process(blk, BLOCK);
    for (let k = 0; k < BLOCK && i + k < all.length; k++) {
      const x = blk[k];
      if (!Number.isFinite(x)) bad++;
      peak = Math.max(peak, Math.abs(x));
      all[i + k] = x;
    }
  }
  const ms = performance.now() - t0;
  // full-throttle loudness: RMS over 6..11 s
  let e = 0;
  for (let i = 6 * FS; i < 11 * FS; i++) e += all[i] * all[i];
  const rmsDb = 10 * Math.log10(e / (5 * FS));
  const bands = spectrum(all.subarray(7 * FS, 7 * FS + 65536));
  writeFileSync(join(out, `${name}.wav`), wav(all));
  const trimFor = Math.pow(10, (-18 - rmsDb) / 20) * p.trim;
  console.log(
    `${name.padEnd(12)} peak ${peak.toFixed(2)} fullRMS ${rmsDb.toFixed(1)} dBFS  nan ${bad}  ` +
      `cpu ${((ms / (DUR * 1000)) * 100).toFixed(2)}% of one core` +
      `  bands ${bands}` +
      (args.includes("--trim") ? `  trim for -18 dBFS: ${trimFor.toFixed(3)}` : ""),
  );
}
