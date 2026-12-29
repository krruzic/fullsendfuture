// THE TRAILER WITHOUT A VOICE (render.ts --cut=v1; runs/trailer/v1): its own copy, so that version 2, one folder up, can go its own way.
// The engines under a film's pictures: the game's own engine synth (src/app/audio/engineDsp.ts) driven by what the car did in
// the take (log.json `drive`), slow motion included, as one mono track: <film>-engines.wav. Usage: engines.ts <plan.json> <takes>
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { EngineVoice, type EngineProfile } from "../../../src/app/audio/engineDsp.ts";
import { engineRpm } from "../../../src/app/audio/rpm.ts";
import audio from "../../../data/audio.json" with { type: "json" };

const [planFile, takes] = process.argv.slice(2);
const plan = JSON.parse(readFileSync(planFile, "utf8")) as {
  frames: number;
  cuts: { start: number; len: number; take: string | null; map: number[]; vol?: number }[];
};
const FS = 48000,
  BLOCK = 128;
const all = new Float32Array(Math.round((plan.frames / 60) * FS));
for (const c of plan.cuts) {
  if (!c.take || /^m_split/.test(c.take)) continue;
  const log = JSON.parse(readFileSync(join(takes, c.take, "log.json"), "utf8")) as { car: string; drive: number[][] };
  const p = (audio.engines as unknown as Record<string, EngineProfile>)[
    (audio.cars as Record<string, string>)[log.car]
  ];
  const v = new EngineVoice(p, FS, 3);
  const blk = new Float32Array(BLOCK);
  const pre = 0.35 * FS,
    n = (c.len / 60) * FS;
  const show = c.take.startsWith("r_");
  for (let i = -pre; i < n; i += BLOCK) {
    const f = Math.max(0, Math.min(c.len - 1, Math.floor((i / FS) * 60)));
    let [speed, throttle, , air, rate, alive] = log.drive[c.map[f]];
    // (the roll-call: each one opens up as it is called)
    if (show) [speed, throttle] = [16 + 40 * (Math.max(0, i) / n), 1];
    if (c.take.startsWith("c_lamp") || c.take === "c_stadium")
      [speed, throttle] = [0, i / n > 0.35 && i / n < 0.8 ? 0.9 : 0];
    const gear = Math.min(4, 1 + Math.floor((speed / 100) * 4 * 1.05));
    v.rpm =
      engineRpm(p, { speed, gear, gears: 4, top: 100, throttle, airborne: !!air, shiftT: 0 }) *
      (0.35 + 0.65 * Math.min(1, rate));
    v.throttle = throttle;
    v.process(blk, BLOCK);
    for (let k = 0; k < BLOCK; k++) {
      const at = Math.round(i) + k;
      if (at < 0 || at >= n) continue;
      const edge = Math.min(1, at / 300, (n - at) / 500);
      const to = Math.round((c.start / 60) * FS) + at;
      if (to < all.length) all[to] += blk[k] * edge * (alive ? 1 : 0.15) * (show ? 1.5 : 1) * (c.vol ?? 1);
    }
  }
}
const b = Buffer.alloc(44 + all.length * 2);
b.write("RIFF", 0);
b.writeUInt32LE(36 + all.length * 2, 4);
b.write("WAVEfmt ", 8);
b.writeUInt32LE(16, 16);
b.writeUInt16LE(1, 20);
b.writeUInt16LE(1, 22);
b.writeUInt32LE(FS, 24);
b.writeUInt32LE(FS * 2, 28);
b.writeUInt16LE(2, 32);
b.writeUInt16LE(16, 34);
b.write("data", 36);
b.writeUInt32LE(all.length * 2, 40);
all.forEach((x, i) => b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, x)) * 32767), 44 + i * 2));
writeFileSync(planFile.replace(/\.json$/, "-engines.wav"), b);
