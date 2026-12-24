// Where the rulebook finds the GAMEPLAY rules schema: src/sim/rules.ts (RULE_DEFS / RULES / MUTATORS and PRESETS
// exports), or data/rules*.json / data/mutators*.json, whichever exist (Vite globs: a missing file
// is simply no rules, and the rulebook falls back to the setup's own rules). src/ui/mutators.ts reads their shapes.
const mods = {
  ...import.meta.glob("../sim/rules.ts", { eager: true }),
  ...import.meta.glob("../../data/{rules,mutators}*.json", { eager: true, import: "default" }),
} as Record<string, unknown>;

/** The schema modules / files, most specific first. */
export function schemaSources(): unknown[] {
  return Object.keys(mods)
    .sort((a, b) => Number(b.endsWith(".ts")) - Number(a.endsWith(".ts")))
    .map((k) => mods[k]);
}
