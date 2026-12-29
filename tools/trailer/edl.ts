// The edit decision list. A film is a list of cuts on the score's beats (150 BPM: a beat is 24 frames), each a take from
// shots.ts, the moment it starts at (or the thing in it that must land on a beat, found in the take's log), how it comes in,
// and where it stops dead on a hit; and what the graphics do when. render.ts makes the picture of it, sound.py its sound
// (from plan()). To swap a shot: change its line, shoot it (shoot.ts <id>), render again.
import { ARENA_ACCENT, clamp, inOut, out3, PCOL, SIGNAL, type Gfx } from "./gfx.ts";
import { ROSTER, SHOTS } from "./shots.ts";
import carData from "../../data/cars.json" with { type: "json" };

/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;
export const FPS = 60;
export const BEAT = 24;

export interface Layer {
  key: string | null;
  /** Only what is right of this (0..1): the replay wipe. */
  from?: number;
  crop?: number[];
  box?: number[];
  zoom?: number;
  rot?: number;
  skew?: number;
  zblur?: number;
  split?: number;
  tear?: number;
  duo?: number;
  gain?: number;
  off?: number[];
  blur?: number[];
}
export interface Post {
  streak?: number;
  leak?: number;
  leakAt?: number;
  flash?: number;
  flashC?: number[];
  dark?: number;
  /** A bad line, 0..1. */
  line?: number;
  bars?: number;
  vig?: number;
  grain?: number;
  split?: number;
  roll?: number;
}
export interface Look {
  layers: Layer[];
  post: Post;
  draw: (g: Gfx) => void;
}
type By = "cut" | "whipL" | "whipR" | "whipU" | "whipD" | "punch" | "flash" | "leak" | "glitch" | "slab" | "zoom";
export interface Cut {
  /** Beats from the film's first frame. */
  at: number;
  take: string | null;
  /** Seconds into the take... */
  in?: number;
  /** ...or: the n-th event of a type in it happens this many beats after the cut. */
  on?: [string, number, number?];
  speed?: number;
  by?: By;
  /** A sponsor on the slab. */
  brand?: string;
  zoom?: [number, number];
  off?: [number, number];
  rot?: number;
  /** Picture stops: [beats after the cut, frames, in two inks]. */
  stop?: [number, number, boolean?][];
  gain?: number;
  /** Four quarters that slide in. */
  quads?: number[];
  /** No shaking from what goes off in it. */
  still?: boolean;
  /** Louder or quieter than its events say (sound.py). */
  vol?: number;
}
export type Logs = Record<string, { frames: number; car: string; events: Any[]; drive: Any[] }>;
export interface Film {
  name: string;
  W: number;
  H: number;
  frames: number;
  /** The take folder this film is cut from. */
  takes: string;
  look(f: number): Look;
  plan(): Any;
}

const carName = (id: string) => (carData as Any).cars.find((c: Any) => c.id === id).name.toUpperCase() as string;
const kindOf = (id: string) => (carData as Any).cars.find((c: Any) => c.id === id).kind as string;
const seatsOf = (take: string) => (/cars=([^&]*)/.exec(SHOTS[take].q)?.[1] ?? "").split(",");
const VENUE: Record<string, [number, string]> = {
  stadium: [1, "STADIUM"],
  melee: [2, "MELEE"],
  tundra: [3, "TUNDRA"],
  atomic: [4, "ATOMIC"],
  downtown: [5, "DOWNTOWN"],
  plaza: [6, "PLAZA"],
  roadkill: [7, "ROAD KILL"],
  dungeon: [8, "DUNGEON"],
  hirise: [9, "HIRISE"],
};
const clock = (h: number) =>
  `${String(Math.floor(h) % 24).padStart(2, "0")}:${String(Math.floor((h % 1) * 60)).padStart(2, "0")}`;

interface Made extends Cut {
  start: number;
  len: number;
  /** Take frame at each film frame. */
  map: number[];
  shakes: { n: number; k: number }[];
}

/** What a log doesn't say in so many words: `touch`, a car's wheels back on the ground. */
function read(logs: Logs): Logs {
  for (const l of Object.values(logs))
    if (!l.events.some((e) => e.type === "touch"))
      l.drive.forEach(
        (d, f) => f > 20 && !d[3] && l.drive[f - 1][3] && l.events.push({ type: "touch", f, d: 12, pan: 0 }),
      );
  return logs;
}

/** Lays the cuts out in frames, against what the logs say happens in the takes. */
function make(cuts: Cut[], frames: number, logs: Logs): Made[] {
  return cuts.map((c, i) => {
    const start = Math.round(c.at * BEAT);
    const len = (i + 1 < cuts.length ? Math.round(cuts[i + 1].at * BEAT) : frames) - start;
    const map: number[] = [];
    const shakes: { n: number; k: number }[] = [];
    if (c.take) {
      const log = logs[c.take];
      if (!log) throw new Error(`no take of ${c.take}: shoot it`);
      const v = c.speed ?? 1;
      let t = (c.in ?? 0) * FPS;
      if (c.on) {
        const [type, beats, nth = 0] = c.on;
        const e = log.events.filter((x) => x.type === type)[nth];
        if (!e) throw new Error(`${c.take}: no ${type} ${nth}`);
        t = e.f - beats * BEAT * v;
        if (t < 0)
          console.log(`${c.take}: its ${type} comes ${(-t / 60).toFixed(2)} s too early for beat ${c.at + beats}`);
        t = Math.max(0, t);
      }
      const stops = (c.stop ?? []).map(([b, n]) => [Math.round(b * BEAT), n]);
      for (let n = 0; n < len; n++) {
        map.push(Math.max(0, Math.min(log.frames - 1, Math.round(t))));
        if (!stops.some(([b, k]) => n >= b && n < b + k)) t += v;
      }
      if (map[len - 1] >= log.frames - 1 && t > log.frames + 3)
        console.log(`${c.take}: runs ${((t - log.frames) / 60).toFixed(2)} s past its end at beat ${c.at}`);
      if (!c.still)
        for (const e of log.events) {
          const n = map.findIndex((m) => m >= e.f);
          if (n < 0 || (n === 0 && e.f < map[0] - 4)) continue;
          if (e.type === "explode") shakes.push({ n, k: (e.kind === "car" ? 1 : 0.6) * clamp(1.3 - (e.d ?? 30) / 45) });
          if (e.type === "crash" && e.speed > 9) shakes.push({ n, k: 0.7 * clamp(1.2 - (e.d ?? 30) / 40) });
          if (e.type === "sonic") shakes.push({ n, k: 0.9 });
        }
    }
    return { ...c, start, len, map, shakes };
  });
}

function whipOf(by: By | undefined): [number, number] | null {
  return by === "whipL" ? [1, 0] : by === "whipR" ? [-1, 0] : by === "whipU" ? [0, 1] : by === "whipD" ? [0, -1] : null;
}
const TAIL = 5,
  HEAD = 8,
  SLAB = 9;

function picture(
  all: Made[],
  i: number,
  f: number,
  takes: string,
): { layers: Layer[]; post: Post; slab: { x: number; brand?: string } | null } {
  const c = all[i],
    next = all[i + 1],
    n = f - c.start;
  const post: Post = {};
  const still = (x: Made, m: number): Layer => {
    const key = x.take
      ? `${takes}/${x.take}/${String(x.map[Math.max(0, Math.min(x.len - 1, m))]).padStart(4, "0")}`
      : null;
    const [z0, z1] = x.zoom ?? [1.02, 1.07];
    const l: Layer = {
      key,
      zoom: z0 + (z1 - z0) * (m / x.len),
      off: [...(x.off ?? [0, 0])],
      blur: [0, 0],
      rot: x.rot ?? 0,
      gain: x.gain ?? 1,
    };
    for (const s of x.shakes) {
      const a = m - s.n;
      if (a < 0 || a > 34) continue;
      const k = s.k * Math.exp(-a / 8);
      l.off![0] += 0.024 * k * Math.sin(a * 2.1 + s.n);
      l.off![1] += 0.028 * k * Math.sin(a * 2.7 + 1 + s.n);
      l.rot! += 0.01 * k * Math.sin(a * 1.7);
      l.zoom! += 0.06 * k;
      l.split = Math.max(l.split ?? 0, 0.012 * k);
    }
    for (const [b, len, ink] of x.stop ?? []) {
      const a = m - Math.round(b * BEAT);
      if (a < 0 || a >= len) continue;
      l.zoom! += 0.05 + 0.004 * a;
      if (ink !== false && a < Math.min(5, len)) l.duo = 1;
      l.split = 0.006;
    }
    return l;
  };
  const me = still(c, n);
  // out: what the next one comes in by
  const left = c.len - n;
  const w = whipOf(next?.by);
  if (w && left <= TAIL) {
    const p = ((TAIL - left + 1) / TAIL) ** 2;
    me.off![0] += w[0] * p * 0.7;
    me.off![1] += w[1] * p * 0.6;
    me.blur = [w[0] * p * 0.55, w[1] * p * 0.5];
  }
  if (next?.by === "zoom" && left <= TAIL) {
    const p = ((TAIL - left + 1) / TAIL) ** 2;
    me.zoom! *= 1 + 0.7 * p;
    me.zblur = 0.35 * p;
  }
  if (next?.by === "leak" && left <= 12) {
    post.leak = 1 - left / 14;
    post.leakAt = 0.5 - left / 26;
  }
  if (next?.by === "glitch" && left <= 3) post.line = 0.5;
  // in
  const v = whipOf(c.by);
  if (v && n < HEAD) {
    const p = 1 - out3((n + 1) / HEAD);
    me.off![0] -= v[0] * p * 0.6;
    me.off![1] -= v[1] * p * 0.5;
    me.blur = [v[0] * p * 0.5, v[1] * p * 0.45];
  }
  if (c.by === "punch" && n < 12) {
    const p = 1 - out3(n / 12);
    me.zoom! += 0.16 * p;
    me.zblur = 0.12 * p;
    me.split = 0.008 * p;
  }
  if (c.by === "zoom" && n < 10) {
    const p = 1 - out3(n / 10);
    me.zoom! *= 1 + 0.45 * p;
    me.zblur = -0.25 * p;
  }
  if (c.by === "flash" && n < 10) post.flash = 1 - out3((n + 1) / 10);
  if (c.by === "leak" && n < 16) {
    post.leak = 1 - n / 16;
    post.leakAt = 0.5 + n / 30;
    me.gain! += 0.5 * (1 - out3(n / 10));
  }
  if (c.by === "glitch" && n < 7) {
    post.line = 0.85 - n * 0.12;
    me.tear = 0.5 - n * 0.07;
  }
  const layers = [me];
  // the replay wipe: the next picture behind a slab
  let slab: { x: number; brand?: string } | null = null;
  const wipe =
    next?.by === "slab" && left <= SLAB
      ? { k: SLAB - left, a: c, b: next, m: n }
      : c.by === "slab" && n < SLAB
        ? { k: SLAB + n, a: all[i - 1], b: c, m: 0 }
        : null;
  if (wipe) {
    const x = 1.25 - 1.5 * inOut(wipe.k / (2 * SLAB));
    const A = still(wipe.a, next === wipe.b ? wipe.m : wipe.a.len - 1),
      B = still(wipe.b, next === wipe.b ? 0 : n);
    layers.splice(0, 1, A, { ...B, from: x });
    slab = { x, brand: wipe.b.brand };
  }
  if (c.quads && c.take) {
    const g = 0.0035;
    layers.splice(
      0,
      layers.length,
      ...[0, 1, 2, 3].map((q) => {
        const p = 1 - out3((n - c.quads![q] * BEAT) / 10);
        const x = (q % 2) * 0.5,
          y = Math.floor(q / 2) * 0.5;
        const from = [
          [-1, 0],
          [0, -1],
          [0, 1],
          [1, 0],
        ][q];
        return {
          ...me,
          off: [0, 0],
          rot: 0,
          zoom: 1.0,
          crop: [x + 0.0015, y + 0.0015, 0.497, 0.497],
          box: [x + g + from[0] * p * 0.7, y + g * 1.7 + from[1] * p * 0.7, 0.5 - 2 * g, 0.5 - 3.4 * g],
          blur: [from[0] * p * 0.3, from[1] * p * 0.3],
        };
      }),
    );
  }
  // (the quarters slide in over the shot before, not over black)
  if (c.quads && i > 0 && n < 30) layers.unshift(still(all[i - 1], all[i - 1].len - 1));
  return { layers, post, slab };
}

/** Everything over the wipe's slab. */
function drawSlab(g: Gfx, s: { x: number; brand?: string }): void {
  const h = g.H,
    lean = h * Math.tan((11 * Math.PI) / 180);
  const x = s.x * g.W - lean / 2;
  g.slab(x - 26 * g.u, h, 26 * g.u, h, "#f2efe8");
  g.slab(x, h, 190 * g.u, h, SIGNAL);
  g.slab(x + 190 * g.u, h, 60 * g.u, h, "#0a0b0f");
  if (s.brand) g.pic(s.brand, x + lean / 2 + 5 * g.u, h / 2 - 85 * g.u, 220 * g.u, 172 * g.u);
}

/** Kills in the pictures, as the film has them. */
function feedOf(all: Made[], logs: Logs, from: number, to: number) {
  const rows: { f: number; a: string; b: string; ca: string }[] = [];
  for (const c of all) {
    if (!c.take || c.quads || c.start < from * BEAT || c.start >= to * BEAT) continue;
    const names = seatsOf(c.take).map(carName);
    for (const e of logs[c.take].events)
      if (e.type === "kill" && e.killer >= 0 && e.killer !== e.victim) {
        const n = c.map.findIndex((m) => m >= e.f);
        if (n > 0 || (n === 0 && c.map[0] - e.f < 3))
          rows.push({ f: c.start + n, a: names[e.killer], b: names[e.victim], ca: PCOL[e.killer] });
      }
  }
  return rows.sort((x, y) => x.f - y.f);
}

const TOWER = ROSTER.map(([c]) => carName(c.split(":")[0]));

/** The commentator (docs/handoff/trailer.md "The voice"): each clip by name, and where it goes. `at` and `to` are beats:
 * it starts at `at`, or ends at `to`; `cut`: he is cut off there. Clips: tools/trailer/voice/, or the owner's. */
export interface Say {
  clip: string;
  at?: number;
  to?: number;
  cut?: number;
  calm: boolean;
  /** The beat of the picture it belongs to, and what that is. */
  on: number;
  what: string;
}

/** Version 2, with a voice: one night's title fight, the champion (88) and the crank's Pip. */
export function trailer(logs: Logs, W = 1920, H = 1080): Film {
  const T = {
    lock: 6.5,
    title: 30,
    venues: 38,
    racing: 62,
    crash: 78,
    drivers: 86,
    wall: 104,
    jump: 110,
    bomb: 129,
    act3: 141,
    mine: 159,
    ram: 166,
    duel: 178,
    hit: 194,
    end: 202.5,
    back: 214,
  };
  const V = T.venues,
    A = T.act3,
    Q = T.lock;
  let beat = 0;
  const roll: Cut[] = ROSTER.map(([car, beats], i) => {
    const c: Cut = {
      at: T.drivers + beat,
      take: `r_${car.split(":")[0]}`,
      in: 0.2,
      by: i ? "cut" : "punch",
      zoom: [1.0, 1.0],
    };
    beat += beats;
    return c;
  });
  const cuts: Cut[] = [
    { at: 0, take: "x_splash", in: 0, zoom: [1, 1], still: true },
    // the line comes up
    { at: Q, take: null },
    { at: Q + 2, take: "c_downtown", in: 0.35, by: "glitch", zoom: [1.06, 1.0], still: true },
    { at: 13, take: "c_tundra", in: 0.4, by: "glitch", zoom: [1.0, 1.04] },
    // "Saturday night, and the title is on the line."
    { at: 17, take: "c_stadium", in: 0.15, by: "leak", zoom: [1.0, 1.06] },
    { at: 22.5, take: "c_lamp1", in: 0.2, by: "whipL" },
    { at: 25, take: "c_lamp2", in: 0.3, by: "whipL" },
    { at: 27.5, take: "c_wheel", in: 0.32, by: "cut" },
    { at: 29.5, take: null },
    { at: T.title, take: "t_charge", in: 0.1, by: "flash", zoom: [1.0, 1.04], gain: 0.86 },
    { at: V, take: "s_hirise", in: 1.35, by: "whipR" },
    { at: V + 4, take: "s_roadkill", in: 1.35, by: "whipL" },
    { at: V + 8, take: "s_atomic", in: 0.5, by: "slab", brand: "hypergrip" },
    { at: V + 12, take: "s_plaza", gain: 1.12, in: 1.1, by: "whipL" },
    { at: V + 16, take: "s_melee", in: 1.4, by: "zoom" },
    { at: V + 20, take: "s_dungeon", in: 1.5, by: "slab", brand: "novacola" },
    // "Good clean racing, this." "MOSTLY!"
    { at: T.racing, take: "d_side", in: 0.1, by: "whipR", zoom: [1.0, 1.04] },
    { at: T.racing + 6, take: "d_front", in: 0.2, by: "cut", zoom: [1.0, 1.03], gain: 0.85 },
    { at: T.racing + 9.6, take: "d_over", in: 0.3, by: "cut", zoom: [1.0, 1.04] },
    { at: T.crash - 1.2, take: "k_side", on: ["kill", 1.2], by: "cut" },
    { at: T.crash + 3.5, take: "k_front", in: 1.35, by: "punch" },
    ...roll,
    { at: T.wall, take: null },
    // "That's not enough speed." "THAT'S ENOUGH SPEED!"
    { at: T.jump, take: "j_run", in: 0.0, by: "flash", zoom: [1.0, 1.04], vol: 1.3 },
    { at: T.jump + 5, take: "j_wide", in: 0.25, by: "cut", zoom: [1.0, 1.08] },
    { at: T.jump + 10, take: "j_land", on: ["touch", 3], by: "cut", zoom: [1.0, 1.05] },
    // "Loads of time. Loads of"
    { at: T.bomb, take: "b_bomb", on: ["explode", 12], by: "cut", zoom: [1.0, 1.1], stop: [[12, 4]], gain: 0.7 },
    // highlights
    { at: A + 0.5, take: "w_gatling2", in: 0.3, by: "punch" },
    { at: A + 2.5, take: "w_rocket", on: ["kill", 4], by: "whipU", stop: [[4, 5]] },
    { at: A + 6.5, take: "m_gun", on: ["kill", 0.35], by: "cut", zoom: [1, 1], still: true },
    { at: A + 8, take: "w_sonic", on: ["sonic", 0.5], by: "zoom" },
    { at: A + 10.5, take: "w_missile", on: ["kill", 0.8], by: "whipL", stop: [[0.8, 4]], gain: 0.85 },
    // "WATCH OUT FOR" "Mines."
    { at: A + 12.5, take: "n_drop", in: 0.3, by: "whipR", zoom: [1.0, 1.05] },
    { at: T.mine - 3.9, take: "n_bear", on: ["kill", 3.9], by: "cut", zoom: [1.0, 1.12] },
    { at: T.mine, take: "n_blast", on: ["kill", 0], by: "cut", zoom: [1.0, 1.0] },
    { at: T.ram - 1, take: "w_ram", on: ["kill", 1], by: "whipR", stop: [[1, 6]] },
    { at: T.ram + 1.5, take: "m_lava", in: 0.9, by: "leak" },
    { at: T.ram + 3, take: "m_split2", in: 1.15, by: "cut", quads: [0, 0.25, 0.5, 0.75], still: true, zoom: [1, 1] },
    { at: T.ram + 7, take: "w_grenade", on: ["explode", 0.5], by: "zoom" },
    { at: T.ram + 8.5, take: "m_ring", in: 0.8, by: "glitch" },
    { at: T.ram + 10, take: "w_respawn", in: 1.5, by: "whipU", speed: 2.2 },
    // "This is for the title." "THAT'S THE TITLE!"
    { at: T.duel, take: "u_wide", in: 0.6, by: "flash", zoom: [1.0, 1.06], still: true },
    { at: T.duel + 2.5, take: "u_champ", in: 0.0, by: "cut" },
    { at: T.duel + 6.25, take: "u_pip", in: 0.0, by: "cut" },
    { at: T.duel + 10, take: "u_champ", in: 0.9, by: "cut", zoom: [1.25, 1.32] },
    { at: T.duel + 11.5, take: "u_pip", in: 0.9, by: "cut", zoom: [1.25, 1.32] },
    { at: T.duel + 13, take: "u_champ", in: 1.3, by: "cut", zoom: [1.6, 1.7], off: [0, 0.08] },
    { at: T.duel + 13.75, take: "u_pip", in: 1.3, by: "cut", zoom: [1.6, 1.7], off: [0, 0.05] },
    { at: T.hit - 1.5, take: "u_hit", on: ["kill", 1.5], by: "cut", zoom: [1.0, 1.0], stop: [[1.5, 6]], gain: 0.8 },
    // "Full Send Future. Same again Saturday."
    { at: T.end, take: "s_hirise2", in: 0, speed: 0.6, zoom: [1.25, 1.4], gain: 0.2 },
    { at: T.back, take: "z_van", on: ["kill", 4.6], by: "glitch", zoom: [1, 1], gain: 1.25 },
    { at: T.back + 6.2, take: null },
  ];
  const frames = Math.round((T.back + 8.4) * BEAT);
  return film(
    "trailer",
    W,
    H,
    frames,
    "takes",
    cuts,
    logs,
    (f, all) => {
      const b = f / BEAT;
      const post: Post = {};
      const feed = feedOf(all, logs, A, T.end);
      const q = b - Q;
      if (b < Q) Object.assign(post, { streak: 0, vig: 0, grain: 0 });
      // ── the line
      else if (q < 2) {
        post.line = q < 0.5 ? 1 : q < 1 ? 0.75 : q < 1.3 ? 0.3 : 0.12 + (f % 17 < 3 ? 0.6 : 0);
        post.bars = q > 0.5 && q < 1.05 ? 1 : 0;
        post.roll = q < 1.05 ? -((f * 0.031) % 1) * (q < 0.5 ? 1 : 0.35) : 0;
      }
      if (q >= 2 && b < 17) post.line = Math.max(0.05, f % 131 < 4 ? 0.45 : 0);
      if (b >= Q && b < T.title) post.grain = 0.06;
      if (b >= T.bomb && b < A) post.streak = 0.3;
      if (b >= T.end && b < T.end + 0.5) post.flash = 0.9 * (1 - out3((f - T.end * BEAT + 1) / 8));
      if (b >= T.back - 0.35 && b < T.back) post.line = 1;
      if (b >= T.back && b < T.back + 6.2) post.line = Math.max(0.06, f % 97 < 3 ? 0.4 : 0);
      if (b >= T.back + 6.2) post.line = b < T.back + 6.5 ? 0.9 : b > T.back + 8.1 ? 1 : 0.1;
      if (f >= frames - 5) post.dark = 1;
      const draw = (g: Gfx) => {
        const tc =
          clock(20.49 + f / 216000) +
          `:${String(Math.floor(f / 60) % 60).padStart(2, "0")}:${String(f % 60).padStart(2, "0")}`;
        if (q >= 1.1 && q < 2) g.ident(q > 1.24 && q < 1.31 ? 0.2 : 1, 1 + 0.05 * (q - 1.1));
        if (q >= 2 && b < 29.5) {
          g.foot(1);
          g.bug(false, f, tc, out3((q - 2) * 2));
          g.onAir((T.title * BEAT - f) / FPS, out3((q - 2) * 2));
          const [at, from] =
            b < 13 ? ["downtown", Q + 2] : b < 17 ? ["tundra", 13] : b < 22.5 ? ["stadium", 17] : ["", 0];
          if (at) {
            const s = SHOTS[`c_${at}`].hour!;
            const i = all.findIndex((c) => c.take === `c_${at}`);
            const t = all[i].map[Math.min(all[i].len - 1, f - all[i].start)] / 60;
            g.camera(
              String(VENUE[at][0]).padStart(2, "0"),
              VENUE[at][1],
              clock(typeof s === "number" ? s : s(t)),
              clamp((b - (from as number)) * 4),
            );
          }
        }
        if (b >= T.title && b < V)
          g.logo(f - T.title * BEAT - 10, 34, g.up ? 0.92 : 0.66, 0.4, 1 - clamp((b - V + 0.4) / 0.3));
        if (b >= T.title && b < T.bomb) g.bug(true, f, tc, clamp((b - T.title) * 2));
        if (b >= V && b < T.racing) {
          const k = Math.floor((b - V) / 4),
            at = ["hirise", "roadkill", "atomic", "plaza", "melee", "dungeon"][k];
          g.slate(VENUE[at][0], VENUE[at][1], ARENA_ACCENT[at], f - (V + k * 4) * BEAT - 3, 4 * BEAT - 3);
        }
        if (b >= V && b < T.crash)
          g.ticker(f, out3((b - V) * 1.5) * (1 - out3((b - T.crash + 0.5) * 2)), b < T.racing ? "VENUES" : "LAP ONE");
        if (b >= T.drivers && b < T.wall) {
          g.ticker(f, out3((b - T.drivers) * 1.5) * (1 - out3((b - T.wall + 0.5) * 2)), "DRIVERS");
          let k = 0,
            s = T.drivers;
          while (k < ROSTER.length - 1 && b >= s + ROSTER[k][1]) s += ROSTER[k++][1];
          const id = ROSTER[k][0].split(":")[0];
          g.foot(0.8, 420);
          g.tower(TOWER, k, f - T.drivers * BEAT, 1);
          g.driver(carName(id), kindOf(id), k + 1, f - Math.round(s * BEAT));
        }
        if (b >= T.wall && b < T.jump) g.wall(WALL, f - T.wall * BEAT, (T.jump - T.wall) * BEAT);
        if (b >= T.bomb && b < A) {
          const left = (A - b) * 0.4;
          g.foot(0.7, 360);
          g.fuse(left / 4.8, left, left < 1.5, 1.7);
        }
        const split = b >= T.ram + 3 && b < T.ram + 7;
        const gun = b >= A + 6.5 && b < A + 8;
        if (b >= A + 0.5 && b < T.end && !split && !gun) {
          g.bug(true, f, tc);
          if (b < T.mine - 5 || b >= T.ram - 1)
            g.feed(feed.filter((r) => r.f <= f && f - r.f < 150).map((r) => ({ ...r, n: f - r.f })));
        }
        if (b >= T.end && b < T.back) g.end(f - T.end * BEAT);
        if (b >= T.back && b < T.back + 6.2) g.bug(true, f, tc);
        if (b >= T.back + 6.2) g.sorry(f);
      };
      return { post, draw };
    },
    {
      // the score, laid by its own four-bar phrases (12.8 s: the drop; 25.6 the lift; 44.8 the last drop; 57.6 the last hit)
      music: [
        { from: 3.4, at: Q * 0.4, len: 9.4 },
        { from: 12.8, at: T.title * 0.4, len: 6.4 },
        { from: 12.8, at: (T.title + 16) * 0.4, len: 6.4 },
        { from: 19.2, at: T.racing * 0.4, len: 6.4, gain: 0.8 },
        { from: 25.6, at: T.crash * 0.4, len: 12.8 },
        { from: 57.6, at: T.jump * 0.4, len: 2.4, out: 0.6 },
        { from: 43.2, at: (A - 4) * 0.4, len: 1.6, gain: 0.16 },
        { from: 44.8, at: A * 0.4, len: (T.mine - A) * 0.4 },
        { from: 44.8, at: T.ram * 0.4, len: (T.duel - T.ram) * 0.4 },
        { from: 52.8, at: (T.hit - 12) * 0.4, len: 3.2, gain: 0.62, lp: 420 },
        { from: 56.0, at: (T.hit - 4) * 0.4, len: 4, gain: 1 },
      ],
      marks: T,
      say: (when) => [
        { clip: "t01", at: 17.6, calm: false, on: 17, what: "the grid under the floodlights, then the 88 and the Pip" },
        {
          clip: "t06.before",
          at: 70.6,
          calm: true,
          on: 72,
          what: "four cars two by two, nose to tail, past the station",
        },
        {
          clip: "t06.after",
          at: when("k_side", "kill", 3) + 0.15,
          calm: false,
          on: when("k_side", "kill", 3),
          what: "the last of the four goes over",
        },
        {
          clip: "t03.before",
          at: T.jump + 0.5,
          calm: true,
          on: T.jump,
          what: "the Pip's run at the ramp, the far roof beyond it",
        },
        {
          clip: "t03.after",
          at: when("j_land", "touch") + 0.1,
          calm: false,
          on: when("j_land", "touch"),
          what: "its wheels touch the far roof",
        },
        {
          clip: "t04",
          at: A - 5.75,
          cut: A,
          calm: true,
          on: A,
          what: "the bomb on the 88 goes off and cuts him short",
        },
        {
          clip: "t05.before",
          to: T.mine + 0.3,
          cut: T.mine + 0.08,
          calm: false,
          on: T.mine,
          what: "the car reaches the mine: the blast finishes the sentence",
        },
        { clip: "t05.after", at: T.mine + 2.4, calm: true, on: T.mine, what: "the wreck turning over in the sky" },
        { clip: "t08.before", at: T.duel + 2.7, calm: true, on: T.duel, what: "the 88 and the Pip nose to nose" },
        { clip: "t08.after", at: T.hit + 1.4, calm: false, on: T.hit, what: "the Pip comes out through the fire" },
        { clip: "t07", at: T.end + 2.6, calm: true, on: T.end, what: "the end card" },
      ],
    },
  );
}

export const WALL = [
  "vortex",
  "brawler",
  "pip",
  "interceptor",
  "hauler",
  "stomper",
  "glider",
  "sandstorm",
  "freighter",
  "inferno",
  "monarch",
  "apex",
  "cabbie",
]
  .flatMap((c, i) => [1, 2, 3, 4].map((n) => ({ k: `${c}-${n}`, o: ((i * 7 + n * 17) % 53) + n * 0.1 })))
  .sort((a, b) => a.o - b.o)
  .map((x) => x.k);

function film(
  name: string,
  W: number,
  H: number,
  frames: number,
  takes: string,
  cuts: Cut[],
  logs: Logs,
  over: (f: number, all: Made[]) => { post: Post; draw: (g: Gfx) => void },
  sound: {
    /** Seconds; `out`: fades over its last so many, `lp`: heard through a wall, only what is under so many Hz. */
    music: { from: number; at: number; len: number; gain?: number; out?: number; lp?: number }[];
    marks: Record<string, number>;
    say: (when: (take: string, type: string, nth?: number) => number) => Say[];
  },
): Film {
  const all = make(cuts, frames, read(logs));
  return {
    name,
    W,
    H,
    frames,
    takes,
    look(f) {
      let i = 0;
      while (i + 1 < all.length && f >= all[i + 1].start) i++;
      const p = picture(all, i, f, takes);
      const o = over(f, all);
      return {
        layers: p.layers,
        post: {
          ...o.post,
          ...p.post,
          line: Math.max(o.post.line ?? 0, p.post.line ?? 0),
          flash: Math.max(o.post.flash ?? 0, p.post.flash ?? 0),
        },
        draw: (g) => {
          o.draw(g);
          if (p.slab) drawSlab(g, p.slab);
        },
      };
    },
    plan() {
      const when = (take: string, type: string, nth = 0): number => {
        const c = all.find((x) => x.take === take)!;
        const e = logs[take].events.filter((x) => x.type === type)[nth];
        const n = e ? c.map.findIndex((m) => m >= e.f) : -1;
        if (n < 0) throw new Error(`${take}: no ${type} ${nth} in the cut`);
        return (c.start + n) / BEAT;
      };
      const cuts = all.map(({ shakes: _, ...c }) => c);
      return { name, frames, fps: FPS, beat: BEAT, takes, ...sound, say: sound.say(when), cuts };
    },
  };
}

export const FILMS: Record<string, (logs: Logs) => Film> = { trailer: (l) => trailer(l) };
