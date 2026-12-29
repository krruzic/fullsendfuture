// What the recording page and the converter share: where the owner's takes live, their manifest, and the lines as things to record.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import eventsFile from "../../data/announcer-events.json" with { type: "json" };
import moments from "./moments.json" with { type: "json" };

export const ROOT = resolve(import.meta.dirname, "../..");
/** (runs/ is the main tree's: a worktree has none of it) */
export const MAIN = dirname(
  execFileSync("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], {
    cwd: ROOT,
    encoding: "utf8",
  }).trim(),
);
export const RUNS = join(MAIN, "runs/announcer");
/** Read each time it is asked for: the page is open for hours, and others write in it. */
const LINES = join(ROOT, "data/announcer.json");
export const COLOURS = ["blue", "red", "yellow", "green"] as const;

/** A kept take. Its file: <id>[.<part>][.<colour>].<n>.wav, which without the <n> is the clip's name in the game. */
export interface Take {
  file: string;
  /** The clip it is a take of: <id>[.<part>][.<colour>]. */
  clip: string;
  id: string;
  part: string;
  colour: string;
  n: number;
  secs: number;
  peakDb: number;
  date: string;
  best: boolean;
  /** The words spoken, with the line's own mark ({a}, or the example colour) where a colour was. */
  says?: Say[];
  /** They aren't the script's. */
  edited?: boolean;
}
/** Some of a part's words, loud or calm. */
export interface Say {
  say: string;
  how: string;
}
/** The owner's wording, by line and part (edits.json beside the takes). */
export type Edits = Record<string, Record<string, Say[]>>;
export const readEdits = (dir: string): Edits =>
  existsSync(join(dir, "edits.json")) ? (JSON.parse(readFileSync(join(dir, "edits.json"), "utf8")) as Edits) : {};
export const sentence = (s: readonly Say[]): string => s.map((x) => x.say).join(" ");
export const bare = (s: string): string =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9{}]+/g, " ")
    .trim();

export function readTakes(dir: string): Take[] {
  const f = join(dir, "manifest.json");
  return existsSync(f) ? (JSON.parse(readFileSync(f, "utf8")) as { takes: Take[] }).takes : [];
}

/** Whole or not at all, and one take a line, for reading. */
export function writeTakes(dir: string, takes: Take[]): void {
  mkdirSync(dir, { recursive: true });
  const f = join(dir, "manifest.json");
  writeFileSync(`${f}.new`, `{ "takes": [\n${takes.map((t) => "  " + JSON.stringify(t)).join(",\n")}\n] }\n`);
  renameSync(`${f}.new`, f);
}

interface Written extends Say {
  part: string;
  /** Trailer: how long the picture gives it (s). */
  secs?: number;
}
export interface Part {
  /** "" (the line is one recording), before, after, missed; whole for a trailer line of one part. */
  name: string;
  says: Say[];
  /** What the recording in the game says, where the script has moved on. */
  was: string;
  /** The game's limit for the moment (s), 0: none. */
  max: number;
  /** Where the AI take is, if there is one: a clip's name. */
  ai: string;
}
export interface Job {
  id: string;
  kind: "game" | "trailer" | "name";
  group: string;
  now: string;
  /** What has to be true, for people. */
  when: string;
  /** Between the first two parts. */
  hit: string;
  parts: Part[];
  /** The line names a player: it has a recording a colour. */
  colours: boolean;
  isNew: boolean;
  /** Rewritten since it was recorded. */
  stale: boolean;
  multi: boolean;
  status: string;
}

const E = eventsFile.events as unknown as Record<string, { maxSecs: number; pair?: { with: string } }>;
const M = moments as unknown as Record<string, { group: string; now: string }>;
/** The writer's names for events (script.ts ALIAS), for their time limits. */
const ALSO: Record<string, string> = {
  "mine.ahead": "ahead.mine",
  "missile.closing": "ahead.missile",
  "rocket.closing": "ahead.missile",
  "bomb.ticking": "ahead.bomb",
  "edge.ahead": "ahead.fall",
  "jump.short": "ahead.fall",
  "jump.long": "ahead.jump",
  "hoop.approach": "ahead.hoop",
  "lava.rising": "ahead.hazard",
  "ring.closing": "ahead.hazard",
  "ram.closing": "ahead.ram",
  "danger.low": "danger",
  "streak.5": "streak",
  "repair.low": "escape",
  "loss.close": "close",
  win: "ahead.win",
};
export const NAMED = /\{[ab]\}|\b(blue|red|yellow|green)\b/i;

interface Raw {
  id: string;
  event: string;
  when?: string;
  hit?: string;
  before?: string;
  to?: string;
  needs?: string[];
  toRecord?: boolean;
  dynamics: Written[];
  stale?: boolean;
  text?: string;
  after?: string;
  ifMissed?: string;
}

export function jobs(): Job[] {
  const linesFile = JSON.parse(readFileSync(LINES, "utf8")) as { lines: unknown; trailer: unknown };
  const out: Job[] = [];
  for (const l of linesFile.lines as unknown as Raw[]) {
    const event = l.before && l.event === "win" ? "ahead.win" : (ALSO[l.event] ?? l.event);
    const max: Record<string, number> = {
      "": E[event]?.maxSecs ?? 0,
      before: E[event]?.maxSecs ?? 0,
      after: E[E[event]?.pair?.with ?? ""]?.maxSecs ?? 0,
      missed: E.phew.maxSecs,
    };
    const parts: Part[] = [];
    for (const d of l.dynamics) {
      // (a colour shouted first is a recording of its own: the Names group)
      if (d.part === "name") continue;
      const name = d.part === "whole" ? "" : d.part === "ifMissed" ? "missed" : d.part;
      // a line alone may be written as an `after`
      const key = !l.before && name === "after" ? "" : name;
      const p = parts.find((x) => x.name === key);
      if (p) p.says.push({ say: d.say, how: d.how });
      else
        parts.push({
          name: key,
          says: [{ say: d.say, how: d.how }],
          max: max[key],
          ai: key ? `${l.id}.${key}` : l.id,
          was: "",
        });
    }
    if (l.stale)
      for (const p of parts) {
        const now = { before: l.before, after: l.after, missed: l.ifMissed }[p.name] ?? l.text ?? l.after ?? "";
        if (bare(now) !== bare(sentence(p.says))) p.was = now;
      }
    // (the winner who still has every wheel: the first sentence alone)
    const end = parts.find((p) => p.name === "after");
    if (l.event === "win" && end && /wheel/i.test(sentence(end.says)))
      parts.push({
        name: "short",
        says: [{ say: sentence(end.says).split(/(?<=[!.?])\s/)[0], how: "loud" }],
        max: end.max,
        ai: `${l.id}.short`,
        was: "",
      });
    const m = M[l.event];
    out.push({
      id: l.id,
      kind: "game",
      group: m.group,
      now: m.now + (l.to ? " The game shouts the car's color first; you say the rest." : ""),
      when: l.when && l.when !== "as above" ? l.when : (l.needs ?? []).join(", "),
      hit: l.hit ?? (parts.some((p) => p.name === "after") ? "it happens" : ""),
      parts,
      colours: parts.some((p) => p.says.some((s) => NAMED.test(s.say))),
      isNew: !!l.toRecord,
      stale: !!l.stale,
      multi: l.dynamics.length > 1,
      status: "",
    });
  }
  for (const c of COLOURS)
    for (const n of [1, 2])
      out.push({
        id: `name.${c}.${n}`,
        kind: "name",
        group: M.name.group,
        now: M.name.now + (n === 2 ? " A second one, said differently." : ""),
        when: "",
        hit: "",
        parts: [
          { name: "", says: [{ say: `${c.toUpperCase()}!`, how: "loud" }], max: 0.9, ai: `name.${c}.${n}`, was: "" },
        ],
        colours: false,
        isNew: false,
        stale: false,
        multi: false,
        status: "",
      });
  for (const t of linesFile.trailer as unknown as (Raw & {
    at: number;
    over: string;
    status: string;
    cut?: string;
  })[]) {
    const two = t.dynamics.length > 1;
    out.push({
      id: t.id,
      kind: "trailer",
      group: t.status === "approved" ? "Trailer: opening and closing" : "Trailer: in the cut",
      now: `${Math.floor(t.at / 60)}:${(t.at % 60).toFixed(0).padStart(2, "0")} in the trailer, over: ${t.over}.`,
      when: t.cut ?? "",
      hit: (t.hit ?? "").replace(/^[\d.]+ /, ""),
      parts: t.dynamics.map((d) => ({
        name: two ? d.part : "",
        says: [{ say: d.say, how: d.how }],
        max: (d.secs ?? 0) * 1.25,
        ai: `trailer/${two ? `${t.id}.${d.part}` : t.id}`,
        was: "",
      })),
      colours: false,
      isNew: false,
      stale: false,
      multi: two,
      status: t.status,
    });
  }
  return out;
}

/** The file of the AI's take of a clip, or null. */
export function aiFile(clip: string): string | null {
  if (!/^[\w./-]+$/.test(clip) || clip.includes("..")) return null;
  const at = clip.startsWith("trailer/")
    ? [join(ROOT, "tools/trailer/voice", `${clip.slice(8)}.flac`)]
    : ["mp3", "wav"].map((x) => join(RUNS, "round5/chosen-raw", `${clip}.${x}`));
  return at.find((f) => existsSync(f)) ?? null;
}

interface Line extends Raw {
  spoken?: Record<string, string>;
}
/** The recordings a part of a line has: one, or one a colour. */
export const clipsOf = (id: string, part: Part): string[] => {
  const base = [id, part.name].filter(Boolean).join(".");
  return NAMED.test(sentence(part.says)) || NAMED.test(part.was) ? COLOURS.map((c) => `${base}.${c}`) : [base];
};

/** The script takes on what the packed recordings say (tools/announcer/pack.ts, with the sound, so that no subtitle runs ahead of it):
 * a recording's own words go in `spoken`; once all of a part's say the same, they are the line's. Returns the lines it changed. */
export function applyWording(performed: Record<string, Say[]>): string[] {
  const file = JSON.parse(readFileSync(LINES, "utf8")) as { lines: Line[] };
  const changed: string[] = [];
  const parts = new Map(jobs().map((j) => [j.id, j.parts]));
  for (const l of file.lines) {
    const before = JSON.stringify(l);
    const spoken = { ...l.spoken };
    const all: string[] = [];
    for (const p of parts.get(l.id) ?? []) {
      const clips = clipsOf(l.id, p);
      if (p.name !== "short") all.push(...clips);
      const field =
        { before: "before", after: "after", missed: "ifMissed", short: "" }[p.name] ?? (l.text ? "text" : "after");
      const text = field ? ((l as unknown as Record<string, string>)[field] ?? "") : p.says[0].say;
      for (const c of clips)
        if (performed[c]) {
          const said = sentence(performed[c]);
          if (bare(said) === bare(text)) delete spoken[c];
          else spoken[c] = said;
        }
      const says = clips.map((c) => spoken[c]);
      const one = says[0];
      // (a line keeps its colour slot: the game finds its recordings by it)
      if (field && one && says.every((x) => x && bare(x) === bare(one)) && NAMED.test(one) === NAMED.test(text)) {
        (l as unknown as Record<string, string>)[field] = one;
        for (const c of clips) delete spoken[c];
        const name = { before: "before", after: "after", missed: "ifMissed" }[p.name] ?? "whole";
        const first = l.dynamics.findIndex((d) => d.part === name || (name === "whole" && d.part === "after"));
        const mine = performed[clips[0]];
        if (first >= 0 && mine) {
          const part = l.dynamics[first].part;
          const rest = l.dynamics.filter((d) => d.part !== part);
          rest.splice(first, 0, ...mine.map((m) => ({ part, ...m })));
          l.dynamics = rest;
        }
      }
    }
    if (all.length && all.every((c) => performed[c])) {
      delete l.stale;
      delete l.toRecord;
    }
    if (Object.keys(spoken).length) l.spoken = spoken;
    else delete l.spoken;
    if (JSON.stringify(l) !== before) changed.push(l.id);
  }
  if (changed.length) writeFileSync(LINES, JSON.stringify(file, null, 2) + "\n");
  return changed;
}

/** A trailer line's new words go straight into the script: the edit reads them there. */
export function applyTrailer(id: string, part: string, says: Say[]): void {
  const file = JSON.parse(readFileSync(LINES, "utf8")) as { trailer: (Raw & Record<string, unknown>)[] };
  const t = file.trailer.find((x) => x.id === id);
  if (!t) return;
  t[part === "after" ? "after" : "before"] = sentence(says);
  const name = part || t.dynamics[0].part;
  const at = t.dynamics.findIndex((d) => d.part === name);
  t.dynamics = [
    ...t.dynamics.slice(0, at),
    ...says.map((x) => ({ part: name, ...x })),
    ...t.dynamics.slice(at).filter((d) => d.part !== name),
  ];
  writeFileSync(LINES, JSON.stringify(file, null, 2) + "\n");
}
