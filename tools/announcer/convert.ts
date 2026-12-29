// `pnpm announcer:convert`: the owner's takes in the announcer's voice. The best take of each clip (runs/announcer/owner/manifest.json)
// goes through ElevenLabs' Voice Changer v2 on fal, which keeps the timing, the tune and the loud and calm of the performance and changes who
// is speaking. Without --go it only says what it would do and what that costs. THIS sends the takes to fal and ElevenLabs; recording doesn't.
//   pnpm announcer:convert [--go] [--only=g01,t06] [--denoise] [--again] [--from=<folder with manifest.json>]
// fal bills whole minutes a call, so the takes travel together, end to end with a pause between, and are cut apart again. Out:
//   <from>/converted/<clip>.wav   what came back, cut
//   <from>/chosen/                what to pack: round 5's AI takes, with the converted ones over them. Then
//   pnpm announcer:pack runs/announcer/owner/chosen
import { execFileSync } from "node:child_process";
import {
  appendFileSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createHash } from "node:crypto";
import { homedir } from "node:os";
import { extname, join, resolve } from "node:path";
import {
  applyTrailer,
  bare,
  clipsOf,
  COLOURS,
  jobs,
  MAIN,
  NAMED,
  readTakes,
  ROOT,
  RUNS,
  sentence,
  type Say,
  type Take,
} from "./lib.ts";
import lines from "../../data/announcer.json" with { type: "json" };

const has = (k: string) => process.argv.includes(`--${k}`);
const opt = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const FROM = resolve(opt("from") ?? join(RUNS, "owner"));
const OUT = join(FROM, "converted");
const CHOSEN = join(FROM, "chosen");
const DONE = join(OUT, "done.json");
const RATE = 48000;
const MODEL = "fal-ai/elevenlabs/voice-changer";
const MINUTE = 0.3;
/** Between two takes (s): long enough that neither colours the other. */
const PAUSE = 0.8;
/** A call may be 5 minutes; just under a whole minute wastes least. */
const LONGEST = 4 * 60 - 1;
const HOW = {
  voice: lines.voice.id,
  model_id: "eleven_voice_changer_v2",
  voice_changer_mode: "speech",
  remove_background_noise: has("denoise"),
  output_format: "wav_48000",
};

const pcm = (f: string): Int16Array => {
  const b = execFileSync(
    "ffmpeg",
    ["-v", "error", "-i", f, "-ac", "1", "-ar", String(RATE), "-f", "s16le", "-c:a", "pcm_s16le", "-"],
    { maxBuffer: 1 << 28 },
  );
  return new Int16Array(b.buffer.slice(b.byteOffset, b.byteOffset + (b.length & ~1)));
};
const wav = (y: Int16Array): Buffer => {
  const h = Buffer.alloc(44);
  h.write("RIFF", 0);
  h.writeUInt32LE(36 + y.byteLength, 4);
  h.write("WAVEfmt ", 8);
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20);
  h.writeUInt16LE(1, 22);
  h.writeUInt32LE(RATE, 24);
  h.writeUInt32LE(RATE * 2, 28);
  h.writeUInt16LE(2, 32);
  h.writeUInt16LE(16, 34);
  h.write("data", 36);
  h.writeUInt32LE(y.byteLength, 40);
  return Buffer.concat([h, Buffer.from(y.buffer, y.byteOffset, y.byteLength)]);
};

// ── what needs doing

const only = opt("only")?.split(",");
const made = (existsSync(DONE) ? JSON.parse(readFileSync(DONE, "utf8")) : {}) as Record<
  string,
  { key: string; says: Say[] }
>;
const best = readTakes(FROM).filter((t) => t.best && existsSync(join(FROM, t.file)));
const key = (f: string) =>
  createHash("sha1")
    .update(readFileSync(join(FROM, f)))
    .update(JSON.stringify(HOW))
    .digest("hex");
const todo = best.filter(
  (t) =>
    (!only || only.some((o) => t.clip === o || t.clip.startsWith(`${o}.`))) &&
    (has("again") || made[t.clip]?.key !== key(t.file) || !existsSync(join(OUT, `${t.clip}.wav`))),
);
const script = new Map(jobs().map((j) => [j.id, j]));
const partOf = (t: Take) => script.get(t.id)?.parts.find((p) => p.name === t.part);
const wordsOf = (t: Take): Say[] => t.says ?? partOf(t)?.says ?? [];

/** What new words touch elsewhere. */
function report(): void {
  const say: string[] = [];
  const cues: { clip: string; at: string; was: string; now: string; secs: number }[] = [];
  const have = new Map(best.map((t) => [t.clip, t]));
  const seen = new Set<string>();
  for (const t of best) {
    const p = partOf(t);
    const j = script.get(t.id);
    if (!p || !j) continue;
    const now = sentence(wordsOf(t));
    if (j.kind === "trailer") {
      if (bare(now) !== bare(sentence(p.says)) || t.edited)
        cues.push({ clip: t.clip, at: j.now, was: sentence(p.says), now, secs: t.secs });
      continue;
    }
    const all = clipsOf(t.id, p);
    // the others of a line that names a colour: what they say now
    const old = p.was || sentence(p.says);
    if (all.length > 1 && NAMED.test(now)) {
      const off = all.filter((c) => {
        const o = have.get(c);
        return bare(o ? sentence(wordsOf(o)) : old) !== bare(now);
      });
      const k = `${t.id}.${t.part}`;
      if (off.length && !seen.has(k)) say.push(`${t.clip} now says "${now}". Still other words: ${off.join(", ")}`);
      seen.add(k);
    }
    if (all.length < 2 && NAMED.test(now))
      say.push(`${t.clip} names a colour now, but the game says it to everybody: "${now}"`);
    if (
      t.part === "after" &&
      t.edited &&
      script.get(t.id)?.parts.some((x) => x.name === "short") &&
      !have.has(t.clip.replace(".after", ".short"))
    )
      say.push(`${t.clip}: its short version (${t.clip.replace(".after", ".short")}) still says the old words`);
    // (the page leaves a fifth of a second round a take, which the chain takes off)
    const secs = t.secs - 0.2;
    if (p.max && secs > p.max)
      say.push(
        `${t.clip} is ${secs.toFixed(1)} s, the moment allows ${p.max.toFixed(1)}: ${
          secs > p.max + 0.5 ? "said only when nothing else is waiting" : "a little late, still said"
        }`,
      );
  }
  if (say.length) console.log(`\nTo look at:\n${say.map((x) => `  ${x}`).join("\n")}`);
  if (cues.length) {
    const f = join(FROM, "trailer-words.json");
    writeFileSync(f, JSON.stringify(cues, null, 1) + "\n");
    console.log(`\nTrailer clips with new words, for the edit (${f}):`);
    for (const c of cues) console.log(`  ${c.clip} (${c.secs.toFixed(1)} s): "${c.was}" -> "${c.now}"`);
  }
}

const calls: { takes: typeof todo; secs: number }[] = [];
for (const t of todo) {
  let c = calls[calls.length - 1];
  if (!c || c.secs + t.secs + PAUSE > LONGEST) calls.push((c = { takes: [], secs: PAUSE }));
  c.takes.push(t);
  c.secs += t.secs + PAUSE;
}
const minutes = calls.reduce((n, c) => n + Math.ceil(c.secs / 60), 0);
const talk = todo.reduce((n, t) => n + t.secs, 0);
console.log(`${best.length} best takes, ${todo.length} to convert (${talk.toFixed(0)} s of voice)`);
console.log(`${calls.length} calls, ${minutes} minutes billed: $${(minutes * MINUTE).toFixed(2)}`);
report();
if (!has("go")) {
  console.log("Nothing sent. --go converts them (sends the takes to fal and ElevenLabs).");
  process.exit();
}

// ── the voice changer

function falKey(): string {
  if (process.env.FAL_KEY) return process.env.FAL_KEY;
  const env = [join(MAIN, "../grudge/.env"), join(homedir(), "Projects/grudge/.env")].find((f) => existsSync(f));
  const m = env && /^\s*FAL_KEY\s*=\s*["']?([^"'\n]+)/m.exec(readFileSync(env, "utf8"));
  if (!m) throw new Error("FAL_KEY missing");
  return m[1].trim();
}
/** The cap and what is spent are where every other paid tool has them. */
function left(): number {
  const cap = Number(/const BUDGET = ([\d.]+)/.exec(readFileSync(join(ROOT, "tools/fal.ts"), "utf8"))![1]);
  const rows = readFileSync(join(ROOT, "SPEND.md"), "utf8").matchAll(/^\| \d{4}-[^|]+\|[^|]+\|[^|]+\| \$([\d.]+) \|/gm);
  return cap - [...rows].reduce((n, r) => n + Number(r[1]), 0);
}

async function change(y: Int16Array, about: string): Promise<Int16Array> {
  const bill = Math.ceil(y.length / RATE / 60);
  if (bill * MINUTE > left()) throw new Error(`the budget in tools/fal.ts has $${left().toFixed(2)} left`);
  const auth = { Authorization: `Key ${falKey()}`, "Content-Type": "application/json" };
  const sub = await fetch(`https://queue.fal.run/${MODEL}`, {
    method: "POST",
    headers: auth,
    body: JSON.stringify({ ...HOW, audio_url: `data:audio/wav;base64,${wav(y).toString("base64")}` }),
  });
  if (!sub.ok) throw new Error(`fal ${sub.status}: ${(await sub.text()).slice(0, 300)}`);
  const { status_url, response_url } = (await sub.json()) as { status_url: string; response_url: string };
  for (;;) {
    await new Promise((r) => setTimeout(r, 2000));
    const s = (await (await fetch(status_url, { headers: auth })).json()) as { status: string };
    if (s.status === "COMPLETED") break;
    if (!["IN_QUEUE", "IN_PROGRESS"].includes(s.status)) throw new Error(JSON.stringify(s));
  }
  const res = await fetch(response_url, { headers: auth });
  const d = (await res.json()) as { audio?: { url: string } };
  if (!d.audio) throw new Error(`fal ${res.status}: ${JSON.stringify(d).slice(0, 300)}`);
  const units = Number(res.headers.get("x-fal-billable-units") ?? bill);
  appendFileSync(
    join(ROOT, "SPEND.md"),
    `| ${new Date().toISOString().slice(0, 16)} | ${MODEL} | ${units} min | $${(units * MINUTE).toFixed(4)} | announcer: ${about} |\n`,
  );
  const f = join(OUT, "last.wav");
  writeFileSync(f, Buffer.from(await (await fetch(d.audio.url)).arrayBuffer()));
  const back = pcm(f);
  rmSync(f);
  return back;
}

mkdirSync(OUT, { recursive: true });
for (const [i, c] of calls.entries()) {
  const gap = Math.round(PAUSE * RATE);
  const parts = c.takes.map((t) => pcm(join(FROM, t.file)));
  const y = new Int16Array(parts.reduce((n, p) => n + p.length + gap, gap));
  const at: number[] = [];
  parts.reduce((n, p) => (at.push(n), y.set(p, n), n + p.length + gap), gap);
  const back = await change(y, `the owner's takes, ${c.takes.length} clips`);
  // (it answers in the same time to a few hundredths of a second: more, and the cuts can't be trusted)
  const drift = (back.length - y.length) / RATE;
  if (Math.abs(drift) > 0.3) throw new Error(`call ${i + 1} came back ${drift.toFixed(2)} s off: nothing cut from it`);
  for (const [k, t] of c.takes.entries()) {
    const pad = Math.round(0.12 * RATE);
    const cut = back.slice(Math.max(0, at[k] - pad), Math.min(back.length, at[k] + parts[k].length + pad));
    writeFileSync(join(OUT, `${t.clip}.wav`), wav(cut));
    made[t.clip] = { key: key(t.file), says: wordsOf(t) };
  }
  writeFileSync(DONE, JSON.stringify(made, null, 1));
  console.log(`call ${i + 1} of ${calls.length}: ${c.takes.length} clips`);
}

// ── the folder to pack

rmSync(CHOSEN, { recursive: true, force: true });
mkdirSync(CHOSEN, { recursive: true });
const AI = join(RUNS, "round5/chosen-raw");
/** Clip -> the converted file it plays, and its words. */
const mine = new Map<string, string>();
const says: Record<string, Say[]> = {};
for (const [clip, m] of Object.entries(made)) {
  if (!existsSync(join(OUT, `${clip}.wav`))) continue;
  mine.set(clip, `${clip}.wav`);
  says[clip] = m.says;
}
// (new words without the colour serve all four of them)
for (const t of best) {
  if (!t.colour || !made[t.clip] || NAMED.test(sentence(made[t.clip].says))) continue;
  for (const c of COLOURS) {
    const other = t.clip.slice(0, -t.colour.length) + c;
    if (mine.has(other)) continue;
    mine.set(other, `${t.clip}.wav`);
    says[other] = made[t.clip].says;
  }
}
const isTrailer = (c: string) => script.get(c.split(".")[0])?.kind === "trailer";
for (const f of existsSync(AI) ? readdirSync(AI) : [])
  if (!mine.has(f.slice(0, -extname(f).length))) copyFileSync(join(AI, f), join(CHOSEN, f));
for (const [c, f] of mine) if (!isTrailer(c)) copyFileSync(join(OUT, f), join(CHOSEN, `${c}.wav`));
writeFileSync(
  join(CHOSEN, "performed.json"),
  JSON.stringify(Object.fromEntries(Object.entries(says).filter(([c]) => !isTrailer(c))), null, 1),
);
// the trailer's lines aren't the game's: through the chain, ready for the edit
const trailer = [...mine.keys()].filter(isTrailer);
if (trailer.length) mkdirSync(join(FROM, "trailer"), { recursive: true });
for (const c of trailer) {
  const out = join(FROM, "trailer", `${c}.wav`);
  execFileSync(join(ROOT, "tools/announcer/process.sh"), ["booth", join(OUT, `${c}.wav`), out, "--gap", "2"]);
  const t = best.find((x) => x.clip === c);
  if (t?.edited) applyTrailer(t.id, t.part, made[c].says);
}
console.log(`${mine.size} performed clips. Into the game, words and all: pnpm announcer:pack ${CHOSEN}`);
if (trailer.length) console.log(`Trailer lines, finished: ${join(FROM, "trailer")}`);
