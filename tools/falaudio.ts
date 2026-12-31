// Paid audio generation through fal (music and sound effects), every call logged to SPEND.md, with a hard stop at
// the audio budget (rows whose purpose starts "audio:"; "trailer:", "announcer:", "arenasound:", "battlemusic:" and "station:" (with its pictures 8) rows have their own) and at the overall budget
// (keep TOTAL_BUDGET the same as tools/fal.ts's BUDGET).
//   pnpm falaudio <jobs.json> [--only <substring>] [--dry]  (--dry first: a fresh worktree has none of the old raw takes, so a wide --only pays for them again)
// jobs.json: [{ "out": "runs/gen/audio/x.mp3", "model": "elevenlabs/sound-effects/v3", "input": {...},
//               "purpose": "audio: ..." }]; jobs whose `out` already exists are skipped (re-runs are free).
// FAL_KEY is read at run time from ../grudge/.env (or the environment); it is never printed or written anywhere.
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

const root = new URL("..", import.meta.url).pathname;
const SPEND = join(root, "SPEND.md");
const TOTAL_BUDGET = 104;
const BUDGETS: Record<string, number> = {
  audio: 8,
  trailer: 3.06,
  announcer: 10.8,
  arenasound: 1.5,
  battlemusic: 2,
  station: 8,
};

/** Price per call (flat), per second of output (per), per minute, rounded up (minute), or per 1000 characters (chars). */
const PRICE: Record<string, { flat?: number; per?: number; minute?: number; chars?: number }> = {
  "elevenlabs/music/v2.5": { minute: 0.6 },
  "elevenlabs/sound-effects/v3": { per: 0.002 },
  "fal-ai/elevenlabs/sound-effects/v2": { per: 0.002 },
  "google/lyria-3.5": { flat: 0.1 },
  "fal-ai/lyria3/pro": { flat: 0.08 },
  "fal-ai/stable-audio-3/medium/text-to-audio": { flat: 0.0376 },
  "fal-ai/stable-audio-3/small/sfx/text-to-audio": { flat: 0.0206 },
  "minimax/music-3": { per: 0.002 },
  "elevenlabs/tts/eleven-v4": { chars: 0.08 },
  "fal-ai/elevenlabs/tts/eleven-v3": { chars: 0.1 },
  "fal-ai/elevenlabs/tts/multilingual-v2": { chars: 0.1 },
  "fal-ai/qwen-3-tts/voice-design/1.7b": { chars: 0.09 },
  "google/gemini-3.8-flash-tts": { flat: 0.008 },
};

interface Job {
  out: string;
  model: string;
  input: Record<string, unknown>;
  purpose: string;
}

function key(): string {
  if (process.env.FAL_KEY) return process.env.FAL_KEY;
  // beside this tree, or the usual place (an agent worktree lives elsewhere)
  const env = [join(root, "../grudge/.env"), join(homedir(), "Projects/grudge/.env")].find((f) => existsSync(f));
  for (const line of env ? readFileSync(env, "utf8").split("\n") : []) {
    const m = line.match(/^\s*FAL_KEY\s*=\s*(.*)\s*$/);
    if (m) return m[1].replace(/^["']|["']$/g, "");
  }
  throw new Error("FAL_KEY missing");
}

const kindOf = (purpose: string) => purpose.trim().split(":")[0];

/** Spent on one kind of purpose ("audio", "trailer"), or on everything. */
function spent(kind?: string): number {
  if (!existsSync(SPEND)) return 0;
  let t = 0;
  for (const line of readFileSync(SPEND, "utf8").split("\n")) {
    const m = line.match(/^\| \d{4}-[^|]+\|[^|]+\|[^|]+\| \$([\d.]+) \|([^|]*)\|/);
    if (m && (!kind || kindOf(m[2]) === kind)) t += Number(m[1]);
  }
  return t;
}

/** Worst-case cost of a job before it runs (per-second models: the requested duration, else 30 s). */
function estimate(j: Job): number {
  const p = PRICE[j.model];
  if (!p) throw new Error(`no price for ${j.model}`);
  if (p.flat) return p.flat;
  if (p.chars) return (p.chars * String(j.input.text ?? "").length) / 1000;
  if (p.minute) {
    const plan = j.input.composition_plan as { chunks: { duration_ms: number }[] } | undefined;
    const ms = plan ? plan.chunks.reduce((a, c) => a + c.duration_ms, 0) : Number(j.input.music_length_ms ?? 600000);
    return p.minute * Math.ceil(ms / 60000);
  }
  const d = Number(j.input.duration_seconds ?? j.input.duration ?? 30);
  return (p.per ?? 0) * d;
}

const args = process.argv.slice(2);
const only = args.includes("--only") ? args[args.indexOf("--only") + 1] : "";
const dry = args.includes("--dry");
const jobs = (JSON.parse(readFileSync(args[0], "utf8")) as Job[]).filter(
  (j) => !existsSync(join(root, j.out)) && (!only || j.out.includes(only)),
);
const kinds = [...new Set(jobs.map((j) => kindOf(j.purpose)))];
for (const k of kinds) if (!(k in BUDGETS)) throw new Error(`no budget for "${k}:" jobs`);
const spentLine = () => kinds.map((k) => `${k} spent $${spent(k).toFixed(3)} of $${BUDGETS[k]}`).join(", ");
const est = jobs.reduce((s, j) => s + estimate(j), 0);
console.log(`${jobs.length} jobs, up to $${est.toFixed(3)}; ${spentLine()}`);
if (dry) process.exit(0);

const K = key();
const auth = { Authorization: `Key ${K}` };
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** What the calls in flight will cost: they aren't in SPEND.md yet. */
let flying = 0;

async function run(j: Job): Promise<void> {
  const kind = kindOf(j.purpose);
  const due = flying + estimate(j);
  if (spent(kind) + due > BUDGETS[kind] || spent() + due > TOTAL_BUDGET) {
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

async function pay(j: Job): Promise<void> {
  const run1 = run(j);
  flying += estimate(j);
  await run1.finally(() => (flying -= estimate(j)));
}

const queue = [...jobs];
await Promise.all(
  Array.from({ length: 4 }, async () => {
    for (let j = queue.shift(); j; j = queue.shift())
      await pay(j).catch((e: Error) => console.log(`FAIL ${e.message.slice(0, 400)}`));
  }),
);
console.log(spentLine());
