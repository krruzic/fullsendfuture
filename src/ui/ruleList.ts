// The rules a battle runs with that differ from the usual, as [name, value] (a switch has no value), and the game's
// name and target: the match card in the opening (src/ui/scenes.ts), the loading card and the pause's standings say the
// same thing.
import { MODE } from "../app/rulesHud.ts";
import { RULE_DEFS, ruleActive, sameValue, type Rules } from "../sim/rules.ts";
import { h } from "./dom.ts";

/** Said by the head of the card. */
const HEAD = new Set(["mode", "kills", "lives", "teams"]);

export function ruleList(rules: Rules): [string, string][] {
  const r = rules as unknown as Record<string, unknown>;
  const out: [string, string][] = [];
  for (const d of RULE_DEFS) {
    const v = r[d.id];
    if (HEAD.has(d.id) || sameValue(v, d.default) || !ruleActive(rules, d.id)) continue;
    if (d.type === "bool") out.push([v ? d.label : `NO ${d.label}`, ""]);
    else if (d.type === "enum") out.push([d.label, d.options?.find((o) => o.value === v)?.label ?? String(v)]);
    else if (d.type === "set") out.push([d.label, String((v as string[]).length)]);
    else if (d.type === "perPlayer") out.push([d.label, (v as number[]).join("/")]);
    else out.push([d.label, `${v}${d.unit === "min" ? " min" : (d.unit ?? "")}`]);
  }
  return out;
}

export const modeName = (rules: Rules, teams: boolean): string =>
  (teams ? "TEAM " : "") + (MODE[rules.mode] ?? "BATTLE");

/** Rows of name and value; more than `max`: the last says how many are left out. `row(i)`: a row's own attributes. */
export function ruleRows(
  list: [string, string][],
  max: number,
  row: (i: number) => object = () => ({}),
): HTMLElement[] {
  const shown: [string, string][] =
    list.length > max ? [...list.slice(0, max - 1), [`+${list.length - max + 1} more`, ""]] : list;
  return shown.map(([k, v], i) => h("div", { class: "ru", ...row(i) }, h("i", "", k), v ? h("b", "", v) : null));
}
