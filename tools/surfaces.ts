// Which material every drawn surface of an arena wears (docs/handoff/textures3.md): one line per part / set piece,
// material and facing, biggest first: the find list for texture work. `--left` = only what still draws a shared layer or
// a tint over one. Usage: node --experimental-transform-types tools/surfaces.ts [arena ...] [--left] [--md]
import { readFileSync } from "node:fs";
import { buildArena } from "../src/sim/arena.ts";
import { BATTLE_ARENAS } from "../src/sim/arenas/battle.ts";
import { MATS, matOf, skinOf, type Skin } from "../src/view/matNames.ts";

type Mats = Parameters<typeof matOf>[0];
const cfg = JSON.parse(readFileSync("data/textures.json", "utf8")) as {
  arenas: Record<string, { mats: Mats; skins?: Record<string, Skin>; ceil?: string }>;
};
const args = process.argv.slice(2);
const left = args.includes("--left"),
  md = args.includes("--md");
const names = args.filter((a) => !a.startsWith("--"));
for (const name of names.length ? names : Object.keys(BATTLE_ARENAS)) {
  const a = cfg.arenas[name];
  const skins = new Map(Object.keys(a.skins ?? {}).map((n, i) => [n, i]));
  const defs = Object.values(a.skins ?? {});
  const g = new Map<string, { area: number; layer: string }>();
  for (const t of buildArena(BATTLE_ARENAS[name]).tris) {
    if (t.hidden || t.tex) continue;
    const u = [t.b.x - t.a.x, t.b.y - t.a.y, t.b.z - t.a.z],
      v = [t.c.x - t.a.x, t.c.y - t.a.y, t.c.z - t.a.z];
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const l = Math.hypot(...n);
    if (l < 1e-6) continue;
    const face = n[1] / l > 0.5 ? "top" : n[1] / l < -0.5 ? "under" : "side";
    if (face === "under" && t.a.y < 0.3) continue;
    const mm = matOf(a.mats, MATS[t.mat]);
    const s = defs[skinOf(skins, t.part, t.mat)];
    const own = typeof s === "string" ? s : s && (face === "under" ? (s.under ?? s.side) : s[face]);
    const layer =
      own ??
      (face === "top"
        ? (mm.top ?? mm.side)
        : face === "under"
          ? (mm.under ?? a.ceil ?? mm.side)
          : (mm.side ?? mm.top)) ??
      "?";
    const tint = t.tint && !(own && (typeof s === "string" || !s?.tint)) ? ` ${t.tint}` : "";
    const what = [...new Set((t.part ?? []).filter(Boolean))].join(" / ") || "-";
    const k = `${what} | ${MATS[t.mat]} ${face}${tint} | ${layer}`;
    const e = g.get(k) ?? { area: 0, layer };
    e.area += l / 2;
    g.set(k, e);
  }
  console.log(`\n${md ? "### " : "## "}${name}\n`);
  for (const [k, e] of [...g].sort((x, y) => y[1].area - x[1].area)) {
    if (e.area < 2) continue;
    if (left && !/^shared\/(concrete|steel|corrugated|canopy|canvas)$/.test(e.layer) && !/#/.test(k)) continue;
    console.log(
      md ? `- ${k.replaceAll(" | ", ": ")} (${e.area.toFixed(0)} m²)` : `${e.area.toFixed(0).padStart(7)}  ${k}`,
    );
  }
}
