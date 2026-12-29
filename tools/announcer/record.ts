// `pnpm announcer:record`: the page where the owner records the announcer's lines. http://localhost:5290/
// A server for this machine only (127.0.0.1, no dependencies): it hands out the page (record.html) and the lines, and writes every kept
// take to runs/announcer/owner/ in the main tree with manifest.json beside them. Nothing is sent anywhere: tools/announcer/convert.ts
// does that, when it is asked to.  --port=5290  --dir=<folder for the takes>
import { createReadStream, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { join, resolve } from "node:path";
import { aiFile, bare, jobs, readEdits, readTakes, RUNS, sentence, writeTakes, type Say, type Take } from "./lib.ts";

const opt = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const PORT = Number(opt("port") ?? 5290);
const DIR = resolve(opt("dir") ?? join(RUNS, "owner"));
const BIN = join(DIR, "deleted");
mkdirSync(DIR, { recursive: true });

const NAME = /^[a-z]+\d*(\.[a-z0-9]+)*$/;
const send = (res: ServerResponse, code: number, body: string | Buffer, type = "application/json") => {
  res.writeHead(code, { "Content-Type": type, "Cache-Control": "no-store" });
  res.end(body);
};
async function read(req: IncomingMessage, max = 40e6): Promise<Buffer> {
  const all: Buffer[] = [];
  let n = 0;
  for await (const c of req) {
    n += (c as Buffer).length;
    if (n > max) throw new Error("too long a recording");
    all.push(c as Buffer);
  }
  return Buffer.concat(all);
}
/** The next free number of a clip, never one that was used (deleted ones too). */
function nextTake(clip: string): number {
  const used = [DIR, BIN]
    .flatMap((d) => (existsSync(d) ? readdirSync(d) : []))
    .filter((f) => f.startsWith(`${clip}.`) && /^\d+\.wav$/.test(f.slice(clip.length + 1)))
    .map((f) => parseInt(f.slice(clip.length + 1)));
  return Math.max(0, ...used) + 1;
}

/** Words from the page: a few pieces, each loud or calm. */
function sayings(x: unknown): Say[] {
  const ok =
    Array.isArray(x) &&
    x.length > 0 &&
    x.length < 9 &&
    x.every((s: Say) => typeof s?.say === "string" && s.say.length < 200 && ["loud", "calm"].includes(s.how));
  if (!ok) throw new Error("strange words");
  return (x as Say[]).map((s) => ({ say: s.say.replace(/\s+/g, " ").trim(), how: s.how }));
}
function edit(id: string, body: unknown): unknown {
  const j = jobs().find((x) => x.id === id);
  if (!j) throw new Error(`no line ${id}`);
  const all = readEdits(DIR);
  delete all[id];
  if (body) {
    const mine: Record<string, Say[]> = {};
    for (const p of j.parts) {
      const s = (body as Record<string, unknown>)[p.name];
      if (!s) continue;
      const now = sayings(s);
      if (JSON.stringify(now) !== JSON.stringify(p.says)) mine[p.name] = now;
    }
    if (Object.keys(mine).length) all[id] = mine;
  }
  const f = join(DIR, "edits.json");
  writeFileSync(`${f}.new`, JSON.stringify(all, null, 1) + "\n");
  renameSync(`${f}.new`, f);
  return all;
}

function keep(q: URLSearchParams, wav: Buffer): Take {
  const [id, part, colour] = ["id", "part", "colour"].map((k) => q.get(k) ?? "");
  const clip = [id, part, colour].filter(Boolean).join(".");
  if (!NAME.test(clip)) throw new Error(`a strange name: ${clip}`);
  if (wav.length < 1000 || wav.toString("latin1", 0, 4) !== "RIFF" || wav.toString("latin1", 8, 12) !== "WAVE")
    throw new Error("not a wav");
  const part0 = jobs()
    .find((j) => j.id === id)
    ?.parts.find((p) => p.name === part);
  if (!part0) throw new Error(`no line ${clip}`);
  const says = q.get("says") ? sayings(JSON.parse(q.get("says")!)) : part0.says;
  const said = { says, edited: bare(sentence(says)) !== bare(sentence(part0.says)) };
  const n = nextTake(clip);
  const file = `${clip}.${n}.wav`;
  writeFileSync(join(DIR, `${file}.new`), wav);
  renameSync(join(DIR, `${file}.new`), join(DIR, file));
  const takes = readTakes(DIR);
  // (the newest is the best until somebody says otherwise)
  for (const t of takes) if (t.clip === clip) t.best = false;
  const secs = Math.round(((wav.length - 44) / 2 / 48000) * 1000) / 1000;
  const take: Take = {
    file,
    clip,
    id,
    part,
    colour,
    n,
    secs,
    peakDb: Math.round(Number(q.get("peak") ?? 0) * 10) / 10,
    date: new Date().toISOString(),
    best: true,
    ...said,
  };
  writeTakes(DIR, [...takes, take]);
  return take;
}

const server = createServer((req, res) => {
  void (async () => {
    const url = new URL(req.url ?? "/", "http://x");
    // (a web page elsewhere can't reach in, whatever name it gives this address)
    const host = (req.headers.host ?? "").replace(/:\d+$/, "");
    const origin = req.headers.origin;
    if (!["localhost", "127.0.0.1"].includes(host)) return send(res, 403, "this machine only", "text/plain");
    if (origin && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) return send(res, 403, "no", "text/plain");
    const at = url.pathname;
    if (req.method === "POST" && req.headers["x-announcer"] !== "1") return send(res, 403, "no", "text/plain");
    if (at === "/")
      return send(res, 200, readFileSync(join(import.meta.dirname, "record.html")), "text/html; charset=utf-8");
    if (at === "/lines") {
      const all = jobs().map((j) => ({
        ...j,
        parts: j.parts.map((p) => {
          const named = j.kind === "game" && p.says.some((s) => /\{[ab]\}|\b(blue|red|yellow|green)\b/i.test(s.say));
          return { ...p, named, hasAi: !!(p.ai && (aiFile(p.ai) || aiFile(`${p.ai}.blue`))) };
        }),
      }));
      return send(res, 200, JSON.stringify({ dir: DIR, jobs: all, takes: readTakes(DIR), edits: readEdits(DIR) }));
    }
    if (at === "/take" && req.method === "POST")
      return send(res, 200, JSON.stringify(keep(url.searchParams, await read(req))));
    if (at === "/edit" && req.method === "POST") {
      const body: unknown = JSON.parse((await read(req, 20000)).toString() || "null");
      return send(res, 200, JSON.stringify(edit(url.searchParams.get("id") ?? "", body)));
    }
    if ((at === "/best" || at === "/delete") && req.method === "POST") {
      const takes = readTakes(DIR);
      const t = takes.find((x) => x.file === url.searchParams.get("file"));
      if (!t) return send(res, 404, "no such take", "text/plain");
      const same = takes.filter((x) => x.clip === t.clip);
      if (at === "/best") for (const x of same) x.best = x === t;
      else {
        mkdirSync(BIN, { recursive: true });
        if (existsSync(join(DIR, t.file))) renameSync(join(DIR, t.file), join(BIN, t.file));
        const left = same.filter((x) => x !== t);
        if (t.best && left.length) left[left.length - 1].best = true;
      }
      const now = at === "/best" ? takes : takes.filter((x) => x !== t);
      writeTakes(DIR, now);
      return send(res, 200, JSON.stringify(now));
    }
    const own = at.startsWith("/owner/") && readTakes(DIR).find((t) => t.file === decodeURIComponent(at.slice(7)));
    const file = own
      ? join(DIR, own.file)
      : at.startsWith("/ai/")
        ? (aiFile(decodeURIComponent(at.slice(4))) ?? aiFile(`${decodeURIComponent(at.slice(4))}.blue`))
        : null;
    if (!file || !existsSync(file)) return send(res, 404, "nothing here", "text/plain");
    res.writeHead(200, {
      "Content-Type": file.endsWith(".mp3") ? "audio/mpeg" : file.endsWith(".flac") ? "audio/flac" : "audio/wav",
      "Cache-Control": "no-store",
    });
    createReadStream(file).pipe(res);
  })().catch((e: Error) => send(res, 500, e.message, "text/plain"));
});
server.on("error", (e: NodeJS.ErrnoException) => {
  if (e.code !== "EADDRINUSE") throw e;
  console.log(`Already running, or something else is on ${PORT}: open http://localhost:${PORT}/ (or --port=5291)`);
  process.exit(1);
});
server.listen(PORT, "127.0.0.1", () => console.log(`Record at http://localhost:${PORT}/\nTakes go to ${DIR}`));
