// The tags (named driver profiles, like Heroes in a Hurry's): each has a name, its last car setup and its lifetime
// stats (src/tags/stats.ts), kept by id so a rename never loses records. Saved to localStorage under its own key as
// a versioned envelope { v, data }:
//   - every field is validated on load (a hand-edited or partial save can't break the menus; missing stats are 0);
//   - MIGRATIONS[n] upgrades a version n-1 payload to version n, in order, and the upgraded save is written back;
//   - a corrupt save, or one from a NEWER build, is copied to `<key>.bak` before anything can overwrite it (the
//     newer one still loads best-effort);
//   - export / import as JSON for backups (import merges by id; a name clash gets a number).
// Also remembers which tag sat in which seat last, so P1 is P1 again next time.
import { cleanSave, type PlayerSetup } from "../ui/setup.ts";
import { emptyStats, emptyVs, emptyWeapon, foldMatch, type MatchEnd, type MatchLog, type TagStats } from "./stats.ts";

export const TAGS_KEY = "rushbattle.tags";
export const TAGS_VERSION = 1;
/** Letters a tag can have (the on-screen keyboard's keys) and its length. */
export const TAG_CHARS = /[^A-Z0-9 .-]/g;
export const TAG_MAX = 10;
/** Enough for every couch. */
export const MAX_TAGS = 40;

export interface Tag {
  name: string;
  /** Made / last used (ms since epoch). */
  made: number;
  last: number;
  /** The car setup it last locked in (null: never). */
  setup: PlayerSetup | null;
  stats: TagStats;
}

export interface TagData {
  tags: Record<string, Tag>;
  /** The tag in each of the four seats last time (null: guest). */
  seats: (string | null)[];
}

export interface KeyStore {
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
}

/** Upgrades a version n-1 payload to version n (none yet: version 1 is the first). */
export const MIGRATIONS: Record<number, (data: any) => any> = {};

export const emptyData = (): TagData => ({ tags: {}, seats: [null, null, null, null] });

/** A tag name as stored: upper case, the keyboard's characters, single spaces, at most TAG_MAX. */
export function cleanTagName(s: unknown): string {
  if (typeof s !== "string") return "";
  return s.toUpperCase().replace(TAG_CHARS, "").replace(/\s+/g, " ").trim().slice(0, TAG_MAX).trim();
}

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : 0);
const int = (v: unknown) => Math.floor(num(v));
const obj = (v: unknown): Record<string, unknown> =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
const ID = /^[A-Za-z0-9_-]{1,64}$/;
const KEY = /^[a-z0-9_-]{1,32}$/;

function counts(v: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [k, n] of Object.entries(obj(v))) if (KEY.test(k) && int(n)) out[k] = int(n);
  return out;
}

export function cleanStats(raw: unknown): TagStats {
  const r = obj(raw);
  const s = emptyStats();
  for (const k of ["matches", "wins", "kills", "deaths", "suicides", "score", "streak", "wheels"] as const)
    s[k] = int(r[k]);
  for (const k of ["air", "glide", "time", "dist"] as const) s[k] = num(r[k]);
  s.cars = counts(r.cars);
  s.arenas = counts(r.arenas);
  for (const [k, w] of Object.entries(obj(r.weapons))) {
    if (!KEY.test(k)) continue;
    const o = obj(w);
    const W = emptyWeapon();
    W.kills = int(o.kills);
    W.shots = int(o.shots);
    W.hits = int(o.hits);
    if (W.kills || W.shots || W.hits) s.weapons[k] = W;
  }
  const g = obj(r.gun);
  s.gun = { matches: int(g.matches), wins: int(g.wins), rung: int(g.rung) };
  const b = obj(r.best);
  if (r.best && typeof b.car === "string" && typeof b.arena === "string")
    s.best = {
      kills: int(b.kills),
      deaths: int(b.deaths),
      score: int(b.score),
      won: b.won === true,
      car: b.car.slice(0, 32),
      arena: b.arena.slice(0, 32),
      at: num(b.at),
    };
  for (const [id, v] of Object.entries(obj(r.vs))) {
    if (!ID.test(id)) continue;
    const o = obj(v);
    const V = emptyVs();
    for (const k of ["matches", "kills", "deaths", "wins", "losses"] as const) V[k] = int(o[k]);
    if (V.matches) s.vs[id] = V;
  }
  return s;
}

/** Any payload at the current version -> valid TagData (bad tags dropped, names unique, ids checked). */
export function cleanData(raw: unknown): TagData {
  const r = obj(raw);
  const d = emptyData();
  const seen = new Set<string>();
  const entries = Object.entries(obj(r.tags))
    .filter(([id]) => ID.test(id))
    .sort((a, b) => num(obj(b[1]).last) - num(obj(a[1]).last));
  for (const [id, t] of entries) {
    const o = obj(t);
    const name = cleanTagName(o.name);
    if (!name || seen.has(name) || seen.size >= MAX_TAGS) continue;
    seen.add(name);
    d.tags[id] = {
      name,
      made: num(o.made),
      last: num(o.last),
      setup: o.setup && typeof o.setup === "object" ? cleanSave({ players: [o.setup] }).players[0] : null,
      stats: cleanStats(o.stats),
    };
  }
  for (const t of Object.values(d.tags))
    for (const id of Object.keys(t.stats.vs)) if (!d.tags[id]) delete t.stats.vs[id];
  const seats = Array.isArray(r.seats) ? r.seats : [];
  const used = new Set<string>();
  d.seats = [0, 1, 2, 3].map((i) => {
    const id = seats[i];
    if (typeof id !== "string" || !d.tags[id] || used.has(id)) return null;
    used.add(id);
    return id;
  });
  return d;
}

/** A stored / exported envelope -> current data; `problem` says why it wasn't (fully) usable. */
export function upgrade(
  raw: unknown,
  migrations: Record<number, (data: any) => any> = MIGRATIONS,
  version = TAGS_VERSION,
): { data: TagData; from: number | null; problem: "corrupt" | "future" | null } {
  const e = obj(raw);
  const v = e.v;
  if (!Number.isInteger(v) || (v as number) < 1 || !e.data || typeof e.data !== "object")
    return { data: emptyData(), from: null, problem: "corrupt" };
  let data: unknown = e.data;
  let at = v as number;
  if (at > version) return { data: cleanData(data), from: at, problem: "future" };
  try {
    for (; at < version; at++) data = migrations[at + 1] ? migrations[at + 1](structuredClone(data)) : data;
  } catch {
    return { data: emptyData(), from: v as number, problem: "corrupt" };
  }
  return { data: cleanData(data), from: v as number, problem: null };
}

function newId(): string {
  const c = globalThis.crypto;
  if (typeof c?.randomUUID === "function") return c.randomUUID();
  return `t${Date.now().toString(36)}${Math.floor(Math.random() * 1e9).toString(36)}`;
}

export interface BookOptions {
  now?: () => number;
  id?: () => string;
  migrations?: Record<number, (data: any) => any>;
  version?: number;
}

export class TagBook {
  data: TagData;
  /** What loading found: the version stored (null: none) and any problem (the raw save is in `<key>.bak`). */
  from: number | null = null;
  problem: "corrupt" | "future" | null = null;
  private now: () => number;
  private newId: () => string;
  private version: number;

  constructor(
    private store: KeyStore | null,
    private opts: BookOptions = {},
  ) {
    this.now = opts.now ?? Date.now;
    this.newId = opts.id ?? newId;
    this.version = opts.version ?? TAGS_VERSION;
    this.data = this.load();
  }

  private load(): TagData {
    let raw: string | null = null;
    try {
      raw = this.store?.getItem(TAGS_KEY) ?? null;
    } catch {
      return emptyData();
    }
    if (raw === null) return emptyData();
    let parsed: unknown = null;
    try {
      parsed = JSON.parse(raw);
    } catch {
      parsed = null;
    }
    const u = upgrade(parsed, this.opts.migrations ?? MIGRATIONS, this.version);
    this.from = u.from;
    this.problem = u.problem;
    if (u.problem) this.put(`${TAGS_KEY}.bak`, raw);
    else if (u.from !== this.version) {
      this.data = u.data;
      this.write();
    }
    return u.data;
  }

  private put(k: string, v: string): void {
    try {
      this.store?.setItem(k, v);
    } catch {
      // private mode / full storage: tags work for this session
    }
  }

  write(): void {
    this.put(TAGS_KEY, JSON.stringify({ v: this.version, data: this.data }));
  }

  /** Ids, most recently used first. */
  ids(): string[] {
    const t = this.data.tags;
    return Object.keys(t).sort((a, b) => t[b].last - t[a].last || t[a].name.localeCompare(t[b].name));
  }

  get(id: string | null | undefined): Tag | undefined {
    return id ? this.data.tags[id] : undefined;
  }

  name(id: string | null | undefined): string | null {
    return this.get(id)?.name ?? null;
  }

  find(name: string): string | null {
    const n = cleanTagName(name);
    return Object.keys(this.data.tags).find((id) => this.data.tags[id].name === n) ?? null;
  }

  /** A new tag (or the existing one with that name), marked used. Null if the name is empty or the book is full. */
  add(name: string, setup: PlayerSetup | null = null): string | null {
    const n = cleanTagName(name);
    if (!n) return null;
    const old = this.find(n);
    if (old) {
      this.use(old);
      return old;
    }
    if (Object.keys(this.data.tags).length >= MAX_TAGS) return null;
    const id = this.newId();
    const t = this.now();
    this.data.tags[id] = {
      name: n,
      made: t,
      last: t,
      setup: setup ? structuredClone(setup) : null,
      stats: emptyStats(),
    };
    this.write();
    return id;
  }

  use(id: string): void {
    const t = this.data.tags[id];
    if (!t) return;
    t.last = this.now();
    this.write();
  }

  /** Keeps the id and its records. False if the name is empty or another tag has it. */
  rename(id: string, name: string): boolean {
    const n = cleanTagName(name);
    const t = this.data.tags[id];
    const other = this.find(n);
    if (!t || !n || (other && other !== id)) return false;
    t.name = n;
    this.write();
    return true;
  }

  /** Deletes a tag, its stats and every other tag's record against it. */
  remove(id: string): void {
    if (!this.data.tags[id]) return;
    delete this.data.tags[id];
    for (const t of Object.values(this.data.tags)) delete t.stats.vs[id];
    this.data.seats = this.data.seats.map((s) => (s === id ? null : s));
    this.write();
  }

  setSetup(id: string, setup: PlayerSetup): void {
    const t = this.data.tags[id];
    if (!t) return;
    t.setup = structuredClone(setup);
    this.write();
  }

  /** Who sat where (seat order; null: guest). */
  setSeats(seats: (string | null)[]): void {
    this.data.seats = [0, 1, 2, 3].map((i) => (seats[i] && this.data.tags[seats[i]!] ? seats[i]! : null));
    this.write();
  }

  /** Adds a finished match (`tags[i]`: car i's tag, null guest; later cars are CPUs). True if it counted. */
  record(log: MatchLog, end: MatchEnd, tags: readonly (string | null)[]): boolean {
    const live = tags.map((t) => (t && this.data.tags[t] ? t : null));
    if (!live.some(Boolean)) return false;
    foldMatch(log, end, live, (id) => this.data.tags[id]?.stats);
    for (const id of live) if (id) this.data.tags[id].last = Math.max(this.data.tags[id].last, end.at);
    this.write();
    return true;
  }

  /** The whole book as backup JSON. */
  export(): string {
    return JSON.stringify({ game: "rushbattle", kind: "tags", v: this.version, data: this.data }, null, 1);
  }

  /** Merges a backup in (same id: the backup's copy wins; a different tag with the same name gets a number). */
  import(json: string): { ok: boolean; added: number; error?: string } {
    let raw: unknown;
    try {
      raw = JSON.parse(json);
    } catch {
      return { ok: false, added: 0, error: "NOT JSON" };
    }
    if (obj(raw).kind !== undefined && obj(raw).kind !== "tags") return { ok: false, added: 0, error: "NOT TAGS" };
    const u = upgrade(raw, this.opts.migrations ?? MIGRATIONS, this.version);
    if (u.problem === "corrupt") return { ok: false, added: 0, error: "BAD FILE" };
    let added = 0;
    for (const [id, t] of Object.entries(u.data.tags)) {
      if (!this.data.tags[id] && Object.keys(this.data.tags).length >= MAX_TAGS) break;
      const clash = this.find(t.name);
      if (clash && clash !== id) {
        let k = 2;
        const base = t.name.slice(0, TAG_MAX - 1);
        while (this.find(`${base.slice(0, TAG_MAX - String(k).length)}${k}`)) k++;
        t.name = `${base.slice(0, TAG_MAX - String(k).length)}${k}`;
      }
      if (!this.data.tags[id]) added++;
      this.data.tags[id] = t;
    }
    this.data = cleanData(this.data);
    this.write();
    return { ok: true, added };
  }
}
