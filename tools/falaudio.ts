// Paid audio generation through fal (music and sound effects), every call logged to SPEND.md, with a hard stop at
// the audio budget (rows whose purpose starts "audio:") and at tools/fal.ts's overall budget.
//   pnpm falaudio <jobs.json> [--only <substring>] [--dry]
// jobs.json: [{ "out": "runs/gen/audio/x.mp3", "model": "elevenlabs/sound-effects/v3", "input": {...},
//               "purpose": "audio: ..." }]; jobs whose `out` already exists are skipped (re-runs are free).
// FAL_KEY is read at run time from ../grudge/.env (or the environment); it is never printed or written anywhere.
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

const root = new URL("..", import.meta.url).pathname;
const SPEND = join(root, "SPEND.md");
const TOTAL_BUDGET = 25;
const AUDIO_BUDGET = 8;

/** Price per call (flat) or per second of output (per). */
const PRICE: Record<string, { flat?: number; per?: number }> = {
  "elevenlabs/sound-effects/v3": { per: 0.002 },
  "fal-ai/elevenlabs/sound-effects/v2": { per: 0.002 },
  "google/lyria-3.5": { flat: 0.1 },
  "fal-ai/lyria3/pro": { flat: 0.08 },
  "fal-ai/stable-audio-3/medium/text-to-audio": { flat: 0.0376 },
  "fal-ai/stable-audio-3/small/sfx/text-to-audio": { flat: 0.0206 },
  "minimax/music-3": { per: 0.002 },
};

interface Job {
  out: string;
  model: string;
  input: Record<string, unknown>;
  purpose: string;
}

function key(): string {
  if (process.env.FAL_KEY) return process.env.FAL_KEY;
  const env = join(root, "../grudge/.env");
  for (const line of existsSync(env) ? readFileSync(env, "utf8").split("\n") : []) {
    const m = line.match(/^\s*FAL_KEY\s*=\s*(.*)\s*$/);
    if (m) return m[1].replace(/^["']|["']$/g, "");
  }
  throw new Error("FAL_KEY missing");
}

function spent(audioOnly: boolean): number {
  if (!existsSync(SPEND)) return 0;
  let t = 0;
  for (const line of readFileSync(SPEND, "utf8").split("\n")) {
    const m = line.match(/^\| \d{4}-[^|]+\|[^|]+\|[^|]+\| \$([\d.]+) \|([^|]*)\|/);
    if (m && (!audioOnly || m[2].trim().startsWith("audio:"))) t += Number(m[1]);
  }
  return t;
}

/** Worst-case cost of a job before it runs (per-second models: the requested duration, else 30 s). */
function estimate(j: Job): number {
  const p = PRICE[j.model];
  if (!p) throw new Error(`no price for ${j.model}`);
  if (p.flat) return p.flat;
  const d = Number(j.input.duration_seconds ?? j.input.duration ?? 30);
  return (p.per ?? 0) * d;
}

const args = process.argv.slice(2);
const only = args.includes("--only") ? args[args.indexOf("--only") + 1] : "";
const dry = args.includes("--dry");
const jobs = (JSON.parse(readFileSync(args[0], "utf8")) as Job[]).filter(
  (j) => !existsSync(join(root, j.out)) && (!only || j.out.includes(only)),
);
const est = jobs.reduce((s, j) => s + estimate(j), 0);
console.log(
  `${jobs.length} jobs, up to $${est.toFixed(3)}; audio spent $${spent(true).toFixed(3)} of $${AUDIO_BUDGET}`,
);
if (dry) process.exit(0);

const K = key();
const auth = { Authorization: `Key ${K}` };
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function run(j: Job): Promise<void> {
  if (spent(true) + estimate(j) > AUDIO_BUDGET || spent(false) + estimate(j) > TOTAL_BUDGET) {
    console.log(`skip ${j.out}: budget`);
    return;
  }
  const sub = await fetch(`https://queue.fal.run/${j.model}`, {
    method: "POST",
    headers: { ...auth, "Content-Type": "application/json" },
    body: JSON.stringify(j.input),
  });
  if (!sub.ok) throw new Error(`${j.out}: submit ${sub.status}: ${(await sub.text()).slice(0, 300)}`);
  const { status_url, response_url } = (await sub.json()) as { status_url: string; response_url: string };
  for (;;) {
    await wait(3000);
    const st = (await (await fetch(status_url, { headers: auth })).json()) as { status: string };
    if (st.status === "COMPLETED") break;
    if (!["IN_QUEUE", "IN_PROGRESS"].includes(st.status)) throw new Error(`${j.out}: ${JSON.stringify(st)}`);
  }
  const r = await fetch(response_url, { headers: auth });
  const data = (await r.json()) as { audio?: { url: string } | { url: string }[]; usage?: { cost: number } };
  const audio = Array.isArray(data.audio) ? data.audio[0] : data.audio;
  if (!r.ok || !audio?.url) throw new Error(`${j.out}: result ${r.status}: ${JSON.stringify(data).slice(0, 300)}`);
  const file = Buffer.from(await (await fetch(audio.url)).arrayBuffer());
  mkdirSync(dirname(join(root, j.out)), { recursive: true });
  writeFileSync(join(root, j.out), file);
  const cost = data.usage?.cost ?? estimate(j);
  appendFileSync(
    SPEND,
    `| ${new Date().toISOString().slice(0, 16)} | ${j.model} | ${j.input.duration_seconds ?? j.input.duration ?? "-"}s | $${cost.toFixed(4)} | ${j.purpose} |\n`,
  );
  console.log(`${j.out}  $${cost.toFixed(4)}`);
}

const queue = [...jobs];
await Promise.all(
  Array.from({ length: 4 }, async () => {
    for (let j = queue.shift(); j; j = queue.shift())
      await run(j).catch((e: Error) => console.log(`FAIL ${e.message.slice(0, 400)}`));
  }),
);
console.log(`audio spent $${spent(true).toFixed(3)} of $${AUDIO_BUDGET}`);
