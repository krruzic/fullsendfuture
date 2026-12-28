// The rulebook's logic, with no DOM (the tests drive it). Every battle rule and mutator becomes one generic entry (a
// name, a group, on / off, a number in a range or one of a list, a default, a description), built from the GAMEPLAY
// rules schema (src/sim/rules.ts + data/rules.json: RULE_DEFS, PRESETS) whatever its exact shape (normalizeSchema:
// sets become one toggle per option, per-player values one number per seat), or, without a schema, from the rules
// and cheats the setup always had (builtinEntries). A Book binds them to the save: kills / neg / teams / weapons stay
// in the save's own rule fields (the match card and the old params use them), every other rule is kept in
// Rules.mutators when it differs from its default and reaches the game as `?<id>=<value>` (matchParams). Presets set
// many at once; `needs` greys out rules that don't matter, `conflicts` are listed as problems that block the start.
import { PICKUP_WEAPONS } from "../sim/tuning.ts";
import { BOT_SKILL, BOTS_FILL, GRAVITY, WEAPON_NAMES, type Save } from "./setup.ts";

export const GROUPS = ["MATCH", "WEAPONS", "CARS", "PHYSICS", "CHAOS"] as const;
export type Group = (typeof GROUPS)[number];
export type Value = boolean | number | string;
type Any = Value | string[] | number[];

export interface Choice {
  value: string;
  name: string;
  desc?: string;
}

export interface Cond {
  rule: string;
  is?: unknown;
  not?: unknown;
  /** What to say about a rule this keeps out of play. */
  why?: string;
}

/** A rule as the schema describes it (one per id; sets and per-player values not yet split). */
export interface SchemaEntry {
  id: string;
  name: string;
  group: Group;
  type: "bool" | "number" | "choice" | "set" | "perPlayer";
  def: Any;
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  choices?: Choice[];
  desc: string;
  needs?: Cond[];
  conflicts?: { when?: unknown[]; rule: string; is: unknown; unless?: Cond; why: string }[];
}

/** One row of the rulebook. */
export interface RuleEntry {
  id: string;
  /** The rule a set option / seat value belongs to. */
  parent?: string;
  name: string;
  group: Group;
  type: "bool" | "number" | "choice";
  def: Value;
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  choices?: Choice[];
  desc: string;
  get(): Value;
  set(v: Value): void;
}

export interface Preset {
  id: string;
  name: string;
  desc: string;
  /** Rule id -> value (sets as arrays); rules that don't exist here are skipped. */
  values: Record<string, unknown>;
}

const GROUP_OF: Record<string, Group> = {
  match: "MATCH",
  rules: "MATCH",
  scoring: "MATCH",
  weapon: "WEAPONS",
  weapons: "WEAPONS",
  ammo: "WEAPONS",
  car: "CARS",
  cars: "CARS",
  vehicle: "CARS",
  physics: "PHYSICS",
  world: "PHYSICS",
  chaos: "CHAOS",
  fun: "CHAOS",
  crazy: "CHAOS",
};

const str = (x: unknown): string | undefined => (typeof x === "string" && x ? x : undefined);
const num = (x: unknown): number | undefined => (typeof x === "number" && Number.isFinite(x) ? x : undefined);
const obj = (x: unknown): Record<string, unknown> | null =>
  x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : null;

function findList(r: unknown, keys: string[]): unknown {
  if (Array.isArray(r)) return r;
  const o = obj(r);
  if (!o) return null;
  for (const k of keys) if (o[k] && typeof o[k] === "object") return findList(o[k], keys);
  return o;
}

function choicesOf(raw: unknown): Choice[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  return raw.flatMap((c): Choice[] => {
    if (typeof c === "string" || typeof c === "number") return [{ value: String(c), name: String(c).toUpperCase() }];
    const o = obj(c);
    const v = o?.value ?? o?.id;
    if (!o || v === undefined) return [];
    return [{ value: String(v), name: String(o.name ?? o.label ?? v).toUpperCase(), desc: str(o.desc) }];
  });
}

/**
 * Whatever the rules schema exports (an array of entries, or an object of id -> entry, or a module / JSON holding
 * them under RULE_DEFS / RULES / MUTATORS / rules / mutators / schema / default) as clean entries; anything
 * unreadable is skipped. Field names: id | key | param, name | label | title, group | category, type (bool | boolean
 * | toggle | number | int | float | range | choice | enum | select | set | perPlayer), default | def | value, min,
 * max, step, unit, choices | options | values (strings or { value | id, name | label, desc }), desc | description,
 * needs { rule, is | not, why? } (or a list), conflicts [{ when?, rule, is, unless?, why }].
 */
export function normalizeSchema(raw: unknown): SchemaEntry[] {
  const list = findList(raw, ["RULE_DEFS", "RULES", "MUTATORS", "rules", "mutators", "schema", "default"]);
  const items: [string | undefined, Record<string, unknown>][] = Array.isArray(list)
    ? list.flatMap((x) => (obj(x) ? [[undefined, obj(x)!] as [undefined, Record<string, unknown>]] : []))
    : obj(list)
      ? Object.entries(obj(list)!).flatMap(([k, x]) => {
          const o = obj(x);
          return o && !k.startsWith("_") && ("type" in o || "default" in o || "def" in o) ? [[k, o]] : [];
        })
      : [];
  const out: SchemaEntry[] = [];
  for (const [key, o] of items) {
    const id = str(o.id) ?? str(o.key) ?? (typeof o.param === "string" ? o.param : undefined) ?? key;
    if (!id || !/^[A-Za-z][\w.-]*$/.test(id)) continue;
    const name = (str(o.name) ?? str(o.label) ?? str(o.title) ?? id).toUpperCase();
    const g = (str(o.group) ?? str(o.category) ?? "").toLowerCase();
    const group: Group = GROUP_OF[g] ?? "CHAOS";
    const base = {
      id,
      name,
      group,
      desc: str(o.desc) ?? str(o.description) ?? "",
      needs: [o.needs ?? []].flat().filter((c) => str(obj(c)?.rule)) as Cond[],
      conflicts: Array.isArray(o.conflicts) ? (o.conflicts as SchemaEntry["conflicts"]) : undefined,
    };
    const t = (str(o.type) ?? "").toLowerCase();
    const def = o.default ?? o.def ?? o.value;
    const choices = choicesOf(o.choices ?? o.options ?? o.values);
    if (["bool", "boolean", "toggle", "flag"].includes(t) || (!t && typeof def === "boolean"))
      out.push({ ...base, type: "bool", def: def === true });
    else if (t === "set" || t === "multi") {
      if (!choices?.length) continue;
      const d = Array.isArray(def) ? def.map(String).filter((v) => choices.some((c) => c.value === v)) : [];
      out.push({ ...base, type: "set", def: d, choices });
    } else if (t === "perplayer" || t === "perseat") {
      const d = Array.isArray(def) ? def.map(Number) : [100, 100, 100, 100];
      out.push({
        ...base,
        type: "perPlayer",
        def: d,
        min: num(o.min),
        max: num(o.max),
        step: num(o.step),
        unit: str(o.unit),
      });
    } else if (["choice", "enum", "select", "list"].includes(t) || (!t && choices?.length)) {
      if (!choices?.length) continue;
      const d = choices.some((c) => c.value === String(def)) ? String(def) : choices[0].value;
      out.push({ ...base, type: "choice", def: d, choices });
    } else if (
      ["number", "int", "integer", "float", "range", "slider"].includes(t) ||
      (!t && typeof def === "number")
    ) {
      const min = num(o.min) ?? 0;
      const max = num(o.max) ?? Math.max(min + 1, (num(def) ?? 1) * 4);
      const step = num(o.step) ?? (t === "int" || t === "integer" ? 1 : (max - min) / 20);
      const d = Math.min(max, Math.max(min, num(def) ?? min));
      out.push({ ...base, type: "number", def: d, min, max, step, unit: str(o.unit) });
    }
  }
  return out;
}

/** The schema's presets ({ id, label | name, desc, rules | values }). */
export function normalizePresets(raw: unknown): Preset[] {
  const list = findList(raw, ["PRESETS", "presets"]);
  if (!Array.isArray(list)) return [];
  return list.flatMap((p): Preset[] => {
    const o = obj(p);
    const id = str(o?.id);
    if (!o || !id) return [];
    return [
      {
        id,
        name: (str(o.label) ?? str(o.name) ?? id).toUpperCase(),
        desc: str(o.desc) ?? "",
        values: obj(o.rules) ?? obj(o.values) ?? {},
      },
    ];
  });
}

/** The rules and cheats the setup always had (used without a schema; CPU cars are always the setup's). */
export function builtinEntries(save: () => Save, all = true): RuleEntry[] {
  const R = () => save().rules;
  const C = () => save().cheats;
  const cpu: RuleEntry[] = [
    {
      id: "bots",
      name: "CPU CARS",
      group: "MATCH",
      type: "choice",
      def: String(BOTS_FILL),
      choices: [
        ...[0, 1, 2, 3].map((n) => ({ value: String(n), name: String(n) })),
        { value: String(BOTS_FILL), name: "FILL", desc: "a CPU driver in every empty seat" },
      ],
      desc: "CPU drivers fill the empty seats, up to four cars in the arena.",
      get: () => String(R().bots),
      set: (v) => (R().bots = Number(v)),
    },
    {
      id: "botSkill",
      name: "CPU SKILL",
      group: "MATCH",
      type: "choice",
      def: "1",
      choices: BOT_SKILL.map((b, i) => ({ value: String(i), name: b.name })),
      desc: "How well the CPU drivers aim, drive and use their wings.",
      get: () => String(R().botSkill),
      set: (v) => (R().botSkill = Number(v)),
    },
  ];
  if (!all) return cpu;
  return [
    {
      id: "kills",
      name: "FIRST TO",
      group: "MATCH",
      type: "number",
      def: 10,
      min: 5,
      max: 50,
      step: 5,
      unit: " KILLS",
      desc: "The first car (or team) to this many points wins. A kill is a point for whoever dealt the killing blow.",
      get: () => R().kills,
      set: (v) => (R().kills = Number(v)),
    },
    {
      id: "neg",
      name: "NEGATIVE POINTS",
      group: "MATCH",
      type: "bool",
      def: false,
      desc: "Wrecking yourself (rolling over, a roof landing, falling out) costs a point. Never below zero.",
      get: () => R().neg,
      set: (v) => (R().neg = !!v),
    },
    {
      id: "teams",
      name: "TEAMS",
      group: "MATCH",
      type: "bool",
      def: false,
      desc: "Pick the same colour as another player to team up (2 v 2, 3 v 1). No friendly fire; the team score is the sum.",
      get: () => R().teams,
      set: (v) => (R().teams = !!v),
    },
    ...cpu,
    {
      id: "startWeapon",
      name: "START WEAPON",
      group: "WEAPONS",
      type: "choice",
      def: "none",
      choices: [
        { value: "none", name: "PEA SHOOTER" },
        ...PICKUP_WEAPONS.map((w) => ({ value: w, name: WEAPON_NAMES[w] })),
      ],
      desc: "What every car carries when it spawns and respawns, instead of the pea shooter.",
      get: () => C().startWeapon,
      set: (v) => (C().startWeapon = v as Save["cheats"]["startWeapon"]),
    },
    ...PICKUP_WEAPONS.map((w): RuleEntry => ({
      id: `weapons:${w}`,
      parent: "weapons",
      name: WEAPON_NAMES[w],
      group: "WEAPONS",
      type: "bool",
      def: true,
      desc: `Whether ${WEAPON_NAMES[w].toLowerCase()} pickups are in the arena.`,
      get: () => R().weapons.includes(w),
      set: (v) => (R().weapons = PICKUP_WEAPONS.filter((x) => (x === w ? !!v : R().weapons.includes(x)))),
    })),
    {
      id: "wheels",
      name: "WHEEL LOSS",
      group: "CARS",
      type: "bool",
      def: true,
      desc: "A big hit on a damaged car knocks a wheel off: it rides on the hub, leaning and throwing sparks, until a repair.",
      get: () => R().wheels,
      set: (v) => (R().wheels = !!v),
    },
    {
      id: "bigTyres",
      name: "BIG TYRES",
      group: "CARS",
      type: "bool",
      def: false,
      desc: "Monster-truck wheels on every car (Rush's tyre cheat): the cars ride higher and bounce off everything.",
      get: () => C().bigTyres,
      set: (v) => (C().bigTyres = !!v),
    },
    {
      id: "gravity",
      name: "GRAVITY",
      group: "PHYSICS",
      type: "choice",
      def: "1",
      choices: GRAVITY.map((g) => ({ value: String(g.v), name: g.name })),
      desc: "Low gravity: longer jumps and glides. Moon: everything floats.",
      get: () => String(C().gravity),
      set: (v) => (C().gravity = Number(v)),
    },
  ];
}

const sameSet = (a: unknown, b: unknown) =>
  Array.isArray(a) && Array.isArray(b)
    ? [...a].map(String).sort().join() === [...b].map(String).sort().join()
    : a === b;
const sameList = (a: unknown, b: unknown) =>
  Array.isArray(a) && Array.isArray(b) ? a.length === b.length && a.every((x, i) => x === b[i]) : a === b;

/** A rule's whole value, as one thing (sets and per-seat lists as arrays). */
interface Top {
  id: string;
  def: unknown;
  type: SchemaEntry["type"];
  schema?: SchemaEntry;
  get(): unknown;
  set(v: unknown): void;
}

/** Schema rules that live in the save's own rule fields (the match card and the old URL params read them). */
const LEGACY: Record<string, (s: Save) => { get(): unknown; set(v: unknown): void }> = {
  kills: (s) => ({ get: () => s.rules.kills, set: (v) => (s.rules.kills = Number(v)) }),
  neg: (s) => ({ get: () => s.rules.neg, set: (v) => (s.rules.neg = !!v) }),
  teams: (s) => ({ get: () => s.rules.teams, set: (v) => (s.rules.teams = !!v) }),
  weapons: (s) => ({
    get: () => [...s.rules.weapons],
    set: (v) => (s.rules.weapons = PICKUP_WEAPONS.filter((w) => (v as string[]).includes(w))),
  }),
};

/** Old setup fields a schema rule replaces: put back to their defaults so they don't fight the rule's param. */
const SUPERSEDED: Record<string, (s: Save) => void> = {
  wheels: (s) => (s.rules.wheels = true),
  tyres: (s) => (s.cheats.bigTyres = false),
  gravity: (s) => (s.cheats.gravity = 1),
  spawnWeapon: (s) => (s.cheats.startWeapon = "none"),
};

/** Who's playing (teams, CPU cars) isn't a preset's business unless it says so. */
const KEEP = new Set(["teams", "bots", "botSkill"]);

export class Book {
  readonly entries: RuleEntry[] = [];
  readonly presets: Preset[];
  readonly schema: SchemaEntry[];
  private tops = new Map<string, Top>();

  constructor(
    private save: () => Save,
    schemaRaw: unknown[] = [],
    ownPresets: Preset[] = OWN_PRESETS,
  ) {
    const seen = new Set<string>();
    this.schema = schemaRaw.flatMap(normalizeSchema).filter((e) => !seen.has(e.id) && seen.add(e.id));
    const sp = schemaRaw.flatMap(normalizePresets);
    const pseen = new Set<string>();
    this.presets = (sp.length ? sp : ownPresets).filter((p) => !pseen.has(p.id) && pseen.add(p.id));
    if (!this.schema.length) {
      for (const e of builtinEntries(save)) this.addFlat(e);
      return;
    }
    for (const e of builtinEntries(save, false)) this.addFlat(e);
    for (const s of this.schema) this.addSchema(s);
    for (const [id, reset] of Object.entries(SUPERSEDED)) if (this.tops.has(id)) reset(save());
  }

  private addFlat(e: RuleEntry): void {
    this.entries.push(e);
    if (e.parent) {
      const p = e.parent;
      if (!this.tops.has(p)) {
        const kids = () => this.entries.filter((x) => x.parent === p);
        this.tops.set(p, {
          id: p,
          type: "set",
          def: [...PICKUP_WEAPONS],
          get: () =>
            kids()
              .filter((k) => k.get())
              .map((k) => k.id.split(":")[1]),
          set: (v) => kids().forEach((k) => k.set((v as string[]).includes(k.id.split(":")[1]))),
        });
      }
    } else
      this.tops.set(e.id, { id: e.id, type: e.type, def: e.def, get: () => e.get(), set: (v) => e.set(v as Value) });
  }

  private addSchema(s: SchemaEntry): void {
    const save = this.save;
    const store = LEGACY[s.id]
      ? LEGACY[s.id](save())
      : {
          get: (): unknown => {
            const v = save().rules.mutators[s.id];
            if (v === undefined) return s.def;
            if (s.type === "set") return String(v).split(",").filter(Boolean);
            if (s.type === "perPlayer") return String(v).split(",").map(Number);
            return v;
          },
          set: (v: unknown) => {
            const m = save().rules.mutators;
            if (sameList(v, s.def)) delete m[s.id];
            else m[s.id] = Array.isArray(v) ? v.join(",") : (v as Value);
          },
        };
    const top: Top = { id: s.id, type: s.type, def: s.def, schema: s, ...store };
    this.tops.set(s.id, top);
    const base = { group: s.group, desc: s.desc };
    if (s.type === "set")
      for (const c of s.choices ?? [])
        this.entries.push({
          ...base,
          id: `${s.id}:${c.value}`,
          parent: s.id,
          name: c.name,
          type: "bool",
          def: (s.def as string[]).includes(c.value),
          desc: [c.desc, s.desc].filter(Boolean).join(" "),
          get: () => (top.get() as string[]).includes(c.value),
          set: (v) => {
            const cur = top.get() as string[];
            top.set((s.choices ?? []).map((x) => x.value).filter((x) => (x === c.value ? !!v : cur.includes(x))));
          },
        });
    else if (s.type === "perPlayer")
      (s.def as number[]).forEach((d, i) =>
        this.entries.push({
          ...base,
          id: `${s.id}:${i}`,
          parent: s.id,
          name: `${s.name} P${i + 1}`,
          type: "number",
          def: d,
          min: s.min,
          max: s.max,
          step: s.step ?? 1,
          unit: s.unit,
          get: () => (top.get() as number[])[i] ?? d,
          set: (v) => {
            const cur = [...(top.get() as number[])];
            cur[i] = Number(v);
            top.set(cur);
          },
        }),
      );
    else
      this.entries.push({
        ...base,
        id: s.id,
        name: s.name,
        type: s.type,
        def: s.def as Value,
        min: s.min,
        max: s.max,
        step: s.step,
        unit: s.unit,
        choices: s.choices,
        get: () => top.get() as Value,
        set: (v) => top.set(v),
      });
  }

  /** How many rules there are (a weapon's switch or a seat's handicap is not a rule of its own). */
  rules(group?: string): number {
    return new Set(this.entries.filter((e) => !group || e.group === group).map((e) => e.parent ?? e.id)).size;
  }

  /** A rule's whole value (sets / per-seat values as arrays). */
  value(id: string): unknown {
    return this.tops.get(id)?.get();
  }

  private holds(c: Cond): boolean {
    const v = this.value(c.rule);
    if (c.is !== undefined) return sameSet(v, c.is);
    if (c.not !== undefined) return !sameSet(v, c.not);
    return true;
  }

  /** Whether an entry matters with the current rules (its rule's `needs`). */
  active(e: RuleEntry): boolean {
    const s = this.tops.get(e.parent ?? e.id)?.schema;
    return this.inPlay(s);
  }

  /** Why an entry is out of play, when there is something better to say than that it is ("" otherwise). */
  whyOff(e: RuleEntry): string {
    const s = this.tops.get(e.parent ?? e.id)?.schema;
    return (s?.needs ?? []).find((c) => !this.holds(c) && c.why)?.why ?? "";
  }

  private inPlay(s?: SchemaEntry): boolean {
    return (s?.needs ?? []).every((c) => this.holds(c));
  }

  /** Combinations that can't run: the schema's conflicts that hold now. */
  problems(): { rule: string; other: string; why: string }[] {
    const out: { rule: string; other: string; why: string }[] = [];
    for (const s of this.schema)
      for (const c of this.inPlay(s) ? (s.conflicts ?? []) : []) {
        if (c.when && !c.when.some((w) => sameSet(w, this.value(s.id)))) continue;
        if (!sameSet(this.value(c.rule), c.is)) continue;
        if (c.unless && this.holds(c.unless)) continue;
        out.push({ rule: s.id, other: c.rule, why: c.why });
      }
    return out;
  }

  changed(e: RuleEntry): boolean {
    return e.get() !== e.def;
  }

  /** Every rule back to its default (except who's playing), then the preset's values. */
  applyPreset(p: Preset): void {
    for (const t of this.tops.values()) {
      if (KEEP.has(t.id) && !(t.id in p.values)) continue;
      t.set(t.id in p.values ? coerceTop(t, p.values[t.id]) : structuredClone(t.def));
    }
  }

  /** The preset the rules are on right now, if any. */
  current(): Preset | null {
    for (const p of this.presets) {
      let ok = true;
      for (const t of this.tops.values()) {
        if (KEEP.has(t.id) && !(t.id in p.values)) continue;
        const want = t.id in p.values ? coerceTop(t, p.values[t.id]) : t.def;
        if (!sameSet(t.get(), want)) {
          ok = false;
          break;
        }
      }
      if (ok) return p;
    }
    return null;
  }

  /** What a preset changes from the defaults, as short lines. */
  presetChanges(p: Preset): string[] {
    return Object.entries(p.values).flatMap(([id, v]) => {
      const t = this.tops.get(id);
      if (!t) return [];
      return [`${nameOf(t, this.entries)} ${formatTop(t, coerceTop(t, v), this.entries)}`];
    });
  }

  /** The rules that differ from the defaults (the loading card, the match card), as short lines. */
  summary(): string[] {
    const out: string[] = [];
    for (const t of this.tops.values()) {
      if (["kills", "teams", "bots", "botSkill"].includes(t.id)) continue;
      const v = t.get();
      if (sameSet(v, t.def)) continue;
      const e = this.entries.find((x) => x.id === t.id || x.parent === t.id);
      if (e && !this.active(e)) continue;
      out.push(
        t.type === "bool"
          ? v
            ? nameOf(t, this.entries)
            : `NO ${nameOf(t, this.entries)}`
          : `${nameOf(t, this.entries)} ${formatTop(t, v, this.entries)}`,
      );
    }
    return out;
  }
}

function coerceTop(t: Top, v: unknown): unknown {
  if (t.type === "bool") return v === true || v === 1 || v === "1" || v === "true";
  if (t.type === "number") return Number(v);
  if (t.type === "choice") return String(v);
  if (t.type === "set") return Array.isArray(v) ? v.map(String) : String(v).split(",").filter(Boolean);
  return Array.isArray(v) ? v.map(Number) : String(v).split(",").map(Number);
}

function nameOf(t: Top, entries: RuleEntry[]): string {
  return t.schema?.name ?? entries.find((e) => e.id === t.id)?.name ?? t.id.toUpperCase();
}

function formatTop(t: Top, v: unknown, entries: RuleEntry[]): string {
  if (t.type === "set") {
    const list = v as string[];
    const all = t.schema?.choices?.length ?? PICKUP_WEAPONS.length;
    return list.length === all ? "ALL" : list.length ? `${list.length}/${all}` : "NONE";
  }
  if (t.type === "perPlayer") return (v as number[]).join("/") + (t.schema?.unit ?? "");
  const e = entries.find((x) => x.id === t.id);
  return e ? formatValue(e, v as Value) : String(v).toUpperCase();
}

/** Left / right on an entry; returns whether the value changed. */
export function stepEntry(e: RuleEntry, dx: number): boolean {
  const v = e.get();
  let n: Value = v;
  if (e.type === "bool") n = !v;
  else if (e.type === "choice") {
    const c = e.choices ?? [];
    const i = c.findIndex((x) => x.value === v);
    n = c[(((i + dx) % c.length) + c.length) % c.length]?.value ?? v;
  } else {
    const s = e.step ?? 1;
    n = Math.round(Math.min(e.max ?? Infinity, Math.max(e.min ?? -Infinity, Number(v) + dx * s)) * 1000) / 1000;
  }
  if (n === v) return false;
  e.set(n);
  return true;
}

export function formatValue(e: Pick<RuleEntry, "type" | "choices" | "unit">, v: Value): string {
  if (e.type === "bool") return v ? "ON" : "OFF";
  if (e.type === "choice") return e.choices?.find((c) => c.value === v)?.name ?? String(v).toUpperCase();
  const n = Number(v);
  const t = Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100);
  const u = e.unit ?? "";
  if (u === "x") return `×${t}`;
  if (!u || u === "%" || u.startsWith(" ")) return `${t}${u}`.toUpperCase();
  return `${t} ${u}`.toUpperCase();
}

const ONLY = (...ws: string[]) => ws;

/** Our presets, used only when the schema has none. */
export const OWN_PRESETS: Preset[] = [
  {
    id: "standard",
    name: "FSF STANDARD",
    desc: "The house rules: first to 10, every weapon in the arena, wheels come off.",
    values: {},
  },
  {
    id: "classic",
    name: "CLASSIC (RUSH)",
    desc: "Rush 2049's battle as it shipped: first to 10, no wheel loss, pea shooter starts, normal everything.",
    values: { wheels: false },
  },
  {
    id: "chaos",
    name: "CHAOS",
    desc: "Low gravity, big tyres and rockets from the start.",
    values: { kills: 20, gravity: "0.6", bigTyres: true, startWeapon: "rocket" },
  },
  {
    id: "snipers",
    name: "SNIPERS ONLY",
    desc: "Plasma cannons and guided missiles, nothing else. Find a high deck.",
    values: { weapons: ONLY("plasma", "missile"), startWeapon: "plasma" },
  },
  {
    id: "derby",
    name: "DEMOLITION DERBY",
    desc: "Battering rams only, wheels flying everywhere.",
    values: { weapons: ONLY("ram"), startWeapon: "ram", wheels: true },
  },
  { id: "moon", name: "MOON BASE", desc: "Moon gravity and big tyres.", values: { gravity: "0.35", bigTyres: true } },
];
