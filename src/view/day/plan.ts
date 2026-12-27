// Day and night, the part that is only numbers (docs/handoff/daynight.md): the clock, the path of the sun and the moon
// over each arena, which lamps are out by day. No three.js, no DOM: the bake (tools/bake.ts), the game and the tests read
// the same file. An arena's own designed look is one point of its day: its signature hour, where a match starts.

export type V3 = [number, number, number];
/** The match rule (data/rules.json `daytime`). */
export type DayRule = "cycle" | "dawn" | "day" | "dusk" | "night";

/** Seconds a whole day takes. */
export const DAY_SECS = 600;
/** The clock: [hour, seconds into the day]. Dawn and dusk go by slowly, the night faster than the day. */
const CLOCK: [number, number][] = [
  [0, 0],
  [5, 105],
  [7.25, 185],
  [16.75, 400],
  [19.5, 490],
  [24, 600],
];
const FIXED = { dawn: 6.7, day: 13, dusk: 17.55, night: 0.5 } as const;

const walk = (x: number, from: 0 | 1): number => {
  const to = (1 - from) as 0 | 1;
  let i = 0;
  while (i < CLOCK.length - 2 && x > CLOCK[i + 1][from]) i++;
  const a = CLOCK[i],
    b = CLOCK[i + 1];
  return a[to] + ((x - a[from]) / (b[from] - a[from])) * (b[to] - a[to]);
};
const wrap = (x: number, n: number) => ((x % n) + n) % n;

/** The hour (0..24) `t` seconds of match time after the start hour. */
export function hourAt(start: number, t: number): number {
  return walk(wrap(walk(start, 0) + Math.max(0, t), DAY_SECS), 1);
}
/** What time it is in a match: every machine and every view works it out from the world's own clock. */
export function matchHour(arena: string, rule: DayRule, t: number): number {
  const p = PLANS[arena];
  if (!p) return 0;
  return rule === "cycle" ? hourAt(p.start, t) : FIXED[rule];
}

/** How a day goes over an arena. */
export interface DayPlan {
  /** The hour of the designed look, and where a match starts. */
  start: number;
  /** The key light of the designed look (data/lights.json), and what it is: the moon; a sun at the horizon, up or not,
   * whose light the look has come from higher than it stands; or floodlights (the moon is then only seen). */
  key: V3;
  by: "moon" | "sun" | "lamps";
  /** `sun`: how far the path leans (degrees off the vertical); else it follows from the key and the hour. */
  tilt?: number;
  /** Which way round the path leans: +1 or -1. */
  lean?: 1 | -1;
}

export const PLANS: Record<string, DayPlan> = {
  stadium: { start: 3, key: [-0.5, 0.58, -0.64], by: "lamps" },
  melee: { start: 3, key: [-0.5, 0.55, 0.88], by: "moon" },
  tundra: { start: 3, key: [-0.82, 0.5, 0.28], by: "moon", lean: -1 },
  atomic: { start: 3, key: [-0.55, 0.5, 0.62], by: "moon" },
  downtown: { start: 18, key: [-0.85, 0.21, 0.42], by: "sun", tilt: 33 },
  plaza: { start: 5.3, key: [-0.9, 0.34, 0.28], by: "sun", tilt: 36 },
  roadkill: { start: 6.35, key: [0.8, 0.36, -0.5], by: "sun", tilt: 38 },
  hirise: { start: 3, key: [0.45, 0.5, 0.74], by: "moon" },
};

const rad = Math.PI / 180;
const norm = (v: V3): V3 => {
  const l = Math.hypot(...v) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};
/** Degrees along the path: the sun's 0 at six in the morning, 180 at six in the evening; the moon's twelve hours on. */
export const sunAt = (h: number): number => (h - 6) * 15;
export const moonAt = (h: number): number => wrap(h - 18, 24) * 15;

/** The circle the sun and the moon go round: rises at `e`, stands `tilt` off the vertical toward `s` at its highest. */
export interface Path {
  e: V3;
  s: V3;
  tilt: number;
}
const paths = new Map<string, Path>();
export function pathOf(arena: string): Path {
  let p = paths.get(arena);
  if (p) return p;
  const P = PLANS[arena];
  const d = norm(P.key);
  const lean = P.lean ?? 1;
  const at = (P.by === "sun" ? (P.start < 12 ? 0 : 180) : moonAt(P.start)) * rad;
  const tilt = P.tilt !== undefined ? P.tilt * rad : Math.acos(Math.min(1, d[1] / Math.sin(at)));
  // (the key's bearing, less how far the path has turned from its rising point by then)
  const turn = Math.atan2(Math.sin(at) * Math.sin(tilt) * lean, Math.cos(at));
  const b = Math.atan2(d[2], d[0]) - turn;
  p = { e: [Math.cos(b), 0, Math.sin(b)], s: [-Math.sin(b) * lean, 0, Math.cos(b) * lean], tilt };
  paths.set(arena, p);
  return p;
}
/** Toward a point `deg` along the path. */
export function onPath(p: Path, deg: number): V3 {
  const c = Math.cos(deg * rad),
    k = Math.sin(deg * rad);
  const h = k * Math.sin(p.tilt);
  return [c * p.e[0] + h * p.s[0], k * Math.cos(p.tilt), c * p.e[2] + h * p.s[2]];
}

/** Where along the path the light that bounces off the arena is baked (four maps, blended between): the designed key's
 * own place is one of them. */
export function bounceAt(arena: string): { deg: number; dir: V3 }[] {
  const P = PLANS[arena],
    path = pathOf(arena);
  const out = [14, 58, 122, 166].map((deg) => ({ deg, dir: onPath(path, deg) }));
  if (P.by === "lamps") return out;
  const own = P.by === "sun" ? (P.start < 12 ? 20 : 160) : moonAt(P.start);
  let k = 0;
  out.forEach((o, i) => {
    if (Math.abs(o.deg - own) < Math.abs(out[k].deg - own)) k = i;
  });
  out[k] = { deg: own, dir: norm(P.key) };
  return out;
}

/** The lamps that burn all day: under roofs and decks, in tunnels, what glows by itself. All the others come on at dusk. */
export interface LampLike {
  p?: V3;
  y?: number;
  r?: number;
  color: string;
  power: number;
  tag?: string;
  at?: unknown;
}
export function allDay(arena: string, l: LampLike): boolean {
  const is = (...c: string[]) => c.includes(l.color.toLowerCase());
  switch (arena) {
    case "stadium":
      return is("#ffb060");
    case "melee":
      // (the hall's own; the apron's floodlight in the door is out by day)
      return l.power < 1e7;
    case "tundra":
      return is("#ffb060", "#ffb868", "#bfeeff");
    case "atomic":
      return is("#40ffb0", "#50ff90", "#30f0c8", "#40ffc0", "#ffb060");
    case "downtown":
      return is("#a8dcff");
    case "plaza":
      return (is("#ffb060") && l.power < 6000) || (is("#c4dcff") && (l.p?.[1] ?? 9) < 10);
    case "roadkill":
      // (the bulkheads under the viaduct)
      return is("#ffb46e") && l.power === 9000;
    case "hirise":
      return !["pole", "flood", "city", "avi", "sign", "head", "tail"].includes(l.tag ?? "");
  }
  return true;
}
