// What the game tells the player, held against the game: the arena cards, the loading card's tips, the numbers in the
// rulebook's descriptions and on the landing page. When one of these fails, the data moved: fix the words.
import { readFileSync } from "node:fs";
import rulesData from "../data/rules.json" with { type: "json" };
import { fenceOf } from "../src/sim/arena.ts";
import { BATTLE_ARENAS } from "../src/sim/arenas/battle.ts";
import { CAR_DEFS } from "../src/sim/cars.ts";
import { defaultRules, PRESETS, resolveRules, RULE_DEFS } from "../src/sim/rules.ts";
import { defaultTuning, PICKUP_WEAPONS } from "../src/sim/tuning.ts";
import { FrameRate } from "../src/app/fps.ts";
import { arenaFacts, isSlick } from "../src/ui/arenaCard.ts";
import { Book } from "../src/ui/mutators.ts";
import { MPH, WEAPON_NAMES } from "../src/ui/names.ts";
import { ARENA_IDS, ARENA_INFO, defaultSave, goalText } from "../src/ui/setup.ts";
import { makeTips, pickTip } from "../src/ui/tips.ts";
import { DAY_SECS } from "../src/view/day/plan.ts";

/** Archivo 600: each character's width from the space on, in thousandths of the type size. */
// prettier-ignore
const ARCHIVO = [200, 292, 444, 583, 541, 966, 729, 246, 357, 357, 407, 636, 300, 333, 300, 298, 575, 576, 576, 576, 577, 575, 576, 576, 576, 575, 336, 336, 636, 636, 636, 613, 998, 709, 706, 721, 728, 672, 609, 794, 732, 282, 585, 695, 570, 844, 732, 782, 670, 782, 717, 667, 619, 724, 671, 954, 686, 677, 634, 339, 298, 339, 636, 507, 209, 556, 592, 547, 592, 561, 307, 591, 584, 252, 250, 543, 252, 861, 584, 598, 592, 592, 362, 541, 314, 583, 529, 758, 546, 529, 509, 394, 245, 394, 636];

type T = (name: string, f: () => void) => void;
type Ok = (c: unknown, msg: string) => void;
type Eq = <V>(a: V, b: V, msg: string) => void;

/** Words the game doesn't use for its things (an arena, a rule, a CPU driver). */
const NOT_OURS = /\b(bots?|stages?|maps?|venues?|mutators?|modifiers?|levels?)\b/i;

export function textTests(test: T, ok: Ok, eq: Eq): void {
  const D = defaultTuning();
  const W = D.weapons;
  const desc = (id: string, value?: string): string => {
    const d = RULE_DEFS.find((x) => x.id === id)!;
    return (value ? d.options?.find((o) => o.value === value)?.desc : d.desc) ?? "";
  };
  const has = (text: string, n: number | string, what: string) =>
    ok(new RegExp(`(^|[^\\d.])${String(n).replace(".", "\\.")}([^\\d]|$)`).test(text), `${what}: "${text}" wants ${n}`);

  test("text: arena cards: the same chips everywhere, a word for slick floors only where there are any", () => {
    const labels = arenaFacts("stadium", BATTLE_ARENAS.stadium).map(([k]) => k);
    for (const id of ARENA_IDS) {
      const I = ARENA_INFO[id];
      const f = arenaFacts(id, BATTLE_ARENAS[id]);
      eq(f.map(([k]) => k).join(), labels.join(), `${id}: chips`);
      ok(
        f.every(([, v]) => v && v.length <= 20),
        `${id}: ${JSON.stringify(f)}`,
      );
      eq(!!I.slick, isSlick(BATTLE_ARENAS[id]), `${id}: \`slick\` in ARENA_INFO against its floor`);
    }
    eq(arenaFacts("stadium", BATTLE_ARENAS.stadium, "dusk")[2][1], "DUSK", "LIGHT follows TIME OF DAY");
    const area = (id: string) => {
      const f = fenceOf(BATTLE_ARENAS[id])!;
      return "r" in f ? Math.PI * f.r ** 2 : 4 * f.hx * f.hz;
    };
    ok(
      ARENA_IDS.every((id) => id === "roadkill" || area(id) < area("roadkill")),
      "Road Kill is the big one",
    );
    eq(BATTLE_ARENAS.hirise.storeys?.length, 4, "HIRISE's four decks");
  });

  test("text: every arena's line fits in two at the card's width", () => {
    // Archivo 600 at 24 px in 490 px (src/ui/menu.css .setup .field .line; the stage zooms, so at every size the same),
    // with a word's breath to spare; a phone's is wider for its type
    const room = (490 / 24) * 1000 * 0.98;
    const wide = (s: string) => [...s].reduce((w, c) => w + (ARCHIVO[c.charCodeAt(0) - 32] ?? 600), 0);
    for (const [id, I] of Object.entries(ARENA_INFO)) {
      const lines = [""];
      for (const w of I.line.split(" ")) {
        const next = lines[lines.length - 1] ? `${lines[lines.length - 1]} ${w}` : w;
        if (wide(next) <= room) lines[lines.length - 1] = next;
        else lines.push(w);
      }
      ok(lines.length <= 2, `${id}: ${lines.length} lines: ${lines.join(" / ")}`);
    }
  });

  test("fps: the last second's average, twice a second; a gap is not a frame", () => {
    const f = new FrameRate();
    let last: { fps: number; ms: number } | null = null,
      said = 0,
      t = 0;
    for (let i = 0; i < 240; i++) {
      const r = f.frame((t += i % 2 ? 10 : 15));
      if (r) [last, said] = [r, said + 1];
    }
    ok(last && Math.abs(last.fps - 80) < 0.5 && Math.abs(last.ms - 12.5) < 0.1, `${last?.fps} fps`);
    ok(said >= 5 && said <= 6, `${said} numbers in 3 s`);
    ok(f.frame(t + 5000) === null, "back from a hidden tab");
  });

  test("text: tips: the repair starts where they say, numbers are the tuning's, none is false under the rules", () => {
    const tips = makeTips(D);
    for (const t of tips) {
      ok(t.text.length <= 112, `${t.text.length} characters: ${t.text}`);
      ok(!/undefined|NaN/.test(t.text), t.text);
      if (/repair starts/.test(t.text)) ok(t.repairAt, `where? ${t.text}`);
      if (t.weaponAt) {
        const { kind, p } = t.weaponAt;
        const at = BATTLE_ARENAS[t.arena!].weapons.find((w) => w.kind === kind)!.p;
        ok(Math.hypot(at[0] - p[0], at[1] - p[1], at[2] - p[2]) < 1, `${t.arena}: the ${kind} is at ${at.join()} now`);
      }
      if (!t.repairAt) continue;
      const A = BATTLE_ARENAS[t.arena!];
      eq(A.powers[0], "repair", `${t.arena}: the repair takes the first spot`);
      const [x, y, z] = A.powerSpots[0];
      ok(
        Math.hypot(x - t.repairAt[0], y - t.repairAt[1], z - t.repairAt[2]) < 1,
        `${t.arena}: the repair starts at ${x}, ${y}, ${z} now`,
      );
    }
    const said = (rules: Record<string, unknown>) =>
      tips.filter((t) => t.when?.(resolveRules(rules)) ?? true).map((t) => t.text);
    ok(!said({ wings: "off" }).some((t) => /\bwings\b/i.test(t)), "no wings tips without wings");
    ok(!said({ powerups: "off" }).some((t) => /repair|shield lasts|invisible/i.test(t)), "nor power-ups");
    ok(!said({ mode: "gungame" }).some((t) => /pickup|swap/i.test(t)), "nor pickups in Gun Game");
    ok(!said({ ammo: "double" }).some((t) => /missiles to a pickup/.test(t)), "nor ammo counts under AMMO");
    for (const id of ARENA_IDS)
      for (const p of PRESETS)
        for (const k of [0, 0.49, 0.99])
          ok(
            pickTip(id, resolveRules(p.rules), () => k),
            `${id} ${p.id}: a tip`,
          );
    ok(
      ARENA_IDS.every((id) => tips.some((t) => t.arena === id && (t.when?.(defaultRules()) ?? true))),
      "every arena has its own",
    );
  });

  test("text: the rulebook's numbers are the tuning's", () => {
    const M = D.modes;
    for (const k of ["gatling", "grenade", "missile", "sonic", "mine", "plasma", "rocket", "ram"] as const)
      has(desc("weapons", k), W[k].ammo, k);
    ok(/seven a second/.test(desc("weapons", "gatling")) && Math.round(1 / W.gatling.refire) === 7, "gatling rate");
    eq(Math.ceil(D.car.hp / W.missile.damage), 4, "missiles: four to a car");
    ok(W.plasma.kills, "plasma: each bolt a kill, and each rocket (the same damage)");
    ok(W.rocket.ammo < W.plasma.ammo, "rockets home: fewer of them than plasma bolts");
    has(desc("weapons", "ram"), Math.ceil(W.ram.killSpeed * MPH), "the ram's killing speed");
    has(desc("knockouts"), D.rules.assistTime, "knockouts");
    has(desc("pickupReturn"), D.arenaPickups.atomic.sonic.return, "Atomic's sonic");
    for (const v of [D.arenaPickups.hirise.rocket, D.arenaPickups.hirise.plasma, D.arenaPickups.roadkill.plasma])
      has(desc("pickupReturn"), v.return, "the flat one-shots");
    for (const v of [D.arenaPickups.any.rocket, D.arenaPickups.any.plasma])
      has(desc("pickupReturn"), v.return, "the one-shots");
    ok(M.frenzy === 0 && /at once/.test(desc("powerups", "frenzy")), "frenzy");
    for (const P of [D.powerups.repair, D.powerups.shield, D.powerups.invis])
      ok(desc("powerups").includes(`${P.backMin}-${P.backMax}`), "power-up times");
    has(desc("mode", "koth"), M.hillMove, "the hill moves");
    eq(M.hillPoint, 1, "a point a second on the hill");
    eq(M.juggHp, 4, "the Juggernaut: four times the health");
    eq(M.ricochets, 3, "ricochets: three times");
    ok(M.homingTurn / W.rocket.turn > 1.5, "homing: rockets turn much harder");
    eq(M.boostMega, 2.5, "mega strips");
    eq(M.boostRampMega, 1.2, "mega ramps: a fifth faster");
    ok(M.superLift > 2, "super wings: more than twice the lift");
    has(desc("shrink"), M.shrinkTime / 60, "the ring");
    has(desc("underdog"), M.underdog * 100, "underdog");
    has(desc("size", "giant"), M.giantScale, "giant");
    has(desc("size", "giant"), M.giantMass, "giant's weight");
    has(desc("size", "tiny"), M.tinyScale, "tiny");
    eq(M.vampire, 0.5, "vampire: half");
    ok(Math.abs(M.lavaCalm + M.lavaWarn - 30) <= 5, "lava: every half minute or so");
    for (const p of PRESETS) {
      const n = /first to (\d+)/i.exec(p.desc)?.[1];
      if (n) eq(Number(n), Number({ ...defaultRules(), ...p.rules }.kills), `${p.id}: first to`);
    }
  });

  test("text: one word for one thing: weapon names, arenas, rules", () => {
    for (const k of PICKUP_WEAPONS) {
      const o = RULE_DEFS.find((d) => d.id === "weapons")!.options!.find((x) => x.value === k);
      eq(o?.label, WEAPON_NAMES[k], `${k} in the rulebook`);
    }
    const all = [
      ...RULE_DEFS.flatMap((d) => [d.label, d.desc, ...(d.options ?? []).flatMap((o) => [o.label, o.desc ?? ""])]),
      ...PRESETS.flatMap((p) => [p.label, p.desc]),
      ...ARENA_IDS.map((id) => ARENA_INFO[id].line),
      ...makeTips(D).map((t) => t.text),
    ];
    for (const s of all) ok(!NOT_OURS.test(s), `not the game's word: ${s}`);
  });

  test("text: what wins, by the rules", () => {
    const r = defaultSave().rules;
    eq(goalText(r), "first to 10", "points");
    r.mutators = { mode: "stock" };
    eq(goalText(r), "3 lives each", "lives, not points");
    r.mutators = { time: 5 };
    r.kills = 0;
    eq(goalText(r), "5 minutes on the clock", "no points limit");
  });

  test("text: the landing page counts what the game has", () => {
    const page = readFileSync(new URL("../site/index.html", import.meta.url), "utf8");
    const n = (what: string) => Number(new RegExp(`<b>(\\d+)</b><span>${what}`).exec(page)?.[1]);
    eq(n("arenas"), ARENA_IDS.length, "arenas");
    eq(n("weapons"), PICKUP_WEAPONS.length + 1, "weapons (the pea shooter is one)");
    eq(n("rules to break"), new Book(() => defaultSave(), [rulesData]).rules(), "rules, as the rulebook counts them");
    ok(/Thirteen cars/.test(page) && CAR_DEFS.filter((c) => c.id !== "base").length === 13, "thirteen cars");
    ok(!/2 ?(–|to|-) ?4/.test(page), "one to four drivers, as the menus say");
    ok(/seven minutes/.test(page) && DAY_SECS === 420, "a day");
  });
}
