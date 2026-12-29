// THE TRAILER WITHOUT A VOICE (render.ts --cut=v1; runs/trailer/v1): its own copy, so that version 2, one folder up, can go its own way.
// The edit decision list. A film is a list of cuts on the score's beats (150 BPM: a beat is 24 frames), each a take from
// shots.ts, the moment it starts at (or the thing in it that must land on a beat, found in the take's log), how it comes in,
// and where it stops dead on a hit; and what the graphics do when. render.ts makes the picture of it, sound.py its sound
// (from plan()). To swap a shot: change its line, shoot it (shoot.ts <id>), render again.
import { ARENA_ACCENT, clamp, inOut, out3, PCOL, SIGNAL, type Gfx } from "./gfx.ts";
import { ROSTER, SHOTS } from "./shots.ts";
import carData from "../../../data/cars.json" with { type: "json" };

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

export function trailer(logs: Logs, W = 1920, H = 1080): Film {
  const T = {
    title: 24,
    venues: 32,
    drivers: 56,
    wall: 74,
    parade: 78,
    hang: 88,
    bomb: 96,
    act3: 104,
    end: 136,
    back: 147,
  };
  const V = T.venues,
    D = T.drivers,
    A = T.act3;
  let beat = 0;
  const roll: Cut[] = ROSTER.map(([car, beats], i) => {
    const c: Cut = { at: D + beat, take: `r_${car.split(":")[0]}`, in: 0.2, by: i ? "cut" : "punch", zoom: [1.0, 1.0] };
    beat += beats;
    return c;
  });
  const cuts: Cut[] = [
    // cold open: the line comes up
    { at: 0, take: null },
    { at: 3, take: "c_downtown", in: 0.35, by: "glitch", zoom: [1.06, 1.0], still: true },
    { at: 8, take: "c_tundra", in: 0.4, by: "glitch", zoom: [1.0, 1.04] },
    { at: 13, take: "c_stadium", in: 0.15, by: "leak", zoom: [1.0, 1.05] },
    { at: 17, take: "c_lamp1", in: 0.2, by: "whipL" },
    { at: 19, take: "c_lamp3", in: 0.2, by: "whipL" },
    { at: 21, take: "c_lamp2", in: 0.3, by: "whipL" },
    { at: 22.5, take: "c_wheel", in: 0.32, by: "cut" },
    { at: 23.5, take: null },
    // air
    { at: T.title, take: "t_charge", in: 0.1, by: "flash", zoom: [1.0, 1.04], gain: 0.86 },
    { at: V, take: "s_hirise", in: 1.35, by: "whipR" },
    { at: V + 4, take: "s_roadkill", in: 1.35, by: "whipL" },
    { at: V + 8, take: "s_atomic", in: 0.5, by: "slab", brand: "hypergrip" },
    { at: V + 12, take: "s_plaza", gain: 1.12, in: 1.1, by: "whipL" },
    { at: V + 16, take: "s_melee", in: 1.4, by: "zoom" },
    { at: V + 20, take: "s_dungeon", in: 1.5, by: "slab", brand: "novacola" },
    ...roll,
    { at: T.wall, take: null },
    { at: T.parade, take: "g_parade1", in: 0.12, by: "whipR", zoom: [1, 1.03], gain: 0.84 },
    { at: T.parade + 5, take: "g_parade2", in: 0.1, by: "cut", zoom: [1.03, 1.06], gain: 0.84 },
    // the hang
    { at: T.hang, take: "m_hoop", in: 2.2, by: "flash", zoom: [1.0, 1.06] },
    { at: T.bomb, take: "m_bomb", on: ["explode", 8], by: "cut", zoom: [1.0, 1.12], stop: [[8, 4]], gain: 0.8 },
    // highlights
    { at: A + 0.5, take: "w_gatling2", in: 0.3, by: "punch" },
    { at: A + 2.5, take: "w_rocket", on: ["kill", 4], by: "whipU", stop: [[4, 5]] },
    { at: A + 6.5, take: "m_gun", on: ["kill", 0.35], by: "cut", zoom: [1, 1], still: true },
    { at: A + 8, take: "w_missile", on: ["kill", 1], by: "whipL", stop: [[1, 5]], gain: 0.85 },
    { at: A + 10.5, take: "w_sonic", on: ["sonic", 0.5], by: "zoom" },
    { at: A + 13, take: "w_mine", on: ["kill", 1.5], by: "slab", brand: "bumperguard", stop: [[1.5, 5]] },
    { at: A + 16, take: "w_ram", on: ["kill", 1], by: "whipR", stop: [[1, 6]] },
    { at: A + 18.5, take: "m_lava", in: 0.9, by: "leak" },
    { at: A + 20, take: "m_split2", in: 1.15, by: "cut", quads: [0, 0.25, 0.5, 0.75], still: true, zoom: [1, 1] },
    { at: A + 24, take: "w_grenade", on: ["explode", 0.5], by: "zoom" },
    { at: A + 25.5, take: "w_respawn", in: 1.5, by: "whipU", speed: 2.2 },
    { at: A + 27, take: "m_ring", in: 0.8, by: "glitch" },
    // the last bar's stops
    { at: A + 28, take: "w_wreck", on: ["kill", 0.1], by: "cut", stop: [[0.1, 6]] },
    { at: A + 29.5, take: "w_plasma", on: ["kill", 0.1], by: "cut", stop: [[0.1, 6]] },
    { at: A + 30.5, take: "w_bumper", on: ["kill", 0.1], by: "cut", stop: [[0.1, 6]] },
    { at: A + 31.5, take: "s_downtown", in: 2.0, by: "cut", stop: [[0, 12]] },
    { at: T.end, take: "s_hirise2", in: 0, speed: 0.6, zoom: [1.25, 1.4], gain: 0.2 },
    // and back when it should not be
    { at: T.back, take: "z_van", on: ["kill", 4.6], by: "glitch", zoom: [1, 1], gain: 1.25 },
    { at: T.back + 6.2, take: null },
  ];
  const frames = Math.round((T.back + 9) * BEAT);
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
      // ── the line
      if (b < 3) {
        post.line = b < 0.9 ? 1 : b < 1.6 ? 0.75 : b < 2.1 ? 0.3 : 0.12 + (f % 17 < 3 ? 0.6 : 0);
        post.bars = b > 0.9 && b < 1.7 ? 1 : 0;
        post.roll = b < 1.7 ? -((f * 0.031) % 1) * (b < 0.9 ? 1 : 0.35) : 0;
      }
      if (b >= 3 && b < 13) post.line = Math.max(0.05, f % 131 < 4 ? 0.45 : 0);
      if (b < T.title) post.grain = 0.06;
      if (b >= T.bomb && b < T.act3) post.streak = 0.3;
      if (b >= T.end && b < T.end + 0.5) post.flash = 0.9 * (1 - out3((f - T.end * BEAT + 1) / 8));
      if (b >= T.back - 0.35 && b < T.back) post.line = 1;
      if (b >= T.back && b < T.back + 6.2) post.line = Math.max(0.06, f % 97 < 3 ? 0.4 : 0);
      if (b >= T.back + 6.2) post.line = b < T.back + 6.5 ? 0.9 : b > T.back + 8.7 ? 1 : 0.1;
      if (f >= frames - 5) post.dark = 1;
      const draw = (g: Gfx) => {
        const tc =
          clock(20.49 + f / 216000) +
          `:${String(Math.floor(f / 60) % 60).padStart(2, "0")}:${String(f % 60).padStart(2, "0")}`;
        if (b >= 1.7 && b < 3) g.ident(b < 1.85 || (b > 1.95 && b < 2.6) || b > 2.7 ? 1 : 0.2, 1 + 0.05 * (b - 1.7));
        if (b >= 3 && b < 23.5) {
          g.foot(1);
          g.bug(false, f, tc, out3((b - 3) * 2));
          g.onAir((T.title * BEAT - f) / FPS, out3((b - 3) * 2));
          const at = b < 8 ? "downtown" : b < 13 ? "tundra" : b < 17 ? "stadium" : null;
          if (at) {
            const s = SHOTS[`c_${at}`].hour!;
            const i = all.findIndex((c) => c.take === `c_${at}`);
            const t = all[i].map[Math.min(all[i].len - 1, f - all[i].start)] / 60;
            const from = b < 8 ? 3 : b < 13 ? 8 : 13;
            g.camera(
              String(VENUE[at][0]).padStart(2, "0"),
              VENUE[at][1],
              clock(typeof s === "number" ? s : s(t)),
              clamp((b - from) * 4),
            );
          }
        }
        if (b >= T.title && b < T.venues)
          g.logo(f - T.title * BEAT - 10, 34, g.up ? 0.92 : 0.66, 0.4, 1 - clamp((b - T.venues + 0.4) / 0.3));
        if (b >= T.title && b < T.hang)
          g.bug(true, f, tc, clamp((b - T.title) * 2) * (1 - clamp((b - T.hang + 0.3) / 0.3)));
        if (b >= T.venues && b < T.drivers) {
          const k = Math.floor((b - T.venues) / 4),
            at = ["hirise", "roadkill", "atomic", "plaza", "melee", "dungeon"][k];
          g.slate(VENUE[at][0], VENUE[at][1], ARENA_ACCENT[at], f - (T.venues + k * 4) * BEAT - 3, 4 * BEAT - 3);
        }
        if (b >= T.venues && b < T.wall)
          g.ticker(
            f,
            out3((b - T.venues) * 1.5) * (1 - out3((b - T.wall + 0.5) * 2)),
            b < T.drivers ? "VENUES" : "DRIVERS",
          );
        if (b >= T.drivers && b < T.wall) {
          let k = 0,
            s = T.drivers;
          while (k < ROSTER.length - 1 && b >= s + ROSTER[k][1]) s += ROSTER[k++][1];
          const id = ROSTER[k][0].split(":")[0];
          g.foot(0.8, 420);
          g.tower(TOWER, k, f - T.drivers * BEAT, 1);
          g.driver(carName(id), kindOf(id), k + 1, f - Math.round(s * BEAT));
        }
        if (b >= T.wall && b < T.parade) g.wall(WALL, f - T.wall * BEAT, (T.parade - T.wall) * BEAT);
        if (b >= T.hang + 0.5 && b < T.bomb)
          g.replay("zapra", f - (T.hang + 0.5) * BEAT, 1 - clamp((b - T.bomb + 0.3) / 0.3));
        if (b >= T.bomb && b < T.act3) {
          const left = (T.act3 - b) * 0.4;
          g.fuse(left / 3.2, left, left < 1);
        }
        if (b >= T.act3 && b < T.end) {
          if (b >= T.act3 + 0.5 && (b < T.act3 + 6.5 || b >= T.act3 + 8))
            if (b < T.act3 + 20 || b >= T.act3 + 24) {
              g.bug(true, f, tc);
              g.feed(feed.filter((r) => r.f <= f && f - r.f < 150).map((r) => ({ ...r, n: f - r.f })));
            }
        }
        if (b >= T.end && b < T.back) g.end(f - T.end * BEAT);
        if (b >= T.back && b < T.back + 6.2) g.bug(true, f, tc);
        if (b >= T.back + 6.2) g.sorry(f);
      };
      return { post, draw };
    },
    { music: [{ from: 3.2, at: 0, len: 56.8 }], marks: T },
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

/** Under twenty seconds, for a feed; upright too. */
export function short(logs: Logs, W = 1920, H = 1080): Film {
  const T = { hit: 4, act: 12, end: 36, back: 43 };
  const cuts: Cut[] = [
    { at: 0, take: "c_lamp1", in: 0.2, by: "glitch" },
    { at: 1, take: "c_lamp3", in: 0.2, by: "whipL" },
    { at: 2, take: "c_lamp2", in: 0.3, by: "whipL" },
    { at: 3, take: "c_wheel", in: 0.32, by: "cut" },
    { at: 4, take: "t_charge", in: 0.35, by: "flash", zoom: [1, 1.04], gain: 0.86 },
    { at: 9, take: "s_hirise", in: 1.4, by: "whipR" },
    { at: 10.5, take: "s_atomic", in: 0.6, by: "whipL" },
    { at: 12, take: "w_gatling2", in: 0.3, by: "flash" },
    { at: 13, take: "w_rocket", on: ["kill", H > W ? 2 : 1.5], by: "whipU", stop: [[H > W ? 2 : 1.5, 6]] },
    ...(H > W ? [{ at: 14.5 + 0.75, take: "m_hoop", in: 4.35, by: "zoom" } as Cut] : []),
    { at: 16, take: "r_vortex", in: 0.2, by: "punch" },
    { at: 17, take: "r_stomper", in: 0.2 },
    { at: 18, take: "r_freighter", in: 0.2 },
    { at: 18.5, take: "r_sandstorm", in: 0.2 },
    { at: 19, take: "r_inferno", in: 0.2 },
    { at: 19.5, take: "r_cabbie", in: 0.2 },
    { at: 20, take: "w_mine", on: ["kill", 1], by: "zoom", stop: [[1, 5]] },
    { at: 22.5, take: "w_sonic", on: ["sonic", 0.4], by: "whipR" },
    ...(H > W
      ? ([
          { at: 24, take: "w_missile", on: ["kill", 1], by: "whipL", stop: [[1, 6]], gain: 0.85 },
          { at: 25.75, take: "w_grenade", on: ["explode", 0.75], by: "zoom" },
        ] as Cut[])
      : ([
          { at: 24, take: "m_split2", in: 1.15, by: "cut", quads: [0, 0.25, 0.5, 0.75], still: true, zoom: [1, 1] },
        ] as Cut[])),
    { at: 28, take: "w_ram", on: ["kill", 1], by: "whipL", stop: [[1, 5]] },
    { at: 30.5, take: "m_lava", in: 0.9, by: "leak" },
    { at: 32, take: "w_wreck", on: ["kill", 0.1], by: "cut", stop: [[0.1, 6]] },
    { at: 33.5, take: "w_plasma", on: ["kill", 0.1], by: "cut", stop: [[0.1, 6]] },
    { at: 34.5, take: "w_bumper", on: ["kill", 0.1], by: "cut", stop: [[0.1, 6]] },
    { at: 35.5, take: "s_downtown", in: 2.0, by: "cut", stop: [[0, 12]] },
    { at: T.end, take: "s_hirise2", in: 0, speed: 0.6, zoom: [1.25, 1.4], gain: 0.3 },
  ];
  const frames = Math.round((T.back + 1.5) * BEAT);
  return film(
    H > W ? "trailer-tall" : "trailer-short",
    W,
    H,
    frames,
    H > W ? "takes-tall" : "takes",
    cuts,
    logs,
    (f, all) => {
      const b = f / BEAT;
      const post: Post = {};
      const feed = feedOf(all, logs, T.act, T.end);
      if (b >= T.end && b < T.end + 0.5) post.flash = 0.9 * (1 - out3((f - T.end * BEAT + 1) / 8));
      if (f >= frames - 12) post.dark = (f - frames + 13) / 12;
      return {
        post,
        draw: (g) => {
          const tc = `20:49:${String(Math.floor(f / 60) % 60).padStart(2, "0")}:${String(f % 60).padStart(2, "0")}`;
          if (b < T.hit) (g.foot(1), g.bug(false, f, tc), g.onAir((T.hit * BEAT - f) / FPS, 1));
          if (b >= T.hit && b < 9)
            g.logo(f - T.hit * BEAT - 6, 30, g.up ? 0.92 : 0.66, 0.4, 1 - clamp((b - 8.6) / 0.3));
          if (b >= T.hit && b < T.end && !(b >= 24 && b < 28 && !g.up)) {
            g.bug(true, f, tc);
            if (b >= T.act) g.feed(feed.filter((r) => r.f <= f && f - r.f < 150).map((r) => ({ ...r, n: f - r.f })));
          }
          if (b >= T.end) g.end(f - T.end * BEAT);
        },
      };
    },
    {
      music: [
        { from: 11.2, at: 0, len: 4.8 },
        { from: 48, at: 4.8, len: 12 },
      ],
      marks: T,
    },
  );
}

function film(
  name: string,
  W: number,
  H: number,
  frames: number,
  takes: string,
  cuts: Cut[],
  logs: Logs,
  over: (f: number, all: Made[]) => { post: Post; draw: (g: Gfx) => void },
  sound: { music: { from: number; at: number; len: number }[]; marks: Record<string, number> },
): Film {
  const all = make(cuts, frames, logs);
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
    plan: () => ({ name, frames, fps: FPS, beat: BEAT, takes, ...sound, cuts: all.map(({ shakes: _, ...c }) => c) }),
  };
}

export const FILMS: Record<string, (logs: Logs) => Film> = {
  trailer: (l) => trailer(l),
  short: (l) => short(l),
  tall: (l) => short(l, 1080, 1920),
};
