// Paid image generation through fal (Nano Banana 3), with every call logged to SPEND.md and a hard budget stop.
//   pnpm fal <out.png> --prompt <file.txt> [--ref <img>]... [--res 1K|2K|4K] [--aspect 1:1] [--bg transparent]
//            [--purpose "..."]
// With refs it calls google/nano-banana-3/edit (refs as style references), else google/nano-banana-3. FAL_KEY is
// read at run time from ../grudge/.env (or the environment); it is never printed or written anywhere.
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, extname, join } from "node:path";

const root = new URL("..", import.meta.url).pathname;
const BUDGET = 104;
const SPEND = join(root, "SPEND.md");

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

export function spent(): number {
  if (!existsSync(SPEND)) return 0;
  let t = 0;
  for (const line of readFileSync(SPEND, "utf8").split("\n")) {
    const m = line.match(/^\| \d{4}-[^|]+\|[^|]+\|[^|]+\| \$([\d.]+) \|/);
    if (m) t += Number(m[1]);
  }
  return t;
}

const args = process.argv.slice(2);
const opt = (k: string, d?: string) => {
  const i = args.indexOf(`--${k}`);
  return i >= 0 ? args[i + 1] : d;
};
const refs = args.flatMap((a, i) => (args[i - 1] === "--ref" ? [a] : []));
const out = args[0];
const promptFile = opt("prompt");
if (!out || !promptFile) throw new Error("usage: fal <out.png> --prompt <file> [--ref img]...");
// (before the paid call: a missing output directory lost the image after it was paid for)
mkdirSync(dirname(out), { recursive: true });
const prompt = readFileSync(promptFile, "utf8");
const res = opt("res", "4K")!;
const purpose = opt("purpose", promptFile)!;
if (spent() >= BUDGET) throw new Error(`budget reached: $${spent().toFixed(2)} of $${BUDGET}`);

const uri = (f: string) => {
  const ext = extname(f).slice(1).toLowerCase();
  const mime = ext === "jpg" || ext === "jpeg" ? "image/jpeg" : ext === "webp" ? "image/webp" : "image/png";
  return `data:${mime};base64,${readFileSync(f).toString("base64")}`;
};

const model = refs.length ? "google/nano-banana-3/edit" : "google/nano-banana-3";
const input: Record<string, unknown> = {
  prompt,
  resolution: res,
  aspect_ratio: opt("aspect", "1:1"),
  output_format: "png",
  thinking_level: opt("thinking", "minimal"),
};
if (refs.length) input.image_urls = refs.map(uri);
if (opt("bg")) input.background = opt("bg");

const K = key();
const auth = { Authorization: `Key ${K}` };
const sub = await fetch(`https://queue.fal.run/${model}`, {
  method: "POST",
  headers: { ...auth, "Content-Type": "application/json" },
  body: JSON.stringify(input),
});
if (!sub.ok) throw new Error(`submit ${sub.status}: ${await sub.text()}`);
const { status_url, response_url } = (await sub.json()) as { status_url: string; response_url: string };
for (;;) {
  await new Promise((r) => setTimeout(r, 3000));
  const st = (await (await fetch(status_url, { headers: auth })).json()) as { status: string };
  if (st.status === "COMPLETED") break;
  if (!["IN_QUEUE", "IN_PROGRESS"].includes(st.status)) throw new Error(JSON.stringify(st));
}
const r = await fetch(response_url, { headers: auth });
const data = (await r.json()) as { images: { url: string }[]; usage?: { cost: number }; detail?: unknown };
if (!r.ok || !data.images?.length) throw new Error(`result ${r.status}: ${JSON.stringify(data).slice(0, 500)}`);
const img = await fetch(data.images[0].url);
writeFileSync(out, Buffer.from(await img.arrayBuffer()));
const cost = data.usage?.cost ?? 0;
if (!existsSync(SPEND))
  writeFileSync(
    SPEND,
    "# fal spend (paid generation; tools/fal.ts appends a row per call)\n\n" +
      "| date | model | resolution | cost | purpose |\n| --- | --- | --- | --- | --- |\n",
  );
appendFileSync(
  SPEND,
  `| ${new Date().toISOString().slice(0, 16)} | ${model} | ${res} | $${cost.toFixed(4)} | ${purpose} |\n`,
);
console.log(`${out}  $${cost.toFixed(4)}  total $${spent().toFixed(2)} of $${BUDGET}`);
