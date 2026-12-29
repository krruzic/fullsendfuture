// `pnpm announcer:pack`: the announcer's recordings, from the raw takes to what the game loads, in one go. Each chosen take
// (runs/announcer/round5/chosen-raw in the main tree, or another folder) goes through tools/announcer/process.sh and becomes a mono
// MP3 (every browser decodes it), all at one loudness; the clips of a pack end to end are public/voice/<pack>.<hash>.bin, and
// data/voice.json says where in it each is and how long. Only what changed is made again (a new take, or a change to the chain: then
// all of it). A take is named as its clip (src/app/announcer/script.ts):
//   <line id>[.before|.after|.missed|.short][.<colour>]   and name.<colour>.<1|2>, a colour shouted before a line with `to`
// Says which recordings the lines in data/announcer.json still need, and which takes belong to no line. Needs ffmpeg and python3 (numpy).
//   node --experimental-transform-types tools/announcer/pack.ts [folder] [--dry]
import { execFile, execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { cpus, tmpdir } from "node:os";
import { dirname, extname, join, resolve } from "node:path";
import { promisify } from "node:util";
import { applyWording, type Say } from "./lib.ts";
import { COLOURS, EVENTS, Script, clips, packOf, type EventId } from "../../src/app/announcer/script.ts";

const run = promisify(execFile);
const ROOT = resolve(import.meta.dirname, "../..");
/** (runs/ is the main tree's: a worktree has none of the takes) */
const MAIN = dirname(
  execFileSync("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], {
    cwd: ROOT,
    encoding: "utf8",
  }).trim(),
);
const OUT = join(ROOT, "public/voice");
const INDEX = join(ROOT, "data/voice.json");
const CACHE = join(ROOT, "node_modules/.cache/voice");
const CHAIN = ["tools/announcer/process.sh", "tools/audio/pace.py"].map((f) => join(ROOT, f));
const ENCODE = ["-ac", "1", "-ar", "48000", "-c:a", "libmp3lame", "-b:a", "112k"];

const FROM = process.argv.slice(2).find((x) => !x.startsWith("--")) ?? join(MAIN, "runs/announcer/round5/chosen-raw");
/** The game's voice: clean and close; no pause over GAP seconds. */
const HOW = ["booth", "--gap", "0.12"];
/** Performed by a person (tools/announcer/convert.ts): their pauses are meant, and stay. */
const PERFORMED = (
  existsSync(join(FROM, "performed.json")) ? JSON.parse(readFileSync(join(FROM, "performed.json"), "utf8")) : {}
) as Record<string, Say[]>;
const how = (id: string) => (id in PERFORMED ? ["booth", "--gap", "2"] : HOW);
const audio = readdirSync(FROM).filter((f) => !f.endsWith(".json"));
const takes = new Map(audio.map((f) => [f.slice(0, -extname(f).length), join(FROM, f)]));

/** Clip -> pack, for every written line. */
const want = new Map<string, string>();
for (const c of COLOURS) for (const n of [1, 2]) want.set(`name.${c}.${n}`, "core");
const script = new Script();
for (const event of Object.keys(EVENTS) as EventId[])
  for (const l of script.all(event))
    for (const c of COLOURS) for (const id of clips(l, { a: c, b: c }) ?? []) want.set(id, want.get(id) ?? packOf(l));

const missing = [...want.keys()].filter((c) => !takes.has(c));
const strays = [...takes.keys()].filter((c) => !want.has(c));
console.log(`${want.size} recordings asked for by the lines, ${takes.size} takes chosen`);
if (missing.length) console.log(`  no take: ${missing.join(" ")}`);
if (strays.length) console.log(`  belong to no line: ${strays.join(" ")}`);
if (process.argv.includes("--dry")) process.exit();

const sha = (...b: (string | Buffer)[]) => b.reduce((h, x) => h.update(x), createHash("sha1")).digest("hex");
const chain = (id: string) => sha(...CHAIN.map((f) => readFileSync(f)), JSON.stringify([how(id), ENCODE]));
mkdirSync(CACHE, { recursive: true });
const tmp = mkdtempSync(join(tmpdir(), "voice-"));
let made = 0;

async function make(id: string): Promise<string> {
  const raw = takes.get(id)!;
  const file = join(CACHE, `${sha(chain(id), readFileSync(raw))}.mp3`);
  if (existsSync(file)) return file;
  const wav = join(tmp, `${id}.wav`);
  await run(CHAIN[0], [how(id)[0], raw, wav, ...how(id).slice(1)]);
  await run("ffmpeg", ["-v", "error", "-y", "-i", wav, ...ENCODE, join(tmp, `${id}.mp3`)]);
  // (over another file system: a copy, then in one go)
  writeFileSync(`${file}.${process.pid}`, readFileSync(join(tmp, `${id}.mp3`)));
  renameSync(`${file}.${process.pid}`, file);
  made++;
  return file;
}

const todo = [...takes.keys()].filter((c) => want.has(c)).sort();
const files = new Map<string, { file: string; secs: number }>();
const queue = [...todo];
await Promise.all(
  Array.from({ length: Math.min(12, cpus().length) }, async () => {
    for (let id = queue.shift(); id; id = queue.shift()) {
      const file = await make(id);
      const ask = ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file];
      files.set(id, { file, secs: Number((await run("ffprobe", ask)).stdout) });
    }
  }),
);
rmSync(tmp, { recursive: true, force: true });

const packs: Record<string, { bytes: Buffer[]; at: number; clips: Record<string, [number, number, number]> }> = {};
for (const id of todo) {
  const { file, secs } = files.get(id)!;
  const b = readFileSync(file);
  const p = (packs[want.get(id)!] ??= { bytes: [], at: 0, clips: {} });
  p.clips[id] = [p.at, b.length, Math.round(secs * 1000) / 1000];
  p.bytes.push(b);
  p.at += b.length;
}
rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });
let total = 0;
const index = Object.entries(packs)
  .sort(([a], [b]) => (a < b ? -1 : 1))
  .map(([name, p]) => {
    const all = Buffer.concat(p.bytes);
    const file = `${name.replace(":", "-")}.${sha(all).slice(0, 8)}.bin`;
    writeFileSync(join(OUT, file), all);
    total += all.length;
    console.log(`${file}: ${Object.keys(p.clips).length} clips, ${(all.length / 1e6).toFixed(2)} MB`);
    const rows = Object.entries(p.clips).map(([id, c]) => `        ${JSON.stringify(id)}: ${JSON.stringify(c)}`);
    return `    ${JSON.stringify(name)}: {\n      "file": "${file}",\n      "clips": {\n${rows.join(",\n")}\n      }\n    }`;
  });
const about = (JSON.parse(readFileSync(INDEX, "utf8")) as { _about: string })._about;
writeFileSync(INDEX, `{\n  "_about": ${JSON.stringify(about)},\n  "packs": {\n${index.join(",\n")}\n  }\n}\n`);
console.log(`${todo.length} clips (${made} made, the rest as before), ${(total / 1e6).toFixed(2)} MB in all`);
// (the subtitles say what the new recordings say, from the same moment)
const reworded = applyWording(Object.fromEntries(Object.entries(PERFORMED).filter(([c]) => files.has(c))));
if (reworded.length) console.log(`the script follows the recordings (data/announcer.json): ${reworded.join(" ")}`);
