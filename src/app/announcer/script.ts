// What the announcer can say (no DOM; tools/announcersim.ts and the tests run it): the event table
// (data/announcer-events.json), the written lines (data/announcer.json) and, for an event nobody has written for yet, stand-ins
// made from its stub, as many as the finished script will have, so the repeats and the silences are already the real ones.
//   a written line   { id, event, text, needs?, to? }: {a} and {b} in the text are the colours of the event's two cars;
//                    needs: tags the moment must carry ("arena:atomic", "hour:night", "weapon:mine", "skin:hedge"); to: "a" or
//                    "b": the line is two recordings, that car's colour called out first ("Yellow!"), then the text
//   or in halves     { id, event, before, after?, ifMissed? }: <id>.before is said, it happens, <id>.after finishes it (or
//                    <id>.missed); nothing else finishes that line. A colour written out ("Blue") is an example
//   its recordings   <id> (no colour named), <id>.<colour> (one), name.<colour>.<1..2> before it (`to`); never three colours
import eventsFile from "../../../data/announcer-events.json" with { type: "json" };
import linesFile from "../../../data/announcer.json" with { type: "json" };

export type EventId = keyof typeof eventsFile.events;
export type Intensity = "routine" | "notable" | "big" | "peak";
export const COLOURS = ["blue", "red", "yellow", "green"] as const;
export type Colour = (typeof COLOURS)[number];

export interface EventDef {
  on: string;
  a?: string;
  b?: string;
  intensity: Intensity;
  priority: number;
  maxSecs: number;
  delay: number;
  wait: number;
  cooldown: number;
  variants: { plain: number; one: number; two: number };
  pack: string;
  follow?: boolean;
  family?: string;
  per?: "arena";
  pair?: { role: "setup" | "payoff"; with: string };
  /** Only ever the second half of its own set-up. */
  fixed?: boolean;
  perMatch?: { fired: number; said: number };
  stub: string[];
}
export const EVENTS = eventsFile.events as unknown as Record<EventId, EventDef>;

export interface Line {
  id: string;
  event: EventId;
  text: string;
  needs: string[];
  to?: "a" | "b";
  /** The second half of this line, and of no other. */
  with?: string;
  /** The writer's own estimate (s). */
  secs?: number;
  /** What single recordings say, where their words aren't the line's: by clip. */
  spoken?: Record<string, string>;
  /** A stand-in for a line still to be written. */
  stub?: boolean;
}

/** Words a second in the voice's takes (docs/handoff/announcer.md: 2 to 3). */
const PACE = 2.8;
export const estimate = (text: string): number => 0.25 + text.split(/\s+/).filter(Boolean).length / PACE;

const ARENAS = ["stadium", "melee", "tundra", "atomic", "downtown", "plaza", "roadkill", "dungeon", "hirise"];

/** The writer's names for moments the table calls something else, with what must be true of them, and which car a line's
 * example colour is, before and after (else the subject). */
const ALIAS: Record<string, { event: EventId; needs?: string[]; who?: ["a" | "b", "a" | "b"] }> = {
  "mine.ahead": { event: "ahead.mine" },
  "missile.closing": { event: "ahead.missile", needs: ["weapon:missile"] },
  "rocket.closing": { event: "ahead.missile", needs: ["weapon:rocket"] },
  "bomb.ticking": { event: "ahead.bomb" },
  "edge.ahead": { event: "ahead.fall", needs: ["ground"] },
  "jump.short": { event: "ahead.fall", needs: ["air"] },
  "jump.long": { event: "ahead.jump" },
  "hoop.approach": { event: "ahead.hoop" },
  "lava.rising": { event: "ahead.hazard", needs: ["lava"] },
  "ring.closing": { event: "ahead.hazard", needs: ["ring"] },
  "ram.closing": { event: "ahead.ram", who: ["b", "a"] },
  "danger.low": { event: "danger" },
  // (nothing knows yet how often a grenade bounced: this line waits)
  "kill.grenade": { event: "kill.grenade", needs: ["bounced"] },
  "kill.sonic": { event: "kill.sonic", needs: ["wall"] },
  "streak.5": { event: "streak", needs: ["n:5"] },
  "repair.low": { event: "escape", needs: ["repair"] },
  "loss.close": { event: "close" },
  lead: { event: "lead", needs: ["late"] },
};

/** A line as written: `before` [it happens] `after` (or `ifMissed`), or `after` / `text` alone. */
interface Draft {
  id: string;
  event: string;
  text?: string;
  before?: string;
  beforeSecs?: number;
  after?: string;
  afterSecs?: number;
  /** Of `text`. */
  secs?: number;
  ifMissed?: string;
  needs?: string[];
  to?: "a" | "b";
  spoken?: Record<string, string>;
}

/** The lines a written one becomes: a set-up, its own pay-off and its own miss are three. Unknown events: none. */
export function readLines(d: Draft): Line[] {
  const known = ALIAS[d.event] ?? (d.event in EVENTS ? { event: d.event as EventId } : null);
  if (!known) return [];
  const { event } = known;
  const needs = [...new Set([...(known.needs ?? []), ...(d.needs ?? [])])];
  const pair = EVENTS[event].pair;
  const slot = (text: string, who: "a" | "b") =>
    text.replace(new RegExp(`\\b(${COLOURS.join("|")})\\b`, "gi"), `{${who}}`);
  const [w0, w1] = known.who ?? ["a", "a"];
  const own = (id: string, who: "a" | "b"): Partial<Line> => {
    const mine = Object.entries(d.spoken ?? {}).filter(([c]) => c === id || COLOURS.some((k) => c === `${id}.${k}`));
    return mine.length ? { spoken: Object.fromEntries(mine.map(([c, t]) => [c, slot(t, who)])) } : {};
  };
  const line = (id: string, ev: EventId, text: string, who: "a" | "b", more: Partial<Line> = {}): Line => ({
    id,
    event: ev,
    text: slot(text, who),
    needs,
    ...own(id, who),
    ...more,
  });
  const to = d.to ? { to: d.to } : {};
  if (!d.before) {
    const text = d.text ?? d.after;
    return text ? [line(d.id, event, text, w0, { secs: d.secs ?? d.afterSecs, ...to })] : [];
  }
  const first = `${d.id}.before`;
  // (the win: his set-up is the shot that can win it)
  const set = event === "win" ? "ahead.win" : event;
  const after = event === "win" ? "pay.win" : pair?.role === "setup" ? (pair.with as EventId) : null;
  const out = [line(first, set, d.before, w0, { secs: d.beforeSecs, ...to })];
  const second = { needs: [], with: first };
  if (d.after && after) out.push(line(`${d.id}.after`, after, d.after, w1, { secs: d.afterSecs, ...second }));
  // (the writer's note on the win: past its first sentence it is about a winner who has lost a wheel)
  if (event === "win" && d.after && /wheel/i.test(d.after)) {
    out[1].needs = ["wheels"];
    out.push(line(`${d.id}.short`, "pay.win", d.after.split(/(?<=[!.?])\s/)[0], w1, second));
  }
  if (d.ifMissed && after) out.push(line(`${d.id}.missed`, "phew", d.ifMissed, w1, second));
  return out;
}

/** The lines in data/announcer.json. */
function written(): Line[] {
  return (linesFile as unknown as { lines: Draft[] }).lines.flatMap(readLines);
}

/** The lines an event will have, all with its stub's words. */
function standIns(id: EventId): Line[] {
  const E = EVENTS[id];
  const out: Line[] = [];
  const add = (kind: string, n: number) => {
    for (let k = 1; k <= n; k++)
      out.push({ id: `${id}#${kind}${k}`, event: id, text: E.stub[(k - 1) % E.stub.length], needs: [], stub: true });
  };
  add("plain", E.variants.plain);
  add("one", E.variants.one);
  add("two", E.variants.two);
  return out;
}

export class Script {
  private by = new Map<string, Line[]>();
  private spare = new Map<EventId, Line[]>();

  constructor(
    lines: Line[] = written(),
    private stubs = true,
  ) {
    for (const l of lines) this.by.set(l.event, [...(this.by.get(l.event) ?? []), l]);
    for (const id of Object.keys(EVENTS) as EventId[]) this.spare.set(id, standIns(id));
  }

  /** Every written line of an event. */
  all(event: EventId): Line[] {
    return this.by.get(event) ?? [];
  }

  /** The lines true of a moment with these tags; stand-ins make up the number where too few are written. `after`: the set-up
   * they must finish: a written one is only finished by its own second half. */
  lines(event: EventId, tags: readonly string[], after?: Line): Line[] {
    if (after && !after.stub) {
      const own = this.all(event).filter((l) => l.with === after.id && l.needs.every((n) => tags.includes(n)));
      // (a miss that has no words of its own: any that suits every miss)
      if (own.length || event !== "phew") return own;
    }
    if (EVENTS[event].fixed) return [];
    const have = this.all(event).filter((l) => !l.with && l.needs.every((n) => tags.includes(n)));
    if (!this.stubs) return have;
    const spare = this.spare.get(event) ?? [];
    return [...have, ...spare.slice(0, Math.max(0, spare.length - have.length))];
  }
}

const cap = (c: string) => c[0].toUpperCase() + c.slice(1);
export interface Names {
  a?: Colour;
  b?: Colour;
}
/** The words on screen. */
export function words(l: Pick<Line, "text" | "to"> & Partial<Line>, m: Names): string {
  const who = /\{([ab])\}/.exec(l.text)?.[1] as "a" | "b" | undefined;
  const text = l.spoken?.[who ? `${l.id}.${m[who]}` : `${l.id}`] ?? l.text;
  // (capitals and dots are for the voice)
  const calm = text.replace(/\b[A-Z']{2,}\b/g, (w) => (w === "HIRISE" ? w : w.toLowerCase()));
  const fill = calm.replace(/\{([ab])\}/g, (_s, k: "a" | "b") => cap(m[k] ?? "somebody"));
  const said = fill.replace(/([.!?]\s+)([a-z])/g, (_s, p: string, c: string) => p + c.toUpperCase());
  const s = l.to ? `${cap(m[l.to] ?? "you")}! ${said}` : said;
  return s[0].toUpperCase() + s.slice(1);
}

/** The recordings a line plays, in order (null: it names a car the moment hasn't got, or more colours than a line may). */
export function clips(l: Line, m: Names, take = 1): string[] | null {
  const slots = [...new Set([...l.text.matchAll(/\{([ab])\}/g)].map((x) => x[1] as "a" | "b"))];
  if ([...slots, ...(l.to ? [l.to] : [])].some((s) => !m[s])) return null;
  if (l.stub) return [];
  if (slots.length > 1) return null;
  const main = slots.length ? `${l.id}.${m[slots[0]]}` : l.id;
  return l.to ? [`name.${m[l.to]}.${take}`, main] : [main];
}

/** The download a line's recordings are in: its arena's, or its event's. */
export function packOf(l: Pick<Line, "event" | "needs">): string {
  const at = l.needs.find((n) => n.startsWith("arena:"));
  if (at) return at;
  const p = EVENTS[l.event].pack;
  // (a line about every arena, in an event that is by arena)
  return p === "arena" ? "core" : p;
}

/** How many recordings the event table asks for. */
export function recordings(): { events: number; lines: number; files: number; secs: number } {
  const t = { events: 0, lines: 0, files: 8, secs: 8 * 0.6 };
  for (const E of Object.values(EVENTS)) {
    const k = E.per === "arena" ? ARENAS.length : 1;
    const V = E.variants;
    const files = k * (V.plain + 4 * V.one + 4 * V.two);
    t.events++;
    t.lines += k * (V.plain + V.one + V.two);
    t.files += files;
    // (lines run to about four fifths of the longest the moment allows)
    t.secs += files * E.maxSecs * 0.8;
  }
  return t;
}
