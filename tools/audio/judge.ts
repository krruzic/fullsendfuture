// Ears we don't have: asks an audio-capable LLM (fal openrouter/router/audio) about a sound file, logs the call to
// SPEND.md (purpose "audio: judge ...", cost from the response's usage, else $0.01), prints the answer.
//   node --experimental-transform-types tools/audio/judge.ts <prompt.txt> <files...> [--model google/gemini-4-neon]
// Files are re-encoded to 64 kbps mono mp3 (first 150 s) and sent inline.
import { appendFileSync, readFileSync, existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { homedir } from "node:os";
import { join } from "node:path";

const root = new URL("../..", import.meta.url).pathname;
const SPEND = join(root, "SPEND.md");
const args = process.argv.slice(2);
const mi = args.indexOf("--model");
const model = mi >= 0 ? args.splice(mi, 2)[1] : "google/gemini-4-neon";
// (--as trailer: whose spending it is, the word before the colon in SPEND.md)
const ai = args.indexOf("--as");
const kind = ai >= 0 ? args.splice(ai, 2)[1] : "audio";
const [promptFile, ...files] = args;
const prompt = readFileSync(promptFile, "utf8");

function key(): string {
  if (process.env.FAL_KEY) return process.env.FAL_KEY;
  const env = [join(root, "../grudge/.env"), join(homedir(), "Projects/grudge/.env")].find((f) => existsSync(f));
  for (const line of env ? readFileSync(env, "utf8").split("\n") : []) {
    const m = line.match(/^\s*FAL_KEY\s*=\s*(.*)\s*$/);
    if (m) return m[1].replace(/^["']|["']$/g, "");
  }
  throw new Error("FAL_KEY missing");
}
const auth = { Authorization: `Key ${key()}` };

async function judge(f: string): Promise<void> {
  const mp3 = execFileSync(
    "ffmpeg",
    ["-v", "error", "-i", f, "-t", "150", "-ac", "1", "-b:a", "64k", "-f", "mp3", "-"],
    { maxBuffer: 1 << 26 },
  );
  const r = await fetch("https://fal.run/openrouter/router/audio", {
    method: "POST",
    headers: { ...auth, "Content-Type": "application/json" },
    body: JSON.stringify({
      model,
      prompt,
      audio_url: `data:audio/mpeg;base64,${mp3.toString("base64")}`,
      temperature: 0.2,
      reasoning: true,
    }),
  });
  const data = (await r.json()) as { output?: string; usage?: { cost?: number } };
  if (!r.ok) throw new Error(`${f}: ${r.status} ${JSON.stringify(data).slice(0, 300)}`);
  const cost = data.usage?.cost ?? 0.01;
  appendFileSync(
    SPEND,
    `| ${new Date().toISOString().slice(0, 16)} | openrouter/router/audio (${model}) | - | $${cost.toFixed(4)} | ${kind}: judge ${f.split("/").pop()} |\n`,
  );
  console.log(`=== ${f}  ($${cost.toFixed(4)})\n${data.output}\n`);
}

const q = [...files];
await Promise.all(
  Array.from({ length: 4 }, async () => {
    for (let f = q.shift(); f; f = q.shift()) await judge(f).catch((e: Error) => console.log(`FAIL ${e.message}`));
  }),
);
