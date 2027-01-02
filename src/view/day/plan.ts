// Day and night, the part that is only numbers (docs/handoff/daynight.md): the clock, the path of the sun and the moon
// over each arena, which lamps are out by day. No three.js, no DOM: the bake (tools/bake.ts), the game and the tests read
// the same file. An arena's own designed look is one point of its day: its own hour. On CYCLE a match starts
// at any hour, by the seed every machine has.

export type V3 = [number, number, number];
/** The match rule (data/rules.json `daytime`). */
export type DayRule = "cycle" | "dawn" | "day" | "dusk" | "night";

/** Seconds a whole day takes. */
export const DAY_SECS = 420;
/** The clock: [hour, seconds into the day]. Dawn and dusk go by slowly, the night faster than the day. */
const CLOCK: [number, number][] = [
  [0, 0],
  [5, 73.5],
  [7.25, 129.5],
  [16.75, 280],
  [19.5, 343],
  [24, 420],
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
/** The hour a CYCLE match starts at: any moment of the day's seconds, by the match's seed, the one number every machine
 * already has. (The battle's own dice are not touched.) */
export function startHour(seed: number): number {
  let x = (seed ^ 0x5bd1e995) >>> 0;
  x = Math.imul(x ^ (x >>> 16), 0x85ebca6b);
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35);
  return hourAt(0, (((x ^ (x >>> 16)) >>> 0) / 2 ** 32) * DAY_SECS);
}
/** What time it is in a match: every machine and every view works it out from the world's own seed and clock. */
export function matchHour(arena: string, rule: DayRule, seed: number, t: number): number {
  if (!PLANS[arena]) return 0;
  return rule === "cycle" ? hourAt(startHour(seed), t) : FIXED[rule];
}
/** An hour in a word, and as a clock says it. */
export const partOf = (h: number): "Dawn" | "Day" | "Dusk" | "Night" =>
  h < 5 || h >= 19.5 ? "Night" : h < 7.25 ? "Dawn" : h < 16.75 ? "Day" : "Dusk";
export const clockOf = (h: number): string => {
  const m = Math.floor(h * 60 + 1e-6) % 1440;
  return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}`;
};

/** How a day goes over an arena. */
export interface DayPlan {
  /** The hour of the designed look: it lays the path and the bake; matches start at any hour. */
  own: number;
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
  stadium: { own: 3, key: [-0.5, 0.58, -0.64], by: "lamps" },
  melee: { own: 3, key: [-0.5, 0.55, 0.88], by: "moon" },
  tundra: { own: 3, key: [-0.82, 0.5, 0.28], by: "moon", lean: -1 },
  atomic: { own: 3, key: [-0.55, 0.5, 0.62], by: "moon" },
  downtown: { own: 18, key: [-0.85, 0.21, 0.42], by: "sun", tilt: 33 },
  plaza: { own: 5.3, key: [-0.9, 0.34, 0.28], by: "sun", tilt: 36 },
  roadkill: { own: 6.35, key: [0.8, 0.36, -0.5], by: "sun", tilt: 38 },
  hirise: { own: 3, key: [0.45, 0.5, 0.74], by: "moon" },
  // (the plan's west is +x: the evening comes in by the west windows, the morning by the east ones)
  station: { own: 17.6, key: [0.93, 0.205, 0.28], by: "sun", tilt: 34 },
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
  const at = (P.by === "sun" ? (P.own < 12 ? 0 : 180) : moonAt(P.own)) * rad;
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
  const own = P.by === "sun" ? (P.own < 12 ? 20 : 160) : moonAt(P.own);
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
      // (the hall's lamps and the fires: under that roof it is never day)
      return l.tag === "hall" || l.tag === "fire";
    case "atomic":
      // (the glow in the vapour over the shaft and along its rim is the night's: by day it dyed the vessel and the
      // bridges green; what is left is the light deep in the shaft)
      return is("#5cffb4", "#50ff90", "#ffb060");
    case "downtown":
      return is("#a8dcff");
    case "plaza":
      return (is("#ffb060") && l.power < 6000) || (is("#c4dcff") && (l.p?.[1] ?? 9) < 10);
    case "roadkill":
      // (the bulkheads under the viaduct)
      return is("#ffb46e") && l.power === 9000;
    case "hirise":
      return !["pole", "flood", "city", "avi", "sign", "head", "tail"].includes(l.tag ?? "");
    case "station":
      // (all but the hall's own: down there it is never day)
      return l.tag !== "hall";
  }
  return true;
}
