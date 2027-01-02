// The battle rules and mutators: the schema and presets of data/rules.json, as one flat `Rules` object (rule id ->
// value) applied when a World is made (src/sim/mutators.ts runs them). The front end builds its setup screens from
// RULE_DEFS / RULE_GROUPS / PRESETS, checks a setup with ruleProblems(), and hands the match its URL params
// (rulesToParams); the game parses them back with parseRules(). URL: ?rules=<preset> plus any rule id (?ammo=inf
// &gravity=0.2 &only=rocket &handicap=100,50,100,100 &weapons=gatling,rocket); old params (?kills ?teams ?neg ?wheels
// ?gravity ?tyres ?weapons) are rule ids or aliases, so they keep working.
import data from "../../data/rules.json" with { type: "json" };

export type RuleValue = boolean | number | string | string[] | number[];
export type RuleType = "bool" | "int" | "float" | "enum" | "set" | "perPlayer";
export type RuleGroup = "match" | "weapons" | "cars" | "physics" | "chaos";

export interface RuleOption {
  value: string;
  label: string;
  desc?: string;
}

/** `rule` has value `is` (or anything but `not`). */
export interface RuleCond {
  rule: string;
  is?: RuleValue;
  not?: RuleValue;
  /** What the setup says about a rule this keeps out of play. */
  why?: string;
}

export interface RuleConflict {
  /** This rule's values that clash (any value when absent). */
  when?: RuleValue[];
  rule: string;
  is: RuleValue;
  unless?: RuleCond;
  why: string;
}

export interface RuleDef {
  id: string;
  group: RuleGroup;
  type: RuleType;
  default: RuleValue;
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  options?: RuleOption[];
  label: string;
  desc: string;
  /** Only matters when this holds (the setup can grey it out otherwise). */
  needs?: RuleCond | RuleCond[];
  conflicts?: RuleConflict[];
  /** data/tuning.json key a plain value lands on (set only when the rule is given). */
  tuning?: string;
  /** The roulette may switch it on for a spell. */
  live?: boolean;
  /** URL aliases: param value -> rule value. */
  param?: Record<string, string>;
}

export interface Preset {
  id: string;
  label: string;
  desc: string;
  rules: Partial<Rules>;
}

export interface Rules {
  mode: "frag" | "stock" | "koth" | "juggernaut" | "tag" | "gungame";
  kills: number;
  time: number;
  lives: number;
  teams: boolean;
  friendlyFire: boolean;
  neg: boolean;
  gunDemote: boolean;
  knockouts: boolean;
  suddenDeath: boolean;
  respawnDelay: number;
  spawnShield: number;
  handicap: number[];
  /** The hour over the arena (src/view/day): only the picture's, nothing in the battle reads it. */
  daytime: "cycle" | "dawn" | "day" | "dusk" | "night";
  underdog: boolean;
  weapons: string[];
  randomWeapons: boolean;
  only: string;
  spawnWeapon: string;
  ammo: "normal" | "double" | "infinite";
  pickupReturn: number;
  pickupSwap: boolean;
  powerups: "normal" | "off" | "frenzy";
  damage: number;
  instagib: boolean;
  refire: number;
  homing: boolean;
  ricochet: boolean;
  explosive: boolean;
  blast: number;
  mineField: boolean;
  hp: number;
  carMode: "chosen" | "random" | "same";
  size: "normal" | "giant" | "tiny";
  tyres: number;
  mass: number;
  wheels: "off" | "normal" | "always";
  wings: "on" | "off" | "super";
  ghosts: boolean;
  gravity: number;
  speed: number;
  gameSpeed: number;
  grip: "ice" | "slippy" | "normal" | "sticky";
  crashDamage: number;
  rubber: boolean;
  pinball: boolean;
  boostPads: "off" | "normal" | "mega";
  /** The boost on a button (src/sim/dash.ts). */
  boost: "off" | "normal" | "rapid";
  roulette: number;
  meteors: "off" | "light" | "heavy";
  lava: boolean;
  shrink: boolean;
  bomb: boolean;
  ramAll: boolean;
  chainWrecks: boolean;
  vampire: boolean;
}

export const RULE_GROUPS = data.groups as { id: RuleGroup; label: string }[];
export const RULE_DEFS = data.rules as RuleDef[];
export const PRESETS = data.presets as Preset[];
const BY_ID = new Map(RULE_DEFS.map((d) => [d.id, d]));

export function ruleDef(id: string): RuleDef | undefined {
  return BY_ID.get(id);
}

/** Every rule at its default (a fresh object). */
export function defaultRules(): Rules {
  return Object.fromEntries(RULE_DEFS.map((d) => [d.id, structuredClone(d.default)])) as unknown as Rules;
}

export function preset(id: string): Preset | undefined {
  return PRESETS.find((p) => p.id === id);
}

/** A preset's full rules (defaults + its overrides). */
export function presetRules(id: string): Rules {
  return { ...defaultRules(), ...structuredClone(preset(id)?.rules ?? {}) } as Rules;
}

/** One value forced into the rule's type and range (null: unusable). */
export function coerce(def: RuleDef, raw: unknown): RuleValue | null {
  const snap = (n: number) => {
    if (!Number.isFinite(n)) return null;
    n = Math.min(def.max ?? Infinity, Math.max(def.min ?? -Infinity, n));
    return def.type === "int" || def.type === "perPlayer" ? Math.round(n) : n;
  };
  const alias = (s: string) => def.param?.[s] ?? s;
  switch (def.type) {
    case "bool":
      if (typeof raw === "boolean") return raw;
      if (typeof raw === "number") return raw !== 0;
      if (typeof raw === "string") return !["0", "false", "off", "no", ""].includes(alias(raw.toLowerCase()));
      return null;
    case "int":
    case "float":
      return snap(typeof raw === "string" ? Number(alias(raw)) : (raw as number));
    case "enum": {
      const v = typeof raw === "string" ? alias(raw.toLowerCase()) : String(raw);
      return def.options?.some((o) => o.value === v) ? v : null;
    }
    case "set": {
      const list = typeof raw === "string" ? (raw ? raw.split(",") : []) : Array.isArray(raw) ? raw : null;
      if (!list) return null;
      const ok = new Set(def.options?.map((o) => o.value));
      return [...new Set(list.map(String).filter((v) => ok.has(v)))];
    }
    case "perPlayer": {
      const list = typeof raw === "string" ? raw.split(",").map(Number) : Array.isArray(raw) ? raw.map(Number) : null;
      if (!list) return null;
      const dflt = def.default as number[];
      return dflt.map((d, i) => snap(list[i] ?? d) ?? d);
    }
  }
}

/** Earlier builds' settings: ?only=random (MYSTERY) is RANDOM WEAPONS, the ?gunGame switch is GAME: GUN GAME. */
function renamed(p: Partial<Record<string, unknown>>): Partial<Record<string, unknown>> {
  if (p.only === "random") p = { ...p, only: "off", randomWeapons: p.randomWeapons ?? true };
  if ([true, 1, "1", "true"].includes(p.gunGame as never) && (p.mode ?? "frag") === "frag")
    p = { ...p, mode: "gungame" };
  return p;
}

/** Fills and checks a partial rules object (unknown ids dropped, bad values back to default). */
export function resolveRules(partial: Partial<Record<string, unknown>> = {}): Rules {
  const r = defaultRules() as unknown as Record<string, RuleValue>;
  for (const [k, v] of Object.entries(renamed(partial))) {
    const d = BY_ID.get(k);
    if (!d || v === undefined) continue;
    const c = coerce(d, v);
    if (c !== null) r[k] = c;
  }
  return r as unknown as Rules;
}

/**
 * Rules from URL params: ?rules=<preset id>, then every rule id given as a param on top. Returns the full rules and
 * the ids that were given (preset or param): the World only overrides tuning-backed values (kills, teams...) for
 * those, so a default match still plays on data/tuning.json's numbers.
 */
export function parseRules(p: URLSearchParams): { rules: Rules; given: string[] } {
  const pr = preset(p.get("rules") ?? "");
  const raw: Record<string, unknown> = { ...(pr?.rules ?? {}) };
  for (const d of RULE_DEFS) if (p.has(d.id)) raw[d.id] = p.get(d.id);
  if (p.has("gunGame")) raw.gunGame = p.get("gunGame");
  const partial = renamed(raw);
  const rules = resolveRules(partial);
  return { rules, given: Object.keys(partial).filter((k) => BY_ID.has(k)) };
}

/** URL params for the rules that differ from the defaults (the front end appends these to the match URL). */
export function rulesToParams(rules: Partial<Rules>, into = new URLSearchParams()): URLSearchParams {
  const full = resolveRules(rules as Record<string, unknown>) as unknown as Record<string, RuleValue>;
  for (const d of RULE_DEFS) {
    const v = full[d.id];
    if (sameValue(v, d.default)) continue;
    into.set(d.id, Array.isArray(v) ? v.join(",") : typeof v === "boolean" ? (v ? "1" : "0") : String(v));
  }
  return into;
}

export function sameValue(a: unknown, b: unknown): boolean {
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((x, i) => x === b[i]);
  return a === b;
}

function holds(rules: Record<string, RuleValue>, c: RuleCond): boolean {
  const v = rules[c.rule];
  if (c.is !== undefined) return sameValue(v, c.is);
  if (c.not !== undefined) return !sameValue(v, c.not);
  return true;
}

/** Whether rule `id` matters with these rules (its `needs`). */
export function ruleActive(rules: Rules, id: string): boolean {
  const d = BY_ID.get(id);
  return [d?.needs ?? []].flat().every((c) => holds(rules as unknown as Record<string, RuleValue>, c));
}

/** Combinations the setup should refuse: [rule id, the reason]. Empty: good to go. */
export function ruleProblems(rules: Rules): { rule: string; other: string; why: string }[] {
  const r = rules as unknown as Record<string, RuleValue>;
  const out: { rule: string; other: string; why: string }[] = [];
  for (const d of RULE_DEFS)
    for (const c of ruleActive(rules, d.id) ? (d.conflicts ?? []) : []) {
      if (c.when && !c.when.some((w) => sameValue(w, r[d.id]))) continue;
      if (!sameValue(r[c.rule], c.is)) continue;
      if (c.unless && holds(r, c.unless)) continue;
      out.push({ rule: d.id, other: c.rule, why: c.why });
    }
  return out;
}

/** The rules a match runs with that differ from the defaults, as short labels ("UNLIMITED AMMO", "GRAVITY 0.2x"). */
export function ruleSummary(rules: Rules): string[] {
  const r = rules as unknown as Record<string, RuleValue>;
  const out: string[] = [];
  for (const d of RULE_DEFS) {
    const v = r[d.id];
    if (sameValue(v, d.default) || !ruleActive(rules, d.id)) continue;
    if (d.type === "bool") out.push(v ? d.label : `NO ${d.label}`);
    else if (d.type === "enum") out.push(`${d.label} ${d.options?.find((o) => o.value === v)?.label ?? v}`);
    else if (d.type === "set") out.push(`${d.label}: ${(v as string[]).length}`);
    else if (d.type === "perPlayer") out.push(`${d.label} ${(v as number[]).join("/")}`);
    else out.push(`${d.label} ${v}${d.unit ?? ""}`);
  }
  return out;
}
